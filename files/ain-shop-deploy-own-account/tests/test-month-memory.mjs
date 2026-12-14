// Month-long search memory tests (v41, 2026-11-30).
// Part A: module unit tests (fake D1, no network).
// Part B: end-to-end through the REAL shared worker default export, with a
// fake D1 (kv + search_memory) and a stubbed fetch for store pages and
// OpenAI. Proves the feature works in shopSearch, not just in the module.
// Run: node test-month-memory.mjs   (from ain-shop-deploy-own-account/tests/)
// Exit code 0 = all pass, 1 = a failure (prints which).
import * as W from '../../ain-shop-shared/web/_worker.js';
import * as MM from '../../ain-shop-shared/web/monthmemory.js';

let pass = 0, fail = 0;
function ok(cond, name, extra) {
  if (cond) { pass++; console.log('  ok  ' + name); }
  else { fail++; console.log('FAIL  ' + name + (extra ? ' — ' + extra : '')); }
}

// ---- fake D1 (kv + search_memory), Map-backed ----
class FakeD1 {
  constructor() { this.kv = new Map(); this.mem = new Map(); }
  prepare(sql) {
    const self = this;
    const make = (a) => ({
      async run() {
        if (/^CREATE TABLE/i.test(sql)) return {};
        if (/^DELETE FROM search_memory WHERE qk/i.test(sql)) { self.mem.delete(a[0]); return {}; }
        if (/^DELETE FROM search_memory WHERE searched_at/i.test(sql)) { for (const [k, v] of [...self.mem]) if (v.searched_at < a[0]) self.mem.delete(k); return {}; }
        if (/^INSERT INTO search_memory/i.test(sql)) { self.mem.set(a[0], { payload: a[1], searched_at: a[2] }); return {}; }
        if (/^INSERT INTO kv/i.test(sql)) { self.kv.set(a[0], { v: a[1], exp: a[2] }); return {}; }
        if (/^DELETE FROM kv WHERE k/i.test(sql)) { self.kv.delete(a[0]); return {}; }
        if (/^DELETE FROM kv WHERE exp/i.test(sql)) { for (const [k, v] of [...self.kv]) if (v.exp != null && v.exp < a[0]) self.kv.delete(k); return {}; }
        return {};
      },
      async first() {
        if (/^SELECT v, exp FROM kv/i.test(sql)) { const r = self.kv.get(a[0]); return r ? { v: r.v, exp: r.exp } : null; }
        if (/RETURNING v/i.test(sql)) { // incr: (k, by, exp, now)
          const row = self.kv.get(a[0]); const now = a[3];
          let v, exp;
          if (!row || (row.exp != null && row.exp < now)) { v = a[1]; exp = a[2]; }
          else { v = (parseFloat(row.v) || 0) + a[1]; exp = row.exp; }
          self.kv.set(a[0], { v: String(v), exp });
          return { v: String(v) };
        }
        if (/^SELECT payload, searched_at FROM search_memory/i.test(sql)) { const r = self.mem.get(a[0]); return r ? { payload: r.payload, searched_at: r.searched_at } : null; }
        if (/^SELECT COUNT\(\*\)/i.test(sql)) return { n: 0 };
        return null;
      },
      async all() { return { results: [] }; },
    });
    const unbound = make([]);
    unbound.bind = (...a) => make(a);
    return unbound;
  }
}
const env = { BAIN_DB: new FakeD1() };
env.BAIN_DB.kv.set('openai_key', { v: 'sk-test-fake', exp: null });

// ---- Part A: module unit tests ----
console.log('Part A — monthmemory module');
const q1 = W.cleanQuery({ query: 'running shoes' });
const q1b = W.cleanQuery({ query: 'running shoes' });
const q2 = W.cleanQuery({ query: 'running boots' });
const q3 = W.cleanQuery({ query: 'running shoes', max_price: 50 });
const k1 = await MM.monthMemoryKey(q1);
const k1b = await MM.monthMemoryKey(q1b);
const k2 = await MM.monthMemoryKey(q2);
const k3 = await MM.monthMemoryKey(q3);
ok(k1 && k1 === k1b, 'same search -> same key');
ok(k1 !== k2, 'different search -> different key');
ok(k1 !== k3, 'price limit changes the key');

const seed = [
  { title: 'Nike Running Shoes for Men', store: 'walmart.com', url: 'https://www.walmart.com/ip/11111111', price: 29.99, price_text: '$29.99', currency: 'USD', price_source: 'search', rating: 4.5, reviews: 120, brand: 'Nike', in_stock: true, junk: 'dropped' },
  { title: 'Adidas Running Shoes', store: 'amazon.com', url: 'https://www.amazon.com/dp/B000123456', price: 49.99, price_text: '$49.99', currency: 'USD', price_source: 'search', rating: 4.0, reviews: 80, brand: 'Adidas', in_stock: true },
  { title: 'New Balance Running Shoes', store: 'target.com', url: 'https://www.target.com/p/22222222', price: 39.99, price_text: '$39.99', currency: 'USD', price_source: 'search', rating: 4.2, reviews: 50, brand: 'New Balance', in_stock: true },
];
ok(await MM.monthMemoryRemember(env, k1, seed, 3) === true, 'remember stores a search');
const hit = await MM.monthMemoryLookup(env, k1);
ok(hit && hit.products.length === 3 && hit.total === 3, 'lookup returns the stored products + total', JSON.stringify(hit && hit.products.length));
ok(hit && hit.products[0].title === 'Nike Running Shoes for Men' && hit.products[0].junk === undefined, 'stored product keeps facts, drops extra fields');
ok(hit && typeof hit.searched_at === 'number', 'lookup carries the searched date');
ok(await MM.monthMemoryRemember(env, k1, [], 0) === false, 'empty results are never stored');
ok(await MM.monthMemoryLookup(env, k2) === null, 'unknown search -> no memory');
ok(MM.monthMemoryCleanProduct({ title: 'No link' }) === null, 'product without a URL is dropped');
ok(MM.monthMemoryCleanProduct({ title: 'Bad price', url: 'https://x/y', price: -5 }).price === null, 'bad price is dropped, item kept');

// expiry: a row 31 days old reads back as nothing and is deleted
const kOld = await MM.monthMemoryKey(W.cleanQuery({ query: 'old search' }));
await MM.monthMemoryRemember(env, kOld, [{ title: 'Old Thing', store: 'walmart.com', url: 'https://www.walmart.com/ip/9', price: 1.00 }], 1);
env.BAIN_DB.mem.get(kOld).searched_at = Date.now() - 31 * 86400000;
ok(await MM.monthMemoryLookup(env, kOld) === null, '31-day-old memory is expired');
ok(!env.BAIN_DB.mem.has(kOld), 'expired row is deleted on lookup');

// recheck: fresh price on page, unreadable page, gone page, affiliate
const fakeReadPage = async (e, u) => {
  if (u.includes('walmart.com')) return { ok: true, data: { title: 'Nike Running Shoes for Men', price: 12.50, currency: 'USD', in_stock: true } };
  if (u.includes('amazon.com')) return { ok: false, why: 'not_read' };
  return { ok: false, why: 'gone', status: 404 };
};
const rc = await MM.monthMemoryRecheck(env, seed, W.limits ? null : null, fakeReadPage);
ok(rc.items.length === 2, 'recheck drops the gone item, keeps 2', 'got ' + rc.items.length);
ok(rc.rechecked === 1 && rc.dropped === 1, 'recheck counts: 1 re-checked, 1 dropped', JSON.stringify({ rechecked: rc.rechecked, dropped: rc.dropped }));
const nike = rc.items.find(p => p.store === 'walmart.com');
ok(nike && nike.price === 12.50 && nike.price_source === 'store_page' && nike.price_rechecked === true, 'page price replaces the remembered price');
const adidas = rc.items.find(p => p.store === 'amazon.com');
ok(adidas && adidas.price === 49.99 && adidas.price_source === 'memory', 'unreadable page keeps the remembered price, marked memory');
const aff = await MM.monthMemoryRecheck(env, [{ title: 'Aff Item', store: 'walmart.com', url: 'https://www.walmart.com/ip/8', price: 9.99, source: 'walmart_affiliate' }], null, async () => { throw new Error('must not fetch'); });
ok(aff.items.length === 1 && aff.items[0].price_source === 'memory' && aff.rechecked === 0, 'affiliate item is never page-fetched, kept as memory');

// prune keeps fresh rows, drops old ones
const kPrune = await MM.monthMemoryKey(W.cleanQuery({ query: 'prune me' }));
await MM.monthMemoryRemember(env, kPrune, [{ title: 'Prune Thing', store: 'walmart.com', url: 'https://www.walmart.com/ip/7', price: 2.00 }], 1);
env.BAIN_DB.mem.get(kPrune).searched_at = Date.now() - 40 * 86400000;
ok(await MM.monthMemoryPrune(env) === true, 'prune runs');
ok(!env.BAIN_DB.mem.has(kPrune), 'prune deletes the 40-day-old row');
ok(env.BAIN_DB.mem.has(k1), 'prune keeps the fresh row');

// the remembered products survive the real search pipeline unchanged
const pipe = W.sortSearchResults(W.filterSearchResults(seed, 'running shoes'), 'running shoes');
ok(pipe.length === 3, 'remembered products pass the real filter + sort', 'got ' + pipe.length);

// ---- Part B: end-to-end through the real worker ----
console.log('Part B — end-to-end through shopSearch (real worker, fake D1 + stubbed fetch)');
const WALMART_HTML = '<html><head><script type="application/ld+json">{"@context":"https://schema.org","@type":"Product","name":"Nike Running Shoes for Men","offers":{"@type":"Offer","price":12.50,"priceCurrency":"USD","availability":"https://schema.org/InStock"}}</script></head><body></body></html>';
const pages = {
  'https://www.walmart.com/robots.txt': { ok: true, status: 200, text: 'User-agent: *\nDisallow:\n' },
  'https://www.target.com/robots.txt': { ok: true, status: 200, text: 'User-agent: *\nDisallow:\n' },
  'https://www.walmart.com/ip/11111111': { ok: true, status: 200, text: WALMART_HTML },
  'https://www.target.com/p/22222222': { ok: false, status: 404, text: 'Not Found' },
};
const realFetch = globalThis.fetch;
globalThis.fetch = async (url) => {
  const u = String(url);
  if (u.startsWith('https://api.openai.com/')) return { ok: false, status: 401, statusText: 'Unauthorized', url: u, text: async () => '{"error":{"message":"bad key"}}', json: async () => ({ error: { message: 'bad key' } }) };
  const p = pages[u];
  if (p) return { ok: p.ok, status: p.status, url: u, text: async () => p.text };
  return { ok: false, status: 404, url: u, text: async () => '' };
};
const worker = W.default;
async function post(body) {
  const pending = [];
  const ctx = { waitUntil(p) { pending.push(p); } };
  const req = new Request('https://ain-shop.test/api/shop/search', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
  const res = await worker.fetch(req, env, ctx);
  // drain waitUntil promises (including nested ones from the sweep)
  let guard = 0;
  while (pending.length && guard++ < 20) { const batch = pending.splice(0); await Promise.all(batch.map(p => p.catch(() => {}))); }
  let j = null; try { j = await res.json(); } catch (e) {}
  return { status: res.status, j };
}
// seed via the real remember path, using the same body the request will send
const body = { query: 'running shoes' };
const key = await MM.monthMemoryKey(W.cleanQuery(body));
await MM.monthMemoryRemember(env, key, seed, 3);

const r1 = await post(body);
ok(r1.status === 200, 'memory hit returns 200', 'status ' + r1.status);
ok(r1.j && r1.j.source === 'month_memory', 'memory hit source is month_memory', JSON.stringify(r1.j && r1.j.source));
ok(r1.j && r1.j.from_memory === true && r1.j.cents === 0, 'memory hit costs $0 and is flagged from_memory');
ok(r1.j && r1.j.products.length === 2, 'memory hit returns 2 products (gone one dropped)', 'got ' + (r1.j && r1.j.products.length));
const eNike = r1.j && r1.j.products.find(p => p.store === 'walmart.com');
ok(eNike && eNike.price === 12.50 && eNike.price_source === 'store_page', 'Walmart price re-checked fresh on the page ($12.50, not the remembered $29.99)', JSON.stringify(eNike && { price: eNike.price, price_source: eNike.price_source }));
const eAdidas = r1.j && r1.j.products.find(p => p.store === 'amazon.com');
ok(eAdidas && eAdidas.price === 49.99 && eAdidas.price_source === 'memory', 'Amazon price kept as remembered $49.99, marked memory');
ok(r1.j && r1.j.price_rechecked === 1 && r1.j.price_rechecked_of === 3, 'recheck counts reported', JSON.stringify(r1.j && { price_rechecked: r1.j.price_rechecked, price_rechecked_of: r1.j.price_rechecked_of }));
ok(r1.j && typeof r1.j.memory_seen_at === 'number', 'memory hit carries memory_seen_at');

const r2 = await post(body);
ok(r2.j && r2.j.cached === true && r2.j.source === 'month_memory', 'second identical search hits the 5-minute cache (cached: true)');

const r3 = await post({ query: 'running shoes', fresh: true });
ok(r3.j && r3.j.source !== 'month_memory', 'fresh:true skips month memory (goes live)');
ok(r3.j && typeof r3.j.error === 'string', 'fresh:true went live and failed only because the fake OpenAI key is bad', JSON.stringify(r3.j && r3.j.error));

const r4 = await post({ query: 'purple platypus slippers' });
ok(r4.j && r4.j.source !== 'month_memory' && typeof r4.j.error === 'string', 'unknown search goes live, no false memory hit');

globalThis.fetch = realFetch;

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
