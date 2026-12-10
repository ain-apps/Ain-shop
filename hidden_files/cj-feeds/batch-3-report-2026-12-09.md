# CJ Batch 3 report — Dec 9, 2026 (~18:00 EST)

User's instruction: "If you could do it, do it. Don't have to leave it out. But if you can't, don't have to."
Steer added: give the giants a real attempt too — try streaming first, then paging (first 10,000);
skip only what truly can't be done; report wins and skips with counts.

## Tally

| | Count |
|---|---|
| Regional feeds built (merged + asset files) | 17 feeds, 10,903 raw rows, 10,258 unique CJ ids, 10,072 identities |
| Regional feeds loaded into D1 | **0 — NOT loaded, on purpose (rule 4: country routing)** |
| Giant / Batch 3–6 feeds pulled | **0 — pull needs the CJ token, which lives only in the browser task** |
| Feeds skipped with exact reasons | see below |
| D1 now | 77,498 rows, 60,944,384 bytes (~58.1 MB), 43 feeds, ~442 MB free of the 500 MB/DB limit |
| Tests | 509 harness 496/509 (same 13 known Section C failures); 8 new suites 254/254 |

## 1. Regional feeds — BUILT, not loaded (routing blocks the load)

All 17 non-US regional feeds were merged from the already-pulled files
(`~/workspace/browser_downloads/sess-3384155599/`, files -32 to -66) and built
into load-ready asset files in `ain-shop-shared/web/` (deploy source, files on
disk only — nothing deployed live).

Merge script: `files/ain-shop-v30-fixed-test/tests/merge-cj-batch3-regional.mjs`
(throws on any count / advertiser / currency mismatch; per-feed currency kept,
unlike Batch 2's USD-only rule). Merged files: `tests/cj-<slug>-merged.json`.

| Feed | Currency | Raw | Unique ids | Identities | Asset |
|---|---|---|---|---|---|
| Creality CA | CAD | 1,348 | 1,223 | 1,219 | feed-cj-creality-ca.json (0.77 MB) |
| Creality FR | EUR | 1,108 | 981 | 981 | feed-cj-creality-fr.json (0.64 MB) |
| Creality ES | EUR | 993 | 907 | 853 | feed-cj-creality-es.json (0.54 MB) |
| Creality DE | EUR | 808 | 752 | 741 | feed-cj-creality-de.json (0.47 MB) |
| Creality EU | EUR | 759 | 689 | 689 | feed-cj-creality-eu.json (0.42 MB) |
| Creality AU | AUD | 652 | 612 | 612 | feed-cj-creality-au.json (0.38 MB) |
| Creality UK | GBP | 573 | 554 | 554 | feed-cj-creality-uk.json (0.36 MB) |
| Creality JP | JPY | 518 | 508 | 442 | feed-cj-creality-jp.json (0.28 MB) |
| Creality MX | MXN | 368 | 368 | 368 | feed-cj-creality-mx.json (0.24 MB) |
| Torras UK | GBP | 577 | 545 | 542 | feed-cj-torras-uk.json (0.31 MB) |
| Torras CA | CAD | 577 | 549 | 546 | feed-cj-torras-ca.json (0.32 MB) |
| Torras SG | SGD | 577 | 553 | 549 | feed-cj-torras-sg.json (0.32 MB) |
| Torras DE | EUR | 442 | 442 | 441 | feed-cj-torras-de.json (0.25 MB) |
| Ugreen UK | GBP | 593 | 565 | 539 | feed-cj-ugreen-uk.json (0.36 MB) |
| Ugreen EU | EUR | 306 | 306 | 304 | feed-cj-ugreen-eu.json (0.19 MB) |
| Ugreen FR | EUR | 486 | 486 | 474 | feed-cj-ugreen-fr.json (0.31 MB) |
| Ugreen DE | EUR | 218 | 218 | 218 | feed-cj-ugreen-de.json (0.13 MB) |
| **Total** | | **10,903** | **10,258** | **10,072** | **6.29 MB** |

All 17: 0 rows without a price, 0 without an image. Every asset built with
"index holds no prices: true" (prices are re-checked live, as always).

**Why they were NOT loaded into D1 — rule 4 (country routing):**
The routing cannot keep them separate, so loading them would mix foreign-priced
products into US results. Verified in the live worker code
(`ain-shop-shared/web/_worker.js`, `feedreader.js`, `feedindex.js`):

- The `products` table schema is
  `id, title, brand, category, keywords, offers, networks, feed, first_seen, last_seen`
  — **no country column**.
- `feedMatchesForD1` queries by keywords only — **no country filter**.
- `feedMatchesFor` hardcodes currency **USD**.
- Call sites only gate feed items to shopper country === 'US'.

Measured contamination, not hypothetical: the D1 loader merges offers by CJ
product id across feeds (confirmed: D1 per-feed counts are lower than rows
written, e.g. GameFly Rentals 1,612 rows vs 2,937 written). Overlap of the
regional feeds' CJ ids with the US feed for the same advertiser:

- Torras UK / CA / SG: **94% of ids already in the US feed** — loading them
  would attach GBP/CAD/SGD offers to the same product rows US shoppers see.
- Creality CA/FR/UK/JP: 6–9% overlap; Ugreen FR 14%, Ugreen DE 27%.
- Ugreen UK / EU: **0% overlap** — those would add brand-new rows priced in
  GBP/EUR straight into US results.

Per the task's rule 4, the regional feeds were NOT loaded. Report instead.

**Secondary blocker (even after routing is fixed):** the one-time D1 loader
route (`/api/admin/load-feed`) was removed from the live worker after the
Batch 1+2 load. Loading needs it re-added with a NEW token, the new asset
paths added to its whitelist, and a live deploy. No live deploy is allowed
until the separate verification confirms search works after the $5 upgrade.

**What the routing fix needs (for the parent / next task):**
1. Add a `country` column to the `products` table (backfill 'US' for the 43
   live feeds).
2. Store the country at load time (from the feed, not the shopper).
3. Filter by country in `feedMatchesForD1` and pass the shopper's country
   through from the search call sites; keep the USD-only gate for US shoppers
   and show each region's feed only to shoppers in that country.
4. Re-run the 509 harness (must stay 496/509) and the 8 suites, then load,
   verify counts, and deploy.

## 2. Giants — real attempt, blocked at the pull

The giants were given a real attempt, but the attempt stops at the same wall
every CJ pull hits from here: **the CJ Personal Access Token lives only in the
browser task**. A generic subagent cannot launch browser tasks and the token
must never be put in a file. No giant feed could be streamed or paged from
this task — not because the feeds are unreachable, but because there is no
credential to call the CJ API with. The pull brief for the parent is at
`hidden_files/cj-feeds/batch-3-giants-pull-brief.md`.

Size verdicts (measured D1: 77,498 rows = 60,944,384 bytes, ~786 bytes/row;
limit 500 MB/DB; ~442 MB free). Raw counts are the CJ directory totals:

| Feed | Products | Est. D1 size | Verdict |
|---|---|---|---|
| DHGate UK | 934,011 | ~734 MB | **CANNOT FIT — exceeds the 500 MB D1 limit alone.** Skip. No D1 load path exists for it either: the loader reads feed JSON assets from the live site (25 MB/asset limit); a 934k-row asset would be ~150–250 MB. Needs a different storage design (sharded D1, or a search service) — not a pull problem. |
| PandaHall JP | 225,472 | ~177 MB | Fits alone (58 + 177 = 235 MB). Pullable by streaming; NOT pulled — no token here. Also JP-only (JPY) — country routing blocks loading it into the US index, same as the regional feeds. |
| Luxury Closet | 69,004 | ~54 MB | Fits alone. Its 13 mirrored feeds are ~63–73k each — loading all 14 would be ~900k rows / ~700 MB, over the limit; only one (or a deduped merge of the mirrors) fits. NOT pulled — no token here. |
| DHGate EN | 16,907 | ~13 MB | Fits. But streaming returned **empty** in the Batch 2 attempt, so only its first 10,000 are reachable by paging. NOT pulled — no token here. |
| DHGate DE / IT / FR / PL | 10,000 each | ~8 MB each | Fit (non-US currencies — routing blocks loading). NOT pulled — no token here. |
| Lighting New York | 300,278 | ~236 MB | Fits alone (58 + 236 = 294 MB), tight with everything else. NOT pulled — no token here. |
| GAMIVO | 47,552 | ~37 MB | Fits. NOT pulled — no token here. |
| Rainbow Shops | 57,095 | ~45 MB | Fits. NOT pulled — no token here. |
| Dream Pairs US | 44,359 | ~35 MB | Fits (US, USD — the cleanest giant). NOT pulled — no token here. |
| eCosmetics | 41,984 | ~33 MB | Fits. NOT pulled — no token here. |
| Herbspro | 32,800 | ~26 MB | Fits. NOT pulled — no token here. |
| Abracadabra NYC | 28,411 | ~22 MB | Fits. NOT pulled — no token here. |
| TikTok Shop US | 138,743 | ~109 MB | Fits alone (58 + 109 = 167 MB). HELD per the batches 3–6 plan (needs his say-so). NOT pulled. |
| TicketNetwork | 183,867 | ~145 MB | Fits alone. HELD per the plan. NOT pulled. |

**All remaining feeds together (~3.0M rows) would be ~2.4 GB — far over the
500 MB D1 limit.** Only a selection can ever fit in D1. DHGate UK alone
cannot. Write budget is NOT the blocker: Workers Paid gives 50M writes/mo
(~1.6M/day); even DHGate UK's 934k writes would be ~2% of a month. Size and
routing are the blockers.

Eligible US feeds still unpulled (Batch 3–6 plan, same token blocker):
Rainbow Shops 57,095 + GAMIVO 47,552 + Dream Pairs US 44,359 (Batch 3,
149,006); eCosmetics 41,984 + Herbspro 32,800 + Abracadabra NYC 28,411
(Batch 4, 103,195); Batch 5, 60,967 (5 feeds); Batch 6, ~11,000 (~25 small
feeds). Total ~324,000 US products waiting on the same pull.

## 3. D1 state (verified live via Cloudflare API)

- 77,498 rows, `size_after` 60,944,384 bytes (~58.1 MB), 43 feeds.
- Per-feed counts confirm **zero regional feeds in D1** (no feed-cj-creality-ca,
  no torras-uk, no ugreen-fr, etc.).
- Per-feed counts are lower than rows written for several feeds (e.g. Watch
  Gang 12,630 rows vs 14,232 written; Yuplay 11,340 vs 11,740) because the
  loader merges same-id rows across feeds — the mechanism that would mix
  regional offers into US rows.

## 4. Tests (test copy only, nothing live changed)

- 509 harness: **496/509** — fails are exactly the 13 known Section C failures
  (C18, C19, C20, C21, C27, C28, C61, C62, C63, C64, C71, C72, C78). Unchanged.
- 8 new suites: **254/254** — verdict 69/69, plural 27/27, country 25/25,
  budget 15/15, cache 8/8, partners 19/19, attributes 54/54, feed 37/37.
  One run of the feed suite failed a single flaky timing check ("shoes
  feed_ms < 1500", was 1,797ms, verdict 90ms); it passed 37/37 on two re-runs
  immediately after. The verdict itself is fast; the check measures file I/O
  under shared-CPU load.

## 5. What is ready to deploy (once search is confirmed working)

1. **17 regional asset files** in `ain-shop-shared/web/feed-cj-{creality-ca,fr,es,de,eu,au,uk,jp,mx,torras-uk,ca,sg,de,ugreen-uk,eu,fr,de}.json`
   (6.29 MB total) — load-ready, but ONLY after the country-routing fix above.
   Do not add them to `FEED_INDEX_PATHS` or load them into D1 before then.
2. **Routing fix spec** — section 1 above (country column + load-time country
   + query filter + shopper country passthrough + re-test).
3. **Giants / Batch 3–6 pull brief** — `hidden_files/cj-feeds/batch-3-giants-pull-brief.md`
   for the parent to run in a browser task (token lives there only).
4. **NOT ready / skipped:** DHGate UK (cannot fit D1 — needs a new storage
   design); all giant + Batch 3–6 pulls (no token in this task); any live
   deploy (waiting on the search verification after the $5 upgrade).

## Files touched

- `files/ain-shop-v30-fixed-test/tests/merge-cj-batch3-regional.mjs` (new)
- `files/ain-shop-v30-fixed-test/tests/cj-{creality-ca,fr,es,de,eu,au,uk,jp,mx,torras-uk,ca,sg,de,ugreen-uk,eu,fr,de}-merged.json` (new, 17 files)
- `files/ain-shop-shared/web/feed-cj-{...17 regional...}.json` (new assets, on disk only)
- `hidden_files/cj-feeds/batch-3-report-2026-12-09.md` (this file)
- `hidden_files/cj-feeds/batch-3-giants-pull-brief.md` (new — pull brief for the parent)
- `hidden_files/cj-feeds/tally.md` (updated — Batch 3 section added)

Nothing was pushed to GitHub, nothing deployed live, no Codemagic/TestFlight,
no Batch 4 started.
