import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { api } from '@/api/client';
import type { Pet, PetExtra, PetOutfit, PetSlot, PetWardrobe as Wardrobe, Today } from '@/api/types';
import { deviceStore } from '@/device-store';
import { Tap, tapFeedback } from '@/components/motion';
import { PetExtraIcon } from '@/components/pet';
import { Card, ErrorText, T } from '@/components/ui';
import { Colors, Radius, Spacing, Tones } from '@/constants/theme';
import { useStrings } from '@/i18n';

const SLOTS: PetSlot[] = ['head', 'neck', 'face'];
export const SEEN_KEY = 'pet.extrasSeen';

// How many won extras this phone has already shown, so the floating pet can say when a new one is won.
export function useSeenExtras() {
  return useQuery({
    queryKey: ['petExtrasSeen'],
    queryFn: async () => Number((await deviceStore.read(SEEN_KEY)) ?? 0) || 0,
    staleTime: Infinity,
  });
}

// The pet's wardrobe on the pet screen. A tap puts an extra on (or takes it off) for both partners at
// once. Extras still to win show the streak they need; Premium ones open the paywall.
export function PetWardrobe({ pet, onWears }: { pet: Pet; onWears: (wears: PetOutfit) => void }) {
  const s = useStrings();
  const queryClient = useQueryClient();
  const wardrobe = useQuery({ queryKey: ['petWardrobe'], queryFn: api.petWardrobe });
  const [hint, setHint] = useState<string | null>(null);
  const wears = wardrobe.data?.wears ?? pet.wears;

  // Opening the wardrobe counts every won extra as seen.
  useEffect(() => {
    void deviceStore.write(SEEN_KEY, String(pet.extras));
    queryClient.setQueryData(['petExtrasSeen'], pet.extras);
  }, [pet.extras, queryClient]);

  const dress = useMutation({
    mutationFn: api.dressPet,
    onMutate: (outfit) => {
      onWears(outfit);
      queryClient.setQueryData<Wardrobe>(['petWardrobe'], (old) => (old ? { ...old, wears: outfit } : old));
      queryClient.setQueryData<Today>(['today'], (old) =>
        old?.streak.pet ? { ...old, streak: { ...old.streak, pet: { ...old.streak.pet, wears: outfit } } } : old,
      );
    },
    onSuccess: (data) => {
      queryClient.setQueryData(['petWardrobe'], data);
      onWears(data.wears);
    },
    onError: () => {
      void queryClient.invalidateQueries({ queryKey: ['petWardrobe'] });
      void queryClient.invalidateQueries({ queryKey: ['today'] });
    },
  });

  const items = wardrobe.data?.items ?? [];
  const best = wardrobe.data?.bestDays ?? 0;
  const next = items
    .filter((i) => !i.unlocked && i.unlockAt !== null)
    .sort((a, b) => (a.unlockAt ?? 0) - (b.unlockAt ?? 0))[0];

  const pick = (slot: PetSlot, item: PetExtra | null) => {
    tapFeedback();
    setHint(null);
    if (item && !item.unlocked) {
      if (item.premium) router.push('/paywall?reason=pet');
      else setHint(s.petExtraLocked(item.unlockAt ?? 0, s.petExtraNames[item.id]));
      return;
    }
    const id = item?.id ?? null;
    if (wears[slot] === id) return;
    dress.mutate({ ...wears, [slot]: id });
  };

  return (
    <Card tone="gold">
      <T variant="label">{s.petExtras}</T>
      <T variant="small">{s.petExtrasBody}</T>
      {wardrobe.data && (
        <T variant="small" style={{ color: Colors.gold }}>
          {next ? s.petExtraNext((next.unlockAt ?? 0) - best, s.petExtraNames[next.id]) : s.petExtraAll}
        </T>
      )}
      {SLOTS.map((slot) => (
        <View key={slot} style={styles.slot}>
          <T variant="heading">{s.petSlots[slot]}</T>
          <View style={styles.row}>
            <Tile on={wears[slot] === null} label={s.petExtraNone} onPress={() => pick(slot, null)}>
              <Text style={styles.none}>∅</Text>
            </Tile>
            {items
              .filter((i) => i.slot === slot)
              .map((item) => (
                <Tile
                  key={item.id}
                  on={wears[slot] === item.id}
                  locked={!item.unlocked}
                  premium={item.premium}
                  label={
                    item.unlocked ? s.petExtraNames[item.id] : item.premium ? 'Premium' : `🔒 ${s.petExtraAt(item.unlockAt ?? 0)}`
                  }
                  a11y={s.petExtraNames[item.id]}
                  onPress={() => pick(slot, item)}>
                  <PetExtraIcon id={item.id} size={44} />
                </Tile>
              ))}
          </View>
        </View>
      ))}
      {hint && <T variant="small">{hint}</T>}
      <ErrorText error={dress.error ?? wardrobe.error} />
    </Card>
  );
}

function Tile({ on, locked, premium, label, a11y, onPress, children }: {
  on: boolean;
  locked?: boolean;
  premium?: boolean;
  label: string;
  a11y?: string;
  onPress: () => void;
  children: React.ReactNode;
}) {
  return (
    <Tap
      accessibilityRole="radio"
      accessibilityState={{ selected: on, disabled: locked }}
      accessibilityLabel={a11y ?? label}
      onPress={onPress}
      style={[styles.tile, on && styles.tileOn, premium && styles.tilePremium]}>
      <View style={[styles.icon, locked && styles.locked]}>{children}</View>
      <Text numberOfLines={2} style={[styles.caption, premium && locked && { color: Colors.lavender }]}>
        {label}
      </Text>
    </Tap>
  );
}

const styles = StyleSheet.create({
  slot: { gap: Spacing.two, marginTop: Spacing.two },
  row: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.two },
  tile: {
    width: 88,
    alignItems: 'center',
    gap: 4,
    paddingVertical: Spacing.two,
    paddingHorizontal: 4,
    borderRadius: Radius.md,
    borderWidth: 1,
    borderColor: Colors.border,
    backgroundColor: Colors.surface,
  },
  tileOn: { borderColor: Tones.gold.border, backgroundColor: Tones.gold.wash[0], borderWidth: 2 },
  tilePremium: { borderStyle: 'dashed' },
  icon: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  locked: { opacity: 0.32 },
  none: { color: Colors.textMuted, fontSize: 24 },
  caption: { color: Colors.textSecondary, fontSize: 11, lineHeight: 14, textAlign: 'center' },
});
