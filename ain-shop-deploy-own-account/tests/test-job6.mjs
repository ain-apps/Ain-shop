// AIN Shop — Job 6 (Dec 8): "find me a cheaper one", real-review
// summaries, "where is my order?", "read my paper list", in-store aisle
// mode, "follow this brand", "how much did I spend this month?", and the
// family shared list (client module + worker /api/share/* with a fake D1).
// Tests the real ain-shop-shared/web/buywalk.js, sharelist.js,
// reviews.js and memory.js with stubs, plus the real parseIdentify and
// shareApi from _worker.js. NO live searches, NO network, NO Cloudflare.
// Run: node tests/test-job6.mjs
import fs from 'fs';
import { fileURLToPath } from 'url';
import path from 'path';
import { parseIdentify, shareApi, shareCode } from '/home/hatch/workspace/goals/ain-shop-voice-only-shopping-app/files/ain-shop-shared/web/_worker.js';

const dir = path.dirname(fileURLToPath(import.meta.url));
const webDir = path.join(dir, '..', '..', 'ain-shop-shared', 'web');
const buywalkSrc = fs.readFileSync(path.join(webDir, 'buywalk.js'), 'utf8');
const shareSrc = fs.readFileSync(path.join(webDir, 'sharelist.js'), 'utf8');
const reviewsSrc = fs.readFileSync(path.join(webDir, 'reviews.js'), 'utf8');
const memorySrc = fs.readFileSync(path.join(webDir, 'memory.js'), 'utf8');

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
globalThis.location = { origin: 'https://ain-shop.natimedwed.workers.dev', search: '' };
let spoken = [];
globalThis.BAIN_CONVO = { speak: (t) => { spoken.push(t); } };
const S = { lang: 'en', results: [], shown: 0, query: null };
let detailsStub = null;
globalThis.BAIN_APP = {
  S, status: () => {}, announce: () => {}, render: () => {}, sayNative: (t) => { spoken.push(t); },
  details: (i) => Promise.resolve(detailsStub),
};
globalThis.AIN_TEXT = { shortName: (p) => String(p.title || p.name || '').replace(/\s+/g, ' ').trim() };
let opened = [];
let lastCoVal = null;
let paperCb = null;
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
  camOpen: (cb) => { paperCb = cb; return Promise.resolve({ ok: true }); },
};
globalThis.BAIN_RETURN = { LEFT_KEY: 'bain:leftForCheckout', ASKED_KEY: 'bain:continueAskedAt' };
let histEntries = [];
globalThis.BAIN_HIST = { all: () => histEntries };
globalThis.BAIN_DEALS = { command: () => null };
globalThis.BAIN_WATCH = { watchStock: () => null, checkAll: () => Promise.resolve({ results: [] }), checkSentence: () => '', all: () => [] };
globalThis.BAIN_PRICEHIST = null;
globalThis.BAIN_ORDERS = {
  resolve: (kind, storeName) => ({ kind, store: storeName, url: 'https://www.walmart.com/orders', known: true, account: true }),
  sentence: (p) => 'Opening ' + p.store + ' orders.',
  open: (p) => { opened.push(p.url); return true; },
};

// ---- fake search / details / memory / share server behind globalThis.fetch ----
const searchStub = {};
// the fake share server (mirrors the worker's /api/share/* semantics)
const srv = { lists: new Map(), members: new Map(), items: new Map(), seq: 0 };
function srvShare(pathname, b) {
  if (pathname === '/api/share/create') {
    const code = 'CODE' + String(++srv.seq).padStart(6, '0');
    srv.lists.set(code, { code, owner: b.owner, created_at: Date.now() });
    return { ok: true, code, link: 'https://ain-shop.natimedwed.workers.dev/share?code=' + code };
  }
  const code = String(b.code || '').trim().toUpperCase();
  const list = srv.lists.get(code);
  if (!list) return { error: 'not_found' };
  if (pathname === '/api/share/join') {
    if (!b.name) return { error: 'bad_request' };
    srv.members.set(code + '|' + b.name, { code, name: b.name, status: 'joined', joined_at: Date.now() });
    return { ok: true };
  }
  let role = null;
  if (b.owner && list.owner === b.owner) role = 'owner';
  else if (b.name) { const m = srv.members.get(code + '|' + b.name); if (m && m.status === 'joined') role = 'member'; }
  if (!role) return { error: 'forbidden' };
  if (pathname === '/api/share/list') {
    return { ok: true, role, members: [...srv.members.values()].filter((m) => m.code === code), items: [...srv.items.values()].filter((i) => i.code === code) };
  }
  if (pathname === '/api/share/add') {
    if (!b.item || !b.item.url || !b.item.title) return { error: 'bad_request' };
    srv.items.set(code + '|' + b.item.url, { code, url: b.item.url, title: b.item.title, price: b.item.price != null ? b.item.price : null, store: b.item.store || '', added_by: b.name || 'Nati', added_at: Date.now() });
    return { ok: true };
  }
  if (pathname === '/api/share/remove') {
    srv.items.delete(code + '|' + b.url);
    return { ok: true };
  }
  if (pathname === '/api/share/revoke') {
    if (role !== 'owner') return { error: 'forbidden' };
    const m = srv.members.get(code + '|' + b.name);
    if (m) m.status = 'revoked';
    return { ok: true };
  }
  return { error: 'not_found' };
}
globalThis.fetch = async (url, opts) => {
  let body = {};
  try { body = JSON.parse((opts && opts.body) || '{}'); } catch (e) {}
  let j = { error: 'not_found' };
  if (url === '/api/shop/search') j = { products: searchStub[body.query] || [], total: (searchStub[body.query] || []).length };
  else if (url === '/api/shop/details') j = detailsStub || { error: 'not_found' };
  else if (url === '/api/shop/memory') j = { facts: null, generic: null };
  else if (String(url).startsWith('/api/share/')) j = srvShare(String(url), body);
  return { json: async () => j };
};

eval(buywalkSrc);
eval(shareSrc);
eval(reviewsSrc);
eval(memorySrc);
const BW = globalThis.BAIN_BUYWALK;
const SH = globalThis.BAIN_SHARE;
const MEM = globalThis.BAIN_MEMORY;

const SCISSORS = { title: 'HENCKELS 3-Piece Scissors Set', price: 34.99, price_text: '$34.99', store: 'Wayfair', url: 'https://www.wayfair.com/scissors', brand: 'Henckels' };
const PEELER = { title: 'OXO Good Grips Potato Peeler', price: 9.99, price_text: '$9.99', store: 'Walmart', url: 'https://www.walmart.com/peeler', brand: 'OXO' };
const BELT = { title: "Levi's Boys Belt", price: 12.99, price_text: '$12.99', store: 'Target', url: 'https://www.target.com/belt', brand: "Levi's" };
function resetAll() {
  for (const k of Object.keys(store)) delete store[k];
  for (const k of Object.keys(searchStub)) delete searchStub[k];
  spoken = []; opened = []; lastCoVal = null; paperCb = null; histEntries = []; detailsStub = null;
  srv.lists.clear(); srv.members.clear(); srv.items.clear(); srv.seq = 0;
  SH._clear();
  S.results = [SCISSORS, PEELER, BELT]; S.shown = 3; S.query = null;
}
function lastSpoken() { return spoken[spoken.length - 1] || ''; }

// ---- 1. "find me a cheaper one" ----
resetAll();
S.query = 'scissors';
searchStub.scissors = [
  { title: 'Budget Scissors', price: 19.99, store: 'Target', url: 'https://www.target.com/budget-scissors' },
  { title: 'Cheap Scissors', price: 24.99, store: 'Walmart', url: 'https://www.walmart.com/cheap-scissors' },
  { title: 'Expensive Scissors', price: 39.99, store: 'Amazon', url: 'https://www.amazon.com/expensive-scissors' },
];
check('cheaper one is handled', BW.handleText('find me a cheaper one') === true);
await flush();
check('cheaper one speaks the cheaper price first', /Cheaper than \$34.99/.test(lastSpoken()) && /Budget Scissors/.test(lastSpoken()) && /\$19.99/.test(lastSpoken()));
check('cheaper one lists cheapest first', lastSpoken().indexOf('Budget Scissors') < lastSpoken().indexOf('Cheap Scissors'));
check('cheaper one never lists the dearer one', !/Expensive Scissors/.test(lastSpoken()));
searchStub.scissors = [{ title: 'Expensive Scissors', price: 39.99, store: 'Amazon', url: 'https://www.amazon.com/expensive-scissors' }];
BW.handleText('find me a cheaper one');
await flush();
check('no cheaper one says so plainly', /couldn't find a cheaper one/.test(lastSpoken()) && /\$34.99 is the lowest/.test(lastSpoken()));
S.results = [];
BW.handleText('find me a cheaper one');
check('cheaper one with nothing searched says so', /Search for something first/.test(lastSpoken()));
S.results = [{ title: 'Mystery Item', store: 'Walmart', url: 'https://www.walmart.com/mystery' }];
BW.handleText('find me a cheaper one');
check('cheaper one with no price says so', /no price listed/.test(lastSpoken()));

// ---- 2. "what do people say about this?" ----
resetAll();
detailsStub = { rating: 4.7, reviews: 62, reviews_text: [{ text: 'Cuts beautifully, very sharp.', rating: 5 }, { text: 'Handle broke after a month.', rating: 2 }] };
BW.handleText('what do people say about this?');
await flush();
check('reviews speak the real rating and count', /4.7 out of 5/.test(lastSpoken()) && /62 reviews/.test(lastSpoken()));
check('reviews speak the good and the bad, verbatim', /The good: Cuts beautifully/.test(lastSpoken()) && /The bad: Handle broke/.test(lastSpoken()));
detailsStub = { rating: 4.2, reviews: 18, reviews_text: [] };
BW.handleText('what do people say about this?');
await flush();
check('rating with no readable reviews says so, invents none', /4.2 out of 5/.test(lastSpoken()) && /could not read the written reviews/.test(lastSpoken()));
detailsStub = { rating: null, reviews: null, reviews_text: [] };
BW.handleText('what do people say about this?');
await flush();
check('no reviews at all says so', /could not find any reviews/.test(lastSpoken()));
S.results = [];
BW.handleText('what do people say about this?');
check('reviews with nothing searched says so', /Search for something first/.test(lastSpoken()));

// ---- 3. "where is my order?" ----
resetAll();
const nowMs = Date.now();
histEntries = [
  { title: "Levi's Boys Belt", store: 'Target', url: BELT.url, count: 1, first: nowMs - 86400000, last: nowMs - 86400000 },
  { title: 'HENCKELS 3-Piece Scissors Set', store: 'Wayfair', url: SCISSORS.url, count: 1, first: nowMs - 3 * 86400000, last: nowMs - 3 * 86400000 },
  { title: 'OXO Good Grips Potato Peeler', store: 'Walmart', url: PEELER.url, count: 1, first: nowMs - 10 * 86400000, last: nowMs - 10 * 86400000 },
];
BW.handleText('where is my order?');
check('orders list newest first', lastSpoken().indexOf('Belt') < lastSpoken().indexOf('HENCKELS') && lastSpoken().indexOf('HENCKELS') < lastSpoken().indexOf('OXO'));
check('orders list names every store', /Target/.test(lastSpoken()) && /Wayfair/.test(lastSpoken()) && /Walmart/.test(lastSpoken()));
check('orders are honest about not seeing delivery status', /can't see the store's delivery status/.test(lastSpoken()));
BW.handleText('where is my order at walmart?');
check('order at a named store opens its order page', opened.includes('https://www.walmart.com/orders'));
histEntries = [];
BW.handleText('where is my order?');
check('no orders yet says so', /haven't picked anything to buy yet/.test(lastSpoken()));

// ---- 4. "read my paper list" + parseIdentify list_lines ----
resetAll();
searchStub.milk = [{ title: 'Whole Milk 1 Gallon', price: 3.49, store: 'Walmart', url: 'https://www.walmart.com/milk' }];
searchStub.eggs = [{ title: 'Large Eggs 12 Count', price: 2.99, store: 'Walmart', url: 'https://www.walmart.com/eggs' }];
searchStub.bread = [{ title: 'Whole Wheat Bread', price: 2.49, store: 'Target', url: 'https://www.target.com/bread' }];
check('read my paper list is handled', BW.handleText('read my paper list') === true);
check('camera opened for the paper list', paperCb != null);
paperCb({ list_lines: ['milk', 'eggs', 'bread'] });
await flush();
check('paper list reads the lines back', /I see: milk, eggs, bread/.test(spoken.join(' ')));
check('paper list asks before adding', /Add them all to your list\?/.test(lastSpoken()));
check('paper list waits for yes', BW._pending().paper === true && basket().length === 0);
BW.handleText('yes');
check('yes adds all three paper items', basket().length === 3);
check('paper add confirms short', /Added 3 things from your paper list/.test(lastSpoken()));
resetAll();
BW.handleText('read my paper list');
paperCb({ list_lines: [] });
await flush();
check('a photo with no list says so', /couldn't read a list in that photo/.test(lastSpoken()));
check('paper list no-lines adds nothing', basket().length === 0);
// parseIdentify (real worker function)
let pi = parseIdentify(JSON.stringify({ identified: true, description: 'a handwritten list', search_query: 'milk', confidence: 'high', list_lines: ['milk', ' eggs ', '', 'bread'] }));
check('parseIdentify returns the list lines trimmed', Array.isArray(pi.list_lines) && pi.list_lines.length === 3 && pi.list_lines[0] === 'milk' && pi.list_lines[1] === 'eggs');
pi = parseIdentify(JSON.stringify({ identified: true, description: 'x', search_query: 'milk', confidence: 'high', list_lines: ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h', 'i', 'j', 'k', 'l', 'm', 'n'] }));
check('parseIdentify caps list lines at 12', pi.list_lines.length === 12);
pi = parseIdentify(JSON.stringify({ identified: true, description: 'x', search_query: 'milk', confidence: 'high' }));
check('parseIdentify without list_lines gives an empty list', Array.isArray(pi.list_lines) && pi.list_lines.length === 0);

// ---- 5. in-store mode + aisles ----
resetAll();
MEM.teachAisle('scissors', 'Wayfair', '7', '2');
MEM.teachAisle('belt', 'Target', '12', null);
BW.handleText('where are the scissors?');
await flush();
check('aisle answer speaks aisle and shelf', /aisle 7/.test(lastSpoken()) && /shelf 2/.test(lastSpoken()));
BW.handleText('where is the toothpaste?');
await flush();
check('unknown aisle is said plainly, never guessed', /Nobody has taught me/.test(lastSpoken()));
BW.handleText('add the scissors'); BW.handleText('yes');
BW.handleText('add the peeler from Walmart'); BW.handleText('yes');
BW.handleText('add the belt'); BW.handleText('yes');
check('in-store mode on is handled', BW.handleText("i'm in the store") === true && BW._inStore() === true);
BW.handleText('show my list');
check('in-store list reads by aisle, known first', lastSpoken().indexOf('HENCKELS') < lastSpoken().indexOf('Belt') && lastSpoken().indexOf('Belt') < lastSpoken().indexOf('OXO'));
check('in-store list speaks the aisles', /aisle 7/.test(lastSpoken()) && /aisle 12/.test(lastSpoken()));
check('in-store mode off is handled', BW.handleText('in-store mode off') === true && BW._inStore() === false);
BW.handleText('show my list');
check('list back in built order when in-store is off', lastSpoken().indexOf('HENCKELS') < lastSpoken().indexOf('OXO') && lastSpoken().indexOf('OXO') < lastSpoken().indexOf('Belt'));

// ---- 6. "follow this brand" ----
resetAll();
check('follow a brand is handled', BW.handleText('follow nike') === true);
check('following a brand confirms it', /I'll watch nike/.test(lastSpoken()));
check('following the same brand twice says so', BW.handleText('follow nike') === true && /already watching/.test(lastSpoken()));
searchStub['nike sale'] = [{ title: 'Nike Air Max Shoes', price: 59.99, store: 'Nike', url: 'https://www.nike.com/air-max' }];
searchStub['adidas sale'] = [];
BW.handleText('follow adidas');
BW.handleText('check my brand watches');
await flush();
check('brand check speaks the sale with a fresh price', /nike: Nike Air Max Shoes, \$59.99/.test(lastSpoken()));
check('brand check says plainly when there is no sale', /adidas: no sale found right now/.test(lastSpoken()));
resetAll();
BW.handleText('check my brand watches');
check('no brands followed says so', /not following any brand yet/.test(lastSpoken()));

// ---- 7. "how much did I spend this month?" ----
resetAll();
const dNow = new Date();
const thisMonth = new Date(dNow.getFullYear(), dNow.getMonth(), 5).getTime();
const lastMonth = new Date(dNow.getFullYear(), dNow.getMonth() - 1, 5).getTime();
histEntries = [
  { title: 'Milk', store: 'Walmart', url: 'https://www.walmart.com/milk', count: 2, first: thisMonth, last: thisMonth, price: 10 },
  { title: 'Bread', store: 'Target', url: 'https://www.target.com/bread', count: 1, first: thisMonth, last: thisMonth, price: 20 },
  { title: 'Eggs', store: 'Walmart', url: 'https://www.walmart.com/eggs', count: 1, first: lastMonth, last: lastMonth, price: 5 },
];
BW.handleText('how much did i spend this month?');
check('spending totals this month only', /\$30.00/.test(lastSpoken()) && !/\$5.00/.test(lastSpoken()));
check('spending breaks down by store', /\$10.00 at Walmart/.test(lastSpoken()) && /\$20.00 at Target/.test(lastSpoken()));
check('spending is honest about picks vs receipts', /can't see the store's receipts/.test(lastSpoken()));
BW.handleText('how much did i spend last month?');
check('spending last month reads the older pick', /\$5.00/.test(lastSpoken()));
histEntries = [];
BW.handleText('how much did i spend this month?');
check('no spending yet says so', /haven't picked anything to buy yet/.test(lastSpoken()));
// the pure helper, directly
const tot = BW._spendingTotals(histEntries, 0, Date.now());
check('spending helper totals zero on empty history', tot.total === 0);

// ---- 8. family shared list (client + fake server) ----
resetAll();
let inv = await SH.invite('Sara');
check('invite makes a share and a link', inv && inv.ok && /\/share\?code=CODE000001$/.test(inv.link));
check('invite records the invited name', SH.state().invited.includes('Sara') && SH.state().role === 'owner');
// the owner adds one pick WITHOUT naming a list: the app must ask
// which list, and nothing may reach the server until he chooses
BW.handleText('add the scissors'); BW.handleText('yes');
check('an unnamed add asks which list', /Your list or the family list\?/.test(lastSpoken()) && BW._pending().listChoice === true);
check('nothing is added while the choice waits', basket().length === 0 && BW._familyList().length === 0 && ![...srv.items.values()].some((i) => i.url === SCISSORS.url));
BW.handleText('the family list');
await flush();
check('owner add reaches the shared list when he picks it', [...srv.items.values()].some((i) => i.url === SCISSORS.url));
check('a family add does not land on his own list', !basket().some((x) => x.url === SCISSORS.url) && BW._familyList().some((x) => x.url === SCISSORS.url));
// naming the list in the command skips the question
BW.handleText('add the belt to my list'); BW.handleText('yes');
check('add it to my list skips the question', !/Your list or the family list/.test(lastSpoken()) && basket().some((x) => x.url === BELT.url));
check('an own-list add never reaches the server', ![...srv.items.values()].some((i) => i.url === BELT.url));
BW.handleText('add the peeler from Walmart to the family list'); BW.handleText('yes');
await flush();
check('add it to the family list skips the question', !/Your list or the family list/.test(lastSpoken()) && [...srv.items.values()].some((i) => i.url === PEELER.url));
check('a named family add skips his own list', !basket().some((x) => x.url === PEELER.url));
// "never mind" at the choice cancels the add entirely
BW.handleText('add the scissors'); BW.handleText('yes');
BW.handleText('never mind');
check('never mind at the choice adds nothing', /Okay, not added/.test(lastSpoken()) && basket().filter((x) => x.url === SCISSORS.url).length === 0 && BW._familyList().filter((x) => x.url === SCISSORS.url).length === 1);
// Sara's phone: joins from the link (her phone starts with an empty
// basket and an empty family mirror — the owner's phone keeps its own)
const ownerState = JSON.parse(JSON.stringify(SH.state()));
const ownerBasket = JSON.parse(JSON.stringify(basket()));
const ownerMirror = JSON.parse(JSON.stringify(BW._familyList()));
SH._clear();
for (const k of Object.keys(store)) if (k === 'bain:basket' || k === 'bain:familylist') delete store[k];
let joined = await SH.joinFromUrl('?share=CODE000001&name=Sara');
check('invite link joins the list', joined.joined === true && SH.state().role === 'member');
check('join speaks once at mic-live', SH.takeJoinNotice() === 'You joined the shared shopping list.' && SH.takeJoinNotice() === null);
// Sara syncs: the owner's picks land on her FAMILY list, never her own
BW.handleText('sync my list');
await flush();
check('sync pulls the shared picks onto the family list', BW._familyList().some((x) => x.url === SCISSORS.url) && BW._familyList().some((x) => x.url === PEELER.url));
check('sync never puts shared picks on her own list', basket().length === 0);
check('sync speaks the family count', /2 things on the family list/.test(lastSpoken()));
check('sync announces who added what', /added by Nati/.test(lastSpoken()));
// "show the family list" reads the mirror with who added each thing
BW.handleText('show the family list');
await flush();
check('show the family list reads it back', /Family list:/.test(lastSpoken()) && /added by Nati/.test(lastSpoken()));
// Sara adds the belt to the family list; it must reach the server
BW.handleText('add the belt'); BW.handleText('yes');
BW.handleText('the family list');
await flush();
check('member add pushes to the shared list', [...srv.items.values()].some((i) => i.url === BELT.url));
check("who's on the list names the member", (await (async () => { BW.handleText("who's on my shared list"); await flush(); return lastSpoken(); })()).includes('Sara'));
// back on the owner's phone: his own basket and family mirror are
// restored, then sync pulls Sara's belt into the family list
SH._clear();
store['bain:share'] = JSON.stringify(ownerState);
store['bain:basket'] = JSON.stringify(ownerBasket);
store['bain:familylist'] = JSON.stringify(ownerMirror);
BW.handleText('sync my list');
await flush();
check('owner sync pulls the member pick into the family list', BW._familyList().some((x) => x.url === BELT.url));
check('sync never duplicates', BW._familyList().filter((x) => x.url === SCISSORS.url).length === 1);
check('owner sync announces the member pick by name', /added by Sara/.test(lastSpoken()));
check('the two lists stay separate for the same item', basket().filter((x) => x.url === BELT.url).length === 1 && BW._familyList().filter((x) => x.url === BELT.url).length === 1);
// the owner removes Sara
BW.handleText('remove sara from the list');
await flush();
check('owner removes a member by voice', [...srv.members.values()].find((m) => m.name === 'Sara').status === 'revoked');
check('removal is spoken', /Removed Sara from your shared list/.test(lastSpoken()));
// a revoked member can no longer read the list
for (const k of Object.keys(store)) delete store[k];
await SH.joinShare('CODE000001', 'Sara');
srv.members.set('CODE000001|Sara', { code: 'CODE000001', name: 'Sara', status: 'revoked', joined_at: Date.now() });
BW.handleText('sync my list');
await flush();
check('a revoked member cannot sync', /couldn't sync the shared list/.test(lastSpoken()));
// a member cannot invite or remove
check('a member cannot invite', (await (async () => { BW.handleText('share my list with Bob'); await flush(); return lastSpoken(); })()).includes('Only Nati can invite'));
// an unknown code joins nothing
let bad = await SH.joinShare('NOPE123456', 'Bob');
check('an unknown invite code fails', bad && bad.error === 'not_found');
// fall-throughs still fall through
resetAll();
check('a plain search still falls through', BW.handleText('find me red shoes') === false);
check('an unknown list removal falls through to a plain answer', BW.handleText('remove the purple elephant from the list') === true && /couldn't find/.test(lastSpoken()));

// ---- 9. worker /api/share/* with a fake D1 ----
function fakeD1() {
  const lists = new Map(), members = new Map(), items = new Map();
  return {
    _lists: lists, _members: members, _items: items,
    prepare(sql) {
      const bind = (...args) => ({
        run: async () => {
          if (sql.includes('INSERT INTO shared_lists')) { lists.set(args[0], { code: args[0], owner: args[1], created_at: args[2] }); return {}; }
          if (sql.includes('INSERT INTO shared_members')) { members.set(args[0] + '|' + args[1], { code: args[0], name: args[1], status: args[2], joined_at: args[3] }); return {}; }
          if (sql.includes('INSERT INTO shared_items')) { items.set(args[0] + '|' + args[1], { code: args[0], url: args[1], title: args[2], price: args[3], store: args[4], added_by: args[5], added_at: args[6] }); return {}; }
          if (sql.includes('DELETE FROM shared_items')) { items.delete(args[0] + '|' + args[1]); return {}; }
          if (sql.includes('UPDATE shared_members SET status')) { const m = members.get(args[1] + '|' + args[2]); if (m) m.status = args[0]; return {}; }
          return {};
        },
        first: async () => {
          if (sql.includes('FROM shared_lists')) return lists.get(args[0]) || null;
          if (sql.includes('SELECT status FROM shared_members')) { const m = members.get(args[0] + '|' + args[1]); return m ? { status: m.status } : null; }
          return null;
        },
        all: async () => {
          if (sql.includes('SELECT name, status FROM shared_members')) return { results: [...members.values()].filter((m) => m.code === args[0]).map((m) => ({ name: m.name, status: m.status })) };
          if (sql.includes('SELECT url, title, price, store, added_by, added_at FROM shared_items')) return { results: [...items.values()].filter((i) => i.code === args[0]) };
          return { results: [] };
        },
      });
      return { bind, run: async () => ({}), first: async () => null, all: async () => ({ results: [] }) };
    },
  };
}
async function callShare(db, pathname, body) {
  const req = { json: async () => body };
  const url = new URL('https://ain-shop.natimedwed.workers.dev' + pathname);
  const res = await shareApi(req, { BAIN_DB: db }, url);
  return { status: res.status, body: await res.json() };
}
const db = fakeD1();
let r = await callShare(db, '/api/share/create', { owner: 'owner-token-1' });
check('worker create returns a code and link', r.status === 200 && r.body.ok && /^[A-Z0-9]{10}$/.test(r.body.code) && r.body.link.includes('/share?code=' + r.body.code));
const wCode = r.body.code;
r = await callShare(db, '/api/share/join', { code: wCode, name: 'Sara' });
check('worker join accepts an invited name', r.status === 200 && r.body.ok === true);
r = await callShare(db, '/api/share/add', { code: wCode, name: 'Sara', item: { url: SCISSORS.url, title: SCISSORS.title, price: 34.99, store: 'Wayfair' } });
check('worker add stores a member pick', r.status === 200 && r.body.ok === true);
r = await callShare(db, '/api/share/list', { code: wCode, name: 'Sara' });
check('worker list returns the member and the item', r.status === 200 && r.body.members.some((m) => m.name === 'Sara') && r.body.items.some((i) => i.url === SCISSORS.url));
r = await callShare(db, '/api/share/list', { code: wCode, name: 'Mallory' });
check('worker list refuses a stranger without the invite', r.status === 403 && r.body.error === 'forbidden');
r = await callShare(db, '/api/share/add', { code: wCode, name: 'Mallory', item: { url: PEELER.url, title: PEELER.title, price: 9.99, store: 'Walmart' } });
check('worker add refuses a stranger', r.status === 403);
r = await callShare(db, '/api/share/remove', { code: wCode, name: 'Sara', url: SCISSORS.url });
check('worker remove drops the item', r.status === 200 && r.body.ok === true);
r = await callShare(db, '/api/share/list', { code: wCode, owner: 'owner-token-1' });
check('worker list after remove is empty', r.status === 200 && r.body.items.length === 0);
r = await callShare(db, '/api/share/revoke', { code: wCode, owner: 'owner-token-1', name: 'Sara' });
check('worker revoke is owner-only and works', r.status === 200 && r.body.ok === true);
r = await callShare(db, '/api/share/list', { code: wCode, name: 'Sara' });
check('worker list refuses a revoked member', r.status === 403);
r = await callShare(db, '/api/share/revoke', { code: wCode, name: 'Sara', owner: 'wrong-token' });
check('worker revoke refuses a wrong owner token', r.status === 403);
r = await callShare(db, '/api/share/list', { code: 'NOPE123456', name: 'Sara' });
check('worker list on an unknown code is 404', r.status === 404);
check('shareCode makes 10 unambiguous characters', /^[A-HJ-NP-Z2-9]{10}$/.test(shareCode()) && shareCode().length === 10);

console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
