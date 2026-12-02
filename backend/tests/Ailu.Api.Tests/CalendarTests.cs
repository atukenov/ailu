using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using Ailu.Api.Data;
using Ailu.Api.Features.Calendar;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;

namespace Ailu.Api.Tests;

// The test clock starts on 1 October 2026, 11:00 in Almaty; the couple pairs that day.
public class CalendarTests
{
    private static Task<HttpResponseMessage> Add(HttpClient client, string title, string date, string who = "me",
        string kind = "other", string? endDate = null, string? time = null) =>
        client.PostAsJsonAsync("/v1/couple/calendar/plans", new { title, kind, who, date, endDate, time });

    private static async Task<CalendarPlanDto> Created(HttpResponseMessage res)
    {
        Assert.Equal(HttpStatusCode.Created, res.StatusCode);
        return (await res.Content.ReadFromJsonAsync<CalendarPlanDto>())!;
    }

    private static async Task<CalendarDto> Month(HttpClient client, string from = "2026-10-01", string to = "2026-10-31") =>
        (await client.GetFromJsonAsync<CalendarDto>($"/v1/couple/calendar?from={from}&to={to}"))!;

    private static async Task<string?> Code(HttpResponseMessage res) =>
        (await res.Content.ReadFromJsonAsync<JsonElement>()).TryGetProperty("code", out var c) ? c.GetString() : null;

    private static async Task SetPlan(ApiFactory api, CouplePlan plan)
    {
        using var scope = api.Services.CreateScope();
        await scope.ServiceProvider.GetRequiredService<AiluDb>().Couples.ExecuteUpdateAsync(s => s.SetProperty(c => c.Plan, plan));
    }

    [Fact]
    public async Task Each_partner_sees_whose_plan_it_is()
    {
        await using var api = await ApiFactory.StartAsync();
        var (a, b) = await api.PairAsync();

        var work = await Created(await Add(a, "  Командировка в Астану ", "2026-10-05", "me", "work", "2026-10-07"));
        Assert.Equal("Командировка в Астану", work.Title);
        Assert.Equal("me", work.Who);
        Assert.Null(work.Time);
        await Created(await Add(a, "Ужин у мамы", "2026-10-10", "both", "family", time: "19:30"));
        await Created(await Add(b, "Девичник", "2026-10-10", "me", "friends"));
        await Created(await Add(a, "Прилёт домой", "2026-10-07"));
        // A partner adds only their own plans and shared ones; the partner's plans are theirs to add.
        Assert.Equal("invalid_who", await Code(await Add(b, "Забрать его из аэропорта", "2026-10-07", "partner")));

        var seen = await Month(b);
        Assert.Equal(new DateOnly(2026, 10, 1), seen.Today);
        Assert.Equal(["Командировка в Астану", "Прилёт домой", "Ужин у мамы", "Девичник"], seen.Plans.Select(p => p.Title));
        Assert.Equal(["partner", "partner", "both", "me"], seen.Plans.Select(p => p.Who));
        Assert.Equal([false, false, true, true], seen.Plans.Select(p => p.CanEdit));
        Assert.Equal("19:30", seen.Plans[2].Time);
        Assert.Equal(new DateOnly(2026, 10, 7), seen.Plans[0].EndDate);
        Assert.Equal(4, seen.Used);
        Assert.Equal(10, seen.Limit);
        Assert.True(seen.CanCreate);

        // A plan lasting several days shows in every range it touches.
        Assert.Equal(["Командировка в Астану"], (await Month(a, "2026-10-06", "2026-10-06")).Plans.Select(p => p.Title));
    }

    [Fact]
    public async Task Plans_are_checked()
    {
        await using var api = await ApiFactory.StartAsync();
        var (a, _) = await api.PairAsync();

        Assert.Equal("invalid_title", await Code(await Add(a, " ", "2026-10-05")));
        Assert.Equal("invalid_date", await Code(await Add(a, "Вчера", "2026-09-30")));
        Assert.Equal("invalid_endDate", await Code(await Add(a, "Наоборот", "2026-10-05", endDate: "2026-10-04")));
        Assert.Equal("invalid_endDate", await Code(await Add(a, "Долго", "2026-10-05", endDate: "2026-10-19")));
        Assert.Equal("invalid_kind", await Code(await Add(a, "Что-то", "2026-10-05", kind: "party")));
        Assert.Equal("invalid_who", await Code(await Add(a, "Чей?", "2026-10-05", who: "mom")));
        Assert.Equal("invalid_date", await Code(await Add(a, "Далеко", "2029-10-05")));
        await Created(await Add(a, "Две недели отпуска", "2026-10-05", endDate: "2026-10-18"));
        Assert.Equal(HttpStatusCode.BadRequest, (await a.GetAsync("/v1/couple/calendar?from=2026-10-01&to=2027-02-01")).StatusCode);
    }

    [Fact]
    public async Task Either_partner_can_move_change_or_remove_a_shared_plan()
    {
        await using var api = await ApiFactory.StartAsync();
        var (a, b) = await api.PairAsync();
        var trip = await Created(await Add(a, "Алматы", "2026-10-05", "both", "trip", "2026-10-07", "08:00"));

        // Moving keeps the length; all day clears the time.
        var res = await b.PatchAsJsonAsync($"/v1/couple/calendar/plans/{trip.Id}", new { date = "2026-10-12", allDay = true });
        var moved = (await res.Content.ReadFromJsonAsync<CalendarPlanDto>())!;
        Assert.Equal(new DateOnly(2026, 10, 14), moved.EndDate);
        Assert.Null(moved.Time);
        Assert.Equal("both", moved.Who);

        Assert.Equal(HttpStatusCode.NoContent, (await a.DeleteAsync($"/v1/couple/calendar/plans/{trip.Id}")).StatusCode);
        Assert.Empty((await Month(b)).Plans);
        Assert.Equal(HttpStatusCode.NotFound, (await a.DeleteAsync($"/v1/couple/calendar/plans/{trip.Id}")).StatusCode);
    }

    [Fact]
    public async Task Only_the_owner_changes_or_removes_their_own_plan()
    {
        await using var api = await ApiFactory.StartAsync();
        var (a, b) = await api.PairAsync();
        var work = await Created(await Add(a, "Командировка", "2026-10-05", "me", "work"));
        var url = $"/v1/couple/calendar/plans/{work.Id}";

        var edit = await b.PatchAsJsonAsync(url, new { title = "Отменить" });
        Assert.Equal(HttpStatusCode.Forbidden, edit.StatusCode);
        Assert.Equal("plan_not_yours", await Code(edit));
        var del = await b.DeleteAsync(url);
        Assert.Equal(HttpStatusCode.Forbidden, del.StatusCode);
        Assert.Equal("plan_not_yours", await Code(del));
        Assert.False((await Month(b)).Plans.Single().CanEdit);
        Assert.Equal("Командировка", (await Month(a)).Plans.Single().Title);

        // The owner can't hand it to the partner, but can make it shared; then both can change it.
        Assert.Equal("invalid_who", await Code(await a.PatchAsJsonAsync(url, new { who = "partner" })));
        Assert.Equal(HttpStatusCode.OK, (await a.PatchAsJsonAsync(url, new { who = "both" })).StatusCode);
        Assert.True((await Month(b)).Plans.Single().CanEdit);
        Assert.Equal(HttpStatusCode.OK, (await b.PatchAsJsonAsync(url, new { title = "Командировка вдвоём" })).StatusCode);
        Assert.Equal(HttpStatusCode.NoContent, (await b.DeleteAsync(url)).StatusCode);
    }

    [Fact]
    public async Task Free_couples_keep_ten_plans_and_past_ones_still_count()
    {
        await using var api = await ApiFactory.StartAsync();
        var (a, b) = await api.PairAsync();
        await Created(await Add(a, "Завтра", "2026-10-02"));
        var later = await Created(await Add(b, "План 1", "2026-10-11"));
        for (var i = 2; i < 10; i++) await Created(await Add(b, $"План {i}", $"2026-10-{10 + i}"));

        var full = await Add(a, "Ещё один", "2026-10-25");
        Assert.Equal(HttpStatusCode.Conflict, full.StatusCode);
        Assert.Equal("calendar_limit", await Code(full));
        Assert.False((await Month(a)).CanCreate);

        // Once tomorrow's plan is behind them it still takes its slot, like a finished goal.
        api.Clock.Advance(TimeSpan.FromDays(2));
        a = await api.SignInAsync("+77010000001"); // the first access tokens have expired by now
        b = await api.SignInAsync("+77010000002");
        Assert.Equal("calendar_limit", await Code(await Add(a, "Ещё один", "2026-10-25")));
        Assert.Equal(10, (await Month(a)).Used);

        // Removing a plan still ahead frees one.
        Assert.Equal(HttpStatusCode.NoContent, (await b.DeleteAsync($"/v1/couple/calendar/plans/{later.Id}")).StatusCode);
        await Created(await Add(a, "Ещё один", "2026-10-25"));
        Assert.False((await Month(a)).CanCreate);

        await SetPlan(api, CouplePlan.Plus);
        var plus = await Month(a);
        Assert.Equal(50, plus.Limit);
        Assert.True(plus.CanCreate);

        await SetPlan(api, CouplePlan.Premium);
        await Created(await Add(a, "Без ограничений", "2026-10-26"));
        Assert.Null((await Month(a)).Limit);
    }

    [Fact]
    public async Task Past_plans_stay_as_they_were_and_coming_ones_can_still_change()
    {
        await using var api = await ApiFactory.StartAsync();
        var (a, b) = await api.PairAsync();
        var dinner = await Created(await Add(a, "Ужин", "2026-10-02", "both"));
        var trip = await Created(await Add(a, "Поездка", "2026-10-02", "both", "trip", "2026-10-04"));
        var today = await Created(await Add(b, "Кино", "2026-10-03"));

        api.Clock.Advance(TimeSpan.FromDays(2)); // now 3 October
        a = await api.SignInAsync("+77010000001");
        b = await api.SignInAsync("+77010000002");

        var seen = (await Month(a)).Plans.ToDictionary(p => p.Title);
        Assert.True(seen["Ужин"].Past);
        Assert.False(seen["Поездка"].Past); // its last day is still ahead
        Assert.False(seen["Кино"].Past);    // today's plan can still change

        var del = await b.DeleteAsync($"/v1/couple/calendar/plans/{dinner.Id}");
        Assert.Equal(HttpStatusCode.Conflict, del.StatusCode);
        Assert.Equal("plan_past", await Code(del));
        var edit = await a.PatchAsJsonAsync($"/v1/couple/calendar/plans/{dinner.Id}", new { title = "Другой ужин" });
        Assert.Equal("plan_past", await Code(edit));
        Assert.Equal("Ужин", (await Month(a)).Plans.Single(p => p.Id == dinner.Id).Title);

        Assert.Equal(HttpStatusCode.OK, (await a.PatchAsJsonAsync($"/v1/couple/calendar/plans/{trip.Id}", new { title = "Поездка в горы" })).StatusCode);
        Assert.Equal(HttpStatusCode.NoContent, (await a.DeleteAsync($"/v1/couple/calendar/plans/{trip.Id}")).StatusCode);
        Assert.Equal(HttpStatusCode.NoContent, (await b.DeleteAsync($"/v1/couple/calendar/plans/{today.Id}")).StatusCode);
        Assert.Equal(["Ужин"], (await Month(b)).Plans.Select(p => p.Title));
    }

    [Fact]
    public async Task Birthdays_countdowns_holidays_and_milestones_show_on_the_calendar()
    {
        await using var api = await ApiFactory.StartAsync();
        var (a, b) = await api.PairAsync();
        (await a.PatchAsJsonAsync("/v1/me", new { birthDate = "1996-12-20", gender = "male", married = false })).EnsureSuccessStatusCode();
        (await b.PatchAsJsonAsync("/v1/me", new { birthDate = "1998-01-03", gender = "female", married = false })).EnsureSuccessStatusCode();
        (await a.PostAsJsonAsync("/v1/couple/countdowns", new { title = "Годовщина знакомства", kind = "anniversary", date = "2023-12-25" }))
            .EnsureSuccessStatusCode();

        var winter = await Month(b, "2026-12-01", "2027-01-31");
        var events = winter.Events.Select(e => (e.Date.ToString("MM-dd"), e.Kind, e.Who ?? e.Slug ?? e.Title)).ToList();
        Assert.Equal(
        [
            ("12-20", "birthday", "partner"), ("12-25", "countdown", "Годовщина знакомства"), ("12-31", "holiday", "new_years_eve"),
            ("01-01", "holiday", "new_year"), ("01-03", "birthday", "me"), ("01-08", "milestone", null)
        ], events.Select(e => (e.Item1, e.Kind, e.Item3)));
        Assert.Equal(3, winter.Events.Single(e => e.Kind == "countdown").Years);
        Assert.Equal(100, winter.Events.Single(e => e.Kind == "milestone").Days);

        var nextAutumn = await Month(a, "2027-10-01", "2027-10-01");
        Assert.Equal(1, Assert.Single(nextAutumn.Events, e => e.Kind == "anniversary").Years);
    }

    [Fact]
    public async Task The_partner_hears_about_a_new_plan_once_a_day()
    {
        await using var api = await ApiFactory.StartAsync();
        var (a, b) = await api.PairAsync();
        (await b.PutAsJsonAsync("/v1/me/devices", new { pushToken = "token-b", platform = "ios" })).EnsureSuccessStatusCode();
        (await a.PatchAsJsonAsync("/v1/me", new { birthDate = "1997-03-08", gender = "male", married = false })).EnsureSuccessStatusCode();
        (await a.PatchAsJsonAsync("/v1/me", new { name = "Алмаз" })).EnsureSuccessStatusCode();

        await Created(await Add(a, "Футбол с друзьями", "2026-10-02", "me", "sport", time: "20:00"));
        var push = Assert.Single(api.Push.Sent);
        Assert.Equal("token-b", push.To);
        Assert.Equal("Алмаз добавил свои планы 🏃", push.Title);
        Assert.Equal("«Футбол с друзьями» — завтра, 20:00. Теперь вы знаете, что в этот день Алмаз занят.", push.Body);

        await Created(await Add(a, "Кино", "2026-10-03", "both", "date"));
        Assert.Single(api.Push.Sent);
    }

    [Fact]
    public async Task Deleting_an_account_takes_its_own_plans_and_keeps_shared_ones()
    {
        await using var api = await ApiFactory.StartAsync();
        var (a, b) = await api.PairAsync();
        await Created(await Add(a, "Мой спортзал", "2026-10-05", "me", "sport"));
        await Created(await Add(a, "Наш ужин", "2026-10-06", "both", "date"));
        await Created(await Add(b, "Её встреча", "2026-10-07"));

        Assert.Equal(HttpStatusCode.NoContent, (await a.DeleteAsync("/v1/me")).StatusCode);
        using var scope = api.Services.CreateScope();
        var titles = await scope.ServiceProvider.GetRequiredService<AiluDb>().CalendarPlans.OrderBy(p => p.Date).Select(p => p.Title).ToListAsync();
        Assert.Equal(["Наш ужин", "Её встреча"], titles);
    }
}
