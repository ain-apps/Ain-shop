/* AIN Shop — Cloudflare free allowances: Workers AI + AI Gateway (TEST COPY ONLY, Dec 2026).
   Research report section 4 (cheaper-with-best-AI report, 2026-12-03;
   Workers AI pricing verified live on Cloudflare's own pricing page that day).
   WHAT THIS MODULE IS:
     - A pricing/budget reference for Workers AI (free: 10,000 Neurons/day,
       then $0.011 per 1,000 Neurons, reset 00:00 UTC) and a pure-math
       estimator for what a call costs in Neurons and dollars.
     - AI Gateway CONFIG ONLY: builds the gateway base URL and a config
       object (exact-match cache, rate limits, retries, provider fallback).
       Changing the base URL is all it takes to put the gateway in front
       of an LLM call — the parent wires that in later.
     - Two thin call helpers (text models + Whisper transcription) that take
       an injected fetch function and caller-supplied headers. They never
       hold a credential: there is NO credential field anywhere in this
       file, nothing is stored, and the caller (the Worker, which reads its
       own secret at deploy time) supplies headers per call.
   FREE-ALLOWANCE GUARD: by default a call that would push the day's use
   over the 10,000 free Neurons is REFUSED ({ ok: false, error:
   'free-budget-exceeded' }) — paid Neurons are never spent unless the
   caller explicitly passes allowPaid: true. The free allowance is a
   daily cap, not a promise: measure real use in the gateway dashboard.
   WHAT THIS MODULE DOES NOT DO:
     - No TTS model (on-device speaking voices are left out on purpose
       — nothing here may select a speaking voice; speaking
       stays with the existing Realtime/phone voices in ai.js and app.js).
     - No semantic cache: that is a PAID AI Gateway add-on and the
       report treats third-party savings claims for it as unverified
       marketing. Only the free EXACT-MATCH cache is configured here.
     - No prices are ever cached or spoken from here; the parse-step
       exact-match cache key covers the PROMPT only, never a price.
   Prices are VENDOR-CLAIM numbers from the Dec 2026 report — re-check
   the Cloudflare pricing page before budgeting on them. Model ids marked
   verifiedId: false have not been confirmed against the Workers AI model
   list — check the model list before calling them.
   No sign-ups, no payments, no deploy, no wiring into _worker.js / ai.js /
   app.js — the parent wires it in. */
(function (root) {
  'use strict';

  var FREE_NEURONS_PER_DAY = 10000;
  var NEURON_PRICE_PER_1000 = 0.011; // dollars per 1,000 Neurons
  var WHISPER_NEURONS_PER_MIN = 41.14;
  var WHISPER_TURBO_NEURONS_PER_MIN = 46.63;
  var WHISPER_COST_PER_MIN = 0.0005; // dollars per audio minute
  var BGE_NEURONS_PER_M = 1075; // Neurons per 1M embedding tokens
  var BGE_COST_PER_M = 0.012; // dollars per 1M embedding tokens
  var CHARS_PER_TOKEN = 4;

  // Reference table for the whole free tier (report section 4). Pure
  // information — no code path here depends on it.
  var FREE_ALLOWANCES = {
    workersRequestsPerDay: 100000,
    workersAiNeuronsPerDay: 10000,
    workersStaticAssets: 'unlimited requests',
    r2: '10 GB-month, 1M Class A ops, 10M Class B ops, egress free',
    d1: '5M rows read/day, 100k written/day, 5 GB',
    kv: '100k reads/day, 1k writes/day, 1 GB',
    queues: '10,000 ops/day',
    workflows: '3,000 steps/day',
    aiGateway: 'core free; first 100k logged requests/month free'
  };

  // Prices per 1M tokens (in / out), from the report. verifiedId is false
  // where the Workers AI model id was not confirmed against the model list.
  var MODELS = {
    'llama-3.1-8b-fp8-fast': {
      kind: 'llm', modelId: '@cf/meta/llama-3.1-8b-instruct-fp8-fast',
      inPerM: 0.045, outPerM: 0.384, verifiedId: true,
      use: 'Parse/classify step: cheapest verified Workers AI text model.'
    },
    'granite-4-h-micro': {
      kind: 'llm', modelId: '@cf/ibm/granite-4.0-h-micro',
      inPerM: 0.017, outPerM: 0.112, verifiedId: false,
      use: 'Parse/classify step: cheapest per-token small model in the report.'
    },
    'qwen3-30b': {
      kind: 'llm', modelId: '@cf/qwen/qwen3-30b-a3b-fp8',
      inPerM: 0.051, outPerM: 0.335, verifiedId: false,
      use: 'Parse/classify step.'
    },
    'gemma-4-26b': {
      kind: 'llm', modelId: '@cf/google/gemma-4-26b',
      inPerM: 0.10, outPerM: 0.30, verifiedId: false,
      use: 'Parse/classify step.'
    },
    'glm-5.3-flash': {
      kind: 'llm', modelId: '@cf/zai-org/glm-5.3-flash',
      inPerM: 0.15, outPerM: 0.50, verifiedId: false,
      use: 'Parse/classify step.'
    },
    'gpt-oss-120b': {
      kind: 'llm', modelId: '@cf/openai/gpt-oss-120b',
      inPerM: 0.35, outPerM: 0.75, verifiedId: false,
      use: 'Harder parse/classify step; fallback before the flagship.'
    },
    'deepseek-v4.1-flash': {
      kind: 'llm', modelId: '@cf/deepseek-ai/deepseek-v4.1-flash',
      inPerM: 0.30, outPerM: 1.20, cachedInPerM: 0.006, verifiedId: false,
      use: 'Parse/classify step; cached input is $0.006/M in the report.'
    },
    'whisper': {
      kind: 'stt', modelId: '@cf/openai/whisper',
      costPerMin: 0.0005, neuronsPerMin: 41.14, verifiedId: true,
      use: 'Speech-to-text at the edge: ~243 audio minutes/day fit free.'
    },
    'whisper-large-v3-turbo': {
      kind: 'stt', modelId: '@cf/openai/whisper-large-v3-turbo',
      costPerMin: 0.0005, neuronsPerMin: 46.63, verifiedId: false,
      use: 'Speech-to-text at the edge, larger model.'
    },
    'bge-m3': {
      kind: 'embedding', modelId: '@cf/baai/bge-m3',
      costPerM: 0.012, neuronsPerM: 1075, verifiedId: true,
      use: 'Embeddings for the parse-step cache key / product index.'
    }
  };

  // Providers the gateway URL builder accepts. The gateway itself must
  // be created in the Cloudflare dashboard by the user — this file never
  // creates anything.
  var GATEWAY_PROVIDERS = ['openai', 'workers-ai', 'gemini', 'groq', 'deepseek', 'mistral', 'anthropic'];

  function copy(o) { return JSON.parse(JSON.stringify(o)); }

  function listModels() {
    var out = {};
    for (var k in MODELS) out[k] = copy(MODELS[k]);
    return out;
  }

  function findModel(name) {
    var want = String(name == null ? '' : name).trim();
    if (!want) return null;
    if (MODELS[want]) return { name: want, entry: MODELS[want] };
    for (var k in MODELS) {
      if (MODELS[k].modelId === want) return { name: k, entry: MODELS[k] };
    }
    return null;
  }

  function estimateTokens(text) {
    var t = String(text == null ? '' : text);
    if (!t) return 0;
    return Math.ceil(t.length / CHARS_PER_TOKEN);
  }

  function neuronsFromCost(costUSD) {
    return Math.round((Number(costUSD) / NEURON_PRICE_PER_1000) * 1000);
  }

  function round2(n) { return Math.round(n * 100) / 100; }

  // --- Pure cost math -------------------------------------------------------
  function estimateTextCost(modelName, inputTokens, outputTokens) {
    var found = findModel(modelName);
    if (!found || found.entry.kind !== 'llm') return { ok: false, error: 'unknown-model' };
    var inT = Math.max(0, Math.floor(Number(inputTokens) || 0));
    var outT = Math.max(0, Math.floor(Number(outputTokens) || 0));
    var cost = (inT / 1000000) * found.entry.inPerM + (outT / 1000000) * found.entry.outPerM;
    return {
      ok: true, model: found.name, inputTokens: inT, outputTokens: outT,
      costUSD: cost, neurons: neuronsFromCost(cost)
    };
  }

  function whisperNeuronsForMinutes(minutes, turbo) {
    var m = Math.max(0, Number(minutes) || 0);
    var perMin = turbo ? WHISPER_TURBO_NEURONS_PER_MIN : WHISPER_NEURONS_PER_MIN;
    return Math.round(m * perMin * 100) / 100;
  }

  function whisperCostForMinutes(minutes) {
    var m = Math.max(0, Number(minutes) || 0);
    return Math.round(m * WHISPER_COST_PER_MIN * 100000) / 100000;
  }

  // ~243 minutes/day: 10,000 free Neurons / 41.14 Neurons per minute.
  function whisperFreeMinutesPerDay() {
    return Math.floor(FREE_NEURONS_PER_DAY / WHISPER_NEURONS_PER_MIN);
  }

  function embeddingCostForTokens(tokens) {
    var t = Math.max(0, Math.floor(Number(tokens) || 0));
    var cost = (t / 1000000) * BGE_COST_PER_M;
    return { ok: true, tokens: t, costUSD: cost, neurons: Math.round((t / 1000000) * BGE_NEURONS_PER_M * 100) / 100 };
  }

  // How much of the day's free allowance is used? Cost applies only to
  // the part OVER 10,000 Neurons.
  function budgetCheck(neuronsUsedToday) {
    var used = Math.max(0, Math.floor(Number(neuronsUsedToday) || 0));
    var remaining = Math.max(0, FREE_NEURONS_PER_DAY - used);
    var over = Math.max(0, used - FREE_NEURONS_PER_DAY);
    return {
      used: used,
      freePerDay: FREE_NEURONS_PER_DAY,
      remaining: remaining,
      pctUsed: round2((used / FREE_NEURONS_PER_DAY) * 100),
      withinFree: used <= FREE_NEURONS_PER_DAY,
      overByNeurons: over,
      overCostUSD: Math.round((over / 1000) * NEURON_PRICE_PER_1000 * 100000) / 100000
    };
  }

  // Would this call fit inside today's free allowance?
  function fitsFreeBudget(estimatedNeurons, neuronsUsedToday) {
    var used = Math.max(0, Math.floor(Number(neuronsUsedToday) || 0));
    var est = Math.max(0, Math.floor(Number(estimatedNeurons) || 0));
    return used + est <= FREE_NEURONS_PER_DAY;
  }

  // --- AI Gateway config (no credentials anywhere) -------------------------
  function validId(s) {
    return typeof s === 'string' && /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/.test(s);
  }

  // Standard AI Gateway base URL. accountId and gatewayId are config the
  // caller supplies (from the Worker's own env at deploy time) — they are
  // identifiers, not secrets, and are never hard-coded here.
  function gatewayUrl(accountId, gatewayId, provider) {
    if (!validId(accountId)) return { ok: false, error: 'bad-account-id' };
    if (!validId(gatewayId)) return { ok: false, error: 'bad-gateway-id' };
    if (GATEWAY_PROVIDERS.indexOf(provider) < 0) return { ok: false, error: 'unknown-provider' };
    return {
      ok: true,
      url: 'https://gateway.ai.cloudflare.com/v1/' + accountId + '/' + gatewayId + '/' + provider
    };
  }

  function gatewayConfig(opts) {
    opts = opts || {};
    var u = gatewayUrl(opts.accountId, opts.gatewayId, opts.provider);
    if (!u.ok) return u;
    var ttl = opts.cacheTtlSeconds != null ? Math.floor(Number(opts.cacheTtlSeconds)) : 3600;
    if (!isFinite(ttl) || ttl < 0 || ttl > 86400) return { ok: false, error: 'bad-cache-ttl' };
    var rpm = opts.rateLimitPerMinute != null ? Math.floor(Number(opts.rateLimitPerMinute)) : 60;
    if (!isFinite(rpm) || rpm < 1 || rpm > 10000) return { ok: false, error: 'bad-rate-limit' };
    var retries = opts.maxRetries != null ? Math.floor(Number(opts.maxRetries)) : 2;
    if (!isFinite(retries) || retries < 0 || retries > 5) return { ok: false, error: 'bad-retries' };
    var fallbacks = [];
    if (opts.fallbackProvider) {
      if (GATEWAY_PROVIDERS.indexOf(opts.fallbackProvider) < 0) {
        return { ok: false, error: 'unknown-fallback-provider' };
      }
      if (opts.fallbackProvider !== opts.provider) fallbacks.push(opts.fallbackProvider);
    }
    return {
      ok: true,
      config: {
        baseUrl: u.url,
        provider: opts.provider,
        // Free core only: EXACT-MATCH cache. Semantic cache is a paid
        // add-on and is NOT configured here.
        cache: { exactMatch: true, semanticCache: false, ttlSeconds: ttl },
        rateLimit: { requestsPerMinute: rpm },
        retries: retries,
        fallbacks: fallbacks
      }
    };
  }

  // Stable key for the PARSE step's exact-match cache: the normalised
  // prompt only. Never a price, never a result.
  function cacheKeyForParse(prompt) {
    var norm = String(prompt == null ? '' : prompt).replace(/\s+/g, ' ').trim().toLowerCase();
    var hash = 5381;
    for (var i = 0; i < norm.length; i++) {
      hash = ((hash << 5) + hash + norm.charCodeAt(i)) >>> 0;
    }
    var hex = ('0000000' + hash.toString(16)).slice(-8);
    return 'parse:' + hex;
  }

  // --- Call helpers (injected fetch; caller-supplied headers) --------------
  // opts: { model, input (string) | messages, fetchFn, baseUrl, headers,
  //         budget: { neuronsUsedToday }, allowPaid (default false) }.
  // headers are passed through per call and never stored. Returns an
  // error object, never throws, for any bad input / HTTP failure.
  async function callWorkersAI(opts) {
    opts = opts || {};
    var found = findModel(opts.model);
    if (!found || found.entry.kind !== 'llm') return { ok: false, error: 'unknown-model' };
    if (typeof opts.fetchFn !== 'function') return { ok: false, error: 'no-fetch' };
    if (typeof opts.baseUrl !== 'string' || !opts.baseUrl) return { ok: false, error: 'no-base-url' };
    var messages = null;
    if (Array.isArray(opts.messages) && opts.messages.length) {
      messages = opts.messages;
    } else if (typeof opts.input === 'string' && opts.input.trim()) {
      messages = [{ role: 'user', content: opts.input }];
    } else {
      return { ok: false, error: 'no-input' };
    }
    var inTokens = estimateTokens(messages.map(function (m) { return String(m.content || ''); }).join(' '));
    var est = estimateTextCost(found.name, inTokens, 200); // 200 out: short structured answer
    if (opts.budget && typeof opts.budget.neuronsUsedToday === 'number' &&
        !opts.allowPaid && !fitsFreeBudget(est.neurons, opts.budget.neuronsUsedToday)) {
      return {
        ok: false, error: 'free-budget-exceeded',
        model: found.name, estimatedNeurons: est.neurons,
        neuronsUsedToday: opts.budget.neuronsUsedToday,
        message: 'Refused: this call would push today over the 10,000 free Neurons. Pass allowPaid: true to spend paid Neurons.'
      };
    }
    var res;
    try {
      res = await opts.fetchFn(opts.baseUrl + '/ai/run/' + found.entry.modelId, {
        method: 'POST',
        headers: opts.headers || {},
        body: JSON.stringify({ messages: messages })
      });
    } catch (err) {
      return { ok: false, error: 'fetch-failed', message: String(err && err.message || err) };
    }
    if (!res || res.ok === false) {
      return { ok: false, error: 'http-error', status: res ? res.status : null };
    }
    var data;
    try {
      data = await res.json();
    } catch (err) {
      return { ok: false, error: 'bad-json' };
    }
    var text = data && data.result && typeof data.result.response === 'string' ? data.result.response : '';
    if (!text && data && typeof data.result === 'string') text = data.result;
    if (!text) return { ok: false, error: 'empty-response' };
    return {
      ok: true, model: found.name, text: text,
      estimatedNeurons: est.neurons, estimatedCostUSD: est.costUSD
    };
  }

  // opts: { audio (Uint8Array | ArrayBuffer), minutes, fetchFn, baseUrl,
  //         headers, contentType, turbo, budget, allowPaid }.
  // Posts the raw audio bytes to Whisper. Audio is never stored.
  async function callWhisper(opts) {
    opts = opts || {};
    if (typeof opts.fetchFn !== 'function') return { ok: false, error: 'no-fetch' };
    if (typeof opts.baseUrl !== 'string' || !opts.baseUrl) return { ok: false, error: 'no-base-url' };
    var bytes = null;
    if (opts.audio instanceof Uint8Array) bytes = opts.audio;
    else if (opts.audio instanceof ArrayBuffer) bytes = new Uint8Array(opts.audio);
    else if (root.Uint8Array && opts.audio && typeof opts.audio.byteLength === 'number' && opts.audio.buffer) {
      try { bytes = new Uint8Array(opts.audio.buffer, opts.audio.byteOffset || 0, opts.audio.byteLength); } catch (e) { bytes = null; }
    }
    if (!bytes || bytes.byteLength === 0) return { ok: false, error: 'no-audio' };
    var minutes = Number(opts.minutes);
    if (!isFinite(minutes) || minutes <= 0) return { ok: false, error: 'bad-minutes' };
    var model = opts.turbo ? MODELS['whisper-large-v3-turbo'] : MODELS['whisper'];
    var estNeurons = whisperNeuronsForMinutes(minutes, !!opts.turbo);
    if (opts.budget && typeof opts.budget.neuronsUsedToday === 'number' &&
        !opts.allowPaid && !fitsFreeBudget(estNeurons, opts.budget.neuronsUsedToday)) {
      return {
        ok: false, error: 'free-budget-exceeded',
        model: opts.turbo ? 'whisper-large-v3-turbo' : 'whisper',
        estimatedNeurons: estNeurons, neuronsUsedToday: opts.budget.neuronsUsedToday,
        message: 'Refused: this transcription would push today over the 10,000 free Neurons. Pass allowPaid: true to spend paid Neurons.'
      };
    }
    var headers = {};
    if (opts.headers) {
      for (var k in opts.headers) headers[k] = opts.headers[k];
    }
    headers['Content-Type'] = opts.contentType || 'audio/webm';
    var res;
    try {
      res = await opts.fetchFn(opts.baseUrl + '/ai/run/' + model.modelId, {
        method: 'POST', headers: headers, body: bytes
      });
    } catch (err) {
      return { ok: false, error: 'fetch-failed', message: String(err && err.message || err) };
    }
    if (!res || res.ok === false) {
      return { ok: false, error: 'http-error', status: res ? res.status : null };
    }
    var data;
    try {
      data = await res.json();
    } catch (err) {
      return { ok: false, error: 'bad-json' };
    }
    var text = data && data.result && typeof data.result.text === 'string' ? data.result.text : '';
    if (!text && data && typeof data.result === 'string') text = data.result;
    if (!text) return { ok: false, error: 'empty-response' };
    return {
      ok: true, model: opts.turbo ? 'whisper-large-v3-turbo' : 'whisper',
      text: text, estimatedNeurons: estNeurons,
      estimatedCostUSD: whisperCostForMinutes(minutes)
    };
  }

  function getFreeAllowances() { return copy(FREE_ALLOWANCES); }

  root.BAIN_CFAI = {
    FREE_NEURONS_PER_DAY: FREE_NEURONS_PER_DAY,
    NEURON_PRICE_PER_1000: NEURON_PRICE_PER_1000,
    WHISPER_NEURONS_PER_MIN: WHISPER_NEURONS_PER_MIN,
    WHISPER_TURBO_NEURONS_PER_MIN: WHISPER_TURBO_NEURONS_PER_MIN,
    WHISPER_COST_PER_MIN: WHISPER_COST_PER_MIN,
    BGE_NEURONS_PER_M: BGE_NEURONS_PER_M,
    BGE_COST_PER_M: BGE_COST_PER_M,
    GATEWAY_PROVIDERS: GATEWAY_PROVIDERS.slice(),
    getFreeAllowances: getFreeAllowances,
    listModels: listModels,
    estimateTokens: estimateTokens,
    estimateTextCost: estimateTextCost,
    whisperNeuronsForMinutes: whisperNeuronsForMinutes,
    whisperCostForMinutes: whisperCostForMinutes,
    whisperFreeMinutesPerDay: whisperFreeMinutesPerDay,
    embeddingCostForTokens: embeddingCostForTokens,
    budgetCheck: budgetCheck,
    fitsFreeBudget: fitsFreeBudget,
    gatewayUrl: gatewayUrl,
    gatewayConfig: gatewayConfig,
    cacheKeyForParse: cacheKeyForParse,
    callWorkersAI: callWorkersAI,
    callWhisper: callWhisper
  };
})(typeof window !== 'undefined' ? window : globalThis);
