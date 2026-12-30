// AIN Shop test 145 (item 5, Nati approved Dec 30 2026) — eBay as a drop-in store provider, BEHIND A FLAG, OFF.
// While the eBay partner case is pending, this leg exists but never runs: it needs EBAY_ON = "1" AND
// EBAY_CLIENT_ID + EBAY_CLIENT_SECRET (secret_text bindings) on the version. None of those is set on test or
// live today, so ebayOn() is false and the search is exactly as before (no network call, nothing merged).
// When turned on (owner's step, never from here): the official Buy > Browse API item_summary/search,
// application token (client credentials, scope https://api.ebay.com/oauth/api_scope), marketplace EBAY_US,
// fixed-price listings only (an auction's current bid is not a price he can pay), price / shipping / condition
// / seller copied verbatim, never invented. EBAY_CAMPAIGN_ID (optional, plain_text) adds the eBay Partner
// Network end-user context so item links are affiliate links. $0: the Browse API is free. Never food.
export const EBAY_TOKEN_URL = 'https://api.ebay.com/identity/v1/oauth2/token';
export const EBAY_SEARCH_URL = 'https://api.ebay.com/buy/browse/v1/item_summary/search';
export const EBAY_SCOPE = 'https://api.ebay.com/oauth/api_scope';
export const EBAY_ENV = ['EBAY_ON', 'EBAY_CLIENT_ID', 'EBAY_CLIENT_SECRET'];

export function ebayOn(env) {
  return !!(env && String(env.EBAY_ON || '') === '1' && env.EBAY_CLIENT_ID && env.EBAY_CLIENT_SECRET);
}
let TOKEN = null;
export function _resetEbayToken() { TOKEN = null; }

async function ebayToken(env, fetchFn, signal) {
  if (TOKEN && Date.now() < TOKEN.until - 60000) return TOKEN.value;
  const basic = btoa(String(env.EBAY_CLIENT_ID).trim() + ':' + String(env.EBAY_CLIENT_SECRET).trim());
  const r = await fetchFn(EBAY_TOKEN_URL, { method: 'POST', signal,
    headers: { authorization: 'Basic ' + basic, 'content-type': 'application/x-www-form-urlencoded', accept: 'application/json' },
    body: 'grant_type=client_credentials&scope=' + encodeURIComponent(EBAY_SCOPE) });
  if (!r.ok) throw new Error('ebay_token_' + r.status);
  const j = await r.json();
  if (!j || !j.access_token) throw new Error('ebay_token_empty');
  TOKEN = { value: j.access_token, until: Date.now() + (Number(j.expires_in) || 7200) * 1000 };
  return TOKEN.value;
}
function money(m) { const n = m && Number(m.value); return Number.isFinite(n) && n > 0 && (!m.currency || m.currency === 'USD') ? n : null; }

export function mapEbayItem(it) {
  if (!it || !it.title) return null;
  const opts = Array.isArray(it.buyingOptions) ? it.buyingOptions : [];
  if (opts.length && !opts.includes('FIXED_PRICE')) return null;   // auction only: no price he can pay now
  const ship = Array.isArray(it.shippingOptions) && it.shippingOptions[0] ? it.shippingOptions[0] : null;
  const shipCost = ship && ship.shippingCost ? Number(ship.shippingCost.value) : null;
  return {
    title: String(it.title), store: 'eBay', url: it.itemAffiliateWebUrl || it.itemWebUrl || null,
    price: money(it.price), currency: 'USD', price_source: 'store_api', checked_at: Date.now(),
    image: (it.image && it.image.imageUrl) || null, condition: it.condition || null,
    seller: it.seller && it.seller.username ? String(it.seller.username) : null,
    seller_feedback: it.seller && it.seller.feedbackPercentage != null ? String(it.seller.feedbackPercentage) : null,
    shipping: shipCost === 0 ? 'free shipping' : Number.isFinite(shipCost) && shipCost > 0 ? '$' + shipCost.toFixed(2) + ' shipping' : null,
    seller_trust: 'marketplace', source: 'ebay_api', affiliate: !!it.itemAffiliateWebUrl,
  };
}

// q = the search request ({ query, maxPrice? }). -> { items, cents: 0, error? } or null when off.
export async function ebayProducts(env, q, opts) {
  if (!ebayOn(env)) return null;
  const fetchFn = (opts && opts.fetch) || fetch;
  const query = String((q && q.query) || '').trim();
  if (!query) return { items: [], cents: 0, error: 'ebay_no_query' };
  try {
    const tok = await ebayToken(env, fetchFn);
    const qs = new URLSearchParams({ q: query.slice(0, 100), limit: '10', filter: 'buyingOptions:{FIXED_PRICE}' + (q && q.maxPrice ? ',price:[..' + Number(q.maxPrice) + '],priceCurrency:USD' : '') });
    const headers = { authorization: 'Bearer ' + tok, 'X-EBAY-C-MARKETPLACE-ID': 'EBAY_US', accept: 'application/json' };
    if (env.EBAY_CAMPAIGN_ID) headers['X-EBAY-C-ENDUSERCTX'] = 'affiliateCampaignId=' + String(env.EBAY_CAMPAIGN_ID).replace(/[^0-9]/g, '');
    const r = await fetchFn(EBAY_SEARCH_URL + '?' + qs, { headers });
    if (!r.ok) return { items: [], cents: 0, error: 'ebay_api_' + r.status };
    const j = await r.json();
    return { items: (j.itemSummaries || []).map(mapEbayItem).filter(Boolean), cents: 0 };
  } catch (e) { return { items: [], cents: 0, error: 'ebay_api_failed' }; }
}
