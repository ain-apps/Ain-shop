// AIN Shop test 145 (item 1) — the 60 synthetic clips of the voice replay rig.
// Each clip: synthetic 16 kHz PCM (deterministic: an LCG + harmonic "vowels"), cut into the gate's
// 40 ms windows every 20 ms through the REAL noisegate.js frame(), plus the recognizer's words.
// audio null = an iPhone (the gate is off on Apple devices: noisegate.js apple()) -> no frames.
// Expectations are written by hand here (what Nati wants), never derived from replay().
// Used by tests/test-voice-replay.mjs (web gates) and ain-shop-shared/tools/make-parity-fixtures.mjs
// (parity/replay60.json -> Android live/VoiceReplay.kt).
export const SR = 16000;
function lcg(seed) { let x = seed >>> 0; return () => { x = (Math.imul(x, 1664525) + 1013904223) >>> 0; return x / 4294967296 - 0.5; }; }
function seg(kind, ms, amp, seed) {
  const n = Math.round(ms * SR / 1000), r = lcg(seed), o = new Float64Array(n), f0 = 110 + (seed % 7) * 15;
  for (let i = 0; i < n; i++) {
    const t = i / SR; let v = 0;
    if (kind === 'voice') { const env = 0.6 + 0.4 * Math.sin(2 * Math.PI * 3 * t); for (let h = 1; h <= 12; h++) v += Math.sin(2 * Math.PI * f0 * h * t) / h; v = v * 0.45 * env; }
    else if (kind === 'noise') v = r() * 1.6;
    else if (kind === 'hum') v = Math.sin(2 * Math.PI * 60 * t) * 0.8 + r() * 0.3;
    else if (kind === 'click') v = i < 640 ? r() * 3 : 0;
    o[i] = v * amp;
  }
  return o;
}
// The sound kinds (verdicts measured with the real gate: voice/quiet -> voice, tv -> far, the rest -> noise)
export const AUDIO = {
  voice: [['silence', 400, 0], ['voice', 700, 0.3]],          // him, near the phone
  quiet: [['silence', 400, 0], ['voice', 700, 0.05]],         // a quiet / older voice, near
  short: [['silence', 400, 0], ['voice', 200, 0.3]],          // a short "no"
  tv: [['noise', 600, 0.05], ['voice', 800, 0.05]],           // a TV / people across the room
  fan: [['noise', 1100, 0.2]], hum: [['hum', 1100, 0.2]],     // steady noise
  cough: [['silence', 400, 0], ['click', 300, 0.6]],          // a cough / door / clap
  silence: [['silence', 1100, 0]],                            // nothing (muted / digital silence)
};
export function clipPcm(kind, seed) {
  const segs = AUDIO[kind], room = kind === 'silence' ? 0 : 0.004;
  const parts = segs.map(([k, ms, a], j) => seg(k, ms, a, seed * 31 + j * 7));
  const out = new Float64Array(parts.reduce((s, p) => s + p.length, 0)); let o = 0;
  for (const p of parts) { out.set(p, o); o += p.length; }
  const r = lcg(seed * 997 + 5); if (room) for (let i = 0; i < out.length; i++) out[i] += r() * room * 1.6;
  return Int16Array.from(out, (v) => Math.max(-32768, Math.min(32767, Math.round(v * 32767))));
}
export function framesOf(NG, pcm, hop = 20) {
  const st = {}, fr = [], H = hop * SR / 1000;
  for (let e = 1024; e <= pcm.length; e += H) {
    const f = NG.frame(Float32Array.from(pcm.subarray(e - 1024, e), (v) => v / 32768), SR, st, hop);
    if (f) fr.push({ lvl: f.lvl, voicing: f.voicing, snr: f.snr });
  }
  return fr;
}

const H1 = 'I found three red running shoes. Number one, Nike Pegasus, 129 dollars at Nike.';
const H2 = 'Do you want me to open Walmart?';
const H3 = 'I found two lamps. Do you want the red one or the blue one?';
const H4 = 'Say stop any time. Here are the top three.';
const W = (...a) => a.map((x) => Array.isArray(x) ? { text: x[0], final: !!x[1] } : { text: x, final: true });
// [id, gate, audio, her, herMs, duplex, words, askedYesNo, expect]
const RAW = [
  // G1 barge-in / interrupt (21)
  ['b01', 'G1', 'voice', H1, 2000, 'guarded', W('stop'), false, { cut: true, search: false }],
  ['b02', 'G1', null, H1, 2000, 'guarded', W('wait'), false, { cut: true, search: false, why: 'hush' }],
  ['b03', 'G1', null, H1, 2000, 'guarded', W(['find me', false], 'find me a lamp'), false, { cut: true, search: true, query: 'find me a lamp' }],
  ['b04', 'G1', null, H1, 2000, 'guarded', W('blue sandals'), false, { cut: true, search: true, query: 'blue sandals' }],
  ['b05', 'G1', null, H1, 2000, 'guarded', W('number one nike pegasus'), false, { cut: false, search: false, why: 'echo' }],
  ['b06', 'G1', null, H1, 200, 'guarded', W('three red running'), false, { cut: false, search: false, why: 'echo' }],
  ['b07', 'G1', 'fan', H1, 2000, 'guarded', [], false, { cut: false, search: false }],
  ['b08', 'G1', 'cough', H1, 2000, 'guarded', W('uh'), false, { cut: false, search: false }],
  ['b09', 'G1', null, H1, 2000, 'guarded', W('next'), false, { cut: true, search: false, why: 'command' }],
  ['b10', 'G1', null, H1, 2000, 'guarded', W('number two'), false, { cut: true, search: false, why: 'command' }],
  ['b11', 'G1', null, H1, 2000, 'full', W(['how much', false], 'how much is the second one'), false, { cut: true, search: true, query: 'how much is the second one' }],
  ['b12', 'G1', null, H3, 1500, 'guarded', W('the red one'), false, { cut: true, search: false, why: 'answer-choice' }],
  ['b13', 'G1', null, H3, 100, 'guarded', W('the red one or the blue one'), false, { cut: false, search: false, why: 'echo' }],
  ['b14', 'G1', null, H2, 1500, 'guarded', W('yes'), true, { cut: true, search: false, why: 'answer-yes' }],
  ['b15', 'G1', null, H2, 100, 'guarded', W('yes'), true, { cut: false, search: false, why: 'answer-yes' }],
  ['b16', 'G1', 'short', H1, 2000, 'guarded', W('no'), false, { cut: true, search: false }],
  ['b17', 'G1', null, H4, 100, 'guarded', W('stop'), false, { cut: false, search: false }],
  ['b18', 'G1', null, H4, 1500, 'guarded', W('stop'), false, { cut: true, search: false, why: 'hush' }],
  ['b19', 'G1', null, H1, 2000, 'guarded', W('red runnin shoe'), false, { cut: false, search: false, why: 'echo' }],
  ['b20', 'G1', 'voice', H1, 2000, 'guarded', W('cheaper ones please'), false, { cut: true, search: true, query: 'cheaper ones please' }],
  ['b21', 'G1', 'quiet', H1, 2000, 'guarded', W('stop talking'), false, { cut: true, search: false }],
  // G2 silence / noise never searches (14)
  ['s01', 'G2', 'silence', null, 0, 'guarded', [], false, { search: false, why: 'silence' }],
  ['s02', 'G2', 'fan', null, 0, 'guarded', [], false, { search: false }],
  ['s03', 'G2', 'hum', null, 0, 'guarded', [], false, { search: false }],
  ['s04', 'G2', 'cough', null, 0, 'guarded', W('uh'), false, { search: false, why: 'gate-drop' }],
  ['s05', 'G2', 'cough', null, 0, 'guarded', W('the'), false, { search: false, why: 'gate-drop' }],
  ['s06', 'G2', 'cough', null, 0, 'guarded', W('hmm'), false, { search: false }],
  ['s07', 'G2', 'tv', null, 0, 'guarded', [], false, { search: false }],
  ['s08', 'G2', 'tv', null, 0, 'guarded', W('ok so'), false, { search: false }],
  ['s09', 'G2', null, null, 0, 'guarded', [], false, { search: false, why: 'silence' }],
  ['s10', 'G2', 'silence', H1, 2000, 'guarded', [], false, { cut: false, search: false }],
  ['s11', 'G2', 'fan', H1, 2000, 'guarded', [], false, { cut: false, search: false }],
  ['s12', 'G2', 'voice', null, 0, 'guarded', [], false, { search: false, why: 'no-words' }],
  ['s13', 'G2', 'cough', null, 0, 'guarded', W(['uh', false]), false, { search: false }],
  ['s14', 'G2', null, null, 0, 'guarded', W(''), false, { search: false, why: 'silence' }],
  // G3 yes / right suppression (15)
  ['y01', 'G3', 'voice', null, 0, 'guarded', W('yes'), false, { search: false, why: 'bare-yes' }],
  ['y02', 'G3', 'voice', null, 0, 'guarded', W('right'), false, { search: false, why: 'bare-yes' }],
  ['y03', 'G3', null, null, 0, 'guarded', W("that's right"), false, { search: false, why: 'bare-yes' }],
  ['y04', 'G3', null, null, 0, 'guarded', W('yeah'), false, { search: false, why: 'bare-yes' }],
  ['y05', 'G3', null, null, 0, 'guarded', W('okay sure'), false, { search: false, why: 'bare-yes' }],
  ['y06', 'G3', null, null, 0, 'guarded', W('yes please'), false, { search: false, why: 'bare-yes' }],
  ['y07', 'G3', null, null, 0, 'guarded', W('uh huh'), false, { search: false, why: 'bare-yes' }],
  ['y08', 'G3', 'short', null, 0, 'guarded', W('correct'), false, { search: false, why: 'bare-yes' }],
  ['y09', 'G3', null, null, 0, 'guarded', W('right right'), false, { search: false, why: 'bare-yes' }],
  ['y10', 'G3', null, null, 0, 'guarded', W('no'), false, { search: false, why: 'bare-no' }],
  ['y11', 'G3', null, null, 0, 'guarded', W('yes'), true, { search: false, why: 'answer-yes' }],
  ['y12', 'G3', null, null, 0, 'guarded', W('right'), true, { search: false, why: 'answer-yes' }],
  ['y13', 'G3', null, null, 0, 'guarded', W('nope'), true, { search: false, why: 'answer-no' }],
  ['y14', 'G3', null, null, 0, 'guarded', W('ja'), false, { search: false, why: 'bare-yes' }],
  ['y15', 'G3', null, null, 0, 'guarded', W('כן'), false, { search: false, why: 'bare-yes' }],
  // G4 real requests still search (10)
  ['r01', 'G4', 'voice', null, 0, 'guarded', W('milk'), false, { search: true, query: 'milk' }],
  ['r02', 'G4', 'voice', null, 0, 'guarded', W(['red', false], 'red running shoes'), false, { search: true, query: 'red running shoes' }],
  ['r03', 'G4', null, null, 0, 'guarded', W('yes red shoes'), false, { search: true, query: 'yes red shoes' }],
  ['r04', 'G4', null, null, 0, 'guarded', W('right angle ruler'), false, { search: true, query: 'right angle ruler' }],
  ['r05', 'G4', null, null, 0, 'guarded', W('paper towels'), false, { search: true, query: 'paper towels' }],
  ['r06', 'G4', 'voice', null, 0, 'guarded', W('okay find me a lamp'), false, { search: true, query: 'okay find me a lamp' }],
  ['r07', 'G4', null, null, 0, 'guarded', W('dog food'), false, { search: true, query: 'dog food' }],
  ['r08', 'G4', 'tv', null, 0, 'guarded', W('black coffee maker'), false, { search: true, query: 'black coffee maker', why: 'search-caution' }],
  ['r09', 'G4', 'quiet', null, 0, 'guarded', W('eggs'), false, { search: true, query: 'eggs' }],
  ['r10', 'G4', null, null, 0, 'guarded', W('number 2 pencils'), false, { search: true, query: 'number 2 pencils' }],
];
export function buildClips(NG) {
  return RAW.map(([id, gate, audio, her, herMs, duplex, words, askedYesNo, expect], i) => ({
    id, gate, audio, her, herMs, duplex, hop: 20, words, askedYesNo, expect,
    frames: audio ? framesOf(NG, clipPcm(audio, 11 + i * 17)) : [],
  }));
}
