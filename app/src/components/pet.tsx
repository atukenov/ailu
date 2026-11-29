import { useEffect, type ReactNode } from 'react';
import { StyleSheet, Text, View, type ViewStyle } from 'react-native';
import Animated, {
  Easing,
  type SharedValue,
  useAnimatedStyle,
  useSharedValue,
  withDelay,
  withRepeat,
  withSequence,
  withSpring,
  withTiming,
} from 'react-native-reanimated';

import type { PetKind, PetMood } from '@/api/types';
import { Halo } from '@/components/motion';
import { Colors } from '@/constants/theme';

// The couple's pet, drawn from plain rounded views like the moon, so it looks the same everywhere and
// needs no image files. Everything is laid out on a 120 × 120 grid and scaled. It grows with the
// streak's stage and wears more as it grows: a scarf from "young", an үкі feather from "grown", a
// golden glow as a legend.
//
// Its face follows the day (Lev, 2026-11-29): happy once both partners have done something today,
// crying until then, and crying harder when the streak has broken. It also does tricks: a jump, a wave
// of its paw, a spin.

export type PetTrick = 'jump' | 'wave' | 'spin';

type Palette = { body: string; belly: string; dark: string; inner: string };

const PALETTES: Record<PetKind, Palette> = {
  foal: { body: '#C98B5A', belly: '#EDC49A', dark: '#5E3721', inner: '#F2A7A0' },
  camel: { body: '#E2BE86', belly: '#F5E2BD', dark: '#8A6239', inner: '#F2B7A0' },
  leopard: { body: '#E7ECF1', belly: '#FFFFFF', dark: '#5F6976', inner: '#F6B3C4' },
};

// A newborn is a little over half the size of a legend.
const STAGE_SCALE = [0.6, 0.7, 0.8, 0.9, 1];

// Happy once today counts (or the streak was just brought back); otherwise it cries.
export function isHappy(mood: PetMood) {
  return mood === 'happy' || mood === 'revived';
}

export function PetFigure({
  kind,
  stage,
  mood,
  size = 120,
  trick,
}: {
  kind: PetKind;
  stage: number;
  mood: PetMood;
  size?: number;
  // A trick to play; a new `n` plays it again.
  trick?: { name: PetTrick; n: number } | null;
}) {
  const st = Math.max(0, Math.min(4, stage));
  const inner = size * STAGE_SCALE[st];
  const u = inner / 120;
  const p = PALETTES[kind];
  const happy = isHappy(mood);
  const wave = useSharedValue(0);
  const box = (x: number, y: number, w: number, h: number, style: ViewStyle = {}): ViewStyle => ({
    position: 'absolute',
    left: x * u,
    top: y * u,
    width: w * u,
    height: h * u,
    borderRadius: (Math.min(w, h) / 2) * u,
    ...style,
  });
  const shape = (key: string, x: number, y: number, w: number, h: number, style: ViewStyle = {}) => (
    <View key={key} style={box(x, y, w, h, style)} />
  );

  return (
    <View style={{ width: size, height: size }} pointerEvents="none">
      {st === 4 && <Halo size={size * 0.8} color={Colors.gold} strength={1.4} />}
      <Moving
        mood={mood}
        u={u}
        trick={trick}
        wave={wave}
        style={{ position: 'absolute', left: (size - inner) / 2, top: size - inner, width: inner, height: inner }}>
        {shape('shadow', 30, 108, 60, 8, { backgroundColor: 'rgba(0, 0, 0, 0.28)' })}

        {/* Behind the body: tails and the camel's hump. */}
        {kind === 'foal' && shape('tail', 84, 66, 14, 32, { backgroundColor: p.dark, transform: [{ rotate: '28deg' }] })}
        {kind === 'camel' && shape('tail', 88, 74, 8, 18, { backgroundColor: p.dark, transform: [{ rotate: '22deg' }] })}
        {kind === 'leopard' && (
          <View
            style={box(76, 48, 36, 48, {
              borderRadius: 18 * u,
              borderWidth: 9 * u,
              borderColor: p.body,
              borderLeftColor: 'transparent',
              borderBottomColor: 'transparent',
              transform: [{ rotate: '24deg' }],
            })}
          />
        )}
        {kind === 'camel' && shape('hump', 54, 50, 36, 30, { backgroundColor: p.body })}

        {shape('body', 30, 66, 60, 40, { backgroundColor: p.body })}
        {shape('belly', 44, 78, 32, 24, { backgroundColor: p.belly })}
        {shape('leg1', 39, 92, 13, 18, { backgroundColor: p.body, borderRadius: 6 * u })}
        {kind === 'leopard'
          ? shape('paw1', 38, 104, 15, 7, { backgroundColor: p.belly })
          : shape('hoof1', 39, 105, 13, 5, { backgroundColor: p.dark, borderRadius: 2 * u })}
        {/* The paw it waves with: it swings up from the shoulder. */}
        <Paw wave={wave} style={box(68, 80, 13, 30, { borderRadius: 6 * u })}>
          <View style={box(0, 12, 13, 18, { backgroundColor: p.body, borderRadius: 6 * u })} />
          {kind === 'leopard'
            ? <View style={box(-1, 24, 15, 7, { backgroundColor: p.belly })} />
            : <View style={box(0, 25, 13, 5, { backgroundColor: p.dark, borderRadius: 2 * u })} />}
        </Paw>
        {kind === 'leopard' &&
          [
            [36, 72, 8, 7],
            [78, 74, 7, 7],
            [58, 68, 6, 5],
            [82, 88, 6, 6],
            [33, 86, 5, 5],
          ].map(([x, y, w, h], i) => shape(`spot${i}`, x, y, w, h, { backgroundColor: p.dark, opacity: 0.45 }))}

        {/* Ears sit behind the head. */}
        {kind === 'foal' && [
          shape('ear1', 37, 8, 13, 24, { backgroundColor: p.body, borderRadius: 6 * u, transform: [{ rotate: '-18deg' }] }),
          shape('ear2', 70, 8, 13, 24, { backgroundColor: p.body, borderRadius: 6 * u, transform: [{ rotate: '18deg' }] }),
          shape('ein1', 40, 13, 6, 13, { backgroundColor: p.inner, transform: [{ rotate: '-18deg' }] }),
          shape('ein2', 74, 13, 6, 13, { backgroundColor: p.inner, transform: [{ rotate: '18deg' }] }),
        ]}
        {kind === 'camel' && [
          shape('ear1', 30, 24, 16, 10, { backgroundColor: p.body, transform: [{ rotate: '-24deg' }] }),
          shape('ear2', 74, 24, 16, 10, { backgroundColor: p.body, transform: [{ rotate: '24deg' }] }),
        ]}
        {kind === 'leopard' && [
          shape('ear1', 35, 14, 17, 17, { backgroundColor: p.body }),
          shape('ear2', 68, 14, 17, 17, { backgroundColor: p.body }),
          shape('ein1', 39, 18, 9, 9, { backgroundColor: p.inner }),
          shape('ein2', 72, 18, 9, 9, { backgroundColor: p.inner }),
        ]}

        {shape('head', 35, 18, 50, 46, { backgroundColor: p.body })}
        {kind === 'foal' && [
          shape('mane1', 51, 11, 18, 14, { backgroundColor: p.dark }),
          shape('mane2', 57, 7, 12, 12, { backgroundColor: p.dark }),
        ]}
        {kind === 'camel' && shape('tuft', 53, 15, 14, 9, { backgroundColor: p.belly })}
        {kind === 'leopard' &&
          [
            [41, 26, 6, 6],
            [73, 25, 5, 5],
            [59, 20, 4, 4],
          ].map(([x, y, w, h], i) => shape(`hspot${i}`, x, y, w, h, { backgroundColor: p.dark, opacity: 0.45 }))}

        {kind === 'leopard'
          ? [
              shape('muzzle', 48, 43, 24, 16, { backgroundColor: p.belly }),
              shape('nose', 56, 43, 8, 5, { backgroundColor: p.inner, borderRadius: 2 * u }),
            ]
          : [
              shape('muzzle', 44, 43, 32, 20, { backgroundColor: p.belly }),
              shape('nos1', 52, 48, 3, 3, { backgroundColor: p.dark }),
              shape('nos2', 65, 48, 3, 3, { backgroundColor: p.dark }),
            ]}

        <Face happy={happy} heavy={mood === 'sad'} u={u} box={box} dark={p.dark} />

        {/* What the pet wears as it grows. */}
        {st >= 2 && [
          shape('scarf', 38, 60, 44, 9, { backgroundColor: Colors.coral, borderRadius: 4 * u }),
          shape('scarfEnd', 68, 63, 9, 15, { backgroundColor: Colors.coral, borderRadius: 3 * u, transform: [{ rotate: '16deg' }] }),
          shape('orn1', 49, 63, 4, 4, { backgroundColor: Colors.gold }),
          shape('orn2', 58, 63, 4, 4, { backgroundColor: Colors.gold }),
        ]}
        {st >= 3 && [
          shape('uki1', 64, 0, 9, 18, { backgroundColor: '#FFFFFF', transform: [{ rotate: '18deg' }] }),
          shape('uki2', 70, 1, 8, 15, { backgroundColor: '#F3ECF7', transform: [{ rotate: '36deg' }] }),
          shape('uki3', 60, 3, 7, 13, { backgroundColor: '#FFFFFF', transform: [{ rotate: '-4deg' }] }),
          shape('ukiBead', 63, 15, 7, 7, { backgroundColor: Colors.gold }),
        ]}
      </Moving>

      {mood === 'revived' && <Float style={{ position: 'absolute', left: size * 0.06, top: size * 0.2 }} text="♥" size={size} color={Colors.accent} />}
      {happy && st >= 1 && (
        <Float style={{ position: 'absolute', right: size * 0.06, top: size * 0.12 }} text="✦" size={size} color={Colors.gold} />
      )}
      {st === 4 && <Text style={[styles.legend, { fontSize: size * 0.12, left: size * 0.08, top: size * 0.04 }]}>✦</Text>}
    </View>
  );
}

function Face({ happy, heavy, u, box, dark }: {
  happy: boolean;
  // The streak broke: brows up and tears on both sides.
  heavy: boolean;
  u: number;
  box: (x: number, y: number, w: number, h: number, s?: ViewStyle) => ViewStyle;
  dark: string;
}) {
  const line = 2.6 * u;
  if (happy)
    return (
      <>
        {/* ^ ^ and a wide smile */}
        <View style={box(45.5, 32, 10, 10, arc(line, dark, 'top'))} />
        <View style={box(65.5, 32, 10, 10, arc(line, dark, 'top'))} />
        <View style={box(38, 44, 9, 6, { backgroundColor: 'rgba(255, 143, 184, 0.55)' })} />
        <View style={box(73, 44, 9, 6, { backgroundColor: 'rgba(255, 143, 184, 0.55)' })} />
        <View style={box(53, 50, 14, 10, arc(line * 0.9, dark, 'bottom'))} />
      </>
    );
  return (
    <>
      {/* Shut eyes squeezed down, brows up in the middle, a wobbly frown and running tears. */}
      <View style={box(45.5, 30, 10, 10, arc(line, dark, 'bottom'))} />
      <View style={box(65.5, 30, 10, 10, arc(line, dark, 'bottom'))} />
      <View style={box(44, 27, 11, 2.5, { backgroundColor: dark, transform: [{ rotate: '-16deg' }] })} />
      <View style={box(65, 27, 11, 2.5, { backgroundColor: dark, transform: [{ rotate: '16deg' }] })} />
      <View style={box(54, 55, 12, 8, arc(line * 0.9, dark, 'top'))} />
      <Tear style={box(46, 40, 4.5, 7, { backgroundColor: Colors.sky, borderRadius: 2.5 * u })} delay={0} />
      <Tear style={box(70, 40, 4.5, 7, { backgroundColor: Colors.sky, borderRadius: 2.5 * u })} delay={900} />
      {heavy && <Tear style={box(43, 42, 4, 6, { backgroundColor: Colors.sky, borderRadius: 2 * u })} delay={450} />}
      {heavy && <Tear style={box(73, 42, 4, 6, { backgroundColor: Colors.sky, borderRadius: 2 * u })} delay={1350} />}
    </>
  );
}

// A circle with only one side's border coloured: an arc for eyes and mouths.
function arc(width: number, color: string, side: 'top' | 'bottom'): ViewStyle {
  return {
    borderWidth: width,
    borderColor: 'transparent',
    ...(side === 'top' ? { borderTopColor: color } : { borderBottomColor: color }),
  };
}

function Paw({ wave, style, children }: { wave: SharedValue<number>; style: ViewStyle; children: ReactNode }) {
  const animated = useAnimatedStyle(() => ({ transform: [{ rotate: `${-150 * wave.get()}deg` }] }));
  return <Animated.View style={[style, { transformOrigin: 'top' }, animated]}>{children}</Animated.View>;
}

// How the whole pet moves. Happy: little hops. Crying: shaking sobs and a slow sway. On top of that, a
// trick when one is asked for: a big jump, a wave of the paw, a full spin.
function Moving({ mood, u, trick, wave, style, children }: {
  mood: PetMood;
  u: number;
  trick?: { name: PetTrick; n: number } | null;
  wave: SharedValue<number>;
  style: ViewStyle;
  children: ReactNode;
}) {
  const happy = isHappy(mood);
  const t = useSharedValue(0);
  const enter = useSharedValue(mood === 'revived' ? 0.6 : 1);
  const jump = useSharedValue(0);
  const spin = useSharedValue(0);

  useEffect(() => {
    if (happy)
      t.set(
        withRepeat(
          withSequence(
            withTiming(1, { duration: 320, easing: Easing.out(Easing.quad) }),
            withTiming(0, { duration: 380, easing: Easing.in(Easing.quad) }),
            withTiming(0, { duration: 1400 }),
          ),
          -1,
        ),
      );
    else t.set(withRepeat(withTiming(1, { duration: 1300, easing: Easing.inOut(Easing.sin) }), -1, true));
    if (mood === 'revived') enter.set(withSpring(1, { damping: 7, stiffness: 160 }));
  }, [mood, happy, t, enter]);

  useEffect(() => {
    if (!trick) return;
    if (trick.name === 'jump')
      jump.set(
        withSequence(
          withTiming(1, { duration: 280, easing: Easing.out(Easing.quad) }),
          withTiming(0, { duration: 320, easing: Easing.bounce }),
        ),
      );
    if (trick.name === 'spin') {
      spin.set(0);
      spin.set(withTiming(1, { duration: 900, easing: Easing.inOut(Easing.cubic) }));
    }
    if (trick.name === 'wave')
      wave.set(
        withSequence(
          withTiming(1, { duration: 250 }),
          withRepeat(withSequence(withTiming(0.78, { duration: 160 }), withTiming(1, { duration: 160 })), 3),
          withDelay(100, withTiming(0, { duration: 300 })),
        ),
      );
    // A new `n` plays the trick again.
  }, [trick?.n, trick?.name, jump, spin, wave, trick]);

  const animated = useAnimatedStyle(() => {
    const v = t.get();
    const j = jump.get();
    const base = happy
      ? { y: -8 * u * v, rot: 0, s: 1 + 0.03 * v }
      : // Sobs: a quick little shake while swaying from side to side.
        { y: 1.5 * u * Math.sin(v * Math.PI * 6), rot: -4 + 8 * v, s: 1 };
    return {
      transform: [
        { translateY: base.y - 34 * u * j },
        { rotate: `${base.rot + 360 * spin.get()}deg` },
        { scale: enter.get() * base.s * (1 + 0.06 * j) },
      ],
    };
  });
  return <Animated.View style={[style, animated]}>{children}</Animated.View>;
}

// A tear that runs down and starts again.
function Tear({ style, delay }: { style: ViewStyle; delay: number }) {
  const t = useSharedValue(0);
  useEffect(() => {
    t.set(withDelay(delay, withRepeat(withTiming(1, { duration: 1600, easing: Easing.in(Easing.quad) }), -1)));
  }, [t, delay]);
  const animated = useAnimatedStyle(() => ({ opacity: 1 - t.get(), transform: [{ translateY: 14 * t.get() }] }));
  return <Animated.View style={[style, animated]} />;
}

// A little sign floating up beside the pet: a heart when it is back, a sparkle when it is happy.
function Float({ text, size, color, style }: { text: string; size: number; color: string; style: ViewStyle }) {
  const t = useSharedValue(0);
  useEffect(() => {
    t.set(withRepeat(withTiming(1, { duration: 2400, easing: Easing.out(Easing.quad) }), -1));
  }, [t]);
  const animated = useAnimatedStyle(() => ({
    opacity: Math.sin(Math.PI * t.get()),
    transform: [{ translateY: -size * 0.12 * t.get() }],
  }));
  return (
    <Animated.View style={[style, animated]} pointerEvents="none">
      <Text style={{ color, fontSize: size * 0.13, fontWeight: '700' }}>{text}</Text>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  legend: { position: 'absolute', color: Colors.gold },
});
