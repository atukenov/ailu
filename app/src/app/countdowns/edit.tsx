import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { Alert, Platform, StyleSheet, Switch, View } from 'react-native';

import { api, ApiError } from '@/api/client';
import type { Countdown, CountdownKind } from '@/api/types';
import { COUNTDOWN_KINDS, COUNTDOWN_LOOK, DateFields, dateOf, localToday } from '@/components/countdowns';
import { Button, Centered, Chip, ErrorText, Field, Screen, T, TopBar } from '@/components/ui';
import { Colors, Spacing } from '@/constants/theme';
import { useStrings } from '@/i18n';
import { openPaywall } from '@/upsells';

// Adds a countdown, or changes one when opened with its id. Either partner can change or remove any of them.
export default function EditCountdown() {
  const s = useStrings();
  const { id } = useLocalSearchParams<{ id?: string }>();
  const list = useQuery({ queryKey: ['countdowns'], queryFn: api.countdowns });
  const existing = id ? [...(list.data?.items ?? []), ...(list.data?.past ?? [])].find((c) => c.id === id) : undefined;

  if (id && list.isPending) return <Centered />;
  if (id && !existing)
    return (
      <Screen>
        <TopBar title={s.editCountdown} onBack={() => router.back()} />
        {list.error ? <ErrorText error={list.error} /> : <T variant="secondary">{s.countdownGone}</T>}
      </Screen>
    );
  return <Form key={existing?.id ?? 'new'} existing={existing} />;
}

function Form({ existing }: { existing?: Countdown }) {
  const s = useStrings();
  const queryClient = useQueryClient();
  const [y0, m0, d0] = existing?.date.split('-') ?? [];
  const [kind, setKind] = useState<CountdownKind>(existing?.kind ?? 'trip');
  const [title, setTitle] = useState(existing?.title ?? '');
  const [day, setDay] = useState(d0 ? String(Number(d0)) : '');
  const [month, setMonth] = useState(m0 ? String(Number(m0)) : '');
  const [year, setYear] = useState(y0 ?? '');
  // An anniversary repeats unless the person says otherwise; until then the kind decides.
  const [yearly, setYearly] = useState<boolean | null>(existing ? existing.yearly : null);
  const repeats = yearly ?? kind === 'anniversary';
  const [wrongDate, setWrongDate] = useState(false);

  const done = () => {
    void queryClient.invalidateQueries({ queryKey: ['countdowns'] });
    void queryClient.invalidateQueries({ queryKey: ['widget'] });
    router.back();
  };
  const save = useMutation({
    mutationFn: (date: string) => {
      const input = { title: title.trim(), kind, date, yearly: repeats };
      return existing ? api.updateCountdown(existing.id, input) : api.createCountdown(input);
    },
    onSuccess: done,
  });
  const remove = useMutation({ mutationFn: () => api.deleteCountdown(existing!.id), onSuccess: done });

  // A full limit (the partner may have just added one) leads to the paywall instead of an error.
  useEffect(() => {
    if (save.error instanceof ApiError && save.error.code === 'countdown_limit') openPaywall('countdowns');
  }, [save.error]);

  const submit = () => {
    const date = dateOf(day, month, year);
    const ok = date !== null && (repeats || date >= localToday());
    setWrongDate(!ok);
    if (ok) save.mutate(date);
  };

  const askRemoval = () => {
    if (Platform.OS === 'web') {
      if (globalThis.confirm?.(s.countdownDeleteConfirm)) remove.mutate();
      return;
    }
    Alert.alert(s.countdownDelete, s.countdownDeleteConfirm, [
      { text: s.cancel, style: 'cancel' },
      { text: s.countdownDelete, style: 'destructive', onPress: () => remove.mutate() },
    ]);
  };

  const set = (part: 'day' | 'month' | 'year', v: string) => (part === 'day' ? setDay : part === 'month' ? setMonth : setYear)(v);

  return (
    <Screen>
      <TopBar title={existing ? s.editCountdown : s.newCountdown} onBack={() => router.back()} />

      <View style={styles.group}>
        <T variant="label">{s.countdownKind}</T>
        <View style={styles.chips}>
          {COUNTDOWN_KINDS.map((k) => (
            <Chip
              key={k}
              label={`${COUNTDOWN_LOOK[k].icon} ${s.countdownKinds[k]}`}
              selected={k === kind}
              tone={COUNTDOWN_LOOK[k].tone}
              onPress={() => setKind(k)}
            />
          ))}
        </View>
      </View>

      <Field
        label={s.countdownTitle}
        placeholder={s.countdownPlaceholders[kind]}
        value={title}
        onChangeText={setTitle}
        maxLength={60}
      />

      <View>
        <T variant="label">{s.countdownDate}</T>
        <DateFields day={day} month={month} year={year} onChange={set} />
        {wrongDate && <T variant="small">{repeats ? s.countdownDateWrongYearly : s.countdownDateWrong}</T>}
      </View>

      <View style={styles.switchRow}>
        <View style={styles.flex}>
          <T variant="body">{s.countdownYearly}</T>
          <T variant="small">{s.countdownYearlyHint}</T>
        </View>
        <Switch
          value={repeats}
          onValueChange={setYearly}
          trackColor={{ true: Colors.accent, false: Colors.surfaceStrong }}
          thumbColor={Colors.text}
          accessibilityLabel={s.countdownYearly}
        />
      </View>

      <ErrorText error={save.error ?? remove.error} />
      <Button
        title={existing ? s.save : s.countdownCreate}
        onPress={submit}
        loading={save.isPending}
        disabled={!title.trim() || !day || !month || year.length !== 4}
      />
      {existing && <Button title={s.countdownDelete} variant="ghost" onPress={askRemoval} loading={remove.isPending} />}
    </Screen>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  group: { gap: Spacing.two },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.two },
  switchRow: { flexDirection: 'row', alignItems: 'center', gap: Spacing.three },
});
