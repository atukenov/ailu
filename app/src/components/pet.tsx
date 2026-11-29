import { useEffect, type ReactNode } from 'react';
import { StyleSheet, Text, View, type ViewStyle } from 'react-native';
import Animated, {
  Easing,
  useAnimatedStyle,
  useSharedValue,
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
// golden glow as a legend. Its face and motion follow its mood.

type Palette = { body: string; belly: string; dark: string; inner: string };

const PALETTES: Record<PetKind, Palette> = {
  foal: { body: '#C98B5A', belly: '#EDC49A', dark: '#5E3721', inner: '#F2A7A0' },
  camel: { body: '#E2BE86', belly: '#F5E2BD', dark: '#8A6239', inner: '#F2B7A0' },
  leopard: { body: '#E7ECF1', belly: '#FFFFFF', dark: '#5F6976', inner: '#F6B3C4' },
};

// A newborn is a little over half the size of a legend.
const STAGE_SCALE = [0.6, 0.7, 0.8, 0.9, 1];

export function PetFigure({ kind, stage, mood, size = 120 }: { kind: PetKind; stage: number; mood: PetMood; size?: number }) {
  const st = Math.max(0, Math.min(4, stage));
  const inner = size * STAGE_SCALE[st];
  const u = inner / 120;
  const p = PALETTES[kind];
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
    <View style={{ width: size, height: size }}>
      {st === 4 && <Halo size={size * 0.8} color={Colors.gold} strength={1.4} />}
      <Moving mood={mood} u={u} style={{ position: 'absolute', left: (size - inner) / 2, top: size - inner, width: inner, height: inner }}>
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
        {shape('leg2', 68, 92, 13, 18, { backgroundColor: p.body, borderRadius: 6 * u })}
        {kind === 'leopard'
          ? [shape('paw1', 38, 104, 15, 7, { backgroundColor: p.belly }), shape('paw2', 67, 104, 15, 7, { backgroundColor: p.belly })]
          : [
              shape('hoof1', 39, 105, 13, 5, { backgroundColor: p.dark, borderRadius: 2 * u }),
              shape('hoof2', 68, 105, 13, 5, { backgroundColor: p.dark, borderRadius: 2 * u }),
            ]}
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

        <Face mood={mood} u={u} box={box} dark={p.dark} />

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

      {mood === 'asleep' && <Float style={{ position: 'absolute', right: size * 0.08, top: size * 0.1 }} text="z z" size={size} />}
      {mood === 'revived' && <Float style={{ position: 'absolute', left: size * 0.06, top: size * 0.2 }} text="♥" size={size} color={Colors.accent} />}
      {(mood === 'revived' || mood === 'happy') && st >= 1 && (
        <Float style={{ position: 'absolute', right: size * 0.06, top: size * 0.12 }} text="✦" size={size} color={Colors.gold} />
      )}
      {st === 4 && <Text style={[styles.legend, { fontSize: size * 0.12, left: size * 0.08, top: size * 0.04 }]}>✦</Text>}
    </View>
  );
}

function Face({ mood, u, box, dark }: {
  mood: PetMood;
  u: number;
  box: (x: number, y: number, w: number, h: number, s?: ViewStyle) => ViewStyle;
  dark: string;
}) {
  const line = 2.6 * u;
  const eyes: ReactNode[] = [];
  for (const [i, x] of [45.5, 65.5].entries()) {
    if (mood === 'happy') {
      // ^ ^
      eyes.push(<View key={i} style={box(x, 32, 10, 10, arc(line, dark, 'top'))} />);
    } else if (mood === 'asleep') {
      // ‿ ‿
      eyes.push(<View key={i} style={box(x, 30, 10, 10, arc(line, dark, 'bottom'))} />);
    } else {
      eyes.push(
        <View key={i} style={box(x + 0.5, 33, 9, 10, { backgroundColor: dark })}>
          <View style={box(1.5, 1.5, 3.5, 3.5, { backgroundColor: '#FFFFFF' })} />
        </View>,
      );
    }
  }
  return (
    <>
      {eyes}
      {mood === 'sad' && [
        <View key="b1" style={box(44, 28, 11, 2.5, { backgroundColor: dark, transform: [{ rotate: '-16deg' }] })} />,
        <View key="b2" style={box(65, 28, 11, 2.5, { backgroundColor: dark, transform: [{ rotate: '16deg' }] })} />,
        <Tear key="tear" style={box(46, 44, 4.5, 7, { backgroundColor: Colors.sky, borderRadius: 2.5 * u })} />,
      ]}
      {mood !== 'sad' && mood !== 'asleep' && [
        <View key="c1" style={box(38, 44, 9, 6, { backgroundColor: 'rgba(255, 143, 184, 0.55)' })} />,
        <View key="c2" style={box(73, 44, 9, 6, { backgroundColor: 'rgba(255, 143, 184, 0.55)' })} />,
      ]}
      {mood === 'sad' ? (
        <View style={box(54, 55, 12, 8, arc(line * 0.9, dark, 'top'))} />
      ) : mood === 'asleep' ? (
        <View style={box(57, 56, 6, 2, { backgroundColor: dark })} />
      ) : (
        <View style={box(mood === 'waiting' ? 56 : 53, 50, mood === 'waiting' ? 8 : 14, mood === 'waiting' ? 7 : 10, arc(line * 0.9, dark, 'bottom'))} />
      )}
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

// How the whole pet moves: hops when happy, breathes while waiting or asleep, sways slowly when sad,
// and springs up when it has just been brought back.
function Moving({ mood, u, style, children }: { mood: PetMood; u: number; style: ViewStyle; children: ReactNode }) {
  const t = useSharedValue(0);
  const enter = useSharedValue(mood === 'revived' ? 0.6 : 1);
  useEffect(() => {
    const ease = Easing.inOut(Easing.sin);
    if (mood === 'happy' || mood === 'revived')
      t.set(withRepeat(withSequence(withTiming(1, { duration: 320, easing: Easing.out(Easing.quad) }), withTiming(0, { duration: 380, easing: Easing.in(Easing.quad) }), withTiming(0, { duration: 900 })), -1));
    else t.set(withRepeat(withTiming(1, { duration: mood === 'sad' ? 2600 : 2000, easing: ease }), -1, true));
    if (mood === 'revived') enter.set(withSpring(1, { damping: 7, stiffness: 160 }));
  }, [mood, t, enter]);

  const animated = useAnimatedStyle(() => {
    const v = t.get();
    if (mood === 'happy' || mood === 'revived')
      return { transform: [{ translateY: -10 * u * v }, { scale: enter.get() * (1 + 0.03 * v) }] };
    if (mood === 'sad') return { opacity: 0.86, transform: [{ translateY: 2 * u }, { rotate: `${-3 + 6 * v}deg` }] };
    return { transform: [{ scale: 0.98 + 0.035 * v }] };
  });
  return <Animated.View style={[style, animated]}>{children}</Animated.View>;
}

// A tear that slowly runs down and starts again.
function Tear({ style }: { style: ViewStyle }) {
  const t = useSharedValue(0);
  useEffect(() => {
    t.set(withRepeat(withTiming(1, { duration: 1800, easing: Easing.in(Easing.quad) }), -1));
  }, [t]);
  const animated = useAnimatedStyle(() => ({ opacity: 1 - t.get(), transform: [{ translateY: 8 * t.get() }] }));
  return <Animated.View style={[style, animated]} />;
}

// A little sign floating up beside the pet: "z z" when asleep, a heart when it is back, a sparkle.
function Float({ text, size, color = Colors.textMuted, style }: { text: string; size: number; color?: string; style: ViewStyle }) {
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
