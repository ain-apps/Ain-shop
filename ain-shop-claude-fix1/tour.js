/* AIN Shop v40 — first-run voice tour (Nati, Nov 30 2026). The first time the app opens, she gives a short (~30 second)
   spoken tour teaching how to use it. OPTIONAL: skippable any time by saying "skip" or "stop" (or tapping the Skip button),
   and a Settings switch turns it off or replays it. Outside a call the phone voice reads it (sayNative) with a banner and a
   Skip button; on the first call the AI reads it as its greeting (ai.js greeting()). "What can I say?" already exists as a
   voice command (vcmd help, all 54 languages) and as app_tour — the tour ends by naming it. Kept on this phone only
   (localStorage bain:tourSeen / bain:tour). Nothing is shared. */
(function (root) {
  'use strict';
  var SEEN_KEY = 'bain:tourSeen', ON_KEY = 'bain:tour';
  var memSeen = '', memOn = '';
  var T = { playing: false, _timer: null };
  // ~30 seconds spoken: 78 words. The last line names "what can I say".
  // Build 127 (Nati, Dec 21: "a more friendly voice"): same facts, same
  // order, same commands — said the way a friend would say them
  // (contractions, "I'll", "you'd"), not read like a manual.
  var LINES = [
    'Welcome to AIN Shop! I\'m here to help you shop by voice, made for blind and low-vision shoppers.',
    'Just tap the big Talk button and tell me what you\'d like. For example: find me red shoes.',
    'I\'ll check the stores and read you the top three, with prices. Say "more" to hear the rest.',
    'Say a number to hear more about an item. Say "buy it" and I\'ll open the store\'s page, so you pay the store yourself. I never see your card.',
    'You can also say: show my list, take a picture, send feedback, or what can I say.',
    'That\'s it! Say "skip" any time to stop this tour, and "show me how it works" to hear it again.'
  ];
  function store() { try { return root.localStorage || null; } catch (e) { return null; } }
  function getItem(k, mem) { var ls = store(); try { return ls ? (ls.getItem(k) || '') : mem; } catch (e) { return mem; } }
  function setItem(k, v, memKey) { var ls = store(); try { if (ls) ls.setItem(k, v); else if (memKey === 'seen') memSeen = v; else memOn = v; } catch (e) { if (memKey === 'seen') memSeen = v; else memOn = v; } }
  function seen() { return !!getItem(SEEN_KEY, memSeen); }
  function markSeen() { setItem(SEEN_KEY, '1', 'seen'); }
  function clearSeen() { var ls = store(); try { if (ls) ls.removeItem(SEEN_KEY); else memSeen = ''; } catch (e) { memSeen = ''; } }
  function enabled() { return getItem(ON_KEY, memOn) !== 'off'; }
  function setOn() { setItem(ON_KEY, 'on', 'on'); return true; }
  function setOff() { setItem(ON_KEY, 'off', 'on'); return true; }
  function shouldPlay() { return !seen() && enabled(); }
  function text() { return LINES.join(' '); }
  function wordCount() { return text().split(/\s+/).filter(Boolean).length; }
  function APP() { return root.BAIN_APP; }
  function aiOn() { return !!(root.BAIN_AI && root.BAIN_AI.active()); }
  function sayNative(t) { var A = APP(); if (A && A.sayNative) { try { A.sayNative(t); } catch (e) {} } }
  function $(id) { return root.document ? root.document.getElementById(id) : null; }
  function showBanner() { var b = $('tourBanner'), x = $('tourText'); if (b) { if (x) x.textContent = text(); b.hidden = false; } }
  function hideBanner() { var b = $('tourBanner'); if (b) b.hidden = true; }
  // the tour is done after ~45 seconds at most (30 seconds of speech + margin): the banner goes away and "skip" stops being special
  function _finish() { T.playing = false; T._timer = null; hideBanner(); }
  function play(o) {
    o = o || {};
    if (!o.force && !shouldPlay()) return false;
    markSeen();
    T.playing = true;
    if (T._timer) clearTimeout(T._timer);
    T._timer = setTimeout(_finish, 45000);
    showBanner();
    if (aiOn()) { var AI = root.BAIN_AI; if (AI && AI.tell) { try { AI.tell(tellText()); } catch (e) {} } }
    else sayNative(text());
    return true;
  }
  function maybePlay(delayMs) { if (shouldPlay()) setTimeout(function () { play(); }, delayMs == null ? 1200 : delayMs); }
  function replay() { return play({ force: true }); }
  // skip: stop the phone voice at once, hide the banner, never play again on this phone. silent = in a call the
  // transcript path already hushed the AI — do not tell it anything (she goes quiet and keeps listening).
  function skip(silent) {
    if (T._timer) { clearTimeout(T._timer); T._timer = null; }
    T.playing = false; markSeen(); hideBanner();
    try { if (root.speechSynthesis) root.speechSynthesis.cancel(); } catch (e) {}
    if (!silent && aiOn()) { var AI = root.BAIN_AI; if (AI && AI.tell) { try { AI.tell('The user skipped the first-run tour. Stop the tour at once and say nothing more about it.'); } catch (e) {} } }
    return true;
  }
  function playing() { return !!T.playing; }
  // typed: "skip the tour", "replay the tour", "turn the tour off/on". A bare "skip" is NOT a tour command on its own.
  function command(raw) {
    var t = String(raw || '').toLowerCase().replace(/\s+/g, ' ').trim(); if (!t) return null;
    if (/^(skip|stop) (the )?tour$/.test(t)) { skip(); return 'tour'; }
    if (/^(replay|play|show|give) (the )?tour$/.test(t) || t === 'tour' || t === 'show me the tour' || /^(show me |tell me )?how (does )?(it|this|ain ?shop) works?$/.test(t) || t === 'how it works') { replay(); return 'tour'; }
    // Dec 23 parity (voice-first): the switch is said back in the Settings words — never a silent toggle (same on Android)
    if (/turn (the )?tour off/.test(t) || t === 'tour off') { setOff(); sayNative(TEXTS[lang()].curOff); return 'tour'; }
    if (/turn (the )?tour on/.test(t) || t === 'tour on') { setOn(); sayNative(TEXTS[lang()].curOn); return 'tour'; }
    // Build 120: help/about in typed and turn too (was live-call only).
    // Dec 22: while a "which kind?" question is open, "what are the
    // options" (and the other help words) are about THAT question — the
    // clarify resolver answers them; they never start the tour.
    if (/^(help|about|about the app|about ain ?shop|what can you do|what can i say|what are the options|common questions|questions)$/.test(t)) {
      try { var TC = root.BAIN_TURNTALK; if (TC && TC._pendingClarify && TC._pendingClarify()) return null; } catch (eC) {}
      replay(); return 'tour';
    }
    return null;
  }
  function tellText() {
    return 'Please give the first-run tour now, in the person\'s language, close to these words: "' + text() + '" Then ask what they would like to buy. If they say "skip" or "stop", stop the tour at once and say nothing more about it.';
  }
  // ---------- the setting in the Settings dialog (English + Hebrew; other languages show English) ----------
  var TEXTS = {
    en: { h: 'First-run tour', hint: 'A short spoken tour the first time the app opens. Say "skip" any time to stop it.', on: 'Tour on', off: 'Tour off', replay: 'Replay the tour', curOn: 'The tour plays the first time the app opens.', curOff: 'The tour is off.' },
    he: { h: 'סיור ראשוני', hint: 'סיור קולי קצר בפעם הראשונה שהאפליקציה נפתחת. אפשר לומר "דלג" בכל רגע כדי לעצור אותו.', on: 'הסיור פעיל', off: 'הסיור כבוי', replay: 'הצג את הסיור שוב', curOn: 'הסיור יושמע בפעם הראשונה שהאפליקציה נפתחת.', curOff: 'הסיור כבוי.' }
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
    var sec = doc.getElementById('tourSetSec'); if (!sec) return;
    var tx = TEXTS[lang()], on = enabled();
    var h = doc.getElementById('tourH'); if (h) h.textContent = tx.h;
    var hint = doc.getElementById('tourHint'); if (hint) hint.textContent = tx.hint;
    var cur = doc.getElementById('tourCur'); if (cur) cur.textContent = on ? tx.curOn : tx.curOff;
    var bOn = sec.querySelector('[data-tour="on"]'), bOff = sec.querySelector('[data-tour="off"]');
    if (bOn) { bOn.textContent = tx.on; bOn.setAttribute('aria-pressed', on ? 'true' : 'false'); }
    if (bOff) { bOff.textContent = tx.off; bOff.setAttribute('aria-pressed', on ? 'false' : 'true'); }
    var rp = doc.getElementById('tourReplay'); if (rp) rp.textContent = tx.replay;
  }
  function bindSettings() {
    var doc = root.document; if (!doc) return;
    var sec = doc.getElementById('tourSetSec'); if (!sec) return;
    Array.prototype.forEach.call(sec.querySelectorAll('[data-tour]'), function (b) {
      b.addEventListener('click', function (e) {
        e.stopPropagation();
        if (b.getAttribute('data-tour') === 'off') setOff(); else setOn();
        texts();
      });
    });
    var rp = doc.getElementById('tourReplay');
    if (rp) rp.addEventListener('click', function (e) {
      e.stopPropagation();
      var A = APP(); try { if (A && A.closeLang) A.closeLang(); } catch (err) {}
      replay();
    });
    texts();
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
  function bind() {
    var b = $('tourSkip');
    if (b) b.addEventListener('click', function (e) { e.stopPropagation(); skip(); });
    bindSettings();
  }

  var RULE = 'FIRST-RUN TOUR (v40): on the FIRST call only, the greeting includes a short spoken tour (~30 seconds). Speak it first, in the person\'s language, close to these words: "' + text() + '" Then ask what they would like to buy. The tour is optional: if they say "skip" or "stop" at any point during it, stop the tour at once and say nothing more about it — do not re-read it, do not explain it. "What can I say?" / "what can you do" = app_tour: speak its lines briefly (see APP TOUR). There is a Settings switch to turn the tour off and to replay it.';
  function promptSection() { return RULE; }

  var api = { LINES: LINES, text: text, wordCount: wordCount, seen: seen, markSeen: markSeen, clearSeen: clearSeen, enabled: enabled, setOn: setOn, setOff: setOff, shouldPlay: shouldPlay, playing: playing, play: play, maybePlay: maybePlay, replay: replay, skip: skip, command: command, tellText: tellText, promptSection: promptSection, _texts: texts, _bind: bindSettings };
  root.BAIN_TOUR = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;

  // Browser: bind the Skip button and the Settings row. Node (tests): the test drives the API directly.
  if (typeof root.document !== 'undefined') {
    if (root.document.readyState === 'loading') root.document.addEventListener('DOMContentLoaded', bind);
    else bind();
  }
})(typeof window !== 'undefined' ? window : globalThis);
