import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, router } from 'expo-router';
import { useEffect, useRef, useState, type ComponentRef } from 'react';
import { LinearGradient } from 'expo-linear-gradient';
import { Pressable, RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';

import { api } from '@/api/client';
import type { Couple, DailyQuestion, DailyTask, Pet, PetKind, Phase, Plan, Streak, StreakRestore, Today } from '@/api/types';
import { PlanTag } from '@/components/avatar';
import { localToday } from '@/components/calendar';
import { ChallengeRow } from '@/components/challenge';
import { InsightCard } from '@/components/insight';
import { MoodCard } from '@/components/mood';
import { ProposalMoment, ProposeCard } from '@/components/proposal';
import { MOON_PALETTES, Moon, MoonBurst, StarField } from '@/components/moon';
import { Pop, Pulse, Tap, tapFeedback } from '@/components/motion';
import { PetFigure } from '@/components/pet';
import { QuickActions } from '@/components/quick-actions';
import { TourTarget, Walkthrough } from '@/components/walkthrough';
import { Button, Card, Centered, ErrorText, Field, ProgressBar, Screen, T } from '@/components/ui';
import { Colors, Radius, Spacing, Tones, type Tone } from '@/constants/theme';
import { useStrings } from '@/i18n';
import type { Strings } from '@/i18n/ru';
import { registerForPush } from '@/notifications';
import { deviceStore } from '@/device-store';
import { useSession } from '@/session';
import { buyStreakRestore, restorePrice } from '@/purchases';
import { askForReviewAfter, noteFirstSeen } from '@/rate-app';
import { openPaywall, upsells } from '@/upsells';
import { usePullRefresh } from '@/refresh';

// Until the realtime hub exists, poll so a partner's accept or answer shows up without a manual refresh.
const POLL_MS = 30_000;

export default function TodayScreen() {
  const s = useStrings();
  const { user } = useSession();
  const queryClient = useQueryClient();
  const couple = useQuery({ queryKey: ['couple'], queryFn: api.couple });
  const today = useQuery({ queryKey: ['today'], queryFn: api.today, refetchInterval: POLL_MS });
  const [refreshing, refresh] = usePullRefresh();
  const storage = useQuery({ queryKey: ['storage'], queryFn: api.storage });
  const scrollRef = useRef<ComponentRef<typeof ScrollView>>(null);
  const scrollY = useRef(0);

  // Only reachable in a couple, which is when there is something to notify about.
  useEffect(() => {
    registerForPush();
    void noteFirstSeen();
  }, []);

  // A week-plus streak counted today is a happy moment: maybe ask for a store rating (rarely, see rate-app.ts).
  const streakDays = today.data?.streak.days ?? 0;
  const countedToday = !!today.data && today.data.streak.lastDay === today.data.date;
  useEffect(() => {
    if (countedToday && streakDays >= 7) void askForReviewAfter('streak');
  }, [countedToday, streakDays]);

  // The plan and the couple decide which cards show between others (upsells); waiting for
  // them keeps those cards from popping in and shifting the screen after it appears.
  if (today.isPending || storage.isPending || couple.isPending) return <Centered />;
  if (today.isError)
    return (
      <Screen>
        <T variant="heading">{s.somethingWrong}</T>
        <ErrorText error={today.error} />
        <Button title={s.retry} onPress={() => today.refetch()} />
      </Screen>
    );

  const partnerName = couple.data?.partner?.name ?? s.partnerFallback;
  // Soft upsells only reach free couples; until the plan is known, show none.
  const free = storage.data?.plan === 'free';
  return (
    <View style={styles.flex}>
      <Screen
        scrollRef={scrollRef}
        onScrollY={(y) => (scrollY.current = y)}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={() =>
              refresh(
                Promise.all([
                  today.refetch(),
                  queryClient.invalidateQueries({ queryKey: ['mood'] }),
                  queryClient.invalidateQueries({ queryKey: ['proposal'] }),
                  queryClient.invalidateQueries({ queryKey: ['pings'] }),
                  queryClient.invalidateQueries({ queryKey: ['countdowns'] }),
                  queryClient.invalidateQueries({ queryKey: ['calendar'] }),
                  queryClient.invalidateQueries({ queryKey: ['recipes'] }),
                  queryClient.invalidateQueries({ queryKey: ['challenge'] }),
                ]),
              )
            }
            tintColor={Colors.accent}
          />
        }>
        <Header me={user?.name ?? s.someone} emoji={user?.avatarEmoji} partner={partnerName} couple={couple.data ?? null} plan={storage.data?.plan} />
        <ProposalMoment partnerName={partnerName} myGender={user?.gender} pollMs={POLL_MS} />
        <TourTarget key="nav" id="nav">
          <QuickNav premium={storage.data?.plan === 'premium'} />
        </TourTarget>
        <TourTarget key="moon" id="moon">
          <PhaseCard phase={today.data.phase} streak={today.data.streak} date={today.data.date} />
        </TourTarget>
        {free && couple.data && today.data.streak.days >= 7 && (
          <StreakUpsell coupleId={couple.data.id} days={today.data.streak.days} />
        )}
        {today.data.streak.restore && <RestoreCard restore={today.data.streak.restore} streak={today.data.streak.days} />}
        {[today.data.task, ...today.data.moreTasks].map((task, i, tasks) => {
          const card = (
            <TaskCard
              key={task.id}
              task={task}
              index={i}
              last={i === tasks.length - 1}
              tasksPerDay={today.data.tasksPerDay}
              free={free}
            />
          );
          return i === 0 ? (
            <TourTarget key={task.id} id="task">
              {card}
            </TourTarget>
          ) : (
            card
          );
        })}
        <TourTarget key="question" id="question">
          <QuestionCard question={today.data.question} partnerName={partnerName} />
        </TourTarget>
        <ChallengeRow pollMs={POLL_MS} />
        {/* Until there is a pet, the walkthrough points at this invite instead of the floating pet. */}
        {!today.data.streak.pet && (
          <TourTarget key="petCard" id="petCard">
            <PetCard pet={null} />
          </TourTarget>
        )}
        <InsightCard date={today.data.date} />
        <MoodCard partnerName={partnerName} pollMs={POLL_MS} />
        <ProposeCard pollMs={POLL_MS} />
        <LoveQuizNudge partnerName={partnerName} />
        <YearStoryNudge />
      </Screen>
      {/* Over the scroll, in the bottom right: hold and slide to an action. */}
      <QuickActions />
      {/* First launch (and "show the tour" in the profile): a lit walk through what is on Today. */}
      <Walkthrough ready scrollRef={scrollRef} scrollY={scrollY} />
    </View>
  );
}

// "Привет," sits small above the two names, so long names wrap to two lines at most instead of
// pushing the greeting down to four; the screens the couple visits most sit as bright tiles below.
function Header({ me, emoji, partner, couple, plan }: { me: string; emoji?: string | null; partner: string; couple: Couple | null; plan?: Plan }) {
  const s = useStrings();
  return (
    <View style={styles.header}>
      <View style={styles.headerText}>
        <T variant="label" style={{ color: Colors.accent }}>
          {s.hello}
        </T>
        <T variant="title" numberOfLines={2} adjustsFontSizeToFit minimumFontScale={0.7} style={styles.names}>
          {s.greeting(me, partner)}
        </T>
        <View style={styles.meta}>
          {couple && (
            <Link href="/together" asChild>
              <Pressable
                accessibilityRole="link"
                accessibilityLabel={s.a11y.togetherDays(s.daysTogether(couple.daysTogether))}
                hitSlop={10}
                style={styles.together}>
                <Text style={styles.togetherText} maxFontSizeMultiplier={1.6}>
                  ♥ {s.daysTogether(couple.daysTogether)} ›
                </Text>
              </Pressable>
            </Link>
          )}
          {plan && (
            <Link href="/profile" asChild>
              <Pressable accessibilityRole="link" accessibilityLabel={`${s.planTagLabel(plan)}. ${s.a11y.planTag}`} hitSlop={10}>
                <PlanTag plan={plan} />
              </Pressable>
            </Link>
          )}
        </View>
      </View>
      <TourTarget id="profile">
      <Tap
        accessibilityRole="button"
        accessibilityLabel={s.profile}
        onPress={() => {
          tapFeedback();
          router.push('/profile');
        }}
        scaleTo={0.88}
        style={styles.profileButton}>
        {/* Your own initial (or emoji) reads as "me, my settings" better than a menu glyph. */}
        <LinearGradient colors={Tones.pink.gradient} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={styles.profileFace}>
          <Text maxFontSizeMultiplier={1.2} style={[styles.profileGlyph, !emoji && { color: Tones.pink.onColor }]}>{emoji || me.trim().charAt(0).toUpperCase()}</Text>
        </LinearGradient>
      </Tap>
      </TourTarget>
    </View>
  );
}

type NavItem = {
  href: '/memories' | '/goals' | '/achievements' | '/recipes' | '/calendar' | '/lists' | '/ping' | '/ai-picks';
  glyph: string;
  tone: Tone;
  label: (s: Strings) => string;
};

// Two rows of four, so Today keeps only the daily loop and everything else is one tap away: the
// couple's own things first, then the everyday ones (the shared calendar, which holds the countdowns too,
// lists with shopping and home to-dos,
// the "thinking of you" ping, AI picks).
const NAV: NavItem[][] = [
  [
    { href: '/memories', glyph: '✦', tone: 'pink', label: (s) => s.memories },
    { href: '/goals', glyph: '◎', tone: 'mint', label: (s) => s.navGoals },
    { href: '/achievements', glyph: '★', tone: 'gold', label: (s) => s.achievements },
    { href: '/recipes', glyph: '♨', tone: 'coral', label: (s) => s.navRecipes },
  ],
  [
    { href: '/calendar', glyph: '☷', tone: 'sky', label: (s) => s.navCalendar },
    { href: '/lists', glyph: '☰', tone: 'lavender', label: (s) => s.navLists },
    { href: '/ping', glyph: '♥', tone: 'pink', label: (s) => s.navPing },
    { href: '/ai-picks', glyph: '✧', tone: 'gold', label: (s) => s.navPicks },
  ],
];

// A small corner note on a tile, so what the Today cards used to say is still seen at a glance: plans
// on the calendar today (or days to the nearest countdown when there are none), new things in the lists.
function useNavBadges(): Partial<Record<NavItem['href'], string>> {
  const s = useStrings();
  const countdowns = useQuery({ queryKey: ['countdowns'], queryFn: api.countdowns, refetchInterval: POLL_MS });
  const day = localToday();
  const calendar = useQuery({ queryKey: ['calendar', day, day], queryFn: () => api.calendar(day, day), refetchInterval: POLL_MS });
  const lists = useQuery({ queryKey: ['lists'], queryFn: api.lists, refetchInterval: POLL_MS });
  const badges: Partial<Record<NavItem['href'], string>> = {};
  const next = countdowns.data?.items[0];
  const plansToday = calendar.data?.plans.length ?? 0;
  if (plansToday > 0) badges['/calendar'] = s.number(plansToday);
  else if (next)
    badges['/calendar'] =
      next.daysLeft === 0 ? s.countdownToday : next.daysLeft === 1 ? s.countdownTomorrow : s.navCountdownDays(next.daysLeft);
  const fresh = lists.data?.items.reduce((n, l) => n + l.new, 0) ?? 0;
  if (fresh > 0) badges['/lists'] = s.number(fresh);
  return badges;
}

function QuickNav({ premium }: { premium: boolean }) {
  const s = useStrings();
  // AI picks are Premium: other plans see the tile with a lock, and it opens the paywall.
  const badges = { ...useNavBadges(), ...(premium ? {} : { '/ai-picks': '🔒' }) };
  // A screen reader hears what the lock means, not the emoji's name.
  const spoken = (badge: string) => (badge === '🔒' ? s.a11y.premiumOnly : badge);
  return (
    <View style={styles.navRows}>
      {NAV.map((row, r) => (
        <View key={r} style={styles.nav}>
          {row.map((item, i) => {
            const tone = Tones[item.tone];
            const badge = badges[item.href];
            return (
              <Tap
                key={item.href}
                accessibilityRole="button"
                accessibilityLabel={badge ? `${item.label(s)}, ${spoken(badge)}` : item.label(s)}
                onPress={() => {
                  tapFeedback();
                  if (item.href === '/ai-picks' && !premium) openPaywall('ai');
                  else router.push(item.href);
                }}
                style={styles.navItem}>
                <LinearGradient colors={tone.wash} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={[styles.navTile, { borderColor: tone.border }]}>
                  <Pop delay={200 + (r * 4 + i) * 60}>
                    <LinearGradient colors={tone.gradient} style={styles.navIcon}>
                      <Text maxFontSizeMultiplier={1.2} style={[styles.navGlyph, { color: tone.onColor }]}>
                        {item.glyph}
                      </Text>
                    </LinearGradient>
                  </Pop>
                  {/* Grows with the font size setting, a little: four tiles share a row. */}
                  <Text style={styles.navLabel} numberOfLines={2} maxFontSizeMultiplier={1.5}>
                    {item.label(s)}
                  </Text>
                </LinearGradient>
                {badge && (
                  <View style={[styles.navBadge, { backgroundColor: tone.color }]}>
                    <Text style={[styles.navBadgeText, { color: tone.onColor }]} numberOfLines={1} maxFontSizeMultiplier={1.3}>
                      {badge}
                    </Text>
                  </View>
                )}
              </Tap>
            );
          })}
        </View>
      ))}
    </View>
  );
}

// How much of the moon is lit, so the shape matches the phase's name: a thin sliver growing at the new
// moon, a crescent, half at the first quarter, a fat gibbous, then full (and the supermoon).
const MOON_LIGHT: [number, number][] = [
  [0.06, 0.16],
  [0.18, 0.4],
  [0.46, 0.6],
  [0.66, 0.93],
];
function moonLight(p: Phase) {
  const band = MOON_LIGHT[p.index];
  return band ? band[0] + (band[1] - band[0]) * p.fill : 1;
}

// Remembers the last phase this phone saw, so reaching a new one bursts into sparks once.
const PHASE_SEEN_KEY = 'moon.phaseSeen';
function useNewPhase(phase: Phase) {
  const step = phase.cycle * 10 + phase.index;
  const [burst, setBurst] = useState(false);
  useEffect(() => {
    let live = true;
    void deviceStore.read(PHASE_SEEN_KEY).then((seen) => {
      if (!live) return;
      if (seen !== null && Number(seen) < step) setBurst(true);
      if (seen === null || Number(seen) !== step) void deviceStore.write(PHASE_SEEN_KEY, String(step));
    });
    return () => {
      live = false;
    };
  }, [step]);
  return burst;
}

function PhaseCard({ phase, streak, date }: { phase: Phase; streak: Streak; date: string }) {
  const s = useStrings();
  const burst = useNewPhase(phase);
  return (
    <Card tone="gold" style={styles.phaseCard}>
      <StarField color={MOON_PALETTES[phase.index]?.lit} glow={MOON_PALETTES[phase.index]?.glow} />
      <View style={styles.phaseRow}>
        {/* The phase's name beside it says what the drawing shows. */}
        <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
          <Moon fill={moonLight(phase)} glow={phase.index === 5} phase={phase.index} ring={phase.nextAt !== null ? phase.fill : 1} size={72} />
          <MoonBurst size={72} color={MOON_PALETTES[phase.index]?.glow ?? Colors.gold} play={burst} />
        </View>
        <View style={styles.phaseText}>
          {phase.cycle > 1 && <T variant="label">{s.cycle(phase.cycle)}</T>}
          <T variant="heading" numberOfLines={2} adjustsFontSizeToFit minimumFontScale={0.8}>
            {s.phases[phase.index]?.name ?? phase.name}
          </T>
          <T variant="small">{s.phases[phase.index]?.moon ?? phase.moon}</T>
        </View>
        <Pop delay={250}>
          <Text style={styles.nur} accessibilityLabel={s.a11y.nur(s.number(phase.earned))} maxFontSizeMultiplier={1.5}>
            {s.number(phase.earned)}
            {'\n'}
            <Text style={styles.nurUnit}>{s.nur}</Text>
          </Text>
        </Pop>
      </View>
      {phase.nextAt !== null && phase.nextName && (
        <View style={styles.next}>
          <ProgressBar percent={phase.fill * 100} />
          <T variant="small">
            {s.toNextPhase(phase.nextAt - phase.earned, s.phases[(phase.index + 1) % s.phases.length]?.name ?? phase.nextName)}
          </T>
        </View>
      )}
      <StreakToday streak={streak} date={date} />
    </Card>
  );
}

// Today at a glance: the day counts once both partners did something shared. Counted: a lit, pulsing flame
// and a green tick. Not yet: a dim flame, who has done their part, and what is still missing.
function StreakToday({ streak, date }: { streak: Streak; date: string }) {
  const s = useStrings();
  const done = streak.lastDay === date;
  const me = done || !!streak.meToday;
  const partner = done || !!streak.partnerToday;
  const days = streak.days;
  const label = `${days > 0 ? s.streak(days) : ''} ${s.streakTodayA11y(done)}`.trim();

  // Counted: the whole row lights up in the flame's colours, with a glow and a big tick.
  if (done)
    return (
      <View accessible accessibilityLabel={label} style={styles.streakGlow}>
        <LinearGradient colors={['#FF9B7B', '#FFC46B']} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={styles.streakLit}>
          <Pulse from={0.92} to={1.15} duration={900}>
            <Text style={styles.flameBig}>🔥</Text>
          </Pulse>
          <View style={styles.streakLitText}>
            <Text numberOfLines={1} style={styles.streakLitDays}>
              {s.streak(days)}
            </Text>
            <Text numberOfLines={1} style={styles.streakLitSub}>
              {s.streakTodayDone}
            </Text>
          </View>
          <Pop delay={150}>
            <View style={styles.tick}>
              <Text style={styles.tickMark}>✓</Text>
            </View>
          </Pop>
        </LinearGradient>
      </View>
    );

  // Not yet: grey and quiet, with two hearts that fill as each partner does their part.
  const myTurn = !me && partner;
  const hint = me ? s.streakHintPartner : partner ? s.streakHintMe : days > 0 ? s.streakHintBoth : s.streakZero;
  return (
    <View accessible accessibilityLabel={label} style={styles.streakOff}>
      <View style={styles.streakRow}>
        <View style={styles.flameOff}>
          <Text style={[styles.flame, styles.flameDim]}>{days > 0 ? '🔥' : '🌙'}</Text>
        </View>
        <T variant="small" numberOfLines={1} style={styles.streakOffDays}>
          {days > 0 ? s.streak(days) : s.streakTodayNotYet}
        </T>
        <View style={styles.hearts}>
          <Heart filled={me} />
          <Heart filled={partner} />
        </View>
      </View>
      <T variant="small" style={myTurn ? styles.streakHintTurn : styles.streakHint}>
        {hint}
      </T>
    </View>
  );
}

// One heart for each partner: an empty grey outline until they did something shared today, then filled pink.
function Heart({ filled }: { filled: boolean }) {
  return filled ? (
    <Pop>
      <Text style={[styles.heart, styles.heartOn]}>♥</Text>
    </Pop>
  ) : (
    <Text style={[styles.heart, styles.heartOff]}>♡</Text>
  );
}

const PET_KINDS: PetKind[] = ['foal', 'camel', 'leopard'];

// Until the couple has a pet, Today invites them to pick one. After that the pet lives on top of every
// screen (components/floating-pet.tsx), not in a card.
function PetCard({ pet }: { pet: Pet | null }) {
  const s = useStrings();
  if (pet) return null;
  return (
    <Card tone="mint">
      <T variant="label">{s.pet}</T>
      <T variant="heading">{s.petChoose}</T>
      <T variant="secondary">{s.petChooseBody}</T>
      <View style={styles.petChoices}>
        {PET_KINDS.map((k) => (
          <View key={k} style={styles.petChoice}>
            <PetFigure kind={k} stage={1} mood="happy" size={56} />
            <T variant="small">{s.petKinds[k]}</T>
          </View>
        ))}
      </View>
      <Button title={s.petChoose} onPress={() => router.push('/pet')} />
    </Card>
  );
}

// The reset is worded without blame (gamification design): the days stay in the couple's history. One
// restore brings back one missed day; three a month are free, and the rest are bought one at a time.
function RestoreCard({ restore, streak }: { restore: StreakRestore; streak: number }) {
  const s = useStrings();
  const queryClient = useQueryClient();
  const mutation = useTodayUpdate(api.restoreStreak, (t, streak) => ({ ...t, streak }));
  const price = useQuery({
    queryKey: ['restore-price', restore.appleProductId],
    queryFn: () => restorePrice(restore),
    enabled: restore.toBuy > 0,
    staleTime: Infinity,
  });
  const buy = useMutation({
    mutationFn: () => buyStreakRestore(restore),
    onSuccess: (after: Streak | null) => {
      if (!after) return;
      queryClient.setQueryData<Today>(['today'], (old) => (old ? { ...old, streak: after } : old));
      void queryClient.invalidateQueries({ queryKey: ['today'] });
    },
  });
  return (
    <Card tone="coral">
      <T variant="heading">{streak > 0 ? s.streakRestarted(restore.days) : s.streakLapsed}</T>
      <T variant="secondary">{s.restoreOffer(restore.days)}</T>
      <T variant="small">{s.restoreNeeds(restore.missedDays)}</T>
      <T variant="small">{s.restoresFree(restore.freeLeft, restore.freePerMonth)}</T>
      {restore.bought > 0 && <T variant="small">{s.restoresBought(restore.bought)}</T>}
      <ErrorText error={mutation.error ?? buy.error} />
      {restore.toBuy === 0 ? (
        <Button title={s.restoreStreak} onPress={() => mutation.mutate()} loading={mutation.isPending} />
      ) : (
        <>
          <Status text={s.restoreToBuy(restore.toBuy)} />
          <Button
            title={s.restoreBuy(price.data ?? `${s.number(restore.priceKzt)}\u00A0₸`)}
            onPress={() => buy.mutate()}
            loading={buy.isPending}
          />
        </>
      )}
    </Card>
  );
}

// Day 7 of the streak is a moment of pride, not need: the one place Premium is offered right away,
// once per couple (monetization doc).
function StreakUpsell({ coupleId, days }: { coupleId: string; days: number }) {
  const s = useStrings();
  const [show, setShow] = useState(false);
  useEffect(() => {
    let live = true;
    void upsells.streakShown(coupleId).then((seen) => live && setShow(!seen));
    return () => {
      live = false;
    };
  }, [coupleId]);
  if (!show) return null;

  const close = () => {
    setShow(false);
    void upsells.markStreakShown(coupleId);
  };
  return (
    <Card tone="gold">
      <T variant="heading">🔥 {s.streak(days)}</T>
      <T variant="secondary">{s.streakUpsellBody}</T>
      <Button
        title={s.streakUpsellCta}
        onPress={() => {
          close();
          openPaywall('streak');
        }}
      />
      <Button title={s.notNow} variant="ghost" onPress={close} />
    </Card>
  );
}

// Once a partner has taken the love-languages quiz, the other is invited from the Today screen, since the
// result opens only when both have answered.
function LoveQuizNudge({ partnerName }: { partnerName: string }) {
  const s = useStrings();
  const quiz = useQuery({ queryKey: ['love-quiz'], queryFn: api.loveQuiz, refetchInterval: POLL_MS });
  const round = quiz.data?.round;
  if (!round?.partnerAnswered || round.myAnswered) return null;
  return (
    <Card tone="lavender">
      <T variant="label">{s.loveQuiz}</T>
      <T variant="secondary">{s.loveQuizPartnerDone(partnerName)}</T>
      <Button title={s.loveQuizStart} onPress={() => router.push('/love-quiz')} />
    </Card>
  );
}

// In December, when the year's film can be ordered and has enough memories, Today invites the couple to
// watch its preview. It goes away once the film is ordered.
function YearStoryNudge() {
  const s = useStrings();
  const december = new Date().getMonth() === 11;
  const story = useQuery({ queryKey: ['year-story', 'default'], queryFn: () => api.yearStory(), enabled: december });
  const data = story.data;
  if (!december || !data?.open || data.order || data.memories < data.minMemories) return null;
  return (
    <Card tone="gold">
      <T variant="label">{s.yearStoryKicker}</T>
      <T variant="secondary">{s.yearStoryNudge(data.year)}</T>
      <Button title={s.yearStoryOpen} onPress={() => router.push('/year-story')} />
    </Card>
  );
}

function useTodayUpdate<T>(fn: () => Promise<T>, apply: (today: Today, result: T) => Today) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: fn,
    onSuccess: (result) => {
      queryClient.setQueryData<Today>(['today'], (old) => (old ? apply(old, result) : old));
      // Нұр, phase and streak are decided by the server; fetch them rather than guess.
      queryClient.invalidateQueries({ queryKey: ['today'] });
    },
  });
}

// Puts a changed task back where it came from: the task of the day or one of the extra tasks.
function withTask(today: Today, task: DailyTask): Today {
  if (today.task.id === task.id) return { ...today, task };
  const known = today.moreTasks.some((t) => t.id === task.id);
  return {
    ...today,
    moreTasks: known ? today.moreTasks.map((t) => (t.id === task.id ? task : t)) : [...today.moreTasks, task],
  };
}

type TaskCardProps = { task: DailyTask; index: number; last: boolean; tasksPerDay: number; free: boolean };

function TaskCard({ task, index, last, tasksPerDay, free }: TaskCardProps) {
  const s = useStrings();
  const [tomorrow, setTomorrow] = useState(false);
  const paid = tasksPerDay > 1;
  const next = useTodayUpdate(api.moreTask, withTask);
  // Paid couples get the next task right away, up to their plan's number a day. A free couple
  // asking for another task is the warmest moment for Plus, but the paywall opens at most once a
  // day; after that the button only says when the next task comes.
  const moreTask = async () => {
    if (paid) {
      next.mutate();
      return;
    }
    if ((await upsells.taskShownOn()) === task.date) {
      setTomorrow(true);
      return;
    }
    await upsells.markTaskShown(task.date);
    openPaywall('task');
  };
  const accept = useTodayUpdate(() => api.acceptTask(task.id), withTask);
  const complete = useTodayUpdate(() => api.completeTask(task.id), withTask);
  const showMore = last && (paid ? index + 1 < tasksPerDay : free);

  return (
    <Card tone={index === 0 ? 'pink' : 'coral'}>
      <T variant="label">
        {index === 0 ? s.taskOfDay : s.extraTask(index + 1, tasksPerDay)}
        {task.personal && ` · ${s.personalTask}`}
      </T>
      <T variant="heading">{task.title}</T>
      <T variant="secondary">{task.body}</T>
      <View style={styles.metaPill}>
        <T variant="small" style={styles.metaText}>
          ⏱ {s.taskMeta(task.durationMin, task.costKzt)}
        </T>
      </View>
      <ErrorText error={accept.error ?? complete.error ?? next.error} />
      {task.state === 'offered' && (
        <>
          {task.acceptedByPartner && <T variant="small">{s.partnerAccepted}</T>}
          <Button title={s.acceptTask} onPress={() => accept.mutate()} loading={accept.isPending} />
        </>
      )}
      {task.state === 'waiting_for_partner' && <Status text={s.waitingPartnerAccept} />}
      {task.state === 'accepted' && (
        <Button title={s.markDone} onPress={() => complete.mutate()} loading={complete.isPending} />
      )}
      {task.state === 'waiting_for_confirmation' && <Status text={s.waitingConfirm} />}
      {task.state === 'confirm_needed' && (
        <Button title={s.confirmDone} onPress={() => complete.mutate()} loading={complete.isPending} />
      )}
      {task.state === 'done' && (
        <>
          {/* Нұр for tasks is one a day, so only the task of the day promises it. */}
          <Status text={index === 0 ? s.taskDone : s.extraTaskDone} done />
          <Button
            title={s.saveToMemories}
            variant="ghost"
            onPress={() => router.push({ pathname: '/memories/new', params: { taskId: task.id, title: task.title } })}
          />
          {showMore && (
            <Button title={s.moreTask} variant="ghost" onPress={() => void moreTask()} loading={next.isPending} />
          )}
          {last && paid && index + 1 >= tasksPerDay && <T variant="small">{s.allTasksDone}</T>}
          {tomorrow && <T variant="small">{s.moreTaskTomorrow}</T>}
        </>
      )}
    </Card>
  );
}

function QuestionCard({ question, partnerName }: { question: DailyQuestion; partnerName: string }) {
  const s = useStrings();
  const [text, setText] = useState('');
  const answer = useTodayUpdate(
    () => api.answer(question.id, text.trim()),
    (t, question) => ({ ...t, question }),
  );

  const revealed = !!question.revealedAt;
  return (
    <Card tone="lavender">
      <T variant="label">{s.questionOfDay}</T>
      <T variant="heading">“{question.text}”</T>

      {revealed ? (
        <>
          <Answer label={s.yourAnswer} text={question.myAnswer ?? ''} />
          <Answer label={s.partnerAnswerLabel(partnerName)} text={question.partnerAnswer ?? ''} />
          {/* The couples pulse: only a count, and only from ten couples (the server hides fewer). */}
          {question.couplesAnswered != null && (
            <T variant="small" style={styles.pulse}>
              ✦ {s.pulseAnswered(question.couplesAnswered)}
            </T>
          )}
        </>
      ) : question.myAnswer ? (
        <>
          <Answer label={s.yourAnswer} text={question.myAnswer} />
          <Status text={s.waitingAnswer(partnerName)} />
        </>
      ) : (
        <>
          <T variant="small">{question.partnerAnswered ? s.partnerAnsweredFirst : s.answerHidden}</T>
          <Field
            label={s.answerPlaceholder}
            value={text}
            onChangeText={setText}
            multiline
            maxLength={1000}
            style={styles.answerInput}
          />
          <ErrorText error={answer.error} />
          <Button
            title={s.sendAnswer}
            onPress={() => answer.mutate(undefined, { onSuccess: () => setText('') })}
            loading={answer.isPending}
            disabled={!text.trim()}
          />
        </>
      )}
    </Card>
  );
}

function Answer({ label, text }: { label: string; text: string }) {
  return (
    <View style={styles.answer}>
      <View style={styles.answerBar} />
      <T variant="label">{label}</T>
      <T variant="body">{text}</T>
    </View>
  );
}

// Waiting on the partner breathes softly; a finished step shows in mint.
function Status({ text, done }: { text: string; done?: boolean }) {
  return (
    // Read out when it appears, so a screen reader user hears that the partner's step is awaited or done.
    <View style={[styles.status, done && styles.statusDone]} accessible accessibilityLabel={text} accessibilityLiveRegion="polite">
      {done ? (
        <Pop>
          <Text style={styles.statusIcon}>✓</Text>
        </Pop>
      ) : (
        <Pulse from={0.8} to={1.1} duration={1100}>
          <View style={styles.waitingDot} />
        </Pulse>
      )}
      <T variant="small" style={[styles.statusText, { color: done ? Colors.success : Colors.textSecondary }]}>
        {text}
      </T>
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  pulse: { color: Colors.lavender, fontWeight: '600' },
  header: { flexDirection: 'row', alignItems: 'flex-start', gap: Spacing.three },
  headerText: { flex: 1, gap: Spacing.one },
  names: { fontSize: 26, lineHeight: 32 },
  meta: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: Spacing.two, marginTop: Spacing.one },
  together: {
    alignSelf: 'flex-start',
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: Radius.pill,
    backgroundColor: Tones.pink.wash[0],
    borderWidth: 1,
    borderColor: Tones.pink.border,
  },
  togetherText: { color: Colors.accent, fontSize: 13, fontWeight: '600' },
  profileButton: { width: 42, height: 42, borderRadius: Radius.pill },
  profileFace: {
    flex: 1,
    borderRadius: Radius.pill,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 2,
    borderColor: 'rgba(255, 255, 255, 0.35)',
  },
  profileGlyph: { color: Colors.text, fontSize: 18, lineHeight: 22, fontWeight: '800' },
  navRows: { gap: 6 },
  nav: { flexDirection: 'row', gap: 6 },
  navItem: { flex: 1 },
  navTile: {
    alignItems: 'center',
    gap: 5,
    paddingTop: 10,
    paddingBottom: 8,
    paddingHorizontal: 2,
    borderRadius: Radius.md,
    borderWidth: 1,
  },
  navIcon: { width: 32, height: 32, borderRadius: 16, alignItems: 'center', justifyContent: 'center' },
  navGlyph: { fontSize: 16, lineHeight: 20, fontWeight: '700' },
  navLabel: { color: Colors.text, fontSize: 10.5, lineHeight: 13, minHeight: 26, fontWeight: '700', letterSpacing: -0.2, textAlign: 'center' },
  navBadge: {
    position: 'absolute',
    top: -6,
    right: -4,
    minWidth: 22,
    maxWidth: '80%',
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: Radius.pill,
    borderWidth: 2,
    borderColor: Colors.background,
    alignItems: 'center',
  },
  // Dark text on the tone: white on gold or mint was under 2:1.
  navBadgeText: { fontSize: 11, lineHeight: 14, fontWeight: '800' },
  phaseCard: { gap: 10 },
  phaseRow: { flexDirection: 'row', alignItems: 'center', gap: 14 },
  phaseText: { flex: 1, gap: 2 },
  nur: { color: Colors.gold, fontSize: 24, lineHeight: 26, fontWeight: '800', textAlign: 'right' },
  nurUnit: { fontSize: 13, lineHeight: 16, fontWeight: '600' },
  next: { gap: 6 },
  streakGlow: {
    borderRadius: 18,
    shadowColor: '#FF9B7B',
    shadowOpacity: 0.55,
    shadowRadius: 14,
    shadowOffset: { width: 0, height: 4 },
    elevation: 6,
  },
  streakLit: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 18,
  },
  flameBig: { fontSize: 24, lineHeight: 30 },
  streakLitText: { flex: 1 },
  streakLitDays: { color: '#2E1A04', fontSize: 16, lineHeight: 20, fontWeight: '800' },
  streakLitSub: { color: 'rgba(46, 26, 4, 0.75)', fontSize: 12, lineHeight: 16, fontWeight: '700' },
  tick: {
    width: 30,
    height: 30,
    borderRadius: 15,
    backgroundColor: '#FFFFFF',
    alignItems: 'center',
    justifyContent: 'center',
  },
  tickMark: { color: '#E0603C', fontSize: 17, lineHeight: 20, fontWeight: '900' },
  streakOff: {
    gap: 8,
    paddingHorizontal: 12,
    paddingVertical: 9,
    borderRadius: 18,
    borderWidth: 1,
    borderStyle: 'dashed',
    borderColor: 'rgba(255, 255, 255, 0.22)',
    backgroundColor: 'rgba(255, 255, 255, 0.04)',
  },
  streakRow: { flexDirection: 'row', alignItems: 'center', gap: Spacing.two },
  flameOff: {
    width: 28,
    height: 28,
    borderRadius: 14,
    backgroundColor: 'rgba(255, 255, 255, 0.08)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  flameDim: { opacity: 0.3 },
  streakOffDays: { flex: 1, fontWeight: '700', color: Colors.textMuted },
  hearts: { flexDirection: 'row', gap: 2 },
  heart: { fontSize: 20, lineHeight: 24, fontWeight: '700' },
  heartOn: { color: Colors.accent },
  // Bright enough to see against the card (3:1 for a graphic); it was 0.28 (2.4:1).
  heartOff: { color: 'rgba(255, 255, 255, 0.5)' },
  streakHint: { color: Colors.textMuted },
  streakHintTurn: { color: Colors.accent, fontWeight: '700' },
  petChoices: { flexDirection: 'row', justifyContent: 'space-around' },
  petChoice: { alignItems: 'center', gap: Spacing.one },
  flame: { fontSize: 16, lineHeight: 20 },
  metaPill: {
    alignSelf: 'flex-start',
    paddingHorizontal: 12,
    paddingVertical: 4,
    borderRadius: Radius.pill,
    backgroundColor: Colors.surfaceStrong,
  },
  metaText: { color: Colors.text },
  answer: {
    gap: 2,
    padding: 12,
    paddingLeft: 12 + 6,
    borderRadius: Radius.md,
    backgroundColor: Colors.surfaceStrong,
    overflow: 'hidden',
  },
  answerBar: { position: 'absolute', left: 0, top: 0, bottom: 0, width: 4, backgroundColor: Colors.lavender },
  answerInput: { minHeight: 72, paddingTop: 12, textAlignVertical: 'top', fontSize: 16 },
  status: { flexDirection: 'row', alignItems: 'center', gap: Spacing.two, paddingVertical: Spacing.two },
  statusDone: {
    paddingHorizontal: Spacing.three,
    borderRadius: Radius.md,
    backgroundColor: Tones.mint.wash[0],
  },
  statusIcon: { color: Colors.mint, fontSize: 18, fontWeight: '800' },
  statusText: { flex: 1 },
  waitingDot: { width: 10, height: 10, borderRadius: 5, backgroundColor: Colors.lavender },
});
