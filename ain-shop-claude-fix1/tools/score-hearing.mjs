// AIN Shop — spoken test set scorer (Dec 24, 2026).
// Runs the REAL hearing rules (hearing.js pick / soundFix / numbers / personalFix / unsure,
// wholeitem.js isFragment, bargein.js isEchoOf / isStopWord, profilememory.js parse) on
// tests/voice-set/phrases.json and scores what she heard against what he meant.
//
//   node tools/score-hearing.mjs                       typed / simulated hearings (today)
//   node tools/score-hearing.mjs --heard results.json  recorded audio later: {"B01": "heard text", ...}
//   node tools/score-hearing.mjs --json                machine-readable summary
//
// Lines marked needs:"audio" (TV, fan, crowd) are listed but not scored on typed text:
// only real sound can judge them. No network, no recordings of anyone are stored here.
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const heardFile = args.includes('--heard') ? args[args.indexOf('--heard') + 1] : null;
const asJson = args.includes('--json');
const set = JSON.parse(fs.readFileSync(path.join(ROOT, 'tests/voice-set/phrases.json'), 'utf8'));
const recorded = heardFile ? JSON.parse(fs.readFileSync(heardFile, 'utf8')) : null;

const store = {};
const c = { console, Date, Math, JSON, String, Number, RegExp, Array, Object, Set, Map,
  localStorage: { getItem: (k) => (k in store ? store[k] : null), setItem: (k, v) => { store[k] = String(v); }, removeItem: (k) => { delete store[k]; } },
  setTimeout: () => 0, clearTimeout: () => {} };
c.window = c; c.globalThis = c; c.self = c;
vm.createContext(c);
c.Float32Array = Float32Array; c.Float64Array = Float64Array; c.navigator = { userAgent: 'node' };
for (const f of ['wholeitem.js', 'hearvocab.js', 'hearing.js', 'bargein.js', 'profilememory.js', 'noisegate.js']) {
  vm.runInContext(fs.readFileSync(path.join(ROOT, f), 'utf8'), c, { filename: f });
}
const H = c.BAIN_HEARING, WI = c.BAIN_WHOLEITEM, BI = c.BAIN_BARGEIN, PM = c.BAIN_PROFILE, NG = c.BAIN_GATE;

// Dec 24 noise cases. (1) gate: a simulated gate verdict for a finished turn -> what the app does
// (noisegate.js turnVerdict = Android NoiseGate.turnVerdict): ok | caution (maybe a TV) | drop.
function gateTurn(p, text) {
  const g = p.gate || {}, her = p.her || '';
  const fresh = !!text && !BI.isEchoOf(text, her) && BI.newWords(text, her).length > 0;
  const n = String(text || '').trim().split(/\s+/).filter(Boolean).length;
  return NG.turnVerdict({ verdict: g.verdict, words: n, fresh, busy: !!g.busy, askedYesNo: !!g.askedYesNo, noWords: !!g.noWords });
}
// (2) sim: SYNTHETIC sound (harmonic 'voice', a decaying noise 'cough', a 'click', a 'tv' voice, a 'fan' room) run
// through the REAL noisegate.js frame()/judge() at 48 kHz, 20 ms hops, 2048-sample windows (the page's analyser).
// Synthetic, not recordings: it checks the gate's rules, not a real room. No recordings of anyone.
function simulate(sim) {
  const sr = 48000, hop = sr * 0.02, N = 2048;
  let x = 987654321 >>> 0; const rnd = () => { x = (Math.imul(x, 1664525) + 1013904223) >>> 0; return x / 4294967296 - 0.5; };
  const roomMs = sim.roomMs || 1500, burstMs = sim.ms || 800, total = Math.round((roomMs + burstMs) * sr / 1000), start = roomMs * sr / 1000;
  const buf = new Float32Array(total), f0 = sim.f0 || 140; let ph = 0, ph2 = 0;
  for (let i = 0; i < total; i++) {
    const t = i / sr; let v = 0;
    if (sim.room === 'fan') v += rnd() * (sim.roomAmp || 0.02);
    else if (sim.room === 'hum') v += Math.sin(2 * Math.PI * 120 * t) * (sim.roomAmp || 0.02) + rnd() * 0.002;
    else v += rnd() * (sim.roomAmp || 0.002);
    if (i >= start) {
      const k = i - start;
      if (sim.burst === 'voice') { let q = 0; ph += 2 * Math.PI * f0 * (1 + 0.03 * Math.sin(2 * Math.PI * 5 * t)) / sr; for (let h = 1; h <= 15; h++) q += Math.sin(ph * h) / h; v += q * 0.4 * (sim.amp || 0.2) * Math.min(1, k / 2000) * (0.6 + 0.4 * Math.sin(2 * Math.PI * 4 * t) ** 2); }
      else if (sim.burst === 'cough') { if (k < sr * 0.25) v += rnd() * (sim.amp || 0.6) * Math.exp(-k / (sr * 0.08)); }
      else if (sim.burst === 'click') { if (k < sr * 0.01) v += rnd() * (sim.amp || 0.9); }
      else if (sim.burst === 'tv') { let q = 0; ph2 += 2 * Math.PI * (f0 + 60) * (1 + 0.05 * Math.sin(2 * Math.PI * 3 * t)) / sr; for (let h = 1; h <= 10; h++) q += Math.sin(ph2 * h) / h; v += q * 0.4 * (sim.amp || 0.02) * (0.5 + 0.5 * Math.sin(2 * Math.PI * 3 * t) ** 2) + rnd() * (sim.amp || 0.02) * 0.5; }
    }
    buf[i] = Math.max(-1, Math.min(1, v));
  }
  const st = {}, frames = [];
  for (let end = N; end <= total; end += hop) { const f = NG.frame(buf.subarray(end - N, end), sr, st, 20); if (f) { f.t = end / sr * 1000; frames.push(f); } }
  return NG.judge(frames.filter((f) => f.t >= roomMs - 100), 20);
}

const norm = (s) => String(s || '').toLowerCase().replace(/[’‘']/g, '').replace(/[^a-z0-9$.\u0590-\u05ff ]+/g, ' ').replace(/(?<!\d)\.|\.(?!\d)/g, ' ').replace(/\s+/g, ' ').trim();
function wordAccuracy(want, got) {   // 1 - word error rate (edit distance over words), floored at 0
  const a = norm(want).split(' ').filter(Boolean), b = norm(got).split(' ').filter(Boolean);
  if (!a.length) return b.length ? 0 : 1;
  const d = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)]);
  for (let j = 1; j <= b.length; j++) d[0][j] = j;
  for (let i = 1; i <= a.length; i++) for (let j = 1; j <= b.length; j++) d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
  return Math.max(0, 1 - d[a.length][b.length] / a.length);
}
// the same order as turntalk.js finalWithHearing: pick the best hearing, then his own words, then the numbers rule
function pipeline(p, alts) {
  const pk = H.pick(alts);
  let text = pk ? pk.text : '';
  if (p.words) text = H.personalFix(text, p.words).text;
  text = H.numbers(text).text;
  return { text, pick: pk };
}

const rows = [];
for (const p of set.phrases) {
  const alts = recorded ? (recorded[p.id] != null ? [{ text: String(recorded[p.id]), confidence: 0 }] : null) : p.hear;
  const r = { id: p.id, cat: p.cat, say: p.say };
  if (!alts) { r.status = 'no-recording'; rows.push(r); continue; }
  if (p.needs === 'audio' && !recorded) { r.status = 'needs-audio'; rows.push(r); continue; }
  const e = p.expect || {};
  const out = pipeline(p, alts);
  r.heard = alts[0].text; r.got = out.text;
  if ('text' in e) { r.want = e.text; r.accuracy = wordAccuracy(e.text, out.text); r.pass = norm(e.text) === norm(out.text); }
  else if ('fragment' in e) { r.want = 'fragment=' + e.fragment; r.got = 'fragment=' + WI.isFragment(alts[0].text); r.pass = WI.isFragment(alts[0].text) === e.fragment; }
  else if ('echo' in e) { const isE = !!BI.isEchoOf(alts[0].text, p.her); r.want = 'echo=' + e.echo; r.got = 'echo=' + isE; r.pass = isE === e.echo; }
  else if ('stop' in e) { const st = !!BI.isStopWord(alts[0].text); r.want = 'stop=' + e.stop; r.got = 'stop=' + st; r.pass = st === e.stop; }
  else if ('memory' in e) { const m = PM.parse(alts[0].text); const k = m ? m.kind : null; r.want = 'memory=' + e.memory; r.got = 'memory=' + k; r.pass = k === e.memory; }
  else if ('gate' in e) { const v = gateTurn(p, alts[0].text); r.want = 'gate=' + e.gate; r.got = 'gate=' + v; r.pass = v === e.gate; }
  else if ('verdict' in e) { const j = simulate(p.sim || {}); r.want = 'verdict=' + e.verdict; r.got = 'verdict=' + j.verdict + ' (' + j.voicedMs + 'ms voiced, ' + j.snr + ' dB)'; r.pass = j.verdict === e.verdict; }
  else if ('hintsFirst' in e) { const hl = H.listenHints(p.words ? p.words.map((w) => w.meant) : [], 80); r.want = 'first hint=' + e.hintsFirst; r.got = 'first hint=' + hl[0] + ' (' + hl.length + ')'; r.pass = hl[0] === e.hintsFirst && hl.length <= 80; }
  else if ('ask' in e) { const u = H.unsure(out.pick); r.want = 'ask=' + e.ask; r.got = 'ask=' + !!(u && u.ask) + (u && u.line ? ' "' + u.line + '"' : ''); r.pass = !!(u && u.ask) === e.ask; }
  else { r.status = 'not-scored'; }
  if (r.pass !== undefined) r.status = r.pass ? 'pass' : 'FAIL';
  rows.push(r);
}

const scored = rows.filter((r) => r.pass !== undefined);
const passed = scored.filter((r) => r.pass).length;
const acc = rows.filter((r) => r.accuracy !== undefined);
const meanAcc = acc.length ? acc.reduce((s, r) => s + r.accuracy, 0) / acc.length : 1;
const byCat = {};
for (const r of scored) { const b = byCat[r.cat] || (byCat[r.cat] = { pass: 0, total: 0 }); b.total++; if (r.pass) b.pass++; }
const summary = { source: recorded ? 'recorded:' + path.basename(heardFile) : 'typed', phrases: rows.length, scored: scored.length, passed, failed: scored.length - passed,
  needs_audio: rows.filter((r) => r.status === 'needs-audio').length, word_accuracy: Math.round(meanAcc * 1000) / 1000, by_category: byCat,
  failures: scored.filter((r) => !r.pass).map((r) => ({ id: r.id, say: r.say, heard: r.heard, want: r.want, got: r.got })) };

if (asJson) { console.log(JSON.stringify(summary, null, 2)); }
else {
  for (const r of rows) console.log(`${r.status === 'pass' ? 'ok  ' : r.status === 'FAIL' ? 'FAIL' : '--  '} ${r.id} [${r.cat}] ${r.status === 'FAIL' ? `heard "${r.heard}" -> got "${r.got}", want "${r.want}"` : r.status !== 'pass' ? r.status : ''}`);
  console.log(`\nvoice set (${summary.source}): ${passed}/${scored.length} pass, ${summary.needs_audio} need real audio, word accuracy ${summary.word_accuracy}`);
  for (const [k, v] of Object.entries(byCat)) console.log(`  ${k}: ${v.pass}/${v.total}`);
}
process.exitCode = 0;   // a scorer, not a gate: failures are findings to report, never hidden
