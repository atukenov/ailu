namespace Ailu.Api.Infrastructure;

// Problem details with a stable machine-readable `code`, and a `detail` in the brand voice. The
// app shows its own translation of the code when it has one and falls back to the Russian detail.
public static class Errors
{
    public static IResult Validation(string field, string message) =>
        Results.ValidationProblem(new Dictionary<string, string[]> { [field] = [message] }, detail: message,
            extensions: new Dictionary<string, object?> { ["code"] = $"invalid_{field}" });

    public static IResult Unauthorized(string code, string message) => Problem(StatusCodes.Status401Unauthorized, code, message);
    public static IResult Forbidden(string code, string message) => Problem(StatusCodes.Status403Forbidden, code, message);
    public static IResult NotFound(string code, string message) => Problem(StatusCodes.Status404NotFound, code, message);
    public static IResult Conflict(string code, string message) => Problem(StatusCodes.Status409Conflict, code, message);
    public static IResult Unavailable(string code, string message) => Problem(StatusCodes.Status503ServiceUnavailable, code, message);
    public static IResult TooManyRequests(string message) => Problem(StatusCodes.Status429TooManyRequests, "too_many_requests", message);

    // A ping sent before the gap is over; RetryAt says when the next one can go.
    public static IResult TooSoon(DateTimeOffset retryAt) =>
        Results.Problem(statusCode: StatusCodes.Status429TooManyRequests, detail: "Чуть позже: пинг недавно уже ушёл.",
            extensions: new Dictionary<string, object?> { ["code"] = "ping_too_soon", ["retryAt"] = retryAt });

    public static IResult NoCouple() => Problem(StatusCodes.Status409Conflict, "no_couple", "Сначала создайте пару.");

    private static IResult Problem(int status, string code, string message) =>
        Results.Problem(statusCode: status, detail: message, extensions: new Dictionary<string, object?> { ["code"] = code });
}
