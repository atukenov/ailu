using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using Ailu.Api.Data;
using Ailu.Api.Domain;
using Ailu.Api.Features.Daily;
using Ailu.Api.Infrastructure;
using Ailu.Api.Services;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;

namespace Ailu.Api.Tests;

public class StreakRestoreTests
{
    [Fact]
    public async Task Three_free_restores_a_month_then_bought_ones()
    {
        await using var api = await ApiFactory.StartAsync();
        var (a, b) = await api.PairAsync();

        async Task NextDay(bool both)
        {
            if (both)
            {
                var t = (await a.GetFromJsonAsync<TodayDto>("/v1/couple/today"))!;
                await a.PostAsync($"/v1/couple/tasks/{t.Task.Id}/accept", null);
                await b.PostAsync($"/v1/couple/tasks/{t.Task.Id}/accept", null);
            }
            api.Clock.Advance(TimeSpan.FromDays(1));
            (a, b) = (await api.SignInAsync("+77010000001"), await api.SignInAsync("+77010000002"));
        }

        await NextDay(true);
        await NextDay(true);
        await NextDay(true);
        await NextDay(false);
        await NextDay(false); // missed two nights: the first is forgiven, the second breaks it

        var streak = (await a.GetFromJsonAsync<TodayDto>("/v1/couple/today"))!.Streak;
        Assert.Equal(0, streak.Days);
        Assert.Equal(new StreakRestoreDto(3, 1, 3, 3, 0, 0, 490, "kz.ailu.streak.restore", "streak_restore"), streak.Restore);

        // Free: no нұр is spent.
        var balance = (await a.GetFromJsonAsync<TodayDto>("/v1/couple/today"))!.Phase.Balance;
        var restored = await a.PostAsync("/v1/couple/streak/restore", null);
        Assert.Equal(HttpStatusCode.OK, restored.StatusCode);
        var dto = (await restored.Content.ReadFromJsonAsync<StreakDto>())!;
        Assert.Equal(3, dto.Days);
        Assert.Null(dto.Restore);
        await AssertConflict(await b.PostAsync("/v1/couple/streak/restore", null), "nothing_to_restore");
        Assert.Equal(balance, (await a.GetFromJsonAsync<TodayDto>("/v1/couple/today"))!.Phase.Balance);

        // The next break is two paid days, as this week's free night is used: the other two free restores.
        await NextDay(true);
        await NextDay(false);
        await NextDay(false);
        streak = (await a.GetFromJsonAsync<TodayDto>("/v1/couple/today"))!.Streak;
        Assert.Equal((2, 2, 0), (streak.Restore!.MissedDays, streak.Restore.FreeLeft, streak.Restore.ToBuy));
        Assert.Equal(HttpStatusCode.OK, (await a.PostAsync("/v1/couple/streak/restore", null)).StatusCode);

        // Past the three free ones, restores are bought. Three missed nights: at least two to buy.
        await NextDay(true);
        await NextDay(false);
        await NextDay(false);
        await NextDay(false);
        streak = (await a.GetFromJsonAsync<TodayDto>("/v1/couple/today"))!.Streak;
        var toBuy = streak.Restore!.ToBuy;
        Assert.True(toBuy >= 2);
        Assert.Equal((0, 0, streak.Restore.MissedDays), (streak.Restore.FreeLeft, streak.Restore.Bought, toBuy));
        await AssertConflict(await a.PostAsync("/v1/couple/streak/restore", null), "restores_to_buy");

        // Bought restores wait until there are enough; the last one restores the streak straight away.
        for (var i = 1; i <= toBuy; i++)
        {
            api.Apple.Products[$"t{i}"] = Paid($"t{i}");
            var bought = await b.PostAsJsonAsync("/v1/couple/streak/restores/apple", new { transactionId = $"t{i}" });
            Assert.Equal(HttpStatusCode.OK, bought.StatusCode);
            dto = (await bought.Content.ReadFromJsonAsync<StreakDto>())!;
            if (i < toBuy) Assert.Equal((i, toBuy - i), (dto.Restore!.Bought, dto.Restore.ToBuy));
        }
        Assert.True(dto.Days > 0);
        Assert.Null(dto.Restore);

        // Handing the same purchase over again changes nothing.
        Assert.Equal(HttpStatusCode.OK, (await a.PostAsJsonAsync("/v1/couple/streak/restores/apple", new { transactionId = "t1" })).StatusCode);
        using var scope = api.Services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<AiluDb>();
        Assert.Equal(toBuy, await db.StreakRestorePurchases.CountAsync(p => p.UsedAt != null));
        Assert.Equal(3 + toBuy, await db.StreakRestoreDays.CountAsync());
        Assert.Equal(toBuy, await db.StreakRestoreDays.CountAsync(d => d.PurchaseId != null));
    }

    [Fact]
    public async Task Free_restores_come_back_next_month_and_bought_ones_wait()
    {
        await using var api = await ApiFactory.StartAsync();
        var (a, b) = await api.PairAsync();
        using (var scope = api.Services.CreateScope())
        {
            var db = scope.ServiceProvider.GetRequiredService<AiluDb>();
            var id = (await db.Couples.SingleAsync()).Id;
            foreach (var day in new[] { 5, 6, 7 })
                db.StreakRestoreDays.Add(new StreakRestoreDay { CoupleId = id, Day = new DateOnly(2026, 9, day), UsedAt = api.Clock.GetUtcNow().AddDays(-20) });
            await db.SaveChangesAsync();
        }

        // A restore bought with nothing to restore is kept for later.
        api.Google.Products["tok"] = Paid("tok", StoreProvider.Google);
        var res = await a.PostAsJsonAsync("/v1/couple/streak/restores/google", new { purchaseToken = "tok" });
        Assert.Equal(HttpStatusCode.OK, res.StatusCode);

        // 47 days up to 28 September, today is 1 October: two missed days, the week's free night used.
        using (var scope = api.Services.CreateScope())
            await scope.ServiceProvider.GetRequiredService<AiluDb>().Couples.ExecuteUpdateAsync(s => s
                .SetProperty(c => c.StreakDays, 47)
                .SetProperty(c => c.StreakLastDay, new DateOnly(2026, 9, 28))
                .SetProperty(c => c.StreakForgivenOn, new DateOnly(2026, 9, 26)));
        var streak = (await a.GetFromJsonAsync<TodayDto>("/v1/couple/today"))!.Streak;
        Assert.Equal(new StreakRestoreDto(47, 2, 3, 3, 1, 0, 490, "kz.ailu.streak.restore", "streak_restore"), streak.Restore);

        // The September restores don't count in October; free ones are used before the bought one.
        Assert.Equal(HttpStatusCode.OK, (await b.PostAsync("/v1/couple/streak/restore", null)).StatusCode);
        using (var scope = api.Services.CreateScope())
            Assert.Null((await scope.ServiceProvider.GetRequiredService<AiluDb>().StreakRestorePurchases.SingleAsync()).UsedAt);
    }

    [Fact]
    public async Task Restore_purchases_are_checked_with_the_store()
    {
        await using var api = await ApiFactory.StartAsync();
        var (a, _) = await api.PairAsync();
        api.Apple.Products["refunded"] = Paid("refunded") with { Paid = false };
        api.Apple.Products["story"] = new StoreProductPurchase(StoreProvider.Apple, "story", "kz.ailu.story.year", true, false);
        api.Apple.Products["theirs"] = Paid("theirs", account: Guid.NewGuid().ToString());

        Assert.Equal(HttpStatusCode.NotFound, (await a.PostAsJsonAsync("/v1/couple/streak/restores/apple", new { transactionId = "refunded" })).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, (await a.PostAsJsonAsync("/v1/couple/streak/restores/apple", new { transactionId = "story" })).StatusCode);
        await AssertConflict(await a.PostAsJsonAsync("/v1/couple/streak/restores/apple", new { transactionId = "theirs" }), "purchase_other_account");
        Assert.Equal(HttpStatusCode.BadRequest, (await a.PostAsJsonAsync("/v1/couple/streak/restores/apple", new { transactionId = "" })).StatusCode);

        // A purchase another couple already used stays theirs.
        api.Apple.Products["t1"] = Paid("t1");
        Assert.Equal(HttpStatusCode.OK, (await a.PostAsJsonAsync("/v1/couple/streak/restores/apple", new { transactionId = "t1" })).StatusCode);
        var (c, _) = await api.PairAsync("+77010000003", "+77010000004");
        await AssertConflict(await c.PostAsJsonAsync("/v1/couple/streak/restores/apple", new { transactionId = "t1" }), "purchase_other_account");
    }

    [Fact]
    public async Task Pet_grows_with_the_streak_and_reacts()
    {
        await using var api = await ApiFactory.StartAsync();
        var (a, b) = await api.PairAsync();
        Assert.Null((await a.GetFromJsonAsync<TodayDto>("/v1/couple/today"))!.Streak.Pet);

        Assert.Equal(HttpStatusCode.BadRequest, (await a.PutAsJsonAsync("/v1/couple/pet", new { kind = "dragon" })).StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest, (await a.PutAsJsonAsync("/v1/couple/pet", new { kind = "1" })).StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest,
            (await a.PutAsJsonAsync("/v1/couple/pet", new { kind = "foal", name = new string('а', 25) })).StatusCode);
        var set = await a.PutAsJsonAsync("/v1/couple/pet", new { kind = "leopard", name = "  Барсик " });
        Assert.Equal(HttpStatusCode.OK, set.StatusCode);
        Assert.Equal(new PetDto("leopard", "Барсик", 0, "asleep", 0, 3, PetOutfitDto.None, 0), (await set.Content.ReadFromJsonAsync<StreakDto>())!.Pet);

        // The partner sees the same pet.
        Assert.Equal("leopard", (await b.GetFromJsonAsync<TodayDto>("/v1/couple/today"))!.Streak.Pet!.Kind);

        using (var scope = api.Services.CreateScope())
            await scope.ServiceProvider.GetRequiredService<AiluDb>().Couples.ExecuteUpdateAsync(s => s
                .SetProperty(c => c.StreakDays, 29)
                .SetProperty(c => c.StreakLastDay, new DateOnly(2026, 9, 30)));
        Assert.Equal(new PetDto("leopard", "Барсик", 2, "waiting", 29, 30, PetOutfitDto.None, 0),
            (await a.GetFromJsonAsync<TodayDto>("/v1/couple/today"))!.Streak.Pet);

        var t = (await a.GetFromJsonAsync<TodayDto>("/v1/couple/today"))!;
        await a.PostAsync($"/v1/couple/tasks/{t.Task.Id}/accept", null);
        await b.PostAsync($"/v1/couple/tasks/{t.Task.Id}/accept", null);
        Assert.Equal(new PetDto("leopard", "Барсик", 3, "happy", 30, 100, PetOutfitDto.None, 5),
            (await a.GetFromJsonAsync<TodayDto>("/v1/couple/today"))!.Streak.Pet);

        // Three days later (one forgiven) the streak is broken: the pet keeps its size and is sad.
        api.Clock.Advance(TimeSpan.FromDays(3));
        (a, b) = (await api.SignInAsync("+77010000001"), await api.SignInAsync("+77010000002"));
        Assert.Equal(new PetDto("leopard", "Барсик", 3, "sad", 30, 100, PetOutfitDto.None, 5),
            (await a.GetFromJsonAsync<TodayDto>("/v1/couple/today"))!.Streak.Pet);

        var restored = (await (await a.PostAsync("/v1/couple/streak/restore", null)).Content.ReadFromJsonAsync<StreakDto>())!;
        Assert.Equal(new PetDto("leopard", "Барсик", 3, "revived", 30, 100, PetOutfitDto.None, 5), restored.Pet);

        // Renaming keeps the pet; an empty name clears it.
        var renamed = await b.PutAsJsonAsync("/v1/couple/pet", new { kind = "camel", name = "" });
        Assert.Equal(new PetDto("camel", null, 3, "revived", 30, 100, PetOutfitDto.None, 5), (await renamed.Content.ReadFromJsonAsync<StreakDto>())!.Pet);
    }

    [Theory]
    [InlineData(0, 0)]
    [InlineData(2, 0)]
    [InlineData(3, 1)]
    [InlineData(6, 1)]
    [InlineData(7, 2)]
    [InlineData(29, 2)]
    [InlineData(30, 3)]
    [InlineData(99, 3)]
    [InlineData(100, 4)]
    [InlineData(1000, 4)]
    public void Pet_stages(int days, int stage)
    {
        Assert.Equal(stage, Pet.StageOf(days));
        Assert.Equal(stage == 4 ? null : Pet.StageStarts[stage + 1], Pet.NextStageAt(days));
    }

    private static StoreProductPurchase Paid(string id, StoreProvider provider = StoreProvider.Apple, string? account = null) =>
        new(provider, id, provider == StoreProvider.Apple ? "kz.ailu.streak.restore" : "streak_restore", true, false, account);

    private static async Task AssertConflict(HttpResponseMessage res, string code)
    {
        Assert.Equal(HttpStatusCode.Conflict, res.StatusCode);
        var body = await res.Content.ReadFromJsonAsync<JsonElement>();
        Assert.Equal(code, body.GetProperty("code").GetString());
    }
}
