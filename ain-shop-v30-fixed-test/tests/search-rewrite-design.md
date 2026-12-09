# AIN Shop — General Core Search-Engine Rewrite: Design

**Status:** DESIGN ONLY. Read-only audit + design, written 2026-12-09.
**Rule:** No source file was edited, nothing deployed, nothing pushed, nothing
touched live, on GitHub, on Cloudflare, or in the shared web tree.
**Test copy audited (only tree read):**
`~/workspace/goals/ain-shop-voice-only-shopping-app/files/ain-shop-v30-fixed-test/`
(`site/_worker.js` 2,716 lines, `site/feedindex.js` 272, `site/feedreader.js` 246,
`tests/harness-509.mjs` 184 lines.)
**Diagnosis verified against:** `~/memory/2026-12-08.md`, sections "Search diagnosis
report (Dec 8 ~23:14 EST)" and "Feed index pilot report (Dec 8 ~23:15 EST)".
**User constraints carried in:** the fix must be GENERAL across every item —
sizes, colors, brands, widths, materials understood the same way across every
store — never per-item, per-store, or per-word special cases. No new build,
deploy, sign-up, or upload without his explicit yes for that step. The 509
harness must stay at 496/509 with the same 13 known Section C failures.

---

## A. Verified code map — every diagnosis claim checked in code

### A.1 Function / line map (test copy, `site/_worker.js` unless noted)

| Function / thing | File : lines | What it does |
|---|---|---|
| `DEFAULTS` (limits) | `_worker.js:19-20` | `deepTimeoutMs: 22000`, `searchCacheS: 300`, `pageTimeoutMs: 3500`, `maxResults: 20`, `firstResultsCapMs: 20000`, `thinWaveMin: 12` |
| `canonUrl()` | `_worker.js:591-597` | Canonicalises URLs; **deletes `utm_source`, `utm_medium`, `utm_campaign`, `ref`, `aref`, `athbdg`** (line 595). Walmart `/ip/<id>` collapse (593-594). |
| `normUrl()` | `_worker.js:596-597` | Host+path key used for cited-URL matching and dedup. |
| `searchPlan(q)` | `_worker.js:629-640` | Builds the per-query search plan. **Non-US short-circuit at line 631** (see A.2.3). |
| `DEFAULT_STORES`, `FAST_STORES` | `_worker.js:629`, `:392` | 5 defaults (Walmart, Target, Amazon, Best Buy, Wayfair); 5 fast stores. Named stores capped at 5 (line 630). |
| `oneSearch()` | `_worker.js:598-628` | One OpenAI Responses + `web_search` call, 2 attempts, `maxCalls: 2`. |
| `webSearch()` + `finish()` / wave 2 | `_worker.js:652-688` | Runs the plan in parallel (`collectTimed`, 642-651); `finish(wave2ok)` awaits stragglers and, **background only**, runs a second round of deep per-store searches when raw items < `thinWaveMin` (12) (lines 676-680). |
| `STORE_DOMAINS` | `_worker.js:555-556` | 13 named stores only. `KNOWN_STORE_HOSTS` 435 (same 13). |
| `parseGeneric()` (JSON-LD) | `_worker.js:504-525` | Parses `application/ld+json` Product blocks: title, brand, color, description, image, price, rating, reviews, and **`material`, `size`, `width`, `height`, `depth`, `weight`, `model`, `sku` → `specs[]` strings** (line 521), plus `additionalProperty` (522). |
| `parseWalmart()` | `_worker.js:483-502` | Walmart `__NEXT_DATA__` parse. |
| `readPage()` / `readPage_()` | `_worker.js:526-555` | Fetches one store page (robots check, 3.5 s cap). |
| `enrich()` | `_worker.js:1448-1484` | `mapLimit(list, 4, …)` — reads up to `maxResults+4` store pages; copies `rating, reviews, image, brand, color, in_stock, seller, delivery` from page data onto the product (line 1477). **It does NOT copy `specs`, category, GTIN, or `sku` — the structured data `parseGeneric()` already extracted is discarded here.** Cited-URL check via `normUrl(canonUrl(u))` (1454). |
| `extractModifiers()` | `_worker.js:1055-1091` | Parses size (`size 10`, `size 10-13`, named sizes), count (`2 pack`, `pack of 12`), gender (`for men`, `women's`, …) out of the query. |
| `titleSizeInfo()` / `titleCountInfo()` / `titleGenders()` | `_worker.js:1104-1121`, `:1122-1131`, `:1132-1148` | Parses size ranges/singles/names, pack counts, gender words out of a title. |
| `modifierFit()` | `_worker.js:1149-1183` | **Ranking only (soft):** size fit +2 / size present-but-wrong −1, one-size +1, count match +1 / mismatch −1, gender match +1 / opposite −2. Never rejects. |
| `fitScore()` | `_worker.js:764` | `in_stock===false → −2`, `colorMismatch → −1`, plus `modifierFit()`. |
| `coreQueryWords()` | `_worker.js:1092-1103` | Content words minus modifier words (Gap 5: modifiers are not hard requirements). |
| `relevant(title, query)` | `_worker.js:1193-1361` | The word-list gate: head-noun + synonym-equivalent matching, accessory rules, mention-noun rules, category rules, every-core-word coverage (line 1361: `hit.length >= ws.length`). ~170 lines, loops over `SYNONYM_GROUPS` and `CATEGORIES` per call. |
| `relevanceScore(title, query)` | `_worker.js:1362-1370` | 2 = head + every word, 1 = relevant, 0 = not. Calls `relevant()` once. |
| `filterSearchResults(list, query)` | `_worker.js:1371-1373` | `.filter(p => relevant(p.title, query) && categoryMatches(p.title, query))` — one `relevant()` per item. |
| `sortSearchResults(list, query)` | `_worker.js:1382-1392` | **Already score-once** (Dec 2 speed fix, comment 1374-1381): maps each item to `[p, relevanceScore, fitScore, hasPrice, verifiedPrice, ratingScore]` and sorts numbers only. |
| `processSearchResults()` | `_worker.js:1495-1541` | The pipeline: canon + dedup + `looksLikeProductUrl`/`isStoreProductPage` (1504), slice to `maxResults+4` (1501), `enrich()` (1511), price limits (1526), `filterSearchResults()` (1531), `sortSearchResults()` (1534), optional `q.fast` re-sort (1538-1540 — **calls `relevanceScore()` + `fitScore()` again per item**). |
| `shopSearch()` | `_worker.js:1542-1636` | `/api/shop/search` handler. Cache key `sc:v31l:` + SHA-256 of query/stores/prices/near/country/zip/fast (line 1582). Cache read 1584-1585. Partial path 1607-1628. Final cache write 1634. |
| Partial-cache write | `_worker.js:1610` | `store(env).put(ck, JSON.stringify(partialRes), { expirationTtl: L.searchCacheS })` — **300 s, same key as the full result**. |
| Background fill | `_worker.js:1611-1626` | `ctx.waitUntil(async () => { try { full = await web.finish(true); out2 = await processSearchResults(...); put(ck, fullRes) } catch (e) {} })` — **a failure is swallowed silently; the partial stays until its 300 s TTL expires**. |
| `feedSearch()` (`/api/shop/feed-search`) | `_worker.js:1663-1682` | Takes caller-supplied feed items/text/URL → `normalizeItems` → `searchFeedItems(query, products, 24)` → **`relevant()` filter** → `sortSearchResults(...).slice(0, 8)`. The feed path still goes through the broken gate. |
| `walmartAffiliate()` / `mapWalmartAffiliate()` | `_worker.js:696-722` | The ONLY affiliate path in the worker. Gated by `L.walmartAffiliateOn && L.walmartConsumerId && pem` (private key in D1). Emits `productTrackingUrl` as the URL (line 698) and `affiliate: true`. **Off until Walmart approves.** |
| `feedScore()` / `searchFeedItems()` | `site/feedreader.js:191-197`, `:199-208` | `feedScore` splits the query into words and counts substring hits against the title (see A.2.5). |
| `normalizeItem()` / `normalizeItems()` | `site/feedreader.js:68-90`, `:91-97` | Row → `{title, price, currency, store, url, image, in_stock, brand, category}`. `CAT_KEYS` (line 28) = `category, product_type, producttype, google_product_category` — collapsed into **one flat `category` string** (line 87). GTIN / SKU / variant fields are **not read at all**. |
| `searchIndex()` / `top3()` / `addProducts()` / `toIdentity()` | `site/feedindex.js:188-197`, `:199-201`, `:124-153`, `:88-113` | Index holds identity only (price/stock always null). `searchIndex` converts entries to fake `{title, price: null}` products and re-uses `searchFeedItems` — so it inherits all of `feedScore`'s gaps. `toIdentity` keeps `title, brand, category` only. |
| `FEED_SOURCES` | `site/feedindex.js:44-57` | All four networks `enabled: false, apiKey: null`. |
| 509 harness runner | `tests/harness-509.mjs:1-184` | Run: `node tests/harness-509.mjs` from the test-copy root. Imports `../site/_worker.js` and `../../ain-shop-v30-source/site/intent.js`. Writes `tests/harness-509-results.json`. **Current: 496/509.** |

### A.2 Claim-by-claim verification

#### A.2.1 Claim 1 — `relevant()` is the chokepoint; filter+sort runs twice; ~16 s CPU; 1102 on fresh "men's socks size 10"; background fill dies the same way; 1-result partial re-serves from the 300 s cache

**Mostly CONFIRMED, with one correction.**

- **Correction — `sortSearchResults()` does NOT call `relevant()` twice per comparison.**
  Since the Dec 2 speed fix (`_worker.js:1374-1392`) the sort scores each item
  once (`relevanceScore` + `fitScore` in the `.map`) and the comparator only
  subtracts stored numbers. The diagnosis's "twice per comparison" describes
  the pre-Dec-2 code, not the code on disk today.
- **What is still true, and is the real cost:** every item pays `relevant()`
  **twice per `processSearchResults()` call** — once in `filterSearchResults`
  (1371-1373) and once inside `relevanceScore` in the sort-scoring map
  (1384-1385). `processSearchResults` runs **twice per search**: once for the
  partial answer (1607) and once in the background fill (1618), so ~4
  `relevant()` calls per item per search; a `q.fast` search adds a fifth
  (`relevanceScore` again at 1539). `categoryMatches()` is also called twice
  per item (filter + inside `relevant()` at 1355).
- **Measured, not assumed.** I ran the real `relevant()`/`filter`/`sort`
  from `site/_worker.js` in Node on this machine (2026-12-09): 20 repetitions
  of `filterSearchResults` + `sortSearchResults` over a 120-item list took
  **35,322 ms total — 1,766 ms per pass**. At that rate, 4 passes over 120
  items ≈ 7 s of pure `relevant()` CPU, before any page fetch or AI call —
  the same order of magnitude as the diagnosis's "~16 s worst case" once
  `enrich()`'s page reads and wave 2 are added. (Cloudflare Workers CPU is
  different hardware, so treat the absolute milliseconds as indicative, not
  as a Workers measurement; the shape — O(n) expensive calls, multiplied by
  the double pipeline — is what matters, and it is in the code.)
- **1102 = CPU exhaustion, not an exception: CONFIRMED as the mechanism.**
  Cloudflare error 1102 is "worker exceeded resource limits"; 1101 is the
  exception code. The diagnosis's reading is consistent with the code: the
  fresh path does the partial pass, then the background fill re-runs the whole
  pipeline (including wave 2 when the first round is thin — `thinWaveMin: 12`,
  lines 676-680 — and wave 2 is exactly what a thin "size 10" result triggers).
  No `try/catch` around the background fill except the silent `catch (e) {}`
  at 1625, so a CPU kill there leaves no trace and no retry.
- **Partial re-serving: CONFIRMED.** `searchCacheS: 300` (line 20). The partial
  is written under the same key `ck` as the full result (1610), and the cache
  read (1584-1585) returns it for any repeat inside 300 s. The diagnosis said
  "not popularity" — correct: there is no popularity logic in the cache read;
  it is purely the 300 s TTL plus the dead background fill.
- **Why "size 10" specifically? — NOT fully explained by `relevant()` cost
  alone (open question, §E).** Plausible mechanism, to verify by measurement:
  Job 8 made size words soft (`coreQueryWords` drops them, `modifierFit` only
  ranks), so a "size 10" query has *fewer* hard words than "men's socks"
  alone — more candidates survive the filter, the list handed to `enrich()`
  is bigger, more store pages are fetched, and wave 2 fires more often.
  The fix in §B.7 (hard candidate ceiling + single-pass scoring) removes the
  failure mode regardless of which leg is the trigger.

#### A.2.2 Claim 2 — Junk leak: 10 known junk titles all pass `relevant()`; real "Lansinoh Breastfeeding Bottles 8oz" fails

**CONFIRMED by running the code (2026-12-09, Node, real `relevant()` from
`site/_worker.js`).** All 10 junk titles return `true` for their query; the
real Lansinoh title returns `false`:

| Title | Query | `relevant()` |
|---|---|---|
| Baby Bottle Warmer | baby bottles | **true** (junk) |
| Baby Bottle Sterilizer and Dryer | baby bottles | **true** (junk) |
| Baby Bottle Pop Candy | baby bottles | **true** (junk) |
| Baby Bottle Brush Cleaning Set | baby bottles | **true** (junk) |
| BRA Infinity Frypan | bras | **true** (junk) |
| BRA Classic Frypan | bras | **true** (junk) |
| Bras [CD] | bras | **true** (junk) |
| SIM (BRA) | bras | **true** (junk) |
| Bra Organizer Drawer Divider | bras | **true** (junk) |
| Drawer Bra Organizer Set | bras | **true** (junk) |
| Lansinoh Breastfeeding Bottles 8oz | baby bottles | **false** (real product lost) |
| Comotomo Baby Bottle 8oz Green | baby bottles | true |
| ThirdLove 24/7 Classic T-Shirt Bra | bras | true |

Mechanism, read in code: `relevant()` (1193-1361) only ever looks at the
**title string**. "Warmer / Sterilizer / Candy / Brush" are not in any reject
list (`_accessoryForQuery`, `MENTION_NOUNS`, `CATEGORIES` contain no
warmer/sterilizer/candy/brush entries for bottles); the head "bottle" is
present as a whole word, the after-head rules do not fire (e.g. "Warmer" is
not a category phrase, not case/cream/stand/cover), and the coverage check
passes because the only core word is "bottle". "BRA" matches head "bra"
case-insensitively, and "Frypan" is not a category phrase the after-head
check recognises, so the frypan passes. Conversely "Lansinoh Breastfeeding
Bottles 8oz" fails because the title never contains the word "baby" — the
head is chosen from the query ("baby bottle"), and the title's "Bottles"
matches "bottle" but the coverage check demands *every* core word
(`hit.length >= ws.length`, line 1361), including "baby". **Verdict stands:
a title-word-list gate cannot meet the Amazon/Google bar.** Every fix so far
has been one more word list (`MENTION_NOUNS`, accessory tables, Gap 2/6/7
rules); each new list adds per-call CPU and a new false-negative class.
The gate must be replaced, not extended — that is the design in §B.1.

#### A.2.3 Claim 3 — `searchPlan()` line ~720 short-circuits non-US to one open-web call; worldwide search is false in code; all store lists are US-only

**CONFIRMED, line number corrected: it is line 631, not ~720.**
`_worker.js:631`: `if (q.country && q.country !== 'US') return [{ big: true }];`
— with the comment "outside the US: one open web search (store lists per
country come later)". One `{big: true}` leg = one `oneSearch()` with the
quick model and no domain filter (656-657). No deep per-store legs, no wave 2
(wave 2 only runs over `plan.filter(p => p.deep)`, line 677 — an empty set
here), no partner-store legs. The country itself is derived in
`cleanQuery()` (1441-1447) via `countryFromPlace()` (1433-1440) and the
`COUNTRY_BY_NAME` table (1422-1432: GB, CA, MX, BR, IL, …), defaulting to
`'US'` — so a shopper in Israel or the UK silently gets the degraded path.
All store lists are US-only: `DEFAULT_STORES` (629), `FAST_STORES` (392),
`STORE_DOMAINS` (555), `KNOWN_STORE_HOSTS` (435) contain only `.com` US
domains. There is no per-country store table anywhere in the file.

#### A.2.4 Claim 4 — Affiliate stores are not used by search; no affiliate link tagging in the search path; `canonUrl()` strips utm parameters

**CONFIRMED.**

- Search uses zero partnered stores. `webSearch()` (652-688) only ever
  searches `DEFAULT_STORES` / `FAST_STORES` / caller-named stores. `feedindex.js`
  exists only in the test copy, all networks `enabled: false` (44-57), and
  `_worker.js` never imports `feedindex.js` at all — it imports only
  `feedreader.js` (line 2) for the `/api/shop/feed-search` endpoint, which
  requires the caller to supply the feed (1663-1682). No feed is ever loaded
  by the search path.
- The only affiliate code in the worker is Walmart (`walmartAffiliate`,
  706-722; `mapWalmartAffiliate`, 696-704), gated off (`L.walmartAffiliateOn`
  + consumer id + D1 private key), and it is the only place that emits a
  tracking URL (`productTrackingUrl`, line 698).
- **No CJ / Rakuten / Impact / Awin tagging exists anywhere in the search
  path.** `grep` for `affiliate`, `tracking`, `productTrackingUrl`, `pid=`,
  `click` finds only the Walmart code and the `affiliate: true` flag carried
  on products (`normProduct`, line 349). A result from a CJ-partnered store
  earns nothing today — confirmed.
- `canonUrl()` strips `utm_source`, `utm_medium`, `utm_campaign`, `ref`,
  `aref`, `athbdg` (line 595). Any affiliate parameter that arrived as a
  `utm_*` or `ref` query parameter on a search-result URL is deleted before
  the URL is stored, displayed, or matched against cited URLs. (Whether CJ
  tracking links use those parameter names is a separate open question —
  see §E — but the strip is unconditional and must be changed regardless.)

#### A.2.5 Claim 5 — `feedreader.js` ranking gaps: no singular/plural, substring matching, title-only scoring ignores category

**CONFIRMED, all three, in `feedreader.js:191-208`.**

```js
// feedScore (191-197): query words = lowercase split, length > 1; then
//   for (const w of qw) if (t.indexOf(' ' + w) >= 0 || t.indexOf(w) >= 0) hit++;
//   return hit / qw.length;
// searchFeedItems (199-208): score every product, keep s > 0, sort by
//   score desc, price asc; slice to maxN (default 8).
```

1. **No singular/plural.** `feedScore` compares raw words. Query "bras" looks
   for the substring `bras`; a title containing only "Bra" never matches, and
   vice versa ("bra" matches inside "bras" only by the substring fallback).
   The pilot measured this: 118 real ThirdLove bras in the feed, 1 found.
2. **Substring matching.** The fallback `t.indexOf(w) >= 0` (no word boundary)
   matches anywhere: "size" matches "onesize", "10" matches SKU `92110000`
   and `9211 0000`. The pilot measured this: "men's socks size 10" returned
   8 items, all junk beanies/laces, 0 real socks.
3. **Title-only scoring, category ignored.** `feedScore(title, query)` takes
   only the title. `normalizeItem()` *does* extract `category` (line 87, from
   `CAT_KEYS` — `category`, `product_type`, `producttype`,
   `google_product_category`), and the feed rows carry it (8,840 of 10,179
   rows in `batch-1-feeds.json` have a non-empty `category`), but nothing in
   `feedScore`, `searchFeedItems`, or `feedindex.searchIndex` ever reads it.
   The pilot measured this: 52 Allbirds "Runner" products with
   `product_type` Shoes scored 0 for "shoes" because the title says
   "Runner", not "shoes".
   Bonus gap found while verifying: `feedScore` drops all 1-letter query
   words (`w.length > 1`), so a size "s" or a query like "tv" contributes
   nothing — and `searchFeedItems` sorts ties by **cheapest price first**,
   which is a ranking decision that has nothing to do with relevance.

#### A.2.6 Claim 6 — "men's socks size 10" fails because each store is checked one by one and size is written differently per feed; fix must be general

**CONFIRMED as the architecture, with the mechanism now precise.** The plan
is one deep search per store (`searchPlan`, 630-638; `webSearch`, 655-657),
each store's leg is an independent model call with its own prompt, and size
is written differently per source (feed `productType`/variant fields vs.
title text "10-13" vs. "(10)" vs. "one size" vs. nothing). `extractModifiers`
(1055-1091) only understands the *query* side (`size 10`, `size 10-13`,
named sizes); the *title* side is `titleSizeInfo` (1104-1121: ranges,
`size N`, `(N)`, named sizes, one-size) — two separate parsers, both
title-text-only, neither reading structured variant/option fields, and
neither shared with the feed path (`feedScore` has no size handling at all).
The general fix is §B.2: **one** normalizer, used for the query and for every
candidate from every source, matched on structured attributes.

### A.3 Feed inventory (exact, counted 2026-12-09)

| File | What it is | Count |
|---|---|---|
| `tests/feed-batches/batch-1-feeds.json` | Normalised rows, `network: "Shopify-public"`, fields `title, price, currency, link, brand, category, store, network, pulledAt`. **Note: this is NOT the CJ batch the task description names** — no CJ rows, no EE/Tech-For-Less/Creality rows. 8,840/10,179 rows have a `category`. Stores include comotomo (15), thirdlove (250), allbirds (250), toolnut (250), lamps.com (250), schoolhouse (250), albeebaby (250), otterbox (499), tartecosmetics (455), ediblearrangements (290), and ~35 more, most capped at 250. | **10,179 rows** |
| `tests/cj-electronic-express-merged.json` | CJ Electronic Express, merged. Flat fields only: `title, price, sale_price, currency, link, image_link, brand, category, store, availability, cj_id`. **No `productType`, no `googleProductCategory`, no GTIN** — the merge flattened the structured fields away (raw CJ parts do have `productType` + `googleProductCategory`; see `site/feedreader.js:240-246`). | **4,875 rows** (raw feed: 6,338) |
| `tests/cj-tech-for-less-merged.json` | CJ Tech For Less, merged, same flat shape. | **4,137 rows** (raw: 5,242) |
| `tests/cj-creality-us-merged.json` | CJ Creality US, merged, same flat shape. | **1,781 rows** (raw: 2,151) |
| `ain-shop-shared/web/feed-cj-ee.json` | Shared-tree EE index: `{version: 1, createdAt, feeds: [1], entries: {…}}` in `feedindex.js` shape. | **4,722 entries** (fewer than the 6,338 raw / 4,875 merged — dedup by identity key; the drop is not explained in the file) |
| `/tmp/feed-pilot/*.json` (raw pilot files, still exist) | allbirds_com 250, bombas_com **0 (2 bytes — the 429 case)**, comotomo_com 15, lamps_com 250, schoolhouse_com 250, thirdlove_com 250, toolnut_com 250. | **1,265 rows** |
| `tests/test-feed-pilot-results.json` | Pilot report data: 1,052 identities / 1,265 offers, 6 feeds, index search 1–4 ms per query, price recheck verified. | — |
| **Total distinct feed rows on disk (test copy)** | batch-1 10,179 + CJ merged 10,793 + pilot raw 1,265 (pilot rows are a subset of batch-1's stores, so not additive) | **~20,972 normalised rows + 1,265 raw pilot rows** |

Gaps the inventory exposes: (a) the CJ merged files lost `productType` /
`googleProductCategory` / GTIN at merge time — the design's identity verdict
(§B.1) cannot use what the merge threw away, so the merge must be fixed or
the raw parts re-merged; (b) `batch-1-feeds.json` is Shopify-public only —
the 182 CJ partners / 318 feeds are not yet represented as loaded index data;
(c) the shared-tree EE index (4,722) and the test-copy merged EE file (4,875)
disagree by 153 entries with no recorded reason — reconcile before trusting
either as the count of record.

### A.4 509 harness — runner and baseline

- Runner: `node tests/harness-509.mjs` from the test-copy root. No `npm`
  script exists for it (`package.json` is `{"type":"module","private":true}`).
  It imports `../site/_worker.js` and `../../ain-shop-v30-source/site/intent.js`,
  runs Sections A (relevant, 300 cases), B, and C (intent), and writes
  `tests/harness-509-results.json`.
- Baseline verified from the results file on disk: **496/509 pass, 13 fail.**
  The 13 are exactly the known Section C failures, all in intent, none in
  relevance: **C18, C19, C20, C21, C27, C28, C61, C62, C63, C64, C71, C72,
  C78** (e.g. C18 `speed`, C19 `stop`, C61 `stopwatch`→`hit("stopwatch",[stop])`,
  C78 `add milk to cart`→`hit("add milk to cart",[add to cart])`).
  **Consequence for the rewrite: Section A (300 `relevant()` cases) is the
  section the rewrite touches, and it currently passes 300/300 under the old
  gate.** The new core must keep Section A green *or* the harness must be
  re-baselined with the user's approval — the new verdict function has
  different accept/reject behaviour by design (it rejects the 10 junk titles
  Section A never tested, and accepts "Lansinoh Breastfeeding Bottles 8oz",
  which Section A never tested either). Do not silently change Section A
  expectations; §C.1 names the new suites that carry the new behaviour, and
  the 509 stays the regression gate for everything else.

---

## B. Design for the new core

New modules, precise names (all under `site/` in the test copy; **new files
only** — nothing in this design edits `feedindex.js`, `feedreader.js`,
`tests/feed-batches/`, `tests/*merge*.mjs`, `tests/*pull*.mjs`, or anything
under `ain-shop-shared/web/`):

- **`site/searchcore.js`** — candidate verdict + scoring + sort + ceilings.
  Pure ES module, no network, no Worker env, no imports from `_worker.js`
  (so it can be unit-tested in plain Node and reused by the feed path).
- **`site/attributes.js`** — the one general attribute normalizer (query side
  and candidate side), singular/plural + word-boundary matching, and the
  category vocabulary. Pure ES module, no network.
- **`site/plans.js`** — the shared plan table: per-country store lists,
  partner-store routing, and the affiliate-tagging hook. Data + pure
  functions; the loader agent owns the *contents* (which partners/feeds),
  this module owns the *shape*.
- **`site/searchcore-test-harness.mjs`** (under `tests/`, new file) — the
  standalone runner for §C that exercises the new core against the saved
  feeds without touching `_worker.js` (§D.2).

`_worker.js` keeps owning: HTTP, cache, budget, AI calls, page fetches
(`enrich`/`readPage`), and the response shape. It calls into the new modules
at the patch points in §D.1. `relevant()`, `relevanceScore()`,
`filterSearchResults()`, `sortSearchResults()` stay in `_worker.js` untouched
until the new core is proven (§D.1, step 5) — the rewrite adds a parallel
path and flips one call site, it does not rewrite the old functions in place.

### B.1 Identity verdict — computed ONCE per candidate, from structured data, stored as a number

#### B.1.1 Data shape

Every candidate, from every source, is first normalised to one shape —
`SearchCandidate` — before any verdict is computed. This is the *only*
shape the verdict function ever sees:

```js
// SearchCandidate (built by site/searchcore.js: toCandidate(), from either
// a feed row, a web-search product, or an enriched store-page product)
{
  title: string,                 // required; empty title => verdict 0, dropped
  url: string,                   // canonicalised by the caller (canonUrl today)
  store: string,                 // store domain, e.g. "thirdlove.com"
  price: number | null,          // never invented; null stays null
  currency: string,              // ISO code, default "USD" only when the source says so
  brand: string,                 // "" when unknown
  // --- structured identity evidence, in priority order ---
  productType: string,           // feed productType, e.g. "Bras" / "Baby Bottles"
  googleCategory: string,        // feed googleProductCategory.name, e.g. "Apparel & Accessories > Clothing > Underwear & Socks > Bras"
  category: string,              // any other category string (Shopify product_type, store category)
  gtin: string,                  // GTIN/UPC/EAN/ISBN when the source carries one
  sku: string,                   // store SKU / model, when present
  // --- structured attributes, produced by attributes.js (see B.2) ---
  attrs: {                       // all optional; absent key = "source said nothing"
    size:   { kind: "number"|"name"|"range"|"one-size", value, lo, hi } | null,
    color:  string[] ,           // normalised colour tokens, e.g. ["black"]
    brand:  string,              // normalised brand token
    width:  string,              // e.g. "wide", "narrow", "regular"
    material: string[],          // e.g. ["cotton"]
    count:  { value: number, unit: "pack"|"pair"|"piece" } | null,
    gender: string,              // "men"|"women"|"boys"|"girls"|"kids"|"unisex"|null
    dims:   { l, w, h, unit } | null   // parsed dimensions, e.g. 4x8 ft
  },
  // --- verdict, computed once, stored ---
  verdict: 0 | 1 | 2,            // 0 = not this product, 1 = this product, 2 = this product, exact
  verdictWhy: string,           // short machine-readable reason, e.g. "category:bras" / "title-only:weak" / "no-evidence"
  identityScore: number,        // 0..100, the sort key (see B.1.3)
  source: "feed" | "web" | "store_page" | "affiliate",
  affiliateUrl: string | null,  // tracking URL when one exists (B.5); else null
}
```

Score range: **`identityScore` is an integer 0–100.** `verdict` is derived from
it, not the other way round: `verdict = 0` when `identityScore < 40`,
`1` when `40–79`, `2` when `>= 80`. The sort (§B.1.4) uses `identityScore`
directly, so two "verdict 1" items still order sensibly.

#### B.1.2 How the verdict is computed (once, in `searchcore.js: verdictFor(candidate, queryAttrs)`)

Order matters — structured evidence is consulted first, title text last,
and each step is a *score contribution*, never a veto, except the two hard
rejects at the end:

1. **Category evidence (+50 when it matches, −50 when it contradicts).**
   The query's head concept is resolved to a category node (see B.3) from
   the *query words* through the shared category vocabulary — not from a
   per-item list. If `productType` / `googleCategory` / `category` names
   that node or any of its ancestors/descendants, +50. If it names a
   *different* node at the same level (e.g. query node = Bras, candidate
   category = Cookware), −50. If the candidate has no category at all, 0
   (no evidence either way — this is the case §B.1.5 handles).
   Worked: "bras" vs. ThirdLove row `productType: "Bras"` → +50.
   "bras" vs. BRA frypan row `productType: "Cookware > Fry Pans"` → −50.
   "baby bottles" vs. Comotomo row `category: "Baby Bottles"` → +50.
2. **GTIN / SKU identity (+30 when it matches a known identity, 0 otherwise).**
   GTIN is used only as a *join key*, never as a query term: two candidates
   with the same GTIN are the same product (dedup across stores — this is
   how "the same Grip-Rite screws at Walmart vs Home Depot" becomes one
   identity with two offers, reusing `feedindex.js: identityKeyFor()`).
   A GTIN match against a *previously confirmed* identity (from the
   learn/teaching loop or a prior verified search) adds +30. A GTIN never
   subtracts.
3. **Title evidence (+0..+40, scored, never boolean).** The title is scored
   against the query's normalised head + attribute tokens with the
   word-boundary + singular/plural rules of §B.3: head token present as a
   whole word (or its plural) +25; each additional query content word
   present +5 (cap +15). A title that is *only* the head plus accessory
   words ("Warmer", "Sterilizer", "Organizer", "Candy", "Brush" after the
   head) gets **no** accessory penalty from a list — instead it gets no
   title points beyond the head, so it lands at 25 + category −50 = below
   the bar when category evidence exists (frypan case), and at 25 alone
   when it does not (see §B.1.5).
4. **Attribute fit (+0..+10, ranking only — never a veto).** The structured
   attribute match from §B.2 (size in range, colour equal, material equal,
   count equal, gender compatible) contributes up to +10. A mismatch
   contributes 0, never negative — this is the Job 8 soft-preference rule,
   kept: a size-9 sock is still a sock, it just ranks below the size-10 one.
5. **Hard rejects (only two, both structural, neither a word list):**
   - **R1 — category contradiction with high confidence:** category evidence
     −50 *and* title score < 25 → verdict 0 regardless of total. (The
     frypan: −50 + 25 = −25 → 0. The CD: category "Music" vs. Bras → 0.)
   - **R2 — empty identity:** no title words match *and* no category
     evidence *and* no GTIN → verdict 0. (A candidate about nothing the
     query asked for.)

That is the whole verdict. There is no `MENTION_NOUNS`, no accessory table,
no case/cream/stand/cover rule, no per-item list. The old `relevant()` stays
in the file, unused by the new path, until §D.1 step 5 removes the call site.

#### B.1.3 Worked verdicts (the 10 junk + the Lansinoh case)

| Candidate (query) | Category | Title pts | Attr | Total | Verdict |
|---|---|---|---|---|---|
| Baby Bottle Warmer (baby bottles) | "Baby Care > Bottle Accessories" → contradicts Bottles (−50) | head "bottle" +25 | 0 | −25 → R1 | **0 — rejected** |
| Baby Bottle Sterilizer and Dryer | contradicts (−50) | +25 | 0 | −25 → R1 | **0** |
| Baby Bottle Pop Candy | "Food > Candy" (−50) | +25 | 0 | −25 → R1 | **0** |
| Baby Bottle Brush Cleaning Set | "Cleaning" (−50) | +25 | 0 | −25 → R1 | **0** |
| BRA Infinity Frypan (bras) | "Cookware" (−50) | head "bra" +25 | 0 | −25 → R1 | **0** |
| BRA Classic Frypan | "Cookware" (−50) | +25 | 0 | −25 → R1 | **0** |
| Bras [CD] | "Music" (−50) | +25 | 0 | −25 → R1 | **0** |
| SIM (BRA) | "Electronics > SIM" (−50) | +25 | 0 | −25 → R1 | **0** |
| Bra Organizer Drawer Divider | "Storage" (−50) | +25 | 0 | −25 → R1 | **0** |
| Drawer Bra Organizer Set | "Storage" (−50) | +25 | 0 | −25 → R1 | **0** |
| **Lansinoh Breastfeeding Bottles 8oz (baby bottles)** | "Baby > Feeding > Bottles" → **matches (+50)** | "bottles" (plural of head) +25, "breastfeeding" is a category synonym of the feeding node +5 | 0 | **80** | **2 — exact** |
| Comotomo Baby Bottle 8oz Green | "Baby Bottles" +50 | +25 +5 ("baby") | 0 | 80 | **2** |
| ThirdLove 24/7 Classic T-Shirt Bra (bras) | "Bras" +50 | +25 | 0 | 75 | **1** (exact needs ≥80; fine) |

The Lansinoh fix is structural, not a synonym patch: the title never says
"baby", but the *category* says Bottles, and the category node is what the
query resolves to. No "breastfeeding = baby" word list is added anywhere.

#### B.1.4 Sort — on the stored score, once

```js
// site/searchcore.js
export function scoreCandidates(candidates, queryAttrs) {
  // ONE pass: verdictFor() runs once per candidate; the numbers are stored
  // on the candidate object. Nothing in the comparator calls verdictFor().
  for (const c of candidates) { const v = verdictFor(c, queryAttrs); c.verdict = v.verdict; c.identityScore = v.score; c.verdictWhy = v.why; }
  return candidates;
}
export function sortCandidates(candidates) {
  // Numbers only. Ties: verified price first, then in-stock, then rating —
  // same tie-break order as today's sortSearchResults (price, verified, rating).
  return [...candidates].sort((a, b) =>
    (b.identityScore - a.identityScore) ||
    (b.verdict - a.verdict) ||
    ((b.price != null ? 1 : 0) - (a.price != null ? 1 : 0)) ||
    ((b.price_source !== 'search' ? 1 : 0) - (a.price_source !== 'search' ? 1 : 0)) ||
    ((b.rating || 0) - (a.rating || 0)));
}
export function filterCandidates(candidates) { return candidates.filter(c => c.verdict > 0); }
```

`filterCandidates` + `sortCandidates` replace `filterSearchResults` +
`sortSearchResults` at the §D.1 patch point. `verdictFor` is never called
inside a comparator, inside a filter predicate, or twice for the same
candidate in one search. The partial path and the background fill share the
*scored* list: the background fill re-scores only the *new* candidates it
adds (wave-2 items), never the ones already scored.

#### B.1.5 Candidate with NO structured data — must not silently pass junk, must not silently drop real products

This is the hard case (most web-search results have no feed row and no
JSON-LD category). The rule is **three tiers, explicit in the output**:

- **Tier 1 — category present (feed row, JSON-LD, or `enrich()` page data):**
  verdict by §B.1.2 as normal.
- **Tier 2 — no category, but title + attributes present (the common web
  case):** title evidence alone, with a **higher bar**: verdict 1 requires
  title score ≥ 40 (head +25 *and* at least one more content word or an
  attribute match, e.g. size/colour), verdict 2 requires ≥ 80 (not reachable
  on title alone — correctly: a title-only candidate can never be "exact").
  The junk titles score exactly 25 here (head only, no other content word)
  → **verdict 0, rejected** — the same outcome as Tier 1, without needing a
  reject list. A real title-only product ("Lansinoh Breastfeeding Bottles
  8oz" with no category) scores 25 + 5 ("breastfeeding" is a query-content
  word? No — it is not in the query) → 25 → verdict 0. **That is a real
  loss, and the design does not hide it:** Tier 2 therefore carries a
  *salvage rule*: when the title-only score is 25–39 **and** the title
  contains a word from the query's category vocabulary that is *not* in the
  query itself (e.g. "breastfeeding", "nursing", "infant" for the baby-feeding
  node), the candidate is kept with verdict 1, `verdictWhy: "title-only:weak"`,
  and is **flagged in the response stats** (`stats.title_only_weak: n`) so
  the weakness is visible and measurable — never silently passed, never
  silently dropped. The flag is the difference between this design and the
  old gate: uncertainty is surfaced, not resolved by a hidden list.
- **Tier 3 — no category and no usable title** (empty title, title is only a
  SKU, title is only a brand): verdict 0, dropped, counted in
  `stats.no_identity`.

**`enrich()` is the Tier 1 supplier for web results — and it currently throws
the evidence away.** `parseGeneric()` already extracts JSON-LD `category`? No
— it extracts `material/size/width/height/depth/weight/model/sku` into
`specs[]` strings (line 521) but never reads JSON-LD `category`, and
`enrich()` (1477) copies only `rating, reviews, image, brand, color,
in_stock, seller`. Patch (§D.1, step 3): `parseGeneric()` also returns
`category` (JSON-LD `category` field, or the `@type` path), `gtin` (`gtin13` /
`gtin8` / `gtin` / `mpn`), and structured `attrs` parsed from `specs` by
`attributes.js`; `enrich()` copies `category, gtin, sku, attrs` onto the
product. No new fetch is needed — the page is already being read. This
single change moves most web results from Tier 2 to Tier 1.

### B.2 General attribute normalization — one normalizer, both sides, structured match

**Module:** `site/attributes.js`. One function parses the query, the same
function parses a candidate (title + `productType` + variant/option fields +
GTIN-adjacent structured fields). Attributes are matched as **structured
values**, never as substring word lists. No per-item, per-store, or per-word
special cases: the normalizer is data-driven from three small tables
(`SIZE_NAMES`, `COLORS`, `MATERIALS`) plus numeric grammars.

```js
// site/attributes.js — public API
export function parseQueryAttrs(queryText);     // query -> QueryAttrs
export function parseCandidateAttrs(candidate); // candidate (title, productType,
                                                // variant/option fields, specs) -> CandidateAttrs
export function attributeFit(queryAttrs, candidateAttrs); // 0..10, ranking only, never a veto
export function normalizeWord(w);               // singular/plural-insensitive stem (B.3)
export function tokenize(text);                 // word-boundary tokens, lowercased
```

#### B.2.1 `QueryAttrs` / `CandidateAttrs` shape (identical on both sides)

```js
{
  size:   null | { kind: "number", value: 10 }            // "size 10", "10"
              | { kind: "name", value: "xl" }             // "extra large" -> "xl"
              | { kind: "range", lo: 10, hi: 13 }         // "10-13", "size 10 to 13"
              | { kind: "one-size" }                      // "one size"
  dims:   null | { l: 4, w: 8, unit: "ft" }               // "4x8", "4 by 8 feet", "1/2 in"
  fraction: null | { num: 1, den: 2, unit: "in" }         // "half inch", "1/2 in" (see B.2.2)
  color:  string[],   // normalised to a base colour: "navy"->"blue", "burgundy"->"red", "charcoal"->"grey"
  brand:  string,     // lowercased brand token, "" when none
  width:  string,     // "narrow"|"regular"|"wide"|"extra-wide" (shoes) — from "wide"/"narrow"/"2e"/"4e"
  material: string[], // "cotton"|"leather"|"wool"|"metal"|"plastic"|"wood"|"glass"|…
  count:  null | { value: 6, unit: "pack"|"pair"|"piece" },
  gender: null | "men"|"women"|"boys"|"girls"|"kids"|"unisex",
  age:    null | { years: 8 }   // "for my son, 8 years old" — parsed, not special-cased
}
```

#### B.2.2 Normalization rules

1. **Numbers are numbers.** Parse `10`, `10.5`, `1/2`, `1-1/4`, `10-13`,
   `4x8`, `4 by 8`, `4 ft x 8 ft` into numeric values *before* any word
   matching. Fractions: `1/2` → 0.5; "half inch" → `{num:1, den:2,
   unit:"in"}` → 0.5 in. Dimensions: `4x8`, `4 x 8`, `4 by 8 feet` →
   `{l:4, w:8, unit:"ft"}`. A dimension is never compared to a size number:
   "half inch drywall" (fraction 0.5 in) matches a panel whose dims are
   `1/2 in x 4 ft x 8 ft` by the *thickness* slot, not by the word "half".
   This is the general form of the Gap 5 fix — it is why "half inch
   drywall" returning 0 was a parsing failure, not a relevance failure.
2. **Ranges are intervals, matched by containment.** Query range `10-13`
   matches candidate range `10-13`, single `10`, `11`, `12`, `13`, and
   "one size". Query single `10` matches candidate range `10-13` and
   single `10`. Candidate "one size" matches any size query (+1, never a
   veto). Candidate range `6-8` vs. query `10` → no match (0 points, still
   kept — ranking only).
3. **Named sizes canonicalise.** `xs/s/m/l/xl/xxl/xxxl`, `small/medium/large`,
   `x-large/xx-large` → one token (`xl`, `xxl`, …). Case-insensitive,
   hyphen-insensitive. A bare letter `s/m/l` counts as a size **only** after
   the word "size" or inside a variant/option field — never from free title
   text (the `s` in "men's" is not a size; this keeps the existing
   `titleSizeInfo` guard, `_worker.js:1119`).
4. **Colors canonicalise to a base palette.** `navy, royal, sky, teal` →
   `blue`; `burgundy, maroon, crimson` → `red`; `charcoal, silver, slate` →
   `grey`; `cream, ivory, beige` → `white`-family (kept distinct from
   `white` for fit: family match +1, exact match +2 — see fit table).
   Multi-word colours ("navy blue") collapse to the base token.
5. **Brands are tokens, not substrings.** Brand match = whole-token equality
   after lowercasing and stripping punctuation (`"Levi's"` → `levis`).
   A brand in the query that is absent from the candidate contributes 0,
   never a veto (a Nike query may still show an Adidas result ranked lower
   — the user asked for a brand, the app must not pretend the other brand
   does not exist; if he wants brand-only, that is a filter he can ask for
   by voice, not a silent rule).
6. **Widths** (`narrow/regular/wide/extra-wide`, shoe widths `2e/4e/d/b`)
   and **materials** (`cotton, leather, wool, denim, metal, wood, plastic,
   glass, ceramic, paper`) come from one table each, matched as whole
   tokens against title, `productType`, variant fields, and JSON-LD
   `material`. Same rule as brands: match adds points, absence adds 0.
7. **Counts** (`6-pack`, `pack of 6`, `7 pair`, `100 ct`) parse to
   `{value, unit}`; unit normalises (`pairs`→`pair`, `pcs`/`ct`→`piece`,
   `pk`→`pack`). Count match +1, mismatch 0 (never negative — the old
   `modifierFit` −1 for a wrong count is dropped: a 5-pack when he asked
   for a 6-pack is still the product).
8. **Gender/age** parse from the query ("for men", "women's", "for my son,
   8 years old" → `gender: "boys", age: {years: 8}`) and from candidate
   fields; opposite gender contributes 0 (the old −2 is dropped — ranking
   only, per the Job 8 soft rule, applied uniformly to every attribute).
9. **Where attributes come from, in priority order:** (a) structured feed
   fields — `productType`, variant/option fields (Shopify `options`,
   CJ `productType`), JSON-LD `size`/`color`/`material`/`width`; (b) title
   text, parsed by the same grammars; (c) nothing — absent key, 0 points.
   The query side and the candidate side call the **same** grammar
   functions; there is no separate "query parser" and "title parser" to
   drift apart (today's `extractModifiers` vs. `titleSizeInfo` drift is
   exactly how "size 10" broke).

#### B.2.3 Attribute fit — the only scoring table (ranking only, 0–10)

| Attribute | Match | Points |
|---|---|---|
| size (number/range/one-size) | candidate size contains query size | +3 |
| dims / fraction | thickness or dimensions match | +3 |
| color | exact base colour | +2; same family | +1 |
| brand | equal token | +2 |
| material | any shared material | +1 |
| width | equal | +1 |
| count | equal value+unit | +1 |
| gender/age | compatible (incl. unisex, kids→boys/girls) | +1 |
| **Total cap** | | **10** |

Mismatch on any row = 0. Nothing here can reject a candidate. `attributeFit`
is the `+0..+10` term in §B.1.2 step 4, and it replaces `modifierFit()` /
`fitScore()`'s modifier part (colour mismatch keeps its existing −1 in
`fitScore` only until the new sort is proven — see §D.1 step 4 — then the
colour term moves into this table and the −1 goes away).

#### B.2.4 Worked examples (five, across different item kinds — none of them socks-only)

1. **"men's socks size 10"** → query: `{gender: "men", size: {kind:"number", value:10}}`.
   Candidate A (feed row, Bombas-style): `productType: "Socks"`, variant
   `Size: "10-13"` → size range contains 10 → +3; gender men → +1; category
   Socks +50; title "Men's Crew Socks" +25 → 79 → verdict 1, top of list.
   Candidate B: title "Blaklader 92110000 Beanie … (9211 0000 4209
   onesize)" → category "Headwear" contradicts (−50); title: "socks" absent
   → 0 title points; the substring "10" inside SKU `92110000` **never
   matches**, because sizes are parsed numbers, not substrings → R1 → 0.
   The old failure (8 junk beanies) is impossible: the SKU digits are not a
   size and the category contradicts.
2. **"half inch drywall"** → query: `{fraction: {num:1, den:2, unit:"in"}}`.
   Candidate: USG Sheetrock panel, JSON-LD `size: "1/2 in x 4 ft x 8 ft"` →
   dims parse to thickness 0.5 in → +3; category "Drywall Panels" +50;
   title "USG Sheetrock UltraLight Panels 1/2 in. x 4 ft. x 8 ft." +25 →
   78 → verdict 1. The old failure (0 results, then accessories) is gone:
   "half inch" is a number (0.5), not a word the title must contain.
3. **"red leather boots wide"** → query: `{color: ["red"], material: ["leather"], width: "wide"}`.
   Candidate: title "Women's Wide Calf Leather Boots Burgundy", variant
   `Width: Wide`, JSON-LD `material: "Leather"` → colour "burgundy"→`red`
   exact base +2; leather +1; wide +1; category "Boots" +50; title +25 →
   79 → verdict 1. A black leather boot in narrow scores 50+25+1+0+0 = 76
   → still verdict 1, ranked below. Nothing is dropped for being the
   wrong colour.
4. **"baby bottles 8oz"** → query: `{size: {kind:"number", value:8, unit:"oz"}}`.
   Candidate: Lansinoh "Breastfeeding Bottles 8oz", category "Baby > Feeding
   > Bottles" +50; title "bottles" +25; size 8 oz → +3 → 78 → verdict 1.
   Candidate: "Baby Bottle Warmer" → category contradicts −50 → 0.
   The "8oz" is a *capacity* size, not a clothing size — the normalizer
   treats a bare number+unit (`oz`, `ml`, `lb`, `kg`, `ct`) as a size token
   with its unit attached, so 8 oz never matches a size-8 shoe.
5. **"black t-shirt xl for women"** → query: `{color:["black"], size:{kind:"name",value:"xl"}, gender:"women"}`.
   Candidate: title "Women's Classic Tee Black XL", variant `Size: XL`,
   `Color: Black` → +2 colour, +3 size, +1 gender; category "T-Shirts"
   +50; title +25 → 81 → verdict 2. Candidate: "Men's Black T-Shirt L" →
   50+25+2+0+0 = 77 → verdict 1, ranked below — present, not hidden.

### B.3 Singular/plural + word-boundary matching, and category-aware scoring

**Module:** `site/attributes.js` (`normalizeWord`, `tokenize`,
`matchTokens`); consumed by `searchcore.js` and by the fixed feed search
(`feedreader.js` is **not** edited — the new feed search lives in
`searchcore.js: searchFeedCandidates()` and `feedSearch` calls it; see §D.1).

1. **Tokenize on word boundaries, always.** Text is lowercased, split on
   non-alphanumeric characters, and matched as **whole tokens**. There is no
   `indexOf(word)` fallback anywhere in the new code — the fallback is what
   made "size" match "onesize" and "10" match `92110000`. SKU/model strings
   are tokenised too (`92110000` is one token, `9211` and `0000` are tokens
   only when separated by a space or hyphen in the source).
2. **Singular/plural is a stem rule, not a word list.** `normalizeWord(w)`:
   `ies` → `y` (`bras`→`bra` is handled by the `s`-rule below, `babies`→`baby`),
   `ses/xes/ches/shes` → strip `es`, trailing `s` → strip (`bras`→`bra`,
   `bottles`→`bottle`, `shoes`→`shoe`, `dresses`→`dress`). Two tokens match
   when their normalised forms are equal. This is the same rule the 509
   harness already uses for its own singular/plural variants
   (`tests/harness-509.mjs`, `singular()`/`plural()` helpers) — the new code
   adopts the harness's rule so the harness and the product agree.
   Irregular plurals (`men`/`women`, `children`, `feet`/`foot`) are the only
   table, and it is a *stem* table, not a product table: `men`↔`man`,
   `women`↔`woman`, `children`↔`child`, `feet`↔`foot`, `teeth`↔`tooth`.
   No product words in any table.
3. **Category-aware scoring (the replacement for title-only scoring).**
   The category vocabulary is a small tree, built once in `site/plans.js`
   (§B.4) from the *feed data itself* (distinct `productType` /
   `googleProductCategory` values, normalised) plus the existing
   `CATEGORIES` structure in `_worker.js` as a seed — **not** from a
   hand-written per-item list. Each node has: `id` (e.g. `bras`),
   `names` (e.g. `["bra", "bras", "brassiere"]` — synonyms of the *category
   name*, shared with the query side), `parent` (e.g. `underwear`), and
   `keywords` (words that imply the node when they appear in a title,
   e.g. `breastfeeding, nursing, infant` → `baby-feeding`).
   Scoring (§B.1.2 step 1) compares the candidate's category path against
   the query's resolved node: same node +50, ancestor/descendant +50
   (a "Baby Bottles" row *is* a "baby-feeding" answer), sibling/other node
   −50, no category 0. Title evidence is then scored *within* that frame:
   a head-token hit is worth +25 only when the category does not
   contradict; when there is no category, the Tier 2 bar (§B.1.5) applies.
   This is what fixes the Allbirds case: query "shoes" resolves to node
   `shoes`; the Allbirds row `productType: "Shoes"`, title "Wool Runner"
   → category +50, title "runner" is a *keyword* of the shoes node (+5) →
   55 → verdict 1. The title never says "shoes" and the product is found.
4. **Feed search uses the same verdict.** `searchFeedCandidates(query,
   products)` in `searchcore.js` replaces `searchFeedItems` + the
   `relevant()` filter in `feedSearch()`: each feed row → `toCandidate()` →
   `verdictFor()` → filter + sort. The old `feedScore` substring scorer is
   not called by the new path. (The pilot's 1–4 ms index search time is the
   benchmark: the new verdict must stay in that range for a 250-row feed —
   see §B.7.)

### B.4 Country routing — delete the short-circuit, route by shopper country

**Delete `_worker.js:631`.** No replacement short-circuit. The plan table
(`site/plans.js`) owns routing:

```js
// site/plans.js
export const PLAN_TABLE = {
  US: { deep: ["walmart.com","target.com","amazon.com","bestbuy.com","wayfair.com"],
        fast: { delivery: [...5], pickup: [...5] }, open: true },
  GB: { deep: ["amazon.co.uk","argos.co.uk","tesco.com","sainsburys.co.uk","asda.com"],
        fast: {...}, open: true },
  IL: { deep: ["amazon.com","ebay.com","aliexpress.com","ksp.co.il","zap.co.il"],
        fast: {...}, open: true },
  CA: { deep: ["amazon.ca","walmart.ca","canadiantire.ca","bestbuy.ca","loblaws.ca"], open: true },
  // … one entry per country the user has shoppers in; see below for how it grows
  DEFAULT: { deep: [], open: true },   // any country with no entry: open-web only, NEVER empty
};
export function planForCountry(countryCode, namedStores, fast) {
  const entry = PLAN_TABLE[countryCode] || PLAN_TABLE.DEFAULT;
  // named stores (user said "check Menards") always win over the table;
  // partner stores (B.5) are merged into `deep` before the open leg.
  return { deep: [...(namedStores || entry.deep)], open: entry.open };
}
```

Rules:

- **The table is data, not code paths.** Adding a country = adding one
  table entry (domain list + currency + language hint). No `if (country ===
  'IL')` branches anywhere in `_worker.js` or `searchcore.js`.
- **How the table gets country-specific stores:** (1) seed from the
  partnered stores themselves — every CJ/Rakuten partner row carries a
  country/market (CJ advertiser data; Rakuten advertiser list), so the
  loader agent can generate `PLAN_TABLE` entries from the partner list it
  already owns; (2) the top-100-stores research list (Dec 8, 23:53 note)
  supplies the big non-partner stores per country; (3) the user adds a
  store by naming it once ("check Menards" already works via `q.stores` —
  that path is unchanged and always wins over the table).
- **A country with no partnered stores still searches — never returns
  nothing.** `PLAN_TABLE.DEFAULT` = open-web legs only (`{big: true}`,
  the same single leg the old short-circuit returned) **plus** the feed
  index (which is country-agnostic: a feed row is a product with a link,
  and the price is re-checked live in the shopper's currency). The response
  carries `country_routed: <code>` and `plan_note: "open-web only for <code>
  — no partnered stores yet"` so the gap is visible, not silent. The
  nearby-stores path (`nearbyPrompt`, `_worker.js:1640-1659`) already takes
  `q.country` and is unchanged.
- **Currency:** the shopper's country sets the *display* currency for
  `price_text` only when the source states it; prices are never converted
  by the app (no invented exchange rates — a price in GBP stays GBP until a
  real conversion source exists; that is an open question in §E).
- **Language:** the query language is already detected upstream (`intent.js`
  routing); the plan table carries a `lang` hint per country so the deep
  prompts can ask in the shopper's language. No per-language word lists:
  the normalizer (§B.2) works on tokens, and the category vocabulary (§B.3)
  gains a `names` entry per language only when a feed in that language
  supplies it.

### B.5 Partnered-store routing + affiliate links

- **Routing:** `searchPlan()` (patched per §D.1 step 1) builds its deep legs
  from `planForCountry(country)` **merged with the partner list**: the
  loader agent owns a partner table (CJ 182 partners / 318 feeds, Rakuten
  ~19 partners, ORO 4 — counts from the Dec 8 notes; the loader owns the
  exact current list) in the shape `{ domain, network, feedId, country }`.
  `plans.js: partnerLegsFor(queryAttrs, country, limit)` picks the partner
  domains whose feed categories overlap the query's category node (e.g. a
  "bras" query routes to ThirdLove/HerRoom-type partners first — the user's
  rule "scan affiliate stores FIRST"), capped so the total deep legs stay
  within the CPU budget (§B.7). The open-web leg stays last as the fallback.
  Partner legs are *feed-index* legs first (free, 1–4 ms, §B.1) and *deep
  web-search* legs only for partners with no loaded feed — the feed index is
  the cheap path, the web search is the expensive fallback, and the plan
  says which one each leg is.
- **Affiliate-tagged links — the gap, stated plainly:** today there is
  **no tagging path for CJ, Rakuten, Impact, or Awin** anywhere in the
  code (§A.2.4). The only tagging that exists is Walmart's
  `productTrackingUrl` (§A.1). This design does **not** invent tracking
  parameters. The rule for the new code:
  - `SearchCandidate.affiliateUrl` is set **only** when the source itself
    supplied a tracking URL: a feed row's `link` field **if** that feed's
    documentation says the field is the tracking link (to be verified per
    network — see §E), or the Walmart `productTrackingUrl`.
  - When `affiliateUrl` is present, the product's displayed `url` **is**
    the `affiliateUrl` (the app opens the store through the tracking link,
    as it already does for Walmart at `_worker.js:698`).
  - When it is absent, `url` is the plain store URL and `affiliateUrl` is
    `null` — the result is still shown (a sale with no commission beats no
    sale), and the response stats count it (`stats.untagged_partner: n`) so
    the revenue gap stays visible.
  - `canonUrl()` must **stop stripping** any parameter that a network's
    tracking uses. Until each network's parameter names are confirmed from
    that network's own docs, the safe change is: strip only the parameters
    that are *known* non-tracking (`utm_source/medium/campaign` stay
    stripped — they are analytics, not commission) and **preserve**
    `ref/aref/athbdg` and any `pid/clickid/cj*` style parameter until the
    tagging spec lands. The exact preserve-list is a one-line change in
    `plans.js` (`PRESERVE_PARAMS`), owned by whoever lands the tagging spec.
  - The tagging spec itself (CJ click-URL format, Rakuten link syntax,
    Impact/Awin equivalents) is **not** settled by this design — it needs
    the network docs + one verified live click per network (§E). Nothing in
    the new core may fabricate a `pid`, a `clickId`, or a tracking domain.

### B.6 Partial-cache rule — background fill failure deletes the partial

Replace the silent `catch (e) {}` in the background fill
(`_worker.js:1611-1626`) with:

```js
ctx.waitUntil((async () => {
  try {
    const full = await web.finish(true);
    const out2 = await processSearchResults(env, full, wm, q, L);
    await store(env).put(ck, JSON.stringify(fullRes...), { expirationTtl: L.searchCacheS });
    await settle(...);
  } catch (e) {
    // NEW: a dead background fill must not leave the partial behind.
    // Delete the entry so the next identical search goes live instead of
    // re-serving a 1-result partial for up to 300 s.
    try { await store(env).delete(ck); } catch (_) {}
    // Also record the failure where the existing client-fail table can see it
    // (same shape as clientFail, _worker.js:148-166), so the next diagnosis
    // has a count instead of a guess.
  }
})());
```

Notes: the delete is a D1 `DELETE` on the same `kv` table `store()` uses
(`_worker.js:47-58` — `store(env)` exposes `.put/.get`; add a `.delete(k)`
that runs `DELETE FROM kv WHERE k = ?`). The partial is still written at
1610 (the phone needs *something* to speak), but its lifetime is now
"until the fill lands or fails", not "300 s regardless". If the fill fails
because of a CPU kill (1102), the delete itself runs in a *fresh*
`waitUntil` — it is a single D1 statement, not a re-run of the pipeline, so
it cannot 1102 the same way. Edge case: if the delete also fails, the
partial still expires at its 300 s TTL — the old behaviour is the fallback,
not the design.

### B.7 CPU budget — a hard per-search ceiling so "men's socks size 10" cannot 1102 again

Ceiling (enforced in `searchcore.js`, measured in `processSearchResults`):

| Budget | Number | Enforced by |
|---|---|---|
| Max candidates scored per search (all sources, all passes) | **400** | `scoreCandidates` stops after 400; the rest are dropped *before* verdict, counted in `stats.over_budget_dropped` |
| Max candidates sent to `enrich()` (page reads) | **24** (`maxResults + 4`, unchanged) | existing slice at `_worker.js:1501` |
| Max `verdictFor()` wall-time per search | **1,500 ms** (measured with `Date.now()` around the scoring loop) | if the loop exceeds it, stop scoring, keep what is scored, set `stats.verdict_timeout: true` |
| Max deep-search legs per search | **6** (5 store legs + 1 open leg, as today) | `planForCountry` caps the merged partner+default list at 5 deep legs |
| Max total wall-time for the partial answer | **20,000 ms** (`firstResultsCapMs`, unchanged) | `collectTimed` (unchanged) |
| Max wave-2 legs | **5**, background only, only when first round < 12 raw items | existing `thinWaveMin` gate (unchanged) |

How it is enforced: `scoreCandidates(candidates, queryAttrs, budget)` takes
`{ maxCandidates: 400, maxMs: 1500 }` and **checks the clock every 32
candidates** (`Date.now()` is cheap; per-candidate checks would cost more
than they save). On breach it returns `{ scored, stopped: "count"|"time" }`
and the pipeline continues with what was scored — a partial answer with a
`stats` flag, never a worker kill. The budget is *also* the reason the
double pipeline goes away: the background fill re-scores only new candidates
(§B.1.4), so the per-search total stays under 400 even with wave 2.

How it is measured: every search response (debug mode) carries
`stats.verdict_ms`, `stats.verdict_n`, `stats.over_budget_dropped`,
`stats.verdict_timeout`. The new test suite (§C.1) asserts
`verdict_ms < 1500` for a 400-candidate list and `verdict_ms < 50` for a
250-row feed (the pilot's 1–4 ms is the benchmark for feed-only scoring;
the verdict does more work than `feedScore`, so 50 ms is the honest
ceiling, not 4 ms). The 1102 reproduction test (§C.2) runs the full
`processSearchResults` path on a 400-candidate "men's socks size 10" input
and asserts it returns instead of throwing.

---

## C. Test plan

### C.1 New test suites (all new files under `tests/`, none touching the 509 harness)

| Suite file | What it proves |
|---|---|
| `tests/test-searchcore-verdict.mjs` | Verdict correctness: the 10 junk titles → verdict 0; Lansinoh → ≥1; the Allbirds "Runner" → ≥1; the 52-shoe category case; Tier 2 weak-flag behaviour; Tier 3 empty-title drop. Runs in plain Node, imports only `site/searchcore.js` + `site/attributes.js`. No network, no Worker. |
| `tests/test-attributes.mjs` | Normalizer: every rule in §B.2.2 with inputs/outputs, incl. fractions (`1/2`, `half inch`), dimensions (`4x8`, `4 by 8 feet`), ranges (`10-13`), named sizes (`xl`), colours (`navy`→`blue`, `burgundy`→`red`), widths (`2e`→`wide`), materials, counts (`pack of 6`), gender/age (`for my son, 8 years old`). Query-side and candidate-side parse must agree (same function, both sides). |
| `tests/test-searchcore-plural.mjs` | Singular/plural + word-boundary: "bras"↔"bra", "bottles"↔"bottle", "shoes"↔"shoe"; "size" must NOT match "onesize"; "10" must NOT match `92110000` / `9211 0000`; "bra" must NOT match "library" (boundary). |
| `tests/test-searchcore-feed.mjs` | Feed path end-to-end offline: loads `tests/feed-batches/batch-1-feeds.json` (10,179 rows) + the three CJ merged files (10,793 rows) + the pilot files, runs the §C.2 query set through `searchFeedCandidates`, asserts counts/junk/timing. This is the suite that proves the 118-ThirdLove-bras and 52-Allbirds-shoes gaps are closed. |
| `tests/test-searchcore-budget.mjs` | CPU budget: 400-candidate "men's socks size 10" input scores in < 1,500 ms; `verdictFor` is called exactly once per candidate (counted with a wrapper); sort never calls the verdict; the 1102 reproduction (full `processSearchResults` path on the same input) returns a response instead of throwing. |
| `tests/test-searchcore-country.mjs` | Country routing: `planForCountry("US"|"GB"|"IL"|"CA"|"XX")` returns the right legs; `XX` (unknown) returns open-web-only + feed, never empty; the old line-631 short-circuit is gone (assert `searchPlan` for a non-US query returns > 1 leg). |
| `tests/test-searchcore-cache.mjs` | Partial-cache rule: simulate a background-fill failure and assert the cache entry is deleted (mock `store()` with a `Map` + `delete`); simulate success and assert the full result overwrites the partial. |
| `tests/test-searchcore-partners.mjs` | Partner routing: a "bras" query routes partner legs before non-partner legs; `affiliateUrl` is set only when the source supplied a tracking URL; no invented `pid`/`clickId` appears in any emitted URL (assert against a denylist of fabricated parameter names); `canonUrl` preserves the `PRESERVE_PARAMS` list. |

**Gates for landing the new core:** all 8 suites green; 509 harness still
496/509 with the same 13 Section C failures (run `node tests/harness-509.mjs`
before and after — the new core must not change Section A outcomes for the
cases Section A tests, or the change must be listed explicitly and approved);
no suite may take > 30 s total; no suite may touch the network.

### C.2 Before/after query set (live-path expectations are for the *test copy* search, run offline against saved feeds + the existing web path where noted)

| Query | Before (measured Dec 8) | After — what "good" looks like |
|---|---|---|
| baby bottles | 12 live (5 junk: warmer, sterilizer, candy, brush…); feed: 4, 1 junk | Feed: ≥ 10 real bottles, **0 junk in the top 8** (warmer/sterilizer/candy/brush all verdict 0). Live: junk gone from the top results; Comotomo + Lansinoh present. |
| bras | 17 live (~8 junk: frypan, CD, organizers); feed: 1 of 118 real found | Feed: **≥ 100 of the 118 real ThirdLove bras findable** (top 8 all real bras). Live: 0 frypan/CD/organizer in the top results. |
| men's socks size 10 | 1 cached result; fresh search **HTTP 503 / 1102 twice** | **No crash, no 503.** Fresh search returns in < 25 s; feed path: ≥ 5 real size-10 socks, 0 beanies/laces (SKU `92110000` never matches). |
| drywall screws | 14 live, all real (best of the four) | Stays ≥ 14, all real; no regression. Feed path: screws from Toolnut + CJ rows, 0 wrong tools. |
| half inch drywall | 0 live, then accessories-not-panels | Panels present: USG Sheetrock 1/2 in. panels in the top results (thickness 0.5 in matched structurally). |
| **non-US: "baby bottles" from the UK** (country GB, or "running shoes" from Israel, country IL) | 1 open-web call, no deep legs, no partner legs | > 1 leg in the plan; GB/IL partner or country stores in the legs; results returned (never empty); `country_routed` present in the response. |
| shoes (feed) | 0 from Allbirds (52 "Runner" products missed) | Feed: ≥ 40 of the 52 Allbirds Runners found for "shoes". |

"Good" in one line per query: **counts up or held, junk = 0 in the top
results, no crash, timing within the §B.7 ceilings.** Any result that is
"better but still junky" is a fail — the bar is the Amazon/Google bar the
user named, not "fewer junk than yesterday".

### C.3 Regression gates (must all hold before the flip in §D.1 step 5)

1. `node tests/harness-509.mjs` → 496/509, failures exactly
   C18, C19, C20, C21, C27, C28, C61, C62, C63, C64, C71, C72, C78.
2. `node tests/test-wide-search.mjs` (Job 9 suite, 50 cases) → still green.
3. All 8 new suites (§C.1) green.
4. Feed pilot numbers reproduced or beaten: index search ≤ 50 ms per query
   on the 1,265-row pilot set; price recheck still works (live price, never
   stored).
5. No new network calls in any test; no credentials in any test file.

---

## D. Integration plan

**Sequencing rule: nothing in this section is applied until the running
feed-loader agent reports done.** The loader owns `site/feedindex.js`,
`site/feedreader.js`, `tests/feed-batches/`, `tests/*merge*.mjs`,
`tests/*pull*.mjs`, and `ain-shop-shared/web/` — this design's new files
cannot collide with it, but the *patch points* below touch `_worker.js`,
which the loader may also be reading. Wait for its report, then apply.

### D.1 Minimal patch points into the test copy's `_worker.js` (in order)

1. **Imports (top of file, after line 3).**
   Add: `import { scoreCandidates, sortCandidates, filterCandidates, toCandidate } from './searchcore.js';`
   and `import { parseQueryAttrs } from './attributes.js';`
   and `import { planForCountry } from './plans.js';`
   No existing import is changed.
2. **`searchPlan(q)` (629-640) — delete the short-circuit, use the table.**
   Delete line 631 (`if (q.country && q.country !== 'US') return [{ big: true }];`).
   Replace the plan construction (630-638) with:
   `const base = planForCountry(q.country || 'US', named, q.fast);`
   then the existing deep-leg mapping over `base.deep`, then the open leg.
   The `named` (user-named stores) handling stays exactly as it is.
   **This is the only change to `searchPlan`.**
3. **`enrich()` (1448-1484) — keep the structured evidence.**
   After line 1477 (the `['rating', …].forEach` copy), add copying
   `category, gtin, sku, attrs` from `d` onto `q` when present.
   In `parseGeneric()` (504-525), add: `out.category` (JSON-LD `category`
   field), `out.gtin` (`gtin13 || gtin8 || gtin || mpn`), and
   `out.attrs = parseCandidateAttrs({ title: out.title, specs: out.specs })`
   — the specs strings `parseGeneric` already builds (line 521) become the
   input to the normalizer instead of being discarded.
   No new fetch, no new timeout, no change to the `mapLimit(list, 4, …)`
   concurrency.
4. **`processSearchResults()` (1495-1541) — swap the filter/sort, keep the rest.**
   Replace lines 1531-1534 (`filterSearchResults` + `sortSearchResults`)
   with:
   ```js
   const queryAttrs = parseQueryAttrs(q.query);
   const cands = list.map(p => toCandidate(p));
   scoreCandidates(cands, queryAttrs);          // once per candidate
   list = sortCandidates(filterCandidates(cands)).map(c => c.product);
   ```
   Replace the `q.fast` re-sort (1538-1540) with a numbers-only re-sort over
   the already-scored candidates (delivery-speed term added to the stored
   score, no `relevanceScore` call). Everything else in the function —
   dedup, `enrich()`, price limits, slicing — is unchanged.
   `filterSearchResults` / `sortSearchResults` / `relevant()` /
   `relevanceScore()` stay defined in the file (the 509 harness imports
   them) but are no longer called by the search path.
5. **`shopSearch()` (1542-1636) — the cache rule + the flip.**
   Replace the silent `catch (e) {}` in the background fill (1625) with the
   delete-on-failure in §B.6, and add a `delete(k)` method to `store()`
   (47-58). Then, and only then, flip step 4 on. The flip is one commit,
   with the 509 + wide-search + 8 new suites green before it and after it.
6. **`feedSearch()` (1663-1682) — use the new feed verdict.**
   Replace `searchFeedItems(query, products, 24)` + the `relevant()` filter
   + `sortSearchResults` (1679-1681) with `searchFeedCandidates(query,
   products)` from `searchcore.js`. The endpoint's request shape and
   response shape are unchanged.
7. **`canonUrl()` (591-597) — stop stripping possible tracking params.**
   Change line 595 to delete only `utm_source, utm_medium, utm_campaign`
   and to preserve the `PRESERVE_PARAMS` list from `plans.js`
   (`ref, aref, athbdg` + per-network params once the §E tagging spec
   lands). One line, no other change.

### D.2 Fallback — test the new core standalone WITHOUT touching `_worker.js` at all

If the loader is still running, or the `_worker.js` patch is not approved,
the new core is still fully testable:

```bash
# from the test-copy root; no Worker, no network, no _worker.js import
node tests/test-searchcore-feed.mjs      # feed path vs. saved feeds (C.2 table)
node tests/test-searchcore-verdict.mjs   # the 10 junk + Lansinoh + Allbirds
node tests/test-searchcore-budget.mjs    # 400-candidate ceiling + 1102 repro
node tests/test-attributes.mjs           # the normalizer, both sides
```

The standalone harness (`tests/searchcore-test-harness.mjs`) loads the saved
feed files directly (`tests/feed-batches/batch-1-feeds.json`, the three CJ
merged files, `/tmp/feed-pilot/*.json`), builds `SearchCandidate`s with
`toCandidate()`, scores them with `scoreCandidates()`, and prints the
before/after table from §C.2 — feed rows scored by the *old* path
(`searchFeedItems` + `relevant()`, imported from `feedreader.js` /
`_worker.js` for comparison only) next to the *new* path, same inputs.
That comparison is the evidence the user asked for ("before you apply it,
tell me what you find") and it requires zero changes to any existing file.

---

## E. Risks and open questions

### E.1 Things this design cannot settle from the code

1. **Affiliate tagging (the biggest gap).** There is no CJ/Rakuten/Impact/
   Awin tagging path in the code, and the feed rows' `link` field is
   ambiguous: CJ's `shoppingProducts.link` may already be a tracking link
   or a plain product URL — the code never says, and no sample was verified
   against CJ's docs. **Needed:** the click-URL format per network from
   that network's own publisher docs, plus one verified live click per
   network (does the click register in the dashboard?). Until then, §B.5's
   rule stands: never invent a parameter.
2. **Whether JSON-LD `category` is present on real store pages.** `parseGeneric`
   already fetches JSON-LD (504-525), but it never reads `category`, and no
   store page in the test data was checked for a `category` field. If most
   stores omit it, Tier 1 coverage for web results will be lower than
   assumed and Tier 2 (§B.1.5) will carry more weight. **Needed:** run
   `parseGeneric` over 20 saved store pages (the `enrich()` path already
   fetches them) and count how many yield a category.
3. **Why "size 10" 1102s and plain "men's socks" does not.** The timing
   run (§A.2.1) proves the pipeline is slow enough to 1102 on *any*
   120-item list, but it does not prove the size-10-specific trigger. The
   leading hypothesis (soft size words → more survivors → bigger list →
   more page fetches + wave 2) is unproven. **Needed:** a debug-mode live
   search of both queries with `stats` on (counts at each pipeline stage),
   or the question stays open. The §B.7 ceiling makes the answer
   non-blocking: the search cannot 1102 either way.
4. **The CJ merged-file counts.** Raw EE 6,338 → merged 4,875 → shared
   index 4,722. The 1,463-row raw→merged drop and the 153-row merged→index
   drop are unexplained in any file. The loader agent owns the merge; ask
   it what was dropped (duplicates? no price? no title?) before treating
   any count as the count of record.
5. **Cloudflare CPU vs. Node CPU.** The 1,766 ms/pass measurement is Node
   on this VM, not Workers. The ceiling (§B.7) is set in wall-clock
   milliseconds measured *inside* the Worker, so it self-calibrates — but
   the first live measurement of `stats.verdict_ms` may show the ceiling
   needs retuning (up or down). That is expected, not a failure.
6. **GTIN availability.** The merged CJ files carry no GTIN (§A.3). The
   design uses GTIN only as a join key and a +30 bonus, so a missing GTIN
   degrades gracefully — but the cross-store dedup ("same screws at two
   stores = one identity") will be weaker until the merge preserves GTIN.
   The raw CJ parts *do* have the fields; the fix is in the merge, owned
   by the loader.

### E.2 What this design does NOT fix (honest list)

- **It does not make search faster in wall-clock seconds.** The deep legs
  are still 5 model web-searches at ~15–25 s; the ack line ("Looking for…")
  is unchanged. The ceiling stops the *crash*; it does not shorten the
  wait. Real speed needs fewer/cheaper legs (the feed index *is* the cheap
  leg — 1–4 ms — but only for products whose feeds are loaded).
- **It does not add any store.** Partner routing (§B.5) only routes to
  partners whose feeds the loader has actually loaded. 182 CJ partners with
  no loaded feed are still just names in a table. The "hundreds of results"
  the user asked for (Dec 8, 16:37) needs the feeds loaded *and* the
  `maxResults: 20` cap revisited — the cap is deliberately untouched here.
- **It does not fix the multi-item problem** (scissors + peeler + belt in
  one request) or the ask-to-identify flow — those are separate jobs
  (Jobs 4–8) with their own code paths (`aiTurn`, identify). This design
  only fixes *one item's* search.
- **It does not fix the 13 Section C harness failures.** They are intent
  issues (`C18–C28`, `C61–C64`, `C71–C72`, `C78`), untouched by this
  rewrite, and they stay failing by design until someone owns intent.
- **It does not settle the legality question for feed use at scale.**
  The Dec 8 pilot note's practical guidance (facts only, respect
  robots.txt/terms, never defeat a 429/403, re-check price live) is carried
  forward unchanged; a lawyer check before copying at scale is still the
  standing advice, not something this design can replace.
- **It does not verify the live site.** Everything here was verified in the
  test copy and in Node. Live behaviour (deploy 9bd89436, Job 9) is quoted
  from the Dec 8 notes, not re-measured.

### E.3 Risks in the design itself

- **The category vocabulary is the new single point of failure.** If the
  vocabulary is wrong (e.g. "Runner" not listed as a shoes keyword), the
  Allbirds fix does not work. Mitigation: the vocabulary is generated from
  the feed data (distinct `productType` values) and the §C.1 feed suite
  measures it per store — a missing keyword shows up as a countable miss,
  not a silent one.
- **Tier 2's salvage rule (§B.1.5) can re-admit junk.** A title-only
  "Baby Bottle Warmer" with no category scores 25 and has no
  category-vocabulary word, so it is rejected — but a title-only "Baby
  Bottle Brush Set" whose title contains "cleaning" (a vocabulary word for
  some other node) could be salvaged. Mitigation: the `title_only_weak`
  stat makes the rate visible, and the suite asserts it stays at 0 for the
  10 known junk titles.
- **Deleting the partial on fill failure (§B.6) can cause a repeat live
  search — i.e. a second charge (~18–35c) for the same query.** That is the
  intended trade: one more paid search beats serving a wrong 1-result
  answer for 300 s. If the user would rather keep the partial, the delete
  is a one-line revert.
- **The 400-candidate ceiling drops candidates silently-ish.** Dropped
  candidates are counted (`stats.over_budget_dropped`) but the user never
  hears the count. If the feed index grows to tens of thousands of rows,
  the ceiling must be paired with a pre-filter (category-node pruning
  *before* scoring — a one-line change in `searchFeedCandidates`, noted
  here so it is not forgotten).
