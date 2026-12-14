// Turn-by-turn voice: build 110 pause/beep fix.
// Tests ain-shop-shared/web/turntalk.js (+ beeps.js) with a stubbed
// native bridge and stubbed web recognition. NO live searches, NO
// network, NO Cloudflare. A fake clock drives the 10 s watchdog, the
// 18 s idle timer and the 1.5 s live-call fallback, so the whole file
// runs in under a second of real time.
// Covers: (1) tap beeps/labels nothing before mic-live; (2) onStarted
// beeps + labels + re-arms the watchdog (a slow start still gets a
// full 10 s of listening after mic-live); (3) the watchdog still hands
// over when mic-live never comes; (4) one tap while she talks stops
// her AND starts listening (native: no low beep, ai-on stays on;
// session-off + speaking: starts listening); (5) tap while listening
// and she is NOT talking still stops the session; (6) auto-listen is
// silent; (7) a session that ends before mic-live does not swallow the
// next start's beep; (8) native start posts no wakeStop, web start
// does. Also covers the wake word / auto-listen path (no separate
// wake harness exists in this repo) and the warmLocale post on bind
// and on language change.
// Run: node tests/test-turntalk-pausebeep.mjs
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
async function flush() { for (let i = 0; i < 6; i++) await Promise.resolve(); }
const tick = (ms) => advance(ms || 50);

globalThis.window = globalThis;
const observers = [];
globalThis.MutationObserver = class { constructor(cb) { this.cb = cb; observers.push(this); } observe() {} disconnect() {} };

let T, AI, NATIVE;
let store, talkLabel, heardEl, statusLog, classSet, body;
let speaking, cancels, spoken;
let recInstance, recStarts;
let inCall, origToggleCalls;
let nativePosts, bridgeOn;
let langAttr;

function freshPage() {
  now = 0; timerSeq = 0; timers.clear(); observers.length = 0;
  store = {};
  globalThis.localStorage = {
    getItem: (k) => (k in store ? store[k] : null),
    setItem: (k, v) => { store[k] = String(v); },
  };
  talkLabel = { textContent: '' };
  heardEl = { textContent: '' };
  statusLog = [];
  classSet = new Set();
  body = {
    classList: {
      add: (c) => { if (!classSet.has(c)) { classSet.add(c); beepSync(); } },
      remove: (c) => { if (classSet.has(c)) { classSet.delete(c); beepSync(); } },
      contains: (c) => classSet.has(c),
    },
  };
  function beepSync() {
    try { const B = globalThis.BAIN_BEEPS; if (B) B._stateChange(classSet.has('ai-on')); } catch (e) {}
  }
  const listeners = {};
  langAttr = 'en';
  globalThis.document = {
    readyState: 'complete',
    // turnSec exists on the real page (the Settings dialog): without
    // it bindSettings() returns early and the language observer that
    // posts warmLocale is never created.
    getElementById: (id) => (id === 'talkLabel' ? talkLabel : id === 'heard' ? heardEl : id === 'turnSec' ? { querySelectorAll: () => [] } : null),
    body,
    documentElement: { getAttribute: () => langAttr },
    addEventListener: (type, fn) => { (listeners[type] = listeners[type] || []).push(fn); },
  };
  speaking = false; cancels = 0; spoken = [];
  class FakeUtterance { constructor(t) { this.text = t; this.lang = ''; this.voice = null; } }
  globalThis.SpeechSynthesisUtterance = FakeUtterance;
  globalThis.speechSynthesis = {
    getVoices: () => [],
    get speaking() { return speaking; },
    // The volume-0 "Ready" prime is silent — it never counts as talking.
    speak: (u) => { if (u.text !== '.' && u.text !== 'Ready') { speaking = true; spoken.push(u.text); } },
    cancel: () => { speaking = false; cancels++; },
  };
  recInstance = null; recStarts = 0;
  class FakeRec {
    constructor() { recInstance = this; this.started = false; }
    start() { this.started = true; recStarts++; }
    stop() { this.started = false; }
    fire(text, isFinal) {
      if (!this.onresult) return;
      this.onresult({ resultIndex: 0, results: [{ isFinal: !!isFinal, 0: { transcript: text } }] });
    }
  }
  globalThis.SpeechRecognition = FakeRec;
  globalThis.webkitSpeechRecognition = undefined;
  globalThis.BAIN_I18N = { speech: () => 'en-US', lang: () => 'en' };
  globalThis.BAIN_APP = {
    S: { lang: 'en', results: [], shown: 0 },
    status: (t) => { statusLog.push(t); }, announce: () => {}, render: () => {},
  };
  inCall = false; origToggleCalls = 0;
  globalThis.BAIN_AI = {
    active: () => inCall,
    ui: () => {},
    toggle: () => { origToggleCalls++; },
    sayLine: () => {},
  };
  globalThis.AIN_SHOW = { current: () => null };
  globalThis.BAIN_INTENT = { noise: () => false, quick: () => null, speed: () => null };
  globalThis.BAIN_AWAKE = {
    on: () => {}, poke: () => {},
    state: () => ({ want: false, held: false, how: '', video: false }),
  };
  nativePosts = []; bridgeOn = true;
  const nativeHandler = { postMessage: (m) => { nativePosts.push(m); } };
  globalThis.webkit = {
    messageHandlers: {
      ainActive: { postMessage: () => {} },
      get ainNativeListen() { return bridgeOn ? nativeHandler : null; },
    },
  };
  const LONG_ANSWER = 'I found 12 running shoes for you at Walmart and Target';
  globalThis.fetch = (url, opts) => Promise.resolve({
    json: () => Promise.resolve({ say: LONG_ANSWER, command: 'search', search: { products: [], total: 0, query: 'running shoes' }, idle_s: 18 }),
  });
  eval(beepsSrc);
  globalThis.BAIN_BEEPS._stateChange(false);
  globalThis.BAIN_BEEPS.played.length = 0;
  eval(convoSrc);
  eval(turnSrc);
  T = globalThis.BAIN_TURNTALK;
  AI = globalThis.BAIN_AI;
  NATIVE = globalThis.BAIN_NATIVE_LISTEN;
}
const posts = (action) => nativePosts.filter((p) => p && p.action === action).length;
// Build 115: system lines (greeting/nudge/handover) are spoken natively
// through the wrapper, not WebKit TTS — they arrive as speak posts.
const saidSystem = (sub) => nativePosts.some((p) => p && p.action === 'speak' && String(p.text).includes(sub)) || spoken.some((x) => x.includes(sub));
const lastSpeakPost = () => [...nativePosts].reverse().find((p) => p && p.action === 'speak');
const beeps = (freq) => globalThis.BAIN_BEEPS.played.filter((p) => p.freq === freq).length;
const aiOn = () => classSet.has('ai-on');
const lastStatus = () => statusLog[statusLog.length - 1];

// ---- 1. tap beeps/labels nothing before mic-live (native path) ----
freshPage();
check('bind posts warmLocale for the app language', posts('warmLocale') >= 1 && nativePosts.find((p) => p.action === 'warmLocale').locale === 'en');
AI.toggle();
check('tap starts a session', T.active() === true);
check('tap does NOT add ai-on before mic-live', !aiOn());
check('tap does NOT beep before mic-live', globalThis.BAIN_BEEPS.played.length === 0);
check('tap does NOT set the Listening label before mic-live', talkLabel.textContent !== 'Listening… tap to stop');
check('tap says Getting ready… on screen', lastStatus() === 'Getting ready…');

// ---- 2. onStarted beeps + labels + re-arms the watchdog ----
await advance(6000);   // a slow start: 6 s pass with the mic still not live
check('slow start: no handover before mic-live', T.active() === true && origToggleCalls === 0);
check('slow start: still no beep after 6 s', globalThis.BAIN_BEEPS.played.length === 0);
NATIVE.onStarted({ engine: 'speech-analyzer' });
check('onStarted adds ai-on (high beep)', aiOn() && beeps(880) === 1);
check('onStarted sets the Listening label', talkLabel.textContent === 'Listening… tap to stop');
check('onStarted says Listening…', lastStatus() === 'Listening…');
await advance(9000);   // 15 s after the tap, 9 s after mic-live: past the tap-time deadline
check('slow start still gets a full 10 s after mic-live', T.active() === true && origToggleCalls === 0);
await advance(2000);   // 11 s after mic-live: the re-armed watchdog fires
check('re-armed watchdog hands over after 10 s of real listening', T.active() === false && saidSystem('live voice call'));
// Build 115: the toggle waits for the native handover line to END —
// it must not fire while she is still saying it (the swallowed line).
await advance(2000);
check('handover toggle waits while the line is still speaking', origToggleCalls === 0);
NATIVE.onSpeech({ id: lastSpeakPost().id, state: 'ended' });
check('handover calls the live-call toggle when the line ends', origToggleCalls === 1);

// ---- 3. watchdog still hands over when mic-live never comes (web path) ----
freshPage();
bridgeOn = false;   // no native bridge: the web listener is the only choice
AI.toggle();
check('web tap starts a session', T.active() === true);
check('web tap starts the web listener', recInstance !== null && recStarts === 1);
check('web tap does NOT beep before onstart', globalThis.BAIN_BEEPS.played.length === 0 && !aiOn());
await advance(10000);   // onstart never comes: the watchdog fires at 10 s from the tap
check('watchdog hands over a listener that never reports started', T.active() === false && spoken.some((s) => s.includes('live voice call')));
await advance(4000);
check('silent-web handover calls the live-call toggle', origToggleCalls === 1);

// ---- 4. one tap while she talks stops her AND starts listening ----
freshPage();
AI.toggle();
NATIVE.onStarted({ engine: 'speech-analyzer' });
NATIVE.onResult({ text: 'running shoes', isFinal: true, engine: 'speech-analyzer' });
await flush();
check('answer is being read', T._speakingNow() === true);
const cancelsBeforeRestart = cancels;
const startsBeforeRestart = posts('start');
AI.toggle();   // one tap while she talks
check('one tap stops her talking', (cancels > cancelsBeforeRestart || posts('stopSpeak') > 0) && T._speakingNow() === false);  // build 117: answer is native, stopSpeak stops her
check('one tap restarts listening (session stays on)', T.active() === true && posts('start') === startsBeforeRestart + 1);
check('native restart: no low beep, ai-on stays on', beeps(440) === 0 && aiOn());
check('native restart: no extra wakeStop, no stop post', posts('wakeStop') === 0 && posts('stop') === 0);
NATIVE.onStarted({ engine: 'speech-analyzer' });
// Listening continues across the restart: ai-on never left, so no
// second high beep — she was already told it is listening.
check('restarted listener does NOT re-beep (ai-on stayed on)', beeps(880) === 1 && aiOn() && talkLabel.textContent === 'Listening… tap to stop');
// Session off + speaking: get her talking again on the live session,
// then end the session under the answer and tap once.
NATIVE.onResult({ text: 'running shoes', isFinal: true, engine: 'speech-analyzer' });
await flush();
check('fresh answer is being read again', T._speakingNow() === true);
T.stop(true, true);   // idle stop: the answer keeps reading, session over
check('idle stop leaves her talking', T.active() === false && T._speakingNow() === true);
const cancelsBeforeOffTap = cancels;
AI.toggle();
check('tap with no session stops her AND starts listening', (cancels > cancelsBeforeOffTap || posts('stopSpeak') > 0) && T.active() === true);

// ---- 5. tap while listening and she is NOT talking still stops the session ----
freshPage();
AI.toggle();
NATIVE.onStarted({ engine: 'speech-analyzer' });
// Dec 10 fast start: she speaks the listen line at mic-live, so she is
// talking right after onStarted — a tap then restarts listening (build
// 110 B), it does not stop. The line is ~2 s in real life and ends on
// its own; this stub never ends an utterance, so end it here to reach
// the quiet case this section tests.
T._cancelSpeech();
check('listening session is on, she is quiet', T.active() === true && T._speakingNow() === false);
AI.toggle();
check('tap while listening stops the session', T.active() === false);
await advance(500);   // Dec 12: low beep waits 400 ms (dual-tone guard)
check('tap while listening plays the low beep', beeps(440) === 1 && !aiOn());

// ---- 6. auto-listen start is silent ----
freshPage();
NATIVE.onAutoListen();
check('auto-listen starts a session', T.active() === true);
check('auto-listen does NOT beep before mic-live', globalThis.BAIN_BEEPS.played.length === 0);
NATIVE.onStarted({ engine: 'speech-analyzer' });
check('auto-listen is silent at mic-live too', globalThis.BAIN_BEEPS.played.length === 0 && aiOn());
const startsAfterAuto = posts('start');
NATIVE.onAutoListen();   // second auto-listen: never twice
check('auto-listen only ever starts once', posts('start') === startsAfterAuto);

// ---- 7. a session that ends before mic-live does not swallow the next beep ----
freshPage();
NATIVE.onAutoListen();   // silent auto-start: the one-shot quietNext is set
T.stop(false);           // ends before mic-live — must clear the one-shot
check('pre-mic-live stop ends the session', T.active() === false);
AI.toggle();             // a real tap start
NATIVE.onStarted({ engine: 'speech-analyzer' });
check('next real start still beeps after a pre-mic-live stop', beeps(880) === 1);

// ---- 8. native start posts no wakeStop; web start does ----
// (native part: section 1 already showed 0 wakeStop on a native start;
// web part: force the native path dead, then tap again.)
freshPage();
AI.toggle();
check('native start posts no wakeStop', posts('wakeStop') === 0 && posts('start') === 1);
NATIVE.onError({ code: 'recognizer-ended' });   // native proves dead -> web fallback
check('native error falls back to the web listener', T.active() === true);
T.stop(false);
const wakeBefore = posts('wakeStop');
AI.toggle();   // native is dead: the web path is taken
check('web start posts wakeStop', posts('wakeStop') === wakeBefore + 1 && T.active() === true);

// ---- 9. wake word + language warm-up (no separate wake harness exists) ----
freshPage();
NATIVE.onWakeWord();
check('wake word starts a turn with no tap', T.active() === true && posts('start') === 1);
NATIVE.onStarted({ engine: 'speech-recognizer' });
check('wake-word turn goes live', aiOn() && beeps(880) === 1);
T.stop(false);
NATIVE.onWakeWordSet({ word: 'sunshine' });
check('wake-word change is read back', saidSystem('sunshine'));
globalThis.BAIN_APP.S.lang = 'he';
observers.forEach((o) => { try { o.cb(); } catch (e) {} });   // documentElement lang change
check('language change warms the new language', nativePosts.some((p) => p.action === 'warmLocale' && p.locale === 'he'));

// ---- 10. Build 111: splash tap starts listening WITH its beep ----
// The logo screen waits for a tap (no auto-listen on open, no 6-second
// fallback). Tapping anywhere on the logo posts onSplashTap: a normal
// start, never silenced, beeping when the mic is truly live.
freshPage();
NATIVE.onSplashTap();
check('splash tap starts a session', T.active() === true);
check('splash tap does NOT beep before mic-live', globalThis.BAIN_BEEPS.played.length === 0);
check('splash tap says Getting ready… on screen', lastStatus() === 'Getting ready…');
NATIVE.onStarted({ engine: 'speech-analyzer' });
check('splash tap beeps at mic-live (never silenced)', beeps(880) === 1 && aiOn());
check('splash tap sets the Listening label at mic-live', talkLabel.textContent === 'Listening… tap to stop');
const startsAfterSplash = posts('start');
NATIVE.onSplashTap();   // second splash tap: never twice
check('splash tap only ever starts once', posts('start') === startsAfterSplash);

console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
