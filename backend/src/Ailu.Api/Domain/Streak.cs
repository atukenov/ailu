namespace Ailu.Api.Domain;

// Lost* remember the streak that broke most recently, so the couple can still restore it after
// the new streak has started. RestartedOn is the first day of the new streak.
public readonly record struct StreakState(int Days, DateOnly? LastDay, DateOnly? ForgivenOn,
    int LostDays = 0, DateOnly? LostLastDay = null, DateOnly? RestartedOn = null);

// What a restore would bring back: the streak's length, and the missed days, one restore each.
public sealed record RestoreOffer(int Days, IReadOnlyList<DateOnly> MissedDays);

// A streak day is a day on which both partners did something shared. Any missed day breaks the streak;
// the couple can bring it back with restores. There is no free forgiven night any more (Lev, 2026-12-02):
// ForgivenOn stays in the state only for couples it was set for before.
public static class Streak
{
    // A broken streak can be restored until a week after the new one started.
    public const int RestoreWindowDays = 7;

    // Up to seven missed days in a row can be restored; after a longer gap the couple starts from the
    // beginning (Lev, 2026-12-02). One restore brings back one missed day.
    public const int MaxMissedDays = 7;

    // Called once, when the second partner's activity for `day` is recorded.
    public static StreakState CountDay(StreakState s, DateOnly day)
    {
        if (s.LastDay is not DateOnly last) return s with { Days = 1, LastDay = day };
        if (day <= last) return s;

        var gap = day.DayNumber - last.DayNumber;
        if (gap == 1) return s with { Days = s.Days + 1, LastDay = day };

        return new StreakState(1, day, s.ForgivenOn, s.Days, last, day);
    }

    // What to show on `today`: the streak is still alive if it can still be continued today.
    public static int Current(StreakState s, DateOnly today)
    {
        if (s.LastDay is not DateOnly last) return 0;
        return today <= last.AddDays(1) ? s.Days : 0;
    }

    // A restore is offered either for the streak that has just lapsed (no one has started over yet),
    // or for the one that broke when the couple started over in the last week.
    public static RestoreOffer? Offer(StreakState s, DateOnly today)
    {
        if (s.LastDay is not DateOnly last) return null;

        if (Current(s, today) == 0)
            return s.Days > 0 ? Price(last.AddDays(1), today, s.Days) : null;

        if (s.LostLastDay is DateOnly lost && s.RestartedOn is DateOnly restarted && s.LostDays > 0 &&
            today.DayNumber - restarted.DayNumber < RestoreWindowDays)
            return Price(lost.AddDays(1), restarted, s.LostDays);

        return null;
    }

    public static StreakState Restore(StreakState s, DateOnly today, RestoreOffer offer)
    {
        // The lapsed streak carries on as if the couple were here yesterday; today still has to count.
        if (Current(s, today) == 0)
            return s with { LastDay = today.AddDays(-1) };

        return new StreakState(s.LostDays + s.Days, s.LastDay, s.ForgivenOn);
    }

    // Missed days run from `from` up to, not including, `until`. More than MaxMissedDays of them: no restore.
    private static RestoreOffer? Price(DateOnly from, DateOnly until, int days)
    {
        if (until.DayNumber - from.DayNumber > MaxMissedDays) return null;
        var missed = Enumerable.Range(0, until.DayNumber - from.DayNumber).Select(from.AddDays).ToList();
        return new RestoreOffer(days, missed);
    }
}
