/* AIN Shop — pre-compute top queries overnight at Batch prices, OFFLINE ONLY
   (TEST COPY ONLY, 2026-12-03). Research report:
   ain-shop-cheaper-best-ai-20261203-0410, sections 1.5 and 5.3.
   Batch / Flex cost 50% of standard rates, but Batch returns within 24h
   and Flex within minutes — so they can NEVER answer a live voice search.
   They are for offline work only: nightly pre-computation of the most
   popular queries, storing the ranked top 3 and the spoken script.

   OFFLINE-ONLY BY CONSTRUCTION (the safety rule, enforced by design):
     - This module has NO live path: no fetch, no API key, no user id, no
       session, no speak function, no live-search function. It cannot call
       anything and cannot answer anyone.
     - runForLiveUser() always refuses, whatever it is given.
     - assertOffline() refuses any context that carries a userId, a live
       flag, or a session id.
     - It only builds things from a QUERY LIST: dedupe + rank logged
       queries, build Batch request objects, and build answer packs.
     - Answer packs NEVER contain a price: buildAnswerPack() strips price
       fields from results and REFUSES a spoken script that contains a
       dollar amount. Prices are re-validated live, at speak time, by the
       live path (report 3.3 / 5.3) — a stale price read aloud to a blind
       shopper is worse than a slow correct one. validatePack() proves a
       pack holds no price, and packNeedsRevalidation() always says the
       prices need a live re-check before speaking.
     - Packs expire after 24 hours by default (isPackFresh).

   No sign-ups, no API keys, no payments, no network calls. Pure functions.
   UMD IIFE, window.BAIN_BATCHPREP, like site/streamspeech.js. Not wired
   in yet — the parent wires the nightly job (Queues / Workflows + R2/D1)
   around it. Nothing here runs on its own and nothing here is live. */
(function (root) {
  'use strict';

  function isFn(f) { return typeof f === 'function'; }
  function isNum(n) { return typeof n === 'number' && isFinite(n); }
  function clean(s, max) {
    var t = String(s == null ? '' : s).replace(/\s+/g, ' ').trim();
    return max ? t.slice(0, max) : t;
  }

  var TOP_QUERIES_DEFAULT = 100; // report 5.3: pre-compute the top ~100-500
  var TOP_QUERIES_MAX = 500;
  var PACK_TTL_MS = 24 * 60 * 60 * 1000; // packs expire after 24 hours
  var BATCH_DISCOUNT = 0.5; // Batch / Flex = 50% of standard rates (report 1.5)
  var OFFLINE_REFUSAL = 'batchprep is offline-only: it builds pre-computed answer packs from a query list. It never answers a live user request.';

  /* ---------------- query list: anonymise, dedupe, rank ---------------- */
  // Normalise so "Red Shoes", "red  shoes " and "red shoes" count once.
  function normalizeQuery(query) {
    return String(query == null ? '' : query).toLowerCase()
      .replace(/\s+/g, ' ').replace(/\s+([.,!?;:])/g, '$1').trim();
  }
  // Strip anything that could identify the person who asked: email
  // addresses, phone-like digit runs, and links. The nightly job logs
  // queries anonymised — it never needs to know who asked.
  function anonymizeQuery(query) {
    var s = String(query == null ? '' : query);
    s = s.replace(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, '[email]');
    s = s.replace(/https?:\/\/\S+/g, '[link]');
    s = s.replace(/\+?[\d][\d\s().-]{6,}\d/g, '[phone]');
    return clean(s, 200);
  }
  // Unique queries, first occurrence kept, in order. Returns the
  // anonymised normalised form — that is the build input.
  function dedupeQueries(list) {
    var seen = {}, out = [];
    (Array.isArray(list) ? list : []).forEach(function (q) {
      var n = normalizeQuery(anonymizeQuery(q));
      if (!n || seen[n]) return;
      seen[n] = 1;
      out.push(n);
    });
    return out;
  }
  // Rank logged queries by how often they were asked. `logged` is an
  // array of query strings, or of { query, count }. Returns
  // [{ query, count }] most-asked first (ties: alphabetical, so the
  // nightly job is deterministic). Counts anonymised normalised queries.
  function rankQueries(logged) {
    var counts = {};
    (Array.isArray(logged) ? logged : []).forEach(function (item) {
      var q, c = 1;
      if (typeof item === 'string') q = item;
      else if (item && typeof item === 'object') { q = item.query; if (isNum(item.count) && item.count > 0) c = Math.floor(item.count); }
      else return;
      var n = normalizeQuery(anonymizeQuery(q));
      if (!n) return;
      counts[n] = (counts[n] || 0) + c;
    });
    return Object.keys(counts).map(function (k) { return { query: k, count: counts[k] }; })
      .sort(function (a, b) { return (b.count - a.count) || (a.query < b.query ? -1 : a.query > b.query ? 1 : 0); });
  }
  // The top N queries to pre-compute. n defaults to 100 and is clamped
  // to 1..500 (report 5.3: top ~100-500).
  function topQueries(logged, n) {
    var count = isNum(n) ? Math.floor(n) : TOP_QUERIES_DEFAULT;
    count = Math.max(1, Math.min(TOP_QUERIES_MAX, count));
    return rankQueries(logged).slice(0, count);
  }

  /* ---------------- Batch request objects (data only, never sent) ---------------- */
  function hashQuery(normalized) {
    var h = 5381, i;
    for (i = 0; i < normalized.length; i++) h = ((h << 5) + h + normalized.charCodeAt(i)) >>> 0;
    return h.toString(16);
  }
  // Build ONE Batch API request object for one query. `model` is required
  // and is chosen by the caller (the flagship — the cached answer must be
  // the flagship's own answer, not a cheaper model's, report 5.3). No API
  // key is ever held or included: the caller submits the batch file
  // through its own authenticated channel. Returns the request object, or
  // throws when model/query is missing (a batch file with no model would
  // be silently wrong — fail loudly instead).
  // Shape: OpenAI Batch API — { custom_id, method, url, body }.
  function buildBatchRequest(query, model, index) {
    var q = clean(anonymizeQuery(query), 200);
    if (!q) throw new Error('batchprep: query is required');
    if (!clean(model, 120)) throw new Error('batchprep: model is required — the caller chooses the flagship; no default is baked in');
    var id = 'ain-batch-' + (isNum(index) ? Math.floor(index) + '-' : '') + hashQuery(normalizeQuery(q));
    return {
      custom_id: id,
      method: 'POST',
      url: '/v1/chat/completions',
      body: {
        model: clean(model, 120),
        temperature: 0,
        max_tokens: 600,
        response_format: { type: 'json_object' },
        messages: [
          { role: 'system', content: 'You are AIN Shop, a voice shopping assistant. Return JSON only: {"top3":[{"title":"...","store":"...","url":"..."}],"script":"..."} — the top 3 products for the request and one short spoken script. Do NOT include prices in the script; prices are checked live later.' },
          { role: 'user', content: q }
        ]
      },
      offline: true,
      live: false
    };
  }
  // Build the whole batch file (an array of request objects) for a query
  // list. Pure data — nothing is sent anywhere.
  function buildBatchFile(queries, model) {
    var list = dedupeQueries(queries);
    return list.map(function (q, i) { return buildBatchRequest(q, model, i); });
  }
  // Batch / Flex pricing: 50% of the standard rate (report 1.5).
  // Pure arithmetic on a standard cost in cents; null on bad input.
  function batchCostCents(standardCents) {
    if (!isNum(standardCents) || standardCents < 0) return null;
    return Math.round(standardCents * BATCH_DISCOUNT);
  }
  function batchSavingCents(standardCents) {
    var b = batchCostCents(standardCents);
    return b == null ? null : Math.round(standardCents - b);
  }

  /* ---------------- answer packs (never a price) ---------------- */
  // Keep only title/store/url per result. Price, prices, amount, cost
  // and any other money field is DROPPED — a pack must never carry a
  // price that could be read aloud stale.
  function sanitizeTop3(results) {
    var list = Array.isArray(results) ? results : [];
    var out = [];
    for (var i = 0; i < list.length && out.length < 3; i++) {
      var r = list[i];
      if (!r || typeof r !== 'object') continue;
      var title = clean(r.title, 140), store = clean(r.store, 80), url = clean(r.url || r.link, 300);
      if (!title || !store || !url) continue;
      out.push({ title: title, store: store, url: url });
    }
    return out;
  }
  function scriptHasPrice(script) {
    return /\$\s?\d/.test(String(script || '')) || /\b\d+\s?(dollars|pounds|euros)\b/i.test(String(script || ''));
  }
  // Build one answer pack from a Batch result. Returns
  // { ok:true, pack } or { ok:false, error }. A script that contains a
  // dollar amount is REFUSED (the price would be baked in and spoken
  // stale); a result with prices has them stripped. The pack records
  // prices:'must-revalidate-live' and priceCheckedAt:null so any reader
  // knows no price in it is speakable.
  function buildAnswerPack(query, result, opts) {
    opts = opts || {};
    var q = clean(anonymizeQuery(query), 200);
    if (!q) return { ok: false, error: 'query is required' };
    var r = result || {};
    var top3 = sanitizeTop3(r.top3 || r.results || r.products);
    if (!top3.length) return { ok: false, error: 'no usable top-3 results (need title + store + url)' };
    var script = clean(r.script, 600);
    if (!script) return { ok: false, error: 'script is required' };
    if (scriptHasPrice(script)) return { ok: false, error: 'script contains a price — prices are re-validated live, never baked into a pack' };
    var now = isNum(opts.now) ? opts.now : Date.now();
    var ttl = isNum(opts.ttlMs) && opts.ttlMs > 0 ? opts.ttlMs : PACK_TTL_MS;
    return {
      ok: true,
      pack: {
        query: q,
        normalized: normalizeQuery(q),
        top3: top3,
        script: script,
        generatedAt: now,
        expiresAt: now + ttl,
        prices: 'must-revalidate-live',
        priceCheckedAt: null,
        batch: true,
        live: false
      }
    };
  }
  // Deep price scan of a pack: fails on any 'price' key, or on a 'prices'
  // key holding anything but the 'must-revalidate-live' sentinel, or on
  // a script containing a dollar amount. Returns { ok, errors:[] }.
  function validatePack(pack, nowMs) {
    var errors = [];
    var now = isNum(nowMs) ? nowMs : Date.now();
    if (!pack || typeof pack !== 'object') return { ok: false, errors: ['pack is missing'] };
    if (!clean(pack.query)) errors.push('query is missing');
    if (!Array.isArray(pack.top3) || pack.top3.length < 1 || pack.top3.length > 3) errors.push('top3 must have 1-3 items');
    else pack.top3.forEach(function (item, i) {
      if (!item || !clean(item.title) || !clean(item.store) || !clean(item.url)) errors.push('top3[' + i + '] needs title + store + url');
    });
    if (!clean(pack.script)) errors.push('script is missing');
    else if (scriptHasPrice(pack.script)) errors.push('script contains a price');
    if (pack.prices !== 'must-revalidate-live') errors.push('prices must be "must-revalidate-live"');
    if (pack.priceCheckedAt !== null && pack.priceCheckedAt !== undefined) errors.push('priceCheckedAt must be null (no price was checked into this pack)');
    if (pack.live === true) errors.push('pack is marked live — packs are offline-only');
    if (!isNum(pack.generatedAt) || !isNum(pack.expiresAt)) errors.push('generatedAt / expiresAt are missing');
    else if (now >= pack.expiresAt) errors.push('pack is expired');
    // Any stray price key anywhere in the pack, however nested.
    (function walk(v) {
      if (!v || typeof v !== 'object') return;
      Object.keys(v).forEach(function (k) {
        if (k === 'price' || k === 'amount' || k === 'cost') errors.push('pack contains a "' + k + '" field');
        else walk(v[k]);
      });
    })(pack);
    return { ok: errors.length === 0, errors: errors };
  }
  // Freshness: generated and not yet expired.
  function isPackFresh(pack, nowMs) {
    var now = isNum(nowMs) ? nowMs : Date.now();
    return !!(pack && isNum(pack.generatedAt) && isNum(pack.expiresAt) && now >= pack.generatedAt && now < pack.expiresAt);
  }
  // Prices ALWAYS need a live re-check before speaking, however fresh
  // the pack is. This is not a flaw in the pack — it is the rule.
  function packNeedsRevalidation(pack) {
    return { prices: true, reason: 'Prices are never stored in a pack — re-validate the top 3 live before speaking.' };
  }
  // Build-time coverage lookup: which pack covers this query, if any.
  // Pure lookup for the nightly build to measure coverage; it returns a
  // pack object, never speaks, never fetches, never serves a live user.
  function findPack(packs, query) {
    var n = normalizeQuery(anonymizeQuery(query));
    if (!n) return null;
    var list = Array.isArray(packs) ? packs : [];
    for (var i = 0; i < list.length; i++) {
      var p = list[i];
      if (p && normalizeQuery(p.normalized || p.query) === n) return p;
    }
    return null;
  }

  /* ---------------- the live refusal (no live path exists) ---------------- */
  // Any attempt to use this module for a live user request is refused.
  // There is no parameter that turns it live: no flag, no callback, no
  // session is accepted. Returns { ok:false, error } — it never throws,
  // never calls anything, and never returns an answer.
  function runForLiveUser(input) {
    void input;
    return { ok: false, live: false, error: OFFLINE_REFUSAL };
  }
  // Refuse any context that looks live: a user id, a live flag, or a
  // session id. The nightly job passes {} (or nothing) — anything else
  // is a live request wearing an offline coat.
  function assertOffline(ctx) {
    if (!ctx || typeof ctx !== 'object') return { ok: true };
    if (ctx.userId != null || ctx.user_id != null) return { ok: false, error: 'live context refused: a user id was supplied — ' + OFFLINE_REFUSAL };
    if (ctx.live === true || ctx.isLive === true) return { ok: false, error: 'live context refused: live flag is set — ' + OFFLINE_REFUSAL };
    if (ctx.sessionId != null || ctx.session_id != null) return { ok: false, error: 'live context refused: a session id was supplied — ' + OFFLINE_REFUSAL };
    return { ok: true };
  }

  root.BAIN_BATCHPREP = {
    normalizeQuery: normalizeQuery, anonymizeQuery: anonymizeQuery,
    dedupeQueries: dedupeQueries, rankQueries: rankQueries, topQueries: topQueries,
    buildBatchRequest: buildBatchRequest, buildBatchFile: buildBatchFile,
    batchCostCents: batchCostCents, batchSavingCents: batchSavingCents,
    sanitizeTop3: sanitizeTop3, buildAnswerPack: buildAnswerPack,
    validatePack: validatePack, isPackFresh: isPackFresh,
    packNeedsRevalidation: packNeedsRevalidation, findPack: findPack,
    runForLiveUser: runForLiveUser, assertOffline: assertOffline,
    TOP_QUERIES_DEFAULT: TOP_QUERIES_DEFAULT, TOP_QUERIES_MAX: TOP_QUERIES_MAX,
    PACK_TTL_MS: PACK_TTL_MS, BATCH_DISCOUNT: BATCH_DISCOUNT,
    OFFLINE_REFUSAL: OFFLINE_REFUSAL
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = root.BAIN_BATCHPREP;
})(typeof window !== 'undefined' ? window : globalThis);
