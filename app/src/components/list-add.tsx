import { useMutation } from '@tanstack/react-query';
import { type ComponentRef, useRef, useState } from 'react';
import { StyleSheet, TextInput, View } from 'react-native';

import { api } from '@/api/client';
import type { ListAssignee, ListKind, SharedList } from '@/api/types';
import { tapFeedback } from '@/components/motion';
import { Chip, ErrorText, RoundButton } from '@/components/ui';
import { Colors, Radius, Spacing, type Tone } from '@/constants/theme';
import { useStrings } from '@/i18n';

type Who = ListAssignee | 'anyone';

// The add row at the top of a list, and in the quick "add to list" sheet. A shopping item can say how
// much to buy; a chore at home says whose it is. Other lists take a note once something is typed.
// The field stays focused after adding, so a whole shopping list goes in one after another.
export function ListAddForm({
  listId,
  kind,
  tone,
  partner,
  onAdded,
  ensure,
}: {
  listId: string | null;
  kind: ListKind;
  tone: Tone;
  partner: string;
  onAdded: (list: SharedList, title: string) => void;
  // In the quick sheet the chosen list may not exist yet (listId null): ensure creates it first.
  ensure?: () => Promise<string>;
}) {
  const s = useStrings();
  const [title, setTitle] = useState('');
  const [note, setNote] = useState('');
  const [quantity, setQuantity] = useState('');
  const [who, setWho] = useState<Who>('anyone');
  const input = useRef<ComponentRef<typeof TextInput>>(null);
  const shopping = kind === 'shopping';
  const home = kind === 'home';

  const add = useMutation({
    mutationFn: async () => {
      const id = listId ?? (await ensure!());
      return api.addListItem(id, {
        title: title.trim(),
        note: !shopping && !home ? note.trim() || undefined : undefined,
        quantity: shopping ? quantity.trim() || undefined : undefined,
        assignee: home ? who : undefined,
      });
    },
    onSuccess: (l) => {
      tapFeedback();
      onAdded(l, title.trim());
      setTitle('');
      setNote('');
      setQuantity('');
      input.current?.focus();
    },
  });
  const submit = () => title.trim() && !add.isPending && add.mutate();

  return (
    <View style={styles.box}>
      <View style={styles.row}>
        <TextInput
          ref={input}
          value={title}
          onChangeText={setTitle}
          placeholder={s.listAddPlaceholder(kind)}
          placeholderTextColor={Colors.textMuted}
          maxLength={120}
          style={styles.input}
          onSubmitEditing={submit}
          submitBehavior="submit"
          returnKeyType="done"
        />
        {shopping && (
          <TextInput
            value={quantity}
            onChangeText={setQuantity}
            placeholder={s.listQuantityPlaceholder}
            placeholderTextColor={Colors.textMuted}
            accessibilityLabel={s.listQuantity}
            maxLength={20}
            style={[styles.input, styles.quantity]}
            onSubmitEditing={submit}
            returnKeyType="done"
          />
        )}
        <RoundButton label={s.listAdd} glyph="+" onPress={submit} active={!!title.trim()} />
      </View>
      {home && (
        <View style={styles.chips}>
          <Chip label={s.listAssignAnyone} selected={who === 'anyone'} tone={tone} onPress={() => setWho('anyone')} />
          <Chip label={s.listAssignMe} selected={who === 'me'} tone={tone} onPress={() => setWho('me')} />
          <Chip label={partner} selected={who === 'partner'} tone={tone} onPress={() => setWho('partner')} />
        </View>
      )}
      {!shopping && !home && !!title.trim() && (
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
    </View>
  );
}

const styles = StyleSheet.create({
  box: { gap: Spacing.two },
  row: { flexDirection: 'row', alignItems: 'center', gap: Spacing.two },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.two },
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
  quantity: { flexGrow: 0, flexShrink: 0, flexBasis: 92, width: 92, paddingHorizontal: Spacing.two, textAlign: 'center' },
  note: { flex: 0, minHeight: 60, paddingTop: Spacing.two, textAlignVertical: 'top' },
});
