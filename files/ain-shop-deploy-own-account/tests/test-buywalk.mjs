// AIN Shop — one list, buy one by one (Dec 8, Job 4). Tests the real
// ain-shop-shared/web/buywalk.js with a faithful stub of the one list
// (checkout.js semantics: bain:basket in localStorage, dedupe by URL,
// groups by store in first-added order, go() opens a store page and
// marks the return), a stubbed voice, and a fake clock for the walk's
// speak-then-open delay. NO live searches, NO network, NO Cloudflare.
// Covers: (1) summary-before-add — the app reads name/price/store and
// adds NOTHING until yes; (2) picks from two different stores land in
// ONE list and the first pick is never dropped by the second; (3) "show
// my list" reads the whole list; (4) no means not added; (5) undo takes
// the last add back off; (6) the buy walk goes store by store in order,
// speaks each step, opens each store's page, and coming back marks
// that one done and moves to the next; (7) "skip this one" speaks the
// skip, names the next step, and the skipped pick STAYS on the list;
// (8) "remove it" takes the current pick off the list and moves on;
// (9) the last cart is saved and read back; (10) unknown words fall
// through to the server turn instead of being swallowed.
// Run: node tests/test-buywalk.mjs
import fs from 'fs';
import { fileURLToPath } from 'url';
import path from 'path';

const dir = path.dirname(fileURLToPath(import.meta.url));
const webDir = path.join(dir, '..', '..', 'ain-shop-shared', 'web');
const src = fs.readFileSync(path.join(webDir, 'buywalk.js'), 'utf8');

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
  go: (info, fromVoice) => {
    if (!info || !info.checkout_url) return false;
    const at = Date.now();
    store['bain:leftForCheckout'] = String(at);
    lastCoVal = { store: info.store, title: info.title, at };
    opened.push(info.checkout_url);
    return true;
  },
  lastCo: () => lastCoVal,
  render: () => {},
};
globalThis.BAIN_RETURN = { LEFT_KEY: 'bain:leftForCheckout', ASKED_KEY: 'bain:continueAskedAt' };
globalThis.BAIN_HIST = { all: () => [] };
globalThis.BAIN_DEALS = { command: () => null };
globalThis.BAIN_WATCH = { watchStock: () => null, checkAll: () => Promise.resolve({ results: [] }), checkSentence: () => '', all: () => [] };
globalThis.BAIN_PRICEHIST = null;

eval(src);
const BW = globalThis.BAIN_BUYWALK;

const SCISSORS = { title: 'HENCKELS 3-Piece Scissors Set', price: 34.99, price_text: '$34.99', store: 'Wayfair', url: 'https://www.wayfair.com/scissors' };
const PEELER = { title: 'OXO Good Grips Potato Peeler', price: 9.99, price_text: '$9.99', store: 'Walmart', url: 'https://www.walmart.com/peeler' };
const BELT = { title: "Levi's Boys Belt", price: 12.99, price_text: '$12.99', store: 'Target', url: 'https://www.target.com/belt' };
function resetAll() {
  for (const k of Object.keys(store)) delete store[k];
  spoken = []; opened = []; lastCoVal = null; now = 0; timerSeq = 0; timers.clear();
  S.results = [SCISSORS, PEELER, BELT]; S.shown = 3;
}
function lastSpoken() { return spoken[spoken.length - 1] || ''; }

// ---- 1. summary before add: reads it, adds nothing until yes ----
resetAll();
check('add the scissors is handled on the phone', BW.handleText('add the scissors') === true);
check('summary reads name, price and store', /HENCKELS/.test(lastSpoken()) && /\$34.99/.test(lastSpoken()) && /Wayfair/.test(lastSpoken()));
check('summary asks before adding', /Add it\?/.test(lastSpoken()));
check('nothing is added before yes', BW.handleText('add the scissors') === true && globalThis.BAIN_CO.list().length === 0);
check('yes adds it', BW.handleText('yes') === true && globalThis.BAIN_CO.list().length === 1);
check('add confirms short', /added/.test(lastSpoken()) && /1 thing/.test(lastSpoken()));

// ---- 2. a second store never drops the first ----
check('add the peeler from Walmart is handled', BW.handleText('add the peeler from Walmart') === true);
check('peeler summary names Walmart', /Walmart/.test(lastSpoken()) && /\$9.99/.test(lastSpoken()));
BW.handleText('yes');
check('list holds both stores', globalThis.BAIN_CO.list().length === 2);
check('first pick still there after the second', globalThis.BAIN_CO.list().some((x) => x.store === 'Wayfair') && globalThis.BAIN_CO.list().some((x) => x.store === 'Walmart'));
BW.handleText('add the belt');
BW.handleText('yes');
check('list holds all three stores', globalThis.BAIN_CO.list().length === 3);

// ---- 3. show my list reads the whole list ----
BW.handleText('show my list');
check('list read names every pick', /HENCKELS/.test(lastSpoken()) && /OXO/.test(lastSpoken()) && /Belt/.test(lastSpoken()));
check('list read names every store', /Wayfair/.test(lastSpoken()) && /Walmart/.test(lastSpoken()) && /Target/.test(lastSpoken()));

// ---- 4. no means not added ----
BW.handleText('add the scissors');
check('re-add warns it is already on the list', /already have this on your list/.test(lastSpoken()));
BW.handleText('no');
check('no leaves the list unchanged', globalThis.BAIN_CO.list().length === 3 && globalThis.BAIN_CO.list().find((x) => x.url === SCISSORS.url).qty === 1);

// ---- 5. undo takes the last add back off ----
BW.handleText('undo that');
check('undo removes the last thing added', globalThis.BAIN_CO.list().length === 2 && !globalThis.BAIN_CO.list().some((x) => x.url === BELT.url));
check('undo says what it took off', /Took .*Belt off your list/.test(lastSpoken()));
check('undo twice says nothing to undo', BW.handleText('undo that') === true && /Nothing to undo/.test(lastSpoken()));

// ---- 6. the buy walk: store by store, spoken, one page at a time ----
resetAll();
BW.handleText('add the scissors'); BW.handleText('yes');
BW.handleText('add the peeler from Walmart'); BW.handleText('yes');
check('walk starts with two picks', globalThis.BAIN_CO.list().length === 2);
check('buy them one by one is handled', BW.handleText('buy them one by one') === true);
check('walk speaks the first store and item', /First, Wayfair/.test(lastSpoken()) && /HENCKELS/.test(lastSpoken()));
check('walk opens nothing before the line is spoken', opened.length === 0);
await advance(6000);
check('walk opens the first store page', opened.length === 1 && opened[0] === SCISSORS.url);
// come back from Wayfair: the walk owns the return
let r = BW.walkReturn();
check('return from the first store is handled by the walk', r.handled === true);
check('return speaks that store done', /Wayfair done/.test(spoken[spoken.length - 2] || '') || /Wayfair done/.test(lastSpoken()));
check('return speaks the next store and item', /Now Walmart/.test(lastSpoken()) && /OXO/.test(lastSpoken()));
check('the done pick leaves the list', globalThis.BAIN_CO.list().length === 1 && globalThis.BAIN_CO.list()[0].store === 'Walmart');
await advance(6000);
check('walk opens the second store page', opened.length === 2 && opened[1] === PEELER.url);
r = BW.walkReturn();
check('return from the last store finishes the walk', r.handled === true);
check('finish speaks that everything is done', /That's everything — all 2 done/.test(lastSpoken()));
check('list is empty when the walk is done', globalThis.BAIN_CO.list().length === 0);
check('walk state is cleared', BW._loadWalk() == null);

// ---- 7. skip: speaks the skip, names the next step, pick stays ----
resetAll();
BW.handleText('add the scissors'); BW.handleText('yes');
BW.handleText('add the peeler from Walmart'); BW.handleText('yes');
BW.handleText('buy them one by one');
check('skip this one is handled during the walk', BW.handleText('skip this one') === true);
check('skip speaks the skip and the next step', /Skipped the/.test(lastSpoken()) && /Now Walmart/.test(lastSpoken()));
check('the skipped pick stays on the list', globalThis.BAIN_CO.list().length === 2);
await advance(6000);
check('skip moves to the next store page', opened.length === 1 && opened[0] === PEELER.url);
r = BW.walkReturn();
check('finish after a skip names what is still on the list', /Still on your list/.test(lastSpoken()) && /HENCKELS/.test(lastSpoken()));

// ---- 8. remove it: takes the current pick off and moves on ----
resetAll();
BW.handleText('add the scissors'); BW.handleText('yes');
BW.handleText('add the peeler from Walmart'); BW.handleText('yes');
BW.handleText('buy them one by one');
check('remove it is handled during the walk', BW.handleText('remove it') === true);
check('remove speaks the removal and the next step', /Removed the/.test(lastSpoken()) && /Now Walmart/.test(lastSpoken()));
check('the removed pick is off the list', globalThis.BAIN_CO.list().length === 1 && globalThis.BAIN_CO.list()[0].store === 'Walmart');

// ---- 9. the last cart is saved and read back ----
BW.handleText('read my last cart');
check('last cart reads back the list as it was', /Your last cart/.test(lastSpoken()) && /HENCKELS/.test(lastSpoken()));

// ---- 10. welcome back reads the count once ----
resetAll();
BW.handleText('add the scissors'); BW.handleText('yes');
check('welcome back reads the list count', BW.maybeWelcomeBack() === true && /Welcome back. 1 thing on your list/.test(lastSpoken()));
check('welcome back speaks only once per page load', BW.maybeWelcomeBack() === false);

// ---- 11. unknown words fall through to the server turn ----
check('a plain search falls through', BW.handleText('find me red shoes') === false);
check('add with no matching result falls through', BW.handleText('add the purple elephant') === false);

console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
