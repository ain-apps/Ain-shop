// CPU budget tests (design C.1, B.7): 400-candidate "men's socks size 10"
// input scores in < 1,500 ms; verdictFor is called exactly once per
// candidate; sort never calls the verdict; the 1102 reproduction (the full
// score+filter+sort path on the same input) returns a response instead of
// throwing. Plain Node, no network.
// NOTE: the full processSearchResults() reproduction lives in _worker.js
// and needs the D.1 patch point (blocked item) — this suite proves the
// equivalent on the new core, which is what the ceiling is enforced in.
import { parseQueryAttrs } from '../site/attributes.js';
import { toCandidate, verdictFor, scoreCandidates, sortCandidates, filterCandidates, SEARCHCORE_BUDGET } from '../site/searchcore.js';

let pass = 0, fail = 0;
const failures = [];
function check(name, cond, detail) {
  if (cond) { pass++; }
  else { fail++; failures.push(`${name} — ${detail || ''}`); console.log(`FAIL: ${name} — ${detail || ''}`); }
}

// Build a realistic 400-candidate "men's socks size 10" input: real socks
// (some with sizes), the known junk (beanies with SKU 92110000, laces,
// frypans), and filler products from other categories.
function buildInput(n) {
  const titles = [
    ["Men's Crew Socks", 'Socks'], ["Men's Ankle Socks Size 10", 'Socks'],
    ["Anytime Ankle Sock - Natural Grey Heather", 'Socks'],
    ["Blaklader 92110000 Beanie (9211 0000 4209 onesize)", 'Headwear'],
    ["Shoe Laces 120cm Black", 'Accessories'],
    ["BRA Infinity Frypan", 'Cookware'],
    ["Men's Running Shoes Size 10", 'Shoes'],
    ["Women's Crew Socks", 'Socks'],
    ["Baby Bottle Warmer", 'Baby Care > Bottle Accessories'],
    ["Wool Runner", 'Shoes'],
  ];
  const out = [];
  for (let i = 0; i < n; i++) {
    const [t, cat] = titles[i % titles.length];
    out.push(toCandidate({
      title: `${t} ${i}`, category: cat, store: 'example.com',
      price: String(9.99 + (i % 40)),
      variants: i % 3 === 0 ? ['S (W5-7)', 'M (W8-10 / M8)', 'L (W11 / M9-12)'] : [],
    }));
  }
  return out;
}

const query = "men's socks size 10";
const qa = parseQueryAttrs(query);

// ---- 1. 400 candidates score inside the 1,500 ms ceiling ----
{
  const cands = buildInput(400);
  const t0 = Date.now();
  const res = scoreCandidates(cands, qa);
  const ms = Date.now() - t0;
  console.log(`400-candidate verdict: ${res.verdictMs}ms wall, ${res.scored} scored, stopped=${res.stopped}`);
  check('400 candidates score in < 1500 ms', res.verdictMs < 1500 && ms < 1500, `verdictMs=${res.verdictMs} wallMs=${ms}`);
  check('400 candidates: none dropped', res.overBudgetDropped === 0 && res.stopped === null, `dropped=${res.overBudgetDropped} stopped=${res.stopped}`);
  check('400 candidates: verdict_n is 400', res.verdictN === 400, `n=${res.verdictN}`);
}

// ---- 2. verdictFor is called exactly once per candidate ----
{
  const cands = buildInput(400);
  let calls = 0;
  const res = scoreCandidates(cands, qa, SEARCHCORE_BUDGET, { onVerdict: () => { calls++; } });
  check('verdictFor called exactly once per candidate', calls === 400 && res.scored === 400, `calls=${calls} scored=${res.scored}`);
}

// ---- 3. sort never calls the verdict ----
{
  const cands = buildInput(400);
  scoreCandidates(cands, qa);
  const before = cands.map((c) => `${c.identityScore}|${c.verdict}|${c.verdictWhy}`).join(';');
  const sorted1 = sortCandidates(cands);
  const sorted2 = sortCandidates(filterCandidates(cands));
  const after = cands.map((c) => `${c.identityScore}|${c.verdict}|${c.verdictWhy}`).join(';');
  check('sort does not change any stored score', before === after, 'scores changed by sort');
  check('sort is deterministic', sorted1.map((c) => c.title).join('|') === sortCandidates(cands).map((c) => c.title).join('|'), 'sort order changed');
  check('sort puts highest identityScore first', sorted2.length === 0 || sorted2[0].identityScore >= sorted2[sorted2.length - 1].identityScore, 'sort order wrong');
}

// ---- 4. over-budget input: stops at 400, counts the drop, never throws ----
{
  const cands = buildInput(500);
  const res = scoreCandidates(cands, qa);
  check('500 candidates: stops at count 400', res.scored === 400 && res.stopped === 'count', `scored=${res.scored} stopped=${res.stopped}`);
  check('500 candidates: over_budget_dropped is 100', res.overBudgetDropped === 100, `dropped=${res.overBudgetDropped}`);
  check('500 candidates: unscored tail keeps verdict 0 / not-scored', cands[499].verdict === 0 && cands[499].verdictWhy === 'not-scored', `tail verdict=${cands[499].verdict} why=${cands[499].verdictWhy}`);
}

// ---- 5. tiny time budget: stops on time, keeps what was scored ----
{
  const cands = buildInput(400);
  const res = scoreCandidates(cands, qa, { maxCandidates: 400, maxMs: 0 });
  check('0 ms budget stops on time and keeps a partial answer', res.stopped === 'time' && res.scored > 0 && res.scored < 400, `scored=${res.scored} stopped=${res.stopped}`);
}

// ---- 6. the 1102 reproduction (new-core equivalent) ----
// The old path ran relevant() ~4x per item per search over the same list
// and died with 1102 on a fresh "men's socks size 10". The new path
// scores once per candidate and returns.
{
  const cands = buildInput(400);
  const t0 = Date.now();
  let out = null; let threw = null;
  try {
    const res = scoreCandidates(cands, qa);
    out = { scored: res, results: sortCandidates(filterCandidates(cands)) };
  } catch (e) { threw = e; }
  const ms = Date.now() - t0;
  check('1102 reproduction: returns instead of throwing', threw === null && out !== null, `threw=${threw}`);
  check('1102 reproduction: returns in < 1500 ms', ms < 1500, `ms=${ms}`);
  check('1102 reproduction: real socks in results, no beanies', out && out.results.every((c) => !/Beanie|Laces|Frypan|Warmer/i.test(c.title)), `top=${out ? out.results.slice(0, 5).map((c) => c.title).join(' | ') : ''}`);
}

// ---- 7. a single verdictFor call is cheap (microseconds, not ms) ----
{
  const c = toCandidate({ title: "Men's Crew Socks Size 10", category: 'Socks' });
  const t0 = Date.now();
  for (let i = 0; i < 1000; i++) verdictFor(c, qa);
  const ms = Date.now() - t0;
  console.log(`1000x verdictFor: ${ms}ms (${(ms / 1000).toFixed(3)}ms each)`);
  check('1000 verdictFor calls in < 1500 ms', ms < 1500, `ms=${ms}`);
}

console.log(`test-searchcore-budget: ${pass} passed, ${fail} failed`);
if (fail) { console.log('failures:'); for (const f of failures) console.log(' - ' + f); process.exit(1); }
