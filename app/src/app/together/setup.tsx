import { useMutation, useQuery } from '@tanstack/react-query';

import { api } from '@/api/client';
import { PartnerAnswer, TogetherForm, useTogetherRefresh } from '@/components/together';
import { Button, Card, Centered, ErrorText, Screen, T } from '@/components/ui';
import { useStrings } from '@/i18n';

// Asked once right after pairing, and once for couples who paired before it existed: many join Ailu a year
// or more into their story. Answering (or skipping) refreshes the couple, which opens Today.
export default function TogetherSetup() {
  const s = useStrings();
  const refreshAll = useTogetherRefresh();
  const together = useQuery({ queryKey: ['together'], queryFn: api.together });
  const couple = useQuery({ queryKey: ['couple'], queryFn: api.couple });
  const skip = useMutation({ mutationFn: () => api.setTogether(null, null), onSuccess: refreshAll });

  if (together.isPending) return <Centered />;
  const partnerName = couple.data?.partner?.name ?? s.partnerFallback;
  const state = together.data;
  const partnerDated = !!state?.partner?.date;
  return (
    <Screen>
      <Card tone="pink">
        <T variant="heading">{s.togetherTitle}</T>
        <T variant="secondary">{s.togetherHint}</T>
        {state && <PartnerAnswer state={state} partnerName={partnerName} partnerGender={couple.data?.partner?.gender} onSaved={refreshAll} />}
        {partnerDated && <T variant="label">{s.togetherOwn}</T>}
        <TogetherForm initial={state?.mine ?? null} onSaved={refreshAll} />
        <ErrorText error={together.error ?? skip.error} />
        <Button title={s.togetherSkip} variant="ghost" onPress={() => skip.mutate()} loading={skip.isPending} />
      </Card>
    </Screen>
  );
}
