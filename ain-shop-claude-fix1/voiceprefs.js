/* AIN Shop — voice reading speed, "just the price", vibration (Phase 3, Dec 21, 2026).
   Three settings, by voice and in Settings, kept on THIS phone only
   (localStorage), never sent anywhere except brevity:'price' riding
   along with a search turn so the server's spoken line is short too.

   1. Reading speed — how fast HER VOICE reads (not the existing
      "Response speed", which is how long she waits after he stops
      talking; "talk faster" / "faster" keep meaning that, unchanged).
      Levels: slower 0.8, normal 1.0, faster 1.25, fastest 1.5 (a
      multiplier on the phone voice's own normal rate).
      Say: "speak faster", "read faster", "speak slower", "read
      slower", "normal reading speed", "what's my reading speed".
   2. Just the price — results read as name + price only (no count,
      no rating, no store), still honest about widening and price
      freshness. Say: "just the price", "only the prices", "prices
      only". Off: "full details", "read everything", or the existing
      "short answers" / "long answers" (answers.js keeps handling those).
   3. Vibration — a short buzz with the listening beeps (on by
      default). Say: "vibration on" / "vibration off".

   Whole utterance only (plus "please"), so "fast shipping", "price of
   milk" or "just the price of the second one" are never a setting.
   Pure parsing + storage; the caller speaks the returned msg. */
(function (root) {
  'use strict';
  var K_RATE = 'bain:voicerate', K_PRICE = 'bain:priceonly', K_HAPTIC = 'bain:haptics';
  var LEVELS = ['slower', 'normal', 'faster', 'fastest'];
  var RATE = { slower: 0.8, normal: 1.0, faster: 1.25, fastest: 1.5 };
  var mem = {};

  function ls() { try { return root.localStorage || null; } catch (e) { return null; } }
  function get(k) { var s = ls(); try { return s ? (s.getItem(k) || '') : (mem[k] || ''); } catch (e) { return mem[k] || ''; } }
  function put(k, v) { var s = ls(); try { if (s) { if (v) s.setItem(k, v); else s.removeItem(k); } else mem[k] = v; } catch (e) { mem[k] = v; } }

  // featuregate.js: a feature whose tests have not passed stays hidden
  // (absent gate module = Node tests = on).
  function gate(id) { try { var F = root.BAIN_FEATURES; return !F || F.on(id); } catch (e) { return false; } }
  function level() { var v = get(K_RATE); return RATE[v] ? v : 'normal'; }
  function setLevel(v) { v = RATE[v] ? v : 'normal'; put(K_RATE, v === 'normal' ? '' : v); return v; }
  function rate() { return gate('voice_rate') ? RATE[level()] : 1; }
  function priceOnly() { return gate('price_only') && get(K_PRICE) === 'on'; }
  function setPriceOnly(b) { put(K_PRICE, b ? 'on' : ''); return !!b; }
  function haptics() { return gate('haptics') && get(K_HAPTIC) !== 'off'; }
  function setHaptics(b) { put(K_HAPTIC, b ? '' : 'off'); return !!b; }

  var PHRASES = {
    faster: ['speak faster', 'read faster', 'speak quicker', 'read quicker', 'speak a little faster', 'read a little faster', 'voice faster', 'faster voice', 'faster reading', 'read it faster', 'say it faster', 'speed up your voice', 'speed up the voice', 'speed up reading',
      'תקריא מהר יותר', 'תקריאי מהר יותר', 'קול מהיר יותר', 'הקראה מהירה יותר'],
    slower: ['speak slower', 'read slower', 'speak more slowly', 'read more slowly', 'speak slowly', 'read slowly', 'speak a little slower', 'read a little slower', 'voice slower', 'slower voice', 'slower reading', 'read it slower', 'say it slower', 'slow down your voice', 'slow down the voice', 'slow down reading',
      'תקריא לאט יותר', 'תקריאי לאט יותר', 'קול איטי יותר', 'הקראה איטית יותר'],
    normalRate: ['normal reading speed', 'normal voice speed', 'regular reading speed', 'speak normally', 'read normally', 'reset reading speed', 'reset voice speed', 'default reading speed',
      'מהירות הקראה רגילה'],
    askRate: ['what is my reading speed', 'whats my reading speed', 'reading speed', 'voice speed', 'what is my voice speed', 'whats my voice speed', 'how fast do you read',
      'מה מהירות ההקראה'],
    priceOn: ['just the price', 'just the prices', 'only the price', 'only the prices', 'prices only', 'price only', 'just prices', 'just tell me the price', 'just tell me the prices', 'just give me the price', 'just give me the prices',
      'רק המחיר', 'רק מחירים', 'רק את המחיר'],
    priceOff: ['full details', 'read everything', 'tell me everything', 'not just the price', 'stop just the price', 'more than the price', 'turn off just the price', 'full results',
      'כל הפרטים'],
    hapticOn: ['vibration on', 'turn on vibration', 'turn vibration on', 'vibrate', 'buzz on', 'turn on vibrations', 'vibrations on', 'רטט מופעל', 'תפעיל רטט', 'תפעילי רטט'],
    hapticOff: ['vibration off', 'turn off vibration', 'turn vibration off', 'no vibration', 'stop vibrating', 'buzz off', 'turn off vibrations', 'vibrations off', 'רטט כבוי', 'תכבה רטט', 'תכבי רטט']
  };
  function norm(t) {
    var I = root.BAIN_INTENT;
    if (I && I.normalize) return I.normalize(t);
    return String(t || '').toLowerCase().replace(/[’‘']/g, '').replace(/[^a-z0-9\u0590-\u05FF ]/g, ' ').replace(/\s+/g, ' ').trim();
  }
  var SET = null;
  function build() { if (SET) return; SET = {}; Object.keys(PHRASES).forEach(function (k) { PHRASES[k].forEach(function (w) { SET[norm(w)] = k; }); }); }
  function match(text) {
    var t = norm(text); if (!t || t.length > 48) return null;
    var u = t.replace(/^(please|ok|okay|hey) /, '').replace(/ please$/, '').trim() || t;
    build();
    return SET[u] || null;
  }

  var SPOKEN = { slower: 'slower', normal: 'normal', faster: 'faster', fastest: 'fastest' };
  // -> {kind, msg} when the words were a setting (the caller speaks msg), else null.
  function cmd(text) {
    var k = match(text);
    if (!k) {
      // the existing short/long answers commands also end "just the price"
      // (answers.js still handles them; this only clears our mode)
      try { var A = root.BAIN_ANSWERS; if (A && A.match) { var a = A.match(text); if ((a === 'short' || a === 'long') && priceOnly()) setPriceOnly(false); } } catch (e) {}
      return null;
    }
    var FEAT = { faster: 'voice_rate', slower: 'voice_rate', normalRate: 'voice_rate', askRate: 'voice_rate', priceOn: 'price_only', priceOff: 'price_only', hapticOn: 'haptics', hapticOff: 'haptics' };
    if (!gate(FEAT[k])) return null;   // hidden until its tests pass: the words fall through as before
    var i = LEVELS.indexOf(level()), v;
    if (k === 'faster') {
      if (i >= LEVELS.length - 1) return { kind: 'rate', level: level(), msg: 'I am already reading at my fastest.' };
      v = setLevel(LEVELS[i + 1]); return { kind: 'rate', level: v, msg: v === 'normal' ? 'Back to normal reading speed.' : 'Okay, reading ' + SPOKEN[v] + '.' };
    }
    if (k === 'slower') {
      if (i <= 0) return { kind: 'rate', level: level(), msg: 'I am already reading at my slowest.' };
      v = setLevel(LEVELS[i - 1]); return { kind: 'rate', level: v, msg: v === 'normal' ? 'Back to normal reading speed.' : 'Okay, reading ' + SPOKEN[v] + '.' };
    }
    if (k === 'normalRate') { setLevel('normal'); return { kind: 'rate', level: 'normal', msg: 'Back to normal reading speed.' }; }
    if (k === 'askRate') return { kind: 'rate', level: level(), msg: 'My reading speed is ' + SPOKEN[level()] + '. Say speak faster or speak slower to change it.' };
    if (k === 'priceOn') { setPriceOnly(true); return { kind: 'price', on: true, msg: 'Okay, just the price from now on. Say full details to hear everything again.' }; }
    if (k === 'priceOff') { setPriceOnly(false); return { kind: 'price', on: false, msg: 'Okay, full details again.' }; }
    if (k === 'hapticOn') { setHaptics(true); return { kind: 'haptic', on: true, msg: 'Vibration on.' }; }
    if (k === 'hapticOff') { setHaptics(false); return { kind: 'haptic', on: false, msg: 'Vibration off.' }; }
    return null;
  }

  // The "just the price" lines for the phone's own fallback — same shape
  // as the server's (turnvoice.js priceOnlyLines), freshness-labelled.
  function priceOnlyList(list, n) {
    var F = root.BAIN_FRESHNESS;
    return (Array.isArray(list) ? list : []).slice(0, n || 3).map(function (p, i) {
      var name = String((p && (p.short_name || p.title)) || '').replace(/^\s*sponsored\s*:\s*/i, '').trim().split(/\s+/).slice(0, 5).join(' ').slice(0, 40) || 'item';
      if (p && (p.sponsored === true || /^\s*sponsored\s*:/i.test(String(p.title || '')))) name = 'Sponsored: ' + name;   // Dec 25 audit: always said aloud
      var pt = p && p.price_text ? String(p.price_text).trim() : (p && typeof p.price === 'number' ? '$' + Number(p.price).toFixed(2) : '');
      var pr = pt ? (F && F.label ? F.label(p, pt) : pt) : 'price not listed';
      return (i + 1) + '. ' + name + ', ' + pr + (p && p.in_stock === false ? ', out of stock' : '') + '.';
    }).join(' ');
  }

  // A short buzz. iPhone web views have no navigator.vibrate, so the
  // iPhone app needs the wrapper's haptic message (sent only when the
  // wrapper says it supports it: window.AIN_NATIVE_CAPS.haptic).
  // Android / other browsers: navigator.vibrate. No support: nothing.
  // Apply-five item 5 (Dec 22, 2026 — Nati: "the high beep is not the same
  // as the low, and I want to know I actually got it"): every event has its
  // OWN feel, different in count AND length, so he can tell them apart:
  //   start   A listening starts   one short strong pulse      60
  //   stop    B listening stops    one long soft buzz          250 (Android: soft amplitude)
  //   picked  C got it / added     quick double tap            40 · 70 · 40
  //   error   D couldn't find      three short                 50 · 50 · 50 · 50 · 50
  //   results E results ready      long then short             120 · 80 · 30
  //   breath    searching (vibrate-instead mode)  one faint tick 15
  // iPhone: the wrapper only knows three styles (light / medium / error),
  // so the shapes are made by sending them in a timed row (IOS_GAP_MS).
  // Same table on Android (Haptics.kt, parity-checked).
  var BUZZ = {
    start:   { web: 60,                   ios: ['medium'] },
    stop:    { web: [250],                ios: ['light'] },
    picked:  { web: [40, 70, 40],         ios: ['medium', 'medium'] },
    error:   { web: [50, 50, 50, 50, 50], ios: ['error'] },
    results: { web: [120, 80, 30],        ios: ['medium', 'light'] },
    breath:  { web: 15,                   ios: ['light'] },
  };
  var IOS_GAP_MS = 140;
  function buzz(kind) {
    if (!haptics()) return false;
    var b = BUZZ[kind] || BUZZ.start;
    try {
      var caps = root.AIN_NATIVE_CAPS || {};
      var m = root.webkit && root.webkit.messageHandlers && root.webkit.messageHandlers.ainNativeListen;
      if (caps.haptic && m && m.postMessage) {
        m.postMessage({ action: 'haptic', style: b.ios[0] });
        for (var i = 1; i < b.ios.length; i++) (function (st, d) { root.setTimeout(function () { try { if (haptics()) m.postMessage({ action: 'haptic', style: st }); } catch (e3) {} }, d); })(b.ios[i], IOS_GAP_MS * i);
        return true;
      }
    } catch (e) {}
    try { var n = root.navigator; if (n && typeof n.vibrate === 'function') { n.vibrate(b.web); return true; } } catch (e2) {}
    return false;
  }

  // Settings rows (index.html #vrateSec / #vpriceSec / #vhapticSec):
  // buttons with data-vrate / data-vprice / data-vhaptic, aria-pressed
  // kept true on the current choice so VoiceOver says "selected".
  function syncButtons() {
    var d = root.document; if (!d || !d.querySelectorAll) return;
    var cur = { vrate: level(), vprice: get(K_PRICE) === 'on' ? 'on' : 'off', vhaptic: get(K_HAPTIC) !== 'off' ? 'on' : 'off' };
    ['vrate', 'vprice', 'vhaptic'].forEach(function (k) {
      Array.prototype.forEach.call(d.querySelectorAll('button[data-' + k + ']'), function (b) { b.setAttribute('aria-pressed', b.getAttribute('data-' + k) === cur[k] ? 'true' : 'false'); });
    });
  }
  function say(t) { try { var A = root.BAIN_APP; if (A && A.announce) A.announce(t); if (A && A.sayNative) A.sayNative(t); } catch (e) {} }
  function bind() {
    var d = root.document; if (!d || !d.querySelectorAll) return;
    Array.prototype.forEach.call(d.querySelectorAll('button[data-vrate],button[data-vprice],button[data-vhaptic]'), function (b) {
      b.addEventListener('click', function (e) {
        e.stopPropagation();
        var r = b.getAttribute('data-vrate'), p = b.getAttribute('data-vprice'), h = b.getAttribute('data-vhaptic');
        if (r) { setLevel(r); say(r === 'normal' ? 'Normal reading speed.' : 'Reading ' + SPOKEN[r] + '.'); }
        if (p) { setPriceOnly(p === 'on'); say(p === 'on' ? 'Just the price on.' : 'Full details on.'); }
        if (h) { setHaptics(h === 'on'); if (h === 'on') buzz('start'); say(h === 'on' ? 'Vibration on.' : 'Vibration off.'); }
        syncButtons();
      });
    });
    syncButtons();
  }
  if (typeof root.document !== 'undefined') { if (root.document.readyState === 'loading') root.document.addEventListener('DOMContentLoaded', bind); else bind(); }

  var api = { level: level, setLevel: setLevel, rate: rate, priceOnly: priceOnly, setPriceOnly: setPriceOnly, haptics: haptics, setHaptics: setHaptics,
    match: match, cmd: cmd, priceOnlyList: priceOnlyList, buzz: buzz, BUZZ: BUZZ, IOS_GAP_MS: IOS_GAP_MS, LEVELS: LEVELS, RATE: RATE, PHRASES: PHRASES };
  root.BAIN_VOICEPREFS = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
