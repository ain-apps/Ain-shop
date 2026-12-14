/* AIN Shop — call the store by voice (v36).
   "Call Walmart" — the store's public phone number, from the store directory (verified numbers) or the live store
   lookup. On the website a tap on the call link dials; in the iPhone wrapper the tel: link is handed to the Phone app
   (the wrapper already opens any non-http(s) scheme with UIApplication.shared.open — no wrapper change needed). A
   store with no public number (eBay, Etsy, Wayfair) says so plainly instead of dialing a made-up number.
   window.BAIN_CALL */
(function (root) {
  'use strict';
  function info() { return root.BAIN_STOREINFO || null; }
  // Build 121: "call a store" used to parse "a" as the store name and
  // dial Amazon's number ("Calling A at …", because the directory's
  // prefix match finds Amazon for "a"). Articles and generic words
  // are not a store name: strip a/an/the/my and a trailing "store",
  // and treat a name that is only store/shop (or nothing) as no name.
  function cleanName(raw) {
    var n = String(raw || '').toLowerCase().replace(/[.!?]+$/, '').replace(/\s+/g, ' ').trim();
    n = n.replace(/^(?:a|an|the|my)\s+/, '').replace(/\s+store$/, '').replace(/^(?:a|an|the|my)\s+/, '').trim();
    return n;
  }
  function isGeneric(name) {
    return !name || /^(a|an|the|my|store|shop|stores|shops)$/.test(name);
  }
  // A name the app actually knows as a store (directory or the
  // favorites known list) — used only to hear the answer to
  // "Which store?", so a fresh search is never stolen as a store.
  function knownStore(name) {
    if (!name || name.length < 3 || isGeneric(name)) return false;
    var SI = info();
    if (SI && SI.find && SI.find(name)) return true;
    var F = root.BAIN_FAVORITES;
    if (F && F.KNOWN_STORES && F.normalize) {
      var want = F.normalize(name).toLowerCase();
      for (var i = 0; i < F.KNOWN_STORES.length; i++) {
        if (F.normalize(F.KNOWN_STORES[i]).toLowerCase() === want) return true;
      }
    }
    return false;
  }
  // {display, tel} for a store name, or null when no public number is known — never a made-up number
  function numberFor(name) {
    if (isGeneric(cleanName(name))) return null;
    var SI = info(); if (!SI) return null;
    if (SI.phoneFor) { var p = SI.phoneFor(name); if (p) return p; }
    return null;
  }
  var pendingAskAt = 0;   // while "Which store?" is open (see command)
  function callStore(name) {
    // The live-call AI tool lands here directly: a generic name asks
    // which store (and the answer is heard by command) — never dials.
    if (isGeneric(cleanName(name))) {
      pendingAskAt = Date.now();
      return { error: 'which_store', note: 'Which store? Say the store name, like Walmart.' };
    }
    var n = numberFor(name);
    if (!n) return { error: 'no_number', note: 'I do not have a public phone number for ' + (name || 'that store') + ' — their help is on their website.' };
    try { root.location.href = 'tel:' + n.tel; } catch (e) { return { error: 'could_not_dial', number: n.display }; }
    return { ok: true, store: name, number: n.display, note: 'Calling ' + name + ' at ' + n.display + '.' };
  }
  // the on-screen call link for a store (an <a href="tel:…">), or null when there is no public number
  function link(name) {
    var n = numberFor(name); if (!n || typeof document === 'undefined') return null;
    var a = document.createElement('a'); a.href = 'tel:' + n.tel; a.className = 'storeCall'; a.textContent = 'Call ' + (name || '') + ': ' + n.display; return a;
  }
  function speakLine(line) {
    try { if (root.__AIN_ROUTE_SPEAK) root.__AIN_ROUTE_SPEAK(line); } catch (e) {}
    var A = root.BAIN_APP;
    if (A) { try { A.status(line); A.announce(line); if (!root.__AIN_ROUTE_SPEAK) A.sayNative(line); } catch (e2) {} }
  }
  function doCall(name) {
    var F = root.BAIN_FAVORITES;
    if (F && F.normalize) name = F.normalize(name);
    speakLine(callStore(name).note);
    return 'call';
  }
  // While "Which store?" is open (build 121). The next words reach
  // command() through the command table in every mode (typed / turn /
  // call transcript); only a known store name is taken as the answer,
  // anything else clears the question and falls through untouched.
  // Build 120: "call Walmart" works in typed/turn/call (was live-call
  // tool + button only). Speaks the number, then dials via tel:.
  // Build 121: no real store named ("call a store", "call the shop")
  // asks "Which store?" instead of dialing a made-up match.
  function command(raw) {
    var text = String(raw || '').toLowerCase().replace(/\s+/g, ' ').trim();
    if (!text) return null;
    if (pendingAskAt && Date.now() - pendingAskAt < 90000 && !/^call\b/.test(text)) {
      var answer = cleanName(text.replace(/^please\s+/, ''));
      pendingAskAt = 0;
      if (knownStore(answer)) return doCall(answer);
      if (isGeneric(answer)) { pendingAskAt = Date.now(); speakLine('Which store? Say the store name, like Walmart.'); return 'ask'; }
      return null;   // a fresh request/search — never stolen
    }
    pendingAskAt = 0;
    var m = /^(?:please\s+)?call(?:\s+(.+?))?$/.exec(text);
    if (!m) return null;
    var name = cleanName(m[1] || '');
    if (/^(me|us|person|someone|help|support)$/.test(name)) return null;
    if (isGeneric(name)) {
      pendingAskAt = Date.now();
      speakLine('Which store? Say the store name, like Walmart.');
      return 'ask';
    }
    return doCall(name);
  }
  root.BAIN_CALL = { numberFor: numberFor, callStore: callStore, link: link, command: command,
    cleanName: cleanName, _pendingAsk: function () { return !!pendingAskAt; } };
  if (typeof module !== 'undefined' && module.exports) module.exports = root.BAIN_CALL;
})(typeof window !== 'undefined' ? window : globalThis);
