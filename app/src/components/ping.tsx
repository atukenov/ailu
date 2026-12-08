import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import * as Haptics from 'expo-haptics';
import { LinearGradient } from 'expo-linear-gradient';
import { usePathname } from 'expo-router';
import { useEffect, useMemo, useState } from 'react';
import { Platform, Pressable, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import Animated, {
  Easing,
  FadeIn,
  FadeOut,
  useAnimatedStyle,
  useSharedValue,
  withDelay,
  withRepeat,
  withSequence,
  withTiming,
  ZoomIn,
} from 'react-native-reanimated';

import { api } from '@/api/client';
import type { Gender, Ping, PingKind, PingState } from '@/api/types';
import { Burst, Pulse, Tap, tapFeedback, useCalm } from '@/components/motion';
import { Button, ErrorText, T } from '@/components/ui';
import { Colors, Radius, Spacing, Tones } from '@/constants/theme';
import { useStrings } from '@/i18n';

// Until the realtime hub exists the app asks every so often; a push brings the person in sooner.
const POLL_MS = 20_000;

// Screens that already fill the whole screen with their own moment; the ping waits until they close.
const HIDDEN = ['/achievements/celebrate', '/year-story', '/paywall'];

export function usePings() {
  return useQuery({ queryKey: ['pings'], queryFn: api.pings, refetchInterval: POLL_MS });
}

function useSendPing() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (kind: PingKind) => api.sendPing(kind),
    onSuccess: (state) => queryClient.setQueryData(['pings'], state),
    // A refusal (too soon, not morning) means the state on screen is old: fetch the real one.
    onError: () => queryClient.invalidateQueries({ queryKey: ['pings'] }),
  });
}

function minutesUntil(iso: string) {
  return Math.max(1, Math.ceil((Date.parse(iso) - Date.now()) / 60_000));
}

// On Today, right under the names: "Думаю о тебе" any time, "Разбудить" only in the morning.
export function PingBar({ partnerName, partnerGender }: { partnerName: string; partnerGender?: Gender | null }) {
  const s = useStrings();
  const pings = usePings();
  const send = useSendPing();
  const [burst, setBurst] = useState<{ kind: PingKind; n: number } | null>(null);
  const state = pings.data;
  if (!state || state.noPartner) return null;

  const fire = (kind: PingKind) => {
    tapFeedback();
    send.mutate(kind, { onSuccess: () => setBurst((b) => ({ kind, n: (b?.n ?? 0) + 1 })) });
  };
  const morning = state.wakeUpBlocked !== 'not_morning';
  const thinkLabel = state.canThink
    ? s.pingThinking
    : state.thinkingLeftToday === 0
      ? s.pingTomorrow
      : state.nextThinkingAt
        ? s.pingIn(minutesUntil(state.nextThinkingAt))
        : s.pingThinking;

  const last = state.lastSent;
  const status = last ? (last.seenAt ? s.pingSeen(partnerName, partnerGender) : s.pingSent(partnerName)) : s.pingHint(partnerName);

  return (
    <View style={styles.bar}>
      <View style={styles.pills}>
        <Pill
          glyph="💗"
          label={thinkLabel}
          tone="pink"
          disabled={!state.canThink || send.isPending}
          onPress={() => fire('thinking')}
          burstKey={burst?.kind === 'thinking' ? burst.n : 0}
          wide
        />
        {morning && (
          <Pill
            glyph="☀️"
            label={state.canWakeUp ? s.pingWakeUp : s.pingWakeUpDone}
            tone="gold"
            disabled={!state.canWakeUp || send.isPending}
            onPress={() => fire('wake_up')}
            burstKey={burst?.kind === 'wake_up' ? burst.n : 0}
          />
        )}
      </View>
      <Text style={styles.status} numberOfLines={2}>
        {status}
      </Text>
      <ErrorText error={send.error} />
    </View>
  );
}

function Pill({
  glyph,
  label,
  tone,
  disabled,
  onPress,
  burstKey,
  wide,
}: {
  glyph: string;
  label: string;
  tone: 'pink' | 'gold';
  disabled: boolean;
  onPress: () => void;
  burstKey: number;
  wide?: boolean;
}) {
  const spec = Tones[tone];
  return (
    <Tap
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={onPress}
      scaleTo={0.9}
      style={[styles.pillBox, wide && styles.pillWide, disabled && styles.pillDisabled]}>
      <LinearGradient colors={spec.gradient} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={styles.pill}>
        <Text style={styles.pillGlyph}>{glyph}</Text>
        <Text style={[styles.pillText, { color: spec.onColor }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.75}>
          {label}
        </Text>
      </LinearGradient>
      {/* A new key replays the sparks for every ping that goes out. */}
      {burstKey > 0 && <Burst key={burstKey} size={140} />}
    </Tap>
  );
}

// Above every screen: when the partner's ping arrives, hearts float up (or the sun rises, for a wake-up)
// around a small card with a "reply with a heart" button. Closing it tells the partner it was seen.
export function PingOverlay({ partnerName, partnerGender }: { partnerName: string; partnerGender?: Gender | null }) {
  const path = usePathname();
  const pings = usePings();
  const queryClient = useQueryClient();
  const [shown, setShown] = useState<Ping[] | null>(null);
  const seen = useMutation({
    mutationFn: api.pingsSeen,
    onSuccess: (state) => queryClient.setQueryData(['pings'], state),
  });

  const incoming = pings.data?.incoming ?? [];
  const latest = incoming[incoming.length - 1];
  const hidden = HIDDEN.some((p) => path.startsWith(p));
  // A snapshot of what arrived, kept while it plays: marking it seen empties `incoming` right away.
  const [playedId, setPlayedId] = useState<string | null>(null);
  if (latest && !hidden && !shown && latest.id !== playedId) {
    setPlayedId(latest.id);
    setShown(incoming);
  }

  const showingId = shown?.[shown.length - 1]?.id;
  useEffect(() => {
    if (!showingId) return;
    if (Platform.OS !== 'web') void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => undefined);
    // Marked seen as soon as it is on screen: the partner learns it landed even if this one never taps.
    seen.mutate();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [showingId]);

  if (!shown || shown.length === 0) return null;
  return (
    <PingMoment
      pings={shown}
      state={pings.data}
      partnerName={partnerName}
      partnerGender={partnerGender}
      onClose={() => setShown(null)}
    />
  );
}

function PingMoment({
  pings,
  state,
  partnerName,
  partnerGender,
  onClose,
}: {
  pings: Ping[];
  state?: PingState;
  partnerName: string;
  partnerGender?: Gender | null;
  onClose: () => void;
}) {
  const s = useStrings();
  const send = useSendPing();
  const [replied, setReplied] = useState(false);
  const wake = pings[pings.length - 1].kind === 'wake_up';
  const count = pings.length;

  return (
    <Animated.View entering={FadeIn.duration(300)} exiting={FadeOut.duration(250)} style={StyleSheet.absoluteFill}>
      <Pressable style={styles.backdrop} onPress={onClose} accessibilityLabel={s.pingClose} />
      {wake ? <Sunrise /> : <RisingHearts />}
      <View style={styles.center} pointerEvents="box-none">
        <Animated.View entering={ZoomIn.springify().damping(14)}>
          <LinearGradient
            colors={wake ? ['#3B2A18', '#24182A'] : ['#3A1830', '#221628']}
            style={[styles.card, { borderColor: wake ? Tones.gold.border : Tones.pink.border }]}>
            <Pulse from={0.9} to={1.12} duration={1100}>
              <Text style={styles.big}>{wake ? '☀️' : '💗'}</Text>
            </Pulse>
            {count > 1 && <Text style={[styles.count, { color: wake ? Colors.gold : Colors.accent }]}>×{count}</Text>}
            <T variant="title" style={styles.centerText}>
              {wake ? s.pingWakeUpFrom(partnerName) : s.pingThinkingFrom(partnerName)}
            </T>
            <T variant="secondary" style={styles.centerText}>
              {wake ? s.pingWakeUpBody(partnerGender) : s.pingThinkingBody(partnerGender)}
            </T>
            <ErrorText error={send.error} />
            <View style={styles.buttons}>
              {state?.canThink && !replied && (
                <Button
                  title={s.pingReply}
                  loading={send.isPending}
                  onPress={() => send.mutate('thinking', { onSuccess: () => setReplied(true) })}
                />
              )}
              {replied && (
                <Animated.View entering={ZoomIn}>
                  <T variant="label" style={styles.centerText}>
                    {s.pingSent(partnerName)}
                  </T>
                </Animated.View>
              )}
              <Button title={s.pingClose} variant="ghost" onPress={onClose} />
            </View>
          </LinearGradient>
        </Animated.View>
      </View>
    </Animated.View>
  );
}

const HEARTS = ['💗', '❤', '💕', '❤', '💖', '❤', '💗', '💞', '❤', '💕', '💖', '❤', '💗', '❤'];
const HEART_COLORS = [Colors.accent, Colors.coral, '#FF6F9C', Colors.lavender];

function RisingHearts() {
  const calm = useCalm();
  const { width, height } = useWindowDimensions();
  // Fixed per mount, so a re-render doesn't reshuffle them mid-flight.
  const hearts = useMemo(
    () =>
      HEARTS.map((glyph, i) => ({
        glyph,
        x: ((i * 0.618 + 0.1) % 1) * (width - 40) + 10,
        size: 18 + ((i * 7) % 4) * 8,
        delay: (i % 7) * 260,
        duration: 3200 + ((i * 3) % 5) * 380,
        color: HEART_COLORS[i % HEART_COLORS.length],
      })),
    [width],
  );
  // Flying hearts are only motion: with reduce motion on, the card says it all.
  if (calm) return null;
  return (
    <View style={StyleSheet.absoluteFill} pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      {hearts.map((h, i) => (
        <Heart key={i} {...h} height={height} />
      ))}
    </View>
  );
}

function Heart({ glyph, x, size, delay, duration, color, height }: {
  glyph: string;
  x: number;
  size: number;
  delay: number;
  duration: number;
  color: string;
  height: number;
}) {
  const t = useSharedValue(0);
  useEffect(() => {
    t.set(withDelay(delay, withRepeat(withTiming(1, { duration, easing: Easing.out(Easing.quad) }), 2, false)));
  }, [t, delay, duration]);
  const style = useAnimatedStyle(() => {
    const p = t.get();
    return {
      opacity: p === 0 ? 0 : p < 0.15 ? p / 0.15 : 1 - Math.max(0, p - 0.6) / 0.4,
      transform: [
        { translateY: height + 20 - p * (height + 80) },
        { translateX: Math.sin(p * Math.PI * 3 + x) * 18 },
        { scale: 0.7 + p * 0.5 },
      ],
    };
  });
  return <Animated.Text style={[styles.heart, { left: x, fontSize: size, color }, style]}>{glyph}</Animated.Text>;
}

const DAWN = ['rgba(255, 210, 122, 0.0)', 'rgba(255, 178, 94, 0.28)'] as const;

// The sun climbs from the bottom edge with slow-turning rays behind it.
function Sunrise() {
  const { height } = useWindowDimensions();
  const calm = useCalm();
  const rise = useSharedValue(calm ? 1 : 0);
  const turn = useSharedValue(0);
  useEffect(() => {
    // Reduce motion: the sun is simply up, its rays still.
    if (calm) {
      rise.set(1);
      return;
    }
    rise.set(withTiming(1, { duration: 1600, easing: Easing.out(Easing.cubic) }));
    turn.set(withRepeat(withTiming(1, { duration: 12_000, easing: Easing.linear }), -1, false));
  }, [rise, turn, calm]);
  const sun = useAnimatedStyle(() => ({
    transform: [{ translateY: (1 - rise.get()) * height * 0.35 }],
    opacity: rise.get(),
  }));
  const rays = useAnimatedStyle(() => ({ transform: [{ rotate: `${turn.get() * 360}deg` }] }));
  return (
    <View style={StyleSheet.absoluteFill} pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      <LinearGradient colors={DAWN} style={styles.dawn} />
      <Animated.View style={[styles.sunBox, sun]}>
        <Animated.View style={[styles.rays, rays]}>
          {Array.from({ length: 12 }, (_, i) => (
            <View key={i} style={[styles.ray, { transform: [{ rotate: `${i * 30}deg` }, { translateY: -120 }] }]} />
          ))}
        </Animated.View>
        <View style={styles.sunDisc} />
      </Animated.View>
      <Sparkles />
    </View>
  );
}

function Sparkles() {
  const calm = useCalm();
  const t = useSharedValue(calm ? 0.7 : 0);
  useEffect(() => {
    if (calm) {
      t.set(0.7);
      return;
    }
    t.set(withRepeat(withSequence(withTiming(1, { duration: 900 }), withTiming(0.3, { duration: 900 })), -1, false));
  }, [t, calm]);
  const style = useAnimatedStyle(() => ({ opacity: t.get() }));
  return (
    <Animated.View style={[StyleSheet.absoluteFill, style]}>
      {['12%,18%', '78%,14%', '24%,34%', '86%,40%', '8%,58%', '64%,26%'].map((pos, i) => {
        const [left, top] = pos.split(',');
        return (
          <Text key={i} style={[styles.sparkle, { left: left as `${number}%`, top: top as `${number}%` }]}>
            ✦
          </Text>
        );
      })}
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  bar: { gap: Spacing.two },
  pills: { flexDirection: 'row', gap: Spacing.two },
  pillBox: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  // The longer label ("Думаю о тебе", "Через 10 мин") gets more of the row.
  pillWide: { flex: 1.35 },
  pillDisabled: { opacity: 0.55 },
  pill: {
    alignSelf: 'stretch',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 12,
    paddingHorizontal: 12,
    borderRadius: Radius.lg,
  },
  pillGlyph: { fontSize: 18 },
  pillText: { fontSize: 15, fontWeight: '700', flexShrink: 1 },
  status: { color: Colors.textSecondary, fontSize: 13, textAlign: 'center' },

  backdrop: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, backgroundColor: 'rgba(12, 6, 16, 0.72)' },
  center: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, alignItems: 'center', justifyContent: 'center', padding: Spacing.four },
  card: {
    width: 320,
    maxWidth: '100%',
    alignItems: 'center',
    gap: Spacing.two,
    padding: Spacing.four,
    borderRadius: Radius.lg,
    borderWidth: 1,
  },
  big: { fontSize: 64, textAlign: 'center' },
  count: { fontSize: 18, fontWeight: '800', marginTop: -Spacing.two },
  centerText: { textAlign: 'center' },
  buttons: { alignSelf: 'stretch', gap: Spacing.two, marginTop: Spacing.two },
  heart: { position: 'absolute', top: 0 },

  dawn: { position: 'absolute', left: 0, right: 0, bottom: 0, height: '55%' },
  sunBox: { position: 'absolute', alignSelf: 'center', bottom: '-6%', width: 260, height: 260, alignItems: 'center', justifyContent: 'center' },
  rays: { position: 'absolute', width: 260, height: 260, alignItems: 'center', justifyContent: 'center' },
  ray: { position: 'absolute', width: 6, height: 40, borderRadius: 3, backgroundColor: 'rgba(255, 210, 122, 0.55)' },
  sunDisc: { width: 150, height: 150, borderRadius: 75, backgroundColor: Colors.gold, shadowColor: Colors.gold, shadowOpacity: 0.8, shadowRadius: 40 },
  sparkle: { position: 'absolute', color: Colors.moonLit, fontSize: 16 },
});
