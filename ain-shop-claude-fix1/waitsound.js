/* AIN Shop — the searching ("breath") sound (apply-five item 4, Dec 22, 2026).
   Spec: hidden_files/claude-bigapp-sounds-2026-12-22.md, option 1 — Nati said yes.
   - Silence for the first 1.5 s: a fast answer gets no sound at all.
   - Then a very soft low swell (196 Hz sine + a quieter 294 Hz triangle, highs cut,
     150-400 Hz): rises ~1.0 s, fades ~1.0 s, then ~1.2 s of real silence. One breath
     every 3.2 s — the same 3.2 s the gold/navy wave breathes to while searching.
   - Peak about 22 dB under her voice at the quietest level (the default), fading in
     over the first two breaths. Louder / quieter in 3 dB steps, hard maximum.
   - Spoken check-ins (they pause the breath while she speaks): ~8 s "Still checking
     more stores." (the recorded line), ~20 s "This is taking long. Keep waiting, or
     try again?", ~30 s hard stop, said plainly. Never loops forever.
   - Stop rules: results -> fade 200 ms + 200 ms silence before she speaks (never over
     her voice); he speaks / interrupts / taps -> stop at once; app to background or a
     phone call -> stop and never start again by itself; never while the live call's
     microphone could hear it (the live voice says its own "still checking").
   - Settings (Settings screen + by voice, kept on this phone): searching sound on /
     off, quieter / louder, words instead, vibrate instead, reset sounds. Every change
     is said back. Default: breath on, quietest.
   The timing/stop/settings logic is pure (createWaiter takes its clock, timers and
   outputs from the host) so it is unit-tested with fake timers; Android runs the same
   numbers (voice/WaitSound.kt, parity fixture). No AudioContext (beeps.js: a second
   sound context caused the iPhone static) — the breath is a small WAV made in code. */
(function (root) {
  'use strict';
  var KEY = 'bain:waitsound';
  var MODES = ['breath', 'words', 'vibrate', 'off'];
  var LEVELS_DB = [-28, -25, -22, -19];      // dBFS peak; 0 = quietest (default), 3 = hard maximum
  var FADE_IN_DB = [-6, -3, 0];              // breath 1, 2, then full level (fade in over 2 cycles)
  var T = {
    startDelayMs: 1500, riseMs: 1000, fadeMs: 1000, gapMs: 1200, cycleMs: 3200,
    stillAtMs: 8000, askAtMs: 20000, hardStopMs: 30000,
    resultsFadeMs: 200, preSpeechGapMs: 200, userStopMs: 0,
  };
  var LINES = {
    still: 'Still checking more stores.',
    ask: 'This is taking long. Keep waiting, or try again?',
    hard: 'Sorry, this search is taking too long. Say try again, or ask for something else.',
  };
  var mem = null;

  // ---------- settings (phone only) ----------
  function store() { try { return root.localStorage || null; } catch (e) { return null; } }
  function load() {
    var raw = null, ls = store();
    try { raw = ls ? ls.getItem(KEY) : mem; } catch (e) { raw = mem; }
    var s = { mode: 'breath', level: 0 };
    try { var j = raw ? JSON.parse(raw) : null; if (j && MODES.indexOf(j.mode) >= 0) s.mode = j.mode; if (j && typeof j.level === 'number') s.level = Math.max(0, Math.min(LEVELS_DB.length - 1, Math.round(j.level))); } catch (e) {}
    return s;
  }
  function save(s) {
    var v = JSON.stringify({ mode: s.mode, level: s.level }), ls = store();
    try { if (ls) ls.setItem(KEY, v); else mem = v; } catch (e) { mem = v; }
    return s;
  }
  function settings() { return load(); }
  function reset() { var ls = store(); try { if (ls) ls.removeItem(KEY); else mem = null; } catch (e) { mem = null; } return load(); }

  // ---------- voice commands ----------
  // -> null (not ours) | { kind, msg } — the change is made and said back.
  function norm(t) { return String(t == null ? '' : t).toLowerCase().replace(/[’']/g, '').replace(/[^\p{L}\p{N}\s]/gu, ' ').replace(/\s+/g, ' ').trim(); }
  var SOUND = '(?:the )?(?:search(?:ing)?|waiting|breath(?:ing)?|thinking) (?:sound|noise|tone)';
  var RX = {
    off: new RegExp('^(?:turn |switch )?(?:off ' + SOUND + '|' + SOUND + ' off)$|^(?:no|stop the|mute the) ' + SOUND.replace('(?:the )?', '') + '$|^silence while (?:you )?search(?:ing)?$'),
    on: new RegExp('^(?:turn |switch )?(?:on ' + SOUND + '|' + SOUND + ' on)$'),
    quieter: new RegExp('^(?:make )?' + SOUND + ' (?:quieter|softer|lower)$|^(?:quieter|softer) ' + SOUND + '$'),
    louder: new RegExp('^(?:make )?' + SOUND + ' (?:louder|higher)$|^louder ' + SOUND + '$'),
    words: /^(?:use )?words instead$|^(?:just |only )?(?:tell me|say it) (?:in words|with words)$/,
    vibrate: /^(?:use )?(?:vibrate|vibration|buzz) instead$|^vibrate while (?:you )?search(?:ing)?$/,
    reset: /^reset (?:the |all )?sounds?$|^(?:sounds?|searching sound) (?:back to )?(?:default|normal)$/,
  };
  function match(text) {
    var t = norm(text); if (!t) return null;
    for (var k in RX) if (RX[k].test(t)) return k;
    return null;
  }
  // bare "quieter" / "louder" count only while the breath is playing
  function cmd(text, playingNow) {
    var k = match(text), t = norm(text);
    if (!k && playingNow && /^(quieter|softer|louder)$/.test(t)) k = t === 'louder' ? 'louder' : 'quieter';
    if (!k) return null;
    var s = load();
    if (k === 'off') { s.mode = 'off'; save(s); return { kind: k, msg: 'Searching sound off.' }; }
    if (k === 'on') { s.mode = 'breath'; save(s); return { kind: k, msg: 'Searching sound on.' }; }
    if (k === 'words') { s.mode = 'words'; save(s); return { kind: k, msg: 'Searching sound off. I will tell you in words while I search.' }; }
    if (k === 'vibrate') { s.mode = 'vibrate'; save(s); return { kind: k, msg: 'I will vibrate gently while I search, instead of the sound.' }; }
    if (k === 'reset') { reset(); return { kind: k, msg: 'Sounds reset. The searching sound is on, at the quietest.' }; }
    if (k === 'quieter') {
      if (s.mode !== 'breath') { s.mode = 'breath'; }
      if (s.level === 0) { save(s); return { kind: k, msg: 'The searching sound is already at the quietest.' }; }
      s.level--; save(s); return { kind: k, msg: 'Searching sound quieter.' };
    }
    if (k === 'louder') {
      if (s.mode !== 'breath') { s.mode = 'breath'; }
      if (s.level >= LEVELS_DB.length - 1) { save(s); return { kind: k, msg: 'That is the loudest the searching sound goes.' }; }
      s.level++; save(s); return { kind: k, msg: 'Searching sound louder.' };
    }
    return null;
  }

  // ---------- the timing / stop state machine (pure) ----------
  // host = { setTimeout, clearTimeout, now, playBreath(cycleIndex, peakDb), fadeOut(ms),
  //          stopNow(), say(text, kind), vibrate(), isSpeaking(), micRisk(), narrate(),
  //          settings() }  — every member optional except the timers.
  function createWaiter(host) {
    host = host || {};
    var st = { active: false, id: 0, timers: [], cycle: 0, playing: false, startedAt: 0, asked: false, blocked: false, spoke: [], events: [] };
    function now() { return host.now ? host.now() : Date.now(); }
    function later(ms, fn) { var h = host.setTimeout(fn, ms); st.timers.push(h); return h; }
    function clearAll() { st.timers.forEach(function (h) { try { host.clearTimeout(h); } catch (e) {} }); st.timers = []; }
    function opt() { try { return host.settings ? host.settings() : load(); } catch (e) { return { mode: 'breath', level: 0 }; } }
    function speaking() { try { return !!(host.isSpeaking && host.isSpeaking()); } catch (e) { return false; } }
    function risky() { try { return !!(host.micRisk && host.micRisk()); } catch (e) { return false; } }
    function narr() { try { return host.narrate ? !!host.narrate() : true; } catch (e) { return true; } }
    function log(e) { st.events.push({ t: now() - st.startedAt, e: e }); }
    function peakDb(cycle, level) { return LEVELS_DB[level] + FADE_IN_DB[Math.min(cycle, FADE_IN_DB.length - 1)]; }

    function breathe(myId) {
      if (!st.active || myId !== st.id) return;
      var s = opt();
      if (!speaking() && !risky()) {
        if (s.mode === 'breath') { st.playing = true; log('breath:' + st.cycle + ':' + peakDb(st.cycle, s.level)); try { if (host.playBreath) host.playBreath(st.cycle, peakDb(st.cycle, s.level)); } catch (e) {} st.cycle++; }
        else if (s.mode === 'vibrate') { log('vibrate:' + st.cycle); try { if (host.vibrate) host.vibrate(); } catch (e) {} st.cycle++; }
      } else log('paused');
      later(T.cycleMs, function () { breathe(myId); });
    }
    function sayNow(kind) {
      if (!st.active) return;
      // the breath stops before she speaks — never under her voice
      if (st.playing) { try { if (host.stopNow) host.stopNow(); } catch (e) {} st.playing = false; }
      st.spoke.push(kind); log('say:' + kind);
      try { if (host.say) host.say(LINES[kind], kind); } catch (e) {}
    }
    function start(why) {
      clearAll();
      if (st.blocked) return false;   // background / call: no auto-resume until the next real start
      st.active = true; st.id++; st.cycle = 0; st.playing = false; st.startedAt = now(); st.asked = false; st.spoke = []; st.events = [];
      var myId = st.id;
      log('start:' + (why || ''));
      later(T.startDelayMs, function () { breathe(myId); });
      later(T.stillAtMs, function () { if (st.active && myId === st.id && (narr() || opt().mode === 'words')) sayNow('still'); });
      later(T.askAtMs, function () { if (st.active && myId === st.id) { st.asked = true; sayNow('ask'); } });
      later(T.hardStopMs, function () { if (st.active && myId === st.id) { sayNow('hard'); stop('timeout'); } });
      return true;
    }
    // -> ms the caller must wait before speaking (0 = speak now)
    function stop(why) {
      var wasPlaying = st.playing;
      var wasActive = st.active;
      clearAll();
      st.active = false; st.playing = false;
      if (why === 'background' || why === 'call') st.blocked = true;
      if (wasActive) log('stop:' + (why || ''));
      if (!wasPlaying) return 0;
      if (why === 'results' || why === 'error' || why === 'done') {
        try { if (host.fadeOut) host.fadeOut(T.resultsFadeMs); } catch (e) {}
        return T.resultsFadeMs + T.preSpeechGapMs;
      }
      try { if (host.stopNow) host.stopNow(); } catch (e) {}   // he spoke / tapped / interrupted / timeout: at once
      return 0;
    }
    function unblock() { st.blocked = false; }   // the person came back and started something new
    // the 20 s question: "keep waiting" / "try again"
    function answer(text) {
      if (!st.asked) return null;
      var t = norm(text);
      if (/^(?:yes |ok(?:ay)? )?(?:keep waiting|wait|keep going|keep looking|yes keep (?:waiting|looking)|i ?ll wait)$/.test(t)) { st.asked = false; return 'wait'; }
      if (/^(?:try again|again|retry|search again|try it again|start over)$/.test(t)) { st.asked = false; stop('retry'); return 'retry'; }
      return null;
    }
    return {
      start: start, stop: stop, answer: answer, unblock: unblock,
      active: function () { return st.active; }, playing: function () { return st.playing; },
      asked: function () { return st.asked; }, spoke: function () { return st.spoke.slice(); }, events: function () { return st.events.slice(); },
      _peakDb: peakDb,
    };
  }

  // ---------- the breath itself: a WAV made in code ----------
  var SR = 16000;   // low notes only — 16 kHz is plenty, and keeps each breath ~64 KB
  function dbToGain(db) { return Math.pow(10, db / 20); }
  // One breath: rise riseMs (sin^2), fall fadeMs (cos^2), mono 16-bit. Pure (no DOM).
  function buildBreathWav(peakDb) {
    var n = Math.round(SR * (T.riseMs + T.fadeMs) / 1000), nRise = Math.round(SR * T.riseMs / 1000);
    var buf = new ArrayBuffer(44 + n * 2), v = new DataView(buf), peak = dbToGain(peakDb);
    function w(o, s) { for (var i = 0; i < s.length; i++) v.setUint8(o + i, s.charCodeAt(i)); }
    w(0, 'RIFF'); v.setUint32(4, 36 + n * 2, true); w(8, 'WAVE'); w(12, 'fmt '); v.setUint32(16, 16, true);
    v.setUint16(20, 1, true); v.setUint16(22, 1, true); v.setUint32(24, SR, true); v.setUint32(28, SR * 2, true);
    v.setUint16(32, 2, true); v.setUint16(34, 16, true); w(36, 'data'); v.setUint32(40, n * 2, true);
    var lp = 0, a = 1 - Math.exp(-2 * Math.PI * 400 / SR);   // one-pole low-pass at 400 Hz: no highs
    for (var i = 0; i < n; i++) {
      var env = i < nRise ? Math.pow(Math.sin(Math.PI / 2 * i / nRise), 2) : Math.pow(Math.cos(Math.PI / 2 * (i - nRise) / (n - nRise)), 2);
      var ph = 293.66 * i / SR, tri = 4 * Math.abs(ph - Math.floor(ph + 0.5)) - 1;
      var x = Math.sin(2 * Math.PI * 196 * i / SR) * 0.75 + tri * 0.25 * 0.35;
      lp += a * (x - lp);
      v.setInt16(44 + i * 2, Math.round(Math.max(-1, Math.min(1, lp * env * peak / 0.8)) * 32767), true);
    }
    return buf;
  }

  // ---------- the browser player ----------
  var els = {};
  var played = [];   // Node only: what would have played (tests)
  function hasAudio() { return typeof root.Audio !== 'undefined' && typeof root.Blob !== 'undefined' && typeof root.URL !== 'undefined' && !!root.URL.createObjectURL; }
  var current = null;
  function playBreath(cycle, peakDb) {
    if (!hasAudio()) { played.push({ cycle: cycle, peakDb: peakDb }); return; }
    var k = String(peakDb), el = els[k];
    try {
      if (!el) { el = new root.Audio(root.URL.createObjectURL(new root.Blob([buildBreathWav(peakDb)], { type: 'audio/wav' }))); el.setAttribute('playsinline', ''); els[k] = el; }
      current = el; el.volume = 1; el.currentTime = 0; var p = el.play(); if (p && p.catch) p.catch(function () {});
    } catch (e) {}
  }
  function fadeOut(ms) {
    var el = current; if (!el) return;
    // volume steps where the browser allows it (Android / desktop); iPhone ignores
    // volume, so the pause at the end is the stop there (the breath is at least 22 dB
    // under the voice, and is silent 40% of each cycle).
    var steps = 4, i = 0;
    var t = root.setInterval(function () { i++; try { el.volume = Math.max(0, 1 - i / steps); } catch (e) {} if (i >= steps) { root.clearInterval(t); try { el.pause(); } catch (e2) {} } }, Math.max(10, ms / steps));
  }
  function stopNow() { var el = current; if (!el) return; try { el.pause(); el.currentTime = 0; } catch (e) {} }

  // ---------- the page's one waiter ----------
  function speakingNow() {
    try { var TT = root.BAIN_TURNTALK; if (TT && TT._speakingNow && TT._speakingNow()) return true; } catch (e) {}
    try { var ss = root.speechSynthesis; if (ss && ss.speaking) return true; } catch (e2) {}
    return false;
  }
  function liveCall() { try { return !!(root.BAIN_AI && root.BAIN_AI.active && root.BAIN_AI.active()); } catch (e) { return false; } }
  function narrateOn() { try { return root.localStorage.getItem('bain:narrate') !== 'off'; } catch (e) { return true; } }
  function sayLine(text) {
    try { var TT = root.BAIN_TURNTALK; if (TT && TT.active && TT.active() && TT.speak) { TT.speak(text); return; } } catch (e) {}
    try { var C = root.BAIN_CONVO; if (C && C.speak) { C.speak(text); return; } } catch (e2) {}
    try { var A = root.BAIN_APP; if (A && A.announce) A.announce(text); } catch (e3) {}
  }
  function vibrateSoft() { try { var CU = root.BAIN_CUES; if (CU && CU.breathPulse) CU.breathPulse(); } catch (e) {} }
  var sayHook = null;   // turntalk.js: speak when he is quiet (returns true when it took the line)
  var page = createWaiter({
    setTimeout: function (f, ms) { return root.setTimeout(f, ms); }, clearTimeout: function (h) { root.clearTimeout(h); },
    now: function () { return Date.now(); }, playBreath: playBreath, fadeOut: fadeOut, stopNow: stopNow,
    say: function (text, kind) {
      if (liveCall()) return;   // the live voice says its own "still checking"
      try { if (sayHook && sayHook(text, kind)) return; } catch (e) {}
      sayLine(text);
    }, vibrate: vibrateSoft,
    isSpeaking: speakingNow, micRisk: liveCall, narrate: narrateOn, settings: settings,
  });
  function onWave(on) { try { if (root.BAIN_WAVE && root.BAIN_WAVE.searching) root.BAIN_WAVE.searching(!!on); } catch (e) {} }
  var api = {
    start: function (why) { page.unblock(); onWave(true); return page.start(why); },
    stop: function (why) { var r = page.stop(why); onWave(false); return r; },
    setSay: function (fn) { sayHook = typeof fn === 'function' ? fn : null; },
    answer: function (t) { return page.answer(t); },
    active: function () { return page.active(); }, playing: function () { return page.playing(); }, asked: function () { return page.asked(); },
    cmd: function (t) { return cmd(t, page.playing()); }, match: match, settings: settings, reset: reset,
    createWaiter: createWaiter, buildBreathWav: buildBreathWav, dbToGain: dbToGain,
    LEVELS_DB: LEVELS_DB, FADE_IN_DB: FADE_IN_DB, TIMING: T, LINES: LINES, MODES: MODES, played: played,
    _texts: function () { texts(); }, _bind: function () { bindSettings(); },
  };

  // ---------- Settings screen row (#waitSec) ----------
  function texts() {
    var d = root.document; if (!d) return;
    var sec = d.getElementById('waitSec'); if (!sec) return;
    var s = load();
    Array.prototype.forEach.call(sec.querySelectorAll('button[data-wait]'), function (b) {
      var k = b.getAttribute('data-wait');
      if (MODES.indexOf(k) >= 0) b.setAttribute('aria-pressed', s.mode === k ? 'true' : 'false');
    });
    var lv = d.getElementById('waitLevel'); if (lv) lv.textContent = 'Level ' + (s.level + 1) + ' of ' + LEVELS_DB.length + (s.level === 0 ? ' (quietest)' : s.level === LEVELS_DB.length - 1 ? ' (loudest)' : '');
  }
  function bindSettings() {
    var d = root.document; if (!d) return;
    var sec = d.getElementById('waitSec'); if (!sec) return;
    Array.prototype.forEach.call(sec.querySelectorAll('button[data-wait]'), function (b) {
      b.addEventListener('click', function (e) {
        try { e.stopPropagation(); } catch (e0) {}
        var k = b.getAttribute('data-wait');
        var phrase = { breath: 'searching sound on', off: 'searching sound off', words: 'words instead', vibrate: 'vibrate instead', quieter: 'searching sound quieter', louder: 'searching sound louder', reset: 'reset sounds' }[k];
        var r = phrase ? cmd(phrase, false) : null;
        texts();
        if (r && (k === 'breath' || k === 'quieter' || k === 'louder' || k === 'reset')) { var s = load(); playBreath(2, LEVELS_DB[s.level]); }   // hear it
        try { var A = root.BAIN_APP; if (r && A && A.announce) A.announce(r.msg); } catch (e1) {}
      });
    });
    texts();
  }
  // App to the background / a phone call: stop, and never start again by itself.
  function bindLife() {
    var d = root.document; if (!d) return;
    try { d.addEventListener('visibilitychange', function () { if (d.visibilityState === 'hidden') page.stop('background'); }); } catch (e) {}
    try { root.addEventListener('pagehide', function () { page.stop('background'); }); } catch (e2) {}
    try { var talk = d.getElementById('talk'); if (talk) talk.addEventListener('click', function () { page.stop('tap'); }, true); } catch (e3) {}
  }

  root.BAIN_WAITSOUND = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  if (typeof root.document !== 'undefined' && root.document) {
    var go = function () { bindSettings(); bindLife(); };
    if (root.document.readyState === 'loading') root.document.addEventListener('DOMContentLoaded', go); else go();
  }
})(typeof window !== 'undefined' ? window : globalThis);
