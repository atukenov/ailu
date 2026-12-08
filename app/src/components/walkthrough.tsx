import { LinearGradient } from 'expo-linear-gradient';
import { useCallback, useEffect, useRef, useState, type ComponentRef, type ReactNode, type RefObject } from 'react';
import { AccessibilityInfo, Modal, Pressable, ScrollView, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import Animated, {
  Easing,
  FadeIn,
  FadeOut,
  useAnimatedStyle,
  useSharedValue,
  withRepeat,
  withSequence,
  withTiming,
} from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { tapFeedback, useCalm } from '@/components/motion';
import { deviceStore } from '@/device-store';
import { Colors, PrimaryGradient, Radius, Spacing } from '@/constants/theme';
import { useStrings } from '@/i18n';
import type { Strings } from '@/i18n/ru';
import { useSession } from '@/session';

// The first-launch walkthrough of Today (store review feedback, 2026-12-08): a dimmed screen with a
// lit hole over one thing at a time, a bouncing arrow at it and a short card saying what it is. It
// starts by itself once per person on this phone, right after onboarding; Skip ends it at any step,
// and the profile plays it again.

type Rect = { x: number; y: number; width: number; height: number };
type Measure = () => Promise<Rect | null>;

// Today's pieces register here under a name, and the walkthrough measures them in window coordinates.
const targets = new Map<string, Measure>();

export function registerTourTarget(id: string, measure: Measure) {
  targets.set(id, measure);
  return () => {
    if (targets.get(id) === measure) targets.delete(id);
  };
}

// Wraps a piece of Today so the walkthrough can find and light it.
export function TourTarget({ id, children }: { id: string; children: ReactNode }) {
  const ref = useRef<ComponentRef<typeof View>>(null);
  useEffect(
    () =>
      registerTourTarget(
        id,
        () =>
          new Promise((resolve) => {
            const node = ref.current;
            if (!node) return resolve(null);
            node.measureInWindow((x: number, y: number, width: number, height: number) => resolve(width > 0 && height > 0 ? { x, y, width, height } : null));
          }),
      ),
    [id],
  );
  return (
    <View ref={ref} collapsable={false}>
      {children}
    </View>
  );
}

// "Show the tour again" from the profile: Today is still open under the profile sheet and hears it.
const replayListeners = new Set<() => void>();
let replayPending = false;
export function replayWalkthrough() {
  if (replayListeners.size === 0) replayPending = true;
  replayListeners.forEach((l) => l());
}

const doneKey = (userId: string) => `tour.done.${userId}`;

type Step = {
  // Where to look; the first one registered wins (the pet floats, or its invite card sits on Today).
  targets: string[];
  // Where Today should scroll first: to the top, or just enough to show the target.
  scroll: 'top' | 'show' | 'none';
  round?: (target: string) => boolean;
  title: (s: Strings, target: string) => string;
  body: (s: Strings, target: string) => string;
};

const STEPS: Step[] = [
  { targets: ['moon'], scroll: 'top', title: (s) => s.tourMoonTitle, body: (s) => s.tourMoonBody },
  { targets: ['task'], scroll: 'show', title: (s) => s.tourTaskTitle, body: (s) => s.tourTaskBody },
  { targets: ['question'], scroll: 'show', title: (s) => s.tourQuestionTitle, body: (s) => s.tourQuestionBody },
  { targets: ['nav'], scroll: 'top', title: (s) => s.tourNavTitle, body: (s) => s.tourNavBody },
  { targets: ['quick'], scroll: 'none', round: () => true, title: (s) => s.tourQuickTitle, body: (s) => s.tourQuickBody },
  {
    targets: ['pet', 'petCard'],
    scroll: 'show',
    round: (t) => t === 'pet',
    title: (s, t) => (t === 'pet' ? s.tourPetTitle : s.tourPetChooseTitle),
    body: (s, t) => (t === 'pet' ? s.tourPetBody : s.tourPetChooseBody),
  },
  { targets: ['profile'], scroll: 'top', round: () => true, title: (s) => s.tourProfileTitle, body: (s) => s.tourProfileBody },
];

const PAD = 8;
const CARD_MAX = 360;
const ARROW = 26;
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

// After a scroll, measures until the target stops moving, so the hole lands where the scroll ends.
async function settled(measure: Measure, fallback: Rect): Promise<Rect> {
  await wait(150);
  let prev = await measure();
  for (let k = 0; k < 15; k++) {
    await wait(70);
    const cur = await measure();
    if (cur && prev && Math.abs(cur.y - prev.y) < 0.5) return cur;
    prev = cur;
  }
  return prev ?? fallback;
}

type Shown = { index: number; target: string; rect: Rect } | { index: -1 };

export function Walkthrough({
  ready,
  scrollRef,
  scrollY,
}: {
  // Today has its data and its cards are on screen.
  ready: boolean;
  scrollRef: RefObject<ComponentRef<typeof ScrollView> | null>;
  scrollY: RefObject<number>;
}) {
  const s = useStrings();
  const { user } = useSession();
  const insets = useSafeAreaInsets();
  const { width, height } = useWindowDimensions();
  const [shown, setShown] = useState<Shown | null>(null);
  const busy = useRef(false);

  const start = useCallback(() => {
    scrollRef.current?.scrollTo({ y: 0, animated: true });
    setShown({ index: -1 });
  }, [scrollRef]);

  // Once per person on this phone, a moment after Today has risen in.
  useEffect(() => {
    if (!ready || !user) return;
    let live = true;
    const timer = setTimeout(() => {
      void deviceStore.read(doneKey(user.id)).then((done) => {
        if (live && done === null) start();
      });
    }, 900);
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [ready, user, start]);

  useEffect(() => {
    if (!ready) return;
    // The profile sheet slides away first.
    const replay = () => setTimeout(start, 450);
    replayListeners.add(replay);
    if (replayPending) {
      replayPending = false;
      replay();
    }
    return () => {
      replayListeners.delete(replay);
    };
  }, [ready, start]);

  const finish = useCallback(() => {
    setShown(null);
    if (user) void deviceStore.write(doneKey(user.id), '1');
  }, [user]);

  // Finds the next step whose target is on Today, scrolls it into view, and lights it.
  const go = useCallback(
    async (from: number) => {
      if (busy.current) return;
      busy.current = true;
      try {
        for (let i = from; i < STEPS.length; i++) {
          const step = STEPS[i]!;
          const target = step.targets.find((t) => targets.has(t));
          if (!target) continue;
          const measure = targets.get(target)!;
          let rect = await measure();
          if (!rect) continue;
          // The floating pet sits over the screen, so scrolling would not bring it closer.
          const scroll = target === 'pet' ? null : scrollRef.current;
          if (scroll && step.scroll === 'top' && (scrollY.current ?? 0) > 0) {
            scroll.scrollTo({ y: 0, animated: true });
            rect = await settled(measure, rect);
          } else if (scroll && step.scroll === 'show') {
            // Leave room for the card under the target, or above it when the target is tall.
            const top = insets.top + 96;
            const bottom = height - insets.bottom - 240;
            if (rect.y < top || rect.y + rect.height > bottom) {
              scroll.scrollTo({ y: Math.max(0, (scrollY.current ?? 0) + rect.y - top), animated: true });
              rect = await settled(measure, rect);
            }
          }
          setShown({ index: i, target, rect });
          return;
        }
        finish();
      } finally {
        busy.current = false;
      }
    },
    [finish, height, insets.bottom, insets.top, scrollRef, scrollY],
  );

  if (!shown) return null;
  const steps = STEPS.length;
  const next = () => {
    tapFeedback();
    void go(shown.index + 1);
  };
  const skip = () => {
    tapFeedback();
    finish();
  };

  return (
    <Modal transparent visible animationType="fade" statusBarTranslucent navigationBarTranslucent onRequestClose={finish}>
      {shown.index === -1 ? (
        <View style={styles.dimAll}>
          <Animated.View entering={FadeIn.duration(260)} style={[styles.card, styles.introCard, { maxWidth: CARD_MAX }]} accessibilityViewIsModal>
            <Text style={styles.introGlyph} accessibilityElementsHidden importantForAccessibility="no">
              🌙
            </Text>
            <Text style={[styles.title, styles.center]} accessibilityRole="header">
              {s.tourIntroTitle}
            </Text>
            <Text style={[styles.body, styles.center]}>{s.tourIntroBody}</Text>
            <View style={styles.introButtons}>
              <PrimaryButton title={s.tourStart} onPress={next} />
              <GhostButton title={s.tourSkip} onPress={skip} />
            </View>
          </Animated.View>
        </View>
      ) : 'rect' in shown ? (
        <Spotlight
          key="spot"
          rect={shown.rect}
          round={!!STEPS[shown.index]!.round?.(shown.target)}
          width={width}
          height={height}
          insets={insets}
          counter={s.tourStep(shown.index + 1, steps)}
          title={STEPS[shown.index]!.title(s, shown.target)}
          body={STEPS[shown.index]!.body(s, shown.target)}
          nextTitle={shown.index === steps - 1 ? s.tourDone : s.tourNext}
          skipTitle={s.tourSkip}
          last={shown.index === steps - 1}
          onNext={next}
          onSkip={skip}
        />
      ) : null}
    </Modal>
  );
}

function Spotlight({
  rect,
  round,
  width,
  height,
  insets,
  counter,
  title,
  body,
  nextTitle,
  skipTitle,
  last,
  onNext,
  onSkip,
}: {
  rect: Rect;
  round: boolean;
  width: number;
  height: number;
  insets: { top: number; bottom: number };
  counter: string;
  title: string;
  body: string;
  nextTitle: string;
  skipTitle: string;
  last: boolean;
  onNext: () => void;
  onSkip: () => void;
}) {
  // The hole: a round one for the buttons, a rounded card shape for the rest.
  let hx = rect.x - PAD;
  let hy = rect.y - PAD;
  let hw = rect.width + PAD * 2;
  let hh = rect.height + PAD * 2;
  if (round) {
    const d = Math.max(hw, hh);
    hx = rect.x + rect.width / 2 - d / 2;
    hy = rect.y + rect.height / 2 - d / 2;
    hw = hh = d;
  }
  const radius = round ? hw / 2 : Radius.lg;
  // The dim is one view with a very thick border around the hole, so the hole keeps its round corners.
  const border = Math.max(width, height) * 2;

  const x = useSharedValue(hx);
  const y = useSharedValue(hy);
  const w = useSharedValue(hw);
  const h = useSharedValue(hh);
  const r = useSharedValue(radius);
  const calm = useCalm();
  useEffect(() => {
    // Reduce motion: the light jumps to the next spot instead of sliding there.
    const to = (v: number) => (calm ? v : withTiming(v, { duration: 320, easing: Easing.out(Easing.cubic) }));
    x.set(to(hx));
    y.set(to(hy));
    w.set(to(hw));
    h.set(to(hh));
    r.set(to(radius));
  }, [hx, hy, hw, hh, radius, x, y, w, h, r, calm]);

  // A screen reader hears each step as it comes; on Android a modal card alone doesn't move its focus.
  useEffect(() => {
    AccessibilityInfo.announceForAccessibility(`${counter}. ${title}. ${body}`);
  }, [counter, title, body]);

  const dim = useAnimatedStyle(() => ({
    left: x.get() - border,
    top: y.get() - border,
    width: w.get() + border * 2,
    height: h.get() + border * 2,
    borderRadius: r.get() + border,
  }));
  const ring = useAnimatedStyle(() => ({
    left: x.get() - 3,
    top: y.get() - 3,
    width: w.get() + 6,
    height: h.get() + 6,
    borderRadius: r.get() + 3,
  }));

  // A gentle glow on the ring and a bouncing arrow, so the eye goes to the lit spot.
  const glow = useSharedValue(calm ? 1 : 0.35);
  const bounce = useSharedValue(0);
  useEffect(() => {
    if (calm) {
      glow.set(1);
      bounce.set(0);
      return;
    }
    glow.set(withRepeat(withSequence(withTiming(1, { duration: 700 }), withTiming(0.35, { duration: 700 })), -1));
    bounce.set(withRepeat(withSequence(withTiming(1, { duration: 450 }), withTiming(0, { duration: 450 })), -1));
  }, [glow, bounce, calm]);
  const ringGlow = useAnimatedStyle(() => ({ opacity: glow.get() }));

  // The card goes below the hole when the hole is in the top half of the screen, above it otherwise.
  const below = hy + hh / 2 < height / 2;
  const cardWidth = Math.min(width - Spacing.three * 2, CARD_MAX);
  const cardLeft = Math.min(Math.max(Spacing.three, hx + hw / 2 - cardWidth / 2), width - Spacing.three - cardWidth);
  const arrowLeft = Math.min(Math.max(Spacing.three + 10, hx + hw / 2 - ARROW / 2), width - Spacing.three - 10 - ARROW);
  const arrowTop = below ? hy + hh + 6 : hy - 6 - ARROW;
  const cardEdge = below
    ? { top: Math.min(hy + hh + ARROW + 12, height - insets.bottom - 220) }
    : { bottom: Math.min(height - hy + ARROW + 12, height - insets.top - 220) };
  const arrowMove = useAnimatedStyle(() => ({ transform: [{ translateY: (below ? 1 : -1) * bounce.get() * 6 }] }));

  return (
    <View style={StyleSheet.absoluteFill}>
      {/* Taps on the dim do nothing; a tap on the lit spot moves on, like the Next button. */}
      <Pressable style={StyleSheet.absoluteFill} accessible={false} onPress={() => undefined} />
      <Animated.View pointerEvents="none" style={[styles.dim, { borderWidth: border }, dim]} />
      <Animated.View pointerEvents="none" style={[styles.ring, ring, ringGlow]} />
      {/* The card below has the same Next button, so screen readers skip this one. */}
      <Pressable
        accessible={false}
        accessibilityElementsHidden
        importantForAccessibility="no-hide-descendants"
        onPress={onNext}
        style={{ position: 'absolute', left: hx, top: hy, width: hw, height: hh, borderRadius: radius }}
      />
      <View
        pointerEvents="none"
        accessibilityElementsHidden
        importantForAccessibility="no-hide-descendants"
        style={[styles.arrowBox, { left: arrowLeft, top: arrowTop }]}>
        <Animated.View style={arrowMove}>
          <Text style={styles.arrow}>{below ? '▲' : '▼'}</Text>
        </Animated.View>
      </View>
      <Animated.View
        key={title}
        entering={FadeIn.duration(220).delay(120)}
        exiting={FadeOut.duration(120)}
        accessibilityViewIsModal
        style={[styles.card, { position: 'absolute', left: cardLeft, width: cardWidth }, cardEdge]}>
        <Text style={styles.counter}>{counter}</Text>
        <Text style={styles.title} accessibilityRole="header">
          {title}
        </Text>
        <Text style={styles.body}>{body}</Text>
        <View style={styles.row}>
          {!last ? <GhostButton title={skipTitle} onPress={onSkip} compact /> : <View />}
          <PrimaryButton title={nextTitle} onPress={onNext} compact />
        </View>
      </Animated.View>
    </View>
  );
}

function PrimaryButton({ title, onPress, compact }: { title: string; onPress: () => void; compact?: boolean }) {
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={title} onPress={onPress} style={({ pressed }) => [pressed && styles.pressed]}>
      <LinearGradient colors={PrimaryGradient} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={[styles.primary, compact && styles.compact]}>
        <Text style={styles.primaryText} maxFontSizeMultiplier={1.8}>
          {title}
        </Text>
      </LinearGradient>
    </Pressable>
  );
}

function GhostButton({ title, onPress, compact }: { title: string; onPress: () => void; compact?: boolean }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={title}
      onPress={onPress}
      hitSlop={8}
      style={({ pressed }) => [styles.ghost, compact && styles.compact, pressed && styles.pressed]}>
      <Text style={styles.ghostText} maxFontSizeMultiplier={1.8}>
        {title}
      </Text>
    </Pressable>
  );
}

const DIM = 'rgba(10, 5, 14, 0.78)';

const styles = StyleSheet.create({
  dimAll: { flex: 1, backgroundColor: DIM, alignItems: 'center', justifyContent: 'center', padding: Spacing.three },
  dim: { position: 'absolute', borderColor: DIM },
  ring: { position: 'absolute', borderWidth: 2.5, borderColor: Colors.gold },
  arrowBox: { position: 'absolute', width: ARROW, height: ARROW, alignItems: 'center', justifyContent: 'center' },
  arrow: { color: Colors.gold, fontSize: 22, lineHeight: 26 },
  card: {
    backgroundColor: '#2A1C33',
    borderRadius: Radius.lg,
    borderWidth: 1,
    borderColor: 'rgba(255, 210, 122, 0.45)',
    padding: 18,
    gap: 6,
    shadowColor: '#000',
    shadowOpacity: 0.4,
    shadowRadius: 18,
    shadowOffset: { width: 0, height: 8 },
    elevation: 12,
  },
  introCard: { width: '100%', alignItems: 'center', gap: Spacing.two, paddingVertical: Spacing.four },
  introGlyph: { fontSize: 44, lineHeight: 52 },
  introButtons: { alignSelf: 'stretch', gap: Spacing.two, marginTop: Spacing.two },
  counter: { color: Colors.gold, fontSize: 12, lineHeight: 16, fontWeight: '700', letterSpacing: 0.4 },
  title: { color: Colors.text, fontSize: 19, lineHeight: 24, fontWeight: '800', textAlign: 'auto' },
  body: { color: Colors.textSecondary, fontSize: 15, lineHeight: 21 },
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: Spacing.two },
  // minHeight, not height: a bigger font size setting grows the button instead of cutting its text.
  primary: { minHeight: 46, borderRadius: Radius.pill, alignItems: 'center', justifyContent: 'center', paddingHorizontal: Spacing.four },
  primaryText: { color: Colors.onAccent, fontSize: 16, fontWeight: '800' },
  ghost: { minHeight: 46, alignItems: 'center', justifyContent: 'center', paddingHorizontal: Spacing.three },
  ghostText: { color: Colors.textSecondary, fontSize: 15, fontWeight: '600' },
  compact: { minHeight: 44 },
  pressed: { opacity: 0.8 },
  center: { textAlign: 'center' },
});
