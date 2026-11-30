using Ailu.Api.Data;
using Ailu.Api.Infrastructure;
using Ailu.Api.Services;
using Microsoft.EntityFrameworkCore;

namespace Ailu.Api.Features.Pings;

// Kind is "thinking" or "wake_up".
public sealed record PingDto(Guid Id, string Kind, bool FromMe, DateTimeOffset CreatedAt, DateTimeOffset? SeenAt);

// Incoming: the partner's pings this person hasn't seen yet, oldest first, for the app to play.
// LastSent: this person's latest ping today, with SeenAt once the partner's app has shown it.
// NextThinkingAt: when the next "thinking of you" can go, if not now. WakeUp says whether a morning
// ping can go now, and WakeUpBlocked why not (not_morning, sent_today).
public sealed record PingState(IReadOnlyList<PingDto> Incoming, PingDto? LastSent, bool CanThink, DateTimeOffset? NextThinkingAt,
    int ThinkingLeftToday, bool CanWakeUp, string? WakeUpBlocked, bool NoPartner);

public sealed record SendPing(string? Kind);

// "Thinking of you": one tap sends the partner a small animation in the app and a push. Lev asked for
// it next to a "wake up" variant: a morning hello, once a day, only in the couple's morning.
// Limits keep it a gesture, not spam: one ping every few minutes, a handful a day, no pushes at night.
public static class PingEndpoints
{
    public static readonly TimeSpan Gap = TimeSpan.FromMinutes(10);
    public const int ThinkingPerDay = 10;
    // The couple's local hours a "wake up" can be sent: [5:00, 12:00).
    public static readonly TimeOnly MorningFrom = new(5, 0), MorningUntil = new(12, 0);
    // A "thinking of you" sent in these hours waits silently in the app instead of buzzing the phone.
    public static readonly TimeOnly QuietFrom = new(23, 0), QuietUntil = new(7, 0);
    public static readonly TimeSpan KeepFor = TimeSpan.FromDays(30);

    public static void Map(IEndpointRouteBuilder app)
    {
        var g = app.MapGroup("/v1/couple/pings").WithTags("Pings").RequireAuthorization();
        g.MapGet("/", Get);
        g.MapPost("/", Send);
        g.MapPost("/seen", Seen);
    }

    public static string KindName(PingKind k) => k == PingKind.WakeUp ? "wake_up" : "thinking";

    private static PingDto ToDto(Ping p, Guid me) => new(p.Id, KindName(p.Kind), p.FromUserId == me, p.CreatedAt, p.SeenAt);

    public static bool Quiet(TimeOnly t) => t >= QuietFrom || t < QuietUntil;
    public static bool Morning(TimeOnly t) => t >= MorningFrom && t < MorningUntil;

    private static async Task<IResult> Get(HttpContext http, AiluDb db, TimeProvider clock, CancellationToken ct)
    {
        var scope = await CurrentUser.CoupleAsync(http.User, db, ct);
        return scope is null ? Errors.NoCouple() : Results.Ok(await StateAsync(scope, db, clock, ct));
    }

    private static async Task<PingState> StateAsync(CoupleScope scope, AiluDb db, TimeProvider clock, CancellationToken ct)
    {
        var now = clock.GetUtcNow();
        var couple = scope.Couple;
        var dayStart = CoupleCalendar.StartOf(couple, CoupleCalendar.DayOf(couple, now)).ToUniversalTime(); // Npgsql takes UTC only
        var since = dayStart < now - Gap ? dayStart : now - Gap;

        var dayAgo = now - TimeSpan.FromDays(1);
        var incoming = await db.Pings.AsNoTracking()
            .Where(p => p.CoupleId == couple.Id && p.FromUserId != scope.UserId && p.SeenAt == null && p.CreatedAt > dayAgo)
            .OrderBy(p => p.CreatedAt).Take(20).ToListAsync(ct);
        var mine = await db.Pings.AsNoTracking()
            .Where(p => p.CoupleId == couple.Id && p.FromUserId == scope.UserId && p.CreatedAt >= since)
            .OrderByDescending(p => p.CreatedAt).ToListAsync(ct);

        var today = mine.Where(p => p.CreatedAt >= dayStart).ToList();
        var thinkingToday = today.Count(p => p.Kind == PingKind.Thinking);
        var lastThinking = mine.FirstOrDefault(p => p.Kind == PingKind.Thinking);

        var noPartner = scope.Partner is null;
        DateTimeOffset? next = null;
        if (lastThinking is not null && lastThinking.CreatedAt + Gap > now) next = lastThinking.CreatedAt + Gap;
        else if (thinkingToday >= ThinkingPerDay) next = CoupleCalendar.StartOf(couple, CoupleCalendar.DayOf(couple, now).AddDays(1)).ToUniversalTime();

        string? wakeBlocked =
            today.Any(p => p.Kind == PingKind.WakeUp) ? "sent_today" :
            !Morning(CoupleCalendar.TimeOf(couple, now)) ? "not_morning" : null;

        return new PingState(
            incoming.Select(p => ToDto(p, scope.UserId)).ToList(),
            today.Count > 0 ? ToDto(today[0], scope.UserId) : null,
            !noPartner && next is null, next, Math.Max(0, ThinkingPerDay - thinkingToday),
            !noPartner && wakeBlocked is null, wakeBlocked, noPartner);
    }

    private static async Task<IResult> Send(SendPing body, HttpContext http, AiluDb db, PushOutbox outbox, TimeProvider clock,
        CancellationToken ct)
    {
        var scope = await CurrentUser.CoupleAsync(http.User, db, ct);
        if (scope is null) return Errors.NoCouple();
        PingKind? kind = body.Kind switch { "thinking" or null => PingKind.Thinking, "wake_up" => PingKind.WakeUp, _ => null };
        if (kind is null) return Errors.Validation("kind", "Вид: thinking или wake_up.");
        if (scope.Partner?.User is not { } partner) return Errors.Conflict("no_partner", "Партнёр ещё не присоединился.");

        var state = await StateAsync(scope, db, clock, ct);
        if (kind == PingKind.Thinking && !state.CanThink)
            return Errors.TooSoon(state.NextThinkingAt!.Value);
        if (kind == PingKind.WakeUp && !state.CanWakeUp)
            return Errors.Conflict($"wake_up_{state.WakeUpBlocked}", state.WakeUpBlocked == "sent_today"
                ? "Сегодня вы уже будили партнёра."
                : "Будить можно утром, с 5 до 12.");

        var now = clock.GetUtcNow();
        var quiet = kind == PingKind.Thinking && Quiet(CoupleCalendar.TimeOf(scope.Couple, now));
        var ping = new Ping
        {
            Id = Guid.NewGuid(), CoupleId = scope.Couple.Id, FromUserId = scope.UserId, Kind = kind.Value, CreatedAt = now,
            Pushed = partner.PingPush && !quiet
        };
        db.Pings.Add(ping);
        await db.SaveChangesAsync(ct);
        // Old pings say nothing anyone needs; keep the table small.
        var expired = now - KeepFor;
        await db.Pings.Where(p => p.CoupleId == scope.Couple.Id && p.CreatedAt < expired).ExecuteDeleteAsync(ct);

        if (ping.Pushed)
        {
            var (title, text) = PushText(kind.Value, scope.Me.User!, partner);
            if (kind == PingKind.WakeUp)
                await outbox.SendOnceAsync(partner.Id, scope.Couple.Id, CoupleCalendar.DayOf(scope.Couple, now), PushKind.WakeUp, title, text, ct);
            else
                await outbox.SendNowAsync(partner.Id, "Ping", title, text, ct);
        }
        return Results.Ok(await StateAsync(scope, db, clock, ct));
    }

    // The push in the partner's language, about the sender, worded for the sender's gender.
    public static (string Title, string Body) PushText(PingKind kind, User from, User to)
    {
        var kk = to.Locale == Locales.Kazakh;
        var name = from.Name ?? (kk ? "Серіктесіңіз" : "Партнёр");
        if (kk)
            return kind == PingKind.WakeUp
                ? ($"{name}: «Қайырлы таң!» ☀️", "Ол сізді оятқысы келеді. Ailu-ды ашып, сәлем жолдаңыз.")
                : ($"{name} сізді ойлап отыр 💗", "Жай ғана, себепсіз. Жауап ретінде жүрек жіберіңіз.");
        return kind == PingKind.WakeUp
            ? ($"{name}: «Доброе утро!» ☀️", from.Gender switch
            {
                Gender.Male => "Он уже проснулся и ждёт тебя. Просыпайся!",
                Gender.Female => "Она уже проснулась и ждёт тебя. Просыпайся!",
                _ => "Уже не спит и ждёт тебя. Просыпайся!"
            })
            : ($"{name} думает о тебе 💗", from.Gender switch
            {
                Gender.Male => "Просто так, без повода. Он скучает.",
                Gender.Female => "Просто так, без повода. Она скучает.",
                _ => "Просто так, без повода. Скучает."
            });
    }

    // The app calls this after it has played the animation for the partner's pings.
    private static async Task<IResult> Seen(HttpContext http, AiluDb db, TimeProvider clock, CancellationToken ct)
    {
        var scope = await CurrentUser.CoupleAsync(http.User, db, ct);
        if (scope is null) return Errors.NoCouple();
        var now = clock.GetUtcNow();
        await db.Pings.Where(p => p.CoupleId == scope.Couple.Id && p.FromUserId != scope.UserId && p.SeenAt == null)
            .ExecuteUpdateAsync(s => s.SetProperty(p => p.SeenAt, now), ct);
        return Results.Ok(await StateAsync(scope, db, clock, ct));
    }
}
