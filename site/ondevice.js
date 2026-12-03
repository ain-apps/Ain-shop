/* AIN Shop — on-device help from the phone's own free model (TEST COPY ONLY, Dec 2026).
   Research report section 2.1 (cheaper-with-best-AI report, 2026-12-03):
   iOS 26+ gives an app free, offline access to Apple's on-device ~3B model
   (Foundation Models framework) — no API key, no per-token bill, nothing
   leaves the phone. iOS 27 adds a bigger on-device model on newer phones.
   Limits from the report, respected here:
     - Only iPhone 15 Pro and later (Apple Intelligence devices/regions).
     - 4,096-token session limit on iOS 26 (instructions + history + answer
       all count) — prompts here are tiny and the session is reset per search.
     - It is NOT a general chatbot and has no world knowledge (Apple's own
       docs say so). It must NEVER be the ranking step, the search step, or
       the source of product facts.
     - Per-language quality is UNVERIFIED (report open question 5): the
       model must prove itself on AIN's own golden set per language before
       any language trusts it. Until then it is a try-first path with a
       cloud fallback, never the only path.
   ALLOWED STEPS ONLY — parse a clear request into structured fields,
   extract entities/tags, summarise the top 3 results into a short spoken
   script. Everything else (ranking, search, general chat) falls back to
   the cloud path.
   NO SPEAKING VOICE HERE. This module never picks, sets, or plays a
   voice. The phone's built-in voice and on-device TTS voices are NOT
   natural enough for all 54 languages (report section 2.3 / Excluded),
   so speaking stays with the existing Realtime/phone voices in ai.js and app.js.
   HOW THE PHONE REACHES THE MODEL: a web page cannot call Foundation
   Models directly — the iOS wrapper must bridge it (a native object
   exposing async respond(prompt)). This module is the JavaScript side
   of that contract: it probes for the bridge, builds the tiny prompts,
   validates the structured answer, and falls back to the cloud path.
   The bridge does NOT exist yet and is NOT built here; the parent wires
   it in later. Until then every call below takes the cloud path.
   DEGRADES CLEANLY: when Apple Foundation Models are absent (older iOS,
   Android, desktop, no bridge yet) every function returns the cloud
   fallback — { source: 'cloud', ... } — with NO error and NO behaviour
   change for the user. Nothing here ever throws for a missing model.
   No sign-ups, no API keys, no payments, no network calls, no storage.
   Not wired into app.js / ai.js / _worker.js — the parent wires it in. */
(function (root) {
  'use strict';

  // iOS 26 session limit from the report: instructions + history + answer.
  var MAX_SESSION_TOKENS = 4096;
  var RESPONSE_RESERVE_TOKENS = 512; // room for the short structured answer
  var MAX_PROMPT_TOKENS = MAX_SESSION_TOKENS - RESPONSE_RESERVE_TOKENS;
  var CHARS_PER_TOKEN = 4; // rough estimate, enough for a safety budget
  var MAX_PROMPT_CHARS = MAX_PROMPT_TOKENS * CHARS_PER_TOKEN;
  var MAX_REQUEST_CHARS = 500; // a spoken shopping request is short
  var MAX_SUMMARY_CHARS = 600; // a short spoken script for the top 3
  var DEFAULT_TIMEOUT_MS = 5000; // on-device should answer fast; else cloud
  var MIN_CONFIDENCE = 0.5; // below this the answer is not trusted

  // The only steps the on-device model may ever do (report section 2.1).
  var ALLOWED_STEPS = ['parse', 'summarise', 'extract'];
  // Steps it must NEVER do: ranking, web search, general chat, speaking.
  var FORBIDDEN_STEPS = ['rank', 'ranking', 'search', 'chat', 'speak', 'voice', 'tts'];

  var stats = { ondeviceOk: 0, cloudFallback: 0, reasons: {} };

  function noteFallback(reason) {
    stats.cloudFallback++;
    stats.reasons[reason] = (stats.reasons[reason] || 0) + 1;
  }

  function isFn(f) { return typeof f === 'function'; }
  function clean(s, max) {
    var t = String(s == null ? '' : s).replace(/\s+/g, ' ').trim();
    return max ? t.slice(0, max) : t;
  }

  // Rough token estimate (4 chars per token). Used only to stay inside
  // the 4,096-token session limit — never for billing.
  function estimateTokens(text) {
    var t = String(text == null ? '' : text);
    if (!t) return 0;
    return Math.ceil(t.length / CHARS_PER_TOKEN);
  }

  function getEnv(env) {
    if (env && typeof env === 'object') return env;
    return root;
  }

  // --- Availability probe -------------------------------------------------
  // Available ONLY when a callable on-device responder exists:
  //   - a native bridge object the iOS wrapper exposes, with async
  //     respond(prompt) -> string (or { text, confidence }), or
  //   - a session object passed in by the caller (opts.session).
  // A bare webkit message handler does NOT count: without the responder
  // glue there is no way to get an answer back, so it is reported as
  // unavailable (reason 'native-bridge-unwired'), not as available.
  function detectAvailability(env) {
    var e = getEnv(env);
    if (e && e.AINFoundationModels && isFn(e.AINFoundationModels.respond)) {
      return { available: true, source: 'bridge', reason: 'native-bridge' };
    }
    if (e && e.webkit && e.webkit.messageHandlers &&
        e.webkit.messageHandlers.ainFoundationModels) {
      return { available: false, source: 'none', reason: 'native-bridge-unwired' };
    }
    return { available: false, source: 'none', reason: 'no-bridge' };
  }

  function isAvailable(env) {
    return detectAvailability(env).available;
  }

  // Resolve the responder: caller-supplied session first, then the bridge.
  function resolveSession(opts, env) {
    if (opts && opts.session) {
      if (isFn(opts.session.respond)) return opts.session;
      if (isFn(opts.session)) return { respond: opts.session };
      return null;
    }
    var e = getEnv(env);
    if (e && e.AINFoundationModels && isFn(e.AINFoundationModels.respond)) {
      return e.AINFoundationModels;
    }
    return null;
  }

  function timeoutMs(opts) {
    var ms = opts && opts.timeoutMs != null ? Number(opts.timeoutMs) : DEFAULT_TIMEOUT_MS;
    if (!isFinite(ms) || ms <= 0) return DEFAULT_TIMEOUT_MS;
    return Math.min(ms, 30000);
  }

  function callWithTimeout(session, prompt, ms) {
    return new Promise(function (resolve) {
      var done = false;
      var timer = setTimeout(function () {
        if (!done) { done = true; resolve({ ok: false, error: 'timeout' }); }
      }, ms);
      var p = null;
      try {
        p = session.respond(prompt);
      } catch (err) {
        clearTimeout(timer);
        resolve({ ok: false, error: 'session-threw', message: String(err && err.message || err) });
        return;
      }
      Promise.resolve(p).then(function (res) {
        if (done) return;
        done = true;
        clearTimeout(timer);
        resolve({ ok: true, value: res });
      }, function (err) {
        if (done) return;
        done = true;
        clearTimeout(timer);
        resolve({ ok: false, error: 'session-failed', message: String(err && err.message || err) });
      });
    });
  }

  // The model may answer with prose around the JSON; take the first {...}.
  function extractJson(text) {
    var s = String(text == null ? '' : text);
    var start = s.indexOf('{');
    var end = s.lastIndexOf('}');
    if (start < 0 || end <= start) return null;
    try {
      return JSON.parse(s.slice(start, end + 1));
    } catch (e) {
      return null;
    }
  }

  function cloudFallback(reason, extra) {
    noteFallback(reason);
    var out = { source: 'cloud', reason: reason, parsed: null, summary: null, result: null };
    if (extra) {
      for (var k in extra) out[k] = extra[k];
    }
    return out;
  }

  // --- Prompt builders (tiny: must fit the 4,096-token session) -----------
  function buildParsePrompt(text, language) {
    var req = clean(text, MAX_REQUEST_CHARS);
    var lang = clean(language, 10) || 'en';
    var prompt = 'Parse this shopping request into JSON only, no other text. ' +
      'Keys: product (string, the thing wanted), attributes (array of short strings, ' +
      'e.g. colour, size, material), budget (object {max: number, currency: 3-letter code} ' +
      'or null), language (string). If a field is unknown use null or []. ' +
      'Request language: ' + lang + '. Request: "' + req + '"';
    return prompt;
  }

  function buildExtractPrompt(text, language) {
    var req = clean(text, MAX_REQUEST_CHARS);
    var lang = clean(language, 10) || 'en';
    var prompt = 'Extract entities from this shopping request into JSON only, no other text. ' +
      'Keys: brands (array of strings), products (array of strings), attributes ' +
      '(array of short strings). If none, use []. ' +
      'Request language: ' + lang + '. Request: "' + req + '"';
    return prompt;
  }

  // Summarise ONLY the 3 results given — title, price, rating. Never any
  // other product, never an invented price. The cloud path re-checks the
  // prices live before anything is spoken.
  function buildSummaryPrompt(results, language) {
    var lang = clean(language, 10) || 'en';
    var list = (Array.isArray(results) ? results : []).slice(0, 3).map(function (r, i) {
      var title = clean(r && r.title, 120);
      var price = r && r.price != null ? String(r.price) : 'unknown price';
      var cur = r && r.currency ? ' ' + clean(r.currency, 3) : '';
      var rating = r && r.rating != null ? ', rating ' + String(r.rating) : '';
      return (i + 1) + '. ' + title + ' — ' + price + cur + rating;
    }).join('\n');
    var prompt = 'Summarise these 3 shopping results into one short spoken script, ' +
      'in language ' + lang + ', under 600 characters. Name each product with its ' +
      'price exactly as given. Do not add any other product and do not invent a price.\n' + list;
    return prompt;
  }

  // --- Validators ----------------------------------------------------------
  // A parsed request is trusted only if it matches this shape exactly.
  function validateParse(value) {
    var errors = [];
    if (!value || typeof value !== 'object' || Array.isArray(value)) {
      return { ok: false, errors: ['not-an-object'] };
    }
    var product = typeof value.product === 'string' ? value.product.trim() : '';
    if (!product || product.length > 120) errors.push('bad-product');
    var attributes = [];
    if (value.attributes != null) {
      if (!Array.isArray(value.attributes) || value.attributes.length > 10) {
        errors.push('bad-attributes');
      } else {
        for (var i = 0; i < value.attributes.length; i++) {
          var a = value.attributes[i];
          if (typeof a !== 'string' || !a.trim() || a.length > 60) { errors.push('bad-attributes'); break; }
          attributes.push(a.trim());
        }
      }
    }
    var budget = null;
    if (value.budget != null) {
      var b = value.budget;
      if (typeof b !== 'object' || !isFinite(Number(b.max)) || Number(b.max) <= 0 ||
          Number(b.max) > 1000000 ||
          (b.currency != null && !/^[A-Za-z]{3}$/.test(String(b.currency)))) {
        errors.push('bad-budget');
      } else {
        budget = { max: Number(b.max), currency: b.currency ? String(b.currency).toUpperCase() : null };
      }
    }
    var language = null;
    if (value.language != null) {
      if (typeof value.language !== 'string' || !/^[A-Za-z]{2,3}(-[A-Za-z]{2})?$/.test(value.language.trim())) {
        errors.push('bad-language');
      } else {
        language = value.language.trim();
      }
    }
    if (errors.length) return { ok: false, errors: errors };
    return { ok: true, value: { product: product, attributes: attributes, budget: budget, language: language } };
  }

  function validateExtract(value) {
    if (!value || typeof value !== 'object' || Array.isArray(value)) {
      return { ok: false, errors: ['not-an-object'] };
    }
    var out = {};
    var ok = true;
    ['brands', 'products', 'attributes'].forEach(function (key) {
      var v = value[key];
      if (v == null) { out[key] = []; return; }
      if (!Array.isArray(v) || v.length > 10 ||
          v.some(function (x) { return typeof x !== 'string' || !x.trim() || x.length > 60; })) {
        ok = false;
      } else {
        out[key] = v.map(function (x) { return x.trim(); });
      }
    });
    if (!ok) return { ok: false, errors: ['bad-extract'] };
    return { ok: true, value: out };
  }

  // A summary is trusted only if it is short and every price it mentions
  // matches one of the 3 results' prices — no invented prices, ever.
  function priceNumbers(results) {
    var nums = [];
    (Array.isArray(results) ? results : []).forEach(function (r) {
      var p = r && r.price != null ? Number(r.price) : NaN;
      if (isFinite(p)) nums.push(p);
    });
    return nums;
  }

  function validateSummary(text, results) {
    var errors = [];
    if (typeof text !== 'string' || !text.trim()) return { ok: false, errors: ['empty-summary'] };
    var t = text.trim();
    if (t.length > MAX_SUMMARY_CHARS) errors.push('too-long');
    var allowed = priceNumbers(results);
    var re = /\$?\s*(\d{1,3}(?:,\d{3})*(?:\.\d{1,2})?|\d+\.\d{1,2})\s*(USD|EUR|GBP|ILS)?/g;
    var m;
    while ((m = re.exec(t)) !== null) {
      // Only treat it as a price when a $ sign or a currency code is attached.
      if (m[0].indexOf('$') < 0 && !m[2]) continue;
      var n = Number(String(m[1]).replace(/,/g, ''));
      var found = allowed.some(function (p) { return Math.abs(p - n) < 0.01; });
      if (!found) errors.push('invented-price:' + m[1]);
    }
    if (errors.length) return { ok: false, errors: errors };
    return { ok: true, value: t };
  }

  // --- On-device steps (all degrade to the cloud path) ---------------------
  function confidenceOf(res) {
    if (res && typeof res === 'object' && res.confidence != null) {
      var c = Number(res.confidence);
      return isFinite(c) ? c : null;
    }
    return null;
  }

  function textOf(res) {
    if (typeof res === 'string') return res;
    if (res && typeof res === 'object' && typeof res.text === 'string') return res.text;
    return '';
  }

  async function parseOnDevice(text, opts) {
    opts = opts || {};
    if (!clean(text)) return cloudFallback('invalid-input');
    var session = resolveSession(opts);
    if (!session) return cloudFallback('ondevice-unavailable');
    var prompt = buildParsePrompt(text, opts.language);
    if (estimateTokens(prompt) > MAX_PROMPT_TOKENS) return cloudFallback('prompt-too-long');
    var called = await callWithTimeout(session, prompt, timeoutMs(opts));
    if (!called.ok) return cloudFallback('ondevice-failed', { error: called.error });
    var conf = confidenceOf(called.value);
    if (conf !== null && conf < MIN_CONFIDENCE) return cloudFallback('low-confidence', { confidence: conf });
    var parsed = extractJson(textOf(called.value));
    if (!parsed) return cloudFallback('bad-json');
    var checked = validateParse(parsed);
    if (!checked.ok) return cloudFallback('invalid-parse', { errors: checked.errors });
    stats.ondeviceOk++;
    return { source: 'ondevice', reason: null, parsed: checked.value, summary: null, result: null, confidence: conf };
  }

  async function extractOnDevice(text, opts) {
    opts = opts || {};
    if (!clean(text)) return cloudFallback('invalid-input');
    var session = resolveSession(opts);
    if (!session) return cloudFallback('ondevice-unavailable');
    var prompt = buildExtractPrompt(text, opts.language);
    if (estimateTokens(prompt) > MAX_PROMPT_TOKENS) return cloudFallback('prompt-too-long');
    var called = await callWithTimeout(session, prompt, timeoutMs(opts));
    if (!called.ok) return cloudFallback('ondevice-failed', { error: called.error });
    var conf = confidenceOf(called.value);
    if (conf !== null && conf < MIN_CONFIDENCE) return cloudFallback('low-confidence', { confidence: conf });
    var parsed = extractJson(textOf(called.value));
    if (!parsed) return cloudFallback('bad-json');
    var checked = validateExtract(parsed);
    if (!checked.ok) return cloudFallback('invalid-parse', { errors: checked.errors });
    stats.ondeviceOk++;
    return { source: 'ondevice', reason: null, parsed: null, summary: null, result: checked.value, confidence: conf };
  }

  async function summariseOnDevice(results, opts) {
    opts = opts || {};
    var list = Array.isArray(results) ? results.slice(0, 3) : [];
    if (!list.length || !list[0] || !clean(list[0].title)) return cloudFallback('invalid-input');
    var session = resolveSession(opts);
    if (!session) return cloudFallback('ondevice-unavailable');
    var prompt = buildSummaryPrompt(list, opts.language);
    if (estimateTokens(prompt) > MAX_PROMPT_TOKENS) return cloudFallback('prompt-too-long');
    var called = await callWithTimeout(session, prompt, timeoutMs(opts));
    if (!called.ok) return cloudFallback('ondevice-failed', { error: called.error });
    var conf = confidenceOf(called.value);
    if (conf !== null && conf < MIN_CONFIDENCE) return cloudFallback('low-confidence', { confidence: conf });
    var text = textOf(called.value).trim();
    var checked = validateSummary(text, list);
    if (!checked.ok) return cloudFallback('invalid-summary', { errors: checked.errors });
    stats.ondeviceOk++;
    return { source: 'ondevice', reason: null, parsed: null, summary: checked.value, result: null, confidence: conf };
  }

  // One entry point. A step outside ALLOWED_STEPS is not an error — it
  // just takes the cloud path, so a caller can never route ranking,
  // search, chat, or speaking to the on-device model by mistake.
  async function runStep(step, input, opts) {
    if (FORBIDDEN_STEPS.indexOf(step) >= 0) return cloudFallback('unsupported-step', { step: step });
    if (step === 'parse') return parseOnDevice(input, opts);
    if (step === 'extract') return extractOnDevice(input, opts);
    if (step === 'summarise') return summariseOnDevice(input, opts);
    return cloudFallback('unsupported-step', { step: String(step == null ? '' : step) });
  }

  function getStats() {
    return JSON.parse(JSON.stringify(stats));
  }

  function resetStats() {
    stats = { ondeviceOk: 0, cloudFallback: 0, reasons: {} };
  }

  root.BAIN_ONDEVICE = {
    MAX_SESSION_TOKENS: MAX_SESSION_TOKENS,
    MAX_PROMPT_TOKENS: MAX_PROMPT_TOKENS,
    MAX_PROMPT_CHARS: MAX_PROMPT_CHARS,
    MAX_SUMMARY_CHARS: MAX_SUMMARY_CHARS,
    MIN_CONFIDENCE: MIN_CONFIDENCE,
    ALLOWED_STEPS: ALLOWED_STEPS.slice(),
    FORBIDDEN_STEPS: FORBIDDEN_STEPS.slice(),
    estimateTokens: estimateTokens,
    detectAvailability: detectAvailability,
    isAvailable: isAvailable,
    buildParsePrompt: buildParsePrompt,
    buildExtractPrompt: buildExtractPrompt,
    buildSummaryPrompt: buildSummaryPrompt,
    validateParse: validateParse,
    validateExtract: validateExtract,
    validateSummary: validateSummary,
    parseOnDevice: parseOnDevice,
    extractOnDevice: extractOnDevice,
    summariseOnDevice: summariseOnDevice,
    runStep: runStep,
    getStats: getStats,
    resetStats: resetStats
  };
})(typeof window !== 'undefined' ? window : globalThis);
