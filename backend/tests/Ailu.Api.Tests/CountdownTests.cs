using System.Net;
using System.Net.Http.Json;
using Ailu.Api.Data;
using Ailu.Api.Domain;
using Ailu.Api.Features.Countdowns;
using Ailu.Api.Features.Widget;
using Ailu.Api.Services;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;

namespace Ailu.Api.Tests;

// The test clock starts on 1 October 2026, 11:00 in Almaty.
public class CountdownTests
{
    private static Task<HttpResponseMessage> Add(HttpClient client, string title, string kind, string date, bool? yearly = null) =>
        client.PostAsJsonAsync("/v1/couple/countdowns", new { title, kind, date, yearly });

    private static async Task<CountdownDto> Created(HttpResponseMessage res)
    {
        Assert.Equal(HttpStatusCode.Created, res.StatusCode);
        return (await res.Content.ReadFromJsonAsync<CountdownDto>())!;
    }

    private static async Task<CountdownList> List(HttpClient client) =>
        (await client.GetFromJsonAsync<CountdownList>("/v1/couple/countdowns"))!;

    private static async Task SetPlan(ApiFactory api, CouplePlan plan)
    {
        using var scope = api.Services.CreateScope();
        await scope.ServiceProvider.GetRequiredService<AiluDb>().Couples.ExecuteUpdateAsync(s => s.SetProperty(c => c.Plan, plan));
    }

    private static async Task RunJob(ApiFactory api)
    {
        using var scope = api.Services.CreateScope();
        await scope.ServiceProvider.GetRequiredService<DailyPushJob>().RunOnceAsync();
    }

    private static DateTimeOffset Almaty(int month, int day, int hour, int minute = 0) =>
        new DateTimeOffset(2026, month, day, hour, minute, 0, TimeSpan.FromHours(5)).ToUniversalTime();

    [Fact]
    public async Task Both_partners_see_a_countdown_nearest_first()
    {
        await using var api = await ApiFactory.StartAsync();
        var (a, b) = await api.PairAsync();
        await SetPlan(api, CouplePlan.Plus);

        var trip = await Created(await Add(a, "  Бурабай  ", "trip", "2026-10-13"));
        Assert.Equal("Бурабай", trip.Title);
        Assert.Equal(12, trip.DaysLeft);
        Assert.False(trip.Yearly);
        Assert.True(trip.CreatedByMe);
        await Created(await Add(a, "Скоро увидимся", "meeting", "2026-10-03"));

        var seen = await List(b);
        Assert.Equal(["Скоро увидимся", "Бурабай"], seen.Items.Select(c => c.Title));
        Assert.Equal([2, 12], seen.Items.Select(c => c.DaysLeft));
        Assert.All(seen.Items, c => Assert.False(c.CreatedByMe));
        Assert.Equal(2, seen.Active);
        Assert.Equal(10, seen.Limit);
    }

    [Fact]
    public async Task A_yearly_anniversary_counts_to_its_next_date()
    {
        await using var api = await ApiFactory.StartAsync();
        var (a, _) = await api.PairAsync();

        // Anniversaries repeat by default and may start in the past.
        var wedding = await Created(await Add(a, "Годовщина свадьбы", "anniversary", "2020-09-15"));
        Assert.True(wedding.Yearly);
        Assert.Equal(new DateOnly(2027, 9, 15), wedding.NextDate);
        Assert.Equal(7, wedding.Years);
        Assert.False(wedding.Past);

        var leap = await Created(await Add(a, "Первая встреча", "anniversary", "2024-02-29"));
        Assert.Equal(new DateOnly(2027, 2, 28), leap.NextDate);

        // A one-off countdown has to point to today or later.
        var res = await Add(a, "Вчера", "other", "2026-09-30");
        Assert.Equal(HttpStatusCode.BadRequest, res.StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest, (await Add(a, "", "trip", "2026-12-01")).StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest, (await Add(a, "Марс", "trip", "2040-01-01")).StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest, (await Add(a, "Что-то", "party", "2026-12-01")).StatusCode);
    }

    [Fact]
    public async Task Free_couples_keep_two_and_a_past_one_frees_its_slot()
    {
        await using var api = await ApiFactory.StartAsync();
        var (a, b) = await api.PairAsync();

        await Created(await Add(a, "Встреча", "meeting", "2026-10-02"));
        await Created(await Add(b, "Свадьба", "wedding", "2027-06-12"));
        Assert.False((await List(a)).CanCreate);

        var full = await Add(a, "Отпуск", "trip", "2026-12-20");
        Assert.Equal(HttpStatusCode.Conflict, full.StatusCode);
        Assert.Contains("countdown_limit", await full.Content.ReadAsStringAsync());

        // Two days later the meeting is over: it moves to the past and the slot is free again.
        api.Clock.Advance(TimeSpan.FromDays(2));
        a = await api.SignInAsync("+77010000001"); // the first access token has expired by now
        var list = await List(a);
        Assert.Equal(["Свадьба"], list.Items.Select(c => c.Title));
        Assert.Equal(["Встреча"], list.Past.Select(c => c.Title));
        Assert.True(list.CanCreate);
        await Created(await Add(a, "Отпуск", "trip", "2026-12-20"));

        // Moving the past one to a new day would take a third slot.
        var past = list.Past.Single();
        var moved = await a.PatchAsJsonAsync($"/v1/couple/countdowns/{past.Id}", new { date = "2026-11-01" });
        Assert.Equal(HttpStatusCode.Conflict, moved.StatusCode);

        await SetPlan(api, CouplePlan.Premium);
        Assert.Null((await List(a)).Limit);
        moved = await a.PatchAsJsonAsync($"/v1/couple/countdowns/{past.Id}", new { date = "2026-11-01", title = "Снова вместе" });
        Assert.Equal(HttpStatusCode.OK, moved.StatusCode);
        Assert.Equal("Снова вместе", (await moved.Content.ReadFromJsonAsync<CountdownDto>())!.Title);
    }

    [Fact]
    public async Task Either_partner_changes_or_removes_a_countdown_but_not_another_couples()
    {
        await using var api = await ApiFactory.StartAsync();
        var (a, b) = await api.PairAsync();
        var (c, _) = await api.PairAsync("+77010000003", "+77010000004");
        var trip = await Created(await Add(a, "Алматы", "trip", "2026-11-01"));

        Assert.Equal(HttpStatusCode.NotFound, (await c.DeleteAsync($"/v1/couple/countdowns/{trip.Id}")).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound,
            (await c.PatchAsJsonAsync($"/v1/couple/countdowns/{trip.Id}", new { title = "Чужое" })).StatusCode);

        var changed = await b.PatchAsJsonAsync($"/v1/couple/countdowns/{trip.Id}", new { kind = "meeting", yearly = true });
        var dto = (await changed.Content.ReadFromJsonAsync<CountdownDto>())!;
        Assert.Equal("meeting", dto.Kind);
        Assert.True(dto.Yearly);

        var left = await b.DeleteAsync($"/v1/couple/countdowns/{trip.Id}");
        Assert.Equal(HttpStatusCode.OK, left.StatusCode);
        Assert.Empty((await List(a)).Items);
    }

    [Fact]
    public async Task The_partner_hears_about_a_new_countdown()
    {
        await using var api = await ApiFactory.StartAsync();
        var (a, b) = await api.PairAsync();
        (await b.PutAsJsonAsync("/v1/me/devices", new { pushToken = "token-b", platform = "ios" })).EnsureSuccessStatusCode();
        (await a.PatchAsJsonAsync("/v1/me", new { birthDate = "1997-03-08", gender = "male", married = false })).EnsureSuccessStatusCode();

        await Created(await Add(a, "Бурабай", "trip", "2026-10-06"));
        var push = Assert.Single(api.Push.Sent);
        Assert.Equal("token-b", push.To);
        Assert.Contains("добавил обратный отсчёт", push.Title);
        Assert.Equal("«Бурабай» — через 5 дней.", push.Body);
    }

    [Fact]
    public async Task Midday_push_on_the_day_wins_over_an_occasion()
    {
        await using var api = await ApiFactory.StartAsync();
        var (a, b) = await api.PairAsync();
        (await a.PutAsJsonAsync("/v1/me/devices", new { pushToken = "token-a", platform = "ios" })).EnsureSuccessStatusCode();
        // Her birthday is on the trip's day: the trip push goes, the birthday one doesn't.
        (await b.PatchAsJsonAsync("/v1/me", new { birthDate = "1999-10-04", gender = "female", married = false })).EnsureSuccessStatusCode();
        await Created(await Add(b, "Бурабай", "trip", "2026-10-04"));
        api.Push.Sent.Clear();

        api.Clock.SetUtcNow(Almaty(10, 3, 12, 30));
        await RunJob(api);
        Assert.DoesNotContain(api.Push.Sent, p => p.Title.Contains("путь"));
        api.Push.Sent.Clear();

        api.Clock.SetUtcNow(Almaty(10, 4, 12, 30));
        await RunJob(api);
        await RunJob(api);
        var push = Assert.Single(api.Push.Sent);
        Assert.Equal("Сегодня в путь ✈️", push.Title);
        Assert.Contains("«Бурабай»", push.Body);
    }

    [Fact]
    public async Task Widget_shows_the_nearest_countdown()
    {
        await using var api = await ApiFactory.StartAsync();
        var (a, _) = await api.PairAsync();
        Assert.Null((await a.GetFromJsonAsync<WidgetDto>("/v1/couple/widget"))!.Countdown);

        await Created(await Add(a, "Свадьба", "wedding", "2027-06-12"));
        await Created(await Add(a, "Встреча", "meeting", "2026-10-01"));
        var w = (await a.GetFromJsonAsync<WidgetDto>("/v1/couple/widget"))!.Countdown!;
        Assert.Equal("Встреча", w.Title);
        Assert.Equal(0, w.DaysLeft);
        Assert.Equal("meeting", w.Kind);
    }

    [Theory]
    [InlineData("2020-10-01", "2026-10-01", "2026-10-01")]
    [InlineData("2020-09-30", "2026-10-01", "2027-09-30")]
    [InlineData("2028-02-29", "2026-10-01", "2028-02-29")]
    [InlineData("2024-02-29", "2027-03-01", "2028-02-29")]
    public void Next_date_of_a_yearly_countdown(string date, string today, string expected) =>
        Assert.Equal(DateOnly.Parse(expected), Countdowns.NextDate(DateOnly.Parse(date), true, DateOnly.Parse(today)));

    [Fact]
    public void Kazakh_day_push_counts_the_years()
    {
        var c = new Countdown { Title = "Үйлену тойы", Kind = CountdownKind.Anniversary, Date = new DateOnly(2020, 6, 1), Yearly = true };
        var (title, body) = Countdowns.DayPush(c, 6, kk: true);
        Assert.Equal("Бүгін сіздердің күніңіз 💞", title);
        Assert.Equal("«Үйлену тойы»: 6 жыл. Бір-біріңізді құттықтаңыз!", body);
        Assert.Equal("«Үйлену тойы»: 6 лет. Поздравьте друг друга!", Countdowns.DayPush(c, 6, kk: false).Body);
    }
}
