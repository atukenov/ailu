import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { api } from '@/api/client';
import type { Gender, TogetherAnswer, TogetherKind, TogetherState } from '@/api/types';
import { birthDateOf } from '@/components/about-form';
import { Button, Chip, ErrorText, Field, T } from '@/components/ui';
import { Spacing } from '@/constants/theme';
import { useStrings } from '@/i18n';

const KINDS: TogetherKind[] = ['first_date', 'official'];

// Everything that shows "days together" reads the couple, the together screen or the history.
export function useTogetherRefresh() {
  const queryClient = useQueryClient();
  return (state: TogetherState) => {
    queryClient.setQueryData(['together'], state);
    for (const key of ['couple', 'timeline', 'calendar', 'widget']) void queryClient.invalidateQueries({ queryKey: [key] });
  };
}

export function sameAnswer(a: TogetherAnswer | null, b: TogetherAnswer | null) {
  return !!a?.date && a.date === b?.date && a.kind === b?.kind;
}

// "Первое свидание · 21 июня 2025", for an answer with a date.
export function answerText(s: ReturnType<typeof useStrings>, a: TogetherAnswer) {
  return [a.kind && s.togetherKinds[a.kind], a.date && s.date(a.date)].filter(Boolean).join(' · ');
}

// The day the couple's story began and what it was. Day, month and year are typed like the birthday: a
// date picker would need another native module, and the server checks the day isn't in the future.
export function TogetherForm({ initial, onSaved, saveTitle }: { initial: TogetherAnswer | null; onSaved: (s: TogetherState) => void; saveTitle?: string }) {
  const s = useStrings();
  const [y0, m0, d0] = initial?.date?.split('-') ?? [];
  const [day, setDay] = useState(d0 ? String(Number(d0)) : '');
  const [month, setMonth] = useState(m0 ? String(Number(m0)) : '');
  const [year, setYear] = useState(y0 ?? '');
  const [kind, setKind] = useState<TogetherKind | null>(initial?.kind ?? null);
  const [wrongDate, setWrongDate] = useState(false);

  const save = useMutation({ mutationFn: (date: string) => api.setTogether(date, kind), onSuccess: onSaved });
  const submit = () => {
    const date = birthDateOf(day, month, year);
    setWrongDate(!date);
    if (date) save.mutate(date);
  };
  const digits = (set: (v: string) => void) => (v: string) => set(v.replace(/\D/g, ''));

  return (
    <View style={styles.form}>
      <View style={styles.group}>
        <T variant="label">{s.togetherKindLabel}</T>
        <View style={styles.chips} accessibilityRole="radiogroup">
          {KINDS.map((k) => (
            <Chip key={k} label={s.togetherKinds[k]} selected={kind === k} onPress={() => setKind(k)} />
          ))}
        </View>
      </View>
      <View>
        <View style={styles.dateRow}>
          <View style={styles.short}>
            <Field label={s.birthDay} value={day} onChangeText={digits(setDay)} keyboardType="number-pad" maxLength={2} placeholder="14" />
          </View>
          <View style={styles.short}>
            <Field label={s.birthMonth} value={month} onChangeText={digits(setMonth)} keyboardType="number-pad" maxLength={2} placeholder="02" />
          </View>
          <View style={styles.long}>
            <Field label={s.birthYear} value={year} onChangeText={digits(setYear)} keyboardType="number-pad" maxLength={4} placeholder="2023" />
          </View>
        </View>
        {wrongDate && (
          <T variant="small" accessibilityRole="alert">
            {s.togetherDateWrong}
          </T>
        )}
      </View>
      <ErrorText error={save.error} />
      <Button
        title={saveTitle ?? s.save}
        onPress={submit}
        loading={save.isPending}
        disabled={!day || !month || year.length !== 4 || !kind}
      />
    </View>
  );
}

// What the partner said, when it isn't the couple's day yet: confirm theirs with one tap.
export function PartnerAnswer({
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
  const accept = useMutation({ mutationFn: api.acceptTogether, onSuccess: onSaved });
  const partner = state.partner;
  if (!partner?.date || sameAnswer(state.mine, partner)) return null;
  const mineDated = !!state.mine?.date;
  return (
    <View style={styles.group}>
      <T variant="label">{mineDated ? s.togetherDiffer(partnerName) : s.togetherPartnerPicked(partnerName, partnerGender)}</T>
      {mineDated && <T variant="secondary">{`${s.togetherYou}: ${answerText(s, state.mine!)}`}</T>}
      <T variant={mineDated ? 'secondary' : 'heading'}>{mineDated ? `${partnerName}: ${answerText(s, partner)}` : answerText(s, partner)}</T>
      <ErrorText error={accept.error} />
      <Button
        title={mineDated ? s.togetherPickPartner(partnerName) : s.togetherConfirm}
        variant={mineDated ? 'ghost' : 'primary'}
        onPress={() => accept.mutate()}
        loading={accept.isPending}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  form: { gap: Spacing.three },
  dateRow: { flexDirection: 'row', gap: Spacing.two },
  short: { flex: 1 },
  long: { flex: 1.6 },
  group: { gap: Spacing.two },
  chips: { flexDirection: 'row', gap: Spacing.two, flexWrap: 'wrap' },
});
