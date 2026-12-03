// Affiliate / feed adapters (test copy only): NO network calls.
// Tests site/feedadapters.js. Run: node tests/test-feedadapters.mjs
import fs from 'fs';
import { fileURLToPath } from 'url';
import path from 'path';

const dir = path.dirname(fileURLToPath(import.meta.url));
const src = fs.readFileSync(path.join(dir, '..', 'site', 'feedadapters.js'), 'utf8');
eval(src);
const F = globalThis.BAIN_FEEDADAPTERS;

let pass = 0, fail = 0;
function check(name, cond, extra) {
  if (cond) { pass++; console.log('PASS ' + name); }
  else { fail++; console.log('FAIL ' + name + (extra ? ' — ' + extra : '')); }
}

const NAMES = ['Sovrn Commerce', 'Datafeedr', 'SerpApi', 'ShopSavvy Data API', 'BuyWhere', 'datawebot', 'Zyte API'];

// ---------- all seven adapters exist, off, keyless ----------
check('adapters: exactly seven', F.adapters.length === 7, String(F.adapters.length));
NAMES.forEach((n) => {
  const a = F.get(n);
  check('adapter exists: ' + n, !!a);
  check('adapter disabled: ' + n, a && a.enabled === false);
  check('adapter apiKey null: ' + n, a && a.apiKey === null);
  check('adapter has endpoint: ' + n, a && typeof a.endpoint === 'string' && a.endpoint.indexOf('https://') === 0, a && a.endpoint);
  check('adapter has docs link: ' + n, a && typeof a.docs === 'string' && a.docs.indexOf('https://') === 0);
  check('adapter has what/kind: ' + n, a && typeof a.what === 'string' && a.what.length > 20 && typeof a.kind === 'string');
  check('adapter has buildRequest + normalise + call: ' + n,
    a && typeof a.buildRequest === 'function' && typeof a.normalise === 'function' && typeof a.call === 'function');
});

// ---------- call() refuses when disabled ----------
NAMES.forEach((n) => {
  const r = F.get(n).call();
  check('call() refuses: ' + n,
    r && r.error === 'disabled' && typeof r.needs === 'string' && r.needs.length > 10, JSON.stringify(r));
  check('call() refusal names what is needed: ' + n,
    r.needs.toLowerCase().indexOf('account') >= 0 || r.needs.toLowerCase().indexOf('key') >= 0, r.needs);
});

// ---------- no key is stored anywhere ----------
check('audit: all disabled, no keys stored',
  (() => { const a = F.audit(); return a.adapters === 7 && a.enabled === 0 && a.keysStored === 0 && a.allDisabled === true; })(),
  JSON.stringify(F.audit()));
check('no key value anywhere in the adapter objects or request shapes',
  F.list().every((x) => x.apiKey === null) &&
  !/dwb_[A-Za-z0-9]{4,}/.test(JSON.stringify(F.adapters)) &&
  !/ss_live_[A-Za-z0-9]{4,}/.test(JSON.stringify(F.adapters)) &&
  !/sk-[A-Za-z0-9]{4,}/.test(JSON.stringify(F.adapters)) &&
  NAMES.every((n) => !/dwb_[A-Za-z0-9]{4,}|ss_live_[A-Za-z0-9]{4,}|sk-[A-Za-z0-9]{4,}/.test(JSON.stringify(F.get(n).buildRequest('test')))));
check('no network call in the module (comments aside)',
  src.indexOf('fetch(') === -1 && src.indexOf('new XMLHttpRequest') === -1);

// ---------- buildRequest: exact request shape, key left null ----------
let r = F.get('Sovrn Commerce').buildRequest('https://www.walmart.com/ip/123', { url: 'https://www.walmart.com/ip/123' });
check('Sovrn buildRequest: GET ping with plain URL, key null',
  r.method === 'GET' && r.url === 'https://api.viglink.com/api/ping' && r.params.url === 'https://www.walmart.com/ip/123' && r.params.key === null, JSON.stringify(r));

r = F.get('Datafeedr').buildRequest('nike running shoes');
check('Datafeedr buildRequest: POST search with LIKE condition, aid/akey null',
  r.method === 'POST' && r.url === 'https://api.datafeedr.com/search' && r.body.aid === null && r.body.akey === null &&
  r.body.query[0] === 'name LIKE nike running shoes', JSON.stringify(r));

r = F.get('SerpApi').buildRequest('nike running shoes');
check('SerpApi buildRequest: GET search.json, google_shopping, key null',
  r.method === 'GET' && r.url === 'https://serpapi.com/search.json' && r.params.engine === 'google_shopping' &&
  r.params.q === 'nike running shoes' && r.params.api_key === null, JSON.stringify(r));

r = F.get('ShopSavvy Data API').buildRequest('611247373064');
check('ShopSavvy buildRequest: GET offers by barcode id',
  r.method === 'GET' && r.url === 'https://api.shopsavvy.com/v1/products/offers' && r.params.ids === '611247373064', JSON.stringify(r));

r = F.get('BuyWhere').buildRequest('iphone 15');
check('BuyWhere buildRequest: GET search with q + country',
  r.method === 'GET' && r.url === 'https://api.buywhere.io/products/search' && r.params.q === 'iphone 15', JSON.stringify(r));

r = F.get('datawebot').buildRequest('running shoes');
check('datawebot buildRequest: POST requests with search capability, no key in body',
  r.method === 'POST' && r.url === 'https://api.datawebot.com/v1/requests' && r.body.capability === 'search' &&
  r.body.query === 'running shoes' && JSON.stringify(r.body).indexOf('dwb_') === -1, JSON.stringify(r));

r = F.get('Zyte API').buildRequest('https://www.walmart.com/ip/123', { url: 'https://www.walmart.com/ip/123' });
check('Zyte buildRequest: POST extract with product URL',
  r.method === 'POST' && r.url === 'https://api.zyte.com/v1/extract' && r.body.url === 'https://www.walmart.com/ip/123' && r.body.product === true, JSON.stringify(r));

// ---------- normalise: documented sample -> app product shape ----------
// Every normalise(sample) must return exactly the app shape, with
// missing fields as null — never invented.
function shapeOk(p) {
  return p && typeof p === 'object' &&
    ['title', 'price', 'currency', 'store', 'url', 'image', 'in_stock'].every((k) => k in p);
}
NAMES.forEach((n) => {
  const a = F.get(n);
  const p = a.normalise(a.sample);
  check('normalise shape: ' + n, shapeOk(p), JSON.stringify(p));
  check('normalise sample price: ' + n, p && p.price === 49.99, JSON.stringify(p));
  // Zyte's record carries no merchant: the store is the URL the
  // caller supplied, so store honestly stays null for Zyte.
  if (n === 'Zyte API') {
    check('normalise sample title/store: ' + n,
      p && p.title === 'Nike Air Zoom Pegasus 40' && p.store === null, JSON.stringify(p));
  } else {
    check('normalise sample title/store: ' + n,
      p && p.title === 'Nike Air Zoom Pegasus 40' && p.store === 'Walmart', JSON.stringify(p));
  }
});
check('normalise: Sovrn uses the sale price, not retail',
  F.get('Sovrn Commerce').normalise(F.get('Sovrn Commerce').sample).price === 49.99);
check('normalise: Datafeedr converts integer cents (4999 -> 49.99)',
  F.get('Datafeedr').normalise(F.get('Datafeedr').sample).price === 49.99);
check('normalise: Datafeedr in_stock is null (no stock field in its record)',
  F.get('Datafeedr').normalise(F.get('Datafeedr').sample).in_stock === null);
check('normalise: SerpApi prefers extracted_price over the "$49.99" string',
  F.get('SerpApi').normalise(F.get('SerpApi').sample).price === 49.99);
check('normalise: SerpApi in_stock is null (Google Shopping gives no stock state)',
  F.get('SerpApi').normalise(F.get('SerpApi').sample).in_stock === null);
check('normalise: ShopSavvy maps retailer + availability',
  (() => { const p = F.get('ShopSavvy Data API').normalise(F.get('ShopSavvy Data API').sample); return p.store === 'Walmart' && p.in_stock === true; })());
check('normalise: BuyWhere reads price.amount / price.currency',
  (() => { const p = F.get('BuyWhere').normalise(F.get('BuyWhere').sample); return p.price === 49.99 && p.currency === 'USD'; })());
check('normalise: Zyte reads the nested product + InStock',
  (() => { const p = F.get('Zyte API').normalise(F.get('Zyte API').sample); return p.title === 'Nike Air Zoom Pegasus 40' && p.in_stock === true; })());
check('normalise: Zyte also accepts a flat record',
  (() => { const p = F.get('Zyte API').normalise({ name: 'Milk', price: 3.5, currency: 'USD', availability: 'OutOfStock', url: 'https://example.com/milk' }); return p.title === 'Milk' && p.in_stock === false; })());

// Missing fields stay null — never invented.
check('normalise: missing price/currency/store/image stay null (SerpApi)',
  (() => {
    const p = F.get('SerpApi').normalise({ title: 'Mystery item', link: 'https://example.com/x' });
    return p.price === null && p.currency === null && p.store === null && p.image === null && p.in_stock === null && p.title === 'Mystery item';
  })());
check('normalise: missing everything but a title stays null elsewhere',
  (() => {
    const p = F.get('datawebot').normalise({ title: 'Mystery item' });
    return p.price === null && p.currency === null && p.store === null && p.url === null && p.image === null && p.in_stock === null;
  })());
check('normalise: null sample returns null',
  NAMES.every((n) => F.get(n).normalise(null) === null));
check('normalise: price 0 is not a price',
  F.get('datawebot').normalise({ title: 'Free?', price: 0, seller: 'X' }).price === null);

// ---------- helpers ----------
check('get: unknown name returns null', F.get('No Such Service') === null);
check('list: seven summaries, all disabled', F.list().length === 7 && F.list().every((x) => x.enabled === false));
check('parsePrice: "$59.99" string', F.parsePrice('$59.99') === 59.99);
check('stockFrom: InStock true, OutOfStock false, unknown null',
  F.stockFrom('InStock') === true && F.stockFrom('OutOfStock') === false && F.stockFrom('maybe') === null);

console.log(JSON.stringify({ total: pass + fail, passed: pass, failed: fail }));
if (fail) process.exit(1);
