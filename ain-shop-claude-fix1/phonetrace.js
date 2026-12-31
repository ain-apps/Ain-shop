/* AIN Shop test 145 (item 2) — phone-test trace: he says "that was wrong", the app saves a trace.
   Nati phone-tests by voice. When an answer is wrong he says "that was wrong" (or "that's wrong",
   "wrong answer", Hebrew "זה לא נכון" / "טעות"). The app then, at once:
     1. makes a short trace code anyone can say back (5 letters/digits, no look-alikes: "K 7 M 3 P"),
     2. saves on THIS phone (localStorage 'bain:phonetraces', last 30) what just happened: build,
        platform, mode, what he asked, the top results (title / price / store), and the call's own
        event log tail (ai.js trace — events, not audio),
     3. on the TEST site only, posts it to /api/test/trace (the worker refuses unless TEST_LIMITS=1),
     4. says the code: "Saved. Trace code K, 7, M, 3, P." — nothing else changes, no search runs.
   "that one was wrong" / "number 2 was wrong" stay with feedback.js (a verdict about one result).
   Android: data/PhoneTrace.kt (same words, same code alphabet, same line; parity/phonetrace.json). */
(function (root) {
  'use strict';
  var KEY = 'bain:phonetraces', MAX = 30;
  var ALPHA = 'ACEFHJKLMNPRTUWXY347';   // no 0/O, 1/I/L-look-alikes, B/8, S/5, G/6, Z/2, D, V, Q, 9
  var RE_EN = /^(?:(?:no|nope|hey|ain shop|okay|ok)\s+){0,3}(?:that was wrong|thats wrong|that is wrong|that was the wrong (?:answer|one|thing|item|result)s?|wrong answer|that answer was wrong|that was not right|thats not right|that is not right|you got that wrong|you got it wrong|mark that wrong|mark that as wrong|that was a mistake|thats a mistake)(?:\s+again)?$/;
  var RE_HE = /^(?:זה היה לא נכון|זה לא נכון|זה היה שגוי|טעות|זאת טעות|זו טעות)$/;
  function norm(s) {
    return String(s == null ? '' : s).toLowerCase().replace(/[’‘`']/g, '').replace(/[^\p{L}\p{N}\s]/gu, ' ').replace(/\s+/g, ' ').trim();
  }
  function match(text) { var t = norm(text); return !!t && t.length <= 60 && (RE_EN.test(t) || RE_HE.test(t)); }
  function newId(rnd) {
    rnd = rnd || Math.random; var s = '';
    for (var i = 0; i < 5; i++) s += ALPHA.charAt(Math.floor(rnd() * ALPHA.length) % ALPHA.length);
    return s;
  }
  function spell(id) { return String(id).split('').join(', '); }
  function line(id, lang) {
    if (String(lang || '').slice(0, 2) === 'he') return 'נשמר. קוד המעקב: ' + spell(id) + '.';
    return 'Saved. Trace code ' + spell(id) + '.';
  }
  function platform() {
    try { var ua = (root.navigator && root.navigator.userAgent) || ''; return /iPhone|iPad|iPod/.test(ua) ? 'iphone' : /Android/.test(ua) ? 'android-web' : 'web'; } catch (e) { return 'web'; }
  }
  function snapshot(id, said, mode) {
    var A = root.BAIN_APP, S = (A && A.S) || {}, AI = root.BAIN_AI, VM = root.BAIN_VOICEMODE, st = AI && AI._state;
    return {
      id: id, at: new Date().toISOString(), build: (VM && VM.BUILD) || '', platform: platform(), mode: mode || '', lang: S.lang || '', lang_changes: (A && A.langLog ? A.langLog() : []).slice(-10),
      said: String(said || '').slice(0, 120),
      query: (S.query && S.query.query) || '',
      results: (S.results || []).slice(0, 5).map(function (r) { return { title: String(r.title || r.name || '').slice(0, 140), price: r.price == null ? null : r.price, store: String(r.store || r.source || '').slice(0, 60) }; }),
      log: st && st.log ? st.log.slice(-60).map(function (x) { return String(x).slice(0, 200); }) : [],
    };
  }
  function saved() { try { var a = JSON.parse(root.localStorage.getItem(KEY) || '[]'); return Array.isArray(a) ? a : []; } catch (e) { return []; } }
  function keep(t) { try { var a = saved(); a.push(t); while (a.length > MAX) a.shift(); root.localStorage.setItem(KEY, JSON.stringify(a)); return true; } catch (e) { return false; } }
  function post(t) {
    try {
      if (typeof root.fetch !== 'function') return;
      root.fetch('/api/test/trace', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(t), keepalive: true }).catch(function () {});
    } catch (e) {}
  }
  function lang() { try { return (root.BAIN_APP && root.BAIN_APP.S && root.BAIN_APP.S.lang) || 'en'; } catch (e) { return 'en'; } }
  // commands.js entry: true when handled (never a search)
  function command(text, speak, mode) {
    if (!match(text)) return false;
    var id = newId(), t = snapshot(id, text, mode);
    keep(t); post(t);
    var l = line(id, /[\u0590-\u05ff]/.test(String(text)) ? 'he' : lang());
    try { if (typeof speak === 'function') speak(l); else if (root.BAIN_APP && root.BAIN_APP.sayNative) root.BAIN_APP.sayNative(l); } catch (e) {}
    return true;
  }
  var api = { match: match, newId: newId, line: line, spell: spell, snapshot: snapshot, saved: saved, command: command, KEY: KEY, ALPHA: ALPHA, norm: norm };
  root.BAIN_PHONETRACE = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
