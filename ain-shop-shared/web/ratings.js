/* AIN Shop — App Store ratings ask (build 119).
   After a good completed shop (a buy tap), occasionally ask by voice
   for an App Store rating. Never nag, never block shopping: ask at
   most once every 60 days, only after the 3rd completed shop, and a
   "no" is respected forever. Yes opens the App Store review page.
   State on this phone only (localStorage bain:ratings). */
(function (root) {
  'use strict';
  var KEY = 'bain:ratings';
  var REVIEW_URL = 'https://apps.apple.com/us/app/ain-shop/id6828507694?action=write-review';
  var ASK_AFTER_SHOPS = 3, ASK_GAP_MS = 60 * 86400000;
  function load() { try { var o = JSON.parse(root.localStorage.getItem(KEY) || '{}'); return o && typeof o === 'object' ? o : {}; } catch (e) { return {}; } }
  function save(o) { try { root.localStorage.setItem(KEY, JSON.stringify(o)); } catch (e) {} }
  function say(text) {
    try { var T = root.BAIN_TURNTALK; if (T && T.speak) { T.speak(text); return; } } catch (e) {}
    try { var A = root.BAIN_APP; if (A) { A.status(text); A.announce(text); if (A.sayNative) A.sayNative(text); } } catch (e2) {}
  }
  var pending = false;
  // Called on every completed shop (buy tap). Returns true if it asked.
  function shopDone(now) {
    now = now || Date.now();
    var st = load();
    st.shops = (st.shops || 0) + 1;
    var ask = !st.never && !st.rated && st.shops >= ASK_AFTER_SHOPS &&
      (!st.lastAsk || now - st.lastAsk >= ASK_GAP_MS);
    if (ask) { st.lastAsk = now; pending = true; }
    save(st);
    if (ask) say('Glad that worked. If AIN Shop helps you, would you rate it on the App Store? Say yes, or no and I will never ask again.');
    return ask;
  }
  function command(raw) {
    var t = String(raw || '').toLowerCase().trim();
    if (!pending) return false;
    if (/^(yes|yeah|yep|sure|ok|okay)[.!]?$/.test(t)) {
      pending = false;
      var st = load(); st.rated = true; save(st);
      say('Thank you. Opening the App Store rating page.');
      try { root.open(REVIEW_URL, '_blank'); } catch (e) {}
      return true;
    }
    if (/^(no|nope|never|not now)[.!]?$/.test(t)) {
      pending = false;
      var st2 = load(); st2.never = true; save(st2);
      say('Okay, I will not ask again.');
      return true;
    }
    pending = false;   // they said something else: shopping wins, ask no more this time
    return false;
  }
  root.BAIN_RATINGS = { shopDone: shopDone, command: command, REVIEW_URL: REVIEW_URL, _pending: function () { return pending; }, _state: load };
  if (typeof module !== 'undefined' && module.exports) module.exports = root.BAIN_RATINGS;
})(typeof window !== 'undefined' ? window : globalThis);
