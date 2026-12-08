import { QueryClient, QueryClientProvider, useQuery } from '@tanstack/react-query';
import { Stack } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import { useEffect, useState } from 'react';

import { api } from '@/api/client';
import { profileDone } from '@/api/types';
import { FloatingPet } from '@/components/floating-pet';
import { PingOverlay } from '@/components/ping';
import { Colors } from '@/constants/theme';
import { usePurchaseSync } from '@/purchases';
import { SessionProvider, useSession } from '@/session';
import { useWidgetSync } from '@/widget/sync';

SplashScreen.preventAutoHideAsync();

export default function RootLayout() {
  const [queryClient] = useState(() => new QueryClient({ defaultOptions: { queries: { retry: 1 } } }));
  return (
    <QueryClientProvider client={queryClient}>
      <SessionProvider>
        <StatusBar style="light" />
        <Routes />
      </SessionProvider>
    </QueryClientProvider>
  );
}

// Three states decide where a person can be: signed out, signed in without a couple, or in a couple.
function Routes() {
  const { status, user } = useSession();
  const signedIn = status === 'signedIn';
  const couple = useQuery({ queryKey: ['couple'], queryFn: api.couple, enabled: signedIn });

  const ready = status === 'signedOut' || (signedIn && !couple.isPending);
  useEffect(() => {
    if (ready) SplashScreen.hideAsync();
  }, [ready]);
  if (!ready) return null;

  const named = !!user?.name;
  // Birthday, gender and married are asked once after the name; everything else waits for them.
  const known = named && profileDone(user);
  const paired = !!couple.data;
  // "Since when are you together?" comes once after pairing; a server without it never asks.
  const asked = couple.data?.togetherAsked ?? true;

  return (
    <>
      <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: Colors.background } }}>
        <Stack.Protected guard={!signedIn}>
          <Stack.Screen name="sign-in" />
        </Stack.Protected>
        <Stack.Protected guard={signedIn && !named}>
          <Stack.Screen name="name" />
        </Stack.Protected>
        <Stack.Protected guard={signedIn && named && !known}>
          <Stack.Screen name="about" />
        </Stack.Protected>
        <Stack.Protected guard={signedIn && known && !paired}>
          <Stack.Screen name="pair" />
        </Stack.Protected>
        {/* An ended couple's archive stays open whether or not the person has paired again. */}
        <Stack.Protected guard={signedIn && named}>
          <Stack.Screen name="archive/[coupleId]/index" />
          <Stack.Screen name="archive/[coupleId]/[id]" />
        </Stack.Protected>
        <Stack.Protected guard={signedIn && known && paired && !asked}>
          <Stack.Screen name="together/setup" />
        </Stack.Protected>
        <Stack.Protected guard={signedIn && known && paired && asked}>
          <Stack.Screen name="index" />
          <Stack.Screen name="together/index" />
          <Stack.Screen name="proposal" options={{ presentation: 'modal' }} />
          <Stack.Screen name="profile" options={{ presentation: 'modal' }} />
          <Stack.Screen name="memories/index" />
          <Stack.Screen name="memories/new" />
          <Stack.Screen name="memories/[id]" />
          <Stack.Screen name="goals/index" />
          <Stack.Screen name="goals/new" />
          <Stack.Screen name="goals/[id]" />
          <Stack.Screen name="calendar/index" />
          <Stack.Screen name="calendar/edit" />
          <Stack.Screen name="countdowns/index" />
          <Stack.Screen name="countdowns/edit" />
          <Stack.Screen name="lists/index" />
          <Stack.Screen name="lists/new" />
          <Stack.Screen name="lists/add" options={{ presentation: 'modal' }} />
          <Stack.Screen name="lists/[id]" />
          <Stack.Screen name="recipes/index" />
          <Stack.Screen name="recipes/[id]" />
          <Stack.Screen name="challenge" />
          <Stack.Screen name="ping" options={{ presentation: 'modal' }} />
          <Stack.Screen name="love-quiz" />
          <Stack.Screen name="pet" />
          <Stack.Screen name="ai-picks" />
          <Stack.Screen name="chess" />
          <Stack.Screen name="timeline" />
          <Stack.Screen name="year-story" />
          <Stack.Screen name="achievements/index" />
          <Stack.Screen name="achievements/[slug]" />
          <Stack.Screen name="achievements/celebrate" options={{ presentation: 'modal' }} />
          <Stack.Screen name="paywall" options={{ presentation: 'modal' }} />
          <Stack.Screen name="redeem" options={{ presentation: 'modal' }} />
          <Stack.Screen name="share" options={{ presentation: 'modal' }} />
          <Stack.Screen name="feedback" options={{ presentation: 'modal' }} />
        </Stack.Protected>
      </Stack>
      {signedIn && known && paired && <PurchaseSync />}
      {signedIn && known && paired && <WidgetSync />}
      {/* The pet floats above every screen, like the streak pets in TikTok. */}
      {signedIn && known && paired && <FloatingPet />}
      {/* The partner's "thinking of you" or "wake up" plays over whatever screen is open. */}
      {signedIn && known && paired && (
        <PingOverlay partnerName={couple.data?.partner?.name ?? ''} partnerGender={couple.data?.partner?.gender} />
      )}
    </>
  );
}

function PurchaseSync() {
  usePurchaseSync();
  return null;
}

function WidgetSync() {
  useWidgetSync();
  return null;
}
