// Build 123 (Dec 14, 2026 11:00 PM test video): "cotton linens" heard
// as "cartoons"; diagnostic buf/rms text on screen; overlapping text
// layers; correction "I said ... cotton linens 100% queen size bed
// pillows, two" -> "No products found", then silent Listening.
// Local only, no network, no live spend.
// Run: node tests/test-build123.mjs
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
import { relaxedSearchQueries, normalizeSpokenQuery } from '../site/attributes.js';
import { correctionText } from '../site/turnvoice.js';
import { searchFeedCandidates } from '../site/searchcore.js';
import * as W from '../site/_worker.js';

const dir = path.dirname(fileURLToPath(import.meta.url));
const webDir = path.join(dir, '..', '..', 'ain-shop-shared', 'web');
const filesDir = path.join(dir, '..', '..');
const src = (f) => fs.readFileSync(path.join(webDir, f), 'utf8');
const read = (f) => fs.readFileSync(path.join(filesDir, f), 'utf8');

let pass = 0, fail = 0;
function check(name, cond, extra) {
  if (cond) { pass++; console.log('PASS ' + name); }
  else { fail++; console.log('FAIL ' + name + (extra !== undefined ? ' :: ' + JSON.stringify(extra) : '')); }
}
const flush = async () => { for (let i = 0; i < 16; i++) await Promise.resolve(); };

// ---- 1. Contextual strings: shopping vocabulary on both phones ----
{
  const swift = read('ain-shop-ios-wrapper/AINShop/WebView.swift');
  for (const phrase of ['cotton linens', '100% cotton linens', 'queen size linens', 'bed pillows',
    'queen size', 'king size', 'Walmart', 'Target', 'Home Depot', 'Nike', 'I said', 'I meant']) {
    check(`iOS contextual phrases include "${phrase}"`, swift.includes(`"${phrase}"`));
  }
  check('iOS contextual phrases applied to both engines',
    swift.includes('context.contextualStrings = [.general: Self.contextualPhrases]') &&
    swift.includes('request.contextualStrings = Self.contextualPhrases'));
  check('iOS wrapper no longer loads ?diag=1', !swift.includes('URLQueryItem(name: "diag"'));
  const kt = read('ain-shop-android-app/app/src/main/java/com/ainshop/app/voice/SpeechEngine.kt');
  check('Android biasing strings include cotton linens + stores',
    kt.includes('"cotton linens"') && kt.includes('EXTRA_BIASING_STRINGS') && kt.includes('"Walmart"'));
  const pbx = read('ain-shop-ios-wrapper/AINShop/AINShop.xcodeproj/project.pbxproj');
  check('build number 125 in both pbxproj places',
    (pbx.match(/CURRENT_PROJECT_VERSION = 125;/g) || []).length === 2 &&
    !pbx.includes('CURRENT_PROJECT_VERSION = 122;'));
}

// ---- 2. Correction parsing: X only, never merged ----
{
  check('"I said ..." returns only the corrected words',
    correctionText("I said I'm looking for cotton linens 100% queen size bed pillows, two") ===
    "I'm looking for cotton linens 100% queen size bed pillows, two");
  check('"No, I meant red shoes" -> red shoes', correctionText('No, I meant red shoes') === 'red shoes');
  check('plain request is not a correction', correctionText('cotton linens') === null);
  check('worker cleanQuery strips the correction prefix',
    W.cleanQuery({ query: 'I said cotton linens queen' }).query === 'cotton linens queen');
  check('worker exports relaxedSearchQueries', typeof W.relaxedSearchQueries === 'function');
}

// ---- 3. Modifier relaxation: never zero when broader has products ----
{
  const q = 'cotton linens 100% queen size bed pillows two';
  const variants = relaxedSearchQueries(q);
  check('relaxation drops quantity first', variants[0] === '100% cotton linens bed pillows queen', variants);
  check('relaxation then drops pillows, keeps queen', variants[1] === '100% cotton linens queen', variants);
  check('relaxation then drops queen', variants[2] === '100% cotton linens', variants);
  check('relaxation reaches plain cotton linens', variants.includes('cotton linens'), variants);
  check('relaxation never repeats the original',
    !variants.some((v) => v.toLowerCase() === normalizeSpokenQuery(q).toLowerCase()), variants);
  check('quantity pack relaxes', relaxedSearchQueries('socks pack of 6')[0] === 'socks');
  check('size+quantity relax stepwise',
    relaxedSearchQueries('black leather running shoes size 10 two').includes('black leather running shoes'));
  // The broader query really returns linens (not furniture) locally.
  const feed = [
    { title: 'King Platform Bed Frame with Headboard', store: 'FeedStore', price: null, category: 'Furniture > Beds', url: 'https://example.com/frame', source: 'feed' },
    { title: 'Queen 100% Cotton Bed Linens Set White', store: 'Target', price: 49, category: 'Home > Bedding', url: 'https://example.com/linens', source: 'feed' },
    { title: 'Cotton Bed Sheets Queen', store: 'Walmart', price: 39, category: 'Home > Bedding', url: 'https://example.com/sheets', source: 'feed' },
  ];
  const r = searchFeedCandidates('100% cotton linens queen', feed.map((c) => ({ ...c })), { maxN: 10 });
  check('broader linens query returns real linens first',
    /Linens|Sheets/.test((r.results[0] || {}).title || ''), r.results.map((x) => x.title));
  check('broader linens query returns no bed frame',
    !r.results.some((x) => /Bed Frame/.test(x.title)), r.results.map((x) => x.title));
  const worker = src('_worker.js');
  check('worker relaxes zero results (cheap probe, then normal search)',
    worker.includes('async function shopSearchOnce') && worker.includes('speculative: true, broad_ok: true') &&
    worker.includes('relaxed_from') && worker.includes('I widened that search to'));
  check('worker never relaxes fresh/speculative/clarify',
    worker.includes('b.speculative === true || b.fresh === true') && worker.includes('j.clarify'));
}

// ---- 4. Layout: own areas, no overlap markers ----
{
  const css = src('styles.css');
  check('page scroll area ends above the dock', /main \{[^}]*margin-bottom: var\(--dock-h\)/.test(css));
  check('caption bar has its own fixed height', /#captionBar \{ height: var\(--caption-h\)/.test(css));
  check('status wraps with room, never clipped', /#status \{ line-height: 1\.25; padding-top: 6px; overflow: visible/.test(css));
  check('Shrink is an in-flow row, not an overlay', /#miniShrinkBtn \{ display: block; position: static/.test(css));
  check('mini player sits above the dock', /\.miniPlayer \{ bottom: calc\(var\(--dock-h\)/.test(css));
  const html = src('pages/index.html');
  check('caption bar is its own element before the talk card',
    html.indexOf('id="captionBar"') > 0 && html.indexOf('id="captionBar"') < html.indexOf('id="talk"'));
  const tt = src('turntalk.js');
  check('no diagnostic overlay text can reach the status',
    !tt.includes("status('Native '") && tt.includes('var DIAG = false;'));
  check('diagnostic upload to server kept', tt.includes("key: 'native-diag'") && tt.includes('/api/ai/fail'));
}

// ---- turntalk page harness ----
function fakeTimers() {
  let now = 0, seq = 0;
  const timers = new Map();
  return {
    setTimeout: (fn, ms) => { const id = ++seq; timers.set(id, { fn, at: now + (ms || 0) }); return id; },
    clearTimeout: (id) => timers.delete(id),
    setInterval: (fn, ms) => { const id = ++seq; timers.set(id, { fn, at: now + (ms || 0), every: ms || 0 }); return id; },
    clearInterval: (id) => timers.delete(id),
    advance: async (ms) => {
      const target = now + ms;
      for (;;) {
        let nextId = null, next = null;
        for (const [id, t] of timers) if (t.at <= target && (!next || t.at < next.at)) { next = t; nextId = id; }
        if (!next) break;
        if (next.every) next.at = now + next.every; else timers.delete(nextId);
        now = Math.max(now, next.at);
        next.fn();
        await flush();
      }
      now = target;
      await flush();
    },
  };
}
function turnPage(opts = {}) {
  const timers = fakeTimers();
  const store = { 'bain:name': JSON.stringify({ name: 'Nati', asked: true, at: 1 }) };
  const ls = {
    getItem: (k) => (k in store ? store[k] : null),
    setItem: (k, v) => { store[k] = String(v); },
    removeItem: (k) => { delete store[k]; },
  };
  const spoken = [], nativePosts = [], fetches = [], statuses = [], beacons = [];
  const els = { talkLabel: { textContent: '' }, heard: { textContent: '' } };
  const sb = { console, JSON, Math, Date, Promise, Object, Array, String, Number, RegExp, Error,
    AbortController, Blob,
    setTimeout: timers.setTimeout, clearTimeout: timers.clearTimeout,
    setInterval: timers.setInterval, clearInterval: timers.clearInterval,
    localStorage: ls, location: { search: '?diag=1' },
    navigator: { userAgent: 'NodeTest', sendBeacon: (url, body) => { beacons.push({ url, body }); return true; } },
    document: {
      readyState: 'complete',
      getElementById: (id) => els[id] || null,
      body: { classList: { add() {}, remove() {}, contains: () => false }, dataset: {} },
      documentElement: { getAttribute: () => 'en' },
      addEventListener: () => {},
    },
    speechSynthesis: { speaking: false, pending: false, getVoices: () => [], speak: () => {}, cancel: () => {} },
    SpeechSynthesisUtterance: class { constructor(t) { this.text = t; } },
    MutationObserver: class { observe() {} disconnect() {} },
    fetch: (url, o) => {
      fetches.push({ url, body: JSON.parse(o.body), signal: o.signal || null });
      if (opts.fetch) return opts.fetch(url, o, fetches.length);
      return Promise.resolve({ json: () => Promise.resolve({ say: 'ok', command: 'none', idle_s: 18 }) });
    },
  };
  sb.window = sb; sb.globalThis = sb;
  sb.BAIN_APP = { S: { lang: 'en', results: [], shown: 0 },
    status: (t) => statuses.push(String(t)), announce() {}, render() {} };
  sb.BAIN_AI = { active: () => false, ui: () => { els.talkLabel.textContent = 'Tap to talk'; }, toggle: () => {} };
  sb.BAIN_INTENT = { noise: () => false, quick: () => null, speed: () => null };
  sb.BAIN_AWAKE = { on: () => {}, poke: () => {}, state: () => ({ want: false }) };
  sb.webkit = { messageHandlers: {
    ainActive: { postMessage: () => {} },
    ainNativeListen: { postMessage: (m) => { nativePosts.push(m); if (m && m.action === 'speak') spoken.push(m.text); } },
  } };
  vm.createContext(sb);
  vm.runInContext(src('name.js'), sb, { filename: 'name.js' });
  vm.runInContext(src('turntalk.js'), sb, { filename: 'turntalk.js' });
  const T = sb.BAIN_TURNTALK, NATIVE = sb.BAIN_NATIVE_LISTEN;
  const endSpeech = () => {
    const m = [...nativePosts].reverse().find((x) => x.action === 'speak');
    if (m) NATIVE.onSpeech({ id: m.id, state: 'ended' });
  };
  const startSpeech = () => {
    const m = [...nativePosts].reverse().find((x) => x.action === 'speak');
    if (m) NATIVE.onSpeech({ id: m.id, state: 'started' });
  };
  return { sb, T, NATIVE, spoken, nativePosts, fetches, statuses, beacons, els, timers, endSpeech, startSpeech };
}

// ---- 5. No diagnostic overlay even with ?diag=1; upload still happens ----
{
  const p = turnPage();
  p.NATIVE.onSplashTap(); p.NATIVE.onStarted({ engine: 'speech-analyzer' });
  p.T._nativeDiagnostic({ stage: 'endpoint', buffers: 90, maxRMS: '0.2210', results: 8 });
  p.T._nativeDiagnostic({ stage: 'summary', buffers: 90, maxRMS: '0.2210', results: 9 });
  check('no buf/rms/res text in any status line',
    !p.statuses.some((s) => /buf=|rms=|res=/.test(s)), p.statuses);
  check('diagnostics still upload to the server', p.beacons.length >= 2 && p.beacons[0].url === '/api/ai/fail', p.beacons.length);
  check('status says plain Listening', p.statuses.includes('Listening…'), p.statuses);
}

// ---- 6. Correction cancels the wrong search, searches X only ----
{
  const resolvers = [];
  const p = turnPage({ fetch: () => new Promise((resolve) => resolvers.push(resolve)) });
  p.NATIVE.onSplashTap(); p.NATIVE.onStarted({ engine: 'speech-analyzer' }); p.endSpeech();
  p.NATIVE.onResult({ text: "Hello, I'm looking for cartoons", isFinal: true, engine: 'speech-analyzer' });
  await flush();
  check('wrong search started', p.fetches.length === 1 && /cartoons/.test(p.fetches[0].body.text), p.fetches);
  p.NATIVE.onResult({ text: "I said I'm looking for cotton linens 100% queen size bed pillows, two", isFinal: true, engine: 'speech-analyzer' });
  await flush();
  check('correction starts a fresh search', p.fetches.length === 2, p.fetches.map((f) => f.body.text));
  check('corrected search contains only the corrected words',
    /cotton linens/.test(p.fetches[1].body.text) && !/cartoons/.test(p.fetches[1].body.text) &&
    !/^I said/.test(p.fetches[1].body.text), p.fetches[1].body.text);
  check('wrong in-flight search was aborted', !!(p.fetches[0].signal && p.fetches[0].signal.aborted));
  check('card says Searching during the corrected search', /Searching/.test(p.els.talkLabel.textContent), p.els.talkLabel.textContent);
  // The wrong answer lands late — it must never be spoken or shown.
  resolvers[0]({ json: () => Promise.resolve({ command: 'search', say: 'Found cartoons.',
    search: { products: [{ title: 'Cartoon DVD', price: 9, store: 'Target' }], total: 1, query: 'cartoons' }, idle_s: 18 }) });
  await flush();
  check('stale wrong answer never spoken', !p.spoken.some((s) => /[Cc]artoon/.test(s)), p.spoken);
  resolvers[1]({ json: () => Promise.resolve({ command: 'search',
    say: 'I widened that search to 100% cotton linens queen. Found 2 results for 100% cotton linens queen. 1. Cotton Linens, $24.99 at Target.',
    search: { products: [{ title: 'Cotton Linens Queen', short_name: 'Cotton Linens', price: 24.99, store: 'Target' }], total: 2, query: '100% cotton linens queen' }, idle_s: 18 }) });
  await flush();
  check('corrected results read aloud', p.spoken.some((s) => /Cotton Linens/.test(s) && /\$24\.99/.test(s)), p.spoken);
  check('card says Speaking while reading results', /Speaking/.test(p.els.talkLabel.textContent), p.els.talkLabel.textContent);
}

// ---- 7. After speaking: prompt, then back to Tap to talk ----
{
  const p = turnPage();
  p.NATIVE.onSplashTap(); p.NATIVE.onStarted({ engine: 'speech-analyzer' }); p.endSpeech();
  p.T._speakChecked('I found 2 results. 1. Cotton Linens, $24.99 at Target.');
  p.startSpeech();
  check('card says Speaking while she talks', /Speaking/.test(p.els.talkLabel.textContent), p.els.talkLabel.textContent);
  p.endSpeech();
  check('card back to Listening after the answer', /Listening/.test(p.els.talkLabel.textContent), p.els.talkLabel.textContent);
  await p.timers.advance(3999);
  check('no prompt before 4 silent seconds', !p.spoken.some((s) => /What else/.test(s)), p.spoken);
  await p.timers.advance(2);
  check('one short prompt after 4 silent seconds', p.spoken.some((s) => /What else would you like to find/.test(s)), p.spoken);
  p.endSpeech();
  await p.timers.advance(7001);
  check('returns to Tap to talk instead of silent Listening',
    p.T.active() === false && /Tap to talk/.test(p.els.talkLabel.textContent), p.els.talkLabel.textContent);
}
// A word from him cancels the prompt/auto-stop.
{
  const p = turnPage();
  p.NATIVE.onSplashTap(); p.NATIVE.onStarted({ engine: 'speech-analyzer' }); p.endSpeech();
  p.T._speakChecked('I found 2 results.');
  p.endSpeech();
  p.NATIVE.onResult({ text: 'red shoes', isFinal: false, engine: 'speech-analyzer' });
  await p.timers.advance(12000);
  check('his words cancel the prompt and auto-stop',
    !p.spoken.some((s) => /What else/.test(s)) && p.T.active() === true, p.spoken);
}

console.log(`\nbuild123: ${pass} pass, ${fail} fail`);
process.exit(fail ? 1 : 0);
