import { useQuery } from '@tanstack/react-query';
import { router } from 'expo-router';
import { useState } from 'react';
import { RefreshControl, StyleSheet, Text, View } from 'react-native';

import { api } from '@/api/client';
import type { Gender, TogetherNext, TogetherState } from '@/api/types';
import { Pop, Pulse } from '@/components/motion';
import { PartnerAnswer, TogetherForm, useTogetherRefresh } from '@/components/together';
import { Button, Card, Centered, ErrorText, Screen, T, TopBar } from '@/components/ui';
import { Colors, Radius, Spacing, Tones } from '@/constants/theme';
import { addDays, spanOf } from '@/dates';
import { useStrings } from '@/i18n';
import { usePullRefresh } from '@/refresh';

// How long the couple has been together, from the day they agreed on: "1 год 3 месяца 12 дней", the total
// in days, the next round number and anniversary. The streak is the app habit and isn't shown here.
export default function TogetherScreen() {
  const s = useStrings();
  const [refreshing, refresh] = usePullRefresh();
  const refreshAll = useTogetherRefresh();
  const together = useQuery({ queryKey: ['together'], queryFn: api.together });
  const couple = useQuery({ queryKey: ['couple'], queryFn: api.couple });
  const [editing, setEditing] = useState(false);

  if (together.isPending) return <Centered />;
  const state = together.data;
  const partnerName = couple.data?.partner?.name ?? s.partnerFallback;

  return (
    <Screen
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => refresh(together.refetch())} tintColor={Colors.accent} />}>
      <TopBar title={s.togetherScreen} onBack={() => router.back()} />
      <ErrorText error={together.error} />
      {state && (
        <>
          <Hero state={state} />
          <Status state={state} partnerName={partnerName} partnerGender={couple.data?.partner?.gender} onSaved={refreshAll} />
          <Ahead state={state} />

          <Card tone="lavender">
            <T variant="label">{s.togetherBefore}</T>
            <T variant="secondary">{s.togetherAddMemoryHint}</T>
            <Button
              title={s.togetherAddMemory}
              onPress={() => router.push({ pathname: '/memories/new', params: { happenedOn: state.since } })}
            />
            <Button title={`${s.timeline} ›`} variant="ghost" onPress={() => router.push('/timeline')} />
          </Card>

          <Card tone="sky">
            {editing ? (
              <TogetherForm
                initial={state.mine}
                onSaved={(next) => {
                  refreshAll(next);
                  setEditing(false);
                }}
              />
            ) : (
              <Button title={s.togetherChange} variant="ghost" onPress={() => setEditing(true)} />
            )}
            <T variant="small">{s.togetherStreakNote}</T>
          </Card>
        </>
      )}
    </Screen>
  );
}

function Hero({ state }: { state: TogetherState }) {
  const s = useStrings();
  const today = addDays(state.since, state.days - 1);
  const span = spanOf(state.since, today);
  const spanText = s.togetherSpan(span.years, span.months, span.days) || s.togetherFirstDay;
  return (
    <Card tone="pink" style={styles.hero}>
      <Pulse from={0.94} to={1.06} duration={1400}>
        <Text style={styles.heart}>♥</Text>
      </Pulse>
      <Pop>
        <Text style={styles.span} accessibilityRole="header">
          {spanText}
        </Text>
      </Pop>
      <T variant="secondary" style={styles.center}>
        {s.togetherTotal(state.days)}
      </T>
      <View style={styles.since}>
        <T variant="small" style={styles.center}>
          {state.agreed && state.kind
            ? s.togetherSinceLine(s.togetherKinds[state.kind], s.date(state.since))
            : s.togetherSinceApp(s.date(state.joinedOn))}
        </T>
      </View>
    </Card>
  );
}

// Waiting for the partner, or two different days to choose between. Nothing when both agree.
function Status({
  state,
  partnerName,
  partnerGender,
  onSaved,
}: {
  state: TogetherState;
  partnerName: string;
  partnerGender?: Gender | null;
  onSaved: (s: TogetherState) => void;
}) {
  const s = useStrings();
  const mine = state.mine;
  const partner = state.partner;
  const settled = !!mine?.date && mine.date === state.since && mine.kind === state.kind && state.agreed;
  const partnerSame = !!partner?.date && partner.date === mine?.date && partner.kind === mine?.kind;
  if (partner?.date && !partnerSame)
    return (
      <Card tone="gold">
        <PartnerAnswer state={state} partnerName={partnerName} partnerGender={partnerGender} onSaved={onSaved} />
      </Card>
    );
  if (mine?.date && !settled)
    return (
      <Card tone="gold">
        <T variant="secondary">{s.togetherWaiting(partnerName)}</T>
      </Card>
    );
  return null;
}

function Ahead({ state }: { state: TogetherState }) {
  const s = useStrings();
  const rows: { icon: string; title: string; next: TogetherNext }[] = [];
  if (state.nextMilestone)
    rows.push({ icon: '✨', title: s.timelineDays(state.nextMilestone.count), next: state.nextMilestone });
  rows.push({ icon: '💞', title: s.timelineYears(state.nextAnniversary.count), next: state.nextAnniversary });
  rows.sort((a, b) => a.next.daysLeft - b.next.daysLeft);
  return (
    <Card tone="gold">
      <T variant="label">{s.togetherAhead}</T>
      {rows.map((r) => (
        <View key={r.icon} style={styles.row}>
          <View style={styles.rowIcon}>
            <Text style={styles.rowGlyph}>{r.icon}</Text>
          </View>
          <View style={styles.rowText}>
            <T variant="heading" style={styles.wrap}>
              {r.title}
            </T>
            <T variant="secondary">{`${s.date(r.next.date)} · ${s.togetherInDays(r.next.daysLeft)}`}</T>
          </View>
        </View>
      ))}
    </Card>
  );
}

const styles = StyleSheet.create({
  hero: { alignItems: 'center', gap: Spacing.two, paddingVertical: Spacing.four },
  heart: { fontSize: 40, color: Colors.accent },
  span: { fontSize: 26, lineHeight: 32, fontWeight: '800', color: Colors.text, textAlign: 'center' },
  center: { textAlign: 'center' },
  since: {
    marginTop: Spacing.one,
    paddingHorizontal: Spacing.three,
    paddingVertical: Spacing.one,
    borderRadius: Radius.pill,
    backgroundColor: Colors.surfaceStrong,
  },
  row: { flexDirection: 'row', alignItems: 'center', gap: Spacing.three },
  rowIcon: {
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: Tones.gold.wash[0],
  },
  rowGlyph: { fontSize: 22 },
  rowText: { flex: 1, gap: 2 },
  wrap: { flexShrink: 1 },
});
