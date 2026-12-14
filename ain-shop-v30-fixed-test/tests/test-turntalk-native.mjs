// Turn-by-turn voice (test copy only): the phone's own listener as the
// PRIMARY listening path inside the iPhone app.
// Root cause (Dec 3): the user checked Settings → Privacy & Security →
// Speech Recognition — AIN Shop is listed and ON, so authorization is
// NOT the problem. The same code listens fine in Safari on his iPhone.
// It is the web view: WebKit bug 321436 (iOS 26.6, reproduced on iOS 27.0
// on an iPhone 17 — his exact phone) — after any audio plays,
// webkitSpeechRecognition starts but never delivers a word, no result,
// no error, no end. So when the wrapper bridge exists, the tap must go
// straight to the phone's own listener (ainNativeListen) instead of
// waiting 10 seconds to find out the web listener is dead again. The
// web listener stays as the fallback if native errors, and the watchdog
// still guards any listener that starts but stays silent.
// Run: node tests/test-turntalk-native.mjs
import fs from 'fs';
import { fileURLToPath } from 'url';
import path from 'path';

const dir = path.dirname(fileURLToPath(import.meta.url));
const src = fs.readFileSync(path.join(dir, '..', 'site', 'turntalk.js'), 'utf8');

let pass = 0, fail = 0;
function check(name, cond, extra) {
  if (cond) { pass++; console.log('PASS ' + name); }
  else { fail++; console.log('FAIL ' + name + (extra ? ' — ' + extra : '')); }
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// ---- stubs (same shapes as test-turntalk.mjs) ----
const store = {};
globalThis.localStorage = {
  getItem: (k) => (k in store ? store[k] : null),
  setItem: (k, v) => { store[k] = String(v); },
  removeItem: (k) => { delete store[k]; },
};
class FakeUtterance {
  constructor(t) { this.text = t; this.volume = 1; this.rate = 1; this.lang = ''; this.voice = null; this.onstart = null; this.onend = null; this.onerror = null; }
}
globalThis.SpeechSynthesisUtterance = FakeUtterance;
let synthSpeaking = false;
let synthQueue = [];
let spokenDirect = [];
let startedTexts = [];
let cancelCount = 0;
function pumpSynth() {
  if (synthSpeaking || !synthQueue.length) return;
  const u = synthQueue[0];
  synthSpeaking = true;
  setTimeout(() => { startedTexts.push(u.text); if (u.onstart) u.onstart(); }, 20);
  setTimeout(() => {
    synthQueue.shift();
    synthSpeaking = false;
    if (u.onend) u.onend();
    pumpSynth();
  }, 80);
}
globalThis.speechSynthesis = {
  get speaking() { return synthSpeaking; },
  get pending() { return synthQueue.length > 0; },
  getVoices: () => [{ name: 'Samantha', lang: 'en-US', default: true }],
  speak: (u) => { spokenDirect.push(u.text); synthQueue.push(u); pumpSynth(); },
  cancel: () => { cancelCount++; synthQueue = []; synthSpeaking = false; },
  resume: () => {},
};

// Speech recognition mock. recogCount counts how many web sessions were
// constructed — with native primary, the first tap must construct none.
let recogCount = 0;
class FakeRecognition {
  constructor() {
    this.lang = ''; this.continuous = false; this.interimResults = false;
    this.maxAlternatives = 1;
    this.onresult = null; this.onend = null; this.onerror = null;
    this.started = false;
    recogCount++;
    globalThis.__recog = this;
  }
  start() { this.started = true; }
  stop() { this.started = false; setTimeout(() => { if (this.onend) this.onend(); }, 10); }
  emitResult(transcript, isFinal) {
    if (!this.onresult) return;
    this.onresult({
      resultIndex: 0,
      results: [{ isFinal: !!isFinal, 0: { transcript } }],
    });
  }
  emitEnd() { if (this.onend) this.onend(); }
  emitError(code) { if (this.onerror) this.onerror({ error: code }); }
}
globalThis.SpeechRecognition = FakeRecognition;
globalThis.webkitSpeechRecognition = undefined;

function makeEl() {
  return {
    textContent: '', hidden: false,
    classList: { _s: new Set(), add(x) { this._s.add(x); }, remove(x) { this._s.delete(x); }, contains(x) { return this._s.has(x); }, toggle(x, f) { if (f) this._s.add(x); else this._s.delete(x); } },
    setAttribute: () => {}, getAttribute: () => null,
    addEventListener: () => {}, querySelectorAll: () => [],
    appendChild: () => {}, scrollIntoView: () => {},
  };
}
const els = { talkLabel: makeEl(), heard: makeEl(), turnSec: null, langDlg: null };
globalThis.document = {
  readyState: 'complete',
  getElementById: (id) => els[id] || null,
  documentElement: makeEl(),
  body: makeEl(),
  addEventListener: () => {},
};

let convoSaid = [];
let primeNotes = [];
let lastSpokenText = '';
let statusLines = [];
const appState = { results: [], total: 0, query: null, shown: 0, partial: false, lang: 'en' };
let renderCount = 0;
let uiCalls = 0;
globalThis.BAIN_APP = {
  S: appState,
  status: (t) => { statusLines.push(t); },
  announce: () => {},
  render: () => { renderCount++; },
  speedCmd: (sp) => ({ msg: 'Speaking ' + sp + '.' }),
};
globalThis.BAIN_CONVO = {
  speak: (t) => { convoSaid.push(t); lastSpokenText = t; },
  notePrime: (t) => { primeNotes.push(t); },
  lastSpoken: () => (lastSpokenText ? { text: lastSpokenText, via: 'speechSynthesis', voice: null } : null),
  rememberSearch: () => {},
};
let origToggleCalls = 0;
const plainToggle = function () { origToggleCalls++; };
globalThis.BAIN_AI = {
  active: () => false,
  toggle: plainToggle,
  ui: () => { uiCalls++; },
};
globalThis.BAIN_INTENT = { noise: () => false, quick: () => null, speed: () => null };
globalThis.BAIN_PRICESPEECH = { speakList: (chunk) => chunk.map((p) => p.name).join(', ') };
globalThis.BAIN_AWAKE = { on: () => {}, poke: () => {}, state: () => ({ want: true }) };
globalThis.BAIN_BEEPS = { prime: () => {} };
globalThis.BAIN_FAVORITES = { isFavorite: () => false };
globalThis.BAIN_LOC = { args: () => null };
globalThis.BAIN_PRICELIMIT = { getLimit: () => null };

const turnResponse = {
  say: 'Number one — IPlatinum Q6 Kosher 32GB MP3 Player, 179 dollars and 99 cents, in stock at Walmart.',
  command: 'search',
  idle_s: 5,
  search: {
    products: [{ name: 'IPlatinum Q6 Kosher 32GB MP3 Player', price: 179.99, store: 'Walmart', stock: 'In stock' }],
    total: 1,
    query: 'mp3 player',
  },
};
globalThis.fetch = async () => ({ json: async () => turnResponse });

// The iPhone wrapper bridge — present from the start, as in the app.
let nativeMsgs = [];
globalThis.webkit = { messageHandlers: {
  ainActive: { postMessage: () => {} },
  ainNativeListen: { postMessage: (m) => { nativeMsgs.push(m); } },
} };

// Build 115: system lines are spoken natively (speak posts), and the
// wrapper reports each line's end — simulate that here.
const saidSystem = (sub) => nativeMsgs.some((m) => m.action === 'speak' && String(m.text).indexOf(sub) >= 0) || convoSaid.some((x) => x.indexOf(sub) >= 0);
const endNativeSpeech = () => { const m = [...nativeMsgs].reverse().find((x) => x.action === 'speak'); if (m) globalThis.BAIN_NATIVE_LISTEN.onSpeech({ id: m.id, state: 'ended' }); };
let T = null;
function fresh() {
  // Fresh page session: re-eval the module so session / webDead /
  // nativeDead start clean, as a new page load would. The shared
  // BAIN_AI stub must be unwrapped too: wrapAI() marks it _turnWrapped
  // and replaces its toggle with a closure over the OLD module instance,
  // so without restoring the plain toggle the new instance would never
  // capture its live-call fallback (origToggle stays null).
  nativeMsgs = [];
  spokenDirect = []; startedTexts = []; convoSaid = []; primeNotes = [];
  statusLines = [];
  try { globalThis.document.body.classList._s.clear(); } catch (e) {}
  recogCount = 0;
  globalThis.__recog = null;
  appState.results = [];
  globalThis.BAIN_AI.toggle = plainToggle;
  delete globalThis.BAIN_AI._turnWrapped;
  eval(src);
  T = globalThis.BAIN_TURNTALK;
}

// ---- 1. first tap with the bridge: native first, no web session ----
fresh();
check('boot warms the app language on the phone before the first tap', nativeMsgs.some((m) => m.action === 'warmLocale' && m.locale === 'en'));
check('first tap with the bridge starts the native listener', (() => {
  const ok = T.start();
  return ok === true && nativeMsgs.filter((m) => m.action === 'start').length === 1;
})());
check('first tap does not start a web recognition session at all', recogCount === 0);
check('first tap session runs on the native listener', globalThis.BAIN_NATIVE_LISTEN.onStatus().mode === 'native');
check('native start tracks the prime through conversation.js, never speaks it untracked', primeNotes.length === 1 && primeNotes[0] === 'Ready' && spokenDirect.length === 0);
check('native start says Getting ready, not Listening, until the mic is live', statusLines.some((x) => x.indexOf('Getting ready') >= 0));
check('no beep before the mic is live: ai-on is not added at tap time', !globalThis.document.body.classList.contains('ai-on'));
check('native session is on', T.active() === true);
// Dec 10 fast start: the mic goes live — the beep (ai-on) and the spoken
// line come at this moment, not at the tap.
globalThis.BAIN_NATIVE_LISTEN.onStarted({ engine: 'speech-recognizer' });
check('mic-live adds ai-on (the high beep)', globalThis.document.body.classList.contains('ai-on'));
check('mic-live speaks the listening line at once, natively (build 115)', saidSystem("I'm listening") && nativeMsgs.some((m) => m.action === 'speak'));

// ---- 2. native transcript runs the turn ----
globalThis.BAIN_NATIVE_LISTEN.onResult({ text: 'mp3 player', isFinal: true, engine: 'speech-recognizer' });
await sleep(100);
check('native transcript runs the search and renders it', appState.results.length === 1 &&
  appState.results[0].name === 'IPlatinum Q6 Kosher 32GB MP3 Player' && renderCount >= 1);
check('native transcript answer is spoken natively, one voice (build 117)', saidSystem('IPlatinum Q6') && !convoSaid.some((x) => x.indexOf('IPlatinum Q6') >= 0));
T.stop(true);

// ---- 3. native error falls back to the web listener at once ----
fresh();
T.start();
await sleep(60);
check('native error setup: session is on the native listener', globalThis.BAIN_NATIVE_LISTEN.onStatus().mode === 'native');
convoSaid = []; origToggleCalls = 0;
globalThis.BAIN_NATIVE_LISTEN.onError({ code: 'denied' });
await sleep(100);
check('native error remembers the native listener as dead', T._nativeDead() === true);
check('native error starts the web listener right away, no 10 s wait', recogCount === 1 &&
  globalThis.BAIN_NATIVE_LISTEN.onStatus().mode === 'web');
check('native error does not jump straight to the live call', origToggleCalls === 0 && T.active() === true);
globalThis.__recog.emitResult('mp3 player', true);
await sleep(100);
check('web fallback transcript still runs the search', appState.results.length === 1 &&
  appState.results[0].name === 'IPlatinum Q6 Kosher 32GB MP3 Player');
T.stop(true);

// ---- 4. native listener stays silent: nudge at 5 s, handover at 10 s ----
fresh();
T.start();
await sleep(60);
check('silent native setup: session is on the native listener', globalThis.BAIN_NATIVE_LISTEN.onStatus().mode === 'native');
globalThis.BAIN_NATIVE_LISTEN.onStarted({ engine: 'speech-recognizer' });
endNativeSpeech();   // build 115: greeting line finished natively
convoSaid = []; origToggleCalls = 0;
// Dec 10 fast start: the app hearing its own listen line back through
// the speaker is not his words — it runs no turn and never disarms
// the watchdog.
globalThis.BAIN_NATIVE_LISTEN.onResult({ text: T._listenLine(), isFinal: true, engine: 'speech-recognizer' });
await sleep(100);
check('the app hearing its own listen line back runs no turn', appState.results.length === 0);
await sleep(5400);   // past the 5 s nudge
endNativeSpeech();
check('silent native listener is nudged out loud at 5 s', saidSystem('Still listening'));
await sleep(5000);   // past the 10 s handover
check('silent native listener is handed over out loud', saidSystem('live voice call'));
check('silent native listener ends instead of running on', T.active() === false);
check('the dead native listener is remembered for this page session', T._nativeDead() === true);
check('handover toggle waits for the line to end (build 115)', origToggleCalls === 0);
endNativeSpeech();
await sleep(100);
check('silent native listener falls back to the live call', origToggleCalls >= 1);

// ---- 5. both listeners dead: the next tap goes straight to the live call ----
fresh();
T.start();
await sleep(60);
globalThis.BAIN_NATIVE_LISTEN.onError({ code: 'denied' });   // native dead -> web fallback
await sleep(100);
check('both-dead setup: web fallback is on after the native error', globalThis.BAIN_NATIVE_LISTEN.onStatus().mode === 'web');
convoSaid = []; origToggleCalls = 0;
await sleep(10500);   // web watchdog: silent web listener hands over to the live call
check('both-dead setup: the web listener proved dead too', T._webDead() === true && T._nativeDead() === true);
endNativeSpeech();   // build 115: handover line finished natively
await sleep(200);
check('both-dead setup: fell back to the live call', origToggleCalls >= 1);
check('both dead: the next tap returns false (live call, no dead end)', T.start() === false);

// ---- 6. build 114 zero-buffer: straight to the live call, line spoken ----
// The native watchdog reports native-zero-buffer at 3 s (mic tap
// delivered nothing, engine restart included). Like native-deaf, that
// is proven-dead: no web-listener detour, handover line spoken, then
// the live call toggle.
fresh();
T.start();
await sleep(60);
globalThis.BAIN_NATIVE_LISTEN.onStarted({ engine: 'speech-analyzer' });
convoSaid = []; origToggleCalls = 0;
const recogBefore = recogCount;
globalThis.BAIN_NATIVE_LISTEN.onError({ code: 'native-zero-buffer' });
await sleep(100);
check('zero-buffer remembers the native listener as dead', T._nativeDead() === true);
check('zero-buffer does not detour through the web listener', recogCount === recogBefore);
check('zero-buffer speaks the handover line', saidSystem('live voice call'));
check('zero-buffer ends the turn session', T.active() === false);
endNativeSpeech();
await sleep(100);
check('zero-buffer falls back to the live call', origToggleCalls >= 1);

// ---- 6b. build 115 flow-dead: burst-then-die hands over the same way ----
// The continuous flow watchdog reports native-flow-dead when buffers
// stopped for good (build 114: 8 buffers, then the engine died and
// nothing restarted it). Proven-dead: handover line, then live call.
fresh();
T.start();
await sleep(60);
globalThis.BAIN_NATIVE_LISTEN.onStarted({ engine: 'speech-analyzer' });
endNativeSpeech();
convoSaid = []; origToggleCalls = 0;
globalThis.BAIN_NATIVE_LISTEN.onError({ code: 'native-flow-dead' });
await sleep(100);
check('flow-dead remembers the native listener as dead', T._nativeDead() === true);
check('flow-dead speaks the handover line natively', saidSystem('live voice call'));
check('flow-dead ends the turn session', T.active() === false);
endNativeSpeech();
await sleep(100);
check('flow-dead falls back to the live call', origToggleCalls >= 1);
// flow-dead diagnostic uploads with the new fields
fresh();
const failBodies2 = [];
const realFetch2 = globalThis.fetch;
globalThis.fetch = async (url, opts) => { failBodies2.push({ url, body: opts && opts.body }); return { json: async () => ({}) }; };
globalThis.BAIN_NATIVE_LISTEN.onDiagnostic({ stage: 'flow-dead', engine: 'speech-analyzer', buffers: '8', lastBufferMs: '1384', watchdog: 'flow-handover@4s', restarts: '2', deafFallback: 'legacy-recognizer', resultsEnded: 'clean' });
await sleep(50);
globalThis.fetch = realFetch2;
check('flow-dead diagnostic uploads with lastBufferMs/deafFallback', failBodies2.length === 1 && (() => {
  try { const j = JSON.parse(failBodies2[0].body); return j.trace[0] === 'stage=flow-dead' && j.trace.includes('lastBufferMs=1384') && j.trace.includes('deafFallback=legacy-recognizer') && j.trace.includes('resultsEnded=clean'); } catch (e) { return false; }
})());

// ---- 7. build 114 zero-buffer diagnostic uploads, key fields first ----
fresh();
const failBodies = [];
const realFetch = globalThis.fetch;
globalThis.fetch = async (url, opts) => { failBodies.push({ url, body: opts && opts.body }); return { json: async () => ({}) }; };
globalThis.BAIN_NATIVE_LISTEN.onDiagnostic({ stage: 'zero-buffer', engine: 'speech-analyzer', buffers: '0', yielded: '0', maxRMS: '0.0000', watchdog: 'handover@3s', restarts: '1', session: 'owner=listening cat=PlayAndRecord mode=Default in=[BuiltInMic] rate=48000', engineRunning: 'false' });
await sleep(50);
globalThis.fetch = realFetch;
check('zero-buffer diagnostic uploads to /api/ai/fail', failBodies.length === 1 && failBodies[0].url === '/api/ai/fail');
check('zero-buffer trace leads with stage/engine/buffers', (() => {
  try {
    const j = JSON.parse(failBodies[0].body);
    return j.key === 'native-diag' && j.trace[0] === 'stage=zero-buffer' && j.trace[1] === 'engine=speech-analyzer' && j.trace[2] === 'buffers=0' &&
      j.trace.some((x) => x.indexOf('session=owner=listening') === 0 && x.indexOf('rate=48000') > 0);
  } catch (e) { return false; }
})());

// ---- summary ----
console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
