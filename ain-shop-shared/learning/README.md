# AIN learning — portable module (from AIN Shop test 137, Dec 27 2026)

Copy this folder into another AIN app. It describes, in one file, how AIN Shop learns a person's
words without audio and without sharing anything personal.

| File | What it is | Load at runtime? |
|---|---|---|
| `ain-learning.json` | formats, rules and numbers (generated from the AIN Shop code, so they can't drift) | yes, as config/spec |
| `synthetic-pairs.json` | ~3,500 made-up heard→meant text pairs (accent patterns + word order) | **NO, test data only** |
| `README.md` | this page | — |

Regenerate: `node ain-shop-shared/tools/make-learning-export.mjs` (`--check` fails if stale).

## The four parts

1. **Personal fixes** (`personal_fixes`): his own list `{heard, meant, at, how}`, max 40, on the phone only,
   only with his yes to memory. Applied first, longest phrase first, whole words. Personal always wins.
2. **Silent learning** (`silent_learning`): an UNKNOWN heard word that sounds like what the assistant searched
   becomes a candidate; after 3 sightings in separate turns (same pair within 20 s counts once) it joins
   the personal list as `how: "silent"`. Never a real word, never a tie, never a name.
3. **Sound rule** (`sound_rule`): one general sound-alike rule for unknown words. Families
   (`near_families`) include the accent families v/w, r/l and "th" (written `0`) said d/t/s/z/f.
   Measured on the 2,850 sound pairs: 26.7% → 50.9% put right, wrong 1.5% → 0.8%, no new real-word errors.
   Word order ("shirt white") is judged by the request reader: 99.1% read the same.
4. **Shared fixes** (`shared_fixes`): OFF until the person says yes (separate from memory). Phones send
   `{heard, meant, ok, lang}` (max 20/day). A pair reaches the owner only after 5 different phones and a
   70% "search worked" rate; it reaches other phones only after the owner says Yes. Served as
   `{v:1, fixes:[{id, heard, meant, clear}]}`. Server must use its own database, never the live one.

## Rules other apps must keep

- General rules only: never a per-brand/per-item table. Alias/pair data is for tests.
- Synthetic pairs (`synthetic: true, never_apply: true`) never enter a personal list, a shared fix or a search.
- A real word the app knows is never overridden (shared fixes only with the owner's `clear: true`).
- Text only: no audio, names, emails, addresses, orders or raw device ids.

## Reference code (AIN Shop)
Web: `hearlearn.js`, `profilememory.js`, `hearing.js`, `hearingfixes.js` (server). Android:
`rules/HearLearn.kt`, `rules/Hearing.kt`, `rules/ProfileMemory.kt`. Parity fixtures: `parity/learn.json`, `parity/hearing.json`.
