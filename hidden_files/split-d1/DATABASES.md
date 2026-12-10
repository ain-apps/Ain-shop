# Split-D1 plan — databases (created Dec 10, 2026, free, no payment asked)

Account: 1c2af07314007bab930917de72a287f4 (natimedwed@gmail.com, Workers Paid $5/mo)

| Binding (planned) | Database name | UUID | Contents |
|---|---|---|---|
| BAIN_DB (existing) | ainshopdb | af2bee35-d60a-4717-b5b5-d63959de0b2f | 77,498 products, 43 feeds (Batch 1+2) — keep as is |
| BAIN_DB_SHOES | ainshopdb-shoes | 85a7cec2-2142-4ac3-a0ea-028736dd85bb | Rainbow 57,464 + Dream Pairs US 44,359 + Yarnspirations 2,712 |
| BAIN_DB_BEAUTY | ainshopdb-beauty | 450756e5-6b54-4a31-94bc-1d969749b6b7 | eCosmetics 42,137 + Herbspro 32,800 + Abracadabra 28,418 |
| BAIN_DB_GAMES | ainshopdb-games | 9dbcc30b-560b-44c0-9ad7-6f4e291dcdbd | GAMIVO 48,065 |
| BAIN_DB_HOME | ainshopdb-home | 6c5f0e13-5325-49b6-b832-be2d7202ba3c | Lighting New York 300,508 (slimmed; 478 MB raw) |
| BAIN_DB_LUXURY | ainshopdb-luxury | f15cf8a9-8376-4b70-9d52-34a9c44297cd | Luxury Closet main + 13 mirrors deduped (~70k unique) |

NOT loaded (per user decision): DHGate UK 967,987 (GBP, 915 MB file), PandaHall JP 225,472 (JPY),
17 non-US regional Batch 3 feeds (no country filter yet).

Schema (same base as existing products table in ainshopdb, PLUS price/currency —
added Dec 10, 2026 per the categorization follow-up; the worker's feedMatchesForD1
queries it and the old ainshopdb table is NOT altered):
  products(id TEXT PRIMARY KEY, title TEXT NOT NULL, brand TEXT, category TEXT,
           keywords TEXT NOT NULL, offers TEXT NOT NULL, networks TEXT, feed TEXT,
           first_seen INTEGER, last_seen INTEGER, price TEXT, currency TEXT)
price = effective feed price as a plain string (salePrice.amount else price.amount);
currency = that price's currency. Prices are stored as feed reference only — the
worker still re-checks prices live before display.
category = productType[0] else googleProductCategory.name, else '' (never invented).
Count of rows carrying a non-empty category is reported per DB in its summary.json.
Identity: normKey(title) + ' || ' + normKey(brand) (or title alone when no brand),
normKey = lowercase, [^a-z0-9] -> space, collapse spaces (feedindex.js identityKeyFor).
keywords = ' ' + normKey(title) + ' ' (loader loadNorm).
Offers JSON: [{store, network, url}] — NO image (slimmed), NO price (live re-check, per design).

Load method: D1 REST import API (init -> upload SQL to presigned URL -> ingest -> poll).
SQL chunk files under hidden_files/split-d1/<db>/part-*.sql, <= 5,000 rows each.
