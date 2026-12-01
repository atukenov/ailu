using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using Ailu.Api.Data;
using Ailu.Api.Domain;
using Ailu.Api.Features.Chess;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;

namespace Ailu.Api.Tests;

public class ChessRulesTests
{
    // Standard perft counts (chessprogramming.org/Perft_Results): they only come out right when every rule
    // (castling, en passant, promotion, pins, checks) is right.
    [Theory]
    [InlineData(ChessPosition.StartFen, 1, 20)]
    [InlineData(ChessPosition.StartFen, 2, 400)]
    [InlineData(ChessPosition.StartFen, 3, 8902)]
    [InlineData(ChessPosition.StartFen, 4, 197281)]
    [InlineData("r3k2r/p1ppqpb1/bn2pnp1/3PN3/1p2P3/2N2Q1p/PPPBBPPP/R3K2R w KQkq - 0 1", 1, 48)]
    [InlineData("r3k2r/p1ppqpb1/bn2pnp1/3PN3/1p2P3/2N2Q1p/PPPBBPPP/R3K2R w KQkq - 0 1", 2, 2039)]
    [InlineData("r3k2r/p1ppqpb1/bn2pnp1/3PN3/1p2P3/2N2Q1p/PPPBBPPP/R3K2R w KQkq - 0 1", 3, 97862)]
    [InlineData("8/2p5/3p4/KP5r/1R3p1k/8/4P1P1/8 w - - 0 1", 4, 43238)]
    [InlineData("8/2p5/3p4/KP5r/1R3p1k/8/4P1P1/8 w - - 0 1", 5, 674624)]
    [InlineData("r3k2r/Pppp1ppp/1b3nbN/nP6/BBP1P3/q4N2/Pp1P2PP/R2Q1RK1 w kq - 0 1", 3, 9467)]
    [InlineData("rnbq1k1r/pp1Pbppp/2p5/8/2B5/8/PPP1NnPP/RNBQK2R w KQ - 1 8", 3, 62379)]
    [InlineData("r4rk1/1pp1qppp/p1np1n2/2b1p1B1/2B1P1b1/P1NP1N2/1PP1QPPP/R4RK1 w - - 0 10", 3, 89890)]
    public void Perft_matches_the_known_counts(string fen, int depth, long nodes) =>
        Assert.Equal(nodes, ChessPosition.FromFen(fen).Perft(depth));

    [Fact]
    public void Fen_round_trips()
    {
        const string fen = "r3k2r/p1ppqpb1/bn2pnp1/3PN3/1p2P3/2N2Q1p/PPPBBPPP/R3K2R b Kq e3 4 17";
        Assert.Equal(fen, ChessPosition.FromFen(fen).Fen());
    }

    [Fact]
    public void Fools_mate_is_checkmate()
    {
        var r = ChessReplay.Of(["f2f3", "e7e5", "g2g4", "d8h4"]);
        Assert.Equal(ChessEnd.Checkmate, r.End());
        Assert.True(r.Position.InCheck());
    }

    [Fact]
    public void Stalemate_and_dead_positions_end_the_game_drawn()
    {
        var stale = ChessReplay.Of([]);
        Assert.Equal(ChessEnd.None, stale.End());
        Assert.Empty(ChessPosition.FromFen("7k/5Q2/6K1/8/8/8/8/8 b - - 0 1").LegalMoves());
        Assert.False(ChessPosition.FromFen("7k/5Q2/6K1/8/8/8/8/8 b - - 0 1").InCheck());
        Assert.True(ChessPosition.FromFen("8/8/4k3/8/8/2B5/4K3/8 w - - 0 1").InsufficientMaterial());
        Assert.True(ChessPosition.FromFen("8/8/4k3/8/3b4/2B5/4K3/8 w - - 0 1").InsufficientMaterial()); // same-coloured bishops
        Assert.False(ChessPosition.FromFen("8/8/4k3/8/2b5/2B5/4K3/8 w - - 0 1").InsufficientMaterial());
        Assert.False(ChessPosition.FromFen("8/8/4k3/8/8/2N5/4KN2/8 w - - 0 1").InsufficientMaterial());
    }

    [Fact]
    public void Threefold_repetition_is_a_draw()
    {
        var r = ChessReplay.Of(["g1f3", "g8f6", "f3g1", "f6g8", "g1f3", "g8f6", "f3g1"]);
        Assert.Equal(ChessEnd.None, r.End());
        Assert.True(r.TryPlay("f6g8"));
        Assert.Equal(ChessEnd.Repetition, r.End());
    }

    [Fact]
    public void Illegal_moves_are_refused()
    {
        var r = ChessReplay.Of(["e2e4", "e7e5"]);
        Assert.False(r.TryPlay("e4e5")); // blocked
        Assert.False(r.TryPlay("e1e3"));
        Assert.False(r.TryPlay("zz"));
        // A pawn reaching the last rank must say what it becomes.
        var p = ChessPosition.FromFen("8/P6k/8/8/8/8/8/K7 w - - 0 1");
        Assert.Null(p.FindLegal("a7a8"));
        Assert.NotNull(p.FindLegal("a7a8n"));
    }
}

public class ChessTests
{
    private static async Task SetPlan(ApiFactory api, CouplePlan plan)
    {
        using var scope = api.Services.CreateScope();
        await scope.ServiceProvider.GetRequiredService<AiluDb>().Couples.ExecuteUpdateAsync(s => s.SetProperty(c => c.Plan, plan));
    }

    private static async Task<string?> Code(HttpResponseMessage res) =>
        (await res.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("code").GetString();

    private static async Task Devices(HttpClient a, HttpClient b)
    {
        (await a.PutAsJsonAsync("/v1/me/devices", new { pushToken = "token-a", platform = "ios" })).EnsureSuccessStatusCode();
        (await b.PutAsJsonAsync("/v1/me/devices", new { pushToken = "token-b", platform = "android" })).EnsureSuccessStatusCode();
    }

    private static async Task<ChessGameDto> StartAsWhite(HttpClient a) =>
        (await (await a.PostAsJsonAsync("/v1/couple/chess/games", new { color = "white" })).EnsureSuccessStatusCode()
            .Content.ReadFromJsonAsync<ChessGameDto>())!;

    private static Task<HttpResponseMessage> Play(HttpClient c, Guid game, string move, int? ply = null) =>
        c.PostAsJsonAsync($"/v1/couple/chess/games/{game}/moves", new { move, ply });

    private static async Task<ChessState> Ok(HttpResponseMessage res) =>
        (await res.EnsureSuccessStatusCode().Content.ReadFromJsonAsync<ChessState>())!;

    [Fact]
    public async Task Chess_is_premium_only()
    {
        await using var api = await ApiFactory.StartAsync();
        var (a, _) = await api.PairAsync();

        var state = (await a.GetFromJsonAsync<ChessState>("/v1/couple/chess"))!;
        Assert.False(state.CanPlay);
        Assert.Null(state.Game);
        Assert.Equal("free", state.Plan);
        var res = await a.PostAsJsonAsync("/v1/couple/chess/games", new { });
        Assert.Equal(HttpStatusCode.Forbidden, res.StatusCode);
        Assert.Equal("chess_plan", await Code(res));

        await SetPlan(api, CouplePlan.Plus);
        res = await a.PostAsJsonAsync("/v1/couple/chess/games", new { });
        Assert.Equal("chess_plan", await Code(res));

        await SetPlan(api, CouplePlan.Premium);
        Assert.True((await a.GetFromJsonAsync<ChessState>("/v1/couple/chess"))!.CanPlay);
        Assert.Equal(HttpStatusCode.Created, (await a.PostAsJsonAsync("/v1/couple/chess/games", new { })).StatusCode);
    }

    [Fact]
    public async Task Partners_take_turns_and_the_server_checks_every_move()
    {
        await using var api = await ApiFactory.StartAsync();
        var (a, b) = await api.PairAsync();
        await Devices(a, b);
        await SetPlan(api, CouplePlan.Premium);

        var game = await StartAsWhite(a);
        Assert.Equal("white", game.MyColor);
        Assert.Equal("me", game.Turn);
        var invite = Assert.Single(api.Push.Sent);
        Assert.Equal("token-b", invite.To);
        Assert.Contains("шахматы", invite.Title);

        // Only one game at a time.
        var second = await b.PostAsJsonAsync("/v1/couple/chess/games", new { });
        Assert.Equal("chess_active", await Code(second));

        var hers = (await b.GetFromJsonAsync<ChessState>("/v1/couple/chess"))!.Game!;
        Assert.Equal("black", hers.MyColor);
        Assert.Equal("partner", hers.Turn);

        Assert.Equal("chess_not_your_turn", await Code(await Play(b, game.Id, "e7e5")));
        var illegal = await Play(a, game.Id, "e2e5");
        Assert.Equal(HttpStatusCode.BadRequest, illegal.StatusCode);
        Assert.Equal("invalid_move", await Code(illegal));

        var after = await Ok(await Play(a, game.Id, "e2e4", 0));
        Assert.Equal(["e2e4"], after.Game!.Moves);
        Assert.Equal("partner", after.Game.Turn);
        Assert.Equal("rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq e3 0 1", after.Game.Fen);

        // A board that is behind is refused rather than played into the wrong position.
        Assert.Equal("chess_stale", await Code(await Play(b, game.Id, "e7e5", 0)));
        (await Play(b, game.Id, "e7e5", 1)).EnsureSuccessStatusCode();
    }

    [Fact]
    public async Task A_move_pushes_the_partner_only_when_they_have_likely_left()
    {
        await using var api = await ApiFactory.StartAsync();
        var (a, b) = await api.PairAsync();
        await Devices(a, b);
        await SetPlan(api, CouplePlan.Premium);
        var game = await StartAsWhite(a);
        api.Push.Sent.Clear();

        (await Play(a, game.Id, "e2e4")).EnsureSuccessStatusCode(); // right after starting: she's just been invited
        Assert.Empty(api.Push.Sent);
        await Age(api, ChessEndpoints.LivePlay);
        (await Play(b, game.Id, "e7e5")).EnsureSuccessStatusCode();
        var push = Assert.Single(api.Push.Sent);
        Assert.Equal("token-a", push.To);
        Assert.Equal("Твой ход ♟", push.Title);
    }

    private static async Task Age(ApiFactory api, TimeSpan by)
    {
        using var scope = api.Services.CreateScope();
        await scope.ServiceProvider.GetRequiredService<AiluDb>().ChessGames
            .ExecuteUpdateAsync(s => s.SetProperty(g => g.UpdatedAt, g => g.UpdatedAt - by));
    }

    [Fact]
    public async Task Checkmate_ends_the_game_counts_in_the_tally_and_pays_nur_once_a_day()
    {
        await using var api = await ApiFactory.StartAsync();
        var (a, b) = await api.PairAsync();
        await Devices(a, b);
        await SetPlan(api, CouplePlan.Premium);

        // Scholar's mate: seven plies, a real game but too short for нұр.
        var game = await StartAsWhite(a);
        string[] moves = ["e2e4", "e7e5", "f1c4", "b8c6", "d1h5", "g8f6", "h5f7"];
        ChessState state = null!;
        for (var i = 0; i < moves.Length; i++) state = await Ok(await Play(i % 2 == 0 ? a : b, game.Id, moves[i]));
        Assert.Equal("checkmate", state.Game!.Status);
        Assert.Equal("win", state.Game.Result);
        Assert.Null(state.Game.Turn);
        Assert.True(state.Game.InCheck);
        Assert.Equal(new ChessTally(1, 0, 0), state.Tally);
        Assert.Equal("Мат! ♚", api.Push.Sent.Last().Title);

        var hers = (await b.GetFromJsonAsync<ChessState>("/v1/couple/chess"))!;
        Assert.Equal("loss", hers.Game!.Result);
        Assert.Equal(new ChessTally(0, 1, 0), hers.Tally);
        Assert.Equal("chess_over", await Code(await Play(b, game.Id, "a7a6")));

        using (var scope = api.Services.CreateScope())
            Assert.False(await scope.ServiceProvider.GetRequiredService<AiluDb>().NurLedger.AnyAsync(e => e.SourceType == NurSource.Chess));

        // A longer game pays нұр, once a day.
        api.Clock.Advance(TimeSpan.FromMinutes(5));
        var next = (await (await b.PostAsJsonAsync("/v1/couple/chess/games", new { color = "white" })).EnsureSuccessStatusCode()
            .Content.ReadFromJsonAsync<ChessGameDto>())!;
        string[] shuffle = ["e2e4", "e7e5", "g1f3", "b8c6", "f1c4", "f8c5", "d2d3", "d7d6", "b1c3", "g8f6"];
        for (var i = 0; i < shuffle.Length; i++) await Ok(await Play(i % 2 == 0 ? b : a, next.Id, shuffle[i]));
        state = await Ok(await a.PostAsync($"/v1/couple/chess/games/{next.Id}/resign", null));
        Assert.Equal("resigned", state.Game!.Status);
        Assert.Equal("loss", state.Game.Result);
        Assert.Equal(new ChessTally(1, 1, 0), state.Tally);
        using (var scope = api.Services.CreateScope())
        {
            var entry = await scope.ServiceProvider.GetRequiredService<AiluDb>().NurLedger.SingleAsync(e => e.SourceType == NurSource.Chess);
            Assert.Equal(ChessEndpoints.NurForGame, entry.Amount);
        }
    }

    [Fact]
    public async Task A_draw_is_offered_answered_and_withdrawn_by_a_move()
    {
        await using var api = await ApiFactory.StartAsync();
        var (a, b) = await api.PairAsync();
        await SetPlan(api, CouplePlan.Premium);
        var game = await StartAsWhite(a);

        var state = await Ok(await a.PostAsync($"/v1/couple/chess/games/{game.Id}/draw", null));
        Assert.Equal("me", state.Game!.DrawOffer);
        Assert.Equal("chess_draw_offered", await Code(await a.PostAsync($"/v1/couple/chess/games/{game.Id}/draw", null)));
        Assert.Equal("chess_no_draw_offer", await Code(await a.PostAsync($"/v1/couple/chess/games/{game.Id}/draw/accept", null)));

        state = await Ok(await b.PostAsync($"/v1/couple/chess/games/{game.Id}/draw/decline", null));
        Assert.Null(state.Game!.DrawOffer);

        (await a.PostAsync($"/v1/couple/chess/games/{game.Id}/draw", null)).EnsureSuccessStatusCode();
        (await Play(a, game.Id, "e2e4")).EnsureSuccessStatusCode(); // it's still white's move; moving withdraws the offer
        Assert.Null((await b.GetFromJsonAsync<ChessState>("/v1/couple/chess"))!.Game!.DrawOffer);

        (await b.PostAsync($"/v1/couple/chess/games/{game.Id}/draw", null)).EnsureSuccessStatusCode();
        state = await Ok(await a.PostAsync($"/v1/couple/chess/games/{game.Id}/draw/accept", null));
        Assert.Equal("draw_agreed", state.Game!.Status);
        Assert.Equal("draw", state.Game.Result);
        Assert.Equal(new ChessTally(0, 0, 1), state.Tally);
    }

    [Fact]
    public async Task A_game_left_when_premium_ends_can_still_be_resigned()
    {
        await using var api = await ApiFactory.StartAsync();
        var (a, b) = await api.PairAsync();
        await SetPlan(api, CouplePlan.Premium);
        var game = await StartAsWhite(a);
        await SetPlan(api, CouplePlan.Free);

        Assert.Equal("chess_plan", await Code(await Play(a, game.Id, "e2e4")));
        var state = await Ok(await b.PostAsync($"/v1/couple/chess/games/{game.Id}/resign", null));
        Assert.Equal("win", (await a.GetFromJsonAsync<ChessState>("/v1/couple/chess"))!.Game!.Result);
        Assert.Equal("loss", state.Game!.Result);
    }
}
