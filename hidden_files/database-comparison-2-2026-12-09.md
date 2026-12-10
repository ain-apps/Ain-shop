# Database / search comparison #2 for the AIN Shop product index
Date: Dec 9, 2026. Prices checked against vendor pages and write-ups dated Oct–Dec 2026. Prices change — re-check before paying.
This is the BROADER second comparison. The first one (database-comparison-2026-12-09.md) covered D1, Supabase, Meilisearch, Algolia, Typesense, Elastic Cloud, Turso, Elasticsearch. This one adds PlanetScale, Neon, Upstash, Firebase/Firestore, Convex, ClickHouse, MongoDB Atlas, Amazon OpenSearch, Azure AI Search, and Google Cloud — and re-states the baseline winners.

## The problem in one line
The worker used to load all 43 feed JSON files (54 MB, ~102 MB in memory) on every fresh search and hit Cloudflare's 128 MB memory limit — about half of fresh searches died. The fix is the same for every option below: the index lives in a database/search service, and the worker asks for only the products matching each search. Prices are always re-checked live, so the index stores facts only (name, store, link, category, attributes).

## The index today and where it is going
- Now: 77,498 identities (134,011 rows, 102,643 offers, 43 feeds). Roughly 50–100 MB including a search index.
- Direction: batches up to 10 and beyond, toward millions of products.
- At 1M products: roughly 300–500 MB of data plus search indexes (~0.5–1 GB total).
- Traffic: voice searches are slow already (15–25 s); an extra 50–100 ms of database latency is invisible.
- Dec 9, 2026 outage: D1 Free allows only 100,000 rows written/day. Loading 77,498 products blew past it (each row plus each index it touches counts), and every search writes first, so every search failed. D1 Paid ($5/mo) allows 50M rows written/month (~1.6M/day) — that alone fixes the outage.

## The full table

| Service | What it is | Free tier | Cost at 1M products (rough) | Typo-tolerant search? | Inside Cloudflare? |
|---|---|---|---|---|---|
| Cloudflare D1 | SQLite inside Cloudflare | $0; 500 MB/DB, 5M reads/day, 100K writes/day (hard-fails past cap) | ~$5/mo Paid (10 GB cap, 50M writes/mo) | No (keyword/FTS5 only) | Yes — same network, fastest |
| Supabase Postgres | Hosted Postgres + full-text + pg_trgm | $0; 500 MB, pauses after 7 days idle | $25/mo Pro (8 GB, flat) | Yes (pg_trgm fuzzy) | No — HTTPS call, needs API key |
| Neon Postgres | Serverless Postgres (now Databricks/Lakebase) | $0; 1 GB/project, 100 CU-hours/mo, sleeps after 5 min idle | ~$15/mo Launch typical (usage-based, $0.106/CU-hour, $0.35/GB-mo) | Yes (same Postgres FTS + pg_trgm) | No — HTTPS call, needs key |
| PlanetScale | MySQL (Vitess) or Postgres, serverless | None — no free plan | Postgres single node $5–15/mo; MySQL from $39/mo | Postgres: yes (FTS + pg_trgm). MySQL: no built-in typo tolerance | No — separate service, keys |
| Turso | libSQL/SQLite at the edge | $0; 5 GB, 500M reads/mo, 10M writes/mo (most generous free tier) | ~$5/mo Developer | No (SQLite FTS5, same as D1) | No — HTTPS call |
| MongoDB Atlas | Document DB + Atlas Search (Lucene) | $0 forever; M0 512 MB shared | Flex $8–30/mo (5 GB, hard-capped); Dedicated M10 ~$57/mo | Yes (Lucene fuzzy search) | No — separate service, keys |
| Upstash | Serverless Redis + Search (REST) | $0; 250 MB, 500K commands/mo | Fixed 1 GB $20/mo; pay-as-you-go $0.20/100K commands | Basic keyword only; not a dedicated product search engine | No — REST call, needs token |
| Firebase Firestore | Google document DB | $0; 1 GiB, 50K reads/day, 20K writes/day | ~$5–15/mo metered (per-doc reads/writes) | No — no built-in full-text search at all (needs Algolia/Typesense bolt-on) | No — Google, needs keys |
| Convex | Reactive TypeScript backend + built-in search | $0; 0.5 GB DB, 1M calls/mo | $25/developer/mo Pro (50 GB) + usage | No (prefix keyword search, no fuzzy) | No — separate service |
| ClickHouse Cloud | Columnar analytics DB (OLAP) | None — 30-day trial only ($300 credit) | ~$162–186/mo always-on Basic | No (not a product search engine) | No — separate service |
| Amazon OpenSearch | Managed Elasticsearch fork | 750 hrs/mo small instance free | ~$27/mo single t3.small (tight); realistic ~$93/mo (m6g.large); production floor ~$400/mo | Yes (full Elasticsearch-class fuzzy) | No — AWS account, keys, setup |
| Azure AI Search | Microsoft managed search | $0; 50 MB, 3 indexes (testing only) | Basic $74/mo (15 GB, flat); S1 $245/mo | Yes (fuzzy + vector + hybrid) | No — Azure account, keys |
| Google Agent Search | Google managed search (ex Vertex AI Search) | 10,000 queries/mo free | $1.50 per 1,000 queries → ~$135/mo at 100K searches, ~$1,485/mo at 1M searches | Yes (semantic + keyword) | No — Google Cloud, per-query meter |
| Google AlloyDB | Google managed Postgres + vector search | None — no free tier | ~$112/mo+ (smallest ~2 vCPU at $0.077/vCPU-hour) | Yes (Postgres FTS + pg_trgm) | No — Google Cloud |
| Meilisearch Cloud | Dedicated search engine | 14-day trial only | Resource-based flat ~$23–80/mo; Build metered ~$320/mo at 1M products + 100K searches | Yes (1–2 typos) | No — separate service, API key |
| Typesense Cloud | Dedicated search engine | One-time 720 hrs only, no permanent free tier | ~$51/mo (2 GB RAM cluster, flat) | Yes (up to 2 typos, <50 ms) | No — separate service, API key |
| Algolia | Dedicated search, best in class | $0; 50K records, 10K searches/mo (already too small — 77,498 products) | ~$405/mo at 100K searches; ~$855/mo at 1M searches | Yes (best in class) | No — separate service, per-search meter |
| Elasticsearch / Elastic Cloud | The search engine Shopify, eBay (800M listings), Walmart use | Software free; no free hosted plan (14-day trial) | Hosted from $99/mo; Serverless ~$24–27/mo small, ~$190–210/mo production | Yes (full fuzzy, facets, vectors) | No — separate service, heaviest setup |

## The new ones, in short

- **Neon** — the strongest challenger to Supabase. Same Postgres search (full-text + typo tolerance), a more generous free tier than Supabase (1 GB vs 500 MB, no 7-day pause), and Launch is usage-based at ~$15/mo typical. Two catches: it sleeps after 5 minutes idle (first search after a pause waits a few hundred ms while it wakes), and if the monthly compute runs out, search stops until next month. Supabase Pro never sleeps and never suspends.
- **MongoDB Atlas** — the best search quality at a low price. Atlas Search is real Lucene search with typo tolerance, built into the same database. Flex is $8–30/mo with a hard $30 cap, 5 GB storage — fits 1M products. Catch: it is a document database, a new thing to learn, and the free M0 (512 MB) is already too small for 1M products.
- **PlanetScale** — no free tier, so it costs from day one. Postgres single node from $5/mo is cheap and has the same Postgres search as Supabase/Neon; MySQL from $39/mo has no typo tolerance. No advantage over Supabase or Neon for this job.
- **Upstash** — built for caching/queues, not product search. The 250 MB free tier is already too small for the current index, and search is basic keyword only. Wrong tool for the index.
- **Firebase Firestore** — no full-text search at all. You would have to bolt on Algolia or Typesense anyway, so it adds a service instead of replacing one. Wrong tool for the index.
- **Convex** — generous free tier and built-in search, but search is prefix keyword only (no typo forgiveness) and the free 0.5 GB is already too small. Pro is $25/developer/mo. A fine backend, not the best search.
- **ClickHouse Cloud** — an analytics database, not a search engine, and the cheapest always-on setup is ~$162/mo with no free tier. Wrong tool and wrong price.
- **Amazon OpenSearch** — real Elasticsearch-class search with typo tolerance, and a single small node is ~$27/mo. But it is AWS machinery: an AWS account, a cluster to run, and a ~$400/mo production floor once you do it properly. Too heavy for a 77K-product index.
- **Azure AI Search** — excellent search, flat pricing, queries free in-tier. But Basic is $74/mo and the free tier (50 MB) is testing only. Three times the price of Supabase Pro for the same job.
- **Google Cloud** — Agent Search charges per query ($1.50/1,000), so at 1M searches it is ~$1,485/mo: the same runaway-meter danger as Algolia, worse. AlloyDB has no free tier and starts ~$112/mo. Neither fits now.

## Cost at 1M products (rough, monthly)

| Option | 1M products, 100K searches/mo | 1M products, 1M searches/mo |
|---|---|---|
| D1 Paid | ~$5 | ~$5 |
| Supabase Pro | $25 | $25 |
| Neon Launch | ~$15 | ~$15–25 |
| Turso Developer | ~$5 | ~$5 |
| MongoDB Atlas Flex | ~$30 | ~$30 |
| PlanetScale Postgres | ~$5–15 | ~$5–15 |
| Upstash Fixed 1 GB | ~$20 | ~$20–30 |
| Firestore Blaze | ~$5–15 | ~$15–30 |
| Convex Pro | ~$25 | ~$25+ |
| Meilisearch resource-based | ~$23–80 | ~$23–80 |
| Typesense Cloud | ~$51 | ~$51 |
| Azure AI Search Basic | ~$74 | ~$74 |
| OpenSearch (single node) | ~$27–93 | ~$27–93 |
| Algolia Grow | ~$405 | ~$855 |
| Google Agent Search | ~$135 | ~$1,485 |
| Elastic Cloud Hosted | $99+ | $99+ |
| ClickHouse Cloud Basic | ~$162 | ~$162 |

Per-search/per-query metering (Algolia, Google Agent Search, Meilisearch Build) is the danger: in a voice app where searching IS the product, more users directly means a bigger bill. Flat pricing (D1, Supabase, Neon, Turso, Meilisearch resource-based, Typesense, Azure, OpenSearch) does not have that problem.

## Ranked recommendation

### Best for AIN Shop right now (77K products, growing)
1. **Supabase Postgres** — still the winner. Flat $25/mo Pro, typo-tolerant search, 8 GB headroom, and he is opening the account anyway for work backups, so it is one system for index + backups. No sleep, no suspension, no per-search meter.
2. **Neon Postgres** — the closest challenger: same search quality, ~$15/mo typical, more generous free tier (1 GB). Loses to Supabase only because it sleeps after 5 idle minutes and suspends when monthly compute runs out.
3. **MongoDB Atlas Flex** — best search quality at this price ($30 cap, Lucene typo tolerance), but a new database paradigm to learn and the free tier is already too small.
4. **Cloudflare D1** — the decision already made for now (Dec 9, 2026: "Let's do D1 now, let me outgrow it"). $5/mo Paid, fastest from the Worker, fixes today's write-cap outage (50M writes/mo vs 100K/day free). Smallest box; outgrown first.

### Best when the index is millions of products
1. **Meilisearch Cloud, resource-based** — flat $23–80/mo, searches unmetered, real typo-tolerant product search. Cost stays flat as users grow.
2. **Typesense Cloud** — same idea, ~$51/mo flat, excellent search. Slightly more expensive than Meilisearch at this size.
3. **Supabase Pro** — still $25/mo at 1M products; Postgres FTS + pg_trgm stays good into the millions. Outgrown only when ranking/faceting needs get serious.
4. **Elasticsearch / Amazon OpenSearch** — the Shopify/eBay answer, for tens of millions of products and a real budget ($99/mo floor hosted, ~$93/mo single OpenSearch node). Not before then.

## Bottom line for the user
Nothing in the broader search beats **Supabase** for right now: flat $25/mo, typo-tolerant, one system for the index and the backups, no sleep and no per-search meter. Neon and MongoDB Atlas Flex are the only new names that come close, and both lose on reliability (Neon sleeps) or newness (Atlas is a different database to learn). When the catalog reaches millions, move the search layer to **Meilisearch resource-based** (flat price, no per-search meter). D1 is the step he already chose for now — $5/mo Paid fixes today's 100K/day write cap — and Supabase is the next step when he outgrows it.
