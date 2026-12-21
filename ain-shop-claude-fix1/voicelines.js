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
   File layout: /voice/<lang>/<id>-<take>.m4a  (AAC, mono, 48 kHz,
   ~-16 LUFS). See voice/README.md. */
(function (root) {
  'use strict';
  // cat: listen | wait | camera | greet | question | error | confirm | setting | help
  var CATALOG = [
    // listening / starting
    { id: 'listen', cat: 'listen', en: "I'm listening. What would you like to buy?", he: 'אני מקשיב. מה תרצה לקנות?' },
    { id: 'nudge', cat: 'listen', en: 'Still listening — just say what you want to buy.', he: 'אני עדיין מקשיב — פשוט תגיד מה אתה רוצה לקנות.', takes: 2 },
    { id: 'say_again', cat: 'listen', en: 'Okay, say it again.' },
    { id: 'what_else', cat: 'listen', en: 'What else would you like to find?', takes: 2 },
    // waiting while searching (heard most — several takes)
    { id: 'still_checking', cat: 'wait', en: 'Still checking more stores.', takes: 3 },
    { id: 'almost_there', cat: 'wait', en: 'Almost there — still checking.', takes: 3 },
    // Hebrew turn-mode wait line (turntalk ackLine -> i18n "searching").
    // English says "Looking for <his words>." there (dynamic), so en-only
    // recording would never play: Hebrew only.
    { id: 'searching', cat: 'wait', he: 'מחפש בחנויות…', takes: 3, src: 'i18n.js' },
    // greetings (nameless only — a named greeting is the phone voice)
    { id: 'greet', cat: 'greet', en: 'Hi, welcome to AIN Shop. What would you like to buy today?', he: 'שלום, ברוכים הבאים ל־AIN Shop. מה תרצו לקנות היום?' },
    { id: 'greet_call', cat: 'greet', en: "Hi, I'm Ayin Shop. What would you like to buy?", he: 'שלום, אני עין שופ. מה תרצה לקנות?' },
    { id: 'goodbye', cat: 'greet', en: 'Goodbye.' },
    // name questions / answers without a name in them
    { id: 'ask_name', cat: 'question', en: "Welcome to AIN Shop. What's your name? You can say skip if you'd rather not say.", he: 'ברוכים הבאים ל־AIN Shop. מה שמך? אפשר לומר דלג אם לא רוצים לומר.' },
    { id: 'name_skip', cat: 'confirm', en: "No problem — I'll just say hi without a name. What would you like to buy today?", he: 'אין בעיה — אגיד שלום בלי שם. מה תרצו לקנות היום?' },
    { id: 'name_cleared', cat: 'confirm', en: 'Done — I forgot your name. What would you like to buy today?', he: 'בסדר, שכחתי את השם. מה תרצו לקנות היום?' },
    { id: 'name_again', cat: 'question', en: 'Sure — what name should I use now?', he: 'בסדר, מה השם החדש?' },
    { id: 'name_unknown', cat: 'confirm', en: "You haven't told me your name yet.", he: 'עוד לא אמרת לי את השם שלך.' },
    // confirmations
    { id: 'forget_that', cat: 'confirm', en: 'Okay, forget that.' },
    { id: 'last_one', cat: 'confirm', en: 'That was the last one.' },
    { id: 'nothing_yet', cat: 'confirm', en: 'Nothing to read yet. Say what you would like to find.' },
    // errors
    { id: 'search_failed', cat: 'error', en: "The search didn't work right now. Please try again." },
    { id: 'limit_reached', cat: 'error', en: "Today's search limit for this phone is reached. Please try again tomorrow." },
    { id: 'nothing_found', cat: 'error', en: 'I did not find anything for that. Say it another way, or name a store.' },
    { id: 'mic_blocked', cat: 'error', en: 'The microphone is blocked for this page. Allow the microphone in your browser settings, or type your search below.' },
    { id: 'wake_unclear', cat: 'error', en: "I didn't catch the new wake word. Say: change my wake word to, then the word you want." },
    // Phase 3 settings (voiceprefs.js)
    { id: 'rate_normal', cat: 'setting', en: 'Back to normal reading speed.' },
    { id: 'rate_faster', cat: 'setting', en: 'Okay, reading faster.' },
    { id: 'rate_fastest', cat: 'setting', en: 'Okay, reading fastest.' },
    { id: 'rate_slower', cat: 'setting', en: 'Okay, reading slower.' },
    { id: 'rate_max', cat: 'setting', en: 'I am already reading at my fastest.' },
    { id: 'rate_min', cat: 'setting', en: 'I am already reading at my slowest.' },
    { id: 'price_on', cat: 'setting', en: 'Okay, just the price from now on. Say full details to hear everything again.' },
    { id: 'price_off', cat: 'setting', en: 'Okay, full details again.' },
    { id: 'haptic_on', cat: 'setting', en: 'Vibration on.' },
    { id: 'haptic_off', cat: 'setting', en: 'Vibration off.' },
    // Phase 3 helper (helpersend.js)
    { id: 'helper_none', cat: 'question', en: "I don't have your helper's number yet. Say: my helper's number is, then the number." },
    { id: 'helper_nothing', cat: 'error', en: 'There is nothing to send yet. Search for something first, then say send this to my helper.' },
    { id: 'helper_cancel', cat: 'confirm', en: 'Okay, I did not send it.' },
    { id: 'helper_forgot', cat: 'confirm', en: "Done — I forgot your helper's number." },
    { id: 'helper_opening', cat: 'confirm', en: 'Opening Messages with the message written. Press Send when you are ready.' },
    { id: 'helper_unclear', cat: 'error', en: "I didn't catch the number. Say: my helper's number is, then the number." },
    // Dec 21, 2026 expansion — `src` is the file that says it word for
    // word (no src = turntalk.js / name.js / ai.js / helpersend.js);
    // tests/test-recorded-lines.mjs checks every line. en-only = no
    // existing translation; none were invented.
    // microphone handovers (turntalk.js)
    { id: 'cant_hear_phone', cat: 'error', en: "I can't hear you in the app. Trying the phone's own listening instead." },
    { id: 'cant_hear_call', cat: 'error', en: "I can't hear you in the app, so I'll switch to the live voice call instead." },
    { id: 'listen_blocked_call', cat: 'error', en: "The phone's built-in listening is blocked in this app, so I'll switch to the live voice call instead." },
    { id: 'wake_unclear_short', cat: 'error', en: "I didn't catch the new wake word." },
    // camera (vcmd.js say$('camera'))
    { id: 'camera', cat: 'camera', en: 'Opening the camera.', he: 'פותח את המצלמה.', src: 'vcmd-i18n.js' },
    // shopping list (shoppinglist.js)
    { id: 'list_ask_add', cat: 'question', en: 'What should I add to your shopping list?', src: 'shoppinglist.js' },
    { id: 'list_ask_remove', cat: 'question', en: 'What should I remove from your shopping list?', src: 'shoppinglist.js' },
    { id: 'list_ask_clear', cat: 'question', en: 'Are you sure you want to clear your whole shopping list?', src: 'shoppinglist.js' },
    { id: 'list_empty', cat: 'confirm', en: 'Your shopping list is empty.', src: 'shoppinglist.js' },
    { id: 'list_already_empty', cat: 'confirm', en: 'Your shopping list is already empty.', src: 'shoppinglist.js' },
    { id: 'list_cleared', cat: 'confirm', en: 'Your shopping list is cleared.', src: 'shoppinglist.js' },
    { id: 'list_kept', cat: 'confirm', en: 'Okay, I kept your shopping list as it is.', src: 'shoppinglist.js' },
    { id: 'list_empty_deals', cat: 'confirm', en: 'Your shopping list is empty, so there is nothing to watch for deals.', src: 'shoppinglist.js' },
    // store questions (favorites.js, excludedstores.js, storecall.js)
    { id: 'fav_ask_remove', cat: 'question', en: 'Which store should I remove from your favorites?', src: 'favorites.js' },
    { id: 'fav_ask_add', cat: 'question', en: 'Which store should I add to your favorites?', src: 'favorites.js' },
    { id: 'fav_ask_set', cat: 'question', en: 'Which stores do you want as favorites?', src: 'favorites.js' },
    { id: 'excl_ask_again', cat: 'question', en: 'Which store should I search again?', src: 'excludedstores.js' },
    { id: 'excl_ask_stop', cat: 'question', en: 'Which store should I stop searching?', src: 'excludedstores.js' },
    { id: 'store_name_first', cat: 'question', en: 'Type or say a store name first.', src: 'excludedstores.js' },
    { id: 'store_ask_which', cat: 'question', en: 'Which store? Say the store name, like Walmart.', src: 'storecall.js' },
    // wake word on/off (wakeword.js)
    { id: 'wake_on', cat: 'setting', en: 'Wake word on. While the app is open, say Hey AIN Shop and I will listen. It cannot listen when the app is closed.', src: 'wakeword.js' },
    { id: 'wake_on_failed', cat: 'setting', en: 'Wake word is on, but listening could not start here. While the app is open, say Hey AIN Shop, or tap the talk button.', src: 'wakeword.js' },
    { id: 'wake_unavailable', cat: 'setting', en: 'Wake word listening is not available here. Tap the talk button instead.', src: 'wakeword.js' },
    { id: 'wake_off', cat: 'setting', en: 'Wake word off. Tap the talk button when you want me to listen.', src: 'wakeword.js' }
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

  var manifest = null;   // { en: { still_checking: 3, ... }, he: {...}, base: '/voice/' }
  var turn = {};         // id -> last take played
  function setManifest(m) { manifest = (m && typeof m === 'object') ? m : null; return !!manifest; }
  function capsOn() {
    try { var FG = root.BAIN_FEATURES; if (FG && !FG.on('recorded_lines')) return false; } catch (eG) { return false; }   // hidden until its tests pass
    try { return !!(root.AIN_NATIVE_CAPS && root.AIN_NATIVE_CAPS.clips); } catch (e) { return false; }
  }
  function recordedTakes(id, l) { var m = manifest && manifest[l]; var n = m ? Number(m[id]) : 0; return isFinite(n) && n > 0 ? Math.floor(n) : 0; }

  // -> { id, take, url } when this whole line has a recording and the
  //    iPhone app can play it; otherwise null (phone voice, as before).
  function clipFor(text, lang) {
    if (!capsOn() || !manifest) return null;
    var e = lookup(text, lang); if (!e) return null;
    var l = lang2(lang), n = recordedTakes(e.id, l); if (!n) return null;
    var take = ((turn[l + e.id] || 0) % n) + 1; turn[l + e.id] = take;
    var base = String(manifest.base || '/voice/');
    return { id: e.id, take: take, url: base + l + '/' + e.id + '-' + take + '.m4a' };
  }
  // Loaded only when the iPhone app says it can play clips — no request otherwise.
  function load() {
    if (!capsOn() || typeof root.fetch !== 'function') return Promise.resolve(false);
    return root.fetch('/voice/manifest.json', { cache: 'no-cache' }).then(function (r) { return r.ok ? r.json() : null; }).then(setManifest).catch(function () { return false; });
  }
  // The script a voice actor reads: one line per take.
  function script(lang) {
    var l = lang2(lang), out = [];
    CATALOG.forEach(function (e) { if (!e[l]) return; var n = e.takes || 1; for (var t = 1; t <= n; t++) out.push(e.id + '-' + t + '\t' + e[l]); });
    return out;
  }

  // Build 129: are any recordings actually playable here right now? (iPhone
  // app with clips + the gate on + a manifest listing at least one line in
  // this language). voicemode.js says "recorded lines" only when true.
  function ready(lang) {
    if (!capsOn() || !manifest) return false;
    var m = manifest[lang2(lang)]; if (!m || typeof m !== 'object') return false;
    for (var k in m) if (Number(m[k]) > 0) return true;
    return false;
  }
  var api = { CATALOG: CATALOG, lookup: lookup, clipFor: clipFor, setManifest: setManifest, load: load, script: script, ready: ready };
  root.BAIN_VOICELINES = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  if (typeof root.document !== 'undefined') { try { load(); } catch (e) {} }
})(typeof window !== 'undefined' ? window : globalThis);
