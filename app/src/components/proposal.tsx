import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { router } from 'expo-router';
import { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { api } from '@/api/client';
import type { Gender, ProposalState } from '@/api/types';
import { Burst, Pulse } from '@/components/motion';
import { Button, Card, ErrorText, T } from '@/components/ui';
import { Spacing } from '@/constants/theme';
import { useStrings } from '@/i18n';

// The engaged card stays on Today for two weeks after the "yes".
const ENGAGED_DAYS = 14;

function useProposal(pollMs: number) {
  return useQuery({ queryKey: ['proposal'], queryFn: api.proposal, refetchInterval: pollMs });
}

function useProposalUpdate<A>(fn: (arg: A) => Promise<ProposalState>) {
  const queryClient = useQueryClient();
  return useMutation({ mutationFn: fn, onSuccess: (state) => queryClient.setQueryData(['proposal'], state) });
}

// Top of Today: a proposal waiting for her answer, his proposal waiting, the "yes", or a "not yet".
export function ProposalMoment({ partnerName, myGender, pollMs }: { partnerName: string; myGender?: Gender | null; pollMs: number }) {
  const s = useStrings();
  const proposal = useProposal(pollMs);
  const answer = useProposalUpdate(({ id, yes }: { id: string; yes: boolean }) => api.answerProposal(id, yes));
  const withdraw = useProposalUpdate((id: string) => api.withdrawProposal(id));
  const [now] = useState(() => Date.now());
  const data = proposal.data;
  if (!data) return null;

  const { pending, last, engagedAt } = data;
  if (pending && !pending.fromMe)
    return (
      <Card tone="pink" style={styles.moment}>
        <Pulse from={0.92} to={1.1} duration={1200}>
          <Text style={styles.ring}>💍</Text>
        </Pulse>
        <T variant="label" style={styles.center}>
          {s.proposalForYou(partnerName)}
        </T>
        {pending.message !== '' && (
          <T variant="secondary" style={styles.center}>
            «{pending.message}»
          </T>
        )}
        {/* He asks her, so the question agrees with her gender. */}
        <T variant="title" style={styles.center}>
          {s.proposeQuestion(myGender)}
        </T>
        <ErrorText error={answer.error} />
        <View style={styles.buttons}>
          <Button title={s.proposalYes} onPress={() => answer.mutate({ id: pending.id, yes: true })} loading={answer.isPending} />
          <Button title={s.proposalLater} variant="ghost" onPress={() => answer.mutate({ id: pending.id, yes: false })} disabled={answer.isPending} />
        </View>
      </Card>
    );

  if (pending?.fromMe)
    return (
      <Card tone="gold">
        <T variant="heading">{s.proposeSentTitle}</T>
        <T variant="secondary">{s.proposeSentBody(partnerName)}</T>
        <ErrorText error={withdraw.error} />
        <Button title={s.proposeWithdraw} variant="ghost" onPress={() => withdraw.mutate(pending.id)} loading={withdraw.isPending} />
      </Card>
    );

  if (engagedAt && now - Date.parse(engagedAt) < ENGAGED_DAYS * 86_400_000)
    return (
      <Card tone="gold" style={styles.moment}>
        <View style={styles.burstBox}>
          <Burst size={180} />
          <Text style={styles.ring}>💍</Text>
        </View>
        <T variant="title" style={styles.center}>
          {s.proposalEngaged}
        </T>
        <T variant="secondary" style={styles.center}>
          {s.proposalEngagedBody(s.date(localDay(engagedAt)))}
        </T>
      </Card>
    );

  if (last?.fromMe && last.accepted === false && data.retryAt)
    return (
      <Card tone="lavender">
        <T variant="secondary">{s.proposalLaterMine(partnerName, s.date(localDay(data.retryAt)))}</T>
      </Card>
    );

  return null;
}

// Lower on Today, only for a man who isn't married and hasn't proposed yet (the server decides).
export function ProposeCard({ pollMs }: { pollMs: number }) {
  const s = useStrings();
  const proposal = useProposal(pollMs);
  if (!proposal.data?.canPropose) return null;
  return (
    <Card tone="pink">
      <T variant="heading">{s.proposeTitle}</T>
      <T variant="secondary">{s.proposeHint}</T>
      <Button title={s.proposeCta} onPress={() => router.push('/proposal')} />
    </Card>
  );
}

// yyyy-MM-dd of an instant on this phone's calendar.
function localDay(iso: string) {
  const d = new Date(iso);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

const styles = StyleSheet.create({
  moment: { alignItems: 'center', gap: Spacing.two },
  ring: { fontSize: 56, textAlign: 'center' },
  center: { textAlign: 'center' },
  buttons: { alignSelf: 'stretch', gap: Spacing.two },
  burstBox: { alignItems: 'center', justifyContent: 'center', minHeight: 80 },
});
