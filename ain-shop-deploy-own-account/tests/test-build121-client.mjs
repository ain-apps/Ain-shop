// Build 121 client-side clarify wiring: the worker now answers a broad
// item ("screws") with {command:'clarify', clarify:{item,options},
// say:"What kind of screws — ...?", products:[]}. The client must ask
// that question (never render 0 results), hold it for the answer, and
// re-post with broad_ok:true when the answer is any/all — in typed
// search, turn-by-turn, re-searches (fill-in, cheaper-one) and the live
// call (search_products returns the question for her to ask verbatim).
// NO live searches, NO network. Run: node tests/test-build121-client.mjs
import fs from 'fs';
import path from 'path';
import vm from 'vm';
import { fileURLToPath } from 'url';

const dir = path.dirname(fileURLToPath(import.meta.url));
const webDir = path.join(dir, '..', '..', 'ain-shop-shared', 'web');
const testDir = path.join(dir, '..', '..', 'ain-shop-v30-fixed-test', 'site');
const src = (f) => fs.readFileSync(path.join(webDir, f), 'utf8');

let pass = 0, fail = 0;
function check(name, cond, extra) {
  if (cond) { pass++; console.log('PASS ' + name); }
  else { fail++; console.log('FAIL ' + name + (extra ? ' — ' + extra : '')); }
}
const flush = async () => { for (let i = 0; i < 10; i++) await Promise.resolve(); };
const CLARIFY = { command: 'clarify', needs_type: true, clarify: { item: 'screws', options: ['wood screws', 'drywall screws', 'machine screws'] }, say: 'What kind of screws — wood screws, drywall screws, or machine screws?', products: [], cents: 0 };
const PRODUCTS = { products: [{ title: 'Wood Screws 100 Pack', store: 'Walmart', price: 8.98, url: 'https://www.walmart.com/ip/x/1' }], total: 1, query: { query: 'screws' }, cents: 1 };

// ---------- app.js in a stubbed page ----------
function appPage(fetchReply) {
  const spoken = [], fetches = [], timers = [], els = {};
  const el = (id) => els[id] || (els[id] = {
    id, textContent: '', innerHTML: '', hidden: false, value: '',
    classList: { add() {}, remove() {} }, style: {},
    setAttribute() {}, getAttribute: () => null, appendChild() {},
    addEventListener() {}, focus() {}, querySelector: () => null,
    querySelectorAll: () => [], scrollIntoView() {},
  });
  const store = {};
  const sb = { console, AbortController, URL, JSON, Math, Date, Promise, Object, Array, String, Number, Intl,
    setTimeout: (fn, ms) => { timers.push({ fn, ms }); return timers.length; },
    clearTimeout: () => {},
    localStorage: { getItem: (k) => (k in store ? store[k] : null), setItem: (k, v) => { store[k] = String(v); }, removeItem: (k) => { delete store[k]; } },
    navigator: { languages: ['en'], language: 'en', userAgent: 'NodeTest', maxTouchPoints: 0 },
    location: { search: '', href: '' },
    document: {
      readyState: 'loading', documentElement: { lang: '', dir: '' },
      getElementById: el, querySelector: () => null, querySelectorAll: () => [],
      createElement: (tag) => el('new-' + tag + '-' + Math.random()),
      addEventListener: (ev, fn) => { sb._domReady = fn; },
    },
    speechSynthesis: { speaking: false, cancel() {}, speak: (u) => spoken.push(u.text) },
    SpeechSynthesisUtterance: class { constructor(t) { this.text = t; } },
    fetch: (url, opts) => {
      fetches.push({ url, body: JSON.parse(opts.body) });
      const j = typeof fetchReply === 'function' ? fetchReply(fetches.length, url) : fetchReply;
      return Promise.resolve({ status: 200, json: () => Promise.resolve(JSON.parse(JSON.stringify(j))) });
    },
  };
  sb.window = sb; sb.globalThis = sb;
  sb.BAIN_I18N = { LANGS: { en: { name: 'English', s: {} } }, pick: () => 'en', code: (l) => l,
    t: (k, v) => k + (v ? ' ' + JSON.stringify(v) : ''), set() {}, dir: () => 'ltr', speech: () => 'en-US', list: () => ['en'] };
  sb.AIN_TEXT = { parseTyped: (v) => ({ query: v.replace(/^I need /i, '') }), shortName: (p) => p.title };
  vm.createContext(sb);
  vm.runInContext(src('app.js'), sb, { filename: 'app.js' });
  return { sb, spoken, fetches, timers, els, APP: sb.BAIN_APP };
}

// 1. typed "I need screws" asks the type question, renders no 0 results,
//    holds the pending clarify, and the empty-search ask never fires.
{
  const { sb, spoken, fetches, APP } = appPage(CLARIFY);
  let pending = null, emptyAsked = 0;
  sb.BAIN_TURNTALK = { active: () => false, _setPendingClarify: (c, q) => { pending = { c, q }; } };
  sb.BAIN_EMPTY = { askIfEmpty: () => ({ question: 'Do you mean screws?', cleaned: 'screws' }), clearPending() {} };
  sb.BAIN_CONVO = { askConfirm: () => { emptyAsked++; }, speak() {} };
  const before = APP.S.results;
  const j = await APP.typedSearch('I need screws');
  check('typed screws returns the clarify', j.clarify && j.clarify.item === 'screws');
  check('typed screws speaks the type question', spoken.includes(CLARIFY.say), JSON.stringify(spoken));
  check('typed screws holds pending clarify for the answer', !!pending && pending.c.item === 'screws' && pending.q === CLARIFY.say);
  check('typed screws renders no 0-results list', APP.S.results === before && !APP.S.query);
  check('typed screws skips the empty-search ask', emptyAsked === 0);
  check('typed screws searched the bare item once', fetches.length === 1 && fetches[0].body.query === 'screws' && !fetches[0].body.broad_ok);
}

// 2. searchBody plumbs broad_ok (live-call "any" + typed resolved).
{
  const { fetches, APP } = appPage(PRODUCTS);
  await APP.search({ query: 'screws', broad_ok: true });
  check('search broad_ok reaches the request body', fetches[0].body.broad_ok === true, JSON.stringify(fetches[0].body));
}

// 3. app.js fill-in re-search carries broad_ok.
{
  const partial = { products: [], total: 0, partial: true, query: { query: 'screws' } };
  const { fetches, timers, APP } = appPage((n) => (n === 1 ? partial : PRODUCTS));
  await APP.search({ query: 'screws', broad_ok: true });
  const poll = timers.find((t) => t.ms === 4000);
  check('partial search arms the fill-in poll', !!poll);
  poll.fn(); await flush();
  check('app fill-in re-search sends broad_ok', fetches.length === 2 && fetches[1].body.broad_ok === true, JSON.stringify(fetches.map((f) => f.body)));
}

// ---------- turntalk.js: resolver + postTurn broad_ok ----------
function turnPage() {
  const fetches = [], spoken = [];
  const store = {};
  const sb = { console, JSON, Math, Date, Promise, Object, Array, String, Number,
    setTimeout: () => 1, clearTimeout: () => {},
    localStorage: { getItem: (k) => (k in store ? store[k] : null), setItem: (k, v) => { store[k] = String(v); }, removeItem: (k) => { delete store[k]; } },
    location: { search: '' },
    fetch: (url, opts) => { fetches.push({ url, body: JSON.parse(opts.body) });
      return Promise.resolve({ json: () => Promise.resolve({ say: 'Found some.', command: 'search', search: { products: [], total: 0, query: 'screws' } }) }); },
  };
  sb.window = sb; sb.globalThis = sb;
  sb.BAIN_APP = { S: { lang: 'en', results: [] }, status() {}, announce: (t) => spoken.push(t), render() {} };
  vm.createContext(sb);
  vm.runInContext(src('turntalk.js'), sb, { filename: 'turntalk.js' });
  return { sb, fetches, spoken, T: sb.BAIN_TURNTALK };
}
{
  const { fetches, T } = turnPage();
  const pc = { item: 'screws', options: CLARIFY.clarify.options, question: CLARIFY.say, asked: 1 };
  check('"any" resolves to the bare item', T._resolveClarify('any', pc).resolved === 'screws');
  check('"all of them" resolves to the bare item', T._resolveClarify('all of them', pc).resolved === 'screws');
  check('"wood" resolves to the type', T._resolveClarify('wood', pc).resolved === 'wood screws');
  check('"the second one" resolves to the type', T._resolveClarify('the second one', pc).resolved === 'drywall screws');
  T.askServer('screws', { broad_ok: true }); await flush();
  check('postTurn broad_ok reaches /api/ai/turn body', fetches[0].url === '/api/ai/turn' && fetches[0].body.text === 'screws' && fetches[0].body.broad_ok === true, JSON.stringify(fetches[0]));
  T.askServer('wood screws'); await flush();
  check('postTurn without opts sends no broad_ok', !('broad_ok' in fetches[1].body));
  // handleTurn carries a server clarify through for the spoken path
  const d = T.handleTurn({ command: 'clarify', say: CLARIFY.say, clarify: CLARIFY.clarify });
  check('handleTurn carries clarify + question', d.clarify.item === 'screws' && d.speak === CLARIFY.say);
}

// ---------- buywalk cheaper-one re-search carries broad_ok ----------
{
  const fetches = [], spoken = [];
  const store = {};
  const sb = { console, JSON, Math, Date, Promise, Object, Array, String, Number,
    setTimeout: () => 1, clearTimeout: () => {},
    localStorage: { getItem: (k) => (k in store ? store[k] : null), setItem: (k, v) => { store[k] = String(v); }, removeItem: (k) => { delete store[k]; } },
    fetch: (url, opts) => { fetches.push({ url, body: JSON.parse(opts.body) });
      return Promise.resolve({ json: () => Promise.resolve(PRODUCTS) }); },
  };
  sb.window = sb; sb.globalThis = sb;
  sb.BAIN_APP = { S: { results: [{ title: 'Wood Screws', store: 'Walmart', price: 8.98, url: 'https://x/1' }], query: { query: 'screws' } },
    status() {}, announce() {}, sayNative: (t) => spoken.push(t), render() {} };
  vm.createContext(sb);
  vm.runInContext(src('buywalk.js'), sb, { filename: 'buywalk.js' });
  check('cheaper-one is handled', sb.BAIN_BUYWALK.handleText('find me a cheaper one') === true);
  await flush();
  check('cheaper-one re-search sends broad_ok', fetches.length === 1 && fetches[0].body.query === 'screws' && fetches[0].body.broad_ok === true, JSON.stringify(fetches));
}

// ---------- source wiring that needs a live session/call to drive ----------
{
  const app = src('app.js'), turn = src('turntalk.js'), ai = src('ai.js'), buy = src('buywalk.js');
  check('app search() handles j.clarify before rendering', /if \(j\.clarify\) \{[\s\S]{0,600}_setPendingClarify\(j\.clarify, j\.say\)/.test(app));
  check('typedSearch guards the empty-search ask with j.clarify', /if \(j && j\.clarify\) return j;/.test(app));
  check('type-box submit routes typed answers through _resolveClarify', /TC\._resolveClarify\(v, pc\)/.test(app) && /askServer\(cr\.resolved, bare \? \{ broad_ok: true \}/.test(app));
  check('turntalk any/all re-posts with broad_ok', /postTurn\(rt, bare \? \{ broad_ok: true \} : undefined\)/.test(turn));
  check('turntalk postTurn sets body.broad_ok', /if \(opts && opts\.broad_ok\) body\.broad_ok = true;/.test(turn));
  check('turntalk fillInResults + fillInGroup send broad_ok', (turn.match(/query: query, broad_ok: true/g) || []).length === 2);
  check('app fillIn body sends broad_ok', /Object\.assign\(\{\}, body, \{ broad_ok: true \}\)/.test(app));
  check('buywalk searchFetch sends broad_ok', /var body = \{ query: query, broad_ok: true \};/.test(buy));
  check('ai search_products tool takes broad_ok', /broad_ok: \{ type: 'boolean'/.test(ai));
  check('ai handler returns the clarify question verbatim', /if \(j\.clarify\) return \{ output: \{ needs_type: true, clarify: j\.clarify, question: j\.say/.test(ai));
  check('ai note tells her any/all -> broad_ok, no loop', /broad_ok true/.test(ai) && /ask the question in this result exactly/.test(ai));
  check('app searchBody plumbs args.broad_ok', /if \(args\.broad_ok\) body\.broad_ok = true;/.test(app));
  // twins byte-identical
  for (const f of ['app.js', 'turntalk.js', 'ai.js', 'buywalk.js'])
    check('twin identical: ' + f, src(f) === fs.readFileSync(path.join(testDir, f), 'utf8'));
}

console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
