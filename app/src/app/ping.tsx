import { useQuery } from '@tanstack/react-query';
import { router } from 'expo-router';
import { StyleSheet, Text } from 'react-native';

import { api } from '@/api/client';
import { Pulse } from '@/components/motion';
import { PingBar, usePings } from '@/components/ping';
import { Screen, T, TopBar } from '@/components/ui';
import { Spacing } from '@/constants/theme';
import { useStrings } from '@/i18n';

// Opened from the "Думаю о тебе" tile on Today: the two pings ("thinking of you", the morning
// "wake up") with what the partner has seen. The partner's own pings still arrive over every screen.
export default function PingScreen() {
  const s = useStrings();
  const couple = useQuery({ queryKey: ['couple'], queryFn: api.couple });
  const pings = usePings();
  const partnerName = couple.data?.partner?.name ?? s.partnerFallback;
  const morning = pings.data ? pings.data.wakeUpBlocked !== 'not_morning' : true;

  return (
    <Screen>
      <TopBar title={s.pingScreen} onBack={() => router.back()} />
      <Pulse from={0.92} to={1.1} duration={1300} style={styles.heartBox}>
        <Text style={styles.heart}>💗</Text>
      </Pulse>
      <PingBar partnerName={partnerName} partnerGender={couple.data?.partner?.gender} />
      {!morning && (
        <T variant="small" style={styles.center}>
          {s.pingMorningNote}
        </T>
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  heartBox: { alignSelf: 'center', marginVertical: Spacing.four },
  heart: { fontSize: 88, lineHeight: 104, textAlign: 'center' },
  center: { textAlign: 'center' },
});
