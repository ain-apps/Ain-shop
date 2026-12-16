// Build 120 chunk C: search actually whole-web + prices on top 3.
// Verified Dec 14 live: "running shoes" 48 items/5 stores and
// "earbuds" 59/3 answered from the feed index alone (indexFirstMin
// 10 was the only gate), top-3 price=null (feed rows start priceless,
// enrich keeps rows whose page yields no price, no re-rank after).
// Covers, with mocked legs (no live search, no network): indexRichness
// thin/rich calls, ensurePricedTop3 promotion without inventing
// prices, mergeSearchLists interleave/dedupe/exclusion/price-limit/
// cap, processSearchResults priced top 3, and the shopSearch wiring
// (thin -> partial + background web leg under the same caps;
// speculative never starts the web leg and a thin speculative answer
// is not cached/remembered; rich index unchanged).
// Run: node tests/test-search-webleg.mjs
import * as W from '../../ain-shop-shared/web/_worker.js';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const dir = path.dirname(fileURLToPath(import.meta.url));
const webDir = path.join(dir, '..', '..', 'ain-shop-shared', 'web');
const workerSrc = fs.readFileSync(path.join(webDir, '_worker.js'), 'utf8');

let pass = 0, fail = 0;
function check(name, cond, extra) {
  if (cond) { pass++; console.log('PASS ' + name); }
  else { fail++; console.log('FAIL ' + name + (extra ? ' — ' + extra : '')); }
}

const L = W.DEFAULTS;
const item = (store, i, price) => ({
  title: 'Running Shoes Model ' + i, store, price: price === undefined ? 50 + i : price,
  url: 'https://www.' + store.toLowerCase().replace(/[^a-z]/g, '') + '.com/product/running-shoes-' + i,
  rating: null, source: 'feed',
});
const listOf = (n, stores, priced = true) =>
  Array.from({ length: n }, (_, i) => item(stores[i % stores.length], i, priced ? 50 + i : null));

// ---- indexRichness: the Dec 14 live cases are thin ----
const shoes = W.indexRichness(listOf(48, ['A', 'B', 'C', 'D', 'E']), { stores: [] }, L);
check('running shoes 48/5 stores is thin (total)', shoes.thin && shoes.reasons.includes('total'), JSON.stringify(shoes));
const earbuds = W.indexRichness(listOf(59, ['A', 'B', 'C']), { stores: [] }, L);
check('earbuds 59/3 stores is thin (total+stores)', earbuds.thin && earbuds.reasons.includes('stores'), JSON.stringify(earbuds));
const perfume = W.indexRichness(listOf(100, ['FragranceShop', 'Perfumania']), { stores: [] }, L);
check('perfume 100/2 stores is thin (stores only)', perfume.thin && perfume.reasons.join() === 'stores', JSON.stringify(perfume));
const rich = W.indexRichness(listOf(100, ['A', 'B', 'C', 'D', 'E', 'F']), { stores: [] }, L);
check('rich index 100/6 stores priced stands alone', !rich.thin && rich.priced_top >= 3, JSON.stringify(rich));
const socks = W.indexRichness(listOf(100, ['A', 'B', 'C', 'D']), { stores: [] }, L);
check('socks-like 100/4 stores priced stands alone (no web cost)', !socks.thin, JSON.stringify(socks));
const unpriced = W.indexRichness(listOf(100, ['A', 'B', 'C', 'D', 'E'], false), { stores: [] }, L);
check('full but priceless top is thin (prices)', unpriced.thin && unpriced.reasons.includes('prices'), JSON.stringify(unpriced));
const namedRich = W.indexRichness(listOf(90, ['Walmart']), { stores: ['Walmart'] }, L);
check('named-store 90/1 store is not thin on stores', !namedRich.thin, JSON.stringify(namedRich));
const namedThin = W.indexRichness(listOf(20, ['Walmart']), { stores: ['Walmart'] }, L);
check('named-store 20 items is thin on total', namedThin.thin && namedThin.reasons.includes('total'), JSON.stringify(namedThin));
check('thresholds in DEFAULTS', L.indexRichMin === 80 && L.indexRichStores === 4 && L.indexFirstMin === 10);

// ---- ensurePricedTop3 ----
const mixed = [item('A', 1, null), item('B', 2, 20), item('C', 3, null), item('D', 4, 40), item('E', 5, 50), item('F', 6, null)];
const fixed = W.ensurePricedTop3(mixed);
check('top 3 all priced after promotion', fixed.slice(0, 3).every((p) => p.price != null), JSON.stringify(fixed.map((p) => p.price)));
check('priced #2 keeps its slot, donors in rank order', fixed[1].store === 'B' && fixed[0].store === 'D' && fixed[2].store === 'E',
  JSON.stringify(fixed.map((p) => p.store)));
check('displaced unpriced land right after top 3, nothing lost',
  fixed.length === 6 && fixed[3].store === 'A' && fixed[4].store === 'C' && fixed[5].store === 'F',
  JSON.stringify(fixed.map((p) => p.store)));
check('no price invented (priced count unchanged)',
  fixed.filter((p) => p.price != null).length === mixed.filter((p) => p.price != null).length);
const already = [item('A', 1, 10), item('B', 2, 20), item('C', 3, 30), item('D', 4, null)];
check('already-priced top 3 untouched', W.ensurePricedTop3(already).map((p) => p.store).join() === 'A,B,C,D');
const nonePriced = listOf(5, ['A', 'B'], false);
check('no priced items: list unchanged, prices stay null',
  W.ensurePricedTop3(nonePriced).every((p) => p.price === null));
const farDonor = [item('A', 1, null), item('B', 2, 20), item('C', 3, 30),
  ...Array.from({ length: 20 }, (_, i) => item('X', 100 + i, null)), item('Z', 999, 99)];
check('donor outside the top-20 window is not promoted',
  W.ensurePricedTop3(farDonor)[0].price === null);

// ---- mergeSearchLists with mocked legs ----
const idxLeg = listOf(48, ['SoccerGarage', 'DreamPairs', 'Nortiv8', 'BrunoMarc', 'Durango']);
idxLeg[0] = Object.assign({}, idxLeg[0], { price: null });
idxLeg[2] = Object.assign({}, idxLeg[2], { price: null });
const webLeg = [
  { title: 'Nike Running Shoes', store: 'Amazon', price: 89.99, url: 'https://www.amazon.com/Nike-Running/dp/B0ABC12345', source: 'web' },
  { title: 'Adidas Running Shoes', store: 'Walmart', price: 64.98, url: 'https://www.walmart.com/ip/Adidas-Running/123456789', source: 'web' },
  { title: 'Asics Running Shoes', store: 'Target', price: 79.99, url: 'https://www.target.com/p/asics-running/-/A-12345678', source: 'web' },
  // duplicate of an index page (tracking query differs) — must dedupe
  Object.assign({}, idxLeg[1], { url: idxLeg[1].url + '?utm_source=x', source: 'web' }),
  { title: 'Puma Running Shoes', store: 'Best Buy', price: 74.99, url: 'https://www.bestbuy.com/product/puma-running/1234567.p', source: 'web' },
];
const merged = W.mergeSearchLists(idxLeg, webLeg, { stores: [], exclude_stores: [] }, 100);
check('merge grows the list with web items', merged.length === 48 + 4, String(merged.length));
check('merge dedupes the same page', new Set(merged.map((p) => W.normUrl(p.url))).size === merged.length);
check('web stores surface early (interleaved, affiliate first)',
  merged.slice(0, 8).some((p) => p.store === 'Amazon') && merged.slice(0, 8).some((p) => p.store === 'Walmart'),
  JSON.stringify(merged.slice(0, 8).map((p) => p.store)));
check('merged top 3 priced', merged.slice(0, 3).every((p) => p.price != null),
  JSON.stringify(merged.slice(0, 3).map((p) => [p.store, p.price])));
const mergedStores = new Set(merged.map((p) => p.store));
check('merged store count beats index-only 5', mergedStores.size >= 9, String(mergedStores.size));
const mergedEx = W.mergeSearchLists(idxLeg, webLeg, { stores: [], exclude_stores: ['Amazon'] }, 100);
check('merge honours store exclusion', mergedEx.every((p) => p.store !== 'Amazon'));
const mergedCap = W.mergeSearchLists(listOf(100, ['A', 'B', 'C', 'D']), webLeg, { stores: [], exclude_stores: [] }, 100);
check('merge keeps the 100 cap', mergedCap.length === 100, String(mergedCap.length));
const mergedLimit = W.mergeSearchLists(idxLeg, webLeg, { stores: [], exclude_stores: [], max_price: 70 }, 100);
check('merge drops priced items over the limit, keeps unknown-price',
  mergedLimit.every((p) => p.price == null || p.price <= 70.01) && mergedLimit.some((p) => p.price === null));

// ---- processSearchResults (web path): priced top 3 ----
const q = W.cleanQuery({ query: 'wireless earbuds' });
const webItems = [
  { title: 'JBL Vibe Beam True Wireless Earbuds', store: 'Amazon', price: null, url: 'https://www.amazon.com/Wireless-Earbuds/dp/B0ABC12345' },
  { title: 'Apple AirPods Pro Wireless Earbuds', store: 'Target', price: null, url: 'https://www.target.com/p/wireless-earbuds-bluetooth/-/A-12345678' },
  { title: 'JBL Tune Flex True Wireless Earbuds', store: 'Best Buy', price: 99, url: 'https://www.bestbuy.com/product/jbl-earbuds/1234567.p' },
  { title: 'Apple AirPods 4 Wireless Earbuds', store: 'Target', price: 79.99, url: 'https://www.target.com/p/airpods-earbuds/-/A-87654321' },
  { title: 'JBL Live Beam True Wireless Earbuds', store: 'Walmart', price: 49.98, url: 'https://www.walmart.com/ip/JBL-Earbuds/987654321' },
];
const out = await W.processSearchResults({}, { items: webItems, urls: [] }, null, q, { maxResults: 100 }, true);
check('web path top 3 priced when priced items exist',
  out.list.length >= 3 && out.list.slice(0, 3).every((p) => p.price != null),
  JSON.stringify(out.list.slice(0, 3).map((p) => [p.store, p.price])));

// ---- speed: merge+richness are pure and fast on full lists ----
const t0 = Date.now();
for (let i = 0; i < 200; i++) { W.mergeSearchLists(idxLeg, webLeg, { stores: [], exclude_stores: [] }, 100); W.indexRichness(merged, { stores: [] }, L); }
check('merge+richness x200 under 1s (no search slowdown)', Date.now() - t0 < 1000, String(Date.now() - t0) + 'ms');

// ---- shopSearch wiring (source, same style as speculative suite) ----
check('thin gate excludes speculative and fresh', /rich\.thin && !speculative && !fresh/.test(workerSrc));
check('web leg under same caps (bump ip/global + spend reserve)',
  /bump\(env, `srch:\$\{d\}:\$\{ipHash\}`, L\.ipSearchesDay\)/.test(workerSrc) &&
  /spend\(env, L, L\.searchReserveCents, d\)/.test(workerSrc));
check('thin index answers partial at once, web merges in background',
  /partial: true, web_pending: true/.test(workerSrc) && /mergeSearchLists\(list, out2\.list, q, L\.maxResults/.test(workerSrc));
check('merged answer source names both legs', /source: 'feed_index\+web_search'/.test(workerSrc));
check('background merge settles the budget with real cents', /settle\(env, d, L\.searchReserveCents, cents2\)/.test(workerSrc));
check('web-leg failure keeps index answer final (no delete)',
  /web leg died: keep the index answer/.test(workerSrc));
check('thin speculative answer not cached/remembered',
  /!\(speculative && rich\.thin\)/.test(workerSrc) && /if \(!rich\.thin\) ctx\.waitUntil\(\(async \(\) => \{ const mk = await monthMemoryKey/.test(workerSrc));
check('extra price-check chunks until 3 priced (up to 50; build 121 also one rated-donor chunk to 30)',
  /pricedN\(\) < 3 && checkedN < Math\.min\(50, idxList\.length\)/.test(workerSrc) &&
  /!speculative && !fresh && ratedN\(\) < 3 && checkedN < Math\.min\(30, idxList\.length\)/.test(workerSrc));
check('cache key bumped to sc:v31y (build 124 thin web fill)', workerSrc.includes("'sc:v31y:'") && !workerSrc.includes("const ck = 'sc:v31v:'"));
check('caps-refused thin answer is final, not 429', /res\.web_capped = true/.test(workerSrc));

console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
