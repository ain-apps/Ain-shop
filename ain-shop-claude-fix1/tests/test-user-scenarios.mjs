// AIN Shop — "test it like a user" (Nati, Dec 21, 2026 3:19 PM), build 129.
// Every scenario runs the WHOLE app logic: all scripts pages/index.html
// loads, in order, in one Node sandbox (tests/lib-fakeapp.mjs), driven
// the way the iPhone wrapper drives it — taps on the real buttons, and the
// wrapper's own listener events (onStarted / onResult / onSpeech). The
// network is fake and never answers: what the page SENDS is checked, not
// the server's answer. No browser, no iPhone, no real voice here.
// Standalone: node tests/test-user-scenarios.mjs
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { makeApp as makeAppRaw, read, ROOT } from './lib-fakeapp.mjs';
// Dec 24, 2026 ONE MODE: there is no Cheaper choice any more. A test that needs the phone-voice
// (turn-by-turn) path still stores 'bain:voicemode':'cheaper'; this turns it into the REAL safety-net
// trigger (BAIN_VOICEMODE.onLimit — what happens when the live voice can't start).
function makeApp(opts = {}) {
  const a = makeAppRaw(opts);
  if (opts.store && opts.store['bain:voicemode'] === 'cheaper' && a.ctx.BAIN_VOICEMODE) a.ctx.BAIN_VOICEMODE.onLimit('limit');
  return a;
}

const results = [];
function scenario(n, name, ok, info) {
  results.push({ n, name, ok: !!ok });
  console.log((ok ? '  PASS ' : '  FAIL ') + n + '. ' + name + (ok || info === undefined ? '' : '\n         ' + JSON.stringify(info).slice(0, 600)));
}
const NAME = (n) => JSON.stringify({ name: n, asked: true, skipped: false, asks: 1 });
const RESULTS = [
  { title: 'Hugo Boss slim suit, size 44R', price: 499, store: 'Macy\'s', url: 'https://www.macys.com/x', in_stock: true },
  { title: 'Calvin Klein suit 44', price: 299, store: 'Nordstrom', url: 'https://www.nordstrom.com/y', in_stock: true },
  { title: 'Kenneth Cole suit 44 regular', price: 189, store: 'Walmart', url: 'https://www.walmart.com/z', in_stock: true }
];

// One phone, Cheaper voice (the turn path is the one the page can run end to end here).
function phone(store, opts = {}) {
  const a = makeApp(Object.assign({ inApp: true, webSpeech: true, store: Object.assign({ 'bain:notice': '1' }, store || {}) }, opts));
  const N = a.ctx.BAIN_NATIVE_LISTEN;
  const lines = () => a.log.native.filter((m) => m.action === 'speak' || m.action === 'playClip');
  const endAll = () => { for (const m of lines()) if (!m._done) { m._done = 1; N.onSpeech({ id: m.id, state: 'started' }); N.onSpeech({ id: m.id, state: 'ended' }); } };
  const tap = () => { a.els.talk.click(); a.advance(50); N.onStarted({ engine: 'speech-analyzer' }); a.advance(200); const g = lines().map((m) => m.text); endAll(); a.advance(2500); return g; };
  const say = (t, gap) => {
    a.advance(gap || 0);
    const k = lines().length, f = a.turns().length, o = a.log.opened.length;
    N.onResult({ text: t, isFinal: true, engine: 'speech-analyzer' }); a.advance(1500); endAll(); a.advance(300);
    return { said: lines().slice(k).map((m) => m.text), posted: a.turns().slice(f).map((x) => x.body && x.body.text), opened: a.log.opened.slice(o) };
  };
  return { a, N, tap, say, lines, endAll };
}

console.log('\nAIN Shop build 129 — user scenarios (whole app in Node; no browser, no iPhone)\n');

// 1. greeting with the saved name
{
  const p = phone({ 'bain:voicemode': 'cheaper', 'bain:name': NAME('Nati') });
  const g = p.tap();
  // build 130: Nati's wording for a known name (was "Hi Nati, welcome to AIN Shop. What would you like to buy today?")
  scenario(1, 'Greeting with saved name (cheaper voice): "Hello, Nati. What are you looking for today?"', g[0] === 'Hello, Nati. What are you looking for today?', g);
  const ai = read('ai.js');
  const b = makeApp({ inApp: true, store: { 'bain:name': NAME('Nati') } });
  scenario('1b', 'Greeting with saved name (better voice): the live call greets by name in the phone\'s own voice (name never sent to the server)',
    /localGreet|sayNative/.test(ai) && b.ctx.BAIN_NAME.greetLine('en') === 'Hello, Nati. What are you looking for today?' && b.ctx.BAIN_NAME.forAI() === '');
  scenario('1c', 'Greeting after iOS wiped web storage: the wrapper\'s UserDefaults copy restores the name before the page runs (see test-two-options N1-N3)',
    /static func prefsScriptSource\(\)/.test(read('../ain-shop-ios-wrapper-test127/AINShop/WebView.swift')));
}

// 2-3. hello / bare yeah
{
  const p = phone({ 'bain:voicemode': 'cheaper', 'bain:name': NAME('Nati') });
  p.tap();
  const h = p.say('hello');
  scenario(2, '"Hello" → normal conversation: "Hi Nati, what are you looking for today?", no search', h.said[0] === 'Hi Nati, what are you looking for today?' && h.posted.length === 0, h);
  const y = p.say('yeah', 7000);
  scenario(3, 'Bare "yeah" → no search (nothing posted), she asks what he is looking for', y.posted.length === 0 && y.said[0] === 'Hi Nati, what are you looking for today?' && !p.a.log.fetches.some((f) => /\/api\/shop\/search/.test(f.url)), y);
}

// 4. suit size 44
{
  const p = phone({ 'bain:voicemode': 'cheaper' });
  p.tap();
  const r = p.say('I need a suit size 44');
  scenario(4, '"I need a suit size 44" → searched at once (one turn with suit + 44), she says "Looking for suit size 44." — no read-back, no odd line',
    r.posted.length === 1 && /suit/i.test(r.posted[0]) && /44/.test(r.posted[0]) && r.said[0] === 'Looking for suit size 44.' && !r.said.some((s) => /right\?$/.test(s)), r);
}

// 5. multi-item
{
  const p = phone({ 'bain:voicemode': 'cheaper' });
  p.tap();
  const r = p.say('I need milk, eggs and bread');
  scenario(5, 'Multi-item "I need milk, eggs and bread" → sent as one request with all three items (the server splits it; its answer is not run here)',
    r.posted.length === 1 && ['milk', 'eggs', 'bread'].every((w) => r.posted[0].includes(w)) && /Looking for milk eggs and bread/.test(r.said[0] || ''), r);
}

// 6. ONE mode (Dec 24): voice-mode words are answered, never switched, never searched
{
  const p = phone({ 'bain:voicemode': 'cheaper' });   // the safety net (today's live minutes used up)
  p.tap();
  const w = p.say('which voice am I using');
  const s = p.say('use the better voice', 1000);
  const ok1 = /phone's own voice/.test(w.said[0] || '') && /used up/.test(s.said[0] || '') && w.posted.length + s.posted.length === 0;
  p.a.advance(8000);
  const q = makeAppRaw({ inApp: true, webSpeech: true, store: {} });
  const C = q.ctx.BAIN_COMMANDS, out = [];
  C.handle('switch to the cheaper voice', 'call', (t) => out.push(t));
  const ok2 = q.ctx.BAIN_VOICEMODE.chosen() === 'better' && q.ctx.BAIN_VOICEMODE.effective() === 'better' && /just one voice/.test(out[0] || '');
  scenario(6, 'ONE mode by words: "which voice am I using" → says the phone voice is answering until tomorrow (safety net); "use the better voice" → plain used-up line; in a live call "switch to the cheaper voice" → the one-voice line, nothing switched; never searched',
    ok1 && ok2, { w, s, out, mode: q.ctx.BAIN_VOICEMODE.chosen() });
}

// 7. vibration
{
  const a = makeApp({ inApp: true });
  const VP = a.ctx.BAIN_VOICEPREFS;
  const n0 = a.log.native.length;
  const on1 = VP.buzz('start'), on2 = VP.buzz('stop');
  const sent = a.log.native.slice(n0).filter((m) => m.action === 'haptic').map((m) => m.style);
  VP.setHaptics(false);
  const off = VP.buzz('start');
  const wv = read('../ain-shop-ios-wrapper-test127/AINShop/WebView.swift');
  scenario(7, 'Vibration: beeps send {action:"haptic"} medium (listening starts) / light (stops); "vibration off" sends nothing; the wrapper has the haptic handler',
    on1 && on2 && sent.join() === 'medium,light' && off === false && /case "haptic":[\s\S]{0,700}UIImpactFeedbackGenerator/.test(wv), { sent, off });
}

// 8. layout geometry at phone size
{
  const r = spawnSync(process.execPath, [path.join(ROOT, 'tests', 'test-render-phone.mjs')], { encoding: 'utf8' });
  const m = /(\d+) passed, (\d+) failed/.exec(r.stdout || '');
  scenario(8, 'Buttons / layout at phone size (geometry model + real CSS cascade, 5 iPhone sizes × 3 text sizes; not a render): ' + (m ? m[1] + ' passed, ' + m[2] + ' failed' : 'did not run'),
    m && m[2] === '0' && r.status === 0, (r.stdout || '').split('\n').filter((l) => /FAIL/.test(l)).slice(0, 5));
}

// 9. Search listens, no keyboard
{
  const a = makeApp({ inApp: true, webSpeech: true, store: { 'bain:voicemode': 'cheaper' } });
  a.els.searchBtn.click(); a.advance(100);
  scenario(9, 'Search button → listens (talk button pressed, phone listener started); keyboard never opens (type box stays folded, never focused)',
    a.log.clicks.includes('talk') && a.log.native.some((m) => m.action === 'start') && !a.log.focus.includes('typeIn') && a.els.typeForm.hidden === true, { clicks: a.log.clicks, focus: a.log.focus, typeHidden: a.els.typeForm.hidden });
}

// 10. running low off by default
{
  const p = phone({ 'bain:voicemode': 'cheaper', 'bain:name': NAME('Nati') });
  const g = p.tap();
  const RL = p.a.ctx.BAIN_RUNLOW;
  scenario(10, 'Running low is OFF by default: off on a fresh phone, nothing about running low in the greeting',
    RL.isOn() === false && !g.some((s) => /running low|run out|running out/i.test(s)), { on: RL.isOn(), g });
}

// 11. never search on her own voice
{
  const p = phone({ 'bain:voicemode': 'cheaper', 'bain:name': NAME('Nati') });
  const g = p.tap();
  // build 130: her named greeting is now "Hi Nati, what are you looking for today?" — its echo is what the mic hears back
  const e1 = p.say('Hi Nati, what are you looking for today?');
  const e2 = p.say('what are you looking for today', 500);
  const r = p.say('red running shoes', 7000);
  const e3 = p.say('Looking for red running shoes.', 200);
  scenario(11, 'Never searches on her own voice: her greeting / her "Looking for…" heard back by the mic → no search; his real request → one search',
    e1.posted.length === 0 && e2.posted.length === 0 && e3.posted.length === 0 && r.posted.length === 1, { g, e1, e2, r, e3 });
}

// 12. never open a store before "buy"
{
  const p = phone({ 'bain:voicemode': 'cheaper' });
  p.tap();
  const S = p.a.ctx.BAIN_APP.S;
  S.results = RESULTS.map((x) => Object.assign({}, x)); S.shown = 1; S.query = 'suit size 44';
  const steps = ['tell me more about number 2', 'yeah', 'the second one', 'okay', 'what store is that', 'sounds good'];
  const outs = steps.map((t, i) => p.say(t, i ? 2500 : 0));
  const openedBefore = outs.flatMap((o) => o.opened);
  const gate = p.a.ctx.BAIN_STOREGATE;
  scenario(12, 'Never opens a store before he says buy: 6 turns about the results ("tell me more about number 2", "yeah", "the second one", "okay"…) open nothing; the one gate refuses anything but tap / buy words / a clear yes to a store question',
    openedBefore.length === 0 && gate.mayOpen('tap') && gate.mayOpen('command') && !gate.mayOpen('auto') && !gate.mayOpen('speech') && !gate.mayOpen(undefined) && gate.strictYes('Okay, find me shoes') === null, { openedBefore, said: outs.map((o) => o.said[0]) });
}

// 13. Build 130 — Nati's build-129 failure, as he lived it: open the app, wait 30 s without touching it
{
  const p = phone({ 'bain:voicemode': 'cheaper', 'bain:name': NAME('Nati') });
  p.a.advance(30000);
  const stillThere = p.a.els.splash.style.opacity !== '0';
  const nothingYet = !p.a.log.native.some((m) => m.action === 'start') && p.lines().length === 0;
  p.a.els.splash.click(); p.a.advance(50); p.N.onStarted({ engine: 'speech-analyzer' }); p.a.advance(200);
  const g = p.lines().map((m) => m.text);
  scenario(13, 'Open, wait 30 s untouched → the start screen is still there (nothing started on its own); one tap anywhere → listening + "Hello, Nati. What are you looking for today?"',
    stillThere && nothingYet && p.a.els.splash.style.opacity === '0' && p.a.log.native.some((m) => m.action === 'start') && g[0] === 'Hello, Nati. What are you looking for today?', { stillThere, nothingYet, g });
}

// 14. Build 130 — buy is read back first; only a clear yes opens the store
{
  const p = phone({ 'bain:voicemode': 'cheaper', 'bain:name': NAME('Nati') });
  p.tap();
  const S = p.a.ctx.BAIN_APP.S; S.results = RESULTS.map((x) => Object.assign({}, x)); S.shown = 3; S.query = 'suit size 44';
  const b = p.say('buy number 2');
  const n = p.say('no');
  const b2 = p.say('buy number 2', 2500);
  const y = p.say('yes');
  scenario(14, '"Buy number 2" → item, total (about / not confirmed), store, returns read back + "Is this right?"; "no" opens nothing; "yes" opens Nordstrom',
    b.opened.length === 0 && /Calvin Klein suit 44/.test(b.said[0] || '') && /Total about \$299\.00 — not confirmed yet/.test(b.said[0] || '') && /From Nordstrom\./.test(b.said[0] || '') && /Returns not shown\./.test(b.said[0] || '') && /Is this right\?$/.test(b.said[0] || '') &&
    n.opened.length === 0 && b2.opened.length === 0 && y.opened.length === 1 && /nordstrom\.com/.test(y.opened[0]), { b, n, y });
}

const passed = results.filter((r) => r.ok).length;
console.log('\nSelf-test tally: ' + passed + '/' + results.length + ' scenarios passed' + (passed === results.length ? '' : ' — FAILED: ' + results.filter((r) => !r.ok).map((r) => r.n).join(', ')));
console.log(passed + ' passed, ' + (results.length - passed) + ' failed');
process.exit(passed === results.length ? 0 : 1);
