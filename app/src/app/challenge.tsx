import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import * as Haptics from 'expo-haptics';
import { router } from 'expo-router';
import { useState } from 'react';
import { Platform, StyleSheet, Text, View } from 'react-native';

import { api } from '@/api/client';
import type { WeeklyChallenge } from '@/api/types';
import { findChallenge } from '@/challenges';
import { CHALLENGE_TONE, couplesLine, useChallengeText } from '@/components/challenge';
import { Burst, Pop, Pulse } from '@/components/motion';
import { Button, Card, Centered, ErrorText, Screen, T, TopBar } from '@/components/ui';
import { Colors, Tones } from '@/constants/theme';
import { useStrings } from '@/i18n';
import { useSession } from '@/session';

// The week's challenge: what to do, the two marks ("we did it" and the partner's confirmation), how many
// couples did it, and every challenge the couple finished before.
export default function ChallengeScreen() {
  const s = useStrings();
  const query = useQuery({ queryKey: ['challenge'], queryFn: api.challenge, refetchInterval: 30_000 });
  const couple = useQuery({ queryKey: ['couple'], queryFn: api.couple });
  if (query.isPending) return <Centered />;
  if (!query.data)
    return (
      <Screen>
        <TopBar title={s.challengeTitle} onBack={() => router.back()} />
        <ErrorText error={query.error} />
      </Screen>
    );
  return <ChallengeView c={query.data} partnerName={couple.data?.partner?.name ?? s.partnerFallback} />;
}

function ChallengeView({ c, partnerName }: { c: WeeklyChallenge; partnerName: string }) {
  const s = useStrings();
  const kk = useSession().user?.locale === 'kk';
  const queryClient = useQueryClient();
  const challenge = findChallenge(c.id);
  const text = useChallengeText(challenge);
  const tone = Tones[CHALLENGE_TONE];
  const [burst, setBurst] = useState(0);
  const mark = useMutation({
    mutationFn: (on: boolean) => api.markChallenge(on),
    onSuccess: (next) => {
      queryClient.setQueryData(['challenge'], next);
      // Нұр and the streak are the server's to decide.
      void queryClient.invalidateQueries({ queryKey: ['today'] });
      if (next.state === 'done') {
        setBurst((n) => n + 1);
        if (Platform.OS !== 'web') void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => undefined);
      }
    },
  });

  return (
    <Screen>
      <TopBar title={s.challengeTitle} onBack={() => router.back()} />

      <Card tone={CHALLENGE_TONE}>
        <View style={styles.hero}>
          <Pop>
            <View style={[styles.emoji, { backgroundColor: tone.wash[0], borderColor: tone.border }]}>
              <Text style={styles.emojiText}>{challenge?.emoji ?? '✦'}</Text>
            </View>
          </Pop>
          <View style={styles.heroText}>
            <T variant="small" style={{ color: tone.color, fontWeight: '700' }}>
              {s.challengeUntil(c.weekEnd)}
            </T>
            <T variant="title" style={styles.wrap}>
              {text?.title ?? ''}
            </T>
          </View>
        </View>
        <T variant="secondary" style={styles.wrap}>
          {text?.body ?? ''}
        </T>

        <View style={styles.couples}>
          <Pulse from={0.85} to={1.15} duration={1600} decorative>
            <View style={[styles.dot, { backgroundColor: tone.color }]} />
          </Pulse>
          <T variant="small" style={[styles.wrap, styles.couplesText]}>
            {couplesLine(s, c)}
          </T>
        </View>

        <ErrorText error={mark.error} />
        {c.state === 'open' && <Button title={s.challengeMark} onPress={() => mark.mutate(true)} loading={mark.isPending} />}
        {c.state === 'waiting_for_partner' && (
          <>
            <T variant="small">{s.challengeWaiting(partnerName)}</T>
            <Button title={s.challengeUndo} variant="ghost" onPress={() => mark.mutate(false)} loading={mark.isPending} />
          </>
        )}
        {c.state === 'confirm_needed' && (
          <>
            <T variant="small">{s.challengePartnerMarked(partnerName)}</T>
            <Button title={s.challengeConfirm} onPress={() => mark.mutate(true)} loading={mark.isPending} />
          </>
        )}
        {c.state === 'done' && (
          <>
            <View style={styles.done}>
              <Text style={[styles.doneText, { color: tone.color }]}>✓ {s.challengeDone(c.nur)}</Text>
              {burst > 0 && <Burst key={burst} />}
            </View>
            <Button
              title={s.saveToMemories}
              variant="ghost"
              onPress={() => router.push({ pathname: '/memories/new', params: { title: text?.title ?? '' } })}
            />
          </>
        )}
      </Card>

      <Card>
        <T variant="label" style={{ color: tone.color }}>
          {s.challengeHistory}
        </T>
        {c.history.length === 0 ? (
          <T variant="secondary">{s.challengeHistoryEmpty}</T>
        ) : (
          <>
            <T variant="small">{s.challengeHistoryCount(c.history.length)}</T>
            {c.history.map((h) => {
              const past = findChallenge(h.id);
              return (
                <View key={h.weekStart} style={styles.past}>
                  <Text style={styles.pastEmoji}>{past?.emoji ?? '✦'}</Text>
                  <View style={styles.heroText}>
                    <T style={styles.wrap}>{past ? (kk ? past.kk.title : past.ru.title) : h.id}</T>
                    <T variant="small">{s.challengeWeek(h.weekStart)}</T>
                  </View>
                </View>
              );
            })}
          </>
        )}
      </Card>

      <T variant="small" style={styles.privacy}>
        {s.challengePrivacy}
      </T>
    </Screen>
  );
}

const styles = StyleSheet.create({
  hero: { flexDirection: 'row', alignItems: 'center', gap: 14 },
  heroText: { flex: 1, gap: 2 },
  emoji: { width: 64, height: 64, borderRadius: 32, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
  emojiText: { fontSize: 32 },
  wrap: { flexShrink: 1 },
  couples: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  couplesText: { flex: 1, fontWeight: '600', color: Colors.text },
  dot: { width: 10, height: 10, borderRadius: 5 },
  done: { alignItems: 'center', paddingVertical: 6 },
  doneText: { fontSize: 17, fontWeight: '800' },
  past: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 4 },
  pastEmoji: { fontSize: 24 },
  privacy: { textAlign: 'center', paddingHorizontal: 8 },
});
