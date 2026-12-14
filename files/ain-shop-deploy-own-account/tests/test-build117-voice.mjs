// Build 117: fragment-aware endpointing, echo guard, one voice,
// repeat-back on garbled finals, longer turn-start backoff
// (Dec 14 test: sentences chopped into pieces, two voices answering
// back-and-forth, she answered her own echo).
// Covers: fragment not complete, echo final dropped, no re-listen
// during answer (+300 ms), one-voice routing (answers/acks native,
// never WebKit), repeat-back on garbled final only (yes / correction
// merge / clear request untouched), barge-in over a native answer,
// handover log, Swift thresholds/retries (source).
// Run: node tests/test-build117-voice.mjs
import fs from 'fs';
import { fileURLToPath } from 'url';
import path from 'path';

const dir = path.dirname(fileURLToPath(import.meta.url));
const webDir = path.join(dir, '..', '..', 'ain-shop-shared', 'web');
const convoSrc = fs.readFileSync(path.join(webDir, 'conversation.js'), 'utf8');
const beepsSrc = fs.readFileSync(path.join(webDir, 'beeps.js'), 'utf8');
const turnSrc = fs.readFileSync(path.join(webDir, 'turntalk.js'), 'utf8');
const swiftSrc = fs.readFileSync(path.join(dir, '..', '..', 'ain-shop-ios-wrapper', 'AINShop', 'WebView.swift'), 'utf8');
const pbxSrc = fs.readFileSync(path.join(dir, '..', '..', 'ain-shop-ios-wrapper', 'AINShop', 'AINShop.xcodeproj', 'project.pbxproj'), 'utf8');

let pass = 0, fail = 0;
function check(name, cond, extra) {
  if (cond) { pass++; console.log('PASS ' + name); }
  else { fail++; console.log('FAIL ' + name + (extra ? ' — ' + extra : '')); }
}

// ---- fake clock (same shape as test-speculative-search) ----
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

let T, NATIVE, spoken, webSpoken, nativePosts, fetchLog, turnResponder;
const TURN_OK = { say: 'I found 5 red shoes for you at Walmart.', command: 'search', search: { products: [], total: 5, query: 'red shoes' }, idle_s: 18 };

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
  spoken = []; webSpoken = [];
  class FakeUtterance { constructor(t) { this.text = t; this.lang = ''; this.voice = null; } }
  globalThis.SpeechSynthesisUtterance = FakeUtterance;
  globalThis.speechSynthesis = {
    getVoices: () => [], speaking: false,
    speak: (u) => { if (u.text !== '.' && u.text !== 'Ready') webSpoken.push(u.text); },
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
    ainNativeListen: { postMessage: (m) => { nativePosts.push(m); if (m && m.action === 'speak') spoken.push(m.text); } },
  } };
  fetchLog = [];
  turnResponder = () => TURN_OK;
  globalThis.fetch = (url, opts) => {
    const body = JSON.parse(opts.body);
    fetchLog.push({ url, body });
    const j = url === '/api/ai/turn' ? turnResponder(body) : { products: [], total: 0, speculative: true, miss: true, cents: 0 };
    return Promise.resolve({ json: () => Promise.resolve(j) });
  };
  eval(beepsSrc); eval(convoSrc); eval(turnSrc);
  T = globalThis.BAIN_TURNTALK;
  NATIVE = globalThis.BAIN_NATIVE_LISTEN;
}
function turnCalls() { return fetchLog.filter((f) => f.url === '/api/ai/turn'); }
function startPosts() { return nativePosts.filter((m) => m.action === 'start'); }
function endNativeSpeech() {
  const m = [...nativePosts].reverse().find((x) => x.action === 'speak');
  if (m) NATIVE.onSpeech({ id: m.id, state: 'ended' });
}
async function startListening() {
  NATIVE.onSplashTap();
  NATIVE.onStarted({ engine: 'speech-analyzer' });
  endNativeSpeech();   // greeting finished
  await flush();
}
function final(text) { NATIVE.onResult({ text, isFinal: true, engine: 'speech-analyzer' }); }

// ---- completeness: fragments are not complete ----
freshPage();
check('fragment black skinny incomplete', T._completeness('black skinny') === 'incomplete');
check('fragment skinny incomplete', T._completeness('skinny') === 'incomplete');
check('fragment red incomplete', T._completeness('red') === 'incomplete');
check('noun red shoes complete', T._completeness('red shoes') === 'complete');
check('noun kitchen faucet complete', T._completeness('kitchen faucet') === 'complete');
check('three content words complete', T._completeness('black skinny tie') === 'complete');
check('command yes complete', T._completeness('yes') === 'complete');
check('trailing and still incomplete', T._completeness('red shoes and') === 'incomplete');
check('empty unknown', T._completeness('') === 'unknown');

// ---- repeat-back decision ----
check('repeat-back repeated garble', T._needsRepeatBack('skinny skinny') === true);
check('repeat-back chopped sentence', T._needsRepeatBack('black skinny slim skinny slim') === true);
check('repeat-back fragment no noun', T._needsRepeatBack('black skinny') === true);
check('no repeat-back red shoes', T._needsRepeatBack('red shoes') === false);
check('no repeat-back kitchen faucet', T._needsRepeatBack('kitchen faucet') === false);
check('no repeat-back full request', T._needsRepeatBack('I want red shoes') === false);
check('no repeat-back yes', T._needsRepeatBack('yes') === false);
check('repeat line dedupes', T._repeatLine('skinny skinny') === 'Skinny — right?');

// ---- clear request: one voice, no repeat-back, echo dropped ----
freshPage();
await startListening();
final('red shoes');
await flush();
check('clear request searches at once, no repeat-back', turnCalls().length === 1 && !spoken.some((s) => /right\?$/.test(s)), spoken.join('|'));
check('answer spoken natively (one voice)', nativePosts.some((m) => m.action === 'speak' && /I found 5 red shoes/.test(m.text)));
check('answer never on WebKit voice', webSpoken.length === 0, webSpoken.join('|'));
// her own answer heard back: dropped, no second search
final('I found 5 red shoes for you at Walmart');
await flush();
check('echo final dropped, no self-answer', turnCalls().length === 1);
// a genuine short repeat still searches
endNativeSpeech();
final('red shoes');
await flush();
check('genuine repeat still searches', turnCalls().length === 2);

// ---- no re-listen during answer, restart at end + 300 ms ----
freshPage();
await startListening();
const startsBefore = startPosts().length;
final('red shoes');
await flush();   // answer now speaking natively
NATIVE.onEnded();   // endpoint restart arrives while she speaks
await advance(2000);
check('no re-listen while answer speaking', startPosts().length === startsBefore);
endNativeSpeech();
await advance(299);
check('no re-listen before 300 ms gap', startPosts().length === startsBefore);
await advance(2);
check('re-listen after answer + 300 ms', startPosts().length === startsBefore + 1);

// ---- repeat-back flow: correction merges ----
freshPage();
await startListening();
final('black skinny');
await flush();
check('garbled fragment not searched yet', turnCalls().length === 0);
check('repeat-back question spoken', spoken.some((s) => s === 'Black skinny — right?'), spoken.join('|'));
check('pending repeat held', !!T._pendingRepeat());
endNativeSpeech();
final('tie');
await flush();
check('correction merges and searches', turnCalls().length === 1 && turnCalls()[0].body.text === 'black skinny tie', JSON.stringify(fetchLog));

// ---- repeat-back flow: yes searches the fragment as heard ----
freshPage();
await startListening();
final('skinny skinny');
await flush();
check('repeated garble held for repeat-back', turnCalls().length === 0 && spoken.some((s) => s === 'Skinny — right?'));
endNativeSpeech();
final('yes');
await flush();
check('yes searches as heard', turnCalls().length === 1 && turnCalls()[0].body.text === 'skinny skinny');

// ---- repeat-back flow: no asks again, fresh request replaces ----
freshPage();
await startListening();
final('black skinny');
await flush();
endNativeSpeech();
final('no');
await flush();
check('no clears repeat and asks again', turnCalls().length === 0 && !T._pendingRepeat() && spoken.some((s) => /say it again/.test(s)));
final('kitchen faucet');
await flush();
check('fresh clear request after no searches', turnCalls().length === 1);

// ---- barge-in over a native answer ----
freshPage();
await startListening();
final('red shoes');
await flush();
check('answer speaking natively', T._speakingNow() === true);
final('no the cheaper ones please');
await flush();
check('barge-in stops native answer', nativePosts.some((m) => m.action === 'stopSpeak') && turnCalls().length === 2);

// ---- handover log: toggle uploads native-diag ----
freshPage();
let toggled = 0;
globalThis.BAIN_AI.toggle = () => { toggled++; };
delete globalThis.BAIN_AI._turnWrapped;
// re-eval + re-wrap so origToggle is the counting toggle
eval(turnSrc); T = globalThis.BAIN_TURNTALK; NATIVE = globalThis.BAIN_NATIVE_LISTEN;
T._wrapAI();
NATIVE.onSplashTap();
NATIVE.onStarted({ engine: 'speech-analyzer' });
NATIVE.onError({ code: 'no-listener-available' });
await flush();
endNativeSpeech();   // handover line finished -> toggle
await flush();
check('handover opened live call', toggled >= 1);
check('handover logged to native-diag', fetchLog.some((f) => f.url === '/api/ai/fail' && JSON.stringify(f.body).indexOf('live-call-opened') >= 0), JSON.stringify(fetchLog));

// ---- Swift source guards (Codemagic compiles) ----
check('swift complete-silence 0.9 s', /c == "complete" \? 0\.9 : \(c == "incomplete" \? 2\.5 : 1\.0\)/.test(swiftSrc));
check('swift fragment needs noun/3 words', /content\.count >= 3/.test(swiftSrc) && /nouns\.contains/.test(swiftSrc));
check('swift turn-start retries 500 ms + 1.5 s', /500_000_000/.test(swiftSrc) && /1_500_000_000/.test(swiftSrc) && /turnStartRetry/.test(swiftSrc));
check('swift cap kept 12/15 s', /span >= 12\.0, silence >= 0\.3/.test(swiftSrc) && /span >= 15\.0/.test(swiftSrc));
check('build 120 in both pbxproj spots', (pbxSrc.match(/CURRENT_PROJECT_VERSION = 120/g) || []).length === 2);

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
