// AIN Shop — FREE PRODUCT INDEX from affiliate feeds.
// Item 4 of the cheaper-with-best-AI list (report:
// research_notes/ain-shop-cheaper-best-ai-20261203-0410/report.md §3.2):
// CJ, Impact, Rakuten and Awin already give publishers product-catalog
// feeds at no per-query fee. This module turns those feeds into ONE
// product index the app can search for free — instead of paying a
// search API per query — and builds on site/feedreader.js (it parses
// the JSON/CSV/XML feed text and normalises rows; this module only
// adds the cross-feed index on top).
//
// THE HARD RULE — cache identity only, NEVER price or stock:
// an index entry holds title / brand / category / which stores sell
// it / the product link. It NEVER holds a price or a stock state:
// addProducts()/addFeedText() strip them (entry.price and
// entry.in_stock are always null, by construction). A price is only
// ever attached to a SPOKEN copy, by recheckTop3(), which live-checks
// at most the top 3 about to be spoken and never writes the price
// back into the index. A missing price stays null, exactly like
// feedreader.js does — it is never invented or guessed.
//
// No network in this file's pure functions. No account, no key, no
// credential is stored here: every feed source below is disabled
// (enabled: false, apiKey: null) and only names what pulling that
// feed needs. Pulling a CJ feed needs a CJ Personal Access Token —
// see feedreader.js (CJ_PRODUCT_FEEDS_QUERY / CJ_SHOPPING_PRODUCTS_QUERY);
// the other networks' feeds are downloaded from the publisher's own
// dashboard. Nothing here fetches anything by itself: the caller
// supplies feed text (already downloaded) or already-parsed products.
// Pure ES module: no browser globals, no Worker env. Imported by the
// shared _worker.js (CJ Electronic Express index, Job 10, Dec 8 2026)
// and by the test copy's feed tests.
import { parseFeedText, normalizeItems, searchFeedItems, CJ_API_URL } from './feedreader.js';

export { CJ_API_URL };

// The four affiliate networks AIN already earns through. No others.
export const NETWORKS = ['CJ', 'Rakuten', 'Impact', 'Awin'];

// What pulling each network's feed needs. No key stored, no endpoint
// invented: only CJ's API URL is already documented in feedreader.js;
// the other three are publisher-dashboard downloads, so no URL is
// claimed here — confirm the exact download step in that network's
// publisher docs at pull time.
export const FEED_SOURCES = [
  { network: 'CJ', kind: 'affiliate-feed', enabled: false, apiKey: null,
    needs: 'CJ publisher account (CID 8111386) + Personal Access Token from the CJ Developer Portal + the feed adId (productFeeds query). Query text is in feedreader.js; the token is never stored here.',
    formats: ['json'], apiUrl: CJ_API_URL },
  { network: 'Rakuten', kind: 'affiliate-feed', enabled: false, apiKey: null,
    needs: 'Rakuten Advertising publisher account + product-feed download from the Rakuten publisher dashboard (SID / feed file). No key stored here.',
    formats: ['json', 'csv', 'xml'], apiUrl: null },
  { network: 'Impact', kind: 'affiliate-feed', enabled: false, apiKey: null,
    needs: 'Impact publisher account + catalog / product-feed export from the Impact publisher dashboard. No key stored here.',
    formats: ['json', 'csv', 'xml'], apiUrl: null },
  { network: 'Awin', kind: 'affiliate-feed', enabled: false, apiKey: null,
    needs: 'Awin publisher account + product-feed download from the Awin publisher dashboard. No key stored here.',
    formats: ['json', 'csv', 'xml'], apiUrl: null },
];

export function auditSources() {
  const keys = FEED_SOURCES.filter((s) => s.apiKey != null && s.apiKey !== '').length;
  const on = FEED_SOURCES.filter((s) => s.enabled).length;
  return { sources: FEED_SOURCES.length, enabled: on, keysStored: keys, allDisabled: on === 0 && keys === 0 };
}

function clean(s, max) {
  const t = String(s == null ? '' : s).replace(/\s+/g, ' ').trim();
  return max ? t.slice(0, max) : t;
}
function normKey(s) {
  return String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim().replace(/\s+/g, ' ');
}

// Stable identity of a product: normalised title + brand. The store is
// NOT part of the identity — the same shoe sold by the same merchant
// through CJ and through Rakuten is ONE product with two feed sources.
// Two different products that happen to share a title stay merged only
// when the brand also matches; a brand-less row keys on title alone.
export function identityKeyFor(title, brand) {
  const t = normKey(title);
  if (!t) return null;
  const b = normKey(brand);
  return b ? t + ' || ' + b : t;
}

// One normalised feed product -> one identity entry. PRICE AND STOCK
// ARE DELIBERATELY DROPPED HERE: the entry keeps no price, no
// was_price, no in_stock — only where the product can be bought.
export function toIdentity(product, network, loadedAt) {
  if (!product || typeof product !== 'object') return null;
  const title = clean(product.title, 200);
  const key = identityKeyFor(title, product.brand);
  if (!key) return null;
  const store = clean(product.store, 60);
  return {
    id: key,
    title,
    brand: clean(product.brand, 80),
    category: clean(product.category, 120),
    // Identity only. These two fields exist so callers (and tests) can
    // see the rule is honoured — they are ALWAYS null in the index.
    price: null,
    in_stock: null,
    offers: [{
      store,
      network: network || '',
      url: clean(product.url, 500),
      image: clean(product.image, 500),
    }],
    networks: network ? [network] : [],
    firstSeen: loadedAt || Date.now(),
    lastSeen: loadedAt || Date.now(),
  };
}

export function createIndex() {
  return { version: 1, createdAt: Date.now(), feeds: [], entries: {} };
}

// Add already-parsed, normalised products (feedreader.js shape) to the
// index. Same product from another feed merges into the existing entry
// (new offer appended, networks unioned); a new product is added.
// Returns { added, merged, total } — total is identities in the index.
// The index is mutated in place; the products passed in are not.
export function addProducts(index, products, meta) {
  if (!index || typeof index !== 'object' || !index.entries) throw new Error('bad index');
  const network = clean(meta && meta.network, 40);
  const store = clean(meta && meta.store, 60);
  const loadedAt = (meta && meta.loadedAt) || Date.now();
  let added = 0, merged = 0;
  for (const p of Array.isArray(products) ? products : []) {
    const entry = toIdentity(p, network, loadedAt);
    if (!entry) continue;
    // A caller-level store overrides a blank row store on the offer.
    if (store && !entry.offers[0].store) entry.offers[0].store = store;
    const existing = index.entries[entry.id];
    if (!existing) { index.entries[entry.id] = entry; added++; continue; }
    merged++;
    existing.lastSeen = loadedAt;
    if (entry.title.length > existing.title.length) existing.title = entry.title;
    if (!existing.brand && entry.brand) existing.brand = entry.brand;
    if (!existing.category && entry.category) existing.category = entry.category;
    for (const offer of entry.offers) {
      const dup = existing.offers.some((o) => o.url === offer.url && o.network === offer.network && o.store === offer.store);
      if (!dup) existing.offers.push(offer);
    }
    if (network && existing.networks.indexOf(network) < 0) existing.networks.push(network);
  }
  return { added, merged, total: Object.keys(index.entries).length };
}

// Add one whole feed file (JSON/CSV/XML text, parsed by feedreader.js).
// Records feed metadata (network, store, format, row count, load time)
// but NEVER the feed's prices — toIdentity strips them. Throws on
// unparseable feed text, like parseFeedText does.
export function addFeedText(index, text, meta) {
  if (!index || typeof index !== 'object' || !index.entries) throw new Error('bad index');
  const network = clean(meta && meta.network, 40);
  const store = clean(meta && meta.store, 60);
  const loadedAt = (meta && meta.loadedAt) || Date.now();
  const parsed = parseFeedText(text, store);
  const res = addProducts(index, parsed.products, { network, store, loadedAt });
  index.feeds.push({
    network, store, format: parsed.format,
    rows: parsed.products.length, added: res.added, merged: res.merged, loadedAt,
  });
  return { format: parsed.format, rows: parsed.products.length, added: res.added, merged: res.merged, total: res.total };
}

// Same as addFeedText, for rows already parsed elsewhere (e.g. the
// /api/shop/feed-search `items` shape). Rows are normalised first.
export function addFeedRows(index, rows, meta) {
  if (!index || typeof index !== 'object' || !index.entries) throw new Error('bad index');
  const network = clean(meta && meta.network, 40);
  const store = clean(meta && meta.store, 60);
  const loadedAt = (meta && meta.loadedAt) || Date.now();
  const products = normalizeItems(rows, store);
  const res = addProducts(index, products, { network, store, loadedAt });
  index.feeds.push({
    network, store, format: 'json', rows: products.length,
    added: res.added, merged: res.merged, loadedAt,
  });
  return { format: 'json', rows: products.length, added: res.added, merged: res.merged, total: res.total };
}

// ---- searching the index (identity only — no prices involved) ----
// Ranking reuses feedreader's searchFeedItems on title-only stand-ins,
// so the index ranks exactly like a single feed does.
export function searchIndex(query, index, maxN) {
  if (!index || typeof index !== 'object' || !index.entries) return [];
  const entries = Object.values(index.entries);
  if (!entries.length) return [];
  const standIns = entries.map((e) => ({ title: e.title, price: null, __entry: e }));
  const ranked = searchFeedItems(query, standIns, maxN || 8);
  return ranked.map((p) => p.__entry);
}

// The top 3 identities for a query — the only ones that may ever get a
// live price re-check (see recheckTop3). Returns at most 3 entries.
export function top3(index, query) {
  return searchIndex(query, index, 3);
}

// ---- live re-check: ONLY the top 3 about to be spoken ----
// checkPrice(entry) is supplied by the caller (e.g. a live fetch of
// the offer URL / store page) and must resolve to
// { price, currency, in_stock } or null when it cannot be got. It is
// called AT MOST 3 times, once per entry passed in — never for a whole
// feed, never for the index. If more than 3 entries are passed, only
// the first 3 are checked and the rest are reported as skipped.
// The returned spoken copies carry the fresh price + checked_at; the
// INDEX IS NEVER UPDATED — a later search still finds price null
// there, so a stale price can never be spoken from the index.
// A bad / missing / zero / negative price stays null. Never invented.
export async function recheckTop3(topEntries, checkPrice) {
  const list = Array.isArray(topEntries) ? topEntries.slice(0, 3) : [];
  const skipped = Array.isArray(topEntries) ? Math.max(0, topEntries.length - 3) : 0;
  const checkedAt = Date.now();
  const spoken = [];
  for (const entry of list) {
    let fresh = null;
    try { fresh = typeof checkPrice === 'function' ? await checkPrice(entry) : null; } catch (e) { fresh = null; }
    let price = null, currency = '', inStock = null;
    if (fresh && typeof fresh === 'object') {
      const n = typeof fresh.price === 'number' ? fresh.price : parseFloat(String(fresh.price == null ? '' : fresh.price).replace(/[^0-9.,-]/g, '').replace(',', '.'));
      if (isFinite(n) && n > 0) price = n;
      const c = String(fresh.currency || '').trim().toUpperCase();
      currency = /^[A-Z]{3}$/.test(c) ? c : '';
      inStock = fresh.in_stock === true ? true : fresh.in_stock === false ? false : null;
    }
    spoken.push({
      id: entry.id,
      title: entry.title,
      brand: entry.brand,
      category: entry.category,
      offers: entry.offers,
      networks: entry.networks,
      price, // null when the live check could not get one — never invented
      currency,
      in_stock: inStock,
      price_source: price != null ? 'live_recheck' : null,
      price_checked_at: price != null || inStock != null ? checkedAt : null,
    });
  }
  return { spoken, rechecked: spoken.length, skipped, checkedAt };
}

// Proof helper: true only when NO entry in the index holds a price or
// a stock state. Any future code path that cached one would fail this.
export function indexHasNoPrices(index) {
  if (!index || typeof index !== 'object' || !index.entries) return true;
  return Object.values(index.entries).every((e) => e.price === null && e.price !== undefined && (e.in_stock === null || e.in_stock === undefined) && e.was_price === undefined);
}

export function indexStats(index) {
  if (!index || typeof index !== 'object' || !index.entries) return { identities: 0, offers: 0, networks: {}, feeds: 0 };
  const entries = Object.values(index.entries);
  const networks = {};
  let offers = 0;
  for (const e of entries) {
    offers += e.offers.length;
    for (const n of e.networks) networks[n] = (networks[n] || 0) + 1;
  }
  const times = (index.feeds || []).map((f) => f.loadedAt).filter((t) => typeof t === 'number');
  return {
    identities: entries.length,
    offers,
    networks,
    feeds: (index.feeds || []).length,
    oldestFeed: times.length ? Math.min.apply(null, times) : null,
    newestFeed: times.length ? Math.max.apply(null, times) : null,
  };
}
