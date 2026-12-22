/* AIN Shop — read reviews aloud (v36).
   "What do buyers say about this?" — a short spoken summary of the good and the bad, from the written reviews the
   store itself publishes in its product data (the worker reads up to 6 into details.reviews_text). Only real reviews
   are ever read: if the store shows a star rating and a count but no written reviews could be read, the app says so
   instead of inventing any. Some stores never let their pages be read (Amazon, eBay, Best Buy and the other NO_FETCH
   stores), so for those only the rating and the count are ever known.
   window.BAIN_REVIEWS */
(function (root) {
  'use strict';
  var APP = function () { return root.BAIN_APP; };
  function clip(s, n) { s = String(s == null ? '' : s).replace(/\s+/g, ' ').trim(); return s.length > n ? s.slice(0, n - 1) + '…' : s; }
  // split written reviews into good (>=4 stars) / bad (<=2) / mixed (3 or no stars) — pure, unit-tested
  function split(list) {
    var good = [], bad = [], mixed = [];
    (Array.isArray(list) ? list : []).forEach(function (r) {
      if (!r || !r.text) return;
      var t = clip(r.text, 160);
      if (r.rating != null && r.rating >= 4) good.push(t);
      else if (r.rating != null && r.rating <= 2) bad.push(t);
      else mixed.push(t);
    });
    return { good: good, bad: bad, mixed: mixed };
  }
  // one spoken paragraph from a details object {rating, reviews, reviews_text} — never invents a review
  function describe(d) {
    d = d || {};
    var rating = (d.rating != null && isFinite(d.rating)) ? d.rating : null;
    var count = (d.reviews != null && isFinite(d.reviews)) ? d.reviews : null;
    var parts = split(d.reviews_text);
    var head = rating != null ? 'Buyers rate it ' + rating + ' out of 5' + (count != null ? ' from ' + count + ' reviews' : '') + '.' : (count != null ? 'The store shows ' + count + ' reviews, with no average rating.' : '');
    if (!parts.good.length && !parts.bad.length && !parts.mixed.length) {
      if (rating != null || count != null) return { has_text: false, rating: rating, count: count, text: head + ' I could not read the written reviews for this one, so I cannot tell you what buyers actually said.' };
      return { has_text: false, rating: null, count: null, text: 'I could not find any reviews for this one.' };
    }
    var out = head;
    if (parts.good.length) out += ' The good: ' + parts.good.slice(0, 3).join(' — ');
    if (parts.bad.length) out += ' The bad: ' + parts.bad.slice(0, 3).join(' — ');
    if (!parts.good.length && !parts.bad.length && parts.mixed.length) out += ' What buyers said: ' + parts.mixed.slice(0, 3).join(' — ');
    return { has_text: true, rating: rating, count: count, good: parts.good.slice(0, 3), bad: parts.bad.slice(0, 3), text: out };
  }
  // Build 130: a TWO-sentence spoken summary, only from real review data
  // already in the product data (the search listing's rating / count /
  // reviews_text, or the store page details). Sentence 1 = the real rating
  // and count (or how many written reviews were read); sentence 2 = a
  // buyer's own words, quoted (first sentence of a real review), never a
  // paraphrase that could invent anything. No review data at all = one
  // plain sentence: no reviews yet. Rating but no readable text = says so.
  function firstSentence(s) {
    var t = String(s == null ? '' : s).replace(/\s+/g, ' ').replace(/["“”]/g, '').trim();
    var m = /^(.+?[a-z0-9)])[.!?](\s|$)/i.exec(t); if (m) t = m[1];
    t = t.replace(/[.!?;:,\s]+$/, '');
    return t.length > 90 ? t.slice(0, 89).replace(/\s+\S*$/, '') + '…' : t;
  }
  function num(v) { var n = (typeof v === 'number') ? v : parseFloat(v); return isFinite(n) ? n : null; }
  // review data straight from a search result (no network): {rating, reviews, reviews_text}
  function fromProduct(p) {
    if (!p) return null;
    var count = num(p.review_count != null ? p.review_count : (typeof p.reviews === 'number' || /^\d+$/.test(String(p.reviews || '')) ? p.reviews : null));
    var texts = Array.isArray(p.reviews_text) ? p.reviews_text : (Array.isArray(p.reviews) ? p.reviews : null);
    var d = { rating: num(p.rating), reviews: count, reviews_text: texts || [] };
    return (d.rating != null || d.reviews != null || d.reviews_text.length) ? d : null;
  }
  function twoSentences(d) {
    d = d || {};
    var rating = num(d.rating), count = num(d.reviews);
    if (rating != null && (rating <= 0 || rating > 5)) rating = null;
    var parts = split(d.reviews_text);
    var nTexts = parts.good.length + parts.bad.length + parts.mixed.length;
    var head = rating != null ? 'Buyers rate it ' + rating + ' out of 5' + (count != null ? ' from ' + count + (count === 1 ? ' review' : ' reviews') : '') + '.'
      : (count != null && count > 0 ? 'The store shows ' + count + (count === 1 ? ' review' : ' reviews') + ', with no average rating.' : '');
    if (!nTexts) {
      if (!head) return { has: false, text: 'There are no reviews for this one yet.' };
      return { has: false, text: head + ' I can\'t read what the buyers wrote, so that is all I can honestly tell you.' };
    }
    if (!head) head = 'I read ' + nTexts + ' written ' + (nTexts === 1 ? 'review' : 'reviews') + ' from the store.';
    var g = parts.good[0] && firstSentence(parts.good[0]), b = parts.bad[0] && firstSentence(parts.bad[0]), m = parts.mixed[0] && firstSentence(parts.mixed[0]);
    var second;
    if (g && b) second = 'One buyer liked it: "' + g + '", and one complained: "' + b + '".';
    else if (g) second = 'One buyer said: "' + g + '".';
    else if (b) second = 'One buyer complained: "' + b + '".';
    else second = 'One buyer said: "' + m + '".';
    return { has: true, text: head + ' ' + second };
  }
  // the AI's "what do buyers say about this?" — details for result n (1-based), or the current item
  function summaryFor(n) {
    var A = APP(); if (!A || !A.details) return Promise.resolve({ error: 'details not available' });
    var i = (typeof n === 'number' && n >= 1) ? n - 1 : (A.S && A.S.chosen >= 0 ? A.S.chosen : 0);
    var own = fromProduct(A.S && A.S.results && A.S.results[i]);
    return Promise.resolve(A.details(i)).then(function (d) {
      if (!d && !own) return { error: 'no product details yet' };
      var dd = d || own;
      if (own && d && !(d.reviews_text && d.reviews_text.length) && own.reviews_text.length) dd = Object.assign({}, d, { reviews_text: own.reviews_text });
      var out = describe(dd);
      out.two_sentences = twoSentences(dd).text;   // build 130: say exactly this (two sentences, real reviews only)
      return out;
    }).catch(function () { return own ? Object.assign(describe(own), { two_sentences: twoSentences(own).text }) : { error: 'could not read the reviews just now' }; });
  }
  function forAI() { return 'Reviews: "what do buyers say about this?" — a short spoken summary of the good and the bad, only from reviews the store itself published; say plainly when only the rating and count are known.'; }
  root.BAIN_REVIEWS = { split: split, describe: describe, summaryFor: summaryFor, forAI: forAI, twoSentences: twoSentences, fromProduct: fromProduct, firstSentence: firstSentence };
  if (typeof module !== 'undefined' && module.exports) module.exports = root.BAIN_REVIEWS;
})(typeof window !== 'undefined' ? window : globalThis);
