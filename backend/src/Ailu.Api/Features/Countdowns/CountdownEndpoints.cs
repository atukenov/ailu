using Ailu.Api.Data;
using Ailu.Api.Domain;
using Ailu.Api.Infrastructure;
using Ailu.Api.Services;
using Microsoft.EntityFrameworkCore;

namespace Ailu.Api.Features.Countdowns;

// Kind is anniversary, trip, wedding, meeting or other. On PATCH a missing field keeps its value.
public sealed record CountdownRequest(string? Title, string? Kind, DateOnly? Date, bool? Yearly);

// NextDate is the day counted to (for a yearly countdown its next anniversary), DaysLeft how many of the
// couple's days are left until it (0 on the day), Years which anniversary it will be (0 for a one-off).
public sealed record CountdownDto(Guid Id, string Title, string Kind, DateOnly Date, bool Yearly, DateOnly NextDate,
    int DaysLeft, int Years, bool Past, bool CreatedByMe, DateTimeOffset CreatedAt);

// Items are the countdowns still ahead, nearest first; Past the one-off ones whose day is over, latest
// first. Active counts the countdowns the plan's limit counts (every item).
public sealed record CountdownList(IReadOnlyList<CountdownDto> Items, IReadOnlyList<CountdownDto> Past, string Plan, int? Limit,
    int Active, bool CanCreate);

public static class CountdownEndpoints
{
    public static void Map(IEndpointRouteBuilder app)
    {
        var g = app.MapGroup("/v1/couple/countdowns").WithTags("Countdowns").RequireAuthorization();
        g.MapGet("/", List);
        g.MapPost("/", Create);
        g.MapPatch("/{id:guid}", Update);
        g.MapDelete("/{id:guid}", Delete);
    }

    private static async Task<IResult> List(HttpContext http, AiluDb db, TimeProvider clock, CancellationToken ct)
    {
        var scope = await CurrentUser.CoupleAsync(http.User, db, ct);
        return scope is null ? Errors.NoCouple() : Results.Ok(await ListAsync(scope, db, clock, ct));
    }

    public static async Task<CountdownList> ListAsync(CoupleScope scope, AiluDb db, TimeProvider clock, CancellationToken ct)
    {
        var today = CoupleCalendar.Today(scope.Couple, clock);
        var all = (await db.Countdowns.AsNoTracking().Where(c => c.CoupleId == scope.Couple.Id).ToListAsync(ct))
            .Select(c => ToDto(c, scope.UserId, today)).ToList();
        var items = all.Where(c => !c.Past).OrderBy(c => c.DaysLeft).ThenBy(c => c.CreatedAt).ToList();
        var past = all.Where(c => c.Past).OrderByDescending(c => c.Date).ToList();
        var limit = Plans.CountdownLimit(scope.Couple.Plan);
        return new CountdownList(items, past, scope.Couple.Plan.ToString().ToLowerInvariant(), limit, items.Count,
            limit is null || items.Count < limit);
    }

    // The nearest countdown still ahead, for the widget.
    public static async Task<CountdownDto?> NearestAsync(CoupleScope scope, AiluDb db, DateOnly today, CancellationToken ct) =>
        (await db.Countdowns.AsNoTracking().Where(c => c.CoupleId == scope.Couple.Id && (c.Yearly || c.Date >= today)).ToListAsync(ct))
        .Select(c => ToDto(c, scope.UserId, today))
        .OrderBy(c => c.DaysLeft).ThenBy(c => c.CreatedAt)
        .FirstOrDefault();

    public static CountdownDto ToDto(Countdown c, Guid me, DateOnly today)
    {
        var next = Domain.Countdowns.NextDate(c, today);
        var past = !Domain.Countdowns.IsActive(c, today);
        return new CountdownDto(c.Id, c.Title, KindName(c.Kind), c.Date, c.Yearly, next,
            past ? 0 : next.DayNumber - today.DayNumber, Domain.Countdowns.Years(c, next), past, c.CreatedById == me, c.CreatedAt);
    }

    private static string KindName(CountdownKind kind) => kind.ToString().ToLowerInvariant();

    private static async Task<IResult> Create(CountdownRequest body, HttpContext http, AiluDb db, PushOutbox outbox,
        TimeProvider clock, CancellationToken ct)
    {
        var scope = await CurrentUser.CoupleAsync(http.User, db, ct);
        if (scope is null) return Errors.NoCouple();
        var today = CoupleCalendar.Today(scope.Couple, clock);

        if (ParseKind(body.Kind ?? "other") is not { } kind) return Errors.Validation("kind", "Неизвестный вид отсчёта.");
        var countdown = new Countdown
        {
            Id = Guid.NewGuid(), CoupleId = scope.Couple.Id, CreatedById = scope.UserId, Title = "", Kind = kind,
            Yearly = body.Yearly ?? kind == CountdownKind.Anniversary, CreatedAt = clock.GetUtcNow()
        };
        if (body.Date is null) return Errors.Validation("date", "Укажите дату.");
        if (Apply(body, countdown, today) is { } invalid) return invalid;

        // The couple row is locked while counting, so two countdowns added at once can't both take the last slot.
        await using var tx = await db.Database.BeginTransactionAsync(ct);
        if (await LimitReachedAsync(scope, db, today, ct) is { } full) return full;
        db.Countdowns.Add(countdown);
        await db.SaveChangesAsync(ct);
        await tx.CommitAsync(ct);

        if (scope.Partner?.User is { } partner)
        {
            var me = scope.Me.User!;
            var dto = ToDto(countdown, scope.UserId, today);
            var (title, text) = Domain.Countdowns.AddedPush(countdown, me.Name, me.Gender, dto.DaysLeft, partner.Locale == Locales.Kazakh);
            await outbox.SendOnceAsync(partner.Id, scope.Couple.Id, today, PushKind.CountdownAdded, title, text, ct);
        }
        return Results.Created($"/v1/couple/countdowns/{countdown.Id}", ToDto(countdown, scope.UserId, today));
    }

    private static async Task<IResult?> LimitReachedAsync(CoupleScope scope, AiluDb db, DateOnly today, CancellationToken ct)
    {
        await db.Database.ExecuteSqlInterpolatedAsync($"SELECT 1 FROM \"Couples\" WHERE \"Id\" = {scope.Couple.Id} FOR UPDATE", ct);
        if (Plans.CountdownLimit(scope.Couple.Plan) is not int limit) return null;
        var active = await db.Countdowns.CountAsync(c => c.CoupleId == scope.Couple.Id && (c.Yearly || c.Date >= today), ct);
        if (active < limit) return null;
        return Errors.Conflict("countdown_limit", scope.Couple.Plan == CouplePlan.Plus
            ? $"В Plus можно вести до {limit} отсчётов. В Premium без ограничений."
            : $"В бесплатной версии можно вести до {limit} отсчётов. В Plus — до {Plans.PlusCountdowns}.");
    }

    // Shared: either partner can change any countdown.
    private static async Task<IResult> Update(Guid id, CountdownRequest body, HttpContext http, AiluDb db, TimeProvider clock,
        CancellationToken ct)
    {
        var scope = await CurrentUser.CoupleAsync(http.User, db, ct);
        if (scope is null) return Errors.NoCouple();
        var countdown = await db.Countdowns.SingleOrDefaultAsync(c => c.Id == id && c.CoupleId == scope.Couple.Id, ct);
        if (countdown is null) return NotFound();
        var today = CoupleCalendar.Today(scope.Couple, clock);
        var wasActive = Domain.Countdowns.IsActive(countdown, today);

        if (body.Kind is not null)
        {
            if (ParseKind(body.Kind) is not { } kind) return Errors.Validation("kind", "Неизвестный вид отсчёта.");
            countdown.Kind = kind;
        }
        if (body.Yearly is bool yearly) countdown.Yearly = yearly;
        if (Apply(body, countdown, today) is { } invalid) return invalid;

        // A past countdown moved to a new day takes a slot again.
        await using var tx = await db.Database.BeginTransactionAsync(ct);
        if (!wasActive && Domain.Countdowns.IsActive(countdown, today) && await LimitReachedAsync(scope, db, today, ct) is { } full)
            return full;
        await db.SaveChangesAsync(ct);
        await tx.CommitAsync(ct);
        return Results.Ok(ToDto(countdown, scope.UserId, today));
    }

    private static async Task<IResult> Delete(Guid id, HttpContext http, AiluDb db, TimeProvider clock, CancellationToken ct)
    {
        var scope = await CurrentUser.CoupleAsync(http.User, db, ct);
        if (scope is null) return Errors.NoCouple();
        var deleted = await db.Countdowns.Where(c => c.Id == id && c.CoupleId == scope.Couple.Id).ExecuteDeleteAsync(ct);
        return deleted == 0 ? NotFound() : Results.Ok(await ListAsync(scope, db, clock, ct));
    }

    // Title and date from the request onto the countdown (kind and yearly are set by the caller).
    private static IResult? Apply(CountdownRequest body, Countdown c, DateOnly today)
    {
        if (body.Title is not null)
        {
            var title = body.Title.Trim();
            if (title.Length == 0) return Errors.Validation("title", "Назовите отсчёт.");
            if (title.Length > Domain.Countdowns.TitleMaxLength)
                return Errors.Validation("title", $"Не больше {Domain.Countdowns.TitleMaxLength} символов.");
            c.Title = title;
        }
        else if (c.Title.Length == 0) return Errors.Validation("title", "Назовите отсчёт.");

        if (body.Date is { } date) c.Date = date;
        if (c.Date > today.AddYears(Domain.Countdowns.MaxYearsAhead))
            return Errors.Validation("date", $"Не дальше чем на {Domain.Countdowns.MaxYearsAhead} лет вперёд.");
        // A yearly countdown may start in the past (the wedding day); a one-off one counts to a day ahead.
        if ((body.Date is not null || body.Yearly is not null) && !c.Yearly && c.Date < today) return Errors.Validation("date", "Выберите сегодняшний или будущий день.");
        if (c.Date.Year < 1900) return Errors.Validation("date", "Проверьте год.");
        return null;
    }

    private static CountdownKind? ParseKind(string value) =>
        Enum.TryParse<CountdownKind>(value, ignoreCase: true, out var kind) && Enum.IsDefined(kind) && !int.TryParse(value, out _)
            ? kind : null;

    private static IResult NotFound() => Errors.NotFound("countdown_not_found", "Отсчёт не найден.");
}
