# AIN Shop v47 — split D1 wired + fresh searches from the index (Dec 10, 2026)

Approved work. User confirmed Dec 10: connect and wire the search to
EVERYTHING uploaded — all six D1 databases. Built and tested in the
shared tree; NOT deployed, NOT pushed. Parent does integration/deploy.

## What changed

### `_worker.js` (test copy + shared tree, byte-identical)
- `D1_INDEX_DB_BINDINGS` — the six bindings in order, main first:
  `BAIN_DB`, `BAIN_DB_SHOES`, `BAIN_DB_BEAUTY`, `BAIN_DB_GAMES`,
  `BAIN_DB_HOME`, `BAIN_DB_LUXURY`. Exported helpers
  `d1IndexDatabases(env)` (present bindings) and
  `d1IndexMissingDatabases(env)` (missing names).
- `feedCandidatesForD1` now queries all six databases:
  - Same 3 phases per DB, LIMIT 300 each (same shape as v45, per DB).
  - Phases run across all DBs in parallel (`Promise.all`) — six
    full-table LIKE scans in parallel, not end to end, so an
    index-first answer stays in the v45 time range (~2–7 s live).
  - Phase 2/3 are gated on the MERGED count (`seen.size < n`): a
    strong main-DB hit skips widening everywhere; a thin merged set
    widens in every DB. This is the cost control.
  - Merge + dedupe by id, plus an identity key
    (`normName(title) + ' || ' + normName(brand)`) as a second key:
    every loader builds id from the same identity, so id dedupe
    should already agree across DBs — the identity key guards loader
    drift. Main-first order means main's row wins a tie.
  - Rank once, by the existing `searchFeedCandidates` head-noun
    verdict, over the merged set. Typo repair unchanged (from the
    merged keywords).
  - Missing binding: skipped, `console.warn` in the worker log.
    A DB whose queries throw: recorded, warned, skipped — never
    fails the search. All DBs failing: returns `null` (live
    fallthrough), same as the old no-DB case.
  - The returned list carries `.dbsQueried` / `.dbsMissing` /
    `.dbsFailed`. The SELECT list is unchanged (`id, title, brand,
    category, offers, networks`) — the split tables' `price` /
    `currency` columns are never read, and `toProduct` still sets
    `price: null`. Prices are never invented.
  - Main `BAIN_DB` stays the only store for kv/memory/stores tables
    and the OpenAI key — only product search queries the split DBs.
- `indexFirstSearch` passes the DB status through the slice, so the
  answer can report it.
- Option F — fresh searches answer from the index too:
  `indexFirstApplies(fresh, debug)` returns `!debug` (fresh is in
  the signature so the decision is explicit: the gate deliberately
  does not depend on it). The shopSearch index-first block now runs
  for fresh as well as non-fresh.
  - Budget/caps decision: an index answer costs no AI, so — fresh
    or not — it touches no search caps and no budget reserve (no
    `bump`, no `spend`, no `settleOnce`), exactly like the v45
    non-fresh index answer. The index block sits before the
    bump/spend calls, unchanged in position.
  - What fresh still never does: read or write the 5-minute cache,
    or write month memory — a fresh check can neither be served
    stale nor leave a stale answer behind. So for a fresh index
    answer the cache put, the month-memory remember, and the
    background enrich (items 21–50, which only warms the cache)
    are all skipped.
  - Why a fresh index answer is not a stale answer: its top 20
    prices are re-checked live up front, exactly like the non-fresh
    index answer, and the spoken top 3 are always among them.
  - A thin index (< 10 verified) falls through to the existing live
    path unchanged, including bump/spend/settleOnce.
  - Debug never uses the index (raw live data), as before.
  - The index-first answer now carries `fresh: fresh` (was hardcoded
    `false`), `index_dbs` (bindings that answered) and
    `index_dbs_missing` (missing bindings + failed DBs). An answer
    with `index_dbs_missing: []` proves all six answered.
- Cache key bumped `sc:v31t` → `sc:v31u` (split-D1 wiring + option F),
  so no answer saved under the old main-only-index or live-only-fresh
  rules is ever served again.

### `wrangler.toml` (deploy-own-account)
- Five new `[[d1_databases]]` sections: BAIN_DB_SHOES
  (85a7cec2-2142-4ac3-a0ea-028736dd85bb), BAIN_DB_BEAUTY
  (450756e5-6b54-4a31-94bc-1d969749b6b7), BAIN_DB_GAMES
  (9dbcc30b-560b-44c0-9ad7-6f4e291dcdbd), BAIN_DB_HOME
  (6c5f0e13-5325-49b6-b832-be2d7202ba3c), BAIN_DB_LUXURY
  (f15cf8a9-8376-4b70-9d52-34a9c44297cd).

### `hidden_files/cloudflare-deploy/deploy-d1.py`
- Finding: it does NOT read `wrangler.toml` — it hardcodes the
  bindings in the PUT metadata. The same six bindings are now in
  both places (header comment says so, so the next edit updates
  both). Added the five D1 bindings to the metadata, plus three
  deploy-time markers (`hasSplitDbs`, `hasIndexFirstApplies`,
  `hasCacheV31u`) so the deploy output itself confirms the new code
  landed. Syntax-checked (`py_compile` OK). NOT run — no deploy.
- `put-script.py` was NOT updated: it is stale (expired Dec 8
  completion JWT, re-downloads the live bundle and re-PUTs it — not
  a deploy route for new code).

### Bundle
- Rebuilt from the shared tree with esbuild (`--bundle
  --format=esm --keep-names --sourcemap`, absolute paths):
  `hidden_files/cloudflare-deploy/_worker.bundle.d1.js`,
  347,674 bytes, sha256
  `d03e60ddcf5ba1ffb4da24824990ff1ec12cf3dafddc60ad9ffb8a42b4ea33a2`.
  Old v46 bundle backed up as `_worker.bundle.d1.pre-v47.js`
  (sha256 `7734251f…`, 345,160 bytes).
- Bundle contains all v47 markers (all five split bindings,
  `indexFirstApplies`, `sc:v31u`, `dbsQueried`,
  `index_dbs_missing`) and all v45/v46 markers (`filterWithCore`,
  `titleHeadNoun`, `head-confirmed`, `feedMatchesForD1`,
  `feedCandidatesForD1`); `sc:v31t` occurs 0 times; `node --check`
  passes.

## Tests (test copy, all green Dec 10)

- `tests/test-d1-index-first.mjs`: **42/42** (was 29, +13 new).
  New coverage, all in the one suite:
  - Per-DB proof: one probe per database, each returning a title
    that exists ONLY in that DB's fixture — main `perfume` →
    "Floral Perfume - 1.0 oz"; shoes `leather loafers` → "Men's
    Leather Loafers"; beauty `face serum` → "Hydrating Vitamin C
    Face Serum"; games `nintendo switch` → "Mario Kart 8 Deluxe
    Nintendo Switch"; home `chandelier` → "Crystal Chandelier";
    luxury `leather handbag` → "Designer Leather Handbag". Each
    check also asserts the binding is in `dbsQueried`.
  - One-unwired loop: for each of the six bindings, the env without
    it loses exactly that DB's item, names the binding in
    `dbsMissing`, and the other five DBs still answer. The suite
    fails if any single DB stops being queried.
  - Throwing DB: games throwing → its item gone, named in
    `dbsFailed`, main still answers. All six throwing → `null`
    (live fallthrough, not an empty answer).
  - Cross-DB dedupe: same id in main + shoes shows once; same
    title+brand under a different id shows once.
  - Prices: every product from every probe has `price === null`,
    even though the fixtures carry feed price/currency.
  - Main-only env: still answers exactly like v45/v46, missing
    five named in `dbsMissing`.
  - Option F gate: `indexFirstApplies(true, false)` and
    `(false, false)` are true; debug is false either way.
  - One test-expectation correction while writing: main's
    "Nintendo Switch Sports" does NOT pass the verdict for
    "nintendo switch" (head noun "sports", not "switch") — the
    throwing-DB check proves "main still answers" with the perfume
    probe instead. The code was right; the expectation was wrong.
- All other suites green: budget 15, cache 8, country 25, feed 37,
  nodeless 18, partners 19, plural 27, verdict 84, d1-feed 9,
  cap100-junk-gate 34, feedindex pass — **318 checks, 0 failed**.
- 509 harness: **496/509, same 13 known Section C failures**
  (C18, C19, C20, C21, C27, C28, C61, C62, C63, C64, C71, C72, C78).
  `tests/harness-509-results.json` rewritten by the run with those
  numbers (same as v45/v46).

## Live verification plan (for the parent, post-deploy)

The code makes per-DB verification possible through the normal search
path — no special flags. Every index-first answer carries
`index_dbs` / `index_dbs_missing`: a live probe should assert
`index_dbs` lists all six and `index_dbs_missing` is `[]`.
Suggested probes (fresh, so they exercise option F — expect
`source: feed_index` in seconds, not 45–60 s of live loading):
- main: `perfume` (FragranceShop/Perfumania rows).
- shoes: a Rainbow-only query (Rainbow Shops lives only in the shoes
  DB) — e.g. a Rainbow product title; `sneakers`/`shoes` also match
  main, so the DB proof there is the `index_dbs` field, not the items.
- beauty: `face serum` / a Herbspro or eCosmetics item.
- games: `video games` (GAMIVO/GameFly; expect 0 toys).
- home: `chandelier` / `floor lamp` (Lighting New York).
- luxury: `leather handbag` (Luxury Closet).
Also probe a fresh search that used to be slow and thin, e.g. fresh
`bras` or fresh `baby bottles`, to confirm option F answers from the
index when it holds ≥ 10, and a thin one (e.g. `drywall screws`, 0 D1
rows) to confirm it still falls through to the live path.

## Honest limits / untested / deliberately left out

- Fresh end-to-end is NOT unit-tested at the `shopSearch` level:
  the suite covers the retrieval layer (`feedCandidatesForD1`,
  multi-DB) and the gate (`indexFirstApplies`); `shopSearch` itself
  has no test harness (same as v45/v46). The fresh behaviour is
  verified live by the parent's probes above.
- D1 rows-read arithmetic: every index search runs phase 1 on all
  six DBs — six full-table LIKE scans, ~656k rows scanned per phase
  set (home alone is 300,481). Phases 2/3 only run when the merged
  set is thin. Workers Paid D1 includes 25M rows read/day, so a
  busy day of index searches is the thing to watch in the dashboard,
  not the worker's time limit. If reads become the binding
  constraint, the lever is the per-DB LIMIT (300) or gating phase 1
  per DB — not yet needed, and not changed here.
- `feedMatchesForD1` (the live pipeline's feed supply) is still
  main-DB only, as v45 deliberately left it. The brief named only
  `feedCandidatesForD1` / `indexFirstSearch`. Widening the live
  feed supply to six DBs changes the affiliate mix and needs its
  own decision.
- GB is still live-only (index-first is US-only by design; no GB
  index exists). DHGate UK and PandaHall stay OUT per the user's
  decision — not wired, not loaded.
- A missing binding is visible in the worker log (`console.warn`)
  on every search and in `index_dbs_missing` on every index-first
  answer — but NOT in a live-path (fallthrough) answer, because
  there is no index answer to attach it to. The log is the record
  there.
- No deploy, no GitHub push, no App Store, no sign-ups, no spending.
  Files for the parent to push/deploy: shared + test-copy
  `_worker.js`, `tests/test-d1-index-first.mjs`,
  `tests/harness-509-results.json`, `wrangler.toml`,
  `hidden_files/cloudflare-deploy/deploy-d1.py`, this report.
  Deploy command (parent, after approval): `python3
  hidden_files/cloudflare-deploy/deploy-d1.py`.
