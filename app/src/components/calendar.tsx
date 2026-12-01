import { useQuery } from '@tanstack/react-query';
import { LinearGradient } from 'expo-linear-gradient';
import { useEffect, useMemo, useRef, useState } from 'react';
import { PanResponder, StyleSheet, Text, View } from 'react-native';
import Animated, { FadeIn, SlideInLeft, SlideInRight } from 'react-native-reanimated';

import { api } from '@/api/client';
import type { CalendarEvent, CalendarPlan, PlanKind, PlanWho } from '@/api/types';
import { Tap, tapFeedback } from '@/components/motion';
import { Colors, Radius, Tones, type Tone } from '@/constants/theme';
import { useStrings, type Strings } from '@/i18n';
import { useSession } from '@/session';

export const PLAN_KINDS: PlanKind[] = ['work', 'friends', 'family', 'sport', 'trip', 'study', 'date', 'other'];

// The server's pushes use the same pictures.
export const PLAN_ICON: Record<PlanKind, string> = {
  work: '💼',
  friends: '🥂',
  family: '🏡',
  sport: '🏃',
  trip: '✈️',
  study: '📚',
  date: '💞',
  other: '📌',
};

// ---- Dates as yyyy-MM-dd, counted in UTC so a time zone never shifts a day. ----

export function isoOf(d: Date) {
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}-${String(d.getUTCDate()).padStart(2, '0')}`;
}

export function parseIso(iso: string) {
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d));
}

export function addDays(iso: string, n: number) {
  const d = parseIso(iso);
  d.setUTCDate(d.getUTCDate() + n);
  return isoOf(d);
}

export function daysBetween(from: string, to: string) {
  return Math.round((parseIso(to).getTime() - parseIso(from).getTime()) / 86_400_000);
}

// Monday 0 ... Sunday 6, as calendars in Kazakhstan start the week.
export function weekdayOf(iso: string) {
  return (parseIso(iso).getUTCDay() + 6) % 7;
}

// The 6 weeks a month view shows: from the Monday on or before the 1st, 42 days.
export function gridOf(year: number, month: number) {
  const first = isoOf(new Date(Date.UTC(year, month - 1, 1)));
  const from = addDays(first, -weekdayOf(first));
  return { from, to: addDays(from, 41) };
}

export function localToday() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

export const covers = (p: CalendarPlan, day: string) => p.date <= day && p.endDate >= day;

// ---- Whose colour is whose. ----

// Each person keeps one colour everywhere, the same on both phones: pink for her, sky blue for him
// (from the profile's gender), and gold for what the two of them do together. When the genders don't
// tell them apart, the reader is sky and the partner pink.
export type People = {
  me: { name: string; tone: Tone };
  partner: { name: string; tone: Tone };
  both: { name: string; tone: Tone };
  toneOf: (who: PlanWho) => Tone;
  nameOf: (who: PlanWho) => string;
};

export function usePeople(): People {
  const s = useStrings();
  const { user } = useSession();
  const couple = useQuery({ queryKey: ['couple'], queryFn: api.couple });
  const partner = couple.data?.partner;
  return useMemo(() => {
    const mine = user?.gender ?? null;
    const theirs = partner?.gender ?? null;
    const byGender = mine && theirs && mine !== theirs;
    const meTone: Tone = byGender ? (mine === 'female' ? 'pink' : 'sky') : 'sky';
    const partnerTone: Tone = byGender ? (theirs === 'female' ? 'pink' : 'sky') : 'pink';
    const people = {
      me: { name: s.calendarYou, tone: meTone },
      partner: { name: partner?.name ?? s.partnerFallback, tone: partnerTone },
      both: { name: s.calendarBoth, tone: 'gold' as Tone },
    };
    return {
      ...people,
      toneOf: (who: PlanWho) => (who === 'both' ? people.both.tone : who === 'me' ? meTone : partnerTone),
      nameOf: (who: PlanWho) => (who === 'both' ? people.both.name : who === 'me' ? people.me.name : people.partner.name),
    };
  }, [user?.gender, partner?.gender, partner?.name, s]);
}

// Who is busy on a day: "me", "partner", both of them on separate plans, or a plan together.
export function busyOn(plans: CalendarPlan[], day: string) {
  const on = plans.filter((p) => covers(p, day));
  return {
    me: on.some((p) => p.who === 'me'),
    partner: on.some((p) => p.who === 'partner'),
    together: on.some((p) => p.who === 'both'),
    any: on.length > 0,
  };
}

// What a calendar day from another feature says, in the reader's language.
export function eventText(s: Strings, e: CalendarEvent, partnerName: string): { icon: string; text: string } {
  switch (e.kind) {
    case 'birthday':
      return { icon: '🎂', text: e.who === 'me' ? s.calendarEvents.birthday_me : s.calendarEvents.birthday_partner(partnerName) };
    case 'anniversary':
      return {
        icon: '💞',
        text: e.slug === 'together' ? s.calendarEvents.anniversaryTogether(e.years ?? 1) : s.calendarEvents.anniversary(e.years ?? 1),
      };
    case 'milestone':
      return { icon: '✨', text: s.calendarEvents.milestone(e.days ?? 100) };
    case 'countdown':
      return { icon: '⏳', text: e.title ?? '' };
    default: {
      const text = (s.calendarEvents as Record<string, unknown>)[e.slug ?? ''];
      return { icon: '🎉', text: typeof text === 'string' ? text : '' };
    }
  }
}

// The little picture in a day's corner: a birthday wins, then a countdown, then the rest.
function eventGlyph(events: CalendarEvent[]) {
  if (events.some((e) => e.kind === 'birthday')) return '🎂';
  if (events.some((e) => e.kind === 'countdown')) return '⏳';
  if (events.some((e) => e.kind === 'anniversary' || e.kind === 'milestone')) return '💞';
  if (events.some((e) => e.kind === 'holiday')) return '🎉';
  return null;
}

// ---- The month grid. ----

type Lane = { tone: Tone; start: boolean; end: boolean } | null;

// One lane per partner under each day. A plan shows as a bar in its owner's colour that runs on across
// the days it lasts, rounded where it starts and ends (and at the edges of a week); a plan together
// fills both lanes in gold. Several plans on one day share the bar.
function lanesFor(plans: CalendarPlan[], day: string, people: People): [Lane, Lane] {
  const lane = (who: 'me' | 'partner'): Lane => {
    const has = (d: string) => plans.some((p) => covers(p, d) && p.who === who);
    const together = (d: string) => plans.some((p) => covers(p, d) && p.who === 'both');
    const on = (d: string) => has(d) || together(d);
    if (!on(day)) return null;
    const tone = has(day) ? people.toneOf(who) : people.both.tone;
    const wd = weekdayOf(day);
    const same = (d: string) => (has(d) ? people.toneOf(who) : together(d) ? people.both.tone : null) === tone;
    return { tone, start: wd === 0 || !same(addDays(day, -1)), end: wd === 6 || !same(addDays(day, 1)) };
  };
  return [lane('me'), lane('partner')];
}

export function MonthGrid({
  year,
  month,
  direction,
  today,
  selected,
  plans,
  events,
  onSelect,
  onSwipe,
}: {
  year: number;
  month: number;
  // Which way the month just moved, so the new one slides in from that side.
  direction: -1 | 0 | 1;
  today: string;
  selected: string;
  plans: CalendarPlan[];
  events: CalendarEvent[];
  onSelect: (day: string) => void;
  onSwipe: (dir: -1 | 1) => void;
}) {
  const s = useStrings();
  const people = usePeople();
  const { from } = gridOf(year, month);
  const days = Array.from({ length: 42 }, (_, i) => addDays(from, i));
  const monthPrefix = `${year}-${String(month).padStart(2, '0')}`;
  // Five weeks most months: a last week wholly in the next month is left out.
  const weeks = Array.from({ length: 6 }, (_, w) => days.slice(w * 7, w * 7 + 7)).filter((w) => w.some((d) => d.startsWith(monthPrefix)));

  // A sideways swipe over the grid turns the month. The responder is made once; it reaches the latest
  // handler through this ref.
  const swipe = useRef(onSwipe);
  useEffect(() => {
    swipe.current = onSwipe;
  });
  // eslint-disable-next-line react-hooks/refs
  const [pan] = useState(() =>
    PanResponder.create({
      onMoveShouldSetPanResponder: (_, g) => Math.abs(g.dx) > 18 && Math.abs(g.dx) > Math.abs(g.dy) * 1.5,
      onPanResponderRelease: (_, g) => {
        if (Math.abs(g.dx) > 50) swipe.current(g.dx < 0 ? 1 : -1);
      },
    }),
  );

  const entering = direction === 1 ? SlideInRight.duration(260) : direction === -1 ? SlideInLeft.duration(260) : FadeIn.duration(300);

  return (
    <View {...pan.panHandlers}>
      <View style={styles.weekdays}>
        {s.calendarWeekdays.map((w, i) => (
          <Text key={w} style={[styles.weekday, i >= 5 && { color: Colors.coral }]}>
            {w}
          </Text>
        ))}
      </View>
      <Animated.View key={monthPrefix} entering={entering} style={styles.weeks}>
        {weeks.map((week) => (
          <View key={week[0]} style={styles.week}>
            {week.map((day) => {
              const inMonth = day.startsWith(monthPrefix);
              const isToday = day === today;
              const isSelected = day === selected;
              const [mine, theirs] = lanesFor(plans, day, people);
              const glyph = eventGlyph(events.filter((e) => e.date === day));
              const past = day < today;
              return (
                <Tap
                  key={day}
                  accessibilityRole="button"
                  accessibilityLabel={s.calendarDay(day)}
                  accessibilityState={{ selected: isSelected }}
                  onPress={() => {
                    tapFeedback();
                    onSelect(day);
                  }}
                  scaleTo={0.86}
                  style={[styles.cell, !inMonth && styles.outside]}>
                  <View style={[styles.number, isToday && !isSelected && styles.todayRing]}>
                    {isSelected && (
                      <LinearGradient colors={Tones.pink.gradient} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={[StyleSheet.absoluteFill, styles.numberFill]} />
                    )}
                    <Text
                      style={[
                        styles.numberText,
                        weekdayOf(day) >= 5 && { color: Colors.coral },
                        past && !isToday && styles.pastText,
                        isToday && { color: Colors.accent, fontWeight: '800' },
                        isSelected && { color: Tones.pink.onColor, fontWeight: '800' },
                      ]}>
                      {Number(day.slice(8))}
                    </Text>
                  </View>
                  {glyph && <Text style={styles.glyph}>{glyph}</Text>}
                  <View style={[styles.lanes, past && !isToday && styles.pastLanes]}>
                    <LaneBar lane={mine} />
                    <LaneBar lane={theirs} />
                  </View>
                </Tap>
              );
            })}
          </View>
        ))}
      </Animated.View>
    </View>
  );
}

function LaneBar({ lane }: { lane: Lane }) {
  if (!lane) return <View style={styles.laneEmpty} />;
  // A flat colour, so a plan over several days reads as one unbroken bar.
  return <View style={[styles.lane, { backgroundColor: Tones[lane.tone].color }, lane.start && styles.laneStart, lane.end && styles.laneEnd]} />;
}

// The colour key above the grid: who is which colour.
export function Legend() {
  const people = usePeople();
  return (
    <View style={styles.legend}>
      {[people.me, people.partner, people.both].map((p) => (
        <View key={p.name} style={[styles.legendChip, { borderColor: Tones[p.tone].border, backgroundColor: Tones[p.tone].wash[1] }]}>
          <LinearGradient colors={Tones[p.tone].gradient} style={styles.legendDot} />
          <Text style={styles.legendText} numberOfLines={1}>
            {p.name}
          </Text>
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  weekdays: { flexDirection: 'row', marginBottom: 4 },
  weekday: { flex: 1, textAlign: 'center', color: Colors.textMuted, fontSize: 11, fontWeight: '800', letterSpacing: 0.5 },
  weeks: { gap: 2 },
  week: { flexDirection: 'row' },
  cell: { flex: 1, alignItems: 'center', paddingTop: 3, paddingBottom: 4, gap: 4 },
  outside: { opacity: 0.32 },
  number: { width: 32, height: 32, borderRadius: 16, alignItems: 'center', justifyContent: 'center', overflow: 'hidden' },
  numberFill: { borderRadius: 16 },
  todayRing: { borderWidth: 2, borderColor: Colors.accent },
  numberText: { color: Colors.text, fontSize: 15, fontWeight: '600' },
  pastText: { color: Colors.textMuted },
  glyph: { position: 'absolute', top: -1, right: 1, fontSize: 10 },
  lanes: { alignSelf: 'stretch', gap: 2 },
  pastLanes: { opacity: 0.45 },
  lane: { height: 5 },
  laneEmpty: { height: 5 },
  laneStart: { marginLeft: 5, borderTopLeftRadius: 3, borderBottomLeftRadius: 3 },
  laneEnd: { marginRight: 5, borderTopRightRadius: 3, borderBottomRightRadius: 3 },
  legend: { flexDirection: 'row', gap: 6 },
  legendChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: Radius.pill,
    borderWidth: 1,
    flexShrink: 1,
  },
  legendDot: { width: 10, height: 10, borderRadius: 5 },
  legendText: { color: Colors.text, fontSize: 13, fontWeight: '700', flexShrink: 1 },
});
