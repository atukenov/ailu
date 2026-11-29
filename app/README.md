# Ailu app

React Native app built with Expo (SDK 58) and Expo Router. Server state lives in TanStack Query;
nothing the server decides (нұр, phase, streak, the partner's answer) is computed on the device.

```sh
npm install
EXPO_PUBLIC_API_URL=http://<your-machine-ip>:5210 npx expo start   # a phone can't reach "localhost"
npm run typecheck && npm run lint
```

The API must be running (see `../backend`). In Development it writes SMS codes to its log.
`npx expo start --web` also works for quick checks; the API allows `http://localhost:8081` and
`http://localhost:8082` for that.

## Push notifications

Once a couple exists, the Today screen asks for notification permission and registers the device's Firebase
Cloud Messaging token with the API (`@react-native-firebase/messaging`; the same kind of token on iOS and
Android). `app.config.js` adds Firebase to the build only when its two config files are present, so builds
without them work and simply skip push; a `production` EAS build without them fails. Needs a development
build on a real device (Expo Go has no Firebase). Sign-out unregisters the device.

One-time setup:

1. Firebase console → create a project → add an iOS app (bundle id `kz.ailu.app`) and an Android app
   (package `kz.ailu.app`). Download `GoogleService-Info.plist` and `google-services.json`.
2. Apple Developer → Keys → create a key with Apple Push Notifications service (APNs) → download the `.p8`.
   Firebase → Project settings → Cloud Messaging → Apple app configuration → upload it with its Key ID and
   your Team ID.
3. EAS: upload both files as secret file variables `GOOGLE_SERVICES_JSON` and `GOOGLE_SERVICE_INFO_PLIST` in all three
   environments (exact commands in `../DEPLOY.md`, section 7.2). For local builds just put both files in this folder;
   they are git-ignored.
4. Server: Firebase → Project settings → Service accounts → Generate new private key; put the whole JSON in the
   API's `Push__Firebase__ServiceAccountJson` variable.

## Memories

Memories (`src/app/memories/`) hold a title, a day, a place, text and up to 10 photos. Photos are picked from
the library, shrunk on the phone to 2 560 px JPEG 82 (`src/photos.ts`), then uploaded one by one; the memory
is created first, so a failed upload can be retried from its page. A finished task offers "Сохранить в
воспоминания", which ties the memory to that task. Photo URLs come signed from the API and load without the token.

## Goals

Shared goals (`src/app/goals/`) have a title, a category, an optional month to aim for, a weekly reminder and
up to 20 steps. One partner proposes a goal and the other joins; then either marks a step done and the other
confirms, which earns the couple +100 нұр. Progress is the share of closed steps, counted by the server.
Removing a shared goal needs both. A finished goal stays as it is: it can't be removed, and its steps can't be added to or reordered. Free couples keep 3 goals and
Plus 10, finished ones included; at the limit the list shows a soft card for the next plan instead of the "+"
button. Premium has no limit.

## Achievements

Achievements (`src/app/achievements/`) are a collection of real-life moments: Первые, События, Путешествия. One
partner taps "Мы это сделали" with the date, the other confirms, and both see the "Новое достижение" screen once
(remembered per phone in `src/celebrations.ts`). Free couples collect the first three; the rest show blurred, and a tap opens the Plus
paywall. An earned achievement can get a memory, which opens the new-memory screen with its title and date.

## AI selections

`src/app/ai-picks.tsx` is Premium's "Подборки для вас": pick a date, an evening at home, a film or music, maybe a budget
and a short wish, and get five ideas both partners see; the heart saves an idea for both (the "Сохранённое" tab). Today
shows the four kinds as a row; on other plans it opens the Premium paywall (`reason=ai`). Premium's extra tasks are
personal ones written by AI and carry the "Персональное" label.

## Gifts and codes

The profile's plan card has "Ввести код" (`src/app/redeem.tsx`, also linked from the paywall) for a gift or promo
code, and "Подарить Ailu" (`src/app/gifts.tsx`) once the server sells gifts or the person has bought one. The gift is
paid on the provider's page in the browser; back in the app, the order shows its code and a share button.

## Store builds

Builds go through EAS (`eas.json`): `development` is a dev client for a phone on your network, `preview` an internal APK or
ad-hoc build, `production` the store build with remote build numbers (`autoIncrement`). Each profile sets
`EXPO_PUBLIC_API_URL` (production and preview use the Railway API) and its own EAS environment. First-time EAS setup
(project, Apple identifiers for the app and the widget, signing keys, first builds) is `../DEPLOY.md`, section 7. App name and the photo permission text are
localized for iOS in `locales/`. Camera, microphone and video permissions are blocked on Android because the app never asks
for them. Store texts, rating answers, screenshots and the publishing checklist are in `../store/`.

## Layout

| Path | What |
| --- | --- |
| `src/app/` | Screens. `_layout.tsx` decides which are reachable: signed out → `sign-in`; no name yet → `name`; no couple → `pair`; in a couple → `index` (Today), `profile`, `memories/`, `goals/` and `achievements/`. |
| `src/api/` | Typed client for the API, token storage (Keychain/Keystore), one shared refresh on 401. |
| `src/photos.ts` | Picking photos and shrinking them before upload. |
| `src/legal.ts` | Links to the privacy policy and terms (the website in `web/`, on Vercel; base URL in `app.json` → `extra.legalUrl`), in the user's language. |
| `src/notifications.ts` | Permission, push token registration and sign-out unregistration. |
| `src/i18n/` | Strings. Russian and Kazakh are complete; English falls back to Russian per string. Tasks, questions and pushes come from the server in the user's language. |
| `src/components/` | `ui.tsx` (screen, card, button, field, chip, progress bar), the goal month picker and the phase moon. |
| `src/constants/theme.ts` | Colors and spacing, taken from the mockups. |

The partner's activity shows up by polling `/v1/couple/today` every 30 s until the realtime hub exists.
