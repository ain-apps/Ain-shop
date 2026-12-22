// AIN Shop — one list, picks from different stores, buy one by one
// (Dec 8, Job 4), plus the Job 5 list features built on the same list:
// weekly shop, running-low reminders, undo, last cart, "do I already
// have this?", price history, deals, back-in-stock watch, recipe to
// cart, and the kosher symbol reader (report-only, see koshersymbols.js).
// Job 6 (Dec 8): "find me a cheaper one", real-review summaries,
// "where is my order?", "read my paper list", in-store aisle mode,
// "follow this brand", "how much did I spend this month?", and the
// family shared list (see sharelist.js — the server half lives in
// _worker.js /api/share/*). The shared list still uses this one list:
// adds push to the server, sync pulls other phones' picks in.
//
// RULES (from the user): the list lives on this phone only (the existing
// bain:basket in checkout.js — no second list is built). NOTHING drops:
// adding a pick from a second store never removes the first store's
// picks, and checking out from one store never clears the others. Before
// anything is added, the app reads a quick spoken summary (name, price,
// store) and waits for his yes — no silent adds. Buying happens one
// store page at a time in Safari; AIN Shop never sees his card, and it
// never asks whether he paid. NOTHING is invented: prices, history and
// availability come only from what this phone has actually seen (search
// results, Buy again history, the watchlist). Every step of the walk is
// SPOKEN out loud — no silent screen-only step changes: coming back
// from a store speaks that one done, then speaks the next store and
// item BEFORE opening its page; the last item speaks that the list is
// finished; a skip speaks the skip and where it is going next.
//
// TWO LISTS (Dec 8, correction): his OWN list is private — only he sees
// it. The FAMILY list is shared — everyone invited sees it, and an
// addition there is announced with who added what. NOTHING goes to the
// family list without his choice: when he adds something, if his command
// already names the list ("add it to my list" / "add it to the family
// list") that list is used with no extra question; otherwise — when a
// family list exists — the app asks once, out loud, "Your list or the
// family list?", and he answers by voice. When no family list exists
// yet, everything goes to his own list and no question is asked. This
// applies to EVERY add: search results, gifts, recipe ingredients,
// weekly shop, paper lists. The own list is bain:basket; the family
// list lives on the server (sharelist.js) with a local mirror
// (bain:familylist) that sync refreshes — the two are never merged.
//
// The turn-by-turn voice path calls handleText() with the heard words
// (turntalk.js handleFinal, before the server turn): whole-sentence
// commands only, English. Anything it does not recognise returns false
// and the words go to the server turn as before.
(function (root) {
  'use strict';

  var WALK_KEY = 'bain:buywalk';       // the walk in progress (survives the Safari round-trip)
  var LASTCART_KEY = 'bain:lastcart';  // the list as it was before the most recent change

  var mem = {};
  function store() { try { return root.localStorage || null; } catch (e) { return null; } }
  function sget(k) { var s = store(); if (s) { try { var v = s.getItem(k); return v == null ? null : v; } catch (e) { return null; } } return (k in mem) ? mem[k] : null; }
  function sset(k, v) { var s = store(); if (s) { try { s.setItem(k, v); return; } catch (e) {} } mem[k] = v; }
  function sdel(k) { var s = store(); if (s) { try { s.removeItem(k); } catch (e) {} } delete mem[k]; }
  function loadJSON(k) { try { var v = sget(k); return v ? JSON.parse(v) : null; } catch (e) { return null; } }
  function saveJSON(k, v) { try { sset(k, JSON.stringify(v)); } catch (e) {} }

  function APP() { return root.BAIN_APP || null; }
  function CO() { return root.BAIN_CO || null; }
  function CONVO() { return root.BAIN_CONVO || null; }
  function S() { var a = APP(); return a && a.S ? a.S : null; }
  function norm(s) { return String(s == null ? '' : s).toLowerCase().replace(/[’‘]/g, "'").replace(/[^a-z0-9\s'-]/g, ' ').replace(/\s+/g, ' ').trim(); }
  var STOP = { the: 1, a: 1, an: 1, and: 1, for: 1, of: 1, with: 1, to: 1, my: 1 };
  function wordsOf(s) { return norm(s).split(' ').filter(function (w) { return w.length > 2 && !STOP[w]; }); }
  function money(p) {
    if (p == null || !isFinite(p)) return '';
    try { return '$' + Number(p).toFixed(2); } catch (e) { return '$' + p; }
  }
  function priceOf(p) { if (p && p.price_text) return String(p.price_text).trim(); return money(p && p.price); }
  function shortName(p) {
    try { if (root.AIN_TEXT && root.AIN_TEXT.shortName) return root.AIN_TEXT.shortName(p); } catch (e) {}
    return String((p && (p.short_name || p.name || p.title)) || 'item').trim().slice(0, 60) || 'item';
  }
  function say(text) {
    if (!text) return;
    // Build 118 (one voice, finishing build 117): the list/buy-walk
    // lines go through the SAME voice as answers — turntalk speak()
    // uses the native synthesizer when the wrapper bridge exists.
    // Before, buywalk spoke via BAIN_CONVO (WebKit), so list lines
    // alternated voices with answers. Browser (no bridge): turntalk
    // falls back to the same WebKit path as before.
    try { if (root.__AIN_ROUTE_SPEAK) { root.__AIN_ROUTE_SPEAK(text); return; } } catch (eR) {}
    try { var T = root.BAIN_TURNTALK; if (T && T.speak) { T.speak(text); return; } } catch (e0) {}
    try { var c = CONVO(); if (c && c.speak) { c.speak(text); return; } } catch (e) {}
    try { var a = APP(); if (a) { if (a.status) a.status(text); if (a.announce) a.announce(text); if (a.sayNative) a.sayNative(text); } } catch (e2) {}
    try { if (root.speechSynthesis && root.SpeechSynthesisUtterance) { var u = new root.SpeechSynthesisUtterance(text); root.speechSynthesis.speak(u); } } catch (e3) {}
  }
  function renderList() { try { var c = CO(); if (c && c.render) c.render(); } catch (e) {} try { var a = APP(); if (a && a.render) a.render(); } catch (e2) {} }
  function list() { try { var c = CO(); return c && c.list ? c.list() : []; } catch (e) { return []; } }
  function results() { var s = S(); return (s && Array.isArray(s.results)) ? s.results : []; }

  // ---------------- yes / no ----------------
  var YES = { yes: 1, yeah: 1, yep: 1, yup: 1, sure: 1, ok: 1, okay: 1, correct: 1, right: 1, please: 1, 'go ahead': 1, 'yes please': 1 };
  var NO = { no: 1, nope: 1, nah: 1, 'no thanks': 1, 'no thank you': 1, 'not now': 1, "don't": 1, dont: 1 };
  // Dec 20, 2026 (never open a store until buy): a yes must be a clear
  // answer to the question asked — "Okay, find me shoes" is a NEW
  // request, not a yes. The old rule took any sentence starting with
  // ok/yes/sure as yes, so it confirmed a reorder and opened the store.
  // extraWords: the store / item words of the question ("yes, order it
  // from Walmart" is still a yes).
  function yesNo(text, extraWords) {
    var t = norm(text);
    if (!t) return null;
    if (YES[t]) return 'yes';
    if (NO[t]) return 'no';
    if (/^(no|nope|nah)\b/.test(t)) return 'no';
    var G = root.BAIN_STOREGATE;
    if (G && G.strictYes) return G.strictYes(t, extraWords) === 'yes' ? 'yes' : null;
    // no gate loaded (old cached page): the same strict rule, inline
    if (/^(yes|yeah|yep|yup|sure|ok|okay)( please| go ahead| do it)?$/.test(t)) return 'yes';
    return null;
  }
  function gate() { return root.BAIN_STOREGATE || null; }

  // ---------------- finding a product in the current results ----------------
  function storeMatch(a, b) {
    var x = norm(a), y = norm(b); if (!x || !y) return false;
    if (x === y) return true;
    try { var ST = root.BAIN_STORES; if (ST && ST.same) return ST.same(a, b); } catch (e) {}
    return x.indexOf(y) !== -1 || y.indexOf(x) !== -1;
  }
  function findProduct(words, storeName) {
    var res = results();
    if (!res.length) return null;
    if (!words || !words.length) return res[0];
    var ws = wordsOf(words.join ? words.join(' ') : words);
    var cands = res.filter(function (p) {
      var hay = norm((p.title || '') + ' ' + (p.short_name || '') + ' ' + (p.brand || ''));
      if (!ws.every(function (w) { return hay.indexOf(w) !== -1; })) return false;
      if (storeName && !storeMatch(p.store, storeName)) return false;
      return true;
    });
    return cands[0] || null;
  }
  function findInList(url, title) {
    var a = list();
    for (var i = 0; i < a.length; i++) {
      if (url && a[i].url === url) return { entry: a[i], index: i };
      if (title && norm(a[i].title) === norm(title)) return { entry: a[i], index: i };
    }
    return null;
  }
  function findInHistory(url, title) {
    try {
      var H = root.BAIN_HIST; if (!H || !H.all) return null;
      var a = H.all();
      for (var i = 0; i < a.length; i++) {
        if (url && a[i].url === url) return a[i];
        if (title && norm(a[i].title) === norm(title)) return a[i];
      }
    } catch (e) {}
    return null;
  }
  function daysAgo(ms) { return Math.max(0, Math.round((Date.now() - ms) / 86400000)); }

  // "Do I already have this?" — on the list, bought recently, or neither.
  // Returns { onList, boughtDays, boughtStore } or null when unknown.
  function alreadyHave(p) {
    if (!p) return null;
    var onList = !!findInList(p.url, p.title);
    var h = findInHistory(p.url, p.title);
    var boughtDays = null, boughtStore = '';
    if (h && h.last) { boughtDays = daysAgo(h.last); boughtStore = h.store || ''; }
    return { onList: onList, boughtDays: boughtDays, boughtStore: boughtStore };
  }
  function alreadyHaveLine(p) {
    var a = alreadyHave(p);
    if (!a) return '';
    var parts = [];
    if (a.onList) parts.push('You already have this on your list.');
    if (a.boughtDays != null && a.boughtDays <= 30) parts.push('You bought this ' + (a.boughtDays === 0 ? 'today' : a.boughtDays === 1 ? 'yesterday' : a.boughtDays + ' days ago') + (a.boughtStore ? ' at ' + a.boughtStore : '') + '.');
    return parts.join(' ');
  }

  // ---------------- the list itself (one list only: bain:basket) ----------------
  function snapshotBefore() { try { saveJSON(LASTCART_KEY, list()); } catch (e) {} }
  function removeByUrl(url) {
    // own list only — a removal here never touches the family list
    var c = CO(); if (!c) return null;
    var a = list();
    for (var i = 0; i < a.length; i++) if (a[i].url === url) return c.removeFromList(i + 1);
    return null;
  }
  var lastAction = null;   // { kind: 'add'|'addAll'|'remove', ... } — what "undo that" reverses
  function noteAdd(url, variantId, merged, prevQty, title, listName) {
    lastAction = { kind: 'add', url: url, variantId: variantId || null, merged: !!merged, prevQty: prevQty == null ? null : prevQty, title: title || '', list: listName || 'own' };
  }
  function noteAddAll(items, listName) { lastAction = { kind: 'addAll', items: items, list: listName || 'own' }; }
  function noteRemove(entry, index, listName) { lastAction = { kind: 'remove', entry: entry, index: index, list: listName || 'own' }; }
  function addOne(p) {
    // own list only — never pushed to the family list on its own; the
    // family list gets an item only when he chose it (addFamilyItem)
    var c = CO(); if (!c || !c.addToList) return null;
    var hit = findInList(p.url, p.title);
    var prevQty = hit ? hit.entry.qty : null;
    var e = c.addToList({ title: p.title, store: p.store, url: p.url, price: p.price != null ? p.price : null, currency: p.currency || null, checkout_url: p.checkout_url || p.url });
    if (!e) return null;
    noteAdd(e.url, e.variant_id, !!hit, prevQty, e.title, 'own');
    renderList();
    return e;
  }
  // ---------------- the family list: server list + local mirror ----------------
  var FAMILY_KEY = 'bain:familylist';   // mirror of the server family list, by URL
  function familyList() { var a = loadJSON(FAMILY_KEY); return Array.isArray(a) ? a : []; }
  function saveFamilyList(a) { saveJSON(FAMILY_KEY, a || []); }
  function myShareName() { try { var SH = root.BAIN_SHARE; if (SH && SH.myName) return SH.myName(); } catch (e) {} return 'the list owner'; }   // Phase 3: was hard-coded 'Nati' for every user
  function addFamilyItem(p) {
    // only ever called when he chose the family list — never automatic
    if (!p || !p.url) return null;
    var item = { title: p.title, store: p.store, url: p.url, price: p.price != null ? p.price : null, currency: p.currency || null, checkout_url: p.checkout_url || p.url, added_by: myShareName(), added_at: Date.now() };
    var mirror = familyList();
    var ix = -1;
    for (var i = 0; i < mirror.length; i++) if (mirror[i].url === item.url) { ix = i; break; }
    if (ix >= 0) mirror[ix] = item; else mirror.push(item);
    saveFamilyList(mirror);
    try { var SH = root.BAIN_SHARE; if (SH && SH.pushItem) SH.pushItem({ url: item.url, title: item.title, price: item.price, store: item.store || '' }).catch(function () {}); } catch (e) {}
    renderList();
    return item;
  }
  function removeFamilyItem(url) {
    var mirror = familyList();
    var out = mirror.filter(function (x) { return x.url !== url; });
    var removed = out.length !== mirror.length;
    saveFamilyList(out);
    try { var SH = root.BAIN_SHARE; if (SH && SH.removeItem) SH.removeItem(url).catch(function () {}); } catch (e) {}
    renderList();
    return removed;
  }
  // Merge the server's family list into the mirror (server wins per URL;
  // locally added items the server has not seen yet are kept). Returns
  // the new arrivals — server items the mirror did not have — so the
  // sync can announce them with who added what.
  function refreshFamilyMirror(serverItems) {
    var prev = familyList();
    var prevByUrl = {};
    prev.forEach(function (x) { prevByUrl[x.url] = x; });
    var merged = [], seen = {};
    (serverItems || []).forEach(function (it) {
      if (!it || !it.url) return;
      merged.push({ title: it.title, store: it.store, url: it.url, price: (typeof it.price === 'number') ? it.price : null, currency: null, checkout_url: it.url, added_by: it.added_by || '', added_at: it.added_at || Date.now() });
      seen[it.url] = true;
    });
    prev.forEach(function (x) { if (!seen[x.url]) merged.push(x); });
    saveFamilyList(merged);
    return { count: merged.length, fresh: merged.filter(function (x) { return !prevByUrl[x.url]; }) };
  }
  function undoLast() {
    if (!lastAction) { say('Nothing to undo.'); return true; }
    var a = lastAction; lastAction = null;
    var c = CO();
    if (a.list === 'family') {
      // the add went to the family list: take it back off there
      if (a.kind === 'add') {
        removeFamilyItem(a.url);
        say('Took ' + shortName({ title: a.title }) + ' off the family list.');
      } else if (a.kind === 'addAll') {
        a.items.forEach(function (it) { removeFamilyItem(it.url); });
        say('Took those ' + a.items.length + ' back off the family list.');
      } else if (a.kind === 'remove') {
        addFamilyItem({ title: a.entry.title, store: a.entry.store, url: a.entry.url, price: a.entry.price, currency: a.entry.currency, checkout_url: a.entry.checkout_url });
        say('Put ' + shortName({ title: a.entry.title }) + ' back on the family list.');
      }
      renderList();
      return true;
    }
    if (!c || !c.addToList || !c.removeFromList) { say('I couldn\'t undo that.'); return true; }
    if (a.kind === 'add') {
      var cur = findInList(a.url, a.title);
      if (!cur) { say('It is already off your list.'); return true; }
      if (a.merged && a.prevQty != null && a.prevQty >= 1) {
        // it had merged into an entry already there: put the quantity back
        removeByUrl(a.url);
        if (a.prevQty > 0) c.addToList({ title: cur.entry.title, store: cur.entry.store, url: cur.entry.url, price: cur.entry.price, currency: cur.entry.currency, checkout_url: cur.entry.checkout_url, quantity: a.prevQty });
        say('Took ' + shortName({ title: a.title }) + ' back off your list.');
      } else {
        removeByUrl(a.url);
        say('Took ' + shortName({ title: a.title }) + ' off your list.');
      }
    } else if (a.kind === 'addAll') {
      a.items.forEach(function (it) {
        var cur2 = findInList(it.url, it.title);
        if (!cur2) return;
        if (it.merged && it.prevQty != null && it.prevQty >= 1) {
          removeByUrl(it.url);
          if (it.prevQty > 0) c.addToList({ title: cur2.entry.title, store: cur2.entry.store, url: cur2.entry.url, price: cur2.entry.price, currency: cur2.entry.currency, checkout_url: cur2.entry.checkout_url, quantity: it.prevQty });
        } else removeByUrl(it.url);
      });
      say('Took those ' + a.items.length + ' back off your list.');
    } else if (a.kind === 'remove') {
      var v = a.entry.variant ? { title: a.entry.variant } : null;
      c.addToList({ title: a.entry.title, store: a.entry.store, url: a.entry.url, price: a.entry.price, currency: a.entry.currency, checkout_url: a.entry.checkout_url, quantity: a.entry.qty || 1, variant: v });
      say('Put ' + shortName({ title: a.entry.title }) + ' back on your list.');
    }
    renderList();
    return true;
  }
  function readList() {
    var a = list();
    if (!a.length) { say('Your list is empty.'); return true; }
    // Job 6: in-store mode reads the list by aisle, so he walks one
    // straight path; otherwise the list reads in the order it was built.
    var items = inStore() ? aisleSort(a.slice()) : a;
    var aisle = inStore();
    var line = 'Your list: ' + items.map(function (x, i) {
      return (i + 1) + '. ' + shortName(x) + (x.qty > 1 ? ' times ' + x.qty : '') + (x.price != null ? ', ' + money(x.price) : '') + (x.store ? ' at ' + x.store : '') + (aisle ? aisleSuffix(x) : '');
    }).join('. ') + '.';
    say(line);
    renderList();
    return true;
  }
  function readLastCart() {
    var a = loadJSON(LASTCART_KEY);
    if (!a || !a.length) { say('I don\'t have a saved cart yet.'); return true; }
    var line = 'Your last cart: ' + a.map(function (x, i) {
      return (i + 1) + '. ' + shortName(x) + (x.price != null ? ', ' + money(x.price) : '') + (x.store ? ' at ' + x.store : '');
    }).join('. ') + '.';
    say(line);
    return true;
  }

  // ---------------- pending adds: summary first, yes adds it ----------------
  var pendingAdd = null;      // { product }
  var pendingRecipe = null;   // { dish, items: [{ query, product }] }
  var pendingWeekly = null;   // { items: [{ title, store, url, checkout_url, price, currency }] }
  var pendingPaper = null;    // Job 6: { items: [{ query, product }] } — a photographed paper list
  function summaryLine(p) {
    var warn = alreadyHaveLine(p);
    var rating = (p.rating != null && isFinite(parseFloat(p.rating)) && parseFloat(p.rating) > 0 && parseFloat(p.rating) <= 5) ? ', ' + parseFloat(p.rating).toFixed(1) + ' stars' : '';
    return (warn ? warn + ' ' : '') + shortName(p) + (p.price != null ? ', ' + priceOf(p) : '') + rating + (p.store ? ' at ' + p.store : '') + '. Add it?';
  }
  // ---------------- the list choice: his OWN list or the FAMILY list ----------------
  // Nothing goes to the family list without his choice. When a command
  // already names the list ("add it to my list" / "add it to the family
  // list") that list is used with no extra question. Otherwise — when a
  // family list exists — the app asks once, out loud, "Your list or the
  // family list?", and his answer picks the list. When no family list
  // exists yet, everything goes to his own list and no question is asked.
  var pendingListChoice = null;   // { apply: function (list) } — waits for his answer
  function isShared() {
    try { var SH = root.BAIN_SHARE; var st = SH && SH.state ? SH.state() : null; return !!(st && st.code); } catch (e) { return false; }
  }
  function listNameWords(list) { return list === 'family' ? 'the family list' : 'your list'; }
  function addWithChoice(namedList, apply) {
    // namedList: 'own' | 'family' | null (the command named no list).
    // apply(list) does the add and speaks the result.
    if (namedList === 'family' && !isShared()) {
      say('Your list isn\'t shared yet — say "share my list with" and a name to start a family list. I\'ll put it on your own list for now.');
      apply('own');
      return true;
    }
    if (namedList) { apply(namedList); return true; }
    if (!isShared()) { apply('own'); return true; }
    pendingListChoice = { apply: apply };
    say('Your list or the family list?');
    return true;
  }
  // Returns 'handled' (a list was chosen and the add ran), 'not-added'
  // ("never mind" — the add is dropped), 'clarify' (short answer that
  // names no list — ask again), or 'fallthrough' (a fresh request —
  // drop the pending add and let the text be handled normally).
  function handleListChoice(t) {
    var g = pendingListChoice;
    if (!g) return 'fallthrough';
    if (/^(never mind|forget it|cancel|stop|no|nope|not now)\s*$/.test(t)) {
      pendingListChoice = null;
      say('Okay, not added.');
      return 'not-added';
    }
    if (FRESH_START.test(t)) { pendingListChoice = null; return 'fallthrough'; }
    if (/^(my|your|mine|my own|own|private)\s*(list)?\s*$/.test(t) || /^(my|your)\s+list\s*$/.test(t)) {
      pendingListChoice = null;
      g.apply('own');
      return 'handled';
    }
    if (/^(family|shared|our)\s*(list)?\s*$/.test(t) || /^(the )?(family|shared)\s+list\s*$/.test(t)) {
      pendingListChoice = null;
      g.apply('family');
      return 'handled';
    }
    say('Say "my list" or "the family list".');
    return 'clarify';
  }
  function proposeAdd(p, listName) {
    if (!p) return false;
    pendingAdd = { product: p, list: listName || null };
    say(summaryLine(p));
    return true;
  }
  function confirmPending(kind, answer) {
    if (answer === 'no') {
      if (kind === 'add') pendingAdd = null;
      if (kind === 'recipe') pendingRecipe = null;
      if (kind === 'weekly') pendingWeekly = null;
      if (kind === 'paper') pendingPaper = null;
      say('Okay, not added.');
      return true;
    }
    // yes — the add itself goes through the list choice: his own list
    // or the family list, only by his choice (or the command's words).
    if (kind === 'add' && pendingAdd) {
      var p = pendingAdd.product, named = pendingAdd.list; pendingAdd = null;
      return addWithChoice(named, function (chosen) {
        if (chosen === 'own') snapshotBefore();
        var e = chosen === 'family' ? addFamilyItem(p) : addOne(p);
        var n = chosen === 'family' ? familyList().length : list().length;
        // Build 118 savings tally: record ONLY a real recorded saving —
        // the listing's own was-price above the price chosen. No
        // was-price, no record, no line. The tally only ever grows.
        var savedLine = '';
        try {
          var was = [p.was_price, p.old_price, p.list_price, p.compare_at_price].map(function (x) { return parseFloat(x); }).filter(function (x) { return isFinite(x); })[0];
          if (e && was != null && typeof p.price === 'number' && was > p.price && root.BAIN_SAVINGS) {
            if (root.BAIN_SAVINGS.record(was - p.price, shortName(p))) savedLine = ' ' + (root.BAIN_SAVINGS.line() || '');
          }
        } catch (e9) {}
        if (e) say((chosen === 'family' ? shortName(p) + ' is on the family list now — your family can see it. That is ' + n + (n === 1 ? ' thing' : ' things') + ' on the family list.' : shortName(p) + ' added. That is ' + n + (n === 1 ? ' thing' : ' things') + ' on your list now.') + savedLine);
        else say('I couldn\'t add that one. Try again.');
      });
    }
    if (kind === 'recipe' && pendingRecipe) {
      var items = pendingRecipe.items; pendingRecipe = null;
      return addWithChoice(null, function (list) {
        if (list === 'own') snapshotBefore();
        var added = [], missing = [];
        items.forEach(function (it) {
          if (!it.product) { missing.push(it.query); return; }
          if (list === 'family') { var f = addFamilyItem(it.product); if (f) added.push({ url: f.url, variantId: null, merged: false, prevQty: null, title: f.title }); return; }
          var hit = findInList(it.product.url, it.product.title);
          var prevQty = hit ? hit.entry.qty : null;
          var en = addOne(it.product);
          if (en) added.push({ url: en.url, variantId: en.variant_id, merged: !!hit, prevQty: prevQty, title: en.title });
        });
        if (added.length) noteAddAll(added, list);
        var total = 0; items.forEach(function (it) { if (it.product && it.product.price != null) total += it.product.price; });
        var line = 'Added ' + added.length + (added.length === 1 ? ' ingredient' : ' ingredients') + ' to ' + listNameWords(list) + (total > 0 ? ', about ' + money(total) + ' in all' : '') + '.';
        if (missing.length) line += ' I couldn\'t find ' + missing.join(', ') + '.';
        say(line);
      });
    }
    if (kind === 'paper' && pendingPaper) {
      // Job 6: a photographed paper list — same add-all shape as a
      // recipe, but the words say "from your paper list", not ingredients.
      var pitems = pendingPaper.items; pendingPaper = null;
      return addWithChoice(null, function (list) {
        if (list === 'own') snapshotBefore();
        var pAdded = [], pMissing = [];
        pitems.forEach(function (it) {
          if (!it.product) { pMissing.push(it.query); return; }
          if (list === 'family') { var pf = addFamilyItem(it.product); if (pf) pAdded.push({ url: pf.url, variantId: null, merged: false, prevQty: null, title: pf.title }); return; }
          var hit3 = findInList(it.product.url, it.product.title);
          var prevQty3 = hit3 ? hit3.entry.qty : null;
          var en3 = addOne(it.product);
          if (en3) pAdded.push({ url: en3.url, variantId: en3.variant_id, merged: !!hit3, prevQty: prevQty3, title: en3.title });
        });
        if (pAdded.length) noteAddAll(pAdded, list);
        var pline = 'Added ' + pAdded.length + (pAdded.length === 1 ? ' thing' : ' things') + ' from your paper list to ' + listNameWords(list) + '.';
        if (pMissing.length) pline += ' I couldn\'t find ' + pMissing.join(', ') + '.';
        say(pline);
      });
    }
    if (kind === 'weekly' && pendingWeekly) {
      var witems = pendingWeekly.items; pendingWeekly = null;
      return addWithChoice(null, function (list) {
        if (list === 'own') snapshotBefore();
        var wadded = [];
        witems.forEach(function (it) {
          if (list === 'family') { var wf = addFamilyItem({ title: it.title, store: it.store, url: it.url, price: it.price, currency: it.currency, checkout_url: it.checkout_url || it.url }); if (wf) wadded.push({ url: wf.url, variantId: null, merged: false, prevQty: null, title: wf.title }); return; }
          var hit2 = findInList(it.url, it.title);
          var prevQty2 = hit2 ? hit2.entry.qty : null;
          var en2 = addOne({ title: it.title, store: it.store, url: it.url, price: it.price, currency: it.currency, checkout_url: it.checkout_url || it.url });
          if (en2) wadded.push({ url: en2.url, variantId: en2.variant_id, merged: !!hit2, prevQty: prevQty2, title: en2.title });
        });
        if (wadded.length) noteAddAll(wadded, list);
        if (list === 'family') {
          say('Your weekly shop is on the family list — ' + wadded.length + ' things. Say "buy the family list one by one" when you\'re ready.');
        } else {
          say('Your weekly shop is on your list — ' + wadded.length + ' things. Now buying them one by one.');
          startWalk('own');
        }
      });
    }
    return false;
  }
  function setPendingRecipe(recipe, groups) {
    if (!recipe || !Array.isArray(groups)) return false;
    var items = groups.map(function (g) {
      return { query: g.query || '', product: (Array.isArray(g.products) && g.products.length) ? g.products[0] : null };
    });
    if (!items.length) return false;
    pendingRecipe = { dish: recipe.dish || '', items: items };
    return true;
  }

  // ---------------- weekly shop: the usual basket, from Buy again ----------------
  function usualBasket() {
    var h = null;
    try { var H = root.BAIN_HIST; if (H && H.all) h = H.all(); } catch (e) {}
    if (!h || !h.length) return [];
    return h.filter(function (x) { return (x.count || 0) >= 2 && x.url && x.title; })
      .sort(function (a, b) { return ((b.count || 0) - (a.count || 0)) || ((b.last || 0) - (a.last || 0)); })
      .slice(0, 8)
      .map(function (x) { return { title: x.title, store: x.store || '', url: x.url, checkout_url: x.url, price: x.price != null ? x.price : null, currency: x.currency || null, count: x.count }; });
  }
  function startWeeklyShop() {
    var items = usualBasket();
    if (!items.length) { say('You don\'t have a usual basket yet — buy a few things more than once and I\'ll build one from what you buy most.'); return true; }
    var total = 0; items.forEach(function (it) { if (it.price != null) total += it.price; });
    var line = 'Your usual basket: ' + items.map(function (it, i) {
      return (i + 1) + '. ' + shortName(it) + (it.price != null ? ', ' + money(it.price) + ' last time' : '') + (it.store ? ' at ' + it.store : '');
    }).join('. ') + '.' + (total > 0 ? ' About ' + money(total) + ' in all.' : '') + ' Buy them one by one?';
    pendingWeekly = { items: items };
    say(line);
    return true;
  }

  // ---------------- running low: due to re-buy, from Buy again history ----------------
  function intervalWords(days) {
    if (days <= 1) return 'every day';
    if (days <= 8) return 'every week';
    if (days <= 15) return 'every 2 weeks';
    if (days <= 32) return 'every month';
    return 'every ' + Math.round(days) + ' days';
  }
  // Build 127 (Dec 16, 2026): running-low told Nati he was running
  // low on a 24six MP3 player he only SEARCHED, never bought. Rule:
  // running-low is ONLY for things actually BOUGHT (went to store
  // checkout, history.js buys/firstBuy/lastBuy — opening a result or
  // adding to a list is not buying) AND consumables that run out.
  // Devices/electronics/one-time items never qualify; if it is not
  // clearly a consumable, say nothing proactive.
  var CONSUMABLE = /\b(milk|eggs?|bread|butter|cheese|yogurt|coffee|tea|sugar|flour|rice|pasta|cereal|oatmeal|snacks?|cookies?|crackers?|chips|juice|soda|water bottles?|baby formula|formula|diapers?|wipes|soap|shampoo|conditioner|toothpaste|toothbrush(es)?|deodorant|lotion|sunscreen|detergent|bleach|cleaner|dish soap|laundry|paper towels?|toilet paper|tissues?|napkins?|trash bags?|batteries|battery|pet food|dog food|cat food|vitamins?|medicine|band-?aids?|razors?|shaving|feminine|pads|tampons|sponges?|foil|plastic wrap|ziploc|light ?bulbs?)\b/;
  var NEVER_RUNNING_LOW = /\b(24six|mp3|player|phone|iphone|android|tablet|ipad|laptop|computer|tv|television|headphones?|earbuds?|speaker|watch|smartwatch|camera|console|playstation|xbox|nintendo|shoes?|sneakers?|boots?|shirt|dress|pants|jacket|coat|hat|furniture|sofa|couch|chair|table|bed|mattress|lamp|toy|game|book|bike|car|appliance|fridge|washer|dryer|microwave|oven|blender|charger|cable|case|cover)\b/;
  function isConsumable(title) {
    var t = norm(title);
    if (!t || NEVER_RUNNING_LOW.test(t)) return false;
    return CONSUMABLE.test(t);
  }
  // Dec 21, 2026 (Nati, Dec 20 10:40 PM: running-low is OPTIONAL, per
  // person, per kind of thing): running-low now lives in runninglow.js.
  // It is OFF by default and counts ONLY what the person SAID they bought
  // ("I bought milk") at the interval they SAID ("I buy milk every week").
  // Buy-again history (taps / store opens) is no longer read for it — a
  // tap is not a purchase and a rhythm is never worked out from taps.
  // legacyHistoryDue() below is kept only so old tests of the tap filter
  // still run; nothing spoken uses it.
  function RLOW() { return root.BAIN_RUNLOW || null; }
  function dueItems() {
    var R = RLOW();
    if (!R || !R.due) return [];
    try { return R.due(); } catch (e) { return []; }
  }
  function legacyHistoryDue() {
    var h = null;
    try { var H = root.BAIN_HIST; if (H && H.all) h = H.all(); } catch (e) {}
    if (!h) return [];
    var now = Date.now(), out = [];
    h.forEach(function (x) {
      // actually bought at least twice (legacy entries with no buy
      // record are unproven — searched/opened only — never due)
      if ((x.buys || 0) < 2 || !x.firstBuy || !x.lastBuy || !x.title) return;
      if (!isConsumable(x.title + ' ' + (x.name || ''))) return;
      var spanDays = (x.lastBuy - x.firstBuy) / 86400000;
      var interval = spanDays / ((x.buys || 0) - 1);
      if (!(interval >= 1 && interval <= 60)) return;   // no usable rhythm yet
      var since = (now - x.lastBuy) / 86400000;
      if (since > 120) return;   // not bought for months: not a regular any more
      if (since < interval * 0.9) return;   // not due yet
      out.push({ name: x.name || x.title, title: x.title, store: x.store || '', interval: interval, since: Math.round(since) });
    });
    out.sort(function (a, b) { return (b.since / b.interval) - (a.since / a.interval); });
    return out.slice(0, 5);
  }
  function readRunningLow() {
    // only runninglow.js answers (off = says it is off and how to turn it
    // on; on = only told-bought items at the told interval)
    var R = RLOW();
    var line = R && R.handle ? R.handle('what am i running low on') : null;
    say(line || 'Running low is off.');
    return true;
  }

  // ---------------- price history: "was this cheaper last month?" ----------------
  function priceHistoryAnswer(words) {
    var PH = root.BAIN_PRICEHIST;
    if (!PH || !PH.history || !PH.verdict) return false;
    var p = words && words.length ? findProduct(words, null) : (results()[0] || null);
    if (!p) { say('Search for it first, then ask me if it was cheaper before.'); return true; }
    var e = PH.history(p.title, p.store);
    var v = PH.verdict(e, (typeof p.price === 'number') ? p.price : null);
    say(v.text);
    return true;
  }

  // ---------------- "do I already have this?" ----------------
  function haveThisAnswer(words) {
    var p = words && words.length ? findProduct(words, null) : (results()[0] || null);
    if (!p) { say('Search for it first, then ask me if you already have it.'); return true; }
    var a = alreadyHave(p);
    var name = shortName(p);
    if (a && a.onList && a.boughtDays != null && a.boughtDays <= 30) say('Yes — ' + name + ' is already on your list, and you bought it ' + (a.boughtDays === 0 ? 'today' : a.boughtDays === 1 ? 'yesterday' : a.boughtDays + ' days ago') + (a.boughtStore ? ' at ' + a.boughtStore : '') + '.');
    else if (a && a.onList) say('Yes — ' + name + ' is already on your list.');
    else if (a && a.boughtDays != null && a.boughtDays <= 30) say('You bought ' + name + ' ' + (a.boughtDays === 0 ? 'today' : a.boughtDays === 1 ? 'yesterday' : a.boughtDays + ' days ago') + (a.boughtStore ? ' at ' + a.boughtStore : '') + '. It is not on your list now.');
    else say('No — you haven\'t bought ' + name + ' recently and it\'s not on your list.');
    return true;
  }

  // ---------------- the buy walk: one item at a time, spoken at every step ----------------
  function loadWalk() { return loadJSON(WALK_KEY); }
  function saveWalk(w) { if (w) saveJSON(WALK_KEY, w); else sdel(WALK_KEY); }
  var openTimer = null;
  function clearOpenTimer() { if (openTimer != null) { try { root.clearTimeout(openTimer); } catch (e) {} openTimer = null; } }
  function stepLine(item, first) {
    var name = shortName({ title: item.title });
    var price = (item.price != null) ? ', ' + money(item.price) : '';
    return (first ? 'First, ' : 'Now ') + (item.store || 'the store') + ' — ' + name + price + '.';
  }
  // Speak the step, THEN open: the wait is the line at reading speed
  // plus a beat — never open under her voice, never leave her wondering
  // where she is going.
  // how: 'command' — only for the first pick right after his own
  // "buy them one by one" (his buy words name this walk). Every later
  // pick waits for his clear yes (askNext) — never opens on its own.
  function speakAndOpen(item, line, how) {
    say(line);
    var n = String(line || '').split(/\s+/).filter(Boolean).length;
    clearOpenTimer();
    openTimer = root.setTimeout(function () {
      openTimer = null;
      var c = CO();
      if (!c || !c.go) return;
      var ok = c.go({ checkout_url: item.checkout_url || item.url, store: item.store, title: item.title, url: item.url }, true, how || 'yes');
      if (!ok) say('I couldn\'t open ' + (item.store || 'that store') + '. Say next to skip it.');
    }, Math.min(6000, 1200 + 450 * n));
  }
  // Dec 20, 2026: the next store is ANNOUNCED, then she waits for his
  // clear yes. "Yes" / "open it" opens it; "next" skips it; anything
  // else is a new request (the walk stays, the question is dropped —
  // "continue" or "yes" later asks again via the walk's own words).
  function askNext(item, line) {
    clearOpenTimer();
    var store = item.store || 'the store';
    // (her question never says "yes" or "open <store>" itself, so her own
    // words heard back can never answer it)
    var q = line + ' Do you want it opened now? Or say next to skip it.';
    say(q);
    var G = gate();
    if (!G || !G.offer) return;
    G.offer({ store: store, words: wordsOf(item.title || '').slice(0, 8), line: q, open: function () {
      var c = CO();
      if (!c || !c.go) return;
      var ok = c.go({ checkout_url: item.checkout_url || item.url, store: item.store, title: item.title, url: item.url }, true, 'yes');
      if (!ok) say('I couldn\'t open ' + store + '. Say next to skip it.');
      else say('Opening ' + store + '.');
    } });
  }
  function startWalk(listName) {
    // listName: 'own' (default — his private list) or 'family' (the
    // shared list). The walk buys from that list only, and done items
    // leave that list only.
    listName = listName === 'family' ? 'family' : 'own';
    var items = [];
    if (listName === 'family') {
      if (!isShared()) { say('Your list isn\'t shared yet — say "share my list with" and a name to start a family list.'); return true; }
      var fam = familyList();
      if (!fam.length) { say('The family list is empty.'); return true; }
      fam.forEach(function (x) {
        items.push({ title: x.title, store: x.store, url: x.url, checkout_url: x.checkout_url || x.url, price: x.price != null ? x.price : null, currency: x.currency || null });
      });
    } else {
      var c = CO(); if (!c || !c.groups) { say('Your list is empty.'); return true; }
      var a = list();
      if (!a.length) { say('Your list is empty.'); return true; }
      c.groups().forEach(function (g) {
        g.items.forEach(function (x) {
          items.push({ title: x.title, store: x.store, url: x.url, checkout_url: x.checkout_url || x.url, price: x.price != null ? x.price : null, currency: x.currency || null });
        });
      });
    }
    if (!items.length) { say(listName === 'family' ? 'The family list is empty.' : 'Your list is empty.'); return true; }
    var w = { items: items, at: 0, done: 0, skipped: [], total: items.length, startedAt: Date.now(), askedAt: Date.now(), list: listName };
    saveWalk(w);
    var first = items[0];
    // his own "buy them one by one" is the buy for this first pick
    speakAndOpen(first, 'Buying ' + (listName === 'family' ? 'the family list ' : '') + 'one by one — ' + items.length + (items.length === 1 ? ' thing' : ' things') + '. ' + stepLine(first, true), 'command');
    return true;
  }
  function currentItem(w) { return w && w.items && w.items[w.at] ? w.items[w.at] : null; }
  function finishWalk(w) {
    var total = w.total || (w.items ? w.items.length : 0), done = w.done || 0;
    saveWalk(null);
    clearOpenTimer();
    try { var G0 = gate(); if (G0 && G0.clear) G0.clear(); } catch (eG) {}
    try { var L = root.BAIN_RETURN && root.BAIN_RETURN.LEFT_KEY ? root.BAIN_RETURN.LEFT_KEY : 'bain:leftForCheckout'; sdel(L); } catch (e) {}
    renderList();
    var listW = w.list === 'family' ? 'the family list' : 'your list';
    if (w.skipped && w.skipped.length) say('That\'s everything. Still on ' + listW + ': ' + w.skipped.join(', ') + '.');
    else say('That\'s everything — all ' + total + ' done.');
    return { handled: true };
  }
  function advanceWalk(w, line) {
    // move to the next pick: speak where we are going, then WAIT for
    // his clear yes (Dec 20, 2026 — never open a store until he says
    // so; the old walk opened the next store by itself on return)
    w.at++;
    if (w.at >= w.items.length) return finishWalk(w);
    w.askedAt = Date.now();
    saveWalk(w);
    var item = w.items[w.at];
    askNext(item, line + ' ' + stepLine(item, false));
    return { handled: true };
  }
  // The return from a store page (called by returntop.js onReturn before
  // it asks "do you want to continue shopping?"). The item just visited
  // is done: it leaves the list, and the walk speaks the done line, then
  // the next store and item, before opening that page.
  function walkReturn() {
    var w = loadWalk();
    if (!w || !w.items || !w.items.length) return { handled: false };
    if (Date.now() - (w.startedAt || 0) > 6 * 3600 * 1000) { saveWalk(null); return { handled: false }; }
    var item = currentItem(w);
    if (!item) { saveWalk(null); return { handled: false }; }
    // a real return from a store page: the left-for-checkout flag must
    // match the last checkout, exactly as returntop checks it — anything
    // else (fresh open, stale flag) is not this walk's return.
    var lc = null;
    try { var c = CO(); if (c && c.lastCo) lc = c.lastCo(); } catch (e) {}
    var left = sget('bain:leftForCheckout');
    if (!lc || lc.at == null || !left || String(left) !== String(lc.at)) return { handled: false };
    if (w.list !== 'family') snapshotBefore();
    var hit = findInList(item.url, item.title);
    if (w.list === 'family') {
      if (familyList().some(function (x) { return x.url === item.url; })) { noteRemove({ title: item.title, store: item.store, url: item.url, price: item.price, currency: item.currency, checkout_url: item.checkout_url }, -1, 'family'); removeFamilyItem(item.url); }
    } else if (hit) { noteRemove(hit.entry, hit.index, 'own'); removeByUrl(item.url); }
    w.done = (w.done || 0) + 1;
    renderList();
    var doneLine = (item.store || 'That store') + ' done.';
    return advanceWalk(w, doneLine);
  }
  function skipCurrent() {
    var w = loadWalk();
    if (!w) return false;
    var item = currentItem(w);
    if (!item) { saveWalk(null); return false; }
    clearOpenTimer();
    w.skipped = w.skipped || [];
    w.skipped.push(shortName({ title: item.title }));
    // a skipped pick stays on the list — it is not done, only passed over
    return !!advanceWalk(w, 'Skipped the ' + shortName({ title: item.title }) + '.');
  }
  function removeCurrent() {
    var w = loadWalk();
    if (!w) return false;
    var item = currentItem(w);
    if (!item) { saveWalk(null); return false; }
    clearOpenTimer();
    if (w.list !== 'family') snapshotBefore();
    if (w.list === 'family') {
      if (familyList().some(function (x) { return x.url === item.url; })) { noteRemove({ title: item.title, store: item.store, url: item.url, price: item.price, currency: item.currency, checkout_url: item.checkout_url }, -1, 'family'); removeFamilyItem(item.url); }
    } else {
      var hit = findInList(item.url, item.title);
      if (hit) { noteRemove(hit.entry, hit.index, 'own'); removeByUrl(item.url); }
    }
    renderList();
    return !!advanceWalk(w, 'Removed the ' + shortName({ title: item.title }) + '.');
  }

  // ---------------- welcome back: the list, read back when he returns ----------------
  var welcomed = false;
  function maybeWelcomeBack() {
    if (welcomed) return false;
    welcomed = true;
    var a = list();
    // Dec 21, 2026: running-low is optional. OFF (the default) = '' —
    // nothing about running low in the opening line. ON = at most one
    // calm line for one item the person told us they bought, at the
    // interval they told us, once per purchase. Never searches, never
    // opens a store, never asks to buy.
    var rlLine = '';
    try { var R = RLOW(); if (R && R.openingLine) rlLine = R.openingLine() || ''; } catch (eR) { rlLine = ''; }
    var dueReb = dueSchedules();
    if (!a.length && !rlLine && !dueReb.length) return false;
    // Build 126: ONE proactive line at open, not a stack — greeting
    // + welcome + running-low + nudge piled up while the mic was live
    // and she heard herself back as a turn (Dec 16 6:36 PM, he said
    // nothing). Proactive lines never auto-search.
    var openLine = '';
    if (a.length) openLine = 'Welcome back. ' + a.length + (a.length === 1 ? ' thing' : ' things') + ' on your list.';
    if (rlLine) openLine += (openLine ? ' ' : '') + rlLine;
    if (openLine) say(openLine);
    // Job 7: a scheduled re-buy that is due asks his yes first
    maybeDueRebuy();
    return true;
  }

  // ---------------- Job 6: cheaper, reviews, orders, paper list, in-store, brands, spending, family share ----------------
  function searchFetch(query, maxPrice, fresh) {
    var f = root.fetch;
    if (!f) return Promise.resolve(null);
    var body = { query: query, broad_ok: true };   // build 121: a re-search (cheaper one, fair price, deals) searches what was already asked — never a type question with no one to answer it
    if (maxPrice != null && isFinite(maxPrice)) body.max_price = maxPrice;
    if (fresh) body.fresh = true;   // Job 7: a saved-search or family-deals check is genuinely live, never cached
    return f('/api/shop/search', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
      .then(function (r) { return r.json().catch(function () { return null; }); })
      .then(function (j) { return (j && !j.error && Array.isArray(j.products)) ? j.products : null; })
      .catch(function () { return null; });
  }
  function agoWords(days) {
    if (days <= 0) return 'today';
    if (days === 1) return 'yesterday';
    return days + ' days ago';
  }

  // "find me a cheaper one" — the same search, fresh prices, cheaper than
  // the one on screen. Never invents a price: only live search results.
  function cheaperOne() {
    var cur = results()[0] || null;
    if (!cur) { say('Search for something first, then ask me to find a cheaper one.'); return true; }
    var curPrice = (typeof cur.price === 'number') ? cur.price : null;
    if (curPrice == null) { say('That one has no price listed, so I can\'t tell what would be cheaper.'); return true; }
    var q = null, s = S();
    if (s && s.query) q = (typeof s.query === 'string') ? s.query : s.query.query;
    if (!q) q = cur.title || cur.short_name || '';
    if (!q) { say('Search for something first, then ask me to find a cheaper one.'); return true; }
    say('Looking for a cheaper one.');
    searchFetch(q).then(function (ps) {
      if (!ps || !ps.length) { say('I couldn\'t search for a cheaper one just now.'); return; }
      var cheaper = ps.filter(function (p) { return typeof p.price === 'number' && p.price < curPrice && p.url !== cur.url; })
        .sort(function (a, b) { return a.price - b.price; }).slice(0, 3);
      if (!cheaper.length) { say('I couldn\'t find a cheaper one — ' + money(curPrice) + ' is the lowest I found.'); return; }
      say('Cheaper than ' + money(curPrice) + ': ' + cheaper.map(function (p, i) { return (i + 1) + '. ' + shortName(p) + ', ' + money(p.price) + ' at ' + (p.store || 'a store'); }).join('. ') + '.');
    }).catch(function () { say('I couldn\'t search for a cheaper one just now.'); });
    return true;
  }

  // "what do people say about this?" — the real reviews the store
  // publishes (reviews.js), never invented. Rating + count only when the
  // written reviews could not be read; plain "none" when there are none.
  // Build 130: two sentences only (reviews.js twoSentences), and the
  // listing's own review data is used first (no network). "About number
  // 2" picks that result; otherwise the one he chose, else number 1.
  function reviewsFor(n) {
    var RV = root.BAIN_REVIEWS;
    if (!RV || !RV.describe) { say('I can\'t read reviews right now.'); return true; }
    var res = results();
    if (!res.length) { say('Search for something first, then ask what people say about it.'); return true; }
    var s0 = S(), idx = (n && n >= 1) ? n - 1 : ((s0 && typeof s0.chosen === 'number' && s0.chosen >= 0 && s0.chosen < res.length) ? s0.chosen : 0);
    if (idx >= res.length) { say('I have ' + res.length + (res.length === 1 ? ' result' : ' results') + '. Ask about a number from 1 to ' + res.length + '.'); return true; }
    var p = res[idx];
    var own = RV.fromProduct ? RV.fromProduct(p) : null;
    if (own && RV.twoSentences) { say(RV.twoSentences(own).text); return true; }
    function done(d) {
      if (!d || d.error) { say('I couldn\'t read the reviews for this one just now.'); return; }
      try { say(RV.twoSentences ? RV.twoSentences(d).text : RV.describe(d).text); } catch (e) { say('I couldn\'t read the reviews for this one just now.'); }
    }
    try {
      var a = APP();
      if (a && a.details) { a.details(idx).then(done).catch(function () { done(null); }); return true; }
    } catch (e) {}
    var f = root.fetch;
    if (!f) { say('I couldn\'t read the reviews for this one just now.'); return true; }
    f('/api/shop/details', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ url: p.url, store: p.store, image: p.image || null }) })
      .then(function (r) { return r.json().catch(function () { return null; }); }).then(done).catch(function () { done(null); });
    return true;
  }

  // "where is my order?" — his recent picks from every store, newest
  // first. Honest limit, spoken out loud: AIN Shop never sees a store's
  // checkout, so it cannot know a delivery status — it can only open the
  // store's own order page (orders.js) for a store he names.
  function ordersList(storeName) {
    if (storeName) {
      var O = root.BAIN_ORDERS;
      if (O && O.resolve && O.open && O.sentence) {
        var p = null;
        try { p = O.resolve('track', storeName, null); } catch (e) {}
        if (p && !p.ask) {
          // Dec 20, 2026: spoken words never open a store page by
          // themselves (her own "track my order at Walmart" line heard
          // back used to). She offers; his clear yes, or a tap on that
          // store's own button, opens it (orders.js offerOpen).
          if (O.offerOpen) { try { O.offerOpen(p, { speak: say }); } catch (e2) {} }
          else say(O.sentence(p));
          return true;
        }
        say('I don\'t know ' + storeName + '\'s order page. Here are your recent picks instead.');
      }
    }
    var h = null;
    try { var H = root.BAIN_HIST; if (H && H.all) h = H.all(); } catch (e) {}
    if (!h || !h.length) { say('You haven\'t picked anything to buy yet, so there are no orders to list.'); return true; }
    var items = h.slice().sort(function (a, b) { return (b.last || 0) - (a.last || 0); }).slice(0, 8);
    say('Your recent picks, newest first: ' + items.map(function (x, i) {
      return (i + 1) + '. ' + shortName(x) + (x.store ? ' at ' + x.store : '') + (x.last ? ', ' + agoWords(daysAgo(x.last)) : '');
    }).join('. ') + '. I can\'t see the store\'s delivery status — AIN Shop never sees the checkout. Say "track my order at Walmart" and I\'ll offer to open the store\'s order page.');
    return true;
  }

  // "read my paper list" — a photo of a handwritten list: the camera
  // reads the lines (identify list_lines), each line is searched, and
  // the found items are read back for a yes before anything is added —
  // the same confirm-first rule as every other add.
  function setPendingPaper(groups) {
    if (!Array.isArray(groups) || !groups.length) return false;
    pendingPaper = { items: groups.map(function (g) { return { query: g.query || '', product: (Array.isArray(g.products) && g.products.length) ? g.products[0] : null }; }) };
    return true;
  }
  function paperList() {
    var c = CO();
    if (!c || !c.camOpen) { say('I can\'t open the camera right now.'); return true; }
    c.camOpen(paperListResult).then(function (r) { if (r && r.error) say('I couldn\'t open the camera.'); });
    return true;
  }
  function paperListResult(r) {
    if (!r || r.error || !r.list_lines || !r.list_lines.length) { say('I couldn\'t read a list in that photo. Try again with the list flat and well lit.'); return; }
    var lines = r.list_lines.slice(0, 8);
    say('I see: ' + lines.join(', ') + '. Searching for each one.');
    var jobs = lines.map(function (q) { return searchFetch(q).then(function (ps) { return { query: q, products: ps || [] }; }); });
    Promise.all(jobs).then(function (groups) {
      if (!setPendingPaper(groups)) { say('I couldn\'t search those just now.'); return; }
      var found = groups.filter(function (g) { return g.products.length; }).length;
      say('Found ' + found + ' of ' + lines.length + ': ' + groups.map(function (g) {
        var p = g.products[0];
        return p ? shortName(p) + (p.price != null ? ' ' + money(p.price) : '') + ' at ' + (p.store || 'a store') : 'nothing for ' + g.query;
      }).join(', ') + '. Add them all to your list?');
    }).catch(function () { say('I couldn\'t search those just now.'); });
  }

  // In-store mode — "where are the scissors?" answers from what was
  // taught (memory.js, this phone first, then the shared memory); an
  // aisle is never guessed. With in-store mode on, the list reads back
  // sorted by aisle so he walks one straight path.
  function inStore() { return sget('bain:instore') === '1'; }
  function setInStore(on) {
    if (on) { sset('bain:instore', '1'); say('In-store mode on. I\'ll read your list by aisle.'); }
    else { sdel('bain:instore'); say('In-store mode off.'); }
    return true;
  }
  function aisleLocalFor(x) {
    // a taught name is short ("scissors") while a list title is long
    // ("HENCKELS 3-Piece Scissors Set"), so the distinctive words of the
    // title are tried too — exact name first, then its words, with the
    // store, then without it. The spoken answer always names the store
    // the teaching came from, so a match at another store is never
    // passed off as this one.
    return aisleFind([shortName(x), x.title || ''], x.store || '');
  }
  function aisleFind(names, store) {
    var M = root.BAIN_MEMORY;
    if (!M || !M.aisleLocal) return null;
    var tried = {};
    function attempt(n, s) {
      if (!n) return null;
      var k = n + '|' + (s || '');
      if (tried[k]) return null;
      tried[k] = 1;
      try { return M.aisleLocal(n, s || null); } catch (e) { return null; }
    }
    var i, j, a;
    for (i = 0; i < names.length; i++) { a = attempt(names[i], store); if (a) return a; }
    for (i = 0; i < names.length; i++) {
      var ws = wordsOf(names[i]).filter(function (x) { return x.length >= 4; });
      for (j = 0; j < ws.length; j++) { a = attempt(ws[j], store); if (a) return a; }
    }
    for (i = 0; i < names.length; i++) { a = attempt(names[i], null); if (a) return a; }
    for (i = 0; i < names.length; i++) {
      var ws2 = wordsOf(names[i]).filter(function (x) { return x.length >= 4; });
      for (j = 0; j < ws2.length; j++) { a = attempt(ws2[j], null); if (a) return a; }
    }
    return null;
  }
  function aisleSuffix(x) {
    var a = aisleLocalFor(x);
    if (!a) return '';
    return ', aisle ' + a.aisle + (a.shelf ? ', shelf ' + a.shelf : '');
  }
  function aisleSort(items) {
    function aisleNum(a) { var m = /^\s*(\d+)/.exec(String(a || '')); return m ? parseInt(m[1], 10) : null; }
    return items.map(function (x, i) { return { x: x, i: i, a: aisleLocalFor(x) }; }).sort(function (u, v) {
      if (u.a && !v.a) return -1;
      if (!u.a && v.a) return 1;
      if (u.a && v.a) {
        var nu = aisleNum(u.a.aisle), nv = aisleNum(v.a.aisle);
        if (nu != null && nv != null && nu !== nv) return nu - nv;
        if (u.a.aisle !== v.a.aisle) return String(u.a.aisle) < String(v.a.aisle) ? -1 : 1;
      }
      return u.i - v.i;
    }).map(function (o) { return o.x; });
  }
  function aisleFor(words, namedStore) {
    var M = root.BAIN_MEMORY;
    var p = (words && words.length) ? findProduct(words, namedStore || null) : (results()[0] || null);
    var name = (words && words.length) ? words.join(' ') : (p ? (p.short_name || p.title || '') : '');
    var store = namedStore || (p ? (p.store || '') : '');
    if (!name) { say('Tell me the item — say "where are the scissors?"'); return true; }
    if (!M) { say('I don\'t know the aisle for ' + name + ' — nobody has taught me where it sits yet.'); return true; }
    var names = [];
    if (words && words.length) names.push(words.join(' '));
    if (name && names.indexOf(name) === -1) names.push(name);
    var local = aisleFind(names, store);
    if (local) {
      say('The ' + name + ' is on aisle ' + local.aisle + (local.shelf ? ', shelf ' + local.shelf : '') + (local.store ? ' at ' + local.store : '') + '.');
      return true;
    }
    if (!M.lookup || !M.describe) { say('I don\'t know the aisle for ' + name + ' — nobody has taught me where it sits yet.'); return true; }
    M.lookup(name, store || null).then(function (r) {
      try { say(M.describe(r, name, store || null)); } catch (e) { say('I couldn\'t look that up just now.'); }
    }).catch(function () { say('I couldn\'t look that up just now.'); });
    return true;
  }

  // "follow this brand" — a watch per brand: checking it runs one fresh
  // search for "{brand} sale" and reads the sale items it finds (prices
  // fresh-checked, never invented). A brand with no sale says so plainly.
  var BRAND_KEY = 'bain:brandwatches';
  function brandWatches() { var a = loadJSON(BRAND_KEY); return Array.isArray(a) ? a : []; }
  function followBrand(brand, display) {
    brand = norm(brand);
    display = (display || brand || '').trim();
    if (!brand) { say('Tell me the brand — say "follow Nike".'); return true; }
    var all = brandWatches();
    if (all.some(function (w) { return w.brand === brand; })) { say('I\'m already watching ' + display + ' for sales.'); return true; }
    all.push({ brand: brand, display: display, added_at: Date.now() });
    saveJSON(BRAND_KEY, all);
    say('I\'ll watch ' + display + ' and tell you when it has a sale. Say "check my brand watches" any time to check now.');
    return true;
  }
  function checkBrandWatches() {
    var all = brandWatches();
    if (!all.length) { say('You\'re not following any brand yet. Say "follow Nike" to watch a brand.'); return true; }
    say('Checking your brands.');
    var jobs = all.map(function (w) {
      return searchFetch(w.display + ' sale').then(function (ps) { return { w: w, ps: ps || [] }; });
    });
    Promise.all(jobs).then(function (rs) {
      var lines = rs.map(function (r) {
        var top = r.ps.filter(function (p) { return typeof p.price === 'number'; }).slice(0, 2);
        if (!top.length) return r.w.display + ': no sale found right now.';
        return r.w.display + ': ' + top.map(function (p) { return shortName(p) + ', ' + money(p.price) + ' at ' + (p.store || 'a store'); }).join('; ') + '.';
      });
      say(lines.join(' '));
    }).catch(function () { say('I couldn\'t check your brands just now.'); });
    return true;
  }

  // "how much did I spend this month?" — the prices of the items he
  // picked to buy (history.js), total plus by store. Honest limit,
  // spoken with the answer: these are picks, not store receipts — the
  // app never sees a checkout.
  function spendingTotals(entries, fromMs, toMs) {
    var total = 0, byStore = {};
    (entries || []).forEach(function (x) {
      if (x.price == null || !isFinite(x.price) || !x.last) return;
      if (x.last < fromMs || x.last > toMs) return;
      total += x.price;
      var s = x.store || 'a store';
      byStore[s] = (byStore[s] || 0) + x.price;
    });
    return { total: total, byStore: byStore };
  }
  function spending(which) {
    var now = Date.now(), from, to = now, label;
    if (which === 'last') {
      var d = new Date();
      from = new Date(d.getFullYear(), d.getMonth() - 1, 1).getTime();
      to = new Date(d.getFullYear(), d.getMonth(), 1).getTime() - 1;
      label = 'Last month';
    } else if (which === 'week') {
      from = now - 7 * 86400000;
      label = 'This week';
    } else {
      var d2 = new Date();
      from = new Date(d2.getFullYear(), d2.getMonth(), 1).getTime();
      label = 'This month';
    }
    var h = null;
    try { var H = root.BAIN_HIST; if (H && H.all) h = H.all(); } catch (e) {}
    var t = spendingTotals(h || [], from, to);
    if (!t.total) { say(label + ' you haven\'t picked anything to buy yet.'); return true; }
    var stores = Object.keys(t.byStore).map(function (s) { return money(t.byStore[s]) + ' at ' + s; }).join(', ');
    say(label + ' you picked ' + money(t.total) + ' worth — ' + stores + '. That\'s the items you picked to buy; I can\'t see the store\'s receipts.');
    return true;
  }

  // Family shared list — the client half of sharelist.js. The family
  // list is a SEPARATE list from his own list: it lives on the server
  // with a local mirror (bain:familylist). A sync refreshes the mirror
  // from the server and retries pushing mirror items the server has
  // not seen yet. His own list (bain:basket) is private and is never
  // pushed, and the two lists are never merged. New arrivals are
  // announced with who added what.
  function retryFamilyPush(serverItems) {
    var SH = root.BAIN_SHARE;
    if (!SH || !SH.pushItem) return;
    var have = {};
    (serverItems || []).forEach(function (it) { if (it && it.url) have[it.url] = true; });
    familyList().forEach(function (x) {
      if (!x.url || have[x.url]) return;
      SH.pushItem({ url: x.url, title: x.title, price: x.price != null ? x.price : null, store: x.store || '' }).catch(function () {});
    });
  }
  function syncShared() {
    var SH = root.BAIN_SHARE;
    if (!SH || !SH.sync) { say('Sharing isn\'t available right now.'); return true; }
    var st = SH.state ? SH.state() : null;
    if (!st || !st.code) { say('Your list isn\'t shared with anyone yet. Say "share my list with" and a name to invite someone.'); return true; }
    say('Syncing your shared list.');
    SH.sync().then(function (j) {
      if (!j || j.error) { say('I couldn\'t sync the shared list just now.'); return; }
      var r = refreshFamilyMirror(j.items || []);
      retryFamilyPush(j.items || []);
      var line = 'Synced. ' + r.count + (r.count === 1 ? ' thing' : ' things') + ' on the family list.';
      if (r.fresh.length) line += ' New: ' + r.fresh.map(function (x) { return shortName(x) + (x.added_by ? ' added by ' + x.added_by : ''); }).join(', ') + '.';
      say(line);
    }).catch(function () { say('I couldn\'t sync the shared list just now.'); });
    return true;
  }
  function syncSharedQuiet() {
    var SH = root.BAIN_SHARE;
    if (!SH || !SH.sync) return;
    var st = SH.state ? SH.state() : null;
    if (!st || !st.code) return;
    SH.sync().then(function (j) {
      if (!j || j.error) return;
      refreshFamilyMirror(j.items || []);
      retryFamilyPush(j.items || []);
    }).catch(function () {});
  }
  // "show the family list" — reads the family mirror, fresh from the
  // server when it can, with who added each thing.
  function readFamilyList() {
    var SH = root.BAIN_SHARE;
    if (!SH || !SH.sync) { say('Sharing isn\'t available right now.'); return true; }
    var st = SH.state ? SH.state() : null;
    if (!st || !st.code) { say('Your list isn\'t shared with anyone yet. Say "share my list with" and a name to start a family list.'); return true; }
    SH.sync().then(function (j) {
      if (!j || j.error) { say('I couldn\'t check the family list just now.'); return; }
      refreshFamilyMirror(j.items || []);
      var a = familyList();
      if (!a.length) { say('The family list is empty.'); return; }
      say('Family list: ' + a.map(function (x, i) {
        return (i + 1) + '. ' + shortName(x) + (x.price != null ? ', ' + money(x.price) : '') + (x.store ? ' at ' + x.store : '') + (x.added_by ? ', added by ' + x.added_by : '');
      }).join('. ') + '.');
      renderList();
    }).catch(function () { say('I couldn\'t check the family list just now.'); });
    return true;
  }
  function shareWith(name) {
    var SH = root.BAIN_SHARE;
    if (!SH || !SH.invite) { say('Sharing isn\'t available right now.'); return true; }
    name = String(name || '').trim();
    if (!name) { say('Who should I share your list with? Say "share my list with" and their name.'); return true; }
    var st = SH.state ? SH.state() : null;
    if (st && st.role === 'member') { say('Only the person who made this list can invite people to it.'); return true; }
    SH.invite(name).then(function (r) {
      if (!r || r.error) { say('I couldn\'t make an invite for ' + name + ' just now.'); return; }
      say('I made an invite link for ' + name + '. Pick how to send it — text or WhatsApp.');
      // The invite goes out through the phone's normal share sheet only:
      // the app hands the link to Messages or WhatsApp and he picks the
      // person there, like sharing a link from any app. The app never
      // connects to WhatsApp, never uses a WhatsApp API, never reads
      // chats, and never sends a message by itself. If the share sheet
      // is not there, the link is copied so he can paste it himself.
      try {
        if (root.navigator && root.navigator.share) {
          var who = myShareName(); var whoTxt = who === 'the list owner' ? 'Someone shared their' : who + ' shared their';   // Phase 3: was a hard-coded owner name for every user
          root.navigator.share({ title: 'AIN Shop list', text: whoTxt + ' AIN Shop shopping list with you — tap the link to join:', url: r.link }).catch(function () {});
        } else if (root.navigator && root.navigator.clipboard && root.navigator.clipboard.writeText) {
          root.navigator.clipboard.writeText(r.link).then(function () {
            say('I copied the invite link — paste it to ' + name + ' in a message.');
          }).catch(function () {
            try { var a = APP(); if (a && a.status) a.status(r.link); } catch (e) {}
            say('The invite link is on your screen — copy it and send it to ' + name + '.');
          });
        } else {
          try { var a2 = APP(); if (a2 && a2.status) a2.status(r.link); } catch (e) {}
          say('The invite link is on your screen — copy it and send it to ' + name + '.');
        }
      } catch (e2) {}
    }).catch(function () { say('I couldn\'t make an invite for ' + name + ' just now.'); });
    return true;
  }
  function shareMembers() {
    var SH = root.BAIN_SHARE;
    if (!SH || !SH.sync) { say('Sharing isn\'t available right now.'); return true; }
    var st = SH.state ? SH.state() : null;
    if (!st || !st.code) { say('Your list isn\'t shared with anyone yet.'); return true; }
    SH.sync().then(function (j) {
      if (!j || j.error) { say('I couldn\'t check the shared list just now.'); return; }
      var names = ((j.members || []).filter(function (m) { return m.status === 'joined'; }).map(function (m) { return m.name; }));
      if (!names.length) say('Nobody has joined your shared list yet.');
      else say('On your shared list: ' + names.join(', ') + '.');
    }).catch(function () { say('I couldn\'t check the shared list just now.'); });
    return true;
  }
  function removeListProduct(p) {
    var hit = findInList(p.url, p.title);
    if (!hit) { say(shortName(p) + ' is not on your list.'); return true; }
    snapshotBefore();
    noteRemove(hit.entry, hit.index, 'own');
    removeByUrl(p.url);
    renderList();
    say('Removed ' + shortName(p) + ' from your list.');
    return true;
  }
  function removeFromList(name, sharedOnly) {
    name = String(name || '').trim().replace(/^(the|that|this)\s+/, '');
    if (/^(it|this|that)$/.test(name)) {
      var w = loadWalk();
      if (w && w.items && w.items.length) return removeCurrent();
      var cur = results()[0] || null;
      if (cur) return removeListProduct(cur);
      say('Nothing to remove.');
      return true;
    }
    if (!sharedOnly) {
      // a product on the list first — "remove the scissors from the list"
      var ws = wordsOf(name);
      var hit = null;
      if (ws.length) {
        var cands = list().filter(function (x) {
          var hay = norm(x.title || '');
          return ws.every(function (wd) { return hay.indexOf(wd) !== -1; });
        });
        if (cands.length === 1) hit = cands[0];
      }
      if (hit) return removeListProduct(hit);
    }
    // otherwise a person on the shared list — "remove Sara from the list"
    var SH = root.BAIN_SHARE;
    if (!SH || !SH.sync || !SH.revokeMember) { say('I couldn\'t find ' + name + ' on your list.'); return true; }
    var st = SH.state ? SH.state() : null;
    if (!st || !st.code) { say('I couldn\'t find ' + name + ' on your list.'); return true; }
    if (st.role !== 'owner') { say('Only the person who made this list can remove people from it.'); return true; }
    SH.sync().then(function (j) {
      if (!j || j.error) { say('I couldn\'t check the shared list just now.'); return; }
      var mem = null;
      (j.members || []).forEach(function (m) { if (m.status === 'joined' && norm(m.name) === norm(name)) mem = m.name; });
      if (!mem) { say('I couldn\'t find ' + name + ' on your shared list.'); return; }
      SH.revokeMember(mem).then(function (r) {
        if (r && r.ok) say('Removed ' + mem + ' from your shared list.');
        else say('I couldn\'t remove ' + mem + ' just now.');
      }).catch(function () { say('I couldn\'t remove ' + mem + ' just now.'); });
    }).catch(function () { say('I couldn\'t check the shared list just now.'); });
    return true;
  }

  // Job 5 (gift by person): "a gift for my wife" starts a short
  // conversation — one question at a time (interests, then budget),
  // each skippable — then real gift ideas from a fresh search, read
  // aloud with price and store. He picks one by voice ("the second
  // one", "the cheaper one") and it goes on the list — the shared
  // list when the list is shared, so the family can see it. Nothing
  // is invented: every idea is a real search result with a fresh
  // price, and the pick is always his explicit choice — never a
  // silent add. A gift with an age or a budget already given
  // ("a gift for my 8-year-old under 20 dollars") does not start
  // this conversation: it goes to the server turn as a plain search.
  var pendingGift = null;   // { person, word, display, pronoun, interests, budget, stage, ideas }
  var GIFT_PEOPLE = { wife: 'she', mother: 'she', daughter: 'she', sister: 'she', grandma: 'she', grandmother: 'she', granddaughter: 'she', son: 'he', father: 'he', brother: 'he', husband: 'he', grandpa: 'he', grandfather: 'he', grandson: 'he' };
  // words that start a fresh request — while a gift is pending, these
  // drop the gift flow and fall through to the normal commands below
  var FRESH_START = /^(find|search|looking for|look for|show|add|buy|check|tell me|how much|where|who|remove|share|sync|undo|read|i'?m|in[- ]store|follow|was|is|do i|did i|what'?s on|what is on|what are|make|recipe|my favorite|invite|call|help|send feedback)\b/;
  function giftWord(person) { return norm(person).replace(/^(my|the)\s+/, '').trim() || 'someone'; }
  function startGift(personRaw) {
    var word = giftWord(personRaw);
    var kin = !!GIFT_PEOPLE[word];
    pendingGift = { person: String(personRaw || '').trim(), word: word, display: kin ? 'your ' + word : word, pronoun: GIFT_PEOPLE[word] || 'they', interests: null, budget: null, stage: 'interests', ideas: [] };
    say('A gift for ' + pendingGift.display + '. What does ' + pendingGift.pronoun + ' like? Tell me an interest — or say skip.');
    return true;
  }
  function giftBudgetFrom(t) {
    var m = /(?:under|up to|about|around|less than|no more than|at most)\s*\$?\s*(\d+(?:\.\d+)?)/.exec(t) || /\$\s*(\d+(?:\.\d+)?)/.exec(t) || /(\d+(?:\.\d+)?)\s*dollars?/.exec(t);
    if (m) return parseFloat(m[1]);
    var words = { ten: 10, fifteen: 15, twenty: 20, twentyfive: 25, thirty: 30, forty: 40, fifty: 50, sixty: 60, seventy: 70, eighty: 80, ninety: 90, hundred: 100, 'a hundred': 100, 'one hundred': 100 };
    var wm = /(?:under|up to|about|around|less than)?\s*(a hundred|one hundred|twentyfive|fifteen|twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety|ten)\s*(dollars?|bucks)?/.exec(t);
    if (wm) return words[wm[1]] || null;
    return null;
  }
  function runGiftSearch() {
    var g = pendingGift;
    if (!g) return;
    var q = 'gift for ' + g.word + (g.interests ? ' ' + g.interests : '');
    var budget = g.budget;
    say('Searching for gift ideas for ' + g.display + '.');
    searchFetch(q, budget).then(function (ps) {
      if (!pendingGift || pendingGift !== g) return;
      var ideas = (ps || []).filter(function (p) { return p && p.url && (budget == null || typeof p.price !== 'number' || p.price <= budget); }).slice(0, 3);
      if (!ideas.length) {
        pendingGift = null;
        say(budget != null ? 'I couldn\'t find a gift for ' + g.display + ' under ' + money(budget) + '. Say it again with a bigger budget, or say skip.' : 'I couldn\'t find gift ideas for ' + g.display + ' just now.');
        return;
      }
      g.ideas = ideas;
      g.stage = 'pick';
      say('Here are some ideas for ' + g.display + ': ' + ideas.map(function (p, i) { return (i + 1) + '. ' + shortName(p) + (p.price != null ? ', ' + money(p.price) : '') + ' at ' + (p.store || 'a store'); }).join('. ') + '. Say the first, second or third one — or the cheaper one — and I\'ll put it on your list.');
    }).catch(function () { if (pendingGift === g) pendingGift = null; say('I couldn\'t search for gift ideas just now.'); });
  }
  function giftPick(p) {
    var g = pendingGift;
    pendingGift = null;
    if (!p) { say('I couldn\'t find that one.'); return true; }
    // a gift goes to his own list or the family list only by his choice
    return addWithChoice(null, function (list) {
      if (list === 'own') snapshotBefore();
      var e = list === 'family' ? addFamilyItem(p) : addOne(p);
      if (!e) { say('I couldn\'t add that one. Try again.'); return true; }
      say(shortName(p) + ' is on ' + listNameWords(list) + (list === 'family' ? ' — your family can see it.' : '.'));
      return true;
    });
  }
  // Returns true when the words were consumed as a gift answer, false
  // when the gift flow is dropped and the words should fall through.
  function handleGiftAnswer(t) {
    var g = pendingGift;
    if (!g) return false;
    if (/^(never mind|forget it|cancel|stop|nevermind)\s*$/.test(t)) { pendingGift = null; say('Okay, forget the gift.'); return true; }
    if (FRESH_START.test(t)) { pendingGift = null; return false; }
    if (g.stage === 'interests') {
      if (/^(skip|no|i don'?t know|not sure|no idea|anything)\s*$/.test(t)) { g.interests = null; }
      else if (t.split(' ').length > 8) { say('Tell me in a few words — an interest, or say skip.'); return true; }
      else g.interests = t.replace(/^(she|he|they) (likes?|loves?|enjoys?)\s+/, '').replace(/^(what about|about)\s+/, '').trim().slice(0, 60) || null;
      g.stage = 'budget';
      say('And how much do you want to spend? Say an amount, or skip.');
      return true;
    }
    if (g.stage === 'budget') {
      if (/^(skip|no|i don'?t know|not sure|any|whatever)\s*$/.test(t)) g.budget = null;
      else g.budget = giftBudgetFrom(t);
      runGiftSearch();
      return true;
    }
    // Build 120: a fresh request drops the gift flow instead of
    // being swallowed as an answer.
    if (/^(make|find|search|show|add|buy|what|where|how|my favorite|share|invite|call|read|check)\b/.test(t) && !/^(add it|add this|add that|add the (first|second|third))\b/.test(t)) {
      pendingGift = null; return false;
    }
    if (g.stage === 'pick') {
      var m = /^(?:add )?(?:the )?(first|second|third|cheaper|cheapest)(?: one)?\s*$/.exec(t);
      if (m) {
        if (m[1] === 'cheaper' || m[1] === 'cheapest') {
          var priced = g.ideas.filter(function (p) { return typeof p.price === 'number'; });
          if (!priced.length) { say('None of these has a price listed, so I can\'t tell which is cheaper. Say the first, second or third one.'); return true; }
          return giftPick(priced.slice().sort(function (a, b) { return a.price - b.price; })[0]);
        }
        var idx = { first: 0, second: 1, third: 2 }[m[1]];
        if (idx == null || !g.ideas[idx]) { say('There are only ' + g.ideas.length + ' ideas — say the first, second or third one.'); return true; }
        return giftPick(g.ideas[idx]);
      }
      if (/^(add it|add this|add that)\s*$/.test(t)) return giftPick(g.ideas[0]);
      // anything else is not a pick: read the ideas again, briefly
      say('Say the first, second or third one — or the cheaper one. ' + g.ideas.map(function (p, i) { return (i + 1) + '. ' + shortName(p) + (p.price != null ? ', ' + money(p.price) : '') + ' at ' + (p.store || 'a store'); }).join('. ') + '.');
      return true;
    }
    return false;
  }

  // ---------------- the router: whole-sentence commands in the turn path ----------------
  // ---------------- Build 130: read the key facts back before Buy ----------------
  // "Buy number 2" (or "I'll take the first one", "buy it") no longer goes
  // straight to the store. She first reads back what is known — the item,
  // its size/option if the listing gives one separately, the total (said
  // honestly: "confirmed by the store" only when the store page checked it,
  // otherwise "about … not confirmed yet"), the seller / store, and returns
  // ("returns not shown" when the listing does not say — never invented) —
  // then asks "Is this right?". Only a CLEAR yes opens the store (the one
  // store gate, how = 'yes'). No = back to the results, nothing opens. Any
  // other words drop the question and go on as a new request.
  // Spoken words only (turn / typed); a live call keeps its own
  // checkout_prepare read-back (ai.js), so 'call' mode is left alone.
  var NUMW = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, first: 1, second: 2, third: 3, fourth: 4, fifth: 5, sixth: 6, seventh: 7, eighth: 8, ninth: 9, tenth: 10, '1st': 1, '2nd': 2, '3rd': 3, '4th': 4, '5th': 5 };
  var BUY_ONE_RE = /^(?:(?:ok(?:ay)?|yes|please)\s+)?(?:i(?:'ll| will)? take|i want to buy|i'd like to buy|let's buy|buy|purchase|order|get me)\s+(?:the\s+)?(?:(?:number|item|no)\s+)?([a-z0-9]+)(?:\s+one)?(?:\s+please)?$/;
  var pendingBuyConfirm = null;   // { n, p, at }
  function buyTarget(t) {
    var m = BUY_ONE_RE.exec(t); if (!m) return null;
    var w = m[1], res = results();
    if (/^(it|this|that)$/.test(w)) {
      if (!res.length) return null;
      var s = S(), ci = (s && typeof s.chosen === 'number' && s.chosen >= 0 && s.chosen < res.length) ? s.chosen : 0;
      return { n: ci + 1 };
    }
    var n = /^\d+$/.test(w) ? parseInt(w, 10) : NUMW[w];
    return n ? { n: n } : null;
  }
  function returnsOf(p) {
    var r = p && (p.returns != null ? p.returns : (p.returns_text != null ? p.returns_text : p.return_policy));
    if (r && typeof r === 'object') r = r.text || r.summary || '';
    r = String(r || '').replace(/\s+/g, ' ').trim();
    return r;
  }
  function priceConfirmed(p) {
    if (!p) return false;
    if (p.price_confirmed === true || p.price_checked === true) return true;
    var src = String(p.price_source || '');
    return !!src && /store page|checked|confirmed/i.test(src) && !/search listing|not checked|estimate/i.test(src);
  }
  function buyFactsLine(p, n) {
    var parts = [];
    var title = shortName(p);
    parts.push('Before I open the store: number ' + n + ', ' + title + '.');
    var opt = String((p && (p.variant || p.size || p.option)) || '').trim();
    if (opt && norm(title).indexOf(norm(opt)) < 0) parts.push('Size or option: ' + opt + '.');
    else if (!opt) {
      // the listing's own title names the size ("…, size 44R") but the short name dropped it
      var sm = /\bsize\s+([a-z0-9][a-z0-9.\/-]*)/i.exec(String((p && p.title) || ''));
      if (sm && norm(title).indexOf(norm(sm[1])) < 0) parts.push('Size ' + sm[1] + ', as the listing says.');
    }
    var pr = (p && typeof p.price === 'number' && isFinite(p.price) && p.price > 0) ? p.price : null;
    if (pr == null) parts.push('The price is not shown, so the store will show the total.');
    else if (priceConfirmed(p)) parts.push('Total ' + money(pr) + ', confirmed by the store. Tax or delivery, if any, show at the store.');
    else parts.push('Total about ' + money(pr) + ' — not confirmed yet; the store shows the final total.');
    var store = String((p && p.store) || '').trim() || 'the store';
    var seller = String((p && p.seller) || '').trim();
    parts.push(seller && norm(seller) !== norm(store) ? 'Sold by ' + seller + ' on ' + store + '.' : 'From ' + store + '.');
    var r = returnsOf(p);
    parts.push(r ? 'Returns: ' + r.replace(/[.\s]+$/, '') + '.' : 'Returns not shown.');
    parts.push('Is this right?');
    return parts.join(' ');
  }
  var BUY_NO_RE = /^(?:no|nope|nah|wrong|that's wrong|thats wrong|that is wrong|not right|that's not right|thats not right|not that one|wrong one|cancel|never mind|nevermind|don't|dont|do not|stop|wait)\b/;
  function askBuyConfirm(n) {
    var res = results();
    if (!res.length) { say('Search for something first, then say buy and its number.'); return true; }
    if (n < 1 || n > res.length) { say('I have ' + res.length + (res.length === 1 ? ' result' : ' results') + '. Say buy and a number from 1 to ' + res.length + '.'); return true; }
    var p = res[n - 1];
    pendingBuyConfirm = { n: n, p: p, at: Date.now() };
    try { var s = S(); if (s) s.chosen = n - 1; } catch (e) {}
    try { var G0 = gate(); if (G0 && G0.clear) G0.clear(); } catch (e2) {}   // one question at a time
    say(buyFactsLine(p, n));
    return true;
  }
  function answerBuyConfirm(t) {
    var pc = pendingBuyConfirm;
    if (!pc) return null;
    if (Date.now() - pc.at > 5 * 60 * 1000) { pendingBuyConfirm = null; return null; }   // a late "yes" never opens an old question
    var p = pc.p, store = String(p.store || '').trim();
    if (BUY_NO_RE.test(t)) {
      pendingBuyConfirm = null;
      say('Okay, I won\'t open it. Back to the results — say a number to hear one again, or say next for more.');
      return 'declined';
    }
    var G = gate();
    var yes = G && G.strictYes ? G.strictYes(t, [store].concat(wordsOf(p.title || ''))) === 'yes' : /^(yes|yeah|yep|correct|right)( please| it is| that's right)?$/.test(t);
    if (yes) {
      pendingBuyConfirm = null;
      var c = CO();
      var info = { checkout_url: p.checkout_url || p.url, url: p.url, store: store, title: p.title, price: p.price, currency: p.currency };
      if (c && c.go && info.checkout_url) {
        say('Opening ' + (store || 'the store') + '.');
        if (c.go(info, true, 'yes')) return 'opened';
      }
      say('I couldn\'t open ' + (store || 'the store') + '. Tap the ' + (store || 'store') + ' button on the screen.');
      return 'failed';
    }
    pendingBuyConfirm = null;   // any other words: a new request — the question is forgotten
    return null;
  }

  function handleText(text, speakArg, mode) {
    var t = norm(text);
    if (!t) return false;
    // Build 130: the buy read-back question is answered first.
    if (pendingBuyConfirm && mode !== 'call') {
      var bc = answerBuyConfirm(t);
      if (bc) return true;
    }
    if (mode !== 'call') {
      var bt = buyTarget(t);
      var wk0 = loadWalk();
      var walking = !!(wk0 && wk0.items && wk0.items.length && wk0.askedAt && Date.now() - wk0.askedAt < 10 * 60 * 1000);
      if (bt && !(walking && /\b(it|this|that)\b/.test(t))) return askBuyConfirm(bt.n);
    }
    // Dec 20, 2026 — the one store gate: a store she ASKED about ("say
    // yes to open Walmart") opens only on a clear yes. "Next" during a
    // walk still skips (below); any other words drop the question and
    // go on as a new request.
    var G = gate();
    if (G && G.pending && G.pending()) {
      var wk = loadWalk();
      if (!(wk && wk.items && wk.items.length && /^(next|skip( this one| it)?|skip this|remove it|remove this( one)?|take it off)$/.test(t))) {
        var ga = G.answer(t);
        if (ga === 'opened') return true;
        if (ga === 'declined') { say(wk && wk.items && wk.items.length ? 'Okay, I won\'t open it. Say next to skip it, or say continue when you\'re ready.' : 'Okay, I won\'t open it.'); return true; }
      }
    }
    // a list choice waiting for "my list" or "the family list" comes
    // first — a fresh request drops the pending add and falls through
    if (pendingListChoice) {
      var lc = handleListChoice(t);
      if (lc === 'handled' || lc === 'not-added' || lc === 'clarify') return true;
    }
    // a gift conversation waiting for an answer comes next
    if (pendingGift && handleGiftAnswer(t)) return true;
    // Job 7: a price-hit buy question and a due re-buy question — a
    // yes/no answer decides them; any other words cancel the question
    // Dec 20, 2026: only a CLEAR yes opens the store here — "Okay, find
    // me shoes" is a new request: the question is dropped and the words
    // fall through as that request.
    if (pendingBuyAtPrice) {
      var bpp = pendingBuyAtPrice.product || {};
      var ab = yesNo(t, [bpp.store || ''].concat(wordsOf(bpp.title || '')));
      if (ab) return confirmBuyAtPrice(ab);
      pendingBuyAtPrice = null;
    }
    if (pendingRebuy) {
      var rbs = pendingRebuy.schedule || {};
      var ar = yesNo(t, [rbs.store || ''].concat(wordsOf(rbs.title || '')));
      if (ar) return confirmRebuy(ar);
      pendingRebuy = null;
    }
    // a question waiting for yes/no comes first — any other words cancel it
    if (pendingRecipe) {
      var ar = yesNo(t);
      if (ar) return confirmPending('recipe', ar);
      pendingRecipe = null;
    }
    if (pendingPaper) {
      var ap = yesNo(t);
      if (ap) return confirmPending('paper', ap);
      pendingPaper = null;
    }
    if (pendingWeekly) {
      var aw = yesNo(t);
      if (aw) return confirmPending('weekly', aw);
      pendingWeekly = null;
    }
    if (pendingAdd) {
      var aa = yesNo(t);
      if (aa) return confirmPending('add', aa);
      pendingAdd = null;
    }
    // during a walk, "next" / "skip" / "remove it" belong to the walk —
    // never to the results paging underneath
    var w = loadWalk();
    if (w && w.items && w.items.length) {
      if (/^(next|skip( this one| it)?|skip this)$/.test(t)) return skipCurrent();
      if (/^(remove it|remove this( one)?|take it off)$/.test(t)) return removeCurrent();
      // Dec 20, 2026: the walk waits on each next store. "Open it" /
      // "buy it" are his own buy words for the announced pick; a bare
      // "continue" asks again (never opens by itself).
      var wItem = currentItem(w);
      if (wItem) {
        var wStore = norm(wItem.store || '');
        var openRe = /^(open it|open that|open the store|buy it|buy this( one)?|buy that( one)?|go to (the )?store|take me there)( please| now)?$/;
        // only right after she announced this pick (10 min) — an old,
        // abandoned walk never grabs "buy it" meant for a new search
        var walkFresh = !!(w.askedAt && Date.now() - w.askedAt < 10 * 60 * 1000);
        if (walkFresh && (openRe.test(t) || (wStore && (t === 'open ' + wStore || t === 'go to ' + wStore || t === 'open ' + wStore + ' please')))) {
          if (G && G.clear) G.clear();
          var c0 = CO();
          if (c0 && c0.go && c0.go({ checkout_url: wItem.checkout_url || wItem.url, store: wItem.store, title: wItem.title, url: wItem.url }, true, 'command')) say('Opening ' + (wItem.store || 'the store') + '.');
          else say('I couldn\'t open ' + (wItem.store || 'that store') + '. Say next to skip it.');
          return true;
        }
        if (/^(continue|go on|keep going|continue the walk|what'?s next|where was i)$/.test(t)) { w.askedAt = Date.now(); saveWalk(w); askNext(wItem,'Next is ' + (wItem.store || 'the store') + ' — ' + shortName({ title: wItem.title }) + '.'); return true; }
      }
    }
    // kosher symbol reader (report-only — never a verdict, never a filter)
    try {
      var K = root.BAIN_KOSHER;
      if (K && K.command) {
        var kc = K.command(t);
        if (kc) {
          var kp = (kc.words && kc.words.length) ? findProduct(kc.words.split(' '), null) : (results()[0] || null);
          if (!kp) { say('Search for it first, then ask me about its kosher symbol.'); return true; }
          say(K.answerFor(kp, kc.asked));
          return true;
        }
      }
    } catch (e) {}
    // "was this cheaper last month / before?"
    var ph = /^(?:was|is)\s+(.+?)\s+cheaper(?:\s+(?:last\s+month|before|last\s+week))?\s*$/.exec(t);
    if (ph) {
      var phWords = /^(this|that|it)$/.test(ph[1]) ? [] : ph[1].split(' ');
      return priceHistoryAnswer(phWords);
    }
    // "do I already have this?"
    if (/^do i (already )?have (this|that|it)\s*$/.test(t) || /^did i already buy (this|that|it)\s*$/.test(t)) return haveThisAnswer([]);
    var hv = /^do i (already )?have (?:the )?(.+?)\s*$/.exec(t);
    if (hv) return haveThisAnswer(hv[2].split(' '));
    // running low (runninglow.js, optional, off by default): "turn on /
    // turn off running low", "running low for food and daily things",
    // "I bought milk", "I buy milk every week", "what am I running low
    // on?". Words that are not a running-low command fall through.
    try {
      var RLm = RLOW();
      if (RLm && RLm.handle) { var rlSay = RLm.handle(t); if (rlSay) { say(rlSay); return true; } }
    } catch (eRL) {}
    if (/^(what am i running low on|am i running low|running low|what (do i need|am i out of))\s*$/.test(t)) return readRunningLow();
    // "buy my weekly shop"
    if (/^(buy my weekly shop|buy (my )?usual (basket|shop|groceries)|weekly shop)\s*$/.test(t)) return startWeeklyShop();
    // "undo that"
    if (/^(undo( that)?|take that back)\s*$/.test(t)) return undoLast();
    // "read my last cart"
    if (/^(read my last cart|what was (on|in) my last cart|my last cart)\s*$/.test(t)) return readLastCart();
    // "show my list" — the cart/product list. Build 121: an explicit
    // "shopping list" is the shoppinglist.js list ("add milk" goes
    // there), so those words must NOT be claimed here; they fall
    // through the command table to BAIN_SHOPLIST. Before this,
    // "show my shopping list" read this (empty) cart and said
    // "Your list is empty" while milk sat on the shopping list.
    if (/^(show|read|what'?s on|what is on|whats on)\s+(my\s+)?list\s*$/.test(t) || t === 'my list') return readList();
    // "show the family list" — the shared list, with who added what
    if (/^(show|read|what'?s on|what is on|whats on)\s+(the )?(family|shared|our)( shopping)? list\s*$/.test(t) || t === 'family list' || t === 'the family list' || t === 'shared list') return readFamilyList();
    // "buy them one by one" / "buy the family list one by one"
    if (/^buy (them|it|my list|everything|all) one by one\s*$/.test(t) || /^check ?out one by one\s*$/.test(t)) return startWalk('own');
    if (/^buy (the )?(family|shared)( list)? one by one\s*$/.test(t)) return startWalk('family');
    // "tell me when it's back" / "check my watched items"
    if (/^tell me when (?:it'?s|this|that) back( in stock)?\s*$/.test(t)) {
      var cur = results()[0] || null;
      if (!cur) { say('Search for it first, then tell me to watch it.'); return true; }
      return watchBack(cur, null);
    }
    var wb = /^tell me when (?:the )?(.+?) (?:is|are|comes?|gets?) back in stock\s*$/.exec(t);
    if (wb) return watchBack(null, wb[1]);
    if (/^(check my watched items|any price drops|did anything drop)\s*$/.test(t)) return checkWatches();
    // "what's on sale this week?" — the deals summary speaks for itself
    try {
      var D = root.BAIN_DEALS;
      if (D && D.command && D.command(t) === 'summary') return true;
    } catch (e2) {}
    // Job 6: "find me a cheaper one"
    if (/^(find( me)? a cheaper( one| version)?|is there a cheaper one|cheaper one( please)?)\s*$/.test(t)) return cheaperOne();
    // Job 6: "what do people say about this?"
    if (/^what do (people|buyers) say( about (this|that|it))?\s*$/.test(t) || /^what are the reviews( for (this|that|it))?\s*$/.test(t) || /^read( me)?( the)? reviews\s*$/.test(t) || /^(any reviews|are there (any )?reviews|reviews|the reviews|how are the reviews)\s*$/.test(t)) return reviewsFor();
    // build 130: about one numbered result ("what do people say about number 2", "reviews for the second one")
    var rvn = /^(?:what do (?:people|buyers) say about|what are the reviews (?:for|of|on)|(?:read (?:me )?)?(?:the )?reviews (?:for|of|on)|any reviews (?:for|on))\s+(?:the\s+)?(?:number\s+|item\s+)?([a-z0-9]+)(?:\s+one)?\s*$/.exec(t);
    if (rvn) { var rn = /^\d+$/.test(rvn[1]) ? parseInt(rvn[1], 10) : NUMW[rvn[1]]; if (rn) return reviewsFor(rn); }
    // Job 6: "where is my order?"
    var om = /^(where is|where are) my orders?(?: at (.+?))?\s*$/.exec(t);
    if (om) return ordersList(om[2] ? om[2].trim() : null);
    if (/^(my orders|track my orders?)\s*$/.test(t)) return ordersList(null);
    // Job 6: "read my paper list"
    if (/^(read|scan|photograph|take a photo of)( my)? paper list\s*$/.test(t)) return paperList();
    // Job 6: in-store mode + "where are the scissors?"
    if (/^(i'?m in the store|in[- ]store mode( on)?|start in[- ]store mode)\s*$/.test(t)) return setInStore(true);
    if (/^(in[- ]store mode off|leave the store|i'?m out of the store)\s*$/.test(t)) return setInStore(false);
    var am2 = /^(where (?:is|are)|which aisle(?: is| are)?)(?: the)? (.+?)\s*(?:in (?:this|the) store)?\s*$/.exec(t);
    if (am2) {
      // Build 120: "where is ketchup in Walmart" — the store is the
      // store, not part of the item name.
      var aw = am2[2].trim(), astore = null;
      var asm = /^(.+?)\s+(?:in|at)\s+(.+)$/.exec(aw);
      if (asm && !/^(this|the) store$/.test(asm[2].trim())) { aw = asm[1].trim(); astore = asm[2].trim(); }
      return aisleFor(aw.split(' '), astore);
    }
    if (/^(where is it in the store|where are they in the store|which aisle( is it)?)\s*$/.test(t)) return aisleFor([]);
    // Job 6: "follow this brand" / "tell me when Nike has a sale"
    if (/^(follow( this| the)? brand|follow this one)\s*$/.test(t)) {
      var fb = results()[0] || null;
      if (!fb || !fb.brand) { say('Tell me the brand — say "follow Nike".'); return true; }
      return followBrand(fb.brand, fb.brand);
    }
    var fbm = /^(?:tell me when|follow)(?: the)? (.+?) (?:has|have|goes on|is on)(?: a)? sale\s*$/.exec(t);
    if (fbm) return followBrand(fbm[1], fbm[1]);
    var fb2 = /^follow(?: the)? (.+?)\s*$/.exec(t);
    if (fb2) return followBrand(fb2[1], fb2[1]);
    if (/^check my brand watches\s*$/.test(t)) return checkBrandWatches();
    // Job 6: "how much did I spend this month?"
    var spm = /^how much did i spend(?: (this month|last month|this week))?\s*$/.exec(t);
    if (spm) return spending(spm[1] === 'last month' ? 'last' : (spm[1] === 'this week' ? 'week' : 'this'));
    // Job 6: family shared list
    var shm = /^(?:share my list with|invite) (.+?)(?:\s+to\s+(?:my\s+)?(?:family\s+|shared\s+)?list)?\s*$/.exec(t);
    if (shm) return shareWith(shm[1].replace(/\s+please\s*$/, ''));
    if (/^(sync my list|sync the (shared )?list|sync)\s*$/.test(t)) return syncShared();
    if (/^(who('s| is) on my (shared )?list|who can see my list)\s*$/.test(t)) return shareMembers();
    var rml = /^remove (.+?) from (?:the )?(shared )?list\s*$/.exec(t);
    if (rml) return removeFromList(rml[1], !!rml[2]);
    // Job 7: fair price / buy at price / look / label / coupon /
    // compare / watch search / receipt / rebuy / family deals
    if (/^(is this (a )?(fair|good) price|is this price fair|is it worth it|is this a good deal)\s*$/.test(t)) return fairPrice([]);
    var fpm = /^(?:is|was)\s+(?:the\s+)?(.+?)\s+a fair price\s*$/.exec(t);
    if (fpm) return fairPrice(/^(this|that|it)$/.test(fpm[1]) ? [] : fpm[1].split(' '));
    var bap = /^(?:buy|get)\s+(it|this|that|the\s+.+?)\s+when\s+(?:it\s+)?(?:hits?|drops?|falls?|reaches?|gets?)\s+(?:to\s+)?\$?\s*(\d+(?:\.\d+)?)\s*(?:dollars?|bucks?)?\s*$/.exec(t);
    if (bap) {
      var bapWords = /^(it|this|that)$/.test(bap[1]) ? [] : bap[1].replace(/^the\s+/, '').split(' ');
      return buyAtPrice(bapWords, parseFloat(bap[2]));
    }
    var bap2 = /^(?:buy|get)\s+(it|this|that|the\s+.+?)\s+when\s+(?:it\s+)?(?:hits?|drops?|falls?|reaches?|gets?)\s*(?:to\s*)?$/.exec(t);
    if (bap2) {
      var bap2Words = /^(it|this|that)$/.test(bap2[1]) ? [] : bap2[1].replace(/^the\s+/, '').split(' ');
      return buyAtPrice(bap2Words, null);
    }
    if (/^(what does (it|this|that) look like|describe (it|this|that|this one)|what does this look like)\s*$/.test(t)) return describeLook([]);
    if (/^(read|scan)( the| this)? label\s*$/.test(t) || /^(read|what are)( the)? ingredients\s*$/.test(t) || /^what'?s on the label\s*$/.test(t)) return readLabel();
    if (/^(find( me)? a coupon( for (this|that|it))?|is there a coupon( for (this|that|it))?|any coupons?( for (this|that|it))?|any cashback( for (this|that|it))?)\s*$/.test(t)) return findCoupon([]);
    var cmp = /^compare (these|them|the top three|the first two|these side by side)\s*$/.exec(t);
    if (cmp) return compareItems(cmp[1] === 'the first two' ? 2 : 3);
    if (/^(watch this( for me)?|watch this search|save this search)\s*$/.test(t)) return watchSearch();
    if (/^(check my saved searches|any new ones|anything new)\s*$/.test(t)) return checkSavedSearches();
    if (/^(read( my| this)? receipt|check my receipt)\s*$/.test(t)) return readReceipt();
    var rbm = /^(?:order|reorder)\s+(it|this|that|the\s+.+?)\s+every\s+(.+?)\s*$/.exec(t);
    if (rbm) {
      var rbWords = /^(it|this|that)$/.test(rbm[1]) ? [] : rbm[1].replace(/^the\s+/, '').split(' ');
      var rdays = parseInterval(rbm[2]);
      var rp = rbWords.length ? findProduct(rbWords, null) : (results()[0] || null);
      return scheduleRebuy(rp, rdays);
    }
    if (/^(what am i ordering( regularly)?|what (do i have|am i) reordering|my reorders|my subscriptions)\s*$/.test(t)) return listSchedules();
    var csm = /^(?:stop ordering|stop the order for)\s+(?:the\s+)?(.+?)\s*$/.exec(t);
    if (csm) return cancelSchedule(csm[1].split(' '));
    var csm2 = /^cancel (?:the )?(.+?) order\s*$/.exec(t);
    if (csm2) return cancelSchedule(csm2[1].split(' '));
    if (/^(family deals|what'?s on sale for the family( this week)?|any family deals)\s*$/.test(t)) return familyDeals();
    // Job 5: gift by person — "a gift for my wife" starts the
    // interests/budget conversation. A gift with an age or a budget in
    // the words ("a gift for my 8-year-old under 20 dollars") does NOT
    // start it: it goes to the server turn as a plain search.
    var gm = /^(?:(?:i'?m|i am) looking for|looking for|find|get|buy)?\s*a gift for (?:my |the )?([a-z]+(?: [a-z]+){0,2})\s*$/.exec(t);
    if (gm && !/\d/.test(t) && !/\b(under|up to|less than|dollars?|bucks|cheap|budget)\b/.test(t)) return startGift(gm[1]);
    // "add it" / "add the scissors" / "add the peeler from Walmart" /
    // "add it to my list" / "add the scissors to the family list" —
    // only when the words match a result on screen; anything else falls
    // through to the server turn exactly as before.
    var am = /^(?:please\s+)?add\s+(.+?)\s*$/.exec(t);
    if (am) {
      var phrase = am[1].trim();
      var listName = null;
      var lm = /\s+to\s+(?:the\s+)?(family|shared)\s+list\s*$/.exec(phrase);
      if (lm) { listName = 'family'; phrase = phrase.slice(0, lm.index).trim(); }
      else {
        var lm2 = /\s+to\s+(my|the)\s+(?:list|cart)\s*$/.exec(phrase);
        if (lm2) { listName = 'own'; phrase = phrase.slice(0, lm2.index).trim(); }
      }
      var storeName = null;
      var fm = /^(.*?)\s+from\s+([a-z' &]+)\s*$/.exec(phrase);
      if (fm) { phrase = fm[1].trim(); storeName = fm[2].trim(); }
      phrase = phrase.replace(/^(the|that|this)\s+/, '').trim();
      // Build 120: "add the first one to my cart" / "add number 2 to my list"
      phrase = phrase.replace(/\s+to\s+(?:my|the)\s+cart\s*$/, '').trim();
      var ord = /^(first|second|third|fourth|fifth)(?: one)?$/.exec(phrase);
      if (ord) { var oi = { first: 0, second: 1, third: 2, fourth: 3, fifth: 4 }[ord[1]]; return proposeAdd(results()[oi] || null, listName); }
      var num = /^number\s+(\d+)$/.exec(phrase) || /^(\d+)$/.exec(phrase);
      if (num) return proposeAdd(results()[parseInt(num[1], 10) - 1] || null, listName);
      if (!phrase || phrase === 'it') return proposeAdd(results()[0] || null, listName);
      var p = findProduct(phrase.split(' '), storeName);
      if (p) return proposeAdd(p, listName);
      return false;
    }
    return false;
  }

  function watchBack(product, name) {
    var W = root.BAIN_WATCH;
    if (!W || !W.watchStock) { say('I can\'t watch that one right now.'); return true; }
    var brief = null;
    try { brief = W.watchStock(product || name); } catch (e) {}
    if (!brief) { say('I couldn\'t find that one to watch.'); return true; }
    if (product && product.in_stock !== false) { say(shortName(product) + ' is in stock now at ' + (product.store || 'the store') + '.'); return true; }
    say('Watching ' + (brief.name || (product ? shortName(product) : name)) + ' — I\'ll tell you when it\'s back in stock.');
    return true;
  }
  function checkWatches() {
    var W = root.BAIN_WATCH;
    if (!W || !W.checkAll || !W.checkSentence) { say('Nothing is watched yet.'); return true; }
    var all = null;
    try { all = W.all ? W.all() : []; } catch (e) { all = []; }
    if (!all || !all.length) { say('Nothing is watched yet.'); return true; }
    say('Checking your watched items.');
    W.checkAll().then(function (r) {
      var lines = [], buyHit = null;
      (r.results || []).forEach(function (x) {
        // Job 7: a "buy it when it hits my price" watch that hit its
        // target does NOT get its usual sentence — its line is the buy
        // question, spoken last, and it waits for his yes first
        if (x && x.target_hit && x.watch && x.watch.id && buyAtIntent(x.watch.id) && x.product) {
          if (!buyHit) { buyHit = x; return; }
        }
        try { lines.push(W.checkSentence(x)); } catch (e) {}
      });
      if (buyHit) {
        var bp = buyHit.product, bt = (buyHit.watch && buyHit.watch.target_price != null) ? buyHit.watch.target_price : null;
        pendingBuyAtPrice = { product: bp, target: bt, watchId: buyHit.watch.id };
        lines.push(shortName(bp) + ' is now ' + money(buyHit.price != null ? buyHit.price : bp.price) + (bt != null ? ' — that\'s your price of ' + money(bt) : '') + '. Want me to buy it now?');
      }
      say(lines.length ? lines.join(' ') : 'I couldn\'t check them just now.');
    }).catch(function () { say('I couldn\'t check them just now.'); });
    return true;
  }

  // ---------------- Job 7: fair price, buy at price, look, label, coupon, compare, watch search, receipt, rebuy, family deals ----------------
  // One product's details from the worker (description, specs, the
  // photo description, rating and reviews) — the same source the
  // reviews reader uses. Resolves null when the details cannot be read.
  function getDetails(p) {
    if (!p || !p.url) return Promise.resolve(null);
    var f = root.fetch;
    try {
      var a = APP();
      if (a && a.details) {
        var idx = results().indexOf(p);
        if (idx >= 0) return Promise.resolve(a.details(idx)).then(function (d) { return d || null; }).catch(function () { return null; });
      }
    } catch (e) {}
    if (!f) return Promise.resolve(null);
    return f('/api/shop/details', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ url: p.url, store: p.store, image: p.image || null }) })
      .then(function (r) { return r.json().catch(function () { return null; }); })
      .then(function (j) { return (j && !j.error) ? j : null; })
      .catch(function () { return null; });
  }

  // "is this price fair?" — a verdict from three real sources only:
  // the prices this phone has actually seen (price history), a fresh
  // search for the same item cheaper, and a fresh search for a used
  // one. Never a guessed market price.
  function fairPrice(words) {
    var p = words && words.length ? findProduct(words, null) : (results()[0] || null);
    if (!p) { say('Search for it first, then ask me if the price is fair.'); return true; }
    var curPrice = (typeof p.price === 'number') ? p.price : null;
    if (curPrice == null) { say('That one has no price listed, so I can\'t tell if it\'s fair.'); return true; }
    var PH = root.BAIN_PRICEHIST;
    var histLine = 'I have no past price for this one on this phone.', best = false;
    if (PH && PH.history && PH.verdict) {
      var e = PH.history(p.title, p.store);
      if (e) { var v = PH.verdict(e, curPrice); histLine = v.text; best = !!v.best; }
    }
    var q = null, s = S();
    if (s && s.query) q = (typeof s.query === 'string') ? s.query : s.query.query;
    if (!q) q = p.title || p.short_name || '';
    say('Checking the price for you.');
    var cheaperP = searchFetch(q).then(function (ps) {
      if (!ps || !ps.length) return null;
      var cheaper = ps.filter(function (x) { return typeof x.price === 'number' && x.price < curPrice && x.url !== p.url; }).sort(function (a, b) { return a.price - b.price; }).slice(0, 2);
      return cheaper.length ? cheaper : null;
    }).catch(function () { return null; });
    var usedP = searchFetch(q + ' used').then(function (ps) {
      if (!ps || !ps.length) return null;
      // a "used" result must say so in its own listing — a new item
      // that merely matched the search words is never called used
      var used = ps.filter(function (x) { return typeof x.price === 'number' && x.url !== p.url && /used|pre-owned|preowned|refurbished|second hand/i.test((x.title || '') + ' ' + (x.notes || '')); }).sort(function (a, b) { return a.price - b.price; }).slice(0, 2);
      return used.length ? used : null;
    }).catch(function () { return null; });
    Promise.all([cheaperP, usedP]).then(function (r) {
      var cheaper = r[0], used = r[1];
      var line = best ? 'That\'s a fair price — ' + histLine + ' ' : histLine + ' ';
      if (cheaper) line += 'I found it cheaper: ' + cheaper.map(function (x) { return shortName(x) + ', ' + money(x.price) + ' at ' + (x.store || 'a store'); }).join('; ') + '. ';
      else line += 'I couldn\'t find it cheaper anywhere. ';
      if (used) line += 'A used one is listed at ' + money(used[0].price) + ' at ' + (used[0].store || 'a store') + (used.length > 1 ? ', and another at ' + money(used[1].price) + ' at ' + (used[1].store || 'a store') : '') + '.';
      say(line.trim());
    }).catch(function () { say(histLine); });
    return true;
  }

  // "buy it when it hits my price" — a price watch with a target AND a
  // buy intent. The watch itself lives in the watchlist (target price,
  // fresh check); the buy intent lives here, keyed by watch id. When
  // the check finds the price at or below the target, the app asks his
  // yes FIRST — it never buys on its own. Yes opens the store page;
  // no stops watching it.
  var BUYAT_KEY = 'bain:buyat';
  var pendingBuyAtPrice = null;   // { product, target, watchId }
  function buyAtIntent(id) { var m = loadJSON(BUYAT_KEY) || {}; return m[id] || null; }
  function forgetWatchById(id) {
    var W = root.BAIN_WATCH;
    if (!W || !W.all || !W.forget) return;
    var a = null;
    try { a = W.all(); } catch (e) {}
    if (!a) return;
    for (var i = 0; i < a.length; i++) if (a[i].id === id) { try { W.forget(i + 1); } catch (e) {} return; }
  }
  function buyAtPrice(words, target) {
    var W = root.BAIN_WATCH;
    if (!W || !W.add) { say('I can\'t watch prices right now.'); return true; }
    var p = words && words.length ? findProduct(words, null) : (results()[0] || null);
    if (!p) { say('Search for it first, then tell me the price to buy it at.'); return true; }
    if (target == null || !isFinite(target) || target <= 0) { say('Tell me the price — say "buy it when it hits 50 dollars".'); return true; }
    var w = null;
    try {
      var sq = S(); var qq = sq && sq.query ? (typeof sq.query === 'string' ? sq.query : sq.query.query) : p.title;
      w = W.add(p, { query: qq, target_price: target });
    } catch (e) {}
    if (!w || !w.id) { say('I couldn\'t watch that one.'); return true; }
    var intents = loadJSON(BUYAT_KEY) || {};
    intents[w.id] = { url: p.url, title: p.title, target: target, watchId: w.id };
    saveJSON(BUYAT_KEY, intents);
    say('I\'ll watch ' + shortName(p) + ' — when it hits ' + money(target) + ' I\'ll ask you before I buy anything.');
    return true;
  }
  function confirmBuyAtPrice(answer) {
    var b = pendingBuyAtPrice; pendingBuyAtPrice = null;
    if (!b) return false;
    var intents = loadJSON(BUYAT_KEY) || {};
    delete intents[b.watchId];
    saveJSON(BUYAT_KEY, intents);
    if (answer === 'yes') {
      forgetWatchById(b.watchId);
      var c = CO();
      if (c && c.go) { say('Opening ' + (b.product.store || 'the store') + ' for ' + shortName(b.product) + '.'); c.go({ title: b.product.title, store: b.product.store, url: b.product.url, checkout_url: b.product.checkout_url || b.product.url, price: b.product.price }, true, 'yes'); }
      else say('I couldn\'t open the store page just now.');
      return true;
    }
    forgetWatchById(b.watchId);
    say('Okay, I won\'t buy it. I\'ll stop watching it.');
    return true;
  }

  // "what does it look like?" — color, size, shape, material, from the
  // listing only. The listing's own photo description comes first when
  // the store page gave one; otherwise the words are pulled from the
  // listing's title, description and specs. Never invented.
  var LOOK_COLORS = ['black', 'white', 'red', 'blue', 'green', 'yellow', 'orange', 'pink', 'purple', 'brown', 'grey', 'gray', 'silver', 'gold', 'beige', 'navy', 'teal', 'turquoise', 'cream', 'ivory', 'maroon', 'burgundy', 'olive', 'tan', 'charcoal', 'lavender', 'coral', 'khaki', 'copper', 'bronze', 'rose', 'sky blue', 'light blue', 'dark blue', 'light green', 'dark green'];
  var LOOK_MATERIALS = ['cotton', 'leather', 'metal', 'plastic', 'wood', 'wooden', 'glass', 'stainless steel', 'aluminium', 'aluminum', 'ceramic', 'fabric', 'denim', 'wool', 'silk', 'rubber', 'silicone', 'marble', 'granite', 'linen', 'polyester', 'nylon', 'canvas', 'velvet', 'suede', 'bamboo', 'cork', 'stone', 'iron', 'brass'];
  var LOOK_SHAPES = ['round', 'square', 'rectangular', 'rectangle', 'oval', 'circular', 'triangular', 'triangle', 'curved', 'flat', 'cylindrical', 'spherical', 'heart-shaped'];
  function lookParts(text) {
    var t = ' ' + String(text || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ') + ' ';
    function has(list) { var out = []; list.forEach(function (w) { if (t.indexOf(' ' + w + ' ') >= 0 && out.indexOf(w) < 0) out.push(w); }); return out; }
    var size = null;
    var sm = /\b(\d+(?:\.\d+)?\s*(?:x\s*\d+(?:\.\d+)?\s*){1,2}(?:inches|inch|in|cm|mm|ft|feet))\b/.exec(t) || /\b(\d+(?:\.\d+)?\s*(?:inches|inch|in|cm|mm|ft|feet))\b/.exec(t) || /\b(extra small|small|medium|large|extra large|xxl|xl|xs)\b/.exec(t) || /\bsize\s*(\d+(?:\.\d+)?)\b/.exec(t);
    if (sm) size = sm[1] || sm[0];
    return { colors: has(LOOK_COLORS), materials: has(LOOK_MATERIALS), shapes: has(LOOK_SHAPES), size: size };
  }
  function describeLook(words) {
    var p = words && words.length ? findProduct(words, null) : (results()[0] || null);
    if (!p) { say('Search for it first, then ask me what it looks like.'); return true; }
    say('Let me look at the listing.');
    getDetails(p).then(function (d) {
      if (!d) { say('I couldn\'t read the listing for this one just now.'); return; }
      if (d.looks) { say(d.looks); return; }
      var text = [p.title, p.short_name, d.description, (d.specs || []).join(' '), d.color].join(' ');
      var parts = lookParts(text);
      var bits = [];
      if (parts.colors.length) bits.push(parts.colors.join(' and '));
      if (parts.size) bits.push(parts.size);
      if (parts.shapes.length) bits.push(parts.shapes[0]);
      if (parts.materials.length) bits.push('made of ' + parts.materials.join(' and '));
      if (!bits.length) { say('The listing doesn\'t describe how it looks.'); return; }
      say('It looks ' + bits.join(', ') + '.');
    }).catch(function () { say('I couldn\'t read the listing for this one just now.'); });
    return true;
  }

  // "read the label" — the camera reads ingredients, allergens and the
  // expiry date, and only what is actually on the label. The photo
  // goes to the identify call with the barcode reader skipped, or a
  // barcode on the package would win over the label text.
  function readLabel() {
    var c = CO();
    if (!c || !c.camOpen) { say('I can\'t open the camera right now.'); return true; }
    say('Hold the label toward the camera.');
    c.camOpen(labelResult, { skipBarcode: true }).then(function (r) { if (r && r.error) say('I couldn\'t open the camera.'); });
    return true;
  }
  function labelResult(r) {
    if (!r || r.error) { say('I couldn\'t read a label in that photo. Try again with the label flat and well lit.'); return; }
    if (r.kind) { say('I see a barcode, not a label — turn the package so the label faces the camera and try again.'); return; }
    var lb = r.label;
    if (!lb || ((!lb.ingredients || !lb.ingredients.length) && (!lb.allergens || !lb.allergens.length) && !lb.expiry)) { say('I couldn\'t read a label in that photo. Try again with the label flat and well lit.'); return; }
    var parts = [];
    if (lb.ingredients && lb.ingredients.length) parts.push('Ingredients: ' + lb.ingredients.join(', '));
    if (lb.allergens && lb.allergens.length) parts.push('Allergens: ' + lb.allergens.join(', '));
    if (lb.expiry) parts.push('Expiry: ' + lb.expiry);
    say(parts.join('. ') + '.');
  }

  // "find me a coupon" — coupons and cashback found before buying. A
  // code is only ever reported when the listing or a search result
  // actually prints one, next to the word "code" or "coupon" — never
  // invented, never guessed. Cashback the same way, only when listed.
  var CODE_STOP = { for: 1, and: 1, the: 1, with: 1, off: 1, save: 1, get: 1, use: 1, your: 1, this: 1, that: 1, from: 1, code: 1, coupon: 1, promo: 1, discount: 1, deal: 1, shop: 1, now: 1 };
  function codeIn(text) {
    // a code is only a code when it sits after the word "code",
    // "coupon" or "promo" — and the first word after it is often the
    // word "code" itself ("Coupon Code SAVE20"), so every word after
    // the keyword is tried in turn. A word counts as a code when it
    // has a digit, a hyphen, or is printed all in capitals.
    var t = String(text || '');
    var m = /(?:code|coupon|promo)\b([\s\S]*)$/i.exec(t);
    if (!m) return null;
    var tokens = m[1].match(/[A-Za-z0-9][A-Za-z0-9\-]{3,19}/g) || [];
    for (var i = 0; i < tokens.length; i++) {
      var raw = tokens[i];
      var cd = raw.toUpperCase();
      if (CODE_STOP[cd.toLowerCase()]) continue;
      if (/[0-9]/.test(raw) || raw.indexOf('-') >= 0 || (raw === raw.toUpperCase() && raw.length >= 4)) return cd;
    }
    return null;
  }
  function findCoupon(words) {
    var p = words && words.length ? findProduct(words, null) : (results()[0] || null);
    if (!p) { say('Search for it first, then ask me to find a coupon.'); return true; }
    say('Looking for a coupon for this one.');
    var listingCode = codeIn((p.title || '') + ' ' + (p.notes || '') + ' ' + (p.short_name || ''));
    var detP = getDetails(p).then(function (d) {
      if (!d) return null;
      return codeIn((d.description || '') + ' ' + (d.specs || []).join(' ') + ' ' + (d.highlights || []).join(' '));
    }).catch(function () { return null; });
    var searchP = searchFetch((p.title || p.short_name || '') + ' coupon code ' + (p.store || '')).then(function (ps) {
      if (!ps || !ps.length) return null;
      for (var i = 0; i < ps.length; i++) {
        var cd = codeIn((ps[i].title || '') + ' ' + (ps[i].notes || '') + ' ' + (ps[i].short_name || ''));
        if (cd) return { code: cd, store: ps[i].store || '' };
        if (/cashback/i.test((ps[i].title || '') + ' ' + (ps[i].notes || ''))) return { cashback: true, store: ps[i].store || '' };
      }
      return null;
    }).catch(function () { return null; });
    Promise.all([detP, searchP]).then(function (r) {
      var found = listingCode || r[0];
      if (found) { say('The listing shows a coupon: use code ' + found + ' at ' + (p.store || 'the store') + '. It may not work at checkout.'); return; }
      var hit = r[1];
      if (hit && hit.code) { say('I found a coupon listed: code ' + hit.code + (hit.store ? ' at ' + hit.store : '') + '. It may not work at checkout — try it and see.'); return; }
      if (hit && hit.cashback) { say('I found cashback listed' + (hit.store ? ' at ' + hit.store : '') + ' — check the offer before you buy.'); return; }
      say('I couldn\'t find a coupon for this one.');
    }).catch(function () { say('I couldn\'t find a coupon for this one.'); });
    return true;
  }

  // "compare these side by side" — price, reviews and one feature per
  // item, from the real listings and details. Only what is there is
  // spoken; a missing rating is "no rating listed", never invented.
  function compareItems(count) {
    var items = results().slice(0, count || 3);
    if (items.length < 2) { say('Search for something first — I need at least two results to compare.'); return true; }
    say('Comparing them side by side.');
    var jobs = items.map(function (p) { return getDetails(p).then(function (d) { return { p: p, d: d }; }); });
    Promise.all(jobs).then(function (rows) {
      var lines = rows.map(function (row, i) {
        var p = row.p, d = row.d || {};
        var rating = (d.rating != null) ? d.rating + ' out of 5' + (d.reviews != null ? ' from ' + d.reviews + ' reviews' : '') : (p.rating != null ? p.rating + ' out of 5' : 'no rating listed');
        var feat = '';
        if (d.color) feat = ', ' + d.color;
        else if (d.specs && d.specs.length) feat = ', ' + d.specs[0];
        else if (p.color) feat = ', ' + p.color;
        return (i + 1) + '. ' + shortName(p) + (typeof p.price === 'number' ? ', ' + money(p.price) : '') + ' at ' + (p.store || 'a store') + ', ' + rating + feat;
      });
      var tail = '';
      var priced = rows.filter(function (r) { return typeof r.p.price === 'number'; });
      if (priced.length) {
        var cheapest = priced.slice().sort(function (a, b) { return a.p.price - b.p.price; })[0];
        tail += ' Cheapest is ' + shortName(cheapest.p) + ' at ' + money(cheapest.p.price) + '.';
      }
      var rated = rows.filter(function (r) { return r.d && r.d.rating != null; });
      if (rated.length) {
        var best = rated.slice().sort(function (a, b) { return b.d.rating - a.d.rating; })[0];
        tail += ' Best rated is ' + shortName(best.p) + ' at ' + best.d.rating + ' out of 5.';
      }
      say(lines.join('. ') + '.' + tail);
    }).catch(function () { say('I couldn\'t compare them just now.'); });
    return true;
  }

  // "watch this for me" — a saved search: the query and the results
  // this phone has seen. The check re-runs the search fresh and
  // reports only what is new or what changed price. Nothing is
  // checked while the app is closed — there is no push.
  var SAVED_SEARCH_KEY = 'bain:savedsearches';
  function savedSearches() { var a = loadJSON(SAVED_SEARCH_KEY); return Array.isArray(a) ? a : []; }
  function saveSavedSearches(a) { saveJSON(SAVED_SEARCH_KEY, a || []); }
  function watchSearch() {
    var s = S();
    var q = s && s.query ? (typeof s.query === 'string' ? s.query : s.query.query) : null;
    var res = results();
    if (!q || !res.length) { say('Search for something first, then tell me to watch it.'); return true; }
    var a = savedSearches();
    var seen = res.slice(0, 10).map(function (p) { return { url: p.url, title: p.title, price: (typeof p.price === 'number') ? p.price : null }; });
    var ix = -1;
    for (var i = 0; i < a.length; i++) if (a[i].query === q) { ix = i; break; }
    if (ix >= 0) a[ix] = { query: q, seen: seen, savedAt: Date.now() };
    else a.unshift({ query: q, seen: seen, savedAt: Date.now() });
    saveSavedSearches(a.slice(0, 10));
    say('I\'ll watch the search for ' + q + ' — I\'ll tell you when a new one appears or a price changes.');
    return true;
  }
  function checkSavedSearches() {
    var a = savedSearches();
    if (!a.length) { say('You\'re not watching any searches yet.'); return true; }
    say('Checking your saved searches.');
    var jobs = a.map(function (sv) {
      return searchFetch(sv.query, null, true).then(function (ps) { return { sv: sv, ps: ps || [] }; }).catch(function () { return { sv: sv, ps: null }; });
    });
    Promise.all(jobs).then(function (rows) {
      var lines = [];
      rows.forEach(function (row) {
        var sv = row.sv;
        if (!row.ps) { lines.push('I couldn\'t check ' + sv.query + ' just now.'); return; }
        var oldByUrl = {};
        (sv.seen || []).forEach(function (x) { oldByUrl[x.url] = x; });
        var fresh = [], changed = [];
        row.ps.slice(0, 10).forEach(function (p) {
          if (!p || !p.url) return;
          var old = oldByUrl[p.url];
          if (!old) fresh.push(p);
          else if (typeof p.price === 'number' && typeof old.price === 'number' && Math.abs(p.price - old.price) >= 0.005) changed.push({ p: p, old: old.price });
        });
        sv.seen = row.ps.slice(0, 10).map(function (p) { return { url: p.url, title: p.title, price: (typeof p.price === 'number') ? p.price : null }; });
        if (!fresh.length && !changed.length) { lines.push('Nothing new for ' + sv.query + '.'); return; }
        var bits = [];
        fresh.slice(0, 3).forEach(function (p) { bits.push('new: ' + shortName(p) + (typeof p.price === 'number' ? ', ' + money(p.price) : '') + ' at ' + (p.store || 'a store')); });
        changed.slice(0, 3).forEach(function (c) { bits.push(shortName(c.p) + ' changed from ' + money(c.old) + ' to ' + money(c.p.price)); });
        lines.push('For ' + sv.query + ': ' + bits.join('; ') + '.');
      });
      saveSavedSearches(a);
      say(lines.join(' '));
    }).catch(function () { say('I couldn\'t check your saved searches just now.'); });
    return true;
  }

  // "read my receipt" — the camera reads the receipt: the store, each
  // line item with its price, and the total. The total is CHECKED: the
  // items are added up and compared with the printed total, and a
  // mismatch is said plainly. Only what is actually on the receipt.
  function readReceipt() {
    var c = CO();
    if (!c || !c.camOpen) { say('I can\'t open the camera right now.'); return true; }
    say('Hold the receipt toward the camera.');
    c.camOpen(receiptResult, { skipBarcode: true }).then(function (r) { if (r && r.error) say('I couldn\'t open the camera.'); });
    return true;
  }
  function receiptResult(r) {
    if (!r || r.error) { say('I couldn\'t read a receipt in that photo. Try again with the receipt flat and well lit.'); return; }
    if (r.kind) { say('I see a barcode, not a receipt — hold the receipt flat and try again.'); return; }
    var rc = r.receipt;
    if (!rc || ((!rc.items || !rc.items.length) && rc.total == null)) { say('I couldn\'t read a receipt in that photo. Try again with the receipt flat and well lit.'); return; }
    var items = rc.items || [];
    var parts = ['Receipt' + (rc.store ? ' from ' + rc.store : '') + ': ' + items.length + (items.length === 1 ? ' item' : ' items') + '.'];
    items.slice(0, 10).forEach(function (it) { parts.push(shortName({ title: it.name }) + (it.price != null ? ' ' + money(it.price) : '')); });
    var sum = 0, priced = 0;
    items.forEach(function (it) { if (typeof it.price === 'number') { sum += it.price; priced++; } });
    if (rc.total != null) {
      parts.push('Total ' + money(rc.total) + '.');
      if (priced === items.length && items.length) {
        var diff = rc.total - sum;
        if (Math.abs(diff) < 0.005) parts.push('That checks out — the items add up to ' + money(sum) + '.');
        else if (diff > 0) parts.push('That\'s ' + money(diff) + ' more than the items add up to — the difference may be tax.');
        else parts.push('That\'s ' + money(-diff) + ' less than the items add up to.');
      }
    } else parts.push('I couldn\'t read the total.');
    say(parts.join(' '));
  }

  // "order it every two weeks" — scheduled re-buys, kept on this phone.
  // The app cannot run while closed and there is no push, so the
  // reminder is spoken when he opens the app: a due order asks his yes
  // FIRST, and only then opens the store page. Nothing orders on its
  // own. No answers "I'll ask again tomorrow" (snoozed one day).
  var SCHED_KEY = 'bain:schedules';
  function schedules() { var a = loadJSON(SCHED_KEY); return Array.isArray(a) ? a : []; }
  function saveSchedules(a) { saveJSON(SCHED_KEY, a || []); }
  var NUM_WORDS = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8 };
  function parseInterval(text) {
    var t = String(text || '').toLowerCase().trim();
    var m = /^(?:every\s+)?(?:(\d+|one|two|three|four|five|six)\s+)?(day|days|week|weeks|month|months)\s*$/.exec(t);
    if (!m) return null;
    var n = m[1] ? (NUM_WORDS[m[1]] || parseInt(m[1], 10)) : 1;
    if (!n || !isFinite(n) || n < 1) return null;
    if (/^day/.test(m[2])) return n;
    if (/^week/.test(m[2])) return n * 7;
    if (/^month/.test(m[2])) return n * 30;
    return null;
  }
  function scheduleRebuy(p, days) {
    if (!p || !p.url) { say('Search for it first, then tell me how often to order it.'); return true; }
    if (days == null) { say('How often — every week, every two weeks, or every month?'); return true; }
    var a = schedules();
    var id = 's-' + String(p.url).split('#')[0].replace(/[^a-z0-9]+/gi, '-').slice(0, 80);
    var ix = -1;
    for (var i = 0; i < a.length; i++) if (a[i].id === id) { ix = i; break; }
    var entry = { id: id, title: p.title, store: p.store || '', url: p.url, price: (typeof p.price === 'number') ? p.price : null, currency: p.currency || null, checkout_url: p.checkout_url || p.url, everyDays: days, nextDue: Date.now() + days * 86400000, lastOrdered: null };
    if (ix >= 0) a[ix] = entry; else a.push(entry);
    saveSchedules(a);
    say('I\'ll order ' + shortName(p) + ' ' + intervalWords(days) + ' — I\'ll ask you before each order goes through.');
    return true;
  }
  function dueSchedules() { var now = Date.now(); return schedules().filter(function (x) { return x.nextDue != null && x.nextDue <= now; }); }
  var pendingRebuy = null;   // { schedule }
  function maybeDueRebuy() {
    if (pendingRebuy) return false;
    var due = dueSchedules();
    if (!due.length) return false;
    var sc = due[0];
    pendingRebuy = { schedule: sc };
    say('Your ' + shortName({ title: sc.title }) + ' is due to reorder — it\'s been ' + intervalWords(sc.everyDays) + '. Want me to order it now?');
    return true;
  }
  function confirmRebuy(answer) {
    var rb = pendingRebuy; pendingRebuy = null;
    if (!rb) return false;
    var a = schedules();
    var ix = -1;
    for (var i = 0; i < a.length; i++) if (a[i].id === rb.schedule.id) { ix = i; break; }
    if (answer === 'yes') {
      if (ix >= 0) { a[ix].nextDue = Date.now() + rb.schedule.everyDays * 86400000; a[ix].lastOrdered = Date.now(); saveSchedules(a); }
      var c = CO();
      if (c && c.go) { say('Opening ' + (rb.schedule.store || 'the store') + ' for ' + shortName({ title: rb.schedule.title }) + '.'); c.go({ title: rb.schedule.title, store: rb.schedule.store, url: rb.schedule.url, checkout_url: rb.schedule.checkout_url || rb.schedule.url, price: rb.schedule.price }, true, 'yes'); }
      else say('I couldn\'t open the store page just now.');
      return true;
    }
    if (ix >= 0) { a[ix].nextDue = Date.now() + 86400000; saveSchedules(a); }
    say('Okay, I\'ll ask again tomorrow.');
    return true;
  }
  function listSchedules() {
    var a = schedules();
    if (!a.length) { say('Nothing is set to reorder.'); return true; }
    say('You\'re ordering ' + a.map(function (x) { return shortName({ title: x.title }) + ' ' + intervalWords(x.everyDays); }).join(', ') + '.');
    return true;
  }
  function cancelSchedule(words) {
    var a = schedules();
    if (!a.length) { say('Nothing is set to reorder.'); return true; }
    var hit = null;
    if (words && words.length) {
      var cands = a.filter(function (x) { var hay = norm(x.title || ''); return words.every(function (wd) { return hay.indexOf(wd) !== -1; }); });
      if (cands.length === 1) hit = cands[0];
    }
    if (!hit) { say('Which one — say "stop ordering" and the item name.'); return true; }
    saveSchedules(a.filter(function (x) { return x.id !== hit.id; }));
    say('Stopped ordering ' + shortName({ title: hit.title }) + '.');
    return true;
  }

  // Family extra (approved): weekly spoken family deals roundup — the
  // family list's items, checked fresh, one by one. Only an item whose
  // fresh price is lower than the price on the family list is a deal;
  // anything else is not called a sale.
  function familyDeals() {
    if (!isShared()) { say('Your list isn\'t shared yet — say "share my list with" and a name to start a family list.'); return true; }
    var fam = familyList().slice(0, 5);
    if (!fam.length) { say('The family list is empty.'); return true; }
    say('Checking this week\'s deals for the family list.');
    var jobs = fam.map(function (x) {
      return searchFetch(x.title, null, true).then(function (ps) { return { item: x, ps: ps || [] }; }).catch(function () { return { item: x, ps: null }; });
    });
    Promise.all(jobs).then(function (rows) {
      var deals = [];
      rows.forEach(function (row) {
        if (!row.ps || !row.ps.length) return;
        var cheapest = row.ps.filter(function (p) { return typeof p.price === 'number'; }).sort(function (a, b) { return a.price - b.price; })[0];
        if (!cheapest) return;
        var listed = (typeof row.item.price === 'number') ? row.item.price : null;
        if (listed != null && cheapest.price < listed) deals.push({ item: row.item, found: cheapest });
      });
      if (!deals.length) { say('Nothing on the family list is on sale this week.'); return; }
      say('Family deals this week: ' + deals.map(function (d) { return shortName(d.item) + ' is ' + money(d.found.price) + ' at ' + (d.found.store || 'a store') + ' — it was ' + money(d.item.price) + ' on your list'; }).join('. ') + '.');
    }).catch(function () { say('I couldn\'t check the family deals just now.'); });
    return true;
  }

  var api = { handleText: handleText, walkReturn: walkReturn, startWalk: startWalk, setPendingRecipe: setPendingRecipe, maybeWelcomeBack: maybeWelcomeBack,
    syncSharedQuiet: syncSharedQuiet, syncShared: syncShared,
    _dueItems: dueItems, _legacyHistoryDue: legacyHistoryDue, _isConsumable: isConsumable, _usualBasket: usualBasket, _loadWalk: loadWalk, _spendingTotals: spendingTotals, _aisleSort: aisleSort, _brandWatches: brandWatches, _inStore: inStore,
    _pending: function () { return { add: !!pendingAdd, recipe: !!pendingRecipe, weekly: !!pendingWeekly, paper: !!pendingPaper, gift: !!pendingGift, listChoice: !!pendingListChoice, buyAt: !!pendingBuyAtPrice, rebuy: !!pendingRebuy, buyConfirm: !!pendingBuyConfirm }; },
    _buyFactsLine: buyFactsLine, _buyTarget: buyTarget, _pendingBuyConfirm: function () { return pendingBuyConfirm; },
    _familyList: familyList, _isShared: isShared, _schedules: schedules, _savedSearches: savedSearches,
    _buyAtIntents: function () { return loadJSON(BUYAT_KEY) || {}; }, _lookParts: lookParts, _parseInterval: parseInterval };
  root.BAIN_BUYWALK = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
