/* AIN Shop — barge-in rules (apply-five item 2, Dec 22, 2026).
   ONE place that decides whether the person talking over her should cut her off,
   for the Better live voice (ai.js) and the Cheaper turn voice (turntalk.js).
   Android runs the same rules (live/BargeIn.kt), checked against fixtures that
   ain-shop-shared/tools/make-parity-fixtures.mjs makes by running THIS file.

   The rules (advice file hidden_files/claude-search-bargein-advice-2026-12-22.md, part D):
   - The mic stays open while she speaks. Nothing here ever mutes it.
   - Voice detected over her (speech started): cut at once when it is a real nearby
     voice — the noise gate says "voice" for ~160 ms, or the line has echo cancelling
     that already removed her (headphones / full duplex). Room noise or a far voice:
     she keeps going. On the loudspeaker with no gate: wait for the first words.
   - First words over her (interim or final): her own words heard back (echo) never
     cut. "Stop" / "wait" / "next" / a number always cut. Two or more words with at
     least one word that is NOT in her current line = him with a new request: cut.
     Test 142: an ANSWER to her question that repeats her words (exactly one of her choices,
     or a yes / no she did not say), not started on her voice, also cuts (answersHer).
   - Cutting = cancel the answer, flush what is queued to play, truncate her turn to
     what was actually played, and listen at once (cutMessages).
   Pure: no DOM, no timers, no network. */
(function (root) {
  'use strict';

  var VOICED_MS = 160;      // real voice for this long over her = him (gate on)
  var RUN_MS = 90;          // ...with an unbroken run this long (a click or cough is shorter)
  var ONSET_ECHO_MS = 350;  // loudspeaker, no gate: "speech" starting this soon after her audio started is her own onset
  var TARGET_CUT_MS = 300;  // voice start -> her silence, the advice file's target

  var STOP_RE = /^(?:stop|stop it|stop talking|wait|wait wait|hold on|hang on|pause|quiet|be quiet|shh+|enough|that'?s enough|ok(?:ay)? stop|no stop|cancel|next|more|next one|go on|skip|back|previous|(?:buy |open |tell me about )?(?:number |item |the )?(?:\d+|one|two|three|four|five|six|seven|eight|nine|ten|first|second|third|fourth|fifth)(?: one)?)$/;
  var HUSH_RE = /^(?:stop|stop it|stop talking|wait|wait wait|hold on|hang on|pause|quiet|be quiet|shh+|enough|that'?s enough|ok(?:ay)? stop|no stop)$/;

  function norm(s) {
    return String(s == null ? '' : s).toLowerCase().replace(/[’‘`]/g, "'").replace(/[^\p{L}\p{N}\s']/gu, ' ').replace(/\s+/g, ' ').trim();
  }
  function words(s) { var n = norm(s); return n ? n.split(' ') : []; }
  // A heard word counts as one of her words when it is the same word or a
  // mis-heard form of it (speech-to-text drops endings: "checkin" for
  // "checking", "store" for "stores"): same first 4 letters, length within 3.
  function sameWord(a, b) {
    if (a === b) return true;
    if (a.length < 4 || b.length < 4) return false;
    return a.slice(0, 4) === b.slice(0, 4) && Math.abs(a.length - b.length) <= 3;
  }
  function inLine(w, rw) { for (var i = 0; i < rw.length; i++) if (sameWord(w, rw[i])) return true; return false; }
  // Same idea as turntalk.js isEchoOf: most words from her line, in her order.
  function isEchoOf(text, ref) {
    var ws = words(text), rw = words(ref);
    if (!ws.length || !rw.length) return false;
    var inHer = ws.filter(function (w) { return inLine(w, rw); }).length;
    if (inHer / ws.length < 0.6) return false;
    if (ws.length < 3) return inHer === ws.length;
    // her order: each heard pair should follow each other in her line
    var hit = 0;
    for (var j = 1; j < ws.length; j++) {
      for (var i = 1; i < rw.length; i++) if (sameWord(ws[j - 1], rw[i - 1]) && sameWord(ws[j], rw[i])) { hit++; break; }
    }
    return hit / (ws.length - 1) >= 0.5;
  }
  function isStopWord(text) { return STOP_RE.test(norm(text)); }
  function isHushWord(text) { return HUSH_RE.test(norm(text)); }
  // Words he said that are not (a mis-heard form of) her words; 3+ letters.
  function newWords(text, herText) {
    var rw = words(herText);
    return words(text).filter(function (w) { return w.length >= 3 && !inLine(w, rw); });
  }
  // Test 145 (voice replay rig, G2): at the END of a turn, a cough / door + "the" or "hmm" is not a new
  // request. freshWords = newWords minus filler sounds and glue words, so the noise-gate drop
  // (noisegate.js turnVerdict 'fresh') is not skipped by one filler word. onWords (cutting her) is unchanged.
  var TURN_FILL = { the: 1, and: 1, but: 1, hmm: 1, hmmm: 1, umm: 1, ummm: 1, uhh: 1, uhm: 1, huh: 1, err: 1, erm: 1, ahh: 1, ohh: 1, ooh: 1, ugh: 1, well: 1 };
  function freshWords(text, herText) { return newWords(text, herText).filter(function (w) { return !TURN_FILL[w]; }); }

  // Test 142 (Nati: talk-over stops her and listens; her own echo is ignored; a REAL answer that
  // repeats her words passes). Her line asks a question; what he says over her is a yes / no word
  // she did not say, or EXACTLY ONE of the choices she offered ("the red one" over "the red one or
  // the blue one?") — an answer, not her echo — when it did not start on her own voice (onsetTight
  // false). Same idea as turntalk.js answerTo (after she stops); this is the while-she-talks side.
  var YES_NO = { yes: 1, yeah: 1, yep: 1, yup: 1, ya: 1, ok: 1, okay: 1, sure: 1, no: 1, nope: 1, nah: 1, correct: 1, right: 1 };
  var FILL = { the: 1, just: 1, please: 1, one: 1, ones: 1, uh: 1, um: 1, oh: 1, well: 1, thanks: 1, thank: 1, you: 1, go: 1, with: 1, let: 1, lets: 1, do: 1, want: 1, take: 1, like: 1, a: 1, an: 1, i: 1 };
  function lastQuestion(herText) {
    var qs = String(herText == null ? '' : herText).match(/[^.?!]*\?/g);
    return qs && qs.length ? qs[qs.length - 1] : null;
  }
  function choicesOf(q) {
    if (!q) return null;
    var t = String(q).toLowerCase().replace(/\?\s*$/, '');
    if (!/\bor\b/.test(t)) return [];   // a yes / no question
    return t.split(/,|;|\bor\b/).map(words).filter(function (x) { return x.length; });
  }
  function runIn(rest, seg) {
    for (var i = 0; i + rest.length <= seg.length; i++) {
      var ok = true;
      for (var k = 0; k < rest.length; k++) if (!sameWord(rest[k], seg[i + k])) { ok = false; break; }
      if (ok) return true;
    }
    return false;
  }
  function answersHer(text, herText, onsetTight) {
    if (onsetTight !== false) return false;   // started on her voice (or unknown): could be her echo
    var q = lastQuestion(herText); var segs = choicesOf(q); if (!segs) return false;
    var hw = words(text); if (!hw.length || hw.length > 6) return false;
    var lw = words(q);
    var yn = hw.filter(function (w) { return YES_NO[w] && lw.indexOf(w) < 0; });
    var rest = hw.filter(function (w) { return !YES_NO[w] && !FILL[w]; });
    if (yn.length && !rest.length) return true;
    if (!rest.length || segs.length < 2) return false;
    var hits = segs.filter(function (sg) { return runIn(rest, sg); }).length;
    return hits === 1;
  }

  // Voice detected while she talks. s = { herSpeaking, msSinceHerStart, gate: null |
  // { verdict: 'voice'|'noise'|'far'|'unknown', voicedMs, runMs }, duplex: 'full'|'guarded' }
  // -> { action: 'cut' | 'keep' | 'wait' | 'none', why }
  function onSpeechStart(s) {
    s = s || {};
    if (!s.herSpeaking) return { action: 'none', why: 'she-is-quiet' };
    var g = s.gate;
    if (g && g.verdict && g.verdict !== 'unknown') {
      if (g.verdict === 'voice' && (g.voicedMs || 0) >= VOICED_MS && (g.runMs || 0) >= RUN_MS) return { action: 'cut', why: 'gate-voice' };
      if (g.verdict === 'noise' || g.verdict === 'far') return { action: 'keep', why: 'gate-' + g.verdict };
      return { action: 'wait', why: 'gate-short' };
    }
    // Test 137 (Nati: static / a noise burst must never cut her off mid-sentence):
    // a sound alone never cuts her, on any line — headphones included. His WORDS
    // decide (onWords: a stop word or a new request; her own words never), or
    // the noise gate's real-nearby-voice verdict above.
    if (s.duplex === 'full') return { action: 'wait', why: 'wait-for-words' };
    if ((s.msSinceHerStart || 0) < ONSET_ECHO_MS) return { action: 'wait', why: 'her-onset' };
    return { action: 'wait', why: 'loudspeaker-wait-for-words' };
  }

  // Words heard while she talks. s = { herSpeaking, text, herText, final }
  // -> { action: 'cut' | 'keep' | 'none', hush: bool (stop/wait: quiet and listen, no new request), why }
  function onWords(s) {
    s = s || {};
    if (!s.herSpeaking) return { action: 'none', hush: false, why: 'she-is-quiet' };
    var t = norm(s.text);
    if (!t) return { action: 'keep', hush: false, why: 'empty' };
    var ws = t.split(' ');
    if (isStopWord(t)) {
      // "stop" heard back from her own line ("say stop any time") is still her.
      // A stop word that is in her own line, heard the moment her voice was
      // sounding (onsetTight), is her line coming back ("say stop any time").
      if (s.onsetTight && (' ' + words(s.herText).join(' ') + ' ').indexOf(' ' + t + ' ') >= 0) return { action: 'keep', hush: false, why: 'her-own-stop-word' };
      return { action: 'cut', hush: isHushWord(t), why: 'stop-word' };
    }
    if (answersHer(t, s.herText, s.onsetTight)) return { action: 'cut', hush: false, why: 'answer' };   // test 142
    if (isEchoOf(t, s.herText)) return { action: 'keep', hush: false, why: 'echo' };
    var fresh = newWords(t, s.herText);
    // Two or more words, at least one of them new and at least half of them
    // not hers: him, with a new request ("red shoes", "find me a lamp").
    if (ws.length >= 2 && fresh.length >= 1 && fresh.length * 2 >= ws.length) return { action: 'cut', hush: false, why: 'new-request' };
    if (s.final && ws.length >= 3 && fresh.length >= 1) return { action: 'cut', hush: false, why: 'new-request-final' };
    return { action: 'keep', hush: false, why: ws.length < 2 ? 'one-word' : 'her-words' };
  }

  // The messages that cut her off in the live call, in order. item = her audio item
  // id (may be null), playedMs = how much of it was actually heard.
  function cutMessages(opts) {
    opts = opts || {};
    var out = [];
    if (opts.responding !== false) out.push({ type: 'response.cancel' });
    out.push({ type: 'output_audio_buffer.clear' });
    if (opts.item && typeof opts.playedMs === 'number' && opts.playedMs >= 0) {
      out.push({ type: 'conversation.item.truncate', item_id: String(opts.item), content_index: 0, audio_end_ms: Math.max(0, Math.round(opts.playedMs)) });
    }
    return out;
  }

  // How long a cut takes from his first sound, worst case, given the poll step:
  // the gate needs VOICED_MS of voice, then one poll step, then the flush.
  function worstCutMs(pollMs) { return VOICED_MS + (pollMs || 40); }

  var api = {
    onSpeechStart: onSpeechStart, onWords: onWords, cutMessages: cutMessages, isEchoOf: isEchoOf, answersHer: answersHer,
    isStopWord: isStopWord, isHushWord: isHushWord, newWords: newWords, freshWords: freshWords, worstCutMs: worstCutMs, norm: norm,
    VOICED_MS: VOICED_MS, RUN_MS: RUN_MS, ONSET_ECHO_MS: ONSET_ECHO_MS, TARGET_CUT_MS: TARGET_CUT_MS, POLL_MS: 40,
  };
  root.BAIN_BARGEIN = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
