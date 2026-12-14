// AIN Shop — Job 5 (Dec 8): "buy my weekly shop", spoken price history,
// "what's on sale this week?", recipe to cart, "do I already have this?",
// "you're running low" reminders, gift finder (age + budget), back-in-stock
// watch, and the kosher symbol reader (report-only — never a verdict).
// Tests the real turnvoice.js recipe/gift parse, the real buywalk.js
// weekly/running-low/price-history/deals/recipe/already-have/stock-watch
// flows, the real pricehistory.js verdicts and the real koshersymbols.js
// reader, with stubs. NO live searches, NO network, NO Cloudflare.
// Run: node tests/test-job5.mjs
import fs from 'fs';
import { fileURLToPath } from 'url';
import path from 'path';
import { turnInput, parseTurnAnswer } from '../../ain-shop-shared/web/turnvoice.js';

const dir = path.dirname(fileURLToPath(import.meta.url));
const webDir = path.join(dir, '..', '..', 'ain-shop-shared', 'web');
const buywalkSrc = fs.readFileSync(path.join(webDir, 'buywalk.js'), 'utf8');
const kosherSrc = fs.readFileSync(path.join(webDir, 'koshersymbols.js'), 'utf8');
const priceHistSrc = fs.readFileSync(path.join(webDir, 'pricehistory.js'), 'utf8');

let pass = 0, fail = 0;
function check(name, cond, extra) {
  if (cond) { pass++; console.log('PASS ' + name); }
  else { fail++; console.log('FAIL ' + name + (extra ? ' — ' + extra : '')); }
}

// ---- fake clock (buywalk's setTimeout all goes through here) ----
let now = 0, timerSeq = 0;
const timers = new Map();
globalThis.setTimeout = (fn, ms) => { const id = ++timerSeq; timers.set(id, { fn, at: now + (ms || 0) }); return id; };
globalThis.clearTimeout = (id) => { timers.delete(id); };
async function advance(ms) {
  const target = now + ms;
  for (;;) {
    let next = null;
    for (const t of timers.values()) if (t.at <= target && (!next || t.at < next.at)) next = t;
    if (!next) break;
    timers.delete([...timers.keys()].find((k) => timers.get(k) === next));
    now = next.at;
    next.fn();
    await Promise.resolve(); await Promise.resolve();
  }
  now = target;
  await Promise.resolve(); await Promise.resolve();
}
async function flush() { for (let i = 0; i < 8; i++) await Promise.resolve(); }

// ---- stubs ----
const store = {};
globalThis.localStorage = {
  getItem: (k) => (k in store ? store[k] : null),
  setItem: (k, v) => { store[k] = String(v); },
  removeItem: (k) => { delete store[k]; },
};
let spoken = [];
globalThis.BAIN_CONVO = { speak: (t) => { spoken.push(t); } };
const S = { lang: 'en', results: [], shown: 0 };
globalThis.BAIN_APP = { S, status: () => {}, announce: () => {}, render: () => {}, sayNative: (t) => { spoken.push(t); } };
globalThis.AIN_TEXT = { shortName: (p) => String(p.title || p.name || '').replace(/\s+/g, ' ').trim() };
let opened = [];
let lastCoVal = null;
function basket() { try { return JSON.parse(store['bain:basket'] || '[]'); } catch (e) { return []; } }
function saveBasket(a) { store['bain:basket'] = JSON.stringify(a.slice(0, 50)); }
globalThis.BAIN_CO = {
  list: () => basket(),
  addToList: (info) => {
    if (!info || !info.url) return null;
    const a = basket();
    const e = { title: String(info.title || '').slice(0, 140), store: info.store || '', url: info.url, origin: (() => { try { return new URL(info.url).origin; } catch (x) { return ''; } })(), platform: 'other', variant_id: null, variant: '', qty: info.quantity || 1, price: info.price != null ? info.price : null, currency: info.currency || null, checkout_url: info.checkout_url || info.url, path: 'product_page', handoff: 'coHelpProduct', added: Date.now() };
    const same = a.find((x) => x.url === e.url);
    if (same) same.qty = Math.min(99, same.qty + e.qty); else a.push(e);
    saveBasket(a);
    return e;
  },
  removeFromList: (n) => { const a = basket(); if (n < 1 || n > a.length) return null; const x = a.splice(n - 1, 1)[0]; saveBasket(a); return x; },
  groups: () => {
    const g = {}, order = [];
    basket().forEach((x, k) => { const key = x.origin || x.store; if (!g[key]) { g[key] = { store: x.store, origin: x.origin, items: [] }; order.push(key); } g[key].items.push(Object.assign({ n: k + 1 }, x)); });
    return order.map((k) => g[k]);
  },
  go: (info) => { if (!info || !info.checkout_url) return false; const at = Date.now(); store['bain:leftForCheckout'] = String(at); lastCoVal = { store: info.store, title: info.title, at }; opened.push(info.checkout_url); return true; },
  lastCo: () => lastCoVal,
  render: () => {},
  camOpen: () => Promise.resolve({ error: 'no_camera' }),
};
globalThis.BAIN_RETURN = { LEFT_KEY: 'bain:leftForCheckout', ASKED_KEY: 'bain:continueAskedAt' };
let histEntries = [];
globalThis.BAIN_HIST = { all: () => histEntries };
let dealsCalls = [];
globalThis.BAIN_DEALS = { command: (t) => { dealsCalls.push(t); return /sale this week/.test(t) ? 'summary' : null; } };
let watchCalls = [];
globalThis.BAIN_WATCH = {
  watchStock: (p) => { watchCalls.push(p); if (!p) return null; return { name: typeof p === 'string' ? p : (p.title || p.short_name || '') }; },
  checkAll: () => Promise.resolve({ results: [{ name: 'Milk', back_in_stock: true, sentence: 'Milk is back in stock at Walmart.' }] }),
  checkSentence: (x) => x.sentence || '',
  all: () => [{ name: 'Milk' }],
};

eval(buywalkSrc);
eval(kosherSrc);
eval(priceHistSrc);
const BW = globalThis.BAIN_BUYWALK;
const K = globalThis.BAIN_KOSHER;
const PH = globalThis.BAIN_PRICEHIST;

const MILK = { title: 'Whole Milk 1 Gallon', price: 3.49, price_text: '$3.49', store: 'Walmart', url: 'https://www.walmart.com/milk' };
const BREAD = { title: 'Whole Wheat Bread', price: 2.49, price_text: '$2.49', store: 'Target', url: 'https://www.target.com/bread' };
const EGGS = { title: 'Large Eggs 12 Count', price: 2.99, price_text: '$2.99', store: 'Walmart', url: 'https://www.walmart.com/eggs' };
function resetAll() {
  for (const k of Object.keys(store)) delete store[k];
  spoken = []; opened = []; lastCoVal = null; now = 0; timerSeq = 0; timers.clear(); dealsCalls = []; watchCalls = []; histEntries = [];
  S.results = [MILK, BREAD, EGGS]; S.shown = 3;
}
function lastSpoken() { return spoken[spoken.length - 1] || ''; }

// ---- 1. recipe parse (turnvoice) ----
let p = parseTurnAnswer(JSON.stringify({ say: 'Making soup.', command: 'recipe', args: { recipe: { dish: 'chicken soup', ingredients: ['chicken', 'carrots', 'onions', 'celery', 'noodles', 'salt', 'pepper', 'parsley', 'bay leaves', 'thyme'] } } }), 'i want to make chicken soup');
check('recipe parse keeps the dish', !!p && p.command === 'recipe' && p.args.recipe.dish === 'chicken soup');
check('recipe parse caps ingredients at 8', !!p && p.args.recipe.ingredients.length === 8);
check('recipe parse keeps plain ingredient words', !!p && p.args.recipe.ingredients[0] === 'chicken' && p.args.recipe.ingredients[1] === 'carrots');
p = parseTurnAnswer(JSON.stringify({ say: 'Making soup.', command: 'recipe', args: { recipe: { dish: 'chicken soup', ingredients: [] } } }), 'i want to make chicken soup');
check('recipe with no ingredients falls back to a search for the dish', !!p && p.command === 'search' && p.args.query === 'chicken soup');
check('prompt tells the model the recipe shape', turnInput('en', 'i want to make chicken soup').indexOf('recipe') !== -1);
// ---- 2. gift parse (turnvoice) ----
p = parseTurnAnswer(JSON.stringify({ say: 'Searching.', command: 'search', args: { query: 'gift for 8 year old boy', max_price: 20 } }), 'find a gift for my 8-year-old under 20 dollars');
check('gift parse keeps gift plus age in the query', !!p && p.args.query === 'gift for 8 year old boy');
check('gift parse carries the budget as max_price', !!p && p.args.max_price === 20);
check('prompt tells the model the gift rule', turnInput('en', 'find a gift for my 8-year-old under 20 dollars').indexOf('gift') !== -1);

// ---- 3. weekly shop: the usual basket ----
resetAll();
const nowMs = Date.now();
histEntries = [
  { title: 'Whole Milk 1 Gallon', store: 'Walmart', url: MILK.url, count: 5, first: nowMs - 30 * 86400000, last: nowMs - 2 * 86400000, price: 3.49 },
  { title: 'Whole Wheat Bread', store: 'Target', url: BREAD.url, count: 3, first: nowMs - 20 * 86400000, last: nowMs - 1 * 86400000, price: 2.49 },
  { title: 'Jam Jar', store: 'Walmart', url: 'https://www.walmart.com/jam', count: 1, first: nowMs - 5 * 86400000, last: nowMs - 5 * 86400000, price: 4.99 },
];
let basketItems = BW._usualBasket();
check('usual basket takes repeat buys only', basketItems.length === 2);
check('usual basket leaves one-offs out', !basketItems.some((x) => /Jam/.test(x.title)));
check('usual basket orders by how often, then how recent', basketItems[0].title === MILK.title && basketItems[1].title === BREAD.title);
check('weekly shop is handled', BW.handleText('buy my weekly shop') === true);
check('weekly shop reads the whole basket out loud', /Your usual basket/.test(lastSpoken()) && /Milk/.test(lastSpoken()) && /Bread/.test(lastSpoken()));
check('weekly shop asks before buying', /Buy them one by one\?/.test(lastSpoken()));
BW.handleText('yes');
check('weekly yes adds the whole basket', basket().length === 2);
check('weekly yes starts the walk', BW._loadWalk() != null && BW._loadWalk().items.length === 2);
await advance(6000);
check('weekly walk opens the first store page', opened.length === 1 && opened[0] === MILK.url);
histEntries = [];
BW.handleText('buy my weekly shop');
check('no usual basket yet says so', /don't have a usual basket yet/.test(lastSpoken()));

// ---- 4. running low ----
resetAll();
histEntries = [
  { title: 'Whole Milk 1 Gallon', store: 'Walmart', url: MILK.url, count: 3, first: nowMs - 21 * 86400000, last: nowMs - 7 * 86400000, price: 3.49 },
  { title: 'Whole Wheat Bread', store: 'Target', url: BREAD.url, count: 2, first: nowMs - 2 * 86400000, last: nowMs, price: 2.49 },
  { title: 'Jam Jar', store: 'Walmart', url: 'https://www.walmart.com/jam', count: 1, first: nowMs - 5 * 86400000, last: nowMs - 5 * 86400000, price: 4.99 },
];
let due = BW._dueItems();
check('running low finds the due item', due.length === 1 && /Milk/.test(due[0].name));
check('running low skips what is not due yet', !due.some((x) => /Bread/.test(x.name)));
check('running low skips one-offs', !due.some((x) => /Jam/.test(x.name)));
BW.handleText('what am i running low on?');
check('running low speaks the rhythm', /running low on Whole Milk/.test(lastSpoken()) && /every week/.test(lastSpoken()) && /7 days/.test(lastSpoken()));
histEntries = [];
BW.handleText('what am i running low on?');
check('nothing due says so', /Nothing looks due right now/.test(lastSpoken()));

// ---- 5. price history: stored prices only, never invented ----
resetAll();
PH.record(MILK.title, MILK.store, 2.99, MILK.url);
S.results = [{ title: MILK.title, price: 3.49, store: 'Walmart', url: MILK.url }];
BW.handleText('was this cheaper last month?');
check('price history reads the cheaper stored price', /It was cheaper before/.test(lastSpoken()) && /\$2.99/.test(lastSpoken()));
S.results = [{ title: 'Mystery Item', price: 9.99, store: 'Walmart', url: 'https://www.walmart.com/mystery' }];
BW.handleText('was this cheaper last month?');
check('never-seen price history says so, invents nothing', /never seen a price/.test(lastSpoken()));
S.results = [];
BW.handleText('was this cheaper last month?');
check('price history with nothing searched says so', /Search for it first/.test(lastSpoken()));

// ---- 6. deals of the week passes through ----
resetAll();
check("what's on sale this week is handled", BW.handleText("what's on sale this week?") === true);
check('deals phrase reaches the deals summary', dealsCalls.length === 1 && /sale this week/.test(dealsCalls[0]));

// ---- 7. recipe to cart: add-all yes/no + undo ----
resetAll();
BW.setPendingRecipe({ dish: 'chicken soup' }, [
  { query: 'chicken', products: [{ title: 'Whole Chicken', price: 5.99, store: 'Walmart', url: 'https://www.walmart.com/chicken' }] },
  { query: 'carrots', products: [{ title: 'Baby Carrots', price: 1.99, store: 'Walmart', url: 'https://www.walmart.com/carrots' }] },
  { query: 'celery', products: [] },
]);
check('recipe pending waits for yes', BW._pending().recipe === true && basket().length === 0);
BW.handleText('yes');
check('recipe yes adds the found ingredients', basket().length === 2);
check('recipe yes names the missing one', /couldn't find celery/.test(lastSpoken()));
check('recipe yes speaks the count', /Added 2 ingredients/.test(lastSpoken()));
BW.handleText('undo that');
check('undo takes the recipe adds back off', basket().length === 0);
BW.setPendingRecipe({ dish: 'chicken soup' }, [{ query: 'chicken', products: [{ title: 'Whole Chicken', price: 5.99, store: 'Walmart', url: 'https://www.walmart.com/chicken' }] }]);
BW.handleText('no');
check('recipe no adds nothing', basket().length === 0 && BW._pending().recipe === false);

// ---- 8. "do I already have this?" ----
resetAll();
BW.handleText('add the milk'); BW.handleText('yes');
BW.handleText('do i already have this?');
check('already-have on the list says so', /already on your list/.test(lastSpoken()));
resetAll();
histEntries = [{ title: MILK.title, store: 'Walmart', url: MILK.url, count: 1, first: nowMs - 2 * 86400000, last: nowMs - 2 * 86400000, price: 3.49 }];
BW.handleText('do i already have this?');
check('already-have bought recently says when', /You bought Whole Milk 1 Gallon 2 days ago/.test(lastSpoken()));
resetAll();
BW.handleText('do i already have this?');
check('already-have neither says so', /haven't bought .* recently/.test(lastSpoken()));

// ---- 9. back-in-stock watch ----
resetAll();
S.results = [{ title: MILK.title, price: 3.49, store: 'Walmart', url: MILK.url, in_stock: false }];
BW.handleText("tell me when it's back");
check('out-of-stock watch is set', watchCalls.length === 1 && /Watching Whole Milk/.test(lastSpoken()) && /back in stock/.test(lastSpoken()));
S.results = [{ title: MILK.title, price: 3.49, store: 'Walmart', url: MILK.url, in_stock: true }];
BW.handleText("tell me when it's back");
check('in-stock item says so instead of watching', /is in stock now at Walmart/.test(lastSpoken()));
BW.handleText('check my watched items');
await flush();
check('check watches speaks the back-in-stock result', /Milk is back in stock at Walmart/.test(lastSpoken()));

// ---- 10. kosher symbol reader: report-only, never a verdict ----
const OU = { title: 'Manischewitz Matzo', labels: ['OU'], store: 'Walmart', url: 'https://www.walmart.com/matzo' };
const TRI = { title: 'Gefen Grape Juice', labels: ['Triangle K'], store: 'Target', url: 'https://www.target.com/juice' };
const NONE = { title: 'Plain Crackers', labels: [], store: 'Walmart', url: 'https://www.walmart.com/crackers' };
check('OU product reports OU', K.answerFor(OU, null) === 'It has an OU symbol.');
check('Triangle K product reports Triangle K', K.answerFor(TRI, null) === 'It has a Triangle K symbol.');
check('no-symbol product says none is listed', K.answerFor(NONE, null) === "I don't see a kosher symbol listed for this one.");
check('"is it kosher?" never returns a yes/no verdict', !/this is (not )?kosher/i.test(K.answerFor(OU, null)) && !/this is (not )?kosher/i.test(K.answerFor(NONE, null)));
check('"is it OU?" on an OU product says yes about the symbol', K.answerFor(OU, 'OU') === 'Yes — it shows an OU symbol.');
check('"is it OU?" on a plain product says no about the symbol', K.answerFor(NONE, 'OU') === "No — I don't see an OU symbol listed for this one.");
check('"ok to eat" does not false-match the OK symbol', K.command('ok to eat') === null);
check('"is this kosher?" is a symbol question, not a verdict', K.command('is this kosher?') != null && K.command('is this kosher?').asked === null);
check('plain shopping words are not kosher questions', K.command('find me red shoes') === null);
resetAll();
S.results = [OU];
BW.handleText('what kosher symbol does it have?');
check('kosher question through the turn path reports the symbol', /It has an OU symbol/.test(lastSpoken()) && !/this is kosher/i.test(lastSpoken()));
S.results = [NONE];
BW.handleText('is this kosher?');
check('kosher question with no symbol says none is listed', /don't see a kosher symbol listed/.test(lastSpoken()));

// ---- 11. gift by person: interests, budget, pick, shared list ----
// (BAIN_SHARE is absent here, so adds go straight to his own list)
const GIFT_IDEAS = [
  { title: 'Silk Scarf', price: 19.99, store: 'Target', url: 'https://www.target.com/scarf' },
  { title: 'Cookbook', price: 29.99, store: 'Amazon', url: 'https://www.amazon.com/cookbook' },
  { title: 'Tea Set', price: 45.00, store: 'Wayfair', url: 'https://www.wayfair.com/tea-set' },
];
let lastSearchBody = null;
globalThis.fetch = async (url, opts) => {
  let body = {};
  try { body = JSON.parse((opts && opts.body) || '{}'); } catch (e) {}
  lastSearchBody = body;
  if (url === '/api/shop/search') return { json: async () => ({ products: GIFT_IDEAS, total: 3 }) };
  return { json: async () => ({ error: 'not_found' }) };
};
resetAll();
check('gift for my wife starts the conversation', BW.handleText("i'm looking for a gift for my wife") === true);
check('gift asks her interests first', /A gift for your wife/.test(lastSpoken()) && /What does she like/.test(lastSpoken()));
check('gift flow is pending', BW._pending().gift === true);
BW.handleText('cooking');
check('gift interests answer asks the budget', /how much do you want to spend/.test(lastSpoken()));
BW.handleText('under fifty dollars');
await flush();
check('gift budget of fifty dollars is applied to the search', lastSearchBody && lastSearchBody.max_price === 50);
check('gift reads three ideas with price and store', /Here are some ideas for your wife/.test(lastSpoken()) && /Silk Scarf/.test(lastSpoken()) && /Cookbook/.test(lastSpoken()) && /\$19.99/.test(lastSpoken()) && /Target/.test(lastSpoken()));
BW.handleText('the second one');
check('gift pick the second one adds the cookbook', basket().some((x) => x.url === 'https://www.amazon.com/cookbook') && basket().length === 1);
check('gift pick says it is on his list', /is on your list/.test(lastSpoken()));
// the cheaper one, with both questions skipped
resetAll();
BW.handleText('a gift for my son');
check('gift for my son uses he', /What does he like/.test(lastSpoken()));
BW.handleText('skip');
BW.handleText('skip');
await flush();
check('gift budget skip still searches and reads ideas', /Here are some ideas for your son/.test(lastSpoken()));
BW.handleText('the cheaper one');
check('gift pick the cheaper one adds the cheapest idea', basket().some((x) => x.url === 'https://www.target.com/scarf'));
// never mind cancels
resetAll();
BW.handleText('a gift for my mother');
BW.handleText('never mind');
check('gift never mind cancels the flow', /Okay, forget the gift/.test(lastSpoken()) && BW._pending().gift === false && basket().length === 0);
// a fresh search during the gift cancels and falls through
resetAll();
BW.handleText('a gift for my wife');
check('gift flow waits for the interests answer', BW._pending().gift === true);
check('a fresh search during the gift falls through', BW.handleText('find me red shoes') === false && BW._pending().gift === false);
// age + budget gifts do NOT start the conversation — server turn
resetAll();
check('age and budget gift falls through to the server turn', BW.handleText('find a gift for my 8-year-old under 20 dollars') === false && BW._pending().gift === false);
check('gift with a budget in the words falls through', BW.handleText('a gift for my wife under 50 dollars') === false);
// a pick with no gift pending falls through
resetAll();
check('a pick with no gift pending falls through', BW.handleText('the second one') === false);
// the shared case: the pick asks which list, and the family list is chosen
resetAll();
let sharedPushes = [];
globalThis.BAIN_SHARE = { state: () => ({ code: 'CODE000001', role: 'owner', name: 'Nati' }), myName: () => 'Nati', pushItem: (item) => { sharedPushes.push(item); return Promise.resolve({ ok: true }); } };
BW.handleText('a gift for my wife');
BW.handleText('cooking');
BW.handleText('skip');
await flush();
BW.handleText('the first one');
check('gift pick with a share asks which list', /Your list or the family list\?/.test(lastSpoken()) && BW._pending().listChoice === true && basket().length === 0);
BW.handleText('the family list');
await flush();
check('gift pick to the family list pushes it shared', sharedPushes.some((x) => x.url === 'https://www.target.com/scarf') && BW._familyList().some((x) => x.url === 'https://www.target.com/scarf'));
check('gift pick to the family list says the family can see it', /is on the family list/.test(lastSpoken()) && /your family can see it/.test(lastSpoken()));
check('gift pick to the family list skips his own list', !basket().some((x) => x.url === 'https://www.target.com/scarf'));
// and "my list" at the choice keeps it private
resetAll();
sharedPushes = [];
BW.handleText('a gift for my wife');
BW.handleText('cooking');
BW.handleText('skip');
await flush();
BW.handleText('the first one');
BW.handleText('my list');
check('gift pick to my list keeps it private', basket().some((x) => x.url === 'https://www.target.com/scarf') && sharedPushes.length === 0);
globalThis.BAIN_SHARE = undefined;

console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
