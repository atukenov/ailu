using Ailu.Api.Data;
using Ailu.Api.Domain;
using Ailu.Api.Features.Auth;
using Ailu.Api.Infrastructure;
using Ailu.Api.Services;
using Microsoft.EntityFrameworkCore;
using Npgsql;

namespace Ailu.Api.Features.Pairing;

public sealed record InviteRequest(string Phone);
public sealed record InvitationDto(Guid Id, string Phone, DateTimeOffset ExpiresAt);
// Gender lets the app word things about the partner (он/она); the partner's birth date is never sent.
public sealed record PartnerDto(Guid Id, string? Name, string? AvatarEmoji = null, string? Gender = null);
// DaysTogether counts from TogetherSince: the day both partners agreed their story began, or the day they
// paired until then. TogetherAsked: this person has answered "since when are you together?".
public sealed record CoupleDto(Guid Id, DateTimeOffset StartedAt, string Status, int DaysTogether, PartnerDto? Partner,
    DateOnly TogetherSince, bool TogetherAsked);
public sealed record PhaseDto(int Cycle, int Index, string Slug, string Name, string Moon, int Earned, int Balance,
    int PhaseStart, int? NextAt, string? NextName, double Fill);

public static class PairingEndpoints
{
    public static void Map(IEndpointRouteBuilder app)
    {
        var g = app.MapGroup("/v1/couple").WithTags("Couple").RequireAuthorization();
        g.MapPost("/invitations", Invite);
        g.MapPost("/invitations/{code}/accept", Accept);
        g.MapGet("/", Get);
        g.MapGet("/phase", GetPhase);
        g.MapDelete("/", End);
    }

    public static PhaseDto ToPhase(Couple c)
    {
        var p = Phases.For(c.NurEarned);
        return new PhaseDto(p.Cycle, p.Phase.Index, p.Phase.Slug, p.Phase.Name, p.Phase.Moon, c.NurEarned, c.NurBalance,
            p.PhaseStart, p.NextAt, p.Next?.Name, Math.Round(p.Fill, 4));
    }

    private static async Task<IResult> Invite(InviteRequest body, HttpContext http, AiluDb db, ISmsSender sms,
        AuthOptions opt, TimeProvider clock, CancellationToken ct)
    {
        var userId = CurrentUser.Id(http.User);
        var phone = PhoneNumber.Normalize(body.Phone);
        if (phone is null) return Errors.Validation("phone", "Нужен казахстанский номер в формате +7 7XX XXX XX XX.");

        var me = await db.Users.SingleAsync(u => u.Id == userId, ct);
        // The review account is shared by whoever has the code; it must not text real people.
        if (me.Phone == opt.ReviewNumber) return Errors.Forbidden("demo_account", "В демо-аккаунте нельзя приглашать.");
        if (me.Phone == phone) return Errors.Validation("phone", "Это ваш собственный номер.");
        if (await CurrentUser.CoupleAsync(http.User, db, ct) is not null)
            return Errors.Conflict("already_in_couple", "У вас уже есть пара.");

        var now = clock.GetUtcNow();
        var invitation = new Invitation
        {
            Id = Guid.NewGuid(), InviterUserId = userId, Phone = phone, Code = Codes.SixDigits(),
            CreatedAt = now, ExpiresAt = now.AddHours(opt.InvitationHours)
        };
        db.Invitations.Add(invitation);
        try
        {
            await db.SaveChangesAsync(ct);
        }
        catch (DbUpdateException e) when (e.InnerException is PostgresException { SqlState: PostgresErrorCodes.UniqueViolation })
        {
            // A six-digit code collided with a live one; one retry from the client is enough.
            return Errors.Conflict("retry", "Не получилось создать код. Попробуйте ещё раз.");
        }

        var who = me.Name ?? "Ваш партнёр";
        await sms.SendAsync(phone, $"{who} приглашает вас в Ailu. Код пары: {invitation.Code}", ct);
        return Results.Created($"/v1/couple/invitations/{invitation.Id}", new InvitationDto(invitation.Id, phone, invitation.ExpiresAt));
    }

    private static async Task<IResult> Accept(string code, HttpContext http, AiluDb db, BillingService billing, TimeProvider clock,
        CancellationToken ct)
    {
        var userId = CurrentUser.Id(http.User);
        var now = clock.GetUtcNow();
        var me = await db.Users.SingleAsync(u => u.Id == userId, ct);

        var invitation = await db.Invitations.SingleOrDefaultAsync(i => i.Code == code, ct);
        // The code only works for the number it was sent to, so a leaked code is useless to anyone else.
        if (invitation is null || invitation.Phone != me.Phone || invitation.AcceptedAt is not null || invitation.ExpiresAt <= now)
            return Errors.NotFound("invitation_not_found", "Код не подходит или истёк. Попросите партнёра отправить новый.");

        if (await CurrentUser.CoupleAsync(http.User, db, ct) is not null)
            return Errors.Conflict("already_in_couple", "У вас уже есть пара.");
        var inviterBusy = await db.CoupleMembers.AnyAsync(m => m.UserId == invitation.InviterUserId && m.LeftAt == null
            && m.Couple!.Status != CoupleStatus.Ended, ct);
        if (inviterBusy) return Errors.Conflict("inviter_in_couple", "Пригласивший уже состоит в паре.");

        var inviter = await db.Users.SingleAsync(u => u.Id == invitation.InviterUserId, ct);
        var couple = new Couple
        {
            Id = Guid.NewGuid(), StartedAt = now, Status = CoupleStatus.Active, TimeZone = inviter.TimeZone,
            Members =
            [
                new CoupleMember { UserId = inviter.Id, Role = MemberRole.A, JoinedAt = now },
                new CoupleMember { UserId = me.Id, Role = MemberRole.B, JoinedAt = now }
            ]
        };
        db.Couples.Add(couple);
        invitation.AcceptedAt = now;
        invitation.CoupleId = couple.Id;

        try
        {
            await db.SaveChangesAsync(ct);
        }
        catch (DbUpdateException e) when (e.InnerException is PostgresException { SqlState: PostgresErrorCodes.UniqueViolation })
        {
            return Errors.Conflict("already_in_couple", "Один из вас уже состоит в паре.");
        }
        await billing.AttachPayersAsync(couple, ct);

        return Results.Ok(new CoupleDto(couple.Id, couple.StartedAt, couple.Status.ToString(), 1, new PartnerDto(inviter.Id, inviter.Name, inviter.AvatarEmoji, AuthEndpoints.GenderName(inviter.Gender)),
            Together.Start(couple), false));
    }

    private static async Task<IResult> Get(HttpContext http, AiluDb db, TimeProvider clock, CancellationToken ct)
    {
        var scope = await CurrentUser.CoupleAsync(http.User, db, ct);
        if (scope is null) return Errors.NoCouple();
        var c = scope.Couple;
        // Both days in the couple's own time zone, or a late-evening pairing counts as two days.
        var days = Together.Days(c, CoupleCalendar.Today(c, clock));
        var partner = scope.Partner?.User;
        return Results.Ok(new CoupleDto(c.Id, c.StartedAt, c.Status.ToString(), days,
            partner is null ? null : new PartnerDto(partner.Id, partner.Name, partner.AvatarEmoji, AuthEndpoints.GenderName(partner.Gender)),
            Together.Start(c), scope.Me.TogetherAnsweredAt is not null));
    }

    private static async Task<IResult> GetPhase(HttpContext http, AiluDb db, CancellationToken ct)
    {
        var scope = await CurrentUser.CoupleAsync(http.User, db, ct);
        return scope is null ? Errors.NoCouple() : Results.Ok(ToPhase(scope.Couple));
    }

    // Ending a couple is a state change, never a DELETE of rows: the history stays intact in case
    // the couple comes back, and nothing that references it breaks.
    private static async Task<IResult> End(HttpContext http, AiluDb db, TimeProvider clock, CancellationToken ct)
    {
        var scope = await CurrentUser.CoupleAsync(http.User, db, ct);
        if (scope is null) return Errors.NoCouple();

        var now = clock.GetUtcNow();
        scope.Couple.Status = CoupleStatus.Ended;
        scope.Couple.EndedAt = now;
        foreach (var m in scope.Couple.Members.Where(m => m.LeftAt is null)) m.LeftAt = now;
        await db.SaveChangesAsync(ct);
        return Results.NoContent();
    }
}
