// Singular/plural + word-boundary tests (design C.1, B.3):
// "bras"<->"bra", "bottles"<->"bottle", "shoes"<->"shoe"; "size" must NOT
// match "onesize"; "10" must NOT match 92110000 / 9211 0000; "bra" must
// NOT match "library" (boundary). Plain Node, no network.
import { parseQueryAttrs, normalizeWord, tokenize } from '../site/attributes.js';
import { toCandidate, verdictFor } from '../site/searchcore.js';

let pass = 0, fail = 0;
const failures = [];
function check(name, cond, detail) {
  if (cond) { pass++; }
  else { fail++; failures.push(`${name} — ${detail || ''}`); console.log(`FAIL: ${name} — ${detail || ''}`); }
}
function verdict(title, query, category, extra = {}) {
  return verdictFor(toCandidate({ title, category: category || '', ...extra }), parseQueryAttrs(query));
}

// ---- singular/plural stems (B.3 rule 2) ----
check('bras -> bra', normalizeWord('bras') === 'bra', normalizeWord('bras'));
check('bra -> bra', normalizeWord('bra') === 'bra', normalizeWord('bra'));
check('bottles -> bottle', normalizeWord('bottles') === 'bottle', normalizeWord('bottles'));
check('shoes -> shoe', normalizeWord('shoes') === 'shoe', normalizeWord('shoes'));
check('dresses -> dress', normalizeWord('dresses') === 'dress', normalizeWord('dresses'));
check('babies -> baby', normalizeWord('babies') === 'baby', normalizeWord('babies'));
check('panties -> panty', normalizeWord('panties') === 'panty', normalizeWord('panties'));
check('watches -> watch', normalizeWord('watches') === 'watch', normalizeWord('watches'));
check('men -> man (irregular)', normalizeWord('men') === 'man', normalizeWord('men'));
check('women -> woman (irregular)', normalizeWord('women') === 'woman', normalizeWord('women'));
check('glass keeps ss', normalizeWord('glass') === 'glass', normalizeWord('glass'));
check('dress keeps ss', normalizeWord('dress') === 'dress', normalizeWord('dress'));

{
  // Query "bras" finds a title that only says "Bra", and vice versa.
  const v1 = verdict('Classic T-Shirt Bra', 'bras', 'Bras');
  check('query bras finds title Bra', v1.verdict >= 1, `verdict=${v1.verdict}`);
  const v2 = verdict('Classic T-Shirt Bras', 'bra', 'Bras');
  check('query bra finds title Bras', v2.verdict >= 1, `verdict=${v2.verdict}`);
  const v3 = verdict('Baby Bottle Gen 2', 'baby bottle', 'Baby Bottles');
  check('query baby bottle (singular) finds Bottles', v3.verdict >= 1, `verdict=${v3.verdict}`);
  const v4 = verdict('Running Shoe', 'shoes', 'Shoes');
  check('query shoes finds title Shoe', v4.verdict >= 1, `verdict=${v4.verdict}`);
}

// ---- word boundaries: no substring matching anywhere (B.3 rule 1) ----
{
  // "size" must NOT match "onesize".
  const toks = tokenize('Blaklader 92110000 Beanie (9211 0000 4209 onesize)');
  check('onesize is one token, not size', toks.includes('onesize') && !toks.includes('size'), JSON.stringify(toks));
  const v = verdict('Blaklader 92110000 Beanie (9211 0000 4209 onesize)', "men's socks size 10", 'Headwear');
  check('beanie with SKU 92110000 is verdict 0 for socks size 10', v.verdict === 0, `verdict=${v.verdict} score=${v.score} why=${v.why}`);
}
{
  // "10" must NOT match the SKU digits 92110000 / 9211 0000.
  const v = verdict('Blaklader 92110000 Beanie', "men's socks size 10", 'Headwear');
  check('SKU 92110000 never matches size 10', v.verdict === 0, `verdict=${v.verdict} why=${v.why}`);
  const toks = tokenize('9211 0000 4209');
  check('SKU parts are their own tokens', toks.includes('9211') && toks.includes('0000') && !toks.includes('10'), JSON.stringify(toks));
}
{
  // "bra" must NOT match "library" (boundary).
  const v = verdict('Wooden Library Bookcase', 'bras', 'Furniture');
  check('bra does not match library', v.verdict === 0, `verdict=${v.verdict} why=${v.why}`);
  const toks = tokenize('Wooden Library Bookcase');
  check('library is one token', toks.includes('library') && !toks.includes('bra'), JSON.stringify(toks));
}
{
  // "screw" must NOT match "screwdriver" / "screwgun" (whole tokens).
  const v = verdict('DeWALT Drywall Screwgun', 'drywall screws', 'Drill Driver');
  check('screw does not match screwgun', v.verdict === 0, `verdict=${v.verdict} why=${v.why}`);
  const v2 = verdict('Cordless Electric Screwdriver', 'drywall screws', 'Tools');
  check('screw does not match screwdriver', v2.verdict === 0, `verdict=${v2.verdict} why=${v2.why}`);
}
{
  // "bottle" must NOT match "bottles" partially the other way — it does
  // match by the stem rule (that IS the rule), but must not match "bottleneck".
  const v = verdict('Bottleneck Guitar Slide', 'baby bottles', 'Music');
  check('bottle does not match bottleneck', v.verdict === 0, `verdict=${v.verdict} why=${v.why}`);
}
{
  // One-letter query words are not dropped silently from the stem rule:
  // "tv" still tokenises, and a title "TV" matches it.
  const toks = tokenize('Samsung TV 55 inch');
  check('tv tokenises', toks.includes('tv'), JSON.stringify(toks));
  const v = verdict('Samsung TV 55 inch', 'tv', 'Televisions');
  check('query tv finds title TV', v.verdict >= 1, `verdict=${v.verdict} score=${v.score}`);
}

console.log(`test-searchcore-plural: ${pass} passed, ${fail} failed`);
if (fail) { console.log('failures:'); for (const f of failures) console.log(' - ' + f); process.exit(1); }
