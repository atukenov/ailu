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
import { Halo, useCalm } from '@/components/motion';
import { Colors } from '@/constants/theme';

// The couple's pet, drawn from plain rounded views like the moon, so it looks the same everywhere and
// needs no image files. Everything is laid out on a 120 × 120 grid and scaled. It grows with the
// streak's stage, and not only in size: each stage has its own build (see BUILDS) and its own details,
// from a big-eyed newborn with a fluffy top to a grown animal with a long mane, two humps or rosettes.
// It wears more as it grows too: a scarf from "young", an үкі feather from "grown", gold touches and a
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

// How the pet is built at each stage, not just how big it is (Lev, 2026-11-30). A newborn is nearly
// all head on a little round body and stubby legs; with every stage the head gets smaller next to a
// longer body, the legs get longer, a neck shows, and the body moves back behind the head the way a
// grown animal stands. Numbers are on the 120 grid:
//   hs       head scale (the head is drawn at 50 × 46 and scaled by this)
//   headDx   how far the head sits left of the middle
//   bodyW/H  the body's size, bodyDx how far right of the middle it sits
//   bodyBottom  where the body ends; the legs run from there to the ground at 110
//   leg      leg width
//   overlap  how far the head comes down over the body (negative: a neck shows in the gap)
type Build = { hs: number; headDx: number; bodyW: number; bodyH: number; bodyDx: number; bodyBottom: number; leg: number; overlap: number };
const BUILDS: Build[] = [
  { hs: 1.14, headDx: 0, bodyW: 44, bodyH: 30, bodyDx: 2, bodyBottom: 104, leg: 11, overlap: 8 },
  { hs: 1.04, headDx: 0, bodyW: 50, bodyH: 32, bodyDx: 3, bodyBottom: 101, leg: 12, overlap: 6 },
  { hs: 0.94, headDx: -2, bodyW: 56, bodyH: 34, bodyDx: 5, bodyBottom: 97, leg: 12.5, overlap: 3 },
  { hs: 0.84, headDx: -5, bodyW: 60, bodyH: 35, bodyDx: 8, bodyBottom: 92, leg: 13, overlap: -3 },
  { hs: 0.84, headDx: -5, bodyW: 62, bodyH: 37, bodyDx: 8, bodyBottom: 92, leg: 13.5, overlap: -2 },
];
const GROUND = 110;

// Young pets are paler and fluffier; a snow leopard cub is greyer than the adult.
const YOUNG: Record<PetKind, Partial<Palette>> = {
  foal: { body: '#D8A273', belly: '#F5D9B6' },
  camel: { body: '#EDD3A6', belly: '#FBEED6' },
  leopard: { body: '#CBD3DC', belly: '#EEF2F6', dark: '#4A5361' },
};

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
  const p = st <= 1 ? { ...PALETTES[kind], ...YOUNG[kind] } : PALETTES[kind];
  const legend = st === 4;
  const hoof = legend ? Colors.gold : p.dark;
  const happy = isHappy(mood);
  const wave = useSharedValue(0);

  // The body's frame.
  const b = BUILDS[st];
  const camelNeck = kind === 'camel' && st >= 2 ? 4 : 0;
  const bodyTop = b.bodyBottom - b.bodyH;
  const bx = 60 + b.bodyDx - b.bodyW / 2;
  const bRight = bx + b.bodyW;
  const headTop = bodyTop + b.overlap - camelNeck - 46 * b.hs;
  const headBottom = headTop + 46 * b.hs;
  const legTop = b.bodyBottom - 14;
  const legH = GROUND - legTop;

  const box = (x: number, y: number, w: number, h: number, style: ViewStyle = {}): ViewStyle => ({
    position: 'absolute',
    left: x * u,
    top: y * u,
    width: w * u,
    height: h * u,
    borderRadius: (Math.min(w, h) / 2) * u,
    ...style,
  });
  // The head and everything on it (face, ears, hats) keep their original 120-grid coordinates, with
  // the head's top at 18 and its middle at 60, and are moved and scaled to this stage's head.
  const hu = u * b.hs;
  const hbox: Box = (x, y, w, h, style = {}) =>
    box(60 + b.headDx + (x - 60) * b.hs, headTop + (y - 18) * b.hs, w * b.hs, h * b.hs, style);
  const shape = (key: string, x: number, y: number, w: number, h: number, style: ViewStyle = {}) => (
    <View key={key} style={box(x, y, w, h, style)} />
  );
  const hshape = (key: string, x: number, y: number, w: number, h: number, style: ViewStyle = {}) => (
    <View key={key} style={hbox(x, y, w, h, style)} />
  );

  const leg1x = bx + b.bodyW * 0.15;
  const leg2x = bx + b.bodyW * 0.63;
  const bodyPart = (fx: number, fy: number) => [bx + b.bodyW * fx, bodyTop + b.bodyH * fy] as const;

  return (
    // A drawing: whoever shows it says in words what it is (the pet's name and mood).
    <View style={{ width: size, height: size }} pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      {legend && <Halo size={size * 0.8} color={Colors.gold} strength={1.4} />}
      <Moving
        mood={mood}
        u={u}
        trick={trick}
        wave={wave}
        style={{ position: 'absolute', left: (size - inner) / 2, top: size - inner, width: inner, height: inner }}>
        {shape('shadow', bx, GROUND - 2, b.bodyW, 8, { backgroundColor: 'rgba(0, 0, 0, 0.28)' })}

        {/* Behind the body: tails, the camel's humps, a grown foal's mane. */}
        {kind === 'foal' && (
          <FoalTail st={st} x={bRight - 12} y={bodyTop + 4} box={box} u={u} color={p.dark} />
        )}
        {kind === 'camel' && [
          shape('tail', bRight - 4, bodyTop + 8, 7, 10 + 2.5 * st, { backgroundColor: p.body, transform: [{ rotate: '22deg' }] }),
          shape('tailTip', bRight + 0.5 + 0.6 * st, bodyTop + 14 + 2.4 * st, 7, 7, { backgroundColor: p.dark }),
        ]}
        {kind === 'leopard' && <LeopardTail st={st} x={bRight} y={bodyTop} box={box} u={u} color={p.body} />}
        {kind === 'camel' && <CamelHumps st={st} bx={bx} w={b.bodyW} top={bodyTop} box={box} p={p} />}
        {kind === 'foal' && st >= 3 &&
          [
            [80, 20, 11, 16],
            [83, 32, 10, 16],
            [83, 45, 9, 15],
            ...(legend ? [[82, 57, 9, 13]] : []),
          ].map(([x, y, w, h], i) => hshape(`bmane${i}`, x, y, w, h, { backgroundColor: p.dark, transform: [{ rotate: '-12deg' }] }))}

        {/* A neck shows once the head no longer sits on the body. */}
        {b.overlap - camelNeck < 0 &&
          shape('neck', 60 + b.headDx - 11 * b.hs, headBottom - 12, 22 * b.hs, bodyTop - headBottom + 22, {
            backgroundColor: p.body,
            borderRadius: 8 * u,
          })}

        {shape('body', bx, bodyTop, b.bodyW, b.bodyH, { backgroundColor: p.body })}
        {(() => {
          const w = b.bodyW * 0.53;
          const h = b.bodyH * 0.6;
          return shape('belly', 60 + b.bodyDx - w / 2 - 2, b.bodyBottom - 4 - h, w, h, { backgroundColor: p.belly });
        })()}
        {kind === 'camel' && st >= 3 && (
          // A Bactrian camel's shaggy winter coat on the front of the neck.
          <>
            {[0, 1, 2].map((i) =>
              shape(`shag${i}`, 60 + b.headDx - 8 + i * 5, headBottom - 4 + i * 3, 9, 12, { backgroundColor: p.dark, opacity: 0.55 }),
            )}
          </>
        )}
        {shape('leg1', leg1x, legTop, b.leg, legH, { backgroundColor: p.body, borderRadius: 6 * u })}
        {kind === 'leopard'
          ? shape('paw1', leg1x - 1, GROUND - 6, b.leg + 2, 7, { backgroundColor: legend ? Colors.gold : p.belly })
          : shape('hoof1', leg1x, GROUND - 5, b.leg, 5, { backgroundColor: hoof, borderRadius: 2 * u })}
        {/* The paw it waves with: it swings up from the shoulder. */}
        <Paw wave={wave} style={box(leg2x, legTop - 12, b.leg, legH + 12, { borderRadius: 6 * u })}>
          <View style={box(0, 12, b.leg, legH, { backgroundColor: p.body, borderRadius: 6 * u })} />
          {kind === 'leopard'
            ? <View style={box(-1, 12 + legH - 6, b.leg + 2, 7, { backgroundColor: legend ? Colors.gold : p.belly })} />
            : <View style={box(0, 12 + legH - 5, b.leg, 5, { backgroundColor: hoof, borderRadius: 2 * u })} />}
        </Paw>
        {kind === 'foal' && st <= 1 &&
          // A newborn foal's fuzzy knees.
          [leg1x, leg2x].map((x, i) => shape(`knee${i}`, x - 1, legTop + legH * 0.45, b.leg + 2, 6, { backgroundColor: p.belly, opacity: 0.8 }))}
        {kind === 'leopard' && <LeopardSpots st={st} at={bodyPart} box={box} u={u} dark={p.dark} />}

        {/* Ears sit behind the head; a newborn's are big for its head. */}
        {kind === 'foal' && [
          hshape('ear1', 37, 8, 13, 24, { backgroundColor: p.body, borderRadius: 6 * hu, transform: [{ rotate: '-18deg' }] }),
          hshape('ear2', 70, 8, 13, 24, { backgroundColor: p.body, borderRadius: 6 * hu, transform: [{ rotate: '18deg' }] }),
          hshape('ein1', 40, 13, 6, 13, { backgroundColor: p.inner, transform: [{ rotate: '-18deg' }] }),
          hshape('ein2', 74, 13, 6, 13, { backgroundColor: p.inner, transform: [{ rotate: '18deg' }] }),
        ]}
        {kind === 'camel' && [
          hshape('ear1', 30, 24, 16, 10, { backgroundColor: p.body, transform: [{ rotate: '-24deg' }] }),
          hshape('ear2', 74, 24, 16, 10, { backgroundColor: p.body, transform: [{ rotate: '24deg' }] }),
        ]}
        {kind === 'leopard' &&
          (st <= 1
            ? [
                hshape('ear1', 32, 11, 20, 20, { backgroundColor: p.body }),
                hshape('ear2', 68, 11, 20, 20, { backgroundColor: p.body }),
                hshape('ein1', 36, 15, 12, 12, { backgroundColor: p.inner }),
                hshape('ein2', 72, 15, 12, 12, { backgroundColor: p.inner }),
              ]
            : [
                hshape('ear1', 35, 14, 17, 17, { backgroundColor: p.body }),
                hshape('ear2', 68, 14, 17, 17, { backgroundColor: p.body }),
                hshape('ein1', 39, 18, 9, 9, { backgroundColor: p.inner }),
                hshape('ein2', 72, 18, 9, 9, { backgroundColor: p.inner }),
              ])}

        {hshape('head', 35, 18, 50, 46, { backgroundColor: p.body })}
        {kind === 'foal' &&
          (st === 0
            ? [
                // Just a curl of a forelock.
                hshape('curl1', 55, 12, 10, 10, { backgroundColor: p.dark }),
                hshape('curl2', 60, 9, 7, 7, { backgroundColor: p.dark }),
              ]
            : st === 1
              ? [hshape('mane1', 53, 11, 14, 12, { backgroundColor: p.dark }), hshape('mane2', 58, 8, 9, 9, { backgroundColor: p.dark })]
              : [
                  hshape('mane1', 51, 11, 18, 14, { backgroundColor: p.dark }),
                  hshape('mane2', 57, 7, 12, 12, { backgroundColor: p.dark }),
                  ...(st >= 3
                    ? [
                        // A long forelock falling over the brow.
                        hshape('mane3', 63, 14, 10, 15, { backgroundColor: p.dark, transform: [{ rotate: '-20deg' }] }),
                        hshape('mane4', 46, 13, 10, 10, { backgroundColor: p.dark }),
                      ]
                    : []),
                  ...(legend ? [hshape('maneGold', 58, 9, 4, 10, { backgroundColor: Colors.gold, borderRadius: 2 * hu, transform: [{ rotate: '-14deg' }] })] : []),
                ])}
        {kind === 'camel' &&
          (st <= 1
            ? [
                // A newborn camel is all fluff on top.
                hshape('fluff1', 47, 12, 12, 12, { backgroundColor: p.belly }),
                hshape('fluff2', 55, 9, 12, 12, { backgroundColor: p.belly }),
                hshape('fluff3', 63, 12, 12, 12, { backgroundColor: p.belly }),
              ]
            : st === 2
              ? hshape('tuft', 53, 15, 14, 9, { backgroundColor: p.belly })
              : [
                  hshape('tuft1', 49, 13, 12, 10, { backgroundColor: p.dark, opacity: 0.7 }),
                  hshape('tuft2', 57, 10, 12, 11, { backgroundColor: p.dark, opacity: 0.7 }),
                  hshape('tuft3', 63, 14, 10, 9, { backgroundColor: p.dark, opacity: 0.7 }),
                ])}
        {kind === 'leopard' && st <= 1 && [
          // A cub's fuzzy top.
          hshape('fuzz1', 54, 15, 6, 8, { backgroundColor: p.body, transform: [{ rotate: '-20deg' }] }),
          hshape('fuzz2', 60, 14, 6, 8, { backgroundColor: p.body, transform: [{ rotate: '20deg' }] }),
        ]}
        {kind === 'leopard' &&
          (st <= 1
            ? [
                [44, 25, 7, 7],
                [70, 25, 7, 7],
              ]
            : [
                [41, 26, 6, 6],
                [73, 25, 5, 5],
                [59, 20, 4, 4],
                ...(st >= 3
                  ? [
                      [47, 21, 3.5, 3.5],
                      [67, 20, 3.5, 3.5],
                    ]
                  : []),
              ]
          ).map(([x, y, w, h], i) =>
            hshape(`hspot${i}`, x, y, w, h, { backgroundColor: legend && i === 2 ? Colors.gold : p.dark, opacity: legend && i === 2 ? 1 : 0.45 }),
          )}

        {kind === 'leopard'
          ? [
              hshape('muzzle', 48, 43, 24, 16, { backgroundColor: p.belly }),
              hshape('nose', 56, 43, 8, 5, { backgroundColor: p.inner, borderRadius: 2 * hu }),
              ...(st >= 3
                ? [
                    // Whiskers.
                    hshape('w1', 33, 49, 14, 1.4, { backgroundColor: p.dark, opacity: 0.5, transform: [{ rotate: '-8deg' }] }),
                    hshape('w2', 33, 53, 14, 1.4, { backgroundColor: p.dark, opacity: 0.5, transform: [{ rotate: '6deg' }] }),
                    hshape('w3', 73, 49, 14, 1.4, { backgroundColor: p.dark, opacity: 0.5, transform: [{ rotate: '8deg' }] }),
                    hshape('w4', 73, 53, 14, 1.4, { backgroundColor: p.dark, opacity: 0.5, transform: [{ rotate: '-6deg' }] }),
                  ]
                : []),
            ]
          : [
              hshape('muzzle', 44, 43, 32, 20, { backgroundColor: p.belly }),
              hshape('nos1', 52, 48, 3, 3, { backgroundColor: p.dark }),
              hshape('nos2', 65, 48, 3, 3, { backgroundColor: p.dark }),
            ]}

        <Face happy={happy} heavy={mood === 'sad'} baby={st <= 1} u={hu} box={hbox} dark={p.dark} />

        {/* What the pet wears as it grows. */}
        {st >= 2 && !wears?.neck && [
          hshape('scarf', 38, 60, 44, 9, { backgroundColor: Colors.coral, borderRadius: 4 * hu }),
          hshape('scarfEnd', 68, 63, 9, 15, { backgroundColor: Colors.coral, borderRadius: 3 * hu, transform: [{ rotate: '16deg' }] }),
          hshape('orn1', 49, 63, 4, 4, { backgroundColor: Colors.gold }),
          hshape('orn2', 58, 63, 4, 4, { backgroundColor: Colors.gold }),
        ]}
        {st >= 3 && !wears?.head && [
          hshape('uki1', 64, 0, 9, 18, { backgroundColor: '#FFFFFF', transform: [{ rotate: '18deg' }] }),
          hshape('uki2', 70, 1, 8, 15, { backgroundColor: '#F3ECF7', transform: [{ rotate: '36deg' }] }),
          hshape('uki3', 60, 3, 7, 13, { backgroundColor: '#FFFFFF', transform: [{ rotate: '-4deg' }] }),
          hshape('ukiBead', 63, 15, 7, 7, { backgroundColor: Colors.gold }),
        ]}
        {wears?.neck && <ExtraParts id={wears.neck} box={hbox} u={hu} />}
        {wears?.face && <ExtraParts id={wears.face} box={hbox} u={hu} />}
        {wears?.head && <ExtraParts id={wears.head} box={hbox} u={hu} />}
      </Moving>

      {mood === 'revived' && <Float style={{ position: 'absolute', left: size * 0.06, top: size * 0.2 }} text="♥" size={size} color={Colors.accent} />}
      {happy && st >= 1 && (
        <Float style={{ position: 'absolute', right: size * 0.06, top: size * 0.12 }} text="✦" size={size} color={Colors.gold} />
      )}
      {legend && <Text style={[styles.legend, { fontSize: size * 0.12, left: size * 0.08, top: size * 0.04 }]}>✦</Text>}
    </View>
  );
}

// A foal's tail: a stub on a newborn, longer and fuller each stage, with a gold strand on a legend.
function FoalTail({ st, x, y, box, u, color }: { st: number; x: number; y: number; box: Box; u: number; color: string }) {
  const len = [16, 22, 28, 34, 40][st];
  const w = [9, 11, 13, 14, 16][st];
  return (
    <>
      <View style={box(x, y, w, len, { backgroundColor: color, transform: [{ rotate: '-30deg' }], transformOrigin: 'top' })} />
      {st >= 3 && (
        <View style={box(x + 3, y + 4, w * 0.7, len * 0.9, { backgroundColor: color, transform: [{ rotate: '-50deg' }], transformOrigin: 'top' })} />
      )}
      {st === 4 && (
        <View
          style={box(x + w / 2 - 1.5, y + 4, 3, len - 8, {
            backgroundColor: Colors.gold,
            borderRadius: 1.5 * u,
            transform: [{ rotate: '-30deg' }],
            transformOrigin: 'top',
          })}
        />
      )}
    </>
  );
}

// A snow leopard's thick curled tail, longer each stage.
function LeopardTail({ st, x, y, box, u, color }: { st: number; x: number; y: number; box: Box; u: number; color: string }) {
  const k = [0.6, 0.72, 0.85, 1, 1.08][st];
  return (
    <>
      <View
        style={box(x - 14 * k, y - 18 * k, 36 * k, 48 * k, {
          borderRadius: 18 * k * u,
          borderWidth: (st <= 1 ? 10 : 9) * k * u,
          borderColor: color,
          borderLeftColor: 'transparent',
          borderBottomColor: 'transparent',
          transform: [{ rotate: '24deg' }],
        })}
      />
    </>
  );
}

// No hump on a newborn camel, a soft one on a baby, then the two humps of a Kazakh Bactrian camel,
// growing tall, with shaggy tufts on top once grown.
function CamelHumps({ st, bx, w, top, box, p }: { st: number; bx: number; w: number; top: number; box: Box; p: Palette }) {
  if (st === 0) return null;
  const h = [0, 15, 17, 25, 29][st];
  const hw = [0, 18, 15, 16, 17][st];
  const centers = st === 1 ? [bx + w * 0.86] : [bx + w * 0.67, bx + w * 0.96];
  return (
    <>
      {centers.map((c, i) => (
        <View key={`hump${i}`}>
          <View style={box(c - hw / 2, top - h + 6, hw, h + 10, { backgroundColor: p.body })} />
          {st >= 3 && (
            <View style={box(c - hw * 0.3, top - h + 4, hw * 0.6, 8, { backgroundColor: p.dark, opacity: 0.55 })} />
          )}
          {st === 4 && <View style={box(c - 2, top - h + 5, 4, 4, { backgroundColor: Colors.gold })} />}
        </View>
      ))}
    </>
  );
}

// A cub has a few big solid spots; a grown snow leopard has rosettes, rings with an open middle, and
// a legend's have gold hearts.
function LeopardSpots({ st, at, box, u, dark }: { st: number; at: (fx: number, fy: number) => readonly [number, number]; box: Box; u: number; dark: string }) {
  if (st <= 1)
    return (
      <>
        {[
          [0.12, 0.2, 9],
          [0.78, 0.25, 8],
          [0.5, 0.1, 7],
        ].map(([fx, fy, d], i) => {
          const [x, y] = at(fx, fy);
          return <View key={`spot${i}`} style={box(x, y, d, d, { backgroundColor: dark, opacity: 0.45 })} />;
        })}
      </>
    );
  const spots: [number, number, number][] = [
    [0.1, 0.15, 8],
    [0.8, 0.2, 7],
    [0.47, 0.05, 6],
    [0.86, 0.55, 6],
    [0.05, 0.5, 5],
    ...(st >= 3
      ? ([
          [0.3, 0.05, 5],
          [0.66, 0.02, 5],
          [0.93, 0.32, 4.5],
        ] as [number, number, number][])
      : []),
  ];
  const rosette = st >= 3;
  return (
    <>
      {spots.map(([fx, fy, d], i) => {
        const [x, y] = at(fx, fy);
        return rosette ? (
          <View key={`spot${i}`}>
            <View style={box(x, y, d + 1, d + 1, { borderWidth: 1.8 * u, borderColor: dark, opacity: 0.5 })} />
            {st === 4 && <View style={box(x + (d + 1) / 2 - 1.2, y + (d + 1) / 2 - 1.2, 2.4, 2.4, { backgroundColor: Colors.gold })} />}
          </View>
        ) : (
          <View key={`spot${i}`} style={box(x, y, d, d, { backgroundColor: dark, opacity: 0.45 })} />
        );
      })}
    </>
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

function Face({ happy, heavy, baby, u, box, dark }: {
  happy: boolean;
  // A newborn or a baby looks out with big round shiny eyes instead of happy ^ ^.
  baby?: boolean;
  // The streak broke: brows up and tears on both sides.
  heavy: boolean;
  u: number;
  box: (x: number, y: number, w: number, h: number, s?: ViewStyle) => ViewStyle;
  dark: string;
}) {
  const line = 2.6 * u;
  if (happy && baby)
    return (
      <>
        <View style={box(45, 30, 11, 12, { backgroundColor: dark })} />
        <View style={box(65, 30, 11, 12, { backgroundColor: dark })} />
        <View style={box(47, 31.5, 4.5, 4.5, { backgroundColor: '#FFFFFF' })} />
        <View style={box(67, 31.5, 4.5, 4.5, { backgroundColor: '#FFFFFF' })} />
        <View style={box(51.5, 37.5, 2, 2, { backgroundColor: '#FFFFFF' })} />
        <View style={box(71.5, 37.5, 2, 2, { backgroundColor: '#FFFFFF' })} />
        <View style={box(37, 44, 10, 7, { backgroundColor: 'rgba(255, 143, 184, 0.6)' })} />
        <View style={box(73, 44, 10, 7, { backgroundColor: 'rgba(255, 143, 184, 0.6)' })} />
        <View style={box(55, 51, 10, 8, arc(line * 0.85, dark, 'bottom'))} />
      </>
    );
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
  const calm = useCalm();
  const t = useSharedValue(0);
  const enter = useSharedValue(mood === 'revived' && !calm ? 0.6 : 1);
  const jump = useSharedValue(0);
  const spin = useSharedValue(0);

  useEffect(() => {
    // Reduce motion: the pet stands still, its face alone shows how it is.
    if (calm) {
      t.set(happy ? 0 : 0.5);
      enter.set(1);
      return;
    }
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
  }, [mood, happy, t, enter, calm]);

  useEffect(() => {
    if (!trick || calm) return;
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
  }, [trick?.n, trick?.name, jump, spin, wave, trick, calm]);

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
  const calm = useCalm();
  const t = useSharedValue(calm ? 0.3 : 0);
  useEffect(() => {
    if (calm) {
      t.set(0.3);
      return;
    }
    t.set(withDelay(delay, withRepeat(withTiming(1, { duration: 1600, easing: Easing.in(Easing.quad) }), -1)));
  }, [t, delay, calm]);
  const animated = useAnimatedStyle(() => ({ opacity: 1 - t.get(), transform: [{ translateY: 14 * t.get() }] }));
  return <Animated.View style={[style, animated]} />;
}

// A little sign floating up beside the pet: a heart when it is back, a sparkle when it is happy.
function Float({ text, size, color, style }: { text: string; size: number; color: string; style: ViewStyle }) {
  const calm = useCalm();
  const t = useSharedValue(calm ? 0.5 : 0);
  useEffect(() => {
    if (calm) {
      t.set(0.5);
      return;
    }
    t.set(withRepeat(withTiming(1, { duration: 2400, easing: Easing.out(Easing.quad) }), -1));
  }, [t, calm]);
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
