// Job 10 (Dec 8): CJ Electronic Express feed wired into live search.
// Tests the shared worker's feed path WITHOUT live network: the asset
// fetch is mocked to serve the real built feed-cj-ee.json, and the fast
// (no page-check) pipeline is used, so no store pages are read.
// Run: node tests/test-cj-ee-worker.mjs  (from ain-shop-deploy-own-account/tests)
// Checks:
//  1. a US 'headphones' search returns Electronic Express feed items
//     (source 'feed', live price null in the fast path — enrich fills
//     it in the full path);
//  2. a broken asset fetch never crashes the search — web items still
//     come back, feed items are just absent;
//  3. a non-US search gets no feed items (Electronic Express is US);
//  4. a search naming another store drops the feed items (wantsStore).
// No credentials. No live fetches. No writes outside this test's results JSON.
import * as W from '../../ain-shop-shared/web/_worker.js';
import { readFileSync, writeFileSync } from 'node:fs';

const FEED_JSON = readFileSync('../../ain-shop-shared/web/feed-cj-ee.json', 'utf8');
const FEED = JSON.parse(FEED_JSON);

function mockEnv(ok) {
  return {
    ASSETS: {
      fetch: async () => {
        if (!ok) throw new Error('asset fetch failed (mock)');
        return new Response(FEED_JSON, { status: 200, headers: { 'content-type': 'application/json' } });
      },
    },
  };
}
const L = { maxResults: 20 };
const WEB = {
  items: [{ title: 'Sony WH-1000XM5 Wireless Noise Canceling Over-Ear Headphones Black', price: 299, currency: 'USD', url: 'https://www.bestbuy.com/site/sony-wh-1000xm5-wireless-noise-canceling-over-ear-headphones-black/6505727.p?skuId=6505727', store: 'Best Buy', source: 'web' }],
  urls: ['https://www.bestbuy.com/site/sony-wh-1000xm5-wireless-noise-canceling-over-ear-headphones-black/6505727.p?skuId=6505727'],
};
const qUS = { query: 'headphones', stores: [], min_price: null, max_price: null, country: 'US', fast: '' };

let pass = 0, fail = 0;
function check(name, cond, detail) {
  if (cond) { pass++; console.log('PASS', name); }
  else { fail++; console.log('FAIL', name, detail || ''); }
}

// 1. US search: feed items present
const out1 = await W.processSearchResults(mockEnv(true), WEB, null, qUS, L, true);
const feed1 = out1.list.filter((p) => p.source === 'feed');
const ee1 = feed1.filter((p) => p.store === 'Electronic Express');
check('US headphones: feed items returned', feed1.length >= 1, 'feed=' + feed1.length);
check('US headphones: Electronic Express named', ee1.length >= 1, 'ee=' + ee1.length);
check('US headphones: feed price null (fast path)', ee1.every((p) => p.price == null), JSON.stringify(ee1.map((p) => p.price)));
check('US headphones: feed URLs are EE product pages', ee1.every((p) => /electronicexpress\.com\/catalog\//.test(p.url)), JSON.stringify(ee1.map((p) => p.url)));
check('US headphones: web item still present', out1.list.some((p) => p.source === 'web'), 'list=' + out1.list.length);
console.log('  feed titles:', feed1.map((p) => p.title).slice(0, 5));

// 2. Broken asset fetch: no crash, web items survive, no feed items.
// The module caches the index once loaded, so this needs a FRESH
// module instance (query string busts Node's ESM cache) — otherwise
// test 1's loaded index would be served from cache.
const W2 = await import('../../ain-shop-shared/web/_worker.js?fresh-broken-asset');
const out2 = await W2.processSearchResults(mockEnv(false), WEB, null, qUS, L, true);
check('broken asset: no throw, web item present', out2.list.some((p) => p.source === 'web'), 'list=' + out2.list.length);
check('broken asset: no feed items', out2.list.filter((p) => p.source === 'feed').length === 0, 'feed=' + out2.list.filter((p) => p.source === 'feed').length);

// 3. Non-US: no feed items
const out3 = await W.processSearchResults(mockEnv(true), WEB, null, { ...qUS, country: 'GB' }, L, true);
check('non-US: no feed items', out3.list.filter((p) => p.source === 'feed').length === 0, 'feed=' + out3.list.filter((p) => p.source === 'feed').length);

// 4. Named other store: feed items dropped
const out4 = await W.processSearchResults(mockEnv(true), WEB, null, { ...qUS, stores: ["Lowe's"] }, L, true);
check('named Lowes: no feed items', out4.list.filter((p) => p.source === 'feed').length === 0, 'feed=' + out4.list.filter((p) => p.source === 'feed').length);

// 5. feedMatchesFor unit checks (pure, no env)
check('feedMatchesFor: headphones top 8', W.feedMatchesFor('headphones', FEED, 8).length === 8, String(W.feedMatchesFor('headphones', FEED, 8).length));
check('feedMatchesFor: shoes empty', W.feedMatchesFor('shoes', FEED, 8).length === 0, String(W.feedMatchesFor('shoes', FEED, 8).length));
check('feedMatchesFor: null index safe', W.feedMatchesFor('headphones', null, 8).length === 0);

const summary = { generatedAt: new Date().toISOString(), pass, fail, feedIdentities: Object.keys(FEED.entries).length };
writeFileSync('test-cj-ee-worker-results.json', JSON.stringify(summary, null, 2));
console.log(JSON.stringify(summary));
if (fail) process.exit(1);
