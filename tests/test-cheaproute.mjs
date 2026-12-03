// Cheap routing (test copy only): NO live calls, NO network, NO keys.
// Tests site/cheaproute.js. Run: node tests/test-cheaproute.mjs
import fs from 'fs';
import { fileURLToPath } from 'url';
import path from 'path';

const dir = path.dirname(fileURLToPath(import.meta.url));
const src = fs.readFileSync(path.join(dir, '..', 'site', 'cheaproute.js'), 'utf8');
eval(src);
const R = globalThis.BAIN_CHEAPROUTE;

let pass = 0, fail = 0;
function check(name, cond, extra) {
  if (cond) { pass++; console.log('PASS ' + name); }
  else { fail++; console.log('FAIL ' + name + (extra ? ' — ' + extra : '')); }
}

// ---------- models: best is the live site's ranking model, small is nano ----------
check('best model is the live ranking model gpt-4.1', R.BEST_MODEL === 'gpt-4.1');
check('small model is gpt-5.4-nano', R.SMALL_MODEL === 'gpt-5.4-nano');
check('threshold is 0.75', R.CONFIDENCE_THRESHOLD === 0.75);

// ---------- ranking ALWAYS goes to the best model ----------
check('route rank -> best', R.route('rank', {}).model === 'gpt-4.1');
check('route rank -> best even with low confidence input', R.route('rank', { confidence: 0.1 }).model === 'gpt-4.1');
check('route rank reason is ranking_needs_best', R.route('rank', {}).reason === 'ranking_needs_best');
check('unknown step fails safe to best', R.route('mystery', {}).model === 'gpt-4.1');

// ---------- parse: clear short query -> small model ----------
check('parse "red running shoes size 9" -> small',
  R.routeParse('red running shoes size 9', 0.95).model === 'gpt-5.4-nano');
check('parse "milk" -> small', R.routeParse('milk', 0.99).model === 'gpt-5.4-nano');
check('parse clear query, no confidence given -> small (tried first)',
  R.routeParse('blue jeans', null).model === 'gpt-5.4-nano');
check('route() parse step agrees', R.route('parse', { query: 'blue jeans', confidence: 0.9 }).model === 'gpt-5.4-nano');

// ---------- parse: hard / ambiguous query -> best model ----------
check('parse "best running shoes or hiking boots" -> best (ambiguous)',
  R.routeParse('best running shoes or hiking boots', 0.95).model === 'gpt-4.1');
check('parse "which is better, Nike or Adidas?" -> best',
  R.routeParse('which is better, Nike or Adidas?', 0.95).model === 'gpt-4.1');
check('parse vague gift request -> best',
  R.routeParse('something nice as a gift for my mother', 0.95).model === 'gpt-4.1');
check('parse long multi-constraint query -> best',
  R.routeParse('red waterproof running shoes size 9 under 80 dollars with good arch support for flat feet', 0.95).model === 'gpt-4.1');
check('hard route is marked escalated', R.routeParse('best running shoes or hiking boots', 0.95).escalated === true);

// ---------- parse: low confidence -> best model (escalation) ----------
check('parse clear query + confidence 0.5 -> best',
  R.routeParse('red shoes', 0.5).model === 'gpt-4.1');
check('parse clear query + confidence 0.74 -> best (below threshold)',
  R.routeParse('red shoes', 0.74).model === 'gpt-4.1');
check('parse clear query + confidence 0.75 -> small (at threshold, trusted)',
  R.routeParse('red shoes', 0.75).model === 'gpt-5.4-nano');
check('low-confidence route reason is low_confidence',
  R.routeParse('red shoes', 0.5).reason === 'low_confidence');

// ---------- determinism: same input -> same route ----------
check('deterministic: same query+confidence twice',
  JSON.stringify(R.routeParse('red running shoes size 9', 0.9)) === JSON.stringify(R.routeParse('red running shoes size 9', 0.9)));
check('deterministic: difficulty signals stable',
  JSON.stringify(R.difficultySignals('best shoes or boots?')) === JSON.stringify(R.difficultySignals('best shoes or boots?')));

// ---------- escalation is explicit and testable ----------
check('escalation: high confidence + valid parse -> no',
  R.needsEscalation({ confidence: 0.9, parsed: { product: 'shoes' } }).escalate === false);
check('escalation: low confidence -> yes, reason names it',
  (() => { const e = R.needsEscalation({ confidence: 0.4, parsed: { product: 'shoes' } }); return e.escalate === true && e.reasons.join(' ').indexOf('low_confidence') !== -1; })());
check('escalation: missing confidence -> yes',
  R.needsEscalation({ confidence: null, parsed: { product: 'shoes' } }).escalate === true);
check('escalation: invalid parse (no product) -> yes, reason names it',
  (() => { const e = R.needsEscalation({ confidence: 0.99, parsed: {} }); return e.escalate === true && e.reasons.join(' ').indexOf('missing_product') !== -1; })());
check('escalation: min above max -> yes',
  R.needsEscalation({ confidence: 0.99, parsed: { product: 'shoes', min_price: 90, max_price: 50 } }).escalate === true);

// ---------- validateParse ----------
check('validate: good parse is valid', R.validateParse({ product: 'shoes', max_price: 80, stores: ['Walmart'], language: 'en' }).valid === true);
check('validate: empty product invalid', R.validateParse({ product: '   ' }).valid === false);
check('validate: null parsed invalid', R.validateParse(null).valid === false);
check('validate: negative max_price invalid', R.validateParse({ product: 'shoes', max_price: -5 }).valid === false);
check('validate: bad language code invalid', R.validateParse({ product: 'shoes', language: 'english' }).valid === false);

// ---------- speak step: script comes from structured result, small model ----------
check('route speak -> small', R.route('speak', {}).model === 'gpt-5.4-nano');

// ---------- the router never changes a result: it returns only routing ----------
check('route result has no product/price fields',
  (() => { const r = R.route('parse', { query: 'shoes', confidence: 0.9 }); return r.model && r.reason && r.product === undefined && r.price === undefined; })());

// ---------- module hygiene ----------
check('no network / storage / keys', src.indexOf('fetch(') === -1 && src.indexOf('localStorage') === -1 && src.indexOf('api_key') === -1 && src.indexOf('Bearer') === -1);
check('no randomness or clock in routing', src.indexOf('Math.random') === -1 && src.indexOf('Date.now') === -1);

console.log(JSON.stringify({ total: pass + fail, passed: pass, failed: fail }));
if (fail) process.exit(1);
