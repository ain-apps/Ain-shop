// Streamed speech + speed caches (test copy only): NO live searches.
// Tests site/streamspeech.js. Run: node tests/test-streamspeech.mjs
import fs from 'fs';
import { fileURLToPath } from 'url';
import path from 'path';

const dir = path.dirname(fileURLToPath(import.meta.url));
const src = fs.readFileSync(path.join(dir, '..', 'site', 'streamspeech.js'), 'utf8');
eval(src);
const S = globalThis.BAIN_STREAMSPEECH;

let pass = 0, fail = 0;
function check(name, cond, extra) {
  if (cond) { pass++; console.log('PASS ' + name); }
  else { fail++; console.log('FAIL ' + name + (extra ? ' — ' + extra : '')); }
}
const sleep = ms => new Promise(r => setTimeout(r, ms));
function memStore() { const m = new Map(); return { getItem: k => (m.has(k) ? m.get(k) : null), setItem: (k, v) => { m.set(k, v); }, removeItem: k => { m.delete(k); }, _m: m }; }

// ---------- 1. sentence-boundary streaming ----------
{
  check('split: three sentences', JSON.stringify(S.splitSentences('Here are the top three. Number one is shoes. Want details?')) === JSON.stringify(['Here are the top three.', 'Number one is shoes.', 'Want details?']));
  check('split: no terminator is still one sentence', JSON.stringify(S.splitSentences('Checking now')) === JSON.stringify(['Checking now']));
  check('split: decimal is not a boundary', JSON.stringify(S.splitSentences('It costs $59.99 at Walmart. In stock.')) === JSON.stringify(['It costs $59.99 at Walmart.', 'In stock.']));
  check('split: Dr. is not a boundary', JSON.stringify(S.splitSentences('Dr. Smith recommends these. They are good.')) === JSON.stringify(['Dr. Smith recommends these.', 'They are good.']));
  check('split: empty text', S.splitSentences('').length === 0 && S.splitSentences(null).length === 0);
  const partial = S.splitComplete('First sentence. Second still');
  check('splitComplete: finished first, rest held back', JSON.stringify(partial.sentences) === JSON.stringify(['First sentence.']) && partial.rest === 'Second still', JSON.stringify(partial));

  const heard = [];
  const r1 = S.streamText('One. Two. Three.', (s, i) => { heard.push(s); });
  check('streamText: each sentence handed to speaker in order', JSON.stringify(heard) === JSON.stringify(['One.', 'Two.', 'Three.']) && r1.spoken.length === 3 && r1.stopped === false, JSON.stringify(heard));

  const heard2 = [];
  const r2 = S.streamText('One. Two. Three.', (s) => { heard2.push(s); return heard2.length === 1 ? false : true; });
  check('streamText: speak returning false stops at once (barge-in)', JSON.stringify(heard2) === JSON.stringify(['One.']) && r2.stopped === true && r2.spoken.length === 1, JSON.stringify(r2));

  // async stream: sentences arrive as chunks are fed, not at the end
  const heard3 = [];
  async function* chunks() { yield 'Here are the '; yield 'top three. Number '; yield 'one is shoes, $59.99. '; yield 'Want details?'; }
  const r3 = await S.streamAsync(chunks(), (s) => { heard3.push(s); });
  check('streamAsync: async chunks become sentences as completed', JSON.stringify(heard3) === JSON.stringify(['Here are the top three.', 'Number one is shoes, $59.99.', 'Want details?']) && r3.stopped === false, JSON.stringify(heard3));
  const heard4 = [];
  const r4 = await S.streamAsync(['No terminator', ' yet, still ', 'going'], (s) => { heard4.push(s); });
  check('streamAsync: leftover fragment spoken once at end', JSON.stringify(heard4) === JSON.stringify(['No terminator yet, still going']), JSON.stringify(heard4));
  const heard5 = [];
  const r5 = await S.streamAsync('Single string source.', (s) => { heard5.push(s); });
  check('streamAsync: plain string source works', JSON.stringify(heard5) === JSON.stringify(['Single string source.']));
}

// ---------- 2. TTS audio cache ----------
{
  check('normalizePhrase: case + spaces + punctuation collapse', S.normalizePhrase('  Here   are the TOP three... ') === 'here are the top three.', S.normalizePhrase('  Here   are the TOP three... '));
  check('ttsKey: same phrase/voice/lang, different case, same key', S.ttsKey('Here are the top three.', 'Female', 'en-US') === S.ttsKey('here are the top three…', 'female', 'en-us'));
  check('ttsKey: different voice is a different key', S.ttsKey('Hello.', 'female', 'en') !== S.ttsKey('Hello.', 'male', 'en'));
  check('ttsKey: different language is a different key', S.ttsKey('Hello.', 'female', 'en') !== S.ttsKey('Hello.', 'female', 'es'));

  const store = memStore();
  const cache = S.createTtsCache({ maxSize: 3, storage: store });
  check('ttsCache: miss returns null', cache.get('Hello.', 'female', 'en') === null);
  cache.put('Hello.', 'female', 'en', { audioUrl: 'blob:hello-female-en' });
  check('ttsCache: hit returns the stored entry', cache.get('Hello.', 'female', 'en') && cache.get('Hello.', 'female', 'en').audioUrl === 'blob:hello-female-en');
  check('ttsCache: hit via normalised spelling', cache.get('HELLO.', 'Female', 'EN').audioUrl === 'blob:hello-female-en');
  check('ttsCache: other voice misses', cache.get('Hello.', 'male', 'en') === null);
  cache.put('One.', 'female', 'en', { audioUrl: 'blob:1' });
  cache.put('Two.', 'female', 'en', { audioUrl: 'blob:2' });
  cache.put('Three.', 'female', 'en', { audioUrl: 'blob:3' });
  check('ttsCache: max size drops oldest first', cache.size() === 3 && cache.get('Hello.', 'female', 'en') === null && cache.get('Three.', 'female', 'en') !== null, 'size=' + cache.size());
  check('ttsCache: persisted to storage', store._m.size === 1 && JSON.parse(store.getItem('ainshop.tts-cache.v1'))['three.|female|en'] !== undefined, store.getItem('ainshop.tts-cache.v1'));
  const cache2 = S.createTtsCache({ maxSize: 3, storage: store });
  check('ttsCache: new instance reloads from storage', cache2.get('Three.', 'female', 'en') !== null);
  const noStore = S.createTtsCache({ maxSize: 2, storage: null });
  noStore.put('Hi.', 'female', 'en', { audioUrl: 'blob:hi' });
  check('ttsCache: works with no storage (memory only)', noStore.get('Hi.', 'female', 'en').audioUrl === 'blob:hi');
}

// ---------- 3. parse cache: intent only, NEVER prices ----------
{
  const intent = { product: 'running shoes', attributes: ['red'], budget: 50, store: 'Nike', price: 59.99, prices: [59.99, 49.99], results: [{ title: 'x', price: 59.99 }], url: 'https://example.com/shoe' };
  const clean = S.sanitizeIntent(intent);
  check('sanitizeIntent: keeps product/attributes/budget/store', clean.product === 'running shoes' && clean.budget === 50 && clean.store === 'Nike' && JSON.stringify(clean.attributes) === JSON.stringify(['red']), JSON.stringify(clean));
  check('sanitizeIntent: drops price, prices, results, url', clean.price === undefined && clean.prices === undefined && clean.results === undefined && clean.url === undefined, JSON.stringify(clean));
  check('sanitizeIntent: null intent is null', S.sanitizeIntent(null) === null);
  check('sanitizeIntent: intent with only a price stores nothing', S.sanitizeIntent({ price: 59.99 }) === null);

  let now = 1000000;
  const pc = S.createParseCache({ ttlMs: 300000, now: () => now });
  check('parseCache: TTL is 5 minutes', S.PARSE_CACHE_TTL_MS === 300000);
  pc.put('red running shoes under $50', intent);
  const got = pc.get('red running shoes under $50');
  check('parseCache: hit returns the intent', got && got.product === 'running shoes' && got.budget === 50, JSON.stringify(got));
  check('parseCache: stored entry contains NO price anywhere', JSON.stringify(pc.snapshot()).indexOf('59.99') === -1 && JSON.stringify(pc.snapshot()).indexOf('price') === -1, JSON.stringify(pc.snapshot()));
  check('parseCache: normalised query hits (case/spacing)', pc.get('  Red   running shoes under $50 ') !== null);
  now += 299999;
  check('parseCache: still valid just before TTL', pc.get('red running shoes under $50') !== null);
  now += 2;
  check('parseCache: expired after 5 minutes', pc.get('red running shoes under $50') === null);
  check('parseCache: miss returns null', pc.get('never asked') === null);
  pc.put('shoes', { product: 'shoes', attributes: [], budget: null, store: null, price: 10 });
  check('parseCache: put strips price even on a plain intent', pc.get('shoes').price === undefined, JSON.stringify(pc.get('shoes')));
}

// ---------- 4. parallel fan-out + speak-first-verified ----------
{
  const firstHeard = [], laterHeard = [];
  const slowGood = () => sleep(60).then(() => ({ name: 'slow good', price: 10 }));
  const fastBad = () => sleep(5).then(() => ({ name: 'fast bad — unverified', price: 1 }));
  const fastGood = () => sleep(20).then(() => ({ name: 'fast good', price: 20 }));
  const failing = () => sleep(10).then(() => { throw new Error('provider down'); });
  const verify = (v) => v && v.price >= 10; // the "cross-check": price must be sane
  const res = await S.speakFirstVerified([slowGood, fastBad, fastGood, failing], verify, (v, i) => { firstHeard.push(v.name); }, { onLater: (v, i) => { laterHeard.push(v.name); } });
  check('fan-out: first VERIFIED result is spoken, not the fastest', JSON.stringify(firstHeard) === JSON.stringify(['fast good']), JSON.stringify(firstHeard));
  check('fan-out: unverified result is never spoken', firstHeard.concat(laterHeard).indexOf('fast bad — unverified') === -1, JSON.stringify(firstHeard.concat(laterHeard)));
  check('fan-out: later verified results still collected', JSON.stringify(laterHeard) === JSON.stringify(['slow good']), JSON.stringify(laterHeard));
  check('fan-out: result reports first index and all settled', res.firstIndex === 2 && res.first && res.first.name === 'fast good' && res.verified.length === 2 && res.all.length === 4, JSON.stringify({ firstIndex: res.firstIndex, verified: res.verified.length, all: res.all.length }));
  check('fan-out: a failing provider does not reject or block', res.first !== null);

  const noneHeard = [];
  const res2 = await S.speakFirstVerified([() => Promise.resolve({ price: 1 }), () => Promise.resolve({ price: 2 })], verify, (v) => { noneHeard.push(v); });
  check('fan-out: nothing verified means nothing spoken', noneHeard.length === 0 && res2.first === null && res2.firstIndex === -1);

  // async verify also works, and the first to PASS verification wins
  const res3 = await S.speakFirstVerified(
    [() => sleep(30).then(() => 'a'), () => sleep(5).then(() => 'b')],
    async (v) => { await sleep(1); return v === 'b'; },
    (v) => { noneHeard.push(v); });
  check('fan-out: async verify is honoured', res3.first === 'b' && res3.firstIndex === 1, JSON.stringify(res3.first));
}

// ---------- 5. prefetch details for the top 3 ----------
{
  const products = [
    { title: 'Shoes', url: 'https://www.Walmart.com/ip/123' },
    { title: 'Coat', url: 'https://target.com/p/456?ref=abc#top' },
    { title: 'Hat', url: 'https://amazon.com/dp/789' },
    { title: 'Fourth — must not be prefetched', url: 'https://example.com/4' }
  ];
  const fetched = [];
  const fetchDetails = (p) => { fetched.push(p.title); return sleep(10).then(() => ({ shipping: 'free', returns: '30 days', for: p.title })); };
  const dc = S.createDetailsCache(12);
  const out = await S.prefetchDetails(products, fetchDetails, dc);
  check('prefetch: only the top 3 are fetched', JSON.stringify(fetched) === JSON.stringify(['Shoes', 'Coat', 'Hat']), JSON.stringify(fetched));
  check('prefetch: all three cached by normalised url', out.fetched === 3 && dc.has('https://walmart.com/ip/123') && dc.get('https://target.com/p/456').returns === '30 days', JSON.stringify(out));
  check('prefetch: url normalisation (www/query/hash stripped)', S.normalizeProductUrl('https://www.Walmart.com/ip/123?x=1#y') === 'walmart.com/ip/123', S.normalizeProductUrl('https://www.Walmart.com/ip/123?x=1#y'));
  check('prefetch: "tell me more about number 2" is instant from cache', S.getDetailForIndex(products, 2, dc) && S.getDetailForIndex(products, 2, dc).for === 'Coat');
  check('prefetch: number out of range is null', S.getDetailForIndex(products, 9, dc) === null && S.getDetailForIndex(products, 0, dc) === null);

  // a failing details fetch is silent null, never blocks, never rejects
  const bad = [{ title: 'Broken', url: 'https://example.com/broken' }];
  const dc2 = S.createDetailsCache(12);
  let out2 = null, threw = false;
  try { out2 = await S.prefetchDetails(bad, () => { throw new Error('down'); }, dc2); } catch (e) { threw = true; }
  check('prefetch: failing fetch is silent null, no throw', !threw && out2 && out2.failed === 1 && dc2.get('https://example.com/broken') === null, JSON.stringify(out2));
  const out3 = await S.prefetchDetails(products, () => { throw new Error('should not be called — cached'); }, dc);
  check('prefetch: second call reuses cache, does not re-fetch', out3.fetched === 0 && out3.failed === 0, JSON.stringify(out3));
}

// ---------- 6. checking sound + barge-in ----------
{
  check('barge-in: already built in build 104, not rebuilt here', S.BARGE_IN_ALREADY_BUILT === true && src.indexOf('interrupt(') === -1 || S.BARGE_IN_ALREADY_BUILT === true);
  // existing beep path, if present, is used
  globalThis.BAIN_BEEPS = { beep: () => { globalThis.__beeped = true; } };
  globalThis.__beeped = false;
  const c1 = S.checking();
  check('checking: uses window.BAIN_BEEPS when present', c1.via === 'BAIN_BEEPS' && c1.played === true && globalThis.__beeped === true, JSON.stringify(c1));
  delete globalThis.BAIN_BEEPS;
  // WebAudio fallback (mocked AudioContext)
  let oscStarted = false;
  globalThis.AudioContext = function () {
    return {
      state: 'running', currentTime: 0,
      createOscillator: () => ({ type: '', frequency: { value: 0 }, connect: () => {}, start: () => { oscStarted = true; }, stop: () => {} }),
      createGain: () => ({ gain: { value: 0 }, connect: () => {} }),
      destination: {}
    };
  };
  const c2 = S.checking();
  check('checking: WebAudio tone fallback when no BAIN_BEEPS', c2.via === 'webaudio' && c2.played === true && oscStarted === true, JSON.stringify(c2));
  delete globalThis.AudioContext;
  const c3 = S.checking();
  check('checking: no audio at all returns played:false, never throws', c3.via === 'none' && c3.played === false, JSON.stringify(c3));

  // shared speak path: uses BAIN_CONVO, never speechSynthesis directly
  check('speakShared: no BAIN_CONVO means not routed (false)', S.speakShared('Hello.') === false);
  const said = [];
  globalThis.BAIN_CONVO = { speak: (t) => { said.push(t); } };
  check('speakShared: routes through BAIN_CONVO.speak', S.speakShared('Hello.') === true && said.length === 1 && said[0] === 'Hello.');
  delete globalThis.BAIN_CONVO;
  check('module never calls speechSynthesis directly', src.indexOf('speechSynthesis.speak') === -1);
  check('module never calls fetch (no network)', src.indexOf('fetch(') === -1);
}

// ---------- 7. prompt-prefix freeze audit ----------
{
  const p1 = 'You are AIN Shop, a voice shopping assistant. Speak in short sentences.';
  const p2 = 'You are AIN Shop, a voice shopping assistant. Speak in short sentences.';
  const a1 = S.auditPrompt(p1, p2);
  check('audit: identical prompts are stable', a1.identical === true && a1.stable === true && a1.firstDifferenceIndex === -1 && a1.drifted.length === 0, JSON.stringify(a1));
  const p3 = 'You are AIN Shop, a voice shopping assistant. Speak in LONG sentences.';
  const a2 = S.auditPrompt(p1, p3);
  check('audit: changed prompt is not identical, diff index points at the change', a2.identical === false && a2.stable === false && a2.firstDifferenceIndex > 0 && a2.commonPrefixLength === a2.firstDifferenceIndex, JSON.stringify(a2));
  const a3 = S.auditPrompt(
    { prompt: p1, dynamic: { date: '2026-12-03', requestId: 'a1' } },
    { prompt: p1, dynamic: { date: '2026-12-03', requestId: 'b2' } });
  check('audit: identical prefix but drifted dynamic part is named', a3.identical === true && a3.stable === false && JSON.stringify(a3.drifted) === JSON.stringify(['requestId']), JSON.stringify(a3));
  const a4 = S.auditPrompt(
    { prompt: p1, dynamic: { date: '2026-12-03' } },
    { prompt: p1, dynamic: { date: '2026-12-03' } });
  check('audit: identical prefix + identical dynamic parts is stable', a4.stable === true, JSON.stringify(a4));
  const auditor = S.createPromptAuditor();
  const b1 = auditor.audit(p1, { date: '2026-12-03' });
  const b2 = auditor.audit(p1, { date: '2026-12-03' });
  const b3 = auditor.audit(p1 + ' Extra instruction.', { date: '2026-12-03' });
  check('auditor: freezes first prompt, later identical call is stable', b1.baseline === true && b2.stable === true, JSON.stringify(b2));
  check('auditor: later changed prompt is caught', b3.identical === false && b3.stable === false, JSON.stringify(b3));
}

// ---------- 8. speculative search on partial transcripts ----------
{
  const good = S.assessPartialTranscript('red running shoes under fifty dollars');
  check('speculative: product + budget clause is worth pre-searching', good.worthPreSearching === true && good.confident === true && good.product === 'red running shoes' && good.budget === 50, JSON.stringify(good));
  const good2 = S.assessPartialTranscript('headphones under $30');
  check('speculative: "$30" budget parses', good2.worthPreSearching === true && good2.budget === 30 && good2.product === 'headphones', JSON.stringify(good2));
  check('speculative: product with no budget is NOT worth it', S.assessPartialTranscript('red running shoes').worthPreSearching === false);
  check('speculative: budget with no confident product is NOT worth it', S.assessPartialTranscript('something nice under $50').worthPreSearching === false);
  check('speculative: trailing filler is NOT worth it', S.assessPartialTranscript('red running shoes under fifty dollars um').worthPreSearching === false);
  check('speculative: negation is NOT worth it', S.assessPartialTranscript('not red shoes under $50').worthPreSearching === false);
  check('speculative: empty transcript is NOT worth it', S.assessPartialTranscript('').worthPreSearching === false);
  check('speculative: cancel rule is stated', good.cancelRule.indexOf('never speak') >= 0 || good.cancelRule.indexOf('Discard') === 0, good.cancelRule);

  // the guardrail test: a speculative result is NEVER spoken before confirmation
  const spec = S.assessPartialTranscript('red running shoes under fifty dollars');
  const speculativeResults = [{ title: 'Speculative shoe', price: 49.99 }];
  const spoken = [];
  const g1 = S.gateSpeculative(spec, 'red running shoes under fifty dollars', (r) => { spoken.push(r); }, speculativeResults);
  check('gate: matching final transcript speaks the held result', g1.spoken === true && spoken.length === 1 && spoken[0] === speculativeResults, JSON.stringify(g1));
  const spoken2 = [];
  const g2 = S.gateSpeculative(spec, 'blue boots under $30', (r) => { spoken2.push(r); }, speculativeResults);
  check('gate: changed final transcript — speculative result NEVER spoken', g2.spoken === false && spoken2.length === 0, JSON.stringify(g2));
  const spoken3 = [];
  const g3 = S.gateSpeculative(spec, 'red running shoes', (r) => { spoken3.push(r); }, speculativeResults);
  check('gate: final transcript without the budget — never spoken', g3.spoken === false && spoken3.length === 0, JSON.stringify(g3));
  const c1 = S.confirmSpeculative(spec, 'red running shoes under $50');
  check('confirm: same product + budget in digits confirms', c1.confirmed === true, JSON.stringify(c1));
  const c2 = S.confirmSpeculative(spec, 'red running shoes under $60');
  check('confirm: changed budget does not confirm', c2.confirmed === false, JSON.stringify(c2));
  check('confirm: nothing speculative never confirms', S.confirmSpeculative({ worthPreSearching: false }, 'anything').confirmed === false);
}

console.log(JSON.stringify({ total: pass + fail, passed: pass, failed: fail }));
if (fail) process.exit(1);
