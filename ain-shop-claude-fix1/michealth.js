/* AIN Shop — microphone health in the live call (Dec 25, 2026, test 134).
   Nati's Dec 25 12:22 PM TestFlight video: the card said "Listening", the caption
   sat on "You can say skip…", no word ever reached the server, and "I'm here"
   repeated every ~10 s. The microphone was delivering silence (iOS had muted the
   capture), and nothing in the app checked it — so "Listening" was a lie and the
   presence line looped.

   ONE rule for every platform (web/iPhone ai.js, Android LiveCall.kt via
   rules/MicHealth.kt — parity fixtures parity/michealth.json):
   - Only time when he is EXPECTED to speak counts (the call is on, she is not
     speaking or answering, no search running, no phone-call pause).
   - Hard evidence the mic is dead: the track ended, the track is muted by the
     system, or the track is switched off — or the input level is digital silence
     (<= SILENT_LEVEL; a working microphone always carries some room noise).
   - Any sign of life clears it: he was heard (speech started / words came) or the
     level is above SILENT_LEVEL.
   - DEAD_MS of dead listening -> 'restart' (once: fresh microphone / ask again).
     Still dead RECHECK_MS after that -> 'fallback' (the phone's own listener;
     the caller says so plainly by voice). Nothing more after the fallback.
   - Level unknown (the browser gives no level): only when NOTHING at all was ever
     heard in this call, BLIND_MS of listening -> 'restart', then BLIND_RECHECK_MS
     -> 'fallback'. A quiet person with a working mic (level known) never trips it.
   Test 136 (Nati's Dec 27 videos 1 + 4: the mic died while she was speaking
   and nothing counted it): a track the SYSTEM muted or ended is hard evidence
   whoever is talking, so it counts as dead even while she speaks or a search
   runs (x.listening false). Only the soft signal — no sound level — is
   skipped while she talks (her own voice / echo cancelling can make it read
   low). x.hold (a phone-call pause, the page hidden) still stops ALL counting:
   the app itself may have closed the mic then. A switched-off track
   (enabled false) is the app's own choice and is never counted while she talks.
   status: 'ok' | 'suspect' (dead < SHOW_MS) | 'dead' (show it: never "Listening")
           | 'restarting' | 'fallback'.
   window.BAIN_MICHEALTH (module.exports in node). */
(function (root) {
  'use strict';
  var SILENT_LEVEL = 0.00002;   // linear 0..1 (RMS); at or below = digital silence: under one 16-bit step (1/32768 = 0.0000305), so any live mic's noise floor is above it
  var DEAD_MS = 10000;          // dead while he is expected to speak -> restart the mic once
  var RECHECK_MS = 6000;        // still dead after the restart -> the phone's listener
  var BLIND_MS = 20000;         // no level at all and nothing ever heard -> restart once
  var BLIND_RECHECK_MS = 10000; // ...still nothing -> the phone's listener
  var SHOW_MS = 3000;           // dead this long -> the card says so (never "Listening")
  var MAX_DT = 3000;            // a stalled timer never counts as more than this

  function create() { return { deadMs: 0, blindMs: 0, restarts: 0, fellBack: false, heardEver: false, lastT: 0, restarting: false, reason: '' }; }

  function num(x) { return typeof x === 'number' && isFinite(x) ? x : null; }

  // One sample. x = { t, listening, hold, heard, muted, ended, enabled, level }
  // (level null/undefined = unknown). Returns { status, action, reason }.
  function step(s, x) {
    x = x || {};
    var t = num(x.t) || 0;
    var dt = s.lastT ? Math.max(0, Math.min(MAX_DT, t - s.lastT)) : 0;
    s.lastT = t;
    if (s.fellBack) return { status: 'fallback', action: null, reason: s.reason };
    if (x.heard) { s.heardEver = true; s.deadMs = 0; s.blindMs = 0; s.restarting = false; s.reason = ''; }
    // test 136: while she talks only a system-muted / ended track counts (hard evidence); a hold counts nothing
    var sysHard = x.ended === true ? 'ended' : x.muted === true ? 'muted' : '';
    if (!x.listening && (x.hold || !sysHard)) return { status: s.restarting ? 'restarting' : (s.deadMs >= SHOW_MS ? 'dead' : 'ok'), action: null, reason: s.reason };
    var level = num(x.level);
    var hard = x.ended === true ? 'ended' : x.muted === true ? 'muted' : x.enabled === false ? 'disabled' : '';
    if (!x.listening) hard = sysHard;
    var silent = !hard && level !== null && level <= SILENT_LEVEL;
    var alive = !hard && level !== null && level > SILENT_LEVEL;
    if (alive) { s.deadMs = 0; s.blindMs = 0; s.restarting = false; s.reason = ''; return { status: 'ok', action: null, reason: '' }; }
    if (hard || silent) { s.deadMs += dt; s.reason = hard || 'silent'; }
    else if (!s.heardEver) { s.blindMs += dt; s.reason = s.reason || 'blind'; }
    var deadLimit = s.restarts ? RECHECK_MS : DEAD_MS;
    var blindLimit = s.restarts ? BLIND_RECHECK_MS : BLIND_MS;
    if (s.deadMs >= deadLimit || s.blindMs >= blindLimit) {
      var why = s.deadMs >= deadLimit ? s.reason : 'blind';
      if (s.restarts < 1) {
        s.restarts = 1; s.deadMs = 0; s.blindMs = 0; s.restarting = true; s.reason = why;
        return { status: 'restarting', action: 'restart', reason: why };
      }
      s.fellBack = true; s.restarting = false; s.reason = why;
      return { status: 'fallback', action: 'fallback', reason: why };
    }
    if (s.restarting) return { status: 'restarting', action: null, reason: s.reason };
    if ((hard || silent) && s.deadMs >= SHOW_MS) return { status: 'dead', action: null, reason: s.reason };
    if (hard || silent) return { status: 'suspect', action: null, reason: s.reason };
    return { status: 'ok', action: null, reason: s.reason };
  }

  // Test 136 (Swift option 1B): the iPhone wrapper watches WKWebView's own
  // microphoneCaptureState and tells the page the moment iOS stops capturing.
  // That is the hardest evidence there is: the ONE restart happens now
  // (~1 s after the report, the caller debounces), not after DEAD_MS. After
  // the restart the normal rule decides (still dead RECHECK_MS later ->
  // fallback). A second report after the restart changes nothing here.
  function nativeStopped(s, reason) {
    if (s.fellBack || s.restarts >= 1) return { status: s.fellBack ? 'fallback' : (s.restarting ? 'restarting' : 'ok'), action: null, reason: s.reason };
    s.restarts = 1; s.deadMs = 0; s.blindMs = 0; s.restarting = true; s.reason = reason || 'native';
    return { status: 'restarting', action: 'restart', reason: s.reason };
  }

  // The microphone's level from a WebRTC stats list (pc.getStats() values):
  // the 'media-source' audio report. With totalAudioEnergy + totalSamplesDuration
  // and a previous reading, the RMS over the interval; else audioLevel; else null.
  // prev is updated in place ({ e, d }). No AudioContext (the v22 iPhone static
  // came from a second sound context), so this is safe on every phone.
  function levelFromStats(reports, prev) {
    var src = null;
    (reports || []).forEach(function (r) { if (r && r.type === 'media-source' && (r.kind === 'audio' || r.kind === undefined) && !src) src = r; });
    if (!src) return null;
    var e = num(src.totalAudioEnergy), d = num(src.totalSamplesDuration);
    if (e !== null && d !== null && prev) {
      var had = prev.d != null && d > prev.d;
      var out = had ? Math.sqrt(Math.max(0, (e - prev.e) / (d - prev.d))) : null;
      prev.e = e; prev.d = d;
      if (out !== null) return out;
    }
    var a = num(src.audioLevel);
    return a;
  }

  // Lines (English + Hebrew; other languages fall back to English, like voicemode.js).
  var LINES = {
    en: {
      card: 'Microphone not hearing… tap to end',
      restarting: 'Restarting the microphone… tap to end',
      caption: 'The microphone is not picking up any sound. Restarting it…',
      fallback: "I can't hear you through the microphone on this call, so I'm switching to the phone's own listener. Tell me what you're looking for.",
      denied: "I can't use the microphone. Please allow it for AIN Shop in your phone's settings. For now I'll use the phone's own listener — tell me what you're looking for.",
      none: "I can't hear you through the microphone. Please check that the microphone is allowed for AIN Shop, then tap Talk to try again."
    },
    he: {
      card: 'המיקרופון לא שומע… הקישו לסיום',
      restarting: 'מפעילה מחדש את המיקרופון… הקישו לסיום',
      caption: 'המיקרופון לא קולט שום צליל. מפעילה אותו מחדש…',
      fallback: 'אני לא שומעת אותך דרך המיקרופון בשיחה הזאת, אז אני עוברת להאזנה של הטלפון עצמו. ספרו לי מה אתם מחפשים.',
      denied: 'אין לי גישה למיקרופון. אנא אשרו אותו ל־AIN Shop בהגדרות הטלפון. בינתיים אשתמש בהאזנה של הטלפון — ספרו לי מה אתם מחפשים.',
      none: 'אני לא שומעת אותך דרך המיקרופון. בדקו שהמיקרופון מאושר ל־AIN Shop, ואז הקישו על דברו כדי לנסות שוב.'
    }
  };
  function line(key, lang) { var l = String(lang || 'en').slice(0, 2) === 'he' ? 'he' : 'en'; return LINES[l][key] || LINES.en[key]; }

  var api = { SILENT_LEVEL: SILENT_LEVEL, DEAD_MS: DEAD_MS, RECHECK_MS: RECHECK_MS, BLIND_MS: BLIND_MS, BLIND_RECHECK_MS: BLIND_RECHECK_MS, SHOW_MS: SHOW_MS, MAX_DT: MAX_DT,
    create: create, step: step, nativeStopped: nativeStopped, levelFromStats: levelFromStats, line: line, LINES: LINES };
  root.BAIN_MICHEALTH = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
