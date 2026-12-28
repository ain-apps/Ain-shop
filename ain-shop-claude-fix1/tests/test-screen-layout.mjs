// AIN Shop — screen layout + card-state checks (build 127, Dec 21 2026:
// Nati's 24 s video). No browser is available in this environment, so
// these are plain Node checks:
//   A. the FINAL (cascade-winning) CSS rules that caused each bug in the
//      video are gone and the fix rules are in place;
//   B. the page structure (index.html) keeps the dock outside <main>, the
//      right order, and every VoiceOver label;
//   C. a simple size model of the front screen at 375x667, 390x844 and
//      320x568 with a long greeting / running-low status — it uses the
//      real numbers from styles.css (talk height, button heights, fonts)
//      and an average letter width, so it is an ESTIMATE, not a render;
//   D. the real turntalk.js (turn-by-turn) and ai.js (live call) code:
//      the card says Speaking while she speaks the greeting / any line,
//      Listening when she stops, and the mic is never stopped by it;
//   E. the live-call greeting obeys the running-low rules.
// Standalone: node tests/test-screen-layout.mjs  (not in the release gate).
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '..');
const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');
let pass = 0, fail = 0; const failures = [];
function check(name, ok, info) {
  if (ok) { pass++; console.log('  ok   ' + name); }
  else { fail++; failures.push(name); console.log('  FAIL ' + name + (info !== undefined ? '  ' + JSON.stringify(info).slice(0, 300) : '')); }
}

// ---------------------------------------------------------------------
// tiny CSS reader: rules in source order, each with its @media (or '')
// ---------------------------------------------------------------------
function parseCss(src) {
  src = src.replace(/\/\*[\s\S]*?\*\//g, '');
  const rules = [];
  function walk(text, media) {
    let i = 0;
    while (i < text.length) {
      const open = text.indexOf('{', i);
      if (open < 0) break;
      const head = text.slice(i, open).trim();
      let depth = 1, j = open + 1;
      while (j < text.length && depth) { if (text[j] === '{') depth++; else if (text[j] === '}') depth--; j++; }
      const body = text.slice(open + 1, j - 1);
      if (head.startsWith('@media')) walk(body, head.replace(/^@media\s*/, '').trim());
      else if (head.startsWith('@')) { /* keyframes etc. */ }
      else {
        const decls = {};
        body.split(';').forEach((d) => { const k = d.indexOf(':'); if (k > 0) decls[d.slice(0, k).trim().toLowerCase()] = d.slice(k + 1).trim(); });
        const sels = head.split(',').map((s) => s.replace(/\s+/g, ' ').trim());
        rules.push({ sels, decls, media });
      }
      i = j;
    }
  }
  walk(src, '');
  return rules;
}
const css = read('styles.css');
const RULES = parseCss(css);
// the winning value of prop for an exact selector, at top level (media '')
// or inside one @media condition when given (later rules win)
function final(sel, prop, media) {
  let v;
  for (const r of RULES) {
    if (r.media !== (media || '')) continue;
    if (r.sels.includes(sel) && prop in r.decls) v = r.decls[prop];
  }
  return v;
}
function anyRule(sel, prop, media) { return final(sel, prop, media) !== undefined; }

console.log('\nA. CSS — the rules behind each bug in the video');
// 1. header overlap / Menu cut off
check('A1 header wraps (build 126 "nowrap" no longer wins)', final('header', 'flex-wrap', '') === 'wrap', final('header', 'flex-wrap', ''));
check('A2 title can no longer shrink under English (min-width is not 0)', !/^0(px)?$/.test(final('header h1', 'min-width', '') || ''), final('header h1', 'min-width', ''));
check('A3 "AIN Shop" title is not forced onto one line', final('header h1 [data-i18n="appName"]', 'white-space', '') !== 'nowrap');
check('A4 English and Menu keep their full size (no shrink) and wrap to a new row instead of being cut',
  /^0 0 auto$/.test(final('.langBtn', 'flex', '') || '') && /^0 0 auto$/.test(final('.moreBtn', 'flex', '') || '') && final('.langBtn', 'min-width', '') === 'auto');
check('A5 the language word is never cut to "En…" (no ellipsis on the word)', final('.langBtn span:last-child', 'text-overflow', '') === 'clip' && final('.langBtn span:last-child', 'white-space', '') === 'normal');
// 2. yellow status / greeting cut at the right
check('A6 <main> is exactly the screen width (was sized to the deals shelf, ~760px)', final('main', 'width', '') === '100%' && final('main', 'min-width', '') === '0' && final('main', 'overflow-x', '') === 'hidden');
check('A7 greeting, status, hint, tour text wrap anywhere (no sideways cut)',
  ['.greetLine', '#status', '#talkHint', '#tourText'].every((s) => final(s, 'overflow-wrap', '') === 'anywhere' && final(s, 'white-space', '') === 'normal'));
check('A8 every child of <main> is capped at main\'s width', final('main > *', 'max-width', '') === '100%' && final('main > *', 'min-width', '') === '0');
// 3. caption bar: 96px fixed black box, cut, could not scroll
check('A9 caption bar is in the page flow (not a fixed overlay) and sized to its text',
  final('#captionBar', 'position', '') === 'relative' && final('#captionBar', 'height', '') === 'auto' && final('#captionBar', 'transform', '') === 'none');
check('A10 a long caption can be scrolled (pointer-events no longer none)', final('#captionBar', 'pointer-events', '') === 'auto');
check('A11 caption lines wrap', final('#captionBar .line', 'overflow-wrap', '') === 'anywhere');
// 4. black band above the talk button / buttons below the fold
check('A12 talk button is in flow at the bottom (no fixed overlay → no reserved black band)',
  final('#talk', 'position', '') === 'relative' && final('#talk', 'transform', '') === 'none' && final('#talk', 'flex', '') === 'none');
check('A13 <main> reserves no dock margin any more (both the plain and the caption-showing rule)',
  final('main', 'margin', '') === '0 auto' && final('body:has(#captionBar > p:not(:empty)) main', 'margin', '') === '0 auto');
check('A14 body is a full-height column: header, page (flex 1), captions, talk',
  final('body', 'display', '') === 'flex' && final('body', 'flex-direction', '') === 'column' && final('body', 'overflow', '') === 'hidden' && final('main', 'flex', '') === '1 1 auto');
check('A15 the talk label is never clipped (button grows, overflow visible, label wraps)',
  final('#talk', 'overflow', '') === 'visible' && final('#talk', 'height', '') === 'auto' && final('#talk', 'max-height', '') === 'none' && final('#talkLabel', 'white-space', '') === 'normal');
// 5. Welcome box order
const ord = (s) => Number(final(s, 'order', ''));
// Build 128 (Dec 21 8:33 AM video): the order changed on purpose — Search +
// the four buttons now come straight after the greeting so a long status or
// the Welcome box can never push them under the talk button. The Welcome box
// still comes before the status line (whole, never cut).
check('A16 greeting, then Search + four buttons, then Welcome box, status, hint (build 128 order)',
  ord('main > #greetLine') < ord('main > .mainGrid') && ord('main > .mainGrid') < ord('main > #tourBanner') && ord('main > #tourBanner') < ord('main > #status') && ord('main > #status') < ord('main > #talkHint'),
  ['main > #greetLine', 'main > .mainGrid', 'main > #tourBanner', 'main > #status', 'main > #talkHint'].map(ord));
check('A17 phones get the compact grid (buttons 62px, at least 56px, symbol beside the word)',
  parseInt(final('.mainBtn', 'min-height', '(max-height: 940px)'), 10) <= 64 && parseInt(final('.mainBtn', 'min-height', '(max-height: 620px)'), 10) >= 56 && final('.mainBtn', 'flex-direction', '(max-height: 940px)') === 'row');
check('A18 symbols stay on (icons still drawn on the front buttons on phones, >= 28px)', /max\(28px/.test(final('.mainGrid .icoBtn::before', 'width', '(max-height: 940px)') || ''));
check('A19 the four buttons stay two columns that can shrink (no sideways overflow)', /minmax\(0, 1fr\)/.test(final('.mainGrid', 'grid-template-columns', '') || ''));

console.log('\nB. Page structure and VoiceOver labels (index.html)');
const html = read('pages/index.html');
const pos = (s) => html.indexOf(s);
check('B1 caption bar + talk button are outside <main> (direct children of <body>)', pos('</main>') > 0 && pos('</main>') < pos('id="captionBar"') && pos('id="captionBar"') < pos('id="talk"'));
check('B2 header comes before main', pos('<header>') < pos('<main>'));
check('B3 talk button keeps its VoiceOver name and hint', /<button id="talk"[^>]*aria-describedby="talkHint"[^>]*aria-label="Talk to AIN Shop"/.test(html));
check('B4 the five front buttons keep their labels', ['Search: say what you want to buy','Take a picture', 'Ask a question', 'Share AIN Shop', 'Shopping list'].every((l) => html.indexOf('aria-label="' + l + '"') > 0));
check('B5 Main actions group, Language and Menu labels kept', /class="mainGrid" role="group" aria-label="Main actions"/.test(html) && /id="langBtn"[^>]*aria-label="Language"/.test(html) && /id="moreBtn"[^>]*aria-label="Menu: More options, settings and help"/.test(html));
check('B6 symbols are decorative to VoiceOver (aria-hidden), words are the labels', /class="globe" aria-hidden="true"/.test(html) && /class="menuIco" aria-hidden="true"/.test(html) && /class="logo"[^>]*alt=""[^>]*aria-hidden="true"/.test(html));
check('B7 status is still a live region; Welcome box is a labelled section', /id="status" role="status" aria-live="polite"/.test(html) && /id="tourBanner" class="notice" aria-labelledby="tourBannerH"/.test(html));

console.log('\nC. Size model of the front screen (estimate from styles.css numbers)');
// evaluate CSS lengths: px, rem (iOS default body 17px), vh/dvh, min/max/clamp
function evalLen(s, H, REM = 17) {
  if (!s) return NaN;
  let e = String(s).replace(/!important/, '').trim()
    .replace(/clamp\(/g, '__c(').replace(/\bmin\(/g, 'Math.min(').replace(/\bmax\(/g, 'Math.max(')
    .replace(/([\d.]+)d?vh/g, '($1*' + H + '/100)').replace(/([\d.]+)rem/g, '($1*' + REM + ')').replace(/([\d.]+)px/g, '$1');
  try { return Function('__c', 'return (' + e + ')')((a, b, c) => Math.min(Math.max(a, b), c)); } catch (err) { return NaN; }
}
function mediaApplies(m, W, H) {
  if (!m) return true;
  const mh = /max-height:\s*(\d+)px/.exec(m), mw = /max-width:\s*(\d+)px/.exec(m), nw = /min-width:\s*(\d+)px/.exec(m);
  if (/prefers-|print/.test(m)) return false;
  if (mh && H > +mh[1]) return false; if (mw && W > +mw[1]) return false; if (nw && W < +nw[1]) return false;
  return !!(mh || mw || nw);
}
// winning value at a given screen size (top level + matching media, source order)
function at(sel, prop, W, H) { let v; for (const r of RULES) { if (!mediaApplies(r.media, W, H)) continue; if (r.sels.includes(sel) && prop in r.decls) v = r.decls[prop]; } return v; }
const LEN = (sel, prop, W, H) => evalLen(at(sel, prop, W, H), H);
const CH = 0.58;   // average bold letter width as a share of the font size (estimate)
const linesFor = (text, font, width) => Math.max(1, Math.ceil((text.length * CH * font) / width));
function model(W, H, top, bottom, status) {
  const avail = H - top - bottom;
  // header: Menu + title on one row if they fit, else two rows (test 137 round 2: the
  // language button left the top row — Menu left, name + logo right)
  const tF = LEN('header h1', 'font-size', W, H), bF = LEN('.langBtn', 'font-size', W, H);
  const logo = at('header h1 .logo', 'display', W, H) === 'none' ? 0 : LEN('header h1 .logo', 'width', W, H) + 6;
  const title = logo + 8 * CH * tF + 4, lang = 0, menu = 18 + 20 + 4 + 4 * CH * bF;
  const rowW = W - 24, rows = (title + lang + menu + 12 <= rowW) ? 1 : 2;
  const header = rows * 48 + (rows - 1) * 6 + 12 + 2;
  // dock: the talk button (min height, or its content if taller) + margins
  const talkH = evalLen(at(':root', '--talk-h', W, H), H);
  const mic = LEN('#talk .mic', 'width', W, H) || 52, tFont = LEN('#talk', 'font-size', W, H);
  const talk = Math.max(talkH, mic + 6 + tFont * 1.15 + 20 + 6) + 18;
  // the page: greeting, status (long running-low line), hint, Search + 2 rows
  const mainW = Math.min(760, W) - 2 * (LEN('main', 'padding-left', W, H) || 14);
  const gF = LEN('.greetLine', 'font-size', W, H), sF = LEN('#status', 'font-size', W, H), hF = LEN('#talkHint', 'font-size', W, H) || 19;
  const greet = linesFor('Hello, Nati', gF, mainW) * gF * 1.2 + 4;
  const stat = linesFor(status, sF, mainW) * sF * 1.25 + 10;
  const hint = linesFor('Starts a voice conversation.', hF, mainW) * hF * 1.45 + 6;
  const bF2 = LEN('.mainBtn', 'font-size', W, H), bMin = LEN('.mainBtn', 'min-height', W, H), sMin = LEN('.searchBtn', 'min-height', W, H);
  const gap = LEN('.mainGrid', 'gap', W, H) || 10;
  const row = at('.mainBtn', 'flex-direction', W, H) === 'row';
  const btnTextW = (mainW - gap) / 2 - 16 - 6 - (row ? 36 : 0);
  const btnLines = Math.max(...['Take a picture', 'Ask a question', 'Shopping list', 'Share'].map((w) => {
    // whole words only: count lines by fitting words
    let lines = 1, cur = 0; for (const word of w.split(' ')) { const ww = (word.length + 1) * CH * bF2; if (cur && cur + ww > btnTextW) { lines++; cur = ww; } else cur += ww; } return lines; }));
  const btnH = Math.max(bMin, btnLines * bF2 * 1.15 + (row ? 0 : 36 + 8) + 16 + 6);
  const grid = 6 + sMin + gap + 2 * btnH + gap + 4;
  const page = 8 + greet + stat + hint + grid;
  return { avail, header, rows, talk: Math.round(talk), room: Math.round(avail - header - talk), page: Math.round(page), fits: page <= avail - header - talk };
}
const LONG = 'Just so you know, you said you buy milk every week, and you told me you bought it 8 days ago.';
const LONGER = LONG + ' Welcome back. 3 things on your list.';
const m1 = model(375, 667, 20, 0, LONG), m2 = model(390, 844, 47, 34, LONGER), m3 = model(320, 568, 20, 0, 'Listening…'), m4 = model(320, 568, 20, 0, 'Hi Nati, welcome to AIN Shop. What would you like to buy today?');
check('C1 375x667 (iPhone SE/8), long running-low status: Search + four buttons above the talk button', m1.fits, m1);
check('C2 390x844 (iPhone 12-15), long status + welcome back: all above the talk button', m2.fits, m2);
check('C3 320x568 (smallest iPhone), short status: all above the talk button', m3.fits, m3);
check('C4 320x568 with the whole greeting as status (3 lines): all above the talk button', m4.fits, m4);
check('C5 375x667: header stays on one row at the default text size', m1.rows === 1, m1);
check('C6 320x568: header stays on one row at the default text size (logo steps aside)', m3.rows === 1, m3);
check('C7 no dead band: the page area starts right under the header and ends right at the dock (no reserved margin)', final('main', 'margin', '') === '0 auto' && final('main', 'flex', '') === '1 1 auto');
const m5 = model(375, 667, 20, 0, LONG + ' ' + LONG);
console.log('  info: 375x667 with a 4-line status — room ' + m5.room + 'px, page ' + m5.page + 'px (' + (m5.fits ? 'fits' : 'the bottom row scrolls into view') + ')');

console.log('\nD. Card says Speaking while she speaks (real turntalk.js / ai.js code)');
function makeCtx(extra) {
  const clock = { t: 1766300000000 };
  const RealDate = Date;
  class FDate extends RealDate { constructor(...a) { if (a.length) super(...a); else super(clock.t); } static now() { return clock.t; } }
  let seq = 0; const timers = new Map();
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
  const els = {};
  const el = (id) => ({ id, textContent: '', hidden: false, value: '', dataset: {}, style: {}, children: [],
    classList: { add() {}, remove() {}, toggle() {}, contains() { return false; } },
    setAttribute() {}, getAttribute() { return null; }, removeAttribute() {}, hasAttribute() { return false; },
    addEventListener() {}, removeEventListener() {}, appendChild(x) { return x; }, removeChild(x) { return x; },
    querySelector() { return null; }, querySelectorAll() { return []; }, focus() {}, blur() {}, click() {}, scrollIntoView() {}, contains() { return false; } });
  const body = el('body');
  const document = { readyState: 'complete', hidden: false, visibilityState: 'visible', body, documentElement: el('html'),
    getElementById: (id) => (els[id] = els[id] || el(id)), createElement: (t) => el(t),
    addEventListener() {}, removeEventListener() {}, querySelector() { return null; }, querySelectorAll() { return []; } };
  const store = {};
  const ctx = { console, Math, JSON, Promise, URL, Date: FDate, setTimeout: setT, clearTimeout: clearT, setInterval: () => 0, clearInterval: () => {},
    localStorage: { getItem: (k) => (k in store ? store[k] : null), setItem: (k, v) => { store[k] = String(v); }, removeItem: (k) => { delete store[k]; } },
    fetch: () => new Promise(() => {}), AbortController: class { abort() {} constructor() { this.signal = {}; } },
    navigator: { userAgent: 'node', onLine: true }, location: { href: 'https://app.example/', search: '', hash: '', assign() {} },
    addEventListener() {}, removeEventListener() {}, document, ...(extra || {}) };
  ctx.window = ctx; ctx.globalThis = ctx; ctx.self = ctx;
  vm.createContext(ctx);
  return { ctx, advance, label: () => els.talkLabel ? els.talkLabel.textContent : '', state: () => body.dataset.cardState || '' };
}
function loadTT(extra) {
  const h = makeCtx(extra);
  for (const f of ['storegate.js', 'turntalk.js']) vm.runInContext(read(f), h.ctx, { filename: f });
  return h;
}
const GREET = 'Hi Nati, welcome to AIN Shop. What would you like to buy today?';
// D1-D3: web path (phone voice via WebKit, no native bridge)
try {
  const h = loadTT();
  const TT = h.ctx.BAIN_TURNTALK;
  TT._setSession({ mode: 'web', idleS: 18, idleDefers: 0, stopping: false });
  TT._setCard('Listening');
  TT.speak(GREET);
  check('D1 web: while she says the greeting the card says Speaking (was Listening)', /^Speaking/.test(h.label()) && h.state() === 'speaking', h.label());
  h.advance(25000);
  check('D2 web: when she is done the card says Listening again', /^Listening/.test(h.label()) && h.state() === 'listening', h.label());
  TT.speak('Still checking more stores.');
  const during = h.label();
  TT._setSession(null);
  h.advance(25000);
  check('D3 web: a line during a session says Speaking, and a late timer never flips an ended session to Listening', /^Speaking/.test(during) && /^Speaking/.test(h.label()), [during, h.label()]);
} catch (e) { check('D1-D3 web path ran', false, e.message); }
// D4-D7: native path (the iPhone app's own voice, started/ended events)
try {
  const posted = [];
  const h = loadTT({ webkit: { messageHandlers: { ainNativeListen: { postMessage: (m) => posted.push(m) } } } });
  const TT = h.ctx.BAIN_TURNTALK;
  TT._setSession({ mode: 'native', idleS: 18, idleDefers: 0, stopping: false, micLive: true });
  TT._setCard('Listening');
  TT._speakSystem(GREET);
  const msg = posted.find((m) => m.action === 'speak' || m.action === 'playClip');
  check('D4 native: the greeting is sent to the phone voice', !!msg, posted.map((m) => m.action));
  h.ctx.BAIN_NATIVE_LISTEN.onSpeech({ id: msg && msg.id, state: 'started' });
  check('D5 native: greeting sounding → card says Speaking (was Listening before this build)', /^Speaking/.test(h.label()) && h.state() === 'speaking', h.label());
  check('D6 native: the mic is NOT stopped while she speaks (barge-in still possible)', !posted.some((m) => /stop|cancel|end/i.test(String(m.action || ''))), posted.map((m) => m.action));
  h.ctx.BAIN_NATIVE_LISTEN.onSpeech({ id: msg && msg.id, state: 'ended' });
  check('D7 native: greeting ended → card says Listening', /^Listening/.test(h.label()) && h.state() === 'listening', h.label());
} catch (e) { check('D4-D7 native path ran', false, e.message); }
// D8-D10: live call (ai.js) card state — the real functions, cut out of ai.js
{
  const ai = read('ai.js');
  const ps = /  function phoneSpeaking\(\) \{[\s\S]*?\n  \}\n/.exec(ai), cs = /  function cardState\(\) \{[\s\S]*?\n  \}\n/.exec(ai);
  check('D8 ai.js has phoneSpeaking() and cardState() uses it', !!(ps && cs && /phoneSpeaking\(\)/.test(cs[0])));
  if (ps && cs) {
    const run = (st, win) => Function('st', 'window', ps[0] + cs[0] + 'return cardState();')(st, win);
    check('D9 live call: the phone greeting (speechSynthesis) sounding → speaking', run({ state: 'on', speaking: false, toolBusy: false }, { speechSynthesis: { speaking: true } }) === 'speaking');
    check('D10 live call: native phone voice sounding → speaking; quiet → listening; AI audio → speaking',
      run({ state: 'on' }, { BAIN_TURNTALK: { _nativeSpeech: () => ({ speaking: true }) } }) === 'speaking'
      && run({ state: 'on', speaking: false }, { speechSynthesis: { speaking: false } }) === 'listening'
      && run({ state: 'on', speaking: true }, {}) === 'speaking'
      && run({ state: 'connecting' }, { speechSynthesis: { speaking: true } }) === 'connecting');
  }
  check('D11 live call: the label words are unchanged (Speaking… / Listening… tap to end)', /'Speaking… tap to end'/.test(ai) && /'Listening… tap to end'/.test(ai));
}

console.log('\nE. Live-call greeting obeys the running-low rules');
{
  const ai = read('ai.js');
  const fn = /  function runningLowGreet\(\) \{[\s\S]*?\n  \}\n/.exec(ai);
  check('E1 live-call greeting asks runninglow.js (the same rules as turn-by-turn)', !!fn && /runningLowGreet\(\) \+/.test(ai));
  check('E2 the live call is told never to bring up running low on its own', /RUNLOW_RULE,/.test(ai) && /never tell the person they are running low/.test(ai) && /device, gadget, player/.test(ai));
  if (fn) try {
    const greet = (win) => Function('window', fn[0] + 'return runningLowGreet();')(win);
    // the real runninglow.js, fresh phone (default = off)
    const h = makeCtx();
    vm.runInContext(read('runninglow.js'), h.ctx, { filename: 'runninglow.js' });
    const RL = h.ctx.BAIN_RUNLOW;
    const g0 = greet({ BAIN_RUNLOW: RL });
    check('E3 default (off): the greeting says NOTHING about running low and forbids it', /Do not mention running low/.test(g0) && !/Just so you know/.test(g0), g0);
    check('E4 no runninglow.js loaded: still forbids it', /Do not mention running low/.test(greet({})));
    const g1 = greet({ BAIN_RUNLOW: { openingLine: () => 'Just so you know, you said you buy milk every week, and you told me you bought it 8 days ago.' } });
    check('E5 when runninglow.js has a line (on, chosen kind, told-bought, due) only that exact line is used', /"Just so you know, you said you buy milk every week/.test(g1) && /nothing more about it/.test(g1));
    check('E6 an MP3 player is "other" — never covered unless "everything I buy" is chosen', typeof RL._categoryOf === 'function' && RL._categoryOf('iPlatinum Q6 mp3 player') === 'other');
  } catch (e) { check('E3-E6 ran', false, e.message); }
}

console.log('\n' + pass + ' passed, ' + fail + ' failed (' + (pass + fail) + ' checks)');
if (fail) console.log('FAILED: ' + failures.join(' | '));
process.exit(fail ? 1 : 0);
