// AIN Shop — kosher symbol reader (Dec 8, Job 5 item 9). REPORTS ONLY.
// When the shopper asks about kosher for a product, the app answers with
// the certification symbol(s) the listing actually shows — "It has an OU
// symbol", "It has a Triangle K" — and NOTHING more about kosher status.
// It NEVER says "this is kosher" or "this is not kosher". It NEVER
// filters, hides or ranks products by kosher status, and there is no
// kosher-only preference anywhere. The symbol comes ONLY from what the
// store listing / product page shows (title, notes, or the labels the
// barcode path already reads). NEVER invent or guess a symbol: a brand
// or a food type is not a symbol. If no symbol is listed, it says so
// plainly. Own module, same pattern as returntop.js: pure functions
// plus one command matcher; the turn path (buywalk.js) resolves which
// product is meant and speaks the answer.
(function (root) {
  'use strict';

  // Known certification marks. Each has a text pattern for listings and
  // a label pattern for structured label lists (barcode path). "OK" is
  // the careful one: bare "ok" is an ordinary English word, so in free
  // text it only counts next to "kosher" or "certified", while a label
  // entry that IS "OK" counts on its own.
  var SYMBOLS = [
    { name: 'OU', textRe: /\bOU(?:-[DPM])?\b/i, labelRe: /\bOU(?:-[DPM])?\b/i,
      form: function (m) { return String(m[0]).toUpperCase(); } },
    { name: 'Star-K', textRe: /star[-\s]?k/i, labelRe: /star[-\s]?k/i },
    { name: 'Triangle K', textRe: /triangle\s+k/i, labelRe: /triangle\s+k/i },
    { name: 'Kof-K', textRe: /kof[-\s]?k/i, labelRe: /kof[-\s]?k/i },
    { name: 'CRC', textRe: /\bCRC\b|\bcRc\b/, labelRe: /\bCRC\b|\bcRc\b/i },
    { name: 'Badatz', textRe: /badatz/i, labelRe: /badatz/i },
    { name: 'OK', textRe: /\bOK\s+kosher\b|\bkosher\s+OK\b|\bOK\s+certified\b|\bcertified\s+OK\b/i,
      labelRe: /^\s*OK\s*$/i, labelRe2: /ok[\s-]?kosher|kosher[\s-]?ok/i },
  ];

  function norm(s) {
    return String(s == null ? '' : s).toLowerCase().replace(/[’‘]/g, "'").replace(/[^a-z0-9\s'-]/g, ' ').replace(/\s+/g, ' ').trim();
  }
  function article(name) { return /^(OU|OK)\b/.test(name) ? 'an' : 'a'; }

  // The symbols the listing actually shows for this product, in
  // canonical order. Reads the structured labels first (barcode path),
  // then the listing text (title, short name, notes, description).
  // A symbol is reported only when its pattern matches what is there.
  function symbolsOf(p) {
    if (!p || typeof p !== 'object') return [];
    var labels = Array.isArray(p.labels) ? p.labels : [];
    var text = [p.title, p.short_name, p.notes, p.description].filter(function (x) { return x; }).join(' ');
    var found = [];
    SYMBOLS.forEach(function (s) {
      var hit = null;
      labels.forEach(function (l) {
        if (hit) return;
        var m = s.labelRe.exec(String(l));
        if (m) hit = s.form ? s.form(m) : s.name;
        else if (s.labelRe2 && s.labelRe2.test(String(l))) hit = s.name;
      });
      if (!hit) {
        var m2 = s.textRe.exec(text);
        if (m2) hit = s.form ? s.form(m2) : s.name;
      }
      if (hit && found.indexOf(hit) < 0) found.push(hit);
    });
    return found;
  }

  function findSymbol(name) {
    var n = norm(name).replace(/[-\s]+/g, ' ').trim();
    var map = { 'ou': 'OU', 'ok': 'OK', 'star k': 'Star-K', 'triangle k': 'Triangle K', 'kof k': 'Kof-K', 'crc': 'CRC', 'badatz': 'Badatz' };
    var want = map[n];
    if (!want) return null;
    for (var i = 0; i < SYMBOLS.length; i++) if (SYMBOLS[i].name === want) return SYMBOLS[i];
    return null;
  }

  // The spoken answer for one product. asked = a symbol name ("OU") when
  // the question names one, or null for the general question. NEVER a
  // kosher verdict: "It has an OU symbol" is a report about the listing;
  // "I don't see a kosher symbol listed" is a report that the listing
  // shows none. Neither says whether the product is kosher.
  function answerFor(p, asked) {
    var syms = symbolsOf(p);
    if (asked) {
      var s = findSymbol(asked);
      if (!s) return 'I can check for OU, OK, Star-K, Triangle K, CRC, Badatz or Kof-K — which one do you mean?';
      if (syms.indexOf(s.name) !== -1) return 'Yes — it shows ' + article(s.name) + ' ' + s.name + ' symbol.';
      return 'No — I don\'t see ' + article(s.name) + ' ' + s.name + ' symbol listed for this one.';
    }
    if (!syms.length) return 'I don\'t see a kosher symbol listed for this one.';
    if (syms.length === 1) return 'It has ' + article(syms[0]) + ' ' + syms[0] + ' symbol.';
    return 'It has ' + syms.slice(0, -1).join(', ') + ' and ' + syms[syms.length - 1] + ' symbols.';
  }

  // The question shapes, matched against the WHOLE sentence (like
  // vcmd.match): "is this kosher?", "is it kosher?", "what kosher symbol
  // does it have?", "what symbol does the olive oil have?", "is it OU?",
  // "does it have an OU symbol?". Returns { asked, words } — asked is a
  // symbol name or null, words are a named product's words or null —
  // or null when the sentence is not a kosher-symbol question.
  function command(text) {
    var t = norm(text);
    if (!t) return null;
    var m;
    m = /^(?:is|does)\s+(?:this|that|it)\s+(?:have\s+)?(?:an?\s+)?(ou|ok|star[-\s]?k|triangle\s+k|crc|badatz|kof[-\s]?k)(?:\s+symbol)?\s*$/.exec(t);
    if (m) return { asked: m[1].replace(/[-\s]+/g, ' ').trim(), words: null };
    m = /^(?:is|does)\s+(?:this|that|it)\s+have\s+(?:an?\s+)?(ou|ok|star[-\s]?k|triangle\s+k|crc|badatz|kof[-\s]?k)\s+symbol\s*$/.exec(t);
    if (m) return { asked: m[1].replace(/[-\s]+/g, ' ').trim(), words: null };
    m = /^what\s+(?:kosher\s+)?symbol\s+does\s+(?:the\s+)?(.+?)\s+have\s*$/.exec(t);
    if (m) { var w = m[1].trim(); return { asked: null, words: /^(this|that|it)$/.test(w) ? null : w }; }
    if (/^(?:is|does)\s+(?:this|that|it)\s+kosher\s*$/.test(t)) return { asked: null, words: null };
    if (/^what\s+kosher\s+symbol/.test(t)) return { asked: null, words: null };
    if (/^what\s+symbol\s+does\s+(?:this|that|it)\s+have\s*$/.test(t)) return { asked: null, words: null };
    return null;
  }

  var api = { symbolsOf: symbolsOf, answerFor: answerFor, command: command, names: SYMBOLS.map(function (s) { return s.name; }) };
  root.BAIN_KOSHER = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
