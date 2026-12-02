/* AIN Shop: price limit by voice (v40, Nati Nov 30: "don't show me
   anything over fifty dollars").
   The person can set one maximum price that stays on for every search
   until they clear it ("no price limit"): "don't show me anything over
   fifty dollars" / "nothing over $50" / "only under fifty dollars".
   The limit is kept on this phone only (localStorage bain:maxPrice) and
   is never shared. app.js applies it to every search (unless that search
   already names its own budget, and never to background price-drop
   checks, which have their own target price). When a search finds nothing
   under the limit, she says so plainly instead of showing over-limit
   items or asking the empty-search question. Own module, same pattern as
   answers.js: ai.js reads the prompt section from here and calls
   set_price_limit; app.js calls cmd() for typed words. */
(function (root) {
  'use strict';
  var KEY = 'bain:maxPrice';   // JSON { amount, currency } or absent = no limit
  var mem = null;   // in-memory fallback when localStorage is not there (tests, private mode)

  function store() { try { return root.localStorage || null; } catch (e) { return null; } }
  function getLimit() {
    var ls = store(), raw = '';
    try { raw = ls ? (ls.getItem(KEY) || '') : (mem || ''); } catch (e) { raw = mem || ''; }
    if (!raw) return null;
    try { var o = JSON.parse(raw); if (o && typeof o.amount === 'number' && o.amount > 0) return { amount: o.amount, currency: o.currency || 'USD' }; } catch (e) {}
    return null;
  }
  function setLimit(amount, currency) {
    amount = Math.round(Number(amount) * 100) / 100;
    if (!(amount > 0) || amount > 1000000) return null;
    var v = { amount: amount, currency: currency || 'USD' }, ls = store();
    try { if (ls) ls.setItem(KEY, JSON.stringify(v)); else mem = JSON.stringify(v); } catch (e) { mem = JSON.stringify(v); }
    return v;
  }
  function clearLimit() {
    var ls = store();
    try { if (ls) ls.removeItem(KEY); else mem = ''; } catch (e) { mem = ''; }
    return true;
  }
  function display(limit) {
    if (!limit) return 'No price limit';
    var a = limit.amount;
    try { return new Intl.NumberFormat('en-US', { style: 'currency', currency: limit.currency || 'USD', maximumFractionDigits: a % 1 ? 2 : 0 }).format(a); } catch (e) { return '$' + a; }
  }
  // "fifty dollars" in words, for the spoken confirmation ("I won't show
  // anything over fifty dollars."). Dollars only; cents are said as numbers.
  var ONES = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve', 'thirteen', 'fourteen', 'fifteen', 'sixteen', 'seventeen', 'eighteen', 'nineteen'];
  var TENS = ['', '', 'twenty', 'thirty', 'forty', 'fifty', 'sixty', 'seventy', 'eighty', 'ninety'];
  function words(n) {
    n = Math.floor(n);
    if (n < 20) return ONES[n];
    if (n < 100) return TENS[Math.floor(n / 10)] + (n % 10 ? '-' + ONES[n % 10] : '');
    if (n < 1000) return ONES[Math.floor(n / 100)] + ' hundred' + (n % 100 ? ' and ' + words(n % 100) : '');
    if (n < 1000000) return words(Math.floor(n / 1000)) + ' thousand' + (n % 1000 ? ' ' + words(n % 1000) : '');
    return String(n);
  }
  function speakLimit(limit) {
    if (!limit) return '';
    var a = limit.amount, whole = Math.floor(a);
    return words(whole) + ' dollar' + (whole === 1 ? '' : 's') + (a % 1 ? ' and ' + Math.round((a % 1) * 100) + ' cents' : '');
  }

  // ---------- parsing an amount out of words ----------
  var NUMW = {};
  ONES.forEach(function (w, i) { NUMW[w] = i; });
  TENS.forEach(function (w, i) { if (w) NUMW[w] = i * 10; });
  NUMW['a'] = 1; NUMW['an'] = 1;
  // a run of number words ("fifty", "one hundred and twenty", "two thousand
  // five hundred") → a number, or null. "and" is skipped inside a run.
  function wordsToNum(ws) {
    var total = 0, cur = 0, any = false;
    for (var i = 0; i < ws.length; i++) {
      var w = ws[i];
      if (w === 'and') continue;
      if (w === 'hundred') { cur = (cur || 1) * 100; any = true; continue; }
      if (w === 'thousand') { total += (cur || 1) * 1000; cur = 0; any = true; continue; }
      if (NUMW[w] != null) { cur += NUMW[w]; any = true; continue; }
      return null;
    }
    if (!any) return null;
    return total + cur;
  }
  function norm(text) {
    var I = root.BAIN_INTENT;
    if (I && I.normalize) return I.normalize(text);
    return String(text || '').toLowerCase().replace(/[''']/g, "'").replace(/[^a-z0-9$.\u0590-\u05FF ]/g, ' ').replace(/\s+/g, ' ').trim();
  }
  // The amount in an utterance: "$50", "50 dollars", "fifty dollars",
  // "one hundred and twenty", "75 bucks". Digits win over words.
  function parseAmount(text) {
    var s = stripAmount(norm(text));
    return s.amount;
  }

  // ---------- the voice / typed command ----------
  // Phrases are written as norm() leaves them ("don't" -> "don t").
  var CLEAR_PHRASES = ['no price limit', 'remove the price limit', 'clear the price limit', 'forget the price limit', 'cancel the price limit', 'turn off the price limit', 'no limit', 'remove my price limit', 'take off the price limit'];
  var ASK_PHRASES = ['what s my price limit', 'what is my price limit', 'do i have a price limit', 'is there a price limit', 'price limit setting', 'what price limit', 'my price limit'];
  // Words that belong to the limit itself (not to a product): when the
  // amount and these are all that is left, the utterance IS a limit
  // command. When anything else is left ("shoes"), it is a search with a
  // budget ("find me shoes under fifty dollars") and must fall through to
  // the search — never set a standing limit by accident.
  var LIMIT_WORDS = { over: 1, above: 1, under: 1, below: 1, more: 1, than: 1, less: 1, up: 1, to: 1, no: 1, not: 1, price: 1, limit: 1, max: 1, maximum: 1, spending: 1, budget: 1, don: 1, t: 1, do: 1, never: 1, show: 1, me: 1, anything: 1, things: 1, items: 1, only: 1, please: 1, set: 1, a: 1, an: 1, the: 1, my: 1, is: 1, of: 1, for: 1, cap: 1, nothing: 1, none: 1 };
  // Words that actually SIGNAL a limit (a bare amount with none of these,
  // like just "fifty", is not a limit command — it may be an answer).
  var SIGNAL_WORDS = { over: 1, above: 1, under: 1, below: 1, more: 1, less: 1, up: 1, price: 1, limit: 1, max: 1, maximum: 1, nothing: 1, none: 1, only: 1, no: 1, not: 1, budget: 1, spending: 1, cap: 1 };
  // Remove the amount from the words (digits, or the longest run of number
  // words) and return { amount, rest }. rest = the words that are left.
  function stripAmount(t) {
    var m = t.match(/\$?\s*\d{1,7}(?:[.,]\d{1,2})?\s*(?:dollars?|bucks?|usd)?/g);
    if (m) {
      var last = m[m.length - 1], v = parseFloat((last.match(/(\d{1,7}(?:[.,]\d{1,2})?)/) || [])[1].replace(',', '.'));
      if (v > 0 && v <= 1000000) return { amount: v, rest: t.replace(last, ' ').replace(/\s+/g, ' ').trim() };
    }
    var ws = t.replace(/\$/g, ' ').replace(/dollars?|bucks?|usd/g, ' ').replace(/[^a-z ]/g, ' ').split(' ').filter(Boolean);
    var best = null;
    for (var start = 0; start < ws.length; start++) {
      // a lone "a" / "an" is an article, not an amount ("set a price limit
      // of fifty dollars" must give 50, not 1) — it only counts before
      // "hundred" / "thousand" ("a hundred" = 100).
      if ((ws[start] === 'a' || ws[start] === 'an') && ws[start + 1] !== 'hundred' && ws[start + 1] !== 'thousand') continue;
      var run = [];
      for (var j = start; j < ws.length && (NUMW[ws[j]] != null || ws[j] === 'and' || ws[j] === 'hundred' || ws[j] === 'thousand'); j++) run.push(ws[j]);
      if (run.length && (!best || run.length > best.run.length)) best = { start: start, run: run };
    }
    if (best) {
      var n = wordsToNum(best.run);
      if (n != null && n > 0 && n <= 1000000) {
        var rest = ws.slice(0, best.start).concat(ws.slice(best.start + best.run.length)).join(' ');
        return { amount: n, rest: rest };
      }
    }
    return { amount: null, rest: t };
  }
  function match(text) {
    var t = norm(text); if (!t || t.length > 80) return null;
    var u = t.replace(/^please /, '').replace(/ please$/, '').trim() || t;
    if (CLEAR_PHRASES.indexOf(u) >= 0) return { action: 'clear' };
    if (ASK_PHRASES.indexOf(u) >= 0) return { action: 'ask' };
    if (/\bprice limit\b/.test(u) && !/\b(find|search|buy|show|get|look|order)\b/.test(u)) {
      var sa = stripAmount(u);
      if (sa.amount != null) return { action: 'set', amount: sa.amount };
      return { action: 'ask' };   // "what is the price limit" without an amount
    }
    // a limit command is ONLY an amount plus limit words — anything else
    // left over means it names a product, so it is a search, not a limit.
    // And a bare amount with no limit signal ("fifty" on its own) is not
    // a limit either — it may be an answer to a question.
    var s = stripAmount(u);
    if (s.amount == null) return null;
    var allWs = u.split(' ').filter(Boolean);
    var hasSignal = allWs.some(function (w) { return SIGNAL_WORDS[w]; });
    if (!hasSignal) return null;
    var left = s.rest.split(' ').filter(function (w) { return w && !LIMIT_WORDS[w]; });
    if (left.length) return null;
    return { action: 'set', amount: s.amount };
  }
  function cmd(text) {
    var r = match(text); if (!r) return null;
    if (r.action === 'clear') { clearLimit(); return { cmd: 'clear', msg: 'Price limit removed. I will show everything again.' }; }
    if (r.action === 'ask') { var l = getLimit(); return { cmd: 'ask', limit: l, msg: l ? 'Your price limit is ' + display(l) + '. I will not show anything over that.' : 'You have no price limit set.' }; }
    var set = setLimit(r.amount);
    if (!set) return null;
    return { cmd: 'set', limit: set, msg: "I won't show anything over " + speakLimit(set) + '.' };
  }

  // ---------- applying it to a search ----------
  // A search's own budget wins; otherwise the saved limit applies. raw =
  // a background check (price drops): its own target price rules, never
  // the saved limit. Returns true when the limit was applied.
  function applyToArgs(args, raw) {
    if (raw) return false;
    if (!args || args.max_price != null) return false;
    var l = getLimit(); if (!l) return false;
    args.max_price = l.amount;
    return true;
  }
  // A search that found nothing while the limit was on: say why, instead
  // of showing over-limit items or asking the empty-search question.
  function emptyNote() {
    var l = getLimit(); if (!l) return null;
    return 'Nothing under ' + speakLimit(l) + '. Everything I found costs more. Say "no price limit" to see them all.';
  }

  // ---------- the setting in the Settings dialog (English + Hebrew; other languages show English) ----------
  var TEXTS = {
    en: { h: 'Price limit', hint: 'Never show anything over this price. Set it by voice: "don\'t show me anything over fifty dollars".', clear: 'No price limit', set: 'Limit: ' },
    he: { h: 'מגבלת מחיר', hint: 'לא להציג שום דבר מעל המחיר הזה. אפשר לקבוע בקול: "אל תציג שום דבר מעל חמישים דולר".', clear: 'בלי מגבלת מחיר', set: 'מגבלה: ' }
  };
  function lang() {
    var d = root.document, l = '';
    try {
      var dlg = d && d.getElementById('langDlg'); if (dlg) l = dlg.getAttribute('lang') || '';
      if (!l && d && d.documentElement) l = d.documentElement.getAttribute('lang') || '';
    } catch (e) {}
    return String(l || 'en').slice(0, 2) === 'he' ? 'he' : 'en';
  }
  function texts() {
    var doc = root.document; if (!doc) return;
    var sec = doc.getElementById('priceSec'); if (!sec) return;
    var tx = TEXTS[lang()], l = getLimit();
    var h = doc.getElementById('priceH'); if (h) h.textContent = tx.h;
    var hint = doc.getElementById('priceHint'); if (hint) hint.textContent = tx.hint;
    var cur = doc.getElementById('priceCur'); if (cur) cur.textContent = l ? tx.set + display(l) : tx.clear;
    var b = doc.getElementById('priceClear'); if (b) { b.textContent = tx.clear; b.disabled = !l; }
  }
  function bindSettings() {
    var doc = root.document; if (!doc) return;
    var sec = doc.getElementById('priceSec'); if (!sec) return;
    var b = doc.getElementById('priceClear');
    if (b) b.addEventListener('click', function (e) {
      e.stopPropagation();
      clearLimit(); texts();
      try { var A = root.BAIN_APP; if (A && A.announce) A.announce('Price limit removed. I will show everything again.'); } catch (err) {}
    });
    texts();
    // The dialog is re-labelled when it opens or the language changes: refresh ours too.
    var dlg = doc.getElementById('langDlg');
    if (dlg && root.MutationObserver) {
      var o2 = new root.MutationObserver(function () { texts(); });
      try { o2.observe(dlg, { attributes: true, attributeFilter: ['open', 'lang'] }); } catch (e) {}
    }
    if (doc.documentElement && root.MutationObserver) {
      var o3 = new root.MutationObserver(function () { texts(); });
      try { o3.observe(doc.documentElement, { attributes: true, attributeFilter: ['lang'] }); } catch (e) {}
    }
  }

  var RULE = 'PRICE LIMIT (v40): when the person sets a price limit by voice ("don\'t show me anything over fifty dollars", "nothing over $50", "only under fifty dollars"), call set_price_limit with max_price as a number and then say the limit back in their language ("I won\'t show anything over fifty dollars."). The limit stays on for EVERY search after that, until they say "no price limit" (call set_price_limit with max_price null, or 0) — the app applies it by itself, so do NOT pass max_price on later searches unless they name a different budget for that one search. "What\'s my price limit" = set_price_limit with no max_price: the tool answers with the saved limit. When a search returns found 0 and the result says price_limited, do NOT ask the empty-search question and do NOT show over-limit items: say the limit_note in the result exactly, in the person\'s language, and offer to remove the limit.';
  function promptSection() { return RULE; }

  var api = { getLimit: getLimit, setLimit: setLimit, clearLimit: clearLimit, display: display, speakLimit: speakLimit, words: words, parseAmount: parseAmount, stripAmount: stripAmount, match: match, cmd: cmd, applyToArgs: applyToArgs, emptyNote: emptyNote, promptSection: promptSection, _texts: texts, _bind: bindSettings };
  root.BAIN_PRICELIMIT = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;

  // Browser: bind the Settings row. Node (tests): the test drives the API directly.
  if (typeof root.document !== 'undefined') {
    if (root.document.readyState === 'loading') root.document.addEventListener('DOMContentLoaded', bindSettings);
    else bindSettings();
  }
})(typeof window !== 'undefined' ? window : globalThis);
