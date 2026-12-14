// Turn-by-turn voice: build 111 follow-up — spoken acknowledgment while
// the answer is on its way. Tests ain-shop-shared/web/turntalk.js with a
// stubbed native bridge and a controllable fetch. NO live searches, NO
// network, NO Cloudflare. A fake clock drives the 1 s ack timer, so the
// whole file runs in under a second of real time.
// Covers: (1) a slow answer gets one short ack after 1 s ("Looking for
// drywall.") and the answer still speaks after it; (2) a fast answer
// (under 1 s) never triggers the ack; (3) a failed search still acks,
// then says the search didn't work, and the ack never fires twice;
// (4) a non-English language uses the translated "Searching stores…"
// line instead of the English words; (5) a long heard query is trimmed
// to 40 characters in the ack.
// Run: node tests/test-turntalk-ack.mjs
import fs from 'fs';
import { fileURLToPath } from 'url';
import path from 'path';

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

// ---- fake clock (turntalk's setTimeout/clearTimeout all go through here) ----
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

let T, NATIVE;
let statusLog, classSet, body;
let speaking, spoken;
let nativePosts, bridgeOn;
let fetchResolve, fetchReject, fetchCalls;

const ANSWER = { say: 'I found 3 drywall panels, cheapest 16 dollars 68.', command: 'search', search: { products: [], total: 3, query: 'drywall' }, idle_s: 18 };

function freshPage() {
  now = 0; timerSeq = 0; timers.clear();
  const store = {};
  globalThis.localStorage = {
    getItem: (k) => (k in store ? store[k] : null),
    setItem: (k, v) => { store[k] = String(v); },
  };
  statusLog = [];
  classSet = new Set();
  body = {
    classList: {
      add: (c) => { classSet.add(c); },
      remove: (c) => { classSet.delete(c); },
      contains: (c) => classSet.has(c),
    },
  };
  globalThis.document = {
    readyState: 'complete',
    getElementById: (id) => (id === 'talkLabel' ? { textContent: '' } : id === 'heard' ? { textContent: '' } : id === 'turnSec' ? { querySelectorAll: () => [] } : null),
    body,
    documentElement: { getAttribute: () => 'en' },
    addEventListener: () => {},
  };
  speaking = false; spoken = [];
  class FakeUtterance { constructor(t) { this.text = t; this.lang = ''; this.voice = null; } }
  globalThis.SpeechSynthesisUtterance = FakeUtterance;
  globalThis.speechSynthesis = {
    getVoices: () => [],
    get speaking() { return speaking; },
    speak: (u) => { if (u.text !== '.' && u.text !== 'Ready') { speaking = true; spoken.push(u.text); } },
    cancel: () => { speaking = false; },
  };
  globalThis.BAIN_I18N = { speech: () => 'en-US', lang: () => 'en', t: (k) => k };
  globalThis.BAIN_APP = {
    S: { lang: 'en', results: [], shown: 0 },
    status: (t) => { statusLog.push(t); }, announce: () => {}, render: () => {},
  };
  globalThis.BAIN_AI = {
    active: () => false, ui: () => {}, toggle: () => {}, sayLine: () => {},
  };
  globalThis.AIN_SHOW = { current: () => null };
  globalThis.BAIN_INTENT = { noise: () => false, quick: () => null, speed: () => null };
  globalThis.BAIN_AWAKE = { on: () => {}, poke: () => {}, state: () => ({ want: false, held: false, how: '', video: false }) };
  nativePosts = []; bridgeOn = true;
  const nativeHandler = { postMessage: (m) => { nativePosts.push(m); if (m && m.action === 'speak') spoken.push(m.text); } };  // build 117: answers/acks spoken natively
  globalThis.webkit = {
    messageHandlers: {
      ainActive: { postMessage: () => {} },
      get ainNativeListen() { return bridgeOn ? nativeHandler : null; },
    },
  };
  fetchCalls = 0; fetchResolve = null; fetchReject = null;
  globalThis.fetch = (url, opts) => {
    fetchCalls++;
    return new Promise((res, rej) => {
      fetchResolve = () => res({ json: () => Promise.resolve(ANSWER) });
      fetchReject = () => rej(new Error('down'));
    });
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

// ---- 1. slow answer: one ack after 1 s, answer still speaks ----
freshPage();
await startTurn('drywall');
check('slow search sends the turn', fetchCalls === 1);
await advance(999);
check('no ack before 1 s', !spoken.some((s) => s.indexOf('Looking for') === 0));
await advance(1);
check('ack speaks after 1 s of waiting', spoken.some((s) => s === 'Looking for drywall.'));
await advance(1000);
check('ack fires only once while waiting', spoken.filter((s) => s === 'Looking for drywall.').length === 1);
fetchResolve();
await flush();
check('answer speaks after the ack', spoken.some((s) => s.indexOf('I found 3 drywall') === 0));
await advance(3000);
check('no second ack after the answer', spoken.filter((s) => s === 'Looking for drywall.').length === 1);

// ---- 2. fast answer: no ack at all ----
freshPage();
await startTurn('drywall');
fetchResolve();
await flush();
await advance(2000);
check('fast answer never triggers the ack', !spoken.some((s) => s.indexOf('Looking for') === 0));
check('fast answer still speaks', spoken.some((s) => s.indexOf('I found 3 drywall') === 0));

// ---- 3. failed search: ack, then the error line, ack never twice ----
freshPage();
await startTurn('drywall');
await advance(1000);
check('failed search still acks while waiting', spoken.some((s) => s === 'Looking for drywall.'));
fetchReject();
await flush();
await advance(2000);
check('failed search says it did not work', spoken.some((s) => s.indexOf("didn't work") !== -1));
check('failed search acks only once', spoken.filter((s) => s === 'Looking for drywall.').length === 1);

// ---- 4. non-English: translated line, not English words ----
freshPage();
globalThis.BAIN_I18N = { speech: () => 'he-IL', lang: () => 'he', t: (k) => (k === 'searching' ? 'מחפש בחנויות…' : k) };
await startTurn('drywall');
await advance(1000);
check('Hebrew turn uses the translated line', spoken.some((s) => s === 'מחפש בחנויות…'));
check('Hebrew turn says no English ack', !spoken.some((s) => s.indexOf('Looking for') === 0));

// ---- 5. long query is trimmed in the ack ----
freshPage();
await startTurn('drywall panels for the garage wall that need to be fire resistant');
await advance(1000);
const ack = spoken.find((s) => s.indexOf('Looking for') === 0);
check('long query ack is one short line', !!ack && ack.length <= 'Looking for '.length + 40 + 1, ack);
check('long query ack keeps the start of the words', !!ack && ack.indexOf('drywall panels for the garage wall') !== -1);

console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
