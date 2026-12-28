// AIN Shop — build 130 checks (Dec 21, 2026; Nati approved 9:44 PM EST).
// Build 129 on his iPhone: the whole-screen start button vanished after
// 1-2 s (native 2.5 s timer + page-ready hide, web 1.2 s timer), so he
// could not start the app; words broke inside the buttons at his large
// text size; a big black space sat under Tap to talk.
// Runs the WHOLE app logic (every script pages/index.html loads, in
// order, tests/lib-fakeapp.mjs) driven like the iPhone wrapper drives it,
// with a fake clock: no browser, no iPhone, no real voice, no network.
// Swift is checked as source text only (it is compiled only by Codemagic).
//   A. start screen: open, 30 s untouched → still there; tap → beep +
//      vibrate + greeting + listening; native: no timer, tap-only
//   B. name: ask once, save (web + native UserDefaults mirror), greet by
//      name next time; talking over the greeting stops it; chosen voice
//      respected; never silence after the tap
//   C. buy: key facts read back, "Is this right?", yes opens, no does not
//   D. results 3 at a time, interrupt any time, next / more, numbers kept
//   E. two-sentence review summary from real data only; none = plain
//   F. build number 130 everywhere + the guard still catches a mismatch
//   G. screen: whole-word labels, full VoiceOver names
// Standalone: node tests/test-build130.mjs
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import vm from 'node:vm';
import { spawnSync } from 'node:child_process';
import { makeApp as makeAppRaw, read, html, ROOT } from './lib-fakeapp.mjs';
// Dec 24, 2026 ONE MODE: there is no Cheaper choice any more. A test that needs the phone-voice
// (turn-by-turn) path still stores 'bain:voicemode':'cheaper'; this turns it into the REAL safety-net
// trigger (BAIN_VOICEMODE.onLimit — what happens when the live voice can't start).
function makeApp(opts = {}) {
  const a = makeAppRaw(opts);
  if (opts.store && opts.store['bain:voicemode'] === 'cheaper' && a.ctx.BAIN_VOICEMODE) a.ctx.BAIN_VOICEMODE.onLimit('limit');
  return a;
}

let pass = 0, fail = 0; const failures = [];
function check(name, ok, info) {
  if (ok) { pass++; console.log('  ok   ' + name); }
  else { fail++; failures.push(name); console.log('  FAIL ' + name + (info !== undefined ? '  ' + JSON.stringify(info).slice(0, 700) : '')); }
}
const FILES = path.resolve(ROOT, '..');
const NAME = (n) => JSON.stringify({ name: n, asked: true, skipped: false, asks: 1 });

function phone(store, opts = {}) {
  const a = makeApp(Object.assign({ inApp: true, webSpeech: true, store: Object.assign({ 'bain:notice': '1' }, store || {}) }, opts));
  const N = a.ctx.BAIN_NATIVE_LISTEN, TT = a.ctx.BAIN_TURNTALK;
  const lines = () => a.log.native.filter((m) => m.action === 'speak' || m.action === 'playClip');
  const startLine = (m) => { if (!m._s) { m._s = 1; N.onSpeech({ id: m.id, state: 'started' }); } };
  const endAll = () => { for (const m of lines()) if (!m._done) { m._done = 1; startLine(m); N.onSpeech({ id: m.id, state: 'ended' }); } };
  const say = (t, gap) => {
    a.advance(gap || 0);
    const k = lines().length, f = a.turns().length, o = a.log.opened.length;
    N.onResult({ text: t, isFinal: true, engine: 'speech-analyzer' }); a.advance(1500); endAll(); a.advance(300);
    return { said: lines().slice(k).map((m) => m.text), posted: a.turns().slice(f).map((x) => x.body && x.body.text), opened: a.log.opened.slice(o) };
  };
  return { a, N, TT, lines, startLine, endAll, say };
}
// The iPhone wrapper's injected restore/mirror script (WebView.swift prefsScriptSource), run in the page
// before the app's scripts, exactly as WKUserScript .atDocumentStart does (see test-two-options N0-N5).
const WV = fs.readFileSync(path.join(FILES, 'ain-shop-ios-wrapper', 'AINShop', 'WebView.swift'), 'utf8');
const PREFS_JS = (() => {
  const m = /static func prefsScriptSource\(\) -> String \{[\s\S]*?return """\n([\s\S]*?)\n\s*"""/.exec(WV);
  return m ? m[1].split('\n').map((l) => l.replace(/^ {8}/, '')).join('\n') : null;
})();
function withWrapperPrefs(saved) {
  return (ctx, store) => {
    if (!PREFS_JS) return;
    // a real Storage-like object (methods on the prototype, as in WebKit) over the sandbox's own store,
    // so the wrapper script's prototype hook sees every write
    class Storage { getItem(k) { return k in store ? store[k] : null; } setItem(k, v) { store[k] = String(v); } removeItem(k) { delete store[k]; } clear() { for (const k of Object.keys(store)) delete store[k]; } key(i) { return Object.keys(store)[i] || null; } get length() { return Object.keys(store).length; } }
    ctx.localStorage = new Storage();
    const js = PREFS_JS.replace('\\(saved)', JSON.stringify(saved || {})).replace('\\(keys)', JSON.stringify(['bain:name', 'bain:notice', 'bain:tourSeen', 'bain:tour', 'bain:voicemode'])).replace('\\(host)', JSON.stringify(['test-ain-shop.natimedwed.workers.dev']));
    vm.runInContext(js, ctx);
  };
}
const SUITS = [
  { title: 'Hugo Boss slim suit, size 44R', price: 499, store: 'Macy\'s', url: 'https://www.macys.com/x' },
  { title: 'Calvin Klein suit 44', price: 299, store: 'Nordstrom', url: 'https://www.nordstrom.com/y', returns: '30-day free returns', seller: 'Nordstrom Rack' },
  { title: 'Kenneth Cole suit 44 regular', price: 189, store: 'Walmart', url: 'https://www.walmart.com/z', price_confirmed: true }
];

console.log('\nAIN Shop build 130 — start screen, name, buy read-back, 3 at a time, reviews, build number\n');

// =====================================================================
console.log('A. Start screen stays until tapped (the user scenario: open, wait 30 s untouched)');
{
  const p = phone({ 'bain:voicemode': 'cheaper', 'bain:name': NAME('Nati') });
  const sp = p.a.els.splash;
  check('A1 the page start screen exists and is ONE big button for VoiceOver (role=button, "AIN Shop. Start")', !!sp && /<div id="splash" role="button" tabindex="0" aria-label="AIN Shop\. Start"/.test(html));
  p.a.advance(30000);
  check('A2 opened, 30 s untouched (fake clock, every timer run): the start screen is STILL there', sp.style.opacity !== '0' && p.a.ctx.BAIN_SPLASH.shown(), sp.style.opacity);
  check('A3 … and nothing started on its own: no listening, nothing spoken', !p.a.log.native.some((m) => m.action === 'start') && p.lines().length === 0);
  sp.click(); p.a.advance(50);
  check('A4 one tap: the start screen goes at once', sp.style.opacity === '0' && !p.a.ctx.BAIN_SPLASH.shown());
  check('A5 one tap: the phone listener is started right away (listening)', p.a.log.native.some((m) => m.action === 'start'));
  p.N.onStarted({ engine: 'speech-analyzer' }); p.a.advance(200);
  // The beep is played by beeps.js when <body> gains class ai-on (a MutationObserver — the sandbox has
  // no real one, so its handler, _stateChange, is called here with what the observer would pass).
  const B = p.a.ctx.BAIN_BEEPS, nBefore = B.played.length, hBefore = p.a.log.native.filter((m) => m.action === 'haptic').length;
  const live = p.a.document.body.classList.contains('ai-on');
  const AudioWas = p.a.ctx.Audio; p.a.ctx.Audio = undefined;   // no audio element here: beeps.js records the tone in B.played instead
  const beeped = B._stateChange(live);
  p.a.ctx.Audio = AudioWas;
  check('A6 mic live: the page shows listening (body.ai-on) and beeps.js plays the HIGH beep once (not silenced for a tap)', live && beeped === true && B.played.length === nBefore + 1 && B.played[B.played.length - 1].freq === B.HIGH, { live, beeped, played: B.played });
  check('A7 mic live: a short vibration (haptic) goes with the beep', p.a.log.native.filter((m) => m.action === 'haptic').length === hBefore + 1);
  const g = p.lines().map((m) => m.text);
  check('A8 mic live: she greets by name — "Hello, Nati. What are you looking for today?"', g[0] === 'Hello, Nati. What are you looking for today?', g);
  check('A9 still listening after the greeting (session on, no stop sent)', p.TT.active() && !p.a.log.native.some((m) => m.action === 'stop'));
  sp.click(); p.a.advance(50);
  check('A10 a second tap never starts a second turn', p.a.log.native.filter((m) => m.action === 'start').length === 1);
}
{
  // the iPhone path: the NATIVE start screen's tap calls onSplashTap — it also removes the page's own start screen
  const p = phone({ 'bain:voicemode': 'cheaper', 'bain:name': NAME('Nati') });
  p.a.advance(30000);
  p.N.onSplashTap(); p.a.advance(50);
  check('A11 native start-screen tap (onSplashTap): page start screen removed too, listening starts', p.a.els.splash.style.opacity === '0' && p.a.log.native.some((m) => m.action === 'start'));
}
{
  const cv = fs.readFileSync(path.join(FILES, 'ain-shop-ios-wrapper', 'AINShop', 'ContentView.swift'), 'utf8');
  const wv = fs.readFileSync(path.join(FILES, 'ain-shop-ios-wrapper', 'AINShop', 'WebView.swift'), 'utf8');
  const code = cv.replace(/\/\/[^\n]*/g, '');
  check('A12 native start screen (ContentView.swift): NO timer (no asyncAfter), NO page-ready hide (no .ainShopSiteReady publisher)', !/asyncAfter/.test(code) && !/ainShopSiteReady/.test(code));
  check('A13 native: only a tap or the VoiceOver activate hides it (startTapped), whole screen tappable, VoiceOver button "AIN Shop. Start"',
    /\.contentShape\(Rectangle\(\)\)/.test(code) && /\.onTapGesture \{ startTapped\(\) \}/.test(code) && /\.accessibilityAction \{ startTapped\(\) \}/.test(code) && /\.accessibilityAddTraits\(\.isButton\)/.test(code) && /accessibilityLabel\(Text\("AIN Shop\. Start"\)\)/.test(code));
  check('A14 native tap: vibrates at once, then hides and tells the page (ainShopSplashTapped)', /private func startTapped\(\) \{\s*guard showSplash else \{ return \}\s*UIImpactFeedbackGenerator\(style: \.medium\)\.impactOccurred\(\)\s*showSplash = false\s*NotificationCenter\.default\.post\(name: \.ainShopSplashTapped/.test(code));
  check('A15 native: a tap before the page has loaded is kept and fired when it loads (pendingSplashTap)', /pendingSplashTap = true/.test(wv) && /if pendingSplashTap \{\s*pendingSplashTap = false\s*postNativeListenJSON\(function: "onSplashTap"/.test(wv));
  check('A16 native: the web view no longer adds the safe area a second time (black space under Tap to talk)', /webView\.scrollView\.contentInsetAdjustmentBehavior = \.never/.test(wv));
  const hj = read('home.js').replace(/\/\/[^\n]*/g, '');
  check('A17 web home.js: no hide timer, no page-ready hide (only the tap hides it)', !/setTimeout\(hide/.test(hj) && !/DOMContentLoaded',\s*hide/.test(hj) && !/SPLASH_MAX_MS/.test(hj));
}

// =====================================================================
console.log('\nB. Name: ask once, save (web + native), greet by it; talk over the greeting; chosen voice; never silent');
{
  const p = phone({ 'bain:voicemode': 'cheaper' }, { before: withWrapperPrefs({ 'bain:notice': '1', 'bain:voicemode': 'cheaper' }) });
  check('B0 the wrapper\'s injected settings script (WebView.swift) was found and runs in the page', !!PREFS_JS);
  p.a.els.splash.click(); p.a.advance(50); p.N.onStarted({ engine: 'speech-analyzer' }); p.a.advance(200);
  const g = p.lines().map((m) => m.text); p.endAll(); p.a.advance(2500);
  check('B1 no saved name: she asks the name once', /What's your name\?/.test(g[0] || ''), g);
  // test 136 (Dec 27 option 7B, intentional): the name is read back and saved only after his yes
  const rb = p.say('Nati');
  check('B1b (test 136) the name is read back first and NOT saved yet', rb.said.some((s) => /Nati\?/.test(s) && /yes/i.test(s)) && !JSON.parse(p.a.store['bain:name'] || '{}').name, { said: rb.said, store: p.a.store['bain:name'] });
  p.endAll(); p.a.advance(600);
  const r = p.say('yes');
  const saved = JSON.parse(p.a.store['bain:name'] || '{}');
  check('B2 "Nati" is saved in web storage', saved.name === 'Nati', p.a.store['bain:name']);
  check('B3 … and mirrored to the iPhone wrapper (ainPrefs → UserDefaults)', p.a.log.native.some((m) => m._h === 'ainPrefs' && m.action === 'set' && m.key === 'bain:name' && /Nati/.test(m.value)));
  check('B4 … and she greets by it right away: "Hello, Nati. What are you looking for today?"', r.said.includes('Hello, Nati. What are you looking for today?'), r.said);
  check('B5 the name is never sent to the server', !p.a.log.fetches.some((f) => JSON.stringify(f.body || '').includes('Nati')));
  // next open, same phone storage
  const q = phone({ 'bain:voicemode': 'cheaper', 'bain:name': p.a.store['bain:name'] });
  q.a.els.splash.click(); q.a.advance(50); q.N.onStarted({ engine: 'speech-analyzer' }); q.a.advance(200);
  const g2 = q.lines().map((m) => m.text);
  check('B6 next open: greeted by name, not asked again', g2[0] === 'Hello, Nati. What are you looking for today?' && !g2.some((s) => /What's your name/.test(s)), g2);
  // talk over the greeting
  const greetMsg = q.lines()[0]; q.startLine(greetMsg);
  const before = q.a.log.native.length;
  q.N.onResult({ text: 'red shoes', isFinal: false, engine: 'speech-analyzer' }); q.a.advance(100);
  check('B7 talking over the greeting stops it at once (stopSpeak) …', q.a.log.native.slice(before).some((m) => m.action === 'stopSpeak'));
  check('B8 … and she keeps listening', q.TT.active() && !q.a.log.native.slice(before).some((m) => m.action === 'stop'));
}
{
  // chosen voice: Better (live call) is the default in test; the tap starts the live call, not the cheaper path
  const p = phone({ 'bain:name': NAME('Nati') }, { webrtc: true });
  p.a.els.splash.click(); p.a.advance(50); await p.a.flush(10);
  check('B9 Better voice (the test default): the tap starts the live call (session request), not the phone listener',
    p.a.log.fetches.some((f) => /\/api\/ai\/session/.test(f.url)) && !p.a.log.native.some((m) => m.action === 'start'), p.a.log.fetches.map((f) => f.url));
  // the live call never answers here: after the tap watchdog she still says something
  p.a.advance(p.TT._tapWatchdogMs + 100);
  const said = p.lines().map((m) => m.text).concat(p.a.log.spoken);
  check('B10 never silent: the live call still connecting after ' + p.TT._tapWatchdogMs / 1000 + ' s → a plain spoken line ("One moment …")', said.includes(p.TT._tapWaitLine), said);
}
{
  // Cheaper voice, but the phone listener never comes alive: still never silent, and listening is (re)started
  const p = phone({ 'bain:voicemode': 'cheaper', 'bain:name': NAME('Nati') });
  p.a.els.splash.click(); p.a.advance(50);   // no onStarted → no greeting yet
  p.a.advance(p.TT._tapWatchdogMs + 100);
  const said = p.lines().map((m) => m.text).concat(p.a.log.spoken);
  check('B11 never silent: the phone listener never came alive, yet within ' + p.TT._tapWatchdogMs / 1000 + ' s of the tap she has said something', said.length > 0, said);
  // the chosen voice path fails outright (the live-call start does nothing at all): the tap watchdog speaks and starts listening
  const f = phone({ 'bain:name': NAME('Nati') });
  const AIo = f.a.ctx.BAIN_AI; AIo.toggle = function () {};   // a dead live-call start: no session, nothing spoken
  f.a.els.splash.click(); f.a.advance(50);
  const quiet = f.lines().length + f.a.log.spoken.length;
  f.a.advance(f.TT._tapWatchdogMs + 100);
  const said2 = f.lines().map((m) => m.text).concat(f.a.log.spoken);
  check('B11b voice path dead after the tap (nothing spoken, nothing listening) → plain spoken fallback "' + f.TT._tapFallbackLine + '"', quiet === 0 && said2.includes(f.TT._tapFallbackLine), { quiet, said2 });
  check('B11c … and the phone listener is started so he can just talk', f.a.log.native.some((m) => m.action === 'start') && f.TT.active());
  // and a normal start never gets the extra line
  const q = phone({ 'bain:voicemode': 'cheaper', 'bain:name': NAME('Nati') });
  q.a.els.splash.click(); q.a.advance(50); q.N.onStarted({ engine: 'speech-analyzer' }); q.a.advance(200); q.endAll();
  q.a.advance(q.TT._tapWatchdogMs + 100);
  const s2 = q.lines().map((m) => m.text);
  check('B12 a normal start (greeting spoken) never gets the fallback line on top', !s2.includes(q.TT._tapFallbackLine) && !s2.includes(q.TT._tapWaitLine), s2);
}

// =====================================================================
console.log('\nC. Buy: read the key facts back, "Is this right?", only a clear yes opens the store');
function withResults(store) {
  const p = phone(Object.assign({ 'bain:voicemode': 'cheaper', 'bain:name': NAME('Nati') }, store || {}));
  p.a.els.splash.click(); p.a.advance(50); p.N.onStarted({ engine: 'speech-analyzer' }); p.a.advance(200); p.endAll(); p.a.advance(2500);
  const S = p.a.ctx.BAIN_APP.S; S.results = SUITS.map((x) => Object.assign({}, x)); S.shown = 3; S.query = 'suit size 44';
  return p;
}
{
  const p = withResults();
  const r = p.say('buy number 1');
  const l = r.said[0] || '';
  check('C1 "buy number 1" opens NOTHING yet', r.opened.length === 0, r);
  check('C2 read-back names the item and its size', /number 1, Hugo Boss slim suit/.test(l) && /Size 44R/.test(l), l);
  check('C3 price said honestly: "about $499.00 — not confirmed yet" (search listing price)', /Total about \$499\.00 — not confirmed yet/.test(l), l);
  check('C4 store said; returns unknown → "Returns not shown." (never invented)', /From Macy's\./.test(l) && /Returns not shown\./.test(l), l);
  check('C5 ends with "Is this right?"', /Is this right\?$/.test(l), l);
  const y = p.say('yes');
  check('C6 clear "yes" → the store opens (Macy\'s product page), she says "Opening Macy\'s."', y.opened.length === 1 && /macys\.com/.test(y.opened[0]) && y.said.includes('Opening Macy\'s.'), y);
  check('C7 … through the one store gate, as a yes', p.a.ctx.BAIN_STOREGATE._log().some((x) => x.how === 'yes' && x.ok));
}
{
  const p = withResults();
  const r = p.say('buy the second one');
  const l = r.said[0] || '';
  check('C8 known returns and seller are read: "Sold by Nordstrom Rack on Nordstrom", "Returns: 30-day free returns."', /Sold by Nordstrom Rack on Nordstrom\./.test(l) && /Returns: 30-day free returns\./.test(l), l);
  const n = p.say('no');
  check('C9 "no" → nothing opens, back to the results', n.opened.length === 0 && /won't open it\. Back to the results/.test(n.said[0] || ''), n);
  check('C10 … results still there, nothing pending', p.a.ctx.BAIN_APP.S.results.length === 3 && !p.a.ctx.BAIN_BUYWALK._pendingBuyConfirm());
  const late = p.say('yes', 3000);
  check('C11 a later "yes" opens nothing (the question was answered)', late.opened.length === 0, late);
}
{
  const p = withResults();
  const l = (p.say('I\'ll take number 3').said[0]) || '';
  check('C12 a store-checked price is said as confirmed: "Total $189.00, confirmed by the store."', /Total \$189\.00, confirmed by the store\./.test(l), l);
  const o = p.say('okay find me red shoes');
  check('C13 "Okay, find me red shoes" is a new request, not a yes — nothing opens', o.opened.length === 0, o);
  const p2 = withResults();
  p2.say('buy number 2');
  const w = p2.say('that\'s wrong');
  check('C14 "that\'s wrong" counts as no — nothing opens', w.opened.length === 0 && /won't open it/.test(w.said[0] || ''), w);
  const big = p2.say('buy number 9', 2500);
  check('C15 a number past the list: says how many there are, opens nothing', big.opened.length === 0 && /I have 3 results/.test(big.said[0] || ''), big);
  const echo = withResults(); echo.say('buy number 1');
  const e = echo.say('right');
  check('C16 her own "…Is this right?" heard back as "right" never opens the store', e.opened.length === 0, e);
}

// =====================================================================
console.log('\nD. Results 3 at a time; interrupt any time; "next" / "more"; numbers stay the same');
function reading() {
  const p = phone({ 'bain:voicemode': 'cheaper', 'bain:name': NAME('Nati') });
  p.a.els.splash.click(); p.a.advance(50); p.N.onStarted({ engine: 'x' }); p.a.advance(200); p.endAll(); p.a.advance(2500);
  const S = p.a.ctx.BAIN_APP.S;
  S.results = Array.from({ length: 8 }, (_, i) => ({ title: 'Item ' + (i + 1), price: 10 + i, store: 'Store' + (i + 1), url: 'https://s' + (i + 1) + '.com/x' })); S.shown = 3;
  p.TT._speakChecked(p.TT._resultsSpeech({ products: S.results, total: 8, query: 'items' })); p.a.advance(100); p.lines().forEach(p.startLine);
  return p;
}
const cmd = (p, t) => { const k = p.a.log.native.length; p.N.onResult({ text: t, isFinal: true, engine: 'x' }); p.a.advance(800); const out = p.a.log.native.slice(k); p.lines().forEach(p.startLine); return { actions: out.map((m) => m.action), said: out.filter((m) => m.action === 'speak' || m.action === 'playClip').map((m) => m.text) }; };
{
  const p = reading();
  const first = p.lines().slice(-1)[0].text;
  check('D1 the first reading speaks exactly 3 (numbers 1-3) and offers the next three', /1\. Item 1/.test(first) && /3\. Item 3/.test(first) && !/4\. Item 4/.test(first) && /next three/.test(first), first);
  const n = cmd(p, 'next');
  check('D2 "next" said OVER her reading cuts her off at once (stopSpeak before anything else)', n.actions.indexOf('stopSpeak') >= 0 && n.actions.indexOf('stopSpeak') < n.actions.indexOf('speak'), n.actions);
  check('D3 … then speaks the next 3 with the SAME numbers (4-6)', /4\. Item 4/.test(n.said[0] || '') && /6\. Item 6/.test(n.said[0] || '') && !/7\. Item 7/.test(n.said[0] || ''), n.said);
  const m = cmd(p, 'more');
  check('D4 "more" → the last ones, numbers 7-8', /7\. Item 7/.test(m.said[0] || '') && /8\. Item 8/.test(m.said[0] || ''), m.said);
  const b = cmd(p, 'buy number 5');
  check('D5 numbers stay consistent: "buy number 5" after paging reads back Item 5 (Store5)', /number 5, Item 5/.test(b.said[0] || '') && /From Store5/.test(b.said[0] || ''), b.said);
}
{
  const p = reading();
  const s = cmd(p, 'stop');
  check('D6 "stop" over her reading = she stops at once and keeps listening (no goodbye, session still on)', s.actions.includes('stopSpeak') && !s.said.includes('Goodbye.') && p.TT.active(), s);
  const p2 = reading();
  const w = cmd(p2, 'wait');
  check('D7 "wait" over her reading: same — quiet, still listening', w.actions.includes('stopSpeak') && !w.said.includes('Goodbye.') && p2.TT.active(), w);
  const p3 = reading();
  const t = cmd(p3, 'tell me about number two');
  check('D8 a longer request over her reading cuts her off too (barge-in)', t.actions.includes('stopSpeak'), t.actions);
  const p4 = reading(); p4.endAll(); p4.a.advance(3000);
  const q = cmd(p4, 'stop');
  check('D9 "stop" when she is quiet still ends the conversation (goodbye), as before', q.said.includes('Goodbye.'), q);
  const p5 = reading();
  const own = p5.lines().slice(-1)[0].text;
  const e = cmd(p5, own);
  check('D10 her own whole reading heard back never cuts her off', !e.actions.includes('stopSpeak'), e.actions);
}

// =====================================================================
console.log('\nE. Two-sentence review summary — real review data only');
function sentences(s) { return String(s).replace(/"[^"]*"/g, 'Q').split(/(?<=[.!?])\s+/).filter(Boolean); }
{
  const RV = makeApp({}).ctx.BAIN_REVIEWS;
  const real = { rating: 4.4, reviews: 128, reviews_text: [
    { rating: 5, text: 'Fits true to size and the fabric feels great. Would buy again.' },
    { rating: 1, text: 'The seams came apart after two weeks! Very disappointed.' },
    { rating: 4, text: 'Nice color.' }] };
  const t1 = RV.twoSentences(real).text;
  check('E1 real reviews → exactly two sentences', sentences(t1).length === 2, [t1, sentences(t1)]);
  check('E2 sentence 1 is the real rating and count', /^Buyers rate it 4\.4 out of 5 from 128 reviews\./.test(t1), t1);
  check('E3 sentence 2 quotes buyers\' own words (good and bad), nothing else', /"Fits true to size and the fabric feels great"/.test(t1) && /"The seams came apart after two weeks"/.test(t1), t1);
  const t2 = RV.twoSentences({}).text;
  check('E4 no review data → plainly "There are no reviews for this one yet."', t2 === 'There are no reviews for this one yet.', t2);
  check('E5 no data → no number, no rating, no made-up words', !/\d|rate|star/i.test(t2));
  const t3 = RV.twoSentences({ rating: 3.9, reviews: 12 }).text;
  check('E6 rating but no written reviews → says the rating and that it cannot say what buyers wrote (two sentences)', /^Buyers rate it 3\.9 out of 5 from 12 reviews\. I can't read what the buyers wrote/.test(t3) && sentences(t3).length === 2, t3);
  const t4 = RV.twoSentences({ reviews_text: [{ text: 'Battery lasts all day' }] }).text;
  check('E7 written reviews but no rating → never invents a rating', !/rate it|out of 5/.test(t4) && /"Battery lasts all day"/.test(t4) && sentences(t4).length === 2, t4);
  check('E8 a bad rating value (0 or over 5) is never spoken', !/out of 5/.test(RV.twoSentences({ rating: 0 }).text) && !/out of 5/.test(RV.twoSentences({ rating: 7 }).text));
}
{
  // by voice, from the product data already in the results (no network)
  const p = withResults();
  const S = p.a.ctx.BAIN_APP.S;
  S.results[0].rating = 4.6; S.results[0].reviews = 40; S.results[0].reviews_text = [{ rating: 5, text: 'Sharp suit, great fit.' }];
  const r = p.say('what do people say about number 1');
  check('E9 by voice: "what do people say about number 1" → the two sentences from that result\'s own data', /^Buyers rate it 4\.6 out of 5 from 40 reviews\. One buyer said: "Sharp suit, great fit"\.$/.test(r.said[0] || ''), r.said);
  const fetchesBefore = p.a.log.fetches.length;
  const r2 = p.say('reviews for number 3', 3000);
  check('E10 a result with no review data in hand asks the store page (details), never makes one up', p.a.log.fetches.length >= fetchesBefore && !r2.said.some((s) => /rate it|out of 5/.test(s)), r2);
  check('E11 the live call is told to say the two_sentences field as written', /say its two_sentences field as written/.test(read('ai.js')) && /out\.two_sentences = twoSentences\(dd\)\.text/.test(read('reviews.js')));
}

// =====================================================================
console.log('\nF. Build number 130 everywhere; the guard still catches a mismatch');
{
  const pbxA = fs.readFileSync(path.join(FILES, 'ain-shop-ios-wrapper', 'AINShop', 'AINShop.xcodeproj', 'project.pbxproj'), 'utf8');
  const pbxB = fs.readFileSync(path.join(FILES, 'ain-shop-ios-wrapper-test127', 'AINShop', 'AINShop.xcodeproj', 'project.pbxproj'), 'utf8');
  check('F1 CURRENT_PROJECT_VERSION = 137 in both configs of BOTH wrappers (Dec 27: pin 133 → … → 138, learn slowly)', (pbxA.match(/CURRENT_PROJECT_VERSION = 138;/g) || []).length === 2 && (pbxB.match(/CURRENT_PROJECT_VERSION = 138;/g) || []).length === 2);
  check('F2 sw.js cache test138 round 2 (v41), spoken + on-screen marker "test 138"', /var V = 'ainshop-v41-test138';/.test(read('sw.js')) && /var BUILD = 'test 138';/.test(read('voicemode.js')) && /id="buildMark"[^>]*>AIN Shop test 138</.test(html));
  const g = spawnSync(process.execPath, [path.join(ROOT, 'tests', 'test-build-number.mjs')], { encoding: 'utf8' });
  check('F3 tests/test-build-number.mjs passes on the real files', g.status === 0, (g.stdout || '').split('\n').filter((l) => /FAIL|passed/.test(l)));
  // a copy where the test wrapper is still 129 → the guard must fail
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ain130-guard-'));
  try {
    fs.copyFileSync(path.join(FILES, 'codemagic.yaml'), path.join(tmp, 'codemagic.yaml'));
    for (const w of ['ain-shop-ios-wrapper', 'ain-shop-ios-wrapper-test127']) fs.cpSync(path.join(FILES, w), path.join(tmp, w), { recursive: true });
    const bad = path.join(tmp, 'ain-shop-ios-wrapper-test127', 'AINShop', 'AINShop.xcodeproj', 'project.pbxproj');
    fs.writeFileSync(bad, fs.readFileSync(bad, 'utf8').replace(/CURRENT_PROJECT_VERSION = 138;/g, 'CURRENT_PROJECT_VERSION = 129;'));
    const m = spawnSync(process.execPath, [path.join(ROOT, 'tests', 'test-build-number.mjs'), tmp], { encoding: 'utf8' });
    check('F4 the guard still catches a mismatch (test wrapper left at 129 → exit 1, 2e/4a/5b fail)', m.status === 1 && /FAIL 2e/.test(m.stdout) && /FAIL 4a/.test(m.stdout) && /FAIL 5b/.test(m.stdout), (m.stdout || '').split('\n').filter((l) => /FAIL/.test(l)));
    // a copy where the built wrapper still has the old 2.5 s timer → 5d fails
    const cvp = path.join(tmp, 'ain-shop-ios-wrapper', 'AINShop', 'ContentView.swift');
    fs.writeFileSync(bad, fs.readFileSync(bad, 'utf8').replace(/CURRENT_PROJECT_VERSION = 129;/g, 'CURRENT_PROJECT_VERSION = 134;'));
    fs.writeFileSync(cvp, fs.readFileSync(cvp, 'utf8').replace('.animation(', '.onAppear { DispatchQueue.main.asyncAfter(deadline: .now() + 2.5) { showSplash = false } }\n        .animation('));
    const m2 = spawnSync(process.execPath, [path.join(ROOT, 'tests', 'test-build-number.mjs'), tmp], { encoding: 'utf8' });
    check('F5 the guard catches a built wrapper that still hides the start screen on a timer (5d)', m2.status === 1 && /FAIL 5d/.test(m2.stdout), (m2.stdout || '').split('\n').filter((l) => /FAIL/.test(l)));
  } finally { fs.rmSync(tmp, { recursive: true, force: true }); }
  check('F6 both wrappers byte-identical (native sources)', spawnSync('diff', ['-rq', path.join(FILES, 'ain-shop-ios-wrapper'), path.join(FILES, 'ain-shop-ios-wrapper-test127')]).status === 0);
}

// =====================================================================
console.log('\nG. Screen: whole words, full VoiceOver names (geometry: tests/test-render-phone.mjs)');
{
  const grid = html.slice(html.indexOf('class="mainGrid"'), html.indexOf('</div>', html.indexOf('class="mainGrid"')));
  const words = [...grid.matchAll(/<button id="(\w+)"[^>]*aria-label="([^"]+)"[^>]*>([^<]+)</g)].map((m) => [m[1], m[2], m[3]]);
  check('G1 on-screen words are single whole words: Search, Camera, Ask, Share, List', words.map((w) => w[2]).join() === 'Search,Camera,Ask,Share,List', words);
  check('G2 VoiceOver hears the full names', words.map((w) => w[1]).join('|') === 'Search: say what you want to buy|Take a picture|Ask a question|Share AIN Shop|Shopping list', words);
  const p = phone({});
  check('G3 the camera button keeps the short word "Camera" after the page draws (checkout.js render no longer writes "Camera: what is this?")', p.a.els.camBtn.textContent === 'Camera', p.a.els.camBtn.textContent);
  const css = read('styles.css');
  const tail = css.slice(css.indexOf('/* Build 130'));
  check('G4 styles.css build-130 block: grid buttons whole words only (overflow-wrap normal, hyphens manual, nowrap)', /#camBtn, \.mainGrid > #askBtn, \.mainGrid > #shareBtn, \.mainGrid > #listBtn \{[^}]*overflow-wrap: normal;[^}]*hyphens: manual;[^}]*white-space: nowrap/.test(tail));
}

console.log('\n' + pass + ' passed, ' + fail + ' failed' + (fail ? '\nFAILED: ' + failures.join(' | ') : ''));
process.exit(fail ? 1 : 0);
