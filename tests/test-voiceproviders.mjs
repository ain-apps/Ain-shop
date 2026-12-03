// Switched-off voice provider options — module tests for site/voiceproviders.js.
// The rule: every provider stays OFF (enabled: false, apiKey: null), no key
// is ever stored, and enable() always REFUSES because turning anything on
// needs the user's own account + key AND his explicit yes in chat.
// No network, no files, no sign-ups. Run: node tests/test-voiceproviders.mjs
import fs from 'node:fs';
import vm from 'node:vm';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const dir = path.dirname(fileURLToPath(import.meta.url));
const src = fs.readFileSync(path.join(dir, '..', 'site', 'voiceproviders.js'), 'utf8');

function freshEnv() {
  const sandbox = { console, window: null, globalThis: null };
  sandbox.window = sandbox; sandbox.globalThis = sandbox;
  vm.createContext(sandbox);
  vm.runInContext(src + '\nthis.__V = BAIN_VOICEPROVIDERS;', sandbox);
  return sandbox.__V;
}

let checks = 0, fails = 0;
function check(name, cond, extra) {
  checks++;
  if (!cond) { fails++; console.log('FAIL:', name, extra === undefined ? '' : JSON.stringify(extra)); }
}

const V = freshEnv();
check('module exposes BAIN_VOICEPROVIDERS', !!V);
check('listProviders is a function', typeof V.listProviders === 'function');
check('enable is a function', typeof V.enable === 'function');

// 1. Five providers, exactly the ones in research report section 2.
const list = V.listProviders();
check('listProviders returns 5 providers', list.length === 5, list.length);
const names = list.map((p) => p.name).sort();
check('provider names are the five from the report', JSON.stringify(names) === JSON.stringify([
  'AssemblyAI Universal-3.6 Pro',
  'Cartesia Sonic Turbo/4',
  'Deepgram Nova-3',
  'Gemini Live 3.8/4',
  'PolyAI Dialog-RSN-1',
]), names);

// 2. Kinds: 2 STT, 1 TTS, 2 speech-to-speech.
const kinds = {};
list.forEach((p) => { kinds[p.kind] = (kinds[p.kind] || 0) + 1; });
check('kinds are 2 STT, 1 TTS, 2 speech-to-speech',
  kinds['STT'] === 2 && kinds['TTS'] === 1 && kinds['speech-to-speech'] === 2, kinds);

// 3. Every provider has every required field, and is OFF with no key.
const required = ['name', 'kind', 'use', 'price', 'enabled', 'apiKey', 'needsNote'];
list.forEach((p) => {
  required.forEach((f) => check('provider ' + p.name + ' has field ' + f, p[f] !== undefined, p));
  check('provider ' + p.name + ' is OFF', p.enabled === false, p.enabled);
  check('provider ' + p.name + ' has no key', p.apiKey === null, p.apiKey);
  check('provider ' + p.name + ' use is non-empty', typeof p.use === 'string' && p.use.length > 10, p.use);
  check('provider ' + p.name + ' price is non-empty', typeof p.price === 'string' && p.price.length > 3, p.price);
  check('provider ' + p.name + ' price marked vendor-claim',
    typeof p.priceNote === 'string' && p.priceNote.indexOf('Vendor-claim') >= 0 && p.priceNote.indexOf('re-check') >= 0, p.priceNote);
  check('provider ' + p.name + ' needsNote names account + key',
    typeof p.needsNote === 'string' && /account/i.test(p.needsNote) && /key/i.test(p.needsNote) && /explicit yes/i.test(p.needsNote), p.needsNote);
});

// 4. Prices match the report (spot-check the numbers that matter).
const byName = {};
list.forEach((p) => { byName[p.name] = p; });
check('Deepgram price $0.0077/min', byName['Deepgram Nova-3'].price.indexOf('$0.0077/min') >= 0, byName['Deepgram Nova-3'].price);
check('AssemblyAI price $0.45/hr', byName['AssemblyAI Universal-3.6 Pro'].price.indexOf('$0.45/hr') >= 0, byName['AssemblyAI Universal-3.6 Pro'].price);
check('Gemini price $0.005/min in', byName['Gemini Live 3.8/4'].price.indexOf('$0.005/min') >= 0, byName['Gemini Live 3.8/4'].price);
check('Cartesia price $0.038/1K', byName['Cartesia Sonic Turbo/4'].price.indexOf('$0.038/1K') >= 0, byName['Cartesia Sonic Turbo/4'].price);
check('PolyAI price 2 cents/min', byName['PolyAI Dialog-RSN-1'].price.indexOf('2 cents') >= 0, byName['PolyAI Dialog-RSN-1'].price);

// 5. enable() REFUSES for every provider, with and without a key —
//    and changes nothing: still OFF, still no key, key never echoed back.
list.forEach((p) => {
  const withKey = V.enable(p.name, 'fake-key-123-for-' + p.name);
  check('enable(' + p.name + ', key) refuses', withKey && withKey.ok === false && typeof withKey.error === 'string' && withKey.error.length > 0, withKey);
  check('enable(' + p.name + ', key) leaves it disabled', withKey.enabled === false, withKey);
  check('enable(' + p.name + ', key) does not echo the key back',
    JSON.stringify(withKey).indexOf('fake-key-123') === -1, withKey);
  const noKey = V.enable(p.name);
  check('enable(' + p.name + ') with no key refuses', noKey && noKey.ok === false, noKey);
  const emptyKey = V.enable(p.name, '');
  check('enable(' + p.name + ", '') refuses", emptyKey && emptyKey.ok === false, emptyKey);
});
const after = V.listProviders();
check('after enable() attempts, all 5 still OFF', after.every((p) => p.enabled === false), after.map((p) => p.enabled));
check('after enable() attempts, all 5 still have no key', after.every((p) => p.apiKey === null), after.map((p) => p.apiKey));

// 6. enable() with an unknown name refuses with unknown-provider.
const unknown = V.enable('Not A Provider', 'some-key');
check('enable(unknown) refuses', unknown && unknown.ok === false && unknown.error === 'unknown-provider', unknown);
check('enable(unknown) does not echo the key back', JSON.stringify(unknown).indexOf('some-key') === -1, unknown);
const unknownEmpty = V.enable('');
check('enable(empty name) refuses', unknownEmpty && unknownEmpty.ok === false, unknownEmpty);

// 7. listProviders() returns copies: mutating what you get back must
//    never change the stored options.
const first = V.listProviders();
first[0].enabled = true;
first[0].apiKey = 'planted-key';
first[0].name = 'Tampered';
const second = V.listProviders();
check('mutating a returned copy does not enable anything', second.every((p) => p.enabled === false), second.map((p) => p.enabled));
check('mutating a returned copy does not store a key', second.every((p) => p.apiKey === null), second.map((p) => p.apiKey));
check('mutating a returned copy does not rename a provider', second.some((p) => p.name === 'Deepgram Nova-3'), second.map((p) => p.name));

// 8. No network, no storage, no key handling in the file itself.
check('source has no fetch(', src.indexOf('fetch(') === -1);
check('source has no XMLHttpRequest', src.indexOf('XMLHttpRequest') === -1);
check('source has no WebSocket', src.indexOf('WebSocket') === -1);
check('source has no localStorage', src.indexOf('localStorage') === -1);
check('source has no sessionStorage', src.indexOf('sessionStorage') === -1);
check('source never sets enabled to true', !/enabled\s*:\s*true/.test(src) && !/enabled\s*=\s*true/.test(src));
check('source never assigns apiKey a value', !/apiKey\s*:\s*[^n\s]/.test(src) && !/apiKey\s*=\s*[^n\s]/.test(src));

console.log(JSON.stringify({ checks, fails, module: 'voiceproviders' }, null, 2));
process.exit(fails ? 1 : 0);
