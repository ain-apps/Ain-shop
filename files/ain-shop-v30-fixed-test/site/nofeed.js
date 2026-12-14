// AIN Shop — NO-FEED FALLBACK (TEST COPY ONLY).
// Item 5 of the cheaper-with-best-AI list (user approved 2026-12-03):
// if a store has NO affiliate feed, the app must still find and sell
// that item by voice. This module live-checks that store's own page
// for JUST the top results being spoken — name, price if it can be
// got, and why it fits — instead of paying a search API or guessing.
//
// Rules, same as feedreader.js:
// - A price is only ever read off the live page (JSON-LD product data
//   first, then Open Graph / meta price tags, then a $ amount on the
//   page). A page with no usable price gives price null — "price not
//   listed" — never invented, never guessed, never carried over from
//   another product or an old check.
// - Stock is true/false only when the page actually says so; anything
//   else is null ("stock not stated").
// - NOTHING is cached here: there is no store, no cache write, no
//   index. The extracted price lives only in the spoken result for
//   that one check, stamped with checked_at. A later search checks
//   the page again.
// - The live fetch runs for AT MOST 3 pages per call (the top results
//   being spoken). liveCheckPages() fetches only the first `limit`
//   pages (default 3) and reports the rest as skipped. It never
//   crawls a store.
// - The relevance gate is the same idea as relevant() in _worker.js:
//   a page whose title does not match the query is never spoken.
//   rankNoFeed() / matchesQuery() do the ranking; the worker's
//   relevant() remains the final gate before speaking (see tests).
//
// No network in the pure functions (extractProductFromHtml,
// matchesQuery, fitReason, rankNoFeed, speakableResult). The fetch
// helpers take an injected fetch function so tests never touch the
// network, and cap at 8 seconds like feedreader.js. No account, no
// key, no credential anywhere in this file. Pure ES module: no
// browser globals. Not wired into app.js / ai.js / _worker.js —
// standalone, test copy only.

const MAX_PAGES_PER_CALL = 3;
export { MAX_PAGES_PER_CALL };

function clean(s, max) {
  const t = String(s == null ? '' : s).replace(/\s+/g, ' ').trim();
  return max ? t.slice(0, max) : t;
}
function deent(s) {
  return String(s || '').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&apos;/g, "'");
}
// A real price is a finite number greater than zero. Same rule as
// feedreader.js / pricespeech.js: 0, negative, NaN or non-numeric is
// NOT a price.
export function parsePriceValue(v) {
  if (v == null || v === '') return null;
  if (typeof v === 'number') return isFinite(v) && v > 0 ? v : null;
  const s = String(v).replace(/[^0-9.,-]/g, '').replace(/,(?=\d{3}\b)/g, '').replace(',', '.');
  if (s === '' || s === '-' || s === '.') return null;
  const n = parseFloat(s);
  return isFinite(n) && n > 0 ? n : null;
}
function stockOf(v) {
  if (v == null || v === '') return null;
  if (typeof v === 'boolean') return v;
  const s = String(v).toLowerCase();
  if (/outofstock|out_of_stock|out of stock|soldout|sold out|unavailable|discontinued/.test(s)) return false;
  if (/instock|in_stock|in stock|available|limitedavailability|preorder|backorder/.test(s)) return true;
  return null;
}
function currencyOf(v) {
  const c = String(v || '').trim().toUpperCase();
  return /^[A-Z]{3}$/.test(c) ? c : '';
}

// ---- reading a store page (pure: HTML string in, product out) ----
function metaContent(html, prop) {
  // <meta property="og:title" content="..."> or name="..." — either order.
  const re = new RegExp('<meta[^>]+(?:property|name)=["\']' + prop + '["\'][^>]*content=["\']([^"\']*)["\']', 'i');
  const m = html.match(re);
  if (m) return deent(m[1]);
  const re2 = new RegExp('<meta[^>]+content=["\']([^"\']*)["\'][^>]*?(?:property|name)=["\']' + prop + '["\']', 'i');
  const m2 = html.match(re2);
  return m2 ? deent(m2[1]) : undefined;
}
function jsonLdProducts(html) {
  const out = [];
  const blocks = html.match(/<script[^>]+type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi) || [];
  for (const b of blocks) {
    const inner = b.replace(/^<script[^>]*>/i, '').replace(/<\/script>$/i, '');
    let j;
    try { j = JSON.parse(inner); } catch (e) { continue; }
    const walk = (x) => {
      if (!x || typeof x !== 'object') return;
      if (Array.isArray(x)) { x.forEach(walk); return; }
      const type = String(x['@type'] || '');
      if (/product/i.test(type)) out.push(x);
      if (x['@graph']) walk(x['@graph']);
      if (x.mainEntity) walk(x.mainEntity);
    };
    walk(j);
  }
  return out;
}
function priceFromJsonLd(p) {
  // offers may be one object or a list; take the first usable price.
  const offers = p.offers;
  const list = Array.isArray(offers) ? offers : offers ? [offers] : [];
  for (const o of list) {
    if (!o || typeof o !== 'object') continue;
    const price = parsePriceValue(o.price);
    if (price != null) {
      return {
        price,
        currency: currencyOf(o.priceCurrency || p.priceCurrency || ''),
        in_stock: stockOf(o.availability || ''),
      };
    }
  }
  const price = parsePriceValue(p.price);
  if (price != null) return { price, currency: currencyOf(p.priceCurrency || ''), in_stock: stockOf(p.offers && p.offers.availability ? p.offers.availability : '') };
  return null;
}
function titleFromHtml(html) {
  const og = metaContent(html, 'og:title');
  if (og) return clean(og, 200);
  const m = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  if (m) return clean(deent(m[1]).replace(/<[^>]+>/g, ''), 200);
  return '';
}

// html: the store page's HTML. pageUrl: the page checked. storeName:
// the store it belongs to (used when the page does not name one).
// Returns one app product { title, price, currency, store, url,
// image, in_stock, brand, category, source: 'store_page',
// checked_at } or null when the page yields no usable title.
// Price comes only from the page, in this order: JSON-LD product
// data, og:price:amount / product:price:amount meta, then a $ amount
// on the page. No price found -> price null. Never invented.
export function extractProductFromHtml(html, pageUrl, storeName) {
  const h = String(html || '');
  if (!h) return null;
  const url = clean(pageUrl, 500);
  const store = clean(storeName, 60);
  const ld = jsonLdProducts(h);
  let title = '', price = null, currency = '', inStock = null, brand = '', image = '';
  if (ld.length) {
    const p = ld[0];
    title = clean(p.name, 200);
    brand = clean(typeof p.brand === 'string' ? p.brand : (p.brand && p.brand.name) || '', 80);
    const img = Array.isArray(p.image) ? p.image[0] : p.image;
    image = clean(typeof img === 'string' ? img : (img && img.url) || '', 500);
    const pf = priceFromJsonLd(p);
    if (pf) { price = pf.price; currency = pf.currency; inStock = pf.in_stock; }
  }
  if (!title) title = titleFromHtml(h);
  if (!title) return null;
  // Meta price tags (og:price:amount, product:price:amount) beat a
  // bare $ amount on the page, which is only a last resort.
  if (price == null) {
    const ogPrice = metaContent(h, 'og:price:amount') || metaContent(h, 'product:price:amount');
    const p2 = parsePriceValue(ogPrice);
    if (p2 != null) {
      price = p2;
      currency = currencyOf(metaContent(h, 'og:price:currency') || metaContent(h, 'product:price:currency') || '');
    }
  }
  if (price == null) {
    const m = h.match(/itemprop=["']price["'][^>]*content=["']([^"']+)["']/i)
      || h.match(/class=["'][^"']*price[^"']*["'][^>]*>\s*\$?\s*([0-9][0-9,]*\.[0-9]{2})/i)
      || h.match(/\$\s*([0-9][0-9,]*\.[0-9]{2})/);
    if (m) price = parsePriceValue(m[1]);
  }
  if (inStock == null) {
    const ogAvail = metaContent(h, 'og:availability') || metaContent(h, 'product:availability');
    inStock = stockOf(ogAvail || '');
  }
  return {
    title,
    price, // null when the page gives no price — never invented
    currency: currency || 'USD',
    store,
    url,
    image,
    in_stock: inStock,
    brand,
    category: '',
    source: 'store_page',
    checked_at: Date.now(),
  };
}

// ---- matching a query (ranking only; relevant() is the final gate) ----
function queryWords(query) {
  return String(query || '').toLowerCase().replace(/[^a-z0-9 ]/g, ' ').split(/\s+/).filter((w) => w.length > 1);
}
export function matchedWords(title, query) {
  const t = ' ' + String(title || '').toLowerCase() + ' ';
  return queryWords(query).filter((w) => t.indexOf(w) >= 0);
}
// True when at least half the query's content words appear in the
// title — the same bar feedreader's feedScore uses for a usable hit.
export function matchesQuery(title, query) {
  const qw = queryWords(query);
  if (!qw.length) return false;
  return matchedWords(title, query).length / qw.length >= 0.5;
}
// Why this item fits, in words the app can speak: the matched words,
// plus brand when the query named one. Never claims a fit it cannot show.
export function fitReason(product, query) {
  if (!product || !product.title) return '';
  const hits = matchedWords(product.title, query);
  const bits = [];
  if (hits.length) bits.push('matches ' + hits.map((w) => "'" + w + "'").join(' and ') + ' in the title');
  if (product.brand && String(query || '').toLowerCase().indexOf(String(product.brand).toLowerCase()) >= 0) {
    bits.push('brand ' + product.brand);
  }
  if (product.category) bits.push('in ' + product.category);
  if (!bits.length) return 'from ' + (product.store || 'the store');
  return bits.join('; ');
}

// Rank live-checked products for a query: best title match first,
// then cheapest (price null sorts last — a missing price never wins
// by looking cheap). Only matching items are kept.
export function rankNoFeed(query, products, maxN) {
  const list = (Array.isArray(products) ? products : [])
    .filter((p) => p && p.title && matchesQuery(p.title, query))
    .map((p) => ({ p, hits: matchedWords(p.title, query).length }))
    .sort((a, b) => b.hits - a.hits || (a.p.price || Infinity) - (b.p.price || Infinity));
  return list.slice(0, maxN || 3).map((x) => x.p);
}

// Spoken-ready shape for one live-checked product. Price null stays
// null (spoken as "price not listed"); fit is the spoken reason.
export function speakableResult(product, query) {
  if (!product || !product.title) return null;
  return {
    title: product.title,
    price: product.price != null ? product.price : null,
    currency: product.currency || '',
    in_stock: product.in_stock === true ? true : product.in_stock === false ? false : null,
    store: product.store || '',
    url: product.url || '',
    fit: fitReason(product, query),
    price_checked_at: product.checked_at || null,
    price_source: product.price != null ? 'store_page' : null,
  };
}

// ---- live checking (fetch injected; at most `limit` pages, default 3) ----
// Fetch one store page (8s cap, like feedreader.js) and extract the
// product. Returns the product, or { error } when the page cannot be
// read or yields no title. fetchFn defaults to global fetch.
export async function checkStorePage(url, fetchFn, storeName) {
  const f = fetchFn || fetch;
  const ctl = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timer = ctl ? setTimeout(() => { try { ctl.abort(); } catch (e) {} }, 8000) : null;
  try {
    const r = await f(String(url), ctl ? { signal: ctl.signal, headers: { Accept: 'text/html,*/*' } } : { headers: { Accept: 'text/html,*/*' } });
    if (!r || !r.ok) return { error: 'page_fetch_failed', status: r ? r.status : null, url: String(url) };
    const html = await r.text();
    const product = extractProductFromHtml(html, url, storeName);
    if (!product) return { error: 'no_product_on_page', url: String(url) };
    return product;
  } catch (e) {
    return { error: 'page_fetch_failed', url: String(url) };
  } finally { if (timer) clearTimeout(timer); }
}

// Live-check a store's pages for a query — the no-feed fallback.
// pages: [{ url, store }] in the order the search ranked them. Only
// the FIRST `limit` pages (default 3, the top results being spoken)
// are fetched; the rest are reported as skipped, never fetched.
// Returns { results, checked, skipped, errors }: results are the
// ranked, query-matching, spoken-ready products (at most `limit`).
export async function liveCheckPages(query, pages, fetchFn, limit) {
  const n = limit == null ? MAX_PAGES_PER_CALL : Math.max(0, Math.min(limit, MAX_PAGES_PER_CALL));
  const list = Array.isArray(pages) ? pages : [];
  const toCheck = list.slice(0, n);
  const skipped = Math.max(0, list.length - toCheck.length);
  const found = [];
  const errors = [];
  for (const pg of toCheck) {
    if (!pg || !pg.url) { errors.push({ error: 'no_url', url: '' }); continue; }
    const res = await checkStorePage(pg.url, fetchFn, pg.store || '');
    if (res && res.error) errors.push(res);
    else if (res) found.push(res);
  }
  const ranked = rankNoFeed(query, found, n);
  return {
    results: ranked.map((p) => speakableResult(p, query)).filter(Boolean),
    checked: toCheck.length,
    skipped,
    errors,
  };
}
