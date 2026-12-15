// Build 122 chunk B (web conversation/layout), Dec 14 night test:
// no name greeting; she asks/interrupts before he finishes; results
// found but not read aloud; garbled "home 100 cut in minutes"
// searched; Listening card covering the screen, captions clipped,
// language button "En…", grid invisible; live call silent with a
// frozen "Listening" card. NO live searches, NO network.
// Run: node tests/test-build122-web.mjs
import fs from 'fs';
import path from 'path';
import vm from 'vm';
import { fileURLToPath } from 'url';

const dir = path.dirname(fileURLToPath(import.meta.url));
const webDir = path.join(dir, '..', '..', 'ain-shop-shared', 'web');
const siteDir = path.join(dir, '..', 'site');
const src = (f) => fs.readFileSync(path.join(webDir, f), 'utf8');

let pass = 0, fail = 0;
function check(name, cond, extra) {
  if (cond) { pass++; console.log('PASS ' + name); }
  else { fail++; console.log('FAIL ' + name + (extra ? ' — ' + extra : '')); }
}
const flush = async () => { for (let i = 0; i < 12; i++) await Promise.resolve(); };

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
function storeOf(init) {
  const store = { ...(init || {}) };
  return { store, ls: {
    getItem: (k) => (k in store ? store[k] : null),
    setItem: (k, v) => { store[k] = String(v); },
    removeItem: (k) => { delete store[k]; },
    clear: () => { for (const k of Object.keys(store)) delete store[k]; },
  } };
}

// ---------- name.js: ask once, skip respected, deflected ask recovered ----------
function namePage(init) {
  const { store, ls } = storeOf(init);
  const sb = { console, JSON, Math, Date, localStorage: ls };
  sb.window = sb; sb.globalThis = sb;
  vm.createContext(sb);
  vm.runInContext(src('name.js'), sb, { filename: 'name.js' });
  return { N: sb.BAIN_NAME, store };
}
{
  const { N } = namePage();
  check('fresh phone should ask the name', N.shouldAsk() === true);
  N.noteAsk();
  check('one deflected ask still allows one re-ask', N.shouldAsk() === true);
  N.noteAsk();
  check('asks stop after two', N.shouldAsk() === false);
}
{
  const { N } = namePage();
  N.saveSkip();
  check('explicit skip is respected forever', N.shouldAsk() === false && N.skipped() === true);
}
{
  // legacy record from before build 122: asked once, no name, no skip flag
  const { N } = namePage({ 'bain:name': JSON.stringify({ name: null, asked: true, at: 1 }) });
  check('legacy deflected ask is recovered once', N.shouldAsk() === true);
  N.noteAsk();
  check('recovered ask does not nag forever', N.shouldAsk() === false);
}
{
  const { N } = namePage();
  N.save('Nati');
  check('saved name greets by name, no more asking',
    N.shouldAsk() === false && /Hi Nati/.test(N.greetLine('en')));
}

// ---------- turntalk page ----------
function turnPage(opts = {}) {
  const timers = fakeTimers();
  const { store, ls } = storeOf(opts.store);
  const spoken = [], nativePosts = [], fetches = [];
  const els = { talkLabel: { textContent: '' }, heard: { textContent: '' } };
  const sb = { console, JSON, Math, Date, Promise, Object, Array, String, Number, RegExp, Error,
    setTimeout: timers.setTimeout, clearTimeout: timers.clearTimeout,
    setInterval: timers.setInterval, clearInterval: timers.clearInterval,
    localStorage: ls, location: { search: '' },
    navigator: { userAgent: 'NodeTest' },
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
      fetches.push({ url, body: JSON.parse(o.body) });
      if (opts.fetch) return opts.fetch(url, o);
      return Promise.resolve({ json: () => Promise.resolve({ say: 'I found 5 red shoes.', command: 'search', search: { products: [], total: 5, query: 'red shoes' }, idle_s: 18 }) });
    },
  };
  sb.window = sb; sb.globalThis = sb;
  sb.BAIN_APP = { S: { lang: 'en', results: [], shown: 0 }, status() {}, announce() {}, render() {} };
  sb.BAIN_AI = { active: () => false, ui: () => {}, toggle: () => {} };
  sb.BAIN_INTENT = { noise: () => false, quick: () => null, speed: () => null };
  sb.BAIN_AWAKE = { on: () => {}, poke: () => {}, state: () => ({ want: false }) };
  sb.webkit = { messageHandlers: {
    ainActive: { postMessage: () => {} },
    ainNativeListen: { postMessage: (m) => { nativePosts.push(m); if (m && m.action === 'speak') spoken.push(m.text); } },
  } };
  if (opts.welcome) sb.BAIN_BUYWALK = { maybeWelcomeBack: () => { sb.BAIN_TURNTALK.speak('Welcome back. 2 things on your list.'); return true; } };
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
  return { sb, T, NATIVE, spoken, nativePosts, fetches, els, timers, store, endSpeech, startSpeech };
}
const nameStore = { 'bain:name': JSON.stringify({ name: 'Nati', asked: true, at: 1 }) };

// greeting by name; welcome-back queues behind it instead of replacing it
{
  const p = turnPage({ store: nameStore, welcome: true });
  p.NATIVE.onSplashTap();
  p.NATIVE.onStarted({ engine: 'speech-analyzer' });
  check('greeting by saved name is spoken first', /Hi Nati/.test(p.spoken[0] || ''), p.spoken.join('|'));
  check('welcome-back does not replace the greeting', !p.spoken.some((s) => /Welcome back/.test(s)), p.spoken.join('|'));
  p.startSpeech();
  check('greeted marked only once speech starts', !!p.sb.__bainGreetedAt);
  p.endSpeech();
  check('welcome-back speaks after the greeting ends', p.spoken.some((s) => /Welcome back/.test(s)), p.spoken.join('|'));
}
// unknown name (legacy deflected ask): asks again instead of nameless greeting
{
  const p = turnPage({ store: { 'bain:name': JSON.stringify({ name: null, asked: true, at: 1 }) } });
  check('unknown name asks once more', /What's your name/.test(p.T._listenLine()), p.T._listenLine());
}
// barge-in over the greeting stops it and drops the queue
{
  const p = turnPage({ store: nameStore, welcome: true });
  p.NATIVE.onSplashTap();
  p.NATIVE.onStarted({ engine: 'speech-analyzer' });
  p.NATIVE.onResult({ text: 'red shoes', isFinal: false, engine: 'speech-analyzer' });
  check('barge-in stops the greeting', p.nativePosts.some((m) => m.action === 'stopSpeak'));
  check('queued welcome dropped on barge-in', p.T._speechQueue().length === 0);
}

// repeat-back gate + completeness
{
  const p = turnPage({ store: nameStore });
  check('garble "home 100 cut in minutes" repeats back', p.T._needsRepeatBack('home 100 cut in minutes') === true);
  check('repeat line reads the garble back', p.T._repeatLine('home 100 cut in minutes') === 'Home 100 cut in minutes — right?');
  check('clear "cotton linens 100 percent" never repeats back', p.T._needsRepeatBack('cotton linens 100 percent') === false);
  check('clear "red shoes" never repeats back', p.T._needsRepeatBack('red shoes') === false);
  check('brand-only request still searches', p.T._needsRepeatBack('nike air max') === false);
  check('fragment still repeats back', p.T._needsRepeatBack('black skinny') === true);
  check('mid-sentence tail "for my" incomplete', p.T._completeness('red shoes for my') === 'incomplete');
  check('mid-sentence tail "under" incomplete', p.T._completeness('a jacket under') === 'incomplete');
  check('"cotton linens" complete', p.T._completeness('cotton linens') === 'complete');
}

// incomplete final held for the continuation, then merged
{
  const p = turnPage({ store: nameStore });
  p.NATIVE.onSplashTap(); p.NATIVE.onStarted({ engine: 'speech-analyzer' }); p.endSpeech();
  p.NATIVE.onResult({ text: 'I want cotton', isFinal: false, engine: 'speech-analyzer' });
  p.NATIVE.onResult({ text: 'I want cotton', isFinal: true, engine: 'speech-analyzer' });
  await flush();
  check('chopped final is held, not asked back at once',
    p.fetches.length === 0 && !p.spoken.some((s) => /right\?$/.test(s)), p.spoken.join('|'));
  p.NATIVE.onResult({ text: 'cotton linens', isFinal: true, engine: 'speech-analyzer' });
  await flush();
  const turns = p.fetches.filter((f) => f.url === '/api/ai/turn');
  check('continuation merges into one search', turns.length === 1 && /linens/.test(turns[0].body.text), JSON.stringify(turns));
}

// results always read aloud (server say missing), card Searching -> Speaking, retry once
{
  const products = [
    { title: 'Cotton Linens Queen', short_name: 'Cotton Linens', price: 24.99, store: 'Target' },
    { title: 'Linen Sheets', short_name: 'Linen Sheets', price: 39.5, store: 'Walmart' },
    { title: 'Cotton Duvet', short_name: 'Cotton Duvet', price: 49, store: 'IKEA' },
  ];
  const p = turnPage({ store: nameStore, fetch: () => Promise.resolve({ json: () => Promise.resolve({
    command: 'search', search: { products, total: 42, query: 'cotton linens' }, idle_s: 18 }) }) });
  p.NATIVE.onSplashTap(); p.NATIVE.onStarted({ engine: 'speech-analyzer' }); p.endSpeech();
  p.T.askServer('cotton linens');
  check('card says Searching while searching', /Searching/.test(p.els.talkLabel.textContent), p.els.talkLabel.textContent);
  await flush();
  const line = p.spoken.find((s) => /I found 42 results/.test(s));
  check('results read aloud: count + top three name/price/store',
    !!line && /Cotton Linens/.test(line) && /\$24\.99/.test(line) && /Target/.test(line) && /IKEA/.test(line),
    p.spoken.join('|'));
  check('card says Speaking while reading results', /Speaking/.test(p.els.talkLabel.textContent), p.els.talkLabel.textContent);
  const before = p.spoken.filter((s) => /I found 42/.test(s)).length;
  await p.timers.advance(2600);   // speech never reported started
  check('silent speech retried once', p.spoken.filter((s) => /I found 42/.test(s)).length === before + 1, p.spoken.join('|'));
  await p.timers.advance(10000);
  check('retry happens only once', p.spoken.filter((s) => /I found 42/.test(s)).length === before + 1);
}

// ack never spoken over his next sentence; progress by ~4 s when quiet
{
  let release;
  const p = turnPage({ store: nameStore, fetch: () => new Promise((r) => { release = r; }) });
  p.NATIVE.onSplashTap(); p.NATIVE.onStarted({ engine: 'speech-analyzer' }); p.endSpeech();
  p.T.askServer('cotton linens');
  p.T._noteUserSpeech('and also for the guest room', false);   // he kept talking
  await p.timers.advance(1100);
  check('no ack over his sentence', !p.spoken.some((s) => /Looking for/.test(s)), p.spoken.join('|'));
  release({ json: () => Promise.resolve({ say: 'Done.', command: 'search', search: { products: [], total: 0, query: 'x' } }) });
  await flush();
}
{
  const p = turnPage({ store: nameStore, fetch: () => new Promise(() => {}) });
  p.NATIVE.onSplashTap(); p.NATIVE.onStarted({ engine: 'speech-analyzer' }); p.endSpeech();
  p.T.askServer('cotton linens');
  await p.timers.advance(4100);
  check('spoken progress by ~4 s of searching', p.spoken.some((s) => /Still checking more stores/.test(s)), p.spoken.join('|'));
}

// ---------- ai.js: presence line + card state ----------
{
  const timers = fakeTimers();
  const { ls } = storeOf(nameStore);
  const els = { talk: { setAttribute() {} }, talkLabel: { textContent: '' }, talkHint: { textContent: '' },
    heard: { textContent: '' }, said: { textContent: '' }, announce: { textContent: '' } };
  const sb = { console, JSON, Math, Date, Promise, Object, Array, String, Number, RegExp, Error, URL, Blob,
    setTimeout: timers.setTimeout, clearTimeout: timers.clearTimeout,
    setInterval: timers.setInterval, clearInterval: timers.clearInterval,
    localStorage: ls, location: { search: '' },
    navigator: { userAgent: 'NodeTest', maxTouchPoints: 0, onLine: true, languages: ['en'] },
    document: {
      readyState: 'complete', hidden: false,
      getElementById: (id) => els[id] || null,
      createElement: () => ({ setAttribute() {}, style: {}, play: () => Promise.resolve(), pause() {}, appendChild() {} }),
      body: { classList: { toggle() {}, add() {}, remove() {} }, dataset: {}, appendChild() {} },
      addEventListener: () => {},
    },
    speechSynthesis: { speaking: false, cancel() {}, speak() {}, getVoices: () => [] },
    SpeechSynthesisUtterance: class { constructor(t) { this.text = t; } },
    fetch: () => Promise.resolve({ ok: false, json: () => Promise.resolve({}) }),
    addEventListener: () => {},
  };
  sb.window = sb; sb.globalThis = sb;
  sb.BAIN_APP = { S: { lang: 'en', results: [] }, t: (k) => k, status() {}, announce() {}, sayNative() {},
    noticeSeen: () => true, markNotice() {}, ago: () => '' };
  sb.BAIN_I18N = { LANGS: { en: { name: 'English', en: 'English', s: { stillSearching: 'Still checking.', searching: 'Searching.' } } },
    list: () => ['en'], lang: () => 'en', speech: () => 'en-US' };
  vm.createContext(sb);
  vm.runInContext(src('name.js'), sb, { filename: 'name.js' });
  vm.runInContext(src('ai.js'), sb, { filename: 'ai.js' });
  const AI = sb.BAIN_AI, st = AI._state;
  check('live-call fallback greeting uses the saved name', /Hi Nati/.test(AI._greetLine()), AI._greetLine());
  st.state = 'on';
  check('card state listening', AI._cardState() === 'listening');
  st.toolBusy = true;
  check('card state searching', AI._cardState() === 'searching');
  st.toolBusy = false; st.speaking = true;
  check('card state speaking', AI._cardState() === 'speaking');
  AI.ui();
  check('card label says Speaking', /Speaking/.test(els.talkLabel.textContent), els.talkLabel.textContent);
  st.speaking = false;
  const sent = [];
  st.dc = { readyState: 'open', send: (x) => sent.push(JSON.parse(x)) };
  st.silentSince = Date.now() - 9000; st.presenceSaid = false;
  AI._presenceTick();
  check('silent >8 s gets one presence line', sent.length === 1 && /I'm here/.test(JSON.stringify(sent)), JSON.stringify(sent));
  AI._presenceTick();
  check('presence line only once per silent stretch', sent.length === 1);
  st.userSpeaking = true; st.silentSince = Date.now() - 9000; st.presenceSaid = false;
  AI._presenceTick();
  check('no presence line over his sentence', sent.length === 1);
}

// ---------- menu greeting parses the stored JSON ----------
{
  const { ls } = storeOf(nameStore);
  const els = { greetLine: { textContent: '' } };
  const sb = { console, JSON, Math, Date, localStorage: ls,
    document: { readyState: 'complete', getElementById: (id) => els[id] || null,
      querySelectorAll: () => [], addEventListener: () => {} },
    navigator: {} };
  sb.window = sb; sb.globalThis = sb;
  vm.createContext(sb);
  vm.runInContext(src('menu.js'), sb, { filename: 'menu.js' });
  sb.BAIN_MENU.greet();
  check('screen greeting shows the name, not the JSON', els.greetLine.textContent === 'Hello, Nati', els.greetLine.textContent);
}

// ---------- layout (source) ----------
{
  const css = src('styles.css');
  const block = css.slice(css.indexOf('Build 122 (Dec 14 night'));
  check('talk card capped 180-220pt equivalent', /#talk \{ height: var\(--talk-h\); min-height: 160px; max-height: 220px;/.test(block));
  check('captions bar above the card', /#captionBar \{[^}]*bottom: calc\(var\(--talk-h\)/.test(block));
  check('page padding reserves card + caption', /main \{ padding-bottom: calc\(var\(--talk-h\) \+ var\(--caption-h\)/.test(block));
  check('language word never truncated', /\.langBtn \{ max-width: none;/.test(block) && /text-overflow: clip/.test(block));
  check('grid scrolls clear of the card', /\.mainGrid \{ scroll-margin-bottom: calc\(var\(--talk-h\)/.test(block));
  const index = src('pages/index.html');
  check('captions wrapped above the talk button',
    index.indexOf('id="captionBar"') > 0 &&
    index.indexOf('id="captionBar"') < index.indexOf('id="heard"') &&
    index.indexOf('id="said"') < index.indexOf('id="talk"'));
  for (const f of ['turntalk.js', 'app.js', 'ai.js', 'menu.js'])
    check('twin identical: ' + f, src(f) === fs.readFileSync(path.join(siteDir, f), 'utf8'));
  const nameTwin = fs.readFileSync(path.join(siteDir, 'name.js'), 'utf8');
  check('name twin differs only in header line',
    nameTwin.split('\n').slice(1).join('\n') === src('name.js').split('\n').slice(1).join('\n'));
  const twinIndex = fs.readFileSync(path.join(siteDir, 'pages', 'index.html'), 'utf8');
  check('twin index has caption bar', twinIndex.includes('id="captionBar"'));
  const twinCss = fs.readFileSync(path.join(siteDir, 'styles.css'), 'utf8');
  check('twin styles carry build 122 layout', twinCss.includes('Build 122 (Dec 14 night'));
  check('app typed search speaks results when not in call/turn',
    /inCall/.test(src('app.js')) && /_resultsSpeech/.test(src('app.js')));
  check('live call waits for the full sentence (VAD low + rule)',
    /eagerness: 'low'/.test(src('ai.js')) && /WAIT FOR THE FULL SENTENCE/.test(src('ai.js')));
}

console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
