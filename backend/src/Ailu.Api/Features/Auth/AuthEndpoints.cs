using Ailu.Api.Data;
using Ailu.Api.Infrastructure;
using Ailu.Api.Services;
using Microsoft.EntityFrameworkCore;

namespace Ailu.Api.Features.Auth;

public sealed record PhoneRequest(string Phone);
public sealed record PhoneVerify(string Phone, string Code);
public sealed record RefreshRequest(string RefreshToken);
// Gender is "male" or "female"; BirthDate is yyyy-MM-dd. Both null, and Married null, until the person answers.
public sealed record UserDto(Guid Id, string Phone, string? Name, string Locale, string TimeZone, string? AvatarEmoji,
    string? BirthDate = null, string? Gender = null, bool? Married = null, bool PingPush = true);
public sealed record TokenPair(string AccessToken, DateTimeOffset AccessTokenExpiresAt, string RefreshToken, UserDto User);
// AvatarEmoji: one emoji to set it, "" to take it off, null to leave it.
// BirthDate (yyyy-MM-dd), Gender ("male" or "female") and Married are the first-sign-in questions; null leaves them.
public sealed record UpdateMe(string? Name, string? Locale, string? TimeZone, string? AvatarEmoji = null,
    string? BirthDate = null, string? Gender = null, bool? Married = null, bool? PingPush = null);

public static class AuthEndpoints
{
    private static readonly string[] Locales = ["kk", "ru", "en"];

    public static void Map(IEndpointRouteBuilder app)
    {
        var auth = app.MapGroup("/v1/auth").WithTags("Auth");
        auth.MapPost("/phone/request", RequestCode);
        auth.MapPost("/phone/verify", Verify);
        auth.MapPost("/refresh", Refresh);

        var me = app.MapGroup("/v1/me").WithTags("Me").RequireAuthorization();
        me.MapGet("/", GetMe);
        me.MapPatch("/", PatchMe);
        me.MapDelete("/", DeleteMe);
    }

    public const int MinAge = 16;

    public static UserDto ToDto(User u) => new(u.Id, u.Phone ?? "", u.Name, u.Locale, u.TimeZone, u.AvatarEmoji,
        u.BirthDate?.ToString("yyyy-MM-dd", System.Globalization.CultureInfo.InvariantCulture), GenderName(u.Gender), u.Married, u.PingPush);

    public static string? GenderName(Gender? g) => g switch { Gender.Male => "male", Gender.Female => "female", _ => null };

    private static async Task<IResult> RequestCode(PhoneRequest body, AiluDb db, ISmsSender sms, AuthOptions opt,
        TimeProvider clock, CancellationToken ct)
    {
        var phone = PhoneNumber.Normalize(body.Phone);
        if (phone is null) return Errors.Validation("phone", "Нужен казахстанский номер в формате +7 7XX XXX XX XX.");

        var now = clock.GetUtcNow();
        var recent = await db.PhoneCodes.AnyAsync(c => c.Phone == phone && c.CreatedAt > now.AddSeconds(-opt.PhoneCodeResendSeconds), ct);
        if (recent) return Errors.TooManyRequests("Код уже отправлен. Повторить можно через минуту.");

        // The store reviewer's number gets its fixed code and no SMS; everything after that is the usual flow.
        var review = phone == opt.ReviewNumber;
        var code = review ? opt.ReviewCode : Codes.SixDigits();
        db.PhoneCodes.Add(new PhoneCode
        {
            Id = Guid.NewGuid(), Phone = phone, CodeHash = Codes.Hash(phone, code),
            CreatedAt = now, ExpiresAt = now.AddMinutes(opt.PhoneCodeMinutes)
        });
        await db.SaveChangesAsync(ct);
        if (!review) await sms.SendAsync(phone, $"Ailu: код входа {code}", ct);
        return Results.Accepted(value: new { phone, expiresInSeconds = opt.PhoneCodeMinutes * 60 });
    }

    private static async Task<IResult> Verify(PhoneVerify body, AiluDb db, AuthOptions opt, TokenIssuer tokens,
        DemoCouple demo, TimeProvider clock, CancellationToken ct)
    {
        var phone = PhoneNumber.Normalize(body.Phone);
        if (phone is null || string.IsNullOrWhiteSpace(body.Code)) return Errors.Validation("code", "Неверный код.");

        var now = clock.GetUtcNow();
        var pending = await db.PhoneCodes
            .Where(c => c.Phone == phone && c.ConsumedAt == null && c.ExpiresAt > now)
            .OrderByDescending(c => c.CreatedAt)
            .FirstOrDefaultAsync(ct);
        if (pending is null || pending.Attempts >= opt.PhoneCodeMaxAttempts)
            return Errors.Unauthorized("code_expired", "Код истёк. Запросите новый.");

        if (pending.CodeHash != Codes.Hash(phone, body.Code.Trim()))
        {
            pending.Attempts++;
            await db.SaveChangesAsync(ct);
            return Errors.Unauthorized("wrong_code", "Неверный код.");
        }

        pending.ConsumedAt = now;
        var user = await db.Users.SingleOrDefaultAsync(u => u.Phone == phone, ct);
        if (user is null)
        {
            user = new User { Id = Guid.NewGuid(), Phone = phone, CreatedAt = now };
            db.Users.Add(user);
        }
        if (phone == opt.ReviewNumber) await demo.EnsureAsync(user, ct);

        var pair = Issue(user, db, opt, tokens, now);
        await db.SaveChangesAsync(ct);
        return Results.Ok(pair);
    }

    private static async Task<IResult> Refresh(RefreshRequest body, AiluDb db, AuthOptions opt, TokenIssuer tokens,
        TimeProvider clock, CancellationToken ct)
    {
        var now = clock.GetUtcNow();
        var hash = Codes.Hash("refresh", body.RefreshToken ?? "");
        var existing = await db.RefreshTokens.SingleOrDefaultAsync(t => t.TokenHash == hash, ct);
        if (existing is null || existing.RevokedAt is not null || existing.ExpiresAt <= now)
            return Errors.Unauthorized("session_expired", "Сессия истекла. Войдите снова.");

        // Rotation: every refresh token works once.
        existing.RevokedAt = now;
        var user = await db.Users.SingleAsync(u => u.Id == existing.UserId, ct);
        var pair = Issue(user, db, opt, tokens, now);
        await db.SaveChangesAsync(ct);
        return Results.Ok(pair);
    }

    private static TokenPair Issue(User user, AiluDb db, AuthOptions opt, TokenIssuer tokens, DateTimeOffset now)
    {
        var (access, expires) = tokens.Access(user.Id);
        var refresh = Codes.OpaqueToken();
        db.RefreshTokens.Add(new RefreshToken
        {
            Id = Guid.NewGuid(), UserId = user.Id, TokenHash = Codes.Hash("refresh", refresh),
            ExpiresAt = now.AddDays(opt.RefreshTokenDays)
        });
        return new TokenPair(access, expires, refresh, ToDto(user));
    }

    private static async Task<IResult> GetMe(HttpContext http, AiluDb db, CancellationToken ct)
    {
        var id = CurrentUser.Id(http.User);
        var user = await db.Users.SingleOrDefaultAsync(u => u.Id == id, ct);
        return user is null ? Results.NotFound() : Results.Ok(ToDto(user));
    }

    // Store rules (Apple 5.1.1(v), Google Play) want deletion inside the app. AccountDeletion says what goes.
    private static async Task<IResult> DeleteMe(HttpContext http, AccountDeletion deletion, CancellationToken ct)
    {
        await deletion.DeleteAsync(CurrentUser.Id(http.User), ct);
        return Results.NoContent();
    }

    private static async Task<IResult> PatchMe(UpdateMe body, HttpContext http, AiluDb db, TimeProvider clock, CancellationToken ct)
    {
        var id = CurrentUser.Id(http.User);
        var user = await db.Users.SingleOrDefaultAsync(u => u.Id == id, ct);
        if (user is null) return Results.NotFound();

        if (body.Name is not null)
        {
            var name = body.Name.Trim();
            if (name.Length is 0 or > 60) return Errors.Validation("name", "Имя от 1 до 60 символов.");
            user.Name = name;
        }
        if (body.Locale is not null)
        {
            if (!Locales.Contains(body.Locale)) return Errors.Validation("locale", "Язык: kk, ru или en.");
            user.Locale = body.Locale;
        }
        if (body.TimeZone is not null)
        {
            if (!TimeZoneInfo.TryFindSystemTimeZoneById(body.TimeZone, out _))
                return Errors.Validation("timeZone", "Неизвестный часовой пояс.");
            user.TimeZone = body.TimeZone;
        }
        if (body.AvatarEmoji is not null)
        {
            var emoji = body.AvatarEmoji.Trim();
            if (emoji.Length == 0) user.AvatarEmoji = null;
            else if (AvatarEmoji.IsOne(emoji)) user.AvatarEmoji = emoji;
            else return Errors.Validation("avatarEmoji", "Нужен один эмодзи.");
        }

        if (body.BirthDate is not null)
        {
            if (!DateOnly.TryParseExact(body.BirthDate, "yyyy-MM-dd", System.Globalization.CultureInfo.InvariantCulture,
                    System.Globalization.DateTimeStyles.None, out var born) || born.Year < 1900)
                return Errors.Validation("birthDate", "Нужна дата рождения в формате ГГГГ-ММ-ДД.");
            // The person's own calendar day; a day early or late at midnight doesn't matter for an age check.
            var today = DateOnly.FromDateTime(clock.GetUtcNow().AddHours(5).UtcDateTime);
            if (born > today) return Errors.Validation("birthDate", "Дата рождения не может быть в будущем.");
            if (born.AddYears(MinAge) > today)
                return Errors.Forbidden("too_young", $"Ailu можно пользоваться с {MinAge} лет.");
            user.BirthDate = born;
        }
        if (body.Gender is not null)
        {
            Gender? gender = body.Gender switch { "male" => Gender.Male, "female" => Gender.Female, _ => null };
            if (gender is null) return Errors.Validation("gender", "Пол: male или female.");
            user.Gender = gender;
        }
        if (body.Married is not null) user.Married = body.Married;
        if (body.PingPush is not null) user.PingPush = body.PingPush.Value;

        await db.SaveChangesAsync(ct);
        return Results.Ok(ToDto(user));
    }
}

// An avatar emoji is one grapheme (flags, skin tones and ZWJ sequences included) that starts with a
// symbol, not a letter or digit, so the avatar can't be used to write words to the partner.
public static class AvatarEmoji
{
    public static bool IsOne(string s)
    {
        if (s.Length > 32 || System.Globalization.StringInfo.ParseCombiningCharacters(s).Length != 1) return false;
        var first = System.Text.Rune.GetRuneAt(s, 0);
        var cat = System.Text.Rune.GetUnicodeCategory(first);
        // Regional indicators (flags) are OtherSymbol; keycaps like 1️⃣ start with a digit and are left out.
        return cat == System.Globalization.UnicodeCategory.OtherSymbol || first.Value is >= 0x1F000 and <= 0x1FAFF;
    }
}
