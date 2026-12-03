// Human-sounding speech + voice options (user requirements 2026-12-02).
// Tests for site/humanvoice.js (BAIN_HUMAN) and the voice() matcher in
// site/intent.js (BAIN_INTENT). No network, no browser: speechSynthesis
// and localStorage are mocked. Run: node tests/test-humanvoice.mjs
import fs from 'node:fs';
import vm from 'node:vm';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const dir = path.dirname(fileURLToPath(import.meta.url));
const humanSrc = fs.readFileSync(path.join(dir, '..', 'site', 'humanvoice.js'), 'utf8');
const intentSrc = fs.readFileSync(path.join(dir, '..', 'site', 'intent.js'), 'utf8');

function makeEnv() {
  const store = {};
  const sandbox = {
    console,
    localStorage: {
      getItem: (k) => (k in store ? store[k] : null),
      setItem: (k, v) => { store[k] = String(v); },
      removeItem: (k) => { delete store[k]; },
    },
    speechSynthesis: { getVoices: () => sandbox.__voices || [] },
    SpeechSynthesisUtterance: function (t) { this.text = t; },
    window: null, globalThis: null,
    BAIN_APP: { speedOf: () => sandbox.__speed || 'normal' },
  };
  sandbox.window = sandbox; sandbox.globalThis = sandbox;
  vm.createContext(sandbox);
  vm.runInContext(intentSrc + '\nthis.__INTENT = BAIN_INTENT;', sandbox);
  vm.runInContext(humanSrc + '\nthis.__H = BAIN_HUMAN;', sandbox);
  sandbox.BAIN_INTENT = sandbox.__INTENT;
  return { H: sandbox.__H, I: sandbox.__INTENT, store, sandbox };
}

let checks = 0, fails = 0;
function check(name, cond, extra) {
  checks++;
  if (!cond) { fails++; console.log('FAIL:', name, extra === undefined ? '' : JSON.stringify(extra)); }
}

const { H, I, store, sandbox } = makeEnv();

// ---------- 1. humanize: number words, prices untouched ----------
check('humanize 1 -> Number one', H.humanize('1. Nike running shoes') === 'Number one, Nike running shoes', H.humanize('1. Nike running shoes'));
check('humanize 3 -> Number three', H.humanize('3. Milk, $3.50') === 'Number three, Milk, $3.50', H.humanize('3. Milk, $3.50'));
check('humanize 10 -> Number ten', H.humanize('10. Socks') === 'Number ten, Socks', H.humanize('10. Socks'));
check('humanize leaves 11 alone', H.humanize('11. Socks') === '11. Socks', H.humanize('11. Socks'));
check('humanize keeps the price digits', H.humanize('1. Shoes, $59.99').indexOf('$59.99') >= 0);
check('humanize collapses spaces', H.humanize('Hello   world') === 'Hello world');
check('humanize leaves plain sentences alone', H.humanize("Got it, I'll check that first.") === "Got it, I'll check that first.");

// ---------- 2. the offered voices: 10 Realtime, default marin ----------
check('10 Realtime voices offered', H.REALTIME_VOICES.length === 10, H.REALTIME_VOICES.length);
check('default voice is marin', H.DEFAULT_RT === 'marin' && H.prefs().rt === 'marin');
check('4 women voices', H.REALTIME_VOICES.filter((v) => v.kind === 'female').length === 4);
check('5 men voices', H.REALTIME_VOICES.filter((v) => v.kind === 'male').length === 5);
check('1 neutral voice', H.REALTIME_VOICES.filter((v) => v.kind === 'neutral').length === 1);
check('no duplicate voice names', new Set(H.REALTIME_VOICES.map((v) => v.name)).size === 10);
check('no paid provider in the list', !/cartesia|elevenlabs|deepgram/i.test(JSON.stringify(H.REALTIME_VOICES)));

// ---------- 3. intent matcher: voice() ----------
check('voice: change the voice -> list', JSON.stringify(I.voice('change the voice')) === JSON.stringify({ action: 'list' }), I.voice('change the voice'));
check('voice: use a woman\'s voice -> female', JSON.stringify(I.voice("use a woman's voice")) === JSON.stringify({ action: 'kind', kind: 'female' }), I.voice("use a woman's voice"));
check('voice: use a man\'s voice -> male', JSON.stringify(I.voice("use a man's voice")) === JSON.stringify({ action: 'kind', kind: 'male' }), I.voice("use a man's voice"));
check('voice: use marin -> name', JSON.stringify(I.voice('use marin')) === JSON.stringify({ action: 'name', name: 'marin' }), I.voice('use marin'));
check('voice: use coral -> name', JSON.stringify(I.voice('use coral')) === JSON.stringify({ action: 'name', name: 'coral' }), I.voice('use coral'));
check('voice: British accent', JSON.stringify(I.voice('use a British accent')) === JSON.stringify({ action: 'accent', accent: 'british' }), I.voice('use a British accent'));
check('voice: what voice is this -> ask', JSON.stringify(I.voice('what voice is this')) === JSON.stringify({ action: 'ask' }), I.voice('what voice is this'));
check('voice: Hebrew woman voice', JSON.stringify(I.voice('קול של אישה')) === JSON.stringify({ action: 'kind', kind: 'female' }), I.voice('קול של אישה'));
check('voice: speak faster is NOT a voice command', I.voice('speak faster') === null, I.voice('speak faster'));
check('voice: find me shoes is NOT a voice command', I.voice('find me shoes') === null, I.voice('find me shoes'));
check('voice: bare "voice" is not taken in a call', I.voice('voice', true) === null, I.voice('voice', true));
check('voice: unknown voice name is not taken', I.voice('use zelda') === null, I.voice('use zelda'));

// ---------- 4. voiceCmd: applies + persists on this phone ----------
let r = H.voiceCmd("use a woman's voice");
check('voiceCmd female applies marin', r && r.realtimeVoice === 'marin' && r.changed === true, r);
check('voiceCmd female line sounds human', r && /Done/.test(r.line) && r.line.indexOf('marin') >= 0, r && r.line);
r = H.voiceCmd("use a man's voice");
check('voiceCmd male applies ash', r && r.realtimeVoice === 'ash' && r.changed === true, r);
check('choice is saved on this phone', JSON.parse(store['ainshop.voice.v1']).rt === 'ash', store['ainshop.voice.v1']);
r = H.voiceCmd('use coral');
check('voiceCmd name applies coral', r && r.realtimeVoice === 'coral', r);
r = H.voiceCmd('change the voice');
check('voiceCmd list does not change the voice', r && r.changed === false && r.realtimeVoice === 'coral', r);
check('voiceCmd list names women and men', r && /Women's voices/.test(r.line) && /Men's voices/.test(r.line), r && r.line);
r = H.voiceCmd('what voice is this');
check('voiceCmd ask names the current voice', r && r.line.indexOf('coral') >= 0, r && r.line);
check('voiceCmd non-command returns null', H.voiceCmd('find me running shoes') === null);

// ---------- 4b. detailCmd: brief/detailed answers by voice (Dec 3) ----------
r = H.detailCmd('brief answers');
check('detailCmd brief applies + persists', r && r.detail === 'brief' && r.cmd === 'brief' && H.verbosity() === 'brief' && H.prefs().verb === 'brief', r);
check('detailCmd brief line sounds human', r && /Done/.test(r.line) && /brief/.test(r.line), r && r.line);
r = H.detailCmd('detailed answers');
check('detailCmd detailed applies + persists', r && r.detail === 'detailed' && r.cmd === 'detailed' && H.verbosity() === 'detailed' && H.prefs().verb === 'detailed', r);
check('detailCmd detailed line sounds human', r && /Done/.test(r.line) && /detailed/.test(r.line), r && r.line);
r = H.detailCmd('תשובות קצרות');
check('detailCmd Hebrew brief', r && r.detail === 'brief', r);
r = H.detailCmd('respuestas detalladas');
check('detailCmd Spanish detailed', r && r.detail === 'detailed', r);
r = H.detailCmd('réponses brèves');
check('detailCmd French brief', r && r.detail === 'brief', r);
r = H.detailCmd('ausführliche antworten');
check('detailCmd German detailed', r && r.detail === 'detailed', r);
r = H.detailCmd('brief or detailed');
check('detailCmd ask reports current mode', r && r.cmd === 'ask' && r.detail === 'detailed' && /detailed/.test(r.line), r);
r = H.detailCmd('more detail');
check('detailCmd more detail', r && r.detail === 'detailed', r);
check('detailCmd product search is not a command', H.detailCmd('a brief history book') === null);
check('detailCmd product question is not a command', H.detailCmd('what are the details') === null);
check('detailCmd tell me more is not a command', H.detailCmd('tell me more') === null);
check('detailCmd speed is not a command', H.detailCmd('speak faster') === null);
check('detailCmd search is not a command', H.detailCmd('search for brief answers book') === null);
check('detailCmd single word in strict mode is not a command', H.detailCmd('brief', true) === null);
// built-in fallback (English only) when BAIN_INTENT is absent
sandbox.BAIN_INTENT = null;
r = H.detailCmd('brief answers');
check('detailCmd built-in fallback still works', r && r.detail === 'brief', r);
check('detailCmd built-in fallback has no Hebrew', H.detailCmd('תשובות קצרות') === null);
sandbox.BAIN_INTENT = sandbox.__INTENT;
// intent matcher directly
check('intent detail brief', I.detail('brief answers') === 'brief');
check('intent detail detailed', I.detail('detailed answers') === 'detailed');
check('intent detail ask', I.detail('what detail level') === 'ask');
check('intent detail null on product', I.detail('a brief history book') === null);
check('intent detail null on tell me more', I.detail('tell me more') === null);
check('applyChoice unknown name returns null', H.applyChoice({ action: 'name', name: 'zelda' }) === null);

// ---------- 5. persistence across reloads ----------
const env2 = makeEnv();
env2.store['ainshop.voice.v1'] = store['ainshop.voice.v1'];
// reload the module against the saved store
{
  const sb = env2.sandbox;
  sb.localStorage.getItem = (k) => (k in env2.store ? env2.store[k] : null);
  sb.localStorage.setItem = (k, v) => { env2.store[k] = String(v); };
  vm.runInContext(humanSrc + '\nthis.__H2 = BAIN_HUMAN;', sb);
  check('reload keeps the saved voice', sb.__H2.prefs().rt === 'coral', sb.__H2.prefs());
}

// ---------- 6. phone voices: classify, filter, pick ----------
// iPhone-style list: enhanced + compact + male voices
sandbox.__voices = [
  { name: 'Samantha', lang: 'en-US' },
  { name: 'Samantha (Compact)', lang: 'en-US' },
  { name: 'Daniel', lang: 'en-GB' },
  { name: 'Moira', lang: 'en-IE' },
  { name: 'Ava (Enhanced)', lang: 'en-US' },
];
const cls = H.classifyDeviceVoices(sandbox.__voices);
check('compact voice is not offered when a natural one exists', cls.every((v) => v.quality !== 'compact'), cls.map((v) => v.name));
check('Samantha is female', cls.find((v) => v.name === 'Samantha').kind === 'female');
check('Daniel is male', cls.find((v) => v.name === 'Daniel').kind === 'male');
check('Ava Enhanced is enhanced quality', cls.find((v) => v.name === 'Ava (Enhanced)').quality === 'enhanced');
const picked = H.pickDeviceVoice(sandbox.__voices, 'en-US');
check('default pick is a woman\'s voice, never male', picked && picked.name !== 'Daniel', picked && picked.name);
check('default pick prefers enhanced', picked && picked.name === 'Ava (Enhanced)', picked && picked.name);
// only compact voices: they are still offered (something must speak)
const cls2 = H.classifyDeviceVoices([{ name: 'Samantha (Compact)', lang: 'en-US' }]);
check('compact-only list still offers the voice', cls2.length === 1, cls2);
// empty list: null, never a crash
check('no voices -> null pick', H.pickDeviceVoice([], 'en-US') === null);
// saved device voice wins
H.applyChoice({ action: 'kind', kind: 'male' }); // sets dev to a male voice
const pickedMale = H.pickDeviceVoice(sandbox.__voices, 'en-US');
check('saved male choice is respected', pickedMale && pickedMale.name === 'Daniel', pickedMale && pickedMale.name);
// British accent pick
const brit = H.pickDeviceVoiceBy(null, 'british');
check('British accent finds the en-GB voice', brit && brit.name === 'Daniel', brit && brit.name);

// ---------- 7. speech rate follows the speed setting ----------
sandbox.__speed = 'slow';
check('slow speed -> rate 0.85', H.ttsRate() === 0.85, H.ttsRate());
sandbox.__speed = 'fast';
check('fast speed -> rate 1.15', H.ttsRate() === 1.15, H.ttsRate());
sandbox.__speed = 'normal';
check('normal speed -> rate 1.0', H.ttsRate() === 1.0, H.ttsRate());

// ---------- 8. verbosity ----------
check('default verbosity is brief', H.verbosity() === 'brief');
check('setVerbosity detailed', H.setVerbosity('detailed').indexOf('more about') >= 0 && H.verbosity() === 'detailed');
check('setVerbosity back to brief', H.setVerbosity('brief').indexOf('short') >= 0 && H.verbosity() === 'brief');

// ---------- 9. no secrets anywhere in the module ----------
check('no API key or token in humanvoice.js', !/api[_-]?key\s*[:=]\s*['"][A-Za-z0-9]{8,}|Bearer [A-Za-z0-9]/.test(humanSrc));
check('no API key or token in intent.js voice tables', !/api[_-]?key\s*[:=]\s*['"][A-Za-z0-9]{8,}|Bearer [A-Za-z0-9]/.test(intentSrc));

console.log(JSON.stringify({ checks, fails, module: 'humanvoice' }, null, 2));
process.exit(fails ? 1 : 0);
