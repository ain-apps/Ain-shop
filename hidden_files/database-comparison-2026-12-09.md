# Database / search comparison for the AIN Shop product index
Date: Dec 9, 2026. Prices checked against vendor pages and write-ups dated Oct–Dec 2026. Prices change — re-check before paying.

## The problem in one line
The worker loads all 43 feed JSON files (54 MB, ~102 MB in memory) on every fresh search and hits Cloudflare's 128 MB memory limit — about half of fresh searches die (error 1102, search_timeout). The fix is the same for every option below: the index lives in a database/search service, and the worker asks for only the products matching each search. Prices are always re-checked live, so the index stores facts only (name, store, link, category, attributes).

## The index today and where it is going
- Now: 77,498 identities (134,011 rows, 102,643 offers, 43 feeds). Roughly 50–100 MB including a search index.
- Direction: batches up to 10 and beyond, toward millions of products.
- At 1M products: roughly 300–500 MB of data plus search indexes (~0.5–1 GB total).
- Traffic: voice searches are slow already (15–25 s); an extra 50–100 ms of database latency is invisible.

## Head-to-head

### 1. Cloudflare D1 (the baseline — SQLite inside Cloudflare)
- Free: $0. 500 MB per database, 5 GB total, 10 databases. 5M rows read/day, 100K rows written/day. Queries FAIL for the rest of the day once a daily cap is hit (since Sept 1, 2026). 50 queries per worker call.
- Paid (Workers Paid): $5/mo minimum. 25B rows read/month, 50M rows written/month, 5 GB storage included, then $0.75/GB-month. 10 GB max per database. 1,000 queries per worker call.
- At 1M products: fits in the Paid 10 GB cap. Cost about $5/mo. Bulk-loading 1M rows on Free would take 10+ days (100K writes/day); Paid covers it in one month.
- Search quality: SQLite FTS5 — good keyword + prefix search, BM25 ranking. No built-in typo tolerance (needs hand-built trigram work). No faceting out of the box.
- Latency from a Worker: lowest — same network, single-digit ms.
- Setup: easiest. Already in his Cloudflare account; a binding, some SQL.
- Hard limits that bite: 500 MB per DB on Free; daily read/write caps that hard-fail queries; each database is single-threaded (one Durable Object) so heavy concurrent search queues up; 30-second query limit; 50 MB max result per query. Not a real search engine — it is a small SQLite that happens to live next to the app.

### 2. Supabase Postgres (full-text search + pg_trgm)
- Free: $0. 2 projects, 500 MB database each, 1 GB file storage, 5 GB egress/month, 50,000 monthly users. Shared CPU, 0.5 GB RAM. **Projects pause after 7 days with no activity** — a paused project serves nothing until restored.
- Pro: $25/mo per org + usage. 8 GB database, 100 GB storage, 250 GB egress, $10 compute credit (covers one Micro instance, 1 GB RAM). Extra disk $0.125/GB. No pausing.
- At 1M products: fits in Pro's 8 GB. Cost $25/mo. Free tier's 500 MB would fill at roughly 500K–1M products.
- Search quality: real Postgres full-text search (tsvector + GIN index, stemming, ranking) plus `pg_trgm` for typo-tolerant fuzzy matching — both available on Supabase. Multilingual search configs. No built-in faceting; you build it with GROUP BY.
- Latency from a Worker: an HTTPS call outside Cloudflare — typically +20–100 ms. Invisible next to a 15–25 s voice search.
- Setup: moderate. He must create the account (supabase.com, free tier, his password), then a project, SQL, and an API key stored in the worker. He is opening this account today anyway for work backups.
- Hard limits that bite: the 7-day pause on Free is the big one — search would go dark if traffic ever dips for a week; Pro removes it. 500 MB on Free is the same ceiling as D1 Free.

### 3. Algolia (dedicated search — what Shopify enterprises use)
- Free: $0, no card. 50,000 records, 10,000 search requests/month. **The current 77,498 products already exceed the free record limit.**
- Grow (pay as you go, no monthly fee): 10,000 searches + 100,000 records included, then $0.50 per extra 1,000 searches, $0.40 per extra 1,000 records.
- At 1M products + 100K searches/mo: (1,000,000 − 100,000) ÷ 1,000 × $0.40 = $360/mo for records + (100,000 − 10,000) ÷ 1,000 × $0.50 = $45/mo for searches ≈ **$405/mo**. At 1M searches/mo it is ≈ $855/mo. Cost grows with BOTH records and searches — dangerous for a voice app whose whole product is searching.
- Search quality: best in class. Typo tolerance (1–2 typos), synonyms, faceting, personalization, AI re-ranking, instant results, handles hundreds of millions of SKUs.
- Latency: hosted, global edge, very fast — but an outside call from the Worker.
- Setup: moderate. Account, API keys, and a sync job that pushes products into the index (a second system to keep in step).
- Hard limits that bite: the meter. Every search costs money, so success (more users searching) directly raises the bill. Free tier is already too small.

### 4. Typesense (open-source search, cloud or self-host)
- Cloud free tier: **one-time only** — first 720 hours + 10 GB bandwidth, once per account. Not a recurring free month. The real free route is self-hosting the open-source engine (needs a server and someone to run it — not a fit here).
- Cloud paid: dedicated cluster billed by the hour, no per-record or per-search meter. Smallest cluster ≈ $21.60/mo (0.5 GB RAM); 2 GB RAM ≈ $51/mo; 3-node high availability ≈ 3×. Bandwidth ≈ $0.09/GB.
- At 1M products: Typesense keeps the whole index in RAM — rule of thumb 2–3× the searchable data. 1M products ≈ 300 MB searchable → ~1 GB RAM → roughly a $51/mo cluster. At 10M products the RAM bill climbs steeply.
- Search quality: excellent. Typo tolerance up to 2 typos, typically under 50 ms, faceting, filtering, geo, vector/hybrid search built in.
- Latency: outside Cloudflare, fast.
- Setup: moderate. Account, cluster, API key, sync job.
- Hard limits that bite: no permanent free tier; RAM-bound pricing means the bill grows with the catalog even if nobody searches; you pay for the cluster 24/7 whether or not it gets traffic.

### 5. Elasticsearch / Elastic Cloud (what Shopify itself uses)
- Hosted: from **$99/mo** (Standard tier, reference config 120 GB across 2 zones). Serverless: from $0.09 per search VCU-hour + $0.047/GB retained/month. Self-managed: free software, but you run the cluster yourself.
- At 1M products: $99/mo minimum on Hosted — the most expensive starting point here. Serverless usage pricing is hard to predict without real traffic numbers.
- Search quality: the most powerful and the most work. Full fuzzy search, faceting, aggregations, vector search, total control over ranking. Shopify runs ~100 clusters holding ~3 PB on it.
- Latency: outside Cloudflare, fast.
- Setup: heaviest. Even hosted, it is a real cluster to configure and tune; self-managed is out of the question.
- Hard limits that bite: price floor ($99/mo) and operational weight. This is Shopify-scale machinery for a 77K-product index. Overkill now; the right answer only when the catalog is in the tens of millions and there is revenue to pay for it.

### 6. Meilisearch Cloud
- Free: 14-day trial only, no card. Self-hosting the open-source engine is free (MIT) but needs a server.
- Cloud Build (usage-based): $30/mo base. 50,000 searches + 100,000 documents included, then $0.40 per extra 1,000 searches, $0.30 per extra 1,000 documents.
- Cloud resource-based: from ~$20–23/mo (XS: 0.5 vCPU, 1 GB RAM, 32 GB disk). Searches NOT metered — flat price whatever the traffic.
- At 1M products + 100K searches/mo: Build ≈ $30 + $270 (docs) + $20 (searches) ≈ **$320/mo**. Resource-based XS ≈ $23/mo if the index fits in 1 GB RAM (borderline at 1M docs; next tier up roughly $40–80/mo). At 1M searches/mo, Build ≈ $680/mo while resource-based stays flat.
- Search quality: very good. Typo tolerance (1 typo from 5 chars, 2 from 9), fast, faceting, good ranking. Stores its index on memory-mapped disk, so it needs less RAM than Typesense.
- Latency: outside Cloudflare, fast.
- Setup: moderate. Account, project, API key, sync job.
- Hard limits that bite: Build's per-search meter has the same runaway-cost problem as Algolia at high traffic; resource-based avoids it but you must size the instance to the catalog.

### 7. Turso (libSQL/SQLite at the edge)
- Free: $0. 100 databases, 5 GB storage, **500M rows read/month, 10M rows written/month** — by far the most generous free tier here (D1 Free is 5M reads/day ≈ 150M/month; Turso gives 500M/month).
- Developer: $4.99/mo (yearly billing). 9 GB storage, 2.5B reads/month, 25M writes/month.
- At 1M products: fits easily in the free tier on both storage and reads. Cost $0–$5/mo.
- Search quality: same as D1 — SQLite FTS5, good keyword search, no built-in typo tolerance.
- Latency from a Worker: outside Cloudflare over HTTPS (Workers have no filesystem, so the embedded-replica trick does not apply — it is a network call).
- Setup: moderate. CLI + token, HTTP client in the worker.
- Hard limits that bite: **Turso announced on Oct 2, 2026 that it is joining Supabase** — its future as a standalone service is uncertain, so building the core search on it now is a gamble. Same SQLite search limits as D1.

### Also considered and set aside
- **PlanetScale / Neon (serverless MySQL/Postgres):** fine databases, but they are plain databases, not search engines — same search quality as Supabase with no advantage for this job, and Neon also pauses/sleeps on free tiers.
- **MongoDB Atlas Search:** strong search, but a whole new database paradigm and a $57+/mo entry for dedicated search; no advantage over the options above.
- **Cloudflare Vectorize / Workers AI:** vector (meaning-based) search, not keyword product search. A possible later addition for "find me something like this" — not the fix for the current problem.

## Cost at 1M products (rough, monthly)

| Option | 1M products, 100K searches/mo | 1M products, 1M searches/mo |
|---|---|---|
| D1 Paid | ~$5 | ~$5 |
| Supabase Pro | $25 | $25 |
| Turso Developer | ~$5 | ~$5 |
| Algolia Grow | ~$405 | ~$855 |
| Typesense Cloud | ~$51 | ~$51 |
| Meilisearch Build | ~$320 | ~$680 |
| Meilisearch resource-based | ~$23–80 | ~$23–80 |
| Elastic Cloud Hosted | $99+ | $99+ |

Per-search metering (Algolia, Meilisearch Build) is the danger: in a voice app where searching IS the product, more users directly means a bigger bill. Flat pricing (D1, Supabase, Turso, Typesense, Meilisearch resource-based, Elastic) does not have that problem.

## Ranked recommendation

### Best for AIN Shop now (77K products, free, today)
1. **Supabase Postgres** — the strongest free start with real headroom: full-text search + `pg_trgm` typo tolerance, 500 MB free, $25/mo Pro with 8 GB when it fills. He is opening the account today anyway for backups, so it costs no extra service. Watch the 7-day pause on Free — go Pro ($25/mo) before the app depends on it, or keep traffic warm.
2. **Cloudflare D1** — the zero-friction fallback: already in his account, fastest from the Worker, $5/mo Paid. But the 500 MB free cap, daily caps that hard-fail queries, and single-threaded database make it the smaller box. Fine now, outgrown first.
3. **Turso** — the most generous free tier ($0, 500M reads/mo), but its future is uncertain after the Supabase announcement. Do not build the core on it.

### Best when the index is millions of products
1. **Meilisearch Cloud, resource-based** — flat monthly price, searches unmetered, real typo-tolerant search, roughly $23–80/mo at 1M products. Cost stays flat as users grow.
2. **Supabase Pro** — still $25/mo at 1M products; Postgres FTS + pg_trgm stays good into the millions, and it is one system for both the index and the backups. Outgrown only when ranking/faceting needs get serious or the 8 GB disk fills (then $0.125/GB extra).
3. **Algolia** — the best search quality money can buy, but only once there is revenue: at 1M products + real traffic it is $400–900/mo and climbing. Worth it when the app earns, not before.
4. **Elasticsearch** — the Shopify answer, for tens of millions of products and a real budget ($99/mo floor). Not before then.

## Bottom line for the user
D1 is the quick fix, Supabase is the bigger fix, and both are free to start. The comparison says: build the index in **Supabase** (he opens the account today), because it is bigger than D1, searches better (it forgives typos, D1 does not), and costs a flat $25/mo at a million products instead of a meter that grows with every search. When the catalog reaches millions and search quality becomes the product, move the search layer to **Meilisearch resource-based** (flat price, no per-search meter) — and only pay Algolia/Elastic prices once the app earns.
