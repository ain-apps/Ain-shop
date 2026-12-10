# v48 — speed squeeze + greet-by-name (Dec 10, 2026)

Status: LIVE. Worker version 45, deploy `2dd69402-5a77-43a3-bd25-fcbf83e2a81a`,
modified 2026-12-10T19:07:04Z (14:07:04 EST). GitHub commits `5ce06502`
(code, 7 files) + `f9d42ff5` (CJ feed JSONs batch 1, 9 files) + `72b2b8d4`
(CJ feed JSONs batch 2, 8 files), sync record 90 → 93 entries.
509 harness 496/509, same 13 known Section C failures (unchanged).

## What went live

- Speed squeeze (worker): sweep `Promise.all` over stale rows, openSession /
  aiIntent / aiTurn parallel heads, enrich `mapLimit` 4 → 10, shopSearch
  parallel heads, popular + month-memory recheck overlapped with
  `feedItemsLive` (`feedP`), monthmemory `mapLimitLocal` 4 → 10.
- Name greeting (on-device only): new `name.js` (asked once, stored in
  localStorage `bain:name`, never sent to any server — no fetch in the
  file, `forAI()` returns `''`, turntalk/ai intercept the answer before
  any request body), `turntalk.js` (`listenLine`, `micLive expectingName`,
  `handleNameAnswer`, name intercept), `ai.js` (local greeting at
  `opened()`, nameTurn intercept, greeting echo guard, `speech_started`
  barge-in), `app.js` (typed name command `BAIN_NAME.typed(v)`),
  `pages/index.html` (`name.js` script tag + Settings name field with
  Save / Forget buttons).
- Barge-in scoped fix in `turntalk.js`: general `bargeIn` restored
  byte-identical to the Dec 6 fix-3 version (final transcript only, 3+
  words, not echo; interim never cuts); new `bargeInGreeting()` cuts only
  while the mic-live greeting/ask line is playing.
- Cosmetic fix before push: `name.js` header changed from "TEST COPY
  ONLY, Dec 10 2026" to "live since v48, Dec 10 2026". Nothing else.

## GitHub push notes

- First single push of all 24 files (7.3 MB) failed HTTP 413 (request
  body too large) — the MCP transport limit is below the snapshot
  16 MiB limit. Split into three pushes: code (7 files, ~740 KB),
  feeds batch 1 (9 Creality files, ~3.9 MB), feeds batch 2 (8 Torras +
  Ugreen files, ~2.6 MB). All three succeeded. Next push with large
  feed JSONs: split the same way, or push feeds separately.
- The 17 feed JSONs (Creality/Torras/Ugreen country variants) are new
  files in the shared tree since v47; they were included because the
  tree is the deploy source and the asset manifest now serves them.
- Remote verified byte-identical for all 7 code files + 1 feed spot
  check (feed-cj-creality-au.json) at head `72b2b8d4`.

## Deploy notes (for the next deploy)

- Bundle rebuilt with esbuild (`--bundle --format=esm --keep-names
  --sourcemap`, absolute paths):
  `hidden_files/cloudflare-deploy/_worker.bundle.d1.js`, 348,418 bytes,
  sha256 `a06ba6a43f9e48335e084d3321a436cc82dc7997a08a1e86c3986d78ca1352bb`.
  Old v47 bundle backed up as `_worker.bundle.d1.pre-v48.js`.
- Asset manifest regenerated (`manifest.json`, 137 → 155 entries,
  hash = sha256[:32], `_worker.js` excluded by `.assetsignore`); old
  manifest backed up as `manifest.pre-v48.json`. Changed assets (23
  buckets) uploaded HTTP 201: app.js, ai.js, turntalk.js,
  monthmemory.js, name.js (new), pages/index.html, 17 feed JSONs.
- ARG-LIMIT WARNING, worse than v47: gzip+base64 is now 129,320 chars
  and the minimal-wrapper arguments JSON was 130,788 bytes — only 284
  bytes of headroom under the 131,072-byte CLI limit. It fit this time,
  no minify needed. The next version almost certainly will NOT fit.
  Then: rebuild the bundle minified (`--minify`, keep `--keep-names`),
  or fetch the bundle into the sandbox from a hosted copy (fetch
  exists in the sandbox — verified in v47). `deploy-v48-put.py`
  already exits `STILL_TOO_LONG` before calling the CLI if the args
  exceed the limit.
- Marker-check correction: the fetch script's `hasSweepParallel`
  marker (`Promise.all(pages.map`) is wrong — that string is in
  `harvestWalmart`, which is dead code (never called) and esbuild
  tree-shakes it out of the bundle. The real squeeze site is
  `Promise.all(rows.map` in `sweep()`; it IS in the live bundle
  (verified in the local bundle). Likewise `hasListenLine` /
  `hasNudge` / `hasGreetWatchdog` are false against the bundle because
  those strings live in the served assets (ai.js / turntalk.js), not
  the worker — they are verified from the served assets instead (all
  true, see below). Fix the marker strings next time.

## Live confirmation (served assets + live bundle)

- Live bundle len 348,308 (= local 348,418 minus 110 UTF-8 multi-byte
  chars counted as single code units — same pattern as v47, no data
  loss). Version 45. Markers true: filterWithCore, titleHeadNoun,
  head-confirmed, all five split-DB bindings, indexFirstApplies,
  sc:v31u, mapLimit(list, 10 (enrich), mapLimitLocal(items, 10
  (month-memory), feedItemsLive, feedP (overlap).
- Live assets, all byte-identical (md5) to local: name.js (14,000
  bytes; markers bain:name, BAIN_NAME, "live since v48"), turntalk.js
  (74,686; listenLine, bargeInGreeting, _expectingName, isNameAnswer),
  ai.js (225,863; BAIN_NAME, expectingName, nameTurn), monthmemory.js
  (9,305; mapLimitLocal(items || [], 10), app.js (43,092;
  BAIN_NAME.typed — typed name command), pages/index.html (18,490;
  name.js script tag, nameInput field).
- Tap/beep/greeting behaviour on a phone cannot be tested from here —
  only he can test it himself. Nothing is called fixed until he does.

## Live fresh-search verification (3 searches, Dec 10 ~14:08 EST)

| Search | Time | n | Source | v47 |
|---|---|---|---|---|
| men's socks size 10 | 2.1 s | 100 | feed_index | 4.7 s |
| bras | 1.9 s | 100 | feed_index | 5.1 s |
| perfume | 1.4 s | 100 | feed_index | 1.6 s |

All three index-first, all real products (socks: Rainbow Shops,
Abracadabra NYC, Cashmere Boutique, SoccerGarage; bras: Momcozy,
Mamas and Papas, Rainbow Shops; perfume: FragranceShop, Perfumania,
Rainbow Shops). Squeeze effect: socks 4.7 → 2.1 s, bras 5.1 → 1.9 s,
perfume 1.6 → 1.4 s.

## Files

- Deploy driver: `hidden_files/cloudflare-deploy/deploy-v48-put.py`
  (minimal-wrapper PUT; args 130,788 bytes, 284 headroom).
- Live markers: `hidden_files/cloudflare-deploy/fetch-live-v48-markers.py`
- Live verify: `hidden_files/live-v48-verify.mjs` + `.log`
- Push manifests: `hidden_files/github-push-manifests/manifest-v48-files.txt`
  (all 24, NUL-delimited — too big for one push), `manifest-v48-code.txt`,
  `manifest-v48-feeds1.txt`, `manifest-v48-feeds2.txt`
