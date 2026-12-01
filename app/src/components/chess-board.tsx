import { Chess, type PieceSymbol, type Square } from 'chess.js';
import { useMemo, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import Animated, { FadeIn, ZoomIn } from 'react-native-reanimated';

import { tapFeedback } from '@/components/motion';
import { Colors, Radius, Spacing, Tones } from '@/constants/theme';
import { useStrings } from '@/i18n';

const FILES = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'];

// Warm cream and dusty rose, so the board belongs to the app's night sky rather than a club hall.
const LIGHT = '#F7E9DC';
const DARK = '#C58FAF';
const LAST = 'rgba(255, 224, 130, 0.62)';
const SELECTED = 'rgba(255, 127, 168, 0.75)';
const CHECK = 'rgba(255, 70, 70, 0.75)';

// The solid glyphs give each piece its body; white pieces get the outline glyph drawn over a white
// fill, so they read on both square colours. ︎ keeps iOS from turning the pawn into an emoji.
const SOLID: Record<PieceSymbol, string> = { k: '♚', q: '♛', r: '♜', b: '♝', n: '♞', p: '♟︎' };
const OUTLINE: Record<PieceSymbol, string> = { k: '♔', q: '♕', r: '♖', b: '♗', n: '♘', p: '♙' };

export function PieceGlyph({ type, color, size }: { type: PieceSymbol; color: 'w' | 'b'; size: number }) {
  const font = { fontSize: size, lineHeight: size * 1.15 };
  if (color === 'b')
    return (
      <Text style={[styles.glyph, font, styles.blackPiece]} allowFontScaling={false}>
        {SOLID[type]}
      </Text>
    );
  return (
    <View style={{ width: size * 1.1, height: size * 1.15 }}>
      <Text style={[styles.glyph, styles.layer, font, styles.whiteFill]} allowFontScaling={false}>
        {SOLID[type]}
      </Text>
      <Text style={[styles.glyph, styles.layer, font, styles.whiteLine]} allowFontScaling={false}>
        {OUTLINE[type]}
      </Text>
    </View>
  );
}

type Props = {
  fen: string;
  // Black at the bottom when this person plays black.
  flipped: boolean;
  // This person's move in a game that goes on: pieces of their colour can be picked up.
  canMove: boolean;
  lastMove: { from: string; to: string } | null;
  // Changes with every move, so the piece that just moved pops in.
  ply: number;
  size: number;
  onMove: (uci: string) => void;
};

// Tap a piece to see where it can go, then tap the square. A pawn reaching the last rank asks what it
// becomes. chess.js only helps the eye here: the server checks every move again.
export function ChessBoard({ fen, flipped, canMove, lastMove, ply, size, onMove }: Props) {
  const s = useStrings();
  const [selected, setSelected] = useState<Square | null>(null);
  const [promotion, setPromotion] = useState<{ from: Square; to: Square } | null>(null);
  const game = useMemo(() => new Chess(fen), [fen]);
  const board = game.board();
  const turn = game.turn();
  const square = Math.floor(size / 8);
  const boardSize = square * 8;

  // A different position (a move landed, from either side) drops whatever was picked up.
  const [shownFen, setShownFen] = useState(fen);
  if (shownFen !== fen) {
    setShownFen(fen);
    setSelected(null);
    setPromotion(null);
  }

  const targets = useMemo(() => {
    if (!selected) return new Map<string, boolean>();
    const map = new Map<string, boolean>();
    for (const m of game.moves({ square: selected, verbose: true })) map.set(m.to, !!m.captured);
    return map;
  }, [game, selected]);

  const checkSquare = useMemo(() => {
    if (!game.inCheck()) return null;
    for (const row of board) for (const p of row) if (p && p.type === 'k' && p.color === turn) return p.square;
    return null;
  }, [game, board, turn]);

  const press = (sq: Square) => {
    if (!canMove || promotion) return;
    const piece = game.get(sq);
    if (selected && targets.has(sq)) {
      const moves = game.moves({ square: selected, verbose: true }).filter((m) => m.to === sq);
      tapFeedback();
      if (moves.some((m) => m.promotion)) setPromotion({ from: selected, to: sq });
      else {
        onMove(`${selected}${sq}`);
        setSelected(null);
      }
      return;
    }
    if (piece && piece.color === turn) {
      tapFeedback();
      setSelected(sq === selected ? null : sq);
    } else setSelected(null);
  };

  const ranks = flipped ? [0, 1, 2, 3, 4, 5, 6, 7] : [7, 6, 5, 4, 3, 2, 1, 0];
  const files = flipped ? [7, 6, 5, 4, 3, 2, 1, 0] : [0, 1, 2, 3, 4, 5, 6, 7];

  return (
    <View style={[styles.frame, { width: boardSize + 8, height: boardSize + 8 }]}>
      <View style={{ width: boardSize, height: boardSize }}>
        {ranks.map((r, row) => (
          <View key={r} style={styles.row}>
            {files.map((f, col) => {
              const name = `${FILES[f]}${r + 1}` as Square;
              const piece = board[7 - r][f];
              const light = (r + f) % 2 === 1;
              const target = targets.get(name);
              const moved = lastMove?.to === name;
              return (
                <Pressable
                  key={name}
                  accessibilityRole="button"
                  accessibilityLabel={piece ? `${name} ${s.chessPieces[piece.type]}` : name}
                  onPress={() => press(name)}
                  style={[styles.square, { width: square, height: square, backgroundColor: light ? LIGHT : DARK }]}
                >
                  {(lastMove?.from === name || moved) && <View style={[StyleSheet.absoluteFill, { backgroundColor: LAST }]} />}
                  {selected === name && <View style={[StyleSheet.absoluteFill, { backgroundColor: SELECTED }]} />}
                  {checkSquare === name && <View style={[styles.check, { borderRadius: square / 2 }]} />}
                  {col === 0 && <Text style={[styles.coord, styles.rankCoord, { color: light ? DARK : LIGHT }]}>{r + 1}</Text>}
                  {row === 7 && <Text style={[styles.coord, styles.fileCoord, { color: light ? DARK : LIGHT }]}>{FILES[f]}</Text>}
                  {piece &&
                    (moved ? (
                      <Animated.View key={`${name}-${ply}`} entering={ZoomIn.springify().damping(12)}>
                        <PieceGlyph type={piece.type} color={piece.color} size={square * 0.74} />
                      </Animated.View>
                    ) : (
                      <PieceGlyph type={piece.type} color={piece.color} size={square * 0.74} />
                    ))}
                  {target !== undefined &&
                    (target ? (
                      <View pointerEvents="none" style={[styles.ring, { borderRadius: square / 2 }]} />
                    ) : (
                      <View
                        pointerEvents="none"
                        style={[styles.dot, { width: square * 0.3, height: square * 0.3, borderRadius: square * 0.15 }]}
                      />
                    ))}
                </Pressable>
              );
            })}
          </View>
        ))}
      </View>
      {promotion && (
        <Animated.View entering={FadeIn.duration(150)} style={styles.promoBackdrop}>
          <View style={styles.promoBox}>
            <Text style={styles.promoTitle}>{s.chessPromote}</Text>
            <View style={styles.promoRow}>
              {(['q', 'r', 'b', 'n'] as const).map((p) => (
                <Pressable
                  key={p}
                  accessibilityRole="button"
                  accessibilityLabel={s.chessPieces[p]}
                  onPress={() => {
                    tapFeedback();
                    onMove(`${promotion.from}${promotion.to}${p}`);
                    setPromotion(null);
                    setSelected(null);
                  }}
                  style={styles.promoOption}
                >
                  <PieceGlyph type={p} color={turn} size={36} />
                </Pressable>
              ))}
            </View>
            <Pressable accessibilityRole="button" onPress={() => setPromotion(null)} hitSlop={8}>
              <Text style={styles.promoCancel}>{s.cancel}</Text>
            </Pressable>
          </View>
        </Animated.View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  frame: {
    padding: 4,
    borderRadius: Radius.md,
    backgroundColor: 'rgba(255, 210, 122, 0.25)',
    borderWidth: 1,
    borderColor: Tones.gold.border,
    alignSelf: 'center',
    overflow: 'hidden',
  },
  row: { flexDirection: 'row' },
  square: { alignItems: 'center', justifyContent: 'center' },
  glyph: { textAlign: 'center', includeFontPadding: false },
  layer: { position: 'absolute', left: 0, right: 0, top: 0 },
  blackPiece: {
    color: '#26122C',
    textShadowColor: 'rgba(255, 255, 255, 0.35)',
    textShadowRadius: 1,
    textShadowOffset: { width: 0, height: 0 },
  },
  whiteFill: { color: '#FFFDF9' },
  whiteLine: { color: '#3A1C33' },
  coord: { position: 'absolute', fontSize: 9, fontWeight: '700' },
  rankCoord: { top: 2, left: 3 },
  fileCoord: { bottom: 1, right: 3 },
  dot: { position: 'absolute', backgroundColor: 'rgba(43, 14, 29, 0.35)' },
  ring: {
    position: 'absolute',
    left: 0,
    right: 0,
    top: 0,
    bottom: 0,
    margin: 2,
    borderWidth: 4,
    borderColor: 'rgba(43, 14, 29, 0.35)',
  },
  check: { position: 'absolute', left: 0, right: 0, top: 0, bottom: 0, backgroundColor: CHECK, margin: 3 },
  promoBackdrop: {
    position: 'absolute',
    left: 0,
    right: 0,
    top: 0,
    bottom: 0,
    backgroundColor: 'rgba(10, 5, 15, 0.6)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  promoBox: {
    backgroundColor: '#2C1636',
    borderRadius: Radius.lg,
    borderWidth: 1,
    borderColor: Colors.border,
    padding: Spacing.three,
    alignItems: 'center',
    gap: Spacing.two,
  },
  promoTitle: { color: Colors.text, fontSize: 15, fontWeight: '700' },
  promoRow: { flexDirection: 'row', gap: Spacing.two },
  promoOption: {
    width: 52,
    height: 52,
    borderRadius: Radius.sm,
    backgroundColor: LIGHT,
    alignItems: 'center',
    justifyContent: 'center',
  },
  promoCancel: { color: Colors.textSecondary, fontSize: 14, fontWeight: '600', marginTop: Spacing.one },
});
