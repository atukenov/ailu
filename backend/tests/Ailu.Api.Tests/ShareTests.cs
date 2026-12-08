using System.Net;
using System.Net.Http.Json;
using Ailu.Api.Data;
using Ailu.Api.Features.Share;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;

namespace Ailu.Api.Tests;

public class ShareTests
{
    [Fact]
    public async Task Share_taps_are_counted_per_day_without_anyone_s_id()
    {
        await using var api = await ApiFactory.StartAsync();
        var (a, b) = await api.PairAsync("+77010000041", "+77010000042");

        // Only signed-in people count, so strangers can't inflate the numbers.
        Assert.Equal(HttpStatusCode.Unauthorized,
            (await api.CreateClient().PostAsJsonAsync("/v1/stats/share", new { stage = "opened", platform = "ios" })).StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest,
            (await a.PostAsJsonAsync("/v1/stats/share", new { stage = "liked", platform = "ios" })).StatusCode);

        await Send(a, "opened", "ios", "ru", null);
        await Send(b, "opened", "ios", "ru", null);
        await Send(a, "shared", "ios", "ru", "net.whatsapp.WhatsApp.ShareExtension");
        await Send(b, "shared", "ios", "ru", "ph.telegra.Telegraph.Share");
        await Send(b, "shared", "ios", "ru", "com.example.SomeNewApp.share");
        await Send(a, "opened", "android", "kk", "ignored for a non-send");
        await Send(a, "shared", "android", "kk", null);
        await Send(a, "dismissed", "ios", "ru", null);

        // The team reads totals; the table has no column that could say who tapped.
        Assert.Equal(HttpStatusCode.Unauthorized, (await api.CreateClient().GetAsync("/v1/admin/stats/share")).StatusCode);
        var admin = api.CreateClient();
        admin.DefaultRequestHeaders.Add("X-Admin-Key", ApiFactory.AdminKey);
        var rows = (await admin.GetFromJsonAsync<List<ShareStatDto>>("/v1/admin/stats/share"))!;
        int Count(string platform, string stage, string channel) =>
            rows.Where(r => r.Platform == platform && r.Stage == stage && r.Channel == channel).Sum(r => r.Count);
        Assert.Equal(2, Count("ios", "opened", ""));
        Assert.Equal(1, Count("ios", "shared", "whatsapp"));
        Assert.Equal(1, Count("ios", "shared", "telegram"));
        Assert.Equal(1, Count("ios", "shared", "other"));
        Assert.Equal(1, Count("ios", "dismissed", ""));
        Assert.Equal(1, Count("android", "opened", ""));
        Assert.Equal(1, Count("android", "shared", ""));
        Assert.All(rows.Where(r => r.Platform == "android"), r => Assert.Equal("kk", r.Locale));

        using var scope = api.Services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<AiluDb>();
        var columns = db.Model.FindEntityType(typeof(ShareStat))!.GetProperties().Select(p => p.Name).ToList();
        Assert.Equal(["Channel", "Count", "Day", "Locale", "Platform", "Stage"], columns.Order().ToList());
        Assert.Equal(7, await db.ShareStats.CountAsync());
    }

    [Theory]
    [InlineData("com.apple.UIKit.activity.Message", "messages")]
    [InlineData("com.apple.UIKit.activity.CopyToPasteboard", "copy")]
    [InlineData("com.burbn.instagram.shareextension", "instagram")]
    [InlineData("", "")]
    [InlineData("something.else", "other")]
    public void iOS_activity_types_become_short_channel_names(string activityType, string channel) =>
        Assert.Equal(channel, ShareEndpoints.ChannelOf(activityType));

    private static async Task Send(HttpClient client, string stage, string platform, string locale, string? channel)
    {
        var res = await client.PostAsJsonAsync("/v1/stats/share", new { stage, platform, locale, channel });
        Assert.Equal(HttpStatusCode.NoContent, res.StatusCode);
    }
}
