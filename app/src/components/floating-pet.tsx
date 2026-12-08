import { useQuery } from '@tanstack/react-query';
import { router, usePathname } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { AccessibilityInfo, PanResponder, Platform, Pressable, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import Animated, { FadeIn, FadeOut, useAnimatedStyle, useSharedValue, withSpring } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { api } from '@/api/client';
import { deviceStore } from '@/device-store';
import { registerTourTarget } from '@/components/walkthrough';
import { tapFeedback, useCalm } from '@/components/motion';
import { isHappy, PetFigure, type PetTrick } from '@/components/pet';
import { useSeenExtras } from '@/components/pet-wardrobe';
import { Colors, Radius, Spacing } from '@/constants/theme';
import { useStrings } from '@/i18n';

const SIZE = 92;
const POS_KEY = 'pet.position';

// Where the pet would cover something that needs the whole screen, it steps aside.
const HIDDEN = ['/pet', '/paywall', '/redeem', '/achievements/celebrate', '/year-story'];

// The couple's pet lives on top of every screen, like the streak pets in TikTok (Lev, 2026-11-29): no
// card, just the pet. It can be dragged anywhere and stays where it was dropped on this phone. It cries
// until both partners have done something today and is happy after. Every few seconds it does a trick
// (a jump, a wave, a spin); a tap makes it do one and say how it is.
export function FloatingPet() {
  const s = useStrings();
  const path = usePathname();
  const insets = useSafeAreaInsets();
  const { width, height } = useWindowDimensions();
  const today = useQuery({ queryKey: ['today'], queryFn: api.today, refetchInterval: 60_000 });
  const pet = today.data?.streak.pet ?? null;
  // A newly won extra: a sparkle on the pet until the wardrobe has been opened.
  const seen = useSeenExtras();
  const fresh = !!pet && seen.data !== undefined && pet.extras > seen.data;

  const x = useSharedValue(-1);
  const y = useSharedValue(-1);
  const start = useRef({ x: 0, y: 0 });
  const [trick, setTrick] = useState<{ name: PetTrick; n: number } | null>(null);
  const [bubble, setBubble] = useState<string | null>(null);
  const [placed, setPlaced] = useState(false);
  const calm = useCalm();

  const minY = insets.top + Spacing.two;
  const maxX = width - SIZE;
  const maxY = height - SIZE - insets.bottom - Spacing.two;
  const clampX = (v: number) => Math.min(Math.max(0, v), maxX);
  const clampY = (v: number) => Math.min(Math.max(minY, v), maxY);

  // Bottom left at first (the bottom right of Today holds the quick-actions button); after that,
  // wherever it was last dropped.
  useEffect(() => {
    let live = true;
    void deviceStore.read(POS_KEY).then((saved) => {
      if (!live) return;
      let px = Spacing.three;
      let py = maxY - Spacing.six;
      try {
        if (saved) {
          const p = JSON.parse(saved) as { fx: number; fy: number };
          px = p.fx * maxX;
          py = minY + p.fy * (maxY - minY);
        }
      } catch {
        // A broken saved place just means the default one.
      }
      x.set(clampX(px));
      y.set(clampY(py));
      setPlaced(true);
    });
    return () => {
      live = false;
    };
    // Placed once; later size changes are clamped on the next drag.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const happy = pet ? isHappy(pet.mood) : false;
  const play = (name?: PetTrick) => {
    const pool: PetTrick[] = happy ? ['jump', 'wave', 'spin'] : ['wave', 'jump'];
    setTrick((t) => ({ name: name ?? pool[Math.floor(Math.random() * pool.length)], n: (t?.n ?? 0) + 1 }));
  };

  // A trick every 6–11 seconds while it is on screen; none at all when the phone asks for less motion.
  useEffect(() => {
    if (!pet || calm) return;
    let timer: ReturnType<typeof setTimeout>;
    const next = () => {
      timer = setTimeout(() => {
        play();
        next();
      }, 6000 + Math.random() * 5000);
    };
    next();
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pet?.kind, happy, calm]);

  useEffect(() => {
    if (!bubble) return;
    const timer = setTimeout(() => setBubble(null), 4500);
    return () => clearTimeout(timer);
  }, [bubble]);

  const name = pet ? (pet.name ?? s.petKinds[pet.kind]) : '';
  const say = () => {
    if (!pet) return;
    tapFeedback();
    play(happy ? 'spin' : 'wave');
    void deviceStore.read('pet.hinted').then((hinted) => {
      const mood = fresh ? s.petExtraNewBody(name) : s.petMood[pet.mood](name);
      setBubble(hinted ? mood : `${mood}\n\n${s.petDragHint}`);
      AccessibilityInfo.announceForAccessibility(mood);
      if (!hinted) void deviceStore.write('pet.hinted', '1');
    });
  };

  const onRelease = (dx: number, dy: number) => {
    if (Math.abs(dx) < 6 && Math.abs(dy) < 6) {
      say();
      return;
    }
    setBubble(null);
    // A little bounce where it lands, and remember the spot as a share of the screen.
    y.set(withSpring(clampY(y.get()), { damping: 8 }));
    const fx = maxX > 0 ? x.get() / maxX : 1;
    const fy = maxY > minY ? (y.get() - minY) / (maxY - minY) : 1;
    void deviceStore.write(POS_KEY, JSON.stringify({ fx, fy }));
  };
  const handlers = useRef({ clampX, clampY, onRelease });
  useEffect(() => {
    handlers.current = { clampX, clampY, onRelease };
  });

  // One responder for the pet's whole life: a new one mid-drag would lose the gesture. Its callbacks
  // only read refs when touches arrive, never during render.
  // eslint-disable-next-line react-hooks/refs
  const [responder] = useState(() =>
    PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onMoveShouldSetPanResponder: () => true,
      onPanResponderTerminationRequest: () => false,
      onPanResponderGrant: () => {
        start.current = { x: x.get(), y: y.get() };
      },
      onPanResponderMove: (_, g) => {
        x.set(handlers.current.clampX(start.current.x + g.dx));
        y.set(handlers.current.clampY(start.current.y + g.dy));
      },
      onPanResponderRelease: (_, g) => handlers.current.onRelease(g.dx, g.dy),
    }),
  );

  const position = useAnimatedStyle(() => ({ transform: [{ translateX: x.get() }, { translateY: y.get() }] }));

  const hidden = !pet || !placed || HIDDEN.some((h) => path === h || path.startsWith(h + '/'));
  // The walkthrough lights the pet where it sits now (it floats over the root, so its place is its window place).
  useEffect(() => {
    if (hidden) return;
    return registerTourTarget('pet', async () => ({ x: x.get(), y: y.get(), width: SIZE, height: SIZE }));
  }, [hidden, x, y]);

  if (hidden || !pet) return null;

  // The bubble opens towards the middle of the screen.
  const left = x.get() > width / 2;
  return (
    <Animated.View style={[styles.wrap, position]} pointerEvents="box-none">
      {bubble && (
        <Animated.View
          entering={FadeIn.duration(180)}
          exiting={FadeOut.duration(180)}
          style={[styles.bubble, left ? { right: SIZE * 0.4 } : { left: SIZE * 0.4 }, { bottom: SIZE + 4 }]}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`${bubble} ${s.a11y.petOpen}`}
            onPress={() => {
              setBubble(null);
              router.push('/pet');
            }}>
            <Text style={styles.bubbleText} maxFontSizeMultiplier={1.6}>
              {bubble}
            </Text>
            <Text style={styles.bubbleLink} maxFontSizeMultiplier={1.6}>
              {s.petOpen}
            </Text>
          </Pressable>
        </Animated.View>
      )}
      <View
        {...responder.panHandlers}
        accessible
        accessibilityRole="button"
        accessibilityLabel={`${name}. ${s.petMood[pet.mood](name)}`}
        accessibilityHint={s.a11y.petHint}
        // The drag handler never hears a screen reader's double tap: talk on activate, open from the actions list.
        accessibilityActions={[
          { name: 'activate', label: s.a11y.petTalk },
          { name: 'open', label: s.a11y.petOpen },
        ]}
        onAccessibilityAction={(e) => {
          if (e.nativeEvent.actionName === 'activate') say();
          else if (e.nativeEvent.actionName === 'open') router.push('/pet');
        }}
        style={[styles.pet, Platform.OS === 'web' && ({ cursor: 'grab', touchAction: 'none' } as object)]}>
        <PetFigure kind={pet.kind} stage={pet.stage} mood={pet.mood} size={SIZE} trick={trick} wears={pet.wears} />
        {fresh && (
          <View style={styles.freshWrap} pointerEvents="none">
            <View style={styles.fresh}>
              <Text numberOfLines={1} style={styles.freshText} maxFontSizeMultiplier={1.3}>
                {s.petExtraNew}
              </Text>
            </View>
          </View>
        )}
      </View>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  wrap: { position: 'absolute', left: 0, top: 0, width: SIZE, height: SIZE, zIndex: 1000, elevation: 1000 },
  pet: { width: SIZE, height: SIZE },
  bubble: {
    position: 'absolute',
    width: 220,
    padding: Spacing.three,
    borderRadius: Radius.md,
    backgroundColor: '#2E1F38',
    borderWidth: 1,
    borderColor: Colors.border,
    shadowColor: '#000',
    shadowOpacity: 0.35,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: 6 },
  },
  freshWrap: { position: 'absolute', top: -20, left: -30, right: -30, alignItems: 'center' },
  fresh: {
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 999,
    backgroundColor: Colors.gold,
  },
  freshText: { color: '#2E1A04', fontSize: 11, fontWeight: '800' },
  bubbleText: { color: Colors.text, fontSize: 14, lineHeight: 19 },
  bubbleLink: { color: Colors.accent, fontSize: 13, fontWeight: '700', marginTop: Spacing.two },
});
