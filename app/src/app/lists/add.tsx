import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { router } from 'expo-router';
import { useState } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';

import { api } from '@/api/client';
import type { ListKind, SharedListSummary } from '@/api/types';
import { ListAddForm } from '@/components/list-add';
import { LIST_LOOK, listName } from '@/components/lists';
import { Card, Centered, Chip, ErrorText, Screen, T, TopBar } from '@/components/ui';
import { Spacing } from '@/constants/theme';
import { useStrings } from '@/i18n';
import { isListLimit, openPaywall } from '@/upsells';

// A list to pick in the sheet: one the couple has, or a shopping or home list they don't have yet,
// which is made when the first item goes in.
type Target = { id: string | null; kind: ListKind; title: string | null; emoji: string };

const EVERYDAY: ListKind[] = ['shopping', 'home'];

// "Добавить в список" from the corner button on Today: pick a list, type, add, and add the next one,
// without leaving for the list itself. Shopping comes first; it's the one added to on the go.
export default function QuickAdd() {
  const s = useStrings();
  const queryClient = useQueryClient();
  const lists = useQuery({ queryKey: ['lists'], queryFn: api.lists });
  const couple = useQuery({ queryKey: ['couple'], queryFn: api.couple });
  const [picked, setPicked] = useState<string | null>(null);
  const [added, setAdded] = useState<{ id: string; text: string } | null>(null);

  const create = useMutation({
    mutationFn: (kind: ListKind) => api.createList({ kind }),
    onError: (e) => {
      if (isListLimit(e)) openPaywall('lists');
    },
  });

  if (lists.isPending) return <Centered />;
  const have = lists.data?.items ?? [];
  const targets: Target[] = [
    ...EVERYDAY.filter((k) => !have.some((l) => l.kind === k)).map((k) => ({
      id: null,
      kind: k,
      title: null,
      emoji: LIST_LOOK[k].emoji,
    })),
    ...have,
  ].sort((a, b) => rank(a) - rank(b));
  const key = (t: Target) => t.id ?? t.kind;
  const target = targets.find((t) => key(t) === picked) ?? targets[0];
  const partner = couple.data?.partner?.name ?? s.partnerFallback;

  return (
    <Screen>
      <TopBar title={s.quickAddTitle} onBack={() => router.back()} />
      <ErrorText error={lists.error} />
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chips}>
        {targets.map((t) => (
          <Chip
            key={key(t)}
            label={`${t.emoji} ${listName(s, t)}`}
            selected={key(t) === key(target)}
            tone={LIST_LOOK[t.kind].tone}
            onPress={() => {
              setPicked(key(t));
              setAdded(null);
            }}
          />
        ))}
      </ScrollView>

      {target && (
        <Card tone={LIST_LOOK[target.kind].tone}>
          <ListAddForm
            key={key(target)}
            listId={target.id}
            kind={target.kind}
            tone={LIST_LOOK[target.kind].tone}
            partner={partner}
            ensure={async () => (await create.mutateAsync(target.kind)).id}
            onAdded={(l, text) => {
              void queryClient.invalidateQueries({ queryKey: ['lists'] });
              queryClient.setQueryData(['list', l.id], l);
              setPicked(l.id);
              setAdded({ id: l.id, text });
            }}
          />
          <ErrorText error={create.error} />
        </Card>
      )}

      {added && (
        <T variant="secondary" style={styles.center}>
          {`✓ ${added.text} · ${s.quickAddDone(listName(s, target))}`}
        </T>
      )}
      <View style={styles.links}>
        {added && <Chip label={s.quickAddOpen} onPress={() => router.replace(`/lists/${added.id}`)} />}
        <Chip label={s.quickAddAll} onPress={() => router.replace('/lists')} />
      </View>
    </Screen>
  );
}

function rank(t: Pick<SharedListSummary, 'kind'>) {
  const i = EVERYDAY.indexOf(t.kind);
  return i < 0 ? EVERYDAY.length : i;
}

const styles = StyleSheet.create({
  chips: { gap: Spacing.two, paddingVertical: Spacing.one },
  center: { textAlign: 'center' },
  links: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', gap: Spacing.two },
});
