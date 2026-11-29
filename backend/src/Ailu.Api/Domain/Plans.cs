using Ailu.Api.Data;

namespace Ailu.Api.Domain;

// Photos a couple keeps: Free 200, Plus 500, Premium 1 200 (Lev, 2026-10-17; no memory packs on top).
// The byte quotas only back the count up: a processed photo is about 1.25 MB, so each quota leaves
// room for photos four times that size.
public static class Plans
{
    public const int FreePhotos = 200;
    public const int PlusPhotos = 500;
    public const int PremiumPhotos = 1200;

    // Free couples work on two goals at a time; finished and removed goals don't count (gamification
    // and monetization docs: "Free 2 цели, Plus и выше без лимита").
    public const int FreeGoals = 2;

    public static int? GoalLimit(CouplePlan plan) => plan == CouplePlan.Free ? FreeGoals : null;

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
        CouplePlan.Plus => 2_500_000_000,
        CouplePlan.Premium => 6_000_000_000,
        _ => 1_000_000_000
    };
}
