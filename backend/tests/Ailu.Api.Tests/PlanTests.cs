using System.Net.Http.Json;
using Ailu.Api.Data;
using Ailu.Api.Domain;
using Ailu.Api.Features.Billing;

namespace Ailu.Api.Tests;

public class PlanTests
{
    [Fact]
    public async Task The_plans_table_is_served_without_sign_in()
    {
        await using var api = await ApiFactory.StartAsync();
        var plans = (await api.CreateClient().GetFromJsonAsync<List<PlanDto>>("/v1/plans"))!;

        Assert.Equal(["free", "plus", "premium"], plans.Select(p => p.Plan));
        var (free, plus, premium) = (plans[0].Limits, plans[1].Limits, plans[2].Limits);
        Assert.Equal((50, 150, 500), (free.Photos, plus.Photos, premium.Photos));
        Assert.Equal((3, 10), (free.Goals!.Value, plus.Goals!.Value));
        Assert.Null(premium.Goals);
        Assert.Equal((10, 50), (free.CalendarPlans!.Value, plus.CalendarPlans!.Value));
        Assert.Null(premium.CalendarPlans);
        Assert.Equal((0, 0, 30), (free.AiPicksPerMonth, plus.AiPicksPerMonth, premium.AiPicksPerMonth));
        Assert.Equal((false, false, true), (free.Chess, plus.Chess, premium.Chess));
    }

    [Fact]
    public void Every_limit_grows_or_stays_from_Free_to_Plus_to_Premium()
    {
        static int Of(int? n) => n ?? int.MaxValue;
        var order = new[] { CouplePlan.Free, CouplePlan.Plus, CouplePlan.Premium }.Select(Plans.For).ToList();
        for (var i = 1; i < order.Count; i++)
        {
            var (lower, upper) = (order[i - 1], order[i]);
            Assert.True(upper.Photos >= lower.Photos && upper.StorageBytes >= lower.StorageBytes);
            Assert.True(Of(upper.Goals) >= Of(lower.Goals) && Of(upper.CalendarPlans) >= Of(lower.CalendarPlans));
            Assert.True(Of(upper.Countdowns) >= Of(lower.Countdowns) && Of(upper.Lists) >= Of(lower.Lists));
            Assert.True(upper.TasksPerDay >= lower.TasksPerDay && Of(upper.HistoryDays) >= Of(lower.HistoryDays));
            Assert.True(Of(upper.RecipesPerMeal) >= Of(lower.RecipesPerMeal) && Of(upper.Achievements) >= Of(lower.Achievements));
            Assert.True(Of(upper.LoveQuizzes) >= Of(lower.LoveQuizzes) && upper.AiPicksPerMonth >= lower.AiPicksPerMonth);
        }
    }
}
