/* AIN Shop — Siri Shortcut entry (Phase 3, Dec 21, 2026; web side only).
   "Hey Siri, AIN Shop milk" — a Siri Shortcut (or the future App Intent
   in the iPhone wrapper, see docs/PHASE3-SIRI.md) opens the app at
     https://<app>/?say=milk      (or ainshop://open?say=milk -> same page)
   and this file hands "milk" to the SAME path as typing it in the box:
   every on-phone command, the never-rules and the search all apply
   exactly as for typed words. It never opens a store (a search is
   just a search; buying still needs the person's own "buy"), runs once
   per link (the ?say= is removed from the address straight away so a
   reload does not repeat it), and takes at most 120 characters.
   No new permission, no network call of its own, nothing stored. */
(function (root) {
  'use strict';
  var MAX = 120;
  // Pure: the words from a URL's ?say= (or #say=), cleaned, or ''.
  function sayFrom(href) {
    try {
      var u = new URL(String(href || ''), 'https://x.invalid');
      var v = u.searchParams.get('say') || '';
      if (!v && u.hash) { var h = new URLSearchParams(u.hash.replace(/^#/, '')); v = h.get('say') || ''; }
      v = String(v).replace(/[\u0000-\u001f\u007f<>]/g, ' ').replace(/\s+/g, ' ').trim();
      return v.slice(0, MAX);
    } catch (e) { return ''; }
  }
  function strip() {
    try {
      var u = new URL(root.location.href);
      u.searchParams.delete('say');
      if (/(^#|&)say=/.test(u.hash)) u.hash = '';
      root.history.replaceState(null, '', u.pathname + (u.search || '') + (u.hash || ''));
    } catch (e) {}
  }
  var done = false;
  function run() {
    if (done) return false; done = true;
    try { var FG = root.BAIN_FEATURES; if (FG && !FG.on('siri')) return false; } catch (eG) { return false; }   // hidden until its tests pass
    var words = sayFrom(root.location && root.location.href);
    if (!words) return false;
    strip();
    var d = root.document, inp = d && d.getElementById('typeIn'), form = d && d.getElementById('typeForm');
    if (!inp || !form) return false;
    inp.value = words;
    try { if (form.requestSubmit) form.requestSubmit(); else form.dispatchEvent(new root.Event('submit', { cancelable: true })); } catch (e) { return false; }
    return true;
  }
  var api = { sayFrom: sayFrom, run: run, MAX: MAX };
  root.BAIN_SIRI = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  if (typeof root.document !== 'undefined') {
    // after app.js has bound the typed box (it binds on DOMContentLoaded)
    var go = function () { root.setTimeout(run, 400); };
    if (root.document.readyState === 'complete') go(); else root.addEventListener('load', go);
  }
})(typeof window !== 'undefined' ? window : globalThis);
