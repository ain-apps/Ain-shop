/* AIN Shop — "remember me": personal memory ON THIS PHONE, with his yes (Dec 24, 2026).
   Nati, Dec 24 10:22 AM: remember name, sizes, stores, brands, corrections,
   past buys, lists and voice choice — ask permission once, keep it on the
   phone, nothing leaves the phone without his yes.

   TEST 138 ROUND 2 (Nati, Dec 27 2026: "Make everything on, memory not only test, live too."):
   memory is now ON BY DEFAULT on web and Android (DEFAULT_CONSENT). "Memory off" / the Settings
   switch stores his explicit 'no', which always wins and stays off; the first save made under the
   default says once: "Memory is on, on this phone only. Say "memory off" any time to stop."
   The question below is therefore only asked if the default is ever switched back to null.

   (Before round 2:) ONE question, asked once, in plain words, the first time he asks the app to
   remember something (or saves a size): "May I remember things about you …?"
     yes -> memory ON: what he tells it is saved on this phone, and the saved
            profile is given to the voice assistant / used to order results.
     no  -> memory OFF: nothing new is saved, nothing personal is sent; the
            question is not asked again (he can switch memory on by voice).
   Stored in localStorage 'bain:profile' — this phone only. This file has no
   fetch, no sendBeacon, no XMLHttpRequest. "Delete my data" (legal-common.js
   clearAll -> localStorage.clear) erases it with everything else, and
   "delete my memory" erases just the memory (after a yes).

   It REUSES the memory that already exists (never a second copy):
     name -> name.js (still phone-only: the name is never sent, even with yes)
     sizes -> sizes.js · liked stores -> favorites.js · never-search stores ->
     excludedstores.js (a setting he chose) · voice -> voicechoice.js ·
     lists -> shoppinglist.js · running low -> runninglow.js (its own rules).
   New here: brands he likes / does not like, stores he does not like (soft),
   his personal word list (corrections), what he SAID he bought, notes, and
   the private "what she heard" record (heard[], last 50, opt-in = memory on).

   Rules that do not change:
   - Past buys only from his own words ("I bought milk") — never searches,
     taps, Buy buttons or store opens (same rule as runninglow.js).
   - Brands / stores / sizes are SOFT preferences: results are re-ordered,
     never hidden; he can ask "did you use my memory?".
   - A correction going to OTHER users still waits for his yes per correction
     (teaching.js). This personal word list is never shared.
   Pure parts (parse, yesNo, correctionPair, rank, aiRule, readBackLine) are
   ported to Android rules/ProfileMemory.kt and checked by parity fixtures
   (ain-shop-shared/tools/make-parity-fixtures.mjs).
   TEST 140 ROUND 2 (Nati, Dec 28 2026 — memory like ChatGPT/Google, LANGUAGE memory first):
   - new fields (all on this phone): family sizes ("my son's shoe size is 3"), usual groceries
     ("I usually buy milk and eggs"), rejected items — ONLY from his explicit words ("never show me
     X again"; nothing is learned from picks, skips or returns), and budget = the EXISTING price
     limit (pricelimit.js; no second copy).
   - edit by voice: "change my budget to 40 dollars", "change my son's shoe size to 4",
     "my shirt size is now medium".
   - temporary mode: "don't remember this" / "temporary chat" -> NOTHING new is saved anywhere
     (this memory, the learned words, the heard record, buys, history, teaching cases) until
     "remember again" or the app is closed. The flag itself is never stored. Saved memory is
     still used to help him (he can say "memory off" to stop that too).
   - language memory: "when I say X I mean Y" (any mix of Hebrew and English words), "I pronounce
     Nike as nikey" / "I say nikey for Nike", Hebrew "כשאני אומר X אני מתכוון ל Y" — the same
     personal word list (words[]), phone only; sharing still needs his yes per fix (unchanged).
   window.BAIN_PROFILE */
(function (root) {
  'use strict';
  var KEY = 'bain:profile';
  var MAX_BRANDS = 20, MAX_AVOID = 20, MAX_WORDS = 40, MAX_BUYS = 50, MAX_NOTES = 30, MAX_HEARD = 50, MAX_FAMILY = 20, MAX_USUAL = 40, MAX_REJECT = 30;
  var ASK_MS = 120000;   // the yes/no question stays open 2 minutes

  // ---------------------------------------------------------------- storage
  var mem = null;
  function ls() { try { return root.localStorage || null; } catch (e) { return null; } }
  function blank() { return { v: 1, consent: null, at: 0, brands: [], avoid: [], words: [], buys: [], notes: [], heard: [], family: [], usual: [], reject: [] }; }
  var LISTS = ['brands', 'avoid', 'words', 'buys', 'notes', 'heard', 'family', 'usual', 'reject'];
  // test 138 round 2 (Nati, Dec 27: "Make everything on, memory not only test, live too."): memory is ON
  // unless he turned it off. Stored 'consent' keeps only HIS explicit answer ('yes' / 'no'; null = never
  // answered); load() reports the EFFECTIVE value (null -> DEFAULT_CONSENT). A plain save never turns
  // the default into an explicit answer — only setConsent() writes his choice — so "memory off" stays off.
  var DEFAULT_CONSENT = 'yes';
  function readRaw() {
    var s = ls(), raw = null;
    try { raw = s ? s.getItem(KEY) : mem; } catch (e) { raw = mem; }
    var o = null; try { o = JSON.parse(raw || 'null'); } catch (e) { o = null; }
    return o && typeof o === 'object' ? o : null;
  }
  function rawConsent() { var o = readRaw(); return o && (o.consent === 'yes' || o.consent === 'no') ? o.consent : null; }
  function byDefault() { return rawConsent() === null; }
  function load() {
    var o = readRaw();
    var b = blank();
    b.consent = DEFAULT_CONSENT;
    if (!o) return b;
    b.consent = o.consent === 'yes' || o.consent === 'no' ? o.consent : DEFAULT_CONSENT;
    b.at = Number(o.at) || 0;
    LISTS.forEach(function (k) { if (Array.isArray(o[k])) b[k] = o[k].filter(function (x) { return x && typeof x === 'object'; }); });
    return b;
  }
  // explicit = this save carries HIS answer (setConsent only); every other save keeps the stored answer as it was
  function save(o, explicit) {
    var w = {}; for (var k in o) if (Object.prototype.hasOwnProperty.call(o, k)) w[k] = o[k];
    if (!explicit) w.consent = rawConsent();
    var v = JSON.stringify(w), s = ls(); try { if (s) s.setItem(KEY, v); else mem = v; } catch (e) { mem = v; }
  }
  function consent() { return load().consent; }
  function on() { return consent() === 'yes'; }
  // test 140 round 2: temporary mode lives only in this page's memory (never stored), so closing
  // the app ends it. canSave() is what every save asks; on() still means "use what is saved".
  var temp = false;
  function temporary() { return temp; }
  function setTemporary(b) { temp = !!b; lastSaved = null; tellAI(); return temp; }
  function canSave() { return on() && !temp; }
  function setConsent(v) { var o = load(); o.consent = v === 'yes' ? 'yes' : v === 'no' ? 'no' : null; o.at = Date.now(); save(o, true); tellAI(); return consent(); }
  // one short line, once per phone, the first time memory saves something while it is on by default
  var TOLD_KEY = 'bain:profile:told';
  var DEFAULT_NOTE = 'Memory is on, on this phone only. Say "memory off" any time to stop.';
  function defaultNote() {
    if (!byDefault()) return '';
    try { var s = ls(); if (!s || s.getItem(TOLD_KEY)) return ''; s.setItem(TOLD_KEY, '1'); } catch (e) { return ''; }
    return DEFAULT_NOTE;
  }

  // ---------------------------------------------------------------- words
  function norm(s) {
    return String(s == null ? '' : s).toLowerCase().replace(/[’‘`]/g, "'").replace(/'/g, '').replace(/[^a-z0-9$. \u0590-\u05ff]+/g, ' ').replace(/\s+/g, ' ').trim();
  }
  function strip(t) { return t.replace(/^(?:(?:please|ok|okay|hey|ain shop|ayin shop|so|and|also|oh) )+/, '').replace(/(?: please| thanks| thank you)+$/, '').trim(); }
  function cleanVal(v) { return String(v || '').replace(/^(?:the|a|an|some|that) /, '').replace(/ (?:today|yesterday|this morning|please|too|as well)$/, '').trim(); }
  function title(s) { return String(s || '').split(' ').map(function (w) { return w ? w.charAt(0).toUpperCase() + w.slice(1) : w; }).join(' '); }
  function joinList(a) { a = a.filter(Boolean); if (a.length <= 1) return a.join(''); if (a.length === 2) return a[0] + ' and ' + a[1]; return a.slice(0, -1).join(', ') + ' and ' + a[a.length - 1]; }

  // ---------------------------------------------------------------- pure: what the words are (Android parity)
  var YES = /^(?:yes|yeah|yep|yup|sure|ok|okay|yes please|go ahead|of course|please do|that s fine|thats fine|fine|yes you can|you can|alright|all right)$/;
  var NO = /^(?:no|nope|nah|no thanks|no thank you|dont|do not|not now|never|no dont|no you cant|please dont)$/;
  function yesNo(text) { var t = strip(norm(text)); if (YES.test(t)) return 'yes'; if (NO.test(t)) return 'no'; return null; }

  var RE = {
    on: [/^(?:turn on|switch on|start|enable) (?:the |your |my )?memory$/, /^(?:turn|switch) (?:the )?memory (?:back )?on$/, /^memory on$/, /^(?:you can |please )?remember me$/, /^you can remember (?:things|things about me|me)$/],
    off: [/^(?:turn off|switch off|stop|disable) (?:the |your |my )?memory$/, /^(?:turn|switch) (?:the )?memory off$/, /^memory off$/, /^stop remembering(?: me| things| things about me)?$/, /^(?:dont|do not) remember (?:me|anything|things)(?: about me)?$/],
    readback: [/^what (?:do|did) you (?:remember|know|have saved|keep) about me$/, /^what do you remember$/, /^what have you (?:remembered|saved|kept)(?: about me)?$/, /^(?:tell me|read me|say) what you remember(?: about me)?$/, /^what s in (?:your|my) memory$/, /^whats in (?:your|my) memory$/, /^what is in (?:your|my) memory$/, /^is (?:my )?memory on$/],
    wipe: [/^(?:delete|erase|clear|wipe|reset) (?:all )?(?:of )?my memory$/, /^(?:delete|erase|clear|wipe|reset) (?:your|the) memory(?: of me| about me)?$/, /^forget everything(?: about me| you know about me| you remember)?$/, /^forget all about me$/],
    heardRead: [/^what did you (?:just )?hear(?: me say)?$/, /^(?:read me |tell me |say )?what you heard$/, /^what have you heard$/, /^what did i say$/],
    heardWipe: [/^(?:delete|erase|clear|forget) what you heard$/, /^(?:delete|erase|clear) (?:the )?(?:heard|hearing) (?:list|record|log)$/, /^(?:delete|erase|clear|forget) what you ve heard$/],
    why: [/^did you use my memory$/, /^did (?:my )?memory (?:change|affect) (?:that|this|the search|these results|the results)$/, /^why these results$/, /^why did you (?:put|show|read) (?:that|those|these|this|it) first$/, /^did you use what you remember$/]
  };
  function any(list, t) { for (var i = 0; i < list.length; i++) if (list[i].test(t)) return true; return false; }
  var SIZE_KINDS = '(shirt|shirts|pants|shoe|shoes|jacket|jackets|hat|hats|dress|dresses|skirt|skirts|sneakers|boots)';
  // test 140 round 2 — family members whose sizes he may tell (one general list of relations, no names)
  var FAMILY = '(son|daughter|wife|husband|kid|child|baby|boy|girl|mom|mother|dad|father|brother|sister|grandson|granddaughter|partner|boyfriend|girlfriend)';
  var TEMP_ON = [/^(?:dont|do not) (?:remember|save|keep|store) (?:this|that|any of this|this conversation|this chat|what i say(?: now)?)(?: please)?$/, /^(?:start |turn on |use |go into |switch to )?(?:a )?(?:temporary|private|incognito) (?:mode|chat|conversation)(?: on)?$/, /^(?:this is |keep this |lets go )?off the record$/];
  var TEMP_OFF = [/^(?:temporary|private|incognito) (?:mode|chat) off$/, /^(?:stop|end|turn off|exit|leave|close) (?:the )?(?:temporary|private|incognito) (?:mode|chat|conversation)$/, /^(?:you can )?(?:start )?remember(?:ing)? again$/, /^back on the record$/];
  var NOT_FORGET = /^(?:my )?(?:location|zip|zip code|history|data|account|name|sizes?|(?:shirt|pants|shoe|shoes|jacket|hat|dress|skirt) size|favorites?|favourites?|favorite stores?|list|shopping list|wake word|price limit|it|this|number \d+|item \d+|number [a-z]+|item [a-z]+)$/;
  // -> null | { kind, ... }   kinds: on off readback wipe heard_read heard_wipe why forget
  //    remember_size remember_like remember_dislike remember_word remember_buy remember_name remember_note bought
  function parse(text) {
    var t = strip(norm(text));
    if (!t || t.length > 140) return null;
    if (any(RE.on, t)) return { kind: 'on' };
    if (any(RE.off, t)) return { kind: 'off' };
    if (any(RE.readback, t)) return { kind: 'readback' };
    if (any(RE.wipe, t)) return { kind: 'wipe' };
    if (any(RE.heardWipe, t)) return { kind: 'heard_wipe' };
    if (any(RE.heardRead, t)) return { kind: 'heard_read' };
    if (any(RE.why, t)) return { kind: 'why' };
    // ---- test 140 round 2 ----
    var m0;
    if (any(TEMP_ON, t)) return { kind: 'temp_on' };
    if (any(TEMP_OFF, t)) return { kind: 'temp_off' };
    // rejected items: ONLY his explicit words (never learned from picks, skips or returns)
    if ((m0 = /^(?:please )?(?:never|dont|do not) (?:ever )?show me (?:any )?(.+?) (?:again|anymore|any more|ever again)$/.exec(t)) || (m0 = /^i (?:never|dont|do not) want to see (?:any )?(.+?) (?:again|anymore|any more|ever again)$/.exec(t))) {
      var rj = cleanVal(m0[1]); if (!rj || /^(?:it|this|that|them|those|these|anything|everything|prices?|the price|results?|ads?)$/.test(rj) || /\b(?:over|under|above|below|more than|less than)\b|\$|\d/.test(rj)) return null;
      return { kind: 'reject', name: rj };
    }
    if ((m0 = /^(?:you can |its ok to |it is ok to )?show me (?:any )?(.+?) again$/.exec(t))) { var ur = cleanVal(m0[1]); if (ur && !/^(?:it|this|that|them|the list|the results|results|number \d+|the first one|the last one)$/.test(ur)) return { kind: 'unreject', name: ur }; return null; }
    // edit by voice: "change my budget to 40 dollars", "change my son's shoe size to 4", "my shirt size is now medium"
    if ((m0 = /^(?:change|update|set|make) my (.+?) to (.+)$/.exec(t)) || (m0 = /^my (.+?) is now (.+)$/.exec(t))) { var ed = editOf(m0[1], m0[2]); if (ed) return ed; return null; }
    // language memory, said without "remember": pronunciation + Hebrew forms (the same word list)
    var lw = langWord(t); if (lw) return lw;
    var fm = /^forget (?:that )?(?:i like |i love |i prefer |i dont like |i do not like |i hate |i bought |the word |my brand |about )?(.+)$/.exec(t);
    if (fm) { var what = cleanVal(fm[1]); if (!what || NOT_FORGET.test(what) || NOT_FORGET.test(fm[1])) return null; return { kind: 'forget', what: what === 'that' || what === 'last one' || what === 'the last one' ? 'last' : what }; }
    var bm = /^i (?:just |already )?(?:bought|purchased) (.+)$/.exec(t);
    if (bm) { var bi = cleanVal(bm[1]); if (bi && !/^(?:it|this|that|one|them|something|stuff|things)$/.test(bi)) return { kind: 'bought', item: bi }; return null; }
    var rm = /^remember (?:that )?(.+)$/.exec(t);
    if (!rm) return null;
    var r = rm[1].trim();
    // never steal: the watch list ("remember this item", "remember I'm looking for …"), reminders ("remember to …")
    if (/^(?:this|that|it|these|those|this one|that one|this item|that item|this product|the item|the second one|the first one|number \d+|item \d+)$/.test(r) || /^(?:im|i am) looking for\b/.test(r) || /^to\b/.test(r) || /^(?:where|which|what|how)\b/.test(r)) return null;
    var m;
    if ((m = /^my name is ([a-z\u0590-\u05ff'-]+)$/.exec(r))) return { kind: 'remember_name', name: m[1] };
    var lw2 = langWord(r, true); if (lw2) return lw2;
    if ((m = new RegExp('^my ' + FAMILY + 's ' + SIZE_KINDS + ' size is (.+)$').exec(r))) return { kind: 'remember_family', who: m[1], size_kind: m[2], value: sizeVal(m[3]) };
    if ((m = new RegExp('^my ' + FAMILY + ' (?:wears|takes) (?:a )?(?:size )?(.+?) (?:in )?' + SIZE_KINDS + '$').exec(r))) return { kind: 'remember_family', who: m[1], size_kind: m[3], value: sizeVal(m[2]) };
    if ((m = /^my budget is (.+)$/.exec(r))) { var bv = cleanVal(m[1]); return bv ? { kind: 'remember_budget', value: bv } : null; }
    if ((m = /^(?:i (?:usually|always|regularly|normally) (?:buy|get|order)|my usual (?:groceries|shopping|items|list) (?:are|is)|my usual groceries include) (.+)$/.exec(r))) {
      // a comma between items is kept as "and" (norm() drops commas)
      var mc = /^(?:remember (?:that )?)?(?:i (?:usually|always|regularly|normally) (?:buy|get|order)|my usual (?:groceries|shopping|items|list) (?:are|is)|my usual groceries include) (.+)$/.exec(strip(norm(String(text == null ? '' : text).replace(/,/g, ' and '))).replace(/(?: and)+ /g, ' and ').replace(/ and$/, ''));
      var us = cleanVal(mc ? mc[1] : m[1]); return us ? { kind: 'remember_usual', items: us } : null;
    }
    if ((m = new RegExp('^my ' + SIZE_KINDS + ' size is (.+)$').exec(r)) || (m = new RegExp('^my size (?:in|for) ' + SIZE_KINDS + ' is (.+)$').exec(r))) return { kind: 'remember_size', size_kind: m[1], value: sizeVal(m[2]) };
    if ((m = new RegExp('^i (?:wear|take) (?:a )?(?:size )?(.+?) (?:in )?' + SIZE_KINDS + '$').exec(r))) return { kind: 'remember_size', size_kind: m[2], value: sizeVal(m[1]) };
    if ((m = /^when i say (.+?) i mean (.+)$/.exec(r)) || (m = /^(.+?) means (.+)$/.exec(r))) { var h = cleanVal(m[1]), mm = cleanVal(m[2]); if (h && mm && h !== mm) return { kind: 'remember_word', heard: h, meant: mm }; return null; }
    if ((m = /^i (?:just |already )?(?:bought|purchased) (.+)$/.exec(r))) { var b2 = cleanVal(m[1]); return b2 ? { kind: 'remember_buy', item: b2 } : null; }
    if ((m = /^i (?:dont|do not) (?:like|want|use|buy) (.+)$/.exec(r)) || (m = /^i (?:hate|avoid|dislike) (.+)$/.exec(r))) { var d = cleanVal(m[1]); return d ? { kind: 'remember_dislike', name: d } : null; }
    if ((m = /^i (?:like|love|prefer|really like) (.+)$/.exec(r)) || (m = /^my favou?rite (?:brand|store) is (.+)$/.exec(r))) { var l = cleanVal(m[1]); return l ? { kind: 'remember_like', name: l } : null; }
    if (r.length < 3) return null;
    return { kind: 'remember_note', text: r.slice(0, 120) };
  }
  function sizeVal(v) {
    var H = root.BAIN_HEARING, s = cleanVal(v);
    try { if (H && H.numbers) { var n = H.numbers('size ' + s); if (n.changes.length) s = n.text.replace(/^size /, ''); } } catch (e) {}
    return s.slice(0, 16);
  }

  // test 140 round 2: what "change my X to Y" edits. Only fields this memory (or the price limit) owns;
  // anything else ("change my wake word to …", "change my name to …", "set my location to …") -> null,
  // so its own command still gets the words.
  function editOf(field, value) {
    var f = cleanVal(field), v = cleanVal(value), m;
    if (!f || !v) return null;
    if (/^(?:budget|price limit|spending limit|max price|maximum price)$/.test(f)) return { kind: 'edit', field: 'budget', value: v };
    if ((m = new RegExp('^' + FAMILY + 's ' + SIZE_KINDS + ' size$').exec(f))) return { kind: 'edit', field: 'family', who: m[1], size_kind: m[2], value: sizeVal(v) };
    if ((m = new RegExp('^' + SIZE_KINDS + ' size$').exec(f)) || (m = new RegExp('^size (?:in|for) ' + SIZE_KINDS + '$').exec(f))) return { kind: 'edit', field: 'size', size_kind: m[1], value: sizeVal(v) };
    if ((m = /^favou?rite (brand|store)$/.exec(f))) return { kind: 'edit', field: 'favorite_' + m[1], value: v };
    return null;
  }
  // LANGUAGE memory (Nati's priority): his own words, how he says a brand, Hebrew / English mixed.
  // -> { kind: 'remember_word', heard, meant, how: 'pron'|'told' } or null. One rule for every word.
  // loose = the words came after "remember" (then "I say nikey for Nike" is clearly a teaching);
  // said alone only the unmistakable forms count ("I say yes for the second one" is not a word fix).
  function langWord(t, loose) {
    var m, h, mm, how = 'told';
    if ((m = /^i pronounce (.+?) (?:as|like) (.+)$/.exec(t)) || (loose && (m = /^i say (.+?) (?:as|like) (.+)$/.exec(t)))) { mm = m[1]; h = m[2]; how = 'pron'; }
    else if (loose && (m = /^i say (.+?) (?:for|when i mean|meaning|to mean) (.+)$/.exec(t))) { h = m[1]; mm = m[2]; how = 'pron'; }
    else if ((m = /^(?:when i say|if i say) (.+?) (?:i mean|i am saying|im saying) (.+)$/.exec(t)) || (loose && (m = /^(?:when you hear|if you hear) (.+?) (?:i mean|it means|that means|its) (.+)$/.exec(t)))) { h = m[1]; mm = m[2]; }
    // Hebrew: "(תזכור/תזכרי ש)כשאני אומר X אני מתכוון ל Y", "כשאני אומרת X הכוונה ל Y"
    else if ((m = /^(?:(?:תזכור|תזכרי|זכור|זכרי) (?:ש)?)?(?:כשאני|כאשר אני|אם אני) (?:אומר|אומרת) (.+?) (?:אני מתכוון|אני מתכוונת|הכוונה|זה) (?:ל|ל־|ל-)?\s?(.+)$/.exec(t))) { h = m[1]; mm = m[2]; }
    else return null;
    h = cleanVal(h); mm = cleanVal(mm);
    if (!h || !mm || norm(h) === norm(mm) || h.length > 40 || mm.length > 40) return null;
    return how === 'pron' ? { kind: 'remember_word', heard: h, meant: mm, how: how } : { kind: 'remember_word', heard: h, meant: mm };
  }

  // "no, I said Sam Edelman" right after "sam edleman boots": the words that changed, if they only SOUND
  // different (an unknown word heard for a real one). Known words ("bed" -> "red") are never learned
  // this way — he can still teach them on purpose ("remember when I say X I mean Y").
  function correctionPair(prev, corr) {
    var H = root.BAIN_HEARING;
    var a = norm(prev).split(' ').filter(Boolean), b = norm(corr).split(' ').filter(Boolean);
    if (!a.length || !b.length) return null;
    var i = 0; while (i < a.length && i < b.length && a[i] === b[i]) i++;
    var ea = a.length, eb = b.length; while (ea > i && eb > i && a[ea - 1] === b[eb - 1]) { ea--; eb--; }
    var da = a.slice(i, ea), db = b.slice(i, eb);
    if (!da.length || !db.length || da.length > 3 || db.length > 3) return null;
    var ja = da.join(''), jb = db.join('');
    if (ja === jb || ja.length < 3) return null;
    if (/\d/.test(ja) || /\d/.test(jb)) return null;
    var known = H && H.isKnown ? da.every(function (w) { return H.isKnown(w); }) : false;
    if (known) return null;
    var close = ja.charAt(0) === jb.charAt(0) && (H && H.editDistance ? H.editDistance(ja, jb) : 99) <= Math.max(2, Math.ceil(jb.length * 0.5));
    if (!close) return null;
    return { heard: da.join(' '), meant: db.join(' ') };
  }

  // soft order: liked brands first, disliked brands / stores last — nothing is ever removed.
  // items: [{ title, store }] -> { list, used: [{ name, how: 'first'|'last' }] }
  function hasWord(hay, needle) { var h = ' ' + norm(hay) + ' ', n = norm(needle); return !!n && h.indexOf(' ' + n + ' ') >= 0; }
  function rank(items, state) {
    var list = (items || []).slice(), used = [], seen = {};
    // test 140 round 2: items he EXPLICITLY said never to show again are left out (the one exception
    // to "never hide"; only his own "never show me X again" puts a name here)
    var rej = (state && state.reject || []).map(function (r) { return r.name; }).filter(Boolean);
    if (rej.length && list.length) {
      var hid = {};
      list = list.filter(function (p) { var t = (p && (p.title || p.name)) || ''; for (var i = 0; i < rej.length; i++) if (hasWord(t, rej[i])) { hid[rej[i]] = 1; return false; } return true; });
      Object.keys(hid).forEach(function (n) { used.push({ name: n, how: 'hidden' }); });
    }
    var likes = (state && state.brands || []).filter(function (b) { return b.like; }).map(function (b) { return b.name; });
    var dis = (state && state.brands || []).filter(function (b) { return !b.like; }).map(function (b) { return b.name; }).concat((state && state.avoid || []).map(function (s) { return s.name; }));
    if (!list.length || (!likes.length && !dis.length)) return { list: list, used: used };
    var hiddenUsed = used.slice();
    var scored = list.map(function (p, idx) {
      var sc = 0, t = (p && (p.title || p.name)) || '', st = (p && p.store) || '';
      likes.forEach(function (n) { if (hasWord(t, n)) { sc += 2; if (!seen['f' + n]) { seen['f' + n] = 1; used.push({ name: n, how: 'first' }); } } });
      dis.forEach(function (n) { if (hasWord(t, n) || hasWord(st, n)) { sc -= 2; if (!seen['l' + n]) { seen['l' + n] = 1; used.push({ name: n, how: 'last' }); } } });
      return { p: p, sc: sc, idx: idx };
    });
    scored.sort(function (x, y) { return y.sc - x.sc || x.idx - y.idx; });
    var moved = scored.some(function (x, k) { return x.idx !== k; });
    return { list: scored.map(function (x) { return x.p; }), used: moved ? used : hiddenUsed };
  }

  // the instruction section for the voice assistant — ONLY with his yes; otherwise it says nothing personal
  function aiRule(state, extras) {
    state = state || blank(); extras = extras || {};
    if (state.consent !== 'yes') return 'MEMORY: the person has not said yes to memory (or turned it off), so nothing personal from this phone is shared with you. Never claim to remember things about them. "Remember …", "what do you remember about me", "forget …" and "delete my memory" are handled by the phone itself; if they ask, the phone answers.';
    var p = [];
    var likes = state.brands.filter(function (b) { return b.like; }).map(function (b) { return title(b.name); });
    var dis = state.brands.filter(function (b) { return !b.like; }).map(function (b) { return title(b.name); }).concat(state.avoid.map(function (s) { return title(s.name); }));
    var sz = extras.sizes || {}, sk = Object.keys(sz);
    if (sk.length) p.push('sizes: ' + sk.map(function (k) { return k + ' ' + sz[k]; }).join(', '));
    if (likes.length) p.push('brands they like: ' + likes.join(', '));
    if ((extras.favorites || []).length) p.push('stores they like: ' + extras.favorites.join(', '));
    if (dis.length) p.push('brands or stores they do not like: ' + dis.join(', '));
    if (state.words.length) p.push('their own words (when the written words say the first, they meant the second): ' + state.words.slice(-12).map(function (w) { return '"' + w.heard + '" = "' + w.meant + '"'; }).join('; '));
    if (state.buys.length) p.push('things they told you they bought: ' + state.buys.slice(-6).map(function (b) { return b.item; }).join(', '));
    if (state.notes.length) p.push('notes they asked you to remember: ' + state.notes.slice(-6).map(function (n) { return n.text; }).join('; '));
    if ((state.family || []).length) p.push('family sizes: ' + state.family.slice(-8).map(function (f) { return f.who + ' ' + f.kind + ' ' + f.value; }).join(', '));
    if (extras.budget) p.push('budget (their price limit): ' + extras.budget);
    if ((state.usual || []).length) p.push('groceries they usually buy: ' + state.usual.slice(-12).map(function (u) { return u.item; }).join(', '));
    if ((state.reject || []).length) p.push('things they said never to show again (leave these out): ' + state.reject.slice(-12).map(function (r) { return r.name; }).join(', '));
    var tmp = extras.temporary ? ' TEMPORARY MODE: they asked you not to remember this conversation; the phone saves nothing new until they say "remember again" — never say you saved something.' : '';
    return 'MEMORY (the person said yes; saved on their phone, shared with you only to help them now): ' + (p.length ? p.join('. ') + '.' : 'nothing saved yet.') +
      ' Use memory as a SOFT preference only: put liked brands and stores first when they fit, mention a disliked one last, and NEVER hide, drop or refuse other results because of memory (the only exception: things they explicitly said never to show again); never search only one brand unless they ask. Add a saved size to clothing and shoe searches as a preference. If they ask whether memory changed a search, say exactly which saved thing you used, or that it did not. "Remember …", "what do you remember about me", "forget …" and "delete my memory" are done by the phone itself; just acknowledge briefly.' + tmp;
  }

  // what "what do you remember about me" says (pure given the state + the other modules' facts)
  function readBackLine(state, extras) {
    state = state || blank(); extras = extras || {};
    var p = [];
    p.push(state.consent === 'yes' ? 'Memory is on.' : state.consent === 'no' ? 'Memory is off, so I am not saving anything new.' : 'You have not said yes to memory yet, so I am not saving anything new.');
    if (extras.name) p.push('Your name is ' + extras.name + '.');
    var sz = extras.sizes || {}, sk = Object.keys(sz);
    if (sk.length) p.push('Your sizes: ' + sk.map(function (k) { return k + ' ' + sz[k]; }).join(', ') + '.');
    if ((state.family || []).length) p.push('Family sizes: ' + state.family.slice(-6).map(function (f) { return 'your ' + f.who + '\'s ' + f.kind + ' size is ' + f.value; }).join(', ') + '.');
    if (extras.budget) p.push('Your budget: ' + extras.budget + '.');
    if ((extras.favorites || []).length) p.push('Stores you like: ' + joinList(extras.favorites) + '.');
    if ((extras.excluded || []).length) p.push('Stores I never search: ' + joinList(extras.excluded) + '.');
    var likes = state.brands.filter(function (b) { return b.like; }).map(function (b) { return title(b.name); });
    var dis = state.brands.filter(function (b) { return !b.like; }).map(function (b) { return title(b.name); }).concat(state.avoid.map(function (s) { return title(s.name); }));
    if (likes.length) p.push('Brands you like: ' + joinList(likes) + '.');
    if (dis.length) p.push('You do not like: ' + joinList(dis) + '.');
    if (state.words.length) p.push('Words I fix for you: ' + state.words.slice(-5).map(function (w) { return w.heard + ' means ' + w.meant; }).join(', ') + '.');
    if (state.buys.length) p.push('You told me you bought: ' + joinList(state.buys.slice(-5).reverse().map(function (b) { return b.item; })) + '.');
    if (state.notes.length) p.push('You asked me to remember: ' + state.notes.slice(-3).map(function (n) { return n.text; }).join('; ') + '.');
    if ((state.usual || []).length) p.push('You usually buy: ' + joinList(state.usual.slice(-8).map(function (u) { return u.item; })) + '.');
    if ((state.reject || []).length) p.push('I never show you: ' + joinList(state.reject.slice(-6).map(function (r) { return r.name; })) + '.');
    if (extras.voice) p.push('My voice: ' + extras.voice + '.');
    if (extras.listCount) p.push('Your shopping list has ' + extras.listCount + ' item' + (extras.listCount === 1 ? '' : 's') + '.');
    if (state.heard.length) p.push('I keep the last ' + state.heard.length + ' thing' + (state.heard.length === 1 ? '' : 's') + ' I heard, on this phone only.');
    if (p.length === 1) p.push('I do not remember anything about you yet.');
    if (extras.temporary) p.push('Temporary mode is on, so I am not saving anything new until you say remember again.');
    p.push('It all stays on this phone. To remove one thing, say forget and the thing.');
    return p.join(' ');
  }

  // ---------------------------------------------------------------- the other modules' facts (read-only)
  function extras() {
    var x = { name: null, sizes: {}, favorites: [], excluded: [], voice: '', listCount: 0 };
    try { var N = root.BAIN_NAME; if (N && N.name) x.name = N.name() || null; } catch (e) {}
    try { var S = root.BAIN_SIZES; if (S && S.all) x.sizes = S.all() || {}; } catch (e) {}
    try { var F = root.BAIN_FAVORITES; if (F && F.list) x.favorites = F.list() || []; } catch (e) {}
    try { var X = root.BAIN_EXCLUDED; if (X && X.list) x.excluded = X.list() || []; } catch (e) {}
    try { var V = root.BAIN_VOICECHOICE; if (V && V.current) { var c = V.current(); if (c) x.voice = typeof c === 'string' ? c : (c.name ? c.name + (c.gender === 'man' ? ', a man\'s voice' : c.gender === 'woman' ? ', a woman\'s voice' : '') : ''); } } catch (e) {}
    try { var L = root.BAIN_SHOPLIST; if (L && L.count) x.listCount = Number(L.count()) || 0; } catch (e) {}
    try { var PL = root.BAIN_PRICELIMIT; if (PL && PL.getLimit) { var lim = PL.getLimit(); if (lim) x.budget = PL.display(lim); } } catch (e) {}
    if (temp) x.temporary = true;
    return x;
  }
  function isStore(name) {
    var F = root.BAIN_FAVORITES; if (!F || !F.KNOWN_STORES) return null;
    var k = norm(name).replace(/^the /, '').replace(/ /g, '');
    for (var i = 0; i < F.KNOWN_STORES.length; i++) { var s = F.KNOWN_STORES[i]; if (norm(s).replace(/^the /, '').replace(/[ ']/g, '') === k) return s; }
    return null;
  }
  function isBrand(name) { var W = root.BAIN_WHOLEITEM; try { return !!(W && W.brandIn && W.brandIn(name) === norm(name)); } catch (e) { return false; } }

  // ---------------------------------------------------------------- saving (only with his yes)
  function upsert(arr, keyName, entry, max) {
    var k = norm(entry[keyName]);
    for (var i = arr.length - 1; i >= 0; i--) if (norm(arr[i][keyName]) === k) arr.splice(i, 1);
    arr.push(entry); while (arr.length > max) arr.shift();
  }
  var lastSaved = null;   // { list, key } — so "forget that" knows what to forget
  function apply(cmd) {
    var o = load(), now = Date.now(), line = '';
    switch (cmd.kind) {
      case 'remember_name': {
        var N = root.BAIN_NAME, c = N && N.save ? N.save(cmd.name) : null;
        return c ? 'Got it, I\'ll call you ' + c + '. Your name stays on this phone only.' : 'I didn\'t catch the name. Say: my name is, and your first name.';
      }
      case 'remember_size': {
        var S = root.BAIN_SIZES, r = S && S.set ? S.set(cmd.size_kind, cmd.value) : null;
        return r ? 'Saved: your ' + r.kind + ' size is ' + r.value + '.' : 'I didn\'t catch that size.';
      }
      case 'remember_like': {
        var st = !isBrand(cmd.name) && isStore(cmd.name);
        if (st && root.BAIN_FAVORITES && root.BAIN_FAVORITES.add) { root.BAIN_FAVORITES.add(st); lastSaved = null; return ''; }   // favorites.js says its own line
        upsert(o.brands, 'name', { name: cmd.name, like: true, at: now }, MAX_BRANDS); for (var i = o.avoid.length - 1; i >= 0; i--) if (norm(o.avoid[i].name) === norm(cmd.name)) o.avoid.splice(i, 1);
        save(o); lastSaved = { list: 'brands', key: cmd.name };
        return 'Got it, you like ' + title(cmd.name) + '. I\'ll put it first when it fits, and still show everything else.';
      }
      case 'remember_dislike': {
        var st2 = isStore(cmd.name);
        if (st2) { upsert(o.avoid, 'name', { name: st2, at: now }, MAX_AVOID); lastSaved = { list: 'avoid', key: st2 }; }
        else { upsert(o.brands, 'name', { name: cmd.name, like: false, at: now }, MAX_BRANDS); lastSaved = { list: 'brands', key: cmd.name }; }
        save(o);
        return 'Got it, you don\'t like ' + title(st2 || cmd.name) + '. I\'ll put it last, but I won\'t hide it.' + (st2 ? ' If you never want it searched at all, you can tell me to exclude it.' : '');
      }
      case 'remember_word': {
        upsert(o.words, 'heard', { heard: cmd.heard, meant: cmd.meant, at: now, how: cmd.how === 'pron' ? 'pron' : 'told' }, MAX_WORDS); save(o); lastSaved = { list: 'words', key: cmd.heard };
        return 'Got it. When I hear ' + cmd.heard + ', I\'ll take it as ' + cmd.meant + '.';
      }
      case 'remember_buy': case 'bought': {
        o.buys.push({ item: cmd.item, at: now }); while (o.buys.length > MAX_BUYS) o.buys.shift(); save(o); lastSaved = { list: 'buys', key: cmd.item };
        return 'Got it, you bought ' + cmd.item + '.';
      }
      case 'remember_note': {
        upsert(o.notes, 'text', { text: cmd.text, at: now }, MAX_NOTES); save(o); lastSaved = { list: 'notes', key: cmd.text };
        return 'Got it, I\'ll remember that.';
      }
      // ---- test 140 round 2 ----
      case 'remember_family': case 'edit_family': {
        var fk = famKind(cmd.size_kind), fe = { who: cmd.who, kind: fk, value: cmd.value, at: now };
        for (var fi = o.family.length - 1; fi >= 0; fi--) if (o.family[fi].who === cmd.who && o.family[fi].kind === fk) o.family.splice(fi, 1);
        o.family.push(fe); while (o.family.length > MAX_FAMILY) o.family.shift(); save(o); lastSaved = { list: 'family', key: cmd.who + 's ' + fk + ' size' };
        return (cmd.kind === 'edit_family' ? 'Changed: ' : 'Saved: ') + 'your ' + cmd.who + '\'s ' + fk + ' size is ' + cmd.value + '.';
      }
      case 'remember_budget': {
        var PL = root.BAIN_PRICELIMIT, amt = PL && PL.parseAmount ? PL.parseAmount(cmd.value) : null, lim = amt ? PL.setLimit(amt) : null;
        if (!lim) return 'I didn\'t catch the amount. Say: my budget is, then the amount.';
        lastSaved = { list: 'budget', key: 'budget' };
        return 'Saved: your budget is ' + PL.speakLimit(lim) + '. I won\'t show anything over it. Say no price limit to remove it.';
      }
      case 'remember_usual': {
        var items = String(cmd.items).split(/\s*(?:,|\band\b|&)\s*/).map(cleanVal).filter(Boolean).slice(0, 12);
        if (!items.length) return '';
        items.forEach(function (it) { upsert(o.usual, 'item', { item: it, at: now }, MAX_USUAL); }); save(o); lastSaved = { list: 'usual', key: items[items.length - 1] };
        return 'Got it, you usually buy ' + joinList(items) + '.';
      }
      case 'reject': {
        upsert(o.reject, 'name', { name: cmd.name, at: now }, MAX_REJECT); save(o); lastSaved = { list: 'reject', key: cmd.name };
        return 'Okay, I won\'t show you ' + cmd.name + ' again. Say show me ' + cmd.name + ' again to undo it.';
      }
    }
    return line;
  }
  var FAM_KIND = { shoes: 'shoe', sneakers: 'shoe', boots: 'shoe', shirts: 'shirt', jackets: 'jacket', hats: 'hat', dresses: 'dress', skirts: 'skirt' };
  function famKind(k) { k = String(k || ''); return FAM_KIND[k] || k; }
  // "change my X to Y" — the field's own store; null when there is nothing to change it in
  function applyEdit(cmd) {
    if (cmd.field === 'budget') { var r = apply({ kind: 'remember_budget', value: cmd.value }); return r.indexOf('Saved: ') === 0 ? 'Changed. ' + r.slice(7, 8).toUpperCase() + r.slice(8) : r; }
    if (cmd.field === 'family') return apply({ kind: 'edit_family', who: cmd.who, size_kind: cmd.size_kind, value: cmd.value });
    if (cmd.field === 'size') { var S = root.BAIN_SIZES, z = S && S.set ? S.set(cmd.size_kind, cmd.value) : null; return z ? 'Changed: your ' + z.kind + ' size is ' + z.value + '.' : 'I didn\'t catch that size.'; }
    if (cmd.field === 'favorite_brand') return apply({ kind: 'remember_like', name: cmd.value });
    if (cmd.field === 'favorite_store') return apply({ kind: 'remember_like', name: cmd.value });
    return '';
  }
  function unreject(name) {
    var o = load(), w = norm(name), gone = [];
    o.reject = o.reject.filter(function (r) { if (norm(r.name) === w) { gone.push(r.name); return false; } return true; });
    if (!gone.length) return null;
    save(o); return gone;
  }
  function forget(what) {
    var o = load(), gone = [];
    if (what === 'last') { if (!lastSaved) return null; what = lastSaved.key; }
    var w = norm(what).replace(/^my /, '');
    // test 140 round 2: "forget my budget" clears the price limit it is kept in
    if (/^(?:budget|my budget)$/.test(w)) { var PL = root.BAIN_PRICELIMIT; if (PL && PL.getLimit && PL.getLimit()) { PL.clearLimit(); lastSaved = null; return ['your budget']; } return null; }
    var drop = function (k, f) { var keep = []; o[k].forEach(function (x) { if (norm(x[f]) === w || (x[f] && hasWord(x[f], w) && w.length >= 3)) gone.push(x[f]); else keep.push(x); }); o[k] = keep; };
    drop('brands', 'name'); drop('avoid', 'name'); drop('words', 'heard'); drop('buys', 'item'); drop('notes', 'text');
    drop('usual', 'item'); drop('reject', 'name');
    // family: "forget my son's shoe size" / "forget my son"
    var fkeep = []; o.family.forEach(function (x) { var lab = norm(x.who + 's ' + x.kind + ' size'); if (lab === w || norm(x.who) === w || norm(x.who + 's') === w || norm(x.who + 's sizes') === w) gone.push('your ' + x.who + '\'s ' + x.kind + ' size'); else fkeep.push(x); }); o.family = fkeep;
    if (!gone.length) { var keep2 = []; o.words.forEach(function (x) { if (norm(x.meant) === w) gone.push(x.heard); else keep2.push(x); }); o.words = keep2; }
    if (!gone.length) return null;
    save(o); lastSaved = null;
    return gone;
  }
  function wipe() {
    var o = blank(); save(o); lastSaved = null; lastUse = null;
    try { var S = root.BAIN_SIZES; if (S && S.forget && S.KINDS) S.KINDS.forEach(function (k) { S.forget(k); }); } catch (e) {}
    try { var N = root.BAIN_NAME; if (N && N.clear) N.clear(); } catch (e) {}
    try { var F = root.BAIN_FAVORITES; if (F && F.KEY) { var s = ls(); if (s) s.removeItem(F.KEY); } } catch (e) {}
    try { var HL = root.BAIN_HEARLEARN; if (HL && HL.clear) HL.clear(); } catch (e) {}   // test 137: the learning candidates go too
    tellAI();
    return true;
  }

  // ---------------------------------------------------------------- the "what she heard" record (phone only)
  function noteHeard(text) {
    if (!canSave()) return false;
    var t = String(text || '').replace(/\s+/g, ' ').trim().slice(0, 160); if (!t) return false;
    var o = load(); o.heard.push({ text: t, at: Date.now() }); while (o.heard.length > MAX_HEARD) o.heard.shift(); save(o); return true;
  }
  function heardLine() {
    var h = load().heard; if (!h.length) return on() ? 'I haven\'t kept anything I heard yet.' : 'I don\'t keep what I hear unless memory is on.';
    return 'The last things I heard, newest first: ' + h.slice(-5).reverse().map(function (x) { return x.text; }).join('. ') + '.';
  }
  function heardClear() { var o = load(), n = o.heard.length; o.heard = []; save(o); return n; }

  // ---------------------------------------------------------------- using memory
  var lastUse = null;   // what memory did to the last result list (for "did you use my memory?")
  function rankResults(items) {
    if (!on()) { lastUse = { used: [] }; return items; }
    var r = rank(items, load()); lastUse = { used: r.used, at: Date.now() }; return r.list;
  }
  function whyLine() {
    if (!on()) return 'No. Memory is off, so I didn\'t use anything about you.';
    if (!lastUse || !lastUse.used || !lastUse.used.length) return 'No, nothing you asked me to remember changed those results.';
    var f = lastUse.used.filter(function (u) { return u.how === 'first'; }).map(function (u) { return title(u.name); });
    var l = lastUse.used.filter(function (u) { return u.how === 'last'; }).map(function (u) { return title(u.name); });
    var hd = lastUse.used.filter(function (u) { return u.how === 'hidden'; }).map(function (u) { return u.name; });
    return 'Yes. ' + (f.length ? 'I put ' + joinList(f) + ' first, because you like ' + (f.length > 1 ? 'them' : 'it') + '. ' : '') + (l.length ? 'I put ' + joinList(l) + ' last, because you don\'t like ' + (l.length > 1 ? 'them' : 'it') + '. ' : '') +
      (hd.length ? 'I left out ' + joinList(hd) + ', because you told me never to show ' + (hd.length > 1 ? 'them' : 'it') + ' again. Nothing else was hidden.' : 'Nothing was hidden.');
  }
  // his words, put right by his own word list (only with memory on)
  function fixHeard(text) {
    var H = root.BAIN_HEARING;
    if (!on() || !H || !H.personalFix) return { text: String(text == null ? '' : text).trim(), changes: [] };
    return H.personalFix(text, load().words);
  }
  function wordList() { return on() ? load().words.slice() : []; }
  function hintWords() { return on() ? load().words.map(function (w) { return w.meant; }).concat(load().brands.filter(function (b) { return b.like; }).map(function (b) { return title(b.name); })).slice(-20) : []; }
  function noteCorrection(prev, corr) {
    if (!canSave()) return null;
    var p = correctionPair(prev, corr); if (!p) return null;
    var o = load(); upsert(o.words, 'heard', { heard: p.heard, meant: p.meant, at: Date.now(), how: 'said' }, MAX_WORDS); save(o);
    return p;
  }
  // Test 137 (hearlearn.js silent learning): a pair this phone learned by itself after 3 sightings
  // (how: 'silent'). Same list, same cap (40) as his corrections — but a learned word never replaces
  // a word he said or taught, and never pushes one of those out: only an older learned word goes.
  function learnWord(heard, meant) {
    if (!canSave()) return null;
    var h = norm(heard), m = norm(meant); if (!h || !m || h === m) return null;
    var o = load();
    for (var i = 0; i < o.words.length; i++) if (norm(o.words[i].heard) === h) { if (o.words[i].how !== 'silent') return null; o.words.splice(i, 1); break; }
    if (o.words.length >= MAX_WORDS) {
      var k = -1; for (var j = 0; j < o.words.length; j++) if (o.words[j].how === 'silent') { k = j; break; }
      if (k < 0) return null;
      o.words.splice(k, 1);
    }
    o.words.push({ heard: h, meant: m, at: Date.now(), how: 'silent' }); save(o);
    return { heard: h, meant: m };
  }
  function noteBought(item) {
    if (!canSave()) return false;
    var it = cleanVal(norm(item)); if (!it) return false;
    var o = load(); o.buys.push({ item: it, at: Date.now() }); while (o.buys.length > MAX_BUYS) o.buys.shift(); save(o); return true;
  }
  function rule() { return aiRule(load(), extras()); }
  // a live call that is already on hears about a change at once (no new session needed)
  function tellAI() {
    try {
      var A = root.BAIN_AI; if (!A || !A.active || !A.active() || !A.tell) return;
      A.tell('[The person changed their memory settings on the phone. From now on: ' + rule() + ' Say nothing about this now.]');
    } catch (e) {}
  }

  // ---------------------------------------------------------------- the yes/no question (asked once)
  var ASK_LINE = 'May I remember things about you, like your sizes, brands and stores, and words I get wrong? It stays on this phone, and I\'d use it to help your searches. Yes or no?';
  var pending = null;   // { cmd, at }
  var pendingWipe = 0;  // "delete my memory?" asked at (ms) — his voice yes / no answers it even where the screen box is not shown
  function askConsent(cmd, speak) {
    // The open question lives here; turntalk.js openYesNo() and ai.js smallTalkTurn() ask askPending(),
    // so his bare "yes" / "no" reaches command() below (never noise, never a search).
    pending = { cmd: cmd || null, at: Date.now() };
    say(ASK_LINE, speak);
    return ASK_LINE;
  }
  function askPending() { return !!(pending && Date.now() - pending.at < ASK_MS); }
  function answer(yn, speak) {
    var p = pending; pending = null;
    if (yn === 'yes') {
      setConsent('yes');
      var l = p && p.cmd ? apply(p.cmd) : '';
      var line = 'Thanks. I\'ll remember things on this phone.' + (l ? ' ' + l : '');
      say(line, speak); return line;
    }
    setConsent('no');
    var n = 'Okay, memory stays off. I won\'t save anything about you or share it.';
    say(n, speak); return n;
  }
  // "remember …" etc. with the consent rules
  var TEMP_LINE = 'Temporary mode is on, so I didn\'t save that. Say remember again when you want me to save things.';
  function withConsent(cmd, speak) {
    var c = consent();
    if (c === 'yes' && temp) { say(TEMP_LINE, speak); return TEMP_LINE; }   // test 140 round 2: truly nothing saved
    if (c === 'yes') { var l = cmd.kind === 'edit' ? applyEdit(cmd) : apply(cmd), dn = l ? defaultNote() : ''; if (dn) l = l + ' ' + dn; if (l) say(l, speak); return l || 'saved'; }
    if (c === 'no') { var n = 'Memory is off, so I didn\'t save that. You can switch memory back on any time.'; say(n, speak); return n; }
    return askConsent(cmd, speak);
  }

  // ---------------------------------------------------------------- speaking
  function say(line, speak) {
    if (!line) return;
    if (typeof speak === 'function') { try { speak(line); return; } catch (e) {} }
    var R = root.__AIN_ROUTE_SPEAK; if (typeof R === 'function') { try { R(line); return; } catch (e) {} }
    var A = root.BAIN_APP;
    try { if (A) { A.status(line); A.announce(line); } } catch (e) {}
    try { var AI = root.BAIN_AI; if (AI && AI.active && AI.active() && AI.sayLine) { AI.sayLine(line); return; } } catch (e) {}
    try { if (A && A.sayNative) A.sayNative(line); } catch (e) {}
  }

  // ---------------------------------------------------------------- the command (commands.js table, every mode)
  function command(raw, speak) {
    var text = String(raw || '').trim(); if (!text) return null;
    if (askPending()) {
      var yn = yesNo(text);
      if (yn) { answer(yn, speak); return 'consent-' + yn; }
      pending = null;   // anything else: a new request — the question is dropped, never guessed
    }
    var c = parse(text); if (!c) return null;
    switch (c.kind) {
      case 'on': {
        if (on()) { say('Memory is already on.', speak); return 'on'; }
        setConsent('yes'); say('Okay, memory is on. I\'ll remember what you tell me, on this phone only.', speak); return 'on';
      }
      case 'off': {
        setConsent('no'); say('Okay, memory is off. I won\'t save anything new or share it. What I saved stays on this phone until you ask me to delete it.', speak); return 'off';
      }
      case 'readback': say(readBackLine(load(), extras()), speak); return 'readback';
      case 'temp_on': {
        setTemporary(true);
        say('Okay, temporary mode. I won\'t save anything from now on — not memory, not words, not what I hear — until you say remember again or close the app.', speak); return 'temp-on';
      }
      case 'temp_off': {
        if (!temp) { say(on() ? 'I am already saving things on this phone.' : 'Memory is off. Say memory on if you want me to remember things.', speak); return 'temp-off'; }
        setTemporary(false);
        say(on() ? 'Okay, I\'ll remember things again, on this phone only.' : 'Okay, temporary mode is off. Memory is still off, so I am not saving anything.', speak); return 'temp-off';
      }
      case 'unreject': {
        var ug = unreject(c.name); if (!ug) return null;
        say('Okay, I can show you ' + ug.join(' and ') + ' again.', speak); return 'unreject';
      }
      case 'why': say(whyLine(), speak); return 'why';
      case 'heard_read': say(heardLine(), speak); return 'heard';
      case 'heard_wipe': { var n = heardClear(); say(n ? 'Done. I deleted what I heard from this phone.' : 'There was nothing to delete.', speak); return 'heard-wipe'; }
      case 'wipe': {
        // nothing is deleted without his yes: the big Yes/No box on the screen (tap or voice) AND a voice
        // yes / no here (answerOnly) — whichever answers first; the other is closed
        var q = 'Delete my memory of you? That is your name, sizes, favorite stores, brands, word fixes, what you told me you bought, notes and what I heard. Your lists and settings stay.';
        var LG = root.AIN_LEGAL;
        pendingWipe = Date.now(); wipeBoxOpen = false;
        if (LG && LG.confirm) {
          try {
            LG.confirm({ q: q, yes: 'Yes, delete it', no: 'No, keep it',
              onYes: function () { if (!pendingWipe) return; pendingWipe = 0; wipeBoxOpen = false; wipeDone(speak); },
              onNo: function () { if (!pendingWipe) return; pendingWipe = 0; wipeBoxOpen = false; say('Okay, I kept everything.', speak); } });
            wipeBoxOpen = true;
          } catch (e) { wipeBoxOpen = false; }
        }
        say(q + ' Yes or no?', speak); return 'wipe-ask';
      }
      case 'forget': {
        var g = forget(c.what);
        // test 140 round 2: "forget that" always says back WHAT was forgotten
        if (!g) return null;   // not in this memory: another command may know it (sizes, favorites, location …)
        say('Done, I forgot ' + joinList(g.map(function (x) { return String(x); })) + '.', speak); return 'forget';
      }
      case 'bought': {
        var cs = consent();
        if (cs === 'no') return null;   // memory off: the words go on exactly as before
        return withConsent(c, speak) ? 'bought' : null;
      }
      default: return withConsent(c, speak) ? c.kind : null;
    }
  }
  // commands.js runs this FIRST (before every other command): only his yes / no to the open memory question
  function answerOnly(raw, speak) {
    if (pendingWipe && Date.now() - pendingWipe < ASK_MS) {
      var yw = yesNo(raw);
      if (yw) { pendingWipe = 0; closeBox(); if (yw === 'yes') wipeDone(speak); else say('Okay, I kept everything.', speak); return 'wipe-' + yw; }
    }
    if (!askPending()) return null;
    var yn = yesNo(raw); if (!yn) return null;
    answer(yn, speak); return 'consent-' + yn;
  }
  function wipeDone(speak) { wipe(); say('Done. I deleted my memory of you from this phone.', speak); }
  function closeBox() { try { var LG = root.AIN_LEGAL; if (LG && LG.pending && LG.pending() && LG.kind && LG.kind() === 'confirm' && wipeBoxOpen) { wipeBoxOpen = false; LG._no && LG._no(); } } catch (e) {} wipeBoxOpen = false; }
  var wipeBoxOpen = false;
  // sizes.js: a size was just saved by "my shoe size is 10" — ask the memory question once, if never asked
  function afterSizeSaved(speak) { if (consent() === null && !askPending()) return askConsent(null, speak); return ''; }

  function forAI() { return 'Memory: "remember I like Nike", "what do you remember about me", "forget Nike", "delete my memory" — on this phone only, with their yes.'; }

  var api = {
    KEY: KEY, ASK_LINE: ASK_LINE,
    // pure (Android parity)
    norm: norm, parse: parse, yesNo: yesNo, correctionPair: correctionPair, rank: rank, aiRule: aiRule, readBackLine: readBackLine, blank: blank,
    // state
    load: load, consent: consent, on: on, canSave: canSave, temporary: temporary, setTemporary: setTemporary, editOf: editOf, langWord: langWord, famKind: famKind, unreject: unreject, applyEdit: applyEdit, setConsent: setConsent, rawConsent: rawConsent, byDefault: byDefault, DEFAULT_CONSENT: DEFAULT_CONSENT, DEFAULT_NOTE: DEFAULT_NOTE, forget: forget, wipe: wipe, apply: apply,
    // used by the other files
    command: command, answerOnly: answerOnly, askPending: askPending, answer: answer, afterSizeSaved: afterSizeSaved,
    noteHeard: noteHeard, heardLine: heardLine, heardClear: heardClear, noteCorrection: noteCorrection, noteBought: noteBought, learnWord: learnWord,
    rankResults: rankResults, whyLine: whyLine, fixHeard: fixHeard, wordList: wordList, hintWords: hintWords, rule: rule, forAI: forAI, _extras: extras
  };
  root.BAIN_PROFILE = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
