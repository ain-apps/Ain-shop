// Cloudflare free allowances (Workers AI + AI Gateway) — tests for site/cfai.js.
// The rule: pricing/budget math is pure; the gateway part is config only
// (no credentials anywhere); calls go through an injected fetch and are
// REFUSED when they would push the day over the 10,000 free Neurons,
// unless the caller explicitly passes allowPaid: true. No TTS model,
// no speaking voice, no semantic cache (paid add-on).
// No real network: fetch is always a stub. Run: node tests/test-cfai.mjs
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const dir = path.dirname(fileURLToPath(import.meta.url));
const src = fs.readFileSync(path.join(dir, '..', 'site', 'cfai.js'), 'utf8');
eval(src);
const C = globalThis.BAIN_CFAI;

let checks = 0, fails = 0;
function check(name, cond, extra) {
  checks++;
  if (!cond) { fails++; console.log('FAIL:', name, extra === undefined ? '' : JSON.stringify(extra)); }
}

check('module exposes BAIN_CFAI', !!C);
check('FREE_NEURONS_PER_DAY is 10000', C.FREE_NEURONS_PER_DAY === 10000, C.FREE_NEURONS_PER_DAY);
check('NEURON_PRICE_PER_1000 is $0.011', C.NEURON_PRICE_PER_1000 === 0.011, C.NEURON_PRICE_PER_1000);
check('WHISPER_NEURONS_PER_MIN is 41.14', C.WHISPER_NEURONS_PER_MIN === 41.14, C.WHISPER_NEURONS_PER_MIN);
check('WHISPER_COST_PER_MIN is $0.0005', C.WHISPER_COST_PER_MIN === 0.0005, C.WHISPER_COST_PER_MIN);

// ---------- free allowances table ----------
const allow = C.getFreeAllowances();
check('Workers free requests/day is 100000', allow.workersRequestsPerDay === 100000, allow);
check('Workers AI free Neurons/day is 10000', allow.workersAiNeuronsPerDay === 10000, allow);
check('AI Gateway core is free', typeof allow.aiGateway === 'string' && /free/i.test(allow.aiGateway), allow);

// ---------- model table ----------
const models = C.listModels();
check('model table has 10 models', Object.keys(models).length === 10, Object.keys(models).length);
const kinds = {};
Object.values(models).forEach((m) => { kinds[m.kind] = (kinds[m.kind] || 0) + 1; });
check('kinds are 7 llm, 2 stt, 1 embedding (no TTS kind)',
  kinds['llm'] === 7 && kinds['stt'] === 2 && kinds['embedding'] === 1 && !kinds['tts'], kinds);
check('Llama 3.1 8B fp8-fast is $0.045/$0.384 per M',
  models['llama-3.1-8b-fp8-fast'].inPerM === 0.045 && models['llama-3.1-8b-fp8-fast'].outPerM === 0.384, models['llama-3.1-8b-fp8-fast']);
check('Granite 4 H Micro is $0.017/$0.112 per M',
  models['granite-4-h-micro'].inPerM === 0.017 && models['granite-4-h-micro'].outPerM === 0.112, models['granite-4-h-micro']);
check('DeepSeek V4.1 Flash is $0.30/$1.20, cached $0.006',
  models['deepseek-v4.1-flash'].inPerM === 0.30 && models['deepseek-v4.1-flash'].outPerM === 1.20 && models['deepseek-v4.1-flash'].cachedInPerM === 0.006, models['deepseek-v4.1-flash']);
check('Whisper is $0.0005/min, 41.14 Neurons/min',
  models['whisper'].costPerMin === 0.0005 && models['whisper'].neuronsPerMin === 41.14, models['whisper']);
check('BGE-M3 is $0.012/M, 1075 Neurons/M',
  models['bge-m3'].costPerM === 0.012 && models['bge-m3'].neuronsPerM === 1075, models['bge-m3']);
check('no model is a TTS / speaking model',
  !Object.values(models).some((m) => /tts|melo|speak|voice/i.test(m.kind + ' ' + m.modelId)), models);
const first = C.listModels();
first['llama-3.1-8b-fp8-fast'].inPerM = 999;
check('mutating a returned copy does not change the table',
  C.listModels()['llama-3.1-8b-fp8-fast'].inPerM === 0.045, C.listModels()['llama-3.1-8b-fp8-fast']);

// ---------- pure cost math ----------
const llamaCost = C.estimateTextCost('llama-3.1-8b-fp8-fast', 1000000, 0);
check('1M in / 0 out on Llama costs $0.045', llamaCost.ok === true && llamaCost.costUSD === 0.045, llamaCost);
check('1M in / 0 out on Llama is ~4091 Neurons', llamaCost.neurons === 4091, llamaCost);
const graniteCost = C.estimateTextCost('granite-4-h-micro', 1000000, 1000000);
check('1M in + 1M out on Granite costs $0.129',
  graniteCost.ok === true && Math.abs(graniteCost.costUSD - 0.129) < 1e-9, graniteCost);
check('unknown model estimate fails cleanly', C.estimateTextCost('not-a-model', 100, 100).ok === false);
check('Whisper model id is not a text model', C.estimateTextCost('whisper', 100, 100).ok === false);
check('Whisper 10 min costs $0.005', C.whisperCostForMinutes(10) === 0.005, C.whisperCostForMinutes(10));
check('Whisper 10 min is 411.4 Neurons', C.whisperNeuronsForMinutes(10) === 411.4, C.whisperNeuronsForMinutes(10));
check('Whisper turbo 10 min is 466.3 Neurons', C.whisperNeuronsForMinutes(10, true) === 466.3, C.whisperNeuronsForMinutes(10, true));
check('~243 Whisper minutes fit free per day', C.whisperFreeMinutesPerDay() === 243, C.whisperFreeMinutesPerDay());
check('243 Whisper minutes stay inside 10000 Neurons', C.whisperNeuronsForMinutes(243) <= 10000, C.whisperNeuronsForMinutes(243));
check('244 Whisper minutes exceed 10000 Neurons', C.whisperNeuronsForMinutes(244) > 10000, C.whisperNeuronsForMinutes(244));
const emb = C.embeddingCostForTokens(1000000);
check('1M embedding tokens cost $0.012', emb.ok === true && emb.costUSD === 0.012, emb);
check('1M embedding tokens are 1075 Neurons', emb.neurons === 1075, emb);
check('estimateTokens: 8 chars is 2', C.estimateTokens('12345678') === 2);

// ---------- budget ----------
const b0 = C.budgetCheck(0);
check('budget 0 used: within free, 10000 remaining',
  b0.withinFree === true && b0.remaining === 10000 && b0.pctUsed === 0, b0);
const bFull = C.budgetCheck(10000);
check('budget exactly 10000 used: still within free', bFull.withinFree === true && bFull.remaining === 0, bFull);
const bOver = C.budgetCheck(11000);
check('budget 11000 used: over by 1000, cost $0.011',
  bOver.withinFree === false && bOver.overByNeurons === 1000 && bOver.overCostUSD === 0.011, bOver);
check('budgetCheck never charges inside the free allowance', C.budgetCheck(9999).overCostUSD === 0);
check('fitsFreeBudget: 9999 used + 1 fits', C.fitsFreeBudget(1, 9999) === true);
check('fitsFreeBudget: 9999 used + 2 does not fit', C.fitsFreeBudget(2, 9999) === false);

// ---------- AI Gateway URL + config ----------
const url = C.gatewayUrl('acct123', 'gw1', 'openai');
check('gateway URL is the standard Cloudflare shape',
  url.ok === true && url.url === 'https://gateway.ai.cloudflare.com/v1/acct123/gw1/openai', url);
check('gateway URL accepts workers-ai', C.gatewayUrl('acct123', 'gw1', 'workers-ai').ok === true);
check('gateway URL rejects an unknown provider', C.gatewayUrl('acct123', 'gw1', 'nope').ok === false);
check('gateway URL rejects an account id with a slash', C.gatewayUrl('acct/123', 'gw1', 'openai').ok === false);
check('gateway URL rejects an empty gateway id', C.gatewayUrl('acct123', '', 'openai').ok === false);
const cfg = C.gatewayConfig({ accountId: 'acct123', gatewayId: 'gw1', provider: 'openai' });
check('gateway config builds with defaults',
  cfg.ok === true && cfg.config.cache.ttlSeconds === 3600 && cfg.config.rateLimit.requestsPerMinute === 60 && cfg.config.retries === 2, cfg);
check('gateway config enables exact-match cache only',
  cfg.config.cache.exactMatch === true && cfg.config.cache.semanticCache === false, cfg.config.cache);
check('gateway config defaults to no fallbacks', JSON.stringify(cfg.config.fallbacks) === '[]', cfg.config);
const cfgFb = C.gatewayConfig({ accountId: 'acct123', gatewayId: 'gw1', provider: 'openai', fallbackProvider: 'groq', cacheTtlSeconds: 600, rateLimitPerMinute: 120, maxRetries: 1 });
check('gateway config accepts a fallback provider',
  cfgFb.ok === true && JSON.stringify(cfgFb.config.fallbacks) === '["groq"]' && cfgFb.config.cache.ttlSeconds === 600, cfgFb);
check('gateway config rejects a bad cache TTL', C.gatewayConfig({ accountId: 'a', gatewayId: 'g', provider: 'openai', cacheTtlSeconds: 999999 }).ok === false);
check('gateway config rejects a zero rate limit', C.gatewayConfig({ accountId: 'a', gatewayId: 'g', provider: 'openai', rateLimitPerMinute: 0 }).ok === false);
check('gateway config rejects an unknown fallback', C.gatewayConfig({ accountId: 'a', gatewayId: 'g', provider: 'openai', fallbackProvider: 'nope' }).ok === false);
check('gateway config carries no credential field',
  /apikey|apitoken|secret|password|bearer|authorization/i.test(JSON.stringify(cfg)) === false, cfg);

// ---------- parse cache key (prompt only, never a price) ----------
const k1 = C.cacheKeyForParse('Parse: red shoes');
const k2 = C.cacheKeyForParse('  parse:   RED shoes ');
const k3 = C.cacheKeyForParse('Parse: blue shoes');
check('cache key starts with parse:', k1.indexOf('parse:') === 0, k1);
check('cache key is stable across whitespace/case', k1 === k2, [k1, k2]);
check('cache key differs for a different prompt', k1 !== k3, [k1, k3]);

// ---------- callWorkersAI with a stub fetch (no real network) ----------
function stubFetch(responseText, status) {
  const calls = [];
  const fn = async (url, init) => {
    calls.push({ url, init });
    return {
      ok: status == null || status < 400,
      status: status == null ? 200 : status,
      json: async () => ({ result: { response: responseText } })
    };
  };
  fn.calls = calls;
  return fn;
}
const fetchOk = stubFetch('{"product": "shoes"}');
const aiOk = await C.callWorkersAI({
  model: 'llama-3.1-8b-fp8-fast', input: 'red shoes', fetchFn: fetchOk,
  baseUrl: 'https://example.workers.dev', headers: { 'X-Test': 'a' }
});
check('callWorkersAI returns the model text', aiOk.ok === true && aiOk.text === '{"product": "shoes"}', aiOk);
check('callWorkersAI posts to the model id URL',
  fetchOk.calls[0].url === 'https://example.workers.dev/ai/run/@cf/meta/llama-3.1-8b-instruct-fp8-fast', fetchOk.calls[0]);
check('callWorkersAI sends POST with the messages body',
  fetchOk.calls[0].init.method === 'POST' &&
  JSON.parse(fetchOk.calls[0].init.body).messages[0].content === 'red shoes', fetchOk.calls[0].init);
check('callWorkersAI passes caller headers through', fetchOk.calls[0].init.headers['X-Test'] === 'a', fetchOk.calls[0].init);
check('callWorkersAI reports estimated Neurons', typeof aiOk.estimatedNeurons === 'number' && aiOk.estimatedNeurons > 0, aiOk);
const fetchSecond = stubFetch('second');
const aiSecond = await C.callWorkersAI({
  model: 'llama-3.1-8b-fp8-fast', input: 'blue shoes', fetchFn: fetchSecond,
  baseUrl: 'https://example.workers.dev'
});
check('callWorkersAI does not retain headers from a previous call',
  aiSecond.ok === true && JSON.stringify(fetchSecond.calls[0].init.headers) === '{}', fetchSecond.calls[0].init);
check('callWorkersAI with no fetch refuses', (await C.callWorkersAI({ model: 'llama-3.1-8b-fp8-fast', input: 'x', baseUrl: 'https://example.workers.dev' })).error === 'no-fetch');
check('callWorkersAI with an unknown model refuses', (await C.callWorkersAI({ model: 'nope', input: 'x', fetchFn: fetchOk, baseUrl: 'https://example.workers.dev' })).error === 'unknown-model');
check('callWorkersAI with no input refuses', (await C.callWorkersAI({ model: 'llama-3.1-8b-fp8-fast', fetchFn: fetchOk, baseUrl: 'https://example.workers.dev' })).error === 'no-input');
check('callWorkersAI with no base URL refuses', (await C.callWorkersAI({ model: 'llama-3.1-8b-fp8-fast', input: 'x', fetchFn: fetchOk })).error === 'no-base-url');
const fetch429 = stubFetch('', 429);
check('callWorkersAI on HTTP 429 returns http-error, no throw',
  (await C.callWorkersAI({ model: 'llama-3.1-8b-fp8-fast', input: 'x', fetchFn: fetch429, baseUrl: 'https://example.workers.dev' })).error === 'http-error');
const throwingFetch = async () => { throw new Error('network down'); };
check('callWorkersAI on a throwing fetch returns fetch-failed',
  (await C.callWorkersAI({ model: 'llama-3.1-8b-fp8-fast', input: 'x', fetchFn: throwingFetch, baseUrl: 'https://example.workers.dev' })).error === 'fetch-failed');
// Free-budget guard: a short parse is ~90 Neurons, so 9999 used + that call must refuse.
const fetchGuard = stubFetch('guarded');
const refused = await C.callWorkersAI({
  model: 'llama-3.1-8b-fp8-fast', input: 'red shoes', fetchFn: fetchGuard,
  baseUrl: 'https://example.workers.dev', budget: { neuronsUsedToday: 9999 }
});
check('callWorkersAI refuses when it would exceed the free allowance',
  refused.ok === false && refused.error === 'free-budget-exceeded', refused);
check('refused call never hits fetch', fetchGuard.calls.length === 0, fetchGuard.calls.length);
const allowed = await C.callWorkersAI({
  model: 'llama-3.1-8b-fp8-fast', input: 'red shoes', fetchFn: fetchGuard,
  baseUrl: 'https://example.workers.dev', budget: { neuronsUsedToday: 9999 }, allowPaid: true
});
check('callWorkersAI with allowPaid:true proceeds past the free allowance', allowed.ok === true, allowed);
const fits = await C.callWorkersAI({
  model: 'llama-3.1-8b-fp8-fast', input: 'red shoes', fetchFn: stubFetch('fits'),
  baseUrl: 'https://example.workers.dev', budget: { neuronsUsedToday: 0 }
});
check('callWorkersAI inside the free allowance proceeds', fits.ok === true, fits);

// ---------- callWhisper with a stub fetch ----------
function stubWhisperFetch() {
  const calls = [];
  const fn = async (url, init) => {
    calls.push({ url, init });
    return { ok: true, status: 200, json: async () => ({ result: { text: 'red running shoes' } }) };
  };
  fn.calls = calls;
  return fn;
}
const wFetch = stubWhisperFetch();
const audio = new Uint8Array([1, 2, 3, 4, 5]);
const wOk = await C.callWhisper({
  audio, minutes: 10, fetchFn: wFetch, baseUrl: 'https://example.workers.dev',
  headers: { 'X-Test': 'w' }
});
check('callWhisper returns the transcript', wOk.ok === true && wOk.text === 'red running shoes', wOk);
check('callWhisper posts to the Whisper model URL',
  wFetch.calls[0].url === 'https://example.workers.dev/ai/run/@cf/openai/whisper', wFetch.calls[0]);
check('callWhisper sends the raw audio bytes', wFetch.calls[0].init.body === audio, wFetch.calls[0].init);
check('callWhisper sets an audio content type', wFetch.calls[0].init.headers['Content-Type'] === 'audio/webm', wFetch.calls[0].init.headers);
check('callWhisper reports 411.4 Neurons for 10 min', wOk.estimatedNeurons === 411.4, wOk);
check('callWhisper reports $0.005 for 10 min', wOk.estimatedCostUSD === 0.005, wOk);
check('callWhisper with empty audio refuses', (await C.callWhisper({ audio: new Uint8Array([]), minutes: 1, fetchFn: wFetch, baseUrl: 'https://example.workers.dev' })).error === 'no-audio');
check('callWhisper with no minutes refuses', (await C.callWhisper({ audio, fetchFn: wFetch, baseUrl: 'https://example.workers.dev' })).error === 'bad-minutes');
check('callWhisper with no fetch refuses', (await C.callWhisper({ audio, minutes: 1, baseUrl: 'https://example.workers.dev' })).error === 'no-fetch');
const wGuardFetch = stubWhisperFetch();
const wRefused = await C.callWhisper({
  audio, minutes: 10, fetchFn: wGuardFetch, baseUrl: 'https://example.workers.dev',
  budget: { neuronsUsedToday: 9700 }
});
check('callWhisper refuses when it would exceed the free allowance',
  wRefused.ok === false && wRefused.error === 'free-budget-exceeded', wRefused);
check('refused Whisper call never hits fetch', wGuardFetch.calls.length === 0, wGuardFetch.calls.length);
const wAllowed = await C.callWhisper({
  audio, minutes: 10, fetchFn: wGuardFetch, baseUrl: 'https://example.workers.dev',
  budget: { neuronsUsedToday: 9700 }, allowPaid: true
});
check('callWhisper with allowPaid:true proceeds', wAllowed.ok === true, wAllowed);

// ---------- source guardrails: no credentials, no TTS, no storage ----------
check('source has no MeloTTS', src.indexOf('MeloTTS') === -1 && src.toLowerCase().indexOf('melotts') === -1);
check('source has no speechSynthesis', src.indexOf('speechSynthesis') === -1);
check('source stores no credential', src.indexOf('apiKey') === -1 && src.indexOf('apiToken') === -1 && src.indexOf('Authorization') === -1 && src.indexOf('Bearer ') === -1);
check('source has no hard-coded secret', src.indexOf('sk-') === -1);
check('source calls no global fetch (only the injected fetchFn)', src.indexOf('fetch(') === -1);
check('source has no localStorage', src.indexOf('localStorage') === -1);
check('source has no XMLHttpRequest', src.indexOf('XMLHttpRequest') === -1);

console.log(JSON.stringify({ checks, fails, module: 'cfai' }, null, 2));
process.exit(fails ? 1 : 0);
