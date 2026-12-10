# CJ product feeds — pull tally

CJ account: ainshop.accessible@gmail.com, company ID 8111386, Superuser.
CORRECTION Dec 8 ~23:58 EST: CJ Account Manager → Find Advertisers → My Advertisers → Active shows **182 Results** (verified by the batch-1 browser task, full list read on screen) — NOT ~85. The old "~70 + ~15" estimate was wrong; the Dec 8 approvals are all present and Active.
Account total: 16,723 product feeds (all advertisers, all statuses — NOT the target).
Target: every PARTNERED advertiser's feed = **182 partners, 318 feeds** (productFeeds filtered by partnerIds, totalCount 318, saved as the map file below).
Method: browser task → CJ Developer Portal token → Hoppscotch POST to https://ads.api.cj.com/query → JSON downloads in pages of 500.
Rule: token values NEVER go in any file or report. Tokens live inside the browser task only.

## DONE

| Advertiser | advertiserId | feed adId | Feed name | Products | Parts | Files |
|---|---|---|---|---|---|---|
| Electronic Express | 7227611 | 17363598 | Electronic Express Products | 6,338 | 13 x 500 + 338 | ~/workspace/browser_downloads/sess-721203960/ (13 files, ~13 MB) |
| Tech For Less | 3297514 | 17299852 | techforless | 5,242 | 11 x 500 + 242 | ~/workspace/browser_downloads/sess-3384155599/ (files -16 to -26, ~7.7 MB) |
| Creality US | 8023201 | 17338512 | (Creality US feed) | 2,151 | 5 x 500 + 151 | ~/workspace/browser_downloads/sess-3384155599/ (files -27 to -31, ~2.8 MB) |

Electronic Express pulled Dec 8, 2026 ~23:28–23:39 EST, verified by parent (all 13 files parse, counts add up to 6,338, each page totalCount 6338). HANDED TO LOADER Dec 8 ~23:43 EST.
Batch 1 (Tech For Less + Creality US) pulled Dec 8, 2026 ~23:47–23:58 EST, verified by parent Dec 8 ~23:59 EST (all 19 files in sess-3384155599 parse; Tech For Less 10x500+242=5,242, Creality US 4x500+151=2,151, every page totalCount matches). HANDED TO LOADER Dec 8 ~23:59 EST.
Map files (sess-3384155599): f1 unfiltered productFeeds p.1 (1,000 rows of 16,723); f2 partnered productFeeds map (318 feeds, 53 KB — AUTHORITATIVE map, loader should parse it); f3 electronics-batch map (31 feeds).

## PIPELINE (user: "add them up. GitHub and TestFlight, all them.")

Every feed pulled goes into the app, not just into files:
pulled + verified → REPORTED to parent right away (file locations + counts) → loader wires it into the app → GitHub push → deploy for TestFlight.
Pulling NEVER waits on the loader: keep pulling store by store, report each feed (or small batch) as soon as it is verified. The loader works in parallel.

## TO DO (fill in as the browser task reports)

Next in line (electronics remainder, ~17,000 products): Creality CA 17338520 (1,348), FR 17338527 (1,108), ES 17338529 (993), DE 17338526 (808), EU 17338532 (759), AU 17338521 (652), UK 17338531 (573), JP 17338524 (518), MX 17338525 (368); Torras 17318316 (799), 17354382 (577), 17354380 (577), 17354381 (577), 17354379 (577), 17355083 (442); Ugreen 17304223 (593), 17304225 (573), 17304226 (486), 17304224 (218), 17301552 (148), 17349699 (60); Aurzen 17290425 (184); Lofree 17365171 (306). Then home, clothing, beauty, toys, sports, and the rest of the 318 feeds, using f2 as the map.
HUGE-FEED FLAGS — DO NOT PULL until the user decides: DHGate UK 17373690 (934,011 products, 1,868 pages); PandaHall JP 15622602 (225,472); The Luxury Closet 13896499 (69,004); DHGate EN 15905114 (16,907), DE 17391197 (10,000), IT 17391194 (10,000), FR 17391196 (10,000), PL 17391189 (10,000). CJ docs say use a page token instead of offset above 10,000 records, so offset paging may not work for those.

| Advertiser | advertiserId | feed adId | Feed name | Products | Parts | Files | Status | Loader |
|---|---|---|---|---|---|---|---|---|
| _to be filled from CJ batch 2_ | | | | | | | | |

## No-feed / zero-product (from batch 1)

| Advertiser | advertiserId | Reason |
|---|---|---|
| Tenergy | 1826017 | Feed "Product Catalog" 10491244, 0 products |
| Mobile Pixels | 5725421 | Three feeds 15258693 / 14483682 / 15258694, all 0 |
| Amazfit US | 5757681 | Two feeds 14506247 / 15805149, both 0 |
| TEAC USA | 7158587 | No feeds returned |
| Samsung HK | 8024378 | No feeds returned |
| VY Jewelry | 7455697 | Feed "VY Jewelry All" 17104237, 0 products |
| MFI Medical | 7227612 | Feed 15890991, 0 products |
| WellBefore | 6106470 | Feed 15296637, 0 products |
| Herbspro | 2750761 | Feed 17364964, 0 products |
| Yarnspirations | 5261328 | Feed 13759646, 0 products |
| travelup | 6248437 | Feed 15644465, 0 products |
| PandaHall | 4295086 | Feeds 15594312 and 15602932, 0 products |
| Zepter Europe | 7341377 | Feed 17124373 (LI), 0 products |

## Running totals

- Advertisers with feeds pulled: 3 (Electronic Express, Tech For Less, Creality US)
- Total products pulled: 13,731 (6,338 + 5,242 + 2,151)
- Feeds handed to loader: 3 (Electronic Express Dec 8 ~23:43 EST; Tech For Less + Creality US Dec 8 ~23:59 EST)
- Feeds wired into app / pushed to GitHub / deployed for TestFlight: 3 — Batch 1 DONE Dec 9, 2026 ~00:38 EST (loader report): merged, tested, 7 GitHub commits (head eaf7dfa2, sync record 70 entries), Cloudflare deploy 1756461385c645e88fcdae55c4cedc87 (current). Live verified: '3d printer' passes with live prices; 'headphones' passes after a dedupe fix (cached answers re-added feed items on repeats — fixed). Unique products across 3 feeds: 10,793 (10,376 identities). GAP: 'laptop battery' products show but live prices never landed (large-page enrichment limit — belongs to the approved search rewrite).
- Partnered advertisers: 182 active; partnered feeds: 318 (map f2). Of the 182, 110 have product feeds: 318 feeds, 12,434,943 products total (from the partnered map, file -14).
- Advertisers with no feed / zero-product feed so far: 13 (see table above)
- Failed pulls: 0 so far

## Notes

- Newly approved Dec 8, 2026 (all confirmed Active in the 182 list): Motel 6/OYO, VY Jewelry, Jeulia Jewelry, MOVA, BIOptimizers, PuroAir, Yarnspirations, Pinemeadow Golf, GraphicAudio, ABBYY Europe, ABBYY USA, Gabiona EU, Kijou, TOPOAK Overland, Amore Mall, OYO Vacation Homes EU. Schweitzer Linen DEACTIVATED Dec 8 — absent, skip it.
- Walmart is NOT in CJ for this account (verified twice Dec 8) — do not look for it.
- GearUP sits under Pending Offers (offered Nov 26, 2026), not partnered — skip unless the user says otherwise.
- HopeGoo, LawDepot and PatchMD show pending replacement offers with "Accept Offer" buttons — DO NOT touch them.
- The browser task cannot update this tally file (no write access from the browser) — it reports batches to the parent, and the parent updates the tally.
- The note file workspace/goals/ain-shop-voice-only-shopping-app/files/cj-electronic-express-feed-note.md was updated by the loader Dec 9, 2026 ~00:38 EST with Batch 1, the dedupe fix, and the corrected counts (182 partners, 110 with feeds, 318 feeds, 12,434,943 products).

## Batch 2 LOADED — built + tested Dec 9, 2026 (loader report, ~08:30–08:53 EST)

- All 41 US feeds verified BY CONTENT (advertiserName, currency, totalCount, map adId cross-check vs file -14-); every count matched the pull table exactly. Raw 138,666 → 123,218 unique rows → 68,899 per-asset identities. With Batch 1: 134,011 merged rows, 77,498 merged identities, 102,643 offers, 43 feeds.
- 40 index assets built (50,363,144 bytes; all 43 assets 57,071,175 bytes). Merged row files in tests/cj-*-merged.json (71.6MB, local only — NOT pushed; 16 MiB snapshot cap).
- Heap sim (worker-faithful: parse one at a time, merge, drop, gc): **84.5MB** vs 128MB isolate limit — under the 90MB threshold, all 40 wired. (Pessimistic sim holding all parsed JSONs alive: 91.6MB.) Next batch must NOT just append to FEED_INDEX_PATHS — needs lazy loading or a split index.
- Lofree 0 products (no asset). Flagged three INCLUDED per user approval: Ugreen NAS 60, Amore Mall 1,550, Bc Babycare 510. Watch Gang uses streamed file ONLY (paged files cover just first 10,000). Aurzen uses paged file 69 (156 is a streaming re-pull). Zero-product files 72, 106, 157, 186, 227 unidentified — not loaded.
- Tests: 509 harness **496/509, zero changes vs baseline** (same 13 Section C failures). test-feedindex 85 checks, 0 fails. Batch 2 load test: no prices in index; in-feed queries real (perfume/wig/video game/diecast/soccer jersey/golf shoes/wedding ring 8/8, sneakers 7/8). NOTE: re-running the Batch 1 load test now shows "bras: 0 results" — changed with the search-rewrite work in feedindex.js, NOT Batch 2; bras/bottles is the separate search-rewrite agent's investigation.
- GitHub pushes DONE (8 commits, sync record 80 entries): ca42b632 (scripts + load results + feed note), 70a735bd (Diecast), 3e0e162e (assets A: Puma Golf, Torras en-US/US, Ugreen US/NAS, Aurzen, HOROW, Click & Grow, Aootek, SwitchBot, MOVA, X-Sense, TOPOAK), 28a11dd0 (assets B: FragranceShop, Homsee, Nortiv 8, Destira, RSE BGMgirl, RSE iseehair, Bc Babycare, VY Jewelry, DurangoBoots, ALLSWIFT, Pinemeadow), 60e16b2d (Perfumania), c5b73286 (GameFly Sales), 7f3f3ef0 (assets D1: GameFly Rentals, SoccerGarage, UNice seo-us-feed), ef1cd7b7 (assets D2: Amore Mall, FUFU&GAGA, Kincmo, Cashmere Boutique, Cobra Golf, UNice, Bruno Marc). 37 of 40 assets pushed.
- NOT pushed: Jeulia (9.4MB), Watch Gang (7.8MB), YUPLAY (5.9MB) — each fails HTTP 413 even alone via push-files (transport cap between 4.9MB, which works, and 5.9MB). No GitHub route for them via this connector; they can still deploy via the Cloudflare assets upload. `_worker.js` NOT pushed: the loader's push attempt was interrupted by a service restart and did NOT land (head still ef1cd7b7, remote _worker.js still blob 4464a2c3 = 52ef45c4 with 3 Batch 1 feed paths). Parent is pushing it.
- NOT deployed: no Cloudflare deploy run, no deployment id. Live worker still wires only the 3 Batch 1 feeds. HOLD Dec 9 ~08:53 EST: parent stopped push/deploy — bras/bottles fix just went live (deploy 343b3d51), parent is closing the GitHub divergence itself.
- Local `_worker.js` (test copy site/ + shared web/, identical) has all 43 paths wired + comment block. FEED_INDEX_PATHS verified = remote 52ef45c4 + loader's wiring edit only (blob check).
- Per-feed (raw → unique → identities): Torras en-US 799→735→733; Torras US 577→546→542; Ugreen US 148→148→148; Ugreen NAS 60→60→60; Aurzen 184→184→49; HOROW US 141→141→141; Homsee 399→399→394; Click & Grow 151→151→130; Aootek 14→14→11; SwitchBot US 21→21→21; MOVA US 158→158→158; X-Sense US 131→131→130; TOPOAK 103→103→103; FUFU&GAGA 1,196→1,062→1,052; Kincmo 988→885→860; Nortiv 8 US 5,000→3,937→171; Bruno Marc US 6,809→5,147→292; ALLSWIFT US 1,374→1,202→41; Destira Snow 342→342→342; Watch Gang 14,232→14,232→12,630; Jeulia 21,554→21,554→2,711; Cashmere Boutique 1,018→943→885; DurangoBoots 2,989→2,314→164; VY Jewelry 1,803→1,540→241; FragranceShop 6,178→4,491→4,472; Perfumania 5,793→4,440→4,334; UNice seo-us-feed 2,567→2,038→1,991; Amore Mall 1,550→1,342→1,339; UNice 627→583→540; RSE BGMgirl 265→265→265; RSE iseehair 214→214→214; GameFly Rentals 5,329→4,088→2,937; GameFly Sales 5,535→4,396→4,034; Diecast 8,555→5,869→5,866; YUPLAY US 11,740→11,740→11,342; Bc Babycare 510→504→82; SoccerGarage 20,127→20,127→2,342; Puma Golf 8,407→6,230→6,214; Cobra Golf 1,020→884→860; Pinemeadow Golf 58→58→58.

## Next batch — pulled, awaiting handoff (Dec 9, 00:00–00:05 EST, files -32 to -64)
- All Creality regional feeds (CA 1,348, FR 1,108, ES 993, DE 808, EU 759, AU 652, UK 573, JP 518, MX 368), Torras (en-US 799, US/UK/CA/SG 577 each, DE 442), Ugreen (UK 593, EU 306).
- BLOCKER: the four 577-product Torras pulls cannot be told apart by totalCount alone — the batch-2 task must say which file is which feed (US/UK/CA/SG) before loading.
- DECISION (user, Dec 9, 2026 ~00:59 EST): US feeds only; skip the giant feeds for now. Giants NOT to pull: DHGate UK 17373690, PandaHall JP 15622602, The Luxury Closet 13896499, DHGate EN 15905114, DE 17391197, IT 17391194, FR 17391196, PL 17391189. Non-US regional feeds already pulled (files -32 to -64) stay as files only, NOT loaded. Batch-2 task told to pull US feeds only; streaming test moved from DHGate EN to a small already-pulled feed (try once, report count/time/query); Product Export is look-only, do NOT create.

## Batch 2 US pull COMPLETE (Dec 9, 2026 ~02:22 EST; browser task ran 23:59–02:22 EST)
- US total with files: 138,666 products (138,606 excluding flagged Ugreen NAS 60). By category: Electronics US 1,768; Home US 3,302; Clothing US 55,121; Beauty US 17,194; Toys US 31,669; Sports US 29,612. Batch 2 overall incl. non-US files-only: 176,031. Batch 1 (13,731) already live.
- Toys US: GameFly Rentals 5,329 (all prices 0.00 USD), GameFly Sales 5,535, Diecast 8,555, YUPLAY US 11,740 (streamed, one call), Bc Babycare 510 (USD, country CN — FLAGGED). Sports US: SoccerGarage 20,127 (streamed, one call), Puma Golf 8,407, Cobra Golf 1,020, Pinemeadow 58.
- Torras 577 files identified: US adId 17354382 files f22-f23 (USD) — ONLY this pair loads; UK 17354380 f24-f25, CA 17354381 f26-f27, SG 17354379 f28-f29 are files only. Identify by adId/currency/sample/size, not folder numbers.
- Streaming works: one POST to https://ads.api.cj.com/query returns a whole feed (Watch Gang 14,232 in 12.6s; Jeulia 21,554 in 11.9s; YUPLAY 11,740 in 8.5s; SoccerGarage 20,127 in 9.5s). Paging capped at 10,000 (limit+offset). DHGate EN streaming returned empty; UNice Klarna live 0 (map said 138).
- Map corrections: 7 advertisers' adIds were wrong in the 318-feed map (counts right): Destira Snow 15555535, Jeulia 15131039, Cashmere Boutique 13739389, DurangoBoots 15490508, VY Jewelry 17105796, KXKshop 17061656/17060328 (0), SilverRushStyle 11264226 (0); Ugreen US 17301552, NAS 17349699; UK 17304223, EU 17304225, FR 17304226, DE 17304224. Ugreen 17304225 returned 306 not 573; Lofree 0 not 306.
- FLAGGED — do NOT load until user decides: Ugreen NAS 17349699 (60, USD, country CN), Amore Mall 17067613 (1,550, USD, country KR), Bc Babycare 17184215 (510, USD, country CN). GameFly Rentals all 0.00 USD prices.
- Skipped per user decision: 8 giants (DHGate UK/EN/DE/IT/FR/PL, PandaHall JP, Luxury Closet) + mirrored/oversize (Lighting New York 300,278; 14 Luxury Closet mirrors; 7 PandaHall mirrors; GAMIVO, Rainbow Shops, Dream Pairs US 44,359, eCosmetics 41,984). Product Export: no subscription created (look-only); picker lists 225 feeds vs 318 in API; no full DHGate UK/EN feeds there. No bulk-download button exists in CJ Account Manager.
- Next: loader merges/loads US Batch 2 feeds (skip flagged three), then GitHub + Cloudflare deploy, coordinated with the search-rewrite wiring deploy so neither clobbers the other.

## Batch 2 DEPLOY (Dec 9, 10:29 EST) — LIVE BUT REGRESSED, needs decision
- GitHub: _worker.js pushed, commit fd3bd1ef77d9e5aa2ee1e25a0ebcc41e516038bc, verified byte-identical (md5 e6966e3d367268f6181ef2e7b4cd8222). Sync record 81 entries.
- Manifest regenerated (137 entries, 43 feed-cj). Assets uploaded in chunks (48.1 MB, 44 files incl. Jeulia 9.4 / Watch Gang 7.8 / YUPLAY 5.9 MB); completion JWT on final chunk.
- Cloudflare deploy e6f75c65 (version 29, 2026-12-09T15:29:39Z). Live bundle SHA matches local (329,442 chars); fix markers + all 43 feed paths verified live. Feed files HTTP 200 live (ugreen-nas, jeulia, watchgang, yuplay, diecast checked).
- LIVE VERIFICATION FAILED — full log hidden_files/live-cj-batch2-verify.log:
  - perfume fresh: 200, total 0, 0 Batch 2. diecast cars fresh: 200, total 0, 0 Batch 2.
  - soccer jersey / wedding ring / bras / baby bottles fresh: HTTP 503 (Cloudflare error page) or 502 {"error":"search_timeout"}.
  - golf shoes fresh: 200, total 2 (Target only), 0 Batch 2.
  - bras memory path still works: 200 in 9.2s, 1 real bra. headphones fresh: HTTP 503 error code 1102 in 10.4s.
  - Before this deploy (343b3d51, 3 feed paths): bras fresh gave 11 real in 30.4s.
- DIAGNOSIS: feedIndex() sequentially fetches + JSON.parses all 43 assets (48 MB, 77,498 identities) per cold isolate, then the deep search needs its CPU too — worker exceeds Cloudflare resource limits (error 1102) and the 30s search timeout fires. The loader's own warning applies: next step needs lazy loading or a split index, not appending to FEED_INDEX_PATHS.
- NOT rolled back (needs user say-so). Rollback path is ready: previous good bundle saved at hidden_files/cloudflare-deploy/_worker.bundle.rewrite-6827da78.bak.js (deploy 343b3d51, version 28) — re-PUTting it restores working search but drops the 40 Batch 2 paths (feed assets stay uploaded, harmless).

## Batch 3 — regional feeds BUILT, not loaded; giants attempted, pull-blocked (Dec 9, 2026 ~18:00 EST)
- Regional (files -32 to -66, already pulled): 17 feeds merged + assets built, 10,903 raw → 10,258 unique ids → 10,072 identities, ~6.5 MB. Creality CA 1,348 / FR 1,108 / ES 993 / DE 808 / EU 759 / AU 652 / UK 573 / JP 518 / MX 368; Torras UK 577 / CA 577 / SG 577 / DE 442; Ugreen UK 593 / EU 306 / FR 486 / DE 218. All with prices + images. Merge script tests/merge-cj-batch3-regional.mjs; assets feed-cj-{creality-ca,fr,es,de,eu,au,uk,jp,mx,torras-uk,ca,sg,de,ugreen-uk,eu,fr,de}.json in ain-shop-shared/web/ (disk only, NOT deployed).
- NOT LOADED into D1 — country routing cannot keep them separate (no country column in products table; feedMatchesForD1 has no country filter; feedMatchesFor hardcodes USD). Measured contamination: Torras UK/CA/SG share 94% of CJ ids with the US feed (offers would merge into US rows); Ugreen UK/EU 0% overlap (new GBP/EUR rows in US results). Per rule 4, report instead of loading. Full report: hidden_files/cj-feeds/batch-3-report-2026-12-09.md.
- Secondary blocker: one-time D1 loader route was removed from the live worker after Batch 1+2; needs re-add with a NEW token + whitelist + live deploy (deploy forbidden until search verification after the $5 upgrade completes).
- Giants: NO pull was possible — CJ token lives only in the browser task; a generic subagent cannot pull. Pull brief for the parent: hidden_files/cj-feeds/batch-3-giants-pull-brief.md. Size verdicts (786 B/row, 500 MB D1 limit, 442 MB free): DHGate UK 934,011 → ~734 MB, CANNOT FIT D1 alone; PandaHall JP 225,472 → ~177 MB fits alone; Luxury Closet 69,004 → ~54 MB fits alone (13 mirrors ~900k total would not); DHGate EN 16,907 → ~13 MB but streaming returned empty before (paging, first 10k only); DHGate DE/IT/FR/PL 10,000 each → ~8 MB each; Lighting New York 300,278 → ~236 MB fits alone; GAMIVO 47,552 / Rainbow 57,095 / Dream Pairs US 44,359 / eCosmetics 41,984 / Herbspro 32,800 / Abracadabra 28,411 all fit. All remaining feeds together ~3.0M rows ≈ 2.4 GB — only a selection fits D1. Write budget is NOT the blocker (Workers Paid 50M/mo).
- Eligible US feeds still unpulled (Batch 3–6 plan, same token blocker): Rainbow 57,095 + GAMIVO 47,552 + Dream Pairs US 44,359 (Batch 3); eCosmetics 41,984 + Herbspro 32,800 + Abracadabra 28,411 (Batch 4); Batch 5 60,967 (5 feeds); Batch 6 ~11,000 (~25 feeds). ~324,000 US products total.
- D1 verified live: 77,498 rows, 60,944,384 bytes (~58.1 MB), 43 feeds, ZERO regional feeds in D1.
- Tests: 509 harness 496/509 (same 13 known Section C failures); 8 new suites 254/254 (feed suite failed one flaky timing check once at 1,797ms, passed 37/37 on two re-runs).
- Nothing pushed to GitHub, nothing deployed live, no Codemagic/TestFlight, no Batch 4.

## Batch 3–6 US pull, part 1 — 7 feeds pulled + verified (Dec 9, 2026, 6:02–7:01 PM EST, browser task)
- Signed in to CJ Developer Portal as ainshop.accessible@gmail.com (user-dictated password used only for that sign-in, not recorded). Token lives only in the browser profile's Hoppscotch authorization; portal lists tokens by name only ("AIN Shop feed 3", "AIN Shop feed", "AIN Shop feed 2", "AIN Shop feed"), values never shown. No advertiser applications, no account/payment/tax/company/partnership changes, no GitHub push, no deploy.
- Method: Hoppscotch POST to https://ads.api.cj.com/query, streaming shoppingProductCatalog shape first; stream empty → paging once (limit 500). Each feed saved as its own raw-response JSON download in ~/workspace/browser_downloads/sess-1520214279/, verified against CJ totalCount + advertiserName/currency from the data itself.
- PULLED + VERIFIED (7 feeds, 255,955 products, all streaming, all USD):
  - Rainbow Shops 14040981 (adv 4615270) — 57,464 (map said 57,095, stale) — f1, 86.7 MB
  - GAMIVO INT 15857927 (adv 6086371) — 48,065 (map 47,552) — f2, 28.3 MB
  - Dream Pairs US 15454440 (adv 6258731; data name "Dream Pairs, Bruno Marc, Nortiv 8 & Allswiff Shoes") — 44,359 (map exact) — f3, 57.9 MB
  - eCosmetics.com 14096339 (adv 5384937) — 42,137 (map 41,984) — f4, 49.6 MB (line count read 42,138, 1-row diff, likely a product's text spanning two lines)
  - Herbspro.com 13784153 (adv 2750761) — 32,800 (map exact) — f5, 24.0 MB
  - Abracadabra NYC 17278691 (adv 7889430) — 28,418 (map 28,411) — f6, 31.0 MB
  - Yarnspirations 13759646 (adv 5261328) — 2,712 (map said ~4,918, wrong; live totalCount 2,712) — f7, 2.5 MB
- SKIPPED, empty (stream empty, paging once also empty): Trinity Road Websites / Feedonomics 153458993 (adv 2871603, productCount 18,554 listed, lastUpdated 2023-09-22 — this ONE feed covers both the "Trinity Road Catholic ~20,420" and "Feedonomics ~18,554" line items; map's 20,420 wrong/stale); GreaterGood 15139062 (adv 4046728, "Charity USA - ARS Product Feed", productCount 0, map said ~12,160 — wrong, feed is empty). No files saved.
- NOT FOUND: Nilight (~4,915) — no match in productFeeds windows offset 0 and 5000 (limit 5000 each); paging caps at limit+offset 10,000 (offset 10000 returns 400 "Cannot page past 10,000 records"), so records beyond 10,000 are unreachable by offset; Nilight may sit there or under a different name.
- NOT YET ATTEMPTED (run hit ~1 hour, partial progress reported as assigned): ~25 small US feeds (~11,000 products, adIds/names not yet identified) and ALL of section B giants — DHGate UK 17373690 (934,011, cannot fit D1), PandaHall JP 15622602 (225,472), Luxury Closet 13896499 (69,004) + 13 mirrors, DHGate EN 15905114, DHGate DE/IT/FR/PL, Lighting New York 17013501 (300,278), PandaHall mirrors (6), DHGate category feeds. Follow-up browser run launched Dec 9 ~19:01 EST in the same window (tabs t1/t2 left open). HELD, not pulled: TikTok Shop US, TicketNetwork, GearUP, HopeGoo, LawDepot, PatchMD.
