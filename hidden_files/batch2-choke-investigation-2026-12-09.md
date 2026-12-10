# Why live search chokes after the CJ Batch 2 deploy — investigation (Dec 9, 2026, ~11:35 EST)

Investigate-only. Nothing rolled back, deployed, pushed, or changed.

## Short answer
The worker now loads all 43 feed files (54 MB of JSON, 77,498 products) into memory on
every cold search, and the merged index alone eats ~102 MB of the 128 MB Cloudflare
isolate limit. The request then dies with Cloudflare error 1102 ("Worker exceeded
resource limits") about half the time. Paying for Cloudflare Paid would NOT fix it —
the 128 MB memory limit is the same on every plan.

## Evidence

### 1. The code (deploy source `files/ain-shop-shared/web/_worker.js`, lines 1826-1852)
`feedIndex(env)` fetches all 43 paths in `FEED_INDEX_PATHS` **sequentially** (`for...of`
with `await`), `JSON.parse`s each, and merges every entry into one `merged.entries`
object. It is cached in a module-level `feedIndexCache`, so it loads once per isolate —
but **every cold isolate pays the full load again**, and Cloudflare spins up fresh
isolates constantly. It runs inside `processSearchResults`, which is called on every
fresh search (first answer, finish, thin-wave — up to 3 times per search), and inside
`feedItemsLive` for the memory path. `searchIndex` then re-maps all 77,498 entries
into new stand-in objects on every call (`feedindex.js:188-194`).

### 2. Simulation (Node V8, same engine as Workers, local files, read+parse+merge)
| | 3 feeds (Batch 1, worked) | 43 feeds (Batch 1+2, chokes) |
|---|---|---|
| JSON bytes | 6.4 MB | 54.4 MB |
| Identities | 10,376 | 77,498 |
| Wall time | 105 ms | 934 ms |
| JSON.parse CPU | 40 ms | 436 ms |
| Merge-loop CPU | 11 ms | 66 ms |
| Total process CPU | ~100 ms | ~1,034 ms |
| Heap growth | 19.0 MB | **101.9 MB (heap 117.8 MB)** |

Cloudflare isolate memory cap: **128 MB, all plans, not raisable.** The index alone
leaves ~10 MB headroom for the bundle, web results, enrich buffers and scoring
temporaries — and transient peaks are worse (parsing jeulia, 9.4 MB raw, on top of a
merged index already holding tens of MB). The loader's own sim said 84.5 MB and warned
in the `_worker.js` comment block that the next batch "must NOT just be appended" —
the deploy went ahead anyway.

### 3. Live reproduction (Dec 9 ~11:35 EST, fresh searches, same script as the deploy agent)
- `perfume` fresh: **HTTP 503 in 32.7 s** — Cloudflare page titled "Worker exceeded
  resource limits" (error 1102).
- `bras` fresh: **HTTP 200 in 34.1 s, total 6** — all real bras (Target/Macy's/Kohl's,
  web results). No Batch 2 feed items visible.
- Deploy agent's run (~10:29 EST): perfume 0, diecast 0, soccer jersey 503, wedding
  ring 503, bras 503 then 502 `search_timeout`, baby bottles 503, headphones 503/1102.
  Before this deploy (343b3d51, 3 feeds): bras fresh gave 11 real in 30.4 s.

### 4. Cloudflare's own analytics (workersInvocationsAdaptive, ain-shop, Dec 9)
- Before the deploy (09:36, 10:01 EST): all `success`.
- After the deploy (10:30–10:36 EST): **6 of 12 invocations `exceededResources`** —
  half of all search requests killed by Cloudflare for exceeding resource limits.
  (`exceededResources` is the 1102 bucket: CPU or memory.)

### 5. Which limit? (Cloudflare docs, developers.cloudflare.com/workers/platform/limits)
- **Memory 128 MB/isolate — PROVEN binding constraint.** Sim heap 117.8 MB vs cap
  128 MB; intermittency (50% fail) fits memory (depends on isolate warmth, GC timing,
  what else is resident). The 503s land at ~26–34 s because `webSearch` runs FIRST
  (15–25 s of OpenAI calls, pure I/O), and the feed load lands LATE in the request.
- **CPU — secondary suspect, not proven.** Parse is 436 ms; total cold-search CPU
  ~1–3 s. Paid plan CPU budget is 30 s (service shows `usage_model: "standard"`,
  default 30 s) — under that, CPU alone would not kill it. Free plan budget is
  10 ms (with "flexibility" for infrequent overruns) — under that, even the
  3-feed version (40 ms parse) exceeds it yet worked for weeks. Plan could not be
  confirmed: the billing-scope API call is blocked (403 insufficient_scope) and no
  record of a Paid subscription exists. Either way CPU is not the proven killer.
- **Subrequests — plausible secondary mechanism, unproven.** A fresh search makes
  ~9–12 OpenAI fetches + 43 asset fetches + up to 24 enrich page fetches ≈ 76–79
  external fetches vs the Free-plan cap of 50 (Paid: 10,000). `feedIndex` catches
  per-file fetch failures (skips the file) and enrich drops items whose pages cannot
  be read — so a cap hit would produce the HTTP 200 / total-0 symptom (perfume,
  diecast) rather than a 503. Whether `env.ASSETS.fetch` counts toward the external
  50 is not established in the docs. If the account is Paid, this mechanism is moot.

### 6. Why the memory/cached path still works
Cached and month-memory answers skip the live web search and `processSearchResults`;
`feedItemsLive` still calls `feedIndex`, but on a warm isolate the cache is populated
(no load), and any feed failure is swallowed while the remembered answer is served
as-is. (Bras memory path: 200 in 9.2 s, 1 real bra.)

### 7. Pre-existing slowness (separate from the choke)
Fresh searches took ~30 s even on the good deploy (bras fresh 30.4 s). Batch 2 did
not cause the slowness — it turned slow-but-working into slow-and-crashing-half-
the-time.

## Fix options (nothing built, nothing applied)
1. **Roll back now to deploy 343b3d51 (version 28, 3 feeds).** Immediate, restores
   working search, drops the 40 Batch 2 paths live (they stay in GitHub). Rollback
   file ready: `hidden_files/cloudflare-deploy/_worker.bundle.rewrite-6827da78.bak.js`.
   No code change.
2. **Lazy-load feeds per query (recommended fix).** `feedIndex` loads only the feeds
   whose category matches the query (perfume → fragrance feeds; bras → clothing;
   diecast → toys), using a small category→feed map. Per-request load drops from
   54 MB / 43 files to ~2–8 MB / 2–5 files: heap ~10–20 MB, CPU ~50–150 ms,
   fetches ~5. Keeps all 40 feeds live. Needs a code change + tests + deploy;
   queries spanning categories need a fallback (small general set, or no feeds).
3. **Split index / per-category index files (build-time).** Merge feeds into
   per-category JSON files (e.g. `feed-cj-beauty.json`) so the worker fetches 1 file
   instead of N. Same effect as (2), shifts work to build time. Can combine with (2).
4. **Move the index to KV/D1 and query it.** Store products in D1/KV, look up per
   search instead of loading 54 MB into heap. Bigger redesign, more moving parts.
5. **Upgrade to Workers Paid ($5/mo).** Raises CPU to 30 s and subrequests to
   10,000 — but does NOT raise the 128 MB memory limit. Fixes CPU/subrequest
   pressure only; the memory wall remains. **Paying alone does not fix this.**
6. **Chunked/yielded loading.** Load files in chunks with awaits between them to
   stay under CPU burst limits. Does NOT fix memory (merged index still ~102 MB).
   Only helps if CPU is the killer — insufficient alone.
7. **Keep Batch 2 live-but-broken while building (2).** Users hitting the app now
   get 503s about half the time; not recommended without a decision.

## Recommendation to the user
Roll back now (option 1) to restore working search, then build lazy per-query
loading (option 2) and re-add Batch 2 behind it. Do not pay for Workers Paid
expecting it to fix this — it will not touch the memory limit.
