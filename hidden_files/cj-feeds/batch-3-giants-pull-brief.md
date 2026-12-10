# Browser task brief — CJ Batch 3 giants + Batch 3–6 eligible US feeds

Hand this whole brief to a browser task (parent agent launches it; subagents
cannot run a browser). Sites: developers.cj.com, cj.com (members.cj.com),
hoppscotch.io. Follows the same method as the Batch 2 brief
(`browser-task-brief.md`) — read that file first for the account, token rules
and the corrected GraphQL queries. This brief adds only the feed list and the
giant-specific method.

## Why this exists

Batch 1 + Batch 2 pulled every pullable US feed (43 feeds, 77,498 identities
in D1). The user said Dec 9, 2026 ~17:51 EST: "If you could do it, do it.
Don't have to leave it out. But if you can't, don't have to" — and added: give
the big ones a real attempt too. A generic subagent cannot pull these because
the CJ Personal Access Token lives only in the browser task. This brief is the
pull job for the browser task.

## Rules

- Sign in to CJ as ainshop.accessible@gmail.com (AIN Shop, company ID
  8111386, Superuser). Do NOT apply to any advertiser. Do NOT change any
  account, payment, tax, company, or partnership settings. Pulling and saving
  only. No GitHub push, no live deploy.
- NEVER include the token value in any report or file, and never store it in
  a file.
- Report each feed AS SOON AS it is pulled and verified — advertiser, adId,
  product count, file locations — and update the tally file
  (`hidden_files/cj-feeds/tally.md`). Do not wait until all feeds are done.
- If the browser task runs long, finish the feeds done so far, update the
  tally, and report partial progress — the parent will re-launch for the rest.

## Method — streaming first, paging fallback

Streaming (verified Dec 9, 2026, Batch 2): one POST to
https://ads.api.cj.com/query returns a whole feed with no paging — verified up
to 20,127 products in ~10s (Watch Gang 14,232 in 12.6s; Jeulia 21,554 in
11.9s; YUPLAY 11,740 in 8.5s; SoccerGarage 20,127 in 9.5s). Use the
shoppingProductCatalog shape from the Batch 2 report, not the paged
shoppingProducts shape. If a feed's stream returns empty, try paging ONCE
(limit 500, offset 0..9500 — paging caps at limit+offset 10,000); if paging
also fails or returns empty, SKIP that feed and report it exactly (feed, adId,
what was tried, what came back).

Known: DHGate EN streaming returned empty in the Batch 2 attempt — expect to
fall back to paging for it (first 10,000 only).

For each pulled feed, save the raw response as its own browser file download
(JSON), same as Batch 2. Verify totalCount on the response and that the saved
rows add up. Record advertiserName and currency from the data itself — do NOT
trust the map alone (Batch 2 found 7 wrong adIds; Ugreen 17304225 returned 306
not 573; Lofree returned 0 not 306).

## Feed list — pull in this order

### A. Eligible US feeds (Batch 3–6 plan) — US, USD, loadable into D1 as-is

| Feed | adId | Products |
|---|---|---|
| Rainbow Shops | 14040981 | 57,095 |
| GAMIVO INT ("All products USD") | 15857927 | 47,552 |
| Dream Pairs US ("Dream Pairs Product Feed for US") | 15454440 | 44,359 |
| eCosmetics.com | 14096339 | 41,984 |
| Herbspro.com | 13784153 | 32,800 |
| Abracadabra NYC | 17278691 | 28,411 |
| Batch 5: Trinity Road Catholic | (look up in productFeeds) | 20,420 |
| Batch 5: Feedonomics | (look up) | 18,554 |
| Batch 5: GreaterGood | (look up) | 12,160 |
| Batch 5: Yarnspirations | (look up) | 4,918 |
| Batch 5: Nilight | (look up) | 4,915 |
| Batch 6: ~25 small feeds | (look up) | ~11,000 total |

Total A: ~324,000 products. All fit D1 together with what's already there
(77,498 rows / 58 MB now; +324k rows ≈ +255 MB → ~313 MB total, under the
500 MB limit).

### B. Giants — try streaming, then paging; report each result

| Feed | adId | Products | Note |
|---|---|---|---|
| DHGate UK | 17373690 | 934,011 | **Expect it to fail the size test even if the pull works:** ~734 MB in D1, over the 500 MB limit alone. Pull it anyway if streaming works (file on disk is useful for a future storage design), but report clearly that it CANNOT be loaded into D1 as-is. |
| PandaHall JP | 15622602 | 225,472 | Fits D1 alone (~177 MB). JP-only / JPY — needs country routing before loading. Pull it. |
| The Luxury Closet | 13896499 | 69,004 | Fits alone (~54 MB). Pull it. |
| DHGate EN | 15905114 | 16,907 | Streaming returned empty before — expect paging, first 10,000 only. |
| DHGate DE | 17391197 | 10,000 | Non-US (EUR) — routing blocks loading; pull it. |
| DHGate IT | 17391194 | 10,000 | Same. |
| DHGate FR | 17391196 | 10,000 | Same. |
| DHGate PL | 17391189 | 10,000 | Same. |
| Lighting New York | 17013501 | 300,278 | Fits alone (~236 MB), tight with everything else. Pull it. |
| Luxury Closet mirrors (13 more feeds, ~63–73k each) | list via productFeeds for the advertiser | ~900k total | Pull each; report adId + count per mirror. Loading ALL of them would be ~700 MB — over the D1 limit; only one (or a deduped merge) fits. |
| PandaHall mirrors (6 more feeds) | list via productFeeds | ~225k each | Pull each; report adId + count. Same size warning as Luxury Closet mirrors. |
| DHGate category feeds | list via productFeeds | various | Pull each; report adId + count. |

### C. HELD — do NOT pull (needs the user's say-so first)

- TikTok Shop US, adId 17099898, 138,743 (US marketplace, giant-scale).
- TicketNetwork, adId 13378336, 183,867 (travel tickets, not products).
- GearUP, HopeGoo, LawDepot, PatchMD — pending offers, never pull.

## Report back

Per feed: advertiser, adId, product count, currency, file locations, stream
vs paging, time taken. Any feed that failed, with the exact failed step. Any
feed whose count disagrees with this brief's table. Whether the tally file was
updated. No token values anywhere in the report.
