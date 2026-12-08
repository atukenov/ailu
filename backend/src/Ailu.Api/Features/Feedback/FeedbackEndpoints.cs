using Ailu.Api.Data;
using Ailu.Api.Domain;
using Ailu.Api.Infrastructure;
using Ailu.Api.Services;
using Microsoft.EntityFrameworkCore;

namespace Ailu.Api.Features.Feedback;

// Category: bug, idea or other (missing = other). Platform: ios, android or web. AppVersion: the app's own
// version string, so a bug can be matched to a build.
public sealed record SendFeedback(string? Category, string? Message, string? Platform, string? AppVersion, string? Locale);
public sealed record FeedbackSent(Guid Id);
public sealed record FeedbackDto(Guid Id, Guid UserId, string Category, string Message, string Platform, string AppVersion,
    string Locale, DateTimeOffset CreatedAt, DateTimeOffset? DoneAt);
public sealed record MarkFeedback(bool Done);

// "Write to us" from the profile (store review feedback asked for a way to reach the team from the app).
// The team reads the messages with the admin key, like the share counters, and marks them done.
public static class FeedbackEndpoints
{
    public static readonly string[] Platforms = ["ios", "android", "web"];

    public static void Map(IEndpointRouteBuilder app)
    {
        app.MapPost("/v1/feedback", Send).RequireAuthorization().WithTags("Feedback");
        app.MapGet("/v1/admin/feedback", List).WithTags("Admin");
        app.MapPost("/v1/admin/feedback/{id:guid}/done", Mark).WithTags("Admin");
    }

    private static async Task<IResult> Send(SendFeedback body, HttpContext http, AiluDb db, TimeProvider clock, CancellationToken ct)
    {
        var message = body.Message?.Trim() ?? "";
        if (message.Length < FeedbackLimits.MinLength) return Errors.Validation("message", "Напишите хотя бы пару слов.");
        if (message.Length > FeedbackLimits.MaxLength)
            return Errors.Validation("message", $"Сообщение до {FeedbackLimits.MaxLength} символов.");
        var category = body.Category is null ? "other" : body.Category;
        if (!FeedbackLimits.Categories.Contains(category)) return Errors.Validation("category", "Категория: bug, idea или other.");

        var me = CurrentUser.Id(http.User);
        var now = clock.GetUtcNow();
        var since = now - TimeSpan.FromDays(1);
        // One request at a time per person, so two quick taps can't both slip past the limits.
        await using var tx = await db.Database.BeginTransactionAsync(ct);
        await db.Database.ExecuteSqlInterpolatedAsync($"SELECT pg_advisory_xact_lock(hashtext({"feedback:" + me}))", ct);
        var recent = await db.Feedback.Where(f => f.UserId == me && f.CreatedAt > since)
            .Select(f => f.CreatedAt).ToListAsync(ct);
        if (recent.Count >= FeedbackLimits.PerDay)
            return TooMany("feedback_daily_limit", "На сегодня сообщений достаточно, спасибо! Напишите завтра.", recent.Min() + TimeSpan.FromDays(1));
        if (recent.Count > 0 && recent.Max() > now - FeedbackLimits.Gap)
            return TooMany("feedback_too_soon", "Сообщение только что ушло. Следующее можно через минуту.", recent.Max() + FeedbackLimits.Gap);

        var feedback = new Data.Feedback
        {
            Id = Guid.NewGuid(),
            UserId = me,
            Category = category,
            Message = message,
            Platform = body.Platform is not null && Platforms.Contains(body.Platform) ? body.Platform : "other",
            AppVersion = Short(body.AppVersion, 20),
            Locale = body.Locale is "ru" or "kk" or "en" ? body.Locale : "ru",
            CreatedAt = now,
        };
        db.Feedback.Add(feedback);
        await db.SaveChangesAsync(ct);
        await tx.CommitAsync(ct);
        return Results.Created($"/v1/admin/feedback/{feedback.Id}", new FeedbackSent(feedback.Id));
    }

    private static IResult TooMany(string code, string detail, DateTimeOffset retryAt) =>
        Results.Problem(statusCode: StatusCodes.Status429TooManyRequests, detail: detail,
            extensions: new Dictionary<string, object?> { ["code"] = code, ["retryAt"] = retryAt });

    private static string Short(string? s, int max)
    {
        var t = (s ?? "").Trim();
        return t.Length > max ? t[..max] : t;
    }

    // The last N days (default 30, at most 366), newest first. open=true leaves out the ones marked done;
    // category narrows to bug, idea or other.
    private static async Task<IResult> List(HttpContext http, AiluDb db, BillingOptions options, TimeProvider clock, int? days,
        bool? open, string? category, CancellationToken ct)
    {
        if (!AdminKey.Allows(http, options)) return Results.Unauthorized();
        var from = clock.GetUtcNow() - TimeSpan.FromDays(Math.Clamp(days ?? 30, 1, 366));
        var q = db.Feedback.Where(f => f.CreatedAt >= from);
        if (open == true) q = q.Where(f => f.DoneAt == null);
        if (!string.IsNullOrEmpty(category)) q = q.Where(f => f.Category == category);
        var rows = await q.OrderByDescending(f => f.CreatedAt)
            .Select(f => new FeedbackDto(f.Id, f.UserId, f.Category, f.Message, f.Platform, f.AppVersion, f.Locale, f.CreatedAt, f.DoneAt))
            .ToListAsync(ct);
        return Results.Ok(rows);
    }

    private static async Task<IResult> Mark(Guid id, MarkFeedback body, HttpContext http, AiluDb db, BillingOptions options,
        TimeProvider clock, CancellationToken ct)
    {
        if (!AdminKey.Allows(http, options)) return Results.Unauthorized();
        var feedback = await db.Feedback.SingleOrDefaultAsync(f => f.Id == id, ct);
        if (feedback is null) return Errors.NotFound("feedback_not_found", "Сообщение не найдено.");
        feedback.DoneAt = body.Done ? feedback.DoneAt ?? clock.GetUtcNow() : null;
        await db.SaveChangesAsync(ct);
        return Results.NoContent();
    }
}
