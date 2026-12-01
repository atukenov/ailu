using Ailu.Api.Data;
using Ailu.Api.Domain;
using Ailu.Api.Infrastructure;
using Ailu.Api.Services;

namespace Ailu.Api.Features.Relationship;

// One partner's answer to "since when are you together?". Date null: count from the day you joined Ailu.
public sealed record TogetherAnswer(DateOnly? Date, string? Kind);

public sealed record TogetherNext(int Count, DateOnly Date, int DaysLeft);

// Since is day 1 of the couple (the agreed day, or the day they paired while not Agreed); Days counts it
// as day 1. Asked says this person has answered, so the app stops asking. Mine and Partner are null until
// that partner answered. NextMilestone is the next day count worth marking (100, 500, 1000...), if any.
public sealed record TogetherState(DateOnly Since, string? Kind, bool Agreed, DateOnly JoinedOn, int Days, bool Asked,
    TogetherAnswer? Mine, TogetherAnswer? Partner, TogetherNext? NextMilestone, TogetherNext NextAnniversary);

public sealed record SetTogether(DateOnly? Date, string? Kind);

public static class TogetherEndpoints
{
    public static void Map(IEndpointRouteBuilder app)
    {
        var g = app.MapGroup("/v1/couple/together").WithTags("Together").RequireAuthorization();
        g.MapGet("/", Get);
        g.MapPut("/", Set);
        g.MapPost("/accept", Accept);
    }

    private static async Task<IResult> Get(HttpContext http, AiluDb db, TimeProvider clock, CancellationToken ct)
    {
        var scope = await CurrentUser.CoupleAsync(http.User, db, ct);
        return scope is null ? Errors.NoCouple() : Results.Ok(State(scope, clock));
    }

    // Saves this partner's answer. It becomes the couple's day only once the partner gives the same one;
    // until then the partner gets a push (once a day at most) asking them to confirm or pick theirs.
    private static async Task<IResult> Set(SetTogether body, HttpContext http, AiluDb db, PushOutbox outbox, TimeProvider clock,
        CancellationToken ct)
    {
        var scope = await CurrentUser.CoupleAsync(http.User, db, ct);
        if (scope is null) return Errors.NoCouple();
        var today = CoupleCalendar.Today(scope.Couple, clock);

        TogetherKind? kind = null;
        if (body.Date is { } date)
        {
            if (date > today) return Errors.Validation("date", "Дата не может быть в будущем.");
            if (date < Together.Earliest) return Errors.Validation("date", "Проверьте год.");
            kind = Together.ParseKind(body.Kind);
            if (kind is null) return Errors.Validation("kind", "Выберите: первое свидание или начали встречаться.");
        }

        var me = scope.Me;
        var changed = me.TogetherAnsweredAt is null || me.TogetherSince != body.Date || me.TogetherKind != kind;
        me.TogetherSince = body.Date;
        me.TogetherKind = kind;
        me.TogetherAnsweredAt ??= clock.GetUtcNow();
        Together.Settle(scope.Couple);
        await db.SaveChangesAsync(ct);

        if (changed && body.Date is { } proposed && scope.Partner?.User is { } partner && !Together.Agreed(scope.Couple, proposed, kind))
        {
            var (title, text) = Together.ProposedPush(me.User?.Name, proposed, partner.Locale == Locales.Kazakh);
            await outbox.SendOnceAsync(partner.Id, scope.Couple.Id, today, PushKind.TogetherDate, title, text, ct);
        }
        return Results.Ok(State(scope, clock));
    }

    // Takes the partner's answer as one's own, which settles the couple's day.
    private static async Task<IResult> Accept(HttpContext http, AiluDb db, TimeProvider clock, CancellationToken ct)
    {
        var scope = await CurrentUser.CoupleAsync(http.User, db, ct);
        if (scope is null) return Errors.NoCouple();
        if (scope.Partner is not { TogetherSince: { } day } partner)
            return Errors.Conflict("nothing_to_accept", "Партнёр ещё не выбрал дату.");

        scope.Me.TogetherSince = day;
        scope.Me.TogetherKind = partner.TogetherKind;
        scope.Me.TogetherAnsweredAt ??= clock.GetUtcNow();
        Together.Settle(scope.Couple);
        await db.SaveChangesAsync(ct);
        return Results.Ok(State(scope, clock));
    }

    public static TogetherState State(CoupleScope scope, TimeProvider clock)
    {
        var c = scope.Couple;
        var today = CoupleCalendar.Today(c, clock);
        var start = Together.Start(c);
        var milestone = Together.NextMilestone(start, today);
        var anniversary = Together.NextAnniversary(start, today);
        return new TogetherState(start, c.TogetherKind is { } k ? Together.KindName(k) : null, Together.Agreed(c),
            CoupleCalendar.DayOf(c, c.StartedAt), Together.Days(c, today), scope.Me.TogetherAnsweredAt is not null,
            Answer(scope.Me), scope.Partner is { } p ? Answer(p) : null,
            milestone is var (n, d) ? new TogetherNext(n, d, d.DayNumber - today.DayNumber) : null,
            new TogetherNext(anniversary.Years, anniversary.Date, anniversary.Date.DayNumber - today.DayNumber));
    }

    private static TogetherAnswer? Answer(CoupleMember m) => m.TogetherAnsweredAt is null
        ? null
        : new TogetherAnswer(m.TogetherSince, m.TogetherKind is { } k ? Together.KindName(k) : null);
}
