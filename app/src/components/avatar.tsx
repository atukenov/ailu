import { LinearGradient } from 'expo-linear-gradient';
import { StyleSheet, Text, View } from 'react-native';

import type { Plan } from '@/api/types';
import { Tap, tapFeedback } from '@/components/motion';
import { Colors, Radius, Spacing, Tones, type Tone } from '@/constants/theme';
import { useStrings } from '@/i18n';

// Each plan wears the tone of its place on the paywall: Free stays quiet, Plus is lavender, Premium gold.
const PLAN_TONE: Record<Plan, Tone | null> = { free: null, plus: 'lavender', premium: 'gold' };

// A small pill beside a name that says which plan the couple is on.
export function PlanTag({ plan }: { plan: Plan }) {
  const s = useStrings();
  const tone = PLAN_TONE[plan];
  const spec = tone && Tones[tone];
  return (
    <View accessible accessibilityLabel={s.planTagLabel(plan)} style={[styles.tag, !spec && styles.tagFree]}>
      {spec && <LinearGradient colors={spec.gradient} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={[StyleSheet.absoluteFill, styles.tagFill]} />}
      <Text style={[styles.tagText, { color: spec ? spec.onColor : Colors.textSecondary }]}>
        {plan === 'premium' ? '★ ' : plan === 'plus' ? '✦ ' : ''}
        {s.planTag(plan)}
      </Text>
    </View>
  );
}

// A round initial with the person's emoji pinned to its corner, if they chose one.
export function Avatar({
  name,
  emoji,
  tone,
  overlap,
  badgeLeft,
  onPress,
}: {
  name: string;
  emoji?: string | null;
  tone: Tone;
  overlap?: boolean;
  // The first of two overlapping avatars keeps its emoji on the left, where the second can't cover it.
  badgeLeft?: boolean;
  onPress?: () => void;
}) {
  const s = useStrings();
  const face = (
    <>
      <LinearGradient colors={Tones[tone].gradient} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={styles.initial}>
        <Text style={[styles.initialText, { color: Tones[tone].onColor }]}>{name.trim().charAt(0).toUpperCase()}</Text>
      </LinearGradient>
      {(emoji || onPress) && (
        <View style={[styles.badge, badgeLeft ? styles.badgeLeft : styles.badgeRight, !emoji && styles.badgeEmpty]}>
          <Text style={emoji ? styles.badgeEmoji : styles.badgePlus}>{emoji || '+'}</Text>
        </View>
      )}
    </>
  );
  if (!onPress) return <View style={[styles.wrap, overlap && styles.overlap]}>{face}</View>;
  return (
    <Tap
      accessibilityRole="button"
      accessibilityLabel={s.avatarEmojiChange}
      onPress={() => {
        tapFeedback();
        onPress();
      }}
      scaleTo={0.92}
      style={[styles.wrap, overlap && styles.overlap]}>
      {face}
    </Tap>
  );
}

// Hand-picked for couples: hearts, moons and stars to match the app, a few faces, animals and things.
export const AVATAR_EMOJIS = [
  '❤️', '💖', '💕', '💞', '🌙', '🌸', '🌷', '🌻',
  '⭐', '✨', '🔥', '🌈', '😊', '😍', '🥰', '😎',
  '🤗', '😇', '🐱', '🐶', '🦊', '🐻', '🐼', '🦋',
  '☕', '🍓', '🎵', '📚', '⚽', '✈️', '🏔️', '🇰🇿',
];

export function EmojiPicker({ value, onPick }: { value: string | null | undefined; onPick: (emoji: string) => void }) {
  return (
    <View style={styles.grid} accessibilityRole="radiogroup">
      {AVATAR_EMOJIS.map((e) => (
        <Tap
          key={e}
          accessibilityRole="radio"
          accessibilityState={{ selected: value === e }}
          accessibilityLabel={e}
          onPress={() => {
            tapFeedback();
            onPick(e);
          }}
          scaleTo={0.85}
          style={[styles.cell, value === e && styles.cellSelected]}>
          <Text style={styles.cellText}>{e}</Text>
        </Tap>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  tag: {
    alignSelf: 'center',
    overflow: 'hidden',
    borderRadius: Radius.pill,
    paddingHorizontal: Spacing.two + 2,
    paddingVertical: 3,
  },
  tagFree: { borderWidth: 1, borderColor: Colors.border, backgroundColor: Colors.surface },
  tagFill: { borderRadius: Radius.pill },
  tagText: { fontSize: 12, fontWeight: '800', letterSpacing: 0.4 },
  wrap: { width: 64, height: 64 },
  overlap: { marginLeft: -16 },
  initial: {
    width: 64,
    height: 64,
    borderRadius: 32,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 3,
    borderColor: Colors.background,
  },
  initialText: { fontSize: 26, fontWeight: '800' },
  badge: {
    position: 'absolute',
    bottom: -4,
    width: 30,
    height: 30,
    borderRadius: 15,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: Colors.background,
    borderWidth: 2,
    borderColor: Colors.surfaceStrong,
  },
  badgeLeft: { left: -4 },
  badgeRight: { right: -4 },
  badgeEmpty: { borderStyle: 'dashed', borderColor: Colors.accent },
  badgeEmoji: { fontSize: 17 },
  badgePlus: { fontSize: 16, fontWeight: '800', color: Colors.accent, marginTop: -1 },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.two, justifyContent: 'center' },
  cell: {
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: Colors.surface,
    borderWidth: 2,
    borderColor: 'transparent',
  },
  cellSelected: { borderColor: Colors.accent, backgroundColor: Colors.surfaceStrong },
  cellText: { fontSize: 22 },
});
