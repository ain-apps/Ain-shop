// AIN Shop — store product feed reader.
// "Set to learn" item 3 (approved 2026-12-02): search a store's product
// feed directly instead of only via whole-web search. A feed is a file
// (or URL) the store publishes: JSON, CSV, or XML (Google Shopping /
// RSS). This module parses it and normalises every row to the app's
// own product shape { title, price, currency, store, url, image,
// in_stock, brand, category } — the same shape whole-web search
// returns — so feed results can sit next to web results and go through
// the SAME relevance check (relevant() in _worker.js) before anyone
// hears them. Nothing here invents a price: a row with no usable price
// is kept with price null ("price not listed"), never guessed.
// No network in this file's pure functions. fetchFeedText() does the
// fetch (Worker / browser), with a short timeout, and never sends any
// credential: a feed URL is public by design. A feed that needs a key
// (CJ's Product Feed API) is NOT fetched here — see the CJ note in
// files/cj-electronic-express-feed-note.md; the reader consumes the
// downloaded feed file once the owner pulls it.
// Pure ES module: imported by the test copy's _worker.js (the
// /api/shop/feed-search endpoint), by feedindex.js, and by
// tests/test-feedreader.mjs. No browser globals.
import { normalizeWord, tokenize } from './attributes.js';
const PRICE_KEYS = ['sale_price', 'saleprice', 'price', 'current_price', 'amount'];
const WAS_KEYS = ['was_price', 'old_price', 'list_price', 'compare_at_price', 'regular_price'];
const TITLE_KEYS = ['title', 'name', 'product_name', 'product_title'];
const URL_KEYS = ['link', 'url', 'product_url', 'deeplink'];
const IMAGE_KEYS = ['image_link', 'image', 'image_url', 'picture'];
const STORE_KEYS = ['advertiser_name', 'advertisername', 'store', 'merchant', 'retailer'];
const BRAND_KEYS = ['brand', 'manufacturer'];
const CAT_KEYS = ['category', 'product_type', 'producttype', 'google_product_category'];
const STOCK_KEYS = ['availability', 'in_stock', 'in_stock_flag', 'stock', 'available'];
const CURR_KEYS = ['currency', 'currency_code'];

function clean(s, max) {
  const t = String(s == null ? '' : s).replace(/\s+/g, ' ').trim();
  return max ? t.slice(0, max) : t;
}
function pick(row, keys) {
  for (const k of keys) {
    if (row == null) return undefined;
    const v = row[k];
    if (v != null && String(v).trim() !== '') return v;
  }
  return undefined;
}
function parsePrice(v) {
  if (v == null || v === '') return null;
  if (typeof v === 'number') return isFinite(v) && v > 0 ? v : null;
  const s = String(v).replace(/[^0-9.,-]/g, '').replace(/,(?=\d{3}\b)/g, '').replace(',', '.');
  if (s === '' || s === '-' || s === '.') return null;
  const n = parseFloat(s);
  return isFinite(n) && n > 0 ? n : null;
}
// "29.99 USD" / "USD 29.99" / "$29.99" -> { price, currency }; plain "29.99" -> currency ''.
function priceAndCurrency(v) {
  if (v == null || v === '') return { price: null, currency: '' };
  const m = String(v).match(/\b([A-Z]{3})\b/);
  return { price: parsePrice(v), currency: m ? m[1] : '' };
}
function stockOf(v) {
  if (v == null || v === '') return null; // unknown — said as "stock not stated", never guessed
  if (typeof v === 'boolean') return v;
  const s = String(v).toLowerCase();
  if (/out of stock|out_of_stock|sold out|unavailable|discontinued/.test(s)) return false;
  if (/in stock|in_stock|available|limited|preorder|backorder/.test(s)) return true;
  return null;
}

// One raw row -> one app product, or null when the row has no usable title.
export function normalizeItem(row, storeName) {
  if (!row || typeof row !== 'object') return null;
  const title = clean(pick(row, TITLE_KEYS), 200);
  if (!title) return null;
  const pv = pick(row, PRICE_KEYS);
  const pc = priceAndCurrency(pv);
  const was = parsePrice(pick(row, WAS_KEYS));
  const currency = (clean(pick(row, CURR_KEYS)) || pc.currency || 'USD').toUpperCase().slice(0, 3);
  const store = clean(pick(row, STORE_KEYS) || storeName || '', 60);
  return {
    title,
    price: pc.price, // null when the feed gives no price — never invented
    currency,
    was_price: was != null && pc.price != null && was > pc.price ? was : null,
    store,
    url: clean(pick(row, URL_KEYS), 500),
    image: clean(pick(row, IMAGE_KEYS), 500),
    in_stock: stockOf(pick(row, STOCK_KEYS)),
    brand: clean(pick(row, BRAND_KEYS), 80),
    category: clean(pick(row, CAT_KEYS), 120),
    source: 'feed',
  };
}
export function normalizeItems(rows, storeName) {
  if (!Array.isArray(rows)) return [];
  const out = [];
  for (const r of rows) { const p = normalizeItem(r, storeName); if (p) out.push(p); }
  return out;
}

// ---- parsing: JSON / CSV / XML (Google Shopping / RSS) ----
// Detect by the first non-space character: '{' or '[' -> JSON, '<' -> XML, else CSV.
export function detectFormat(text) {
  const t = String(text || '').trimStart();
  if (!t) return 'empty';
  if (t[0] === '{' || t[0] === '[') return 'json';
  if (t[0] === '<') return 'xml';
  return 'csv';
}
function parseJSONFeed(text) {
  const j = JSON.parse(String(text));
  if (Array.isArray(j)) return j;
  // CJ-style wrappers: { products: [...] } / { data: [...] } / { items: [...] }
  for (const k of ['products', 'data', 'items', 'results', 'feed']) {
    if (Array.isArray(j[k])) return j[k];
  }
  if (j && typeof j === 'object') return [j];
  return [];
}
// Minimal CSV: header row + quoted fields ("" escapes). No dependencies.
function splitCSVLine(line) {
  const out = [];
  let cur = '', inQ = false;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (inQ) {
      if (c === '"') { if (line[i + 1] === '"') { cur += '"'; i++; } else inQ = false; }
      else cur += c;
    } else if (c === '"') inQ = true;
    else if (c === ',') { out.push(cur); cur = ''; }
    else cur += c;
  }
  out.push(cur);
  return out.map((s) => s.trim());
}
function parseCSVFeed(text) {
  const lines = String(text).split(/\r?\n/).filter((l) => l.trim() !== '');
  if (lines.length < 2) return [];
  const headers = splitCSVLine(lines[0]).map((h) => h.trim().toLowerCase().replace(/^g:/, '').replace(/[^a-z0-9_]/g, '_'));
  const rows = [];
  for (let i = 1; i < lines.length; i++) {
    const cells = splitCSVLine(lines[i]);
    const row = {};
    headers.forEach((h, j) => { if (h) row[h] = cells[j] == null ? '' : cells[j]; });
    rows.push(row);
  }
  return rows;
}
// Minimal XML: <item>…</item> blocks, <tag>value</tag> fields, g: prefix
// stripped, CDATA unwrapped, entities decoded. Enough for Google
// Shopping / RSS feeds; not a general XML parser by design.
function xmlField(block, tag) {
  const re = new RegExp('<(?:g:)?' + tag + '[^>]*>([\\s\\S]*?)</(?:g:)?' + tag + '>', 'i');
  const m = block.match(re);
  if (!m) return undefined;
  let v = m[1].trim().replace(/^<!\[CDATA\[([\s\S]*?)\]\]>$/, '$1');
  return v.replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&#39;/g, "'");
}
function parseXMLFeed(text) {
  const items = [];
  const blocks = String(text).match(/<(?:item|product|entry)[\s>][\s\S]*?<\/(?:item|product|entry)>/gi) || [];
  for (const b of blocks) {
    const row = {};
    for (const k of ['title', 'link', 'description', 'price', 'sale_price', 'image_link', 'availability', 'brand', 'product_type', 'currency']) {
      const v = xmlField(b, k);
      if (v !== undefined) row[k] = v;
    }
    // Google Shopping puts the store in <title> only; the feed file's
    // name / the caller's storeName supplies the store. Price may carry
    // the currency ("29.99 USD") — priceAndCurrency handles it.
    const gpc = xmlField(b, 'google_product_category');
    if (gpc !== undefined) row.google_product_category = gpc;
    items.push(row);
  }
  return items;
}
// text -> normalised products. storeName: the store this feed belongs to
// (used when rows don't name one). Throws on unparseable input.
export function parseFeedText(text, storeName) {
  const fmt = detectFormat(text);
  let rows;
  if (fmt === 'json') rows = parseJSONFeed(text);
  else if (fmt === 'csv') rows = parseCSVFeed(text);
  else if (fmt === 'xml') rows = parseXMLFeed(text);
  else throw new Error('empty feed');
  return { format: fmt, products: normalizeItems(rows, storeName) };
}

// ---- searching a parsed feed ----
// Light title match for ranking inside a feed: every content word of
// the query should appear in the title; partial matches score lower.
// This is RANKING ONLY — the worker still runs relevant() as the final
// gate before any feed result is spoken, exactly like web results.
// Whole-word match, normalised (plurals collapse: "bottles" matches
// "bottle") — never a raw substring: "bras" must not match inside
// "brass", or the feed's 8 slots fill with Brass appliances and the
// real items never reach the verdict at all (fix Dec 9, bras).
function feedScore(title, query) {
  const qw = tokenize(query).map(normalizeWord).filter((w) => w.length > 1);
  if (!qw.length) return 0;
  const titleSet = new Set(tokenize(title).map(normalizeWord));
  let hit = 0;
  for (const w of qw) if (titleSet.has(w)) hit++;
  return hit / qw.length;
}
export function searchFeedItems(query, products, maxN) {
  const list = (Array.isArray(products) ? products : [])
    .map((p) => ({ p, s: feedScore(p.title, query) }))
    .filter((x) => x.s > 0)
    .sort((a, b) => b.s - a.s || (a.p.price || Infinity) - (b.p.price || Infinity));
  return list.slice(0, maxN || 8).map((x) => x.p);
}

// Fetch a feed URL (Worker fetch / browser fetch), 8s cap. Returns raw text.
export async function fetchFeedText(url, fetchFn) {
  const f = fetchFn || fetch;
  const ctl = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timer = ctl ? setTimeout(() => { try { ctl.abort(); } catch (e) {} }, 8000) : null;
  try {
    const r = await f(String(url), ctl ? { signal: ctl.signal, headers: { Accept: '*/*' } } : { headers: { Accept: '*/*' } });
    if (!r || !r.ok) throw new Error('feed fetch failed: ' + (r ? r.status : 'no response'));
    return await r.text();
  } finally { if (timer) clearTimeout(timer); }
}

// ---- CJ Product Feed API (GraphQL) — query text only, NO credentials ----
// Pulling a CJ feed needs a signed-in CJ session: a Personal Access
// Token (CJ account -> Developer Portal -> Personal Access Tokens) and
// the feed's adId (from the productFeeds query, companyId = CID
// 8111386). See files/cj-electronic-express-feed-note.md for the exact
// steps. This query is what the pull uses; the token is never stored here.
// Corrected 2026-12-08 from the live pull: companyId is ID! (not
// Int!), and productFeeds returns a wrapper { totalCount, count,
// resultList } — the old query did not validate against CJ's schema.
export const CJ_PRODUCT_FEEDS_QUERY = `query ProductFeeds($companyId: ID!) {
  productFeeds(companyId: $companyId) {
    totalCount count
    resultList { adId advertiserId advertiserName feedName productCount lastUpdated }
  }
}`;
// Corrected 2026-12-08 from the live pull: companyId is ID!, adIds
// is [ID!], keywords is [String!]; there is no plain `category` field
// (the API rejects it) — use productType and googleProductCategory.
export const CJ_SHOPPING_PRODUCTS_QUERY = `query ShoppingProducts($companyId: ID!, $adIds: [ID!], $keywords: [String!], $limit: Int, $offset: Int) {
  shoppingProducts(companyId: $companyId, adIds: $adIds, keywords: $keywords, limit: $limit, offset: $offset) {
    count totalCount
    resultList {
      id title description price { amount currency } salePrice { amount currency }
      link imageLink availability advertiserId advertiserName productType googleProductCategory { id name }
    }
  }
}`;
export const CJ_API_URL = 'https://ads.api.cj.com/query';
