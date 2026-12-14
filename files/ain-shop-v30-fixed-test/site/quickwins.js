/* AIN Shop — quick wins from the missed-ideas research, sections 5.1 / 5.4 / 5.5 / 5.7 (TEST COPY ONLY).
   Four small, pure helpers for the spoken top-3 flow. Nothing here
   searches, stores, or sends anything, and nothing is wired in yet —
   the coordinator wires it into ai.js / app.js later (see the wiring
   snippet in the delivery report).

   WHAT PRICE HISTORY EXISTS TODAY (checked 2026-12-03, read-only):
   - site/history.js ("Buy again") stores ONE price per item: the
     latest price seen (e.price), plus first/last picked dates. It is
     NOT a price series — one point can never make a verdict.
   - site/watchlist.js stores TWO points per watch: first_price and
     last_price. Two points are enough for a verdict (see below), but
     only for watched items, and only once a re-check has run.
   So priceVerdict() takes the series as an argument: an array of
   {price, date} the app actually recorded (for example, accumulated
   from repeated watchlist checks). It NEVER invents a past price.
   With fewer than 2 recorded prices it returns null — no verdict is
   spoken. The caller must build the series first; this module does
   not invent one from a single stored price.

   LANGUAGE: detectLanguage() only GUESSES when the user has NOT set
   a language. An explicit user language setting always wins: pass it
   as the third argument and the function returns it untouched
   (source 'explicit', confidence 1). The detector never overrides
   it, and on low confidence it returns null so the caller keeps the
   current language instead of guessing wrong.

   SOUNDS: there is NO site/beeps.js in this test copy (checked
   2026-12-03: beeps live only inside barcode.js and ai.js, and no
   window.BAIN_BEEPS exists). resultEarcon() therefore tries
   window.BAIN_BEEPS first when a later module provides it, then a
   short WebAudio oscillator, and otherwise returns false — it never
   throws and never invents a sound. earconSpec() is the pure,
   testable part: {freq, ms} per result number.

   Speaking goes through window.BAIN_CONVO.speak(text) when it
   exists, exactly like site/pricespeech.js; otherwise the plain
   text is returned so the caller can say it another way. */
(function (root) {
  'use strict';

  // The app's language codes (site/i18n.js has 50 blocks; the mission
  // brief says 54 — the caller may pass its own list, this is only
  // the default). detectLanguage() only ever returns a code from the
  // list it is given.
  var LANGUAGES = ['en', 'he', 'yi', 'ar', 'es', 'fr', 'de', 'ru', 'pt', 'it', 'nl', 'pl', 'uk', 'cs', 'sk', 'hu', 'ro', 'bg', 'el', 'tr', 'fa', 'ur', 'hi', 'bn', 'pa', 'ta', 'te', 'mr', 'gu', 'zh-CN', 'zh-TW', 'ja', 'ko', 'vi', 'th', 'id', 'ms', 'tl', 'sw', 'am', 'sv', 'nb', 'da', 'fi', 'hr', 'sr', 'sl', 'lt', 'lv', 'et'];

  var DAY = 24 * 60 * 60 * 1000;

  function C() { return root.BAIN_CONVO || null; }

  function clean(s, max) {
    var t = String(s == null ? '' : s).replace(/\s+/g, ' ').trim();
    return max ? t.slice(0, max) : t;
  }

  // A real price is a finite number greater than zero. Same rule as
  // pricespeech.js: 0, negative, NaN or non-numeric is NOT a price.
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

  // The old / sale price printed on the listing itself (a price
  // actually seen on the page, never invented). Only a price HIGHER
  // than the current one counts as a "was" price.
  function oldPrice(p) {
    if (!p) return null;
    var cands = [p.was_price, p.old_price, p.list_price, p.compare_at_price];
    for (var i = 0; i < cands.length; i++) {
      var n = parsePrice(cands[i]);
      if (n != null && n > 0) return n;
    }
    return null;
  }

  function toTime(v) {
    if (v == null || v === '') return null;
    if (typeof v === 'number' && isFinite(v)) return v;
    var t = Date.parse(String(v));
    return isFinite(t) ? t : null;
  }

  function samePrice(a, b) { return a != null && b != null && Math.abs(a - b) < 0.01; }

  // ---------------- 1. instant price verdict ----------------
  // priceVerdict(product, history, opts)
  //   product: {price, was_price?, currency?} — today's price.
  //   history: [{price, date}] — prices the app ACTUALLY recorded
  //     for this same item, earliest first or any order; date is an
  //     ISO string or a millisecond timestamp.
  //   opts: {now?} — "today" as ISO string / ms (defaults to the
  //     latest recorded date, so fixed test dates work).
  // Returns one spoken line, or null when there is no honest verdict:
  //   - fewer than 2 recorded prices -> null
  //   - "21% off — was $69.99." (a was-price printed on the listing)
  //   - "Lowest we've seen in the last 90 days." (today's price is
  //     strictly below every earlier recorded price in the window)
  //   - "Same price as last week." (a recorded price ~7 days ago
  //     equals today's price)
  //   - anything else (e.g. the price went UP, or all recorded
  //     prices are equal but none is from last week) -> null.
  // Never invents a verdict or a past price.
  function priceVerdict(product, history, opts) {
    opts = opts || {};
    var pts = (Array.isArray(history) ? history : []).map(function (h) {
      if (!h) return null;
      var pr = parsePrice(h.price);
      var dt = toTime(h.date != null ? h.date : h.at);
      if (pr == null || dt == null) return null;
      return { price: pr, date: dt };
    }).filter(Boolean).sort(function (a, b) { return a.date - b.date; });
    if (pts.length < 2) return null;   // not enough seen prices: say nothing

    var current = product ? parsePrice(product.price) : null;
    var earlier;
    if (current != null) {
      earlier = pts;                    // every recorded price is earlier than today's
    } else {
      current = pts[pts.length - 1].price;   // no price today: latest seen is the best "now"
      earlier = pts.slice(0, -1);
      if (!earlier.length) return null;
    }

    var ref = opts.now != null ? toTime(opts.now) : pts[pts.length - 1].date;
    if (ref == null) ref = pts[pts.length - 1].date;
    var cur = currencyOf(product);

    // (a) A sale printed on the listing: "21% off — was $69.99."
    var was = oldPrice(product);
    if (was != null && was > current) {
      var pct = Math.round(100 * (was - current) / was);
      if (pct >= 1) return pct + '% off \u2014 was ' + formatPrice(was, cur) + '.';
    }

    // (b) Lowest in the last 90 days: today's price is strictly
    // below every earlier recorded price in the window.
    var win = earlier.filter(function (p) { return ref - p.date >= 0 && ref - p.date <= 90 * DAY; });
    if (win.length >= 1) {
      var lowest = true;
      for (var i = 0; i < win.length; i++) {
        if (win[i].price <= current) { lowest = false; break; }
      }
      if (lowest) return "Lowest we've seen in the last 90 days.";
    }

    // (c) Same as last week: a recorded price 5–9 days ago equals today's.
    var best = null, bestOff = Infinity;
    for (var j = 0; j < earlier.length; j++) {
      var age = ref - earlier[j].date;
      if (age >= 5 * DAY && age <= 9 * DAY) {
        var off = Math.abs(age - 7 * DAY);
        if (off < bestOff) { bestOff = off; best = earlier[j]; }
      }
    }
    if (best && samePrice(best.price, current)) return 'Same price as last week.';

    return null;
  }

  // ---------------- 2. "cheaper elsewhere?" ----------------
  var TITLE_STOP = { the: 1, a: 1, an: 1, for: 1, with: 1, by: 1, of: 1, and: 1, or: 1, to: 1, in: 1, on: 1, at: 1, from: 1 };

  function titleWords(t) {
    var out = [];
    try {
      String(t || '').toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '')
        .split(/[^\p{L}\p{M}\p{N}]+/u).forEach(function (w) {
          if (w && !TITLE_STOP[w]) out.push(w);
        });
    } catch (e) {
      String(t || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').split(' ').forEach(function (w) {
        if (w && !TITLE_STOP[w]) out.push(w);
      });
    }
    return out;
  }

  // Overlap of content words: shared / words in the shorter title.
  // 0.6 or more, with at least 2 shared words (or both titles a
  // single identical word, e.g. "Milk"), counts as the same product.
  function titleSimilarity(a, b) {
    var wa = titleWords(a), wb = titleWords(b);
    if (!wa.length || !wb.length) return 0;
    var setB = {}, shared = 0, i;
    for (i = 0; i < wb.length; i++) setB[wb[i]] = true;
    var seen = {};
    for (i = 0; i < wa.length; i++) {
      if (setB[wa[i]] && !seen[wa[i]]) { seen[wa[i]] = true; shared++; }
    }
    if (shared < 2 && !(wa.length === 1 && wb.length === 1 && shared === 1)) return 0;
    return shared / Math.min(wa.length, wb.length);
  }

  function sameProduct(a, b) {
    if (!a || !b) return false;
    return titleSimilarity(a.title || a.name, b.title || b.name) >= 0.6;
  }

  // Structured find: the cheapest other-store listing of the SAME
  // product, or null. A listing only counts when its title matches
  // the chosen product, it is a different store, and its price is
  // actually lower — never a different product, never a higher price.
  function findCheaperElsewhere(chosen, others) {
    if (!chosen) return null;
    var cp = parsePrice(chosen.price);
    if (cp == null) return null;
    var list = Array.isArray(others) ? others : [];
    var best = null, bp = null;
    for (var i = 0; i < list.length; i++) {
      var o = list[i];
      if (!o || o === chosen) continue;
      if (chosen.store && o.store && String(chosen.store).toLowerCase() === String(o.store).toLowerCase()) continue;
      if (!sameProduct(chosen, o)) continue;
      var op = parsePrice(o.price);
      if (op == null || op >= cp) continue;
      if (bp == null || op < bp) { bp = op; best = o; }
    }
    if (!best) return null;
    return { product: best, store: clean(best.store, 60) || 'another store', price: bp, currency: currencyOf(best), saving: cp - bp };
  }

  // Spoken line, or null when no other store has the same product cheaper.
  // e.g. "Yes — the same one at Walmart for $42.99, that's $7.00 less."
  function cheaperElsewhere(chosen, others) {
    var hit = findCheaperElsewhere(chosen, others);
    if (!hit) return null;
    return 'Yes \u2014 the same one at ' + hit.store + ' for ' + formatPrice(hit.price, hit.currency) +
      ", that's " + formatPrice(hit.saving, hit.currency) + ' less.';
  }

  // Does this transcript ask the "cheaper elsewhere" follow-up?
  // Yes: "cheaper?", "cheaper elsewhere", "same thing cheaper",
  // "anywhere cheaper", "find it cheaper", "cheaper at another
  // store", "is it cheaper elsewhere". No: "the cheaper one" /
  // "the cheapest one" (that picks a result — see BAIN_CONVO).
  function isCheaperElsewhereCommand(raw) {
    var t = clean(raw).toLowerCase().replace(/[?!.,]+/g, ' ').replace(/\s+/g, ' ').trim();
    if (!t) return false;
    var tokens = t.split(' ').filter(Boolean);
    function has(w) { return tokens.indexOf(w) >= 0; }
    var bare = ['cheaper', 'any cheaper', 'cheaper please', 'is it cheaper', 'cheaper elsewhere', 'same thing cheaper'];
    for (var i = 0; i < bare.length; i++) if (t === bare[i]) return true;
    if (/\bcheaper\b/.test(t) || /\bcheapest\b/.test(t)) {
      if (has('elsewhere') || has('anywhere') || has('somewhere') || has('else') ||
          has('another') || has('same') || has('find') || has('other') ||
          /\bcheaper at\b/.test(t) || /\bget it\b/.test(t) || /\bbuy it\b/.test(t)) return true;
    }
    if (/\bless expensive\b/.test(t) && (has('elsewhere') || has('anywhere') || has('somewhere') || has('else') || has('another') || has('same'))) return true;
    return false;
  }

  // ---------------- 3. per-turn language auto-detect ----------------
  var SCRIPT_TESTS = [
    { re: /[\u0590-\u05FF]/, kind: 'hebrew' },
    { re: /[\u0600-\u06FF\u0750-\u077F]/, kind: 'arabic' },
    { re: /[\u0400-\u04FF]/, kind: 'cyrillic' },
    { re: /[\u3041-\u3096\u30A0-\u30FF]/, kind: 'japanese' },
    { re: /[\uAC00-\uD7AF]/, kind: 'korean' },
    { re: /[\u4E00-\u9FFF]/, kind: 'han' },
    { re: /[\u0900-\u097F]/, kind: 'devanagari' },
    { re: /[\u0370-\u03FF]/, kind: 'greek' },
    { re: /[\u0E00-\u0E7F]/, kind: 'thai' },
    { re: /[\u0980-\u09FF]/, kind: 'bengali' },
    { re: /[\u0B80-\u0BFF]/, kind: 'tamil' },
    { re: /[\u0C00-\u0C7F]/, kind: 'telugu' },
    { re: /[\u0A80-\u0AFF]/, kind: 'gujarati' },
    { re: /[\u0A00-\u0A7F]/, kind: 'gurmukhi' },
    { re: /[\u1200-\u137F]/, kind: 'ethiopic' }
  ];

  // Small word lists for the biggest languages only. A word counts
  // only as a whole word. One hit is never enough for Latin-script
  // languages (too easy to guess wrong); two or more is.
  var WORDS = {
    en: ['the', 'and', 'you', 'want', 'buy', 'find', 'search', 'please', 'show', 'cheap', 'price', 'what', 'have', 'need', 'look', 'this', 'that', 'with', 'shoes', 'much', 'does', 'cost'],
    es: ['quiero', 'comprar', 'buscar', 'zapatos', 'gracias', 'cuanto', 'cuesta', 'donde', 'necesito', 'dame', 'para', 'una', 'esto', 'cuánto', 'dónde'],
    fr: ['veux', 'acheter', 'chercher', 'chaussures', 'merci', 'combien', 'coûte', 'où', 'pour', 'avec', 'voudrais', 'plaît'],
    de: ['will', 'kaufen', 'suchen', 'schuhe', 'bitte', 'danke', 'viel', 'kostet', 'wo', 'für', 'zeig', 'brauche', 'möchte'],
    it: ['voglio', 'comprare', 'cercare', 'scarpe', 'grazie', 'quanto', 'costa', 'dove', 'vorrei', 'favore', 'questo'],
    pt: ['quero', 'comprar', 'buscar', 'sapatos', 'obrigado', 'quanto', 'custa', 'onde', 'preciso', 'favor', 'isso'],
    nl: ['wil', 'kopen', 'zoeken', 'schoenen', 'alsjeblieft', 'dank', 'hoeveel', 'kost', 'waar', 'voor', 'graag', 'deze'],
    ru: ['что', 'это', 'как', 'спасибо', 'пожалуйста', 'хочу', 'купить', 'цена', 'сколько', 'где', 'когда', 'здравствуйте', 'найди', 'покажи'],
    uk: ['що', 'це', 'дякую', 'будь ласка', 'хочу', 'купити', 'ціна', 'скільки', 'де', 'коли', 'знайди'],
    bg: ['какво', 'това', 'благодаря', 'моля', 'искам', 'купя', 'цена', 'колко', 'къде', 'здравейте'],
    he: ['מה', 'אני', 'רוצה', 'לקנות', 'כמה', 'עולה', 'איפה', 'תודה', 'בבקשה', 'נעליים', 'חפש'],
    yi: ['איך', 'ביסט', 'וואס', 'נישט', 'גוט', 'דאס', 'וויל', 'קויפן', 'ביטע', 'דאנק', 'וויפיל', 'קאסט'],
    ar: ['اريد', 'اشتري', 'ابحث', 'حذاء', 'كم', 'سعر', 'اين', 'شكرا', 'فضلك', 'هذا', 'ارخص'],
    fa: ['میخواهم', 'می‌خواهم', 'قیمت', 'کجاست', 'لطفا', 'ممنون', 'بخرم', 'چقدر', 'این'],
    ur: ['مجھے', 'چاہیے', 'قیمت', 'کہاں', 'شکریہ', 'براہ', 'کرم', 'خریدنا'],
    hi: ['मुझे', 'चाहिए', 'खरीदना', 'खोजें', 'जूते', 'कितने', 'कृपया', 'धन्यवाद', 'यह', 'क्या', 'कहाँ'],
    mr: ['आहे', 'मला', 'माझं', 'हे', 'कसं', 'कुठे', 'पाहिजे']
  };

  // Traditional-only characters (simplified uses a different form):
  // their presence means Traditional Chinese.
  var TRAD_CHARS = '國學書車馬門們還讓點買賣價錢會個說話長對來裡發頭體麵麼廣後為無開關東樂歲時實還';

  function splitWords(text) {
    var out = [];
    try {
      // \p{M} keeps combining marks (Hindi matras, Hebrew points,
      // Arabic tashkeel) attached to their base letter, so a word
      // like मुझे stays one word instead of splitting at each vowel sign.
      String(text || '').toLowerCase().split(/[^\p{L}\p{M}\p{N}]+/u).forEach(function (w) { if (w) out.push(w); });
    } catch (e) {
      String(text || '').toLowerCase().replace(/[^a-z0-9\u0590-\u05FF\u0600-\u06FF\u0400-\u04FF]+/g, ' ').split(' ').forEach(function (w) { if (w) out.push(w); });
    }
    return out;
  }

  function wordHits(text, list) {
    var ws = splitWords(text), hits = 0;
    var set = {};
    list.forEach(function (w) { set[w] = true; });
    ws.forEach(function (w) { if (set[w]) hits++; });
    return hits;
  }

  function inList(code, list) {
    if (!Array.isArray(list) || !list.length) return true;
    if (list.indexOf(code) >= 0) return true;
    var base = String(code).split('-')[0];
    return list.indexOf(base) >= 0;
  }

  // detectLanguage(transcript, languageCodes, explicitLang)
  //   transcript: what the user just said (any language).
  //   languageCodes: the app's language codes (default: LANGUAGES).
  //   explicitLang: the user's saved language setting, or null.
  //     When set, the detector NEVER guesses: it returns the setting
  //     itself ({code, confidence: 1, source: 'explicit'}). The
  //     caller must pass the setting — an explicit setting is never
  //     overridden by a guess.
  // Returns {code, confidence, source} or null. Null means "keep the
  // current language" — the guess was too weak to trust, so nothing
  // changes. Confidence threshold: 0.6 (opts.threshold can raise it,
  // never lower it below 0.6 from the caller — the floor is the
  // safety rule). Sources: 'script', 'words', 'script+words'.
  function detectLanguage(transcript, languageCodes, explicitLang, opts) {
    if (explicitLang != null && String(explicitLang).trim() !== '') {
      return { code: String(explicitLang).trim(), confidence: 1, source: 'explicit' };
    }
    var text = String(transcript == null ? '' : transcript);
    if (!text.trim()) return null;
    var codes = Array.isArray(languageCodes) && languageCodes.length ? languageCodes : LANGUAGES;
    var threshold = 0.6;
    if (opts && typeof opts.threshold === 'number' && opts.threshold > threshold) threshold = opts.threshold;

    var kind = null;
    for (var s = 0; s < SCRIPT_TESTS.length; s++) {
      if (SCRIPT_TESTS[s].re.test(text)) { kind = SCRIPT_TESTS[s].kind; break; }
    }

    function guess(code, confidence, source) {
      if (!inList(code, codes)) return null;
      if (confidence < threshold) return null;
      return { code: code, confidence: confidence, source: source };
    }

    if (kind === 'hebrew') {
      // Yiddish uses the Hebrew script too: its own letters / words win.
      if (/[\u05F0-\u05F2]/.test(text) || wordHits(text, WORDS.yi) >= 1) return guess('yi', 0.9, 'script+words');
      return guess('he', 0.9, 'script');
    }
    if (kind === 'arabic') {
      if (wordHits(text, WORDS.fa) >= 1) return guess('fa', 0.85, 'script+words');
      if (wordHits(text, WORDS.ur) >= 1) return guess('ur', 0.85, 'script+words');
      return guess('ar', 0.7, 'script');
    }
    if (kind === 'cyrillic') {
      // Russian, Ukrainian and Bulgarian share the script: only word
      // hits can tell them apart. No hits -> null, never a guess.
      var scores = [['ru', WORDS.ru], ['uk', WORDS.uk], ['bg', WORDS.bg]];
      var best = null, bestHits = 0, second = 0;
      scores.forEach(function (pair) {
        var h = wordHits(text, pair[1]);
        if (h > bestHits) { second = bestHits; bestHits = h; best = pair[0]; }
        else if (h > second) second = h;
      });
      if (best && bestHits >= 2 && bestHits > second) return guess(best, 0.85, 'script+words');
      return null;
    }
    if (kind === 'japanese') return guess('ja', 0.9, 'script');
    if (kind === 'korean') return guess('ko', 0.9, 'script');
    if (kind === 'han') {
      for (var c = 0; c < TRAD_CHARS.length; c++) {
        if (text.indexOf(TRAD_CHARS[c]) >= 0) return guess('zh-TW', 0.85, 'script');
      }
      return guess('zh-CN', 0.7, 'script');
    }
    if (kind === 'devanagari') {
      if (wordHits(text, WORDS.mr) >= 1) return guess('mr', 0.85, 'script+words');
      if (wordHits(text, WORDS.hi) >= 1) return guess('hi', 0.8, 'script+words');
      return null;
    }
    if (kind === 'greek') return guess('el', 0.9, 'script');
    if (kind === 'thai') return guess('th', 0.9, 'script');
    if (kind === 'bengali') return guess('bn', 0.85, 'script');
    if (kind === 'tamil') return guess('ta', 0.85, 'script');
    if (kind === 'telugu') return guess('te', 0.85, 'script');
    if (kind === 'gujarati') return guess('gu', 0.85, 'script');
    if (kind === 'gurmukhi') return guess('pa', 0.85, 'script');
    if (kind === 'ethiopic') return guess('am', 0.9, 'script');

    // Latin script (or no script signal): word lists only, for the
    // biggest languages. One hit is never enough; a tie is a null.
    var langs = ['en', 'es', 'fr', 'de', 'it', 'pt', 'nl'];
    var top = null, topHits = 0, runner = 0;
    langs.forEach(function (code) {
      var h = wordHits(text, WORDS[code] || []);
      if (h > topHits) { runner = topHits; topHits = h; top = code; }
      else if (h > runner) runner = h;
    });
    if (top && topHits >= 2 && topHits > runner) {
      return guess(top, topHits >= 4 ? 0.9 : topHits === 3 ? 0.85 : 0.75, 'words');
    }
    return null;
  }

  // ---------------- 4. a distinct sound per result number ----------------
  // Different pitch per number, so the ear hears which result is
  // starting even if the number word was missed. 1 is lowest, 3 is
  // highest — the pitch rises with the number.
  var EARCONS = { 1: { freq: 523, ms: 140 }, 2: { freq: 659, ms: 140 }, 3: { freq: 784, ms: 140 } };

  function earconSpec(n) {
    var s = EARCONS[n];
    return s ? { freq: s.freq, ms: s.ms } : null;
  }

  // Play the earcon for result n (1, 2 or 3). Tries, in order:
  //   1. window.BAIN_BEEPS when a beeps module provides it
  //      (play / tone / beep with (freq, ms), or earcon(n));
  //   2. a short WebAudio oscillator (a provided context, or a new
  //      AudioContext when the browser has one);
  //   3. otherwise a silent no-op.
  // Returns true when a sound was played (or handed to BAIN_BEEPS),
  // false when nothing could play. Never throws.
  function resultEarcon(n, audioCtx) {
    var spec = earconSpec(n);
    if (!spec) return false;
    try {
      var B = root.BAIN_BEEPS;
      if (B) {
        if (typeof B.play === 'function') { B.play(spec.freq, spec.ms); return true; }
        if (typeof B.tone === 'function') { B.tone(spec.freq, spec.ms); return true; }
        if (typeof B.beep === 'function') { B.beep(spec.freq, spec.ms); return true; }
        if (typeof B.earcon === 'function') { B.earcon(n); return true; }
      }
      var AC = root.AudioContext || root.webkitAudioContext;
      var ctx = audioCtx || (AC ? new AC() : null);
      if (!ctx || typeof ctx.createOscillator !== 'function') return false;
      var osc = ctx.createOscillator();
      var gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.value = spec.freq;
      var t0 = ctx.currentTime || 0;
      var dur = spec.ms / 1000;
      gain.gain.setValueAtTime(0.0001, t0);
      gain.gain.exponentialRampToValueAtTime(0.25, t0 + 0.01);
      gain.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
      osc.connect(gain);
      if (gain.connect) gain.connect(ctx.destination);
      osc.start(t0);
      osc.stop(t0 + dur + 0.02);
      return true;
    } catch (e) {
      return false;
    }
  }

  // Say a line through the shared conversation voice when it exists;
  // otherwise just hand the plain text back, like pricespeech.js.
  function speak(text) {
    var convo = C();
    if (convo && typeof convo.speak === 'function') {
      try { convo.speak(text); } catch (e) { /* text is still returned */ }
    }
    return text;
  }

  root.BAIN_QUICKWINS = {
    LANGUAGES: LANGUAGES,
    priceVerdict: priceVerdict,
    parsePrice: parsePrice,
    formatPrice: formatPrice,
    cheaperElsewhere: cheaperElsewhere,
    findCheaperElsewhere: findCheaperElsewhere,
    titleSimilarity: titleSimilarity,
    sameProduct: sameProduct,
    isCheaperElsewhereCommand: isCheaperElsewhereCommand,
    detectLanguage: detectLanguage,
    earconSpec: earconSpec,
    resultEarcon: resultEarcon,
    speak: speak
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = root.BAIN_QUICKWINS;
})(typeof window !== 'undefined' ? window : globalThis);
