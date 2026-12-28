/* AIN Shop — learning his words slowly (test 137, Dec 27 2026). Nati approved Dec 27: "Let's do it."
   Reports: hidden_files/claude-learn-slowly-many-users-2026-12-27.md, claude-learn-accents-2026-12-27.md.

   General rules only (never one item, never an alias table). Every part has a switch.

   1. SWITCHES  flag(name): localStorage 'bain:learn:<name>' = 'on' | 'off' overrides the default.
        readback    off  the live call's own phone read-back "X — right?" (test 136) — off: the AI's own
                         hearing is trusted; the phone only tells it when the written words look garbled
        ownfirst    on   his personal word list (and approved shared fixes) are applied to his words
                         BEFORE any live-call check, and the AI gets the fixed words up front
        silent      on   silent learning on this phone (memory consent only)
        shared      on   download + apply the fixes Nati approved for everyone (/api/hearing-fixes.json)
      'off' on any of them = exactly the test 136 behaviour for that part.

   2. PERSONAL FIRST  ownFix(text): his own words (profilememory.js, memory on only) + the approved
      shared fixes, in ONE pass of hearing.js personalFix. Personal always wins: a shared fix that
      touches any word of a personal fix is left out. A shared fix whose heard words are all real
      words the app knows is never used, unless Nati marked it clear-cut (clear: true).

   3. SILENT LEARNING  observe(transcript, aiQuery): when the AI's search words differ from what the
      transcriber wrote, an UNKNOWN heard word (or two) that SOUNDS like a word the AI searched
      ("edleman" -> "edelman") is a candidate pair. Seen in 3 separate turns (the first + 2 repeats),
      it joins his personal word list (how: 'silent'), the same list "no, I said X" fills (cap 40;
      a learned word never pushes out a word he said or taught). Only with his yes to memory.
      He hears / removes them by voice: "what words have you learned", "forget the word X".

   4. SHARED (test 138 round 2: live + test when the server has HEARING_SHARE=1; OFF on the phone until he says yes, separate from memory): "Help AIN Shop understand
      accents — send anonymous word fixes, no voice, no personal info." Sends ONLY text pairs
      { heard, meant, ok, lang } — never audio, names, emails, addresses, orders or the device's own
      id (a random number; the server keeps only its hash). At most DAILY_MAX pairs a day, each pair
      at most once a day. Nothing reaches other users until Nati says Yes on the admin page.

   Android: rules/HearLearn.kt (the pure parts, parity fixture parity/learn.json). window.BAIN_HEARLEARN */
(function (root) {
  'use strict';
  var KEY = 'bain:learn', SHARE_KEY = 'bain:share-fixes', SHARED_KEY = 'bain:learn:shared', DEV_KEY = 'bain:learn:dev';
  var DEFAULTS = { readback: false, ownfirst: true, silent: true, shared: true };
  var ACTIVATE = 3;            // sightings in separate turns before a candidate is used (the first + 2 repeats)
  var SAME_TURN_MS = 20000;    // the same pair again within 20 s (a retried search) counts once
  var CAND_MAX = 60;           // candidates kept on the phone (oldest dropped first)
  var DAILY_MAX = 20;          // shared pairs sent per device per day
  var SHARED_MAX = 200;        // approved shared fixes used at most
  var SHARED_URL = '/api/hearing-fixes.json', SEND_URL = '/api/hearing-fixes';
  var REFRESH_MS = 6 * 3600 * 1000;

  function ls() { try { return root.localStorage || null; } catch (e) { return null; } }
  function get(k) { try { var s = ls(); return s ? s.getItem(k) : null; } catch (e) { return null; } }
  function set(k, v) { try { var s = ls(); if (s) { if (v == null) s.removeItem(k); else s.setItem(k, v); } } catch (e) {} }

  function flag(name) {
    var v = get('bain:learn:' + name);
    if (v === 'on') return true;
    if (v === 'off') return false;
    return !!DEFAULTS[name];
  }
  function setFlag(name, on) { set('bain:learn:' + name, on == null ? null : on ? 'on' : 'off'); }

  function H() { return root.BAIN_HEARING || null; }
  function PM() { return root.BAIN_PROFILE || null; }
  function norm(s) {
    return String(s == null ? '' : s).toLowerCase().replace(/[\u2019\u2018`]/g, "'").replace(/'/g, '').replace(/[^a-z0-9 ]+/g, ' ').replace(/\s+/g, ' ').trim();
  }
  function words(s) { var n = norm(s); return n ? n.split(' ') : []; }

  // ------------------------------------------------------------ pure (Android parity: HearLearn.kt)
  // How close two spellings sound: -1 = not close, else the distance (smaller = closer).
  function soundClose(h, g) {
    var X = H(); if (!X || !X.editDistance || !X.spell) return -1;
    if (h === g || h.length < 3 || g.length < 3) return -1;
    var sh = X.spell(h), sg = X.spell(g);
    if (h.charAt(0) !== g.charAt(0) && sh.charAt(0) !== sg.charAt(0)) return -1;
    var d = Math.min(X.editDistance(h, g), X.editDistance(sh, sg));
    var lim = Math.max(1, Math.floor(g.length / 3));
    return d <= lim ? d : -1;
  }
  function plain(w) { return !/\d/.test(w) && w.length >= 3; }
  // transcript (what the transcriber wrote) vs query (what the AI searched) -> [{ heard, meant }] (max 3).
  // Only an unknown heard word (or two unknown words in a row) that sounds like query word(s) he did
  // not literally say. A tie between two different meanings learns nothing.
  function pairsFrom(transcript, query) {
    var X = H(); if (!X || !X.isKnown) return [];
    var a = words(transcript), q = words(query);
    if (!a.length || !q.length || a.length > 14 || q.length > 14) return [];
    var inA = {}; a.forEach(function (w) { inA[w] = 1; });
    var qfree = q.map(function (w) { return !inA[w] && plain(w); });
    var out = [], usedQ = {};
    for (var i = 0; i < a.length && out.length < 3; i++) {
      var w = a[i];
      if (!plain(w) || X.isKnown(w)) continue;
      var spans = [[i, i + 1]];
      if (i + 1 < a.length && plain(a[i + 1]) && !X.isKnown(a[i + 1])) spans.unshift([i, i + 2]);
      var cands = [];
      for (var s = 0; s < spans.length; s++) {
        var hj = a.slice(spans[s][0], spans[s][1]).join('');
        for (var j = 0; j < q.length; j++) {
          for (var m = 1; m <= 2 && j + m <= q.length; m++) {
            var okq = true;
            for (var k = 0; k < m; k++) if (!qfree[j + k] || usedQ[j + k]) { okq = false; break; }
            if (!okq) continue;
            var d = soundClose(hj, q.slice(j, j + m).join(''));
            if (d >= 0) cands.push({ d: d, s0: spans[s][0], s1: spans[s][1], j: j, m: m, meant: q.slice(j, j + m).join(' ') });
          }
        }
      }
      if (!cands.length) continue;
      cands.sort(function (x, y) { return x.d - y.d || (y.s1 - y.s0) - (x.s1 - x.s0) || x.j - y.j; });
      var best = cands[0];
      var tie = cands.some(function (c) { return c !== best && c.d === best.d && c.meant !== best.meant; });
      if (tie) continue;
      out.push({ heard: a.slice(best.s0, best.s1).join(' '), meant: best.meant });
      for (var u = 0; u < best.m; u++) usedQ[best.j + u] = 1;
      i = best.s1 - 1;
    }
    return out;
  }
  // Text-only pair safe to keep / send: 1-3 plain words each side, letters only, short. Never a name.
  function cleanPair(p, name) {
    if (!p) return null;
    var h = norm(p.heard), m = norm(p.meant);
    if (!h || !m || h === m) return null;
    if (/\d/.test(h + m) || h.length > 30 || m.length > 30) return null;
    if (h.split(' ').length > 3 || m.split(' ').length > 3) return null;
    var nm = norm(name);
    if (nm && ((' ' + h + ' ').indexOf(' ' + nm + ' ') >= 0 || (' ' + m + ' ').indexOf(' ' + nm + ' ') >= 0)) return null;
    return { heard: h, meant: m };
  }
  // A shared fix may be used: its heard words are not all real words the app knows (unless clear-cut).
  function sharedUsable(f) {
    var X = H(); if (!f || !f.heard || !f.meant || f.off) return false;
    var hw = words(f.heard); if (!hw.length || norm(f.heard) === norm(f.meant)) return false;
    if (f.clear === true) return true;
    return !(X && X.isKnown && hw.every(function (w) { return X.isKnown(w); }));
  }
  // personal + shared -> ONE list; personal wins (a shared fix touching any personal heard word is left out)
  function mergeLists(personal, shared) {
    var mine = (personal || []).filter(function (x) { return x && x.heard && x.meant; });
    var taken = {};
    mine.forEach(function (x) { words(x.heard).forEach(function (w) { taken[w] = 1; }); });
    var out = mine.map(function (x) { return { heard: x.heard, meant: x.meant }; });
    (shared || []).slice(0, SHARED_MAX).forEach(function (f) {
      if (!sharedUsable(f)) return;
      if (words(f.heard).some(function (w) { return taken[w]; })) return;
      out.push({ heard: f.heard, meant: f.meant, shared: true });
    });
    return out;
  }
  // Bare correction (accents report gap: "the pillow" answering a check was never learned): her last
  // line checked his words ("Did you mean …?", "… — right?", "Do you mean …?") and his answer is a
  // short phrase, maybe after "no" — those words are what he meant. Returns them, or null. Whether
  // they are learned is still decided by profilememory correctionPair (unknown word, sounds close).
  var CHECK_Q = /\b(?:did you (?:mean|say)|do you mean|you said|you mean)\b[^?]*\?["'\u201d\u2019]*\s*$/i;
  var TAG_Q = /(?:^|[.!?"'\u201c]\s*)[^?]{0,60}(?:\s[\u2014\u2013-]\s*|,\s*)(?:right|correct)\s*\?["'\u201d\u2019]*\s*$/i;
  function bareCorrection(text, herLine) {
    var her = String(herLine || '').trim();
    if (!her || !(CHECK_Q.test(her) || TAG_Q.test(her))) return null;
    var t = norm(text).replace(/^(?:no|nope|sorry|actually|wait|no no)\s+(?:i want\s+|its\s+|it is\s+)?/, '').trim();
    if (!t) return null;
    var n = t.split(' ').length;
    if (n > 4) return null;
    if (/^(?:yes|yeah|yep|yup|no|nope|ok|okay|sure|right|correct|thats right|that s right|stop|cancel|never mind|nevermind)$/.test(t)) return null;
    if (/\b(?:i said|i meant|i mean)\b/.test(t)) return null;   // the "I said X" rule already has it
    return t;
  }
  // His next words say the last search was wrong ("no", "wrong", "not that", "I said …")
  var WRONG = /^(?:no|nope|nah|wrong|not that|not this|that s wrong|thats wrong|that is wrong|thats not it|that s not it|not what i (?:said|meant|asked)|i said|i meant|i mean)\b/;
  function wrongNext(text) { return WRONG.test(norm(text)); }

  // ------------------------------------------------------------ state (this phone only)
  function blank() { return { v: 1, cand: {}, day: '', sentToday: 0, sent: {} }; }
  function load() {
    var o = null; try { o = JSON.parse(get(KEY) || 'null'); } catch (e) { o = null; }
    var b = blank(); if (!o || typeof o !== 'object') return b;
    if (o.cand && typeof o.cand === 'object') b.cand = o.cand;
    b.day = String(o.day || ''); b.sentToday = Number(o.sentToday) || 0;
    if (o.sent && typeof o.sent === 'object') b.sent = o.sent;
    return b;
  }
  function save(o) { set(KEY, JSON.stringify(o)); }
  function memOn() { var P = PM(); try { return !!(P && P.on && P.on()); } catch (e) { return false; } }
  // test 140 round 2: temporary mode ("don't remember this") — nothing learned, kept or sent
  function tempOn() { var P = PM(); try { return !!(P && P.temporary && P.temporary()); } catch (e) { return false; } }
  function myName() { try { var N = root.BAIN_NAME; return N && N.name ? N.name() || '' : ''; } catch (e) { return ''; } }

  var pend = null;   // { pairs, at } — the last silent pairs, waiting for his next words (ok / wrong)

  // the AI searched `query` for words the transcriber wrote as `transcript`
  // (learns on the phone only with memory on; with accent help on, the pair also waits for its ok flag)
  function observe(transcript, query) {
    if (tempOn()) return null;
    var learn = flag('silent') && memOn(), share = shareOn();
    if (!learn && !share) return null;
    var nm = myName();
    var pairs = pairsFrom(transcript, query).map(function (p) { return cleanPair(p, nm); }).filter(Boolean);
    if (!pairs.length) return { pairs: [], activated: [] };
    var now = Date.now(), act = [];
    pend = share ? { pairs: pairs, at: now } : null;
    if (!learn) return { pairs: pairs, activated: act };
    var st = load();
    pairs.forEach(function (p) {
      var key = p.heard + '>' + p.meant;
      var c = st.cand[key] || (st.cand[key] = { heard: p.heard, meant: p.meant, n: 0, first: now, last: 0 });
      if (c.last && now - c.last < SAME_TURN_MS) return;
      c.n++; c.last = now;
      if (c.n >= ACTIVATE && !c.on) {
        var P = PM(), r = null;
        try { r = P && P.learnWord ? P.learnWord(p.heard, p.meant) : null; } catch (e) { r = null; }
        if (r) { c.on = true; act.push(p); }
      }
    });
    var keys = Object.keys(st.cand);
    if (keys.length > CAND_MAX) {
      keys.sort(function (x, y) { return (st.cand[x].last || 0) - (st.cand[y].last || 0); });
      keys.slice(0, keys.length - CAND_MAX).forEach(function (k) { delete st.cand[k]; });
    }
    save(st);
    return { pairs: pairs, activated: act };
  }
  // his next words: did the search the pairs came from work? (shared learning's success flag)
  function outcome(text) {
    var p = pend; pend = null;
    if (!p || Date.now() - p.at > 600000) return null;
    var ok = !wrongNext(text);
    queueShare(p.pairs, ok);
    return ok;
  }
  function candidates() { var c = load().cand; return Object.keys(c).map(function (k) { return c[k]; }); }
  function clear() { set(KEY, null); pend = null; }

  // ------------------------------------------------------------ 2. personal first
  var sharedMem = null;   // { at, fixes, off }
  function sharedList() {
    if (!flag('shared')) return [];
    if (!sharedMem) { try { sharedMem = JSON.parse(get(SHARED_KEY) || 'null'); } catch (e) { sharedMem = null; } }
    if (!sharedMem || sharedMem.off || !Array.isArray(sharedMem.fixes)) return [];
    return sharedMem.fixes;
  }
  function ownFix(text) {
    var raw = String(text == null ? '' : text).trim();
    var X = H(); if (!raw || !X || !X.personalFix) return { text: raw, changes: [] };
    var mine = []; try { var P = PM(); mine = P && P.wordList ? P.wordList() : []; } catch (e) { mine = []; }
    var list = mergeLists(mine, sharedList());
    if (!list.length) return { text: raw, changes: [] };
    var r = X.personalFix(raw, list);
    var sh = {}; list.forEach(function (x) { if (x.shared) sh[words(x.heard).join(' ')] = 1; });
    r.changes.forEach(function (c) { if (sh[c.from]) c.kind = 'shared'; });
    return r;
  }

  // ------------------------------------------------------------ 4. shared learning (consent OFF by default)
  function shareOn() { return get(SHARE_KEY) === 'yes'; }
  function setShare(v) { set(SHARE_KEY, v ? 'yes' : 'no'); if (!v) { var st = load(); st.sent = {}; save(st); } syncButtons(); return !!v; }
  function deviceId() {
    var d = get(DEV_KEY); if (d && /^[a-f0-9]{32}$/.test(d)) return d;
    var hex = '';
    try { var c = root.crypto; if (c && c.getRandomValues) { var b = new Uint8Array(16); c.getRandomValues(b); for (var i = 0; i < 16; i++) hex += (b[i] + 256).toString(16).slice(1); } } catch (e) { hex = ''; }
    while (hex.length < 32) hex += Math.floor(Math.random() * 16).toString(16);
    set(DEV_KEY, hex); return hex;
  }
  function today() { var d = new Date(Date.now()); return d.getUTCFullYear() + '-' + (d.getUTCMonth() + 1) + '-' + d.getUTCDate(); }
  function appLang() { try { var I = root.BAIN_I18N; var l = I && (typeof I.lang === 'function' ? I.lang() : I.lang); return /^[a-z]{2}$/.test(String(l || '')) ? String(l) : ''; } catch (e) { return ''; } }
  // -> the pairs actually sent (0 when sharing is off)
  function queueShare(pairs, ok) {
    if (!shareOn() || tempOn() || typeof root.fetch !== 'function') return 0;
    var nm = myName(), st = load(), d = today(), out = [];
    if (st.day !== d) { st.day = d; st.sentToday = 0; st.sent = {}; }
    (pairs || []).forEach(function (p) {
      var c = cleanPair(p, nm); if (!c) return;
      var k = c.heard + '>' + c.meant;
      if (st.sent[k] || st.sentToday >= DAILY_MAX) return;
      st.sent[k] = 1; st.sentToday++;
      out.push({ heard: c.heard, meant: c.meant, ok: ok !== false, lang: appLang() });
    });
    save(st);
    if (!out.length) return 0;
    try { root.fetch(SEND_URL, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ device: deviceId(), pairs: out }), keepalive: true }).catch(function () {}); } catch (e) {}
    return out.length;
  }
  // approved fixes for everyone (only what Nati said Yes to); cached on the phone between visits
  var loadingAt = 0;
  function loadShared(force) {
    if (!flag('shared') || typeof root.fetch !== 'function') return null;
    var now = Date.now();
    if (!force && loadingAt && now - loadingAt < REFRESH_MS) return null;
    loadingAt = now;
    try {
      return root.fetch(SHARED_URL, { method: 'GET' }).then(function (r) { return r && r.ok ? r.json() : null; }).then(function (j) {
        if (!j || typeof j !== 'object') return null;
        var fixes = (Array.isArray(j.fixes) ? j.fixes : []).filter(function (f) { return f && typeof f.heard === 'string' && typeof f.meant === 'string'; })
          .slice(0, SHARED_MAX).map(function (f) { return { id: f.id, heard: norm(f.heard), meant: norm(f.meant), clear: f.clear === true }; });
        sharedMem = { at: Date.now(), off: j.off === true, fixes: fixes };
        set(SHARED_KEY, JSON.stringify(sharedMem));
        return sharedMem;
      }).catch(function () { return null; });
    } catch (e) { return null; }
  }
  function setSharedForTest(obj) { sharedMem = obj; }

  // ------------------------------------------------------------ voice (commands.js table, every mode)
  var ASK_LINE = 'Help AIN Shop understand accents? It sends anonymous word fixes — no voice, no personal info. You can turn it off any time. Yes or no?';
  var ASK_MS = 120000;
  var asking = 0;
  var RE_ON = /^(?:(?:please )?(?:help ain shop|help ayin shop|help the app) understand (?:my )?accents?|(?:turn on|switch on|start) (?:accent help|sharing (?:my )?word fixes|word fix sharing)|share (?:my )?word fixes|send (?:my )?word fixes)$/;
  var RE_OFF = /^(?:(?:turn off|switch off|stop) (?:accent help|sharing (?:my )?word fixes|word fix sharing)|(?:stop|dont|do not) (?:share|send|sending|sharing) (?:my )?word fixes|accent help off)$/;
  var RE_LIST = /^(?:what words (?:have you learned|did you learn|do you fix(?: for me)?|are you fixing)|which words (?:have you learned|do you fix(?: for me)?)|read (?:me )?(?:my )?(?:word fixes|learned words))$/;
  var RE_STATUS = /^(?:is accent help on|am i sharing (?:my )?word fixes|are (?:my )?word fixes shared)$/;
  function strip(t) { return t.replace(/^(?:(?:ok|okay|hey|ain shop|ayin shop|so|and) )+/, '').replace(/(?: please| thanks| thank you)+$/, '').trim(); }
  function yesNo(t) { var P = PM(); try { return P && P.yesNo ? P.yesNo(t) : null; } catch (e) { return null; } }
  function say(line, speak) {
    if (!line) return;
    if (typeof speak === 'function') { try { speak(line); return; } catch (e) {} }
    var R = root.__AIN_ROUTE_SPEAK; if (typeof R === 'function') { try { R(line); return; } catch (e) {} }
    try { var A = root.BAIN_APP; if (A) { A.status(line); A.announce(line); } } catch (e) {}
  }
  function listLine() {
    var P = PM(), w = [];
    try { w = P && P.wordList ? P.wordList() : []; } catch (e) { w = []; }
    if (!memOn()) return 'Memory is off, so I am not learning your words. Say "turn on memory" if you want me to.';
    if (!w.length) return 'I have not learned any of your words yet.';
    var learned = w.filter(function (x) { return x.how === 'silent'; }).length;
    return 'Words I fix for you: ' + w.slice(-8).map(function (x) { return x.heard + ' means ' + x.meant; }).join(', ') + '.' +
      (learned ? ' ' + learned + ' of them I learned by myself.' : '') + ' To remove one, say forget the word, and the word.';
  }
  function askPending() { return !!(asking && Date.now() - asking < ASK_MS); }
  function command(raw, speak) {
    var t = strip(norm(raw)); if (!t) return null;
    if (askPending()) {
      var yn = yesNo(t);
      if (yn) { asking = 0; setShare(yn === 'yes'); say(yn === 'yes' ? 'Thanks. I\'ll send word fixes only — never your voice, name or anything personal. Say "stop sharing word fixes" to turn it off.' : 'Okay, nothing is sent.', speak); return 'share-' + yn; }
      asking = 0;
    }
    if (RE_ON.test(t)) { if (shareOn()) { say('Accent help is already on.', speak); return 'share-on'; } asking = Date.now(); say(ASK_LINE, speak); return 'share-ask'; }
    if (RE_OFF.test(t)) { setShare(false); say('Okay, I stopped sending word fixes.', speak); return 'share-off'; }
    if (RE_STATUS.test(t)) { say(shareOn() ? 'Yes, accent help is on: I send anonymous word fixes, no voice, no personal info.' : 'No, accent help is off. Nothing is sent.', speak); return 'share-status'; }
    if (RE_LIST.test(t)) { say(listLine(), speak); return 'words'; }
    return null;
  }

  // ------------------------------------------------------------ Settings buttons (pages/index.html #shareSec)
  function syncButtons() {
    try {
      var d = root.document; if (!d || !d.querySelectorAll) return;
      var on = shareOn();
      Array.prototype.forEach.call(d.querySelectorAll('[data-sharefix]') || [], function (b) { b.setAttribute('aria-pressed', String((b.getAttribute('data-sharefix') === 'on') === on)); });
    } catch (e) {}
  }
  function bind() {
    try {
      var d = root.document; if (!d || !d.querySelectorAll) return;
      Array.prototype.forEach.call(d.querySelectorAll('[data-sharefix]') || [], function (b) {
        b.addEventListener('click', function () { var on = b.getAttribute('data-sharefix') === 'on'; setShare(on); say(on ? 'Accent help is on. Only word fixes are sent — no voice, no personal info.' : 'Accent help is off. Nothing is sent.'); });
      });
      syncButtons();
    } catch (e) {}
    try { if (typeof root.setTimeout === 'function') root.setTimeout(function () { loadShared(false); }, 3000); } catch (e) {}
  }

  var api = {
    KEY: KEY, SHARE_KEY: SHARE_KEY, SHARED_KEY: SHARED_KEY, DEFAULTS: DEFAULTS, ACTIVATE: ACTIVATE, CAND_MAX: CAND_MAX, DAILY_MAX: DAILY_MAX, ASK_LINE: ASK_LINE,
    // switches
    flag: flag, setFlag: setFlag,
    // pure (Android parity)
    pairsFrom: pairsFrom, cleanPair: cleanPair, sharedUsable: sharedUsable, mergeLists: mergeLists, wrongNext: wrongNext, soundClose: soundClose, norm: norm, bareCorrection: bareCorrection,
    // state
    observe: observe, outcome: outcome, candidates: candidates, clear: clear, ownFix: ownFix, sharedList: sharedList,
    shareOn: shareOn, setShare: setShare, queueShare: queueShare, loadShared: loadShared, _setShared: setSharedForTest,
    command: command, askPending: askPending, listLine: listLine
  };
  root.BAIN_HEARLEARN = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  if (typeof root.document !== 'undefined' && root.document) {
    if (root.document.readyState === 'loading' && root.document.addEventListener) root.document.addEventListener('DOMContentLoaded', bind);
    else bind();
  }
})(typeof window !== 'undefined' ? window : globalThis);
