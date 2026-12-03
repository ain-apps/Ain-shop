/* AIN Shop — stream the spoken answer while the search is still running
   (TEST COPY ONLY, 2026-12-03). Research report 1.1-1.9:
   "Missed Ideas" — speed techniques for voice shopping.
   https://futureagi.com/blog/audio-caching-latency-reduction-voice-ai-2026/

   WHAT THIS MODULE DOES (all in the test copy, nothing live):
     1. Sentence-boundary streaming: hand each finished sentence to the
        speaker as soon as it is complete, instead of waiting for the
        whole answer (1.1).
     2. TTS audio cache, keyed by normalised phrase + voice + language
        (1.3). Only SPOKEN PHRASES are cached. No network, no prices.
     3. Parse cache for query PARSING ONLY (1.4): stores only the parsed
        intent {product, attributes, budget, store} for 5 minutes.
        PRICES ARE NEVER STORED HERE AND NEVER CACHED ANYWHERE IN THIS
        MODULE. Prices are always re-checked live; a stale price read
        aloud to a blind shopper is worse than a slow correct one.
     4. Parallel fan-out + speak-first-verified (1.5): run provider
        calls in parallel, speak only the FIRST result that passes a
        supplied verify function. An unverified result is never spoken.
     5. Prefetch details for the top 3 in the background (1.6), so
        "tell me more about number 2" answers instantly.
     6. Instant "checking" sound (1.8) + barge-in (1.8).
     7. Prompt-prefix freeze audit (1.7): pure check that the stable
        prompt prefix is byte-identical across calls. No prompt changes.
     8. Speculative search on partial transcripts (1.2): pure guardrail
        functions only. A speculative result is NEVER spoken until the
        final transcript confirms it (see gateSpeculative).

   BARGE-IN — DO NOT REBUILD: interrupting the talking (tap, or speaking
   over it) was already built in build 104, in site/ai.js interrupt().
   This module never blocks interruption: every sentence goes through
   the shared speak path (window.BAIN_CONVO.speak when it exists, the
   same path pricespeech.js uses), never a blocking call, and the
   streaming drivers STOP at once if the speak callback returns false
   (that is how the caller signals "the user interrupted").

   COLOCATION (1.9) is a deploy/config choice, not code — nothing to
   build here; measure per-component p95 first, then place.

   No sign-ups, no API keys, no payments, no network calls. Every
   provider call is injected as a function by the caller; this module
   never holds a key and never calls the network. Pure functions + small
   in-memory caches. UMD IIFE, window.BAIN_STREAMSPEECH, like
   site/learn.js and site/pricespeech.js. Not wired in yet — the
   parent wires it into app.js / ai.js (see the delivery report). */
(function (root) {
  'use strict';

  var PARSE_CACHE_TTL_MS = 5 * 60 * 1000; // 5 minutes, same as the existing repeat-search cache
  var TTS_CACHE_MAX = 200;
  var PARSE_CACHE_MAX = 200;
  var DETAILS_CACHE_MAX = 12; // top 3 per search, a few searches back
  var TTS_STORAGE_KEY = 'ainshop.tts-cache.v1';

  function clean(s, max) {
    var t = String(s == null ? '' : s).replace(/\s+/g, ' ').trim();
    return max ? t.slice(0, max) : t;
  }
  function isFn(f) { return typeof f === 'function'; }

  /* ---------------- 1. Sentence-boundary streaming ---------------- */
  // Words whose trailing period is NOT a sentence end ("Dr. Smith",
  // "St. Louis"). Decimal points ("59.99") are also not ends.
  var ABBR = { mr: 1, mrs: 1, ms: 1, dr: 1, st: 1, vs: 1, jr: 1, sr: 1, prof: 1, no: 1, approx: 1 };
  function isBoundary(text, i) {
    var ch = text.charAt(i);
    if (ch !== '.' && ch !== '!' && ch !== '?') return false;
    if (ch === '.') {
      var before = text.charAt(i - 1), after = text.charAt(i + 1);
      if (/[0-9]/.test(before) && /[0-9]/.test(after)) return false; // 59.99
      var m = text.slice(0, i).match(/([A-Za-z]+)$/);
      if (m && ABBR[m[1].toLowerCase()]) return false; // Dr. / Mr. / St.
      if (/[A-Z]/.test(before) && /[A-Z]/.test(text.charAt(i - 2) || '') && after === ' ') {
        // "U.S.A." style initials: a lone capital + period is not an end
        var m2 = text.slice(0, i).match(/(?:^|\s)([A-Z])$/);
        if (m2) return false;
      }
    }
    return true;
  }
  // Split finished sentences off the front of `text`; the trailing
  // fragment with no terminator yet is returned as `rest` (still being
  // spoken / written — do NOT speak it yet).
  function splitComplete(text) {
    var s = String(text == null ? '' : text);
    var sentences = [], start = 0;
    for (var i = 0; i < s.length; i++) {
      if (!isBoundary(s, i)) continue;
      var j = i + 1;
      while (j < s.length && (s.charAt(j) === '.' || s.charAt(j) === '!' || s.charAt(j) === '?')) j++;
      while (j < s.length && (s.charAt(j) === '"' || s.charAt(j) === "'" || s.charAt(j) === ')' || s.charAt(j) === ']')) j++;
      // A boundary only ends the sentence if what follows is space/end
      // (so "hello.World" with no space is not split mid-word).
      if (j < s.length && s.charAt(j) !== ' ' && s.charAt(j) !== '\n' && s.charAt(j) !== '\t') { i = j - 1; continue; }
      var sent = s.slice(start, j).trim();
      if (sent) sentences.push(sent);
      while (j < s.length && /\s/.test(s.charAt(j))) j++;
      start = j; i = j - 1;
    }
    // Rest is returned UNTRIMMED on purpose: the trailing space is the
    // separator for the next chunk ("Number " + "one" = "Number one").
    // Callers trim it only when it is finally spoken.
    return { sentences: sentences, rest: s.slice(start) };
  }
  // Pure: every finished sentence in a complete text.
  function splitSentences(text) {
    var r = splitComplete(text);
    if (r.rest.trim()) r.sentences.push(r.rest.trim());
    return r.sentences;
  }
  // Driver (sync text): call speak(sentence, index, total) per finished
  // sentence, in order. If speak returns exactly false the user has
  // interrupted — stop at once and report stopped:true. Returns
  // { spoken:[...], stopped:boolean }.
  function streamText(text, speak, opts) {
    var sentences = splitSentences(text);
    var spoken = [], stopped = false;
    var fn = isFn(speak) ? speak : speakShared;
    for (var i = 0; i < sentences.length; i++) {
      var r;
      try { r = fn(sentences[i], i, sentences.length); } catch (e) { r = false; }
      spoken.push(sentences[i]); // handed to the speaker, even if it was then interrupted
      if (r === false) { stopped = true; break; }
    }
    return { spoken: spoken, stopped: stopped, total: sentences.length };
  }
  // Driver (async stream): `source` is a string, an array of pieces, a
  // sync iterable, or an async iterable of text pieces (e.g. LLM tokens
  // / SSE chunks). Each finished sentence is spoken as soon as it is
  // complete; the leftover fragment is spoken once the stream ends.
  // Returns a Promise of { spoken:[...], stopped:boolean }.
  function streamAsync(source, speak, opts) {
    var fn = isFn(speak) ? speak : speakShared;
    var spoken = [], stopped = false, idx = 0, buf = '';
    function emit(sentence) {
      if (stopped) return;
      var r;
      try { r = fn(sentence, idx, -1); } catch (e) { r = false; }
      spoken.push(sentence); idx++; // handed to the speaker, even if then interrupted
      if (r === false) { stopped = true; return; }
    }
    function feed(piece) {
      buf += String(piece == null ? '' : piece);
      var r = splitComplete(buf);
      for (var i = 0; i < r.sentences.length; i++) { emit(r.sentences[i]); if (stopped) break; }
      buf = stopped ? '' : r.rest;
    }
    function finish() {
      if (!stopped && buf.trim()) emit(buf.trim());
      return { spoken: spoken, stopped: stopped, total: spoken.length };
    }
    var pieces;
    if (typeof source === 'string') { feed(source); return Promise.resolve(finish()); }
    if (source && isFn(source[Symbol.asyncIterator])) {
      return (async function () {
        for await (var chunk of source) { feed(chunk); if (stopped) break; }
        return finish();
      })();
    }
    if (source && isFn(source[Symbol.iterator])) {
      for (var p of source) { feed(p); if (stopped) break; }
      return Promise.resolve(finish());
    }
    if (source && typeof source.then === 'function') {
      return source.then(function (v) { feed(v); return finish(); });
    }
    return Promise.resolve(finish());
  }

  /* ---------------- shared speak path (never blocking) ---------------- */
  // All speech goes through window.BAIN_CONVO.speak when it exists (the
  // same shared path pricespeech.js uses — that is where barge-in lives).
  // Returns true if routed, false if there is no shared path (caller
  // must speak it another way, e.g. BAIN_APP.sayNative). Never calls
  // speechSynthesis directly, never blocks.
  function speakShared(text) {
    try {
      var c = root.BAIN_CONVO;
      if (c && isFn(c.speak)) { var r = c.speak(text); return r !== false; }
    } catch (e) { /* fall through: no shared path */ }
    return false;
  }

  /* ---------------- 2. TTS audio cache ---------------- */
  // Normalise so "Here are the top three..." and "here are the top
  // three…" hit the same entry: lowercase, one space, punctuation
  // collapsed (runs of . ! ? become one), no space before punctuation.
  function normalizePhrase(phrase) {
    return String(phrase == null ? '' : phrase).toLowerCase()
      .replace(/\u2026/g, '.')
      .replace(/\s+/g, ' ').replace(/\s+([.,!?;:])/g, '$1')
      .replace(/([.,!?])\1+/g, '$1').trim();
  }
  function ttsKey(phrase, voice, language) {
    return normalizePhrase(phrase) + '|' + clean(voice || 'default').toLowerCase() +
      '|' + clean(language || 'en').toLowerCase();
  }
  function resolveStorage(storage) {
    if (storage === null || storage === 'none') return null;
    if (storage && isFn(storage.getItem) && isFn(storage.setItem)) return storage;
    try {
      var ls = root.localStorage;
      if (ls && isFn(ls.getItem) && isFn(ls.setItem)) return ls;
    } catch (e) { /* private mode / no storage: memory only */ }
    return null;
  }
  // Entry = whatever the caller stores for rendered audio (e.g.
  // { audioUrl, format, ms }). Only spoken phrases — never prices,
  // never results. Oldest drops first when full (LRU: a hit refreshes).
  function createTtsCache(opts) {
    opts = opts || {};
    var maxSize = (typeof opts.maxSize === 'number' && opts.maxSize > 0) ? Math.floor(opts.maxSize) : TTS_CACHE_MAX;
    var storage = resolveStorage(opts.hasOwnProperty('storage') ? opts.storage : 'auto');
    var map = new Map();
    var loaded = false;
    function loadFromStorage() {
      if (loaded || !storage) return;
      loaded = true;
      try {
        var raw = storage.getItem(TTS_STORAGE_KEY);
        if (!raw) return;
        var obj = JSON.parse(raw);
        if (!obj || typeof obj !== 'object') return;
        Object.keys(obj).forEach(function (k) { if (map.size < maxSize) map.set(k, obj[k]); });
      } catch (e) { /* corrupt / full: memory only */ }
    }
    function saveToStorage() {
      if (!storage) return;
      try {
        var obj = {};
        map.forEach(function (v, k) { obj[k] = v; });
        storage.setItem(TTS_STORAGE_KEY, JSON.stringify(obj));
      } catch (e) { /* quota / unserialisable entry: memory only */ }
    }
    function get(phrase, voice, language) {
      var k = ttsKey(phrase, voice, language);
      if (map.has(k)) { var v = map.get(k); map.delete(k); map.set(k, v); return v; }
      loadFromStorage();
      if (map.has(k)) { var v2 = map.get(k); map.delete(k); map.set(k, v2); return v2; }
      return null;
    }
    function put(phrase, voice, language, entry) {
      if (entry == null) return null;
      var k = ttsKey(phrase, voice, language);
      if (map.has(k)) map.delete(k);
      map.set(k, entry);
      while (map.size > maxSize) { var oldest = map.keys().next().value; map.delete(oldest); }
      saveToStorage();
      return entry;
    }
    return {
      get: get, put: put,
      has: function (phrase, voice, language) { return get(phrase, voice, language) !== null; },
      keyFor: ttsKey, normalizePhrase: normalizePhrase,
      size: function () { loadFromStorage(); return map.size; },
      clear: function () { map.clear(); try { if (storage) storage.removeItem(TTS_STORAGE_KEY); } catch (e) {} }
    };
  }
  var ttsCache = createTtsCache({ storage: 'auto' });

  /* ---------------- 3. Parse cache (intent only, never prices) ---------------- */
  // Only these four fields are ever stored. Anything else on the intent
  // — price, prices, results, products, url, links — is DROPPED on put.
  // That is the whole point: a cached parse must never carry a price
  // that could be read aloud stale. Prices are re-checked live, every
  // turn, even on a parse-cache hit.
  function sanitizeIntent(intent) {
    if (!intent || typeof intent !== 'object') return null;
    var product = clean(intent.product, 120) || null;
    if (!product) return null; // an intent with no product is nothing to cache
    var attrs = Array.isArray(intent.attributes)
      ? intent.attributes.map(function (a) { return clean(a, 60); }).filter(Boolean).slice(0, 10)
      : [];
    var budget = null;
    if (typeof intent.budget === 'number' && isFinite(intent.budget) && intent.budget > 0) budget = intent.budget;
    else if (typeof intent.budget === 'string' && clean(intent.budget, 40)) budget = clean(intent.budget, 40);
    var store = clean(intent.store, 80) || null;
    return { product: product, attributes: attrs, budget: budget, store: store };
  }
  function normalizeQuery(query) {
    return String(query == null ? '' : query).toLowerCase()
      .replace(/\s+/g, ' ').replace(/\s+([.,!?;:])/g, '$1').trim();
  }
  function createParseCache(opts) {
    opts = opts || {};
    var ttlMs = (typeof opts.ttlMs === 'number' && opts.ttlMs >= 0) ? opts.ttlMs : PARSE_CACHE_TTL_MS;
    var maxSize = (typeof opts.maxSize === 'number' && opts.maxSize > 0) ? Math.floor(opts.maxSize) : PARSE_CACHE_MAX;
    var nowFn = isFn(opts.now) ? opts.now : function () { return Date.now(); };
    var map = new Map(); // key -> { intent, expiresAt }
    function get(query) {
      var k = normalizeQuery(query);
      var e = map.get(k);
      if (!e) return null;
      if (e.expiresAt <= nowFn()) { map.delete(k); return null; }
      return sanitizeIntent(e.intent);
    }
    function put(query, intent) {
      var cleanIntent = sanitizeIntent(intent);
      if (!cleanIntent || !cleanIntent.product) return null;
      var k = normalizeQuery(query);
      if (!k) return null;
      if (map.has(k)) map.delete(k);
      map.set(k, { intent: cleanIntent, expiresAt: nowFn() + ttlMs });
      while (map.size > maxSize) { var oldest = map.keys().next().value; map.delete(oldest); }
      return cleanIntent;
    }
    return {
      get: get, put: put,
      has: function (query) { return get(query) !== null; },
      normalizeQuery: normalizeQuery, sanitizeIntent: sanitizeIntent,
      size: function () { return map.size; },
      clear: function () { map.clear(); },
      // For tests / audit only: what is actually stored (proves no price).
      snapshot: function () {
        var out = [];
        map.forEach(function (v, k) { out.push({ key: k, intent: sanitizeIntent(v.intent), expiresAt: v.expiresAt }); });
        return out;
      }
    };
  }
  var parseCache = createParseCache({});

  /* ---------------- 4. Parallel fan-out + speak-first-verified ---------------- */
  // calls: array of functions returning promises (or bare promises).
  // verify(value, index): sync or async, true = safe to speak.
  // onFirst(value, index): called ONCE, with the first result that
  // passes verify. opts.onLater(value, index): later verified results.
  // Unverified results are NEVER passed to either callback. The
  // returned promise resolves only after ALL calls settle, with
  // { first, firstIndex, verified:[{index,value}], all:[settled...] }
  // — so the caller can await the full set while the user already
  // heard result 1. Never rejects because a provider failed.
  function speakFirstVerified(calls, verify, onFirst, opts) {
    opts = opts || {};
    var list = Array.isArray(calls) ? calls : [];
    var verifyFn = isFn(verify) ? verify : function () { return true; };
    var first = null, firstIndex = -1, firstFired = false;
    var verified = [];
    var wrapped = list.map(function (c, i) {
      var p;
      try { p = Promise.resolve(isFn(c) ? c() : c); }
      catch (e) { p = Promise.reject(e); }
      return p.then(function (value) {
        var ok = false;
        try { ok = verifyFn(value, i); } catch (e) { ok = false; }
        return Promise.resolve(ok).then(function (ok2) {
          if (ok2) {
            verified.push({ index: i, value: value });
            if (!firstFired) {
              firstFired = true; first = value; firstIndex = i;
              if (isFn(onFirst)) { try { onFirst(value, i); } catch (e) { /* callback must never break the rest */ } }
            } else if (isFn(opts.onLater)) {
              try { opts.onLater(value, i); } catch (e) {}
            }
          }
          return { index: i, value: value, verified: !!ok2 };
        });
      }).catch(function (err) { return { index: i, error: err, verified: false }; });
    });
    return Promise.allSettled(wrapped).then(function (settled) {
      var all = settled.map(function (s) { return s.status === 'fulfilled' ? s.value : { error: s.reason, verified: false }; });
      return { first: first, firstIndex: firstIndex, verified: verified, all: all };
    });
  }

  /* ---------------- 5. Prefetch details for the top 3 ---------------- */
  function normalizeProductUrl(url) {
    var u = clean(url).toLowerCase();
    u = u.replace(/^https?:\/\//, '').replace(/^www\./, '').replace(/[#?].*$/, '').replace(/\/+$/, '');
    return u;
  }
  function createDetailsCache(maxSize) {
    var max = (typeof maxSize === 'number' && maxSize > 0) ? Math.floor(maxSize) : DETAILS_CACHE_MAX;
    var map = new Map(); // normalised url -> details object, or null on failure
    return {
      get: function (url) { var k = normalizeProductUrl(url); return map.has(k) ? map.get(k) : null; },
      has: function (url) { return map.has(normalizeProductUrl(url)); },
      put: function (url, details) {
        var k = normalizeProductUrl(url);
        if (!k) return null;
        if (map.has(k)) map.delete(k);
        map.set(k, details == null ? null : details);
        while (map.size > max) { var oldest = map.keys().next().value; map.delete(oldest); }
        return map.get(k);
      },
      size: function () { return map.size; },
      clear: function () { map.clear(); },
      normalizeProductUrl: normalizeProductUrl
    };
  }
  var detailsCache = createDetailsCache(DETAILS_CACHE_MAX);
  // products: the top-3 array (only the first 3 are prefetched).
  // fetchDetails(product): injected, returns a promise of details.
  // Failures are silent (stored as null) and NEVER block speech — this
  // always resolves, never rejects. Returns { cached, fetched, failed }
  // where cached maps normalised url -> details-or-null.
  function prefetchDetails(products, fetchDetails, cache) {
    var c = cache || detailsCache;
    var top = (Array.isArray(products) ? products : []).slice(0, 3);
    if (!isFn(fetchDetails)) return Promise.resolve({ cached: {}, fetched: 0, failed: 0 });
    var jobs = top.map(function (p) {
      var url = p ? (p.url || p.link || '') : '';
      var key = normalizeProductUrl(url);
      if (!key) return Promise.resolve({ key: key, skipped: true });
      if (c.has(url)) return Promise.resolve({ key: key, cached: true });
      var pr;
      try { pr = Promise.resolve(fetchDetails(p)); } catch (e) { pr = Promise.reject(e); }
      return pr.then(function (d) { c.put(url, d == null ? null : d); return { key: key, fetched: true }; })
        .catch(function () { c.put(url, null); return { key: key, failed: true }; });
    });
    return Promise.allSettled(jobs).then(function (settled) {
      var out = { cached: {}, fetched: 0, failed: 0 };
      settled.forEach(function (s) {
        var v = s.status === 'fulfilled' ? s.value : null;
        if (!v || !v.key) return;
        if (v.fetched) out.fetched++;
        if (v.failed) out.failed++;
      });
      top.forEach(function (p) {
        var url = p ? (p.url || p.link || '') : '';
        var key = normalizeProductUrl(url);
        if (key && c.has(url)) out.cached[key] = c.get(url);
      });
      return out;
    });
  }
  // "Tell me more about number 2": 1-based index into the same top-3
  // list. Returns cached details, or null if not prefetched (yet).
  function getDetailForIndex(products, n, cache) {
    var c = cache || detailsCache;
    var list = Array.isArray(products) ? products : [];
    var i = (typeof n === 'number' ? Math.floor(n) : parseInt(n, 10)) - 1;
    if (i < 0 || i >= list.length) return null;
    var p = list[i];
    return c.get(p ? (p.url || p.link || '') : '');
  }

  /* ---------------- 6. Instant "checking" sound ---------------- */
  // Plays the existing beep path if one is present (window.BAIN_BEEPS
  // with .checking/.beep/.play — none exists in the test copy today, so
  // this is checked defensively), else a short WebAudio tone. The
  // tone is ~0.12 s, quiet, and never throws; if there is no audio at
  // all it returns { via:'none', played:false } and the caller just
  // speaks "Checking…" instead. Returns { via, played }.
  // NOTE (ai.js, build 104): a soft two-note tick already exists there
  // for a turn being taken; when the parent wires this in, prefer that
  // path by exposing it as window.BAIN_BEEPS.checking.
  function checking() {
    try {
      var b = root.BAIN_BEEPS;
      if (b) {
        var m = isFn(b.checking) ? b.checking : isFn(b.beep) ? b.beep : isFn(b.play) ? b.play : null;
        if (m) { try { m.call(b); } catch (e) {} return { via: 'BAIN_BEEPS', played: true }; }
      }
    } catch (e) { /* fall through to WebAudio */ }
    try {
      var AC = root.AudioContext || root.webkitAudioContext;
      if (!AC) return { via: 'none', played: false };
      var ctx = new AC();
      if (ctx.state === 'suspended' && isFn(ctx.resume)) { try { ctx.resume(); } catch (e) {} }
      var osc = ctx.createOscillator(), gain = ctx.createGain();
      osc.type = 'sine'; osc.frequency.value = 880;
      gain.gain.value = 0.08;
      osc.connect(gain); gain.connect(ctx.destination);
      osc.start();
      try { osc.stop(ctx.currentTime + 0.12); } catch (e) { try { osc.stop(); } catch (e2) {} }
      return { via: 'webaudio', played: true };
    } catch (e) { return { via: 'none', played: false }; }
  }
  var BARGE_IN_ALREADY_BUILT = true; // ai.js interrupt(), build 104 — do not rebuild

  /* ---------------- 7. Prompt-prefix freeze audit ---------------- */
  // Pure: compare the stable prefix across TWO calls and say which
  // dynamic part drifted. Each side may be a plain prompt string, or
  // { prompt, dynamic:{...} }. Byte-identical = same bytes (TextEncoder
  // when available, else same code units). Returns
  // { identical, stable, commonPrefixLength, firstDifferenceIndex,
  //   drifted:[dynamic keys whose value changed] }.
  // `identical` is about the prompt text; `stable` is identical AND
  // no dynamic part drifted. A drifting prefix silently kills the
  // provider prompt cache (1.7) — this audit catches it, it changes
  // no prompt.
  function toBytes(s) {
    var str = String(s == null ? '' : s);
    if (typeof TextEncoder !== 'undefined') { try { return new TextEncoder().encode(str); } catch (e) {} }
    var out = [];
    for (var i = 0; i < str.length; i++) out.push(str.charCodeAt(i) & 0xff);
    return out;
  }
  function normSide(side) {
    if (typeof side === 'string') return { prompt: side, dynamic: null };
    if (side && typeof side === 'object') {
      return { prompt: String(side.prompt != null ? side.prompt : (side.prefix != null ? side.prefix : '')), dynamic: side.dynamic || null };
    }
    return { prompt: '', dynamic: null };
  }
  function auditPrompt(first, second) {
    var a = normSide(first), b = normSide(second);
    var ba = toBytes(a.prompt), bb = toBytes(b.prompt);
    var n = Math.min(ba.length, bb.length), common = 0;
    while (common < n && ba[common] === bb[common]) common++;
    var identical = (ba.length === bb.length) && (common === ba.length);
    var drifted = [];
    if (a.dynamic || b.dynamic) {
      var keys = {};
      [a.dynamic, b.dynamic].forEach(function (d) { if (d) Object.keys(d).forEach(function (k) { keys[k] = 1; }); });
      Object.keys(keys).forEach(function (k) {
        var va = a.dynamic ? a.dynamic[k] : undefined, vb = b.dynamic ? b.dynamic[k] : undefined;
        if (JSON.stringify(va) !== JSON.stringify(vb)) drifted.push(k);
      });
    }
    return {
      identical: identical,
      stable: identical && drifted.length === 0,
      commonPrefixLength: common,
      firstDifferenceIndex: identical ? -1 : common,
      drifted: drifted
    };
  }
  // Stateful helper for the caller: freeze the first prompt seen, then
  // audit every later call against it.
  function createPromptAuditor(frozenPrefix) {
    var baseline = null;
    return {
      audit: function (prompt, dynamic) {
        var side = { prompt: prompt, dynamic: dynamic || null };
        if (baseline === null) { baseline = side; return { identical: true, stable: true, commonPrefixLength: toBytes(String(prompt == null ? '' : prompt)).length, firstDifferenceIndex: -1, drifted: [], baseline: true }; }
        return auditPrompt(baseline, side);
      },
      reset: function (prefix) { baseline = prefix == null ? null : { prompt: prefix, dynamic: null }; }
    };
  }

  /* ---------------- 8. Speculative search on partial transcripts ---------------- */
  // Pure guardrails only (1.2). A partial transcript is worth a
  // PRE-SEARCH only when it already contains BOTH a confident product
  // and a budget clause — otherwise the pre-search is wasted work.
  // NOTHING here speaks anything: a speculative result must be held
  // until confirmSpeculative() says the final transcript agrees, and
  // gateSpeculative() enforces that. If it does not agree, discard it
  // and re-run — never speak it.
  var NUMBER_WORDS = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12, fifteen: 15, twenty: 20, thirty: 30, forty: 40, fifty: 50, sixty: 60, seventy: 70, eighty: 80, ninety: 90, hundred: 100 };
  var KNOWN_PRODUCTS = { shoes: 1, trainers: 1, sneakers: 1, boots: 1, coat: 1, jacket: 1, dress: 1, jeans: 1, shirt: 1, trousers: 1, pants: 1, hat: 1, headphones: 1, earbuds: 1, phone: 1, laptop: 1, tablet: 1, tv: 1, television: 1, watch: 1, camera: 1, kettle: 1, toaster: 1, blender: 1, vacuum: 1, chair: 1, table: 1, lamp: 1, sofa: 1, bed: 1, fridge: 1, microwave: 1, coffee: 1, tea: 1, milk: 1, bread: 1, bicycle: 1, bike: 1, backpack: 1, bag: 1, sunglasses: 1, glasses: 1, perfume: 1, shampoo: 1, soap: 1, toy: 1, book: 1, shoes: 1 };
  var STOPWORDS = { the: 1, a: 1, an: 1, and: 1, for: 1, with: 1, me: 1, my: 1, i: 1, want: 1, need: 1, looking: 1, find: 1, show: 1, get: 1, please: 1, some: 1, any: 1, of: 1, to: 1, in: 1, on: 1, under: 1, below: 1, less: 1, than: 1, up: 1, max: 1, maximum: 1, at: 1, most: 1, no: 1, more: 1, cheaper: 1, dollars: 1, dollar: 1, pounds: 1, pound: 1 };
  function parseBudgetClause(text) {
    var s = String(text || '').toLowerCase();
    var m = s.match(/(?:under|below|less than|up to|at most|no more than|max(?:imum)?|cheaper than)\s*\$?\s*(\d+(?:\.\d+)?|[a-z]+)/);
    if (!m) return null;
    var raw = m[1];
    if (/^\d/.test(raw)) { var n = parseFloat(raw); return isFinite(n) && n > 0 ? n : null; }
    if (NUMBER_WORDS[raw] != null) return NUMBER_WORDS[raw];
    // "fifty dollars" is one word; "one hundred" needs two words
    var m2 = s.match(/(?:under|below|less than|up to|at most|no more than|max(?:imum)?|cheaper than)\s*\$?\s*(one|two|three|four|five)\s+hundred/);
    if (m2) return NUMBER_WORDS[m2[1]] * 100;
    return null;
  }
  function extractProduct(text, budget) {
    var s = String(text || '').toLowerCase();
    if (budget != null) s = s.replace(/(?:under|below|less than|up to|at most|no more than|max(?:imum)?|cheaper than)\s*\$?\s*(\d+(?:\.\d+)?|[a-z]+(?:\s+hundred)?)/, ' ');
    s = s.replace(/[^a-z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim();
    var words = s.split(' ').filter(function (w) { return w && !STOPWORDS[w] && !NUMBER_WORDS[w]; });
    return words.join(' ');
  }
  function assessPartialTranscript(partial, opts) {
    opts = opts || {};
    var text = clean(partial);
    var lower = text.toLowerCase();
    var result = { worthPreSearching: false, confident: false, product: null, budget: null, reason: '', speculative: true, mustConfirm: true, cancelRule: 'Discard the speculative result if the final transcript product or budget differs; re-run the search; never speak a speculative result before confirmation.' };
    if (!text) { result.reason = 'empty transcript'; return result; }
    if (/\b(um|uh|er|hmm)\b\s*$/.test(lower)) { result.reason = 'ends in filler — speaker still thinking'; return result; }
    if (/\b(not|no|don\'t|never|without)\b/.test(lower) && !/\bno more than\b/.test(lower)) { result.reason = 'contains a negation — product unclear'; return result; }
    var budget = parseBudgetClause(lower);
    if (budget == null) { result.reason = 'no budget clause yet (needs "under $X" or similar)'; return result; }
    var product = extractProduct(lower, budget);
    var words = product ? product.split(' ') : [];
    var hasKnown = words.some(function (w) { return KNOWN_PRODUCTS[w]; });
    if (!hasKnown && words.length < 3) { result.reason = 'product not confident yet (no known product word and fewer than 3 content words)'; return result; }
    if (words.length < 1) { result.reason = 'no product words yet'; return result; }
    result.worthPreSearching = true;
    result.confident = true;
    result.product = product;
    result.budget = budget;
    result.reason = hasKnown ? 'known product + budget clause' : '3+ content words + budget clause';
    return result;
  }
  // Pure: does the FINAL transcript agree with the speculative one?
  // Confirmed only when normalised product AND budget both match.
  function confirmSpeculative(speculative, finalTranscript) {
    if (!speculative || !speculative.worthPreSearching) return { confirmed: false, reason: 'nothing speculative to confirm' };
    var fin = assessPartialTranscript(finalTranscript);
    // assessPartialTranscript needs a budget clause too; the final
    // transcript has one whenever the partial did (same sentence).
    if (!fin.product || fin.budget == null) return { confirmed: false, reason: 'final transcript has no product + budget to match' };
    if (normalizeQuery(fin.product) !== normalizeQuery(speculative.product)) return { confirmed: false, reason: 'product changed: "' + speculative.product + '" -> "' + fin.product + '"' };
    if (fin.budget !== speculative.budget) return { confirmed: false, reason: 'budget changed: ' + speculative.budget + ' -> ' + fin.budget };
    return { confirmed: true, reason: 'final transcript matches the speculative product + budget' };
  }
  // The enforcement point: call speak(results) ONLY if confirmed.
  // Returns { spoken:boolean, reason } and never calls speak otherwise.
  function gateSpeculative(speculative, finalTranscript, speak, results) {
    var c = confirmSpeculative(speculative, finalTranscript);
    if (!c.confirmed) return { spoken: false, reason: c.reason };
    if (isFn(speak)) { try { speak(results); } catch (e) {} }
    return { spoken: true, reason: c.reason };
  }

  root.BAIN_STREAMSPEECH = {
    // 1
    splitSentences: splitSentences, splitComplete: splitComplete,
    streamText: streamText, streamAsync: streamAsync,
    speakShared: speakShared,
    // 2
    normalizePhrase: normalizePhrase, ttsKey: ttsKey,
    createTtsCache: createTtsCache, ttsCache: ttsCache,
    // 3
    normalizeQuery: normalizeQuery, sanitizeIntent: sanitizeIntent,
    createParseCache: createParseCache, parseCache: parseCache,
    PARSE_CACHE_TTL_MS: PARSE_CACHE_TTL_MS,
    // 4
    speakFirstVerified: speakFirstVerified,
    // 5
    normalizeProductUrl: normalizeProductUrl,
    createDetailsCache: createDetailsCache, detailsCache: detailsCache,
    prefetchDetails: prefetchDetails, getDetailForIndex: getDetailForIndex,
    // 6
    checking: checking, BARGE_IN_ALREADY_BUILT: BARGE_IN_ALREADY_BUILT,
    // 7
    auditPrompt: auditPrompt, createPromptAuditor: createPromptAuditor,
    // 8
    assessPartialTranscript: assessPartialTranscript,
    confirmSpeculative: confirmSpeculative, gateSpeculative: gateSpeculative
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = root.BAIN_STREAMSPEECH;
})(typeof window !== 'undefined' ? window : globalThis);
