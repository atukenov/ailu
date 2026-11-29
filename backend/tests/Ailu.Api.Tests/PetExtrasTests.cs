using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using Ailu.Api.Data;
using Ailu.Api.Domain;
using Ailu.Api.Features.Daily;
using Ailu.Api.Services;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;

namespace Ailu.Api.Tests;

public class PetExtrasTests
{
    private const string Url = "/v1/couple/pet/extras";

    private static async Task<PetExtrasDto> Ok(HttpResponseMessage res)
    {
        Assert.Equal(HttpStatusCode.OK, res.StatusCode);
        return (await res.Content.ReadFromJsonAsync<PetExtrasDto>())!;
    }

    private static async Task AssertConflict(HttpResponseMessage res, string code)
    {
        Assert.Equal(HttpStatusCode.Conflict, res.StatusCode);
        var body = await res.Content.ReadFromJsonAsync<JsonElement>();
        Assert.Equal(code, body.GetProperty("code").GetString());
    }

    private static async Task Update(ApiFactory api, int? best = null, CouplePlan? plan = null,
        int? streak = null)
    {
        using var scope = api.Services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<AiluDb>();
        if (best is int b) await db.Couples.ExecuteUpdateAsync(s => s.SetProperty(c => c.PetBestDays, b));
        if (plan is CouplePlan p) await db.Couples.ExecuteUpdateAsync(s => s.SetProperty(c => c.Plan, p));
        if (streak is int d)
            await db.Couples.ExecuteUpdateAsync(s => s.SetProperty(c => c.StreakDays, d).SetProperty(c => c.StreakLastDay, new DateOnly(2026, 9, 30)));
    }

    [Fact]
    public async Task Extras_are_won_by_the_streak_and_both_partners_see_them()
    {
        await using var api = await ApiFactory.StartAsync();
        var (a, b) = await api.PairAsync();

        // No pet yet: nothing to dress.
        await AssertConflict(await a.PutAsJsonAsync(Url, new { head = "tubeteika" }), "no_pet");
        await a.PutAsJsonAsync("/v1/couple/pet", new { kind = "foal" });

        var wardrobe = await Ok(await a.GetAsync(Url));
        Assert.Equal(0, wardrobe.BestDays);
        Assert.Equal(PetOutfitDto.None, wardrobe.Wears);
        Assert.Equal(PetExtras.All.Count, wardrobe.Items.Count);
        Assert.DoesNotContain(wardrobe.Items, i => i.Unlocked);
        Assert.Equal(new PetExtraDto("tubeteika", "head", 3, false, false), wardrobe.Items[0]);
        Assert.Equal(new PetExtraDto("saukele", "head", null, true, false), wardrobe.Items.Single(i => i.Id == "saukele"));

        await AssertConflict(await a.PutAsJsonAsync(Url, new { head = "tubeteika" }), "pet_extra_locked");

        // Three days in a row win the tubeteika; the streak is counted as it is won.
        await Update(api, streak: 2);
        var t = (await a.GetFromJsonAsync<TodayDto>("/v1/couple/today"))!;
        await a.PostAsync($"/v1/couple/tasks/{t.Task.Id}/accept", null);
        await b.PostAsync($"/v1/couple/tasks/{t.Task.Id}/accept", null);
        var pet = (await a.GetFromJsonAsync<TodayDto>("/v1/couple/today"))!.Streak.Pet!;
        Assert.Equal((3, 1), (pet.Days, pet.Extras));

        wardrobe = await Ok(await b.PutAsJsonAsync(Url, new { head = "tubeteika" }));
        Assert.Equal(3, wardrobe.BestDays);
        Assert.Equal(new PetOutfitDto("tubeteika", null, null), wardrobe.Wears);

        // The partner sees the pet wearing it.
        Assert.Equal(new PetOutfitDto("tubeteika", null, null), (await a.GetFromJsonAsync<TodayDto>("/v1/couple/today"))!.Streak.Pet!.Wears);

        // Wrong slot, unknown extra, a Premium one on a Free plan.
        Assert.Equal(HttpStatusCode.BadRequest, (await a.PutAsJsonAsync(Url, new { neck = "tubeteika" })).StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest, (await a.PutAsJsonAsync(Url, new { face = "monocle" })).StatusCode);
        await AssertConflict(await a.PutAsJsonAsync(Url, new { face = "sunglasses" }), "pet_extra_premium");

        // Taking everything off.
        wardrobe = await Ok(await a.PutAsJsonAsync(Url, new { head = "" }));
        Assert.Equal(PetOutfitDto.None, wardrobe.Wears);
    }

    [Fact]
    public async Task Won_extras_stay_won_after_the_streak_breaks()
    {
        await using var api = await ApiFactory.StartAsync();
        var (a, _) = await api.PairAsync();
        await a.PutAsJsonAsync("/v1/couple/pet", new { kind = "camel" });
        await Update(api, best: 30);

        // The streak is long gone, but 30 days once won everything up to the kalpak.
        var wardrobe = await Ok(await a.GetAsync(Url));
        Assert.Equal(["tubeteika", "flowers", "bell", "glasses", "kalpak"], wardrobe.Items.Where(i => i.Unlocked).Select(i => i.Id));
        wardrobe = await Ok(await a.PutAsJsonAsync(Url, new { head = "kalpak", neck = "bell", face = "glasses" }));
        Assert.Equal(new PetOutfitDto("kalpak", "bell", "glasses"), wardrobe.Wears);
        await AssertConflict(await a.PutAsJsonAsync(Url, new { neck = "tumar" }), "pet_extra_locked");

        var pet = (await a.GetFromJsonAsync<TodayDto>("/v1/couple/today"))!.Streak.Pet!;
        Assert.Equal((0, 5, new PetOutfitDto("kalpak", "bell", "glasses")), (pet.Days, pet.Extras, pet.Wears));
    }

    [Fact]
    public async Task Premium_extras_come_off_when_Premium_ends()
    {
        await using var api = await ApiFactory.StartAsync();
        var (a, _) = await api.PairAsync();
        await a.PutAsJsonAsync("/v1/couple/pet", new { kind = "leopard" });

        // Plus is not enough.
        await Update(api, plan: CouplePlan.Plus);
        await AssertConflict(await a.PutAsJsonAsync(Url, new { head = "saukele" }), "pet_extra_premium");

        await Update(api, plan: CouplePlan.Premium);
        var wardrobe = await Ok(await a.PutAsJsonAsync(Url, new { head = "saukele", neck = "bow", face = "sunglasses" }));
        Assert.Equal(new PetOutfitDto("saukele", "bow", "sunglasses"), wardrobe.Wears);
        Assert.Equal(3, (await a.GetFromJsonAsync<TodayDto>("/v1/couple/today"))!.Streak.Pet!.Extras);

        await Update(api, plan: CouplePlan.Free);
        Assert.Equal(PetOutfitDto.None, (await a.GetFromJsonAsync<TodayDto>("/v1/couple/today"))!.Streak.Pet!.Wears);
        Assert.Equal(PetOutfitDto.None, (await Ok(await a.GetAsync(Url))).Wears);

        // Back on Premium, the pet has them on again.
        await Update(api, plan: CouplePlan.Premium);
        Assert.Equal(new PetOutfitDto("saukele", "bow", "sunglasses"), (await a.GetFromJsonAsync<TodayDto>("/v1/couple/today"))!.Streak.Pet!.Wears);
    }

    [Fact]
    public void Catalog_is_well_formed()
    {
        Assert.Equal(PetExtras.All.Count, PetExtras.All.Select(e => e.Id).Distinct().Count());
        Assert.All(PetExtras.All, e => Assert.True(e.Id.Length <= PetExtras.IdMaxLength));
        Assert.All(PetExtras.All, e => Assert.True(e.Premium ^ e.UnlockDays is not null));
        Assert.Equal(3, PetExtras.NextUnlockAt(0));
        Assert.Equal(30, PetExtras.NextUnlockAt(21));
        Assert.Null(PetExtras.NextUnlockAt(100));
        Assert.Equal(7, PetExtras.UnlockedCount(100, CouplePlan.Free));
        Assert.Equal(10, PetExtras.UnlockedCount(100, CouplePlan.Premium));
    }

    [Fact]
    public void Best_streak_only_grows()
    {
        var c = new Couple { PetBestDays = 12 };
        StreakService.Apply(c, new StreakState(5, new DateOnly(2026, 10, 1), null));
        Assert.Equal(12, c.PetBestDays);
        StreakService.Apply(c, new StreakState(13, new DateOnly(2026, 10, 2), null));
        Assert.Equal(13, c.PetBestDays);
    }
}
