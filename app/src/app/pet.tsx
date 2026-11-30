import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { router } from 'expo-router';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { api } from '@/api/client';
import type { PetKind, PetOutfit, Today } from '@/api/types';
import { Tap, tapFeedback } from '@/components/motion';
import { isHappy, PetFigure } from '@/components/pet';
import { PetWardrobe } from '@/components/pet-wardrobe';
import { Button, Card, Centered, ErrorText, Field, ProgressBar, Screen, T, TopBar } from '@/components/ui';
import { Colors, Radius, Spacing, Tones } from '@/constants/theme';
import { useStrings } from '@/i18n';

const KINDS: PetKind[] = ['foal', 'camel', 'leopard'];
const STAGE_STARTS = [0, 3, 7, 30, 100];
const NAME_MAX = 24;

// Choosing the couple's pet, and later changing it or its name. The pet is shared: either partner picks
// it and both see it. Its size comes from the streak, so switching loses nothing. Below it, the wardrobe
// of extras the streak has won.
export default function PetScreen() {
  const s = useStrings();
  const queryClient = useQueryClient();
  const today = useQuery({ queryKey: ['today'], queryFn: api.today });
  const current = today.data?.streak.pet ?? null;
  const [kind, setKind] = useState<PetKind | null>(null);
  const [name, setName] = useState<string | null>(null);
  const [wears, setWears] = useState<PetOutfit | null>(null);
  const chosen = kind ?? current?.kind ?? 'leopard';
  const typed = name ?? current?.name ?? '';

  const save = useMutation({
    mutationFn: () => api.setPet(chosen, typed.trim() || null),
    onSuccess: (streak) => {
      queryClient.setQueryData<Today>(['today'], (old) => (old ? { ...old, streak } : old));
      void queryClient.invalidateQueries({ queryKey: ['today'] });
      router.back();
    },
  });

  if (today.isPending) return <Centered />;
  const stage = current?.stage ?? 0;
  const outfit = wears ?? current?.wears ?? null;
  return (
    <Screen>
      <TopBar title={s.petScreen} onBack={() => router.back()} />
      {current && (
        <Card tone={isHappy(current.mood) ? 'mint' : 'coral'}>
          <View style={styles.now}>
            <PetFigure kind={current.kind} stage={current.stage} mood={current.mood} size={110} wears={outfit} />
            <View style={styles.nowText}>
              <T variant="label">{s.petStages[current.stage]}</T>
              <T variant="heading" numberOfLines={1}>
                {current.name ?? s.petKinds[current.kind]}
              </T>
              <T variant="small">{s.petMood[current.mood](current.name ?? s.petKinds[current.kind])}</T>
            </View>
          </View>
          <ProgressBar
            percent={
              current.nextStageAt === null
                ? 100
                : ((current.days - STAGE_STARTS[current.stage]) / (current.nextStageAt - STAGE_STARTS[current.stage])) * 100
            }
          />
          <T variant="small">
            {current.nextStageAt === null
              ? s.petTop
              : s.petToNext(current.nextStageAt - current.days, s.petStages[current.stage + 1] ?? '')}
          </T>
        </Card>
      )}
      {current && <PetWardrobe pet={current} onWears={setWears} />}
      <T variant="secondary">{s.petScreenBody}</T>
      <View style={styles.choices}>
        {KINDS.map((k) => {
          const on = k === chosen;
          return (
            <Tap
              key={k}
              accessibilityRole="radio"
              accessibilityState={{ selected: on }}
              accessibilityLabel={s.petKinds[k]}
              onPress={() => {
                tapFeedback();
                setKind(k);
              }}
              style={[styles.choice, on && styles.choiceOn]}>
              <PetFigure kind={k} stage={Math.max(stage, 2)} mood="happy" size={92} wears={outfit} />
              <T variant="heading" style={styles.center}>
                {s.petKinds[k]}
              </T>
            </Tap>
          );
        })}
      </View>
      <T variant="small" style={styles.center}>
        {s.petAbout[chosen]}
      </T>
      <Field
        label={s.petName}
        value={typed}
        onChangeText={setName}
        placeholder={s.petNamePlaceholder}
        maxLength={NAME_MAX}
        returnKeyType="done"
      />
      <ErrorText error={save.error} />
      <Button title={s.petSave} onPress={() => save.mutate()} loading={save.isPending} />

      <Card>
        <T variant="label">{s.petGrowth}</T>
        {s.petStages.map((label, i) => (
          <View key={label} style={styles.stage}>
            <View style={styles.stageFigure}>
              <PetFigure kind={chosen} stage={i} mood="happy" size={80} />
            </View>
            <View style={styles.stageText}>
              <T variant="heading" style={i === stage ? undefined : { color: Colors.textSecondary }}>
                {label}
              </T>
              <T variant="small">{s.petStageFrom(STAGE_STARTS[i])}</T>
            </View>
          </View>
        ))}
      </Card>
    </Screen>
  );
}

const styles = StyleSheet.create({
  choices: { flexDirection: 'row', gap: Spacing.two },
  choice: {
    flex: 1,
    alignItems: 'center',
    gap: Spacing.one,
    paddingVertical: Spacing.three,
    borderRadius: Radius.md,
    borderWidth: 1,
    borderColor: Colors.border,
    backgroundColor: Colors.surface,
  },
  choiceOn: { borderColor: Tones.pink.border, backgroundColor: Tones.pink.wash[0], borderWidth: 2 },
  center: { textAlign: 'center' },
  now: { flexDirection: 'row', alignItems: 'center', gap: Spacing.three },
  nowText: { flex: 1, gap: Spacing.one },
  stage: { flexDirection: 'row', alignItems: 'center', gap: Spacing.three },
  stageFigure: { width: 80, height: 80 },
  stageText: { flex: 1, gap: 2 },
});
