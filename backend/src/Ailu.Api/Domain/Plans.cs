using Ailu.Api.Data;

namespace Ailu.Api.Domain;

// What each plan allows, in one table (Lev, 2026-12-02: "divide subscriptions by limits, as goals do").
// Every feature gives Free a small number, Plus more and Premium the most or no limit, instead of locking
// whole features behind a plan. Only the AI features and chess stay Premium only (Lev, 2026-11-27 and
// 2026-12-01): AI is the one cost that grows with use. A null limit means no limit.
//
// Changing a number here changes it everywhere: the server enforces it, and the app's paywall reads the
// same table from GET /v1/plans, so it needs no new build. Nothing a couple already made, saved, cooked or
// earned is taken away when the plan drops; only new things check the limit.
public sealed record PlanLimits(
    // Photos kept: Free 50, Plus 150, Premium 500 (Lev, 2026-11-29; no memory packs).
    int Photos,
    // Bytes kept, backing the photo count up: a processed photo is about 1.25 MB, so each quota leaves
    // room for photos four times that size.
    long StorageBytes,
    // Goals kept, finished ones too since a finished goal can't be removed (Lev, 2026-11-29).
    int? Goals,
    // Calendar plans (Lev, 2026-12-02: Plus 50, Premium unlimited). Like goals, past plans count too since
    // they can't be removed; removing a plan still ahead frees its slot. Countdowns, birthdays and holidays
    // on the calendar don't count.
    int? CalendarPlans,
    // Countdowns still ahead. A one-off countdown whose day has passed frees its slot, a yearly one never does.
    int? Countdowns,
    // Shared lists. A deleted list frees its slot.
    int? Lists,
    // Items in one list, the same on every plan.
    int ItemsPerList,
    // The task of the day plus extra ones on request. Premium's extra tasks are personal ones written by AI.
    int TasksPerDay,
    // How far back the timeline shows, in days. The first day together always shows.
    int? HistoryDays,
    // Recipes open in each meal, the first ones in the catalog's order.
    int? RecipesPerMeal,
    // Achievements open to mark, the first ones in the collection's order.
    int? Achievements,
    // Love-languages quiz rounds the couple can finish. A round already started can always be finished.
    int? LoveQuizzes,
    // AI selections a calendar month (five ideas each); 0 means the feature is closed.
    int AiPicksPerMonth,
    // Premium's extra tasks are written by AI for the couple.
    bool PersonalTasks,
    // Chess between the partners.
    bool Chess,
    // The Premium outfits for the pet (the others are won by the streak on every plan).
    bool PremiumPetExtras);

public static class Plans
{
    // Constants only for the numbers tests and attributes need at compile time; the table below uses them.
    public const int FreePhotos = 50;
    public const int PlusPhotos = 150;
    public const int PremiumPhotos = 500;
    public const int FreeGoals = 3;
    public const int PremiumAiPicksPerMonth = 30;

    public static readonly IReadOnlyDictionary<CouplePlan, PlanLimits> Table = new Dictionary<CouplePlan, PlanLimits>
    {
        [CouplePlan.Free] = new(
            Photos: FreePhotos, StorageBytes: 250_000_000, Goals: FreeGoals, CalendarPlans: 10, Countdowns: 2, Lists: 3,
            ItemsPerList: 200, TasksPerDay: 1, HistoryDays: 90, RecipesPerMeal: 3, Achievements: 3, LoveQuizzes: 1,
            AiPicksPerMonth: 0, PersonalTasks: false, Chess: false, PremiumPetExtras: false),
        [CouplePlan.Plus] = new(
            Photos: PlusPhotos, StorageBytes: 750_000_000, Goals: 10, CalendarPlans: 50, Countdowns: 10, Lists: 10,
            ItemsPerList: 200, TasksPerDay: 3, HistoryDays: 365, RecipesPerMeal: 6, Achievements: 12, LoveQuizzes: null,
            AiPicksPerMonth: 0, PersonalTasks: false, Chess: false, PremiumPetExtras: false),
        [CouplePlan.Premium] = new(
            Photos: PremiumPhotos, StorageBytes: 2_500_000_000, Goals: null, CalendarPlans: null, Countdowns: null, Lists: null,
            ItemsPerList: 200, TasksPerDay: 3, HistoryDays: null, RecipesPerMeal: null, Achievements: null, LoveQuizzes: null,
            AiPicksPerMonth: PremiumAiPicksPerMonth, PersonalTasks: true, Chess: true, PremiumPetExtras: true),
    };

    public static PlanLimits For(CouplePlan plan) => Table[plan];

    // The plan above this one, if any: where a limit message points.
    public static CouplePlan? Next(CouplePlan plan) => plan switch
    {
        CouplePlan.Free => CouplePlan.Plus,
        CouplePlan.Plus => CouplePlan.Premium,
        _ => null
    };

    // The cheapest plan where `allows` holds, for "opens with Plus" style messages and labels.
    public static CouplePlan Lowest(Func<PlanLimits, bool> allows) =>
        Table.Where(p => allows(p.Value)).Select(p => p.Key).DefaultIfEmpty(CouplePlan.Premium).Min();

    // "В Plus — до 10." / "В Premium — без ограничений." for a limit message, or "" on the top plan.
    public static string NextOffer(CouplePlan plan, Func<PlanLimits, int?> limit)
    {
        if (Next(plan) is not { } next) return "";
        return limit(For(next)) is int n ? $" В {next} — до {n}." : $" В {next} — без ограничений.";
    }

    public static int PhotoLimit(CouplePlan plan) => For(plan).Photos;
    public static long QuotaBytes(CouplePlan plan) => For(plan).StorageBytes;
    public static int? GoalLimit(CouplePlan plan) => For(plan).Goals;
    public static int? CalendarPlanLimit(CouplePlan plan) => For(plan).CalendarPlans;
    public static int? CountdownLimit(CouplePlan plan) => For(plan).Countdowns;
    public static int? ListLimit(CouplePlan plan) => For(plan).Lists;
    public static int ItemsPerList => For(CouplePlan.Free).ItemsPerList;
    public static int TasksPerDay(CouplePlan plan) => For(plan).TasksPerDay;
    public static int? HistoryDays(CouplePlan plan) => For(plan).HistoryDays;
    public static int? RecipesPerMeal(CouplePlan plan) => For(plan).RecipesPerMeal;
    public static int? AchievementLimit(CouplePlan plan) => For(plan).Achievements;
    public static int? LoveQuizLimit(CouplePlan plan) => For(plan).LoveQuizzes;
    public static int AiPicksPerMonth(CouplePlan plan) => For(plan).AiPicksPerMonth;
    public static bool PersonalTasks(CouplePlan plan) => For(plan).PersonalTasks;
    public static bool Chess(CouplePlan plan) => For(plan).Chess;
    public static bool PremiumPetExtras(CouplePlan plan) => For(plan).PremiumPetExtras;

    // Kept for the limits other code names directly.
    public static readonly int PlusGoals = For(CouplePlan.Plus).Goals!.Value;
    public static readonly int PlusLists = For(CouplePlan.Plus).Lists!.Value;
    public static readonly int PlusCountdowns = For(CouplePlan.Plus).Countdowns!.Value;
    public static readonly int PlusCalendarPlans = For(CouplePlan.Plus).CalendarPlans!.Value;

    // Streak restores: three a month for every plan, free of charge; each one past those is bought in the store
    // (Lev, 2026-11-29). One restore brings back one missed day.
    public const int FreeStreakRestoresPerMonth = 3;
}
