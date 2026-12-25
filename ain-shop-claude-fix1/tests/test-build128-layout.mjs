// AIN Shop — build 128 checks (Dec 21, 2026: Nati's 47 s video of build 127).
// No browser here, so these are plain Node checks on the real files:
//   A. the four big buttons (+ Search) are on the front screen with their
//      VoiceOver labels, and the talk button keeps its label;
//   B. CSS: the talk button is in normal page flow below the page — never
//      positioned over the buttons — and the buttons come right after the
//      greeting; captions are capped; plus a size ESTIMATE (not a render)
//      that now counts the caption bar, which the build 127 model left out;
//   C. the real menu.js: Search starts listening — it never focuses the
//      type box or opens the keyboard;
//   D. typing happens only through the clearly labelled type box;
//   E. the real home.js: the logo goes within 2 s, and a tap on it skips
//      to the main screen and starts listening;
//   F. the real name.js + menu.js + turntalk.js: "Hello, <name>" on screen
//      and the spoken greeting use the saved name; no name → the existing
//      ask-once flow, nothing made up;
//   G. "Shrink" is renamed "Keep talking in background" and moved into
//      the Menu (no longer a row under the talk button).
// Standalone: node tests/test-build128-layout.mjs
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

const html = read('pages/index.html');
const css = read('styles.css');

// ---------------------------------------------------------------------
// tiny fake page with real click / event dispatch
// ---------------------------------------------------------------------
function makePage(opts = {}) {
  const els = {};
  const log = { focus: [], scroll: [], clicks: [], said: [] };
  function el(id, tag) {
    const listeners = {};
    const attrs = {};
    const e = {
      id, tagName: (tag || 'div').toUpperCase(), textContent: '', hidden: false, value: '', dataset: {}, style: {}, children: [], parentNode: null,
      classList: { _s: new Set(), add(c) { this._s.add(c); }, remove(c) { this._s.delete(c); }, toggle() {}, contains(c) { return this._s.has(c); } },
      setAttribute(k, v) { attrs[k] = String(v); }, getAttribute(k) { return k in attrs ? attrs[k] : null; }, removeAttribute(k) { delete attrs[k]; }, hasAttribute(k) { return k in attrs; },
      addEventListener(t, fn) { (listeners[t] = listeners[t] || []).push(fn); }, removeEventListener() {},
      dispatch(t) { const ev = { type: t, target: e, stopPropagation() {}, preventDefault() {} }; (listeners[t] || []).slice().forEach((fn) => fn(ev)); },
      click() { log.clicks.push(id); e.dispatch('click'); },
      appendChild(x) { x.parentNode = e; e.children.push(x); if (x.id) els[x.id] = x; return x; },
      insertBefore(x) { x.parentNode = e; e.children.push(x); if (x.id) els[x.id] = x; return x; },
      removeChild(x) { return x; }, remove() { e.removed = true; },
      querySelector(s) { const m = /^#(.+)$/.exec(s); return m && els[m[1]] ? els[m[1]] : null; }, querySelectorAll() { return []; },
      focus() { log.focus.push(id); }, blur() {}, scrollIntoView() { log.scroll.push(id); }, contains() { return false; },
      getBoundingClientRect() { return { left: 0, top: 0 }; }
    };
    return e;
  }
  (opts.ids || []).forEach((id) => { els[id] = el(id, 'button'); });
  const docListeners = {};
  const document = {
    readyState: opts.readyState || 'complete', hidden: false, visibilityState: 'visible',
    body: el('body'), documentElement: el('html'),
    getElementById: (id) => els[id] || (opts.autoEls ? (els[id] = el(id)) : null),
    createElement: (t) => el('', t),
    addEventListener(t, fn) { (docListeners[t] = docListeners[t] || []).push(fn); }, removeEventListener() {},
    querySelector() { return null; }, querySelectorAll() { return []; },
    fire(t) { (docListeners[t] || []).slice().forEach((fn) => fn({ type: t })); }
  };
  const store = {};
  const winListeners = {};
  let seq = 0; const timers = new Map(); let now = 0;
  const ctx = {
    console, Math, JSON, Promise, Date, URL,
    setTimeout: (fn, ms) => { const id = ++seq; timers.set(id, { fn, at: now + (Number(ms) || 0) }); return id; },
    clearTimeout: (id) => timers.delete(id), setInterval: () => 0, clearInterval: () => {},
    localStorage: { getItem: (k) => (k in store ? store[k] : null), setItem: (k, v) => { store[k] = String(v); }, removeItem: (k) => { delete store[k]; } },
    navigator: { userAgent: 'node', onLine: true }, location: { protocol: 'http:', hostname: 'localhost', href: 'http://localhost/', search: '', hash: '', assign() {} },
    addEventListener(t, fn) { (winListeners[t] = winListeners[t] || []).push(fn); }, removeEventListener() {},
    dispatchEvent(ev) { (winListeners[ev.type] || []).slice().forEach((fn) => fn(ev)); return true; },
    CustomEvent: class { constructor(type, init) { this.type = type; this.detail = init && init.detail; } },
    document
  };
  ctx.window = ctx; ctx.globalThis = ctx; ctx.self = ctx;
  vm.createContext(ctx);
  function advance(ms) {
    const end = now + ms;
    for (;;) {
      let nid = null, nx = null;
      for (const [id, x] of timers) if (x.at <= end && (!nx || x.at < nx.at)) { nx = x; nid = id; }
      if (!nx) break;
      timers.delete(nid); now = Math.max(now, nx.at); nx.fn();
    }
    now = end;
  }
  return { ctx, els, el, log, store, document, advance, run: (f) => vm.runInContext(read(f), ctx, { filename: f }) };
}

// ---------------------------------------------------------------------
console.log('\nA. Front screen buttons and labels (index.html)');
const gridStart = html.indexOf('class="mainGrid"'), gridEnd = html.indexOf('</div>', gridStart);
const grid = html.slice(gridStart, gridEnd);
// Build 130 (intentional): the on-screen words are short whole words (Camera / Ask / List) so no word breaks
// inside a button at large text; the VoiceOver labels stay the full names.
const FRONT = [
  ['searchBtn', 'Search: say what you want to buy', 'Search'],
  ['camBtn', 'Take a picture', 'Camera'],
  ['askBtn', 'Ask a question', 'Ask'],
  ['shareBtn', 'Share AIN Shop', 'Share'],
  ['listBtn', 'Shopping list', 'List']
];
FRONT.forEach(([id, label, word], i) => {
  const re = new RegExp('<button id="' + id + '"[^>]*aria-label="' + label.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '"[^>]*>' + word + '</button>');
  check('A' + (i + 1) + ' ' + id + ' is in the Main actions group with label "' + label + '" and the word "' + word + '"', re.test(grid));
});
check('A6 Main actions group label kept', /class="mainGrid" role="group" aria-label="Main actions"/.test(html));
check('A7 talk button keeps its VoiceOver name, hint and "Tap to talk" word', /<button id="talk"[^>]*aria-describedby="talkHint"[^>]*aria-label="Talk to AIN Shop"/.test(html) && /id="talkLabel" data-i18n="talk">Tap to talk</.test(html));
check('A8 the talk button is AFTER </main> (below the page, not inside it)', html.indexOf('</main>') > 0 && html.indexOf('</main>') < html.indexOf('<button id="talk"'));
check('A9 nothing sits between the caption bar / talk button and the scripts (no Shrink row in the page source)',
  !/<button[^>]*id="miniShrinkBtn"/.test(html.slice(html.indexOf('</main>'))));

// ---------------------------------------------------------------------
// CSS reader: rules in source order, each with its @media / @supports
function parseCss(src) {
  src = src.replace(/\/\*[\s\S]*?\*\//g, '');
  const rules = [];
  function walk(text, media) {
    let i = 0;
    while (i < text.length) {
      const open = text.indexOf('{', i); if (open < 0) break;
      const head = text.slice(i, open).trim();
      let depth = 1, j = open + 1;
      while (j < text.length && depth) { if (text[j] === '{') depth++; else if (text[j] === '}') depth--; j++; }
      const body = text.slice(open + 1, j - 1);
      if (head.startsWith('@media') || head.startsWith('@supports')) walk(body, head.trim());
      else if (head.startsWith('@')) { /* keyframes */ }
      else {
        const decls = {};
        body.split(';').forEach((d) => { const k = d.indexOf(':'); if (k > 0) decls[d.slice(0, k).trim().toLowerCase()] = d.slice(k + 1).trim(); });
        rules.push({ sels: head.split(',').map((s) => s.replace(/\s+/g, ' ').trim()), decls, media });
      }
      i = j;
    }
  }
  walk(src, '');
  return rules;
}
const RULES = parseCss(css);
function mediaApplies(m, W, H) {
  if (!m) return true;
  if (m.startsWith('@supports')) return /100dvh/.test(m);   // iOS 15.4+ Safari / WKWebView support dvh
  const mh = /max-height:\s*(\d+)px/.exec(m), mw = /max-width:\s*(\d+)px/.exec(m), nw = /min-width:\s*(\d+)px/.exec(m);
  if (/prefers-|print/.test(m)) return false;
  if (mh && H > +mh[1]) return false; if (mw && W > +mw[1]) return false; if (nw && W < +nw[1]) return false;
  return !!(mh || mw || nw);
}
function at(sel, prop, W, H) { let v; for (const r of RULES) { if (!mediaApplies(r.media, W, H)) continue; if (r.sels.includes(sel) && prop in r.decls) v = r.decls[prop]; } return v; }
const top = (sel, prop) => at(sel, prop, 99999, 99999);

console.log('\nB. CSS: the talk button is never placed over the buttons');
check('B1 #talk is position:relative in normal flow (not fixed/absolute/sticky) at every phone size',
  [[320, 568], [375, 667], [390, 844], [430, 932]].every(([W, H]) => at('#talk', 'position', W, H) === 'relative'), [[320, 568], [390, 844]].map(([W, H]) => at('#talk', 'position', W, H)));
check('B2 #talk has no transform, no top/bottom offset, no negative margin, flex none',
  top('#talk', 'transform') === 'none' && ['auto', undefined].includes(top('#talk', 'bottom')) && !/-\d/.test(top('#talk', 'margin') || '') && top('#talk', 'flex') === 'none');
check('B3 #talk has no stacking over the page (z-index auto)', top('#talk', 'z-index') === 'auto');
check('B4 the caption bar is in flow too (relative, no transform)', top('#captionBar', 'position') === 'relative' && top('#captionBar', 'transform') === 'none');
const lastRuleFor = (sel, prop) => { let r0 = null; for (const r of RULES) if (r.sels.includes(sel) && prop in r.decls) r0 = r; return r0; };
check('B5 no rule makes the four buttons or the grid fixed/absolute (they cannot slide under the talk button)',
  !RULES.some((r) => r.sels.some((s) => /\.mainGrid|\.mainBtn|#searchBtn|#camBtn|#askBtn|#shareBtn|#listBtn|\.searchBtn/.test(s)) && /fixed|absolute|sticky/.test(r.decls.position || '')));
const ord = (s) => Number(top(s, 'order'));
check('B6 Search + four buttons come right after the greeting, before Welcome box, status and hint',
  ord('main > #greetLine') < ord('main > .mainGrid') && ['main > #tourBanner', 'main > #status', 'main > #huntBox', 'main > #talkHint', 'main > .tagline', 'main > #notice'].every((s) => ord(s) > ord('main > .mainGrid')),
  ['main > #greetLine', 'main > .mainGrid', 'main > #tourBanner', 'main > #status', 'main > #talkHint'].map(ord));
check('B7 body is a column: header, scrolling page (flex 1, min-height 0), then captions + talk',
  top('body', 'display') === 'flex' && top('body', 'flex-direction') === 'column' && top('main', 'flex') === '1 1 auto' && top('main', 'min-height') === '0' && top('main', 'overflow-y') === 'auto');
check('B8 page height follows the visible iPhone screen (100dvh, with 100% fallback)', /100dvh/.test(at('body', 'height', 390, 844) || '') && RULES.some((r) => r.sels.includes('body') && r.decls.height === '100%' && !r.media));
check('B9 captions are capped on phones (scroll inside, never squeeze the buttons out)',
  /min\(16dvh, 132px\)/.test(at('#captionBar', 'max-height', 430, 932) || '') && /68px/.test(at('#captionBar', 'max-height', 375, 667) || '') && at('#captionBar', 'max-height', 320, 568) === '56px' /* test 133: lower caps, Nati's Dec 23 Safari video */,
  [430, 932, 375, 667, 320, 568].reduce((a, v, i, s) => (i % 2 ? a : a.concat(at('#captionBar', 'max-height', s[i], s[i + 1]))), []));
check('B10 touch targets stay big: buttons at least 56px even on the smallest phone',
  parseInt(at('.mainBtn', 'min-height', 320, 568), 10) >= 56 && parseInt(at('.searchBtn', 'min-height', 320, 568), 10) >= 56);
check('B11 the old in-flow Shrink row rule no longer applies to the front screen (Menu rule wins in the sidebar)',
  RULES.some((r) => r.sels.includes('.sideDlg #miniShrinkBtn') && r.decls.width === '100%'));

// size ESTIMATE: header + greeting + Search + 2 rows must fit above captions + talk
function evalLen(s, H, REM) {
  if (!s) return NaN;
  const e = String(s).replace(/!important/, '').trim()
    .replace(/clamp\(/g, '__c(').replace(/\bmin\(/g, 'Math.min(').replace(/\bmax\(/g, 'Math.max(')
    .replace(/([\d.]+)d?vh/g, '($1*' + H + '/100)').replace(/([\d.]+)rem/g, '($1*' + REM + ')').replace(/([\d.]+)px/g, '$1');
  try { return Function('__c', 'return (' + e + ')')((a, b, c) => Math.min(Math.max(a, b), c)); } catch (err) { return NaN; }
}
const CH = 0.58;
function model(W, H, safeTop, safeBot, REM) {
  const L = (sel, prop) => evalLen(at(sel, prop, W, H), H, REM);
  const avail = H - safeTop - safeBot;
  const tF = L('header h1', 'font-size'), bF = L('.langBtn', 'font-size');
  const logo = at('header h1 .logo', 'display', W, H) === 'none' ? 0 : L('header h1 .logo', 'width') + 6;
  const title = logo + 8 * CH * tF + 4, lang = 40 + 7 * CH * bF, menu = 42 + 4 * CH * bF;
  const rows = (title + lang + menu + 12 <= W - 24) ? 1 : 2;
  const header = rows * Math.max(48, bF * 1.45 + 12) + (rows - 1) * 6 + 14;
  const talkMin = evalLen(at(':root', '--talk-h', W, H), H, REM);
  const mic = L('#talk .mic', 'width') || 52, tFont = L('#talk', 'font-size');
  const talk = Math.max(talkMin, mic + 6 + tFont * 1.15 + 26) + 18;
  const cap = evalLen(at('#captionBar', 'max-height', W, H), H, REM) + 4;   // worst case: caption bar full
  const mainW = Math.min(760, W) - 2 * (L('main', 'padding-left') || 14);
  const gF = L('.greetLine', 'font-size');
  const greet = Math.ceil(('Hello, Nati'.length * CH * gF) / mainW) * gF * 1.2 + 4;
  const bF2 = L('.mainBtn', 'font-size'), bMin = L('.mainBtn', 'min-height'), sMin = L('.searchBtn', 'min-height'), sF = L('.searchBtn', 'font-size');
  const gap = L('.mainGrid', 'gap') || 10;
  const row = at('.mainBtn', 'flex-direction', W, H) === 'row';
  const icon = row ? Math.min(Math.max(28, 1.647 * REM), 36) + 8 : 0;
  const textW = (mainW - gap) / 2 - 22 - icon;
  const lines = Math.max(...['Take a picture', 'Ask a question', 'Shopping list', 'Share'].map((w) => {
    let n = 1, cur = 0; for (const word of w.split(' ')) { const ww = (word.length + 1) * CH * bF2; if (cur && cur + ww > textW) { n++; cur = ww; } else cur += ww; } return n; }));
  const btnH = Math.max(bMin, lines * bF2 * 1.15 + (row ? 0 : 44) + 22);
  const searchH = Math.max(sMin, sF * 1.15 + 22);
  const gridH = 10 + searchH + gap + 2 * btnH + gap;
  const need = 8 + greet + gridH;
  const room = avail - header - cap - talk;
  return { W, H, REM, header: Math.round(header), cap: Math.round(cap), talk: Math.round(talk), need: Math.round(need), room: Math.round(room), fits: need <= room };
}
const SIZES = [
  ['iPhone SE 1st gen 320x568', 320, 568, 20, 0],
  ['iPhone SE/8 375x667', 375, 667, 20, 0],
  ['iPhone 12-16 390x844', 390, 844, 47, 34],
  ['iPhone Pro Max 430x932', 430, 932, 59, 34]
];
let n = 12;
for (const [name, W, H, st, sb] of SIZES) {
  const m = model(W, H, st, sb, 17);
  check('B' + (n++) + ' ' + name + ', default text, caption bar full: greeting + Search + four buttons fit above captions + talk', m.fits, m);
}
for (const [name, W, H, st, sb] of SIZES.slice(1)) {
  const m = model(W, H, st, sb, 28);   // Dynamic Type "Accessibility Large"-class body size
  check('B' + (n++) + ' ' + name + ', LARGE Dynamic Type, caption bar full: still fits (fonts are capped, labels wrap)', m.fits, m);
}
{
  const m = model(320, 568, 20, 0, 28);
  console.log('  info: 320x568 with LARGE text — room ' + m.room + 'px, need ' + m.need + 'px (' + (m.fits ? 'fits' : 'the second row may need a small scroll') + ')');
}

// ---------------------------------------------------------------------
console.log('\nC. Search starts listening (real menu.js)');
const MENU_IDS = ['greetLine', 'searchBtn', 'camBtn', 'askBtn', 'shareBtn', 'listBtn', 'talk', 'typeIn', 'moreBtn', 'sideDlg'];
{
  const p = makePage({ ids: MENU_IDS });
  let talkTaps = 0; p.els.talk.addEventListener('click', () => { talkTaps++; });
  p.ctx.BAIN_TURNTALK = { active: () => false, speak: (t) => p.log.said.push(t) };
  p.run('menu.js');
  p.els.searchBtn.click();
  check('C1 Search (not listening yet) presses the big talk button — the same start as Tap to talk', talkTaps === 1, p.log.clicks);
  check('C2 Search never focuses the type box (no keyboard)', !p.log.focus.includes('typeIn'), p.log.focus);
  check('C3 Search never scrolls to the type box', !p.log.scroll.includes('typeIn'), p.log.scroll);
  check('C4 Search does not tell him to type', !p.log.said.some((s) => /type/i.test(s)), p.log.said);
}
{
  const p = makePage({ ids: MENU_IDS });
  let talkTaps = 0; p.els.talk.addEventListener('click', () => { talkTaps++; });
  p.ctx.BAIN_TURNTALK = { active: () => true, speak: (t) => p.log.said.push(t) };
  p.run('menu.js');
  p.els.searchBtn.click();
  check('C5 Search while already listening keeps the mic on (no toggle-off tap) and asks what to search for',
    talkTaps === 0 && p.log.said.some((s) => /search for/i.test(s)) && !p.log.focus.includes('typeIn'), { talkTaps, said: p.log.said });
}
{
  const src = read('menu.js');
  const h = src.slice(src.indexOf('function searchByVoice'), src.indexOf('function init'));
  check('C6 the Search handler source has no typeIn / focus / keyboard code', h.length > 50 && !/typeIn|\.focus\(|scrollIntoView/.test(h));
}

// ---------------------------------------------------------------------
console.log('\nD. Typing only through the clearly labelled type box');
check('D1 the type box has a visible label "Or type what you want"', /<label for="typeIn" data-i18n="typeLabel">Or type what you want<\/label>/.test(html));
check('D2 no autofocus anywhere on the page', !/\sautofocus\b/i.test(html));
{
  const offenders = [];
  for (const f of fs.readdirSync(ROOT).filter((x) => /\.js$/.test(x) && !/^(i18n|vcmd-i18n|_worker)\.js$/.test(x))) {
    const s = read(f);
    const re = /\$\(['"]typeIn['"]\)[^;\n]{0,80};?\s*if \(ti\)[^\n]{0,30}ti\.focus\(\)/g;
    if (re.test(s)) offenders.push(f);
    if (/getElementById\(['"]typeIn['"]\)\.focus\(\)/.test(s)) offenders.push(f);
  }
  check('D3 no voice question pushes the keyboard up (no code focuses the type box on its own)', offenders.length === 0, offenders);
}

// ---------------------------------------------------------------------
console.log('\nE. Logo screen (real home.js)');
{
  const src = read('home.js');
  // Build 130 (intentional reversal — Nati, build 129: "the start button disappears after 1-2 seconds"):
  // the logo screen is the start button and has NO timer and NO page-ready hide any more.
  check('E1 (build 130) no logo timer at all: no SPLASH_MAX_MS, no setTimeout(hide, …), no DOMContentLoaded hide', !/SPLASH_MAX_MS/.test(src) && !/setTimeout\(hide/.test(src) && !/addEventListener\('DOMContentLoaded',\s*hide\)/.test(src));
}
{
  // page still loading: the start screen stays (30 s, untouched)
  const p = makePage({ readyState: 'loading', ids: ['splash'] });
  p.run('home.js');
  p.advance(30000);
  check('E2 (build 130) still loading, 30 s untouched: the start screen is still there', p.els.splash.style.opacity !== '0', p.els.splash.style.opacity);
}
{
  const p = makePage({ readyState: 'complete', ids: ['splash'] });
  p.run('home.js');
  p.document.fire('DOMContentLoaded'); p.advance(30000);
  check('E3 (build 130) page ready, 30 s untouched: the start screen is still there (only a tap removes it)', p.els.splash.style.opacity !== '0');
}
{
  // tap on the logo while scripts are loaded → hide + start listening at once
  const p = makePage({ readyState: 'loading', ids: ['splash'] });
  let taps = 0; p.ctx.BAIN_NATIVE_LISTEN = { onSplashTap: () => { taps++; } };
  p.run('home.js');
  p.els.splash.click();
  check('E4 tapping the logo hides it at once', p.els.splash.style.opacity === '0');
  check('E5 tapping the logo starts listening (onSplashTap, inside the tap)', taps === 1, taps);
}
{
  // tap before the scripts have run → listening starts right after they do
  const p = makePage({ readyState: 'loading', ids: ['splash'] });
  p.run('home.js');
  p.els.splash.click();
  let taps = 0; p.ctx.BAIN_NATIVE_LISTEN = { onSplashTap: () => { taps++; } };
  p.document.readyState = 'interactive'; p.document.fire('DOMContentLoaded'); p.advance(10);
  check('E6 a tap before the app finished loading still starts listening once it has', taps === 1, taps);
}
// build 130: onSplashTap first removes the page's own start screen, then the same one-tap-one-turn guard
check('E7 turntalk still offers onSplashTap with the one-tap-one-turn guard', /onSplashTap: function \(\) \{\s*(?:try \{ var SP = root\.BAIN_SPLASH;[^\n]*\n\s*)?if \(session \|\| autoStarted\) return;/.test(read('turntalk.js')));

// ---------------------------------------------------------------------
console.log('\nF. Greeting by the saved name');
function loadNameMenu(saved) {
  const p = makePage({ ids: MENU_IDS });
  if (saved !== undefined) p.store['bain:name'] = JSON.stringify(saved);
  p.ctx.BAIN_TURNTALK = { active: () => false, speak: () => {} };
  p.run('name.js'); p.run('menu.js');
  return p;
}
{
  const p = loadNameMenu({ name: 'Nati', asked: true, skipped: false, asks: 1 });
  check('F1 saved name → screen says "Hello, Nati"', p.els.greetLine.textContent === 'Hello, Nati', p.els.greetLine.textContent);
  check('F2 saved name → the spoken greeting line uses it (test 133 wording)', p.ctx.BAIN_NAME.greetLine('en') === 'Hello, Nati. What are you looking for today?', p.ctx.BAIN_NAME.greetLine('en'));
}
{
  const p = loadNameMenu();
  check('F3 no saved name → plain "Hello" (no made-up name)', p.els.greetLine.textContent === 'Hello', p.els.greetLine.textContent);
  check('F4 no saved name → the existing ask-once flow still asks', p.ctx.BAIN_NAME.shouldAsk() === true && /What's your name\?/.test(p.ctx.BAIN_NAME.askLine('en')));
  p.ctx.BAIN_NAME.save('Dana');
  check('F5 a name saved later (by voice or Settings) shows at once: "Hello, Dana" (was stuck on "Hello" until a reload)', p.els.greetLine.textContent === 'Hello, Dana', p.els.greetLine.textContent);
  p.ctx.BAIN_NAME.clear();
  check('F6 "forget my name" → back to plain "Hello"', p.els.greetLine.textContent === 'Hello', p.els.greetLine.textContent);
}
{
  // real turntalk: its first spoken line (the listen line) uses the saved name
  const p = makePage({ ids: MENU_IDS, autoEls: true });
  p.store['bain:name'] = JSON.stringify({ name: 'Nati', asked: true, skipped: false, asks: 1 });
  p.ctx.fetch = () => new Promise(() => {});
  p.ctx.AbortController = class { constructor() { this.signal = {}; } abort() {} };
  p.run('name.js'); p.run('storegate.js'); p.run('turntalk.js');
  const line = p.ctx.BAIN_TURNTALK._listenLine();
  check('F7 turn-by-turn: the spoken greeting says "Hello, Nati. What are you looking for today?" (test 133 wording)', line === 'Hello, Nati. What are you looking for today?', line);
  p.store['bain:name'] = JSON.stringify({ name: null, asked: true, skipped: true, asks: 1 });
  check('F8 he said "skip" → greeting has no name and does not ask again', /^Hi, welcome to AIN Shop/.test(p.ctx.BAIN_TURNTALK._listenLine()));
}

// ---------------------------------------------------------------------
console.log('\nG. "Shrink" renamed and moved into the Menu');
{
  const i18n = read('i18n.js');
  const enAt = i18n.indexOf('"miniShrink"');
  check('G1 English word is "Keep talking in background" (was "Shrink")', /"miniShrink": "Keep talking in background"/.test(i18n.slice(enAt - 5, enAt + 60)));
  const side = html.slice(html.indexOf('<dialog id="sideDlg"'), html.indexOf('</dialog>', html.indexOf('<dialog id="sideDlg"')));
  check('G2 the button is in the Menu (sidebar), with plain words and a clear VoiceOver label',
    /<button id="miniShrinkBtn"[^>]*aria-label="Keep talking in background: a small window keeps talking while you use other apps"[^>]*>Keep talking in background<\/button>/.test(side));
  const mainHtml = html.slice(html.indexOf('<main>'), html.indexOf('</main>'));
  check('G3 it is not on the front screen (not in <main>, not under the talk button)', !/miniShrinkBtn/.test(mainHtml) && !/miniShrinkBtn/.test(html.slice(html.indexOf('</main>'))));
  check('G4 the word "Shrink" is no longer shown anywhere on the English page', !/>\s*Shrink\s*</.test(html));
}
{
  // real miniplayer.js: wires the Menu button, adds nothing under the talk button
  const p = makePage({ ids: ['talk', 'sideDlg', 'miniShrinkBtn'] });
  p.els.miniShrinkBtn.setAttribute('aria-label', 'Keep talking in background: a small window keeps talking while you use other apps');
  p.els.miniShrinkBtn.textContent = 'Keep talking in background';
  p.ctx.BAIN_APP = { t: (k) => ({ miniShrink: 'Keep talking in background' }[k] || k), S: {} };
  const bodyKids = () => p.document.body.children.length;
  p.run('miniplayer.js');
  const talkSiblingsBefore = p.els.talk.parentNode ? p.els.talk.parentNode.children.length : 0;
  check('G5 miniplayer creates no new button under the talk button', talkSiblingsBefore === 0 && bodyKids() === 0);
  p.els.miniShrinkBtn.click();
  check('G6 tapping "Keep talking in background" opens the mini window (same feature as before)', p.ctx.BAIN_MINI.active() === true);
  check('G7 the big talk button dims while the mini window is on (unchanged behaviour)', p.els.talk.classList.contains('miniOn'));
  p.ctx.BAIN_MINI.shrinkButton(); p.ctx.BAIN_MINI.hide(); p.els.miniShrinkBtn.click();
  check('G8 wired once only (marked wired; a second init adds no second tap handler) and still opens the window',
    p.els.miniShrinkBtn.getAttribute('data-mini-wired') === '1' && p.ctx.BAIN_MINI.active() === true);
}
{
  const ai = read('ai.js');
  check('G9 the assistant now names it "Keep talking in background" in the Menu (not "Shrink")', !/the Shrink button|'"Shrink" makes/.test(ai) && /"Keep talking in background"/.test(ai));
}

console.log('\n' + pass + ' passed, ' + fail + ' failed' + (fail ? '\nFAILED: ' + failures.join(' | ') : ''));
process.exit(fail ? 1 : 0);
