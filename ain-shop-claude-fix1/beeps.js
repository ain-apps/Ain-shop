/* AIN Shop: listening beeps (v37, Nati Nov 29: "a beep when it turns on, a lower beep when it is not").
   The big talk button: a short HIGH beep (880 Hz, 0.3 s) the moment AIN Shop starts listening, and a short
   LOW beep (440 Hz, 0.3 s) the moment it stops listening — so a blind shopper always knows whether the app
   is listening without looking, and never talks when it is not. The tones are made in code (plain <audio>
   WAV blobs, the same kind as the tick / blip / cue in ai.js — no AudioContext: the v22 iPhone static came
   from a second sound context), so no audio files ship in the app. A beep never blocks the voice: it is a
   separate short sound, and it only ever plays at the listening change itself — the AI's voice is stopped
   before the low beep, and the greeting cannot have arrived yet when the high beep plays.
   The setting is kept on this phone only (localStorage bain:beeps, 'off' = silent; anything else = on)
   and is never shared. Own module: it watches the talk button's state (body class ai-on, set by ai.js
   when the call is live), so the voice code itself needs no change. */
(function (root) {
  'use strict';
  var KEY = 'bain:beeps';   // 'off' = silent; absent = beeps on (the default)
  var HIGH = 880, LOW = 440, DUR = 300;   // Hz, Hz, ms — the tones he heard and approved
  var SR = 48000;   // the WAV sample rate, same as blip / cue in ai.js
  var mem = null;   // in-memory fallback when localStorage is not there (tests, private mode)

  function store() { try { return root.localStorage || null; } catch (e) { return null; } }
  function on() {
    var ls = store(), v = '';
    try { v = ls ? (ls.getItem(KEY) || '') : (mem || ''); } catch (e) { v = mem || ''; }
    return v !== 'off';
  }
  function setOn(b) {
    var ls = store();
    try { if (ls) { if (b) ls.removeItem(KEY); else ls.setItem(KEY, 'off'); } else mem = b ? '' : 'off'; } catch (e) { mem = b ? '' : 'off'; }
    return !!b;
  }

  // ---------- the tones: a pure sine with a short fade, as a WAV blob ----------
  // Pure function (no DOM): the Node test checks the header, length and pitch.
  // Apply-five item 5 (Dec 22, 2026 — Nati: the high beep and the low beep
  // sounded too alike). Same two notes he approved (880 / 440 Hz), but now
  // different in pitch AND length AND shape:
  //   HIGH  short (180 ms), bright, glides UP 880 -> 1320 Hz, crisp ends
  //   LOW   long (420 ms), soft, glides DOWN 440 -> 294 Hz, slow fade out
  //   CONFIRM ("got it")  two quick soft notes going up, 523 then 784 Hz —
  //         unlike either beep (two notes, quieter)
  var SHAPES = {
    high:    { notes: [{ f0: HIGH, f1: HIGH * 1.5, ms: 180 }], gain: 0.25, fadeIn: 240, fadeOut: 480 },
    low:     { notes: [{ f0: LOW, f1: 294, ms: 420 }], gain: 0.2, fadeIn: 960, fadeOut: 9600 },
    confirm: { notes: [{ f0: 523, f1: 523, ms: 90 }, { f0: 784, f1: 784, ms: 130 }], gain: 0.13, fadeIn: 240, fadeOut: 1200 },
  };
  function buildShapeWav(shape) {
    var total = shape.notes.reduce(function (a, x) { return a + x.ms; }, 0);
    var n = Math.round(SR * total / 1000), buf = new ArrayBuffer(44 + n * 2), v = new DataView(buf);
    function w(o, s) { for (var i = 0; i < s.length; i++) v.setUint8(o + i, s.charCodeAt(i)); }
    w(0, 'RIFF'); v.setUint32(4, 36 + n * 2, true); w(8, 'WAVE'); w(12, 'fmt '); v.setUint32(16, 16, true);
    v.setUint16(20, 1, true); v.setUint16(22, 1, true); v.setUint32(24, SR, true); v.setUint32(28, SR * 2, true);
    v.setUint16(32, 2, true); v.setUint16(34, 16, true); w(36, 'data'); v.setUint32(40, n * 2, true);
    var i = 0, phase = 0;
    shape.notes.forEach(function (note) {
      var m = Math.round(SR * note.ms / 1000);
      for (var k = 0; k < m && i < n; k++, i++) {
        var f = note.f0 + (note.f1 - note.f0) * (k / m);   // the glide
        phase += 2 * Math.PI * f / SR;
        var env = Math.min(1, k / shape.fadeIn, (m - k) / Math.min(shape.fadeOut, m));
        v.setInt16(44 + i * 2, Math.round(Math.sin(phase) * env * shape.gain * 32767), true);
      }
    });
    return buf;
  }
  function buildWav(freq, ms) {
    if (freq === HIGH && ms === DUR) return buildShapeWav(SHAPES.high);   // the listening beeps use their shapes
    if (freq === LOW && ms === DUR) return buildShapeWav(SHAPES.low);
    var n = Math.round(SR * ms / 1000), buf = new ArrayBuffer(44 + n * 2), v = new DataView(buf);
    function w(o, s) { for (var i = 0; i < s.length; i++) v.setUint8(o + i, s.charCodeAt(i)); }
    w(0, 'RIFF'); v.setUint32(4, 36 + n * 2, true); w(8, 'WAVE'); w(12, 'fmt '); v.setUint32(16, 16, true);
    v.setUint16(20, 1, true); v.setUint16(22, 1, true); v.setUint32(24, SR, true); v.setUint32(28, SR * 2, true);
    v.setUint16(32, 2, true); v.setUint16(34, 16, true); w(36, 'data'); v.setUint32(40, n * 2, true);
    for (var i = 0; i < n; i++) {
      var env = Math.min(1, i / 400, (n - i) / 400);   // ~8 ms fade in and out, like blip
      v.setInt16(44 + i * 2, Math.round(Math.sin(2 * Math.PI * freq * i / SR) * env * 0.25 * 32767), true);
    }
    return buf;
  }

  var els = {};   // freq -> <audio> element, made once
  var played = [];   // Node only (no Audio): the tones that would have played, for the test
  function hasAudio() { return typeof root.Audio !== 'undefined' && typeof root.Blob !== 'undefined' && typeof root.URL !== 'undefined'; }
  function elFor(freq) {
    if (els[freq]) return els[freq];
    var el = null;
    try {
      el = new root.Audio(root.URL.createObjectURL(new root.Blob([freq === 'confirm' ? buildShapeWav(SHAPES.confirm) : buildWav(freq, DUR)], { type: 'audio/wav' })));
      el.setAttribute('playsinline', '');
    } catch (e) { el = null; }
    if (el) els[freq] = el;
    return el;
  }
  function shapeOf(freq) { return freq === HIGH ? SHAPES.high : freq === LOW ? SHAPES.low : freq === 'confirm' ? SHAPES.confirm : null; }
  function shapeMs(sh) { return sh ? sh.notes.reduce(function (a, x) { return a + x.ms; }, 0) : DUR; }
  function play(freq) {
    if (!on()) return false;
    var sh = shapeOf(freq);
    if (!hasAudio()) { played.push({ freq: freq, ms: shapeMs(sh), f1: sh ? sh.notes[sh.notes.length - 1].f1 : freq, notes: sh ? sh.notes.length : 1 }); return true; }   // Node / test
    var el = elFor(freq); if (!el) return false;
    try { el.muted = false; el.volume = 0.7; el.currentTime = 0; var p = el.play(); if (p && p.catch) p.catch(function () {}); return true; } catch (e) { return false; }
  }
  // Phase 3: a short vibration with each beep (voiceprefs.js buzz —
  // its own on/off setting, so a person can keep the buzz with the
  // beeps off, or the beeps with the buzz off). No vibration support
  // (iPhone web view without the wrapper's haptic) = nothing happens.
  function buzz(kind) { try { var V = root.BAIN_VOICEPREFS; if (V && V.buzz) return V.buzz(kind); } catch (e) {} return false; }
  function playHigh() { buzz('start'); return play(HIGH); }
  function playLow() { buzz('stop'); return play(LOW); }
  // Apply-five item 5 C: the soft two-note "got it" (no buzz here — cues.js sends the double tap)
  function playConfirm() { return play('confirm'); }
  // Inside a tap (iPhone only plays sound made in a tap): make the elements and play them muted, so the
  // real beeps later — which happen when the call opens, outside the tap — are allowed to sound.
  function prime() {
    if (!hasAudio()) return;
    [HIGH, LOW, 'confirm'].forEach(function (f) {
      var el = elFor(f); if (!el) return;
      try { el.muted = true; el.volume = 0; var p = el.play(); if (p && p.catch) p.catch(function () {}); } catch (e) {}
    });
  }

  // ---------- when listening changes: watch the talk button's state ----------
  // ai.js puts class ai-on on <body> exactly while the call is live (its ui()).
  // A change of that class IS the listening change: button press, voice start/stop,
  // and the app stopping by itself (timeout, failure, going to checkout) all go
  // through it. A failed connect never had ai-on, so it rightly gets no beep.
  var lastOn = null;
  var quietNext = false;   // Dec 7: one-shot — the next listen-start makes NO beep.
  // Build 111: the logo screen waits for a tap now — there is no more
  // silent auto-start at opening. A tap starts listening WITH its beep
  // (onSplashTap never calls silenceNext). The one-shot still exists for
  // an older wrapper's onAutoListen and for the live-call handover's
  // silent start; later taps beep exactly as before — the one-shot only
  // ever swallows one start beep, never the low beep when listening stops.
  function silenceNext() { quietNext = true; }
  // Build 110 (D): clear the one-shot without consuming it — a
  // session that ended before the mic ever went live must not swallow
  // the next real start's beep (e.g. the live-call handover's start).
  function clearSilence() { quietNext = false; }
  var lowTimer = null;
  function stateChange(listening) {
    listening = !!listening;
    if (listening === lastOn) return false;   // no change, no beep
    lastOn = listening;
    if (listening) {
      // Dec 12: a stop immediately followed by a start (handover to
      // the live call) must not overlap low+high into a dual tone —
      // the pending low beep is cancelled, only the high sounds.
      if (lowTimer) { try { clearTimeout(lowTimer); } catch (e) {} lowTimer = null; }
      if (quietNext) { quietNext = false; return false; }   // silent auto-start
      return playHigh();
    }
    // Low beep waits a beat: if listening restarts within 400 ms it
    // never sounds (see above); a real stop still beeps low.
    if (lowTimer) { try { clearTimeout(lowTimer); } catch (e2) {} }
    lowTimer = setTimeout(function () { lowTimer = null; if (!lastOn) playLow(); }, 400);
    return true;
  }
  function bind() {
    var doc = root.document; if (!doc || !root.MutationObserver) return;
    var body = doc.body; if (!body) return;
    lastOn = body.classList.contains('ai-on');
    var obs = new root.MutationObserver(function () {
      stateChange(body.classList.contains('ai-on'));
    });
    try { obs.observe(body, { attributes: true, attributeFilter: ['class'] }); } catch (e) {}
    // Prime the sounds on the first touch anywhere (the talk tap is one of them).
    function once() { prime(); try { doc.removeEventListener('pointerdown', once); } catch (e) {} }
    try { doc.addEventListener('pointerdown', once); } catch (e) {}
    var talk = doc.getElementById('talk');
    if (talk) { try { talk.addEventListener('click', prime); } catch (e) {} }
    bindSettings();
  }

  // ---------- the setting in the Settings dialog (English + Hebrew; other languages show English) ----------
  var TEXTS = {
    en: { h: 'Listening beeps', hint: 'A high beep when AIN Shop starts listening, a low beep when it stops — so you always know without looking.', on: 'On', off: 'Off' },
    he: { h: 'צלילי האזנה', hint: 'צליל גבוה כשהאפליקציה מתחילה להקשיב, וצליל נמוך כשהיא מפסיקה — כך תמיד יודעים בלי להסתכל.', on: 'מופעל', off: 'כבוי' }
  };
  function lang() {
    var d = root.document, l = '';
    try {
      var dlg = d && d.getElementById('langDlg'); if (dlg) l = dlg.getAttribute('lang') || '';
      if (!l && d && d.documentElement) l = d.documentElement.getAttribute('lang') || '';
    } catch (e) {}
    return String(l || 'en').slice(0, 2) === 'he' ? 'he' : 'en';
  }
  function texts() {
    var doc = root.document; if (!doc) return;
    var sec = doc.getElementById('beepSec'); if (!sec) return;
    var tx = TEXTS[lang()], cur = on();
    var h = doc.getElementById('beepH'); if (h) h.textContent = tx.h;
    var hint = doc.getElementById('beepHint'); if (hint) hint.textContent = tx.hint;
    Array.prototype.forEach.call(sec.querySelectorAll('button[data-beeps]'), function (b) {
      var k = b.getAttribute('data-beeps');
      b.textContent = tx[k === 'off' ? 'off' : 'on'];
      b.setAttribute('aria-pressed', ((k === 'off') !== cur) ? 'true' : 'false');
    });
  }
  function bindSettings() {
    var doc = root.document; if (!doc) return;
    var sec = doc.getElementById('beepSec'); if (!sec) return;
    Array.prototype.forEach.call(sec.querySelectorAll('button[data-beeps]'), function (b) {
      b.addEventListener('click', function (e) {
        e.stopPropagation();
        var want = b.getAttribute('data-beeps') !== 'off';
        setOn(want); texts();
        try { if (want) playHigh(); } catch (err) {}   // hear the beep you just turned on
        try { var A = root.BAIN_APP; if (A && A.announce) A.announce(want ? 'Listening beeps on.' : 'Listening beeps off.'); } catch (err2) {}
      });
    });
    texts();
    // The dialog is re-labelled when it opens or the language changes: refresh ours too.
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

  var api = { on: on, setOn: setOn, playHigh: playHigh, playLow: playLow, playConfirm: playConfirm, prime: prime, SHAPES: SHAPES, _buildShapeWav: buildShapeWav, silenceNext: silenceNext, clearSilence: clearSilence,
    _stateChange: stateChange, _buildWav: buildWav, _texts: texts, _bind: bind,
    HIGH: HIGH, LOW: LOW, DUR: DUR, played: played };
  root.BAIN_BEEPS = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;

  // Browser: start watching. Node (tests): the test drives the API directly.
  if (typeof root.document !== 'undefined') {
    if (root.document.readyState === 'loading') root.document.addEventListener('DOMContentLoaded', bind);
    else bind();
  }
})(typeof window !== 'undefined' ? window : globalThis);
