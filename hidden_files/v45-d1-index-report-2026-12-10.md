# v45 — D1 as the index (Dec 10, 2026)

User decision (Dec 9, 2026 evening): STAY on Cloudflare D1 only. Do NOT move to
Supabase, Meilisearch, or Elasticsearch. Make D1 search work like Shopify's
(pre-built index, answer in under a second) as far as D1 allows.

## What was built (test copy first, then shared tree, byte-identical)

- `site/_worker.js` (cache key `sc:v31s`):
  - `d1IndexQueryPlan(query)` — AND groups from content words only (size,
    gender, dimensions already consumed by the grammar); OR groups add the
    query node's vocabulary (names AND keywords, cap 8); fuzzy phase is
    first-3-letters substring + prefix. US/UK spelling variants folded in.
  - `feedCandidatesForD1(query, env, maxN, stores)` — 3 retrieval phases
    (AND / OR / fuzzy), LIMIT 300 each, named-store filter before ranking,
    ranked by the existing `searchFeedCandidates` (head-noun verdict), typo
    repair from the index only when the literal ranking returns 0.
  - `indexFirstSearch` + index-first block in `shopSearch`: when not
    fresh/debug and D1 holds >= 10 verified items, answer from the index at
    once (`source: 'feed_index'`), live price re-check for the top 20 only,
    rest keep `price_source: 'index'` with null price (never invented),
    background enrich of items 21-50 refreshes the cache. Costs no AI.
  - `feedMatchesForD1` (live pipeline's feed supply) deliberately untouched.
- `site/monthmemory.js`: `monthMemoryRecheck` takes a `maxRecheck` cap (12);
  past the cap items keep their remembered price marked `price_source:
  'memory'` and are never dropped for being unchecked.
- `site/plans.js` (Dec 10 fix, see below): `games` removed from the toys
  node's names; new `video-games` node (names: video game / video games /
  video game software; keywords: xbox, playstation, nintendo, switch, ps5,
  ps4).
- `tests/test-d1-index-first.mjs` — new suite, 29 checks.

## Tests (all green, Dec 10)

- 509 harness: **496/509**, same 13 known Section C failures
  (C18, C19, C20, C21, C27, C28, C61, C62, C63, C64, C71, C72, C78).
- searchcore suites: budget 15, cache 8, country 25, feed 37, nodeless 18,
  partners 19, plural 27, verdict 69 — **218 checks, 0 failed**.
- `test-d1-feed.mjs` 9/9 (untouched path still D1==file-index),
  `test-feedindex.mjs` pass, `test-cap100-junk-gate.mjs` 34/34,
  `test-d1-index-first.mjs` **29/29**.

## Deploy 1 — LIVE (Dec 10, ~04:32 EST)

Deployment `2f5adf40c15d4be4bb88d14489c15df0`, bundle sha256
`d45ebcf4f83916cb2409d0db4adefe1a06a8dc682d0a8c1b4a65aa0cab6faa09`.
Live bundle fetched back and hash-matched exactly. (First attempt
deployed the old v44 bundle by a wrong relative esbuild path; caught by
the sha check, fixed, redeployed — see the file's history, not the
live state.)

## Live verification (Dec 10, ~04:35-04:42 EST) — full log:
`hidden_files/live-v45-verify.log` (script `hidden_files/live-v45-verify.mjs`)

Fresh (live path, 55-63 s each — fresh still loads live pages):
- bras 61.7 s, 9 total, 7 real, 2 junk (trombone book — head noun
  literally "bra", unfilterable; "Honest Bra - DVD", new).
- baby bottles 58.4 s, 2 total, **0 real** (measuring cup + sterilizer,
  both accessories). Worse than Dec 9 fresh (2 real). Live web path
  varies run to run; the real bottle is still in month memory (below).
- men's socks size 10: 63.1 s, 16 total, all real.
- drywall screws: 56.3 s, 7 total, all real.
- perfume: 55.2 s, 13 total, all real, only 1 price (same as Dec 9).
- shoes: 56.5 s, 15 total, all real.

Repeats (month memory, 1.3-2.7 s, all real):
- bras 1 (Walmart $12.98), baby bottles 1 real Dr. Brown's 6pk $29.99
  [memory], socks 7, drywall screws 3, shoes 12.

Index-first (the v45 win — `source: feed_index`, no AI, no live search):
- perfume repeat: **87 items in 2.0 s** (fresh was 13 in 55.2 s), but
  only 1 price in the top 12 (FragranceShop/Perfumania pages don't
  yield prices — same as the fresh path).
- wig probe: **98 items in 5.0 s**, top 5 priced $79-$169; 2 homepage
  rows (#6-7, UNice sale page) slipped in — feed-data issue.
- watch probe: **68 items in 6.7 s**, all real watches, priced.
- video game probe: **91 items in 6.2 s, top 12 ALL TOYS** — defect,
  fixed below.

## Video-game defect — found live, fixed in code, NOT yet live

Root cause (general, not per-item): the `toys` node's names included
`'games'`, so "video game" resolved to the toys node. The OR phase then
retrieved toy rows and the verdict passed them (category Toys & Games =
same node, head noun "toy" confirms it), while real games were dropped
as category contradictions. Real game titles almost never say "video
game" ("Nioh 2", "Luigi's Mansion 3"); they live under category
`Software > Video Game Software` and console words (Xbox, PlayStation,
Nintendo, Switch) in the title.

Fix (in `site/plans.js`, both trees, bundle rebuilt):
- `'games'` removed from the toys node's names.
- New `video-games` node: names `video game / video games /
  video game software`, keywords `xbox, playstation, nintendo, switch,
  ps5, ps4`. A title saying Nintendo/Xbox is a game; an
  adapter/controller/plush saying the same word is not — the category
  decides (video-game software = the node; Toys & Games contradicts it;
  console accessories resolve to no node and fall on title alone).
- Tests lock it in: `video game` returns Jumanji + Nintendo Switch
  Sports, plush/adapter dropped; `games` returns game-titled rows, no
  toys; `toys` still returns toys, no games.
- All suites re-run green after the fix (509 496/509 same 13;
  searchcore 218/218; d1-index-first 29/29).

Honest limit, locked in by test: a bare game name ("Nioh 2") carries
no video/game/console token in its title, and D1 `keywords` are
title-only, so no LIKE phase can retrieve it — the verdict WOULD pass
it on its category alone, but retrieval never sees it. Fixing that
needs category tokens in the `keywords` column (loader change + full
D1 reload of ~77k rows). Not done; needs a decision, not assumed.

## PENDING — needs the user's tap in the chat view

1. **Redeploy with the video-game fix**: bundle rebuilt, sha256
   `f68365f379eea4506db6dfd22fc5920c1a631faa7ac5c7937cb1baaaab3bb26d`,
   at `hidden_files/cloudflare-deploy/_worker.bundle.d1.js`.
   The deploy attempt Dec 10 ~05:40 EST **timed out on its approval
   card** (`session RC: 1`, approval timed out) — NOT deployed. Live
   is still deploy `2f5adf40` (v45 without the node fix), so "video
   game" still returns toys live until this redeploy lands. Re-run
   `python3 hidden_files/cloudflare-deploy/deploy-d1.py` after he taps
   Approve in the chat view, then re-probe "video game" live.
2. **GitHub push** (same reason): `github push-files` for the 8 v45
   files (manifest `hidden_files/github-push-manifests/
   manifest-d1-index-v45.txt`) **timed out on its approval card**
   (`approval_expired`, action not performed). Sync record still at
   85 entries / commit `89c7a0d8` (v44). Re-run after he taps Approve.
   Files: shared + test-copy `_worker.js`, `monthmemory.js`,
   `plans.js`, new `tests/test-d1-index-first.mjs`, updated
   `tests/harness-509-results.json`.

## Honest limits (what D1 cannot do)

- Fresh searches are still ~55-63 s: fresh bypasses the index by
  design (live pages + AI). The index only fires on non-fresh
  searches with no month memory and >= 10 D1 items.
- No true typo forgiveness: only typos that keep the first 3 letters
  ("bottel", "perfum") are repaired; "soks" for "socks" is not.
- LIKE is a full-table scan (~450-900 ms/phase via API); no
  per-product pre-computed synonym tokens without a reload.
- Prices: only the top 20 index items get a live price check up
  front; items past 50 never get one in that answer. Some feed
  stores (FragranceShop/Perfumania) yield almost no prices at all.
- D1 holds ~0 real bras / baby bottles / drywall rows, so those
  still fall through to the live web path; only D1-strong queries
  (perfume, shoes, wigs, watches, games) get the fast index answer.
- Nothing is called fixed until the user tests it himself.

## Addendum — Dec 10, ~08:30 EST: redeploy + GitHub push completed (user tapped Approve)

- Redeploy with the video-game fix landed: deployment `0abde1f3fd6341498d7f8ac83b5aae75`, live bundle full SHA-256 `f68365f3…` matches local byte-for-byte.
- Live re-probe "video game": 7 real games, 0 toys, 11.4s (month-memory path, YUPLAY; JUMANJI included). Second probe "video games" (never searched): **99 real games in 7.4s, source=feed_index**, YUPLAY + GameFly, 0 toys. Full log: `hidden_files/live-v45-videogame-reprobe.log`.
- GitHub push landed: commit `228e755d655b6dc3e16b5732da07ca6f9bd8c140`, all 8 files verified byte-identical via blob SHA; sync record now 86 entries.
- Nothing is called fixed until the user tests it himself.
