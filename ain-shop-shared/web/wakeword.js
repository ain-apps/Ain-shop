/* AIN Shop build 120 — wake word "Hey AIN Shop" on web/Android-browser.
   Honest limits: works only while the app page is open (foreground);
   browsers cannot listen with the page closed. iPhone app has its own
   native foreground wake word. Opt-in by voice; saved on phone. */
(function (root) {
  'use strict';
  var KEY = 'ain.wakeWord';
  var rec = null, running = false;
  function on() { try { return localStorage.getItem(KEY) === 'on'; } catch (e) { return false; } }
  function supported() { return !!(root.SpeechRecognition || root.webkitSpeechRecognition); }
  function isWake(text) {
    var t = String(text || '').toLowerCase().replace(/[^a-z ]/g, ' ').replace(/\s+/g, ' ').trim();
    return /\b(hey|hi|ok|okay) (ain|a i n|ainshop|ain shop)\b/.test(t) || t === 'ain shop';
  }
  function start() {
    if (running || !supported()) return false;
    var SR = root.SpeechRecognition || root.webkitSpeechRecognition;
    rec = new SR(); rec.continuous = true; rec.interimResults = true; rec.lang = 'en-US';
    rec.onresult = function (ev) {
      for (var i = ev.resultIndex; i < ev.results.length; i++) {
        if (isWake(ev.results[i][0].transcript)) {
          stop();
          var b = root.document && root.document.getElementById('talk');
          if (b) b.click();
          return;
        }
      }
    };
    rec.onend = function () { running = false; if (on()) setTimeout(start, 600); };
    rec.onerror = function () { running = false; };
    try { rec.start(); running = true; return true; } catch (e) { return false; }
  }
  function stop() { try { if (rec) rec.stop(); } catch (e) {} running = false; }
  function set(v) { try { localStorage.setItem(KEY, v ? 'on' : 'off'); } catch (e) {} if (v) return start(); stop(); return true; }
  // Build 121: the confirmation was silent in every mode — the
  // command table calls command(text) with no speak function, and
  // the typed path passes no voice at all. Speak through every
  // route the other modules use: the caller's speak, the routed
  // voice (turn/call), then the phone voice (typed).
  function speakLine(line, speak) {
    var A = root.BAIN_APP;
    if (A) { try { if (A.status) A.status(line); if (A.announce) A.announce(line); } catch (e) {} }
    if (typeof speak === 'function') { try { speak(line); return; } catch (e2) {} }
    try { if (root.__AIN_ROUTE_SPEAK) { root.__AIN_ROUTE_SPEAK(line); return; } } catch (e3) {}
    if (A && A.sayNative) { try { A.sayNative(line); } catch (e4) {} }
  }
  function command(text, speak) {
    var t = String(text || '').toLowerCase().replace(/\s+/g, ' ').trim();
    if (/\b(turn on|switch on|enable|start) (the )?wake word\b/.test(t) ||
        /\bwake word on\b/.test(t) || /\bturn (the )?wake word on\b/.test(t)) {
      if (!supported()) { speakLine('Wake word listening is not available here. Tap the talk button instead.', speak); return true; }
      if (set(true)) speakLine('Wake word on. While the app is open, say Hey AIN Shop and I will listen. It cannot listen when the app is closed.', speak);
      else speakLine('Wake word is on, but listening could not start here. While the app is open, say Hey AIN Shop, or tap the talk button.', speak);
      return true;
    }
    if (/\b(turn off|switch off|disable|stop) (the )?wake word\b/.test(t) ||
        /\bwake word off\b/.test(t) || /\bturn (the )?wake word off\b/.test(t)) {
      set(false); speakLine('Wake word off. Tap the talk button when you want me to listen.', speak); return true;
    }
    return false;
  }
  root.BAIN_WAKEWORD = { command: command, isWake: isWake, on: on, set: set, start: start, supported: supported };
  if (typeof module !== 'undefined' && module.exports) module.exports = root.BAIN_WAKEWORD;
  if (root.document && on()) root.document.addEventListener('DOMContentLoaded', function () { setTimeout(start, 1500); });
})(typeof window !== 'undefined' ? window : globalThis);
