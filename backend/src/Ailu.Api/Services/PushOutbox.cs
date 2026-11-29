using Ailu.Api.Data;
using Ailu.Api.Infrastructure;
using Microsoft.EntityFrameworkCore;
using Npgsql;

namespace Ailu.Api.Services;

// Sends a person at most one push of a kind a day. It records the push before sending it: a failed
// send loses one push, but a retry, a restart or a second API instance can never send two.
public sealed class PushOutbox(AiluDb db, IPushSender push, TimeProvider clock, ILogger<PushOutbox> log)
{
    public async Task<bool> SendOnceAsync(Guid userId, Guid coupleId, DateOnly day, PushKind kind, string title, string body,
        CancellationToken ct = default)
    {
        if (await db.PushLog.AnyAsync(p => p.UserId == userId && p.Date == day && p.Kind == kind, ct)) return false;

        var entry = new PushLog { UserId = userId, Date = day, Kind = kind, CoupleId = coupleId, SentAt = clock.GetUtcNow() };
        db.PushLog.Add(entry);
        try
        {
            await db.SaveChangesAsync(ct);
        }
        catch (DbUpdateException e) when (e.InnerException is PostgresException { SqlState: PostgresErrorCodes.UniqueViolation })
        {
            db.Entry(entry).State = EntityState.Detached; // another instance sent it
            return false;
        }

        await SendNowAsync(userId, kind.ToString(), title, body, ct);
        return true;
    }

    // Sends right away, with no once-a-day record: for pushes the caller limits itself (pings).
    public async Task SendNowAsync(Guid userId, string what, string title, string body, CancellationToken ct = default)
    {
        var tokens = await db.Devices.Where(d => d.UserId == userId).Select(d => d.PushToken).ToListAsync(ct);
        if (tokens.Count == 0) return;
        try
        {
            await push.SendAsync(tokens.Select(t => new PushMessage(t, title, body)).ToList(), ct);
        }
        catch (Exception e) when (e is not OperationCanceledException)
        {
            log.LogError(e, "Push {Kind} to {User} failed", what, userId);
        }
    }
}
