# Community features: proposal

Status: Lev chose option A on 2026-12-08; it is built in the same PR as this proposal (weekly challenge + couples pulse).

Source: store review feedback, backlog item "Community features: forums or user-generated content" (2026-12-08).

## Why not a forum

Ailu is a private space for two people. A public forum or feed changes what the app is, and brings costs that a small team pays every day:

- **App Store rule 1.2 (user-generated content).** Any app where users publish content to other users must have a way to filter objectionable content, a way to report it, a way to block abusive users, and published contact details. Google Play has the same rule. This is a review blocker, not a nice-to-have.
- **Moderation work.** Someone has to read reports every day, in Russian and Kazakh. An unmoderated feed in a couples app quickly fills with ex-partner drama, intimate photos and ads.
- **Privacy and KZ law.** Couples write about their relationships. Posts can reveal names, places, health and family details of a person who is not the author (the partner). Ailu promises a private space (privacy doc, data safety form). The open lawyer question about data stored outside Kazakhstan gets bigger, and Kazakhstan's law on online platforms adds duties for platforms with public content once they grow.
- **Store forms.** Data safety and age rating (16+) would need updating for public UGC.

So the options below give couples a feeling of "we are not alone, other couples do this too" without one couple ever seeing another couple's words or photos, or keep any shared text behind a review step.

## Option A: Community challenges and "couples pulse" (recommended)

**What couples see**

- A **weekly challenge** on Today (one line in the existing nav tiles or a small card under the task, following the compact UI rule): for example "Cook a dish from your childhood together", "Take a walk without phones", "Write each other a letter". Ailu writes them, in RU and KK, from a curated list.
- When both partners mark it done, they get nur and a challenge badge. A counter shows **how many couples finished it this week** ("2 413 пар уже сделали").
- **Couples pulse** on the question of the day: after both partners answer, a line shows an anonymous aggregate, e.g. "64% of couples answered the same as you two" (for questions with fixed choices) or "8 120 couples answered today".
- Optional monthly **seasonal event** (Наурыз, 14 February, 8 March, New Year) with a themed challenge set and a limited pet outfit.

**What is shared:** only counts. No text, photos or names leave the couple.

**Moderation:** none. All content is written by the Ailu team.

**Privacy:** counts only, shown only above a minimum (e.g. hide until 50 couples) so no single couple can be identified. No new personal data, no store form changes.

**Effort:** about 3 to 4 days.
- Backend: `Challenge` catalog (like `Recipes.cs`), `CoupleChallenge` done rows, weekly rotation, a cached count endpoint; aggregate for question choices.
- App: Today tile or line, challenge sheet, badge in achievements, push on Monday ("new challenge").
- Content: 30 to 40 challenges in RU and KK (Claude drafts, native review like the rest).

**Plans:** Free gets the weekly challenge; Plus/Premium could get an extra "bonus" challenge each week. Fits the central limits table.

**Why recommend:** it answers the reviewer's "community" point, adds a weekly reason to open the app (retention), reuses streak, nur, achievements and push, and carries no moderation or legal risk.

## Option B: Shareable cards (couples share outward)

**What couples see:** a "Share" button on a finished challenge, a memory, a recipe they cooked, a countdown or a streak milestone. It makes a branded image card (moon, pet, "47 days together", a line of text the couple picks) and opens the system share sheet: Instagram Stories, WhatsApp, Telegram.

**What is shared:** only what the couple chooses, on their own social accounts. Nothing is published inside Ailu. Photos are included only if the user picks one, and the card warns that the partner's face may be in it.

**Moderation:** none inside Ailu (the content lives on other platforms, under their rules).

**Privacy:** no server storage; the card is drawn on the phone. Both partners' names are off by default.

**Effort:** about 2 to 3 days. Builds on the existing Share Ailu flow (#77) and the `/get` store link, which goes on the card for growth.

**Why:** cheapest, and it is also marketing. It is "community" in the sense of being seen, not in the sense of talking to other couples, so it may not fully satisfy the reviewer by itself. Works well alongside A (share a finished challenge).

## Option C: Ideas from couples (moderated, anonymous)

**What couples see:** in recipes or AI date ideas, a section "Ideas from other couples". A couple can submit a short text idea (date idea, gift idea, tradition), 280 characters, no photos, no links. Other couples can save it or mark it "we tried it".

**What is shared:** text only, shown without names, avatars or city. The author can delete it any time.

**Moderation:** pre-moderation. Every submission waits in an admin queue (`/v1/admin/ideas`, same admin key as gifts) until approved. Plus: automatic filter for links, phone numbers, @handles and a RU/KK stop-word list; a Report button on every idea; hide all ideas from a reported author (this counts as block for rule 1.2); contact email in the app. Expect 10 to 20 minutes a day once there are a few thousand couples.

**Privacy:** new personal data (user text). Needs privacy policy and data safety updates, a line in the terms on what may be posted, and the minor (16-17) question gets more weight. Lawyer check advised before launch.

**Effort:** about 6 to 8 days (submit, filter, queue, admin page, report, feed, store forms), plus ongoing moderation time.

**Why later:** it is the only option that is real user-generated content. It becomes worth it once A and B show couples want to exchange ideas, and there is someone to moderate in both languages.

## Comparison

| | A. Challenges + pulse | B. Shareable cards | C. Ideas from couples |
|---|---|---|---|
| Feels like community | Yes (shared goal, live counts) | Partly (outward) | Yes (real exchange) |
| Effort | 3-4 days | 2-3 days | 6-8 days + daily moderation |
| Moderation | None | None | Pre-moderation, report, block |
| Store / legal changes | None | None | Privacy, data safety, terms, lawyer |
| Retention / growth | Weekly return, streak | New installs | Content depth |

## Recommendation

Build **A** now, add **B** next as a small follow-up (share a finished challenge or milestone), and keep **C** on the backlog until there are enough users and a person to moderate. Do not build a forum.
