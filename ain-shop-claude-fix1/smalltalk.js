/* AIN Shop — bare small talk is never a search (test 128, Dec 21, 2026).
   ONE path for both voice paths (turntalk.js turn-by-turn, ai.js live
   call). Nati's videos: a bare "yeah" was sent off as a search, and a
   bare "hello" was read back as "Hello — right?".
   - kind(text) -> 'greet' | 'ack' | null. The WHOLE utterance must be
     greeting / yes words (plus filler). Yes words come from ONE list:
     BAIN_INTENT.bareAck (intent.js) — this file adds only greetings.
     "hello", "hi there", "hey AIN Shop", "good morning" -> 'greet';
     "yeah", "okay sure", "yes please" -> 'ack';
     "hi I need milk", "yeah, milk" -> null (an item: runs as before).
   - reply(kind, lang, name) -> the one line she says back:
     "Hi Nati, what are you looking for today?" ("Hi, what are you
     looking for today?" with no saved name — never made up). When results
     are already on screen a bare yes gets how to go on with them instead.
   Whether a bare yes ANSWERS an open question (repeat-back, yes/no box,
   "hear more?") is decided by the caller (turntalk openYesNo, ai.js
   askedYesNo) BEFORE asking for a reply; a greeting never answers one.
   The name never leaves the phone: the caller speaks a named reply with
   the phone's own voice.
   window.BAIN_SMALLTALK */
(function (root) {
  'use strict';
  var GREET = { hello: 1, hi: 1, hey: 1, hiya: 1, howdy: 1, heya: 1, 'good morning': 1, 'good afternoon': 1, 'good evening': 1, 'good day': 1,
    'שלום': 1, 'היי': 1, 'הי': 1, 'אהלן': 1, 'בוקר טוב': 1, 'ערב טוב': 1, 'צהריים טובים': 1 };
  // allowed around a greeting, never alone: "hello there", "hi AIN Shop", "hey you"
  var AROUND = { there: 1, ain: 1, shop: 1, ayin: 1, again: 1, everyone: 1, you: 1, oh: 1, um: 1, uh: 1, well: 1, so: 1, 'עין': 1, 'שופ': 1 };

  function norm(s) {
    var t = String(s == null ? '' : s).toLowerCase();
    try { t = t.normalize('NFKD').replace(/[\u0300-\u036f]/g, ''); } catch (e) {}
    // test 136: every script survives ("да", "はい", "نعم" used to normalise to nothing, so kind() gave up before bareAck)
    try { return t.replace(/[^\p{L}\p{N}\s]/gu, ' ').replace(/\s+/g, ' ').trim(); } catch (e2) { return t.replace(/[^a-z0-9\u05d0-\u05ea\s]/g, ' ').replace(/\s+/g, ' ').trim(); }
  }
  function bareAck(text) { try { var I = root.BAIN_INTENT; return !!(I && I.bareAck && I.bareAck(text)); } catch (e) { return false; } }
  function kind(text) {
    var t = norm(text); if (!t) return null;
    var w = t.split(' '); if (w.length > 6) return null;
    var greet = false, rest = [], i = 0;
    while (i < w.length) {
      var two = i + 1 < w.length ? w[i] + ' ' + w[i + 1] : null;
      if (two && GREET[two]) { greet = true; i += 2; continue; }
      if (GREET[w[i]]) greet = true;
      else if (!AROUND[w[i]]) rest.push(w[i]);
      i++;
    }
    if (greet) return !rest.length || bareAck(rest.join(' ')) ? 'greet' : null;   // "hi, yes" is still a greeting; "hi milk" is not
    return bareAck(text) ? 'ack' : null;
  }
  function savedName() { try { var N = root.BAIN_NAME; return (N && N.name && N.name()) || ''; } catch (e) { return ''; } }
  function hasResults() { try { var S = root.BAIN_APP && root.BAIN_APP.S; return !!(S && Array.isArray(S.results) && S.results.length); } catch (e) { return false; } }
  function he(lang) { return String(lang || 'en').slice(0, 2) === 'he'; }
  function reply(k, lang, name) {
    var nm = name == null ? savedName() : name;
    if (he(lang)) {
      if (k === 'ack' && hasResults()) return 'בסדר. אמרו "הבא" כדי לשמוע עוד, או מה עוד אתם מחפשים.';
      return 'היי' + (nm ? ' ' + nm : '') + ', מה אתם מחפשים היום?';
    }
    if (k === 'ack' && hasResults()) return 'Okay. Say next to hear more, or tell me what else you\'re looking for.';
    return 'Hi' + (nm ? ' ' + nm : '') + ', what are you looking for today?';
  }
  var api = { kind: kind, reply: reply, _norm: norm };
  root.BAIN_SMALLTALK = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
