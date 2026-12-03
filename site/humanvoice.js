/* AIN Shop — human-sounding voice + voice options (TEST COPY ONLY).
   User requirements 2026-12-02: ALL speech must sound like a human, not
   like AI; and the app must offer VOICE OPTIONS — men's voices, women's
   voices, different types and accents — changeable by voice, saved on
   the phone so the choice sticks.
   Two voices speak in this app, and this module owns both choices:
   1. In a voice call: the OpenAI Realtime voice (server VOICE constant).
      Ten voices exist through the provider already in use — no new
      service, no new account, no payment. Default stays 'marin', the
      warm woman's voice the user already hears as "she".
   2. Outside a call: the phone's own voice (speechSynthesis). The best
      one is picked per language: a saved choice first, then an
      enhanced/premium natural voice, then any natural female voice.
      Compact/robotic-sounding phone voices are never offered while a
      natural voice exists in that language.
   What this module does NOT do: it never signs up for a voice service,
   never holds an API key, never pays. A more human paid voice exists
   (Cartesia Sonic Turbo, ~40 ms, in the deep-research report) — that
   needs a paid Cartesia account, so it is BLOCKED and noted, not built.
   The user judges by listening himself; nothing here claims a voice
   sounds human — the preference order + the natural wording are the
   change, his ear is the check.
   Wording: every line the app says goes through humanize() — a light
   pass only (number words, spacing). The natural phrasing lives in the
   templates themselves (pricespeech.js etc.): contractions, pauses
   before prices, a shop assistant talking, not a table being read.
   Prosody: the TTS rate follows the speed setting the user already has
   (app.js speedOf: slow 0.85 / normal 1.0 / fast 1.15); pitch is left
   at the voice's own natural pitch (1.0) — never flattened.
   Saved on this phone only, localStorage 'ainshop.voice.v1':
   { rt (Realtime voice name), dev (phone voice name or null = auto),
     verb ('brief' | 'detailed') }. Nothing leaves the phone.
   window.BAIN_HUMAN */
(function (root) {
  'use strict';

  // ---- the Realtime voices (OpenAI, already in use) ----
  // Kinds are OpenAI's own descriptions: marin/coral/sage/shimmer are
  // women's voices, ash/ballad/cedar/echo/verse are men's, alloy is
  // neutral. No other voice can be offered without a new provider.
  var REALTIME_VOICES = [
    { name: 'marin', kind: 'female' },   // default: the voice he already hears
    { name: 'coral', kind: 'female' },
    { name: 'sage', kind: 'female' },
    { name: 'shimmer', kind: 'female' },
    { name: 'alloy', kind: 'neutral' },
    { name: 'ash', kind: 'male' },
    { name: 'ballad', kind: 'male' },
    { name: 'cedar', kind: 'male' },
    { name: 'echo', kind: 'male' },
    { name: 'verse', kind: 'male' }
  ];
  var DEFAULT_RT = 'marin';
  var RT_BY_NAME = {};
  REALTIME_VOICES.forEach(function (v) { RT_BY_NAME[v.name] = v; });

  // ---- accents the phone's voices carry (from the voice's lang tag) ----
  var ACCENTS = {
    british: ['en-GB'], american: ['en-US'], australian: ['en-AU'],
    canadian: ['en-CA'], indian: ['en-IN'], irish: ['en-IE'], scottish: ['en-GB']
  };

  var KEY = 'ainshop.voice.v1';
  function loadPrefs() {
    var p = { rt: DEFAULT_RT, dev: null, verb: 'brief' };
    try {
      var raw = root.localStorage ? root.localStorage.getItem(KEY) : null;
      if (raw) { var j = JSON.parse(raw); if (j && typeof j === 'object') { if (RT_BY_NAME[j.rt]) p.rt = j.rt; if (typeof j.dev === 'string') p.dev = j.dev; if (j.verb === 'detailed') p.verb = 'detailed'; } }
    } catch (e) {}
    return p;
  }
  function savePrefs(p) {
    try { if (root.localStorage) root.localStorage.setItem(KEY, JSON.stringify({ rt: p.rt, dev: p.dev || null, verb: p.verb || 'brief' })); } catch (e) {}
  }
  var prefs = loadPrefs();

  // ---- the speed setting the user already has (app.js bain:speed) ----
  function ttsRate() {
    var s = 'normal';
    try { if (root.BAIN_APP && root.BAIN_APP.speedOf) s = root.BAIN_APP.speedOf(); } catch (e) {}
    return s === 'fast' ? 1.15 : s === 'slow' ? 0.85 : 1.0;
  }
  function verbosity() { return prefs.verb === 'detailed' ? 'detailed' : 'brief'; }
  function setVerbosity(v) {
    prefs.verb = v === 'detailed' ? 'detailed' : 'brief'; savePrefs(prefs);
    return prefs.verb === 'detailed'
      ? "Got it — I'll tell you more about each thing from now on."
      : "Got it — I'll keep it short from now on.";
  }

  // ---- humanize: a light pass on spoken text only ----
  // Number words for the leading item number ("1. Nike…" -> "Number one,
  // Nike…"), spacing collapsed. It never changes a price, a name, or a
  // fact — the natural phrasing lives in the templates themselves.
  var NUMWORD = { 1: 'one', 2: 'two', 3: 'three', 4: 'four', 5: 'five', 6: 'six', 7: 'seven', 8: 'eight', 9: 'nine', 10: 'ten' };
  function humanize(text) {
    var t = String(text == null ? '' : text).replace(/\s+/g, ' ').trim();
    t = t.replace(/^(\d{1,2})\.(\s)/, function (m, n, sp) { return NUMWORD[+n] ? 'Number ' + NUMWORD[+n] + ',' + sp : m; });
    return t;
  }

  // ---- the phone's own voices: classify, filter, pick ----
  // Browser voices carry no gender flag, so names are scored (same lists
  // conversation.js uses). Compact voices sound robotic — they are never
  // offered while a natural voice exists in that language.
  var FEMALE_NAMES = ['samantha', 'karen', 'moira', 'tessa', 'veena', 'fiona', 'susan', 'zira', 'ava', 'aria', 'jenny', 'sonia', 'natasha', 'kate', 'serena', 'allison', 'joana', 'google us english', 'google uk english female', 'microsoft aria', 'microsoft jenny', 'microsoft sonia', 'microsoft natasha', 'microsoft zira', 'siri female', 'female'];
  var MALE_NAMES = ['alex', 'daniel', 'fred', 'jorge', 'thomas', 'david', 'mark', 'james', 'google uk english male', 'microsoft guy', 'microsoft davis', 'microsoft christopher', 'microsoft eric', 'microsoft ryan', 'siri male', ' male'];
  function kindOf(name) {
    var n = String(name || '').toLowerCase();
    var female = FEMALE_NAMES.some(function (f) { return n.indexOf(f) >= 0; });
    var male = MALE_NAMES.some(function (f) { return n.indexOf(f) >= 0; });
    if (female && !male) return 'female';
    if (male && !female) return 'male';
    return 'unknown';
  }
  function qualityOf(name) {
    var n = String(name || '').toLowerCase();
    if (/compact/.test(n)) return 'compact';
    if (/enhanced|premium|natural/.test(n)) return 'enhanced';
    return 'standard';
  }
  function classifyDeviceVoices(voices) {
    var list = (Array.isArray(voices) ? voices : []).filter(Boolean).map(function (v) {
      return { name: String(v.name || ''), lang: String(v.lang || ''), kind: kindOf(v.name), quality: qualityOf(v.name), voice: v };
    }).filter(function (x) { return x.name; });
    // Never offer a compact (robotic) voice while a natural one exists
    // in the same language; if a language has only compact voices, keep them.
    var natural = list.filter(function (x) { return x.quality !== 'compact'; });
    if (natural.length) {
      var langs = {};
      natural.forEach(function (x) { langs[(x.lang || '').split('-')[0]] = 1; });
      list = list.filter(function (x) { return x.quality !== 'compact' || !langs[(x.lang || '').split('-')[0]]; });
    }
    return list;
  }
  function deviceVoices() {
    try {
      var ss = root.speechSynthesis;
      if (!ss || !ss.getVoices) return [];
      return classifyDeviceVoices(ss.getVoices());
    } catch (e) { return []; }
  }
  function langOf() {
    try { if (root.BAIN_I18N && root.BAIN_I18N.speech) return root.BAIN_I18N.speech(); } catch (e) {}
    try { if (root.BAIN_APP && root.BAIN_APP.S && root.BAIN_APP.S.lang) return root.BAIN_APP.S.lang; } catch (e) {}
    return 'en-US';
  }
  // The phone voice to use: the saved choice first; then the best
  // natural voice in the language (enhanced first, women's first —
  // the default voice is "she"); never a known-male voice unless the
  // user picked a man's voice.
  function pickDeviceVoice(voices, lang) {
    var list = Array.isArray(voices) && voices.length && voices[0] && voices[0].name && voices[0].kind
      ? voices : classifyDeviceVoices(voices);
    if (!list.length) return null;
    if (prefs.dev) {
      for (var i = 0; i < list.length; i++) if (list[i].name === prefs.dev) return list[i].voice || list[i];
    }
    var want = String(lang || langOf()).toLowerCase().replace('_', '-');
    var base = want.split('-')[0];
    function score(x) {
      var s = 0;
      if ((x.lang || '').toLowerCase() === want) s += 10;
      else if ((x.lang || '').split('-')[0].toLowerCase() === base) s += 6;
      if (x.quality === 'enhanced') s += 5;
      if (x.kind === 'female') s += 20;
      if (x.kind === 'male') s -= 50;
      return s;
    }
    var best = null, bs = -Infinity;
    list.forEach(function (x) { var s = score(x); if (s > bs) { bs = s; best = x; } });
    if (best && best.kind === 'male') {
      var other = null;
      list.forEach(function (x) { if (x !== best && x.kind !== 'male' && !other) other = x; });
      if (other) return other.voice || other;
    }
    return best ? (best.voice || best) : null;
  }
  // Pick a phone voice by kind/accent (used by "use a man's voice" /
  // "use a British accent"): best match in the language, saved at once.
  function pickDeviceVoiceBy(kind, accent) {
    var list = deviceVoices();
    if (!list.length) return null;
    var langs = accent && ACCENTS[accent] ? ACCENTS[accent] : null;
    var pool = list.filter(function (x) {
      if (kind && x.kind !== kind && x.kind !== 'unknown') return false;
      if (langs && langs.indexOf(x.lang) < 0) return false;
      return true;
    });
    if (!pool.length) pool = list.filter(function (x) { return !kind || x.kind === kind || x.kind === 'unknown'; });
    if (!pool.length) return null;
    pool.sort(function (a, b) { return (b.quality === 'enhanced' ? 1 : 0) - (a.quality === 'enhanced' ? 1 : 0); });
    return pool[0].voice || pool[0];
  }

  // ---- applying a choice (persisted on this phone) ----
  function describeRT(name) {
    var v = RT_BY_NAME[name] || RT_BY_NAME[DEFAULT_RT];
    return v.kind === 'female' ? "a woman's voice" : v.kind === 'male' ? "a man's voice" : 'a neutral voice';
  }
  function currentLine() {
    return "Right now I'm speaking with " + prefs.rt + ", " + describeRT(prefs.rt) + ". Say \"change the voice\" any time to pick another one.";
  }
  function listLine() {
    var women = REALTIME_VOICES.filter(function (v) { return v.kind === 'female'; }).map(function (v) { return v.name; }).join(', ');
    var men = REALTIME_VOICES.filter(function (v) { return v.kind === 'male'; }).map(function (v) { return v.name; }).join(', ');
    return "Here are the voices. Women's voices: " + women + ". Men's voices: " + men + ". And one neutral voice: alloy. Just say the name, or say \"use a woman's voice\" or \"use a man's voice\".";
  }
  // Apply a resolved choice. Returns { line, realtimeVoice, changed }.
  // The caller (ai.js) sends the Realtime session.update when in a call;
  // the phone voice applies at once through pickDeviceVoice().
  function applyChoice(c) {
    if (!c) return null;
    if (c.action === 'ask') return { line: currentLine(), realtimeVoice: prefs.rt, changed: false };
    if (c.action === 'list') return { line: listLine(), realtimeVoice: prefs.rt, changed: false };
    if (c.action === 'name' && RT_BY_NAME[c.name]) {
      prefs.rt = c.name; savePrefs(prefs);
      return { line: "Done — I'm speaking with " + c.name + " now, " + describeRT(c.name) + '.', realtimeVoice: c.name, changed: true };
    }
    if (c.action === 'kind' && (c.kind === 'female' || c.kind === 'male')) {
      var pick = REALTIME_VOICES.filter(function (v) { return v.kind === c.kind; })[0];
      prefs.rt = pick.name; savePrefs(prefs);
      var dv = pickDeviceVoiceBy(c.kind, null);
      if (dv) { try { prefs.dev = dv.name; savePrefs(prefs); } catch (e) {} }
      return { line: "Done — I'm speaking with " + pick.name + " now, " + describeRT(pick.name) + '.', realtimeVoice: pick.name, changed: true };
    }
    if (c.action === 'accent' && ACCENTS[c.accent]) {
      var av = pickDeviceVoiceBy(null, c.accent);
      if (av) {
        try { prefs.dev = av.name; savePrefs(prefs); } catch (e) {}
        return { line: "Done — your phone voice is now a " + c.accent + " one. The voice in a call stays as it is — just say a voice name to change that too.", realtimeVoice: prefs.rt, changed: true };
      }
      return { line: "I couldn't find a " + c.accent + " voice on this phone, so nothing changed.", realtimeVoice: prefs.rt, changed: false };
    }
    return null;
  }
  // Free-text voice command ("change the voice", "use a woman's voice",
  // "use a British accent", "use marin"): matched by BAIN_INTENT.voice
  // when present, else a small built-in match. Returns the applyChoice
  // result or null when the words are not a voice command.
  function voiceCmd(text) {
    var m = null;
    try { if (root.BAIN_INTENT && BAIN_INTENT.voice) m = BAIN_INTENT.voice(text, true); } catch (e) {}
    if (!m) m = matchBuiltIn(text);
    if (!m) return null;
    return applyChoice(m);
  }
  // Voice-only (Dec 3): brief/detailed answers by voice ("brief
  // answers", "detailed answers", "what detail level?"). Matched by
  // BAIN_INTENT.detail when present, else a small built-in match
  // (English only — the intent matcher covers Hebrew, Spanish, French
  // and German too). Applies + saves at once; returns the applied
  // detail and the line to say, or null when the words are not a
  // detail command.
  function detailCmd(text, strict) {
    var d = null;
    try { if (root.BAIN_INTENT && BAIN_INTENT.detail) d = BAIN_INTENT.detail(text, strict); } catch (e) {}
    if (!d) d = matchDetailBuiltIn(text);
    if (!d) return null;
    if (d === 'ask') return { cmd: 'ask', detail: verbosity(), line: 'Your answers are set to ' + verbosity() + ' right now.' };
    setVerbosity(d); // setVerbosity returns a spoken line, not a boolean — d itself is the applied mode
    return { cmd: d, detail: d, line: d === 'detailed' ? 'Done — answers will be detailed from now on.' : 'Done — answers will be brief from now on.' };
  }
  function matchDetailBuiltIn(text) {
    var t = String(text || '').toLowerCase().replace(/[^a-z0-9 ']/g, ' ').replace(/\s+/g, ' ').trim();
    if (!t) return null;
    if (t === 'brief answers' || t === 'short answers' || t === 'answer briefly' || t === 'be brief' || t === 'keep it brief' || t === 'less detail' || t === 'brief mode') return 'brief';
    if (t === 'detailed answers' || t === 'long answers' || t === 'answer in detail' || t === 'more detail' || t === 'detailed mode' || t === 'full details' || t === 'tell me everything') return 'detailed';
    if (t === 'brief or detailed' || t === 'what detail' || t === 'what is my detail' || t === 'what detail level') return 'ask';
    return null;
  }
  function matchBuiltIn(text) {
    var t = String(text || '').toLowerCase().replace(/[^a-z0-9 ']/g, ' ').replace(/\s+/g, ' ').trim();
    if (!t) return null;
    for (var i = 0; i < REALTIME_VOICES.length; i++) {
      var n = REALTIME_VOICES[i].name;
      if (t === 'use ' + n || t === n + ' voice' || t === 'voice ' + n || t === 'switch to ' + n) return { action: 'name', name: n };
    }
    if (/\bvoice\b/.test(t) || /\baccent\b/.test(t)) {
      if (/woman|female|girl|she\b/.test(t)) return { action: 'kind', kind: 'female' };
      if (/man|male|boy|he\b/.test(t)) return { action: 'kind', kind: 'male' };
      if (/british/.test(t)) return { action: 'accent', accent: 'british' };
      if (/american/.test(t)) return { action: 'accent', accent: 'american' };
      if (/australian/.test(t)) return { action: 'accent', accent: 'australian' };
      if (/what|which|list|show|change|switch|different|another/.test(t)) return { action: 'list' };
    }
    if (/what voice|which voice/.test(t)) return { action: 'ask' };
    return null;
  }
  // Typed chain hook (app.js): true when the words were a voice command.
  // The caller speaks the returned line (like speedTyped).
  function command(text) { var r = voiceCmd(text); return r ? r : null; }

  // ---- the Settings picker ----
  function kindLabel(kind) { return kind === 'female' ? "Woman's voice" : kind === 'male' ? "Man's voice" : 'Neutral voice'; }
  function renderPicker(container) {
    if (!container) return false;
    try {
      container.innerHTML = '';
      var doc = container.ownerDocument || root.document;
      function el(tag, text, cls) { var e = doc.createElement(tag); if (text != null) e.textContent = text; if (cls) e.className = cls; return e; }
      function speakLine(line) {
        try { if (root.BAIN_CONVO && BAIN_CONVO.speak) BAIN_CONVO.speak(line); else if (root.BAIN_APP && BAIN_APP.sayNative) BAIN_APP.sayNative(line); } catch (e) {}
      }
      var h1 = el('h3', 'Voice — in a call'); container.appendChild(h1);
      var p1 = el('p', "Pick the voice you hear when you're talking to the app. It changes at once.", 'hint'); container.appendChild(p1);
      REALTIME_VOICES.forEach(function (v) {
        var b = el('button', v.name + ' — ' + kindLabel(v.kind), 'big');
        b.type = 'button';
        b.setAttribute('aria-pressed', v.name === prefs.rt ? 'true' : 'false');
        b.addEventListener('click', function () {
          var r = applyChoice({ action: 'name', name: v.name });
          renderPicker(container);
          if (r) speakLine(r.line);
          try { if (root.BAIN_AI && BAIN_AI.applyVoice) BAIN_AI.applyVoice(v.name); } catch (e) {}
        });
        container.appendChild(b);
      });
      var h2 = el('h3', 'Voice — on this phone'); container.appendChild(h2);
      var p2 = el('p', 'The voice you hear outside a call, from this phone itself.', 'hint'); container.appendChild(p2);
      var devs = deviceVoices();
      if (!devs.length) {
        container.appendChild(el('p', "Your phone hasn't listed its voices yet — open Settings again in a moment.", 'hint'));
      } else {
        devs.forEach(function (d) {
          var label = d.name + ' — ' + kindLabel(d.kind) + ' (' + (d.lang || 'voice') + ')';
          var b = el('button', label, 'big');
          b.type = 'button';
          b.setAttribute('aria-pressed', prefs.dev === d.name ? 'true' : 'false');
          b.addEventListener('click', function () {
            try { prefs.dev = d.name; savePrefs(prefs); } catch (e) {}
            renderPicker(container);
            speakLine('Done — your phone voice is now ' + d.name + '.');
          });
          container.appendChild(b);
        });
      }
      var p3 = el('p', "You can also just say it: \"change the voice\", \"use a woman's voice\", \"use a British accent\".", 'hint');
      container.appendChild(p3);
      return true;
    } catch (e) { return false; }
  }

  // One short line for the AI's instructions (ai.js), like the other modules' forAI().
  function forAI() {
    return 'VOICE: the person can change the voice any time ("change the voice", "use a woman\'s voice", "use a man\'s voice", "use a British accent", or a voice name like marin or coral) — use the set_voice tool. Current voice: ' + prefs.rt + ' (' + describeRT(prefs.rt) + '). In a call the voice is one of marin, coral, sage, shimmer, alloy, ash, ballad, cedar, echo, verse; outside a call it is the phone\'s own voice. Speaking speed: ' + (function () { try { return root.BAIN_APP ? root.BAIN_APP.speedOf() : 'normal'; } catch (e) { return 'normal'; } })() + '. Detail: ' + verbosity() + ' — change it any time ("brief answers", "detailed answers") with the set_detail tool.';
  }

  root.BAIN_HUMAN = {
    REALTIME_VOICES: REALTIME_VOICES, DEFAULT_RT: DEFAULT_RT,
    prefs: function () { return { rt: prefs.rt, dev: prefs.dev, verb: prefs.verb }; },
    ttsRate: ttsRate, verbosity: verbosity, setVerbosity: setVerbosity,
    humanize: humanize,
    classifyDeviceVoices: classifyDeviceVoices, deviceVoices: deviceVoices, pickDeviceVoice: pickDeviceVoice, pickDeviceVoiceBy: pickDeviceVoiceBy,
    currentLine: currentLine, listLine: listLine, applyChoice: applyChoice, voiceCmd: voiceCmd, command: command, detailCmd: detailCmd,
    renderPicker: renderPicker, forAI: forAI,
    describeRT: describeRT
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = root.BAIN_HUMAN;
})(typeof window !== 'undefined' ? window : globalThis);
