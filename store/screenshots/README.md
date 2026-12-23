# Store screenshots

Eight framed screenshots per language, in store order: Today, question of the day, pet, memories, calendar,
shopping list, goal, chess.

| Folder | Store slot | Size |
| --- | --- | --- |
| `ru/ios/`, `kk/ios/` | App Store iPhone 6.9" (required; smaller iPhones are scaled from it) | 1320 × 2868 |
| `ru/ios-6.1/`, `kk/ios-6.1/` | App Store 6.1" slot, only if App Store Connect asks for it | 1179 × 2556 |
| `ru/android/`, `kk/android/` | Google Play phone (Play allows at most 2:1) | 1080 × 1920 |

`source/<lang>/` holds the raw captures (taken 23.12.2026 from `main` through PR #82): the web build
(`npx expo start --web`) at 430 × 932 pt and 3× scale, Almaty time zone, against a local API in Development.
The demo couple is Айгерим и Нурлан on Premium with a 47-day streak, the foal, memories, goals, calendar plans,
lists and a chess game in progress. The photos are drawn gradients, not real people. Russian shots use a couple
with Russian texts, Kazakh shots a couple with Kazakh texts, so the user content matches the interface.

The seed and capture scripts are in the project folder `tools/screenshots/`:

```sh
python3 seed_store.py && python3 seed_store_kk.py   # fresh local DB, API on :5210 logging to /tmp/api.log
psql -d ailu -f store-answers.sql                   # rewrites the two answers to fit each couple's question of the day
node shots-store.js ru /tmp/shots/ru-3x 3
node shots-store.js kk /tmp/shots/kk-3x 3
```

The question of the day depends on the date, so check that the answers still fit it before reusing the SQL.
The floating pet is hidden on the calendar, goal and chess shots, where it covers the bottom rows.

To rebuild the framed images after changing a capture or a caption (convert the PNG captures to JPEG in `source/<lang>/` first):

```sh
cd store/screenshots
npm i --no-save playwright   # or use a global install
CHROMIUM=/path/to/chromium node frame.mjs
```

Captions live in `frame.mjs`. The Kazakh captions and demo texts were written by Claude and need a native speaker's read.
