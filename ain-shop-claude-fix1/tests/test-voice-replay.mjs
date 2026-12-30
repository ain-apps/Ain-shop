// AIN Shop test 145 (item 1) — voice replay rig: 60 synthetic clips through the REAL web voice rules.
//   node tests/test-voice-replay.mjs        (offline, 0 cents; synthetic audio — NOT proof from a phone)
// Gates: G1 barge-in/interrupt, G2 silence/noise never searches, G3 yes/right never searches,
//        G4 real requests still search, G5 parity fixture parity/replay60.json is current (Android
//        VoiceReplayParityTest runs the same 60 through Kotlin and must give identical answers).
import fs from 'node:fs'; import vm from 'node:vm'; import path from 'node:path'; import { fileURLToPath } from 'node:url';
import { buildClips } from './lib-voice-replay.mjs';
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const FILES = path.resolve(ROOT, '..');
const doc = { addEventListener() {}, removeEventListener() {}, getElementById() { return null; }, querySelector() { return null; }, querySelectorAll() { return []; }, createElement() { return { style: {}, setAttribute() {}, appendChild() {} }; }, body: null, documentElement: { lang: 'en' } };
const store = {};
const c = { console: { log() {}, warn() {}, error() {}, info() {} }, Math, JSON, Date, Promise, URL, URLSearchParams, Float32Array, Float64Array, Int16Array, encodeURIComponent, decodeURIComponent,
  setTimeout() { return 0; }, clearTimeout() {}, setInterval() { return 0; }, clearInterval() {}, document: doc, navigator: { userAgent: 'node' },
  localStorage: { getItem: (k) => (k in store ? store[k] : null), setItem: (k, v) => { store[k] = String(v); }, removeItem: (k) => { delete store[k]; } },
  dispatchEvent() {}, addEventListener() {}, removeEventListener() {} };
c.window = c; c.globalThis = c; c.self = c; vm.createContext(c);
for (const f of ['i18n.js', 'vcmd-i18n.js', 'intent.js', 'vcmd.js', 'noisegate.js', 'bargein.js', 'voicereplay.js']) vm.runInContext(fs.readFileSync(path.join(ROOT, f), 'utf8'), c, { filename: f });
const R = c.BAIN_VOICEREPLAY;
const clips = buildClips(c.BAIN_GATE);
let pass = 0, fail = 0;
const per = {};
for (const k of clips) {
  const out = R.replay(k); const s = R.score(k, out);
  per[k.gate] = per[k.gate] || { n: 0, ok: 0 }; per[k.gate].n++;
  if (s.ok) { per[k.gate].ok++; pass++; console.log(`  ok   ${k.id} ${k.gate} gate=${out.gate} cut=${out.cut}${out.cutWhy ? '(' + out.cutWhy + ')' : ''} search=${out.search} why=${out.why}`); }
  else { fail++; console.log(`  FAIL ${k.id} ${k.gate} ${s.detail}  ${JSON.stringify(out)}`); }
}
// G5: parity fixture current (made by make-parity-fixtures.mjs from these same clips)
const fx = path.join(FILES, 'ain-shop-android-app/app/src/test/resources/parity/replay60.json');
let g5 = false, g5d = 'missing';
if (fs.existsSync(fx)) {
  const cases = JSON.parse(fs.readFileSync(fx, 'utf8')).cases;
  const bad = cases.filter((x) => { const k = clips.find((y) => y.id === x.id); return !k || JSON.stringify(R.replay(k)) !== JSON.stringify(x.out); });
  g5 = cases.length === 60 && bad.length === 0; g5d = `${cases.length - bad.length}/${cases.length} fixture answers = web now`;
}
if (g5) pass++; else fail++;
console.log(`  ${g5 ? 'ok  ' : 'FAIL'} G5 parity fixture replay60.json: ${g5d}`);
console.log('\nper gate: ' + Object.entries(per).map(([g, v]) => `${g} ${v.ok}/${v.n}`).join(', ') + `, G5 ${g5 ? 'current' : 'STALE'}`);
console.log(`voice replay: ${pass} passed, ${fail} failed (60 synthetic clips — not proof from a phone)`);
process.exit(fail ? 1 : 0);
