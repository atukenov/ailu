using Ailu.Api.Data;
using Ailu.Api.Domain;
using Ailu.Api.Infrastructure;
using Ailu.Api.Services;
using Microsoft.EntityFrameworkCore;
using Npgsql;

namespace Ailu.Api.Features.Chess;

// Seen from the caller. MyColor is white or black; Turn is me, partner or null once the game is over.
// Status is active, checkmate, stalemate, insufficient, fifty_moves, repetition, resigned or draw_agreed;
// Result is win, loss or draw once it's over. DrawOffer is me or partner while an offer waits for an answer.
// Moves are UCI ("e2e4", "e7e8q"), the app turns them into notation and the last-move highlight.
public sealed record ChessGameDto(Guid Id, string MyColor, string Fen, IReadOnlyList<string> Moves, string? Turn, bool InCheck,
    string Status, string? Result, string? DrawOffer, bool StartedByMe, DateTimeOffset CreatedAt, DateTimeOffset UpdatedAt,
    DateTimeOffset? FinishedAt);

// The couple's score over every finished game, from the caller's side.
public sealed record ChessTally(int Mine, int Partner, int Draws);

// Game is the game going on, or else the last one that finished (so its result can be shown), or null.
// CanPlay: the couple is on Premium and the partner is there.
public sealed record ChessState(ChessGameDto? Game, ChessTally Tally, string Plan, bool CanPlay, bool NoPartner, int NurForGame);

// Color is white, black or random (the default).
public sealed record StartChess(string? Color);

// Ply is how many moves the game had when the app showed the board, so a move made on a stale board
// (the partner moved meanwhile from another device) is refused instead of landing in the wrong position.
public sealed record ChessMoveRequest(string? Move, int? Ply);

// Chess between the partners, a move whenever each has a minute (Premium, Lev 2026-12-01). The server
// knows the rules (Domain/Chess.cs) and checks every move; the app uses chess.js only to show which
// moves are possible. No computer opponent: it's a game for the two of them.
public static class ChessEndpoints
{
    // нұр for a finished game, once a day for the couple, if the game lasted long enough to be a game.
    public const int NurForGame = 15;
    public const int MinPliesForNur = 10;
    // A reply within this time means the partner is likely still looking at the board: no push for it.
    public static readonly TimeSpan LivePlay = TimeSpan.FromMinutes(2);

    public static void Map(IEndpointRouteBuilder app)
    {
        var g = app.MapGroup("/v1/couple/chess").WithTags("Chess").RequireAuthorization();
        g.MapGet("/", Get);
        g.MapPost("/games", Start);
        g.MapPost("/games/{id:guid}/moves", Move);
        g.MapPost("/games/{id:guid}/resign", Resign);
        g.MapPost("/games/{id:guid}/draw", OfferDraw);
        g.MapPost("/games/{id:guid}/draw/accept", AcceptDraw);
        g.MapPost("/games/{id:guid}/draw/decline", DeclineDraw);
    }

    public static string StatusName(ChessStatus s) => s switch
    {
        ChessStatus.FiftyMoves => "fifty_moves",
        ChessStatus.DrawAgreed => "draw_agreed",
        _ => s.ToString().ToLowerInvariant()
    };

    private static bool WhiteToMove(ChessGame g) => g.Moves.Count % 2 == 0;

    private static Guid ToMove(ChessGame g) => WhiteToMove(g) ? g.WhiteId : g.BlackId;

    private static Guid Opponent(ChessGame g, Guid user) => user == g.WhiteId ? g.BlackId : g.WhiteId;

    public static ChessGameDto ToDto(ChessGame g, Guid me)
    {
        var active = g.Status == ChessStatus.Active;
        string? result = active ? null : g.WinnerId is null ? "draw" : g.WinnerId == me ? "win" : "loss";
        var inCheck = active || g.Status == ChessStatus.Checkmate ? ChessPosition.FromFen(g.Fen).InCheck() : false;
        return new(g.Id, g.WhiteId == me ? "white" : "black", g.Fen, g.Moves, active ? ToMove(g) == me ? "me" : "partner" : null,
            inCheck, StatusName(g.Status), result, g.DrawOfferById is null ? null : g.DrawOfferById == me ? "me" : "partner",
            g.StartedById == me, g.CreatedAt, g.UpdatedAt, g.FinishedAt);
    }

    private static async Task<IResult> Get(HttpContext http, AiluDb db, CancellationToken ct)
    {
        var scope = await CurrentUser.CoupleAsync(http.User, db, ct);
        return scope is null ? Errors.NoCouple() : Results.Ok(await StateAsync(scope, db, ct));
    }

    private static async Task<ChessState> StateAsync(CoupleScope scope, AiluDb db, CancellationToken ct)
    {
        var games = db.ChessGames.AsNoTracking().Where(g => g.CoupleId == scope.Couple.Id);
        var game = await games.Where(g => g.Status == ChessStatus.Active).SingleOrDefaultAsync(ct)
                   ?? await games.OrderByDescending(g => g.FinishedAt).ThenByDescending(g => g.CreatedAt).FirstOrDefaultAsync(ct);
        var winners = await games.Where(g => g.Status != ChessStatus.Active).Select(g => g.WinnerId).ToListAsync(ct);
        var tally = new ChessTally(winners.Count(w => w == scope.UserId), winners.Count(w => w is not null && w != scope.UserId),
            winners.Count(w => w is null));
        var noPartner = scope.Partner?.User is not { DeletedAt: null };
        return new ChessState(game is null ? null : ToDto(game, scope.UserId), tally, scope.Couple.Plan.ToString().ToLowerInvariant(),
            Allowed(scope) && !noPartner, noPartner, NurForGame);
    }

    private static bool Allowed(CoupleScope scope) => Plans.Chess(scope.Couple.Plan);

    private static IResult PlanRequired() => Errors.Forbidden("chess_plan", "Шахматы вдвоём открыты в Premium.");

    private static async Task<IResult> Start(StartChess body, HttpContext http, AiluDb db, PushOutbox outbox, TimeProvider clock,
        CancellationToken ct)
    {
        var scope = await CurrentUser.CoupleAsync(http.User, db, ct);
        if (scope is null) return Errors.NoCouple();
        if (!Allowed(scope)) return PlanRequired();
        if (scope.Partner?.User is not { DeletedAt: null } partner) return Errors.Conflict("no_partner", "Партнёр ещё не присоединился.");
        bool? white = body.Color switch { "white" => true, "black" => false, null or "random" => Random.Shared.Next(2) == 0, _ => null };
        if (white is null) return Errors.Validation("color", "Цвет: white, black или random.");

        var now = clock.GetUtcNow();
        var game = new ChessGame
        {
            Id = Guid.NewGuid(), CoupleId = scope.Couple.Id, StartedById = scope.UserId,
            WhiteId = white.Value ? scope.UserId : partner.Id, BlackId = white.Value ? partner.Id : scope.UserId,
            Fen = ChessPosition.StartFen, Status = ChessStatus.Active, CreatedAt = now, UpdatedAt = now
        };
        db.ChessGames.Add(game);
        try
        {
            await db.SaveChangesAsync(ct);
        }
        catch (DbUpdateException e) when (e.InnerException is PostgresException { SqlState: PostgresErrorCodes.UniqueViolation })
        {
            return Errors.Conflict("chess_active", "Партия уже идёт: доиграйте её или сдайтесь.");
        }

        var (title, text) = Push(PushWhat.Invite, scope.Me.User!, partner, game);
        // An invitation once a day is enough; a second game the same day shows up in the app.
        await outbox.SendOnceAsync(partner.Id, scope.Couple.Id, CoupleCalendar.DayOf(scope.Couple, now), PushKind.ChessInvite, title, text, ct);
        return Results.Created($"/v1/couple/chess/games/{game.Id}", ToDto(game, scope.UserId));
    }

    // Loads the couple's game and locks its row for the rest of the transaction, so two moves (or a move and
    // a resignation) sent at once are applied one after the other.
    private static async Task<ChessGame?> LockAsync(AiluDb db, Guid id, Guid coupleId, CancellationToken ct) =>
        await db.ChessGames.FromSqlInterpolated($"SELECT * FROM \"ChessGames\" WHERE \"Id\" = {id} AND \"CoupleId\" = {coupleId} FOR UPDATE")
            .SingleOrDefaultAsync(ct);

    private static IResult GameNotFound() => Errors.NotFound("chess_not_found", "Партия не найдена.");

    private static IResult Over() => Errors.Conflict("chess_over", "Партия уже закончилась.");

    private static async Task<IResult> Move(Guid id, ChessMoveRequest body, HttpContext http, AiluDb db, PushOutbox outbox,
        NurLedgerService nur, TimeProvider clock, CancellationToken ct)
    {
        var scope = await CurrentUser.CoupleAsync(http.User, db, ct);
        if (scope is null) return Errors.NoCouple();
        if (!Allowed(scope)) return PlanRequired();
        if (string.IsNullOrWhiteSpace(body.Move)) return Errors.Validation("move", "Укажите ход.");

        await using var tx = await db.Database.BeginTransactionAsync(ct);
        var game = await LockAsync(db, id, scope.Couple.Id, ct);
        if (game is null) return GameNotFound();
        if (game.Status != ChessStatus.Active) return Over();
        if (ToMove(game) != scope.UserId) return Errors.Conflict("chess_not_your_turn", "Сейчас ход партнёра.");
        if (body.Ply is { } ply && ply != game.Moves.Count)
            return Errors.Conflict("chess_stale", "Доска устарела: партнёр уже сходил.");

        var replay = ChessReplay.Of(game.Moves);
        var uci = body.Move.Trim().ToLowerInvariant();
        if (!replay.TryPlay(uci)) return Errors.Validation("move", "Так ходить нельзя.");

        var now = clock.GetUtcNow();
        var previous = game.UpdatedAt;
        game.Moves = [.. game.Moves, uci];
        game.Fen = replay.Position.Fen();
        game.DrawOfferById = null; // a move answers any draw offer with "no"
        game.UpdatedAt = now;
        var end = replay.End();
        if (end != ChessEnd.None)
        {
            game.Status = end switch
            {
                ChessEnd.Checkmate => ChessStatus.Checkmate,
                ChessEnd.Stalemate => ChessStatus.Stalemate,
                ChessEnd.Insufficient => ChessStatus.Insufficient,
                ChessEnd.FiftyMoves => ChessStatus.FiftyMoves,
                _ => ChessStatus.Repetition
            };
            if (end == ChessEnd.Checkmate) game.WinnerId = scope.UserId;
            await FinishAsync(game, scope, nur, clock, ct);
        }
        await db.SaveChangesAsync(ct);
        await tx.CommitAsync(ct);

        if (scope.Partner?.User is { DeletedAt: null } partner)
        {
            // The result always reaches the partner; a move only when they've likely put the phone down.
            var what = end == ChessEnd.None ? PushWhat.YourMove : PushWhat.Finished;
            if (what == PushWhat.Finished || now - previous >= LivePlay)
            {
                var (title, text) = Push(what, scope.Me.User!, partner, game);
                await outbox.SendNowAsync(partner.Id, "Chess", title, text, ct);
            }
        }
        return Results.Ok(await StateAsync(scope, db, ct));
    }

    private static async Task FinishAsync(ChessGame game, CoupleScope scope, NurLedgerService nur, TimeProvider clock, CancellationToken ct)
    {
        var now = clock.GetUtcNow();
        game.FinishedAt = now;
        game.UpdatedAt = now;
        game.DrawOfferById = null;
        if (game.Moves.Count >= MinPliesForNur)
            await nur.AwardAsync(scope.Couple, NurSource.Chess, "game", NurForGame, CoupleCalendar.DayOf(scope.Couple, now), ct);
    }

    // Resigning works on any plan, so a couple whose Premium ended can still close the game they had going.
    private static async Task<IResult> Resign(Guid id, HttpContext http, AiluDb db, PushOutbox outbox, NurLedgerService nur,
        TimeProvider clock, CancellationToken ct)
    {
        var scope = await CurrentUser.CoupleAsync(http.User, db, ct);
        if (scope is null) return Errors.NoCouple();
        await using var tx = await db.Database.BeginTransactionAsync(ct);
        var game = await LockAsync(db, id, scope.Couple.Id, ct);
        if (game is null) return GameNotFound();
        if (game.Status != ChessStatus.Active) return Over();
        game.Status = ChessStatus.Resigned;
        game.WinnerId = Opponent(game, scope.UserId);
        await FinishAsync(game, scope, nur, clock, ct);
        await db.SaveChangesAsync(ct);
        await tx.CommitAsync(ct);
        await PushPartnerAsync(PushWhat.Finished, scope, game, outbox, ct);
        return Results.Ok(await StateAsync(scope, db, ct));
    }

    // Offering a draw when the partner has already offered one accepts theirs.
    private static async Task<IResult> OfferDraw(Guid id, HttpContext http, AiluDb db, PushOutbox outbox, NurLedgerService nur,
        TimeProvider clock, CancellationToken ct)
    {
        var scope = await CurrentUser.CoupleAsync(http.User, db, ct);
        if (scope is null) return Errors.NoCouple();
        if (!Allowed(scope)) return PlanRequired();
        await using var tx = await db.Database.BeginTransactionAsync(ct);
        var game = await LockAsync(db, id, scope.Couple.Id, ct);
        if (game is null) return GameNotFound();
        if (game.Status != ChessStatus.Active) return Over();
        if (game.DrawOfferById == scope.UserId) return Errors.Conflict("chess_draw_offered", "Вы уже предложили ничью.");

        var what = PushWhat.DrawOffer;
        if (game.DrawOfferById is not null)
        {
            game.Status = ChessStatus.DrawAgreed;
            await FinishAsync(game, scope, nur, clock, ct);
            what = PushWhat.Finished;
        }
        else
        {
            game.DrawOfferById = scope.UserId;
            game.UpdatedAt = clock.GetUtcNow();
        }
        await db.SaveChangesAsync(ct);
        await tx.CommitAsync(ct);
        await PushPartnerAsync(what, scope, game, outbox, ct);
        return Results.Ok(await StateAsync(scope, db, ct));
    }

    private static async Task<IResult> AcceptDraw(Guid id, HttpContext http, AiluDb db, PushOutbox outbox, NurLedgerService nur,
        TimeProvider clock, CancellationToken ct) => await AnswerDraw(id, true, http, db, outbox, nur, clock, ct);

    private static async Task<IResult> DeclineDraw(Guid id, HttpContext http, AiluDb db, PushOutbox outbox, NurLedgerService nur,
        TimeProvider clock, CancellationToken ct) => await AnswerDraw(id, false, http, db, outbox, nur, clock, ct);

    // Answering works on any plan, like resigning, so an offer never gets stuck.
    private static async Task<IResult> AnswerDraw(Guid id, bool accept, HttpContext http, AiluDb db, PushOutbox outbox,
        NurLedgerService nur, TimeProvider clock, CancellationToken ct)
    {
        var scope = await CurrentUser.CoupleAsync(http.User, db, ct);
        if (scope is null) return Errors.NoCouple();
        await using var tx = await db.Database.BeginTransactionAsync(ct);
        var game = await LockAsync(db, id, scope.Couple.Id, ct);
        if (game is null) return GameNotFound();
        if (game.Status != ChessStatus.Active) return Over();
        if (game.DrawOfferById is null || game.DrawOfferById == scope.UserId)
            return Errors.Conflict("chess_no_draw_offer", "Партнёр не предлагал ничью.");

        if (accept)
        {
            game.Status = ChessStatus.DrawAgreed;
            await FinishAsync(game, scope, nur, clock, ct);
        }
        else
        {
            game.DrawOfferById = null;
            game.UpdatedAt = clock.GetUtcNow();
        }
        await db.SaveChangesAsync(ct);
        await tx.CommitAsync(ct);
        if (accept) await PushPartnerAsync(PushWhat.Finished, scope, game, outbox, ct);
        return Results.Ok(await StateAsync(scope, db, ct));
    }

    private static async Task PushPartnerAsync(PushWhat what, CoupleScope scope, ChessGame game, PushOutbox outbox, CancellationToken ct)
    {
        if (scope.Partner?.User is not { DeletedAt: null } partner) return;
        var (title, text) = Push(what, scope.Me.User!, partner, game);
        await outbox.SendNowAsync(partner.Id, "Chess", title, text, ct);
    }

    public enum PushWhat { Invite, YourMove, DrawOffer, Finished }

    // The push in the partner's language, about the move the sender just made.
    public static (string Title, string Body) Push(PushWhat what, User from, User to, ChessGame game)
    {
        var kk = to.Locale == Locales.Kazakh;
        var name = from.Name ?? (kk ? "Серіктесіңіз" : "Партнёр");
        if (what == PushWhat.Finished)
        {
            var draw = game.WinnerId is null;
            var won = game.WinnerId == to.Id;
            if (kk)
                return game.Status switch
                {
                    ChessStatus.Checkmate => ($"Мат! ♚", won ? "Сіз жеңдіңіз! Құттықтаймыз 🏆" : $"{name} жеңді. Реванш па?"),
                    ChessStatus.Resigned => ($"{name} берілді ♟", "Сіз жеңдіңіз! Құттықтаймыз 🏆"),
                    _ => ("Тең ойын 🤝", draw ? "Партия тең аяқталды. Тағы бір партия ойнайсыз ба?" : "Партия аяқталды.")
                };
            return game.Status switch
            {
                ChessStatus.Checkmate => ("Мат! ♚", won ? $"Ты {Past(to, "победил")}! Поздравляем 🏆" : $"{name} {Past(from, "победил")}. Реванш?"),
                ChessStatus.Resigned => ($"{name} сдаётся ♟", "Победа за тобой! Поздравляем 🏆"),
                _ => ("Ничья 🤝", "Партия закончилась вничью. Сыграем ещё?")
            };
        }
        if (kk)
            return what switch
            {
                PushWhat.Invite => ($"{name} шахмат ойнауға шақырады ♟", "Партия басталды. Ailu-ды ашып, тақтаға қараңыз."),
                PushWhat.DrawOffer => ($"{name} тең ойын ұсынады 🤝", "Келісесіз бе, әлде ойынды жалғастырасыз ба?"),
                _ => ($"Сіздің жүрісіңіз ♟", $"{name} жүрді. Енді кезек сізде.")
            };
        return what switch
        {
            PushWhat.Invite => ($"{name} зовёт сыграть в шахматы ♟", "Партия началась. Загляни в Ailu, доска ждёт."),
            PushWhat.DrawOffer => ($"{name} предлагает ничью 🤝", "Согласиться или играть дальше?"),
            _ => ("Твой ход ♟", $"{name} {Past(from, "сделал")} ход. Теперь очередь за тобой.")
        };
    }

    // "победил" / "победила" / "победил(а)" by the person's gender.
    private static string Past(User u, string verb) => u.Gender switch
    {
        Gender.Male => verb,
        Gender.Female => verb + "а",
        _ => verb + "(а)"
    };
}
