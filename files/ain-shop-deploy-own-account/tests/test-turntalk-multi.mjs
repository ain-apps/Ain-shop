// AIN Shop — multi-item search (Dec 8): one spoken request can list
// several items ("scissors, a potato peeler, and a belt for my son,
// 8 years old") and the app searches each one instead of dropping all
// but the first. Tests the real turnInput / parseTurnAnswer /
// composeMultiSearchSpeech from ain-shop-shared/web/turnvoice.js and the
// real handleTurn / renderResults from turntalk.js (eval'd with a
// stubbed page, like test-turntalk-ack.mjs). NO live searches, NO
// network, NO Cloudflare.
// Covers: (1) a 3-item model answer splits into 3 queries, each keeping
// its qualifier; (2) a 2-item answer splits into 2; (3) a single item
// is unchanged — same prompt shape, same parse, same speech;
// (4) empty / blank queries are rejected; (5) more than 3 queries are
// capped at the first 3; (6) the spoken multi answer reads the top 2
// per item, says nothing-found for an empty item, and never speaks a
// combined count; (7) the screen groups each item's list under its own
// heading and a single search clears the groups; (8) a partial item
// fills in on its own without touching the other items.
// Run: node tests/test-turntalk-multi.mjs
import fs from 'fs';
import { fileURLToPath } from 'url';
import path from 'path';
import { turnInput, parseTurnAnswer, composeSearchSpeech, composeMultiSearchSpeech, cleanQueries } from '../../ain-shop-shared/web/turnvoice.js';

const dir = path.dirname(fileURLToPath(import.meta.url));
const webDir = path.join(dir, '..', '..', 'ain-shop-shared', 'web');
const convoSrc = fs.readFileSync(path.join(webDir, 'conversation.js'), 'utf8');
const beepsSrc = fs.readFileSync(path.join(webDir, 'beeps.js'), 'utf8');
const turnSrc = fs.readFileSync(path.join(webDir, 'turntalk.js'), 'utf8');

let pass = 0, fail = 0;
function check(name, cond, extra) {
  if (cond) { pass++; console.log('PASS ' + name); }
  else { fail++; console.log('FAIL ' + name + (extra ? ' — ' + extra : '')); }
}

const RAW = 'I am looking for scissors, a potato peeler, and a belt for my son, 8 years old';
const MODEL3 = JSON.stringify({ say: 'Searching for all three.', command: 'search', args: { queries: ['scissors', 'potato peeler', 'belt for 8 year old boy'] } });

// ---- 1. three items split, qualifiers kept ----
let p = parseTurnAnswer(MODEL3, RAW);
check('3-item answer parses as a search', !!p && p.command === 'search');
check('3-item answer keeps 3 queries', !!p && Array.isArray(p.args.queries) && p.args.queries.length === 3, JSON.stringify(p && p.args));
check('3-item queries keep their words', !!p && p.args.queries[0] === 'scissors' && p.args.queries[1] === 'potato peeler' && p.args.queries[2] === 'belt for 8 year old boy');

// ---- 2. two items split ----
p = parseTurnAnswer(JSON.stringify({ say: 'Searching.', command: 'search', args: { queries: ['red shoes', 'blue socks'] } }), 'red shoes and blue socks');
check('2-item answer keeps 2 queries', !!p && p.args.queries.length === 2 && p.args.queries[1] === 'blue socks');

// ---- 3. single item unchanged ----
p = parseTurnAnswer(JSON.stringify({ say: 'Searching.', command: 'search', args: { query: 'drywall' } }), 'drywall');
check('single item has no queries field', !!p && !p.args.queries);
check('single item keeps its query', !!p && p.args.query === 'drywall');
check('single item with no query falls back to the heard words', (parseTurnAnswer(JSON.stringify({ say: 'Searching.', command: 'search', args: {} }), 'drywall') || {}).args.query === 'drywall');
check('single-item speech unchanged', composeSearchSpeech([{ title: 'Drywall Panel', price_text: '$16.68', store: 'Home Depot' }], 11, 'drywall', false) === 'Found 11 results for drywall. 1. Drywall Panel, $16.68 at Home Depot.');
check('prompt still asks for one query for one item', turnInput('en', 'drywall').indexOf('"query"') !== -1);

// ---- 4. empty queries rejected ----
check('empty queries array is dropped', cleanQueries([]).length === 0);
check('blank and empty strings are dropped', cleanQueries(['', '  ', 'scissors', '']).length === 1);
check('non-string entries are dropped', cleanQueries([null, 42, 'scissors']).length === 1);
p = parseTurnAnswer(JSON.stringify({ say: 'Searching.', command: 'search', args: { queries: ['', '   '] } }), 'drywall');
check('all-empty queries fall back to the single query', !!p && !p.args.queries && p.args.query === 'drywall');
p = parseTurnAnswer(JSON.stringify({ say: 'Searching.', command: 'search', args: { queries: [] } }), '');
check('search with no query and no words is rejected', p === null);

// ---- 5. more than 3 capped at the first 3 ----
p = parseTurnAnswer(JSON.stringify({ say: 'Searching.', command: 'search', args: { queries: ['a', 'b', 'c', 'd', 'e'] } }), 'a b c d e');
check('5 queries capped at 3', !!p && p.args.queries.length === 3 && p.args.queries[2] === 'c');
check('duplicate queries are de-duplicated', cleanQueries(['Scissors', 'scissors', 'peeler']).length === 2);

// ---- 6. spoken multi answer: top 2 per item, nothing-found, no combined count ----
const GROUPS = [
  { query: 'scissors', products: [
    { title: 'HENCKELS 3-Piece Scissors Set', price_text: '$34.99', store: 'Wayfair' },
    { title: 'Tramontina Kitchen Scissors', price_text: '$13.99', store: 'Wayfair' },
    { title: 'Third Scissors Nobody Hears', price_text: '$9.99', store: 'Walmart' },
  ], total: 3 },
  { query: 'potato peeler', products: [
    { title: 'OXO Good Grips Peeler', price_text: '$9.99', store: 'Walmart' },
  ], total: 1 },
  { query: 'belt for 8 year old boy', products: [], total: 0 },
];
const say = composeMultiSearchSpeech(GROUPS);
check('multi speech names each item', say.indexOf('For scissors:') !== -1 && say.indexOf('For potato peeler:') !== -1);
check('multi speech reads the top 2 per item, not the third', say.indexOf('HENCKELS 3-Piece Scissors Set') !== -1 && say.indexOf('Tramontina Kitchen Scissors') !== -1 && say.indexOf('Third Scissors Nobody Hears') === -1);
check('multi speech keeps price and store per item', say.indexOf('$34.99 at Wayfair') !== -1 && say.indexOf('$9.99 at Walmart') !== -1);
check('multi speech says nothing-found for the empty item and keeps going', say.indexOf('Nothing found for belt for 8 year old boy.') !== -1);
check('multi speech never speaks a combined count', !/Found \d+ results/.test(say) && say.indexOf('4 results') === -1, say);
check('empty multi speech says nothing found', composeMultiSearchSpeech([]) === "I couldn't find anything.");
check('prompt tells the model about queries', turnInput('en', RAW).indexOf('queries') !== -1);

// ---- 7 + 8. screen: grouped lists, single clears groups, partial fills in alone ----
let now = 0, timerSeq = 0;
const timers = new Map();
globalThis.setTimeout = (fn, ms) => { const id = ++timerSeq; timers.set(id, { fn, at: now + (ms || 0) }); return id; };
globalThis.clearTimeout = (id) => { timers.delete(id); };
async function advance(ms) {
  const target = now + ms;
  for (;;) {
    let next = null;
    for (const t of timers.values()) if (t.at <= target && (!next || t.at < next.at)) next = t;
    if (!next) break;
    timers.delete([...timers.keys()].find((k) => timers.get(k) === next));
    now = next.at;
    next.fn();
    await Promise.resolve(); await Promise.resolve();
  }
  now = target;
  await Promise.resolve(); await Promise.resolve();
}
async function flush() { for (let i = 0; i < 8; i++) await Promise.resolve(); }

globalThis.window = globalThis;
globalThis.MutationObserver = class { constructor() {} observe() {} disconnect() {} };

let T, NATIVE, S, spoken;
let answer, fillAnswer;
function freshPage() {
  now = 0; timerSeq = 0; timers.clear();
  const store = {};
  globalThis.localStorage = { getItem: (k) => (k in store ? store[k] : null), setItem: (k, v) => { store[k] = String(v); } };
  const body = { classList: { add: () => {}, remove: () => {}, contains: () => false } };
  globalThis.document = {
    readyState: 'complete',
    getElementById: (id) => (id === 'talkLabel' ? { textContent: '' } : id === 'heard' ? { textContent: '' } : id === 'turnSec' ? { querySelectorAll: () => [] } : null),
    body,
    documentElement: { getAttribute: () => 'en' },
    addEventListener: () => {},
  };
  spoken = [];
  class FakeUtterance { constructor(t) { this.text = t; this.lang = ''; this.voice = null; } }
  globalThis.SpeechSynthesisUtterance = FakeUtterance;
  globalThis.speechSynthesis = { getVoices: () => [], get speaking() { return false; }, speak: (u) => { if (u.text !== '.' && u.text !== 'Ready') spoken.push(u.text); }, cancel: () => {} };
  globalThis.BAIN_I18N = { speech: () => 'en-US', lang: () => 'en', t: (k) => k };
  S = { lang: 'en', results: [], shown: 0 };
  globalThis.BAIN_APP = { S, status: () => {}, announce: () => {}, render: () => {} };
  globalThis.BAIN_AI = { active: () => false, ui: () => {}, toggle: () => {}, sayLine: () => {} };
  globalThis.AIN_SHOW = { current: () => null };
  globalThis.BAIN_INTENT = { noise: () => false, quick: () => null, speed: () => null };
  globalThis.BAIN_AWAKE = { on: () => {}, poke: () => {}, state: () => ({ want: false, held: false, how: '', video: false }) };
  const nativeHandler = { postMessage: () => {} };
  globalThis.webkit = { messageHandlers: { ainActive: { postMessage: () => {} }, get ainNativeListen() { return nativeHandler; } } };
  globalThis.fetch = (url) => {
    if (String(url).indexOf('/api/shop/search') !== -1) return Promise.resolve({ json: () => Promise.resolve(fillAnswer) });
    return Promise.resolve({ json: () => Promise.resolve(answer) });
  };
  eval(beepsSrc);
  eval(convoSrc);
  eval(turnSrc);
  T = globalThis.BAIN_TURNTALK;
  NATIVE = globalThis.BAIN_NATIVE_LISTEN;
}
async function startTurn(text) {
  NATIVE.onSplashTap();
  NATIVE.onStarted({ engine: 'speech-analyzer' });
  NATIVE.onResult({ text, isFinal: true, engine: 'speech-analyzer' });
  await flush();
}

const MULTI_ANSWER = {
  say: 'For scissors: 1. HENCKELS 3-Piece Scissors Set, $34.99 at Wayfair. 2. Tramontina Kitchen Scissors, $13.99 at Wayfair. For potato peeler: 1. OXO Good Grips Peeler, $9.99 at Walmart. Nothing found for belt for 8 year old boy.',
  command: 'search',
  search: {
    query: 'scissors', total: 4, partial: false,
    products: GROUPS[0].products.concat(GROUPS[1].products),
    results: GROUPS,
  },
  idle_s: 18,
};

// ---- 7. grouped screen ----
freshPage();
answer = MULTI_ANSWER;
await startTurn(RAW);
check('multi turn speaks the per-item answer', spoken.some((s) => s.indexOf('For scissors:') !== -1));
check('screen keeps one group per item', Array.isArray(S.groups) && S.groups.length === 3, JSON.stringify(S.groups && S.groups.map((g) => g.query)));
check('screen groups carry their own products', S.groups && S.groups[0].products.length === 3 && S.groups[1].products.length === 1 && S.groups[2].products.length === 0);
check('screen flat list still holds every product in item order', S.results.length === 4 && S.results[0].title.indexOf('HENCKELS') === 0 && S.results[3].title.indexOf('OXO') === 0);
check('screen heading joins the item names', S.query && S.query.query === 'scissors · potato peeler · belt for 8 year old boy', S.query && S.query.query);

// ---- single search clears the groups ----
freshPage();
answer = { say: 'Found 11 results for drywall. 1. Drywall Panel, $16.68 at Home Depot.', command: 'search', search: { products: [{ title: 'Drywall Panel', price_text: '$16.68', store: 'Home Depot' }], total: 11, query: 'drywall' }, idle_s: 18 };
await startTurn('drywall');
check('single search clears the groups', S.groups == null);
check('single search still shows its list', S.results.length === 1 && S.query.query === 'drywall');

// ---- 8. a partial item fills in alone ----
freshPage();
const PARTIAL_GROUPS = [
  { query: 'scissors', products: [{ title: 'HENCKELS 3-Piece Scissors Set', price_text: '$34.99', store: 'Wayfair' }], total: 1, partial: true },
  { query: 'potato peeler', products: [{ title: 'OXO Good Grips Peeler', price_text: '$9.99', store: 'Walmart' }], total: 1, partial: false },
];
answer = {
  say: 'For scissors: 1. HENCKELS 3-Piece Scissors Set, $34.99 at Wayfair. For potato peeler: 1. OXO Good Grips Peeler, $9.99 at Walmart.',
  command: 'search',
  search: { query: 'scissors', total: 2, partial: true, products: PARTIAL_GROUPS[0].products.concat(PARTIAL_GROUPS[1].products), results: PARTIAL_GROUPS },
  idle_s: 18,
};
fillAnswer = { products: [
  { title: 'HENCKELS 3-Piece Scissors Set', price_text: '$34.99', store: 'Wayfair' },
  { title: 'Tramontina Kitchen Scissors', price_text: '$13.99', store: 'Wayfair' },
], total: 2, query: { query: 'scissors' }, partial: false };
await startTurn(RAW);
check('partial item starts partial on screen', S.groups && S.groups[0].partial === true && S.groups[1].partial === false);
await advance(4000);
await flush();
check('partial item fills in with its checked list', S.groups && S.groups[0].products.length === 2 && S.groups[0].partial === false, JSON.stringify(S.groups && S.groups[0]));
check('the other item is untouched by the fill-in', S.groups && S.groups[1].products.length === 1 && S.groups[1].products[0].title.indexOf('OXO') === 0);
check('flat list follows the filled-in group', S.results.length === 3);

console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
