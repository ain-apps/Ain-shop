/* AIN Shop — greet the user by name (live since v48, Dec 10 2026).
   The person is asked once, "What's your name?", and the name is kept
   ON THIS PHONE ONLY, in localStorage under the namespaced key
   'bain:name' — exactly like the ZIP code ('bain:loc') and the Buy
   again history ('bain:history'). It is NEVER sent to any server:
   - name.js has no fetch, no sendBeacon, no XMLHttpRequest at all.
   - forAI() returns '' on purpose: the AI's instructions never carry
     the name (the Realtime greeting therefore never says it — the
     phone's own voice says the greeting locally instead, ai.js).
   - turntalk.js intercepts the spoken name answer before any turn
     runs, so the name never reaches /api/ai/turn in a request body.
   - ai.js intercepts name words in a live call the same way, before
     userTurn / sendText hand anything to the server.
   - The name is never written into ai.js's trace log (st.log) or the
     /api/ai/fail upload, and never into month memory or D1.
   - "Delete AIN Shop data on this phone" (legal-common.js clearAll,
     localStorage.clear()) erases it with everything else.
   First name only. "Skip" (or "I don't want to say") works fine —
   the app then greets without a name and never asks again. Change /
   forget it any time by voice ("change my name", "forget my name")
   or in Settings (the name field in the language dialog).
   The greeting itself is 2–3 seconds of speech, which doubles as
   warm-up time: by the time it finishes, the listener is live, the
   wake lock is held, the voices are loaded and the idle/watchdog
   timers are armed (turntalk.js micLive; ai.js opened()).
   BARGE-IN (Dec 10, user: "it must be interruptible"): the greeting
   is spoken through the same speech path as every other line
   (BAIN_CONVO.speak in turntalk, sayNative in ai.js), while the mic
   is ALREADY live — so the existing barge-in rules apply unchanged:
   in turntalk, interim/final transcripts call bargeIn() first, which
   cancels speechSynthesis the moment real words arrive (isEchoOf
   keeps the app's own greeting from counting as the person's words);
   in ai.js, speech_started cancels the local greeting when the noise
   gate hears a real nearby voice, and the transcript echo guard drops
   the greeting heard back. The greeting never disarms the watchdog
   and never runs a turn: it is a system line (session.sysLine in
   turntalk, st.localGreetText in ai.js). The person's words after the
   interruption run as a normal request — nothing is swallowed.
   window.BAIN_NAME */
(function (root) {
  'use strict';
  var KEY = 'bain:name';

  function store() { try { return root.localStorage || null; } catch (e) { return null; } }
  function read() {
    var ls = store(); if (!ls) return { name: null, asked: false, skipped: false, asks: 0 };
    try {
      var o = JSON.parse(ls.getItem(KEY) || 'null');
      if (o && typeof o === 'object') return { name: typeof o.name === 'string' ? o.name : null, asked: !!o.asked, skipped: !!o.skipped, asks: typeof o.asks === 'number' ? o.asks : (o.asked ? 1 : 0), confirmed: !!o.confirmed, recheck: !!o.recheck };
    } catch (e) {}
    return { name: null, asked: false, skipped: false, asks: 0, confirmed: false, recheck: false };
  }
  // Build 128: tell the page the saved name changed, so the on-screen
  // "Hello, <name>" updates at once (menu.js). Stays on this phone: a
  // plain in-page event, nothing is sent anywhere.
  function changed() {
    try {
      if (typeof root.dispatchEvent !== 'function') return;
      var ev = typeof root.CustomEvent === 'function' ? new root.CustomEvent('bain:namechange') : null;
      if (ev) root.dispatchEvent(ev);
    } catch (e) {}
  }
  function write(o) { var ls = store(); if (!ls) return false; try { ls.setItem(KEY, JSON.stringify(o)); changed(); return true; } catch (e) { return false; } }
  function get() { return read(); }
  function name() { return read().name; }
  // Test 138 (Rule 5, Nati decision 1): ONE name source. The header, the greeting, "what's my
  // name" and the saved value all read currentName() — first name only (cleanName keeps one word).
  function currentName() { var n = read().name; return n ? (cleanName(n) || null) : null; }
  // A name saved before test 138 (never read back + confirmed) is checked ONCE: "Is your name
  // still Charlie?". Asked once only — answered or not, it is never asked again.
  function needsRecheck() { var o = read(); return !!o.name && !o.confirmed && !o.recheck; }
  function noteRecheck() { var o = read(); if (!o.name) return false; o.recheck = true; return write(o); }
  function markConfirmed() { var o = read(); if (!o.name) return false; o.confirmed = true; o.recheck = true; return write(o); }
  function recheckLine(lang, nm) {
    nm = nm == null ? currentName() : nm;
    return lang2(lang) === 'he' ? 'שלום ' + nm + '. השם שלך עדיין ' + nm + '? אמרו כן, או אמרו את השם שלכם.'
      : 'Hello, ' + nm + '. Is your name still ' + nm + '? Say yes, or tell me your name.';
  }
  function has() { return !!read().name; }
  function asked() { return read().asked; }
  function skipped() { return !!read().skipped; }
  // Build 122 (no name greeting, Dec 14 night): an explicit "skip" is
  // respected forever, but shopping instead of answering (or a greeting
  // that was cut before it sounded) must not burn the one ask for good —
  // that left the name unknown and every later greeting nameless. Ask
  // again on a later open, at most twice in total, then stop asking.
  // Test 133 (Nati, Dec 24): with no saved name the name question is ALWAYS
  // asked (the old cap of two asks left a new phone / the test site nameless
  // for good). An explicit "skip" is still respected: never asked again.
  function shouldAsk() { var o = read(); return !o.name && !o.skipped; }
  function noteAsk() { var o = read(); write({ name: o.name || null, asked: true, skipped: !!o.skipped, asks: (o.asks || 0) + 1, at: o.at || Date.now(), confirmed: !!o.confirmed, recheck: !!o.recheck }); return true; }
  function save(n) {
    var c = cleanName(n); if (!c) return null;
    write({ name: c, asked: true, skipped: false, asks: read().asks || 0, at: Date.now(), confirmed: true, recheck: true });   // test 138: a name saved now was read back + confirmed (or typed in Settings)
    return c;
  }
  function saveSkip() { write({ name: null, asked: true, skipped: true, asks: read().asks || 0, at: Date.now() }); return true; }
  function markAsked() { var o = read(); write({ name: o.name || null, asked: true, skipped: !!o.skipped, asks: o.asks || 0, at: o.at || Date.now(), confirmed: !!o.confirmed, recheck: !!o.recheck }); return true; }
  function clear() { var ls = store(); if (!ls) return false; try { ls.removeItem(KEY); changed(); return true; } catch (e) { return false; } }

  // ---- the name itself: first name only ----
  // test 136: + the common bare acks ("yeah" said to "X — right?" was taken as the name "Yeah")
  var STOP = { skip: 1, name: 1, shop: 1, ain: 1, hello: 1, hi: 1, yes: 1, no: 1, yeah: 1, yep: 1, yup: 1, ok: 1, okay: 1, sure: 1, right: 1, correct: 1, nope: 1, nah: 1, hey: 1, please: 1, thanks: 1, thank: 1, you: 1, me: 1, my: 1, the: 1, a: 1, an: 1, it: 1, is: 1, am: 1, call: 1, buy: 1, search: 1, find: 1, want: 1, need: 1, like: 1, would: 1, looking: 1 };
  function cleanName(raw) {
    if (raw == null) return null;
    var w = String(raw).trim().split(/\s+/)[0] || '';
    w = w.replace(/^[^A-Za-z\u05d0-\u05ea\u0600-\u06ff\u00c0-\u024f]+|[^A-Za-z\u05d0-\u05ea\u0600-\u06ff\u00c0-\u024f]+$/g, '');
    if (w.length < 2 || w.length > 30) return null;
    try { if (!/^[\p{L}][\p{L}'\-]*$/u.test(w)) return null; } catch (e) { if (!/^[A-Za-z\u05d0-\u05ea]+[A-Za-z\u05d0-\u05ea'\-]*$/.test(w)) return null; }
    if (/\d/.test(w)) return null;
    if (STOP[w.toLowerCase()]) return null;
    return w;
  }
  function norm(s) {
    try { return String(s == null ? '' : s).toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9\u05d0-\u05ea\u0600-\u06ff\u00c0-\u024f\s']/g, ' ').replace(/\s+/g, ' ').trim(); }
    catch (e) { return String(s == null ? '' : s).toLowerCase().replace(/[^a-z0-9\s']/g, ' ').replace(/\s+/g, ' ').trim(); }
  }
  // a shopping request said instead of a name ("I want milk", "אני רוצה חלב"):
  // not a name at all — the turn goes ahead as a search, and the ask is
  // marked done so the app does not nag on every open.
  var DEFLECT = [/^i want\b/, /^i need\b/, /^i would like\b/, /^i m looking for\b/, /^i am looking for\b/, /^looking for\b/, /^find\b/, /^search\b/, /^buy\b/, /^get me\b/, /^show me\b/, /אני רוצה/, /אני צריך/, /אני מחפש/, /^מחפש/, /^רוצה לקנות/, /^חפש/];
  function isDeflect(text) { var t = norm(text); return DEFLECT.some(function (re) { return re.test(t); }); }
  function parseName(text) {
    if (!text) return null;
    if (isDeflect(text)) return null;
    var s = String(text).trim();
    // strip the lead-in, then take the first word that is left
    s = s.replace(/^(my name is|my name's|name is|call me|i'm|i am|it is|it's|this is|just)\s+/i, '');
    s = s.replace(/^(שמי|שם שלי הוא|שם שלי|קוראים לי|קורא לי|אני)\s+/, '');
    return cleanName(s);
  }
  var SKIP_RE = [/^skip/, /don'?t want to say/, /do not want to say/, /rather not say/, /prefer not to say/, /not saying/, /don'?t tell/, /no name/, /no thanks/, /דלג/, /לא רוצה לומר/, /לא רוצה להגיד/, /מעדיף לא לומר/, /מעדיפה לא לומר/, /בלי שם/, /לא רוצה להגיד את השם/];
  function isSkip(text) { var t = norm(text); return SKIP_RE.some(function (re) { return re.test(t); }); }

  // classify(text, opts) — what the words mean about the name.
  // opts: { expecting: bool (the app just asked "What's your name?"), has: bool }
  // -> { kind: 'set'|'skip'|'clear'|'change'|'ask'|'none', name: string|null }
  function classify(text, opts) {
    opts = opts || {};
    var t = norm(text || '');
    if (!t) return { kind: 'none', name: null };
    if (/forget my name|remove my name|delete my name|erase my name|forget the name|שכח את השם שלי|מחק את השם שלי|תשכח את השם/.test(t)) return { kind: 'clear', name: null };
    if (/what'?s my name|what is my name|do you know my name|מה השם שלי|מה שמי/.test(t)) return { kind: 'ask', name: null };
    // "change my name to Dana": match on the RAW words (not the
    // lowercased norm) so the saved name keeps its capital.
    var ch = String(text || '').match(/change my name to (.+)|change the name to (.+)|שנה את השם שלי ל(.+)/i);
    if (ch) { var n1 = parseName((ch[1] || ch[2] || ch[3] || '').trim()); return n1 ? { kind: 'set', name: n1 } : { kind: 'change', name: null }; }
    if (/change my name|change the name|שנה את השם שלי|לשנות את השם/.test(t)) return { kind: 'change', name: null };
    if (isSkip(t)) return { kind: 'skip', name: null };
    // Test 136 (Nati's Dec 27 videos: "Charlie" saved, never read back): an explicit
    // lead-in ("my name is", "call me") counts any time; the everyday ones ("I'm …",
    // "it's …", "this is …") count ONLY right after the name question — "I'm Charlie"
    // said mid-call to someone else, or "it's black" about an item, is not a name.
    if (/^(my name is|my name s|name is|call me|שמי|קוראים לי|קורא לי)/.test(t) || (opts.expecting && /^(i m |i am |it is |it s |this is)/.test(t))) {
      var n2 = parseName(text);
      if (n2) return { kind: 'set', name: n2 };
      return { kind: 'none', name: null };
    }
    if (/^(i m |i am |it is |it s |this is)/.test(t)) return { kind: 'none', name: null };
    if (opts.expecting) {
      if (isDeflect(text)) return { kind: 'none', name: null };
      // A bare answer must be ONE word ("Nati"). Two words with no
      // "my name is" lead-in ("red shoes") is a search, not a name —
      // otherwise every two-word search would be saved as a name.
      // (A bare one-word search, e.g. "milk", is still taken as the
      // name: the ask just named it, and "forget my name" recovers it.)
      var stripped = String(text).trim().replace(/^(my name is|my name's|name is|call me|i'm|i am|it is|it's|this is|just)\s+/i, '').replace(/^(שמי|שם שלי הוא|שם שלי|קוראים לי|קורא לי|אני)\s+/, '');
      if (stripped.split(/\s+/).filter(Boolean).length > 1) return { kind: 'none', name: null };
      var n3 = parseName(text);
      if (n3) return { kind: 'set', name: n3 };
      return { kind: 'none', name: null };
    }
    return { kind: 'none', name: null };
  }

  // ---- the words (English + Hebrew; every other language hears English) ----
  function lang2(lang) { return String(lang || 'en').slice(0, 2) === 'he' ? 'he' : 'en'; }
  function greetLine(lang, nm) {
    nm = nm == null ? currentName() : nm;
    // Build 130 (Nati's words): a known name is greeted short and warm —
    // "Hi <name>, what are you looking for today?". The nameless line is
    // unchanged (it is a recorded clip, voicelines.js 'greet').
    if (lang2(lang) === 'he') {
      return nm ? 'שלום ' + nm + ', מה אתם מחפשים היום?'
        : 'שלום, ברוכים הבאים ל־AIN Shop. מה תרצו לקנות היום?';
    }
    // Test 133 (Nati, Dec 24): a saved name is greeted "Hello, <name>." first.
    return nm ? 'Hello, ' + nm + '. What are you looking for today?'
      : 'Hi, welcome to AIN Shop. What would you like to buy today?';
  }
  function askLine(lang) {
    return lang2(lang) === 'he'
      ? 'ברוכים הבאים ל־AIN Shop. מה שמך? אפשר לומר דלג אם לא רוצים לומר.'
      : "Welcome to AIN Shop. What's your name? You can say skip if you'd rather not say.";
  }
  function skipLine(lang) {
    return lang2(lang) === 'he'
      ? 'אין בעיה — אגיד שלום בלי שם. מה תרצו לקנות היום?'
      : "No problem — I'll just say hi without a name. What would you like to buy today?";
  }
  function clearedLine(lang) {
    return lang2(lang) === 'he' ? 'בסדר, שכחתי את השם. מה תרצו לקנות היום?' : 'Done — I forgot your name. What would you like to buy today?';
  }
  function askAgainLine(lang) {
    return lang2(lang) === 'he' ? 'בסדר, מה השם החדש?' : 'Sure — what name should I use now?';
  }
  function whatIsLine(lang, nm) {
    nm = nm == null ? currentName() : nm;
    if (!nm) return lang2(lang) === 'he' ? 'עוד לא אמרת לי את השם שלך.' : "You haven't told me your name yet.";
    return lang2(lang) === 'he' ? 'השם שלך הוא ' + nm + '.' : 'Your name is ' + nm + '.';
  }
  // Test 136 (option 7B): every NEW name heard by voice is read back first and
  // saved only after his yes. The read-back line (phone voice, turn-by-turn; or
  // the live voice only when memory is on) and a name-free one for a live call
  // with memory off (the name is then shown on the screen and VoiceOver reads it).
  function confirmLine(lang, nm) {
    return lang2(lang) === 'he' ? 'הבנתי נכון — ' + nm + '? אמרו כן כדי לשמור, או אמרו את השם שוב.'
      : 'Did I get that right — ' + nm + '? Say yes to save it, or say your name again.';
  }
  function confirmScreenLine(lang, nm) {
    return lang2(lang) === 'he' ? 'לשמור את השם ' + nm + '? אמרו כן או לא.' : 'Save the name ' + nm + '? Say yes or no.';
  }
  function confirmLineNoName(lang) {
    return lang2(lang) === 'he' ? 'כתבתי על המסך את השם ששמעתי. זה נכון? אמרו כן כדי לשמור, או אמרו את השם שוב.'
      : "I've put the name I heard on the screen. Is that right? Say yes to save it, or say your name again.";
  }
  function savedLine(lang) { return lang2(lang) === 'he' ? 'תודה — שמרתי.' : 'Thanks — got it.'; }
  // his answer to the read-back: 'yes' | 'no' | null (anything else). Yes words
  // in any of the 54 app languages, whole utterance only (intent.js bareAck).
  function answerConfirm(text) {
    // test 136 finish: norm() keeps only Latin / Hebrew / Arabic letters, so "はい", "да", "ναι" came out
    // empty and never reached yesNoAny — only a truly empty answer stops here now
    var t = norm(text || ''); if (!String(text || '').trim()) return null;
    if (/^(no|nope|nah|wrong|not right|that s wrong|that's wrong|thats wrong|no that s wrong|no that's wrong|לא|לא נכון)$/.test(t)) return 'no';
    try { var V = root.AIN_VCMD; if (V && V.yesNoAny) { var a = V.yesNoAny(text); if (a) return a; } } catch (e) {}
    try { var I = root.BAIN_INTENT; if (I && I.bareAck && I.bareAck(text)) return 'yes'; } catch (e2) {}
    return null;
  }
  // Deliberately empty: the name is NEVER part of the AI's instructions,
  // so it can never be sent to the server in a session, a turn, or a tool call.
  function forAI() { return ''; }

  // ---- typed words (the typed fallback + Settings) ----
  // typed(text): a typed name command, or the typed answer to the spoken
  // ask (turntalk's expectingName). Returns true when it consumed the words.
  function typed(text) {
    var TT = root.BAIN_TURNTALK;
    if (TT && TT._expectingName && TT._expectingName()) {
      if (TT._answerName) return !!TT._answerName(text);
      return false;
    }
    var c = classify(text, { expecting: false, has: has() });
    if (c.kind === 'none') return false;
    speakLocal(afterCommand(c, langOf()));
    return true;
  }
  function afterCommand(c, lang) {
    if (c.kind === 'set') { save(c.name); return greetLine(lang, c.name); }
    if (c.kind === 'skip') { saveSkip(); return skipLine(lang); }
    if (c.kind === 'clear') { clear(); return clearedLine(lang); }
    if (c.kind === 'change') return askAgainLine(lang);
    if (c.kind === 'ask') return whatIsLine(lang);
    return '';
  }
  function langOf() {
    try { if (root.BAIN_APP && root.BAIN_APP.S && root.BAIN_APP.S.lang) return String(root.BAIN_APP.S.lang); } catch (e) {}
    return 'en';
  }
  function speakLocal(line) {
    if (!line) return;
    try { var C = root.BAIN_CONVO; if (C && C.speak) { C.speak(line); return; } } catch (e) {}
    try { var A = root.BAIN_APP; if (A && A.sayNative) A.sayNative(line); } catch (e2) {}
  }

  // ---- Settings: a name field (typed fallback + change / clear) ----
  function texts() {
    var doc = root.document; if (!doc) return;
    var sec = doc.getElementById('nameSec'); if (!sec) return;
    var inp = doc.getElementById('nameInput');
    if (inp && doc.activeElement !== inp) { try { inp.value = name() || ''; } catch (e) {} }
  }
  function bindSettings() {
    var doc = root.document; if (!doc) return;
    var sec = doc.getElementById('nameSec'); if (!sec) return;
    var inp = doc.getElementById('nameInput');
    Array.prototype.forEach.call(sec.querySelectorAll('button[data-name]'), function (b) {
      b.addEventListener('click', function (e) {
        e.stopPropagation();
        var k = b.getAttribute('data-name');
        if (k === 'clear') { clear(); if (inp) inp.value = ''; speakLocal(clearedLine(langOf())); }
        else {
          var v = inp ? inp.value : '';
          var saved = save(v);
          if (saved) speakLocal(greetLine(langOf(), saved));
          else speakLocal(lang2(langOf()) === 'he' ? 'לא הבנתי את השם — נסו שם פרטי אחד.' : "I didn't catch a first name — try one first name.");
        }
        texts();
      });
    });
    texts();
  }
  function bind() { bindSettings(); }

  var api = { get: get, name: name, currentName: currentName, needsRecheck: needsRecheck, noteRecheck: noteRecheck, markConfirmed: markConfirmed, recheckLine: recheckLine, has: has, asked: asked, skipped: skipped, shouldAsk: shouldAsk, noteAsk: noteAsk, save: save, saveSkip: saveSkip,
    markAsked: markAsked, clear: clear, cleanName: cleanName, parseName: parseName,
    isSkip: isSkip, isDeflect: isDeflect, classify: classify,
    greetLine: greetLine, askLine: askLine, skipLine: skipLine, clearedLine: clearedLine,
    askAgainLine: askAgainLine, whatIsLine: whatIsLine, forAI: forAI, typed: typed,
    confirmLine: confirmLine, confirmScreenLine: confirmScreenLine, confirmLineNoName: confirmLineNoName, savedLine: savedLine, answerConfirm: answerConfirm,
    afterCommand: afterCommand, _bind: bind, _texts: texts, _key: KEY };
  root.BAIN_NAME = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  if (typeof root.document !== 'undefined') {
    if (root.document.readyState === 'loading') root.document.addEventListener('DOMContentLoaded', bind);
    else bind();
  }
})(typeof window !== 'undefined' ? window : globalThis);
