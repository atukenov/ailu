using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using Ailu.Api.Data;
using Ailu.Api.Domain;
using Ailu.Api.Features.Calendar;
using Ailu.Api.Features.Pairing;
using Ailu.Api.Features.Relationship;
using Ailu.Api.Features.Timeline;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;

namespace Ailu.Api.Tests;

public class TogetherTests
{
    // The test clock's today in Almaty.
    private static readonly DateOnly Today = new(2026, 10, 1);

    private static async Task<TogetherState> Set(HttpClient c, string? date, string? kind = "first_date") =>
        (await (await c.PutAsJsonAsync("/v1/couple/together", new { date, kind })).EnsureSuccessStatusCode()
            .Content.ReadFromJsonAsync<TogetherState>())!;

    private static async Task<TogetherState> Get(HttpClient c) => (await c.GetFromJsonAsync<TogetherState>("/v1/couple/together"))!;

    private static async Task Devices(HttpClient a, HttpClient b)
    {
        (await a.PutAsJsonAsync("/v1/me/devices", new { pushToken = "token-a", platform = "ios" })).EnsureSuccessStatusCode();
        (await b.PutAsJsonAsync("/v1/me/devices", new { pushToken = "token-b", platform = "android" })).EnsureSuccessStatusCode();
    }

    [Fact]
    public async Task A_new_couple_counts_from_pairing_and_is_asked_once()
    {
        await using var api = await ApiFactory.StartAsync();
        var (a, _) = await api.PairAsync();

        var couple = (await a.GetFromJsonAsync<CoupleDto>("/v1/couple"))!;
        Assert.False(couple.TogetherAsked);
        Assert.Equal(Today, couple.TogetherSince);
        Assert.Equal(1, couple.DaysTogether);

        // "We just started": count from today, and stop asking.
        var state = await Set(a, null, null);
        Assert.True(state.Asked);
        Assert.False(state.Agreed);
        Assert.Equal(new TogetherAnswer(null, null), state.Mine);
        Assert.Null(state.Partner);
        Assert.Equal(new TogetherNext(100, Today.AddDays(99), 99), state.NextMilestone);
        Assert.Equal(new TogetherNext(1, Today.AddYears(1), 365), state.NextAnniversary);
        Assert.True((await a.GetFromJsonAsync<CoupleDto>("/v1/couple"))!.TogetherAsked);
    }

    [Fact]
    public async Task The_day_counts_once_both_partners_agree_and_the_streak_stays_at_zero()
    {
        await using var api = await ApiFactory.StartAsync();
        var (a, b) = await api.PairAsync();
        await Devices(a, b);
        var since = new DateOnly(2025, 6, 20);

        var mine = await Set(a, "2025-06-20");
        Assert.False(mine.Agreed);
        Assert.Equal(Today, mine.Since); // still from pairing until she confirms
        Assert.Equal(new TogetherAnswer(since, "first_date"), mine.Mine);

        // She is asked to confirm, once a day at most.
        var push = Assert.Single(api.Push.Sent);
        Assert.Equal("token-b", push.To);
        Assert.Contains("20.06.2025", push.Body);
        await Set(a, "2025-06-21");
        Assert.Single(api.Push.Sent);

        var hers = await Get(b);
        Assert.Equal(new TogetherAnswer(new DateOnly(2025, 6, 21), "first_date"), hers.Partner);
        Assert.Null(hers.Mine);
        Assert.False(hers.Asked);

        hers = (await (await b.PostAsync("/v1/couple/together/accept", null)).EnsureSuccessStatusCode()
            .Content.ReadFromJsonAsync<TogetherState>())!;
        Assert.True(hers.Agreed);
        Assert.True(hers.Asked);
        Assert.Equal(new DateOnly(2025, 6, 21), hers.Since);
        Assert.Equal("first_date", hers.Kind);
        Assert.Equal(Today, hers.JoinedOn);
        Assert.Equal(468, hers.Days); // 21 June 2025 is day 1
        Assert.Equal(new TogetherNext(500, new DateOnly(2026, 11, 2), 32), hers.NextMilestone);
        Assert.Equal(new TogetherNext(2, new DateOnly(2027, 6, 21), 263), hers.NextAnniversary);
        Assert.True((await Get(a)).Agreed);

        var couple = (await a.GetFromJsonAsync<CoupleDto>("/v1/couple"))!;
        Assert.Equal(468, couple.DaysTogether);
        Assert.Equal(new DateOnly(2025, 6, 21), couple.TogetherSince);
        Assert.Equal(468, (await a.GetFromJsonAsync<JsonElement>("/v1/couple/widget")).GetProperty("daysTogether").GetInt32());

        // The streak is the couple's in-app habit and does not move.
        var today = await a.GetFromJsonAsync<JsonElement>("/v1/couple/today");
        Assert.Equal(0, today.GetProperty("streak").GetProperty("days").GetInt32());
    }

    [Fact]
    public async Task Different_answers_keep_the_agreed_day_until_they_match_again()
    {
        await using var api = await ApiFactory.StartAsync();
        var (a, b) = await api.PairAsync();

        await Set(a, "2024-02-14", "official");
        var state = await Set(b, "2024-02-14", "official");
        Assert.True(state.Agreed);
        Assert.Equal(new DateOnly(2024, 2, 14), state.Since);

        // He changes his mind: the couple keeps the old day until she says the same.
        state = await Set(a, "2023-12-31", "first_date");
        Assert.True(state.Agreed);
        Assert.Equal(new DateOnly(2024, 2, 14), state.Since);
        Assert.Equal("official", state.Kind);

        // The same day, but a different kind, is not agreement either.
        state = await Set(b, "2023-12-31", "official");
        Assert.Equal(new DateOnly(2024, 2, 14), state.Since);

        state = await Set(b, "2023-12-31", "first_date");
        Assert.Equal(new DateOnly(2023, 12, 31), state.Since);
        Assert.Equal("first_date", state.Kind);
    }

    [Fact]
    public async Task Wrong_answers_are_refused()
    {
        await using var api = await ApiFactory.StartAsync();
        var (a, b) = await api.PairAsync();

        Assert.Equal(HttpStatusCode.BadRequest, (await a.PutAsJsonAsync("/v1/couple/together", new { date = "2026-10-02", kind = "official" })).StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest, (await a.PutAsJsonAsync("/v1/couple/together", new { date = "1949-12-31", kind = "official" })).StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest, (await a.PutAsJsonAsync("/v1/couple/together", new { date = "2026-01-01", kind = "wedding" })).StatusCode);
        // Nothing to confirm while the partner hasn't picked a day.
        Assert.Equal(HttpStatusCode.Conflict, (await b.PostAsync("/v1/couple/together/accept", null)).StatusCode);
        await Set(a, null, null);
        Assert.Equal(HttpStatusCode.Conflict, (await b.PostAsync("/v1/couple/together/accept", null)).StatusCode);
    }

    [Fact]
    public async Task The_timeline_and_calendar_start_from_the_agreed_day()
    {
        await using var api = await ApiFactory.StartAsync();
        var (a, b) = await api.PairAsync();
        await Set(a, "2024-07-10", "official");
        await Set(b, "2024-07-10", "official");
        // Memories from before Ailu can be added with their own date.
        Assert.Equal(HttpStatusCode.Created,
            (await a.PostAsJsonAsync("/v1/couple/memories", new { title = "Первое свидание", happenedOn = "2024-07-10" })).StatusCode);

        using (var scope = api.Services.CreateScope())
        {
            var db = scope.ServiceProvider.GetRequiredService<AiluDb>();
            await db.Couples.ExecuteUpdateAsync(s => s.SetProperty(c => c.Plan, CouplePlan.Premium));
        }

        var page = (await a.GetFromJsonAsync<TimelinePage>("/v1/couple/timeline"))!;
        Assert.Equal(814, page.Summary.DaysTogether);
        var start = page.Items.Single(e => e.Kind == TimelineKind.Start);
        Assert.Equal(new DateOnly(2024, 7, 10), start.Date);
        Assert.Equal("official", start.Slug);
        Assert.Equal(Today, page.Items.Single(e => e.Kind == TimelineKind.Joined).Date);
        Assert.Equal(new DateOnly(2025, 7, 10), page.Items.Single(e => e.Id == "years:1").Date);
        Assert.Equal(new DateOnly(2024, 10, 17), page.Items.Single(e => e.Id == "days:100").Date);
        Assert.Contains(page.Items, e => e.Kind == TimelineKind.Memory && e.Date == new DateOnly(2024, 7, 10));

        var calendar = (await a.GetFromJsonAsync<CalendarDto>("/v1/couple/calendar?from=2026-07-01&to=2026-07-31"))!;
        var anniversary = Assert.Single(calendar.Events, e => e.Kind == "anniversary");
        Assert.Equal(new DateOnly(2026, 7, 10), anniversary.Date);
        Assert.Equal(2, anniversary.Years);
        Assert.Equal("together", anniversary.Slug);
    }

    [Fact]
    public async Task Free_couples_still_see_the_start_however_long_ago()
    {
        await using var api = await ApiFactory.StartAsync();
        var (a, b) = await api.PairAsync();
        await Set(a, "2020-03-01");
        await Set(b, "2020-03-01");

        var page = (await a.GetFromJsonAsync<TimelinePage>("/v1/couple/timeline"))!;
        Assert.Contains(page.Items, e => e.Kind == TimelineKind.Start && e.Date == new DateOnly(2020, 3, 1));
        Assert.Contains(page.Items, e => e.Kind == TimelineKind.Joined);
        Assert.True(page.Hidden > 0);
    }
}

public class TogetherDomainTests
{
    private static readonly Occasions.Person Him = new("Алмаз", Gender.Male, null);
    private static readonly Occasions.Person Her = new("Нурай", Gender.Female, null);

    [Fact]
    public void A_leap_day_start_has_its_anniversary_on_the_28th()
    {
        var start = new DateOnly(2024, 2, 29);
        Assert.Equal(new DateOnly(2025, 2, 28), Together.Anniversary(start, 1));
        Assert.Equal((1, new DateOnly(2025, 2, 28)), Together.NextAnniversary(start, new DateOnly(2024, 3, 1)));
        Assert.Equal((4, new DateOnly(2028, 2, 29)), Together.NextAnniversary(start, new DateOnly(2027, 3, 1)));
    }

    [Fact]
    public void Past_the_last_milestone_there_is_none_left()
    {
        var start = new DateOnly(1990, 1, 1);
        Assert.Null(Together.NextMilestone(start, new DateOnly(2026, 1, 1)));
        Assert.Equal((10000, Together.MilestoneDate(start, 10000)), Together.NextMilestone(start, new DateOnly(2017, 1, 1)));
    }

    [Fact]
    public void The_agreed_day_brings_together_pushes_on_anniversaries_and_round_days()
    {
        var start = new DateOnly(2023, 5, 5);
        var years = Occasions.For(Him, Her, start, new DateOnly(2026, 5, 5), kazakh: false, agreed: true)!;
        Assert.Equal("3 года вместе 💞", years.Title);
        Assert.Equal("Годовщина в Ailu 💞", Occasions.For(Him, Her, start, new DateOnly(2026, 5, 5), kazakh: false)!.Title);

        var thousand = Occasions.For(Him, Her, start, Together.MilestoneDate(start, 1000), kazakh: false, agreed: true)!;
        Assert.Equal("days_together", thousand.Slug);
        Assert.Equal("Сегодня 1000 дней вместе 💞", thousand.Title);
        Assert.Equal("Бүгін бірге 1000 күн 💞", Occasions.For(Him, Her, start, Together.MilestoneDate(start, 1000), kazakh: true, agreed: true)!.Title);
        Assert.Null(Occasions.For(Him, Her, start, Together.MilestoneDate(start, 999), kazakh: false, agreed: true));
    }
}
