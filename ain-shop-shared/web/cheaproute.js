/* AIN Shop — cheap routing (shared tree: wired into /api/ai/intent in _worker.js, ported 2026-12-03 from the test copy, commit 548eed40).
   Item 1 of the cheaper-with-best-AI list (report 2026-12-03, §1.1):
   keep the BEST model only for ranking results and ambiguous/hard
   queries. The narrow parse step goes to a small cheap model, with
   confidence escalation back to the best one. NEVER route all traffic
   to the cheapest model.

   Rules this module enforces:
   - Ranking ALWAYS uses the best model (whatever the live site already
     uses for ranking — read from the live site's config, not invented
     here). No input can change that.
   - The router is a PURE function: same query + same confidence ->
     same route, every time. No clock, no randomness, no network.
   - The router only picks WHICH model handles a step. It never changes
     a search result, a price, or a product on its own.
   - Escalation is explicit and testable: needsEscalation() says yes/no
     and WHY, from the small model's confidence and a validation check.
   - No API key, no sign-in, no network call lives in this file.
*/
(function () {
  'use strict';

  // Models already in use on the live site (see site/_worker.js DEFAULTS:
  // searchModel 'gpt-4.1' does the ranking/search; gpt-5.4-nano is the
  // small cheap model named in the research report / mission).
  var BEST_MODEL = 'gpt-4.1';
  var SMALL_MODEL = 'gpt-5.4-nano';

  // Below this confidence the small model's parse is NOT trusted: hand it up.
  var CONFIDENCE_THRESHOLD = 0.75;
  // Difficulty score at/above which a query is "hard" and goes straight
  // to the best model even before the small model is tried.
  var HARD_SCORE = 3;

  var AMBIGUOUS = ['best', 'cheapest', 'compare', 'comparison', 'vs', 'versus',
    'or', 'which', 'either', 'difference', 'recommend', 'suggest', 'better'];
  var VAGUE = ['something', 'anything', 'gift', 'idea', 'stuff', 'thing',
    'things', 'present', 'surprise'];
  var CONSTRAINTS = ['under', 'over', 'less than', 'more than', 'between',
    'size', 'colour', 'color', 'brand', 'cheap', 'budget', 'max', 'at least',
    'with', 'without', 'for a', 'for my'];

  function words(text) {
    return String(text || '').toLowerCase().replace(/[^\p{L}\p{N}\s$€£¥?.-]/gu, ' ')
      .split(/\s+/).filter(Boolean);
  }

  // Deterministic difficulty signals for one spoken request. Pure text
  // analysis only — no model call, so the router itself costs nothing.
  function difficultySignals(text) {
    var t = String(text || '').toLowerCase();
    var ws = words(t);
    var signals = [], score = 0;
    if (ws.length > 12) { score += 2; signals.push('long'); }
    if (ws.length === 0) { score += 2; signals.push('empty'); }
    var amb = AMBIGUOUS.filter(function (w) { return ws.indexOf(w) !== -1; });
    if (amb.length) { score += 2 * amb.length; signals.push('ambiguous:' + amb.join(',')); }
    var vag = VAGUE.filter(function (w) { return ws.indexOf(w) !== -1; });
    if (vag.length) { score += 2 * vag.length; signals.push('vague:' + vag.join(',')); }
    if (/\?/.test(t)) { score += 1; signals.push('question'); }
    var cons = CONSTRAINTS.filter(function (w) { return t.indexOf(w) !== -1; });
    if (cons.length >= 3) { score += 1; signals.push('many_constraints:' + cons.length); }
    if (/\b\d+\s*(to|-)\s*\d+\b/.test(t)) { score += 1; signals.push('range'); }
    return { score: score, signals: signals, words: ws.length };
  }

  // Validate one small-model parse result. Required: a non-empty product
  // (what to search for). Optional fields, when present, must be the
  // right type. Returns { valid, errors[] }.
  function validateParse(parsed) {
    var errors = [];
    if (!parsed || typeof parsed !== 'object') { errors.push('not_an_object'); return { valid: false, errors: errors }; }
    if (typeof parsed.product !== 'string' || !parsed.product.trim()) errors.push('missing_product');
    if (parsed.product && parsed.product.length > 200) errors.push('product_too_long');
    if (parsed.max_price != null && (typeof parsed.max_price !== 'number' || !(parsed.max_price > 0))) errors.push('bad_max_price');
    if (parsed.min_price != null && (typeof parsed.min_price !== 'number' || !(parsed.min_price >= 0))) errors.push('bad_min_price');
    if (parsed.max_price != null && parsed.min_price != null && parsed.min_price > parsed.max_price) errors.push('min_above_max');
    if (parsed.stores != null && !Array.isArray(parsed.stores)) errors.push('stores_not_array');
    if (parsed.language != null && (typeof parsed.language !== 'string' || !/^[a-z]{2}(-[A-Z]{2})?$/.test(parsed.language))) errors.push('bad_language');
    return { valid: errors.length === 0, errors: errors };
  }

  // Explicit, testable escalation: hand the parse up to the best model
  // when the small model is unsure OR its output fails validation.
  // parseResult: { confidence (0..1, null when unknown), parsed }.
  function needsEscalation(parseResult) {
    var reasons = [];
    var r = parseResult || {};
    var conf = r.confidence;
    if (conf == null) { reasons.push('no_confidence'); }
    else if (typeof conf !== 'number' || conf < 0 || conf > 1) { reasons.push('bad_confidence'); }
    else if (conf < CONFIDENCE_THRESHOLD) { reasons.push('low_confidence:' + conf); }
    var v = validateParse(r.parsed);
    if (!v.valid) reasons.push.apply(reasons, v.errors.map(function (e) { return 'invalid_parse:' + e; }));
    return { escalate: reasons.length > 0, reasons: reasons, confidence: conf == null ? null : conf };
  }

  // Route the narrow PARSE step. Returns { model, escalated, reason, signals }.
  // - Hard query (difficulty >= HARD_SCORE) -> best model, before trying small.
  // - Caller-supplied confidence below threshold -> best model.
  // - Otherwise -> small model.
  function routeParse(text, confidence) {
    var d = difficultySignals(text);
    if (d.score >= HARD_SCORE) {
      return { model: BEST_MODEL, escalated: true, reason: 'hard_query', signals: d.signals, score: d.score };
    }
    if (confidence != null && (typeof confidence !== 'number' || confidence < CONFIDENCE_THRESHOLD)) {
      return { model: BEST_MODEL, escalated: true, reason: 'low_confidence', signals: d.signals, score: d.score };
    }
    return { model: SMALL_MODEL, escalated: false, reason: 'clear_short', signals: d.signals, score: d.score };
  }

  // Route any pipeline step. Ranking ALWAYS goes to the best model.
  // 'parse' -> small model unless hard / low confidence.
  // 'speak' -> small model: the spoken script is built from the structured
  // ranking result, not from free model prose, so it needs no flagship.
  // Unknown step -> best model (fail safe, never silently cheap).
  function route(step, input) {
    var inp = input || {};
    if (step === 'rank') return { model: BEST_MODEL, escalated: false, reason: 'ranking_needs_best', step: step };
    if (step === 'parse') {
      var r = routeParse(inp.query, inp.confidence);
      r.step = step; return r;
    }
    if (step === 'speak') return { model: SMALL_MODEL, escalated: false, reason: 'script_from_structured_result', step: step };
    return { model: BEST_MODEL, escalated: false, reason: 'unknown_step_fail_safe', step: step };
  }

  globalThis.BAIN_CHEAPROUTE = {
    BEST_MODEL: BEST_MODEL,
    SMALL_MODEL: SMALL_MODEL,
    CONFIDENCE_THRESHOLD: CONFIDENCE_THRESHOLD,
    HARD_SCORE: HARD_SCORE,
    difficultySignals: difficultySignals,
    validateParse: validateParse,
    needsEscalation: needsEscalation,
    routeParse: routeParse,
    route: route
  };
})();
