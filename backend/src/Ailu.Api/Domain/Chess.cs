using System.Text;

namespace Ailu.Api.Domain;

// How a position ends a game on its own. Resigning and agreed draws are the players' doing, not the board's.
public enum ChessEnd { None, Checkmate, Stalemate, Insufficient, FiftyMoves, Repetition }

// A move in UCI form: from and to squares (0 = a1 … 63 = h8) and, for a pawn reaching the last rank,
// the piece it becomes (q, r, b or n).
public readonly record struct ChessMove(int From, int To, char Promotion = '\0')
{
    public string Uci => ChessPosition.SquareName(From) + ChessPosition.SquareName(To) + (Promotion == '\0' ? "" : Promotion.ToString());

    public override string ToString() => Uci;
}

// The rules of chess, so the server checks every move itself instead of trusting the app: legal moves,
// check, mate, stalemate, and the draws the board decides (dead position, 50 moves, threefold repetition).
// A plain 8×8 board is plenty for a game two people play a few moves a day. Tested against perft counts.
public sealed class ChessPosition
{
    public const string StartFen = "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1";

    // Upper case white, lower case black, '\0' empty.
    private readonly char[] board = new char[64];

    public bool WhiteToMove { get; private set; } = true;
    private bool castleWK, castleWQ, castleBK, castleBQ;
    // The square a pawn passed over with its double step on the last move, or -1.
    private int enPassant = -1;
    public int HalfMoves { get; private set; }
    public int FullMoves { get; private set; } = 1;

    private static readonly (int F, int R)[] KnightSteps = [(1, 2), (2, 1), (2, -1), (1, -2), (-1, -2), (-2, -1), (-2, 1), (-1, 2)];
    private static readonly (int F, int R)[] KingSteps = [(1, 0), (1, 1), (0, 1), (-1, 1), (-1, 0), (-1, -1), (0, -1), (1, -1)];
    private static readonly (int F, int R)[] RookDirs = [(1, 0), (-1, 0), (0, 1), (0, -1)];
    private static readonly (int F, int R)[] BishopDirs = [(1, 1), (1, -1), (-1, 1), (-1, -1)];
    private const string Promotions = "qrbn";
    private static readonly int[] Sides = [-1, 1];

    public static ChessPosition Start() => FromFen(StartFen);

    public char this[int square] => board[square];

    public static string SquareName(int sq) => $"{(char)('a' + (sq & 7))}{(char)('1' + (sq >> 3))}";

    public static int? ParseSquare(string s) =>
        s.Length == 2 && s[0] is >= 'a' and <= 'h' && s[1] is >= '1' and <= '8' ? (s[1] - '1') * 8 + (s[0] - 'a') : null;

    private static int? At(int file, int rank) => file is >= 0 and < 8 && rank is >= 0 and < 8 ? rank * 8 + file : null;

    private static bool IsWhite(char p) => p is >= 'A' and <= 'Z';

    private bool Own(char p) => p != '\0' && IsWhite(p) == WhiteToMove;

    private bool Enemy(char p) => p != '\0' && IsWhite(p) != WhiteToMove;

    public static ChessPosition FromFen(string fen)
    {
        var parts = fen.Trim().Split(' ', StringSplitOptions.RemoveEmptyEntries);
        if (parts.Length < 4) throw new FormatException("FEN needs at least four fields.");
        var p = new ChessPosition();
        var rows = parts[0].Split('/');
        if (rows.Length != 8) throw new FormatException("FEN needs eight ranks.");
        for (var i = 0; i < 8; i++)
        {
            var rank = 7 - i;
            var file = 0;
            foreach (var c in rows[i])
            {
                if (c is >= '1' and <= '8') file += c - '0';
                else if ("pnbrqkPNBRQK".Contains(c) && file < 8) p.board[rank * 8 + file++] = c;
                else throw new FormatException($"Bad FEN piece '{c}'.");
            }
            if (file != 8) throw new FormatException("FEN rank is not eight squares.");
        }
        p.WhiteToMove = parts[1] switch { "w" => true, "b" => false, _ => throw new FormatException("Bad side to move.") };
        p.castleWK = parts[2].Contains('K');
        p.castleWQ = parts[2].Contains('Q');
        p.castleBK = parts[2].Contains('k');
        p.castleBQ = parts[2].Contains('q');
        p.enPassant = parts[3] == "-" ? -1 : ParseSquare(parts[3]) ?? throw new FormatException("Bad en passant square.");
        p.HalfMoves = parts.Length > 4 ? int.Parse(parts[4]) : 0;
        p.FullMoves = parts.Length > 5 ? int.Parse(parts[5]) : 1;
        return p;
    }

    public string Fen() => $"{Placement()} {(WhiteToMove ? 'w' : 'b')} {Castling()} {(enPassant < 0 ? "-" : SquareName(enPassant))} {HalfMoves} {FullMoves}";

    // What makes two positions "the same" for threefold repetition: pieces, side to move, castling rights,
    // and the en passant square only when a pawn can actually take there.
    public string RepetitionKey()
    {
        var ep = enPassant >= 0 && LegalMoves().Any(m => m.To == enPassant && char.ToLowerInvariant(board[m.From]) == 'p')
            ? SquareName(enPassant) : "-";
        return $"{Placement()} {(WhiteToMove ? 'w' : 'b')} {Castling()} {ep}";
    }

    private string Placement()
    {
        var sb = new StringBuilder();
        for (var rank = 7; rank >= 0; rank--)
        {
            var empty = 0;
            for (var file = 0; file < 8; file++)
            {
                var c = board[rank * 8 + file];
                if (c == '\0') { empty++; continue; }
                if (empty > 0) { sb.Append(empty); empty = 0; }
                sb.Append(c);
            }
            if (empty > 0) sb.Append(empty);
            if (rank > 0) sb.Append('/');
        }
        return sb.ToString();
    }

    private string Castling()
    {
        var s = (castleWK ? "K" : "") + (castleWQ ? "Q" : "") + (castleBK ? "k" : "") + (castleBQ ? "q" : "");
        return s.Length == 0 ? "-" : s;
    }

    private ChessPosition Copy()
    {
        var p = new ChessPosition
        {
            WhiteToMove = WhiteToMove, castleWK = castleWK, castleWQ = castleWQ, castleBK = castleBK, castleBQ = castleBQ,
            enPassant = enPassant, HalfMoves = HalfMoves, FullMoves = FullMoves
        };
        Array.Copy(board, p.board, 64);
        return p;
    }

    // Whether a piece of the given side attacks the square.
    public bool Attacked(int sq, bool byWhite)
    {
        int f = sq & 7, r = sq >> 3;
        char pawn = byWhite ? 'P' : 'p', knight = byWhite ? 'N' : 'n', king = byWhite ? 'K' : 'k',
            bishop = byWhite ? 'B' : 'b', rook = byWhite ? 'R' : 'r', queen = byWhite ? 'Q' : 'q';
        // A white pawn attacks upwards, so it stands one rank below the square it hits.
        var pr = byWhite ? r - 1 : r + 1;
        if (At(f - 1, pr) is { } a && board[a] == pawn) return true;
        if (At(f + 1, pr) is { } b && board[b] == pawn) return true;
        foreach (var (df, dr) in KnightSteps)
            if (At(f + df, r + dr) is { } s && board[s] == knight) return true;
        foreach (var (df, dr) in KingSteps)
            if (At(f + df, r + dr) is { } s && board[s] == king) return true;
        if (Slides(f, r, RookDirs, rook, queen)) return true;
        return Slides(f, r, BishopDirs, bishop, queen);
    }

    private bool Slides(int f, int r, (int F, int R)[] dirs, char piece, char queen)
    {
        foreach (var (df, dr) in dirs)
        {
            for (int x = f + df, y = r + dr; At(x, y) is { } s; x += df, y += dr)
            {
                var c = board[s];
                if (c == '\0') continue;
                if (c == piece || c == queen) return true;
                break;
            }
        }
        return false;
    }

    private int KingSquare(bool white) => Array.IndexOf(board, white ? 'K' : 'k');

    public bool InCheck() => KingSquare(WhiteToMove) is var k && k >= 0 && Attacked(k, !WhiteToMove);

    public List<ChessMove> LegalMoves()
    {
        var legal = new List<ChessMove>();
        foreach (var m in PseudoMoves())
        {
            var next = Play(m);
            var king = next.KingSquare(WhiteToMove);
            if (king >= 0 && !next.Attacked(king, next.WhiteToMove)) legal.Add(m);
        }
        return legal;
    }

    private IEnumerable<ChessMove> PseudoMoves()
    {
        for (var sq = 0; sq < 64; sq++)
        {
            var piece = board[sq];
            if (!Own(piece)) continue;
            int f = sq & 7, r = sq >> 3;
            switch (char.ToLowerInvariant(piece))
            {
                case 'p':
                {
                    var dir = WhiteToMove ? 1 : -1;
                    var startRank = WhiteToMove ? 1 : 6;
                    var lastRank = WhiteToMove ? 7 : 0;
                    if (At(f, r + dir) is { } one && board[one] == '\0')
                    {
                        foreach (var m in PawnMoves(sq, one, lastRank)) yield return m;
                        if (r == startRank && At(f, r + 2 * dir) is { } two && board[two] == '\0') yield return new(sq, two);
                    }
                    foreach (var df in Sides)
                    {
                        if (At(f + df, r + dir) is not { } t) continue;
                        if (Enemy(board[t]) || t == enPassant)
                            foreach (var m in PawnMoves(sq, t, lastRank)) yield return m;
                    }
                    break;
                }
                case 'n':
                    foreach (var (df, dr) in KnightSteps)
                        if (At(f + df, r + dr) is { } t && !Own(board[t])) yield return new(sq, t);
                    break;
                case 'b':
                    foreach (var m in SlideMoves(sq, BishopDirs)) yield return m;
                    break;
                case 'r':
                    foreach (var m in SlideMoves(sq, RookDirs)) yield return m;
                    break;
                case 'q':
                    foreach (var m in SlideMoves(sq, RookDirs)) yield return m;
                    foreach (var m in SlideMoves(sq, BishopDirs)) yield return m;
                    break;
                case 'k':
                    foreach (var (df, dr) in KingSteps)
                        if (At(f + df, r + dr) is { } t && !Own(board[t])) yield return new(sq, t);
                    foreach (var m in CastleMoves(sq)) yield return m;
                    break;
            }
        }
    }

    private static IEnumerable<ChessMove> PawnMoves(int from, int to, int lastRank)
    {
        if (to >> 3 == lastRank)
            foreach (var p in Promotions) yield return new(from, to, p);
        else yield return new(from, to);
    }

    private IEnumerable<ChessMove> SlideMoves(int sq, (int F, int R)[] dirs)
    {
        int f = sq & 7, r = sq >> 3;
        foreach (var (df, dr) in dirs)
        {
            for (int x = f + df, y = r + dr; At(x, y) is { } t; x += df, y += dr)
            {
                if (Own(board[t])) break;
                yield return new(sq, t);
                if (board[t] != '\0') break;
            }
        }
    }

    // The king may not castle out of, through or into check, and the squares between it and the rook are empty.
    private IEnumerable<ChessMove> CastleMoves(int sq)
    {
        var home = WhiteToMove ? 4 : 60;
        if (sq != home) yield break;
        var rook = WhiteToMove ? 'R' : 'r';
        var enemy = !WhiteToMove;
        if ((WhiteToMove ? castleWK : castleBK) && board[home + 3] == rook && board[home + 1] == '\0' && board[home + 2] == '\0'
            && !Attacked(home, enemy) && !Attacked(home + 1, enemy) && !Attacked(home + 2, enemy))
            yield return new(home, home + 2);
        if ((WhiteToMove ? castleWQ : castleBQ) && board[home - 4] == rook && board[home - 1] == '\0' && board[home - 2] == '\0'
            && board[home - 3] == '\0' && !Attacked(home, enemy) && !Attacked(home - 1, enemy) && !Attacked(home - 2, enemy))
            yield return new(home, home - 2);
    }

    // The position after a move, which the caller has checked is legal (or at least pseudo-legal).
    public ChessPosition Play(ChessMove m)
    {
        var p = Copy();
        var piece = board[m.From];
        var captured = board[m.To];
        var kind = char.ToLowerInvariant(piece);
        p.board[m.From] = '\0';
        p.board[m.To] = m.Promotion == '\0' ? piece : WhiteToMove ? char.ToUpperInvariant(m.Promotion) : m.Promotion;

        if (kind == 'p' && m.To == enPassant && captured == '\0')
        {
            // The pawn taken en passant stands beside the one that took it, on the rank it came from.
            p.board[(m.From & ~7) | (m.To & 7)] = '\0';
            captured = 'p';
        }
        if (kind == 'k' && Math.Abs(m.To - m.From) == 2)
        {
            var (rookFrom, rookTo) = m.To > m.From ? (m.From + 3, m.From + 1) : (m.From - 4, m.From - 1);
            p.board[rookTo] = p.board[rookFrom];
            p.board[rookFrom] = '\0';
        }

        if (kind == 'k')
        {
            if (WhiteToMove) p.castleWK = p.castleWQ = false;
            else p.castleBK = p.castleBQ = false;
        }
        foreach (var s in new[] { m.From, m.To })
        {
            if (s == 0) p.castleWQ = false;
            if (s == 7) p.castleWK = false;
            if (s == 56) p.castleBQ = false;
            if (s == 63) p.castleBK = false;
        }

        p.enPassant = kind == 'p' && Math.Abs(m.To - m.From) == 16 ? (m.From + m.To) / 2 : -1;
        p.HalfMoves = kind == 'p' || captured != '\0' ? 0 : HalfMoves + 1;
        if (!WhiteToMove) p.FullMoves = FullMoves + 1;
        p.WhiteToMove = !WhiteToMove;
        return p;
    }

    // The legal move a UCI string names, if there is one. A pawn reaching the last rank must name its piece.
    public ChessMove? FindLegal(string uci)
    {
        uci = uci.Trim().ToLowerInvariant();
        if (uci.Length is not (4 or 5)) return null;
        if (ParseSquare(uci[..2]) is not { } from || ParseSquare(uci[2..4]) is not { } to) return null;
        var promo = uci.Length == 5 ? uci[4] : '\0';
        foreach (var m in LegalMoves())
            if (m.From == from && m.To == to && m.Promotion == promo) return m;
        return null;
    }

    // Neither side can ever mate: kings alone, a king and one minor piece against a king, or only bishops
    // that all run on squares of one colour.
    public bool InsufficientMaterial()
    {
        var pieces = new List<(char P, int Sq)>();
        for (var sq = 0; sq < 64; sq++)
        {
            var c = char.ToLowerInvariant(board[sq]);
            if (c is '\0' or 'k') continue;
            if (c is 'p' or 'r' or 'q') return false;
            pieces.Add((c, sq));
        }
        if (pieces.Count <= 1) return true;
        if (pieces.Any(x => x.P != 'b')) return false;
        var colour = ((pieces[0].Sq & 7) + (pieces[0].Sq >> 3)) % 2;
        return pieces.All(x => ((x.Sq & 7) + (x.Sq >> 3)) % 2 == colour);
    }

    public long Perft(int depth)
    {
        if (depth == 0) return 1;
        var moves = LegalMoves();
        if (depth == 1) return moves.Count;
        long n = 0;
        foreach (var m in moves) n += Play(m).Perft(depth - 1);
        return n;
    }
}

// A whole game replayed from its move list: the server keeps the moves and works out the position from
// them, so repetition can be judged and nothing but legal moves ever gets stored.
public sealed class ChessReplay
{
    public ChessPosition Position { get; private set; } = ChessPosition.Start();
    private readonly Dictionary<string, int> seen = new();

    public ChessReplay() => seen[Position.RepetitionKey()] = 1;

    public static ChessReplay Of(IEnumerable<string> moves)
    {
        var r = new ChessReplay();
        foreach (var uci in moves)
            if (!r.TryPlay(uci)) throw new InvalidOperationException($"Stored chess move {uci} is not legal.");
        return r;
    }

    public bool TryPlay(string uci)
    {
        if (Position.FindLegal(uci) is not { } m) return false;
        Position = Position.Play(m);
        var key = Position.RepetitionKey();
        seen[key] = seen.GetValueOrDefault(key) + 1;
        return true;
    }

    // How the board ends the game after the last move, if it does. Mate comes first: a mating move that
    // also makes the fiftieth quiet move still wins.
    public ChessEnd End()
    {
        if (Position.LegalMoves().Count == 0) return Position.InCheck() ? ChessEnd.Checkmate : ChessEnd.Stalemate;
        if (Position.InsufficientMaterial()) return ChessEnd.Insufficient;
        if (seen.GetValueOrDefault(Position.RepetitionKey()) >= 3) return ChessEnd.Repetition;
        if (Position.HalfMoves >= 100) return ChessEnd.FiftyMoves;
        return ChessEnd.None;
    }
}
