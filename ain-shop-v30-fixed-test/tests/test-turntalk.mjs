// Turn-by-turn voice (test copy only): the Dec 2 video bug — the voice
// never spoke after a search. Tests site/turntalk.js with stubbed speech
// recognition / speechSynthesis / fetch / BAIN_APP / BAIN_CONVO.
// Run: node tests/test-turntalk.mjs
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

// ---- stubs ----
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
// Speech engine mock. mode 'normal': every utterance starts and ends.
// mode 'dot-stuck': a punctuation-only utterance (the old "." prime) never
// starts and never ends, and blocks the queue behind it — the iOS behaviour
// the Dec 3 fix removes. startedTexts = utterances whose onstart fired
// (the only ones the shopper could actually hear).
let synthMode = 'normal';
let synthSpeaking = false;
let synthQueue = [];
let spokenDirect = [];   // texts handed to speechSynthesis.speak
let startedTexts = [];   // texts whose onstart fired (audible)
let cancelCount = 0;
function pumpSynth() {
  if (synthSpeaking || !synthQueue.length) return;
  const u = synthQueue[0];
  if (synthMode === 'dot-stuck' && /^[^A-Za-z0-9]+$/.test(u.text)) {
    synthSpeaking = true; // stuck: onstart never fires, onend never fires
    return;
  }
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

// Speech recognition mock. The test drives result/end/error events.
let dropEnd = false; // when true, stop() never fires onend (iOS dropping the event)
class FakeRecognition {
  constructor() {
    this.lang = ''; this.continuous = false; this.interimResults = false;
    this.maxAlternatives = 1;
    this.onresult = null; this.onend = null; this.onerror = null;
    this.started = false;
    globalThis.__recog = this;
  }
  start() { this.started = true; }
  emitStart() { if (this.onstart) this.onstart(); }
  stop() {
    this.started = false;
    if (!dropEnd) setTimeout(() => { if (this.onend) this.onend(); }, 10);
  }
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

// Minimal document: talkLabel, heard, turnSec, langDlg, body classList.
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

// App / conversation / AI stubs.
let convoSaid = [];      // lines handed to BAIN_CONVO.speak (the spoken answer)
let primeNotes = [];     // primes tracked through BAIN_CONVO.notePrime (Dec 10 fast start)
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
  // The stub mirrors the real notePrime: it speaks the word through the
  // fake speechSynthesis, so the test sees it actually start.
  notePrime: (t) => { primeNotes.push(t); const u = new FakeUtterance(t); u.volume = 0; globalThis.speechSynthesis.speak(u); },
  lastSpoken: () => (lastSpokenText ? { text: lastSpokenText, via: 'speechSynthesis', voice: null } : null),
  rememberSearch: () => {},
};
let origToggleCalls = 0;
globalThis.BAIN_AI = {
  active: () => false,
  toggle: function () { origToggleCalls++; },
  ui: () => { uiCalls++; },
};
globalThis.BAIN_INTENT = {
  noise: () => false,
  quick: () => null,
  speed: () => null,
};
globalThis.BAIN_PRICESPEECH = { speakList: (chunk) => chunk.map((p) => p.name).join(', ') };
globalThis.BAIN_AWAKE = { on: () => {}, poke: () => {}, state: () => ({ want: true }) };
globalThis.BAIN_BEEPS = { prime: () => {} };
globalThis.BAIN_FAVORITES = { isFavorite: () => false };
globalThis.BAIN_LOC = { args: () => null };
globalThis.BAIN_PRICELIMIT = { getLimit: () => null };

// The turn the server returns for "mp3 player" — the Dec 2 video search.
let turnResponse = {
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

eval(src);
const T = globalThis.BAIN_TURNTALK;

// ---- handleTurn: pure decisions ----
check('handleTurn: bad response reports an error', T.handleTurn(null).error === 'bad_response');
check('handleTurn: server error apologises out loud', T.handleTurn({ error: 'x' }).speak.indexOf("didn't work") >= 0);
check('handleTurn: search response carries speak text and results', (() => {
  const d = T.handleTurn(turnResponse);
  return d.speak === turnResponse.say && d.results && d.results.products.length === 1 &&
    d.results.products[0].name.indexOf('IPlatinum') === 0;
})());
check('handleTurn: stop command stops', T.handleTurn({ command: 'stop', say: 'Goodbye.' }).stop === true);
check('idleMs clamps to 5..60 seconds', T.idleMs(2) === 5000 && T.idleMs(18) === 18000 && T.idleMs(120) === 60000);

// ---- cancel guard: never cancel an idle engine ----
check('cancelSpeech does nothing while the engine is idle', (() => {
  cancelCount = 0; synthSpeaking = false;
  T._cancelSpeech();
  return cancelCount === 0;
})());
check('cancelSpeech cancels while she is actually talking', (() => {
  cancelCount = 0; synthSpeaking = true;
  T._cancelSpeech();
  synthSpeaking = false;
  return cancelCount === 1;
})());

// ---- barge-in: echo does not cut in, real words do ----
check('bargeIn ignores the app echoing its own answer', (() => {
  lastSpokenText = turnResponse.say;
  synthSpeaking = true; cancelCount = 0;
  const r = T._bargeIn('Number one IPlatinum Q6 Kosher 32GB MP3 Player 179 dollars and 99 cents in stock at Walmart');
  synthSpeaking = false;
  return r === false && cancelCount === 0;
})());
check('bargeIn cuts in on different words while she reads', (() => {
  lastSpokenText = turnResponse.say;
  synthSpeaking = true; cancelCount = 0;
  const r = T._bargeIn('stop stop stop talking please');
  synthSpeaking = false;
  return r === true && cancelCount === 1;
})());

// ---- the video sequence: tap, speak, search runs, answer is spoken ----
check('start tracks the prime through conversation.js, never speaks it untracked', (() => {
  spokenDirect = []; startedTexts = []; primeNotes = [];
  const ok = T.start();
  return ok === true && primeNotes.length === 1 && primeNotes[0] === 'Ready';
})());
check('start says Getting ready, not Listening, until the mic is live', statusLines.some((x) => x.indexOf('Getting ready') >= 0) && els.talkLabel.textContent !== 'Listening… tap to stop');
check('the prime actually starts (audible unlock), it is not stuck', await (async () => {
  await sleep(60);
  return startedTexts.indexOf('Ready') >= 0;
})());
// Dec 10 fast start: the mic goes live — the beep (ai-on), the label
// and the spoken line come at this moment, not at the tap.
globalThis.__recog.emitStart();
check('mic-live shows "Listening… tap to stop"', els.talkLabel.textContent === 'Listening… tap to stop');
check('mic-live adds ai-on (the high beep)', globalThis.document.body.classList.contains('ai-on'));
check('mic-live speaks the listening line at once', convoSaid.some((x) => x.indexOf("I'm listening") >= 0));

// The shopper says "mp3 player". The turn runs, the result renders,
// and the answer is handed to the voice — the exact step that was
// silent in the video.
globalThis.__recog.emitResult('mp3 player', true);
await sleep(50);
check('search result from the turn renders on screen', appState.results.length === 1 &&
  appState.results[0].name === 'IPlatinum Q6 Kosher 32GB MP3 Player' && renderCount >= 1);
check('spoken answer is handed to the voice after the search', convoSaid.some((x) => x.indexOf('IPlatinum Q6') >= 0));

// ---- auto-stop after silence: the server said idle_s 5, so the session
// must end by itself about 5 seconds after the turn, with no tap. ----
await sleep(5500);
check('session stops by itself after silence (idle_s from the turn)', T.active() === false);
check('label goes back after the auto-stop', uiCalls >= 1);

// ---- second listen, nothing said: the watchdog hands over, out loud ----
// No turn runs here. The old code sat silent until the 18 s idle timer
// (the Dec 3 11:48 video: "Listening…" the whole time, never a word).
// Now the 10 s watchdog speaks a handover and switches to the live call
// — there is no native bridge in this test, so there is nowhere else to go.
spokenDirect = []; startedTexts = []; convoSaid = [];
origToggleCalls = 0;
turnResponse = { say: '', command: '', idle_s: 5, search: { products: [], total: 0, query: '' } };
T.start();
await sleep(60);
check('second listen starts and primes again with a real word', T.active() === true && spokenDirect[0] === 'Ready');
await sleep(10500);   // past the 10 s watchdog
check('silent listen is handed over out loud, not left silent', convoSaid.some((x) => x.indexOf("can't hear you") >= 0));
check('silent listen ends instead of running on', T.active() === false);
check('the dead web listener is remembered for this page session', T._webDead() === true);
await sleep(2000);   // the delayed switch to the live call
check('silent listen falls back to the live call', origToggleCalls >= 1);

// ---- next tap goes straight to the phone's own listener ----
// The web listener proved dead, so the next tap skips it entirely and
// starts the wrapper's native listener instead — no 10 s wait, no new
// web recognition session.
let nativeMsgs = [];
globalThis.webkit = { messageHandlers: {
  ainActive: { postMessage: () => {} },
  ainNativeListen: { postMessage: (m) => { nativeMsgs.push(m); } },
} };
turnResponse = {
  say: 'Number one — IPlatinum Q6 Kosher 32GB MP3 Player, 179 dollars and 99 cents, in stock at Walmart.',
  command: 'search',
  idle_s: 5,
  search: {
    products: [{ name: 'IPlatinum Q6 Kosher 32GB MP3 Player', price: 179.99, store: 'Walmart', stock: 'In stock' }],
    total: 1,
    query: 'mp3 player',
  },
};
convoSaid = []; nativeMsgs = [];
const recogBefore = globalThis.__recog;
appState.results = [];
const okNative = T.start();
check('next tap starts the native listener straight away', okNative === true && nativeMsgs.length === 1 && nativeMsgs[0].action === 'start');
check('next tap does not start a new web recognition session', globalThis.__recog === recogBefore);
check('native listen session is on', T.active() === true);
globalThis.BAIN_NATIVE_LISTEN.onResult({ text: 'mp3 player', isFinal: true, engine: 'speech-recognizer' });
await sleep(100);
check('native transcript runs the search and renders it', appState.results.length === 1 &&
  appState.results[0].name === 'IPlatinum Q6 Kosher 32GB MP3 Player');
check('native transcript answer is spoken natively, one voice (build 117)', nativeMsgs.some((m) => m.action === 'speak' && /IPlatinum Q6/.test(m.text)) && !convoSaid.some((x) => x.indexOf('IPlatinum Q6') >= 0));

// ---- the native listener errors: hand over to the live call, out loud ----
origToggleCalls = 0;
convoSaid = [];
globalThis.BAIN_NATIVE_LISTEN.onError({ code: 'denied' });
await sleep(100);
check('native error is handed over out loud', nativeMsgs.some((m) => m.action === 'speak' && String(m.text).indexOf('live voice call') >= 0) || convoSaid.some((x) => x.indexOf('live voice call') >= 0));
check('native error ends the session', T.active() === false);
check('the dead native listener is remembered for this page session', T._nativeDead() === true);
{ const m = [...nativeMsgs].reverse().find((x) => x.action === 'speak'); if (m) globalThis.BAIN_NATIVE_LISTEN.onSpeech({ id: m.id, state: 'ended' }); }
await sleep(200);
check('native error falls back to the live call', origToggleCalls >= 1);

// ---- summary ----
console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
