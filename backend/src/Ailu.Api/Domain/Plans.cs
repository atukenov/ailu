using Ailu.Api.Data;

namespace Ailu.Api.Domain;

// Photos a couple keeps: Free 50, Plus 150, Premium 500 (Lev, 2026-11-29; was 200/500/1 200, no memory packs).
// The byte quotas only back the count up: a processed photo is about 1.25 MB, so each quota leaves
// room for photos four times that size.
public static class Plans
{
    public const int FreePhotos = 50;
    public const int PlusPhotos = 150;
    public const int PremiumPhotos = 500;

    // Goals a couple keeps: Free 3, Plus 10, Premium without a limit (Lev, 2026-11-29). The limit counts
    // every goal the couple has, finished ones too, since a finished goal can't be removed. Only goals
    // removed by both partners (or withdrawn proposals) free a slot. A couple over the limit after a
    // downgrade keeps every goal and just can't add new ones.
    public const int FreeGoals = 3;
    public const int PlusGoals = 10;

    public static int? GoalLimit(CouplePlan plan) => plan switch
    {
        CouplePlan.Free => FreeGoals,
        CouplePlan.Plus => PlusGoals,
        _ => null
    };

    // Countdowns a couple keeps going at once: Free 2, Plus 10, Premium without a limit (Claude's reading of
    // the coordinator's "Free a small limit, paid more", 2026-11-29; not yet confirmed by Lev). Only the ones
    // still ahead count: a one-off countdown whose day has passed frees its slot, a yearly one never does.
    public const int FreeCountdowns = 2;
    public const int PlusCountdowns = 10;

    public static int? CountdownLimit(CouplePlan plan) => plan switch
    {
        CouplePlan.Free => FreeCountdowns,
        CouplePlan.Plus => PlusCountdowns,
        _ => null
    };

    // Calendar plans still ahead a couple keeps: Free 10, Plus 50, Premium without a limit (Claude's choice,
    // 2026-11-30, not yet confirmed by Lev). A plan whose last day is over frees its slot, so a free couple
    // can always see the coming week or two of each other's plans. Countdowns, birthdays and holidays on
    // the calendar don't count.
    public const int FreeCalendarPlans = 10;
    public const int PlusCalendarPlans = 50;

    public static int? CalendarPlanLimit(CouplePlan plan) => plan switch
    {
        CouplePlan.Free => FreeCalendarPlans,
        CouplePlan.Plus => PlusCalendarPlans,
        _ => null
    };

    // Shared lists a couple keeps: Free 3, Plus 10, Premium without a limit, like goals. Unlike a
    // finished goal, a list can be deleted, which frees its slot. Every plan gets the same items per list.
    public const int FreeLists = 3;
    public const int PlusLists = 10;
    public const int ItemsPerList = 200;

    public static int? ListLimit(CouplePlan plan) => plan switch
    {
        CouplePlan.Free => FreeLists,
        CouplePlan.Plus => PlusLists,
        _ => null
    };

    // The task of the day, plus two more on request for paid couples (monetization doc: Free 1, Plus 3
    // a day; Premium has "всё из Plus", and its two extra tasks are personal ones written by AI).
    public static int TasksPerDay(CouplePlan plan) => plan == CouplePlan.Free ? 1 : 3;

    // The love-languages quiz is a Plus feature (gamification doc). A result taken on a paid plan stays
    // visible after the plan ends; taking it again needs the plan.
    public static bool LoveQuiz(CouplePlan plan) => plan != CouplePlan.Free;

    // AI selections and personal tasks are Premium only: they are the one cost that grows with use
    // (monetization doc: "Premium несёт расходы на AI"). A selection is five ideas; 30 a month is about
    // one a day. Personal tasks are the paid extra tasks, so the plan's daily task limit caps them.
    public const int PremiumAiPicksPerMonth = 30;

    public static int AiPicksPerMonth(CouplePlan plan) => plan == CouplePlan.Premium ? PremiumAiPicksPerMonth : 0;

    // Chess between the partners is Premium only (Lev, 2026-12-01).
    public static bool Chess(CouplePlan plan) => plan == CouplePlan.Premium;

    public static bool PersonalTasks(CouplePlan plan) => plan == CouplePlan.Premium;

    public static int PhotoLimit(CouplePlan plan) => plan switch
    {
        CouplePlan.Plus => PlusPhotos,
        CouplePlan.Premium => PremiumPhotos,
        _ => FreePhotos
    };

    // Streak restores: three a month for every plan, free of charge; each one past those is bought in the store
    // (Lev, 2026-11-29, replacing Free 1 / Plus 3 / Premium 5 for нұр). One restore brings back one missed day.
    public const int FreeStreakRestoresPerMonth = 3;

    public static long QuotaBytes(CouplePlan plan) => plan switch
    {
        CouplePlan.Plus => 750_000_000,
        CouplePlan.Premium => 2_500_000_000,
        _ => 250_000_000
    };
}
