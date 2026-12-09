# Pulling the Electronic Express product feed from CJ

Status: **LIVE.** The Electronic Express feed was pulled Dec 8, 2026
(Job 10) and is in the app with live prices; Batch 1 (Dec 9) added
Tech For Less and Creality US — see "Batch 1" below. The feed reader
is built (site/feedreader.js, endpoint POST /api/shop/feed-search in
the test copy) and can consume the feed the moment it is downloaded.
Nothing below was done by Muse — it needs a signed-in CJ session,
which only the user (or a browser task with his sign-in) can do. Do
NOT sign up for anything new; this uses the CJ account he already has.

## What the feed is

- Advertiser: **Electronic Express** — CJ advertiser ID **7227611**
- Publisher: AIN Shop — CJ company ID (CID) **8111386**
- Status in CJ: Active partner since 28-Oct-2026, 2% commission
- API: CJ Product Feed API (GraphQL), endpoint `https://ads.api.cj.com/query`
  (verified from the CJ Developer Portal, https://developers.cj.com/graphql/reference/Product Feed)

## Exactly what is needed (2 things)

1. **A CJ Personal Access Token** — created inside CJ, by the user:
   - Sign in to CJ as ainshop.accessible@gmail.com (Superuser).
   - Go to the CJ Developer Portal (developers.cj.com) → Personal Access Tokens → create one.
   - It is a Bearer token, sent as `Authorization: Bearer <token>`. It is a
     secret: it is used once to pull the feed and never stored in the app,
     never in GitHub, never in a file.
2. **The feed's adId** — the product-feed ID for Electronic Express:
   - Run the `productFeeds` query (already saved in site/feedreader.js as
     `CJ_PRODUCT_FEEDS_QUERY`) with `companyId: 8111386`.
   - It returns one row per feed (adId, advertiserId, advertiserName,
     feedName, productCount, lastUpdated). Take the adId whose
     advertiserId is 7227611.

## The pull itself

- Run the `shoppingProducts` query (saved in site/feedreader.js as
  `CJ_SHOPPING_PRODUCTS_QUERY`) with `companyId: 8111386`,
  `adIds: [<the adId>]`, `limit: 10000`, paging with `offset` until
  `count` is covered. Each product has id, title, description, price /
  salePrice (amount + currency), link, imageLink, availability,
  advertiserId, advertiserName, category.
- Save the result as a JSON file. Then either:
  - (a) hand the file to the app: POST /api/shop/feed-search with
    `{ query, store: "Electronic Express", items: [...] }`, or
  - (b) host the file at a public URL and call the endpoint with
    `{ query, store: "Electronic Express", feedUrl: "<url>" }`.
- The reader normalises it to the app's product shape and every result
  passes the same relevant() check as whole-web search before it is spoken.

## What is NOT needed

- No new CJ sign-up, no account change, no payment details change.
- No CJ API key in the app: the token is used once, by hand, to download
  the feed. If CJ later offers a standing feed URL, that URL can be
  called directly with no token at all.

## Batch 1 (Dec 9, 2026) — Tech For Less + Creality US, LIVE

- **Tech For Less** (CJ 3297514, adId 17299852): 5,242 raw rows →
  **4,137 unique products** (1,105 exact duplicate rows in the feed),
  3,873 identities. Mostly laptop/server components, SSDs, batteries.
  Index asset `feed-cj-tfl.json` (2,829,121 bytes).
- **Creality US** (CJ 8023201, adId 17338512): 2,151 raw rows →
  **1,781 unique products** (370 duplicates), 1,781 identities.
  Mostly 3D printers + filament. Index asset
  `feed-cj-creality-us.json` (1,241,402 bytes).
- Cumulative with Electronic Express (4,875 unique): **10,793 unique
  products, 10,376 identities, 10,793 offers** (raw rows 13,731).
  Zero titles are shared between feeds — the three catalogs are
  completely distinct.
- The worker loads one asset per feed (`FEED_INDEX_PATHS` in
  `_worker.js`) and merges them in memory; a new batch is a new asset
  file, never a rebuild of a giant combined file. Prices are never in
  the index — always re-checked live on the store page.
- Parse: Tech For Less pages read via JSON-LD. Creality pages carry no
  JSON-LD/meta/`__NEXT_DATA__` — the price lives in a Klaviyo "Viewed
  Product" script as `Price: "$269.00"`; `parseGeneric` reads that as a
  fallback (live-proven: i7 Nano $269.00).
- Live verification Dec 9: "3d printer" — 6 Creality items with live
  prices ($269.00, $79.99, $369.00, $299.00, $729.00, $224.66) + 1 TFL
  ($1,174.97) + 1 EE ($399.99). "headphones" — 7 EE items live.
  "laptop battery" — 8 TFL items appear but their live prices never
  landed (still partial after 5+ min; the background enrichment does
  not finish for 8 large TFL pages — engine limitation, not fixed).
- Dedupe fix (Dec 9, live): the cached/remembered answer already held
  the feed items, so longServe/monthMemory re-added them on every
  repeat (headphones 24 → 31 → 38...). `feedItemsLive` now takes an
  exclude set of URLs already in the answer. The polluted headphones
  cache row was deleted from D1 (1 row); the year-long memory record
  was not touched.
- GitHub (ain-apps/ain-shop, main): Batch 1 commits 280da0a9 (worker +
  tests), e5e718bc (TFL index), d51fb2b4 (Creality index), a816d55e
  (TFL merged), 182c18b6 (Creality merged), 150573dd (dedupe fix).
  Head 150573dd. Sync record 69 entries.
- Cloudflare deployments: 5392850055594b1eb7b7be2818a607d0 (Batch 1),
  1756461385c645e88fcdae55c4cedc87 (dedupe fix, current).

## Batch 2 (Dec 9, 2026) — 40 US feeds, BUILT + TESTED, wiring pending

- **138,666 raw products → 123,218 unique rows → 68,899 per-asset
  identities.** With Batch 1: **134,011 merged rows, 77,498 merged
  identities, 102,643 offers** across 43 feeds. 40 new index assets,
  50,363,144 bytes (all 43 assets: 57,071,175 bytes).
- Every file identified BY CONTENT (advertiserName, currency,
  totalCount, cross-checked against the 318-feed map, file -14-):
  all 41 counts matched the pull table exactly. Torras US is the USD
  577 pair (files 53-54, adId 17354382 "TORRAS US Product Feed");
  UK/CA/SG 577 pairs are files-only. Watch Gang uses the streamed
  single file ONLY (14,232; paged files cover just the first 10,000).
  Jeulia, YUPLAY, SoccerGarage also streamed single files. Aurzen
  uses paged file 69 (file 156 is a streaming re-pull of the same
  184). Lofree: 0 products — no asset. Zero-product files 72, 106,
  157, 186, 227 carry no identifying info — not loaded.
- Flagged three INCLUDED per user approval Dec 9: Ugreen NAS (USD,
  seller CN), Amore Mall (USD, seller KR), Bc Babycare (USD, seller
  CN). GameFly Rentals: every item priced 0.00 USD (rentals) — index
  strips prices anyway.
- Per feed (raw → unique → identities, asset bytes): Torras en-US
  799→735→733 (407,682); Torras US 577→546→542 (329,509); Ugreen US
  148→148→148 (99,330); Ugreen NAS 60→60→60 (30,917); Aurzen
  184→184→49 (27,484); HOROW US 141→141→141 (96,491); Homsee
  399→399→394 (252,999); Click & Grow 151→151→130 (71,389); Aootek
  14→14→11 (10,146); SwitchBot US 21→21→21 (9,721); MOVA US
  158→158→158 (84,676); X-Sense US 131→131→130 (76,522); TOPOAK
  103→103→103 (45,491); FUFU&GAGA 1,196→1,062→1,052 (826,954);
  Kincmo 988→885→860 (630,890); Nortiv 8 US 5,000→3,937→171
  (246,998); Bruno Marc US 6,809→5,147→292 (353,221); ALLSWIFT US
  1,374→1,202→41 (74,219); Destira Snow 342→342→342 (162,395);
  Watch Gang 14,232→14,232→12,630 (7,807,875); Jeulia
  21,554→21,554→2,711 (9,403,006); Cashmere Boutique 1,018→943→885
  (525,393); DurangoBoots 2,989→2,314→164 (118,831); VY Jewelry
  1,803→1,540→241 (103,594); FragranceShop 6,178→4,491→4,472
  (3,038,777); Perfumania 5,793→4,440→4,334 (2,455,358); UNice
  seo-us-feed 2,567→2,038→1,991 (1,119,073); Amore Mall
  1,550→1,342→1,339 (944,732); UNice 627→583→540 (410,694); RSE
  BGMgirl 265→265→265 (146,408); RSE iseehair 214→214→214
  (159,130); GameFly Rentals 5,329→4,088→2,937 (1,566,190); GameFly
  Sales 5,535→4,396→4,034 (2,427,285); Diecast 8,555→5,869→5,866
  (4,905,092); YUPLAY US 11,740→11,740→11,342 (5,898,466); Bc
  Babycare 510→504→82 (175,467); SoccerGarage 20,127→20,127→2,342
  (1,304,413); Puma Golf 8,407→6,230→6,214 (3,500,105); Cobra Golf
  1,020→884→860 (484,784); Pinemeadow Golf 58→58→58 (31,437).
  (Shoe/jewelry feeds collapse hard: one title = many size/color
  variants, e.g. Jeulia 21,554 rows → 2,711 identities.)
- MEMORY (Dec 9): worker loads all 43 assets per isolate, 54.4MB
  JSON. Node heap sim (parse one at a time, merge, drop, gc):
  **84.5MB** vs the 128MB isolate limit — under the 90MB wiring
  threshold, so all 40 were wired, but the margin is thin. The next
  batch must NOT just be appended to FEED_INDEX_PATHS; it needs lazy
  per-category loading or a split index first.
- Tests (test copy, Dec 9): 509 harness still **496/509, zero
  changes** vs baseline (same 13 Section C failures).
  test-feedindex: 85 checks, 0 fails. Batch 2 load test: 43 feeds,
  no prices in index; in-feed queries all return real results
  (perfume 8/8, wig 8/8, video game 8/8, diecast 8/8, soccer jersey
  8/8, golf shoes 8/8, wedding ring 8/8, sneakers 7/8).
  NOTE: re-running the Batch 1 load test now shows "bras: 0 results"
  (saved Batch 1 file said 8) — that changed with the search-rewrite
  work in site/feedindex.js, NOT with Batch 2; the bras/bottles
  problem is being investigated by the separate search-rewrite agent.
  Do not touch searchcore.js / attributes.js / plans.js for it.
- BLOCKED at push/deploy (Dec 9 ~08:45 EST): the shared
  `_worker.js` on disk holds the search-rewrite agent's UNPUSHED
  `filterWithCore` work (import + new function + 3 call-site swaps +
  2 `total:` changes; remote head 8b2501d0 does not have it), and
  that agent was still editing searchcore.js/plans.js at 13:30 UTC.
  Pushing or deploying `_worker.js` now would publish their
  in-progress fix. Feed assets + scripts were pushed to GitHub
  (commits below); the `_worker.js` push, the Cloudflare worker
  deploy, and live verification wait on the parent sequencing the
  two agents. Assets alone are uploaded-ready; the live worker still
  wires only the 3 Batch 1 feeds until the worker PUT lands.
- GitHub (ain-apps/ain-shop, main): Batch 2 asset/script commits
  (see tally.md hidden_files/cj-feeds/tally.md for the SHAs).
  Merged row files (tests/cj-*-merged.json, 71.6MB) NOT pushed —
  16 MiB snapshot cap would need ~5 more approval cards for files
  that regenerate in seconds from the local raw downloads + merge
  script; parent to decide.

## Partnered-map counts (corrected Dec 9)

- **182 ACTIVE partnered advertisers** (CJ session/dashboard count).
- Of those, **110 have product feeds: 318 feeds, 12,434,943 products
  total** (f2 partnered map, sess-3384155599 file -14). The 182 and
  the 110 are different numbers — do not mix them.
- Electronics batch map (f3, file -15): 31 feeds. Already pulled and
  in the same folder but NOT yet loaded (awaiting handoff as later
  batches): all Creality regional feeds (CA 1,348, FR 1,108, ES 993,
  DE 808, EU 759, AU 652, UK 573, JP 518, MX 368), Torras (en-US 799,
  US/UK/CA/SG 577 each, DE 442), Ugreen (UK 593, EU 306). NOTE: the
  four 577-product Torras pulls cannot be told apart by totalCount
  alone — the puller must say which file is which feed (US/UK/CA/SG)
  before they are loaded. US-only feeds are what the app serves
  (the feed path is US-only); non-US regional feeds need a decision
  before loading.
- Gaps (unchanged): no CJ commission tracking — feed links are plain
  store URLs; the CJ Website ID (PID) is not recorded anywhere. Do not
  invent one. Ranking is deferred (substring matching, no
  singular/plural, no synonyms, category-blind). Feeds are Dec 8
  snapshots — no refresh job yet.
