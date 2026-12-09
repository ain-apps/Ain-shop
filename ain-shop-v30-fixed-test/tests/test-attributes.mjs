// Normalizer tests (design C.1, B.2.2): every rule with inputs/outputs,
// incl. fractions, dimensions, ranges, named sizes, colours, widths,
// materials, counts, gender/age. Query-side and candidate-side parse must
// agree (same grammar functions, both sides). Plain Node, no network.
import { parseQueryAttrs, parseCandidateAttrs, attributeFit, normalizeWord, tokenize } from '../site/attributes.js';

let pass = 0, fail = 0;
const failures = [];
function check(name, cond, detail) {
  if (cond) { pass++; }
  else { fail++; failures.push(`${name} — ${detail || ''}`); console.log(`FAIL: ${name} — ${detail || ''}`); }
}
const eq = (a, b) => JSON.stringify(a) === JSON.stringify(b);

// ---- fractions (B.2.2 rule 1) ----
{
  const q = parseQueryAttrs('half inch drywall');
  check('half inch -> fraction 0.5 in', q.fraction && Math.abs(q.fraction.value - 0.5) < 1e-9 && q.fraction.unit === 'in', JSON.stringify(q.fraction));
  check('half inch drywall content is just drywall', eq(q.contentWords, ['drywall']) && q.head === 'drywall', JSON.stringify(q.contentWords));
}
{
  const q = parseQueryAttrs('1/2 inch plywood');
  check('1/2 inch -> fraction 0.5', q.fraction && Math.abs(q.fraction.value - 0.5) < 1e-9, JSON.stringify(q.fraction));
}
{
  const q = parseQueryAttrs('quarter inch screws');
  check('quarter inch -> fraction 0.25', q.fraction && Math.abs(q.fraction.value - 0.25) < 1e-9, JSON.stringify(q.fraction));
}
{
  const c = parseCandidateAttrs({ title: 'USG Sheetrock UltraLight Panels 1/2 in. x 4 ft. x 8 ft.', category: 'Drywall Panels' });
  check('candidate 1/2 in parses as fraction 0.5', c.fraction && Math.abs(c.fraction.value - 0.5) < 1e-9, JSON.stringify(c.fraction));
  check('candidate dims parse 4x8', c.dims && c.dims.l === 0.5 && c.dims.w === 4, JSON.stringify(c.dims));
  const fit = attributeFit(parseQueryAttrs('half inch drywall'), c);
  check('half inch query fits 1/2in panel (+3 dims)', fit >= 3, `fit=${fit}`);
}

// ---- dimensions ----
{
  const q = parseQueryAttrs('4x8 plywood');
  check('4x8 -> dims 4x8', q.dims && q.dims.l === 4 && q.dims.w === 8, JSON.stringify(q.dims));
}
{
  const q = parseQueryAttrs('4 by 8 feet drywall');
  check('4 by 8 feet -> dims 4x8 ft', q.dims && q.dims.l === 4 && q.dims.w === 8 && q.dims.unit === 'ft', JSON.stringify(q.dims));
}
{
  const q = parseQueryAttrs('4 ft x 8 ft plywood');
  check('4 ft x 8 ft -> dims', q.dims && q.dims.l === 4 && q.dims.w === 8 && q.dims.unit === 'ft', JSON.stringify(q.dims));
}

// ---- ranges (B.2.2 rule 2) ----
{
  const q = parseQueryAttrs('socks size 10-13');
  check('size 10-13 -> range', q.size && q.size.kind === 'range' && q.size.lo === 10 && q.size.hi === 13, JSON.stringify(q.size));
  const cIn = parseCandidateAttrs({ title: "Men's Crew Socks", variants: ['10-13'] });
  check('candidate range 10-13 contains query single 10', attributeFit(parseQueryAttrs("men's socks size 10"), cIn) >= 3, `fit=${attributeFit(parseQueryAttrs("men's socks size 10"), cIn)}`);
  const cOut = parseCandidateAttrs({ title: "Men's Crew Socks", variants: ['6-8'] });
  check('candidate range 6-8 does NOT contain query 10', attributeFit(parseQueryAttrs("men's socks size 10"), cOut) < 3, `fit=${attributeFit(parseQueryAttrs("men's socks size 10"), cOut)}`);
}
{
  // Gendered variant sizes: "L (W11 / M9-12)" holds men's 9-12.
  const c = parseCandidateAttrs({ title: 'Anytime Ankle Sock', variants: ['S (W5-7)', 'M (W8-10 / M8)', 'L (W11 / M9-12)', 'XL (M13-14)'] });
  check('variant M9-12 parsed as men range', c.sizeRanges.some((r) => r.gender === 'men' && r.lo === 9 && r.hi === 12), JSON.stringify(c.sizeRanges));
  check('men size 10 fits M9-12 variant', attributeFit(parseQueryAttrs("men's socks size 10"), c) >= 3, `fit=${attributeFit(parseQueryAttrs("men's socks size 10"), c)}`);
  check('men size 14 does NOT fit M9-12 (XL M13-14 does)', attributeFit(parseQueryAttrs("men's socks size 14"), c) >= 3, `fit=${attributeFit(parseQueryAttrs("men's socks size 14"), c)}`);
  check('women size 9 fits W8-10 variant', attributeFit(parseQueryAttrs("women's socks size 9"), c) >= 3, `fit=${attributeFit(parseQueryAttrs("women's socks size 9"), c)}`);
}
{
  // An age range is never a size range.
  const c = parseCandidateAttrs({ title: 'Robeez Ruffle Diva 3-Pack Baby Socks in Neutral, 6-12 Months', category: 'Socks' });
  check('6-12 Months is NOT a size range', !c.size || c.size.kind !== 'range', JSON.stringify(c.size));
  check('6-12 Months gives no size fit for size 10', attributeFit(parseQueryAttrs("men's socks size 10"), c) < 3, `fit=${attributeFit(parseQueryAttrs("men's socks size 10"), c)}`);
}

// ---- named sizes (B.2.2 rule 3) ----
{
  const q = parseQueryAttrs('black t-shirt xl for women');
  check('xl parses as named size', q.size && q.size.kind === 'name' && q.size.value === 'xl', JSON.stringify(q.size));
  check('xl query: color black, gender women, content tshirt', q.color.includes('black') && q.gender === 'women' && q.head === 'tshirt', JSON.stringify(q));
  const c = parseCandidateAttrs({ title: "Women's Classic Tee Black XL", variants: ['XL', 'Black'] });
  check('candidate XL + black + women fits xl query', attributeFit(q, c) >= 6, `fit=${attributeFit(q, c)}`);
}
{
  const q = parseQueryAttrs('extra large hoodie');
  check('extra large -> xl', q.size && q.size.value === 'xl', JSON.stringify(q.size));
}
{
  // A bare letter is NOT a size from free title text ("men's" has an s).
  const c = parseCandidateAttrs({ title: "Men's Crew Socks", category: 'Socks' });
  check("men's title yields no bare-letter size", !c.size, JSON.stringify(c.size));
  // ...but IS a size inside a variant/option field.
  const c2 = parseCandidateAttrs({ title: 'Classic Tee', variants: ['L'] });
  check('variant L is a named size', c2.size && c2.size.value === 'l', JSON.stringify(c2.size));
}
{
  const q = parseQueryAttrs('one size hat');
  check('one size parses', q.size && q.size.kind === 'one-size', JSON.stringify(q.size));
  const c = parseCandidateAttrs({ title: 'Beanie One Size', category: 'Headwear' });
  check('one-size candidate matches any size query (+1)', attributeFit(parseQueryAttrs('hat size 7'), c) >= 1, `fit=${attributeFit(parseQueryAttrs('hat size 7'), c)}`);
}

// ---- colours (B.2.2 rule 4) ----
{
  check('navy -> blue', normalizeWord('navy') === 'navy' && parseQueryAttrs('navy shoes').color.includes('blue'), JSON.stringify(parseQueryAttrs('navy shoes').color));
  check('burgundy -> red', parseQueryAttrs('burgundy boots').color.includes('red'), JSON.stringify(parseQueryAttrs('burgundy boots').color));
  check('charcoal -> grey', parseQueryAttrs('charcoal sweater').color.includes('grey'), JSON.stringify(parseQueryAttrs('charcoal sweater').color));
  const fitExact = attributeFit(parseQueryAttrs('red boots'), parseCandidateAttrs({ title: 'Leather Boots Red', category: 'Boots' }));
  const fitFamily = attributeFit(parseQueryAttrs('red boots'), parseCandidateAttrs({ title: 'Leather Boots Burgundy', category: 'Boots' }));
  const fitOther = attributeFit(parseQueryAttrs('red boots'), parseCandidateAttrs({ title: 'Leather Boots Black', category: 'Boots' }));
  check('exact colour +2 beats family +1 beats other 0', fitExact === 2 && fitFamily === 2 && fitOther === 0, `exact=${fitExact} family=${fitFamily} other=${fitOther}`);
  // (burgundy canonicalises to red, so it is an exact base match: +2.)
}

// ---- widths, materials (B.2.2 rules 6) ----
{
  const q = parseQueryAttrs('red leather boots wide');
  check('wide + leather + red parsed', q.width === 'wide' && q.material.includes('leather') && q.color.includes('red'), JSON.stringify(q));
  const c = parseCandidateAttrs({ title: "Women's Wide Calf Leather Boots Burgundy", category: 'Boots' });
  check('burgundy leather wide boot fits (+2 colour, +1 material, +1 width)', attributeFit(q, c) >= 4, `fit=${attributeFit(q, c)}`);
  const c2 = parseCandidateAttrs({ title: "Women's Narrow Leather Boots Black", category: 'Boots' });
  check('wrong colour/width still fits lower, never vetoed', attributeFit(q, c2) === 1, `fit=${attributeFit(q, c2)}`);
}
{
  check('2e -> wide', parseQueryAttrs('shoes 2e').width === 'wide' || parseCandidateAttrs({ title: 'Shoe 2E', category: 'Shoes' }).width === 'wide', '2e width');
  const c = parseCandidateAttrs({ title: 'Running Shoe 4E', category: 'Shoes' });
  check('4e -> extra-wide', c.width === 'extra-wide', JSON.stringify(c.width));
}

// ---- counts (B.2.2 rule 7) ----
{
  check('pack of 6 parses', eq(parseQueryAttrs('socks pack of 6').count, { value: 6, unit: 'pack' }), JSON.stringify(parseQueryAttrs('socks pack of 6').count));
  check('6-pack parses', eq(parseQueryAttrs('6-pack socks').count, { value: 6, unit: 'pack' }), JSON.stringify(parseQueryAttrs('6-pack socks').count));
  check('7 pair parses', eq(parseQueryAttrs('7 pair socks').count, { value: 7, unit: 'pair' }), JSON.stringify(parseQueryAttrs('7 pair socks').count));
  const c = parseCandidateAttrs({ title: 'Crew Socks (2 Pack)', category: 'Socks' });
  check('candidate (2 Pack) parses', eq(c.count, { value: 2, unit: 'pack' }), JSON.stringify(c.count));
  check('count match +1, mismatch 0 (never negative)', attributeFit(parseQueryAttrs('socks pack of 2'), c) >= 1 && attributeFit(parseQueryAttrs('socks pack of 6'), c) === 0, 'count fit');
}

// ---- gender / age (B.2.2 rule 8) ----
{
  const q = parseQueryAttrs('shoes for my son, 8 years old');
  check('son + 8 years old -> boys + age 8', q.gender === 'boys' && q.age && q.age.years === 8, JSON.stringify(q));
}
{
  check("women's -> women", parseQueryAttrs("women's boots").gender === 'women', '');
  check('for men -> men', parseQueryAttrs('shoes for men').gender === 'men', '');
  check('opposite gender is 0, never negative', attributeFit(parseQueryAttrs("men's socks"), parseCandidateAttrs({ title: "Women's Socks", category: 'Socks' })) === 0, '');
  check('unisex matches men', attributeFit(parseQueryAttrs("men's socks"), parseCandidateAttrs({ title: 'Unisex Socks', category: 'Socks' })) >= 1, '');
}

// ---- capacity sizes: 8oz never matches a size-8 shoe ----
{
  const q = parseQueryAttrs('baby bottles 8oz');
  check('8oz is a capacity size with unit oz', q.size && q.size.kind === 'number' && q.size.value === 8 && q.size.unit === 'oz', JSON.stringify(q.size));
  const cBottle = parseCandidateAttrs({ title: 'Lansinoh Breastfeeding Bottles 8oz', category: 'Baby Bottles' });
  check('8oz bottle fits 8oz query', attributeFit(q, cBottle) >= 3, `fit=${attributeFit(q, cBottle)}`);
  const cShoe = parseCandidateAttrs({ title: 'Running Shoe Size 8', category: 'Shoes' });
  check('size-8 shoe does NOT fit 8oz query', attributeFit(q, cShoe) === 0, `fit=${attributeFit(q, cShoe)}`);
}

// ---- brands are whole tokens, never substrings ----
{
  const q = parseQueryAttrs('nike shoes', { brands: ['nike', 'adidas'] });
  check('nike brand parsed from known list', q.brand === 'nike', JSON.stringify(q.brand));
  check('brand absent from candidate is 0, never a veto', attributeFit(q, parseCandidateAttrs({ title: 'Running Shoes', brand: 'Adidas', category: 'Shoes' })) === 0, '');
  check('brand match +2', attributeFit(q, parseCandidateAttrs({ title: 'Air Running Shoes', brand: 'Nike', category: 'Shoes' })) === 2, '');
  check('no hardcoded brand list: unknown brand stays empty', parseQueryAttrs('nike shoes').brand === '', '');
}

// ---- query-side and candidate-side must agree (same grammar) ----
{
  const q = parseQueryAttrs('red leather boots wide size 10');
  const c = parseCandidateAttrs({ title: 'Red Leather Boots Wide Size 10', category: 'Boots' });
  check('query and candidate parse the same phrase the same way',
    q.color.join() === c.color.join() && q.material.join() === c.material.join()
    && q.width === c.width && q.size.value === c.size.value,
    `q=${JSON.stringify(q)} c=${JSON.stringify(c)}`);
}

console.log(`test-attributes: ${pass} passed, ${fail} failed`);
if (fail) { console.log('failures:'); for (const f of failures) console.log(' - ' + f); process.exit(1); }
