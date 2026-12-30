// grocery.js — test 144 (Dec 29 2026): Kroger nearest store by the shopper's ZIP (official Kroger APIs, free tier).
//
// ON unless KROGER_ON = "0", when both env values are set on the worker (Cloudflare secret_text — never in code/repo):
//   KROGER_CLIENT_ID / KROGER_CLIENT_SECRET — from developer.kroger.com (free app registration)
//   KROGER_LOCATION_ID — OPTIONAL fallback only: used when the shopper gave no ZIP. With a ZIP, the nearest store
//                        to that ZIP is found per shopper (Locations API), so every Kroger store is possible.
// No ZIP and no fallback: no Kroger leg and an honest grocery_note asking for the ZIP (never a fake store).
// No store near the ZIP: an honest grocery_note; the other sources continue as before.
// Prices/stock are verbatim from Kroger for that store; the store name + city ride on every item and in the note.
// Cache: locationId per ZIP in memory only (24 h found / 1 h not-found; a worker restart just looks it up again).
// Cost $0. Runs beside the web leg for FOOD only, 6 s timeout. Nothing invented: no price -> null, no stock -> null.

export const KROGER_TOKEN_URL = 'https://api.kroger.com/v1/connect/oauth2/token';
export const KROGER_PRODUCTS_URL = 'https://api.kroger.com/v1/products';
export const KROGER_LOCATIONS_URL = 'https://api.kroger.com/v1/locations';
export const KROGER_RADIUS_MILES = 100;
export const KROGER_ENV = ['KROGER_CLIENT_ID', 'KROGER_CLIENT_SECRET'];   // test 144: LOCATION_ID is a fallback, not required

export function krogerOn(env) {
  if (!env || String(env.KROGER_ON || '') === '0') return false;
  return KROGER_ENV.every(k => typeof env[k] === 'string' && env[k].trim().length > 0);
}

let TOKENS = {};   // scope -> { value, until }
export function _resetKrogerToken() { TOKENS = {}; }

async function krogerToken(env, fetchFn, signal, scope) {
  const sc = scope == null ? 'product.compact' : scope;
  const held = TOKENS[sc];
  if (held && held.value && Date.now() < held.until - 60000) return held.value;
  const basic = btoa(env.KROGER_CLIENT_ID.trim() + ':' + env.KROGER_CLIENT_SECRET.trim());
  const r = await fetchFn(KROGER_TOKEN_URL, {
    method: 'POST', signal,
    headers: { authorization: 'Basic ' + basic, 'content-type': 'application/x-www-form-urlencoded', accept: 'application/json' },
    body: 'grant_type=client_credentials' + (sc ? '&scope=' + encodeURIComponent(sc) : '')
  });
  if (!r.ok) throw new Error('kroger_token_' + r.status);
  const j = await r.json();
  if (!j || !j.access_token) throw new Error('kroger_token_empty');
  TOKENS[sc] = { value: j.access_token, until: Date.now() + (Number(j.expires_in) || 1800) * 1000 };
  return TOKENS[sc].value;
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
export function mapKrogerProduct(p, storeInfo) {
  if (!p || !p.productId || !p.description) return null;
  const it = (Array.isArray(p.items) && p.items[0]) || {};
  const pr = it.price || {};
  const regular = num(pr.regular), promo = num(pr.promo);
  const price = promo != null && (regular == null || promo < regular) ? promo : regular;
  const size = String(it.size || '').trim();
  const page = typeof p.productPageURI === 'string' && p.productPageURI.startsWith('/p/')
    ? 'https://www.kroger.com' + p.productPageURI.split('?')[0]
    : 'https://www.kroger.com/p/' + slug(p.description) + '/' + encodeURIComponent(p.productId);
  const si = storeInfo || {};
  const storeName = String(si.name || 'Kroger').trim() || 'Kroger';
  const city = String(si.city || '').trim();
  return {
    title: size && !p.description.toLowerCase().includes(size.toLowerCase()) ? p.description + ', ' + size : p.description,
    store: storeName, store_label: city ? storeName + ' in ' + city : storeName, url: page,
    price, regular_price: promo != null && regular != null && promo < regular ? regular : null,
    currency: 'USD', price_source: 'store_api', checked_at: Date.now(),
    rating: null, reviews: null, image: pickImage(p.images), brand: String(p.brand || ''), color: '',
    size: size || null, notes: city ? 'at ' + storeName + ' in ' + city : '', in_stock: krogerStock(it),
    kroger_location: si.id ? { id: si.id, name: storeName, city: city || null, state: si.state || null, zip: si.zip || null, distance_miles: si.distance_miles != null ? si.distance_miles : null } : null,
    upc: p.upc || null, source: 'kroger_api', affiliate: false
  };
}


// ---- test 144: nearest store by the shopper's ZIP ----
export function cleanUsZip(z) { const m = String(z || '').trim().match(/^(\d{5})(?:-\d{4})?$/); return m ? m[1] : ''; }
let LOC_CACHE = new Map();   // zip -> { until, store|null }  (in memory only; restart = look up again)
export function _resetKrogerLocations() { LOC_CACHE = new Map(); }
export function krogerStoreOf(loc) {
  if (!loc || !loc.locationId) return null;
  const a = loc.address || {};
  const d = Number(loc.distance);
  return { id: String(loc.locationId), name: String(loc.name || loc.chain || 'Kroger').trim() || 'Kroger',
    city: String(a.city || '').trim(), state: String(a.state || '').trim(), zip: String(a.zipCode || '').trim(),
    distance_miles: Number.isFinite(d) && d >= 0 ? Math.round(d * 10) / 10 : null };
}
export function nearestKrogerStore(rows) {
  const stores = (Array.isArray(rows) ? rows : []).map(krogerStoreOf).filter(Boolean);
  if (!stores.length) return null;
  const withD = stores.filter(x => x.distance_miles != null);
  return withD.length ? withD.slice().sort((a, b) => a.distance_miles - b.distance_miles)[0] : stores[0];   // API order = nearest first
}
async function krogerLocations(env, fetchFn, signal, zip) {
  const qs = new URLSearchParams({ 'filter.zipCode.near': zip, 'filter.limit': '5', 'filter.radiusInMiles': String(KROGER_RADIUS_MILES) });
  // product.compact first (same token as products); if Locations refuses that scope, one retry with a scope-less token.
  for (const scope of ['product.compact', '']) {
    const token = await krogerToken(env, fetchFn, signal, scope);
    const r = await fetchFn(KROGER_LOCATIONS_URL + '?' + qs, { signal, headers: { authorization: 'Bearer ' + token, accept: 'application/json' } });
    if (r.ok) { const j = await r.json(); return { rows: Array.isArray(j && j.data) ? j.data : [], scope: scope || '(none)' }; }
    if (r.status === 401) _resetKrogerToken();
    if ((r.status === 401 || r.status === 403) && scope) continue;
    let detail = ''; try { const j = await r.json(); detail = String((j && (j.error_description || j.error || (j.errors && j.errors[0] && (j.errors[0].reason || j.errors[0].code)))) || '').slice(0, 120); } catch (e) {}
    throw new Error('kroger_locations_' + r.status + (detail ? ':' + detail : ''));
  }
  throw new Error('kroger_locations_403');
}
export async function krogerNearestStore(env, zip, opts = {}) {
  const z = cleanUsZip(zip); if (!z) return null;
  const hit = LOC_CACHE.get(z);
  if (hit && Date.now() < hit.until) return hit.store;
  const fetchFn = opts.fetch || fetch;
  const c = opts.signal ? null : new AbortController();
  const t = c ? setTimeout(() => c.abort(), opts.timeoutMs || 6000) : null;
  try {
    const { rows } = await krogerLocations(env, fetchFn, opts.signal || c.signal, z);
    const store = nearestKrogerStore(rows);
    LOC_CACHE.set(z, { store, until: Date.now() + (store ? 24 * 3600e3 : 3600e3) });
    return store;
  } finally { if (t) clearTimeout(t); }
}
export function groceryNote(kind, zip, store) {
  if (kind === 'no_zip') return { kind, say: "I don't have your ZIP code, so I can't check your nearest Kroger. Tell me your ZIP code and I'll check Kroger prices near you." };
  if (kind === 'no_store') return { kind, zip, say: 'There is no Kroger store near ZIP ' + zip + ', so these prices are from other stores.' };
  if (kind === 'store' && store) return { kind, zip: zip || null, store: { name: store.name, city: store.city || null, state: store.state || null, distance_miles: store.distance_miles },
    say: 'Kroger prices are from ' + store.name + (store.city ? ' in ' + store.city : '') + (zip ? ', the nearest Kroger store to ZIP ' + zip : '') + '.' };
  return null;
}

// the leg itself: returns null when off (the pipeline treats null exactly like the Walmart leg being off)
export async function krogerProducts(env, q, opts = {}) {
  if (!krogerOn(env)) return null;
  const fetchFn = opts.fetch || fetch;
  const term = String((q && q.query) || '').trim().slice(0, 100);
  if (term.length < 3) return { items: [], cents: 0, error: 'kroger_term_short' };   // the API refuses terms under 3 chars
  const zip = cleanUsZip(opts.zip || (q && q.zip));
  const fallbackId = typeof env.KROGER_LOCATION_ID === 'string' ? env.KROGER_LOCATION_ID.trim() : '';
  if (!zip && !fallbackId) return { items: [], cents: 0, error: 'kroger_no_zip', grocery_note: groceryNote('no_zip') };
  const c = new AbortController(); const t = setTimeout(() => c.abort(), opts.timeoutMs || 6000);
  try {
    let store = null;
    if (zip) {
      store = await krogerNearestStore(env, zip, { fetch: fetchFn, signal: c.signal });
      if (!store) return { items: [], cents: 0, error: 'kroger_no_store_near_zip', grocery_note: groceryNote('no_store', zip) };
    } else store = { id: fallbackId, name: 'Kroger', city: '', state: '', zip: '', distance_miles: null };
    const token = await krogerToken(env, fetchFn, c.signal);
    const qs = new URLSearchParams({ 'filter.term': term, 'filter.locationId': store.id, 'filter.limit': String(opts.limit || 20) });
    const r = await fetchFn(KROGER_PRODUCTS_URL + '?' + qs, { signal: c.signal, headers: { authorization: 'Bearer ' + token, accept: 'application/json' } });
    if (r.status === 401) _resetKrogerToken();
    if (!r.ok) return { items: [], cents: 0, error: 'kroger_api_' + r.status, grocery_note: groceryNote('store', zip, store) };
    const j = await r.json();
    const items = (Array.isArray(j && j.data) ? j.data : []).map((row) => mapKrogerProduct(row, store)).filter(Boolean);
    return { items, cents: 0, kroger_store: { id: store.id, name: store.name, city: store.city || null, state: store.state || null, zip: zip || null, distance_miles: store.distance_miles },
      grocery_note: items.length ? groceryNote('store', zip, store) : null };
  } catch (e) {
    const msg = String(e && e.message || '');
    return { items: [], cents: 0, error: msg.startsWith('kroger_') ? msg : 'kroger_api_failed' };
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
