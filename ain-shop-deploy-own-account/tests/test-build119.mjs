// Build 119: stay free (no domain) — feedback flow speaks the
// address ainshop.accessible@gmail.com clearly and spells it when
// asked; "what's your email?" answered anywhere; right email
// everywhere (zero ainshop.corrections@mail.tab.bot left in shared,
// test copy, Android test copy); build 118 -> 119.
// Run: node tests/test-build119.mjs
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import * as W from '../../ain-shop-shared/web/_worker.js';
import { composeSearchSpeech } from '../../ain-shop-shared/web/turnvoice.js';

const dir = path.dirname(fileURLToPath(import.meta.url));
const webDir = path.join(dir, '..', '..', 'ain-shop-shared', 'web');
const read = (f) => fs.readFileSync(path.join(webDir, f), 'utf8');
const turnSrc = read('turntalk.js');
const buySrc = read('buywalk.js');
const indexSrc = read('pages/index.html');
const menuSrc = read('menu.js');
const pbxSrc = fs.readFileSync(path.join(dir, '..', '..', 'ain-shop-ios-wrapper', 'AINShop', 'AINShop.xcodeproj', 'project.pbxproj'), 'utf8');

let pass = 0, fail = 0;
function check(name, cond, extra) {
  if (cond) { pass++; console.log('PASS ' + name); }
  else { fail++; console.log('FAIL ' + name + (extra ? ' — ' + extra : '')); }
}

// ---- fake clock + page (same shape as test-build117-voice) ----
let now = 0, timerSeq = 0;
const timers = new Map();
globalThis.setTimeout = (fn, ms) => { const id = ++timerSeq; timers.set(id, { fn, at: now + (ms || 0) }); return id; };
globalThis.clearTimeout = (id) => { timers.delete(id); };
async function advance(ms) {
  const target = now + ms;
  for (;;) {
    let next = null;
    for (const t of timers.values()) if (t.at <= target && (!next || t.at < next.at)) next = t;
    if (!next) break;
    timers.delete([...timers.keys()].find((k) => timers.get(k) === next));
    now = next.at; next.fn();
    await Promise.resolve(); await Promise.resolve();
  }
  now = target;
  await Promise.resolve(); await Promise.resolve();
}
async function flush() { for (let i = 0; i < 10; i++) await Promise.resolve(); }

globalThis.window = globalThis;
globalThis.MutationObserver = class { constructor() {} observe() {} disconnect() {} };
let spoken, fetchLog, fetchReply;
function freshPage() {
  now = 0; timerSeq = 0; timers.clear();
  const store = { 'bain:name': 'Nati' };
  globalThis.localStorage = {
    getItem: (k) => (k in store ? store[k] : null),
    setItem: (k, v) => { store[k] = String(v); },
    removeItem: (k) => { delete store[k]; },
    _store: store,
  };
  globalThis.document = {
    readyState: 'complete',
    getElementById: () => null,
    body: { classList: { add: () => {}, remove: () => {}, contains: () => false } },
    documentElement: { getAttribute: () => 'en' },
    addEventListener: () => {},
  };
  spoken = []; fetchLog = [];
  class FakeUtterance { constructor(t) { this.text = t; } }
  globalThis.SpeechSynthesisUtterance = FakeUtterance;
  globalThis.speechSynthesis = { getVoices: () => [], speaking: false, speak: (u) => { if (u.text !== 'Ready') spoken.push(u.text); }, cancel: () => {} };
  globalThis.BAIN_I18N = { speech: () => 'en-US', lang: () => 'en', t: (k) => k };
  globalThis.BAIN_APP = { S: { lang: 'en', results: [] }, status: () => {}, announce: () => {}, sayNative: (t) => spoken.push(t) };
  globalThis.BAIN_CONVO = { speak: (t) => spoken.push(t), lastSpoken: () => null };
  globalThis.fetch = (url, opts) => {
    fetchLog.push({ url, body: opts && opts.body ? JSON.parse(opts.body) : null });
    return Promise.resolve({ json: () => Promise.resolve(fetchReply) });
  };
  delete globalThis.webkit;
  eval(read('savings.js'));
  eval(turnSrc);
  return globalThis.BAIN_TURNTALK;
}

// ---- feedback flow speaks the address ----
{
  const T = freshPage();
  check('feedback email constant', T._feedbackEmail === 'ainshop.accessible@gmail.com');
  fetchReply = { ok: true, sent: false, stored: true };
  T.startFeedback();
  check('dictate prompt still spoken', spoken.some((s) => /Tell me your feedback/.test(s)), spoken.join('|'));
  check('address spoken at feedback start',
    spoken.some((s) => /You can also email us yourself at ainshop\.accessible@gmail\.com/.test(s)), spoken.join('|'));
  // spell it, mid-dictation: spelled, flow stays open
  check('spell ask consumed', T._feedbackHandle('spell it') === true);
  check('address spelled letter by letter',
    spoken.some((s) => /a, i, n, s, h, o, p, dot, a, c, c, e, s, s, i, b, l, e, at gmail, dot, com/.test(s)), spoken.join('|'));
  check('still dictating after spelling', T._pendingFeedback() && T._pendingFeedback().stage === 'dictate');
  T._feedbackHandle('the voice is too fast');
  check('read back after spelling detour', spoken.some((s) => /You said: the voice is too fast/.test(s)));
  // spell ask at confirm stage too
  check('spell ask at confirm consumed', T._feedbackHandle("what's the email") === true);
  check('still confirming after spelling', T._pendingFeedback() && T._pendingFeedback().stage === 'confirm');
  T._feedbackHandle('yes');
  await flush();
  check('saved honestly, never claimed emailed',
    spoken.some((s) => /^Saved\. Thank you/.test(s)) && !spoken.some((s) => /^Sent\./.test(s)), spoken.join('|'));
  check('feedback posted with exact words', fetchLog.length === 1 && fetchLog[0].body.text === 'the voice is too fast');
}
{
  // dictation that merely mentions email is not hijacked as a spell ask
  const T = freshPage();
  T.startFeedback();
  T._feedbackHandle('my email to the store never arrived');
  check('dictation mentioning email kept as feedback',
    spoken.some((s) => /You said: my email to the store never arrived/.test(s)), spoken.join('|'));
  T._feedbackHandle('cancel');
}

// ---- standalone "what's your email?" ----
{
  const T = freshPage();
  check('standalone email question answered', T._emailAddressCommand("what's your email?") === true);
  check('standalone answer has address + spelling + feedback offer',
    spoken.some((s) => /ainshop\.accessible@gmail\.com/.test(s)) &&
    spoken.some((s) => /a, i, n, s, h, o, p, dot/.test(s)) &&
    spoken.some((s) => /say send feedback/.test(s)), spoken.join('|'));
  check('how do I email you answered', T._emailAddressCommand('how do I email you') === true);
  check('product search not stolen', T._emailAddressCommand('find me an email app') === false);
  check('shoe search not stolen', T._emailAddressCommand('red shoes size 10') === false);
}

// ---- right email everywhere: zero old address ----
{
  const roots = [
    path.join(dir, '..', '..', 'ain-shop-shared'),
    path.join(dir, '..', '..', 'ain-shop-v30-fixed-test'),
    path.join(dir, '..', '..', 'ain-shop-android-test'),
    path.join(dir, '..', '..', 'ain-shop-android-app'),
  ];
  const oldHits = [];
  const walk = (d) => {
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      if (e.name === 'node_modules' || e.name === '.git') continue;
      const p = path.join(d, e.name);
      if (e.isDirectory()) walk(p);
      else if (/\.(js|html|json|md|py|kt|xml|txt)$/.test(e.name)) {
        const s = fs.readFileSync(p, 'utf8');
        if (s.includes('ainshop.corrections@mail.tab.bot') || s.includes('tab dot bot')) oldHits.push(p);
      }
    }
  };
  roots.forEach(walk);
  check('zero old email address in shared + test copy + Android', oldHits.length === 0, oldHits.join(','));
  const corr = read('corrections.js');
  check('corrections EMAIL is the shop Gmail', corr.includes("var EMAIL = 'ainshop.accessible@gmail.com'"));
  check('corrections spoken form is the shop Gmail', corr.includes("return 'ainshop dot accessible at gmail dot com'"));
  const ai = read('ai.js');
  check('live call told the address + spelling', ai.includes('ainshop.accessible@gmail.com') && ai.includes('a i n s h o p dot a c c e s s i b l e at gmail dot com'));
  check('worker feedback recipient unchanged', W.FEEDBACK_TO === 'ainshop.accessible@gmail.com');
}

// ---- build bump ----
check('build 119 in both pbxproj locations', (pbxSrc.match(/CURRENT_PROJECT_VERSION = 119;/g) || []).length === 2);
check('no build 118 left in pbxproj', !/CURRENT_PROJECT_VERSION = 118;/.test(pbxSrc));

console.log('\n' + pass + '/' + (pass + fail) + ' passed');
process.exit(fail ? 1 : 0);
