/* AIN Shop — honest price freshness (Phase 3, Dec 21, 2026).
   One rule, used by the server's spoken line (turnvoice.js) and the
   phone's own fallback line (pricespeech.js, turntalk.js): a price is
   spoken as the current price ONLY when it was read live on the store
   page / store data a short time ago. Every other price says what it
   is, in a few words, so a stale or unconfirmed price is never spoken
   as current:

     live         checked on the store page / store data <= 15 min ago -> "$12.99"
     aged         checked, but longer ago                                -> "$12.99 as of 2 hours ago"
     memory       remembered from an earlier search, not re-checked       -> "last seen at $12.99"
     unconfirmed  from a web search snippet or the feed file, not checked -> "about $12.99, not confirmed"
     none         no price                                                -> "price not listed"
     legacy       no source tag at all (old callers, tests)                -> "$12.99" (unchanged behaviour)

   Every product the server sends carries price_source (enrich() and the
   normaliser default it to 'search'), so "legacy" only covers old phone
   data and unit tests. Pure functions, no storage, no network. Works as
   a plain <script> (window.BAIN_FRESHNESS), as a side-effect ES import
   (globalThis.BAIN_FRESHNESS, the cheaproute.js pattern) and via require. */
(function (root) {
  'use strict';
  var LIVE_MS = 15 * 60 * 1000;   // a re-check older than this is not "current" any more
  var LIVE_SOURCES = { store_page: 1, store_api: 1, live_recheck: 1 };
  var UNCONFIRMED_SOURCES = { search: 1, web: 1, index: 1, feed: 1 };

  function num(v) {
    if (v == null || v === '') return null;
    var n = typeof v === 'number' ? v : parseFloat(String(v).replace(/[^0-9.]/g, ''));
    return isFinite(n) && n > 0 ? n : null;
  }
  function checkedAt(p) { var t = Number(p && (p.checked_at || p.price_checked_at)); return isFinite(t) && t > 0 ? t : 0; }

  // -> 'live' | 'aged' | 'memory' | 'unconfirmed' | 'none' | 'legacy'
  function classify(p, now) {
    if (!p) return 'none';
    if (num(p.price) == null && num(p.price_text) == null) return 'none';
    var src = String(p.price_source == null ? '' : p.price_source).trim();
    if (!src) return 'legacy';
    var t = now || Date.now();
    if (LIVE_SOURCES[src]) {
      var at = checkedAt(p);
      if (!at) return 'unconfirmed';            // says "checked" but carries no time: never spoken as current
      return (t - at) <= LIVE_MS ? 'live' : 'aged';
    }
    if (/read just now/i.test(src)) return 'live';   // checkout's own "store page, read just now"
    if (src === 'memory') return 'memory';
    if (UNCONFIRMED_SOURCES[src]) return 'unconfirmed';
    return 'unconfirmed';                       // an unknown tag is never trusted as current
  }

  function ago(ms) {
    var m = Math.round(ms / 60000);
    if (m < 60) return m <= 1 ? 'a minute ago' : m + ' minutes ago';
    var h = Math.round(m / 60);
    if (h < 24) return h === 1 ? 'an hour ago' : h + ' hours ago';
    var d = Math.round(h / 24);
    return d === 1 ? 'yesterday' : d + ' days ago';
  }

  // priceText: the price as the caller already formats it ("$12.99").
  function label(p, priceText, now) {
    var k = classify(p, now);
    var pt = String(priceText || '').trim();
    if (k === 'none' || !pt) return 'price not listed';
    if (k === 'live' || k === 'legacy') return pt;
    if (k === 'aged') return pt + ' as of ' + ago((now || Date.now()) - checkedAt(p));
    if (k === 'memory') return 'last seen at ' + pt;
    return 'about ' + pt + ', not confirmed';
  }

  // A sentence for the screen / help: what the label words mean.
  var EXPLAIN = 'A plain price was checked on the store page in the last 15 minutes. "As of" means it was checked longer ago. "Last seen" means it is remembered from an earlier search. "Not confirmed" means it comes from a web search and was not checked on the store page. The store\'s own page is always final.';

  var api = { classify: classify, label: label, ago: ago, LIVE_MS: LIVE_MS, EXPLAIN: EXPLAIN };
  root.BAIN_FRESHNESS = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
