/* AIN Shop — what he hears and feels for each event (apply-five item 5, Dec 22, 2026).
   Nati: "the high beep is not the same as the low, and I want to know I actually got it".
   One place maps each event to its own sound + feel, so no two events feel alike:
     listen_start  A  HIGH beep (short, glides up)       + one short strong pulse
     listen_stop   B  LOW beep (long, soft, glides down)  + one long soft buzz
     picked        C  soft two-note "got it"              + quick double tap
                      (item picked, added to the list / cart, buy read-back confirmed)
     error         D  (no tone — she says it)             + three short
     results       E  (no tone — she reads them)          + long then short
   Sounds follow the "Listening beeps" setting (beeps.js), feel follows "Vibration"
   (voiceprefs.js) — off means silent / no buzz. Only real events call fire(): nothing
   here listens to the microphone, so her own voice or an echo can never set one off.
   In the live call the "got it" tone is left out (its microphone could hear it) —
   the double tap still comes. Vibration patterns: voiceprefs.js BUZZ (Android: Haptics.kt). */
(function (root) {
  'use strict';
  var KINDS = ['listen_start', 'listen_stop', 'picked', 'error', 'results'];
  var TONE = { listen_start: 'high', listen_stop: 'low', picked: 'confirm', error: null, results: null };
  var FEEL = { listen_start: 'start', listen_stop: 'stop', picked: 'picked', error: 'error', results: 'results' };
  var DEDUP_MS = 700;   // one event, one cue (list add + its confirmation are the same "got it")
  var last = {};
  var log = [];   // what fired (tests / diagnostics)

  function now() { return Date.now(); }
  function B() { return root.BAIN_BEEPS || null; }
  function V() { return root.BAIN_VOICEPREFS || null; }
  function liveCall() { try { return !!(root.BAIN_AI && root.BAIN_AI.active && root.BAIN_AI.active()); } catch (e) { return false; } }

  // -> { tone, feel } that actually happened (false = nothing, e.g. settings off)
  function fire(kind) {
    if (KINDS.indexOf(kind) < 0) return null;
    var t = now();
    if (last[kind] && t - last[kind] < DEDUP_MS) return null;
    last[kind] = t;
    var b = B(), v = V(), tone = false, feel = false;
    if (kind === 'listen_start' && b) { tone = !!b.playHigh(); feel = !!(v && v.haptics && v.haptics()); }   // playHigh sends the A buzz itself
    else if (kind === 'listen_stop' && b) { tone = !!b.playLow(); feel = !!(v && v.haptics && v.haptics()); }
    else {
      if (TONE[kind] === 'confirm' && b && b.playConfirm && !liveCall()) tone = !!b.playConfirm();
      if (v && v.buzz) feel = !!v.buzz(FEEL[kind]);
    }
    log.push({ kind: kind, tone: tone, feel: feel, at: t });
    if (log.length > 50) log.shift();
    return { tone: tone, feel: feel };
  }
  function breathPulse() { try { var v = V(); return !!(v && v.buzz && v.buzz('breath')); } catch (e) { return false; } }

  var api = { fire: fire, breathPulse: breathPulse, KINDS: KINDS, TONE: TONE, FEEL: FEEL, DEDUP_MS: DEDUP_MS,
    log: function () { return log.slice(); }, _reset: function () { last = {}; log.length = 0; } };
  root.BAIN_CUES = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
