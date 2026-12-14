// Build 118: narrate the hunt (real progress only), voice feedback
// email, screen layout (greeting/More options/fixed talk/2x2 grid/
// grouped rotor headings), buywalk one-voice, savings tally (real
// records only), price-drop watch (real drop only), top-3 order
// (name, price, real rating), double-check before add.
// Run: node tests/test-build118.mjs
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

// ---- narration: real progress only ----
{
  const T = freshPage();
  T._huntStart('red shoes', 42);
  await advance(2400);
  check('spec-hit total narrated (real count)', spoken.some((s) => s === 'Found 42 so far. Checking the best prices.'), spoken.join('|'));
  await advance(7000);
  check('still-checking line while pending', spoken.some((s) => s === 'Still checking more stores.'));
  T._huntStop();
  const n = spoken.length;
  await advance(30000);
  check('barge-in/stop ends narration', spoken.length === n);
}
{
  const T = freshPage();
  T._huntStart('red shoes', 0);   // no exact-match hit: no number may be spoken
  await advance(5000);
  check('no invented count without a real total', !spoken.some((s) => /found \d/i.test(s)), spoken.join('|'));
  T._huntStop();
}
{
  const T = freshPage();
  T._huntPartial({ partial: true, total: 4, products: [{ price: 34.99, store: 'Target' }, { price: 39.99, store: 'Walmart' }],
    progress: { stores_pending: ['Best Buy', 'Costco'] } });
  await advance(10000);
  check('partial narration: real pending stores + real best price',
    spoken.some((s) => s === 'Still checking Best Buy and Costco. Best so far $34.99 at Target.'), spoken.join('|'));
  T._huntStop();
  const n = spoken.length;
  await advance(20000);
  check('no narration after full list/stop', spoken.length === n);
}
{
  // worker progressOf: names from the plan, done/pending from real legs
  const web = { plan: [{ deep: true, domains: ['walmart.com'] }, { deep: true, domains: ['target.com'] }, { big: true }],
    legsDone: [0], incomplete: 1 };
  const p = W.progressOf(web);
  check('progressOf pending store is the unfinished leg', p.stores_pending.join() === 'Target' && p.stores_done === 1 && p.stores_total === 2, JSON.stringify(p));
}

// ---- voice feedback email ----
{
  const T = freshPage();
  check('trigger: send feedback', T._feedbackTrigger('send feedback'));
  check('trigger: I want email', T._feedbackTrigger('I want email'));
  check('trigger: Hebrew', T._feedbackTrigger('שלח משוב'));
  check('trigger: Spanish', T._feedbackTrigger('enviar un comentario'));
  check('not a trigger: product search', !T._feedbackTrigger('find me feedback speakers'));
  fetchReply = { ok: true, sent: true, stored: true };
  T.startFeedback();
  check('dictate prompt spoken', spoken.some((s) => /Tell me your feedback/.test(s)));
  check('dictation consumed', T._feedbackHandle('the search for shoes was slow') === true);
  check('read back before sending', spoken.some((s) => /You said: the search for shoes was slow/.test(s)));
  check('nothing sent before yes', fetchLog.length === 0);
  T._feedbackHandle('yes');
  await flush();
  check('sent to /api/feedback with exact words', fetchLog.length === 1 && fetchLog[0].url === '/api/feedback' && fetchLog[0].body.text === 'the search for shoes was slow');
  check('confirm aloud when sent', spoken.some((s) => /^Sent\. Thank you/.test(s)), spoken.join('|'));
}
{
  const T = freshPage();
  fetchReply = { ok: true, sent: false, stored: true };
  T.startFeedback();
  T._feedbackHandle('add a bigger button please');
  T._feedbackHandle('send it');
  await flush();
  check('stored-only is honest (no fake "sent")', spoken.some((s) => /^Saved\. Thank you/.test(s)) && !spoken.some((s) => /^Sent\./.test(s)), spoken.join('|'));
}
{
  const T = freshPage();
  T.startFeedback();
  T._feedbackHandle('never mind this');
  T._feedbackHandle('cancel');
  await flush();
  check('cancel path sends nothing', fetchLog.length === 0 && spoken.some((s) => /cancelled/.test(s)));
}
{
  const T = freshPage();
  globalThis.fetch = () => Promise.reject(new Error('offline'));
  T.startFeedback();
  T._feedbackHandle('the voice is too fast');
  T._feedbackHandle('yes');
  await flush();
  check('failure is honest and words kept', spoken.some((s) => /kept your words/.test(s)) &&
    globalThis.localStorage.getItem('bain:feedback-pending') === 'the voice is too fast', spoken.join('|'));
}
check('feedback address is ainshop.accessible@gmail.com', W.FEEDBACK_TO === 'ainshop.accessible@gmail.com');
check('cleanFeedback trims/caps', W.cleanFeedback({ text: '  hi\nthere  ', lang: 'en' }).text === 'hi there');

// ---- layout: labels, headings, grid ----
for (const [id, label] of [['moreBtn', 'More options'], ['talk', 'Talk to AIN Shop'], ['camBtn', 'Take a picture'],
  ['listBtn', 'Shopping list'], ['askBtn', 'Ask a question'], ['shareBtn', 'Share'],
  ['cartBtn', 'My cart'], ['familyBtn', 'Family list'], ['histBtn', 'Buy again'], ['watchBtn', 'Price watches'],
  ['fbBtn', 'Email us feedback'], ['helpBtn', 'Help']]) {
  check('button #' + id + ' present with label', indexSrc.includes('id="' + id + '"') && indexSrc.includes(label));
}
for (const h of ['grpShopH">My shopping', 'grpStoresH">Stores and deals', 'grpHelpH">Help and feedback']) {
  check('rotor heading ' + h, indexSrc.includes('<h2 id="' + h + '</h2>'));
}
check('status + hunt box above talk button',
  indexSrc.indexOf('id="status"') < indexSrc.indexOf('id="talk"') && indexSrc.indexOf('id="huntBox"') < indexSrc.indexOf('id="talk"'));
check('greeting line present', indexSrc.includes('id="greetLine"'));
check('menu.js wires every new button', ['moreBtn', 'listBtn', 'askBtn', 'shareBtn', 'cartBtn', 'familyBtn', 'histBtn', 'watchBtn', 'fbBtn', 'helpBtn']
  .every((id) => menuSrc.includes("on('" + id + "'")));
check('savings + menu scripts loaded', indexSrc.includes('savings.js') && indexSrc.includes('menu.js'));

// ---- buywalk one-voice + double-check ----
check('buywalk say() routes via turntalk (native) first',
  buySrc.indexOf('BAIN_TURNTALK') >= 0 && buySrc.indexOf('T.speak(text)') < buySrc.indexOf('c.speak(text)'));
check('double-check before add (name/price/rating/store + Add it?)',
  /Add it\?/.test(buySrc) && buySrc.includes("' stars'"));

// ---- savings tally: real records only ----
{
  freshPage();
  const SV = globalThis.BAIN_SAVINGS;
  check('no records -> no line (no fake zero)', SV.line() === null && SV.totalThisMonth() === 0);
  check('zero/negative/invented amounts refused', SV.record(0, 'x') === false && SV.record(-5, 'x') === false && SV.record('abc', 'x') === false);
  check('real saving recorded', SV.record(10.5, 'shoes') === true && SV.totalThisMonth() === 10.5);
  check('tally only grows', SV.record(2, 'hat') === true && SV.totalThisMonth() === 12.5);
  check('line speaks the real total', SV.line() === "You've saved $12.50 this month.", SV.line());
}

// ---- price-drop watch: real drop only ----
{
  freshPage();
  eval(read('watchlist.js'));
  const WA = globalThis.BAIN_WATCH;
  check('watch: lower fresh price = drop', WA.priceChange(50, 40, null).change === 'drop');
  check('watch: same price = no drop', WA.priceChange(50, 50, null).change === 'same');
  check('watch: higher price = up, never a drop', WA.priceChange(50, 60, null).change === 'up');
  check('watch: no price = unknown, never a drop', WA.priceChange(50, null, null).change === 'unknown');
  check('watch: first sighting is not a drop', WA.priceChange(null, 40, null).change === 'found');
  check('watch: cached answers refused (fresh only)', read('watchlist.js').includes("j.cached"));
}

// ---- top-3 order: name, price, real rating, store ----
{
  const say = composeSearchSpeech([
    { short_name: 'Nike shoes', price: 59.99, rating: 4.5, store: 'Walmart' },
    { short_name: 'Adidas shoes', price: 49.99, store: 'Target' },
  ], 2, 'shoes', false);
  check('top-3: name, price, rating, store', say.includes('1. Nike shoes, $59.99, 4.5 stars at Walmart.'), say);
  check('top-3: no rating invented when absent', say.includes('2. Adidas shoes, $49.99 at Target.') && !/Adidas[^.]*stars/.test(say), say);
  freshPage();
  eval(read('pricespeech.js'));
  const line = globalThis.BAIN_PRICESPEECH.speakProduct({ title: 'Nike shoes', price: 59.99, rating: 4.5, in_stock: true, store: 'Walmart' }, 1, 3);
  check('pricespeech order name/price/rating', line.indexOf('Nike shoes') < line.indexOf('$59.99') && line.indexOf('$59.99') < line.indexOf('4.5 stars'), line);
}

// ---- build bump ----
check('build 121 in both pbxproj locations', (pbxSrc.match(/CURRENT_PROJECT_VERSION = 121;/g) || []).length === 2);

console.log('\n' + pass + '/' + (pass + fail) + ' passed');
process.exitCode = fail ? 1 : 0;
