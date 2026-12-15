/* AIN Shop v19 — forgiving understanding (BAIN_INTENT). Shared by typed commands and the voice call.
   normalize(): lower case, no accents / Hebrew points / Yiddish vowel marks, punctuation → spaces, one space.
   fix(): only whole phrases that speech-to-text is known to mishear in a shopping app ("my cards" → "my carts", "wall mart" →
   "walmart", "add to card" → "add to cart"); a search for "gift cards" is never touched.
   hit(): a command phrase found in the words — exactly, or forgivingly (one letter off in a longer word, a cut-off word,
   filler words between), in the phrase's own word order.
   noise(): an empty / silent / beep recording, or the stock words speech-to-text invents for silence → no action at all. */
(function (root) {
  'use strict';
  function normalize(s) {
    s = String(s == null ? '' : s).toLowerCase();
    try { s = s.normalize('NFKD'); } catch (e) {}
    s = s.replace(/[\u0300-\u036f]/g, '')            // Latin accents
      .replace(/[\u0591-\u05c7]/g, '')               // Hebrew points, Yiddish komets / pasekh, cantillation
      .replace(/\u05f0/g, '\u05d5\u05d5').replace(/\u05f1/g, '\u05d5\u05d9').replace(/\u05f2/g, '\u05d9\u05d9')   // Yiddish ligatures װ ױ ײ → two letters
      .replace(/[\u064b-\u065f\u0670]/g, '')         // Arabic harakat
      .replace(/[\u200b-\u200f\u202a-\u202e\u2066-\u2069]/g, '')
      .replace(/[’'`´]/g, '')
      .replace(/[^\p{L}\p{N}]+/gu, ' ');
    return s.replace(/\s+/g, ' ').trim();
  }
  // whole-phrase mishearings (left side matched on word edges, after normalize)
  var FIX = [
    [/\b(my|all my|all of my|the|our|both|read|read my|show my|show me my|check my|whats in my|what s in my) (cards|cars|charts|carts?s|kurts|courts)\b/g, '$1 carts'],
    [/\b(my|the|this|that|our|to|in|into|from|to my|in my|from my|walmart|target|amazon) (card|car|chart|kart|cot|court|curt)\b(?! (number|reader|game|games|holder|seat|wash|charger|mount|battery))/g, '$1 cart'],
    [/\b(add|put|place|move)( it| this| that| them| one)? (to|in|into) (the |my )?(card|car|chart|kart|cot)\b/g, '$1$2 $3 $4cart'],
    [/\bcheck ?out\b|\bchuck out\b|\bcheckouts\b|\bcheque out\b/g, 'checkout'],
    [/\b(wall|wal|wol|whole|wool|walt) ?(mart|marts|mark|marked|mart s)\b|\bwalmark\b|\bwallmart\b|\bwalmarts\b|\bwol mart\b/g, 'walmart'],
    [/\btar ?(get|jet|gay|ge)\b|\btarge\b|\btargets\b(?= (cart|carts|store|now|please|$))/g, 'target'],
    [/\bbest (by|bye|bi|bai)\b|\bbestbuy\b/g, 'best buy'],
    [/\bama ?zon s?\b|\bamazons\b|\bamazing store\b/g, 'amazon'],
    [/\bcost ?co\b|\bcostcos\b|\bcost go\b/g, 'costco'],
    [/\bhome depo\b|\bhome deep oh\b|\bhome debt oh\b/g, 'home depot'],
    [/\bkro ?ger\b|\bkruger\b|\bkroeger\b/g, 'kroger'],
    [/\bwal ?greens\b|\bwall greens\b/g, 'walgreens'],
    [/\bmy ?er\b|\bmeyer\b|\bmeier\b/g, 'meijer'],
    [/\bgo too\b|\bgo two\b|\bgoal to\b/g, 'go to'],
    [/\bswitch two\b|\bswitched to\b|\bswish to\b/g, 'switch to']
  ];
  function fix(s) {
    var t = normalize(s); FIX.forEach(function (f) { t = t.replace(f[0], f[1]); });
    t = t.replace(/\s+/g, ' ').trim();
    // Personal phrasing memory (build 122): if this phone has learned
    // this person's own way of saying a request (teaching.js
    // learnPhrase, same storage key), the whole utterance is read as
    // the understood search — same words in any order count. Phone
    // only, never shared; a correction for everyone still waits for
    // his yes/no in the teaching loop. Guarded: no storage, no change.
    var learned = recallPhrase(t);
    return learned ? normalize(learned) : t;
  }
  // ---- personal phrasing memory (build 122, see teaching.js) ----
  var PHRASE_KEY = 'ainshop.teaching.phrases.v1';
  var PHRASE_FILLER = { uh: 1, um: 1, er: 1, hmm: 1, please: 1, thanks: 1, thank: 1, like: 1, just: 1, really: 1, very: 1, maybe: 1 };
  var _phraseCacheRaw = null, _phraseCache = [];
  function loadPhrases() {
    try {
      var raw = localStorage.getItem(PHRASE_KEY) || '[]';
      if (raw === _phraseCacheRaw) return _phraseCache;
      var v = JSON.parse(raw);
      _phraseCache = Array.isArray(v) ? v : [];
      _phraseCacheRaw = raw;
      return _phraseCache;
    } catch (e) { return []; }
  }
  function phraseWords(s) {
    return normalize(s).split(' ').filter(function (w) { return w && !PHRASE_FILLER[w]; });
  }
  function recallPhrase(said) {
    var key = normalize(said);
    if (!key) return null;
    var list = loadPhrases();
    if (!list.length) return null;
    var i;
    for (i = 0; i < list.length; i++) if (list[i].key === key) return list[i].understood;
    var words = phraseWords(said).slice().sort().join(' ');
    if (words) {
      for (i = 0; i < list.length; i++) {
        if (phraseWords(list[i].said).slice().sort().join(' ') === words) return list[i].understood;
      }
    }
    return null;
  }
  function learnPhrase(said, understood, source) {
    var s = String(said == null ? '' : said).replace(/\s+/g, ' ').trim().slice(0, 160);
    var u = String(understood == null ? '' : understood).replace(/\s+/g, ' ').trim().slice(0, 160);
    var key = normalize(s);
    if (!s || !u || !key || key === normalize(u)) return null;
    var list = loadPhrases().slice();
    var rec = null;
    for (var i = 0; i < list.length; i++) {
      if (list[i].key === key) { rec = list[i]; break; }
    }
    if (rec) { rec.understood = u; rec.count = (rec.count || 1) + 1; }
    else {
      rec = { key: key, said: s, understood: u, count: 1,
        date: new Date().toISOString().slice(0, 10),
        source: source || 'understood-search', status: 'personal-only' };
      list.push(rec);
    }
    try { localStorage.setItem(PHRASE_KEY, JSON.stringify(list.slice(-200))); } catch (e) { return null; }
    _phraseCacheRaw = null;
    return rec;
  }
  function forgetPhrase(said) {
    var key = normalize(said);
    var list = loadPhrases().filter(function (r) { return r.key !== key; });
    try { localStorage.setItem(PHRASE_KEY, JSON.stringify(list)); } catch (e) {}
    _phraseCacheRaw = null;
    return list.length;
  }
  function lev(a, b, max) {
    if (a === b) return 0; max = max == null ? 2 : max; if (Math.abs(a.length - b.length) > max) return max + 1;
    var prev = [], cur, i, j; for (j = 0; j <= b.length; j++) prev[j] = j;
    for (i = 1; i <= a.length; i++) { cur = [i]; var lo = i;
      for (j = 1; j <= b.length; j++) { cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1)); if (cur[j] < lo) lo = cur[j]; }
      if (lo > max) return max + 1; prev = cur; }
    return prev[b.length];
  }
  var SPACELESS = /[\u0e00-\u0e7f\u3040-\u30ff\u3400-\u9fff\uac00-\ud7af\u1000-\u109f\u1780-\u17ff]/;   // Thai, Japanese, Chinese, Korean, Burmese, Khmer: substring only
  function wordLike(a, b) {   // a = a word that was said / typed, b = the phrase's word
    if (a === b) return true;
    var n = Math.min(a.length, b.length);
    if (n >= 4 && lev(a, b, n >= 8 ? 2 : 1) <= (n >= 8 ? 2 : 1)) return true;           // one letter off ("chekout", "carst")
    if (n === 3 && Math.max(a.length, b.length) >= 4 && lev(a, b, 1) <= 1 && a[0] === b[0]) return true;   // "bak" for "back"           // one letter off ("chekout", "carst", "קניות"/"קנייות")
    if (a.length >= 4 && b.length > a.length && b.indexOf(a) === 0 && a.length >= b.length * 0.6) return true;   // a word cut off ("walm" … no: 4 of 7; "chec" no; "checko" yes)
    if (b.length >= 4 && a.length > b.length && a.indexOf(b) === 0 && a.length - b.length <= 2) return true;      // plural / suffix ("carts" for "cart")
    return false;
  }
  // one phrase in the words: exact substring, else every word of the phrase in order, at most 2 other words between
  function phraseIn(text, phrase) {
    var t = normalize(text), p = normalize(phrase); if (!t || !p) return 0;
    if ((' ' + t + ' ').indexOf(' ' + p + ' ') >= 0) return 3;
    if (t.indexOf(p) >= 0 && (SPACELESS.test(p) || p.length >= 4)) return 2;
    if (SPACELESS.test(p)) return 0;
    var tw = t.split(' '), pw = p.split(' '); if (pw.length > tw.length) return 0;
    var strong = pw.filter(function (w) { return w.length >= 3; }).length; if (!strong) return 0;
    for (var s = 0; s < tw.length; s++) {
      var i = s, k = 0, gaps = 0;
      while (k < pw.length && i < tw.length) {
        if (wordLike(tw[i], pw[k])) { k++; i++; }
        else if (k > 0 && gaps < 2) { gaps++; i++; }
        else break;
      }
      if (k === pw.length) return 1;
    }
    return 0;
  }
  // the best phrase of a list found in the words: { phrase, how: 3 exact word match | 2 inside a word | 1 forgiving }
  // a forgiving (how 1) match needs a phrase of 2+ words and a short sentence around it, so "black shoes" never means "back"
  function hit(text, phrases) {
    var best = null, t = fix(text), nw = t ? t.split(' ').length : 0;
    (phrases || []).forEach(function (p) {
      var h = Math.max(phraseIn(t, p), phraseIn(text, p));
      if (h === 1) { var pw = normalize(p).split(' ').length; if (pw < 2 || nw > pw + 4) h = 0; }
      if (h && (!best || h > best.how || (h === best.how && p.length > best.phrase.length))) best = { phrase: p, how: h };
    });
    return best;
  }
  // "swich to walmart" → { phrase: 'switch to', rest: 'walmart' }: a phrase (2+ words) said forgivingly at the start
  function lead(text, phrases) {
    var tw = fix(text).split(' '), best = null;
    (phrases || []).forEach(function (p) {
      var pw = normalize(p).split(' '); if (pw.length < 2 || tw.length <= pw.length) return;
      for (var k = 0; k < pw.length; k++) if (!wordLike(tw[k], pw[k])) return;
      if (!best || pw.length > best.n) best = { phrase: p, rest: tw.slice(pw.length).join(' '), n: pw.length };
    });
    return best;
  }
  // what speech-to-text writes for silence, a beep or room noise (it invents these from nothing)
  var STOCK = ['you', 'thank you', 'thanks', 'thank you very much', 'thanks for watching', 'thank you for watching', 'please subscribe', 'subscribe',
    'bye', 'bye bye', 'goodbye', 'okay', 'ok', 'oh', 'uh', 'um', 'umm', 'hmm', 'mm', 'mmm', 'ah', 'eh', 'huh', 'hm', 'beep', 'music', 'applause', 'silence', 'noise', 'laughter',
    'so', 'the', 'and', 'i', 'a', 'yeah', 'shh', 'sh', 'achoo', 'atchoo', 'ah choo', 'hachoo', 'bless you', 'cough', 'coughing', 'coughs', 'sneeze', 'sneezing', 'ahem', 'ugh', 'oh my', 'whoa', 'wow',   // v20: sounds written as words
    'subtitles by the amara org community', 'amara org',
    'תודה', 'תודה רבה', 'שלום', 'אה', 'אמ', 'ביי', 'תודה שצפיתם', 'א דאנק', 'דאנקע',
    'спасибо', 'продолжение следует', 'субтитры', 'merci', 'sous titres', 'untertitel', 'danke', 'gracias', 'obrigado', 'grazie',
    'ご視聴ありがとうございました', 'ありがとうございました', '谢谢', '謝謝', '字幕', '감사합니다', 'شكرا', 'اشتراک'];
  var STOCKSET = {}; STOCK.forEach(function (w) { STOCKSET[normalize(w)] = 1; });
  // speechMs: how long the voice detector heard speech (unknown = null)
  function noise(text, speechMs) {
    var t = normalize(text);
    if (!t) return true;                                    // nothing written down / only dots, beeps, symbols
    if (!/[\p{L}\p{N}]/u.test(t)) return true;
    if (/^(\S)\1*$/.test(t.replace(/ /g, '')) && t.length < 6) return true;   // "mmmm", "...."
    if (STOCKSET[t] && (speechMs == null || speechMs < 1600)) return true;   // a stock phrase on a short sound
    if (/subtitles|amara|transcribed by|captions by|untertitel|sous titres|субтитр/.test(t)) return true;
    return false;
  }
  // v24 (Nati, Nov 1: "short commands working instantly"): a SHORT command said on its own → 'stop' | 'next' | 'back', else null.
  // The whole utterance must be the command (plus polite filler), so "stop and shop", "next to the milk" or "back pain cream" are never one.
  var QFILL = /^(?:(?:ok|okay|please|now|hey|ain|ain shop|just|so|and|oh|um|uh|בבקשה|אנא|עכשיו|טוב|נו|אוקיי|רק)\s+)+|(?:\s+(?:please|now|thanks|thank you|ok|okay|בבקשה|עכשיו|תודה))+$/g;
  var QUICK = {
    stop: ['stop', 'stop it', 'stop talking', 'stop stop', 'pause', 'quiet', 'be quiet', 'silence', 'shh', 'shhh', 'shush', 'hush', 'enough', 'thats enough', 'wait', 'hold on', 'mute',
      'עצור', 'עצרי', 'תעצור', 'תעצרי', 'עצור עצור', 'הפסק', 'תפסיק', 'הפסיקי', 'תפסיקי', 'די', 'די די', 'שקט', 'רגע', 'חכה', 'חכי', 'סטופ', 'שטיל', 'הער אויף'],
    next: ['next', 'next one', 'next ones', 'next three', 'the next ones', 'the next three', 'more', 'more results', 'show more', 'show me more', 'next results',
      'הבא', 'הבאה', 'הבאים', 'עוד', 'עוד תוצאות', 'תראה עוד', 'הלאה', 'ווייטער', 'נעקסט'],
    back: ['back', 'go back', 'previous', 'previous ones', 'the previous ones', 'previous three', 'the previous three', 'previous results',
      'הקודם', 'הקודמים', 'הקודמת', 'חזור', 'תחזור', 'אחורה', 'חזרה', 'צוריק']
  };
  var QSET = {}; Object.keys(QUICK).forEach(function (k) { QUICK[k].forEach(function (w) { QSET[normalize(w)] = k; }); });
  function quick(text) {
    var t = normalize(text); if (!t || t.length > 40) return null;
    var u = (t.replace(QFILL, '').trim() || t).split(' ').filter(function (w, i, a) { return w !== a[i - 1]; }).join(' ');   // "stop stop stop" = "stop"
    return QSET[u] || null;
  }
  // v26 (Nati, Nov 1 12:23 AM: "make these by voice also"): the Response speed setting by voice → 'fast' | 'normal' | 'slow' | 'ask' | null.
  // Whole utterance only (plus polite filler), so "fast shipping", "slow cooker" or "faster delivery" are never one. strict (in a voice call): a bare
  // "normal" / "רגיל" is not taken (it is a common answer to the AI's own questions, "regular or diet?"), "normal speed" is.
  var SPEED = {
    fast: ['faster', 'talk faster', 'respond faster', 'answer faster', 'be faster', 'go faster', 'reply faster', 'respond quicker', 'answer quicker', 'quicker', 'speed up', 'fast speed', 'speed fast', 'set speed to fast', 'make it faster',
      'מהר יותר', 'יותר מהר', 'תענה מהר יותר', 'תעני מהר יותר', 'תדבר מהר יותר', 'מהירות מהירה', 'מהיר יותר'],
    normal: ['normal speed', 'speed normal', 'regular speed', 'default speed', 'set speed to normal', 'back to normal speed', 'normal response speed', 'מהירות רגילה', 'מהירות רגיל'],
    slow: ['slower', 'wait longer', 'slow down', 'give me more time', 'talk slower', 'respond slower', 'answer slower', 'be slower', 'slow speed', 'speed slow', 'set speed to slow', 'wait more', 'more time',
      'לאט יותר', 'יותר לאט', 'חכה יותר', 'חכי יותר', 'תחכה יותר', 'תחכי יותר', 'תן לי יותר זמן', 'תני לי יותר זמן', 'מהירות איטית'],
    ask: ['whats my speed', 'what is my speed', 'what speed', 'what speed is it', 'which speed', 'whats the speed', 'what is the speed', 'my speed', 'what is my response speed', 'whats my response speed', 'what is the response speed', 'response speed', 'speed',
      'מה המהירות', 'מה המהירות שלי', 'איזו מהירות', 'מה מהירות התגובה', 'מהירות התגובה', 'מהירות']
  };
  var LOOSE = { normal: ['normal', 'רגיל'] };
  var SPSET = {}, SPLOOSE = {}; Object.keys(SPEED).forEach(function (k) { SPEED[k].forEach(function (w) { SPSET[normalize(w)] = k; }); });
  Object.keys(LOOSE).forEach(function (k) { LOOSE[k].forEach(function (w) { SPLOOSE[normalize(w)] = k; }); });
  function speed(text, strict) {
    var t = normalize(text); if (!t || t.length > 48) return null;
    var u = (t.replace(QFILL, '').trim() || t);
    var hitv = SPSET[u] || (!strict && SPLOOSE[u]) || null; if (hitv) return hitv;
    // v28: the same four commands in the app's other languages (Yiddish "שנעלער", French "plus vite"…) — whole sentence, from vcmd-i18n.js
    var V = root.AIN_VCMD; if (!V || !V.readings) return null;
    var rs = V.readings(text);
    for (var i = 0; i < rs.length; i++) { var m = /^speed_(fast|normal|slow|ask)$/.exec(rs[i].id); if (!m) continue; if (strict && m[1] === 'normal' && u.split(' ').length < 2) continue; return m[1]; }
    return null;
  }
  // v33 (Dec 2: voice options): the voice by voice → {action} | null.
  // "change the voice" (bare) = list the voices, so the person picks
  // instead of the app guessing. "speak faster" is speed, never this:
  // a voice command needs the word voice / accent / קול / voz / voix /
  // stimme, or a voice name ("use marin"). Names are the 10 OpenAI
  // Realtime voices (see site/humanvoice.js, the source of truth).
  var VOICE_NAMES = ['marin', 'coral', 'sage', 'shimmer', 'alloy', 'ash', 'ballad', 'cedar', 'echo', 'verse'];
  var VOICE = {
    female: ['use a woman\'s voice', 'use a womans voice', 'woman\'s voice', 'womans voice', 'female voice', 'a woman voice', 'use a female voice', 'change to a woman\'s voice', 'speak like a woman', 'use a girl\'s voice', 'a female voice please',
      'קול של אישה', 'קול נשי', 'דברי בקול של אישה', 'תדברי בקול של אישה', 'אני רוצה קול של אישה',
      'voz de mujer', 'voz femenina', 'quiero una voz de mujer', 'une voix de femme', 'voix féminine', 'voix feminine', 'je veux une voix de femme', 'weibliche stimme', 'frauenstimme', 'ich will eine frauenstimme'],
    male: ['use a man\'s voice', 'use a mans voice', 'man\'s voice', 'mans voice', 'male voice', 'a man voice', 'use a male voice', 'change to a man\'s voice', 'speak like a man', 'use a boy\'s voice',
      'קול של גבר', 'קול גברי', 'דבר בקול של גבר', 'תדבר בקול של גבר', 'אני רוצה קול של גבר',
      'voz de hombre', 'voz masculina', 'quiero una voz de hombre', 'une voix d\'homme', 'voix masculine', 'je veux une voix d\'homme', 'männliche stimme', 'männerstimme', 'ich will eine männerstimme'],
    british: ['british accent', 'british voice', 'speak british', 'use a british accent', 'a british accent please',
      'מבטא בריטי', 'במבטא בריטי', 'דבר במבטא בריטי', 'acento británico', 'con acento británico', 'accent britannique', 'avec un accent britannique', 'britischer akzent', 'mit britischem akzent'],
    american: ['american accent', 'american voice', 'speak american', 'use an american accent', 'an american accent please',
      'מבטא אמריקאי', 'במבטא אמריקאי', 'acento americano', 'con acento americano', 'accent américain', 'avec un accent américain', 'amerikanischer akzent', 'mit amerikanischem akzent'],
    australian: ['australian accent', 'australian voice', 'use an australian accent',
      'מבטא אוסטרלי', 'acento australiano', 'accent australien', 'australischer akzent'],
    list: ['change the voice', 'change voice', 'different voice', 'another voice', 'switch the voice', 'what voices', 'what voices are there', 'list the voices', 'show me the voices', 'change my voice', 'switch voice', 'pick a voice', 'choose a voice', 'choose the voice', 'a different voice please',
      'החלף קול', 'שנה את הקול', 'איזה קולות יש', 'החלף את הקול', 'קול אחר', 'קול שונה',
      'cambiar la voz', 'cambia la voz', 'otra voz', 'qué voces hay', 'changer de voix', 'change de voix', 'une autre voix', 'quelles voix', 'stimme ändern', 'andere stimme', 'stimme wechseln'],
    ask: ['what voice is this', 'what voice', 'which voice', 'whose voice is this', 'what is my voice', 'what voice am i hearing', 'which voice is this',
      'איזה קול זה', 'איזה קול', 'מה הקול', 'qué voz es esta', 'qué voz', 'quelle voix', 'quelle est cette voix', 'welche stimme', 'was für eine stimme']
  };
  var VOICESET = {};
  Object.keys(VOICE).forEach(function (k) { VOICE[k].forEach(function (w) { VOICESET[normalize(w)] = k; }); });
  function voice(text, strict) {
    var t = normalize(text); if (!t || t.length > 60) return null;
    var u = (t.replace(QFILL, '').trim() || t);
    // a Realtime voice name ("use marin", "marin voice") — no 'voice' word needed
    for (var i = 0; i < VOICE_NAMES.length; i++) {
      var n = VOICE_NAMES[i];
      if (u === 'use ' + n || u === n + ' voice' || u === 'voice ' + n || u === 'switch to ' + n || u === 'change to ' + n || u === n) return { action: 'name', name: n };
    }
    // \b does not work on Hebrew/Arabic letters (JS word boundaries are
    // ASCII-only), so test whole words instead of a \b regex.
    var hasVoiceWord = u.split(' ').some(function (w) { return w === 'voice' || w === 'accent' || w === 'קול' || w === 'voz' || w === 'voix' || w === 'stimme' || w === 'voices' || w === 'accents'; });
    if (!hasVoiceWord) return null;
    if (strict && u.split(' ').length < 2 && u !== 'voice') return null; // bare "voice" alone is not a command in a call
    var hitv = VOICESET[u] || null;
    if (hitv) {
      if (hitv === 'female' || hitv === 'male') return { action: 'kind', kind: hitv };
      if (hitv === 'british' || hitv === 'american' || hitv === 'australian') return { action: 'accent', accent: hitv };
      return { action: hitv };
    }
    // forgiving: the kind/accent words inside a longer voice sentence
    if (/\bwoman|female|girl\b/.test(u)) return { action: 'kind', kind: 'female' };
    if (/\bman|male|boy\b/.test(u)) return { action: 'kind', kind: 'male' };
    if (/\bbritish\b/.test(u)) return { action: 'accent', accent: 'british' };
    if (/\bamerican\b/.test(u)) return { action: 'accent', accent: 'american' };
    if (/\baustralian\b/.test(u)) return { action: 'accent', accent: 'australian' };
    if (/\bwhat\b|\bwhich\b|\blist\b|\bshow\b|\bchange\b|\bswitch\b|\bdifferent\b|\banother\b|\bpick\b|\bchoose\b/.test(u)) return { action: 'list' };
    return null;
  }
  // Voice-only (Dec 3): brief/detailed answers by voice → 'brief' |
  // 'detailed' | 'ask' | null. This is a command about HOW the app
  // answers, never a search: it needs an answer word (or 'mode') next
  // to a brief/detailed word, so "a brief history book" (a product)
  // and "what are the details" (about a product) never match.
  var DETAIL = {
    brief: ['brief answers', 'short answers', 'answer briefly', 'be brief', 'keep it brief', 'keep answers brief', 'shorter answers', 'less detail', 'give me less detail', 'brief mode', 'short mode', 'briefly please', 'answer short',
      'תשובות קצרות', 'תענה בקצרה', 'תשובה קצרה', 'פחות פרטים', 'תן פחות פרטים', 'מצב קצר',
      'respuestas breves', 'respuestas cortas', 'responde brevemente', 'menos detalles',
      'réponses brèves', 'réponses courtes', 'réponds brièvement', 'moins de détails',
      'kurze antworten', 'antworte kurz', 'weniger details', 'kurze antwort'],
    detailed: ['detailed answers', 'long answers', 'answer in detail', 'more detail', 'give me more detail', 'detailed mode', 'full details', 'tell me everything', 'answer with more detail', 'longer answers', 'in detail please',
      'תשובות מפורטות', 'תענה בפירוט', 'יותר פרטים', 'תן יותר פרטים', 'מצב מפורט',
      'respuestas detalladas', 'responde con detalle', 'más detalles', 'más detalle',
      'réponses détaillées', 'plus de détails', 'réponds en détail',
      'ausführliche antworten', 'mehr details', 'antworte ausführlich', 'ausführliche antwort'],
    ask: ['brief or detailed', 'what detail', 'am I on brief or detailed', 'what is my detail', 'brief or detailed answers', 'what detail level', 'which detail',
      'קצר או מפורט', 'מה מצב הפירוט', 'קצרות או מפורטות',
      'breve o detallado', 'bref ou détaillé', 'kurz oder ausführlich']
  };
  var DETAILSET = {};
  Object.keys(DETAIL).forEach(function (k) { DETAIL[k].forEach(function (w) { DETAILSET[normalize(w)] = k; }); });
  function detail(text, strict) {
    var t = normalize(text); if (!t || t.length > 60) return null;
    var u = (t.replace(QFILL, '').trim() || t);
    var hit = DETAILSET[u] || null; if (hit) return hit;
    var words = u.split(' ');
    if (strict && words.length < 2) return null; // one word alone never flips the mode in a call
    // A search ("search for brief answers book", "find detailed reviews")
    // is never a mode command, even when it carries a brief/detailed word.
    if (['search', 'find', 'buy', 'get', 'show', 'look', 'order', 'buscar', 'busca', 'חפש', 'chercher', 'suchen', 'kaufen', 'comprar', 'acheter'].indexOf(words[0]) >= 0) return null;
    function has(list) { return words.some(function (w) { return list.indexOf(w) >= 0; }); }
    // The forgiving branch stays narrow on purpose: 'tell me more' and
    // 'how long is the battery' are product questions, not mode
    // commands — they must never match. Only an answer word next to a
    // brief/detailed word counts; the common forms are exact matches
    // in the table above ('more detail', 'long answers', 'tell me
    // everything').
    var ansW = ['answer', 'answers', 'reply', 'respond', 'talk', 'speak', 'mode', 'תשובה', 'תשובות', 'תענה', 'respuesta', 'respuestas', 'réponse', 'réponses', 'antwort', 'antworten'];
    if (!has(ansW)) return null;
    if (has(['brief', 'briefly', 'short', 'shorter', 'less', 'קצר', 'קצרה', 'קצרות', 'breve', 'breves', 'cortas', 'brèves', 'courtes', 'kurz', 'kurze'])) return 'brief';
    if (has(['detailed', 'detail', 'details', 'everything', 'מפורט', 'מפורטות', 'פירוט', 'פרטים', 'detalladas', 'detallado', 'detalles', 'detalle', 'détaillées', 'détaillé', 'détails', 'détail', 'ausführlich', 'ausführliche'])) return 'detailed';
    if (has(['what', 'which', 'מה', 'qué', 'quelle', 'welche'])) return 'ask';
    return null;
  }
  var api = { normalize: normalize, fix: fix, learnPhrase: learnPhrase, recallPhrase: recallPhrase, forgetPhrase: forgetPhrase, personalPhrases: loadPhrases, hit: hit, lead: lead, phraseIn: phraseIn, lev: lev, noise: noise, wordLike: wordLike, quick: quick, speed: speed, voice: voice, detail: detail };
  root.BAIN_INTENT = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
