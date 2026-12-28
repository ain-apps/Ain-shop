// AIN Shop — test 137 round 2 (Nati, Dec 27 2026): SYNTHETIC imperfect-English TEXT pairs, $0.
// TEST 138 ROUND 2 LABEL (Nati: accent training must be ACTUAL VOICE, not text only): these pairs are
// WORD/GRAMMAR TEXT TEST DATA, NOT accent training. No audio or voice is involved, so they say nothing
// about how a real accent is heard by a real microphone + transcriber. `not_accent_training: true`.
// No audio, no TTS, no paid service: a program rewrites the app's OWN words (the item vocabulary
// hearvocab.js and the ONE brand list wholeitem.js) the way an accent or a weak transcript does:
//   v/w swap · th -> d / t / s / z / f · r/l swap · dropped final consonant · final devoicing
//   (d->t, g->k, b->p, z->s) · short/long vowel (i/ee, u/oo) · h-dropping · word order ·
//   brand mishearings (the same patterns on brand names)
// Uses:
//   (a) a TEST SET: how many heard -> meant pairs the GENERAL rule (hearing.js soundFix) puts right,
//       per pattern, and how many it gets WRONG (changed to a different word). Word-order pairs are
//       checked on the search key (keyOf: the same words in any order = the same request).
//   (b) evidence for general sound-family rules — never a table of pairs.
// The pairs are DATA ONLY. They never enter the shared fixes (hearingfixes.js accepts only phones'
// own reports and the owner's yes), never the personal word list, and no app file loads them
// (tests/test-expanded-137.mjs checks this). `synthetic: true, never_apply: true` is in the file.
// Run: node tools/synth-accent.mjs [--dir <web dir>] [--write <out.json>] [--show N] [--json]
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
import { brandCases } from './brand-variants.mjs';

const HERE = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const arg = (k, d) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : d; };

export function loadHearing(dir) {
  const c = { console }; c.window = c; c.globalThis = c; vm.createContext(c);
  for (const f of ['wholeitem.js', 'hearvocab.js', 'hearing.js']) vm.runInContext(fs.readFileSync(path.join(dir, f), 'utf8'), c, { filename: f });
  const ALIAS = { ...c.BAIN_WHOLEITEM.BRAND_ALIAS };
  c.BAIN_WHOLEITEM.BRAND_ALIAS = {};            // the alias examples are OFF: the general rule alone is measured
  return { WI: c.BAIN_WHOLEITEM, H: c.BAIN_HEARING, V: c.BAIN_HEARVOCAB, ALIAS };
}

// ---------------------------------------------------------------- the accent patterns (one word -> heard forms)
const PATTERNS = {
  'v-w': (w) => [w.replace(/v/g, 'w'), w.replace(/w/g, 'v')],
  'th': (w) => /th/.test(w) ? ['d', 't', 's', 'z', 'f'].map((x) => w.replace(/th/g, x)) : [],
  'r-l': (w) => [w.replace(/r/g, 'l'), w.replace(/l/g, 'r')],
  'drop-final': (w) => /[^aeiouys]$/.test(w) && w.length >= 5 ? [w.slice(0, -1)] : [],
  'devoice-final': (w) => { const m = { d: 't', g: 'k', b: 'p', z: 's', v: 'f' }; const l = w.slice(-1); return m[l] ? [w.slice(0, -1) + m[l]] : []; },
  'vowel-length': (w) => [w.replace(/ee/g, 'i'), w.replace(/oo/g, 'u'), w.replace(/(?<=[^aeiou])i(?=[^aeiou])/, 'ee')],
  'h-drop': (w) => /^h/.test(w) ? [w.slice(1)] : [],
};
const uniq = (a) => [...new Set(a)];

export function makePairs(WI, V, ALIAS) {
  const { targets } = brandCases(WI, V, ALIAS);
  const items = uniq((V.words || []).filter((w) => /^[a-z]{5,}$/.test(w))).sort();
  const brands = uniq(targets.filter((b) => /^[a-z ]{5,}$/.test(b))).sort();
  const pairs = [];
  const push = (heard, meant, pattern, kind) => { if (heard && heard !== meant && /^[a-z ]+$/.test(heard)) pairs.push({ heard, meant, pattern, kind }); };
  for (const [name, f] of Object.entries(PATTERNS)) {
    for (const w of items) for (const h of uniq(f(w))) push(h, w, name, 'item');
    for (const b of brands) for (const h of uniq(f(b.replace(/ /g, '~')).map((x) => x.replace(/~/g, ' ')))) push(h, b, name, 'brand');
  }
  // word order: a colour / kind word said after the item ("shirt white" = "white shirt", "shoes running")
  const nouns = uniq(V.hintItems || []).filter((w) => /^[a-z]+$/.test(w));
  const mods = ['black', 'white', 'red', 'blue', 'green', 'pink', 'gray', 'brown', 'running', 'winter', 'rain', 'hiking', 'kids', 'baby'];
  for (const n of nouns) for (const m of mods) push(n + ' ' + m, m + ' ' + n, 'word-order', 'order');
  // dedupe heard->meant
  const seen = new Set();
  return pairs.filter((p) => { const k = p.heard + '>' + p.meant; if (seen.has(k)) return false; seen.add(k); return true; });
}

// Word order is judged by the REAL request reader (producttypes.js parseRequest: item type + colours).
let PR = null;
export async function useParser(dir) { PR = (await import(path.join(dir || HERE, 'producttypes.js'))).parseRequest; }
const sameRequest = (a, b) => { if (!PR) return a.split(' ').sort().join(' ') === b.split(' ').sort().join(' '); const x = PR(a), y = PR(b); return x.type === y.type && JSON.stringify(x.colors || []) === JSON.stringify(y.colors || []); };
export function evaluate(H, pairs) {
  const byPattern = {};
  const add = (p, k) => { const b = (byPattern[p.pattern] = byPattern[p.pattern] || { n: 0, fixed: 0, wrong: 0, unchanged: 0, eligible: 0, eligible_fixed: 0 }); b[k]++; b.n++; };
  const wrongs = [], misses = [];
  for (const p of pairs) {
    if (p.kind === 'order') {
      const same = sameRequest(p.heard, p.meant);
      add(p, same ? 'fixed' : 'unchanged'); if (!same) misses.push(p); continue;
    }
    const heardKnown = p.heard.split(' ').every((x) => H.isKnown(x));
    const out = H.soundFix(p.heard).text;
    const b = (byPattern[p.pattern] = byPattern[p.pattern] || { n: 0, fixed: 0, wrong: 0, unchanged: 0, eligible: 0, eligible_fixed: 0 });
    if (!heardKnown) b.eligible++;
    if (out === p.meant) { add(p, 'fixed'); if (!heardKnown) b.eligible_fixed++; }
    else if (out !== p.heard) { add(p, 'wrong'); wrongs.push({ ...p, out }); }
    else { add(p, 'unchanged'); if (!heardKnown) misses.push(p); }
  }
  const tot = Object.values(byPattern).reduce((a, b) => ({ n: a.n + b.n, fixed: a.fixed + b.fixed, wrong: a.wrong + b.wrong, eligible: a.eligible + b.eligible, eligible_fixed: a.eligible_fixed + b.eligible_fixed }), { n: 0, fixed: 0, wrong: 0, eligible: 0, eligible_fixed: 0 });
  return { byPattern, total: tot, wrongs, misses };
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  const DIR = path.resolve(arg('--dir', HERE));
  const { WI, H, V, ALIAS } = loadHearing(DIR);
  await useParser(DIR);
  const pairs = makePairs(WI, V, ALIAS);
  const r = evaluate(H, pairs);
  const pct = (a, b) => (b ? Math.round((1000 * a) / b) / 10 : 0) + '%';
  console.log('synthetic pairs: ' + pairs.length + ' (dir ' + path.relative(process.cwd(), DIR) + ')');
  for (const [k, b] of Object.entries(r.byPattern)) console.log('  ' + k.padEnd(14) + ' n=' + String(b.n).padStart(5) + '  fixed ' + pct(b.fixed, b.n).padStart(6) + '  wrong ' + String(b.wrong).padStart(4) + '  (heard has an unknown word: ' + b.eligible + ', fixed ' + pct(b.eligible_fixed, b.eligible) + ')');
  console.log('  TOTAL          n=' + r.total.n + '  fixed ' + pct(r.total.fixed, r.total.n) + '  wrong ' + r.total.wrong + ' (' + pct(r.total.wrong, r.total.n) + ')  eligible fixed ' + pct(r.total.eligible_fixed, r.total.eligible));
  const show = Number(arg('--show', 0));
  if (show) { console.log('word-order misses:'); r.misses.filter((m) => m.kind === 'order').slice(0, show).forEach((m) => console.log('   ' + m.heard + '  (meant ' + m.meant + ')')); }
  if (show) { console.log('wrong samples:'); r.wrongs.slice(0, show).forEach((w) => console.log('   ' + w.heard + ' -> ' + w.out + '  (meant ' + w.meant + ', ' + w.pattern + ')')); }
  const out = arg('--write', null);
  if (out) {
    const doc = { format: 'ain-learning/synthetic-pairs@1', synthetic: true, never_apply: true, not_accent_training: true, data_kind: "word/grammar TEXT test data (spelling and word-order rewrites of the app's own words) — NOT accent or voice training: no audio, no voices, no real speakers", made: '2026-12-27', made_by: 'tools/synth-accent.mjs (no audio, no paid service)', note: 'TEST DATA ONLY: heard -> meant text pairs made by rewriting the app\'s own words the way accents / weak transcripts do. Never load these into a word list, a shared fix, or a search; they only measure general rules.', patterns: Object.keys(PATTERNS).concat(['word-order']), counts: Object.fromEntries(Object.entries(r.byPattern).map(([k, b]) => [k, b.n])), pairs: pairs.map((p) => [p.heard, p.meant, p.pattern, p.kind]) };
    fs.mkdirSync(path.dirname(path.resolve(out)), { recursive: true });
    fs.writeFileSync(path.resolve(out), JSON.stringify(doc) + '\n');
    console.log('wrote ' + out + ' (' + pairs.length + ' pairs)');
  }
  if (process.argv.includes('--json')) console.log(JSON.stringify({ total: r.total, byPattern: r.byPattern }));
}
