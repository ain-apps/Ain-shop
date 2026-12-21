/* AIN Shop — hide a feature until its tests pass (Phase 3, Dec 21, 2026).
   Every new Phase 3 feature asks on(id) before it does anything. The
   list of features allowed to show comes from feature-gate.js, which
   ONLY the release check writes (node tests/run-release-gate.mjs): it
   runs the never-rules, Phase 2, harness, Phase 3 and the 100 golden
   requests, and lists a feature only when every test for it passed and
   no older suite went backwards. A feature not listed is hidden: its
   voice commands are not taken (the words fall through to normal
   handling, exactly as before Phase 3) and its Settings rows stay hidden.
   - In the browser with no feature-gate.js at all: everything new is
     hidden (fail closed).
   - In Node unit tests (no document): on, so the tests exercise it.
   Trust fixes (honest price freshness, the shared-list name fix, the
   privacy text) are NOT gated — they are corrections, not features. */
(function (root) {
  'use strict';
  var FEATURES = {
    voice_rate: 'Reading speed by voice ("speak faster")',
    price_only: '"Just the price" short answers',
    haptics: 'Vibration with the listening beeps',
    helper_send: '"Send this to my helper" by Messages',
    siri: 'Siri Shortcut ?say= entry',
    recorded_lines: 'Pre-recorded fixed lines (also needs recordings + wrapper support)'
  };
  function on(id) {
    if (!FEATURES[id]) return false;
    var G = root.AIN_FEATURE_GATE;
    if (!G || !Array.isArray(G.passed)) return typeof root.document === 'undefined';
    return G.passed.indexOf(id) >= 0;
  }
  function hideBlocked() {
    var d = root.document; if (!d || !d.querySelectorAll) return;
    Array.prototype.forEach.call(d.querySelectorAll('[data-feature]'), function (el) { if (!on(el.getAttribute('data-feature'))) el.hidden = true; });
  }
  var api = { on: on, FEATURES: FEATURES, hideBlocked: hideBlocked };
  root.BAIN_FEATURES = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  if (typeof root.document !== 'undefined') {
    if (root.document.readyState === 'loading') root.document.addEventListener('DOMContentLoaded', hideBlocked); else hideBlocked();
  }
})(typeof window !== 'undefined' ? window : globalThis);
