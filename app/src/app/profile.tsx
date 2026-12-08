import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { router } from 'expo-router';
import { useState } from 'react';
import { Alert, Platform, StyleSheet, View } from 'react-native';

import { api } from '@/api/client';
import type { User } from '@/api/types';
import { AboutForm } from '@/components/about-form';
import { Avatar, EmojiPicker, PlanTag } from '@/components/avatar';
import { DeleteAccountButton } from '@/components/delete-account';
import { LegalLinks } from '@/components/legal-links';
import { PastCouples } from '@/components/past-couples';
import { replayWalkthrough } from '@/components/walkthrough';
import { Button, Card, Chip, ErrorText, Screen, T, TopBar } from '@/components/ui';
import { Spacing } from '@/constants/theme';
import { useStrings } from '@/i18n';
import { manageSubscription, restorePurchases, startTrial, useBilling } from '@/purchases';
import { canRate, openStoreRating } from '@/rate-app';
import { useSession } from '@/session';

// English is left out until it is translated (see i18n/index.ts).
const LANGUAGES: { value: User['locale']; native: string }[] = [
  { value: 'ru', native: 'Русский' },
  { value: 'kk', native: 'Қазақша' },
];

export default function Profile() {
  const s = useStrings();
  const queryClient = useQueryClient();
  const { user, setUser, signOut } = useSession();
  const couple = useQuery({ queryKey: ['couple'], queryFn: api.couple });

  // Tasks and questions come from the server in the reader's language, so they reload with it.
  const language = useMutation({
    mutationFn: (locale: User['locale']) => api.updateMe({ locale }),
    onSuccess: (user) => {
      setUser(user);
      void queryClient.invalidateQueries({ queryKey: ['today'] });
    },
  });
  const pingPush = useMutation({
    mutationFn: (on: boolean) => api.updateMe({ pingPush: on }),
    onSuccess: (user) => setUser(user),
  });
  const [picking, setPicking] = useState(false);
  const [editingAbout, setEditingAbout] = useState(false);
  const emoji = useMutation({
    mutationFn: (avatarEmoji: string) => api.updateMe({ avatarEmoji }),
    onSuccess: (user) => {
      setUser(user);
      setPicking(false);
    },
  });
  const end = useMutation({
    mutationFn: api.endCouple,
    onSuccess: () => {
      queryClient.removeQueries({ queryKey: ['today'] });
      queryClient.removeQueries({ queryKey: ['mood'] });
      queryClient.setQueryData(['couple'], null);
    },
  });

  const mood = useQuery({ queryKey: ['mood'], queryFn: api.mood });
  const withdraw = useMutation({
    mutationFn: api.withdrawMoodConsent,
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['mood'] }),
  });
  const confirmWithdraw = () => {
    if (Platform.OS === 'web') {
      if (globalThis.confirm?.(s.moodWithdrawConfirm)) withdraw.mutate();
      return;
    }
    Alert.alert(s.moodWithdraw, s.moodWithdrawConfirm, [
      { text: s.cancel, style: 'cancel' },
      { text: s.delete, style: 'destructive', onPress: () => withdraw.mutate() },
    ]);
  };

  const billing = useBilling();
  const trial = useMutation({ mutationFn: startTrial });
  const restore = useMutation({ mutationFn: restorePurchases });
  const manage = useMutation({ mutationFn: manageSubscription });
  const native = Platform.OS === 'ios' || Platform.OS === 'android';
  const sub = billing.data?.subscription;
  const store = sub?.provider === 'apple' || sub?.provider === 'google';
  // A renewing store subscription shows its next charge; TestFlight renews daily, so periodEnd would say tomorrow.
  const subEnd = sub && s.date((sub.autoRenew ? sub.nextPaymentAt : sub.periodEnd).slice(0, 10));
  const subLine = !sub
    ? null
    : sub.provider === 'trial'
      ? s.planTrialEnds(subEnd!)
      : sub.provider === 'gift'
        ? s.planGiftEnds(subEnd!)
        : sub.provider === 'promo'
          ? s.planPromoEnds(subEnd!)
          : sub.autoRenew && sub.paidByMe
            ? s.planRenews(subEnd!)
            : s.planEnds(subEnd!);

  const confirmEnd = () => {
    if (Platform.OS === 'web') {
      if (globalThis.confirm?.(s.endCoupleConfirm)) end.mutate();
      return;
    }
    Alert.alert(s.endCouple, s.endCoupleConfirm, [
      { text: s.cancel, style: 'cancel' },
      { text: s.endCouple, style: 'destructive', onPress: () => end.mutate() },
    ]);
  };

  return (
    <Screen>
      {/* Profile opens as a sheet; a visible back makes the way out obvious on every platform. */}
      <TopBar title={s.profile} onBack={() => router.back()} />
      <Card tone="pink" style={styles.who}>
        <View style={styles.avatars}>
          <Avatar name={user?.name ?? s.someone} emoji={user?.avatarEmoji} tone="pink" badgeLeft={!!couple.data?.partner?.name} onPress={() => setPicking((p) => !p)} />
          {couple.data?.partner?.name && (
            <Avatar name={couple.data.partner.name} emoji={couple.data.partner.avatarEmoji} tone="lavender" overlap />
          )}
        </View>
        <T variant="heading" style={styles.whoText}>
          {couple.data?.partner?.name ? s.coupleNames(user?.name ?? s.someone, couple.data.partner.name) : user?.name}
        </T>
        {billing.data && <PlanTag plan={billing.data.plan} />}
        <T variant="secondary" style={styles.whoText}>
          {user?.phone}
        </T>
        {couple.data && (
          <Button title={`♥ ${s.togetherRow(s.date(couple.data.togetherSince))} ›`} variant="ghost" onPress={() => router.push('/together')} />
        )}
      </Card>

      {picking && (
        <Card tone="pink">
          <T variant="label">{s.avatarEmojiTitle}</T>
          <T variant="secondary">{s.avatarEmojiHint}</T>
          <EmojiPicker value={user?.avatarEmoji} onPick={(e) => emoji.mutate(e)} />
          {user?.avatarEmoji && (
            <Button title={s.avatarEmojiRemove} variant="ghost" onPress={() => emoji.mutate('')} loading={emoji.isPending} />
          )}
          <ErrorText error={emoji.error} />
        </Card>
      )}

      <Card tone="mint">
        <T variant="label">{s.aboutMe}</T>
        {editingAbout ? (
          <AboutForm
            user={user}
            saveTitle={s.save}
            onSaved={(u) => {
              setUser(u);
              setEditingAbout(false);
              // The proposal button depends on gender and marriage.
              void queryClient.invalidateQueries({ queryKey: ['proposal'] });
            }}
          />
        ) : (
          <>
            <T variant="secondary">
              {[
                user?.birthDate && s.date(user.birthDate),
                user?.gender && s.genders[user.gender],
                user?.married != null && (user.married ? s.marriedYes(user.gender) : s.marriedNo(user.gender)),
              ]
                .filter(Boolean)
                .join(' · ')}
            </T>
            <Button title={s.aboutEdit} variant="ghost" onPress={() => setEditingAbout(true)} />
          </>
        )}
      </Card>

      <Card tone="sky">
        <T variant="label">{s.language}</T>
        <View style={styles.languages} accessibilityRole="radiogroup">
          {LANGUAGES.map((l) => (
            <Chip key={l.value} label={l.native} selected={user?.locale === l.value} onPress={() => language.mutate(l.value)} />
          ))}
        </View>
        <ErrorText error={language.error} />
      </Card>

      <Card tone="gold">
        <T variant="label">{s.tourReplayTitle}</T>
        <T variant="secondary">{s.tourReplayHint}</T>
        <Button
          title={s.tourReplay}
          variant="ghost"
          onPress={() => {
            replayWalkthrough();
            // The tour runs on Today, which is under this sheet (or opened fresh if the profile was opened directly).
            if (router.canGoBack()) router.back();
            else router.replace('/');
          }}
        />
      </Card>

      <Card tone="pink">
        <T variant="label">{s.pingPushTitle}</T>
        <T variant="secondary">{s.pingPushHint}</T>
        <View style={styles.languages} accessibilityRole="radiogroup">
          <Chip label={s.pingPushOn} selected={user?.pingPush !== false} onPress={() => pingPush.mutate(true)} />
          <Chip label={s.pingPushOff} selected={user?.pingPush === false} onPress={() => pingPush.mutate(false)} />
        </View>
        <ErrorText error={pingPush.error} />
      </Card>

      <Card tone="mint">
        <T variant="label">{s.shareTitle}</T>
        <T variant="secondary">{s.shareHint}</T>
        <Button title={`${s.shareOpen} ›`} variant="ghost" onPress={() => router.push('/share')} />
      </Card>

      <Card tone="sky">
        <T variant="label">{s.feedbackTitle}</T>
        <T variant="secondary">{s.feedbackHint}</T>
        <Button title={`${s.feedbackOpen} ›`} variant="ghost" onPress={() => router.push('/feedback')} />
      </Card>

      <Card tone="lavender">
        <T variant="label">{s.loveQuiz}</T>
        <T variant="secondary">{s.loveQuizNotLabel}</T>
        <Button title={s.loveQuiz} variant="ghost" onPress={() => router.push('/love-quiz')} />
      </Card>

      <Card tone="coral">
        <T variant="label">{s.yearStory}</T>
        <T variant="secondary">{s.yearStoryIntro}</T>
        <Button title={s.yearStoryOpen} variant="ghost" onPress={() => router.push('/year-story')} />
      </Card>

      <PastCouples />

      {billing.data && (
        <Card tone="gold">
          <T variant="label">{s.planTitle}</T>
          <T variant="heading">{s.planName(billing.data.plan)}</T>
          {subLine && <T variant="secondary">{subLine}</T>}
          {sub && store && (
            <T variant="secondary">
              {sub.paidByMe ? s.planPaidByMe : s.planPaidByPartner(couple.data?.partner?.name ?? s.someone)}
            </T>
          )}
          {billing.data.plan !== 'premium' && <Button title={s.planChoose} onPress={() => router.push('/paywall')} />}
          {billing.data.plan === 'free' && billing.data.trialAvailable && (
            <Button
              title={s.planTrial(billing.data.trialDays)}
              variant="ghost"
              onPress={() => trial.mutate()}
              loading={trial.isPending}
            />
          )}
          {native && sub?.paidByMe && store && (
            <Button
              title={s.planManage}
              variant="ghost"
              onPress={() => manage.mutate(billing.data)}
              loading={manage.isPending}
            />
          )}
          <Button title={s.planEnterCode} variant="ghost" onPress={() => router.push('/redeem')} />
          {native && (
            <Button title={s.planRestore} variant="ghost" onPress={() => restore.mutate()} loading={restore.isPending} />
          )}
          {restore.isSuccess && (
            <T variant="small">{restore.data ? s.planRestored : s.planNothingToRestore}</T>
          )}
          {sub?.provider !== 'gift' && sub?.provider !== 'promo' && <T variant="small">{s.planCancelAnytime}</T>}
          <ErrorText error={trial.error ?? restore.error ?? manage.error} />
        </Card>
      )}

      {canRate && (
        <Card tone="gold">
          <T variant="label">{s.rateTitle}</T>
          <T variant="secondary">{s.rateHint}</T>
          <Button title={s.rateButton} variant="ghost" onPress={() => void openStoreRating()} />
        </Card>
      )}

      {mood.data?.consented && (
        <>
          <ErrorText error={withdraw.error} />
          <Button title={s.moodWithdraw} variant="ghost" onPress={confirmWithdraw} loading={withdraw.isPending} />
        </>
      )}
      <ErrorText error={end.error} />
      <Button title={s.endCouple} variant="ghost" onPress={confirmEnd} loading={end.isPending} />
      <Button
        title={s.signOut}
        variant="ghost"
        onPress={async () => {
          router.dismissAll();
          await signOut();
        }}
      />
      <DeleteAccountButton />
      <LegalLinks />
    </Screen>
  );
}

const styles = StyleSheet.create({
  who: { alignItems: 'center' },
  whoText: { textAlign: 'center' },
  avatars: { flexDirection: 'row', marginBottom: Spacing.one },
  languages: { flexDirection: 'row', gap: Spacing.two, flexWrap: 'wrap' },
});
