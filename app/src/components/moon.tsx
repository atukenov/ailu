import { LinearGradient } from 'expo-linear-gradient';
import { useEffect, useId, useMemo } from 'react';
import { StyleSheet, View } from 'react-native';
import Animated, {
  Easing,
  useAnimatedProps,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withDelay,
  withRepeat,
  withSequence,
  withTiming,
} from 'react-native-reanimated';
import Svg, { Circle, Defs, G, Path, RadialGradient, Stop } from 'react-native-svg';

const AnimatedCircle = Animated.createAnimatedComponent(Circle);

// Each phase has its own light: the first meeting is a cool silver moon, and it warms phase by phase
// through lavender, pearl and champagne into the gold of the full moon and the supermoon.
export type MoonPalette = { lit: string; mid: string; edge: string; glow: string; crater: string };
export const MOON_PALETTES: MoonPalette[] = [
  { lit: '#F2F6FF', mid: '#C9D5EE', edge: '#7D90B6', glow: '#9DB8FF', crater: '#6A7BA0' },
  { lit: '#F5F0FF', mid: '#D6CAF2', edge: '#8C7EBC', glow: '#B9A2FF', crater: '#786AA6' },
  { lit: '#FFF2F7', mid: '#F2CCDD', edge: '#B98AA4', glow: '#FF9EC7', crater: '#A5748E' },
  { lit: '#FFF7E6', mid: '#F5DEB2', edge: '#C69C63', glow: '#FFCF8A', crater: '#AD8453' },
  { lit: '#FFF9DE', mid: '#FFE29A', edge: '#D9A441', glow: '#FFD27A', crater: '#BC862E' },
  { lit: '#FFFEF6', mid: '#FFE9B0', edge: '#E8B04E', glow: '#FFC870', crater: '#C98E34' },
];
const GOLD = 4;
const SUPER = 5;

// Soft seas and a few craters, in moon radii from the centre. Drawn on the whole disc; the shadow
// lies over them, so the dark side still shows a faint earthshine of the same face.
const SEAS = [
  [-0.22, -0.18, 0.4, 0.16],
  [0.3, 0.3, 0.3, 0.12],
  [0.36, -0.36, 0.22, 0.12],
  [-0.42, 0.4, 0.2, 0.1],
] as const;
const CRATERS = [
  [-0.38, -0.32, 0.15],
  [0.24, -0.5, 0.1],
  [0.44, 0.12, 0.14],
  [-0.08, 0.38, 0.12],
  [0.08, -0.04, 0.07],
  [-0.6, 0.12, 0.08],
  [0.64, -0.22, 0.06],
  [0.2, 0.62, 0.07],
  [-0.3, 0.7, 0.05],
] as const;

// The night side of a moon lit from the right (as a waxing moon looks from Kazakhstan) by `lit`,
// the lit share of the disc: the left limb, then back up along the terminator, an ellipse whose
// width follows the phase.
function shadowPath(cx: number, cy: number, r: number, lit: number) {
  const rx = Math.max(0.01, r * Math.abs(1 - 2 * lit));
  const sweep = lit < 0.5 ? 0 : 1;
  return `M ${cx} ${cy - r} A ${r} ${r} 0 0 0 ${cx} ${cy + r} A ${rx} ${r} 0 0 ${sweep} ${cx} ${cy - r} Z`;
}

/**
 * The couple's moon: a real moon face with seas and craters, its shadow curving with the phase,
 * a breathing glow in the phase's colour, and, on Today, a thin ring that fills toward the next phase.
 * `fill` is the lit share of the disc (0..1). Glow and rays are drawn in a box larger than `size`
 * that spills outside it, so the moon sits in the layout at exactly `size`.
 */
export function Moon({
  fill,
  size = 96,
  glow = false,
  phase,
  ring,
}: {
  fill: number;
  size?: number;
  glow?: boolean;
  phase?: number;
  ring?: number;
}) {
  const lit = Math.max(0, Math.min(1, fill));
  const palette = MOON_PALETTES[phase ?? GOLD] ?? MOON_PALETTES[GOLD];
  const isSuper = phase === SUPER || (phase === undefined && glow);
  const id = useId().replace(/[^a-zA-Z0-9]/g, '');
  const c = size / 2;
  const r = ring === undefined ? size * 0.47 : size * 0.39;
  const ringR = size * 0.475;
  const reduced = useReducedMotion();

  const shadows = useMemo(
    () =>
      lit >= 0.995
        ? []
        : // A soft terminator: seven shadows a little apart, so the edge of the light fades over the face.
          [-0.06, -0.04, -0.02, 0, 0.02, 0.04, 0.06].map((d) => ({ d: shadowPath(c, c, r, Math.max(0, Math.min(1, lit + d))), o: 0.14 })),
    [c, r, lit],
  );

  // The ring fills from where it was to the couple's progress.
  const circumference = 2 * Math.PI * ringR;
  const progress = useSharedValue(0);
  useEffect(() => {
    if (ring === undefined) return;
    const target = Math.max(0, Math.min(1, ring));
    progress.set(reduced ? target : withTiming(target, { duration: 1400, easing: Easing.out(Easing.cubic) }));
  }, [ring, progress, reduced]);
  const ringProps = useAnimatedProps(() => ({ strokeDashoffset: circumference * (1 - progress.get()) }));
  const beadProps = useAnimatedProps(() => {
    const a = -Math.PI / 2 + 2 * Math.PI * progress.get();
    return { cx: c + ringR * Math.cos(a), cy: c + ringR * Math.sin(a) };
  });

  const outer = size * (isSuper ? 2 : 1.7);
  const off = (outer - size) / 2;

  return (
    <View style={{ width: size, height: size }} accessibilityRole="image" accessibilityLabel={`${Math.round(lit * 100)}%`}>
      <Breath style={[styles.spill, { left: -off, top: -off, width: outer, height: outer }]} still={reduced}>
        <Svg width={outer} height={outer}>
          <Defs>
            <RadialGradient id={`g${id}`} cx="50%" cy="50%" r="50%">
              <Stop offset="0.25" stopColor={palette.glow} stopOpacity={isSuper ? 0.75 : 0.5} />
              <Stop offset="0.55" stopColor={palette.glow} stopOpacity={isSuper ? 0.28 : 0.16} />
              <Stop offset="1" stopColor={palette.glow} stopOpacity={0} />
            </RadialGradient>
          </Defs>
          <Circle cx={outer / 2} cy={outer / 2} r={outer / 2} fill={`url(#g${id})`} />
        </Svg>
      </Breath>
      {isSuper && <Rays size={outer} off={off} color={palette.glow} still={reduced} />}
      <Svg width={size} height={size}>
        <Defs>
          <RadialGradient id={`m${id}`} cx="62%" cy="36%" r="72%">
            <Stop offset="0" stopColor={palette.lit} />
            <Stop offset="0.55" stopColor={palette.mid} />
            <Stop offset="1" stopColor={palette.edge} />
          </RadialGradient>
        </Defs>
        {ring !== undefined && (
          <G>
            <Circle cx={c} cy={c} r={ringR} stroke="rgba(255, 255, 255, 0.12)" strokeWidth={size * 0.03} fill="none" />
            <AnimatedCircle
              cx={c}
              cy={c}
              r={ringR}
              stroke={palette.glow}
              strokeWidth={size * 0.03}
              strokeLinecap="round"
              fill="none"
              strokeDasharray={`${circumference} ${circumference}`}
              transform={`rotate(-90 ${c} ${c})`}
              animatedProps={ringProps}
            />
            <AnimatedCircle r={size * 0.04} fill={palette.lit} animatedProps={beadProps} />
          </G>
        )}
        <Circle cx={c} cy={c} r={r} fill={`url(#m${id})`} />
        {SEAS.map(([x, y, rr, o], i) => (
          <Circle key={`s${i}`} cx={c + x * r} cy={c + y * r} r={rr * r} fill={palette.crater} opacity={o} />
        ))}
        {CRATERS.map(([x, y, rr], i) => (
          <G key={`c${i}`}>
            <Circle cx={c + x * r} cy={c + y * r} r={rr * r} fill={palette.crater} opacity={0.28} />
            <Circle cx={c + (x + rr * 0.25) * r} cy={c + (y + rr * 0.2) * r} r={rr * r * 0.7} fill={palette.lit} opacity={0.3} />
          </G>
        ))}
        {shadows.map((s, i) => (
          <Path key={i} d={s.d} fill="#130E26" opacity={s.o} />
        ))}
        <Circle cx={c} cy={c} r={r - 0.5} stroke={palette.glow} strokeOpacity={0.45} strokeWidth={1} fill="none" />
      </Svg>
    </View>
  );
}

// The glow breathes slowly; with "reduce motion" on it just stays.
function Breath({ children, style, still }: { children: React.ReactNode; style: object; still: boolean }) {
  const t = useSharedValue(0);
  useEffect(() => {
    if (!still) t.set(withRepeat(withTiming(1, { duration: 2600, easing: Easing.inOut(Easing.sin) }), -1, true));
  }, [t, still]);
  const animated = useAnimatedStyle(() => ({ opacity: 0.7 + 0.3 * t.get(), transform: [{ scale: 0.94 + 0.08 * t.get() }] }));
  return (
    <Animated.View pointerEvents="none" style={[style, animated]}>
      {children}
    </Animated.View>
  );
}

// The supermoon's corona: soft rays turning very slowly.
function Rays({ size, off, color, still }: { size: number; off: number; color: string; still: boolean }) {
  const turn = useSharedValue(0);
  useEffect(() => {
    if (!still) turn.set(withRepeat(withTiming(360, { duration: 60000, easing: Easing.linear }), -1, false));
  }, [turn, still]);
  const animated = useAnimatedStyle(() => ({ transform: [{ rotate: `${turn.get()}deg` }] }));
  const c = size / 2;
  const rays = Array.from({ length: 20 }, (_, i) => {
    const a = (i / 20) * Math.PI * 2;
    const inner = size * 0.3;
    const outer = size * (i % 2 ? 0.36 : 0.41);
    return `M ${c + inner * Math.cos(a)} ${c + inner * Math.sin(a)} L ${c + outer * Math.cos(a)} ${c + outer * Math.sin(a)}`;
  });
  return (
    <Animated.View pointerEvents="none" style={[styles.spill, { left: -off, top: -off, width: size, height: size }, animated]}>
      <Svg width={size} height={size}>
        {rays.map((d, i) => (
          <Path key={i} d={d} stroke={color} strokeOpacity={0.3} strokeWidth={size * 0.008} strokeLinecap="round" />
        ))}
      </Svg>
    </Animated.View>
  );
}

// A few stars that twinkle behind a card's content. Positions are fixed so the sky looks the same
// every day; with "reduce motion" on they simply shine.
// Kept to the strip above the names and the gap between the name and the нұр, clear of the text.
const STARS = [
  [0.3, 0.035, 1.6],
  [0.43, 0.06, 1.1],
  [0.52, 0.025, 1.4],
  [0.64, 0.05, 1.2],
  [0.78, 0.03, 1.7],
  [0.9, 0.06, 1.1],
  [0.05, 0.5, 1.1],
] as const;

// The card's night: a wash of the phase's light from the moon's corner fading into deep sky, and the stars.
export function StarField({ color = '#FFFFFF', glow }: { color?: string; glow?: string }) {
  return (
    <View pointerEvents="none" style={StyleSheet.absoluteFill} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      {glow && (
        <LinearGradient
          colors={[`${glow}38`, 'rgba(18, 12, 38, 0.35)', 'rgba(18, 12, 38, 0.55)']}
          locations={[0, 0.45, 1]}
          start={{ x: 0, y: 0 }}
          end={{ x: 0.9, y: 1 }}
          style={StyleSheet.absoluteFill}
        />
      )}
      {STARS.map(([x, y, s], i) => (
        <Star key={i} x={x} y={y} size={s} delay={i * 370} color={color} />
      ))}
    </View>
  );
}

function Star({ x, y, size, delay, color }: { x: number; y: number; size: number; delay: number; color: string }) {
  const reduced = useReducedMotion();
  const o = useSharedValue(0.5);
  useEffect(() => {
    if (reduced) return;
    const d = 1400 + (delay % 900);
    o.set(
      withDelay(
        delay,
        withRepeat(withSequence(withTiming(1, { duration: d }), withTiming(0.15, { duration: d })), -1, false),
      ),
    );
  }, [o, delay, reduced]);
  const animated = useAnimatedStyle(() => ({ opacity: o.get() }));
  return (
    <Animated.View
      style={[
        {
          position: 'absolute',
          left: `${x * 100}%`,
          top: `${y * 100}%`,
          width: size * 2,
          height: size * 2,
          borderRadius: size,
          backgroundColor: color,
          shadowColor: color,
          shadowOpacity: 0.9,
          shadowRadius: size * 2,
          shadowOffset: { width: 0, height: 0 },
        },
        animated,
      ]}
    />
  );
}

// A short burst of sparks from the moon when the couple reaches a new phase. Sparks fly out with
// transforms only (no entering/exiting animations), then fade.
export function MoonBurst({ size, color, play }: { size: number; color: string; play: boolean }) {
  const reduced = useReducedMotion();
  const t = useSharedValue(0);
  useEffect(() => {
    if (play && !reduced) t.set(withDelay(500, withTiming(1, { duration: 1600, easing: Easing.out(Easing.cubic) })));
  }, [play, t, reduced]);
  if (!play || reduced) return null;
  return (
    <View pointerEvents="none" style={[styles.spill, { left: 0, top: 0, width: size, height: size }]}>
      {Array.from({ length: 14 }, (_, i) => (
        <Spark key={i} i={i} t={t} size={size} color={color} />
      ))}
    </View>
  );
}

function Spark({ i, t, size, color }: { i: number; t: ReturnType<typeof useSharedValue<number>>; size: number; color: string }) {
  const a = (i / 14) * Math.PI * 2 + (i % 2) * 0.2;
  const dist = size * (i % 3 === 0 ? 1.35 : 1.0);
  const dot = i % 3 === 0 ? 7 : 5;
  const rim = size * 0.4;
  const animated = useAnimatedStyle(() => {
    const v = t.get();
    return {
      opacity: v === 0 ? 0 : v < 0.15 ? v / 0.15 : 1 - (v - 0.15) / 0.85,
      transform: [{ translateX: Math.cos(a) * (rim + (dist - rim) * v) }, { translateY: Math.sin(a) * (rim + (dist - rim) * v) }, { scale: 1 - 0.5 * v }],
    };
  });
  return (
    <Animated.View
      style={[
        {
          position: 'absolute',
          left: size / 2 - dot / 2,
          top: size / 2 - dot / 2,
          width: dot,
          height: dot,
          borderRadius: dot / 2,
          backgroundColor: i % 4 === 0 ? '#FFFFFF' : color,
        },
        animated,
      ]}
    />
  );
}

const styles = StyleSheet.create({
  spill: { position: 'absolute' },
});
