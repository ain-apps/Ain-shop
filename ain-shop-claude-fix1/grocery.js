// grocery.js — test 142 (Dec 29 2026): official grocery source integration point (Kroger Product API, free developer tier).
//
// OFF unless all three env values are set on the worker (Cloudflare secret / var — never in code, never in the repo):
//   KROGER_CLIENT_ID      — from developer.kroger.com (free app registration, no bank/tax)
//   KROGER_CLIENT_SECRET  — same app
//   KROGER_LOCATION_ID    — one store id (8 chars) from GET /v1/locations?filter.zipCode.near=<zip>; prices and stock are
//                           only returned for a location, so without it the leg stays off (we never speak a price we were not given)
// Optional: KROGER_ON = "0" turns it off again without removing the secrets.
//
// Cost: $0 (the Product API is free; no AI call). It runs side by side with the web leg for FOOD requests only, with a
// 6 s timeout, so it never adds wait time beyond the leg it runs beside and never touches the daily cents budget.
// What is kept from the answer: title, brand, size, the stated regular/promo price, the stated stock level, picture, page link.
// Nothing is invented: no price -> price null; no inventory field -> in_stock null; delivery/returns are never filled.
//
// STATUS: written and unit-tested against recorded/fixture JSON in the documented shape only — UNTESTED against the live API.
// tools/grocery-debug-142.mjs is the coordinator's one-off live check (milk + eggs, hard cap 25 cents, needs the env above).

export const KROGER_TOKEN_URL = 'https://api.kroger.com/v1/connect/oauth2/token';
export const KROGER_PRODUCTS_URL = 'https://api.kroger.com/v1/products';
export const KROGER_ENV = ['KROGER_CLIENT_ID', 'KROGER_CLIENT_SECRET', 'KROGER_LOCATION_ID'];

export function krogerOn(env) {
  if (!env || String(env.KROGER_ON || '') === '0') return false;
  return KROGER_ENV.every(k => typeof env[k] === 'string' && env[k].trim().length > 0);
}

let TOKEN = { value: '', until: 0 };
export function _resetKrogerToken() { TOKEN = { value: '', until: 0 }; }

async function krogerToken(env, fetchFn, signal) {
  if (TOKEN.value && Date.now() < TOKEN.until - 60000) return TOKEN.value;
  const basic = btoa(env.KROGER_CLIENT_ID.trim() + ':' + env.KROGER_CLIENT_SECRET.trim());
  const r = await fetchFn(KROGER_TOKEN_URL, {
    method: 'POST', signal,
    headers: { authorization: 'Basic ' + basic, 'content-type': 'application/x-www-form-urlencoded', accept: 'application/json' },
    body: 'grant_type=client_credentials&scope=product.compact'
  });
  if (!r.ok) throw new Error('kroger_token_' + r.status);
  const j = await r.json();
  if (!j || !j.access_token) throw new Error('kroger_token_empty');
  TOKEN = { value: j.access_token, until: Date.now() + (Number(j.expires_in) || 1800) * 1000 };
  return TOKEN.value;
}

function slug(s) { return String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 80) || 'item'; }
function num(v) { const n = Number(v); return Number.isFinite(n) && n > 0 ? n : null; }

function pickImage(images) {
  if (!Array.isArray(images)) return null;
  const front = images.find(i => i && i.perspective === 'front') || images[0];
  const sizes = (front && Array.isArray(front.sizes)) ? front.sizes : [];
  const pref = ['large', 'medium', 'xlarge', 'small', 'thumbnail'];
  for (const p of pref) { const s = sizes.find(z => z && z.size === p && z.url); if (s) return s.url; }
  return (sizes.find(z => z && z.url) || {}).url || null;
}

// stockLevel: HIGH | LOW | TEMPORARILY_OUT_OF_STOCK (documented). Anything else / missing -> unknown (null).
export function krogerStock(item) {
  const lvl = item && item.inventory && item.inventory.stockLevel;
  if (lvl === 'HIGH' || lvl === 'LOW') return true;
  if (lvl === 'TEMPORARILY_OUT_OF_STOCK') return false;
  return null;
}

// one Product API row -> the normal product shape the pipeline already uses (same fields as mapWalmartAffiliate)
export function mapKrogerProduct(p) {
  if (!p || !p.productId || !p.description) return null;
  const it = (Array.isArray(p.items) && p.items[0]) || {};
  const pr = it.price || {};
  const regular = num(pr.regular), promo = num(pr.promo);
  const price = promo != null && (regular == null || promo < regular) ? promo : regular;
  const size = String(it.size || '').trim();
  const page = typeof p.productPageURI === 'string' && p.productPageURI.startsWith('/p/')
    ? 'https://www.kroger.com' + p.productPageURI.split('?')[0]
    : 'https://www.kroger.com/p/' + slug(p.description) + '/' + encodeURIComponent(p.productId);
  return {
    title: size && !p.description.toLowerCase().includes(size.toLowerCase()) ? p.description + ', ' + size : p.description,
    store: 'Kroger', url: page,
    price, regular_price: promo != null && regular != null && promo < regular ? regular : null,
    currency: 'USD', price_source: 'store_api', checked_at: Date.now(),
    rating: null, reviews: null, image: pickImage(p.images), brand: String(p.brand || ''), color: '',
    size: size || null, notes: '', in_stock: krogerStock(it),
    upc: p.upc || null, source: 'kroger_api', affiliate: false
  };
}

// the leg itself: returns null when off (the pipeline treats null exactly like the Walmart leg being off)
export async function krogerProducts(env, q, opts = {}) {
  if (!krogerOn(env)) return null;
  const fetchFn = opts.fetch || fetch;
  const term = String((q && q.query) || '').trim().slice(0, 100);
  if (term.length < 3) return { items: [], cents: 0, error: 'kroger_term_short' };   // the API refuses terms under 3 chars
  const c = new AbortController(); const t = setTimeout(() => c.abort(), opts.timeoutMs || 6000);
  try {
    const token = await krogerToken(env, fetchFn, c.signal);
    const qs = new URLSearchParams({ 'filter.term': term, 'filter.locationId': env.KROGER_LOCATION_ID.trim(), 'filter.limit': String(opts.limit || 20) });
    const r = await fetchFn(KROGER_PRODUCTS_URL + '?' + qs, { signal: c.signal, headers: { authorization: 'Bearer ' + token, accept: 'application/json' } });
    if (r.status === 401) _resetKrogerToken();
    if (!r.ok) return { items: [], cents: 0, error: 'kroger_api_' + r.status };
    const j = await r.json();
    const items = (Array.isArray(j && j.data) ? j.data : []).map(mapKrogerProduct).filter(Boolean);
    return { items, cents: 0 };
  } catch (e) {
    return { items: [], cents: 0, error: String(e && e.message || '').startsWith('kroger_') ? e.message : 'kroger_api_failed' };
  } finally { clearTimeout(t); }
}

// grocery LINK PATTERNS (free, no API): how a store's own product / search pages look, so links found by the web leg are
// recognised as real product pages (not search or category pages). Patterns only — nothing is fetched from here.
export const GROCERY_LINK_PATTERNS = [
  { store: 'Kroger',        product: /^https?:\/\/(www\.)?kroger\.com\/p\/[^/]+\/\d{10,14}/i,            search: /kroger\.com\/search\?/i },
  { store: 'Walmart',       product: /^https?:\/\/(www\.)?walmart\.com\/ip\/(?:[^/]+\/)?\d{5,}/i,        search: /walmart\.com\/search\?/i },
  { store: 'Target',        product: /^https?:\/\/(www\.)?target\.com\/p\/[^/]+\/-\/A-\d{6,}/i,          search: /target\.com\/s\?/i },
  { store: 'Instacart',     product: /^https?:\/\/(www\.)?instacart\.com\/products\/\d+/i,               search: /instacart\.com\/store\/s\?/i },
  { store: 'Whole Foods',   product: /^https?:\/\/(www\.)?wholefoodsmarket\.com\/product\/[^/?#]+/i,     search: /wholefoodsmarket\.com\/search\?/i },
  { store: 'Safeway',       product: /^https?:\/\/(www\.)?safeway\.com\/shop\/product-details\.\d+\.html/i, search: /safeway\.com\/shop\/search-results/i },
  { store: 'Albertsons',    product: /^https?:\/\/(www\.)?albertsons\.com\/shop\/product-details\.\d+\.html/i, search: /albertsons\.com\/shop\/search-results/i },
  { store: 'Costco',        product: /^https?:\/\/(www\.)?costco\.com\/[^/?#]+\.product\.\d+\.html/i,    search: /costco\.com\/CatalogSearch/i },
  { store: 'Sprouts',       product: /^https?:\/\/shop\.sprouts\.com\/product\/\d+/i,                    search: /shop\.sprouts\.com\/search/i },
  { store: 'H-E-B',         product: /^https?:\/\/(www\.)?heb\.com\/product-detail\/[^/]+\/\d+/i,        search: /heb\.com\/search/i },
  { store: 'Amazon Fresh',  product: /^https?:\/\/(www\.)?amazon\.com\/(?:[^/]+\/)?dp\/[A-Z0-9]{10}/i,   search: /amazon\.com\/s\?/i }
];

// 'product' | 'search' | null for a URL (null = not a known grocery store or neither page type)
export function groceryLinkKind(url) {
  const u = String(url || '');
  for (const g of GROCERY_LINK_PATTERNS) {
    if (g.product.test(u)) return { store: g.store, kind: 'product' };
    if (g.search.test(u)) return { store: g.store, kind: 'search' };
  }
  return null;
}
