// AIN Shop — Phase 2 search-quality tests (Dec 20, 2026).
//   1. Zero/thin/slow search: size dropped FIRST (soft wish, never a hard
//      filter), widening runs in parallel and answers early.
//   2. Audience: kids / costume / disco never above men's suits for a
//      men's request.
//   3. Multi-item: "milk and eggs and bread" searches EVERY item.
//   4. Every search outcome has a spoken line (results, zero, error,
//      widened, list).
// Fake/stub data only: no network, no paid APIs, no D1, nothing written.
// Run:  node tests/test-phase2-search.mjs
import fs from 'node:fs';
import vm from 'node:vm';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as W from '../_worker.js';
import * as A from '../attributes.js';
import * as T from '../turnvoice.js';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '..');

let pass = 0, fail = 0;
const failures = [];
function check(name, cond, info) {
  if (cond) { pass++; console.log('  ok   ' + name); }
  else { fail++; failures.push(name); console.log('  FAIL ' + name + (info !== undefined ? '  -> ' + JSON.stringify(info) : '')); }
}
const delay = (ms, v) => new Promise((res) => setTimeout(() => res(v), ms));
const prod = (title, extra) => Object.assign({ title, url: 'https://shop.example/' + encodeURIComponent(title.toLowerCase()), store: 'Example Store', price: 99.99, price_text: '$99.99', rating: null }, extra || {});
const ans = (products, extra) => ({ status: 200, j: Object.assign({ query: { query: 'q' }, products, total: products.length }, extra || {}) });
const titles = (list) => list.map((p) => p.title);

// =====================================================================
// 1. SIZE IS SOFT — DROPPED FIRST ON ZERO / THIN / SLOW
// =====================================================================
console.log('\n1. Size dropped first, early, in parallel');
{
  const canon = A.normalizeSpokenQuery("men's wedding suit size 44");
  const qa = A.parseQueryAttrs(canon);
  check('1a canonical query keeps "size 44" together (was "men wedding suit 44")', /\bsize 44\b/.test(canon), canon);
  check('1b the product head is "suit", not the size number', qa.head === 'suit', qa.head);
  check('1c 44 is not a required word (size is a soft wish)', !qa.contentWords.includes('44'), qa.contentWords);
  const plan = W.d1IndexQueryPlan(canon);
  check('1d D1 index plan never requires "44"', !plan.stems.includes('44'), plan.stems);
  const canon2 = A.normalizeSpokenQuery('wedding suit for men size 44');
  check('1e "wedding suit for men size 44": head stays the product, not "men"', A.parseQueryAttrs(canon2).head === 'suit', canon2);

  const v = A.relaxedSearchQueries("men's wedding suit size 44");
  check('1f first widening step drops the size and keeps who it is for', v[0] === 'men wedding suit', v);
  check('1g a later step drops the occasion but keeps "men" (men suit)', v.includes('men suit'), v);
  check('1h never widens to a bare number or audience word ("44", "men", "man")', !v.some((x) => /^(44|men|man|mens)$/.test(x)), v);
  const v2 = A.relaxedSearchQueries('black running shoes size 10');
  check('1i shoes: size dropped first (black running shoes)', v2[0] === 'black running shoes', v2);

  // modifier ranking: a title without the size is kept (never a hard filter)
  const kept = W.filterSearchResults([prod("Men's Slim Fit Wedding Suit 2 Piece")], 'men wedding suit size 44');
  check('1j a matching suit with no size in the title is kept', kept.length === 1);
}

console.log('\n1. widenSearch orchestration (fake legs, real timers, small ms)');
await (async () => {
  // fast exact answer: nothing else runs
  let probes = 0, fulls = 0;
  const r = await W.widenSearch({
    original: 'men wedding suit size 44', variants: ['men wedding suit', 'men suit', 'suit'], probeMs: 30, widenAfterMs: 200,
    runFirst: async () => delay(5, ans([prod("Men's Wedding Suit Size 44"), prod("Men's Wedding Suit Navy"), prod("Men's Tuxedo Suit"), prod("Men's Wedding Suit Grey"), prod("Men's Wedding Suit Black")])),   // test 148 (Rule 4): the result floor is 5 (was 3), so "fast" = 5+
    runProbe: async () => { probes++; return ans([]); }, runFull: async () => { fulls++; return ans([]); },
  });
  check('1k fast exact answer is used as-is; no probes, no extra searches', r.how === 'first' && probes === 0 && fulls === 0, { how: r.how, probes, fulls });
})();
await (async () => {
  // exact search finds NOTHING: the size-dropped variant (cheap probe hit) answers
  const fullCalls = [];
  const r = await W.widenSearch({
    original: 'men wedding suit size 44', variants: ['men wedding suit', 'men suit', 'suit'], probeMs: 30, widenAfterMs: 300,
    runFirst: async () => delay(5, ans([])),
    runProbe: async (q) => (q === 'men wedding suit' ? ans([prod("Men's Wedding Suit")]) : ans([])),
    runFull: async (q) => { fullCalls.push(q); return ans([prod("Men's Wedding Suit Charcoal"), prod("Men's Wedding Suit Navy")]); },
  });
  check('1l zero exact results -> widened answer, size dropped first', r.how === 'widened' && r.j.relaxed_query === 'men wedding suit' && r.j.products.length === 2, { how: r.how, rq: r.j.relaxed_query });
  check('1m widened answer says what was asked (relaxed_from)', r.j.relaxed_from === 'men wedding suit size 44');
  check('1n only the best widened variant got a full search', fullCalls.length === 1 && fullCalls[0] === 'men wedding suit', fullCalls);
})();
await (async () => {
  // SLOW exact search (the 96-second case, scaled down): widened answer by the deadline
  const parks = [], bg = [];
  const t0 = Date.now();
  const r = await W.widenSearch({
    original: 'men wedding suit size 44', variants: ['men wedding suit', 'men suit', 'suit'], probeMs: 20, widenAfterMs: 120,
    runFirst: async () => delay(600, ans([])),   // exact search slow, and in the end finds nothing
    runProbe: async (q) => (q === 'men wedding suit size 44' ? ans([]) : q === 'men wedding suit' ? ans([prod("Men's Wedding Suit")]) : ans([])),
    runFull: async (q) => delay(10, ans([prod("Men's Wedding Suit Black"), prod("Men's Wedding Suit Grey"), prod("Men's Wedding Suit Blue")])),
    park: async (j, final) => { parks.push({ final, n: j.products.length, rq: j.relaxed_query }); },
    background: (p) => bg.push(p),
  });
  const took = Date.now() - t0;
  check('1o slow exact search -> widened partial answer at the deadline, not after it', r.how === 'widened-early' && took < 400, { how: r.how, took });
  check('1p early answer is marked partial + widened_early + relaxed', r.j.partial === true && r.j.widened_early === true && r.j.relaxed_query === 'men wedding suit');
  check('1q early widened answer parked under the exact key (fill-in polls find it)', parks.length === 1 && parks[0].final === false);
  await Promise.all(bg);
  check('1r exact search ends with zero -> widened answer parked as FINAL (never an empty list)', parks.length === 2 && parks[1].final === true && parks[1].n === 3, parks);
})();
await (async () => {
  // slow exact search whose own words have plenty in the index: no parallel widening cost
  let fulls = 0;
  const r = await W.widenSearch({
    original: 'running shoes size 10', variants: ['running shoes', 'shoe'], probeMs: 10, widenAfterMs: 80, indexFirstMin: 10,
    runFirst: async () => delay(120, ans(Array.from({ length: 12 }, (_, i) => prod('Running Shoe ' + i)))),
    runProbe: async (q) => (q === 'running shoes size 10' ? ans(Array.from({ length: 15 }, (_, i) => prod('Running Shoe ' + i))) : ans([prod('Shoe')])),
    runFull: async () => { fulls++; return ans([prod('Shoe X')]); },
  });
  check('1s exact words rich in the index -> exact answer kept, no widened search started', r.how === 'first' && fulls === 0 && r.j.products.length === 12, { how: r.how, fulls });
})();
await (async () => {
  // nothing on any cheap path: first two variants searched live IN PARALLEL
  let running = 0, maxRunning = 0;
  const r = await W.widenSearch({
    original: 'men wedding suit size 44', variants: ['men wedding suit', 'men suit', 'suit'], probeMs: 10, widenAfterMs: 100,
    runFirst: async () => delay(2, ans([])),
    runProbe: async () => ans([]),
    runFull: async (q) => { running++; maxRunning = Math.max(maxRunning, running); await delay(30); running--; return q === 'men wedding suit' ? ans([prod("Men's Wedding Suit")]) : ans([]); },
  });
  check('1t no cheap hits -> ONE widened live search (test 148 Rule 4: cap one paid widening per search; was two side by side)', maxRunning === 1 && r.widen_paid === 1, { maxRunning, paid: r.widen_paid });
  check('1u the least-widened variant answers', r.how === 'widened-live' && r.j.relaxed_query === 'men wedding suit', { how: r.how, rq: r.j.relaxed_query });
})();
await (async () => {
  // very thin exact answer (1 item, final): widened items added after the exact one
  const r = await W.widenSearch({
    original: 'men wedding suit size 44', variants: ['men wedding suit', 'men suit'], probeMs: 30, widenAfterMs: 300,
    runFirst: async () => delay(2, ans([prod("Men's Wedding Suit Size 44")])),
    runProbe: async (q) => (q === 'men wedding suit' ? ans([prod('x')]) : ans([])),
    runFull: async () => ans([prod("Men's Wedding Suit Navy"), prod("Men's Wedding Suit Size 44")]),
  });
  check('1v thin exact answer -> widened items merged after the exact one (deduped)', r.how === 'thin-merged' && r.j.products[0].title === "Men's Wedding Suit Size 44" && r.j.products.length === 2 && r.j.widened_added === 1, { how: r.how, t: r.j && titles(r.j.products) });
})();
await (async () => {
  // an error or a type question is passed through untouched
  const r = await W.widenSearch({ original: 'screws', variants: ['screw'], probeMs: 10, widenAfterMs: 50, runFirst: async () => ({ status: 429, j: { error: 'rate_limited' } }), runProbe: async () => ans([]), runFull: async () => ans([prod('x')]) });
  check('1w an error answer is never replaced by a widened search', r.status === 429 && r.j.error === 'rate_limited');
})();

// =====================================================================
// 2. AUDIENCE / OCCASION: kids, costume, disco never on top for men's
// =====================================================================
console.log("\n2. Audience mismatch pushed down / excluded");
{
  const q = 'men wedding suit size 44';
  check('2a kids swim suit vs men\'s request = hard mismatch', W.audienceConflict('Kids Swim Suit UPF 50 Boys', q) === 2);
  check('2b boys suit = hard mismatch', W.audienceConflict('Boys 5 Piece Formal Suit Set', q) === 2);
  check('2c men\'s disco costume = hard mismatch (costume not asked)', W.audienceConflict("Men's 70s Disco Costume Suit", q) === 2);
  check('2d women\'s suit vs men\'s request = hard mismatch', W.audienceConflict("Women's Pant Suit 2 Piece", q) === 2);
  check('2e real men\'s wedding suit = no conflict', W.audienceConflict("Men's Slim Fit Wedding Suit 3 Piece", q) === 0);
  check('2f "men\'s and boys\'" title is not child-only', W.audienceConflict("Men's and Boys' Suit Navy", q) === 0);
  check('2g a costume IS fine when the request asks for one', W.audienceConflict("Men's 70s Disco Costume Suit", "men's disco costume") === 0);
  check('2h no audience, no occasion: nothing is touched', W.audienceConflict('Kids Swim Suit', 'suit') === 0);
  check('2i formal occasion, no audience: costume is a soft mismatch', W.audienceConflict('Halloween Costume Suit', 'wedding suit') === 1);
  check('2j formal occasion: swim suit is a soft mismatch', W.audienceConflict('Swim Suit One Piece', 'wedding suit') === 1);

  // the Dec 19 junk list, widened to "men suit": kids swim suit was on top
  const junk = [
    prod('Kids Swim Suit Boys Rash Guard'),
    prod("Men's 70s Disco Costume Suit"),
    prod('Toddler Boys Tuxedo Suit 4T'),
    prod("Men's Slim Fit Suit Black"),
    prod("Men's Wedding Suit Navy"),
    prod("Men's Wedding Suit Size 44 Charcoal"),
    prod('Halloween Party Suit Adult'),
  ];
  const ranked = W.rankForRequest(junk, q, { widened: true });
  check('2k top result is a real men\'s wedding suit', /men's wedding suit/i.test(ranked[0].title), titles(ranked));
  check('2l size 44 (soft wish) ranks first among the wedding suits', /size 44/i.test(ranked[0].title), titles(ranked));
  check('2m kids / toddler / disco costume items excluded for an explicit men\'s request', !ranked.some((p) => /kids|toddler|disco/i.test(p.title)), titles(ranked));
  check('2n top 3 never contain a kids or costume item', !ranked.slice(0, 3).some((p) => /kids|toddler|boys|costume|halloween|disco/i.test(p.title)), titles(ranked.slice(0, 3)));
  const sorted = W.sortSearchResults(junk, q);
  const firstKid = sorted.findIndex((p) => /kids|toddler|costume|disco/i.test(p.title));
  const lastMen = Math.max(...sorted.map((p, i) => (/^men's (slim|wedding)/i.test(p.title) ? i : -1)));
  check('2o sortSearchResults: every men\'s suit ranks above every kids/costume item', firstKid > lastMen, titles(sorted));
  // formal, no audience -> soft: kept but last
  const soft = W.rankForRequest([prod('Halloween Costume Suit'), prod('Classic Wedding Suit Navy')], 'wedding suit', {});
  check('2p formal without audience: costume kept but moved below', soft.length === 2 && soft[1].title === 'Halloween Costume Suit', titles(soft));
  // no audience: order untouched
  const plain = W.rankForRequest([prod('Kids Swim Suit'), prod('Business Suit')], 'suit', {});
  check('2q a plain request with no audience keeps its order', plain[0].title === 'Kids Swim Suit');
  // spoken top 3 stay priced, donors only from matching items
  const priced = W.rankForRequest([prod("Men's Wedding Suit A", { price: null, price_text: null }), prod('Kids Suit', { price: 10 }), prod("Men's Wedding Suit B"), prod("Men's Wedding Suit C"), prod("Men's Wedding Suit D")], q, {});
  check('2r a priced men\'s suit (never a kids item) fills an unpriced top-3 slot', priced.slice(0, 3).every((p) => p.price != null && !/kids/i.test(p.title)), titles(priced));
}

// =====================================================================
// 3. MULTI-ITEM: every item searched
// =====================================================================
console.log('\n3. Multi-item lists');
{
  const eq = (a, b) => JSON.stringify(a) === JSON.stringify(b);
  check('3a "milk and eggs and bread" -> 3 items', eq(T.splitShoppingList('milk and eggs and bread'), ['milk', 'eggs', 'bread']), T.splitShoppingList('milk and eggs and bread'));
  check('3b "milk, eggs, bread" -> 3 items', eq(T.splitShoppingList('milk, eggs, bread'), ['milk', 'eggs', 'bread']));
  check('3c "I need milk and eggs and bread" -> 3 items', eq(T.splitShoppingList('I need milk and eggs and bread'), ['milk', 'eggs', 'bread']));
  check('3d each item keeps its own details', eq(T.splitShoppingList('a belt for an 8 year old boy and scissors and a potato peeler'), ['belt for an 8 year old boy', 'scissors', 'potato peeler']));
  check('3e "black and white shoes" is ONE item', T.splitShoppingList('black and white shoes').length === 0);
  check('3f "salt and pepper grinder" / "mac and cheese" are ONE item', T.splitShoppingList('salt and pepper grinder').length === 0 && T.splitShoppingList('mac and cheese').length === 0);
  check('3g "milk or cream" is a choice, not a list', T.splitShoppingList('milk or cream').length === 0);
  check('3h a single item is not a list', T.splitShoppingList("men's wedding suit size 44").length === 0);
  check('3i the model kept only "milk" -> every spoken item recovered', eq(T.listQueriesFor({ query: 'milk' }, 'milk and eggs and bread'), ['milk', 'eggs', 'bread']));
  check('3j chatter around one item is never searched as an extra item', T.listQueriesFor({ query: 'shoes' }, 'find shoes and tell me the price').length === 0);
  const p5 = T.parseTurnAnswer(JSON.stringify({ say: 'ok', command: 'search', args: { queries: ['milk', 'eggs', 'bread', 'butter', 'cheese'] } }), 'x');
  check('3k five listed items survive the turn parser (cap raised from 3)', p5 && p5.args.queries.length === 5, p5 && p5.args.queries);

  // the grouped search: one search per item, in parallel, each with its own count
  const asked = [];
  let running = 0, maxRunning = 0;
  const fake = {
    milk: { query: { query: 'milk' }, products: [prod('Whole Milk 1 Gallon', { price: 3.49, price_text: '$3.49', store: 'Walmart' }), prod('2% Milk Half Gallon', { price: 2.19, price_text: '$2.19', store: 'Target' })], total: 24 },
    eggs: { query: { query: 'eggs' }, products: [], total: 0 },
    bread: { error: 'rate_limited' },
  };
  const m = await W.multiItemSearch(['milk', 'eggs', 'bread'], async (q) => { asked.push(q); running++; maxRunning = Math.max(maxRunning, running); await delay(10); running--; return fake[q]; }, { query: 'milk and eggs and bread' });
  check('3l every item is searched (milk, eggs, bread)', eq(asked.slice().sort(), ['bread', 'eggs', 'milk']), asked);
  check('3m the items are searched in parallel', maxRunning === 3, maxRunning);
  check('3n each item keeps its own results and count', m.body.results.length === 3 && m.body.results[0].total === 24 && m.body.results[1].total === 0);
  check('3o one item failing never drops the others', m.status === 200 && m.body.results[2].error === 'rate_limited' && m.body.products.length === 2);
  const say = m.body.say;
  check('3p spoken line names every item', /milk/.test(say) && /eggs/.test(say) && /bread/.test(say), say);
  check('3q milk spoken with its own count, name, price and store', /For milk, found 24/.test(say) && /Whole Milk 1 Gallon, \$3\.49 at Walmart/.test(say), say);
  check('3r zero item says so; failed item says so', /Nothing found for eggs/.test(say) && /search for bread didn't work/.test(say), say);
  const nine = ['a1 apples', 'b1 bananas', 'c1 carrots', 'd1 dates', 'e1 eggs', 'f1 figs', 'g1 grapes', 'h1 ham', 'i1 icecream'];
  const m9 = await W.multiItemSearch(nine, async (q) => ({ query: { query: q }, products: [prod(q)], total: 1 }), {});
  check('3s more than 8 items: the rest are named out loud, never dropped silently', m9.body.results.length === 8 && m9.body.items_not_searched.length === 1 && /i1 icecream/.test(m9.body.say), m9.body.items_not_searched);
}

// =====================================================================
// 4. EVERY OUTCOME IS SPOKEN (server lines + phone lines)
// =====================================================================
console.log('\n4. Results speech always produced');
{
  const top = [prod('Nike Pegasus 40', { price: 129.99, price_text: '$129.99', store: 'Nike', rating: 4.6 }), prod('Brooks Ghost 15', { price: 139.95, price_text: '$139.95', store: "Dick's" }), prod('Hoka Clifton 9', { price: null, price_text: null, store: 'REI' })];
  const s1 = T.composeSearchSpeech(top, 48, 'running shoes', false);
  check('4a results: count + top 3 names, prices, stores', /Found 48 results for running shoes/.test(s1) && /Nike Pegasus 40, \$129\.99, 4\.6 stars at Nike/.test(s1) && /Brooks Ghost 15, \$139\.95 at Dick's/.test(s1) && /Hoka Clifton 9, price not shown at REI/.test(s1), s1);   // test 141 (rule 4, Nati Dec 28): an unpriced item now says "price not shown" (was silent)
  check('4b no invented rating (only the item that has one) and no invented price', (s1.match(/stars/g) || []).length === 1 && !/Hoka Clifton 9, \$/.test(s1), s1);
  const s2 = T.composeSearchSpeech([], 0, 'unicorn saddle', false);
  check('4c zero results: a spoken line, never silence', /couldn't find anything for unicorn saddle/.test(s2), s2);
  const s3 = T.composeSearchSpeech(top, 3, 'men wedding suit', false, { relaxed_from: 'men wedding suit size 44', relaxed_query: 'men wedding suit' });
  check('4d widened: says what was asked and what was searched', /couldn't find exact matches for men wedding suit size 44, so I widened the search to men wedding suit/.test(s3), s3);
  const s4 = T.composeSearchSpeech(top, 3, 'men wedding suit', true, { relaxed_from: 'men wedding suit size 44', relaxed_query: 'men wedding suit', widened_early: true });
  check('4e widened early (exact still running): honest + first results, no count', /Still checking for exact matches/.test(s4) && /Here are the first results/.test(s4) && !/Found \d+/.test(s4), s4);

  // the phone side: turntalk.js resultsSpeech/handleTurn in a sandbox
  const store = {};
  const ctx = { console, Math, JSON, Promise, URL, Date, setTimeout: () => 0, clearTimeout: () => {}, setInterval: () => 0, clearInterval: () => {},
    localStorage: { getItem: (k) => (k in store ? store[k] : null), setItem: (k, v) => { store[k] = String(v); }, removeItem: (k) => { delete store[k]; } },
    fetch: () => new Promise(() => {}), AbortController: class { abort() {} constructor() { this.signal = {}; } } };
  ctx.window = ctx; ctx.globalThis = ctx; ctx.self = ctx;
  vm.createContext(ctx);
  for (const f of ['storegate.js', 'turntalk.js']) vm.runInContext(fs.readFileSync(path.join(ROOT, f), 'utf8'), ctx, { filename: f });
  const TT = ctx.BAIN_TURNTALK;
  const rs = (r) => TT._resultsSpeech(r);
  const pr = rs({ products: top, total: 48 });
  check('4f phone: results -> count + top 3 with name/price/store', /I found 48 results/.test(pr) && /Nike Pegasus 40/.test(pr) && /Brooks Ghost 15/.test(pr) && /Hoka Clifton 9/.test(pr), pr);
  check('4g phone: zero -> spoken line', /did not find anything/.test(rs({ products: [], total: 0 })));
  check('4h phone: error -> spoken line', /didn't work right now/.test(rs({ error: 'search_failed', products: [] })));
  check('4i phone: daily limit -> spoken line', /search limit/.test(rs({ error: 'rate_limited', products: [] })));
  const wr = rs({ products: top, total: 3, relaxed_from: 'men wedding suit size 44', relaxed_query: 'men wedding suit' });
  check('4j phone: widened -> says it widened, then the results', /widened the search to men wedding suit/.test(wr) && /Nike Pegasus 40/.test(wr), wr);
  check('4k phone: list of items -> the per-item line', rs({ multi: true, say: 'I searched 3 items. For milk, found 24: 1. Whole Milk.', products: top, results: [{}, {}, {}] }).startsWith('I searched 3 items.'));
  check('4l phone: partial -> first results, no count that changes later', /Here are the first results/.test(rs({ products: top, total: 3, partial: true })) && !/I found/.test(rs({ products: top, total: 3, partial: true })));
  check('4m0 turntalk exposes handleTurn', typeof TT.handleTurn === 'function');
  const hErr = TT.handleTurn({ error: 'ai_failed' });
  check('4m turn error -> a spoken line', !!hErr.speak, hErr);
  const hZero = TT.handleTurn({ say: "I couldn't find anything for x.", command: 'search', search: { products: [], total: 0 } });
  check('4n turn zero -> the server line is spoken and results carried', !!(hZero.speak && hZero.results && hZero.results.products.length === 0), hZero);
  const hW = TT.handleTurn({ say: 'x', command: 'search', search: { products: top, total: 3, relaxed_from: 'a', relaxed_query: 'b' } });
  check('4o turn widened flags reach the phone', hW.results.relaxed_query === 'b' && hW.results.relaxed_from === 'a', hW.results);

  // live call (ai.js) and typed box (app.js): the wiring is present
  const ai = fs.readFileSync(path.join(ROOT, 'ai.js'), 'utf8');
  check('4p live call: every search outcome carries say_if_silent', (ai.match(/say_if_silent/g) || []).length >= 4);
  check('4q live call: watchdog speaks zero/error/list lines, not only result lists', /if \(!hasList && !out\.say_if_silent\) return;/.test(ai));
  const app = fs.readFileSync(path.join(ROOT, 'app.js'), 'utf8');
  check('4r typed box: errors and zero results are spoken (speakOutcome)', /speakOutcome\(j, true\)/.test(app) && /function speakOutcome/.test(app));
}

console.log('\n' + pass + ' passed, ' + fail + ' failed');
if (fail) { console.log('FAILED: ' + failures.join(' | ')); process.exitCode = 1; }
