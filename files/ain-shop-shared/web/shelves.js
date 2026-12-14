/* AIN Shop — side-to-side shelves (v43).
   The same three rows as the test link, on the real app's home screen:
   Categories, Favorite stores, Today's deals. The numbered results list
   is the aisle (up and down); these rows slide side to side.
   No slide-in menu.
   - Categories: the same 12 as the test link. A tap searches for that
     thing (a plain typed search, never a voice call) and reads the count
     + top 3 aloud when no call is on; inside a call the call itself
     announces the results.
   - Favorite stores: the known stores, favorites first (BAIN_FAVORITES).
     A tap toggles the favorite. Removing one always asks first (the
     app's rule — removeAsk); adding speaks its confirmation. No search
     re-runs on a tap: the next search already checks favorites first.
   - Today's deals: ONLY real price drops the phone already knows —
     watched items whose last seen price is below the price first seen.
     Never invented, never a test price. When nothing dropped, the shelf
     says so in plain words instead of showing a fake deal. The
     "Hear today's deals summary" button runs the live on-demand check
     (BAIN_DEALS — at most one fresh search per favorite store, max 5),
     because the person asked for it by tapping.
   Strings are plain English inline here on purpose, like dealssummary.js:
   the shelf labels are short nouns and the category words are the search
   words themselves; other languages show English for these rows. */
(function (root) {
  'use strict';

  // The same 12 categories as the test link.
  var CATEGORIES = [
    { label: 'Bicycles', q: 'bicycle' },
    { label: 'Shoes', q: 'shoes' },
    { label: 'Boots', q: 'boots' },
    { label: 'Slippers', q: 'slippers' },
    { label: 'Headphones', q: 'headphones' },
    { label: 'Laptops', q: 'laptop' },
    { label: 'Televisions', q: 'television' },
    { label: 'Coffee makers', q: 'coffee maker' },
    { label: 'Vacuum cleaners', q: 'vacuum cleaner' },
    { label: 'Office chairs', q: 'office chair' },
    { label: 'Toothpaste', q: 'toothpaste' },
    { label: 'Dog food', q: 'dog food' }
  ];

  function APP() { return root.BAIN_APP || null; }
  function FAV() { return root.BAIN_FAVORITES || null; }
  function WATCH() { return root.BAIN_WATCH || null; }
  function DEALS() { return root.BAIN_DEALS || null; }
  function AI() { return root.BAIN_AI || null; }
  function $(id) { var d = root.document; return d ? d.getElementById(id) : null; }
  function el(tag, cls, text) {
    var d = root.document.createElement(tag);
    if (cls) d.className = cls;
    if (text != null) d.textContent = text;
    return d;
  }
  function num(p) { if (p == null || p === '') return null; var n = typeof p === 'number' ? p : parseFloat(String(p).replace(/[^0-9.,-]/g, '').replace(/,(?=\d{3}\b)/g, '').replace(',', '.')); return isFinite(n) ? n : null; }
  function money(price, cur) {
    var A = APP();
    if (A && A.money) { try { return A.money({ price: price, currency: cur || 'USD' }); } catch (e) {} }
    if (price == null) return 'price unknown';
    try { return new Intl.NumberFormat('en-US', { style: 'currency', currency: cur || 'USD' }).format(price); } catch (e) { return '$' + price; }
  }
  function callActive() { var a = AI(); return !!(a && a.active && a.active()); }

  // ---- searching from a shelf, and reading the answer aloud ----
  // A tap is not a voice call: read the count + top 3 aloud once they land,
  // the same as the test link speaks its results. Inside a voice call the
  // call itself announces the results, so say nothing extra there.
  function searchAndSpeak(q) {
    var A = APP(); if (!A || !A.typedSearch) return;
    var p = A.typedSearch(q);
    if (p && typeof p.then === 'function') {
      p.then(function () { speakResults(q); }).catch(function () {});
    }
  }
  function speakResults(q) {
    if (callActive()) return;
    var A = APP(); if (!A || !A.S || !A.sayNative) return;
    var list = (A.S.results || []).slice(0, 3);
    if (!list.length) { try { A.sayNative('No results for ' + q + '.'); } catch (e) {} return; }
    var total = A.S.total || list.length;
    var lines = ['Found ' + total + (total === 1 ? ' result' : ' results') + ' for ' + q + '.'];
    list.forEach(function (p, i) {
      lines.push((i + 1) + '. ' + A.shortName(p) + ', ' + A.money(p) + ' at ' + p.store);
    });
    try { A.sayNative(lines.join(' ')); } catch (e) {}
  }

  // ---- Categories ----
  function renderCategories() {
    var shelf = $('catShelf'); if (!shelf) return;
    shelf.innerHTML = '';
    CATEGORIES.forEach(function (c) {
      var b = el('button', 'cat-btn', c.label);
      b.type = 'button';
      b.setAttribute('data-q', c.q);
      b.addEventListener('click', function () { searchAndSpeak(c.q); });
      shelf.appendChild(b);
    });
  }

  // ---- Favorite stores ----
  function renderStores() {
    var shelf = $('storeShelf'); if (!shelf) return;
    var F = FAV();
    var names = (F && F.KNOWN_STORES) ? F.KNOWN_STORES.slice() : ['Walmart', 'Target', 'Amazon', 'Best Buy'];
    if (F && F.orderedStores) { try { names = F.orderedStores(names); } catch (e) {} }
    shelf.innerHTML = '';
    names.forEach(function (name) {
      var fav = !!(F && F.isFavorite && F.isFavorite(name));
      var b = el('button', 'store-btn', name);
      b.type = 'button';
      b.setAttribute('data-store', name);
      b.setAttribute('aria-pressed', fav ? 'true' : 'false');
      b.addEventListener('click', function () { toggleStore(name); });
      shelf.appendChild(b);
    });
  }
  function toggleStore(name) {
    var F = FAV(); if (!F) return;
    if (F.isFavorite && F.isFavorite(name)) {
      // Removal always asks first (the app's rule) — removeAsk speaks
      // the question; a yes/no by voice or typing answers it.
      if (F.removeAsk) F.removeAsk(name);
    } else if (F.add) {
      F.add(name);   // speaks "X is now one of your favorites..."
    }
    renderStores();   // pressed states + favorites-first order refresh at once
  }
  // Favorites can also change by voice or typing ("add Target to my
  // favorites"), with no tap on this shelf — keep the pressed states
  // honest by re-rendering after any favorites change. Same wrap pattern
  // as turntalk.js wrapping the Talk button: the originals still run.
  var favWrapped = false;
  function wrapFavorites() {
    var F = FAV(); if (!F || favWrapped) return;
    ['add', 'remove', 'setFavorites', 'checkFirst', 'clear'].forEach(function (k) {
      var orig = F[k]; if (typeof orig !== 'function') return;
      F[k] = function () { var r = orig.apply(F, arguments); try { renderStores(); } catch (e) {} return r; };
    });
    favWrapped = true;
  }

  // ---- Today's deals ----
  // Real price drops the phone already knows: a watched item whose last
  // seen price is below the price first seen. A watch with no prices yet
  // (never checked) shows nothing — no invented prices, ever.
  function drops() {
    var W = WATCH(); if (!W || !W.all) return [];
    var out = [];
    W.all().forEach(function (w) {
      var first = num(w.first_price), last = num(w.last_price);
      if (first == null || last == null || !(last < first)) return;
      out.push({ name: w.name || w.title || w.query || 'Watched item', store: w.store || '',
        query: w.query || w.name || w.title || '', price: last, was: first,
        currency: w.currency || null, url: w.url || '' });
    });
    return out;
  }
  function renderDeals() {
    var shelf = $('dealsShelf'); if (!shelf) return;
    var note = $('dealsNote');
    var list = drops();
    shelf.innerHTML = '';
    if (!list.length) {
      if (note) { note.hidden = false; note.textContent = 'No price drops on your watched items right now. After a search, say "remember this item" and deals on it will show here.'; }
      return;
    }
    if (note) { note.hidden = true; note.textContent = ''; }
    list.forEach(function (d) {
      var card = el('div', 'deal-card');
      card.appendChild(el('p', 'd-name', d.name));
      card.appendChild(el('p', 'd-store', d.store ? d.store : 'Watched item'));
      var price = el('p', 'd-price', money(d.price, d.currency));
      price.appendChild(el('span', 'd-was', money(d.was, d.currency)));
      card.appendChild(price);
      card.appendChild(el('p', 'd-save', 'Save ' + money(d.was - d.price, d.currency)));
      var find = el('button', 'small', 'Find it');
      find.type = 'button';
      find.addEventListener('click', function () { searchAndSpeak(d.query); });
      card.appendChild(find);
      shelf.appendChild(card);
    });
  }

  // ---- the deals summary button: live check, only because the person asked ----
  function bindDealsButton() {
    var b = $('dealsBtn'); if (!b) return;
    b.addEventListener('click', function () {
      var D = DEALS();
      var st = $('dealsStatus');
      if (D && D.runSummary) {
        // On demand only: fresh live searches, at most one per favorite
        // store (max 5) — the person asked for it by tapping.
        D.runSummary({}).then(function (r) {
          if (st && r && r.text) st.textContent = r.text;
          renderDeals();
        }).catch(function () {});
      } else if (st) {
        st.textContent = "Deals summary isn't available right now.";
      }
    });
  }

  function render() { renderCategories(); renderStores(); renderDeals(); }
  function init() { render(); wrapFavorites(); bindDealsButton(); }

  root.BAIN_SHELVES = { render: render, renderCategories: renderCategories,
    renderStores: renderStores, renderDeals: renderDeals, drops: drops,
    searchCategory: searchAndSpeak, toggleStore: toggleStore,
    CATEGORIES: CATEGORIES.map(function (c) { return { label: c.label, q: c.q }; }) };
  if (typeof module !== 'undefined' && module.exports) module.exports = root.BAIN_SHELVES;

  if (root.document) {
    if (root.document.readyState === 'loading') root.document.addEventListener('DOMContentLoaded', init);
    else init();
  }
})(typeof window !== 'undefined' ? window : globalThis);
