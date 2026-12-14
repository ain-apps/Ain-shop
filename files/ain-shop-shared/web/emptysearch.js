/* AIN Shop: ask back when a search finds nothing (v38, Nati Nov 29: "maybe
   the app could actually ask back, do you mean you're looking for X?").
   When a search returns ZERO results, the app's voice asks one short
   question — "Do you mean you're looking for X?" — where X is the best
   guess at the product: the query cleaned of filler words like "find me",
   "shop for", "buy", "look for". If the person says yes, the search runs
   again right away with the cleaned words. If no, she asks them to say it
   in different words. Only when zero results — never on searches that
   already return results, and never more than once per search.
   Own module, same pattern as answers.js: ai.js reads the prompt section
   from here, calls askIfEmpty() after a search, and routes the yes/no
   answer through handleReply() in answer_pending. app.js uses askConfirm
   for the same question on a typed search (no voice call). Everything is
   kept on this phone only, in memory only, and is never shared. */
(function (root) {
  'use strict';

  // Filler words said before the product — stripped from the START of the
  // query only, longest first, repeated until nothing more matches. The
  // rest of the query (the product, "for men", "2 pack", a colour) is
  // content and is never touched.
  var FILLER_EN = [
    "i'm looking for", 'i am looking for', 'i want to buy', 'want to buy',
    'looking to buy', "i'm after", 'i am after', 'can you find me',
    'could you find me', 'please find me', 'can you find',
    'could you find', 'please find', 'do you have', 'have you got',
    "i'd like", 'i would like', 'i wanna', 'i want', 'i need',
    'find me', 'look for', 'looking for', 'search for', 'shop for',
    'buy me', 'get me', 'show me', 'give me', 'bring me', 'order me',
    'find', 'buy', 'fetch', 'order', 'please'
  ];
  // Hebrew the same way ("find me shoes" / "מצא לי נעליים").
  var FILLER_HE = [
    'אני מחפשת', 'אני מחפש', 'אני רוצה', 'מצא לי', 'חפש לי', 'תקנה לי',
    'בבקשה', 'חפש', 'לקנות'
  ];
  var ARTICLES = ['a', 'an', 'some'];

  function norm(q) {
    // lowercase FIRST: the class below is lowercase-only, so an uppercase
    // letter ("I'm", "Yes") would otherwise be stripped as a non-word char
    return String(q == null ? '' : q).toLowerCase().replace(/['\u2018\u2019]/g, "'").replace(/[^a-z0-9\u0590-\u05FF\s'-]/g, ' ').replace(/\s+/g, ' ').trim();
  }
  // Strip the LONGEST phrase that matches at the start, then repeat — so
  // "please find me" wins over "please find" and never leaves a bare "me".
  function stripLeading(s, phrases) {
    var changed = true;
    while (changed) {
      changed = false;
      var best = null;
      for (var i = 0; i < phrases.length; i++) {
        var p = phrases[i];
        if ((s === p || s.indexOf(p + ' ') === 0) && (!best || p.length > best.length)) best = p;
      }
      if (best) { s = s === best ? '' : s.slice(best.length + 1); changed = true; }
    }
    return s;
  }
  // The product words of a query, with the filler before them removed.
  // '' when nothing is left (the query was filler only).
  function cleanQuery(q) {
    var s = norm(q).toLowerCase();
    if (!s) return '';
    var before = s;
    s = stripLeading(s, FILLER_EN);
    s = stripLeading(s, FILLER_HE);
    // an article left after the filler ("find me a red dress" -> "red dress") —
    // only when filler was actually removed, so "an apple" on its own stays as said
    if (s !== before) s = stripLeading(s, ARTICLES);
    // trailing politeness ("shoes please", "shoes for me")
    if (s === 'please' || s === 'for me') return '';
    s = s.replace(/ please$/, '').replace(/ for me$/, '').trim();
    return s;
  }

  function questionFor(cleaned) {
    return "Do you mean you're looking for " + cleaned + '?';
  }
  function rephrasePrompt() {
    return 'Could you say what you are looking for in different words?';
  }

  var YES = { yes: 1, yeah: 1, yep: 1, yup: 1, sure: 1, ok: 1, okay: 1, correct: 1, right: 1, please: 1, go: 1, ahead: 1, 'go ahead': 1, 'yes please': 1, 'כן': 1, 'בסדר': 1, 'נכון': 1 };
  var NO = { no: 1, nope: 1, nah: 1, not: 1, never: 1, stop: 1, cancel: 1, 'no thanks': 1, 'no thank you': 1, 'not now': 1, "don't": 1, dont: 1, 'לא': 1 };
  function parseAnswer(text) {
    var t = norm(text).toLowerCase();
    if (!t) return null;
    if (YES[t] || /^yes\b/.test(t) || /\byes please\b/.test(t) || /\bgo ahead\b/.test(t) || t === 'ok' || t === 'okay' || t === 'sure') return 'yes';
    if (NO[t] || /^no\b/.test(t) || /\bno thanks\b/.test(t) || /\bnot now\b/.test(t)) return 'no';
    return null;
  }

  var pending = null;   // { original, cleaned, args, at } or null — one question at a time, in memory only

  // After a search: returns { question, cleaned } when the app should ask
  // back, or null when it should not (results found, more still coming, a
  // question already open, or no useful cleaned guess).
  function askIfEmpty(args, total, partial) {
    if (partial || total > 0) return null;
    if (pending) return null;   // never ask more than once per search
    var orig = norm((args && args.query) || '').toLowerCase();
    var cleaned = cleanQuery(orig);
    if (!cleaned || cleaned === orig) return null;   // nothing to guess: the query already is the product words
    var saved = {};
    if (args) for (var k in args) saved[k] = args[k];
    pending = { original: orig, cleaned: cleaned, args: saved, at: Date.now() };
    return { question: questionFor(cleaned), cleaned: cleaned };
  }
  function pendingQuestion() {
    return pending ? { original: pending.original, cleaned: pending.cleaned } : null;
  }
  function clearPending() { pending = null; return true; }
  // The person's reply to the question. 'yes' / 'no' clears the question;
  // anything else leaves it open (null) and nothing is guessed.
  // On yes the caller re-searches with args + cleaned as the query.
  function handleReply(text) {
    if (!pending) return null;
    var a = parseAnswer(text);
    if (!a) return null;
    var p = pending;
    pending = null;
    if (a === 'yes') return { answer: 'yes', cleaned: p.cleaned, args: p.args };
    return { answer: 'no' };
  }

  var RULE = 'EMPTY SEARCH — ASK BACK (v38): when search_products returns found 0, do NOT just say nothing was found. The tool result carries a question when one applies: say that question exactly, in the person\'s language, and NOTHING else, then wait — their yes or no comes back to answer_pending. On yes, the re-search runs itself; read its results as usual. On no, ask them once to say what they want in different words. Never ask the question twice for one search, and never ask it when results were found. If the tool result has no question (found 0 but no cleaned guess), say briefly that nothing was found and ask what they would like to find, in different words.';
  function promptSection() { return RULE; }

  var api = { cleanQuery: cleanQuery, questionFor: questionFor, rephrasePrompt: rephrasePrompt, askIfEmpty: askIfEmpty, handleReply: handleReply, pendingQuestion: pendingQuestion, clearPending: clearPending, promptSection: promptSection };
  root.BAIN_EMPTY = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
