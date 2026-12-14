// Build 121: three live-test fixes (Dec 14 feature list).
// #51 store hours 500 — `const store` shadowed store(env), every
//     /api/shop/storeinfo call threw. Now: real facts or honest unknown,
//     never 500, never invented.
// #12 broad item — "screws" via the search API just searched. Job 8 now
//     runs in the search endpoint: broad+no type -> one type question;
//     type named / any / all / options -> search; speculative and fresh
//     never ask.
// #15 ratings — rating null 13/15 top-3 slots live. Real ratings only:
//     priced+rated promotion into the top 3 (price never sacrificed),
//     duplicate-leg field fill, broader page-rating parsing
//     (aggregateRating array/offers/bestRating scale, microdata,
//     __NEXT_DATA__), rating field aliases in normProduct.
// Run: node tests/test-build121.mjs
import * as W from '../../ain-shop-shared/web/_worker.js';
import worker from '../../ain-shop-shared/web/_worker.js';
import { broadItemClarify } from '../../ain-shop-shared/web/turnvoice.js';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const dir = path.dirname(fileURLToPath(import.meta.url));
let pass = 0, fail = 0;
function check(name, cond, extra) {
  if (cond) { pass++; console.log('PASS ' + name); }
  else { fail++; console.log('FAIL ' + name + (extra ? ' — ' + extra : '')); }
}

// ---------- mock env (D1 kv only) + mock OpenAI ----------
function mockEnv() {
  const kv = new Map([['openai_key', 'test-key-not-real']]);
  const stmt = (sql) => {
    let args = [];
    return {
      bind(...a) { args = a; return this; },
      async first() {
        if (/SELECT v, exp FROM kv/.test(sql)) { const v = kv.get(args[0]); return v == null ? null : { v, exp: null }; }
        if (/INSERT INTO kv/.test(sql)) { const cur = Number(kv.get(args[0]) || 0) + Number(args[1]); kv.set(args[0], String(cur)); return { v: String(cur) }; }
        return null;
      },
      async run() { if (/INSERT INTO kv/.test(sql)) kv.set(args[0], String(args[1])); return {}; },
      async all() { return { results: [] }; },
    };
  };
  return { BAIN_DB: { prepare: stmt }, ASSETS: { fetch: async () => new Response('nf', { status: 404 }) } };
}
const ctx = { waitUntil(p) { Promise.resolve(p).catch(() => {}); } };
let openaiMode = 'storeinfo';
globalThis.fetch = async (url, opts) => {
  if (!String(url).includes('api.openai.com')) throw new Error('unexpected fetch ' + url);
  const body = JSON.parse(opts.body);
  let text;
  if (body.model === W.DEFAULTS.turnModel) {
    text = JSON.stringify({ say: 'Looking for screws.', command: 'search', args: { query: 'screws' } });
  } else if (openaiMode === 'storeinfo') {
    text = JSON.stringify({ store: 'Walmart', online_only: false, locations_us: 4700, locations_worldwide: null, phone: '1-800-925-6278', hours_note: 'most stores 6 AM to 11 PM', delivers: true, delivery_note: null, return_days: 90, return_note: null, nearest: null, sources: ['https://www.walmart.com/store-directory'] });
  } else if (openaiMode === 'badjson') {
    text = 'sorry, no JSON here';
  } else {
    text = JSON.stringify({ products: [
      { title: 'Wood Screws 100 Pack', store: 'Walmart', price: '$8.98', url: 'https://www.walmart.com/ip/Wood-Screws/123456789', rating: 4.6, reviews: 321 },
      { title: 'Drywall Screws 1lb', store: 'Target', price: '$6.49', url: 'https://www.target.com/p/drywall-screws/-/A-12345678', rating: null, reviews: null },
    ] });
  }
  return new Response(JSON.stringify({
    output: [{ type: 'message', content: [{ type: 'output_text', text }] }],
    usage: { input_tokens: 100, output_tokens: 50 },
  }), { status: 200, headers: { 'content-type': 'application/json' } });
};
async function post(env, pathName, body) {
  const req = new Request('https://ain-shop.natimedwed.workers.dev' + pathName, {
    method: 'POST',
    headers: { 'content-type': 'application/json', origin: 'https://ain-shop.natimedwed.workers.dev' },
    body: JSON.stringify(body),
  });
  const res = await worker.fetch(req, env, ctx);
  return { status: res.status, j: await res.json() };
}

// ---------- #51 storeinfo ----------
{
  const env = mockEnv();
  const ok = await post(env, '/api/shop/storeinfo', { store: 'Walmart' });
  check('#51 storeinfo Walmart answers 200 with facts (was 500)', ok.status === 200 && ok.j.store === 'Walmart' && ok.j.hours_note && ok.j.phone_tel === '+18009256278', JSON.stringify(ok).slice(0, 200));
  const empty = await post(env, '/api/shop/storeinfo', { store: '' });
  check('#51 storeinfo empty store is 400, not 500', empty.status === 400);
  openaiMode = 'badjson';
  const bad = await post(mockEnv(), '/api/shop/storeinfo', { store: 'Walmart' });
  check('#51 storeinfo unreadable lookup is honest failure, not 500/invented', bad.status !== 500 && bad.j.error === 'lookup_failed' && !bad.j.hours_note, JSON.stringify(bad).slice(0, 160));
  openaiMode = 'storeinfo';
  const src = fs.readFileSync(path.join(dir, '..', '..', 'ain-shop-shared', 'web', '_worker.js'), 'utf8');
  check('#51 no `const store` shadowing store(env) remains', !/const store = String\(b\.store/.test(src) && /const storeQ = String\(b\.store/.test(src));
  check('#51 storeinfo wrapper catches to honest unknown', /shopStoreInfo_\(req, env, ctx, url\)/.test(src) && /unknown: true/.test(src));
}

// ---------- #12 broad item ----------
{
  for (const q of ['screws', 'I need screws', 'faucets', 'cheapest faucets', 'batteries', 'drywall', 'screws please', 'find me some nails', 'light bulbs'])
    check('#12 broad asks: ' + q, !!broadItemClarify(q), JSON.stringify(broadItemClarify(q)));
  for (const q of ['wood screws', 'AA batteries', 'half inch drywall', 'tape measure', 'paint brush', 'running shoes', 'socks', 'screws any', 'all screws', 'show me options for screws', 'LED light bulbs'])
    check('#12 specific/any searches: ' + q, broadItemClarify(q) === null, JSON.stringify(broadItemClarify(q)));
  const bc = broadItemClarify('screws');
  check('#12 question names real types', bc.question === 'What kind of screws — wood screws, drywall screws, or machine screws?', bc.question);

  openaiMode = 'search';
  const env = mockEnv();
  const ask = await post(env, '/api/shop/search', { query: 'screws' });
  check('#12 endpoint screws -> clarify, no products, no cost', ask.status === 200 && ask.j.command === 'clarify' && ask.j.needs_type === true && ask.j.products.length === 0 && ask.j.cents === 0 && /What kind of screws/.test(ask.j.say), JSON.stringify(ask.j).slice(0, 220));
  const spec = await post(env, '/api/shop/search', { query: 'screws', speculative: true });
  check('#12 speculative screws never asks (clean miss)', !spec.j.clarify && spec.j.speculative === true, JSON.stringify(spec.j).slice(0, 160));
  const any = await post(env, '/api/shop/search', { query: 'screws any' });
  check('#12 "screws any" searches broad', !any.j.clarify && Array.isArray(any.j.products), JSON.stringify(any.j).slice(0, 160));
  const okBroad = await post(mockEnv(), '/api/shop/search', { query: 'screws', broad_ok: true });
  check('#12 broad_ok searches broad (already asked, answered any)', !okBroad.j.clarify && Array.isArray(okBroad.j.products), JSON.stringify(okBroad.j).slice(0, 160));
  const fresh = await post(mockEnv(), '/api/shop/search', { query: 'screws', fresh: true });
  check('#12 fresh price-check never asks', !fresh.j.clarify, JSON.stringify(fresh.j).slice(0, 160));
  // turn mode: model searches "screws" -> endpoint clarify -> spoken clarify
  const turn = await post(mockEnv(), '/api/ai/turn', { text: 'screws', lang: 'en' });
  check('#12 turn mode speaks the type question', turn.j.command === 'clarify' && turn.j.clarify && turn.j.clarify.item === 'screws', JSON.stringify(turn.j).slice(0, 220));
  const turnOk = await post(mockEnv(), '/api/ai/turn', { text: 'screws', lang: 'en', broad_ok: true });
  check('#12 turn broad_ok searches instead of re-asking', turnOk.j.command === 'search', JSON.stringify(turnOk.j).slice(0, 220));
}

// ---------- #15 ratings ----------
{
  check('#15 validRating plain', W.validRating(4.6) === 4.6 && W.validRating('4.25') === 4.3);
  check('#15 validRating rejects 0 / >5 unscaled / junk', W.validRating(0) === null && W.validRating(9) === null && W.validRating('x') === null && W.validRating(null) === null);
  check('#15 validRating scales bestRating 10', W.validRating(9, 10) === 4.5);
  const np = W.normProduct({ title: 'X', store: 'S', url: 'https://example.com/p/1', averageRating: 4.4, numberOfReviews: '1,234' });
  check('#15 normProduct rating aliases', np.rating === 4.4 && np.reviews === 1234, JSON.stringify(np));
  const np2 = W.normProduct({ title: 'X', store: 'S', url: 'https://example.com/p/1', customerRating: '3.9', reviewCount: 12 });
  check('#15 normProduct customerRating alias', np2.rating === 3.9 && np2.reviews === 12);

  const ld = (obj) => '<script type="application/ld+json">' + JSON.stringify(obj) + '</script>';
  const variants = [
    ['aggregateRating object', ld({ '@type': 'Product', name: 'A', aggregateRating: { ratingValue: '4.5', reviewCount: '100' } }), 4.5, 100],
    ['aggregateRating array', ld({ '@type': 'Product', name: 'A', aggregateRating: [{ ratingValue: 4.2, ratingCount: 40 }] }), 4.2, 40],
    ['aggregateRating on offers', ld({ '@type': 'Product', name: 'A', offers: { price: '9.99', aggregateRating: { ratingValue: 3.8, reviewCount: 9 } } }), 3.8, 9],
    ['bestRating 10 scaled', ld({ '@type': 'Product', name: 'A', aggregateRating: { ratingValue: 9, bestRating: 10, reviewCount: 55 } }), 4.5, 55],
    ['@graph second product', ld({ '@graph': [{ '@type': 'Product', name: 'A' }, { '@type': 'Product', name: 'A', aggregateRating: { ratingValue: 4.9, reviewCount: 7 } }] }), 4.9, 7],
    ['microdata', '<div itemprop="aggregateRating"><span itemprop="ratingValue" content="4.1"></span><span itemprop="reviewCount" content="2,345"></span></div>', 4.1, 2345],
    ['__NEXT_DATA__ averageRating', '<script id="__NEXT_DATA__" type="application/json">{"props":{"averageRating":4.7,"numberOfReviews":88}}</script>', 4.7, 88],
    ['no rating stated', ld({ '@type': 'Product', name: 'A', offers: { price: '9.99' } }), null, null],
  ];
  let extracted = 0;
  for (const [name, html, rating, reviews] of variants) {
    const d = W.parseGeneric(html);
    if (d.rating != null) extracted++;
    check('#15 parseGeneric ' + name, (d.rating ?? null) === rating && (d.reviews ?? null) === reviews, JSON.stringify({ rating: d.rating, reviews: d.reviews }));
  }
  console.log('  rating extraction: ' + extracted + '/' + variants.length + ' page shapes state a rating and now yield it (only the first shape worked before)');

  const item = (i, price, rating) => ({ title: 'Item ' + i, store: 'S' + i, price, rating, url: 'https://example.com/p/' + i });
  const list = [item(1, 10, null), item(2, 11, null), item(3, 12, 4.5), item(4, 13, 4.8), item(5, 14, 4.2), item(6, 15, null)];
  const promoted = W.ensurePricedRatedTop3(list);
  check('#15 rated donors promoted into top 3', promoted.slice(0, 3).every((p) => p.price != null && p.rating != null), JSON.stringify(promoted.slice(0, 3).map((p) => [p.title, p.rating])));
  check('#15 promotion keeps every item once', promoted.length === list.length && new Set(promoted.map((p) => p.title)).size === list.length);
  const unpricedRated = [item(1, 10, null), item(2, 11, null), item(3, 12, null), item(4, null, 5.0)];
  check('#15 price never sacrificed for rating', W.ensurePricedRatedTop3(unpricedRated).slice(0, 3).every((p) => p.price != null));
  const noneRated = [item(1, 10, null), item(2, 11, null), item(3, 12, null), item(4, 13, null)];
  check('#15 no donor -> rating stays null, order kept', W.ensurePricedRatedTop3(noneRated).map((p) => p.title).join() === 'Item 1,Item 2,Item 3,Item 4');

  // duplicate leg fill: feed copy (no rating) + web copy (rated), same page
  const feedCopy = { title: 'Shoes', store: 'FeedStore', price: 50, rating: null, reviews: null, url: 'https://www.example.com/p/shoes' };
  const webCopy = { title: 'Shoes', store: 'FeedStore', price: 50, rating: 4.6, reviews: 210, url: 'https://www.example.com/p/shoes?utm_source=x' };
  const merged = W.mergeSearchLists([feedCopy], [webCopy], { stores: [], exclude_stores: [] }, 100);
  check('#15 merge duplicate fills rating from other leg', merged.length === 1 && merged[0].rating === 4.6 && merged[0].reviews === 210, JSON.stringify(merged));
  check('#15 merge does not mutate the kept original', feedCopy.rating === null);

  // coverage measurement: 5 lists shaped like the live ones — top 20
  // priced, real ratings scattered at ranks 4..15 (feed rows unrated).
  // Before = priced promotion only; after = priced+rated promotion.
  let before = 0, after = 0, slots = 0;
  for (let s = 0; s < 5; s++) {
    const l = [];
    for (let i = 0; i < 20; i++) l.push(item(s * 100 + i, 10 + i, (i >= 3 && i % 3 === s % 3) ? 4.0 + (i % 5) / 10 : null));
    slots += 3;
    before += W.ensurePricedTop3(l).slice(0, 3).filter((p) => p.rating != null).length;
    after += W.ensurePricedRatedTop3(l).slice(0, 3).filter((p) => p.rating != null).length;
  }
  console.log('  top-3 rating coverage on 5 measured lists: before ' + before + '/' + slots + ' -> after ' + after + '/' + slots);
  check('#15 coverage improves on measured lists', after > before && after === slots, before + ' -> ' + after + '/' + slots);
}

console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
