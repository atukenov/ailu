using Ailu.Api.Data;
using Ailu.Api.Services;

namespace Ailu.Api.Domain;

// How long a couple has been together. Many couples join Ailu a year or more into their story, so the
// counter runs from the day both partners agreed on (their first date, or the day they became official),
// and from the day they paired in the app until they agree. Each partner answers on their own; the
// couple's day changes only when both answers match, so one partner can't rewrite the other's story.
// The streak and нұр are not touched: they count what the couple does in the app, from zero.
public static class Together
{
    public static readonly DateOnly Earliest = new(1950, 1, 1);

    // Days worth marking: on the timeline, in the year story, as a push on the day and as the next goal
    // on the together screen. Past the last one the yearly anniversaries carry on.
    public static readonly int[] DayMilestones = [100, 500, 1000, 1500, 2000, 2500, 3000, 4000, 5000, 6000, 7000, 8000, 9000, 10000];

    public static string KindName(TogetherKind kind) => kind == TogetherKind.FirstDate ? "first_date" : "official";

    public static TogetherKind? ParseKind(string? name) => name switch
    {
        "first_date" => TogetherKind.FirstDate,
        "official" => TogetherKind.Official,
        _ => null
    };

    // Day 1 of the couple: the agreed day, or the day they paired.
    public static DateOnly Start(Couple couple) => couple.TogetherSince ?? CoupleCalendar.DayOf(couple, couple.StartedAt);

    public static bool Agreed(Couple couple) => couple.TogetherSince is not null;

    public static bool Agreed(Couple couple, DateOnly day, TogetherKind? kind) => couple.TogetherSince == day && couple.TogetherKind == kind;

    // The day they paired counts as day 1, so a couple that started today is on day 1.
    public static int Days(Couple couple, DateOnly today) => Math.Max(1, today.DayNumber - Start(couple).DayNumber + 1);

    // The milestone day on which the couple reaches `n` days.
    public static DateOnly MilestoneDate(DateOnly start, int n) => start.AddDays(n - 1);

    // The nth anniversary, with 29 February falling on the 28th in other years.
    public static DateOnly Anniversary(DateOnly start, int years)
    {
        var year = start.Year + years;
        return new DateOnly(year, start.Month, Math.Min(start.Day, DateTime.DaysInMonth(year, start.Month)));
    }

    // The first day-count milestone on or after today, if one is left.
    public static (int Days, DateOnly Date)? NextMilestone(DateOnly start, DateOnly today)
    {
        foreach (var n in DayMilestones)
        {
            var d = MilestoneDate(start, n);
            if (d >= today) return (n, d);
        }
        return null;
    }

    // The first anniversary on or after today (today included).
    public static (int Years, DateOnly Date) NextAnniversary(DateOnly start, DateOnly today)
    {
        var y = Math.Max(1, today.Year - start.Year);
        while (Anniversary(start, y) < today) y++;
        return (y, Anniversary(start, y));
    }

    // Both partners gave the same day and kind: that becomes the couple's. A skip or a different answer
    // leaves the couple's day as it was (until now, or the day they paired). Returns whether it changed.
    public static bool Settle(Couple couple)
    {
        var members = couple.Members.Where(m => m.LeftAt is null).ToList();
        if (members.Count != 2) return false;
        var (a, b) = (members[0], members[1]);
        if (a.TogetherSince is not { } day || a.TogetherSince != b.TogetherSince || a.TogetherKind != b.TogetherKind) return false;
        if (couple.TogetherSince == day && couple.TogetherKind == a.TogetherKind) return false;
        couple.TogetherSince = day;
        couple.TogetherKind = a.TogetherKind;
        return true;
    }

    // The push a partner gets when the other one suggests a day that differs from theirs.
    public static (string Title, string Body) ProposedPush(string? fromName, DateOnly day, bool kazakh)
    {
        var who = string.IsNullOrWhiteSpace(fromName) ? null : fromName.Trim();
        var date = day.ToString("dd.MM.yyyy");
        return kazakh
            ? ("Қашаннан бергі біргесіздер? 💞", $"{who ?? "Серіктесіңіз"} {date} күнін ұсынды. Растаңыз немесе өз күніңізді таңдаңыз.")
            : ("С какого дня вы вместе? 💞", $"{who ?? "Партнёр"} предлагает считать с {date}. Подтвердите или выберите свою дату.");
    }
}
