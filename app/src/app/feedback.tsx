import { useMutation } from '@tanstack/react-query';
import Constants from 'expo-constants';
import { router } from 'expo-router';
import { useState } from 'react';
import { Platform, StyleSheet, View } from 'react-native';

import { api } from '@/api/client';
import { Button, Card, Chip, ErrorText, Field, Screen, T, TopBar } from '@/components/ui';
import { Spacing } from '@/constants/theme';
import { useStrings } from '@/i18n';
import { useSession } from '@/session';

export type FeedbackCategory = 'bug' | 'idea' | 'other';
const CATEGORIES: FeedbackCategory[] = ['bug', 'idea', 'other'];
// Same bounds as the server (FeedbackLimits).
const MIN = 3;
const MAX = 2000;

// "Write to us" from the profile: a short message to the team with an optional kind (bug, idea, other).
// The server keeps who sent it, the platform, app version and language, nothing else.
export default function Feedback() {
  const s = useStrings();
  const locale = useSession().user?.locale ?? 'ru';
  const [category, setCategory] = useState<FeedbackCategory | null>(null);
  const [message, setMessage] = useState('');
  const send = useMutation({
    mutationFn: () =>
      api.sendFeedback({
        category: category ?? undefined,
        message: message.trim(),
        platform: Platform.OS,
        appVersion: Constants.expoConfig?.version ?? '',
        locale,
      }),
    onSuccess: () => {
      setMessage('');
      setCategory(null);
    },
  });
  const ready = message.trim().length >= MIN;

  return (
    <Screen>
      <TopBar title={s.feedbackTitle} onBack={() => router.back()} />
      <T variant="secondary">{s.feedbackIntro}</T>
      <T variant="label">{s.feedbackCategoryLabel}</T>
      <View style={styles.chips} accessibilityRole="radiogroup">
        {CATEGORIES.map((c) => (
          <Chip
            key={c}
            label={s.feedbackCategory(c)}
            selected={category === c}
            onPress={() => setCategory(category === c ? null : c)}
          />
        ))}
      </View>
      <Field
        label={s.feedbackMessageLabel}
        value={message}
        onChangeText={(t) => {
          setMessage(t);
          if (send.isSuccess || send.isError) send.reset();
        }}
        placeholder={category === 'bug' ? s.feedbackBugPlaceholder : s.feedbackPlaceholder}
        multiline
        maxLength={MAX}
        style={styles.message}
      />
      <T variant="small">{s.feedbackPrivacy}</T>
      <ErrorText error={send.error} />
      <Button title={s.feedbackSend} onPress={() => send.mutate()} loading={send.isPending} disabled={!ready} />
      {send.isSuccess && (
        <Card tone="mint">
          <T style={styles.center}>{s.feedbackThanks}</T>
        </Card>
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  chips: { flexDirection: 'row', gap: Spacing.two, flexWrap: 'wrap' },
  message: { minHeight: 140, textAlignVertical: 'top' },
  center: { textAlign: 'center' },
});
