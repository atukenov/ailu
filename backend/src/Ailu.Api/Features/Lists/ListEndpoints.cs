using Ailu.Api.Data;
using Ailu.Api.Domain;
using Ailu.Api.Infrastructure;
using Ailu.Api.Services;
using Microsoft.EntityFrameworkCore;

namespace Ailu.Api.Features.Lists;

public static class ItemState
{
    public const string Open = "open";
    public const string Done = "done";
    // A gift wish the reader ticked for their partner. Only the reader sees it.
    public const string Reserved = "reserved";
}

// Whose chore an item on a home list is, as the reader sees it. "anyone" clears it.
public static class Assignee
{
    public const string Me = "me";
    public const string Partner = "partner";
    public const string Anyone = "anyone";
}

public sealed record ListRequest(string? Kind, string? Title, string? Emoji);
public sealed record ItemRequest(string? Title, string? Note, string? Quantity = null, string? Assignee = null);
// Assignee is "me", "partner" or null (either of them), only on home lists.
public sealed record ItemDto(Guid Id, string Title, string? Note, string? Quantity, string? Assignee, string State, bool AddedByMe,
    bool DoneByMe, bool IsNew, DateTimeOffset CreatedAt, DateTimeOffset? DoneAt);
public sealed record ListSummaryDto(Guid Id, string Kind, string? Title, string Emoji, bool CreatedByMe, int Open, int Done,
    int New, DateTimeOffset CreatedAt);
public sealed record ListDto(Guid Id, string Kind, string? Title, string Emoji, bool CreatedByMe, int Open, int Done,
    int ItemLimit, DateTimeOffset CreatedAt, IReadOnlyList<ItemDto> Items);
public sealed record ListsDto(IReadOnlyList<ListSummaryDto> Items, string Plan, int? Limit, int Total, bool CanCreate);

// Shared lists (Lev, 2026-11-29): films to watch, places to visit, gift wishes and lists of the couple's
// own. Both partners add and tick items, and the other one hears about it: a push at most once a day
// (PushKind.SharedList), and a "new" mark on what they haven't opened yet.
//
// Gift lists keep surprises. A wish belongs to the partner who wrote it: only they edit or delete it.
// When the other partner ticks it, it is reserved for a gift, and the author still sees it open and
// is not told. The author ticks a wish once it has come true; then both see it done.
//
// Shopping and home lists (Lev, 2026-11-30) work like the others, with two extras: a shopping item can
// say how much to buy, and a chore at home can be one partner's or either one's. Both can clear the
// ticked items off in one go, so the list stays short.
public static class ListEndpoints
{
    public const string DefaultEmoji = "📝";

    private static readonly Dictionary<SharedListKind, string> Emojis = new()
    {
        [SharedListKind.Movies] = "🎬", [SharedListKind.Places] = "📍", [SharedListKind.Gifts] = "🎁",
        [SharedListKind.Custom] = DefaultEmoji, [SharedListKind.Shopping] = "🛒", [SharedListKind.Home] = "🏠",
    };

    public static void Map(IEndpointRouteBuilder app)
    {
        var g = app.MapGroup("/v1/couple").WithTags("Lists").RequireAuthorization();
        g.MapGet("/lists", List);
        g.MapPost("/lists", Create);
        g.MapGet("/lists/{id:guid}", Get);
        g.MapPatch("/lists/{id:guid}", Update);
        g.MapDelete("/lists/{id:guid}", Remove);
        g.MapPost("/lists/{id:guid}/items", AddItem);
        g.MapPatch("/lists/{id:guid}/items/{itemId:guid}", EditItem);
        g.MapDelete("/lists/{id:guid}/items/{itemId:guid}", DeleteItem);
        g.MapDelete("/lists/{id:guid}/items/done", ClearDone);
        g.MapPost("/lists/{id:guid}/items/{itemId:guid}/done", Tick);
        g.MapDelete("/lists/{id:guid}/items/{itemId:guid}/done", Untick);
    }

    // Oldest list first, so the ready-made ones a couple starts with stay on top.
    private static async Task<IResult> List(HttpContext http, AiluDb db, CancellationToken ct)
    {
        var scope = await CurrentUser.CoupleAsync(http.User, db, ct);
        if (scope is null) return Errors.NoCouple();

        var lists = await Live(db, scope).AsNoTracking().OrderBy(x => x.CreatedAt).ToListAsync(ct);
        var ids = lists.Select(x => x.Id).ToList();
        var seen = await db.SharedListReads.AsNoTracking()
            .Where(r => r.UserId == scope.UserId && ids.Contains(r.ListId))
            .ToDictionaryAsync(r => r.ListId, r => r.SeenAt, ct);

        var items = lists.Select(l =>
        {
            var dtos = l.Items.Select(i => ToDto(l, i, scope, seen.GetValueOrDefault(l.Id))).ToList();
            return new ListSummaryDto(l.Id, Kind(l), l.Title, l.Emoji, l.CreatedById == scope.UserId,
                dtos.Count(i => i.State != ItemState.Done), dtos.Count(i => i.State == ItemState.Done),
                dtos.Count(i => i.IsNew), l.CreatedAt);
        }).ToList();
        var limit = Plans.ListLimit(scope.Couple.Plan);
        return Results.Ok(new ListsDto(items, scope.Couple.Plan.ToString().ToLowerInvariant(), limit, lists.Count,
            limit is null || lists.Count < limit));
    }

    // Opening a list marks everything in it as seen; the reply still marks what was new until now.
    private static async Task<IResult> Get(Guid id, HttpContext http, AiluDb db, TimeProvider clock, CancellationToken ct)
    {
        var scope = await CurrentUser.CoupleAsync(http.User, db, ct);
        if (scope is null) return Errors.NoCouple();
        var list = await Live(db, scope).SingleOrDefaultAsync(x => x.Id == id, ct);
        if (list is null) return NotFound();

        var read = await db.SharedListReads.SingleOrDefaultAsync(r => r.ListId == id && r.UserId == scope.UserId, ct);
        var dto = ToDto(list, scope, read?.SeenAt);
        var now = clock.GetUtcNow();
        if (read is null) db.SharedListReads.Add(new SharedListRead { ListId = id, UserId = scope.UserId, SeenAt = now });
        else read.SeenAt = now;
        try
        {
            await db.SaveChangesAsync(ct);
        }
        catch (DbUpdateException)
        {
            // Two opens at once: the other one already recorded the visit.
        }
        return Results.Ok(dto);
    }

    private static async Task<IResult> Create(ListRequest body, HttpContext http, AiluDb db, ActivityService activity,
        TimeProvider clock, CancellationToken ct)
    {
        var scope = await CurrentUser.CoupleAsync(http.User, db, ct);
        if (scope is null) return Errors.NoCouple();

        if (!Enum.TryParse<SharedListKind>(body.Kind ?? "", ignoreCase: true, out var kind) || !Enum.IsDefined(kind) ||
            int.TryParse(body.Kind, out _))
            return Errors.Validation("kind", "Такого списка нет.");
        var list = new SharedList
        {
            Id = Guid.NewGuid(), CoupleId = scope.Couple.Id, CreatedById = scope.UserId, Kind = kind,
            Emoji = Emojis[kind], CreatedAt = clock.GetUtcNow()
        };
        if (Apply(body, list) is { } invalid) return invalid;

        // The couple row is locked while counting, so two lists created at once can't both take the last slot.
        await using var tx = await db.Database.BeginTransactionAsync(ct);
        await db.Database.ExecuteSqlInterpolatedAsync($"SELECT 1 FROM \"Couples\" WHERE \"Id\" = {scope.Couple.Id} FOR UPDATE", ct);
        if (Plans.ListLimit(scope.Couple.Plan) is int limit &&
            await db.SharedLists.CountAsync(x => x.CoupleId == scope.Couple.Id && x.RemovedAt == null, ct) >= limit)
            return Errors.Conflict("list_limit", scope.Couple.Plan == CouplePlan.Plus
                ? $"В Plus можно вести до {limit} списков. В Premium списки без ограничений."
                : $"В бесплатной версии можно вести до {limit} списков. В Plus — до {Plans.PlusLists}.");

        db.SharedLists.Add(list);
        await activity.RecordAsync(scope.Couple, scope.UserId, CoupleCalendar.Today(scope.Couple, clock), ct);
        await db.SaveChangesAsync(ct);
        await tx.CommitAsync(ct);
        return Results.Created($"/v1/couple/lists/{list.Id}", ToDto(list, scope, null));
    }

    // Either partner renames a list or changes its picture. An empty title brings back the ready-made name.
    private static async Task<IResult> Update(Guid id, ListRequest body, HttpContext http, AiluDb db, CancellationToken ct)
    {
        var scope = await CurrentUser.CoupleAsync(http.User, db, ct);
        if (scope is null) return Errors.NoCouple();
        var list = await Live(db, scope).SingleOrDefaultAsync(x => x.Id == id, ct);
        if (list is null) return NotFound();
        if (Apply(body with { Kind = null }, list) is { } invalid) return invalid;
        await db.SaveChangesAsync(ct);
        return Results.Ok(ToDto(list, scope, DateTimeOffset.MaxValue));
    }

    // Either partner deletes a list, with everything in it; the app asks first. The slot comes free.
    private static async Task<IResult> Remove(Guid id, HttpContext http, AiluDb db, TimeProvider clock, CancellationToken ct)
    {
        var scope = await CurrentUser.CoupleAsync(http.User, db, ct);
        if (scope is null) return Errors.NoCouple();
        var list = await db.SharedLists.SingleOrDefaultAsync(x => x.Id == id && x.CoupleId == scope.Couple.Id && x.RemovedAt == null, ct);
        if (list is null) return NotFound();
        list.RemovedAt = clock.GetUtcNow();
        await db.SaveChangesAsync(ct);
        return Results.NoContent();
    }

    private static async Task<IResult> AddItem(Guid id, ItemRequest body, HttpContext http, AiluDb db, ActivityService activity,
        PushOutbox outbox, TimeProvider clock, CancellationToken ct)
    {
        var scope = await CurrentUser.CoupleAsync(http.User, db, ct);
        if (scope is null) return Errors.NoCouple();
        var list = await Live(db, scope).SingleOrDefaultAsync(x => x.Id == id, ct);
        if (list is null) return NotFound();
        if (list.Items.Count >= Plans.ItemsPerList)
            return Errors.Conflict("list_full", $"В одном списке до {Plans.ItemsPerList} пунктов. Удалите лишнее или начните новый список.");

        var item = new SharedListItem
        {
            Id = Guid.NewGuid(), ListId = list.Id, CoupleId = list.CoupleId, AddedById = scope.UserId, Title = "",
            CreatedAt = clock.GetUtcNow()
        };
        if (ApplyItem(body, list, item, scope, requireTitle: true) is { } invalid) return invalid;
        db.SharedListItems.Add(item); // fix-up adds it to list.Items too

        var today = CoupleCalendar.Today(scope.Couple, clock);
        await activity.RecordAsync(scope.Couple, scope.UserId, today, ct);
        await db.SaveChangesAsync(ct);
        await NotifyAsync(scope, list, item, added: true, outbox, today, ct);
        return Results.Ok(ToDto(list, scope, DateTimeOffset.MaxValue));
    }

    private static async Task<IResult> EditItem(Guid id, Guid itemId, ItemRequest body, HttpContext http, AiluDb db,
        CancellationToken ct)
    {
        var scope = await CurrentUser.CoupleAsync(http.User, db, ct);
        if (scope is null) return Errors.NoCouple();
        var list = await Live(db, scope).SingleOrDefaultAsync(x => x.Id == id, ct);
        var item = list?.Items.SingleOrDefault(i => i.Id == itemId);
        if (list is null || item is null) return ItemNotFound();
        if (list.Kind == SharedListKind.Gifts && item.AddedById != scope.UserId) return NotYourWish();
        if (ApplyItem(body, list, item, scope, requireTitle: false) is { } invalid) return invalid;
        await db.SaveChangesAsync(ct);
        return Results.Ok(ToDto(list, scope, DateTimeOffset.MaxValue));
    }

    private static async Task<IResult> DeleteItem(Guid id, Guid itemId, HttpContext http, AiluDb db, CancellationToken ct)
    {
        var scope = await CurrentUser.CoupleAsync(http.User, db, ct);
        if (scope is null) return Errors.NoCouple();
        var list = await Live(db, scope).SingleOrDefaultAsync(x => x.Id == id, ct);
        var item = list?.Items.SingleOrDefault(i => i.Id == itemId);
        if (list is null || item is null) return ItemNotFound();
        if (list.Kind == SharedListKind.Gifts && item.AddedById != scope.UserId) return NotYourWish();

        db.SharedListItems.Remove(item);
        list.Items.Remove(item);
        await db.SaveChangesAsync(ct);
        return Results.Ok(ToDto(list, scope, DateTimeOffset.MaxValue));
    }

    // Takes everything ticked off the list at once: what was bought, what got done. Not on a gift list,
    // where a ticked wish is a memory of a gift that came true (and a reservation must stay a secret).
    private static async Task<IResult> ClearDone(Guid id, HttpContext http, AiluDb db, CancellationToken ct)
    {
        var scope = await CurrentUser.CoupleAsync(http.User, db, ct);
        if (scope is null) return Errors.NoCouple();
        var list = await Live(db, scope).SingleOrDefaultAsync(x => x.Id == id, ct);
        if (list is null) return NotFound();
        if (list.Kind == SharedListKind.Gifts)
            return Errors.Conflict("list_keep_gifts", "Сбывшиеся желания остаются в списке подарков.");

        var ticked = list.Items.Where(i => i.DoneAt is not null).ToList();
        db.SharedListItems.RemoveRange(ticked);
        foreach (var item in ticked) list.Items.Remove(item);
        await db.SaveChangesAsync(ct);
        return Results.Ok(ToDto(list, scope, DateTimeOffset.MaxValue));
    }

    private static async Task<IResult> Tick(Guid id, Guid itemId, HttpContext http, AiluDb db, ActivityService activity,
        PushOutbox outbox, TimeProvider clock, CancellationToken ct)
    {
        var scope = await CurrentUser.CoupleAsync(http.User, db, ct);
        if (scope is null) return Errors.NoCouple();
        var list = await Live(db, scope).SingleOrDefaultAsync(x => x.Id == id, ct);
        var item = list?.Items.SingleOrDefault(i => i.Id == itemId);
        if (list is null || item is null) return ItemNotFound();

        // A tick that is already in place stays as it is. The one exception: the author of a gift wish
        // the partner reserved doesn't know about the reservation, and their tick means it came true.
        var gift = list.Kind == SharedListKind.Gifts;
        var reservedForMe = gift && item.DoneById is { } by && by != item.AddedById && item.AddedById == scope.UserId;
        if (item.DoneAt is not null && !reservedForMe) return Results.Ok(ToDto(list, scope, DateTimeOffset.MaxValue));

        item.DoneById = scope.UserId;
        item.DoneAt = clock.GetUtcNow();
        var today = CoupleCalendar.Today(scope.Couple, clock);
        await activity.RecordAsync(scope.Couple, scope.UserId, today, ct);
        await db.SaveChangesAsync(ct);
        // Reserving a gift is a secret; everything else the partner hears about.
        if (!gift || item.AddedById == scope.UserId) await NotifyAsync(scope, list, item, added: false, outbox, today, ct);
        return Results.Ok(ToDto(list, scope, DateTimeOffset.MaxValue));
    }

    // Takes a tick back. On a gift list only the one who ticked it can, so a reservation stays secret
    // and the partner can't undo a gift that came true. Elsewhere either partner can.
    private static async Task<IResult> Untick(Guid id, Guid itemId, HttpContext http, AiluDb db, CancellationToken ct)
    {
        var scope = await CurrentUser.CoupleAsync(http.User, db, ct);
        if (scope is null) return Errors.NoCouple();
        var list = await Live(db, scope).SingleOrDefaultAsync(x => x.Id == id, ct);
        var item = list?.Items.SingleOrDefault(i => i.Id == itemId);
        if (list is null || item is null) return ItemNotFound();

        if (item.DoneAt is not null && (list.Kind != SharedListKind.Gifts || item.DoneById == scope.UserId))
        {
            item.DoneById = null;
            item.DoneAt = null;
            await db.SaveChangesAsync(ct);
        }
        return Results.Ok(ToDto(list, scope, DateTimeOffset.MaxValue));
    }

    // One push a day at most, whatever the partner adds or ticks: lists are a calm feature.
    private static async Task NotifyAsync(CoupleScope scope, SharedList list, SharedListItem item, bool added, PushOutbox outbox,
        DateOnly today, CancellationToken ct)
    {
        if (scope.Partner is not { } partner) return;
        var kk = partner.User?.Locale == Locales.Kazakh;
        var me = scope.Me.User!;
        var name = me.Name ?? (kk ? "Серіктесіңіз" : "Партнёр");
        var listName = list.Title ?? DefaultTitle(list.Kind, kk);
        var verb = (string female, string male, string neutral) =>
            me.Gender == Gender.Female ? female : me.Gender == Gender.Male ? male : neutral;
        var forPartner = item.AssignedToId == partner.UserId;
        string title;
        if (list.Kind == SharedListKind.Home && added && forPartner)
            title = kk ? $"{name} сізден өтінеді 🏠" : $"{name} просит вас 🏠";
        else if (list.Kind == SharedListKind.Home && !added)
            title = kk ? $"{name} үй шаруасын бітірді ✓" : $"{name} {verb("сделала", "сделал", "сделал(а)")} по дому ✓";
        else if (list.Kind == SharedListKind.Shopping && !added)
            title = kk ? $"{name} сатып алды ✓" : $"{name} {verb("купила", "купил", "купил(а)")} ✓";
        else if (added)
            title = kk
                ? $"{name} «{listName}» тізіміне қосты"
                : $"{name} {(me.Gender == Gender.Female ? "добавила" : me.Gender == Gender.Male ? "добавил" : "добавляет")} в «{listName}»";
        else
            title = kk
                ? $"{name} «{listName}» тізімінде белгіледі ✓"
                : $"{name} {(me.Gender == Gender.Female ? "отметила" : me.Gender == Gender.Male ? "отметил" : "отмечает")} в «{listName}» ✓";
        var body = item.Quantity is null ? item.Title : $"{item.Title} · {item.Quantity}";
        await outbox.SendOnceAsync(partner.UserId, scope.Couple.Id, today, PushKind.SharedList, title, body, ct);
    }

    // The names the app shows for ready-made lists, for pushes. Kazakh needs a native review.
    public static string DefaultTitle(SharedListKind kind, bool kk) => kind switch
    {
        SharedListKind.Movies => kk ? "Көретін фильмдер" : "Посмотреть вместе",
        SharedListKind.Places => kk ? "Баратын жерлер" : "Куда сходить",
        SharedListKind.Gifts => kk ? "Тілек-сыйлықтар" : "Хочу в подарок",
        SharedListKind.Shopping => kk ? "Сатып алу" : "Купить",
        SharedListKind.Home => kk ? "Үй шаруасы" : "Дела по дому",
        _ => kk ? "Тізім" : "Список",
    };

    private static IQueryable<SharedList> Live(AiluDb db, CoupleScope scope) =>
        db.SharedLists.Include(x => x.Items).Where(x => x.CoupleId == scope.Couple.Id && x.RemovedAt == null);

    private static IResult? Apply(ListRequest body, SharedList list)
    {
        if (body.Title is not null)
        {
            var title = body.Title.Trim();
            if (title.Length > 40) return Errors.Validation("title", "Название списка до 40 символов.");
            list.Title = title.Length == 0 ? null : title;
        }
        if (list.Kind == SharedListKind.Custom && list.Title is null)
            return Errors.Validation("title", "Назовите свой список.");

        if (body.Emoji is not null)
        {
            var emoji = body.Emoji.Trim();
            if (emoji.Length > 16 || emoji.Any(char.IsLetterOrDigit)) return Errors.Validation("emoji", "Выберите картинку для списка.");
            list.Emoji = emoji.Length == 0 ? Emojis[list.Kind] : emoji;
        }
        return null;
    }

    private static IResult? ApplyItem(ItemRequest body, SharedList list, SharedListItem item, CoupleScope scope, bool requireTitle)
    {
        if (body.Title is not null || requireTitle)
        {
            var title = body.Title?.Trim() ?? "";
            if (title.Length is 0 or > 120) return Errors.Validation("title", "Пункт от 1 до 120 символов.");
            item.Title = title;
        }
        if (body.Note is not null)
        {
            var note = body.Note.Trim();
            if (note.Length > 300) return Errors.Validation("note", "Заметка до 300 символов.");
            item.Note = note.Length == 0 ? null : note;
        }
        // Other lists ignore these, so an older app or a copy-paste can't leave stray data on them.
        if (body.Quantity is not null && list.Kind == SharedListKind.Shopping)
        {
            var quantity = body.Quantity.Trim();
            if (quantity.Length > 20) return Errors.Validation("quantity", "Количество до 20 символов.");
            item.Quantity = quantity.Length == 0 ? null : quantity;
        }
        if (body.Assignee is not null && list.Kind == SharedListKind.Home)
        {
            switch (body.Assignee)
            {
                case Assignee.Me: item.AssignedToId = scope.UserId; break;
                case Assignee.Partner when scope.Partner is { } partner: item.AssignedToId = partner.UserId; break;
                case Assignee.Anyone or "": item.AssignedToId = null; break;
                default: return Errors.Validation("assignee", "Выберите, чьё это дело.");
            }
        }
        return null;
    }

    private static string Kind(SharedList l) => l.Kind.ToString().ToLowerInvariant();

    // Open items first, newest on top, then ticked ones, latest tick first.
    private static ListDto ToDto(SharedList l, CoupleScope scope, DateTimeOffset? seenAt)
    {
        var items = l.Items.Select(i => ToDto(l, i, scope, seenAt)).ToList();
        var ordered = items.Where(i => i.State != ItemState.Done).OrderByDescending(i => i.CreatedAt)
            .Concat(items.Where(i => i.State == ItemState.Done).OrderByDescending(i => i.DoneAt)).ToList();
        return new ListDto(l.Id, Kind(l), l.Title, l.Emoji, l.CreatedById == scope.UserId,
            items.Count(i => i.State != ItemState.Done), items.Count(i => i.State == ItemState.Done), Plans.ItemsPerList,
            l.CreatedAt, ordered);
    }

    // What the reader may see of an item. A gift wish the partner reserved looks open to its author.
    // An item is new to the reader when the partner added it, or ticked it where the reader can see,
    // after the reader last opened the list. A list never opened counts everything the partner did.
    private static ItemDto ToDto(SharedList l, SharedListItem i, CoupleScope scope, DateTimeOffset? seenAt)
    {
        var me = scope.UserId;
        var hidden = l.Kind == SharedListKind.Gifts && i.DoneById is { } by && by != i.AddedById && i.AddedById == me;
        var state = i.DoneAt is null || hidden ? ItemState.Open
            : l.Kind == SharedListKind.Gifts && i.DoneById != i.AddedById ? ItemState.Reserved
            : ItemState.Done;
        var since = seenAt ?? DateTimeOffset.MinValue;
        var isNew = (i.AddedById != me && i.CreatedAt > since) ||
                    (!hidden && i.DoneById is { } doneBy && doneBy != me && i.DoneAt > since);
        var assignee = i.AssignedToId is not { } to ? null : to == me ? Assignee.Me : Assignee.Partner;
        return new ItemDto(i.Id, i.Title, i.Note, i.Quantity, assignee, state, i.AddedById == me, !hidden && i.DoneById == me, isNew, i.CreatedAt,
            hidden ? null : i.DoneAt);
    }

    private static IResult NotFound() => Errors.NotFound("list_not_found", "Этого списка больше нет.");
    private static IResult ItemNotFound() => Errors.NotFound("list_item_not_found", "Этого пункта больше нет.");
    private static IResult NotYourWish() =>
        Errors.Forbidden("not_your_wish", "Это желание партнёра: изменить или удалить его может только автор.");
}
