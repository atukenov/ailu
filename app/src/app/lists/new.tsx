import { useMutation, useQueryClient } from '@tanstack/react-query';
import { router } from 'expo-router';
import { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { api } from '@/api/client';
import type { ListKind } from '@/api/types';
import { LIST_EMOJIS, LIST_KINDS, LIST_LOOK } from '@/components/lists';
import { Tap } from '@/components/motion';
import { Button, Card, ErrorText, Field, Screen, T, TopBar } from '@/components/ui';
import { Colors, Radius, Spacing, Tones } from '@/constants/theme';
import { useStrings } from '@/i18n';
import { isListLimit, openPaywall } from '@/upsells';

const KIND_EMOJI: Record<ListKind, string> = { movies: '🎬', places: '📍', gifts: '🎁', custom: '📝' };

export default function NewList() {
  const s = useStrings();
  const queryClient = useQueryClient();
  const [kind, setKind] = useState<ListKind>('movies');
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

      {LIST_KINDS.map((k) => {
        const tone = Tones[LIST_LOOK[k].tone];
        const selected = k === kind;
        return (
          <Tap key={k} accessibilityRole="radio" accessibilityState={{ selected }} onPress={() => setKind(k)} scaleTo={0.97}>
            <Card tone={LIST_LOOK[k].tone} style={selected ? { borderColor: tone.color, borderWidth: 2 } : undefined}>
              <View style={styles.kindRow}>
                <Text style={styles.kindEmoji}>{KIND_EMOJI[k]}</Text>
                <View style={styles.flex}>
                  <T variant="heading">{s.listKinds[k]}</T>
                  <T variant="small">{s.listKindHints[k]}</T>
                </View>
                <View style={[styles.radio, selected && { backgroundColor: tone.color, borderColor: tone.color }]} />
              </View>
            </Card>
          </Tap>
        );
      })}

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
  kindRow: { flexDirection: 'row', alignItems: 'center', gap: Spacing.three },
  kindEmoji: { fontSize: 28, lineHeight: 34 },
  radio: { width: 22, height: 22, borderRadius: 11, borderWidth: 2, borderColor: Colors.border },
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
