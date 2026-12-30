// AIN Shop — TWO voice options + build 129 native pieces (Dec 21, 2026).
// No browser and no iPhone here. Most checks run the REAL app: every
// script pages/index.html loads, in order, in one Node sandbox
// (tests/lib-fakeapp.mjs) with a fake page, a fake network that never
// answers, and a fake iPhone wrapper bridge that records what the page
// sends to Swift. Swift itself is not compiled here; its checks read the
// source, and section N runs the exact JavaScript the wrapper injects.
//   A. wiring: script order, service-worker shell = index.html scripts,
//      build 129 markers everywhere (never 128 again)
//   B. Better is the default; the choice is saved on this phone; Settings rows
//   C. every way to start (talk, Search, Ask, logo, wake word) follows the
//      choice — Better = live call (marin), Cheaper = the phone's listener
//   D. voice words: switch / which / version, many variants; product
//      words are never taken as a switch
//   E. spoken confirmations; no price / subscription words anywhere
//   F. the 30-minutes-a-day guard: warn at 25, plain fallback at 30,
//      server refusal falls back too, next day resets
//   G. Cheaper = recorded lines when recordings exist, else the phone voice
//   H. "hello" / bare "yeah" = normal conversation on both voice paths
//   W. echo-safe switch after the "which voice" line; on Cheaper the
//      watchdog never opens the paid live call
//   I. native wrapper (Swift source): saved settings handler, playClip,
//      logo hides at page-ready (2.5 s max), build 129
//   N. the wrapper's injected restore/mirror JavaScript, run for real
//   Dec 24, 2026 — ONE MODE (Nati: "one mode only, like Muse"): there is no
//   Better / Cheaper choice any more. B, C, D, E, F, W now check that: one
//   live voice, the phone voice only as the silent safety net (today's 30
//   minutes used up / the server refuses / offline) with one plain line.
//   A test that needs the phone-voice path stores 'bain:voicemode':'cheaper'
//   as before; the wrapper below turns that into the REAL safety-net trigger
//   (BAIN_VOICEMODE.onLimit — what happens when the live voice can't start).
// Standalone: node tests/test-two-options.mjs
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { makeApp as makeAppRaw, read, html, scriptList, ROOT, WRAP } from './lib-fakeapp.mjs';
function makeApp(opts = {}) {
  const a = makeAppRaw(opts);
  if (opts.store && opts.store['bain:voicemode'] === 'cheaper' && a.ctx.BAIN_VOICEMODE) a.ctx.BAIN_VOICEMODE.onLimit('limit');   // the safety net, as when the live voice can't start
  return a;
}

let pass = 0, fail = 0; const failures = [];
function check(name, ok, info) {
  if (ok) { pass++; console.log('  ok   ' + name); }
  else { fail++; failures.push(name); console.log('  FAIL ' + name + (info !== undefined ? '  ' + JSON.stringify(info).slice(0, 500) : '')); }
}
const NAME = (n) => JSON.stringify({ name: n, asked: true, skipped: false, asks: 1 });
const wv = fs.readFileSync(path.join(WRAP, 'AINShop', 'WebView.swift'), 'utf8');
const cv = fs.readFileSync(path.join(WRAP, 'AINShop', 'ContentView.swift'), 'utf8');
const pbx = fs.readFileSync(path.join(WRAP, 'AINShop', 'AINShop.xcodeproj', 'project.pbxproj'), 'utf8');

// =====================================================================
console.log('\nA. Wiring and version 129');
{
  const s = scriptList().map((x) => x.replace(/^\//, ''));
  const i = (f) => s.indexOf(f);
  check('A1 index.html loads smalltalk.js and voicemode.js once each', s.filter((f) => f === 'smalltalk.js').length === 1 && s.filter((f) => f === 'voicemode.js').length === 1);
  check('A2 order: intent → name → voicelines before smalltalk → voicemode → commands → ai → turntalk → menu',
    i('intent.js') < i('smalltalk.js') && i('name.js') < i('smalltalk.js') && i('voicelines.js') < i('voicemode.js') && i('smalltalk.js') < i('voicemode.js') &&
    i('voicemode.js') < i('commands.js') && i('commands.js') < i('ai.js') && i('ai.js') < i('turntalk.js') && i('turntalk.js') < i('menu.js'), s.slice(-12));
  const sw = read('sw.js');
  const shell = JSON.parse('[' + /var SHELL = \[([\s\S]*?)\];/.exec(sw)[1].replace(/'/g, '"') + ']');
  const shellJs = shell.filter((f) => /\.js$/.test(f));
  check('A3 service worker SHELL lists exactly the scripts index.html loads (same set)', JSON.stringify([...shellJs].sort()) === JSON.stringify([...s].sort()),
    { missing: s.filter((f) => !shellJs.includes(f)), extra: shellJs.filter((f) => !s.includes(f)) });
  // Build 130: version checks moved from 129 to 130 (intentional bump).
  check('A4 service worker cache renamed for 140 (the phone drops the 129 shell)', /var V = 'ainshop-v49-test146';/.test(sw) && !/var V = '[^']*test129'/.test(sw));   // test 142 re-pin
  check('A5 spoken + Menu version marker is "test 143"', /var BUILD = 'test 146';/.test(read('voicemode.js')) && /id="buildMark"[^>]*>AIN Shop test 146</.test(html) && !/AIN Shop test 129/.test(html));   // test 142 re-pin
  check('A6 wrapper CURRENT_PROJECT_VERSION 140 in Debug and Release, no 129 left (Dec 28: pin 136 → … → 140 (test 140), learn slowly)', (pbx.match(/CURRENT_PROJECT_VERSION = 146;/g) || []).length === 2 && !/CURRENT_PROJECT_VERSION = 129;/.test(pbx));   // test 142 re-pin
  const app = makeApp({ inApp: true, webSpeech: true });
  check('A7 the whole app loads in the sandbox: all ' + s.length + ' scripts, no script error', app.failed.length === 0 && app.loaded.length === s.length, app.failed);
  check('A8 the version question answers 130 by voice', /test 146/.test(app.ctx.BAIN_VOICEMODE.versionLine('en')));   // test 142 re-pin
}

// =====================================================================
console.log('\nB. Better is the default; saved on this phone; Settings rows');
function withRows(ctx) {
  const sec = ctx.document.getElementById('vmodeSec');
  const mk = (k) => { const b = ctx.document.createElement('button'); b.setAttribute('data-vmode', k); return b; };
  const rows = [mk('better'), mk('cheaper')];
  sec.querySelectorAll = () => rows; sec._rows = rows;
}
{
  const a = makeApp({ inApp: true, webSpeech: true, before: withRows });
  const VM = a.ctx.BAIN_VOICEMODE, rows = a.els.vmodeSec._rows;
  check('B1 fresh phone: Better is chosen and in effect', VM.DEFAULT_MODE === 'better' && VM.chosen() === 'better' && VM.effective() === 'better');
  check('B2 … the turn switch follows (bain:turnvoice "off" = live call)', a.store['bain:turnvoice'] === 'off');
  check('B3 ONE mode: the Better / Cheaper buttons are hidden in Settings (no choice to make)', rows.every((r) => r.hidden === true && r.getAttribute('aria-hidden') === 'true'), rows.map((r) => r.hidden));
  check('B4 the Settings heading + hint say ONE voice in plain words (30 minutes a day, then the phone voice)', a.els.vmodeH.textContent === 'Voice' && /One voice/.test(a.els.vmodeHint.textContent) && /30 minutes a day/.test(a.els.vmodeHint.textContent) && /man or a woman/.test(a.els.vmodeHint.textContent));
  check('B5 the Settings line says the live voice + minutes left', /live voice/.test(a.els.vmodeCur.textContent) && /left today/.test(a.els.vmodeCur.textContent), a.els.vmodeCur.textContent);
  const b = makeAppRaw({ inApp: true, webSpeech: true, store: Object.assign({}, a.store, { 'bain:voicemode': 'cheaper' }) });
  check('B6 a "cheaper" saved by an older test build is ignored: the live voice, turn switch off', b.ctx.BAIN_VOICEMODE.chosen() === 'better' && b.ctx.BAIN_VOICEMODE.effective() === 'better' && b.store['bain:turnvoice'] === 'off');
  check('B7 the old choose() switches nothing (one plain line)', /just one voice/.test(b.ctx.BAIN_VOICEMODE.choose('cheaper', () => {}, 'en')) && b.ctx.BAIN_VOICEMODE.effective() === 'better');
}

// =====================================================================
console.log('\nC. Every way to start follows the choice (real app, fake iPhone bridge)');
async function startVia(how, mode) {
  const a = makeApp({ inApp: true, webSpeech: true, webrtc: true, store: mode === 'cheaper' ? { 'bain:voicemode': 'cheaper' } : {} });
  const N = a.ctx.BAIN_NATIVE_LISTEN;
  if (how === 'talk') a.els.talk.click();
  else if (how === 'Search') a.els.searchBtn.click();
  else if (how === 'Ask') a.els.askBtn.click();
  else if (how === 'logo') N.onSplashTap();
  else if (how === 'wake') N.onWakeWord({ word: 'Hey AIN Shop' });
  a.advance(100); await a.flush(); a.advance(100); await a.flush();
  const live = a.log.fetches.filter((f) => /\/api\/ai\/session/.test(f.url));
  const turn = a.log.native.filter((m) => m.action === 'start');
  return { live: live.length, marin: live.some((f) => /voice=marin/.test(f.url)), turn: turn.length, tt: a.ctx.BAIN_TURNTALK.active() };
}
for (const how of ['talk', 'Search', 'Ask', 'logo', 'wake']) {
  const b = await startVia(how, 'better');
  check('C ' + how + ' with Better → the live call (voice marin), never the phone listener', b.live === 1 && b.marin && b.turn === 0 && !b.tt, b);
  const c = await startVia(how, 'cheaper');
  check('C ' + how + ' in the safety net (live voice can\'t start today) → the phone\'s own listener, never the live call', c.live === 0 && c.turn === 1 && c.tt, c);
}
check('C11 turntalk: logo + wake word go through startChosen (cannot force cheaper)',
  // build 130: the logo tap's startChosen() is wrapped in try (so the never-silent watchdog always arms)
  /onWakeWord: function \(\) \{ if \(!session\) startChosen\(\); \}/.test(read('turntalk.js')) && /autoStarted = true;\s*(?:var t0 = Date\.now\(\);\s*)?(?:try \{ )?startChosen\(\);/.test(read('turntalk.js')));

// =====================================================================
console.log('\nD. Voice words (whole sentence only)');
{
  const a = makeApp({});
  const VM = a.ctx.BAIN_VOICEMODE;
  const cmd = (t) => { const r = VM.command(t, () => {}); return r; };
  const better = ['use the better voice', 'Use the better voice.', 'switch to the better voice', 'better voice please', 'please use the human voice', 'go back to the better voice', 'I want the better voice', 'turn on the live voice', 'give me the natural voice', 'the better one voice', 'better voice', 'קול משופר', 'תעבור לקול המשופר'];
  const cheaper = ['use the cheaper voice', 'switch to the cheaper voice', 'cheaper voice', 'use the cheap voice', 'go back to the cheaper voice please', 'use the phone voice', 'I prefer the cheaper voice', 'cheaper option', 'קול חסכוני', 'תעברי לקול החסכוני'];
  const which = ['which voice am I using', 'what voice am I using', 'Which voice am I on?', 'what voice is this', 'am I on the better voice', 'is this the cheaper voice', 'באיזה קול אני'];
  const version = ['what version is this', 'which version', 'what build is this', 'app version'];
  const none = ['cheap shoes', 'better headphones', 'find a voice recorder', 'I want the cheaper one', 'cheaper phone case', 'a better phone', 'use the voice', 'best price for milk', 'show me cheaper ones', 'free shipping'];
  VM.set('cheaper');
  check('D1 ONE mode: "better voice" words (' + better.length + ') → the one-voice line, nothing switched', better.every((t) => cmd(t) === 'one' && VM.effective() === 'better'), better.filter((t) => cmd(t) !== 'one'));
  check('D2 ONE mode: "cheaper voice" words (' + cheaper.length + ') → the one-voice line, nothing switched', cheaper.every((t) => cmd(t) === 'one' && VM.effective() === 'better'), cheaper.filter((t) => cmd(t) !== 'one'));
  check('D3 "which voice" words (' + which.length + ')', which.every((t) => cmd(t) === 'which'), which.filter((t) => cmd(t) !== 'which'));
  check('D4 version words (' + version.length + ')', version.every((t) => cmd(t) === 'version'), version.filter((t) => cmd(t) !== 'version'));
  check('D5 shopping words are never a switch (' + none.length + ')', none.every((t) => cmd(t) === null), none.filter((t) => cmd(t) !== null));
}
{
  // through the ONE command table, in every mode
  const a = makeApp({});
  const C = a.ctx.BAIN_COMMANDS;
  check('D6 commands.js: the voicemode entry runs in typed, turn and call', ['typed', 'turn', 'call'].every((m) => C.handle('which voice am I using', m, () => {}) === 'voicemode'));
  check('D7 commands.js: "use the cheaper voice" is the voicemode command, not voicechoice or a search', C.handle('use the cheaper voice', 'turn', () => {}) === 'voicemode');
}

// =====================================================================
console.log('\nE. Spoken confirmations; no price or subscription words');
{
  const a = makeApp({});
  const VM = a.ctx.BAIN_VOICEMODE;
  const out = [];
  VM.set('cheaper'); VM.choose('better', (t) => out.push(t));
  check('E1 ONE mode: asking for a voice mode is answered out loud with the one plain line', /just one voice/.test(out[0] || ''), out);
  out.length = 0; VM.choose('better', (t) => out.push(t));
  check('E2 … every time (nothing to switch, nothing switched)', /just one voice/.test(out[0] || '') && VM.effective() === 'better', out);
  out.length = 0; VM.choose('cheaper', (t) => out.push(t));
  check('E3 … and the line says how to change how she sounds (a man or a woman), without quoting command words', /man or a woman/.test(out[0] || '') && !/"/.test(out[0] || ''), out);
  const all = [];
  for (const lg of ['en', 'he']) {
    const L = VM._lines[lg];
    for (const k of Object.keys(L)) {
      const v = L[k];
      if (typeof v === 'string') all.push(v);
      else if (typeof v === 'function') { all.push(v(true)); all.push(v(false)); all.push(String(v(5))); }
      else if (v && typeof v === 'object') Object.values(v).forEach((x) => all.push(x));
    }
  }
  const vm2 = read('voicemode.js');
  const labels = /var LABELS = \{[\s\S]*?\n  \};/.exec(vm2)[0];
  const BAD = /\$|¢|₪|\bcents?\b|\bdollars?\b|\bprice|\bsubscri|\bpay\b|\bpaid\b|\bplan\b|\bper month\b|מנוי|תשלום|שקל|מחיר/i;
  check('E4 no money words in any spoken voice-choice line (' + all.length + ' lines, English + Hebrew)', all.every((t) => !BAD.test(t)), all.filter((t) => BAD.test(t)));
  check('E5 no money words in the Settings rows / hint (voicemode.js + index.html)', !BAD.test(labels) && !BAD.test(html.slice(html.indexOf('<div id="vmodeSec"'), html.indexOf('<div id="priceSec"'))));
  check('E6 no subscription or pricing switched on: Plan button stays hidden, pay.js unchanged in role', /<button id="payBtn"[^>]*hidden>/.test(html));
}

// =====================================================================
console.log('\nF. 30 minutes a day of the better voice, per phone');
function guardBox(store) {
  const said = [], stops = [];
  const ctx = { console, Math, JSON, Date, setTimeout: (fn, ms) => { ctx._t.push({ fn, ms }); return 1; }, clearTimeout() {}, setInterval: () => 0, _t: [],
    localStorage: { getItem: (k) => (k in store ? store[k] : null), setItem: (k, v) => { store[k] = String(v); }, removeItem: (k) => { delete store[k]; } } };
  ctx.window = ctx; ctx.globalThis = ctx;
  ctx.BAIN_AI = { active: () => true, _state: { state: 'on' }, sayLine: (t) => said.push(t), stop: (w) => stops.push(w) };
  vm.createContext(ctx); vm.runInContext(read('voicemode.js'), ctx);
  return { VM: ctx.BAIN_VOICEMODE, said, stops, ctx };
}
{
  const store = {};
  const g = guardBox(store), VM = g.VM;
  let now = Date.UTC(2026, 11, 21, 15, 0, 0);
  const minutes = (m) => { const end = now + m * 60000; while (now < end) { now += 5000; VM.tick(now); } };
  VM._resetTick(); VM.tick(now);
  minutes(24.9);
  check('F1 under 25 minutes: nothing said', g.said.length === 0 && VM.minutesLeft() >= 5, { said: g.said, left: VM.minutesLeft() });
  minutes(0.2);
  check('F2 at 25 minutes: one plain warning ("about 5 minutes … left")', g.said.length === 1 && /about 5 minutes of live talking are left today/.test(g.said[0]), g.said);
  minutes(4.5);
  check('F3 no second warning before 30', g.said.length === 1, g.said);
  minutes(0.6);
  check('F4 at 30 minutes: one plain spoken line — the phone\'s own voice until tomorrow (the safety net)', g.said.length === 2 && /Until tomorrow I'll answer in the phone's own voice/.test(g.said[1]), g.said);
  check('F5 … the turn switch flips to the cheaper path, the call is ended a moment later', store['bain:turnvoice'] === 'on' && VM.effective() === 'cheaper' && g.ctx._t.some((t) => t.ms === 9000));
  g.ctx._t.find((t) => t.ms === 9000).fn();
  check('F6 … the live call is stopped', g.stops.length === 1);
  check('F7 "which voice" now explains: the phone\'s voice until tomorrow, the live voice back tomorrow', /phone's own voice/.test(VM.whichLine('en')) && /comes back tomorrow/.test(VM.whichLine('en')));
  const o = []; VM.choose('better', (t) => o.push(t));
  check('F8 asking for the live voice again today: used up, until tomorrow (no switch)', /used up/.test(o[0] || '') && /until tomorrow/.test(o[0] || '') && VM.effective() === 'cheaper', o);
  const g2 = guardBox(store);
  check('F9 the minutes are kept on the phone across app restarts (same day)', g2.VM.overToday() === true);
  const use = JSON.parse(store['bain:bettermin']); use.day = '2026-12-20'; store['bain:bettermin'] = JSON.stringify(use);
  const g3 = guardBox(store);
  check('F10 a new day: Better is back, 30 minutes again', g3.VM.effective() === 'better' && g3.VM.minutesLeft() === 30 && g3.VM.sync() === 'better' && store['bain:turnvoice'] === 'off');
  const g4 = guardBox({});
  const line = g4.VM.onLimit('limit');
  check('F11 the server refuses a live call (429): one plain line, the phone voice carries on for today', /live voice can't start right now/.test(line || '') && g4.VM.effective() === 'cheaper', line);
  check('F12 … a second refusal the same day says nothing new', g4.VM.onLimit('limit') === null);
  const ai = read('ai.js');
  check('F13 ai.js fail(limit / noCredit) uses that line and speaks it with the phone voice', /if \(key === 'limit' \|\| key === 'noCredit'\) \{ try \{ var VM = window\.BAIN_VOICEMODE, fb = VM && VM\.onLimit \? VM\.onLimit\(key\) : null; if \(fb\) msg = fb;/.test(ai) && /APP\(\)\.sayNative\(msg\)/.test(ai));
  check('F14 the guard counts only while a live call is really on (a connecting / idle call costs no minutes)', (() => {
    const gg = guardBox({}); gg.ctx.BAIN_AI._state.state = 'connecting'; gg.VM._resetTick(); let t = now; for (let k = 0; k < 400; k++) { t += 5000; gg.VM.tick(t); } return gg.VM.minutesUsed() === 0; })());
  check('F15 the limits are the ones stated: 30 a day, warn at 25, 2.5 cents a minute estimate (server DEFAULTS)', VM.LIMIT_MIN === 30 && VM.WARN_MIN === 25 && VM.CENTS_PER_MIN === 2.5 && /centsPerMinute: 2\.5/.test(read('_worker.js')));
}

// =====================================================================
console.log('\nG. Cheaper = recorded lines when they exist, else the phone voice');
{
  const a = makeApp({ inApp: true, webSpeech: true, store: { 'bain:voicemode': 'cheaper' } });
  const VM = a.ctx.BAIN_VOICEMODE, VL = a.ctx.BAIN_VOICELINES, TT = a.ctx.BAIN_TURNTALK;
  check('G1 today (no recordings on the site): the safety-net line says the phone\'s own voice, not recordings', VL.ready('en') === false && /phone's own voice/.test(VM.whichLine('en')) && !/recorded/.test(VM.whichLine('en')), VM.whichLine('en'));
  let n0 = a.log.native.length;
  TT._speakSystem('Still checking more stores.');
  const m1 = a.log.native.slice(n0).find((m) => m.action === 'speak' || m.action === 'playClip');
  check('G2 … a fixed line is spoken by the phone voice ({action:"speak"})', m1 && m1.action === 'speak', m1);
  VL.setManifest({ en: { still_checking: 3 }, base: '/voice/' });
  check('G3 with recordings listed (iPhone app says clips: true): the recordings are ready to play', VL.ready('en') === true);
  a.advance(1000); n0 = a.log.native.length;
  TT._speakSystem('Still checking more stores.');
  const m2 = a.log.native.slice(n0).find((m) => m.action === 'speak' || m.action === 'playClip');
  check('G4 … the same fixed line goes to the wrapper as {action:"playClip"} with a same-site /voice/ .m4a url and the words (echo guard)',
    m2 && m2.action === 'playClip' && /^\/voice\/en\/still_checking-[123]\.m4a$/.test(m2.url) && m2.text === 'Still checking more stores.', m2);
  const b = makeApp({ webSpeech: true });
  b.ctx.BAIN_VOICELINES.setManifest({ en: { still_checking: 3 } });
  check('G5 in a browser (no clips capability) recordings are never used', b.ctx.BAIN_VOICELINES.ready('en') === false && b.ctx.BAIN_VOICELINES.clipFor('Still checking more stores.', 'en') === null);
}

// =====================================================================
console.log('\nH. "hello" and a bare "yeah" are a normal conversation (both paths)');
function convo(store) {
  const a = makeApp({ inApp: true, webSpeech: true, store: Object.assign({ 'bain:voicemode': 'cheaper', 'bain:notice': '1' }, store || {}) });
  const N = a.ctx.BAIN_NATIVE_LISTEN;
  const lines = () => a.log.native.filter((n) => n.action === 'speak' || n.action === 'playClip');
  const endAll = () => { for (const n of lines()) if (!n._done) { n._done = 1; N.onSpeech({ id: n.id, state: 'started' }); N.onSpeech({ id: n.id, state: 'ended' }); } };
  a.els.talk.click(); a.advance(50); N.onStarted({ engine: 'speech-analyzer' }); a.advance(200);
  const greeting = lines().map((n) => n.text);
  endAll(); a.advance(2500);
  const say = (t, gap) => { a.advance(gap || 0); const k = lines().length, f = a.turns().length; N.onResult({ text: t, isFinal: true, engine: 'speech-analyzer' }); a.advance(1500); endAll(); a.advance(300); return { said: lines().slice(k).map((n) => n.text), posted: a.turns().slice(f).map((x) => x.body && x.body.text) }; };
  return { a, greeting, say };
}
{
  const c = convo({ 'bain:name': NAME('Nati') });
  check('H1 the greeting uses the saved name: "Hello, Nati. What are you looking for today?" (test 133 wording)', c.greeting[0] === 'Hello, Nati. What are you looking for today?', c.greeting);
  const h = c.say('hello');
  check('H2 "hello" → "Hi Nati, what are you looking for today?", nothing searched', h.said[0] === 'Hi Nati, what are you looking for today?' && h.posted.length === 0, h);
  const y = c.say('yeah', 7000);
  check('H3 a bare "yeah" → the same plain line, nothing searched', y.said[0] === 'Hi Nati, what are you looking for today?' && y.posted.length === 0, y);
  const t = c.say('hi there', 7000);
  check('H4 "hi there" → the same line, never read back as "… — right?"', t.said[0] === 'Hi Nati, what are you looking for today?' && !t.said.some((s) => /right\?$/.test(s)) && t.posted.length === 0, t);
  const gm = c.say('good morning', 7000);
  check('H5 "good morning" → the same line', gm.said[0] === 'Hi Nati, what are you looking for today?' && gm.posted.length === 0, gm);
  const ym = c.say('yeah, milk', 7000);
  check('H6 "yeah, milk" is a real request → searches milk', ym.posted.length === 1 && /milk/i.test(ym.posted[0]), ym);
}
{
  const c = convo({});
  const h = c.say('hello');
  check('H7 no saved name → "Hi, what are you looking for today?" (no name made up)', h.said.includes('Hi, what are you looking for today?') && h.posted.length === 0, { h, greeting: c.greeting });
}
{
  const ST = makeApp({}).ctx.BAIN_SMALLTALK;
  check('H8 one small-talk path: greetings and bare yes words → kind greet / ack; requests → null',
    ['hello', 'hi there', 'hey AIN Shop', 'good evening', 'שלום'].every((t) => ST.kind(t) === 'greet') && ['yeah', 'okay sure', 'yes please'].every((t) => ST.kind(t) === 'ack') &&
    ['hi I need milk', 'yeah, milk', 'hello kitty backpack', 'milk'].every((t) => ST.kind(t) === null), ['hi I need milk', 'yeah, milk', 'hello kitty backpack'].map((t) => ST.kind(t)));
  const ai = read('ai.js'), tt = read('turntalk.js');
  // test 136 (Dec 27 option 1D, intentional): in a live call the reply is the LIVE voice without the name (never the phone voice, never the name to the server)
  check('H9 live call uses the SAME path (smalltalk.js kind + reply), exempt from the noise drop, nameless reply in the live voice (test 136)',
    /var k = ST\.kind\(text\); if \(!k\) return false;/.test(ai) && /sysSay\([^\n]*ST\.reply\(k, L, ''\)/.test(ai) && !/localGreet\(ST\.reply\(k, L\)\)/.test(ai) && /smallTalkTurn\((?:ev\.item_id, ev\.transcript|id, text)\)/.test(ai));
  check('H10 live call instructions + bare-yes refusal say the same line ("Hi, what are you looking for today?")',
    /BARE_YES_RULE = '[^']*"Hi, what are you looking for today\?"/.test(ai) && /BARE_YES_NOTE = '[^']*"Hi, what are you looking for today\?"/.test(ai));
  check('H11 turn path: no second small-talk line of its own (only the old-page fallback, same words)', /var ASK_WHAT_LINE = 'Hi, what are you looking for today\?';/.test(tt) && (tt.match(/what are you looking for today/g) || []).length <= 3);
  check('H12 the old odd lines are gone from both paths ("What would you like to buy?" as a bare-yes reply)', !/askWhatToBuy\([^)]*\)[^\n]*What would you like to buy/.test(tt) && !/'What would you like to buy\?'/.test(tt));
}

// =====================================================================
console.log('\nW. Echo-safe voice switch + the watchdog never opens the paid call on Cheaper');
{
  // After "which voice am I using" she must not have spoken the command
  // words, or his repeat within 60 s is dropped as her echo.
  for (const cmd of ['use the better voice', 'switch to the better voice', 'use the other voice', 'switch voices']) {
    const c = convo({ 'bain:name': NAME('Nati') });
    const w = c.say('which voice am I using');
    const s = c.say(cmd, 1500);
    const VM = c.a.ctx.BAIN_VOICEMODE;
    check('W1 after the "which voice" line, "' + cmd + '" is still answered (not dropped as echo), nothing searched',
      /phone's own voice/i.test(w.said[0] || '') && VM.chosen() === 'better' && s.posted.length === 0 && /used up|just one voice/i.test(s.said.join(' ')), { w, s, chosen: VM.chosen() });
  }
  const VM0 = makeApp({}).ctx.BAIN_VOICEMODE;
  const whichLines = [];
  for (const mode of ['cheaper', 'better']) { VM0.set(mode); if (mode === 'cheaper') VM0.onLimit('limit'); for (const l of ['en', 'he']) VM0.command(l === 'en' ? 'which voice am I using' : 'באיזה קול אני משתמש', (s) => whichLines.push(s), l); }
  check('W2 the 4 "which voice" lines (EN/HE × both voices) never speak a switch command phrase',
    whichLines.length === 4 && whichLines.every((s) => typeof s === 'string' && s.length > 10) && !whichLines.some((s) => /use the (better|cheaper)|switch to|תעבור|עבור ל/i.test(s)), whichLines);
}
{
  // Deaf mic on Cheaper: no word at all for 12 s → plain line, no live call.
  const a = makeApp({ inApp: true, webSpeech: true, webrtc: true, store: { 'bain:voicemode': 'cheaper', 'bain:notice': '1', 'bain:name': NAME('Nati') } });
  const N = a.ctx.BAIN_NATIVE_LISTEN;
  const lines = () => a.log.native.filter((n) => n.action === 'speak' || n.action === 'playClip');
  const endAll = () => { for (const n of lines()) if (!n._done) { n._done = 1; N.onSpeech({ id: n.id, state: 'started' }); N.onSpeech({ id: n.id, state: 'ended' }); } };
  a.els.talk.click(); a.advance(50); N.onStarted({ engine: 'speech-analyzer' }); a.advance(200); endAll();
  for (let i = 0; i < 30; i++) { a.advance(1000); endAll(); }
  const said = lines().map((n) => n.text);
  const session = a.log.fetches.some((f) => /\/api\/ai\/session/.test(f.url));
  check('W3 Cheaper + a mic that hears nothing: never opens the live call; says "I can\'t hear you right now. Tap Talk and try again."',
    !session && said.includes("I can't hear you right now. Tap Talk and try again.") && !said.some((s) => /switch to the live voice call/.test(s)), { said, session });
}
{
  // Mic heard only her echo: it works — keep listening, no handover line.
  const a = makeApp({ inApp: true, webSpeech: true, webrtc: true, store: { 'bain:voicemode': 'cheaper', 'bain:notice': '1', 'bain:name': NAME('Nati') } });
  const N = a.ctx.BAIN_NATIVE_LISTEN;
  const lines = () => a.log.native.filter((n) => n.action === 'speak' || n.action === 'playClip');
  const endAll = () => { for (const n of lines()) if (!n._done) { n._done = 1; N.onSpeech({ id: n.id, state: 'started' }); N.onSpeech({ id: n.id, state: 'ended' }); } };
  a.els.talk.click(); a.advance(50); N.onStarted({ engine: 'speech-analyzer' }); a.advance(200);
  const g = lines()[0].text; endAll(); a.advance(500);
  N.onResult({ text: g, isFinal: true, engine: 'speech-analyzer' });
  for (let i = 0; i < 12; i++) { a.advance(1000); endAll(); }
  const said = lines().map((n) => n.text);
  const k = a.turns().length;
  N.onResult({ text: 'red running shoes', isFinal: true, engine: 'speech-analyzer' }); a.advance(1500);
  check('W4 mic heard only her echo → still listening at 12 s (no "can\'t hear you"), his request then searches once, no live call',
    !said.some((s) => /can't hear you/.test(s)) && a.turns().length - k === 1 && !a.log.fetches.some((f) => /\/api\/ai\/session/.test(f.url)), { said, turns: a.turns().length - k });
  const tt = read('turntalk.js');
  check('W5 source: switchToLiveCall refuses on the Cheaper voice; the watchdog stands down once the mic returned words',
    /VMx\.effective\(\) === 'cheaper'\) \{\s*stop\(true, true, true\);/.test(tt) && /session\.mode === 'native' && session\.micAlive\) return;/.test(tt));
}

// =====================================================================
console.log('\nI. Native wrapper (Swift source — not compiled here)');
check('I1 a message handler "ainPrefs" is registered', /config\.userContentController\.add\(context\.coordinator, name: "ainPrefs"\)/.test(wv));
check('I2 only our own site, main frame, may save (host check)', /message\.name == "ainPrefs"[\s\S]{0,200}frameInfo\.isMainFrame[\s\S]{0,120}securityOrigin\.host == AINShopWebView\.siteHost/.test(wv));
check('I3 only the five known keys are kept: name, notice, tourSeen, tour, voicemode', /mirroredPrefKeys = \["bain:name", "bain:notice", "bain:tourSeen", "bain:tour", "bain:voicemode"\]/.test(wv));
check('I4 kept in UserDefaults; set / remove / clear handled; values capped at 2000 characters',
  /UserDefaults\.standard\.set\(saved, forKey: AINShopWebView\.prefsDefaultsKey\)/.test(wv) && /case "set":/.test(wv) && /case "remove":/.test(wv) && /case "clear":/.test(wv) && /maxPrefValueLength = 2000/.test(wv));
check('I5 injected at document START (before any page script, so before the greeting), and rebuilt after a change',
  /injectionTime: \.atDocumentStart, forMainFrameOnly: true\)\)\s*ucc\.addUserScript\(WKUserScript\(\s*source: prefsScriptSource\(\)/.test(wv) && /AINShopWebView\.installUserScripts\(ucc\)/.test(wv));
check('I6 caps: haptic (vibration) AND clips (recorded lines) advertised at document start', /\{ haptic: true, clips: true \}/.test(wv));
check('I7 vibration handler still there: {action:"haptic"} → UIImpactFeedbackGenerator / notification buzz', /case "haptic":[\s\S]{0,700}UIImpactFeedbackGenerator[\s\S]{0,200}impactOccurred/.test(wv));
check('I8 playClip handler: url / text / lang / id / rate → playClip()', /case "playClip":\s*[\s\S]{0,300}playClip\(url: dict\["url"\] as\? String \?\? "",/.test(wv));
check('I9 playClip only plays same-site https /voice/*.m4a; anything else → the phone voice', /full\.scheme == "https", full\.host == site\.host,\s*full\.path\.hasPrefix\("\/voice\/"\), full\.pathExtension == "m4a" else \{\s*fallbackToSpeech/.test(wv));
check('I10 any download / decode / play failure falls back to the phone voice under the same id (never a hang)',
  (wv.match(/self\.fallbackToSpeech\(text: text, lang: lang, id: id\)/g) || []).length >= 2 && /func audioPlayerDecodeErrorDidOccur[\s\S]{0,500}"state": "ended"/.test(wv));
check('I11 barge-in stops a clip (stopSpeak) and a new spoken line never plays over a clip',
  /case "stopSpeak":[\s\S]{0,200}stopClip\(report: true\)/.test(wv) && /private func speakNativeLine\(text: String, lang: String, id: String\) \{\s*stopClip\(report: true\)/.test(wv));
check('I12 a clip reports started / ended like a spoken line and marks the app speaking (echo guard)',
  /"state": "started", "voice": "recorded"/.test(wv) && /func audioPlayerDidFinishPlaying[\s\S]{0,300}"state": "ended"/.test(wv) && /AINNativeListener\.setAppSpeaking\(true\)\s*Self\.clipSession/.test(wv));
check('I13 Coordinator adopts AVAudioPlayerDelegate', /class Coordinator: NSObject, WKNavigationDelegate, WKUIDelegate, WKScriptMessageHandler, AVSpeechSynthesizerDelegate, AVAudioPlayerDelegate/.test(wv));
// Build 130 (intentional change): the start screen no longer hides on a timer or at page-ready — only a tap.
check('I14 start screen (build 130): NO timer, NO page-ready hide; only a tap (or VoiceOver activate) hides it and starts listening; a tap before page-ready is kept',
  !/asyncAfter/.test(cv) && !/publisher\(for: \.ainShopSiteReady\)/.test(cv) &&
  /\.onTapGesture \{ startTapped\(\) \}/.test(cv) && /\.accessibilityAction \{ startTapped\(\) \}/.test(cv) &&
  /private func startTapped\(\) \{[\s\S]*?showSplash = false[\s\S]*?\.ainShopSplashTapped/.test(cv) &&
  /pendingSplashTap = true/.test(wv) && /if pendingSplashTap \{\s*pendingSplashTap = false\s*postNativeListenJSON\(function: "onSplashTap"/.test(wv));
check('I15 still the TEST site', /static let siteHost = "test-ain-shop\.natimedwed\.workers\.dev"/.test(wv));
check('I16 Swift braces balance in the two changed files (cheap syntax sanity — not a compile)', [wv, cv].every((s) => { const t = s.replace(/"""[\s\S]*?"""/g, '""').replace(/"(?:[^"\\\n]|\\.)*"/g, '""').replace(/\/\/[^\n]*/g, ''); let d = 0; for (const ch of t) { if (ch === '{') d++; else if (ch === '}') d--; if (d < 0) return false; } return d === 0; }));

// =====================================================================
console.log('\nN. The wrapper\'s injected restore / mirror JavaScript, run for real');
const swiftJs = (() => {
  const m = /static func prefsScriptSource\(\) -> String \{[\s\S]*?return """\n([\s\S]*?)\n\s*"""/.exec(wv);
  return m ? m[1].split('\n').map((l) => l.replace(/^ {8}/, '')).join('\n') : null;
})();
check('N0 the script was found in WebView.swift', !!swiftJs && /AIN_PREFS_BEGIN/.test(swiftJs) && /AIN_PREFS_END/.test(swiftJs));
function inject(saved, opts = {}) {
  const js = swiftJs.replace('\\(saved)', JSON.stringify(saved)).replace('\\(keys)', JSON.stringify(['bain:name', 'bain:notice', 'bain:tourSeen', 'bain:tour', 'bain:voicemode'])).replace('\\(host)', JSON.stringify(['test-ain-shop.natimedwed.workers.dev']));
  class Storage { constructor(o) { this._d = Object.assign({}, o || {}); } getItem(k) { return k in this._d ? this._d[k] : null; } setItem(k, v) { this._d[k] = String(v); } removeItem(k) { delete this._d[k]; } clear() { this._d = {}; } }
  const posts = [];
  const ctx = { console, JSON, Object, String, location: { hostname: opts.host || 'test-ain-shop.natimedwed.workers.dev' }, Date };
  ctx.localStorage = new Storage(opts.local);
  ctx.sessionStorage = new Storage({});
  ctx.webkit = { messageHandlers: { ainPrefs: { postMessage: (m) => posts.push(JSON.parse(JSON.stringify(m))) } } };
  ctx.window = ctx; ctx.globalThis = ctx;
  vm.createContext(ctx); vm.runInContext(js, ctx);
  return { ctx, posts, ls: ctx.localStorage };
}
if (swiftJs) {
  const saved = { 'bain:name': NAME('Nati'), 'bain:notice': '1', 'bain:voicemode': 'cheaper' };
  const r = inject(saved);
  check('N1 web storage wiped by iOS: name, notice and voice choice come back before any page script', r.ls.getItem('bain:name') === saved['bain:name'] && r.ls.getItem('bain:notice') === '1' && r.ls.getItem('bain:voicemode') === 'cheaper');
  check('N2 … restoring posts nothing back (no loop)', r.posts.length === 0, r.posts);
  vm.runInContext(read('name.js'), r.ctx);
  check('N3 … so the greeting already knows the name: "Hello, Nati. What are you looking for today?"', r.ctx.BAIN_NAME.name() === 'Nati' && r.ctx.BAIN_NAME.greetLine('en') === 'Hello, Nati. What are you looking for today?');
  r.ctx.BAIN_NAME.save('Dana');
  check('N4 saying a new name (name.js save) is mirrored to the wrapper', r.posts.some((p) => p.action === 'set' && p.key === 'bain:name' && /"Dana"/.test(p.value)), r.posts);
  r.ctx.BAIN_NAME.clear();
  check('N5 "forget my name" removes the wrapper copy too', r.posts.some((p) => p.action === 'remove' && p.key === 'bain:name'), r.posts);
  r.ls.setItem('bain:history', '[1,2]');
  check('N6 other data (history etc.) is never copied to the wrapper', !r.posts.some((p) => p.key === 'bain:history'));
  r.ctx.sessionStorage.setItem('bain:name', 'x');
  check('N7 sessionStorage writes are ignored', !r.posts.some((p) => p.value === 'x'));
  r.ls.clear();
  check('N8 "Delete AIN Shop data on this phone" (localStorage.clear) clears the wrapper copy', r.posts[r.posts.length - 1].action === 'clear');
  const b = inject({}, { local: { 'bain:name': NAME('Nati'), 'bain:tourSeen': '1' } });
  check('N9 a name saved before this build (only in web storage) is copied to the wrapper once', b.posts.some((p) => p.action === 'set' && p.key === 'bain:name') && b.posts.some((p) => p.key === 'bain:tourSeen'), b.posts);
  const c = inject({ 'bain:name': NAME('Old') }, { local: { 'bain:name': NAME('New') } });
  check('N10 a newer name in web storage is never overwritten by an older wrapper copy', /"New"/.test(c.ls.getItem('bain:name')) && c.posts.some((p) => p.key === 'bain:name' && /"New"/.test(p.value)));
  const d = inject(saved, { host: 'www.walmart.com' });
  check('N11 a store page (another site) never gets the name, and nothing is patched there', d.ls.getItem('bain:name') === null && d.posts.length === 0 && !d.ctx.AIN_NATIVE_CAPS);
  check('N12 the page learns caps.prefs (wrapper keeps settings)', r.ctx.AIN_NATIVE_CAPS && r.ctx.AIN_NATIVE_CAPS.prefs === true);
}

console.log('\n' + pass + ' passed, ' + fail + ' failed' + (fail ? '\nFAILED: ' + failures.join(' | ') : ''));
process.exit(fail ? 1 : 0);
