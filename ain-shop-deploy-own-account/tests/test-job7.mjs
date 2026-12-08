// AIN Shop — Job 7 (Dec 8): "is this price fair?", "buy it when it
// hits my price", "what does it look like?", "read the label", "find
// me a coupon", "compare these side by side", "watch this for me",
// "read my receipt", "order it every two weeks" — plus the two family
// extras (voice reminders for regular items, weekly spoken family
// deals roundup). "Talk to a real person" is EXCLUDED and must not
// be built: it falls through. Tests the real buywalk.js, the real
// pricehistory.js verdicts and the real parseIdentify label/receipt
// fields from _worker.js, with stubs. NO live searches, NO network,
// NO Cloudflare. Run: node tests/test-job7.mjs
import fs from 'fs';
import { fileURLToPath } from 'url';
import path from 'path';
import { parseIdentify } from '/home/hatch/workspace/goals/ain-shop-voice-only-shopping-app/files/ain-shop-shared/web/_worker.js';

const dir = path.dirname(fileURLToPath(import.meta.url));
const webDir = path.join(dir, '..', '..', 'ain-shop-shared', 'web');
const buywalkSrc = fs.readFileSync(path.join(webDir, 'buywalk.js'), 'utf8');
const priceHistSrc = fs.readFileSync(path.join(webDir, 'pricehistory.js'), 'utf8');

let pass = 0, fail = 0;
function check(name, cond, extra) {
  if (cond) { pass++; console.log('PASS ' + name); }
  else { fail++; console.log('FAIL ' + name + (extra ? ' — ' + extra : '')); }
}
async function flush() { for (let i = 0; i < 12; i++) await Promise.resolve(); }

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
let detailsByUrl = {};
globalThis.BAIN_APP = {
  S, status: () => {}, announce: () => {}, render: () => {}, sayNative: (t) => { spoken.push(t); },
  details: (i) => Promise.resolve(detailsByUrl[(S.results[i] || {}).url] || null),
};
globalThis.AIN_TEXT = { shortName: (p) => String(p.title || p.name || '').replace(/\s+/g, ' ').trim() };
let opened = [];
let lastCoVal = null;
let camCb = null, camOpts = null;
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
  camOpen: (cb, opts) => { camCb = cb; camOpts = opts || null; return Promise.resolve({ ok: true }); },
};
globalThis.BAIN_RETURN = { LEFT_KEY: 'bain:leftForCheckout', ASKED_KEY: 'bain:continueAskedAt' };
let histEntries = [];
globalThis.BAIN_HIST = { all: () => histEntries };
globalThis.BAIN_DEALS = { command: () => null };
let watchList = [];
let watchCheckResults = [];
globalThis.BAIN_WATCH = {
  add: (p, opts) => {
    const e = { id: 'w-' + String(p.url).replace(/[^a-z0-9]+/gi, '-').slice(0, 60), query: (opts && opts.query) || p.title, title: p.title, name: p.title, store: p.store || '', url: p.url, first_price: p.price != null ? p.price : null, target_price: opts && opts.target_price != null ? opts.target_price : null, last_price: p.price != null ? p.price : null, last_checked: 0, last_change: 'unchecked' };
    const ix = watchList.findIndex((x) => x.id === e.id);
    if (ix >= 0) watchList[ix] = e; else watchList.unshift(e);
    return e;
  },
  all: () => watchList.slice(),
  forget: (q) => { const i = typeof q === 'number' ? q - 1 : -1; if (i >= 0 && watchList[i]) return watchList.splice(i, 1)[0]; return null; },
  checkAll: () => Promise.resolve({ checked: watchCheckResults.length, results: watchCheckResults, searches_used: 0 }),
  checkSentence: (x) => x.sentence || '',
  watchStock: () => null,
};
globalThis.BAIN_SHARE = undefined;
const searchStub = {};
globalThis.fetch = async (url, opts) => {
  let body = {};
  try { body = JSON.parse((opts && opts.body) || '{}'); } catch (e) {}
  let j = { error: 'not_found' };
  if (url === '/api/shop/search') j = { products: searchStub[body.query] || [], total: (searchStub[body.query] || []).length };
  else if (url === '/api/shop/details') j = detailsByUrl[body.url] || { error: 'not_found' };
  return { json: async () => j };
};

eval(buywalkSrc);
eval(priceHistSrc);
let BW = globalThis.BAIN_BUYWALK;
const PH = globalThis.BAIN_PRICEHIST;
function reeval() { eval(buywalkSrc); BW = globalThis.BAIN_BUYWALK; }

const SCISSORS = { title: 'HENCKELS 3-Piece Scissors Set', price: 34.99, price_text: '$34.99', store: 'Wayfair', url: 'https://www.wayfair.com/scissors', brand: 'Henckels' };
const PEELER = { title: 'OXO Good Grips Potato Peeler', price: 9.99, price_text: '$9.99', store: 'Walmart', url: 'https://www.walmart.com/peeler', brand: 'OXO' };
const BELT = { title: "Levi's Boys Belt", price: 12.99, price_text: '$12.99', store: 'Target', url: 'https://www.target.com/belt', brand: "Levi's" };
const MILK = { title: 'Whole Milk 1 Gallon', price: 3.49, price_text: '$3.49', store: 'Walmart', url: 'https://www.walmart.com/milk' };
function resetAll() {
  for (const k of Object.keys(store)) delete store[k];
  for (const k of Object.keys(searchStub)) delete searchStub[k];
  spoken = []; opened = []; lastCoVal = null; camCb = null; camOpts = null; histEntries = []; detailsByUrl = {};
  watchList = []; watchCheckResults = [];
  globalThis.BAIN_SHARE = undefined;
  S.results = [SCISSORS, PEELER, BELT]; S.shown = 3; S.query = 'scissors';
}
function lastSpoken() { return spoken[spoken.length - 1] || ''; }

// ---- 1. "is this price fair?" ----
resetAll();
PH.record(SCISSORS.title, SCISSORS.store, 29.99, SCISSORS.url);
searchStub.scissors = [{ title: 'Budget Scissors', price: 19.99, store: 'Target', url: 'https://www.target.com/budget-scissors' }];
searchStub['scissors used'] = [{ title: 'Used HENCKELS Scissors', price: 15.00, store: 'eBay', url: 'https://www.ebay.com/used-scissors' }];
check('fair price is handled', BW.handleText('is this price fair?') === true);
await flush();
check('fair price reads the cheaper past price', /It was cheaper before/.test(lastSpoken()) && /\$29.99/.test(lastSpoken()));
check('fair price finds it cheaper live', /I found it cheaper/.test(lastSpoken()) && /\$19.99/.test(lastSpoken()));
check('fair price finds a used one', /A used one is listed at \$15.00/.test(lastSpoken()));
resetAll();
PH.record(SCISSORS.title, SCISSORS.store, 34.99, SCISSORS.url);
searchStub.scissors = [{ title: 'Dear Scissors', price: 39.99, store: 'Amazon', url: 'https://www.amazon.com/dear-scissors' }];
searchStub['scissors used'] = [];
BW.handleText('is this price fair?');
await flush();
check('fair price at the lowest seen says so', /That's a fair price/.test(lastSpoken()) && /lowest price I have seen/.test(lastSpoken()));
check('fair price with nothing cheaper says so', /couldn't find it cheaper anywhere/.test(lastSpoken()));
resetAll();
searchStub.scissors = [{ title: 'Brand New Scissors', price: 39.99, store: 'Amazon', url: 'https://www.amazon.com/new-scissors' }];
searchStub['scissors used'] = [{ title: 'Scissors Set', price: 12.00, store: 'eBay', url: 'https://www.ebay.com/scissors-set' }];
BW.handleText('is this price fair?');
await flush();
check('fair price with no history says so, invents none', /I have no past price/.test(lastSpoken()));
check('a new item is never called used', !/A used one is listed/.test(lastSpoken()));
S.results = [{ title: 'Mystery Item', store: 'Walmart', url: 'https://www.walmart.com/mystery' }];
BW.handleText('is this price fair?');
check('fair price with no price says so', /no price listed/.test(lastSpoken()));
S.results = [];
BW.handleText('is this price fair?');
check('fair price with nothing searched says so', /Search for it first/.test(lastSpoken()));

// ---- 2. "buy it when it hits my price" ----
resetAll();
check('buy at price is handled', BW.handleText('buy it when it hits $50') === true);
check('buy at price sets a target watch', watchList.length === 1 && watchList[0].target_price === 50);
check('buy at price records the buy intent', Object.keys(BW._buyAtIntents()).length === 1);
check('buy at price promises to ask first', /when it hits \$50.00 I\'ll ask you before I buy anything/.test(lastSpoken()));
BW.handleText('buy the scissors when it drops to $10');
check('buy at price on a named item sets the target', watchList.length === 1 && watchList[0].target_price === 10);
resetAll();
BW.handleText('buy it when it hits $50');
check('buy at price with no price says so', BW.handleText('buy it when it hits') === true && /Tell me the price/.test(lastSpoken()));
// the check: the price hit its target — the buy question speaks last
const wid = watchList[0].id;
watchCheckResults = [
  { watch: { id: wid, target_price: 50, name: SCISSORS.title }, target_hit: true, price: 49.99, product: SCISSORS, sentence: 'Scissors dropped.' },
  { watch: { id: 'w-other', name: 'Milk' }, change: 'same', price: 3.49, product: MILK, sentence: 'Milk is the same price.' },
];
BW.handleText('check my watched items');
await flush();
check('a target hit asks to buy, last', /Want me to buy it now\?/.test(lastSpoken()) && lastSpoken().indexOf('Milk is the same price') < lastSpoken().indexOf('Want me to buy it now'));
check('a target hit waits for his yes', BW._pending().buyAt === true);
BW.handleText('yes');
check('buy at price yes opens the store page', opened.includes(SCISSORS.url));
check('buy at price yes clears the intent and the watch', Object.keys(BW._buyAtIntents()).length === 0 && watchList.length === 0);
// the no path: a fresh hit, then no
resetAll();
BW.handleText('buy it when it hits $50');
watchCheckResults = [{ watch: { id: watchList[0].id, target_price: 50, name: SCISSORS.title }, target_hit: true, price: 49.99, product: SCISSORS, sentence: 'Scissors dropped.' }];
BW.handleText('check my watched items');
await flush();
check('a second target hit asks again', BW._pending().buyAt === true);
BW.handleText('no');
check('buy at price no buys nothing and stops watching', /I won\'t buy it/.test(lastSpoken()) && opened.length === 0 && watchList.length === 0 && Object.keys(BW._buyAtIntents()).length === 0);
// no hit: the normal sentence, no question
resetAll();
BW.handleText('buy it when it hits $50');
watchCheckResults = [{ watch: { id: watchList[0].id, target_price: 50, name: SCISSORS.title }, target_hit: false, change: 'same', price: 54.99, product: SCISSORS, sentence: 'Scissors are $54.99.' }];
BW.handleText('check my watched items');
await flush();
check('no target hit asks nothing', BW._pending().buyAt === false && !/Want me to buy it/.test(lastSpoken()));

// ---- 3. "what does it look like?" ----
resetAll();
detailsByUrl[SCISSORS.url] = { looks: 'A red leather handbag with gold hardware and a shoulder strap.', rating: 4.5, reviews: 12 };
BW.handleText('what does it look like?');
await flush();
check('look speaks the listing photo description', /A red leather handbag with gold hardware/.test(lastSpoken()));
resetAll();
detailsByUrl[SCISSORS.url] = { description: 'A red leather bag, 12 inches wide, with a flat base.', specs: ['material: leather', 'size: 12 inches'], color: 'red' };
BW.handleText('what does it look like?');
await flush();
check('look without a photo description pulls color size material', /It looks red/.test(lastSpoken()) && /12 inches/.test(lastSpoken()) && /made of leather/.test(lastSpoken()));
resetAll();
detailsByUrl[SCISSORS.url] = { description: 'A useful item.', specs: [] };
BW.handleText('what does it look like?');
await flush();
check('look with nothing to describe says so, invents none', /doesn't describe how it looks/.test(lastSpoken()));
check('look parts pull color material size from text', (() => { const lp = BW._lookParts('a blue cotton shirt, 14 inches, round neck'); return lp.colors.includes('blue') && lp.materials.includes('cotton') && lp.size === '14 inches' && lp.shapes.includes('round'); })());
S.results = [];
BW.handleText('what does it look like?');
check('look with nothing searched says so', /Search for it first/.test(lastSpoken()));

// ---- 4. "read the label" ----
resetAll();
check('read the label is handled', BW.handleText('read the label') === true);
check('label opens the camera without the barcode reader', camCb != null && camOpts && camOpts.skipBarcode === true);
camCb({ label: { ingredients: ['wheat flour', 'water', 'salt'], allergens: ['contains wheat'], expiry: 'best before 12 March 2027' } });
check('label reads ingredients allergens expiry', /Ingredients: wheat flour, water, salt/.test(lastSpoken()) && /Allergens: contains wheat/.test(lastSpoken()) && /Expiry: best before 12 March 2027/.test(lastSpoken()));
BW.handleText('read the label');
camCb({ label: null });
check('a photo with no label says so', /couldn't read a label/.test(lastSpoken()));
BW.handleText('read the label');
camCb({ kind: 'barcode', text: '012345678905' });
check('a barcode is not a label', /I see a barcode, not a label/.test(lastSpoken()));

// ---- 5. "find me a coupon" ----
resetAll();
S.results = [{ title: 'Blue Shoes', price: 29.99, store: 'Walmart', url: 'https://www.walmart.com/shoes', notes: 'Use code SAVE20 at checkout' }];
BW.handleText('find me a coupon');
await flush();
check('coupon printed on the listing is reported', /use code SAVE20/.test(lastSpoken()) && /It may not work at checkout/.test(lastSpoken()));
resetAll();
S.results = [SCISSORS];
searchStub['HENCKELS 3-Piece Scissors Set coupon code Wayfair'] = [{ title: 'Wayfair Coupon Code SAVE20 — 20% Off', store: 'Wayfair', url: 'https://www.wayfair.com/coupons' }];
BW.handleText('find me a coupon');
await flush();
check('coupon found by search is reported with the code', /I found a coupon listed: code SAVE20/.test(lastSpoken()));
resetAll();
S.results = [SCISSORS];
searchStub['HENCKELS 3-Piece Scissors Set coupon code Wayfair'] = [{ title: 'Walmart Coupon Code for All Items', store: 'Walmart', url: 'https://www.walmart.com/coupons' }];
BW.handleText('find me a coupon');
await flush();
check('"code for" never becomes a coupon code', /couldn't find a coupon/.test(lastSpoken()));
resetAll();
S.results = [SCISSORS];
searchStub['HENCKELS 3-Piece Scissors Set coupon code Wayfair'] = [{ title: 'Earn 5% Cashback at Walmart', store: 'Walmart', url: 'https://www.walmart.com/cashback' }];
BW.handleText('find me a coupon');
await flush();
check('cashback listed is reported as cashback', /I found cashback listed/.test(lastSpoken()));
resetAll();
S.results = [SCISSORS];
searchStub['HENCKELS 3-Piece Scissors Set coupon code Wayfair'] = [];
BW.handleText('find me a coupon');
await flush();
check('no coupon anywhere says so', /couldn't find a coupon for this one/.test(lastSpoken()));

// ---- 6. "compare these side by side" ----
resetAll();
S.results = [SCISSORS, PEELER, BELT];
detailsByUrl[SCISSORS.url] = { rating: 4.7, reviews: 62, color: 'silver', specs: [] };
detailsByUrl[PEELER.url] = { rating: 4.2, reviews: 18, color: 'black', specs: [] };
detailsByUrl[BELT.url] = { rating: null, reviews: null, color: 'brown', specs: [] };
BW.handleText('compare these side by side');
await flush();
check('compare reads all three with price and store', /HENCKELS/.test(lastSpoken()) && /\$34.99/.test(lastSpoken()) && /OXO/.test(lastSpoken()) && /Belt/.test(lastSpoken()));
check('compare names the cheapest', /Cheapest is .*Peeler.*\$9.99/.test(lastSpoken()));
check('compare names the best rated', /Best rated is .*HENCKELS.*4.7 out of 5/.test(lastSpoken()));
check('compare never invents a missing rating', /no rating listed/.test(lastSpoken()));
resetAll();
S.results = [SCISSORS];
BW.handleText('compare these');
check('compare with one result says so', /need at least two results/.test(lastSpoken()));

// ---- 7. "watch this for me" (saved search) ----
resetAll();
S.query = 'red shoes';
S.results = [
  { title: 'Red Running Shoes', price: 49.99, store: 'Nike', url: 'https://www.nike.com/red-shoes' },
  { title: 'Red Canvas Shoes', price: 29.99, store: 'Target', url: 'https://www.target.com/red-shoes' },
];
check('watch this search is handled', BW.handleText('watch this for me') === true);
check('watch this search confirms it', /I'll watch the search for red shoes/.test(lastSpoken()));
check('watch this search saves what was seen', BW._savedSearches().length === 1 && BW._savedSearches()[0].seen.length === 2);
searchStub['red shoes'] = [
  { title: 'Red Running Shoes', price: 39.99, store: 'Nike', url: 'https://www.nike.com/red-shoes' },
  { title: 'Red Canvas Shoes', price: 29.99, store: 'Target', url: 'https://www.target.com/red-shoes' },
  { title: 'Red Leather Shoes', price: 59.99, store: 'Walmart', url: 'https://www.walmart.com/red-shoes' },
];
BW.handleText('check my saved searches');
await flush();
check('saved search check finds the new one', /new: Red Leather Shoes/.test(lastSpoken()));
check('saved search check finds the price change', /Red Running Shoes changed from \$49.99 to \$39.99/.test(lastSpoken()));
BW.handleText('check my saved searches');
await flush();
check('saved search check with nothing new says so', /Nothing new for red shoes/.test(lastSpoken()));
resetAll();
BW.handleText('check my saved searches');
check('no saved searches says so', /not watching any searches yet/.test(lastSpoken()));
S.results = [];
BW.handleText('watch this for me');
check('watch this with nothing searched says so', /Search for something first/.test(lastSpoken()));

// ---- 8. "read my receipt" ----
resetAll();
check('read my receipt is handled', BW.handleText('read my receipt') === true);
check('receipt opens the camera without the barcode reader', camCb != null && camOpts && camOpts.skipBarcode === true);
camCb({ receipt: { store: 'Walmart', items: [{ name: 'Milk', price: 3.49 }, { name: 'Bread', price: 2.49 }], total: 5.98, total_read: true } });
check('receipt reads the store items and total', /Receipt from Walmart/.test(lastSpoken()) && /Milk \$3.49/.test(lastSpoken()) && /Total \$5.98/.test(lastSpoken()));
check('receipt total that adds up checks out', /That checks out/.test(lastSpoken()));
BW.handleText('read my receipt');
camCb({ receipt: { store: 'Target', items: [{ name: 'Milk', price: 3.49 }, { name: 'Bread', price: 2.49 }], total: 6.48, total_read: true } });
check('receipt total above the items says the difference may be tax', /more than the items add up to/.test(lastSpoken()) && /may be tax/.test(lastSpoken()));
BW.handleText('read my receipt');
camCb({ receipt: null });
check('a photo with no receipt says so', /couldn't read a receipt/.test(lastSpoken()));
BW.handleText('read my receipt');
camCb({ kind: 'barcode', text: '012345678905' });
check('a barcode is not a receipt', /I see a barcode, not a receipt/.test(lastSpoken()));

// ---- 9. "order it every two weeks" (scheduled re-buys) ----
check('interval every week is 7 days', BW._parseInterval('every week') === 7);
check('interval every two weeks is 14 days', BW._parseInterval('every two weeks') === 14);
check('interval every three weeks is 21 days', BW._parseInterval('every three weeks') === 21);
check('interval every month is 30 days', BW._parseInterval('every month') === 30);
check('interval every day is 1 day', BW._parseInterval('every day') === 1);
check('interval with no unit is null', BW._parseInterval('sometimes') === null);
resetAll();
S.results = [MILK];
check('order it every two weeks is handled', BW.handleText('order it every two weeks') === true);
check('order it every two weeks saves the schedule', BW._schedules().length === 1 && BW._schedules()[0].everyDays === 14);
check('order it every two weeks promises to ask first', /I'll ask you before each order goes through/.test(lastSpoken()));
BW.handleText('order it every week');
check('re-scheduling the same item updates it', BW._schedules().length === 1 && BW._schedules()[0].everyDays === 7);
BW.handleText('what am i ordering regularly?');
check('list schedules reads them back', /Whole Milk 1 Gallon every week/.test(lastSpoken()));
BW.handleText('stop ordering the milk');
check('stop ordering removes the schedule', BW._schedules().length === 0 && /Stopped ordering/.test(lastSpoken()));
resetAll();
S.results = [];
BW.handleText('order it every two weeks');
check('order it with nothing searched says so', /Search for it first/.test(lastSpoken()));
// a due order at open: yes buys it, no snoozes it
resetAll();
S.results = [MILK];
BW.handleText('order it every two weeks');
store['bain:schedules'] = JSON.stringify([{ id: BW._schedules()[0].id, title: MILK.title, store: 'Walmart', url: MILK.url, price: 3.49, currency: null, checkout_url: MILK.url, everyDays: 14, nextDue: Date.now() - 1000, lastOrdered: null }]);
histEntries = [{ title: MILK.title, store: 'Walmart', url: MILK.url, count: 3, first: Date.now() - 30 * 86400000, last: Date.now() - 10 * 86400000, price: 3.49 }];
check('welcome back reminds him of the due order and the running-low item', BW.maybeWelcomeBack() === true && /due to reorder/.test(spoken.join(' ')) && /running low on/.test(spoken.join(' ')));
check('welcome back waits for the re-buy yes', BW._pending().rebuy === true);
check('welcome back speaks only once per page load', BW.maybeWelcomeBack() === false);
BW.handleText('yes');
check('re-buy yes opens the store page', opened.includes(MILK.url));
check('re-buy yes pushes the next order out', BW._schedules()[0].nextDue > Date.now());
reeval();
resetAll();
S.results = [MILK];
BW.handleText('order it every two weeks');
store['bain:schedules'] = JSON.stringify([{ id: BW._schedules()[0].id, title: MILK.title, store: 'Walmart', url: MILK.url, price: 3.49, currency: null, checkout_url: MILK.url, everyDays: 14, nextDue: Date.now() - 1000, lastOrdered: null }]);
BW.maybeWelcomeBack();
BW.handleText('no');
check('re-buy no buys nothing and asks again tomorrow', /I'll ask again tomorrow/.test(lastSpoken()) && opened.length === 0 && BW._schedules()[0].nextDue > Date.now() && BW._schedules()[0].nextDue <= Date.now() + 86400000 + 60000);

// ---- 10. family extras: weekly spoken family deals roundup ----
resetAll();
globalThis.BAIN_SHARE = { state: () => ({ code: 'CODE000001', role: 'owner', name: 'Nati' }) };
store['bain:familylist'] = JSON.stringify([{ title: MILK.title, store: 'Walmart', url: MILK.url, price: 3.49, added_by: 'Nati' }]);
searchStub[MILK.title] = [{ title: MILK.title, price: 2.99, store: 'Target', url: 'https://www.target.com/milk' }];
check('family deals is handled', BW.handleText('family deals') === true);
await flush();
check('family deals names the cheaper fresh price', /Family deals this week/.test(lastSpoken()) && /Whole Milk 1 Gallon is \$2.99 at Target/.test(lastSpoken()) && /it was \$3.49 on your list/.test(lastSpoken()));
searchStub[MILK.title] = [{ title: MILK.title, price: 3.99, store: 'Target', url: 'https://www.target.com/milk' }];
BW.handleText("what's on sale for the family this week?");
await flush();
check('family deals with no sale says so', /Nothing on the family list is on sale this week/.test(lastSpoken()));
globalThis.BAIN_SHARE = undefined;
BW.handleText('family deals');
check('family deals with no share says so', /isn't shared yet/.test(lastSpoken()));
globalThis.BAIN_SHARE = { state: () => ({ code: 'CODE000001', role: 'owner', name: 'Nati' }) };
store['bain:familylist'] = JSON.stringify([]);
BW.handleText('family deals');
check('family deals with an empty family list says so', /The family list is empty/.test(lastSpoken()));

// ---- 11. parseIdentify: label and receipt fields (real worker function) ----
let pi = parseIdentify(JSON.stringify({ identified: true, description: 'a jar', search_query: 'jam', confidence: 'high', label: { ingredients: ['wheat flour', 'water', 'salt'], allergens: ['contains wheat'], expiry: 'best before 12 March 2027' } }));
check('parseIdentify returns the label fields', pi.label && pi.label.ingredients.length === 3 && pi.label.allergens[0] === 'contains wheat' && pi.label.expiry === 'best before 12 March 2027');
pi = parseIdentify(JSON.stringify({ identified: true, description: 'a receipt', search_query: '', confidence: 'high', receipt: { store: 'Walmart', items: [{ name: 'Milk', price: 3.49 }, { name: 'Bread', price: 2.49 }], total: 5.98, total_read: true } }));
check('parseIdentify returns the receipt fields', pi.receipt && pi.receipt.store === 'Walmart' && pi.receipt.items.length === 2 && pi.receipt.total === 5.98);
pi = parseIdentify(JSON.stringify({ identified: true, description: 'a bottle', search_query: 'water', confidence: 'high' }));
check('parseIdentify without label or receipt gives null for both', pi.label === null && pi.receipt === null);
pi = parseIdentify(JSON.stringify({ identified: true, description: 'x', search_query: 'x', confidence: 'high', list_lines: ['milk', 'eggs'] }));
check('parseIdentify still returns list lines with no label', Array.isArray(pi.list_lines) && pi.list_lines.length === 2 && pi.label === null);

// ---- 12. EXCLUDED: "talk to a real person" is not built ----
resetAll();
check('"talk to a real person" falls through, not built', BW.handleText('talk to a real person') === false);
check('"connect me to a sighted helper" falls through, not built', BW.handleText('connect me to a sighted helper') === false);
check('"call a volunteer" falls through, not built', BW.handleText('call a volunteer to help me shop') === false);

console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
