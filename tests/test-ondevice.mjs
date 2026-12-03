// On-device model (Apple Foundation Models) — tests for site/ondevice.js.
// The rule: on-device is try-first for parse/extract/summarise ONLY, with
// a cloud fallback that never errors; ranking, search, chat and speaking
// never go on-device; no speaking voice is ever selected here.
// No network, no files, no sign-ups. Run: node tests/test-ondevice.mjs
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const dir = path.dirname(fileURLToPath(import.meta.url));
const src = fs.readFileSync(path.join(dir, '..', 'site', 'ondevice.js'), 'utf8');
eval(src);
const O = globalThis.BAIN_ONDEVICE;

let checks = 0, fails = 0;
function check(name, cond, extra) {
  checks++;
  if (!cond) { fails++; console.log('FAIL:', name, extra === undefined ? '' : JSON.stringify(extra)); }
}

// Fake on-device sessions (injected — the real bridge does not exist yet).
function fakeSession(reply, confidence) {
  return {
    respond: async (prompt) => {
      if (typeof reply === 'function') return reply(prompt);
      if (confidence != null) return { text: reply, confidence: confidence };
      return reply;
    }
  };
}
const PARSE_JSON = JSON.stringify({
  product: 'red running shoes', attributes: ['red', 'size 9'],
  budget: { max: 80, currency: 'usd' }, language: 'en'
});

check('module exposes BAIN_ONDEVICE', !!O);
check('MAX_SESSION_TOKENS is 4096 (iOS 26 limit)', O.MAX_SESSION_TOKENS === 4096, O.MAX_SESSION_TOKENS);
check('MAX_PROMPT_TOKENS reserves room for the answer', O.MAX_PROMPT_TOKENS === 4096 - 512, O.MAX_PROMPT_TOKENS);
check('MIN_CONFIDENCE is 0.5', O.MIN_CONFIDENCE === 0.5, O.MIN_CONFIDENCE);
check('ALLOWED_STEPS are parse, summarise, extract only',
  JSON.stringify(O.ALLOWED_STEPS.slice().sort()) === JSON.stringify(['extract', 'parse', 'summarise']), O.ALLOWED_STEPS);
check('FORBIDDEN_STEPS include rank, search, chat, speak, voice, tts',
  ['rank', 'search', 'chat', 'speak', 'voice', 'tts'].every((s) => O.FORBIDDEN_STEPS.indexOf(s) >= 0), O.FORBIDDEN_STEPS);

// ---------- token estimate ----------
check('estimateTokens: empty is 0', O.estimateTokens('') === 0);
check('estimateTokens: 8 chars is 2', O.estimateTokens('12345678') === 2);
check('estimateTokens: 9 chars rounds up to 3', O.estimateTokens('123456789') === 3);

// ---------- availability probe ----------
check('no bridge: not available', O.isAvailable() === false);
check('no bridge: reason is no-bridge', O.detectAvailability().reason === 'no-bridge', O.detectAvailability());
globalThis.AINFoundationModels = { respond: async () => '{}' };
check('bridge with respond(): available', O.isAvailable() === true);
check('bridge with respond(): source is bridge', O.detectAvailability().source === 'bridge', O.detectAvailability());
delete globalThis.AINFoundationModels;
globalThis.webkit = { messageHandlers: { ainFoundationModels: {} } };
check('webkit handler alone: NOT available', O.isAvailable() === false);
check('webkit handler alone: reason is native-bridge-unwired',
  O.detectAvailability().reason === 'native-bridge-unwired', O.detectAvailability());
delete globalThis.webkit;
globalThis.AINFoundationModels = {};
check('bridge object without respond(): not available', O.isAvailable() === false);
delete globalThis.AINFoundationModels;

// ---------- prompt builders ----------
const parsePrompt = O.buildParsePrompt('red running shoes size 9 under $80', 'en');
check('parse prompt names the request', parsePrompt.indexOf('red running shoes') >= 0, parsePrompt);
check('parse prompt asks for JSON only', /JSON only/i.test(parsePrompt), parsePrompt);
check('parse prompt fits the session budget', O.estimateTokens(parsePrompt) <= O.MAX_PROMPT_TOKENS, O.estimateTokens(parsePrompt));
check('parse prompt truncates a very long request',
  O.buildParsePrompt('x'.repeat(5000), 'en').length < 5000 + 600, O.buildParsePrompt('x'.repeat(5000), 'en').length);
const summaryPrompt = O.buildSummaryPrompt([
  { title: 'Nike Air', price: 59.99, currency: 'USD', rating: 4.5 },
  { title: 'Adidas Run', price: 49.99, currency: 'USD' },
  { title: 'Puma Fast', price: 39.99, currency: 'USD' },
  { title: 'Fourth Shoe', price: 29.99, currency: 'USD' }
], 'en');
check('summary prompt lists the top 3', summaryPrompt.indexOf('Nike Air') >= 0 && summaryPrompt.indexOf('Puma Fast') >= 0, summaryPrompt);
check('summary prompt drops the 4th result', summaryPrompt.indexOf('Fourth Shoe') === -1, summaryPrompt);
check('summary prompt forbids invented prices', /do not invent a price/i.test(summaryPrompt), summaryPrompt);
check('summary prompt fits the session budget', O.estimateTokens(summaryPrompt) <= O.MAX_PROMPT_TOKENS);
const extractPrompt = O.buildExtractPrompt('Nike running shoes', 'en');
check('extract prompt asks for JSON only', /JSON only/i.test(extractPrompt), extractPrompt);

// ---------- validators ----------
const goodParse = O.validateParse({ product: 'shoes', attributes: ['red'], budget: { max: 80, currency: 'usd' }, language: 'en', extraField: 'dropped' });
check('validateParse accepts a good parse', goodParse.ok === true, goodParse);
check('validateParse normalises currency to upper case', goodParse.value.budget.currency === 'USD', goodParse.value);
check('validateParse drops unknown fields', goodParse.value.extraField === undefined, goodParse.value);
check('validateParse rejects missing product', O.validateParse({ attributes: [] }).ok === false);
check('validateParse rejects empty product', O.validateParse({ product: '   ' }).ok === false);
check('validateParse rejects product over 120 chars', O.validateParse({ product: 'x'.repeat(121) }).ok === false);
check('validateParse rejects a negative budget', O.validateParse({ product: 'shoes', budget: { max: -5 } }).ok === false);
check('validateParse rejects a bad currency code', O.validateParse({ product: 'shoes', budget: { max: 5, currency: 'US' } }).ok === false);
check('validateParse rejects a non-object', O.validateParse('shoes').ok === false);
check('validateParse allows null budget and language',
  O.validateParse({ product: 'shoes', budget: null }).ok === true);
const goodExtract = O.validateExtract({ brands: ['Nike'], products: ['shoes'], attributes: ['red'] });
check('validateExtract accepts a good extract', goodExtract.ok === true, goodExtract);
check('validateExtract rejects non-array brands', O.validateExtract({ brands: 'Nike' }).ok === false);
check('validateExtract defaults missing keys to []',
  O.validateExtract({}).ok === true && JSON.stringify(O.validateExtract({}).value) === JSON.stringify({ brands: [], products: [], attributes: [] }), O.validateExtract({}));
const results3 = [
  { title: 'Nike Air', price: 59.99 }, { title: 'Adidas Run', price: 49.99 }, { title: 'Puma Fast', price: 39.99 }
];
check('validateSummary accepts prices that match the results',
  O.validateSummary('Number 1 is Nike Air for $59.99. Number 2 is Adidas Run for $49.99.', results3).ok === true,
  O.validateSummary('Number 1 is Nike Air for $59.99.', results3));
check('validateSummary rejects an invented price',
  O.validateSummary('Nike Air for $19.99.', results3).ok === false, O.validateSummary('Nike Air for $19.99.', results3));
check('validateSummary rejects a too-long summary',
  O.validateSummary('x'.repeat(601), results3).ok === false);
check('validateSummary rejects an empty summary', O.validateSummary('   ', results3).ok === false);

// ---------- parseOnDevice: degrade cleanly, no throw ----------
const noSession = await O.parseOnDevice('red shoes', {});
check('parse with no session falls back to cloud, no error',
  noSession.source === 'cloud' && noSession.reason === 'ondevice-unavailable', noSession);
const emptyInput = await O.parseOnDevice('   ', { session: fakeSession(PARSE_JSON) });
check('parse with empty input falls back to cloud', emptyInput.source === 'cloud' && emptyInput.reason === 'invalid-input', emptyInput);
const ondeviceOk = await O.parseOnDevice('red running shoes size 9 under $80', { session: fakeSession(PARSE_JSON) });
check('parse with a good session answer uses on-device', ondeviceOk.source === 'ondevice', ondeviceOk);
check('parse on-device returns the cleaned parse',
  ondeviceOk.parsed && ondeviceOk.parsed.product === 'red running shoes' && ondeviceOk.parsed.budget.currency === 'USD', ondeviceOk);
const badJson = await O.parseOnDevice('red shoes', { session: fakeSession('no json here at all') });
check('parse with a non-JSON answer falls back to cloud', badJson.source === 'cloud' && badJson.reason === 'bad-json', badJson);
const invalidParse = await O.parseOnDevice('red shoes', { session: fakeSession(JSON.stringify({ attributes: [] })) });
check('parse with a missing product falls back to cloud', invalidParse.source === 'cloud' && invalidParse.reason === 'invalid-parse', invalidParse);
const throwing = await O.parseOnDevice('red shoes', { session: { respond: async () => { throw new Error('bridge blew up'); } } });
check('parse with a throwing session falls back to cloud, no throw',
  throwing.source === 'cloud' && throwing.reason === 'ondevice-failed', throwing);
const lowConf = await O.parseOnDevice('red shoes', { session: fakeSession(PARSE_JSON, 0.2) });
check('parse with low confidence falls back to cloud', lowConf.source === 'cloud' && lowConf.reason === 'low-confidence', lowConf);
const highConf = await O.parseOnDevice('red shoes', { session: fakeSession(PARSE_JSON, 0.9) });
check('parse with high confidence uses on-device', highConf.source === 'ondevice' && highConf.confidence === 0.9, highConf);
const neverResolves = await O.parseOnDevice('red shoes', {
  session: { respond: () => new Promise(() => {}) }, timeoutMs: 50
});
check('parse with a hung session times out to cloud, no hang',
  neverResolves.source === 'cloud' && neverResolves.reason === 'ondevice-failed' && neverResolves.error === 'timeout', neverResolves);
const proseWrapped = await O.parseOnDevice('red shoes', {
  session: fakeSession('Here is the parse:\n' + PARSE_JSON + '\nHope that helps!')
});
check('parse extracts JSON wrapped in prose', proseWrapped.source === 'ondevice', proseWrapped);
const bridgeSession = await O.parseOnDevice('red shoes', {});
check('parse with no bridge and no session is cloud, not an error',
  bridgeSession.source === 'cloud', bridgeSession);

// ---------- extractOnDevice ----------
const extractOk = await O.extractOnDevice('Nike running shoes', {
  session: fakeSession(JSON.stringify({ brands: ['Nike'], products: ['running shoes'], attributes: [] }))
});
check('extract with a good session answer uses on-device', extractOk.source === 'ondevice', extractOk);
check('extract returns the entities', extractOk.result && extractOk.result.brands[0] === 'Nike', extractOk);
const extractNoSession = await O.extractOnDevice('Nike shoes', {});
check('extract with no session falls back to cloud', extractNoSession.source === 'cloud', extractNoSession);

// ---------- summariseOnDevice ----------
const summaryOk = await O.summariseOnDevice(results3, {
  session: fakeSession('Number 1 is Nike Air for $59.99. Number 2 is Adidas Run for $49.99. Number 3 is Puma Fast for $39.99.')
});
check('summarise with a good session answer uses on-device', summaryOk.source === 'ondevice', summaryOk);
check('summarise returns the short script', typeof summaryOk.summary === 'string' && summaryOk.summary.indexOf('$59.99') >= 0, summaryOk);
const summaryInvented = await O.summariseOnDevice(results3, {
  session: fakeSession('Nike Air for $9.99.')
});
check('summarise with an invented price falls back to cloud',
  summaryInvented.source === 'cloud' && summaryInvented.reason === 'invalid-summary', summaryInvented);
const summaryNoSession = await O.summariseOnDevice(results3, {});
check('summarise with no session falls back to cloud', summaryNoSession.source === 'cloud', summaryNoSession);
const summaryNoResults = await O.summariseOnDevice([], { session: fakeSession('nothing') });
check('summarise with no results falls back to cloud', summaryNoResults.source === 'cloud', summaryNoResults);

// ---------- runStep: forbidden steps can never reach the model ----------
for (const step of ['rank', 'ranking', 'search', 'chat', 'speak', 'voice', 'tts', 'bogus-step']) {
  const r = await O.runStep(step, 'red shoes', { session: fakeSession(PARSE_JSON) });
  check('runStep(' + step + ') falls back to cloud, never on-device',
    r.source === 'cloud' && r.reason === 'unsupported-step', r);
}
const routed = await O.runStep('parse', 'red shoes', { session: fakeSession(PARSE_JSON) });
check('runStep(parse) dispatches to the on-device parse', routed.source === 'ondevice', routed);

// ---------- stats ----------
const st = O.getStats();
check('stats count on-device successes', st.ondeviceOk >= 4, st);
check('stats count cloud fallbacks', st.cloudFallback >= 10, st);
check('stats record the unavailable reason', (st.reasons['ondevice-unavailable'] || 0) >= 1, st.reasons);
O.resetStats();
const st2 = O.getStats();
check('resetStats clears the counters', st2.ondeviceOk === 0 && st2.cloudFallback === 0, st2);

// ---------- source guardrails: no voice, no network, no keys, no storage ----------
check('source has no speechSynthesis', src.indexOf('speechSynthesis') === -1);
check('source has no SpeechSynthesisUtterance', src.indexOf('SpeechSynthesisUtterance') === -1);
check('source has no getVoices', src.indexOf('getVoices') === -1);
check('source never mentions Kokoro', src.toLowerCase().indexOf('kokoro') === -1);
check('source has no AVSpeechSynthesizer', src.indexOf('AVSpeechSynthesizer') === -1);
check('source has no fetch(', src.indexOf('fetch(') === -1);
check('source has no XMLHttpRequest', src.indexOf('XMLHttpRequest') === -1);
check('source has no localStorage', src.indexOf('localStorage') === -1);
check('source stores no key', src.indexOf('apiKey') === -1 && src.indexOf('apiToken') === -1);

console.log(JSON.stringify({ checks, fails, module: 'ondevice' }, null, 2));
process.exit(fails ? 1 : 0);
