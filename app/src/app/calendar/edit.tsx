import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { LinearGradient } from 'expo-linear-gradient';
import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { Alert, Platform, ScrollView, StyleSheet, Text, View } from 'react-native';

import { api, ApiError } from '@/api/client';
import type { CalendarPlan, PlanKind, PlanWho } from '@/api/types';
import { addDays, busyOn, daysBetween, localToday, PLAN_ICON, PLAN_KINDS, usePeople, weekdayOf } from '@/components/calendar';
import { Tap, tapFeedback } from '@/components/motion';
import { Button, Card, Centered, Chip, ErrorText, Field, Screen, T, TopBar } from '@/components/ui';
import { Colors, Radius, Spacing, Tones } from '@/constants/theme';
import { useStrings } from '@/i18n';
import { openPaywall } from '@/upsells';

// The days offered to pick from, and the longest a plan may last (the server allows 14).
const STRIP_DAYS = 60;
const MAX_DAYS = 14;

// Every half hour from 7:00 to 23:30; the whole day comes first.
const TIMES = Array.from({ length: 34 }, (_, i) => `${String(7 + Math.floor(i / 2)).padStart(2, '0')}:${i % 2 ? '30' : '00'}`);

// Adds a plan, or changes one when opened with its id. Each partner adds and changes only their own plans,
// and both change shared ones; the partner's plan opens read-only. A past one (its last day is over) opens
// read-only too and stays on the calendar, like a reached goal.
export default function EditPlan() {
  const s = useStrings();
  const { id, date } = useLocalSearchParams<{ id?: string; date?: string }>();
  const today = localToday();
  // The coming two months: the plan opened for editing is among them, and the day strip shows who is busy.
  const ahead = useQuery({
    queryKey: ['calendar', today, addDays(today, STRIP_DAYS - 1)],
    queryFn: () => api.calendar(today, addDays(today, STRIP_DAYS - 1)),
  });
  const around = date ?? today;
  const near = useQuery({
    queryKey: ['calendar', 'plan', id],
    queryFn: () => api.calendar(addDays(around, -45), addDays(around, 45)),
    enabled: !!id,
  });
  const existing = id ? [...(ahead.data?.plans ?? []), ...(near.data?.plans ?? [])].find((p) => p.id === id) : undefined;

  if (id && (ahead.isPending || near.isPending)) return <Centered />;
  if (id && !existing)
    return (
      <Screen>
        <TopBar title={s.editPlan} onBack={() => router.back()} />
        {ahead.error ? <ErrorText error={ahead.error} /> : <T variant="secondary">{s.planGone}</T>}
      </Screen>
    );
  return <Form key={existing?.id ?? 'new'} existing={existing} busyPlans={ahead.data?.plans ?? []} />;
}

function Form({ existing, busyPlans }: { existing?: CalendarPlan; busyPlans: CalendarPlan[] }) {
  const s = useStrings();
  const people = usePeople();
  const queryClient = useQueryClient();
  const params = useLocalSearchParams<{ date?: string; kind?: PlanKind; who?: PlanWho }>();
  const today = localToday();

  const [who, setWho] = useState<PlanWho>(existing?.who ?? (params.who === 'both' ? 'both' : 'me'));
  const [kind, setKind] = useState<PlanKind>(existing?.kind ?? params.kind ?? 'other');
  const [title, setTitle] = useState(existing?.title ?? '');
  const [date, setDate] = useState(existing?.date ?? (params.date && params.date >= today ? params.date : today));
  const [length, setLength] = useState(existing ? daysBetween(existing.date, existing.endDate) + 1 : 1);
  const [time, setTime] = useState<string | null>(existing?.time ?? null);

  const done = () => {
    void queryClient.invalidateQueries({ queryKey: ['calendar'] });
    router.back();
  };
  const save = useMutation({
    mutationFn: () => {
      const input = { title: title.trim(), kind, who, date, endDate: addDays(date, length - 1), time, allDay: time === null };
      return existing ? api.updatePlan(existing.id, input) : api.createPlan(input);
    },
    onSuccess: done,
  });
  const remove = useMutation({ mutationFn: () => api.deletePlan(existing!.id), onSuccess: done });

  // A full calendar (the partner may have just added a plan) leads to the paywall instead of an error.
  useEffect(() => {
    if (save.error instanceof ApiError && save.error.code === 'calendar_limit') openPaywall('calendar');
  }, [save.error]);

  const askRemoval = () => {
    if (Platform.OS === 'web') {
      if (globalThis.confirm?.(s.planDeleteConfirm)) remove.mutate();
      return;
    }
    Alert.alert(s.planDelete, s.planDeleteConfirm, [
      { text: s.cancel, style: 'cancel' },
      { text: s.planDelete, style: 'destructive', onPress: () => remove.mutate() },
    ]);
  };

  const past = !!existing && (existing.past === true || existing.endDate < today);
  // The partner's own plan is theirs to change (older servers don't send canEdit).
  const theirs = !!existing && !past && (existing.canEdit === false || existing.who === 'partner');
  const locked = past || theirs;
  const tone = people.toneOf(who);
  // A plan already in the past keeps its day on the strip.
  const first = existing && existing.date < today ? existing.date : today;
  const days = Array.from({ length: Math.max(STRIP_DAYS, daysBetween(first, date) + 8) }, (_, i) => addDays(first, i));

  return (
    <Screen>
      <TopBar title={past ? s.pastPlan : theirs ? s.partnerPlan : existing ? s.editPlan : s.newPlan} onBack={() => router.back()} />
      {locked && (
        <Card tone={past ? 'gold' : people.partner.tone}>
          <T variant="secondary">🔒 {past ? s.planPastKept : s.planPartnerOnly}</T>
        </Card>
      )}

      <View pointerEvents={locked ? 'none' : 'auto'} style={[styles.fields, locked && styles.lockedFields]}>

      <View style={styles.group}>
        <T variant="label">{s.planWho}</T>
        <View style={styles.whoRow}>
          {/* A plan is added for oneself or for both; the partner adds their own. */}
          {(locked ? (['me', 'partner', 'both'] as PlanWho[]) : (['me', 'both'] as PlanWho[])).map((w) => {
            const t = Tones[people.toneOf(w)];
            const on = w === who;
            return (
              <Tap
                key={w}
                accessibilityRole="button"
                accessibilityState={{ selected: on }}
                onPress={() => {
                  tapFeedback();
                  setWho(w);
                }}
                style={[styles.who, { borderColor: on ? t.color : t.border }]}>
                <LinearGradient colors={on ? t.gradient : t.wash} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={StyleSheet.absoluteFill} />
                <Text style={styles.whoIcon}>{w === 'both' ? '💞' : w === 'me' ? '🙋' : '👤'}</Text>
                <Text style={[styles.whoText, { color: on ? t.onColor : Colors.text }]} numberOfLines={1}>
                  {people.nameOf(w)}
                </Text>
              </Tap>
            );
          })}
        </View>
      </View>

      <View style={styles.group}>
        <T variant="label">{s.planKind}</T>
        <View style={styles.chips}>
          {PLAN_KINDS.map((k) => (
            <Chip key={k} label={`${PLAN_ICON[k]} ${s.planKinds[k]}`} selected={k === kind} tone={tone} onPress={() => setKind(k)} />
          ))}
        </View>
      </View>

      <Field label={s.planTitleLabel} placeholder={s.planPlaceholders[kind]} value={title} onChangeText={setTitle} maxLength={60} />

      <View style={styles.group}>
        <T variant="label">{s.planDay}</T>
        <DayStrip days={days} selected={date} length={length} plans={busyPlans.filter((p) => p.id !== existing?.id)} onPick={setDate} tone={tone} />
        <T variant="small">{s.calendarDay(date)}{length > 1 ? ` · ${s.calendarUntil(addDays(date, length - 1))}` : ''}</T>
      </View>

      <View style={styles.stepRow}>
        <T variant="body" style={styles.flex}>
          {s.planDays}
        </T>
        <Step glyph="−" disabled={length <= 1} onPress={() => setLength((n) => Math.max(1, n - 1))} />
        <Text style={styles.stepValue}>{s.planDaysCount(length)}</Text>
        <Step glyph="+" disabled={length >= MAX_DAYS} onPress={() => setLength((n) => Math.min(MAX_DAYS, n + 1))} />
      </View>

      <View style={styles.group}>
        <T variant="label">{s.planTime}</T>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.timeRow}>
          <Chip label={s.planAllDay} selected={time === null} tone={tone} onPress={() => setTime(null)} />
          {TIMES.map((t) => (
            <Chip key={t} label={t} selected={time === t} tone={tone} onPress={() => setTime(t)} />
          ))}
        </ScrollView>
      </View>

      </View>

      <ErrorText error={save.error ?? remove.error} />
      {!locked && (
        <Button title={existing ? s.save : s.planCreate} tone={tone} onPress={() => save.mutate()} loading={save.isPending} disabled={!title.trim()} />
      )}
      {existing && !locked && <Button title={s.planDelete} variant="ghost" onPress={askRemoval} loading={remove.isPending} />}
    </Screen>
  );
}

// Days to pick from, side by side. Under each day, small marks show who already has plans then, so a
// free evening for both is easy to spot; the days the new plan will cover light up together.
function DayStrip({
  days,
  selected,
  length,
  plans,
  onPick,
  tone,
}: {
  days: string[];
  selected: string;
  length: number;
  plans: CalendarPlan[];
  onPick: (day: string) => void;
  tone: keyof typeof Tones;
}) {
  const s = useStrings();
  const people = usePeople();
  const t = Tones[tone];
  const last = addDays(selected, length - 1);
  const index = Math.max(0, days.indexOf(selected));
  return (
    <ScrollView
      horizontal
      showsHorizontalScrollIndicator={false}
      contentContainerStyle={styles.strip}
      contentOffset={{ x: Math.max(0, index * 52 - 104), y: 0 }}>
      {days.map((d) => {
        const on = d >= selected && d <= last;
        const busy = busyOn(plans, d);
        const wd = weekdayOf(d);
        return (
          <Tap
            key={d}
            accessibilityRole="button"
            accessibilityLabel={s.calendarDay(d)}
            accessibilityState={{ selected: d === selected }}
            onPress={() => {
              tapFeedback();
              onPick(d);
            }}
            scaleTo={0.9}
            style={[styles.day, { borderColor: on ? t.color : Colors.border }]}>
            {on && <LinearGradient colors={d === selected ? t.gradient : t.wash} style={StyleSheet.absoluteFill} />}
            <Text style={[styles.dayWeek, wd >= 5 && { color: Colors.coral }, d === selected && { color: t.onColor }]}>
              {s.calendarWeekdays[wd]}
            </Text>
            <Text style={[styles.dayNumber, d === selected && { color: t.onColor }]}>{Number(d.slice(8))}</Text>
            <View style={styles.dayDots}>
              {busy.me && <View style={[styles.dot, { backgroundColor: Tones[people.me.tone].color }]} />}
              {busy.partner && <View style={[styles.dot, { backgroundColor: Tones[people.partner.tone].color }]} />}
              {busy.together && <View style={[styles.dot, { backgroundColor: Colors.gold }]} />}
            </View>
          </Tap>
        );
      })}
    </ScrollView>
  );
}

function Step({ glyph, onPress, disabled }: { glyph: string; onPress: () => void; disabled?: boolean }) {
  return (
    <Tap
      accessibilityRole="button"
      accessibilityLabel={glyph}
      disabled={disabled}
      onPress={() => {
        tapFeedback();
        onPress();
      }}
      scaleTo={0.85}
      style={[styles.step, disabled && styles.stepOff]}>
      <Text style={styles.stepGlyph}>{glyph}</Text>
    </Tap>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  fields: { gap: Spacing.three },
  lockedFields: { opacity: 0.6 },
  group: { gap: Spacing.two },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.two },
  whoRow: { flexDirection: 'row', gap: Spacing.two },
  who: {
    flex: 1,
    alignItems: 'center',
    gap: 2,
    paddingVertical: 10,
    paddingHorizontal: 6,
    borderRadius: Radius.md,
    borderWidth: 1.5,
    overflow: 'hidden',
  },
  whoIcon: { fontSize: 20 },
  whoText: { fontSize: 14, fontWeight: '800' },
  strip: { gap: 6, paddingVertical: 2 },
  day: {
    width: 46,
    alignItems: 'center',
    paddingVertical: 8,
    borderRadius: Radius.sm,
    borderWidth: 1,
    overflow: 'hidden',
    gap: 2,
  },
  dayWeek: { color: Colors.textMuted, fontSize: 11, fontWeight: '800' },
  dayNumber: { color: Colors.text, fontSize: 17, fontWeight: '800' },
  dayDots: { flexDirection: 'row', gap: 3, height: 6 },
  dot: { width: 6, height: 6, borderRadius: 3 },
  stepRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  step: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: Colors.surfaceStrong,
    borderWidth: 1,
    borderColor: Colors.border,
  },
  stepOff: { opacity: 0.4 },
  stepGlyph: { color: Colors.text, fontSize: 20, lineHeight: 24, fontWeight: '700' },
  stepValue: { color: Colors.text, fontSize: 15, fontWeight: '700', minWidth: 64, textAlign: 'center' },
  timeRow: { gap: Spacing.two, paddingVertical: 2 },
});
