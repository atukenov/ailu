# Store publishing

| File | What |
| --- | --- |
| `RELEASES.md` | Release every two weeks: build + submit steps, version numbers, phased rollout, review replies, hotfixes. |
| `whats-new.md` | «Что нового» texts (RU/KK) for each release, checked by `check-listing.mjs`. |
| `CHECKLIST.md` | What is left before submitting, and what needs Lev's accounts. Start here. |
| `listing-ru.md`, `listing-kk.md`, `listing-en.md` | Store texts for App Store and Google Play (keyword notes at the end of `listing-ru.md`; English U.K. is an optional extra App Store keyword field for Kazakhstan). `node store/check-listing.mjs` checks the length limits. |
| `age-rating.md` | Answers for the App Store age rating, Google's IARC questionnaire and target audience. |
| `data-safety.md` | Answers for App Store «App Privacy» and Google Play «Data safety». |
| `screenshots/` | Framed screenshots (Russian and Kazakh) and the script that makes them. |

The privacy policy, terms, subscription terms, account deletion and support pages are the website in `web/` (Russian and Kazakh), deployed on Vercel. Edit `web/content/`, fill `web/config.json`, run `python3 web/build.py`.
The app links to them from the sign-in screen and the profile (`app/src/legal.ts`). Build settings are in `app/eas.json`.
