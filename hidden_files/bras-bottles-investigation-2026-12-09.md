# Bras / baby-bottles investigation — Dec 9, 2026 (~08:11–08:40 EST)

## Live reproduction (ain-shop.natimedwed.workers.dev, deploy 6827da78)

- `bras` NORMAL: HTTP 200 in 2.0s, `from_memory=true source=month_memory total=25 n=11` —
  10 of 11 junk: BRA frypan, drawer organizer, 8× Brass EE items (wine cooler,
  ottoman, speakers, fridge, microwave, range). Only #11 a real bra.
- `bras` FRESH: total=0 in 65.3s.
- `baby bottles` FRESH: total=1 (Tommee Tippee bottle set only) in 61.7s.
- `baby bottles` GB FRESH: total=0 in 46.1s.

## Root cause (general, not per-item) — THREE defects, one rule

The rewrite decides identity from structured category evidence (Tier 1).
The live web path usually has NO category, so everything falls to Tier 2 —
and Tier 2's 40-point bar is mathematically unreachable for short queries
with no measurement: 1-word query max 25 (head only), 2-word max 35.
The design doc itself admits this ("It cannot fire for a query with no
measurement ('baby bottles', 'bras', 'drywall screws')") — it assumed
category evidence would always be there. It isn't on the web path.
That is why socks size 10 / drywall screws / half-inch drywall work
(they carry measurements → corroboration fires) and bras / baby bottles
don't. Suspect (b) CONFIRMED.

1. **Tier 2 bar unreachable** (fresh path → 0): real title-only bras score
   25, real bottles 31 — both `title-only:below-bar`. Probed offline:
   every real title-only bra/bottle rejected; every junk title also
   rejected. Fresh path returns ~nothing for any short measurement-less query.
2. **Tier 1 ancestor pass ignores the head noun**: `categoryScoreFor`
   gave +50 for a BROAD (ancestor/cousin) category on mere head-token
   presence. Probed: "Baby Bottle Warmer 8oz" + cat "Baby > Feeding" →
   verdict 2, score 81. An accessory takes the +50 precisely because it
   mentions the product.
3. **Old filter still serves junk on cache/memory/feed paths**: `relevant()`
   fuzzy prefix-matches "bra"→"brass" (probed: OLD relevant=true for the
   Brass fridge, the frypan, the organizer, the CD, the candy, the warmer).
   `longServe`, month-memory and `feedItemsLive` all used it — so the
   Dec-8 junk answer stayed in year-long memory and was re-served.
   Suspect (a) CONFIRMED, at the old-filter level and at feed ranking:
   `feedScore` did raw substring matching, so `searchFeedItems("bras")`
   returned 6 Brass items as the top feed matches.

## The fix (ONE general rule, test copy only — NOT live, NOT pushed)

"The title's head noun is the identity, in every path."

- `site/searchcore.js` — Tier 2: new `title-only:head-confirmed` pass:
  head noun confirms the product (headOk) + literal head word in title
  (rawHeadHit — keeps the "G-Shock Power Trainer" guard) + every query
  content word present + no bracketed qualifier in the title
  ("SIM (BRA)", "Bras [CD]" still need category/measurement evidence).
  `titleHeadNoun` now strips trailing parenthesised/bracketed groups and
  trailing " - ..." variant suffixes ("... Sock - Natural Black" →
  "sock", "... Sock - Ochre (Blizzard Sole)" → "sock").
- `site/plans.js` — `categoryScoreFor`: ancestor/cousin branches now
  require headOk (head noun), not headHit (token presence).
- `site/feedreader.js` — `feedScore`: whole-word normalised token match,
  never substring ("bras" no longer matches "brass").
- `site/_worker.js` — new `filterWithCore()` (new core, falls back to old
  filter with a console.error if scoring throws); the three legacy call
  sites (longServe, month-memory, feedItemsLive) use it; served `total`
  is now the filtered list length, not the remembered count.

Changed files (test copy ONLY):
- `files/ain-shop-v30-fixed-test/site/searchcore.js` (+head-confirmed rule,
  head-noun suffix stripping, otherTotal, headOk call sites)
- `files/ain-shop-v30-fixed-test/site/plans.js` (headOk in 2 branches)
- `files/ain-shop-v30-fixed-test/site/feedreader.js` (token feedScore)
- `files/ain-shop-v30-fixed-test/site/_worker.js` (filterWithCore + 3 sites
  + total honesty + toCandidates import)
- `files/ain-shop-v30-fixed-test/tests/test-searchcore-feed.mjs`
  (bras 40→41, socks 31→45 — see below)

Live deploy source (`files/ain-shop-shared/web/`) untouched (Dec 9 06:49).
No GitHub push, no Cloudflare deploy, no Codemagic/TestFlight touch.

## Test results (test copy, Dec 9 ~08:40 EST)

- 509 harness: **496/509**, failures exactly the 13 known Section C:
  C18, C19, C20, C21, C27, C28, C61, C62, C63, C64, C71, C72, C78.
- 8 new suites: verdict 69/69, plural 27/27, country 25/25, budget 15/15,
  cache 8/8, partners 19/19, attributes 54/54, feed 37/37.
  (One feed-suite timing check is flaky under shared-CPU load:
  "shoes feed_ms < 1500" failed twice at 1665ms/1852ms with verdict_ms
  20–21ms; passed 37/37 on the runs either side. Verdict itself is ~20ms.)
- Feed suite counts updated (both are intended improvements, proved by
  before/after diff against the live modules — no previously-passing item
  lost): bras 40→41 ("Our Best Selling Bras, 2/$99", real promo);
  socks 31→45 (14 real socks recovered incl. 11 EE crew/gallery socks;
  the 2 Allbirds heel-grip socks kept; 0 hats).
- Offline probe: real title-only bras/bottles now verdict 1
  (head-confirmed); frypan, organizer, Brass fridge, CD, warmer, cleaner,
  candy, sterilizer, drying rack all verdict 0. Warmer + "Baby > Feeding"
  category now verdict 0 (was 2, score 81). Feed ranking for "bras" now
  returns the 2 real bras (was 6 Brass items).
- Memory-path probe (exact 11 items live served for "bras"):
  filterWithCore keeps 1 (the real Walmart bra), drops 10. Baby bottles
  4→1 (real Philips Avent bottle kept; warmer/cleaner/candy dropped).
- Harness before/after table: baby bottles GB 3→5 (0 junk), shoes 8→310
  (0 junk). Drywall screws / half-inch drywall still 0 in the corpus —
  known corpus gap (no drywall rows in feeds), unchanged.

## Residuals / known limits

- "i7 Hotend Sock" (Creality 3D-printer part) now passes for socks,
  score 25, ranked last — a product literally named "sock"; the verdict
  cannot tell it from a foot sock without a category.
- Bralette titles ("Seamless Bralette") still fail title-only (rawHeadHit
  guard); they pass with a category, as before.
- "Bras [CD]" title-only still rejected (bracket guard); with a Music
  category it is a Tier 1 contradiction.
- Job 9 wide-search suite file lives in `files/ain-shop-deploy-own-account/
  tests/` (not the test copy) — not re-run; it tests the deploy copy.
- GB baby bottles live: same Tier 2 root cause; the fix applies
  identically (no GB-specific change needed).
