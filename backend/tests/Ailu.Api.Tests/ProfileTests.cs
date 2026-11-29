using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using Ailu.Api.Data;
using Ailu.Api.Domain;
using Ailu.Api.Features.Auth;
using Ailu.Api.Features.Proposals;
using Ailu.Api.Services;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;

namespace Ailu.Api.Tests;

public class ProfileTests
{
    private static async Task<string?> Code(HttpResponseMessage res) =>
        (await res.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("code").GetString();

    private static Task<HttpResponseMessage> About(HttpClient c, string birthDate, string gender, bool married) =>
        c.PatchAsJsonAsync("/v1/me", new { birthDate, gender, married });

    [Fact]
    public async Task First_sign_in_questions_are_saved_and_returned()
    {
        await using var api = await ApiFactory.StartAsync();
        var a = await api.SignInAsync("+77010000001", "Алмаз");
        var empty = (await a.GetFromJsonAsync<UserDto>("/v1/me"))!;
        Assert.Null(empty.BirthDate);
        Assert.Null(empty.Gender);
        Assert.Null(empty.Married);

        var res = await About(a, "1997-03-08", "male", false);
        res.EnsureSuccessStatusCode();
        var me = (await a.GetFromJsonAsync<UserDto>("/v1/me"))!;
        Assert.Equal("1997-03-08", me.BirthDate);
        Assert.Equal("male", me.Gender);
        Assert.False(me.Married);
    }

    [Fact]
    public async Task Under_16_bad_dates_and_unknown_genders_are_refused()
    {
        await using var api = await ApiFactory.StartAsync(); // the clock is 1 October 2026
        var a = await api.SignInAsync("+77010000001", "Алмаз");

        var young = await About(a, "2010-10-02", "female", false);
        Assert.Equal(HttpStatusCode.Forbidden, young.StatusCode);
        Assert.Equal("too_young", await Code(young));
        (await About(a, "2010-10-01", "female", false)).EnsureSuccessStatusCode(); // 16 today

        Assert.Equal("invalid_birthDate", await Code(await About(a, "2001-02-30", "female", false)));
        Assert.Equal("invalid_birthDate", await Code(await About(a, "2030-01-01", "female", false)));
        Assert.Equal("invalid_gender", await Code(await About(a, "2001-02-03", "other", false)));
    }

    [Fact]
    public async Task Partner_sees_gender_but_not_the_birth_date()
    {
        await using var api = await ApiFactory.StartAsync();
        var (a, b) = await api.PairAsync();
        (await About(a, "1997-03-08", "male", false)).EnsureSuccessStatusCode();
        var couple = await b.GetFromJsonAsync<JsonElement>("/v1/couple");
        var partner = couple.GetProperty("partner");
        Assert.Equal("male", partner.GetProperty("gender").GetString());
        Assert.False(partner.TryGetProperty("birthDate", out _));
    }

    [Fact]
    public async Task He_proposes_she_says_yes_and_the_couple_is_engaged()
    {
        await using var api = await ApiFactory.StartAsync();
        var (a, b) = await api.PairAsync();
        (await b.PutAsJsonAsync("/v1/me/devices", new { pushToken = "token-b", platform = "ios" })).EnsureSuccessStatusCode();
        (await a.PutAsJsonAsync("/v1/me/devices", new { pushToken = "token-a", platform = "ios" })).EnsureSuccessStatusCode();
        (await About(a, "1997-03-08", "male", false)).EnsureSuccessStatusCode();
        (await About(b, "1999-07-01", "female", false)).EnsureSuccessStatusCode();

        Assert.True((await a.GetFromJsonAsync<ProposalState>("/v1/couple/proposal"))!.CanPropose);
        var hers = (await b.GetFromJsonAsync<ProposalState>("/v1/couple/proposal"))!;
        Assert.False(hers.CanPropose);
        Assert.Equal("not_male", hers.Blocked);
        Assert.Equal(HttpStatusCode.Forbidden, (await b.PostAsJsonAsync("/v1/couple/proposal", new { message = "" })).StatusCode);

        (await a.PostAsJsonAsync("/v1/couple/proposal", new { message = "С тобой хочу встречать каждое утро" })).EnsureSuccessStatusCode();
        var push = Assert.Single(api.Push.Sent);
        Assert.Equal("token-b", push.To);
        Assert.Contains("Алмаз", push.Title);
        Assert.Equal("proposal_pending", await Code(await a.PostAsJsonAsync("/v1/couple/proposal", new { message = "" })));

        hers = (await b.GetFromJsonAsync<ProposalState>("/v1/couple/proposal"))!;
        Assert.NotNull(hers.Pending);
        Assert.False(hers.Pending!.FromMe);
        Assert.Equal("С тобой хочу встречать каждое утро", hers.Pending.Message);
        Assert.Equal("own_proposal", await Code(await a.PostAsJsonAsync($"/v1/couple/proposal/{hers.Pending.Id}/answer", new { yes = true })));

        var after = (await (await b.PostAsJsonAsync($"/v1/couple/proposal/{hers.Pending.Id}/answer", new { yes = true }))
            .EnsureSuccessStatusCode().Content.ReadFromJsonAsync<ProposalState>())!;
        Assert.NotNull(after.EngagedAt);
        Assert.Null(after.Pending);
        Assert.Equal(2, api.Push.Sent.Count);
        Assert.Equal("Нурай сказала «Да!» 💍", api.Push.Sent.Last().Title);

        var his = (await a.GetFromJsonAsync<ProposalState>("/v1/couple/proposal"))!;
        Assert.False(his.CanPropose);
        Assert.Equal("engaged", his.Blocked);
        Assert.True(his.Last!.Accepted);
    }

    [Fact]
    public async Task Not_yet_is_quiet_and_he_can_ask_again_after_a_week()
    {
        await using var api = await ApiFactory.StartAsync();
        var (a, b) = await api.PairAsync();
        (await About(a, "1997-03-08", "male", false)).EnsureSuccessStatusCode();
        var state = (await (await a.PostAsJsonAsync("/v1/couple/proposal", new { message = "" })).Content.ReadFromJsonAsync<ProposalState>())!;
        api.Push.Sent.Clear();

        (await b.PostAsJsonAsync($"/v1/couple/proposal/{state.Pending!.Id}/answer", new { yes = false })).EnsureSuccessStatusCode();
        Assert.Empty(api.Push.Sent);
        var his = (await a.GetFromJsonAsync<ProposalState>("/v1/couple/proposal"))!;
        Assert.Equal("later", his.Blocked);
        Assert.NotNull(his.RetryAt);
        Assert.False(his.Last!.Accepted);

        // A week later (moved in the data, since an access token wouldn't live that long).
        using (var scope = api.Services.CreateScope())
        {
            var db = scope.ServiceProvider.GetRequiredService<AiluDb>();
            await db.Proposals.ExecuteUpdateAsync(x => x.SetProperty(p => p.AnsweredAt, p => p.AnsweredAt!.Value.AddDays(-7).AddMinutes(-1)));
        }
        his = (await a.GetFromJsonAsync<ProposalState>("/v1/couple/proposal"))!;
        Assert.True(his.CanPropose);
        Assert.Null(his.Last);
    }

    [Fact]
    public async Task No_button_when_married_and_a_waiting_proposal_can_be_withdrawn()
    {
        await using var api = await ApiFactory.StartAsync();
        var (a, b) = await api.PairAsync();
        (await About(a, "1997-03-08", "male", false)).EnsureSuccessStatusCode();
        var state = (await (await a.PostAsJsonAsync("/v1/couple/proposal", new { message = "" })).Content.ReadFromJsonAsync<ProposalState>())!;
        Assert.Equal("pending", state.Blocked);
        (await a.DeleteAsync($"/v1/couple/proposal/{state.Pending!.Id}")).EnsureSuccessStatusCode();
        Assert.Null((await b.GetFromJsonAsync<ProposalState>("/v1/couple/proposal"))!.Pending);

        (await About(b, "1999-07-01", "female", true)).EnsureSuccessStatusCode();
        var his = (await a.GetFromJsonAsync<ProposalState>("/v1/couple/proposal"))!;
        Assert.False(his.CanPropose);
        Assert.Equal("married", his.Blocked);
    }

    [Fact]
    public async Task Midday_push_on_her_birthday_reminds_him_and_greets_her()
    {
        await using var api = await ApiFactory.StartAsync();
        // Almaty is UTC+5; the clock starts on 1 October 2026.
        var (a, b) = await api.PairAsync();
        (await a.PutAsJsonAsync("/v1/me/devices", new { pushToken = "token-a", platform = "ios" })).EnsureSuccessStatusCode();
        (await b.PutAsJsonAsync("/v1/me/devices", new { pushToken = "token-b", platform = "ios" })).EnsureSuccessStatusCode();
        (await About(a, "1997-03-08", "male", false)).EnsureSuccessStatusCode();
        (await About(b, "1999-10-04", "female", false)).EnsureSuccessStatusCode();

        api.Clock.SetUtcNow(new DateTimeOffset(2026, 10, 1, 12, 0, 0, TimeSpan.FromHours(5)).ToUniversalTime());
        await RunJob(api);
        var soon = Assert.Single(api.Push.Sent);
        Assert.Equal("token-a", soon.To);
        Assert.Contains("для неё", soon.Body);

        api.Push.Sent.Clear();
        api.Clock.SetUtcNow(new DateTimeOffset(2026, 10, 4, 12, 30, 0, TimeSpan.FromHours(5)).ToUniversalTime());
        await RunJob(api);
        await RunJob(api);
        Assert.Equal(2, api.Push.Sent.Count);
        Assert.Contains("первым", api.Push.Sent.Single(p => p.To == "token-a").Body);
        Assert.Equal("С днём рождения! 🎂", api.Push.Sent.Single(p => p.To == "token-b").Title);
    }

    private static async Task RunJob(ApiFactory api)
    {
        using var scope = api.Services.CreateScope();
        await scope.ServiceProvider.GetRequiredService<DailyPushJob>().RunOnceAsync();
    }
}

public class OccasionTests
{
    private static readonly Occasions.Person Him = new("Алмаз", Gender.Male, new DateOnly(1997, 5, 20));
    private static readonly Occasions.Person Her = new("Нурай", Gender.Female, new DateOnly(2000, 2, 29));
    private static readonly DateOnly Start = new(2025, 6, 1);

    private static Occasions.Push? On(Occasions.Person me, Occasions.Person partner, int month, int day, int year = 2027, bool kk = false) =>
        Occasions.For(me, partner, Start, new DateOnly(year, month, day), kk);

    [Fact]
    public void Eighth_of_march_greets_her_and_reminds_him_two_days_before()
    {
        Assert.Equal("womens_day", On(Her, Him, 3, 8)!.Slug);
        Assert.Equal("womens_day_for", On(Him, Her, 3, 8)!.Slug);
        Assert.Equal("womens_day_soon", On(Him, Her, 3, 6)!.Slug);
        Assert.Null(On(Her, Him, 3, 6));
    }

    [Fact]
    public void Seventh_of_may_greets_him_and_reminds_her()
    {
        Assert.Equal("defenders_day", On(Him, Her, 5, 7)!.Slug);
        Assert.Equal("defenders_day_for", On(Her, Him, 5, 7)!.Slug);
        Assert.Equal("defenders_day_soon", On(Her, Him, 5, 5)!.Slug);
    }

    [Fact]
    public void Birthdays_come_first_and_a_leap_day_birthday_falls_on_the_28th()
    {
        Assert.Equal("birthday", On(Her, Him, 2, 28)!.Slug);
        Assert.Equal("partner_birthday", On(Him, Her, 2, 28)!.Slug);
        Assert.Equal("partner_birthday", On(Him, Her, 2, 29, 2028)!.Slug);
        Assert.Equal("partner_birthday_soon", On(Her, Him, 5, 17)!.Slug);
    }

    [Fact]
    public void Wording_follows_both_genders()
    {
        Assert.Contains("первой", On(Her, Him, 5, 20)!.Body);
        Assert.Contains("его", On(Her, Him, 5, 20)!.Body);
        Assert.Contains("её", On(Him, Her, 2, 14)!.Body);
        var nobody = new Occasions.Person(null, null, null);
        Assert.Contains("друг друга", On(nobody, nobody, 2, 14)!.Body);
        Assert.Null(On(nobody, nobody, 3, 8));
    }

    [Fact]
    public void Anniversary_in_the_app_and_Kazakh_texts()
    {
        Assert.Equal("Годовщина в Ailu 💞", On(Him, Her, 6, 1, 2026)!.Title);
        Assert.Contains("2 года", On(Him, Her, 6, 1, 2027)!.Body);
        Assert.Null(On(Him, Her, 6, 1, 2025));
        Assert.Equal("Наурыз құтты болсын! 🌸", On(Him, Her, 3, 22, kk: true)!.Title);
    }
}
