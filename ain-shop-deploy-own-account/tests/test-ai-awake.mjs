// Screen awake: the 20-second rule (v43).
// Tests ain-shop-shared/web/ai.js BAIN_AWAKE with a stubbed Wake Lock:
// on() holds the screen, poke() arms a 20-second release, off() releases
// at once. NO live calls, NO network. Run: node tests/test-ai-awake.mjs
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const dir = path.dirname(fileURLToPath(import.meta.url));
const src = fs.readFileSync(path.join(dir, '..', '..', 'ain-shop-shared', 'web', 'ai.js'), 'utf8');

let pass = 0, fail = 0;
function check(name, cond, extra) {
  if (cond) { pass++; console.log('PASS ' + name); }
  else { fail++; console.log('FAIL ' + name + (extra ? ' — ' + extra : '')); }
}

globalThis.window = globalThis;
globalThis.addEventListener = () => {};
globalThis.removeEventListener = () => {};
const store = {};
globalThis.localStorage = { getItem: (k) => (k in store ? store[k] : null), setItem: (k, v) => { store[k] = String(v); } };
globalThis.document = {
  visibilityState: 'visible', hidden: false,
  addEventListener: () => {},
  createElement: () => ({ setAttribute: () => {}, style: {}, play: () => Promise.resolve(), pause: () => {}, appendChild: () => {} }),
  body: { appendChild: () => {} },
};
const freshLock = () => ({ released: false, release: async function () { this.released = true; }, addEventListener: () => {} });
Object.defineProperty(globalThis, 'navigator', { value: {
  onLine: true, userAgent: 'NodeTest', maxTouchPoints: 0,
  wakeLock: { request: async () => freshLock() },
  mediaDevices: { getUserMedia: async () => ({ getTracks: () => [] }) },
}, configurable: true });
globalThis.speechSynthesis = { cancel: () => {}, speak: () => {}, getVoices: () => [] };
globalThis.SpeechSynthesisUtterance = class { constructor(t) { this.text = t; } };
globalThis.fetch = async () => ({ ok: false });

// fake timers: record setTimeout calls so the 20 s countdown can be fired at once
const timers = [];
const realSetTimeout = globalThis.setTimeout;
globalThis.setTimeout = (fn, ms, ...a) => { const id = timers.length; timers.push({ fn, ms, args: a, cleared: false }); return id; };
globalThis.clearTimeout = (id) => { if (timers[id]) timers[id].cleared = true; };

eval(src);
const W = globalThis.BAIN_AWAKE;
check('BAIN_AWAKE exposed with on/off/poke/state', !!(W && W.on && W.off && W.poke && W.state));
check('initial state: not wanted', W.state().want === false);

W.on();
await realSetTimeout(() => {}, 0);
check('on() marks wanted', W.state().want === true);
check('on() took the wake lock', W.state().held === true);

W.poke();   // a live call is NOT on (state off): poke must arm the 20 s release
const armed = timers.filter((t) => !t.cleared && t.ms === 20000);
check('poke() arms a 20 s release timer', armed.length === 1);
check('lock still held during the grace', W.state().held === true);
armed[0].fn();   // fire the 20 s timer at once
check('after 20 s of no use the lock is released', W.state().want === false && W.state().held === false);

W.on();
await realSetTimeout(() => {}, 0);
W.on();   // second on() while held: must not arm anything weird
check('on() while held keeps the lock', W.state().held === true);
W.off();
check('off() releases at once', W.state().want === false && W.state().held === false);

console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
