// AIN Shop test 146 — Dec 30 phone video: "bread cheese milk eggs" -> "Checking stores…" -> "The search didn't work".
// Root cause (reproduced on the test site, typed, 0 cents): /api/ai/turn answered 502 ai_failed for EVERY turn
// (even "milk") because the turn model's OpenAI call failed, so no store was ever asked; and the spoken list
// with no commas was never split, so even the free path searched "bread cheese milk eggs" as ONE product.
// Fix (general, server-only): turn-model failure falls back to a deterministic search for words that name
// products; comma-free spoken lists split when the kind table names every word (3+ kinds).
// Offline: fake D1 (node:sqlite), fake fetch, 0 cents.   node tests/test-rules-146.mjs   (NOT proof from a phone)
import fs from 'node:fs'; import path from 'node:path'; import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const FILES = path.resolve(ROOT, '..');
const rd = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');
let pass = 0, fail = 0;
const check = (name, ok, detail) => { if (ok) { pass++; console.log('  ok   ' + name); } else { fail++; console.log('  FAIL ' + name + (detail !== undefined ? '  ' + JSON.stringify(detail).slice(0, 400) : '')); } };
const T = await import(path.join(ROOT, 'turnvoice.js'));
const eq = (a, b) => JSON.stringify(a) === JSON.stringify(b);

console.log('1. Comma-free spoken list splits (kind table names every word, 3+ kinds)');
const S = (s) => T.splitShoppingList(s, 8);
check('1a "bread cheese milk eggs" -> 4 items (the video)', eq(S('bread cheese milk eggs'), ['bread', 'cheese', 'milk', 'eggs']), S('bread cheese milk eggs'));
check('1b "Bread cheese milk eggs." (STT capital + period)', eq(S('Bread cheese milk eggs.'), ['bread', 'cheese', 'milk', 'eggs']));
check('1c "I need bread cheese milk eggs please" (lead + tail words)', eq(S('I need bread cheese milk eggs please'), ['bread', 'cheese', 'milk', 'eggs']));
check('1d "bread cheese milk and eggs" -> 4 (run inside an explicit list part)', eq(S('bread cheese milk and eggs'), ['bread', 'cheese', 'milk', 'eggs']), S('bread cheese milk and eggs'));
check('1e "paper towels toilet paper dish soap" -> 3 multi-word kinds', eq(S('paper towels toilet paper dish soap'), ['paper towels', 'toilet paper', 'dish soap']));
check('1f "coffee filters bread milk" -> a part noun stays joined', eq(S('coffee filters bread milk'), ['coffee filters', 'bread', 'milk']));
check('1g commas unchanged: "bread, cheese, milk, eggs" -> 4', eq(S('bread, cheese, milk, eggs'), ['bread', 'cheese', 'milk', 'eggs']));
for (const one of ['milk', 'chocolate milk', 'cheese bread', 'milk eggs', 'milk chocolate bar', 'black dress shoes', 'ice cream cone', 'peanut butter cookies', 'running shoes for men', 'mac and cheese', 'salt and pepper grinder', 'milk or cream', 'string cheese crackers', 'hello nati', 'what is my order', '2 gallons milk eggs bread'])
  check('1h one product / not a list: ' + JSON.stringify(one), eq(S(one), []), S(one));
check('1i run split can be turned off ({run:false})', eq(T.splitShoppingList('bread cheese milk eggs', 8, { run: false }), []));
check('1j the model\'s own list is never overridden by the run split ("orange juice" kept)', eq(T.listQueriesFor({ queries: ['cream cheese', 'bagels', 'orange juice'] }, 'cream cheese bagels orange juice', 8), ['cream cheese', 'bagels', 'orange juice']));
check('1k model kept one item of a comma-free list -> his whole list', eq(T.listQueriesFor({ query: 'bread' }, 'bread cheese milk eggs', 8), ['bread', 'cheese', 'milk', 'eggs']));
check('1l non-Latin text untouched (model queries decide)', eq(S('חלב ביצים לחם גבינה'), []));

console.log('2. Turn-model failure: product words still search, chatter keeps the honest error');
const F = T.turnFallbackParse;
check('2a "bread cheese milk eggs" -> search', F('bread cheese milk eggs') && F('bread cheese milk eggs').command === 'search' && F('bread cheese milk eggs').args.query === 'bread cheese milk eggs');
check('2b "milk" -> search', F('milk') && F('milk').args.query === 'milk');
check('2c "I need paper towels" -> search "paper towels"', F('I need paper towels') && F('I need paper towels').args.query === 'paper towels');
for (const no of ['Hello Nati', 'hello', 'what is my order', 'read that again', 'stop', 'yes', 'thank you', 'that was wrong', 'um the', 'is milk cheaper at kroger?', ''])
  check('2d no search for ' + JSON.stringify(no), F(no) === null, F(no));
const W = rd('_worker.js');
check('2e aiTurn: fetch error / non-OK / bad answer / budget all go through aiDown(turnFallbackParse)', /const fb = turnFallbackParse\(text\)/.test(W) && /parsed = aiDown\(why, st, code\)/.test(W) && /parsed = aiDown\('bad_answer'/.test(W) && /parsed = aiDown\('budget'/.test(W));
check('2f the OpenAI status + error code (never the key) ride along: turn_fallback + ai_status/ai_code + one log line', /turn_fallback: turnFallback/.test(W) && /ai_status: st, ai_code:/.test(W) && /turn_ai_failed:/.test(W));
check('2g a failed model call gives its reserve back (settle 0)', /settle\(env, d, L\.turnReserveCents, 0\)/.test(W));

console.log('3. The real aiTurn end to end (fake D1 + fake fetch; OpenAI 429 insufficient_quota; Kroger canned)');
const sql = new DatabaseSync(':memory:');
function stmt(q) { let args = []; const s = { bind(...a) { args = a.map((v) => v === undefined ? null : (typeof v === 'boolean' ? (v ? 1 : 0) : v)); return s; },
  async first(col) { try { const r = sql.prepare(q).get(...args); return r ? (col ? r[col] : r) : null; } catch (e) { if (/no such table/.test(e.message)) return null; throw e; } },
  async all() { try { return { results: sql.prepare(q).all(...args) }; } catch (e) { if (/no such table/.test(e.message)) return { results: [] }; throw e; } },
  async run() { const r = sql.prepare(q).run(...args); return { meta: { changes: r.changes } }; }, async raw() { return sql.prepare(q).all(...args).map(Object.values); } }; return s; }
const D1 = { prepare: stmt, async batch(list) { const o = []; for (const s of list) o.push(await s.run()); return o; }, async exec(q) { sql.exec(q); return {}; } };
const TITLES = { bread: ['Kroger® White Bread, 20 oz', 'Artesano® White Bread, 20 oz'], cheese: ['Kroger® Mild Cheddar Cheese Block, 8 oz', 'Kroger® Mozzarella Shredded Cheese, 8 oz'], milk: ['Kroger® 2% Reduced Fat Milk Gallon, 1 gal', 'Kroger® Whole Milk Half Gallon'], eggs: ['Kroger® Grade A Large White Eggs, 12 ct', 'Simple Truth® Cage Free Large Brown Eggs, 12 ct'] };
let mode = 'quota'; const calls = [];
const realFetch = globalThis.fetch;
globalThis.fetch = async (u) => {
  const url = String((u && u.url) || u); calls.push(url.replace(/\?.*/, ''));
  if (url.includes('api.openai.com')) {
    if (mode === 'quota') return new Response(JSON.stringify({ error: { code: 'insufficient_quota', type: 'insufficient_quota', message: 'x' } }), { status: 429 });
    if (mode === 'throw') throw new TypeError('network');
    return new Response(JSON.stringify({ output: [{ type: 'message', content: [{ text: '{"say":"Looking.","command":"search","queries":["bread","cheese","milk","eggs"]}' }] }], usage: {} }), { status: 200 });
  }
  if (url.includes('api.kroger.com') && url.includes('oauth2')) return new Response(JSON.stringify({ access_token: 't', expires_in: 1800 }), { status: 200 });
  if (url.includes('api.kroger.com') && url.includes('locations')) return new Response(JSON.stringify({ data: [{ locationId: '01800', name: 'Kroger - Test', address: { city: 'Ferndale', state: 'MI', zipCode: '48220' } }] }), { status: 200 });
  if (url.includes('api.kroger.com') && url.includes('products')) {
    const term = String(new URL(url).searchParams.get('filter.term') || '').toLowerCase();
    return new Response(JSON.stringify({ data: (TITLES[term] || []).map((t, i) => ({ productId: term + i, upc: '0001' + term.charCodeAt(0) + i, productPageURI: '/p/' + term + '/' + i, description: t, brand: 'Kroger', items: [{ size: '1 ct', price: { regular: 1.99 + i, promo: 0 }, inventory: { stockLevel: 'HIGH' } }] })) }), { status: 200 });
  }
  return new Response('not found', { status: 404 });
};
const log0 = console.log; const logs = [];
console.log = (...a) => { const s = a.join(' '); if (s.startsWith('{')) { logs.push(s); return; } log0(...a); };   // the worker's JSON log lines
try {
  const Wk = await import(path.join(ROOT, '_worker.js'));
  const env = { BAIN_DB: D1, BAIN_DB_SHOES: D1, BAIN_DB_BEAUTY: D1, BAIN_DB_GAMES: D1, BAIN_DB_HOME: D1, BAIN_DB_LUXURY: D1, BAIN_DB_LABELS: D1, KROGER_CLIENT_ID: 'id', KROGER_CLIENT_SECRET: 's', TEST_LIMITS: '1', ASSETS: { fetch: async () => new Response('nf', { status: 404 }) } };
  await D1.prepare('CREATE TABLE IF NOT EXISTS kv (k TEXT PRIMARY KEY, v TEXT NOT NULL, exp INTEGER)').run();
  await D1.prepare('INSERT INTO kv (k, v, exp) VALUES (?, ?, NULL)').bind('openai_key', 'sk-test-local-only-0000000000000').run();
  const ctx = { waitUntil() {}, passThroughOnException() {} };
  const B = 'https://test.local';
  const turn = async (text) => { calls.length = 0; const r = await Wk.default.fetch(new Request(B + '/api/ai/turn', { method: 'POST', headers: { 'content-type': 'application/json', origin: B, 'cf-connecting-ip': '10.0.0.9' }, body: JSON.stringify({ text, lang: 'en', zip: '48237' }) }), env, ctx); return { status: r.status, j: await r.json(), calls: calls.slice() }; };
  const a = await turn('bread cheese milk eggs');
  const res = (a.j.search && a.j.search.results) || [];
  check('3a OpenAI 429: HTTP 200 search, not 502 ai_failed', a.status === 200 && a.j.command === 'search' && !a.j.error, { status: a.status, error: a.j.error });
  check('3b turn_fallback names why: http 429 insufficient_quota', a.j.turn_fallback && a.j.turn_fallback.status === 429 && a.j.turn_fallback.code === 'insufficient_quota', a.j.turn_fallback);
  check('3c one search per item: bread, cheese, milk, eggs', eq(res.map((g) => g.asked), ['bread', 'cheese', 'milk', 'eggs']), res.map((g) => g.asked));
  check('3d Kroger asked (free leg) and priced Kroger rows come back for bread + eggs', a.calls.some((u) => /kroger\.com\/v1\/products/.test(u)) && res.filter((g) => (g.products || []).some((p) => typeof p.price === 'number' && /Kroger/.test(p.store || ''))).length >= 2, res.map((g) => [g.asked, (g.products || []).length]));
  check('3e spoken line is the per-item list, never "the search didn\'t work"', /I searched 4 items/.test(a.j.say || '') && !/didn't work right now\. Please try again/.test(a.j.say || ''), a.j.say);
  check('3f one log line turn_ai_failed with status/code, no key text', logs.some((l) => /"turn_ai_failed".*"status":429.*"insufficient_quota"/.test(l)) && !logs.some((l) => /sk-test-local/.test(l)));
  mode = 'throw';
  const b = await turn('milk');
  check('3g network error -> still a search for "milk" (turn_fallback why=network)', b.status === 200 && b.j.command === 'search' && b.j.turn_fallback && b.j.turn_fallback.why === 'network', { s: b.status, fb: b.j.turn_fallback, e: b.j.error });
  mode = 'quota';
  const c = await turn('hello');
  check('3h "hello" with the model down: honest 502 ai_failed + ai_status 429 (no search, no store call)', c.status === 502 && c.j.error === 'ai_failed' && c.j.ai_status === 429 && !c.calls.some((u) => /kroger/.test(u)), { s: c.status, j: c.j, calls: c.calls });
  mode = 'ok';
  const d = await turn('bread cheese milk eggs');
  check('3i model working: unchanged path (no turn_fallback), its 4 queries searched', d.status === 200 && !d.j.turn_fallback && eq(((d.j.search && d.j.search.results) || []).map((g) => g.asked), ['bread', 'cheese', 'milk', 'eggs']));
} finally { console.log = log0; globalThis.fetch = realFetch; }

console.log('4. Build marker test 147 everywhere');
check('4a web menu + sw cache name', /AIN Shop test 147/.test(rd('pages/index.html')) && /ainshop-v\d+-test147/.test(rd('sw.js')));
const rdA = (f) => fs.readFileSync(path.join(FILES, 'ain-shop-android-app/app/src/main/java/com/ainshop/app', f), 'utf8');
const pbx = (d) => (fs.readFileSync(path.join(FILES, d, 'AINShop/AINShop.xcodeproj/project.pbxproj'), 'utf8').match(/CURRENT_PROJECT_VERSION = 147;/g) || []).length === 2;
check('4b voicemode + shared config + Android VoiceMode/ApiEndpoints + both iOS wrappers = 147; cache key sc:v147',
  /BUILD = 'test 147'/.test(rd('voicemode.js')) && JSON.parse(fs.readFileSync(path.join(FILES, 'ain-shop-shared', 'config.json'), 'utf8')).test_build === 147
  && /BUILD = "test 147"/.test(rdA('live/VoiceMode.kt')) && /TEST_BUILD = 147/.test(rdA('data/ApiEndpoints.kt')) && pbx('ain-shop-ios-wrapper') && pbx('ain-shop-ios-wrapper-test127')
  && rd('_worker.js').includes("'sc:v147:' + (await"));

console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
