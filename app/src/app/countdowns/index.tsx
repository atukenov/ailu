import { useQuery } from '@tanstack/react-query';
import { router } from 'expo-router';
import { RefreshControl } from 'react-native';

import { api } from '@/api/client';
import { CountdownRow } from '@/components/countdowns';
import { Button, Card, Centered, ErrorText, RoundButton, Screen, T, TopBar } from '@/components/ui';
import { Colors } from '@/constants/theme';
import { useStrings } from '@/i18n';
import { usePullRefresh } from '@/refresh';
import { openPaywall } from '@/upsells';

// A partner's new countdown shows up without a manual refresh.
const POLL_MS = 30_000;

// Every countdown the couple keeps: the ones ahead, nearest first, then the one-off days already behind.
export default function Countdowns() {
  const s = useStrings();
  const [refreshing, refresh] = usePullRefresh();
  const list = useQuery({ queryKey: ['countdowns'], queryFn: api.countdowns, refetchInterval: POLL_MS });

  if (list.isPending) return <Centered />;
  const data = list.data;
  const items = data?.items ?? [];
  const past = data?.past ?? [];
  // Free couples keep 2 countdowns ahead and Plus 10; past one-off ones don't count.
  const atLimit = data ? !data.canCreate : false;
  const next = data?.plan === 'plus' ? 'Premium' : 'Plus';

  return (
    <Screen
      refreshControl={
        <RefreshControl refreshing={refreshing} onRefresh={() => refresh(list.refetch())} tintColor={Colors.accent} />
      }>
      <TopBar
        title={s.countdowns}
        onBack={() => router.back()}
        right={atLimit ? undefined : <RoundButton label={s.newCountdown} glyph="+" onPress={() => router.push('/countdowns/edit')} />}
      />
      <ErrorText error={list.error} />

      {items.length === 0 && !list.isError ? (
        <Card tone="sky">
          <T variant="heading">{s.countdownsEmptyTitle}</T>
          <T variant="secondary">{s.countdownsEmptyHint}</T>
          <Button title={s.addCountdown} onPress={() => router.push('/countdowns/edit')} />
        </Card>
      ) : (
        items.length > 0 && (
          <Card tone="sky">
            {items.map((c, i) => (
              <CountdownRow key={c.id} countdown={c} index={i} />
            ))}
          </Card>
        )
      )}

      {atLimit && data?.limit != null && (
        <Card tone="gold">
          <T variant="heading">{s.countdownLimitTitle(data.limit, data.plan)}</T>
          <T variant="secondary">{s.countdownLimitHint(next, next === 'Premium' ? null : 10)}</T>
          <Button title={s.goalLimitCta(next)} variant="ghost" onPress={() => openPaywall('countdowns')} />
        </Card>
      )}

      {past.length > 0 && (
        <Card>
          <T variant="label">{s.countdownPast}</T>
          {past.map((c, i) => (
            <CountdownRow key={c.id} countdown={c} index={i} />
          ))}
        </Card>
      )}
    </Screen>
  );
}
