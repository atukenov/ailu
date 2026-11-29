import { useQuery } from '@tanstack/react-query';
import { LinearGradient } from 'expo-linear-gradient';
import { Link, router } from 'expo-router';
import { RefreshControl, StyleSheet, Text, View } from 'react-native';

import { api } from '@/api/client';
import type { SharedListSummary } from '@/api/types';
import { LIST_LOOK, listName } from '@/components/lists';
import { Pop, Tap } from '@/components/motion';
import { Button, Card, Centered, ErrorText, RoundButton, Screen, T, TopBar } from '@/components/ui';
import { Colors, Spacing, Tones } from '@/constants/theme';
import { useStrings } from '@/i18n';
import { usePullRefresh } from '@/refresh';
import { openPaywall } from '@/upsells';

// What the partner adds shows up without a manual refresh.
const POLL_MS = 30_000;

export default function Lists() {
  const s = useStrings();
  const [refreshing, refresh] = usePullRefresh();
  const query = useQuery({ queryKey: ['lists'], queryFn: api.lists, refetchInterval: POLL_MS });

  if (query.isPending) return <Centered />;
  const data = query.data;
  const lists = data?.items ?? [];
  // Free couples keep 3 lists and Plus 10. Deleting a list frees its slot.
  const atLimit = data ? !data.canCreate : false;
  const next = data?.plan === 'plus' ? 'Premium' : 'Plus';

  return (
    <Screen
      refreshControl={
        <RefreshControl refreshing={refreshing} onRefresh={() => refresh(query.refetch())} tintColor={Colors.accent} />
      }>
      <TopBar
        title={s.lists}
        onBack={() => router.back()}
        right={atLimit ? undefined : <RoundButton label={s.newList} glyph="+" onPress={() => router.push('/lists/new')} />}
      />
      <ErrorText error={query.error} />

      {lists.length === 0 && !query.isError ? (
        <Card tone="sky">
          <T variant="heading">{s.lists}</T>
          <T variant="secondary">{s.listsHint}</T>
          <Button title={s.newList} onPress={() => router.push('/lists/new')} />
        </Card>
      ) : (
        lists.map((list) => <ListCard key={list.id} list={list} />)
      )}

      {atLimit && data?.limit != null && (
        <Card tone="gold">
          <T variant="heading">{s.listLimitTitle(data.limit, data.plan)}</T>
          <T variant="secondary">{s.listLimitHint(next, next === 'Premium' ? null : 10)}</T>
          <Button title={s.goalLimitCta(next)} variant="ghost" onPress={() => openPaywall('lists')} />
        </Card>
      )}
    </Screen>
  );
}

function ListCard({ list }: { list: SharedListSummary }) {
  const s = useStrings();
  const tone = LIST_LOOK[list.kind].tone;
  const name = listName(s, list);
  return (
    <Link href={`/lists/${list.id}`} asChild>
      <Tap accessibilityRole="button" accessibilityLabel={name} scaleTo={0.97}>
        <Card tone={tone}>
          <View style={styles.row}>
            <Pop>
              <LinearGradient colors={Tones[tone].gradient} style={styles.icon}>
                <Text style={styles.iconText}>{list.emoji}</Text>
              </LinearGradient>
            </Pop>
            <View style={styles.flex}>
              <T variant="heading" numberOfLines={2}>
                {name}
              </T>
              <T variant="small">{s.listCounts(list.open, list.done)}</T>
            </View>
            {list.new > 0 && (
              <View style={[styles.badge, { backgroundColor: Tones[tone].color }]}>
                <Text style={[styles.badgeText, { color: Tones[tone].onColor }]}>{s.listNew(list.new)}</Text>
              </View>
            )}
          </View>
        </Card>
      </Tap>
    </Link>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1, gap: 2 },
  row: { flexDirection: 'row', alignItems: 'center', gap: Spacing.three },
  icon: { width: 48, height: 48, borderRadius: 24, alignItems: 'center', justifyContent: 'center' },
  iconText: { fontSize: 22, lineHeight: 28 },
  badge: { borderRadius: 12, paddingHorizontal: Spacing.two, paddingVertical: 4 },
  badgeText: { fontSize: 12, fontWeight: '800' },
});
