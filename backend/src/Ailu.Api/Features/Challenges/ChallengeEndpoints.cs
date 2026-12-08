using Ailu.Api.Data;
using Ailu.Api.Infrastructure;
using Ailu.Api.Services;
using Microsoft.EntityFrameworkCore;
using Catalog = Ailu.Api.Domain.Challenges;
using NurAmounts = Ailu.Api.Domain.Nur;

namespace Ailu.Api.Features.Challenges;

public static class ChallengeState
{
    public const string Open = "open";
    public const string WaitingForPartner = "waiting_for_partner";
    public const string ConfirmNeeded = "confirm_needed";
    public const string Done = "done";
}

// One past challenge the couple did.
public sealed record DoneChallengeDto(DateOnly WeekStart, string Id);

// This week's challenge. CouplesDone: couples in Ailu who finished it this week, this one included, or null
// while there are fewer than Challenges.MinShown. History: every challenge the couple finished, newest first.
public sealed record ChallengeDto(DateOnly WeekStart, DateOnly WeekEnd, string Id, string State, bool MarkedByMe,
    bool MarkedByPartner, DateTimeOffset? DoneAt, int? CouplesDone, int Nur, IReadOnlyList<DoneChallengeDto> History);

// The weekly challenge every couple shares (Domain/Challenges). Either partner says "we did it", the other
// confirms with their own mark; then the couple gets нұр and joins this week's count. Only counts of couples
// ever leave a couple: no names, texts or photos.
public static class ChallengeEndpoints
{
    public static void Map(IEndpointRouteBuilder app)
    {
        var g = app.MapGroup("/v1/couple/challenge").WithTags("Challenges").RequireAuthorization();
        g.MapGet("", Get);
        g.MapPost("/done", Mark);
        g.MapDelete("/done", Unmark);
    }

    private static async Task<IResult> Get(HttpContext http, AiluDb db, DemoCouple demo, TimeProvider clock, CancellationToken ct)
    {
        var scope = await CurrentUser.CoupleAsync(http.User, db, ct);
        if (scope is null) return Errors.NoCouple();
        if (scope.Couple.IsDemo) await demo.PlayPartnerAsync(scope, ct);
        return Results.Ok(await DtoAsync(scope, db, Catalog.WeekStart(CoupleCalendar.Today(scope.Couple, clock)), ct));
    }

    private static async Task<IResult> Mark(HttpContext http, AiluDb db, NurLedgerService nur, ActivityService activity,
        PushOutbox outbox, DemoCouple demo, TimeProvider clock, CancellationToken ct)
    {
        try
        {
            return await MarkOnceAsync(http, db, nur, activity, outbox, demo, clock, ct);
        }
        catch (DbUpdateException)
        {
            // The partner marked it at the same moment and made the week's row first: mark on theirs.
            db.ChangeTracker.Clear();
            return await MarkOnceAsync(http, db, nur, activity, outbox, demo, clock, ct);
        }
    }

    private static async Task<IResult> MarkOnceAsync(HttpContext http, AiluDb db, NurLedgerService nur, ActivityService activity,
        PushOutbox outbox, DemoCouple demo, TimeProvider clock, CancellationToken ct)
    {
        var scope = await CurrentUser.CoupleAsync(http.User, db, ct);
        if (scope is null) return Errors.NoCouple();
        var today = CoupleCalendar.Today(scope.Couple, clock);
        var week = Catalog.WeekStart(today);
        var now = clock.GetUtcNow();

        var row = await db.CoupleChallenges.SingleOrDefaultAsync(x => x.CoupleId == scope.Couple.Id && x.WeekStart == week, ct);
        if (row is null)
        {
            row = new CoupleChallenge { Id = Guid.NewGuid(), CoupleId = scope.Couple.Id, WeekStart = week, ChallengeId = Catalog.ForWeek(week) };
            db.CoupleChallenges.Add(row);
        }
        if (row.DoneAt is null)
        {
            var first = row.MarkedAtA is null && row.MarkedAtB is null;
            if (scope.Role == MemberRole.A) row.MarkedAtA ??= now;
            else row.MarkedAtB ??= now;

            if (row.MarkedAtA is not null && row.MarkedAtB is not null)
            {
                row.DoneAt = now;
                await nur.AwardAsync(scope.Couple, NurSource.Challenge, row.Id.ToString("N"), NurAmounts.ChallengeByBoth, today, ct);
            }
            await activity.RecordAsync(scope.Couple, scope.UserId, today, ct);
            await db.SaveChangesAsync(ct);

            // The partner hears that it is their turn to confirm.
            if (first && scope.Partner is { } partner && !scope.Couple.IsDemo)
            {
                var kk = partner.User?.Locale == Locales.Kazakh;
                var name = scope.Me.User?.Name ?? (kk ? "Серіктесіңіз" : "Партнёр");
                var marked = scope.Me.User?.Gender switch { Gender.Male => "отметил", Gender.Female => "отметила", _ => "отметил(а)" };
                await outbox.SendOnceAsync(partner.UserId, scope.Couple.Id, today, PushKind.Challenge,
                    kk ? "Апта челленджі" : "Челлендж недели",
                    kk ? $"{name} челлендж орындалды деп белгіледі. Растайсыз ба?"
                       : $"{name} {marked} челлендж недели. Подтвердите, если сделали вместе.", ct);
            }
        }

        if (scope.Couple.IsDemo) await demo.PlayPartnerAsync(scope, ct);
        return Results.Ok(await DtoAsync(scope, db, week, ct));
    }

    // Takes back your own mark, for a mistaken tap, until the partner has confirmed it.
    private static async Task<IResult> Unmark(HttpContext http, AiluDb db, TimeProvider clock, CancellationToken ct)
    {
        var scope = await CurrentUser.CoupleAsync(http.User, db, ct);
        if (scope is null) return Errors.NoCouple();
        var week = Catalog.WeekStart(CoupleCalendar.Today(scope.Couple, clock));
        var row = await db.CoupleChallenges.SingleOrDefaultAsync(x => x.CoupleId == scope.Couple.Id && x.WeekStart == week, ct);
        if (row?.DoneAt is not null) return Errors.Conflict("challenge_done", "Челлендж уже засчитан вам обоим.");
        if (row is not null)
        {
            if (scope.Role == MemberRole.A) row.MarkedAtA = null;
            else row.MarkedAtB = null;
            if (row.MarkedAtA is null && row.MarkedAtB is null) db.CoupleChallenges.Remove(row);
            await db.SaveChangesAsync(ct);
        }
        return Results.Ok(await DtoAsync(scope, db, week, ct));
    }

    internal static async Task<ChallengeDto> DtoAsync(CoupleScope scope, AiluDb db, DateOnly week, CancellationToken ct)
    {
        var rows = await db.CoupleChallenges.AsNoTracking().Where(x => x.CoupleId == scope.Couple.Id)
            .OrderByDescending(x => x.WeekStart).ToListAsync(ct);
        var row = rows.FirstOrDefault(x => x.WeekStart == week);
        var mine = scope.Role == MemberRole.A ? row?.MarkedAtA : row?.MarkedAtB;
        var theirs = scope.Role == MemberRole.A ? row?.MarkedAtB : row?.MarkedAtA;
        var state =
            row?.DoneAt is not null ? ChallengeState.Done :
            mine is not null ? ChallengeState.WaitingForPartner :
            theirs is not null ? ChallengeState.ConfirmNeeded :
            ChallengeState.Open;
        return new ChallengeDto(week, week.AddDays(6), row?.ChallengeId ?? Catalog.ForWeek(week), state, mine is not null,
            theirs is not null, row?.DoneAt, Catalog.Shown(await CouplesDoneAsync(db, week, ct)), NurAmounts.ChallengeByBoth,
            rows.Where(x => x.DoneAt is not null).Select(x => new DoneChallengeDto(x.WeekStart, x.ChallengeId)).ToList());
    }

    // Couples (not the store reviewers' demo ones) who finished the week's challenge.
    public static Task<int> CouplesDoneAsync(AiluDb db, DateOnly week, CancellationToken ct) =>
        db.CoupleChallenges.Where(x => x.WeekStart == week && x.DoneAt != null)
            .Join(db.Couples.Where(c => !c.IsDemo), x => x.CoupleId, c => c.Id, (x, c) => x.Id)
            .CountAsync(ct);
}
