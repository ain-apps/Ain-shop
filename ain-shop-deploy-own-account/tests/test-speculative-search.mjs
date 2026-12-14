// Build 116: speculative search on stable partials + completeness
// endpointing + hard turn cap + turn-start retry (Dec 14, user: start
// searching while he speaks, whole picture correctly and faster, turn
// cap so it never listens 45 s again).
// Covers: stable-prefix trigger + debounce, one in flight /
// cancel-replace, max attempts, never speak from speculation,
// speak-only-on-final-match (hint), discard on changed sentence,
// completeness classes, page turn-cap backstop (finish post + progress
// line + fallback final, no double search), server cheap-path-only
// speculative guards (source), Swift endpoint/cap/retry (source).
// Run: node tests/test-speculative-search.mjs
import fs from 'fs';
import { fileURLToPath } from 'url';
import path from 'path';

const dir = path.dirname(fileURLToPath(import.meta.url));
const webDir = path.join(dir, '..', '..', 'ain-shop-shared', 'web');
const convoSrc = fs.readFileSync(path.join(webDir, 'conversation.js'), 'utf8');
const beepsSrc = fs.readFileSync(path.join(webDir, 'beeps.js'), 'utf8');
const turnSrc = fs.readFileSync(path.join(webDir, 'turntalk.js'), 'utf8');
const workerSrc = fs.readFileSync(path.join(webDir, '_worker.js'), 'utf8');
const swiftSrc = fs.readFileSync(path.join(dir, '..', '..', 'ain-shop-ios-wrapper', 'AINShop', 'WebView.swift'), 'utf8');
const pbxSrc = fs.readFileSync(path.join(dir, '..', '..', 'ain-shop-ios-wrapper', 'AINShop', 'AINShop.xcodeproj', 'project.pbxproj'), 'utf8');
const W = await import(path.join(webDir, '_worker.js'));

let pass = 0, fail = 0;
function check(name, cond, extra) {
  if (cond) { pass++; console.log('PASS ' + name); }
  else { fail++; console.log('FAIL ' + name + (extra ? ' — ' + extra : '')); }
}

// ---- fake clock ----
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
async function flush() { for (let i = 0; i < 10; i++) await Promise.resolve(); }

globalThis.window = globalThis;
globalThis.MutationObserver = class { constructor() {} observe() {} disconnect() {} };

let T, NATIVE, spoken, nativePosts, fetchLog, specResponder, turnResponder;
const SPEC_OK = { query: { query: 'red shoes' }, products: [{ name: 'Red Shoe', price: 10, store: 'X' }], total: 5, source: 'feed_index', speculative: true, cents: 0 };
const TURN_OK = { say: 'I found 5 red shoes.', command: 'search', search: { products: [], total: 5, query: 'red shoes' }, idle_s: 18 };

function freshPage() {
  now = 0; timerSeq = 0; timers.clear();
  const store = { 'bain:name': 'Nati' };
  globalThis.localStorage = {
    getItem: (k) => (k in store ? store[k] : null),
    setItem: (k, v) => { store[k] = String(v); },
    removeItem: (k) => { delete store[k]; },
  };
  const classSet = new Set();
  globalThis.document = {
    readyState: 'complete',
    getElementById: (id) => (id === 'talkLabel' ? { textContent: '' } : id === 'heard' ? { textContent: '' } : id === 'turnSec' ? { querySelectorAll: () => [] } : null),
    body: { classList: { add: (c) => classSet.add(c), remove: (c) => classSet.delete(c), contains: (c) => classSet.has(c) } },
    documentElement: { getAttribute: () => 'en' },
    addEventListener: () => {},
  };
  spoken = [];
  class FakeUtterance { constructor(t) { this.text = t; this.lang = ''; this.voice = null; } }
  globalThis.SpeechSynthesisUtterance = FakeUtterance;
  globalThis.speechSynthesis = {
    getVoices: () => [], speaking: false,
    speak: (u) => { if (u.text !== '.' && u.text !== 'Ready') spoken.push(u.text); },
    cancel: () => {},
  };
  globalThis.BAIN_I18N = { speech: () => 'en-US', lang: () => 'en', t: (k) => k };
  globalThis.BAIN_APP = { S: { lang: 'en', results: [], shown: 0 }, status: () => {}, announce: () => {}, render: () => {} };
  globalThis.BAIN_AI = { active: () => false, ui: () => {}, toggle: () => {}, sayLine: () => {} };
  globalThis.AIN_SHOW = { current: () => null };
  globalThis.BAIN_INTENT = { noise: () => false, quick: () => null, speed: () => null };
  globalThis.BAIN_AWAKE = { on: () => {}, poke: () => {}, state: () => ({ want: false, held: false, how: '', video: false }) };
  nativePosts = [];
  globalThis.webkit = { messageHandlers: {
    ainActive: { postMessage: () => {} },
    ainNativeListen: { postMessage: (m) => { nativePosts.push(m); if (m && m.action === 'speak') spoken.push(m.text); } },  // build 117 one voice
  } };
  fetchLog = [];
  specResponder = () => SPEC_OK;
  turnResponder = () => TURN_OK;
  globalThis.fetch = (url, opts) => {
    const body = JSON.parse(opts.body);
    fetchLog.push({ url, body });
    const j = url === '/api/shop/search' ? specResponder(body) : turnResponder(body);
    return Promise.resolve({ json: () => Promise.resolve(j) });
  };
  eval(beepsSrc); eval(convoSrc); eval(turnSrc);
  T = globalThis.BAIN_TURNTALK;
  NATIVE = globalThis.BAIN_NATIVE_LISTEN;
}
function specCalls() { return fetchLog.filter((f) => f.url === '/api/shop/search'); }
function turnCalls() { return fetchLog.filter((f) => f.url === '/api/ai/turn'); }
async function startListening() {
  NATIVE.onSplashTap();
  NATIVE.onStarted({ engine: 'speech-analyzer' });
  await flush();
}
function partial(text) { NATIVE.onResult({ text, isFinal: false, engine: 'speech-analyzer' }); }
function final(text) { NATIVE.onResult({ text, isFinal: true, engine: 'speech-analyzer' }); }

// ---- pure helpers ----
freshPage();
check('clean strips wrapper', T._specCleanQuery('I want red shoes') === 'red shoes');
check('clean strips find me', T._specCleanQuery('find me a red dress') === 'red dress');
check('stable prefix is common words', T._specStablePrefix('I want red', 'I want red shoes') === 'i want red');
check('stable prefix stops at change', T._specStablePrefix('red shoes size', 'red boots size') === 'red');
check('match exact content', T._specMatch('I want red shoes', 'red shoes') === true);
check('match rejects added size', T._specMatch('red shoes size ten', 'red shoes') === false);
check('match rejects different product', T._specMatch('blue boots', 'red shoes') === false);
check('completeness complete', T._completeness('red shoes') === 'complete');
check('completeness trailing and', T._completeness('red shoes and') === 'incomplete');
check('completeness trailing for', T._completeness('shoes for') === 'incomplete');
check('completeness trailing size', T._completeness('shoes size') === 'incomplete');
check('completeness empty unknown', T._completeness('') === 'unknown');
check('worker specMatchQuery order-free', W.specMatchQuery('shoes red', 'red shoes') === true);
check('worker specMatchQuery rejects extra', W.specMatchQuery('red shoes ten', 'red shoes') === false);

// ---- stable partial triggers after debounce, held silently ----
freshPage();
await startListening();
partial('I want');
partial('I want red');
await advance(1000);
check('no speculation before 2 content words stable', specCalls().length === 0);
partial('I want red shoes');
partial('I want red shoes please');   // stable prefix now covers "red shoes"
await advance(299);
check('debounce holds speculation', specCalls().length === 0);
await advance(2);
await flush();
check('stable partial fired one speculative search', specCalls().length === 1, JSON.stringify(fetchLog));
check('speculative body flagged + cleaned query', specCalls()[0].body.speculative === true && specCalls()[0].body.query === 'red shoes');
check('nothing spoken from speculation', !spoken.some((s) => /found|red shoe/i.test(s)), spoken.join('|'));
check('held result ready', T._specState().outcome === 'ready');

// ---- final match sends hint, answer speaks once ----
final('I want red shoes');
await flush();
check('final turn sent once', turnCalls().length === 1);
check('hint rides on exact match', turnCalls()[0].body.speculative_query === 'red shoes');
check('outcome hit', T._specState().outcome === 'hit');
check('answer spoken from final turn', spoken.some((s) => s.indexOf('I found 5 red shoes') === 0), spoken.join('|'));

// ---- changed sentence discards, no hint ----
freshPage();
await startListening();
partial('I want red shoes');
partial('I want red shoes please');
await advance(400); await flush();
check('speculation fired for red shoes', specCalls().length === 1);
final('I want blue boots');
await flush();
check('changed final gets no hint', turnCalls().length === 1 && !turnCalls()[0].body.speculative_query);
check('outcome discard on changed sentence', T._specState().outcome === 'discard');

// ---- superset final (size added) re-searches, no hint ----
freshPage();
await startListening();
partial('red shoes');
partial('red shoes please');
await advance(400); await flush();
final('red shoes size ten');
await flush();
check('superset final gets no hint', turnCalls().length === 1 && !turnCalls()[0].body.speculative_query);

// ---- cancel/replace: new stable prefix replaces in-flight ----
freshPage();
await startListening();
let releaseFirst;
specResponder = (body) => body.query === 'red shoes'
  ? new Promise((r) => { releaseFirst = () => r(SPEC_OK); })
  : { products: [{ name: 'Blue Boot' }], total: 2, speculative: true };
globalThis.fetch = (url, opts) => {
  const body = JSON.parse(opts.body);
  fetchLog.push({ url, body });
  if (url === '/api/shop/search') {
    const j = specResponder(body);
    return Promise.resolve(j).then((v) => ({ json: () => Promise.resolve(v) }));
  }
  return Promise.resolve({ json: () => Promise.resolve(TURN_OK) });
};
partial('red shoes');
partial('red shoes please');
await advance(400); await flush();
check('first speculation in flight', specCalls().length === 1);
partial('blue boots');
partial('blue boots please');
await advance(400); await flush();
check('material change fired replacement', specCalls().length === 2 && specCalls()[1].body.query === 'blue boots');
releaseFirst();
await flush();
check('stale answer ignored, replacement held', T._specState().result && T._specState().result.query === 'blue boots');

// ---- max attempts per turn ----
freshPage();
await startListening();
for (const q of ['red shoes', 'blue boots', 'green hats', 'black coats', 'white shirts']) {
  partial(q);
  partial(q + ' please');
  await advance(400); await flush();
}
check('speculative attempts capped at 3', specCalls().length === 3, 'calls=' + specCalls().length);

// ---- speculative miss: final searches normally, no hint ----
freshPage();
specResponder = () => ({ products: [], total: 0, speculative: true, miss: true, cents: 0 });
await startListening();
partial('red shoes');
partial('red shoes please');
await advance(400); await flush();
check('miss recorded', T._specState().outcome === 'miss');
final('red shoes');
await flush();
check('miss final has no hint', turnCalls().length === 1 && !turnCalls()[0].body.speculative_query);

// ---- hard turn cap backstop: 12 s partials, no final ----
freshPage();
await startListening();
partial('red shoes for my son');
await advance(11999);
check('cap does not fire before 12 s', !nativePosts.some((m) => m.action === 'finish'));
await advance(2);
check('cap posts finish to wrapper', nativePosts.some((m) => m.action === 'finish'));
check('cap speaks progress line', spoken.some((s) => s.indexOf('Looking for') === 0), spoken.join('|'));
await advance(2000); await flush();
check('cap fallback runs the turn on heard words', turnCalls().length === 1 && /red shoes/.test(turnCalls()[0].body.text), JSON.stringify(fetchLog) + ' spoken=' + spoken.join('|'));
final('red shoes for my son');
await flush();
check('late native final does not search twice', turnCalls().length === 1);

// ---- server guards (source) ----
check('server speculative flag read', /const speculative = b\.speculative === true/.test(workerSrc));
check('server speculation skips popularity', /debug \|\| fresh \|\| speculative/.test(workerSrc));
// Build 120 chunk C: the thin-index web leg bumps the same caps, but
// its gate excludes speculation, and the speculative miss still sits
// before the live path's caps — speculation itself never bumps.
check('server speculative miss before caps', workerSrc.indexOf("if (speculative) {\n    // Build 116: cheap paths") > 0 &&
  /rich\.thin && !speculative && !fresh/.test(workerSrc) &&
  workerSrc.indexOf("if (speculative) {\n    // Build 116: cheap paths") < workerSrc.indexOf("bump(env, `srch:", workerSrc.indexOf("if (speculative) {\n    // Build 116: cheap paths")));
check('server hint counted hit/miss', /spec_hit/.test(workerSrc) && /spec_miss/.test(workerSrc));
check('server speculative month-memory no recheck', /speculative && !debug/.test(workerSrc) && /!fresh && !debug && !speculative/.test(workerSrc));

// ---- Swift endpoint/cap/retry (source; Codemagic compiles) ----
check('swift completeness thresholds 0.9/2.5/1.0 (build 117)', /c == "complete" \? 0\.9 : \(c == "incomplete" \? 2\.5 : 1\.0\)/.test(swiftSrc));
check('swift cap 12 s micro-pause + 15 s hard', /span >= 12\.0, silence >= 0\.3/.test(swiftSrc) && /span >= 15\.0/.test(swiftSrc));
check('swift turn-start retry 500 ms', /turnStartRetry/.test(swiftSrc) && /Task\.sleep\(nanoseconds: 500_000_000\)/.test(swiftSrc));
check('swift finish action wired', /case "finish":/.test(swiftSrc) && /func finishTurn\(\)/.test(swiftSrc));
check('swift diag endpointReason, no transcript upload', /endpointReason/.test(swiftSrc) && !/f\["lastPartialText"\]/.test(swiftSrc));
check('build 121 in both pbxproj spots', (pbxSrc.match(/CURRENT_PROJECT_VERSION = 121/g) || []).length === 2);

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
