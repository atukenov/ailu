import { useMutation } from '@tanstack/react-query';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { api } from '@/api/client';
import type { Gender, User } from '@/api/types';
import { Button, Chip, ErrorText, Field, T } from '@/components/ui';
import { Spacing } from '@/constants/theme';
import { useStrings } from '@/i18n';

const GENDERS: Gender[] = ['male', 'female'];

// "2001-03-08" from what the person typed, or null when it isn't a real calendar day.
export function birthDateOf(day: string, month: string, year: string): string | null {
  const d = Number(day), m = Number(month), y = Number(year);
  if (!Number.isInteger(d) || !Number.isInteger(m) || !/^\d{4}$/.test(year) || y < 1900) return null;
  const date = new Date(Date.UTC(y, m - 1, d));
  if (date.getUTCFullYear() !== y || date.getUTCMonth() !== m - 1 || date.getUTCDate() !== d) return null;
  if (date.getTime() > Date.now()) return null;
  return `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}

// The questions after the name on the first sign-in (birthday, gender, married), and the same form
// when the person changes the answers from the profile. The server checks the 16+ age limit.
export function AboutForm({ user, onSaved, saveTitle }: { user: User | null; onSaved: (u: User) => void; saveTitle?: string }) {
  const s = useStrings();
  const [y0, m0, d0] = user?.birthDate?.split('-') ?? [];
  const [day, setDay] = useState(d0 ? String(Number(d0)) : '');
  const [month, setMonth] = useState(m0 ? String(Number(m0)) : '');
  const [year, setYear] = useState(y0 ?? '');
  const [gender, setGender] = useState<Gender | null>(user?.gender ?? null);
  const [married, setMarried] = useState<boolean | null>(user?.married ?? null);
  const [wrongDate, setWrongDate] = useState(false);

  const save = useMutation({
    mutationFn: (birthDate: string) => api.updateMe({ birthDate, gender: gender!, married: married! }),
    onSuccess: onSaved,
  });
  const submit = () => {
    const birthDate = birthDateOf(day, month, year);
    setWrongDate(!birthDate);
    if (birthDate) save.mutate(birthDate);
  };
  const digits = (set: (v: string) => void) => (v: string) => set(v.replace(/\D/g, ''));

  return (
    <View style={styles.form}>
      <View>
        <T variant="label">{s.birthDate}</T>
        <View style={styles.dateRow}>
          <View style={styles.short}>
            <Field label={s.birthDay} value={day} onChangeText={digits(setDay)} keyboardType="number-pad" maxLength={2} placeholder="08" />
          </View>
          <View style={styles.short}>
            <Field label={s.birthMonth} value={month} onChangeText={digits(setMonth)} keyboardType="number-pad" maxLength={2} placeholder="03" />
          </View>
          <View style={styles.long}>
            <Field label={s.birthYear} value={year} onChangeText={digits(setYear)} keyboardType="number-pad" maxLength={4} placeholder="2000" />
          </View>
        </View>
        <T variant="small">{wrongDate ? s.birthDateWrong : s.ageLimit}</T>
      </View>

      <View style={styles.group}>
        <T variant="label">{s.gender}</T>
        <View style={styles.chips} accessibilityRole="radiogroup">
          {GENDERS.map((g) => (
            <Chip key={g} label={s.genders[g]} selected={gender === g} onPress={() => setGender(g)} />
          ))}
        </View>
      </View>

      <View style={styles.group}>
        <T variant="label">{s.marriedQuestion}</T>
        <View style={styles.chips} accessibilityRole="radiogroup">
          <Chip label={s.marriedYes(gender)} selected={married === true} onPress={() => setMarried(true)} />
          <Chip label={s.marriedNo(gender)} selected={married === false} onPress={() => setMarried(false)} />
        </View>
      </View>

      <ErrorText error={save.error} />
      <Button
        title={saveTitle ?? s.aboutContinue}
        onPress={submit}
        loading={save.isPending}
        disabled={!day || !month || year.length !== 4 || !gender || married === null}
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
