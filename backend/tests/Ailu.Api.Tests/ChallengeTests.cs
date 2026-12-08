using System.Net;
using System.Net.Http.Json;
using Ailu.Api.Data;
using Ailu.Api.Features.Challenges;
using Ailu.Api.Features.Daily;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using Catalog = Ailu.Api.Domain.Challenges;

namespace Ailu.Api.Tests;

public class ChallengeTests
{
    private static async Task<ChallengeDto> Get(HttpClient client) =>
        (await client.GetFromJsonAsync<ChallengeDto>("/v1/couple/challenge"))!;

    private static async Task<ChallengeDto> Ok(HttpResponseMessage res)
    {
        Assert.Equal(HttpStatusCode.OK, res.StatusCode);
        return (await res.Content.ReadFromJsonAsync<ChallengeDto>())!;
    }

    [Fact]
    public void Every_couple_gets_the_same_challenge_a_week_and_special_weeks_get_their_own()
    {
        Assert.Equal(Catalog.All.Count, Catalog.All.Distinct().Count());
        Assert.Equal(DayOfWeek.Monday, Catalog.Epoch.DayOfWeek);
        Assert.Equal(new DateOnly(2026, 12, 7), Catalog.WeekStart(new DateOnly(2026, 12, 13))); // Sunday
        Assert.Equal(new DateOnly(2026, 12, 14), Catalog.WeekStart(new DateOnly(2026, 12, 14))); // Monday

        Assert.Equal(Catalog.All[0], Catalog.ForWeek(Catalog.Epoch));
        Assert.Equal(Catalog.All[1], Catalog.ForWeek(Catalog.Epoch.AddDays(7)));
        Assert.Equal(Catalog.All[^1], Catalog.ForWeek(Catalog.Epoch.AddDays(-7)));
        Assert.Equal("new-year", Catalog.ForWeek(new DateOnly(2026, 12, 28)));
        Assert.Equal("valentine", Catalog.ForWeek(Catalog.WeekStart(new DateOnly(2027, 2, 14))));
        Assert.Equal("nauryz", Catalog.ForWeek(Catalog.WeekStart(new DateOnly(2027, 3, 22))));
        // The list carries on after a special week as if it hadn't been there.
        Assert.Equal(Catalog.All[4], Catalog.ForWeek(new DateOnly(2027, 1, 4)));

        Assert.Null(Catalog.Shown(Catalog.MinShown - 1));
        Assert.Equal(Catalog.MinShown, Catalog.Shown(Catalog.MinShown));
    }

    [Fact]
    public async Task One_partner_marks_the_challenge_and_the_other_confirms_it()
    {
        await using var api = await ApiFactory.StartAsync();
        var (a, b) = await api.PairAsync();
        (await b.PutAsJsonAsync("/v1/me/devices", new { pushToken = "token-b", platform = "ios" })).EnsureSuccessStatusCode();

        var open = await Get(a);
        Assert.Equal("open", open.State);
        Assert.Equal(new DateOnly(2026, 9, 28), open.WeekStart); // the clock is on a Thursday
        Assert.Equal(new DateOnly(2026, 10, 4), open.WeekEnd);
        Assert.Equal(Catalog.ForWeek(open.WeekStart), open.Id);
        Assert.Empty(open.History);
        Assert.Null(open.CouplesDone);

        var marked = await Ok(await a.PostAsync("/v1/couple/challenge/done", null));
        Assert.Equal("waiting_for_partner", marked.State);
        Assert.True(marked.MarkedByMe);
        var push = Assert.Single(api.Push.Sent);
        Assert.Equal("token-b", push.To);
        Assert.Equal("Челлендж недели", push.Title);
        Assert.StartsWith("Алмаз отметил", push.Body);
        // A second tap neither marks twice nor pushes again.
        Assert.Equal("waiting_for_partner", (await Ok(await a.PostAsync("/v1/couple/challenge/done", null))).State);
        Assert.Single(api.Push.Sent);

        var theirs = await Get(b);
        Assert.Equal("confirm_needed", theirs.State);
        Assert.True(theirs.MarkedByPartner);

        var done = await Ok(await b.PostAsync("/v1/couple/challenge/done", null));
        Assert.Equal("done", done.State);
        Assert.NotNull(done.DoneAt);
        Assert.Equal(open.Id, Assert.Single(done.History).Id);
        // Below the minimum the count stays hidden, even for the couple's own.
        Assert.Null(done.CouplesDone);

        using (var scope = api.Services.CreateScope())
        {
            var db = scope.ServiceProvider.GetRequiredService<AiluDb>();
            var award = await db.NurLedger.SingleAsync(n => n.SourceType == NurSource.Challenge);
            Assert.Equal(60, award.Amount);
        }
        // Marking again after it is done awards nothing more.
        await Ok(await a.PostAsync("/v1/couple/challenge/done", null));

        var undo = await a.DeleteAsync("/v1/couple/challenge/done");
        Assert.Equal(HttpStatusCode.Conflict, undo.StatusCode);

        using (var scope = api.Services.CreateScope())
            Assert.Equal(1, await scope.ServiceProvider.GetRequiredService<AiluDb>().NurLedger.CountAsync(n => n.SourceType == NurSource.Challenge));
    }

    [Fact]
    public async Task A_mark_can_be_taken_back_before_the_partner_confirms()
    {
        await using var api = await ApiFactory.StartAsync();
        var (a, b) = await api.PairAsync();
        await Ok(await a.PostAsync("/v1/couple/challenge/done", null));
        var back = await Ok(await a.DeleteAsync("/v1/couple/challenge/done"));
        Assert.Equal("open", back.State);
        Assert.Equal("open", (await Get(b)).State);
    }

    [Fact]
    public async Task Counts_of_other_couples_show_from_ten()
    {
        await using var api = await ApiFactory.StartAsync();
        var couples = new List<(HttpClient A, HttpClient B)>();
        for (var i = 0; i < Catalog.MinShown; i++)
            couples.Add(await api.PairAsync($"+7701100{i:D4}", $"+7702200{i:D4}"));

        for (var i = 0; i < couples.Count; i++)
        {
            var (a, b) = couples[i];
            await Ok(await a.PostAsync("/v1/couple/challenge/done", null));
            var done = await Ok(await b.PostAsync("/v1/couple/challenge/done", null));
            Assert.Equal(i + 1 < Catalog.MinShown ? null : i + 1, done.CouplesDone);

            var today = (await a.GetFromJsonAsync<TodayDto>("/v1/couple/today"))!;
            await a.PostAsJsonAsync($"/v1/couple/questions/{today.Question.Id}/answer", new { text = "Да" });
            var answered = await b.PostAsJsonAsync($"/v1/couple/questions/{today.Question.Id}/answer", new { text = "Конечно" });
            var question = (await answered.Content.ReadFromJsonAsync<QuestionDto>())!;
            Assert.NotNull(question.RevealedAt);
            Assert.Equal(i + 1 < Catalog.MinShown ? null : i + 1, question.CouplesAnswered);
        }

        Assert.Equal(Catalog.MinShown, (await Get(couples[0].B)).CouplesDone);
        Assert.Equal(Catalog.MinShown, (await couples[0].A.GetFromJsonAsync<TodayDto>("/v1/couple/today"))!.Question.CouplesAnswered);

        // A couple still answering sees no count yet: it comes with the answers.
        var (c, _) = await api.PairAsync("+77013000001", "+77013000002");
        Assert.Null((await c.GetFromJsonAsync<TodayDto>("/v1/couple/today"))!.Question.CouplesAnswered);
    }
}
