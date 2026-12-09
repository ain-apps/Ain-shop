# AIN Shop — Core Search-Engine Rewrite: FINAL Verification (post-fix)

**Verifier:** independent final verification agent (did not write the code).
**Date:** 2026-12-09, ~06:00–06:20 EST. **Scope:** test copy ONLY —
`~/workspace/goals/ain-shop-voice-only-shopping-app/files/ain-shop-v30-fixed-test/`
**Rules obeyed:** no source file edited; nothing deployed, pushed, or touched
live, on GitHub, on Cloudflare, or in the shared web tree. The only file
written by this verification is this report (plus `tests/harness-509-results.json`,
which the 509 harness itself rewrites on every run).
**Spec:** `tests/search-rewrite-design.md`. **Prior work re-checked:** the interim
(pre-fix) verification findings as supplied in the task brief, and the fix
agent's claims as supplied in the task brief.

## 0. Overall verdict

**PASS on every defined gate — as a standalone, offline-tested core.**
**NOT YET READY to wire into `_worker.js` or to report to the user as
tested/fixed.** Two blockers, both outside the new code itself:

1. **Loader gate (design §D sequencing rule):** batch-2 feeds exist as a
   file but are NOT merged/loaded into any index, and no loader
   completion report exists on disk. The D.1 patch must still wait.
2. **Probe F decision:** the Tier 2 numeric-corroboration weakness is real
   and broader than the fix agent disclosed (see §3.3). It needs a fix or
   an explicit user acceptance before wiring, because the live path is
   mostly Tier 2 (no category evidence).

Everything else below is the evidence. Nothing in this report claims the
rewrite is verified live — it is verified offline, against saved feeds only.

## 1. Gate results

| Gate | Result | Evidence |
|---|---|---|
| 8 new suites green | **PASS** | 221/221 checks, 0 failures (see §1.1) |
| 509 harness 496/509, exact 13 failures | **PASS** | 496/509; failures exactly C18, C19, C20, C21, C27, C28, C61, C62, C63, C64, C71, C72, C78 (§1.2) |
| Before/after harness table | **PASS** | Reproduced in full; matches the interim (pre-fix) figures (§2) |
| No existing file edited | **PASS** | `_worker.js` still Dec 4; `feedindex.js`/`feedreader.js` still Dec 9 04:48 (loader's timestamps); `harness-509.mjs` still Nov 17; only `searchcore.js` + `attributes.js` changed in the fix window, `plans.js` untouched (§4) |
| No network calls in new/changed code | **PASS** | No `fetch`/`XMLHttpRequest`/`WebSocket`/HTTP in `site/searchcore.js` or `site/attributes.js` (§4) |
| No invented data (prices / affiliate params) | **PASS** | Price = source `price`/`sale_price` via `parsePriceValue`, null stays null; `affiliateUrl` only from a source-supplied `trackingUrl` or caller-verified opts; no fabricated `pid`/`clickId` (§4) |
| No per-item hacks / hardcoded product names in logic | **PASS** | Brand/product names appear only in comments; verdict is vocabulary + structure, no per-item branches (§4) |

### 1.1 The 8 suites (re-run by this verifier, from the test-copy root)

| Suite | Result |
|---|---|
| `test-searchcore-verdict.mjs` | 38 passed, 0 failed |
| `test-attributes.mjs` | 54 passed, 0 failed |
| `test-searchcore-plural.mjs` | 27 passed, 0 failed |
| `test-searchcore-feed.mjs` | 35 passed, 0 failed (corpus raw=22,237, deduped=20,006 in 999 ms) |
| `test-searchcore-budget.mjs` | 15 passed, 0 failed (400 candidates: 18 ms wall; 1,000× `verdictFor`: 15 ms, 0.015 ms each) |
| `test-searchcore-country.mjs` | 25 passed, 0 failed (also prints: `_worker.js searchPlan({country:'GB'})` today returns `[{"big":true}]` — short-circuit STILL PRESENT, D.1 step 2 pending) |
| `test-searchcore-cache.mjs` | 8 passed, 0 failed |
| `test-searchcore-partners.mjs` | 19 passed, 0 failed (also prints: `canonUrl()` today strips `ref` — D.1 step 7 pending) |
| **Total** | **221 passed, 0 failed** |

### 1.2 509 harness

`node tests/harness-509.mjs` → **496/509**. By section: A-relevant 310/310,
B-sort 100/100, C-intent 33/39, C-intent-fix 20/20, C-intent-hit 13/20,
C-intent-noise 20/20. Failed IDs, read from the results file:
**C18, C19, C20, C21, C27, C28, C61, C62, C63, C64, C71, C72, C78** —
exactly the 13 known Section C intent failures, unchanged.

## 2. Before/after table — measured independently by this verifier

`node tests/searchcore-test-harness.mjs`, corpus raw=22,237 / deduped=20,006
(batch-1 10,179 + CJ merged 10,793 + pilot 1,265). "OLD" = `searchFeedItems` +
`relevant()` + old sort; "NEW" = `searchFeedCandidates`, same inputs.

| Query [country] | OLD top 8 (junk) | NEW passed → top 8 (junk) | Verdict time / n scored | Plan legs |
|---|---|---|---|---|
| baby bottles [US] | 1 (0 junk) | **5 → 5 (0 junk, weak=0)** | 5 ms / 193 | 6 |
| bras [US] | 8 (8 junk) | **37 → 8 (0 junk, weak=0)** | 0 ms / 41 | 6 |
| men's socks size 10 [US] | 5 (0 junk) | **37 → 8 (0 junk, weak=0)** | 1 ms / 55 | 6 |
| drywall screws [US] | 2 (0 junk) | **0 → 0 (0 junk, weak=0)** | 0 ms / 5 | 6 |
| half inch drywall [US] | 0 (0 junk) | **0 → 0 (0 junk, weak=0)** | 0 ms / 1 | 6 |
| baby bottles [GB] | 1 (0 junk) | **5 → 5 (0 junk, weak=0)** | 3 ms / 193 | 6 |
| shoes [US] | 8 (0 junk) | **305 → 8 (0 junk, weak=0)** | 10 ms / 331 | 6 |

New top 8 (all real, spot-checked): bottles — Comotomo Baby Bottle Gen 2,
Gen 2 8oz Twin, Gen 2 5oz Twin, Newborn Starter Set Yellow/Green; bras —
ThirdLove 24/7 Classic Smoothing Scoop Wireless, Form 360 Lifting Wireless,
24/7 Classic Uplift Plunge, Perfect Coverage, Second Skin Unlined, T-Shirt
Bra, Kinetic Adjustable Sports Bra; socks — all Bombas/Allbirds Anytime
Crew/Ankle/No-Show socks (score 78); shoes — Topo Athletic Aura/Phantom,
Reebok Zig Futaura, Freestyle Lo (score order, all real shoes).

**Identical to pre-fix?** Yes, against the interim figures supplied in the
task brief (bras 37, socks 37, drywall 0/0, bottles 5, shoes 305). Caveat:
no pre-fix harness output file exists on disk to diff byte-for-byte, so this
is a comparison against the interim agent's reported numbers, not a file
diff. The OLD-side numbers are deterministic from the untouched `_worker.js`
and also reproduced exactly.

One design-target note: design §C.2 hoped for "≥ 10 real bottles" on the
feed path; only 5 pass. That is a corpus limit, not a verdict bug — Comotomo
is the only bottle source loaded and only 5 distinct real bottle products
are among the 193 bottle-ish candidates (the rest are nipples, parts, and
accessories, correctly rejected). The ≥10 target cannot be judged until
more bottle feeds are loaded.

## 3. Fix agent's claims — confirmation or correction

### 3.1 Drywall corpus gaps — CONFIRMED (counted independently twice)

My own count over the merged feed files (batch-1 + 3 CJ merged, 20,972
rows) and the debug scripts' count over the harness corpus (20,006
deduped rows) agree:

- `"drywall"` in exactly **2** rows, both titles, both tools: DeWALT 20V
  MAX XR Brushless Drywall Screwgun DCF630B (category "Drill Driver") and
  Makita 18V LXT Drywall Screwdriver combo XT355T (category "Combo Kit").
- `"screw"` in **12** titles (the 2 tools + speaker-stand mounting screws,
  enclosure screw-on door, TV-stand screws, server guidepin screw, 3
  Creality screwdrivers, 2 Creality spare-screw items). Zero real screws.
- `"sheetrock"`, `"gypsum"`, `"plasterboard"`, `"bugle"`, `"fastener"`,
  `"grip-rite"` — **0** anywhere in the corpus.
- `"panel"` in 100 titles / 136 rows — all appliance/solar/refrigerator
  panels (e.g. "Panel Ready Dishwasher", "Solar Panel for Spotlight Cam"),
  **0** drywall panels; `"drywall panel"` 0.
- So the fix agent's "ZERO real drywall screws and ZERO panels" is
  correct with the qualifier "drywall panels" — there are panels in the
  corpus, just none for drywall.

Re-running `tests/debug-drywall.mjs` / `debug-drywall2.mjs` reproduced the
verdicts exactly: the DeWALT tool is rejected by category-contradiction
(−50, "Drill Driver" → drills node); the Makita tool is rejected
title-only below-bar (score 25, category "Combo Kit" resolves to no node).
The n=1 half-inch-drywall candidate is the Makita tool, correctly rejected.
**The two drywall "failures" are corpus gaps, not verdict bugs. Confirmed.**

### 3.2 Tier 2 fix (numeric corroboration) — CONFIRMED, all synthetic probes reproduced

Re-ran `tests/debug-tier2-probes.mjs` (probes A–I) — every outcome matched
the fix agent's claim:

| Probe | Expected | Measured |
|---|---|---|
| A. `Drywall Panel 1/2 in x 4 ft x 8 ft` vs "half inch drywall" | pass | verdict 1, score 28, `title-only:attr-corroborated` |
| B. `USG Sheetrock UltraLight Panels 1/2 in. x 4 ft. x 8 ft.` | pass | verdict 1, score 8, `title-only:weak` (keyword "sheetrock") |
| C. `Men's Crew Socks Size 10` vs "men's socks size 10" | pass | verdict 1, score 29, `title-only:attr-corroborated` |
| D. `Baby Bottle 8oz` vs "baby bottles 8oz" | pass | verdict 1, score 34, `title-only:attr-corroborated` |
| E. `Grip-Rite Drywall Screws #6 x 1-1/4 in` vs "drywall screws" | reject | verdict 0, score 30, `title-only:below-bar` |
| G. `Red Leather Boot Cleaner` vs "red leather boots wide" | reject | verdict 0, score 28, `title-only:below-bar` (descriptive attrs do NOT corroborate) |
| H. Makita tool vs "half inch drywall" | reject | verdict 0, score 25 |
| I. Both old-passed tools vs "drywall screws" | reject | verdict 0 (DeWALT score 0, category-contradiction; Makita score 5) |

The general Tier 2 change is real and works as described: a structured
measurement match (`numericHit` from `attributeFitDetail()`) corroborates a
title head / node keyword; descriptive attributes (colour, material, width,
gender, count) do not corroborate; passing scores are low (8–34), so these
items rank last. No such row exists in the corpus — harness `weak=0` on
every query, junk stays 0 in every top 8.

### 3.3 Probe F — CONFIRMED, and broader than disclosed

`Baby Bottle Cleaner 8oz` vs "baby bottles 8oz" **passes**: verdict 1,
score 34, `title-only:attr-corroborated` — reproduced exactly.

**Correction / extension:** it is not just "Cleaner". I probed one more
accessory of the same shape — `Baby Bottle Warmer 8oz` vs "baby bottles
8oz" — and it **also passes** (verdict 1, score 34, same reason). The
Warmer is the flagship junk class this whole rewrite was built to reject
(design §A.2.2). So the honest statement of the weakness is: **any
title-only accessory that contains the query's head word and carries the
queried measurement passes Tier 2, whenever there is no category evidence
to contradict it.** It does not trigger on this corpus (no such row exists),
but it will trigger on the live path, where most web results have no
category evidence (see §5) and queries routinely carry a measurement
("8oz", "size 10", "1/2 in").

### 3.4 Gypsum gap — CONFIRMED, and slightly broader than disclosed

`'gypsum'` is absent from the drywall node's `names` and `keywords` in
`site/plans.js` (names: drywall, sheetrock, plasterboard, "drywall panel",
"drywall panels"; keywords: sheetrock only). My synthetic probe:
`Gypsum Board 1/2 in x 4 ft x 8 ft` vs "half inch drywall" → verdict 0,
score 0, `no-evidence`. Confirmed.

**Extension:** `Plasterboard 1/2 in x 4 ft x 8 ft` → verdict 0, score 0,
`no-evidence` as well, even though "plasterboard" IS in the node's names.
Reason: title matching consults only the node's `keywords` (sheetrock),
not its `names`. So a title-only product named by a node synonym other
than the head word or a keyword scores 0. Same fix class as gypsum
(vocabulary), one line each — but it shows the gap is "title synonyms
outside `keywords`", not just "gypsum".

### 3.5 Bralettes — interim correction STANDS, no fix landed

Distinct bra/bralette titles in the corpus: **44. Passed: 37. Missed: 7.**
The 37/44 figure is confirmed exactly.

The 7 missed (my own run, distinct titles):
- 3 real bralettes, all rejected by **category-contradiction** because
  their feed category is "Sleepwear" (a different node from bras):
  `24/7® Classic Wireless Bralette`, `All Day Lace Racerback Bralette`,
  `Seamless Stretch Cotton Wireless Bralette`.
- 4 "Kit" promo/bundle titles, score 25, title-only below-bar:
  `T-Shirt Bra, Only $49`; `Our Best Selling Bras, 2/$99`;
  `24/7® Classic T-Shirt Bra, 3/$149 ($216 Value)`;
  `TempSync Sports Bra + TempSync Leggings Bundle ($166 Value)`.
  These are real bras (promo/bundle titles), lost because category "Kit"
  gives no evidence and the title alone scores 25.

Two further probes by this verifier: `Seamless Stretch Cotton Wireless
Bralette` with category "Sleepwear" → 0, category-contradiction; with NO
category at all → 0, `no-evidence`. So "bralette" is invisible to the bras
node entirely: "bralette" is not in the bras node's names (bra, bras,
brassiere, brassieres) and the node has no keywords. **There is no fix for
"bralette" ≠ "bra" in this build.** The passed set itself is clean —
0 of the 37 passed bras lack a whole-word "bra" in the title.

### 3.6 Men's socks passed set — interim correction STANDS, with one label corrected

Full passed set (via `searchFeedCandidates`, maxN 1000, harness corpus):
**37 passed.** Of those, 8 lack "sock" in the title:

- **2 × Allbirds "Trino® Sprinters"** (No Show Summertime White; Low Navy
  Night), category "Socks", score 53, ranked last (positions 30–31).
  **Correction to the interim report:** these are NOT "shoe items". Trino
  Sprinters are genuine Allbirds no-show socks — the category says Socks
  and the product is a sock whose title omits the word. They are correctly
  passed, via category evidence. The interim agent's "2 shoe items" label
  is wrong.
- **6 × baby hats, genuine junk, still passing:** Pimalu Baby Hat (Bows,
  Antique Bear, Bear Car, all 0-3M) and Kissy Kissy hats (Garden Party
  Blues Floral Hat Newborn; Very Sheepy Blue/Pink Hat Newborn), all from
  albeebaby.com, category `"Hats, Socks & Mitts"`, score 50, ranked last
  (positions 32–37). Mechanism: the combined category string resolves to
  the socks node, so a hat passes on category evidence alone. This is a
  real category-granularity bug: a multi-category string ("Hats, Socks
  & Mitts") is treated as a match for one of its members.

**Top 8 are clean** (all real socks, score 78 — 25 of the 37 pass at a
tied 78, so ranking among real socks is effectively by the price/rating
tie-breaks, not by size-10 fit; nearly every sock variant contains size 10
or one-size). The passed set is NOT clean as a whole: 6/37 are junk hats,
sitting at the bottom. The interim finding is therefore confirmed in
substance (junk in the passed set, top 8 clean) with the shoe label
corrected.

## 4. No-existing-file-edited + code audit

Timestamps (test copy, `ls -l --time-style=full-iso`):
- `site/_worker.js` — **2026-12-04 17:42** (unchanged).
- `site/feedindex.js`, `site/feedreader.js` — **2026-12-09 04:48** (the
  loader's timestamps, unchanged by the fix).
- `tests/harness-509.mjs` — **2026-11-17** (unchanged).
- `site/plans.js` — **2026-12-09 05:46:57** (build time, before the fix
  window — untouched by the fix, as claimed).
- Changed in the fix window (after 05:50 Dec 9): only `site/searchcore.js`
  (05:58:12), `site/attributes.js` (05:58:00), and the three debug scripts
  (`debug-drywall.mjs`, `debug-drywall2.mjs`, `debug-tier2-probes.mjs`,
  05:54–05:57). `tests/test-feed-pull-3-results.json` was also re-written
  at 05:55:47 — by the feed-pull/loader work, not by the fix (see §5).
  No git repo exists in the test copy, so this is timestamp evidence only.
- The fix agent's claim "edited ONLY site/searchcore.js and
  site/attributes.js" holds for source files.

Code audit (grep over `site/searchcore.js`, 371 lines, and
`site/attributes.js`, 448 lines):
- **Network:** zero matches for `fetch(`, `XMLHttpRequest`, `WebSocket`,
  `http.`/`https.` in code. PASS.
- **Per-item hacks:** no `if` on a product/store/item name anywhere in
  logic. Brand/product words (Allbirds, Sheetrock) appear only in code
  comments. The vocabulary in `plans.js` is a category table (nodes,
  names, keywords), not a product list. PASS.
- **Invented data:** `toCandidate()` takes price only from the row's
  `price`/`sale_price` (`parsePriceValue`, null stays null); variants,
  options, and specs are passed through, never invented. `affiliateUrl`
  is set only from a source-supplied `trackingUrl` or caller-verified
  opts (`trackingVerified`/`trackingUrl`) — a plain feed link is never
  treated as a tracking link, and the code comment says so. No fabricated
  `pid`/`clickId`/tracking domain. PASS.
- **General, not per-item:** the Tier 2 change uses the shared
  `numericHit`/`attributeFitDetail()` path for every query and every
  candidate; no query string, store, or product is special-cased. PASS.

## 5. Loader / D.1 gate — MUST STILL WAIT

**Status: cannot be declared complete from files alone — and on the
evidence available, the patch points must still wait.**

What the files show:
- `tests/feed-batches/batch-2-feeds.json` EXISTS: 21,311 rows, 117 stores,
  mostly Shopify-public, written 2026-12-09 05:37 by the feed-pull-3 job.
  Its results file (`tests/test-feed-pull-3-results.json`, generated
  05:37:29, re-written 05:55:47) records the pull plus affiliate
  classification (56/117 batch-2 stores affiliate-yes) and the top-100
  probe. The pull itself looks finished as a pull.
- BUT batch-2 is **not merged or loaded anywhere**: there is no batch-2
  load-results file (only `test-cj-ee-load-results.json` 04:48 and
  `test-cj-batch1-load-results.json` 05:15, both CJ-only); `site/feedindex.js`
  and `site/feedreader.js` contain no reference to batch-2; and the
  searchcore harness corpus (raw 22,237) is batch-1 + CJ merged + pilot
  only — batch-2's 21,311 rows are not in it. The pull-3 results file
  itself notes "Ranking gaps from the pilot are STILL UNFIXED
  (deliberately)".
- **No loader completion report exists in the test copy.** The design's
  sequencing rule (§D) is explicit: "nothing in this section is applied
  until the running feed-loader agent reports done", because the patch
  points touch `_worker.js`, which the loader may also be reading. The
  loader agent was still writing files at 05:55:47 (during this
  verification), and a memory note from 00:59 EST says batch 2 was "still
  pulling" then. I cannot determine from files alone whether the loader
  considers its work done, whether more batches are coming, or whether
  batch-2 loading is even its job versus a later step. **Saying the loader
  is done would be guessing — so I am not saying it.**

**D.1 patch points — all 7 still real and unapplied** (design §D.1 lists 7
numbered points; the task brief's "8 blocked items" counts the step-5 flip
as the 8th):
1. Imports — no `searchcore`/`attributes`/`plans` import in `_worker.js`. Unapplied.
2. `searchPlan()` — line 631 short-circuit present:
   `if (q.country && q.country !== 'US') return [{ big: true }];`. Unapplied.
3. `enrich()` — copies only `rating, reviews, image, brand, color,
   in_stock, seller` (+ price/delivery); `parseGeneric()` never reads
   JSON-LD `category`/`gtin`; no `category, gtin, sku, attrs` are kept.
   Unapplied.
4. `processSearchResults()` — still `filterSearchResults` (line 1520) +
   `sortSearchResults` (line 1523), plus the `q.fast` re-sort calling
   `relevanceScore()`/`fitScore()` again. Unapplied.
5. `shopSearch()` — partial still written under the same key with a 300 s
   TTL; background fill still ends in a silent `catch (e) {}`; no
   `store().delete`. The flip itself is therefore also unapplied.
   Unapplied.
6. `feedSearch()` — still `searchFeedItems` + `relevant()` filter +
   `sortSearchResults`, top 8. Unapplied.
7. `canonUrl()` — still deletes `utm_source, utm_medium, utm_campaign,
   ref, aref, athbdg` (line 595). Unapplied.

**Conclusion on the gate: the 7 patch points cannot proceed now. They
must still wait for the loader's done-report and for batch-2 to be
merged/loaded — or for an explicit decision that the patch proceeds
without it.**

## 6. What is still NOT fixed — honest list

1. **Probe F (Tier 2 numeric corroboration re-admits accessories).**
   Any title-only accessory containing the head word and the queried
   measurement passes: `Baby Bottle Cleaner 8oz` and `Baby Bottle Warmer
   8oz` both pass "baby bottles 8oz" (score 34). Invisible on this corpus,
   live-relevant on the web path where most results are Tier 2. The fix
   agent disclosed the Cleaner; the Warmer (same shape) was found by this
   verifier. Needs a fix or an explicit user acceptance before wiring.
2. **Bralettes are invisible to "bras".** "bralette" is not in the bras
   node (names or keywords), and the 3 real bralettes are rejected twice
   over (category "Sleepwear" contradicts; title-only scores 0). One
   vocabulary line would fix it; it has not been done. Also 4 real "Kit"
   promo bras are lost (score 25, below bar).
3. **6 baby hats pass "men's socks size 10".** Combined category
   `"Hats, Socks & Mitts"` resolves to the socks node. Top 8 clean, passed
   set not clean. Needs category-string splitting (comma/`&`) or
   title-support for combined categories.
4. **Real title-only drywall screws still rejected.** `Grip-Rite Drywall
   Screws #6 x 1-1/4 in` vs "drywall screws" scores 30, below the Tier 2
   bar — because the query carries no numeric modifier to corroborate
   with. A real product class is still unfindable without category
   evidence. Same root as the drywall corpus gap: without a feed that
   carries real screws, Tier 2 cannot pass them.
5. **Gypsum / title-synonym gap.** "Gypsum Board" scores 0, and so does
   "Plasterboard" despite being a node name — title matching uses only
   node `keywords`, not `names`. Vocabulary fix, not done.
6. **Drywall itself is still 0 on this corpus.** Correctly so (no real
   panels/screws exist in the feeds), but the user's original complaint —
   "half inch drywall returns 0 / accessories" — is NOT fixed in any
   user-visible sense until a feed carrying real panels/screws is loaded.
   The rewrite fixes the verdict; it cannot conjure the products.
7. **Socks ranking ties.** 25 of 37 passing socks tie at score 78; the
   size-10 fit does not differentiate them. Ranking among real socks is
   by price-presence/rating tie-breaks.
8. **Design §C.2's "≥ 10 real bottles" target not met** (5 pass) — corpus
   limit, see §2.
9. **Nothing live is verified.** All of this is offline, saved-feed-only.
   The live web path (deep legs, `enrich()`, cache, wave 2) is untouched
   by this rewrite until the D.1 patch lands, and live behaviour after
   wiring is unverified by definition. The 13 Section C intent failures
   are untouched, by design.
10. **Loader unfinished (see §5).** Batch-2 (21,311 rows, 117 stores) is
    pulled but not loaded into any index; the searchcore harness does not
    see it. "Hundreds of results" and worldwide routing remain unproven
    until feeds are loaded and the country table is wired.

## 7. Recommendation

**Do NOT wire this into `_worker.js` yet, and do NOT report it to the user
as tested/fixed yet — even though every defined gate passes.**

The new core (`site/searchcore.js`, `site/attributes.js`, `site/plans.js`)
is verified as a standalone module: 221/221 suite checks, 509 unchanged at
496/509 with the exact 13 known failures, the before/after table reproduced
in full, no file outside the fix touched, no network, no invented data, no
per-item hacks. That part is done and may be reported as "verified in the
test copy, offline".

What is missing, in order:
1. **Loader done-report + batch-2 loaded.** The D.1 sequencing rule
   blocks the patch until the feed-loader agent reports done. Batch-2 must
   be merged/loaded into the index (and the harness corpus re-run against
   it), or someone must explicitly decide the patch proceeds without it.
2. **Probe F fix-or-accept.** Before wiring, either narrow Tier 2 numeric
   corroboration so a head-carrying accessory cannot pass on a measurement
   alone (without rebuilding an accessory word list), or get the user's
   explicit acceptance that title-only accessories carrying the queried
   measurement will pass when no category evidence exists. Wiring the
   current rule into the live path — where most results are Tier 2 — would
   re-admit the Warmer class for any measured query.
3. **Three one-line vocabulary fixes, then re-run the suites:** add
   `bralette` to the bras node; add `gypsum` to the drywall node (and
   confirm title matching consults node names, or add `plasterboard` to
   the drywall keywords); consider splitting combined categories such as
   `"Hats, Socks & Mitts"`. Each is small; each is a real recall/precision
   loss on real products today.
4. **After wiring (separate step, separate approval):** live verification
   — the same query set run live / on TestFlight — before anything is
   called fixed to the user. The offline table is not a live result.

If the parent agent wants the shortest path: items 2 and 3 are small,
bounded changes to the two files already touched, re-verifiable with the
same 8 suites + harness in minutes. Item 1 is the loader's call, not this
rewrite's. Until items 1–3 are resolved, the correct status to the user is:
"the new search core is built and verified offline in the test copy; it is
not wired in and not live, and three small gaps plus the feed loading are
still open."

---

# Delta verification (fix-2)

**Verifier:** independent delta-verification agent (did not write the code).
**Date:** 2026-12-09, ~01:13–01:35 EST (times below in UTC where file
timestamps are quoted; the final verification above was written
06:03:39 UTC and fix-2 landed after it). **Scope:** test copy ONLY —
`~/workspace/goals/ain-shop-voice-only-shopping-app/files/ain-shop-v30-fixed-test/`
**Rules obeyed:** no source file edited; nothing deployed, pushed, or
touched live, on GitHub, on Cloudflare, or in the shared web tree. The only
file written by this verification is this report (plus
`tests/harness-509-results.json`, which the 509 harness itself rewrites on
every run, and two probe scripts in `/tmp`, not in the test copy).
**Spec:** `tests/search-rewrite-design.md`. This section verifies ONLY the
fix-2 delta (the three items) plus a full regression re-run. It confirms or
corrects the pre-delta report above; it does not rewrite it.

## D.0 Scope check — what changed since the final verification

Files changed after the final verification report's mtime (2026-12-09
06:03:39 UTC), by `find -newermt`:

- `site/searchcore.js` — 2026-12-09 **06:10:56 UTC**
- `site/plans.js` — 2026-12-09 **06:08:01 UTC**
- `tests/debug-tier2-probes.mjs`, `tests/searchcore-test-harness.mjs`,
  `tests/test-searchcore-feed.mjs`, `tests/test-searchcore-verdict.mjs`
  (06:08–06:11 UTC — the fix agent's updated probes/suites with the new
  expectations)

Unchanged, as claimed: `site/attributes.js` still 2026-12-09 05:58 UTC
(before the final verification, i.e. untouched by fix-2);
`site/_worker.js` still 2026-12-04 17:42; `site/feedindex.js` /
`site/feedreader.js` still 2026-12-09 04:48 (the loader's timestamps);
`tests/harness-509.mjs` still 2026-11-17. **The claim "fix-2 edited ONLY
`site/searchcore.js` and `site/plans.js`" holds for source files** (the
test files above were also updated, which is expected — they carry the new
expectations).

## D.1 ITEM 1 — Tier 2 head-noun gate (Probe F) — PASS

Re-ran `tests/debug-tier2-probes.mjs` (probes A–I, F2–F6). Every outcome
matched the fix agent's claim:

| Probe | Claimed | Measured by this verifier |
|---|---|---|
| F. `Baby Bottle Cleaner 8oz` vs "baby bottles 8oz" | 0 | verdict 0, score 34, `title-only:below-bar` |
| F2. `Baby Bottle Warmer 8oz` | 0 | verdict 0, score 34, `title-only:below-bar` |
| F3. `Sheetrock Cleaner 1/2 in` vs "half inch drywall" | 0 | verdict 0, score 8, `title-only:below-bar` |
| F3. `Breastfeeding Bottle Warmer 8oz` | 0 | verdict 0, score 33, `title-only:below-bar` |
| A. `Drywall Panel 1/2 in x 4 ft x 8 ft` | pass, 33 | verdict 1, score 33, `title-only:attr-corroborated` |
| B. `USG Sheetrock UltraLight Panels 1/2 in. x 4 ft. x 8 ft.` | pass, 8 | verdict 1, score 8 |
| C. `Men's Crew Socks Size 10` | pass, 29 | verdict 1, score 29 |
| D. `Baby Bottle 8oz` | pass, 34 | verdict 1, score 34 |
| E. `Grip-Rite Drywall Screws #6 x 1-1/4 in` (no numeric query) | reject | verdict 0, score 30, `title-only:below-bar` |
| G. `Red Leather Boot Cleaner` | reject | verdict 0, score 28 |
| H/I. Makita / DeWALT tools | reject | verdict 0 (25 / 0) |

The mechanism is structural, read in `site/searchcore.js` (~line 288):
Tier 2 numeric corroboration now fires only when `ev.headOk` — the
title's head noun is the query head or a node-vocabulary token. An
accessory carries the head word as a modifier, so its measurement can no
longer corroborate. No accessory word list was added.

**Independent probes (mine, not the fix agent's — `/tmp/delta-probes.mjs`):**
five NEW accessory variants, all rejected as required:

- `Baby Bottle Sterilizer 8oz` vs "baby bottles 8oz" → 0 (score 34)
- `Men's Sock Organizer Size 10` vs "men's socks size 10" → 0 (score 29)
- `Baby Bottle Nipple 8oz` vs "baby bottles 8oz" → 0 (score 34)
- `Drywall Screw Organizer 1-1/4 in` vs "drywall screws" → 0 (score 30)
- `Baby Bottle Drying Rack 8oz` vs "baby bottles 8oz" → 0 (score 34)

Positive controls in the same run still pass (`Baby Bottle 8oz` 34,
`Men's Crew Socks Size 10` 29, `Drywall Panel 1/2 in x 4 ft x 8 ft` 33).
**Pre-delta blocker §6.1 (Probe F) is FIXED.** The Warmer class cannot pass
title-only on a measurement any more, in any accessory shape I could
construct.

## D.2 ITEM 2 — Vocabulary: bralette / gypsum / node names in title matching — PASS (with one noted recall cost)

Verified in code and by re-running the probes:

- `site/plans.js:21` — bras node names now include `bralette`,
  `bralettes`. `site/plans.js:34` — drywall node names now include
  `gypsum`, `gypsum board`, and keywords now include `gypsum`
  (names: drywall, sheetrock, plasterboard, gypsum, gypsum board,
  drywall panel(s); keywords: sheetrock, gypsum). Title matching now
  consults node names as well as keywords (`titleHasAnyNodeName` /
  `titleHasNodeName`, `site/plans.js:118-152`).
- 3 Sleepwear-filed bralettes pass: probe F5
  `24/7® Classic Wireless Bralette` (category "Sleepwear") → verdict 2,
  score 80, `category:sleepwear`. Corpus check (mine): bras passed = 40,
  of which 3 are bralettes (was 37 / 0 bralettes pre-delta).
- `Gypsum Board 1/2 in x 4 ft x 8 ft` vs "half inch drywall" → verdict 1,
  score 8. `Plasterboard 1/2 in x 4 ft x 8 ft` → verdict 1, score 8.
  Both as claimed.
- Trainer-watch refinement: `G-Shock Power Trainer` vs "shoes", with
  category "Watches" and with no category → verdict 0, score 5,
  `title-only:below-bar`, both as claimed. Shoes count is back to **305**
  with weak 0 (harness re-run, §D.5; my corpus probe also gives
  passed=305). The name-as-head rule applies only in Tier 1, as claimed:
  `Nike Air Trainer 1` with category "Shoes" → verdict 2, score 80.
- `isJunk` bras rule in `tests/searchcore-test-harness.mjs:122`: junk =
  title has no whole-word "bra" **or "bralette"**. **This change is
  justified and I agree with it** — a bralette IS a real bra; without the
  change the 3 recovered bralettes would be miscounted as junk in the
  harness table. It is a measurement correction, not a verdict change.

**Noted recall cost (not a claim failure — it is the disclosed design
trade-off):** a real trainer shoe with NO category evidence is now also
rejected title-only — `Nike Air Trainer 1` vs "shoes", no category →
verdict 0, score 5. The name "Trainer" is genuinely ambiguous (shoe vs.
fitness watch), and the fix agent's stated rule is that a bare node name
counts as keyword (+5) only, title-only. Tier 1 (category "Shoes")
recovers it (score 80, above). The same Tier 2 strictness also rejects a
plain title-only `Men's Running Shoes` for "shoes" (score 25, below the
40 bar — no second content word, no measurement); that is pre-existing
Tier 2 behaviour, not a fix-2 regression, but it is worth knowing the
bar is that high for single-word queries.

## D.3 ITEM 3 — Combined categories — PARTIAL PASS

**What is confirmed (the corpus case):** all 6 baby hats → 0 (my corpus
probe: socks passed = 31, hats = 0; the harness also reports socks 31,
top 8 clean). A size-10 sock filed under the same combined category still
passes: probe F6 `Men's Crew Socks Size 10`, category
`"Hats, Socks & Mitts"` → verdict 1, score 79, `category:socks`. The
`&`/`and` form works on my own constructions too: `Leather Gloves` under
`"Shoes & Gloves"` → 0; `Leather Gloves` under `"Shoes & Hats"` → 0;
`Wool Runner` under `"Shoes, Footwear"` (all parts resolve to the same
node) → passes, score 55, correctly NOT treated as combined; a `>` path
(`"Apparel & Accessories > Clothing > Shoes"`) → passes, score 55,
hierarchy separators correctly not treated as combined.

**What FAILS — the fix is narrower than the brief claims.** The brief
says the resolver splits on `, / & / and`. The code
(`site/plans.js:195-221`, `resolveCategoryNodeDetail`) does not do that:
`,` and `/` are **segment** separators in the regex `/[>\\/;,]/` — the
same class as `>` — and only `&` and `and` **inside one segment** create
combinedness. The code's own comment confirms it: 'Hierarchy separators
(">", "/", "\\") are not list separators'. Consequences, all reproduced
by my own probes (`/tmp/delta-probes.mjs`, `/tmp/delta-probes2.mjs`):

| My probe | Expected (per the brief's claim) | Measured |
|---|---|---|
| `Wool Beanie Hat`, cat `"Shoes, Hats & Gloves"`, vs "shoes" | 0 | **verdict 1, score 50, `category:shoes`** — PASSES |
| `Cotton Gloves`, cat `"Shoes / Gloves"`, vs "shoes" | 0 | **verdict 1, score 50, `category:shoes`** — PASSES |
| `Wool Beanie Hat`, cat `"Shoes, Hats"`, vs "shoes" | 0 | **verdict 1, score 50** — PASSES |
| `Wool Beanie Hat`, cat `"Hats, Shoes"`, vs "shoes" | 0 | **verdict 1, score 50** — PASSES |
| `Baby Hat 0-3M`, cat `"Socks, Hats"` / `"Hats, Socks"`, vs "men's socks size 10" | 0 | **verdict 1, score 50, `category:socks`** — PASSES (both orders) |

Mechanism: `"Shoes, Hats"` splits into segments `["Shoes", "Hats"]`,
tried last-to-first; "Hats" is not a vocabulary node (there is no hats /
gloves / mitts node in `plans.js`), so the resolver falls through to the
plain `"Shoes"` segment — a single part, `combined: false` — and the hat
passes on category evidence alone at +50. `"Hats, Socks & Mitts"` only
works because its LAST segment `"Socks & Mitts"` is itself an `&` list.

**How much does this matter on the current corpus?** I counted: 195
distinct combined-looking categories among the 1,282 in the loaded
corpus, including comma-only ones (`'Blush, Bronzer'`, `'Duvet Covers,
Sheeting'`, `'Foundation Brush, Concealer Brush'`, `'Lip Oil, Blush'`,
`'Sham Sets, Sheets'`, `'Sheet Sets, Sheets'`, `'Towel Bundles, Towels'`,
`'Euro Shams, Decorative Pillows'`, `'Skincare, Bronzer'`,
`'Eyeshadow Brush, Cheek Brush'`, `'Shop, PPU-NS'`, …). But on the
harness queries there is **no live leak**: socks 31 with 0 hats, bras 40
all bra/bralette titles, shoes 305 with top-8 junk 0 and weak 0. The
comma-only categories in this corpus do not pair a query node with a
wrong member that the harness queries hit. So the gap is **latent, not
live** — the same bug class, a different separator, waiting for a feed
whose combined category is comma- or slash-separated around a queried
node. It is a small, bounded fix (treat `,` and `/` as list separators
when the parts resolve to different nodes — with care, since `/` also
appears in hierarchy paths), re-verifiable with the same suites in
minutes. **Item 3 is therefore PARTIAL, not PASS, and it is the one
remaining rewrite-side blocker.**

## D.4 REGRESSION — full re-run, all numbers recorded by this verifier

### D.4.1 The 8 suites — 239/239, 0 failures (matches the claim exactly)

| Suite | Result (this verifier) |
|---|---|
| `test-searchcore-verdict.mjs` | **54 passed, 0 failed** (was 38 pre-delta — new expectations for Items 1–3) |
| `test-attributes.mjs` | **54 passed, 0 failed** |
| `test-searchcore-plural.mjs` | **27 passed, 0 failed** |
| `test-searchcore-feed.mjs` | **37 passed, 0 failed** (corpus raw=22,237, deduped=20,006) |
| `test-searchcore-budget.mjs` | **15 passed, 0 failed** (400 candidates: 45 ms wall; 1,000× `verdictFor`: 30 ms, 0.030 ms each) |
| `test-searchcore-country.mjs` | **25 passed, 0 failed** (still prints: `_worker.js searchPlan({country:'GB'})` returns `[{"big":true}]` — short-circuit STILL PRESENT, D.1 step 2 pending) |
| `test-searchcore-cache.mjs` | **8 passed, 0 failed** |
| `test-searchcore-partners.mjs` | **19 passed, 0 failed** (still prints: `canonUrl()` strips `ref` — D.1 step 7 pending) |
| **Total** | **239 passed, 0 failed** |

### D.4.2 509 harness — 496/509, exact same 13 failures

`node tests/harness-509.mjs` → **496/509**. Failed IDs read from the
results file: **C18, C19, C20, C21, C27, C28, C61, C62, C63, C64, C71,
C72, C78** — exactly the 13 known Section C intent failures, unchanged.
By section: A-relevant 310/310, B-sort 100/100, C-intent 33/39,
C-intent-fix 20/20, C-intent-hit 13/20, C-intent-noise 20/20.

### D.4.3 Before/after harness — matches the claim on every figure

`node tests/searchcore-test-harness.mjs`, corpus raw=22,237 /
deduped=20,006. Two runs by this verifier (figures vary run to run on the
wall-clock `ms` column only; counts are identical both runs):

| Query [country] | NEW passed → top 8 (junk) | Verdict time / n scored |
|---|---|---|
| baby bottles [US] | **5 → 5 (0 junk, weak=0)** | 10–22 ms / 193 |
| bras [US] | **40 → 8 (0 junk, weak=0)** | 1–2 ms / 44 |
| men's socks size 10 [US] | **31 → 8 (0 junk, weak=0)** | 5 ms / 55 |
| drywall screws [US] | **0 → 0 (0 junk, weak=0)** | 0 ms / 5 |
| half inch drywall [US] | **0 → 0 (0 junk, weak=0)** | 0 ms / 1 |
| baby bottles [GB] | **5 → 5 (0 junk, weak=0)** | 10 ms / 193 |
| shoes [US] | **305 → 8 (0 junk, weak=0)** | 18 ms / 331 |

Changes vs. the pre-delta table, all as claimed and all explained by the
delta: bras 37 → **40** (the 3 bralettes), socks 37 → **31** (the 6 hats
gone), shoes 305 unchanged (Trainer watches correctly re-rejected).
Top 8 junk 0 everywhere; weak 0 everywhere. My own corpus probe adds:
**52/52 Allbirds Runners found** for "shoes" (passed=305, runners=52).

## D.5 FLAKE CHECK — the wall-clock margin is genuinely thin; not hidden

The fix agent reported one transient feed-suite timing failure (shoes
`feed_ms` 1633 vs. the 1500 ceiling, `verdict_ms` 18 ms; passed on both
re-runs). I ran the feed suite twice more (both 37/37 pass) and then
instrumented the timing directly (`/tmp/delta-probes.mjs`, same
`searchFeedCandidates` calls the suite times, two runs):

| Query | Run 1 feed_ms / verdict_ms | Run 2 feed_ms / verdict_ms |
|---|---|---|
| baby bottles | 988 / 10 | 1162 / 10 |
| bras | 1092 / 8 | 1046 / 1 |
| men's socks size 10 | 820 / 4 | 943 / 2 |
| drywall screws | 720 / 0 | 922 / 0 |
| half inch drywall | 1184 / 0 | 1275 / 1 |
| **shoes** | **1490 / 25** | **1258 / 17** |

The fix agent's 1633 ms failure is credible: my run-1 shoes figure was
**1490 ms — 10 ms under the ceiling**. `verdict_ms` itself is tiny
(0–25 ms) on every query, so the ceiling is not being consumed by verdict
cost; it is wall-clock time over ~20k candidates under machine load, and
it varies by hundreds of ms run to run (shoes: 1258–1633 observed across
three agents' runs). The suite passes, but the shoes timing assertion has
almost no headroom on this machine and will flake again under parallel
load. That is a test-environment margin problem, not a verdict bug — but
it should not be read as "plenty of headroom". (Separately, the corpus
load line itself varied 856–1815 ms across my runs; that load time is
outside the 1500 ms ceiling.)

## D.6 LOADER / D.1 GATE — still blocked, unchanged from the pre-delta report

Re-checked from files, no guessing:

- `tests/feed-batches/batch-2-feeds.json` still exists as a file only
  (written 2026-12-09 05:37, unchanged since the pre-delta report).
  There is **no batch-2 load-results file** (only
  `test-cj-ee-load-results.json` 04:48 and
  `test-cj-batch1-load-results.json` 05:15, both CJ-only), no file
  matching `*batch2*` / `*batch-2*` / `*loader*` under `tests/`, and
  `site/feedindex.js` / `site/feedreader.js` contain no reference to
  batch-2. The searchcore harness corpus is still batch-1 + CJ merged +
  pilot only (raw 22,237) — batch-2's rows are not in it.
- **No loader completion report exists on disk.** The design's sequencing
  rule (§D) still applies: nothing in §D.1 is applied until the running
  feed-loader agent reports done. Taken as given from the coordinator:
  CJ batch 1 is DONE and live (Cloudflare deploy
  1756461385c645e88fcdae55c4cedc87, GitHub head eaf7dfa2), batch 2 still
  pulling US feeds. Nothing I found on disk contradicts that, and nothing
  on disk advances it.
- **All 7 D.1 patch points are still unapplied**, re-confirmed:
  1. Imports — no `searchcore`/`attributes`/`plans` import in `_worker.js`
     (it still imports only `feedreader.js`, line 2).
  2. `searchPlan()` — line **631** short-circuit still present:
     `if (q.country && q.country !== 'US') return [{ big: true }];`
     (also printed by the country suite).
  3. `enrich()` — still copies only rating/reviews/image/brand/color/
     in_stock/seller (+ price/delivery); `parseGeneric()` never reads
     JSON-LD `category`/`gtin`; no `category, gtin, sku, attrs` kept.
  4. `processSearchResults()` — still `filterSearchResults` +
     `sortSearchResults`, plus the `q.fast` re-sort.
  5. `shopSearch()` — partial still written under the same key with a
     300 s TTL; background fill still ends in a silent `catch (e) {}`.
  6. `feedSearch()` — still `searchFeedItems` + `relevant()` filter +
     `sortSearchResults`, top 8 (line 1676).
  7. `canonUrl()` — still strips `ref` (confirmed by the partners suite
     printout).

## D.7 Updated overall recommendation

**Still do NOT wire this into `_worker.js` yet, and do NOT report it to
the user as tested/fixed yet — but the list of blockers is now shorter,
and only one of them is in the rewrite itself.**

What fix-2 closed (verified independently, not on trust):

1. **Probe F is FIXED** (Item 1 PASS). The Tier 2 head-noun gate rejects
   every accessory shape I constructed — Cleaner, Warmer, Sterilizer,
   Organizer, Nipple, Drying Rack — while real title-only products still
   pass with the claimed scores. Pre-delta blocker §6.1 is gone.
2. **Bralettes and gypsum/plasterboard are FIXED** (Item 2 PASS). Bras
   37 → 40, the 3 real bralettes pass at verdict 2 / score 80, gypsum
   and plasterboard panels pass title-only at score 8, Trainer watches
   are rejected again and shoes is back to 305. The `isJunk` bralette
   change is justified (a bralette is a real bra). One disclosed
   trade-off: a real trainer shoe with no category evidence is rejected
   title-only (score 5); Tier 1 recovers it.

What is still blocking:

1. **Item 3 is PARTIAL — comma/slash combined categories still leak.**
   The albeebaby case is fixed (6 hats → 0, sock 79), and `&`/`and`
   lists work, but a combined category separated only by `,` or `/`
   (`"Shoes, Hats"`, `"Shoes / Gloves"`, `"Socks, Hats"`) still passes
   the wrong member at +50 — proved by my own probes, five cases. The
   brief's "split on , / & / and" misdescribes the code: `,` and `/`
   are segment separators, not list separators. No live leak on the
   current corpus (harness junk 0 everywhere), so this is latent — but
   it is the same bug class as the hats, and the fix is small and
   re-verifiable in minutes. Fix it before wiring, or get an explicit
   decision to accept comma/slash combined categories as a known leak.
2. **Loader gate (design §D) — unchanged, still blocked.** Batch-2 is
   pulled but not merged/loaded into any index, and no loader completion
   report exists on disk. The 7 D.1 patch points are all still unapplied.
   This is the loader's call, not this rewrite's.
3. **Timing headroom is thin** (shoes `feed_ms` 1258–1633 observed vs.
   the 1500 ceiling; `verdict_ms` is 0–25 ms, so this is machine-load
   variance, not verdict cost). Not a blocker for wiring, but the suite
   will flake again under parallel load — worth knowing before anyone
   treats a single red run as a regression.

Unchanged from the pre-delta report and still true: the drywall corpus
gap (0 real screws/panels on disk — correctly 0, not a verdict bug),
the 4 "Kit" promo bras still out (score 25, title-only below-bar), the
13 Section C intent failures untouched by design, and nothing live
verified — all of this is offline, saved-feed-only. After wiring
(separate step, separate approval): live verification before anything is
called fixed to the user.

Correct status to the user, unchanged in substance: "the new search core
is built and verified offline in the test copy; it is not wired in and
not live; the accessory and vocabulary gaps are now fixed, one combined-
category separator gap and the feed loading are still open."

---

# Delta verification (fix-3)

**Verifier:** independent delta-verification agent (did not write the code).
**Date:** 2026-12-09, ~01:25–01:55 EST (file timestamps below in UTC; the
fix-2 delta verification above was written 06:17:41 UTC and fix-3 landed
after it). **Scope:** test copy ONLY —
`~/workspace/goals/ain-shop-voice-only-shopping-app/files/ain-shop-v30-fixed-test/`
**Rules obeyed:** no source file edited; nothing deployed, pushed, or
touched live, on GitHub, on Cloudflare, or in the shared web tree. The only
file written by this verification is this report (plus
`tests/harness-509-results.json`, which the 509 harness itself rewrites on
every run, and three probe scripts in `/tmp`, not in the test copy).
**Spec:** `tests/search-rewrite-design.md`. This section verifies ONLY the
fix-3 delta (the comma/slash separator fix) plus a full regression re-run.
It confirms or corrects the fix-2 section above; it does not rewrite it.

## E.0 Scope check — what changed since the fix-2 delta verification

Files changed after the fix-2 verification report's mtime (2026-12-09
06:17:41 UTC), by `find -newermt`:

- `site/plans.js` — 2026-12-09 **06:20:05 UTC**
- `tests/test-searchcore-verdict.mjs` — 2026-12-09 **06:20:38 UTC**
- `tests/debug-tier2-probes.mjs` — 2026-12-09 **06:20:42 UTC**

Unchanged, as claimed: `site/searchcore.js` still 2026-12-09 06:10:56 UTC
(fix-2); `site/attributes.js` still 2026-12-09 05:58:00 UTC;
`site/_worker.js` still 2026-12-04 17:42:41; `site/feedindex.js` /
`site/feedreader.js` still 2026-12-09 04:48 (the loader's timestamps);
`tests/harness-509.mjs` still 2026-11-17. **The claim "fix-3 edited ONLY
`site/plans.js` (plus the two test files)" holds for source files.**
(`tests/harness-509-results.json` was also re-written — by my own 509 run
in §E.8, not by the fix.)

## E.1 The fix itself — read in code, matches the stated principle

`site/plans.js:209-260`, `resolveCategoryNodeDetail()`, rewritten as claimed:

- Hierarchy is split ONLY on `>` and `\` (line 213:
  `split(/[>\\]/)`). ✓
- Every other separator — `,`, `;`, `/`, `&`, word `and` — splits a list
  within one level (line 217: `split(/[,;/&]/)` + `split(/\s+and\s+/i)`). ✓
- A level is combined unless every listed part resolves to the same node
  or to a broader/narrower kind of the resolved node (the
  `nodesRelated()` ancestor/descendant chain test, line 259). ✓
- A listed part resolving to no node still counts as a different listed
  type (`!other` in the combined test, line 259). ✓
- Within a level the resolver returns the DEEPEST listed node (a node
  that is an ancestor of another resolved node is skipped, lines
  245–252), product node preferred over parts/accessories on ties, then
  first listed. ✓

The root-cause claim about the old code is consistent with the evidence
available: the fix-2 report quoted the old regex `/[>\\/;,]/` (`,`
and `/` in the same class as `>`) and the old comment 'Hierarchy
separators (">", "/", "\\") are not list separators', and reproduced the
fall-through (a hat passing at +50 under `"Shoes, Hats"`). The old code
is overwritten, so this is a quote-against-quote check, not a live diff —
but the fix-2 probes are the independent evidence the old behaviour was
real, and fix-3's new behaviour is verified live below.

## E.2 The six leak probes — all now 0 (reproduced independently)

My own probes (`/tmp/fix3-probes.mjs`), each run 3× with identical results,
plus a re-run of the fix agent's `tests/debug-tier2-probes.mjs` §F7 (same
outcomes):

| Probe | Measured |
|---|---|
| `Wool Beanie Hat` under `"Shoes, Hats"` vs "shoes" | verdict 0, score 0, `no-evidence`, combined:true |
| `Wool Beanie Hat` under `"Hats, Shoes"` vs "shoes" | verdict 0, score 0, `no-evidence`, combined:true |
| `Wool Beanie Hat` under `"Shoes, Hats & Gloves"` vs "shoes" | verdict 0, score 0, `no-evidence`, combined:true |
| `Cotton Gloves` under `"Shoes / Gloves"` vs "shoes" | verdict 0, score 0, `no-evidence`, combined:true |
| `Baby Hat 0-3M` under `"Socks, Hats"` vs "men's socks size 10" | verdict 0, score 0, `no-evidence`, combined:true |
| `Baby Hat 0-3M` under `"Hats, Socks"` vs "men's socks size 10" | verdict 0, score 0, `no-evidence`, combined:true |

**The fix-2 PARTIAL (Item 3) is now fixed.** The comma/slash leak is gone
in every separator order I tried, including reversed order.

## E.3 Controls — all hold exactly as claimed

| Control | Claimed | Measured |
|---|---|---|
| 6 baby hats under `"Hats, Socks & Mitts"` → 0 | 0 | 0 (corpus probe: socks passed=31, hats among passed=0; F6 probe: hat verdict 0, score 0) |
| Size-10 sock under `"Hats, Socks & Mitts"` | 79 | verdict 1, score 79, `category:socks` |
| Size-10 sock under `"Socks, Hats"` | 79 | verdict 1, score 79, `category:socks` |
| `Wool Runner` under `"Shoes, Footwear"` | 55, not combined | verdict 1, score 55, combined:false |
| `Wool Runner` under `"Clothing / Shoes"` | 55, not combined | verdict 1, score 55, combined:false |
| `Wool Runner` under `"Shoes / Boots"` | 55, not combined | verdict 1, score 55, combined:false (resolves to boots node; boots is a narrower kind of shoes, +50) |
| `Wool Runner` under `"Apparel & Accessories > Clothing > Shoes"` | 55, not combined | verdict 1, score 55, combined:false |
| `Wool Runner` under `"Shoes / Socks"` | 0 | verdict 0, score 5, `title-only:below-bar` (combined neutralisation → Tier 2, keyword "runner" alone is below the bar) |

## E.4 My NEW probes — separator forms the fix agent did not test

All from `/tmp/fix3-probes.mjs` (my script, not the fix agent's):

| My probe | Expected per the stated rule | Measured |
|---|---|---|
| `Wool Beanie Hat` under `"Shoes; Hats"` vs "shoes" | 0 (`;` is a list separator) | **0**, combined:true |
| `Baby Hat 0-3M` under `"Socks; Hats"` vs "men's socks size 10" | 0 | **0**, combined:true |
| Size-10 sock under `"Socks; Hats"` | 79 (title head confirms) | **79**, verdict 1 |
| `Wool Beanie Hat` under `"Shoes, Hats / Gloves"` vs "shoes" | 0 (mixed `, /` list) | **0**, combined:true |
| `Cotton Gloves` under `"Shoes, Hats / Gloves"` vs "shoes" | 0 | **0**, combined:true |
| `Wool Runner` under `"Apparel & Accessories \ Clothing \ Shoes"` vs "shoes" | 55 (backslash hierarchy) | **55**, combined:false |
| `Wool Runner` under `"Clothing \ Shoes"` vs "shoes" | 55 | **55**, combined:false |
| `Wool Beanie Hat` under `"Shoes and Hats"` vs "shoes" | 0 (word `and`) | **0**, combined:true |
| `Wool Beanie Hat` under `"Shoes / Socks / Hats"` vs "shoes" | 0 (3-way slash list) | **0**, combined:true |

**One further observation (not a fix-3 failure — pre-existing shared
behaviour):** `Wool Beanie Hat` under `"Shoes \ Hats"` **passes**
(verdict 1, score 50, combined:false). Mechanism: `\` is hierarchy-only,
so the levels are `["Shoes", "Hats"]`; tried last-to-first, `"Hats"`
resolves to no node, so the resolver falls back to the earlier `"Shoes"`
level. The same fallback exists for `>`: `"Shoes > Hats"` also resolves
to shoes, combined:false (checked directly). This is the pre-existing
"unresolvable deepest segment falls back" rule from fix-2, not something
fix-3 introduced, and no corpus category has that shape (see the hat
category list in §E.5 — every hat category is a single segment, e.g.
`"HATS"`, `"Hats & Caps"`, `"Hats, Socks & Mitts"`; none is `"X > Hats"`
or `"X \ Hats"`). Noted as a known limitation of the shared fallback,
not a fix-3 blocker.

## E.5 EDGE 1 — `Baby Bottle Warmer` under `"Baby / Feeding / Bottles"` — CONFIRMED, and stronger than disclosed

Reproduced exactly as claimed, 3× stable:

- `Baby Bottle Warmer` vs "baby bottles", category `"Baby / Feeding / Bottles"` →
  **verdict 2, score 81**, `category:baby-feeding`, combined:**true**.
- The `>` control gives the **identical** verdict: `"Baby > Feeding > Bottles"` →
  verdict 2, score 81 (combined:false there — the last level `"Bottles"`
  names no node, so it falls back to `"Feeding"`; the slash form instead
  treats the whole string as one list `["Baby", "Feeding", "Bottles"]`
  with an unresolvable part, hence combined:true — but the outcome is the
  same either way, because the title contains the head word "bottle", so
  the combined neutralisation does not apply and the pre-existing
  ancestor+head rule (`categoryScoreFor`: ancestor category counts +50
  when the title confirms it) fires).
- A real product under the same shape passes identically: `Lansinoh
  Breastfeeding Bottles 8oz` → verdict 2, score 81.

**Corpus check (mine, all 5 feed files including batch-2 — 2,559 distinct
categories):** **0** categories contain two or more slashes, so no corpus
category has the `"X / Y / Z"` shape at all. The 14 slash categories are
all single-slash pairs that resolve to null (e.g. `"Car Alarms/Remote
Start"`, `"Skorts/Skirts"`, `"Baseball/Softball – Gloves"`) except the
four `"…>Jackets / Outerwear>…"` rows, which resolve to clothing via the
fallback, combined:false. The only corpus rows filed under a baby-feeding
ancestor are one `"Feeding"` row (a Mushie silicone suction bowl — no
"bottle" in the title) and two `"Breastfeeding"` rows (pregnancy pillows
— no "bottle" in the title). **There is no live trigger for this edge on
any corpus on disk**, and the harness confirms it (bottles 5/5, 0 junk).

**Judgement: acceptable known limitation — does NOT block wiring.** The
fix agent's "not a regression" is correct and understates it: the
behaviour is byte-identical under `>` and `/`, so fix-3 changed nothing
here. The honest framing is that this is the pre-existing Tier 1
ancestor+head rule: an accessory filed under an *ancestor* category of
the product passes when its title contains the head word as a modifier.
The parts-node rule (−50) only fires when the feed files the accessory
under a parts/accessories node. That is the same class as the old Probe F,
but with category evidence, and it needs a feed that files accessories
under ancestor categories to trigger. Worth documenting; not worth
holding wiring for.

## E.6 EDGE 2 — reversed slash path `"Shoes / Clothing"` — CONFIRMED, with one finding beyond the disclosure

Reproduced:

- `"Shoes / Clothing"` resolves to **shoes**, combined:false (deepest
  node wins; the ancestor test is order-insensitive, as claimed). `Wool
  Runner` → verdict 1, score 55.
- **New finding (mine): the wrong member does not just resolve — it
  passes on category evidence alone.** `Cotton T-Shirt` under
  `"Shoes / Clothing"` vs "shoes" → **verdict 1, score 50**,
  `category:shoes` (title contributes 0; category alone clears the bar).
  The fix agent disclosed the resolution; the pass is the consequence
  that matters, and it is real.
- Control: the `>` form is order-SENSITIVE — `"Shoes > Clothing"`
  resolves to clothing (deepest level wins), and `Wool Runner` under it
  → verdict 0, score 5. So the order-insensitivity is specific to `/`
  (and `,`, `;`, `&`) lists within one level, not to hierarchies.

**Corpus check:** no corpus category has this shape. Of the 14 slash
categories on disk (loaded + batch-2), **none** pairs two vocabulary
nodes around a slash — every one resolves to null or (via fallback) to
clothing, and none is combined. A reversed slash pair does not exist in
any feed on disk.

**Judgement: acceptable known limitation — does NOT block wiring.** It is
latent only, with zero corpus instances. On the proposed one-line
tightening (strict left-to-right order): it is possible and would be
zero-risk on the *current* corpus (no slash category has two resolvable
parts, so nothing on disk would change), but it is not free in general —
it would also make reversed *comma* lists combined (`"Shoes, Clothing"`
→ combined), which would lose real headless-titled shoes filed under
such a list (a `Wool Runner` there scores 5 title-only and would drop
from 55 to 0). If it is done, it should be scoped to `/` only, where the
hierarchy-vs-list ambiguity lives — and it is a follow-up, not a gate.
The current order-insensitive chain test is the safer default for lists,
and the reversed-path shape is rarer in feeds than the reversed-list
shape. **Do not hold wiring for this.**

## E.7 EDGE 3 — `buildCategoryVocabulary()` still splits on `/[>\/]/` — CONFIRMED, does NOT block wiring

Verified by grep over the whole test copy: `buildCategoryVocabulary` is
defined at `site/plans.js:331` and **called nowhere** — not by
`site/searchcore.js` (which imports `CATEGORY_VOCABULARY`,
`resolveQueryNode`, `resolveCategoryNode`, `resolveCategoryNodeDetail`,
`categoryScoreFor`, `titleHasNodeKeyword`, `titleHasNodeName`,
`titleHasAnyNodeName`, `nodeVocabTokens`, `isPartnerStore` — no builder),
not by the harness, not by any feed suite. `mergeVocabulary` is likewise
uncalled. **The verdict path uses the seed vocabulary only**, as the fix
agent claimed. The function is dead code on the verdict path.

The latent bug is real, and I confirmed it empirically rather than by
reading alone: `buildCategoryVocabulary([{category: 'Shoes / Gloves'}])`
produces a `glove` node with `parent: "shoe"` — a parent/child chain out
of a list. Two further facts, also measured (merged vocabulary via
`mergeVocabulary`):

- Even merged in, `"Shoes / Gloves"` still resolves combined:true
  (seed `shoes` wins the name match; the derived glove's parent is the
  id `"shoe"`, which is *not* the seed id `"shoes"`, so the two nodes
  are unrelated and the combined test fires). The verdict would not
  leak — but the derived vocabulary carries a wrong parent link and a
  duplicate shoe node (`"shoe"` vs seed `"shoes"`).
- Wiring the builder in would also make bare `"Gloves"` resolve to a
  node for the first time (currently null) — a behaviour change in its
  own right, correct in direction (gloves would then contradict a shoes
  query at −50) but unreviewed.

**Judgement: does NOT block wiring.** Nothing on the verdict path calls
it, and even a hypothetical merge does not leak through the verdict.
But it **must** be fixed (same list-splitting as `resolveCategoryNodeDetail`)
or deleted before anyone wires the builder in — it is a trap for the next
agent who assumes the builder and the resolver agree. Follow-up, not a
gate.

## E.8 REGRESSION — full re-run, all numbers recorded by this verifier

### E.8.1 The 8 suites — 254/254, 0 failures (matches the claim exactly)

| Suite | Result (this verifier) |
|---|---|
| `test-searchcore-verdict.mjs` | **69 passed, 0 failed** (was 54 pre-delta — the +15 are exactly the fix-3 checks: 6 hat-category loop + gloves slash 1 + baby-hat 2 + sock 1 + footwear 1 + clothing/shoes 1 + shoes/boots 1 + `>` hierarchy 1 + shoes/socks 1) |
| `test-attributes.mjs` | **54 passed, 0 failed** |
| `test-searchcore-plural.mjs` | **27 passed, 0 failed** |
| `test-searchcore-feed.mjs` | **37 passed, 0 failed** (corpus raw=22,237, deduped=20,006; load 735–823 ms across runs) |
| `test-searchcore-budget.mjs` | **15 passed, 0 failed** (400 candidates: 30 ms wall; 1,000× `verdictFor`: 29 ms, 0.029 ms each) |
| `test-searchcore-country.mjs` | **25 passed, 0 failed** (still prints: `_worker.js searchPlan({country:'GB'})` returns `[{"big":true}]` — short-circuit STILL PRESENT, D.1 step 2 pending) |
| `test-searchcore-cache.mjs` | **8 passed, 0 failed** |
| `test-searchcore-partners.mjs` | **19 passed, 0 failed** (still prints: `canonUrl()` strips `ref` — D.1 step 7 pending) |
| **Total** | **254 passed, 0 failed** |

### E.8.2 509 harness — 496/509, exact same 13 failures

`node tests/harness-509.mjs` → **496/509**. Failed IDs read from the
results file: **C18, C19, C20, C21, C27, C28, C61, C62, C63, C64, C71,
C72, C78** — exactly the 13 known Section C intent failures, unchanged.
By section: A-relevant 310/310, B-sort 100/100, C-intent 33/39,
C-intent-fix 20/20, C-intent-hit 13/20, C-intent-noise 20/20.

### E.8.3 Before/after harness — identical to the fix-2 table on every count

`node tests/searchcore-test-harness.mjs`, corpus raw=22,237 /
deduped=20,006:

| Query [country] | NEW passed → top 8 (junk) | Verdict time / n scored |
|---|---|---|
| baby bottles [US] | **5 → 5 (0 junk, weak=0)** | 9 ms / 193 |
| bras [US] | **40 → 8 (0 junk, weak=0)** | 2 ms / 44 |
| men's socks size 10 [US] | **31 → 8 (0 junk, weak=0)** | 3 ms / 55 |
| drywall screws [US] | **0 → 0 (0 junk, weak=0)** | 0 ms / 5 |
| half inch drywall [US] | **0 → 0 (0 junk, weak=0)** | 1 ms / 1 |
| baby bottles [GB] | **5 → 5 (0 junk, weak=0)** | 9 ms / 193 |
| shoes [US] | **305 → 8 (0 junk, weak=0)** | 19 ms / 331 |

My own corpus probe (`/tmp/fix3-timing2.mjs`, same corpus): socks
passed=31 with **0 hats** among them; shoes passed=305 with **52/52
Allbirds Runners**; bras passed=40 with **3 bralettes**. Every figure
matches the claim.

## E.9 TIMING — the shoes margin is still thin; reported honestly

Feed suite run twice by this verifier (both 37/37 pass), plus my own
instrument replicating the suite's timing loop exactly (two runs):

| Query | Run 1 feed_ms / verdict_ms | Run 2 feed_ms / verdict_ms |
|---|---|---|
| baby bottles | 973 / 12 | 966 / 9 |
| bras | 833 / 1 | 761 / 2 |
| men's socks size 10 | 767 / 4 | 741 / 2 |
| drywall screws | 732 / 0 | 668 / 1 |
| half inch drywall | 1209 / 0 | 1096 / 0 |
| **shoes** | **1459 / 18** | **1126 / 17** |

Bottles are comfortable (966–973 ms vs. the 1500 ceiling). **Shoes is
not: 1459 ms in run 1 is 41 ms under the ceiling.** Across all agents'
observed runs the shoes figure now spans **1126–1633 ms** (prior runs
1490/1258, then 1143/1139; mine 1459/1126), and the fix agent's 1633 ms
run actually failed the assertion once. `verdict_ms` itself is tiny
(17–19 ms), so the ceiling is consumed by wall-clock time over ~20k
candidates under machine load, not by verdict cost — and it varies by
hundreds of ms run to run. **The suite passes, but the shoes timing
assertion has almost no headroom on this machine and will flake again
under parallel load.** That is a test-environment margin problem, not a
verdict bug — but it should not be read as "plenty of headroom", and a
single red timing run should not be treated as a regression. Not a
blocker for wiring.

## E.10 LOADER / D.1 GATE — still blocked, unchanged from the fix-2 report

Re-checked from files, no guessing:

- `tests/feed-batches/batch-2-feeds.json` still exists as a file only
  (written 2026-12-09 05:37, unchanged). There is **no batch-2
  load-results file** (only `test-cj-ee-load-results.json` 04:48 and
  `test-cj-batch1-load-results.json` 05:15, both CJ-only), no file
  matching `*batch2*` / `*batch-2*` / `*loader*` under `tests/`, and
  `site/feedindex.js` / `site/feedreader.js` contain no reference to
  batch-2 (grep count 0). The searchcore harness corpus is still batch-1
  + CJ merged + pilot only (raw 22,237) — batch-2's rows are not in it.
- **No loader completion report exists on disk.** The design's
  sequencing rule (§D) still applies: nothing in §D.1 is applied until
  the running feed-loader agent reports done.
- **All 7 D.1 patch points are still unapplied**, re-confirmed:
  1. Imports — no `searchcore`/`attributes`/`plans` import in `_worker.js`
     (it still imports only `feedreader.js`, line 2).
  2. `searchPlan()` — line **631** short-circuit still present:
     `if (q.country && q.country !== 'US') return [{ big: true }];`
     (also printed by the country suite).
  3. `enrich()` — still copies only rating/reviews/image/brand/color/
     in_stock/seller (+ price/delivery); `parseGeneric()` never reads
     JSON-LD `category`/`gtin`; no `category, gtin, sku, attrs` kept.
  4. `processSearchResults()` — still `filterSearchResults` (line 1520)
     + `sortSearchResults` (line 1523), plus the `q.fast` re-sort.
  5. `shopSearch()` — partial still written under the same key with a
     300 s TTL (`searchCacheS`, line 1610); background fill still ends
     in a silent `catch (e) {}` (line 1619).
  6. `feedSearch()` — still `searchFeedItems` + `relevant()` filter +
     `sortSearchResults`, top 8 (line 1676).
  7. `canonUrl()` — still deletes `utm_source, utm_medium, utm_campaign,
     ref, aref, athbdg` (line 595, confirmed by the partners suite
     printout).

## E.11 Updated overall recommendation

**The rewrite itself is now ready to wire in principle — no rewrite-side
blocker remains — but do NOT wire it into `_worker.js` yet, and do NOT
report it to the user as tested/fixed yet. The one remaining blocker is
the loader gate, which is outside the rewrite.**

What fix-3 closed (verified independently, not on trust):

1. **Item 3 is now PASS, not PARTIAL.** All six comma/slash leak probes
   are 0 (was 5 leaks in fix-2), all controls hold exactly (sock 79/79,
   the four 55s, `Shoes / Socks` 0), and my own new probes for `;`
   lists, mixed `, /` lists, and backslash hierarchies all behave per
   the stated rule. The fix-2 report's one remaining rewrite-side
   blocker is gone.
2. **The three disclosed edges are judged, not just repeated:**
   - (1) Warmer under `"Baby / Feeding / Bottles"` passes at 81 — but
     identically under the `>` form, so it is the pre-existing
     ancestor+head rule, not a fix-3 regression; zero corpus instances
     of the shape, zero live triggers. Acceptable known limitation.
   - (2) Reversed `"Shoes / Clothing"` resolves to shoes, and a T-shirt
     under it passes at 50 on category evidence alone (my finding, beyond
     the disclosure) — but zero corpus instances; the tightening is
     optional, `/`-only if done, and trades against reversed comma
     lists. Acceptable known limitation.
   - (3) `buildCategoryVocabulary()` still splits on `/[>\/]/` — but it
     is called nowhere and the verdict path uses the seed vocabulary;
     even merged in, `"Shoes / Gloves"` still resolves combined:true.
     Must be fixed or deleted before the builder is ever wired in.
     Not a blocker.
3. **Regression is clean:** 254/254 suites, 496/509 with the exact 13
   known failures, the harness table identical to fix-2 on every count
   (bottles 5/5, bras 40, socks 31, drywall screws 0, half inch drywall
   0, shoes 305; top-8 junk 0; 52/52 Allbirds Runners).

What is still blocking:

1. **Loader gate (design §D) — the only blocker.** Batch-2 is pulled
   but not merged/loaded into any index, and no loader completion report
   exists on disk. The 7 D.1 patch points are all still unapplied. This
   is the loader's call, not this rewrite's. Until the loader reports
   done (or someone explicitly decides the patch proceeds without it),
   the correct status is: wiring waits.
2. **Timing headroom is thin** (shoes `feed_ms` 1126–1633 observed vs.
   the 1500 ceiling; `verdict_ms` is 17–19 ms, so this is machine-load
   variance, not verdict cost). Not a blocker for wiring, but the suite
   will flake again under parallel load — do not read a single red
   timing run as a regression.

Follow-ups, none of them gates: (a) consider the `/`-only strict
left-to-right tightening for reversed slash paths; (b) fix or delete
`buildCategoryVocabulary()`'s `/[>\/]/` split before the builder is ever
used; (c) the pre-existing unresolvable-deepest-segment fallback
(`"Shoes > Hats"` / `"Shoes \ Hats"` falls back to shoes) is a known
limitation of the shared resolver — no corpus instance, but it is the
next leak shape if a feed ever files that way.

Correct status to the user, updated: "the new search core is built and
verified offline in the test copy, including the combined-category fix;
it is not wired in and not live, and the feed loading is the one thing
still open before wiring."
