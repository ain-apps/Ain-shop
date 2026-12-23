// AIN Shop — the open "which kind?" question, on every path (Dec 22, 2026).
// Nati's build-130 test: "a man's tie" -> "what kind of tie?" -> "what are
// the options?" -> she brought a $500 five-piece suit. The fix is GENERAL:
//   1. one pending-question state on the turn, typed and live-call paths;
//   2. meta answers ("what are the options?", "I don't know", "show me",
//      "what do you have?") repeat the options or search the broad item —
//      they never clear the question and never start the app tour;
//   3. cancel and a clearly new item still work while a question is open;
//   4. search identity: a bundle/set whose lead product is something else
//      never passes as the asked item; a closed compound of the head word
//      ("necktie" for tie) does.
// Runs the real app files in node:vm. Run: node tests/test-clarify-answers.mjs
import fs from 'node:fs';
import vm from 'node:vm';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { makeApp } from './lib-fakeapp.mjs';
import * as SC from '../searchcore.js';
import * as AT from '../attributes.js';
import * as TV from '../turnvoice.js';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '..');
const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');
let pass = 0, fail = 0;
function check(name, ok, detail) {
  if (ok) { pass++; console.log('  ok   ' + name); }
  else { fail++; console.log('  FAIL ' + name + (detail !== undefined ? '\n       ' + JSON.stringify(detail).slice(0, 600) : '')); }
}

const ITEMS = {
  tie: { item: "men's tie", options: ['neckties', 'bow ties', 'skinny ties'] },
  screws: { item: 'screws', options: ['wood screws', 'drywall screws', 'machine screws'] },
  faucet: { item: 'faucet', options: ['kitchen faucet', 'bathroom faucet', 'utility faucet'] },
};
const TOUR_WORDS = /talking watch|first-run tour|what can you do|searches Walmart|tour/i;

// ---------------------------------------------------------------------
console.log('\nA. The resolver (pure): every kind of answer, three items');
const TT0 = (() => { const c = { console, Math, JSON, Date, setTimeout() { return 0; }, clearTimeout() {} }; c.window = c; c.globalThis = c; c.self = c; vm.createContext(c); vm.runInContext(read('turntalk.js'), c); return c.BAIN_TURNTALK; })();
const R = (t, c) => TT0._resolveClarify(t, c);
const META_REPEAT = ["what's the difference?", 'what are the options?', 'What are the options', 'options', 'show me the options', 'what kinds are there?', 'which ones?', 'say that again', 'what types do you have', 'what were the choices'];
const META_BROAD = ["I don't know", 'i dont know', 'not sure', 'no idea', 'show me', 'what do you have?', "what have you got", 'you choose', 'what do you recommend', 'anything', 'how much are they?', 'which is cheapest'];
for (const [k, c0] of Object.entries(ITEMS)) {
  const c = Object.assign({}, c0);
  const rep = META_REPEAT.map((t) => [t, R(t, c)]);
  check(`A1 ${k}: options-questions repeat the options (never fresh, never resolved to a new search)`, rep.every(([, r]) => r.meta === 'repeat' && !r.resolved && !r.cancel), rep.filter(([, r]) => r.meta !== 'repeat'));
  const lineOk = rep.every(([, r]) => typeof r.say === 'string' && c.options.every((o) => r.say.toLowerCase().includes(o.toLowerCase())) && !TOUR_WORDS.test(r.say));
  check(`A2 ${k}: the repeat line names every option and nothing from the app tour`, lineOk, rep[0][1].say);
  const c2 = Object.assign({}, c, { repeats: 1 });
  const esc = R('what are the options?', c2);
  check(`A3 ${k}: asked for the options again after one repeat → search the broad item (no loop)`, esc.meta === 'broad' && esc.resolved && esc.resolved.toLowerCase() === c.item.toLowerCase(), esc);
  const br = META_BROAD.map((t) => [t, R(t, c)]);
  check(`A4 ${k}: "I don't know" / "show me" / "what do you have?" → search the broad item`, br.every(([, r]) => r.meta === 'broad' && r.resolved && r.resolved.toLowerCase() === c.item.toLowerCase()), br.filter(([, r]) => r.meta !== 'broad'));
  check(`A5 ${k}: "the second one" → option 2`, R('the second one', c).resolved === c.options[1], R('the second one', c));
  check(`A6 ${k}: "number 3" → option 3`, R('number 3', c).resolved === c.options[2], R('number 3', c));
  const typeWord = c.options[1].split(' ')[0];
  check(`A7 ${k}: type word "${typeWord}" → "${c.options[1]}"`, R(typeWord, c).resolved === c.options[1], R(typeWord, c));
  check(`A8 ${k}: "any" / "all of them" / "doesn't matter" → the broad item`, ['any', 'all of them', "doesn't matter"].every((t) => String(R(t, c).resolved).toLowerCase() === c.item.toLowerCase()));
  check(`A9 ${k}: "never mind" / "cancel" / "no thanks" → cancel`, ['never mind', 'cancel', 'no thanks', 'forget it'].every((t) => R(t, c).cancel === true), ['never mind', 'cancel', 'no thanks', 'forget it'].map((t) => R(t, c)));
  const fresh = ['paper towels', 'find me a red dress under 40 dollars', 'I need dog food'].map((t) => [t, R(t, c)]);
  check(`A10 ${k}: a clearly new item → fresh request (no meta, no reask, no cancel)`, fresh.every(([, r]) => !r.resolved && !r.meta && !r.reask && !r.cancel), fresh);
  const red = R('the red one', c), silk = R('silk ones please', c);
  check(`A11 ${k}: "the red one" / "silk ones please" describe the held item → "red ${c.item}" / "silk ${c.item}"`, red.resolved === 'red ' + c.item && silk.resolved === 'silk ' + c.item, [red, silk]);
  check(`A12 ${k}: "which one?" is still a request for the options`, R('which one?', c).meta === 'repeat', R('which one?', c));
}

// ---------------------------------------------------------------------
console.log('\nB. Turn-by-turn voice: the full exchange (real turntalk.js + tour.js + commands.js)');
function voice(answers) {
  const clock = { t: 1_800_000_000_000 };
  class FDate extends Date { constructor(...a) { if (a.length) super(...a); else super(clock.t); } static now() { return clock.t; } }
  let seq = 0; const timers = new Map();
  const advance = (ms) => { const end = clock.t + ms; for (;;) { let nid = null, nx = null; for (const [id, x] of timers) if (x.at <= end && (!nx || x.at < nx.at)) { nx = x; nid = id; } if (!nx) break; timers.delete(nid); clock.t = Math.max(clock.t, nx.at); try { nx.fn(); } catch (e) {} } clock.t = end; };
  const store = {}, fetches = [], spoken = [];
  const queue = (answers || []).slice();
  const S = { lang: 'en', results: [], shown: 0 };
  const ctx = { console, Math, JSON, Promise, URL, URLSearchParams, Date: FDate, encodeURIComponent, decodeURIComponent,
    setTimeout: (fn, ms) => { const id = ++seq; timers.set(id, { fn, at: clock.t + (Number(ms) || 0) }); return id; }, clearTimeout: (id) => timers.delete(id), setInterval: () => 0, clearInterval() {},
    localStorage: { getItem: (k) => (k in store ? store[k] : null), setItem: (k, v) => { store[k] = String(v); }, removeItem: (k) => { delete store[k]; } },
    fetch: (url, o) => {
      fetches.push({ url: String(url), body: o && o.body ? JSON.parse(o.body) : null });
      if (String(url).indexOf('/api/ai/turn') >= 0 && queue.length) { const d = queue.shift(); return Promise.resolve({ ok: true, json: () => Promise.resolve(d) }); }
      return new Promise(() => {});
    },
    AbortController: class { abort() {} constructor() { this.signal = {}; } }, open: () => null, __AIN_TEST_NAV: () => {},
    speechSynthesis: { speak: (u) => spoken.push(String(u && u.text)), cancel() {}, getVoices: () => [] }, SpeechSynthesisUtterance: class { constructor(t) { this.text = t; } },
    BAIN_CONVO: { speak: (t) => spoken.push(String(t)) },
    BAIN_APP: { S, status: () => {}, announce: () => {}, sayNative: () => {}, t: (k) => k, ago: () => '', render() {} } };
  ctx.window = ctx; ctx.globalThis = ctx; ctx.self = ctx;
  vm.createContext(ctx);
  for (const f of ['storegate.js', 'intent.js', 'answers.js', 'freshness.js', 'voiceprefs.js', 'helpersend.js', 'tour.js', 'commands.js', 'turntalk.js']) {
    try { vm.runInContext(read(f), ctx, { filename: f }); } catch (e) { /* a page-only file may not load bare; turntalk must */ }
  }
  const TT = ctx.BAIN_TURNTALK;
  TT._specReset(); TT._setSession({ mode: 'web', idleS: 18, idleDefers: 0, stopping: false }); TT._clearSpoken(); TT._resetAckAsk();
  const turns = () => fetches.filter((f) => f.url.indexOf('/api/ai/turn') >= 0);
  const flush = async () => { for (let i = 0; i < 8; i++) await new Promise((r) => setImmediate(r)); };
  const say = async (text) => { const n0 = spoken.length; advance(3000); TT._handleFinal(text); await flush(); advance(7000); await flush(); return spoken.slice(n0).join(' '); };
  return { ctx, TT, spoken, fetches, turns, say, advance, flush };
}
const clarifyAnswer = (c) => ({ command: 'clarify', clarify: { item: c.item, options: c.options }, say: TV.clarifyQuestion(c.item, c.options), idle_s: 18 });
for (const [k, c] of Object.entries(ITEMS)) {
  const v = voice([clarifyAnswer(c)]);
  await v.say(k === 'tie' ? "I need a man's tie" : 'I need ' + c.item);
  check(`B1 ${k}: first turn posts once and the question is held`, v.turns().length === 1 && v.TT._pendingClarify() && v.TT._pendingClarify().item === c.item, { turns: v.turns().length, pc: v.TT._pendingClarify() });
  const heard = await v.say('what are the options?');
  check(`B2 ${k}: "what are the options?" → NO new server turn`, v.turns().length === 1, v.turns().map((t) => t.body));
  check(`B3 ${k}: … the options are spoken again`, c.options.every((o) => heard.toLowerCase().includes(o.toLowerCase())), heard);
  check(`B4 ${k}: … never the app tour`, !TOUR_WORDS.test(heard) && !(v.ctx.BAIN_TOUR && v.ctx.BAIN_TOUR.playing && v.ctx.BAIN_TOUR.playing()), heard);
  check(`B5 ${k}: … the question is still open`, !!v.TT._pendingClarify(), v.TT._pendingClarify());
  await v.say("I don't know");
  const last = v.turns()[v.turns().length - 1];
  check(`B6 ${k}: "I don't know" → searches the broad item "${c.item}" with broad_ok (never "I don't know", never a suit)`, v.turns().length === 2 && last.body && String(last.body.text).toLowerCase() === c.item.toLowerCase() && last.body.broad_ok === true && !/suit/i.test(last.body.text), last && last.body);
  check(`B7 ${k}: … and the question is now closed`, v.TT._pendingClarify() === null);
}
{
  const c = ITEMS.tie;
  const v = voice([clarifyAnswer(c)]);
  await v.say("I need a man's tie");
  await v.say('what are the options?');
  await v.say('what are the options?');
  const last = v.turns()[v.turns().length - 1];
  check('B8 tie: options asked twice → second time searches ties (broad), never loops, never the tour', v.turns().length === 2 && String(last.body.text).toLowerCase() === c.item && last.body.broad_ok === true, v.turns().map((t) => t.body));
}
{
  const c = ITEMS.tie;
  const v = voice([clarifyAnswer(c)]);
  await v.say("I need a man's tie");
  await v.say('what do you have?');
  const last = v.turns()[v.turns().length - 1];
  check('B9 tie: "what do you have?" → searches ties (broad)', v.turns().length === 2 && String(last.body.text).toLowerCase() === c.item && last.body.broad_ok === true, v.turns().map((t) => t.body));
}
{
  const c = ITEMS.tie;
  const v = voice([clarifyAnswer(c)]);
  await v.say("I need a man's tie");
  await v.say('bow ties');
  const last = v.turns()[v.turns().length - 1];
  check('B10 tie: "bow ties" → searches "bow ties"', v.turns().length === 2 && last.body.text === 'bow ties' && !last.body.broad_ok, last && last.body);
}
{
  const c = ITEMS.screws;
  const v = voice([clarifyAnswer(c)]);
  await v.say('I need screws');
  const heard = await v.say('never mind');
  check('B11 screws: "never mind" → question dropped, no search, "Okay, forget that."', v.turns().length === 1 && v.TT._pendingClarify() === null && /forget that/i.test(heard), { heard, turns: v.turns().length });
}
{
  const c = ITEMS.faucet;
  const v = voice([clarifyAnswer(c)]);
  await v.say('I need a faucet');
  await v.say('paper towels');
  const last = v.turns()[v.turns().length - 1];
  check('B12 faucet: a clearly new item ("paper towels") replaces the question and is searched', v.turns().length === 2 && /paper towels/i.test(last.body.text) && v.TT._pendingClarify() === null, last && last.body);
}

// ---------------------------------------------------------------------
console.log('\nC. Typed box (whole app): the same held question');
for (const [k, c] of Object.entries(ITEMS)) {
  const app = makeApp();
  const TT = app.ctx.BAIN_TURNTALK;
  const type = async (v) => { app.els.typeIn.value = v; app.els.typeForm.dispatchEvent({ type: 'submit', preventDefault() {} }); await app.flush(); };
  TT._setPendingClarify({ item: c.item, options: c.options }, TV.clarifyQuestion(c.item, c.options));
  const n0 = app.searches().length, s0 = app.log.native.length;
  await type('what are the options?');
  const said = JSON.stringify(app.log.native.slice(s0)) + ' ' + app.els.status?.textContent;
  check(`C1 ${k}: typed "what are the options?" → no search, no tour, question still open`, app.searches().length === n0 && !!TT._pendingClarify() && !(app.ctx.BAIN_TOUR && app.ctx.BAIN_TOUR.playing()), { searches: app.searches().map((s) => s.body), pc: TT._pendingClarify() });
  check(`C2 ${k}: … the options are said back`, c.options.every((o) => said.toLowerCase().includes(o.toLowerCase())), said.slice(0, 400));
  await type("I don't know");
  const last = app.searches()[app.searches().length - 1];
  const q = last && last.body && (last.body.text || last.body.query);
  check(`C3 ${k}: typed "I don't know" → searches the broad item with broad_ok`, app.searches().length === n0 + 1 && String(q).toLowerCase() === c.item.toLowerCase() && last.body.broad_ok === true, last && last.body);
}
{
  const c = ITEMS.tie;
  const app = makeApp();
  const TT = app.ctx.BAIN_TURNTALK;
  TT._setPendingClarify({ item: c.item, options: c.options }, TV.clarifyQuestion(c.item, c.options));
  check('C4 tour.js: "what are the options" with a question open is NOT a tour command', app.ctx.BAIN_TOUR.command('what are the options') === null);
  TT._setPendingClarify(null);
  check('C5 tour.js: "what are the options" with no question open still opens the tour (unchanged)', app.ctx.BAIN_TOUR.command('what are the options') === 'tour');
}

// ---------------------------------------------------------------------
console.log('\nD. Live call (ai.js tools): one held question, answered through the phone resolver');
{
  const c = ITEMS.tie;
  const app = makeApp();
  const AI = app.ctx.BAIN_AI, TT = app.ctx.BAIN_TURNTALK;
  check('D1 the live call has an ask_which_kind tool', AI._tools.some((t) => t.name === 'ask_which_kind'), AI._tools.map((t) => t.name));
  const ask = await AI._tool('ask_which_kind', { item: c.item, options: c.options });
  check('D2 ask_which_kind holds the question on the phone and hands back the exact question', !!TT._pendingClarify() && TT._pendingClarify().item === c.item && ask.output && ask.output.question === TV.clarifyQuestion(c.item, c.options), { pc: TT._pendingClarify(), out: ask.output });
  const n0 = app.searches().length;
  const a1 = await AI._tool('answer_pending', { answer: 'what are the options?' });
  const out1 = JSON.stringify(a1.output);
  check('D3 answer_pending("what are the options?") → the options again, no search', c.options.every((o) => out1.toLowerCase().includes(o)) && app.searches().length === n0, a1.output);
  check('D4 … never the tour, question still open', !TOUR_WORDS.test(String(a1.output.say || a1.output.question || '')) && !!TT._pendingClarify(), a1.output);
  const t1 = await AI._tool('app_tour', {});
  const tout = JSON.stringify(t1.output);
  check('D5 app_tour while a which-kind question is open → the options, not the tour', c.options.every((o) => tout.toLowerCase().includes(o)) && !/talking watch/i.test(tout) && !!TT._pendingClarify(), t1.output);
  AI._tool('answer_pending', { answer: "I don't know" }); await app.flush();
  const last = app.searches()[app.searches().length - 1];
  check('D6 answer_pending("I don\'t know") → search_products for the broad item with broad_ok', app.searches().length === n0 + 1 && last.body && String(last.body.query).toLowerCase() === c.item && last.body.broad_ok === true, last && last.body);
  check('D7 … question closed', TT._pendingClarify() === null);
}
{
  const c = ITEMS.screws;
  const app = makeApp();
  const AI = app.ctx.BAIN_AI, TT = app.ctx.BAIN_TURNTALK;
  await AI._tool('ask_which_kind', { item: c.item, options: c.options });
  const n0 = app.searches().length;
  AI._tool('answer_pending', { answer: 'the first one' }); await app.flush();
  const last = app.searches()[app.searches().length - 1];
  check('D8 screws: answer_pending("the first one") → searches "wood screws"', app.searches().length === n0 + 1 && last.body.query === 'wood screws', last && last.body);
  await AI._tool('ask_which_kind', { item: c.item, options: c.options });
  const cx = await AI._tool('answer_pending', { answer: 'never mind' });
  check('D9 screws: "never mind" → question dropped, no search', TT._pendingClarify() === null && app.searches().length === n0 + 1 && cx.output && cx.output.ok, cx.output);
}
{
  const c = ITEMS.faucet;
  const app = makeApp();
  const AI = app.ctx.BAIN_AI, TT = app.ctx.BAIN_TURNTALK;
  await AI._tool('ask_which_kind', { item: c.item, options: c.options });
  const fr = await AI._tool('answer_pending', { answer: 'paper towels' });
  check('D10 faucet: a new item through answer_pending → question dropped, told to handle it as a new request', TT._pendingClarify() === null && fr.output && /new request/i.test(JSON.stringify(fr.output)), fr.output);
  await AI._tool('ask_which_kind', { item: c.item, options: c.options });
  AI._tool('search_products', { query: 'paper towels' }); await app.flush();
  check('D11 faucet: a new search_products call replaces the open question', TT._pendingClarify() === null);
  const one = await AI._tool('ask_which_kind', { item: c.item, options: ['kitchen faucet'] });
  check('D12 ask_which_kind with fewer than 2 options asks nothing (search instead)', TT._pendingClarify() === null && one.output && one.output.ok === false, one.output);
}
{
  const app = makeApp();
  const ins = String(app.ctx.BAIN_AI._instructions ? app.ctx.BAIN_AI._instructions() : '');
  check('D13 live prompt: which-kind questions go through ask_which_kind, never free words', /ask_which_kind/.test(ins), ins.length);
  check('D14 live prompt: "what are the options" while a question is open goes to answer_pending, not app_tour', /while (a|your) which-kind question is open[^.]*answer_pending/i.test(ins), ins.match(/.{0,120}what are the options.{0,200}/i));
}

// ---------------------------------------------------------------------
console.log('\nE. Server turn: "any" / broad_ok never re-asks the type question');
{
  const parsed = TV.parseTurnAnswer(JSON.stringify({ say: 'What kind?', command: 'clarify', args: { clarify: { item: "men's tie", options: ['neckties', 'bow ties'] } } }), "men's tie");
  const p2 = TV.honorBroadOk(parsed, true);
  check('E1 honorBroadOk: a model clarify with broad_ok becomes a search of the item', p2.command === 'search' && p2.args.query === "men's tie" && !p2.args.clarify, p2);
  const p3 = TV.honorBroadOk(TV.parseTurnAnswer(JSON.stringify({ say: 'What kind?', command: 'clarify', args: { clarify: { item: 'screws', options: ['wood screws', 'drywall screws'] } } }), 'screws'), false);
  check('E2 honorBroadOk: without broad_ok the question stays a question', p3.command === 'clarify', p3);
  check('E3 _worker.js uses honorBroadOk on the turn', /honorBroadOk\(parsed,\s*b\.broad_ok === true\)/.test(read('_worker.js')));
}

// ---------------------------------------------------------------------
console.log('\nF. Search identity: bundles and compound words (real searchcore verdictFor)');
const V = (title, query) => SC.verdictFor(SC.toCandidate({ title, price: 20, url: 'https://shop.example/p', store: 'Shop' }, { source: 'web' }), AT.parseQueryAttrs(query));
const VF = (title, query, category) => SC.verdictFor(SC.toCandidate({ title, price: 20, url: 'https://shop.example/p', store: 'Shop', category }, { source: 'feed' }), AT.parseQueryAttrs(query));
for (const q of ['men tie', 'tie', "men's tie"]) {
  const suit = V("Men's 5 Piece Suit Set with Jacket Vest Pants Shirt and Tie", q);
  check(`F1 "${q}": the 5-piece suit set (tie is one component) is rejected`, suit.verdict === 0, suit);
  const neck = V("Men's Silk Necktie", q);
  check(`F2 "${q}": "Men's Silk Necktie" passes (necktie = tie)`, neck.verdict >= 1, neck);
  for (const t of ["Men's Bow Tie", 'Striped Tie for Men', "Classic Men's Tie Navy", "Men's Neck Tie Set of 5", "Men's Tie with Gift Box", "Men's Black and Gold Striped Tie", 'Bowtie for Men']) {
    const r = V(t, q);
    check(`F3 "${q}": real tie "${t}" still passes`, r.verdict >= 1, r);
  }
  for (const t of ['Gift Box with Wallet Belt and Tie', 'Jacket, Vest, Pants and Tie Set', "Men's 3 Piece Suit Vest Pants and Tie", 'Necktie Rack Organizer', 'Dress Shirt with Matching Tie']) {
    const r = V(t, q);
    check(`F4 "${q}": bundle/accessory "${t}" rejected`, r.verdict === 0, r);
  }
}
{
  const bundles = [
    ['Cordless Drill with Battery and Charger', 'battery'],
    ['20V Drill Driver Kit with 2 Batteries, Charger and Bag', 'batteries'],
    ['Stand Mixer with Mixing Bowl and Whisk', 'mixing bowl'],
    ['Baby Stroller with Car Seat and Base', 'car seat'],
    ['Laptop Backpack with USB Charging Port and Lock', 'lock'],
    ['Kitchen Knife Block Set with Scissors', 'scissors'],
    ['Desk, Chair and Lamp Set', 'lamp'],
  ];
  for (const [t, q] of bundles) { const r = V(t, q); check(`F5 bundle naming the asked item as a component is rejected: "${q}" ← "${t}"`, r.verdict === 0, r); }
  const keep = [
    ['Cordless Drill with Battery and Charger', 'drill'],
    ['Baby Bottle with Slow Flow Nipple', 'baby bottle'],
    ['Wood Screws with Storage Case', 'wood screws'],
    ['Kitchen Faucet with Pull Down Sprayer', 'kitchen faucet'],
    ['Car Seat with Base', 'car seat'],
    ['Salt and Pepper Grinder Set', 'grinder'],
    ['Black and White Sneakers', 'sneakers'],
    ['Wireless Headphones with Microphone', 'headphones'],
  ];
  for (const [t, q] of keep) { const r = V(t, q); check(`F6 the lead product still passes: "${q}" ← "${t}"`, r.verdict >= 1, r); }
  const compoundNo = [
    ['Gold Hoop Earrings', 'ring'],
    ['Elementary Algebra', 'bra'],
    ['Studio Microphone', 'phone'],
    ['Hardshell Suitcase', 'case'],
    ['Mechanical Keyboard', 'board'],
    ['Funko POP! Games: Magic the Gathering - Liliana', 'ring'],
    ['Elrentaros Wanderings', 'ring'],
    ['2019 Chevrolet Corvette Z06 Sebring Orange', 'ring'],
  ];
  for (const [t, q] of compoundNo) { const r = V(t, q); check(`F7 a compound that names a different product does NOT pass: "${q}" ← "${t}"`, r.verdict === 0, r); }
  const compoundYes = [
    ['LED Flashlight', 'light'],
    ['Smart Watch Fitness Tracker Smartwatch', 'watch'],
    ['Cast Iron Saucepan', 'pan'],
  ];
  for (const [t, q] of compoundYes) { const r = V(t, q); check(`F8 a closed compound of the head word passes: "${q}" ← "${t}"`, r.verdict >= 1, r); }
  // Real feed titles (catalogue scan, Dec 22): "with" that DESCRIBES the
  // item is not a bundle; a list WITHOUT a set word is not a bundle.
  const describe = [
    ['Unice 18 inches Brown Hair with Ginger Highlights Deep Wave Lace Front Wig', 'wig'],
    ['Body Wave Wig With Bangs | BGMGirl', 'wig'],
    ['Jeulia Hug Me Cute Bear with Butterfly Knot Ring', 'ring'],
    ['Jeulia Custom Heart Halo Engagement Ring With Black Accent', 'ring'],
    ['3.5 Ft Sync & Charge USB Type C and Lightning Cable - White', 'cable'],
    ['2015 Ford Police Interceptor Utility Black and White with Flashing Light Bar and Front and Rear Lights and 2 Sounds 1/24 Diecast Model Car by Motormax', 'diecast car'],
    ['2005 Chevrolet Corvette C6R #16 White with Black and Red Graphics "Collection" Series 1/64 Diecast Model Car by Majorette', 'diecast car'],
    ['1967 Shelby GT500 #4 "Gulf Racing Tribute" Light Blue with Orange Stripes 1/18 Diecast Model Car by Solido', 'diecast car'],
    ['1956 Ferrari Lancia D50 #14 Peter Collins Grand Prix France Limited Edition to 1,500 pieces Worldwide 1/18 Diecast Model Car by CMC', 'diecast car'],
    ['Maserati Tipo 60/61 "Birdcage" Dark Blue "Cut-Off Model" Limited Edition to 200 pieces Worldwide with Showcase and Baseplate 1/18 Diecast Model Car by CMC', 'diecast car'],
    ['Jeulia Aquamarine Star and Moon Twist Ring Set 3PCs', 'ring'],
    ['Jeulia Twist Leaf & Vine Round Cut Engagement Ring Set 2PCS', 'ring'],
    ['Yonder 34 oz. Water Bottle with Tether Cap - King Krab Orange', 'water bottle'],
    ['Kube Sound Activated Musical Nightlight with Projection', 'light'],
    ['UNice Bouncy Curl Short Curly Pixie Cut with Bangs Wig', 'wig'],
    ['Jeulia Baby Feet with Birthstone Ring', 'ring'],
    ['Latte + Nectar Perfume - 3.4 oz.', 'perfume'],
    ['iPhone 6 Plus Fabric Case - Gold', 'case'],
    ['Ender-3 V3 Plus 3D Printer', 'printer'],
    ['MOVA E30 Pro Plus Robot Vacuum', 'robot vacuum'],
    ['Creality K2 Plus Accessories Hub - Extruder Motor', 'hub'],
    ['1941 Plymouth Pickup Truck with Camper Shell Light Blue and White 1/24 Diecast Model Car by Motormax', 'diecast car'],
    ['2025 Toyota GR Supra "Liberty Walk" Body Kit Blue Metallic with Carbon Top 1/18 Diecast Model Car by Solido', 'diecast car'],
    ['2022 "Deutschland Design" 5 piece Set with Container "Car Culture" Series Diecast Model Cars by Hot Wheels', 'diecast car'],
  ];
  const notLight = [
    ['2016 Chevrolet Camaro Widebody #3 Light Blue with Orange Stripes "Gulf Oil" "Wide Body" Series 1/24 Diecast Model Car by Jada', 'light'],
    ['Camera with Floodlight - White', 'light'],
    ['T-Rex 3 Pro 44MM AMOLED Smart Sports Watch with Built-In Flashlight - Black Gold', 'light'],
    ['55" Modern Black Sideboard with 4 Glass Doors and Led Lights, White', 'light'],
    ['1977 Pontiac Trans Am Starlight Black with Hood Graphics 1/43 Diecast Model by IXO Models', 'light'],
  ];
  notLight.push(['2K Dual-Powered Video Doorbell with Battery - Black', 'battery'], ['AM/FM Pocket Radio with Headphones - Red', 'headphones'],
    ['20 Pc. Stainless Steel Barbecue Cooking Tool Set with Carrying Case', 'case'], ['55.1" Modern White/Black Barn Door Dog Crate with Lock, White', 'lock'],
['30 inch Stainless Smart Insert Range Hood with Light', 'light']);
  for (const [t, q] of notLight) { const r = V(t, q); check(`F13 a different product does not pass: "${q}" ← "${t}"`, r.verdict === 0, r); }
  for (const [t, q] of describe) { const r = V(t, q); check(`F11 descriptive "with"/"and" is not a bundle: "${q}" ← "${t}"`, r.verdict >= 1, r); }
  const kit = V('Single DIN Black Stereo Dash Kit with DIN Trim Ring', 'ring');
  check('F12 a kit WITH the asked item is rejected: "ring" ← "Dash Kit with DIN Trim Ring"', kit.verdict === 0, kit);
  const feedSuit = VF("Men's 5 Piece Suit Set with Jacket Vest Pants Shirt and Tie", 'men tie', 'Apparel > Ties');
  check('F9 feed row: the suit set is rejected for "men tie" even with a store category', feedSuit.verdict === 0, feedSuit);
  const feedReal = VF("Men's Silk Necktie", 'men tie', 'Apparel > Ties');
  check('F10 feed row: the silk necktie passes', feedReal.verdict >= 1, feedReal);
}

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
