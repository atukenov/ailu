using Ailu.Api.Data;
using Ailu.Api.Domain;
using Ailu.Api.Infrastructure;
using Ailu.Api.Services;
using Microsoft.EntityFrameworkCore;
using Catalog = Ailu.Api.Domain.Recipes;

namespace Ailu.Api.Features.Recipes;

// CookedToday: one of the two marked it cooked on the couple's today, so the app can offer to take it back.
// OpensWith: the cheapest plan that opens it (free, plus or premium), for the lock label.
public sealed record RecipeDto(string Id, string Meal, bool Open, bool Saved, bool SavedByMe, int Cooked,
    DateOnly? LastCookedOn, bool CookedToday, string OpensWith);

// FreePerMeal: recipes open in each meal on the couple's plan (null without a limit; the name stays for
// older app builds). NextPlan: the plan that opens more, if any.
public sealed record RecipesDto(string Plan, int? FreePerMeal, string? NextPlan, IReadOnlyList<RecipeDto> Items);

// Recipes a couple cooks together. The catalog and its texts are in the app; the server keeps which
// recipes are open on the couple's plan, which ones they saved, and the days they cooked each one.
// Saving and cooking count as the couple's shared activity for the streak; they earn no нұр.
public static class RecipeEndpoints
{
    public static void Map(IEndpointRouteBuilder app)
    {
        var g = app.MapGroup("/v1/couple/recipes").WithTags("Recipes").RequireAuthorization();
        g.MapGet("", List);
        g.MapPost("/{id}/saved", Save);
        g.MapDelete("/{id}/saved", Unsave);
        g.MapPost("/{id}/cooked", Cook);
        g.MapDelete("/{id}/cooked", Uncook);
    }

    private static async Task<IResult> List(HttpContext http, AiluDb db, TimeProvider clock, CancellationToken ct)
    {
        var scope = await CurrentUser.CoupleAsync(http.User, db, ct);
        if (scope is null) return Errors.NoCouple();
        var items = await Load(scope, db, CoupleCalendar.Today(scope.Couple, clock), ct);
        return Results.Ok(new RecipesDto(scope.Couple.Plan.ToString().ToLowerInvariant(),
            Plans.RecipesPerMeal(scope.Couple.Plan), Plans.Next(scope.Couple.Plan)?.ToString().ToLowerInvariant(), items));
    }

    private static async Task<IResult> Save(string id, HttpContext http, AiluDb db, ActivityService activity,
        TimeProvider clock, CancellationToken ct)
    {
        var scope = await CurrentUser.CoupleAsync(http.User, db, ct);
        if (scope is null) return Errors.NoCouple();
        var today = CoupleCalendar.Today(scope.Couple, clock);
        if (await Check(id, scope, db, ct) is { } problem) return problem;

        if (!await db.RecipeSaves.AnyAsync(x => x.CoupleId == scope.Couple.Id && x.RecipeId == id, ct))
        {
            db.RecipeSaves.Add(new RecipeSave
            {
                CoupleId = scope.Couple.Id, RecipeId = id, SavedById = scope.UserId, SavedAt = clock.GetUtcNow()
            });
            await activity.RecordAsync(scope.Couple, scope.UserId, today, ct);
            try
            {
                await db.SaveChangesAsync(ct);
            }
            catch (DbUpdateException)
            {
                // The partner saved it at the same moment.
            }
        }
        return Results.Ok(await One(id, scope, db, today, ct));
    }

    // Either partner takes a recipe out of the saved ones.
    private static async Task<IResult> Unsave(string id, HttpContext http, AiluDb db, TimeProvider clock, CancellationToken ct)
    {
        var scope = await CurrentUser.CoupleAsync(http.User, db, ct);
        if (scope is null) return Errors.NoCouple();
        if (Catalog.Find(id) is null) return NotFound();
        await db.RecipeSaves.Where(x => x.CoupleId == scope.Couple.Id && x.RecipeId == id).ExecuteDeleteAsync(ct);
        return Results.Ok(await One(id, scope, db, CoupleCalendar.Today(scope.Couple, clock), ct));
    }

    // "Приготовили вместе": one mark a day per recipe, so a second tap (or the partner's) changes nothing.
    private static async Task<IResult> Cook(string id, HttpContext http, AiluDb db, ActivityService activity,
        TimeProvider clock, CancellationToken ct)
    {
        var scope = await CurrentUser.CoupleAsync(http.User, db, ct);
        if (scope is null) return Errors.NoCouple();
        var today = CoupleCalendar.Today(scope.Couple, clock);
        if (await Check(id, scope, db, ct) is { } problem) return problem;

        if (!await db.RecipeCooks.AnyAsync(x => x.CoupleId == scope.Couple.Id && x.RecipeId == id && x.CookedOn == today, ct))
        {
            db.RecipeCooks.Add(new RecipeCook
            {
                Id = Guid.NewGuid(), CoupleId = scope.Couple.Id, RecipeId = id, CookedOn = today,
                MarkedById = scope.UserId, MarkedAt = clock.GetUtcNow()
            });
            await activity.RecordAsync(scope.Couple, scope.UserId, today, ct);
            try
            {
                await db.SaveChangesAsync(ct);
            }
            catch (DbUpdateException)
            {
                // The partner marked it at the same moment.
            }
        }
        return Results.Ok(await One(id, scope, db, today, ct));
    }

    // Takes back today's mark, for a mistaken tap. Earlier days stay in the couple's history.
    private static async Task<IResult> Uncook(string id, HttpContext http, AiluDb db, TimeProvider clock, CancellationToken ct)
    {
        var scope = await CurrentUser.CoupleAsync(http.User, db, ct);
        if (scope is null) return Errors.NoCouple();
        if (Catalog.Find(id) is null) return NotFound();
        var today = CoupleCalendar.Today(scope.Couple, clock);
        await db.RecipeCooks.Where(x => x.CoupleId == scope.Couple.Id && x.RecipeId == id && x.CookedOn == today)
            .ExecuteDeleteAsync(ct);
        return Results.Ok(await One(id, scope, db, today, ct));
    }

    // A recipe must exist and be open to the couple to be saved or cooked.
    private static async Task<IResult?> Check(string id, CoupleScope scope, AiluDb db, CancellationToken ct)
    {
        if (Catalog.Find(id) is not { } recipe) return NotFound();
        if (Catalog.OpenOn(recipe, scope.Couple.Plan)) return null;
        var kept = await db.RecipeSaves.AnyAsync(x => x.CoupleId == scope.Couple.Id && x.RecipeId == id, ct) ||
                   await db.RecipeCooks.AnyAsync(x => x.CoupleId == scope.Couple.Id && x.RecipeId == id, ct);
        return kept ? null : Errors.Forbidden("recipe_plan", $"Этот рецепт открывается с {Catalog.OpensWith(recipe)}.");
    }

    private static async Task<RecipeDto> One(string id, CoupleScope scope, AiluDb db, DateOnly today, CancellationToken ct) =>
        (await Load(scope, db, today, ct)).Single(r => r.Id == id);

    private static async Task<List<RecipeDto>> Load(CoupleScope scope, AiluDb db, DateOnly today, CancellationToken ct)
    {
        var coupleId = scope.Couple.Id;
        var saves = await db.RecipeSaves.AsNoTracking().Where(x => x.CoupleId == coupleId)
            .ToDictionaryAsync(x => x.RecipeId, x => x.SavedById, ct);
        var cooks = (await db.RecipeCooks.AsNoTracking().Where(x => x.CoupleId == coupleId)
                .Select(x => new { x.RecipeId, x.CookedOn }).ToListAsync(ct))
            .GroupBy(x => x.RecipeId)
            .ToDictionary(g => g.Key, g => (Count: g.Count(), Last: g.Max(x => x.CookedOn)));

        return Catalog.All.Select(r =>
        {
            var saved = saves.TryGetValue(r.Id, out var by);
            var cooked = cooks.TryGetValue(r.Id, out var c);
            return new RecipeDto(r.Id, r.Meal, Catalog.OpenOn(r, scope.Couple.Plan) || saved || cooked, saved, saved && by == scope.UserId,
                cooked ? c.Count : 0, cooked ? c.Last : null, cooked && c.Last == today,
                Catalog.OpensWith(r).ToString().ToLowerInvariant());
        }).ToList();
    }

    private static IResult NotFound() => Errors.NotFound("recipe_not_found", "Такого рецепта нет.");
}
