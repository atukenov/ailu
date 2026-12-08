namespace Ailu.Api.Domain;

// The weekly challenge (community features proposal, option A, chosen by Lev 2026-12-08): one small thing
// every couple in Ailu does the same week, so the app can say how many couples did it. The texts live in the
// app in both languages, like the recipes'; the server only knows the ids and which week gets which.
//
// A week runs Monday to Sunday in the couple's own time zone. Weeks follow the list in order from Epoch,
// round and round; a week with a special day in it (14 February, Наурыз, New Year) gets that day's
// challenge instead, and the list carries on the next week where it would have been.
public static class Challenges
{
    // A Monday: the first week of the list.
    public static readonly DateOnly Epoch = new(2026, 12, 7);

    // Counts of other couples are shown only from this many, so a small number never singles anyone out and
    // an empty-looking "2 couples" never shows in the first weeks.
    public const int MinShown = 10;

    // Order matters: add new ones at the end, or the weeks already planned shift.
    public static readonly IReadOnlyList<string> All =
    [
        "childhood-dish", "phone-free-walk", "love-letters", "sunrise", "new-place", "photo-recreate",
        "compliment-week", "board-game", "kitchen-dance", "parents-call", "picnic", "future-letter",
        "no-screens-evening", "new-cuisine", "swap-chores", "stargazing", "memory-lane", "small-gift",
        "learn-together", "breakfast-in-bed", "childhood-cartoon", "gratitude", "museum", "wish-list",
        "dastarkhan", "dream-trip", "long-hug", "playlist", "good-deed", "new-questions", "workout", "handmade",
    ];

    public sealed record Special(int Month, int Day, string Id);

    public static readonly IReadOnlyList<Special> Specials =
    [
        new(2, 14, "valentine"),
        new(3, 22, "nauryz"),
        new(12, 31, "new-year"),
    ];

    private static readonly HashSet<string> Known = [.. All, .. Specials.Select(s => s.Id)];

    public static bool Exists(string id) => Known.Contains(id);

    public static DateOnly WeekStart(DateOnly day) => day.AddDays(-(((int)day.DayOfWeek + 6) % 7));

    public static string ForWeek(DateOnly weekStart)
    {
        for (var i = 0; i < 7; i++)
        {
            var d = weekStart.AddDays(i);
            if (Specials.FirstOrDefault(s => s.Month == d.Month && s.Day == d.Day) is { } special) return special.Id;
        }
        var weeks = (weekStart.DayNumber - Epoch.DayNumber) / 7;
        return All[((weeks % All.Count) + All.Count) % All.Count];
    }

    // A count of other couples as the app may show it: null below MinShown.
    public static int? Shown(int count) => count >= MinShown ? count : null;
}
