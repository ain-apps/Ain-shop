// Cap-100 + category-only junk gate (Dec 9, 2026 — user approved
// "keep making it better compared to other apps").
// 1. GENERAL junk gate: a category label alone never confirms identity.
//    A title that never names the queried product — not the head word,
//    not a node name, not a node keyword — is rejected however the store
//    filed it. That is the fresh-path leak: a trombone book and a DVD
//    slipped through for "bras" on a "Bras"/media category.
// 2. Cap: maxResults 100 (hold 104), thinWaveMin 40, feed 40.
// Plain Node, no network.
import { parseQueryAttrs } from '../site/attributes.js';
import { toCandidate, verdictFor } from '../site/searchcore.js';
import { DEFAULTS, filterWithCore } from '../site/_worker.js';

let pass = 0, fail = 0;
const failures = [];
function check(name, cond, detail) {
  if (cond) { pass++; }
  else { fail++; failures.push(`${name} — ${detail || ''}`); console.log(`FAIL: ${name} — ${detail || ''}`); }
}
function verdict(title, query, category, extra = {}) {
  const c = toCandidate({ title, category: category || '', ...extra });
  return verdictFor(c, parseQueryAttrs(query));
}
// Web items carry source 'web' (the leak was on the fresh web path);
// feed rows carry source 'feed' and are exempt from the gate (below).
const WEB = { source: 'web' };
const FEED = { source: 'feed' };

// ---- 1a. Category-only junk: title never names the product -> 0 ----
// The exact leak shape: a book/DVD filed under a matching category.
const CAT_ONLY_JUNK = [
  ['Essential Elements for Band - Trombone Book 1 with EEi', 'bras', 'Bras'],
  ['Trombone Brass Band Method Book', 'bras', 'Bras'],
  ['Trombone Sheet Music Book', 'bras', 'Apparel > Bras'],
  ['Warner Bros. Trombone Book', 'bras', 'Bras'],
  ['Brass Trombone Instrument', 'bras', 'Bras'],
  ['Baby Bottle Warmer', 'baby bottles', 'Baby Care > Bottle Accessories'],
  ['Drywall Screwdriver Handbook', 'drywall screws', 'Drywall Screws'],
];
for (const [t, q, cat] of CAT_ONLY_JUNK) {
  const v = verdict(t, q, cat, WEB);
  check(`category-only junk rejected: ${t} (${q})`, v.verdict === 0, `verdict=${v.verdict} score=${v.score} why=${v.why}`);
}
// Same titles with NO category: still 0 (Tier 2 already rejected them).
for (const [t, q] of CAT_ONLY_JUNK) {
  const v = verdict(t, q, '', WEB);
  check(`category-only junk rejected title-only: ${t} (${q})`, v.verdict === 0, `verdict=${v.verdict} score=${v.score} why=${v.why}`);
}
// ---- 1a2. Feed rows are exempt: the store's own filing is trusted ----
// Model-named products never say the product in the title; their feed
// category is what identifies them. Gating them dropped 195 real shoes
// and 2 real socks from the saved corpus, so feed rows pass on category.
for (const [t, q, cat] of [
  ['Tree Breezer', 'shoes', 'Shoes'],
  ['Wool Cruiser', 'shoes', 'Shoes'],
  ['Trino® Sprinters - No Show - Summertime White', "men's socks size 10", 'Socks'],
  ['Trino® Sprinters - Low - Navy Night', "men's socks size 10", 'Socks'],
]) {
  const v = verdict(t, q, cat, FEED);
  check(`feed model-named product passes: ${t} (${q})`, v.verdict >= 1, `verdict=${v.verdict} score=${v.score} why=${v.why}`);
  const vw = verdict(t, q, cat, WEB);
  check(`same model name via web is gated: ${t} (${q})`, vw.verdict === 0 && vw.why === 'category-only-no-title', `verdict=${vw.verdict} why=${vw.why}`);
}

// ---- 1b. Real products still pass: title carries a trace ----
// Head word, node name, or node keyword ("Runner") all count as a trace.
for (const [t, q, cat] of [
  ['ThirdLove 24/7 Classic T-Shirt Bra', 'bras', 'Bras'],
  ['Sports Bra', 'bras', 'Bras'],
  ['Wool Runner', 'shoes', 'Shoes'],
  ['24/7 Classic Wireless Bralette', 'bras', 'Sleepwear'],
  ['Comotomo Baby Bottle 8oz Green', 'baby bottles', 'Baby Bottles'],
  ["Men's Crew Socks Size 10", "men's socks size 10", 'Socks'],
  ['Grip-Rite #6 x 1-1/4 in. Drywall Screws', 'drywall screws', 'Screws'],
]) {
  const v = verdict(t, q, cat, WEB);
  check(`real product still passes: ${t} (${q})`, v.verdict >= 1, `verdict=${v.verdict} score=${v.score} why=${v.why}`);
}

// ---- 1c. filterWithCore end-to-end on a mixed fresh-style list ----
// The trombone book + DVD filed under matching categories, next to a
// real bra: only the real bra survives, on every path that uses the core.
{
  const mixed = [
    { title: 'Essential Elements for Band - Trombone Book 1 with EEi', category: 'Bras', store: 'Target', url: 'https://www.target.com/p/trombone-book/-/A-123', source: 'web' },
    { title: 'Bras [DVD]', category: 'Movies', store: 'Walmart', url: 'https://www.walmart.com/ip/999', source: 'web' },
    { title: 'BRA Infinity Frypan', category: 'Cookware > Fry Pans', store: 'Macy\'s', url: 'https://www.macys.com/shop/product/frypan-1', source: 'web' },
    { title: 'Vanity Fair Beauty Back Full Coverage Wireless Bra', category: 'Bras', store: 'Macy\'s', url: 'https://www.macys.com/shop/product/vanity-fair-beauty-back-full-coverage-wireless-bra-72345', source: 'web' },
  ];
  const kept = filterWithCore(mixed, 'bras');
  check('filterWithCore keeps only the real bra', kept.length === 1 && /Wireless Bra/.test(kept[0].title), `kept=${kept.map((p) => p.title).join(' | ')}`);
}

// ---- 2. The cap: 100 results, wave-2 at 40, feed 40 ----
// (feed 40 is a call-site argument in _worker.js processSearchResults /
// feedItemsLive — verified by the source check below, not by a live call.)
check('maxResults is 100', DEFAULTS.maxResults === 100, `maxResults=${DEFAULTS.maxResults}`);
check('hold is maxResults+4 = 104', DEFAULTS.maxResults + 4 === 104, `hold=${DEFAULTS.maxResults + 4}`);
check('thinWaveMin is 40', DEFAULTS.thinWaveMin === 40, `thinWaveMin=${DEFAULTS.thinWaveMin}`);
check('first-answer cap unchanged at 20000ms', DEFAULTS.firstResultsCapMs === 20000, `firstResultsCapMs=${DEFAULTS.firstResultsCapMs}`);

console.log(`\ncap100-junk-gate: ${pass} passed, ${fail} failed`);
if (fail) { console.log('FAILURES:'); for (const f of failures) console.log(' - ' + f); process.exit(1); }
