// Batch 1 (Dec 9): CJ Tech For Less + Creality US feeds wired into live
// search alongside Electronic Express. Tests the shared worker's feed
// path WITHOUT live network: the asset fetch is mocked to serve the
// three real built feed assets by path, and the fast (no page-check)
// pipeline is used, so no store pages are read.
// Run: node tests/test-cj-batch1-worker.mjs  (from ain-shop-deploy-own-account/tests)
// Checks:
//  1. a US '3d printer' search returns Creality feed items;
//  2. a US 'laptop battery' search returns Tech For Less feed items;
//  3. a US 'headphones' search still returns Electronic Express items;
//  4. a US 'shoes' search now returns Tech For Less items (EE had none);
//  5. partial failure: one asset 404s, the other two still load;
//  6. total failure: no crash, web items survive, no feed items;
//  7. non-US: no feed items; 8. named other store: no feed items.
// No credentials. No live fetches. No writes outside this test's results JSON.
import * as W from '../../ain-shop-shared/web/_worker.js';
import { readFileSync, writeFileSync } from 'node:fs';

const ASSETS = {
  '/feed-cj-ee.json': readFileSync('../../ain-shop-shared/web/feed-cj-ee.json', 'utf8'),
  '/feed-cj-tfl.json': readFileSync('../../ain-shop-shared/web/feed-cj-tfl.json', 'utf8'),
  '/feed-cj-creality-us.json': readFileSync('../../ain-shop-shared/web/feed-cj-creality-us.json', 'utf8'),
};
function mockEnv(missing) {
  return {
    ASSETS: {
      fetch: async (req) => {
        const path = new URL(req.url).pathname;
        if (missing && missing.includes(path)) return new Response('not found', { status: 404 });
        if (!ASSETS[path]) return new Response('not found', { status: 404 });
        return new Response(ASSETS[path], { status: 200, headers: { 'content-type': 'application/json' } });
      },
    },
  };
}
const L = { maxResults: 20 };
const WEB = {
  items: [{ title: 'Sony WH-1000XM5 Wireless Noise Canceling Over-Ear Headphones Black', price: 299, currency: 'USD', url: 'https://www.bestbuy.com/site/sony-wh-1000xm5-wireless-noise-canceling-over-ear-headphones-black/6505727.p?skuId=6505727', store: 'Best Buy', source: 'web' }],
  urls: ['https://www.bestbuy.com/site/sony-wh-1000xm5-wireless-noise-canceling-over-ear-headphones-black/6505727.p?skuId=6505727'],
};
const qUS = (query) => ({ query, stores: [], min_price: null, max_price: null, country: 'US', fast: '' });

let pass = 0, fail = 0;
function check(name, cond, detail) {
  if (cond) { pass++; console.log('PASS', name); }
  else { fail++; console.log('FAIL', name, detail || ''); }
}

// 1. 3d printer -> Creality
const out1 = await W.processSearchResults(mockEnv(), WEB, null, qUS('3d printer'), L, true);
const cr1 = out1.list.filter((p) => p.source === 'feed' && p.store === 'Creality');
check('US 3d printer: Creality feed items', cr1.length >= 1, 'creality=' + cr1.length);
console.log('  creality titles:', cr1.map((p) => p.title).slice(0, 3));

// 2. laptop battery -> Tech For Less
const out2 = await W.processSearchResults(mockEnv(), WEB, null, qUS('laptop battery'), L, true);
const tfl2 = out2.list.filter((p) => p.source === 'feed' && p.store === 'Tech For Less');
check('US laptop battery: Tech For Less feed items', tfl2.length >= 1, 'tfl=' + tfl2.length);
check('US laptop battery: TFL URLs are techforless.com', tfl2.every((p) => /techforless\.com\/products\//.test(p.url)), JSON.stringify(tfl2.map((p) => p.url)));

// 3. headphones -> Electronic Express still there
const out3 = await W.processSearchResults(mockEnv(), WEB, null, qUS('headphones'), L, true);
const ee3 = out3.list.filter((p) => p.source === 'feed' && p.store === 'Electronic Express');
check('US headphones: Electronic Express feed items', ee3.length >= 1, 'ee=' + ee3.length);
check('US headphones: feed price null (fast path)', ee3.every((p) => p.price == null), JSON.stringify(ee3.map((p) => p.price)));
check('US headphones: web item still present', out3.list.some((p) => p.source === 'web'), 'list=' + out3.list.length);

// 4. shoes -> Tech For Less (EE had none)
const out4 = await W.processSearchResults(mockEnv(), WEB, null, qUS('shoes'), L, true);
const tfl4 = out4.list.filter((p) => p.source === 'feed' && p.store === 'Tech For Less');
check('US shoes: Tech For Less feed items (new)', tfl4.length >= 1, 'tfl=' + tfl4.length);

// 5. Partial failure: TFL asset 404s — EE + Creality still load.
// Fresh module instance (query string busts Node's ESM cache).
const W5 = await import('../../ain-shop-shared/web/_worker.js?fresh-partial-404');
const out5 = await W5.processSearchResults(mockEnv(['/feed-cj-tfl.json']), WEB, null, qUS('headphones'), L, true);
check('partial 404 (TFL): EE items still load', out5.list.some((p) => p.source === 'feed' && p.store === 'Electronic Express'), 'feed=' + out5.list.filter((p) => p.source === 'feed').length);
const out5b = await W5.processSearchResults(mockEnv(['/feed-cj-tfl.json']), WEB, null, qUS('3d printer'), L, true);
check('partial 404 (TFL): Creality items still load', out5b.list.some((p) => p.source === 'feed' && p.store === 'Creality'), 'feed=' + out5b.list.filter((p) => p.source === 'feed').length);

// 6. Total failure: all assets 404 — no crash, web survives, no feed items.
const W6 = await import('../../ain-shop-shared/web/_worker.js?fresh-all-404');
const out6 = await W6.processSearchResults(mockEnv(['/feed-cj-ee.json', '/feed-cj-tfl.json', '/feed-cj-creality-us.json']), WEB, null, qUS('headphones'), L, true);
check('all 404: no throw, web item present', out6.list.some((p) => p.source === 'web'), 'list=' + out6.list.length);
check('all 404: no feed items', out6.list.filter((p) => p.source === 'feed').length === 0, 'feed=' + out6.list.filter((p) => p.source === 'feed').length);

// 7. Non-US: no feed items
const out7 = await W.processSearchResults(mockEnv(), WEB, null, { ...qUS('headphones'), country: 'GB' }, L, true);
check('non-US: no feed items', out7.list.filter((p) => p.source === 'feed').length === 0, 'feed=' + out7.list.filter((p) => p.source === 'feed').length);

// 8. Named other store: feed items dropped
const out8 = await W.processSearchResults(mockEnv(), WEB, null, { ...qUS('headphones'), stores: ["Lowe's"] }, L, true);
check('named Lowes: no feed items', out8.list.filter((p) => p.source === 'feed').length === 0, 'feed=' + out8.list.filter((p) => p.source === 'feed').length);

// 9. Merged index identity count (3 assets merged, 0 cross-feed titles)
const merged = { version: 1, createdAt: 0, feeds: [], entries: {} };
for (const body of Object.values(ASSETS)) {
  const j = JSON.parse(body);
  merged.feeds.push(...j.feeds);
  for (const [k, e] of Object.entries(j.entries)) {
    const ex = merged.entries[k];
    if (ex) { for (const o of (e.offers || [])) if (!ex.offers.some((x) => x.url === o.url)) ex.offers.push(o); }
    else merged.entries[k] = e;
  }
}
check('merged index: 10,376 identities', Object.keys(merged.entries).length === 10376, String(Object.keys(merged.entries).length));
check('merged index: 10,793 offers', Object.values(merged.entries).reduce((n, e) => n + (e.offers || []).length, 0) === 10793, String(Object.values(merged.entries).reduce((n, e) => n + (e.offers || []).length, 0)));

// 10. feedItemsLive dedupe (Batch 1 fix): a feed item already in the
// answer must not be added again — otherwise longServe / monthMemory
// re-added the same items on every repeat and the list grew
// (headphones 24 -> 31 -> 38...). Stub global fetch so enrich reads a
// canned product page (JSON-LD price $10) instead of the real store,
// and give the worker a mock D1 for the page/robots caches.
function mockD1() {
  const kv = new Map();
  return {
    prepare(sql) {
      const bound = (...args) => ({
        async first() {
          if (/SELECT v, exp FROM kv/.test(sql)) { const row = kv.get(args[0]); return row ? { v: row.v, exp: row.exp } : null; }
          return null;
        },
        async run() {
          if (/INSERT INTO kv/.test(sql)) kv.set(args[0], { v: args[1], exp: args[2] });
          if (/DELETE FROM kv WHERE k/.test(sql)) kv.delete(args[0]);
          return {};
        },
        async all() { return { results: [] }; },
      });
      // D1 prepared statements also support .run()/.first() without
      // .bind() (ready_ runs CREATE TABLE that way).
      return { bind: bound, async run() { return {}; }, async first() { return null; }, async all() { return { results: [] }; } };
    },
  };
}
const origFetch = globalThis.fetch;
globalThis.fetch = async () => new Response('<html><head><script type="application/ld+json">{"@type":"Product","name":"Stub Headphones","offers":{"price":10,"priceCurrency":"USD"}}</script></head><body></body></html>', { status: 200, headers: { 'content-type': 'text/html' } });
const envLive = { ASSETS: mockEnv().ASSETS, BAIN_DB: mockD1() };
const qH = { query: 'headphones', stores: [], min_price: null, max_price: null, country: 'US', fast: '' };
const live1 = await W.feedItemsLive(envLive, qH, { maxResults: 20, pageTimeoutMs: 3500 });
check('feedItemsLive headphones: items returned', live1.length >= 1, 'n=' + live1.length);
check('feedItemsLive headphones: live price from stub page', live1.every((p) => p.price === 10), JSON.stringify(live1.map((p) => p.price)));
const seenH = new Set(live1.map((p) => W.normUrl(p.url)));
const live2 = await W.feedItemsLive(envLive, qH, { maxResults: 20, pageTimeoutMs: 3500 }, seenH);
check('feedItemsLive headphones: all already in answer -> none added', live2.length === 0, 'n=' + live2.length);
const halfSeen = new Set([...seenH].slice(0, Math.floor(seenH.size / 2)));
const live3 = await W.feedItemsLive(envLive, qH, { maxResults: 20, pageTimeoutMs: 3500 }, halfSeen);
check('feedItemsLive headphones: half excluded -> rest returned', live3.length === live1.length - halfSeen.size, `n=${live3.length} expected=${live1.length - halfSeen.size}`);
globalThis.fetch = origFetch;

const summary = { generatedAt: new Date().toISOString(), pass, fail, mergedIdentities: Object.keys(merged.entries).length };
writeFileSync('test-cj-batch1-worker-results.json', JSON.stringify(summary, null, 2));
console.log(JSON.stringify(summary));
if (fail) process.exit(1);
