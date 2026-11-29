using Ailu.Api.Data;
using Ailu.Api.Infrastructure;
using Ailu.Api.Services;
using Microsoft.EntityFrameworkCore;
using Npgsql;

namespace Ailu.Api.Features.Proposals;

public sealed record ProposalDto(Guid Id, bool FromMe, string Message, DateTimeOffset CreatedAt, DateTimeOffset? AnsweredAt, bool? Accepted);

// CanPropose is true only for a man who is not married, in a couple that isn't engaged, with no proposal
// waiting. Blocked says why not (not_male, married, engaged, pending, no_partner, later); RetryAt is
// when he can ask again after a "not yet". Pending is the proposal waiting for an answer, either way.
// Last is his most recent answered one while it still matters (a "not yet" in its week, a "yes").
public sealed record ProposalState(bool CanPropose, string? Blocked, DateTimeOffset? RetryAt, DateTimeOffset? EngagedAt,
    ProposalDto? Pending, ProposalDto? Last);

public sealed record ProposeRequest(string? Message);
public sealed record AnswerProposal(bool Yes);

// A marriage proposal inside the app (Lev's "make a proposal" button on a man's Today screen). He writes
// a few words; she gets a push and a card on her Today screen with "Да!" and "Мне нужно подумать".
// "Yes" makes the couple engaged (Couple.EngagedAt), which retires the button for good. "Not yet" is
// private and gentle: nobody is told no, and he can ask again after a week.
public static class ProposalEndpoints
{
    public const int MaxMessage = 500;
    public static readonly TimeSpan RetryAfter = TimeSpan.FromDays(7);

    public static void Map(IEndpointRouteBuilder app)
    {
        var g = app.MapGroup("/v1/couple/proposal").WithTags("Proposal").RequireAuthorization();
        g.MapGet("/", Get);
        g.MapPost("/", Propose);
        g.MapPost("/{id:guid}/answer", Answer);
        g.MapDelete("/{id:guid}", Withdraw);
    }

    private static async Task<IResult> Get(HttpContext http, AiluDb db, TimeProvider clock, CancellationToken ct)
    {
        var scope = await CurrentUser.CoupleAsync(http.User, db, ct);
        return scope is null ? Errors.NoCouple() : Results.Ok(await StateAsync(scope, db, clock, ct));
    }

    private static async Task<ProposalState> StateAsync(CoupleScope scope, AiluDb db, TimeProvider clock, CancellationToken ct)
    {
        var now = clock.GetUtcNow();
        var pending = await db.Proposals.AsNoTracking()
            .SingleOrDefaultAsync(p => p.CoupleId == scope.Couple.Id && p.AnsweredAt == null, ct);
        var last = await db.Proposals.AsNoTracking()
            .Where(p => p.CoupleId == scope.Couple.Id && p.AnsweredAt != null)
            .OrderByDescending(p => p.AnsweredAt)
            .FirstOrDefaultAsync(ct);

        DateTimeOffset? retryAt = last is { Accepted: false, FromUserId: var from } && from == scope.UserId && last.AnsweredAt + RetryAfter > now
            ? last.AnsweredAt + RetryAfter
            : null;
        var me = scope.Me.User!;
        var partner = scope.Partner?.User;
        string? blocked =
            partner is null ? "no_partner" :
            me.Gender != Gender.Male ? "not_male" :
            me.Married == true || partner.Married == true ? "married" :
            scope.Couple.EngagedAt is not null ? "engaged" :
            pending is not null ? "pending" :
            retryAt is not null ? "later" : null;

        var showLast = last is not null && (last.Accepted == true || last.AnsweredAt + RetryAfter > now);
        return new ProposalState(blocked is null, blocked, retryAt, scope.Couple.EngagedAt,
            pending is null ? null : ToDto(pending, scope.UserId),
            showLast ? ToDto(last!, scope.UserId) : null);
    }

    private static ProposalDto ToDto(Proposal p, Guid me) => new(p.Id, p.FromUserId == me, p.Message, p.CreatedAt, p.AnsweredAt, p.Accepted);

    private static async Task<IResult> Propose(ProposeRequest body, HttpContext http, AiluDb db, PushOutbox outbox,
        TimeProvider clock, CancellationToken ct)
    {
        var scope = await CurrentUser.CoupleAsync(http.User, db, ct);
        if (scope is null) return Errors.NoCouple();
        var message = (body.Message ?? "").Trim();
        if (message.Length > MaxMessage) return Errors.Validation("message", $"Не больше {MaxMessage} символов.");

        var state = await StateAsync(scope, db, clock, ct);
        if (!state.CanPropose)
            return state.Blocked == "not_male"
                ? Errors.Forbidden("proposal_not_allowed", "Предложение делает мужчина.")
                : Errors.Conflict($"proposal_{state.Blocked}", "Сейчас предложение сделать нельзя.");

        var now = clock.GetUtcNow();
        var proposal = new Proposal { Id = Guid.NewGuid(), CoupleId = scope.Couple.Id, FromUserId = scope.UserId, Message = message, CreatedAt = now };
        db.Proposals.Add(proposal);
        try
        {
            await db.SaveChangesAsync(ct);
        }
        catch (DbUpdateException e) when (e.InnerException is PostgresException { SqlState: PostgresErrorCodes.UniqueViolation })
        {
            return Errors.Conflict("proposal_pending", "Предложение уже ждёт ответа.");
        }

        var partner = scope.Partner!;
        var kk = partner.User?.Locale == Locales.Kazakh;
        var name = scope.Me.User!.Name ?? (kk ? "Серіктесіңіз" : "Партнёр");
        await outbox.SendOnceAsync(partner.UserId, scope.Couple.Id, CoupleCalendar.DayOf(scope.Couple, now), PushKind.Proposal,
            kk ? $"{name} сізден бір нәрсе сұрағысы келеді 💍" : $"{name} хочет кое-что спросить 💍",
            kk ? "Ailu-ды ашыңыз, бұл маңызды." : "Он приготовил для вас кое-что важное. Откройте Ailu.", ct);
        return Results.Ok(await StateAsync(scope, db, clock, ct));
    }

    private static async Task<IResult> Answer(Guid id, AnswerProposal body, HttpContext http, AiluDb db, PushOutbox outbox,
        TimeProvider clock, CancellationToken ct)
    {
        var scope = await CurrentUser.CoupleAsync(http.User, db, ct);
        if (scope is null) return Errors.NoCouple();
        var proposal = await db.Proposals.SingleOrDefaultAsync(p => p.Id == id && p.CoupleId == scope.Couple.Id, ct);
        if (proposal is null) return Errors.NotFound("proposal_not_found", "Предложение не найдено.");
        if (proposal.FromUserId == scope.UserId) return Errors.Forbidden("own_proposal", "Ответить может только партнёр.");
        if (proposal.AnsweredAt is not null) return Errors.Conflict("proposal_answered", "Ответ уже дан.");

        var now = clock.GetUtcNow();
        proposal.AnsweredAt = now;
        proposal.Accepted = body.Yes;
        if (body.Yes) scope.Couple.EngagedAt ??= now;
        await db.SaveChangesAsync(ct);

        // Only a "yes" is announced; a "not yet" waits quietly for him in the app.
        if (body.Yes && scope.Partner is { } him)
        {
            var kk = him.User?.Locale == Locales.Kazakh;
            var me = scope.Me.User!;
            var name = me.Name ?? (kk ? "Серіктесіңіз" : "Партнёр");
            var said = me.Gender switch { Gender.Female => "сказала", Gender.Male => "сказал", _ => "ответил(а)" };
            await outbox.SendOnceAsync(him.UserId, scope.Couple.Id, CoupleCalendar.DayOf(scope.Couple, now), PushKind.ProposalAnswer,
                kk ? $"{name} «Иә!» деді 💍" : $"{name} {said} «Да!» 💍",
                kk ? "Құттықтаймыз! Бұл күн енді сіздердің тарихыңызда мәңгі қалады." : "Поздравляем! Этот день теперь навсегда в вашей истории.", ct);
        }
        return Results.Ok(await StateAsync(scope, db, clock, ct));
    }

    private static async Task<IResult> Withdraw(Guid id, HttpContext http, AiluDb db, TimeProvider clock, CancellationToken ct)
    {
        var scope = await CurrentUser.CoupleAsync(http.User, db, ct);
        if (scope is null) return Errors.NoCouple();
        var deleted = await db.Proposals
            .Where(p => p.Id == id && p.CoupleId == scope.Couple.Id && p.FromUserId == scope.UserId && p.AnsweredAt == null)
            .ExecuteDeleteAsync(ct);
        return deleted == 0
            ? Errors.NotFound("proposal_not_found", "Предложение не найдено.")
            : Results.Ok(await StateAsync(scope, db, clock, ct));
    }
}
