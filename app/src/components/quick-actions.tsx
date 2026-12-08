import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import * as Haptics from 'expo-haptics';
import { LinearGradient } from 'expo-linear-gradient';
import { router } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { AccessibilityInfo, PanResponder, Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import Animated, { FadeIn, FadeOut, useAnimatedStyle, withSpring, ZoomIn, ZoomOut } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { api } from '@/api/client';
import { Burst } from '@/components/motion';
import { TourTarget } from '@/components/walkthrough';
import { Colors, Radius, Spacing, Tones, type Tone } from '@/constants/theme';
import { useStrings } from '@/i18n';
import type { Strings } from '@/i18n/ru';
import { openPaywall } from '@/upsells';

const BUTTON = 60;
const OPTION = 54;
// How far the options sit from the button, and how close the finger must come to pick one.
const RADIUS = 180;
const CATCH = 46;
// A press this long opens the fan; a quick tap opens it too, to tap an option.
const HOLD_MS = 260;
// The box the fan is laid out in, centred on the button and big enough to hold every option, so the
// options sit inside their parent's bounds on both iOS and Android.
const FAN = 2 * (RADIUS + OPTION);

type ActionId = 'ping' | 'memory' | 'plan' | 'countdown' | 'list' | 'chess';

type Action = {
  id: ActionId;
  glyph: string;
  tone: Tone;
  label: (s: Strings) => string;
};

const ACTIONS: Action[] = [
  { id: 'ping', glyph: '💗', tone: 'coral', label: (s) => s.quickPing },
  { id: 'memory', glyph: '📷', tone: 'pink', label: (s) => s.quickMemory },
  { id: 'plan', glyph: '📅', tone: 'gold', label: (s) => s.quickPlan },
  { id: 'countdown', glyph: '⏳', tone: 'sky', label: (s) => s.quickCountdown },
  { id: 'list', glyph: '🛒', tone: 'lavender', label: (s) => s.quickList },
  // Premium: other plans get the paywall.
  { id: 'chess', glyph: '♞', tone: 'mint', label: (s) => s.quickChess },
];

// Fanned out in a quarter circle up and to the left of the corner button: left first, straight up last.
const OFFSETS = ACTIONS.map((_, i) => {
  const angle = Math.PI - (i / (ACTIONS.length - 1)) * (Math.PI / 2);
  return { x: Math.cos(angle) * RADIUS, y: -Math.sin(angle) * RADIUS };
});

function nearest(dx: number, dy: number): number | null {
  let best: number | null = null;
  let bestDist = CATCH;
  OFFSETS.forEach((o, i) => {
    const d = Math.hypot(dx - o.x, dy - o.y);
    if (d < bestDist) {
      bestDist = d;
      best = i;
    }
  });
  return best;
}

function buzz() {
  if (Platform.OS !== 'web') void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => undefined);
}

// The round button in the bottom right of Today. Press and hold, slide the finger to an action and let go,
// the way Pinterest does it; or tap it and then tap an action. "Думаю о тебе" is sent right from here.
export function QuickActions() {
  const s = useStrings();
  const insets = useSafeAreaInsets();
  const queryClient = useQueryClient();
  const [open, setOpen] = useState<'hold' | 'tap' | null>(null);
  const [hover, setHover] = useState<number | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [burst, setBurst] = useState(0);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const openRef = useRef<'hold' | 'tap' | null>(null);
  const hoverRef = useRef<number | null>(null);

  // A small ♞ on the button when the partner has moved and it's this person's turn.
  const chess = useQuery({ queryKey: ['chess'], queryFn: api.chess, refetchInterval: 20_000 });
  const myMove = chess.data?.game?.turn === 'me';

  const ping = useMutation({
    mutationFn: () => api.sendPing('thinking'),
    onSuccess: (state) => {
      queryClient.setQueryData(['pings'], state);
      setBurst((n) => n + 1);
      setNote(s.quickPingSent);
      AccessibilityInfo.announceForAccessibility(s.quickPingSent);
      if (Platform.OS !== 'web') void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => undefined);
    },
    // Too soon or the day's pings are used up: the ping screen says when the next one can go.
    onError: () => {
      void queryClient.invalidateQueries({ queryKey: ['pings'] });
      router.push('/ping');
    },
  });

  useEffect(() => {
    if (!note) return;
    const t = setTimeout(() => setNote(null), 2200);
    return () => clearTimeout(t);
  }, [note]);

  const setMode = (m: 'hold' | 'tap' | null) => {
    openRef.current = m;
    setOpen(m);
  };
  const close = () => {
    setMode(null);
    setHover(null);
    hoverRef.current = null;
  };

  const run = (id: ActionId) => {
    close();
    if (id === 'ping') ping.mutate();
    else if (id === 'memory') router.push('/memories/new');
    else if (id === 'plan') router.push('/calendar/edit');
    else if (id === 'countdown') router.push('/countdowns/edit');
    else if (id === 'chess') {
      const c = chess.data;
      // A game going on stays playable (or resignable) after Premium ends; the screen explains a missing partner.
      if (c && !c.canPlay && !c.noPartner && c.game?.status !== 'active') openPaywall('chess');
      else router.push('/chess');
    } else router.push('/lists/add');
  };
  // The responder is made once; it reaches the latest handlers through this ref.
  const handlers = useRef({ run, close, setMode });
  useEffect(() => {
    handlers.current = { run, close, setMode };
  });

  // eslint-disable-next-line react-hooks/refs
  const [responder] = useState(() =>
    PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onMoveShouldSetPanResponder: () => true,
      onPanResponderTerminationRequest: () => false,
      onPanResponderGrant: () => {
        if (openRef.current) return;
        timer.current = setTimeout(() => {
          timer.current = null;
          buzz();
          handlers.current.setMode('hold');
        }, HOLD_MS);
      },
      onPanResponderMove: (_, g) => {
        if (openRef.current !== 'hold') return;
        const i = nearest(g.dx, g.dy);
        if (i !== hoverRef.current) {
          hoverRef.current = i;
          setHover(i);
          if (i !== null) buzz();
        }
      },
      onPanResponderRelease: (_, g) => {
        if (timer.current) {
          // A quick tap: open the fan to tap an action, or close it if it was open.
          clearTimeout(timer.current);
          timer.current = null;
          handlers.current.setMode(openRef.current ? null : 'tap');
          return;
        }
        if (openRef.current === 'tap') {
          handlers.current.close();
          return;
        }
        const picked = hoverRef.current;
        if (picked !== null) handlers.current.run(ACTIONS[picked].id);
        // Held and let go without moving: keep the fan open for a tap.
        else if (Math.hypot(g.dx, g.dy) < 10) handlers.current.setMode('tap');
        else handlers.current.close();
      },
      onPanResponderTerminate: () => {
        if (timer.current) clearTimeout(timer.current);
        timer.current = null;
        handlers.current.close();
      },
    }),
  );

  const turn = useAnimatedStyle(() => ({
    transform: [{ rotate: withSpring(open ? '45deg' : '0deg') }],
  }));
  const bottom = insets.bottom + Spacing.four;
  const caption = open ? (hover !== null ? ACTIONS[hover].label(s) : s.quickHint) : note;

  return (
    <View style={StyleSheet.absoluteFill} pointerEvents="box-none">
      {open && (
        <Animated.View entering={FadeIn.duration(150)} exiting={FadeOut.duration(150)} style={StyleSheet.absoluteFill}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={s.pingClose}
            style={[StyleSheet.absoluteFill, styles.backdrop]}
            onPress={close}
          />
        </Animated.View>
      )}
      {caption && (
        <Animated.View
          key={caption}
          entering={FadeIn.duration(120)}
          exiting={FadeOut.duration(120)}
          pointerEvents="none"
          style={[styles.caption, { bottom: bottom + BUTTON + RADIUS + OPTION / 2 + Spacing.three }]}
        >
          <Text style={styles.captionText} maxFontSizeMultiplier={1.6}>
            {caption}
          </Text>
        </Animated.View>
      )}
      <View style={[styles.anchor, { bottom: bottom + BUTTON / 2 - FAN / 2 }]} pointerEvents="box-none">
        {open &&
          ACTIONS.map((a, i) => {
            const tone = Tones[a.tone];
            const on = hover === i;
            return (
              // Placed with left/top, not a transform: the zoom animation sets its own transform, which used
              // to wipe the offset and leave every option hidden under the + button.
              <Animated.View
                key={a.id}
                entering={ZoomIn.delay(i * 35)
                  .springify()
                  .damping(14)}
                exiting={ZoomOut.duration(120)}
                style={[styles.optionBox, { left: FAN / 2 - OPTION / 2 + OFFSETS[i].x, top: FAN / 2 - OPTION / 2 + OFFSETS[i].y }]}
              >
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={a.label(s)}
                  onPress={() => run(a.id)}
                  style={[styles.option, on && styles.optionOn]}
                >
                  <LinearGradient
                    colors={tone.gradient}
                    style={[styles.optionFill, { borderColor: on ? Colors.text : tone.border }]}
                  >
                    <Text style={styles.optionGlyph} maxFontSizeMultiplier={1.2}>
                      {a.glyph}
                    </Text>
                  </LinearGradient>
                </Pressable>
              </Animated.View>
            );
          })}
        <View
          {...responder.panHandlers}
          accessible
          accessibilityRole="button"
          accessibilityLabel={myMove ? `${s.quickTitle}. ${s.a11y.chessTurn}` : s.quickTitle}
          accessibilityHint={s.a11y.quickHint}
          accessibilityState={{ expanded: !!open }}
          // A screen reader's double tap never reaches the drag handler above, so it opens the fan here;
          // each action can also be picked straight from the reader's actions list.
          accessibilityActions={[{ name: 'activate' }, ...ACTIONS.map((a) => ({ name: a.id, label: a.label(s) }))]}
          onAccessibilityAction={(e) => {
            const name = e.nativeEvent.actionName;
            if (name === 'activate') setMode(open ? null : 'tap');
            else if (ACTIONS.some((a) => a.id === name)) run(name as ActionId);
          }}
          style={styles.buttonBox}
        >
          <TourTarget id="quick">
            <LinearGradient colors={Tones.pink.gradient} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={styles.button}>
              <Animated.Text style={[styles.plus, turn]} maxFontSizeMultiplier={1.2}>
                +
              </Animated.Text>
            </LinearGradient>
          </TourTarget>
          {burst > 0 && <Burst key={burst} size={160} />}
          {myMove && !open && (
            <View pointerEvents="none" style={styles.chessDot}>
              <Text style={styles.chessDotText} maxFontSizeMultiplier={1.2}>
                ♞
              </Text>
            </View>
          )}
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  backdrop: { backgroundColor: 'rgba(10, 5, 15, 0.55)' },
  // Centred on the button; options are placed from its middle.
  anchor: {
    position: 'absolute',
    right: Spacing.four + BUTTON / 2 - FAN / 2,
    width: FAN,
    height: FAN,
  },
  buttonBox: {
    position: 'absolute',
    left: FAN / 2 - BUTTON / 2,
    top: FAN / 2 - BUTTON / 2,
    width: BUTTON,
    height: BUTTON,
  },
  button: {
    width: BUTTON,
    height: BUTTON,
    borderRadius: BUTTON / 2,
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: '#000',
    shadowOpacity: 0.35,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: 6 },
    elevation: 8,
  },
  plus: { color: '#3A0F24', fontSize: 34, lineHeight: 38, fontWeight: '700' },
  optionBox: {
    position: 'absolute',
    width: OPTION,
    height: OPTION,
  },
  option: { width: OPTION, height: OPTION },
  optionOn: { transform: [{ scale: 1.25 }] },
  optionFill: {
    width: OPTION,
    height: OPTION,
    borderRadius: OPTION / 2,
    borderWidth: 2,
    alignItems: 'center',
    justifyContent: 'center',
  },
  optionGlyph: { fontSize: 24, lineHeight: 28, color: '#0B2A1C' },
  chessDot: {
    position: 'absolute',
    top: -4,
    right: -4,
    width: 24,
    height: 24,
    borderRadius: 12,
    backgroundColor: Colors.mint,
    borderWidth: 2,
    borderColor: Colors.background,
    alignItems: 'center',
    justifyContent: 'center',
  },
  chessDotText: { fontSize: 13, lineHeight: 16, color: '#0B2A1C', fontWeight: '700' },
  caption: {
    position: 'absolute',
    right: Spacing.four,
    maxWidth: 320,
    paddingHorizontal: Spacing.three,
    paddingVertical: Spacing.two,
    borderRadius: Radius.pill,
    backgroundColor: Colors.surfaceStrong,
    borderWidth: 1,
    borderColor: Colors.border,
  },
  captionText: { color: Colors.text, fontSize: 14, fontWeight: '700' },
});
