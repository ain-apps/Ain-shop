/* AIN Shop — test 138, Rule 2 (one request, one understood intent): the pure,
   shared part of reading a request. ONE file for the server (mustmatch.js /
   _worker.js finalize), the live call (ai.js) and — ported line for line —
   Android (rules/RequestIntent.kt, checked by parity fixtures made by running
   THIS file: ain-shop-shared/tools/make-parity-fixtures.mjs).
   General rules only, never one item or one brand:
   - ageOf / audienceOf: who it is for — spelled and numeric ages ("five-year-old",
     "5 year old", "4yo", "18 months", "5T"), family words (son, daughter,
     grandson, granddaughter), kids / toddler / baby words, men / women words.
     An age of 13+ is a teen or adult, never a child. An age wins over a family
     word ("my 16 year old son" is not a child).
   - symbolAsked / stripSymbolWords: "with a kosher symbol", "OU symbol",
     "kosher gum", "hechsher", "certified kosher" — a REPORT of the symbol each
     listing shows, never a filter (Nati's rule). The symbol words are removed
     from the search words (Nati, Dec 27: "apply the rules" — decision 3), so
     "kosher" never narrows or widens the search.
   No network, no state, no storage. */
(function (root) {
  'use strict';

  var NUM = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12,
    thirteen: 13, fourteen: 14, fifteen: 15, sixteen: 16, seventeen: 17, eighteen: 18, nineteen: 19, twenty: 20 };
  var NUM_RX = '(\\d{1,2}|' + Object.keys(NUM).join('|') + ')';
  function num(w) { w = String(w || '').toLowerCase(); return /^\d+$/.test(w) ? parseInt(w, 10) : (NUM[w] || null); }
  function norm(t) { return ' ' + String(t || '').toLowerCase().replace(/[’`]/g, "'").replace(/[^a-z0-9'\s-]/g, ' ').replace(/\s+/g, ' ').trim() + ' '; }

  // years: "five-year-old", "5 year old", "5 yr old", "5-years-old", "5yo", "5 y/o", "age 5", "ages 4-6", "aged 5"
  var YEARS_RX = new RegExp('(?:^|[\\s-])' + NUM_RX + '[\\s-]*(?:years?|yrs?|y)[\\s-]*(?:old|o)(?=[\\s-]|$)|(?:^|\\s)' + NUM_RX + '\\s*yo(?=\\s|$)|(?:^|\\s)(?:age|ages|aged)\\s+' + NUM_RX + '(?=[\\s-]|$)', 'i');
  // months: "18 months old", "6-month-old", "18 month"
  var MONTHS_RX = new RegExp('(?:^|[\\s-])' + NUM_RX + '[\\s-]*(?:months?|mos?)(?:[\\s-]*old)?(?=[\\s-]|$)', 'i');
  // toddler / kids clothing sizes: "2T", "5T", "4t"
  var TSIZE_RX = /(?:^|\s)([1-6])t(?=\s|$)/i;
  var FAMILY_CHILD_RX = /\s(son|sons|daughter|daughters|grandson|grandsons|granddaughter|granddaughters|grandkids?|grandchild|grandchildren|stepson|stepdaughter|godson|goddaughter)\s/;
  var CHILD_RX = /\s(kids?|kid's|kiddos?|children|children's|child|child's|toddlers?|baby|babies|baby's|infants?|newborns?|preschool(?:er)?s?|little (?:boys?|girls?|ones?)|big (?:boys?|girls?)|boys?|boy's|girls?|girl's|youth|junior|juniors)\s/;
  var TEEN_RX = /\s(teens?|teenagers?|tweens?|teen's)\s/;
  var MEN_RX = /\s(men|mens|men's|man's|male|gentlemen|gents?|husband|dad|father|grandfather|grandpa|boyfriend|him)\s/;
  var WOMEN_RX = /\s(women|womens|women's|woman's|ladies|lady's|female|wife|mom|mother|grandmother|grandma|girlfriend|her)\s/;
  var GIRL_RX = /\s(daughters?|granddaughters?|stepdaughter|goddaughter|girls?|girl's|little girls?|big girls?)\s/;
  var BOY_RX = /\s(sons?|grandsons?|stepson|godson|boys?|boy's|little boys?|big boys?)\s/;

  function ageOf(text) {
    var t = norm(text), m, age = null, months = null;
    if ((m = YEARS_RX.exec(t))) age = num(m[1] || m[2] || m[3]);
    if (age == null && (m = MONTHS_RX.exec(t))) { months = num(m[1]); if (months != null) age = months >= 12 ? Math.floor(months / 12) : 0; }
    if (age == null && (m = TSIZE_RX.exec(t))) age = parseInt(m[1], 10);
    return age;
  }

  // Who the request is for. child/teen/men/women, girl/boy (soft), age (number or null).
  function audienceOf(text) {
    var t = norm(text);
    var age = ageOf(text);
    var out = { child: false, teen: false, men: false, women: false, girl: GIRL_RX.test(t), boy: BOY_RX.test(t), age: age };
    if (age != null) {
      if (age <= 12) out.child = true;
      else if (age <= 17) out.teen = true;
    } else {
      if (CHILD_RX.test(t) || FAMILY_CHILD_RX.test(t)) out.child = true;
      if (TEEN_RX.test(t)) { out.teen = true; out.child = false; }
    }
    // a family/kids word with "men"/"women" ("men's and boys'") stays a both-ways request: no hard audience
    if (!out.child && !out.teen) { out.men = MEN_RX.test(t); out.women = WOMEN_RX.test(t); }
    if (out.child || out.teen) { out.men = false; out.women = false; }
    return out;
  }

  // ---- symbol report (kosher certification marks) ----
  var MARKS = '(?:ou(?:-[dpm])?|ok|star[-\\s]?k|triangle\\s+k|kof[-\\s]?k|crc|badatz|chof[-\\s]?k|hechsh?er|heksher)';
  var SYMBOL_ASK_RX = new RegExp('\\b(?:kosher|hechsh?er|heksher)\\b|\\b' + MARKS + '\\s+(?:symbol|certified|certification|mark|label|sign|hechsh?er)\\b|\\b(?:symbol|certification|certified)\\b', 'i');
  // A mark said on its own: a distinctive mark anywhere ("Star-K gum", "OU-D cookies"), or any mark but the
  // everyday word "ok" after with / has / showing ("crackers with OU", "gum that has CRC").
  var MARK_ONLY_RX = new RegExp('\\b(?:star[-\\s]?k|kof[-\\s]?k|chof[-\\s]?k|ou-[dpm]|triangle\\s+k|badatz)\\b|\\b(?:with|has|have|having|showing|shows)\\s+(?:an?\\s+|the\\s+)?(?:ou(?:-[dpm])?|crc|star[-\\s]?k|kof[-\\s]?k|chof[-\\s]?k|triangle\\s+k|badatz)\\b', 'i');
  var MARK_STRIP_RX = new RegExp('\\s(?:(?:that\\s+)?(?:with|has|have|having|showing|shows)\\s+(?:an?\\s+|the\\s+)?)?(?:ou-[dpm]|star[-\\s]?k|kof[-\\s]?k|chof[-\\s]?k|triangle\\s+k|badatz)(?=\\s)|\\s(?:that\\s+)?(?:with|has|have|having|showing|shows)\\s+(?:an?\\s+|the\\s+)?(?:ou|crc)(?=\\s)', 'gi');
  function symbolAsked(text) {
    var t = String(text || '');
    if (!t.trim()) return false;
    if (MARK_ONLY_RX.test(t)) return true;
    if (!SYMBOL_ASK_RX.test(t)) return false;
    // "symbol" alone must be about certification: a bare "symbol" in a product name ("peace symbol necklace") is not
    if (!/\b(?:kosher|hechsh?er|heksher)\b/i.test(t) && !new RegExp('\\b' + MARKS + '\\b', 'i').test(t) && !/\bcertif(?:ied|ication)\b/i.test(t)) {
      return /\b(?:with|has|have|having|showing|shows|show)\s+(?:a|an|the|any)?\s*symbol\b|\bsymbol\s+on\s+(?:it|them|the)\b/i.test(t) && !/\b(?:necklace|pendant|tattoo|sticker|charm|ring|decal|print|shirt)\b/i.test(t);
    }
    return true;
  }
  // The search words with every symbol phrase removed ("gum with a kosher symbol" -> "gum").
  function stripSymbolWords(text) {
    var s = ' ' + String(text || '') + ' ';
    var rx = [
      new RegExp('\\s(?:that\\s+(?:has|have|shows?)|with|having|showing|which\\s+(?:has|have))\\s+(?:a|an|the|any|some)?\\s*(?:kosher\\s+)?(?:' + MARKS + '\\s+)?(?:kosher\\s+)?(?:symbol|symbols|certification|mark|label|sign|hechsh?er|heksher)s?(?:\\s+on\\s+(?:it|them))?(?=\\s)', 'gi'),
      new RegExp('\\s(?:that\\s+is|that\\s+are|which\\s+is|which\\s+are|is|are)?\\s*(?:certified\\s+kosher|kosher\\s+certified)(?=\\s)', 'gi'),
      new RegExp('\\s(?:kosher\\s+)?' + MARKS + '\\s+(?:symbol|symbols|certified|certification|mark|label|sign)(?=\\s)', 'gi'),
      new RegExp('\\s(?:kosher\\s+)?(?:symbol|symbols|certification)(?=\\s)', 'gi'),
      new RegExp('\\s(?:that\\s+is|that\\s+are|which\\s+is|which\\s+are)\\s+kosher(?=\\s)', 'gi'),
      /\s(?:kosher|hechsh?er|heksher)(?=\s)/gi,
      MARK_STRIP_RX,
    ];
    for (var i = 0; i < rx.length; i++) s = s.replace(rx[i], ' ');
    s = s.replace(/\s(?:with|that|which|and)\s*$/i, ' ').replace(/\s+/g, ' ').trim();
    return s || String(text || '').trim();
  }
  // The symbol line for one listing, from the listing text ONLY (title + notes + description).
  // Never a verdict: "shows OU" / "shows OU-D and Star-K" / "no symbol listed".
  function symbolLine(p) {
    var K = root.BAIN_KOSHER;
    if (!K || !p) return 'no symbol listed';
    var syms = [];
    try { syms = K.symbolsOf(p) || []; } catch (e) { syms = []; }
    if (!syms.length) return 'no symbol listed';
    return 'shows ' + (syms.length === 1 ? syms[0] : syms.slice(0, -1).join(', ') + ' and ' + syms[syms.length - 1]);
  }

  var api = { ageOf: ageOf, audienceOf: audienceOf, symbolAsked: symbolAsked, stripSymbolWords: stripSymbolWords, symbolLine: symbolLine };
  root.BAIN_REQINTENT = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
