using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using Ailu.Api.Data;
using Ailu.Api.Features.Feedback;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;

namespace Ailu.Api.Tests;

public class FeedbackTests
{
    [Fact]
    public async Task Messages_reach_the_team_and_can_be_marked_done()
    {
        await using var api = await ApiFactory.StartAsync();
        // No couple needed: someone stuck before pairing should be able to write too.
        var a = await api.SignInAsync("+77010000051", "Алмаз");

        Assert.Equal(HttpStatusCode.Unauthorized,
            (await api.CreateClient().PostAsJsonAsync("/v1/feedback", new { message = "Привет" })).StatusCode);
        Assert.Equal("invalid_message", await Code(await a.PostAsJsonAsync("/v1/feedback", new { message = "  " })));
        Assert.Equal("invalid_message",
            await Code(await a.PostAsJsonAsync("/v1/feedback", new { message = new string('а', 2001) })));
        Assert.Equal("invalid_category",
            await Code(await a.PostAsJsonAsync("/v1/feedback", new { category = "love", message = "Всё отлично" })));

        var res = await a.PostAsJsonAsync("/v1/feedback",
            new { category = "bug", message = "  Не грузятся фото  ", platform = "ios", appVersion = "1.0.0 (7)", locale = "kk" });
        Assert.Equal(HttpStatusCode.Created, res.StatusCode);
        var id = (await res.Content.ReadFromJsonAsync<FeedbackSent>())!.Id;

        Assert.Equal(HttpStatusCode.Unauthorized, (await api.CreateClient().GetAsync("/v1/admin/feedback")).StatusCode);
        var admin = api.CreateClient();
        admin.DefaultRequestHeaders.Add("X-Admin-Key", ApiFactory.AdminKey);
        var rows = (await admin.GetFromJsonAsync<List<FeedbackDto>>("/v1/admin/feedback"))!;
        var row = Assert.Single(rows);
        Assert.Equal(("bug", "Не грузятся фото", "ios", "1.0.0 (7)", "kk"), (row.Category, row.Message, row.Platform, row.AppVersion, row.Locale));
        Assert.Null(row.DoneAt);

        api.Clock.Advance(TimeSpan.FromMinutes(2));
        await a.PostAsJsonAsync("/v1/feedback", new { message = "Добавьте тёмную тему", category = "idea", platform = "something" });
        Assert.Single((await admin.GetFromJsonAsync<List<FeedbackDto>>("/v1/admin/feedback?category=idea"))!,
            r => r.Platform == "other" && r.Locale == "ru");

        Assert.Equal(HttpStatusCode.NoContent,
            (await admin.PostAsJsonAsync($"/v1/admin/feedback/{id}/done", new { done = true })).StatusCode);
        Assert.Equal(HttpStatusCode.Unauthorized,
            (await api.CreateClient().PostAsJsonAsync($"/v1/admin/feedback/{id}/done", new { done = true })).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound,
            (await admin.PostAsJsonAsync($"/v1/admin/feedback/{Guid.NewGuid()}/done", new { done = true })).StatusCode);
        var open = (await admin.GetFromJsonAsync<List<FeedbackDto>>("/v1/admin/feedback?open=true"))!;
        Assert.Equal("idea", Assert.Single(open).Category);
        Assert.Equal(2, (await admin.GetFromJsonAsync<List<FeedbackDto>>("/v1/admin/feedback"))!.Count);
    }

    [Fact]
    public async Task One_message_a_minute_and_five_a_day()
    {
        await using var api = await ApiFactory.StartAsync();
        var a = await api.SignInAsync("+77010000052", "Алмаз");
        var b = await api.SignInAsync("+77010000053", "Нурай");

        Assert.Equal(HttpStatusCode.Created, (await a.PostAsJsonAsync("/v1/feedback", new { message = "Первое" })).StatusCode);
        var soon = await a.PostAsJsonAsync("/v1/feedback", new { message = "Второе" });
        Assert.Equal(HttpStatusCode.TooManyRequests, soon.StatusCode);
        Assert.Equal("feedback_too_soon", await Code(soon));
        // Someone else isn't held back.
        Assert.Equal(HttpStatusCode.Created, (await b.PostAsJsonAsync("/v1/feedback", new { message = "Моё" })).StatusCode);

        for (var i = 2; i <= 5; i++)
        {
            api.Clock.Advance(TimeSpan.FromMinutes(1));
            Assert.Equal(HttpStatusCode.Created, (await a.PostAsJsonAsync("/v1/feedback", new { message = $"Сообщение {i}" })).StatusCode);
        }
        api.Clock.Advance(TimeSpan.FromMinutes(5));
        var sixth = await a.PostAsJsonAsync("/v1/feedback", new { message = "Шестое" });
        Assert.Equal("feedback_daily_limit", await Code(sixth));

        // A day after the first one, a slot frees up.
        api.Clock.Advance(TimeSpan.FromDays(1) - TimeSpan.FromMinutes(9));
        a = await api.SignInAsync("+77010000052"); // the old access token has expired by now
        Assert.Equal(HttpStatusCode.Created, (await a.PostAsJsonAsync("/v1/feedback", new { message = "Снова я" })).StatusCode);
    }

    [Fact]
    public async Task Deleting_the_account_deletes_its_messages()
    {
        await using var api = await ApiFactory.StartAsync();
        var a = await api.SignInAsync("+77010000054", "Алмаз");
        var b = await api.SignInAsync("+77010000055", "Нурай");
        await a.PostAsJsonAsync("/v1/feedback", new { message = "Моё сообщение" });
        await b.PostAsJsonAsync("/v1/feedback", new { message = "А это моё" });

        Assert.Equal(HttpStatusCode.NoContent, (await a.DeleteAsync("/v1/me")).StatusCode);

        using var scope = api.Services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<AiluDb>();
        Assert.Equal("А это моё", (await db.Feedback.SingleAsync()).Message);
    }

    private static async Task<string?> Code(HttpResponseMessage res) =>
        (await res.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("code").GetString();
}
