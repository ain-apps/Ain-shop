/* AIN Shop build 119 — ONE command table for every way she listens.
   Audit Dec 14 2026: features were split between the turn-by-turn
   path, the live call, and the typed box, so switching mode made
   half the app disappear. This table is the single list: every
   feature command, the module that does it, and the modes it runs
   in. Typed box (app.js), turn-by-turn (turntalk.js) and the live
   call (ai.js) all call BAIN_COMMANDS.handle(text, mode) — no
   feature may exist in only one mode. A parity test
   (test-build119-unify.mjs) fails if any entry lacks a mode.
   Speech: the caller passes speak(line) for its own voice (native
   synthesizer in turn mode, the call voice in a call); while a
   command runs, root.__AIN_ROUTE_SPEAK routes module speech there,
   so she never answers in two voices. Async lines (return window,
   store info) keep the route for 30 s. */
(function (root) {
  'use strict';
  // id, global, method, modes. Order = the old typed-box order
  // (specific before general), with buywalk first in voice modes.
  var ALL = ['typed', 'turn', 'call'];
  var TABLE = [
    // Dec 24: memory first ONLY for its own open yes/no question (answerOnly) — then at its place below
    { id: 'profileask', g: 'BAIN_PROFILE', m: 'answerOnly', modes: ALL },
    { id: 'phonetrace', g: 'BAIN_PHONETRACE', m: 'command', modes: ALL },   // test 145: "that was wrong" -> trace saved + its code said (phone test); never a search
    { id: 'limits', g: 'BAIN_LIMITS', m: 'command', modes: ALL },   // test 137 round 2: "what's my limit" / "how many searches do I have left" — the truth from the server
    { id: 'ratings', g: 'BAIN_RATINGS', m: 'command', modes: ALL },
    { id: 'tour', g: 'BAIN_TOUR', m: 'command', modes: ALL },
    { id: 'reminders', g: 'BAIN_REMIND', m: 'command', modes: ALL },
    { id: 'buywalk', g: 'BAIN_BUYWALK', m: 'handleText', modes: ALL },
    { id: 'vcmd', g: 'AIN_VCMD', m: 'typed', modes: ['typed', 'turn'] },   // in a call cmdTurn runs it (AI_IN_CALL stays with the AI's tools)
    { id: 'delete', g: 'AIN_LEGAL', m: 'command', modes: ALL },
    { id: 'returns', g: 'BAIN_RETURNS', m: 'command', modes: ALL },
    { id: 'barcode', g: 'BAIN_BC', m: 'command', modes: ALL },   // before tracking: a barcode teach must not be stolen as a FedEx number
    { id: 'tracking', g: 'BAIN_TRACK', m: 'command', modes: ALL },
    { id: 'checkoutsteps', g: 'BAIN_COSTEPS', m: 'command', modes: ALL },
    { id: 'orders', g: 'BAIN_ORDERS', m: 'command', modes: ALL },
    { id: 'location', g: 'BAIN_LOC', m: 'command', modes: ALL },
    { id: 'history', g: 'BAIN_HIST', m: 'command', modes: ALL },
    { id: 'watch', g: 'BAIN_WATCH', m: 'command', modes: ALL },
    { id: 'sizes', g: 'BAIN_SIZES', m: 'command', modes: ALL },
    { id: 'memory', g: 'BAIN_MEMORY', m: 'command', modes: ALL },
    { id: 'profile', g: 'BAIN_PROFILE', m: 'command', modes: ALL },   // Dec 24: "remember …", "what do you remember about me", "forget …", "delete my memory", "what did you hear" — phone only, with his yes
    { id: 'hearlearn', g: 'BAIN_HEARLEARN', m: 'command', modes: ALL },   // test 137: "what words have you learned", "help AIN Shop understand accents" (its own yes/no), "stop sharing word fixes"
    { id: 'lineuse', g: 'BAIN_LINEUSE', m: 'command', modes: ALL },   // test 140 round 2: "line counts" / "reset line counts" / "line counts off" — catalog ids + counts only, this phone only
    { id: 'storeinfo', g: 'BAIN_STOREINFO', m: 'command', modes: ALL },
    { id: 'callstore', g: 'BAIN_CALL', m: 'command', modes: ALL },
    { id: 'menu', g: 'BAIN_MENU', m: 'command', modes: ALL },
    { id: 'excludedstores', g: 'BAIN_EXCLUDED', m: 'command', modes: ALL },   // build 120: Settings excluded stores (standing words only; one-off search exclusion untouched)
    { id: 'voicemode', g: 'BAIN_VOICEMODE', m: 'command', modes: ALL },   // test 128: "use the better / cheaper voice", "which voice am I using", "what version" (before voicechoice: different words, never a search)
    { id: 'voicechoice', g: 'BAIN_VOICECHOICE', m: 'command', modes: ALL },   // build 120: men/women/accent voice choices by voice
    { id: 'wakeword', g: 'BAIN_WAKEWORD', m: 'command', modes: ALL },   // build 120: Hey AIN Shop on/off (foreground)
    { id: 'favorites', g: 'BAIN_FAVORITES', m: 'command', modes: ALL },
    { id: 'shoppinglist', g: 'BAIN_SHOPLIST', m: 'command', modes: ALL },
    { id: 'reorder', g: 'BAIN_REORDER', m: 'command', modes: ALL },
    { id: 'deals', g: 'BAIN_DEALS', m: 'command', modes: ALL },
    { id: 'savings', g: 'BAIN_SAVINGS', m: 'command', modes: ALL },
    { id: 'feed', g: 'BAIN_FEED', m: 'command', modes: ALL },
    { id: 'roundup', g: 'BAIN_ROUNDUP', m: 'command', modes: ALL },
    { id: 'corrections', g: 'BAIN_CORR', m: 'command', modes: ALL },
    { id: 'stores', g: 'BAIN_STORES', m: 'command', modes: ALL }
  ];
  var routeTimer = null;
  function setRoute(speak) {
    if (!speak) return;
    root.__AIN_ROUTE_SPEAK = speak;
    if (routeTimer) clearTimeout(routeTimer);
    routeTimer = setTimeout(function () { root.__AIN_ROUTE_SPEAK = null; }, 30000);
    if (routeTimer && routeTimer.unref) routeTimer.unref();
  }
  // Returns the command id that handled the words, or null (a search).
  function handle(text, mode, speak) {
    var v = String(text || '').trim(); if (!v) return null;
    setRoute(speak);   // before any handler speaks
    for (var i = 0; i < TABLE.length; i++) {
      var e = TABLE[i];
      if (e.modes.indexOf(mode) < 0) continue;
      var mod = root[e.g];
      if (!mod || typeof mod[e.m] !== 'function') continue;
      var r = null;
      // Build 121: pass the caller's voice too — wakeword/voicechoice
      // command(text, speak) confirmations were silent without it.
      // Dec 20, 2026: + the mode ('typed' / 'turn' / 'call'), so a module
      // can tell his typed words (his own hands) from spoken words (which
      // may be her own voice heard back) — orders.js never opens a store
      // page from spoken words by itself.
      try { r = mod[e.m](v, speak, mode); } catch (err) { r = null; }
      if (r) return e.id;
    }
    return null;
  }
  root.BAIN_COMMANDS = { TABLE: TABLE, handle: handle, _setRoute: setRoute };
  if (typeof module !== 'undefined' && module.exports) module.exports = root.BAIN_COMMANDS;
})(typeof window !== 'undefined' ? window : globalThis);
