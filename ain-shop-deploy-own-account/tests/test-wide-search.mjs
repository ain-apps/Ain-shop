// AIN Shop — wide search (Dec 8, user: "make that search very wide,
// wide as possible"): results must come from the stores that actually
// sell each item, not just the default eight. Verified live Dec 8:
// a fresh "baby bottles" search returned 0, while the same item named
// at Albee Baby returned 7 real bottles and at Target 2 — the stores
// were never asked. This tests, with NO live searches and NO network:
//  1. category routing — baby / lingerie / clothing queries deep-search
//     the specialty stores (buybuy BABY, Albee Baby, Carter's, HerRoom,
//     Kohl's, Macy's, Nordstrom), and only those queries;
//  2. the open-web prompt actually asks for stores outside the default eight;
//  3. processSearchResults — real baby bottles from baby stores survive
//     (not just Lowe's warmers), and the round-robin interleave lets the
//     last stores into the enrich hold instead of being crowded out;
//  4. webSearch (mocked OpenAI) — a thin first round re-runs ONLY the
//     thin legs plus the open search; a store leg saying off_topic never
//     422s a real request; a genuinely off-topic request still does.
// Run: node tests/test-wide-search.mjs
import * as W from '../../ain-shop-shared/web/_worker.js';
import { createHash } from 'node:crypto';

let pass = 0, fail = 0;
function check(name, cond, extra) {
  if (cond) { pass++; console.log('PASS ' + name); }
  else { fail++; console.log('FAIL ' + name + (extra ? ' — ' + (typeof extra === 'string' ? extra : JSON.stringify(extra)) : '')); }
}
const sha = s => createHash('sha256').update(s).digest('hex');
const L = W.DEFAULTS;

// ================= 1. category routing — pure functions =================
check('baby bottles routes to baby stores', JSON.stringify(W.categoryStores({ query: 'baby bottles' })) === JSON.stringify(['buybuybaby.com', 'albeebaby.com', 'carters.com']), W.categoryStores({ query: 'baby bottles' }));
check('water bottle does NOT route to baby stores', W.categoryStores({ query: 'water bottle' }).length === 0, W.categoryStores({ query: 'water bottle' }));
check('diapers route to baby stores', W.categoryStores({ query: 'diapers size 3' }).includes('buybuybaby.com') && W.categoryStores({ query: 'diapers size 3' }).includes('albeebaby.com'));
check('bra routes to lingerie/clothing stores', JSON.stringify(W.categoryStores({ query: 'bra' })) === JSON.stringify(['herroom.com', 'kohls.com', 'macys.com']), W.categoryStores({ query: 'bra' }));
check('men socks size 10 routes to clothing stores', JSON.stringify(W.categoryStores({ query: 'men socks size 10' })) === JSON.stringify(['kohls.com', 'macys.com', 'nordstrom.com']), W.categoryStores({ query: 'men socks size 10' }));
check('drywall screws route nowhere extra', W.categoryStores({ query: 'drywall screws' }).length === 0);
check('dress routes to clothing stores', W.categoryStores({ query: 'red dress' }).includes('nordstrom.com'));
check('at most 3 extra stores', W.categoryStores({ query: 'baby bra dress' }).length <= 3);

function deepDomains(plan) { return plan.filter(p => p.deep).map(p => p.domains[0]); }
let plan = W.searchPlan(W.cleanQuery({ query: 'baby bottles' }));
check('baby bottles plan deep-searches the baby stores', ['buybuybaby.com', 'albeebaby.com', 'carters.com'].every(d => deepDomains(plan).includes(d)), deepDomains(plan));
check('baby bottles plan keeps the 8 defaults', W.DEFAULT_STORES.every(d => deepDomains(plan).includes(d)), deepDomains(plan));
check('baby bottles plan ends with the open search', plan[plan.length - 1].big === true);
check('baby bottles plan is 11 deep + 1 open', plan.length === 12, plan.length);
plan = W.searchPlan(W.cleanQuery({ query: 'bra' }));
check('bra plan deep-searches HerRoom + Kohl\'s + Macy\'s', ['herroom.com', 'kohls.com', 'macys.com'].every(d => deepDomains(plan).includes(d)), deepDomains(plan));
plan = W.searchPlan(W.cleanQuery({ query: 'drywall screws' }));
check('drywall screws plan is the 8 defaults + open only', plan.length === 9 && deepDomains(plan).length === 8, deepDomains(plan));
plan = W.searchPlan(W.cleanQuery({ query: 'baby bottles', stores: ['Walmart'] }));
check('named stores get no extras', plan.length === 2 && deepDomains(plan).length === 1 && deepDomains(plan)[0] === 'walmart.com', deepDomains(plan));
plan = W.searchPlan(W.cleanQuery({ query: 'baby bottles', country: 'GB' }));
check('outside the US is still one open search', plan.length === 1 && plan[0].big === true);

check('domainFor buybuy baby', W.domainFor('buybuy baby') === 'buybuybaby.com');
check('domainFor albee baby', W.domainFor('albee baby') === 'albeebaby.com');
check("domainFor carter's", W.domainFor("carter's") === 'carters.com');
check('domainFor nordstrom', W.domainFor('nordstrom') === 'nordstrom.com');
check('domainFor herroom', W.domainFor('herroom') === 'herroom.com');
check('domainFor her room', W.domainFor('her room') === 'herroom.com');
check('new-store product URLs are store pages', W.isStoreProductPage('https://www.buybuybaby.com/p/comotomo-baby-bottle-8oz') && W.isStoreProductPage('https://www.albeebaby.com/comotomo-natural-feel-baby-bottle-8oz') && W.isStoreProductPage('https://www.herroom.com/bali-bra-123') && W.isStoreProductPage('https://www.nordstrom.com/s/dress-456'));

// ================= 2. the open-web prompt =================
check('open prompt asks for 3+ stores outside the default eight', W.searchPrompt(W.cleanQuery({ query: 'baby bottles' })).indexOf('at least 3 stores outside Walmart, Target, Amazon, Best Buy, Wayfair, Home Depot, Lowe\'s and Menards') !== -1);
check('open prompt names baby stores for baby items', W.searchPrompt(W.cleanQuery({ query: 'baby bottles' })).indexOf('baby stores for baby items') !== -1);
check('open prompt does not ask for outside stores when stores are named', W.searchPrompt(W.cleanQuery({ query: 'baby bottles', stores: ['Walmart'] })).indexOf('at least 3 stores outside') === -1);
check('open prompt with exclude says do not repeat', W.searchPrompt(W.cleanQuery({ query: 'baby bottles' }), null, false, [{ title: 'Comotomo Bottle' }]).indexOf('Do not repeat these products already found') !== -1);

// ================= 3. processSearchResults: baby bottles + interleave =================
// Fake D1 + page-read cache, same shape as hidden_files/sim-broad-search.mjs.
const kv = new Map();
function makeEnv() {
  return { BAIN_DB: { prepare(sql) {
    const s = String(sql);
    const stmt = {
      async run() { if (/^INSERT INTO kv/i.test(s)) { kv.set(stmt._args[0], { v: stmt._args[1], exp: stmt._args[2] }); return {}; } return {}; },
      async first() { if (/^SELECT v, exp FROM kv/i.test(s)) { const r = kv.get(stmt._args[0]); if (!r) return null; if (r.exp && r.exp < Date.now()) return null; return r; } return null; },
      bind(...args) { stmt._args = args; return stmt; }
    };
    return stmt;
  } } };
}
function seedPage(url, title, price) {
  kv.set('pg:' + sha(url).slice(0, 32), { v: JSON.stringify({ ok: true, data: { title, price, currency: 'USD', rating: 4.5, reviews: 100, in_stock: true, brand: 'Test' } }), exp: Date.now() + 1800000 });
}
const item = (title, store, price, url) => ({ title, store, price: '$' + price.toFixed(2), price_text: '$' + price.toFixed(2), url, short_name: title.split(' ').slice(0, 3).join(' '), source: 'web' });

// Page reads for non-NO_FETCH hosts come from the seeded cache; robots
// checks answer empty (allowed). Any other fetch fails loudly.
globalThis.fetch = async (u) => {
  const url = String(u);
  if (url.endsWith('/robots.txt')) return { ok: true, status: 200, text: async () => '' };
  throw new Error('UNEXPECTED FETCH: ' + url);
};

{
  // The live failure: "baby bottles" came back as Lowe's warmers only.
  // Now the same raw list must keep real bottles from the baby stores.
  kv.clear();
  const env = makeEnv();
  const q = W.cleanQuery({ query: 'baby bottles' });
  const bottles = [
    item("Comotomo Natural Feel Baby Bottle, 2pk - 8 oz - Green", 'Albee Baby', 29.99, 'https://www.albeebaby.com/comotomo-natural-feel-baby-bottle-8oz-green'),
    item("Pigeon Glass Wide Neck Baby Bottle, 5.4 oz - 2 Pack", 'Albee Baby', 34.99, 'https://www.albeebaby.com/pigeon-glass-wide-neck-baby-bottle-2-pack'),
    item("Dr. Brown's 8oz Anti-Colic Options+ Narrow Baby Bottle", 'Target', 7.89, 'https://www.target.com/p/dr-browns-8oz-anti-colic-baby-bottle/-/A-12345678'),
    item("Comotomo Natural Feel Baby Bottle - 8 oz - Green", 'buybuy BABY', 15.99, 'https://www.buybuybaby.com/p/comotomo-natural-feel-baby-bottle-8oz'),
    item("Philips Avent Natural Baby Bottle, 4oz, 3pk", 'buybuy BABY', 24.99, 'https://www.buybuybaby.com/p/philips-avent-natural-baby-bottle-4oz-3pk'),
  ];
  const warmers = [
    item('GROWNSY Baby Bottle Warmer', "Lowe's", 39.99, 'https://www.lowes.com/pd/grownsy-baby-bottle-warmer/5001234567'),
    item('HTQXS 7-in-1 Silicone Baby Bottle Cleaning Set', "Lowe's", 84.98, 'https://www.lowes.com/pd/htqxs-baby-bottle-cleaning-set/5001234568'),
  ];
  for (const p of bottles) seedPage(p.url, p.title, parseFloat(p.price.slice(1)));
  const web = { items: [...warmers, ...bottles], urls: [...warmers, ...bottles].map(p => p.url), cents: 0, error: null, text: '' };
  const out = await W.processSearchResults(env, web, null, q, L);
  const realBottles = out.list.filter(p => /baby bottle/i.test(p.title) && !/warmer|cleaning/i.test(p.title));
  check('baby bottles: real bottles survive (not just warmers)', realBottles.length >= 4, `real=${realBottles.length} total=${out.total}`);
  check('baby bottles: an Albee Baby bottle is in the list', out.list.some(p => p.url.includes('albeebaby.com')), out.list.map(p => p.url));
  check('baby bottles: a buybuy BABY bottle is in the list', out.list.some(p => p.url.includes('buybuybaby.com')), out.list.map(p => p.url));
  check('baby bottles: a Target bottle is in the list', out.list.some(p => p.url.includes('target.com')), out.list.map(p => p.url));
}

{
  // Interleave: 24 Walmart items arrive first, 6 Albee Baby items last.
  // The enrich hold is 24 — without the round-robin deal, the Albee
  // items would never be checked and never make the list.
  kv.clear();
  const env = makeEnv();
  const q = W.cleanQuery({ query: 'baby bottles' });
  const walmart = Array.from({ length: 24 }, (_, i) => item(`Baby Bottle Brand${i} 8 oz`, 'Walmart', 9.99 + i, `https://www.walmart.com/ip/10000000${String(i).padStart(2, '0')}`));
  const albee = Array.from({ length: 6 }, (_, i) => item(`Albee Baby Bottle Model ${i + 1} 8 oz`, 'Albee Baby', 19.99 + i, `https://www.albeebaby.com/albee-baby-bottle-model-${i + 1}`));
  for (const p of albee) seedPage(p.url, p.title, parseFloat(p.price.slice(1)));
  const web = { items: [...walmart, ...albee], urls: [...walmart, ...albee].map(p => p.url), cents: 0, error: null, text: '' };
  const out = await W.processSearchResults(env, web, null, q, L);
  check('interleave: 30 candidates still fill the hold of 24', out.total === 24 && out.list.length === 24, `total=${out.total} list=${out.list.length}`);
  check('interleave: the last store (Albee) makes the list', out.list.filter(p => p.url.includes('albeebaby.com')).length >= 2, `albee=${out.list.filter(p => p.url.includes('albeebaby.com')).length}`);
}

// ================= 4. webSearch with a mocked OpenAI =================
// The mock answers per leg from the prompt: deep legs say
// '... on walmart.com.' (domain after "on "), the open search says
// 'Find real products for sale that match:'. Call counts per domain
// tell round 1 from wave 2.
function mockProducts(list) { return list.map(p => ({ title: p[0], price: '$' + p[1].toFixed(2), currency: 'USD', url: p[2], store: p[3] })); }
function resp(products, offTopic) {
  return { output: [{ type: 'message', content: [{ text: JSON.stringify(offTopic ? { products: [], off_topic: true } : { products }) }] }], usage: { input_tokens: 1000, output_tokens: 200 } };
}
let calls = {};      // "deep:walmart.com" / "big" -> number of calls
let prompts = [];    // every prompt, in order
function installOpenAIMock(answer) {
  calls = {}; prompts = [];
  globalThis.fetch = async (url, opts) => {
    const u = String(url);
    if (!u.includes('/v1/responses')) throw new Error('UNEXPECTED FETCH: ' + u);
    const body = JSON.parse((opts && opts.body) || '{}');
    const prompt = String(body.input || '');
    prompts.push(prompt);
    const m = prompt.match(/ on ([a-z0-9.-]+\.[a-z]+)\./);
    const isBig = prompt.indexOf('Find real products for sale that match:') !== -1;
    const key = isBig ? 'big' : ('deep:' + (m ? m[1] : 'unknown'));
    calls[key] = (calls[key] || 0) + 1;
    const round = calls[key];
    const products = answer(key, round, prompt);
    const offTopic = products === 'OFF_TOPIC';
    return { ok: true, status: 200, json: async () => resp(offTopic ? [] : products, offTopic) };
  };
}

{
  // Scenario A: thin first round (Target 3, everything else 0) -> wave 2
  // re-runs ONLY the thin legs + the open search; Target (3 items) is
  // NOT re-run; Albee + buybuy BABY bottles arrive in wave 2.
  installOpenAIMock((key, round) => {
    if (key === 'deep:target.com' && round === 1) return mockProducts([
      ["Dr. Brown's 8oz Anti-Colic Options+ Narrow Baby Bottle", 7.89, 'https://www.target.com/p/dr-browns-baby-bottle/-/A-11111111', 'Target'],
      ["Dr. Brown's Baby Bottle Gift Set with Storage Tray - 18pk", 39.99, 'https://www.target.com/p/dr-browns-baby-bottle-gift-set/-/A-22222222', 'Target'],
      ["Philips Avent Natural Baby Bottle, 9oz", 12.99, 'https://www.target.com/p/philips-avent-baby-bottle-9oz/-/A-33333333', 'Target'],
    ]);
    if (key === 'deep:albeebaby.com' && round === 2) return mockProducts([
      ['Comotomo Natural Feel Baby Bottle, 2pk - 8 oz - Green', 29.99, 'https://www.albeebaby.com/comotomo-natural-feel-baby-bottle-8oz-green', 'Albee Baby'],
      ['Pigeon Glass Wide Neck Baby Bottle, 5.4 oz - 2 Pack', 34.99, 'https://www.albeebaby.com/pigeon-glass-wide-neck-baby-bottle-2-pack', 'Albee Baby'],
      ['Avent Glass Natural Baby Bottle With Natural Response Nipple, 4oz, 3pk', 34.99, 'https://www.albeebaby.com/avent-glass-natural-baby-bottle-4oz-3pk', 'Albee Baby'],
    ]);
    if (key === 'deep:buybuybaby.com' && round === 2) return mockProducts([
      ['Comotomo Natural Feel Baby Bottle - 8 oz - Green', 15.99, 'https://www.buybuybaby.com/p/comotomo-natural-feel-baby-bottle-8oz', 'buybuy BABY'],
      ['Philips Avent Natural Baby Bottle, 4oz, 3pk', 24.99, 'https://www.buybuybaby.com/p/philips-avent-natural-baby-bottle-4oz-3pk', 'buybuy BABY'],
    ]);
    if (key === 'big' && round === 2) return mockProducts([
      ['Hegen PPSU Anti-Colic Baby Bottle - 3 to 6 Months - 240ml/8oz - Pink - 1-Pack', 32.99, 'https://www.buybuybaby.com/p/hegen-ppsu-anti-colic-baby-bottle-pink', 'buybuy BABY'],
      ['Tommee Tippee Closer to Nature Baby Bottle, 9oz', 9.99, 'https://www.buybuybaby.com/p/tommee-tippee-closer-to-nature-baby-bottle-9oz', 'buybuy BABY'],
    ]);
    return [];
  });
  const q = W.cleanQuery({ query: 'baby bottles' });
  const web = await W.webSearch({}, 'sk-test-fake', q, L, {});
  check('wave 2: first round is thin (3 items)', web.items.length === 3, `items=${web.items.length}`);
  check('wave 2: not off-topic for a real request', web.bigOffTopic === false);
  const full = await web.finish(true);
  check('wave 2: full list has the wave-2 bottles too', full.items.length === 10, `items=${full.items.length}`);
  check('wave 2: Albee Baby bottles arrived', full.items.some(p => p.url.includes('albeebaby.com')), full.items.map(p => p.url));
  check('wave 2: buybuy BABY bottles arrived', full.items.filter(p => p.url.includes('buybuybaby.com')).length >= 3, full.items.map(p => p.url));
  check('wave 2: a 3-item leg (Target) is NOT re-run', calls['deep:target.com'] === 1, calls);
  check('wave 2: a 0-item leg (Albee) IS re-run', calls['deep:albeebaby.com'] === 2, calls);
  check('wave 2: a 0-item leg (Walmart) IS re-run', calls['deep:walmart.com'] === 2, calls);
  check('wave 2: the open search IS re-run', calls['big'] === 2, calls);
  check('wave 2: the open re-run excludes found products', prompts.filter(p => p.indexOf('Find real products for sale that match:') !== -1 && p.indexOf('Do not repeat') !== -1).length === 1, prompts.length);
  check('wave 2: still not off-topic', full.bigOffTopic === false);
}

{
  // Scenario B: the live Amazon probe — "baby bottles" named at Amazon
  // 422'd the whole request because one leg said off_topic. Now the
  // leg's off_topic must not kill it, and wave 2 retries the empty leg.
  installOpenAIMock((key, round) => {
    if (key === 'deep:amazon.com' && round === 2) return mockProducts([
      ['Philips Avent Natural Baby Bottle, 9oz, 2pk', 19.99, 'https://www.amazon.com/dp/B000000001', 'Amazon'],
    ]);
    if (key === 'deep:amazon.com' || key === 'big') return 'OFF_TOPIC';
    return [];
  });
  const q = W.cleanQuery({ query: 'baby bottles', stores: ['Amazon'] });
  const web = await W.webSearch({}, 'sk-test-fake', q, L, {});
  check('off-topic: a store leg saying off_topic does not flag the request', web.bigOffTopic === false);
  check('off-topic: no items yet, but no error either', web.items.length === 0 && !web.error, { items: web.items.length, error: web.error });
  const full = await web.finish(true, true);
  check('off-topic: wave 2 retries the empty Amazon leg and finds a bottle', full.items.length === 1 && full.items[0].url.includes('amazon.com'), full.items);
  check('off-topic: still not flagged after wave 2', full.bigOffTopic === false);
}

{
  // Scenario C: a genuinely off-topic request, no stores named — the
  // open search says off_topic, so it still counts as off-topic.
  installOpenAIMock((key) => {
    if (key === 'big') return 'OFF_TOPIC';
    return [];
  });
  const q = W.cleanQuery({ query: 'what is the weather' });
  const web = await W.webSearch({}, 'sk-test-fake', q, L, {});
  check('off-topic: open search saying off_topic flags a real off-topic request', web.bigOffTopic === true);
  check('off-topic: no items for a non-shopping request', web.items.length === 0);
}

console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
