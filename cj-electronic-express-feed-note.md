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
