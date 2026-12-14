// Build 120 chunk A: front page + sidebar + clear symbols.
// Front page: fixed talk button, wide Search, Take a picture /
// Ask a question / Share / Shopping list. Sidebar behind the
// three-line Menu button: My shopping / Stores and deals /
// Help and feedback / Settings, rotor headings, every button a
// big bold symbol (36px) + clear word label >= 20px, 7:1+ contrast.
// Run: node tests/test-sidebar.mjs
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const dir = path.dirname(fileURLToPath(import.meta.url));
const shared = path.join(dir, '..', '..', 'ain-shop-shared', 'web');
const testCopy = path.join(dir, '..', '..', 'ain-shop-v30-fixed-test', 'site');
const read = (base, f) => fs.readFileSync(path.join(base, f), 'utf8');

let pass = 0, fail = 0;
function check(name, cond, extra) {
  if (cond) { pass++; console.log('PASS ' + name); }
  else { fail++; console.log('FAIL ' + name + (extra ? ' — ' + extra : '')); }
}

const FRONT = ['searchBtn', 'camBtn', 'askBtn', 'shareBtn', 'listBtn'];
const SIDE = {
  'My shopping': ['sbListBtn', 'cartBtn', 'familyBtn', 'histBtn', 'watchBtn', 'weeklyBtn', 'remindBtn', 'recipeBtn', 'spentBtn'],
  'Stores and deals': ['bcBtn', 'saleBtn', 'roundupBtn', 'couponBtn', 'nearBtn', 'callBtn', 'ordTrack', 'ordReturn', 'cheaperBtn', 'compareBtn', 'reviewsBtn', 'kosherBtn', 'giftBtn'],
  'Help and feedback': ['helpBtn', 'fbBtn', 'tourBtn', 'deleteBtn'],
  'Settings': ['setBtn', 'sbLangBtn', 'sizesBtn'],
};
const ALL_SIDE = Object.values(SIDE).flat();

function buttonTag(html, id) {
  const m = new RegExp('<button id="' + id + '"[^>]*>([\\s\\S]*?)</button>').exec(html);
  return m ? { tag: m[0].slice(0, m[0].indexOf('>') + 1), inner: m[1] } : null;
}
function contrast(a, b) {
  const lum = (hex) => {
    const c = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)
      .map((v) => (v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4)));
    return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
  };
  const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

for (const [name, base] of [['shared', shared], ['test copy', testCopy]]) {
  const html = read(base, 'pages/index.html');
  const css = read(base, 'styles.css');
  const menu = read(base, 'menu.js');

  // ids unique (moving nodes must not duplicate a button)
  const ids = [...html.matchAll(/ id="([^"]+)"/g)].map((m) => m[1]);
  const dup = ids.filter((id, i) => ids.indexOf(id) !== i);
  check(name + ': all ids unique', dup.length === 0, dup.join(','));

  // three-line Menu button: symbol + word, aria wiring to the sidebar
  const more = buttonTag(html, 'moreBtn');
  check(name + ': Menu button ☰ + word, controls sideDlg, aria-expanded',
    !!more && more.inner.includes('☰') && more.inner.includes('Menu') &&
    more.tag.includes('aria-controls="sideDlg"') && more.tag.includes('aria-expanded="false"') &&
    more.tag.includes('aria-haspopup="dialog"'));

  // sidebar dialog + grouped rotor headings in order
  const sideStart = html.indexOf('<dialog id="sideDlg"');
  const sideEnd = html.indexOf('</dialog>', sideStart);
  const side = html.slice(sideStart, sideEnd);
  check(name + ': sidebar dialog labelled by Menu heading',
    sideStart >= 0 && html.slice(sideStart, sideStart + 120).includes('aria-labelledby="sideH"') &&
    side.includes('<h2 id="sideH" tabindex="-1">Menu</h2>') && side.includes('id="sideClose"'));
  let orderOk = true, last = -1;
  for (const h of Object.keys(SIDE)) {
    const i = side.indexOf('>' + h + '</h2>');
    if (i < 0 || i < last) orderOk = false;
    last = i;
  }
  check(name + ': sidebar sections in order (My shopping/Stores and deals/Help and feedback/Settings)', orderOk);

  // every sidebar button is inside its section; front buttons are not in the sidebar
  for (const [sec, btns] of Object.entries(SIDE)) {
    const secStart = side.indexOf('>' + sec + '</h2>');
    const nextH = side.indexOf('<h2 ', secStart + 1);
    const chunk = side.slice(secStart, nextH < 0 ? undefined : nextH);
    check(name + ': ' + sec + ' holds ' + btns.join(','), btns.every((id) => chunk.includes('id="' + id + '"')));
  }
  check(name + ': front buttons stay on the front page (not in sidebar)',
    FRONT.every((id) => !side.includes('id="' + id + '"') && html.includes('id="' + id + '"')));
  check(name + ': talk button present with state label + hint',
    html.includes('id="talk"') && html.includes('id="talkLabel"') && html.includes('aria-label="Talk to AIN Shop"'));

  // every front/sidebar button: word label + symbol class (never icon-only)
  for (const id of [...FRONT, ...ALL_SIDE]) {
    const b = buttonTag(html, id);
    const label = b ? b.inner.replace(/<[^>]+>/g, '').trim() : '';
    check(name + ': #' + id + ' has word label + symbol',
      !!b && label.length >= 3 && /icoBtn/.test(b.tag) && /aria-label=|data-i18n=/.test(b.tag), b && b.tag);
  }

  // clear symbols: 36px bold mask icons, labels >= 20px
  check(name + ': symbol size 36px, bold stroke icons defined',
    /\.icoBtn::before \{[^}]*width: max\(36px, 2\.118rem\); height: max\(36px, 2\.118rem\)/.test(css) &&
    (css.match(/\.ico-[a-z]+ \{ --ico: url\("data:image\/svg\+xml,/g) || []).length >= 18 &&
    css.includes("stroke-width='3.2'") || css.includes('stroke-width%3D%273.2%27'));
  check(name + ': front/sidebar label sizes >= 20px',
    /\.mainBtn \{[^}]*font-size: max\(25px, 1\.471rem\)/.test(css) && /\.sideBtn \{[^}]*font-size: max\(24px, 1\.412rem\)/.test(css) &&
    /\.moreBtn \{[^}]*font-size: max\(22px, 1\.294rem\)/.test(css) && /\.menuIco \{ font-size: max\(36px, 2\.118rem\)/.test(css));
  check(name + ': contrast white/black and yellow/black >= 7:1',
    contrast('#ffffff', '#000000') >= 7 && contrast('#ffd400', '#000000') >= 7,
    contrast('#ffd400', '#000000').toFixed(1));

  // build 121 Dynamic Type: root = iOS body size, every text size is
  // max(approved px, same in rem) so Larger Text grows it and nothing
  // ever shrinks below the approved large sizes; no plain px font-size
  // left (rem/em sizes already scale).
  check(name + ': Dynamic Type root font -apple-system-body + text-size-adjust 100%',
    /html \{ -webkit-text-size-adjust: 100%; font: -apple-system-body; \}/.test(css));
  check(name + ': no fixed-px font-size left (all max(px, rem) or rem/em)',
    !/font-size: [0-9.]+px/.test(css) &&
    (css.match(/font-size: max\([0-9.]+px, [0-9.]+rem\)/g) || []).length >= 70 &&
    /body \{[^}]*font-size: max\(22px, 1\.294rem\)/.test(css));
  check(name + ': 200% overflow guards (wrap, minmax grid, talk grows taller not sideways)',
    /header \{ flex-wrap: wrap; \}/.test(css) &&
    /\.mainGrid \{ grid-template-columns: repeat\(2, minmax\(0, 1fr\)\); \}/.test(css) &&
    /overflow-wrap: break-word/.test(css) &&
    /main \{ padding-bottom: max\(235px, 14rem\); \}/.test(css));

  // talk button fixed, never moves, >= 180pt tall
  const talkCss = /#talk \{ position: fixed;[^}]*\}/.exec(css);
  check(name + ': talk button fixed bottom-centre, >=180px tall',
    !!talkCss && /bottom:/.test(talkCss[0]) && /left: 50%/.test(talkCss[0]) &&
    /min-height: 1(8[0-9]|9[0-9])px/.test(talkCss[0]), talkCss && talkCss[0]);

  // sidebar drawer styling + settings links
  check(name + ': sidebar drawer is a full-height dialog',
    /dialog\.sideDlg \{[^}]*height: 100dvh/.test(css) && /dialog\.sideDlg::backdrop/.test(css));
  check(name + ': Settings section links privacy/terms/contact/email',
    side.includes('href="/privacy"') && side.includes('href="/terms"') &&
    side.includes('href="/contact"') && side.includes('ainshop.accessible@gmail.com'));

  // menu wiring: every new button dispatched, old ids still wired
  for (const id of ['moreBtn', 'sideClose', 'searchBtn', 'listBtn', 'sbListBtn', 'askBtn', 'shareBtn',
    'cartBtn', 'familyBtn', 'histBtn', 'watchBtn', 'weeklyBtn', 'remindBtn', 'saleBtn', 'roundupBtn',
    'couponBtn', 'nearBtn', 'callBtn', 'giftBtn', 'helpBtn', 'fbBtn', 'tourBtn', 'deleteBtn', 'sbLangBtn',
    'recipeBtn', 'spentBtn', 'cheaperBtn', 'compareBtn', 'reviewsBtn', 'kosherBtn', 'sizesBtn']) {
    check(name + ': menu.js wires #' + id, menu.includes("on('" + id + "'"));
  }
  for (const phrase of ['buy my weekly shop', 'what are my reminders', "what's on sale", 'daily roundup',
    'find me a coupon', 'stores near me', 'replay the tour',
    'how much did i spend this month', 'find me a cheaper one', 'compare these side by side',
    'what are the reviews', 'what kosher symbol does this have', 'what are my sizes']) {
    check(name + ': dispatch phrase "' + phrase + '"', menu.includes("dispatch('" + phrase + "'") || menu.includes('dispatch("' + phrase + '"'));
  }
  check(name + ': dispatch goes through BAIN_COMMANDS.handle(text, typed)',
    menu.includes("C.handle(text, 'typed')"));
  check(name + ': menu.js script loaded', html.includes('<script src="menu.js"></script>'));
}

// ---- behaviour: fake DOM, load menu.js, click things ----
{
  const els = {};
  function mkEl(id) {
    const el = {
      id, tagName: id === 'sideDlg' ? 'DIALOG' : 'BUTTON', open: false, textContent: '',
      attrs: {}, listeners: {}, focused: false, parentNode: null,
      addEventListener(type, fn, capture) { (this.listeners[type] = this.listeners[type] || []).push({ fn, capture: !!capture }); },
      setAttribute(k, v) { this.attrs[k] = v; if (k === 'open') this.open = true; },
      getAttribute(k) { return k in this.attrs ? this.attrs[k] : null; },
      removeAttribute(k) { delete this.attrs[k]; if (k === 'open') this.open = false; },
      focus() { this.focused = true; },
      scrollIntoView() {},
      showModal() { this.open = true; },
      close() { this.open = false; (this.listeners.close || []).forEach((l) => l.fn({})); },
      click() { (this.listeners.click || []).filter((l) => !l.capture).forEach((l) => l.fn({ stopPropagation() {}, target: this })); },
    };
    els[id] = el; return el;
  }
  ['greetLine', 'moreBtn', 'sideDlg', 'sideH', 'sideClose', 'searchBtn', 'typeIn', 'talk', 'listBtn',
    'sbListBtn', 'askBtn', 'shareBtn', 'cartBtn', 'familyBtn', 'histBtn', 'histSec', 'histH', 'watchBtn',
    'weeklyBtn', 'remindBtn', 'saleBtn', 'roundupBtn', 'couponBtn', 'nearBtn', 'callBtn', 'giftBtn',
    'helpBtn', 'fbBtn', 'tourBtn', 'deleteBtn', 'sbLangBtn', 'langTitle', 'setH',
    'recipeBtn', 'spentBtn', 'cheaperBtn', 'compareBtn', 'reviewsBtn', 'kosherBtn', 'sizesBtn'].forEach(mkEl);
  els.histSec.hidden = true;
  const dispatched = [], spoken = [];
  globalThis.window = globalThis;
  globalThis.document = { readyState: 'complete', getElementById: (id) => els[id] || null, addEventListener() {} };
  globalThis.localStorage = { getItem: () => '' };
  globalThis.BAIN_COMMANDS = { handle: (text, mode) => { dispatched.push(text + '|' + mode); return 'ok'; } };
  globalThis.BAIN_BUYWALK = { handleText: () => false };
  globalThis.BAIN_TURNTALK = { active: () => true, speak: (t) => spoken.push(t), startFeedback() {} };
  globalThis.BAIN_APP = { openLang() { dispatched.push('openLang'); }, status() {}, announce() {}, sayNative() {} };
  eval(read(shared, 'menu.js'));
  const M = globalThis.BAIN_MENU;

  els.moreBtn.click();
  check('behaviour: Menu opens sidebar, expanded, focus on heading',
    M.sideOpen() && els.moreBtn.attrs['aria-expanded'] === 'true' && els.sideH.focused);
  // capture-phase close on choosing an item, then its dispatch runs
  const cap = (els.sideDlg.listeners.click || []).filter((l) => l.capture);
  els.weeklyBtn.parentNode = els.sideDlg;
  cap.forEach((l) => l.fn({ target: els.weeklyBtn }));
  els.weeklyBtn.click();
  check('behaviour: choosing Weekly shop closes sidebar + dispatches voice words',
    !M.sideOpen() && dispatched.includes('buy my weekly shop|typed'));
  for (const [id, phrase] of [['saleBtn', "what's on sale|typed"], ['roundupBtn', 'daily roundup|typed'],
    ['couponBtn', 'find me a coupon|typed'], ['nearBtn', 'stores near me|typed'],
    ['remindBtn', 'what are my reminders|typed'], ['tourBtn', 'replay the tour|typed']]) {
    els[id].click();
    check('behaviour: #' + id + ' dispatches "' + phrase + '"', dispatched.includes(phrase));
  }
  els.callBtn.click(); els.giftBtn.click();
  check('behaviour: Call a store / Gift finder ask by voice',
    spoken.some((s) => /Which store should I call/.test(s)) && spoken.some((s) => /Who is the gift for/.test(s)));
  // build 121: the seven commands that had no button
  for (const [id, phrase] of [['spentBtn', 'how much did i spend this month|typed'],
    ['cheaperBtn', 'find me a cheaper one|typed'], ['compareBtn', 'compare these side by side|typed'],
    ['reviewsBtn', 'what are the reviews|typed'], ['kosherBtn', 'what kosher symbol does this have|typed'],
    ['sizesBtn', 'what are my sizes|typed']]) {
    els[id].click();
    check('behaviour: #' + id + ' dispatches "' + phrase + '"', dispatched.includes(phrase));
  }
  els.recipeBtn.click();
  check('behaviour: Recipe to cart asks the dish by voice (recipe flow needs the dish)',
    spoken.some((s) => /What dish\? Say, for example: recipe for/.test(s)));
  els.searchBtn.click();
  check('behaviour: Search focuses the type box', els.typeIn.focused);
  // Esc closes and focus returns to the Menu button
  els.moreBtn.focused = false;
  M.openSide();
  (els.sideDlg.listeners.keydown || []).forEach((l) => l.fn({ key: 'Escape', preventDefault() {} }));
  check('behaviour: Esc closes sidebar, focus back on Menu, expanded=false',
    !M.sideOpen() && els.moreBtn.focused && els.moreBtn.attrs['aria-expanded'] === 'false');
  els.sbLangBtn.click();
  check('behaviour: Language opens the settings/language dialog', dispatched.includes('openLang'));
}

console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
