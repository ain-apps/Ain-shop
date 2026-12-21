// AIN Shop — Dec 21, 2026: optional running-low (Nati, Dec 20 10:40 PM:
// "running-low should be optional by any user; people choose where to apply
// it — only food, clothes, daily things, whatever they actually buy").
// Trust bug it guards: Dec 16 "You're running low on iPlatinum Q6 mp3
// player, you usually buy it every two weeks, it's been 8 days" — he only
// tapped/searched it. Runs the real runninglow.js + buywalk.js + storegate.js
// in a sandbox (node:vm) with a fake clock and fake timers. No network:
// fetch is a spy that must never be called. Writes nothing.
// Run:  node tests/test-running-low.mjs
import fs from 'node:fs';
import vm from 'node:vm';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '..');
const DAY = 86400000;

let pass = 0, fail = 0;
function check(name, cond, info) {
  if (cond) { pass++; console.log('  ok   ' + name); }
  else { fail++; console.log('  FAIL ' + name + (info !== undefined ? '  -> ' + JSON.stringify(info) : '')); }
}

// ---------- sandbox: fake clock, fake timers, localStorage shim ----------
function makeCtx(sharedStore) {
  const clock = { t: 1_800_000_000_000 };
  const RealDate = Date;
  class FDate extends RealDate {
    constructor(...a) { if (a.length) super(...a); else super(clock.t); }
    static now() { return clock.t; }
  }
  let seq = 0;
  const timers = new Map();
  const setT = (fn, ms) => { const id = ++seq; timers.set(id, { fn, at: clock.t + (Number(ms) || 0) }); return id; };
  const clearT = (id) => { timers.delete(id); };
  function advance(ms) {
    const end = clock.t + ms;
    for (;;) {
      let nextId = null, next = null;
      for (const [id, x] of timers) if (x.at <= end && (!next || x.at < next.at)) { next = x; nextId = id; }
      if (!next) break;
      timers.delete(nextId); clock.t = Math.max(clock.t, next.at);
      try { next.fn(); } catch (e) { console.log('    (timer threw: ' + e.message + ')'); }
    }
    clock.t = end;
  }
  const store = sharedStore || {};
  const spoken = [], gos = [], fetches = [], opened = [];
  const ctx = {
    console, Math, JSON, Promise, URL, Date: FDate,
    setTimeout: setT, clearTimeout: clearT, setInterval: () => 0, clearInterval: () => {},
    localStorage: { getItem: k => (k in store ? store[k] : null), setItem: (k, v) => { store[k] = String(v); }, removeItem: k => { delete store[k]; } },
    fetch: (...a) => { fetches.push(a); return Promise.resolve({ json: () => Promise.resolve({ products: [] }) }); },
    open: (u) => { opened.push(u); return null; }
  };
  ctx.window = ctx; ctx.globalThis = ctx; ctx.self = ctx;
  vm.createContext(ctx);
  ctx.BAIN_TURNTALK = { speak: t => spoken.push(String(t)) };
  ctx.BAIN_CO = {
    go: (info, fromVoice, how) => { gos.push({ store: info.store, how }); return true; },
    list: () => [], groups: () => [], render: () => {}, lastCo: () => null
  };
  ctx.BAIN_HIST = { all: () => [], find: () => -1 };
  for (const f of ['storegate.js', 'runninglow.js', 'buywalk.js']) vm.runInContext(fs.readFileSync(path.join(ROOT, f), 'utf8'), ctx, { filename: f });
  return { ctx, store, RL: ctx.BAIN_RUNLOW, BW: ctx.BAIN_BUYWALK, spoken, gos, fetches, opened, clock, adv: ms => advance(ms) };
}
const said = (spoken) => spoken.join(' | ');
const RL_WORDS = /running low|just so you know|you said you buy|usually buy/i;
// a confirmed, told-interval item written straight into the phone's store
function seed(store, st) { store['bain:runningLow'] = JSON.stringify(st); }

// =====================================================================
console.log('\n1. Default OFF — nothing about running low, even with history');
{
  const { RL, BW, ctx, store, spoken, gos, fetches, clock } = makeCtx();
  check('1a default state is OFF with no kinds chosen', RL.state().on === false && RL.state().cats.length === 0, RL.state());
  // lots of Buy-again history that the OLD code would have called "due"
  ctx.BAIN_HIST.all = () => [
    { title: 'Horizon Organic Whole Milk', name: 'whole milk', store: 'Target', url: 'https://t.example/milk', count: 6, buys: 6, firstBuy: clock.t - 50 * DAY, lastBuy: clock.t - 12 * DAY, last: clock.t - 12 * DAY }
  ];
  // and items the person DID tell us about, but running low is off
  seed(store, { on: false, cats: ['food'], items: [{ name: 'milk', cat: 'food', everyDays: 7, bought: [clock.t - 9 * DAY], mentionedFor: null }] });
  BW.maybeWelcomeBack();
  check('1b opening line has no running-low nudge when off', !RL_WORDS.test(said(spoken)), spoken);
  check('1c openingLine() is empty when off', RL.openingLine() === '');
  check('1d due() is empty when off', RL.due().length === 0);
  const r = BW.handleText('I bought eggs');
  check('1e "I bought eggs" while off is not taken (falls through as before)', r === false, spoken);
  check('1f nothing searched, no store opened', fetches.length === 0 && gos.length === 0, { fetches: fetches.length, gos });
  spoken.length = 0;
  BW.handleText('what am I running low on');
  check('1g asked while off: says it is off and how to turn it on — names no item', /off/i.test(said(spoken)) && /turn on running low/i.test(said(spoken)) && !/milk/i.test(said(spoken)), spoken);
}

// =====================================================================
console.log('\n2. ON + food only — clothes / daily items stay silent; food item told-bought may get one mention');
{
  const { RL, BW, store, spoken, gos, fetches, clock, adv } = makeCtx();
  BW.handleText('turn on running low');
  check('2a "turn on running low" turns it on and asks what it covers (once)', RL.state().on === true && /food, clothes, daily things, or everything you buy/.test(said(spoken)) && RL._pendingCats() === true, spoken);
  BW.handleText('just food');
  check('2b answer "just food" sets food only', JSON.stringify(RL.state().cats) === '["food"]', RL.state());
  check('2c the follow-up question is gone after one answer', RL._pendingCats() === false);
  spoken.length = 0;
  BW.handleText('I bought milk');
  BW.handleText('I buy milk every week');
  BW.handleText('I bought socks');
  BW.handleText('I buy socks every month');
  BW.handleText('I bought toothpaste');
  BW.handleText('toothpaste lasts me two weeks');
  const st = RL.state();
  const by = n => st.items.find(x => x.name === n) || {};
  check('2d kinds worked out: milk=food, socks=clothes, toothpaste=daily', by('milk').cat === 'food' && by('socks').cat === 'clothes' && by('toothpaste').cat === 'daily', st.items);
  check('2e intervals are only what he said: 7, 30, 14 days', by('milk').everyDays === 7 && by('socks').everyDays === 30 && by('toothpaste').everyDays === 14, st.items);
  check('2f she tells him socks/toothpaste are not covered (food only)', /socks[^|]*won't mention it/.test(said(spoken)) || /covers food, so I won't mention it/.test(said(spoken)), spoken);
  // 40 days later: all three are past their told interval
  clock.t += 40 * DAY;
  const due = RL.due().map(d => d.name);
  check('2g only the food item is due (socks, toothpaste never)', JSON.stringify(due) === '["milk"]', due);
  spoken.length = 0;
  BW.maybeWelcomeBack();
  const line = said(spoken);
  check('2h opening: ONE calm mention of milk, with his own words', /Just so you know, you said you buy milk every week, and you told me you bought it 40 days ago\./.test(line), spoken);
  check('2i no mention of socks or toothpaste', !/socks|toothpaste/i.test(line), spoken);
  check('2j exactly one spoken line at open (no stack)', spoken.length === 1, spoken);
  adv(20000);
  check('2k the mention never searches and never opens a store', fetches.length === 0 && gos.length === 0, { fetches: fetches.length, gos });
  check('2l the mention asks nothing (no "want me to"/"should I"/"?")', !/\?|want me to|should i|shall i/i.test(line), line);
  check('2m once per purchase: openingLine() is empty the next time', RL.openingLine() === '');
  // he buys it again — the cycle starts over
  BW.handleText('I bought milk');
  check('2n "I bought milk" again resets — nothing due now', RL.due().length === 0, RL.due());
}

// =====================================================================
console.log('\n3. Search / tap-only history (the mp3 player case) — never mentioned, no invented rhythm');
{
  const { RL, BW, ctx, spoken, gos, fetches, clock, adv } = makeCtx();
  // exactly what the old code saw: two "buys" that were really Buy taps / store opens, 8 days apart pattern
  ctx.BAIN_HIST.all = () => [
    { title: 'iPlatinum Q6 MP3 Player 24six', name: 'iPlatinum Q6 mp3 player', store: 'Amazon', url: 'https://a.example/q6', count: 2, buys: 2, firstBuy: clock.t - 22 * DAY, lastBuy: clock.t - 8 * DAY, last: clock.t - 8 * DAY, how: 'buy' },
    { title: 'Organic Bananas', name: 'bananas', store: 'Walmart', url: 'https://w.example/ban', count: 5, buys: 5, firstBuy: clock.t - 40 * DAY, lastBuy: clock.t - 10 * DAY, last: clock.t - 10 * DAY, how: 'checkout' }
  ];
  BW.handleText('turn on running low for everything I buy');
  check('3a "turn on running low for everything I buy" → on, all kinds', RL.state().on === true && JSON.stringify(RL.state().cats) === '["all"]', RL.state());
  spoken.length = 0;
  BW.maybeWelcomeBack();
  check('3b opening line: no mp3 player, no bananas (taps/checkout opens are not purchases he told us)', !/mp3|player|banana|running low|usually buy/i.test(said(spoken)), spoken);
  BW.handleText('what am I running low on');
  const ans = said(spoken);
  check('3c asked: "Nothing is due" — names no item', /Nothing is due right now/.test(ans) && !/mp3|player|banana/i.test(ans), spoken);
  check('3d no invented rhythm anywhere ("every two weeks", "it\'s been 8 days", "usually buy")', !/every (2|two) weeks|it's been \d+ days?|usually buy/i.test(ans), spoken);
  check('3e due() empty: history entries are never read as purchases', RL.due().length === 0, RL.due());
  // told bought, but NO interval → still never due, however long
  BW.handleText('I bought bananas');
  clock.t += 90 * DAY;
  check('3f told bought but no interval told → never due (no rhythm worked out)', RL.due().length === 0, RL.due());
  // two told purchases 7 days apart, still no interval told → still never due
  BW.handleText('I bought bananas');
  clock.t += 30 * DAY;
  check('3g two told purchases but no told interval → still never due', RL.due().length === 0, RL.due());
  adv(20000);
  check('3h nothing searched, no store opened', fetches.length === 0 && gos.length === 0);
  const bw = fs.readFileSync(path.join(ROOT, 'buywalk.js'), 'utf8');
  check('3i buywalk.js no longer speaks the old "you usually buy it … it\'s been N days" line', !/you usually buy it/.test(bw) && !/You\\'re running low on/.test(bw));
}

// =====================================================================
console.log('\n4. Turning off by voice stops mentions');
{
  const { RL, BW, store, spoken, clock } = makeCtx();
  seed(store, { on: true, cats: ['food'], items: [{ name: 'milk', cat: 'food', everyDays: 7, bought: [clock.t - 9 * DAY], mentionedFor: null }] });
  check('4a seeded: milk is due while on', RL.due().length === 1);
  BW.handleText('turn off running low');
  check('4b "turn off running low" → off, and says so', RL.state().on === false && /Running low is off/.test(said(spoken)), spoken);
  spoken.length = 0;
  BW.maybeWelcomeBack();
  check('4c after off: opening line has no running-low mention', !RL_WORDS.test(said(spoken)), spoken);
  check('4d after off: due() empty, openingLine() empty', RL.due().length === 0 && RL.openingLine() === '');
  // other ways to say it
  for (const words of ['stop running low reminders', 'cancel running low reminders', 'don\'t remind me about running low', 'disable running low']) {
    RL.setOn(true);
    BW.handleText(words);
    check('4e "' + words + '" turns it off', RL.state().on === false, RL.state());
  }
  check('4f the kinds he chose are kept when off (turning back on keeps food)', JSON.stringify(RL.state().cats) === '["food"]', RL.state());
  spoken.length = 0;
  BW.handleText('turn on running low');
  check('4g turning back on remembers food — no category question again', RL.state().on === true && /Running low is on for food\./.test(said(spoken)) && RL._pendingCats() === false, spoken);
}

// =====================================================================
console.log('\n5. Category choice persists on this phone (storage shim)');
{
  const shared = {};
  const a = makeCtx(shared);
  a.BW.handleText('running low for food and daily things');
  check('5a "running low for food and daily things" → on, food + daily', a.RL.state().on === true && JSON.stringify(a.RL.state().cats) === '["food","daily"]', a.RL.state());
  const raw = JSON.parse(shared['bain:runningLow'] || 'null');
  check('5b saved in localStorage key bain:runningLow', raw && raw.on === true && JSON.stringify(raw.cats) === '["food","daily"]', raw);
  const b = makeCtx(shared);   // the app re-opened on the same phone
  check('5c a fresh app load on the same phone reads the same choice', b.RL.state().on === true && JSON.stringify(b.RL.state().cats) === '["food","daily"]', b.RL.state());
  const c = makeCtx({});       // a different phone
  check('5d a different phone (empty storage) is OFF — never shared', c.RL.state().on === false && c.RL.state().cats.length === 0);
  b.BW.handleText('running low for clothes');
  check('5e changing the choice replaces it ("for clothes")', JSON.stringify(b.RL.state().cats) === '["clothes"]', b.RL.state());
  b.BW.handleText('running low for everything');
  check('5f "everything" = all kinds', JSON.stringify(b.RL.state().cats) === '["all"]');
  check('5g nothing about running low is sent anywhere (no fetch)', a.fetches.length === 0 && b.fetches.length === 0);
}

// =====================================================================
console.log('\n6. Words that are NOT a setting are left alone');
{
  const { RL, BW, spoken } = makeCtx();
  check('6a "running low on all purpose flour" is not a setting', BW.handleText('running low on all purpose flour') === false && RL.state().on === false, RL.state());
  check('6b "I\'m running low on milk" is not a setting', BW.handleText("I'm running low on milk") === false && RL.state().on === false);
  check('6c "got it" never records a purchase', BW.handleText('got it') === false);
  RL.setOn(true); RL.setCats(['food']);
  spoken.length = 0;
  check('6d "I bought it" (no name) records nothing and asks the name', BW.handleText('I bought it') === true && RL.state().items.length === 0 && /Tell me what you bought/.test(said(spoken)), spoken);
  check('6e "find me red shoes" still falls through as a search request', BW.handleText('find me red shoes') === false);
  check('6f "turn on running low" right after a pending category question: a search request drops the question', (() => { RL.setCats([]); BW.handleText('turn on running low'); const r = BW.handleText('find me red shoes'); return r === false && RL._pendingCats() === false; })());
  RL.setCats(['all']);
  const before = RL.state().items.length;
  BW.handleText('what did I buy last week');
  BW.handleText('buy milk every week');
  check('6f2 "what did I buy last week" / "buy milk every week" (an instruction) record nothing', RL.state().items.length === before, RL.state().items);
  check('6g parse: "every other week" = 14 days, "a month" = 30, "3 days" = 3', RL._parseInterval('every other week') === 14 && RL._parseInterval('a month') === 30 && RL._parseInterval('3 days') === 3);
  check('6h kind: "dog food" is daily things, "t-shirt" clothes, "mp3 player" other (only "everything" covers it)', RL._categoryOf('dog food') === 'daily' && RL._categoryOf('t-shirt') === 'clothes' && RL._categoryOf('iPlatinum Q6 mp3 player') === 'other');
}

// =====================================================================
console.log('\n7. Settings row exists and is not hidden behind the release gate');
{
  const html = fs.readFileSync(path.join(ROOT, 'pages/index.html'), 'utf8');
  check('7a Settings has the running-low on/off buttons, Off pressed by default', /data-rlow="on" aria-pressed="false"/.test(html) && /data-rlow="off" aria-pressed="true"/.test(html));
  check('7b Settings has Food / Clothes / Daily things / Everything I buy', ['food', 'clothes', 'daily', 'all'].every(c => html.indexOf('data-rlowcat="' + c + '"') >= 0));
  check('7c runninglow.js loads before buywalk.js', html.indexOf('src="runninglow.js"') > 0 && html.indexOf('src="runninglow.js"') < html.indexOf('src="buywalk.js"'));
}

console.log('\n' + pass + ' passed, ' + fail + ' failed (' + (pass + fail) + ' checks)');
process.exit(fail ? 1 : 0);
