/* AIN Shop — don't pay for silence + per-user cost ceilings (TEST COPY ONLY, 2026-12-03).
   Research report: ain-shop-cheaper-best-ai-20261203-0410, sections 5.1 and 5.4.
   - 5.1 "Don't pay for silence": on-device voice-activity cutoff so silence is
     never sent to a paid model; do not re-send audio history every turn.
   - 5.4 "Hard cost ceilings per user": a per-user daily search cap and spend
     budget, enforced BEFORE any AI call, with a graceful spoken fallback.

   WHAT THIS MODULE DOES (all in the test copy, nothing live):
     1. Voice-activity cutoff (createVoiceStop): an energy/level threshold with
        a grace period. Only audio from the first speech frame to the end of
        the turn is ever sent. Leading silence is never sent; pauses INSIDE
        speech are kept (they are part of the utterance); the final silence
        run that ends the turn is kept as a grace tail, never trimmed away.
     2. NEVER CUT OFF A REAL SPEAKER (the safety rule, enforced by design):
        - Hysteresis: the threshold to START speech is higher than the
          threshold to KEEP going, so a speaker who dips quiet mid-sentence
          is not cut off.
        - Adaptive floor: the room-noise floor follows quiet moments, so a
          quiet voice in a quiet room still counts (level above the floor
          matters, not absolute loudness alone).
        - Minimum speech: a turn can only end after at least minSpeechMs of
          speech was heard, so a cough or a door slam before the real words
          cannot end the turn.
        - Grace period: the turn ends only after silenceMs of CONTINUOUS
          silence. One quiet frame never ends anything.
        - Nothing is ever deleted: feed() keeps every frame from the first
          speech frame onward. The module only MARKS where the turn ends;
          it never discards audio that contains speech.
     3. No audio history re-sent (createTurnContext): each turn carries
        forward only a short TEXT summary (<= 200 chars). Raw audio, audio
        tokens and audio history are dropped at the end of every turn and
        assertNoAudioHistory() proves a payload carries none of them.
     4. Per-user cost ceilings (createCostCeiling): a daily search cap
        (default 60, the same as the existing daily limit in ai.js) and a
        daily spend cap in cents (default 1080 = 60 x 18c, the ~$0.18 live
        search in the report). check()/authorize() run BEFORE any AI call;
        guardCall() refuses without ever invoking the call when the ceiling
        is hit. gatewayPolicy() returns the AI Gateway rate-limit shape to
        apply server-side — the hard enforcement lives in the gateway, not
        in this client-side pre-check (a client counter alone can be
        bypassed, so it is a tripwire, not the wall).

   No sign-ups, no API keys, no payments, no network calls. Pure functions
   + small in-memory state. UMD IIFE, window.BAIN_VOICESTOP, like
   site/streamspeech.js. Not wired in yet — the parent wires it into
   app.js / ai.js. */
(function (root) {
  'use strict';

  function isFn(f) { return typeof f === 'function'; }
  function isNum(n) { return typeof n === 'number' && isFinite(n); }

  /* ---------------- 1. Voice-activity cutoff ---------------- */
  var DEFAULT_SILENCE_MS = 500;   // continuous silence before a turn ends
  var DEFAULT_MIN_SPEECH_MS = 300; // speech that must be heard before a turn CAN end
  var DEFAULT_ABSOLUTE_DB = -60;  // quietest level that can ever count as speech
  var DEFAULT_SNR_DB = 8;         // speech must stand this far above the room floor to START
  var DEFAULT_KEEP_SNR_DB = 3;    // ...and this far above it to KEEP going (hysteresis)
  var FRAME_MS = 20;              // assumed frame hop when no timestamps are given

  // RMS level of raw samples (Float32Array / Array of -1..1) in dBFS.
  // Digital silence (all zeros) returns -120, never -Infinity.
  function rmsDb(samples) {
    if (!samples || !samples.length) return -120;
    var sum = 0, i;
    for (i = 0; i < samples.length; i++) { var s = +samples[i] || 0; sum += s * s; }
    var rms = Math.sqrt(sum / samples.length);
    if (rms <= 0) return -120;
    return Math.max(-120, 20 * Math.log10(rms));
  }

  // Stateful cutoff. opts: silenceMs, minSpeechMs, absoluteDb, snrDb,
  // keepSnrDb, floorDb (starting room floor). Feed one level per frame:
  // feed(db, tMs) where db is dBFS and tMs is a millisecond timestamp
  // (defaults to +20 ms per frame when omitted). Returns
  // { state, event, speechMs, silenceMs } where state is
  // 'idle' | 'speech' | 'ended' and event is null | 'speech-started' |
  // 'speech-ended'. After 'ended', further frames are ignored.
  function createVoiceStop(opts) {
    opts = opts || {};
    var silenceMs = isNum(opts.silenceMs) && opts.silenceMs >= 0 ? opts.silenceMs : DEFAULT_SILENCE_MS;
    var minSpeechMs = isNum(opts.minSpeechMs) && opts.minSpeechMs >= 0 ? opts.minSpeechMs : DEFAULT_MIN_SPEECH_MS;
    var absoluteDb = isNum(opts.absoluteDb) ? opts.absoluteDb : DEFAULT_ABSOLUTE_DB;
    var snrDb = isNum(opts.snrDb) ? opts.snrDb : DEFAULT_SNR_DB;
    var keepSnrDb = isNum(opts.keepSnrDb) ? opts.keepSnrDb : DEFAULT_KEEP_SNR_DB;
    var floor = isNum(opts.floorDb) ? opts.floorDb : -60;

    var state = 'idle';           // idle -> speech -> ended
    var started = false;          // any speech frame seen yet
    var lastT = null;
    var speechMs = 0, silenceRunMs = 0, totalMs = 0;
    var kept = [];                // frames from the first speech frame onward (NEVER trimmed)
    var droppedLeadingMs = 0;     // silence before the first speech frame (never sent)
    var firstFedT = null;

    function startThreshold() { return Math.max(absoluteDb, floor + snrDb); }
    function keepThreshold() { return Math.max(absoluteDb - 5, floor + keepSnrDb); }
    function threshold() { return started ? keepThreshold() : startThreshold(); }

    function feed(db, t) {
      if (state === 'ended') return { state: state, event: null, speechMs: speechMs, silenceMs: silenceRunMs };
      if (!isNum(db)) return { state: state, event: null, speechMs: speechMs, silenceMs: silenceRunMs };
      var now = isNum(t) ? t : (lastT == null ? 0 : lastT + FRAME_MS);
      var dt = lastT == null ? FRAME_MS : Math.max(0, Math.min(500, now - lastT));
      lastT = now;
      if (firstFedT == null) firstFedT = now;
      totalMs += dt;

      var isSpeech = db >= threshold();
      var event = null;
      if (isSpeech) {
        if (!started) { started = true; state = 'speech'; event = 'speech-started'; droppedLeadingMs = now - firstFedT; }
        speechMs += dt;
        silenceRunMs = 0;
        kept.push({ db: db, t: now });
      } else {
        // Silence frame: the room floor follows quiet moments down fast
        // and creeps up slowly, so steady noise is learned, not counted.
        if (db < floor) floor = floor + (db - floor) * 0.3;
        else floor = Math.min(floor + 0.02, db);
        if (started) {
          silenceRunMs += dt;
          kept.push({ db: db, t: now }); // grace tail: kept, never trimmed
          if (silenceRunMs >= silenceMs && speechMs >= minSpeechMs) {
            state = 'ended';
            event = 'speech-ended';
          }
        }
        // Silence before any speech is simply not kept (never sent).
      }
      return { state: state, event: event, speechMs: speechMs, silenceMs: silenceRunMs };
    }

    function result() {
      var sentMs = 0;
      if (kept.length) sentMs = (kept[kept.length - 1].t - kept[0].t) + FRAME_MS;
      return {
        ended: state === 'ended',
        state: state,
        speechMs: speechMs,
        // Audio that would be sent: every kept frame, speech + pauses +
        // grace tail. Audio NOT sent: only the leading silence.
        audioToSend: kept.slice(),
        sentMs: sentMs,
        droppedLeadingMs: droppedLeadingMs,
        silenceSavedMs: Math.max(0, totalMs - sentMs),
        totalMs: totalMs,
        floorDb: Math.round(floor * 10) / 10
      };
    }

    function reset() {
      state = 'idle'; started = false; lastT = null;
      speechMs = 0; silenceRunMs = 0; totalMs = 0;
      kept = []; droppedLeadingMs = 0; firstFedT = null;
      floor = isNum(opts.floorDb) ? opts.floorDb : -60;
    }

    return {
      feed: feed, result: result, reset: reset,
      isSpeech: function (db) { return isNum(db) && db >= threshold(); },
      state: function () { return state; },
      thresholds: function () { return { start: startThreshold(), keep: keepThreshold(), floor: floor }; }
    };
  }

  // Pure helper: given an array of {db, t} frames, return the span that
  // would be sent — from the first frame at/above the threshold to the
  // last speech frame plus a grace tail of graceMs. Leading silence is
  // dropped; trailing silence beyond the grace tail is dropped; speech
  // and pauses between words are always kept. Uses a fixed threshold
  // (absoluteDb) — the stateful createVoiceStop above adds the adaptive
  // floor and hysteresis. Returns { send, droppedLeading, droppedTrailing,
  // speechFound, speechMs }.
  function trimSilence(frames, opts) {
    opts = opts || {};
    var threshold = isNum(opts.thresholdDb) ? opts.thresholdDb : DEFAULT_ABSOLUTE_DB;
    var graceMs = isNum(opts.graceMs) && opts.graceMs >= 0 ? opts.graceMs : DEFAULT_SILENCE_MS;
    var list = Array.isArray(frames) ? frames : [];
    var firstSpeech = -1, lastSpeech = -1, speechMs = 0;
    for (var i = 0; i < list.length; i++) {
      var f = list[i];
      if (f && isNum(f.db) && f.db >= threshold) {
        if (firstSpeech < 0) firstSpeech = i;
        lastSpeech = i;
        speechMs += FRAME_MS;
      }
    }
    if (firstSpeech < 0) {
      return { send: [], droppedLeading: list.length, droppedTrailing: 0, speechFound: false, speechMs: 0 };
    }
    var endT = list[lastSpeech].t;
    var end = lastSpeech;
    for (var j = lastSpeech + 1; j < list.length; j++) {
      var fj = list[j];
      if (fj && isNum(fj.t) && isNum(endT) && (fj.t - endT) <= graceMs) end = j;
      else break;
    }
    return {
      send: list.slice(firstSpeech, end + 1),
      droppedLeading: firstSpeech,
      droppedTrailing: list.length - 1 - end,
      speechFound: true,
      speechMs: speechMs
    };
  }

  /* ---------------- 2. No audio history re-sent ---------------- */
  var AUDIO_KEYS = ['audio', 'audioHistory', 'audioTokens', 'rawAudio', 'audioBuffer', 'audioFrames'];
  // Deep check: true when obj (and anything nested in it) carries no
  // audio field at all. A payload that fails this must never be sent.
  function assertNoAudioHistory(obj) {
    var found = [];
    (function walk(v) {
      if (!v || typeof v !== 'object') return;
      Object.keys(v).forEach(function (k) {
        if (AUDIO_KEYS.indexOf(k) >= 0) found.push(k);
        else walk(v[k]);
      });
    })(obj);
    return { clean: found.length === 0, audioKeysFound: found };
  }
  // Pure: compress one finished turn into the short TEXT summary the next
  // turn may carry. Audio is never an input here — there is no audio
  // parameter to pass. Returns a string of at most maxChars characters.
  function summarizeTurn(transcript, outcome, maxChars) {
    var max = isNum(maxChars) && maxChars > 0 ? Math.floor(maxChars) : 200;
    var t = String(transcript == null ? '' : transcript).replace(/\s+/g, ' ').trim();
    var o = String(outcome == null ? '' : outcome).replace(/\s+/g, ' ').trim();
    var s = o ? (t ? t + ' -> ' + o : o) : t;
    return s.slice(0, max);
  }
  // Stateful per-conversation turn context. startTurn() opens a turn;
  // endTurn({transcript, outcome, audio, audioHistory, ...}) closes it —
  // any audio fields on the argument are DROPPED (droppedAudio:true
  // reports that they were present) and only the text summary survives.
  // payloadForNextTurn() returns { turn, summary } and nothing else.
  function createTurnContext(opts) {
    opts = opts || {};
    var maxChars = isNum(opts.maxSummaryChars) && opts.maxSummaryChars > 0 ? Math.floor(opts.maxSummaryChars) : 200;
    var turn = 0, summary = '';
    return {
      startTurn: function () { turn++; return { turn: turn }; },
      endTurn: function (done) {
        done = done || {};
        var dropped = AUDIO_KEYS.some(function (k) { return done[k] != null; });
        summary = summarizeTurn(done.transcript, done.outcome, maxChars);
        return { turn: turn, summary: summary, droppedAudio: dropped };
      },
      payloadForNextTurn: function () { return { turn: turn, summary: summary }; },
      summary: function () { return summary; },
      turn: function () { return turn; }
    };
  }

  /* ---------------- 3. Per-user cost ceilings ---------------- */
  var DEFAULT_MAX_SEARCHES_PER_DAY = 60;   // same as the existing daily limit in ai.js
  var DEFAULT_MAX_SPEND_CENTS_PER_DAY = 1080; // 60 searches x ~18c (report baseline)
  var DEFAULT_MAX_COST_CENTS_PER_SEARCH = 50; // one search must never be estimated above this
  var FALLBACK_LINE = "You've reached today's free searches — try again tomorrow.";

  function dayKey(nowMs) {
    try { return new Date(nowMs).toISOString().slice(0, 10); } // UTC day
    catch (e) { return 'unknown-day'; }
  }
  function cleanUserId(u) { return String(u == null ? '' : u).trim().slice(0, 120); }

  // opts: maxSearchesPerDay, maxSpendCentsPerDay, maxCostCentsPerSearch,
  // now (function returning ms). Usage is in-memory only and resets at
  // the UTC day boundary; the hard enforcement is the AI Gateway policy
  // (see gatewayPolicy), this is the pre-check that runs first.
  function createCostCeiling(opts) {
    opts = opts || {};
    var maxSearches = isNum(opts.maxSearchesPerDay) && opts.maxSearchesPerDay > 0 ? Math.floor(opts.maxSearchesPerDay) : DEFAULT_MAX_SEARCHES_PER_DAY;
    var maxSpend = isNum(opts.maxSpendCentsPerDay) && opts.maxSpendCentsPerDay > 0 ? opts.maxSpendCentsPerDay : DEFAULT_MAX_SPEND_CENTS_PER_DAY;
    var maxPerSearch = isNum(opts.maxCostCentsPerSearch) && opts.maxCostCentsPerSearch > 0 ? opts.maxCostCentsPerSearch : DEFAULT_MAX_COST_CENTS_PER_SEARCH;
    var nowFn = isFn(opts.now) ? opts.now : function () { return Date.now(); };
    var usage = {};       // userId -> { day, searches, spentCents, reservedCents }
    var reservations = {}; // id -> { userId, day, estimateCents }
    var nextResId = 1;

    function entry(userId) {
      var day = dayKey(nowFn());
      var e = usage[userId];
      if (!e || e.day !== day) { e = usage[userId] = { day: day, searches: 0, spentCents: 0, reservedCents: 0 }; }
      return e;
    }
    // The check. Runs BEFORE any AI call. Fails closed: a missing user,
    // a bad estimate, or any over-limit estimate is denied, never allowed.
    function check(userId, estimateCents) {
      var u = cleanUserId(userId);
      var base = { allowed: false, userId: u, remainingSearches: 0, remainingCents: 0 };
      if (!u) return Object.assign(base, { reason: 'no user id — refused' });
      if (!isNum(estimateCents) || estimateCents < 0) return Object.assign(base, { reason: 'bad cost estimate — refused' });
      if (estimateCents > maxPerSearch) return Object.assign(base, { reason: 'single search estimated above ' + maxPerSearch + 'c — refused' });
      var e = entry(u);
      var remainingSearches = Math.max(0, maxSearches - e.searches);
      var remainingCents = Math.max(0, maxSpend - e.spentCents - e.reservedCents);
      if (e.searches >= maxSearches) return Object.assign(base, { reason: 'daily search cap reached (' + maxSearches + '/day)', remainingSearches: 0, remainingCents: remainingCents });
      if (e.spentCents + e.reservedCents + estimateCents > maxSpend) return Object.assign(base, { reason: 'daily spend cap reached (' + maxSpend + 'c/day)', remainingSearches: remainingSearches, remainingCents: remainingCents });
      return { allowed: true, userId: u, reason: '', remainingSearches: remainingSearches, remainingCents: remainingCents };
    }
    // Reserve the estimate BEFORE the call, so two calls racing cannot
    // both pass the check and blow the cap together.
    function authorize(userId, estimateCents) {
      var c = check(userId, estimateCents);
      if (!c.allowed) return Object.assign(c, { reservationId: null });
      var u = cleanUserId(userId);
      var e = entry(u);
      e.reservedCents += estimateCents;
      var id = 'res-' + (nextResId++);
      reservations[id] = { userId: u, day: e.day, estimateCents: estimateCents };
      return Object.assign(c, { reservationId: id });
    }
    // Settle a reservation after the call: actual replaces the estimate.
    function commit(reservationId, actualCents) {
      var r = reservations[reservationId];
      if (!r) return { ok: false, error: 'unknown reservation' };
      delete reservations[reservationId];
      var e = entry(r.userId);
      e.reservedCents = Math.max(0, e.reservedCents - r.estimateCents);
      var actual = isNum(actualCents) && actualCents >= 0 ? actualCents : r.estimateCents;
      e.spentCents += actual;
      e.searches += 1;
      return { ok: true, searches: e.searches, spentCents: e.spentCents };
    }
    // Give a reservation back without spending it (call failed / aborted).
    function release(reservationId) {
      var r = reservations[reservationId];
      if (!r) return { ok: false, error: 'unknown reservation' };
      delete reservations[reservationId];
      var e = entry(r.userId);
      e.reservedCents = Math.max(0, e.reservedCents - r.estimateCents);
      return { ok: true };
    }
    // Direct accounting for calls made without authorize() (e.g. a call
    // the server already approved). Still counts against the same caps.
    function record(userId, actualCents) {
      var u = cleanUserId(userId);
      if (!u || !isNum(actualCents) || actualCents < 0) return { ok: false, error: 'bad user or cost' };
      var e = entry(u);
      e.spentCents += actualCents;
      e.searches += 1;
      return { ok: true, searches: e.searches, spentCents: e.spentCents };
    }
    function usageFor(userId) {
      var u = cleanUserId(userId);
      if (!u) return null;
      var e = entry(u);
      return { userId: u, day: e.day, searches: e.searches, spentCents: e.spentCents, reservedCents: e.reservedCents, remainingSearches: Math.max(0, maxSearches - e.searches), remainingCents: Math.max(0, maxSpend - e.spentCents - e.reservedCents) };
    }
    // The enforcement point: check first, call second, never the reverse.
    // Returns { allowed:false, called:false, reason } without invoking
    // callFn when the ceiling is hit; otherwise calls it, settles the
    // real cost (callFn may return a number of cents, or an object with
    // a costCents field), and returns { allowed:true, called:true, result,
    // actualCents }. A throwing callFn releases the reservation and the
    // error propagates.
    function guardCall(userId, estimateCents, callFn) {
      var auth = authorize(userId, estimateCents);
      if (!auth.allowed) return Promise.resolve({ allowed: false, called: false, reason: auth.reason, remainingSearches: auth.remainingSearches, remainingCents: auth.remainingCents });
      var p;
      try { p = Promise.resolve(callFn()); }
      catch (err) { release(auth.reservationId); return Promise.reject(err); }
      return p.then(function (res) {
        var actual = null;
        if (isNum(res)) actual = res;
        else if (res && isNum(res.costCents)) actual = res.costCents;
        var settled = commit(auth.reservationId, actual == null ? estimateCents : actual);
        return { allowed: true, called: true, result: res, actualCents: actual == null ? estimateCents : actual, usage: settled };
      }, function (err) { release(auth.reservationId); throw err; });
    }
    // What to say when the ceiling is hit (report 5.4 wording).
    function spokenFallback() { return FALLBACK_LINE; }
    // AI Gateway shape to apply server-side (pure config, no network):
    // the gateway is the hard wall; this module is the pre-check.
    function gatewayPolicy(userId) {
      return {
        gateway: 'cloudflare-ai-gateway',
        userId: cleanUserId(userId),
        rateLimit: { perUserPerDay: maxSearches, window: 'UTC day' },
        hardCeilingCentsPerDay: maxSpend,
        maxCostCentsPerSearch: maxPerSearch,
        note: 'Enforce in AI Gateway / the Worker, not only here: a client-side counter can be bypassed.'
      };
    }
    return {
      check: check, authorize: authorize, commit: commit, release: release,
      record: record, usage: usageFor, guardCall: guardCall,
      spokenFallback: spokenFallback, gatewayPolicy: gatewayPolicy,
      limits: function () { return { maxSearchesPerDay: maxSearches, maxSpendCentsPerDay: maxSpend, maxCostCentsPerSearch: maxPerSearch }; }
    };
  }

  root.BAIN_VOICESTOP = {
    // 1. voice-activity cutoff
    rmsDb: rmsDb, createVoiceStop: createVoiceStop, trimSilence: trimSilence,
    DEFAULT_SILENCE_MS: DEFAULT_SILENCE_MS,
    DEFAULT_MIN_SPEECH_MS: DEFAULT_MIN_SPEECH_MS,
    DEFAULT_ABSOLUTE_DB: DEFAULT_ABSOLUTE_DB,
    // 2. no audio history re-sent
    assertNoAudioHistory: assertNoAudioHistory,
    summarizeTurn: summarizeTurn, createTurnContext: createTurnContext,
    // 3. per-user cost ceilings
    createCostCeiling: createCostCeiling,
    DEFAULT_MAX_SEARCHES_PER_DAY: DEFAULT_MAX_SEARCHES_PER_DAY,
    DEFAULT_MAX_SPEND_CENTS_PER_DAY: DEFAULT_MAX_SPEND_CENTS_PER_DAY,
    FALLBACK_LINE: FALLBACK_LINE
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = root.BAIN_VOICESTOP;
})(typeof window !== 'undefined' ? window : globalThis);
