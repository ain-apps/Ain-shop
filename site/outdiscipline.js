/* AIN Shop — output discipline (TEST COPY ONLY, not wired in).
   Item 3 of the cheaper-with-best-AI list (report 2026-12-03, §1.3–§1.4
   and §5.2): structured JSON output for parse/rank, trim tool results
   before sending them to the model, collapse parse+rank into ONE
   structured call where it fits cleanly.

   Why: output tokens cost 3–5x input tokens, so prose answers are the
   expensive part. The spoken script is generated FROM the structured
   result, not from model prose — the user hears the same words while
   the model writes far fewer tokens.

   Hard rules:
   - Schemas are fixed: the model returns JSON with exactly the fields
     the app needs. validateOutput() rejects anything missing a required
     field or with a wrong-typed field — never trust model output blindly.
   - trimToolResults() keeps ONLY the fields ranking needs (title,
     store, price, rating, reviews, stock, url) and caps the item count
     and string lengths. Full descriptions, specs and page text never
     reach the model.
   - buildCombinedCall() collapses parse+rank into one call ONLY when it
     fits cleanly (small query + few trimmed results under the char
     budget). Otherwise it says fits:false and the caller keeps the two
     separate calls — never silently truncate a search.
   - This module never caches anything (see promptcache.js) and never
     touches a price except to pass the live price through to ranking.
     No network, no storage, no API key.
*/
(function () {
  'use strict';

  // Output caps per step (tokens). Parse/rank are extraction, not
  // reasoning — they do not need room for prose or "thinking out loud".
  var MAX_TOKENS = { parse: 256, rank: 512, combined: 768 };

  // Fields the ranking step is allowed to see per product. Anything
  // else (description, specs, page text, images) is stripped.
  var KEPT_FIELDS = ['title', 'short_name', 'store', 'price', 'currency', 'rating', 'reviews', 'in_stock', 'url'];
  var MAX_ITEMS = 8;          // never send more than 8 products to rank
  var MAX_TITLE_CHARS = 120;
  var MAX_STORE_CHARS = 60;
  var MAX_URL_CHARS = 200;
  var COMBINED_CHAR_BUDGET = 8000; // query + trimmed results must fit under this

  // JSON schemas for structured output (response_format: json_schema).
  var PARSE_SCHEMA = {
    name: 'ain_parse', strict: true,
    schema: {
      type: 'object',
      properties: {
        product: { type: 'string' },
        attributes: { type: 'array', items: { type: 'string' } },
        max_price: { type: ['number', 'null'] },
        min_price: { type: ['number', 'null'] },
        stores: { type: 'array', items: { type: 'string' } },
        language: { type: 'string' }
      },
      required: ['product'],
      additionalProperties: false
    }
  };
  var RANK_SCHEMA = {
    name: 'ain_rank', strict: true,
    schema: {
      type: 'object',
      properties: {
        ranked: {
          type: 'array', items: {
            type: 'object',
            properties: {
              index: { type: 'integer' },
              reason: { type: 'string' }
            },
            required: ['index', 'reason'],
            additionalProperties: false
          }
        },
        spoken_script: { type: 'string' }
      },
      required: ['ranked'],
      additionalProperties: false
    }
  };
  var COMBINED_SCHEMA = {
    name: 'ain_parse_rank', strict: true,
    schema: {
      type: 'object',
      properties: {
        parsed: PARSE_SCHEMA.schema,
        ranked: RANK_SCHEMA.schema.properties.ranked,
        spoken_script: { type: 'string' }
      },
      required: ['parsed', 'ranked'],
      additionalProperties: false
    }
  };

  function maxTokensFor(step) {
    return MAX_TOKENS[step] != null ? MAX_TOKENS[step] : MAX_TOKENS.rank;
  }

  function clip(s, n) {
    s = String(s == null ? '' : s).replace(/\s+/g, ' ').trim();
    return s.length > n ? s.slice(0, n - 1) + '…' : s;
  }

  function asNum(v) {
    if (typeof v === 'number' && isFinite(v)) return v;
    if (typeof v === 'string') { var n = parseFloat(v.replace(/[^0-9.]/g, '')); return isFinite(n) ? n : null; }
    return null;
  }

  // Strip one product to the ranking fields only. Prices pass through
  // unchanged (they are live data for THIS call) — they are never stored.
  function trimProduct(p) {
    p = p || {};
    return {
      title: clip(p.title, MAX_TITLE_CHARS),
      short_name: clip(p.short_name || p.short || '', 70),
      store: clip(p.store, MAX_STORE_CHARS),
      price: asNum(p.price != null ? p.price : p.price_text),
      currency: typeof p.currency === 'string' ? p.currency.slice(0, 3) : 'USD',
      rating: asNum(p.rating),
      reviews: p.reviews != null ? (parseInt(String(p.reviews).replace(/[^0-9]/g, ''), 10) || null) : null,
      in_stock: p.in_stock == null ? null : !!p.in_stock,
      url: clip(p.url, MAX_URL_CHARS)
    };
  }

  // Trim a tool-result list before it reaches the model. Returns the
  // trimmed items plus how many were dropped by the cap, and a rough
  // character count (chars/4 ≈ tokens) for the fits-cleanly check.
  function trimToolResults(results, opts) {
    var o = opts || {};
    var max = o.maxItems != null ? o.maxItems : MAX_ITEMS;
    var list = Array.isArray(results) ? results : [];
    var items = list.slice(0, max).map(trimProduct);
    var json = JSON.stringify(items);
    return { items: items, dropped: Math.max(0, list.length - items.length), estChars: json.length, keptFields: KEPT_FIELDS.slice() };
  }

  function typeOk(v, type) {
    if (type === 'null') return v === null;
    if (type === 'string') return typeof v === 'string';
    if (type === 'number') return typeof v === 'number' && isFinite(v);
    if (type === 'integer') return typeof v === 'number' && Math.floor(v) === v;
    if (type === 'boolean') return typeof v === 'boolean';
    if (type === 'array') return Array.isArray(v);
    if (type === 'object') return v !== null && typeof v === 'object' && !Array.isArray(v);
    return false;
  }

  // Validate a parsed model JSON object against one of the schemas.
  // Returns { ok, errors[] }. Never throws on bad input.
  function validateOutput(obj, schemaName) {
    var errors = [];
    var schema = schemaName === 'parse' ? PARSE_SCHEMA.schema
      : schemaName === 'rank' ? RANK_SCHEMA.schema
      : schemaName === 'combined' ? COMBINED_SCHEMA.schema : null;
    if (!schema) return { ok: false, errors: ['unknown_schema:' + String(schemaName)] };
    if (!obj || typeof obj !== 'object' || Array.isArray(obj)) return { ok: false, errors: ['not_an_object'] };
    function check(o, s, path) {
      (s.required || []).forEach(function (k) {
        if (o[k] === undefined) errors.push(path + k + ':missing');
      });
      Object.keys(s.properties || {}).forEach(function (k) {
        if (o[k] === undefined) return;
        var t = s.properties[k].type;
        var types = Array.isArray(t) ? t : [t];
        if (!types.some(function (ty) { return typeOk(o[k], ty); })) errors.push(path + k + ':bad_type');
        else if (s.properties[k].type === 'object' && o[k] !== null) check(o[k], s.properties[k], path + k + '.');
        else if (s.properties[k].type === 'array' && Array.isArray(o[k]) && s.properties[k].items && s.properties[k].items.type === 'object') {
          o[k].forEach(function (it, i) { check(it, s.properties[k].items, path + k + '[' + i + '].'); });
        }
      });
      if (s.additionalProperties === false) {
        Object.keys(o).forEach(function (k) {
          if (!s.properties || !s.properties[k]) errors.push(path + k + ':unexpected_field');
        });
      }
    }
    check(obj, schema, '');
    return { ok: errors.length === 0, errors: errors };
  }

  // Collapse parse+rank into ONE structured call, only when it fits
  // cleanly: short query + trimmed results under the char budget.
  // Otherwise { fits: false, reason } — caller keeps two separate calls.
  function buildCombinedCall(query, results, opts) {
    var o = opts || {};
    var trimmed = trimToolResults(results, { maxItems: o.maxItems != null ? o.maxItems : MAX_ITEMS });
    var q = String(query || '').trim();
    if (!q) return { fits: false, reason: 'empty_query' };
    if (trimmed.items.length === 0) return { fits: false, reason: 'no_results' };
    var total = q.length + trimmed.estChars;
    if (total > COMBINED_CHAR_BUDGET) return { fits: false, reason: 'over_budget:' + total, estChars: total };
    return {
      fits: true,
      model: 'gpt-4.1', // ranking step: always the best model (see cheaproute.js)
      max_tokens: MAX_TOKENS.combined,
      response_format: { type: 'json_schema', json_schema: COMBINED_SCHEMA },
      messages: [
        { role: 'system', content: 'Parse the shopping request and rank the products. Return JSON only, matching the schema. Rank at most 3 products by best match for the request.' },
        { role: 'user', content: JSON.stringify({ query: q, results: trimmed.items }) }
      ],
      estChars: total
    };
  }

  globalThis.BAIN_OUTDISCIPLINE = {
    MAX_TOKENS: MAX_TOKENS,
    KEPT_FIELDS: KEPT_FIELDS,
    MAX_ITEMS: MAX_ITEMS,
    COMBINED_CHAR_BUDGET: COMBINED_CHAR_BUDGET,
    PARSE_SCHEMA: PARSE_SCHEMA,
    RANK_SCHEMA: RANK_SCHEMA,
    COMBINED_SCHEMA: COMBINED_SCHEMA,
    maxTokensFor: maxTokensFor,
    trimProduct: trimProduct,
    trimToolResults: trimToolResults,
    validateOutput: validateOutput,
    buildCombinedCall: buildCombinedCall
  };
})();
