// Year-long search memory (v41 month-long, extended to 1 year 2026-12-01 — user decided):
// a search's results are remembered for 1 year (365 days), so a repeat search answers
// from memory fast and costs ~$0 in AI calls. Only PRODUCT FACTS are
// remembered (what the item is, which store, the link, the rating) — never a
// price to trust: every remembered price is re-checked fresh on the store
// page before it is read out (monthMemoryRecheck), and the price is always
// re-verified again at checkout by the existing checkout flow.
// Storage: D1 table "search_memory", one row per search. The key uses the
// same inputs as the 5-minute cache key (query, stores, price limits, place,
// country, ZIP, fastest) so the same search with the same limits hits, and a
// different search does not. No photos, nothing personal — the same pure
// rule as the v36 shared memory (item facts only).
// Fresh checks (price drops) never use it; a brand-new search still goes
// live as today; the 5-minute fresh cache is untouched.
// Quarantine: this file IS the feature. _worker.js only imports it and wires
// two calls in shopSearch (lookup before the live search, remember after a
// full live search) plus one prune line. Nothing else in the worker changes.

export const MONTH_MEMORY_DAYS = 365;
export const MONTH_MEMORY_MAX_ITEMS = 10;
export const MONTH_MEMORY_TTL_MS = MONTH_MEMORY_DAYS * 86400000;

async function sha256hex(s) {
  const b = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s));
  return [...new Uint8Array(b)].map(x => x.toString(16).padStart(2, '0')).join('');
}

// The key for one search: the same inputs as the 5-minute cache key, so a
// repeat of the same search (same words, stores, price limits, place) hits.
export async function monthMemoryKey(q) {
  try {
    const h = await sha256hex(JSON.stringify([
      String(q.query || '').toLowerCase(), q.stores || [], q.exclude_stores || [],
      q.min_price != null ? q.min_price : null, q.max_price != null ? q.max_price : null,
      String(q.near || '').toLowerCase(), q.country || 'US', q.zip || '', q.fast || ''
    ]));
    return 'mm:' + h.slice(0, 32);
  } catch (e) { return null; }
}

let mmOK = false;
async function mmTable(env) {
  if (mmOK) return;
  const db = env && env.BAIN_DB; if (!db) return;
  await db.prepare('CREATE TABLE IF NOT EXISTS search_memory (qk TEXT PRIMARY KEY, payload TEXT NOT NULL, searched_at INTEGER NOT NULL)').run();
  mmOK = true;
}

// What is stored per product: the facts a person needs to recognise the
// item and open its page. No photo, no notes, no raw search text — and the
// remembered price always carries its seen date, so it is never mistaken
// for a fresh price.
const MM_FIELDS = ['title', 'store', 'url', 'price', 'price_text', 'currency', 'price_source', 'checked_at', 'price_seen_at', 'rating', 'reviews', 'brand', 'color', 'in_stock', 'seller', 'source', 'local', 'short', 'delivery', 'delivery_source'];
export function monthMemoryCleanProduct(p) {
  if (!p || !p.title || !p.url) return null;
  const o = {};
  for (const k of MM_FIELDS) { if (p[k] !== undefined && p[k] !== null) o[k] = p[k]; }
  o.title = String(o.title).slice(0, 200);
  o.store = String(o.store || '').slice(0, 60);
  o.url = String(o.url).slice(0, 500);
  if (typeof o.price !== 'number' || !isFinite(o.price) || o.price <= 0) o.price = null;
  if (o.price_seen_at != null) { const t = Math.round(Number(o.price_seen_at)); o.price_seen_at = isFinite(t) && t > 0 ? t : null; }
  return o;
}

// Remember a finished live search: the top products and how many were found.
// Empty results are never stored — a search that found nothing may find
// something next time, and must go live again.
export async function monthMemoryRemember(env, key, products, total) {
  try {
    const list = (Array.isArray(products) ? products : []).map(monthMemoryCleanProduct).filter(Boolean).slice(0, MONTH_MEMORY_MAX_ITEMS);
    if (!key || !list.length) return false;
    const now = Date.now();
    for (const p of list) { if (p.price != null && !p.price_seen_at) p.price_seen_at = now; }
    await mmTable(env);
    await env.BAIN_DB.prepare('INSERT INTO search_memory (qk, payload, searched_at) VALUES (?, ?, ?) ON CONFLICT(qk) DO UPDATE SET payload = excluded.payload, searched_at = excluded.searched_at').bind(key, JSON.stringify({ v: 1, products: list, total: typeof total === 'number' ? total : list.length }), now).run();
    return true;
  } catch (e) { return false; }
}

// Read a remembered search back. Returns null when there is nothing, when
// the row is older than 1 year (it is deleted on the spot), or when the
// stored row is damaged. Never throws.
export async function monthMemoryLookup(env, key) {
  try {
    if (!key) return null;
    await mmTable(env);
    const row = await env.BAIN_DB.prepare('SELECT payload, searched_at FROM search_memory WHERE qk = ?').bind(key).first();
    if (!row) return null;
    if (!row.searched_at || Date.now() - row.searched_at > MONTH_MEMORY_TTL_MS) {
      try { await env.BAIN_DB.prepare('DELETE FROM search_memory WHERE qk = ?').bind(key).run(); } catch (e) {}
      return null;
    }
    let j = null;
    try { j = JSON.parse(row.payload || ''); } catch (e) {}
    if (!j || !Array.isArray(j.products) || !j.products.length) return null;
    return { products: j.products, total: typeof j.total === 'number' ? j.total : j.products.length, searched_at: row.searched_at };
  } catch (e) { return null; }
}

// Delete rows older than 1 year. Called from the worker's daily prune().
export async function monthMemoryPrune(env) {
  try {
    await mmTable(env);
    await env.BAIN_DB.prepare('DELETE FROM search_memory WHERE searched_at < ?').bind(Date.now() - MONTH_MEMORY_TTL_MS).run();
    return true;
  } catch (e) { return false; }
}

// Re-check remembered prices fresh on the store page before it is read
// out. readPage is passed in from _worker.js (it has its own 30-minute page
// cache, so a price checked minutes ago costs no fetch either). No AI calls.
// - fresh price on the page → use it, price_source 'store_page', checked now
// - page gone / product page says "not found" → drop the item (dead link)
// - page cannot be read (timeout, robot check, or a NO_FETCH store whose
//   pages are never read) → keep the remembered price, marked price_source
//   'memory' with its seen date, never presented as checked. The voice
//   offers a live check for those.
// - Walmart affiliate items cannot be re-checked by page fetch (their price
//   comes from the affiliate API, which is off) — they keep the remembered
//   price marked 'memory'.
// - v45 (D1 as the index): maxRecheck caps how many items get a live page
//   read (default: all, the old behaviour). Past the cap, items are NOT
//   read at all — they keep their remembered price marked price_source
//   'memory' with its seen date, exactly like the unreadable-page rule
//   above, and are never dropped for being unchecked. The caller passes
//   12: only the top results actually shown and spoken first pay for a
//   live check, so a repeat of a 100-item answer no longer pays ~90 s
//   of page reads. A price that was never remembered (null) stays null.
async function mapLimitLocal(arr, n, fn) {
  const out = new Array(arr.length); let i = 0;
  await Promise.all(Array.from({ length: Math.min(n, arr.length) }, async () => { while (i < arr.length) { const k = i++; out[k] = await fn(arr[k], k); } }));
  return out;
}
export async function monthMemoryRecheck(env, items, L, readPageFn, maxRecheck) {
  const now = Date.now();
  let rechecked = 0, dropped = 0;
  const cap = maxRecheck != null ? Math.max(0, maxRecheck) : Infinity;
  // Dec 10 speed (squeeze): 10 page reads at once, not 4 — the top-12
  // recheck on a remembered answer is its whole cost, and each read is
  // an independent store fetch. 12 items at 4 = 3 waves, at 10 = 2.
  const out = await mapLimitLocal(items || [], 10, async (p0, idx) => {
    const p = Object.assign({}, p0);
    if (idx >= cap) { if (p.price != null) p.price_source = 'memory'; return p; }
    if (!p.url || p.source === 'walmart_affiliate') { if (p.price != null) p.price_source = 'memory'; return p; }
    let pg = null;
    try { pg = await readPageFn(env, p.url, L); } catch (e) { pg = null; }
    if (pg && pg.ok && pg.data) {
      const d = pg.data;
      if (d.title && /not found|page not found|^404/i.test(String(d.title))) { dropped++; return null; }
      if (d.price != null && isFinite(d.price) && d.price > 0) {
        p.price = d.price;
        p.price_text = (d.currency && d.currency !== 'USD' ? d.currency + ' ' : '$') + d.price.toFixed(2);
        p.currency = d.currency || p.currency || 'USD';
        p.price_source = 'store_page'; p.checked_at = now; p.price_rechecked = true; rechecked++;
      } else if (p.price != null) { p.price_source = 'memory'; }
      ['rating', 'reviews', 'in_stock', 'seller'].forEach(k => { if (d[k] != null && d[k] !== '') p[k] = d[k]; });
      if (d.delivery && d.delivery.text) { p.delivery = d.delivery.text; p.delivery_source = 'store_page'; }
    } else if (pg && pg.why === 'gone') { dropped++; return null; }
    else if (p.price != null) { p.price_source = 'memory'; }
    return p;
  });
  return { items: out.filter(Boolean), rechecked, dropped };
}
