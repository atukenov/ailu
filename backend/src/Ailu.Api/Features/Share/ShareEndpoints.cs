using Ailu.Api.Data;
using Ailu.Api.Infrastructure;
using Microsoft.EntityFrameworkCore;

namespace Ailu.Api.Features.Share;

// Stage: opened, shared or dismissed. Platform: ios, android or web. Channel: what the system share sheet
// reported (iOS gives the app's activity type, Android gives nothing); the server keeps only a short known name.
public sealed record ShareEvent(string? Stage, string? Platform, string? Locale, string? Channel);
public sealed record ShareStatDto(DateOnly Day, string Platform, string Locale, string Stage, string Channel, int Count);

// "Share Ailu" counters, so the team can see whether the option is used and where people share to.
// Only counts per day are stored, never who tapped (see ShareStat). Signing in is required to keep
// strangers from inflating the numbers, but the user id is not written anywhere.
public static class ShareEndpoints
{
    public static readonly string[] Stages = ["opened", "shared", "dismissed"];
    public static readonly string[] Platforms = ["ios", "android", "web"];

    // iOS activity types (or a part of them) -> a short channel name. Anything else is "other".
    private static readonly (string Match, string Channel)[] Channels =
    [
        ("whatsapp", "whatsapp"),
        ("telegra", "telegram"),
        ("instagram", "instagram"),
        ("facebook", "facebook"),
        ("vk", "vk"),
        ("tiktok", "tiktok"),
        ("threads", "threads"),
        ("twitter", "x"),
        ("activity.message", "messages"),
        ("activity.mail", "mail"),
        ("copy", "copy"),
        ("airdrop", "airdrop"),
    ];

    public static void Map(IEndpointRouteBuilder app)
    {
        app.MapPost("/v1/stats/share", Record).RequireAuthorization().WithTags("Stats");
        app.MapGet("/v1/admin/stats/share", List).WithTags("Admin");
    }

    public static string ChannelOf(string? activityType)
    {
        if (string.IsNullOrWhiteSpace(activityType)) return "";
        var a = activityType.ToLowerInvariant();
        foreach (var (match, channel) in Channels)
            if (a.Contains(match)) return channel;
        return "other";
    }

    private static async Task<IResult> Record(ShareEvent body, AiluDb db, TimeProvider clock, CancellationToken ct)
    {
        if (body.Stage is null || !Stages.Contains(body.Stage)) return Errors.Validation("stage", "Stage: opened, shared or dismissed.");
        var platform = body.Platform is not null && Platforms.Contains(body.Platform) ? body.Platform : "other";
        var locale = body.Locale is "ru" or "kk" or "en" ? body.Locale : "ru";
        // Only a send has a channel worth knowing.
        var channel = body.Stage == "shared" ? ChannelOf(body.Channel) : "";
        var day = DateOnly.FromDateTime(clock.GetUtcNow().UtcDateTime);

        await db.Database.ExecuteSqlInterpolatedAsync($"""
            INSERT INTO "ShareStats" ("Day", "Platform", "Locale", "Stage", "Channel", "Count")
            VALUES ({day}, {platform}, {locale}, {body.Stage}, {channel}, 1)
            ON CONFLICT ("Day", "Platform", "Locale", "Stage", "Channel") DO UPDATE SET "Count" = "ShareStats"."Count" + 1
            """, ct);
        return Results.NoContent();
    }

    // The last N days (default 30, at most 366), newest first.
    private static async Task<IResult> List(HttpContext http, AiluDb db, BillingOptions options, TimeProvider clock, int? days,
        CancellationToken ct)
    {
        if (!AdminKey.Allows(http, options)) return Results.Unauthorized();
        var from = DateOnly.FromDateTime(clock.GetUtcNow().UtcDateTime).AddDays(-Math.Clamp(days ?? 30, 1, 366) + 1);
        var rows = await db.ShareStats.Where(s => s.Day >= from)
            .OrderByDescending(s => s.Day).ThenBy(s => s.Platform).ThenBy(s => s.Stage).ThenBy(s => s.Channel)
            .Select(s => new ShareStatDto(s.Day, s.Platform, s.Locale, s.Stage, s.Channel, s.Count))
            .ToListAsync(ct);
        return Results.Ok(rows);
    }
}
