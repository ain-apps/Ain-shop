# Investigation: all searches 500 after 15:50 EST deploy (Dec 9, 2026)

## Verdict (proven, not a guess)

**Root cause: Cloudflare D1 free-tier DAILY ROW WRITE LIMIT exceeded (100,000/day).**
The 15:50 deploy did NOT break search. The searchcore fix (commit f718f553) is innocent.
Search went down because the D1 database ran out of writes for the day, and every
search writes to D1 before it does anything else.

## Evidence

1. **D1 itself refuses writes, with the exact reason (error 7500).**
   A test INSERT against the live database via the Cloudflare API returned:
   `Your account has exceeded D1's free tier daily row write limit. Upgrade to a paid
   plan or wait until tomorrow (midnight UTC) to continue.`
   (That test used a throwaway key `diag:test:incr`; no real data touched.)

2. **Live endpoint split matches write-vs-read exactly.**
   - 500 `{"error":"server_error"}`: /api/shop/search, /api/shop/nearby, /api/shop/details,
     /api/hit, /api/ai/intent — every one of these calls `bump()`/`incr()` (a D1
     INSERT...ON CONFLICT...RETURNING) early in the handler, before any search work.
   - 200: /api/status (D1 SELECT only), /api/stores/partners (D1 SELECT only),
     /api/geo (no D1), homepage (assets). Off-topic queries still return 422,
     because they return before the first D1 write.
   - The 500s land in 0.2–1.1s — too fast for OpenAI, exactly right for the first
     D1 write throwing.

3. **The day's writes blew past 100,000.**
   - products table: 77,498 rows loaded today. Each insert also touches the primary-key
     index, so the load alone is ~155,000 rows written.
   - Plus per-search writes all day: counters (srch:<day>:<ip>, srch:<day>:all,
     spend:<day>), search cache puts, month-memory rows, usage rows.
     Live counters show 52 global searches today and spend v=967.11.
   - Only ONE D1 database exists on the account (ainshopdb), so the whole 100k
     budget went to this app.

4. **The 15:50 code is exonerated.**
   - `_worker.js` byte-identical between working commit 7314ad3e and broken commit
     f718f553. Only `searchcore.js` changed (two small additions).
   - /api/hit, /api/ai/intent, /api/shop/nearby, /api/shop/details NEVER call
     searchcore, yet they 500 too. A searchcore bug cannot explain that.
   - Live worker settings verified: BAIN_DB bound to the right database
     (af2bee35-d60a-4717-b5b5-d63959de0b2f), compatibility_date 2026-08-01,
     nodejs_compat flag present. Version 38 (45192999) created 20:50:44Z; version 37
     (0165882c) created 19:55:17Z.
   - Local repro of the broken bundle with a mocked D1 ran the whole preamble fine
     (returned 502 search_timeout, never 500) — the code path is sound with an
     empty database; it is the live database refusing writes that throws.

5. **Why 14:55 worked and 15:50 didn't:** the write budget was being consumed all
   afternoon by the product load plus verify searches. The cap was crossed between
   the 14:55 verify (writes still worked) and the 15:50 deploy. The deploy is a
   coincidence of timing, not the cause.

## What this means

- **Redeploying the 14:55 bundle will NOT fix search.** The old bundle writes to
  D1 the same way (bump/incr) and would 500 identically. Do not redeploy as a fix.
- **No code change fixes this.** The data is safe (77,498 products are in the DB;
  reads work fine). Only writes are blocked.
- **Search recovers by itself at midnight UTC = 7:00 PM EST tonight (Dec 9),**
  when the free daily budget resets. No deploy needed.
- The 15:50 bundle (v38) can stay live: the perfume/diecast fix is in it and
  tested locally. It still needs a live check after writes recover.

## Proposed fix (needs the user's yes — nothing applied)

1. **Short term (free): wait for the 7 PM EST reset.** Then run one live search
   to confirm 200. Cost $0.
2. **Durable fix (recommended): upgrade Cloudflare to Workers Paid, $5/month.**
   That lifts the D1 write cap to 50 million rows/month included (~1.6M/day) and
   takes effect within minutes of upgrading. This matters because Batch 3–10
   feed loads will blow the 100k/day free cap again on every big load day.
   The D1 plan already priced this at ~$5/mo at 1M products. This is a payment
   on his Cloudflare account — needs his explicit yes; do not do it silently.
3. **Code hardening (general, later):** cut per-search D1 writes so normal days
   stay far under any cap (e.g. fewer counter/cache/memory writes per search),
   and split future bulk loads across days OR load them only after the Paid
   upgrade. Secondary — normal search days write only a few thousand rows; the
   bulk loads are the spike.

## Verification after the fix

- After 7 PM EST (or after the Paid upgrade): one fresh search (e.g. "bras",
  fresh) should return 200 with real results; /api/hit should return 200.
- Then live-check the perfume/diecast fix: "perfume" and "diecast" should return
  real products instead of 0.
- If a search still 500s after the reset, the cause is something else — re-test
  a D1 write via the API first.
