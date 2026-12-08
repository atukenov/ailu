import { useQuery } from '@tanstack/react-query';
import { router } from 'expo-router';
import { LinearGradient } from 'expo-linear-gradient';
import { StyleSheet, Text, View } from 'react-native';

import { api } from '@/api/client';
import type { ChallengeState, WeeklyChallenge } from '@/api/types';
import { findChallenge, type Challenge, type ChallengeText } from '@/challenges';
import { Pulse, Tap, tapFeedback } from '@/components/motion';
import { T } from '@/components/ui';
import { Colors, Radius, Tones } from '@/constants/theme';
import { useStrings } from '@/i18n';
import type { Strings } from '@/i18n/ru';
import { useSession } from '@/session';

export const CHALLENGE_TONE = 'mint' as const;

export function useChallengeText(challenge: Challenge | undefined): ChallengeText | undefined {
  const kk = useSession().user?.locale === 'kk';
  return challenge && (kk ? challenge.kk : challenge.ru);
}

export function challengeStatus(s: Strings, state: ChallengeState): string {
  switch (state) {
    case 'done':
      return s.challengeStatusDone;
    case 'waiting_for_partner':
      return s.challengeStatusWaiting;
    case 'confirm_needed':
      return s.challengeStatusConfirm;
    default:
      return s.challengeStatusOpen;
  }
}

// Under the counts the app shows nothing like "2 couples": a small number reads as empty, and the server
// hides it anyway (null below ten). Before then the line invites the couple to be among the first.
export function couplesLine(s: Strings, c: WeeklyChallenge): string {
  if (c.couplesDone != null) return s.challengeCouples(c.couplesDone);
  return c.state === 'done' ? s.challengeDoneFirst : s.challengeFirst;
}

// One compact row on Today under the question: the week's challenge, its state and how many couples did it.
// It is part of the couple's loop (like the task), so it sits on Today rather than behind a tile.
export function ChallengeRow({ pollMs }: { pollMs: number }) {
  const s = useStrings();
  const query = useQuery({ queryKey: ['challenge'], queryFn: api.challenge, refetchInterval: pollMs });
  const c = query.data;
  const challenge = c ? findChallenge(c.id) : undefined;
  const text = useChallengeText(challenge);
  // An id this build doesn't know (a newer server) is left out rather than shown blank.
  if (!c || !challenge || !text) return null;
  const tone = Tones[CHALLENGE_TONE];
  const done = c.state === 'done';
  const needsMe = c.state === 'confirm_needed';
  const status = challengeStatus(s, c.state);
  return (
    <Tap
      accessibilityRole="button"
      accessibilityLabel={`${s.challengeTitle}: ${text.title}. ${status}. ${couplesLine(s, c)}`}
      onPress={() => {
        tapFeedback();
        router.push('/challenge');
      }}>
      <LinearGradient colors={tone.wash} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={[styles.row, { borderColor: tone.border }]}>
        <LinearGradient colors={tone.gradient} style={styles.emoji}>
          <Text style={styles.emojiText} maxFontSizeMultiplier={1.2}>
            {challenge.emoji}
          </Text>
        </LinearGradient>
        <View style={styles.text}>
          <T variant="small" style={{ color: tone.color, fontWeight: '700' }} numberOfLines={1}>
            {s.challengeTitle}
          </T>
          <T style={styles.title} numberOfLines={2}>
            {text.title}
          </T>
          <T variant="small" numberOfLines={2}>
            {couplesLine(s, c)}
          </T>
        </View>
        <View style={[styles.chip, done && { backgroundColor: tone.color }, needsMe && { backgroundColor: Colors.accent }]}>
          {needsMe ? (
            <Pulse from={0.94} to={1.04} duration={1200}>
              <Text style={[styles.chipText, { color: Tones.pink.onColor }]} maxFontSizeMultiplier={1.2}>
                {status}
              </Text>
            </Pulse>
          ) : (
            <Text style={[styles.chipText, done && { color: tone.onColor }]} maxFontSizeMultiplier={1.2}>
              {done ? `✓ ${status}` : status}
            </Text>
          )}
        </View>
      </LinearGradient>
    </Tap>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    padding: 14,
    borderRadius: Radius.lg,
    borderWidth: 1,
  },
  emoji: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center' },
  emojiText: { fontSize: 22 },
  text: { flex: 1, gap: 2 },
  title: { fontWeight: '700', color: Colors.text },
  chip: {
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: Radius.md,
    backgroundColor: 'rgba(255,255,255,0.08)',
    maxWidth: 110,
  },
  chipText: { fontSize: 12, fontWeight: '700', color: Colors.textSecondary, textAlign: 'center' },
});
