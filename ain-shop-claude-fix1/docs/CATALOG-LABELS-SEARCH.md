# Catalogue labels + label search (Dec 23, 2026) — TEST ONLY

Nati approved Dec 23: "Catalogue everything possible." This branch adds free labels for every product row plus a test search that uses them. **Live is untouched.** Live has no `BAIN_DB_LABELS` binding, so live keeps the old search no matter what.

## What is in the branch
| File | What it does |
|---|---|
| `producttypes.js` | Shared product-type dictionary: 389 kinds, each with a department, an optional parent kind, and customer words (tie = necktie, couch = sofa, trainers = sneakers…). It also holds the free labelling rules (type, department, gender, colour, size, set vs piece, pack count, store default) and the request reader `parseRequest()`. The server and the offline labeller use this same file. |
| `labelsearch.js` | TEST label search over the labels DB (FTS5/BM25), with hard type, department, gender, brand and set gates, an honest nothing, unknown rows ranked lower, the same item in other sizes/colours grouped, the free rerank, and the test-only sponsored rule. |
| `_worker.js` | `indexFirstSearch` uses label search when the binding exists and the switch is not `old`. If label search cannot answer, the old title search runs unchanged. |
| `tools/catalog/*` | Offline pipeline: raw feed scan → local catalogue copy → labelling → SQL export → TEST DB loader (refuses all live DB ids). |
| `tests/search-300.json`, `tests/run-search-300.mjs` | 360 spoken requests with hand-written judges, and a runner that drives the real worker offline. |
| `tests/test-producttypes.mjs`, `tests/test-labelsearch.mjs` | Unit tests. |

## Undo switch (old search back)
- Remove the `BAIN_DB_LABELS` binding: the old search runs, or
- set the env var `SEARCH_MODE=old`, or
- send `search_mode:"old"` in one request (A/B check).

The cache key is unchanged for old search. Label answers add `labels-v1` to the key.

Same server, same answer: iPhone, Android and the website all call `/api/shop/search`, so all three get the same list.

## Exact + meaning hybrid (Nati yes Dec 23)
- **Exact layer (built, free):** labels plus FTS5 BM25 plus hard gates. This is what the test search runs.
- **Meaning layer (NOT built, PAID):** embeddings or vector search would catch "something to keep my coffee hot" → thermos. This costs money: embedding about 656k titles once, plus a per-query embedding, plus a vector index such as Cloudflare Vectorize. **Needs a quote and Nati's yes before any spend.** Plan once approved:
  1. Embed `title + type + dept` per variant group (about 561k groups, not 656k rows).
  2. Store the vectors in a TEST Vectorize index.
  3. At query time: exact first; if exact returns fewer than 3 relevant results, ask the meaning layer.
  4. Every meaning hit must still pass the same hard type/department gate.
  5. Price and stock checks stay live.
- **Rerank (built, free rules, test only):** each candidate gets a bonus for the share of the request's other words (not the type word, not the brand) found in its title, brand or category. Colour, size, in stock, set when asked and gender match add small bonuses. Unknown-type rows rank after labelled ones. An AI rerank would be paid, so it is not built.

## Sponsored placement (Nati yes Dec 23, test only)
- Off unless the env var `SPONSORED_TEST_STORES="store a,store b"` is set. No real ad money and no signup.
- Only an item that **already passed every gate** (same type, department, gender, brand, set rule) and is in stock in the top 10 may move to first. Never junk first: if none qualifies, nothing changes.
- The moved item gets `sponsored:true`, and its title starts with "Sponsored:", so all three platforms **say it aloud**.

## Paid or Nati-yes blockers (not done)
- AI cleanup of labels (paid)
- meaning search (paid quote)
- loading labels into a **live** DB
- sold-out: hide vs rank last (currently ranked last)
- learning from picks (privacy)
- real sponsored deals

## Later ideas
See `docs/SEARCH-IDEAS-LATER.md` (Muse's missing-vs-big-apps list and Claude's creative 13). That is a plan only, under the feature pause.
