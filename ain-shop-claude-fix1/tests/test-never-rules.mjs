// AIN Shop — Dec 20, 2026: tests for Nati's two "never" rules.
//   1. Never search on her own voice / echo.
//   2. Never open a store until he says buy (one store gate).
// Runs the real app files from this folder in a sandbox (node:vm) with a
// fake clock and fake timers. Reads files only; writes nothing.
// Run:  node tests/test-never-rules.mjs
import fs from 'node:fs';
import vm from 'node:vm';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '..');

let pass = 0, fail = 0;
const failures = [];
function check(name, cond, info) {
  if (cond) { pass++; console.log('  ok   ' + name); }
  else { fail++; failures.push(name); console.log('  FAIL ' + name + (info !== undefined ? '  -> ' + JSON.stringify(info) : '')); }
}

// ---------- sandbox: fake clock, fake timers, localStorage ----------
function makeCtx(extra) {
  const clock = { t: 1_800_000_000_000 };
  const RealDate = Date;
  class FDate extends RealDate {
    constructor(...a) { if (a.length) super(...a); else super(clock.t); }
    static now() { return clock.t; }
  }
  let seq = 0;
  const timers = new Map();
  function setT(fn, ms) { const id = ++seq; timers.set(id, { fn, at: clock.t + (Number(ms) || 0) }); return id; }
  function clearT(id) { timers.delete(id); }
  function advance(ms) {
    const end = clock.t + ms;
    for (;;) {
      let nextId = null, next = null;
      for (const [id, x] of timers) if (x.at <= end && (!next || x.at < next.at)) { next = x; nextId = id; }
      if (!next) break;
      timers.delete(nextId);
      clock.t = Math.max(clock.t, next.at);
      try { next.fn(); } catch (e) { console.log('    (timer threw: ' + e.message + ')'); }
    }
    clock.t = end;
  }
  const store = {};
  const ctx = {
    console, Math, JSON, Promise, URL, Date: FDate,
    setTimeout: setT, clearTimeout: clearT, setInterval: () => 0, clearInterval: () => {},
    localStorage: { getItem: k => (k in store ? store[k] : null), setItem: (k, v) => { store[k] = String(v); }, removeItem: k => { delete store[k]; } },
    ...(extra || {})
  };
  ctx.window = ctx; ctx.globalThis = ctx; ctx.self = ctx;
  vm.createContext(ctx);
  ctx.__clock = clock; ctx.__advance = advance; ctx.__store = store;
  return ctx;
}
function load(ctx, file) { vm.runInContext(fs.readFileSync(path.join(ROOT, file), 'utf8'), ctx, { filename: file }); }

// =====================================================================
// RULE 1 — never search on her own voice (turntalk.js, turn-by-turn)
// =====================================================================
function turnCtx() {
  const fetches = [];
  const ctx = makeCtx({
    fetch: (url, opts) => { fetches.push({ url: String(url), body: opts && opts.body ? JSON.parse(opts.body) : null }); return new Promise(() => {}); },
    AbortController: class { abort() {} constructor() { this.signal = {}; } }
  });
  load(ctx, 'storegate.js');
  load(ctx, 'turntalk.js');
  const TT = ctx.BAIN_TURNTALK;
  TT._specReset();
  TT._setSession({ mode: 'web', idleS: 18, idleDefers: 0, stopping: false });
  TT._clearSpoken();
  const turns = () => fetches.filter(f => f.url.indexOf('/api/ai/turn') >= 0);
  const specSearches = () => fetches.filter(f => f.url.indexOf('/api/shop/search') >= 0);
  return { ctx, TT, fetches, turns, specSearches, adv: ms => ctx.__advance(ms) };
}

console.log('\nRule 1: never search on her own voice');

// 1a. "Still checking" — 2-word piece of her line, heard while she talks
{
  const { TT, turns, adv } = turnCtx();
  const seq0 = TT._turnSeq();
  TT.speak('Still checking more stores.');
  adv(300); TT._specNotePartial('still');
  adv(400); TT._specNotePartial('still checking');
  adv(1500); TT._handleFinal('still checking');
  check('1a "still checking" (her 2-word piece) does not search', turns().length === 0 && TT._turnSeq() === seq0, turns());
  check('1a "still checking" is not even read back as a question', !TT._pendingRepeat());
}
// 1a-2. same 2 words with no partials first (final only), just after her line
{
  const { TT, turns, adv } = turnCtx();
  TT.speak('Almost there — still checking.');
  adv(1800); TT._handleFinal('Still checking');
  check('1a-2 "Still checking" final with no partials, right after her line, does not search', turns().length === 0, turns());
}
// 1b. misheard echo
{
  const { TT, turns, adv } = turnCtx();
  TT.speak('Still checking more stores.');
  adv(300); TT._specNotePartial('still check');
  adv(600); TT._specNotePartial('still checkin more store');
  adv(1500); TT._handleFinal('still checkin more store');
  check('1b misheard "still checkin more store" does not search', turns().length === 0, turns());
}
{
  const { TT, turns, adv } = turnCtx();
  TT.speak('Still checking more stores.');
  adv(300); TT._specNotePartial('chicken');
  adv(600); TT._specNotePartial('chicken more stores');
  adv(1500); TT._handleFinal('chicken more stores');
  check('1b misheard "chicken more stores" does not search', turns().length === 0, turns());
}
// 1c. genuine requests still search
{
  const { TT, turns, adv } = turnCtx();
  TT.speak('Still checking more stores.');
  adv(300); TT._specNotePartial('red running');
  adv(500); TT._specNotePartial('red running shoes please');
  adv(1500); TT._handleFinal('red running shoes please');
  check('1c new request spoken over her line ("red running shoes please") DOES search', turns().length === 1 && /red running shoes/.test(turns()[0].body.text), turns());
}
{
  const { TT, turns, adv } = turnCtx();
  TT.speak('Found red shoes at Walmart for 20 dollars.');
  adv(6000); TT._specNotePartial('red');
  adv(400); TT._specNotePartial('red shoes');
  adv(1500); TT._handleFinal('red shoes');
  check('1c "red shoes" said AFTER she finished (shares her words) DOES search', turns().length === 1, turns());
}
{
  const { TT, turns, adv } = turnCtx();
  TT.speak('Still checking more stores.');
  adv(300); TT._specNotePartial('still checking');
  adv(400); TT._specNotePartial('still checking target shoes');
  adv(1500); TT._handleFinal('still checking target shoes');
  check('1c her words + a genuinely new word ("target shoes") is his — DOES search', turns().length === 1, turns());
}
// 1d. the 12-second cap path: 12 s of her own voice, no sentence end
{
  const { TT, turns, specSearches, adv, ctx } = turnCtx();
  const long = 'Found three red running shoes at Walmart. The best one is Nike Revolution for forty nine dollars, with free shipping and a thirty day return window, and two more at Target and Amazon.';
  TT.speak(long);
  const w = long.split(/\s+/);
  adv(300); TT._specNotePartial(w[0]);   // "Found" — a one-word start, passes on its own and arms the cap
  for (let i = 3; i <= w.length; i += 3) { adv(900); TT._specNotePartial(w.slice(0, i).join(' ')); }
  adv(TT._turnCapMs + 3000);
  const spoke = []; // the cap's "Looking for …" ack would be in the spoken memory
  check('1d 12 s of her own voice: the cap does NOT search', turns().length === 0, turns());
  check('1d 12 s of her own voice: no speculative search either', specSearches().length === 0, specSearches());
  check('1d cap outcome is cap-echo (or never armed)', ['cap-echo', 'none', 'discard'].indexOf(TT._specState().outcome) >= 0 || TT._specState().capUsed === false, TT._specState());
}
{
  // and the cap still works for HIM: 12 s of his own long sentence, no final
  const { TT, turns, adv } = turnCtx();
  const his = 'i need a mens wedding suit size forty four in navy blue for a wedding next month something not too expensive maybe under two hundred dollars';
  const w = his.split(' ');
  adv(10000);   // she has been quiet
  for (let i = 2; i <= w.length; i += 2) { adv(700); TT._specNotePartial(w.slice(0, i).join(' ')); }
  adv(TT._turnCapMs + 3000);
  check('1d the 12 s cap still searches HIS long sentence', turns().length === 1, turns());
}
// 1e. the shared matcher (used by the live call too)
{
  const { TT } = turnCtx();
  const F = TT._isFragmentOf;
  check('1e live: 2-word piece while she talks = echo', F('still checking', 'Still checking more stores.', { onHerVoice: true, tight: true }) === true);
  check('1e live: same 2 words after she stopped = his', F('still checking', 'Still checking more stores.', { onHerVoice: false }) === false);
  check('1e live: quick 2-word reply after she stopped (not tight) = his', F('family list', 'Your list or the family list?', { onHerVoice: true, tight: false }) === false);
  check('1e live: one word ("yes") is always his', F('yes', 'Say yes to open Walmart.', { onHerVoice: true, tight: true }) === false);
  check('1e live: "track my order at Walmart" echo while she talks = echo', F('track my order at walmart', 'Say "track my order at Walmart" and I\'ll offer to open its order page.', { onHerVoice: true, tight: true }) === true);
  check('1e live: "track my order at Target" (new word) = his', F('track my order at target', 'Say "track my order at Walmart" and I\'ll offer to open its order page.', { onHerVoice: true, tight: true }) === false);
}

// =====================================================================
// RULE 2 — never open a store until he says buy
// =====================================================================
console.log('\nRule 2: never open a store until he says buy');

function shopCtx() {
  const ctx = makeCtx();
  const spoken = [], gos = [], opened = [], navs = [];
  ctx.__AIN_TEST_NAV = url => navs.push(url);
  ctx.open = (url) => { opened.push(url); return null; };   // the iPhone blocks pages opened without a tap
  ctx.BAIN_TURNTALK = { speak: t => spoken.push(String(t)) };
  ctx.BAIN_CO = {
    go: (info, fromVoice, how) => {
      const G = ctx.BAIN_STOREGATE;
      if (fromVoice && G && !G.mayOpen(how, info)) return false;   // same gate as checkout.js go
      gos.push({ store: info.store, how, fromVoice }); return true;
    },
    list: () => [], groups: () => [], render: () => {}, lastCo: () => ctx.__lastCo || null
  };
  load(ctx, 'storegate.js');
  load(ctx, 'buywalk.js');
  return { ctx, BW: ctx.BAIN_BUYWALK, G: ctx.BAIN_STOREGATE, spoken, gos, opened, navs, adv: ms => ctx.__advance(ms) };
}
function dueReorder(ctx) {
  ctx.localStorage.setItem('bain:schedules', JSON.stringify([{ id: 's1', title: 'Tide laundry detergent', store: 'Walmart', url: 'https://www.walmart.com/ip/1', checkout_url: 'https://www.walmart.com/ip/1', price: 12, everyDays: 14, nextDue: ctx.__clock.t - 1000, lastOrdered: null }]));
}

// 2a. "Okay, find me shoes" after the reorder question
{
  const { ctx, BW, gos, spoken, adv } = shopCtx();
  dueReorder(ctx);
  BW.maybeWelcomeBack();
  check('2a she asked the reorder question', spoken.some(s => /due to reorder/.test(s)), spoken);
  const r = BW.handleText('Okay, find me shoes');
  adv(10000);
  check('2a "Okay, find me shoes" does NOT open the store', gos.length === 0, gos);
  check('2a "Okay, find me shoes" falls through as a new request', r === false);
  check('2a the reorder question is dropped', BW._pending().rebuy === false);
}
// 2b. clear yes after the reorder question
{
  const { ctx, BW, gos, adv } = shopCtx();
  dueReorder(ctx);
  BW.maybeWelcomeBack();
  const r = BW.handleText('yes');
  adv(1000);
  check('2b clear "yes" after the reorder question opens the store (via the gate, how=yes)', r === true && gos.length === 1 && gos[0].how === 'yes' && gos[0].store === 'Walmart', gos);
}
{
  const { ctx, BW, gos } = shopCtx();
  dueReorder(ctx);
  BW.maybeWelcomeBack();
  BW.handleText('Yes please, order it from Walmart');
  check('2b "Yes please, order it from Walmart" (names the store) opens it', gos.length === 1, gos);
}
{
  const { G } = shopCtx();
  check('2b strictYes: "okay find me shoes" is not a yes', G.strictYes('Okay, find me shoes') === null);
  check('2b strictYes: "sure, show me red shoes" is not a yes', G.strictYes('sure, show me red shoes') === null);
  check('2b strictYes: "yes" / "okay go ahead" / "yeah do it" are yes', G.strictYes('yes') === 'yes' && G.strictYes('okay go ahead') === 'yes' && G.strictYes('yeah do it') === 'yes');
  check('2b strictYes: "no thanks" is no', G.strictYes('no thanks') === 'no');
}
// 2c. buy-at-price hit: same rule (confirmBuyAtPrice)
// (the price-hit question is asked from a watch check; covered by the same yesNo + gate path as 2a/2b)

// 2d. spoken "track my order at Walmart" never opens by itself
function ordersCtx() {
  const ctx = makeCtx();
  const status = [], said = [], opened = [], navs = [];
  const EN = {
    ordCmdTrack: 'track my delivery, track my order, track my package, where is my order, where\'s my order, where is my package, where is my delivery, order status, delivery status, when will my order arrive',
    ordCmdReturn: 'return an item, return my order, return this item, return the item, start a return, i want to return, make a return, send it back, return policy, returns page, refund my order',
    ordOpenTrack: 'Opening the order page of {store}.', ordHowAcct: 'Sign in there and choose your order.', ordHowHelp: 'It explains the steps.', tapToOpen: 'Tap anywhere to open {store}.'
  };
  ctx.BAIN_APP = { t: (k, v) => String(EN[k] || k).replace(/\{(\w+)\}/g, (_, n) => (v && v[n] != null ? v[n] : '')), status: x => status.push(x), announce: x => said.push(x), sayNative: x => said.push(x), S: { lang: 'en' } };
  ctx.BAIN_HIST = { all: () => [], find: () => -1 };
  ctx.open = (url) => { opened.push(url); return null; };   // blocked, as on the iPhone without a tap
  ctx.__AIN_TEST_NAV = url => navs.push(url);
  load(ctx, 'storegate.js');
  load(ctx, 'orders.js');
  load(ctx, 'commands.js');
  return { ctx, O: ctx.BAIN_ORDERS, C: ctx.BAIN_COMMANDS, G: ctx.BAIN_STOREGATE, status, said, opened, navs, adv: ms => ctx.__advance(ms) };
}
{
  const { O, C, G, opened, navs, adv } = ordersCtx();
  const spokenLines = [];
  const id = C.handle('track my order at Walmart', 'turn', t => spokenLines.push(t));
  adv(5000);
  check('2d spoken "track my order at Walmart" is handled by orders', id === 'orders', id);
  check('2d spoken "track my order at Walmart" does NOT open Walmart', opened.length === 0 && navs.length === 0, { opened, navs });
  check('2d she offers instead ("Do you want me to open … now?")', spokenLines.some(s => /Do you want me to open/.test(s)), spokenLines);
  check('2d the offer waits in the one gate', G.pending() === true);
  // her own question heard back ("… say yes …") is dropped upstream by the echo guard (Rule 1);
  // a NEW request drops the offer and opens nothing:
  const r = G.answer('find me red shoes');
  check('2d a new request drops the offer and opens nothing', r === null && !G.pending() && navs.length === 0);
}
{
  const { C, G, navs } = ordersCtx();
  C.handle('track my order at Walmart', 'call', () => {});
  const r = G.answer('yes');
  check('2d after the offer, his clear "yes" opens the Walmart order page', r === 'opened' && navs.length === 1 && /walmart\.com/.test(navs[0]), { r, navs });
}
{
  const { C, opened } = ordersCtx();
  C.handle('track my order at Walmart', 'typed', () => {});
  check('2d TYPED "track my order at Walmart" (his own hands) still tries to open, as before', opened.length === 1 && /walmart\.com/.test(opened[0]), opened);
}
// 2e. no "next tap anywhere opens it"
{
  const src = fs.readFileSync(path.join(ROOT, 'app.js'), 'utf8');
  const srcO = fs.readFileSync(path.join(ROOT, 'orders.js'), 'utf8');
  check('2e app.js: no document-wide tap handler that opens a saved store', !/addEventListener\('pointerdown',\s*function \(e\) \{\s*if \(S\.pendingOpen/.test(src));
  check('2e orders.js: no document-wide tap handler that opens a saved store', !/addEventListener\('pointerdown',\s*function \(e\) \{\s*if \(!O\.pending\)/.test(srcO));
}
{
  // live behaviour: a blocked open leaves nothing saved, and a later tap
  // anywhere has no handler to open it
  const { O, opened, ctx } = ordersCtx();
  const listeners = [];
  ctx.document = undefined;
  const p = O.resolve('track', 'Walmart', null);
  O.open(p);   // blocked (ctx.open returns null)
  check('2e blocked open leaves no saved store to open on the next tap', !O._state().pending, O._state());
  check('2e only that one attempt was made (no hidden retry)', opened.length === 1, opened);
}
// 2f. walk return does not auto-open the next store
function walkSetup(ctx) {
  ctx.localStorage.setItem('bain:buywalk', JSON.stringify({
    items: [
      { title: 'Nike running shoes', store: 'Walmart', url: 'https://www.walmart.com/ip/9', checkout_url: 'https://www.walmart.com/ip/9', price: 40 },
      { title: 'Cotton bed sheets', store: 'Target', url: 'https://www.target.com/p/7', checkout_url: 'https://www.target.com/p/7', price: 30 }
    ], at: 0, done: 0, skipped: [], total: 2, startedAt: ctx.__clock.t - 60000, list: 'own'
  }));
  ctx.__lastCo = { at: 4242 };
  ctx.localStorage.setItem('bain:leftForCheckout', '4242');
}
{
  const { ctx, BW, gos, spoken, adv } = shopCtx();
  walkSetup(ctx);
  const r = BW.walkReturn();
  adv(15000);
  check('2f walk return is handled', r && r.handled === true, r);
  check('2f walk return does NOT open the next store by itself', gos.length === 0, gos);
  check('2f she announces the next store and asks first', spoken.some(s => /Target/.test(s) && /Do you want it opened now\?/.test(s)), spoken);
  check('2f her question never contains "yes" or "open Target" (her echo cannot answer it)', !spoken.some(s => /\byes\b/i.test(s) || /open target/i.test(s)), spoken);
  BW.handleText('Okay, find me shoes');
  adv(5000);
  check('2f "Okay, find me shoes" after the walk question does NOT open it', gos.length === 0, gos);
}
{
  const { ctx, BW, gos, adv } = shopCtx();
  walkSetup(ctx);
  BW.walkReturn();
  adv(3000);
  const r = BW.handleText('yes');
  check('2f clear "yes" after the walk question opens Target (how=yes)', r === true && gos.length === 1 && gos[0].store === 'Target' && gos[0].how === 'yes', gos);
}
{
  const { ctx, BW, gos } = shopCtx();
  walkSetup(ctx);
  BW.walkReturn();
  BW.handleText('open it');
  check('2f "open it" right after the walk question opens Target (his own open words, how=command)', gos.length === 1 && gos[0].store === 'Target' && gos[0].how === 'command', gos);
}
{
  const { ctx, BW, gos, adv } = shopCtx();
  walkSetup(ctx);
  BW.walkReturn();
  adv(11 * 60 * 1000);
  BW.handleText('buy it');
  check('2f an old walk (11 min later) does NOT grab "buy it" and open its store', gos.length === 0, gos);
}
{
  const { ctx, BW, gos, adv } = shopCtx();
  walkSetup(ctx);
  BW.walkReturn();
  BW.handleText('next');
  adv(15000);
  check('2f "next" skips — and the walk ends without opening anything', gos.length === 0, gos);
}
// 2g. the gate refuses a voice opening with no reason
{
  const { G } = shopCtx();
  check('2g gate refuses a voice opening with no reason', G.mayOpen(undefined, { store: 'Walmart' }) === false);
  check('2g gate allows tap / command / yes', G.mayOpen('tap') && G.mayOpen('command') && G.mayOpen('yes'));
}
{
  // checkout.js go itself refuses a voice opening without a reason
  const src = fs.readFileSync(path.join(ROOT, 'checkout.js'), 'utf8');
  check('2g checkout.js go() checks the gate before a voice opening', /function go\(info, fromVoice, how\)[\s\S]{0,400}G\.mayOpen\(how, info\)/.test(src));
}

console.log('\n' + pass + ' passed, ' + fail + ' failed' + (fail ? ': ' + failures.join(' | ') : ''));
process.exit(fail ? 1 : 0);
