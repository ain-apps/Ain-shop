/* AIN Shop — the screen: language, results list, opening the store's page, location. The voice conversation is ai.js. */
(function () {
  'use strict';
  var I = window.BAIN_I18N;
  var S = { lang: 'en', results: [], total: 0, partial: false, query: null, shown: 0, chosen: -1, spot: -1, details: {}, place: null, searchedAt: 0, pendingOpen: null };
  // first visit: the phone's own language list picks one of the 54 (I.pick); after that the person's choice is remembered
  // test 147 (fix 4): a language is never changed silently: with nothing chosen the screen is ENGLISH (the phone's own language list no longer picks one).
  try { var sv = localStorage.getItem('bain:lang'); S.lang = sv && I.LANGS[sv] ? sv : 'en'; } catch (e) { S.lang = 'en'; }
  // test 147 (fix 4): every language change is traced (trace / log only: it never speaks and never changes anything)
  var LANGLOG = [];
  function langLog() { return LANGLOG.slice(); }
  function traceLang(from, to, src) {
    var e = { at: new Date().toISOString(), from: from, to: to, src: String(src || 'unknown') };
    LANGLOG.push(e); while (LANGLOG.length > 20) LANGLOG.shift();
    try { var a = JSON.parse(localStorage.getItem('bain:langlog') || '[]'); if (!Array.isArray(a)) a = []; a.push(e); while (a.length > 20) a.shift(); localStorage.setItem('bain:langlog', JSON.stringify(a)); } catch (e1) {}
    try { var AI = window.BAIN_AI; if (AI && AI._state && AI._state.log && AI._state.log.push) AI._state.log.push('lang ' + from + '->' + to + ' via ' + e.src); } catch (e2) {}
    try { if (window.console && console.info) console.info('[lang]', from, '->', to, e.src); } catch (e3) {}
  }
  var $ = function (id) { return document.getElementById(id); };
  function t(k, v) { return I.t(k, v); }

  function applyLang() {
    I.set(S.lang);
    document.documentElement.lang = S.lang; document.documentElement.dir = I.dir();
    Array.prototype.forEach.call(document.querySelectorAll('[data-i18n]'), function (el) {
      var v = null; try { v = JSON.parse(el.getAttribute('data-i18n-v') || 'null'); } catch (e) {}
      el.textContent = t(el.getAttribute('data-i18n'), v);
    });
    Array.prototype.forEach.call(document.querySelectorAll('[data-i18n-label]'), function (el) { el.setAttribute('aria-label', t(el.getAttribute('data-i18n-label'))); });
    Array.prototype.forEach.call(document.querySelectorAll('[data-i18n-ph]'), function (el) { el.setAttribute('placeholder', t(el.getAttribute('data-i18n-ph'))); });
    langButton();
    if (S.results.length) render();
    if (window.BAIN_HIST) BAIN_HIST.render();
    if (window.BAIN_WATCH) BAIN_WATCH.render();   // v32: price drop alerts
    if (window.BAIN_LOC) BAIN_LOC.render();
    if (window.BAIN_CORR) BAIN_CORR.render();
    // v22: the camera / barcode buttons and the orders panel follow the language at once (they only changed with a results list before,
    // so a language picked by voice or in the list left "Scan barcode" and "Camera: what is this?" in English)
    if (window.BAIN_CO) try { BAIN_CO.render(); } catch (e) {}
    if (window.BAIN_BC) try { BAIN_BC.i18n(); } catch (e) {}
    if (window.BAIN_ORDERS) try { BAIN_ORDERS.render(); } catch (e) {}
    if (window.BAIN_AI) BAIN_AI.ui();
  }
  function setLang(l, src) { l = I.code(l); if (!l) return false; if (l !== S.lang) traceLang(S.lang, l, src); S.lang = l; try { localStorage.setItem('bain:lang', l); } catch (e) {} applyLang(); return l; }

  // ---- the language picker: one big button in the header opens a list of all languages, each written in its own name ----
  function langButton() {
    var b = $('langBtn'); if (!b) return; var L = I.LANGS[S.lang];
    b.textContent = '';
    var g = document.createElement('span'); g.setAttribute('aria-hidden', 'true'); g.className = 'globe'; g.textContent = '🌐'; b.appendChild(g);
    var n = document.createElement('span'); n.className = 'langName'; n.textContent = L.name; n.setAttribute('lang', S.lang); b.appendChild(n);   // build 122: full word, never truncated to "En…" (styles.css)
    b.setAttribute('aria-label', t('langBtnLabel', { name: L.name })); b.setAttribute('aria-haspopup', 'dialog'); b.setAttribute('aria-expanded', langOpen() ? 'true' : 'false');
    try { var lf = $('langFirst'); if (lf) lf.hidden = langChosen(); } catch (e) {}   // test 137 round 2: first-use only
  }
  // Test 137 round 2: a language counts as chosen once he picked one (list or voice)
  // or finished the first welcome on the phone's own language. Then the first-use
  // button is gone for good; Menu → Settings and "speak <language>" stay.
  function langChosen() { try { return !!localStorage.getItem('bain:lang') || localStorage.getItem('bain:notice') === '1'; } catch (e) { return false; } }
  var langOpener = null;
  function langOpen() { var d = $('langDlg'); return !!(d && (d.open || d.getAttribute('data-open') === '1')); }
  // v22: the list is in A–Z order by the name shown (each language's own name; Latin names A–Z first, then the other alphabets)
  function langOrder() {
    var C = null; try { C = new Intl.Collator('en', { sensitivity: 'base' }); } catch (e) {}
    return I.list().slice().sort(function (x, y) { var a = I.LANGS[x].name, b = I.LANGS[y].name; return C ? C.compare(a, b) : (a < b ? -1 : a > b ? 1 : 0); });
  }
  function buildLangList() {
    var ul = $('langList'); if (!ul) return; ul.innerHTML = '';
    langOrder().forEach(function (code) {
      var L = I.LANGS[code], li = document.createElement('li'), b = document.createElement('button');
      b.type = 'button'; b.className = 'langItem'; b.setAttribute('lang', code); b.setAttribute('dir', L.dir); b.setAttribute('data-lang', code);
      b.textContent = L.name;
      if (code === S.lang) { b.setAttribute('aria-current', 'true'); b.className += ' current'; }
      b.addEventListener('click', function (e) { e.stopPropagation(); chooseLang(code); });
      li.appendChild(b); ul.appendChild(li);
    });
  }
  function openLang() {
    var d = $('langDlg'); if (!d) return;
    try { langOpener = document.activeElement && document.activeElement !== document.body ? document.activeElement : null; } catch (e) { langOpener = null; }
    $('langTitle').textContent = t('langTitle'); $('langHint').textContent = t('langHint'); $('langClose').textContent = t('langClose');
    setTexts();
    d.setAttribute('lang', S.lang); d.setAttribute('dir', I.dir());
    buildLangList();
    if (d.showModal) { try { d.showModal(); } catch (e) { d.setAttribute('open', ''); } } else d.setAttribute('open', '');
    d.setAttribute('data-open', '1'); langButton();
    var cur = d.querySelector('.langItem.current') || d.querySelector('.langItem'); if (cur) setTimeout(function () { try { cur.focus({ preventScroll: true }); d.scrollTop = 0; } catch (e) {} }, 30);   // v23: opens at the top, so Settings (delete my data) is in sight; focus stays on the current language
  }
  // v23 (Nati, Oct 31: "I tried to delete my account" from Settings): a Settings part at the top of this dialog with the big delete button.
  // The heading and the no-account line are in English and Hebrew; other languages show only the (translated) button.
  function setTexts() {
    var own = I.LANGS[S.lang] && I.LANGS[S.lang].s, h = $('setH'), b = $('setClear'), n = $('setClearNote'); if (!b) return;
    if (h) { h.hidden = !(own && own.setH); h.textContent = t('setH'); }
    b.textContent = t('clearBtn');
    if (n) { n.hidden = !(own && own.clearNoAcct); n.textContent = t('clearNoAcct'); }
    speedTexts();   // v25
    var sec = $('setSec'); if (sec) { sec.setAttribute('lang', S.lang); if (h && h.hidden) sec.setAttribute('aria-label', t('clearBtn')); else sec.removeAttribute('aria-label'); }
  }
  // v25 (Nati, Nov 1): Response speed — how long a voice call waits after he stops talking (Fast ~300 ms, Normal ~450 ms = default, Slow ~800 ms).
  // Kept on this phone (localStorage bain:speed); ai.js reads it for the turn detection. English + Hebrew labels; other languages show English.
  function speedOf() { var v = ''; try { v = localStorage.getItem('bain:speed') || ''; } catch (e) {} return /^(fast|slow)$/.test(v) ? v : 'normal'; }
  function speedTexts() {
    var box = $('speedSec'); if (!box) return;
    var own = I.LANGS[S.lang] && I.LANGS[S.lang].s && I.LANGS[S.lang].s.speedH; box.setAttribute('lang', own ? S.lang : 'en'); box.setAttribute('dir', own ? I.dir() : 'ltr');
    $('speedH').textContent = t('speedH'); $('speedHint').textContent = t('speedHint');
    var cur = speedOf(), K = { fast: 'speedFast', normal: 'speedNormal', slow: 'speedSlow' };
    Array.prototype.forEach.call(box.querySelectorAll('button[data-speed]'), function (b) { var k = b.getAttribute('data-speed'); b.textContent = t(K[k]); b.setAttribute('aria-pressed', k === cur ? 'true' : 'false'); });
  }
  function setSpeed(k) {
    try { if (k === 'normal') localStorage.removeItem('bain:speed'); else localStorage.setItem('bain:speed', k); } catch (e) {}
    speedTexts();
    var msg = t('speedSet', { s: t({ fast: 'speedFast', normal: 'speedNormal', slow: 'speedSlow' }[k]) }); status(msg); announce(msg);
    if (window.BAIN_AI && BAIN_AI.speedChanged) BAIN_AI.speedChanged();
    return msg;
  }
  // v27: the speed by voice / typed words ("faster", "wait longer", "normal speed", "מהר יותר", "what's my speed?"). Outside a call the phone's own voice says it.
  function speedCmd(v, strict) {
    var k = window.BAIN_INTENT && BAIN_INTENT.speed ? BAIN_INTENT.speed(v, strict) : null; if (!k) return null;
    var msg;
    if (k === 'ask') { msg = t('speedSet', { s: t({ fast: 'speedFast', normal: 'speedNormal', slow: 'speedSlow' }[speedOf()]) }); status(msg); announce(msg); }
    else msg = setSpeed(k);
    return { cmd: k, speed: k === 'ask' ? speedOf() : k, msg: msg };
  }
  function speedTyped(v) { var r = speedCmd(v); if (!r) return false; setTimeout(function () { sayNative(r.msg); }, 400); return true; }
  // v37: the answers mode by voice / typed words ("short answers", "long answers", "tell me more", "what are my answers?"). Outside a call the phone's own voice says it.
  function answersTyped(v) {
    var A = window.BAIN_ANSWERS; if (!A || !A.cmd) return false;
    var r = A.cmd(v); if (!r) return false;
    if (r.cmd === 'detail') { readFullDetail(); return true; }
    setTimeout(function () { sayNative(r.msg); }, 400); return true;
  }
  // v40: the price limit by voice / typed words ("don't show me anything over fifty dollars", "no price limit", "what's my price limit?"). Outside a call the phone's own voice says it.
  function pricelimitTyped(v) {
    var P = window.BAIN_PRICELIMIT; if (!P || !P.cmd) return false;
    var r = P.cmd(v); if (!r) return false;
    setTimeout(function () { sayNative(r.msg); }, 400); return true;
  }
  function readFullDetail() {   // v37: "tell me more" typed outside a call — the phone reads the results on screen in full
    var list = (S.results || []).slice(0, 3);
    if (!list.length) { sayNative(t('noResults')); return; }
    var lines = [t('resultsCount', { n: S.results.length })];
    list.forEach(function (p, i) {
      var bits = [(i + 1) + '. ' + shortName(p), money(p), p.store];
      if (p.rating != null) bits.push(t('stars', { r: p.rating }));
      if (p.in_stock === false) bits.push(t('outStock'));
      else if (p.in_stock === true) bits.push(t('inStock'));
      lines.push(bits.join(', '));
    });
    sayNative(lines.join(' '));
  }
  function closeLang() {
    var d = $('langDlg'); if (!d) return;
    if (d.close && d.open) { try { d.close(); } catch (e) {} } d.removeAttribute('open'); d.setAttribute('data-open', '0');
    langButton();
    // Test 137 round 2: focus goes back to what opened the list (Settings, Menu, or the
    // first-use button) — never to a hidden button, so VoiceOver/TalkBack never get lost.
    try { var back = langOpener && langOpener.isConnected !== false && !langOpener.closest('[hidden]') && !(langOpener.closest('dialog') && !langOpener.closest('dialog').open) ? langOpener : (!($('langFirst') || {}).hidden ? $('langBtn') : $('moreBtn')); langOpener = null; if (back && back.focus) back.focus(); } catch (e) {}
  }
  function chooseLang(code) {
    var before = S.lang; setLang(code, 'picker'); closeLang();
    var msg = t('langChanged', { name: I.LANGS[S.lang].name }); status(msg); announce(msg);
    if (S.lang !== before && window.BAIN_AI && BAIN_AI.active()) BAIN_AI.langChanged(S.lang);
  }
  // Build 128 (Nati's Dec 21 video 2: "Speaking" / "Listening" text overlapped while it changed):
  // the state word (Listening / Speaking / Searching) has ONE home — the big talk card's label.
  // The #status line (role=status, aria-live polite) carries messages only: a bare state word is
  // never written here, so the two never disagree and VoiceOver never says "Listening…" over her
  // voice. A message swaps in whole (one textContent write), and the same text is not re-written.
  var STATE_WORD = /^\s*(listening|speaking|searching)\s*(…|\.\.\.)?\s*(tap to (stop|end))?\s*$/i;
  function status(txt) {
    txt = txt || '';
    if (STATE_WORD.test(txt)) txt = '';   // the old message goes (as before), the state word shows only on the card
    var s = $('status'); if (s && s.textContent !== txt) s.textContent = txt;
    var m = $('camMsg'); if (m && m.textContent !== txt) m.textContent = txt;
  }
  function announce(txt) { var a = $('announce'); if (!a) return; a.textContent = ''; setTimeout(function () { a.textContent = txt; }, 60); }

  function ago(ts) { if (!ts) return ''; var m = Math.round((Date.now() - ts) / 60000); return m < 1 ? t('justNow') : m < 60 ? t('minAgo', { n: m }) : t('hAgo', { n: Math.round(m / 60) }); }
  function money(p) { if (p.price == null) return t('priceUnknown'); try { return new Intl.NumberFormat(I.speech(), { style: 'currency', currency: p.currency || 'USD' }).format(p.price); } catch (e) { return '$' + p.price; } }
  function srcLine(p) { return p.price_source === 'store_page' ? t('priceChecked', { store: p.store, ago: ago(p.checked_at) }) : p.price_source === 'store_api' ? t('priceApi', { store: p.store }) : p.price_source === 'memory' ? t('priceMemory', { ago: ago(p.price_seen_at) }) : t('priceSearch'); }

  function shortName(p) { try { return window.AIN_TEXT ? AIN_TEXT.shortName(p) : String(p.title || ''); } catch (e) { return String(p.title || ''); } }
  // One product's list item. Shared by the single list and the
  // multi-item grouped list (Dec 8): the index i is the product's place
  // in the flat list, so details, chosen and spot stay in step either way.
  function productLi(p, i) {
    var li = document.createElement('li'); li.id = 'p' + i; if (i === S.chosen) li.classList.add('chosen'); if (i === S.spot) { li.classList.add('spot'); li.setAttribute('data-spot', 'kept'); }   // v30: the item being read stays lit
    var d = S.details[i] || {};
    var name = shortName(p), img = null;
    if (p.image && /^https:\/\//.test(p.image)) {   // the store's own product photo (no grey box when there is none)
      img = document.createElement('img'); img.className = 'img'; img.src = p.image; img.loading = 'lazy'; img.decoding = 'async';
      img.alt = ''; img.setAttribute('referrerpolicy', 'no-referrer');   // v21: decorative — the name is the heading just above and the photo description (when asked) is its own line, so a screen reader does not hear the name twice
      img.onerror = function () { this.remove(); li.classList.remove('has-img'); };
      li.classList.add('has-img');
    }
    var box = document.createElement('div');
    var h = document.createElement('h3'); h.className = 'p-title'; h.textContent = name; box.appendChild(h);
    var pr = document.createElement('p'); pr.className = 'p-price'; pr.textContent = money(p) + ' · ' + p.store; box.appendChild(pr);
    var meta = []; if (p.rating != null) meta.push(t('stars', { r: p.rating })); if (p.reviews != null) meta.push(t('reviews', { n: p.reviews })); if (p.in_stock === true) meta.push(t('inStock')); if (p.in_stock === false) meta.push(t('outStock'));
    if (p.brand && name.toLowerCase().indexOf(String(p.brand).toLowerCase()) < 0) meta.unshift(p.brand); if (p.color) meta.push(p.color);
    if (meta.length) { var me = document.createElement('p'); me.className = 'p-meta'; me.textContent = meta.join(' · '); box.appendChild(me); }
    if (p.local) { var lo = document.createElement('p'); lo.className = 'p-meta'; lo.textContent = p.local; box.appendChild(lo); }
    // v14: how fast — only the store page's own words; when the person asked for the fastest way and the page says nothing: check at checkout
    if (p.delivery) { var dl = document.createElement('p'); dl.className = 'p-meta p-del'; dl.textContent = '\uD83D\uDE9A ' + t('delStore', { text: p.delivery }); box.appendChild(dl); }
    else if (S.query && S.query.fast) { var dc = document.createElement('p'); dc.className = 'p-meta p-del none'; dc.textContent = t('delCheck'); box.appendChild(dc); }
    var sl = document.createElement('p'); sl.className = 'p-src ' + p.price_source; sl.textContent = srcLine(p); box.appendChild(sl);
    if (d.looks) { var lk = document.createElement('p'); lk.className = 'p-look'; lk.textContent = d.looks; box.appendChild(lk); }
    var act = document.createElement('div'); act.className = 'p-actions';
    var a = document.createElement('a'); a.className = 'btn'; a.href = p.url; a.target = '_blank'; a.rel = 'noopener noreferrer'; a.textContent = t('openAt', { store: p.store }); a.setAttribute('aria-describedby', 'newTabNote');   // v21: says the store opens in a new tab
    a.addEventListener('click', function () { S.chosen = i; li.classList.add('chosen'); if (window.BAIN_HIST) BAIN_HIST.record(p, 'open'); });
    var dbtn = document.createElement('button'); dbtn.type = 'button'; dbtn.textContent = t('describe'); dbtn.setAttribute('aria-label', t('describe') + ': ' + name);
    dbtn.addEventListener('click', function () { describeOut(i); });
    act.appendChild(a); if (window.BAIN_CO) act.appendChild(BAIN_CO.buyButton(i)); act.appendChild(dbtn);
    li.appendChild(box); if (img) li.appendChild(img); li.appendChild(act);
    return li;
  }

  function render() {
    if (window.BAIN_CO) try { BAIN_CO.render(); } catch (e) {}
    if (window.BAIN_BC) try { BAIN_BC.i18n(); } catch (e) {}
    if (window.BAIN_STORES) try { BAIN_STORES.render(); } catch (e) {}
    var sec = $('resultsSec'), ol = $('results'); if (!sec || !ol) return;
    sec.hidden = !S.results.length && !S.query;
    var qx = S.query ? '\u2068' + S.query.query + '\u2069' : '';   // the search words keep their own direction inside a Hebrew/Arabic sentence
    var atStore = window.BAIN_STORES && BAIN_STORES.active();   // v18: the heading says which store this list belongs to
    $('resultsH').textContent = S.query ? (S.stale ? 'Earlier results (the last search did not work) · ' : '') + (atStore ? '\u2068' + atStore.name + '\u2069 · ' : '') + t('results', { q: qx }) + ' · ' + t('resultsCount', { n: S.total || S.results.length }) : '';   // test 138: an old list shown after an error says so   // v34: the heading says how many good results were found in total, not just how many are on this page
    var sk = document.querySelector('a.skip');   // the skip link exists only once there are results to skip to (never "Results for “”")
    if (sk) { sk.hidden = !S.query; sk.textContent = S.query ? t('results', { q: qx }) : ''; }
    $('where').textContent = S.query && S.query.near ? t('where', { place: S.query.near }) : '';
    ol.innerHTML = '';
    // Test 137: a new search is running — only its "Searching for X…" line shows (the old list is hidden, not lost).
    if (S.askStore) { sec.hidden = false; $('resultsH').textContent = S.askStore.line; var la = document.createElement('li'); la.className = 'searching-now asking-store'; la.setAttribute('aria-live', 'polite'); la.textContent = S.askStore.line; ol.appendChild(la); return; }   // test 147 (fix 3)
    if (S.pendingQ) { sec.hidden = false; $('resultsH').textContent = t('searching'); var lp = document.createElement('li'); lp.className = 'searching-now'; lp.setAttribute('aria-live', 'polite'); lp.textContent = t('searching') + ' \u2068' + S.pendingQ + '\u2069'; ol.appendChild(lp); return; }
    // Multi-item search (Dec 8): each item's list under its own heading,
    // with its own count; an item with nothing found says so under its
    // heading instead of vanishing. The running index keeps product ids,
    // details, chosen and spot in step with the flat list, exactly as
    // the single list does below.
    if (S.groups && S.groups.length) {
      var gIdx = 0;
      S.groups.forEach(function (g) {
        var prods = Array.isArray(g.products) ? g.products : [];
        var gTotal = (typeof g.total === 'number' ? g.total : prods.length);
        var gh = document.createElement('li'); gh.className = 'group-h';
        var hh = document.createElement('h3'); hh.textContent = (g.query || '') + ' · ' + t('resultsCount', { n: gTotal }); gh.appendChild(hh); ol.appendChild(gh);
        if (!prods.length) { var li0 = document.createElement('li'); li0.textContent = t('noResults'); ol.appendChild(li0); return; }
        prods.forEach(function (p) {
          try { ol.appendChild(productLi(p, gIdx++)); } catch (e) {}
        });
      });
      return;
    }
    if (S.query && !S.results.length) { var li0 = document.createElement('li'); li0.textContent = t('noResults'); ol.appendChild(li0); return; }
    S.results.forEach(function (p, i) {
      // Dec 6 fix 4 (empty screen): one bad item must never blank the whole list — skip it and show the rest.
      try { ol.appendChild(productLi(p, i)); } catch (e) {}
    });
  }

  // ---- data from the server ----
  function postJSON(path, body, ms) {
    var c = window.AbortController ? new AbortController() : null, tm = c ? setTimeout(function () { c.abort(); }, ms || 45000) : null;
    return fetch(path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), signal: c ? c.signal : undefined })
      .then(function (r) { return r.json().catch(function () { return { error: 'bad_answer' }; }).then(function (j) { j._status = r.status; return j; }); })
      .catch(function (e) { return { error: e && e.name === 'AbortError' ? 'timeout' : 'offline' }; })
      .then(function (j) { if (tm) clearTimeout(tm); return j; });
  }
  function searchBody(args, raw) {
    // raw = a background check (price drops): no store move, no place change — the person stays where they are
    if (!raw && window.BAIN_STORES) args = BAIN_STORES.scope(Object.assign({}, args));   // v18: each store keeps its own place; a search made at a store stays in that store
    var body = { query: args.query, stores: args.stores || [], exclude_stores: args.exclude_stores || [], min_price: args.min_price, max_price: args.max_price, near: args.near || '', near_me: !!args.near_me, country: args.country || 'US', currency: args.currency || 'USD' };
    // v40 (price limit): the saved limit applies to every search that does
    // not name its own budget — never to a background price-drop check,
    // which has its own target price.
    if (!raw && window.BAIN_PRICELIMIT) { try { BAIN_PRICELIMIT.applyToArgs(body, false); } catch (e) {} }
    // build 120: Settings excluded stores apply to every search; a store
    // named on purpose in this search overrides the setting this once.
    if (!raw && window.BAIN_EXCLUDED) { try { body.exclude_stores = BAIN_EXCLUDED.applyToExclude(body.exclude_stores, body.stores); } catch (e) {} }
    // v14: the saved ZIP (only the ZIP/town, from location.js) goes with a fastest-delivery / pickup / near-me search, and with every search once allowed
    if (args.fast) body.fast = args.fast === 'pickup' ? 'pickup' : 'delivery';
    // v32: a price-drop check asks for a genuinely fresh search — the server skips its cache read and write for it (never a cached answer)
    if (args.fresh) body.fresh = true;
    if (args.broad_ok) body.broad_ok = true;
    if (args.recipe && typeof args.recipe === 'string') body.recipe = args.recipe.slice(0, 60);   // test 137: a dish -> its ingredients, all searched at once in grocery stores (server shopSearch)   // build 121: type question asked, answered "any/all" — search the broad item, never re-ask
    var la = window.BAIN_LOC && BAIN_LOC.args();
    if (la && la.zip && !body.near && BAIN_LOC.consent() !== 'no') { body.zip = la.zip; body.loc = la.loc; }   // test 144: saved ZIP with every search (nearest Kroger); a saved ZIP was typed/allowed, consent 'no' still blocks
    if (!body.near && !body.zip && args.near_me && S.place) { body.near = [S.place.city, S.place.region, S.place.country].filter(Boolean).join(', '); body.loc = { city: S.place.city, region: S.place.region, country: S.place.country }; }
    return body;
  }
  // v34: the same ranking for the first answer and for the rest when they fill in — favorite stores first (nothing removed), then the feedback nudge
  function rankResults(list) {
    try { if (window.BAIN_FAVORITES && BAIN_FAVORITES.isFavorite) { var _f = list.filter(function (p) { return BAIN_FAVORITES.isFavorite(p.store); }); var _o = list.filter(function (p) { return !BAIN_FAVORITES.isFavorite(p.store); }); if (_f.length && _o.length) list = _f.concat(_o); } } catch (e) {}
    try { if (window.BAIN_PROFILE && BAIN_PROFILE.rankResults) list = BAIN_PROFILE.rankResults(list); } catch (e) {}   // Dec 24: liked brands first, disliked last — memory on only, nothing removed
    try { if (window.BAIN_FEED && BAIN_FEED.ranked) list = BAIN_FEED.ranked(list); } catch (e) {}
    return list;
  }
  // Phase 2 (feature 72): each item's own list when the answer is a list of items
  function groupsOf(j) {
    return (j && j.multi && Array.isArray(j.results) && j.results.length > 1) ? j.results.map(function (g) { return { query: g.asked || g.query || '', products: Array.isArray(g.products) ? g.products.slice() : [], total: typeof g.total === 'number' ? g.total : (g.products || []).length, partial: !!g.partial }; }) : null;
  }
  var fillSeq = 0;   // v34: a new search cancels the fill-in still asking for the last one
  // v34 (speed): the first answer came back early (partial:true) while the rest
  // are still being checked — ask for the same search again every few seconds.
  // Each ask is a free cache hit until the full list lands, then the list grows
  // in place: the top 3 already spoken stay where they are, the rest appear
  // below them and by asking for more.
  function fillIn(body) {
    body = Object.assign({}, body, { broad_ok: true });   // build 121: a fill-in re-searches what already searched — never a type question mid-fill
    var seq = ++fillSeq, tries = 0;
    (function poll() {
      if (seq !== fillSeq || tries++ >= 11) { if (seq === fillSeq) S.partial = false; return; }   // about 45 seconds, then stop asking
      setTimeout(function () {
        if (seq !== fillSeq) return;
        postJSON('/api/shop/search', body, 50000).then(function (j2) {
          if (seq !== fillSeq) return;
          if (!j2 || j2.error || j2.clarify) { S.partial = false; return; }
          if (j2.partial) { poll(); return; }
          S.groups = groupsOf(j2);   // Phase 2: a list's items fill in under their own headings
          S.results = S.groups ? (j2.products || []) : rankResults(j2.products || []);
          S.total = (typeof j2.total === 'number' && j2.total >= 0) ? j2.total : S.results.length;
          S.partial = false;
          try { if (window.BAIN_PRICEHIST) BAIN_PRICEHIST.recordMany(S.results); } catch (e) {}   // v36: the filled-in rest count as prices seen too
          try { if (window.BAIN_MINI) BAIN_MINI.update(); } catch (e) {}   // v36
          try { if (window.BAIN_CONVO && BAIN_CONVO.rememberSearch) BAIN_CONVO.rememberSearch(S.query.query || body.query, S.results); } catch (e) {}
          render(); status(t('resultsCount', { n: S.total || S.results.length }));
          if (window.BAIN_AI && BAIN_AI.resultsIn) try { BAIN_AI.resultsIn(); } catch (e) {}
          if (window.BAIN_AI && BAIN_AI.moreIn) try { BAIN_AI.moreIn(S.total); } catch (e) {}   // the voice hears the rest arrived, next time they ask for more
        });
      }, 4000);
    })();
  }
  // Phase 2 (Dec 20, "results not read aloud"): every search outcome on
  // the typed/menu path is spoken — results (count + top 3), a widened
  // search, a list of items, zero, an error. In a live call the model
  // reads them (ai.js watchdog covers its silence); in a turn session
  // postTurn speaks them — never two voices at once. A zero answer waits
  // one tick: the typed box may ask its "did you mean" question instead
  // (it clears S._zeroLine), so the person never hears two lines.
  function speakOutcome(r, isError) {
    try {
      var inCall = window.BAIN_AI && BAIN_AI.active();
      var inTurn = window.BAIN_TURNTALK && BAIN_TURNTALK.active && BAIN_TURNTALK.active();
      if (inCall || inTurn) return;
      var TT2 = window.BAIN_TURNTALK;
      var line = (TT2 && TT2._resultsSpeech) ? TT2._resultsSpeech(r) : (isError ? t('noResults') : t('resultsCount', { n: r.total || (r.products || []).length }));
      if (!line) return;
      var say = function (x) { if (TT2 && TT2._speakChecked) TT2._speakChecked(x); else sayNative(x); };
      var empty = !isError && !((r.products || []).length);
      if (!empty) { S._zeroLine = null; say(line); return; }
      S._zeroLine = line;
      setTimeout(function () { if (S._zeroLine === line) { S._zeroLine = null; say(line); } }, 0);
    } catch (eSp) {}
  }
  // Apply-five items 4 + 5 (Dec 22, 2026): the breath while a typed/menu
  // search runs (a turn session runs its own in turntalk.js; the live call
  // never plays it — its mic could hear it), and the felt "results ready" /
  // "couldn't find" patterns. gapThen(): the breath fades + short silence
  // before the voice, never over it.
  function inTurn() { try { var TT = window.BAIN_TURNTALK; return !!(TT && TT.active && TT.active()); } catch (e) { return false; } }
  function waitStart() { try { if (!inTurn() && window.BAIN_WAITSOUND) BAIN_WAITSOUND.start('search'); } catch (e) {} }
  function waitStop(why) { try { return (!inTurn() && window.BAIN_WAITSOUND) ? (BAIN_WAITSOUND.stop(why) || 0) : 0; } catch (e) { return 0; } }
  function cue(kind) { try { if (!inTurn() && window.BAIN_CUES) BAIN_CUES.fire(kind); } catch (e) {} }
  function gapThen(gap, fn) { if (gap > 0) setTimeout(fn, gap); else fn(); }
  // Test 138 (Rule 6, Nati decision 4): at a store (store mode), a list or a recipe asks ONCE
  // "<store> only, or all stores?" before searching — the lock never silently narrows a grocery
  // list (dd316: four vegetables searched at Amazon only). Every locked search carries
  // store_scope so each voice mode says "at <store> only". Same path for the live call, the
  // phone voice and the typed box (they all search through here).
  function isListArgs(a) {
    if (a && typeof a.recipe === 'string' && a.recipe.trim()) return true;
    var parts = String((a && a.query) || '').split(/\s*(?:,|\band\b|&|\+)\s*/i).filter(function (x) { return x && x.trim().length > 1; });
    return parts.length >= 2;
  }
  function lockedStore(a) {
    try {
      var SS = window.BAIN_STORES; if (!SS || !SS.active) return null;
      var act = SS.active(); if (!act || !act.name) return null;
      if (a.all_stores || (a.stores || []).filter(Boolean).length) return null;
      if ((a.exclude_stores || []).some(function (x) { return SS.same(act.name, x); })) return null;
      return act.name;
    } catch (e) { return null; }
  }
  // Test 139 (R6): ONE memory per store lock for every mode (typed, live call, turn-by-turn): the
  // question is asked once per lock, never every turn; his answer is kept for that lock
  // ('only' = keep searching that store, said each time; 'all' = the lock is let go). Asked and not
  // answered counts as asked — the next list stays in the store and says so ("At Amazon only.").
  S.storeChoiceFor = S.storeChoiceFor || {};
  function lockKey(lock) { return String(lock || '').toLowerCase(); }
  function storeChoiceFor(lock) { return S.storeChoiceFor[lockKey(lock)] || null; }
  function rememberStoreChoice(lock, kind) { if (lock) S.storeChoiceFor[lockKey(lock)] = kind; }
  // his answer to the question: 'all' | 'only' | null (pure; the same rule for every mode)
  function storeChoiceKind(text, storeName) {
    var tx = String(text || '').toLowerCase().trim(), SS = window.BAIN_STORES;
    if (/\b(all|every|everywhere|all the stores|other stores|grocery stores)\b/.test(tx)) return 'all';
    // test 147 (fix 2): "general" and a bare "Kroger" (the grocery source, not a store the person is locked to) mean ALL stores
    var bare = tx.replace(/\b(please|um|uh|okay|ok|yes|yeah|the|any|in|at)\b/g, '').replace(/[^\p{L}\p{N}\s]/gu, ' ').replace(/\s+/g, ' ').trim();
    if (/\bgeneral(?:ly)?\b/.test(tx) || /^(?:kroger|krogers|kroger stores?|kroger and others?)$/.test(bare)) return /\b(only|just)\b/.test(tx) && storeName && SS && SS.same && SS.same('kroger', storeName) ? 'only' : 'all';
    if (storeName && (/\b(only|just)\b/.test(tx) || (SS && SS.same && SS.same(tx.replace(/\b(only|just|please)\b/g, '').trim(), storeName)))) return 'only';
    return null;
  }
  // test 147 (fix 3): while "<store> only, or all stores?" is open the old results are hidden (render shows only the question)
  function askingStore(store, line) { S.askStore = store ? { store: String(store), line: String(line || '') } : null; try { render(); } catch (e) {} try { if (window.BAIN_MINI) BAIN_MINI.update(); } catch (e2) {} }
  function storeAskLine(lock) { return window.BAIN_LINES.line('store_ask', { store: lock }); }   // test 139 (R7): the one shared table
  function search(args) {
    var lock = lockedStore(args || {});
    if (lock && isListArgs(args) && !args.store_choice_done && !storeChoiceFor(lock)) {
      rememberStoreChoice(lock, 'asked');
      S.pendingStoreChoice = Object.assign({}, args);
      var q138 = storeAskLine(lock);
      askingStore(lock, q138);   // test 147 (fix 3): the old list is hidden while the question is open
      status(q138);
      return Promise.resolve({ store_choice: lock, say: q138, products: [], total: 0 });
    }
    S.pendingStoreChoice = null; askingStore(null);
    status(t('searching'));
    var body = searchBody(args);
    // Test 137 (gift video: the old card stayed on screen while she said she
    // was looking for something else): a new search hides the old list at
    // once behind one "Searching for X…" line and stops its fill-in. The old
    // list is kept, not deleted: an error brings it back as it was.
    S.pendingQ = String(args.query || '').slice(0, 80) || null;
    fillSeq++;
    try { render(); } catch (eR) {}
    try { if (window.BAIN_MINI) BAIN_MINI.update(); } catch (eM) {}
    waitStart();
    try { if (window.BAIN_AI && BAIN_AI.stateChange) BAIN_AI.stateChange('search'); } catch (eSC) {}   // test 138 (Rule 1): one state-change path
    return postJSON('/api/shop/search', body, 50000).then(function (j) {
      S.pendingQ = null;
      try { if (window.BAIN_AI && BAIN_AI.stateChange) BAIN_AI.stateChange(j && j.error ? 'error' : 'results'); } catch (eSC2) {}
      var named147 = !lock && args && Array.isArray(args.stores) && args.stores.filter(Boolean).length === 1 ? String(args.stores.filter(Boolean)[0]) : null;
      if (j && !j.error && (lock || named147)) j.store_scope = lock || named147;   // test 147 (fix 3): one store only = said, whether the lock or his own words limited it   // test 138 (Rule 6): said as "at <store> only" in every mode
      S.stale = !!(j && j.error && S.results && S.results.length);   // test 138 (Rule 1): an error brings the old list back MARKED as old
      try { if (j && !j.error && j.limits && window.BAIN_LIMITS) { var lw = BAIN_LIMITS.warnLine(j.limits); if (lw) j.limit_warning = lw; } } catch (eL) {}   // test 137 round 2: warn once near the daily search limit
      if (j && (j.error || j.clarify)) { try { render(); } catch (eR2) {} }
      var gap = waitStop(j && j.error ? 'error' : 'results');
      if (j.error) { status(''); cue('error'); gapThen(gap, function () { speakOutcome(j, true); }); return j; }   // Phase 2: an error is spoken too, never screen-only
      // Build 121: broad item, no type named — the server asks one type
      // question instead of searching. Ask it (status + voice), hold it
      // for the answer (turntalk resolves a type word / "any"), and do
      // NOT render an empty 0-results list. In a live call ai.js returns
      // the question for her to ask verbatim, so the phone voice stays
      // quiet there (one voice, never two).
      if (j.clarify) {
        var cq = j.say || '';
        status(cq); announce(cq);
        try { var TT = window.BAIN_TURNTALK; if (TT && TT._setPendingClarify) TT._setPendingClarify(Object.assign({}, j.clarify, { said: (j.query && j.query.query) || (typeof j.query === 'string' ? j.query : '') }), j.say); } catch (eC) {}
        try {
          var TTa = window.BAIN_TURNTALK;
          if (cq && TTa && TTa.active && TTa.active() && TTa.speak) TTa.speak(cq);
          else if (cq && (window.__AIN_ROUTE_SPEAK || !(window.BAIN_AI && BAIN_AI.active()))) sayNative(cq);
        } catch (eS) {}
        return j;
      }
      S.stale = false;
      S.results = j.products || []; S.total = (typeof j.total === 'number' && j.total >= 0) ? j.total : S.results.length; S.partial = !!j.partial;   // v34: the server's true count of good matches (before the top-3 cut); old answers without it fall back to the list length
      // Phase 2 (feature 72): a list of items comes back with each item's
      // own list — shown under its own heading; a single search clears it.
      S.groups = groupsOf(j);
      S.query = j.query || body; S.shown = 0; S.chosen = -1; S.spot = -1; S.details = {}; S.searchedAt = j.searched_at || Date.now();
      fillSeq++;   // a new search cancels any fill-in still asking for the last one
      // v33: favorite stores first (stable — nothing is removed, the broad search stays broad), then the
      // feedback ranking (at most a small nudge), then the conversation remembers what was found
      if (!S.groups) S.results = rankResults(S.results);   // Phase 2: a list keeps item order, so the grouped view and the numbers stay in step
      try { if (window.BAIN_PRICEHIST) BAIN_PRICEHIST.recordMany(S.results); } catch (e) {}   // v36: remember the prices seen, so "was this cheaper before?" has an answer
      try { if (window.BAIN_MINI) BAIN_MINI.update(); } catch (e) {}   // v36: the mini window shows the top result
      try { if (window.BAIN_CONVO && BAIN_CONVO.rememberSearch) BAIN_CONVO.rememberSearch(S.query.query || body.query, S.results); } catch (e) {}
      render(); status(t('resultsCount', { n: S.total || S.results.length }));
      // Build 122 (results found but not read aloud): a typed/menu
      // search speaks count + top three too. In a live call the model
      // reads them (ai.js watchdog covers its silence); in a turn
      // session postTurn speaks them — never two voices at once.
      // Phase 2: zero results, a widened search and a list of items are
      // spoken the same way (speakOutcome).
      cue(S.results.length || (S.groups && S.groups.length) ? 'results' : 'error');
      var outcome = Object.assign({}, j, { products: S.results, total: S.total });
      gapThen(gap, function () { speakOutcome(outcome, false); });
      try { var rs = $('resultsSec'); if (rs && !rs.hidden && S.results.length && rs.scrollIntoView) rs.scrollIntoView({ block: 'start', behavior: 'smooth' }); } catch (e) {}   // v21: the results come into view (the focus is not moved, so a talking screen reader is not cut off)
      if (window.BAIN_STORES) BAIN_STORES.landed();
      if (window.BAIN_AI && BAIN_AI.resultsIn) try { BAIN_AI.resultsIn(); } catch (e) {}   // no stale "Still checking the stores…" / "Connecting…" once results are here
      if (j.partial) fillIn(body);   // v34: the rest are still being checked — they fill in by themselves
      return j;
    });
  }
  // v32: a search that does NOT touch the results on screen and does NOT move the person to another store (price-drop checks).
  // Same request as search(), but the answer comes back as data only. Pass fresh:true for a genuinely fresh search.
  function searchRaw(args) { return postJSON('/api/shop/search', searchBody(args, true), 50000); }
  // v33: natural-language commands in any of the 54 languages. The exact tables (AIN_VCMD) and every
  // feature's own commands have already said no by now; this is the last resort before a product search.
  // A command runs (with a yes/no box first for buy/pay/delete); a question is already spoken out loud;
  // a product is searched as usual. Never runs anything on a guess.
  async function tryLangFallback(v) {
    try {
      var r = await BAIN_LANGFALLBACK.interpret(v, S.lang);
      if (r && r.command) {
        if (r.needsConfirm) {
          if (window.AIN_VCMD && AIN_VCMD.ask) AIN_VCMD.ask(r.confirmQuestion, function () { BAIN_LANGFALLBACK.handle(v, S.lang, 'typed'); }, 'typed');
          else BAIN_LANGFALLBACK.handle(v, S.lang, 'typed');
          return;
        }
        BAIN_LANGFALLBACK.handle(v, S.lang, 'typed');
        return;
      }
      if (r && r.askedQuestion) return;   // she already asked "did you mean …?" — wait for the answer
    } catch (e) {}
    typedSearch(v);
  }
  // a typed search without the AI (no microphone, no voice call): results on screen, the screen reader lands on them
  function typedSearch(v, extra) {
    var args = window.AIN_TEXT ? AIN_TEXT.parseTyped(v) : { query: v };
    if (extra) for (var k in extra) if (extra[k] != null) args[k] = extra[k];
    // v35 (place choice): "search in England" asked what to buy — the next
    // search uses that place instead of the saved area. The pending place is
    // always taken (cleared) here, so a search naming its own place does not
    // leave a stale place behind for the search after it.
    if (window.BAIN_LOC && BAIN_LOC.takePendingPlace) { var pp = BAIN_LOC.takePendingPlace(); if (pp && !args.near) args.near = pp; }
    var sca = storeChoiceAnswer(v); if (sca) return sca;   // test 138 (Rule 6): his answer to "<store> only, or all stores?"
    announce(t('searching'));
    var sp = window.BAIN_STORES && BAIN_STORES.active();   // v18: at a store read from its own site, a typed search looks inside that store
    var run = sp && sp.site && !(args.stores && args.stores.length) ? storeOpen({ site: sp.site, query: args.query }) : search(args);
    return run.then(function (j) {
      if (j && j.store_choice) { announce(j.say); try { var TTq = window.BAIN_TURNTALK; if (TTq && TTq.active && TTq.active() && TTq.speak) TTq.speak(j.say); else if (!(window.BAIN_AI && BAIN_AI.active())) sayNative(j.say); } catch (eQ) {} return j; }   // test 138: asked once, the answer comes back through storeChoiceAnswer
      if (j && j.clarify) return j;   // build 121: the type question was asked — no empty-search ask, no 0-results focus
      if (j && j.error) { var m = j.error === 'off_topic' ? t('offTopic') : j.error === 'rate_limited' ? ((window.BAIN_LIMITS && BAIN_LIMITS.refusedLine(j)) || t('limit')) : j.error === 'offline' ? t('offline') : t('noResults'); status(m); announce(m); return j; }
      // v38: an empty typed search asks back once — "Do you mean you're looking for X?" — the phone
      // voice asks it (BAIN_CONVO.askConfirm, so a typed yes/no answers it); yes searches the cleaned
      // words, no asks them to say it in different words. The question state lives in askConfirm.
      if (window.BAIN_EMPTY && window.BAIN_CONVO && !(S.results && S.results.length) && !S.partial) {
        var eq = null; try { eq = BAIN_EMPTY.askIfEmpty(args, S.results.length, !!S.partial); } catch (e) {}
        if (eq) { S._zeroLine = null; try { BAIN_EMPTY.clearPending(); } catch (e) {} BAIN_CONVO.askConfirm(eq.question, function () { typedSearch(eq.cleaned); }, function () { try { BAIN_CONVO.speak(BAIN_EMPTY.rephrasePrompt()); } catch (e) {} }); }
      }
      var h = $('resultsH'); if (h) { try { h.focus({ preventScroll: false }); } catch (e) { h.focus(); } }
      return j;
    });
  }
  function getJSON(u, ms) { var c = new AbortController(), tm = setTimeout(function () { c.abort(); }, ms || 10000); return fetch(u, { signal: c.signal }).then(function (r) { return r.json(); }).catch(function () { return { error: 'network' }; }).finally(function () { clearTimeout(tm); }); }
  function noticeSeen() { try { return localStorage.getItem('bain:notice') === '1'; } catch (e) { return false; } }
  function markNotice() { try { localStorage.setItem('bain:notice', '1'); } catch (e) {} try { langButton(); } catch (e) {} }   // test 137 round 2: the first-use language button goes once the welcome is done
  function storeOpen(args) {   // "open <store>": read that store's own site; its products become the current list
    status(t('readingStore', { s: args.site || '' }));
    if (window.BAIN_STORES) BAIN_STORES.beforeStore(args);   // v18: the store opens as its own place
    return postJSON('/api/shop/store', { site: args.site, query: args.query || '' }, 50000).then(function (j) {
      if (j.error) { status(''); if (window.BAIN_STORES) BAIN_STORES.storeFailed(); return j; }
      S.storeMode = { store: j.store, url: j.url };
      if (j.products && j.products.length) { S.results = j.products; S.total = (typeof j.total === 'number' && j.total >= 0) ? j.total : j.products.length; S.partial = false; fillSeq++; S.query = { query: args.query || '', stores: [j.store] }; S.shown = 0; S.chosen = -1; S.spot = -1; S.details = {}; S.searchedAt = Date.now();
        try { if (window.BAIN_FEED && BAIN_FEED.ranked) S.results = BAIN_FEED.ranked(S.results); } catch (e) {}
        try { if (window.BAIN_CONVO && BAIN_CONVO.rememberSearch) BAIN_CONVO.rememberSearch(S.query.query, S.results); } catch (e) {}
        try { if (window.BAIN_PRICEHIST) BAIN_PRICEHIST.recordMany(S.results); } catch (e) {}   // v36: prices seen on a store's own site count too
        render(); }
      if (window.BAIN_STORES) BAIN_STORES.storeLanded(j, args);
      status(j.readable ? t('storeOpened', { s: j.store }) : t('storeBlocked', { s: j.store }));
      return j;
    });
  }
  function partners() { return getJSON('/api/stores/partners', 10000); }
  function details(i) {
    var p = S.results[i]; if (!p) return Promise.resolve({ error: 'no_such_item' });
    if (S.details[i]) return Promise.resolve(S.details[i]);
    return postJSON('/api/shop/details', { url: p.url, store: p.store, image: p.image }, 30000).then(function (j) {
      if (!j.error) { S.details[i] = j; if (j.image && !p.image) p.image = j.image; render(); }
      return j;
    });
  }
  function describeOut(i) {   // the Describe button without the AI: the phone voice reads what the picture shows
    if (window.AIN_SHOW) try { AIN_SHOW.pick(i, 'describe'); } catch (e) {}   // v30: describe and show
    details(i).then(function (d) {
      var p = S.results[i], txt = d && d.looks ? d.looks : t('noResults');
      if (window.BAIN_AI && BAIN_AI.active()) return BAIN_AI.tell('The user tapped Describe on item ' + (i + 1) + ' (' + p.title + '). Tell them briefly what it looks like from this photo description: ' + txt);
      sayNative(p.title + '. ' + txt);
    });
  }
  function sayNative(txt) { try { if (window.__AIN_ROUTE_SPEAK) { window.__AIN_ROUTE_SPEAK(txt); return; } } catch (e0) {} try { if (!window.speechSynthesis) return; if (speechSynthesis.speaking) speechSynthesis.cancel(); var u = new SpeechSynthesisUtterance(txt); u.lang = I.speech(); speechSynthesis.speak(u); } catch (e) {} }   // Dec 3 fix: cancel only while actually talking — an unconditional cancel poisons speechSynthesis on iOS when it catches an utterance that never started.

  // ---- choosing: the store's own page opens; the person pays the store there ----
  function open(i, fromTap) {
    var p = S.results[i]; if (!p) return false;
    S.chosen = i; render();
    if (window.BAIN_HIST) BAIN_HIST.record(p, 'open');   // "buy again" memory, this phone only
    // Build 120: choosing a sale item by tap records the real saving
    // too (listing's own was-price only; tally only grows).
    try {
      var was0 = [p.was_price, p.old_price, p.list_price, p.compare_at_price].map(function (x) { return parseFloat(x); }).filter(function (x) { return isFinite(x); })[0];
      if (was0 != null && typeof p.price === 'number' && was0 > p.price && window.BAIN_SAVINGS) BAIN_SAVINGS.record(was0 - p.price, p.title || p.short_name || '');
    } catch (eS) {}
    var w = null; try { w = window.open(p.url, '_blank'); if (w) { try { w.opener = null; } catch (e) {} } } catch (e) { w = null; }
    if (w) { status(t('opening', { store: p.store })); S.pendingOpen = null; return true; }
    // iPhone blocks a page opened without a tap. Dec 20, 2026 (never open
    // a store until he says buy): there is NO "next tap anywhere opens
    // it" any more — a stray tap opened the store before. That item's own
    // Open button is focused and named; only a tap on IT opens the store.
    S.pendingOpen = null;
    var G = window.BAIN_STOREGATE, tl = G && G.tapLine ? G.tapLine(p.store) : t('tapToOpen', { store: p.store });
    status(tl); announce(tl);
    var li = $('p' + i); if (li) { var a = li.querySelector('a.btn'); if (a) try { a.focus(); } catch (e) {} }
    return false;
  }

  // ---- where the person is ----
  function where(precise) {
    function name(j) { return [j.city, j.region, j.country].filter(Boolean).join(', '); }
    function approx() { return fetch('/api/geo').then(function (r) { return r.json(); }).then(function (j) { S.place = j; return { place: name(j), approximate: true, source: 'internet connection' }; }).catch(function () { return { error: 'unknown' }; }); }
    if (!precise || !navigator.geolocation) return approx();
    return new Promise(function (res) {
      var done = false; var tm = setTimeout(function () { if (!done) { done = true; approx().then(function (x) { x.note = 'the phone did not answer, used the internet connection'; res(x); }); } }, 12000);
      navigator.geolocation.getCurrentPosition(function (pos) {
        if (done) return; done = true; clearTimeout(tm);
        fetch('/api/geo/reverse?lat=' + pos.coords.latitude.toFixed(2) + '&lon=' + pos.coords.longitude.toFixed(2)).then(function (r) { return r.json(); })
          .then(function (j) { S.place = j; res({ place: name(j), approximate: false, source: 'phone location' }); }).catch(function () { approx().then(res); });
      }, function () { if (done) return; done = true; clearTimeout(tm); status(t('locDenied')); approx().then(function (x) { x.note = 'the person did not share the phone location'; x.denied = true; res(x); }); }, { timeout: 10000, maximumAge: 600000 });
    });
  }

  // visitor counter: one beacon per device per day (a random id on this phone; no personal data). Test runs say so and are counted apart.
  function countVisit() {
    try {
      var d = new Date().toISOString().slice(0, 10); if (localStorage.getItem('bain:hitDay') === d) return;
      var id = localStorage.getItem('bain:dev'), fresh = !id;
      if (!id) { id = (window.crypto && crypto.randomUUID) ? crypto.randomUUID() : (Date.now().toString(36) + Math.random().toString(36).slice(2) + Math.random().toString(36).slice(2)); localStorage.setItem('bain:dev', id); }
      var ua = navigator.userAgent || '', plat = /iPhone|iPod/.test(ua) ? 'iphone' : /iPad/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1) ? 'ipad' : /Android/.test(ua) ? 'android' : 'computer';
      var test = !!navigator.webdriver || /[?&]test=1\b/.test(location.search) || /Headless/i.test(ua);
      fetch('/api/hit', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id: id, new: fresh, platform: plat, lang: S.lang, test: test }), keepalive: true })
        .then(function (r) { if (r.ok) localStorage.setItem('bain:hitDay', d); }).catch(function () {});
    } catch (e) {}
  }

  // ---- buttons ----
  function init() {
    applyLang(); setTimeout(countVisit, 1500);
    if (window.BAIN_SHOPLIST && !window.BAIN_SHOPPINGLIST) window.BAIN_SHOPPINGLIST = window.BAIN_SHOPLIST;   // v33: the deals summary looks for BAIN_SHOPPINGLIST
    // Build 128 (video 2): "OK, got it" is saved on this phone (bain:notice) and the notice never
    // shows again — home.js also hides it before the page draws (html.noticeSeen), so a returning
    // person never sees it flash while the big scripts load.
    var nb = $('noticeOk'); if (nb) { if (noticeSeen()) { $('notice').hidden = true; try { document.documentElement.classList.add('noticeSeen'); } catch (e0) {} } nb.addEventListener('click', function (e) { e.stopPropagation(); markNotice(); $('notice').hidden = true; try { document.documentElement.classList.add('noticeSeen'); } catch (e1) {} $('talk').focus(); }); }
    $('langBtn').addEventListener('click', function () { if (langOpen()) closeLang(); else openLang(); });
    var dlg = $('langDlg');
    if (dlg) {
      $('langClose').addEventListener('click', function (e) { e.stopPropagation(); closeLang(); });
      dlg.addEventListener('cancel', function (e) { e.preventDefault(); closeLang(); });   // Escape / the phone's back gesture
      dlg.addEventListener('click', function (e) { if (e.target === dlg) closeLang(); });   // a tap outside the list
    }
    Array.prototype.forEach.call(document.querySelectorAll('#speedSec button[data-speed]'), function (b) { b.addEventListener('click', function (e) { e.stopPropagation(); setSpeed(b.getAttribute('data-speed')); }); });   // v25
    var sc = $('setClear'); if (sc) sc.addEventListener('click', function (e) { e.stopPropagation(); if (window.AIN_LEGAL) AIN_LEGAL.ask({ lang: S.lang, from: sc, reload: true }); });   // v23
    $('talk').addEventListener('click', function () { if (window.BAIN_AI) BAIN_AI.toggle(); });
    var stb = $('setBtn'); if (stb) stb.addEventListener('click', function (e) { e.stopPropagation(); if (langOpen()) return; openLang(); setTimeout(function () { var h = $('setH'), sc = $('setClear'); try { (h && !h.hidden ? h : sc).focus({ preventScroll: true }); } catch (x) {} }, 60); });   // v28: a big Settings button on the main screen
    $('typeForm').addEventListener('submit', function (e) {
      e.preventDefault(); var v = $('typeIn').value.trim(); if (!v) return; $('typeIn').value = '';
      // typing never switches the microphone on: during a voice conversation the words join it; otherwise they are a plain search
      if (window.BAIN_AI && BAIN_AI.active()) return BAIN_AI.sendText(v);
      // Build 121: a typed answer to the broad-item type question
      // ("wood", "the second one", "any") resolves the held question —
      // the same resolver the spoken answer uses. "any/all" resolves to
      // the bare item and re-posts with broad_ok so it searches instead
      // of asking again; a fresh request clears the question and falls
      // through to normal handling below.
      var TC = window.BAIN_TURNTALK;
      if (TC && TC._pendingClarify && TC._resolveClarify) {
        var pc = TC._pendingClarify();
        if (pc) {
          var cr = TC._resolveClarify(v, pc);
          if (cr.cancel) { TC._setPendingClarify(null); status('Okay, forget that.'); announce('Okay, forget that.'); sayNative('Okay, forget that.'); return; }
          // Dec 22: typed "what are the options?" — the options again; the
          // question stays open (never a new search, never the tour).
          if (cr.meta === 'repeat') { pc.repeats = (pc.repeats || 0) + 1; pc.at = Date.now(); status(cr.say); announce(cr.say); sayNative(cr.say); return; }
          if (cr.resolved) {
            var bare = String(cr.resolved).trim().toLowerCase() === String(pc.item || '').trim().toLowerCase();
            TC._setPendingClarify(null);
            if (TC.askServer) { TC.askServer(cr.resolved, bare ? { broad_ok: true } : undefined); return; }
            typedSearch(cr.resolved, bare ? { broad_ok: true } : undefined); return;
          }
          if (cr.reask && pc.asked < 2) { pc.asked++; if (pc.question) { status(pc.question); announce(pc.question); sayNative(pc.question); } return; }
          TC._setPendingClarify(null);   // fresh request — fall through
        }
      }
      // Phase 3: reading speed / "just the price" / vibration, and "send this to my helper" — typed works the same as spoken.
      try { var VPt = window.BAIN_VOICEPREFS, vpr = VPt && VPt.cmd ? VPt.cmd(v) : null; if (vpr && vpr.msg) { status(vpr.msg); announce(vpr.msg); sayNative(vpr.msg); return; } } catch (eVP) {}
      try { var HSt = window.BAIN_HELPERSEND, hsr = HSt && HSt.handle ? HSt.handle(v, S.results) : null; if (hsr && hsr.say) { status(hsr.say); announce(hsr.say); sayNative(hsr.say); return; } } catch (eHS) {}
      if (speedTyped(v)) return;   // v27: "faster", "wait longer", "normal speed", "what's my speed?"
      if (answersTyped(v)) return;   // v37: "short answers", "long answers", "tell me more", "what are my answers?"
      if (pricelimitTyped(v)) return;   // v40: "don't show me anything over fifty dollars", "no price limit", "what's my price limit?"
      if (window.BAIN_CONVO) { var _pr = BAIN_CONVO.handleReply(v); if (_pr) return; if (BAIN_CONVO.answerAsk && BAIN_CONVO.answerAsk(v)) return; }
      if (window.BAIN_NAME && BAIN_NAME.typed(v)) return;   // Dec 10: a typed name ("my name is Nati", "forget my name") stays on this phone — never a search, never sent
      // Build 120: typed "send feedback" opens the same dictation.
      if (/^(send feedback|i want email|email feedback|feedback)$/i.test(v)) {
        var T0 = window.BAIN_TURNTALK;
        if (T0 && T0.startFeedback) { T0.startFeedback(); return; }
        sayNative('You can email us at ainshop.accessible@gmail.com.'); status('ainshop.accessible@gmail.com'); return;
      }
      if (window.BAIN_COMMANDS && BAIN_COMMANDS.handle(v, 'typed')) return;   // build 119: one command table, same in typed / turn / call
      // Build 120: typed recipe + broad-item type question go through the
      // same server turn as turn-by-turn (clarify/recipe/search), instead
      // of searching "make chicken soup" or plain "screws" as products.
      if (/^(make|cook|bake|recipe for|i want to make|i'?m making)\b/i.test(v) || /^(screws|faucets|concrete|drywall|nails|bolts|paint|glue|tape|batteries|light bulbs?|filters?|pipes?|valves?|hinges?)$/i.test(v.trim())) {
        var T1 = window.BAIN_TURNTALK;
        if (T1 && T1.askServer) { T1.askServer(v); return; }
      }
      if (window.BAIN_LANGFALLBACK) { tryLangFallback(v); return; }   // v33: natural phrasing in any language; a product falls through to a search
      typedSearch(v);
    });
    try { if (window.BAIN_SHOPLIST && BAIN_SHOPLIST.flushQueuedWatch) BAIN_SHOPLIST.flushQueuedWatch(); } catch (e) {}   // build 119: a queued deal-watch request is never lost
    if (window.BAIN_TOUR) BAIN_TOUR.maybePlay();   // v40: the first-run voice tour, once, shortly after the app opens (skippable, Settings can turn it off)
    if (window.BAIN_REMIND) BAIN_REMIND.speakDue();   // v40: reminders due now (waits for the tour when it is playing)
    // Build 120: automatic daily roundup + alerts on open (price drops,
    // back in stock, brand news ride the same check). Once a day, only
    // when there is something watched, after the greeting/tour settles.
    // Push to a closed phone still needs the APNs key (owner step).
    setTimeout(function () {
      try {
        var last = +localStorage.getItem('bain:roundupLast') || 0;
        if (Date.now() - last < 20 * 3600e3) return;
        var has = window.BAIN_WATCH && BAIN_WATCH.all && BAIN_WATCH.all().length;
        if (!has || !window.BAIN_ROUNDUP) return;
        localStorage.setItem('bain:roundupLast', String(Date.now()));
        BAIN_ROUNDUP.roundup();
      } catch (e) {}
    }, 6000);
  }
  // Test 138 (Rule 6): his answer to "<store> only, or all stores?" (typed box / phone voice; the
  // live call's AI answers it with a new search_products call). Returns the search promise or null.
  function storeChoiceAnswer(text) {
    var p = S.pendingStoreChoice; if (!p) return null;
    var SS = window.BAIN_STORES, act = SS && SS.active ? SS.active() : null;
    var k = storeChoiceKind(text, act && act.name);
    if (k === 'all') { S.pendingStoreChoice = null; askingStore(null); if (act) rememberStoreChoice(act.name, 'all'); return search(Object.assign({}, p, { all_stores: true, stores: [], store_choice_done: true })); }
    if (k === 'only' && act) { S.pendingStoreChoice = null; askingStore(null); rememberStoreChoice(act.name, 'only'); return search(Object.assign({}, p, { store_choice_done: true })); }   // test 139: the lock stays (no stores given) so the answer says "At <store> only."
    return null;
  }
  window.BAIN_APP = { storeChoiceAnswer: storeChoiceAnswer, askingStore: askingStore, langLog: langLog, storeChoiceKind: storeChoiceKind, storeChoiceFor: storeChoiceFor, rememberStoreChoice: rememberStoreChoice, storeAskLine: storeAskLine, isListArgs: isListArgs, lockedStore: lockedStore, S: S, t: t, shortName: shortName, typedSearch: typedSearch, status: status, announce: announce, search: search, searchRaw: searchRaw, noticeSeen: noticeSeen, markNotice: markNotice, storeOpen: storeOpen, partners: partners, details: details, open: open, where: where, render: render, setLang: setLang, langOrder: langOrder, openLang: openLang, closeLang: closeLang, langOpen: langOpen, sayNative: sayNative, setSpeed: setSpeed, speedOf: speedOf, speedCmd: speedCmd, money: money, srcLine: srcLine, ago: ago };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
})();

/* Test 133 (Nati's Dec 23 test-132 video, iPhone Safari): the caption bar sat
   over Camera / Ask. The screen is one column (header, page, captions, talk
   button), but Safari's own toolbars take ~150-190 px of the phone's height and
   the in-call label ("Speaking… tap to end") makes the talk button taller, so a
   full caption bar left no room and the button rows ended up under it. CSS caps
   the caption bar lower at Safari heights (styles.css, test 133 block); this
   guard measures the REAL screen (it follows Safari's toolbar showing / hiding
   via visualViewport) and, whenever captions would reach the last main button,
   makes the caption bar shorter (it scrolls) — or folds it away when not even one
   line fits. The buttons are never covered. Same code in the iPhone wrapper's web
   view. window.BAIN_CAPFIT */
(function () {
  'use strict';
  var MIN_LINE = 28;   // one caption line (+ padding); less than this: fold the bar away
  // Pure: how tall may the caption bar be so the last main button stays above it?
  // r = { gridBottom, talkTop, talkMarginTop, capMarginTop, capMarginBottom, cssMax }
  // -> { maxHeight: px | null (no limit needed), hide: bool, room }
  function plan(r) {
    var room = Math.floor(r.talkTop - (r.talkMarginTop || 0) - (r.capMarginTop || 0) - (r.capMarginBottom || 0) - r.gridBottom - 2);
    if (room < MIN_LINE) return { maxHeight: null, hide: true, room: room };
    if (r.cssMax != null && isFinite(r.cssMax) && room >= r.cssMax) return { maxHeight: null, hide: false, room: room };
    return { maxHeight: room, hide: false, room: room };
  }
  function px(v) { var n = parseFloat(v); return isNaN(n) ? 0 : n; }
  var busy = false;
  function fit() {
    if (busy) return null; busy = true;
    try {
      var d = document, cap = d.getElementById('captionBar'), talk = d.getElementById('talk'), main = d.querySelector('main');
      var btns = d.querySelectorAll('.mainGrid > button');
      if (!cap || !talk || !main || !btns || !btns.length || !window.getComputedStyle) return null;
      cap.style.maxHeight = ''; cap.classList.remove('capFitHide');
      var cs = getComputedStyle(cap), ts = getComputedStyle(talk);
      var gridBottom = 0;
      for (var i = 0; i < btns.length; i++) { var b = btns[i].getBoundingClientRect(); if (b.height > 0) gridBottom = Math.max(gridBottom, b.bottom); }
      if (!gridBottom) return null;
      gridBottom += main.scrollTop || 0;   // where the buttons sit when the page is at the top
      var p = plan({ gridBottom: gridBottom, talkTop: talk.getBoundingClientRect().top, talkMarginTop: px(ts.marginTop),
        capMarginTop: px(cs.marginTop), capMarginBottom: px(cs.marginBottom), cssMax: cs.maxHeight === 'none' ? Infinity : px(cs.maxHeight) });
      if (p.hide) cap.classList.add('capFitHide');
      else if (p.maxHeight != null) cap.style.maxHeight = p.maxHeight + 'px';
      return p;
    } catch (e) { return null; } finally { busy = false; }
  }
  var raf = 0;
  function soon() { if (raf) return; var f = window.requestAnimationFrame || function (cb) { return setTimeout(cb, 16); }; raf = f(function () { raf = 0; fit(); }); }
  function bind() {
    try {
      window.addEventListener('resize', soon); window.addEventListener('orientationchange', soon);
      if (window.visualViewport) window.visualViewport.addEventListener('resize', soon);   // Safari's toolbar shows / hides
      var cap = document.getElementById('captionBar');
      if (cap && window.MutationObserver) new MutationObserver(soon).observe(cap, { childList: true, subtree: true, characterData: true });
      var talk = document.getElementById('talk');
      if (talk && window.MutationObserver) new MutationObserver(soon).observe(talk, { childList: true, subtree: true, characterData: true });   // the label grows in a call
      if (document.body && window.MutationObserver) new MutationObserver(soon).observe(document.body, { attributes: true, attributeFilter: ['class'] });
      soon();
    } catch (e) {}
  }
  window.BAIN_CAPFIT = { plan: plan, fit: fit, MIN_LINE: MIN_LINE };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', bind); else bind();
})();
