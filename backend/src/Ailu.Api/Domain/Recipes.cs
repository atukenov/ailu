namespace Ailu.Api.Domain;

// Recipes to cook together (Lev, 2026-11-30: "рецепты на завтрак, обед и ужин"). The texts live in the app,
// in both languages, like the love quiz's; the server only knows each recipe's id, its meal and whether
// it is open on the free plan, so it can keep the couple's saved recipes and the days they cooked.
//
// Free couples get three recipes per meal, Plus and Premium all of them (Claude's reading, 2026-11-30; not yet
// confirmed by Lev). A recipe the couple saved or cooked on a paid plan stays open after the plan ends.
public static class Recipes
{
    public const string Breakfast = "breakfast";
    public const string Lunch = "lunch";
    public const string Dinner = "dinner";

    public sealed record Entry(string Id, string Meal, bool Free);

    // Order matters: the app lists them in this order within a meal. Add new ones at the end of their meal.
    public static readonly IReadOnlyList<Entry> All =
    [
        new("syrniki", Breakfast, true),
        new("baursaki", Breakfast, true),
        new("shakshuka", Breakfast, true),
        new("kuymak", Breakfast, false),
        new("tary-botka", Breakfast, false),
        new("oatmeal", Breakfast, false),
        new("oladi", Breakfast, false),
        new("hot-sandwiches", Breakfast, false),

        new("kespe", Lunch, true),
        new("lagman", Lunch, true),
        new("chicken-salad", Lunch, true),
        new("pumpkin-soup", Lunch, false),
        new("tomato-pasta", Lunch, false),
        new("quick-samsa", Lunch, false),
        new("kuyrdak", Lunch, false),
        new("buckwheat", Lunch, false),

        new("beshbarmak", Dinner, true),
        new("baked-chicken", Dinner, true),
        new("lavash-pizza", Dinner, true),
        new("manty", Dinner, false),
        new("plov", Dinner, false),
        new("fish-foil", Dinner, false),
        new("stuffed-peppers", Dinner, false),
        new("chicken-skewers", Dinner, false),
    ];

    private static readonly Dictionary<string, Entry> ById = All.ToDictionary(e => e.Id);

    public static Entry? Find(string id) => ById.GetValueOrDefault(id);

    public static bool AllOpen(Data.CouplePlan plan) => plan != Data.CouplePlan.Free;
}
