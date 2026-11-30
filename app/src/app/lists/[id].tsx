import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { Alert, Platform, Pressable, StyleSheet, Text, View } from 'react-native';

import { api } from '@/api/client';
import type { Gender, ListItem, ListKind, SharedList } from '@/api/types';
import { ListAddForm } from '@/components/list-add';
import { LIST_LOOK, listName } from '@/components/lists';
import { tapFeedback } from '@/components/motion';
import { Card, Centered, Chip, ErrorText, Field, Screen, T, TopBar } from '@/components/ui';
import { Colors, Radius, Spacing, Tones, type Tone } from '@/constants/theme';
import { useStrings } from '@/i18n';

const POLL_MS = 30_000;

export default function ListScreen() {
  const s = useStrings();
  const { id } = useLocalSearchParams<{ id: string }>();
  const queryClient = useQueryClient();
  const query = useQuery({ queryKey: ['list', id], queryFn: () => api.list(id), refetchInterval: POLL_MS });
  const couple = useQuery({ queryKey: ['couple'], queryFn: api.couple });
  const [renaming, setRenaming] = useState<string | null>(null);
  const [mine, setMine] = useState(false);
  const [menu, setMenu] = useState(false);

  const update = (l: SharedList) => {
    queryClient.setQueryData(['list', id], l);
    void queryClient.invalidateQueries({ queryKey: ['lists'] });
  };

  const rename = useMutation({
    mutationFn: (value: string) => api.updateList(id, { title: value }),
    onSuccess: (l) => {
      update(l);
      setRenaming(null);
      setMenu(false);
    },
  });
  const remove = useMutation({
    mutationFn: () => api.removeList(id),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['lists'] });
      router.back();
    },
  });
  const clear = useMutation({ mutationFn: () => api.clearListDone(id), onSuccess: update });

  if (query.isPending) return <Centered />;
  if (query.isError)
    return (
      <Screen>
        <TopBar title={s.lists} onBack={() => router.back()} />
        <ErrorText error={query.error} />
      </Screen>
    );

  const list = query.data;
  const tone = LIST_LOOK[list.kind].tone;
  const partner = couple.data?.partner?.name ?? s.partnerFallback;
  const partnerGender = couple.data?.partner?.gender;
  const gifts = list.kind === 'gifts';
  const home = list.kind === 'home';
  const open = list.items.filter((i) => i.state !== 'done');
  // "Mine" on a home list: my chores and the ones either of us can do.
  const shown = home && mine ? open.filter((i) => i.assignee !== 'partner') : open;
  const done = list.items.filter((i) => i.state === 'done');
  const full = list.items.length >= list.itemLimit;

  const askRemove = () => {
    if (Platform.OS === 'web') {
      if (globalThis.confirm?.(s.listRemoveConfirm)) remove.mutate();
      return;
    }
    Alert.alert(s.listRemove, s.listRemoveConfirm, [
      { text: s.cancel, style: 'cancel' },
      { text: s.listRemove, style: 'destructive', onPress: () => remove.mutate() },
    ]);
  };

  return (
    <Screen>
      <TopBar
        title={`${list.emoji} ${listName(s, list)}`}
        onBack={() => router.back()}
        right={
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={s.listMore}
            onPress={() => setMenu((m) => !m)}
            hitSlop={8}
            style={styles.more}>
            <Text style={styles.moreText}>⋯</Text>
          </Pressable>
        }
      />

      {menu && (
        <Card>
          {renaming !== null ? (
            <>
              <Field
                label={s.listTitle}
                placeholder={s.listKinds[list.kind]}
                value={renaming}
                onChangeText={setRenaming}
                maxLength={40}
                autoFocus
              />
              <View style={styles.actions}>
                <Chip label={s.save} selected tone={tone} onPress={() => rename.mutate(renaming.trim())} />
                <Chip label={s.cancel} onPress={() => setRenaming(null)} />
              </View>
              <ErrorText error={rename.error} />
            </>
          ) : (
            <View style={styles.actions}>
              <Chip label={s.listRename} onPress={() => setRenaming(list.title ?? '')} />
              <Chip label={s.listRemove} onPress={askRemove} />
            </View>
          )}
          <ErrorText error={remove.error} />
        </Card>
      )}

      <T variant="small">{gifts ? s.listKindHints.gifts : s.listCounts(list.open, list.done)}</T>

      {!full && (
        <Card tone={tone}>
          <ListAddForm listId={list.id} kind={list.kind} tone={tone} partner={partner} onAdded={(l) => update(l)} />
        </Card>
      )}

      {home && open.length > 0 && (
        <View style={styles.actions}>
          <Chip label={s.listFilterAll} selected={!mine} tone={tone} onPress={() => setMine(false)} />
          <Chip label={s.listFilterMine} selected={mine} tone={tone} onPress={() => setMine(true)} />
        </View>
      )}

      {list.items.length === 0 ? (
        <T variant="secondary" style={styles.center}>
          {gifts ? s.listGiftsEmpty : s.listEmpty}
        </T>
      ) : (
        <>
          {open.length > 0 && (
            <Card>
              {shown.length === 0 && <T variant="secondary">{s.listMineEmpty}</T>}
              {shown.map((item, i) => (
                <ItemRow
                  key={item.id}
                  first={i === 0}
                  listId={list.id}
                  kind={list.kind}
                  item={item}
                  tone={tone}
                  partner={partner}
                  partnerGender={partnerGender}
                  onChange={update}
                />
              ))}
            </Card>
          )}
          {done.length > 0 && (
            <Card>
              <View style={styles.doneHead}>
                <T variant="label" style={styles.flex}>
                  {`${s.listDoneSectionFor(list.kind)} · ${done.length}`}
                </T>
                {!gifts && (
                  <Pressable accessibilityRole="button" onPress={() => clear.mutate()} disabled={clear.isPending} hitSlop={8}>
                    <T variant="small" style={{ color: Tones[tone].color }}>
                      {s.listClearDone}
                    </T>
                  </Pressable>
                )}
              </View>
              {done.map((item, i) => (
                <ItemRow
                  key={item.id}
                  first={i === 0}
                  listId={list.id}
                  kind={list.kind}
                  item={item}
                  tone={tone}
                  partner={partner}
                  partnerGender={partnerGender}
                  onChange={update}
                />
              ))}
              <ErrorText error={clear.error} />
            </Card>
          )}
        </>
      )}
    </Screen>
  );
}

function ItemRow({
  listId,
  kind,
  item,
  tone,
  partner,
  partnerGender,
  first,
  onChange,
}: {
  listId: string;
  kind: ListKind;
  item: ListItem;
  tone: Tone;
  partner: string;
  partnerGender?: Gender | null;
  first: boolean;
  onChange: (l: SharedList) => void;
}) {
  const s = useStrings();
  const tick = useMutation({
    mutationFn: (on: boolean) => api.tickListItem(listId, item.id, on),
    onSuccess: (l) => {
      tapFeedback();
      onChange(l);
    },
  });
  const drop = useMutation({ mutationFn: () => api.deleteListItem(listId, item.id), onSuccess: onChange });

  const gifts = kind === 'gifts';
  const done = item.state === 'done';
  const reserved = item.state === 'reserved';
  // On a gift list only the author touches a wish; the partner can only reserve it.
  const canDelete = !gifts || item.addedByMe;
  // A tick on a gift wish: the author's means it came true, the partner's reserves it.
  // Only the one who ticked can take it back there.
  const canToggle = !gifts || !done || item.doneByMe;
  const toggle = () => canToggle && !tick.isPending && tick.mutate(!(done || reserved));

  // One short line under the title, only where it says something.
  const meta = gifts
    ? item.addedByMe
      ? s.listGiftMine
      : s.listGiftTheirs(partner)
    : done && kind === 'shopping'
      ? item.doneByMe
        ? s.listBoughtByMe
        : s.listBoughtBy(partner, partnerGender)
      : done && kind === 'home'
        ? item.doneByMe
          ? s.listDoneByMe
          : s.listDoneBy(partner, partnerGender)
        : !item.addedByMe && kind !== 'shopping' && kind !== 'home'
          ? s.listItemByPartner(partner, partnerGender)
          : null;
  const tag = item.quantity ?? (item.assignee === 'me' ? s.listAssigneeMine : item.assignee === 'partner' ? partner : null);

  return (
    <View style={[styles.item, !first && styles.divider]}>
      <View style={styles.itemRow}>
        <Pressable
          accessibilityRole="checkbox"
          accessibilityState={{ checked: done || reserved }}
          accessibilityLabel={done ? s.listUntick : s.listTick}
          disabled={!canToggle || tick.isPending}
          onPress={toggle}
          hitSlop={8}
          style={[
            styles.check,
            (done || reserved) && { backgroundColor: Tones[tone].color, borderColor: Tones[tone].color },
          ]}>
          {done && <Text style={styles.checkMark}>✓</Text>}
          {reserved && <Text style={styles.checkMark}>🎁</Text>}
        </Pressable>
        {/* Tapping the words ticks too, on every list but gifts: easy with one hand in a shop. */}
        <Pressable style={styles.flex} onPress={gifts ? undefined : toggle} disabled={gifts}>
          <T variant="body" style={done && styles.doneText}>
            {item.title}
          </T>
          {!!item.note && <T variant="small">{item.note}</T>}
          {(meta || item.isNew) && (
            <View style={styles.metaRow}>
              {item.isNew && (
                <View style={[styles.newTag, { backgroundColor: Tones[tone].color }]}>
                  <Text style={[styles.newText, { color: Tones[tone].onColor }]}>{s.listItemNew}</Text>
                </View>
              )}
              {meta && <T variant="small">{meta}</T>}
            </View>
          )}
        </Pressable>
        {tag && (
          <View style={[styles.tag, { borderColor: Tones[tone].border }]}>
            <Text style={[styles.tagText, { color: Tones[tone].color }]} numberOfLines={1}>
              {tag}
            </Text>
          </View>
        )}
        {canDelete && (
          <Pressable accessibilityRole="button" accessibilityLabel={s.listItemDelete} onPress={() => drop.mutate()} hitSlop={8}>
            <T variant="small">✕</T>
          </Pressable>
        )}
      </View>

      {gifts && !done && (
        <View style={styles.giftActions}>
          {item.addedByMe && <Chip label={`✨ ${s.listGiftReceived}`} onPress={() => tick.mutate(true)} />}
          {!item.addedByMe && !reserved && <Chip label={`🎁 ${s.listGiftReserve}`} tone={tone} onPress={() => tick.mutate(true)} />}
          {reserved && (
            <View style={styles.reserved}>
              <T variant="small">{s.listGiftReserved}</T>
              <View style={styles.actions}>
                <Chip label={s.listGiftUnreserve} onPress={() => tick.mutate(false)} />
              </View>
            </View>
          )}
        </View>
      )}
      <ErrorText error={tick.error ?? drop.error} />
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1, gap: 2 },
  center: { textAlign: 'center' },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.two },
  more: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: Colors.surface,
    borderWidth: 1,
    borderColor: Colors.border,
  },
  moreText: { color: Colors.text, fontSize: 20, lineHeight: 22, fontWeight: '800' },
  doneHead: { flexDirection: 'row', alignItems: 'center', gap: Spacing.two },
  item: { gap: Spacing.one, paddingVertical: Spacing.two },
  divider: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: Colors.border },
  itemRow: { flexDirection: 'row', alignItems: 'center', gap: Spacing.three },
  check: {
    width: 26,
    height: 26,
    borderRadius: Radius.pill,
    borderWidth: 1.5,
    borderColor: Colors.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  checkMark: { color: Colors.onAccent, fontSize: 13, lineHeight: 17, fontWeight: '800' },
  doneText: { color: Colors.textSecondary, textDecorationLine: 'line-through' },
  metaRow: { flexDirection: 'row', alignItems: 'center', gap: Spacing.two },
  newTag: { borderRadius: 8, paddingHorizontal: 6, paddingVertical: 2 },
  newText: { fontSize: 11, fontWeight: '800' },
  tag: { maxWidth: 110, borderRadius: Radius.pill, borderWidth: 1, paddingHorizontal: Spacing.two, paddingVertical: 3 },
  tagText: { fontSize: 12, fontWeight: '700' },
  reserved: { flex: 1, gap: Spacing.two },
  giftActions: { flexDirection: 'row', alignItems: 'center', gap: Spacing.two, paddingLeft: 26 + Spacing.three },
});
