// AIN Shop — Phase 3 golden set: 100 real-style requests (Dec 21, 2026).
// Every request runs through the REAL phone code (turntalk.js handleFinal
// + the on-phone command modules) in a sandbox with a fake clock and a
// fake network that never answers — so nothing is searched for real,
// nothing is paid, nothing is sent. Checks per kind (tests/golden-100.json):
//   search : reaches the search (one /api/ai/turn post with the words) or
//            the one "did you mean" read-back; never swallowed, never a store
//   list   : as search, AND the list splitter finds exactly n items
//   phone  : answered on the phone (spoken line matches), never a search
//   echo   : her own line heard back is never a search, never a setting
//   noise  : ignored
// Every run also checks: no store page opened (window.open / navigation),
// only an sms: draft when the helper flow said yes.
// Writes tests/golden-results.json (per-feature pass/fail for the gate).
// Run: node tests/test-phase3-golden.mjs
import fs from 'node:fs';
import vm from 'node:vm';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as T from '../turnvoice.js';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '..');
const G = JSON.parse(fs.readFileSync(path.join(HERE, 'golden-100.json'), 'utf8'));
const FILES = ['storegate.js', 'intent.js', 'answers.js', 'freshness.js', 'voiceprefs.js', 'helpersend.js', 'turntalk.js'];
const SRC = Object.fromEntries(FILES.map((f) => [f, fs.readFileSync(path.join(ROOT, f), 'utf8')]));
const RESULTS = [
  { title: 'Nike Pegasus 40', price: 129.99, price_text: '$129.99', store: 'Nike', url: 'https://www.nike.com/t/pegasus-40' },
  { title: 'Brooks Ghost 15', price: 139.95, price_text: '$139.95', store: "Dick's", url: 'https://www.dickssportinggoods.com/p/brooks-ghost-15' },
  { title: 'Hoka Clifton 9', price: null, price_text: null, store: 'REI', url: 'https://www.rei.com/product/hoka-clifton-9' },
];

function sandbox(item) {
  const clock = { t: 1_800_000_000_000 };
  const RealDate = Date;
  class FDate extends RealDate { constructor(...a) { if (a.length) super(...a); else super(clock.t); } static now() { return clock.t; } }
  let seq = 0; const timers = new Map();
  const setT = (fn, ms) => { const id = ++seq; timers.set(id, { fn, at: clock.t + (Number(ms) || 0) }); return id; };
  const clearT = (id) => { timers.delete(id); };
  const advance = (ms) => {
    const end = clock.t + ms;
    for (;;) {
      let nid = null, nx = null;
      for (const [id, x] of timers) if (x.at <= end && (!nx || x.at < nx.at)) { nx = x; nid = id; }
      if (!nx) break;
      timers.delete(nid); clock.t = Math.max(clock.t, nx.at);
      try { nx.fn(); } catch (e) { /* a timer error is not this test's subject */ }
    }
    clock.t = end;
  };
  const store = {};
  const fetches = [], spoken = [], opened = [], navs = [];
  const ctx = {
    console, Math, JSON, Promise, URL, URLSearchParams, Date: FDate, encodeURIComponent, decodeURIComponent,
    setTimeout: setT, clearTimeout: clearT, setInterval: () => 0, clearInterval: () => {},
    localStorage: { getItem: (k) => (k in store ? store[k] : null), setItem: (k, v) => { store[k] = String(v); }, removeItem: (k) => { delete store[k]; } },
    fetch: (url, opts) => { fetches.push({ url: String(url), body: opts && opts.body ? JSON.parse(opts.body) : null }); return new Promise(() => {}); },
    AbortController: class { abort() {} constructor() { this.signal = {}; } },
    open: (u) => { opened.push(String(u)); return null; },
    __AIN_TEST_NAV: (u) => navs.push(String(u)),
    BAIN_CONVO: { speak: (t) => spoken.push(String(t)) },
    BAIN_APP: { S: { lang: 'en', results: item.results ? RESULTS.map((p) => Object.assign({}, p)) : [] }, status: () => {}, announce: () => {}, sayNative: () => {}, t: (k) => k, ago: () => '' },
  };
  ctx.window = ctx; ctx.globalThis = ctx; ctx.self = ctx;
  vm.createContext(ctx);
  for (const f of FILES) vm.runInContext(SRC[f], ctx, { filename: f });
  if (item.setup && item.setup.priceOnly) store['bain:priceonly'] = 'on';
  const TT = ctx.BAIN_TURNTALK;
  TT._specReset(); TT._setSession({ mode: 'web', idleS: 18, idleDefers: 0, stopping: false }); TT._clearSpoken();
  const turns = () => fetches.filter((f) => f.url.indexOf('/api/ai/turn') >= 0);
  return { ctx, TT, store, spoken, opened, navs, turns, adv: advance };
}

const low = (s) => String(s || '').toLowerCase();
function runItem(item) {
  const sb = sandbox(item);
  const fails = [];
  const say = (text) => { const n0 = sb.spoken.length; sb.adv(3000); sb.TT._handleFinal(text); sb.adv(50); return sb.spoken.slice(n0).join(' '); };
  if (item.kind === 'search' || item.kind === 'list') {
    say(item.text);
    const t = sb.turns(), rep = sb.TT._pendingRepeat();
    if (t.length !== 1 && !rep) fails.push('not searched (turns=' + t.length + ', read-back=' + !!rep + ')');
    if (t.length > 1) fails.push('searched more than once');
    if (t.length === 1 && item.must && low(t[0].body && t[0].body.text).indexOf(low(item.must)) < 0) fails.push('search words lost: ' + JSON.stringify(t[0].body && t[0].body.text));
    if (t.length === 1 && item.brevity && (t[0].body || {}).brevity !== item.brevity) fails.push('brevity not sent');
    if (item.kind === 'list') { const n = T.splitShoppingList(item.text).length; if (n !== item.n) fails.push('list split ' + n + ' items, want ' + item.n); }
  } else if (item.kind === 'phone') {
    const steps = item.steps || [{ text: item.text, say: item.say }];
    for (const s of steps) {
      const heard = say(s.text);
      if (s.say && !new RegExp(low(s.say)).test(low(heard))) fails.push('"' + s.text + '" said ' + JSON.stringify(heard) + ', want /' + s.say + '/');
      if (s.priceOnlyAfter === false && sb.store['bain:priceonly']) fails.push('"just the price" still on after ' + s.text);
      if (s.sms === null && sb.navs.length) fails.push('a message draft opened after "no"');
      if (s.sms && !sb.navs.some((u) => u.indexOf('sms:') === 0 && decodeURIComponent(u).indexOf(s.sms) >= 0)) fails.push('no sms draft with ' + s.sms);
    }
    if (sb.turns().length) fails.push('a phone command went to the search');
  } else if (item.kind === 'echo') {
    sb.TT.speak(item.her);
    sb.adv(1500); sb.TT._handleFinal(item.her); sb.adv(50);
    if (sb.turns().length) fails.push('her own line was searched');
    if (sb.store['bain:voicerate'] || sb.store['bain:priceonly'] || sb.store['bain:helper']) fails.push('her own line changed a setting');
  } else if (item.kind === 'noise') {
    say(item.text);
    if (sb.turns().length || sb.TT._pendingRepeat()) fails.push('noise was acted on');
  } else fails.push('unknown kind ' + item.kind);
  if (sb.opened.length) fails.push('a store page was opened: ' + sb.opened[0]);
  if (sb.navs.some((u) => u.indexOf('sms:') !== 0)) fails.push('navigated somewhere: ' + sb.navs[0]);
  return fails;
}

let pass = 0, fail = 0;
const out = [];
console.log('\nPhase 3 golden set — ' + G.items.length + ' requests');
for (const item of G.items) {
  let fails;
  try { fails = runItem(item); } catch (e) { fails = ['threw: ' + e.message]; }
  const ok = !fails.length;
  if (ok) pass++; else fail++;
  out.push({ id: item.id, kind: item.kind, feature: item.feature || null, text: item.text || item.her || (item.steps || []).map((s) => s.text).join(' / '), pass: ok, fails });
  console.log('  ' + (ok ? 'ok  ' : 'FAIL') + ' ' + item.id + ' [' + item.kind + '] ' + (item.text || item.her || (item.steps || []).map((s) => s.text).join(' / ')) + (ok ? '' : '  -> ' + fails.join('; ')));
}
const byFeature = {};
for (const r of out) if (r.feature) { byFeature[r.feature] = byFeature[r.feature] || { pass: 0, fail: 0 }; byFeature[r.feature][r.pass ? 'pass' : 'fail']++; }
fs.writeFileSync(path.join(HERE, 'golden-results.json'), JSON.stringify({ total: out.length, pass, fail, byFeature, results: out }, null, 2));
console.log('\nGolden: ' + pass + '/' + out.length + ' passed' + (fail ? ' — ' + fail + ' FAILED' : ''));
console.log('By feature: ' + JSON.stringify(byFeature));
process.exitCode = fail ? 1 : 0;
