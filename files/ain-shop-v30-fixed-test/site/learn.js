/* AIN Shop — "set to learn" (TEST COPY ONLY, v31, 2026-12-02).
   Search also learns from ORDINARY searches — not just reported mistakes.
   How it works, in order:
     1. CAPTURE (automatic): when someone picks an item (taps Buy / opens
        the store page, by tap or by voice), a learning record is saved ON
        THIS PHONE ONLY (localStorage, no server, no personal data) — the
        query they said and the product they picked. app.js calls
        BAIN_LEARN.recordPick() next to the existing BAIN_HIST.record().
     2. CHECK (automatic): each record is checked against the real search
        rules (learn-loop.mjs): would relevant() + the category filter have
        found the picked item for that query? If yes, the system already
        understood — no rule needed. If no, the wording was off and the
        pick proves what the person really meant.
     3. SUGGEST (automatic), APPLY (human only): suggest() drafts the
        exact rule that would make the search find that item next time
        (a word form / synonym in _worker.js) and puts it on the review
        list with status "pending-review". NOTHING here changes _worker.js
        or what any other user sees. A person approves the rule, edits the
        code, re-runs the tests, and the rule only reaches everyone in a
        future approved update (1.0.1).
   USER RULE (same as the teaching loop, Nov 29): every learned change
   still waits for HIS yes/no before it changes results for anyone. A
   record is never shared, never uploaded, never applied automatically.
   What is never stored: names, emails, addresses, ZIPs, card details,
   order history, or anything the user typed besides the search query
   and the product title picked. Records are capped at 200; oldest drop. */
(function () {
  'use strict';
  var KEY = 'ainshop.learn.cases.v1';
  var MAX_CASES = 200;
  var MAX_TITLE = 160;
  var STOP = { the: 1, and: 1, for: 1, from: 1, with: 1, a: 1, an: 1, of: 1, to: 1, in: 1, on: 1, my: 1 };

  function clean(s) { return String(s == null ? '' : s).replace(/\s+/g, ' ').trim().slice(0, MAX_TITLE); }
  function load() {
    try { var v = JSON.parse(localStorage.getItem(KEY) || '[]'); return Array.isArray(v) ? v : []; } catch (e) { return []; }
  }
  function saveAll(list) { try { localStorage.setItem(KEY, JSON.stringify(list.slice(-MAX_CASES))); return true; } catch (e) { return false; } }
  function idFor(query, pickedTitle) { return 'l-' + String(query + '|' + pickedTitle).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 80); }
  function words(s) {
    return String(s || '').toLowerCase().replace(/[^a-z0-9 ]/g, ' ').split(/\s+/)
      .filter(function (w) { return w.length > 2 && !STOP[w]; })
      .map(function (w) { return w.replace(/ies$/, 'y').replace(/s$/, ''); });
  }

  // Record one ordinary pick: what was searched + what was picked.
  // p is a search result ({ title, store, url, ... }); query is the search
  // text from app.js (S.query.query). Silent no-op when either is missing.
  function recordPick(query, p) {
    var q = clean(query), title = p ? clean(p.title) : '';
    if (!q || !title) return null;
    var rec = {
      id: idFor(q, title),
      date: new Date().toISOString().slice(0, 10),
      query: q,
      picked_title: title,
      picked_store: p.store ? clean(p.store).slice(0, 60) : '',
      source: 'ordinary-search',
      status: 'pending-review'
    };
    var list = load();
    if (list.some(function (r) { return r.id === rec.id; })) return rec; // already captured: do not duplicate
    list.push(rec);
    while (list.length > 200) list.shift(); // cap: keep the newest 200, drop the oldest first (this phone only)
    saveAll(list);
    return rec;
  }

  // Draft the rule that would make this pick findable. SUGGESTION ONLY —
  // text on the review list, never applied by this file. The browser copy
  // is a best guess from the words alone; learn-loop.mjs checks it against
  // the real worker functions, and a human always checks it.
  function suggest(rec) {
    var q = String(rec.query || '').toLowerCase();
    var t = String(rec.picked_title || '').toLowerCase();
    if (!q || !t) return null;
    var qw = words(q), tw = words(t);
    var covered = qw.length && qw.every(function (w) { return tw.indexOf(w) >= 0; });
    if (covered) {
      return { type: 'already-understood', file: 'site/_worker.js', status: 'pending-review',
        rule: 'No new rule needed: every word of "' + rec.query + '" already appears in "' +
          rec.picked_title + '", so the search already finds this pick. Keep the record as proof the wording works.' };
    }
    var missing = qw.filter(function (w) { return tw.indexOf(w) < 0; });
    return { type: 'word-form', file: 'site/_worker.js', status: 'pending-review',
      rule: 'SYNONYM_GROUPS / word forms in _worker.js: "' + rec.picked_title + '" was picked for "' +
        rec.query + '", but the query word(s) "' + missing.join(', ') + '" do not match the title. ' +
        'Add the word form that makes this title count for this query (e.g. a brand/model word for the product kind), ' +
        'then verify with relevant() and re-run the 509 tests. Do NOT apply without the user\'s yes — it changes results for everyone.' };
  }

  function reviewList() { return load().map(function (r) { return { id: r.id, date: r.date, query: r.query, picked_title: r.picked_title, picked_store: r.picked_store, suggestion: suggest(r), status: r.status }; }); }
  function exportJSON() { return JSON.stringify(load(), null, 2); }

  window.BAIN_LEARN = { recordPick: recordPick, suggest: suggest, reviewList: reviewList, exportJSON: exportJSON, load: load };
})();
