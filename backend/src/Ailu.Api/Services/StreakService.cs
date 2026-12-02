using Ailu.Api.Data;
using Ailu.Api.Domain;
using Ailu.Api.Infrastructure;
using Microsoft.EntityFrameworkCore;
using Npgsql;

namespace Ailu.Api.Services;

// What bringing the broken streak back takes: one restore per missed day. FreeLeft are this month's free ones,
// Bought the restores the couple bought and has not used yet, ToBuy what is still missing. The product ids
// and placeholder price are for the app's store purchase of one more restore.
public sealed record StreakRestoreDto(int Days, int MissedDays, int FreeLeft, int FreePerMonth, int Bought, int ToBuy,
    int PriceKzt, string AppleProductId, string GoogleProductId);

// MeToday / PartnerToday: whether the person asking, and their partner, did something shared today. The day
// counts toward the streak once both have (then LastDay is today), so the app can say what is still missing.
public sealed record StreakDto(int Days, DateOnly? LastDay, StreakRestoreDto? Restore, PetDto? Pet,
    bool MeToday = false, bool PartnerToday = false);

public enum RestoreClaim { Ok, NotFound, OtherAccount }

// Streak restores bring back a streak that missed days broke. Every couple has three free restores a month;
// a missed day past those uses a restore bought in the store (Lev, 2026-11-29). Restores no longer cost нұр.
public sealed class StreakService(AiluDb db, IEnumerable<IStoreClient> stores, BillingOptions options, TimeProvider clock,
    ILogger<StreakService> log)
{
    public static StreakState StateOf(Couple c) =>
        new(c.StreakDays, c.StreakLastDay, c.StreakForgivenOn, c.StreakLostDays, c.StreakLostLastDay, c.StreakRestartedOn);

    public static void Apply(Couple c, StreakState s)
    {
        c.StreakDays = s.Days;
        c.StreakLastDay = s.LastDay;
        c.StreakForgivenOn = s.ForgivenOn;
        c.StreakLostDays = s.LostDays;
        c.StreakLostLastDay = s.LostLastDay;
        c.StreakRestartedOn = s.RestartedOn;
        // The pet's extras are won by the longest streak ever, so they stay won when a streak breaks.
        c.PetBestDays = Math.Max(c.PetBestDays, s.Days);
    }

    public async Task<StreakDto> DtoAsync(Couple c, DateOnly today, Guid viewer, CancellationToken ct = default)
    {
        var s = StateOf(c);
        var offer = Streak.Offer(s, today);

        StreakRestoreDto? restore = null;
        if (offer is not null)
        {
            var freeLeft = await FreeLeftAsync(c, today, ct);
            var bought = await BoughtLeftAsync(c, ct);
            var missed = offer.MissedDays.Count;
            var product = options.StreakRestore;
            restore = new StreakRestoreDto(offer.Days, missed, freeLeft, Plans.FreeStreakRestoresPerMonth, bought,
                Math.Max(0, missed - freeLeft - bought), product.PriceKzt, product.AppleProductId, product.GoogleProductId);
        }

        var pet = c.PetKind is PetKind kind
            ? Pet.Of(kind, c.PetName, s, today, offer, c.StreakRestoredOn, PetExtras.Wears(c), PetExtras.UnlockedCount(c.PetBestDays, c.Plan))
            : null;
        var active = await db.CoupleActivities.AsNoTracking()
            .Where(a => a.CoupleId == c.Id && a.Date == today).Select(a => a.UserId).ToListAsync(ct);
        return new StreakDto(Streak.Current(s, today), c.StreakLastDay, restore, pet,
            active.Contains(viewer), active.Any(u => u != viewer));
    }

    public async Task<IResult> RestoreAsync(Couple c, Guid viewer, CancellationToken ct = default)
    {
        var today = CoupleCalendar.Today(c, clock);
        var s = StateOf(c);
        var offer = Streak.Offer(s, today);
        if (offer is null) return Errors.Conflict("nothing_to_restore", "Серия не прерывалась, восстанавливать нечего.");

        var days = offer.MissedDays;
        var free = Math.Min(days.Count, await FreeLeftAsync(c, today, ct));
        var paid = days.Count - free;
        var purchases = paid == 0
            ? []
            : await db.StreakRestorePurchases.Where(p => p.CoupleId == c.Id && p.UsedAt == null)
                .OrderBy(p => p.PurchasedAt).Select(p => p.Id).Take(paid).ToListAsync(ct);
        if (purchases.Count < paid)
            return Errors.Conflict("restores_to_buy", "Бесплатные восстановления на этот месяц закончились. Докупите недостающие.");

        var now = clock.GetUtcNow();
        await using var tx = await db.Database.BeginTransactionAsync(ct);
        // Each bought restore is taken in one statement, so two restores at once can't both use it.
        foreach (var id in purchases)
        {
            var taken = await db.StreakRestorePurchases.Where(p => p.Id == id && p.UsedAt == null)
                .ExecuteUpdateAsync(u => u.SetProperty(p => p.UsedAt, now), ct);
            if (taken == 0) return Errors.Conflict("already_restored", "Серию уже восстановили.");
        }

        for (var i = 0; i < days.Count; i++)
            db.StreakRestoreDays.Add(new StreakRestoreDay
            {
                CoupleId = c.Id, Day = days[i], PurchaseId = i < free ? null : purchases[i - free], UsedAt = now
            });
        Apply(c, Streak.Restore(s, today, offer));
        c.StreakRestoredOn = today;

        try
        {
            await db.SaveChangesAsync(ct);
            await tx.CommitAsync(ct);
        }
        catch (DbUpdateException e) when (e.InnerException is PostgresException { SqlState: PostgresErrorCodes.UniqueViolation })
        {
            // The partner restored the same days a moment earlier; the rollback gives the bought restores back.
            return Errors.Conflict("already_restored", "Серию уже восстановили.");
        }

        await db.Entry(c).ReloadAsync(ct);
        return Results.Ok(await DtoAsync(c, today, viewer, ct));
    }

    // The app bought one restore in the store and hands the purchase here. The store decides whether it was paid
    // for. A purchase handed over twice (the app retried, or it was found again on launch) counts once. When the
    // couple now has enough restores for the broken streak, it is restored straight away.
    public async Task<IResult> ClaimAsync(CoupleScope scope, StoreProvider provider, string storeId, CancellationToken ct = default)
    {
        var c = scope.Couple;
        var existing = await db.StreakRestorePurchases.AsNoTracking()
            .SingleOrDefaultAsync(p => p.Provider == provider && p.StoreId == storeId, ct);
        if (existing is not null)
            return existing.CoupleId == c.Id
                ? await AfterClaimAsync(c, scope.UserId, ct)
                : Errors.Conflict("purchase_other_account", "Эта покупка уже засчитана другой паре.");

        var store = stores.Single(s => s.Provider == provider);
        var product = options.StreakRestore;
        StoreProductPurchase? purchase;
        try
        {
            purchase = await store.FetchProductAsync(product.StoreProductId(provider), storeId, ct);
        }
        catch (StoreUnavailableException)
        {
            return Errors.Unavailable("store_unavailable", "Не получилось связаться с магазином. Попробуйте чуть позже.");
        }
        if (purchase is not { Paid: true }) return Errors.NotFound("purchase_not_found", "Магазин не нашёл эту покупку.");
        if (purchase.AccountId is { Length: > 0 } account && !string.Equals(account, scope.UserId.ToString(), StringComparison.OrdinalIgnoreCase))
            return Errors.Conflict("purchase_other_account", "Эта покупка сделана в другом аккаунте Ailu.");

        db.StreakRestorePurchases.Add(new StreakRestorePurchase
        {
            Id = Guid.NewGuid(), CoupleId = c.Id, PayerUserId = scope.UserId, Provider = provider, StoreId = purchase.StoreId,
            ProductId = purchase.ProductId, Sandbox = purchase.Sandbox, PurchasedAt = clock.GetUtcNow()
        });
        try
        {
            await db.SaveChangesAsync(ct);
        }
        catch (DbUpdateException e) when (e.InnerException is PostgresException { SqlState: PostgresErrorCodes.UniqueViolation })
        {
            // The same purchase handed over twice at once: the first one counted it.
            db.ChangeTracker.Clear();
        }

        if (purchase.NeedsAcknowledge)
        {
            try
            {
                await store.AcknowledgeProductAsync(purchase, ct);
            }
            catch (StoreUnavailableException e)
            {
                // The app consumes the purchase after this answer, which acknowledges it too.
                log.LogWarning(e, "Could not acknowledge streak restore purchase for couple {Couple}", c.Id);
            }
        }
        return await AfterClaimAsync(c, scope.UserId, ct);
    }

    private async Task<IResult> AfterClaimAsync(Couple c, Guid viewer, CancellationToken ct)
    {
        var today = CoupleCalendar.Today(c, clock);
        var dto = await DtoAsync(c, today, viewer, ct);
        if (dto.Restore is { ToBuy: 0 })
        {
            var restored = await RestoreAsync(c, viewer, ct);
            if (restored is IStatusCodeHttpResult { StatusCode: StatusCodes.Status200OK }) return restored;
            // Not restored after all (the partner was quicker): show the couple as it is now.
            db.ChangeTracker.Clear();
            dto = await DtoAsync(await db.Couples.AsNoTracking().SingleAsync(x => x.Id == c.Id, ct), today, viewer, ct);
        }
        return Results.Ok(dto);
    }

    private Task<int> BoughtLeftAsync(Couple c, CancellationToken ct) =>
        db.StreakRestorePurchases.CountAsync(p => p.CoupleId == c.Id && p.UsedAt == null, ct);

    // Free restores are counted per calendar month in the couple's time zone.
    private async Task<int> FreeLeftAsync(Couple c, DateOnly today, CancellationToken ct)
    {
        var since = clock.GetUtcNow().AddDays(-32);
        var times = await db.StreakRestoreDays
            .Where(d => d.CoupleId == c.Id && d.PurchaseId == null && d.UsedAt >= since)
            .Select(d => d.UsedAt).ToListAsync(ct);
        var used = times.Count(t => CoupleCalendar.DayOf(c, t) is var d && d.Year == today.Year && d.Month == today.Month);
        return Math.Max(0, Plans.FreeStreakRestoresPerMonth - used);
    }
}
