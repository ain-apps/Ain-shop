/* AIN Shop — the ONE store gate (Dec 20, 2026 fix, Nati's rule:
   "She must never open a store until he says buy").

   Every store page that opens from speech goes through here. Only
   three things may open a store:
     1. 'tap'     — a real tap on THAT store's own button/link (the
                    browser opens the link itself; nothing here fakes
                    a tap, and there is no "next tap anywhere opens it").
     2. 'command' — his own explicit buy / open / checkout words for
                    that item ("buy number 2", "open the second one",
                    "buy them one by one" for the first pick), after the
                    echo guard has already dropped her own voice.
     3. 'yes'     — a CLEAR yes to a question that named the store
                    ("Walmart is next — say yes to open it").
   A sentence that only STARTS with ok/yes/sure ("Okay, find me
   shoes") is a new request, not a yes: strictYes() returns null for
   it, the question is dropped, and the words go on as a request.

   offer(): she asks first; answer(text) opens only on a clear yes.
   Any other words cancel the offer (and fall through as a request). */
(function (root) {
  'use strict';
  function norm(s) { return String(s == null ? '' : s).toLowerCase().replace(/[’‘]/g, "'").replace(/[^a-z0-9\s'-]/g, ' ').replace(/\s+/g, ' ').trim(); }

  // A yes must be the whole answer: a yes word first, and every other
  // word one that only adds to the yes ("yes please", "okay go ahead",
  // "yes open it", "sure, order it from Walmart"). The store / item
  // words of the question itself are allowed too (extraWords).
  var YES_HEAD = /^(yes|yeah|yep|yup|yes sir|sure|ok|okay|alright|all right|correct|right|absolutely|definitely|of course|go ahead|go for it|please do|do it|let's do it|lets do it|sounds good)\b/;
  var YES_FILL = {
    yes: 1, yeah: 1, yep: 1, yup: 1, sure: 1, ok: 1, okay: 1, alright: 1, all: 1, right: 1, correct: 1, absolutely: 1, definitely: 1,
    of: 1, course: 1, please: 1, go: 1, ahead: 1, do: 1, it: 1, that: 1, "that's": 1, thats: 1, this: 1, one: 1, the: 1, a: 1,
    "let's": 1, lets: 1, sounds: 1, good: 1, great: 1, fine: 1, perfect: 1, thanks: 1, thank: 1, you: 1, now: 1, sir: 1,
    open: 1, buy: 1, order: 1, reorder: 1, checkout: 1, check: 1, out: 1, take: 1, me: 1, there: 1, store: 1, page: 1, to: 1,
    from: 1, at: 1, on: 1, and: 1, again: 1, i: 1, want: 1, would: 1, like: 1, "i'd": 1, id: 1, love: 1, sounds_good: 1,
    please_do: 1, its: 1, "it's": 1, is: 1, my: 1, for: 1, with: 1, them: 1, those: 1, these: 1, oh: 1, um: 1, uh: 1, well: 1, number: 1
  };
  var NO_RE = /^(no|nope|nah|not now|no thanks|no thank you|don't|dont|do not|cancel|never mind|nevermind|stop|wait)\b/;
  function strictYes(text, extraWords) {
    var t = norm(text);
    if (!t) return null;
    if (NO_RE.test(t)) return 'no';
    if (!YES_HEAD.test(t)) return null;
    var extra = {};
    (extraWords || []).forEach(function (w) { norm(w).split(' ').forEach(function (x) { if (x) extra[x] = 1; }); });
    var ws = t.split(' ');
    for (var i = 0; i < ws.length; i++) {
      var w = ws[i];
      if (YES_FILL[w] || extra[w]) continue;
      if (/^\d+$/.test(w)) continue;   // "yes, number 2" / "okay 1"
      return null;   // a new word: this is a new request, not a yes
    }
    return 'yes';
  }
  // His own explicit buy / open / checkout words (English). Used by the
  // live call to check that checkout_go / open_product follow a real
  // request or yes, not the AI's own guess.
  var BUY_RE = /\b(buy|purchase|order|checkout|check out|open|take me|go to (the )?(store|checkout|cart)|i'll take|i will take|add to cart and buy|get it|get that|get this)\b/;
  function isBuyWords(text) { return BUY_RE.test(norm(text)); }

  // ---------------- the one opening point ----------------
  var LOG = [];
  function log(x) { LOG.push(Object.assign({ at: Date.now() }, x)); while (LOG.length > 30) LOG.shift(); }
  var VALID = { tap: 1, command: 1, yes: 1 };
  function mayOpen(how, info) {
    var ok = !!VALID[how];
    log({ how: how || 'none', store: info && info.store || '', ok: ok });
    return ok;
  }

  // ---------------- ask first, open only on a clear yes ----------------
  var pend = null;   // { store, words, open: fn, at, line }
  function offer(o) {
    if (!o || typeof o.open !== 'function') return false;
    pend = { store: o.store || '', words: [o.store || ''].concat(o.words || []), open: o.open, at: Date.now(), line: o.line || '' };
    return true;
  }
  function pending() {
    if (pend && Date.now() - pend.at > 5 * 60 * 1000) pend = null;   // an old question is never answered by a late "yes"
    return !!pend;
  }
  function clear() { pend = null; }
  // -> 'opened' | 'declined' | null (not an answer: offer dropped, words go on)
  function answer(text) {
    if (!pending()) return null;
    var p = pend, a = strictYes(text, p.words);
    if (a === 'yes') {
      pend = null;
      if (!mayOpen('yes', { store: p.store })) return null;
      try { p.open(); } catch (e) {}
      try { var CU = (typeof window !== 'undefined' ? window : globalThis).BAIN_CUES; if (CU && CU.fire) CU.fire('picked'); } catch (eC) {}   // apply-five item 5 C: he feels the buy yes landed
      return 'opened';
    }
    if (a === 'no') { pend = null; return 'declined'; }
    pend = null;   // any other words: a fresh request — the question is forgotten
    return null;
  }

  // Open a store page after a clear yes / explicit command. In the
  // iPhone app a page opened from speech (no tap) is blocked by the
  // web view, so the voice path navigates this screen, exactly like
  // checkout (checkout.js go). Back returns to AIN Shop. A live call
  // ends first, as checkout_go does.
  function navigate(url, how, info) {
    if (!url || !/^https?:\/\//i.test(String(url))) return false;
    if (!mayOpen(how, info)) return false;
    if (root.__AIN_TEST_NAV) { root.__AIN_TEST_NAV(url); return true; }   // tests only
    try { if (root.BAIN_AI && root.BAIN_AI.active && root.BAIN_AI.active()) root.BAIN_AI.stop('checkout'); } catch (e) {}
    try { root.setTimeout(function () { try { root.location.assign(url); } catch (e2) {} }, 300); } catch (e3) { return false; }
    return true;
  }

  // The words for a blocked page: tap THAT store's own button.
  // (English + Hebrew here; the old 54-language "tap anywhere" line is
  // no longer true, so other languages hear this English line until
  // the translations are added to i18n.js for every language.)
  var TAP_LINES = { en: 'Tap the {store} button on the screen to open it.', he: 'הקישו על הכפתור של {store} במסך כדי לפתוח אותו.' };
  function tapLine(store) {
    var s = store || 'the store', lang = 'en';
    try { var A = root.BAIN_APP; if (A && A.S && A.S.lang) lang = String(A.S.lang); } catch (e) {}
    return (TAP_LINES[lang] || TAP_LINES.en).replace('{store}', s);
  }

  var api = { strictYes: strictYes, isBuyWords: isBuyWords, mayOpen: mayOpen, offer: offer, pending: pending, clear: clear, answer: answer,
    navigate: navigate, tapLine: tapLine, _log: function () { return LOG.slice(); }, _pend: function () { return pend; } };
  root.BAIN_STOREGATE = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
