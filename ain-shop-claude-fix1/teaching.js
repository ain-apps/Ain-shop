/* AIN Shop — teaching loop (TEST COPY ONLY, v31).
   One person's correction can improve search for everyone — safely.
   How it works, in order:
     1. CAPTURE (automatic): when someone reports a mistake, a teaching
        record is saved ON THIS PHONE ONLY (localStorage, no server, no
        personal data) — the query they said and the wrong product shown.
        The email to ainshop.accessible@gmail.com still goes out
        exactly as before; this only adds the local record.
     2. TEST (automatic): each record becomes a test case. Running
        teaching-loop.mjs re-runs the 509 local tests plus every teaching
        case and reports pass/fail for each one. No live searches.
     3. SUGGEST (automatic), APPLY (human only): suggest() drafts the
        exact rule that would fix a case (synonym, category exclusion,
        mention-noun, or intent.js mishearing fix) and puts it on the
        review list with status "pending-review". NOTHING here changes
        _worker.js, intent.js, or what any other user sees. A person
        approves the rule, edits the code, re-runs the tests, and the
        rule only reaches everyone in a future approved update (1.0.1).
   What is never stored: names, emails, addresses, ZIPs, card details,
   order history, or anything the user typed besides the search query
   and the product title shown. Records are capped at 200; oldest drop. */
(function () {
  'use strict';
  var KEY = 'ainshop.teaching.cases.v1';
  var MAX_CASES = 200;
  var MAX_TITLE = 160;

  function clean(s) { return String(s == null ? '' : s).replace(/\s+/g, ' ').trim().slice(0, MAX_TITLE); }
  function load() {
    try { var v = JSON.parse(localStorage.getItem(KEY) || '[]'); return Array.isArray(v) ? v : []; } catch (e) { return []; }
  }
  function saveAll(list) { try { localStorage.setItem(KEY, JSON.stringify(list.slice(-MAX_CASES))); return true; } catch (e) { return false; } }
  function idFor(query, wrongTitle) { return 't-' + String(query + '|' + wrongTitle).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 80); }

  // Build a teaching record from what the app already knows: the current
  // search (BAIN_CORR.context() prints "Search: …" / "Product: …").
  function tempMode() { try { var P = window.BAIN_PROFILE; return !!(P && P.temporary && P.temporary()); } catch (e) { return false; } }   // test 140 round 2
  function recordFromCorrection() {
    if (tempMode()) return null;   // temporary mode saves nothing
    try {
      var ctx = (window.BAIN_CORR && BAIN_CORR.context) ? BAIN_CORR.context() : '';
      var q = '', wrong = '';
      ctx.split('\n').forEach(function (line) {
        if (line.indexOf('Search: ') === 0) q = clean(line.slice(8));
        if (line.indexOf('Product: ') === 0) wrong = clean(line.slice(9).split(' — ')[0]);
      });
      if (!q || !wrong) return null;
      return record({ query: q, wrong_title: wrong, source: 'report-a-mistake' });
    } catch (e) { return null; }
  }

  function record(c) {
    if (tempMode()) return null;
    var rec = {
      id: idFor(c.query, c.wrong_title),
      date: new Date().toISOString().slice(0, 10),
      query: clean(c.query),
      wrong_title: clean(c.wrong_title),
      correct_title: clean(c.correct_title || ''),
      source: c.source || 'report-a-mistake',
      status: 'pending-review'
    };
    if (!rec.query || !rec.wrong_title) return null;
    // Personal only (build 122): if the right product is known, this
    // phone remembers his phrasing -> that product for next time.
    // The shared rule below still waits for his yes/no; nothing here
    // changes anyone else's app.
    if (rec.correct_title) { try { learnPhrase(rec.query, rec.correct_title, 'correction-personal'); } catch (e) {} }
    var list = load();
    if (list.some(function (r) { return r.id === rec.id; })) return rec; // already captured: do not duplicate
    list.push(rec); saveAll(list);
    return rec;
  }

  // Draft the rule that would fix this case. This is a SUGGESTION only —
  // it is text on the review list, never applied by this file.
  // USER RULE: nothing from a correction is ever shared to anyone else
  // automatically. Each correction is brought to him in chat, spoken and
  // written — what was said, what was wrong, the exact rule — for a
  // yes/no on that one correction. The corrections email alone is not
  // how he sees them. A rule reaches everyone only after his yes on
  // that correction AND a future approved update (1.0.1).
  // The same logic lives in teaching-loop.mjs (Node), which can check it
  // against the real worker functions; this browser copy is a best guess
  // from the words alone, so a human always checks it.
  function suggest(rec) {
    var q = String(rec.query || '').toLowerCase();
    var w = String(rec.wrong_title || '').toLowerCase();
    if (!q || !w) return null;
    // Wrong product is a different kind of thing than the query asked for.
    var wrongKind = /bathing suit|swimsuit|swim suit/.test(w) ? 'swimwear'
      : /dog food|cat litter|pet food/.test(w) ? 'pets'
      : /water pump|garden hose|car tire/.test(w) ? 'tools'
      : /candle/.test(w) ? 'home (candle)'
      : /coffee mug|mug/.test(w) ? 'kitchen'
      : /laptop stand|desk lamp|chair/.test(w) ? 'home'
      : null;
    if (wrongKind) {
      return { type: 'category-exclusion', file: 'site/_worker.js', status: 'pending-review',
        rule: 'filterSearchResults() must remove "' + rec.wrong_title + '" for query "' + rec.query +
          '" — title category is ' + wrongKind + ', query category is different. ' +
          'Check CATEGORIES / categoryMatches() in _worker.js covers this pair; if not, add the trigger phrase.' };
    }
    if (/scented|flavored|print|shaped|soak|bath/.test(w)) {
      return { type: 'mention-noun', file: 'site/_worker.js', status: 'pending-review',
        rule: 'MENTION_NOUNS in _worker.js: the query word is only mentioned in "' + rec.wrong_title +
          '" — add the word after the head noun to MENTION_NOUNS so relevant() rejects it.' };
    }
    return { type: 'synonym', file: 'site/_worker.js', status: 'pending-review',
      rule: 'SYNONYM_GROUPS in _worker.js: add the synonym / word form that makes "' + rec.query +
        '" match the right product and not "' + rec.wrong_title + '". Verify with relevant() first.' };
  }

  function reviewList() { return load().map(function (r) { return { id: r.id, date: r.date, query: r.query, wrong_title: r.wrong_title, suggestion: suggest(r), status: r.status }; }); }
  function exportJSON() { return JSON.stringify(load(), null, 2); }

  // ---- Personal phrasing memory (build 122) ----
  // "It should slowly learn my way of searching and learn me." When the
  // app understands a person's own way of saying a request (their
  // words -> the understood search), that pairing is remembered ON
  // THIS PHONE ONLY and applied next time they say it that way —
  // including the same words in a different order. This is personal:
  // it is never uploaded, never shared, and never changes anyone
  // else's app. It is deliberately separate from the teaching loop
  // above: a correction meant for EVERYONE still waits for his yes/no
  // in chat, spoken and written, before it goes to anyone else.
  // intent.js reads the same key in fix(), so every existing caller
  // (typed, turn-by-turn, live call) gets the learned phrasing with
  // no other wiring. Cap 200 pairings, oldest drop.
  var PHRASE_KEY = 'ainshop.teaching.phrases.v1';
  var MAX_PHRASES = 200;
  var PHRASE_FILLER = { uh: 1, um: 1, er: 1, hmm: 1, please: 1, thanks: 1, thank: 1, like: 1, just: 1, really: 1, very: 1, maybe: 1 };
  function phraseKey(s) {
    var t = String(s == null ? '' : s).toLowerCase();
    try { t = t.normalize('NFKD'); } catch (e) {}
    t = t.replace(/[\u0300-\u036f]/g, '').replace(/[\u0591-\u05c7]/g, '')
      .replace(/[’'`´]/g, '').replace(/[^\p{L}\p{N}]+/gu, ' ');
    return t.replace(/\s+/g, ' ').trim();
  }
  function phraseWords(s) {
    return phraseKey(s).split(' ').filter(function (w) { return w && !PHRASE_FILLER[w]; });
  }
  function loadPhrases() {
    try { var v = JSON.parse(localStorage.getItem(PHRASE_KEY) || '[]'); return Array.isArray(v) ? v : []; } catch (e) { return []; }
  }
  function savePhrases(list) {
    if (tempMode()) return false;
    try { localStorage.setItem(PHRASE_KEY, JSON.stringify(list.slice(-MAX_PHRASES))); return true; } catch (e) { return false; }
  }
  // Remember: this person says `said`, and it means `understood`.
  // Called only with a pairing the app actually understood (canonical
  // search / AI understanding / a pick), never guessed here.
  function learnPhrase(said, understood, source) {
    var s = clean(said), u = clean(understood);
    if (!s || !u) return null;
    var key = phraseKey(s);
    if (!key || key === phraseKey(u)) return null; // nothing to learn
    var list = loadPhrases();
    for (var i = 0; i < list.length; i++) {
      if (list[i].key === key) {
        list[i].understood = u;
        list[i].count = (list[i].count || 1) + 1;
        list[i].date = new Date().toISOString().slice(0, 10);
        savePhrases(list);
        return list[i];
      }
    }
    var rec = { key: key, said: s, understood: u, count: 1,
      date: new Date().toISOString().slice(0, 10),
      source: source || 'understood-search', status: 'personal-only' };
    list.push(rec); savePhrases(list);
    return rec;
  }
  // Recall: exact phrasing, or the same words in any order (filler
  // words ignored) — his way of saying it, not one exact string.
  function recallPhrase(said) {
    var key = phraseKey(said);
    if (!key) return null;
    var words = phraseWords(said).slice().sort().join(' ');
    var list = loadPhrases();
    for (var i = 0; i < list.length; i++) {
      if (list[i].key === key) return list[i].understood;
    }
    if (words) {
      for (var j = 0; j < list.length; j++) {
        if (phraseWords(list[j].said).slice().sort().join(' ') === words) return list[j].understood;
      }
    }
    return null;
  }
  function applyPersonalPhrasing(text) {
    var hit = recallPhrase(text);
    return hit || text;
  }
  function forgetPhrase(said) {
    var key = phraseKey(said);
    var list = loadPhrases().filter(function (r) { return r.key !== key; });
    savePhrases(list);
    return list.length;
  }
  function personalPhrases() { return loadPhrases(); }
  function clearPersonalPhrases() { savePhrases([]); return 0; }

  window.BAIN_TEACH = { record: record, recordFromCorrection: recordFromCorrection, suggest: suggest, reviewList: reviewList, exportJSON: exportJSON, load: load,
    learnPhrase: learnPhrase, recallPhrase: recallPhrase, applyPersonalPhrasing: applyPersonalPhrasing,
    forgetPhrase: forgetPhrase, personalPhrases: personalPhrases, clearPersonalPhrases: clearPersonalPhrases,
    PHRASE_KEY: PHRASE_KEY };
})();
