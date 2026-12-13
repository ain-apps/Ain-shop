// Fast start, option B: the listening beeps (test copy only).
// beeps.js watches the page's ai-on class: HIGH 880 Hz / 300 ms when
// listening starts, LOW 440 Hz / 300 ms when it stops. The test copy
// never had beeps.js at all — it is copied byte-identical from the
// shared tree, and the script tag goes in before ai.js (ai.js used to
// overwrite window.BAIN_BEEPS; it now merges instead).
// Run: node tests/test-beeps.mjs
import fs from 'fs';
import { fileURLToPath } from 'url';
import path from 'path';

const dir = path.dirname(fileURLToPath(import.meta.url));
const src = fs.readFileSync(path.join(dir, '..', 'site', 'beeps.js'), 'utf8');

let pass = 0, fail = 0;
function check(name, cond, extra) {
  if (cond) { pass++; console.log('PASS ' + name); }
  else { fail++; console.log('FAIL ' + name + (extra ? ' — ' + extra : '')); }
}

// Node: no document, no Audio — beeps.js records what it WOULD play in
// played[] and exposes the same API the page uses.
globalThis.document = undefined;
const store = {};
globalThis.localStorage = {
  getItem: (k) => (k in store ? store[k] : null),
  setItem: (k, v) => { store[k] = String(v); },
  removeItem: (k) => { delete store[k]; },
};
eval(src);
const B = globalThis.BAIN_BEEPS;

check('beeps module loads and exposes the API', !!(B && B.playHigh && B.playLow && B.prime && B.silenceNext && B.clearSilence && B.setOn && B.on));
check('high beep is 880 Hz for 300 ms, low beep 440 Hz for 300 ms', B.HIGH === 880 && B.LOW === 440 && B.DUR === 300);
check('beeps are on by default', B.on() === true);

// A valid WAV is built for each pitch: RIFF header, 48 kHz, 16-bit mono,
// and the requested length (0.3 s = 14400 samples).
const wav = Buffer.from(B._buildWav(880, 300));
check('high beep builds a 0.3 s WAV', wav && wav.length === 44 + 14400 * 2 && wav.toString('ascii', 0, 4) === 'RIFF' && wav.toString('ascii', 8, 12) === 'WAVE');
const wavLow = Buffer.from(B._buildWav(440, 300));
check('low beep builds a different WAV (different pitch)', wavLow && wavLow.length === wav.length && !wavLow.equals(wav));

// The class change is the beep: false -> true plays HIGH, true -> false plays LOW.
B.played.length = 0;
B._stateChange(true);
check('listening start plays the high beep', B.played.length === 1 && B.played[0].freq === 880 && B.played[0].ms === 300);
B._stateChange(false);
await new Promise((r) => setTimeout(r, 500));   // Dec 12: low beep waits 400 ms (dual-tone guard)
check('listening stop plays the low beep', B.played.length === 2 && B.played[1].freq === 440 && B.played[1].ms === 300);
B._stateChange(false);
check('no change in state plays no beep', B.played.length === 2);
// Dec 12 dual-tone guard: stop immediately followed by start = high only, no low.
B.played.length = 0;
B._stateChange(true); B._stateChange(false); B._stateChange(true);
await new Promise((r) => setTimeout(r, 500));
check('handover stop-start plays no low beep (no dual tone)', B.played.filter((x) => x.freq === 440).length === 0 && B.played.filter((x) => x.freq === 880).length === 2);

// silenceNext (the auto-listen path) swallows exactly one start beep.
B._stateChange(false);
await new Promise((r) => setTimeout(r, 500));
B.played.length = 0;
B.silenceNext();
B._stateChange(true);
check('silenceNext swallows one start beep', B.played.length === 0);
B._stateChange(false);
await new Promise((r) => setTimeout(r, 500));
B._stateChange(true);
check('the next start beeps again', B.played.length === 2 && B.played[1].freq === 880);
B.clearSilence();
B._stateChange(false);

// Off means off.
B.played.length = 0;
B.setOn(false);
B._stateChange(true);
B._stateChange(false);
check('beeps off plays nothing', B.played.length === 0);
B.setOn(true);
B._stateChange(true);
check('beeps back on plays again', B.played.length === 1 && B.played[0].freq === 880);

console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
