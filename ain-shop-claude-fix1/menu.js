/* AIN Shop — main screen buttons (build 120 layout, Dec 14 2026).
   Front page: greeting, the fixed big talk button (never moves),
   wide Search, then Take a picture / Ask a question / Share /
   Shopping list. Everything else lives in the SIDEBAR behind the
   three-line Menu button, grouped in sections (My shopping ·
   Stores and deals · Help and feedback · Settings), each a
   VoiceOver rotor heading. Every button does exactly what its
   voice command does — dispatched through BAIN_COMMANDS.handle
   (the one command table) or the same handler as before — so
   button and voice never drift apart. */
(function (root) {
  'use strict';
  function $(id) { return root.document ? root.document.getElementById(id) : null; }
  // Test 128 (two voice options): a live call (the better voice) is "on"
  // too. While one runs, a button asks in THAT voice and never taps talk —
  // a tap on talk would end the call.
  function liveOn() { try { var A = root.BAIN_AI; return !!(A && A.active && A.active()); } catch (e) { return false; } }
  function voiceOn() { try { var T = root.BAIN_TURNTALK; if (T && T.active && T.active()) return true; } catch (e) {} return liveOn(); }
  function say(text) {
    if (liveOn()) { try { root.BAIN_AI.sayLine(text); return; } catch (eL) {} }
    try { var T = root.BAIN_TURNTALK; if (T && T.speak) { T.speak(text); return; } } catch (e) {}
    try { var a = root.BAIN_APP; if (a) { if (a.status) a.status(text); if (a.announce) a.announce(text); if (a.sayNative) a.sayNative(text); } } catch (e2) {}
  }
  function greet() {
    var el = $('greetLine'); if (!el) return;
    var name = '';
    // Build 122: bain:name holds JSON ({name, asked, …}) — reading it
    // raw put the JSON itself on screen instead of the name.
    try { name = (root.BAIN_NAME && (root.BAIN_NAME.currentName || root.BAIN_NAME.name)()) || ''; } catch (e) {}   // test 138: the one name source (screen = spoken = saved)
    if (!name) {
      try {
        var raw = JSON.parse(root.localStorage.getItem('bain:name') || 'null');
        if (raw && typeof raw.name === 'string') name = raw.name;
      } catch (e2) {}
    }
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
  // A sidebar/front button speaks its voice command through the one
  // command table, exactly as if the words were typed or said.
  function dispatch(text, fallback) {
    try { var C = root.BAIN_COMMANDS; if (C && C.handle && C.handle(text, 'typed')) return true; } catch (e) {}
    if (buywalk(text)) return true;
    if (fallback) say(fallback);
    return false;
  }
  // ---- sidebar (the three-line Menu button) ----
  var sideFocusReturn = true;
  function sideOpen() { var d = $('sideDlg'); return !!(d && (d.open || d.getAttribute('data-open') === '1')); }
  function openSide() {
    var d = $('sideDlg'); if (!d) return false;
    if (!sideOpen()) {
      if (d.showModal) { try { d.showModal(); } catch (e) { d.setAttribute('open', ''); } }
      else d.setAttribute('open', '');
      d.setAttribute('data-open', '1');
    }
    var b = $('moreBtn'); if (b) b.setAttribute('aria-expanded', 'true');
    var h = $('sideH'); try { if (h) h.focus({ preventScroll: true }); } catch (e2) {}
    return true;
  }
  function closeSide(returnFocus) {
    var d = $('sideDlg'); if (!d || !sideOpen()) return false;
    sideFocusReturn = returnFocus !== false;
    if (d.close && d.open) { try { d.close(); } catch (e) {} }
    d.removeAttribute('open'); d.setAttribute('data-open', '0');
    var b = $('moreBtn'); if (b) b.setAttribute('aria-expanded', 'false');
    if (sideFocusReturn && b) { try { b.focus({ preventScroll: true }); } catch (e2) {} }
    return true;
  }
  // Ask-then-listen buttons (Call a store, Gift finder): same shape
  // as Email us feedback — start listening, then speak the question.
  function askThenListen(question) {
    if (voiceOn()) { say(question); return; }
    var t = $('talk'); if (t) t.click();
    setTimeout(function () { say(question); }, 1600);
  }
  // Build 128 (Nati's Dec 21 video 2: "Or type what you want" sat cut at
  // the edge above the talk button): typing is folded away behind its own
  // explicit "Type instead" button. Only a tap on THAT button opens the
  // box — whole, scrolled clear of the talk button — and puts the cursor
  // in it (he chose to type). A second tap folds it away. Nothing else
  // ever opens it or the keyboard.
  function toggleTyping() {
    var b = $('typeShow'), f = $('typeForm'), inp = $('typeIn');
    if (!b || !f) return 'none';
    var open = !!f.hidden;
    f.hidden = !open;
    b.setAttribute('aria-expanded', open ? 'true' : 'false');
    b.textContent = open ? 'Close typing' : 'Type instead';
    if (!open) return 'closed';
    try { f.scrollIntoView({ block: 'center' }); } catch (e) { try { f.scrollIntoView(); } catch (e2) {} }
    if (inp) { try { inp.focus({ preventScroll: true }); } catch (e3) { try { inp.focus(); } catch (e4) {} } }
    return 'open';
  }
  // Build 128: Search = voice search. Not listening yet → the same as
  // tapping the big talk button (its greeting asks what to buy).
  // Already listening → just ask what to search for; the mic stays on.
  function searchByVoice() {
    if (voiceOn()) { say('What would you like to search for?'); return 'asked'; }   // test 128: a live call too — never ends it
    var t = $('talk'); if (t) { t.click(); return 'listening'; }
    say('Tap the big talk button and say what you want to buy.');
    return 'none';
  }
  function init() {
    greet();
    on('typeShow', toggleTyping);
    // Build 120: Settings voice/wake-word buttons say their voice words.
    try {
      var vb = root.document.querySelectorAll('[data-voicecmd]');
      Array.prototype.forEach.call(vb, function (b) {
        b.addEventListener('click', function () { dispatch(b.getAttribute('data-voicecmd')); });
      });
    } catch (e) {}
    // The three-line Menu button opens the sidebar (grouped
    // sections). Older pages without the sidebar keep the old
    // More options behaviour (the settings dialog).
    on('moreBtn', function () {
      if (sideOpen()) { closeSide(true); return; }
      if (openSide()) return;
      var a = root.BAIN_APP;
      if (a && a.openLang) { a.openLang(); setTimeout(function () { var h = $('setH'); try { if (h) h.focus({ preventScroll: true }); } catch (e) {} }, 60); }
    });
    on('sideClose', function () { closeSide(true); });
    var dlg = $('sideDlg');
    if (dlg && dlg.addEventListener) {
      // Choosing anything in the sidebar closes it FIRST (capture,
      // before the button's own handler), so the answer, the next
      // dialog (Settings, delete) and focus all land on the page,
      // never trapped inside the closing drawer. Esc is the native
      // dialog cancel: focus returns to the Menu button.
      dlg.addEventListener('click', function (e) {
        var el = e.target;
        while (el && el !== dlg && !(el.tagName === 'BUTTON' || el.tagName === 'A')) el = el.parentNode;
        if (el && el !== dlg && el.id !== 'sideClose') closeSide(false);
      }, true);
      dlg.addEventListener('close', function () {
        var b = $('moreBtn'); if (b) b.setAttribute('aria-expanded', 'false');
        if (sideFocusReturn && b) { try { b.focus({ preventScroll: true }); } catch (e) {} }
        sideFocusReturn = true;
      });
      dlg.addEventListener('keydown', function (e) {
        if (e.key === 'Escape' || e.key === 'Esc') { e.preventDefault(); closeSide(true); }
      });
    }
    // Front page Search (build 128, Dec 21 video): a voice app never
    // forces typing — Search starts LISTENING, exactly like the big
    // talk button, ready for what to buy. It never focuses the type
    // box and never opens the keyboard. Typing happens only when the
    // person picks the clearly labelled type box ("Or type what you
    // want", below the buttons) themself.
    on('searchBtn', searchByVoice);
    // Build 128: the greeting on screen follows the saved name — it
    // used to be drawn once at page start, so a name said in the first
    // conversation (or saved in Settings) never showed until a reload.
    try {
      root.addEventListener('bain:namechange', greet);
      root.addEventListener('pageshow', greet);
      root.addEventListener('storage', function (e) { if (!e || !e.key || e.key === 'bain:name') greet(); });
    } catch (eG) {}
    // Build 128: the caption bar is capped lower on phones (so it never
    // squeezes the big buttons out); keep its newest words in view.
    try {
      var cb = $('captionBar');
      if (cb && root.MutationObserver) new root.MutationObserver(function () { cb.scrollTop = cb.scrollHeight; }).observe(cb, { childList: true, characterData: true, subtree: true });
    } catch (eC) {}
    // Front page grid (Take a picture is camBtn, wired by show.js
    // as before). Shopping list is on the front page AND in the
    // sidebar (sbListBtn) — same words, same answer.
    on('listBtn', function () { if (!buywalk('show my list')) say('Your list is empty. Say what you want to add.'); });
    on('sbListBtn', function () { if (!buywalk('show my list')) say('Your list is empty. Say what you want to add.'); });
    // Ask a question: starts the chosen voice (the talk button's own path);
    // while one is already on it asks instead of switching it off.
    on('askBtn', function () { if (voiceOn()) { say('What would you like to ask?'); return; } var t = $('talk'); if (t) t.click(); });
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
    on('weeklyBtn', function () { dispatch('buy my weekly shop', 'Your weekly shop comes from Buy again. Buy a few usual things first, then say: buy my weekly shop.'); });
    on('remindBtn', function () { dispatch('what are my reminders', 'You have no reminders set. Say: remind me to buy milk tomorrow.'); });
    // Build 121: buttons for the commands that had none (#9). Each
    // dispatch phrase is the exact voice command, through the one
    // command table, so button and voice do the same thing.
    on('recipeBtn', function () { askThenListen('What dish? Say, for example: recipe for chicken soup, and I will put the ingredients on your list.'); });
    on('spentBtn', function () { dispatch('how much did i spend this month', 'I have no spending recorded on this phone yet.'); });
    // Stores and deals (Scan barcode / Track / Return keep their
    // own wiring in barcode.js / orders.js, ids unchanged).
    on('saleBtn', function () { dispatch("what's on sale", "I could not check what's on sale just now."); });
    on('roundupBtn', function () { dispatch('daily roundup', 'You are not watching anything yet, so there is no roundup. Say: watch this item.'); });
    on('couponBtn', function () { dispatch('find me a coupon', 'Search for something first, then ask me for a coupon.'); });
    on('nearBtn', function () { dispatch('stores near me', 'I need your ZIP code to find stores near you. Say: my ZIP code is, then the number.'); });
    on('callBtn', function () { askThenListen('Which store should I call? Say its name, like: call Walmart.'); });
    on('cheaperBtn', function () { dispatch('find me a cheaper one', 'Search for something first, then ask me to find a cheaper one.'); });
    on('compareBtn', function () { dispatch('compare these side by side', 'Search for something first — I need at least two results to compare.'); });
    on('reviewsBtn', function () { dispatch('what are the reviews', 'Search for something first, then ask me what buyers say about it.'); });
    on('kosherBtn', function () { dispatch('what kosher symbol does this have', 'Search for it first, then ask me about its kosher symbol.'); });
    on('giftBtn', function () { askThenListen('Who is the gift for? Say, for example: a gift for my wife.'); });
    // Help and feedback + Settings extras.
    on('tourBtn', function () { dispatch('replay the tour', 'Tap the big Talk button and say what you want to buy.'); });
    on('sizesBtn', function () { dispatch('what are my sizes', 'No sizes saved yet. Say: my shirt size is large, and I will remember it on this phone.'); });
    on('sbLangBtn', function () {
      var a = root.BAIN_APP;
      if (a && a.openLang) { a.openLang(); setTimeout(function () { var h = $('langTitle'); try { if (h) h.focus({ preventScroll: true }); } catch (e) {} }, 60); }
    });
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
  root.BAIN_MENU = { greet: greet, _init: init, searchByVoice: searchByVoice, toggleTyping: toggleTyping, command: command, shareApp: shareApp, openSide: openSide, closeSide: closeSide, sideOpen: sideOpen, dispatch: dispatch };
  if (root.document) {
    if (root.document.readyState === 'loading') root.document.addEventListener('DOMContentLoaded', init);
    else init();
  }
})(typeof window !== 'undefined' ? window : globalThis);
