import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { LinearGradient } from 'expo-linear-gradient';
import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { RefreshControl, StyleSheet, Text, View } from 'react-native';
import Animated, { FadeInDown } from 'react-native-reanimated';

import { api } from '@/api/client';
import type { CalendarEvent, CalendarPlan } from '@/api/types';
import {
  addDays,
  busyOn,
  covers,
  eventText,
  gridOf,
  Legend,
  localToday,
  MonthGrid,
  PLAN_ICON,
  usePeople,
  weekdayOf,
  type People,
} from '@/components/calendar';
import { Tap, tapFeedback } from '@/components/motion';
import { Button, Card, ErrorText, RoundButton, Screen, T, TopBar } from '@/components/ui';
import { Colors, Radius, Tones } from '@/constants/theme';
import { useStrings } from '@/i18n';
import { usePullRefresh } from '@/refresh';
import { openPaywall } from '@/upsells';

// A partner's new plan shows up without a manual refresh.
const POLL_MS = 30_000;

// How far ahead the "free together" hint looks.
const FREE_AHEAD = 14;

// The couple's shared calendar: each partner's plans as bars in their own colour under every day, the
// day picked below it with what is on, and a hint for the coming days both are free.
export default function Calendar() {
  const s = useStrings();
  const { day } = useLocalSearchParams<{ day?: string }>();
  const [refreshing, refresh] = usePullRefresh();
  const start = day ?? localToday();
  const [view, setView] = useState({ year: Number(start.slice(0, 4)), month: Number(start.slice(5, 7)), direction: 0 as -1 | 0 | 1 });
  const [selected, setSelected] = useState(start);

  const { from, to } = gridOf(view.year, view.month);
  const range = useQuery({
    queryKey: ['calendar', from, to],
    queryFn: () => api.calendar(from, to),
    refetchInterval: POLL_MS,
    placeholderData: keepPreviousData,
  });
  const today = range.data?.today ?? localToday();
  const ahead = useQuery({
    queryKey: ['calendar', today, addDays(today, FREE_AHEAD - 1)],
    queryFn: () => api.calendar(today, addDays(today, FREE_AHEAD - 1)),
    refetchInterval: POLL_MS,
  });

  const turn = (dir: -1 | 1) => {
    const m = view.month + dir;
    const next = m < 1 ? { year: view.year - 1, month: 12 } : m > 12 ? { year: view.year + 1, month: 1 } : { year: view.year, month: m };
    setView({ ...next, direction: dir });
    // The picked day follows to the new month: today if it is there, else the 1st.
    const prefix = `${next.year}-${String(next.month).padStart(2, '0')}`;
    setSelected(today.startsWith(prefix) ? today : `${prefix}-01`);
  };
  const goToday = () => {
    setView({ year: Number(today.slice(0, 4)), month: Number(today.slice(5, 7)), direction: 0 });
    setSelected(today);
  };

  const data = range.data;
  const plans = data?.plans ?? [];
  const events = data?.events ?? [];
  const atLimit = data ? !data.canCreate : false;
  const add = (date: string, extra?: string) => {
    if (atLimit) openPaywall('calendar');
    else router.push(`/calendar/edit?date=${date}${extra ?? ''}`);
  };
  const showingToday = view.year === Number(today.slice(0, 4)) && view.month === Number(today.slice(5, 7));

  return (
    <Screen
      refreshControl={
        <RefreshControl refreshing={refreshing} onRefresh={() => refresh(Promise.all([range.refetch(), ahead.refetch()]))} tintColor={Colors.accent} />
      }>
      <TopBar
        title={s.calendar}
        onBack={() => router.back()}
        right={<RoundButton label={s.newPlan} glyph="+" onPress={() => add(selected >= today ? selected : today)} />}
      />

      <FreeTogether plans={ahead.data?.plans} today={today} onPlan={(d) => add(d, '&kind=date&who=both')} />

      <Card>
        <View style={styles.monthRow}>
          <Arrow glyph="‹" label="‹" onPress={() => turn(-1)} />
          <Tap accessibilityRole="button" onPress={goToday} style={styles.monthTitle}>
            <T variant="heading" style={styles.center}>
              {s.calendarMonth(view.month, view.year)}
            </T>
            {!showingToday && <Text style={styles.todayLink}>{s.calendarToday}</Text>}
          </Tap>
          <Arrow glyph="›" label="›" onPress={() => turn(1)} />
        </View>
        <Legend />
        <MonthGrid
          year={view.year}
          month={view.month}
          direction={view.direction}
          today={today}
          selected={selected}
          plans={plans}
          events={events}
          onSelect={setSelected}
          onSwipe={turn}
        />
        <ErrorText error={range.error} />
      </Card>

      <DayPanel
        key={selected}
        day={selected}
        today={today}
        plans={plans.filter((p) => covers(p, selected))}
        events={events.filter((e) => e.date === selected)}
        onAdd={() => add(selected)}
      />

      {atLimit && data?.limit != null && (
        <Card tone="gold">
          <T variant="heading">{s.calendarLimitTitle(data.limit, data.plan)}</T>
          <T variant="secondary">{s.calendarLimitHint(data.plan === 'plus' ? 'Premium' : 'Plus', data.plan === 'plus' ? null : 50)}</T>
          <Button title={s.goalLimitCta(data.plan === 'plus' ? 'Premium' : 'Plus')} variant="ghost" onPress={() => openPaywall('calendar')} />
        </Card>
      )}

      <Tap accessibilityRole="button" onPress={() => router.push('/countdowns')} style={styles.countdownsLink}>
        <Text style={styles.countdownsText}>⏳ {s.planCountdowns} ›</Text>
      </Tap>
    </Screen>
  );
}

function Arrow({ glyph, label, onPress }: { glyph: string; label: string; onPress: () => void }) {
  return (
    <Tap
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={() => {
        tapFeedback();
        onPress();
      }}
      scaleTo={0.85}
      style={styles.arrow}>
      <Text style={styles.arrowText}>{glyph}</Text>
    </Tap>
  );
}

// The coming days nobody has plans on, weekends first: an invitation to keep one for each other.
function FreeTogether({ plans, today, onPlan }: { plans?: CalendarPlan[]; today: string; onPlan: (day: string) => void }) {
  const s = useStrings();
  if (!plans) return null;
  const days = Array.from({ length: FREE_AHEAD }, (_, i) => addDays(today, i)).filter((d) => !busyOn(plans, d).any);
  const weekend = days.filter((d) => weekdayOf(d) >= 5);
  const picks = (weekend.length > 0 ? weekend : days).slice(0, 2);
  return (
    <Card tone="mint">
      <View style={styles.freeRow}>
        <Text style={styles.freeIcon}>💞</Text>
        <View style={styles.flex}>
          <T variant="label">{s.calendarFreeTitle}</T>
          <T variant="secondary">
            {picks.length > 0 ? s.calendarFreeHint(picks.map((d) => s.calendarShortDay(d)).join(' · ')) : s.calendarFreeNone}
          </T>
        </View>
      </View>
      {picks.length > 0 && <Button title={s.calendarPlanDate} variant="ghost" onPress={() => onPlan(picks[0])} />}
    </Card>
  );
}

// The picked day: who is free, the couple's dates on it, and every plan, tap to change.
function DayPanel({
  day,
  today,
  plans,
  events,
  onAdd,
}: {
  day: string;
  today: string;
  plans: CalendarPlan[];
  events: CalendarEvent[];
  onAdd: () => void;
}) {
  const s = useStrings();
  const people = usePeople();
  const busy = busyOn(plans, day);
  const status = busy.together
    ? s.calendarTogether
    : busy.me && busy.partner
      ? s.calendarBothBusy
      : busy.partner
        ? s.calendarPartnerBusy(people.partner.name)
        : busy.me
          ? s.calendarMeBusy(people.partner.name)
          : s.calendarBothFree;
  const statusTone = busy.together ? 'gold' : !busy.any ? 'mint' : busy.me && busy.partner ? 'coral' : busy.partner ? people.partner.tone : people.me.tone;

  return (
    <Animated.View entering={FadeInDown.duration(260)}>
      <Card>
        <View style={styles.dayHead}>
          <T variant="heading" style={styles.flex}>
            {s.calendarDay(day)}
          </T>
          {day === today && (
            <View style={[styles.pill, { backgroundColor: Tones.pink.wash[0], borderColor: Tones.pink.border }]}>
              <Text style={[styles.pillText, { color: Colors.accent }]}>{s.calendarToday}</Text>
            </View>
          )}
        </View>
        <View style={[styles.status, { backgroundColor: Tones[statusTone].wash[0], borderColor: Tones[statusTone].border }]}>
          <Text style={[styles.statusText, { color: Tones[statusTone].color }]}>{status}</Text>
        </View>

        {events.map((e, i) => {
          const { icon, text } = eventText(s, e, people.partner.name);
          return (
            <Tap
              key={`${e.kind}-${i}`}
              accessibilityRole={e.countdownId ? 'button' : undefined}
              disabled={!e.countdownId}
              onPress={() => router.push(`/countdowns/edit?id=${e.countdownId}`)}
              style={styles.event}>
              <Text style={styles.eventIcon}>{icon}</Text>
              <Text style={styles.eventText}>{text}</Text>
            </Tap>
          );
        })}

        {plans.map((p, i) => (
          <PlanRow key={p.id} plan={p} day={day} people={people} index={i} />
        ))}

        {plans.length === 0 && events.length === 0 && <T variant="small">{day >= today ? s.calendarHowTo : s.calendarEmptyDay}</T>}

        {day >= today && <Button title={`＋ ${s.calendarAddForDay}`} variant="ghost" onPress={onAdd} />}
      </Card>
    </Animated.View>
  );
}

function PlanRow({ plan, day, people, index }: { plan: CalendarPlan; day: string; people: People; index: number }) {
  const s = useStrings();
  const tone = Tones[people.toneOf(plan.who)];
  const when = [
    plan.time ?? s.calendarAllDay,
    plan.endDate !== plan.date ? (plan.endDate === day ? null : s.calendarUntil(plan.endDate)) : null,
  ]
    .filter(Boolean)
    .join(' · ');
  return (
    <Animated.View entering={FadeInDown.delay(60 + index * 50).duration(260)}>
      <Tap
        accessibilityRole="button"
        accessibilityLabel={`${plan.title}, ${people.nameOf(plan.who)}, ${when}`}
        onPress={() => {
          tapFeedback();
          router.push(`/calendar/edit?id=${plan.id}&date=${plan.date}`);
        }}
        style={[styles.plan, { borderColor: tone.border }]}>
        <LinearGradient colors={tone.wash} start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }} style={StyleSheet.absoluteFill} />
        <LinearGradient colors={tone.gradient} style={styles.planBar} />
        <Text style={styles.planIcon}>{PLAN_ICON[plan.kind]}</Text>
        <View style={styles.flex}>
          <Text style={styles.planTitle} numberOfLines={2}>
            {plan.title}
          </Text>
          <Text style={styles.planMeta}>{when}</Text>
        </View>
        <View style={[styles.pill, { borderColor: tone.border }]}>
          <Text style={[styles.pillText, { color: tone.color }]} numberOfLines={1}>
            {people.nameOf(plan.who)}
          </Text>
        </View>
      </Tap>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  center: { textAlign: 'center' },
  monthRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  monthTitle: { flex: 1, alignItems: 'center' },
  todayLink: { color: Colors.accent, fontSize: 12, fontWeight: '700' },
  arrow: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: Colors.surfaceStrong,
  },
  arrowText: { color: Colors.text, fontSize: 22, lineHeight: 26, fontWeight: '600' },
  freeRow: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  freeIcon: { fontSize: 28 },
  dayHead: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  status: { alignSelf: 'flex-start', paddingHorizontal: 12, paddingVertical: 5, borderRadius: Radius.pill, borderWidth: 1 },
  statusText: { fontSize: 13, fontWeight: '800' },
  event: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 2 },
  eventIcon: { fontSize: 18 },
  eventText: { color: Colors.text, fontSize: 15, fontWeight: '600', flex: 1 },
  plan: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingVertical: 10,
    paddingRight: 10,
    paddingLeft: 16,
    borderRadius: Radius.md,
    borderWidth: 1,
    overflow: 'hidden',
  },
  planBar: { position: 'absolute', left: 0, top: 0, bottom: 0, width: 5 },
  planIcon: { fontSize: 20 },
  planTitle: { color: Colors.text, fontSize: 15, fontWeight: '700' },
  planMeta: { color: Colors.textSecondary, fontSize: 13 },
  pill: { paddingHorizontal: 10, paddingVertical: 3, borderRadius: Radius.pill, borderWidth: 1, maxWidth: 110 },
  pillText: { fontSize: 12, fontWeight: '800' },
  countdownsLink: { alignSelf: 'center', paddingVertical: 6, paddingHorizontal: 14 },
  countdownsText: { color: Colors.sky, fontSize: 14, fontWeight: '700' },
});
