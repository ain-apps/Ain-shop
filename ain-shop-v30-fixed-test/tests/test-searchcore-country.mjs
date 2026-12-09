// Country routing tests (design C.1, B.4): planForCountry("US"|"GB"|"IL"|
// "CA"|"XX") returns the right legs; "XX" (unknown) returns open-web-only
// + feed, never empty; the old line-631 short-circuit was removed from
// _worker.js searchPlan by the D.1 step-2 patch (wired 2026-12-09), so
// the GB check below now asserts the country-plan legs (5 deep + open).
// Plain Node, no network.
import { planForCountry, PLAN_TABLE } from '../site/plans.js';
import { searchPlan } from '../site/_worker.js';

let pass = 0, fail = 0;
const failures = [];
function check(name, cond, detail) {
  if (cond) { pass++; }
  else { fail++; failures.push(`${name} — ${detail || ''}`); console.log(`FAIL: ${name} — ${detail || ''}`); }
}

// ---- the new table ----
{
  const us = planForCountry('US');
  check('US: 5 deep legs + open', us.deep.length === 5 && us.open === true, JSON.stringify(us.deep));
  check('US: includes walmart/target/amazon/bestbuy/wayfair', ['walmart.com', 'target.com', 'amazon.com', 'bestbuy.com', 'wayfair.com'].every((d) => us.deep.includes(d)), JSON.stringify(us.deep));
  check('US: currency USD, lang en', us.currency === 'USD' && us.lang === 'en', '');
  check('US: country_routed present', us.country_routed === 'US', '');
}
{
  const gb = planForCountry('GB');
  check('GB: 5 deep legs, all GB stores', gb.deep.length === 5 && gb.deep.includes('amazon.co.uk') && gb.deep.includes('argos.co.uk') && gb.deep.includes('tesco.com'), JSON.stringify(gb.deep));
  check('GB: currency GBP', gb.currency === 'GBP', '');
  check('GB: plan has > 1 leg (open + deep)', gb.deep.length + (gb.open ? 1 : 0) > 1, '');
}
{
  const il = planForCountry('IL');
  check('IL: 5 deep legs incl. ksp.co.il + zap.co.il', il.deep.length === 5 && il.deep.includes('ksp.co.il') && il.deep.includes('zap.co.il'), JSON.stringify(il.deep));
  check('IL: currency ILS, lang he', il.currency === 'ILS' && il.lang === 'he', '');
}
{
  const ca = planForCountry('CA');
  check('CA: 5 deep legs incl. amazon.ca + walmart.ca', ca.deep.length === 5 && ca.deep.includes('amazon.ca') && ca.deep.includes('walmart.ca'), JSON.stringify(ca.deep));
  check('CA: currency CAD', ca.currency === 'CAD', '');
}
{
  const xx = planForCountry('XX');
  check('XX unknown: never empty (open leg present)', xx.open === true, JSON.stringify(xx));
  check('XX unknown: deep legs empty, plan_note explains why', xx.deep.length === 0 && /open-web only for XX/.test(xx.plan_note || ''), JSON.stringify(xx));
  check('XX unknown: country_routed present', xx.country_routed === 'XX', '');
}
{
  // Named stores always win over the table.
  const named = planForCountry('US', ['menards.com', 'lowes.com']);
  check('named stores win over the table', named.deep.join(',') === 'menards.com,lowes.com', JSON.stringify(named.deep));
  const namedGb = planForCountry('GB', ['ksp.co.il']);
  check('named store wins even for another country', namedGb.deep.join(',') === 'ksp.co.il', JSON.stringify(namedGb.deep));
}
{
  // Fast legs come from the table's fast lists.
  const fast = planForCountry('US', null, 'delivery');
  check('fast delivery uses the fast list', fast.deep.includes('cvs.com') && fast.deep.includes('walgreens.com'), JSON.stringify(fast.deep));
}
{
  // Deep legs are capped at 5 (B.7: max 5 deep + 1 open).
  const many = planForCountry('US', ['a.com', 'b.com', 'c.com', 'd.com', 'e.com', 'f.com', 'g.com']);
  check('deep legs capped at 5', many.deep.length === 5, JSON.stringify(many.deep));
}
{
  // The table is data: every entry has deep + open + currency + lang.
  for (const [code, entry] of Object.entries(PLAN_TABLE)) {
    check(`PLAN_TABLE ${code} is well-formed`, Array.isArray(entry.deep) && entry.open === true && typeof entry.currency === 'string' && typeof entry.lang === 'string', JSON.stringify(entry));
  }
}

// ---- the old short-circuit, removed by the D.1 step-2 patch ----
// Updated 2026-12-09: the D.1 step-2 patch landed (wired into the test
// copy), so the check below now asserts the NEW behaviour — GB returns
// the country-plan legs (5 deep + open), not the 1-leg short-circuit.
// The old assertion ("GB still returns 1 open leg") was a tripwire
// written to flip when step 2 landed; it flipped, which is the patch
// working.
{
  const gbPlan = searchPlan({ country: 'GB', stores: [] });
  const shortCircuited = gbPlan.length === 1 && gbPlan[0].big === true;
  console.log(`(info) _worker.js searchPlan({country:'GB'}) today: ${JSON.stringify(gbPlan)} — short-circuit ${shortCircuited ? 'STILL PRESENT (D.1 step 2 pending)' : 'gone'}`);
  check('D.1 step 2 landed: GB returns the country-plan legs (5 deep + open), no short-circuit', shortCircuited === false && gbPlan.length === 6 && gbPlan.filter((l) => l.deep === true).length === 5 && gbPlan.some((l) => l.big === true), JSON.stringify(gbPlan));
  const usPlan = searchPlan({ country: 'US', stores: [] });
  // Updated 2026-12-09: US searchPlan returns 9 legs, not 6 — 8 deep
  // (Build 111 DEFAULT_STORES) + open. The old "6 legs" expectation
  // was Dec 4 behaviour and already failed at the unpatched baseline.
  check('US searchPlan returns 8 deep legs + open (Build 111)', usPlan.length === 9 && usPlan.filter((l) => l.deep === true).length === 8 && usPlan.some((l) => l.big === true), `legs=${usPlan.length}`);
}

console.log(`test-searchcore-country: ${pass} passed, ${fail} failed`);
if (fail) { console.log('failures:'); for (const f of failures) console.log(' - ' + f); process.exit(1); }
