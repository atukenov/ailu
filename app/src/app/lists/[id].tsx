import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { Alert, Platform, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';

import { api } from '@/api/client';
import type { Gender, ListItem, SharedList } from '@/api/types';
import { LIST_LOOK, listName } from '@/components/lists';
import { Pop, tapFeedback } from '@/components/motion';
import { Button, Card, Centered, Chip, ErrorText, Field, RoundButton, Screen, T, TopBar } from '@/components/ui';
import { Colors, Radius, Spacing, Tones, type Tone } from '@/constants/theme';
import { useStrings } from '@/i18n';

const POLL_MS = 30_000;

export default function ListScreen() {
  const s = useStrings();
  const { id } = useLocalSearchParams<{ id: string }>();
  const queryClient = useQueryClient();
  const query = useQuery({ queryKey: ['list', id], queryFn: () => api.list(id), refetchInterval: POLL_MS });
  const couple = useQuery({ queryKey: ['couple'], queryFn: api.couple });
  const [title, setTitle] = useState('');
  const [note, setNote] = useState('');
  const [renaming, setRenaming] = useState<string | null>(null);

  const update = (l: SharedList) => {
    queryClient.setQueryData(['list', id], l);
    void queryClient.invalidateQueries({ queryKey: ['lists'] });
  };

  const add = useMutation({
    mutationFn: () => api.addListItem(id, title.trim(), note.trim() || undefined),
    onSuccess: (l) => {
      tapFeedback();
      update(l);
      setTitle('');
      setNote('');
    },
  });
  const rename = useMutation({
    mutationFn: (value: string) => api.updateList(id, { title: value }),
    onSuccess: (l) => {
      update(l);
      setRenaming(null);
    },
  });
  const remove = useMutation({
    mutationFn: () => api.removeList(id),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['lists'] });
      router.back();
    },
  });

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
  const open = list.items.filter((i) => i.state !== 'done');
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

  const submit = () => title.trim() && !add.isPending && add.mutate();

  return (
    <Screen>
      <TopBar title="" onBack={() => router.back()} />

      <Card tone={tone}>
        <View style={styles.head}>
          <Pop>
            <Text style={styles.headEmoji}>{list.emoji}</Text>
          </Pop>
          <View style={styles.flex}>
            <T variant="title">{listName(s, list)}</T>
            <T variant="small">{s.listCounts(list.open, list.done)}</T>
          </View>
        </View>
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
          gifts && <T variant="secondary">{s.listKindHints.gifts}</T>
        )}
      </Card>

      {!full && (
        <Card>
          <View style={styles.addRow}>
            <TextInput
              value={title}
              onChangeText={setTitle}
              placeholder={s.listAddPlaceholder(list.kind)}
              placeholderTextColor={Colors.textMuted}
              maxLength={120}
              style={styles.input}
              onSubmitEditing={submit}
              returnKeyType="done"
            />
            <RoundButton label={s.listAdd} glyph="+" onPress={submit} active={!!title.trim()} />
          </View>
          {!!title.trim() && (
            <TextInput
              value={note}
              onChangeText={setNote}
              placeholder={s.listNotePlaceholder}
              placeholderTextColor={Colors.textMuted}
              maxLength={300}
              style={[styles.input, styles.note]}
              multiline
            />
          )}
          <ErrorText error={add.error} />
        </Card>
      )}

      {list.items.length === 0 ? (
        <T variant="secondary" style={styles.center}>
          {gifts ? s.listGiftsEmpty : s.listEmpty}
        </T>
      ) : (
        <>
          {open.length > 0 && (
            <Card tone={tone}>
              {open.map((item) => (
                <ItemRow key={item.id} listId={list.id} item={item} gifts={gifts} tone={tone} partner={partner} partnerGender={partnerGender} onChange={update} />
              ))}
            </Card>
          )}
          {done.length > 0 && (
            <Card>
              <T variant="label">{s.listDoneSection}</T>
              {done.map((item) => (
                <ItemRow key={item.id} listId={list.id} item={item} gifts={gifts} tone={tone} partner={partner} partnerGender={partnerGender} onChange={update} />
              ))}
            </Card>
          )}
        </>
      )}

      {renaming === null && (
        <Button title={s.listRename} variant="ghost" onPress={() => setRenaming(list.title ?? '')} />
      )}
      <Button title={s.listRemove} variant="ghost" onPress={askRemove} loading={remove.isPending} />
      <ErrorText error={remove.error} />
    </Screen>
  );
}

function ItemRow({
  listId,
  item,
  gifts,
  tone,
  partner,
  partnerGender,
  onChange,
}: {
  listId: string;
  item: ListItem;
  gifts: boolean;
  tone: Tone;
  partner: string;
  partnerGender?: Gender | null;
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

  const done = item.state === 'done';
  const reserved = item.state === 'reserved';
  // On a gift list only the author touches a wish; the partner can only reserve it.
  const canDelete = !gifts || item.addedByMe;
  // A tick on a gift wish: the author's means it came true, the partner's reserves it.
  // Only the one who ticked can take it back there.
  const canToggle = !gifts || !done || item.doneByMe;

  const meta = gifts
    ? item.addedByMe
      ? s.listGiftMine
      : s.listGiftTheirs(partner)
    : item.addedByMe
      ? null
      : s.listItemByPartner(partner, partnerGender);

  return (
    <View style={styles.item}>
      <View style={styles.itemRow}>
        <Pressable
          accessibilityRole="checkbox"
          accessibilityState={{ checked: done || reserved }}
          accessibilityLabel={done ? s.listUntick : s.listTick}
          disabled={!canToggle || tick.isPending}
          onPress={() => tick.mutate(!(done || reserved))}
          hitSlop={8}
          style={[
            styles.check,
            (done || reserved) && { backgroundColor: Tones[tone].color, borderColor: Tones[tone].color },
          ]}>
          {done && <Text style={styles.checkMark}>✓</Text>}
          {reserved && <Text style={styles.checkMark}>🎁</Text>}
        </Pressable>
        <View style={styles.flex}>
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
        </View>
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
  head: { flexDirection: 'row', alignItems: 'center', gap: Spacing.three },
  headEmoji: { fontSize: 40, lineHeight: 48 },
  actions: { flexDirection: 'row', gap: Spacing.two },
  addRow: { flexDirection: 'row', alignItems: 'center', gap: Spacing.two },
  input: {
    flex: 1,
    minWidth: 0,
    minHeight: 44,
    borderRadius: Radius.md,
    borderColor: Colors.border,
    borderWidth: 1,
    backgroundColor: Colors.surfaceStrong,
    color: Colors.text,
    fontSize: 16,
    paddingHorizontal: Spacing.three,
  },
  note: { flex: 0, minHeight: 60, paddingTop: Spacing.two, textAlignVertical: 'top' },
  item: { gap: Spacing.two, paddingVertical: Spacing.one },
  itemRow: { flexDirection: 'row', alignItems: 'flex-start', gap: Spacing.three },
  check: {
    width: 26,
    height: 26,
    marginTop: 1,
    borderRadius: Radius.pill,
    borderWidth: 1.5,
    borderColor: Colors.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  checkMark: { color: Colors.onAccent, fontSize: 13, lineHeight: 17, fontWeight: '800' },
  doneText: { color: Colors.textSecondary, textDecorationLine: 'line-through' },
  metaRow: { flexDirection: 'row', alignItems: 'center', gap: Spacing.two, marginTop: 2 },
  newTag: { borderRadius: 8, paddingHorizontal: 6, paddingVertical: 2 },
  newText: { fontSize: 11, fontWeight: '800' },
  reserved: { flex: 1, gap: Spacing.two },
  giftActions: { flexDirection: 'row', alignItems: 'center', gap: Spacing.two, paddingLeft: 26 + Spacing.three },
});
