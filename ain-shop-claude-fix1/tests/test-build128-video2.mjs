// AIN Shop — build 128, part 2 checks (Nati's Dec 21, 2026 8:36 AM video 2
// of build 127, with VoiceOver). No browser and no iPhone here: plain Node
// checks on the real files, real code run in a sandbox where it can be.
//   A. "Before you start": page source in screen order (VoiceOver order),
//      notice after the buttons, full-width OK, never shown again once OK'd
//      (real home.js + the app.js OK handler);
//   B. Share / Shopping list never cut at the right edge (CSS rules + a
//      word-width ESTIMATE, not a render);
//   C. the type box is folded behind an explicit "Type instead" button
//      (real menu.js) and the page ends above the talk button;
//   D. a bare "Yeah" is never a search (real turntalk.js + intent.js, fake
//      network that never answers — nothing is searched for real);
//   E. one status element: state words stay on the talk card only (the real
//      app.js status function), #status is aria-live polite;
//   F. native wrapper (test copy): logo fallback 2.5 s, build 128, test host.
// Standalone: node tests/test-build128-video2.mjs
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '..');
const WRAP = path.resolve(ROOT, '..', 'ain-shop-ios-wrapper-test127');
const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');
let pass = 0, fail = 0; const failures = [];
function check(name, ok, info) {
  if (ok) { pass++; console.log('  ok   ' + name); }
  else { fail++; failures.push(name); console.log('  FAIL ' + name + (info !== undefined ? '  ' + JSON.stringify(info).slice(0, 400) : '')); }
}
const html = read('pages/index.html');
const css = read('styles.css');

// ---- CSS reader (same as test-build128-layout.mjs) ----
function parseCss(src) {
  src = src.replace(/\/\*[\s\S]*?\*\//g, '');
  const rules = [];
  (function walk(text, media) {
    let i = 0;
    while (i < text.length) {
      const open = text.indexOf('{', i); if (open < 0) break;
      const head = text.slice(i, open).trim();
      let depth = 1, j = open + 1;
      while (j < text.length && depth) { if (text[j] === '{') depth++; else if (text[j] === '}') depth--; j++; }
      const body = text.slice(open + 1, j - 1);
      if (head.startsWith('@media') || head.startsWith('@supports')) walk(body, head);
      else if (!head.startsWith('@')) {
        const decls = {};
        body.split(';').forEach((d) => { const k = d.indexOf(':'); if (k > 0) decls[d.slice(0, k).trim().toLowerCase()] = d.slice(k + 1).trim(); });
        rules.push({ sels: head.split(',').map((s) => s.replace(/\s+/g, ' ').trim()), decls, media });
      }
      i = j;
    }
  })(src, '');
  return rules;
}
const RULES = parseCss(css);
const top = (sel, prop) => { let v; for (const r of RULES) { if (r.media) continue; if (r.sels.includes(sel) && prop in r.decls) v = r.decls[prop]; } return v; };

// ---- tiny fake page ----
function makePage(opts = {}) {
  const els = {}; const log = { focus: [], scroll: [] };
  function el(id, tag) {
    const listeners = {}, attrs = {};
    const e = { id, tagName: (tag || 'div').toUpperCase(), textContent: '', hidden: false, value: '', dataset: {}, style: {}, children: [],
      classList: { _s: new Set(), add(c) { this._s.add(c); }, remove(c) { this._s.delete(c); }, toggle() {}, contains(c) { return this._s.has(c); } },
      setAttribute(k, v) { attrs[k] = String(v); }, getAttribute(k) { return k in attrs ? attrs[k] : null; }, removeAttribute(k) { delete attrs[k]; }, hasAttribute(k) { return k in attrs; },
      addEventListener(t, fn) { (listeners[t] = listeners[t] || []).push(fn); }, removeEventListener() {},
      click() { (listeners.click || []).slice().forEach((fn) => fn({ type: 'click', target: e, stopPropagation() {}, preventDefault() {} })); },
      appendChild(x) { return x; }, remove() {}, querySelector() { return null; }, querySelectorAll() { return []; },
      focus() { log.focus.push(id); }, blur() {}, scrollIntoView() { log.scroll.push(id); }, contains() { return false; } };
    return e;
  }
  (opts.ids || []).forEach((id) => { els[id] = el(id); });
  const store = Object.assign({}, opts.store || {});
  const document = { readyState: 'complete', body: el('body'), documentElement: el('html'),
    getElementById: (id) => els[id] || null, createElement: (t) => el('', t), addEventListener() {}, removeEventListener() {}, querySelector() { return null; }, querySelectorAll() { return []; } };
  const ctx = { console, Math, JSON, Promise, Date, setTimeout: () => 0, clearTimeout() {}, setInterval: () => 0, clearInterval() {},
    localStorage: { getItem: (k) => (k in store ? store[k] : null), setItem: (k, v) => { store[k] = String(v); }, removeItem: (k) => { delete store[k]; } },
    navigator: { userAgent: 'node' }, location: { protocol: 'http:', href: 'http://localhost/' }, addEventListener() {}, removeEventListener() {}, document };
  ctx.window = ctx; ctx.globalThis = ctx; ctx.self = ctx;
  vm.createContext(ctx);
  return { ctx, els, log, store, document, run: (f) => vm.runInContext(read(f), ctx, { filename: f }) };
}

// =====================================================================
console.log('\nA. "Before you start" — reachable, in order, never a wall again');
const mainHtml = html.slice(html.indexOf('<main>'), html.indexOf('</main>'));
const at = (s) => mainHtml.indexOf(s);
const ORDER = ['id="greetLine"', 'class="mainGrid"', 'id="tourBanner"', 'id="status"', 'id="talkHint"', 'class="tagline"', 'id="notice"', 'id="typeShow"'];
check('A1 page source is in screen order (VoiceOver swipes greeting → buttons → Welcome → status → hint → tagline → notice → Type instead)',
  ORDER.every((s, i) => at(s) > 0 && (i === 0 || at(ORDER[i - 1]) < at(s))), ORDER.map(at));
const ord = (s) => Number(top(s, 'order'));
check('A2 the CSS order agrees with the source order (no more read-first / drawn-last)',
  ['main > #greetLine', 'main > .mainGrid', 'main > #tourBanner', 'main > #status', 'main > #talkHint', 'main > .tagline', 'main > #notice'].map(ord).every((v, i, a) => i === 0 || a[i - 1] < v),
  ['main > #greetLine', 'main > .mainGrid', 'main > #tourBanner', 'main > #status', 'main > #talkHint', 'main > .tagline', 'main > #notice'].map(ord));
const notice = mainHtml.slice(at('id="notice"'), mainHtml.indexOf('</section>', at('id="notice"')));
check('A3 notice: heading, its text, links, then "OK, got it" last (logical reading order); nothing removed',
  /<h2 id="noticeH"/.test(notice) && /data-i18n="notice"/.test(notice) && /data-i18n="noticeVoice"/.test(notice) && /href="\/privacy"/.test(notice) &&
  notice.indexOf('id="noticeOk"') > notice.indexOf('data-i18n="noticeVoice"') && /id="noticeOk"[^>]*>OK, got it</.test(notice));
check('A4 the notice comes AFTER Search + the four buttons (never above them)', at('id="notice"') > at('id="listBtn"'));
check('A5 OK is a full-width, tall button that scrolls fully clear of the bottom edge',
  top('#noticeOk', 'width') === '100%' && parseInt(top('#noticeOk', 'min-height'), 10) >= 56 && parseInt(top('#noticeOk', 'scroll-margin-bottom'), 10) >= 20 && top('#noticeOk', 'white-space') === 'normal');
check('A6 the page keeps room at its end (padding + scroll padding), so its last line scrolls fully above the talk button',
  parseInt(top('main', 'padding-bottom'), 10) >= 32 && parseInt(top('main', 'scroll-padding-bottom'), 10) >= 24);
check('A7 a saved OK hides the notice before the page draws (html.noticeSeen rule)', /html\.noticeSeen #notice\s*\{\s*display:\s*none !important/.test(css));
{
  const p = makePage({ store: { 'bain:notice': '1' } }); p.run('home.js');
  const q = makePage(); q.run('home.js');
  check('A8 real home.js: OK saved → html gets noticeSeen at once; never saved → notice shows',
    p.document.documentElement.classList.contains('noticeSeen') && !q.document.documentElement.classList.contains('noticeSeen'));
}
{
  const app = read('app.js');
  const h = /var nb = \$\('noticeOk'\);[^\n]*/.exec(app);
  check('A9 app.js: tapping OK saves it (markNotice → bain:notice=1), hides the notice, marks html.noticeSeen, moves to the talk button',
    !!h && /markNotice\(\)/.test(h[0]) && /\$\('notice'\)\.hidden = true/.test(h[0]) && /classList\.add\('noticeSeen'\)/.test(h[0]) && /\$\('talk'\)\.focus\(\)/.test(h[0]) &&
    /localStorage\.setItem\('bain:notice', '1'\)/.test(app));
}
check('A10 the notice is spoken + marked seen in the first conversation too (ai.js, unchanged)', /if \(first\) APP\(\)\.markNotice\(\);/.test(read('ai.js')));
check('A11 the iPhone wrapper keeps website storage (no non-persistent data store), so OK survives a restart',
  !/nonPersistent|removeData\(/.test(fs.readFileSync(path.join(WRAP, 'AINShop', 'WebView.swift'), 'utf8')));

// =====================================================================
console.log('\nB. Share / Shopping list fully inside the phone width');
check('B1 the grid is exactly the page width, two columns that can shrink', top('.mainGrid', 'width') === '100%' && /minmax\(0, 1fr\)/.test(top('.mainGrid', 'grid-template-columns') || ''));
check('B2 each button is exactly its column wide (width 100%, min-width 0, max-width 100%)',
  top('.mainGrid > .mainBtn', 'width') === '100%' && top('.mainGrid > .mainBtn', 'min-width') === '0' && top('.mainGrid > .mainBtn', 'max-width') === '100%');
// Build 129 (deliberate change, see styles.css "Build 129, part 2" + tests/test-render-phone.mjs):
// flex-wrap: wrap dropped EVERY two-word label under its symbol even at default text (buttons ~100px
// tall, second row cut on SE-size phones). Now the label stays beside the symbol (nowrap) and wraps
// between words; overflow-wrap: anywhere still guarantees it never spills sideways.
check('B3 inside a button the word stays beside the symbol and wraps between words; overflow-wrap anywhere — never spills sideways',
  top('.mainGrid > .mainBtn', 'flex-wrap') === 'nowrap' && top('.mainGrid > .mainBtn', 'overflow-wrap') === 'anywhere' && top('.mainGrid > .mainBtn', 'white-space') === 'normal');
{
  // ESTIMATE: the longest single word must fit its column at the largest
  // (capped) font, on the narrowest phones — otherwise it breaks inside the
  // word (overflow-wrap anywhere) rather than run off the edge.
  const CH = 0.62, font = 24;   // .mainBtn font is capped at 24px on phones (≤ 940px tall)
  const rows = [[320, 10], [375, 14], [390, 14]].map(([W, pad]) => {
    const col = (W - 2 * pad - 8) / 2 - 12 - 6;   // gap 8, button padding 6+6, border 3+3
    const word = Math.round('Shopping'.length * CH * font);
    return { W, col: Math.round(col), word, fits: word <= col };
  });
  check('B4 estimate: "Shopping" (the longest word) fits its half-width button at the largest text, 320/375/390 wide', rows.every((r) => r.fits), rows);
}

// =====================================================================
console.log('\nC. Type box: explicit choice, never cut above the talk button');
check('C1 the type box is folded away at start, behind a "Type instead" button that names it (aria-controls / aria-expanded)',
  /<form id="typeForm" autocomplete="off" hidden>/.test(html) && /<button id="typeShow" type="button"[^>]*aria-controls="typeForm" aria-expanded="false">Type instead<\/button>/.test(html));
check('C2 its visible label is unchanged ("Or type what you want")', /<label for="typeIn" data-i18n="typeLabel">Or type what you want<\/label>/.test(html));
{
  const p = makePage({ ids: ['typeShow', 'typeForm', 'typeIn', 'searchBtn', 'talk', 'greetLine'] });
  p.els.typeForm.hidden = true;
  p.ctx.BAIN_TURNTALK = { active: () => false, speak() {} };
  p.run('menu.js');
  check('C3 real menu.js: loading the page focuses nothing and opens nothing', p.log.focus.length === 0 && p.els.typeForm.hidden === true);
  p.els.searchBtn.click();
  check('C4 Search still never opens the type box or the keyboard', p.els.typeForm.hidden === true && !p.log.focus.includes('typeIn'));
  p.els.typeShow.click();
  check('C5 tapping "Type instead" opens the box, scrolls it fully into view, puts the cursor in it',
    p.els.typeForm.hidden === false && p.log.scroll.includes('typeForm') && p.log.focus.includes('typeIn') && p.els.typeShow.getAttribute('aria-expanded') === 'true');
  p.els.typeShow.click();
  check('C6 tapping it again folds the box away', p.els.typeForm.hidden === true && p.els.typeShow.getAttribute('aria-expanded') === 'false' && p.els.typeShow.textContent === 'Type instead');
}
check('C7 the talk button + captions are in flow BELOW the page (never layered over it)',
  top('#talk', 'position') === 'relative' && top('#captionBar', 'position') === 'relative' && html.indexOf('</main>') < html.indexOf('<button id="talk"'));
check('C8 while typing, the caption bar folds away (more room above the keyboard)', /body:has\(#typeIn:focus\) #captionBar \{ display: none; \}/.test(css));

// =====================================================================
console.log('\nD. A bare "Yeah" is never a search (real turntalk.js + intent.js)');
const TFILES = ['storegate.js', 'intent.js', 'answers.js', 'freshness.js', 'voiceprefs.js', 'helpersend.js', 'turntalk.js'];
const RESULTS = [{ title: 'Nike Pegasus 40', price: 129.99, store: 'Nike', url: 'https://www.nike.com/x' }, { title: 'Brooks Ghost 15', price: 139.95, store: 'REI', url: 'https://www.rei.com/x' },
  { title: 'Hoka Clifton 9', price: 144, store: 'REI', url: 'https://www.rei.com/y' }, { title: 'Asics Novablast', price: 120, store: 'Asics', url: 'https://www.asics.com/x' }];
function voice() {
  const clock = { t: 1_800_000_000_000 };
  class FDate extends Date { constructor(...a) { if (a.length) super(...a); else super(clock.t); } static now() { return clock.t; } }
  let seq = 0; const timers = new Map();
  const advance = (ms) => { const end = clock.t + ms; for (;;) { let nid = null, nx = null; for (const [id, x] of timers) if (x.at <= end && (!nx || x.at < nx.at)) { nx = x; nid = id; } if (!nx) break; timers.delete(nid); clock.t = Math.max(clock.t, nx.at); try { nx.fn(); } catch (e) {} } clock.t = end; };
  const store = {}, fetches = [], spoken = [], cards = [];
  const doc = { readyState: 'complete', hidden: false, body: { dataset: {}, classList: { add() {}, remove() {}, toggle() {}, contains() { return false; } } }, documentElement: {},
    getElementById: (id) => (id === 'talkLabel' ? { set textContent(v) { cards.push(v); }, get textContent() { return cards[cards.length - 1] || ''; } } : null),
    addEventListener() {}, removeEventListener() {}, querySelector() { return null; }, querySelectorAll() { return []; }, createElement: () => ({ appendChild() {} }) };
  const S = { lang: 'en', results: RESULTS.map((p) => Object.assign({}, p)), shown: 1 };
  const ctx = { console, Math, JSON, Promise, URL, URLSearchParams, Date: FDate, encodeURIComponent, decodeURIComponent,
    setTimeout: (fn, ms) => { const id = ++seq; timers.set(id, { fn, at: clock.t + (Number(ms) || 0) }); return id; }, clearTimeout: (id) => timers.delete(id), setInterval: () => 0, clearInterval() {},
    localStorage: { getItem: (k) => (k in store ? store[k] : null), setItem: (k, v) => { store[k] = String(v); }, removeItem: (k) => { delete store[k]; } },
    fetch: (url, o) => { fetches.push({ url: String(url), body: o && o.body ? JSON.parse(o.body) : null }); return new Promise(() => {}); },
    AbortController: class { abort() {} constructor() { this.signal = {}; } }, open: () => null, __AIN_TEST_NAV: () => {},
    BAIN_CONVO: { speak: (t) => spoken.push(String(t)) },
    BAIN_APP: { S, status: () => {}, announce: () => {}, sayNative: () => {}, t: (k) => k, ago: () => '', render() {} } };
  ctx.window = ctx; ctx.globalThis = ctx; ctx.self = ctx;
  vm.createContext(ctx);
  for (const f of TFILES) vm.runInContext(read(f), ctx, { filename: f });   // loaded with no page (as the golden test does) …
  ctx.document = doc;   // … then the card label is watched: setCard reads root.document when it runs
  const TT = ctx.BAIN_TURNTALK;
  TT._specReset(); TT._setSession({ mode: 'web', idleS: 18, idleDefers: 0, stopping: false }); TT._clearSpoken(); TT._resetAckAsk();
  const turns = () => fetches.filter((f) => f.url.indexOf('/api/ai/turn') >= 0);
  const say = (text) => { const n0 = spoken.length; advance(3000); TT._handleFinal(text); advance(50); return spoken.slice(n0).join(' '); };
  return { ctx, TT, S, spoken, fetches, turns, cards, say, advance };
}
{
  const I = (() => { const c = { console }; c.window = c; c.globalThis = c; vm.createContext(c); vm.runInContext(read('intent.js'), c); return c.BAIN_INTENT; })();
  const yes = ['Yeah', 'yeah.', 'yes', 'Yes please', 'yep', 'okay', 'OK sure', 'oh yeah', 'uh-huh', 'yeah yeah', "that's right", 'all right', 'כן'];
  const no = ['yeah, milk', 'yes the red one', 'okay find shoes', 'milk', 'no', 'go ahead and buy it', 'yeah I want red shoes'];
  check('D1 intent.bareAck: yes words alone are bare (' + yes.join(' / ') + ')', yes.every((t) => I.bareAck(t) === true), yes.filter((t) => !I.bareAck(t)));
  check('D2 intent.bareAck: anything naming an item or a request is not', no.every((t) => I.bareAck(t) === false), no.filter((t) => I.bareAck(t)));
}
{
  const v = voice();
  const heard = v.say('Yeah');
  check('D3 "Yeah" alone, no question open → NO search (no /api/ai/turn post)', v.turns().length === 0, v.fetches.map((f) => f.url));
  check('D4 … and she asks "What would you like to buy?" and keeps listening', /(What would you like to buy\?|what are you looking for today\?)/i.test(heard) && !/^Searching/.test(v.cards[v.cards.length - 1] || ''), { heard, card: v.cards[v.cards.length - 1] });
  check('D5 … the card never said Searching', !v.cards.some((c) => /^Searching/.test(c)), v.cards);
  const again = v.say('yeah');
  check('D6 a second "yeah" right after: still no search, and no nagging (asked once per 6 s)', v.turns().length === 0 && !/What would you like/.test(again), again);
  v.advance(7000);
  ['yes', 'yep', 'okay sure', 'yes please', 'yeah yeah'].forEach((w) => v.say(w));
  check('D7 "yes" / "yep" / "okay sure" / "yes please" / "yeah yeah" alone: never a search', v.turns().length === 0, v.turns().map((t) => t.body.text));
}
{
  const v = voice();
  v.TT.speak('Hi Nati, welcome to AIN Shop. What would you like to buy today?');
  v.advance(4000);
  const heard = v.say('yeah');
  check('D8 "yeah" after the greeting ("What would you like…?" is not a yes/no question) → no search, asks', v.turns().length === 0 && /(What would you like to buy\?|what are you looking for today\?)/i.test(heard), heard);
}
{
  const v = voice();
  v.say('yeah, milk');
  const t = v.turns();
  check('D9 "yeah, milk" → searches milk (one post with milk)', t.length === 1 && /milk/i.test(t[0].body.text), t.map((x) => x.body.text));
}
{
  const v = voice();
  v.TT.speak('I found nothing close. Want me to look for red running shoes?');
  v.advance(4000);
  v.say('yeah');
  const t = v.turns();
  check('D10 "yeah" right after her clear yes/no question → confirms it: searches red running shoes (not the word "yeah")',
    t.length === 1 && /red running shoes/.test(t[0].body.text) && !/yeah/i.test(t[0].body.text), t.map((x) => x.body.text));
}
{
  const v = voice();
  v.TT.speak('That was the first one. Want to hear more?');
  v.advance(4000);
  v.say('yes');
  check('D11 "yes" after "Want to hear more?" reads the next ones, no search', v.turns().length === 0 && v.S.shown > 1, { turns: v.turns().length, shown: v.S.shown });
}
{
  const v = voice();
  v.say('black skinny');   // a short fragment: read back "Black skinny — right?"
  const rep = v.TT._pendingRepeat();
  v.advance(6000);
  v.say('yeah');
  const t = v.turns();
  check('D12 "yeah" after the repeat-back "… — right?" confirms it: searches those words', !!rep && t.length === 1 && /black skinny/.test(t[0].body.text), t.map((x) => x.body.text));
}
{
  const v = voice();
  v.TT.speak('Want me to look for red running shoes?');
  v.advance(4000);
  v.say('no thanks, find milk');
  v.advance(2000);
  v.say('yeah');
  check('D13 a question is answered once: a later bare "yeah" does not re-confirm it', v.turns().every((x) => !/red running shoes/.test(x.body.text)), v.turns().map((x) => x.body.text));
}
{
  const v = voice();
  ['Do you want me to add it?', 'Shall I open Walmart?', 'Okay, is that right?', 'Send it to your helper by message? Say yes or no.'].forEach((q) => check('D14 yes/no question: ' + q, v.TT._isYesNoQuestion(q) === true));
  ['What would you like to buy today?', 'Which kind of screws: wood or drywall?', 'How many do you need?', 'I found 3 shoes.'].forEach((q) => check('D15 not a yes/no question: ' + q, v.TT._isYesNoQuestion(q) === false));
}
{
  const v = voice();
  v.TT._specNotePartial('yeah yeah'); v.advance(400); v.TT._specNotePartial('yeah yeah'); v.advance(800);
  check('D16 speculative early search never fires on "yeah yeah"', !v.fetches.some((f) => /\/api\/shop\/search/.test(f.url)), v.fetches.map((f) => f.url));
}
{
  const tt = read('turntalk.js');
  check('D17 the 12 s cap never announces "Looking for yeah." (bare yes skips the ack line)', /spec\.capAck = ackOnly\(spec\.lastPartial\) \? null : ackLine\(spec\.lastPartial\);/.test(tt));
  const ai = read('ai.js');
  check('D18 live call: search_products refuses a bare-yes query before searching, and tells her to ask what to buy',
    ai.indexOf('BAIN_INTENT.bareAck(args.query)') > 0 && ai.indexOf('BAIN_INTENT.bareAck(args.query)') < ai.indexOf('return A.search(args)') && /What would you like to buy\?/.test(ai));
  check('D19 live call: the instructions include the BARE YES rule', /BARE_YES_RULE,/.test(ai) && /BARE YES \(never a search\)/.test(ai));
}

// =====================================================================
console.log('\nE. One status element, clean swap');
check('E1 #status is the one status line: role=status, aria-live polite, aria-atomic (one clean announcement per change)',
  /<p id="status" role="status" aria-live="polite" aria-atomic="true"><\/p>/.test(html) && (html.match(/id="status"/g) || []).length === 1);
{
  const app = read('app.js');
  const m = /  var STATE_WORD = [^\n]*\n  function status\(txt\) \{[\s\S]*?\n  \}\n/.exec(app);
  check('E2 app.js has the state-word filter in status()', !!m);
  if (m) {
    const els = { status: { textContent: '', writes: 0 }, camMsg: { textContent: '' } };
    const st = els.status; let txt = '';
    Object.defineProperty(st, 'textContent', { get() { return txt; }, set(v) { txt = v; st.writes++; } });
    const status = Function('$', m[0] + 'return status;')((id) => els[id] || null);
    status('Found 3 running shoes.');
    const w1 = st.writes;
    status('Found 3 running shoes.');
    check('E3 a message shows; the same message is not re-written (no repeat announcement)', txt === 'Found 3 running shoes.' && st.writes === w1);
    status('Listening…');
    check('E4 "Listening…" never goes into the status line (it lives on the talk card); the old message clears', txt === '');
    status('Speaking… tap to stop'); status('Searching…');
    check('E5 "Speaking… tap to stop" / "Searching…" never go into the status line either', txt === '');
    status('Looking for milk.');
    check('E6 a real message after them shows normally', txt === 'Looking for milk.');
  }
}
check('E7 the talk card label keeps its words and sits on its own line (never over the mic symbol)', top('#talkLabel', 'display') === 'block' && top('#talk .mic', 'flex') === 'none');

// =====================================================================
console.log('\nF. Native wrapper (test copy)');
{
  const cv = fs.readFileSync(path.join(WRAP, 'AINShop', 'ContentView.swift'), 'utf8');
  const pbx = fs.readFileSync(path.join(WRAP, 'AINShop', 'AINShop.xcodeproj', 'project.pbxproj'), 'utf8');
  const wv = fs.readFileSync(path.join(WRAP, 'AINShop', 'WebView.swift'), 'utf8');
  // Build 130 (intentional reversal): the 2.5 s logo fallback is GONE — the start screen stays until tapped.
  check('F1 (build 130) no logo fallback timer at all (was 2.5 s, before that 10 s)', !/asyncAfter/.test(cv) && !/\.now\(\) \+ (2\.5|10)\)/.test(cv));
  check('F2 a tap on the logo still hides it and starts listening', /\.onTapGesture \{ startTapped\(\) \}/.test(cv) && /private func startTapped\(\) \{[\s\S]*?showSplash = false[\s\S]*?\.ainShopSplashTapped/.test(cv));
  // Build 130 (Dec 21): native wrapper changed again → 130; 128 and 129 are on TestFlight and are never reused.
  // Dec 23 2026: one build number for all three platforms is now 132 (130/131 already used) — pin moved 130 → 132.
  // Dec 25 2026 (mic-silence fix): Android native changed → 134 on every platform; 133 is never reused.
  // Dec 27 2026 (learn slowly): 137 on every platform; 136 is never reused.
  check('F3 build number 140 in both configurations (never 127-139 again)', (pbx.match(/CURRENT_PROJECT_VERSION = 148;/g) || []).length === 2 && !/CURRENT_PROJECT_VERSION = 1(2[789]|3[0-9]);/.test(pbx));   // test 142 re-pin
  check('F4 still the TEST site (test-ain-shop)', /static let siteHost = "test-ain-shop\.natimedwed\.workers\.dev"/.test(wv));
}

console.log('\n' + pass + ' passed, ' + fail + ' failed' + (fail ? '\nFAILED: ' + failures.join(' | ') : ''));
process.exit(fail ? 1 : 0);
