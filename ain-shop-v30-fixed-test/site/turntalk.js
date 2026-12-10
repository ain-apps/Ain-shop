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
// Dec 3 (the 11:48 AM video): the app can sit on "Listening…"
// forever when the phone's built-in listening starts but never delivers
// a word — no result, no error, no end — in the iPhone app's web view.
// The Dec 3 speech fix did not cause this (listening was already dead
// in the app before it), and the 18-second idle timer only ends the
// session silently, with no word spoken and no fallback.
// ROOT CAUSE (Dec 3, the user checked his own phone): it is NOT the
// permission — Settings → Privacy & Security → Speech Recognition
// lists AIN Shop and the switch is ON. The same code listens fine in
// Safari on his iPhone. It is the web view itself: WebKit bug 321436
// (iOS 26.6, reproduced on iOS 27.0 on an iPhone 17 — his exact phone)
// — after any audio plays, webkitSpeechRecognition starts but never
// delivers a word, no result, no error, no end, because WebKit fails
// to hand the audio session back to PlayAndRecord and the recognizer
// never gets a mic buffer. The app speaks constantly (and the wrapper
// holds an active PlayAndRecord / voiceChat audio session from launch),
// so the deadlock is near-certain here, while Safari manages its own
// session and keeps working.
// SO: inside the app the page no longer starts with the web listener
// at all. When the iPhone wrapper bridge exists, the tap goes straight
// to the phone's own listener (ainNativeListen — the wrapper's
// SpeechAnalyzer / SFSpeechRecognizer, which owns its own audio engine
// and never goes through WebKit). The web listener is only the fallback
// if the native one errors, and the 10-second watchdog still stands
// guard over any listener that starts but stays silent: a silent one
// hands over out loud, first to the other listener, then to the live
// voice call. Which backend is dead is remembered for the rest of the
// page session, so the next tap goes straight to one that works. A
// session that HAS heard a word is alive — the watchdog stands down and
// the idle timer governs silence, as before.
// Dec 10 fast start (his own video test: tap -> live call ~16 s, 10 s of
// it silence, the app never spoke once in 51 s): the beep, the label and
// the timers now wait for the mic-live moment (native onStarted / web
// rec.onstart), exactly as build 110 does on the live site — the beep
// means the mic is truly live, not just that a tap was taken. At that
// moment the app also speaks one short line ("I'm listening…"), so a
// blind listener knows to speak now instead of waiting in silence. If
// he still says nothing, a spoken nudge comes at 5 s and the handover
// at 10 s — no silent stretch longer than 5 s. The app's own lines are
// never mistaken for his words: a final transcript matching the last
// system line is dropped, and it never disarms the watchdog.
(function (root) {
  'use strict';
  var KEY = 'bain:turnvoice';   // 'off' = live Realtime call; anything else = turn-by-turn (default on)
  var IDLE_DEFAULT_S = 18;
  var WATCHDOG_MS = 10000;      // a started listener that hears nothing for this long hands over
  var NUDGE_MS = 5000;        // Dec 10 fast start: a spoken nudge at 5 s, then the handover at 10 s — no silent stretch longer than 5 s
  // Dec 10 fast start: the one short line spoken the moment the mic is
  // live ("I'm listening…"), and the nudge when he still says nothing.
  // English + Hebrew, like TEXTS below; every other language hears English.
  var LISTEN_LINES = { en: "I'm listening. What would you like to buy?", he: 'אני מקשיב. מה תרצה לקנות?' };
  var NUDGE_LINES = { en: 'Still listening — just say what you want to buy.', he: 'אני עדיין מקשיב — פשוט תגיד מה אתה רוצה לקנות.' };
  function listenLine() {
    // Dec 10 name greeting (name.js, on this phone only): the greeting
    // IS the listen line — it asks what to buy, in 2–3 s that double as
    // warm-up. First run it asks the name instead; BAIN_NAME absent
    // (an old cached page) falls back to the plain listen line.
    var N = root.BAIN_NAME;
    if (N) {
      if (!N.asked()) return N.askLine(lang());
      return N.greetLine(lang());
    }
    return LISTEN_LINES[lang()] || LISTEN_LINES.en;
  }
  function nudgeLine() { return NUDGE_LINES[lang()] || NUDGE_LINES.en; }
  // The app's own system lines (the listen line, the nudge) are never
  // his words: a final transcript matching one is dropped, and it never
  // disarms the watchdog. Narrow on purpose — only the exact system
  // lines are checked, never any answer the app read back, so the
  // person repeating a product name they just heard still works.
  function isSysLine(text) { return !!(session && session.sysLine && text && isEchoOf(text, session.sysLine)); }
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
  var webDead = false;        // this page session proved the web listener starts but never delivers — skip it next tap
  var nativeDead = false;     // this page session proved the wrapper's own listener stays silent or errors — skip it next tap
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
  // ---- the iPhone wrapper's own listener (Dec 3: now the FIRST choice) ----
  // The wrapper exposes a native speech listener on the
  // webkit.messageHandlers.ainNativeListen bridge: the page posts
  // {action:'start', locale} / {action:'stop'}, and the wrapper answers
  // by calling window.BAIN_NATIVE_LISTEN.onResult / .onError /
  // .onStarted / .onStopped. The page used to rely entirely on
  // webkitSpeechRecognition inside the web view, which starts but never
  // delivers a word there (WebKit bug 321436 — see the header). So when
  // the bridge exists, the tap goes to the phone's own listener first;
  // the web listener is only the fallback if the native one errors, and
  // the watchdog still guards any listener that starts but stays silent.
  function nativeBridge() {
    try {
      var m = root.webkit && root.webkit.messageHandlers && root.webkit.messageHandlers.ainNativeListen;
      return (m && typeof m.postMessage === 'function') ? m : null;
    } catch (e) { return null; }
  }
  function nativePost(msg) {
    var m = nativeBridge();
    if (m) { try { m.postMessage(msg); } catch (e) {} }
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

  // ---- the started-but-silent watchdog (Dec 3 fix) ----
  // Armed when a listener starts; the FIRST word heard disarms it for
  // that session (the listener proved it can hear — silence after that
  // is the idle timer's job). If nothing is ever heard, the session
  // hands over instead of sitting silent until the idle timer: web ->
  // the wrapper's own listener, native -> the live voice call. The
  // handover is always spoken out loud, so the person is never left
  // wondering why nothing happens.
  function clearWatchdog() { if (session && session.watchdogTimer) { try { root.clearTimeout(session.watchdogTimer); } catch (e) {} session.watchdogTimer = null; } }
  function armWatchdog() {
    if (!session) return;
    clearWatchdog();
    // Dec 10 fast start: the first leg is the nudge (5 s). If he still
    // says nothing, speak the nudge once and re-arm for the remaining
    // 5 s — the handover still lands at 10 s, as before, but no silent
    // stretch is longer than 5 s. The nudge is a system line: the echo
    // guard keeps it from disarming the watchdog by being heard back.
    var first = !session.nudged;
    session.watchdogTimer = root.setTimeout(function () {
      if (!session || session.stopping) return;
      if (session.heardAny) return;   // heard a word: alive — the idle timer governs
      if (first) {
        session.nudged = true;
        var line = nudgeLine(); session.sysLine = line; speak(line);
        armWatchdog();
        return;
      }
      if (session.mode === 'native') { nativeDead = true; switchToLiveCall(); return; }
      webDead = true;
      if (!nativeDead && nativeBridge()) switchToNative();
      else switchToLiveCall();
    }, first ? NUDGE_MS : WATCHDOG_MS - NUDGE_MS);
  }
  // ---- the mic-live moment (Dec 10 fast start; build 110 on the live site) ----
  // The beep, the "Listening…" label and the timers all belong here —
  // when the listener reports it is actually live (native onStarted /
  // web rec.onstart) — not at tap time. The watchdog and the idle
  // timer are re-armed here, so the 10 s counts from mic-live, not
  // from the tap. The app also speaks one short line at once, so a
  // blind listener knows to speak now. Guard: a session that already
  // ended does nothing. Guard: the line is spoken once per session —
  // a handover to the other listener already told him what is happening.
  function micLive(engine) {
    if (!session) return;
    session.micLive = true;
    if (engine) session.engine = engine;
    try { root.document.body.classList.add('ai-on'); } catch (e) {}   // beeps.js fires the high beep on this
    setLabel(true);
    status('Listening…');
    awakeHold(); noteNativeActivity();
    if (!session.listenSaid) {
      session.listenSaid = true;
      var line = listenLine(); session.sysLine = line;
      // Dec 10 name greeting: the first-run ask needs an answer back —
      // the next final transcript is the name (or "skip"), not a search.
      var N0 = root.BAIN_NAME;
      session.expectingName = !!(N0 && !N0.asked());
      speak(line);
    }
    armIdle(session.idleS);
    if (!session.heardAny) armWatchdog();
  }
  function switchToNative() {
    if (!session) return;
    // Stop the dead web listener without ending the session: the person
    // is still talking to the app, just on the phone's own listener now.
    clearWatchdog();
    clearIdle();
    if (session.restartTimer) { try { root.clearTimeout(session.restartTimer); } catch (e) {} session.restartTimer = null; }
    try { if (session.rec) session.rec.stop(); } catch (e2) {}
    session.rec = null;
    session.mode = 'native';
    session.heardAny = false;
    session.micLive = false;   // the new listener is not live yet — its onStarted marks it (Dec 10 fast start)
    session.nudged = false;    // the new listener gets its own 5 s + nudge
    session.listenSaid = true; // the handover line already told him what is happening — no second listen line at mic-live
    speak("I can't hear you in the app. Trying the phone's own listening instead.");
    nativePost({ action: 'start', locale: lang() });
    setLabel(true);
    status('Listening…');
    awakeHold(); noteNativeActivity();
    armIdle(session.idleS);
    armWatchdog();   // the native listener gets the same 10 seconds to prove it hears
  }
  function switchToLiveCall() {
    if (!session) return;
    stop(true);   // ends the session (and tells the native listener to stop, if it was on)
    speak("I can't hear you in the app, so I'll switch to the live voice call instead.");
    if (origToggle) {
      if (fallbackTimer) { try { root.clearTimeout(fallbackTimer); } catch (e) {} }
      fallbackTimer = root.setTimeout(function () { fallbackTimer = null; try { origToggle(); } catch (e2) {} }, 1500);
    } else {
      speak('The microphone is blocked for this page. Allow the microphone in your browser settings, or type your search below.');
    }
  }
  function startNative() {
    // The phone's own listener, via the iPhone wrapper bridge — the
    // FIRST choice inside the app (the web listener is dead there).
    if (!nativeBridge()) return false;
    primeSpeech();   // same tap-gesture unlock as the web path, so later answers are heard
    session = { rec: null, mode: 'native', heardAny: false, micLive: false, nudged: false, listenSaid: false, sysLine: null, expectingName: false, idleTimer: null, restartTimer: null, watchdogTimer: null, stopping: false, idleS: IDLE_DEFAULT_S };
    // Dec 10 fast start: no beep, no "Listening…" yet — the mic is not
    // live. onStarted (micLive) adds 'ai-on', the label, the timers and
    // the spoken line.
    status('Getting ready…');
    awakeHold(); noteNativeActivity();
    nativePost({ action: 'start', locale: lang() });
    armIdle(IDLE_DEFAULT_S);
    armWatchdog();   // outer guard only — re-armed at mic-live
    return true;
  }
  // Answers from the wrapper's own listener — the same handling as the
  // web listener's results: interim words show and can cut in, a final
  // transcript runs the turn.
  function nativeResult(r) {
    if (!session || session.stopping || session.mode !== 'native') return;
    pokeUse();
    var text = r && typeof r.text === 'string' ? r.text : '';
    if (!text) return;
    // Dec 10 fast start: the app's own lines (listen line, nudge) coming
    // back through the speaker are not his words — they never disarm
    // the watchdog and never run a turn.
    if (!isSysLine(text) && !session.heardAny) { session.heardAny = true; clearWatchdog(); }
    if (r.isFinal) { heard(text.trim()); bargeIn(text.trim()); if (text.trim() && !isSysLine(text.trim())) handleFinal(text.trim()); }
    else { heard(text); bargeIn(text); }
  }
  function nativeError(e) {
    if (!session || session.stopping || session.mode !== 'native') return;
    nativeDead = true;
    // The phone's own listener failed. The web listener is still worth
    // one try — it works in Safari, and it did deliver once in the app —
    // and its watchdog still hands over to the live call if it stays
    // silent. Only when the web listener has proved dead too does the
    // tap go straight to the live call.
    if (!webDead && supported()) { stop(true); startWeb(); return; }
    switchToLiveCall();
  }
  function nativeStopped() {
    if (!session || session.stopping || session.mode !== 'native') return;
    // The phone's listener stopped on its own: start it again, as the
    // web path does on onend — the watchdog still hands over to the live
    // call if nothing is ever heard.
    session.restartTimer = root.setTimeout(function () {
      if (!session || session.stopping || session.mode !== 'native') return;
      nativePost({ action: 'start', locale: lang() });
    }, RESTART_MS);
  }

  // Prime speech in the tap itself (iOS: a later speak() with no gesture
  // unlock is silently dropped — test link fix #3).
  // Dec 3 fix: the old prime spoke "." — a punctuation-only utterance
  // can never complete on iOS, so it sits in the speech queue forever
  // and every answer after it queues behind it and never sounds. A
  // real word ("Ready") completes normally. Both listeners prime the
  // same way: whichever starts, the answers after it are heard.
  function primeSpeech() {
    cancelSpeech();   // a tap to talk stops any answer still reading
    // Dec 10 fast start: the 'Ready' prime is tracked by conversation.js
    // (notePrime) when it is loaded, so the stuck-utterance guard can
    // clear it if it never starts — an untracked prime that stalls
    // blocks every later line behind it (Dec 3 bug class). The direct
    // speak below is only the fallback when conversation.js is absent.
    try {
      var C = CONVO();
      if (C && C.notePrime) { C.notePrime('Ready'); }
      else {
        var ss = root.speechSynthesis;
        if (ss && root.SpeechSynthesisUtterance) { var u = new root.SpeechSynthesisUtterance('Ready'); u.volume = 0; ss.speak(u); }
      }
    } catch (e) {}
    try { var B = root.BAIN_BEEPS; if (B && B.prime) B.prime(); } catch (e2) {}
  }

  function start() {
    if (session) { stop(false); return; }
    // Inside the app the phone's own listener goes first: the web
    // listener starts but never delivers a word in the web view (WebKit
    // bug 321436), so there is no reason to wait 10 seconds to find
    // that out again. In a browser there is no bridge, so the web
    // listener is the only choice, as before.
    if (!nativeDead && nativeBridge()) return startNative();
    if (webDead) return false;   // both proved dead: wrapAI falls through to the live call
    return startWeb();
  }

  function startWeb() {
    var SR = root.SpeechRecognition || root.webkitSpeechRecognition;
    if (!SR) return false;
    primeSpeech();
    var rec;
    try { rec = new SR(); } catch (e) { return false; }
    session = { rec: rec, mode: 'web', heardAny: false, micLive: false, nudged: false, listenSaid: false, sysLine: null, expectingName: false, idleTimer: null, restartTimer: null, watchdogTimer: null, stopping: false, idleS: IDLE_DEFAULT_S };
    rec.lang = lang();
    rec.continuous = true;
    rec.interimResults = true;
    rec.maxAlternatives = 1;
    rec.onstart = function () { if (session && session.mode === 'web') micLive('web'); };   // Dec 10 fast start: the beep, the label and the line wait for the mic, not the tap
    rec.onresult = function (ev) {
      if (!session || session.stopping || session.mode !== 'web') return;
      pokeUse();   // heard something: that is use — hold the screen
      var finalText = '';
      var anyText = '';
      for (var i = ev.resultIndex; i < ev.results.length; i++) {
        var r = ev.results[i];
        if (r.isFinal) finalText += r[0].transcript;
        else {
          heard(r[0].transcript);
          bargeIn(r[0].transcript);   // the person started talking while the app was reading: stop it at once
        }
        anyText += r[0].transcript;
      }
      // Dec 10 fast start: the app's own lines coming back through the
      // speaker never disarm the watchdog and never run a turn.
      if (anyText && !isSysLine(anyText) && !session.heardAny) { session.heardAny = true; clearWatchdog(); }   // the listener proved it can hear: the watchdog stands down
      if (finalText.trim()) { heard(finalText.trim()); bargeIn(finalText.trim()); if (!isSysLine(finalText.trim())) handleFinal(finalText.trim()); }
    };
    rec.onerror = function (ev) {
      if (!session || session.stopping || session.mode !== 'web') return;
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
      if (!session || session.stopping || session.mode !== 'web' || !session.rec) return;
      // The mic session ended on its own (a pause, a blip): start it again
      // after 1 s, until the idle timer ends the session. The watchdog
      // keeps running from the session start — a listener that keeps
      // ending without ever delivering a word still hands over at 10 s
      // instead of restarting forever.
      session.restartTimer = root.setTimeout(function () {
        if (!session || session.stopping) return;
        try { session.rec.start(); } catch (e) {}
      }, RESTART_MS);
    };
    try { rec.start(); } catch (e) { session = null; return false; }
    // Dec 10 fast start: no beep, no "Listening…" yet — the mic is not
    // live. rec.onstart (micLive) adds 'ai-on', the label, the timers
    // and the spoken line.
    status('Getting ready…');
    awakeHold(); noteNativeActivity();   // the screen stays on for the whole session
    armIdle(IDLE_DEFAULT_S);
    armWatchdog();   // a started-but-silent listener hands over after 10 s (Dec 3 fix)
    return true;
  }

  function stop(quiet, keepTalking) {
    if (!session) return;
    var s = session; session = null;
    s.stopping = true;
    if (s.idleTimer) { try { root.clearTimeout(s.idleTimer); } catch (e) {} }
    if (s.restartTimer) { try { root.clearTimeout(s.restartTimer); } catch (e) {} }
    if (s.watchdogTimer) { try { root.clearTimeout(s.watchdogTimer); } catch (e) {} }
    if (s.mode === 'native') nativePost({ action: 'stop' });   // the phone's own listener stops too
    try { if (s.rec) s.rec.stop(); } catch (e2) {}
    if (!keepTalking) cancelSpeech();   // tapping / hanging up stops the voice at once; the idle timeout lets a long answer finish
    try { root.document.body.classList.remove('ai-on'); } catch (e3) {}   // beeps.js fires the low beep on this
    setLabel(false);
    if (!quiet) status('');
    awakePoke();   // the session is over: the screen may go dark 20 s after the last use
  }

  // ---- the name (Dec 10, name.js — on this phone only) ----
  // The spoken name answer is intercepted HERE, before noise / quick /
  // speed / postTurn, so the name never runs a turn and never reaches
  // /api/ai/turn. Returns true when the words were a name answer and
  // are fully handled; false when they were a normal turn (a search
  // said instead of a name marks the ask done and falls through).
  // Barge-in: this runs only on FINAL transcripts — an interim "red
  // shoes" while the greeting plays already cut the greeting off via
  // bargeIn(), and the final then runs here as a normal request.
  function handleNameAnswer(text) {
    var N = root.BAIN_NAME; if (!N) return false;
    var c = N.classify(text, { expecting: !!session.expectingName, has: N.has() });
    if (c.kind === 'set') {
      session.expectingName = false;
      N.save(c.name);
      var g = N.greetLine(lang(), c.name); session.sysLine = g; speak(g);
      return true;
    }
    if (c.kind === 'skip') {
      session.expectingName = false;
      N.saveSkip();
      var s = N.skipLine(lang()); session.sysLine = s; speak(s);
      return true;
    }
    if (c.kind === 'clear') {
      N.clear();
      var cl = N.clearedLine(lang()); session.sysLine = cl; speak(cl);
      return true;
    }
    if (c.kind === 'change') {
      session.expectingName = true;
      var a = N.askAgainLine(lang()); session.sysLine = a; speak(a);
      return true;
    }
    if (c.kind === 'ask') {
      var w = N.whatIsLine(lang()); session.sysLine = w; speak(w);
      return true;
    }
    // 'none': not a name answer. If the app just asked and they answered
    // with a real request (not noise), the ask is done — they chose to
    // shop — so it is not asked again next open. Noise leaves the ask
    // open for next time.
    if (session.expectingName) {
      var I = root.BAIN_INTENT;
      if (!(I && I.noise && I.noise(text))) { session.expectingName = false; N.markAsked(); }
    }
    return false;
  }
  function expectingName() { return !!(session && session.expectingName); }
  function answerName(text) {
    // the typed answer to the spoken ask (name.js typed()): same
    // handling as the spoken answer, no turn, nothing sent.
    if (!session) return false;
    if (!session.expectingName) return false;
    return handleNameAnswer(text);
  }

  function handleFinal(text) {
    if (!session) return;
    if (isSysLine(text)) return;   // Dec 10 fast start: the app hearing its own listen line / nudge back is not his words — no turn, no idle-clock restart
    // Dec 10 name greeting: a name answer / change / forget is handled
    // on the phone and never becomes a search or a server turn.
    if (root.BAIN_NAME && (session.expectingName || root.BAIN_NAME.classify(text, { expecting: false, has: root.BAIN_NAME.has() }).kind !== 'none')) {
      if (handleNameAnswer(text)) return;
    }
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

  // Dec 10 fast start (option A): warm the app's language on the phone
  // before the first tap, so the first tap skips the locale / model /
  // format checks. The wrapper already warms the phone's own locale at
  // launch; this is the page side — the app's chosen language. It also
  // warms the phone's voice list, so the first spoken line does not wait
  // for voices to load. Both are cheap no-ops when the bridge is absent.
  function postWarmLocale() { nativePost({ action: 'warmLocale', locale: lang() }); }
  function warmAtBoot() {
    try { if (root.speechSynthesis && root.speechSynthesis.getVoices) root.speechSynthesis.getVoices(); } catch (e) {}
    try { if (nativeBridge()) postWarmLocale(); } catch (e2) {}
  }

  function bind() {
    wrapAI();
    bindSettings();
    bindActivity();   // any tap / key counts as use for the 20-second screen rule
    warmAtBoot();     // Dec 10 fast start: warm the speech model at launch, not at the first tap
  }

  // The wrapper calls these when its own listener answers — the page
  // must define them, or the answers have nowhere to go (nothing defined
  // them before, which is why the bridge was never usable).
  root.BAIN_NATIVE_LISTEN = {
    onResult: function (r) { nativeResult(r); },
    onError: function (e) { nativeError(e); },
    onStarted: function (e) { if (session && session.mode === 'native') micLive(e && e.engine ? e.engine : 'phone'); },   // Dec 10 fast start: the mic is live — beep, label, timers, spoken line
    onStopped: function () { nativeStopped(); },
    onStatus: function () { return session ? { mode: session.mode, active: true } : { active: false }; }
  };

  var api = { on: on, setOn: setOn, supported: supported, idleMs: idleMs, handleTurn: handleTurn,
    start: start, stop: stop, active: sessionOn, _bind: bind, _wrapAI: wrapAI, _texts: texts,
    _srBlocked: function () { return srBlocked; },
    _webDead: function () { return webDead; },
    _nativeDead: function () { return nativeDead; },
    _watchdogMs: WATCHDOG_MS,
    _nudgeMs: NUDGE_MS,
    _listenLine: listenLine, _nudgeLine: nudgeLine, _isSysLine: isSysLine,
    _expectingName: expectingName, _answerName: answerName, _handleNameAnswer: handleNameAnswer,
    _isEchoOf: isEchoOf, _cancelSpeech: cancelSpeech, _speakingNow: speakingNow, _bargeIn: bargeIn,
    _awakeHold: awakeHold, _awakePoke: awakePoke, _pokeUse: pokeUse };
  root.BAIN_TURNTALK = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;

  if (typeof root.document !== 'undefined') {
    if (root.document.readyState === 'loading') root.document.addEventListener('DOMContentLoaded', bind);
    else bind();
  }
})(typeof window !== 'undefined' ? window : globalThis);
