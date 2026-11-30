import { useMutation, useQueryClient } from '@tanstack/react-query';
import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { api } from '@/api/client';
import type { ListKind } from '@/api/types';
import { LIST_EMOJIS, LIST_KINDS, LIST_LOOK } from '@/components/lists';
import { Tap } from '@/components/motion';
import { Button, ErrorText, Field, Screen, T, TopBar } from '@/components/ui';
import { Colors, Radius, Spacing, Tones } from '@/constants/theme';
import { useStrings } from '@/i18n';
import { isListLimit, openPaywall } from '@/upsells';

export default function NewList() {
  const s = useStrings();
  const queryClient = useQueryClient();
  const params = useLocalSearchParams<{ kind?: ListKind }>();
  const [kind, setKind] = useState<ListKind>(LIST_KINDS.includes(params.kind as ListKind) ? (params.kind as ListKind) : 'shopping');
  const [title, setTitle] = useState('');
  const [emoji, setEmoji] = useState(LIST_EMOJIS[0]);

  const save = useMutation({
    mutationFn: () =>
      api.createList({ kind, title: title.trim() || undefined, emoji: kind === 'custom' ? emoji : undefined }),
    onSuccess: (list) => {
      void queryClient.invalidateQueries({ queryKey: ['lists'] });
      router.replace(`/lists/${list.id}`);
    },
    onError: (e) => {
      if (isListLimit(e)) openPaywall('lists');
    },
  });

  const custom = kind === 'custom';
  return (
    <Screen>
      <TopBar title={s.newList} onBack={() => router.back()} />

      {/* Two to a row, so all six kinds fit on one screen. */}
      <View style={styles.grid}>
        {LIST_KINDS.map((k) => {
          const look = LIST_LOOK[k];
          const tone = Tones[look.tone];
          const selected = k === kind;
          return (
            <Tap
              key={k}
              accessibilityRole="radio"
              accessibilityState={{ selected }}
              onPress={() => setKind(k)}
              scaleTo={0.96}
              style={styles.cell}>
              <View
                style={[
                  styles.tile,
                  { borderColor: selected ? tone.color : tone.border, backgroundColor: tone.wash[1] },
                  selected && styles.tileOn,
                ]}>
                <Text style={styles.kindEmoji}>{look.emoji}</Text>
                <T variant="body" style={styles.kindName} numberOfLines={2}>
                  {s.listKinds[k]}
                </T>
                <T variant="small" numberOfLines={2}>
                  {s.listKindHints[k]}
                </T>
              </View>
            </Tap>
          );
        })}
      </View>

      <Field
        label={custom ? s.listTitle : s.listTitleOptional}
        placeholder={custom ? s.listTitlePlaceholder : s.listKinds[kind]}
        value={title}
        onChangeText={setTitle}
        maxLength={40}
      />

      {custom && (
        <View style={styles.group}>
          <T variant="label">{s.listEmoji}</T>
          <View style={styles.emojis}>
            {LIST_EMOJIS.map((e) => (
              <Pressable
                key={e}
                accessibilityRole="radio"
                accessibilityLabel={e}
                accessibilityState={{ selected: e === emoji }}
                onPress={() => setEmoji(e)}
                style={[styles.emoji, e === emoji && styles.emojiOn]}>
                <Text style={styles.emojiText}>{e}</Text>
              </Pressable>
            ))}
          </View>
        </View>
      )}

      <ErrorText error={save.error} />
      <Button
        title={s.createList}
        onPress={() => save.mutate()}
        loading={save.isPending}
        disabled={custom && !title.trim()}
      />
    </Screen>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1, gap: 2 },
  group: { gap: Spacing.two },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.two },
  cell: { width: '47%', flexGrow: 1 },
  tile: { flex: 1, minHeight: 104, gap: 2, borderRadius: Radius.md, borderWidth: 1, padding: Spacing.three },
  tileOn: { borderWidth: 2 },
  kindEmoji: { fontSize: 24, lineHeight: 30 },
  kindName: { fontWeight: '800' },
  emojis: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.two },
  emoji: {
    width: 48,
    height: 48,
    borderRadius: Radius.md,
    borderWidth: 1,
    borderColor: Colors.border,
    backgroundColor: Colors.surface,
    alignItems: 'center',
    justifyContent: 'center',
  },
  emojiOn: { borderColor: Colors.accent, borderWidth: 2, backgroundColor: Colors.surfaceStrong },
  emojiText: { fontSize: 22, lineHeight: 28 },
});
