import { router } from 'expo-router';

import { ApiError } from '@/api/client';
import type { Storage } from '@/api/types';
import { deviceStore } from '@/device-store';

// Remembers on this phone which soft upsells were already shown, so each one stays rare: the
// second-task paywall once a day, the streak-day-7 offer once per couple (monetization doc).
const read = (key: string) => deviceStore.read(`upsell.${key}`);
const write = (key: string, value: string) => deviceStore.write(`upsell.${key}`, value);

export const upsells = {
  // The day the second-task paywall was last shown (the couple's date from /today).
  taskShownOn: () => read('task'),
  markTaskShown: (date: string) => write('task', date),
  // Keyed by couple, so a new couple gets their own day-7 moment.
  streakShown: async (coupleId: string) => (await read(`streak7.${coupleId}`)) !== null,
  markStreakShown: (coupleId: string) => write(`streak7.${coupleId}`, '1'),
};

// Why the paywall opened: a full photo limit, a second task in a day, day 7 of the streak, a full goal limit,
// history older than the free plan shows, an achievement outside the free set, the love-languages quiz,
// AI selections (Premium only), a full countdown limit (Free 2, Plus 10), a full calendar (Free 10, Plus 50 plans, past ones included). Opened without a reason (from the profile), it shows both plans.
export type PaywallReason = 'photos' | 'task' | 'streak' | 'goals' | 'countdowns' | 'calendar' | 'lists' | 'recipes' | 'history' | 'achievements' | 'quiz' | 'ai' | 'pet' | 'chess';

export function openPaywall(reason?: PaywallReason) {
  router.push({ pathname: '/paywall', params: reason ? { reason } : {} });
}

// A full photo limit leads to the paywall while a bigger plan exists: Free (50) to Plus (150), Plus to
// Premium (500). A full Premium couple only sees the error. Goals work the same way: Free 3, Plus 10,
// Premium without a limit.
export function photoLimitReached(storage: Storage | undefined) {
  return storage?.plan !== 'premium' && storage?.photoLimit != null && storage.photos >= storage.photoLimit;
}

export function isListLimit(error: unknown) {
  return error instanceof ApiError && error.code === 'list_limit';
}

export function isPhotoLimit(error: unknown, storage: Storage | undefined) {
  return error instanceof ApiError && error.code === 'storage_full' && storage !== undefined && storage.plan !== 'premium';
}

// The plan with more room for photos and goals, if there is one.
export function biggerPlan(plan: Storage['plan'] | undefined): 'plus' | 'premium' | null {
  return plan === 'plus' ? 'premium' : plan === 'premium' ? null : 'plus';
}
