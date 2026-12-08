// Turn-by-turn voice: interrupt + 20-second screen rule (v43).
// Tests ain-shop-shared/web/turntalk.js with stubbed speech recognition,
// speechSynthesis, BAIN_CONVO (conversation.js), BAIN_AWAKE and the
// iPhone wrapper bridge. NO live searches, NO network, NO Cloudflare.
// Run: node tests/test-turntalk-interrupt.mjs
import fs from 'fs';
import { fileURLToPath } from 'url';
import path from 'path';

const dir = path.dirname(fileURLToPath(import.meta.url));
const webDir = path.join(dir, '..', '..', 'ain-shop-shared', 'web');
const convoSrc = fs.readFileSync(path.join(webDir, 'conversation.js'), 'utf8');
const turnSrc = fs.readFileSync(path.join(webDir, 'turntalk.js'), 'utf8');

// ---- stubs ----
let pass = 0, fail = 0;
function check(name, cond, extra) {
  if (cond) { pass++; console.log('PASS ' + name); }
  else { fail++; console.log('FAIL ' + name + (extra ? ' — ' + extra : '')); }
}
function eq(a, b) { return JSON.stringify(a) === JSON.stringify(b); }
const tick = (ms) => new Promise((r) => setTimeout(r, ms || 50));

globalThis.window = globalThis;
const store = {};
globalThis.localStorage = {
  getItem: (k) => (k in store ? store[k] : null),
  setItem: (k, v) => { store[k] = String(v); },
};
const listeners = {};
const talkLabel = { textContent: '' };
const heardEl = { textContent: '' };
globalThis.document = {
  readyState: 'complete',
  getElementById: (id) => (id === 'talkLabel' ? talkLabel : id === 'heard' ? heardEl : null),
  body: { classList: { add: () => {}, remove: () => {} } },
  documentElement: { getAttribute: () => 'en' },
  addEventListener: (type, fn) => { (listeners[type] = listeners[type] || []).push(fn); },
};
function dispatch(type) { (listeners[type] || []).forEach((fn) => { try { fn({}); } catch (e) {} }); }

// speechSynthesis: speaking=true while an answer is being read.
let speaking = false, cancels = 0; const spoken = [];
class FakeUtterance { constructor(t) { this.text = t; this.lang = ''; this.voice = null; } }
globalThis.SpeechSynthesisUtterance = FakeUtterance;
globalThis.speechSynthesis = {
  getVoices: () => [],
  get speaking() { return speaking; },
  // Build 110: the volume-0 "Ready" prime (primeSpeech) is silent — it
  // completes at once and never counts as the app talking. Only a real
  // answer sets speaking.
  speak: (u) => { if (u.text !== '.' && u.text !== 'Ready') { speaking = true; spoken.push(u.text); } },
  cancel: () => { speaking = false; cancels++; },
};

// SpeechRecognition mock: one live instance, fire results into it.
let recInstance = null, recStarts = 0;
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
  status: () => {}, announce: () => {}, render: () => {},
};
let inCall = false, origToggleCalls = 0;
globalThis.BAIN_AI = {
  active: () => inCall,
  ui: () => {},
  toggle: () => { origToggleCalls++; },
  sayLine: () => {},
};
globalThis.AIN_SHOW = { current: () => null };
globalThis.BAIN_INTENT = { noise: () => false, quick: () => null, speed: () => null };
globalThis.BAIN_BEEPS = { prime: () => {} };

// Wake lock mock (ai.js BAIN_AWAKE) + wrapper bridge mock.
let awakeWant = false; const awakeCalls = { on: 0, poke: 0 };
globalThis.BAIN_AWAKE = {
  on: () => { awakeCalls.on++; awakeWant = true; },
  poke: () => { awakeCalls.poke++; },
  state: () => ({ want: awakeWant, held: false, how: '', video: false }),
};
let nativePosts = 0;
globalThis.webkit = { messageHandlers: { ainActive: { postMessage: () => { nativePosts++; } } } };

// fetch mock: every turn gets the same long answer.
const LONG_ANSWER = 'I found 12 running shoes for you at Walmart and Target';
const fetchTexts = [];
globalThis.fetch = (url, opts) => {
  fetchTexts.push(JSON.parse(opts.body).text);
  return Promise.resolve({ json: () => Promise.resolve({ say: LONG_ANSWER, command: 'search', search: { products: [], total: 0, query: 'running shoes' }, idle_s: 18 }) });
};

eval(convoSrc);
eval(turnSrc);
const T = globalThis.BAIN_TURNTALK;
const AI = globalThis.BAIN_AI;

// ---- 1. echo check (same rule as ai.js isEchoOf) ----
check('echo: app own words are echo', T._isEchoOf('found 12 running shoes', 'I found 12 running shoes for you') === true);
check('echo: full own sentence is echo', T._isEchoOf('I found 12 running shoes for you at Walmart', LONG_ANSWER) === true);
check('echo: real interruption is not echo', T._isEchoOf('no, the cheaper ones', LONG_ANSWER) === false);
check('echo: one shared word only is not echo', T._isEchoOf('Walmart milk cheaper', LONG_ANSWER) === false);
check('echo: stop is not echo', T._isEchoOf('stop', LONG_ANSWER) === false);

// ---- 2. tap stops the reading at once ----
check('session starts', T.start() === true && T.active() === true);
check('wake held on session start', awakeCalls.on >= 1);
check('native bridge told on start', nativePosts >= 1);
recInstance.fire('running shoes', true);
await tick(80);
check('answer is being read', T._speakingNow() === true && spoken[spoken.length - 1] === LONG_ANSWER);
check('turn went to the server', fetchTexts[fetchTexts.length - 1] === 'running shoes');
const cancelsBeforeTap = cancels;
const recStartsBeforeTap = recStarts;
AI.toggle();   // tap while reading: build 110 — one tap stops her AND starts listening again (restart, not end)
check('tap stops the talking at once', cancels > cancelsBeforeTap && T._speakingNow() === false);
check('tap restarts listening in one tap (session stays on)', T.active() === true && recStarts > recStartsBeforeTap);
check('wake poke after session ends (20 s countdown)', awakeCalls.poke >= 1);

// ---- 3. speaking mid-answer cuts it off — on the FINAL result only (Dec 6 fix 3) ----
// Build 110: the session from section 2's restart is still listening —
// no new tap is needed to get here.
check('restarted session is still listening', T.active() === true);
recInstance.fire('running shoes', true);
await tick(80);
check('second answer is being read', T._speakingNow() === true);
const cancelsBeforeBarge = cancels;
recInstance.fire('no, the cheaper ones', false);   // interim, mid-answer
check('an interim result does NOT stop the reading', cancels === cancelsBeforeBarge && T._speakingNow() === true);
recInstance.fire('no, the cheaper ones', true);    // final
check('the final interruption stops the reading', cancels > cancelsBeforeBarge && T._speakingNow() === false);
await tick(80);
check('interruption turn reaches the server', fetchTexts[fetchTexts.length - 1] === 'no, the cheaper ones');
check('new answer is read after the interruption', T._speakingNow() === true);

// ---- 4. the app's own voice echoing back does NOT cut it off ----
const cancelsBeforeEcho = cancels;
recInstance.fire('I found 12 running shoes', false);   // interim echo of the words being read
check('echo does not stop the reading', cancels === cancelsBeforeEcho && T._speakingNow() === true);

// ---- 4b. the barge-in bar (Dec 6 fix 3): short fragments and her own words never cut in ----
// (the true case — a real interruption still cuts in — is covered in section 3, on the final result)
check('barge-in: one word never cuts in', T._bargeIn('stop') === false);
check('barge-in: two words never cut in', T._bargeIn('no wait') === false);
check('barge-in: her own words never cut in', T._bargeIn('I found 12 running shoes for you') === false);

// ---- 5. idle timeout lets a long answer finish; a real stop cuts it ----
T.stop(true, true);   // idle timeout
check('idle stop ends the session', T.active() === false);
check('idle stop does NOT cut a long answer', cancels === cancelsBeforeEcho && T._speakingNow() === true);
AI.toggle();   // tap: session is over but an answer is still reading — build 110: one tap stops it AND starts listening
check('tap after session end stops the stale reading', cancels > cancelsBeforeEcho && T._speakingNow() === false);
check('that tap starts listening in the same tap', T.active() === true);
AI.toggle();   // tap while the fresh session listens: stops it (she is not talking — the prime is silent)
check('next tap stops listening again', T.active() === false);
AI.toggle();   // tap to listen again, for the stop check below
check('fresh session starts for the stop check', T.active() === true);
const cancelsBeforeStop = cancels;
recInstance.fire('running shoes', true);
await tick(80);
T.stop(false);
check('stop() cuts the reading', cancels > cancelsBeforeStop && T._speakingNow() === false);

// ---- 6. live-call path untouched ----
inCall = true;
const origBefore = origToggleCalls;
AI.toggle();
check('tap during a live call goes to the live call, not the turn path', origToggleCalls === origBefore + 1 && T.active() === false);
inCall = false;

// ---- 7. 20-second screen rule ----
awakeCalls.on = 0; awakeCalls.poke = 0; awakeWant = true;
AI.toggle();   // start a session
check('screen held while session is on', awakeCalls.on >= 1);
const onBeforeUse = awakeCalls.on;
dispatch('pointerdown');   // a tap while the session is on
check('tap during a session holds the screen', awakeCalls.on > onBeforeUse);
T.stop(false);
const pokeBefore = awakeCalls.poke;
dispatch('pointerdown');   // a tap after the session ended
check('tap after the session restarts the 20 s countdown', awakeCalls.poke > pokeBefore);
awakeWant = false;
const pokeBefore2 = awakeCalls.poke, onBefore2 = awakeCalls.on;
dispatch('pointerdown');   // no lock held at all
check('no lock held: taps do nothing', awakeCalls.poke === pokeBefore2 && awakeCalls.on === onBefore2);

// ---- 8. handleTurn unchanged ----
const d = T.handleTurn({ say: 'hi', command: 'search', search: { products: [{ title: 'x' }], total: 1, query: 'q' } });
check('handleTurn still parses a search turn', d.speak === 'hi' && d.results && d.results.total === 1);

// ---- 9. a slow search that outlasts the session still shows and reads (Dec 6 fix 4) ----
AI.toggle();   // tap to listen again
check('late-turn session starts', T.active() === true);
const longBefore = spoken.filter((x) => x === LONG_ANSWER).length;
recInstance.fire('running shoes', true);   // final: the turn goes to the server
T.stop(true, true);   // the idle timer ends the session while the search is still on its way
await tick(80);
const longAfter = spoken.filter((x) => x === LONG_ANSWER).length;
check('a turn that finishes after the session ended is still read', longAfter === longBefore + 1);

// ---- cleanup: no timers left running ----
if (T.active()) T.stop(false);
console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
