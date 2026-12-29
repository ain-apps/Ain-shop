/* AIN Shop — clearer spoken prices and stock (TEST COPY ONLY).
   Feature 2 of 8 (approved 2026-11-17 morning): every spoken result
   says the exact price and whether it is in stock, in full sentences,
   never a bare name or a bare number — because the app is a voice
   conversation, like a person talking back.
   Pure functions, no storage, no network. Standalone module: it does
   NOT edit any existing file and is not wired in yet — the coordinator
   wires it into ai.js / app.js later (see the integration snippet in
   the delivery report).
   Speaking goes through the shared conversation module when it exists:
   window.BAIN_CONVO.speak(text). BAIN_CONVO is being built in parallel
   and may not exist yet, so this module codes defensively: if it is
   absent, speak() just returns the plain text and the caller can say
   it another way (e.g. BAIN_APP.sayNative). */
(function (root) {
  'use strict';

  function C() { return root.BAIN_CONVO || null; }

  function clean(s, max) {
    var t = String(s == null ? '' : s).replace(/\s+/g, ' ').trim();
    return max ? t.slice(0, max) : t;
  }

  // A real price is a finite number greater than zero. Accepts a number
  // (59.99) or a string ("$59.99", "1,299.00"). 0, negative, NaN, empty
  // or non-numeric input is NOT a price — it is "price not listed".
  function parsePrice(v) {
    if (v == null || v === '') return null;
    var n;
    if (typeof v === 'number') n = v;
    else {
      var s = String(v).replace(/[^0-9.,-]/g, '').replace(/,(?=\d{3}\b)/g, '').replace(',', '.');
      if (s === '' || s === '-' || s === '.') return null;
      n = parseFloat(s);
    }
    return (isFinite(n) && n > 0) ? n : null;
  }

  // The old / sale price, from whichever field the feed used. Only a
  // price HIGHER than the current one counts as a "was" price.
  function oldPrice(p) {
    if (!p) return null;
    var cands = [p.was_price, p.old_price, p.list_price, p.compare_at_price];
    for (var i = 0; i < cands.length; i++) {
      var n = parsePrice(cands[i]);
      if (n != null) return n;
    }
    return null;
  }

  function currencyOf(p) {
    var c = p && p.currency ? String(p.currency).trim().toUpperCase() : '';
    return /^[A-Z]{3}$/.test(c) ? c : 'USD';
  }

  // Exact digits, spoken as dollars: "$59.99". Never rounded, never
  // guessed — a missing price is said out loud as missing.
  function formatPrice(n, currency) {
    try {
      return new Intl.NumberFormat('en-US', { style: 'currency', currency: currency || 'USD' }).format(n);
    } catch (e) {
      return '$' + Number(n).toFixed(2);
    }
  }

  function pricePhrase(p) {
    var n = p ? parsePrice(p.price) : null;
    if (n == null) return 'price not listed';
    return formatPrice(n, currencyOf(p));
  }

  // in_stock true -> in stock; false -> out of stock; anything else
  // (null, missing) -> stock not stated. Also understands the
  // string/boolean spellings other feeds use (available, stock).
  function stockPhrase(p) {
    if (!p) return 'stock not stated';
    var v = p.in_stock;
    if (v == null && p.available != null) v = p.available;
    if (typeof v === 'boolean') return v ? 'in stock' : 'out of stock';
    if (typeof v === 'string') {
      var s = v.toLowerCase();
      if (/out|unavailable|sold/.test(s)) return 'out of stock';
      if (/in stock|available|limited/.test(s)) return 'in stock';
      return 'stock not stated';
    }
    if (typeof p.stock === 'string') {
      var t = p.stock.toLowerCase();
      if (/out|unavailable|sold/.test(t)) return 'out of stock';
      if (/in stock|available|limited/.test(t)) return 'in stock';
    }
    return 'stock not stated';
  }

  // test 141 (rules 13-16, = globalrules.offerSpoken / Android Product.offerSpoken):
  // delivery first word for word; shipping total only when the listing states the
  // shipping; stock / return words only as the data says; unknowns named once.
  function offerBits(p) {
    var head = '', tail = [], missing = [];
    var dl = p ? clean(p.delivery, 80) : '';
    if (dl) head = dl; else missing.push('delivery');
    var price = p ? parsePrice(p.price) : null, cur = currencyOf(p);
    var sc = p && typeof p.shipping_cost === 'number' ? p.shipping_cost : (p && p.shipping && typeof p.shipping.cost === 'number' ? p.shipping.cost : null);
    if (sc != null && sc >= 0) {
      var tot = price != null ? Math.round((price + sc) * 100) / 100 : null;
      tail.push((sc === 0 ? 'free shipping' : 'plus ' + formatPrice(sc, cur) + ' shipping') + (tot != null ? ', ' + formatPrice(tot, cur) + ' total' : ''));
    } else missing.push('shipping');
    var st = p && p.stock_status ? (p.stock_status === 'in_stock' ? 'in stock' : p.stock_status === 'out_of_stock' ? 'out of stock' : 'stock not stated') : stockPhrase(p);
    if (st === 'stock not stated') missing.push('stock'); else tail.push(st);
    var rt = p ? clean(p.return_policy || (typeof p.returns === 'string' ? p.returns : (p.returns && p.returns.text) || ''), 160) : '';
    if (rt) tail.push('returns: ' + rt); else missing.push('return policy');
    var miss = missing.length ? (missing.length === 1 ? missing[0] : missing.slice(0, -1).join(', ') + ' and ' + missing[missing.length - 1]) + ' not shown' : '';
    return { head: head, tail: tail.join(', '), missing: miss };
  }

  function titleOf(p) {
    if (!p) return 'an item with no name listed';
    var t = clean(p.title || p.short_name || p.name, 140);
    return t || 'an item with no name listed';
  }

  // "blue, size 10" — only the details the listing actually has.
  function detailPhrase(p) {
    if (!p) return '';
    var bits = [];
    var color = clean(p.color, 40);
    if (color) bits.push(color);
    var size = clean(p.size || p.variant, 40);
    if (size) bits.push('size ' + size);
    return bits.join(', ');
  }

  // One spoken line for product p as item i of n, e.g.
  // "1. Nike running shoes, blue, size 10, $59.99, in stock at Walmart."
  // Sale: "… $49.99, down from $69.99, in stock at Walmart."
  function speakProduct(p, i, n) {
    var num = (typeof i === 'number' && isFinite(i) && i >= 1) ? i : 1;
    var title = titleOf(p);
    // Build 120: a rating already in the title is not spoken twice.
    if (p && p.rating != null) title = title.replace(/[,\s]*\(?rated\s*[\d.]+\s*(?:out of\s*5|\/\s*5|stars?)?\)?/i, '').replace(/[,\s]*\(?[\d.]+\s*stars?\)?/i, '').trim();
    var parts = [num + '. ' + title];
    var det = detailPhrase(p);
    if (det) parts.push(det);
    var off = offerBits(p);
    if (off.head) parts.push(off.head);   // test 141 (rule 14): delivery first, as the page says it
    var price = p ? parsePrice(p.price) : null;
    if (price == null) {
      parts.push('price not shown');   // test 141 (rule 4): the same words on web, server and Android
    } else {
      var cur = currencyOf(p);
      var line = formatPrice(price, cur);
      var old = oldPrice(p);
      // Phase 3: "down from" only next to a price checked as current —
      // a sale claim on a stale or unconfirmed price is never spoken.
      var F = root.BAIN_FRESHNESS, kind = F && F.classify ? F.classify(p) : 'legacy';
      if (F && F.label) line = F.label(p, line);
      if (old != null && old > price && (kind === 'live' || kind === 'legacy')) line += ', down from ' + formatPrice(old, cur);
      if (p.unit_price && p.unit_price.text) line += ' (' + clean(p.unit_price.text, 40) + ')';   // test 141 (rule 9): unit price from the title's own size
      parts.push(line);
    }
    // Build 118 top-3 order: name, price, rating (real only), stock, store.
    if (p && p.rating != null && isFinite(parseFloat(p.rating)) && parseFloat(p.rating) > 0 && parseFloat(p.rating) <= 5) {
      parts.push(parseFloat(p.rating).toFixed(1) + ' stars');
    }
    var store = p ? clean(p.store, 60) : '';
    // test 141 (rules 15/16/13): shipping total, stock, return words after the store
    var text = parts.join(', ') + (store ? ' at ' + store : '') + (off.tail ? ', ' + off.tail : '') + '.' + (off.missing ? ' ' + off.missing.charAt(0).toUpperCase() + off.missing.slice(1) + '.' : '');
    return text;
  }

  // The full spoken list, numbered, in sentences, ending with an offer
  // so the conversation keeps going like a person would.
  // products: array of product objects. offset: number of items already
  // read before this batch (so "read the next three" keeps counting).
  function speakList(products, offset) {
    var list = Array.isArray(products) ? products : [];
    var start = (typeof offset === 'number' && isFinite(offset) && offset >= 0) ? Math.floor(offset) : 0;
    if (!list.length) return "I didn't find any items to read out. Want me to try a different search?";
    var lines = [];
    for (var i = 0; i < list.length; i++) lines.push(speakProduct(list[i], start + i + 1, start + list.length));
    return lines.join(' ') + ' Want details on any of these, or shall I read the next three?';
  }

  // Say it through the shared conversation voice when it exists;
  // otherwise just hand the plain text back so the caller can say it
  // another way. Always returns the text.
  function speak(text) {
    // Build 118 one voice: same native voice as answers when present.
    try { var T = root.BAIN_TURNTALK; if (T && T.speak) { T.speak(text); return text; } } catch (e0) {}
    var convo = C();
    if (convo && typeof convo.speak === 'function') {
      try { convo.speak(text); } catch (e) { /* fall through: text is still returned */ }
    }
    return text;
  }

  function readProduct(p, i, n) { return speak(speakProduct(p, i, n)); }
  function readList(products, offset) { return speak(speakList(products, offset)); }

  root.BAIN_PRICESPEECH = {
    speakProduct: speakProduct,
    speakList: speakList,
    pricePhrase: pricePhrase,
    stockPhrase: stockPhrase,
    offerBits: offerBits,
    formatPrice: formatPrice,
    parsePrice: parsePrice,
    speak: speak,
    readProduct: readProduct,
    readList: readList
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = root.BAIN_PRICESPEECH;
})(typeof window !== 'undefined' ? window : globalThis);
