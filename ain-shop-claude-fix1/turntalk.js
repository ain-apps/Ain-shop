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
// Dec 7 build 110 (pause/beep fix): the high beep and "Listening…"
// used to fire at TAP time, but the microphone only went live seconds
// later (wake teardown, a "Ready" prime, authorization, audio-session
// flips, slow locale/model/format checks) — and the 10 s watchdog was
// already counting from the tap. Now the beep, the label and the timers
// all wait for the mic-live moment (native onStarted / web onstart),
// and one tap while she talks stops her AND starts listening again.
(function (root) {
  'use strict';
  var KEY = 'bain:turnvoice';   // 'off' = live Realtime call; anything else = turn-by-turn (default on)
  var IDLE_DEFAULT_S = 18;
  var WATCHDOG_MS = 10000;      // a started listener that hears nothing for this long hands over
  var NUDGE_MS = 5000;        // Dec 10 fast start: a spoken nudge at 5 s, then the handover at 10 s — no silent stretch longer than 5 s
  // Dec 10 fast start: the one short line spoken the moment the mic is
  // live ("I'm listening…"), and the nudge when he still says nothing.
  // English + Hebrew; every other language hears English.
  var LISTEN_LINES = { en: "I'm listening. What would you like to buy?", he: 'אני מקשיב. מה תרצה לקנות?' };
  var NUDGE_LINES = { en: 'Still listening — just say what you want to buy.', he: 'אני עדיין מקשיב — פשוט תגיד מה אתה רוצה לקנות.' };
  function listenLine() {
    // Dec 10 name greeting (name.js, on this phone only): the greeting
    // IS the listen line — it asks what to buy, in 2–3 s that double as
    // warm-up. First run it asks the name instead; BAIN_NAME absent
    // (an old cached page) falls back to the plain listen line.
    var N = root.BAIN_NAME;
    if (N) {
      // Build 122: ask when the name is unknown and he never said skip
      // (shouldAsk caps the asks) — a deflected/cut first ask used to
      // burn the one ask and every greeting after it was nameless.
      if (N.shouldAsk ? N.shouldAsk() : !N.asked()) return N.askLine(lang());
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
  // Test 133: the greeting now opens "Hello, Nati." — so his own "hello" said back after it (her voice already
  // stopped) is a greeting, not her line heard back. A greeting-only phrase on her voice is still echo.
  function greetBack(text) { return greetOnly(text) && !herVoiceAt(Date.now(), 600); }
  function isSysLine(text, opts) { return !!(text && ((session && session.sysLine && !greetBack(text) && isEchoOf(text, session.sysLine)) || isEchoFinal(text, opts))); }   // build 126: every recent line she spoke, not only the last — greeting echo after the nudge is still echo
  // Build 123 (Dec 14 11 PM video): diagnostic text ("Native
  // endpoint buf=90 rms=0.2210 res=8/9") was ON the user's screen
  // because the TestFlight wrapper loaded the page with ?diag=1.
  // Diagnostics now upload to the server only — never shown on the
  // normal screen, in TestFlight or anywhere else. DIAG stays false
  // so no status line can ever carry buf/rms/res again.
  var DIAG = false;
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
    // Ask-to-identify (Dec 8, Job 8): the server asked what type — the
    // question rides along so the phone can hold it until the person
    // answers, then search the type they picked.
    if (j.command === 'clarify' && j.clarify && typeof j.clarify === 'object') out.clarify = j.clarify;
    if (j.command === 'store_choice' && typeof j.store_choice === 'string' && j.store_choice) out.storeChoice = { store: j.store_choice };   // test 139 (R6): "<store> only, or all stores?" asked once per lock
    if (j.command === 'search' && j.search && Array.isArray(j.search.products)) {
      // Build 111: carry the partial flag — a partial list is the first rough
      // answer, and the page fills the screen in silently when the checked
      // list lands (renderResults), never speaking a second count.
      out.results = { products: j.search.products, total: j.search.total || j.search.products.length, query: j.search.query || '', partial: !!j.search.partial, progress: j.search.progress || null,
        relaxed_from: j.search.relaxed_from || null, relaxed_query: j.search.relaxed_query || null, widened_early: !!j.search.widened_early, widened_added: j.search.widened_added || 0, closest: j.search.closest || null, must_missing: j.search.must_missing || null, symbol_report: !!j.search.symbol_report, say: j.search.honest_say || undefined };
      if (typeof j.search.store_scope === 'string' && j.search.store_scope) out.results.store_scope = j.search.store_scope;
      if (j.search.number_fix) out.results.number_fix = j.search.number_fix;   // test 148 (Rule 5): "I took 50 volt as 50 watt" is said
      if (j.search.named_heard) out.results.named_heard = j.search.named_heard;   // test 139 (R4): a name matched only by sound, labelled
      if (Array.isArray(j.search.weak_top) && j.search.weak_top.length) out.results.weak_top = j.search.weak_top;   // test 140 (rule f)
      if (j.search.rules_note) out.results.rules_note = String(j.search.rules_note);   // test 141 (rules 6/10/11)
      if (j.search.top_check) out.results.top_check = j.search.top_check;   // test 142 (rule 5): the final top check, its honest line rides in say / honest_say
      if (j.search.category_rules) out.results.category_rules = j.search.category_rules;
      if (j.search.grocery_note) out.results.grocery_note = j.search.grocery_note;   // test 144: nearest Kroger / no ZIP / no store near   // test 143: the category rules (safety / fit line + one question)
      if (j.search.time_capped) { out.results.time_capped = true; out.results.time_cap_say = j.search.time_cap_say || null; }   // test 143: the 12 s cap
      if (j.search.source_failed) { out.results.source_failed = true; if (j.search.source_say) out.results.say = j.search.source_say; }   // test 143: a failed source, said as a failure
      if (j.search.kind_closest) out.results.kind_closest = j.search.kind_closest;   // test 139 (R5): the closest kind, labelled   // test 139 (R6): a locked turn search says "At <store> only."    // test 138: closest / must-zero / symbol lines   // Phase 2: a widened answer is spoken as widened even when the server line is missing
      // Multi-item search (Dec 8): the results per item ride along so
      // the screen can show each item's list under its own heading.
      if (Array.isArray(j.search.results)) out.results.results = j.search.results;
      // Recipe to cart (Dec 8, Job 5): the dish and its ingredients ride
      // along so the phone can offer to add them all with one yes.
      if (j.search.recipe) out.recipe = j.search.recipe;
    }
    return out;
  }

  // "change my wake word to sunshine" -> {word:'sunshine'}; "change my
  // wake word to" with nothing after, or a word too short to ever hear
  // ("a") -> {word:null} (the page says so out loud instead of sending
  // a half-heard word to the phone). Anything else -> null. The wrapper
  // keeps the word on this phone (UserDefaults); the turn never goes to
  // the server.
  function wakeWordCommand(text) {
    var m = /change (?:my |the )?wake ?word to(?:\s+(.+?))?\s*$/i.exec(String(text || ''));
    if (!m) return null;
    var w = m[1] ? String(m[1]).replace(/[.,!?]+$/, '').trim() : '';
    if (!w || !/^[a-zA-Z][a-zA-Z'’\- ]{0,40}$/.test(w)) return { word: null };
    var n = w.split(/\s+/).filter(function (x) { return x; }).length;
    if (n < 1 || n > 5) return { word: null };
    if (w.replace(/[^a-zA-Z]/g, '').length < 3) return { word: null };
    return { word: w };
  }

  // Build 123: an explicit correction — "I said X", "no, I meant X" —
  // REPLACES the wrong request. Returns only X, or null. The phone
  // cancels the in-flight wrong search and searches X fresh; X is
  // never merged with the misheard words (Dec 14: "cartoons" must not
  // leak into the cotton-linens search). Same grammar as the server
  // (turnvoice.js correctionText).
  function correctionText(text) {
    var t = String(text || '').replace(/\s+/g, ' ').trim();
    var m = t.match(/^(?:no|nope|wait|sorry|actually)?[,.!\s]*(?:i said|i meant|i mean|what i said was|what i meant was)[:,\s]+(.+)$/i)
      || t.match(/^correction[:,\s]+(.+)$/i);
    if (!m) return null;
    var out = m[1].replace(/[.!?]+$/, '').trim();
    return out.length >= 2 ? out : null;
  }

  // ---------- browser session ----------
  var session = null;   // {rec, idleTimer, restartTimer, stopping}
  var turnSeq = 0;      // build 123: every new turn/correction bumps this — a stale wrong-search answer can never land after a correction
  var turnAbort = null; // build 123: AbortController for the in-flight /api/ai/turn fetch
  var origToggle = null;   // the live-call toggle, saved by wrapAI: the fallback when built-in listening is blocked
  var srBlocked = false;   // this session the phone's built-in listening said "not allowed" — skip it and go straight to the live call
  var fallbackTimer = null;   // the delayed switch to the live call after a blocked error
  var pendingFirstLine = null; // test 134: the first line of the next listening session (the live call's dead-mic hand-over)
  var webDead = false;        // this page session proved the web listener starts but never delivers — skip it next tap
  var nativeDead = false;     // this page session proved the wrapper's own listener stays silent or errors — skip it next tap
  var lastNativeError = '';   // last error code the phone's own listener reported (e.g. converter-failed) — shown on screen, kept for the next test
  var autoStarted = false;    // Dec 7: the wrapper's onAutoListen already started a turn once this page load — never twice.
  // Build 111: the same once-only guard now covers the splash tap (onSplashTap) too — one tap starts one turn.
  function silenceNextBeep() { try { var B = root.BAIN_BEEPS; if (B && B.silenceNext) B.silenceNext(); } catch (e) {} }
  // Build 110 (D): a session that ends before the mic ever went live
  // must not leave beeps.js's one-shot quietNext set — the next real
  // start still beeps. The auto-listen path stays silent: it calls
  // silenceNextBeep() first, and the swallow happens at mic-live.
  function clearSilence() { try { var B = root.BAIN_BEEPS; if (B && B.clearSilence) B.clearSilence(); } catch (e) {} }
  function A() { return root.BAIN_AI || null; }
  function APP() { return root.BAIN_APP || null; }
  function CONVO() { return root.BAIN_CONVO || null; }
  function S() { var a = APP(); return a && a.S ? a.S : null; }
  function lang() { var s = S(); return (s && s.lang) || 'en'; }
  function status(t) { try { var a = APP(); if (a && a.status) a.status(t); } catch (e) {} }
  // Build 117 echo guard: every line she speaks (system line, ack,
  // answer) is remembered briefly, so a final transcript that is her
  // own voice coming back through the speaker is dropped instead of
  // answered — build 116 heard her own answers, endpointed on them,
  // and answered herself back-and-forth (6 finals in 30 s).
  var recentSpoken = [];   // {text, at}, newest last, ~20 s memory
  var lastSpokeAt = 0;     // build 130: when she last started a line (any voice path on this page)
  function noteSpoken(text) {
    if (!text) return;
    lastSpokeAt = Date.now();
    recentSpoken.push({ text: String(text), at: Date.now() });
    while (recentSpoken.length > 12) recentSpoken.shift();   // build 126: greeting+welcome+running-low+nudge stack — remember them all
  }
  // Build 117 one voice: answers and acks go through the SAME native
  // synthesizer as the greeting/nudge/handover (same voice, same
  // rate) whenever the wrapper bridge exists. Build 115 moved only
  // the system lines natively; answers stayed on WebKit speak(), so
  // two voices alternated and interrupted each other (user, Dec 14:
  // "2 different voices answering back-and-forth"). No bridge
  // (browser): the old WebKit path, unchanged. Barge-in still works:
  // nativeSpeech.speaking tracks the answer, cancelSpeech() posts
  // stopSpeak, and a genuine final cuts her off (bargeIn).
  // Build 122 (she asks before he finishes — "not listening"): track
  // the person's own speech from partials, so no ack / nudge / hunt
  // line / question is ever spoken over a sentence still being said.
  var lastPartialAt = 0, lastPartialText = '', lastFinalAt = 0;
  var lastSpeechEndedAt = 0;   // build 126: when her voice last stopped
  function noteUserSpeech(text, isFinal) {
    var t = String(text || '').trim();
    if (!t || isSysLine(t) || isEchoFinal(t)) return;
    clearAfterAnswerPrompt();   // build 123: he is talking — no prompt, no auto-stop
    if (isFinal) { lastFinalAt = Date.now(); return; }
    lastPartialAt = Date.now(); lastPartialText = t;
  }
  function userMidSentence() { return lastPartialAt > lastFinalAt && Date.now() - lastPartialAt < 1400; }
  // Run fn once he has stopped talking (no partial for 1.4 s), or after
  // maxWaitMs — whichever first. guard() returning false drops it.
  function speakWhenQuiet(fn, maxWaitMs, guard) {
    var t0 = Date.now();
    (function step() {
      if (guard && !guard()) return;
      if (!userMidSentence() || Date.now() - t0 >= (maxWaitMs || 6000)) { fn(); return; }
      root.setTimeout(step, 350);
    })();
  }
  // Build 122 (no name greeting): lines spoken right after the greeting
  // (welcome-back list, share notice) used to replace the greeting on
  // the native voice before it sounded. While the greeting plays,
  // other lines queue behind it and speak when it ends. Barge-in /
  // tap cancels the queue with the greeting (he is talking now).
  var speechQueue = [];
  function greetingPlaying() { return !!(session && session.greetingPlaying); }
  function queueBehindGreeting(text, onDone) {
    speechQueue.push({ text: text, onDone: onDone || null });
    return true;
  }
  function flushSpeechQueue() {
    if (!speechQueue.length) return;
    // The greeting itself may be queued behind a handover line: let it
    // through; everything else waits until the greeting has played.
    if (greetingPlaying() && speechQueue[0].text !== session.greetingLine) return;
    var item = speechQueue.shift();
    speakSystem(item.text, function (ok) {
      if (item.onDone) item.onDone(ok);
      flushSpeechQueue();
    });
  }
  // test 140 round 2: in Hebrew an English catalog line is said as the catalog's Hebrew sentence
  // (whole line only — voicelines.js localize), so the Hebrew phone voice never reads English
  // and a Hebrew recording can play. Every other line is unchanged.
  function localLine(text) { try { var VL = root.BAIN_VOICELINES; return VL && VL.localize ? VL.localize(text, lang()) : text; } catch (e) { return text; } }
  // test 140 round 2: count the line once (catalog id + set + route only — lineuse.js)
  function countLine(text, route) { try { var LU = root.BAIN_LINEUSE; if (LU && LU.note) LU.note(text, lang(), route); } catch (e) {} }
  function speak(text, opts) {
    if (greetingPlaying() && text !== session.greetingLine && !(opts && opts.urgent)) return queueBehindGreeting(text);
    awakeHold(); noteNativeActivity();
    if (nativeBridge()) { speakSystem(text, null, opts); return; }   // test 136 (4A): with the wrapper the card says Speaking only when the line REALLY starts (nativeSpeechEvent)
    text = localLine(text);
    if (session && !session.stopping && opts && opts.kind) setCard('Speaking');   // build 123: card is truthful while she reads an answer
    webSpeakingCard(text);   // build 127: the greeting and every system line say Speaking too (mic stays live for barge-in)
    noteSpoken(text); countLine(text, 'phone');
    var c = CONVO(); if (c && c.speak) { try { c.speak(text); return; } catch (e) {} } try { if (root.BAIN_APP && root.BAIN_APP.announce) root.BAIN_APP.announce(text); } catch (e2) {}
  }
  // Build 115: system lines (greeting, nudge, handover, name lines)
  // are spoken NATIVELY through the wrapper (AVSpeechSynthesizer in
  // the app's own audio session), never through WebKit
  // speechSynthesis while the native listener owns the mic. WebKit
  // TTS flipped the shared session (interruptions=2, routeChanges=4
  // in every build 114 trace), started ~3.85 s late so greeting and
  // nudge merged, and the handover line was swallowed. The wrapper
  // reports the line by id (onSpeech started/ended/cancelled), so
  // speakingNow / barge-in / the idle clock still know she is
  // talking, and the handover toggle waits for the line to finish.
  // No bridge (browser): the old WebKit path, unchanged.
  function slowFactor() { try { var V = root.BAIN_VOICEPREFS; var r = V && V.rate ? V.rate() : 1; return r > 0 && r < 1 ? r : 1; } catch (e) { return 1; } }
  var nativeSpeech = { seq: 0, id: '', speaking: false, started: false, text: '', onDone: null, timer: null, kind: '' };
  function speakSystem(text, onDone, opts) {
    if (opts && opts.urgent) { speechQueue = []; if (session) session.greetingPlaying = false; }
    else if (greetingPlaying() && text !== session.greetingLine) return queueBehindGreeting(text, onDone);
    // Queue behind a native handover line only — on the web path the
    // silent prime utterance counts as "speaking" and must not delay
    // the greeting (build 122 test-name regression).
    if (opts && opts.queueIfSpeaking && nativeBridge() && speakingNow()) return queueBehindGreeting(text, onDone);
    if (nativeBridge()) text = localLine(text);   // (no bridge: speak() below localizes once)
    awakeHold(); noteNativeActivity(); noteSpoken(text);
    try { var a = APP(); if (a && a.status) a.status(text); if (a && a.announce) a.announce(text); } catch (e) {}
    if (!nativeBridge()) { speak(text); if (onDone) onDone(false); return false; }
    var id = 'sys' + (++nativeSpeech.seq);
    nativeSpeech.id = id; nativeSpeech.speaking = true; nativeSpeech.started = false; nativeSpeech.text = text; nativeSpeech.kind = (opts && opts.kind) || '';
    if (session && session.greetingLine && text === session.greetingLine) session.greetingId = id;
    nativeSpeech.onDone = onDone || null;
    if (nativeSpeech.timer) { try { root.clearTimeout(nativeSpeech.timer); } catch (e2) {} }
    // Safety: a lost ended event must not leave her "talking" forever.
    // Build 117: answers ride this path too and can be long — the cap
    // scales with the line (~90 ms/char, 20 s floor) so a long answer
    // is never declared finished while she is still reading it.
    nativeSpeech.timer = root.setTimeout(function () {
      if (nativeSpeech.id !== id) return;
      nativeSpeech.speaking = false;
      var cb = nativeSpeech.onDone; nativeSpeech.onDone = null;
      if (cb) cb(false);
    }, Math.max(20000, String(text).length * 90 / slowFactor()));   // Phase 3: a slower reading speed stretches the cap
    // Phase 3: a fixed whole sentence that has a human recording plays the
    // recording (same id, so started/ended/barge-in work the same); every
    // other line — and every line until recordings exist and the wrapper
    // says it can play them — is the phone's own voice, as before.
    // Reading speed rides along as rate (the wrapper multiplies its normal
    // rate; an older wrapper ignores the extra field).
    var msg = { action: 'speak', text: text, lang: lang(), id: id };
    var clip = null;
    try { var VL = root.BAIN_VOICELINES; clip = VL && VL.clipFor ? VL.clipFor(text, lang()) : null; if (clip) msg = { action: 'playClip', text: text, lang: lang(), id: id, clip: clip.id, take: clip.take, url: clip.url }; } catch (eC) {}
    countLine(text, clip ? 'clip' : 'phone');
    try { var VPr = root.BAIN_VOICEPREFS; if (VPr && VPr.rate) { var rt = VPr.rate(); if (rt !== 1) msg.rate = rt; } } catch (eR) {}
    nativePost(msg);
    armStartWatch(id);
    return true;
  }
  // Test 136 (option 4A, Nati's Dec 27 video 1: "Speaking" for 20 s with no sound): a
  // line sent to the wrapper is PENDING until the wrapper reports 'started'. The card
  // says Speaking only from 'started'. No start within START_WAIT_MS = the line failed:
  // the busy flag is cleared at once (not after the 20 s safety cap), its onDone runs
  // with false, the queue moves on, and the fallback is what speakSystem already did —
  // the line is on the screen and VoiceOver reads it (announce) — plus speakChecked's
  // one retry for an answer. A late 'started' for the same id is still honoured
  // (the card then says Speaking again: it matches the real sound).
  var START_WAIT_MS = 1500;
  var startFailed = { id: '', at: 0 };
  function armStartWatch(id) {
    if (nativeSpeech.startT) { try { root.clearTimeout(nativeSpeech.startT); } catch (e) {} }
    nativeSpeech.startT = root.setTimeout(function () {
      nativeSpeech.startT = null;
      if (nativeSpeech.id !== id || nativeSpeech.started || !nativeSpeech.speaking) return;
      nativeSpeech.speaking = false; startFailed = { id: id, at: Date.now() };
      if (nativeSpeech.timer) { try { root.clearTimeout(nativeSpeech.timer); } catch (e1) {} nativeSpeech.timer = null; }
      var cb = nativeSpeech.onDone; nativeSpeech.onDone = null;
      if (session && session.greetingId === id) session.greetingPlaying = false;
      try { var a = APP(); if (a && a.status) a.status(nativeSpeech.text); } catch (e2) {}
      if (session && !session.stopping) setCard(hunt.active ? 'Searching' : 'Listening');
      if (cb) cb(false);
      flushSpeechQueue();
    }, START_WAIT_MS);
  }
  function nativeSpeechEvent(e) {
    if (!e || e.id !== nativeSpeech.id) return;
    if (e.state === 'started') {
      nativeSpeech.speaking = true; nativeSpeech.started = true;
      if (nativeSpeech.startT) { try { root.clearTimeout(nativeSpeech.startT); } catch (eS) {} nativeSpeech.startT = null; }   // test 136: it really started
      // Build 127 (Dec 21 video): EVERY line she says — the greeting and
      // system lines too, not only answers — shows Speaking while it
      // sounds. The mic stays live: talking over her still stops her and
      // listens (barge-in never read this label). 'ended' below puts
      // Listening back.
      if (session && !session.stopping) setCard('Speaking');
      // Build 122: the greeting counts as said only when it actually
      // starts sounding — before that a handover must not skip it and
      // the live call must not assume it was heard.
      if (session && session.greetingId === e.id && !session.greetHeard) {
        session.greetHeard = true; markGreeted();
        try { var N1 = root.BAIN_NAME; if (session.expectingName && N1 && N1.noteAsk) N1.noteAsk(); } catch (err1) {}
      }
      return;
    }
    if (e.state === 'ended' || e.state === 'cancelled') {
      nativeSpeech.speaking = false; lastSpeechEndedAt = Date.now();   // build 126
      if (nativeSpeech.timer) { try { root.clearTimeout(nativeSpeech.timer); } catch (err) {} nativeSpeech.timer = null; }
      var cb = nativeSpeech.onDone; nativeSpeech.onDone = null;
      if (session && session.greetingId === e.id) {
        session.greetingPlaying = false;
        if (session.greetTimer) { try { root.clearTimeout(session.greetTimer); } catch (err3) {} session.greetTimer = null; }
      }
      var endedKind = nativeSpeech.kind; nativeSpeech.kind = '';
      if (cb) cb(e.state === 'ended');
      if (session && !session.stopping) setCard(hunt.active ? 'Searching' : 'Listening');   // build 123: narration ending mid-search is Searching, not Listening
      // Build 123: after an ANSWER she must not sit in silent
      // Listening (11 s in the video) — prompt once, then return to
      // Tap to talk if still silent.
      if (e.state === 'ended' && endedKind === 'answer') { lastAnswerEndedAt = Date.now(); armAfterAnswerPrompt(); }
      flushSpeechQueue();
      // Build 117: a deferred re-listen starts its +300 ms clock the
      // moment she actually finishes, not at the next poll.
      if (session && session.relistenStep) {
        if (session.relistenTimer) { try { root.clearTimeout(session.relistenTimer); } catch (err2) {} session.relistenTimer = null; }
        var stepFn = session.relistenStep;
        root.setTimeout(stepFn, 0);
      }
    }
  }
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
  function cancelSpeech() {
    speechQueue = [];   // build 122: queued behind-greeting lines die with it
    if (session) {
      session.greetingPlaying = false;
      if (session.greetTimer) { try { root.clearTimeout(session.greetTimer); } catch (eG) {} session.greetTimer = null; }
    }
    // Build 115: cut the native system line too (barge-in / tap).
    if (nativeSpeech.speaking) {
      nativeSpeech.speaking = false; nativeSpeech.onDone = null;
      if (nativeSpeech.timer) { try { root.clearTimeout(nativeSpeech.timer); } catch (e0) {} nativeSpeech.timer = null; }
      nativePost({ action: 'stopSpeak' });
    }
    try { var ss = root.speechSynthesis; if (ss && ss.speaking) ss.cancel(); } catch (e) {}
  }
  function speakingNow() { if (nativeSpeech.speaking) return true; try { var ss = root.speechSynthesis; return !!(ss && ss.speaking); } catch (e) { return false; } }
  function lastSpokenText() {
    if (nativeSpeech.speaking && nativeSpeech.text) return nativeSpeech.text;
    try { var c = CONVO(); if (c && c.lastSpoken) { var ls = c.lastSpoken(); return ls && ls.text ? String(ls.text) : ''; } } catch (e) {} return '';
  }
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

  // ---- Dec 20, 2026: never act on her own voice (Nati's rule) ----
  // Holes this closes: a 2-word piece of her line ("Still checking")
  // passed as his words (only 3+ word pieces counted), and a slightly
  // misheard piece ("still checkin more store") passed too.
  // The guard against going deaf: a short or misheard piece counts as
  // her echo ONLY when the stretch of speech STARTED while her voice
  // was sounding (or within 0.6 s of it stopping) — an echo starts
  // there; his reply starts after she finishes. And every heard word
  // must come from her line, in her order: one genuinely new word
  // ("red shoes PLEASE", "track my order at TARGET") makes it his.
  function editDist(a, b) {
    if (a === b) return 0;
    var m = a.length, n = b.length; if (!m) return n; if (!n) return m;
    var prev = [], cur = [], i, j;
    for (j = 0; j <= n; j++) prev[j] = j;
    for (i = 1; i <= m; i++) {
      cur = [i];
      for (j = 1; j <= n; j++) cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      prev = cur;
    }
    return prev[n];
  }
  function wordStem(w) { return w.length > 4 ? w.replace(/(ing|ed|es|s)$/, '') : w; }
  function wordSkel(w) { return w.charAt(0) + w.slice(1).replace(/[aeiouy]/g, ''); }
  // Same word, or the same word misheard a little: plural/-ing
  // ("store"/"stores", "checkin"/"checking"), one letter off (two for
  // long words), or the same consonants ("chicken"/"checking").
  function wordSim(a, b) {
    if (a === b) return true;
    var sa = wordStem(a), sb = wordStem(b);
    if (sa.length >= 3 && sa === sb) return true;
    if (a.length >= 4 && b.length >= 4 && editDist(a, b) <= (Math.max(a.length, b.length) >= 7 ? 2 : 1)) return true;
    var ka = wordSkel(a), kb = wordSkel(b);
    if (a.charAt(0) === b.charAt(0) && ka.length >= 4 && kb.length >= 4 && editDist(ka, kb) <= 1) return true;
    return false;
  }
  // Is `text` a piece of her line `line`? opts.onHerVoice: the speech
  // started while she was talking. Without it only her WHOLE line
  // counts (a short repeat after she finished is his words).
  function isFragmentOf(text, line, opts) {
    var fw = echoWords(text), lw = echoWords(line);
    if (!fw.length || !lw.length) return false;
    if (fw.join(' ') === lw.join(' ')) return true;
    if (!(opts && opts.onHerVoice)) return false;
    if (fw.length < 2) return false;   // one word ("yes", "stop", "next") is always his
    // 2 words only when the speech began while her voice was still
    // sounding (tight, ≤0.25 s after) — a quick 2-word reply that
    // repeats her options ("family list") after she stopped is his
    if (fw.length === 2 && opts.tight === false) return false;
    // every heard word matched to her line in her order; small gaps in
    // her line allowed (the listener drops a word), and at most one
    // short heard word (≤3 letters, e.g. "in", "at") left unmatched in
    // 3+ words — never a real new word
    var at = -1, unmatched = 0, first = -1, last = -1;
    for (var i = 0; i < fw.length; i++) {
      var hit = -1;
      for (var j = at + 1; j < lw.length && j <= at + 3; j++) if (wordSim(fw[i], lw[j])) { hit = j; break; }
      if (hit < 0 && at < 0) { for (var k = 0; k < lw.length; k++) if (wordSim(fw[i], lw[k])) { hit = k; break; } }
      if (hit < 0) {
        if (fw.length >= 3 && fw[i].length <= 3 && unmatched === 0 && !(opts && opts.strict)) { unmatched++; continue; }   // test 139: strict = every word hers
        return false;
      }
      if (first < 0) first = hit;
      last = hit; at = hit;
    }
    if (first < 0) return false;
    if (fw.length === 2 && last - first !== 1) return false;   // 2 words: side by side in her line ("still checking")
    return true;
  }
  // When her voice was sounding: the native voice reports its end; the
  // web voice is estimated from the line's length (~0.4 s a word).
  function herVoiceAt(t, tailMs) {
    if (speakingNow()) return true;
    if (lastSpeechEndedAt && t - lastSpeechEndedAt >= 0 && t - lastSpeechEndedAt < tailMs) return true;
    for (var i = recentSpoken.length - 1; i >= 0; i--) {
      var l = recentSpoken[i];
      if (lastSpeechEndedAt && lastSpeechEndedAt >= l.at) continue;   // the native voice reported this line's real end (checked above)
      var est = l.at + 600 + 400 * String(l.text).split(/\s+/).length;
      if (t >= l.at && t <= est + tailMs) return true;
    }
    return false;
  }
  // One stretch of his speech, from its first partial: did it start
  // on her voice? Kept briefly after the final for the echo check.
  var utter = { startAt: 0, lastAt: 0, onHer: false, tight: false, near: false }, lastUtter = null;
  function noteUtterPartial() {
    var now = Date.now();
    if (!utter.startAt || now - utter.lastAt > 2500) utter = { startAt: now, lastAt: now, onHer: herVoiceAt(now, 600), tight: herVoiceAt(now, 250), near: herVoiceAt(now, ECHO_TAIL_MS) };
    else utter.lastAt = now;
  }
  function closeUtter() {
    if (utter.startAt) lastUtter = { onHer: utter.onHer, tight: utter.tight, near: utter.near, endAt: Date.now() };
    utter = { startAt: 0, lastAt: 0, onHer: false, tight: false, near: false };
  }
  // -> { onHer, tight, near }: did this stretch of speech start on her voice
  // (≤0.6 s after it) / while it was still sounding (≤0.25 s) / in her echo tail (≤2.5 s, test 139)?
  function startedOnHerVoice() {
    var now = Date.now();
    if (utter.startAt && now - utter.lastAt < 4000) return { onHer: utter.onHer, tight: utter.tight, near: utter.near };
    if (lastUtter && now - lastUtter.endAt < 4000) return { onHer: lastUtter.onHer, tight: lastUtter.tight, near: lastUtter.near };
    // a final with no partials before it: was she talking just now?
    return { onHer: herVoiceAt(now, 2500), tight: herVoiceAt(now, 1500), near: herVoiceAt(now, 2500 + ECHO_TAIL_MS) };
  }

  // ---- Test 139 (R1): echo guard beyond bareAck — ONE pure verdict (Android: rules/EchoGuard.kt) ----
  // What the mic heard is HER (dropped) or HIM (acted on). Her recent lines, newest last, and when his
  // stretch of speech started against her voice: onHer (≤0.6 s after it), tight (still sounding,
  // ≤0.25 s), near (in her echo tail, ≤2.5 s: a loudspeaker / Bluetooth delay, or the phone's
  // listener writing her words down late).
  // The boundary (a real answer is never swallowed, even when it repeats her words):
  //   1. her WHOLE line heard back is echo (unchanged);
  //   2. ANSWER: her newest line (≤20 s) asked a question and these words answer it — a yes / no word
  //      that is NOT in her own line ("yes", "yes, Amazon only", "no thanks"), or exactly ONE of the
  //      choices she offered ("all stores" / "Amazon only" for "Amazon only, or all stores?", "the
  //      family list" for "Your list or the family list?"). Not echo — unless a choice was heard while
  //      her voice was still sounding (tight: that is her own last words coming back);
  //   3. the older rules (a piece of her line that started on her voice, half her line in her order, …) —
  //      except that a NUMBER she never said in that line makes it his ("red running shoes size 10");
  //   4. NEW late tail: 3+ words, EVERY word one of hers (or misheard a little, wordSim) in her order,
  //      started in her echo tail (near) — her line written down late ("found three nike runnin shoes").
  //      One new word makes it his. One or two words after she stopped are always his.
  // A real interruption with different words still stops her (bargein.js onWords, unchanged).
  var ECHO_TAIL_MS = 2500;
  var ANSWER_YES_NO = { yes: 1, yeah: 1, yep: 1, yup: 1, ya: 1, ok: 1, okay: 1, sure: 1, no: 1, nope: 1, nah: 1, correct: 1, right: 1 };
  var ANSWER_FILL = { the: 1, just: 1, please: 1, one: 1, ones: 1, uh: 1, um: 1, oh: 1, well: 1, thanks: 1, thank: 1, you: 1, go: 1, with: 1, let: 1, lets: 1, do: 1, want: 1, take: 1, like: 1 };
  function choicesOf(line) {
    var t = String(line || '').toLowerCase();
    if (!/[?？؟]\s*$/.test(t.trim())) return null;   // not a question
    if (!/\bor\b/.test(t)) return [];                 // a yes / no question: no choices (a comma is not a choice: "Hi Dana, what …?")
    return t.replace(/[?？؟]\s*$/, '').split(/,|;|\bor\b/).map(echoWords).filter(function (x) { return x.length; });
  }
  // the numbers in a line ("size 10", "under 50", "$59.99" -> 59, 99): a number she never said is never her echo
  function numsOf(s) { return String(s || '').match(/\d+/g) || []; }
  function newNumber(text, line) { var ln = numsOf(line); return numsOf(text).some(function (n) { return ln.indexOf(n) < 0; }); }
  function runIn(rest, seg) {
    for (var i = 0; i + rest.length <= seg.length; i++) {
      var ok = true;
      for (var k = 0; k < rest.length; k++) if (!(rest[k] === seg[i + k] || (wordStem(rest[k]).length >= 3 && wordStem(rest[k]) === wordStem(seg[i + k])))) { ok = false; break; }
      if (ok) return true;
    }
    return false;
  }
  // Is `text` a real answer to her question `line`? timing.tight: heard while her voice still sounded.
  function answerTo(text, line, timing) {
    var segs = choicesOf(line); if (!segs) return false;
    var hw = echoWords(text); if (!hw.length || hw.length > 6) return false;
    var lw = echoWords(line);
    var yn = hw.filter(function (w) { return ANSWER_YES_NO[w] && lw.indexOf(w) < 0; });
    var rest = hw.filter(function (w) { return !ANSWER_YES_NO[w] && !ANSWER_FILL[w]; });
    if (yn.length && (!rest.length || runIn(rest, lw))) return true;   // "yes", "yes open walmart" — a yes / no word she did not say
    // "okay open walmart" after "Okay, do you want me to open Walmart?": a yes word she DID say leads his reply, and the
    // rest is a run of her line that does NOT follow that word in her line (her echo "okay do you want" would) -> his answer
    if (ANSWER_YES_NO[hw[0]] && rest.length && hw.slice(1).every(function (w) { return !ANSWER_YES_NO[w]; }) && runIn(rest, lw)) {
      var at = lw.indexOf(hw[0]);
      if (at >= 0 && lw.slice(at + 1, at + 1 + rest.length).join(' ') !== rest.join(' ')) return true;
    }
    if (!rest.length || segs.length < 2 || (timing && timing.tight)) return false;
    var hits = segs.filter(function (sg) { return runIn(rest, sg); }).length;
    return hits === 1;   // exactly one of her choices (a word in every choice chooses nothing)
  }
  // lines = [{ text, at }] newest last; timing = { onHer, tight, near }; opts.skip = a line not to compare.
  function echoVerdict(text, lines, now, timing, opts) {
    var fw = echoWords(text);
    if (!fw.length) return false;
    var norm = fw.join(' ');
    var tm = timing || {};
    var list = (lines || []).filter(function (l) { return l && now - l.at <= 60000 && !(opts && opts.skip && l.text === opts.skip); });
    var newest = list.length ? list[list.length - 1] : null;
    if (newest && norm === echoWords(newest.text).join(' ')) return true;
    if (newest && now - newest.at <= 20000 && answerTo(text, newest.text, tm)) return false;
    for (var i = list.length - 1; i >= 0; i--) {
      var line = list[i];
      var lw = echoWords(line.text);
      if (!lw.length) continue;
      if (norm === lw.join(' ')) return true;
      if (newNumber(text, line.text)) continue;   // test 139: "red running shoes size 10" after "Looking for red running shoes now." is his
      if (fw.length >= 2 && tm.onHer && isFragmentOf(text, line.text, { onHerVoice: true, tight: tm.tight })) return true;
      if (fw.indexOf('right') >= 0 && isEchoOf(text, line.text)) return true;
      if (fw.length >= 4 && fw.length >= lw.length * 0.5 && isEchoOf(text, line.text)) return true;
      if (fw.length >= 3 && fw.every(function (w) { return lw.indexOf(w) >= 0; }) && isEchoOf(text, line.text)) return true;
      if (fw.length >= 3 && tm.near && !tm.onHer && now - line.at <= 30000 && isFragmentOf(text, line.text, { onHerVoice: true, strict: true })) return true;   // test 139: the late tail
    }
    return false;
  }

  // Build 117: is this FINAL her own recent line heard back? Strict
  // on purpose — a near-identical line, a large chunk of a longer
  // line, or the repeat-back question heard back ("black skinny
  // right"). A short genuine repeat ("red shoes" after an answer
  // that mentioned red shoes) is NOT echo and still searches.
  // Dec 20, 2026: plus short/misheard pieces that started on her voice
  // (isFragmentOf). opts.skip: one line not to compare against (the
  // 12 s cap's own "Looking for …" line, which repeats his words).
  function isEchoFinal(text, opts) {
    if (!echoWords(text).length) return false;
    // test 139 (R1): the one pure verdict (echoVerdict) — same rules as before plus the answer boundary and the late tail
    return echoVerdict(text, recentSpoken, Date.now(), startedOnHerVoice(), opts);
  }
  // Cut the reading off when the person starts talking (not on echo).
  // Dec 6 fix 3 (cut off mid-sentence): only a FINAL result can cut the
  // reading off, and only when it is clearly the person — three words
  // or more, and not her own voice coming back through the speaker.
  // Interim results are partial and often wrong, and the mic hearing
  // her own words back and mishearing them used to cancel her
  // mid-word, then she went quiet. A one- or two-word fragment never
  // cuts in on its own: a real "stop" still works — it reaches
  // handleFinal and stops the turn there. Callers only pass final
  // results here; interim results only update the heard-words line.
  // Build 130 (results 3 at a time, interrupt any time): a SHORT command
  // said on its own — "next", "more", "stop", "wait", "number 2", "buy
  // number 2" — also cuts her off at once (final results only, never her
  // whole line heard back), so he never has to wait for three results to
  // finish. "Stop" / "wait" said over her reading only hushes her and she
  // keeps listening (handleFinal: hushedAt); said when she is quiet it
  // still ends the conversation, as before.
  var hushedAt = 0;
  var SHORT_CUT_RE = /^(?:next|more|next one|next three|more please|go on|stop|stop it|stop talking|wait|hold on|pause|quiet|be quiet|shh+|enough|that's enough|thats enough|okay stop|ok stop|(?:buy |open |tell me about )?(?:number |item )?(?:\d+|one|two|three|four|five|six|seven|eight|nine|first|second|third))$/;
  function shortCut(text) { return SHORT_CUT_RE.test(String(text || '').toLowerCase().replace(/[’‘]/g, "'").replace(/[^a-z0-9\s']/g, ' ').replace(/\s+/g, ' ').trim()); }
  // Apply-five item 2 (Dec 22): the same shared rule as the live voice
  // (bargein.js onWords) also runs on INTERIM words, so his first clear words
  // cut her off at once instead of after he finishes his sentence: a stop
  // word, or two+ words that are mostly not hers ("red shoes"). Her own
  // voice heard back never cuts — the shared echo rule AND the Dec 20 echo
  // guard (isEchoFinal) must both say it is him. cancelSpeech() drops every
  // queued line too. The mic is never muted while she talks.
  function bargeIn(text, isFinal) {
    if (!speakingNow() || !text) return false;
    var final = isFinal !== false;
    var sc = shortCut(text);
    var oldRule = final && (sc || echoWords(text).length >= 3) && !(sc ? echoWords(text).join(' ') === echoWords(lastSpokenText()).join(' ') : isEcho(text));
    var B = root.BAIN_BARGEIN, d = null;
    if (!oldRule && B && B.onWords) {
      var tmB = null; try { tmB = startedOnHerVoice(); } catch (eT) { tmB = null; }
      d = B.onWords({ herSpeaking: true, text: text, herText: lastSpokenText(), final: final, onsetTight: !!(tmB && tmB.tight) });   // test 142: the real on-her-voice timing (an answer over her passes only off her voice)
      if (d.action !== 'cut' || isEchoFinal(String(text).trim()) || isSysLine(String(text).trim())) return false;
      if (sc && echoWords(text).join(' ') === echoWords(lastSpokenText()).join(' ')) return false;
    } else if (!oldRule) return false;
    cancelSpeech(); hushedAt = Date.now();
    try { if (root.BAIN_WAITSOUND) root.BAIN_WAITSOUND.stop('interrupt'); } catch (e) {}
    return true;
  }
  // Dec 10 name greeting, scoped: while the mic-live listen line — the
  // greeting, or the first-run name ask — is the line playing, an
  // interim transcript cuts it at once, so "red shoes" spoken over it
  // stops it immediately and the final then runs as a normal request.
  // Scoped to that line only: the line now sounding must BE the listen
  // line (session.greetingLine, set at mic-live), and the words must
  // not be the line's own echo. Every other line keeps the Dec 6 fix-3
  // rule above — interim never cuts, only a final of 3+ words, not echo.
  function bargeInGreeting(text) {
    if (!speakingNow() || !text) return false;
    if (!session || !session.greetingLine) return false;
    if (!isEchoOf(lastSpokenText(), session.greetingLine)) return false;
    if (isEcho(text)) return false;
    cancelSpeech(); return true;
  }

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
  // Dec 12 listener fix: native diagnostics snapshots (no transcript
  // text — counters, levels, timings, error codes) upload to the same
  // /api/ai/fail store the live call uses, so a silent native failure
  // can never happen again. Summary/error/deaf/endpoint stages only.
  // Build 114: + zero-buffer stage, and the trace is ordered
  // most-important-first (the server caps entry count/length — build
  // 113's session entry was cut off mid-value when keys were sorted).
  var lastDiag = null;
  var DIAG_TRACE_ORDER = ['stage', 'handover', 'code', 'endpointReason', 'completeness', 'turnStartRetry', 'engine', 'buffers', 'yielded', 'maxRMS', 'firstBufferMs', 'lastBufferMs', 'speechMs', 'firstPartialMs', 'finalMs', 'results', 'elapsedMs', 'watchdog', 'restarts', 'lastRestart', 'deafFallback', 'resultsEnded', 'resultsError', 'configChanges', 'interruptions', 'routeChanges', 'engineRunning', 'sessionError', 'engineStartError', 'session', 'tapFormat', 'analyzerFormat', 'preset', 'pinnedLocale', 'supportedLocale', 'assetsInstalled', 'auth'];
  function nativeDiagnostic(d) {
    if (!d || typeof d !== 'object') return;
    lastDiag = d;
    if (['summary', 'error', 'deaf', 'converter-failed', 'endpoint', 'zero-buffer', 'flow-dead'].indexOf(d.stage) < 0) return;
    try {
      var seen = {}, keys = [];
      DIAG_TRACE_ORDER.forEach(function (k) { if (d[k] != null) { keys.push(k); seen[k] = 1; } });
      Object.keys(d).sort().forEach(function (k) { if (!seen[k]) keys.push(k); });
      var trace = keys.map(function (k) { return k + '=' + String(d[k]).slice(0, 200); });
      var body = JSON.stringify({ key: 'native-diag', detail: String(d.stage || ''), trace: trace, ua: navigator.userAgent });
      if (navigator.sendBeacon) navigator.sendBeacon('/api/ai/fail', new Blob([body], { type: 'application/json' }));
      else fetch('/api/ai/fail', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: body, keepalive: true }).catch(function () {});
    } catch (e) {}
  }
  // Dec 12: she already greeted in the native phase — the live call
  // must not greet again (the doubling he reported).
  function markGreeted() { try { root.__bainGreetedAt = Date.now(); } catch (e) {} }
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

  // Build 122: card state word — Listening / Searching / Speaking.
  function setCard(word) {
    var doc = root.document; if (!doc) return;
    var l = doc.getElementById('talkLabel');
    if (l) l.textContent = word + '… tap to stop';
    try { if (doc.body && doc.body.dataset) doc.body.dataset.cardState = word.toLowerCase(); } catch (e) {}
  }
  // Build 127 (Dec 21 video: the card said "Listening" while she read
  // the greeting). Web path (no native bridge — WebKit speechSynthesis):
  // there is no started/ended event per line here, so the card says
  // Speaking now and goes back to Listening (or Searching) once the
  // voice has gone quiet: after the line's estimated length, then
  // re-checked every 400 ms while the phone still reports speaking
  // (capped at 30 s more). A newer line or a stopped session wins. The
  // mic stays live the whole time: barge-in does not read this label.
  var webCardSeq = 0;
  function webSpeakingCard(text) {
    if (!session || session.stopping || !root.document) return;
    setCard('Speaking');
    var my = ++webCardSeq, s = session, extra = 0;
    var first = Math.max(1500, Math.min(20000, String(text || '').length * 75 / slowFactor()));
    function check() {
      if (my !== webCardSeq || session !== s || !session || session.stopping) return;
      var doc = root.document, cs = '';
      try { cs = (doc && doc.body && doc.body.dataset && doc.body.dataset.cardState) || ''; } catch (e) {}
      if (cs && cs !== 'speaking') return;   // something else already moved the card on
      if (speakingNow() && extra < 30000) { extra += 400; root.setTimeout(check, 400); return; }
      setCard(hunt.active ? 'Searching' : 'Listening');
    }
    root.setTimeout(check, first);
  }
  function setLabel(listening) {
    var doc = root.document; if (!doc) return;
    var l = doc.getElementById('talkLabel');
    if (listening) {
      // Build 127: the mic going live while her native voice is still
      // sounding is not "Listening" on the card — the native 'ended'
      // event switches it to Listening the moment she stops.
      if (nativeSpeech.speaking && nativeSpeech.started && session && !session.stopping) { setCard('Speaking'); return; }   // test 136 (4A): only a line that REALLY started
      if (l) l.textContent = 'Listening… tap to stop'; return;
    }
    var a = A(); if (a && a.ui) { try { a.ui(); } catch (e) {} }   // restores "Tap and speak" from ai.js
  }
  function heard(x) { var e = root.document && root.document.getElementById('heard'); if (e) e.textContent = x; }
  function clearIdle() { if (session && session.idleTimer) { try { root.clearTimeout(session.idleTimer); } catch (e) {} session.idleTimer = null; } }
  function armIdle(idleS) {
    if (!session) return;
    clearIdle();
    var ms = idleMs(idleS);
    session.idleTimer = root.setTimeout(function () {
      if (!session) return;
      // Dec 6 fix 3 (cut off mid-sentence): the turn ends only after a
      // real gap of silence. While she is still reading an answer, the
      // silence clock has not started — wait and check again instead of
      // ending the session under her, or she goes quiet and nothing
      // restarts the listening. Capped at 3 waits, so a stuck voice
      // cannot hold the session open forever.
      if (speakingNow()) {
        session.idleDefers = (session.idleDefers || 0) + 1;
        if (session.idleDefers <= 3) { armIdle(session.idleS); return; }
      }
      stop(true, true);
    }, ms);   // ~18 s of silence ends the session (a long answer still reading is left to finish)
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
        // Build 126: never nudge while she is speaking or within
        // 4.5 s after she stops — Dec 16 the greeting + welcome +
        // running-low lines stacked, the nudge piled on, and the mic
        // heard the whole stack back as a turn he never said. The
        // nudge needs real silence from BOTH sides first.
        if (speakingNow() || Date.now() - lastSpeechEndedAt < 4500) {
          session.watchdogTimer = root.setTimeout(function () {
            if (!session || session.stopping || session.heardAny) return;
            armWatchdog();
          }, 1000);
          return;
        }
        if (userMidSentence()) { armWatchdog(); return; }   // build 122
        session.nudged = true;
        var line = nudgeLine(); session.sysLine = line; speakSystem(line);
        armWatchdog();
        return;
      }
      // Build 129: the phone's listener already returned words (even only
      // her echo), so the mic works — keep listening; the idle timer
      // ends the session if he stays silent. No "can't hear you" handover.
      if (session.mode === 'native' && session.micAlive) return;
      if (session.mode === 'native') { nativeDead = true; switchToLiveCall(); return; }
      webDead = true;
      if (!nativeDead && nativeBridge()) switchToNative();
      else switchToLiveCall();
    }, first ? NUDGE_MS : WATCHDOG_MS - NUDGE_MS);
  }
  // Build 123: after she finishes an answer, 4 s of silence earns one
  // short prompt ("What else would you like to find?"); 7 more silent
  // seconds return the card to Tap to talk. Any word from the person
  // cancels both. Never over a pending question (clarify/repeat-back/
  // feedback), never while she is still speaking or he is mid-sentence.
  var afterAnswerTimer = null, afterAnswerStopTimer = null, lastAnswerEndedAt = 0;
  function clearAfterAnswerPrompt() {
    if (afterAnswerTimer) { try { root.clearTimeout(afterAnswerTimer); } catch (e) {} afterAnswerTimer = null; }
    if (afterAnswerStopTimer) { try { root.clearTimeout(afterAnswerStopTimer); } catch (e2) {} afterAnswerStopTimer = null; }
  }
  function armAfterAnswerPrompt() {
    clearAfterAnswerPrompt();
    if (!session || session.stopping) return;
    var endedAt = lastAnswerEndedAt || Date.now();
    afterAnswerTimer = root.setTimeout(function () {
      afterAnswerTimer = null;
      if (!session || session.stopping || speakingNow() || userMidSentence()) return;
      if (lastPartialAt > endedAt || lastFinalAt > endedAt) return;   // he already spoke
      if (pendingClarify || pendingRepeat || pendingFeedback) return; // a question is waiting for his answer
      speakSystem('What else would you like to find?', null, { kind: 'prompt' });
      afterAnswerStopTimer = root.setTimeout(function () {
        afterAnswerStopTimer = null;
        if (!session || session.stopping || speakingNow() || userMidSentence()) return;
        if (lastPartialAt > endedAt || lastFinalAt > endedAt) return;
        stop(true, true);   // back to Tap to talk, promptly — no silent Listening
      }, 7000);
    }, 4000);
  }
  // Build 123: cancel whatever wrong search is in flight — the fetch,
  // the hunt narration, the fill-in poll, held/pending questions and
  // her voice — so a correction starts from a clean slate.
  function cancelInFlightTurn() {
    turnSeq++;
    if (turnAbort) { try { turnAbort.abort(); } catch (e) {} turnAbort = null; }
    clearAfterAnswerPrompt();
    clearHeldFinal();
    pendingRepeat = null;
    pendingClarify = null;
    try { specReset(); } catch (e2) {}
    fillSeq++;
    huntStop();
    cancelSpeech();
  }

  // ---- the mic-live moment (build 110) ----
  // The beep, the "Listening…" label and the timers all belong here —
  // when the listener reports it is actually live (native onStarted /
  // web rec.onstart) — not at tap time. The watchdog and the idle
  // timer are re-armed here, so the 10 s counts from mic-live, not
  // from the tap. Guard: a result already heard means the watchdog
  // already stood down — do not re-arm it; the label still updates.
  // Guard: a session that already ended does nothing.
  // Dec 10 fast start: the app also speaks one short line at once, so
  // a blind listener knows to speak now instead of waiting in silence.
  function micLive(engine) {
    if (!session) return;
    session.micLive = true;
    if (engine) session.engine = engine;
    try { root.document.body.classList.add('ai-on'); } catch (e) {}   // beeps.js fires the high beep on this
    setLabel(true);
    // Dec 10 fast start: speak one short line at once, so a blind
    // listener knows to speak now. Once per session — a handover to the
    // other listener already told him what is happening. Spoken before
    // the status is set, so the status still reads 'Listening…'
    // (speak() also writes the spoken line to the status).
    if (!session.listenSaid) {
      session.listenSaid = true;
      // Test 134: after a dead-mic fallback from the live call, the first line is
      // the plain mic message (it already asks what he is looking for) — not a
      // second greeting and not the name question.
      var firstLine = pendingFirstLine; pendingFirstLine = null;
      var line = firstLine || listenLine(); session.sysLine = line;
      // Dec 10 name greeting: this listen line is the greeting (or the
      // first-run name ask) — the one line an interim transcript may
      // cut (bargeInGreeting). Every later line is an ordinary line.
      session.greetingLine = line;
      // Dec 10 name greeting: the first-run ask needs an answer back —
      // the next final transcript is the name (or "skip"), not a search.
      var N0 = root.BAIN_NAME;
      session.expectingName = !firstLine && !!(N0 && (N0.shouldAsk ? N0.shouldAsk() : !N0.asked()));
      // Build 122: protect the greeting until it has actually played.
      // markGreeted/noteAsk happen when speech starts (native event,
      // or at once on the web path below) — never optimistically, or a
      // cut greeting is counted as heard and never said again.
      session.greetingPlaying = true; session.greetHeard = false;
      speakSystem(line, null, { queueIfSpeaking: true });   // Build 115: native voice, right after the beep, mic stays live for barge-in
      if (!nativeBridge()) {
        session.greetHeard = true; markGreeted();
        try { if (session.expectingName && N0 && N0.noteAsk) N0.noteAsk(); } catch (eN) {}
      }
      // Lost ended event: release the queue after the greeting's
      // estimated length so nothing waits behind it forever.
      var greetMs = Math.max(2500, Math.min(9000, line.length * 85));
      session.greetTimer = root.setTimeout(function () {
        if (!session) return;
        session.greetingPlaying = false; session.greetTimer = null;
        flushSpeechQueue();
      }, greetMs);
    }
    status('Listening…');
    awakeHold(); noteNativeActivity();
    // Dec 8 (Job 5 polish): the last cart, read back when he returns —
    // once per page load, a short line with the count, never the whole
    // list unprompted ("show my list" reads it all).
    try { if (root.BAIN_BUYWALK && root.BAIN_BUYWALK.maybeWelcomeBack) root.BAIN_BUYWALK.maybeWelcomeBack(); } catch (e) {}
    // Job 6: joined a shared list from an invite link — say so once.
    try { var SH2 = root.BAIN_SHARE; if (SH2 && SH2.takeJoinNotice) { var jn = SH2.takeJoinNotice(); if (jn) speak(jn); } } catch (e) {}
    armIdle(session.idleS);
    // A slow start still gets a full 10 s after mic-live: the watchdog
    // restarts its nudge cycle here, even if a nudge already spoke
    // before the mic went live (otherwise the post-mic-live listen
    // would be only the 5 s left of the tap-time cycle).
    if (!session.heardAny) { session.nudged = false; armWatchdog(); }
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
    session.micLive = false;   // the new listener is not live yet — its onStarted marks it (build 110)
    session.nudged = false;    // the new listener gets its own 5 s + nudge (Dec 10 fast start)
    // Build 122: no second greeting IF it was heard; if it never
    // sounded, the native mic-live greets (queued behind the handover).
    session.listenSaid = !!session.greetHeard;
    session.idleDefers = 0;
    speakSystem("I can't hear you in the app. Trying the phone's own listening instead.");
    nativePost({ action: 'start', locale: lang() });
    // The label stays as it was and the class stays on (no beep churn
    // mid-handover); the status says Getting ready… until onStarted fires.
    status('Getting ready…');
    awakeHold(); noteNativeActivity();
    armIdle(session.idleS);
    armWatchdog();   // the native listener gets the same 10 seconds to prove it hears
  }
  function switchToLiveCall() {
    if (!session) return;
    var greeted = !!session.greetHeard;   // build 122: only a greeting that sounded counts
    // Build 129: the voice he chose wins. On the Cheaper voice (chosen,
    // or Better used up for today) a silent or deaf turn session must
    // NEVER open the paid live call by itself — the self-test found the
    // watchdog doing exactly that when the mic only heard her own echo.
    // Plain line, session ends, one tap starts again.
    var VMx = root.BAIN_VOICEMODE;
    if (VMx && typeof VMx.effective === 'function' && VMx.effective() === 'cheaper') {
      stop(true, true, true);
      if (greeted) markGreeted();
      nativeDiagnostic({ stage: 'error', handover: 'cheaper-no-live-call', code: lastNativeError || '' });
      speakSystem("I can't hear you right now. Tap Talk and try again.");
      return;
    }
    stop(true, true, false);   // ends the session (and tells the native listener to stop, if it was on); the answer still reading finishes instead of being cut off mid-word (Dec 6 fix 3). resumeWake false: the live call owns the mic now, not the wake listener.
    if (greeted) markGreeted();   // no second greeting in the live call (Dec 12 doubling fix)
    if (!origToggle) {
      speak('The microphone is blocked for this page. Allow the microphone in your browser settings, or type your search below.');
      return;
    }
    // Dec 12: the handover line must actually be HEARD before the live
    // call grabs the audio session — it was swallowed every time when
    // the toggle fired 1.5 s later mid-utterance.
    // Build 115: the line is spoken natively and the toggle waits for
    // its ended event (5 s cap). The old poll toggled at 600 ms when
    // WebKit TTS had not even started yet (the ~3.85 s start delay),
    // so the live call swallowed the line. No bridge: old poll path.
    if (fallbackTimer) { try { root.clearTimeout(fallbackTimer); } catch (e) {} }
    var toggled = false;
    var doToggle = function () {
      if (toggled) return; toggled = true;
      if (fallbackTimer) { try { root.clearTimeout(fallbackTimer); } catch (e3) {} fallbackTimer = null; }
      // Build 117: prove the handover actually opened the live call.
      // Dec 14 a turn-start death ('!int', retry included) left no
      // live call in the records — now the toggle itself uploads a
      // native-diag trace, so a missing handover can never be silent.
      nativeDiagnostic({ stage: 'error', handover: 'live-call-opened', code: lastNativeError || '' });
      try { origToggle(); } catch (e2) {}
    };
    var native = speakSystem("I can't hear you in the app, so I'll switch to the live voice call instead.", function () { doToggle(); });
    if (native) {
      fallbackTimer = root.setTimeout(doToggle, 5000);   // cap: never wait forever on a lost event
    } else {
      var waited = 0;
      var step = function () {
        waited += 250;
        if (speakingNow() && waited < 3500) { fallbackTimer = root.setTimeout(step, 250); return; }
        doToggle();
      };
      fallbackTimer = root.setTimeout(step, 600);
    }
  }
  function startNative() {
    // The phone's own listener, via the iPhone wrapper bridge — the
    // FIRST choice inside the app (the web listener is dead there).
    if (!nativeBridge()) return false;
    primeSpeech();   // same tap-gesture unlock as the web path, so later answers are heard
    lastPartialAt = 0; lastFinalAt = 0; clearHeldFinal();
    session = { rec: null, mode: 'native', heardAny: false, micLive: false, nudged: false, listenSaid: false, sysLine: null, greetingLine: null, expectingName: false, idleTimer: null, restartTimer: null, watchdogTimer: null, stopping: false, idleS: IDLE_DEFAULT_S, idleDefers: 0 };
    // Build 110: no beep, no "Listening…" yet — the mic is not live.
    // onStarted (micLive) adds 'ai-on', the label and the timers.
    status('Getting ready…');
    awakeHold(); noteNativeActivity();
    nativePost({ action: 'start', locale: lang() });
    armIdle(IDLE_DEFAULT_S);
    armWatchdog();   // outer guard only — re-armed at mic-live
    return true;
  }
  // Build 117 echo guard: do not restart listening while she is
  // still speaking. Build 116 restarted at once on endpoint; the mic
  // heard her own answer, endpointed on it, and she answered herself
  // back-and-forth. Now the restart waits until the spoken line has
  // finished + ~300 ms. A genuine barge-in final that lands while
  // the mic is already live still cuts her off (bargeIn), and a tap
  // still restarts at once (restart()).
  function scheduleRelisten() {
    if (!session || session.stopping || session.mode !== 'native') return;
    if (session.relistenTimer) return;
    var mine = session;
    var step = function () {
      if (!session || session !== mine || session.stopping || session.mode !== 'native') return;
      if (speakingNow()) { mine.relistenTimer = root.setTimeout(step, 200); return; }
      mine.relistenStep = null;
      mine.relistenTimer = root.setTimeout(function () {
        mine.relistenTimer = null;
        if (!session || session !== mine || session.stopping || session.mode !== 'native') return;
        if (speakingNow()) { scheduleRelisten(); return; }   // a new line started in the gap
        session.micLive = false;
        session.heardAny = false;
        session.nudged = false;
        specReset();
        nativePost({ action: 'start', locale: lang() });
        armWatchdog();
      }, 300);
    };
    mine.relistenStep = step;   // speech-ended event wakes it at once (nativeSpeechEvent)
    step();
  }
  // Answers from the wrapper's own listener — the same handling as the
  // web listener's results: interim words show and cut only the
  // greeting, a final transcript runs the turn.
  function nativeResult(r) {
    if (!session || session.stopping || session.mode !== 'native') return;
    pokeUse();
    var text = r && typeof r.text === 'string' ? r.text : '';
    if (!text) return;
    // Dec 10 fast start: the app's own lines (listen line, nudge) coming
    // back through the speaker are not his words — they never disarm
    // the watchdog and never run a turn.
    if (!isSysLine(text) && !isEchoFinal(text) && !session.heardAny) { session.heardAny = true; clearWatchdog(); }
    session.micAlive = true;   // build 129: even her own echo proves the mic hears — no "can't hear you" handover
    noteUserSpeech(text, !!r.isFinal);   // build 122
    if (r.isFinal) { heard(text.trim()); bargeInGreeting(text.trim()); bargeIn(text.trim()); if (text.trim() && (!isSysLine(text.trim()) || isNameAnswer(text.trim()))) finalWithHearing(text.trim(), Array.isArray(r.alternatives) ? [{ text: text.trim(), confidence: typeof r.confidence === 'number' ? r.confidence : 0 }].concat(r.alternatives.map(function (a) { return typeof a === 'string' ? { text: a, confidence: 0 } : { text: String((a && a.text) || ''), confidence: Number((a && a.confidence) || 0) }; })) : (typeof r.confidence === 'number' ? [{ text: text.trim(), confidence: r.confidence }] : null)); }
    else { heard(text); bargeInGreeting(text) || bargeIn(text.trim(), false); specNotePartial(text); }   // interim cuts only the greeting, never an ordinary line (Dec 6 fix 3); build 116: stable partials start the speculative search
  }
  function nativeError(e) {
    if (!session || session.stopping || session.mode !== 'native') return;
    nativeDead = true;
    // The code is kept on the page for the next test, and the fallback
    // below still runs. On screen, testing builds show the code; regular
    // users only ever see the simple message — never tech talk.
    var code = e && e.code ? e.code : 'unknown';
    lastNativeError = code;
    status("Couldn't hear — trying again…");
    // The phone's own listener failed. The web listener is still worth
    // one try — it works in Safari, and it did deliver once in the app —
    // and its watchdog still hands over to the live call if it stays
    // silent. Only when the web listener has proved dead too does the
    // tap go straight to the live call.
    // Dec 12: proven-dead native (deaf with speech at the mic,
    // converter refusing buffers, no listener, no permission) goes
    // STRAIGHT to the live call — the web listener is dead in the app
    // (WebKit 321436) and trying it only adds 10 s of silence.
    // Build 114: native-zero-buffer (mic tap delivered nothing for
    // 3 s, engine restart included) is the same proven-dead case —
    // switchToLiveCall speaks the handover line, then toggles.
    if (['native-deaf', 'native-zero-buffer', 'native-flow-dead', 'converter-failed', 'no-listener-available', 'speech-permission-denied', 'analyzer-ended'].indexOf(code) >= 0) { switchToLiveCall(); return; }
    if (!webDead && supported()) { stop(true, true, false); startWeb(); return; }   // keepTalking: the answer still reading is not cut off mid-word (Dec 6 fix 3); resumeWake false: a new listener is starting, not the wake word
    switchToLiveCall();
  }
  function nativeStopped() {
    if (!session || session.stopping || session.mode !== 'native') return;
    // The phone's listener stopped on its own: start it again, as the
    // web path does on onend — the watchdog still hands over to the live
    // call if nothing is ever heard.
    session.restartTimer = root.setTimeout(function () {
      if (!session || session.stopping || session.mode !== 'native') return;
      if (speakingNow()) { scheduleRelisten(); return; }   // build 117 echo guard
      nativePost({ action: 'start', locale: lang() });
    }, RESTART_MS);
  }

  // ---------- build 116: speculative search on stable partials ----------
  // Dec 14 (user, after watching ChatGPT): break the sentence into
  // pieces very fast, so most words are already in the middle of the
  // search before he finishes — then the whole picture, correctly and
  // faster. ChatGPT itself is speech-to-speech (one model, audio in,
  // audio out); what we copy is the OVERLAP, the way Alexa/Google
  // prefetch on a preliminary hypothesis: while he still speaks, a
  // stable partial prefix starts a read-only speculative search on the
  // cheap server paths only (cache / memory / D1 index — never the
  // live AI search, never the caps or budget: see _worker.js
  // speculative). Results are NEVER spoken or shown from speculation.
  // On the final transcript, the speculative query rides along as a
  // hint only when the final words match it; the server then answers
  // from the warmed cache and composes the spoken line as always. A
  // changed sentence discards the speculation and searches normally.
  var SPEC_DEBOUNCE_MS = 300;      // stable prefix unchanged this long before firing
  var SPEC_MAX_ATTEMPTS = 3;       // per turn (LiveKit preemptive default)
  var SPEC_MAX_SPEECH_MS = 10000;  // no new speculation past 10 s of speech
  var TURN_CAP_MS = 12000;         // hard turn cap: never listen 45 s again
  var SPEC_STOP = { i: 1, me: 1, my: 1, the: 1, a: 1, an: 1, please: 1, for: 1, to: 1, of: 1, in: 1, on: 1, at: 1, with: 1, and: 1, or: 1, some: 1, any: 1, want: 1, need: 1, looking: 1, look: 1, find: 1, search: 1, show: 1, get: 1, buy: 1, give: 1, can: 1, you: 1, could: 1, would: 1, like: 1, um: 1, uh: 1, er: 1 };
  function specWords(text) {
    return String(text || '').toLowerCase().replace(/[^\p{L}\p{N}\s]/gu, ' ').split(/\s+/).filter(Boolean);
  }
  // Strip the spoken wrapper ("I want…", "find me…", "search for…") so
  // the speculative query is the product words the turn model would
  // extract — that is what makes the warmed cache key match the final.
  function specCleanQuery(text) {
    var w = specWords(text);
    var lead = ['i', 'want', 'need', 'would', 'like', 'looking', 'look', 'find', 'search', 'show', 'get', 'buy', 'give', 'me', 'please', 'can', 'you', 'could', 'for', 'a', 'an', 'the', 'some'];
    while (w.length > 1 && lead.indexOf(w[0]) >= 0) w.shift();
    return w.join(' ');
  }
  function specContentWords(text) {
    return specWords(specCleanQuery(text)).filter(function (w) { return !SPEC_STOP[w]; });
  }
  // The words that stopped changing between two partial updates: the
  // common word prefix. Volatile partials rewrite their tail; the
  // prefix is what can safely start work.
  function specStablePrefix(prev, cur) {
    var a = specWords(prev), b = specWords(cur), out = [];
    for (var i = 0; i < a.length && i < b.length; i++) {
      if (a[i] !== b[i]) break;
      out.push(b[i]);
    }
    return out.join(' ');
  }
  // Completeness-aware endpointing (build 116, tightened build 117):
  // does this partial sound finished? A trailing conjunction /
  // preposition / filler / article ("shoes for…", "red and…",
  // "size…") waits longer. Build 116 called every other fragment
  // "complete" and closed the turn after 0.5 s of silence, chopping
  // sentences into pieces ("black skinny slim skinny slim" — Dec 14
  // test). Now a partial is complete only with >= 3 content words, a
  // known shopping noun ("red shoes", "kitchen faucet"), or a lone
  // command word ("yes", "stop"); fragments default to incomplete
  // and get the full 2.5 s. The Swift meter applies the same rule to
  // the real silence signal (0.9 s complete, 2.5 s incomplete, 1 s
  // unknown); this copy is the tested reference for the word lists —
  // keep the two in step.
  var INCOMPLETE_TAIL = { and: 1, or: 1, but: 1, for: 1, with: 1, without: 1, to: 1, the: 1, a: 1, an: 1, of: 1, in: 1, on: 1, at: 1, by: 1, from: 1, than: 1, then: 1, if: 1, because: 1, um: 1, uh: 1, er: 1, size: 1, number: 1, color: 1, colour: 1,
    // Build 122: more mid-sentence tails — possessives, comparisons and
    // qualifiers he pauses after ("shoes for my…", "under…", "like…").
    my: 1, your: 1, his: 1, her: 1, their: 1, this: 1, that: 1, these: 1, those: 1,
    under: 1, over: 1, about: 1, around: 1, like: 1, very: 1, really: 1, just: 1,
    hundred: 1, thousand: 1, percent: 1, dollars: 1, dollar: 1 };
  var SHOPPING_NOUNS = { shoes: 1, shoe: 1, sneakers: 1, sneaker: 1, boots: 1, boot: 1, sandals: 1, tie: 1, ties: 1, dress: 1, dresses: 1, shirt: 1, shirts: 1, pants: 1, jeans: 1, jacket: 1, coat: 1, hat: 1, gloves: 1, socks: 1, faucet: 1, faucets: 1, bottle: 1, bottles: 1, diapers: 1, diaper: 1, stroller: 1, headphones: 1, earbuds: 1, perfume: 1, screws: 1, screw: 1, drywall: 1, lamp: 1, chair: 1, table: 1, sofa: 1, bed: 1, phone: 1, laptop: 1, tv: 1, watch: 1, bag: 1, toys: 1, toy: 1, lego: 1, curtains: 1, curtain: 1, rug: 1, pillow: 1, blanket: 1, towel: 1, soap: 1, shampoo: 1, toothbrush: 1, player: 1, groceries: 1, milk: 1, bread: 1, eggs: 1, cheese: 1, chicken: 1, coffee: 1, stroller: 1, crib: 1, bike: 1, bicycle: 1, helmet: 1, glasses: 1, sunglasses: 1, wallet: 1, belt: 1, skirt: 1, sweater: 1, hoodie: 1, shorts: 1, underwear: 1, bra: 1, bras: 1, makeup: 1, lipstick: 1, toys: 1, game: 1, games: 1, book: 1, books: 1, charger: 1, cable: 1, battery: 1, batteries: 1, fridge: 1, oven: 1, washer: 1, dryer: 1, vacuum: 1, blender: 1, toaster: 1, microwave: 1, sink: 1, toilet: 1, shower: 1, mirror: 1, desk: 1, couch: 1, mattress: 1, sheets: 1, diapers: 1, wipes: 1, formula: 1, pacifier: 1,
    // Build 122: bedding / home / everyday nouns, so a clear request
    // ("cotton linens", "wireless doorbell") is complete and never
    // repeat-backed, while garble with no noun still is.
    linens: 1, linen: 1, duvet: 1, comforter: 1, quilt: 1, towels: 1, pillows: 1,
    blankets: 1, curtains: 1, rugs: 1, camera: 1, doorbell: 1, gift: 1, gifts: 1,
    pad: 1, mat: 1, kettle: 1, pots: 1, pot: 1, pan: 1, pans: 1, knife: 1, knives: 1,
    plate: 1, plates: 1, cup: 1, cups: 1, mug: 1, detergent: 1, tissues: 1, tissue: 1,
    paper: 1, batteries: 1, bulb: 1, bulbs: 1, filter: 1, filters: 1, pipe: 1, pipes: 1,
    valve: 1, hinge: 1, hinges: 1, nails: 1, nail: 1, bolts: 1, bolt: 1, paint: 1,
    glue: 1, tape: 1, drill: 1, hammer: 1, ladder: 1, stroller: 1, carseat: 1,
    backpack: 1, suitcase: 1, umbrella: 1, stroller: 1, scooter: 1, tricycle: 1,
    // Build 129 (self-test: "I need a suit size 44" was read back as
    // garble instead of searched — "suit" was missing): clothing nouns.
    suit: 1, suits: 1, blazer: 1, blazers: 1, tuxedo: 1, tux: 1, vest: 1, sweatshirt: 1,
    sweatpants: 1, leggings: 1, trousers: 1, slacks: 1, pajamas: 1, robe: 1, scarf: 1,
    scarves: 1, swimsuit: 1, bikini: 1, cardigan: 1, polo: 1, uniform: 1, boxers: 1,
    briefs: 1, blouse: 1, tshirt: 1, coats: 1, jackets: 1, hats: 1, kippah: 1, tallit: 1 };
  var COMMAND_WORDS = { yes: 1, no: 1, stop: 1, next: 1, back: 1, any: 1, all: 1, cancel: 1, goodbye: 1, thanks: 1, okay: 1, ok: 1, right: 1, correct: 1, sure: 1, yeah: 1, nope: 1 };
  function hasShoppingNoun(contentWords) {
    for (var i = 0; i < contentWords.length; i++) if (SHOPPING_NOUNS[contentWords[i]]) return true;
    return false;
  }
  // Phase 2 (Dec 22): whole-sentence rules (wholeitem.js) — shared with ai.js and Android.
  function WI() { return root.BAIN_WHOLEITEM || null; }
  var WHOLE_HOLD_MS = 2500;
  var fragCarry = null;   // {text, at}: an unfinished piece she asked him to finish
  function wiFragment(text) { try { var w = WI(); return !!(w && w.isFragment(text)); } catch (e) { return false; } }
  function fragmentAsk(text) {
    var t = String(text || '').trim().replace(/[.?!,]+$/, '');
    return 'I heard ' + (t ? '"' + t + '"' : 'part of it') + '. Say the whole thing, the brand and the item, and I\'ll find it.';
  }
  function completeness(text) {
    var w = specWords(text);
    if (!w.length) return 'unknown';
    if (INCOMPLETE_TAIL[w[w.length - 1]]) return 'incomplete';
    var content = specContentWords(text);
    if (!content.length) return 'incomplete';
    if (content.length >= 3) return 'complete';
    if (hasShoppingNoun(content)) return 'complete';
    if (content.length === 1 && COMMAND_WORDS[content[0]]) return 'complete';
    return 'incomplete';
  }
  // Speak-from-cache guard: the final words must be the speculative
  // words (same content-word set). "red shoes" speculated, "red shoes
  // size ten" final -> no match, search normally. Never guess.
  function specMatch(finalText, specQuery) {
    var a = specContentWords(finalText), b = specContentWords(specQuery);
    if (!a.length || a.length !== b.length) return false;
    var set = {}; b.forEach(function (w) { set[w] = (set[w] || 0) + 1; });
    for (var i = 0; i < a.length; i++) { if (!set[a[i]]) return false; set[a[i]]--; }
    return true;
  }
  var spec = null;
  function specFresh() {
    return { gen: 0, attempts: 0, prevPartial: '', lastPartial: '', stable: '', stableQuery: '',
      debounceTimer: null, capTimer: null, capFallbackTimer: null, firstPartialAt: 0,
      inFlightQuery: '', controller: null, result: null, lastAttemptQuery: '', outcome: 'none', capUsed: false };
  }
  function specReset() {
    if (spec) {
      if (spec.debounceTimer) { try { root.clearTimeout(spec.debounceTimer); } catch (e) {} }
      if (spec.capTimer) { try { root.clearTimeout(spec.capTimer); } catch (e2) {} }
      if (spec.capFallbackTimer) { try { root.clearTimeout(spec.capFallbackTimer); } catch (e3) {} }
      if (spec.controller) { try { spec.controller.abort(); } catch (e4) {} }
    }
    spec = specFresh();
  }
  specReset();
  function specTrigger(query) {
    if (!session || session.stopping) return;
    if (spec.attempts >= SPEC_MAX_ATTEMPTS) return;
    if (query === spec.lastAttemptQuery || query === spec.inFlightQuery) return;
    if (spec.result && spec.result.query === query && !spec.result.miss) return;
    spec.attempts++;
    spec.lastAttemptQuery = query;
    spec.inFlightQuery = query;
    var gen = ++spec.gen;
    if (spec.controller) { try { spec.controller.abort(); } catch (e) {} }
    spec.controller = (typeof root.AbortController !== 'undefined') ? new root.AbortController() : null;
    var body = turnBody(query);
    delete body.text;
    body.query = query;
    body.speculative = true;
    var opts = { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) };
    if (spec.controller) opts.signal = spec.controller.signal;
    root.fetch('/api/shop/search', opts)
      .then(function (r) { return r.json(); })
      .then(function (j) {
        if (gen !== spec.gen) return;   // superseded: a newer stable prefix replaced this one
        spec.inFlightQuery = '';
        if (!j || j.error || j.miss || !Array.isArray(j.products) || !j.products.length) {
          spec.result = { query: query, miss: true, at: Date.now() };
          spec.outcome = 'miss';
          return;
        }
        // Held, never spoken/shown: only the final-match hint uses it.
        spec.result = { query: query, miss: false, total: j.total || j.products.length, source: j.source || '', at: Date.now() };
        spec.outcome = 'ready';
      })
      .catch(function () {
        if (gen !== spec.gen) return;
        spec.inFlightQuery = '';
        spec.result = { query: query, miss: true, at: Date.now() };
        spec.outcome = 'miss';
      });
  }
  // One interim partial (native or web). Tracks the stable prefix,
  // debounces, and fires the speculative search; also arms the hard
  // turn cap backstop.
  function specNotePartial(text) {
    if (!session || session.stopping) return;
    var t = String(text || '').trim();
    if (t) noteUtterPartial();   // Dec 20, 2026: when this stretch of speech began (on her voice or after it)
    if (t) spec.rawLastPartial = t;   // Dec 20, 2026: the LATEST words heard, echo or not — the 12 s cap checks these, never only an old early piece
    if (!t || isSysLine(t)) return;
    var now = Date.now();
    if (!spec.firstPartialAt) {
      spec.firstPartialAt = now;
      spec.capUsed = false;
      // Hard cap backstop (build 116): partials flowing for 12 s with
      // no final (Dec 13: 38 s of "Listening", speech kept arriving so
      // silence-endpointing never fired) — ask the wrapper to finalize
      // now, say the progress line, and if no final lands in 2 s, run
      // the turn on the words already heard. Context is kept: the
      // session stays on and the next sentence continues normally.
      spec.capTimer = root.setTimeout(function () {
        if (!session || session.stopping || spec.capUsed) return;
        if (!spec.lastPartial || !specContentWords(spec.lastPartial).length) return;
        spec.capUsed = true;
        // Dec 20, 2026: 12 s of her OWN voice (a long answer, the hunt
        // lines) heard with no sentence end used to search here with
        // the echo check skipped. Same echo check as every final now —
        // her own words never start a search, never get an ack.
        // The latest raw words count too: 12 s of her voice arms the cap
        // on its first short piece ("Found"), and every later partial was
        // her echo — the cap must not search on that stale piece.
        var latestHeard = spec.rawLastPartial || spec.lastPartial;
        if (isSysLine(spec.lastPartial) || isEchoFinal(spec.lastPartial) ||
            (latestHeard !== spec.lastPartial && (isSysLine(latestHeard) || isEchoFinal(latestHeard)))) { spec.outcome = 'cap-echo'; return; }
        spec.outcome = 'cap';
        if (session.mode === 'native') nativePost({ action: 'finish' });
        // Build 128: a bare "yeah" is never announced as "Looking for
        // yeah." — handleFinal below decides (no search without an item).
        spec.capAck = ackOnly(spec.lastPartial) ? null : ackLine(spec.lastPartial);
        if (spec.capAck) speak(spec.capAck);
        var heardText = spec.lastPartial;
        spec.capFallbackTimer = root.setTimeout(function () {
          if (!session || session.stopping) return;
          if (spec.lastFinalAt && Date.now() - spec.lastFinalAt < 4000) return;
          handleFinal(heardText, { fromCap: true });   // build 117: no repeat-back on the cap's words. Dec 20, 2026: the echo check DOES run — skipping only the cap's own "Looking for …" line (it repeats his words)
          // Dedupe armed only AFTER the cap's own final ran, so the
          // late native final for the same words cannot search twice.
          spec.capFinalText = heardText; spec.capFinalAt = Date.now();
        }, 2000);
      }, TURN_CAP_MS);
    }
    var stable = specStablePrefix(spec.prevPartial, t);
    spec.prevPartial = t;
    spec.lastPartial = t;
    // Build 122: he is still talking — a held incomplete final waits
    // for his continuation (capped, so it can never wait forever).
    if (heldFinal && Date.now() - heldFinal.at < 4000) {
      if (heldFinal.timer) { try { root.clearTimeout(heldFinal.timer); } catch (eH) {} }
      var heldMine = heldFinal;
      heldMine.timer = root.setTimeout(function () {
        if (heldFinal !== heldMine) return;
        heldFinal = null;
        if (session && !session.stopping) handleFinal(heldMine.text, { held: true });
      }, 1400);
    }
    if (session.expectingName || pendingClarify || pendingRepeat) return;
    if (speakingNow() && isEcho(t)) return;
    var query = specCleanQuery(stable);
    if (specContentWords(query).length < 2) return;
    if (ackOnly(query)) return;   // build 128: "yeah yeah" / "okay sure" is not a product — no early search either
    if (query === spec.stableQuery) return;   // unchanged: debounce already running / done
    spec.stable = stable;
    spec.stableQuery = query;
    // A materially changed sentence discards a held result that no
    // longer matches where the words are heading.
    if (spec.result && !spec.result.miss && !specMatch(query, spec.result.query) &&
        specContentWords(query).join(' ').indexOf(specContentWords(spec.result.query).join(' ')) !== 0) {
      spec.result = null;
      spec.gen++;   // any in-flight answer for the old words is stale
      spec.outcome = 'discard';
    }
    if (spec.debounceTimer) { try { root.clearTimeout(spec.debounceTimer); } catch (e) {} }
    spec.debounceTimer = root.setTimeout(function () {
      spec.debounceTimer = null;
      if (!session || session.stopping) return;
      if (spec.stableQuery !== query) return;
      if (Date.now() - spec.firstPartialAt > SPEC_MAX_SPEECH_MS) return;
      // Dec 20, 2026: the early (speculative) search never runs on her
      // own words either — same echo check as a final.
      if (isSysLine(query) || isEchoFinal(query) || (spec.lastPartial && isEchoFinal(spec.lastPartial))) { spec.outcome = 'spec-echo'; return; }
      specTrigger(query);
    }, SPEC_DEBOUNCE_MS);
  }
  // A final landed: the cap/debounce clocks for this turn stop. The
  // held result stays briefly for postTurn's hint check.
  function specNoteFinal() {
    closeUtter();   // Dec 20, 2026: this stretch of speech is over (its on-her-voice flag is kept 4 s for the echo check)
    spec.lastFinalAt = Date.now();
    spec.firstPartialAt = 0;
    spec.prevPartial = '';
    spec.rawLastPartial = '';
    spec.stableQuery = '';
    spec.attempts = 0;
    spec.lastAttemptQuery = '';
    if (spec.debounceTimer) { try { root.clearTimeout(spec.debounceTimer); } catch (e) {} spec.debounceTimer = null; }
    if (spec.capTimer) { try { root.clearTimeout(spec.capTimer); } catch (e2) {} spec.capTimer = null; }
    if (spec.capFallbackTimer) { try { root.clearTimeout(spec.capFallbackTimer); } catch (e3) {} spec.capFallbackTimer = null; }
  }
  // The hint postTurn sends: only on an exact content-word match with
  // a fresh held result. Anything else is a miss/discard and the turn
  // searches normally — speculation can only ever make it faster.
  function specHintFor(text) {
    var r = spec.result;
    if (!r) { if (spec.outcome === 'ready') spec.outcome = 'discard'; return null; }
    if (r.miss) { spec.outcome = 'miss'; return null; }
    if (Date.now() - r.at > 30000) { spec.outcome = 'discard'; return null; }
    if (!specMatch(text, r.query)) { spec.outcome = 'discard'; return null; }
    spec.outcome = 'hit';
    return r.query;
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

  // Build 110 (C): restart listening in ONE tap while she talks.
  // Native path: no low beep, no wake churn — the session stays on,
  // 'ai-on' stays on, and a fresh start is posted; the watchdog is
  // armed as the outer guard and re-armed at mic-live. Web path: the
  // fallback stop-then-start (a low+high beep pair is acceptable there).
  function restart() {
    if (!session) return false;
    if (session.mode === 'native') {
      // Build 122: a tap that cut the greeting before it ever sounded
      // (and he has not spoken) re-greets on the next mic-live instead
      // of leaving the open greeting-less.
      var regreet = !!(session.greetingLine && !session.greetHeard && !session.heardAny);
      cancelSpeech();
      if (regreet) { session.listenSaid = false; session.greetingLine = null; }
      clearIdle(); clearWatchdog();
      if (session.restartTimer) { try { root.clearTimeout(session.restartTimer); } catch (e) {} session.restartTimer = null; }
      if (session.relistenTimer) { try { root.clearTimeout(session.relistenTimer); } catch (e5) {} session.relistenTimer = null; }
      session.heardAny = false;
      session.micLive = false;
      specReset();   // build 116: fresh speculation for the restarted listen
      session.nudged = false;   // Dec 10 fast start: a restarted listen gets a fresh nudge cycle
      session.idleDefers = 0;
      // 'ai-on' stays on: listening continues, so beeps.js fires no low beep.
      primeSpeech();
      nativePost({ action: 'start', locale: lang() });
      armWatchdog();
      return true;
    }
    stop(false, false, false);
    return start();
  }

  function start() {
    if (session) { stop(false); return; }
    // Build 110 (E): decide the path FIRST. The native path needs no
    // wakeStop — the wrapper's start action stands the wake listener
    // down itself. The web path (and the live-call fallthrough in
    // wrapAI) still needs it: the two must never hold the mic together.
    if (!nativeDead && nativeBridge()) return startNative();
    nativePost({ action: 'wakeStop' });
    // Inside the app the phone's own listener goes first: the web
    // listener starts but never delivers a word in the web view (WebKit
    // bug 321436), so there is no reason to wait 10 seconds to find
    // that out again. In a browser there is no bridge, so the web
    // listener is the only choice, as before.
    if (webDead) return false;   // both proved dead: wrapAI falls through to the live call
    return startWeb();
  }

  function startWeb() {
    var SR = root.SpeechRecognition || root.webkitSpeechRecognition;
    if (!SR) return false;
    primeSpeech();
    // Dec 6 fix 2 (quiet mic): ask the wrapper for the recognition
    // mode before the web listener starts — the wrapper's voiceChat
    // mode can starve the web listener of a clean mic feed. No-op in
    // a browser (no bridge); ignored while the native listener runs.
    nativePost({ action: 'prepare' });
    var rec;
    try { rec = new SR(); } catch (e) { return false; }
    session = { rec: rec, mode: 'web', heardAny: false, micLive: false, nudged: false, listenSaid: false, sysLine: null, greetingLine: null, expectingName: false, idleTimer: null, restartTimer: null, watchdogTimer: null, stopping: false, idleS: IDLE_DEFAULT_S, idleDefers: 0 };
    rec.lang = lang();
    rec.continuous = true;
    rec.interimResults = true;
    // Free order item 5 (Dec 23): keep the recognizer's other hearings (up to 3) —
    // hearing.js picks the one most consistent with the catalog, never a fragment.
    rec.maxAlternatives = 3;
    // Free order item 4: brand + item words to expect, where the browser supports
    // phrase hints (Chrome's SpeechRecognitionPhrase); ignored elsewhere, never fatal.
    try {
      var HP = root.BAIN_HEARING, PH = root.SpeechRecognitionPhrase;
      // Dec 24: + his own words first (memory on only — profilememory.js hintWords), same cap of 80
      var own = []; try { own = root.BAIN_PROFILE && root.BAIN_PROFILE.hintWords ? root.BAIN_PROFILE.hintWords() : []; } catch (eO) { own = []; }
      if (HP && PH && 'phrases' in rec) rec.phrases = (HP.listenHints ? HP.listenHints(own, 80) : HP.hintWords(80)).map(function (w) { return new PH(w, 3.0); });
    } catch (eP) {}
    // Build 110: the mic-live moment — the beep, the label and the
    // timers wait for this, not for the tap.
    rec.onstart = function () {
      if (!session || session.stopping || session.mode !== 'web') return;
      micLive('web');
    };
    rec.onresult = function (ev) {
      if (!session || session.stopping || session.mode !== 'web') return;
      pokeUse();   // heard something: that is use — hold the screen
      var finalText = '';
      var anyText = '';
      var finals = [];   // item 5: the final results of this event, for their alternate hearings
      for (var i = ev.resultIndex; i < ev.results.length; i++) {
        var r = ev.results[i];
        if (r.isFinal) { finalText += r[0].transcript; finals.push(r); }
        else {
          noteUserSpeech(r[0].transcript, false);   // build 122
          heard(r[0].transcript); bargeInGreeting(r[0].transcript) || bargeIn(String(r[0].transcript).trim(), false); specNotePartial(r[0].transcript);   // Dec 10 name greeting: interim words stop the greeting at once — and only the greeting (Dec 6 fix 3); build 116 speculative
        }
        anyText += r[0].transcript;
      }
      // Dec 10 fast start: the app's own lines coming back through the
      // speaker never disarm the watchdog and never run a turn.
      if (anyText && !isSysLine(anyText) && !isEchoFinal(anyText) && !session.heardAny) { session.heardAny = true; clearWatchdog(); }   // the listener proved it can hear: the watchdog stands down (build 117: her own echo never proves it)
      if (finalText.trim()) { noteUserSpeech(finalText.trim(), true); heard(finalText.trim()); bargeInGreeting(finalText.trim()); bargeIn(finalText.trim()); if (!isSysLine(finalText.trim()) || isNameAnswer(finalText.trim())) finalWithHearing(finalText.trim(), finals.length === 1 ? altsOf(finals[0]) : null); }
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
        stop(true, false, false);   // resumeWake false: the live call owns the mic now, not the wake listener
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
    // Build 110: no beep, no "Listening…" yet — the mic is not live.
    // rec.onstart (micLive) adds 'ai-on', the label and the timers.
    status('Getting ready…');
    awakeHold(); noteNativeActivity();   // the screen stays on for the whole session
    armIdle(IDLE_DEFAULT_S);
    armWatchdog();   // outer guard only — a started-but-silent listener hands over after 10 s (Dec 3 fix)
    return true;
  }

  function stop(quiet, keepTalking, resumeWake) {
    if (!session) return;
    var s = session; session = null;
    s.stopping = true;
    pendingRepeat = null;   // build 117: no repeat-back question outlives the session
    clearHeldFinal();       // build 122
    clearAfterAnswerPrompt();   // build 123
    if (!keepTalking) { turnSeq++; if (turnAbort) { try { turnAbort.abort(); } catch (eT) {} turnAbort = null; } }   // build 123: tap-stop kills the in-flight search too
    specReset();   // build 116: no speculation outlives the session
    // Build 110 (D): a session that ended before the mic ever went
    // live must not swallow the next start's beep — clear beeps.js's
    // one-shot quietNext (e.g. set by the silent auto-listen start).
    if (!s.micLive) clearSilence();
    if (s.idleTimer) { try { root.clearTimeout(s.idleTimer); } catch (e) {} }
    if (s.restartTimer) { try { root.clearTimeout(s.restartTimer); } catch (e) {} }
    if (s.watchdogTimer) { try { root.clearTimeout(s.watchdogTimer); } catch (e) {} }
    if (s.relistenTimer) { try { root.clearTimeout(s.relistenTimer); } catch (e4) {} s.relistenTimer = null; }
    if (s.mode === 'native') nativePost({ action: 'stop' });   // the phone's own listener stops too
    else if (s.mode === 'web') nativePost({ action: 'unprepare' });   // voice-chat mode back for spoken answers (Dec 6 fix 2)
    try { if (s.rec) s.rec.stop(); } catch (e2) {}
    if (!keepTalking) cancelSpeech();   // tapping / hanging up stops the voice at once; the idle timeout lets a long answer finish
    try { root.document.body.classList.remove('ai-on'); } catch (e3) {}   // beeps.js fires the low beep on this
    setLabel(false);
    if (!quiet) status('');
    awakePoke();   // the session is over: the screen may go dark 20 s after the last use
    // The turn is over: the wake word listens again, so the person can
    // say "Hey AIN Shop" instead of tapping. Handovers pass resumeWake
    // false — the live call or a new listener owns the mic there.
    if (resumeWake !== false) nativePost({ action: 'wakeStart' });
  }

  // ---------- ask-to-identify (Dec 8, Job 8) ----------
  // The server asked what type a vague item is ("What kind of screws —
  // wood screws, drywall screws, or machine screws?"). The question is
  // held here until the person answers: a type word, an ordinal ("the
  // second one") or "any"/"all" resolves it into a search for that type;
  // "never mind" drops it; anything else is a fresh request and the
  // question is forgotten. One question, one answer, then search —
  // questions never stack. An unclear short answer that shares a word
  // with the question ("inch") is asked once more, never twice. With
  // several items, the full list rides along and only the vague item is
  // replaced; the next vague item, if any, gets its own question on the
  // next turn.
  var pendingClarify = null;   // { item, options, queries?, question, asked }
  function setPendingClarify(c, question) {
    if (!c || typeof c !== 'object') { pendingClarify = null; return; }
    var item = typeof c.item === 'string' ? c.item.trim() : '';
    var options = (Array.isArray(c.options) ? c.options : []).map(function (o) { return String(o || '').trim(); }).filter(Boolean);
    if (!item || options.length < 2) { pendingClarify = null; return; }
    pendingClarify = { item: item, options: options, question: typeof question === 'string' ? question : '', asked: 1, repeats: 0, at: Date.now() };
    // Phase 2: his own words, so the answer keeps his brand / size / men's-women's
    if (typeof c.said === 'string' && c.said.trim()) pendingClarify.said = c.said.trim().slice(0, 200);
    if (Array.isArray(c.queries) && c.queries.length > 1) pendingClarify.queries = c.queries.map(function (q) { return String(q || '').trim(); }).filter(Boolean);
  }
  // Dec 22: the ONE held question for every path (turn, typed, live
  // call). A question nobody answered for 5 minutes is stale — dropped
  // here, so an old question can never hijack a later sentence.
  var CLARIFY_TTL_MS = 5 * 60 * 1000;
  function currentClarify() {
    if (pendingClarify && pendingClarify.at && Date.now() - pendingClarify.at > CLARIFY_TTL_MS) pendingClarify = null;
    return pendingClarify;
  }
  function clarifyNorm(s) { return String(s || '').toLowerCase().replace(/[^\p{L}\p{N}\s/]/gu, ' ').replace(/\s+/g, ' ').trim(); }
  function resolveClarifyText(item, chosen, queries, said) {
    if (Array.isArray(queries) && queries.length > 1) {
      var replaced = false;
      var list = queries.map(function (q) {
        if (!replaced && clarifyNorm(q) === clarifyNorm(item)) { replaced = true; return chosen || q; }
        return q;
      });
      if (!replaced && chosen) {
        // the vague item may be phrased differently in the list — replace
        // the entry that contains its words
        var iw = clarifyNorm(item).split(' ').filter(Boolean);
        for (var i = 0; i < list.length; i++) {
          var qw = clarifyNorm(list[i]);
          if (iw.length && iw.every(function (w) { return qw.indexOf(w) >= 0; })) { list[i] = chosen; replaced = true; break; }
        }
      }
      return list.join(', ');
    }
    var one = chosen || item;
    // Phase 2 (Dec 22, Nati's shoes): a type picked from the options keeps the
    // brand, size and men's/women's he said ("dress shoes" -> "sam edelman dress
    // shoes size 10"), never just the option words.
    try { var w = WI(); if (w && said && chosen) return w.keepParts(said, one); } catch (e) {}
    return one;
  }
  // every word in the question — the item plus all the options — so an
  // unclear short answer sharing one of them can be recognised as a
  // misheard answer instead of a fresh request.
  function clarifyWords(item, options) {
    var out = clarifyNorm(item).split(' ').filter(Boolean);
    (options || []).forEach(function (o) { clarifyNorm(o).split(' ').forEach(function (w) { if (out.indexOf(w) < 0) out.push(w); }); });
    return out;
  }
  // Pure decision: what an answer to the type question means.
  // -> { resolved: '<text to search>' } | { cancel: true } |
  //    { resolved: null, reask: true } (unclear short answer sharing a
  //    word with the question — ask it once more) |
  //    { resolved: null } (not an answer — a fresh request; the caller
  //    clears the pending question and falls through to normal handling).
  // Dec 22, 2026 (Nati, build 130: "a man's tie" -> "what kind?" ->
  // "what are the options?" -> a $500 suit). A META answer talks ABOUT
  // the open question instead of answering it: "what are the options?",
  // "I don't know", "show me", "what do you have?". It never clears the
  // question, never becomes a fresh request and never starts the app
  // tour. General rule, every item: an answer is meta when EVERY word is
  // a question/filler word, a meta cue, or a word of the question itself
  // (item / option words, plural or singular) — so no new product is
  // named. A REPEAT cue (options, kinds, again…) repeats the options
  // once; a BROAD cue (don't know, show me, what do you have, you pick…)
  // or a second repeat request searches the broad item as asked.
  var META_REPEAT_CUES = { options: 1, option: 1, choices: 1, choice: 1, kinds: 1, kind: 1, types: 1, type: 1, sorts: 1, sort: 1, varieties: 1, variety: 1, styles: 1, difference: 1, differences: 1, repeat: 1, again: 1, pardon: 1, sorry: 1, huh: 1, were: 1, was: 1 };
  var META_BROAD_CUES = { know: 1, sure: 1, idea: 1, show: 1, have: 1, got: 1, sell: 1, carry: 1, recommend: 1, suggest: 1, choose: 1, pick: 1, decide: 1, surprise: 1, anything: 1, everything: 1, whatever: 1, best: 1, popular: 1, much: 1, cost: 1, costs: 1, price: 1, prices: 1, cheapest: 1 };
  var META_FILLER = ('what which whats are is the there do does did you your yours i me my s t don dont not no can could would will please of it them those ' +
    'these that a an to for say tell list read give available um uh hmm well oh ok okay so just really hey let hear see us some one ones about how many ' +
    'offer here they we in on with mean between').split(' ').reduce(function (o, w) { if (w) o[w] = 1; return o; }, {});
  function clarifyMeta(t, item, options) {
    var tw = t.split(' ').filter(Boolean);
    if (!tw.length) return '';
    var own = {};
    clarifyWords(item, options).forEach(function (w) { own[w] = 1; own[w.replace(/s$/, '')] = 1; own[w + 's'] = 1; });
    var repeat = false, broad = false;
    for (var i = 0; i < tw.length; i++) {
      var w = tw[i];
      if (META_REPEAT_CUES[w]) { repeat = true; continue; }
      if (META_BROAD_CUES[w]) { broad = true; continue; }
      if (META_FILLER[w] || own[w]) continue;
      return '';   // a word that names something new: not meta
    }
    // only item/option words ("ties", "screws") are the item said again —
    // the reask rule below handles that, not meta
    if (!repeat && !broad && !tw.some(function (w) { return META_FILLER[w]; })) return '';
    if (repeat) return 'repeat';
    if (broad) return 'broad';
    return tw.length <= 3 ? 'repeat' : '';   // "what?", "which?", "which one?" — say the options again
  }
  // The spoken repeat: the options again, nothing else (never the tour).
  function clarifyOptionsLine(clarify) {
    var opts = ((clarify && clarify.options) || []).map(function (o) { return String(o || '').trim(); }).filter(Boolean);
    if (opts.length < 2) return (clarify && clarify.question) || '';
    var list = opts.slice(0, -1).join(', ') + ', or ' + opts[opts.length - 1];
    return 'The options are ' + list + '. Which one would you like? Or say any.';
  }
  function resolveClarifyAnswer(text, clarify) {
    if (!clarify || !Array.isArray(clarify.options) || !clarify.options.length) return { resolved: null };
    var t = clarifyNorm(text);
    if (/^(never mind|nevermind|forget it|forget about it|forget that|cancel|cancel that|cancel it|stop|no thanks|no thank you|none|nothing|neither|skip it)\s*$/.test(t)) return { cancel: true };
    var item = String(clarify.item || '').trim();
    var options = clarify.options.map(function (o) { return String(o || '').trim(); }).filter(Boolean);
    if (!item || !options.length) return { resolved: null };
    // "any" / "all": the broad item, as first asked (clarifyNorm turns
    // "doesn't" into "doesn t", so the apostrophe is optional AND may be a space)
    if (/^(any|all|any kind|any of them|all of them|doesn'?\s?t matter|don'?\s?t care|it doesn'?\s?t matter|either|either one|both)\b/.test(t)) return { resolved: resolveClarifyText(item, null, clarify.queries, clarify.said) };
    // ordinal: "the first one", "second", "number 2"
    var idx = -1;
    var ord = /^(?:the\s+)?(first|second|third|fourth|1st|2nd|3rd|4th|number\s*(\d+)|(\d+))\b/.exec(t);
    if (ord) {
      var words = { first: 0, second: 1, third: 2, fourth: 3, '1st': 0, '2nd': 1, '3rd': 2, '4th': 3 };
      if (words[ord[1]] != null) idx = words[ord[1]];
      else if (ord[2]) idx = parseInt(ord[2], 10) - 1;
      else if (ord[3]) idx = parseInt(ord[3], 10) - 1;
    }
    // otherwise match by the option's distinguishing words (the option
    // minus the item words): "wood" picks "wood screws", "half inch"
    // picks "half inch drywall", "5/8" picks "5/8 inch drywall". The
    // option with the most distinguishing words present wins; a single
    // distinguishing word is enough when it is the option's only one.
    if (idx < 0 || idx >= options.length) {
      var itemWords = clarifyNorm(item).split(' ').filter(Boolean);
      var best = -1, bestCount = 0;
      for (var i = 0; i < options.length; i++) {
        var o = clarifyNorm(options[i]);
        if (t === o || t.indexOf(o) >= 0) { best = i; bestCount = 99; break; }
        var distinct = o.split(' ').filter(function (w) { return itemWords.indexOf(w) < 0; });
        if (!distinct.length) continue;
        var count = distinct.filter(function (w) { return t.indexOf(w) >= 0; }).length;
        // qualifies: every distinguishing word, at least two of them,
        // the only one there is — or the FIRST one, which is the word
        // that tells this type apart ("5/8" for "5/8 inch drywall",
        // "kitchen" for "kitchen faucet"). A shared word alone ("inch")
        // never qualifies on its own, so it falls through to the re-ask.
        var qualifies = count === distinct.length || count >= 2 || distinct.length === 1 || t.indexOf(distinct[0]) >= 0;
        if (count > 0 && qualifies && count > bestCount) { best = i; bestCount = count; }
      }
      idx = best;
    }
    if (idx >= 0 && idx < options.length) return { resolved: resolveClarifyText(item, options[idx], clarify.queries, clarify.said) };
    // a meta answer (Dec 22): repeat the options once, else search the
    // broad item — the question is never dropped by it.
    var meta = clarifyMeta(t, item, options);
    if (meta === 'repeat' && !(clarify.repeats >= 1)) return { resolved: null, meta: 'repeat', say: clarifyOptionsLine({ options: options, question: clarify.question }) };
    if (meta) return { resolved: resolveClarifyText(item, null, clarify.queries, clarify.said), meta: 'broad' };
    // "the red one", "silk ones please": "one(s)" points back at the held
    // item, so the other words describe IT — search them with the item
    // instead of dropping the question ("red men's tie"). Up to 3
    // describing words; more than that is a sentence, read as fresh.
    var aw = t.split(' ').filter(Boolean);
    if (aw.indexOf('one') >= 0 || aw.indexOf('ones') >= 0) {
      var ownW = {}; clarifyWords(item, options).forEach(function (w) { ownW[w] = 1; });
      var mods = aw.filter(function (w) { return !META_FILLER[w] && !ownW[w] && w !== 'one' && w !== 'ones'; });
      if (mods.length >= 1 && mods.length <= 3) return { resolved: resolveClarifyText(item, mods.join(' ') + ' ' + item, clarify.queries, clarify.said) };
    }
    // no type matched: a short answer sharing a word with the question
    // ("inch", "screws") is a misheard answer, not a new request — ask
    // once more. Anything else is a fresh request.
    var tw = t.split(' ').filter(Boolean);
    if (tw.length >= 1 && tw.length <= 3) {
      var qw = {};
      clarifyWords(item, options).forEach(function (w) { qw[w] = 1; });
      if (tw.some(function (w) { return w.length > 2 && qw[w]; })) return { resolved: null, reask: true };
    }
    return { resolved: null };
  }

  // ---- the name (Dec 10, name.js — on this phone only) ----
  // The spoken name answer is intercepted HERE, before noise / quick /
  // speed / postTurn, so the name never runs a turn and never reaches
  // /api/ai/turn. Returns true when the words were a name answer and
  // are fully handled; false when they were a normal turn (a search
  // said instead of a name marks the ask done and falls through).
  // Barge-in: this runs only on FINAL transcripts — an interim "red
  // shoes" while the greeting plays already cut the greeting off via
  // bargeInGreeting(), and the final then runs here as a normal request.
  // Test 136 (option 7B, Nati's Dec 27 videos: "Charlie" was saved with no read-back):
  // a new name heard by voice is read back ("Did I get that right — Nati?") and saved
  // ONLY on his yes. No = asked again; another name = read back again; anything else =
  // the name is dropped and his words run as usual. 60 s at most.
  var NAME_CONFIRM_MS = 60000;
  function nameConfirmAnswer(text, N) {
    var p = session.pendingName;
    if (!p) return false;
    if (Date.now() - p.at > NAME_CONFIRM_MS) { session.pendingName = null; return false; }
    var a = N.answerConfirm ? N.answerConfirm(text) : null;
    // the read-back itself offers "say yes", so a short yes / no is the answer, never echo;
    // the whole line heard back (long) is echo: not an answer
    var shortAns = String(text || '').trim().split(/\s+/).length <= 4;
    if (!(a && shortAns) && isSysLine(text)) return true;
    if (a === 'yes') {
      session.pendingName = null; session.expectingName = false;
      var saved = N.save(p.name);
      var g = N.greetLine(lang(), saved || p.name); session.sysLine = g; speakSystem(g, null, { urgent: true });
      return true;
    }
    if (a === 'no') {
      session.pendingName = null; session.expectingName = true;
      var ag = N.askAgainLine(lang()); session.sysLine = ag; speakSystem(ag, null, { urgent: true });
      return true;
    }
    var c2 = N.classify(text, { expecting: true, has: N.has() });
    if (c2.kind === 'set') { askNameConfirm(c2.name, N); return true; }
    session.pendingName = null;   // not an answer: the name is not saved; his words run as usual
    return false;
  }
  function askNameConfirm(nm, N) {
    session.pendingName = { name: nm, at: Date.now() }; session.expectingName = false;
    var cl = N.confirmLine ? N.confirmLine(lang(), nm) : nm + '?';
    session.sysLine = cl; speakSystem(cl, null, { urgent: true });
  }
  function handleNameAnswer(text, typedAnswer) {
    var N = root.BAIN_NAME; if (!N) return false;
    if (session.pendingName && !typedAnswer) { if (nameConfirmAnswer(text, N)) return true; if (!session.pendingName && !session.expectingName) return false; }
    var c = N.classify(text, { expecting: !!session.expectingName, has: N.has() });
    if (c.kind === 'none') {
      // The app hearing its own ask/greeting back is not an answer:
      // never mark the ask done on an echo.
      if (isSysLine(text)) return false;
      // fall through to the deflect / noise logic below
    } else {
      if (c.kind === 'set') {
        if (typedAnswer) {   // typed = he wrote it himself: saved at once, as before
          session.expectingName = false; session.pendingName = null; N.save(c.name);
          var gT = N.greetLine(lang(), c.name); session.sysLine = gT; speakSystem(gT, null, { urgent: true });
          return true;
        }
        askNameConfirm(c.name, N);   // test 136 (7B): read back first, saved only on his yes
        return true;
      }
      if (c.kind === 'skip') {
        session.expectingName = false;
        N.saveSkip();
        var s = N.skipLine(lang()); session.sysLine = s; speakSystem(s, null, { urgent: true });
        return true;
      }
      if (c.kind === 'clear') {
        N.clear();
        var cl = N.clearedLine(lang()); session.sysLine = cl; speakSystem(cl, null, { urgent: true });
        return true;
      }
      if (c.kind === 'change') {
        session.expectingName = true;
        var a = N.askAgainLine(lang()); session.sysLine = a; speakSystem(a, null, { urgent: true });
        return true;
      }
      if (c.kind === 'ask') {
        var w = N.whatIsLine(lang()); session.sysLine = w; speakSystem(w, null, { urgent: true });
        return true;
      }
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
  // a name answer, even when it looks like echo (the ask line offers
  // the word "skip"): the onresult guards below let it through to
  // handleFinal, which sorts echo from answer.
  function isNameAnswer(text) { var N = root.BAIN_NAME; if (N && session && session.pendingName && N.answerConfirm && N.answerConfirm(text)) return true; return !!(N && session && N.classify(text, { expecting: !!session.expectingName, has: N.has() }).kind !== 'none'); }
  function answerName(text) {
    // the typed answer to the spoken ask (name.js typed()): same
    // handling as the spoken answer, no turn, nothing sent.
    if (!session) return false;
    if (!session.expectingName) return false;
    return handleNameAnswer(text, true);   // test 136: typed = saved at once (no read-back needed)
  }

  // ---- repeat-back on fragments (build 117) ----
  // Dec 14 test: one sentence about a black skinny tie was chopped
  // into searches like "black skinny slim skinny slim" and "skinny
  // skinny" — she searched fragments she had misheard instead of
  // checking. Now a short or garbled final (repeated words, or fewer
  // than 3 content words with no shopping noun) is read back once —
  // "Black skinny — right?" — and she listens for yes, no, or the
  // missing word before searching. A clear full request ("red
  // shoes", "kitchen faucet", "I want red shoes") never repeats back.
  var pendingRepeat = null;   // { text, query }
  // Build 122: words that make a request recognisably about shopping
  // even with no noun from the list above (materials, colours, sizes,
  // stores, price words). The garble check is the ratio of these among
  // the content words.
  var SHOPPING_WORDS = { cotton: 1, wool: 1, silk: 1, leather: 1, wooden: 1, wood: 1, metal: 1, plastic: 1, glass: 1, black: 1, white: 1, red: 1, blue: 1, green: 1, brown: 1, gray: 1, grey: 1, pink: 1, purple: 1, yellow: 1, orange: 1, gold: 1, silver: 1, small: 1, medium: 1, large: 1, xl: 1, cheap: 1, cheaper: 1, sale: 1, price: 1, dollars: 1, dollar: 1, under: 1, walmart: 1, target: 1, amazon: 1, costco: 1, ikea: 1, kitchen: 1, bathroom: 1, bedroom: 1, baby: 1, kids: 1, mens: 1, womens: 1, men: 1, women: 1, wireless: 1, electric: 1, kosher: 1, organic: 1, percent: 1 };
  var TIME_WORDS = { minutes: 1, minute: 1, hours: 1, hour: 1, seconds: 1, second: 1, days: 1, weeks: 1 };
  function needsRepeatBack(text) {
    var content = specContentWords(text);
    if (!content.length) return false;
    var seen = {};
    for (var i = 0; i < content.length; i++) {
      if (seen[content[i]]) return true;   // repeated word: garbled
      seen[content[i]] = 1;
    }
    if (hasShoppingNoun(content)) return false;   // clear request: never repeat back
    // Build 129: "size 44" / "size 10" names a size — a shopping request,
    // never garble, even when the item word itself is not in the list.
    for (var s = 0; s + 1 < content.length; s++) if (content[s] === 'size' && /^\d+(\.\d+)?$/.test(content[s + 1])) return false;
    if (content.length === 1 && COMMAND_WORDS[content[0]]) return false;
    // Test 136 (Nati's Dec 27 video 3: "Ja — right?" / "Yes. Right?"): ONE word is never
    // read back as "X — right?". Yes / filler / greetings in any language are small talk
    // (smalltalk.js, intent.js bareAck); any other single word is decided by singleWordTurn.
    if (content.length === 1) return false;
    if (content.length < 3) return true;
    // Build 122 (Dec 14 night: "home 100 cut in minutes" was searched
    // as-is): a longer final with NO shopping noun and almost no
    // shopping words, carrying a bare number or a time word, is garble
    // from a chopped/misheard sentence — read it back, never search it.
    // A clear request with a noun (above) or real shopping words
    // ("cotton linens 100 percent", "black leather jacket under 100")
    // never repeats back; a brand-only request ("nike air max", no
    // number/time word) still searches.
    var known = content.filter(function (w) { return SHOPPING_WORDS[w] || SHOPPING_NOUNS[w]; }).length;
    var hasNumber = content.some(function (w) { return /^\d+$/.test(w); });
    var hasTime = content.some(function (w) { return TIME_WORDS[w]; });
    if (known / content.length < 0.34 && (hasNumber || hasTime)) return true;
    return false;
  }
  // Test 137 (Nati's Dec 27 videos 2 + 4, "Wanna it — right?", "… shelf in the kitchen — right?"):
  // the LIVE CALL's garble check. In the live call the AI hears his voice itself, so the phone no
  // longer reads anything back (ai.js liveFlag 'readback' is off); this check only decides whether
  // the AI is told "the written words look garbled — go by the voice". Turn-by-turn keeps
  // needsRepeatBack above unchanged. Two general changes, never per word:
  //  - a word or phrase said again ("phone limit phone limit", "kitchen … kitchen", or a join that
  //    doubled it) is him repeating himself, not garble: every word counts once;
  //  - two words are garble only when NEITHER is a word the app knows (hearing.js isKnown / isItem:
  //    "shelf kitchen", "wanna it" are not garble; "zorbo blarf" is).
  function knownWord(w) {
    try { var H = root.BAIN_HEARING; return !!(H && H.isKnown && (H.isKnown(w) || H.isItem(w))); } catch (e) { return false; }
  }
  function needsRepeatBackLive(text) {
    var content = [], seen = {};
    specContentWords(text).forEach(function (w) { if (!seen[w]) { seen[w] = 1; content.push(w); } });
    if (!content.length) return false;
    if (hasShoppingNoun(content)) return false;
    for (var s = 0; s + 1 < content.length; s++) if (content[s] === 'size' && /^\d+(\.\d+)?$/.test(content[s + 1])) return false;
    if (content.length === 1) return false;
    if (content.length === 2) return !content.some(knownWord);
    var known = content.filter(function (w) { return SHOPPING_WORDS[w] || SHOPPING_NOUNS[w]; }).length;
    var hasNumber = content.some(function (w) { return /^\d+$/.test(w); });
    var hasTime = content.some(function (w) { return TIME_WORDS[w]; });
    return known / content.length < 0.34 && (hasNumber || hasTime);
  }
  // Test 136 (option 5A): one lone word that is not a yes, a greeting, a command or a
  // known item / brand gets an OPEN question once — "Sorry — what are you looking for?" —
  // never "X — right?". The same word said again within 30 s is searched as it is (he
  // meant it; no loop). A known item ("kayak") or brand ("Nike") word is searched at once
  // (the server asks the type when a brand alone names no item).
  var OPEN_ASK_LINE = 'Sorry — what are you looking for?';
  var lastOpenAsk = null;   // { word, at }
  function singleWord(text) {
    var content = specContentWords(text);
    if (content.length !== 1 || hasShoppingNoun(content) || COMMAND_WORDS[content[0]]) return null;
    return content[0];
  }
  function singleWordAsk(text) {
    var w = singleWord(text); if (!w) return false;
    try { var H = root.BAIN_HEARING; if (H && H.isKnown && (H.isItem(w) || H.isKnown(w))) return false; } catch (e) {}
    if (/^\d/.test(w)) return false;
    if (lastOpenAsk && lastOpenAsk.word === w && Date.now() - lastOpenAsk.at < 30000) { lastOpenAsk = null; return false; }
    lastOpenAsk = { word: w, at: Date.now() };
    return true;
  }
  function openAskLine() {
    try { var I = root.BAIN_I18N; if (I && I.lang === 'he') return 'סליחה — מה אתם מחפשים?'; } catch (e) {}
    return OPEN_ASK_LINE;
  }
  function repeatLine(text) {
    var seen = {}, words = [];
    specContentWords(text).forEach(function (w) { if (!seen[w]) { seen[w] = 1; words.push(w); } });
    // Longer garble: read back the words as heard ("Home 100 cut in
    // minutes — right?"), so he can hear what went wrong.
    var q = words.length >= 3 ? String(text || '').trim().replace(/[.,!?]+$/, '') : (words.join(' ') || specCleanQuery(text) || String(text || '').trim());
    return q.charAt(0).toUpperCase() + q.slice(1) + ' — right?';
  }
  // Resolve the answer to the repeat-back question.
  // -> {search: text} | {again: true} | null (fresh request, fall through)
  function resolveRepeatAnswer(text, pending) {
    // item 6: the answer to "Did you say X, or Y?" / "X — right?" (hearing.js resolveAsk)
    if (pending && pending.ask && root.BAIN_HEARING) {
      var ra = null;
      try { ra = root.BAIN_HEARING.resolveAsk(text, pending.ask); } catch (eR) { ra = null; }
      if (ra && ra.pick) return { search: ra.pick };
      if (ra && ra.again) return { again: true };
      if (pending.ask.kind === 'choose') return null;   // neither: his words are a fresh request
    }
    var w = specWords(text);
    var joined = w.join(' ');
    if (/^(yes|yeah|yep|yup|right|correct|ok|okay|sure|that s right|thats right)$/.test(joined)) {
      return { search: pending.text };
    }
    if (/^(no|nope|nah|not right|wrong)$/.test(joined)) return { again: true };
    var content = specContentWords(text);
    if (!content.length) return null;
    var orig = specContentWords(pending.text);
    var shares = content.some(function (x) { return orig.indexOf(x) >= 0; });
    // A full new request (noun + 3 content words, nothing shared)
    // replaces the fragment instead of merging into it.
    if (!shares && content.length >= 3 && hasShoppingNoun(content)) return null;
    // A correction: the missing word(s) merge in, duplicates dropped
    // ("black skinny" + "tie" -> "black skinny tie").
    var seen = {}, merged = [];
    orig.concat(content).forEach(function (x) { if (!seen[x]) { seen[x] = 1; merged.push(x); } });
    return { search: merged.join(' ') };
  }

  // ---- Build 128 (Nati's Dec 21 video 2: a bare "Yeah" said Searching) ----
  // A bare yes ("yeah", "yes please", "okay sure") with NO item in it is
  // never a search. It only answers a yes/no question that is really
  // open right now (a question on the phone: repeat-back, type question,
  // delete box, store gate, list/buy walk, helper message, empty-search
  // question, or her last spoken line was a yes/no question). With no
  // open question she says the small-talk line (below) and keeps
  // listening. The turn server gets no history, so a bare "yeah" is never
  // posted to it ("yeah, milk" still searches milk).
  // Test 128: the reply line comes from the ONE small-talk path
  // (smalltalk.js): "Hi <name>, what are you looking for today?".
  // A bare "hello" / "hi there" is small talk too (it used to be read
  // back as "Hello — right?" or searched).
  var ASK_WHAT_LINE = 'Hi, what are you looking for today?';   // only if smalltalk.js is missing (an old cached page)
  var lastAckAskAt = 0, lastQAnsweredAt = 0;
  function greetOnly(text) { try { var ST = root.BAIN_SMALLTALK; return !!(ST && ST.kind && ST.kind(text) === 'greet'); } catch (e) { return false; } }
  function smallReply(kind) { try { var ST = root.BAIN_SMALLTALK; if (ST && ST.reply) return ST.reply(kind || 'ack', lang()); } catch (e) {} return ASK_WHAT_LINE; }
  function ackOnly(text) {
    var I = root.BAIN_INTENT; if (!I || !I.bareAck) return false;
    if (I.bareAck(text)) return true;
    var cw = specContentWords(text);   // "I want… yeah" (a held fragment + yeah): still no item
    return cw.length > 0 && I.bareAck(cw.join(' '));
  }
  var YN_FILL = /^(?:(?:ok|okay|so|and|well|great|sure|alright|now|then|also|perfect|got it|good)[\s,]+)+/;
  var YN_START = /^(do|does|did|is|are|was|were|should|shall|can|could|would|will|want|wanna|may|might|have|has|ready|any|anything|need)\b/;
  function isYesNoQuestion(line) {
    var s = String(line || '').trim(); if (!s) return false;
    if (/\byes or no\b/i.test(s)) return true;
    var qs = s.match(/[^.!?]*\?/g); if (!qs || !qs.length) return false;
    if (lang() !== 'en') return true;
    var q = qs[qs.length - 1].toLowerCase().replace(/[’']/g, '').trim().replace(YN_FILL, '');
    if (/^(what|which|who|whom|whose|where|when|why|how)\b/.test(q)) return false;
    if (/\b(right|ok|okay|correct)\s*\?$/.test(q)) return true;
    return YN_START.test(q);
  }
  // Her last spoken line, when it was a yes/no question not yet answered.
  function lastYesNoLine() {
    var l = recentSpoken.length ? recentSpoken[recentSpoken.length - 1] : null;
    if (!l || l.at <= lastQAnsweredAt || Date.now() - l.at > 90000) return null;
    if (session && l.text === session.greetingLine) return null;
    return isYesNoQuestion(l.text) ? l.text : null;
  }
  function openYesNo() {
    try { var PMq = root.BAIN_PROFILE; if (PMq && PMq.askPending && PMq.askPending()) return 'profile'; } catch (e) {}   // Dec 24: "may I remember things about you?" — his bare yes/no answers it (commands.js profileask)
    try { var HLq = root.BAIN_HEARLEARN; if (HLq && HLq.askPending && HLq.askPending()) return 'hearlearn'; } catch (e) {}   // test 137: "Help AIN Shop understand accents?" — his bare yes/no answers it (commands.js hearlearn)
    if (pendingRepeat) return 'repeat';
    if (pendingClarify) return 'clarify';
    if (pendingFeedback) return 'feedback';
    if (session && (session.expectingName || session.pendingName)) return 'name';
    try { var c = CONVO(); if (c) { var p = c.pending && c.pending(); if (p && Date.now() - p.at < 120000) return 'convo'; var pa = c.pendingAsk && c.pendingAsk(); if (pa && Date.now() - pa.at < 120000) return 'convo-ask'; } } catch (e) {}
    try { var LG = root.AIN_LEGAL; if (LG && LG.pending && LG.pending()) return 'legal'; } catch (e) {}
    try { var G = root.BAIN_STOREGATE; if (G && G.pending && G.pending()) return 'store'; } catch (e) {}
    try { var BW = root.BAIN_BUYWALK; if (BW && BW._pending) { var bp = BW._pending(); for (var k in bp) if (bp[k]) return 'buywalk'; } } catch (e) {}
    try { var HS = root.BAIN_HELPERSEND; if (HS && HS.pending && HS.pending()) return 'helper'; } catch (e) {}
    try { var E = root.BAIN_EMPTY; if (E && E.pendingQuestion && E.pendingQuestion()) return 'empty'; } catch (e) {}
    if (lastYesNoLine()) return 'said';
    return '';
  }
  function askWhatToBuy(kind) {
    var now = Date.now();
    if (now - lastAckAskAt < 6000) return 'quiet';   // never nag: once per 6 s, then just keep listening
    lastAckAskAt = now;
    var line = smallReply(kind);
    if (session) session.sysLine = line;   // its echo is never his words
    speak(line);
    return 'asked';
  }
  // A clear yes to HER OWN yes/no question (no history on the server):
  // "hear more?" reads the next ones; "shall I look for red shoes?"
  // searches red shoes; anything else asks what to buy.
  function answerSaidQuestion(line) {
    var q = String(line || '').toLowerCase();
    if (/\b(hear|read|want|show)\b[^?]*\b(more|the next|next ones|the rest)\b/.test(q)) { readMore('next'); return true; }
    var m = /\b(?:look for|search for|find you|find|show you)\s+([^?.,!]{2,60})\?/.exec(q);
    if (m && !/\b(different|another|something|else|other)\b/.test(m[1])) { postTurn(m[1].trim()); return true; }
    askWhatToBuy();
    return true;
  }

  // Build 122: an incomplete final that arrived while partials were
  // flowing may be a sentence chopped by a pause, not a finished turn.
  // Hold it briefly for the continuation; merge if it comes, otherwise
  // handle it as before (repeat-back gate included). A final with no
  // partials before it (typed/test) is handled at once, as before.
  var heldFinal = null;   // { text, timer, at }
  function clearHeldFinal() {
    if (heldFinal && heldFinal.timer) { try { root.clearTimeout(heldFinal.timer); } catch (e) {} }
    heldFinal = null;
  }
  // ---- free order items 5-6 (Dec 23): alternate hearings + ask when unsure ----
  // The recognizer's top hearing is what the echo / system-line / barge-in
  // checks above already judged (never-search-on-echo stays on the words
  // actually heard first). If it is his, hearing.js picks, from the alternate
  // hearings, the one most consistent with the catalog (a known item/brand,
  // a whole sentence over a fragment, the recognizer's confidence), and the
  // turn runs on that. A pick that is really unsure is asked about once
  // (handleFinal, before any search). No alternates -> exactly as before.
  function altsOf(result) {
    var out = [];
    try { for (var k = 0; k < result.length && k < 5; k++) if (result[k] && result[k].transcript) out.push({ text: String(result[k].transcript).trim(), confidence: Number(result[k].confidence) || 0 }); } catch (e) {}
    return out;
  }
  // Dec 24: his own word list (memory on only, profilememory.js) and the ONE numbers/sizes rule
  // (hearing.js numbers: "size ten" = "size tin" = "size 10", "five hundred dollars" = "$500") —
  // the same on web, iPhone (this file) and Android (Hearing.kt). Her own words are never touched.
  function ownWords(text) {
    var t = text;
    // test 137: his own words + the fixes the owner approved for everyone (hearlearn.js ownFix: personal wins); switch 'ownfirst' off = his own words only, as before
    var HL = root.BAIN_HEARLEARN, both = false;
    try { if (HL && HL.ownFix && HL.flag && HL.flag('ownfirst')) { both = true; var of = HL.ownFix(t); if (of.changes.length) t = of.text; } } catch (eH) { both = false; }
    if (!both) try { var PM = root.BAIN_PROFILE; if (PM && PM.fixHeard) { var pf = PM.fixHeard(t); if (pf.changes.length) t = pf.text; } } catch (e) {}
    try { var H = root.BAIN_HEARING; if (H && H.numbers) { var nb = H.numbers(t); if (nb.changes.length) t = nb.text; } } catch (e) {}
    return t;
  }
  function noteHeardText(text) {
    try { var PM = root.BAIN_PROFILE; if (PM && PM.noteHeard && !(session && session.expectingName)) PM.noteHeard(text); } catch (e) {}
    try { var HL = root.BAIN_HEARLEARN; if (HL && HL.outcome && !(session && session.expectingName)) HL.outcome(text); } catch (e2) {}   // test 137: did the last learned search work (accent help only)
  }
  function finalWithHearing(text, alts) {
    var H = root.BAIN_HEARING;
    if (isSysLine(text) || isEchoFinal(text)) { handleFinal(text); return; }   // her own words heard back: dropped there, never swapped for an alternate
    noteHeardText(text);
    if (!H || !alts || !alts.length) { handleFinal(ownWords(text)); return; }
    var p = null;
    try { p = H.pick(alts); } catch (e) { p = null; }
    if (!p || !p.text) { handleFinal(ownWords(text)); return; }
    if (isSysLine(p.text) || isEchoFinal(p.text)) { handleFinal(text); return; }
    handleFinal(ownWords(p.text), { hearing: p });
  }

  function handleFinal(text, opts) {
    if (!session) return;
    // Build 123: "I said X" cancels the wrong search and searches X
    // only — before held-fragment merging, repeat-back merging and
    // clarify resolution, none of which may touch a correction.
    if (!(opts && opts.correction) && !pendingFeedback && !session.expectingName && !isSysLine(text) && !isEchoFinal(text)) {
      var corr = correctionText(text);
      if (corr) {
        try { var PMc = root.BAIN_PROFILE; if (PMc && PMc.noteCorrection && lastTurnText) { var fxc = PMc.noteCorrection(lastTurnText, corr); var HLc = root.BAIN_HEARLEARN; if (fxc && HLc && HLc.queueShare) HLc.queueShare([fxc], true); } } catch (ePM) {}   // Dec 24: his word list (memory on only); test 137: + accent help (its own yes) gets the text pair
        cancelInFlightTurn();
        heard(corr);
        session.idleDefers = 0; armIdle(session.idleS);
        status('Searching…'); setCard('Searching');
        handleFinal(corr, { correction: true });
        return;
      }
    }
    // Phase 2 (Dec 22, Nati: "Sam Edelman shoes size 10" searched as "sam", "edelman"…):
    // an unfinished piece she already asked about ("Say the whole thing") is joined
    // with what he says next, so the brand + item + size stay one sentence.
    if (fragCarry && !(opts && (opts.held || opts.correction))) {
      var fc = fragCarry; fragCarry = null;
      if (Date.now() - fc.at < 20000 && WI()) { handleFinal(WI().merge(fc.text, text), { held: true }); return; }
    }
    if (heldFinal && !(opts && opts.held)) {
      var heldText = heldFinal.text; clearHeldFinal();
      var merged = heldText + ' ' + text;
      // continuation already contains the held words: don't double them
      if (specWords(text).join(' ').indexOf(specWords(heldText).join(' ')) === 0) merged = text;
      // overlap at the seam ("…cotton" + "cotton linens") must not
      // double the word, or the repeat-back gate would call it garble
      merged = merged.split(/\s+/).filter(function (w, i, arr) {
        return i === 0 || w.toLowerCase() !== arr[i - 1].toLowerCase();
      }).join(' ');
      handleFinal(merged, { held: true });
      return;
    }
    if (!(opts && (opts.held || opts.fromCap || opts.correction)) && !pendingRepeat && !pendingClarify &&
        !(session && session.expectingName) &&
        !(root.BAIN_NAME && root.BAIN_NAME.classify(text, { expecting: false, has: root.BAIN_NAME.has() }).kind !== 'none') &&
        ((completeness(text) === 'incomplete' && Date.now() - lastPartialAt < 6000 && lastPartialAt > 0) || wiFragment(text))) {
      clearHeldFinal();
      var mine = { text: text, at: Date.now(), timer: null, frag: wiFragment(text) };
      heldFinal = mine;
      mine.timer = root.setTimeout(function () {
        if (heldFinal !== mine) return;
        heldFinal = null;
        if (!session || session.stopping) return;
        // Phase 2: still only the first word of a brand / a sentence ending on
        // "and" / "size": never searched as it is — she asks for the whole thing
        // and keeps the piece, so his next words join it.
        if (mine.frag && wiFragment(mine.text)) { fragCarry = { text: mine.text, at: Date.now() }; speak(fragmentAsk(mine.text)); return; }
        handleFinal(mine.text, { held: true });
      }, mine.frag ? WHOLE_HOLD_MS : 1400);
      return;
    }
    // Build 116 cap dedupe: the cap fallback already ran this exact
    // turn on the heard words — the native final landing after it
    // must not search twice.
    if (spec.capFinalText && Date.now() - (spec.capFinalAt || 0) < 4000 && specMatch(text, spec.capFinalText)) { spec.capFinalText = ''; specNoteFinal(); return; }
    specNoteFinal();   // build 116: this turn's cap/debounce clocks stop; held speculation awaits postTurn's match check
    if (greetingPlaying() && !isSysLine(text, (opts && opts.fromCap && spec && spec.capAck) ? { skip: spec.capAck } : null)) { session.greetingPlaying = false; speechQueue = []; }   // build 122: his words supersede the greeting
    // Dec 10 name greeting: a name answer / change / forget is handled
    // on the phone and never becomes a search or a server turn. This
    // runs BEFORE the echo guard: the ask line itself offers the word
    // "skip", so a one-word "skip" looks like echo — but it is the
    // answer. A real echo (the whole line heard back) classifies as
    // 'none' and handleNameAnswer refuses it without marking the ask.
    if (root.BAIN_NAME && (session.expectingName || session.pendingName || root.BAIN_NAME.classify(text, { expecting: false, has: root.BAIN_NAME.has() }).kind !== 'none')) {
      if (handleNameAnswer(text)) return;
    }
    // Dec 20, 2026: the 12 s cap path is echo-checked too (it used to
    // skip it) — only its own "Looking for …" line is left out, since
    // that line repeats his words by design.
    var echoOpts = (opts && opts.fromCap && spec && spec.capAck) ? { skip: spec.capAck } : null;
    if (isSysLine(text, echoOpts)) return;   // Dec 10 fast start: the app hearing its own listen line / nudge back is not his words — no turn, no idle-clock restart
    if (isEchoFinal(text, echoOpts)) return;   // build 117: her own answer heard back is not his words either — drop it, never answer herself
    // Build 117 repeat-back: the answer to "… — right?" wins first.
    if (pendingRepeat) {
      var pr = pendingRepeat;
      var rr = resolveRepeatAnswer(text, pr);
      if (rr && rr.search) { pendingRepeat = null; session.idleDefers = 0; armIdle(session.idleS); postTurn(rr.search); return; }
      if (rr && rr.again) { pendingRepeat = null; session.idleDefers = 0; armIdle(session.idleS); speak('Okay, say it again.'); return; }
      pendingRepeat = null;   // fresh request — fall through below
    }
    // Build 128: a bare yes with no item. Open question → the handlers
    // below answer it (it is not dropped as noise any more); no open
    // question → no search: the small-talk reply, keep listening.
    // Test 128: a bare greeting ("hello", "hi there") is conversation,
    // never a search or a read-back: "Hi <name>, what are you looking for today?"
    // Test 139 (R6): his answer to "<store> only, or all stores?" — one rule for every mode (app.js
    // storeChoiceKind). "All stores" lets the lock go and searches everywhere; "Amazon only" / "just
    // Amazon" keeps it (remembered for this store: never asked again). Anything else is a new request;
    // the question counts as asked, so the lock stays and is said ("At Amazon only.").
    if (pendingStoreChoice) {
      var psc = pendingStoreChoice; pendingStoreChoice = null;
      try { var Aq = APP(); if (Aq && Aq.askingStore) Aq.askingStore(null); } catch (eAQ) {}   // test 147 (fix 3): the question is answered or dropped: the screen is back
      var Asc = APP(), sck = (Date.now() - psc.at < 60000 && Asc && Asc.storeChoiceKind) ? Asc.storeChoiceKind(text, psc.store) : null;
      if (sck === 'all') { try { Asc.rememberStoreChoice(psc.store, 'all'); var SSa = root.BAIN_STORES; if (SSa && SSa.scope) SSa.scope({ all_stores: true }); } catch (eSA) {} session.idleDefers = 0; armIdle(session.idleS); postTurn(psc.text, { allStores: true }); return; }
      if (sck === 'only') { try { Asc.rememberStoreChoice(psc.store, 'only'); } catch (eSO) {} session.idleDefers = 0; armIdle(session.idleS); postTurn(psc.text, { storeChoiceDone: true }); return; }
    }
    var greet = greetOnly(text);
    var ack = !greet && ackOnly(text), openQ = ack ? openYesNo() : '';
    var saidQ = openQ === 'said' ? lastYesNoLine() : null;
    lastQAnsweredAt = Date.now();   // whatever he said, her last question has had its answer
    session.idleDefers = 0;   // a word was heard: the silence clock restarts fresh (Dec 6 fix 3)
    armIdle(session.idleS);   // something was heard: the silence clock restarts
    if (greet || (ack && !openQ)) { if (!hunt.active) askWhatToBuy(greet ? 'greet' : 'ack'); return; }   // mid-search "yeah"/"hi" is just agreement: the search goes on, nothing asked
    if (ack && openQ === 'name') return;   // the name question already had its chance above; a bare "yeah" stays ignored there, as before
    // Apply-five item 4: the ~20 s "Keep waiting, or try again?" answer.
    try {
      var WSa = WS();
      if (WSa && WSa.asked && WSa.asked() && hunt.active) {
        var wa = WSa.answer(text);
        if (wa === 'wait') { speak('Okay, still looking.'); return; }
        if (wa === 'retry' && lastTurnText) { var again = lastTurnText; cancelInFlightTurn(); postTurn(again); return; }
      }
      // after the ~30 s stop she said "Say try again": that re-asks the same words
      if (hardStopAt && Date.now() - hardStopAt < 120000 && lastTurnText && /^(?:please )?(?:try (?:it )?again|again|retry|search again)(?: please)?[.!]?$/i.test(String(text).trim())) {
        var again2 = lastTurnText; hardStopAt = 0; cancelInFlightTurn(); postTurn(again2); return;
      }
    } catch (eWA) {}
    huntStop();   // build 118: the person spoke — narration stops at once (barge-in)
    // Apply-five item 4: "searching sound off / quieter / louder / words
    // instead / vibrate instead / reset sounds" — on the phone, said back.
    try { var WSc = WS(); var wr = WSc && WSc.cmd ? WSc.cmd(text) : null; if (wr && wr.msg) { speak(wr.msg); return; } } catch (eWC) {}
    // Build 118: voice feedback email. An open dictation/confirm wins
    // over everything; the trigger phrases start it. Never a search.
    if (feedbackHandle(text)) return;
    if (feedbackTrigger(text)) { feedbackStart(); return; }
    if (emailAddressCommand(text)) return;   // build 119: "what's your email?"
    if (narrateCommand(text)) return;
    if (savingsCommand(text)) return;
    // Phase 3: reading speed / "just the price" / vibration — on the
    // phone, never a search (voiceprefs.js; whole utterance only).
    try { var VPc = root.BAIN_VOICEPREFS; var vr = VPc && VPc.cmd ? VPc.cmd(text) : null; if (vr && vr.msg) { speak(vr.msg); return; } } catch (eVP) {}
    // Phase 3: "send this to my helper" — asks yes/no, then opens a
    // Messages draft (helpersend.js). Never sends by itself, never a search.
    try { var HS = root.BAIN_HELPERSEND; var s0 = S(); var hr = HS && HS.handle ? HS.handle(text, s0 && s0.results) : null; if (hr && hr.say) { speak(hr.say); return; } } catch (eHS) {}
    // Dec 7: "change my wake word to …" never goes to the server — the
    // wrapper keeps the word on this phone and says it back (through
    // onWakeWordSet). A half-heard word gets a spoken "I didn't catch
    // it" instead of saving something wrong.
    var wake = wakeWordCommand(text);
    if (wake) {
      if (wake.word) nativePost({ action: 'setWakeWord', word: wake.word });
      else speak('I didn\'t catch the new wake word. Say: change my wake word to, then the word you want.');
      return;
    }
    var I = root.BAIN_INTENT;
    if (I && I.noise && I.noise(text) && !(ack && openQ)) return;   // a cough, a name, background talk — keep listening (build 128: a bare "yeah"/"ok" answering an open question is not noise)
    // Ask-to-identify (Dec 8, Job 8): the answer to the type question
    // wins over everything else — it was just asked. A type word, an
    // ordinal or "any"/"all" resolves it into a search; "never mind"
    // drops it; an unclear short answer sharing a word with the
    // question is asked once more; anything else is a fresh request and
    // the question is forgotten.
    var clarifyFresh = false;
    if (currentClarify()) {
      var cr = resolveClarifyAnswer(text, pendingClarify);
      if (cr.cancel) { pendingClarify = null; speak('Okay, forget that.'); return; }
      // Dec 22: "what are the options?" — the options again, the question
      // stays open (never a fresh request, never the tour).
      if (cr.meta === 'repeat') { pendingClarify.repeats = (pendingClarify.repeats || 0) + 1; pendingClarify.at = Date.now(); speak(cr.say); return; }
      if (cr.resolved) { var rt = cr.resolved; var bare = clarifyNorm(rt) === clarifyNorm(pendingClarify.item); pendingClarify = null; postTurn(rt, bare ? { broad_ok: true } : undefined); return; }   // build 121: "any/all" = the bare item — broad_ok so the server searches it instead of re-asking
      if (cr.reask && pendingClarify.asked < 2) { pendingClarify.asked++; if (pendingClarify.question) speak(pendingClarify.question); return; }
      pendingClarify = null; clarifyFresh = true;   // fresh request — fall through below, no repeat-back on it
    }
    // Dec 8 (Jobs 4+5): the list, the buy walk and the other on-phone
    // commands ("add it", "show my list", "buy them one by one",
    // "undo that", "what am I running low on") are answered on the
    // phone itself — the list lives here, not on the server — and a
    // walk's "next" must win over the results paging below.
    // Build 128: a yes/no question asked through BAIN_CONVO (the empty-
    // search "Do you mean …?") is answered by his bare yes here.
    if (ack && (openQ === 'convo' || openQ === 'convo-ask')) {
      try { var CV = CONVO(); if (openQ === 'convo' ? CV.handleReply(text) : CV.answerAsk(text)) return; } catch (eCV) {}
    }
    var BW = root.BAIN_BUYWALK;
    if (BW && BW.handleText) { try { if (BW.handleText(text)) return; } catch (e) {} }
    if (I && I.quick) {
      var qk = I.quick(text);
      // Build 130: "stop" / "wait" said OVER her (it just cut her off) =
      // hush and keep listening; said when she was quiet = goodbye, as before.
      if (qk === 'stop' && hushedAt && Date.now() - hushedAt < 3000) { hushedAt = 0; status('Listening…'); setCard('Listening'); return; }
      if (qk === 'stop') { speak('Goodbye.'); root.setTimeout(function () { stop(false); }, STOP_AFTER_GOODBYE_MS); return; }
      if (qk === 'next' || qk === 'back') { readMore(qk); return; }
    }
    if (I && I.speed) {
      var sp = I.speed(text);
      if (sp) { var a = APP(); if (a && a.speedCmd) { var r = a.speedCmd(sp); if (r && r.msg) speak(r.msg); } return; }
    }
    // Build 120: a delete/confirm box waiting — yes/no answers it here.
    try {
      var LG = root.AIN_LEGAL;
      if (LG && LG.pending && LG.pending()) {
        var yn0 = String(text || '').toLowerCase().trim();
        // Dec 20, 2026: this box also guards "go to checkout at <store>"
        // (vcmd go_checkout) — only a CLEAR yes answers it; "Okay, find
        // me shoes" is a new request, not a yes (storegate.js strictYes).
        var SG = root.BAIN_STOREGATE;
        if (SG && SG.strictYes ? SG.strictYes(yn0) === 'yes' : /^(yes|yeah|yep|sure|ok|okay)\b/.test(yn0)) { LG._yes(); return; }
        if (/^(no|nope|cancel|never mind)\b/.test(yn0)) { LG._no(); return; }
      }
    } catch (eL) {}
    // Build 119: one command table — every feature command that
    // works in the live call or typed box works here too, spoken in
    // this path's one voice. A search falls through untouched.
    // Build 120: "tell me more" / short-long answers in turn mode too
    // (was typed + live call only; turn sent it as a search).
    try {
      var AN = root.BAIN_ANSWERS;
      if (AN && AN.cmd) {
        var ar = AN.cmd(text);
        if (ar) {
          if (ar.cmd === 'detail') {
            var s2 = S(), list2 = (s2 && s2.results || []).slice(0, 3);
            if (!list2.length) speak('Nothing to read yet. Say what you would like to find.');
            else if (root.BAIN_PRICESPEECH && BAIN_PRICESPEECH.speakList) speak(BAIN_PRICESPEECH.speakList(list2, 0));
            else speak(list2.map(function (p, i) { return (i + 1) + '. ' + (p.title || '') + ' at ' + (p.store || 'a store'); }).join('. '));
          } else if (ar.msg) speak(ar.msg);
          return;
        }
      }
    } catch (eA) {}
    if (root.BAIN_COMMANDS && BAIN_COMMANDS.handle(text, 'turn', speak)) return;
    // Build 128: a bare yes that nothing on the phone took is NEVER
    // posted as a search (the server has no history: "yeah" alone would
    // be searched). Her own yes/no question gets its answer; else ask.
    if (ack) { if (saidQ) answerSaidQuestion(saidQ); else askWhatToBuy(); return; }
    // Build 117: a short/garbled final is read back once before any
    // search (see needsRepeatBack). The question is a system line:
    // its echo is dropped, and re-listening waits for it to finish.
    // Free order item 6 (Dec 23): two alternate hearings that name different
    // items/brands and score almost the same, or a low recognizer confidence on
    // words we do not know -> ONE short question ("Did you say X, or Y?" /
    // "X — right?") instead of searching the wrong thing. A clear request never
    // gets here with ask:true (hearing.js unsure).
    var hu = null;
    try { hu = !(opts && (opts.fromCap || opts.held || opts.correction)) && !clarifyFresh && opts && opts.hearing && root.BAIN_HEARING ? root.BAIN_HEARING.unsure(opts.hearing) : null; } catch (eH) { hu = null; }
    if (hu && hu.ask) {
      pendingRepeat = { text: hu.options[0], query: specCleanQuery(hu.options[0]), ask: hu };
      session.sysLine = hu.line;
      var huMine = pendingRepeat;
      speakWhenQuiet(function () { speak(hu.line); }, 5000, function () { return pendingRepeat === huMine; });
      return;
    }
    if (!(opts && opts.fromCap) && !clarifyFresh && singleWordAsk(text)) {
      var oq = openAskLine(); session.sysLine = oq;
      speakWhenQuiet(function () { speak(oq); }, 5000);
      return;
    }
    if (!(opts && opts.fromCap) && !clarifyFresh && needsRepeatBack(text)) {
      pendingRepeat = { text: text, query: specCleanQuery(text) };
      var rl = repeatLine(text);
      session.sysLine = rl;
      var prMine = pendingRepeat;
      // Build 122: ask only after he has really stopped — if he
      // continues, the continuation merges (pendingRepeat answer) and
      // this question is dropped instead of interrupting him.
      speakWhenQuiet(function () { speak(rl); }, 5000, function () { return pendingRepeat === prMine; });
      return;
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

  // Test 139 (R6): at a store (store mode) a turn-by-turn search stays in that store and SAYS so —
  // the same lock the typed box and the live call use (app.js lockedStore); a list / recipe asks
  // once per lock "<store> only, or all stores?" (the server asks; app.js keeps the one memory).
  // He names other stores / all stores in his words: no lock this turn.
  var ALL_STORES_RX = /\b(?:all|every|any|other)\s+(?:the\s+)?stores?\b|\beverywhere\b/i;
  function turnLock(text, opts) {
    try {
      var A = APP(); if (!A || !A.lockedStore) return null;
      if (opts && opts.allStores) return null;
      if (ALL_STORES_RX.test(String(text || ''))) return null;
      return A.lockedStore({}) || null;
    } catch (e) { return null; }
  }
  var pendingStoreChoice = null;   // { text, store, at }: her "<store> only, or all stores?" waits for his answer
  function turnBody(text, opts) {
    var body = { text: text, lang: lang() };
    var lock = turnLock(text, opts);
    if (lock) {
      body.stores = [lock]; body.store_locked = true;
      var A0 = APP(), ch = A0 && A0.storeChoiceFor ? A0.storeChoiceFor(lock) : null;
      if ((opts && opts.storeChoiceDone) || ch) body.store_choice_done = true;   // asked once per lock: answered, or asked already
    }
    try { var L = root.BAIN_LOC; if (L && L.args) { var la = L.args(); if (la) { if (la.zip) body.zip = la.zip; if (la.loc) body.loc = la.loc; } } } catch (e) {}
    try { var P = root.BAIN_PRICELIMIT; if (P && P.getLimit) { var lim = P.getLimit(); if (lim && lim.amount != null) body.max_price = lim.amount; } } catch (e2) {}
    try { var VPb = root.BAIN_VOICEPREFS; if (VPb && VPb.priceOnly && VPb.priceOnly()) body.brevity = 'price'; } catch (e4) {}   // Phase 3: "just the price"
    try { var X = root.BAIN_EXCLUDED; if (X && X.list) { var xl = X.list(); if (xl.length) body.exclude_stores = xl; } } catch (e3) {}   // build 120: Settings excluded stores (worker drops any the person names on purpose)
    return body;
  }

  // One short line for the wait: the heard words back, so the person
  // knows it heard them right. English says the words; other languages
  // use the translated "Searching stores…" line.
  function ackLine(text) {
    // Build 129 (self-test): say the item, not his whole sentence —
    // "Looking for suit size 44.", never "Looking for I need a suit size 44."
    var cq = ''; try { cq = specCleanQuery(text) || ''; } catch (e) { cq = ''; }
    var q = String(cq || text || '').replace(/[.,!?]+$/, '').trim();
    if (q.length > 40) q = q.slice(0, 40).trim();
    if (!q) q = 'that';
    try {
      var I = root.BAIN_I18N;
      if (I && I.lang && I.lang() !== 'en' && I.t) return I.t('searching');
    } catch (e) {}
    return 'Looking for ' + q + '.';
  }


  // ---------- build 118: narrate the hunt ----------
  // While a search runs she speaks REAL progress only: the speculative
  // total (exact-match confirmed query), stores still being checked
  // (from the server's own plan), count found so far and best price
  // so far (from the partial list actually on screen). Nothing is
  // invented — no fake stores, counts, or prices. Lines are spaced so
  // they never delay the answer: the answer cuts narration off, and
  // any word from the person stops it at once (barge-in). "Quiet
  // while you search" turns it off; "talk me through it" turns it on.
  var hunt = { timers: [], active: false, partial: null };
  function narrateOn() { try { return root.localStorage.getItem('bain:narrate') !== 'off'; } catch (e) { return true; } }
  function huntLater(ms, fn) { hunt.timers.push(root.setTimeout(fn, ms)); }
  function huntClearTimers() { hunt.timers.forEach(function (t) { try { root.clearTimeout(t); } catch (e) {} }); hunt.timers = []; }
  function huntBox(line, chips) {
    try {
      var doc = root.document; if (!doc) return;
      var box = doc.getElementById('huntBox'); if (!box) return;
      if (!line) { box.hidden = true; box.textContent = ''; return; }
      box.hidden = false;
      box.textContent = '';
      var p = doc.createElement('p'); p.className = 'huntLine'; p.textContent = line; box.appendChild(p);
      if (chips && chips.length) {
        var ul = doc.createElement('ul'); ul.className = 'huntChips';
        chips.slice(0, 8).forEach(function (c) { var li = doc.createElement('li'); li.textContent = c; ul.appendChild(li); });
        box.appendChild(ul);
      }
    } catch (e) {}
  }
  function bestOf(list) {
    var best = null;
    (list || []).forEach(function (p) {
      if (p && typeof p.price === 'number' && isFinite(p.price) && p.price > 0 && (!best || p.price < best.price)) best = p;
    });
    return best;
  }
  function moneyLine(n) { return '$' + Number(n).toFixed(2); }
  // Apply-five item 4 (Dec 22, 2026): the soft breath while searching.
  // waitsound.js owns the wait: silence 1.5 s, the breath, ~8 s "Still
  // checking more stores.", ~20 s keep-waiting question, ~30 s hard stop.
  // Its lines come through here so they wait until he is quiet.
  function WS() { return root.BAIN_WAITSOUND || null; }
  var hardStopAt = 0;
  function wsSay(text, kind) {
    if (!hunt.active) return false;
    if (kind === 'still') huntBox('Still checking more stores…', null);
    if (kind === 'hard') {
      // ~30 s: stop for real — the late answer never lands, nothing loops
      var line = text;
      hardStopAt = Date.now();
      turnSeq++;
      if (turnAbort) { try { turnAbort.abort(); } catch (eA) {} turnAbort = null; }
      huntStop();
      speak(line);
      return true;
    }
    speakWhenQuiet(function () { if (hunt.active) speak(text); }, 6000, function () { return hunt.active; });
    return true;
  }
  function huntStart(text, specTotal) {
    huntClearTimers();
    hunt.active = true; hunt.partial = null;
    var ws = WS();
    if (ws && ws.start) { try { if (ws.setSay) ws.setSay(wsSay); ws.start('turn'); } catch (eWS) { ws = null; } }
    if (!narrateOn()) return;
    huntBox('Checking stores…', null);
    if (specTotal > 0) {
      huntLater(2400, function () {
        if (!hunt.active) return;
        speakWhenQuiet(function () { if (hunt.active) speak('Found ' + specTotal + ' so far. Checking the best prices.'); }, 5000, function () { return hunt.active; });
        huntBox('Found ' + specTotal + ' so far — checking the best prices…', null);
      });
    }
    // Build 122: a search past ~4 s gets one honest progress line
    // (real elapsed time only — no invented stores or counts), spoken
    // only when he is not mid-sentence.
    if (ws) return;   // apply-five item 4: waitsound.js speaks the wait lines (8 s / 20 s / 30 s)
    huntLater(4000, function () {
      if (!hunt.active) return;
      huntBox('Still checking more stores…', null);
      speakWhenQuiet(function () { if (hunt.active) speak('Still checking more stores.'); }, 6000, function () { return hunt.active; });
    });
    huntLater(14000, function () {
      if (!hunt.active) return;
      speakWhenQuiet(function () { if (hunt.active) speak('Almost there — still checking.'); }, 6000, function () { return hunt.active; });
    });
  }
  // The partial list landed: real count, real best price, real stores
  // still pending. One spoken line if the fill-in takes a while —
  // never a second count after the full list (build 111 rule stands:
  // this line is BEFORE the full list, about the wait, and the full
  // list itself still arrives silently).
  function huntPartial(r) {
    huntClearTimers();
    if (!r || !r.partial) { huntStop(); return; }
    hunt.active = true; hunt.partial = r;
    var best = bestOf(r.products);
    var pending = (r.progress && Array.isArray(r.progress.stores_pending)) ? r.progress.stores_pending : [];
    var found = (typeof r.total === 'number' && r.total > 0) ? r.total : (r.products || []).length;
    var line = 'Found ' + found + ' so far' + (best ? ' — best ' + moneyLine(best.price) + (best.store ? ' at ' + best.store : '') : '') + (pending.length ? '. Still checking ' + pending.slice(0, 3).join(', ') + '.' : '.');
    huntBox(line, pending.map(function (n) { return 'Checking ' + n + '…'; }));
    if (!narrateOn() || !pending.length) return;
    huntLater(6000, function () {
      if (!hunt.active || !hunt.partial) return;
      var b2 = bestOf(hunt.partial.products);
      var line2 = 'Still checking ' + pending.slice(0, 2).join(' and ') + (b2 ? '. Best so far ' + moneyLine(b2.price) + (b2.store ? ' at ' + b2.store : '') + '.' : '.');
      speakWhenQuiet(function () { if (hunt.active) speak(line2); }, 6000, function () { return hunt.active; });
    });
  }
  function huntStop() {
    try { var ws = WS(); if (ws && ws.active && ws.active()) ws.stop('user'); } catch (eWS) {}   // he spoke / cancelled: the breath stops at once
    huntClearTimers();
    hunt.active = false; hunt.partial = null;
    huntBox(null);
  }

  // ---------- build 118: voice feedback email ----------
  // "Send feedback" / "I want email" -> dictate -> read back -> yes ->
  // POST /api/feedback (stored in D1 always; emailed to
  // ainshop.accessible@gmail.com when the sending binding exists).
  // She confirms only what actually happened; on failure the words
  // are kept on the phone so they are never lost. Voice only.
  // Build 119 (Nati, Dec 14 2026): stay free, no domain — so she
  // also tells them the address out loud, clearly enough to write
  // down, and spells it when asked. "What's your email?" alone
  // gets the address too. She still says "Saved", never "emailed".
  var FEEDBACK_EMAIL = 'ainshop.accessible@gmail.com';
  var pendingFeedback = null;   // {stage:'dictate'|'confirm', text:''}
  function feedbackAddressLine() {
    return fbLine('You can also email us yourself at ' + FEEDBACK_EMAIL + '.',
                  'אפשר גם לשלוח לנו מייל בעצמכם לכתובת ' + FEEDBACK_EMAIL + '.');
  }
  function feedbackSpelledLine() {
    return fbLine('That is: a, i, n, s, h, o, p, dot, a, c, c, e, s, s, i, b, l, e, at gmail, dot, com.',
                  'הכתובת היא: a, i, n, s, h, o, p, נקודה, a, c, c, e, s, s, i, b, l, e, שטרודל gmail, נקודה, com.');
  }
  function feedbackSpellAsk(text) {
    var t = String(text || '').trim().toLowerCase();
    return /\bspell\b/.test(t) || /what('s| is) (your|the) (e-?mail|address)/.test(t) ||
      /\b(repeat|say) (the|that|it|your e-?mail|the address)( again)?[.!]?$/.test(t) ||
      /מה (ה)?(אימייל|מייל|כתובת)/.test(text) || /איך כותבים/.test(text);
  }
  // Standalone "what's your email?" — answer with the address,
  // spelled, and offer the voice feedback flow. Never a search.
  function emailAddressCommand(text) {
    var t = String(text || '').trim().toLowerCase();
    if (!/^(what('s| is) (your|the) (e-?mail( address)?|address)|how (do|can) i (e-?mail|contact) (you|ain ?shop)|your e-?mail( address)?|e-?mail address)[.?!]?$/.test(t) &&
        !/^(מה (ה)?(אימייל|מייל|כתובת)( שלכם)?|איך (שולחים|לשלוח) (לכם )?(אימייל|מייל))[.?!]?$/.test(String(text || '').trim())) return false;
    speak(feedbackAddressLine() + ' ' + feedbackSpelledLine() + ' ' +
      fbLine('Or just say send feedback, and tell me here.', 'או פשוט אמור שלח משוב, וספר לי כאן.'));
    return true;
  }
  var FEEDBACK_TRIGGERS = [
    /\b(send|email|write|give|leave|share)\b[^.]{0,30}\b(feedback|an? email|a message)\b/i,
    /\bi (want|need|would like) (to )?(send )?(an? )?(email|feedback)\b/i,
    /^feedback[.!]?$/i,
    /שלח(י)? (משוב|אימייל|מייל|הודעה)/, /אני רוצה (לשלוח )?(משוב|אימייל|מייל)/, /^משוב[.!]?$/,
    /\b(enviar|mandar|dejar) (un )?(comentario|correo|mensaje|feedback)\b/i,
    /\b(envoyer|laisser) (un )?(avis|e-?mail|message|retour)\b/i,
    /\b(feedback|e-?mail|nachricht) (senden|schicken|geben)\b/i,
    /\b(enviar|deixar) (um )?(feedback|e-?mail|mensagem|comentário)\b/i,
    /(отправить|оставить) (отзыв|письмо|сообщение)/,
    /(إرسال|أرسل) (ملاحظة|بريد|رسالة|تعليق)/,
    /发送(反馈|邮件|消息)/, /(フィードバック|メール)を(送る|送信)/,
    /(फीडबैक|ईमेल) (भेजो|भेजें|भेजना)/
  ];
  function feedbackTrigger(text) {
    var t = String(text || '').trim();
    if (!t || t.length > 80) return false;
    return FEEDBACK_TRIGGERS.some(function (re) { return re.test(t); });
  }
  function fbLine(en, he) { return lang() === 'he' ? he : en; }
  function feedbackStart() {
    var kept = '';
    try { kept = root.localStorage.getItem('bain:feedback-pending') || ''; } catch (e) {}
    if (kept) {
      pendingFeedback = { stage: 'confirm', text: kept };
      speak(fbLine('You have feedback that did not send yet: ' + kept + '. Say yes to send it now, or cancel.',
                   'יש לך משוב שלא נשלח עדיין: ' + kept + '. אמור כן כדי לשלוח עכשיו, או בטל.'));
      return;
    }
    pendingFeedback = { stage: 'dictate', text: '' };
    speak(fbLine('Tell me your feedback. Say it all, then stop talking.',
                 'ספר לי את המשוב שלך. אמור הכול, ואז הפסק לדבר.') + ' ' + feedbackAddressLine());
  }
  function feedbackReadBack() {
    pendingFeedback.stage = 'confirm';
    speak(fbLine('You said: ' + pendingFeedback.text + '. Say yes to send it, add more, or cancel.',
                 'אמרת: ' + pendingFeedback.text + '. אמור כן כדי לשלוח, הוסף עוד, או בטל.'));
  }
  function feedbackSendNow() {
    var text = pendingFeedback ? pendingFeedback.text : '';
    pendingFeedback = null;
    if (!text) return;
    var app = 'AIN Shop';
    try { app = 'AIN Shop · ' + String(root.navigator && root.navigator.userAgent || '').slice(0, 100); } catch (e) {}
    root.fetch('/api/feedback', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ text: text, lang: lang(), app: app }) })
      .then(function (r) { return r.json(); })
      .then(function (j) {
        if (j && j.ok) {
          try { root.localStorage.removeItem('bain:feedback-pending'); } catch (e) {}
          speak(j.sent
            ? fbLine('Sent. Thank you — your feedback is on its way to AIN Shop.', 'נשלח. תודה — המשוב שלך בדרך ל-AIN Shop.')
            : fbLine('Saved. Thank you — AIN Shop will read your feedback.', 'נשמר. תודה — AIN Shop יקראו את המשוב שלך.'));
        } else { feedbackKept(text); }
      })
      .catch(function () { feedbackKept(text); });
  }
  function feedbackKept(text) {
    try { root.localStorage.setItem('bain:feedback-pending', text); } catch (e) {}
    speak(fbLine('I could not send it right now, but I kept your words. Say send feedback to try again.',
                 'לא הצלחתי לשלוח עכשיו, אבל שמרתי את המילים שלך. אמור שלח משוב כדי לנסות שוב.'));
  }
  // Returns true when the words were consumed by the feedback flow.
  function feedbackHandle(text) {
    if (!pendingFeedback) return false;
    var t = String(text || '').trim();
    var low = t.toLowerCase();
    if (/^(cancel|never ?mind|forget it|stop)[.!]?$/.test(low) || /^(בטל|עזוב)[.!]?$/.test(t)) {
      pendingFeedback = null;
      speak(fbLine('Okay, cancelled. Nothing was sent.', 'בסדר, בוטל. לא נשלח כלום.'));
      return true;
    }
    // Build 119: "spell it" / "what's the email" inside the flow —
    // spell the address slowly, then carry on where we were.
    if (feedbackSpellAsk(t)) {
      speak(feedbackAddressLine() + ' ' + feedbackSpelledLine() + ' ' + (pendingFeedback.stage === 'dictate'
        ? fbLine('Now tell me your feedback.', 'עכשיו ספר לי את המשוב שלך.')
        : fbLine('Say yes to send your feedback, add more, or cancel.', 'אמור כן כדי לשלוח את המשוב, הוסף עוד, או בטל.')));
      return true;
    }
    if (pendingFeedback.stage === 'dictate') {
      if (!t) return true;
      pendingFeedback.text = pendingFeedback.text ? pendingFeedback.text + ' ' + t : t;
      feedbackReadBack();
      return true;
    }
    // confirm stage
    if (/\b(add more|more|continue)\b/.test(low) || /הוסף|עוד/.test(t)) {
      pendingFeedback.stage = 'dictate';
      speak(fbLine('Go ahead, I am listening.', 'קדימה, אני מקשיבה.'));
      return true;
    }
    var yn = null;
    try { if (root.AIN_VCMD && root.AIN_VCMD.yesNo) yn = root.AIN_VCMD.yesNo(t); } catch (e) {}
    if (yn === 'yes' || /\b(send it|send|yes)\b/.test(low) || /^(כן|שלח)/.test(t)) { feedbackSendNow(); return true; }
    if (yn === 'no') {
      pendingFeedback = null;
      speak(fbLine('Okay, not sent.', 'בסדר, לא נשלח.'));
      return true;
    }
    // Anything else at confirm = new dictation replacing the old.
    if (t.length > 12) { pendingFeedback.text = t; feedbackReadBack(); return true; }
    speak(fbLine('Say yes to send it, add more, or cancel.', 'אמור כן כדי לשלוח, הוסף עוד, או בטל.'));
    return true;
  }
  function narrateCommand(text) {
    var t = String(text || '').toLowerCase();
    if (/\b(quiet|silent|silence) (while|when) you (search|look)\b/.test(t) || /שקט בזמן החיפוש/.test(text)) {
      try { root.localStorage.setItem('bain:narrate', 'off'); } catch (e) {}
      huntStop();
      speak(fbLine('Okay, quiet while I search.', 'בסדר, שקט בזמן החיפוש.'));
      return true;
    }
    if (/\b(talk me through it|tell me what you'?re doing|narrate)\b/.test(t) || /ספר לי מה את עושה/.test(text)) {
      try { root.localStorage.setItem('bain:narrate', 'on'); } catch (e) {}
      speak(fbLine('Okay, I will talk you through the search.', 'בסדר, אספר לך מה אני עושה בחיפוש.'));
      return true;
    }
    return false;
  }
  function savingsCommand(text) {
    var t = String(text || '').toLowerCase();
    if (!/\bhow much (have i|did i) sav/.test(t) && !/כמה חסכתי/.test(text)) return false;
    var SV = root.BAIN_SAVINGS;
    var line = SV && SV.line ? SV.line() : null;
    speak(line || fbLine('No savings recorded yet. When you pick a sale price or a price drop, I will keep count here.',
                         'עדיין לא נרשם חיסכון. כשתבחר מחיר מבצע או ירידת מחיר, אספור כאן.'));
    return true;
  }

  // Build 122 (results found but not read aloud — "just lost"): every
  // search result is spoken — count plus the top three (name, price,
  // store) — even when the server's say line is missing or does not
  // mention them. If the speech never actually starts, retry once and
  // put the line on screen; never silent lost results.
  // Phase 2 (Dec 20): every outcome has a spoken line — results, zero,
  // error, widened, and a list of items (the server's per-item line).
  // Only facts from the answer itself; a missing price is said as not
  // shown, a rating only when the listing has one (pricespeech.js).
  function widenedLeadLine(r) {
    var to = r && r.relaxed_query ? String(r.relaxed_query) : '';
    if (!to) return '';
    var from = r.relaxed_from ? String(r.relaxed_from) : '';
    if (r.widened_added) return 'Only a few exact matches' + (from ? ' for ' + from : '') + ', so I added results for ' + to + '. ';
    if (r.widened_early) return 'Still checking for exact matches' + (from ? ' for ' + from : '') + '. Meanwhile I widened it to ' + to + '. ';
    return 'I couldn\'t find exact matches' + (from ? ' for ' + from : '') + ', so I widened the search to ' + to + '. ';
  }
  // Test 137 round 2: near the daily search limit the results line ends with the
  // one-time warning (limits.js warnLine, set on the answer by app.js search()).
  // Test 138 (Rules 3, 4, 6): the same honest fields the live call reads — the labelled closest
  // line, an honest must-zero, "at <store> only", and each item's symbol line from its listing.
  function scopeLead(r) { return r && r.store_scope ? root.BAIN_LINES.line('store_scope', { store: r.store_scope }) + ' ' : ''; }   // test 139 (R7): "At <store> only." from the one table
  function resultsSpeech(r) {
    var s0 = resultsSpeech0(r);
    try {
      if (s0 && r && !r.error && !r.multi) {
        var list0 = r.products || [];
        if (r.must_missing && !list0.length && typeof r.say === 'string' && r.say) s0 = r.say;
        else if ((r.closest || r.named_heard || r.kind_closest || r.number_fix || (r.top_check && r.top_check.say)) && list0.length && typeof r.say === 'string' && r.say && s0.indexOf(r.say) < 0) s0 = r.say + ' ' + s0;   // test 142: + the final top check's closest line   // test 139: + R4 / R5 labels
        if (r.symbol_report && list0.length) { var RIs = root.BAIN_REQINTENT; s0 = String(s0).replace(/\s+$/, '') + ' ' + list0.slice(0, 3).map(function (x, i) { return (i + 1) + ': ' + RIs.symbolSpoken(x && x.symbol_line) + '.'; }).join(' '); }   // test 139 (R2/R7): the same symbol words as each list item, from the one table
        if (r.store_scope && list0.length) s0 = scopeLead(r) + s0;
        if (r.time_capped && typeof r.time_cap_say === 'string' && r.time_cap_say && list0.length) s0 = r.time_cap_say + ' ' + s0;   // test 143: the 12 s cap, said honestly
        if (r.grocery_note && typeof r.grocery_note.say === 'string' && r.grocery_note.say && s0.indexOf(r.grocery_note.say) < 0) s0 = String(s0).replace(/\s+$/, '') + ' ' + r.grocery_note.say;   // test 144: Kroger store/ZIP line, said honestly
        if (r.category_rules && typeof r.category_rules.say === 'string' && r.category_rules.say && list0.length) s0 = String(s0).replace(/\s+$/, '') + ' ' + r.category_rules.say;   // test 143: category safety / fit line + one question, after the items
      }
      if (r && r.source_failed && !(r.products || []).length && typeof r.say === 'string' && r.say) s0 = r.say + (r.category_rules && typeof r.category_rules.say === 'string' && r.category_rules.say ? ' ' + r.category_rules.say : '');   // test 143: a failed source is said as a failure, never "nothing found"
      if (r && r.store_choice && typeof r.say === 'string') s0 = r.say;
    } catch (e138) {}
    if (s0 && r && !r.error && typeof r.limit_warning === 'string' && r.limit_warning) s0 = String(s0).replace(/\s+$/, '') + ' ' + r.limit_warning;
    return s0;
  }
  function resultsSpeech0(r) {
    if (r && r.error && !(r.products && r.products.length)) return r.error === 'rate_limited' ? ((root.BAIN_LIMITS && root.BAIN_LIMITS.refusedLine(r)) || 'Today\'s search limit for this phone is reached. Please try again tomorrow.') : 'The search didn\'t work right now. Please try again.';
    if (r && typeof r.say === 'string' && r.say && (r.multi || (Array.isArray(r.results) && r.results.length > 1))) return r.say;
    var list = (r && r.products) || [];
    var total = (r && typeof r.total === 'number' && r.total > 0) ? r.total : list.length;
    if (!list.length) return 'I did not find anything for that. Say it another way, or name a store.';
    // Phase 3 "just the price" (voiceprefs.js): name + price only.
    var VP = root.BAIN_VOICEPREFS;
    if (VP && VP.priceOnly && VP.priceOnly() && VP.priceOnlyList) { try { return widenedLeadLine(r) + VP.priceOnlyList(list, 3); } catch (eV) {} }
    var weakLead = (r && r.partial && Array.isArray(r.weak_top) && r.weak_top.length && root.BAIN_LINES) ? root.BAIN_LINES.line('weak_first') + ' ' : '';   // test 140 (rule f): a weak early list is said to be weak, never read as the answer
    var rulesLead = (r && typeof r.rules_note === 'string' && r.rules_note) ? r.rules_note + ' ' : '';   // test 141 (rules 6/10/11): an unconfirmed allergy / model / age is said first, never hidden
    var head = widenedLeadLine(r) + weakLead + rulesLead + (r && r.partial ? 'Here are the first results. ' : 'I found ' + total + (total === 1 ? ' result. ' : ' results. '));
    var P = root.BAIN_PRICESPEECH;
    if (P && P.speakList) {
      try { var body = P.speakList(list.slice(0, 3), 0); if (body) return head + body; } catch (e) {}
    }
    return head + list.slice(0, 3).map(function (x, i) {
      var price = (x && typeof x.price === 'number') ? moneyLine(x.price) + (x.unit_price && x.unit_price.text ? ' (' + x.unit_price.text + ')' : '') : 'price not shown';
      try { var F = root.BAIN_FRESHNESS; if (F && F.label && x && typeof x.price === 'number') price = F.label(x, price); } catch (eF) {}   // Phase 3: honest freshness
      var nm = (x && (x.short_name || x.title)) || 'Item';
      if (x && (x.sponsored === true || /^\s*sponsored\s*:/i.test(String(x.title || ''))) && !/^\s*sponsored\s*:/i.test(nm)) nm = 'Sponsored: ' + nm;   // Dec 25 audit: always said aloud
      return (i + 1) + '. ' + nm + ', ' + price + (x && x.store ? ' at ' + x.store : '') + '.';
    }).join(' ');
  }
  function speakChecked(text) {
    if (!text) return;
    status(text);
    if (!nativeBridge()) setCard('Speaking');   // test 136 (4A): with the wrapper, Speaking comes with the real 'started'
    if (!nativeBridge()) root.setTimeout(function () {
      if (session && !session.stopping) setCard(hunt.active ? 'Searching' : 'Listening');
      lastAnswerEndedAt = Date.now(); armAfterAnswerPrompt();   // build 123
    }, Math.max(2000, Math.min(20000, text.length * 85)));
    var beforeId = nativeSpeech.id;
    speak(text, { kind: 'answer' });
    var myId = nativeSpeech.id;
    root.setTimeout(function () {
      // Retry once only if this line never started and nothing newer
      // replaced it and he has not barged in / stopped the session.
      if (!session || session.stopping) return;
      if (nativeBridge()) {
        if (nativeSpeech.id !== myId || nativeSpeech.started) return;
        if (!nativeSpeech.speaking && startFailed.id !== myId) return;   // cancelled / barged: his words win (test 136: a line that never STARTED is retried once)
        if (userMidSentence()) return;
        traceRetry(text);
        speak(text, { kind: 'answer' });
      } else {
        var ss = root.speechSynthesis;
        if (ss && (ss.speaking || ss.pending)) return;
        if (userMidSentence()) return;
        traceRetry(text);
        speak(text, { kind: 'answer' });
      }
    }, 2500);
    function traceRetry(t) { try { status(t); var a = APP(); if (a && a.announce) a.announce(t); } catch (e) {} }
  }

  var lastTurnText = '';   // apply-five item 4: "try again" re-asks this
  function postTurn(text, opts) {
    lastTurnText = text;
    setCard('Searching');   // build 122: card says Searching, not frozen Listening
    clearAfterAnswerPrompt();   // build 123
    var mySeq = ++turnSeq;      // build 123: a newer turn/correction supersedes this one
    if (turnAbort) { try { turnAbort.abort(); } catch (eA) {} }
    turnAbort = root.AbortController ? new root.AbortController() : null;
    var body = turnBody(text, opts);
    if (opts && opts.broad_ok) body.broad_ok = true;   // build 121: type question answered "any/all"
    // Build 116: the speculative hint rides along only when the final
    // words match the held speculative query exactly (specHintFor) —
    // the server then answers from the warmed cache. No match, no
    // hint, normal search: speculation can only make it faster.
    var specHint = specHintFor(text);
    if (specHint) body.speculative_query = specHint;
    // Build 118: narration may use the speculative total ONLY on an
    // exact-match hit (specHint set) — that count is real for these
    // exact words. No hit, no number spoken.
    var specTotal = (specHint && spec.result && !spec.result.miss && typeof spec.result.total === 'number') ? spec.result.total : 0;
    spec.result = null;
    huntStart(text, specTotal);
    // Speed (build 111 follow-up): never leave the person in silence
    // while the answer is on its way. One second with no answer, say
    // one short line so they know it heard them — "Looking for drywall."
    // A fast (cached) answer lands before the second is up, so it never
    // speaks over a quick reply; a slow search gets the line, and the
    // answer cuts it off when it lands (conversation.js speak() cancels
    // a line still being read). Cleared on answer and on error, so it
    // never fires twice for one turn.
    var ackDone = false;
    var ackAt = Date.now();
    var ackTimer = root.setTimeout(function () {
      // Build 122: no ack over his next sentence — if he kept talking
      // after the final, stay quiet; the answer speaks when it lands.
      if (ackDone || mySeq !== turnSeq || userMidSentence() || lastPartialAt > ackAt) return;
      speak(ackLine(text));
    }, 1000);
    root.fetch('/api/ai/turn', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body), signal: turnAbort ? turnAbort.signal : undefined })
      .then(function (r) { return r.json(); })
      .then(function (j) {
        if (mySeq !== turnSeq) return;   // build 123: superseded/corrected — the wrong answer never lands
        ackDone = true;
        try { root.clearTimeout(ackTimer); } catch (e) {}
        huntClearTimers();   // build 118: results are ready — narration stops
        // Apply-five item 4: the breath fades (200 ms) + a short silence
        // before she speaks — never over her voice. No breath (a fast
        // answer) = no wait at all.
        var gap = 0;
        try { var ws = WS(); if (ws && ws.stop) gap = ws.stop('results') || 0; } catch (eWS) {}
        if (gap > 0) { root.setTimeout(function () { if (mySeq === turnSeq) land(j); }, gap); return; }
        land(j);
      })
      .catch(function () {
        if (mySeq !== turnSeq) return;   // build 123: aborted by a correction — stay quiet, the new search is running
        ackDone = true;
        try { root.clearTimeout(ackTimer); } catch (e) {}
        var gapE = 0;
        try { var wsE = WS(); if (wsE && wsE.stop) gapE = wsE.stop('error') || 0; } catch (eWS2) {}
        huntStop();
        var failLine = function () { if (mySeq !== turnSeq) return; speakChecked('The search didn\'t work right now. Please try again.'); try { var CU = root.BAIN_CUES; if (CU && CU.fire) CU.fire('error'); } catch (eC) {} if (session) armIdle(session.idleS); };
        if (gapE > 0) root.setTimeout(failLine, gapE); else failLine();
      });
    function land(j) {
        var d = handleTurn(j);
        // Ask-to-identify (Dec 8, Job 8): the server asked what type —
        // hold the question until the person answers it. Set before the
        // question is spoken, so an answer that cuts in still resolves.
        if (d.clarify) setPendingClarify(d.clarify, d.speak);
        if (d.storeChoice) { pendingStoreChoice = { text: text, store: d.storeChoice.store, at: Date.now() }; try { var Ap = APP(); if (Ap && Ap.rememberStoreChoice) Ap.rememberStoreChoice(d.storeChoice.store, 'asked'); if (Ap && Ap.askingStore) Ap.askingStore(d.storeChoice.store, Ap.storeAskLine(d.storeChoice.store)); } catch (eSC) {} }   // test 139 (R6)   // test 147 (fix 3): the old list is hidden while the question is open
        // Recipe to cart (Dec 8, Job 5): the phone holds the offer to
        // add all the ingredients with one yes — the server already
        // asked the question in its spoken answer.
        if (d.recipe && d.results && d.results.results) { try { var BW = root.BAIN_BUYWALK; if (BW && BW.setPendingRecipe) BW.setPendingRecipe(d.recipe, d.results.results); } catch (e) {} }
        // Dec 6 fix 4 (empty screen): a slow search can outlast the
        // session — the idle timer ends it while the answer is still on
        // its way. The answer is still good: show the results and read
        // them even though the session is over. Only the silence clock
        // needs a live session.
        if (session) session.idleS = (j && typeof j.idle_s === 'number') ? j.idle_s : IDLE_DEFAULT_S;
        if (d.results) renderResults(d.results);
        // Build 122 learn-his-way: a search that found results teaches
        // his phone his phrasing -> understood query (phone-only,
        // personal; shared corrections still wait his yes/no).
        try { var lq = d.results && (d.results.query || (d.results.results && d.results.results[0] && d.results.results[0].query)); var ln = d.results && d.results.products && d.results.products.length; if (lq && ln && text && String(lq).toLowerCase() !== String(text).toLowerCase() && root.BAIN_INTENT && root.BAIN_INTENT.learnPhrase) root.BAIN_INTENT.learnPhrase(text, lq); } catch (eL) {}
        try { var HLq = root.BAIN_HEARLEARN; if (lq && ln && text && HLq && HLq.observe) HLq.observe(text, lq); } catch (eHL) {}   // test 137: same silent learning as the live call (the turn model's search words vs his words)
        // Build 122: results are ALWAYS read aloud. The server line
        // counts only if it actually mentions the found count or a
        // top item; otherwise compose count + top three here. A
        // clarify question (no results) is asked only when he has
        // stopped talking, never over his sentence.
        if (d.results && d.results.products && d.results.products.length) {
          var sayLine = d.speak || '';
          var mentions = (sayLine.length >= 25 && !/^(looking|searching|checking|one moment|still checking)/i.test(sayLine)) ||
            /\bfound\b|\bresults?\b/i.test(sayLine) ||
            d.results.products.slice(0, 3).some(function (x) {
              var nm = String((x && (x.short_name || x.title)) || '').slice(0, 24);
              return nm && sayLine.indexOf(nm.slice(0, 12)) >= 0;
            });
          var honest138 = !!(d.results.closest || d.results.number_fix || d.results.symbol_report || d.results.store_scope || d.results.named_heard || d.results.kind_closest || (d.results.top_check && d.results.top_check.say) || (d.results.category_rules && d.results.category_rules.say) || d.results.time_capped || d.results.source_failed);   // test 143: + category rules / 12 s cap / failed source   // test 142: + top check   // test 138: these lines are always the phone's own composed words
          // test 139 (R2/R6): a list / recipe keeps the server's per-item line (each item's own results and,
          // when asked, each listing's symbol words) and only gains the scope line in front — never the flat top 3
          var multi139 = Array.isArray(d.results.results) && d.results.results.length > 1 && sayLine;
          speakChecked(multi139 ? scopeLead(d.results) + sayLine : mentions && !honest138 ? sayLine : resultsSpeech(d.results));
        } else if (d.results) {
          speakChecked(d.speak || resultsSpeech(d.results));
        } else if (d.speak) {
          if (d.clarify) speakWhenQuiet(function () { speak(d.speak); }, 6000, function () { return !!pendingClarify; });
          else if (d.storeChoice) speakWhenQuiet(function () { speak(d.speak); }, 6000, function () { return !!pendingStoreChoice; });   // test 139 (R6)
          else speakChecked(d.speak);   // build 123: every answer is read aloud, with the after-answer prompt
        }
        // Apply-five item 5: he FEELS which it was — results ready (E) or
        // couldn't find / error (D). Only for a real answer to his turn.
        try {
          var CUr = root.BAIN_CUES;
          if (CUr && CUr.fire) {
            if (d.results && d.results.products && d.results.products.length) CUr.fire('results');
            else if (d.error || (d.results && j && (j.nothing_found || (d.results.products && !d.results.products.length && !(d.results.results && d.results.results.length))))) CUr.fire('error');
          }
        } catch (eCU) {}
        if (d.error) status(d.speak || '');
        if (!session) return;
        session.idleDefers = 0;
        if (d.stop) root.setTimeout(function () { stop(false); }, STOP_AFTER_GOODBYE_MS);
        else armIdle(session.idleS);
    }
  }

  var fillSeq = 0;   // Build 111: a new search cancels the fill-in still asking for the last one
  function renderResults(r) {
    fillSeq++;   // this search replaces any fill-in still asking for the last one
    var s = S(); if (!s) return;
    // Multi-item search (Dec 8): each item's list under its own heading.
    // The flat list stays too (anything that reads s.results still sees
    // every product, in item order), and each item is remembered as its
    // own search. A partial item fills in on its own, like the single
    // path below, without touching the other items.
    if (r.results && Array.isArray(r.results) && r.results.length > 1) {
      var groups = r.results.map(function (g) {
        return { query: g.query || '', products: Array.isArray(g.products) ? g.products.slice() : [], total: (typeof g.total === 'number' ? g.total : (Array.isArray(g.products) ? g.products.length : 0)), partial: !!g.partial };
      });
      var flat = [], totalAll = 0, anyPartial = false;
      groups.forEach(function (g) { g.products.forEach(function (p) { flat.push(p); }); totalAll += g.total; if (g.partial) anyPartial = true; });
      try { var F = root.BAIN_FAVORITES; if (F && F.isFavorite) flat.sort(function (a, b) { return (F.isFavorite(b.store) ? 1 : 0) - (F.isFavorite(a.store) ? 1 : 0); }); } catch (e) {}
      try { var PMg = root.BAIN_PROFILE; if (PMg && PMg.rankResults) flat = PMg.rankResults(flat); } catch (e) {}   // Dec 24: soft memory order, nothing removed
      s.groups = groups;
      s.results = flat;
      s.total = totalAll;
      s.query = { query: groups.map(function (g) { return g.query; }).filter(function (q) { return q; }).join(' · ') };
      s.shown = flat.length;
      s.partial = anyPartial;
      try { var C = CONVO(); if (C && C.rememberSearch) groups.forEach(function (g) { C.rememberSearch(g.query, g.products); }); } catch (e2) {}
      try { var a = APP(); if (a && a.render) a.render(); } catch (e3) {}
      try { var rs = root.document && root.document.getElementById('resultsSec'); if (rs && !rs.hidden && rs.scrollIntoView) rs.scrollIntoView({ block: 'start', behavior: 'smooth' }); } catch (e4) {}
      groups.forEach(function (g, gi) { if (g.partial) fillInGroup(g.query, gi, fillSeq); });
      return;
    }
    s.groups = null;   // a single search clears any grouped view
    var list = r.products.slice();
    try { var F = root.BAIN_FAVORITES; if (F && F.isFavorite) list.sort(function (a, b) { return (F.isFavorite(b.store) ? 1 : 0) - (F.isFavorite(a.store) ? 1 : 0); }); } catch (e) {}
    try { var PM1 = root.BAIN_PROFILE; if (PM1 && PM1.rankResults) list = PM1.rankResults(list); } catch (e) {}   // Dec 24: soft memory order, nothing removed
    s.results = list;
    s.total = r.total;
    s.query = { query: r.query };
    s.shown = Math.min(3, list.length);
    s.partial = !!r.partial;
    try { var C = CONVO(); if (C && C.rememberSearch) C.rememberSearch(r.query, list); } catch (e2) {}
    try { var a = APP(); if (a && a.render) a.render(); } catch (e3) {}
    // Dec 6 fix 4: the results must be ON the screen, not below it —
    // bring them into view, the same as a typed search does.
    try { var rs = root.document && root.document.getElementById('resultsSec'); if (rs && !rs.hidden && rs.scrollIntoView) rs.scrollIntoView({ block: 'start', behavior: 'smooth' }); } catch (e4) {}
    // Build 111 (one count, spoken once): a partial list is only the first
    // rough answer — the checked list lands in the cache a few seconds
    // later, and the screen fills in by itself, silently. No second spoken
    // count, ever: the voice already read the first three, and the number
    // on screen simply becomes the final one. Same 4-second poll as the
    // typed search's fill-in (app.js), a free cache hit each time.
    if (r.partial) { huntPartial(r); fillInResults(r.query); } else huntStop();
  }

  // Multi-item fill-in: one partial item's checked list lands the same
  // way as the single path, but only that item's group is replaced —
  // the other items' lists are never touched. seq is the renderResults
  // call's own number (shared by every group of that search), so one
  // group's poll never cancels another's.
  function fillInGroup(query, gi, seq) {
    var tries = 0;
    (function poll() {
      if (seq !== fillSeq || tries++ >= 11) return;   // about 45 seconds, then stop asking
      root.setTimeout(function () {
        if (seq !== fillSeq) return;
        root.fetch('/api/shop/search', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ query: query, broad_ok: true }) })   // build 121: fill-in re-search never re-asks the type question
          .then(function (resp) { return resp.json(); })
          .then(function (j2) {
            if (seq !== fillSeq) return;
            if (!j2 || j2.error || j2.clarify) return;
            if (j2.partial) { poll(); return; }
            var s = S(); if (!s || !s.groups || !s.groups[gi]) return;
            s.groups[gi] = { query: (j2.query && j2.query.query) || query, products: j2.products || [], total: (typeof j2.total === 'number' ? j2.total : (j2.products || []).length), partial: false };
            var flat = [], totalAll = 0;
            s.groups.forEach(function (g) { g.products.forEach(function (p) { flat.push(p); }); totalAll += g.total; });
            s.results = flat;
            s.total = totalAll;
            s.partial = s.groups.some(function (g) { return g.partial; });
            try { var a = APP(); if (a && a.render) a.render(); } catch (e) {}
          })
          .catch(function () { /* a failed poll just stops asking; the partial list stays */ });
      }, 4000);
    })();
  }

  function fillInResults(query) {
    var seq = ++fillSeq, tries = 0;
    (function poll() {
      if (seq !== fillSeq || tries++ >= 11) return;   // about 45 seconds, then stop asking
      root.setTimeout(function () {
        if (seq !== fillSeq) return;
        root.fetch('/api/shop/search', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ query: query, broad_ok: true }) })   // build 121: fill-in re-search never re-asks the type question
          .then(function (resp) { return resp.json(); })
          .then(function (j2) {
            if (seq !== fillSeq) return;
            if (!j2 || j2.error || j2.clarify) return;
            if (j2.partial) { poll(); return; }
            renderResults({ products: j2.products || [], total: (typeof j2.total === 'number' ? j2.total : (j2.products || []).length), query: (j2.query && j2.query.query) || query, partial: false });
          })
          .catch(function () { /* a failed poll just stops asking; the partial list stays */ });
      }, 4000);
    })();
  }

  // ---------- the Talk button ----------
  function wrapAI() {
    var a = A(); if (!a || !a.toggle || a._turnWrapped) return;
    var orig = a.toggle.bind(a);
    origToggle = orig;   // the fallback target when built-in listening is blocked
    a.toggle = function () {
      if (fallbackTimer) { try { root.clearTimeout(fallbackTimer); } catch (e) {} fallbackTimer = null; }   // a fresh tap cancels a pending switch
      pendingFirstLine = null;   // test 134: his own tap gets the ordinary greeting — a mic hand-over line never said is dropped
      if (a.active && a.active()) {
        // Ending a live call: the wake word listens again afterwards.
        var ended = orig();
        nativePost({ action: 'wakeStart' });
        return ended;
      }
      // Build 110 (B): one tap while she talks stops her AND starts
      // listening again — no second tap. Session on + talking: restart
      // in place. Session on + quiet: stop, as before. Session off +
      // talking: stop her and fall through to start listening.
      if (sessionOn()) {
        if (speakingNow()) { restart(); return; }
        stop(false); return;          // tap stops the listening AND the talking at once
      }
      if (speakingNow()) { cancelSpeech(); }   // fall through to start listening — no second tap
      if (on() && supported() && !srBlocked) { if (start()) return; }   // blocked before: straight to the live call, no repeat dead end
      // Test 134: the live call just proved it could not hear him (dead mic): for a
      // while (15 min) a tap goes to the phone's own listener instead of the same dead call.
      if (micFell() && !srBlocked && (supported() || (!nativeDead && nativeBridge()))) { if (start()) return; }
      // Starting the live call: the wake listener stands down — the
      // call owns the microphone now.
      nativePost({ action: 'wakeStop' });
      return orig();                                     // off, or no speech recognition, or blocked: the live call, as before
    };
    a._turnWrapped = true;
  }

  // Test 134: the live call's dead-mic hand-over (ai.js micFallback). The
  // phone's own listener starts now and its first line is the mic message.
  // Returns false when no listener can start here (then ai.js says the plain
  // "check the microphone" line instead of promising a listener).
  function micFell() { try { var a = A(); return !!(a && a.micFellRecently && a.micFellRecently()); } catch (e) { return false; } }
  function startWithLine(line) {
    if (session) return true;
    if (srBlocked || !(supported() || (!nativeDead && nativeBridge()))) return false;
    pendingFirstLine = line ? String(line) : null;
    var ok = false;
    try { ok = !!start(); } catch (e) { ok = false; }
    if (!ok) pendingFirstLine = null;
    return ok;
  }

  // Test 128: every way to start listening — the talk button, the logo
  // tap, the wake word, Search and Ask a question — follows the ONE voice
  // choice (voicemode.js: Better = live call, Cheaper = turn-by-turn).
  // They all go through the wrapped toggle above, so the logo and the
  // wake word can never force the cheaper voice. Never stops a running one.
  function startChosen() {
    var a = A();
    if (session) return false;
    try { if (a && a.active && a.active()) return false; } catch (e) {}
    try { var VM = root.BAIN_VOICEMODE; if (VM && VM.sync) VM.sync(); } catch (e) {}   // today's better minutes may have run out since the last tap
    if (a && a.toggle && a._turnWrapped) { a.toggle(); return true; }
    return !!start();
  }

  // Build 130: never silence after the start tap. Checked once,
  // TAP_WATCHDOG_MS after the tap: if no line has started on this page
  // since the tap and the live call has not sounded either, she says a
  // plain line in the phone's voice — and if nothing is listening (the
  // chosen path never started), the cheaper turn path starts, so the
  // mic is live. A live call still connecting only gets "One moment".
  var TAP_WATCHDOG_MS = 6000;
  var TAP_FALLBACK_LINE = "I'm here. What are you looking for today?";
  var TAP_WAIT_LINE = "One moment, I'm getting ready.";
  function aiSounded(since) {
    try {
      var a = A(), st = a && a._state;
      if (!st) return false;
      if (st.speaking || st.greetHeard) return true;
      return !!(st.localGreetAt && st.localGreetAt >= since);
    } catch (e) { return false; }
  }
  function armTapWatchdog(t0) {
    root.setTimeout(function () {
      if (lastSpokeAt >= t0 || speakingNow() || aiSounded(t0)) return;   // she spoke — fine
      var a = A(), aiOn = false;
      try { aiOn = !!(a && a.active && a.active()); } catch (e) {}
      if (aiOn) { speakSystem(TAP_WAIT_LINE); return; }
      speakSystem(TAP_FALLBACK_LINE);
      if (!session) { try { start(); } catch (e2) {} }
    }, TAP_WATCHDOG_MS);
  }

  // The old "Cheaper voice (turn-by-turn) On/Off" Settings rows are gone
  // (test 128): the one choice is Menu → Settings → "Voice: better or
  // cheaper" (voicemode.js), which writes this file's 'bain:turnvoice'.
  // Only the language warm-up stays here.
  function bindSettings() {
    var doc = root.document; if (!doc) return;
    if (doc.documentElement && root.MutationObserver) {
      var o3 = new root.MutationObserver(function () { postWarmLocale(); });
      try { o3.observe(doc.documentElement, { attributes: true, attributeFilter: ['lang'] }); } catch (e) {}
    }
  }

  // Build 110 (F): warm the app's chosen language in the wrapper, so
  // the first tap skips the slow locale/model/format checks. The
  // wrapper dedups (a locale already warmed is skipped), so posting
  // on every language change is cheap. No-op in a browser (no bridge).
  function postWarmLocale() { nativePost({ action: 'warmLocale', locale: lang() }); }
  // Dec 10 fast start (option A): warm the phone's voice list at
  // launch too, so the first spoken line does not wait for voices to
  // load. Cheap no-op where speechSynthesis is absent.
  function warmVoices() { try { if (root.speechSynthesis && root.speechSynthesis.getVoices) root.speechSynthesis.getVoices(); } catch (e) {} }

  function bind() {
    wrapAI();
    bindSettings();
    bindActivity();   // any tap / key counts as use for the 20-second screen rule
    postWarmLocale();   // build 110 (F): warm the app's language before the first tap
    warmVoices();   // Dec 10 fast start (option A): warm the voice list before the first tap
    // Job 6: an invite link (?share=<code>&name=<name>) joins this phone
    // to the family shared list; a phone already on a shared list pulls
    // the latest items quietly. The join itself is spoken once, at
    // mic-live (micLive, next to the welcome-back line).
    try { var SH = root.BAIN_SHARE; if (SH && SH.joinFromUrl) SH.joinFromUrl(root.location.search || ''); } catch (e) {}
    try { var BW = root.BAIN_BUYWALK; if (BW && BW.syncSharedQuiet) BW.syncSharedQuiet(); } catch (e) {}
    // Build 111: NO auto-listen fallback any more. The logo screen waits
    // for a tap, and nothing listens — not even the wake word — until the
    // person taps once. A turn ending posts wakeStart itself (stop()), so
    // "Hey AIN Shop" works from the first turn on.
  }

  // The wrapper calls these when its own listener answers — the page
  // must define them, or the answers have nowhere to go (nothing defined
  // them before, which is why the bridge was never usable).
  root.BAIN_NATIVE_LISTEN = {
    onResult: function (r) { nativeResult(r); },
    onError: function (e) { nativeError(e); },
    onDiagnostic: function (d) { nativeDiagnostic(d); },
    // Build 115: native system-line life (greeting / nudge / handover).
    onSpeech: function (e) { nativeSpeechEvent(e); },
    // Dec 12: native finalized on silence endpoint — restart listening
    // for the next turn at once. No re-greeting (listenSaid stands),
    // no beep churn ('ai-on' stays on), watchdog re-armed.
    onEnded: function () {
      if (!session || session.stopping || session.mode !== 'native') return;
      // Build 117 echo guard: if she is speaking (the answer, the
      // repeat-back question), the restart waits until she finishes
      // + ~300 ms — restarting into her own voice is what made her
      // answer herself. Quiet: restart at once, as before.
      if (speakingNow()) { scheduleRelisten(); return; }
      session.micLive = false;
      session.heardAny = false;
      session.nudged = false;
      specReset();   // build 116: next turn, fresh speculation
      nativePost({ action: 'start', locale: lang() });
      armWatchdog();
    },
    // Testing only: say which listener is running, on screen — but
    // only when the app was opened for testing (DIAG). speech-analyzer
    // means the new one started, speech-recognizer means it fell back
    // to the old one (the speech model is not on the phone). If nothing
    // ever shows here on a test build, the start message never reached
    // the wrapper. Regular users only ever see plain 'Listening…'.
    // Build 110: the mic-live moment — the beep, the label and the
    // timers wait for this. An auto-listen start stays silent: its
    // silenceNextBeep() is swallowed here, when 'ai-on' is added.
    // A stale onStarted after the session ended does nothing.
    onStarted: function (e) { if (!session || session.mode !== 'native') return; micLive(e && e.engine ? e.engine : 'phone'); },
    onStopped: function () { nativeStopped(); },
    onStatus: function () { return session ? { mode: session.mode, active: true } : { active: false }; },
    // Dec 7: the wrapper heard the wake word ("Hey AIN Shop", or the
    // word the person set): start a normal listening turn, no tap
    // needed. The turn's own start stands the wake listener down again.
    onWakeWord: function () { if (!session) startChosen(); },   // test 128: the chosen voice, never forced cheaper
    // Dec 7: the wrapper saved a new wake word — say it back out loud.
    onWakeWordSet: function (e) {
      var w = e && e.word ? String(e.word) : '';
      speakSystem(w ? 'Your wake word is now ' + w + '.' : 'I didn\'t catch the new wake word.');
    },
    // Dec 7: the site finished loading and speech permission is
    // settled — start listening on our own, silently. No beep at
    // opening (silenceNext): the first beep is skipped and the voice
    // itself says the app is listening when the person speaks.
    // Build 111: the wrapper no longer posts this — the logo screen
    // waits for a tap (onSplashTap below). Kept for an older wrapper
    // and for the tests; a second call still never starts twice.
    onAutoListen: function () {
      if (session || autoStarted) return;
      autoStarted = true;
      silenceNextBeep();
      start();
    },
    // Build 111: the person tapped anywhere on the logo screen — start
    // listening right away, WITH the beep when the mic goes live (no
    // silenceNextBeep here: a tap is the person's own gesture, so they
    // must hear the beep that says the mic is truly live).
    // Build 130: the native start screen stays until this tap (no
    // timer), and the page's own start screen (home.js) goes with it.
    // Never silence after the tap: if nothing at all has been spoken
    // TAP_WATCHDOG_MS later (the live call stuck, the phone voice
    // swallowed), a plain spoken line says she is there, and the
    // cheaper turn path starts listening if nothing else is.
    onSplashTap: function () {
      try { var SP = root.BAIN_SPLASH; if (SP && SP.hide) SP.hide(); } catch (eSP) {}
      if (session || autoStarted) return;
      autoStarted = true;
      var t0 = Date.now();
      try { startChosen(); } catch (eSC) {}   // test 128: the chosen voice (Better = the live call), never forced cheaper
      armTapWatchdog(t0);
    }
  };

  var api = { on: on, setOn: setOn, supported: supported, idleMs: idleMs, handleTurn: handleTurn,
    start: start, stop: stop, active: sessionOn, _bind: bind, _wrapAI: wrapAI,
    startWithLine: startWithLine, _micFell: micFell, _pendingFirstLine: function () { return pendingFirstLine; },   // test 134
    _srBlocked: function () { return srBlocked; },
    _webDead: function () { return webDead; },
    _nativeDead: function () { return nativeDead; },
    _lastNativeError: function () { return lastNativeError; },
    _lastDiag: function () { return lastDiag; },
    _speakSystem: speakSystem,
    // test 136 (4A): speaking = the line is REALLY sounding (the wrapper said started); pending = sent, not started yet
    _nativeSpeech: function () { return { speaking: nativeSpeech.speaking && nativeSpeech.started, pending: nativeSpeech.speaking && !nativeSpeech.started, started: nativeSpeech.started, text: nativeSpeech.text, id: nativeSpeech.id }; },
    _nativeDiagnostic: nativeDiagnostic,
    _watchdogMs: WATCHDOG_MS,
    _tapWatchdogMs: TAP_WATCHDOG_MS, _tapFallbackLine: TAP_FALLBACK_LINE, _tapWaitLine: TAP_WAIT_LINE,
    _nudgeMs: NUDGE_MS,
    _listenLine: listenLine, _nudgeLine: nudgeLine, _isSysLine: isSysLine,
    _expectingName: expectingName, _answerName: answerName, _handleNameAnswer: handleNameAnswer,
    _isEchoOf: isEchoOf, _echoVerdict: echoVerdict, _answerTo: answerTo, _turnBody: turnBody, _pendingStoreChoice: function () { return pendingStoreChoice; }, _cancelSpeech: cancelSpeech, _speakingNow: speakingNow, _bargeIn: bargeIn, _bargeInGreeting: bargeInGreeting,
    _restart: restart,
    _specCleanQuery: specCleanQuery, _specContentWords: specContentWords, _specStablePrefix: specStablePrefix,
    _specMatch: specMatch, _specNotePartial: specNotePartial,
    _specHintFor: specHintFor, _specReset: specReset,
    _specState: function () { return { attempts: spec.attempts, outcome: spec.outcome, stableQuery: spec.stableQuery, result: spec.result, capUsed: spec.capUsed }; },
    _specDebounceMs: SPEC_DEBOUNCE_MS, _turnCapMs: TURN_CAP_MS,
    _pendingClarify: function () { return currentClarify(); },
    _clarifyOptionsLine: clarifyOptionsLine,
    speak: speak, startFeedback: feedbackStart, askServer: postTurn,
    _feedbackTrigger: feedbackTrigger, _feedbackHandle: feedbackHandle,
    _emailAddressCommand: emailAddressCommand, _feedbackEmail: FEEDBACK_EMAIL,
    _pendingFeedback: function () { return pendingFeedback; },
    _huntStart: huntStart, _huntPartial: huntPartial, _huntStop: huntStop,
    _huntState: function () { return { active: hunt.active, timers: hunt.timers.length, partial: !!hunt.partial }; },
    _needsRepeatBack: needsRepeatBack, _repeatLine: repeatLine, _needsRepeatBackLive: needsRepeatBackLive,   // test 137
    _resolveRepeatAnswer: resolveRepeatAnswer, _singleWordAsk: singleWordAsk, _openAskLine: openAskLine,   // test 136
    _pendingName: function () { return session ? session.pendingName || null : null; },
    _resultsSpeech: resultsSpeech, _speakChecked: speakChecked, _setCard: setCard,
    _userMidSentence: userMidSentence, _noteUserSpeech: noteUserSpeech,
    _heldFinal: function () { return heldFinal; },
    _speechQueue: function () { return speechQueue.slice(); },
    _pendingRepeat: function () { return pendingRepeat; },
    _isEchoFinal: isEchoFinal, _completeness: completeness,
    _setPendingClarify: setPendingClarify,
    _resolveClarify: resolveClarifyAnswer,
    _fragmentAsk: fragmentAsk, _wiFragment: wiFragment,
    _wakeWordCommand: wakeWordCommand, _correctionText: correctionText,
    _turnSeq: function () { return turnSeq; }, _cancelInFlightTurn: cancelInFlightTurn,
    _armAfterAnswerPrompt: armAfterAnswerPrompt, _clearAfterAnswerPrompt: clearAfterAnswerPrompt,
    _awakeHold: awakeHold, _awakePoke: awakePoke, _pokeUse: pokeUse,
    // Dec 20, 2026 echo guard test hooks
    _isFragmentOf: isFragmentOf, _wordSim: wordSim, _noteSpoken: noteSpoken, _noteUtterPartial: noteUtterPartial, _closeUtter: closeUtter,
    _startedOnHerVoice: startedOnHerVoice, _handleFinal: handleFinal,
    // free order items 5-6 (Dec 23) test hooks
    _finalWithHearing: finalWithHearing, _altsOf: altsOf, _resolveRepeat: resolveRepeatAnswer,
    // Build 128: bare-yes test hooks
    _ackOnly: ackOnly, _greetOnly: greetOnly, _openYesNo: openYesNo, _isYesNoQuestion: isYesNoQuestion, _askWhatLine: ASK_WHAT_LINE, _smallReply: smallReply, startChosen: startChosen,
    _resetAckAsk: function () { lastAckAskAt = 0; lastQAnsweredAt = 0; },
    _setSession: function (s) { session = s; }, _setLastSpeechEndedAt: function (t) { lastSpeechEndedAt = t; },
    _clearSpoken: function () { recentSpoken.length = 0; utter = { startAt: 0, lastAt: 0, onHer: false, tight: false }; lastUtter = null; lastSpeechEndedAt = 0; },
    _shiftSpokenTimes: function (ms) { recentSpoken.forEach(function (l) { l.at -= ms; }); if (lastSpeechEndedAt) lastSpeechEndedAt -= ms; if (lastUtter) lastUtter.endAt -= ms; if (utter.startAt) { utter.startAt -= ms; utter.lastAt -= ms; } } };
  root.BAIN_TURNTALK = api;
  // The same echo matcher for the live call (ai.js selfEcho): one rule,
  // both voice paths.
  root.BAIN_ECHO = { isFragmentOf: isFragmentOf, wordSim: wordSim, echoVerdict: echoVerdict, answerTo: answerTo, ECHO_TAIL_MS: ECHO_TAIL_MS };   // test 139 (R1): the live call uses the same verdict
  if (typeof module !== 'undefined' && module.exports) module.exports = api;

  if (typeof root.document !== 'undefined') {
    if (root.document.readyState === 'loading') root.document.addEventListener('DOMContentLoaded', bind);
    else bind();
  }
})(typeof window !== 'undefined' ? window : globalThis);
