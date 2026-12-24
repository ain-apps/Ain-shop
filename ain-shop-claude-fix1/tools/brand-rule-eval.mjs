// AIN Shop — Dec 24, 2026: measures the GENERAL sound-alike rule (hearing.js soundFix), not one brand.
//   - unseen mishearings: made by a program from every brand in the ONE list that is NOT an alias example
//     (split / join, vowel swap, double letter, ph<->f, c<->k, silent letter, ending s), in a short sentence
//   - false positives: every real request text in the test sets (golden-100, search-300, voice set, harness
//     queries), every catalog item word, names, numbers, common words -> must come out unchanged
// The alias example table (wholeitem.js BRAND_ALIAS) is switched OFF unless --alias on.
// Run: node tools/brand-rule-eval.mjs [--dir <web dir>] [--alias on|off] [--json out.json] [--show]
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
import { brandCases, FP_WORDS } from './brand-variants.mjs';

const HERE = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const arg = (k, d) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : d; };
const DIR = path.resolve(arg('--dir', HERE));
const ALIAS = arg('--alias', 'off') === 'on';
const SHOW = process.argv.includes('--show');
const c = { console }; c.window = c; c.globalThis = c; vm.createContext(c);
for (const f of ['wholeitem.js', 'hearvocab.js', 'hearing.js']) vm.runInContext(fs.readFileSync(path.join(DIR, f), 'utf8'), c, { filename: f });
const WI = c.BAIN_WHOLEITEM, H = c.BAIN_HEARING, V = c.BAIN_HEARVOCAB;
const ALIAS_TABLE = { ...WI.BRAND_ALIAS };
if (!ALIAS) WI.BRAND_ALIAS = {};               // read once, lazily, by hearing.js: switched off before the first call
const fix = (t) => H.soundFix(t).text;

// ---------------------------------------------------------------- the cases (shared with the parity fixtures)
const { targets, real, guarded, all, brandSet, itemSet, commonSet } = brandCases(WI, V, ALIAS_TABLE);
const byKind = {}, misses = [], wrong = [];
let ok = 0;
for (const x of real) {
  const k = byKind[x.kind] = byKind[x.kind] || { n: 0, ok: 0 }; k.n++;
  const out = fix(x.heard + ' for men');
  if (out === x.brand + ' for men') { ok++; k.ok++; }
  else if (out === x.heard + ' for men') misses.push(x);
  else wrong.push({ ...x, out });
}
// ---------------------------------------------------------------- false positives
const phr = JSON.parse(fs.readFileSync(path.join(HERE, 'tests/voice-set/phrases.json'), 'utf8'));
const texts = new Set();
JSON.parse(fs.readFileSync(path.join(HERE, 'tests/golden-100.json'), 'utf8')).items.forEach((x) => x.text && texts.add(x.text));
JSON.parse(fs.readFileSync(path.join(HERE, 'tests/search-300.json'), 'utf8')).cases.forEach((x) => x.q && texts.add(x.q));
(phr.lines || phr.phrases || phr.cases || []).forEach((x) => { if (x.said && !/brand/.test(x.cat || x.category || '')) texts.add(x.said); });
const { NAMES, COMMON, NUMS } = FP_WORDS;
const fpSet = [...texts].map((t) => ({ src: 'request', t }))
  .concat(V.words.map((t) => ({ src: 'item', t })), V.common.map((t) => ({ src: 'common', t })))
  .concat(NAMES.map((t) => ({ src: 'name', t })), COMMON.map((t) => ({ src: 'word', t })), NUMS.map((t) => ({ src: 'number', t })))
  .concat(NAMES.map((t) => ({ src: 'name', t: 'my son ' + t })), COMMON.map((t) => ({ src: 'word', t: t + ' for men' })));
const fp = [];
for (const x of fpSet) { const r = H.soundFix(x.t); if (r.changes.length && !r.changes.every((ch) => ch.kind === 'brand' && brandSet.has(ch.to) && false)) fp.push({ ...x, out: r.text, changes: r.changes }); }
// exact brands: every brand in the list said right comes out unchanged
const VARS = new Set(H.brandVariants ? H.brandVariants() : Object.keys(ALIAS_TABLE));
const exactBad = all.filter((b) => !VARS.has(b)).filter((b) => fix(b + ' for men') !== b + ' for men');
// the alias examples, as an extra (they are data the rule never reads when --alias off)
const aliasRes = Object.entries(ALIAS_TABLE).map(([k, v]) => ({ heard: k, want: v, out: fix(k + ' for men').replace(/ for men$/, '') }));
// why a variant stayed as heard (a guard on purpose) — only for reporting
const spellF = H.spell || ((x) => x);
const reason = (x) => {
  const hj = x.heard.replace(/ /g, ''), bj = x.brand.replace(/ /g, '');
  if (H.isKnown && x.heard.split(' ').every((p) => H.isKnown(p))) return 'all words known (guard: couch is not coach)';
  if (hj.length <= 4) return 'short word, 4 letters or less (guard: names / short words)';
  const ps = (a, b) => a + 's' === b || b + 's' === a || a + 'es' === b || b + 'es' === a;
  if (ps(hj, bj) || ps(spellF(hj), spellF(bj))) return 'brand +/- final s, short or an everyday word (guard)';
  if (spellF(hj)[0] !== spellF(bj)[0] && !(/[aeiou]/.test(spellF(hj)[0]) && /[aeiou]/.test(spellF(bj)[0]))) return 'first sound changes (soft c = s, not k)';
  if (x.heard.split(' ').some((p) => commonSet.has(p) && x.brand.split(' ').indexOf(p) < 0)) return 'small word at the edge (guard)';
  return 'real miss';
};
const missWhy = {}; misses.forEach((x) => { const r = reason(x); (missWhy[r] = missWhy[r] || []).push(x.heard); });
const eligible = real.length - misses.filter((x) => reason(x) !== 'real miss').length;
const res = {
  dir: path.relative(HERE, DIR) || '.', alias: ALIAS ? 'on' : 'off', brandsTested: targets.length,
  unseen: { n: real.length, fixed: ok, rate: +(ok / real.length).toFixed(3), unchanged: misses.length, wrongBrand: wrong.length, byKind },
  unchangedWhy: Object.fromEntries(Object.entries(missWhy).map(([k, v]) => [k, v.length])),
  eligibleRate: { n: eligible, fixed: ok, rate: +(ok / eligible).toFixed(3) },
  realMisses: missWhy['real miss'] || [],
  guardedVariants: guarded.length,
  falsePositives: { checked: fpSet.length, changed: fp.length, list: fp.map((x) => `${x.src}: "${x.t}" -> "${x.out}"`) },
  exactBrandsChanged: exactBad,
  aliasExamples: { n: aliasRes.length, fixed: aliasRes.filter((x) => x.out === x.want).length, misses: aliasRes.filter((x) => x.out !== x.want) },
};
if (SHOW) { res.missList = misses.map((x) => `${x.kind}: ${x.heard} (${x.brand})`); res.wrongList = wrong.map((x) => `${x.kind}: ${x.heard} -> ${x.out} (want ${x.brand})`); }
if (arg('--json')) fs.writeFileSync(arg('--json'), JSON.stringify(res, null, 1));
console.log(JSON.stringify(res, null, 1));
