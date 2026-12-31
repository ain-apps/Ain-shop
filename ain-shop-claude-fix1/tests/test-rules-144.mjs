// AIN Shop test 144 — Kroger nearest store by shopper ZIP (fake fetch, offline, 0 cents; NOT proof from a phone).
//   node tests/test-rules-144.mjs
import fs from 'node:fs'; import path from 'node:path'; import { fileURLToPath } from 'node:url';
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const FILES = path.resolve(ROOT, '..'); const SHARED = path.join(FILES, 'ain-shop-shared');
const rd = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');
let pass = 0, fail = 0;
const check = (name, ok, detail) => { if (ok) { pass++; console.log('  ok   ' + name); } else { fail++; console.log('  FAIL ' + name + (detail !== undefined ? '  ' + JSON.stringify(detail).slice(0, 400) : '')); } };
const GR = await import('../grocery.js');
const ENV = { KROGER_CLIENT_ID: 'id-x', KROGER_CLIENT_SECRET: 'secret-x' };
const LOC = (id, name, city, dist) => ({ locationId: id, name, chain: 'KROGER', address: { city, state: 'MI', zipCode: '48237' }, ...(dist != null ? { distance: dist } : {}) });
const PROD = { productId: '0001111041600', description: 'Kroger 2% Milk', brand: 'Kroger', items: [{ size: '1 gal', price: { regular: 3.49, promo: 2.99 }, inventory: { stockLevel: 'HIGH' } }], images: [] };
function fakeFetch({ locations = [], products = [PROD], locStatus = 200 } = {}) {
  const calls = [];
  const fn = async (url, opts = {}) => {
    calls.push(String(url));
    const json = (body, status = 200) => ({ ok: status < 300, status, json: async () => body });
    if (String(url).includes('/oauth2/token')) return json({ access_token: 'tok', expires_in: 1800 });
    if (String(url).includes('/v1/locations')) return locStatus === 200 ? json({ data: locations }) : json({ error: 'insufficient_scope' }, locStatus);
    if (String(url).includes('/v1/products')) return json({ data: products });
    throw new Error('unexpected ' + url);
  };
  fn.calls = calls; return fn;
}
console.log('1. On/off + ZIP cleaning');
check('1a on with ID+SECRET only (no LOCATION_ID); off with KROGER_ON=0 / missing secret', GR.krogerOn(ENV) && !GR.krogerOn({ ...ENV, KROGER_ON: '0' }) && !GR.krogerOn({ KROGER_CLIENT_ID: 'a' }));
check('1b cleanUsZip: 5-digit + ZIP+4 only', GR.cleanUsZip('48237') === '48237' && GR.cleanUsZip('48237-1234') === '48237' && GR.cleanUsZip('Oak Park') === '' && GR.cleanUsZip('') === '');
console.log('2. ZIP -> nearest store -> products');
GR._resetKrogerToken(); GR._resetKrogerLocations();
let f = fakeFetch({ locations: [LOC('far00001', 'Kroger', 'Ferndale', 4.2), LOC('near0001', 'Kroger', 'Oak Park', 1.1)] });
let r = await GR.krogerProducts(ENV, { query: 'milk', zip: '48237' }, { fetch: f });
check('2a nearest by distance wins, products asked at that locationId', r.items.length === 1 && f.calls.some(u => u.includes('filter.locationId=near0001')), f.calls);
check('2b locations query carries zip/limit/radius', f.calls.some(u => u.includes('filter.zipCode.near=48237') && u.includes('filter.limit=5') && u.includes('filter.radiusInMiles=')), f.calls);
check('2c price verbatim (promo), stock, store+city on item + note', r.items[0].price === 2.99 && r.items[0].regular_price === 3.49 && r.items[0].in_stock === true && r.items[0].store_label === 'Kroger in Oak Park' && /nearest Kroger store to ZIP 48237/.test(r.grocery_note.say), r);
check('2d API order used when no distance field', GR.nearestKrogerStore([LOC('a0000001', 'Ralphs', 'LA'), LOC('b0000001', 'Ralphs', 'Pasadena')]).id === 'a0000001');
console.log('3. Cache per ZIP');
const before = f.calls.filter(u => u.includes('/v1/locations')).length;
r = await GR.krogerProducts(ENV, { query: 'eggs', zip: '48237' }, { fetch: f });
check('3a second search same ZIP: no new locations call', f.calls.filter(u => u.includes('/v1/locations')).length === before, f.calls);
console.log('4. No ZIP / no store / fallback');
GR._resetKrogerLocations();
f = fakeFetch({});
r = await GR.krogerProducts(ENV, { query: 'milk' }, { fetch: f });
check('4a no ZIP: honest ask, no network, no fake store', r.items.length === 0 && r.error === 'kroger_no_zip' && /ZIP code/.test(r.grocery_note.say) && f.calls.length === 0, r);
r = await GR.krogerProducts(ENV, { query: 'milk', zip: '99701' }, { fetch: f });
check('4b no store near ZIP: honest line, other sources continue (empty items only)', r.items.length === 0 && r.error === 'kroger_no_store_near_zip' && /no Kroger store near ZIP 99701/.test(r.grocery_note.say), r);
f = fakeFetch({});
r = await GR.krogerProducts({ ...ENV, KROGER_LOCATION_ID: 'fallback1' }, { query: 'milk' }, { fetch: f });
check('4c LOCATION_ID fallback only when no ZIP', r.items.length === 1 && f.calls.some(u => u.includes('filter.locationId=fallback1')) && !f.calls.some(u => u.includes('/v1/locations')), f.calls);
console.log('5. Scope retry + wiring + build 144');
GR._resetKrogerToken(); GR._resetKrogerLocations();
let locTries = 0;
const f2 = async (url) => { const j = (b, s = 200) => ({ ok: s < 300, status: s, json: async () => b });
  if (String(url).includes('/oauth2/token')) return j({ access_token: 'tok', expires_in: 1800 });
  if (String(url).includes('/v1/locations')) { locTries++; return locTries === 1 ? j({ error: 'insufficient_scope' }, 403) : j({ data: [LOC('near0001', 'Kroger', 'Oak Park', 1)] }); }
  return j({ data: [PROD] }); };
r = await GR.krogerProducts(ENV, { query: 'milk', zip: '48237' }, { fetch: f2 });
check('5a locations 403 on product.compact -> one scope-less retry, then products', r.items.length === 1 && locTries === 2, { locTries, r });
const src = rd('_worker.js');
check('5b worker: one leg per search, note on answers, cache sc:v144', /krogerLeg\(env, q\)/.test(src) && /groceryInto\(res, wm\)/.test(src) && /groceryInto\(res, krIdx\)/.test(src) && src.includes("'sc:v147:' + (await"));
check('5c spoken: web turn + live note + Android model/viewmodel', /grocery_note/.test(rd('turntalk.js')) && /grocery_note/.test(rd('ai.js')) && /groceryNote/.test(fs.readFileSync(path.join(FILES, 'ain-shop-android-app/app/src/main/java/com/ainshop/app/data/Models.kt'), 'utf8')));
check('5d test 144 everywhere', /BUILD = 'test 147'/.test(rd('voicemode.js')) && /ainshop-v50-test147/.test(rd('sw.js')) && /AIN Shop test 147/.test(rd('pages/index.html'))
  && JSON.parse(fs.readFileSync(path.join(SHARED, 'config.json'), 'utf8')).test_build === 147
  && ['ain-shop-ios-wrapper', 'ain-shop-ios-wrapper-test127'].every(d => (fs.readFileSync(path.join(FILES, d, 'AINShop/AINShop.xcodeproj/project.pbxproj'), 'utf8').match(/CURRENT_PROJECT_VERSION = 147;/g) || []).length === 2));
check('5e no secret value in grocery.js / worker', !/KROGER_CLIENT_SECRET\s*[:=]\s*['"][^'"]+['"]/.test(rd('grocery.js') + src));
console.log(`\ntest 144 rules: ${pass} passed, ${fail} failed (fake fetch — not proof from a phone)`);
process.exit(fail ? 1 : 0);
