using System.Net;
using System.Net.Http.Json;
using Ailu.Api.Data;
using Ailu.Api.Domain;
using Ailu.Api.Features.Lists;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;

namespace Ailu.Api.Tests;

public class ListTests
{
    private static async Task<ListDto> Create(HttpClient client, string kind, string? title = null, string? emoji = null)
    {
        var res = await client.PostAsJsonAsync("/v1/couple/lists", new { kind, title, emoji });
        Assert.Equal(HttpStatusCode.Created, res.StatusCode);
        return (await res.Content.ReadFromJsonAsync<ListDto>())!;
    }

    private static async Task<ListDto> Ok(HttpResponseMessage res)
    {
        Assert.Equal(HttpStatusCode.OK, res.StatusCode);
        return (await res.Content.ReadFromJsonAsync<ListDto>())!;
    }

    private static async Task<ListDto> Add(HttpClient client, ListDto list, string title, string? note = null) =>
        await Ok(await client.PostAsJsonAsync($"/v1/couple/lists/{list.Id}/items", new { title, note }));

    private static Task<HttpResponseMessage> Tick(HttpClient client, ListDto list, Guid item) =>
        client.PostAsync($"/v1/couple/lists/{list.Id}/items/{item}/done", null);

    private static Task<HttpResponseMessage> Untick(HttpClient client, ListDto list, Guid item) =>
        client.DeleteAsync($"/v1/couple/lists/{list.Id}/items/{item}/done");

    private static async Task<ListDto> Open(HttpClient client, ListDto list) =>
        (await client.GetFromJsonAsync<ListDto>($"/v1/couple/lists/{list.Id}"))!;

    private static async Task<ListsDto> All(HttpClient client) =>
        (await client.GetFromJsonAsync<ListsDto>("/v1/couple/lists"))!;

    private static async Task<string?> Code(HttpResponseMessage res) =>
        (await res.Content.ReadFromJsonAsync<System.Text.Json.JsonElement>()).GetProperty("code").GetString();

    private static async Task SetPlan(ApiFactory api, CouplePlan plan)
    {
        using var scope = api.Services.CreateScope();
        await scope.ServiceProvider.GetRequiredService<AiluDb>().Couples
            .ExecuteUpdateAsync(s => s.SetProperty(c => c.Plan, plan));
    }

    [Fact]
    public async Task Both_partners_add_and_tick_items_on_one_list()
    {
        await using var api = await ApiFactory.StartAsync();
        var (a, b) = await api.PairAsync();
        var movies = await Create(a, "movies");
        Assert.Equal("movies", movies.Kind);
        Assert.Null(movies.Title);
        Assert.Equal("🎬", movies.Emoji);

        await Add(a, movies, "Интерстеллар");
        api.Clock.Advance(TimeSpan.FromMinutes(1));
        var both = await Add(b, movies, "Келін", "в кино, если ещё идёт");
        Assert.Equal(2, both.Open);
        Assert.Equal("Келін", both.Items[0].Title); // newest first
        Assert.Equal("в кино, если ещё идёт", both.Items[0].Note);
        Assert.True(both.Items[0].AddedByMe);
        Assert.False(both.Items[1].AddedByMe);

        var interstellar = both.Items[1].Id;
        var ticked = await Ok(await Tick(b, movies, interstellar));
        Assert.Equal(1, ticked.Done);
        Assert.Equal(ItemState.Done, ticked.Items.Last().State); // done ones go last
        Assert.True(ticked.Items.Last().DoneByMe);

        // Either partner can take a tick back on an ordinary list.
        var unticked = await Ok(await Untick(a, movies, interstellar));
        Assert.Equal(0, unticked.Done);

        // Either partner edits or deletes any item.
        var edited = await Ok(await a.PatchAsJsonAsync($"/v1/couple/lists/{movies.Id}/items/{both.Items[0].Id}", new { title = "Келін (2009)" }));
        Assert.Contains(edited.Items, i => i.Title == "Келін (2009)" && i.Note == "в кино, если ещё идёт");
        var left = await Ok(await a.DeleteAsync($"/v1/couple/lists/{movies.Id}/items/{both.Items[0].Id}"));
        Assert.Single(left.Items);
    }

    [Fact]
    public async Task Partner_sees_what_is_new_until_they_open_the_list()
    {
        await using var api = await ApiFactory.StartAsync();
        var (a, b) = await api.PairAsync();
        var places = await Create(a, "places");
        await Add(a, places, "Кок-Жайляу");
        await Add(a, places, "Озеро Каинды");

        Assert.Equal(2, (await All(b)).Items.Single().New);
        Assert.Equal(0, (await All(a)).Items.Single().New); // your own items are never new to you

        var opened = await Open(b, places);
        Assert.All(opened.Items, i => Assert.True(i.IsNew)); // the first open still shows what was new
        Assert.Equal(0, (await All(b)).Items.Single().New);

        api.Clock.Advance(TimeSpan.FromMinutes(5));
        var seen = await Open(a, places);
        api.Clock.Advance(TimeSpan.FromMinutes(1));
        await Tick(b, places, seen.Items[0].Id);
        Assert.Equal(1, (await All(a)).Items.Single().New); // a partner's tick is news too
    }

    [Fact]
    public async Task The_partner_gets_one_push_a_day_about_lists()
    {
        await using var api = await ApiFactory.StartAsync();
        var (a, b) = await api.PairAsync();
        (await b.PutAsJsonAsync("/v1/me/devices", new { pushToken = "token-b", platform = "ios" })).EnsureSuccessStatusCode();
        var movies = await Create(a, "movies");

        await Add(a, movies, "Интерстеллар");
        var push = Assert.Single(api.Push.Sent);
        Assert.Equal("token-b", push.To);
        Assert.Equal("Алмаз добавляет в «Посмотреть вместе»", push.Title);
        Assert.Equal("Интерстеллар", push.Body);

        var list = await Add(a, movies, "Дюна");
        await Tick(a, movies, list.Items[0].Id);
        Assert.Single(api.Push.Sent); // no more today

        api.Clock.Advance(TimeSpan.FromDays(1));
        a = await api.SignInAsync("+77010000001");
        var second = (await Open(a, movies)).Items.Single(i => i.State == ItemState.Open).Id;
        await Tick(a, movies, second);
        Assert.Equal(2, api.Push.Sent.Count);
        Assert.Equal("Алмаз отмечает в «Посмотреть вместе» ✓", api.Push.Sent.Last().Title);
    }

    [Fact]
    public async Task A_reserved_gift_stays_a_surprise_for_its_author()
    {
        await using var api = await ApiFactory.StartAsync();
        var (a, b) = await api.PairAsync();
        (await a.PutAsJsonAsync("/v1/me/devices", new { pushToken = "token-a", platform = "ios" })).EnsureSuccessStatusCode();
        var gifts = await Create(b, "gifts");
        var wish = (await Add(b, gifts, "Серьги с жемчугом")).Items.Single();
        Assert.Equal("token-a", Assert.Single(api.Push.Sent).To); // he hears about a new wish
        api.Clock.Advance(TimeSpan.FromDays(1));
        (a, b) = (await api.SignInAsync("+77010000001"), await api.SignInAsync("+77010000002"));
        api.Push.Sent.Clear();

        // The partner can't touch the wish itself.
        var url = $"/v1/couple/lists/{gifts.Id}/items/{wish.Id}";
        Assert.Equal("not_your_wish", await Code(await a.PatchAsJsonAsync(url, new { title = "Серьги" })));
        Assert.Equal("not_your_wish", await Code(await a.DeleteAsync(url)));

        // He reserves it. He sees it reserved; she still sees it open and gets no push.
        var his = await Ok(await Tick(a, gifts, wish.Id));
        Assert.Equal(ItemState.Reserved, his.Items.Single().State);
        Assert.Equal(1, his.Open);
        var hers = await Open(b, gifts);
        Assert.Equal(ItemState.Open, hers.Items.Single().State);
        Assert.False(hers.Items.Single().IsNew);
        Assert.Null(hers.Items.Single().DoneAt);
        Assert.Empty(api.Push.Sent);

        // She can't undo his reservation without knowing about it: her untick does nothing.
        Assert.Equal(ItemState.Reserved, (await Open(a, (await Ok(await Untick(b, gifts, wish.Id))))).Items.Single().State);

        // Once it has come true, she ticks it, and both see it done.
        var received = await Ok(await Tick(b, gifts, wish.Id));
        Assert.Equal(ItemState.Done, received.Items.Single().State);
        Assert.Equal(ItemState.Done, (await Open(a, gifts)).Items.Single().State);
        Assert.Single(api.Push.Sent); // he hears that it came true
        Assert.Equal("token-a", api.Push.Sent.Single().To);
        // He can't take back her tick.
        Assert.Equal(ItemState.Done, (await Ok(await Untick(a, gifts, wish.Id))).Items.Single().State);
    }

    [Fact]
    public async Task Free_couples_keep_three_lists_and_deleting_one_frees_a_slot()
    {
        await using var api = await ApiFactory.StartAsync();
        var (a, b) = await api.PairAsync();
        await Create(a, "movies");
        await Create(b, "places");
        var custom = await Create(a, "custom", "Рецепты на выходные", "🍳");
        Assert.Equal("Рецепты на выходные", custom.Title);
        Assert.Equal("🍳", custom.Emoji);

        var all = await All(a);
        Assert.Equal(3, all.Total);
        Assert.Equal(3, all.Limit);
        Assert.False(all.CanCreate);
        var full = await a.PostAsJsonAsync("/v1/couple/lists", new { kind = "gifts" });
        Assert.Equal(HttpStatusCode.Conflict, full.StatusCode);
        Assert.Equal("list_limit", await Code(full));

        Assert.Equal(HttpStatusCode.NoContent, (await b.DeleteAsync($"/v1/couple/lists/{custom.Id}")).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, (await a.GetAsync($"/v1/couple/lists/{custom.Id}")).StatusCode);
        await Create(a, "gifts");

        await SetPlan(api, CouplePlan.Plus);
        all = await All(a);
        Assert.Equal(10, all.Limit);
        Assert.True(all.CanCreate);
        await SetPlan(api, CouplePlan.Premium);
        Assert.Null((await All(a)).Limit);
    }

    [Fact]
    public async Task Bad_input_is_refused()
    {
        await using var api = await ApiFactory.StartAsync();
        var (a, _) = await api.PairAsync();
        Assert.Equal(HttpStatusCode.BadRequest, (await a.PostAsJsonAsync("/v1/couple/lists", new { kind = "books" })).StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest, (await a.PostAsJsonAsync("/v1/couple/lists", new { kind = "2" })).StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest, (await a.PostAsJsonAsync("/v1/couple/lists", new { kind = "custom" })).StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest,
            (await a.PostAsJsonAsync("/v1/couple/lists", new { kind = "custom", title = "Книги", emoji = "abc" })).StatusCode);

        var movies = await Create(a, "movies", "Фильмы на зиму");
        Assert.Equal("Фильмы на зиму", movies.Title);
        // An empty title brings the ready-made name back; a custom list has no ready-made name.
        var renamed = await Ok(await a.PatchAsJsonAsync($"/v1/couple/lists/{movies.Id}", new { title = "" }));
        Assert.Null(renamed.Title);

        var items = $"/v1/couple/lists/{movies.Id}/items";
        Assert.Equal(HttpStatusCode.BadRequest, (await a.PostAsJsonAsync(items, new { title = " " })).StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest, (await a.PostAsJsonAsync(items, new { title = new string('я', 121) })).StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest, (await a.PostAsJsonAsync(items, new { title = "Дюна", note = new string('я', 301) })).StatusCode);
    }

    [Fact]
    public async Task A_list_holds_up_to_200_items()
    {
        await using var api = await ApiFactory.StartAsync();
        var (a, _) = await api.PairAsync();
        var list = await Create(a, "places");
        using (var scope = api.Services.CreateScope())
        {
            var db = scope.ServiceProvider.GetRequiredService<AiluDb>();
            var couple = await db.SharedLists.Where(l => l.Id == list.Id).Select(l => l.CoupleId).SingleAsync();
            var user = await db.SharedLists.Where(l => l.Id == list.Id).Select(l => l.CreatedById).SingleAsync();
            db.SharedListItems.AddRange(Enumerable.Range(0, Plans.ItemsPerList - 1).Select(i => new SharedListItem
            {
                Id = Guid.NewGuid(), ListId = list.Id, CoupleId = couple, AddedById = user, Title = $"Место {i}",
                CreatedAt = api.Clock.GetUtcNow()
            }));
            await db.SaveChangesAsync();
        }
        await Add(a, list, "Последнее");
        var full = await a.PostAsJsonAsync($"/v1/couple/lists/{list.Id}/items", new { title = "Лишнее" });
        Assert.Equal("list_full", await Code(full));
    }

    [Fact]
    public async Task Another_couple_cannot_see_the_lists()
    {
        await using var api = await ApiFactory.StartAsync();
        var (a, _) = await api.PairAsync();
        var (c, _) = await api.PairAsync("+77010000003", "+77010000004");
        var list = await Create(a, "movies");
        Assert.Equal(HttpStatusCode.NotFound, (await c.GetAsync($"/v1/couple/lists/{list.Id}")).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, (await c.PostAsJsonAsync($"/v1/couple/lists/{list.Id}/items", new { title = "Дюна" })).StatusCode);
        Assert.Empty((await All(c)).Items);
    }

    [Fact]
    public async Task Deleting_an_account_takes_its_gift_wishes_and_leaves_shared_items()
    {
        await using var api = await ApiFactory.StartAsync();
        var (a, b) = await api.PairAsync();
        var gifts = await Create(a, "gifts");
        var movies = await Create(a, "movies");
        await Add(a, gifts, "Новый рюкзак");
        await Add(b, gifts, "Книга");
        await Add(a, movies, "Дюна");

        Assert.True((await a.DeleteAsync("/v1/me")).IsSuccessStatusCode);
        using var scope = api.Services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<AiluDb>();
        Assert.Equal(["Дюна", "Книга"], await db.SharedListItems.OrderBy(i => i.Title).Select(i => i.Title).ToListAsync());
    }

    [Fact]
    public async Task A_shopping_list_keeps_quantities_and_who_bought_what()
    {
        await using var api = await ApiFactory.StartAsync();
        var (a, b) = await api.PairAsync();
        (await a.PutAsJsonAsync("/v1/me/devices", new { pushToken = "token-a", platform = "ios" })).EnsureSuccessStatusCode();
        var shop = await Create(a, "shopping");
        Assert.Equal("shopping", shop.Kind);
        Assert.Equal("🛒", shop.Emoji);

        var res = await a.PostAsJsonAsync($"/v1/couple/lists/{shop.Id}/items", new { title = "Молоко", quantity = " 2 л " });
        var milk = (await Ok(res)).Items.Single();
        Assert.Equal("2 л", milk.Quantity);
        Assert.Null(milk.Assignee);
        await Add(a, shop, "Хлеб");

        api.Push.Sent.Clear();
        var bought = await Ok(await Tick(b, shop, milk.Id));
        Assert.True(bought.Items.Single(i => i.Id == milk.Id).DoneByMe);
        var push = Assert.Single(api.Push.Sent);
        Assert.Equal("token-a", push.To);
        Assert.EndsWith("✓", push.Title);
        Assert.Contains("купил", push.Title);
        Assert.Equal("Молоко · 2 л", push.Body);

        // Changing or clearing the amount; the quantity can't go past 20 characters.
        var edited = await Ok(await a.PatchAsJsonAsync($"/v1/couple/lists/{shop.Id}/items/{milk.Id}", new { quantity = "1 л" }));
        Assert.Equal("1 л", edited.Items.Single(i => i.Id == milk.Id).Quantity);
        var tooLong = await a.PatchAsJsonAsync($"/v1/couple/lists/{shop.Id}/items/{milk.Id}", new { quantity = new string('x', 21) });
        Assert.Equal(HttpStatusCode.BadRequest, tooLong.StatusCode);

        // Clearing the bought items leaves only what's still to buy.
        var cleared = await Ok(await b.DeleteAsync($"/v1/couple/lists/{shop.Id}/items/done"));
        Assert.Equal("Хлеб", Assert.Single(cleared.Items).Title);
        Assert.Equal(0, cleared.Done);
    }

    [Fact]
    public async Task A_home_list_says_whose_chore_it_is()
    {
        await using var api = await ApiFactory.StartAsync();
        var (a, b) = await api.PairAsync();
        (await b.PutAsJsonAsync("/v1/me/devices", new { pushToken = "token-b", platform = "ios" })).EnsureSuccessStatusCode();
        var home = await Create(b, "home");
        Assert.Equal("🏠", home.Emoji);

        api.Push.Sent.Clear();
        var res = await a.PostAsJsonAsync($"/v1/couple/lists/{home.Id}/items", new { title = "Вынести мусор", assignee = "partner" });
        var trash = (await Ok(res)).Items.Single();
        Assert.Equal("partner", trash.Assignee);
        Assert.Contains("просит вас", Assert.Single(api.Push.Sent).Title);
        // The partner sees the same chore as theirs.
        Assert.Equal("me", (await Open(b, home)).Items.Single().Assignee);

        res = await a.PostAsJsonAsync($"/v1/couple/lists/{home.Id}/items", new { title = "Полить цветы", assignee = "me" });
        var flowers = (await Ok(res)).Items.Single(i => i.Title == "Полить цветы");
        Assert.Equal("me", flowers.Assignee);
        Assert.Equal("partner", (await Open(b, home)).Items.Single(i => i.Id == flowers.Id).Assignee);

        // Back to "either of us".
        var either = await Ok(await b.PatchAsJsonAsync($"/v1/couple/lists/{home.Id}/items/{flowers.Id}", new { assignee = "anyone" }));
        Assert.Null(either.Items.Single(i => i.Id == flowers.Id).Assignee);
        var bad = await b.PatchAsJsonAsync($"/v1/couple/lists/{home.Id}/items/{flowers.Id}", new { assignee = "neighbour" });
        Assert.Equal(HttpStatusCode.BadRequest, bad.StatusCode);

        // Other lists ignore quantity and assignee.
        var movies = await Create(a, "movies");
        res = await a.PostAsJsonAsync($"/v1/couple/lists/{movies.Id}/items", new { title = "Дюна", quantity = "2", assignee = "me" });
        var dune = (await Ok(res)).Items.Single();
        Assert.Null(dune.Quantity);
        Assert.Null(dune.Assignee);
    }

    [Fact]
    public async Task Gift_wishes_that_came_true_are_not_cleared()
    {
        await using var api = await ApiFactory.StartAsync();
        var (a, _) = await api.PairAsync();
        var gifts = await Create(a, "gifts");
        var res = await a.DeleteAsync($"/v1/couple/lists/{gifts.Id}/items/done");
        Assert.Equal(HttpStatusCode.Conflict, res.StatusCode);
        Assert.Equal("list_keep_gifts", await Code(res));
    }

    [Fact]
    public async Task Deleting_an_account_hands_its_chores_back_to_either()
    {
        await using var api = await ApiFactory.StartAsync();
        var (a, b) = await api.PairAsync();
        var home = await Create(a, "home");
        await Ok(await b.PostAsJsonAsync($"/v1/couple/lists/{home.Id}/items", new { title = "Пропылесосить", assignee = "partner" }));

        Assert.True((await a.DeleteAsync("/v1/me")).IsSuccessStatusCode);
        using var scope = api.Services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<AiluDb>();
        Assert.Null((await db.SharedListItems.SingleAsync()).AssignedToId);
    }
}
