# AIN Shop v46 — bottle fix + group testing (Dec 10, 2026)

Approved work (user said yes Dec 10 morning; "do some more testing for the items").
Deployed live Dec 10, 2026 ~08:38 EST, deployment `05fb0f9e16a544e7a245ea4792e05a19`.
Live bundle sha256 `7734251f25f4711dd40abc1047c9a2ec6741dd3e2717caf0bca12103eff5fe8f`
(345,160 bytes), verified byte-identical to local after deploy.

## What changed (general rules only, nothing per-item)

1. **Tier 1 head-noun gate** in `site/searchcore.js`: a same-node category can no
   longer carry a web title whose head noun does not confirm the product
   (`category-only-head-mismatch`). Before the fix, "Baby Bottle Sterilizer",
   "Baby Bottle Measuring Cup" and "Baby Bottle Warmer" filed under "Baby
   Bottles" scored 81, verdict 2; now verdict 0 for web source. Feed rows keep
   the old behaviour (their category is the store's own filing). Real bottles
   and "Wool Runner" for shoes kept. Known cost, locked in by test: a web title
   ending in a variant tail ("Baby Bottle Gen 2") is dropped; the same title
   as a feed row passes.
2. **`.co.uk` store-name fix** in `site/_worker.js` `storeName()`: two-part public
   suffixes (`.co.uk`, `.com.au`, …) now take the label before the suffix.
   Before, every UK store showed as "Co" (seen live Dec 10 on GB bottles/shoes).
3. **Cache key bumped** `sc:v31s` → `sc:v31t` in `site/_worker.js`.

Mirrored byte-identical test copy → shared tree (`files/ain-shop-v30-fixed-test/site/`
→ `files/ain-shop-shared/web/`) for `searchcore.js` and `_worker.js`.
Bundle rebuilt with esbuild (`--bundle --format=esm --keep-names --sourcemap`,
absolute paths). Old bundle backed up as `_worker.bundle.d1.pre-v46.js`.
Built on top of the v45 redeploy (deployment `0abde1f3`, video-games fix) — not
clobbered; all v45 markers present in the v46 bundle.

## Tests (test copy first)

- Verdict suite 84/84 (was 69, +15 new gate checks).
- All other searchcore suites green: budget 15, cache 8, country 25, feed 37,
  nodeless 18, partners 19, plural 27, d1-feed 9, d1-index-first 29, cap100 34,
  feedindex pass — 233 searchcore checks total.
- 509 harness: **496/509, same 13 known Section C failures**
  (C18, C19, C20, C21, C27, C28, C61, C62, C63, C64, C71, C72, C78).

## Live verification (Dec 10, 2026 morning EST; log `hidden_files/live-v46-verify.log`)

Fresh searches (live path, ~45–67 s each — live store-page loading, not the database):

| Item (group) | Time | Total | Real | Junk / notes |
|---|---|---|---|---|
| Baby bottles US fresh | 61.4 s | 7 | **5 real** | 2 accessories still slip through (see residual 1) |
| Bras fresh | 55.0 s | 5 | **5 real** | Thin but clean; no trombone book/DVD this time |
| Baby bottles GB fresh | 44.8 s | 0 | 0 | Intermittent — see GB finding |
| Men's socks size 10 fresh | 67.1 s | 21 | **21 real** | 9+ stores incl. feed stores Dream Pairs, Bruno Marc, Nortiv 8, SoccerGarage |
| Drywall screws fresh | 52.4 s | 17 | **17 real** | Grip-Rite, Walmart/Lowe's/Home Depot |
| Dress fresh (clothes) | 65.1 s | 12 | 10 real | 2 junk: Wayfair "Lady in Dress" framed print; Best Buy "Dress Gray - DVD" |
| Headphones fresh (electronics) | 52.7 s | 38 | 38 real (top 12 checked) | Mostly Electronic Express, priced, store-page checked |
| Blender fresh (kitchen) | 56.4 s | 22 | 22 real (top 12 checked) | Electronic Express, Wayfair, Best Buy, Home Depot, Menards, Target |
| Lego sets fresh (toys) | 58.3 s | **0** | 0 | Query-head pack-word defect — see residual 2 |
| Nintendo Switch game fresh (games) | 50.7 s | **0** | 0 | Undiagnosed — see residual 3 |
| Lamp fresh (house) | 57.1 s | 22 | ~22 real | Mostly table lamps; several Tech For Less projector/replacement lamps are lamp-family but not table lamps |
| Video game (repeat, month memory) | 1.7 s | 7 | 7 real | YUPLAY |
| Perfume (repeat, month memory) | 3.3 s | 13 | 13 real | FragranceShop/Perfumania |

### Per-group tally
- **Clothes:** dress 10/12 real.
- **Games:** repeat 7/7 real; fresh "nintendo switch game" 0.
- **Toys:** "lego sets" fresh 0.
- **Electronics:** headphones 38, all real (top 12 checked).
- **Kitchen:** blender 22, all real (top 12 checked).
- **House:** lamp 22, mostly real (projector-lamp noise).
- **Baby:** bottles US fresh 5/7 real (was 0 real of 2 in v45); GB fresh 0.

## Baby bottles — what the fix did and did not do

US fresh went from 0 real of 2 (measuring cup, sterilizer) to **5 real of 7**:
Dr. Brown's $6.99 Target, MAM $12.99 Target, Comotomo 2pk $29.99 + 5oz $14.99
Albee Baby, Pigeon 2pk Albee Baby.

## Baby feeds loaded into D1 (separate job, same morning)

Report: `hidden_files/baby-feeds-d1-load-2026-12-10.md`.
- **Bc Babycare was already loaded** — 82 identities in D1, 0 missing. Its 5
  bottle rows were already there.
- **Batch 3 baby stores loaded: +4,310 rows.** All 23 stores on disk
  (Frida, Baby Brezza, Maxi-Cosi, Momcozy, Kyte Baby, and the rest) plus
  takingcarababies.com. 4,594 source rows → 4,310 unique identities.
- **D1 total: 77,498 → 81,808 rows** (~64.3 MB, well inside the 500 MB limit).
- Bottle rows in D1: ~217 mention "bottle", ~12 real baby bottles (5 Bc Babycare
  + ~7 new: MAM Anti-Colic set, Tommee Tippee Anti-Colic ×2, SipEase feeding
  bottle, Momcozy storage bottles, plus 2 borderline). The rest are accessories.
- The load used the D1 REST import API (the `/api/admin/load-feed` route was
  removed from the live worker after Batch 1+2, so no deploy was needed).
- **Verification of the load is PARTIAL:** total 81,808 confirmed live and the
  first 2,000 rows checked per-feed, but the final per-feed counts for all 24
  feeds could not be confirmed — the verification script
  (`hidden_files/cj-feeds/verify-baby-feeds-d1.py`, read-only) hit an approval
  card that timed out twice. It still needs one tapped approval to run.

## Baby bottles — repeat probes after the feed load

Log: `hidden_files/live-v46-baby-repeat.log`.
- **"baby bottles" repeat: 8.3 s, 2 items, from month memory** (memory answers
  before the index by design). 1 real (Dr. Brown's 6pk $29.99 Target), 1
  accessory (Baby Brezza Instant Water Warmer $69.99 — head noun "warmer",
  slipped through the memory path's recheck).
- **"baby bottle" (singular) repeat: 21.2 s, 3 items, web search, partial.**
  0 real: 2 UNice hair-gel junk ("1 Bottle 38ml" — head noun reads "bottle")
  + the same Baby Brezza warmer. **It did not answer from the D1 index**:
  `indexFirstSearch` needs ≥10 D1 candidates (`indexFirstMin || 10`) and
  "baby bottle" matched fewer than 10, so it fell through to the live web
  search. Even with the baby feeds loaded, bottles are borderline for the
  index threshold (~12 real bottles in D1). Open finding, not fixed here.

## GB baby bottles — cause (reported before any GB fix)

The GB path is **not broken wholesale — it is intermittent**. GB gets deep legs
(amazon.co.uk, argos.co.uk, tesco.com, sainsburys.co.uk, asda.com) plus an open
leg from `planForCountry('GB')`; index-first, feed, and memory paths are
US-only by design, so GB depends entirely on the live web search, which varies
run to run: 5 real bottles one run (Tommee Tippee, MAM, ~48 s), 0 the next
(44.8 s). No GB index exists — the 17 non-US Batch 3 feeds are built but not
loaded because the app has no country filter yet. Next step is a decision:
load GB feeds behind a country filter, or accept live-path variance. Do not
load non-US feeds without the country filter.

## New residuals — need a decision, NOT fixed silently

1. **Tail leak (bottles):** NCVI sterilizer/dryer $119.99 Best Buy and DHMHD
   bottle sleeves (Lowe's) still pass via Tier 2 `title-only:head-confirmed`
   because their titles END in a capacity/tail phrase ("Up to 8 Bottles",
   "Glass Bottles") so the head noun reads "bottle". Candidate general fix:
   strip a trailing capacity clause in `titleHeadNoun`. Needs tests + re-verify.
2. **"lego sets" fresh 0 (toys):** `parseQueryAttrs` sets head = last content
   word, so "lego sets" has head "set" — a pack word. Real LEGO titles never
   say "sets" as their head (or their head noun is "building" etc.), so the
   filter drops (nearly) everything. Candidate general fix: drop trailing pack
   words (`set`, `sets`, `pack`, `bundle`, `pair`, `pairs`, `piece`, `pieces` —
   mirroring the title-side `HEAD_NOUN_SKIP` pack words) from content words
   when more than one content word remains. Needs tests (including "chess set"
   / "dinnerware sets") + re-verify.
3. **"nintendo switch game" fresh 0 (games):** undiagnosed. In theory the
   video-games node keywords (nintendo, switch) should let game titles pass;
   needs diagnosis (raw candidates vs filter) before any fix.
4. **Dress junk:** "Lady in Dress" framed print and "Dress Gray - DVD" —
   head noun literally reads "dress" after the dash suffix is stripped; same
   known residual family as the trombone book.
5. **Index threshold:** baby bottles (~12 real D1 rows) sit below the
   `indexFirstMin` of 10 matching candidates for some phrasings, so repeats
   can fall through to the slow web search. Memory answers first when it has
   a hit; the memory path's recheck let a warmer through (see repeat probe).

## Files pushed to GitHub (ain-apps/ain-shop, main)

- `ain-shop-shared/web/searchcore.js`, `ain-shop-shared/web/_worker.js`
- `ain-shop-v30-fixed-test/site/searchcore.js`, `ain-shop-v30-fixed-test/site/_worker.js`
- `ain-shop-v30-fixed-test/tests/test-searchcore-verdict.mjs`
- `ain-shop-v30-fixed-test/tests/harness-509-shared-results.json`
- `hidden_files/v46-bottle-fix-report-2026-12-10.md`
- `hidden_files/live-v46-verify.log`, `hidden_files/live-v46-baby-repeat.log`
- `hidden_files/baby-feeds-d1-load-2026-12-10.md`
- `hidden_files/cj-feeds/build-baby-feeds-sql.py`,
  `hidden_files/cj-feeds/import-baby-feeds-d1.py`,
  `hidden_files/cj-feeds/verify-baby-feeds-d1.py`

## Open items carried forward

- D1 baby-feed verification needs one tapped approval (read-only script).
- Decisions needed: tail-leak fix, lego pack-word fix, Nintendo Switch game
  diagnosis, GB feeds behind a country filter (or accept variance).
- Split-D1 games retry is a separate effort, still running elsewhere.
- Nothing is called fixed until the user tests it himself.
