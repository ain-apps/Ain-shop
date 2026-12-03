/* AIN Shop — prompt caching (TEST COPY ONLY, not wired in).
   Item 2 of the cheaper-with-best-AI list (report 2026-12-03, §1.2):
   cache the STABLE system prompt so repeat calls cost less.
   The stable part (system prompt, tool definitions, few-shot examples,
   format instructions) goes FIRST in every request; the variable part
   (the user's query, search results) goes LAST and is never cached.

   Hard rules this module enforces:
   - 30-minute TTL tier only. No 12-hour tier (the report: cache writes
     on newer models cost extra, and a prefix written but never re-read
     is a net loss). Per-search results are NEVER cached.
   - NEVER cache a price, a stock level, or user data. put() refuses any
     entry whose kind is not on the allowlist, and refuses content that
     contains a literal price. The cache key is computed from the stable
     content only — user text can never enter a key.
   - Pure in-memory store with an injectable clock (pass `now` in tests),
     so expiry is testable without waiting. No network, no storage API,
     no API key.
*/
(function () {
  'use strict';

  var TTL_MS = 30 * 60 * 1000; // 30 minutes — the only tier we pay for.

  // Only these stable, price-free, user-free kinds may be cached.
  var CACHEABLE_KINDS = ['system_prompt', 'tool_definitions', 'few_shot_examples', 'format_instructions'];
  // Explicitly forbidden — even if a caller asks, these are refused.
  var FORBIDDEN_KINDS = ['search_results', 'user_query', 'price', 'stock', 'user_data', 'purchase_history', 'location'];

  function isCacheable(kind) {
    return CACHEABLE_KINDS.indexOf(kind) !== -1;
  }

  // A literal price in the content (e.g. "$49.99", "price: 12.50") means
  // this is live data, not a stable prompt — never cache it.
  function containsPriceData(content) {
    var s = String(content || '');
    return /\$\s*\d+\.\d{2}/.test(s) || /\bprice\s*[:=]\s*\$?\d/i.test(s) || /\bin_stock\s*[:=]/i.test(s);
  }

  // Small deterministic hash (FNV-1a) of the stable content only.
  // Same stable content -> same key, every time, on any device.
  function stableKey(content) {
    var s = String(content || ''), h = 0x811c9dc5;
    for (var i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = (h * 0x01000193) >>> 0; }
    return 'pc-' + h.toString(16);
  }

  // Split one request into the cached stable head and the variable tail.
  // The key covers the stable head ONLY; the variable tail is never part
  // of it, so two different shoppers never share (or poison) a cache key.
  function splitRequest(stable, variable) {
    var head = String(stable || '');
    return {
      cachedPrefix: head,
      variableTail: String(variable || ''),
      cacheKey: stableKey(head),
      ttlMs: TTL_MS,
      // Order matters for the provider cache: stable first, variable last.
      messages: [
        { role: 'system', content: head },
        { role: 'user', content: String(variable || '') }
      ]
    };
  }

  // In-memory cache. Entries expire TTL_MS after they were written.
  // `now` is injectable so tests can prove expiry without waiting.
  function createCache() {
    var entries = {};
    function put(kind, content, now) {
      if (!isCacheable(kind)) return { ok: false, reason: 'kind_not_cacheable:' + String(kind) };
      if (FORBIDDEN_KINDS.indexOf(kind) !== -1) return { ok: false, reason: 'kind_forbidden:' + String(kind) };
      if (containsPriceData(content)) return { ok: false, reason: 'contains_price_data' };
      var key = stableKey(content);
      entries[key] = { kind: kind, content: String(content), key: key, createdAt: now == null ? Date.now() : now };
      return { ok: true, key: key, ttlMs: TTL_MS };
    }
    function get(key, now) {
      var e = entries[key];
      if (!e) return null;
      var t = now == null ? Date.now() : now;
      if (t - e.createdAt > TTL_MS) { delete entries[key]; return null; } // expired
      return e;
    }
    function isFresh(key, now) { return get(key, now) !== null; }
    function size() { return Object.keys(entries).length; }
    function clear() { entries = {}; }
    return { put: put, get: get, isFresh: isFresh, size: size, clear: clear };
  }

  globalThis.BAIN_PROMPTCACHE = {
    TTL_MS: TTL_MS,
    CACHEABLE_KINDS: CACHEABLE_KINDS,
    FORBIDDEN_KINDS: FORBIDDEN_KINDS,
    isCacheable: isCacheable,
    containsPriceData: containsPriceData,
    stableKey: stableKey,
    splitRequest: splitRequest,
    createCache: createCache
  };
})();
