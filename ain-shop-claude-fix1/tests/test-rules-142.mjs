// AIN Shop test 142 — six general rules (main noun, common meaning, normal pack, toy age proven, final top check on
// every path, one score sheet) + grocery leg (off without env), speed skips, voice answer-over-her, build bump.
// (Nati, Dec 28 2026, TEST only.) Offline / typed only: fixtures shaped like real rows, the real worker module, every
// outside call refused. 0 cents. NOT proof from a phone.
//   node tests/test-rules-142.mjs
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '..');
const FILES = path.resolve(ROOT, '..');
const SHARED = path.join(FILES, 'ain-shop-shared');
const AND = path.join(FILES, 'ain-shop-android-app', 'app', 'src', 'main', 'java', 'com', 'ainshop', 'app');
const ANDT = path.join(FILES, 'ain-shop-android-app', 'app', 'src', 'test', 'java', 'com', 'ainshop', 'app');
const rd = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');
const rdA = (f) => fs.readFileSync(path.join(AND, f), 'utf8');
let pass = 0, fail = 0;
function check(name, ok, detail) { if (ok) { pass++; console.log('  ok   ' + name); } else { fail++; console.log('  FAIL ' + name + (detail !== undefined ? '  ' + JSON.stringify(detail).slice(0, 400) : '')); } }

const realFetch = globalThis.fetch;
let netCalls = 0;
globalThis.fetch = async () => { netCalls++; throw new Error('offline test: network refused'); };
await import('../spokenlines.js');
await import('../bargein.js');
const P = await import('../producttypes.js');
const LS = await import('../labelsearch.js');
const G = await import('../globalrules.js');
const W = await import('../_worker.js');
const T = await import('../turnvoice.js');
const GR = await import('../grocery.js');
const BI = globalThis.BAIN_BARGEIN;
const src = rd('_worker.js');
const quiet = (fn) => { const l = console.log; console.log = () => {}; try { return fn(); } finally { console.log = l; } };
let n = 0;
const prod = (title, o = {}) => Object.assign({ title, url: 'https://www.walmart.com/ip/' + (200000 + (n++)), store: 'Walmart', price: 10 }, o);
const fin = (q, list, b) => quiet(() => { const j = { query: q, products: list, total: list.length }; W.finalizeList(j, q, b || {}); return j; });
const top = (j) => (j.products[0] || {}).title || '';

// ---------------------------------------------------------------------
console.log('\n1. Rule 1 — main noun: the searched word only describing something else is not it (title grammar, no per-item list)');
{
  const kind = (t) => P.productKind({ title: t });
  check('1a "Specialty Knives 3-Piece Cheese Set" reads as a knife (collective tail -> earlier kind)', (P.titleType('Specialty Knives 3-Piece Cheese Set') || {}).type === 'knife');
  check('1b "Samsung Television Main Board" is a part, not a TV', P.typeMatches('tv', kind('Samsung Television Main Board BN94')) === 'no');
  check('1c "Coconut Milk Powder" is milk powder (an alt form), never plain milk', P.typeMatches('milk', kind('Coconut Milk Powder 8 Oz')) === 'no' && P.isAltOf('milk powder', 'milk'));
  check('1d "Tillamook Cheese Block" is cheese (a form noun after a food), not a building block', P.typeMatches(P.parseRequest('cheese').type, kind('Tillamook Cheddar Cheese Block 8 oz')) === 'yes');
  check('1e "Bread Flour" is flour, not bread; "Pasta Sauce" describes pasta', P.saidWordDescribes('Prego Pasta Sauce 24 oz', 'pasta', P.parseRequest('pasta').type) && !P.saidWordDescribes('Barilla Spaghetti Pasta 16 oz', 'pasta', P.parseRequest('pasta').type));
  check('1f made for a doll / pet / figure: "Doll Size Leotard", "18 Inch Doll Dress", "Shirt for Dogs"', P.madeForThing('Meowloween Doll Size Leotard', 'leotard') === 'doll' && P.madeForThing('18 Inch Doll Dress Pink', 'dress') === 'doll' && P.madeForThing('Shirt for Dogs', 'shirt') === 'dog');
  check('1g ...but not when he named it, and not "Travel Size"', P.madeForThing('Doll Size Leotard', 'doll clothes') === null && P.madeForThing('Dog Raincoat', 'dog raincoat') === null && P.madeForThing('Travel Size Shampoo', 'shampoo') === null);
  check('1m the "for" form: "Trailer For 1/18 Scale Diecast Cars", "Charger for Dell Laptop" are not the car / laptop', P.saidOnlyAfterFor('Trailer For 1/18 Scale Diecast Cars by Motormax', 'diecast car') && P.saidOnlyAfterFor('Charger for Dell Laptop 65W', 'laptop'));
  check('1n ...but an audience after "for" is not it ("Shoes for Men", "Tiles for Kids Toys", "Gift Set for Her"), nor a title naming it first', !P.saidOnlyAfterFor('Running Shoes for Men', 'shoes') && !P.saidOnlyAfterFor('Magnetic Tiles for Kids Toddler Toys', 'toy') && !P.saidOnlyAfterFor('Gift Set for Her Perfume', 'perfume') && !P.saidOnlyAfterFor('Laptop Bag for 15 inch Laptop', 'laptop bag'));
  check('1h real kind kept: "Shoes Size 10", "Great Value Whole Milk", "Girls Ballet Leotard"', P.typeMatches('shoes', kind('Nike Running Shoes Size 10')) === 'yes' && kind('Great Value Whole Milk 1 Gallon') === 'milk' && P.madeForThing('Girls Ballet Leotard Pink', 'leotard') === null);
  check('1i finalize: cheese / tv / leotard / pasta tops are the real thing', top(fin('cheese', [prod('Specialty Knives 3-Piece Cheese Set', { price: 20 }), prod('Tillamook Cheddar Cheese Block 8 oz', { price: 4 })])).startsWith('Tillamook')
    && /Smart TV/.test(top(fin('tv', [prod('Samsung Television Main Board BN94', { price: 40 }), prod('TCL 55 inch 4K Smart TV', { price: 300 })])))
    && /Girls Ballet/.test(top(fin('leotard', [prod('Meowloween Doll Size Leotard', { price: 9 }), prod('Girls Ballet Leotard Pink', { price: 15 })])))
    && /Spaghetti/.test(top(fin('pasta', [prod('Prego Pasta Sauce 24 oz', { price: 3 }), prod('Barilla Spaghetti Pasta 16 oz', { price: 2 })]))));
  const unseen = fin('dress', [prod('18 Inch Doll Dress Pink', { price: 8 }), prod('Women Summer Midi Dress', { price: 25 })]);
  check('1j unseen kind (doll dress for "dress") goes down by the same grammar', /Women Summer/.test(top(unseen)), unseen.products.map((p) => p.title));
  check('1k only describing rows -> honest closest line, never called what he asked', (() => { const j = fin('leotard', [prod('Meowloween Doll Size Leotard', { price: 9 })]); return j.top_check && j.top_check.status === 'closest' && /didn't find plain leotard/.test(j.top_check.say || ''); })());
  check('1l word tables are general (no item titles typed in the rules)', !/cheese knives|meowloween|tillamook|bn94/i.test(rd('producttypes.js') + rd('globalrules.js') + rd('labelsearch.js')));
}

// ---------------------------------------------------------------------
console.log('\n2. Rule 2 — common meaning: a bare word = its usual shopping department; said context wins');
{
  const tab = P.parseRequest('tablet');
  check('2a bare "tablet" = the electronics kind', tab.type && (P.typeInfo(tab.type) || {}).dept === 'electronics', tab);
  check('2b "dishwasher tablets" is not a tablet computer (context wins)', P.parseRequest('dishwasher tablets').type !== tab.type);
  const j1 = fin('tablet', [prod('Disposal Cleaner Tablets 12 ct', { price: 6 }), prod('Samsung Galaxy Tab A9 Tablet 64GB', { price: 150 })]);
  check('2c finalize "tablet": the device leads, the cleaner tablets go down', /Galaxy Tab/.test(top(j1)), j1.products.map((p) => p.title));
  const j2 = fin('dishwasher tablets', [prod('Samsung Galaxy Tab A9 Tablet 64GB', { price: 150 }), prod('Cascade Platinum Dishwasher Tablets 62 ct', { price: 20 })]);
  check('2d finalize "dishwasher tablets": the cleaning tablets lead', /Cascade/.test(top(j2)), j2.products.map((p) => p.title));
  check('2e aisle kinds come from the dictionary itself (>= 6 heads), not a hand list', P.aisleType('dairy') && P.aisleType('pantry') && !P.aisleType('tablet'));
  check('2f a bare aisle name ("bread") still means the aisle', top(fin('bread', [prod('Nature\'s Own Honey Wheat Bread 20 oz', { price: 3 })])).length > 0);
}

// ---------------------------------------------------------------------
console.log('\n3. Rule 3 — normal pack: no case / bulk first unless asked');
{
  check('3a packAsked: "case of water", "bulk rice" yes; "water", "rice" no', G.packAsked('case of water') && G.packAsked('bulk rice') && !G.packAsked('water') && !G.packAsked('rice'));
  check('3b bulkOf: "Case of 8x5 lb" flour, "Pack of 12" food = bulk; "Rice 5 lb" not', G.bulkOf({ title: 'King Arthur Bread Flour Case of 8x5 lb' }, 'food') && G.bulkOf({ title: 'Oatmeal Pack of 12' }, 'food') && !G.bulkOf({ title: 'Great Value Long Grain Rice 5 lb' }, 'food'));
  const j = fin('flour', [prod('King Arthur Flour Bread Case of 8x5 lb', { price: 60 }), prod('Gold Medal All Purpose Flour 5 lb', { price: 4 })]);
  check('3c normal pack leads', /Gold Medal/.test(top(j)), j.products.map((p) => p.title));
  const only = fin('flour', [prod('King Arthur All Purpose Flour Case of 8x5 lb', { price: 60 })]);
  check('3d only bulk -> status bulk + the shared honest line', only.top_check.status === 'bulk' && only.top_check.say === "I didn't find a normal pack of flour. The closest is King Arthur All Purpose Flour Case of 8x5 lb.", only.top_check);
  const asked = fin('case of water', [prod('Pure Life Purified Water 16.9 fl oz Case of 24', { price: 5 })]);
  check('3e asked for a case -> no bulk line', asked.top_check.status !== 'bulk' && !asked.top_check.say, asked.top_check);
}

// ---------------------------------------------------------------------
console.log('\n4. Rule 4 — toy age proven');
{
  const j = fin('toy for 4 year old', [prod('Remote Control Monster Truck Toy', { price: 25 }), prod('LEGO Classic Creative Bricks Toy Ages 4-99', { price: 20 }), prod('Baby Rattle Toy Ages 0-12 months', { price: 8 })]);
  check('4a a stated age covering 4 leads; the unknown-age toy is not top', /Ages 4-99/.test(top(j)), j.products.map((p) => p.title));
  check('4b a stated age NOT covering 4 is not top either', !/Rattle/.test(top(j)));
  const none = fin('toy for 4 year old', [prod('Remote Control Monster Truck Toy', { price: 25 }), prod('Wooden Train Toy Set', { price: 20 })]);
  check('4c none states the age -> the age is said as unconfirmed', /could not confirm/i.test(none.rules_note || '') && none.products.length === 2, none.rules_note);
  const gen = fin('toy', [prod('Remote Control Monster Truck Toy', { price: 25 }), prod('LEGO Classic Creative Bricks Toy Ages 4-99', { price: 20 })]);
  check('4d a general toy request filters nothing and says no age note', gen.products.length === 2 && !/confirm/i.test(gen.rules_note || ''));
}

// ---------------------------------------------------------------------
console.log('\n5. Rule 5 — the final top check on EVERY path');
{
  const j = fin('milk', [prod('Coconut Milk Powder 8 Oz', { price: 5 }), prod('Silk Almond Milk', { price: 4 })]);
  check('5a no plain milk -> closest + "I didn\'t find plain milk. The closest is …" first in say', j.top_check.status === 'closest' && j.top_check.say === "I didn't find plain milk. The closest is Coconut Milk Powder 8 Oz." && String(j.say || '').startsWith(j.top_check.say), j.top_check);
  const ok = fin('milk', [prod('Coconut Milk Powder 8 Oz', { price: 5 }), prod('Great Value Whole Milk 1 Gallon', { price: 3.5 })]);
  check('5b plain milk exists -> it leads, the check says nothing', /Whole Milk/.test(top(ok)) && !ok.top_check.say && ['ok', 'promoted'].includes(ok.top_check.status));
  const lux = fin('handbag', [prod('Hermes Birkin 30 Handbag', { price: 24000, store: 'The Luxury Closet', url: 'https://theluxurycloset.com/x1' }), prod('Women Shoulder Handbag', { price: 30 })]);
  check('5c normal price over luxury when both exist', /Women Shoulder/.test(top(lux)), lux.products.map((p) => p.title));
  const luxOnly = fin('handbag', [prod('Hermes Birkin 30 Handbag', { price: 24000, store: 'The Luxury Closet', url: 'https://theluxurycloset.com/x2' }), prod('Chanel Classic Flap Handbag', { price: 9000, store: 'Farfetch', url: 'https://farfetch.com/y2' })]);
  check('5d only luxury -> status luxury + honest line', luxOnly.top_check.status === 'luxury' && /normal-priced handbag/.test(luxOnly.top_check.say || ''), luxOnly.top_check);
  const pr = fin('rice', [prod('Mahatma Long Grain Rice 2 lb', { price: null }), prod('Great Value Long Grain Rice 5 lb', { price: 4 })]);
  check('5e priced right kind exists -> an unpriced one is never top', pr.products[0].price != null);
  check('5f the check reads its lines from the shared table only (BAIN_LINES)', G.topCheckLine({ status: 'closest', asked: 'eggs', item: 'Egg Nog' }) === "I didn't find plain eggs. The closest is Egg Nog." && !/['"`]I didn't find plain/.test(rd('globalrules.js')));
  check('5g one exported chain: shopSearch finalize -> finalizeList -> globalRulesInto', /const finalize = \(r\) => \{[\s\S]{0,1400}finalizeList\(j, rankQ, b, widened\)/.test(src) && /export function finalizeList\(j, rankQ, b, widened\)[\s\S]{0,1400}globalRulesInto\(j, rankQ, b\.department\)/.test(src));
  check('5h top_check rides every path: multi item parts, list searches, turn answer, live tool, web turn, Android', (src.match(/top_check: /g) || []).length >= 3 && /top_check/.test(rd('turnvoice.js')) && /top_check/.test(rd('turntalk.js')) && /top_note/.test(rd('ai.js')) && /topCheck/.test(rdA('data/Models.kt')) && /topCheck\?\.spokenLine\(\)/.test(rdA('ui/AppViewModel.kt')) && /top_note/.test(rdA('live/LiveTools.kt')));
  check('5i multi-item speech adds each part\'s top line', T.composeMultiSearchSpeech([{ asked: 'milk', products: [{ title: 'Coconut Milk Powder', price: 5, store: 'Walmart' }], top_check: { say: "I didn't find plain milk. The closest is Coconut Milk Powder." } }]).includes("I didn't find plain milk"));
  check('5j cached answers re-pass the check: cache key bumped sc:v142', src.includes("'sc:v146:' + (await") && !src.includes("'sc:v141:' + (await"));
  check('5k never invented: the top line only names the item title, no price / delivery / stock words', !/\$|deliver|in stock|return/i.test(j.top_check.say));
}

// ---------------------------------------------------------------------
console.log('\n6. Rule 6 — one score sheet (25 items + 40 set + 25 unseen), same grading every build');
{
  const items = JSON.parse(rd('tests/items-25.json'));
  const unseen = JSON.parse(rd('tests/unseen-25.json'));
  const ic = items.cases || items, uc = unseen.cases || unseen;
  check('6a 25 Nati items with judges + replay rows', ic.length === 25 && ic.every((c) => c.q && (c.ok || c.age)) && ic.filter((c) => Array.isArray(c.replay)).length >= 24);
  check('6b 25 unseen items, general categories, written before the rule work (made stamp)', uc.length === 25 && /^2026-12-29T01:55/.test(unseen.made || ''));
  check('6c score sheet grades top / top3 / wrong-confident / priced / honest the same way', /top3_right/.test(rd('tests/score-sheet-142.mjs')) && /wrong_conf/.test(rd('tests/score-sheet-142.mjs')) && /forty/.test(rd('tests/score-sheet-142.mjs')));
  const r = spawnSync(process.execPath, [path.join(ROOT, 'tests/score-sheet-142.mjs'), '--sets=items', '--modes=replay'], { encoding: 'utf8', timeout: 240000 });
  const out = String(r.stdout || '') + String(r.stderr || '');
  const m = out.match(/"items\/replay": \{[^}]*\}/);
  check('6d replay run of the 25 items works offline (0 cents)', r.status === 0 && !!m && /"cases": 25/.test(m ? m[0] : '') && /"cents": 0\b/.test(m ? m[0] : ''), (m && m[0]) || out.slice(-400));
}

// ---------------------------------------------------------------------
console.log('\n7. Voice: mic open while she speaks; talking over her stops her; her own echo is ignored; a real answer repeating her words passes');
{
  const q = 'Do you want the red one or the blue one?';
  check('7a "the red one" said off her voice = an answer -> cut', BI.answersHer('the red one', q, false) === true);
  check('7b the same words starting on her voice (tight onset) = echo -> not an answer', BI.answersHer('the red one', q, true) === false);
  check('7c "yes" after her question = answer; "yes" after a statement = not', BI.answersHer('yes', 'Want me to add it to the cart?', false) === true && BI.answersHer('yes', 'Here are three shirts.', false) === false);
  check('7d both choices repeated = her echo, not an answer', BI.answersHer('the red one or the blue one', q, false) === false);
  check('7e onWords checks the answer before the echo test; turntalk passes the real onset', /answersHer\(t, s\.herText, s\.onsetTight\)/.test(rd('bargein.js')) && /onsetTight: !!\(tmB && tmB\.tight\)/.test(rd('turntalk.js')));
  check('7f Android BargeIn has the same answersHer + parity fixtures include the answer cases', /fun answersHer\(/.test(rdA('live/BargeIn.kt')) && /HER_Q/.test(fs.readFileSync(path.join(SHARED, 'tools/make-parity-fixtures.mjs'), 'utf8')));
}

// ---------------------------------------------------------------------
console.log('\n8. Speed (general, no fake progress)');
{
  check('8a kind reader memoised (bounded)', /TTX_MEMO/.test(rd('producttypes.js')) && /TTX_MEMO\.size > 20000/.test(rd('producttypes.js')));
  check('8b feed phase 2 skipped when it would repeat phase 1 (one group / complete same plan)', /seen\.size < n && groups\.length > 1/.test(src) && /complete1 && sameGroups\(plan\.or, plan\.and\) && plan\.and\.length === 1/.test(src));
  check('8c no cost-cap change (dailyBudgetCents 2500, searchReserveCents 6)', /dailyBudgetCents: 2500/.test(src) && /searchReserveCents: 6/.test(src));
}

// ---------------------------------------------------------------------
console.log('\n9. Grocery source (free parts only; off without env; no credentials in code)');
{
  check('9a off without KROGER_* env (and with KROGER_ON=0)', !GR.krogerOn({}) && GR.krogerOn({ KROGER_CLIENT_ID: 'a', KROGER_CLIENT_SECRET: 'b' }) /* test 144: LOCATION_ID no longer required */ && !GR.krogerOn({ KROGER_CLIENT_ID: 'a', KROGER_CLIENT_SECRET: 'b', KROGER_LOCATION_ID: 'c', KROGER_ON: '0' }) && GR.krogerOn({ KROGER_CLIENT_ID: 'a', KROGER_CLIENT_SECRET: 'b', KROGER_LOCATION_ID: 'c' }));
  check('9b leg returns null when off (no network call)', (await GR.krogerProducts({}, { query: 'milk' })) === null && netCalls === 0);
  const m = GR.mapKrogerProduct({ productId: '0001111041600', description: 'Kroger 2% Milk', items: [{ size: '1 gal', price: { regular: 3.49, promo: 0 }, inventory: { stockLevel: 'HIGH' } }] });
  const m2 = GR.mapKrogerProduct({ productId: '7', description: 'No Price Row', items: [{}] });
  check('9c mapping keeps only what the API states (price / stock null when absent)', m.price === 3.49 && m.in_stock === true && m.store === 'Kroger' && m2.price === null && m2.in_stock === null && !('delivery' in m2) && !('return_policy' in m2));
  check('9d wired beside the Walmart leg for food requests, API rows skip the page read', (src.match(/storeApis\(env, q, L, wantWalmart\d?\)/g) || []).length === 4 && /isFoodRequest\(q\) && !excludedStore\(q, 'Kroger'\)/.test(src) && /p\.source === 'kroger_api'\) return p/.test(src));
  check('9e no credentials in code (env names only)', !/KROGER_CLIENT_SECRET\s*[:=]\s*['"][^'"]+['"]/.test(rd('grocery.js') + src) && !/client_secret=/.test(rd('grocery.js')));
  check('9f grocery link patterns: product vs search pages', (GR.groceryLinkKind('https://www.kroger.com/p/kroger-2-milk/0001111041600') || {}).kind === 'product' && (GR.groceryLinkKind('https://www.walmart.com/search?q=milk') || {}).kind === 'search' && (GR.groceryLinkKind('https://www.target.com/p/eggs/-/A-12345678') || {}).kind === 'product');
  const d = spawnSync(process.execPath, [path.join(ROOT, 'tools/grocery-debug-142.mjs')], { encoding: 'utf8', timeout: 20000 });
  const st = spawnSync(process.execPath, [path.join(ROOT, 'tools/grocery-debug-142.mjs'), '--self-test'], { encoding: 'utf8', timeout: 20000 });
  check('9g debug script refuses without --i-am-the-coordinator; offline self-test passes; cap hard 25', d.status === 2 && /SELF_TEST_OK/.test(st.stdout || '') && /HARD_MAX = 25/.test(rd('tools/grocery-debug-142.mjs')));
}

// ---------------------------------------------------------------------
console.log('\n10. Build 142 everywhere + shared lines');
{
  const pbx = (d) => fs.readFileSync(path.join(FILES, d, 'AINShop/AINShop.xcodeproj/project.pbxproj'), 'utf8');
  check('10a voicemode / index / sw v45 / shared config / Android VoiceMode + ApiEndpoints / both iOS pbxproj = 142',
    /BUILD = 'test 146'/.test(rd('voicemode.js')) && /AIN Shop test 146/.test(rd('pages/index.html')) && /var V = 'ainshop-v49-test146'/.test(rd('sw.js'))
    && JSON.parse(fs.readFileSync(path.join(SHARED, 'config.json'), 'utf8')).test_build === 146 && /BUILD = "test 146"/.test(rdA('live/VoiceMode.kt')) && /TEST_BUILD = 146/.test(rdA('data/ApiEndpoints.kt'))
    && ['ain-shop-ios-wrapper', 'ain-shop-ios-wrapper-test127'].every((d) => (pbx(d).match(/CURRENT_PROJECT_VERSION = 146;/g) || []).length === 2));
  const lines = JSON.parse(fs.readFileSync(path.join(SHARED, 'lines/spoken-lines.json'), 'utf8'));
  const ids = JSON.stringify(lines);
  check('10b shared lines top_closest / top_bulk / top_luxury in json + web + Android', ['top_closest', 'top_bulk', 'top_luxury'].every((id) => ids.includes(id) && rd('spokenlines.js').includes(id) && rdA('rules/SpokenLines.kt').includes(id)));
  check('10c Android test file for 142 exists', fs.existsSync(path.join(ANDT, 'data/Test142RulesTest.kt')));
}

globalThis.fetch = realFetch;
console.log('\nnetwork calls attempted: ' + netCalls + ' (all refused) — 0 cents');
console.log('test 142 rules: ' + pass + ' passed, ' + fail + ' failed (typed / simulated — not proof from a phone)');
process.exit(fail ? 1 : 0);
