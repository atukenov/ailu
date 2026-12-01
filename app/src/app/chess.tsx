import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Chess, type PieceSymbol } from 'chess.js';
import { LinearGradient } from 'expo-linear-gradient';
import { router } from 'expo-router';
import { useEffect, useMemo, useRef, useState } from 'react';
import { RefreshControl, StyleSheet, Text, useWindowDimensions, View } from 'react-native';

import { api } from '@/api/client';
import type { ChessColorChoice, ChessGame, ChessState } from '@/api/types';
import { ChessBoard, PieceGlyph } from '@/components/chess-board';
import { Burst, Pop, Pulse } from '@/components/motion';
import { Button, Card, Centered, Chip, ErrorText, Screen, T, TopBar } from '@/components/ui';
import { Colors, MaxContentWidth, Radius, Spacing, Tones } from '@/constants/theme';
import { useStrings } from '@/i18n';
import { usePullRefresh } from '@/refresh';
import { useSession } from '@/session';
import { openPaywall } from '@/upsells';

const COLORS: ChessColorChoice[] = ['random', 'white', 'black'];
const START: Record<PieceSymbol, number> = { p: 8, n: 2, b: 2, r: 2, q: 1, k: 1 };
const VALUE: Record<PieceSymbol, number> = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 0 };
const ORDER: PieceSymbol[] = ['q', 'r', 'b', 'n', 'p'];

// Pieces of a colour no longer on the board, from the position alone.
function taken(fen: string, color: 'w' | 'b'): PieceSymbol[] {
  const counts: Record<string, number> = {};
  for (const ch of fen.split(' ')[0]) {
    if (!/[a-z]/i.test(ch)) continue;
    const isWhite = ch === ch.toUpperCase();
    if ((color === 'w') !== isWhite) continue;
    const t = ch.toLowerCase();
    counts[t] = (counts[t] ?? 0) + 1;
  }
  return ORDER.flatMap((t) => Array<PieceSymbol>(Math.max(0, START[t] - (counts[t] ?? 0))).fill(t));
}

// "1. e4 e5 2. Nf3 …" from the UCI moves the server keeps.
function notation(moves: string[]): string[] {
  const c = new Chess();
  const out: string[] = [];
  for (const uci of moves) {
    try {
      out.push(c.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] }).san);
    } catch {
      break;
    }
  }
  return out;
}

// Chess between the partners (Premium): a move whenever each has a minute, a push when it's your turn,
// and the couple's score over every game. No computer opponent.
export default function ChessScreen() {
  const s = useStrings();
  const queryClient = useQueryClient();
  const [refreshing, refresh] = usePullRefresh();
  const { width } = useWindowDimensions();
  const { user } = useSession();
  const couple = useQuery({ queryKey: ['couple'], queryFn: api.couple });
  const chess = useQuery({
    queryKey: ['chess'],
    queryFn: api.chess,
    // Quick while waiting on the partner's move, so a game played live feels live.
    refetchInterval: (q) => (q.state.data?.game?.turn === 'partner' ? 4_000 : 20_000),
  });
  const [color, setColor] = useState<ChessColorChoice>('random');
  const [confirmResign, setConfirmResign] = useState(false);

  useEffect(() => {
    if (!confirmResign) return;
    const t = setTimeout(() => setConfirmResign(false), 4000);
    return () => clearTimeout(t);
  }, [confirmResign]);

  const set = (state: ChessState) => queryClient.setQueryData(['chess'], state);

  const start = useMutation({
    mutationFn: () => api.chessStart(color),
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: ['chess'] }),
  });

  const move = useMutation({
    mutationFn: ({ game, uci }: { game: ChessGame; uci: string }) => api.chessMove(game.id, uci, game.moves.length),
    // The move shows at once; the server's answer replaces it, or a refetch puts the board back.
    onMutate: ({ game, uci }) => {
      const c = new Chess(game.fen);
      try {
        c.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] });
      } catch {
        return;
      }
      queryClient.setQueryData<ChessState>(['chess'], (old) =>
        old?.game
          ? {
              ...old,
              game: {
                ...old.game,
                fen: c.fen(),
                moves: [...old.game.moves, uci],
                turn: 'partner',
                drawOffer: null,
                inCheck: c.inCheck(),
              },
            }
          : old,
      );
    },
    onSuccess: set,
    onError: () => void queryClient.invalidateQueries({ queryKey: ['chess'] }),
  });

  const resign = useMutation({ mutationFn: (id: string) => api.chessResign(id), onSuccess: set });
  const offerDraw = useMutation({ mutationFn: (id: string) => api.chessOfferDraw(id), onSuccess: set });
  const answerDraw = useMutation({
    mutationFn: ({ id, accept }: { id: string; accept: boolean }) => api.chessAnswerDraw(id, accept),
    onSuccess: set,
  });

  const data = chess.data;
  const game = data?.game ?? null;
  const san = useMemo(() => notation(game?.moves ?? []), [game?.moves]);

  // A game that ends while the screen is open gets a little burst.
  const [burst, setBurst] = useState(0);
  const lastStatus = useRef<string | null>(null);
  useEffect(() => {
    const st = game ? `${game.id}:${game.status}` : null;
    if (lastStatus.current && st && lastStatus.current !== st && game?.status !== 'active' && game?.result !== 'loss')
      setBurst((n) => n + 1);
    lastStatus.current = st;
  }, [game]);

  if (chess.isPending) return <Centered />;

  const partner = couple.data?.partner;
  const partnerName = partner?.name ?? s.partnerFallback;
  const active = game?.status === 'active';
  const boardSize = Math.min(width, MaxContentWidth) - Spacing.three * 2 - 8;
  const last = game && game.moves.length > 0 ? game.moves[game.moves.length - 1] : null;
  const myColor = game?.myColor === 'black' ? 'b' : 'w';
  const theirColor = myColor === 'w' ? 'b' : 'w';
  const busy = move.isPending || resign.isPending || offerDraw.isPending || answerDraw.isPending;
  const error = move.error ?? resign.error ?? offerDraw.error ?? answerDraw.error ?? start.error ?? chess.error;

  return (
    <Screen
      refreshControl={
        <RefreshControl refreshing={refreshing} onRefresh={() => refresh(chess.refetch())} tintColor={Colors.accent} />
      }
    >
      <TopBar title={s.chess} onBack={() => router.back()} />

      {data && <Score state={data} partnerName={partnerName} />}

      {data && !data.canPlay && !active && (
        <Card tone="gold">
          <Text style={styles.bigGlyph}>♞</Text>
          <T variant="heading">{s.paywallChessTitle}</T>
          <T variant="secondary">{data.noPartner ? s.chessNoPartner : s.paywallChessBody}</T>
          {!data.noPartner && <Button title={s.chessUnlock} onPress={() => openPaywall('chess')} />}
        </Card>
      )}

      {game && (
        <View style={styles.boardBlock}>
          <PlayerRow
            name={partnerName}
            emoji={partner?.avatarEmoji}
            color={theirColor}
            captured={taken(game.fen, myColor)}
            lead={material(game.fen, theirColor)}
            moving={game.turn === 'partner'}
          />
          <View>
            <ChessBoard
              fen={game.fen}
              flipped={game.myColor === 'black'}
              canMove={active && game.turn === 'me' && !busy}
              lastMove={last ? { from: last.slice(0, 2), to: last.slice(2, 4) } : null}
              ply={game.moves.length}
              size={boardSize}
              onMove={(uci) => move.mutate({ game, uci })}
            />
            {burst > 0 && (
              <View pointerEvents="none" style={styles.burst}>
                <Burst key={burst} size={260} />
              </View>
            )}
          </View>
          <PlayerRow
            name={s.chessYou}
            initial={user?.name}
            emoji={user?.avatarEmoji}
            color={myColor}
            captured={taken(game.fen, theirColor)}
            lead={material(game.fen, myColor)}
            moving={game.turn === 'me'}
          />
        </View>
      )}

      <ErrorText error={error} />

      {game && active && (
        <Card tone={game.turn === 'me' ? 'pink' : 'lavender'}>
          {game.drawOffer === 'partner' ? (
            <>
              <T variant="heading">{s.chessDrawFromPartner(partnerName)}</T>
              <View style={styles.actions}>
                <View style={styles.flex}>
                  <Button
                    title={s.chessAccept}
                    loading={answerDraw.isPending}
                    onPress={() => answerDraw.mutate({ id: game.id, accept: true })}
                  />
                </View>
                <View style={styles.flex}>
                  <Button
                    title={s.chessDecline}
                    variant="ghost"
                    onPress={() => answerDraw.mutate({ id: game.id, accept: false })}
                  />
                </View>
              </View>
            </>
          ) : (
            <>
              <View style={styles.turnRow}>
                {game.turn === 'me' ? (
                  <Pulse from={0.9} to={1.15} duration={900}>
                    <Text style={styles.turnGlyph}>♟</Text>
                  </Pulse>
                ) : (
                  <Text style={styles.turnGlyph}>⏳</Text>
                )}
                <View style={styles.flex}>
                  <T variant="heading">
                    {game.turn === 'me'
                      ? game.inCheck
                        ? s.chessCheckYourTurn
                        : s.chessYourTurn
                      : s.chessPartnerTurn(partnerName)}
                  </T>
                  <T variant="small">
                    {game.turn === 'me' ? (game.moves.length === 0 ? s.chessFirstMove : s.chessTapHint) : s.chessWaitingHint}
                  </T>
                </View>
              </View>
              {game.drawOffer === 'me' && <T variant="small">{s.chessDrawOffered}</T>}
            </>
          )}
          <View style={styles.actions}>
            {game.drawOffer === null && (
              <View style={styles.flex}>
                <Button
                  title={s.chessOfferDraw}
                  variant="ghost"
                  disabled={busy || !data?.canPlay}
                  onPress={() => offerDraw.mutate(game.id)}
                />
              </View>
            )}
            <View style={styles.flex}>
              <Button
                title={confirmResign ? s.chessResignConfirm : s.chessResign}
                variant="ghost"
                tone="coral"
                disabled={busy}
                onPress={() => {
                  if (!confirmResign) setConfirmResign(true);
                  else {
                    setConfirmResign(false);
                    resign.mutate(game.id);
                  }
                }}
              />
            </View>
          </View>
        </Card>
      )}

      {game && !active && (
        <Card tone={game.result === 'win' ? 'gold' : game.result === 'draw' ? 'sky' : 'lavender'}>
          <Pop>
            <Text style={styles.resultGlyph}>{game.result === 'win' ? '🏆' : game.result === 'draw' ? '🤝' : '♟'}</Text>
          </Pop>
          <T variant="heading" style={styles.center}>
            {game.result === 'win'
              ? s.chessWin
              : game.result === 'draw'
                ? s.chessDraw
                : s.chessPartnerWon(partnerName, partner?.gender)}
          </T>
          <T variant="secondary" style={styles.center}>
            {s.chessEnd(game.status, game.result === 'win', partnerName)}
          </T>
        </Card>
      )}

      {data?.canPlay && !active && (
        <Card>
          {!game && (
            <>
              <Text style={styles.bigGlyph}>♞</Text>
              <T variant="heading">{s.chessIntroTitle}</T>
              <T variant="secondary">{s.chessIntroBody}</T>
            </>
          )}
          <T variant="label">{s.chessMyColor}</T>
          <View style={styles.chips}>
            {COLORS.map((c) => (
              <Chip key={c} label={s.chessColors[c]} selected={color === c} onPress={() => setColor(c)} />
            ))}
          </View>
          <Button title={game ? s.chessRematch : s.chessStart} loading={start.isPending} onPress={() => start.mutate()} />
          <T variant="small">{s.chessNurHint(data.nurForGame)}</T>
        </Card>
      )}

      {game && san.length > 0 && (
        <Card>
          <T variant="label">{s.chessMoves}</T>
          <View style={styles.moves}>
            {san.map((m, i) =>
              i % 2 === 0 ? (
                <Text key={i} style={styles.move}>
                  <Text style={styles.moveNo}>{i / 2 + 1}. </Text>
                  {m}
                  {san[i + 1] ? ` ${san[i + 1]}` : ''}
                </Text>
              ) : null,
            )}
          </View>
        </Card>
      )}
    </Screen>
  );
}

// Material ahead, in pawns, for the side given (only shown when positive).
function material(fen: string, color: 'w' | 'b') {
  const sum = (c: 'w' | 'b') => taken(fen, c).reduce((n, p) => n + VALUE[p], 0);
  const other = color === 'w' ? 'b' : 'w';
  return sum(other) - sum(color);
}

function Score({ state, partnerName }: { state: ChessState; partnerName: string }) {
  const s = useStrings();
  const { mine, partner, draws } = state.tally;
  if (mine + partner + draws === 0) return null;
  return (
    <LinearGradient colors={Tones.gold.wash} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={styles.score}>
      <View style={styles.scoreSide}>
        <Text style={styles.scoreNumber}>{mine}</Text>
        <Text style={styles.scoreName}>{s.chessYou}</Text>
      </View>
      <View style={styles.scoreMid}>
        <Text style={styles.scoreLabel}>{s.chessScore}</Text>
        {draws > 0 && <Text style={styles.scoreDraws}>{s.chessDraws(draws)}</Text>}
      </View>
      <View style={styles.scoreSide}>
        <Text style={styles.scoreNumber}>{partner}</Text>
        <Text style={styles.scoreName} numberOfLines={1}>
          {partnerName}
        </Text>
      </View>
    </LinearGradient>
  );
}

function PlayerRow({
  name,
  initial,
  emoji,
  color,
  captured,
  lead,
  moving,
}: {
  name: string;
  // The name the face shows the first letter of, when it differs from the label ("Ты").
  initial?: string | null;
  emoji?: string | null;
  color: 'w' | 'b';
  captured: PieceSymbol[];
  lead: number;
  moving: boolean;
}) {
  return (
    <View style={styles.player}>
      <View style={[styles.face, moving && styles.faceMoving, { backgroundColor: color === 'w' ? '#FFFDF9' : '#26122C' }]}>
        <Text style={[styles.faceText, { color: color === 'w' ? '#3A1C33' : '#FFFDF9' }]}>
          {emoji || (initial || name).trim().charAt(0).toUpperCase()}
        </Text>
      </View>
      <Text style={styles.playerName} numberOfLines={1}>
        {name}
      </Text>
      <View style={styles.captured}>
        {captured.map((p, i) => (
          <PieceGlyph key={i} type={p} color={color === 'w' ? 'b' : 'w'} size={15} />
        ))}
        {lead > 0 && <Text style={styles.lead}>+{lead}</Text>}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  center: { textAlign: 'center' },
  bigGlyph: { fontSize: 44, lineHeight: 52, color: Colors.gold },
  boardBlock: { gap: Spacing.two },
  burst: { position: 'absolute', left: 0, right: 0, top: 0, bottom: 0, alignItems: 'center', justifyContent: 'center' },
  player: { flexDirection: 'row', alignItems: 'center', gap: Spacing.two, minHeight: 34 },
  face: {
    width: 30,
    height: 30,
    borderRadius: 15,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 2,
    borderColor: 'transparent',
  },
  faceMoving: { borderColor: Colors.accent },
  faceText: { fontSize: 14, fontWeight: '800' },
  playerName: { color: Colors.text, fontSize: 15, fontWeight: '700', maxWidth: 140 },
  captured: { flex: 1, flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'flex-end' },
  lead: { color: Colors.textSecondary, fontSize: 13, fontWeight: '700', marginLeft: Spacing.one },
  turnRow: { flexDirection: 'row', alignItems: 'center', gap: Spacing.three },
  turnGlyph: { fontSize: 32, lineHeight: 40, color: Colors.text },
  actions: { flexDirection: 'row', gap: Spacing.two },
  chips: { flexDirection: 'row', gap: Spacing.two, flexWrap: 'wrap' },
  resultGlyph: { fontSize: 52, lineHeight: 62, textAlign: 'center' },
  moves: { flexDirection: 'row', flexWrap: 'wrap', columnGap: Spacing.three, rowGap: Spacing.one },
  move: { color: Colors.text, fontSize: 14, fontWeight: '600' },
  moveNo: { color: Colors.textMuted, fontWeight: '500' },
  score: {
    flexDirection: 'row',
    alignItems: 'center',
    borderRadius: Radius.lg,
    borderWidth: 1,
    borderColor: Tones.gold.border,
    paddingVertical: Spacing.two,
    paddingHorizontal: Spacing.three,
  },
  scoreSide: { flex: 1, alignItems: 'center' },
  scoreMid: { alignItems: 'center' },
  scoreNumber: { color: Colors.gold, fontSize: 28, fontWeight: '800', lineHeight: 34 },
  scoreName: { color: Colors.textSecondary, fontSize: 13, fontWeight: '600' },
  scoreLabel: { color: Colors.text, fontSize: 13, fontWeight: '700', textTransform: 'uppercase', letterSpacing: 1 },
  scoreDraws: { color: Colors.textMuted, fontSize: 12 },
});
