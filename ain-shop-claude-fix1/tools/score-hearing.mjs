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
for (const f of ['wholeitem.js', 'hearvocab.js', 'hearing.js', 'bargein.js', 'profilememory.js']) {
  vm.runInContext(fs.readFileSync(path.join(ROOT, f), 'utf8'), c, { filename: f });
}
const H = c.BAIN_HEARING, WI = c.BAIN_WHOLEITEM, BI = c.BAIN_BARGEIN, PM = c.BAIN_PROFILE;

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
