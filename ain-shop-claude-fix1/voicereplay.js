/* AIN Shop test 145 (item 1) — voice replay rig: ONE pure decision for a replayed clip.
   A "clip" is what the microphone and the speech recognizer gave for one stretch of his voice:
   the noise-gate frames of the synthetic audio, the interim/final words, and what she was doing.
   replay(clip) runs the SAME live rules the app uses, in the app's order:
     noisegate.js judge  -> bargein.js onSpeechStart / onWords (while she talks)
     -> noisegate.js turnVerdict + bargein.js isEchoOf + intent.js bareAck / vcmd.js yesNoAny (turn end)
   and says: did she get cut off (and why), and does this turn start a SEARCH (and with what words).
   Android runs the identical composition (live/VoiceReplay.kt) over the same frames + words; the
   parity fixture parity/replay60.json (make-parity-fixtures.mjs) holds the web answers.
   Pure: no DOM, no timers, no network. Not loaded by the page — the live modules it composes are.
   clip = { her: string|null (her line while he talks; null = she is quiet), herMs (ms since her audio
            started when his sound began), duplex: 'guarded'|'full', hop (ms, 20), frames: [{lvl,voicing,snr}],
            words: [{ text, final }], askedYesNo (her last line asked a yes/no question that is still open) }
   -> { gate, start, cut, cutAt, cutWhy, hush, turn, search, query, why } */
(function (root) {
  'use strict';
  function mods() {
    return { BI: root.BAIN_BARGEIN, NG: root.BAIN_GATE, I: root.BAIN_INTENT, V: root.AIN_VCMD };
  }
  function countWords(t) { var n = String(t || '').trim(); return n ? n.split(/\s+/).length : 0; }
  function yesNo(M, text) { try { return M.V && M.V.yesNoAny ? (M.V.yesNoAny(text) || null) : null; } catch (e) { return null; } }

  function replay(clip) {
    var M = mods(); clip = clip || {};
    var g = M.NG.judge(clip.frames || [], clip.hop || 20);
    var her = clip.her || null;
    var out = { gate: g.verdict, start: 'none', cut: false, cutAt: -1, cutWhy: '', hush: false, turn: 'ok', search: false, query: '', why: '' };
    var onsetTight = !!her && (clip.herMs || 0) < M.BI.ONSET_ECHO_MS;
    // 1. while she talks: his sound, then his words, may cut her
    if (her) {
      var gate = g.verdict === 'unknown' ? null : { verdict: g.verdict, voicedMs: g.voicedMs, runMs: g.runMs };
      var s = M.BI.onSpeechStart({ herSpeaking: true, msSinceHerStart: clip.herMs || 0, gate: gate, duplex: clip.duplex || 'guarded' });
      out.start = s.action;
      if (s.action === 'cut') { out.cut = true; out.cutWhy = s.why; }
      var ws = clip.words || [];
      for (var i = 0; i < ws.length && !out.cut; i++) {
        var w = M.BI.onWords({ herSpeaking: true, text: ws[i].text, herText: her, final: !!ws[i].final, onsetTight: onsetTight });
        if (w.action === 'cut') { out.cut = true; out.cutAt = i; out.cutWhy = w.why; out.hush = !!w.hush; }
      }
    }
    // 2. the turn ends: is it a search?
    var fin = ''; (clip.words || []).forEach(function (w) { if (w.final) fin = String(w.text || ''); });
    var n = countWords(fin);
    var fresh = n > 0 && !(her && M.BI.isEchoOf(fin, her)) && M.BI.freshWords(fin, her || '').length > 0;   // = ai.js realNewWords
    out.turn = M.NG.turnVerdict({ verdict: g.verdict, words: n, fresh: fresh, busy: !!her, askedYesNo: !!clip.askedYesNo, noWords: n === 0 });
    function no(why) { out.search = false; out.query = ''; out.why = why; return out; }
    if (n === 0) return no(g.verdict === 'voice' ? 'no-words' : 'silence');
    if (out.turn === 'drop') return no('gate-drop');
    if (her && !out.cut && M.BI.isEchoOf(fin, her)) return no('echo');
    if (out.hush) return no('hush');
    if (M.BI.isStopWord(fin)) return no('command');
    var yn = yesNo(M, fin);
    if (M.I.bareAck(fin) || yn === 'yes') return no(clip.askedYesNo ? 'answer-yes' : 'bare-yes');
    if (yn === 'no') return no(clip.askedYesNo ? 'answer-no' : 'bare-no');
    if (her && M.BI.answersHer(fin, her, onsetTight)) return no('answer-choice');   // "the red one" to "the red one or the blue one?"
    out.search = true; out.query = fin; out.why = out.turn === 'caution' ? 'search-caution' : 'search';
    return out;
  }

  // The four gates the rig scores (expectations are written in the clip list, not derived from replay()).
  //   G1 barge-in / interrupt: cut === expect.cut
  //   G2 silence / noise never searches: search === false
  //   G3 yes / right suppression: a bare yes/right/okay/no never searches; it answers an open question
  //   G4 real requests still search (the rig cannot pass by never searching): search === true && query === expect.query
  function score(clip, out) {
    var e = clip.expect || {}, ok = true, why = [];
    if ('cut' in e && out.cut !== e.cut) { ok = false; why.push('cut ' + out.cut + '!=' + e.cut); }
    if ('search' in e && out.search !== e.search) { ok = false; why.push('search ' + out.search + '!=' + e.search); }
    if ('query' in e && out.query !== e.query) { ok = false; why.push('query "' + out.query + '"'); }
    if ('why' in e && out.why !== e.why) { ok = false; why.push('why ' + out.why + '!=' + e.why); }
    return { ok: ok, detail: why.join('; ') };
  }

  var api = { replay: replay, score: score, GATES: ['G1-bargein', 'G2-silence', 'G3-yes-right', 'G4-requests'] };
  root.BAIN_VOICEREPLAY = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
