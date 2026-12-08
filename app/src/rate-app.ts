import * as StoreReview from 'expo-store-review';
import { Linking, Platform } from 'react-native';

import { deviceStore } from '@/device-store';

// "Оцените Ailu": a button in the profile that opens the store's rating page, and the system's own
// review sheet after a good moment (new achievement, finished goal, a long streak counted today).
//
// The sheet is the store's native one (SKStoreReviewController / Play In-App Review): it has its own
// "Not now", and the stores themselves cap how often it really appears (Apple: 3 times a year). On top
// of that this phone asks at most once every ASK_EVERY_DAYS days, never in the first FIRST_DAYS days
// after install, and never again once the person tapped "Rate" in the profile.

const APP_STORE_ID = '6840164020'; // app/eas.json → submit.production.ios.ascAppId
const ANDROID_PACKAGE = 'kz.ailu.app';

const FIRST_DAYS = 3;
const ASK_EVERY_DAYS = 90;
// Let the celebration play before the sheet covers it.
const DELAY_MS = 1500;
const DAY_MS = 24 * 60 * 60 * 1000;

const KEY_FIRST_SEEN = 'review.firstSeen';
const KEY_LAST_ASKED = 'review.lastAsked';
const KEY_RATED = 'review.rated';

export type ReviewMoment = 'achievement' | 'goal' | 'streak';

export const canRate = Platform.OS === 'ios' || Platform.OS === 'android';

async function number(key: string) {
  const raw = await deviceStore.read(key);
  const n = raw === null ? NaN : Number(raw);
  return Number.isFinite(n) ? n : null;
}

// Called on the home screen so "days since install" has a start.
export async function noteFirstSeen() {
  if (!canRate) return;
  if ((await number(KEY_FIRST_SEEN)) === null) await deviceStore.write(KEY_FIRST_SEEN, String(Date.now()));
}

export async function shouldAskForReview(now = Date.now()): Promise<boolean> {
  if (!canRate) return false;
  if ((await deviceStore.read(KEY_RATED)) !== null) return false;
  const first = await number(KEY_FIRST_SEEN);
  if (first === null) {
    await deviceStore.write(KEY_FIRST_SEEN, String(now));
    return false;
  }
  if (now - first < FIRST_DAYS * DAY_MS) return false;
  const last = await number(KEY_LAST_ASKED);
  return last === null || now - last >= ASK_EVERY_DAYS * DAY_MS;
}

let pending = false;

// After a good moment: maybe show the store's review sheet. Never throws, never blocks.
export async function askForReviewAfter(_moment: ReviewMoment) {
  if (pending) return;
  pending = true;
  try {
    if (!(await shouldAskForReview())) return;
    if (!(await StoreReview.isAvailableAsync())) return;
    // Remember the ask first: if the sheet fails we'd rather skip one than nag twice.
    await deviceStore.write(KEY_LAST_ASKED, String(Date.now()));
    await new Promise((r) => setTimeout(r, DELAY_MS));
    await StoreReview.requestReview();
  } catch {
    // No sheet this time; the profile button still works.
  } finally {
    pending = false;
  }
}

// The profile button: straight to the rating page of the store this phone uses.
export async function openStoreRating() {
  await deviceStore.write(KEY_RATED, String(Date.now()));
  if (Platform.OS === 'ios') {
    await Linking.openURL(`https://apps.apple.com/app/id${APP_STORE_ID}?action=write-review`);
    return;
  }
  try {
    await Linking.openURL(`market://details?id=${ANDROID_PACKAGE}&showAllReviews=true`);
  } catch {
    await Linking.openURL(`https://play.google.com/store/apps/details?id=${ANDROID_PACKAGE}&showAllReviews=true`);
  }
}
