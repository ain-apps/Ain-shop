/* AIN Shop — the gold/navy wave on the big talk button (apply-five item 3, Dec 22, 2026).
   Nati chose option 1 (preview ~/workspace/ain-shop-wave-app-colors.mp4): 9 rounded gold
   bars on navy, moving calmly. Shown while she is listening, talking or searching; the
   bars move differently for each state so the screen matches what is happening:
     listening  slow, low ripple (waiting for his voice)
     speaking   livelier wave (her voice)
     searching  every bar breathes together, one breath per 3.2 s — the same cycle as
                the soft searching sound (waitsound.js)
   Accessibility: the wave is decoration only — aria-hidden, never focusable, never
   announced; the button keeps its own words ("Listening… tap to stop"), so VoiceOver /
   TalkBack still say the state. Reduce Motion: the bars stand still (CSS). It sits in
   the space above the button's words and takes no room of its own, so the big talk
   button, the 4 buttons and whole-word labels keep exactly the same size and place.
   Not a copy of any phone maker's assistant wave: the app's own colors and bar shape. */
(function (root) {
  'use strict';
  var BARS = 9;
  var COLORS = { navy: '#09122B', gold: '#E8C478', deep: '#B38C45', light: '#FDEEC6' };
  var STATES = ['listening', 'speaking', 'searching'];
  var CYCLE_MS = 3200;   // = waitsound.js TIMING.cycleMs
  var searchOn = false;
  var lastState = null;

  // pure: the state the wave shows (null = hidden)
  function stateFor(cardState, searching) {
    var cs = String(cardState || '').toLowerCase();
    if (cs === 'speaking') return 'speaking';
    if (cs === 'searching' || searching) return 'searching';
    if (cs === 'listening') return 'listening';
    return null;
  }

  function doc() { return root.document || null; }
  function build() {
    var d = doc(); if (!d) return null;
    var talk = d.getElementById('talk'); if (!talk) return null;
    var w = talk.querySelector('.wave');
    if (w) return w;
    w = d.createElement('span');
    w.className = 'wave';
    w.setAttribute('aria-hidden', 'true');
    for (var i = 0; i < BARS; i++) { var b = d.createElement('i'); b.style.setProperty('--i', String(i)); w.appendChild(b); }
    talk.insertBefore(w, talk.firstChild);
    return w;
  }
  // Fit the wave into the space above the words (layouts differ between phones).
  function fit(w) {
    try {
      var d = doc(), talk = d.getElementById('talk'), label = d.getElementById('talkLabel');
      if (!talk || !label || !label.offsetTop) return;
      var room = label.offsetTop - 6;
      var h = Math.max(24, Math.min(room - 6, talk.offsetHeight * 0.55));
      w.style.top = Math.max(4, room - h) + 'px';
      w.style.height = h + 'px';
    } catch (e) {}
  }
  function apply() {
    var d = doc(); if (!d || !d.body) return null;
    var cs = '';
    try { cs = (d.body.dataset && d.body.dataset.cardState) || ''; } catch (e) {}
    if (!d.body.classList.contains('ai-on') && !searchOn && !/^(listening|speaking|searching)$/.test(cs)) cs = '';
    var s = stateFor(cs, searchOn);
    if (s === lastState) return s;
    lastState = s;
    var w = build();
    STATES.forEach(function (k) { d.body.classList.toggle('wave-' + k, s === k); });
    d.body.classList.toggle('wave-on', !!s);
    if (w && s) fit(w);
    return s;
  }
  function searching(on) { searchOn = !!on; return apply(); }
  function bind() {
    var d = doc(); if (!d || !d.body) return;
    build();
    apply();
    if (root.MutationObserver) {
      var o = new root.MutationObserver(function () { apply(); });
      try { o.observe(d.body, { attributes: true, attributeFilter: ['class', 'data-card-state'] }); } catch (e) {}
    }
    try { root.addEventListener('resize', function () { var w = build(); if (w && lastState) fit(w); }); } catch (e2) {}
  }

  var api = { stateFor: stateFor, searching: searching, apply: apply, state: function () { return lastState; },
    BARS: BARS, COLORS: COLORS, STATES: STATES, CYCLE_MS: CYCLE_MS, _bind: bind };
  root.BAIN_WAVE = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  if (doc()) { if (doc().readyState === 'loading') doc().addEventListener('DOMContentLoaded', bind); else bind(); }
})(typeof window !== 'undefined' ? window : globalThis);
