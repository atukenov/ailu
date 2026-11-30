using System.Net;
using System.Net.Http.Json;
using Ailu.Api.Data;
using Ailu.Api.Features.Recipes;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using Catalog = Ailu.Api.Domain.Recipes;

namespace Ailu.Api.Tests;

public class RecipeTests
{
    private static async Task<RecipesDto> All(HttpClient client) =>
        (await client.GetFromJsonAsync<RecipesDto>("/v1/couple/recipes"))!;

    private static async Task<RecipeDto> Ok(HttpResponseMessage res)
    {
        Assert.Equal(HttpStatusCode.OK, res.StatusCode);
        return (await res.Content.ReadFromJsonAsync<RecipeDto>())!;
    }

    private static async Task<string?> Code(HttpResponseMessage res) =>
        (await res.Content.ReadFromJsonAsync<System.Text.Json.JsonElement>()).GetProperty("code").GetString();

    private static async Task SetPlan(ApiFactory api, CouplePlan plan)
    {
        using var scope = api.Services.CreateScope();
        await scope.ServiceProvider.GetRequiredService<AiluDb>().Couples
            .ExecuteUpdateAsync(s => s.SetProperty(c => c.Plan, plan));
    }

    [Fact]
    public void The_catalog_has_three_free_recipes_for_each_meal()
    {
        Assert.Equal(Catalog.All.Count, Catalog.All.Select(r => r.Id).Distinct().Count());
        foreach (var meal in new[] { Catalog.Breakfast, Catalog.Lunch, Catalog.Dinner })
        {
            Assert.Equal(3, Catalog.All.Count(r => r.Meal == meal && r.Free));
            Assert.Equal(8, Catalog.All.Count(r => r.Meal == meal));
        }
    }

    [Fact]
    public async Task Free_couples_get_three_recipes_a_meal_and_paid_ones_all()
    {
        await using var api = await ApiFactory.StartAsync();
        var (a, _) = await api.PairAsync();

        var free = await All(a);
        Assert.Equal("free", free.Plan);
        Assert.Equal(3, free.FreePerMeal);
        Assert.Equal(Catalog.All.Count, free.Items.Count);
        Assert.Equal(9, free.Items.Count(r => r.Open));
        Assert.True(free.Items.Single(r => r.Id == "beshbarmak").Open);
        Assert.False(free.Items.Single(r => r.Id == "plov").Open);

        var locked = await a.PostAsync("/v1/couple/recipes/plov/saved", null);
        Assert.Equal(HttpStatusCode.Forbidden, locked.StatusCode);
        Assert.Equal("recipe_plan", await Code(locked));
        Assert.Equal(HttpStatusCode.Forbidden, (await a.PostAsync("/v1/couple/recipes/plov/cooked", null)).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, (await a.PostAsync("/v1/couple/recipes/pizza-hut/saved", null)).StatusCode);

        await SetPlan(api, CouplePlan.Plus);
        Assert.All((await All(a)).Items, r => Assert.True(r.Open));
    }

    [Fact]
    public async Task Saved_recipes_are_shared_and_either_partner_can_unsave()
    {
        await using var api = await ApiFactory.StartAsync();
        var (a, b) = await api.PairAsync();

        var saved = await Ok(await a.PostAsync("/v1/couple/recipes/syrniki/saved", null));
        Assert.True(saved.Saved);
        Assert.True(saved.SavedByMe);
        await Ok(await a.PostAsync("/v1/couple/recipes/syrniki/saved", null)); // twice is fine

        var seen = (await All(b)).Items.Single(r => r.Id == "syrniki");
        Assert.True(seen.Saved);
        Assert.False(seen.SavedByMe);

        var gone = await Ok(await b.DeleteAsync("/v1/couple/recipes/syrniki/saved"));
        Assert.False(gone.Saved);
        Assert.False((await All(a)).Items.Single(r => r.Id == "syrniki").Saved);
    }

    [Fact]
    public async Task Cooking_is_marked_once_a_day_and_counts_up_over_days()
    {
        await using var api = await ApiFactory.StartAsync();
        var (a, b) = await api.PairAsync();

        var first = await Ok(await a.PostAsync("/v1/couple/recipes/lagman/cooked", null));
        Assert.Equal(1, first.Cooked);
        Assert.True(first.CookedToday);
        var again = await Ok(await b.PostAsync("/v1/couple/recipes/lagman/cooked", null));
        Assert.Equal(1, again.Cooked); // the partner's tap the same day changes nothing

        api.Clock.Advance(TimeSpan.FromDays(1));
        a = await api.SignInAsync("+77010000001");
        Assert.False((await All(a)).Items.Single(r => r.Id == "lagman").CookedToday);
        var second = await Ok(await a.PostAsync("/v1/couple/recipes/lagman/cooked", null));
        Assert.Equal(2, second.Cooked);

        // A mistaken tap is taken back; yesterday stays.
        var undone = await Ok(await a.DeleteAsync("/v1/couple/recipes/lagman/cooked"));
        Assert.Equal(1, undone.Cooked);
        Assert.False(undone.CookedToday);
        Assert.NotNull(undone.LastCookedOn);
    }

    [Fact]
    public async Task What_a_couple_kept_on_a_paid_plan_stays_open_after_it_ends()
    {
        await using var api = await ApiFactory.StartAsync();
        var (a, _) = await api.PairAsync();
        await SetPlan(api, CouplePlan.Premium);
        await Ok(await a.PostAsync("/v1/couple/recipes/plov/saved", null));
        await Ok(await a.PostAsync("/v1/couple/recipes/manty/cooked", null));

        await SetPlan(api, CouplePlan.Free);
        var items = (await All(a)).Items;
        Assert.True(items.Single(r => r.Id == "plov").Open);
        Assert.True(items.Single(r => r.Id == "manty").Open);
        Assert.False(items.Single(r => r.Id == "fish-foil").Open);
        Assert.Equal(11, items.Count(r => r.Open));
        await Ok(await a.PostAsync("/v1/couple/recipes/plov/cooked", null)); // still cookable
    }
}
