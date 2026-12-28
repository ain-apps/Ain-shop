/* AIN Shop — pre-recorded fixed lines (Phase 3, Dec 21, 2026).
   The catalog of every FIXED whole sentence the app says, word for word
   as the code says it, so one human voice can record each once and
   everyone hears the same recording. Anything with a new part in it
   (a product name, a price, a count, the person's name, the words they
   said) is NOT here and stays on the phone's own voice.

   Rules this file keeps:
   - Whole utterances only. A recording plays only when the ENTIRE line
     the app is about to say matches a catalog sentence exactly. Nothing
     is ever stitched inside a sentence, and a line that mixes a fixed
     part with a new part ("Hi Dana, welcome…") is spoken wholly by the
     phone voice — never half recording, half phone voice. (Nati heard
     "two different voices" back and forth in build 116; this avoids a
     voice switch inside one line.)
   - Off until real. clipFor() returns a clip only when BOTH: the
     iPhone app says it can play clips (window.AIN_NATIVE_CAPS.clips,
     set by a future wrapper build), AND /voice/manifest.json lists a
     recording for that line. Today neither exists, so every line is
     the phone voice exactly as before. Nothing here costs money.
   - Same text, same echo guard. The recording says the same words as
     the text, so the "never search on her own voice" guard (which works
     on the text) protects recorded lines exactly as it protects spoken ones.
   - Takes: lines heard many times ("Still checking more stores.") get
     2-3 takes of the SAME sentence so it does not sound like a loop;
     the take rotates.

   Recording: `node tools/make-voice-manifest.mjs --script` prints the
   full script (file name + sentence) for a voice actor; the same tool
   without --script writes voice/manifest.json from the files present.
   File layout (test 140 round 2): /voice/<set>/<id>-<take>.m4a, set =
   en-US | en-GB | en-AU | he  (AAC, mono, 48 kHz, ~-16 LUFS). See voice/README.md.
   Hebrew (round 2, Nati approved a 63-line Hebrew set): lines marked
   heNew: 1 are NEW translations that still need Nati's check; lines marked
   heDeferred: 1 tell him to say an English-only command (wake word / helper
   number), so no Hebrew was invented for them — they stay English. */
(function (root) {
  'use strict';
  // cat: listen | wait | camera | greet | question | error | confirm | setting | help
  var CATALOG = [
    // listening / starting
    { id: 'listen', cat: 'listen', en: "I'm listening. What would you like to buy?", he: 'אני מקשיב. מה תרצה לקנות?' },
    { id: 'nudge', cat: 'listen', en: 'Still listening — just say what you want to buy.', he: 'אני עדיין מקשיב — פשוט תגיד מה אתה רוצה לקנות.', takes: 2 },
    { id: 'say_again', cat: 'listen', en: 'Okay, say it again.', he: 'בסדר, אפשר להגיד שוב.', heNew: 1 },
    { id: 'what_else', cat: 'listen', en: 'What else would you like to find?', he: 'מה עוד תרצו למצוא?', heNew: 1, takes: 2 },
    // waiting while searching (heard most — several takes)
    { id: 'still_checking', cat: 'wait', en: 'Still checking more stores.', he: 'ממשיכים לבדוק עוד חנויות.', heNew: 1, takes: 3 },
    { id: 'almost_there', cat: 'wait', en: 'Almost there — still checking.', he: 'כמעט סיימנו — עדיין בודקים.', heNew: 1, takes: 3 },
    // Hebrew turn-mode wait line (turntalk ackLine -> i18n "searching").
    // English says "Looking for <his words>." there (dynamic), so en-only
    // recording would never play: Hebrew only.
    { id: 'searching', cat: 'wait', he: 'מחפש בחנויות…', takes: 3, src: 'i18n.js' },
    // greetings (nameless only — a named greeting is the phone voice)
    { id: 'greet', cat: 'greet', en: 'Hi, welcome to AIN Shop. What would you like to buy today?', he: 'שלום, ברוכים הבאים ל־AIN Shop. מה תרצו לקנות היום?' },
    { id: 'greet_call', cat: 'greet', en: "Hi, I'm Ayin Shop. What would you like to buy?", he: 'שלום, אני עין שופ. מה תרצה לקנות?' },
    { id: 'goodbye', cat: 'greet', en: 'Goodbye.', he: 'להתראות.', heNew: 1 },
    // name questions / answers without a name in them
    { id: 'ask_name', cat: 'question', en: "Welcome to AIN Shop. What's your name? You can say skip if you'd rather not say.", he: 'ברוכים הבאים ל־AIN Shop. מה שמך? אפשר לומר דלג אם לא רוצים לומר.' },
    { id: 'name_skip', cat: 'confirm', en: "No problem — I'll just say hi without a name. What would you like to buy today?", he: 'אין בעיה — אגיד שלום בלי שם. מה תרצו לקנות היום?' },
    { id: 'name_cleared', cat: 'confirm', en: 'Done — I forgot your name. What would you like to buy today?', he: 'בסדר, שכחתי את השם. מה תרצו לקנות היום?' },
    { id: 'name_again', cat: 'question', en: 'Sure — what name should I use now?', he: 'בסדר, מה השם החדש?' },
    { id: 'name_unknown', cat: 'confirm', en: "You haven't told me your name yet.", he: 'עוד לא אמרת לי את השם שלך.' },
    // confirmations
    { id: 'forget_that', cat: 'confirm', en: 'Okay, forget that.', he: 'בסדר, שוכחים מזה.', heNew: 1 },
    { id: 'last_one', cat: 'confirm', en: 'That was the last one.', he: 'זה היה האחרון.', heNew: 1 },
    { id: 'nothing_yet', cat: 'confirm', en: 'Nothing to read yet. Say what you would like to find.', he: 'עדיין אין מה להקריא. אמרו מה תרצו למצוא.', heNew: 1 },
    // errors
    { id: 'search_failed', cat: 'error', en: "The search didn't work right now. Please try again.", he: 'החיפוש לא הצליח כרגע. נסו שוב, בבקשה.', heNew: 1 },
    { id: 'limit_reached', cat: 'error', en: "Today's search limit for this phone is reached. Please try again tomorrow.", he: 'הגעתם למגבלת החיפושים של היום בטלפון הזה. נסו שוב מחר, בבקשה.', heNew: 1 },
    { id: 'nothing_found', cat: 'error', en: 'I did not find anything for that. Say it another way, or name a store.', he: 'לא מצאתי כלום עבור זה. אמרו את זה בדרך אחרת, או אמרו שם של חנות.', heNew: 1 },
    { id: 'mic_blocked', cat: 'error', en: 'The microphone is blocked for this page. Allow the microphone in your browser settings, or type your search below.', he: 'המיקרופון חסום בדף הזה. אפשרו את המיקרופון בהגדרות הדפדפן, או הקלידו את החיפוש למטה.', heNew: 1 },
    { id: 'wake_unclear', cat: 'error', en: "I didn't catch the new wake word. Say: change my wake word to, then the word you want.", heDeferred: 1 },
    // Phase 3 settings (voiceprefs.js)
    { id: 'rate_normal', cat: 'setting', en: 'Back to normal reading speed.', he: 'חזרה למהירות הקראה רגילה.', heNew: 1 },
    { id: 'rate_faster', cat: 'setting', en: 'Okay, reading faster.', he: 'בסדר, הקראה מהירה יותר.', heNew: 1 },
    { id: 'rate_fastest', cat: 'setting', en: 'Okay, reading fastest.', he: 'בסדר, הקראה הכי מהירה.', heNew: 1 },
    { id: 'rate_slower', cat: 'setting', en: 'Okay, reading slower.', he: 'בסדר, הקראה איטית יותר.', heNew: 1 },
    { id: 'rate_max', cat: 'setting', en: 'I am already reading at my fastest.', he: 'ההקראה כבר במהירות הגבוהה ביותר.', heNew: 1 },
    { id: 'rate_min', cat: 'setting', en: 'I am already reading at my slowest.', he: 'ההקראה כבר במהירות הנמוכה ביותר.', heNew: 1 },
    { id: 'price_on', cat: 'setting', en: 'Okay, just the price from now on. Say full details to hear everything again.', he: 'בסדר, מעכשיו רק המחיר. אמרו כל הפרטים כדי לשמוע שוב הכול.', heNew: 1 },
    { id: 'price_off', cat: 'setting', en: 'Okay, full details again.', he: 'בסדר, שוב כל הפרטים.', heNew: 1 },
    { id: 'haptic_on', cat: 'setting', en: 'Vibration on.', he: 'רטט מופעל.', heNew: 1 },
    { id: 'haptic_off', cat: 'setting', en: 'Vibration off.', he: 'רטט כבוי.', heNew: 1 },
    // Phase 3 helper (helpersend.js)
    { id: 'helper_none', cat: 'question', en: "I don't have your helper's number yet. Say: my helper's number is, then the number.", heDeferred: 1 },
    { id: 'helper_nothing', cat: 'error', en: 'There is nothing to send yet. Search for something first, then say send this to my helper.', heDeferred: 1 },
    { id: 'helper_cancel', cat: 'confirm', en: 'Okay, I did not send it.', he: 'בסדר, לא שלחתי.', heNew: 1 },
    { id: 'helper_forgot', cat: 'confirm', en: "Done — I forgot your helper's number.", he: 'בוצע — שכחתי את המספר של העוזר שלך.', heNew: 1 },
    { id: 'helper_opening', cat: 'confirm', en: 'Opening Messages with the message written. Press Send when you are ready.', he: 'פותח את אפליקציית ההודעות עם ההודעה כתובה. לחצו על כפתור השליחה כשתהיו מוכנים.', heNew: 1 },
    { id: 'helper_unclear', cat: 'error', en: "I didn't catch the number. Say: my helper's number is, then the number.", heDeferred: 1 },
    // Dec 21, 2026 expansion — `src` is the file that says it word for
    // word (no src = turntalk.js / name.js / ai.js / helpersend.js);
    // tests/test-recorded-lines.mjs checks every line. en-only = no
    // existing translation; none were invented.
    // microphone handovers (turntalk.js)
    { id: 'cant_hear_phone', cat: 'error', en: "I can't hear you in the app. Trying the phone's own listening instead.", he: 'לא שומעים אתכם באפליקציה. מנסים במקום זאת את ההאזנה של הטלפון עצמו.', heNew: 1 },
    { id: 'cant_hear_call', cat: 'error', en: "I can't hear you in the app, so I'll switch to the live voice call instead.", he: 'לא שומעים אתכם באפליקציה, אז נעבור לשיחה הקולית החיה במקום.', heNew: 1 },
    { id: 'listen_blocked_call', cat: 'error', en: "The phone's built-in listening is blocked in this app, so I'll switch to the live voice call instead.", he: 'ההאזנה המובנית של הטלפון חסומה באפליקציה הזו, אז נעבור לשיחה הקולית החיה במקום.', heNew: 1 },
    { id: 'wake_unclear_short', cat: 'error', en: "I didn't catch the new wake word.", he: 'לא קלטתי את מילת ההפעלה החדשה.', heNew: 1 },
    // camera (vcmd.js say$('camera'))
    { id: 'camera', cat: 'camera', en: 'Opening the camera.', he: 'פותח את המצלמה.', src: 'vcmd-i18n.js' },
    // shopping list (shoppinglist.js)
    { id: 'list_ask_add', cat: 'question', en: 'What should I add to your shopping list?', he: 'מה להוסיף לרשימת הקניות שלכם?', heNew: 1, src: 'shoppinglist.js' },
    { id: 'list_ask_remove', cat: 'question', en: 'What should I remove from your shopping list?', he: 'מה להסיר מרשימת הקניות שלכם?', heNew: 1, src: 'shoppinglist.js' },
    { id: 'list_ask_clear', cat: 'question', en: 'Are you sure you want to clear your whole shopping list?', he: 'בטוחים שאתם רוצים לנקות את כל רשימת הקניות?', heNew: 1, src: 'shoppinglist.js' },
    { id: 'list_empty', cat: 'confirm', en: 'Your shopping list is empty.', he: 'רשימת הקניות שלכם ריקה.', heNew: 1, src: 'shoppinglist.js' },
    { id: 'list_already_empty', cat: 'confirm', en: 'Your shopping list is already empty.', he: 'רשימת הקניות שלכם כבר ריקה.', heNew: 1, src: 'shoppinglist.js' },
    { id: 'list_cleared', cat: 'confirm', en: 'Your shopping list is cleared.', he: 'רשימת הקניות שלכם נוקתה.', heNew: 1, src: 'shoppinglist.js' },
    { id: 'list_kept', cat: 'confirm', en: 'Okay, I kept your shopping list as it is.', he: 'בסדר, השארתי את רשימת הקניות כמו שהיא.', heNew: 1, src: 'shoppinglist.js' },
    { id: 'list_empty_deals', cat: 'confirm', en: 'Your shopping list is empty, so there is nothing to watch for deals.', he: 'רשימת הקניות שלכם ריקה, אז אין מה לעקוב אחריו כדי למצוא מבצעים.', heNew: 1, src: 'shoppinglist.js' },
    // store questions (favorites.js, excludedstores.js, storecall.js)
    { id: 'fav_ask_remove', cat: 'question', en: 'Which store should I remove from your favorites?', he: 'איזו חנות להסיר מהמועדפים שלכם?', heNew: 1, src: 'favorites.js' },
    { id: 'fav_ask_add', cat: 'question', en: 'Which store should I add to your favorites?', he: 'איזו חנות להוסיף למועדפים שלכם?', heNew: 1, src: 'favorites.js' },
    { id: 'fav_ask_set', cat: 'question', en: 'Which stores do you want as favorites?', he: 'אילו חנויות תרצו כמועדפות?', heNew: 1, src: 'favorites.js' },
    { id: 'excl_ask_again', cat: 'question', en: 'Which store should I search again?', he: 'באיזו חנות לחפש שוב?', heNew: 1, src: 'excludedstores.js' },
    { id: 'excl_ask_stop', cat: 'question', en: 'Which store should I stop searching?', he: 'באיזו חנות להפסיק לחפש?', heNew: 1, src: 'excludedstores.js' },
    { id: 'store_name_first', cat: 'question', en: 'Type or say a store name first.', he: 'קודם הקלידו או אמרו שם של חנות.', heNew: 1, src: 'excludedstores.js' },
    { id: 'store_ask_which', cat: 'question', en: 'Which store? Say the store name, like Walmart.', he: 'איזו חנות? אמרו את שם החנות, למשל וולמארט.', heNew: 1, src: 'storecall.js' },
    // wake word on/off (wakeword.js)
    { id: 'wake_on', cat: 'setting', en: 'Wake word on. While the app is open, say Hey AIN Shop and I will listen. It cannot listen when the app is closed.', src: 'wakeword.js', heDeferred: 1 },
    { id: 'wake_on_failed', cat: 'setting', en: 'Wake word is on, but listening could not start here. While the app is open, say Hey AIN Shop, or tap the talk button.', src: 'wakeword.js', heDeferred: 1 },
    { id: 'wake_unavailable', cat: 'setting', en: 'Wake word listening is not available here. Tap the talk button instead.', he: 'האזנה למילת ההפעלה לא זמינה כאן. הקישו על כפתור הדיבור במקום.', heNew: 1, src: 'wakeword.js' },
    { id: 'wake_off', cat: 'setting', en: 'Wake word off. Tap the talk button when you want me to listen.', he: 'מילת ההפעלה כבויה. הקישו על כפתור הדיבור כשתרצו שאקשיב.', heNew: 1, src: 'wakeword.js' }
  ];

  function norm(t) { return String(t || '').toLowerCase().replace(/[’‘]/g, "'").replace(/[—–]/g, '-').replace(/\s+/g, ' ').trim(); }
  var INDEX = null;
  function index() {
    if (INDEX) return INDEX;
    INDEX = {};
    CATALOG.forEach(function (e) {
      ['en', 'he'].forEach(function (l) { if (e[l]) INDEX[l + '|' + norm(e[l])] = e; });
    });
    return INDEX;
  }
  function lang2(l) { return String(l || 'en').slice(0, 2) === 'he' ? 'he' : 'en'; }
  // The catalog entry whose sentence IS this whole line, or null.
  function lookup(text, lang) { return index()[lang2(lang) + '|' + norm(text)] || null; }

  // ---- test 140 round 2 (Nati, Dec 28): FOUR recorded sets ----
  // en-US (American), en-GB (British), en-AU (Australian), he (Hebrew). Every set is the
  // SAME recorded voice (marin, a woman) — only the accent / language differs. Files:
  // /voice/<set>/<id>-<take>.m4a. Which set plays follows what he chose BY VOICE
  // (voicechoice.js, saved on the phone): Hebrew language -> he; English + British accent
  // -> en-GB; Australian -> en-AU; anything else -> en-US.
  // FALLBACK (decided, round 2): a missing clip is the PHONE VOICE in his chosen language and
  // accent — never another set's clip (an American take after he asked for British would
  // ignore his choice) and never another language's clip. Two more cases are the phone voice:
  //   - he chose a man's or in-between voice: every recorded set is a woman (marin), so a
  //     clip would contradict his choice;
  //   - he chose an accent that has no recorded set (Irish, Indian, Canadian, South African).
  var SETS = ['en-US', 'en-GB', 'en-AU', 'he'];
  var SET_LANG = { 'en-US': 'en', 'en-GB': 'en', 'en-AU': 'en', he: 'he' };
  var RECORDED_GENDER = 'woman';   // the voice of every set (marin)
  function choice() {
    try { var V = root.BAIN_VOICECHOICE; if (V && V.current) { var c = V.current(); if (c) return { accent: c.accent || null, gender: c.gender || 'woman' }; } } catch (e) {}
    return { accent: null, gender: 'woman' };
  }
  // -> the set id, or null when no recorded set fits his choice (phone voice).
  function setFor(lang, ch) {
    ch = ch || choice();
    if (ch.gender && ch.gender !== RECORDED_GENDER) return null;
    if (lang2(lang) === 'he') return 'he';
    var a = ch.accent ? String(ch.accent) : '';
    if (!a || a === 'en-US') return 'en-US';
    return SETS.indexOf(a) >= 0 ? a : null;
  }
  // Hebrew: an English catalog line the code says is spoken as the catalog's Hebrew sentence
  // (whole line only, never a part). Round 2 Hebrew lines marked heNew are NEW translations that
  // still need Nati's check. Any other text — and every other language — is returned unchanged.
  function localize(text, lang) {
    if (lang2(lang) !== 'he') return text;
    var e = index()['en|' + norm(text)];
    return e && e.he ? e.he : text;
  }

  var manifest = null;   // { base: '/voice/', sets: { 'en-US': { still_checking: 3, ... }, 'en-GB': {...}, ... } }
  var turn = {};         // set|id -> last take played
  function setManifest(m) { manifest = (m && typeof m === 'object') ? m : null; return !!manifest; }
  function capsOn() {
    try { var FG = root.BAIN_FEATURES; if (FG && !FG.on('recorded_lines')) return false; } catch (eG) { return false; }   // hidden until its tests pass
    try { return !!(root.AIN_NATIVE_CAPS && root.AIN_NATIVE_CAPS.clips); } catch (e) { return false; }
  }
  // The manifest's table for one set. A test-140-round-1 style manifest ({ en: {...}, he: {...} })
  // is read as en-US / he (nothing was ever published in that shape; kept only so it can't misplay).
  function setTable(set) {
    if (!manifest) return null;
    var s = manifest.sets && typeof manifest.sets === 'object' ? manifest.sets[set] : null;
    if (!s && !manifest.sets) s = set === 'en-US' ? manifest.en : set === 'he' ? manifest.he : null;
    return s && typeof s === 'object' ? s : null;
  }
  function recordedTakes(id, set) { var m = setTable(set); var n = m ? Number(m[id]) : 0; return isFinite(n) && n > 0 ? Math.floor(n) : 0; }
  function setPath(set) { return manifest && manifest.sets ? set : SET_LANG[set]; }   // old shape kept its files under en/ he/

  // -> { id, take, url, set } when this whole line has a recording in HIS set and the
  //    app can play it; otherwise null (phone voice, as before).
  function clipFor(text, lang, ch) {
    if (!capsOn() || !manifest) return null;
    var set = setFor(lang, ch); if (!set) return null;
    var e = lookup(text, SET_LANG[set]); if (!e) return null;
    var n = recordedTakes(e.id, set); if (!n) return null;
    var take = ((turn[set + '|' + e.id] || 0) % n) + 1; turn[set + '|' + e.id] = take;
    var base = String(manifest.base || '/voice/');
    return { id: e.id, take: take, set: set, url: base + setPath(set) + '/' + e.id + '-' + take + '.m4a' };
  }
  // Loaded only when the app says it can play clips — no request otherwise.
  function load() {
    if (!capsOn() || typeof root.fetch !== 'function') return Promise.resolve(false);
    return root.fetch('/voice/manifest.json', { cache: 'no-cache' }).then(function (r) { return r.ok ? r.json() : null; }).then(setManifest).catch(function () { return false; });
  }
  // The script for one set: one row per take (file name + sentence). The three English sets
  // read the SAME English sentences; only the accent instruction differs.
  function script(langOrSet) {
    var set = SETS.indexOf(langOrSet) >= 0 ? langOrSet : (lang2(langOrSet) === 'he' ? 'he' : 'en-US');
    var l = SET_LANG[set], out = [];
    CATALOG.forEach(function (e) { if (!e[l]) return; var n = e.takes || 1; for (var t = 1; t <= n; t++) out.push(e.id + '-' + t + '\t' + e[l]); });
    return out;
  }

  // Build 129: are any recordings actually playable here right now, for HIS set?
  // voicemode.js says "recorded lines" only when true.
  function ready(lang) {
    if (!capsOn() || !manifest) return false;
    var set = setFor(lang); if (!set) return false;
    var m = setTable(set); if (!m) return false;
    for (var k in m) if (Number(m[k]) > 0) return true;
    return false;
  }
  var api = { CATALOG: CATALOG, SETS: SETS, SET_LANG: SET_LANG, RECORDED_GENDER: RECORDED_GENDER, lookup: lookup, localize: localize, setFor: setFor, clipFor: clipFor, setManifest: setManifest, load: load, script: script, ready: ready };
  root.BAIN_VOICELINES = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  if (typeof root.document !== 'undefined') { try { load(); } catch (e) {} }
})(typeof window !== 'undefined' ? window : globalThis);
