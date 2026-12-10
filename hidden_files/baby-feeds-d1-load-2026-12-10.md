# Baby feeds — D1 load report (Dec 10, 2026)

Task: load baby feeds into the MAIN ainshopdb so baby bottles are in the search
index. Approved work (user said yes Dec 10). No worker deploy, no code touched,
no App Store, no sign-ups, no spending, no passwords.

## What happened

- **Bc Babycare (CJ Batch 2): ALREADY LOADED — nothing to do.** The 504-row
  merged file (`tests/cj-bc-babycare-merged.json`) was already consolidated
  into the 82-entry asset file (`files/ain-shop-shared/web/feed-cj-bc-babycare.json`:
  rows 504, added 82, merged 422) and those 82 identities are all in D1
  (verified: asset 82 ids = D1 82 ids, 0 missing, 0 extra).
  Its 5 bottle identities in D1: "Bottles to First Sips", "Bottles to First
  Sips Bundle", "Clarvion Baby Bottle Washer", "Clarvion Baby Bottle Washer
  Detergent Tablets", "Pudizzy Vacuum Bottle".
- **Batch 3 baby stores: LOADED — 4,310 new rows.** Source:
  `files/ain-shop-v30-fixed-test/tests/feed-batches/batch-3-feeds.json`
  (public web scan batch 3, Shopify-public pulls, all USD, Dec 9, 2026).
  4,594 source rows -> 4,310 unique identities (identity = normKey(title)
  [+ ' || ' + normKey(brand)], same rule as the Batch 1+2 loader), 4,516
  offers. 0 collisions with existing D1 rows (all brand-new).
  All 23 listed stores were in the file, plus takingcarababies.com (29 rows),
  which was loaded too as part of the same file.
- **D1 total: 77,498 -> 81,808 rows** (+4,310 exactly). Size ~61.8 MB ->
  ~64.3 MB. Well inside the 500 MB/DB limit and the 50M writes/mo budget.

## How it was loaded (no worker deploy)

The `/api/admin/load-feed` loader route was REMOVED from the live worker
after the Batch 1+2 load (see `hidden_files/cj-feeds/batch-3-report-2026-12-09.md`),
so re-adding it would have needed a live deploy, which this task forbids.
Instead the load used the D1 REST import API (init -> upload to presigned URL
-> ingest -> poll), the same method as `hidden_files/split-d1/import-split-d1.py`,
with the Batch 1+2 loader's exact row semantics replicated in SQL
(`loadFeedToD1` in `hidden_files/cloudflare-deploy/_worker.bundle.loader.js`):
same identity key, keywords = ' ' + loadNorm(title) + ' ', offers
[{store, network, url, image}] merged by URL, title<=200 / brand<=80 /
category<=120, category from the feed where present ('' otherwise, never
invented), ON CONFLICT(id) DO UPDATE offers/last_seen/networks/feed.
Main ainshopdb has NO price/currency columns (unlike the split DBs), so no
price was stored; the worker re-checks prices live before display.

Two import quirks, both handled:
1. First attempt failed with `statement too long: SQLITE_TOOBIG` — the D1
   import rejects ~460 KB INSERT statements. Rebuilt with <=100 rows per
   statement (~46-59 KB) and <=1,000 rows per file (5 files).
2. The presigned-URL upload intermittently reports "Remote end closed
   connection without response", but the rows still land server-side: the
   next `init` returns status `complete` for that file's etag, and the D1
   row count confirms it (+1,000 per file). Progress was reconciled against
   the live row count after each chunk, not against the error message.

Scripts: `hidden_files/cj-feeds/build-baby-feeds-sql.py`,
`hidden_files/cj-feeds/import-baby-feeds-d1.py`,
`hidden_files/cj-feeds/verify-baby-feeds-d1.py`;
SQL: `hidden_files/cj-feeds/baby-feeds-sql/part-001..005.sql`;
progress: `hidden_files/cj-feeds/baby-feeds-load-progress.json`
(all 5 chunks done), build summary:
`hidden_files/cj-feeds/baby-feeds-sql/build-summary.json`.

## Per-feed counts (expected identities; see verification note below)

| Feed | Rows |
|---|---|
| /feed-shopify-babybliss-us.com.json | 19 |
| /feed-shopify-babybrezza.com.json | 60 |
| /feed-shopify-babytula.com.json | 110 |
| /feed-shopify-bumsandroses.com.json | 250 |
| /feed-shopify-burtsbeesbaby.com.json | 250 |
| /feed-shopify-cadenlane.com.json | 244 |
| /feed-shopify-copperpearl.com.json | 250 |
| /feed-shopify-creations.mattel.com.json | 250 |
| /feed-shopify-frida.com.json | 184 |
| /feed-shopify-gerberchildrenswear.com.json | 250 |
| /feed-shopify-halosleep.com.json | 201 |
| /feed-shopify-hibobbie.com.json | 42 |
| /feed-shopify-kytebaby.com.json | 250 |
| /feed-shopify-littleme.com.json | 249 |
| /feed-shopify-littlesleepies.com.json | 250 |
| /feed-shopify-littleunicorn.com.json | 250 |
| /feed-shopify-magneticme.com.json | 119 |
| /feed-shopify-mamasandpapas.com.json | 247 |
| /feed-shopify-maxicosi.com.json | 125 |
| /feed-shopify-momcozy.com.json | 244 |
| /feed-shopify-moonkieshop.com.json | 112 |
| /feed-shopify-newtonbaby.com.json | 75 |
| /feed-shopify-poshpeanut.com.json | 250 |
| /feed-shopify-takingcarababies.com.json | 29 |
| /feed-cj-bc-babycare.json (already in D1) | 82 |
| **New total** | **4,310** |

## Bottle counts

Before this load, D1 held 146 rows mentioning "bottle" (mostly wine coolers,
Yeti Rambler bottles, diecast bottle trucks — not baby bottles) and only 5
rows matching '%baby bottle%' / '%bottles%' (all Bc Babycare).

New feeds add 71 identities mentioning "bottle" (72 source rows -> 71
identities). By head noun (keyword heuristic on titles):
- **~7 real bottles**: MAM Baby Feed & Soothe Anti Colic Bottles & Soothers
  Set, Tommee Tippee Natural Start Anti-Colic Baby Bottle (x2, manual +
  electric pump bundles), SipEase 3-in-1 Anti-Colic Feeding Bottle, Momcozy
  Breast Milk Storage Bottles (Narrow-Neck), 2-in-1 Manual Breast Pump
  Silicone Bottle, Hot-to-Go Bottle.
- **64 accessories**: washers, warmers, sterilizers/dryers, detergent
  tablets, grates, racks, filters, coolers, peri bottles, bottle bags.
  (Two borderline cases: "Glass Breastmilk Cooler Replacement Bottles" and
  "Breastmilk Cooler Replacement Bottles Plastic 4-pk" are replacement
  bottles but were classed as accessories because of "cooler".)
- Expected D1 total after load: 146 + 71 = **217 rows mentioning "bottle"**,
  of which ~12 are real baby bottles (5 Bc Babycare + ~7 new).

Honest caveat: these feeds are mostly clothes, sleep, and care products —
real feeding bottles are only a handful. The index now has real bottles to
answer from, but the fresh-path filter fix (separate approved job) is what
stops accessories passing as bottles.

## Verification status — PARTIAL, needs one approval

- CONFIRMED in D1: total 81,808 rows (+4,310 exactly); per-feed counts
  confirmed live for the first 2,000 rows (11 feeds, all matching the
  expected figures); Bc Babycare 82/82.
- NOT YET CONFIRMED in D1: final per-feed counts for all 24 shopify feeds
  and the final bottle/head-noun counts. The verification script
  (`verify-baby-feeds-d1.py`) could not run — its first Cloudflare D1 query
  call sat on an approval card that timed out unanswered (300 s), so the
  step was not retried. Re-run `python3 hidden_files/cj-feeds/verify-baby-feeds-d1.py`
  once the approval is tapped; it only reads.

## Still missing / not loaded

- No feed file was missing from disk: all 23 listed stores were in
  batch-3-feeds.json. Nothing was pulled from the web (no live browser in
  this task, and nothing needed it).
- Batch 4-7 files (kids/motherhood, beauty, home, pets) were NOT loaded —
  out of scope for this baby-feeds job.
- GB baby bottles: unchanged by this load (these are US stores, USD). The
  GB investigation is a separate approved job.
- Split-D1 databases untouched, as instructed.
