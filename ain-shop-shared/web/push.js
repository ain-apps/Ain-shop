/* AIN Shop — price-drop push alerts (build 119).
   Permission is asked in plain words, only when the person sets
   their FIRST price watch — never at open. In the iPhone app the
   native wrapper registers with Apple and hands the device token
   here (window.BAIN_PUSH.onToken); the token is stored on this
   phone and registered with the server. A real verified drop is
   posted to /api/push/drop; the server sends it via APNs once the
   owner configures the APNs key. Until then she says honestly that
   alerts will speak when the app checks — nothing is faked. */
(function (root) {
  'use strict';
  var ASKED_KEY = 'bain:pushAsked', TOKEN_KEY = 'bain:pushToken';
  function say(text) {
    try { var T = root.BAIN_TURNTALK; if (T && T.speak) { T.speak(text); return; } } catch (e) {}
    try { var A = root.BAIN_APP; if (A) { A.status(text); A.announce(text); if (A.sayNative) A.sayNative(text); } } catch (e2) {}
  }
  function nativeBridge() {
    try { return !!(root.webkit && root.webkit.messageHandlers && root.webkit.messageHandlers.ainNativeListen); } catch (e) { return false; }
  }
  function asked() { try { return !!root.localStorage.getItem(ASKED_KEY); } catch (e) { return false; } }
  function token() { try { return root.localStorage.getItem(TOKEN_KEY) || ''; } catch (e) { return ''; } }
  // Called when a watch is set. First watch only: plain-words ask.
  function maybeAsk() {
    if (asked()) return false;
    try { root.localStorage.setItem(ASKED_KEY, '1'); } catch (e) {}
    say('I will check that price for you. If you allow notifications, I can tell your phone when the price drops, even when the app is closed.');
    try {
      if (nativeBridge()) root.webkit.messageHandlers.ainNativeListen.postMessage({ action: 'requestPush' });
      else if (root.Notification && Notification.requestPermission) Notification.requestPermission();
    } catch (e) {}
    return true;
  }
  // Native wrapper calls this with the APNs device token (hex).
  function onToken(hex) {
    var t = String(hex || '').trim().toLowerCase();
    if (!/^[0-9a-f]{32,200}$/.test(t)) return false;
    try { root.localStorage.setItem(TOKEN_KEY, t); } catch (e) {}
    try {
      root.fetch('/api/push/register', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ token: t, platform: 'ios' }) }).catch(function () {});
    } catch (e) {}
    return true;
  }
  // A real verified drop: ask the server to push it to this phone.
  function reportDrop(title, body) {
    var t = token(); if (!t) return Promise.resolve(false);
    try {
      return root.fetch('/api/push/drop', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ token: t, title: title, body: body }) })
        .then(function (r) { return r.json(); }).then(function (j) { return !!(j && j.sent); }).catch(function () { return false; });
    } catch (e) { return Promise.resolve(false); }
  }
  root.BAIN_PUSH = { maybeAsk: maybeAsk, onToken: onToken, reportDrop: reportDrop, token: token, _asked: asked };
  if (typeof module !== 'undefined' && module.exports) module.exports = root.BAIN_PUSH;
})(typeof window !== 'undefined' ? window : globalThis);
