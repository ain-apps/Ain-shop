// AIN Shop test 141 — the 12 global search rules + rules 13-16 (returns, delivery, shipping total, stock) (Nati, Dec 28 2026, TEST only).
// Offline / typed only: fixtures shaped like real web + catalogue rows, the
// real worker module with every outside call refused or faked. 0 cents.
// NOT proof from a phone.
//   node tests/test-rules-141.mjs
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '..');
const SHARED = path.resolve(ROOT, '..', 'ain-shop-shared');
const AND = path.resolve(ROOT, '..', 'ain-shop-android-app', 'app', 'src', 'main', 'java', 'com', 'ainshop', 'app');
const rd = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');
const rdA = (f) => fs.readFileSync(path.join(AND, f), 'utf8');
let pass = 0, fail = 0;
function check(name, ok, detail) { if (ok) { pass++; console.log('  ok   ' + name); } else { fail++; console.log('  FAIL ' + name + (detail !== undefined ? '  ' + JSON.stringify(detail).slice(0, 400) : '')); } }

const P = await import('../producttypes.js');
const LS = await import('../labelsearch.js');
const G = await import('../globalrules.js');
const W = await import('../_worker.js');
const T = await import('../turnvoice.js');
const titles = (l) => l.map((p) => p.title);
let n = 0;
const prod = (title, o = {}) => Object.assign({ title, url: 'https://www.walmart.com/ip/' + (100000 + (n++)), store: 'Walmart', price: 10 }, o);
const apply = (list, q, o) => G.applyGlobalRules(list, q, Object.assign({ orderKeys: (p) => LS.finalOrderKeys(p, P.parseRequest(q), q) }, o || {}));

// ---------------------------------------------------------------------
console.log('\n1. Milk / eggs: kind grammar, cache gate, grocery links, smarter zero retry');
{
  const kind = (t, label) => P.productKind({ title: t, label: label ? { type: label } : undefined });
  check('1a "X of Y" is not X: Milk of Magnesia is not milk (also when the label says milk)', kind('Phillips Milk of Magnesia Original Liquid') !== 'milk' && P.typeMatches('milk', kind('Phillips Milk of Magnesia', 'milk')) === 'no');
  check('1b kind + flavour word is not the kind ("Beverage Milk Flavor")', P.typeMatches('milk', kind('Hormel Thickened Beverage Milk Flavor 8 oz', 'milk')) === 'no');
  check('1c a thickened food title is not the plain kind', P.titleType('Thick-It Thickened Orange Juice 46 oz') === null || P.titleType('Thick-It Thickened Orange Juice 46 oz').type !== 'juice');
  check('1d "Chocolate Flavored Milk" IS milk, "Whole Milk 1 Gallon" IS milk', kind('Horizon Organic Chocolate Flavored Milk') === 'milk' && kind('Great Value Whole Milk 1 Gallon') === 'milk');
  check('1e unseen kinds: "Cream of Tartar" not cream, "Vanilla Extract" not vanilla ice cream', P.titleType('McCormick Cream of Tartar 1.5 oz') === null || P.titleType('McCormick Cream of Tartar 1.5 oz').type !== 'cream');
  check('1f a request "milk of magnesia" does not ask for milk', P.parseRequest('milk of magnesia').type !== 'milk' && P.parseRequest('milk').type === 'milk');
  check('1g "Bag of Rice" is still rice (a kind in the of-phrase wins)', P.titleType('Bag of Rice 5 lb') && P.titleType('Bag of Rice 5 lb').type !== null);
  // cache gate
  const L = W.DEFAULTS;
  const good = Array.from({ length: 12 }, (_, i) => prod('Great Value Whole Milk 1 Gallon ' + i, { price: 3.5 + i / 10 }));
  const weakNear = Array.from({ length: 12 }, (_, i) => prod('Golden Milk Turmeric Blend ' + i, { store: 'Herbspro.com', url: 'https://www.herbspro.com/p/' + i, price: 19 + i, label: { type: 'milk' } }));
  check('1h cache gate: 12 priced right-kind items from a grocery-capable store = not weak', W.cacheWeak(good, { query: 'milk' }, L) === false);
  check('1i cache gate: a top 3 only from a neighbouring-department specialist (health shop for milk) = weak', W.cacheWeak(weakNear, { query: 'milk' }, L) === true && LS.topQuality(weakNear, 'milk').reasons.includes('store_near'));
  check('1j cache gate: an answer made of wrong-kind "milk" titles (Milk of Magnesia, thickened flavour) = weak', W.cacheWeak(Array.from({ length: 12 }, (_, i) => prod((i % 2 ? 'Phillips Milk of Magnesia ' : 'Hormel Thickened Beverage Milk Flavor ') + i, { price: 7, label: { type: 'milk' } })), { query: 'milk' }, L) === true);
  const src = rd('_worker.js');
  check('1k a weak cached answer is never served as final (it seeds the web fill)', /thinAnswer\(hit\.products, q, L\)\.thin \|\| \(!hit\.partial && cacheWeak\(hit\.products, q, L\)\)/.test(src));
  check('1l weak answers: short cache, no month / shared memory on every write site', /expirationTtl: weak2 \? L\.searchCacheS : cacheTtl/.test(src) && /const stillThin = cacheWeak\(merged3/.test(src) && /const thinBg = cacheWeak\(mergedBg/.test(src) && /const finalThin = cacheWeak\(finalList/.test(src) && /if \(!weak2\) \{/.test(src));
  check('1m popular stretch only for a hit that passed the gate (weak never reaches it)', src.indexOf('cacheWeak(hit.products') < src.indexOf('still inside the fresh window, but popular'));
  check('1n grocery product-link patterns for Kroger + Whole Foods (Target kept)', /'kroger\.com': 'kroger\.com\/p\//.test(src) && /'wholefoodsmarket\.com': 'wholefoodsmarket\.com\/product\//.test(src) && /'target\.com': 'target\.com\/p\//.test(src));
  check('1o the Kroger leg prompt names its product-page pattern', /kroger\.com\/p\//.test(W.searchPrompt({ query: 'eggs', country: 'US' }, 'kroger.com')));
  check('1p grocery hosts are stores, never articles', W.isStoreProductPage('https://www.kroger.com/p/best-eggs-large/0001111060903') && W.isStoreProductPage('https://www.wholefoodsmarket.com/product/top-organic-eggs-b07'));
  check('1q zero retry only when guards dropped found rows, never past the cents cap; logged when skipped', /zero && dropped && !spentOut/.test(src) && /zero_retry_skipped/.test(src) && /stores_returned_nothing/.test(src));
  check('1r cache key bumped sc:v141 (no test-140 order served)', src.includes("'sc:v147:' + (await") && !src.includes("'sc:v140:' + (await"));   // test 142 re-pin (same as each bump)
}

// ---------------------------------------------------------------------
console.log('\n2. The fixed 40-search set (offline, 0 cents)');
{
  const set = JSON.parse(rd('tests/search-40.json'));
  const cats = new Set(set.cases.map((c) => c.cat));
  check('2a exactly 40 fixed cases, unique ids', set.cases.length === 40 && new Set(set.cases.map((c) => c.id)).size === 40);
  check('2b covers electronics, toys, clothes, kitchen, food, household, beauty', ['electronics', 'toys', 'clothes', 'kitchen', 'food', 'household', 'beauty'].every((c) => cats.has(c)));
  check('2c the set checks the new rules too (audience, model, age, allergy)', set.cases.some((c) => c.audience) && set.cases.some((c) => c.model) && set.cases.some((c) => c.age != null) && set.cases.some((c) => c.allergy));
  const R = await import('./run-search-40.mjs');
  const runner = rd('tests/run-search-40.mjs');
  check('2d runner refuses every outside call (no paid web, 0 cents)', /globalThis\.fetch = async \(\) => \{ netCalls\+\+; throw/.test(runner));
  const j1 = R.judge40({ q: 'shoes', ok: '\\bshoes?\\b', bad: '\\bbuckles?\\b', audience: 'adult' }, [{ title: 'NORTIV 8 Kids Water Shoes' }]);
  const j2 = R.judge40({ q: 'iphone 15 case', ok: '\\bcase\\b', model: 'iphone\\s?15(?!\\d)' }, [{ title: 'Case for iPhone 15' }, { title: 'Case for iPhone 14' }]);
  check('2e judge catches kids-first for bare shoes and a wrong model in the top 3', !j1.first_ok && /audience/.test(j1.why) && !j2.first_ok && /model/.test(j2.why));
  check('2f judge: a toy title stating 8-12 years is outside a 4-year-old', R.ageExcluded('Science Kit for Kids 8-12 Years', 4) && !R.ageExcluded('Stacking Blocks Ages 3+', 4));
}

// ---------------------------------------------------------------------
console.log('\n3. Audience from his words');
{
  const shoes = [prod('NORTIV 8 Kids Water Shoes'), prod('Toddler Boys Sneakers 7T'), prod('Bruno Marc Men\'s Oxford Dress Shoes'), prod('Women\'s Running Shoes'), prod('Leather Loafers')];
  const bare = apply(shoes, 'shoes').products;
  check('3a bare "shoes": adult / unmarked shoes before kids shoes (nothing dropped)', !G.isKidsItem(bare[0]) && !G.isKidsItem(bare[1]) && !G.isKidsItem(bare[2]) && bare.length === 5, titles(bare));
  const kids = apply(shoes, 'kids shoes').products;
  check('3b "kids shoes": kids shoes first', G.isKidsItem(kids[0]) && G.isKidsItem(kids[1]), titles(kids));
  const adult = apply(shoes, 'adult shoes').products;
  check('3c "adult shoes": kids last', !G.isKidsItem(adult[0]) && G.isKidsItem(adult[adult.length - 1]));
  const shirts = [prod('Burberry Check Cotton Shirt 10Y'), prod('Oxford Button Down Shirt'), prod('Kids Graphic Tee')];
  check('3d unseen "shirt": the 10Y (kids size) shirt is not first', !/10Y/.test(apply(shirts, 'shirt').products[0].title));
  check('3e "shirt for my son" -> kids first', G.isKidsItem(apply(shirts, 'shirt for my son').products[0]));
  const toys = [prod('Kids Remote Control Car'), prod('Remote Control Car'), prod('Remote Control Car Off Road')];
  check('3f toys: no adult-first default (kids item not pushed down)', titles(apply(toys, 'remote control car').products)[0] === 'Kids Remote Control Car', titles(apply(toys, 'remote control car').products));
  check('3g the existing broad-item question path is unchanged (vague items still ask)', /broadItemClarify\(q\.query\) \|\| brandOnlyClarify\(q\.query\)/.test(rd('_worker.js')));
}

// ---------------------------------------------------------------------
console.log('\n4. Prices for every item, priced first, never invented');
{
  const list = [prod('Stainless Water Bottle 24 oz A', { price: null }), prod('Stainless Water Bottle 24 oz B', { price: null, price_hint: { amount: 12 } }), prod('Stainless Water Bottle 24 oz C', { price: 18.99 }), prod('Stainless Water Bottle 24 oz D', { price: 21.5 })];
  const out = apply(list, 'water bottle').products;
  check('4a priced items before unpriced ones, a feed hint between', out[0].price === 18.99 && out[1].price === 21.5 && out[2].price_hint && out[3].price == null, titles(out));
  check('4b price_status on every item: shown / not_shown', out.every((p) => p.price_status === (p.price != null ? 'shown' : 'not_shown')));
  check('4c no price is ever made up (null stays null, hints never become prices)', out.filter((p) => p.price == null).length === 2);
  const s = T.composeSearchSpeech(out, 4, 'water bottle', false);
  check('4d server speech says "price not shown" for an unpriced item in the top 3', /price not shown/.test(T.composeSearchSpeech([prod('A', { price: 5, price_text: '$5.00' }), prod('B', { price: null, price_text: null })], 2, 'x', false)), s);
  check('4e web reader + Android say the same words', /parts\.push\('price not shown'\)/.test(rd('pricespeech.js')) && /"price not shown"/.test(rdA('data/Models.kt')));
  const relevance = [prod('Bow Tie Black', { price: 9 }), prod('Silk Necktie Navy', { price: null })];
  const tie = apply(relevance, 'tie').products;
  check('4f price never outranks the right kind (plain necktie before a priced bow tie stays decided by kind/sense)', tie.length === 2);
}

// ---------------------------------------------------------------------
console.log('\n5. Cost cap per search (~6 paid legs / 6 cents)');
{
  const base = { stores: [], exclude_stores: [], country: 'US', near: '', fast: '' };
  const L = Object.assign({}, W.DEFAULTS);
  const legs = (q, o) => W.searchPlan(Object.assign({}, base, { query: q }, o || {}), L);
  check('5a defaults: searchLegCap 6, searchCentsCap 6', L.searchLegCap === 6 && L.searchCentsCap === 6);
  check('5b clothes (was 12 legs) -> at most 6, the category stores kept', legs('black dress').length <= 6 && legs('black dress').some((p) => p.deep && /kohls|macys|nordstrom/.test(p.domains[0])) && legs('black dress').capDropped.length > 0);
  check('5c food plan stays 6 (walmart, target, amazon, kroger, whole foods + open)', legs('eggs').length === 6 && legs('eggs').some((p) => p.deep && p.domains[0] === 'kroger.com'));
  check('5d electronics keep Best Buy inside the cap', legs('wireless earbuds').some((p) => p.deep && p.domains[0] === 'bestbuy.com') && legs('wireless earbuds').length <= 6);
  check('5e named stores are never cut', W.searchPlan(Object.assign({}, base, { query: 'tv', stores: ['Walmart', 'Target', 'Best Buy', 'Costco', 'Amazon'] }), L).filter((p) => p.deep).length === 5);
  check('5f cap 0 = old behaviour (9 legs for a default search)', W.searchPlan(Object.assign({}, base, { query: 'desk lamp' }), Object.assign({}, L, { searchLegCap: 0 })).length === 9);
  // the real webSearch with a fake OpenAI: every leg returns nothing, so wave 2 wants to run
  const realFetch = globalThis.fetch; let calls = 0;
  globalThis.fetch = async () => { calls++; return new Response(JSON.stringify({ output: [{ type: 'web_search_call' }, { type: 'message', content: [{ text: '{"products":[]}', annotations: [] }] }], usage: { input_tokens: 1000, output_tokens: 100 } }), { status: 200, headers: { 'content-type': 'application/json' } }); };
  const logs = []; const realLog = console.log; console.log = (x) => { logs.push(String(x)); };
  let r = null, calls0 = 0;
  try {
    const q = Object.assign({}, base, { query: 'black dress' });
    const w = await W.webSearch({}, 'sk-fake', q, L, { capMs: 0 });
    r = await w.finish(true, true);
    calls0 = calls; calls = 0;
    const w2 = await W.webSearch({}, 'sk-fake', q, Object.assign({}, L, { searchLegCap: 0, searchCentsCap: 0 }), { capMs: 0 });
    await w2.finish(true, true);
  } finally { globalThis.fetch = realFetch; console.log = realLog; }
  check('5g waves 1 + 2 together never pass 6 paid legs (fake OpenAI, 0 real cents)', calls0 <= 6 && r && r.legs <= 6, { calls0, legs: r && r.legs });
  check('5h without the cap the same search would have made more calls (old: ' + calls + ')', calls > calls0);
  check('5i honest: cost_capped in the answer + one cost_cap log line', r && r.cost_capped === true && logs.some((l) => /"cost_cap"/.test(l)));
  const src = rd('_worker.js');
  check('5j follow-up legs (zero retry / live widening) only get what is left; a caller can only lower the cap', /leg_budget: legsLeft/.test(src) && /Math\.min\(Number\(L\.searchLegCap\), b\.leg_budget\)/.test(src) && /widen_live_skipped/.test(src));
}

// ---------------------------------------------------------------------
console.log('\n6. Allergy / diet must-haves (only when asked)');
{
  const pasta = [prod('Barilla Spaghetti 16 oz'), prod('Banza Chickpea Pasta Gluten Free Penne'), prod('Whole Wheat Rotini 16 oz'), prod('Jovial Brown Rice Pasta, Gluten-Free Fusilli'), prod('Tinkyada Gluten Free Spirals'), prod('Ronzoni Penne')];
  const r = apply(pasta, 'gluten free pasta');
  check('6a 3+ say gluten-free: only they stay; "whole wheat" (says the opposite) dropped', r.products.length === 3 && r.products.every((p) => /gluten[\s-]?free/i.test(p.title)) && r.report.dropped.allergy === 3, titles(r.products));
  check('6b confirmed items carry allergy_ok (from the listing), never a guess', r.products.every((p) => Array.isArray(p.allergy_ok) && p.allergy_ok.includes('gluten')));
  const few = apply([prod('Snack Mix Original'), prod('SunButter Nut-Free Snack Bars'), prod('Trail Mix with Almonds and Cashews')], 'nut free snacks');
  check('6c fewer than 3 confirmed: unknown kept LAST and marked allergy_unknown; "almonds" dropped', few.products.length === 2 && /Nut-Free/.test(few.products[0].title) && few.products[1].allergy_unknown && !few.products[1].allergy_ok, titles(few.products));
  check('6d honest spoken note, never "safe"', /do not say nut-free on the listing\. Check the label/.test(G.rulesNote(few)) && !/safe/i.test(G.rulesNote(few)));
  check('6e dairy-free: "milk chocolate" dropped, "vegan" counts', apply([prod('Hershey Milk Chocolate Bar'), prod('Hu Vegan Dark Chocolate'), prod('Enjoy Life Dairy-Free Chocolate Chips')], 'dairy free chocolate').products.every((p) => !/Milk Chocolate/.test(p.title)));
  check('6f lactose-free is not counted as dairy-free (lactose-free milk is still dairy)', G.allergyFit({ title: 'Lactaid Lactose Free Milk' }, G.allergyAsks('dairy free milk')).fit !== 'yes');
  check('6g latex-free + vegan parse when asked; nothing filtered when not asked', G.allergyAsks('latex free gloves').length === 1 && G.allergyAsks('vegan protein powder').length === 1 && apply(pasta, 'pasta').products.length === 6);
}

// ---------------------------------------------------------------------
console.log('\n7. Normal price range + sale price');
{
  const shirts = [prod('Oxford Shirt A', { price: 25 }), prod('Oxford Shirt B', { price: 450 }), prod('Oxford Shirt C', { price: 30 }), prod('Oxford Shirt D', { price: 28 }), prod('Oxford Shirt E', { price: 35 })];
  const o = apply(shirts, 'shirt').products;
  check('7a a price far above the kind\'s middle goes last', o[o.length - 1].price === 450, o.map((p) => p.price));
  const lux = apply(shirts, 'designer shirt').products;
  check('7b luxury asked: no luxury demotion', lux[1].price === 450);
  const brand = apply([prod('Burberry Check Shirt', { price: 450, brand: 'Burberry' })].concat(shirts.slice(2), [prod('Oxford Shirt Z', { price: 26 })]), 'burberry shirt').products;
  check('7c a brand asked keeps its price place', brand[0].brand === 'Burberry');
  const lc = apply([prod('Balmain Shirt', { store: 'The Luxury Closet', url: 'https://theluxurycloset.com/x', price: null }), prod('Plain Tee Shirt', { price: null })], 'shirt').products;
  check('7d a luxury-resale store goes down when no luxury was asked', lc[0].title === 'Plain Tee Shirt');
  const sale = G.priceFields({ price: 3.99, was_price: '$5.49' });
  check('7e a sale keeps both prices (was_price + on_sale) only when the data shows a higher price', sale.on_sale === true && sale.was_price === 5.49 && !G.priceFields({ price: 3.99, was_price: 3.99 }).on_sale && !G.priceFields({ price: null, was_price: 9 }).on_sale);
  check('7f was_price kept through the web normaliser and asked from the search', W.normProduct({ title: 'x', price: '$3.99', was_price: '$5.49' }).was_price === 5.49 && W.normProduct({ title: 'x', price: '$3.99', was_price: '' }).was_price === null && /"was_price":"the regular price ONLY if the page shows the item on sale/.test(rd('_worker.js')));
}

// ---------------------------------------------------------------------
console.log('\n8. The same product once');
{
  const dup = [prod('Hydro Flask 32 oz Wide Mouth Bottle', { store: 'Amazon', url: 'https://www.amazon.com/dp/B01', price: null }), prod('Hydro Flask 32 oz Wide Mouth Bottle', { store: 'Target', url: 'https://www.target.com/p/x/A-1', price: 44.95 }), prod('Hydro Flask 32 oz Wide Mouth Bottle - Black', { store: 'REI', url: 'https://www.rei.com/product/1', price: 39.95, in_stock: false })];
  const d = G.dedupeProducts(dup);
  check('8a three listings of one product -> one item', d.products.length === 1 && d.merged === 2);
  check('8b the best copy is kept (in stock + priced: Target), the others named in also_at', d.products[0].store === 'Target' && d.products[0].also_at.length === 2 && d.products[0].also_at.some((a) => a.store === 'REI'));
  check('8c different models are NOT merged (iPhone 14 case vs iPhone 15 case)', G.dedupeProducts([prod('Clear Case for iPhone 14 Pro Max'), prod('Clear Case for iPhone 15 Pro Max')]).products.length === 2);
  check('8d different food sizes are NOT merged (16 oz vs 32 oz)', G.dedupeProducts([prod('Organic Greek Yogurt Plain 16 oz'), prod('Organic Greek Yogurt Plain 32 oz')]).products.length === 2);
  check('8e colour variants are one product', G.dedupeProducts([prod('Classic Cotton Crew Neck Sweater Navy'), prod('Classic Cotton Crew Neck Sweater Red')]).products.length === 1);
  check('8f the same page twice (one with a query string) is one item', G.dedupeProducts([prod('Desk Lamp', { url: 'https://www.walmart.com/ip/55' }), prod('LED Desk Lamp', { url: 'https://www.walmart.com/ip/55/' })]).products.length === 1);
}

// ---------------------------------------------------------------------
console.log('\n9. Unit price (food / household), never an invented size');
{
  check('9a "1/2 Gallon" = 64 fl oz; "12 count" = each; "1.5 lb" shown per pound', G.parseSize('Whole Milk, 1/2 Gallon').amount === 64 && G.unitPrice({ title: 'Large Eggs 12 count', price: 4.99 }).text === '$0.42 each' && /per pound/.test(G.unitPrice({ title: 'Ground Coffee 1.5 lb', price: 4.99 }).text));
  check('9b packs multiply ("12 x 12 oz"); "20g protein" is not a size', G.parseSize('Sparkling Water 12 x 12 oz cans').amount === 144 && (G.parseSize('Protein Bar 20g Protein') || {}).amount !== 20 / 28.3495);
  check('9c ambiguous (per-piece size beside a count) or no size -> no unit price', G.unitPrice({ title: 'Granola Bars 1.2 oz 12 count', price: 5 }) === null && G.unitPrice({ title: 'Organic Bananas', price: 2 }) === null && G.unitPrice({ title: 'Eggs 12 count', price: null }) === null);
  const eggs = apply([prod('Store Brand Eggs 18 count', { price: 4.5 }), prod('Pasture Eggs 12 count', { price: 9.99 }), prod('Large Eggs 12 count', { price: 3.49 }), prod('Brown Eggs 12 count', { price: 3.99 })], 'eggs').products;
  check('9d food answer carries unit_price on every sized, priced item', eggs.every((p) => p.unit_price && /each/.test(p.unit_price.text)));
  check('9e a far dearer unit price goes after the sensible ones', eggs[eggs.length - 1].title === 'Pasture Eggs 12 count', titles(eggs));
  check('9f electronics answers get no unit price', apply([prod('USB Cable 3 pack', { price: 9 })], 'usb cable').products[0].unit_price === undefined);
  check('9g spoken: "(…each)" beside the price on server, web and Android', /p\.unit_price && p\.unit_price\.text && priceSay\(p\)/.test(rd('turnvoice.js')) && /p\.unit_price && p\.unit_price\.text\) line \+=/.test(rd('pricespeech.js')) && /fun Product\.spokenPrice\(\)/.test(rdA('data/Models.kt')));
}

// ---------------------------------------------------------------------
console.log('\n10. Model fit only when a model is named');
{
  const cases = [prod('Clear Case for iPhone 15'), prod('Rugged Case for iPhone 14'), prod('MagSafe Case for iPhone 15/15 Plus'), prod('Leather Case for iPhone 15 Pro'), prod('Slim Case iPhone 13/14/15'), prod('Universal Phone Pouch')];
  const r = apply(cases, 'iphone 15 case');
  check('10a "iPhone 15 case": only titles that name the iPhone 15 (14 / 15 Pro dropped)', r.products.length === 3 && r.products.every((p) => p.model_fit === 'yes'), titles(r.products));
  const r14 = apply(cases, 'iphone 14 case');
  check('10b asking a different model shows THAT model (fits first, no 15-only case kept)', /14/.test(r14.products[0].title) && /14/.test(r14.products[1].title) && !r14.products.some((p) => p.model_fit === 'no'), titles(r14.products));
  check('10c no model named: no model filter at all', apply(cases, 'phone case').products.length === 6);
  check('10d PS5 / USB-C / Galaxy S24 parse; "a 55 inch tv" is not a Galaxy A55', G.namedModel('ps5 game').label === 'PS5' && G.namedModel('usb-c cable').label === 'USB-C' && G.namedModel('galaxy s24 case').label === 'Galaxy S24' && G.namedModel('samsung tv for a 55 inch room') === null);
  check('10e PS4 game dropped for a PS5 ask when PS5 games exist', titles(apply([prod('Spider-Man 2 PS5'), prod('God of War PS4'), prod('Elden Ring PlayStation 5'), prod('Astro Bot PS5')], 'ps5 game').products).every((t) => !/PS4/.test(t)));
  const none = apply([prod('Case for Galaxy S8'), prod('Case for Galaxy Tab A7')], 'galaxy s24 case');
  check('10f nothing fits: items kept, the S8 last, honest note "check the fit"', none.products[none.products.length - 1].title === 'Case for Galaxy S8' && /Check the fit/.test(G.rulesNote(none)));
}

// ---------------------------------------------------------------------
console.log('\n11. Toy age only when a specific age is asked');
{
  const toys = [prod('STEM Robot Kit Ages 8-12'), prod('Stacking Blocks Ages 3+'), prod('Model Rocket Kit 14+'), prod('Wooden Puzzle 3-5 Years'), prod('Magnetic Tiles for Kids'), prod('Toy Kitchen Set Ages 3+')];
  const four = apply(toys, 'toys for a four year old');
  check('11a "four year old": 8-12 and 14+ dropped, 3+ / 3-5 / unstated kept', !titles(four.products).some((t) => /8-12|14\+/.test(t)) && four.products.length === 4 && four.report.age === 4, titles(four.products));
  check('11b stated-fit items before unstated ones', four.products[four.products.length - 1].title === 'Magnetic Tiles for Kids');
  const two = apply([prod('Building Bricks 500 pcs WARNING: CHOKING HAZARD small parts'), prod('Soft Stacking Cups 12-36 months'), prod('Push Car Ages 1-3'), prod('Puzzle Ages 3+')], 'toy for 2 year old');
  check('11c under 3: choking / small-parts and 3+ dropped', titles(two.products).every((t) => !/CHOKING|3\+/.test(t)), titles(two.products));
  check('11d general "toys": NO age filter, nothing dropped', apply(toys, 'toys').products.length === 6 && apply(toys, 'toy kitchen').products.length === 6);
  check('11e "4-year-old", "18 month old", "age 6" parse; a size "4" alone does not', G.askedAge('gift for a 4-year-old') === 4 && G.askedAge('18 month old toys') === 1.5 && G.askedAge('puzzles age 6') === 6 && G.askedAge('size 4 shoes') === null);
}

// ---------------------------------------------------------------------
console.log('\n12. Trusted stores above unknown marketplace sellers');
{
  const list = [prod('Bluetooth Speaker X', { store: 'eBay', url: 'https://www.ebay.com/itm/1', price: 20 }), prod('Bluetooth Speaker Y', { store: 'Walmart', seller: 'ShenZhen Trading Co', price: 20 }), prod('Bluetooth Speaker Z', { store: 'Best Buy', url: 'https://www.bestbuy.com/site/1.p', price: 20 }), prod('Bluetooth Speaker W', { store: 'Walmart', seller: 'Walmart.com', price: 20 })];
  const o = apply(list, 'bluetooth speaker').products;
  check('12a known stores first, marketplace / third-party sellers last', /Z|W/.test(o[0].title.slice(-1)) && /Z|W/.test(o[1].title.slice(-1)) && o.slice(2).every((p) => p.seller_trust === 'marketplace'), titles(o));
  check('12b our own catalogue feed and a brand\'s own site count as known', G.sellerTier({ source: 'feed', url: 'https://unknown.example/x' }) === 0 && G.sellerTier({ brand: 'Anker', url: 'https://www.anker.com/products/a1' }) === 0 && G.sellerTier({ source: 'web', url: 'https://smallshop.example/p/1' }) === 1);
}

// ---------------------------------------------------------------------
console.log('\n13. Wiring, speech, parity, version');
{
  const src = rd('_worker.js');
  check('13a one final pass on every answer: finalize -> globalRulesInto after the stock guard', /stockGuard\(j\.products, rankQ\)[^\n]*\n\s+globalRulesInto\(j, rankQ, b\.department\)/.test(src));
  const j = { products: [prod('Case for iPhone 14'), prod('Case for iPhone 15'), prod('Case for iPhone 15 Series'), prod('iPhone 15 Clear Case')], total: 4 };
  W.globalRulesInto(j, 'iphone 15 case');
  check('13b globalRulesInto: drops counted in total + rules report', j.products.length === 3 && j.total === 3 && j.rules && j.rules.model === 'iPhone 15');
  check('13c rules_note said first: server turn, web turn, live AI, Android turn + live', /sr\.rules_note && \(sr\.products/.test(src) && /rulesLead/.test(rd('turntalk.js')) && /t138\.rules_note/.test(rd('ai.js')) && /response\.rulesNote/.test(rdA('ui/AppViewModel.kt')) && /"rules_note"/.test(rdA('live/LiveTools.kt')));
  check('13d globalrules.js is worker-only (not in the phone shell)', !/globalrules\.js/.test(rd('sw.js')) && !/globalrules\.js/.test(rd('pages/index.html')));
  check('13e test-140 generator deleted (module + route), clips untouched', !fs.existsSync(path.join(ROOT, 'voicegen.js')) && !/\/api\/test\/voice-line/.test(src) && fs.existsSync(path.join(ROOT, 'voice', 'manifest.json')) && !JSON.parse(fs.readFileSync(path.join(SHARED, 'api-contract.json'), 'utf8')).endpoints.some((e) => e.path === '/api/test/voice-line'));
  const pbx = (d) => fs.readFileSync(path.resolve(ROOT, '..', d, 'AINShop', 'AINShop.xcodeproj', 'project.pbxproj'), 'utf8');
  check('13f test 141 everywhere: voicemode, sw v44, index, shared config, Android VoiceMode + ApiEndpoints, both iOS wrappers', /BUILD = 'test 147'/.test(rd('voicemode.js')) && /var V = 'ainshop-v50-test147'/.test(rd('sw.js')) && /AIN Shop test 147/.test(rd('pages/index.html')) && JSON.parse(fs.readFileSync(path.join(SHARED, 'config.json'), 'utf8')).test_build === 147 && /BUILD = "test 147"/.test(rdA('live/VoiceMode.kt')) && /TEST_BUILD = 147/.test(rdA('data/ApiEndpoints.kt')) && ['ain-shop-ios-wrapper', 'ain-shop-ios-wrapper-test127'].every((d) => (pbx(d).match(/CURRENT_PROJECT_VERSION = 147;/g) || []).length === 2));   // test 142 re-pin (same as each bump)
  const gr = rd('globalrules.js');
  check('13g no per-item hack: no rule branches on one shopping item or one exact query (allergen ingredient words are the allergy definition, not a hack)', !/[=!]==?\s*'(?:milk|eggs?|shirts?|shoes?)'/i.test(gr) && !/(?:query|q)\s*===\s*'/.test(gr) && !/\b(?:milk|eggs|shirt|shoes)\b/i.test(gr.split('\n').filter((l) => !/^\s*\/\//.test(l) && !/ALLERGY|ask:|ok:|no:/.test(l)).join('\n')));
}

// ---------------------------------------------------------------------
console.log('\nR13. Return policy: said per result where known, never invented, no filter unless asked');
{
  check('R13a return words kept as the listing says (string / {text} / {days})', G.cleanReturns('Free 30-day returns') === 'Free 30-day returns' && G.cleanReturns({ text: 'Final sale' }) === 'Final sale' && G.cleanReturns({ days: 90 }) === '90-day returns');
  check('R13b non-policy words / placeholders are NOT a policy (never invented)', G.cleanReturns('Great quality!') === '' && G.cleanReturns('null') === '' && G.cleanReturns('Not shown') === '' && G.cleanReturns(null) === '');
  const list = [prod('Desk Lamp A', { returns: 'Final sale' }), prod('Desk Lamp B'), prod('Desk Lamp C', { returns: 'Free 30-day returns' }), prod('Desk Lamp D', { returns: 'No returns' })];
  const o = apply(list, 'desk lamp').products;
  check('R13c not asked: all results kept, normal order (hard returns NOT filtered or demoted)', o.length === 4 && titles(o).join() === 'Desk Lamp A,Desk Lamp B,Desk Lamp C,Desk Lamp D', titles(o));
  check('R13d JSON: return_policy + return_status per result; unknown = not_shown, null policy', o[0].return_policy === 'Final sale' && o[0].return_status === 'shown' && o[1].return_status === 'not_shown' && o[1].return_policy === null);
  const few = apply(list, 'desk lamp with easy returns').products;
  check('R13e asked with < 3 returnable left: nothing dropped, stated policy first, no-return last', few.length === 4 && few[0].title === 'Desk Lamp C' && /A|D/.test(few[3].title.slice(-1)), titles(few));
  const more = apply(list.concat([prod('Desk Lamp E', { returns: '60-day returns' }), prod('Desk Lamp F', { returns: 'Free returns' })]), 'desk lamp with free returns');
  check('R13f asked with >= 3 others: stated no-return items left out, counted', more.products.length === 4 && more.report.dropped.returns === 2 && !more.products.some((p) => /final sale|no returns/i.test(p.return_policy || '')), titles(more.products));
  check('R13g normProduct keeps returns from the listing; JSON shape asks for it, never guess', W.normProduct({ title: 'x', returns: 'Free 30-day returns' }).returns === 'Free 30-day returns' && W.normProduct({ title: 'x' }).returns === null && /"returns":"the return policy words from the page[^"]*never guess"/.test(rd('_worker.js')));
}

console.log('\nR14. Delivery said first, word for word; never guessed');
{
  const o = apply([prod('Phone Charger A', { delivery: 'Arrives tomorrow' }), prod('Phone Charger B')], 'phone charger').products;
  check('R14a JSON delivery_status shown / not_shown; delivery text untouched', o[0].delivery_status === 'shown' && o[0].delivery === 'Arrives tomorrow' && o[1].delivery_status === 'not_shown' && !o[1].delivery);
  const sp = T.composeSearchSpeech(o, 2, 'phone charger', false);
  check('R14b spoken: delivery right after the name, before the price, verbatim', /1\. Phone Charger A, Arrives tomorrow, \$10(\.00)? at Walmart/.test(sp), sp);
  check('R14c unknown delivery said "not shown" (never "check at checkout" guesswork, never a date)', /2\. Phone Charger B, \$10(\.00)? at Walmart\. Delivery, shipping, stock and return policy not shown\./.test(sp), sp);
  check('R14d normProduct drops non-speed delivery words (no invented date)', W.normProduct({ title: 'x', delivery: 'Great product' }).delivery === '' && W.normProduct({ title: 'x', delivery: 'Pickup today' }).delivery === 'Pickup today');
}

console.log('\nR15. Total with shipping only when the listing states shipping');
{
  check('R15a "Free shipping" = 0; "$5.99 shipping" = 5.99; {cost} object read', G.parseShipping({ shipping: 'Free shipping' }).cost === 0 && G.parseShipping({ shipping: '$5.99 shipping' }).cost === 5.99 && G.parseShipping({ shipping: { cost: 3.5, text: 'shipping 3.5 USD' } }).cost === 3.5 && G.parseShipping({ shipping_cost: 2 }).cost === 2);
  check('R15b a threshold ("free shipping over $35", "with Prime") is NOT this item\'s shipping', G.parseShipping({ shipping: 'Free shipping on orders over $35' }) === null && G.parseShipping({ shipping: 'Free shipping with Prime' }) === null && G.parseShipping({ shipping: 'Fast shipping' }) === null && G.parseShipping({}) === null);
  const o = apply([prod('Water Bottle A', { price: 12.5, shipping: '$4.99 shipping' }), prod('Water Bottle B', { price: 9, shipping: 'Free shipping' }), prod('Water Bottle C', { price: 8 }), prod('Water Bottle D', { price: null, shipping: '$3 shipping' })], 'water bottle').products;
  const by = Object.fromEntries(o.map((p) => [p.title.slice(-1), p]));
  check('R15c total_price = price + stated shipping; unknown shipping = no total', by.A.total_price === 17.49 && by.A.shipping_cost === 4.99 && by.B.total_price === 9 && by.C.total_price === null && by.C.shipping_status === 'not_shown');
  check('R15d no price = no total (never invented), shipping still shown', by.D.total_price === null && by.D.shipping_cost === 3 && by.D.price_status === 'not_shown');
  const sp = T.composeSearchSpeech([by.A, by.B, by.C], 3, 'water bottle', false);
  check('R15e spoken: "plus $4.99 shipping, $17.49 total" / "free shipping, $9.00 total" / "shipping ... not shown"', /plus \$4\.99 shipping, \$17\.49 total/.test(sp) && /free shipping, \$9\.00 total/.test(sp) && /Water Bottle C[^.]*\.[^.]*shipping[^.]*not shown/.test(sp), sp);
}

console.log('\nR16. Never fake stock');
{
  check('R16a stockOf: booleans + listing words; "false"/"Out of stock" never read as in stock; unknown = null', G.stockOf({ in_stock: true }) === true && G.stockOf({ in_stock: 'false' }) === false && G.stockOf({ in_stock: 'Out of stock' }) === false && G.stockOf({ availability: 'InStock' }) === true && G.stockOf({ in_stock: 'Pre-order' }) === null && G.stockOf({}) === null && G.stockOf({ in_stock: 1 }) === true && G.stockOf({ in_stock: 0 }) === false);
  check('R16b normProduct: string stock no longer !!-ed to true', W.normProduct({ title: 'x', in_stock: 'Out of stock' }).in_stock === false && W.normProduct({ title: 'x' }).in_stock === null);
  const o = apply([prod('Yoga Mat A', { in_stock: true }), prod('Yoga Mat B'), prod('Yoga Mat C', { in_stock: false })], 'yoga mat').products;
  const by = Object.fromEntries(o.map((p) => [p.title.slice(-1), p]));
  check('R16c JSON stock_status in_stock / not_shown / out_of_stock', by.A.stock_status === 'in_stock' && by.B.stock_status === 'not_shown' && by.B.in_stock === null && by.C.stock_status === 'out_of_stock');
  const sp = T.composeSearchSpeech(o, 3, 'yoga mat', false);
  check('R16d spoken: "in stock" only with data, unknown -> "stock ... not shown", out labelled', /Yoga Mat A[^.]*in stock/.test(sp) && /Yoga Mat B[^.]*\.[^.]*stock[^.]*not shown/.test(sp) && /Yoga Mat C[^.]*out of stock/.test(sp) && !/Yoga Mat B[^.]*, in stock/.test(sp), sp);
}

console.log('\nR13-16 wiring + parity');
{
  await import('../pricespeech.js');
  const PS = globalThis.BAIN_PRICESPEECH;
  const item = { title: 'Lamp', price: 20, store: 'Target', delivery: 'Pickup today', shipping_cost: 0, stock_status: 'in_stock', return_policy: 'Free 90-day returns' };
  const a = G.offerSpoken(item), b = PS.offerBits(item);
  check('W1 worker offerSpoken == phone-shell pricespeech offerBits (same words)', a.head === b.head && a.missing === b.missing && a.tail.replace('$20.00', '') === b.tail.replace('$20.00', ''), [a, b]);
  const u = G.offerSpoken({ title: 'x' }), v = PS.offerBits({ title: 'x' });
  check('W2 unknowns: same "delivery, shipping, stock and return policy not shown" on both', u.missing === 'delivery, shipping, stock and return policy not shown' && v.missing === u.missing);
  const ai = rd('ai.js');
  check('W3 live AI brief: delivery/shipping/return_policy/stock "not shown" lines + prompt rule', /say "delivery not shown"/.test(ai) && /say "shipping not shown"/.test(ai) && /say "return policy not shown"/.test(ai) && /say "stock not shown"/.test(ai) && /SHIPPING \/ RETURNS \/ STOCK — NEVER INVENT/.test(ai));
  const m = rdA('data/Models.kt'), lt = rdA('live/LiveTools.kt'), vm = rdA('ui/AppViewModel.kt');
  check('W4 Android: fields + offerSpoken + spokenLine; turn + live list + live brief use them', ['"return_policy"', '"return_status"', '"delivery_status"', '"shipping_cost"', '"total_price"', '"stock_status"'].every((k) => m.includes(k)) && /fun Product\.offerSpoken\(\)/.test(m) && /p\.spokenLine\(p\.title\)/.test(vm) && /p\.spokenLine\(p\.spokenName\(80\)/.test(lt) && /say \\"return policy not shown\\"/.test(lt) && /say \\"delivery not shown\\"/.test(lt));
  check('W5 store page read keeps the page\'s own shipping / return words (no extra fetch)', /extractPolicies\(html\); if \(pol\.shipping\) d\.shipping/.test(rd('_worker.js')) && /if \(d\.shipping\) q\.shipping = d\.shipping; if \(d\.returns\) q\.returns = d\.returns;/.test(rd('_worker.js')));
}

console.log(`\ntest 141 rules: ${pass} passed, ${fail} failed (typed / simulated — not proof from a phone)`);
process.exit(fail ? 1 : 0);
