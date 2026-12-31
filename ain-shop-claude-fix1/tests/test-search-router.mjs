// Apply-five item 1 (Dec 22, 2026): general search fix — intent router,
// department guard, relevance floor, honest nothing-found, typo distance,
// field ranking. Spoken-query test set (100+ cases) + real feed rows.
// Hard gates: 0 wrong-department items on food/recipe queries; a nothing-
// found answer carries no items; direct items not regressed on real data.
// Run: node tests/test-search-router.mjs   (from ain-shop-claude-fix1/)
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as R from '../searchrouter.js';
import * as W from '../_worker.js';
import { searchFeedCandidates, toCandidates } from '../searchcore.js';
import { composeMultiSearchSpeech } from '../turnvoice.js';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
// the guard writes one log line per search with drops; keep test output readable
const realLog = console.log;
console.log = (...a) => { if (typeof a[0] === 'string' && a[0].startsWith('{"dept_guard"')) return; realLog(...a); };
let pass = 0, fail = 0;
const ok = (id, cond, msg) => { if (cond) { pass++; console.log('  ok   ' + id + ' ' + msg); } else { fail++; console.log('FAIL ' + id + ' ' + msg); } };

// ---------------------------------------------------------------- A. intent router (spoken style)
console.log('A. intent router');
const ROUTES = [
  ['make a banana cake', 'make_recipe', ['bananas', 'flour', 'sugar', 'eggs']],
  ['I want to make a banana cake', 'make_recipe', ['bananas', 'flour']],
  ['i wanna bake a chocolate cake tonight', 'make_recipe', ['chocolate chips', 'flour']],
  ['recipe for chocolate chip cookies', 'make_recipe', ['chocolate chips', 'flour', 'baking soda']],
  ['what do I need to make lasagna', 'make_recipe', ['lasagna noodles', 'ricotta']],
  ['ingredients for pancakes', 'make_recipe', ['flour', 'milk', 'eggs']],
  ['help me make banana bread', 'make_recipe', ['bananas', 'baking soda']],
  ['cook chicken soup', 'make_recipe', ['chicken', 'broth']],
  ['make homemade pizza', 'make_recipe', ['pizza dough', 'mozzarella cheese']],
  ['I\'m making tacos for dinner', 'make_recipe', ['taco shells', 'ground beef']],
  ['make a smoothie with bananas', 'make_recipe', ['bananas', 'yogurt']],
  ['make apple pie', 'make_recipe', ['apples', 'pie crust']],
  ['bake blueberry muffins', 'make_recipe', ['blueberries', 'flour']],
  ['make guacamole', 'make_recipe', ['avocados']],
  ['make mac and cheese', 'make_recipe', ['elbow macaroni', 'cheddar cheese']],
  ['stuff for a cheesecake', 'make_recipe', ['cream cheese', 'graham crackers']],
  ['make strawberry shortcake', 'make_recipe', ['strawberry shortcake']],
  ['I want to paint my bedroom', 'make_recipe', ['interior paint', 'paint roller']],
  ['fix a leaky faucet', 'make_recipe', ['faucet washers', 'plumbers tape']],
  ['unclog the bathroom drain', 'make_recipe', ['plunger']],
  ['throw a birthday party for my son', 'make_recipe', ['balloons', 'birthday candles']],
  ['back to school shopping', 'make_recipe', ['backpack', 'notebooks']],
  ['we are going camping this weekend', 'make_recipe', ['tent', 'sleeping bag']],
  ['things for a picnic', 'make_recipe', ['picnic blanket']],
  ['plant a vegetable garden', 'make_recipe', ['potting soil', 'seeds']],
  ['baby shower', 'make_recipe', ['baby shower decorations']],
  // not recipes: products whose names hold a cooking word, and "make" that is not cooking
  ['cooking oil', 'buy_item'], ['baking soda', 'buy_item'], ['baking sheet', 'buy_item'], ['baking powder', 'buy_item'],
  ['make a bed', 'buy_item'], ['make up remover', 'buy_item'], ['makeup brushes', 'buy_item'],
  ['banana cake', 'buy_item'], ['cake', 'buy_item'], ['men tie', 'buy_item'], ['suit size 44', 'buy_item'], ['baby bottles', 'buy_item'],
  ['paint', 'buy_item'], ['cake pan', 'buy_item'], ['blorf zibble', 'buy_item'], ['', 'buy_item'],
  // questions (labelled; the existing paths still answer them)
  ['how much is a ps5', 'question'], ['what is the best vacuum', 'question'], ['is the apple watch waterproof', 'question'],
];
for (const [q, intent, must] of ROUTES) {
  const r = R.routeIntent(q);
  const items = (r.items || []).map((i) => i.query);
  const hasAll = !must || must.every((m) => items.includes(m));
  ok('A ' + JSON.stringify(q), r.intent === intent && hasAll && items.length <= 8, `-> ${r.intent}${items.length ? ' [' + items.join(', ') + ']' : ''}`);
}
// recipe items are all food and searched inside food; project parts carry their own department
const bc = R.routeIntent('make a banana cake');
ok('A9 banana cake: every ingredient is searched inside Food', bc.items.every((i) => i.department === 'food'), bc.items.map((i) => i.query + ':' + i.department).join(', '));
ok('A10 banana cake: no ingredient is a beauty word', bc.items.every((i) => R.queryDepartment(i.query).dept !== 'beauty'), 'ingredient departments: ' + bc.items.map((i) => R.queryDepartment(i.query).dept).join(','));
const party = R.routeIntent('throw a birthday party');
ok('A11 project parts carry their own department', party.items.every((i) => R.DEPARTMENTS[i.department]), party.items.map((i) => i.department).join(','));
ok('A12 recipe intro is plain words and names the ingredients first (test 137)', /^For banana cake you need bananas, flour, sugar, eggs, butter, baking powder, vanilla extract and milk\. Here is what I found\.$/.test(R.recipeIntro(bc)), R.recipeIntro(bc));

// ---------------------------------------------------------------- B. query department (spoken style)
console.log('B. query department');
const DEPTS = [
  ['banana cake', 'food'], ['cake', 'food'], ['bananas', 'food'], ['eggs', 'food'], ['flour', 'food'], ['baking powder', 'food'], ['vanilla extract', 'food'],
  ['chocolate chip cookies', 'food'], ['apple pie', 'food'], ['apple juice', 'food'], ['peanut butter', 'food'], ['ground beef', 'food'], ['olive oil', 'food'],
  ['lasagna', 'food'], ['coffee beans', 'food'], ['honey', 'food'], ['milk', 'food'], ['butter', 'food'],
  ['cake pan', 'kitchen'], ['mixing bowls', 'kitchen'], ['frying pan', 'kitchen'], ['coffee mug', 'kitchen'], ['cake stand', 'kitchen'],
  ['cake mascara', 'beauty'], ['lipstick', 'beauty'], ['body butter', 'beauty'], ['hair mask', 'beauty'], ['perfume for women', 'beauty'], ['wig', 'beauty'], ['shampoo', 'beauty'],
  ['men tie', 'clothing'], ['men\'s tie', 'clothing'], ['suit size 44', 'clothing'], ['bow tie', 'clothing'], ['running shoes', 'clothing'], ['socks', 'clothing'], ['winter jacket', 'clothing'],
  ['baby bottles', 'baby'], ['diapers', 'baby'], ['stroller', 'baby'], ['car seat', 'baby'],
  ['apple charger', 'electronics'], ['headphones', 'electronics'], ['tv', 'electronics'], ['3d printer', 'electronics'], ['phone case', 'electronics'],
  ['ps5', 'video_games'], ['xbox controller', 'video_games'],
  ['golf clubs', 'sports'], ['yoga mat', 'sports'], ['tent', 'sports'],
  ['drywall screws', 'tools'], ['cordless drill', 'tools'], ['paint roller', 'tools'],
  ['potting soil', 'garden'], ['lawn mower', 'garden'],
  ['dog food', 'pets'], ['cat litter', 'pets'],
  ['printer paper', 'office'], ['notebooks', 'office'],
  ['refrigerator', 'appliances'], ['air fryer', 'appliances'],
  ['paper towels', 'cleaning'], ['laundry detergent', 'cleaning'],
  ['vitamins', 'health'], ['toothpaste', 'health'],
  ['engagement ring', 'jewelry'], ['necklace', 'jewelry'],
  ['lego', 'toys'], ['diecast car', 'toys'], ['board game', 'toys'],
  ['balloons', 'party'], ['birthday candles', 'party'],
  ['cookbook', 'media'], ['dvd', 'media'],
  ['motor oil', 'automotive'], ['wiper blades', 'automotive'],
  ['sofa', 'home'], ['bath towels', 'home'],
];
for (const [q, d] of DEPTS) {
  const qd = R.queryDepartment(q);
  ok('B ' + JSON.stringify(q), qd.dept === d && qd.clear, `-> ${qd.dept} (${qd.source})`);
}
// ambiguous: union only, never a single department; never beauty for apple
const apple = R.queryDepartment('apple');
ok('B90 "apple" is ambiguous: food or electronics only', apple.ambiguous && !apple.clear && apple.allowed.includes('food') && apple.allowed.includes('electronics') && !apple.allowed.includes('beauty'), JSON.stringify(apple.allowed));
const aw = R.queryDepartment('apple watch');
ok('B91 "apple watch" -> watches/electronics, never food', !aw.allowed.includes('food') && aw.allowed.includes('electronics'), JSON.stringify(aw.allowed));
const nonsense = R.queryDepartment('blorf zibble');
ok('B92 nonsense has no department', !nonsense.dept && !nonsense.allowed.length, JSON.stringify(nonsense));
ok('B93 department list is fixed, 15-25', R.DEPARTMENT_IDS.length >= 15 && R.DEPARTMENT_IDS.length <= 25, R.DEPARTMENT_IDS.length + ' departments');
ok('B94 every neighbour is a real department', Object.values(R.NEIGHBORS).every((ns) => ns.every((n) => R.DEPARTMENTS[n])), 'neighbours checked');
ok('B95 a hint (recipe part) wins', R.queryDepartment('eggs', { department: 'food' }).dept === 'food' && R.queryDepartment('oil', { department: 'food' }).allowed.includes('food'), 'hint food');

// ---------------------------------------------------------------- C. product department
console.log('C. product department');
const PRODS = [
  [{ title: 'Banana Body Butter 8oz' }, 'beauty'], [{ title: 'Cake Mascara Black' }, 'beauty'], [{ title: 'Banana Hair Mask' }, 'beauty'],
  [{ title: 'Demeter Birthday Cake Perfume for Women by Demeter Cologne Spray 4.0 oz', category: "Women's Perfume" }, 'beauty'],
  [{ title: 'Banana Republic Classic Cologne for Men', category: "Men's Cologne" }, 'beauty'],
  [{ title: 'Banana Cake Mix 15.25 oz' }, 'food'], [{ title: 'King Arthur All-Purpose Flour, 5 lb' }, 'food'], [{ title: 'Eggs Large Grade A 12 ct' }, 'food'],
  [{ title: 'Silk Necktie for Men' }, 'clothing'], [{ title: 'Mens Suit 2 Piece Slim Fit Size 44' }, 'clothing'], [{ title: 'Ragg Cable Crew Socks - Vanilla Confetti' }, 'clothing'],
  [{ title: 'Dr. Brown Baby Bottle 8oz' }, 'baby'], [{ title: 'Nonstick Cake Pan 9 inch' }, 'kitchen'],
  [{ title: '1970 Ford Mustang Boss 1/18 Diecast Model Car', store: 'Diecast', source: 'feed', category: 'Ford|Motormax|1' }, 'toys'],
  [{ title: 'Elden Ring', store: 'YUPLAY', source: 'feed' }, 'video_games'],
  [{ title: 'Tree Breezer', category: 'Apparel & Accessories > Shoes' }, 'clothing'],
  [{ title: 'Ender-3 V3', category: 'Electronics > Print, Copy, Scan & Fax > 3D Printers' }, 'electronics'],
  [{ title: 'K1C', category: 'Electrónica > Fax, escáner, copiadora e impresora > Impresoras 3D' }, 'electronics'],
  [{ title: 'Something Unnamed' }, null],
];
for (const [p, d] of PRODS) {
  const got = R.departmentOfProduct(p);
  ok('C ' + JSON.stringify(p.title).slice(0, 50), got.dept === d, `-> ${got.dept} (${got.source})`);
}

// ---------------------------------------------------------------- D. hard gate: food/recipe queries never pass another department
console.log('D. hard gate: 0 wrong-department on food/recipe queries');
const beautyFoodWords = [];
for (const f of ['feed-cj-fragranceshop.json', 'feed-cj-perfumania.json', 'feed-cj-unice.json', 'feed-cj-amore-mall.json']) {
  const j = JSON.parse(fs.readFileSync(path.join(root, f), 'utf8'));
  for (const e of Object.values(j.entries || {})) {
    // Ground truth is the STORE (independent of the classifier under test):
    // these stores sell beauty; Amore Mall also sells OSULLOC tea (food), so
    // its OSULLOC rows are left out of the beauty pool.
    if (/^OSULLOC/i.test(e.title)) continue;
    if (/\b(banana|cake|vanilla|coconut|honey|chocolate|strawberry|almond|cherry|apple|lemon|sugar|butter|milk|caramel|peach|cookie|cupcake|candy|coffee)\b/i.test(e.title)) {
      beautyFoodWords.push({ title: e.title, category: e.category, store: ((e.offers || [])[0] || {}).store, source: 'feed', url: ((e.offers || [])[0] || {}).url });
    }
  }
}
const junkPool = beautyFoodWords.concat([
  { title: 'Banana Body Butter 8oz' }, { title: 'Cake Mascara Black' }, { title: 'Banana Hair Mask' }, { title: 'Grapes 3D Printed Dragon Egg', category: 'Electronics' },
  { title: 'Lemon Cake', store: 'YUPLAY', source: 'feed' }, { title: 'Play-Doh Kitchen Creations Flip N Pancakes', category: 'Toys & Games' },
  { title: 'Pars & Stripes Golf Cap Candy apple / xl', category: 'Sporting Goods > Outdoor Recreation > Golf' },
]);
const foodPool = [
  { title: 'Fresh Bananas, 1 bunch' }, { title: 'King Arthur All-Purpose Flour, 5 lb' }, { title: 'Domino Granulated Sugar 4 lb' }, { title: 'Large Eggs, 12 ct' },
  { title: 'Land O Lakes Salted Butter, 4 sticks' }, { title: 'Clabber Girl Baking Powder 8.1 oz' }, { title: 'McCormick Pure Vanilla Extract 2 fl oz' },
  { title: 'Great Value Whole Milk, 1 gal' }, { title: 'Betty Crocker Banana Cake Mix' }, { title: 'Arm & Hammer Baking Soda 1 lb' },
];
ok('D0 the real feed pool has beauty rows that share food words', beautyFoodWords.length >= 100, beautyFoodWords.length + ' real beauty rows');
const FOOD_QUERIES = ['banana cake', 'cake', 'banana', 'bananas', 'flour', 'sugar', 'eggs', 'butter', 'baking powder', 'vanilla extract', 'milk', 'chocolate',
  'honey', 'coconut milk', 'almond', 'cherry pie', 'birthday cake', 'vanilla cake', 'strawberries', 'caramel', 'cookies', 'cupcakes', 'coffee', 'lemon', 'peach'];
let wrongDept = 0;
for (const q of FOOD_QUERIES) {
  const pool = junkPool.concat(foodPool);
  const j = { products: pool.slice(), total: pool.length };
  W.guardAnswer(j, q);
  const wrong = j.products.filter((p) => !foodPool.includes(p));   // anything but a real food row is wrong
  wrongDept += wrong.length;
  ok('D ' + JSON.stringify(q), wrong.length === 0 && j.products.length > 0, `kept ${j.products.length}, wrong-department ${wrong.length}${wrong.length ? ': ' + wrong.slice(0, 2).map((p) => p.title.slice(0, 40)).join(' | ') : ''}`);
}
// recipe: every ingredient searched with the food hint, against the junk pool
for (const r of ['make a banana cake', 'recipe for chocolate chip cookies', 'make banana bread', 'what do I need to make lasagna', 'make apple pie']) {
  const route = R.routeIntent(r);
  let bad = 0;
  for (const it of route.items) {
    const j = { products: junkPool.concat(foodPool), total: 1 };
    W.guardAnswer(j, it.query, it.department);
    bad += j.products.filter((p) => !foodPool.includes(p)).length;
  }
  wrongDept += bad;
  ok('D recipe ' + JSON.stringify(r), bad === 0, `${route.items.length} ingredients, wrong-department items ${bad}`);
}
ok('D99 HARD GATE: 0 wrong-department items over all food/recipe cases', wrongDept === 0, 'wrong-department total ' + wrongDept);

// ---------------------------------------------------------------- E. nothing found = no items, honest words
console.log('E. nothing found');
const randomPool = [{ title: 'Blouse Silk Long Sleeve', category: 'Apparel' }, { title: 'Bloom Body Lotion' }, { title: 'Zebra Pen 10 pack' }, { title: 'Blender 1200W' }, { title: 'Bluetooth Speaker' }];
for (const q of ['blorf zibble', 'flibber jabber', 'zorp quix', 'grommelflax', 'snerk vimble']) {
  const j = { products: randomPool.slice(), total: randomPool.length };
  W.guardAnswer(j, q);
  ok('E ' + JSON.stringify(q), j.products.length === 0 && j.total === 0 && j.nothing_found === true && /^I couldn't find/.test(j.say), `products ${j.products.length}, say "${j.say}"`);
}
{
  const j = { products: [{ title: 'Demeter Birthday Cake Perfume', category: "Women's Perfume" }], total: 1 };
  W.guardAnswer(j, 'banana cake');
  ok('E6 food query with only beauty junk -> nothing found, no items', j.products.length === 0 && j.nothing_found && j.dept_dropped === 1, JSON.stringify({ n: j.products.length, say: j.say }));
  const p = { products: [{ title: 'Demeter Birthday Cake Perfume', category: "Women's Perfume" }], total: 1, partial: true };
  W.guardAnswer(p, 'banana cake');
  ok('E7 a partial (whole-web still filling) empties but keeps polling, no nothing-found yet', p.products.length === 0 && !p.nothing_found && p.partial, JSON.stringify(p));
  const open = { products: [{ title: 'Leather Wallet for Men' }, { title: 'World\'s Best Dad Mug' }], total: 2 };
  W.guardAnswer(open, 'something for my dad');
  ok('E8 open request ("something for my dad") is not treated as nonsense', open.products.length === 2, 'kept ' + open.products.length);
  const brand = { products: [{ title: 'Dyson V8 Cordless Vacuum' }, { title: 'Random Junk Item' }], total: 2 };
  W.guardAnswer(brand, 'dyson');
  ok('E9 unknown brand word keeps the rows that name it, drops the rest', brand.products.length === 1 && /Dyson/.test(brand.products[0].title), brand.products.map((p) => p.title).join('|'));
  const none = { products: [], total: 0 };
  ok('E10 an empty answer is left alone (never crashes)', W.guardAnswer(none, 'x') === none && none.products.length === 0, 'ok');
  ok('E11 a guard failure never empties an answer', (() => { const j = { products: [null, { title: 'Eggs 12 ct' }], total: 2 }; W.guardAnswer(j, 'eggs'); return Array.isArray(j.products); })(), 'survives null rows');
}

// ---------------------------------------------------------------- F. typo tolerance + synonyms + field ranking
console.log('F. typos, synonyms, ranking');
ok('F1 soks ~ socks', R.typoClose('soks', 'socks'), '1 edit');
ok('F2 bottel ~ bottle (swap)', R.typoClose('bottel', 'bottle'), 'transposition');
ok('F3 perfum ~ perfume', R.typoClose('perfum', 'perfume'), '1 edit');
ok('F4 blorf is NOT blouse', !R.typoClose('blorf', 'blouse'), 'too far');
ok('F5 headphnes ~ headphones', R.typoClose('headphnes', 'headphones'), '1 edit');
ok('F6 cat is not car (3-letter words exact only)', !R.typoClose('cat', 'car'), 'short words exact');
ok('F7 synonym: couch finds sofa titles', R.fieldMatch({ title: 'Grey Sofa 3 Seater' }, 'couch').titleHits === 1, 'couch->sofa');
ok('F8 synonym: tv finds television titles', R.fieldMatch({ title: 'Samsung 55 inch Television' }, 'tv').titleHits === 1, 'tv->television');
ok('F9 compound: tie finds necktie', R.fieldMatch({ title: 'Silk Necktie' }, 'tie').titleHits === 1, 'necktie holds tie');
ok('F10 typo in title word still matches (headphnes)', R.fieldMatch({ title: 'Wireless Headphones' }, 'headphnes').titleHits === 1, 'typo');
{
  const list = [{ title: 'Kitchen Set', brand: 'Acme', category: 'Spatula' }, { title: 'Acme Turner', brand: 'Spatula Co' }, { title: 'Silicone Spatula 3 pack' }];
  const f = R.relevanceFloor(list, 'spatula', { queryDept: R.queryDepartment('spatula') });
  ok('F11 ranking: title match > brand/attribute > category/description', f.kept.map((p) => p.title).join('|') === 'Silicone Spatula 3 pack|Acme Turner|Kitchen Set', f.kept.map((p) => p.title).join('|'));
}
{
  const list = [{ title: 'Tree Breezer', category: 'Apparel & Accessories > Shoes' }, { title: 'Running Shoe Air' }];
  const f = R.relevanceFloor(list, 'shoes', { queryDept: R.queryDepartment('shoes') });
  ok('F12 model-named feed row in the right department is kept (ranked after title matches)', f.kept.length === 2 && f.kept[0].title === 'Running Shoe Air', f.kept.map((p) => p.title).join('|'));
}
ok('F13 editDistance basics', R.editDistance('kitten', 'sitting') === 3 && R.editDistance('ab', 'ba') === 1, 'osa distance');

// ---------------------------------------------------------------- G. direct items on REAL feed rows (not regressed)
console.log('G. direct items on all real feed rows');
const rows = [];
for (const f of fs.readdirSync(root).filter((f) => f.startsWith('feed-cj-'))) {
  const j = JSON.parse(fs.readFileSync(path.join(root, f), 'utf8'));
  for (const e of Object.values(j.entries || {})) { const o = (e.offers || [])[0] || {}; rows.push({ title: e.title, brand: e.brand, category: e.category, url: o.url, store: o.store, source: 'feed' }); }
}
const cands = toCandidates(rows);
ok('G0 all feed rows loaded', rows.length > 80000, rows.length + ' rows');
// queries whose every core-passed row must survive the guard + floor
const KEEP_ALL = ['perfume', 'women perfume', 'cologne', 'wig', 'human hair wig', '3d printer', 'headphones', 'refrigerator', 'dishwasher', 'leotard', 'shoes',
  'golf shoes', 'soccer cleats', 'engagement ring', 'socks', 'sunglasses', 'bookcase', 'dresser', 'video games', 'sweater', 'necklace', 'bracelet', 'robot vacuum',
  'laptop battery', 'ssd', 'screen protector', 'smart lock', 'diecast car'];
for (const q of KEEP_ALL) {
  const r = searchFeedCandidates(q, null, { candidates: cands, maxN: 200 });
  const prods = r.results.map((c) => c.product);
  const j = { products: prods.slice(), total: prods.length };
  W.guardAnswer(j, q);
  ok('G ' + JSON.stringify(q), j.products.length === prods.length, `core ${prods.length} -> kept ${j.products.length}`);
}
// queries where the guard removes only junk the old search let through
const JUNK = [['suit size 44', /police|pursuit|munsters|funko|battlesuits/i], ['eggs', /3d printed|lego|arctic eggs/i], ['cake', /play-doh|lemon cake|the birthday cake|funko|philosophy/i],
  ['watch', /baywatch|ravenswatch/i], ['golf clubs', /the golf club 2019/i], ['apple', /candy apple/i]];
for (const [q, junkRe] of JUNK) {
  const r = searchFeedCandidates(q, null, { candidates: cands, maxN: 200 });
  const prods = r.results.map((c) => c.product);
  const j = { products: prods.slice(), total: prods.length };
  W.guardAnswer(j, q);
  const removed = prods.filter((p) => !j.products.includes(p));
  ok('G junk ' + JSON.stringify(q), removed.length > 0 && removed.every((p) => junkRe.test(p.title)) && !j.products.some((p) => junkRe.test(p.title)), `removed ${removed.length}: ${removed.slice(0, 3).map((p) => p.title.slice(0, 40)).join(' | ')}`);
}

// ---------------------------------------------------------------- H. worker wiring (structural + pure pieces)
console.log('H. worker wiring');
const src = fs.readFileSync(path.join(root, '_worker.js'), 'utf8');
ok('H1 shopSearch routes before the list split', /routeIntent\(b\.query\)[\s\S]{0,4000}splitShoppingList/.test(src), 'route first');
ok('H2 every answer passes the guard in finalize (test 137: + ingredient flag, then the colour gate)', /j\.products = ranked;\s*\n\s*guardAnswer\(j, rankQ, b\.department(, \{ ingredient: b\.ingredient === true \})?\);\s*\n\s*colorGateInto\(j, rankQ\);/.test(src), 'finalize');
ok('H3 the index answer is guarded so junk falls through to the whole-web leg', /guardAnswer\(\{ products: cands, total: cands\.length, partial: true \}, q\.query, q\.department\)/.test(src), 'indexFirstSearch');
ok('H4 the D1 typo repair only fixes real typos', /if \(!typoClose\(stem, tok\)\) continue;/.test(src), 'typoClose gate');
ok('H5 the whole-web prompt is told the department', /deptNote\(q\)/.test(src) && W.deptNote({ query: 'banana cake' }).includes('Food & Grocery') && W.deptNote({ query: 'blorf zibble' }) === '', W.deptNote({ query: 'banana cake' }).slice(0, 60));
ok('H6 cache key bumped (no junk answer cached under old rules is served)', (src.includes("'sc:v31z:'") || src.includes("'sc:v147:' + (await")) && !src.includes("'sc:v31y:' + (await"), 'v31z (test 140: sc:v140)');   // test 140: bumped again for the one final order   // test 142 re-pin
ok('H7 no new model call in the router module', !/fetch\(|openai|api\.openai/i.test(fs.readFileSync(path.join(root, 'searchrouter.js'), 'utf8')), 'pure');
{
  // one missing ingredient never blocks the others (existing multiItemSearch, now fed by the router)
  const route = R.routeIntent('make a banana cake');
  const m = await W.multiItemSearch(route.items.map((i) => i.query), async (q) => (q === 'baking powder' ? { products: [], total: 0 } : { products: [{ title: q + ' item', price: 1 }], total: 1, query: { query: q } }), {});
  const empty = m.body.results.filter((g) => !g.products.length).map((g) => g.asked);
  ok('H8 one ingredient with nothing found does not block the rest', m.status === 200 && empty.length === 1 && m.body.products.length === route.items.length - 1, `empty: ${empty.join(',')}, found ${m.body.products.length}`);
  const say = composeMultiSearchSpeech(m.body.results, 1);
  ok('H9 spoken recipe answer: one result per ingredient, missing one said plainly', /Nothing found for baking powder\./.test(say) && (say.match(/ 1\. /g) || []).length === route.items.length - 1, say.slice(0, 120) + '…');
}
ok('H10 never searches on silence: empty text routes to a plain item (and shopSearch rejects an empty query as before)', R.routeIntent('   ').intent === 'buy_item' && /if \(!q\.query\) return J\(\{ error: 'bad_request' \}, 400\)/.test(src), 'empty');

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
