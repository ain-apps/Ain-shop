// Turn-by-turn voice (v43) — the cheap voice path on the phone: the phone's
// own free speech-to-text hears the person, one turn of text goes to
// /api/ai/turn (a tiny fast text model answers), and the phone's own free
// voice (BAIN_CONVO.speak, speechSynthesis outside a call) reads the answer
// back. No live Realtime session is opened, so there is no per-second
// open-mic charge. The big Talk button keeps working the same way: when this
// is on (default) it starts a turn session; when it is off, or when the
// phone has no speech recognition, the button starts the live Realtime call
// exactly as before. Nothing here touches the Realtime code.
// Auto-hangup: the session ends after ~18 seconds of silence (the server
// returns idle_s with every turn; the same idle rule the live call uses is
// NOT duplicated — the live call's session caps still govern Realtime).
// Follow-up references ("the second one", "the cheaper one") are NOT in
// this build — they still need the Realtime path for now.
// v43 interrupt (Nati, Dec 1: "I spoke, did not listen"): the person can
// cut the app off while it reads an answer — tapping the Talk button stops
// the talking at once, and speaking while it reads stops it too, unless
// what the microphone heard is only the app's own voice echoing back
// (same echo check the live call uses, ai.js isEchoOf).
// v43 screen (Nati, Dec 1: the screen went dark mid-use): the screen stays
// on while the app is being used — a turn session, the app talking, a tap —
// and may go dark only after 20 seconds of no use (ai.js BAIN_AWAKE).
(function (root) {
  'use strict';
  var KEY = 'bain:turnvoice';   // 'off' = live Realtime call; anything else = turn-by-turn (default on)
  var IDLE_DEFAULT_S = 18;
  var RESTART_MS = 1000;        // iOS Safari: a 250 ms restart gap was too fast (test link fix #2)
  var STOP_AFTER_GOODBYE_MS = 1500;

  function on() { try { return root.localStorage.getItem(KEY) !== 'off'; } catch (e) { return true; } }
  function setOn(v) { try { root.localStorage.setItem(KEY, v ? 'on' : 'off'); } catch (e) {} }
  function supported() { return !!(root.SpeechRecognition || root.webkitSpeechRecognition); }
  function idleMs(idleS) { var s = Number(idleS) || IDLE_DEFAULT_S; return Math.max(5, Math.min(60, s)) * 1000; }

  // Pure decision: what one turn response means. The browser code performs
  // the side effects; the harness drives this directly.
  // -> {speak, results, stop, error}
  //    speak: the line to read aloud (or null); results: {products, total,
  //    query} to show (or null); stop: the person said stop/goodbye.
  function handleTurn(j) {
    if (!j || typeof j !== 'object') return { speak: null, results: null, stop: false, error: 'bad_response' };
    if (j.error) return { speak: 'The search didn\'t work right now. Please try again.', results: null, stop: false, error: j.error };
    var out = { speak: typeof j.say === 'string' ? j.say : null, results: null, stop: j.command === 'stop', error: null };
    if (j.command === 'search' && j.search && Array.isArray(j.search.products)) {
      out.results = { products: j.search.products, total: j.search.total || j.search.products.length, query: j.search.query || '' };
    }
    return out;
  }

  // ---------- browser session ----------
  var session = null;   // {rec, idleTimer, restartTimer, stopping}
  var origToggle = null;   // the live-call toggle, saved by wrapAI: the fallback when built-in listening is blocked
  var srBlocked = false;   // this session the phone's built-in listening said "not allowed" — skip it and go straight to the live call
  var fallbackTimer = null;   // the delayed switch to the live call after a blocked error
  function A() { return root.BAIN_AI || null; }
  function APP() { return root.BAIN_APP || null; }
  function CONVO() { return root.BAIN_CONVO || null; }
  function S() { var a = APP(); return a && a.S ? a.S : null; }
  function lang() { var s = S(); return (s && s.lang) || 'en'; }
  function status(t) { try { var a = APP(); if (a && a.status) a.status(t); } catch (e) {} }
  function speak(text) { awakeHold(); noteNativeActivity(); var c = CONVO(); if (c && c.speak) { try { c.speak(text); return; } catch (e) {} } try { if (root.BAIN_APP && root.BAIN_APP.announce) root.BAIN_APP.announce(text); } catch (e2) {} }
  function sessionOn() { return !!session; }

  // ---- interrupting the talking (v43) ----
  // Tapping stops the listening session; it must also stop the voice at
  // once. Speaking while the app reads only works if the phone's listener
  // delivers the words while it reads — when it does, the voice stops the
  // moment words arrive, so the person is heard cleanly instead of the app
  // talking over them. What the microphone hears while the app reads is
  // often the app's own voice coming back through the speaker (echo of the
  // words being read): the same echo check the live call uses (ai.js
  // isEchoOf) — 60%+ of the heard words are the words being read, in the
  // same order for 3+ words. A real interruption that reuses the app's
  // words out of order is NOT echo and still cuts in.
  // Dec 3 fix: cancel only while she is actually talking. An
  // unconditional cancel can catch an utterance that never started,
  // which poisons speechSynthesis on iOS — later answers are then
  // silently dropped for the rest of the page session.
  function cancelSpeech() { try { var ss = root.speechSynthesis; if (ss && ss.speaking) ss.cancel(); } catch (e) {} }
  function speakingNow() { try { var ss = root.speechSynthesis; return !!(ss && ss.speaking); } catch (e) { return false; } }
  function lastSpokenText() { try { var c = CONVO(); if (c && c.lastSpoken) { var ls = c.lastSpoken(); return ls && ls.text ? String(ls.text) : ''; } } catch (e) {} return ''; }
  function echoWords(s) { return String(s || '').toLowerCase().replace(/[^\p{L}\p{N}\s]/gu, ' ').split(/\s+/).filter(function (w) { return w.length > 1; }); }
  function isEchoOf(text, ref) {
    var ws = echoWords(text), rs = {}; if (!ws.length || !ref) return false;
    var rw = echoWords(ref); rw.forEach(function (w) { rs[w] = 1; });
    if (ws.filter(function (w) { return rs[w]; }).length / ws.length < 0.6) return false;
    if (ws.length < 3) return true;
    var bi = {}; for (var i = 1; i < rw.length; i++) bi[rw[i - 1] + ' ' + rw[i]] = 1;
    var hit = 0; for (var j = 1; j < ws.length; j++) if (bi[ws[j - 1] + ' ' + ws[j]]) hit++;
    return hit / (ws.length - 1) >= 0.5;
  }
  function isEcho(text) { return isEchoOf(text, lastSpokenText()); }
  // Cut the reading off when the person starts talking (not on echo).
  function bargeIn(text) { if (speakingNow() && text && !isEcho(text)) { cancelSpeech(); return true; } return false; }

  // ---- screen awake: the 20-second rule (v43) ----
  // The screen stays on while the app is being used — a turn session, the
  // app talking, a tap — and may go dark only after 20 seconds of no use.
  // The lock itself lives in ai.js (BAIN_AWAKE: Wake Lock, video fallback);
  // here we only say when it is wanted. hold() while in use; poke() when
  // use stops starts the 20-second countdown.
  function AWAKE() { try { return root.BAIN_AWAKE || null; } catch (e) { return null; } }
  function awakeHold() { try { var w = AWAKE(); if (w && w.on) w.on(); } catch (e) {} }
  function awakePoke() { try { var w = AWAKE(); if (w && w.poke) w.poke(); } catch (e) {} }
  function awakeState() { try { var w = AWAKE(); if (w && w.state) return w.state(); } catch (e) {} return null; }
  // Voice counts as use — no tap is needed. Tell the iPhone wrapper the
  // person is using the app; in a browser there is no handler and this is
  // a no-op. Called on every voice result, every spoken line, every tap.
  function noteNativeActivity() {
    try {
      var m = root.webkit && root.webkit.messageHandlers && root.webkit.messageHandlers.ainActive;
      if (m && m.postMessage) m.postMessage('active');
    } catch (e) {}
  }
  // Any use while a session is on holds the screen; any use after the
  // session ended restarts the 20-second countdown.
  function pokeUse() { noteNativeActivity(); if (sessionOn()) awakeHold(); }
  function bindActivity() {
    var doc = root.document; if (!doc || bindActivity.done) return; bindActivity.done = true;
    function onUse() {
      noteNativeActivity();
      var st = awakeState();
      if (!st || !st.want) return;   // no lock held: nothing to hold or count down
      if (sessionOn()) awakeHold(); else awakePoke();
    }
    ['pointerdown', 'keydown', 'touchstart'].forEach(function (ev) {
      try { doc.addEventListener(ev, onUse, { passive: true }); } catch (e) { try { doc.addEventListener(ev, onUse); } catch (e2) {} }
    });
  }

  function setLabel(listening) {
    var doc = root.document; if (!doc) return;
    var l = doc.getElementById('talkLabel');
    if (listening) { if (l) l.textContent = 'Listening… tap to stop'; return; }
    var a = A(); if (a && a.ui) { try { a.ui(); } catch (e) {} }   // restores "Tap and speak" from ai.js
  }
  function heard(x) { var e = root.document && root.document.getElementById('heard'); if (e) e.textContent = x; }
  function clearIdle() { if (session && session.idleTimer) { try { root.clearTimeout(session.idleTimer); } catch (e) {} session.idleTimer = null; } }
  function armIdle(idleS) {
    if (!session) return;
    clearIdle();
    var ms = idleMs(idleS);
    session.idleTimer = root.setTimeout(function () { stop(true, true); }, ms);   // ~18 s of silence ends the session (a long answer still reading is left to finish)
  }

  function start() {
    if (session) { stop(false); return; }
    var SR = root.SpeechRecognition || root.webkitSpeechRecognition;
    if (!SR) return false;
    cancelSpeech();   // a tap to talk stops any answer still reading
    // Prime speech in the tap itself (iOS: a later speak() with no gesture
    // unlock is silently dropped — test link fix #3).
    // Dec 3 fix: the old prime spoke "." — a punctuation-only utterance
    // can never complete on iOS, so it sits in the speech queue forever
    // and every answer after it queues behind it and never sounds. A
    // real word ("Ready") completes normally.
    try {
      var ss = root.speechSynthesis;
      if (ss && root.SpeechSynthesisUtterance) { var u = new root.SpeechSynthesisUtterance('Ready'); u.volume = 0; ss.speak(u); }
    } catch (e) {}
    try { var B = root.BAIN_BEEPS; if (B && B.prime) B.prime(); } catch (e2) {}
    var rec;
    try { rec = new SR(); } catch (e) { return false; }
    session = { rec: rec, idleTimer: null, restartTimer: null, stopping: false, idleS: IDLE_DEFAULT_S };
    rec.lang = lang();
    rec.continuous = true;
    rec.interimResults = true;
    rec.maxAlternatives = 1;
    rec.onresult = function (ev) {
      if (!session || session.stopping) return;
      pokeUse();   // heard something: that is use — hold the screen
      var finalText = '';
      for (var i = ev.resultIndex; i < ev.results.length; i++) {
        var r = ev.results[i];
        if (r.isFinal) finalText += r[0].transcript;
        else {
          heard(r[0].transcript);
          bargeIn(r[0].transcript);   // the person started talking while the app was reading: stop it at once
        }
      }
      if (finalText.trim()) { heard(finalText.trim()); bargeIn(finalText.trim()); handleFinal(finalText.trim()); }
    };
    rec.onerror = function (ev) {
      var err = ev && ev.error;
      if (err === 'not-allowed' || err === 'service-not-allowed') {
        // The phone's built-in listening is blocked inside this app
        // (in the iPhone app the microphone IS allowed — the block is the
        // speech-recognition service, not the mic). Do not dead-end on
        // "type your search": switch to the live voice call, which uses
        // the microphone the app already has. Only if that call also
        // cannot start does the app offer typing (ai.js says so itself).
        srBlocked = true;
        stop(true);
        if (origToggle) {
          speak("The phone's built-in listening is blocked in this app, so I'll switch to the live voice call instead.");
          if (fallbackTimer) { try { root.clearTimeout(fallbackTimer); } catch (e) {} }
          fallbackTimer = root.setTimeout(function () { fallbackTimer = null; try { origToggle(); } catch (e2) {} }, 1500);
        } else {
          speak('The microphone is blocked for this page. Allow the microphone in your browser settings, or type your search below.');
        }
      }
      // 'no-speech' / 'aborted' / 'network': onend restarts while the session is on
    };
    rec.onend = function () {
      if (!session || session.stopping) return;
      // The mic session ended on its own (a pause, a blip): start it again
      // after 1 s, until the idle timer ends the session.
      session.restartTimer = root.setTimeout(function () {
        if (!session || session.stopping) return;
        try { session.rec.start(); } catch (e) {}
      }, RESTART_MS);
    };
    try { rec.start(); } catch (e) { session = null; return false; }
    try { root.document.body.classList.add('ai-on'); } catch (e3) {}   // beeps.js fires the high beep on this
    setLabel(true);
    status('Listening…');
    awakeHold(); noteNativeActivity();   // the screen stays on for the whole session
    armIdle(IDLE_DEFAULT_S);
    return true;
  }

  function stop(quiet, keepTalking) {
    if (!session) return;
    var s = session; session = null;
    s.stopping = true;
    if (s.idleTimer) { try { root.clearTimeout(s.idleTimer); } catch (e) {} }
    if (s.restartTimer) { try { root.clearTimeout(s.restartTimer); } catch (e) {} }
    try { s.rec.stop(); } catch (e2) {}
    if (!keepTalking) cancelSpeech();   // tapping / hanging up stops the voice at once; the idle timeout lets a long answer finish
    try { root.document.body.classList.remove('ai-on'); } catch (e3) {}   // beeps.js fires the low beep on this
    setLabel(false);
    if (!quiet) status('');
    awakePoke();   // the session is over: the screen may go dark 20 s after the last use
  }

  function handleFinal(text) {
    if (!session) return;
    armIdle(session.idleS);   // something was heard: the silence clock restarts
    var I = root.BAIN_INTENT;
    if (I && I.noise && I.noise(text)) return;   // a cough, a name, background talk — keep listening
    if (I && I.quick) {
      var qk = I.quick(text);
      if (qk === 'stop') { speak('Goodbye.'); root.setTimeout(function () { stop(false); }, STOP_AFTER_GOODBYE_MS); return; }
      if (qk === 'next' || qk === 'back') { readMore(qk); return; }
    }
    if (I && I.speed) {
      var sp = I.speed(text);
      if (sp) { var a = APP(); if (a && a.speedCmd) { var r = a.speedCmd(sp); if (r && r.msg) speak(r.msg); } return; }
    }
    postTurn(text);
  }

  function readMore(dir) {
    var s = S(); if (!s || !Array.isArray(s.results) || !s.results.length) { speak('Nothing to read yet. Say what you would like to find.'); return; }
    var P = root.BAIN_PRICESPEECH;
    if (dir === 'next') {
      var from = s.shown || 0;
      if (from >= s.results.length) { speak('That was the last one.'); return; }
      var chunk = s.results.slice(from, from + 3);
      s.shown = from + chunk.length;
      if (P && P.speakList) speak(P.speakList(chunk, from));
    } else {
      var back = Math.max(0, (s.shown || 3) - 6);
      var chunk2 = s.results.slice(back, back + 3);
      s.shown = back + chunk2.length;
      if (P && P.speakList) speak(P.speakList(chunk2, back));
    }
    try { var a = APP(); if (a && a.render) a.render(); } catch (e) {}
  }

  function turnBody(text) {
    var body = { text: text, lang: lang() };
    try { var L = root.BAIN_LOC; if (L && L.args) { var la = L.args(); if (la) { if (la.zip) body.zip = la.zip; if (la.loc) body.loc = la.loc; } } } catch (e) {}
    try { var P = root.BAIN_PRICELIMIT; if (P && P.getLimit) { var lim = P.getLimit(); if (lim && lim.amount != null) body.max_price = lim.amount; } } catch (e2) {}
    return body;
  }

  function postTurn(text) {
    var body = turnBody(text);
    root.fetch('/api/ai/turn', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })
      .then(function (r) { return r.json(); })
      .then(function (j) {
        if (!session) return;
        var d = handleTurn(j);
        session.idleS = (j && typeof j.idle_s === 'number') ? j.idle_s : IDLE_DEFAULT_S;
        if (d.results) renderResults(d.results);
        if (d.speak) speak(d.speak);
        if (d.error) status(d.speak || '');
        if (d.stop) root.setTimeout(function () { stop(false); }, STOP_AFTER_GOODBYE_MS);
        else armIdle(session.idleS);
      })
      .catch(function () {
        if (!session) return;
        speak('The search didn\'t work right now. Please try again.');
        armIdle(session.idleS);
      });
  }

  function renderResults(r) {
    var s = S(); if (!s) return;
    var list = r.products.slice();
    try { var F = root.BAIN_FAVORITES; if (F && F.isFavorite) list.sort(function (a, b) { return (F.isFavorite(b.store) ? 1 : 0) - (F.isFavorite(a.store) ? 1 : 0); }); } catch (e) {}
    s.results = list;
    s.total = r.total;
    s.query = { query: r.query };
    s.shown = Math.min(3, list.length);
    s.partial = false;
    try { var C = CONVO(); if (C && C.rememberSearch) C.rememberSearch(r.query, list); } catch (e2) {}
    try { var a = APP(); if (a && a.render) a.render(); } catch (e3) {}
  }

  // ---------- the Talk button ----------
  function wrapAI() {
    var a = A(); if (!a || !a.toggle || a._turnWrapped) return;
    var orig = a.toggle.bind(a);
    origToggle = orig;   // the fallback target when built-in listening is blocked
    a.toggle = function () {
      if (fallbackTimer) { try { root.clearTimeout(fallbackTimer); } catch (e) {} fallbackTimer = null; }   // a fresh tap cancels a pending switch
      if (a.active && a.active()) return orig();        // a live call is on: the tap ends it, as before
      if (sessionOn()) { stop(false); return; }          // tap stops the listening AND the talking at once
      if (speakingNow()) { cancelSpeech(); return; }     // the session is over but an answer is still reading: tap stops it; a second tap starts listening
      if (on() && supported() && !srBlocked) { if (start()) return; }   // blocked before: straight to the live call, no repeat dead end
      return orig();                                     // off, or no speech recognition, or blocked: the live call, as before
    };
    a._turnWrapped = true;
  }

  // ---------- the setting in the Settings dialog (English + Hebrew; other languages show English) ----------
  var TEXTS = {
    en: { h: 'Cheaper voice (turn-by-turn)', hint: 'Your phone listens, a small fast model answers, and your phone reads it back — no live call, so each turn costs almost nothing.', on: 'On', off: 'Off' },
    he: { h: 'קול חסכוני', hint: 'הטלפון מקשיב, מודל קטן ומהיר עונה, והטלפון מקריא בחזרה — בלי שיחה חיה, כך שכל תור עולה כמעט כלום.', on: 'מופעל', off: 'כבוי' }
  };
  function dlgLang() {
    var d = root.document, l = '';
    try {
      var dlg = d && d.getElementById('langDlg'); if (dlg) l = dlg.getAttribute('lang') || '';
      if (!l && d && d.documentElement) l = d.documentElement.getAttribute('lang') || '';
    } catch (e) {}
    return String(l || 'en').slice(0, 2) === 'he' ? 'he' : 'en';
  }
  function texts() {
    var doc = root.document; if (!doc) return;
    var sec = doc.getElementById('turnSec'); if (!sec) return;
    var tx = TEXTS[dlgLang()], cur = on();
    var h = doc.getElementById('turnH'); if (h) h.textContent = tx.h;
    var hint = doc.getElementById('turnHint'); if (hint) hint.textContent = tx.hint;
    Array.prototype.forEach.call(sec.querySelectorAll('button[data-turn]'), function (b) {
      var k = b.getAttribute('data-turn');
      b.textContent = tx[k === 'off' ? 'off' : 'on'];
      b.setAttribute('aria-pressed', ((k === 'off') !== cur) ? 'true' : 'false');
    });
  }
  function bindSettings() {
    var doc = root.document; if (!doc) return;
    var sec = doc.getElementById('turnSec'); if (!sec) return;
    Array.prototype.forEach.call(sec.querySelectorAll('button[data-turn]'), function (b) {
      b.addEventListener('click', function (e) {
        e.stopPropagation();
        var want = b.getAttribute('data-turn') !== 'off';
        setOn(want); texts();
        try { var A2 = APP(); if (A2 && A2.announce) A2.announce(want ? 'Cheaper voice on.' : 'Cheaper voice off. The live call is back on.'); } catch (err) {}
      });
    });
    texts();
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

  function bind() {
    wrapAI();
    bindSettings();
    bindActivity();   // any tap / key counts as use for the 20-second screen rule
  }

  var api = { on: on, setOn: setOn, supported: supported, idleMs: idleMs, handleTurn: handleTurn,
    start: start, stop: stop, active: sessionOn, _bind: bind, _wrapAI: wrapAI, _texts: texts,
    _srBlocked: function () { return srBlocked; },
    _isEchoOf: isEchoOf, _cancelSpeech: cancelSpeech, _speakingNow: speakingNow, _bargeIn: bargeIn,
    _awakeHold: awakeHold, _awakePoke: awakePoke, _pokeUse: pokeUse };
  root.BAIN_TURNTALK = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;

  if (typeof root.document !== 'undefined') {
    if (root.document.readyState === 'loading') root.document.addEventListener('DOMContentLoaded', bind);
    else bind();
  }
})(typeof window !== 'undefined' ? window : globalThis);
