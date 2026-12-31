/* AIN Shop build 120 — voice choices by voice (men / women / types /
   accents), changeable entirely by talking: "change your voice to a
   man", "use a woman's voice", "British accent", "what voices do you
   have", "next voice". The choice is saved on this phone only
   (localStorage "ain.voiceChoice") and applies everywhere she speaks:
     - Live call (OpenAI Realtime): ai.js sends the chosen voice when
       the call opens; the worker checks it against its allowlist and
       defaults to marin. OpenAI cannot change the voice in the middle
       of a call once she has spoken, so a change made during a call
       starts with the NEXT call — she says so honestly, never fakes it.
     - Turn-by-turn / browser: conversation.js pickVoice() delegates to
       pickBrowserVoice() here, which picks the phone's own voice by
       the saved gender and accent.
     - iPhone app: the native synthesizer (WebView.swift) is told the
       saved gender/accent over the existing ainNativeListen bridge
       ({action:'setVoice'}), so its lines match too.
   Default is unchanged: marin, a warm woman's voice — he calls the
   voice "she". Nothing changes until the person asks.
   Accents, honestly: the live-call voices have no true accent variants
   (OpenAI offers ten fixed voices, none labelled by accent), so an
   accent choice changes the PHONE voice (British/Australian/... where
   the phone has one). Test 140 round 2: from the NEXT live call the
   saved accent is also asked for in the call's instructions — an
   approximation she says plainly may not sound fully British/Australian.
   Recorded lines follow the accent (voicelines.js sets). Never pretend.
   Parent wiring: add { id:'voicechoice', g:'BAIN_VOICECHOICE',
   m:'command', modes:ALL } to commands.js TABLE (early — before
   favorites/shoppinglist, so "next voice" is never read as results),
   load this file before commands.js/ai.js, and build the Settings row
   from list()/current()/set(). */
(function (root) {
  'use strict';
  var KEY = 'ain.voiceChoice';   // JSON { voice:'marin', accent:'en-GB'|null }
  var mem = null;                // fallback when localStorage is absent (tests)

  // The ten OpenAI Realtime voices, in next/previous order: women first
  // (marin is the default), then men, then the in-between one. OpenAI
  // recommends marin and cedar for best quality, so "a woman" = marin
  // and "a man" = cedar unless they already have a voice of that kind.
  var CATALOG = [
    { id: 'marin',   name: 'Marin',   gender: 'woman',   desc: 'warm and natural' },
    { id: 'coral',   name: 'Coral',   gender: 'woman',   desc: 'warm and friendly' },
    { id: 'sage',    name: 'Sage',    gender: 'woman',   desc: 'calm and soft' },
    { id: 'shimmer', name: 'Shimmer', gender: 'woman',   desc: 'bright and clear' },
    { id: 'cedar',   name: 'Cedar',   gender: 'man',     desc: 'warm and natural' },
    { id: 'ash',     name: 'Ash',     gender: 'man',     desc: 'clear and steady' },
    { id: 'echo',    name: 'Echo',    gender: 'man',     desc: 'deep and calm' },
    { id: 'ballad',  name: 'Ballad',  gender: 'man',     desc: 'warm and smooth' },
    { id: 'verse',   name: 'Verse',   gender: 'man',     desc: 'bright and lively' },
    { id: 'alloy',   name: 'Alloy',   gender: 'neutral', desc: 'in between, not clearly a man or a woman' }
  ];
  var DEFAULT_ID = 'marin';
  // Accents the phone's own voice can really do (English only). The
  // live-call voices have no accent variants — see the header.
  var ACCENTS = [
    { id: 'en-US', label: 'American',      words: ['american'] },
    { id: 'en-GB', label: 'British',       words: ['british', 'english'] },
    { id: 'en-AU', label: 'Australian',    words: ['australian', 'aussie'] },
    { id: 'en-IE', label: 'Irish',         words: ['irish'] },
    { id: 'en-IN', label: 'Indian',        words: ['indian'] },
    { id: 'en-CA', label: 'Canadian',      words: ['canadian'] },
    { id: 'en-ZA', label: 'South African', words: ['south african'] }
  ];

  function ls() { try { return root.localStorage || null; } catch (e) { return null; } }
  function byId(id) {
    id = String(id || '').toLowerCase();
    for (var i = 0; i < CATALOG.length; i++) if (CATALOG[i].id === id) return CATALOG[i];
    return null;
  }
  function accentById(id) {
    id = String(id || '').toLowerCase();
    for (var i = 0; i < ACCENTS.length; i++) if (ACCENTS[i].id.toLowerCase() === id) return ACCENTS[i];
    return null;
  }
  function pref() {
    var raw = '';
    try { var s = ls(); raw = s ? (s.getItem(KEY) || '') : (mem || ''); } catch (e) { raw = mem || ''; }
    var voice = DEFAULT_ID, accent = null;
    if (raw) {
      try {
        var o = JSON.parse(raw);
        if (o && byId(o.voice)) voice = String(o.voice).toLowerCase();
        if (o && accentById(o.accent)) accent = o.accent;
      } catch (e) {}
    }
    return { voice: voice, accent: accent };
  }
  function save(p) {
    if (p.accent) { var a = accentById(p.accent); p.accent = a ? a.id : null; }
    var raw = JSON.stringify({ voice: p.voice, accent: p.accent || null });
    try { var s = ls(); if (s) s.setItem(KEY, raw); else mem = raw; } catch (e) { mem = raw; }
    syncNative(p);
    return p;
  }

  function labelOf(v, accent) {
    var who = v.gender === 'woman' ? "a woman's voice" : v.gender === 'man' ? "a man's voice" : 'an in-between voice';
    return v.name + ', ' + who + ', ' + v.desc + (accent ? ', with a ' + accentById(accent).label + ' accent on the phone voice' : '');
  }
  function current() {
    var p = pref(), v = byId(p.voice);
    return { voice: v.id, id: v.id, name: v.name, gender: v.gender, desc: v.desc,
      accent: p.accent, accentLabel: p.accent ? accentById(p.accent).label : null,
      label: labelOf(v, p.accent), isDefault: v.id === DEFAULT_ID && !p.accent };
  }
  function list() {
    var cur = pref().voice;
    return CATALOG.map(function (v) {
      return { id: v.id, name: v.name, gender: v.gender, desc: v.desc,
        label: v.name + ' — ' + (v.gender === 'woman' ? 'woman' : v.gender === 'man' ? 'man' : 'in between') + ', ' + v.desc,
        current: v.id === cur };
    });
  }
  function accents() {
    var cur = pref().accent;
    return ACCENTS.map(function (a) { return { id: a.id, label: a.label, current: a.id === cur }; });
  }
  function realtimeVoice() { return pref().voice; }
  function gender() { return byId(pref().voice).gender; }

  // Tell the iPhone wrapper the saved gender/accent so its native
  // synthesizer matches (WebView.swift 'setVoice'). No bridge in a
  // browser: a no-op. Posted on every change and once on load.
  function syncNative(p) {
    try {
      var m = root.webkit && root.webkit.messageHandlers && root.webkit.messageHandlers.ainNativeListen;
      if (!m || typeof m.postMessage !== 'function') return false;
      p = p || pref();
      m.postMessage({ action: 'setVoice', gender: byId(p.voice).gender, accent: p.accent || '' });
      return true;
    } catch (e) { return false; }
  }

  // set(what, opts) — silent (command() speaks; Settings UI speaks its
  // own line). what: a catalog id/name ('cedar'), 'man'/'woman' (keeps
  // the current voice if it is already that kind), an accent label/id
  // ('British', 'en-GB'), 'no accent', 'default'/'original' (marin, no
  // accent), 'next'/'previous'. opts.accent / opts.gender may combine.
  // Returns current(), or null when what is not a voice we have.
  function set(what, opts) {
    var p = pref(), w = String(what == null ? '' : what).toLowerCase().trim();
    var changed = false;
    if (w === 'keep') { /* only opts below */ }
    else if (w === 'default' || w === 'original' || w === 'reset') { p = { voice: DEFAULT_ID, accent: null }; changed = true; }
    else if (w === 'next' || w === 'previous' || w === 'prev') {
      var i = 0; CATALOG.forEach(function (v, k) { if (v.id === p.voice) i = k; });
      i = (i + (w === 'next' ? 1 : CATALOG.length - 1)) % CATALOG.length;
      p.voice = CATALOG[i].id; changed = true;
    } else if (w === 'man' || w === 'male' || w === 'guy') {
      if (byId(p.voice).gender !== 'man') p.voice = 'cedar';
      changed = true;
    } else if (w === 'woman' || w === 'female' || w === 'lady' || w === 'girl') {
      if (byId(p.voice).gender !== 'woman') p.voice = DEFAULT_ID;
      changed = true;
    } else if (w === 'neutral' || w === 'in between' || w === 'in-between') { p.voice = 'alloy'; changed = true; }
    else if (w === 'no accent' || w === 'none' || w === 'normal accent' || w === 'remove accent') { p.accent = null; changed = true; }
    else if (byId(w)) { p.voice = w; changed = true; }
    else {
      var a = accentById(w) || ACCENTS.filter(function (x) { return x.label.toLowerCase() === w || x.words.indexOf(w) >= 0; })[0];
      if (a) { p.accent = a.id; changed = true; }
    }
    if (opts && typeof opts === 'object') {
      if (opts.gender === 'man' && byId(p.voice).gender !== 'man') { p.voice = 'cedar'; changed = true; }
      if (opts.gender === 'woman' && byId(p.voice).gender !== 'woman') { p.voice = DEFAULT_ID; changed = true; }
      if (opts.accent === null) { p.accent = null; changed = true; }
      else if (opts.accent && accentById(opts.accent)) { p.accent = opts.accent; changed = true; }
      if (opts.voice && byId(opts.voice)) { p.voice = String(opts.voice).toLowerCase(); changed = true; }
    }
    if (!changed) return null;
    save(p);
    return current();
  }
  function reset() { return set('default'); }

  // ---------------- the phone's own voice (turn / browser) ----------------
  // Same name scoring conversation.js always used, now steered by the
  // saved gender + accent. Default (woman, no accent) picks exactly as
  // before: warm female first, never a known-male voice while another
  // exists. With a man's voice saved the rule flips. An accent only
  // steers English; another language keeps its own voices.
  var FEMALE_NAMES = ['samantha', 'karen', 'moira', 'tessa', 'veena', 'fiona', 'susan', 'zira', 'ava', 'aria', 'jenny', 'sonia', 'natasha', 'kate', 'serena', 'allison', 'joana', 'google us english', 'google uk english female', 'microsoft aria', 'microsoft jenny', 'microsoft sonia', 'microsoft natasha', 'microsoft zira', 'siri female', 'female'];
  var MALE_NAMES = ['alex', 'daniel', 'fred', 'jorge', 'thomas', 'david', 'mark', 'james', 'aaron', 'arthur', 'rishi', 'gordon', 'google uk english male', 'microsoft guy', 'microsoft davis', 'microsoft christopher', 'microsoft eric', 'microsoft ryan', 'siri male', ' male'];
  function effectiveLang(lang) {
    var p = pref(), l = String(lang || 'en-US');
    if (p.accent && /^en($|[-_])/i.test(l)) return p.accent;
    return l;
  }
  // Build 127 (Nati, Dec 21: "maybe we can change the voice to more
  // friendly voice"): among the phone's OWN free voices of the right
  // language and kind, prefer the most human-sounding ones the phone
  // already has — Premium, then Enhanced / Siri / "Natural" (neural)
  // voices — over the small compact ones, and never pick a novelty or
  // robotic voice (Zarvox, Bells, Whisper, the Eloquence voices…) while
  // another exists. The bonus (max 3) is smaller than the language
  // and region points, so it never changes the language, the accent or
  // the man/woman choice — it only picks the nicer voice among equals.
  // Free: these voices ship with the phone (Settings > Accessibility >
  // Spoken Content > Voices downloads more). Nothing paid is added.
  var NOVELTY = /\b(albert|bad news|bahh|bells|boing|bubbles|cellos|good news|jester|organ|superstar|trinoids|whisper|wobble|zarvox|eddy|flo|grandma|grandpa|reed|rocko|sandy|shelley)\b/;
  function quality(v) {
    var id = (String((v && v.name) || '') + ' ' + String((v && v.voiceURI) || '')).toLowerCase();
    if (NOVELTY.test(id)) return -40;
    if (/premium/.test(id)) return 3;
    if (/enhanced|siri|natural|neural/.test(id)) return 2;
    if (/compact|eloquence/.test(id)) return -1;
    return 0;
  }
  function pickBrowserVoice(voices, lang) {
    voices = Array.isArray(voices) ? voices.filter(Boolean) : [];
    if (!voices.length) return null;
    var p = pref(), wantGender = byId(p.voice).gender;
    var want = effectiveLang(lang).toLowerCase().replace('_', '-');
    var wantBase = want.split('-')[0];
    function score(v) {
      var name = String((v && v.name) || '').toLowerCase();
      var vl = String((v && v.lang) || '').toLowerCase().replace('_', '-');
      var s = 0;
      if (vl === want) s += 10;
      else if (vl.split('-')[0] === wantBase) s += 6;
      else s -= 30;   // wrong language: only if nothing else exists
      var female = FEMALE_NAMES.some(function (f) { return name.indexOf(f) >= 0; });
      var male = MALE_NAMES.some(function (f) { return name.indexOf(f) >= 0; });
      if (wantGender === 'man') { if (male && !female) s += 20; if (female) s -= 50; }
      else if (wantGender === 'woman') { if (female && !male) s += 20; if (male) s -= 50; }
      if (v && v.default) s += 2;
      s += quality(v);
      return s;
    }
    var best = null, bs = -Infinity;
    voices.forEach(function (v) { var s = score(v); if (s > bs) { bs = s; best = v; } });
    // never hand back a voice of the other kind while another exists
    var bname = String((best && best.name) || '').toLowerCase();
    var wrong = wantGender === 'man'
      ? FEMALE_NAMES.some(function (f) { return bname.indexOf(f) >= 0; })
      : wantGender === 'woman' && MALE_NAMES.some(function (f) { return bname.indexOf(f) >= 0; });
    if (wrong) {
      var other = null, os = -Infinity;
      voices.forEach(function (v) {
        var n = String(v.name || '').toLowerCase();
        var bad = wantGender === 'man'
          ? FEMALE_NAMES.some(function (f) { return n.indexOf(f) >= 0; })
          : MALE_NAMES.some(function (f) { return n.indexOf(f) >= 0; });
        if (!bad && score(v) > os) { os = score(v); other = v; }
      });
      if (other) return other;
    }
    return best;
  }

  // ---------------- speaking the confirmation ----------------
  function inCall() {
    try { return !!(root.BAIN_AI && root.BAIN_AI.active && root.BAIN_AI.active()); } catch (e) { return false; }
  }
  // speak(line, explicit): the caller's own voice first (commands.js
  // route / the speak fn a caller passes), then conversation.js (the
  // phone voice in the NEW choice — the line itself is the sample),
  // then sayNative. In a live call the route is the call voice, which
  // is still the old voice until the next call; the line says so.
  function speak(line, explicit) {
    try { var A = root.BAIN_APP; if (A && A.status) A.status(line); if (A && A.announce) A.announce(line); } catch (e) {}
    if (typeof explicit === 'function') { try { explicit(line); return; } catch (e) {} }
    try { if (root.__AIN_ROUTE_SPEAK) { root.__AIN_ROUTE_SPEAK(line); return; } } catch (e) {}
    try { if (root.BAIN_CONVO && root.BAIN_CONVO.speak) { root.BAIN_CONVO.speak(line); return; } } catch (e) {}
    try { if (root.BAIN_APP && root.BAIN_APP.sayNative) root.BAIN_APP.sayNative(line); } catch (e) {}
  }
  function listSentence() {
    var women = CATALOG.filter(function (v) { return v.gender === 'woman'; }).map(function (v) { return v.name + ', ' + v.desc; }).join('; ');
    var men = CATALOG.filter(function (v) { return v.gender === 'man'; }).map(function (v) { return v.name + ', ' + v.desc; }).join('; ');
    return 'I have ten voices. Women: ' + women + '. Men: ' + men + '. And Alloy, in between. ' +
      'Say "use a man\'s voice", "use a woman\'s voice", a name like "use the Cedar voice", or "next voice" to hear another one. ' +
      'I can also do a British, American, Australian, Irish, Indian, Canadian or South African accent — say "British accent", or all at once, like "British man, slower". The phone voice uses a real accent voice where the phone has one; the live voice only tries it. ' +
      'Right now I am ' + current().label + '.';
  }
  function confirmLine(cur, accentOnly) {
    if (inCall()) {
      // OpenAI cannot swap the voice mid-call once she has spoken.
      return 'Okay, saved. I cannot change my voice in the middle of this call, so from the next call I will be ' +
        cur.label + '. This call keeps the voice it started with.' +
        (cur.accent ? ' The live-call voices have no built-in accents, so from the next call I will only try the ' + cur.accentLabel + ' accent; it may not sound fully ' + cur.accentLabel + '.' : '');
    }
    // Outside a call this line is spoken BY the new phone voice: the sample.
    return 'Hi, this is my new voice. I am ' + cur.label + '. It is saved on this phone' +
      (accentOnly ? '' : ', and the live call will use it too') + '. Say "next voice" to hear another, or "list voices" for all of them.';
  }

  // ---------------- test 140 round 2: accent + voice + speed + language in ONE sentence ----------------
  // "British man, slower", "Australian woman", "Hebrew, woman's voice, faster", "slower British accent".
  // PURE (Android VoiceStyle.kt gives the same answers — parity fixture voicestyle.json).
  // A sentence counts only when EVERY word is a voice-setting word or a filler word, and it names at
  // least two settings — or one setting plus a voice word (voice / accent / speak / talk / sound).
  // So "men's shoes", "british tea", "slow cooker", "english muffins", "American Girl doll" stay searches.
  // Speed alone ("speak slower") is left to voiceprefs.js, a man/woman alone to the lines below.
  var STYLE_ACCENT = { american: 'en-US', british: 'en-GB', uk: 'en-GB', australian: 'en-AU', aussie: 'en-AU', irish: 'en-IE', indian: 'en-IN', canadian: 'en-CA' };
  var STYLE_FILL = ('a an the with and in on please use make it its be you your me to change switch set i id im want would like prefer read reading more bit little of okay ok now one person speaker then but also can could talk talking speak speaking sound sounding voice voices accent accents language just bit lets let us try go give have my in a של עם יותר בבקשה').split(' ');
  var STYLE_CUE = { voice: 1, voices: 1, accent: 1, accents: 1, speak: 1, speaking: 1, talk: 1, talking: 1, sound: 1, sounding: 1, language: 1, 'קול': 1, 'מבטא': 1 };
  function styleNorm(t) {
    return String(t || '').toLowerCase().replace(/[’‘`]/g, "'").replace(/'s\b/g, '').replace(/'/g, '').replace(/[^a-z0-9\u0590-\u05ff ]/g, ' ').replace(/\bsouth african\b/g, 'southafrican').replace(/\bmore slowly\b/g, 'slower').replace(/\bmore quickly\b/g, 'faster').replace(/\bnormal (?:speed|pace)\b/g, 'normalspeed').replace(/\s+/g, ' ').trim();
  }
  // -> null | { accent: 'en-GB'|null, gender: 'man'|'woman'|null, speed: 'slower'|'faster'|'normal'|null, lang: 'he'|'en'|null }
  function parseStyle(raw) {
    var t = styleNorm(raw); if (!t || t.length > 90) return null;
    var w = t.split(' '), out = { accent: null, gender: null, speed: null, lang: null }, n = 0, cue = false, soft = null;
    for (var i = 0; i < w.length; i++) {
      var x = w[i];
      if (STYLE_ACCENT[x] || x === 'southafrican') { var a = x === 'southafrican' ? 'en-ZA' : STYLE_ACCENT[x]; if (out.accent && out.accent !== a) return null; if (!out.accent) n++; out.accent = a; continue; }
      if (x === 'man' || x === 'male' || x === 'men' || x === 'גבר' || x === 'גברי') { if (out.gender === 'woman') return null; if (!out.gender) n++; out.gender = 'man'; continue; }
      if (x === 'woman' || x === 'female' || x === 'women' || x === 'אישה' || x === 'נשי') { if (out.gender === 'man') return null; if (!out.gender) n++; out.gender = 'woman'; continue; }
      if (x === 'guy' || x === 'gentleman' || x === 'boy') { soft = soft || 'man'; continue; }       // gender only with a voice word ("American Girl" is a brand)
      if (x === 'lady' || x === 'girl') { soft = soft || 'woman'; continue; }
      if (x === 'slower' || x === 'slow' || x === 'slowly' || x === 'לאט' || x === 'איטי') { if (out.speed && out.speed !== 'slower') return null; if (!out.speed) n++; out.speed = 'slower'; continue; }
      if (x === 'faster' || x === 'fast' || x === 'quicker' || x === 'quickly' || x === 'מהר' || x === 'מהיר') { if (out.speed && out.speed !== 'faster') return null; if (!out.speed) n++; out.speed = 'faster'; continue; }
      if (x === 'normalspeed') { if (!out.speed) n++; out.speed = 'normal'; continue; }
      if (x === 'hebrew' || x === 'עברית' || x === 'בעברית') { if (out.lang && out.lang !== 'he') return null; if (!out.lang) n++; out.lang = 'he'; continue; }
      if (x === 'english' || x === 'אנגלית' || x === 'באנגלית') { if (out.accent) continue; if (out.lang && out.lang !== 'en') return null; if (!out.lang) n++; out.lang = 'en'; continue; }   // "British English" = the accent
      if (STYLE_CUE[x]) { cue = true; continue; }
      if (STYLE_FILL.indexOf(x) >= 0) continue;
      return null;   // any other word: not a voice setting (a search, a question …)
    }
    if (out.accent && out.lang === 'en') out.lang = null;
    if (soft && !out.gender && cue) { out.gender = soft; n++; }
    if (n >= 2 || (n >= 1 && cue && out.accent)) return out;   // a language alone stays with the language command
    return null;
  }

  // ---------------- the voice / typed command ----------------
  // Whole-sentence only, and it must be ABOUT the voice: "men's shoes"
  // and "voice recorder" are searches and fall through (null).
  function norm(text) {
    return String(text || '').toLowerCase().replace(/[’‘]/g, "'").replace(/[^a-z0-9'\u0590-\u05ff ]/g, ' ').replace(/\s+/g, ' ').trim();
  }
  function command(raw, speakFn) {
    var t = norm(raw);
    if (!t || t.length > 90) return null;
    var u = t.replace(/^please /, '').replace(/ please$/, '').trim() || t;
    if (/\b(recorder|recording|voice assistant|voice control|voice command|voice search)\b/.test(u)) return null;   // a product, not her voice
    // One sentence naming 2+ settings ("British man, slower") is a style. A single accent ("british accent",
    // "speak with a british accent") keeps the older accent command and its words; style only if nothing else took it.
    var st = parseStyle(raw);
    var named = st ? ['accent', 'gender', 'speed', 'lang'].filter(function (k) { return st[k]; }).length : 0;
    if (st && named >= 2) { speak(applyStyle(st), speakFn); return 'style'; }
    var r = commandOne(raw, u, speakFn);
    if (r || !st) return r;
    speak(applyStyle(st), speakFn); return 'style';
  }

  function commandOne(raw, u, speakFn) {

    // Hebrew, a few plain forms (require the word for voice, קול)
    if (u.indexOf('קול') >= 0) {
      if (/קול של גבר|קול גבר/.test(u)) { speak(confirmLine(set('man')), speakFn); return 'set'; }
      if (/קול של אישה|קול אישה/.test(u)) { speak(confirmLine(set('woman')), speakFn); return 'set'; }
      if (/אילו קולות|רשימת קולות/.test(u)) { speak(listSentence(), speakFn); return 'list'; }
      return null;
    }

    var hasVoice = /\bvoice(s)?\b/.test(u);
    // accent in the sentence, if any ("british man's voice", "british accent")
    var accent = null;
    ACCENTS.forEach(function (a) {
      a.words.forEach(function (w) {
        if (new RegExp('\\b' + w + '\\b').test(u) && (/\baccent\b/.test(u) || hasVoice)) accent = a;
      });
    });
    var clearAccent = /\b(no|remove|clear|normal|regular|default) accent\b/.test(u) || u === 'no accent';

    // list / ask
    if (/^(what|which) voices (do you have|are there|can i (use|pick|choose))$/.test(u) ||
        /^(list|show|read|tell me|name) (me )?(the |your )?voices$/.test(u) ||
        u === 'voices' || u === 'voice options' || u === 'what are my voice options' ||
        /^(what|which) accents (do you have|are there)$/.test(u)) {
      speak(listSentence(), speakFn); return 'list';
    }
    if (/^(what|which) voice (are you|is this|do you have)( using)?$/.test(u) ||
        u === "what's your voice" || u === 'what is your voice' || u === 'your voice') {
      speak('Right now I am ' + current().label + '. Say "list voices" to hear the choices.', speakFn); return 'ask';
    }
    if (/^(change|switch|pick|choose) (your |the |my )?voice$/.test(u) || u === 'different voice' || u === 'another voice' || u === 'new voice') {
      speak(listSentence(), speakFn); return 'list';
    }
    // next / previous (never bare "next" — that is the results)
    if (/^(next|another) voice$/.test(u) || u === 'try the next voice') { speak(confirmLine(set('next')), speakFn); return 'next'; }
    if (/^(previous|last|prev) voice$/.test(u) || u === 'go back to the last voice') { speak(confirmLine(set('previous')), speakFn); return 'prev'; }
    // back to the original
    if (hasVoice && /\b(original|default|first) voice\b/.test(u) || u === 'back to your original voice' || u === 'use your original voice') {
      speak(confirmLine(set('default')), speakFn); return 'set';
    }
    // a named voice: "use the cedar voice", "change your voice to coral"
    var named = null;
    CATALOG.forEach(function (v) { if (new RegExp('\\b' + v.id + '\\b').test(u)) named = v; });
    if (named && hasVoice && /\b(use|change|switch|pick|choose|try|to|voice)\b/.test(u) &&
        !/\b(find|search|buy|show|get|order|shoes|dress)\b/.test(u)) {
      var c1 = set(named.id, accent ? { accent: accent.id } : null);
      speak(confirmLine(c1), speakFn); return 'set';
    }
    // man / woman (with an accent in the same sentence, both apply)
    var man = /\b(man|male|guy)('s)?\b/.test(u) && (hasVoice || /\bsound like a (man|guy)\b/.test(u));
    var woman = /\b(woman|female|lady|girl)('s)?\b/.test(u) && (hasVoice || /\bsound like a (woman|lady|girl)\b/.test(u));
    if (man || woman) {
      var c2 = set(man ? 'man' : 'woman', accent ? { accent: accent.id } : null);
      speak(confirmLine(c2), speakFn); return 'set';
    }
    // a kind of voice: "a deeper voice", "warmer voice", "bright voice"
    if (hasVoice && /\b(deep|deeper|warm|warmer|bright|brighter|calm|calmer|soft|softer|smooth|lively)\b/.test(u)) {
      var g = gender(), pick = null;
      if (/\bdeep/.test(u)) pick = 'echo';
      else if (/\bbright/.test(u)) pick = g === 'man' ? 'verse' : 'shimmer';
      else if (/\b(calm|soft)/.test(u)) pick = g === 'man' ? 'echo' : 'sage';
      else if (/\bsmooth/.test(u)) pick = 'ballad';
      else if (/\blively/.test(u)) pick = 'verse';
      else if (/\bwarm/.test(u)) pick = g === 'man' ? 'cedar' : 'marin';
      if (pick) { speak(confirmLine(set(pick, accent ? { accent: accent.id } : null)), speakFn); return 'set'; }
    }
    // accent only: "british accent", "speak with a british accent", "no accent"
    if (clearAccent) {
      var c3 = set('no accent');
      speak(inCall()
        ? 'Okay, accent removed. The phone voice goes back to its normal accent; this call keeps the voice it started with.'
        : 'Hi, this is my voice with no accent chosen. I am ' + c3.label + '.', speakFn);
      return 'accent';
    }
    if (accent && (/\baccent\b/.test(u) || hasVoice) &&
        !/\b(find|search|buy|show|get|order)\b/.test(u)) {
      var c4 = set(accent.id);
      speak(inCall()
        ? 'Okay, saved: a ' + accent.label + ' accent. This call keeps the voice it started with. From the next live call I will try the ' + accent.label + ' accent, but the live voices are not made for accents, so it may not sound fully ' + accent.label + '. The phone voice uses a real ' + accent.label + ' voice where the phone has one.'
        : confirmLine(c4, true) + ' In a live call I will try the ' + accent.label + ' accent too, but the live voices are not made for accents, so it may not sound fully ' + accent.label + '.',
        speakFn);
      return 'accent';
    }
    return null;
  }

  // Saves every part on this phone (voice + accent here, speed in voiceprefs.js, language in app.js)
  // and returns the one confirmation line, honest about what follows (recorded lines, live call).
  function setName(a) { var x = accentById(a); return x ? x.label : ''; }
  function applyStyle(st) {
    var bits = [], notes = [], level = null;
    if (st.lang) { try { var A = root.BAIN_APP; if (A && A.setLang) A.setLang(st.lang, 'voice-style'); } catch (e) {} }
    var lang = 'en'; try { lang = String((root.BAIN_APP && root.BAIN_APP.S && root.BAIN_APP.S.lang) || st.lang || 'en'); } catch (e) {}
    var he = lang.slice(0, 2) === 'he';
    var cur = set('keep', { accent: st.accent || undefined, gender: st.gender || undefined }) || current();
    if (st.speed) {
      try {
        var VP = root.BAIN_VOICEPREFS;
        if (VP && VP.setLevel) {
          var L = VP.LEVELS, i = L.indexOf(VP.level());
          VP.setLevel(st.speed === 'normal' ? 'normal' : st.speed === 'slower' ? L[Math.max(0, i - 1)] : L[Math.min(L.length - 1, i + 1)]);
          level = VP.level();
        }
      } catch (e) {}
    }
    if (he) {
      // Hebrew after the switch (test 140 round 2 wording, a new translation for Nati to check)
      var hb = ['עברית'];
      if (st.gender) hb.push(cur.gender === 'man' ? 'קול של גבר' : 'קול של אישה');
      if (level) hb.push(level === 'normal' ? 'מהירות הקראה רגילה' : level === 'slower' ? 'הקראה איטית יותר' : 'הקראה מהירה יותר');
      return 'בסדר: ' + hb.join(', ') + '. נשמר בטלפון הזה.' + (cur.gender !== 'woman' ? ' המשפטים המוקלטים הם בקול של אישה, אז קול הטלפון יגיד אותם.' : '');
    }
    var an = function (w) { return (/^[aeiou]/i.test(w) ? 'an ' : 'a ') + w; };
    if (st.accent) bits.push(an(setName(st.accent) + ' accent'));
    if (st.gender) bits.push(cur.name + ', ' + (cur.gender === 'man' ? "a man's voice" : cur.gender === 'woman' ? "a woman's voice" : 'an in-between voice'));
    if (level) bits.push(level === 'normal' ? 'normal reading speed' : 'reading ' + level);
    if (st.lang === 'en') bits.unshift('English');
    // recorded lines: every recorded set is a woman (marin) in American, British, Australian or Hebrew
    var VL = root.BAIN_VOICELINES, rec = VL && VL.setFor ? VL.setFor(lang, { accent: cur.accent, gender: cur.gender }) : 'x';
    if (!rec) notes.push(cur.gender !== 'woman' ? 'My recorded lines are a woman\'s voice, so the phone voice says them instead.' : 'There are no recorded lines in that accent, so the phone voice says them.');
    var acc = cur.accent && cur.accent !== 'en-US' ? setName(cur.accent) : '';
    if (inCall()) notes.push('This call keeps the voice it started with; the next live call uses the new voice' + (acc ? ' and will try the ' + acc + ' accent, though the live voices are not made for accents, so it may not sound fully ' + acc + '.' : '.'));
    else if (acc) notes.push('In a live call I will try the ' + acc + ' accent too, but the live voices are not made for accents, so it may not sound fully ' + acc + '.');
    return 'Okay: ' + (bits.join(', ') || cur.label) + '. Saved on this phone.' + (notes.length ? ' ' + notes.join(' ') : '');
  }

  function forAI() {
    var cur = current();
    var acc = cur.accent && cur.accent !== 'en-US' ? ' ACCENT (test 140 round 2, the person asked for it by voice): when you speak English, use a natural ' + cur.accentLabel + ' English accent and pronunciation, consistently. Never claim it is perfect.' : '';
    return 'VOICE CHOICE (build 120): the person can change your voice by talking — a man\'s or woman\'s voice, a named voice, "next voice", or an accent for the phone voice. ' +
      'Right now the saved voice is ' + cur.label + ' (live-call voice "' + cur.voice + '"). ' +
      'When they ask to change it, list the voices, or ask which voice this is, call set_voice (voice = a name like cedar/coral, or man/woman/next/previous/list/current; accent = British/American/Australian/Irish/Indian/Canadian/South African, or none). ' +
      'The app saves it on the phone. IMPORTANT, say it honestly: your voice cannot change in the middle of this call — a new voice starts with the NEXT call, and the live-call voices have no built-in accents: a saved accent is asked for in your instructions from the next call (an approximation), and the phone voice uses a real accent voice where the phone has one. Never claim you already sound different in this call.' + acc;
  }

  var api = { command: command, list: list, accents: accents, current: current, set: set, reset: reset,
    forAI: forAI, promptSection: forAI, realtimeVoice: realtimeVoice, gender: gender,
    pickBrowserVoice: pickBrowserVoice, effectiveLang: effectiveLang, syncNative: syncNative,
    listSentence: listSentence, KEY: KEY, CATALOG: CATALOG, parseStyle: parseStyle, applyStyle: applyStyle, styleNorm: styleNorm };
  root.BAIN_VOICECHOICE = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;

  // On load, tell the iPhone wrapper the saved choice (no-op in a browser).
  syncNative();
})(typeof window !== 'undefined' ? window : globalThis);
