// Verdict correctness (design C.1): the 10 junk titles -> verdict 0,
// Lansinoh -> >= 1, the Allbirds "Runner" -> >= 1, the 52-shoe category
// case, Tier 2 weak-flag behaviour, Tier 3 empty-title drop.
// Plain Node, imports only site/searchcore.js + site/attributes.js.
// No network, no Worker.
import { parseQueryAttrs } from '../site/attributes.js';
import { toCandidate, verdictFor, scoreCandidates, sortCandidates, filterCandidates } from '../site/searchcore.js';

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

// ---- the 10 junk titles (design B.1.3): all verdict 0 ----
const JUNK = [
  ['Baby Bottle Warmer', 'baby bottles', 'Baby Care > Bottle Accessories'],
  ['Baby Bottle Sterilizer and Dryer', 'baby bottles', 'Baby Care > Bottle Accessories'],
  ['Baby Bottle Pop Candy', 'baby bottles', 'Food > Candy'],
  ['Baby Bottle Brush Cleaning Set', 'baby bottles', 'Cleaning'],
  ['BRA Infinity Frypan', 'bras', 'Cookware > Fry Pans'],
  ['BRA Classic Frypan', 'bras', 'Cookware'],
  ['Bras [CD]', 'bras', 'Music'],
  ['SIM (BRA)', 'bras', 'Electronics > SIM'],
  ['Bra Organizer Drawer Divider', 'bras', 'Storage'],
  ['Drawer Bra Organizer Set', 'bras', 'Storage'],
];
for (const [t, q, cat] of JUNK) {
  const v = verdict(t, q, cat);
  check(`junk rejected: ${t} (${q})`, v.verdict === 0, `verdict=${v.verdict} score=${v.score} why=${v.why}`);
}
// Same 10 with NO category at all (Tier 2): still 0 — the title alone
// (head only, no other content word, no node keyword) is below the bar.
for (const [t, q] of JUNK) {
  const v = verdict(t, q, '');
  check(`junk rejected title-only: ${t} (${q})`, v.verdict === 0, `verdict=${v.verdict} score=${v.score} why=${v.why}`);
}

// ---- the Lansinoh case: real product the old gate lost ----
{
  const v = verdict('Lansinoh Breastfeeding Bottles 8oz', 'baby bottles', 'Baby > Feeding > Bottles');
  check('Lansinoh with category is exact', v.verdict === 2, `verdict=${v.verdict} score=${v.score} why=${v.why}`);
  check('Lansinoh score is 80+', v.score >= 80, `score=${v.score}`);
}
{
  const v = verdict('Comotomo Baby Bottle 8oz Green', 'baby bottles', 'Baby Bottles');
  check('Comotomo with category is exact', v.verdict === 2, `verdict=${v.verdict} score=${v.score}`);
}
{
  const v = verdict('ThirdLove 24/7 Classic T-Shirt Bra', 'bras', 'Bras');
  check('ThirdLove bra is verdict 1 (75)', v.verdict === 1 && v.score === 75, `verdict=${v.verdict} score=${v.score}`);
}

// ---- Allbirds "Runner": title never says "shoes", category does ----
{
  const v = verdict('Wool Runner', 'shoes', 'Shoes');
  check('Allbirds Runner found for shoes', v.verdict >= 1, `verdict=${v.verdict} score=${v.score}`);
  check('Allbirds Runner scores 55', v.score === 55, `score=${v.score}`);
}
// The 52-shoe category case: 52 Runner-titled rows, category Shoes.
{
  const cands = [];
  for (let i = 0; i < 52; i++) cands.push(toCandidate({ title: `Wool Runner ${i}`, category: 'Shoes', store: 'allbirds.com' }));
  const qa = parseQueryAttrs('shoes');
  scoreCandidates(cands, qa);
  const found = filterCandidates(cands).length;
  check('52 Allbirds Runners all found for shoes', found === 52, `found=${found}`);
}

// ---- Tier 2: title-only, higher bar + salvage flag ----
{
  const v = verdict('Lansinoh Breastfeeding Bottles 8oz', 'baby bottles', '');
  check('Tier 2 Lansinoh salvaged as weak', v.verdict === 1 && v.why === 'title-only:weak', `verdict=${v.verdict} why=${v.why} score=${v.score}`);
}
{
  const v = verdict('Baby Bottle Gen 2', 'baby bottles', '');
  check('Tier 2 plain bottle title (30) is below bar without keyword', v.verdict === 0, `verdict=${v.verdict} why=${v.why}`);
}
{
  // Head + 3 more content words reaches 40 without any category.
  const v = verdict('Baby Bottle Soft Green Newborn', 'baby bottles soft green newborn', '');
  check('Tier 2 head + 3 words reaches verdict 1', v.verdict === 1, `verdict=${v.verdict} score=${v.score} why=${v.why}`);
}
{
  // A title-only candidate can never be "exact" (verdict 2).
  const v = verdict('Baby Bottle Soft Green Newborn', 'baby bottles soft green newborn', '');
  check('Tier 2 never verdict 2', v.verdict !== 2, `verdict=${v.verdict}`);
}

// ---- Tier 3: no usable identity ----
{
  const v = verdict('', 'bras', 'Bras');
  check('empty title dropped', v.verdict === 0 && v.why === 'no-title', `why=${v.why}`);
}
{
  const v = verdict('92110000', "men's socks size 10", '');
  check('SKU-only title dropped', v.verdict === 0, `verdict=${v.verdict} why=${v.why}`);
}
{
  const v = verdict('Nike', 'shoes', '');
  check('brand-only title dropped', v.verdict === 0, `verdict=${v.verdict} why=${v.why}`);
}

// ---- GTIN join: same GTIN, confirmed identity, +30 ----
{
  const known = new Set(['123456789012']);
  const c = toCandidate({ title: 'Grip-Rite Drywall Screws', category: 'Screws', gtin: '123456789012' });
  const v = verdictFor(c, parseQueryAttrs('drywall screws'), { knownGtins: known });
  check('GTIN-confirmed identity scores higher', v.score >= 80 && v.verdict === 2, `score=${v.score} verdict=${v.verdict}`);
  const c2 = toCandidate({ title: 'Grip-Rite Drywall Screws', category: 'Screws', gtin: '999999999999' });
  const v2 = verdictFor(c2, parseQueryAttrs('drywall screws'), { knownGtins: known });
  check('unknown GTIN gets no bonus', v2.score < v.score, `unknown=${v2.score} known=${v.score}`);
}

// ---- sort/filter use stored numbers only ----
{
  const cands = [
    toCandidate({ title: 'BRA Infinity Frypan', category: 'Cookware' }),
    toCandidate({ title: 'ThirdLove 24/7 Classic T-Shirt Bra', category: 'Bras' }),
    toCandidate({ title: 'Wool Runner', category: 'Shoes' }),
  ];
  const qa = parseQueryAttrs('bras');
  scoreCandidates(cands, qa);
  const sorted = sortCandidates(filterCandidates(cands));
  check('filter+sort keeps only the real bra', sorted.length === 1 && /Bra/.test(sorted[0].title), `kept=${sorted.map((c) => c.title).join('|')}`);
}

// ---- Item 1 (Dec 9 fix): Tier 2 accessory leak — head-noun gate ----
// A title-only accessory carrying the head word + the queried
// measurement must NOT pass: its head noun ("cleaner"/"warmer") is not
// the queried product. The real title-only products still pass.
for (const t of ['Baby Bottle Cleaner 8oz', 'Baby Bottle Warmer 8oz']) {
  const v = verdict(t, 'baby bottles 8oz', '');
  check(`Tier 2 accessory rejected: ${t}`, v.verdict === 0, `verdict=${v.verdict} score=${v.score} why=${v.why}`);
}
{
  const v = verdict('Sheetrock Cleaner 1/2 in', 'half inch drywall', '');
  check('Tier 2 synonym-carrying accessory rejected: Sheetrock Cleaner', v.verdict === 0, `verdict=${v.verdict} score=${v.score} why=${v.why}`);
}
{
  const v = verdict('Breastfeeding Bottle Warmer 8oz', 'baby bottles 8oz', '');
  check('Tier 2 keyword-carrying accessory rejected: Breastfeeding Bottle Warmer', v.verdict === 0, `verdict=${v.verdict} score=${v.score} why=${v.why}`);
}
for (const [t, q] of [
  ['Drywall Panel 1/2 in x 4 ft x 8 ft', 'half inch drywall'],
  ['USG Sheetrock UltraLight Panels 1/2 in. x 4 ft. x 8 ft.', 'half inch drywall'],
  ["Men's Crew Socks Size 10", "men's socks size 10"],
  ['Baby Bottle 8oz', 'baby bottles 8oz'],
]) {
  const v = verdict(t, q, '');
  check(`Tier 2 real product still passes: ${t}`, v.verdict >= 1, `verdict=${v.verdict} score=${v.score} why=${v.why}`);
}

// ---- Item 2 (Dec 9 fix): vocabulary gaps ----
// (a) "bralette" is a bras-node name: the 3 Sleepwear-filed bralettes
// pass (cousin category + title head), and a title-only bralette passes.
{
  const v = verdict('24/7® Classic Wireless Bralette', 'bras', 'Sleepwear');
  check('bralette with Sleepwear category passes', v.verdict >= 1, `verdict=${v.verdict} score=${v.score} why=${v.why}`);
}
{
  const v = verdict('Seamless Stretch Cotton Wireless Bralette', 'bras', '');
  // Title-only, no category: a node name counts as a keyword (+5), not
  // as the head — a bare name token is ambiguous without confirming
  // evidence (see the "Trainer" watch case below), so this stays out.
  // The Sleepwear-filed bralettes above are the ones the fix recovers.
  check('title-only bralette stays out without category', v.verdict === 0, `verdict=${v.verdict} score=${v.score} why=${v.why}`);
}
{
  // "Trainer" is a shoes-node name AND a fitness-watch name: title-only,
  // with no category to confirm it, it must not pass for "shoes".
  const v = verdict('G-shock Power Trainer - Brown', 'shoes', 'Watches');
  check('title-only Trainer watch rejected for shoes', v.verdict === 0, `verdict=${v.verdict} score=${v.score} why=${v.why}`);
  const v2 = verdict('G-Shock Power Trainer - Gray', 'shoes', '');
  check('title-only Trainer watch rejected for shoes (no category)', v2.verdict === 0, `verdict=${v2.verdict} score=${v2.score} why=${v2.why}`);
}
// (b/c) "gypsum" is a drywall-node name and title matching consults
// node names, not just keywords: both synonym-titled panels pass.
for (const t of ['Gypsum Board 1/2 in x 4 ft x 8 ft', 'Plasterboard 1/2 in x 4 ft x 8 ft']) {
  const v = verdict(t, 'half inch drywall', '');
  check(`title-only synonym panel passes: ${t}`, v.verdict >= 1, `verdict=${v.verdict} score=${v.score} why=${v.why}`);
}

// ---- Item 3 (Dec 9 fix): combined categories ----
// "Hats, Socks & Mitts" lists several types, so on category evidence
// alone it is neutral: a baby hat must not pass for socks, while a
// size-10 sock filed under the same combined category still passes
// because its title head confirms the socks node.
{
  const v = verdict('Pimalu Baby Hat - Bows (0-3M)', "men's socks size 10", 'Hats, Socks & Mitts');
  check('baby hat under combined category rejected for socks', v.verdict === 0, `verdict=${v.verdict} score=${v.score} why=${v.why}`);
}
{
  const v = verdict("Men's Crew Socks Size 10", "men's socks size 10", 'Hats, Socks & Mitts');
  check('real sock under combined category still passes', v.verdict >= 1, `verdict=${v.verdict} score=${v.score} why=${v.why}`);
}

// ---- Item 3 (fix-3): comma / slash lists are combined too ----
// The '&' fix only split lists joined by '&' / 'and' inside a segment;
// ',' and '/' were segment separators, so "Shoes, Hats" resolved to
// the single shoes node and a hat passed on category evidence alone.
// The rule is now separator-general: a level listing several types is
// combined whatever joins the list. ',' and '/' inside one level split
// a list; '>' (and '\') is the hierarchy separator, not a list.
for (const cat of ['Shoes, Hats', 'Hats, Shoes', 'Shoes, Hats & Gloves', 'Shoes; Hats', 'Shoes and Hats', 'Shoes, Hats / Gloves']) {
  const v = verdict('Wool Beanie Hat', 'shoes', cat);
  check(`hat under comma/slash list rejected for shoes: ${cat}`, v.verdict === 0, `verdict=${v.verdict} score=${v.score} why=${v.why}`);
}
{
  const v = verdict('Cotton Gloves', 'shoes', 'Shoes / Gloves');
  check('gloves under slash list rejected for shoes: Shoes / Gloves', v.verdict === 0, `verdict=${v.verdict} score=${v.score} why=${v.why}`);
}
for (const cat of ['Socks, Hats', 'Hats, Socks']) {
  const v = verdict('Baby Hat 0-3M', "men's socks size 10", cat);
  check(`baby hat under comma list rejected for socks: ${cat}`, v.verdict === 0, `verdict=${v.verdict} score=${v.score} why=${v.why}`);
}
{
  // A real sock under a comma list still passes: the title head
  // confirms the socks node, exactly as under the '&' list above.
  const v = verdict("Men's Crew Socks Size 10", "men's socks size 10", 'Socks, Hats');
  check('real sock under comma list still passes', v.verdict >= 1 && v.score === 79, `verdict=${v.verdict} score=${v.score} why=${v.why}`);
}
{
  // Same node, twice named ("Shoes, Footwear"): NOT combined.
  const v = verdict('Wool Runner', 'shoes', 'Shoes, Footwear');
  check('same-node comma list is not combined: Shoes, Footwear', v.verdict >= 1 && v.score === 55, `verdict=${v.verdict} score=${v.score} why=${v.why}`);
}
{
  // '/' as a hierarchy separator ("Clothing / Shoes"): the parts sit
  // on one ancestor/descendant chain, so NOT combined — the deepest
  // node (shoes) is the category.
  const v = verdict('Wool Runner', 'shoes', 'Clothing / Shoes');
  check('slash hierarchy is not combined: Clothing / Shoes', v.verdict >= 1 && v.score === 55, `verdict=${v.verdict} score=${v.score} why=${v.why}`);
}
{
  // Boots are a narrower kind of shoes, so "Shoes / Boots" is one
  // chain, not a list — and the deepest node (boots) still counts
  // for a shoes query.
  const v = verdict('Wool Runner', 'shoes', 'Shoes / Boots');
  check('slash hierarchy is not combined: Shoes / Boots', v.verdict >= 1 && v.score === 55, `verdict=${v.verdict} score=${v.score} why=${v.why}`);
}
{
  // '>' hierarchy, unchanged: one path, not three types.
  const v = verdict('Wool Runner', 'shoes', 'Apparel & Accessories > Clothing > Shoes');
  check('> hierarchy is not combined: Apparel & Accessories > Clothing > Shoes', v.verdict >= 1 && v.score === 55, `verdict=${v.verdict} score=${v.score} why=${v.why}`);
}
{
  // Two unrelated nodes in one level ("Shoes / Socks") ARE a list:
  // a runner title says nothing that confirms the shoe, so it stays out.
  const v = verdict('Wool Runner', 'shoes', 'Shoes / Socks');
  check('unrelated slash list is combined: Shoes / Socks', v.verdict === 0, `verdict=${v.verdict} score=${v.score} why=${v.why}`);
}

// ---- drywall panel (synthetic store-page shape, JSON-LD-like dims) ----
{
  const c = toCandidate({
    title: 'USG Sheetrock UltraLight Panels 1/2 in. x 4 ft. x 8 ft.',
    category: 'Drywall Panels',
    specs: ['size: 1/2 in x 4 ft x 8 ft'],
  });
  const v = verdictFor(c, parseQueryAttrs('half inch drywall'));
  check('half inch drywall panel found (thickness 0.5in)', v.verdict >= 1, `verdict=${v.verdict} score=${v.score} why=${v.why}`);
}

// ---- Tier 1 head-noun gate (Dec 10, fresh-path accessory leak) ----
// A same-node category used to carry any title mentioning the head word:
// "Baby Bottle Sterilizer" filed under "Baby Bottles" scored 81,
// verdict 2 — and came back as the fresh "baby bottles" answer. The
// title's head noun is the identity: when it does not confirm the
// product and the title alone is below the bar, the category cannot
// rescue a WEB item. Feed rows keep the old behaviour (their category
// is the store's own filing).
{
  const LEAK_WEB = [
    ['Baby Bottle Sterilizer', 'baby bottles', 'Baby Bottles'],
    ['Baby Bottle Warmer', 'baby bottles', 'Baby Bottles'],
    ['Baby Bottle Measuring Cup', 'baby bottles', 'Baby > Feeding > Baby Bottles'],
    ['Shoe Cleaner Kit', 'shoes', 'Shoes'],
    ['Shoe Rack', 'shoes', 'Shoes'],
  ];
  for (const [t, q, cat] of LEAK_WEB) {
    const v = verdict(t, q, cat, { source: 'web' });
    check(`head-noun gate drops web accessory: ${t} (${q})`, v.verdict === 0 && v.why === 'category-only-head-mismatch', `verdict=${v.verdict} score=${v.score} why=${v.why}`);
  }
  // Same titles as FEED rows: unchanged — the store's own filing stands.
  for (const [t, q, cat] of LEAK_WEB) {
    const v = verdict(t, q, cat, { source: 'feed' });
    check(`feed row keeps old behaviour: ${t} (${q})`, v.verdict >= 1, `verdict=${v.verdict} score=${v.score} why=${v.why}`);
  }
  // Real products with a confirming head noun are untouched, web or feed.
  const v1 = verdict('Tommee Tippee 3 x 260ml Natural Start Anti Colic Baby Bottles', 'baby bottles', 'Baby Bottles', { source: 'web' });
  check('real web bottle kept', v1.verdict >= 1, `verdict=${v1.verdict} score=${v1.score} why=${v1.why}`);
  const v2 = verdict("Dr. Brown's Options+ Baby Bottle 8oz", 'baby bottles', 'Baby Bottles', { source: 'web' });
  check('real web bottle kept (Dr Browns)', v2.verdict >= 1, `verdict=${v2.verdict} score=${v2.score} why=${v2.why}`);
  const v3 = verdict('Wool Runner', 'shoes', 'Shoes', { source: 'web' });
  check('web Runner kept (head noun is a node keyword)', v3.verdict >= 1, `verdict=${v3.verdict} score=${v3.score} why=${v3.why}`);
  // Known cost, locked in: a web title ending in a variant tail is
  // dropped with the accessories; the same title as a feed row passes.
  const v4 = verdict('Baby Bottle Gen 2', 'baby bottles', 'Baby Bottles', { source: 'web' });
  check('web variant-tail title dropped (known cost)', v4.verdict === 0, `verdict=${v4.verdict} why=${v4.why}`);
  const v5 = verdict('Baby Bottle Gen 2', 'baby bottles', 'Baby Bottles', { source: 'feed' });
  check('feed variant-tail title kept', v5.verdict >= 1, `verdict=${v5.verdict} why=${v5.why}`);
}

console.log(`test-searchcore-verdict: ${pass} passed, ${fail} failed`);
if (fail) { console.log('failures:'); for (const f of failures) console.log(' - ' + f); process.exit(1); }
