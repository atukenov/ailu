import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { router } from 'expo-router';
import { useState } from 'react';
import { StyleSheet, Text } from 'react-native';

import { api } from '@/api/client';
import { Pulse } from '@/components/motion';
import { Button, Card, ErrorText, Field, Screen, T, TopBar } from '@/components/ui';
import { Spacing } from '@/constants/theme';
import { useStrings } from '@/i18n';

// He writes a few words; she sees them with the question on her Today screen (components/proposal.tsx).
export default function ProposalScreen() {
  const s = useStrings();
  const queryClient = useQueryClient();
  const couple = useQuery({ queryKey: ['couple'], queryFn: api.couple });
  const partnerGender = couple.data?.partner?.gender;
  const [message, setMessage] = useState('');
  const send = useMutation({
    mutationFn: () => api.propose(message.trim()),
    onSuccess: (state) => {
      queryClient.setQueryData(['proposal'], state);
      router.back();
    },
  });

  return (
    <Screen>
      <TopBar title={s.proposeScreen} onBack={() => router.back()} />
      <T variant="secondary">{s.proposeHint}</T>
      <Field
        label={s.proposeMessageLabel}
        value={message}
        onChangeText={setMessage}
        placeholder={s.proposePlaceholder(partnerGender)}
        multiline
        maxLength={500}
        style={styles.message}
      />
      <T variant="label">{s.proposePreview}</T>
      <Card tone="pink" style={styles.preview}>
        <Pulse from={0.94} to={1.08} duration={1400}>
          <Text style={styles.ring}>💍</Text>
        </Pulse>
        {message.trim() !== '' && (
          <T variant="secondary" style={styles.center}>
            «{message.trim()}»
          </T>
        )}
        <T variant="title" style={styles.center}>
          {s.proposeQuestion(partnerGender)}
        </T>
      </Card>
      <ErrorText error={send.error} />
      <Button title={s.proposeSend} onPress={() => send.mutate()} loading={send.isPending} />
    </Screen>
  );
}

const styles = StyleSheet.create({
  message: { minHeight: 120, textAlignVertical: 'top' },
  preview: { alignItems: 'center', gap: Spacing.two },
  ring: { fontSize: 56 },
  center: { textAlign: 'center' },
});
