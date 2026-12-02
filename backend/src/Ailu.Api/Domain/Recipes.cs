namespace Ailu.Api.Domain;

// Recipes to cook together (Lev, 2026-11-30: "рецепты на завтрак, обед и ужин"). The texts live in the app,
// in both languages, like the love quiz's; the server only knows each recipe's id and meal, so it can keep
// the couple's saved recipes and the days they cooked.
//
// Each plan opens the first recipes of every meal, as many as the plans table says (Free 3, Plus 6, Premium
// all). A recipe the couple saved or cooked while it was open stays open after the plan drops.
public static class Recipes
{
    public const string Breakfast = "breakfast";
    public const string Lunch = "lunch";
    public const string Dinner = "dinner";

    public sealed record Entry(string Id, string Meal);

    // Order matters: the app lists them in this order within a meal. Add new ones at the end of their meal.
    public static readonly IReadOnlyList<Entry> All =
    [
        new("syrniki", Breakfast),
        new("baursaki", Breakfast),
        new("shakshuka", Breakfast),
        new("kuymak", Breakfast),
        new("tary-botka", Breakfast),
        new("oatmeal", Breakfast),
        new("oladi", Breakfast),
        new("hot-sandwiches", Breakfast),

        new("kespe", Lunch),
        new("lagman", Lunch),
        new("chicken-salad", Lunch),
        new("pumpkin-soup", Lunch),
        new("tomato-pasta", Lunch),
        new("quick-samsa", Lunch),
        new("kuyrdak", Lunch),
        new("buckwheat", Lunch),

        new("beshbarmak", Dinner),
        new("baked-chicken", Dinner),
        new("lavash-pizza", Dinner),
        new("manty", Dinner),
        new("plov", Dinner),
        new("fish-foil", Dinner),
        new("stuffed-peppers", Dinner),
        new("chicken-skewers", Dinner),
    ];

    private static readonly Dictionary<string, Entry> ById = All.ToDictionary(e => e.Id);

    public static Entry? Find(string id) => ById.GetValueOrDefault(id);

    // A recipe's place within its meal, from 1.
    private static readonly Dictionary<string, int> PlaceInMeal =
        All.GroupBy(e => e.Meal).SelectMany(g => g.Select((e, i) => (e.Id, Place: i + 1))).ToDictionary(x => x.Id, x => x.Place);

    public static bool OpenOn(Entry e, Data.CouplePlan plan) =>
        Plans.RecipesPerMeal(plan) is not int perMeal || PlaceInMeal[e.Id] <= perMeal;

    // The cheapest plan that opens this recipe, for the lock label.
    public static Data.CouplePlan OpensWith(Entry e) => Plans.Lowest(l => l.RecipesPerMeal is not int n || PlaceInMeal[e.Id] <= n);
}
