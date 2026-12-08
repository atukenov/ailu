import Constants from 'expo-constants';
import { Platform, Share } from 'react-native';

import { api } from '@/api/client';

// "Share Ailu": the system share sheet with a message the person can edit first.
// The link goes to the website's /get page, which sends a phone to its store (App Store or Google Play)
// and anything else to the landing page; ?ref=share marks where the visit came from.
const BASE = (Constants.expoConfig?.extra?.shareUrl as string | undefined) ?? 'https://ailu-weld.vercel.app/get';

export function shareLink(locale: string | undefined) {
  return `${BASE}?ref=share${locale === 'kk' ? '&lang=kk' : ''}`;
}

type Stage = 'opened' | 'shared' | 'dismissed';

// Counts only: the server keeps a number per day, platform, language and app shared to, never who tapped.
// A failed count must never get in the way of sharing.
export function trackShare(stage: Stage, locale: string | undefined, channel?: string) {
  api.shareStat({ stage, platform: Platform.OS, locale: locale ?? 'ru', channel }).catch(() => {});
}

// Returns whether the message went out (as far as the system can tell: Android always says it did).
export async function shareApp(message: string, title: string, locale: string | undefined): Promise<boolean> {
  if (Platform.OS === 'web' && !globalThis.navigator?.share) {
    // Desktop browsers have no share sheet: copy the text instead.
    await globalThis.navigator?.clipboard?.writeText(message);
    trackShare('shared', locale, 'copy');
    return true;
  }
  try {
    // The link is part of the message: Android ignores `url`, and on iOS a separate url doubles it in some apps.
    const result = await Share.share({ message, title }, { dialogTitle: title, subject: title });
    if (result.action === Share.dismissedAction) {
      trackShare('dismissed', locale);
      return false;
    }
    trackShare('shared', locale, result.activityType ?? undefined);
    return true;
  } catch {
    // The browser's share was cancelled, or the sheet failed to open.
    trackShare('dismissed', locale);
    return false;
  }
}
