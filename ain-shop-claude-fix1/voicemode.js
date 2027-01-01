/* AIN Shop — two voice options, test 128 (Dec 21, 2026).
   Nati: "the cheaper option and better option, more expensive one."
   No subscription and no pricing are switched on by this file — it only
   chooses which voice path a tap starts, and guards the cost.

   BETTER (default in this test copy): the live Realtime voice (marin by
     default, voicechoice.js), which understands imperfect English and
     context. ~2.5 cents a minute (DEFAULTS.centsPerMinute in _worker.js).
     Cost guard, per phone: LIMIT_MIN = 30 minutes of live voice a day
     (local day). At WARN_MIN = 25 she says how much is left; at 30 the
     call ends with a plain spoken note and this phone uses the CHEAPER
     voice until tomorrow. The server's own guards stay as they were:
     10 minutes per call, 60 calls and 180 minutes a day per address,
     60 searches a day per address, and the $25/day site budget
     (dailyBudgetCents 2500). A refused live call (429) also falls back
     to the cheaper voice, with the same spoken note.
   CHEAPER: turn-by-turn — the phone listens (free), gpt-5.4-nano answers
     in text (~0.06 cents a turn, costmodel.js nanoTurnCents), and fixed
     lines play as recordings when the clips + manifest exist
     (voicelines.js), otherwise the phone's own voice (free).

   Saved on this phone only ('bain:voicemode'). The old switch
   'bain:turnvoice' (turntalk.js on(): 'off' = live call) is written from
   here, so turntalk.js and ai.js work exactly as before.
   By voice (every mode — commands.js table): "use the better voice",
   "use the cheaper voice", "which voice am I using", "what version".

   ONE MODE (Nati, Dec 24, 2026, 10:24 AM: "one mode only, like Muse"):
   there is no Better / Cheaper choice for him any more. Every tap starts
   the ONE conversation: the live voice (it greets and listens at the same
   time, he can talk over her any time, the same voice the whole session).
   Which voice it is (a man's or a woman's) is his choice in voicechoice.js.
   The phone's own voice + turn-by-turn listening stays ONLY as a silent
   safety net — never a mode he picks — when the live call cannot run:
   today's 30 minutes are used up, the server refuses the call (429 / no
   credit), or the phone is offline / the call fails. Then she says ONE
   plain line and carries on in the phone's voice. Cost is unchanged:
   ~2.5 cents a live minute, 30 minutes a day per phone (LIMIT_MIN), and
   every server cap as before — no cap or spending is raised here.
   "use the cheaper voice" / "use the better voice" / "switch voices" now
   get one plain line saying there is one voice, and how to pick a man's
   or a woman's voice. A stored 'cheaper' from an older test build is
   ignored (chosen() is always 'better').
   window.BAIN_VOICEMODE */
(function (root) {
  'use strict';
  var BUILD = 'test 148';           // the spoken / Menu version marker (build 130, Dec 21)
  var KEY = 'bain:voicemode';        // 'better' | 'cheaper'
  var USE_KEY = 'bain:bettermin';    // { day, ms, warned, over }
  var TURN_KEY = 'bain:turnvoice';   // turntalk.js: 'off' = live call, 'on' = turn-by-turn
  var DEFAULT_MODE = 'better';       // test 128: Better is the default for Nati's test
  var LIMIT_MIN = 30;                // live (Better) minutes per phone per day
  var WARN_MIN = 25;                 // spoken "about 5 minutes left" here
  var CENTS_PER_MIN = 2.5;           // _worker.js DEFAULTS.centsPerMinute (estimate the server bills itself by)
  var TICK_MS = 5000;

  function ls() { try { return root.localStorage || null; } catch (e) { return null; } }
  function get(k) { var s = ls(); try { return s ? s.getItem(k) : null; } catch (e) { return null; } }
  function put(k, v) { var s = ls(); try { if (s) s.setItem(k, v); } catch (e) {} }
  function today(d) {
    d = d || new Date();
    return d.getFullYear() + '-' + ('0' + (d.getMonth() + 1)).slice(-2) + '-' + ('0' + d.getDate()).slice(-2);
  }
  var ONE_MODE = true;               // Dec 24: one mode only — the live voice; the phone voice is a silent safety net
  function chosen() { if (ONE_MODE) return 'better'; var v = get(KEY); return v === 'better' || v === 'cheaper' ? v : DEFAULT_MODE; }
  function use() {
    var o = null; try { o = JSON.parse(get(USE_KEY) || 'null'); } catch (e) { o = null; }
    var d = today();
    if (!o || typeof o !== 'object' || o.day !== d) o = { day: d, ms: 0, warned: false, over: false };
    o.ms = Math.max(0, Number(o.ms) || 0);
    return o;
  }
  function saveUse(o) { put(USE_KEY, JSON.stringify(o)); }
  function minutesUsed() { return use().ms / 60000; }
  function minutesLeft() { return Math.max(0, Math.floor(LIMIT_MIN - minutesUsed())); }
  function overToday() { var u = use(); return !!u.over || u.ms >= LIMIT_MIN * 60000; }
  // Test 138 (Rule 6): a SERVER refusal is not "today's minutes used up". It holds the phone's own
  // voice only for a short while (REFUSE_HOLD_MS); then the next tap tries the live voice again, and a
  // successful live start clears it at once (liveStarted, called by ai.js opened()). Minutes are untouched.
  var REFUSE_HOLD_MS = 10 * 60000;
  function refusedNow() { var u = use(); return !!(u.refusedAt && Date.now() - u.refusedAt < REFUSE_HOLD_MS); }
  function liveStarted() { var u = use(); if (u.refusedAt) { u.refusedAt = 0; saveUse(u); sync(); texts(); } return true; }
  // What a tap starts right now: the chosen voice, except Better after
  // today's minutes are used up (then Cheaper until tomorrow).
  function effective() { return chosen() === 'better' && !overToday() && !refusedNow() ? 'better' : 'cheaper'; }
  function sync() { put(TURN_KEY, effective() === 'better' ? 'off' : 'on'); return effective(); }
  function set(mode) {
    if (mode !== 'better' && mode !== 'cheaper') return null;
    if (ONE_MODE) mode = 'better';   // one mode: nothing to switch
    put(KEY, mode); sync(); texts();
    return mode;
  }

  // ---------------- the spoken lines (English + Hebrew) ----------------
  function lang2(l) {
    if (!l) { try { l = root.BAIN_APP && root.BAIN_APP.S && root.BAIN_APP.S.lang; } catch (e) {} }
    return String(l || 'en').slice(0, 2) === 'he' ? 'he' : 'en';
  }
  var L = {
    en: {
      better: 'Okay, the better voice is on: a live, human-sounding voice that understands you well. It costs more, so it has ' + LIMIT_MIN + ' minutes a day.',
      // Build 129: "recorded lines" only when recordings really play here
      // (voicelines.js ready); today none exist, so it says the phone's voice.
      cheaper: function (rec) { return 'Okay, the cheaper voice is on: ' + (rec ? 'recorded lines and the phone\'s own voice' : 'the phone\'s own voice') + ', one turn at a time.'; },
      nextTap: ' It starts the next time you tap Talk.',
      endCall: ' I\'ll end this live call now. Tap Talk to go on with the cheaper voice.',
      stopTurn: ' I\'ll stop listening now. Tap Talk once to start the better voice.',
      already: { better: 'You\'re already on the better voice.', cheaper: 'You\'re already on the cheaper voice.' },
      whichBetter: function (left) { return 'You\'re using the better voice, the live human-sounding one. You have about ' + left + ' minute' + (left === 1 ? '' : 's') + ' of it left today. To change it, just ask me to switch.'; },
      // Build 129: never speak the exact switch words he is meant to say
      // back — the echo guard (turntalk isEchoFinal) drops any 3+ word piece
      // of her last line as her own voice, so his "use the cheaper voice"
      // right after 'Say "use the cheaper voice"' was ignored.
      whichCheaper: function (rec) { return 'You\'re using the cheaper voice: ' + (rec ? 'recorded lines and the phone\'s own voice' : 'the phone\'s own voice') + '. To change it, just ask me to switch.'; },
      whichOver: 'Today\'s ' + LIMIT_MIN + ' minutes of live talking are used up, so until tomorrow I\'m answering in the phone\'s own voice. The live voice comes back tomorrow.',
      betterUsedUp: 'Today\'s ' + LIMIT_MIN + ' minutes of live talking are used up, so until tomorrow I\'m answering in the phone\'s own voice.',
      whichRefused: 'The live voice couldn\'t start a moment ago — the server said no, your minutes are not used up. For the next few minutes I\'m answering in the phone\'s own voice, then I\'ll try the live voice again.',   // test 138 (Rule 1): the short server-refusal hold, said truthfully
      warn: function (left) { return 'Just so you know: about ' + left + ' minutes of live talking are left today. After that I\'ll answer in the phone\'s own voice until tomorrow.'; },
      fellBack: 'That\'s today\'s ' + LIMIT_MIN + ' minutes of live talking. Until tomorrow I\'ll answer in the phone\'s own voice. Tap Talk to keep going.',
      serverLimit: 'The live voice can\'t start right now — the server said no, your minutes are not used up. For the next few minutes I\'ll answer in the phone\'s own voice, then I\'ll try the live voice again. Tap Talk to keep going.',
      one: 'There\'s just one voice now, the live one, and it stays on. To change how I sound, ask me for a man or a woman.',
      whichOne: function (left) { return 'You\'re on the live voice. You have about ' + left + ' minute' + (left === 1 ? '' : 's') + ' of it left today.'; },
      version: 'This is AIN Shop ' + BUILD + '.'
    },
    he: {
      better: 'בסדר, הקול המשופר פועל: קול חי ואנושי שמבין אותך היטב. הוא עולה יותר, ולכן יש לו ' + LIMIT_MIN + ' דקות ביום.',
      cheaper: function (rec) { return 'בסדר, הקול החסכוני פועל: ' + (rec ? 'משפטים מוקלטים והקול של הטלפון' : 'הקול של הטלפון') + ', תור אחרי תור.'; },
      nextTap: ' הוא יתחיל בפעם הבאה שתלחצו על דברו.',
      endCall: ' אני מסיימת את השיחה החיה עכשיו. לחצו על דברו כדי להמשיך בקול החסכוני.',
      stopTurn: ' אני מפסיקה להקשיב עכשיו. לחצו פעם אחת על דברו כדי להתחיל בקול המשופר.',
      already: { better: 'את כבר בקול המשופר.', cheaper: 'את כבר בקול החסכוני.' },
      whichBetter: function (left) { return 'עכשיו זה הקול המשופר, הקול החי. נשארו בערך ' + left + ' דקות שלו היום. כדי לשנות, פשוט בקשו ממני להחליף.'; },
      whichCheaper: function (rec) { return 'עכשיו זה הקול החסכוני: ' + (rec ? 'משפטים מוקלטים והקול של הטלפון' : 'הקול של הטלפון') + '. כדי לשנות, פשוט בקשו ממני להחליף.'; },
      whichOver: LIMIT_MIN + ' הדקות של הקול החי נגמרו להיום, אז עד מחר אני עונה בקול של הטלפון. הקול החי יחזור מחר.',
      betterUsedUp: LIMIT_MIN + ' הדקות של הקול החי נגמרו להיום, אז עד מחר אני עונה בקול של הטלפון.',
      whichRefused: 'הקול החי לא הצליח להתחיל לפני רגע — השרת סירב, הדקות שלכם לא נגמרו. בדקות הקרובות אני עונה בקול של הטלפון, ואז אנסה שוב את הקול החי.',
      warn: function (left) { return 'לידיעתך: נשארו בערך ' + left + ' דקות של הקול החי היום. אחר כך אענה בקול של הטלפון עד מחר.'; },
      fellBack: 'אלה ' + LIMIT_MIN + ' הדקות של הקול החי להיום. עד מחר אענה בקול של הטלפון. לחצו על דברו כדי להמשיך.',
      serverLimit: 'הקול החי לא זמין כרגע — השרת סירב, הדקות שלכם לא נגמרו. בדקות הקרובות אענה בקול של הטלפון, ואז אנסה שוב את הקול החי. לחצו על דברו כדי להמשיך.',
      one: 'יש עכשיו קול אחד בלבד, הקול החי, והוא נשאר. כדי לשנות איך אני נשמעת, בקשו קול של גבר או של אישה.',
      whichOne: function (left) { return 'זה הקול החי. נשארו בערך ' + left + ' דקות שלו היום.'; },
      version: 'זו גרסת ' + BUILD + ' של AIN Shop.'
    }
  };
  function T(lang) { return L[lang2(lang)]; }
  function recorded(lang) { try { var VL = root.BAIN_VOICELINES; return !!(VL && VL.ready && VL.ready(lang2(lang))); } catch (e) { return false; } }
  function whichLine(lang) {
    var t = T(lang);
    if (chosen() === 'better' && overToday()) return t.whichOver;
    if (chosen() === 'better' && refusedNow()) return t.whichRefused;   // test 138: never "you're on the live voice" while the phone voice answers
    if (ONE_MODE) return t.whichOne(minutesLeft()) + voiceName(lang);
    return effective() === 'better' ? t.whichBetter(minutesLeft()) : t.whichCheaper(recorded(lang));
  }
  // which live voice (voicechoice.js: a man's or a woman's) — '' when that module is not loaded
  function voiceName(lang) {
    try {
      var V = root.BAIN_VOICECHOICE; if (!V || !V.current) return '';
      var c = V.current(); if (!c || !c.name) return '';
      if (lang2(lang) === 'he') return ' הקול הוא ' + c.name + '.';
      return ' The voice is ' + c.name + (c.gender === 'man' ? ', a man\'s voice.' : c.gender === 'woman' ? ', a woman\'s voice.' : '.');
    } catch (e) { return ''; }
  }
  function versionLine(lang) { return T(lang).version; }

  // ---------------- speaking (the caller's voice first) ----------------
  function say(text, speakFn) {
    if (!text) return;
    if (typeof speakFn === 'function') { try { speakFn(text); return; } catch (e) {} }
    try { var A = root.BAIN_AI; if (A && A.active && A.active() && A.sayLine) { A.sayLine(text); return; } } catch (e1) {}
    try { var TT = root.BAIN_TURNTALK; if (TT && TT.speak) { TT.speak(text); return; } } catch (e2) {}
    try { var P = root.BAIN_APP; if (P && P.sayNative) P.sayNative(text); } catch (e3) {}
  }
  function liveOn() { try { var A = root.BAIN_AI; return !!(A && A.active && A.active()); } catch (e) { return false; } }
  function turnOn() { try { var TT = root.BAIN_TURNTALK; return !!(TT && TT.active && TT.active()); } catch (e) { return false; } }
  function later(fn, ms) { try { var h = root.setTimeout(fn, ms); if (h && h.unref) h.unref(); } catch (e) {} }

  // choose(mode): the one place a choice is made (voice + Settings).
  // Returns the line that was said.
  function choose(mode, speakFn, lang) {
    var t = T(lang), before = effective();
    if (ONE_MODE) {
      // one mode: nothing is switched; one plain line (the used-up line when today's live minutes are gone)
      set('better');
      var o0 = overToday() ? t.betterUsedUp : refusedNow() ? t.whichRefused : t.one;   // test 138
      say(o0, speakFn); return o0;
    }
    if (mode === 'better' && overToday()) { set('better'); var u0 = t.betterUsedUp; say(u0, speakFn); return u0; }
    if (chosen() === mode && before === mode) { var a0 = t.already[mode]; say(a0, speakFn); return a0; }
    set(mode);
    var line = mode === 'cheaper' ? t.cheaper(recorded(lang)) : t.better;
    if (mode === 'cheaper' && liveOn()) {
      line += t.endCall;
      later(function () { try { if (liveOn()) root.BAIN_AI.stop('user'); } catch (e) {} }, 7000);
    } else if (mode === 'better' && turnOn()) {
      line += t.stopTurn;
      later(function () { try { if (turnOn()) root.BAIN_TURNTALK.stop(false); } catch (e) {} }, 7000);
    } else line += t.nextTap;
    say(line, speakFn);
    return line;
  }

  // ---------------- the voice / typed command (whole sentence only) ----------------
  function norm(text) {
    return String(text || '').toLowerCase().replace(/[’‘]/g, "'").replace(/[^a-z0-9'\u0590-\u05ff ]/g, ' ').replace(/'/g, '').replace(/\s+/g, ' ').trim();
  }
  var LEAD = '(?:please |ok |okay |hey |can you |could you |can i |could i |i want to |id like to |i would like to |lets |let s )*';
  var VERB = '(?:use|switch to|switch back to|change to|go to|go back to|turn on|put on|give me|try|i want|i d like|id like|i would like|i prefer|back to)';
  var BETTER_W = '(?:better|best|human|nicer|premium|live|natural|real|expensive|more expensive|good)';
  var CHEAPER_W = '(?:cheaper|cheap|cheapest|recorded|phone|basic|free|economy|simple|saving|less expensive)';
  var TAIL = '(?: one)?(?: voice| option| mode)(?: option| mode)?(?: please| now| instead)*';
  var RE_BETTER = new RegExp('^' + LEAD + '(?:' + VERB + ' )?(?:the |a )?' + BETTER_W + '(?: sounding)?' + TAIL + '$');
  var RE_CHEAPER = new RegExp('^' + LEAD + '(?:' + VERB + ' )?(?:the |a )?' + CHEAPER_W + TAIL + '$');
  var RE_WHICH = [
    /^(which|what) (voice|voice option|option|mode|voice mode) (am i|are we|are you|is this|is it)( using| on| in)?( now| right now)?$/,
    /^(which|what) voice (am i|are we) (using|on|in)( now| right now)?$/,
    /^am i (on|using) the (better|cheaper|cheap|human|recorded|live|phone) voice( now)?$/,
    /^is (this|it) the (better|cheaper|cheap|human|recorded|live|phone) voice$/,
    /^(better|cheaper) or (cheaper|better) voice$/
  ];
  var RE_OTHER = [
    new RegExp('^' + LEAD + '(?:use|switch to|change to|go to|try|give me|i want|turn on) the other (?:voice|one voice|voice option)(?: please| now| instead)*$'),
    /^the other voice( please)?$/,
    /^(?:please )?(?:switch|swap) (?:the )?voices?( please| now)*$/
  ];
  var RE_VERSION = [
    /^(what|which) (app )?(version|build)( number)?( is this| is it| are you| am i (on|using)| of the app| of ain shop| is the app)?$/,
    /^(app )?version( number)?$/,
    /^(tell me |say )(the )?(app )?(version|build)( number)?$/
  ];
  function command(raw, speakFn) {
    var t = norm(raw);
    if (!t || t.length > 80) return null;
    var lang = /[\u0590-\u05ff]/.test(t) ? 'he' : null;
    if (RE_VERSION.some(function (re) { return re.test(t); }) || /^(איזו|מה ה)גרסה/.test(t)) { say(versionLine(lang), speakFn); return 'version'; }
    if (RE_WHICH.some(function (re) { return re.test(t); }) || /^(באיזה|איזה) קול (אני|זה|את)/.test(t)) { say(whichLine(lang), speakFn); return 'which'; }
    // Build 129: "use the other voice" / "switch voices" toggles (she says
    // "just ask me to switch"). A bare "the other one" is NOT taken:
    // in a shopping app it usually means another product.
    if (RE_OTHER.some(function (re) { return re.test(t); }) || /^(תעבור |תעברי |עבור |עברי )?(ל|ב)?קול (השני|האחר)$/.test(t)) { var to = effective() === 'better' ? 'cheaper' : 'better'; choose(to, speakFn, lang); return ONE_MODE ? 'one' : to; }
    if (RE_BETTER.test(t) || /^(תעבור |תעברי |עבור |עברי |תשתמש |תשתמשי )?(ל|ב)?קול (המשופר|משופר|הטוב יותר|טוב יותר|האנושי|אנושי)$/.test(t)) { choose('better', speakFn, lang); return ONE_MODE ? 'one' : 'better'; }
    if (RE_CHEAPER.test(t) || /^(תעבור |תעברי |עבור |עברי |תשתמש |תשתמשי )?(ל|ב)?קול (החסכוני|חסכוני|הזול|זול|המוקלט|מוקלט)$/.test(t)) { choose('cheaper', speakFn, lang); return ONE_MODE ? 'one' : 'cheaper'; }
    return null;
  }

  // ---------------- the live-minutes guard ----------------
  var lastTick = 0;
  function tick(now) {
    now = now || Date.now();
    var A = root.BAIN_AI, live = false;
    try { live = !!(A && A.active && A.active() && A._state && A._state.state === 'on'); } catch (e) { live = false; }
    var dt = lastTick ? Math.min(now - lastTick, 2 * TICK_MS) : 0;
    lastTick = now;
    if (!live || dt <= 0) return null;
    var u = use();
    u.ms += dt;
    var used = u.ms / 60000, out = null;
    if (!u.over && used >= LIMIT_MIN) {
      u.over = true; saveUse(u); sync(); texts();
      say(T().fellBack);
      later(function () { try { if (A.active && A.active()) { if (A._stopAfterSentence) A._stopAfterSentence('time'); else A.stop('user'); } } catch (e) {} }, 9000);   // test 138: her current sentence finishes first; unread results are handed to the phone voice
      out = 'over';
    } else {
      if (!u.warned && used >= WARN_MIN) { u.warned = true; say(T().warn(Math.max(1, Math.ceil(LIMIT_MIN - used)))); out = 'warned'; }
      saveUse(u);
    }
    return out;
  }
  // ai.js fail('limit'): the server refused a live call (429). In Better,
  // fall back to the cheaper voice for today and return the plain line
  // ai.js speaks instead of its own; otherwise null (nothing changes).
  function onLimit(detail) {
    if (effective() !== 'better') return null;
    var u = use(); u.refusedAt = Date.now(); saveUse(u); sync(); texts();   // test 138: a short hold, never the whole day
    return T().serverLimit;
  }

  // ---------------- Settings rows ----------------
  var LABELS = {
    one: { en: { h: 'Voice', hint: 'One voice: the live voice greets you and listens at the same time, and you can talk over it any time. It has ' + LIMIT_MIN + ' minutes a day; after that, and when the phone is offline, the phone\'s own voice answers until tomorrow. To change how she sounds, ask for a man or a woman.' },
      he: { h: 'קול', hint: 'קול אחד: הקול החי מברך ומקשיב באותו זמן, ואפשר לדבר מעליו בכל רגע. יש לו ' + LIMIT_MIN + ' דקות ביום; אחר כך, וגם בלי אינטרנט, הקול של הטלפון עונה עד מחר. כדי לשנות איך היא נשמעת, בקשו גבר או אישה.' } },
    en: { h: 'Voice: better or cheaper', better: 'Better voice — human, costs more', cheaper: 'Cheaper voice — the phone\'s voice, costs less',
      hint: 'Say "use the better voice", "use the cheaper voice" or "which voice am I using". The better voice has ' + LIMIT_MIN + ' minutes a day; after that the cheaper voice takes over until tomorrow.' },
    he: { h: 'קול: משופר או חסכוני', better: 'קול משופר — אנושי, עולה יותר', cheaper: 'קול חסכוני — קול הטלפון, עולה פחות',
      hint: 'אמרו "קול משופר", "קול חסכוני" או "באיזה קול אני". לקול המשופר יש ' + LIMIT_MIN + ' דקות ביום; אחר כך הקול החסכוני ממשיך עד מחר.' }
  };
  function dlgLang() {
    var d = root.document, l = '';
    try { var dlg = d && d.getElementById('langDlg'); if (dlg) l = dlg.getAttribute('lang') || ''; if (!l && d && d.documentElement) l = d.documentElement.getAttribute('lang') || ''; } catch (e) {}
    return lang2(l || 'en');
  }
  function curLine(lang) {
    if (chosen() === 'better' && overToday()) return T(lang).whichOver;
    if (chosen() === 'better' && refusedNow()) return T(lang).whichRefused;   // test 138
    if (ONE_MODE) return T(lang).whichOne(minutesLeft());
    var cut = / To change it.*$| כדי לשנות.*$/;
    return effective() === 'better' ? T(lang).whichBetter(minutesLeft()).replace(cut, '') : T(lang).whichCheaper(recorded(lang)).replace(cut, '');
  }
  function texts() {
    var doc = root.document; if (!doc || !doc.getElementById) return;
    var sec = doc.getElementById('vmodeSec');
    var ver = doc.getElementById('buildMark'); if (ver) ver.textContent = 'AIN Shop ' + BUILD;
    if (!sec) return;
    var lg = dlgLang(), tx = ONE_MODE ? LABELS.one[lg] : LABELS[lg], cur = effective();
    var h = doc.getElementById('vmodeH'); if (h) h.textContent = tx.h;
    var hint = doc.getElementById('vmodeHint'); if (hint) hint.textContent = tx.hint;
    var c = doc.getElementById('vmodeCur'); if (c) c.textContent = curLine(lg);
    Array.prototype.forEach.call(sec.querySelectorAll('button[data-vmode]'), function (b) {
      var k = b.getAttribute('data-vmode');
      if (ONE_MODE) { b.hidden = true; b.setAttribute('aria-hidden', 'true'); return; }   // one mode: no Better / Cheaper buttons
      b.textContent = tx[k];
      b.setAttribute('aria-pressed', k === cur ? 'true' : 'false');
    });
  }
  function bind() {
    sync();
    var doc = root.document; if (!doc || !doc.getElementById) return;
    var sec = doc.getElementById('vmodeSec');
    if (sec) Array.prototype.forEach.call(sec.querySelectorAll('button[data-vmode]'), function (b) {
      b.addEventListener('click', function (e) { if (e && e.stopPropagation) e.stopPropagation(); choose(b.getAttribute('data-vmode'), null, dlgLang()); texts(); });
    });
    texts();
    try {
      var dlg = doc.getElementById('langDlg');
      if (dlg && root.MutationObserver) new root.MutationObserver(texts).observe(dlg, { attributes: true, attributeFilter: ['open', 'lang'] });
    } catch (e) {}
    try { var iv = root.setInterval(function () { tick(); }, TICK_MS); if (iv && iv.unref) iv.unref(); } catch (e2) {}
  }

  var api = { liveStarted: liveStarted, refusedNow: refusedNow, REFUSE_HOLD_MS: REFUSE_HOLD_MS, BUILD: BUILD, ONE_MODE: ONE_MODE, LIMIT_MIN: LIMIT_MIN, WARN_MIN: WARN_MIN, CENTS_PER_MIN: CENTS_PER_MIN, DEFAULT_MODE: DEFAULT_MODE, KEY: KEY, USE_KEY: USE_KEY,
    chosen: chosen, effective: effective, mode: effective, set: set, choose: choose, sync: sync, command: command,
    minutesUsed: minutesUsed, minutesLeft: minutesLeft, overToday: overToday, onLimit: onLimit, tick: tick,
    whichLine: whichLine, versionLine: versionLine, texts: texts, _bind: bind, _lines: L, _today: today,
    _resetTick: function () { lastTick = 0; } };
  root.BAIN_VOICEMODE = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  // The old switch follows the chosen voice from the first moment, before any tap.
  try { sync(); } catch (e) {}
  if (typeof root.document !== 'undefined' && root.document) {
    if (root.document.readyState === 'loading') root.document.addEventListener('DOMContentLoaded', bind);
    else bind();
  }
})(typeof window !== 'undefined' ? window : globalThis);
