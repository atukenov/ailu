import { useQuery } from '@tanstack/react-query';
import { LinearGradient } from 'expo-linear-gradient';
import { router } from 'expo-router';
import { StyleSheet, Text, View } from 'react-native';

import { api } from '@/api/client';
import type { Countdown, CountdownKind } from '@/api/types';
import { Pop, Pulse, Tap, tapFeedback } from '@/components/motion';
import { Button, Card, Field, T } from '@/components/ui';
import { Colors, Radius, Spacing, Tones, type Tone } from '@/constants/theme';
import { useStrings } from '@/i18n';

export const COUNTDOWN_KINDS: CountdownKind[] = ['anniversary', 'trip', 'wedding', 'meeting', 'other'];

// Each kind of day has its own colour and picture, on Today and in the list. The server's pushes use
// the same pictures.
export const COUNTDOWN_LOOK: Record<CountdownKind, { tone: Tone; icon: string }> = {
  anniversary: { tone: 'pink', icon: '💞' },
  trip: { tone: 'sky', icon: '✈️' },
  wedding: { tone: 'gold', icon: '💍' },
  meeting: { tone: 'coral', icon: '🤗' },
  other: { tone: 'lavender', icon: '✨' },
};

// How many countdowns Today shows; the rest are one tap away.
const ON_TODAY = 3;

// "2027-06-12" from what the person typed, or null when it isn't a real calendar day.
export function dateOf(day: string, month: string, year: string): string | null {
  const d = Number(day), m = Number(month), y = Number(year);
  if (!Number.isInteger(d) || !Number.isInteger(m) || !/^\d{4}$/.test(year) || y < 1900) return null;
  const date = new Date(Date.UTC(y, m - 1, d));
  if (date.getUTCFullYear() !== y || date.getUTCMonth() !== m - 1 || date.getUTCDate() !== d) return null;
  return `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}

// Today on this phone's calendar, as yyyy-MM-dd. The server checks the date against the couple's own day.
export function localToday() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

export function DateFields({
  day,
  month,
  year,
  onChange,
}: {
  day: string;
  month: string;
  year: string;
  onChange: (part: 'day' | 'month' | 'year', value: string) => void;
}) {
  const s = useStrings();
  const digits = (part: 'day' | 'month' | 'year') => (v: string) => onChange(part, v.replace(/\D/g, ''));
  return (
    <View style={[styles.dateRow, styles.dateTop]}>
      <View style={styles.short}>
        <Field label={s.birthDay} value={day} onChangeText={digits('day')} keyboardType="number-pad" maxLength={2} placeholder="12" />
      </View>
      <View style={styles.short}>
        <Field label={s.birthMonth} value={month} onChangeText={digits('month')} keyboardType="number-pad" maxLength={2} placeholder="06" />
      </View>
      <View style={styles.long}>
        <Field label={s.birthYear} value={year} onChangeText={digits('year')} keyboardType="number-pad" maxLength={4} placeholder="2027" />
      </View>
    </View>
  );
}

// The big number on the right of a countdown: days left, "Tomorrow", or a pulsing "Today!".
function DaysLeft({ countdown, tone }: { countdown: Countdown; tone: Tone }) {
  const s = useStrings();
  const color = Tones[tone].color;
  if (countdown.daysLeft === 0)
    return (
      <Pulse from={0.94} to={1.08} duration={1100}>
        <Text style={[styles.today, { color }]}>{s.countdownToday}</Text>
      </Pulse>
    );
  if (countdown.daysLeft === 1) return <Text style={[styles.today, { color }]}>{s.countdownTomorrow}</Text>;
  return (
    <View style={styles.days}>
      <Text style={[styles.daysNumber, { color }]}>{countdown.daysLeft}</Text>
      <Text style={styles.daysLabel}>{s.countdownDays(countdown.daysLeft)}</Text>
    </View>
  );
}

export function CountdownRow({ countdown, index = 0 }: { countdown: Countdown; index?: number }) {
  const s = useStrings();
  const look = COUNTDOWN_LOOK[countdown.kind];
  const tone = countdown.past ? 'lavender' : look.tone;
  const when = s.date(countdown.past ? countdown.date : countdown.nextDate);
  return (
    <Tap
      accessibilityRole="button"
      accessibilityLabel={countdown.title}
      scaleTo={0.97}
      onPress={() => {
        tapFeedback();
        router.push({ pathname: '/countdowns/edit', params: { id: countdown.id } });
      }}
      style={[styles.row, countdown.past && styles.past]}>
      <Pop delay={120 + index * 80}>
        <LinearGradient colors={Tones[tone].gradient} style={styles.icon}>
          <Text style={styles.iconGlyph}>{look.icon}</Text>
        </LinearGradient>
      </Pop>
      <View style={styles.rowText}>
        <Text style={styles.rowTitle} numberOfLines={2}>
          {countdown.title}
        </Text>
        <Text style={styles.rowDate} numberOfLines={2}>
          {countdown.years > 0 ? `${when} · ${s.countdownYears(countdown.years)}` : when}
        </Text>
      </View>
      {!countdown.past && <DaysLeft countdown={countdown} tone={tone} />}
    </Tap>
  );
}

// On Today: the nearest countdowns, or an invitation to add the first one.
export function CountdownsCard({ pollMs }: { pollMs: number }) {
  const s = useStrings();
  const list = useQuery({ queryKey: ['countdowns'], queryFn: api.countdowns, refetchInterval: pollMs });
  if (!list.data) return null;
  const items = list.data.items;

  if (items.length === 0)
    return (
      <Card tone="sky">
        <T variant="label">{s.countdownsKicker}</T>
        <T variant="heading">{s.countdownsEmptyTitle}</T>
        <T variant="secondary">{s.countdownsEmptyHint}</T>
        <Button title={s.addCountdown} variant="ghost" onPress={() => router.push('/countdowns/edit')} />
      </Card>
    );

  const tone = items[0].daysLeft === 0 ? COUNTDOWN_LOOK[items[0].kind].tone : 'sky';
  return (
    <Card tone={tone}>
      <View style={styles.cardHead}>
        <T variant="label" style={styles.flex}>
          {s.countdownsKicker}
        </T>
        <Tap accessibilityRole="link" hitSlop={8} onPress={() => router.push('/countdowns')}>
          <Text style={[styles.all, { color: Tones[tone].color }]}>{s.countdownsAll} ›</Text>
        </Tap>
      </View>
      {items.slice(0, ON_TODAY).map((c, i) => (
        <CountdownRow key={c.id} countdown={c} index={i} />
      ))}
    </Card>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  dateRow: { flexDirection: 'row', gap: Spacing.two },
  dateTop: { marginTop: Spacing.two },
  short: { flex: 1 },
  long: { flex: 1.6 },
  cardHead: { flexDirection: 'row', alignItems: 'center' },
  all: { fontSize: 14, fontWeight: '700' },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.three,
    paddingVertical: Spacing.two,
  },
  past: { opacity: 0.6 },
  icon: { width: 48, height: 48, borderRadius: Radius.sm, alignItems: 'center', justifyContent: 'center' },
  iconGlyph: { fontSize: 24 },
  rowText: { flex: 1, gap: 2 },
  rowTitle: { color: Colors.text, fontSize: 17, lineHeight: 22, fontWeight: '700' },
  rowDate: { color: Colors.textSecondary, fontSize: 14, lineHeight: 20 },
  days: { alignItems: 'flex-end', minWidth: 56 },
  daysNumber: { fontSize: 30, lineHeight: 34, fontWeight: '800', fontVariant: ['tabular-nums'] },
  daysLabel: { color: Colors.textSecondary, fontSize: 13, lineHeight: 16 },
  today: { fontSize: 18, fontWeight: '800' },
});
