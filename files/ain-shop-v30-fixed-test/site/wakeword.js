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
  function set(v) { try { localStorage.setItem(KEY, v ? 'on' : 'off'); } catch (e) {} if (v) start(); else stop(); }
  function command(text, speak) {
    var t = String(text || '').toLowerCase();
    if (/\b(turn on|enable|start) (the )?wake word\b/.test(t)) {
      if (!supported()) { if (speak) speak('Wake word listening is not available in this browser. Tap the talk button instead.'); return true; }
      set(true); if (speak) speak('Wake word on. While the app is open, say Hey AIN Shop and I will listen.'); return true;
    }
    if (/\b(turn off|disable|stop) (the )?wake word\b/.test(t)) { set(false); if (speak) speak('Wake word off.'); return true; }
    return false;
  }
  root.BAIN_WAKEWORD = { command: command, isWake: isWake, on: on, set: set, start: start, supported: supported };
  if (typeof module !== 'undefined' && module.exports) module.exports = root.BAIN_WAKEWORD;
  if (root.document && on()) root.document.addEventListener('DOMContentLoaded', function () { setTimeout(start, 1500); });
})(typeof window !== 'undefined' ? window : globalThis);
