// AIN Shop — ask-to-identify + soft size preference (Dec 8, Job 8):
// a broad or vague item ("screws", "faucets", "concrete", "drywall")
// gets ONE short spoken question naming the real common types, the
// person answers by voice, then the search runs for the type they
// picked. And the chosen size is a SOFT preference, never a hard
// filter: "half inch drywall" must return the 1/2 in. panels (live
// Dec 8 it returned 0 while plain "drywall" gave 17, because "half"
// and "inch" were hard words). Tests the real turnInput /
// parseTurnAnswer / clarifyQuestion from turnvoice.js, the real
// extractModifiers / titleSizeInfo / modifierFit / relevant /
// filterSearchResults / sortSearchResults / deepPrompt / searchPrompt /
// aiTurn from _worker.js, and the real handleTurn / pending-clarify
// flow from turntalk.js (eval'd with a stubbed page, like
// test-turntalk-multi.mjs). NO live searches, NO network, NO Cloudflare.
// Run: node tests/test-job8.mjs
import fs from 'fs';
import { fileURLToPath } from 'url';
import path from 'path';
import { turnInput, parseTurnAnswer, clarifyQuestion, cleanQueries } from '../../ain-shop-shared/web/turnvoice.js';
import * as W from '../../ain-shop-shared/web/_worker.js';
import { createRequire } from 'module';

const dir = path.dirname(fileURLToPath(import.meta.url));
const webDir = path.join(dir, '..', '..', 'ain-shop-shared', 'web');
const convoSrc = fs.readFileSync(path.join(webDir, 'conversation.js'), 'utf8');
const beepsSrc = fs.readFileSync(path.join(webDir, 'beeps.js'), 'utf8');
const turnSrc = fs.readFileSync(path.join(webDir, 'turntalk.js'), 'utf8');

let pass = 0, fail = 0;
function check(name, cond, extra) {
  if (cond) { pass++; console.log('PASS ' + name); }
  else { fail++; console.log('FAIL ' + name + (extra ? ' — ' + (typeof extra === 'string' ? extra : JSON.stringify(extra)) : '')); }
}

// ================= 1. clarify: the model answer parses =================
const SCREWS_MODEL = JSON.stringify({ say: 'What kind of screws?', command: 'clarify', args: { clarify: { item: 'screws', options: ['wood screws', 'drywall screws', 'machine screws'] } } });
let p = parseTurnAnswer(SCREWS_MODEL, 'screws');
check('vague screws parses as clarify', !!p && p.command === 'clarify');
check('clarify keeps the item', !!p && p.args.clarify.item === 'screws');
check('clarify keeps 3 real options', !!p && p.args.clarify.options.length === 3 && p.args.clarify.options[0] === 'wood screws' && p.args.clarify.options[2] === 'machine screws');

p = parseTurnAnswer(JSON.stringify({ say: 'Which?', command: 'clarify', args: { clarify: { item: 'faucets', options: ['kitchen faucet', 'bathroom faucet'] } } }), 'faucets');
check('vague faucets parses as clarify', !!p && p.command === 'clarify' && p.args.clarify.options.length === 2);

p = parseTurnAnswer(JSON.stringify({ say: 'Which?', command: 'clarify', args: { clarify: { item: 'screws', options: ['wood screws', 'drywall screws', 'machine screws', 'deck screws', 'sheet metal screws'] } } }), 'screws');
check('more than 4 options capped at 4', !!p && p.command === 'clarify' && p.args.clarify.options.length === 4 && p.args.clarify.options[3] === 'deck screws');

p = parseTurnAnswer(JSON.stringify({ say: 'Which?', command: 'clarify', args: { clarify: { item: 'screws', options: ['wood screws'] } } }), 'screws');
check('one option is no question — falls back to a search', !!p && p.command === 'search' && p.args.query === 'screws' && !p.args.clarify);

p = parseTurnAnswer(JSON.stringify({ say: 'Which?', command: 'clarify', args: { clarify: { item: 'screws', options: [] } } }), 'screws');
check('empty options fall back to a search', !!p && p.command === 'search' && p.args.query === 'screws' && !p.args.clarify);

p = parseTurnAnswer(JSON.stringify({ say: 'Which?', command: 'clarify', args: { clarify: { item: '', options: ['wood screws', 'drywall screws'] } } }), 'screws');
check('empty item falls back to the heard words', !!p && p.command === 'search' && p.args.query === 'screws');

p = parseTurnAnswer(JSON.stringify({ say: 'Which one?', command: 'clarify', args: { queries: ['screws', 'hammer', 'nails'], clarify: { item: 'screws', options: ['wood screws', 'drywall screws', 'machine screws'] } } }), 'screws, hammer and nails');
check('multi-item clarify keeps the full list', !!p && p.command === 'clarify' && p.args.queries.length === 3 && p.args.clarify.item === 'screws');

// specific requests never clarify — the model answer is a search
p = parseTurnAnswer(JSON.stringify({ say: 'Searching.', command: 'search', args: { query: 'wood screws' } }), 'wood screws');
check('specific wood screws is a search, no clarify', !!p && p.command === 'search' && p.args.query === 'wood screws' && !p.args.clarify);
p = parseTurnAnswer(JSON.stringify({ say: 'Searching.', command: 'search', args: { query: 'kitchen faucet' } }), 'kitchen faucet');
check('specific kitchen faucet is a search, no clarify', !!p && p.command === 'search' && !p.args.clarify);
p = parseTurnAnswer(JSON.stringify({ say: 'Searching.', command: 'search', args: { query: 'half inch drywall' } }), 'half inch drywall');
check('specific half inch drywall is a search, no clarify', !!p && p.command === 'search' && p.args.query === 'half inch drywall');

// ================= 2. the question itself =================
check('question names the item and every option', clarifyQuestion('screws', ['wood screws', 'drywall screws', 'machine screws']) === 'What kind of screws — wood screws, drywall screws, or machine screws?');
check('question with 2 options reads right', clarifyQuestion('faucets', ['kitchen faucet', 'bathroom faucet']) === 'What kind of faucets — kitchen faucet, or bathroom faucet?');
check('question with fewer than 2 options is empty', clarifyQuestion('screws', ['wood screws']) === '' && clarifyQuestion('screws', []) === '');
check('prompt tells the model about clarify', turnInput('en', 'screws').indexOf('clarify') !== -1);
check('prompt names the screw types', turnInput('en', 'screws').indexOf('wood screws') !== -1 && turnInput('en', 'screws').indexOf('machine screws') !== -1);
check('prompt says never ask when the type is named', /already names the type/.test(turnInput('en', 'wood screws')));
check('single-item prompt shape unchanged', turnInput('en', 'drywall').indexOf('"query"') !== -1);

// ================= 3. Gap 5: dimensions are soft modifiers =================
let m = W.extractModifiers('half inch drywall');
check('half inch is a dimension modifier (0.5 in)', m.dimIn === 0.5, m);
check('half/inch are modifier words, not hard words', m.words.has('half') && m.words.has('inch'));
m = W.extractModifiers('5/8 inch drywall');
check('5/8 inch is 0.625 in', m.dimIn === 0.625, m);
m = W.extractModifiers('1/2 inch drywall');
check('1/2 inch is 0.5 in', m.dimIn === 0.5, m);
m = W.extractModifiers('drywall panels 4 by 8 feet');
check('4 by 8 feet is a sheet pair, not a thickness', Array.isArray(m.dimPair) && m.dimPair[0] === 4 && m.dimPair[1] === 8 && m.dimIn == null, m);
m = W.extractModifiers('4x8 drywall');
check('4x8 is a sheet pair', Array.isArray(m.dimPair) && m.dimPair[0] === 4 && m.dimPair[1] === 8, m);
m = W.extractModifiers('12 inch screws');
check('12 inch is 12 in', m.dimIn === 12, m);
m = W.extractModifiers('8 foot ladder');
check('8 foot is 96 in', m.dimIn === 96, m);
m = W.extractModifiers('drywall');
check('plain drywall has no dimension', m.dimIn == null && !m.dimPair);
m = W.extractModifiers('quarter inch plywood');
check('quarter inch is 0.25 in', m.dimIn === 0.25, m);

const si = W.titleSizeInfo('USG Sheetrock 1/2 in. Drywall Panel');
check('title 1/2 in. reads as 0.5', si.singles.some(function (v) { return Math.abs(v - 0.5) < 0.001; }), si);
check('title 5/8 in. reads as 0.625', W.titleSizeInfo('USG Sheetrock 5/8 in. Drywall Panel').singles.some(function (v) { return Math.abs(v - 0.625) < 0.001; }));
check('title 4 ft. x 8 ft. reads as 48 and 96', (function () { const s = W.titleSizeInfo('Drywall Panel 4 ft. x 8 ft.'); return s.singles.indexOf(48) >= 0 && s.singles.indexOf(96) >= 0; })());

// the live failure, fixed: the 1/2 in. panels survive a "half inch drywall" query
check('half inch drywall keeps the 1/2 in. panel', W.relevant('USG Sheetrock 1/2 in. Drywall Panel', 'half inch drywall') === true);
check('half inch drywall keeps the 5/8 in. panel too (soft, ranks lower)', W.relevant('USG Sheetrock 5/8 in. Drywall Panel', 'half inch drywall') === true);
check('half inch drywall keeps a panel with no size stated', W.relevant('USG Sheetrock Drywall Panel', 'half inch drywall') === true);
check('half inch drywall still rejects a faucet', W.relevant('Moen Kitchen Faucet', 'half inch drywall') === false);
check('4 by 8 drywall keeps the 4x8 panel', W.relevant('USG Sheetrock Drywall Panel 4 ft. x 8 ft.', 'drywall panels 4 by 8 feet') === true);
check('4 by 8 drywall keeps a plain panel too', W.relevant('USG Sheetrock Drywall Panel', 'drywall panels 4 by 8 feet') === true);

// ranking: the matching size first, then no size stated, then a different size
const HALF = 'USG Sheetrock 1/2 in. Drywall Panel';
const FIVE8 = 'USG Sheetrock 5/8 in. Drywall Panel';
const PLAIN = 'USG Sheetrock Drywall Panel';
check('1/2 in. panel outranks the plain panel for half inch', W.modifierFit({ title: HALF }, 'half inch drywall') > W.modifierFit({ title: PLAIN }, 'half inch drywall'), [W.modifierFit({ title: HALF }, 'half inch drywall'), W.modifierFit({ title: PLAIN }, 'half inch drywall')]);
check('1/2 in. panel outranks the 5/8 in. panel for half inch', W.modifierFit({ title: HALF }, 'half inch drywall') > W.modifierFit({ title: FIVE8 }, 'half inch drywall'));
check('5/8 in. panel outranks the 1/2 in. panel for 5/8 inch', W.modifierFit({ title: FIVE8 }, '5/8 inch drywall') > W.modifierFit({ title: HALF }, '5/8 inch drywall'));
check('4x8 panel outranks a plain panel for 4 by 8', W.modifierFit({ title: 'USG Sheetrock Drywall Panel 4 ft. x 8 ft.' }, 'drywall panels 4 by 8 feet') > W.modifierFit({ title: PLAIN }, 'drywall panels 4 by 8 feet'));
const kept = W.filterSearchResults([
  { title: HALF, url: 'https://www.homedepot.com/p/1' },
  { title: FIVE8, url: 'https://www.homedepot.com/p/2' },
  { title: 'Moen Kitchen Faucet', url: 'https://www.homedepot.com/p/3' },
], 'half inch drywall');
check('filter keeps both panels and drops the faucet', kept.length === 2 && kept.every(function (p) { return p.title.indexOf('Drywall Panel') >= 0; }), kept.map(function (p) { return p.title; }));
const sorted = W.sortSearchResults([
  { title: FIVE8, url: 'https://www.homedepot.com/p/2' },
  { title: PLAIN, url: 'https://www.homedepot.com/p/4' },
  { title: HALF, url: 'https://www.homedepot.com/p/1' },
], 'half inch drywall');
check('sorted: 1/2 first, plain middle, 5/8 last', sorted[0].title === HALF && sorted[1].title === PLAIN && sorted[2].title === FIVE8, sorted.map(function (p) { return p.title; }));

// the search prompts tell the model a size is a preference, not a requirement
check('deep prompt says size is a preference', W.deepPrompt({ query: 'half inch drywall' }, 'homedepot.com').indexOf('preference, not a strict requirement') !== -1);
check('open prompt says size is a preference', W.searchPrompt({ query: 'half inch drywall' }).indexOf('preference, not a strict requirement') !== -1);

// ================= 4. aiTurn clarify end-to-end (stubbed nano, no search) =================
// fake D1 + stub fetch, same shape as hidden_files/test-turnvoice.mjs
const kv = new Map();
const fakeDb = {
  prepare(sql) {
    const q = {
      bind(...a) {
        return {
          async first() {
            if (/SELECT v, exp FROM kv/.test(sql)) { const r = kv.get(a[0]); return r && (!r.exp || r.exp >= Date.now()) ? { v: r.v, exp: r.exp } : null; }
            if (/RETURNING v/.test(sql)) {
              const k = a[0], by = Number(a[1]) || 1, exp = a[2], now = a[3]; const cur = kv.get(k); let v;
              if (!cur || (cur.exp != null && cur.exp < now)) { v = by; kv.set(k, { v: String(v), exp }); }
              else { v = (Number(cur.v) || 0) + by; kv.set(k, { v: String(v), exp: cur.exp }); }
              return { v: String(v) };
            }
            return null;
          },
          async run() {
            if (/INSERT INTO kv/.test(sql) && !/RETURNING/.test(sql)) kv.set(a[0], { v: String(a[1]), exp: a[2] || null });
            if (/DELETE FROM kv WHERE k/.test(sql)) kv.delete(a[0]);
            return {};
          }
        };
      },
      async run() { return {}; }
    };
    return q;
  }
};
const env = { BAIN_DB: fakeDb };
const pending = [];
const ctx = { waitUntil(p) { pending.push(Promise.resolve(p).catch(function () {})); } };
async function drain() { for (let i = 0; i < 10 && pending.length; i++) { const ps = pending.splice(0); await Promise.all(ps); } pending.length = 0; }
let nanoAnswer = null, nanoCalls = 0, searchCalls = 0;
globalThis.fetch = async function (url, opts) {
  const u = String(url);
  if (u.indexOf('/v1/responses') >= 0) {
    const body = JSON.parse((opts && opts.body) || '{}');
    if (body.model === 'gpt-5.4-nano') {
      nanoCalls++;
      return { ok: true, status: 200, json: async function () { return { output: [{ type: 'message', content: [{ text: nanoAnswer }] }], usage: { input_tokens: 300, output_tokens: 80 } }; } };
    }
    searchCalls++;
    return { ok: true, status: 200, json: async function () { return { output: [{ type: 'message', content: [{ text: JSON.stringify({ products: [] }) }] }], usage: {} }; } };
  }
  return { ok: true, status: 200, text: async function () { return ''; } };
};
async function post(path, body) {
  const r = await W.default.fetch(new Request('http://localhost' + path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }), env, ctx);
  await drain();
  return { status: r.status, j: await r.json() };
}
kv.set('openai_key', { v: 'sk-test-fake', exp: null });
nanoAnswer = JSON.stringify({ say: 'What kind?', command: 'clarify', args: { clarify: { item: 'screws', options: ['wood screws', 'drywall screws', 'machine screws'] } } });
nanoCalls = 0; searchCalls = 0;
let r = await post('/api/ai/turn', { text: 'screws', lang: 'en' });
check('aiTurn vague screws asks the question, no search runs', r.status === 200 && r.j.command === 'clarify' && r.j.say === 'What kind of screws — wood screws, drywall screws, or machine screws?' && searchCalls === 0 && nanoCalls === 1, { status: r.status, j: r.j, searchCalls: searchCalls, nanoCalls: nanoCalls });
check('aiTurn clarify carries item + options', r.j.clarify && r.j.clarify.item === 'screws' && r.j.clarify.options.length === 3);

nanoAnswer = JSON.stringify({ say: 'Which?', command: 'clarify', args: { queries: ['screws', 'hammer'], clarify: { item: 'screws', options: ['wood screws', 'drywall screws'] } } });
r = await post('/api/ai/turn', { text: 'screws and a hammer', lang: 'en' });
check('aiTurn multi clarify carries the full list', r.status === 200 && r.j.command === 'clarify' && Array.isArray(r.j.clarify.queries) && r.j.clarify.queries.length === 2 && searchCalls === 0, r.j);

nanoAnswer = JSON.stringify({ say: 'Searching.', command: 'search', args: { query: 'wood screws' } });
r = await post('/api/ai/turn', { text: 'wood screws', lang: 'en' });
check('aiTurn specific wood screws is a search, not a question', r.status === 200 && r.j.command === 'search' && !r.j.clarify, r.j);

// ================= 5. client: the question, the answer, the search =================
let now = 0, timerSeq = 0;
const timers = new Map();
globalThis.setTimeout = (fn, ms) => { const id = ++timerSeq; timers.set(id, { fn: fn, at: now + (ms || 0) }); return id; };
globalThis.clearTimeout = (id) => { timers.delete(id); };
async function advance(ms) {
  const target = now + ms;
  for (;;) {
    let next = null;
    for (const t of timers.values()) if (t.at <= target && (!next || t.at < next.at)) next = t;
    if (!next) break;
    timers.delete([...timers.keys()].find(function (k) { return timers.get(k) === next; }));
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

let T, NATIVE, S, spoken, sentBodies, answer;
function freshPage() {
  now = 0; timerSeq = 0; timers.clear();
  const store = {};
  globalThis.localStorage = { getItem: function (k) { return (k in store ? store[k] : null); }, setItem: function (k, v) { store[k] = String(v); } };
  const body = { classList: { add: function () {}, remove: function () {}, contains: function () { return false; } } };
  globalThis.document = {
    readyState: 'complete',
    getElementById: function (id) { return (id === 'talkLabel' ? { textContent: '' } : id === 'heard' ? { textContent: '' } : id === 'turnSec' ? { querySelectorAll: function () { return []; } } : null); },
    body: body,
    documentElement: { getAttribute: function () { return 'en'; } },
    addEventListener: function () {},
  };
  spoken = []; sentBodies = [];
  class FakeUtterance { constructor(t) { this.text = t; this.lang = ''; this.voice = null; } }
  globalThis.SpeechSynthesisUtterance = FakeUtterance;
  globalThis.speechSynthesis = { getVoices: function () { return []; }, get speaking() { return false; }, speak: function (u) { if (u.text !== '.' && u.text !== 'Ready') spoken.push(u.text); }, cancel: function () {} };
  globalThis.BAIN_I18N = { speech: function () { return 'en-US'; }, lang: function () { return 'en'; }, t: function (k) { return k; } };
  S = { lang: 'en', results: [], shown: 0 };
  globalThis.BAIN_APP = { S: S, status: function () {}, announce: function () {}, render: function () {} };
  globalThis.BAIN_AI = { active: function () { return false; }, ui: function () {}, toggle: function () {}, sayLine: function () {} };
  globalThis.AIN_SHOW = { current: function () { return null; } };
  globalThis.BAIN_INTENT = { noise: function () { return false; }, quick: function () { return null; }, speed: function () { return null; } };
  globalThis.BAIN_AWAKE = { on: function () {}, poke: function () {}, state: function () { return ({ want: false, held: false, how: '', video: false }); } };
  const nativeHandler = { postMessage: function (m) { if (m && m.action === 'speak' && m.text) spoken.push(m.text); } };
  globalThis.webkit = { messageHandlers: { ainActive: { postMessage: function () {} }, get ainNativeListen() { return nativeHandler; } } };
  globalThis.fetch = function (url, opts) {
    try { sentBodies.push(JSON.parse((opts && opts.body) || '{}')); } catch (e) { sentBodies.push(null); }
    return Promise.resolve({ json: function () { return Promise.resolve(answer); } });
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
  NATIVE.onResult({ text: text, isFinal: true, engine: 'speech-analyzer' });
  await flush();
}
async function sayTurn(text) {
  NATIVE.onResult({ text: text, isFinal: true, engine: 'speech-analyzer' });
  await flush();
}
const CLARIFY_ANSWER = {
  say: 'What kind of screws — wood screws, drywall screws, or machine screws?',
  command: 'clarify',
  clarify: { item: 'screws', options: ['wood screws', 'drywall screws', 'machine screws'] },
  idle_s: 18,
};
const SEARCH_ANSWER = {
  say: 'Found 4 results for wood screws. 1. Wood Screws, $9.99 at Home Depot.',
  command: 'search',
  search: { query: 'wood screws', total: 4, partial: false, products: [{ title: 'Wood Screws', price_text: '$9.99', store: 'Home Depot' }] },
  idle_s: 18,
};

// ---- 5a. vague screws asks, "wood" searches wood screws ----
freshPage();
answer = CLARIFY_ANSWER;
await startTurn('screws');
check('phone speaks the type question', spoken.some(function (s) { return s.indexOf('What kind of screws') !== -1 && s.indexOf('wood screws') !== -1; }), spoken);
check('phone holds the pending question', !!T._pendingClarify() && T._pendingClarify().item === 'screws' && T._pendingClarify().options.length === 3);
answer = SEARCH_ANSWER;
await sayTurn('wood');
check('"wood" searches wood screws', sentBodies.length === 2 && sentBodies[1] && sentBodies[1].text === 'wood screws', sentBodies);
check('question is cleared after the answer', !T._pendingClarify());

// ---- 5b. ordinal + any + never mind + fresh request ----
freshPage();
answer = CLARIFY_ANSWER;
await startTurn('screws');
answer = SEARCH_ANSWER;
await sayTurn('the second one');
check('"the second one" searches drywall screws', sentBodies.length === 2 && sentBodies[1] && sentBodies[1].text === 'drywall screws', sentBodies);

freshPage();
answer = CLARIFY_ANSWER;
await startTurn('screws');
answer = SEARCH_ANSWER;
await sayTurn('any');
check('"any" searches the broad item', sentBodies.length === 2 && sentBodies[1] && sentBodies[1].text === 'screws', sentBodies);

freshPage();
answer = CLARIFY_ANSWER;
await startTurn('screws');
await sayTurn('never mind');
check('"never mind" drops the question and searches nothing', sentBodies.length === 1 && spoken.some(function (s) { return s.indexOf('forget that') !== -1; }), { sent: sentBodies.length, spoken: spoken });

freshPage();
answer = CLARIFY_ANSWER;
await startTurn('screws');
answer = SEARCH_ANSWER;
await sayTurn('red shoes');
check('a fresh request drops the question and searches it', sentBodies.length === 2 && sentBodies[1] && sentBodies[1].text === 'red shoes' && !T._pendingClarify(), sentBodies);

// ---- 5c. multi-item: only the vague item is replaced ----
freshPage();
answer = {
  say: 'What kind of screws — wood screws, drywall screws, or machine screws?',
  command: 'clarify',
  clarify: { item: 'screws', options: ['wood screws', 'drywall screws', 'machine screws'], queries: ['screws', 'hammer'] },
  idle_s: 18,
};
await startTurn('screws and a hammer');
answer = SEARCH_ANSWER;
await sayTurn('drywall');
check('multi: "drywall" replaces only the vague item', sentBodies.length === 2 && sentBodies[1] && sentBodies[1].text === 'drywall screws, hammer', sentBodies);

// ---- 5d. unclear short answer is asked once more, then falls through ----
freshPage();
answer = {
  say: 'What kind of drywall — half inch drywall, or 5/8 inch drywall?',
  command: 'clarify',
  clarify: { item: 'drywall', options: ['half inch drywall', '5/8 inch drywall'] },
  idle_s: 18,
};
await startTurn('drywall');
await sayTurn('inch');
check('unclear "inch" re-asks the question, no search yet', sentBodies.length === 1 && spoken.filter(function (s) { return s.indexOf('What kind of drywall') !== -1; }).length === 2, { sent: sentBodies.length, spoken: spoken });
answer = SEARCH_ANSWER;
await sayTurn('inch');
check('second unclear answer falls through as a fresh request', sentBodies.length === 2 && sentBodies[1] && sentBodies[1].text === 'inch', sentBodies);

// ---- 5d2. an answer sharing nothing with the question is a fresh request at once ----
freshPage();
answer = CLARIFY_ANSWER;
await startTurn('screws');
answer = SEARCH_ANSWER;
await sayTurn('inch');
check('"inch" to a screws question shares no word — fresh request, no re-ask', sentBodies.length === 2 && sentBodies[1] && sentBodies[1].text === 'inch' && spoken.filter(function (s) { return s.indexOf('What kind of screws') !== -1; }).length === 1, { sent: sentBodies.length, spoken: spoken });

// ---- 5e. the resolver, unit level ----
const CL = { item: 'screws', options: ['wood screws', 'drywall screws', 'machine screws'] };
check('resolver: "wood" -> wood screws', T._resolveClarify('wood', CL).resolved === 'wood screws');
check('resolver: "machine screws" -> machine screws', T._resolveClarify('machine screws', CL).resolved === 'machine screws');
check('resolver: "the third one" -> machine screws', T._resolveClarify('the third one', CL).resolved === 'machine screws');
check('resolver: "all" -> broad screws', T._resolveClarify('all', CL).resolved === 'screws');
check('resolver: "never mind" cancels', T._resolveClarify('never mind', CL).cancel === true);
check('resolver: "red shoes" is a fresh request', T._resolveClarify('red shoes', CL).resolved === null && !T._resolveClarify('red shoes', CL).reask);
check('resolver: "inch" asks again', T._resolveClarify('inch', { item: 'drywall', options: ['half inch drywall', '5/8 inch drywall'] }).reask === true);
check('resolver: "half inch" picks half inch drywall', T._resolveClarify('half inch', { item: 'drywall', options: ['half inch drywall', '5/8 inch drywall'] }).resolved === 'half inch drywall');
check('resolver: "5/8" picks 5/8 inch drywall', T._resolveClarify('5/8', { item: 'drywall', options: ['half inch drywall', '5/8 inch drywall'] }).resolved === '5/8 inch drywall');
check('resolver: multi replaces one item', T._resolveClarify('kitchen', { item: 'faucets', options: ['kitchen faucet', 'bathroom faucet'], queries: ['faucets', 'screws'] }).resolved === 'kitchen faucet, screws');
check('handleTurn carries a clarify answer', (function () { const d = T.handleTurn(CLARIFY_ANSWER); return d.clarify && d.clarify.item === 'screws' && d.speak.indexOf('What kind of screws') === 0; })());

console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
