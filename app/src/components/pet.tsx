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

import type { PetExtraId, PetKind, PetMood, PetOutfit } from '@/api/types';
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
//
// The couple can dress it (pet extras): a hat, something round its neck, something on its face. What
// it wears in a slot takes the place of what it grew into there: a hat hides the үкі feather, a neck
// extra the scarf.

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
  wears,
}: {
  kind: PetKind;
  stage: number;
  mood: PetMood;
  size?: number;
  // A trick to play; a new `n` plays it again.
  trick?: { name: PetTrick; n: number } | null;
  wears?: PetOutfit | null;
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
        {st >= 2 && !wears?.neck && [
          shape('scarf', 38, 60, 44, 9, { backgroundColor: Colors.coral, borderRadius: 4 * u }),
          shape('scarfEnd', 68, 63, 9, 15, { backgroundColor: Colors.coral, borderRadius: 3 * u, transform: [{ rotate: '16deg' }] }),
          shape('orn1', 49, 63, 4, 4, { backgroundColor: Colors.gold }),
          shape('orn2', 58, 63, 4, 4, { backgroundColor: Colors.gold }),
        ]}
        {st >= 3 && !wears?.head && [
          shape('uki1', 64, 0, 9, 18, { backgroundColor: '#FFFFFF', transform: [{ rotate: '18deg' }] }),
          shape('uki2', 70, 1, 8, 15, { backgroundColor: '#F3ECF7', transform: [{ rotate: '36deg' }] }),
          shape('uki3', 60, 3, 7, 13, { backgroundColor: '#FFFFFF', transform: [{ rotate: '-4deg' }] }),
          shape('ukiBead', 63, 15, 7, 7, { backgroundColor: Colors.gold }),
        ]}
        {wears?.neck && <ExtraParts id={wears.neck} box={box} u={u} />}
        {wears?.face && <ExtraParts id={wears.face} box={box} u={u} />}
        {wears?.head && <ExtraParts id={wears.head} box={box} u={u} />}
      </Moving>

      {mood === 'revived' && <Float style={{ position: 'absolute', left: size * 0.06, top: size * 0.2 }} text="♥" size={size} color={Colors.accent} />}
      {happy && st >= 1 && (
        <Float style={{ position: 'absolute', right: size * 0.06, top: size * 0.12 }} text="✦" size={size} color={Colors.gold} />
      )}
      {st === 4 && <Text style={[styles.legend, { fontSize: size * 0.12, left: size * 0.08, top: size * 0.04 }]}>✦</Text>}
    </View>
  );
}

type Box = (x: number, y: number, w: number, h: number, s?: ViewStyle) => ViewStyle;

const INK = '#2A2230';
const RED = '#D23B57';

// Each extra on the pet's 120 grid, and the part of the grid it covers, for drawing it on its own.
const EXTRA_BOUNDS: Record<PetExtraId, [number, number, number, number]> = {
  tubeteika: [43, 7, 34, 18],
  flowers: [37, 10, 46, 22],
  kalpak: [40, -13, 40, 36],
  crown: [43, -1, 34, 21],
  saukele: [43, -33, 34, 64],
  bell: [40, 59, 40, 17],
  tumar: [41, 59, 38, 22],
  bow: [45, 56, 30, 16],
  glasses: [42, 27, 37, 17],
  sunglasses: [41, 27, 38, 14],
};

function ExtraParts({ id, box, u }: { id: PetExtraId; box: Box; u: number }) {
  const v = (key: string, x: number, y: number, w: number, h: number, style: ViewStyle) => (
    <View key={key} style={box(x, y, w, h, style)} />
  );
  switch (id) {
    case 'tubeteika':
      // A little embroidered skullcap with a gold band.
      return (
        <>
          {v('cap', 44, 8, 32, 16, { backgroundColor: '#4A2F86', borderRadius: 3 * u, borderTopLeftRadius: 16 * u, borderTopRightRadius: 16 * u })}
          {v('band', 43, 19, 34, 5, { backgroundColor: Colors.gold, borderRadius: 2 * u })}
          {v('o1', 50, 13, 4, 4, { backgroundColor: Colors.gold })}
          {v('o2', 58, 10.5, 4, 4, { backgroundColor: '#FFFFFF' })}
          {v('o3', 66, 13, 4, 4, { backgroundColor: Colors.gold })}
        </>
      );
    case 'flowers':
      // A crown of steppe tulips.
      return (
        <>
          {[
            [38, 21, RED],
            [46, 14, Colors.gold],
            [55.5, 11, Colors.accent],
            [65, 14, Colors.coral],
            [73, 21, RED],
          ].map(([x, y, c], i) => (
            <View key={`f${i}`}>
              {v('leaf', (x as number) + 4, (y as number) + 6, 6, 4, { backgroundColor: '#5FBF8A', transform: [{ rotate: '30deg' }] })}
              {v('petal', x as number, y as number, 10, 10, { backgroundColor: c as string })}
              {v('heart', (x as number) + 3.5, (y as number) + 3.5, 3, 3, { backgroundColor: '#FFF3C4' })}
            </View>
          ))}
        </>
      );
    case 'kalpak':
      // The white felt ақ қалпақ with its black brim turned up.
      return (
        <>
          {v('top', 46, -8, 28, 28, { backgroundColor: '#FFF8EE', borderRadius: 2 * u, borderTopLeftRadius: 14 * u, borderTopRightRadius: 14 * u })}
          {v('line', 59, -6, 2, 22, { backgroundColor: '#E8DCC8', borderRadius: 1 * u })}
          {v('tassel', 57, -13, 6, 7, { backgroundColor: INK })}
          {v('brim1', 40, 14, 20, 9, { backgroundColor: INK, borderRadius: 3 * u, transform: [{ rotate: '-10deg' }] })}
          {v('brim2', 60, 14, 20, 9, { backgroundColor: INK, borderRadius: 3 * u, transform: [{ rotate: '10deg' }] })}
          {v('ob1', 47, 17, 4, 3, { backgroundColor: Colors.gold })}
          {v('ob2', 69, 17, 4, 3, { backgroundColor: Colors.gold })}
        </>
      );
    case 'crown':
      return (
        <>
          {v('p1', 46, 5, 9, 9, { backgroundColor: Colors.gold, borderRadius: 1.5 * u, transform: [{ rotate: '45deg' }] })}
          {v('p2', 55.5, 1, 9, 9, { backgroundColor: Colors.gold, borderRadius: 1.5 * u, transform: [{ rotate: '45deg' }] })}
          {v('p3', 65, 5, 9, 9, { backgroundColor: Colors.gold, borderRadius: 1.5 * u, transform: [{ rotate: '45deg' }] })}
          {v('band', 44, 11, 32, 9, { backgroundColor: Colors.gold, borderRadius: 2 * u })}
          {v('g1', 49, 14, 4, 4, { backgroundColor: Colors.sky })}
          {v('g2', 58, 13.5, 4.5, 4.5, { backgroundColor: RED })}
          {v('g3', 67, 14, 4, 4, { backgroundColor: Colors.sky })}
        </>
      );
    case 'saukele':
      // The tall bridal headdress, red with gold, an үкі on top and pendants down the sides.
      return (
        <>
          {v('uki', 57, -33, 7, 12, { backgroundColor: '#FFFFFF', transform: [{ rotate: '12deg' }] })}
          {v('cone', 50, -24, 20, 42, { backgroundColor: RED, borderRadius: 3 * u, borderTopLeftRadius: 10 * u, borderTopRightRadius: 10 * u })}
          {v('b1', 51, -8, 18, 3, { backgroundColor: Colors.gold, borderRadius: 1 * u })}
          {v('b2', 49, 12, 22, 6, { backgroundColor: Colors.gold, borderRadius: 2 * u })}
          {v('d1', 58, -18, 4, 4, { backgroundColor: Colors.gold })}
          {v('d2', 58, 1, 4, 4, { backgroundColor: '#FFFFFF' })}
          {v('s1', 44, 16, 3, 15, { backgroundColor: Colors.gold, borderRadius: 1.5 * u })}
          {v('s2', 73, 16, 3, 15, { backgroundColor: Colors.gold, borderRadius: 1.5 * u })}
        </>
      );
    case 'bell':
      return (
        <>
          {v('ribbon', 40, 59, 40, 6, { backgroundColor: RED, borderRadius: 3 * u })}
          {v('bell', 55, 63, 10, 10, { backgroundColor: Colors.gold })}
          {v('shine', 57, 65, 3, 3, { backgroundColor: '#FFF3C4' })}
          {v('clapper', 58.5, 71.5, 3, 3, { backgroundColor: '#8A6239' })}
        </>
      );
    case 'tumar':
      // A triangular amulet on a cord, worn for luck.
      return (
        <>
          {v('cord', 41, 59, 38, 3, { backgroundColor: '#5E3721', borderRadius: 1.5 * u })}
          <View
            key="tri"
            style={box(53, 60, 14, 14, {
              width: 0,
              height: 0,
              borderRadius: 0,
              borderLeftWidth: 7 * u,
              borderRightWidth: 7 * u,
              borderTopWidth: 14 * u,
              borderLeftColor: 'transparent',
              borderRightColor: 'transparent',
              borderTopColor: Colors.gold,
            })}
          />
          {v('gem', 58, 63, 4, 4, { backgroundColor: RED })}
          {v('bead1', 46, 60, 3, 3, { backgroundColor: Colors.sky })}
          {v('bead2', 71, 60, 3, 3, { backgroundColor: Colors.sky })}
        </>
      );
    case 'bow':
      return (
        <>
          {v('l', 46, 58, 14, 11, { backgroundColor: Colors.accent, borderRadius: 4 * u, transform: [{ rotate: '-18deg' }] })}
          {v('r', 60, 58, 14, 11, { backgroundColor: Colors.accent, borderRadius: 4 * u, transform: [{ rotate: '18deg' }] })}
          {v('knot', 56.5, 59.5, 7, 8, { backgroundColor: '#EE74A2', borderRadius: 3 * u })}
          {v('dot1', 50, 61, 2.5, 2.5, { backgroundColor: '#FFFFFF' })}
          {v('dot2', 67, 61, 2.5, 2.5, { backgroundColor: '#FFFFFF' })}
        </>
      );
    case 'glasses':
      return (
        <>
          {v('l', 43, 28, 15, 15, { borderWidth: 2.2 * u, borderColor: INK })}
          {v('r', 62.5, 28, 15, 15, { borderWidth: 2.2 * u, borderColor: INK })}
          {v('bridge', 57.5, 34, 5.5, 2, { backgroundColor: INK, borderRadius: 1 * u })}
          {v('g1', 46, 31, 3, 3, { backgroundColor: 'rgba(255, 255, 255, 0.7)' })}
          {v('g2', 65.5, 31, 3, 3, { backgroundColor: 'rgba(255, 255, 255, 0.7)' })}
        </>
      );
    case 'sunglasses':
      return (
        <>
          {v('l', 42, 28, 17, 12, { backgroundColor: '#1E1A26', borderRadius: 5 * u })}
          {v('r', 61, 28, 17, 12, { backgroundColor: '#1E1A26', borderRadius: 5 * u })}
          {v('bridge', 58, 31, 4, 2, { backgroundColor: '#1E1A26', borderRadius: 1 * u })}
          {v('g1', 45, 30, 6, 2.5, { backgroundColor: 'rgba(255, 255, 255, 0.55)' })}
          {v('g2', 64, 30, 6, 2.5, { backgroundColor: 'rgba(255, 255, 255, 0.55)' })}
        </>
      );
  }
}

// One extra on its own, for the wardrobe's tiles.
export function PetExtraIcon({ id, size = 56 }: { id: PetExtraId; size?: number }) {
  const [bx, by, bw, bh] = EXTRA_BOUNDS[id];
  const u = (size * 0.82) / Math.max(bw, bh);
  const ox = (size - bw * u) / 2 - bx * u;
  const oy = (size - bh * u) / 2 - by * u;
  const box: Box = (x, y, w, h, style = {}) => ({
    position: 'absolute',
    left: ox + x * u,
    top: oy + y * u,
    width: w * u,
    height: h * u,
    borderRadius: (Math.min(w, h) / 2) * u,
    ...style,
  });
  return (
    <View style={{ width: size, height: size }} pointerEvents="none">
      <ExtraParts id={id} box={box} u={u} />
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
