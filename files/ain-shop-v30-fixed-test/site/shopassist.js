/* AIN Shop — shop assistant: accessibility extras (TEST COPY ONLY).
   Research: report.md §3.1–3.8 (CHI 2026 blind-shopping rules, InnoSearch,
   SayStreet). Applies the research, nothing else:
     3.1  top 3 only, name-price-rating first, details on request — this
          module NEVER returns more than 3 results and never reorders
          the fixed field order (name, price, rating, review summary,
          popularity, store).
     3.1  review summaries + popularity, proactive choice previews for
          vague queries, double-checks before cart as STATEMENTS.
     3.2  visual translation (colour / pattern / material / fit / what
          it pairs with) ON DEMAND ONLY, never in the main result line.
     3.3  spoken exact-total confirmation before money moves.
     3.6  "buy again" spoken reorder — thin wrapper over the existing
          window.BAIN_REORDER (site/reorder.js); nothing rebuilt here.
     3.8  total-cost spoken summary: unit price + shipping + returns.
   Pure functions, no storage, no network, no sign-ups, no payments.
   NOTHING is invented: a rating, review, popularity claim, price,
   shipping cost, return window or visual detail is only ever spoken
   when the data passed in actually says it. Missing data is said out
   loud as missing, never guessed.
   Standalone module: it does NOT edit any existing file and is not
   wired in yet — the coordinator wires it into app.js / ai.js /
   pricespeech.js later (see the wiring snippet in the delivery report).
   Speaking goes through window.BAIN_CONVO.speak(text) when it exists
   (site/conversation.js); otherwise speak() just returns the plain
   text and the caller can say it another way. */
(function (root) {
  'use strict';

  var MAX_RESULTS = 3;   // 3.1: the practical limit is 3 products at once. Never more.
  var REORDER_UNAVAILABLE = "Reordering isn't available right now — I can't see what you've bought before.";
  var NO_PHOTO_DESCRIPTION = "I can't see a photo description for this one.";

  function clean(s, max) {
    var t = String(s == null ? '' : s).replace(/\s+/g, ' ').trim();
    return max ? t.slice(0, max) : t;
  }
  function stripDot(s) { return String(s || '').replace(/[.]+$/, ''); }

  // A real price is a finite number greater than zero. Accepts a number
  // (59.99) or a string ("$59.99", "1,299.00"). 0, negative, NaN, empty
  // or non-numeric input is NOT a price — except where a function
  // explicitly treats 0 as "free" (shipping / tax), which it says so.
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
  function currencyOf(p) {
    var c = p && p.currency ? String(p.currency).trim().toUpperCase() : '';
    return /^[A-Z]{3}$/.test(c) ? c : 'USD';
  }
  function formatPrice(n, currency) {
    try {
      return new Intl.NumberFormat('en-US', { style: 'currency', currency: currency || 'USD' }).format(n);
    } catch (e) {
      return '$' + Number(n).toFixed(2);
    }
  }
  function titleOf(p) {
    if (!p) return 'an item with no name listed';
    var t = clean(p.title || p.name || p.short_name, 140);
    return t || 'an item with no name listed';
  }
  // First usable numeric field, in order. Returns null when none is a number.
  function numField(p, fields) {
    if (!p) return null;
    for (var i = 0; i < fields.length; i++) {
      var v = p[fields[i]];
      if (v == null || v === '') continue;
      var n = typeof v === 'number' ? v : parseFloat(String(v).replace(/[^0-9.,-]/g, '').replace(/,(?=\d{3}\b)/g, '').replace(',', '.'));
      if (isFinite(n)) return n;
    }
    return null;
  }

  // ---- 1. Review summaries + what's popular, per result ----
  // Rating: a finite number over 0 and up to 5, from whichever field
  // the feed used. Anything else is "no rating stated" — said by
  // omission, never invented.
  function parseRating(v) {
    if (v == null || v === '') return null;
    var n = typeof v === 'number' ? v : parseFloat(String(v).replace(/[^0-9.]/g, ''));
    return (isFinite(n) && n > 0 && n <= 5) ? n : null;
  }
  function ratingValue(p) {
    if (!p) return null;
    return parseRating(p.rating != null ? p.rating : (p.stars != null ? p.stars : (p.average_rating != null ? p.average_rating : (p.averageRating != null ? p.averageRating : p.rating_value))));
  }
  function reviewCountOf(p) {
    if (!p) return null;
    var n = numField(p, ['reviewCount', 'review_count', 'reviews_count', 'num_reviews']);
    if (n != null) return Math.floor(n);
    if (Array.isArray(p.reviews)) return p.reviews.length;
    return null;
  }
  function ratingPhrase(p) {
    var r = ratingValue(p);
    if (r == null) return '';
    var s = 'rated ' + (Math.round(r * 10) / 10) + ' out of 5';
    var rc = reviewCountOf(p);
    if (rc != null && rc > 0) s += ' from ' + rc.toLocaleString('en-US') + (rc === 1 ? ' review' : ' reviews');
    return s;
  }

  // Review summary, from data only. Preferred: a summary the feed
  // already gives (review_summary). Otherwise a counted summary of
  // the reviews passed in: reviewers like it / don't like it / are
  // mixed — counted from the review texts (or their star ratings),
  // never from a guess. Reviews with no usable words and no ratings
  // give no summary at all.
  var POS_WORDS = ['love', 'loved', 'great', 'excellent', 'amazing', 'wonderful', 'perfect', 'comfortable', 'works well', 'works great', 'easy to use', 'good quality', 'highly recommend', 'recommend', 'happy', 'pleased', 'best', 'fits well', 'durable', 'soft'];
  var NEG_WORDS = ['bad', 'terrible', 'awful', 'broke', 'broken', 'poor', 'disappointed', 'disappointing', "didn't work", "doesn't work", 'does not work', 'not work', 'returned', 'return it', 'waste', 'uncomfortable', 'fell apart', 'wrong', 'defective', 'cheaply made'];
  function containsPhrase(text, phrase) {
    return text.indexOf(' ' + phrase + ' ') >= 0 || text.indexOf(' ' + phrase + '.') >= 0 || text.indexOf(' ' + phrase + ',') >= 0;
  }
  function reviewSummary(p) {
    if (!p) return '';
    var given = clean(p.review_summary || p.reviewSummary, 160);
    if (given) return stripDot(given);
    var revs = Array.isArray(p.reviews) ? p.reviews : (Array.isArray(p.review_list) ? p.review_list : []);
    if (!revs.length) return '';
    var pos = 0, neg = 0, ratings = [];
    revs.forEach(function (r) {
      var text = '';
      if (typeof r === 'string') text = r;
      else if (r) text = String(r.text || r.comment || r.summary || r.body || r.title || '');
      var t = ' ' + text.toLowerCase().replace(/[^a-z0-9' ]+/g, ' ').replace(/\s+/g, ' ') + ' ';
      var hasPos = POS_WORDS.some(function (w) { return containsPhrase(t, w); });
      var hasNeg = NEG_WORDS.some(function (w) { return containsPhrase(t, w); });
      if (hasPos) pos++;
      if (hasNeg) neg++;
      if (r && typeof r === 'object') {
        var rv = parseRating(r.rating != null ? r.rating : r.stars);
        if (rv != null) ratings.push(rv);
      }
    });
    if (pos > 0 && neg === 0) return 'Reviewers like it';
    if (neg > 0 && pos === 0) return "Reviewers don't like it";
    if (pos > 0 && neg > 0) return "Reviewers are mixed — some like it, some don't";
    if (ratings.length) {
      var avg = ratings.reduce(function (a, b) { return a + b; }, 0) / ratings.length;
      if (avg >= 4) return 'Reviewers like it';
      if (avg <= 2) return "Reviewers don't like it";
      return "Reviewers are mixed — some like it, some don't";
    }
    return '';
  }

  // Popularity, only when the data actually says so. "Lots of people
  // buy this" needs a sold count of at least 100, or a bestseller /
  // popular flag from the feed. A high review count on its own only
  // supports "lots of people have reviewed this" (500+ reviews).
  // A small sold count is said by omission — never "not popular".
  function parseSold(v) {
    if (v == null || v === '') return null;
    if (typeof v === 'number') return isFinite(v) ? v : null;
    var s = String(v).toLowerCase().trim();
    var km = s.match(/([\d.,]+)\s*k\b/);
    if (km) { var kn = parseFloat(km[1].replace(/,/g, '')); return isFinite(kn) ? kn * 1000 : null; }
    var digits = s.replace(/[^0-9]/g, '');
    if (!digits) return null;
    var n = parseInt(digits, 10);
    return isFinite(n) ? n : null;
  }
  function popularityPhrase(p) {
    if (!p) return '';
    var sold = parseSold(p.soldCount != null ? p.soldCount : (p.sold_count != null ? p.sold_count : (p.units_sold != null ? p.units_sold : (p.unitsSold != null ? p.unitsSold : (p.sold != null ? p.sold : p.boughtCount)))));
    if (sold != null && sold >= 100) return 'lots of people buy this';
    if (p.bestseller === true || p.best_seller === true || p.popular === true) return 'lots of people buy this';
    var rc = reviewCountOf(p);
    if (rc != null && rc >= 500) return 'lots of people have reviewed this';
    return '';
  }

  // Just the rating + review + popularity clauses, in that order.
  // Empty string when the feed says nothing about any of them.
  function reviewLine(p) {
    var parts = [ratingPhrase(p), reviewSummary(p), popularityPhrase(p)].filter(function (x) { return !!x; });
    return parts.join(', ');
  }

  // One spoken line, fixed field order (3.1 / 3.4): name, price,
  // rating, review summary, popularity, store. Parts the feed does
  // not give are left out, never filled in with a guess.
  // "1. Nike running shoes, $59.99, rated 4.5 out of 5 from 128 reviews,
  //  reviewers like it, lots of people buy this, at Walmart."
  function speakProductWithReviews(p, i) {
    var num = (typeof i === 'number' && isFinite(i) && i >= 1) ? i : 1;
    var parts = [num + '. ' + titleOf(p)];
    var price = p ? parsePrice(p.price) : null;
    parts.push(price == null ? 'price not listed' : formatPrice(price, currencyOf(p)));
    var rl = reviewLine(p);
    if (rl) parts.push(rl);
    var store = p ? clean(p.store, 60) : '';
    var text = parts.join(', ') + (store ? ', at ' + store : '') + '.';
    return text;
  }

  // The spoken list, capped at the top 3 — never more (3.1).
  function speakListWithReviews(products) {
    var list = Array.isArray(products) ? products.slice(0, MAX_RESULTS) : [];
    if (!list.length) return "I didn't find any items to read out. Want me to try a different search?";
    var lines = [];
    for (var i = 0; i < list.length; i++) lines.push(speakProductWithReviews(list[i], i + 1));
    return lines.join(' ') + ' Want details on any of these?';
  }

  // ---- 2. Vague-search choice preview ----
  var CHOICES = {
    jeans: ['skinny', 'straight', 'bootcut', 'wide-leg'],
    shoes: ['running', 'casual', 'boots', 'sandals'],
    shirts: ['t-shirts', 'button-down', 'polo', 'flannel'],
    phones: ['iPhone', 'Samsung Galaxy', 'Google Pixel', 'budget Android'],
    laptops: ['Chromebook', 'Windows laptop', 'MacBook', 'gaming laptop'],
    coffee: ['whole bean', 'ground', 'decaf', 'instant'],
    milk: ['whole milk', 'skim milk', 'oat milk', 'almond milk'],
    coats: ['puffer', 'raincoat', 'wool coat', 'parka'],
    dresses: ['casual', 'formal', 'summer', 'maxi'],
    headphones: ['over-ear', 'earbuds', 'noise-cancelling', 'sports']
  };
  var KEY_ALIASES = { jean: 'jeans', shoe: 'shoes', shirt: 'shirts', phone: 'phones', laptop: 'laptops', coat: 'coats', dress: 'dresses', headphone: 'headphones' };
  var STOPWORDS = { buy: 1, get: 1, find: 1, show: 1, me: 1, some: 1, please: 1, for: 1, a: 1, an: 1, the: 1, i: 1, want: 1, need: 1, looking: 1, search: 1, and: 1, or: 1 };
  var GENERIC_MODIFIERS = { men: 1, mens: 1, women: 1, womens: 1, kids: 1, kid: 1, childrens: 1, cheap: 1, cheapest: 1, best: 1, new: 1, affordable: 1 };
  function queryTokens(query) {
    var s = String(query || '').toLowerCase().replace(/[’']/g, '').replace(/[^a-z0-9\s-]/g, ' ').replace(/\s+/g, ' ').trim();
    if (!s) return [];
    return s.split(' ').filter(function (w) { return w && !STOPWORDS[w]; });
  }
  // The broad key for this query, or null. Broad means: the query is
  // just a known kind ("jeans", "buy shoes"), or that kind plus one
  // generic word ("men's jeans", "cheap phones"). Anything with a
  // brand, colour, size, price or other detail is specific — null,
  // search normally, no preview.
  function isBroadQuery(query) {
    var toks = queryTokens(query);
    if (!toks.length) return null;
    function keyOf(w) { return CHOICES[w] ? w : (KEY_ALIASES[w] || null); }
    if (toks.length === 1) return keyOf(toks[0]);
    if (toks.length === 2) {
      var k0 = keyOf(toks[0]), k1 = keyOf(toks[1]);
      if (k0 && GENERIC_MODIFIERS[toks[1]]) return k0;
      if (k1 && GENERIC_MODIFIERS[toks[0]]) return k1;
    }
    return null;
  }
  function joinOr(list) {
    if (list.length === 1) return list[0];
    if (list.length === 2) return list[0] + ' or ' + list[1];
    return list.slice(0, -1).join(', ') + ', or ' + list[list.length - 1];
  }
  // Returns { text, question, key, query, choices } or null.
  // With no choices passed, the built-in table decides: unknown or
  // specific queries return null. With choices passed, the caller has
  // already decided the query is broad and supplies the known choices
  // (capped at 4); they are used as given.
  function choicePreview(query, choices) {
    var q = clean(query, 120);
    if (!q) return null;
    var key = isBroadQuery(q);
    var list = null;
    if (Array.isArray(choices) && choices.length) {
      list = choices.map(function (c) { return clean(c, 60); }).filter(Boolean).slice(0, 4);
      if (!list.length) return null;
      if (!key) key = queryTokens(q)[0] || 'items';
    } else {
      if (!key) return null;
      list = CHOICES[key].slice();
    }
    var label = key === 'items' ? 'items' : key;
    var text = 'What kind of ' + label + ' — ' + joinOr(list) + '?';
    return { text: text, question: text, key: key, query: q, choices: list.slice() };
  }

  // ---- 3. Double-checks before cart — STATEMENTS, not questions ----
  // 3.1: double-checks as statements. This function never ends with a
  // question mark and never asks — it states what is about to happen
  // so the person can say yes or no to it. Shipping / returns the
  // store page does not state are said as not stated, never guessed.
  var QTY_WORDS = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten'];
  function qtyWord(q) { return q >= 0 && q <= 10 ? QTY_WORDS[q] : String(q); }
  function pluralUnit(unit, q) {
    if (q === 1) return unit;
    if (/s$/.test(unit)) return unit;
    if (/(s|x|ch|sh)$/.test(unit)) return unit + 'es';
    return unit + 's';
  }
  function shippingPhrase(d) {
    var v = d.shipping != null ? d.shipping : (d.shipping_cost != null ? d.shipping_cost : d.shippingCost);
    if (v == null || v === '') return 'shipping cost not stated';
    if (typeof v === 'number' && v === 0) return 'with free shipping';
    if (typeof v === 'string' && /free/i.test(v)) return 'with free shipping';
    var n = parsePrice(v);
    if (n != null) return 'plus ' + formatPrice(n, currencyOf(d)) + ' shipping';
    return 'shipping ' + clean(v, 60);
  }
  function returnsPhrase(d) {
    var v = d.returns != null ? d.returns : (d.return_policy != null ? d.return_policy : (d.returnsPolicy != null ? d.returnsPolicy : d.returnWindow));
    if (v == null || v === '') return 'returns not stated';
    if (typeof v === 'number' && isFinite(v)) return 'returns within ' + Math.floor(v) + (Math.floor(v) === 1 ? ' day' : ' days');
    var s = clean(v, 80);
    if (/return/i.test(s)) return s;
    if (/^\d+$/.test(s)) return 'returns within ' + s + ' days';
    return 'returns ' + s;
  }
  function doubleCheck(d) {
    if (!d) return "I don't have enough details to double-check this one.";
    var bits = ["That's the " + titleOf(d)];
    var size = clean(d.size || d.variant, 40);
    if (size) bits.push('size ' + size);
    var q = parseInt(d.quantity != null ? d.quantity : (d.qty != null ? d.qty : d.count), 10);
    if (!isFinite(q) || q < 1) q = 1;
    var unit = clean(d.unit, 30);
    if (unit) bits.push(qtyWord(q) + ' ' + pluralUnit(unit, q));
    else if (q > 1) bits.push(qtyWord(q));
    var price = parsePrice(d.price);
    bits.push(price == null ? 'price not listed' : formatPrice(price, currencyOf(d)));
    var store = clean(d.store, 60);
    if (store) bits.push('at ' + store);
    bits.push(shippingPhrase(d));
    bits.push(returnsPhrase(d));
    var text = bits.join(', ') + ". Say yes and I'll take you to checkout.";
    return text.replace(/\?/g, '');
  }

  // ---- 4. Spoken total-cost summary (3.8) ----
  // Exact arithmetic in cents, so $59.99 + $6.99 is $66.98 and never
  // $66.979999. Any part not known is said as not known; a total is
  // only stated when every part of it is known.
  function toCents(v, allowZero) {
    if (allowZero) {
      if (typeof v === 'number' && v === 0) return 0;
      if (typeof v === 'string' && /^\s*\$?\s*0+(\.0+)?\s*$/.test(v)) return 0;
    }
    var n = parsePrice(v);
    return n == null ? null : Math.round(n * 100);
  }
  function shippingCentsOf(inp) {
    var v = inp.shipping != null ? inp.shipping : (inp.shipping_cost != null ? inp.shipping_cost : inp.shippingCost);
    if (v == null || v === '') return null;
    if (typeof v === 'number' && v === 0) return 0;
    if (typeof v === 'string' && /free/i.test(v)) return 0;
    return toCents(v);
  }
  function computeTotal(inp) {
    inp = inp || {};
    var priceCents = toCents(inp.price);
    var shippingCents = shippingCentsOf(inp);
    var taxCents = toCents(inp.tax != null ? inp.tax : (inp.tax_amount != null ? inp.tax_amount : inp.sales_tax), true);
    var unknown = [];
    if (priceCents == null) unknown.push('price');
    if (shippingCents == null) unknown.push('shipping');
    if (taxCents == null) unknown.push('tax');
    var unit = null;
    var up = toCents(inp.unitPrice != null ? inp.unitPrice : inp.unit_price);
    var ul = clean(inp.unitLabel || inp.unit_label, 60);
    if (up != null && ul) unit = { cents: up, label: ul };
    else if (priceCents != null && inp.unitAmount != null && inp.perUnit != null && ul) {
      var amount = Number(inp.unitAmount), per = Number(inp.perUnit);
      if (isFinite(amount) && amount > 0 && isFinite(per) && per > 0) {
        unit = { cents: Math.round(priceCents * per / amount), label: 'per ' + per + ' ' + ul };
      }
    }
    var totalCents = (priceCents != null && shippingCents != null && taxCents != null)
      ? priceCents + shippingCents + taxCents : null;
    var subtotalCents = (priceCents != null && shippingCents != null)
      ? priceCents + shippingCents : null;
    return { priceCents: priceCents, shippingCents: shippingCents, taxCents: taxCents, totalCents: totalCents, subtotalCents: subtotalCents, unknown: unknown, unit: unit };
  }
  function totalSummary(inp) {
    inp = inp || {};
    var cur = currencyOf(inp);
    var t = computeTotal(inp);
    var unitLine = t.unit ? ' That\'s ' + formatPrice(t.unit.cents / 100, cur) + ' ' + t.unit.label + '.' : '';
    if (t.priceCents == null) {
      return "I don't have a price for this one, so I can't work out the total." + unitLine;
    }
    var price = formatPrice(t.priceCents / 100, cur);
    if (t.shippingCents == null) {
      var s = "That's " + price + ", plus shipping — the store doesn't say how much shipping is, so I can't give you the exact total yet.";
      if (t.taxCents != null) s += ' Tax is ' + formatPrice(t.taxCents / 100, cur) + ' on top of that.';
      return s + unitLine;
    }
    var shipPart = t.shippingCents === 0 ? 'with free shipping' : 'plus ' + formatPrice(t.shippingCents / 100, cur) + ' shipping';
    if (t.taxCents == null) {
      return price + ' ' + shipPart + ' is ' + formatPrice(t.subtotalCents / 100, cur) + ' before tax. Tax isn\'t stated, so the final total may be a bit more.' + unitLine;
    }
    var taxPart = t.taxCents === 0 ? '' : ' plus ' + formatPrice(t.taxCents / 100, cur) + ' tax';
    return price + ' ' + shipPart + taxPart + ' is ' + formatPrice(t.totalCents / 100, cur) + ' in total.' + unitLine;
  }

  // ---- 5. Spoken reorder / "buy again" — wrapper, not a rebuild ----
  // All real reorder work lives in window.BAIN_REORDER (site/reorder.js).
  // This section only calls it when present, and says plainly when it
  // is not. Nothing here reads history or searches by itself.
  function REORDER() { return root.BAIN_REORDER || null; }
  function reorderAvailable() {
    var R = REORDER();
    return !!(R && typeof R.lastBought === 'function');
  }
  function reorderCandidates() {
    var R = REORDER();
    if (R && typeof R.reorderCandidates === 'function') {
      try { return R.reorderCandidates() || []; } catch (e) { return []; }
    }
    return [];
  }
  // The spoken line for the most recent matching past purchase, or a
  // plain "I don't see one" / "not available" line. Never invents a
  // past purchase: no match means it says so.
  function reorderLine(query) {
    var R = REORDER();
    if (!R) return REORDER_UNAVAILABLE;
    var entry = null;
    try { entry = typeof R.lastBought === 'function' ? R.lastBought(query) : null; } catch (e) { entry = null; }
    if (!entry) {
      if (typeof R.noHistorySentence === 'function') {
        try { return R.noHistorySentence(query); } catch (e) {}
      }
      return "I don't see a " + clean(query, 80) + " in what you've bought before.";
    }
    if (typeof R.speakReorder === 'function') {
      try { return R.speakReorder(entry); } catch (e) {}
    }
    return pastPurchaseLine({ title: entry.title || entry.name, price: entry.price, store: entry.store, currency: entry.currency });
  }
  // Hand a typed reorder command ("reorder my coffee") to the real
  // reorder module. Returns its result, or null when it isn't there.
  function reorderCommand(text) {
    var R = REORDER();
    if (R && typeof R.command === 'function') {
      try { return R.command(text); } catch (e) { return null; }
    }
    return null;
  }
  // One new pure helper: a spoken line for a past-purchase record
  // { title, price, store }. Built only from the record passed in.
  function pastPurchaseLine(rec) {
    if (!rec) return "I don't have a past purchase to read out.";
    var title = clean(rec.title || rec.name, 120) || 'your usual item';
    var parts = ['Your usual ' + title + ' — the same one as last time'];
    var price = parsePrice(rec.price);
    if (price != null) parts.push(formatPrice(price, currencyOf(rec)));
    var store = clean(rec.store, 60);
    var text = parts.join(', ') + (store ? ' at ' + store : '') + '. Want me to get it again?';
    return text;
  }

  // ---- 6. Visual translation on demand (3.2) ----
  // Only from words actually in the photo-description text (`looks`).
  // Anything not stated is left out, never guessed. On demand only —
  // this is never called by the main result line (speakProductWithReviews).
  var COLOURS = ['melange gray', 'melange grey', 'navy blue', 'light blue', 'dark blue', 'sky blue', 'forest green', 'olive green', 'hot pink', 'burnt orange', 'black', 'white', 'red', 'blue', 'green', 'yellow', 'orange', 'pink', 'purple', 'brown', 'grey', 'gray', 'beige', 'cream', 'ivory', 'navy', 'teal', 'burgundy', 'maroon', 'charcoal', 'silver', 'gold', 'khaki', 'lavender', 'coral', 'turquoise', 'magenta', 'lilac', 'mustard', 'rust'];
  var PATTERNS = { striped: ['striped', 'stripes'], checked: ['checked', 'checks', 'checkered'], plaid: ['plaid'], floral: ['floral'], 'polka dot': ['polka dot', 'polka-dot'], solid: ['solid'], plain: ['plain'], geometric: ['geometric'], 'animal print': ['animal print'], leopard: ['leopard'], camouflage: ['camouflage', 'camo'], herringbone: ['herringbone'], paisley: ['paisley'], 'tie-dye': ['tie-dye', 'tie dye'], 'colour-block': ['colour-block', 'color-block', 'colour block', 'color block'] };
  var MATERIALS = { cotton: ['cotton'], wool: ['wool'], leather: ['leather'], denim: ['denim'], silk: ['silk'], linen: ['linen'], polyester: ['polyester'], suede: ['suede'], velvet: ['velvet'], knit: ['knit', 'knitted'], canvas: ['canvas'], nylon: ['nylon'], cashmere: ['cashmere'], corduroy: ['corduroy'], fleece: ['fleece'], satin: ['satin'], chiffon: ['chiffon'], rubber: ['rubber'], plastic: ['plastic'], metal: ['metal'], wood: ['wood', 'wooden'], glass: ['glass'] };
  var FITS = { 'slim fit': ['slim fit', 'slim-fit'], 'loose fit': ['loose fit', 'loose-fit'], 'relaxed fit': ['relaxed fit', 'relaxed-fit'], 'regular fit': ['regular fit', 'regular-fit'], oversized: ['oversized'], fitted: ['fitted'], tailored: ['tailored'], skinny: ['skinny'], straight: ['straight'], bootcut: ['bootcut'], 'wide-leg': ['wide-leg', 'wide leg'], cropped: ['cropped'] };
  var FIT_NOUN = { 'slim fit': 'a slim fit', 'loose fit': 'a loose fit', 'relaxed fit': 'a relaxed fit', 'regular fit': 'a regular fit', oversized: 'an oversized fit', fitted: 'a close fit', tailored: 'a tailored fit', skinny: 'a skinny cut', straight: 'a straight cut', bootcut: 'a bootcut cut', 'wide-leg': 'a wide-leg cut', cropped: 'a cropped cut' };
  function escapeReg(s) { return String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); }
  // All matches of `word` in `text`, word-boundary, case-insensitive.
  function findWord(text, word) {
    var out = [], re = new RegExp('\\b' + escapeReg(word) + '\\b', 'gi'), m;
    while ((m = re.exec(text)) !== null) out.push({ word: word, index: m.index, end: m.index + m[0].length });
    return out;
  }
  function firstMatch(text, table) {
    // Earliest match in the text; longer variants win over shorter ones
    // that sit inside them ("navy blue" beats "navy").
    var all = [];
    Object.keys(table).forEach(function (key) {
      table[key].forEach(function (variant) {
        findWord(text, variant).forEach(function (hit) { all.push({ key: key, index: hit.index, end: hit.end }); });
      });
    });
    if (!all.length) return null;
    all.sort(function (a, b) { return a.index - b.index || (b.end - b.index) - (a.end - a.index); });
    return all[0].key;
  }
  function colourMatches(text) {
    var all = [];
    COLOURS.forEach(function (c) {
      findWord(text, c).forEach(function (hit) { all.push({ word: c, index: hit.index, end: hit.end }); });
    });
    all.sort(function (a, b) { return a.index - b.index || (b.end - b.index) - (a.end - a.index); });
    var kept = [];
    all.forEach(function (hit) {
      var inside = kept.some(function (k) { return hit.index >= k.index && hit.end <= k.end; });
      if (!inside) kept.push(hit);
    });
    var words = [];
    kept.forEach(function (hit) { if (words.indexOf(hit.word) < 0) words.push(hit.word); });
    return words.slice(0, 3);
  }
  function pairsSentence(text) {
    var parts = String(text).split(/(?<=[.!?])\s+/);
    if (parts.length === 1) parts = String(text).split(/[.]\s+/);
    for (var i = 0; i < parts.length; i++) {
      var s = clean(parts[i], 140);
      if (/pairs? (well )?with|goes? (well )?with|wear (it )?with|matches/i.test(s)) {
        return stripDot(s) + '.';
      }
    }
    return '';
  }
  function describeLook(input) {
    var text = '';
    if (typeof input === 'string') text = input;
    else if (input) text = input.looks || input.look || input.photo_description || input.image_description || input.description || input.alt_text || input.alt || '';
    text = clean(text, 600);
    if (!text) return NO_PHOTO_DESCRIPTION;
    // Attributes describe THIS item only: the "pairs with …" sentence
    // describes something else (e.g. "black boots"), so its words are
    // kept out of this item's colour / pattern / material / fit.
    var pairs = pairsSentence(text);
    var attrText = pairs ? text.replace(pairs, ' ').replace(/\s+/g, ' ').trim() : text;
    var colours = colourMatches(attrText);
    var pattern = firstMatch(attrText, PATTERNS);
    var material = firstMatch(attrText, MATERIALS);
    var fit = firstMatch(attrText, FITS);
    var bits = [];
    if (colours.length) bits.push(colours.join(' and '));
    if (pattern) bits.push(pattern);
    if (material) bits.push(material);
    var out = '';
    if (bits.length) {
      out = "It's " + bits.join(', ');
      if (fit) out += ', with ' + FIT_NOUN[fit];
      out += '.';
    } else if (fit) {
      out = 'It has ' + FIT_NOUN[fit] + '.';
    } else if (pairs) {
      out = pairs;
      return out;
    } else {
      // Words are there but none of the recognised attributes — read
      // the description itself, verbatim, rather than guessing.
      return 'The photo description says: ' + stripDot(text.slice(0, 200)) + '.';
    }
    if (pairs) out += ' ' + pairs;
    return out;
  }

  // ---- speaking (through BAIN_CONVO when it exists, else plain text) ----
  function speak(text) {
    var convo = root.BAIN_CONVO || null;
    if (convo && typeof convo.speak === 'function') {
      try { convo.speak(text); } catch (e) { /* fall through: text is still returned */ }
    }
    return text;
  }

  root.BAIN_SHOPASSIST = {
    speakProductWithReviews: speakProductWithReviews,
    speakListWithReviews: speakListWithReviews,
    reviewLine: reviewLine,
    ratingPhrase: ratingPhrase,
    reviewSummary: reviewSummary,
    popularityPhrase: popularityPhrase,
    choicePreview: choicePreview,
    isBroadQuery: isBroadQuery,
    CHOICES: CHOICES,
    doubleCheck: doubleCheck,
    totalSummary: totalSummary,
    computeTotal: computeTotal,
    reorderAvailable: reorderAvailable,
    reorderCandidates: reorderCandidates,
    reorderLine: reorderLine,
    reorderCommand: reorderCommand,
    pastPurchaseLine: pastPurchaseLine,
    describeLook: describeLook,
    speak: speak,
    formatPrice: formatPrice,
    parsePrice: parsePrice,
    MAX_RESULTS: MAX_RESULTS,
    REORDER_UNAVAILABLE: REORDER_UNAVAILABLE,
    NO_PHOTO_DESCRIPTION: NO_PHOTO_DESCRIPTION
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = root.BAIN_SHOPASSIST;
})(typeof window !== 'undefined' ? window : globalThis);
