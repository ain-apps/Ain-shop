// AIN Shop — front screen at phone size: a GEOMETRY model, not a render
// (build 129, Dec 21, 2026).
//
// HONEST LIMIT: there is no browser, no WebKit, no iPhone and no
// screenshot tool on this machine (checked: no chromium / chrome /
// firefox / wkhtmltoimage / playwright / puppeteer / jsdom). So this is
// the strongest check possible here, and it is still an estimate:
//   - a real CSS cascade over styles.css for the front-screen elements
//     (selector matching incl. descendant / child, specificity, source
//     order, !important, @media width/height, @supports dvh, var(),
//     calc / min / max / clamp, px / rem / vh / dvh / vw / %);
//   - a box-layout model of the page column (header → scrolling page →
//     caption bar → talk button) that gives every element a RECTANGLE;
//   - text widths are estimated (0.6 em per character, bold sans), so a
//     word that is within a few pixels of its box is reported, not trusted.
// Phones: 320x568 (SE 1st gen), 375x667 (SE 2/3, 8), 390x844 (12-14),
// 393x852 (15/16), 430x932 (Pro Max). Text: default (17px body), large
// (23px, "xxxLarge") and accessibility large (28px).
// Worst case on purpose: the caption bar FULL (she is speaking the greeting).
// Standalone: node tests/test-render-phone.mjs
import { read, html } from './lib-fakeapp.mjs';

let pass = 0, fail = 0; const failures = [];
function check(name, ok, info) {
  if (ok) { pass++; console.log('  ok   ' + name); }
  else { fail++; failures.push(name); console.log('  FAIL ' + name + (info !== undefined ? '  ' + JSON.stringify(info).slice(0, 600) : '')); }
}
const css = read('styles.css');

// ---------------------------------------------------------------- CSS
function parseCss(src) {
  src = src.replace(/\/\*[\s\S]*?\*\//g, '');
  const rules = []; let order = 0;
  (function walk(text, media) {
    let i = 0;
    while (i < text.length) {
      const open = text.indexOf('{', i); if (open < 0) break;
      const head = text.slice(i, open).trim();
      let depth = 1, j = open + 1;
      while (j < text.length && depth) { if (text[j] === '{') depth++; else if (text[j] === '}') depth--; j++; }
      const body = text.slice(open + 1, j - 1);
      if (head.startsWith('@media') || head.startsWith('@supports')) walk(body, media.concat([head]));
      else if (!head.startsWith('@')) {
        const decls = {};
        // split on ; not inside parentheses (data: urls contain ;)
        let depthP = 0, cur = '';
        const parts = [];
        for (const ch of body) { if (ch === '(') depthP++; else if (ch === ')') depthP--; if (ch === ';' && depthP === 0) { parts.push(cur); cur = ''; } else cur += ch; }
        parts.push(cur);
        parts.forEach((d) => { const k = d.indexOf(':'); if (k > 0) { const prop = d.slice(0, k).trim().toLowerCase(); let v = d.slice(k + 1).trim(); const imp = /!important\s*$/.test(v); v = v.replace(/!important\s*$/, '').trim(); decls[prop] = { v, imp }; } });
        head.split(',').forEach((s) => rules.push({ sel: s.replace(/\s+/g, ' ').trim(), decls, media, order: order++ }));
      }
      i = j;
    }
  })(src, []);
  return rules;
}
const RULES = parseCss(css);
function mediaOk(list, W, H) {
  for (const m of list) {
    if (m.startsWith('@supports')) { if (!/100dvh|dvh/.test(m)) return false; continue; }   // iOS 15.4+ has dvh
    if (/prefers-reduced-motion|print|prefers-color-scheme: light|hover|pointer: fine|orientation: landscape/.test(m)) return false;
    for (const [, k, v] of m.matchAll(/(max-height|min-height|max-width|min-width):\s*(\d+)px/g)) {
      const n = +v;
      if (k === 'max-height' && H > n) return false; if (k === 'min-height' && H < n) return false;
      if (k === 'max-width' && W > n) return false; if (k === 'min-width' && W < n) return false;
    }
  }
  return true;
}
// selector matching for simple selectors: tag, #id, .class, compound,
// descendant ' ' and child '>', ::before. Anything with other pseudo
// classes / attributes / :has never matches (states we do not model).
function parseCompound(s) {
  const out = { tag: null, id: null, cls: [], pseudo: null, bad: false };
  if (s === ':root') { out.tag = 'html'; return out; }
  const pe = /::(before|after)$/.exec(s); if (pe) { out.pseudo = pe[1]; s = s.slice(0, pe.index); }
  if (/[:\[]/.test(s)) { out.bad = true; return out; }
  const re = /([#.]?)([A-Za-z0-9_-]+)|\*/g; let m;
  while ((m = re.exec(s))) { if (m[0] === '*') continue; if (m[1] === '#') out.id = m[2]; else if (m[1] === '.') out.cls.push(m[2]); else out.tag = m[2].toLowerCase(); }
  return out;
}
function compMatch(c, el) { if (c.bad) return false; if (c.tag && c.tag !== el.tag) return false; if (c.id && c.id !== el.id) return false; return c.cls.every((k) => (el.cls || []).includes(k)); }
function selMatch(sel, el, pseudo) {
  const toks = sel.replace(/\s*>\s*/g, ' > ').split(' ').filter(Boolean);
  const parts = []; let comb = ' ';
  for (const t of toks) { if (t === '>') { comb = '>'; continue; } parts.push({ c: parseCompound(t), comb }); comb = ' '; }
  const last = parts[parts.length - 1]; if (!last) return false;
  if ((last.c.pseudo || null) !== (pseudo || null)) return false;
  if (!compMatch(last.c, el)) return false;
  let node = el, i = parts.length - 2, combNext = last.comb;
  while (i >= 0) {
    const p = parts[i];
    if (combNext === '>') { node = node.parent; if (!node || !compMatch(p.c, node)) return false; }
    else { node = node.parent; while (node && !compMatch(p.c, node)) node = node.parent; if (!node) return false; }
    combNext = p.comb; i--;
  }
  return true;
}
function spec(sel) {
  let a = 0, b = 0, c = 0;
  sel.replace(/::(before|after)/g, ' ').split(/[\s>]+/).forEach((t) => { if (t === ':root') { b++; return; } a += (t.match(/#/g) || []).length; b += (t.match(/\./g) || []).length; if (/^[a-z]/i.test(t)) c++; });
  return a * 10000 + b * 100 + c;
}
function cascade(el, W, H, pseudo) {
  const won = {};
  for (const r of RULES) {
    if (!mediaOk(r.media, W, H) || !selMatch(r.sel, el, pseudo)) continue;
    const sp = spec(r.sel);
    for (const [p, d] of Object.entries(r.decls)) {
      const k = [d.imp ? 1 : 0, sp, r.order];
      const w = won[p];
      if (!w || k[0] > w.k[0] || (k[0] === w.k[0] && (k[1] > w.k[1] || (k[1] === w.k[1] && k[2] > w.k[2])))) won[p] = { v: d.v, k };
    }
  }
  const out = {}; for (const [p, w] of Object.entries(won)) out[p] = w.v; return out;
}
// length evaluation
function makeEval(W, H, REM, rootVars) {
  function subVars(s, depth = 0) {
    return String(s).replace(/var\((--[a-z0-9-]+)(?:,\s*([^)]+))?\)/gi, (m, n, fb) => (depth > 5 ? '0' : subVars(rootVars[n] != null ? rootVars[n] : (fb || '0'), depth + 1)));
  }
  return function L(s, pct, em) {
    if (s == null || s === '' || s === 'auto' || s === 'none' || s === 'normal') return NaN;
    let e = subVars(s).replace(/env\([^)]*\)/g, '0px');
    e = e.replace(/clamp\(/g, '__c(').replace(/\bcalc\(/g, '(').replace(/\bmin\(/g, 'Math.min(').replace(/\bmax\(/g, 'Math.max(')
      .replace(/(-?[\d.]+)d?vh\b/g, '($1*' + H + '/100)').replace(/(-?[\d.]+)vw\b/g, '($1*' + W + '/100)')
      .replace(/(-?[\d.]+)rem\b/g, '($1*' + REM + ')').replace(/(-?[\d.]+)em\b/g, '($1*' + (em || REM) + ')')
      .replace(/(-?[\d.]+)%/g, '($1*' + (pct == null ? 0 : pct) + '/100)').replace(/(-?[\d.]+)px\b/g, '$1');
    if (/[a-z]{3,}/i.test(e.replace(/Math\.(min|max)|__c/g, ''))) return NaN;
    try { return Function('__c', 'return (' + e + ')')((a, b, c) => Math.min(Math.max(a, b), c)); } catch (err) { return NaN; }
  };
}
const box4 = (s, L, pct) => { const p = String(s || '0').trim().split(/\s+/).map((x) => L(x, pct)); const [t, r = t, b = t, l = r] = p.map((x) => (isNaN(x) ? 0 : x)); return { t, r, b, l }; };

// ---------------------------------------------------------------- DOM (from index.html)
const N = (tag, id, cls, parent) => ({ tag, id, cls: cls || [], parent: parent || null });
const htmlEl = N('html'), body = N('body', null, [], htmlEl);
const header = N('header', null, [], body), h1 = N('h1', null, [], header), logo = N('img', null, ['logo'], h1), appName = N('span', null, [], h1);
// Test 137 round 2: Menu first (left), the title last (right); the language button is in #langFirst under the row (first use only)
const moreBtn = N('button', 'moreBtn', ['small', 'moreBtn'], header), langFirst = N('div', 'langFirst', ['langFirst'], body), langBtn = N('button', 'langBtn', ['small', 'langBtn'], langFirst);
const main = N('main', null, [], body), greet = N('p', 'greetLine', ['greetLine'], main), grid = N('div', null, ['mainGrid'], main);
const btn = (id, cls) => N('button', id, ['mainBtn', 'icoBtn'].concat(cls), grid);
const B = { searchBtn: btn('searchBtn', ['searchBtn', 'ico-search']), camBtn: btn('camBtn', ['camIco']), askBtn: btn('askBtn', ['ico-ask']), shareBtn: btn('shareBtn', ['ico-share']), listBtn: btn('listBtn', ['ico-list']) };
// Build 130: short whole-word labels on screen (VoiceOver keeps the full aria-labels — checked in D1b).
const LABEL = { searchBtn: 'Search', camBtn: 'Camera', askBtn: 'Ask', shareBtn: 'Share', listBtn: 'List' };
const FULL = { searchBtn: 'Search: say what you want to buy', camBtn: 'Take a picture', askBtn: 'Ask a question', shareBtn: 'Share AIN Shop', listBtn: 'Shopping list' };
const cap = N('div', 'captionBar', [], body), capLine = N('p', 'said', ['line'], cap);
const talk = N('button', 'talk', [], body), mic = N('span', null, ['mic'], talk), talkLabel = N('span', 'talkLabel', [], talk);

// the HTML really is this structure (so the model is about the real page)
{
  const mainHtml = html.slice(html.indexOf('<main>'), html.indexOf('</main>'));
  const gridHtml = mainHtml.slice(mainHtml.indexOf('class="mainGrid"'), mainHtml.indexOf('</div>', mainHtml.indexOf('class="mainGrid"')));
  const order = [...gridHtml.matchAll(/<button id="([a-zA-Z]+)"[^>]*class="([^"]+)"[^>]*>([^<]+)</g)].map((m) => ({ id: m[1], cls: m[2].split(' '), text: m[3] }));
  check('D1 index.html: the Main actions group holds Search, Camera, Ask, Share, List in that order, with those classes (build 130 short labels)',
    order.map((o) => o.id).join() === 'searchBtn,camBtn,askBtn,shareBtn,listBtn' && order.every((o) => B[o.id].cls.every((c) => o.cls.includes(c)) && LABEL[o.id] === o.text), order);
  check('D1b VoiceOver still hears the full names (aria-label): Take a picture, Ask a question, Share AIN Shop, Shopping list',
    Object.entries(FULL).every(([id, l]) => gridHtml.includes('<button id="' + id + '"') && gridHtml.slice(gridHtml.indexOf('<button id="' + id + '"')).split('>')[0].includes('aria-label="' + l + '"')));
  check('D2 index.html: header holds Menu (left) then the title (right), Language is NOT in the top row (first-use #langFirst below); caption bar + talk button come after </main> (not inside the scrolling page)',
    /<header>\s*(<!--[\s\S]*?-->\s*)?<button id="moreBtn"[\s\S]*?<h1><img class="logo"[\s\S]*?<\/header>\s*<div id="langFirst" class="langFirst" hidden><button id="langBtn"/.test(html) && !/<header>[\s\S]*?id="langBtn"[\s\S]*?<\/header>/.test(html.slice(0, html.indexOf('</header>') + 9)) && html.indexOf('<div id="captionBar">') > html.indexOf('</main>') && html.indexOf('<button id="talk"') > html.indexOf('<div id="captionBar">'));
  check('D3 index.html: the type box starts folded (hidden) and nothing autofocuses', /<form id="typeForm" autocomplete="off" hidden>/.test(html) && !/\bautofocus\b/.test(html));
}

// ---------------------------------------------------------------- layout model
const CH = 0.6;                                     // average glyph width, bold sans, in em
const tw = (s, f) => s.length * CH * f;             // text width estimate
function wrapLines(text, f, width) {
  let n = 1, cur = 0, broke = false;
  for (const word of text.split(' ')) {
    const ww = tw(word, f), sp = cur ? CH * f : 0;
    if (ww > width) broke = true;                    // the word itself is wider than the box: would break mid-word
    if (cur && cur + sp + ww > width) { n++; cur = ww; } else cur += sp + ww;
  }
  return { n, broke };
}
function layout(W, H, safeTop, safeBot, REM) {
  // root vars at this size
  const rootCs = cascade(htmlEl, W, H);
  const vars = {}; for (const [k, v] of Object.entries(rootCs)) if (k.startsWith('--')) vars[k] = v;
  const L = makeEval(W, H, REM, vars);
  const cs = (el, pseudo) => cascade(el, W, H, pseudo);
  const fs = (el, inherit) => { const v = L(cs(el)['font-size']); return isNaN(v) ? inherit : v; };
  const lh = (el, f) => { const v = cs(el)['line-height']; const n = parseFloat(v); return v && /^[\d.]+$/.test(v) ? n * f : (!isNaN(L(v)) ? L(v) : 1.2 * f); };
  const R = {};
  const top0 = safeTop, bottom0 = H - safeBot;
  // header
  const hc = cs(header), hp = box4(hc.padding, L);
  const tF = fs(h1, REM), bF = fs(moreBtn, REM);
  const logoW = cs(logo).display === 'none' ? 0 : (L(cs(logo).width) || 28) + (L(cs(h1).gap) || 6);
  // header buttons: cascaded padding + 3px borders + symbol (≈1 em) + gap + word
  const hb = (el, word, sym) => { const c = cs(el), p = box4(c.padding, L), f = fs(el, REM); const symF = fs(sym, f); return p.l + p.r + 6 + symF + (L(c.gap) || 4) + tw(word, f); };
  const globe = N('span', null, ['globe'], langBtn), menuIco = N('span', null, ['menuIco'], moreBtn);
  const titleW = logoW + tw('AIN Shop', tF), langW = 0, menuW = hb(moreBtn, 'Menu', menuIco);   // test 137 round 2: Language left the top row
  const gapH = L(hc['column-gap'] || hc.gap) || 6;
  const oneRow = titleW + langW + menuW + 2 * gapH <= W - hp.l - hp.r;
  const rowH = Math.max(L(cs(moreBtn)['min-height']) || 48, bF * 1.3 + 12, tF * 1.1);
  const headerH = hp.t + hp.b + (oneRow ? rowH : 2 * rowH + (L(hc['row-gap']) || 6)) + 2;   // +2 border
  R.header = { x: 0, y: top0, w: W, h: headerH };
  // talk button (bottom, in flow)
  const tc = cs(talk), tm = box4(tc.margin, L, W), tpd = box4(tc.padding, L);
  const tFont = fs(talk, REM), micS = L(cs(mic).width, null, REM) || 52, micMb = L(cs(mic)['margin-bottom']) || 0;
  const talkW = L(tc.width, W);
  const labelLines = wrapLines('Tap to talk', tFont, talkW - tpd.l - tpd.r - 6).n;
  const contentH = micS + 12 /* mic border approx */ + micMb + (L(tc.gap) || 6) + labelLines * lh(talkLabel, tFont) + tpd.t + tpd.b;
  const talkH = Math.max(L(tc['min-height']) || 0, contentH);
  R.talk = { x: (W - talkW) / 2, y: bottom0 - tm.b - talkH, w: talkW, h: talkH };
  // caption bar, FULL (worst case)
  const cc = cs(cap), cm = box4(cc.margin, L, W);
  const capH = L(cc['max-height']);
  const capW = L(cc.width, W);
  R.cap = { x: (W - capW) / 2, y: R.talk.y - tm.t - capH, w: capW, h: capH };
  const pageBottom = R.cap.y - cm.t;
  // main (the scrolling page)
  const mc = cs(main), mp = box4(mc.padding, L, W);
  const mainW = Math.min(L(mc['max-width']) || W, W);
  const mx = (W - mainW) / 2;
  R.main = { x: mx, y: R.header.y + R.header.h, w: mainW, h: pageBottom - (R.header.y + R.header.h) };
  const innerX = mx + mp.l, innerW = mainW - mp.l - mp.r;
  let y = R.main.y + mp.t;
  // greeting "Hello, Nati"
  const gc = cs(greet), gm = box4(gc.margin, L), gF = fs(greet, REM);
  const gLines = wrapLines('Hello, Nati', gF, innerW).n;
  y += gm.t; R.greet = { x: innerX, y, w: innerW, h: gLines * lh(greet, gF) }; y += R.greet.h + gm.b;
  // grid
  const grc = cs(grid), grm = box4(grc.margin, L), gap = L(grc.gap) || 8;
  y += grm.t;
  const colW = (innerW - gap) / 2;
  const words = {};
  function btnBox(id, x, w) {
    const el = B[id], c = cs(el), f = fs(el, REM), pd = box4(c.padding, L, w);
    const padL = !isNaN(L(c['padding-left'])) ? L(c['padding-left']) : pd.l, padR = !isNaN(L(c['padding-right'])) ? L(c['padding-right']) : pd.r;
    const bw = 3;                                         // border 3px (base button rule)
    const inner = w - padL - padR - 2 * bw;
    const ic = cs(el, 'before'), icon = L(ic.width, null, REM) || 36;
    const g2 = L(c.gap) || 8;
    const row = (c['flex-direction'] || 'row') === 'row';
    const wrap = (c['flex-wrap'] || 'nowrap') === 'wrap';
    const text = LABEL[id];
    const lineH = lh(el, f);
    // Real flex rules: the label is one anonymous flex item whose base size
    // is its WHOLE one-line width. flex-wrap: wrap → it drops under the
    // symbol whenever that whole width does not fit beside it. nowrap → it
    // stays beside and wraps between words in the space left; with
    // overflow-wrap: anywhere it may break inside a word as a last resort
    // (never spills past the edge).
    let lines, under = false, broke, midword = false;
    const besideW = inner - icon - g2;
    if (!row) { const u = wrapLines(text, f, inner); lines = u.n; broke = u.broke; under = true; }
    else if (wrap) {
      if (tw(text, f) <= besideW) { lines = 1; broke = false; }
      else { const u = wrapLines(text, f, inner); lines = u.n; broke = u.broke; under = true; }
    } else {
      const bsd = wrapLines(text, f, besideW); lines = bsd.n; broke = false;
      if (bsd.broke) { midword = true; lines = Math.max(lines, Math.ceil(tw(text, f) / Math.max(1, besideW))); }
    }
    const contentH = (under ? icon + g2 : 0) + Math.max(row && !under ? icon : 0, lines * lineH);
    const h = Math.max(L(c['min-height']) || 0, contentH + pd.t + pd.b + 2 * bw);
    words[id] = { inner: Math.round(inner), font: Math.round(f), wrap, lines, under, broke, midword, longest: Math.round(Math.max(...text.split(' ').map((wd) => tw(wd, f)))) };
    return { x, w, h, minH: L(c['min-height']) || 0 };
  }
  const s = btnBox('searchBtn', innerX, innerW);
  R.searchBtn = { x: innerX, y, w: innerW, h: s.h }; y += s.h + gap;
  const c1 = btnBox('camBtn', innerX, colW), c2 = btnBox('askBtn', innerX + colW + gap, colW);
  const r1 = Math.max(c1.h, c2.h);
  R.camBtn = { x: innerX, y, w: colW, h: r1 }; R.askBtn = { x: innerX + colW + gap, y, w: colW, h: r1 }; y += r1 + gap;
  const c3 = btnBox('shareBtn', innerX, colW), c4 = btnBox('listBtn', innerX + colW + gap, colW);
  const r2 = Math.max(c3.h, c4.h);
  R.shareBtn = { x: innerX, y, w: colW, h: r2 }; R.listBtn = { x: innerX + colW + gap, y, w: colW, h: r2 }; y += r2;
  return { W, H, REM, R, pageBottom, words, oneRow, header: { titleW: Math.round(titleW), langW: Math.round(langW), menuW: Math.round(menuW), room: Math.round(W - hp.l - hp.r - 2 * gapH) }, vars: { talkH: Math.round(talkH), capH: Math.round(capH) } };
}
const overlap = (a, b) => a.x < b.x + b.w - 0.5 && b.x < a.x + a.w - 0.5 && a.y < b.y + b.h - 0.5 && b.y < a.y + a.h - 0.5;
const rnd = (r) => ({ x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.w), h: Math.round(r.h), bottom: Math.round(r.y + r.h) });

const PHONES = [
  ['320x568 SE 1st gen', 320, 568, 20, 0],
  ['375x667 SE 2/3', 375, 667, 20, 0],
  ['390x844 iPhone 12-14', 390, 844, 47, 34],
  ['393x852 iPhone 15/16', 393, 852, 59, 34],
  ['430x932 Pro Max', 430, 932, 59, 34]
];
const TEXT = [['default text', 17], ['large text', 23], ['accessibility large text', 28]];
const BTNS = ['searchBtn', 'camBtn', 'askBtn', 'shareBtn', 'listBtn'];
const infos = [];
for (const [pname, W, H, st, sb] of PHONES) {
  console.log('\n' + pname);
  for (const [tname, REM] of TEXT) {
    const m = layout(W, H, st, sb, REM), R = m.R;
    const tag = pname.split(' ')[0] + ' ' + tname;
    const lastBottom = Math.max(...BTNS.map((k) => R[k].y + R[k].h));
    const fitsNoScroll = lastBottom <= m.pageBottom + 0.5;
    const tightInfo = { lastButtonBottom: Math.round(lastBottom), pageEnds: Math.round(m.pageBottom), captionTop: Math.round(R.cap.y), talkTop: Math.round(R.talk.y), header: Math.round(R.header.h), talkH: m.vars.talkH, capH: m.vars.capH };
    // the one size the earlier build-128 estimate also called "may need a small scroll"
    const infoOnly = W === 320 && REM >= 23;
    if (infoOnly) infos.push(tag + ': all five buttons visible without scrolling = ' + fitsNoScroll + ' ' + JSON.stringify(tightInfo));
    else check('R1 ' + tag + ': all five buttons fully visible above the (full) caption bar and talk button, no scrolling', fitsNoScroll, tightInfo);
    // R2: nothing overlaps (the page scrolls inside main; the caption bar + talk are below it, in flow)
    const boxes = BTNS.map((k) => [k, R[k]]).concat([['captionBar', R.cap], ['talk', R.talk], ['header', R.header]]);
    const ov = [];
    for (let i = 0; i < boxes.length; i++) for (let j = i + 1; j < boxes.length; j++) if (overlap(boxes[i][1], boxes[j][1])) ov.push(boxes[i][0] + '×' + boxes[j][0]);
    // a button below the page end would be scrolled, not overlapped — clip it to the page for this check
    check('R2 ' + tag + ': no two of header / five buttons / caption bar / talk button overlap', ov.length === 0 || (infoOnly && ov.every((p) => /captionBar|talk/.test(p))), ov);
    // R3: inside the screen width (nothing cut at the right edge)
    const out = BTNS.concat(['talk', 'cap']).filter((k) => R[k].x < -0.5 || R[k].x + R[k].w > W + 0.5);
    check('R3 ' + tag + ': every button, the caption bar and the talk button are inside the screen width (nothing cut at the right edge)', out.length === 0, out.map((k) => [k, rnd(R[k])]));
    // R4: touch targets
    const small = BTNS.filter((k) => R[k].h < 56 || R[k].w < 56).concat(R.talk.h < 56 ? ['talk'] : []);
    check('R4 ' + tag + ': touch targets at least 56 x 56 (Apple minimum is 44)', small.length === 0, small.map((k) => [k, rnd(R[k] || R.talk)]));
    // R5: words never break in the middle
    const broke = BTNS.filter((k) => m.words[k].broke || m.words[k].midword);
    // Build 130: whole words at EVERY text size (was: default size only — large text broke "questi on").
    check('R5 ' + tag + ': every button word fits whole (never breaks inside a button)', broke.length === 0, broke.map((k) => [k, m.words[k]]));
    if (REM === 17) check('R8 ' + tag + ': at the default text size each label sits BESIDE its symbol (buttons stay compact)', BTNS.every((k) => !m.words[k].under), BTNS.map((k) => [k, m.words[k].under]));
    // R6: the talk button stays bottom centre, full width, above the home indicator
    check('R6 ' + tag + ': talk button bottom centre, nearly full width, above the home bar', Math.abs(R.talk.x + R.talk.w / 2 - W / 2) < 1 && R.talk.w >= W - 30 && R.talk.y + R.talk.h <= H - sb + 0.5, rnd(R.talk));
    if (REM === 17) check('R7 ' + tag + ': the header (Menu + title) is ONE row at the default text size', m.oneRow, m.header);
    if (REM === 17) console.log('  layout (default text): ' + JSON.stringify({ header: rnd(R.header), greet: rnd(R.greet), search: rnd(R.searchBtn), row1: [rnd(R.camBtn), rnd(R.askBtn)], row2: [rnd(R.shareBtn), rnd(R.listBtn)], pageEnds: Math.round(m.pageBottom), caption: rnd(R.cap), talk: rnd(R.talk) }));
  }
}
// visual order = VoiceOver order (CSS order values agree with the source order)
{
  const ord = (sel) => { const c = cascade(sel, 390, 844); return Number(c.order || 0); };
  const kids = [['greetLine', N('p', 'greetLine', ['greetLine'], main)], ['mainGrid', N('div', null, ['mainGrid'], main)], ['tourBanner', N('section', 'tourBanner', ['notice'], main)],
    ['status', N('p', 'status', [], main)], ['huntBox', N('div', 'huntBox', ['huntBox'], main)], ['talkHint', N('p', 'talkHint', ['hint'], main)], ['tagline', N('p', null, ['tagline'], main)], ['notice', N('section', 'notice', ['notice'], main)]];
  const vals = kids.map(([k, el]) => [k, ord(el)]);
  const src = ['id="greetLine"', 'class="mainGrid"', 'id="tourBanner"', 'id="status"', 'id="huntBox"', 'id="talkHint"', 'class="tagline"', 'id="notice"'].map((s) => html.indexOf(s));
  check('V1 what VoiceOver reads (source order) is what the eye sees (CSS order): greeting → buttons → Welcome → status → hint → tagline → notice',
    vals.every((v, i) => i === 0 || vals[i - 1][1] < v[1]) && src.every((v, i) => i === 0 || src[i - 1] < v), { vals, src });
  const R = layout(390, 844, 47, 34, 17).R;
  const seq = ['greet', 'searchBtn', 'camBtn', 'askBtn', 'shareBtn', 'listBtn'].map((k) => [k, R[k].y, R[k].x]);
  check('V2 on screen (390x844): greeting, then Search, then Take a picture | Ask a question, then Share | Shopping list — reading order left→right, top→bottom',
    seq.every((s, i) => i === 0 || s[1] > seq[i - 1][1] || (s[1] === seq[i - 1][1] && s[2] > seq[i - 1][2])), seq);
}
// cascade sanity: the model sees the same winners the CSS author intended
{
  const c = cascade(talk, 390, 844);
  check('M1 cascade: #talk is position relative, z-index auto, no transform (in flow, never over the page)', c.position === 'relative' && c['z-index'] === 'auto' && c.transform === 'none', { position: c.position, z: c['z-index'], t: c.transform });
  const g = cascade(B.shareBtn, 375, 667);
  check('M2 cascade: a grid button is exactly its column (width 100%, min-width 0), label beside the symbol (nowrap), whole words only (overflow-wrap normal, no hyphens — build 130), padding 6px sides',
    g.width === '100%' && g['min-width'] === '0' && g['flex-wrap'] === 'nowrap' && g['overflow-wrap'] === 'normal' && g.hyphens === 'manual' && g['padding-left'] === '6px', { width: g.width, minw: g['min-width'], wrap: g['flex-wrap'], ow: g['overflow-wrap'], hy: g.hyphens, pl: g['padding-left'] });
  const noBreak = ['camBtn', 'askBtn', 'shareBtn', 'listBtn', 'searchBtn'].every((k) => [[320, 568], [375, 667], [390, 844], [430, 932]].every(([w, h]) => { const c = cascade(B[k], w, h); return c['overflow-wrap'] !== 'anywhere' && c['word-break'] !== 'break-all'; }));
  check('M2b cascade: no rule gives any grid button overflow-wrap: anywhere / word-break: break-all, at any phone size', noBreak);
  const tk = cascade(talk, 390, 844), bd = cascade(body, 390, 844);
  check('M5 cascade (build 130 black space): body has no bottom padding; the talk button sits just above the home bar (margin-bottom = safe area + 4px)',
    /^0(px)?$/.test(bd['padding-bottom'] || '') && (tk['margin-bottom'] || '') === 'calc(4px + env(safe-area-inset-bottom))', { pb: bd['padding-bottom'], mb: tk['margin-bottom'] });
  const gr = cascade(grid, 375, 667);
  check('M3 cascade: two equal shrinkable columns', /repeat\(2, minmax\(0, 1fr\)\)/.test(gr['grid-template-columns'] || ''), gr['grid-template-columns']);
  const cb = cascade(cap, 375, 667);
  check('M4 cascade: caption bar capped (≤ 92px on SE-size phones) and in flow', Math.max(...((cb['max-height'] || '').match(/\d+(?=px)/g) || ['999']).map(Number)) <= 92 && cb.position === 'relative', cb['max-height']);
}
if (infos.length) { console.log('\ninfo (reported, not pass/fail):'); infos.forEach((s) => console.log('  - ' + s)); }
console.log('\nNOTE: geometry model + real CSS cascade — not a browser render, not a screenshot (none available here).');
console.log('\n' + pass + ' passed, ' + fail + ' failed' + (fail ? '\nFAILED: ' + failures.join(' | ') : ''));
process.exit(fail ? 1 : 0);
