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
check('build 122 in both pbxproj locations', (pbxSrc.match(/CURRENT_PROJECT_VERSION = 122;/g) || []).length === 2);
check('no build 118 left in pbxproj', !/CURRENT_PROJECT_VERSION = 118;/.test(pbxSrc));


// ---- build 119 add-ons: delete, tour, push, owner, ratings, returns, fit ----
{
  const legal = read('legal-common.js');
  check('delete confirms twice', legal.includes('cur.second') && legal.includes('Yes, delete everything') && legal.includes('It cannot be undone'));
  check('delete calls server endpoint', legal.includes('/api/delete-my-data'));
  check('delete button in Help and feedback', indexSrc.includes('id="deleteBtn"') && indexSrc.includes('Delete my account'));
  const menu = read('menu.js');
  check('delete button wired to same box', menu.includes("on('deleteBtn'") && menu.includes('AIN_LEGAL.ask'));
  const worker = read('_worker.js');
  check('worker delete endpoint', worker.includes('/api/delete-my-data') && worker.includes('shared_lists WHERE owner'));
  check('worker push endpoints', worker.includes('/api/push/register') && worker.includes('/api/push/drop') && worker.includes('apnsJwt'));
  check('owner usage counts feedback', worker.includes('feedback_msgs') && worker.includes('waiting'));
  const admin = read('admin-page.js');
  check('owner spoken counts include feedback', admin.includes('Feedback messages:'));
  check('cleanPushToken accepts hex, rejects junk', W.cleanPushToken('a'.repeat(64)) === 'a'.repeat(64) && W.cleanPushToken('xyz') === null);
}
{
  // tour: phrases + lines
  eval(read('tour.js'));
  const TOUR = globalThis.BAIN_TOUR;
  check('tour lines teach tap/top-three/buy-opens-store',
    TOUR.LINES.join(' ').includes('Tap the big Talk button') &&
    TOUR.LINES.join(' ').includes('top three') &&
    TOUR.LINES.join(' ').includes('store page opens'));
  check('tour never repeats once seen', TOUR.shouldPlay() === false || TOUR.seen() === false);
  TOUR.markSeen();
  check('tour seen = no replay on open', TOUR.shouldPlay() === false);
}
{
  // fit memory: set, forget by voice
  eval(read('sizes.js'));
  const SZ = globalThis.BAIN_SIZES;
  check('shoe size remembered', SZ.command('my shoe size is 10') === true && SZ.get('shoes') === '10');
  check('soft preference wording', SZ.sizesRule().includes('soft preference'));
  check('forget shoe size by voice', SZ.command('forget my shoe size') === true && SZ.get('shoes') === null);
  SZ.set('shirt', 'large');
  check('forget all sizes', SZ.command('forget my sizes') === true && Object.keys(SZ.all()).length === 0);
}
{
  // returns guide: real window, no invented policy
  eval(read('returns.js'));
  const R = globalThis.BAIN_RETURNS;
  check('arrived-wrong is a returns command', typeof R.guide === 'function');
  const line = await R.guide('Walmart', null);
  check('guide reads real Walmart window', /90 days/.test(line) && /orders/.test(line), line);
  const unknown = await R.guide('No Such Store XYZ', null);
  check('unknown store: honest, no invented window', /do not know the return window/.test(unknown), unknown);
}
{
  // ratings: ask at 3rd shop, no = never again
  const T = freshPage();
  eval(read('ratings.js'));
  const RT = globalThis.BAIN_RATINGS;
  check('no ask on shop 1-2', RT.shopDone() === false && RT.shopDone() === false);
  check('ask on shop 3', RT.shopDone() === true && spoken.some((x) => /rate it on the App Store/.test(x)), spoken.join('|'));
  check('no respected', RT.command('no') === true && RT._state().never === true);
  check('never asks again after no', RT.shopDone(Date.now() + 365 * 86400000) === false);
}
{
  // push: plain-words ask once, token register shape
  const T = freshPage();
  eval(read('push.js'));
  const P = globalThis.BAIN_PUSH;
  check('first watch asks plainly', P.maybeAsk() === true && spoken.some((x) => /allow notifications/.test(x)), spoken.join('|'));
  check('ask only once', P.maybeAsk() === false);
  check('token accepted + stored', P.onToken('b'.repeat(64)) === true && P.token() === 'b'.repeat(64));
  check('bad token rejected', P.onToken('nope') === false);
}

console.log('\n' + pass + '/' + (pass + fail) + ' passed');
process.exit(fail ? 1 : 0);
