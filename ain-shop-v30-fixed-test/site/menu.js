/* AIN Shop — main screen buttons (build 118 layout).
   Greeting + "More options" (settings/help only), fixed big talk
   button, 2x2 grid (Take a picture, Shopping list, Ask a question,
   Share), grouped sections below (My shopping · Stores and deals ·
   Help and feedback), each a VoiceOver rotor heading. Every button
   here does exactly what its voice command does — same handlers,
   same spoken answers — so button and voice never drift apart. */
(function (root) {
  'use strict';
  function $(id) { return root.document ? root.document.getElementById(id) : null; }
  function say(text) {
    try { var T = root.BAIN_TURNTALK; if (T && T.speak) { T.speak(text); return; } } catch (e) {}
    try { var a = root.BAIN_APP; if (a) { if (a.status) a.status(text); if (a.announce) a.announce(text); if (a.sayNative) a.sayNative(text); } } catch (e2) {}
  }
  function greet() {
    var el = $('greetLine'); if (!el) return;
    var name = '';
    try { name = String(root.localStorage.getItem('bain:name') || '').trim(); } catch (e) {}
    var he = false;
    try { he = root.BAIN_I18N && root.BAIN_I18N.lang && root.BAIN_I18N.lang() === 'he'; } catch (e2) {}
    el.textContent = name ? (he ? 'שלום, ' + name : 'Hello, ' + name) : (he ? 'שלום' : 'Hello');
  }
  function on(id, fn) {
    var b = $(id); if (!b) return;
    b.addEventListener('click', function (e) { e.stopPropagation(); fn(); });
  }
  function buywalk(text) {
    try { var BW = root.BAIN_BUYWALK; if (BW && BW.handleText && BW.handleText(text)) return true; } catch (e) {}
    return false;
  }
  function init() {
    greet();
    // More options: settings/help only (the settings dialog).
    on('moreBtn', function () {
      var a = root.BAIN_APP;
      if (a && a.openLang) { a.openLang(); setTimeout(function () { var h = $('setH'); try { if (h) h.focus({ preventScroll: true }); } catch (e) {} }, 60); }
    });
    // 2x2 grid (Take a picture is camBtn, wired by show.js as before).
    on('listBtn', function () { if (!buywalk('show my list')) say('Your list is empty. Say what you want to add.'); });
    on('askBtn', function () { var t = $('talk'); if (t) t.click(); });
    on('shareBtn', function () {
      var url = 'https://ain-shop.natimedwed.workers.dev/';
      var text = 'AIN Shop — shop by voice, for blind and low-vision shoppers.';
      if (root.navigator && root.navigator.share) {
        root.navigator.share({ title: 'AIN Shop', text: text, url: url }).catch(function () {});
      } else {
        say('Share AIN Shop: ' + url);
        try { var a = root.BAIN_APP; if (a && a.status) a.status(url); } catch (e) {}
      }
    });
    // My shopping
    on('cartBtn', function () { if (!buywalk('read my last cart')) say('Nothing in your cart yet.'); });
    on('familyBtn', function () { if (!buywalk('show the family list')) say('No family list yet. Say: share my list with family.'); });
    on('histBtn', function () {
      var sec = $('histSec');
      if (sec && !sec.hidden) { sec.scrollIntoView({ block: 'start' }); var h = $('histH'); try { if (h) h.focus({ preventScroll: true }); } catch (e) {} return; }
      try { var H = root.BAIN_HIST; if (H && H.command && H.command('what did I buy last time')) return; } catch (e2) {}
      say('Nothing to buy again yet.');
    });
    on('watchBtn', function () { if (!buywalk('check my watched items')) say('You are not watching anything yet. Say: watch this item.'); });
    // Help and feedback
    on('fbBtn', function () {
      var T = root.BAIN_TURNTALK;
      if (T && T.active && T.active() && T.startFeedback) { T.startFeedback(); return; }
      var t = $('talk'); if (t) t.click();
      // Let listening start, then open the dictation.
      setTimeout(function () { try { if (T && T.startFeedback) T.startFeedback(); } catch (e) {} }, 1600);
    });
    // Build 119: delete my account — same yes/no box (twice) as the
    // voice command "delete my account".
    on('deleteBtn', function () {
      try { if (root.AIN_LEGAL && root.AIN_LEGAL.ask) { root.AIN_LEGAL.ask({ reload: true }); return; } } catch (e) {}
      say('Say delete my account, and I will ask you twice before anything is deleted.');
    });
    on('helpBtn', function () {
      try { var V = root.AIN_VCMD; if (V && V.helpText) { say(V.helpText('button')); return; } } catch (e) {}
      say('Tap Talk and say what you want to buy. You can also say: show my list, take a picture, send feedback, or what can you do.');
    });
  }
  function shareApp() {
    var url = 'https://ain-shop.natimedwed.workers.dev/';
    var text = 'AIN Shop — shop by voice, for blind and low-vision shoppers.';
    if (root.navigator && root.navigator.share) {
      root.navigator.share({ title: 'AIN Shop', text: text, url: url }).catch(function () {});
      say('Pick how to send AIN Shop to them.');
    } else {
      say('Share AIN Shop: ' + url);
      try { var a = root.BAIN_APP; if (a && a.status) a.status(url); } catch (e) {}
    }
    return true;
  }
  // Build 120: the Share and Ask buttons work by voice too.
  function command(raw) {
    var t = String(raw || '').toLowerCase().trim(); if (!t) return null;
    if (/^(share|send) (the |this )?app( with .+)?$/.test(t) || t === 'share ain shop') return shareApp() ? 'share' : null;
    if (/^ask a question$/.test(t) || t === 'i have a question') { say('Ask me — what would you like to know or buy?'); return 'ask'; }
    return null;
  }
  root.BAIN_MENU = { greet: greet, _init: init, command: command, shareApp: shareApp };
  if (root.document) {
    if (root.document.readyState === 'loading') root.document.addEventListener('DOMContentLoaded', init);
    else init();
  }
})(typeof window !== 'undefined' ? window : globalThis);
