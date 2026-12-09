// Verdict gate for node-less queries (Dec 9, 2026): live, "perfume" and
// "diecast cars" returned 0 because the query type has no node in
// CATEGORY_VOCABULARY, so headNounConfirms() returned false however
// exact the title was — while "bras" (a node) passed. The literal head
// match must not need a vocabulary node. Also: titleHeadNoun must strip
// trailing "by <brand>" attributions ("... Cars by Auto World" -> "car")
// and spaced " / ..." variant groups, without touching "1/64" fractions.
// Guards: the 10 known junk titles must still fail (see
// test-searchcore-verdict.mjs — the full suite re-runs there).
// Plain Node, no network. Run: node tests/test-searchcore-nodeless.mjs
import { parseQueryAttrs } from '../site/attributes.js';
import { toCandidate, verdictFor, titleHeadNoun } from '../site/searchcore.js';

let pass = 0, fail = 0;
function check(name, cond, detail) {
  if (cond) { pass++; } else { fail++; console.log(`FAIL: ${name} — ${detail || ''}`); }
}
function verdict(title, query, category = '') {
  return verdictFor(toCandidate({ title, category }), parseQueryAttrs(query));
}

// ---- titleHeadNoun strips ----
check('head perfume', titleHeadNoun('Floral Perfume') === 'perfume', titleHeadNoun('Floral Perfume'));
check('head cars by brand', titleHeadNoun('Auto World Premium 2025 Release 3 Set A of 6 pieces 1/64 Diecast Model Cars by Auto World') === 'car', titleHeadNoun('Auto World Premium 2025 Release 3 Set A of 6 pieces 1/64 Diecast Model Cars by Auto World'));
check('head cars by motormax', titleHeadNoun('Lamborghini Murcielago Roadster Orange 1/24 Diecast Model Car by Motormax') === 'car', titleHeadNoun('Lamborghini Murcielago Roadster Orange 1/24 Diecast Model Car by Motormax'));
check('head fraction survives', titleHeadNoun('Set A of 6 pieces 1/64 Diecast Model Cars') === 'car', titleHeadNoun('Set A of 6 pieces 1/64 Diecast Model Cars'));
check('head slash variant stripped', titleHeadNoun('FUSION Grip ST Golf Shoes Puma black / puma silver / 9.5') === 'puma' || titleHeadNoun('FUSION Grip ST Golf Shoes Puma black / puma silver / 9.5') === 'black', titleHeadNoun('FUSION Grip ST Golf Shoes Puma black / puma silver / 9.5'));
check('head shoes clean', titleHeadNoun('FUSION Grip ST Golf Shoes') === 'shoe', titleHeadNoun('FUSION Grip ST Golf Shoes'));
check('head bra still', titleHeadNoun('Bali Lace n Smooth 2-Ply Seamless Underwire Bra 3432') === 'bra', titleHeadNoun('Bali Lace n Smooth 2-Ply Seamless Underwire Bra 3432'));
check('head warmer still accessory', titleHeadNoun('Baby Bottle Warmer 8oz') === 'warmer', titleHeadNoun('Baby Bottle Warmer 8oz'));

// ---- node-less queries pass on exact titles ----
const v1 = verdict('Floral Perfume', 'perfume');
check('perfume passes', v1.verdict >= 1, `verdict ${v1.verdict} ${v1.why}`);
const v2 = verdict('Fcuk 3 Perfume - 3.4 oz.', 'perfume');
check('perfume dash passes', v2.verdict >= 1, `verdict ${v2.verdict} ${v2.why}`);
const v3 = verdict('Auto World Premium 2025 Release 3 Set A of 6 pieces 1/64 Diecast Model Cars by Auto World', 'diecast cars');
check('diecast cars passes', v3.verdict >= 1, `verdict ${v3.verdict} ${v3.why}`);
const v4 = verdict('Lamborghini Murcielago Roadster Orange 1/24 Diecast Model Car by Motormax', 'diecast cars');
check('diecast car singular passes', v4.verdict >= 1, `verdict ${v4.verdict} ${v4.why}`);
const v5 = verdict('FUSION Grip ST Golf Shoes', 'golf shoes');
check('golf shoes clean passes', v5.verdict >= 1, `verdict ${v5.verdict} ${v5.why}`);

// ---- junk still fails (node-less queries must not open the gate) ----
const j1 = verdict('Perfume Oil Burner', 'perfume');
check('perfume burner fails', j1.verdict === 0, `verdict ${j1.verdict} ${j1.why}`);
const j2 = verdict('Car Air Freshener', 'diecast cars');
check('car freshener fails', j2.verdict === 0, `verdict ${j2.verdict} ${j2.why}`);
const j3 = verdict('Baby Bottle Warmer', 'baby bottles');
check('bottle warmer still fails', j3.verdict === 0, `verdict ${j3.verdict} ${j3.why}`);
const j4 = verdict('BRA Infinity Frypan', 'bras');
check('bra frypan still fails', j4.verdict === 0, `verdict ${j4.verdict} ${j4.why}`);
const j5 = verdict('Golf Shoe Cleaner', 'golf shoes');
check('golf shoe cleaner fails', j5.verdict === 0, `verdict ${j5.verdict} ${j5.why}`);

console.log(`test-searchcore-nodeless: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
