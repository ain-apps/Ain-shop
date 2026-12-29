#!/usr/bin/env node
// tools/grocery-debug-142.mjs — test 142: the coordinator's ONE live check of the grocery leg (milk + eggs).
//
// WHO RUNS IT: the coordinator only (Nati approved ~25 cents). The builder never runs the live part.
// COST: the Kroger Product API is free ($0). The only metered part is OPTIONAL: --with-worker posts the two searches to the
// TEST worker's /api/shop/search, where a web-search leg may run (~2.5-6 cents each). The script reserves a worst case per call
// and refuses to start a call that could push the total past --cap-cents (default 25, hard maximum 25).
//
// Needs (env, never in code): KROGER_CLIENT_ID, KROGER_CLIENT_SECRET, KROGER_LOCATION_ID. Optional: TEST_WORKER_URL (must be a
// *.pages.dev test alias, never the live domain).
//
//   node tools/grocery-debug-142.mjs --i-am-the-coordinator                 # Kroger API only, $0
//   node tools/grocery-debug-142.mjs --i-am-the-coordinator --with-worker   # + the test worker, capped at 25 cents
//   node tools/grocery-debug-142.mjs --self-test                            # offline: fixture JSON only, no network (builder-safe)
//
// Output: what came back for "milk" and "eggs" — title, stated price, stated stock, link — and the cents used. Nothing is invented.

import { krogerProducts, krogerOn, mapKrogerProduct, KROGER_ENV, _resetKrogerToken } from '../grocery.js';

const args = new Set(process.argv.slice(2));
const argv = Object.fromEntries(process.argv.slice(2).filter(a => a.includes('=')).map(a => a.replace(/^--/, '').split('=')));
const HARD_MAX = 25;
const cap = Math.min(HARD_MAX, Number(argv['cap-cents'] || HARD_MAX));
const WORST_PER_WORKER_CALL = 8;   // reserve: one web search + enrich, worst case, in cents
const QUERIES = ['milk', 'eggs'];

const FIXTURE = { data: [
  { productId: '0001111041600', upc: '0001111041600', brand: 'Kroger', description: 'Kroger® 2% Reduced Fat Milk',
    productPageURI: '/p/kroger-2-reduced-fat-milk/0001111041600?cid=x',
    images: [{ perspective: 'front', sizes: [{ size: 'large', url: 'https://www.kroger.com/product/images/large/front/0001111041600' }] }],
    items: [{ itemId: '0001111041600', size: '1 gal', price: { regular: 3.49, promo: 0 }, inventory: { stockLevel: 'HIGH' } }] },
  { productId: '0001111060933', brand: 'Kroger', description: 'Kroger® Grade A Large White Eggs',
    items: [{ size: '12 ct', price: { regular: 2.99, promo: 2.49 }, inventory: { stockLevel: 'TEMPORARILY_OUT_OF_STOCK' } }] },
  { productId: '0007', description: 'No price row', items: [{ size: '1 ct' }] }
] };

function show(label, res) {
  console.log('\n== ' + label + ' ==');
  if (!res) { console.log('  (leg off)'); return; }
  if (res.error) console.log('  error: ' + res.error);
  for (const p of (res.items || []).slice(0, 5)) {
    console.log('  - ' + p.title + ' | price: ' + (p.price != null ? '$' + p.price.toFixed(2) + (p.regular_price ? ' (was $' + p.regular_price.toFixed(2) + ')' : '') : 'not given')
      + ' | stock: ' + (p.in_stock === true ? 'in stock' : p.in_stock === false ? 'out of stock' : 'not given') + ' | ' + p.url);
  }
  if (!(res.items || []).length) console.log('  (no items)');
}

async function selfTest() {
  const env = { KROGER_CLIENT_ID: 'id', KROGER_CLIENT_SECRET: 'secret', KROGER_LOCATION_ID: '01400943' };
  let calls = 0;
  const fake = async (url, init) => {
    calls++;
    if (String(url).includes('/oauth2/token')) {
      if (!/^Basic /.test(init.headers.authorization) || !/scope=product\.compact/.test(init.body)) throw new Error('bad token request');
      return { ok: true, status: 200, json: async () => ({ access_token: 'T', expires_in: 1800 }) };
    }
    const u = new URL(url);
    if (u.searchParams.get('filter.locationId') !== '01400943' || !u.searchParams.get('filter.term')) throw new Error('bad product request');
    return { ok: true, status: 200, json: async () => FIXTURE };
  };
  _resetKrogerToken();
  const r = await krogerProducts(env, { query: 'milk' }, { fetch: fake });
  const fails = [];
  const ok = (c, m) => { if (!c) fails.push(m); };
  ok(krogerOn(env) && !krogerOn({}) && !krogerOn(Object.assign({}, env, { KROGER_ON: '0' })), 'krogerOn gate');
  ok(r.items.length === 3, 'three rows mapped');
  ok(r.items[0].price === 3.49 && r.items[0].in_stock === true && r.items[0].url === 'https://www.kroger.com/p/kroger-2-reduced-fat-milk/0001111041600', 'milk row');
  ok(r.items[1].price === 2.49 && r.items[1].regular_price === 2.99 && r.items[1].in_stock === false, 'eggs promo + out of stock');
  ok(r.items[2].price === null && r.items[2].in_stock === null, 'no price / no stock stays null (never invented)');
  ok(r.cents === 0, 'zero cents');
  await krogerProducts(env, { query: 'eggs' }, { fetch: fake });
  ok(calls === 3, 'token reused (1 token + 2 product calls), got ' + calls);
  ok(mapKrogerProduct({}) === null, 'bad row dropped');
  ok((await krogerProducts({}, { query: 'milk' })) === null, 'off without env');
  show('self-test milk (fixture)', r);
  console.log(fails.length ? '\nSELF_TEST_FAIL: ' + fails.join('; ') : '\nSELF_TEST_OK (offline, no network, 0 cents)');
  process.exit(fails.length ? 1 : 0);
}

async function live() {
  if (!args.has('--i-am-the-coordinator')) { console.error('Refusing: the live check is the coordinator\'s (add --i-am-the-coordinator). Builders use --self-test.'); process.exit(2); }
  if (!krogerOn(process.env)) { console.error('Kroger leg is off: set ' + KROGER_ENV.join(', ') + ' in the environment (never in code).'); process.exit(2); }
  let spent = 0;
  for (const q of QUERIES) show('Kroger API: ' + q + ' ($0)', await krogerProducts(process.env, { query: q }));
  if (args.has('--with-worker')) {
    const base = String(process.env.TEST_WORKER_URL || '');
    if (!/^https:\/\/[a-z0-9-]+\.[a-z0-9-]+\.pages\.dev\/?$/i.test(base)) { console.error('Refusing --with-worker: TEST_WORKER_URL must be a *.pages.dev TEST alias.'); process.exit(2); }
    for (const q of QUERIES) {
      if (spent + WORST_PER_WORKER_CALL > cap) { console.log('\nSTOP: next call could pass the ' + cap + '-cent cap (used ' + spent + ').'); break; }
      const r = await fetch(base.replace(/\/$/, '') + '/api/shop/search', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ query: q, fresh: true }) });
      const j = await r.json().catch(() => ({}));
      const c = Number(j.cents) || 0; spent += c;
      console.log('\n== test worker: ' + q + ' == status ' + r.status + ', cents ' + c + ', source ' + (j.source || '?') + ', kroger rows ' + (j.products || []).filter(p => p.source === 'kroger_api').length);
      for (const p of (j.products || []).slice(0, 3)) console.log('  - ' + p.title + ' | ' + (p.store || '') + ' | ' + (p.price != null ? '$' + p.price : 'no price'));
      if (j.top_check && j.top_check.say) console.log('  says: ' + j.top_check.say);
    }
  }
  console.log('\nTOTAL CENTS: ' + spent + ' (cap ' + cap + ')');
}

(args.has('--self-test') ? selfTest() : live()).catch(e => { console.error(e); process.exit(1); });
