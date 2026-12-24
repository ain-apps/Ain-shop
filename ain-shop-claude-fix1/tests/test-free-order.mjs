// Free order items 1-6 (Dec 23, 2026 — Nati approved "free order only", test copy).
// 1 typo fix gap (soks -> socks, not only on zero results / first 3 letters, guarded)
// 2 synonyms for FINDING (couch finds sofa), relevance floor kept
// 3 a set where the asked item is only one piece never passes as that item — every department
// 4 brand + item words for the listeners (one generated list, same on web / Android / live call)
// 5 alternate hearings + sound-alike brands / items, best catalog-consistent hearing, never a fragment
// 6 ask ONE short question only when unsure; clear requests never; echo / barge-in / buy gate unchanged
// Run: node tests/test-free-order.mjs   (from ain-shop-claude-fix1/). No network, no keys.
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
import * as R from '../searchrouter.js';
import * as W from '../_worker.js';
import { verdictFor, searchFeedCandidates } from '../searchcore.js';
import { parseQueryAttrs } from '../attributes.js';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '..');
const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');
const realLog = console.log;
console.log = (...a) => { if (typeof a[0] === 'string' && a[0].startsWith('{"dept_guard"')) return; realLog(...a); };
console.warn = () => {};
let pass = 0, fail = 0;
const check = (id, cond, extra) => { if (cond) { pass++; realLog('  ok   ' + id); } else { fail++; realLog('FAIL ' + id + (extra !== undefined ? '  -> ' + JSON.stringify(extra).slice(0, 400) : '')); } };
const P = (titles) => titles.map((t, i) => (typeof t === 'string' ? { id: 'p' + i, title: t, store: 'Shop', url: 'https://shop.example/p' + i } : Object.assign({ id: 'p' + i, store: 'Shop', url: 'https://shop.example/p' + i }, t)));
const titles = (j) => (j.products || []).map((p) => p.title);

// ---- a tiny fake D1: evaluates the "keywords LIKE ?" WHERE clauses the index plan sends
function fakeEnv(rowTitles) {
  const rows = rowTitles.map((t, i) => {
    const title = typeof t === 'string' ? t : t.title;
    const kw = ' ' + title.toLowerCase().replace(/['\u2019]s\b/g, '').split(/[^a-z0-9]+/).filter(Boolean).join(' ') + ' ';
    return { id: 'r' + i, title, brand: (t && t.brand) || '', category: (t && t.category) || '', offers: JSON.stringify([{ url: 'https://shop.example/r' + i, store: 'Shop' }]), networks: 'CJ', keywords: kw };
  });
  const like = (v, pat) => new RegExp('^' + pat.split('%').map((x) => x.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('.*') + '$').test(v);
  const db = {
    prepare(sql) {
      return { bind(...params) { return { async all() {
        const where = sql.split(/\bWHERE\b/)[1].split(/\bORDER BY\b|\bLIMIT\b/)[0];
        let k = 0;
        const js = where.replace(/keywords LIKE \?/g, () => `like(r.keywords, P[${k++}])`).replace(/\bAND\b/g, '&&').replace(/\bOR\b/g, '||');
        const fn = new Function('r', 'P', 'like', 'return ' + js);
        return { results: rows.filter((r) => fn(r, params, like)) };
      } }; } };
    },
  };
  return { BAIN_DB: db };
}

// =====================================================================
realLog('1. typo fix gap (general, guarded)');
check('1a soks -> socks (a typo that changes the 3rd letter: the old repair could not)', R.typoWord('soks') === 'socks', R.typoWord('soks'));
for (const [w, want] of [['shooes', 'shoes'], ['tabel', 'table'], ['sweter', 'sweater'], ['jaket', 'jacket'], ['sneekers', 'sneakers'], ['cofee', 'coffee'], ['bottel', 'bottle'], ['hoodei', 'hoodie']])
  check('1b general, every department: ' + w + ' -> ' + want, R.typoWord(w) === want, R.typoWord(w));
for (const w of ['socks', 'couch', 'nike', 'edelman', 'lamb', 'vape', 'kosher', 'navy', 'blorf'])
  check('1c never a wrong-word substitution: "' + w + '" (known / real / brand / nonsense) is left alone', R.typoWord(w) === null, R.typoWord(w));
check('1d ambiguous (two equally close words: bolt / bowl) -> nothing changed', R.typoWord('bols') === null);
check('1e short words (3 letters) are never "fixed"', R.typoWord('sok') === null && R.typoWord('tee') === null);
check('1f whole query: "mens soks size 12" -> "mens socks size 12" (size and audience kept)', R.typoFixQuery('mens soks size 12').query === 'mens socks size 12');
check('1g catalog check: a word the catalog rows DO use is real and never changed', R.typoFixQuery('soks', { present: () => true }).query === null);
{
  const env = fakeEnv(["Gold Toe Men's Crew Socks 6 Pack", 'Hanes Ankle Socks', 'Wool Hiking Socks', 'Running Shoes', 'Baby Bottle 8oz']);
  const list = await W.feedCandidatesForD1('soks', env, 40);
  check('1h D1 index: "soks" finds the socks (vocabulary repair retrieves + ranks them)', list && list.length === 3 && list.every((p) => /Socks/.test(p.title)), list && list.map((p) => p.title));
  check('1i the repaired query is reported (fixedQuery) for the log / speech', list && list.fixedQuery === 'socks', list && list.fixedQuery);
  const lit = await W.feedCandidatesForD1('socks', env, 40);
  check('1j a real word is untouched (no fixedQuery, same rows)', lit && lit.length === 3 && !lit.fixedQuery, lit && lit.fixedQuery);
  const env2 = fakeEnv(['Soks Brand Tee', 'Gold Toe Crew Socks']);
  const own = await W.feedCandidatesForD1('soks', env2, 40);
  check('1k catalog uses the literal word ("Soks" brand): never repaired to socks', own && !own.fixedQuery, own && own.map((p) => p.title));
  check('1l thin, not only empty: the repair runs below ' + W.D1_TYPO_THIN + ' literal results (constant exported)', W.D1_TYPO_THIN === 3 && /results\.length < D1_TYPO_THIN/.test(read('_worker.js')));
  check('1m index-token repair no longer needs the first 3 letters (same first letter + typo distance)', /tok\[0\] !== stem\[0\]/.test(read('_worker.js')) && !/!tok\.startsWith\(pre\)/.test(read('_worker.js')));
}
{
  const j = W.guardAnswer({ products: P(["Men's Crew Socks 6 Pack", 'Ankle Socks Size 10-13']), total: 2 }, 'mens soks size 12');
  check('1n final guard: "mens soks size 12" keeps the socks (judged as socks), typo_fixed reported', j.products.length === 2 && Array.isArray(j.typo_fixed) && j.typo_fixed[0].to === 'socks', j);
  const j2 = W.guardAnswer({ products: P(['Garden Hose 50ft']), total: 1 }, 'soks');
  check('1o nothing real -> honest nothing-found in HIS words ("soks"), never junk', j2.products.length === 0 && /couldn't find soks/i.test(j2.say || ''), j2);
}

// =====================================================================
realLog('2. synonyms used to FIND (relevance floor kept)');
check('2a couch <-> sofa, tv <-> television, nappy <-> diaper (synonymWords)', R.synonymWords('couch').includes('sofa') && R.synonymWords('tv').includes('television') && R.synonymWords('nappy').includes('diaper'));
check('2b synonym queries keep the rest of the words and the number ("leather couches" -> "leather sofas")', R.synonymQueries('leather couches')[0] === 'leather sofas', R.synonymQueries('leather couches'));
{
  const plan = W.d1IndexQueryPlan('leather couch');
  check('2c index plan: the "couch" group also retrieves sofa / sofas rows', plan.and[0].includes('sofa') && plan.and[0].includes('sofas'), plan.and);
  const env = fakeEnv(['Mid Century Modern Sofa', '3 Seater Leather Sofa', 'Sectional Couch Gray', 'Couch Potato T-Shirt', 'Sofa Cover Stretch', 'Garden Hose']);
  const list = await W.feedCandidatesForD1('couch', env, 40);
  const t = list.map((p) => p.title);
  check('2d "couch" now finds the rows titled "sofa"', t.includes('Mid Century Modern Sofa') && t.includes('3 Seater Leather Sofa'), t);
  check('2e literal "couch" rows first, synonym rows after', t[0] === 'Sectional Couch Gray', t);
  check('2f floor kept: accessories / junk never pass by synonym (sofa cover, couch-potato tee, hose)', !t.some((x) => /Cover|T-Shirt|Hose/.test(x)), t);
  check('2g which synonym query added rows is reported', Array.isArray(list.synonymQueries) && list.synonymQueries.includes('sofa'), list.synonymQueries);
  const tv = await W.feedCandidatesForD1('tv', fakeEnv(['Samsung 55 inch Smart Television', 'TV Wall Mount', 'Universal Remote']), 40);
  check('2h another department: "tv" finds "Television" titles, not the mount', tv.some((p) => /Television/.test(p.title)) && !tv.some((p) => /Mount|Remote/.test(p.title)), tv.map((p) => p.title));
  const j = W.guardAnswer({ products: P(['Modern Sofa Gray', 'Car Tire All Season']), total: 2 }, 'couch');
  check('2i final guard: a sofa passes for couch, a car tire does not', titles(j).join('|') === 'Modern Sofa Gray', titles(j));
}

// =====================================================================
realLog('3. a piece of a set never passes as the item (every department)');
const PIECE = [
  ['tie', 'Mens Slim Fit Suit Blazer Pants Vest Tie', true], ['tie', "Men's Suit + Matching Tie Navy", true], ['tie', '3 Piece Suit Vest Pants and Tie', true],
  ['tie', "Men's 5 Piece Suit Set with Jacket Vest Pants Shirt and Tie", true], ['tie', 'Dress Shirt and Tie', true], ['tie', 'Suit, Vest, Pants, Tie', true],
  ['tie', 'Silk Necktie', false], ['tie', "Men's Classic Silk Tie Navy Blue", false], ['tie', 'Skinny Tie 2 inch', false], ['tie', 'Bow Tie', false],
  ['tie', 'Necktie and Pocket Square Set', false], ['tie', 'Tie Set of 3', false], ['necktie', 'Silk Necktie for Men', false], ['tie', 'Neckties for Men, 5 Pack', false],
  ['jacket', 'Women Hoodie Sweatshirt Jacket', false], ['shirt', 'Dress Shirt', false], ['shirt', 'Golf Polo Shirt', false], ['pants', 'Kids Pajama Set Shirt Pants', true],
  ['chair', 'Dining Table and Chair Set', true], ['chair', 'Kitchen Table Chair', false], ['chair', 'Office Chair with Wheels', false], ['lamp', 'Coffee Table Lamp', false],
  ['conditioner', 'Shampoo and Conditioner Set', true], ['shampoo', 'Shampoo and Conditioner Set', false], ['ice cream', 'Cookies and Cream Ice Cream', false],
  ['drill', 'Black & Decker Drill', false], ['pans', 'Pots and Pans Set', true], ['pan', 'Nonstick Frying Pan', false], ['cable', 'Sync & Charge USB Type C and Lightning Cable', false],
  ['cable', 'Wireless Charger and Cable', true], ['backpack', 'Laptop Backpack', false], ['book', 'Coffee Table Book', false], ['socks', 'Mens Crew Socks Size 12', false],
  ['shoes', 'Running Sneaker Shoes', false], ['sofa', '3 Seater Sofa', false], ['handbag', 'Shoes and Matching Handbag Set', true],
  ['stroller', 'Car Seat and Stroller Combo', true], ['stroller', 'Lightweight Baby Stroller', false], ['earbuds', 'Phone Case and Earbuds Bundle', true],
  ['mascara', 'Lipstick Eyeliner Mascara Set', true], ['mascara', 'Volumizing Mascara Black', false], ['blazer', 'Suit Blazer', false], ['vest', 'Suit Vest', false],
];
for (const [q, t, want] of PIECE) check('3 "' + q + '" vs "' + t + '" -> ' + (want ? 'a piece of a set, dropped' : 'the item itself, kept'), R.pieceOfSet(t, R.queryHeadWord(q)) === want);
{
  const qa = parseQueryAttrs('men tie');
  const v1 = verdictFor({ title: 'Mens Slim Fit Suit Blazer Pants Vest Tie', category: 'Ties' }, qa);
  check('3v core verdict: the suit ending in "Tie" is rejected as bundle-component, even with a "Ties" category', v1.verdict === 0 && v1.why === 'bundle-component', v1.why);
  const v2 = verdictFor({ title: "Men's Suit + Matching Tie Navy" }, qa);
  check('3w core verdict: "Suit + Matching Tie" rejected', v2.verdict === 0 && v2.why === 'bundle-component', v2.why);
  const v3 = verdictFor({ title: 'Silk Necktie for Men', category: 'Ties' }, qa);
  check('3x core verdict: a real necktie still passes for "men tie"', v3.verdict === 1, v3.why);
  const j = W.guardAnswer({ products: P(['Mens Slim Fit Suit Blazer Pants Vest Tie', "Men's Suit + Matching Tie Navy", 'Silk Necktie for Men', "Men's Classic Silk Tie Navy"]), total: 4 }, 'men tie');
  check('3y final gate (every source, live rows too): suits dropped, the two real ties kept', titles(j).join('|') === "Silk Necktie for Men|Men's Classic Silk Tie Navy", titles(j));
  const j2 = W.guardAnswer({ products: P(['Mens Slim Fit Suit Blazer Pants Vest Tie']), total: 1 }, 'men tie');
  check('3z only a suit -> honest nothing-found, never the $500 suit', j2.products.length === 0 && j2.nothing_found === true, j2);
  const j3 = W.guardAnswer({ products: P(['Dining Table and Chair Set', 'Ergonomic Office Chair']), total: 2 }, 'office chair');
  check('3za furniture: a dining set never passes for a chair; the chair stays', titles(j3).join('|') === 'Ergonomic Office Chair', titles(j3));
  const j4 = W.guardAnswer({ products: P(['Shampoo and Conditioner Set', 'Argan Oil Conditioner 12 oz']), total: 2 }, 'conditioner');
  check('3zb beauty: a shampoo + conditioner set never passes for conditioner', titles(j4).join('|') === 'Argan Oil Conditioner 12 oz', titles(j4));
  const ranked = searchFeedCandidates('suit', P(['Mens Slim Fit 2 Piece Suit', 'Mens Slim Fit Suit Blazer Pants Vest Tie']), { maxN: 10 });
  check('3zc asking for the SUIT still finds the suits (the rule is only about pieces)', ranked.results.length >= 1 && ranked.results.some((c) => /2 Piece Suit/.test(c.product.title)), ranked.results.map((c) => c.product.title));
  check('3zd head-noun vocabulary widened past clothing (furniture / kitchen / electronics / beauty / baby kinds)', ['sofa', 'pan', 'tv', 'audio', 'perfume', 'stroller', 'tie', 'suit'].every((k) => R.queryKind(k === 'audio' ? 'earbuds' : k) !== null));
  const k = W.guardAnswer({ products: P(['Wireless Earbuds Pro', 'Phone Case Clear']), total: 2 }, 'earbuds');
  check('3ze kind gate in electronics: a phone case never passes for earbuds', titles(k).join('|') === 'Wireless Earbuds Pro', titles(k));
}

// =====================================================================
realLog('4. brand + item words for the listeners (one generated list)');
const hctx = { console }; hctx.window = hctx; hctx.globalThis = hctx; vm.createContext(hctx);
for (const f of ['wholeitem.js', 'hearvocab.js', 'hearing.js']) vm.runInContext(read(f), hctx, { filename: f });
const H = hctx.BAIN_HEARING;
{
  const hint = H.promptHint();
  check('4a the hint names brands AND item words (Sam Edelman, Steve Madden, Nike, shoes, socks, ties, sofas)', /Sam Edelman/.test(hint) && /Steve Madden/.test(hint) && /Nike/.test(hint) && /\bshoes\b/.test(hint) && /\bsocks\b/.test(hint) && /\bties\b/.test(hint) && /\bsofas\b/.test(hint), hint);
  check('4b short on purpose (<= ' + H.PROMPT_MAX + ' characters, not a huge prompt)', hint.length <= H.PROMPT_MAX && hint.length > 200, hint.length);
  const ai = read('ai.js');
  check('4c live call (ai.js): speech-to-text prompt = base words + the brand/item hint', /var STT_PROMPT = STT_HINT \? STT_BASE \+ ' ' \+ STT_HINT : STT_BASE;/.test(ai) && /BAIN_HEARING\.promptHint\(\)/.test(ai));
  check('4d live call: the hint written back on noise is still dropped, a one-brand request is not', /brands and items they may name/.test(ai) && /n >= 4 && \(' ' \+ HN \+ ' '\)\.indexOf/.test(ai));
  const tt = read('turntalk.js');
  check('4e phone listener (web): phrase hints where the browser supports them (never fatal)', /rec\.phrases = \(HP\.listenHints \? HP\.listenHints\(own, 80\) : HP\.hintWords\(80\)\)/.test(tt) && /'phrases' in rec/.test(tt));   // Dec 24: + his own words first (listenHints = his words + hintWords, same 80 cap)
  const gen = read('hearvocab.js');
  check('4f the vocabulary is GENERATED from searchrouter.js (one list, never edited by hand)', /GENERATED by ain-shop-shared\/tools\/make-hearing-vocab\.mjs/.test(gen));
  const AND = path.resolve(ROOT, '..', 'ain-shop-android-app');
  if (fs.existsSync(AND)) {
    const kt = fs.readFileSync(path.join(AND, 'app/src/main/java/com/ainshop/app/voice/SpeechEngine.kt'), 'utf8');
    check('4g Android listener: biasing strings = the old list + Hearing.hintWords (same words)', /EXTRA_BIASING_STRINGS, biasingNow\(\)/.test(kt) && /if \(own\.isEmpty\(\)\) return BIASING_STRINGS/.test(kt) && /Hearing\.hintWords\(\)/.test(kt));   // Dec 24: memory off = exactly the old list; memory on = his words first
    const rc = JSON.parse(fs.readFileSync(path.join(AND, 'app/src/main/assets/live/realtime-config.json'), 'utf8'));
    check('4h Android live call sends the SAME speech-to-text hint as the web', rc.transcription && rc.transcription.prompt.endsWith(hint), rc.transcription && rc.transcription.prompt.slice(-120));
  } else { realLog('  (Android folder not beside this copy — 4g/4h skipped)'); }
  check('4i page + offline list load hearvocab.js and hearing.js before ai.js / turntalk.js', (() => { const h = read('pages/index.html'); const i = (f) => h.indexOf('src="' + f + '"'); return i('hearvocab.js') > 0 && i('hearvocab.js') < i('hearing.js') && i('hearing.js') < i('ai.js') && i('hearing.js') < i('turntalk.js') && i('wholeitem.js') < i('hearing.js'); })() && /'hearvocab\.js', 'hearing\.js'/.test(read('sw.js')));
}

// =====================================================================
realLog('5. alternate hearings + sound-alike brands / items');
const fixT = (t) => H.soundFix(t).text;
check('5a sound-alike brand: "sam edleman shoes size 10" -> "sam edelman shoes size 10"', fixT('sam edleman shoes size 10') === 'sam edelman shoes size 10');
check('5b sound-alike brands, general: addidas / nikey / calvin cline / reebock / steve maddon', fixT('addidas running shoes') === 'adidas running shoes' && fixT('nikey socks') === 'nike socks' && fixT('calvin cline jeans') === 'calvin klein jeans' && fixT('reebock sneakers') === 'reebok sneakers' && fixT('steve maddon boots') === 'steve madden boots');
check('5c sound-alike item word: "mens sox size 12" -> socks', /\bsock/.test(fixT('mens sox size 12')) && /size 12/.test(fixT('mens sox size 12')));
check('5d never a wrong word: couch stays couch (not "coach"), red shoes, a name ("david" is not "dvd")', fixT('couch') === 'couch' && fixT('red shoes') === 'red shoes' && fixT('my son david') === 'my son david' && fixT('tie') === 'tie');
check('5d2 never a wrong word: a brand we do not list stays ("dell laptop", "sonos speaker", "nikon camera", "asus laptop")', ['dell laptop', 'sonos speaker', 'nikon camera', 'asus laptop', 'anker charger', 'gucci bag'].every((t) => fixT(t) === t), ['dell laptop', 'sonos speaker', 'nikon camera', 'asus laptop', 'anker charger', 'gucci bag'].map(fixT));
check('5e server applies the same rule to every search (typed, Android, live tool)', R.soundFixQuery('sam edleman shoes size 10').query === 'sam edelman shoes size 10' && R.soundFixQuery('men tie').query === null);
check('5f server: shopSearch fixes b.query before any leg, reports heard_fix', /const sf = soundFixQuery\(b\.query\)/.test(read('_worker.js')) && /j\.heard_fix = heardFix/.test(read('_worker.js')));
{
  const p = H.pick([{ text: 'sam elliott shoes', confidence: 0.62 }, { text: 'sam edelman shoes', confidence: 0.6 }]);
  check('5g of two hearings, the catalog-consistent one wins (Sam Edelman, a known brand)', p.text === 'sam edelman shoes' && p.index === 1, p);
  const w = H.pick([{ text: 'sam', confidence: 0.8 }, { text: 'sam edelman shoes size 10', confidence: 0.7 }]);
  check('5h never a fragment alone: the whole sentence beats the piece "sam"', w.text === 'sam edelman shoes size 10', w);
  const one = H.pick([{ text: 'red shoes', confidence: 0.9 }]);
  check('5i one hearing -> that hearing', one.text === 'red shoes' && one.runnerUp === null);
  const tt = read('turntalk.js');
  check('5j web listener keeps 3 hearings (maxAlternatives 3, was 1)', /rec\.maxAlternatives = 3;/.test(tt) && !/rec\.maxAlternatives = 1;/.test(tt));
  check('5k echo first: her own words are judged on the top hearing and never swapped for an alternate', /if \(isSysLine\(text\) \|\| isEchoFinal\(text\)\) \{ handleFinal\(text\); return; \}/.test(tt) && /if \(isSysLine\(p\.text\) \|\| isEchoFinal\(p\.text\)\) \{ handleFinal\(text\); return; \}/.test(tt));
}

// ---- the phone listener itself (turntalk.js) in a sandbox: alternates in, the right turn out
const TFILES = ['storegate.js', 'intent.js', 'answers.js', 'freshness.js', 'voiceprefs.js', 'helpersend.js', 'wholeitem.js', 'hearvocab.js', 'hearing.js', 'turntalk.js'];
function voice() {
  const clock = { t: 1_800_000_000_000 };
  class FDate extends Date { constructor(...a) { if (a.length) super(...a); else super(clock.t); } static now() { return clock.t; } }
  let seq = 0; const timers = new Map();
  const advance = (ms) => { const end = clock.t + ms; for (;;) { let nid = null, nx = null; for (const [id, x] of timers) if (x.at <= end && (!nx || x.at < nx.at)) { nx = x; nid = id; } if (!nx) break; timers.delete(nid); clock.t = Math.max(clock.t, nx.at); try { nx.fn(); } catch (e) {} } clock.t = end; };
  const store = {}, fetches = [], spoken = [];
  const doc = { readyState: 'complete', hidden: false, body: { dataset: {}, classList: { add() {}, remove() {}, toggle() {}, contains() { return false; } } }, documentElement: {},
    getElementById: () => null, addEventListener() {}, removeEventListener() {}, querySelector() { return null; }, querySelectorAll() { return []; }, createElement: () => ({ appendChild() {} }) };
  const S = { lang: 'en', results: [], shown: 0 };
  const ctx = { console: { log() {}, warn() {}, error() {}, info() {} }, Math, JSON, Promise, URL, URLSearchParams, Date: FDate, encodeURIComponent, decodeURIComponent,
    setTimeout: (fn, ms) => { const id = ++seq; timers.set(id, { fn, at: clock.t + (Number(ms) || 0) }); return id; }, clearTimeout: (id) => timers.delete(id), setInterval: () => 0, clearInterval() {},
    localStorage: { getItem: (k) => (k in store ? store[k] : null), setItem: (k, v) => { store[k] = String(v); }, removeItem: (k) => { delete store[k]; } },
    fetch: (url, o) => { fetches.push({ url: String(url), body: o && o.body ? JSON.parse(o.body) : null }); return new Promise(() => {}); },
    AbortController: class { abort() {} constructor() { this.signal = {}; } }, open: () => null, __AIN_TEST_NAV: () => {},
    BAIN_CONVO: { speak: (t) => spoken.push(String(t)) },
    BAIN_APP: { S, status: () => {}, announce: () => {}, sayNative: () => {}, t: (k) => k, ago: () => '', render() {} } };
  ctx.window = ctx; ctx.globalThis = ctx; ctx.self = ctx;
  vm.createContext(ctx);
  for (const f of TFILES) vm.runInContext(read(f), ctx, { filename: f });
  ctx.document = doc;
  const TT = ctx.BAIN_TURNTALK;
  TT._specReset(); TT._setSession({ mode: 'web', idleS: 18, idleDefers: 0, stopping: false }); TT._clearSpoken(); TT._resetAckAsk();
  const turns = () => fetches.filter((f) => f.url.indexOf('/api/ai/turn') >= 0).map((f) => (f.body && (f.body.text || f.body.message || f.body.q)) || JSON.stringify(f.body));
  const hear = (alts) => { const n0 = spoken.length, f0 = turns().length; advance(3000); TT._finalWithHearing(alts[0].text, alts); advance(6000); return { said: spoken.slice(n0).join(' '), posted: turns().slice(f0) }; };
  return { TT, spoken, turns, hear, advance };
}
{
  const v = voice();
  const r1 = v.hear([{ text: 'sam elliott shoes size 10', confidence: 0.62 }, { text: 'sam edelman shoes size 10', confidence: 0.6 }]);
  check('5l turntalk: the alternate that names a known brand is the turn that runs (no question)', r1.posted.length === 1 && /sam edelman shoes size 10/i.test(r1.posted[0]) && !/did you say/i.test(r1.said), r1);
  const r2 = v.hear([{ text: 'addidas running shoes', confidence: 0.9 }]);
  check('5m turntalk: a sound-alike brand is searched as the brand ("adidas running shoes")', r2.posted.length === 1 && /adidas running shoes/i.test(r2.posted[0]) && !/addidas/i.test(r2.posted[0]), r2);
}

// =====================================================================
realLog('6. ask when unsure — and only then');
{
  const close = H.pick([{ text: 'nike shoes', confidence: 0.55 }, { text: 'nike socks', confidence: 0.53 }]);
  const u = H.unsure(close);
  check('6a two close hearings naming different items -> ONE short question', u.ask && u.kind === 'choose' && u.line === 'Did you say nike shoes, or nike socks?', u);
  check('6b his answer picks: "the second one" / "socks" / "yes" / "no"', H.resolveAsk('the second one', u).pick === 'nike socks' && H.resolveAsk('socks', u).pick === 'nike socks' && H.resolveAsk('yes', u).pick === 'nike shoes' && H.resolveAsk('no', u).again === true);
  check('6c a new request instead of an answer -> not taken as an answer', H.resolveAsk('find me a lamp', u) === null);
  const low = H.pick([{ text: 'zorbo shoes', confidence: 0.25 }]);
  check('6d low recognizer confidence on a word we do not know -> read back ("Zorbo shoes — right?")', H.unsure(low).ask && H.unsure(low).line === 'Zorbo shoes \u2014 right?', H.unsure(low));
  for (const alts of [[{ text: "men's socks size 12", confidence: 0.3 }], [{ text: 'red shoes', confidence: 0.9 }, { text: 'read shoes', confidence: 0.5 }], [{ text: 'make a banana cake', confidence: 0.95 }, { text: 'make a bandana cake', confidence: 0.4 }],
    [{ text: 'men tie', confidence: 0.9 }, { text: 'men thai', confidence: 0.4 }], [{ text: 'baby bottles', confidence: 0.7 }, { text: 'baby bottle', confidence: 0.69 }], [{ text: 'sam edelman shoes size 10', confidence: 0 }], [{ text: 'couch', confidence: 0 }]])
    check('6e clear request, no question: ' + alts.map((a) => a.text).join(' / '), H.unsure(H.pick(alts)).ask === false, H.unsure(H.pick(alts)));
  check('6f a fragment is never asked about alone (it waits for the whole sentence)', H.unsure(H.pick([{ text: 'sam', confidence: 0.1 }])).ask === false);
}
{
  const v = voice();
  const r = v.hear([{ text: 'nike shoes', confidence: 0.55 }, { text: 'nike socks', confidence: 0.53 }]);
  check('6g turntalk: unsure -> she asks once and searches NOTHING yet', /Did you say nike shoes, or nike socks\?/.test(r.said) && r.posted.length === 0, r);
  check('6h the question is held as the open repeat-back (its echo is a system line)', v.TT._pendingRepeat() && v.TT._pendingRepeat().ask && v.TT._pendingRepeat().ask.kind === 'choose');
  const f0 = v.turns().length; v.advance(3000); v.TT._handleFinal('the second one'); v.advance(6000);
  const after = v.turns().slice(f0);
  check('6i his answer "the second one" searches "nike socks" — once', after.length === 1 && /nike socks/i.test(after[0]), after);
  const v2 = voice();
  const c = v2.hear([{ text: "men's socks size 12", confidence: 0.92 }, { text: "men's sacks size 12", confidence: 0.4 }]);
  check('6j turntalk: a clear request searches at once, no question', c.posted.length === 1 && !/right\?|did you say/i.test(c.said), c);
  const v3 = voice();
  v3.TT._noteSpoken && v3.TT._noteSpoken('Did you say nike shoes, or nike socks?');
  const e = v3.hear([{ text: 'did you say nike shoes or nike socks', confidence: 0.9 }]);
  check('6k never-search-on-echo: her own question heard back is never a search', e.posted.length === 0, e);
  const tt = read('turntalk.js');
  check('6l the question waits until he has really stopped (speakWhenQuiet) — barge-in / interrupt rules unchanged', /speakWhenQuiet\(function \(\) \{ speak\(hu\.line\); \}, 5000/.test(tt));
  check('6m never-open-store-until-buy untouched (no store opening in the hearing path)', !/open|checkout/.test(read('hearing.js').replace(/\/\*[\s\S]*?\*\//g, '').replace(/resolveAsk|options|\bo\[/g, '')));
}

realLog('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
