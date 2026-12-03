// Test-link speech harness (jsdom): replays the Dec 2 video sequence
// against the REAL test-link page file — tap, speak, search runs, the
// answer must actually sound; silence must stop the listen by itself.
// Usage: node test-testlink-speech.mjs <html-file> <label>
// Run for the fixed file AND for the pre-fix file from GitHub to show
// old-fails / new-passes. No network, no live search (116-item catalogue).
// Needs jsdom (not bundled with the test copy): npm install jsdom
// in a scratch dir, then run this file from there so node resolves it,
// e.g. cd /tmp/speech-test && npm install jsdom && node <this file> …
import fs from 'fs';
import { JSDOM, VirtualConsole } from 'jsdom';

const file = process.argv[2];
const label = process.argv[3] || file;
const html = fs.readFileSync(file, 'utf8');

let pass = 0, fail = 0;
function check(name, cond, extra) {
  if (cond) { pass++; console.log('PASS [' + label + '] ' + name); }
  else { fail++; console.log('FAIL [' + label + '] ' + name + (extra ? ' — ' + extra : '')); }
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// One fresh page per test, with the mocks the page needs.
function loadPage(mode) {
  // mode: { synth: 'normal'|'dot-stuck'|'first-stuck', dropEnd: bool }
  const spoken = [];       // every text handed to speechSynthesis.speak
  const started = [];      // texts whose onstart fired = actually audible
  let synthSpeaking = false;
  let synthQueue = [];
  let cancelCount = 0;
  let firstSpoken = false;
  let engineCleared = false; // a cancel cleared the stuck engine: it works again after
  function pump() {
    if (synthSpeaking || !synthQueue.length) return;
    const u = synthQueue[0];
    const stuck =
      (mode.synth === 'dot-stuck' && /^[^A-Za-z0-9]+$/.test(u.text)) ||
      (mode.synth === 'first-stuck' && !firstSpoken && !engineCleared);
    if (stuck) { synthSpeaking = true; return; } // never starts, never ends
    firstSpoken = true;
    synthSpeaking = true;
    const dur = Math.min(800, 60 + u.text.length * 8);
    setTimeout(() => { started.push(u.text); if (u.onstart) u.onstart(); }, 30);
    setTimeout(() => {
      synthQueue.shift();
      synthSpeaking = false;
      if (u.onend) u.onend();
      pump();
    }, 30 + dur);
  }
  const vc = new VirtualConsole();
  vc.on('jsdomError', () => {}); // jsdom "play() not implemented" noise
  const dom = new JSDOM(html, {
    url: 'https://ain-apps.github.io/Ain-shop/ain-shop-test-link.html',
    runScripts: 'dangerously',
    pretendToBeVisual: true,
    virtualConsole: vc,
    beforeParse(window) {
      // The first-visit tour auto-plays 1 s after load and would queue
      // its long intro ahead of the answer: mark it seen, as on the
      // shopper's own phone (he has used the page before).
      const lsStore = { ainshop_tour_seen: '1' };
      Object.defineProperty(window, 'localStorage', { value: {
        getItem: (k) => (k in lsStore ? lsStore[k] : null),
        setItem: (k, v) => { lsStore[k] = String(v); },
        removeItem: (k) => { delete lsStore[k]; },
        clear: () => { for (const k in lsStore) delete lsStore[k]; },
      } });
      window.SpeechSynthesisUtterance = class {
        constructor(t) { this.text = t; this.volume = 1; this.rate = 1; this.lang = ''; this.voice = null; this.onstart = null; this.onend = null; this.onerror = null; }
      };
      window.speechSynthesis = {
        get speaking() { return synthSpeaking; },
        get pending() { return synthQueue.length > 0; },
        getVoices: () => [{ name: 'Samantha', lang: 'en-US', default: true }],
        speak: (u) => { spoken.push(u.text); synthQueue.push(u); pump(); },
        cancel: () => { cancelCount++; engineCleared = true; synthQueue = []; synthSpeaking = false; },
        resume: () => {},
      };
      class FakeRecognition {
        constructor() {
          this.lang = ''; this.continuous = false; this.interimResults = false;
          this.listeners = {};
          window.__recog = this;
        }
        addEventListener(type, fn) { (this.listeners[type] = this.listeners[type] || []).push(fn); }
        _emit(type, ev) { (this.listeners[type] || []).forEach((fn) => { try { fn(ev); } catch (e) {} }); }
        start() { setTimeout(() => this._emit('start', {}), 30); }
        stop() { if (!mode.dropEnd) setTimeout(() => this._emit('end', {}), 30); }
        emitResult(transcript, isFinal) {
          this._emit('result', { resultIndex: 0, results: [{ isFinal: !!isFinal, 0: { transcript } }] });
        }
        emitEnd() { this._emit('end', {}); }
        emitError(code) { this._emit('error', { error: code }); }
      }
      window.SpeechRecognition = FakeRecognition;
      window.webkitSpeechRecognition = undefined;
      class FakeAudioContext {
        constructor() { this.state = 'running'; this.currentTime = 0; this.destination = {}; }
        resume() { return Promise.resolve(); }
        createOscillator() { return { type: '', frequency: { value: 0 }, connect() {}, start() {}, stop() {} }; }
        createGain() { return { gain: { setValueAtTime() {}, exponentialRampToValueAtTime() {} }, connect() {} }; }
      }
      window.AudioContext = FakeAudioContext;
      window.webkitAudioContext = FakeAudioContext;
    },
  });
  const { window } = dom;
  const doc = window.document;
  return {
    window, doc,
    spoken, started,
    get cancels() { return cancelCount; },
    speakBtn: doc.getElementById('speakBtn'),
    statusEl: doc.getElementById('status'),
    resultsEl: doc.getElementById('results'),
    listening: () => doc.getElementById('speakBtn').classList.contains('listening'),
    recog: () => window.__recog,
    close: () => dom.window.close(),
  };
}

const ANSWER_BITS = ['Laptop', 'First answer'];

// TEST 1 — the video sequence, healthy engine: tap, say "laptop", the
// search runs, the answer must actually sound.
{
  const p = loadPage({ synth: 'normal' });
  await sleep(200);
  p.speakBtn.click();
  await sleep(150);
  p.recog().emitResult('laptop', false);
  await sleep(2200);
  check('search result renders after a voice search', p.resultsEl.textContent.indexOf('Laptop') >= 0);
  check('spoken answer actually sounds after the search', p.started.some((t) => ANSWER_BITS.some((b) => t.indexOf(b) >= 0)),
    'started=' + JSON.stringify(p.started.slice(0, 4)));
  p.close();
}

// TEST 2a — iOS behaviour: a punctuation-only utterance never completes.
// The old "." prime sticks the queue; the fixed "Ready" prime does not.
{
  const p = loadPage({ synth: 'dot-stuck' });
  await sleep(200);
  p.speakBtn.click();
  await sleep(150);
  p.recog().emitResult('laptop', false);
  await sleep(6000);
  check('answer sounds even when a punctuation utterance would stick the engine',
    p.started.some((t) => ANSWER_BITS.some((b) => t.indexOf(b) >= 0)),
    'started=' + JSON.stringify(p.started.slice(0, 4)));
  p.close();
}

// TEST 2b — the engine itself is stuck from the first utterance: the
// recovery (guarded cancel + re-prime + retry) must still get the answer out.
{
  const p = loadPage({ synth: 'first-stuck' });
  await sleep(200);
  p.speakBtn.click();
  await sleep(150);
  p.recog().emitResult('laptop', false);
  await sleep(7000);
  check('answer sounds even when the first utterance sticks the engine',
    p.started.some((t) => ANSWER_BITS.some((b) => t.indexOf(b) >= 0)),
    'started=' + JSON.stringify(p.started.slice(0, 4)));
  p.close();
}

// TEST 3 — iOS drops the recognition end event after stop(): the held
// answer must still come out instead of sitting held forever.
{
  const p = loadPage({ synth: 'normal', dropEnd: true });
  await sleep(200);
  p.speakBtn.click();
  await sleep(150);
  p.recog().emitResult('laptop', true);
  await sleep(7500);
  check('held answer is forced out when the session never closes',
    p.started.some((t) => ANSWER_BITS.some((b) => t.indexOf(b) >= 0)),
    'started=' + JSON.stringify(p.started.slice(0, 4)));
  p.close();
}

// TEST 4 — silence: tap, say nothing, the listen must stop by itself
// instead of restarting silently for 45 seconds.
{
  const p = loadPage({ synth: 'normal' });
  await sleep(200);
  p.speakBtn.click();
  await sleep(150);
  for (let i = 0; i < 10; i++) {
    await sleep(1200);
    if (!p.listening()) break;
    if (p.recog()) p.recog().emitEnd();
  }
  await sleep(300);
  check('silent listen stops by itself (no 45-second silent loop)', !p.listening(),
    'status=' + JSON.stringify(p.statusEl.textContent.slice(0, 90)));
  check('silent stop says so out loud', p.started.some((t) => t.indexOf("didn't hear") >= 0),
    'started=' + JSON.stringify(p.started.slice(0, 4)));
  p.close();
}

console.log('\n[' + label + '] ' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
