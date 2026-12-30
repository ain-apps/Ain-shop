#!/usr/bin/env node
// AIN Shop — ONE source of truth for the voice rules on iPhone, Android and web.
//
// The iPhone app IS the website (thin wrapper), so the web JavaScript in the
// current web working copy is the reference. This script runs the REAL web
// functions on a fixed list of inputs and writes their answers as JSON
// fixtures into the Android project. The Android unit tests
// (app/src/test/java/com/ainshop/app/rules/*ParityTest.kt) load these files
// and require the Kotlin ports to give exactly the same answers.
//
//   node tools/make-parity-fixtures.mjs          write the fixtures
//   node tools/make-parity-fixtures.mjs --check  fail (exit 1) if the fixtures
//                                                on disk are out of date, i.e.
//                                                the web rules changed and
//                                                Android has not been re-checked
//
// Covered rules (web file → Kotlin file):
//   test 139: turntalk.js echoVerdict / answerTo → rules/EchoGuard.kt (echoverdict.json);
//     hearing.js nameSoundMatch → rules/Hearing.kt (namesound.json); spokenlines.js → rules/SpokenLines.kt
//     (spokenlines.json); requestintent.js kosherIsName / symbolWanted / symbolSpoken → rules/RequestIntent.kt
//   turntalk.js resolveClarifyAnswer  → rules/ClarifyResolver.kt
//   turntalk.js isFragmentOf           → rules/EchoGuard.kt
//   intent.js bareAck, smalltalk.js    → rules/EchoGuard.kt
//   storegate.js strictYes             → rules/StoreGate.kt
//   buywalk.js buyTarget, buyFactsLine → rules/StoreGate.kt
//   reviews.js twoSentences            → rules/ReviewSummary.kt
//   name.js classify, greetLine        → rules/NameGreeting.kt
//   runninglow.js handle, openingLine  → rules/RunningLow.kt
//   bargein.js (apply-five item 2)     → live/BargeIn.kt
//   waitsound.js (apply-five item 4)   → voice/WaitSound.kt
//   voiceprefs.js BUZZ + beeps.js SHAPES (item 5) → live/LiveCues.kt + voice/Beeps.kt
//   wholeitem.js (phase 2, whole sentence)      → rules/WholeItem.kt
//   hearing.js (free order items 4-6: hints, sound-alike, alternates, ask) → rules/Hearing.kt
//   styles.css :root + wave + live colours (phase 2) → ui/theme/Theme.kt AinColors
//   koshersymbols.js, reminders.js, tour.js, wakeword.js, savings.js, ratings.js (Dec 23 parity) → features/Extras.kt
//   hearing.js numbers + personalFix, profilememory.js (Dec 24 memory: parse, yes/no, corrections, soft rank, AI rule, read-back) → rules/Hearing.kt + rules/ProfileMemory.kt
//   noisegate.js (Dec 24 noise clean) → rules/NoiseGate.kt
//   voicereplay.js (test 145 replay rig: 60 synthetic clips) → live/VoiceReplay.kt (replay60.json)
//   phonetrace.js (test 145 "that was wrong" trace) → data/PhoneTrace.kt (phonetrace.json)
//   michealth.js (test 134, Dec 25: dead-mic detection, restart once, fallback once, lines) → rules/MicHealth.kt
//   vcmd.js yesNoAny (54 languages), intent.js bareAck with it, name.js answerConfirm, turntalk.js
//     singleWordAsk / needsRepeatBack / repeatLine / resolveRepeatAnswer, ai.js echoTag (test 136)
//     → rules/YesNoAny.kt, rules/RepeatBack.kt, rules/NameGreeting.kt (words: TurnVocab.kt, make-turn-vocab.mjs)
//
// No network, no keys, no deploy. Reads the web copy, writes JSON only.
import fs from 'node:fs';
import vm from 'node:vm';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const SHARED = path.resolve(HERE, '..');
const cfg = JSON.parse(fs.readFileSync(path.join(SHARED, 'config.json'), 'utf8'));
const WEB = path.resolve(SHARED, cfg.web_source_dir || '../ain-shop-claude-fix1');
const OUT = path.resolve(SHARED, cfg.android_dir || '../ain-shop-android-app', 'app/src/test/resources/parity');
const CHECK = process.argv.includes('--check');

function ctx(extra) {
  const store = {};
  const c = Object.assign({
    console: { log() {}, warn() {}, error() {}, info() {} }, Math, JSON, Promise, URL, URLSearchParams, Date,
    encodeURIComponent, decodeURIComponent,
    setTimeout() { return 0; }, clearTimeout() {}, setInterval() { return 0; }, clearInterval() {},
    localStorage: { getItem: (k) => (k in store ? store[k] : null), setItem: (k, v) => { store[k] = String(v); }, removeItem: (k) => { delete store[k]; } },
    dispatchEvent() {}, addEventListener() {}, removeEventListener() {},
    navigator: { userAgent: 'node' },
  }, extra || {});
  c.window = c; c.globalThis = c; c.self = c;
  vm.createContext(c);
  return c;
}
function load(c, file) { vm.runInContext(fs.readFileSync(path.join(WEB, file), 'utf8'), c, { filename: file }); }

const c = ctx();
for (const f of ['intent.js', 'smalltalk.js', 'storegate.js', 'reviews.js', 'name.js', 'wholeitem.js', 'turntalk.js']) load(c, f);
let BW = null;
try { const cb = ctx(); for (const f of ['storegate.js', 'buywalk.js']) load(cb, f); BW = cb.BAIN_BUYWALK || null; } catch (e) { BW = null; }
if (!BW || !BW._buyFactsLine) { console.error('buywalk.js did not expose _buyFactsLine/_buyTarget — cannot build the buy fixtures'); process.exit(2); }
const TT = c.BAIN_TURNTALK, I = c.BAIN_INTENT, ST = c.BAIN_SMALLTALK, G = c.BAIN_STOREGATE, RV = c.BAIN_REVIEWS, NM = c.BAIN_NAME;
const plain = (o) => JSON.parse(JSON.stringify(o === undefined ? null : o));

// ---------------- clarify ----------------
const CL_ITEMS = [
  { item: "men's tie", options: ['neckties', 'bow ties', 'skinny ties'] },
  { item: 'screws', options: ['wood screws', 'drywall screws', 'machine screws'] },
  { item: 'faucet', options: ['kitchen faucet', 'bathroom faucet', 'utility faucet'] },
  { item: 'drywall', options: ['1/2 inch drywall', '5/8 inch drywall', 'moisture resistant drywall'] },
  { item: 'milk', options: ['whole milk', '2% milk', 'oat milk'], queries: ['eggs', 'milk', 'bread'] },
  // phase 2: his own words ride along — a picked type keeps brand / size / men's-women's
  { item: 'shoes', options: ['sneakers', 'dress shoes', 'boots'], said: 'Sam Edelman shoes size 10' },
  { item: 'socks', options: ['crew socks', 'ankle socks', 'dress socks'], said: "men's socks size 12" },
];
const CL_TEXTS = [
  "what's the difference?", 'what are the options?', 'What are the options', 'options', 'show me the options', 'what kinds are there?',
  'which ones?', 'say that again', 'what types do you have', 'what were the choices', "I don't know", 'i dont know', 'not sure', 'no idea',
  'show me', 'what do you have?', 'what have you got', 'you choose', 'what do you recommend', 'anything', 'how much are they?', 'which is cheapest',
  'the second one', 'number 3', 'first', '2nd', 'any', 'all of them', "doesn't matter", 'never mind', 'cancel', 'no thanks', 'forget it',
  'paper towels', 'find me a red dress under 40 dollars', 'I need dog food', 'the red one', 'silk ones please', 'which one?', 'what?',
  'wood', 'bow', 'kitchen', 'half inch', '5/8', 'inch', 'screws', 'ties', 'oat', 'whole', 'moisture', 'machine screws please', 'stop',
  'number 9', 'either one', "it doesn't matter", 'tell me the options again', 'what kind', 'blue ones', 'a cheap one',
];
const clarify = [];
for (const it of CL_ITEMS) for (const repeats of [0, 1]) for (const text of CL_TEXTS) {
  const held = Object.assign({ question: 'What kind of ' + it.item + '?', repeats }, it);
  clarify.push({ held: plain(held), text, out: plain(TT._resolveClarify(text, held)) });
}

// ---------------- whole sentence (phase 2) ----------------
const WI = c.BAIN_WHOLEITEM;
const WI_TEXTS = ['sam', 'Sam.', 'find me sam', 'steve', 'calvin', 'I want', 'find me', 'socks size', 'red shoes and', 'tommy', 'the north', 'new',
  'sam edelman', 'sam edelman shoes size 10', 'Sam Edelman shoes, size 10.', 'socks size 12', 'men socks size 12', 'new balance', 'yes', 'no', 'stop',
  'next', 'number two', 'the second one', 'calvin klein jeans', 'red shoes', 'milk', 'socks', 'buy it', 'hello', 'steve madden boots size 8', 'shoes', '',
  'thank you', "I'm looking for Steve Madden boots please", 'size ten and a half', "women's sandals size 7", 'kids sneakers', 'black and decker drill', 'edelman set',
  'נעלי ריצה', 'um so sam', 'get me a pair of new balance sneakers size 11 wide',
  // test 137 (Nati's video: "or the kitchen" held as a brand start): a determiner before the word = an ordinary word, unless det+word is itself a brand start
  'or the kitchen', 'the kitchen', 'a new', 'my new', 'the new', 'shelf in the kitchen', 'the north face', 'or the north'];
const MERGES = [['sam', 'edelman'], ['sam', 'edelman shoes size 10'], ['sam edelman', 'sam edelman shoes size 10'], ['sam edelman', 'edelman shoes'], ['socks', 'size 12'],
  ['sam', 'find me edelman shoes'], ['find me sam', 'sam edelman shoes'], ['steve', 'madden boots size 8'], ['red shoes and', 'a blue hat'], ['calvin', 'klein jeans size 32'],
  ['new', 'balance sneakers size 11'], ['', 'milk'], ['milk', ''], ['I want', 'red shoes'],
  // test 137 (video: "shelf for kitchen kitchen"): the held words all inside the new sentence = the new sentence once
  ['or the kitchen', 'shelf in the kitchen'], ['kitchen', 'shelf for kitchen'], ['the kitchen', 'kitchen shelf'], ['red shoes', 'red shoes size 9'], ['phone limit', 'phone limit']];
const TURNSETS = [
  [['sam', 0], ['edelman', 2000], ['shoes size 10', 4000]], [['I want Sam Edelman shoes size 10 please', 0]], [['socks', 0], ['size 12', 3000]],
  [['red shoes', 0], ['find me a lamp', 20000]], [['milk and eggs', 0]], [['sam edelman shoes and nike socks', 0]], [['black and decker drill', 0]],
  [['find red shoes under 50 dollars', 0]], [['find me running shoes under fifty dollars', 0]], [['נעלי ריצה', 0]], [['find me steve madden boots size 8', 0]], [['the north face jacket size large', 0]], [['men socks size 12', 0]],
  [['sam', 0], ['edelman', 20000]], [['red shoes', 0], ['blue ones', 3000], ['size 9', 5000]],
  // test 137: a brand start joins the next words only when they complete the brand
  [['I want the north', 0], ['face jacket', 2000]], [['I want new', 0], ['balance shoes', 2000]], [['or the kitchen', 0], ['shelf in the kitchen', 2000]], [['find me calvin', 0], ['klein jeans', 2000]],
];
const QUERIES = ['sam', 'edelman', 'sam edelman', 'sam edelman shoes', 'sam edelman size 10', 'shoes', 'shoes size 10', 'socks', 'lamp', 'nike shoes', 'milk', 'black and decker',
  'red shoes', 'running shoes', 'steve madden', 'north face jacket', 'edelman set', 'blue shoes'];
const wholeitem = [
  { kind: 'consts', HOLD_MS: WI.HOLD_MS, JOIN_MS: WI.JOIN_MS, brands: WI.MULTI_BRANDS.length + WI.SINGLE_BRANDS.length },
  ...WI_TEXTS.map((t) => ({ kind: 'text', text: t, fragment: WI.isFragment(t), strip: WI.stripLead(t), norm: WI.norm(t), brand: WI.brandIn(t), size: WI.sizeOf(t), audience: WI.audienceOf(t), ask: TT._fragmentAsk(t) })),
  ...MERGES.map(([a, b]) => ({ kind: 'merge', a, b, out: WI.merge(a, b) })),
  ...TURNSETS.flatMap((ts) => { const turns = ts.map(([text, at]) => ({ text, at })); const now = ts[ts.length - 1][1] + 1000;
    return [{ kind: 'sentence', turns, now, out: WI.sentenceOf(turns, now) }, ...QUERIES.map((q) => ({ kind: 'whole', turns, now, query: q, out: WI.wholeQuery(q, turns, now) }))]; }),
  ...[['sam edelman shoes size 10', 'dress shoes'], ["men's socks size 12", 'crew socks'], ['screws', 'wood screws'], ['steve madden boots', 'ankle boots'], ["women's sandals size 7", 'flat sandals'], ['nike sneakers size 9', 'nike running sneakers'], ['', 'x']]
    .map(([o, ch]) => ({ kind: 'keep', original: o, chosen: ch, out: WI.keepParts(o, ch) })),
];

// ---------------- theme colours (phase 2: Android = iPhone) ----------------
const css = fs.readFileSync(path.join(WEB, 'styles.css'), 'utf8');
const rootVars = {};
for (const m of (css.match(/:root\s*\{([^}]*)\}/) || ['', ''])[1].matchAll(/--([a-z-]+)\s*:\s*(#[0-9a-fA-F]{3,6})/g)) rootVars[m[1]] = m[2];
const hex6 = (h) => { h = String(h).replace('#', ''); if (h.length === 3) h = h.split('').map((x) => x + x).join(''); return '#' + h.toUpperCase(); };
const liveOn = (css.match(/body\.ai-on #talk \{ background: (#[0-9a-fA-F]{3,6})/) || [])[1];
const waveOn = css.match(/body\.wave-on #talk \{ background: (#[0-9a-fA-F]{6}); border-color: (#[0-9a-fA-F]{6}); color: (#[0-9a-fA-F]{6})/) || [];
const deep = (css.match(/#talk \.wave i:nth-child\(3n\+2\) \{ background: (#[0-9a-fA-F]{6})/) || [])[1];
const theme = [{ kind: 'colors', colors: {
  bg: hex6(rootVars.bg), fg: hex6(rootVars.fg), accent: hex6(rootVars.accent), 'accent-fg': hex6(rootVars['accent-fg']), muted: hex6(rootVars.muted), card: hex6(rootVars.card),
  line: hex6(rootVars.line), ok: hex6(rootVars.ok), warn: hex6(rootVars.warn), 'live-on': hex6(liveOn), navy: hex6(waveOn[1]), gold: hex6(waveOn[2]), 'gold-light': hex6(waveOn[3]), 'gold-deep': hex6(deep),
} }];
for (const [k, v] of Object.entries(theme[0].colors)) if (!/^#[0-9A-F]{6}$/.test(v)) { console.error('theme colour not found in styles.css: ' + k); process.exit(2); }

// ---------------- echo fragments ----------------
const FR = [
  ['still checking', 'Still checking more stores.', true, true], ['still checking', 'Still checking more stores.', false, null],
  ['family list', 'Your list or the family list?', true, false], ['yes', 'Say yes to open Walmart.', true, true],
  ['track my order at walmart', 'Say "track my order at Walmart" and I\'ll offer to open its order page.', true, true],
  ['track my order at target', 'Say "track my order at Walmart" and I\'ll offer to open its order page.', true, true],
  ['still checkin more store', 'Still checking more stores.', true, true], ['chicken more stores', 'Still checking more stores.', true, true],
  ['red running shoes please', 'Here are the top three running shoes.', true, true], ['running low on', 'You are running low on milk. Want me to add it?', true, true],
  ['the top three', 'We found 30 results. Here are the top three.', true, false], ['here are the top three', 'We found 30 results. Here are the top three.', false, null],
  ['we found 30 results here are the top three', 'We found 30 results. Here are the top three.', false, null], ['is this right', 'Returns not shown. Is this right?', true, true],
];
const fragments = FR.map(([text, line, onHer, tight]) => ({ text, line, onHer, tight, out: !!TT._isFragmentOf(text, line, { onHerVoice: onHer, tight: tight === null ? undefined : tight }) }));

// ---------------- bare ack / small talk ----------------
const ACKS = ['yeah', 'Yeah.', 'yes please', 'okay sure', 'uh huh', 'mm hmm', 'yeah milk', 'yes red shoes', 'ok', 'sure thing', 'hello', 'hi there', 'hi milk',
  'hey AIN Shop', 'good morning', 'hi, yes', 'oh okay', 'that sounds good', 'sounds good', 'yep go ahead', 'כן', 'בסדר', 'no', 'next', 'paper towels', '', 'thank you', 'well um'];
const bareack = ACKS.map((t) => ({ text: t, bare: !!I.bareAck(t), kind: ST.kind(t) || null }));

// ---------------- store gate ----------------
const YES = ['yes', 'Yes.', 'okay go ahead', 'yeah do it', 'yes please', 'Okay, find me shoes', 'sure, show me red shoes', 'no thanks', 'nope', 'wait',
  'yes, number 2', 'Yes please, order it from Walmart', 'correct', "that's right", 'right', 'yes open it', 'of course', 'alright then', 'go for it', 'ok 1',
  'yeah but cheaper', 'stop', 'definitely', 'please do', 'sounds good to me'];
const strictyes = YES.map((t) => ({ text: t, extra: ['Walmart'], out: G.strictYes(t, ['Walmart']) }));
const BUYS = ['buy number 2', "I'll take the first one", 'buy it', 'buy that', 'purchase number 5', 'order the third one', 'get me number 10', 'buy two',
  'okay buy number 3', 'buy number 2 please', 'buy shoes', 'buy', 'i want to buy the second one', "let's buy number 1", 'buy the 4th one', 'please buy number 2'];
const buytarget = BUYS.map((t) => { const r = BW._buyTarget(String(t).toLowerCase().replace(/[’‘]/g, "'").replace(/[^a-z0-9\s'-]/g, ' ').replace(/\s+/g, ' ').trim()); return { text: t, out: r ? r.n : null }; });
const PRODUCTS = [
  { title: 'Silk Necktie Navy', store: 'Walmart', price: 19.99 },
  { title: 'Classic Wool Suit, size 44R, charcoal', store: 'Macys', price: 499, seller: 'Macys' },
  { title: 'Cordless Drill 20V', store: 'Amazon', price: 89.5, seller: 'ToolWorld', returns: 'Free returns within 30 days.' },
  { title: 'Oat Milk 64oz', store: 'Target', price: 4.49, price_confirmed: true, variant: '64 oz' },
  { title: 'Mystery Item', store: '', price: null },
  { title: 'Running Shoes', store: 'Nike', price: 120, price_source: 'store page checked', size: '10.5' },
  { title: 'Running Shoes', store: 'Nike', price: 120, price_source: 'search listing estimate' },
  { title: 'A very long product title that goes on and on describing every single feature of the thing in detail', short_name: 'Long Thing', store: 'eBay', price: 12 },
];
const buyfacts = PRODUCTS.map((p, i) => ({ product: p, n: i + 1, out: BW._buyFactsLine(p, i + 1) }));

// ---------------- reviews ----------------
const RVS = [
  {}, { rating: 4.5, reviews: 120 }, { rating: 0, reviews: 3 }, { rating: 6, reviews: 3 }, { reviews: 1 }, { reviews: 12 },
  { rating: 4, reviews: 2, reviews_text: [{ text: 'Great tie. Fits well!', rating: 5 }, { text: 'Fell apart after a week. Bad stitching.', rating: 1 }] },
  { reviews_text: [{ text: 'It is okay I guess', rating: 3 }] },
  { rating: 3.8, reviews_text: [{ text: 'Terrible quality, would not buy again.', rating: 2 }] },
  { rating: 5, reviews: 1, reviews_text: [{ text: '"Love it" — exactly as pictured. Will buy again!', rating: 5 }] },
  { rating: 4.2, reviews: 88, reviews_text: [{ text: 'This is a very long review sentence that keeps going and going without stopping for punctuation at all and it is longer than ninety characters', rating: 4 }] },
];
const reviews = RVS.map((d) => ({ data: d, out: plain(RV.twoSentences(d)) }));
const FS = ['Hello there. More text.', '"Quoted" text!', 'no punctuation', 'Ends with paren (yes). Next', 'Multiple   spaces here.'];
const firstsentence = FS.map((s) => ({ text: s, out: RV.firstSentence(s) }));

// ---------------- name ----------------
const NAMES = [['my name is Nati', false], ['Nati', true], ['Nati', false], ['red shoes', true], ['I want milk', true], ['skip', true], ["I'd rather not say", true],
  ['forget my name', false], ["what's my name", false], ['change my name to Dana', false], ['change my name', false], ['call me Sam', false], ["I'm Rivka", false],
  ['milk', true], ['hello', true], ['שמי נתי', false], ['דלג', true], ['my name is 123', false], ['it is Avi', false], ['looking for shoes', true], ['Jean-Luc', true], ["O'Brien", true],
  // test 136 (7A): everyday lead-ins only right after the name question; a bare ack is never a name
  ["I'm Charlie", false], ["I'm Charlie", true], ["it's black", false], ['this is Dana', true], ['this is Dana', false], ['call me Dana', false], ['my name is Charlie', false], ['yeah', true], ['okay', true], ['sure', true]];
const name = NAMES.map(([t, e]) => ({ text: t, expecting: e, out: plain(NM.classify(t, { expecting: e, has: false })) }));
const greet = [['en', 'Nati'], ['en', null], ['he', 'נתי'], ['he', null]].map(([l, n]) => ({ lang: l, name: n, out: NM.greetLine(l, n === null ? '' : n) }));

// ---------------- running low (scripted days, fake clock) ----------------
const RL_SCRIPTS = [
  ['I bought milk', 'what am i running low on', 'turn on running low', 'food and daily things', 'I bought milk', 'I buy milk every week', '+8', '@open', '@open', 'what am i running low on', 'turn off running low', '@open'],
  ['turn on running low', 'everything', 'I bought socks yesterday', 'socks last me two weeks', '+15', '@open', 'is running low on', 'stop tracking socks', '@open'],
  ['turn on running low for clothes', 'I buy paper towels every other week', 'I bought paper towels', '+20', '@open', 'running low for food', 'I bought it', 'what did I buy last week'],
  ['start running low on milk', 'turn on running low', 'no', 'running low status', 'running low for everything', 'I buy bread every 3 days', 'I bought bread', '+200', '@open'],
];
const runninglow = RL_SCRIPTS.map((script) => {
  const clock = { t: 1_800_000_000_000 };
  class FDate extends Date { constructor(...a) { if (a.length) super(...a); else super(clock.t); } static now() { return clock.t; } }
  const cr = ctx({ Date: FDate }); load(cr, 'runninglow.js'); const RLW = cr.BAIN_RUNLOW;
  const steps = script.map((step) => {
    if (step.startsWith('+')) { clock.t += Number(step.slice(1)) * 86400000; return { step, out: null }; }
    if (step === '@open') return { step, out: RLW.openingLine() };
    return { step, out: RLW.handle(step) };
  });
  return { start: 1_800_000_000_000, steps };
});

// ---------------- apply-five (Dec 22, 2026): barge-in, searching sound, cues ----------------
const cBI = ctx(); load(cBI, 'bargein.js'); const BI = cBI.BAIN_BARGEIN;
const HER = 'I found three red running shoes. Number one, Nike Pegasus, 129 dollars at Nike.';
const BI_START = [
  [false, 0, null, 'guarded'], [true, 2000, { verdict: 'voice', voicedMs: 180, runMs: 120 }, 'guarded'], [true, 2000, { verdict: 'voice', voicedMs: 120, runMs: 120 }, 'guarded'],
  [true, 2000, { verdict: 'voice', voicedMs: 180, runMs: 40 }, 'guarded'], [true, 2000, { verdict: 'noise', voicedMs: 300, runMs: 300 }, 'full'], [true, 2000, { verdict: 'far', voicedMs: 300, runMs: 300 }, 'guarded'],
  [true, 2000, { verdict: 'unknown', voicedMs: 0, runMs: 0 }, 'full'], [true, 2000, null, 'full'], [true, 120, null, 'guarded'], [true, 3000, null, 'guarded'], [true, 3000, null, 'half'],
];
const bargeStart = BI_START.map(([h, ms, g, d]) => ({ herSpeaking: h, msSinceHerStart: ms, gate: g, duplex: d, out: plain(BI.onSpeechStart({ herSpeaking: h, msSinceHerStart: ms, gate: g, duplex: d })) }));
const BI_WORDS = ['stop', 'Stop!', 'wait', 'wait wait', 'hold on', 'be quiet', 'shhh', "that's enough", 'okay stop', 'cancel', 'next', 'more', 'number two', 'buy number 3', 'the second one', 'tell me about item 4',
  'find me a lamp', 'blue sandals', 'red running shoes', 'red runnin shoe', 'number one Nike Pegasus', 'three red running', 'Nike Pegasus 129 dollars at Nike', 'yeah', 'okay', '', 'I found three', 'running shoes for kids',
  'how much is the second one', 'no the blue ones', 'Nike', 'cheaper ones please', 'what about Adidas', 'stop talking', 'skip', 'go on', 'previous', 'Pegasus', 'found three red', 'dollars at Nike please', 'שלום', 'כמה זה עולה'];
const bargeWords = [];
for (const t of BI_WORDS) for (const [fin, tight] of [[false, false], [true, false], [false, true]]) bargeWords.push({ text: t, herText: HER, final: fin, onsetTight: tight, out: plain(BI.onWords({ herSpeaking: true, text: t, herText: HER, final: fin, onsetTight: tight })) });
bargeWords.push({ text: 'stop', herText: 'Say stop any time.', final: false, onsetTight: true, out: plain(BI.onWords({ herSpeaking: true, text: 'stop', herText: 'Say stop any time.', final: false, onsetTight: true })) });
bargeWords.push({ text: 'stop', herText: 'Say stop any time.', final: false, onsetTight: false, out: plain(BI.onWords({ herSpeaking: true, text: 'stop', herText: 'Say stop any time.', final: false, onsetTight: false })) });
// test 142: an ANSWER over her question that repeats her words cuts (only off her voice); her echo does not
const HER_Q = ['I found two lamps. Do you want the red one or the blue one?', 'Do you want me to open Walmart?', 'Number one, Nike Pegasus. Shoes, sandals, or boots? Say stop any time.'];
const BI_ANS = ['the red one', 'red', 'blue one please', 'the red one or the blue one', 'red one or the blue', 'yes', 'no thanks', 'okay', 'yes open walmart', 'open walmart', 'boots', 'sandals please', 'shoes sandals', 'find me a desk', 'stop', 'the one', 'lamps', 'two lamps'];
for (const her of HER_Q) for (const t of BI_ANS) for (const tight of [false, true]) bargeWords.push({ text: t, herText: her, final: true, onsetTight: tight, out: plain(BI.onWords({ herSpeaking: true, text: t, herText: her, final: true, onsetTight: tight })) });
const bargeCut = [[true, 'item_9', 1834.6], [false, null, null], [true, null, 500], [false, 'a', 0]].map(([r, i, ms]) => ({ responding: r, item: i, playedMs: ms, out: plain(BI.cutMessages({ responding: r, item: i, playedMs: ms })) }));
const bargein = [{ kind: 'consts', VOICED_MS: BI.VOICED_MS, RUN_MS: BI.RUN_MS, ONSET_ECHO_MS: BI.ONSET_ECHO_MS, TARGET_CUT_MS: BI.TARGET_CUT_MS, POLL_MS: BI.POLL_MS, worst: BI.worstCutMs(BI.POLL_MS) }]
  .concat(bargeStart.map((x) => Object.assign({ kind: 'start' }, x)), bargeWords.map((x) => Object.assign({ kind: 'words' }, x)), bargeCut.map((x) => Object.assign({ kind: 'cut' }, x)));

// searching sound: scripted clock scenarios through the REAL createWaiter
const WS_SCRIPTS = [
  { name: 'fast answer', settings: { mode: 'breath', level: 0 }, steps: ['start', '+1400', 'stop:results', '+20000'] },
  { name: 'slow answer', settings: { mode: 'breath', level: 0 }, steps: ['start', '+12000', 'stop:results', '+10000'] },
  { name: 'all the way', settings: { mode: 'breath', level: 1 }, steps: ['start', '+21000', 'answer:keep waiting', '+15000', '+30000'] },
  { name: 'she speaks', settings: { mode: 'breath', level: 0 }, steps: ['start', '+1600', 'speak:on', '+6400', 'speak:off', '+3200', 'stop:user'] },
  { name: 'tap', settings: { mode: 'breath', level: 3 }, steps: ['start', '+5000', 'stop:tap', '+5000'] },
  { name: 'background', settings: { mode: 'breath', level: 0 }, steps: ['start', '+2000', 'stop:background', 'start', '+5000', 'unblock', 'start', '+2000', 'stop:results'] },
  { name: 'call', settings: { mode: 'breath', level: 0 }, steps: ['start', '+2000', 'stop:call', 'start', '+9000'] },
  { name: 'live call', settings: { mode: 'breath', level: 0 }, steps: ['risk:on', 'start', '+10000', 'stop:results'] },
  { name: 'vibrate', settings: { mode: 'vibrate', level: 0 }, steps: ['start', '+9000', 'stop:results'] },
  { name: 'off', settings: { mode: 'off', level: 0 }, steps: ['start', '+9000', 'stop:results'] },
  { name: 'words, narrate off', settings: { mode: 'words', level: 0 }, steps: ['narrate:off', 'start', '+9000', 'stop:results'] },
  { name: 'off, narrate off', settings: { mode: 'off', level: 0 }, steps: ['narrate:off', 'start', '+9000', 'stop:results'] },
  { name: 'retry', settings: { mode: 'breath', level: 0 }, steps: ['start', '+20500', 'answer:what', 'answer:try again', '+20000'] },
];
const waitTimeline = WS_SCRIPTS.map((sc) => {
  const cw = ctx(); load(cw, 'waitsound.js'); const WS = cw.BAIN_WAITSOUND;
  const clock = { t: 1_800_000_000_000 }; let seq = 0; const timers = new Map();
  const st = { speaking: false, risk: false, narrate: true };
  const calls = [];
  const w = WS.createWaiter({
    setTimeout: (fn, ms) => { const id = ++seq; timers.set(id, { fn, at: clock.t + ms, id }); return id; }, clearTimeout: (id) => timers.delete(id), now: () => clock.t,
    playBreath: (c, db) => calls.push('play:' + c + ':' + db), fadeOut: (ms) => calls.push('fade:' + ms), stopNow: () => calls.push('stopNow'),
    say: (t, k) => calls.push('say:' + k), vibrate: () => calls.push('vibrate'),
    isSpeaking: () => st.speaking, micRisk: () => st.risk, narrate: () => st.narrate, settings: () => sc.settings,
  });
  const out = [];
  const adv = (ms) => { const end = clock.t + ms; for (;;) { let nx = null; for (const x of timers.values()) if (x.at <= end && (!nx || x.at < nx.at || (x.at === nx.at && x.id < nx.id))) nx = x; if (!nx) break; timers.delete(nx.id); clock.t = nx.at; nx.fn(); } clock.t = end; };
  for (const step of sc.steps) {
    let r = null;
    if (step.startsWith('+')) adv(Number(step.slice(1)));
    else if (step === 'start') r = w.start('t');
    else if (step === 'unblock') w.unblock();
    else if (step.startsWith('stop:')) r = w.stop(step.slice(5));
    else if (step.startsWith('answer:')) r = w.answer(step.slice(7));
    else if (step.startsWith('speak:')) st.speaking = step.endsWith('on');
    else if (step.startsWith('risk:')) st.risk = step.endsWith('on');
    else if (step.startsWith('narrate:')) st.narrate = step.endsWith('on');
    out.push({ step, ret: r === undefined ? null : r, active: w.active(), playing: w.playing(), asked: w.asked() });
  }
  return { name: sc.name, settings: sc.settings, steps: out, events: w.events().map((e) => e.t + ':' + e.e), calls };
});
const WS_CMDS = ['searching sound quieter', 'make the searching sound louder', 'searching sound louder', 'searching sound louder', 'searching sound louder', 'quieter', 'turn off the searching sound',
  'louder', 'words instead', 'vibrate instead', 'use vibration instead', 'turn on the searching sound', 'reset sounds', 'searching sound off', 'no waiting sound', 'mute the searching sound',
  'silence while you search', 'tell me in words', 'vibrate while searching', 'sounds back to default', 'softer searching sound', 'Searching sound, louder!', 'breathing sound off',
  'sound machine', 'white noise machine', 'quieter blender', 'louder speaker', 'reset', 'turn off sound', 'searching sound', 'thinking noise on', 'make the waiting sound softer'];
const waitCmds = (() => {
  const cw = ctx(); load(cw, 'waitsound.js'); const WS = cw.BAIN_WAITSOUND;
  return WS_CMDS.map((t, i) => { const playing = i % 3 === 0; const before = plain(WS.settings()); const r = WS.cmd(t, playing); return { text: t, playing, before, out: r ? { kind: r.kind, msg: r.msg } : null, after: plain(WS.settings()) }; });
})();
const waitConsts = (() => { const cw = ctx(); load(cw, 'waitsound.js'); const WS = cw.BAIN_WAITSOUND; return { kind: 'consts', LEVELS_DB: plain(WS.LEVELS_DB), FADE_IN_DB: plain(WS.FADE_IN_DB), TIMING: plain(WS.TIMING), LINES: plain(WS.LINES), MODES: plain(WS.MODES), peak: [0, 1, 2, 5].map((c) => [0, 3].map((l) => WS.createWaiter({ setTimeout() {}, clearTimeout() {} })._peakDb(c, l))), samples: Array.from(new Int16Array(WS.buildBreathWav(-28).slice(44))).filter((_, i) => i % 1000 === 0) }; })();
const waitsound = [waitConsts].concat(waitTimeline.map((x) => Object.assign({ kind: 'timeline' }, x)), waitCmds.map((x) => Object.assign({ kind: 'cmd' }, x)));

// cues: vibration table + beep shapes
const cC = ctx({ navigator: { userAgent: 'node' } }); load(cC, 'voiceprefs.js'); load(cC, 'beeps.js');
const cues = [{ kind: 'buzz', table: plain(cC.BAIN_VOICEPREFS.BUZZ), iosGapMs: cC.BAIN_VOICEPREFS.IOS_GAP_MS }, { kind: 'shapes', shapes: plain(cC.BAIN_BEEPS.SHAPES) }];

// hearing (free order items 4-6, Dec 23): hints, sound-alike, best hearing, ask-when-unsure
const cH = ctx(); for (const f of ['wholeitem.js', 'hearvocab.js', 'hearing.js']) load(cH, f);
const HR = cH.BAIN_HEARING;
const HEAR_WORDS = ['socks', 'sox', 'sock', 'adidas', 'addidas', 'skechers', 'sketchers', 'nike', 'nikey', 'edelman', 'edleman', 'knife', 'phone', 'fone', 'wrench', 'whisk', 'psalm', 'xylophone',
  'shoes', 'shooz', 'cheese', 'chiz', 'quilt', 'kwilt', 'louboutin', 'reebok', 'reebock', 'calvinklein', 'calvincline', 'tie', 'thai', 'couch', 'coach', 'david', 'dvd', 'jacket', 'jaket', 'hoodie', 'hoody', 'a', ''];
const HEAR_TEXTS = ['sam edleman shoes size 10', 'Sam Edelman shoes size 10', 'addidas running shoes', 'nikey socks', "men's sox size 12", 'mens soks size 12', 'calvin cline jeans', 'reebock sneakers',
  'steve maddon boots', 'my son david', 'red shoes', 'coach purse', 'couch', 'leather couch', 'tie', 'men tie', 'make a banana cake', 'blorf zibble', 'skechers for women', 'new balanced shoes',
  'buy number 2', 'yes', 'dell laptop', 'sonos speaker', 'the north face jacket', 'hey find me tommy hilfigger shirts', 'a pair of dolce vita sandals size 8', 'kitchen aid mixer', 'cheap sofa under 300 dollars', 'whisk', 'fone charger',
  // Dec 24 brand aliases (BRAND_ALIAS data — now only examples; the general rule fixes them without the table)
  'sketchers for men', 'Sketchers', 'doc martens boots', 'lulu lemon leggings', 'michael chorus watch', 'under armor hoodie', 'mark jacobs bag', 'birken stock sandals', 'black decker drill', 'l l bean boots',
  // Dec 24 general rule: split / join / guards (names, everyday words, numbers, a real extra word)
  'calvinklein jeans', 'adi das sneakers', 'doctor martens boots', 'konverse high tops', 'rangler jeans', 'my son levi', 'levi jeans', 'samsung tv', 'trail running shoes', 'thank you',
  'witch costume', 'pearl necklace', 'size 10 nikey', 'niveas lotion', 'brooks runing shoes', 'hush puppie loafers', 'mens sox size 12', 'fone charger', 'back pakk'];
// Dec 24: every unseen mishearing the program makes from the ONE brand list + the words that must never change
// (ain-shop-claude-fix1/tools/brand-variants.mjs, the same cases tools/brand-rule-eval.mjs scores)
const { brandCases, FP_WORDS } = await import(pathToFileURL(path.join(WEB, 'tools/brand-variants.mjs')).href);
const BV = brandCases(cH.BAIN_WHOLEITEM, cH.BAIN_HEARVOCAB, cH.BAIN_WHOLEITEM.BRAND_ALIAS);
const GENERAL_TEXTS = [...BV.real, ...BV.guarded].map((x) => x.heard + ' for men')
  .concat(FP_WORDS.NAMES.map((t) => 'my son ' + t), FP_WORDS.COMMON.map((t) => t + ' for men'), FP_WORDS.NUMS);
const HEAR_ALTS = [
  [{ text: 'sam elliott shoes', confidence: 0.62 }, { text: 'sam edelman shoes', confidence: 0.6 }],
  [{ text: 'red shoes', confidence: 0.9 }, { text: 'read shoes', confidence: 0.5 }],
  [{ text: 'sam', confidence: 0.8 }, { text: 'sam edelman shoes size 10', confidence: 0.7 }],
  [{ text: 'blorf zibble', confidence: 0.2 }],
  [{ text: "men's socks size 12", confidence: 0.3 }],
  [{ text: 'nike shoes', confidence: 0.55 }, { text: 'nike socks', confidence: 0.53 }],
  [{ text: 'men tie', confidence: 0.9 }, { text: 'men thai', confidence: 0.4 }],
  [{ text: 'couch', confidence: 0 }, { text: 'coach', confidence: 0 }],
  [{ text: 'tie', confidence: 0 }, { text: 'thai', confidence: 0 }],
  [{ text: 'zorbo shoes', confidence: 0.25 }],
  [{ text: 'make a banana cake', confidence: 0.95 }, { text: 'make a bandana cake', confidence: 0.4 }],
  [{ text: 'soks', confidence: 0.8 }],
  [{ text: 'sneakers size 10', confidence: 0.35 }],
  [{ text: 'baby bottles', confidence: 0.7 }, { text: 'baby bottle', confidence: 0.69 }],
  [{ text: 'a lamp', confidence: 0.6 }, { text: 'a lamb', confidence: 0.59 }],
  [{ text: '', confidence: 0.9 }, { text: 'socks', confidence: 0.4 }],
];
const HEAR_ANSWERS = ['yes', 'no', 'the second one', 'the first', 'edelman', 'elliott', 'shoes', 'socks', 'nike socks please', 'something else entirely', ''];
const hearing = [{ kind: 'consts', CONF_LOW: HR.CONF_LOW, CLOSE: HR.CLOSE, PROMPT_MAX: HR.PROMPT_MAX, hints: plain(HR.hintWords()), prompt: HR.promptHint(), hints10: plain(HR.hintWords(10)), alias: plain(cH.BAIN_WHOLEITEM.BRAND_ALIAS), variants: plain(HR.brandVariants()),
  listenOwn: ['Florsheim', '  sam   edelman ', 'Nike', 'x'.repeat(50), 'Hush Puppies'], listen: plain(HR.listenHints(['Florsheim', '  sam   edelman ', 'Nike', 'x'.repeat(50), 'Hush Puppies'])), listen10: plain(HR.listenHints(['Florsheim', '  sam   edelman ', 'Nike', 'x'.repeat(50), 'Hush Puppies'], 10)), listenNone: plain(HR.listenHints([], 80)) }]
  .concat(HEAR_WORDS.map((w) => ({ kind: 'skeleton', word: w, out: HR.skeleton(w), known: HR.isKnown(w), item: HR.isItem(w) })))
  .concat(HEAR_TEXTS.map((t) => ({ kind: 'fix', text: t, out: plain(HR.soundFix(t)) })))
  .concat(GENERAL_TEXTS.map((t) => ({ kind: 'fix', text: t, out: plain(HR.soundFix(t)) })))
  .concat(HEAR_WORDS.concat(['sketchers', 'phone', 'chorus', 'thank', 'knife', 'ceiling', 'gem', 'lighting', 'hoodie', 'puppies']).map((w) => ({ kind: 'spell', word: w, out: HR.spell(w) })))
  .concat(HEAR_ALTS.map((alts) => { const p = HR.pick(alts); const u = HR.unsure(p); return { kind: 'pick', alts, pick: plain(p), unsure: plain(u), answers: u.ask ? HEAR_ANSWERS.map((a) => ({ answer: a, out: plain(HR.resolveAsk(a, u)) })) : [] }; }))
  .concat([{ kind: 'resolve', ask: { ask: true, kind: 'choose', line: 'x', options: ['nike shoes', 'nike socks'] }, answers: HEAR_ANSWERS.map((a) => ({ answer: a, out: plain(HR.resolveAsk(a, { options: ['nike shoes', 'nike socks'] })) })) },
    { kind: 'resolve', ask: { ask: true, kind: 'readback', line: 'x', options: ['zorbo shoes'] }, answers: HEAR_ANSWERS.map((a) => ({ answer: a, out: plain(HR.resolveAsk(a, { options: ['zorbo shoes'] })) })) }]);

// extras (Dec 23 parity rows 57-73): the web modules Android was missing → features/Extras.kt
const NOON = new Date(2026, 11, 23, 12, 0, 0, 0).getTime();   // Wed Dec 23 2026, 12:00 local — a fixed clock, so the fixture never depends on the day it is made
class FixedDate extends Date { constructor(...a) { if (a.length === 0) super(NOON); else super(...a); } static now() { return NOON; } }
const cX = ctx({ Date: FixedDate }); for (const f of ['koshersymbols.js', 'reminders.js', 'tour.js', 'wakeword.js', 'savings.js', 'ratings.js']) load(cX, f);
const KX = cX.BAIN_KOSHER, RX = cX.BAIN_REMIND, TX = cX.BAIN_TOUR, WX = cX.BAIN_WAKEWORD, SX = cX.BAIN_SAVINGS, RTX = cX.BAIN_RATINGS;
const said = []; cX.BAIN_APP = { sayNative: (t) => said.push(t), status() {}, announce() {} };
cX.BAIN_TURNTALK = { speak: (t) => said.push(t) };
const KOSHER_PRODUCTS = ['Manischewitz Matzo Ball Mix OU', 'Kedem Grape Juice OU-P 64 oz', 'Osem Bamba Star-K Peanut Snack', 'Glicks Mustard Kof-K', 'Elite Chocolate Badatz', 'Heinz Ketchup', 'Tuna in water CRC certified', 'Bagels OK Kosher Certified', 'Honey Triangle K', 'Plain crackers'];
const KOSHER_QS = ['is this kosher', 'does it have an ou', 'is this star k', 'does this have a kof-k symbol', 'what kosher symbol does this have', 'what symbol does the bamba have', 'is it crc', 'is this ok', 'is this badatz', 'what is kosher', 'socks'];
const WHEN_TEXTS = ['in 5 minutes', 'in 1 minute', 'in 2 hours', 'in an hour', 'in half an hour', 'at 9 am', 'at 3:30 pm', 'tomorrow morning', 'tomorrow afternoon', 'tomorrow evening', 'tomorrow night', 'tomorrow', 'tonight', 'this evening', 'this afternoon', 'this morning', 'this weekend', 'on friday', 'next monday', 'sunday', 'today', 'whenever', ''];
const REMIND_CMDS = ['remind me to buy milk tomorrow', 'remind me to get eggs in 2 hours', 'remind me to pick up bread on friday', 'remind me buy apples next monday', 'remind me to buy paper towels', 'what are my reminders', 'cancel milk reminder', 'cancel the bananas reminder', 'my reminders', 'remind me', 'remind me to'];
const remindLines = REMIND_CMDS.map((c) => { said.length = 0; const r = RX.command(c); return { text: c, handled: r, said: said.slice() }; });
RX.clearAll(); said.length = 0;
const WAKE_TEXTS = ['hey ain shop', 'Hey AIN Shop, find socks', 'ok ain', 'hi a i n', 'okay ainshop', 'ain shop', 'hey shop', 'rain shop', 'hey ain', 'bargain shopping'];
const TOUR_CMDS = ['skip tour', 'stop the tour', 'replay the tour', 'tour', 'show me the tour', 'how does it work', 'how it works', 'tell me how ain shop works', 'turn the tour off', 'tour on', 'help', 'socks'];
const tourCases = TOUR_CMDS.map((c) => { TX.setOn(); TX.clearSeen(); said.length = 0; const r = TX.command(c); return { text: c, handled: r, said: said.slice(), on: TX.enabled() }; });
TX.setOn(); TX.clearSeen();
const sv0 = SX.line(); SX.record(12.5, 'socks'); SX.record(0.004, 'tiny'); SX.record(-3, 'neg'); SX.record(7, 'shoes'); const sv1 = SX.line();
said.length = 0; const svCmd = SX.command('how much have I saved?'); const svSaid = said.slice();
const ratingRun = []; let rnow = NOON;
for (let i = 0; i < 4; i++) { said.length = 0; const a = RTX.shopDone(rnow); ratingRun.push({ shop: i + 1, now: rnow, asked: a, said: said.slice() }); if (a) { said.length = 0; RTX.command('no'); ratingRun.push({ answer: 'no', said: said.slice() }); } rnow += 86400000; }
const extras = []
  .concat(KOSHER_PRODUCTS.map((title) => ({ kind: 'kosher', title, symbols: plain(KX.symbolsOf({ title })), answers: KOSHER_QS.map((q) => { const c = KX.command(q); return { q, command: c ? plain(c) : null, answer: c ? KX.answerFor({ title }, c.asked) : null }; }) })))
  .concat(WHEN_TEXTS.map((w) => { const r = RX.parseWhen(w, NOON); return { kind: 'when', text: w, label: r ? r.label : null, delta: r ? r.when - NOON : null }; }))
  .concat(remindLines.map((r) => Object.assign({ kind: 'remind' }, r)))
  .concat(WAKE_TEXTS.map((t) => ({ kind: 'wake', text: t, wake: WX.isWake(t) })))
  .concat([{ kind: 'tourText', text: TX.text() }])
  .concat(tourCases.map((t) => Object.assign({ kind: 'tour' }, t)))
  .concat([{ kind: 'savings', before: sv0, after: sv1, command: svCmd, said: svSaid }])
  .concat([{ kind: 'ratings', run: ratingRun }]);

// ---------------- Dec 24: numbers/sizes rule, personal word list, memory (profilememory.js) ----------------
const cM = ctx(); for (const f of ['wholeitem.js', 'hearvocab.js', 'hearing.js', 'profilememory.js']) load(cM, f);
const HM = cM.BAIN_HEARING, PM = cM.BAIN_PROFILE;
const NUM_TEXTS = ['size ten', 'size tin', 'size 10', 'size ten and a half', 'size 10 and a half', 'ten and a half', 'Sam Edelman size ten black boots', 'size tin black boots',
  'running shoes under fifty dollars', 'five hundred dollars', '500 dollars', '$500 laptop', 'fifty bucks', 'twenty five dollars', 'one hundred and fifty dollars', 'two thousand dollars',
  'five hundred thread count sheets', 'socks size for kids', 'two pairs of socks', 'size eleven wide', 'size 9.5', 'I want size twelve and a half shoes', 'size ate sneakers', 'ten five', '', 'size', 'size sixty one', 'a hundred dollars'];
const WORDLISTS = [[], [{ heard: 'edleman', meant: 'Edelman' }], [{ heard: 'sam edleman', meant: 'Sam Edelman' }, { heard: 'edleman', meant: 'edelman' }], [{ heard: 'cartoons', meant: 'cotton linens' }], [{ heard: 'sox', meant: 'socks' }, { heard: '', meant: 'x' }]];
const PF_TEXTS = ['sam edleman boots', 'Sam Edleman size 10', 'edleman', 'cartoons for the bed', 'red sox socks', 'nothing to fix here', ''];
const PARSE_TEXTS = ['remember I like Nike', 'Remember that I love Target', "remember I don't like Walmart", 'remember I hate Shein', 'remember my shoe size is ten', 'remember my shirt size is large', 'remember I wear size 10 in shoes',
  'remember when I say sam edleman I mean Sam Edelman', 'remember edleman means Edelman', 'remember I bought milk', 'remember my name is Nati', 'remember I prefer organic milk', 'remember my favorite brand is Nike', 'remember the blue door code is 1234',
  'remember this item', 'remember this', "remember I'm looking for a lamp below $50", 'remember to buy milk', 'remember where I parked', 'remember', 'remember it',
  'I bought milk', 'I just bought eggs today', 'I bought it', 'I purchased a lamp',
  'forget Nike', 'forget that', 'forget that I like Target', 'forget my location', 'forget my history', 'forget number 2', 'forget my name', 'forget my shoe size', 'forget it',
  'turn on memory', 'memory on', 'remember me', 'you can remember me', 'turn memory back on', 'turn off memory', 'stop remembering', "don't remember me", 'memory off',
  'what do you remember about me', 'What do you know about me?', 'what have you saved', "what's in my memory", 'is my memory on',
  'delete my memory', 'erase my memory', 'forget everything about me', 'clear the memory', 'delete my data',
  'what did you hear', 'read me what you heard', 'delete what you heard', 'clear the hearing log',
  'did you use my memory', 'why these results', 'did memory change that',
  'find me red shoes', 'show me shirts in my size', 'yes', 'no', 'ok please', 'hey ain shop remember I like Adidas please',
  // test 140 round 2 (unseen phrasings: family sizes, budget, usual groceries, explicit rejects, edits, temporary mode, language memory)
  "remember my son's shoe size is 3", 'remember my wife wears a medium in shirts', "remember my daughter's dress size is 6", 'remember my budget is 50 dollars', 'remember my budget is fifty dollars',
  'remember I usually buy milk, eggs and bread', 'remember my usual groceries are bananas, oat milk', 'I always buy bananas', 'remember I always get coffee and sugar',
  'never show me Shein again', "don't show me Crocs anymore", 'I never want to see pink shoes again', 'please never show me fake leather ever again', 'never show me anything over 50 dollars again', "don't show me prices again", 'never show me that again',
  'show me Shein again', 'you can show me Crocs again', 'show me the results again', 'show me number 2 again',
  'change my budget to 40 dollars', "change my son's shoe size to 4", 'update my shirt size to large', 'my shoe size is now 11', 'set my price limit to 30', 'change my favorite brand to Puma', 'change my wake word to banana', 'change my name to Dana', 'set my location to Miami',
  "don't remember this", 'do not save this conversation', 'temporary chat', 'start a private chat', 'incognito mode', 'off the record', 'remember again', 'stop temporary mode', 'temporary mode off', 'back on the record',
  'I pronounce Nike as nikey', 'remember I say adidda for Adidas', 'remember I say hugo boss like ugo boss', 'when I say חלב I mean milk', 'if I say sketchers I mean Skechers', 'when you hear lulu I mean Lululemon', 'remember when you hear lulu it means Lululemon',
  'כשאני אומר נייקי אני מתכוון לNike', 'תזכרי שכשאני אומרת במבה אני מתכוונת ל Bamba', 'I say yes for the second one', 'I say hi', 'forget my budget', "forget my son's shoe size", 'forget milk'];
const YN_TEXTS = ['yes', 'Yeah', 'yep', 'sure', 'ok', 'okay', 'yes please', 'go ahead', 'of course', 'please do', 'alright', 'no', 'nope', 'nah', 'no thanks', "don't", 'not now', 'never', 'maybe', 'yes I want red shoes', 'no I said red shoes', 'ok please', ''];
const CORR = [['sam edleman boots size 10', 'sam edelman boots size 10'], ['bed shoes', 'red shoes'], ['addidas sneakers', 'adidas sneakers'], ['sketchers', 'skechers'], ['red shoes', 'blue shoes'], ['', 'x'],
  ['find me sox', 'find me socks'], ['size 10 boots', 'size 11 boots'], ['steve maddin boots', 'steve madden boots'], ['lamp', 'a completely different long request'], ['same words', 'same words']];
const ST_A = { consent: 'yes', brands: [{ name: 'nike', like: true }, { name: 'shein', like: false }], avoid: [{ name: 'Walmart' }], words: [{ heard: 'edleman', meant: 'edelman' }], buys: [{ item: 'milk' }, { item: 'eggs' }], notes: [{ text: 'the door code is 1234' }], heard: [{ text: 'red ties' }] };
const ST_EMPTY_YES = { consent: 'yes', brands: [], avoid: [], words: [], buys: [], notes: [], heard: [] };
const ST_NO = Object.assign({}, ST_A, { consent: 'no' });
const ST_NULL = Object.assign({}, ST_A, { consent: null });
// test 140 round 2: the new lists
const ST_R2 = Object.assign({}, ST_A, { family: [{ who: 'son', kind: 'shoe', value: '3' }, { who: 'wife', kind: 'shirt', value: 'medium' }], usual: [{ item: 'milk' }, { item: 'eggs' }, { item: 'bread' }], reject: [{ name: 'shein' }, { name: 'pink shoes' }], words: [{ heard: 'nikey', meant: 'nike', how: 'pron' }, { heard: 'חלב', meant: 'milk' }] });
const ST_R2_ONLY_REJECT = Object.assign({}, ST_EMPTY_YES, { reject: [{ name: 'walmart' }] });

const EX_A = { name: 'Nati', sizes: { shoes: '10', shirt: 'large' }, favorites: ['Target', 'Best Buy'], excluded: ['Amazon'], voice: "Marin, a woman's voice", listCount: 3 };
const EX_0 = { name: null, sizes: {}, favorites: [], excluded: [], voice: '', listCount: 0 };
const EX_R2 = Object.assign({}, EX_A, { budget: '$50' });
const EX_R2_TEMP = Object.assign({}, EX_A, { budget: '$50', temporary: true });
const RANK_ITEMS = [{ title: 'Walmart socks', store: 'Walmart' }, { title: 'Adidas socks', store: 'Target' }, { title: 'Nike crew socks', store: 'Amazon' }, { title: 'Shein dress', store: 'Shein' }, { title: 'Plain tee', store: 'Kohls' }];
const memory = []
  .concat(NUM_TEXTS.map((t) => ({ kind: 'numbers', text: t, out: plain(HM.numbers(t)) })))
  .concat(WORDLISTS.flatMap((wl) => PF_TEXTS.map((t) => ({ kind: 'personal', list: wl, text: t, out: plain(HM.personalFix(t, wl)) }))))
  .concat(PARSE_TEXTS.map((t) => ({ kind: 'parse', text: t, out: plain(PM.parse(t)) })))
  .concat(YN_TEXTS.map((t) => ({ kind: 'yesno', text: t, out: PM.yesNo(t) })))
  .concat(CORR.map(([a, b]) => ({ kind: 'correction', prev: a, corr: b, out: plain(PM.correctionPair(a, b)) })))
  .concat([ST_A, ST_EMPTY_YES, ST_NO, ST_R2, ST_R2_ONLY_REJECT].map((st) => ({ kind: 'rank', state: st, items: RANK_ITEMS, out: plain(PM.rank(RANK_ITEMS, st)) })))
  .concat([[ST_A, EX_A], [ST_A, EX_0], [ST_EMPTY_YES, EX_0], [ST_NO, EX_A], [ST_NULL, EX_A], [ST_R2, EX_R2], [ST_R2, EX_R2_TEMP], [ST_R2_ONLY_REJECT, EX_0]].flatMap(([st, ex]) => [
    { kind: 'airule', state: st, extras: ex, out: PM.aiRule(st, ex) },
    { kind: 'readback', state: st, extras: ex, out: PM.readBackLine(st, ex) }]))
  .concat([{ kind: 'consts', ASK_LINE: PM.ASK_LINE, KEY: PM.KEY }]);

// noise gate (Dec 24 noise clean): web noisegate.js frame / judge / turnVerdict -> Android rules/NoiseGate.kt.
// Signals are whole PCM16 values (int / 32768), exact in float32 and in double, so both sides get the same input.
const cG = ctx(); load(cG, 'noisegate.js'); const NG = cG.BAIN_GATE;
function lcg(seed) { let x = seed >>> 0; return () => { x = (Math.imul(x, 1664525) + 1013904223) >>> 0; return x / 4294967296 - 0.5; }; }
function signal(kind, sr, n, amp, seed) {
  const r = lcg(seed), out = new Array(n);
  for (let i = 0; i < n; i++) {
    const t = (i + seed * 97) / sr;
    let v = 0;
    if (kind === 'voice') { const f0 = 120 + (seed % 5) * 20; for (let h = 1; h <= 12; h++) v += Math.sin(2 * Math.PI * f0 * h * t) / h; v = v * 0.45 + r() * 0.02; }
    else if (kind === 'noise') v = r() * 1.6;
    else if (kind === 'hum') v = Math.sin(2 * Math.PI * 60 * t) * 0.8 + r() * 0.3;
    else if (kind === 'click') v = (i > n - 120 && i < n - 80) ? r() * 3 : r() * 0.002;
    out[i] = Math.max(-32768, Math.min(32767, Math.round(v * amp * 32767)));
  }
  return out;
}
const GATE_SEQ = [['noise', 0.01], ['noise', 0.01], ['noise', 0.01], ['voice', 0.3], ['voice', 0.3], ['voice', 0.05], ['hum', 0.2], ['click', 0.5], ['noise', 0.4], ['voice', 0.02], ['silence', 0], ['voice', 0.6]];
const gateFrames = [];
for (const sr of [48000, 44100, 16000]) {
  const st = {}; let k = 0;
  for (const [kind, amp] of GATE_SEQ) {
    const pcm = kind === 'silence' ? new Array(2048).fill(0) : signal(kind, sr, 2048, amp, 7 + k * 13 + sr % 1000);
    const f = NG.frame(Float32Array.from(pcm, (v) => v / 32768), sr, st, k === 4 ? 0 : 20 + (k % 3) * 5);
    gateFrames.push({ kind: 'frame', sr, seq: k, dt: k === 4 ? 0 : 20 + (k % 3) * 5, pcm, out: f ? plain(f) : null, floor: st.floor == null ? null : st.floor });
    k++;
  }
}
gateFrames.push({ kind: 'frame', sr: 48000, seq: 99, dt: 20, pcm: signal('voice', 48000, 600, 0.3, 3), out: NG.frame(Float32Array.from(signal('voice', 48000, 600, 0.3, 3), (v) => v / 32768), 48000, {}, 20), floor: null });   // too short: null
const F = (lvl, voicing, snr) => ({ lvl, voicing, snr });
const JUDGE = [
  [], Array(4).fill(F(-30, 0.9, 30)),
  Array(20).fill(F(-30, 0.9, 30)),
  Array(20).fill(F(-30, 0.9, 10)),
  Array(20).fill(F(-30, 0.3, 30)),
  Array(5).fill(F(-30, 0.9, 30)).concat(Array(15).fill(F(-60, 0.2, 1))),
  Array(3).fill(F(-30, 0.9, 30)).concat([F(-60, 0.2, 1)], Array(3).fill(F(-30, 0.9, 30)), Array(10).fill(F(-60, 0.2, 1))),
  Array(20).fill(F(-85, 0.9, 30)),
  Array(10).fill(F(-30, 0.9, 14.9)).concat(Array(10).fill(F(-30, 0.9, 40))),
  Array(8).fill(F(-30, 0.75, 16)).concat(Array(2).fill(F(-30, 0.69, 16))),
];
const gateJudge = JUDGE.map((frames, i) => ({ kind: 'judge', frames, hop: i === 9 ? 25 : 20, out: plain(NG.judge(frames, i === 9 ? 25 : 20)) }));
const TV = [];
for (const verdict of [null, 'unknown', 'voice', 'noise', 'far']) for (const words of [1, 2, 3]) for (const fresh of [false, true]) for (const busy of [false, true]) for (const askedYesNo of [false, true]) TV.push({ verdict, words, fresh, busy, askedYesNo });
TV.push({ verdict: 'noise', noWords: true }, { verdict: 'far', noWords: true }, { verdict: 'voice', noWords: true }, { verdict: 'noise', words: 1, cjk: true, chars: 3 }, { verdict: 'noise', words: 1, cjk: true, chars: 4 });
const gateTurn = TV.map((o) => ({ kind: 'turn', in: o, out: NG.turnVerdict(o) }));
const gateNr = [];
for (const headset of [false, true]) for (const override of [null, '', 'near', 'far', 'off', 'NEAR_FIELD', ' Far ', 'loud']) gateNr.push({ kind: 'nr', headset, override, out: NG.noiseReductionFor({ headset, override }) });
const noisegate = [{ kind: 'consts', VOICING: NG.VOICING, MIN_DB: NG.MIN_DB, SILENT_DB: NG.SILENT_DB }].concat(gateFrames, gateJudge, gateTurn, gateNr);

// mic health (test 134, Dec 25 dead-mic fix): web michealth.js step / pcm-free consts / lines -> Android rules/MicHealth.kt.
// Each case is a whole sequence of 1 s samples (the state carries across), so restart-once / fallback-once is covered.
const cMic = ctx(); load(cMic, 'michealth.js'); const MHW = cMic.BAIN_MICHEALTH;
const MS = (n, x) => Array.from({ length: n }, () => Object.assign({}, x));
const MIC_SEQS = [
  MS(30, { listening: true, muted: true, level: 0 }),
  MS(25, { listening: true, muted: false, ended: false, enabled: true, level: 0 }),
  MS(14, { listening: true, ended: true }),
  MS(14, { listening: true, enabled: false }),
  MS(40, { listening: true, level: 0.003 }),
  MS(20, { listening: true, level: 0.00002 }).concat(MS(5, { listening: true, level: 0.000021 })),   // exactly SILENT_LEVEL = silent; just above = alive
  MS(30, { listening: false, muted: true, level: 0 }),
  MS(6, { listening: true, muted: true }).concat(MS(20, { listening: false, muted: true }), MS(8, { listening: true, muted: true })),
  MS(8, { listening: true, muted: true }).concat([{ listening: true, muted: true, heard: true }], MS(12, { listening: true, muted: true })),
  MS(35, { listening: true }),
  [{ listening: true, heard: true }].concat(MS(40, { listening: true })),
  MS(11, { listening: true, muted: true }).concat(MS(10, { listening: true, level: 0.01 }), MS(10, { listening: true, muted: true })),
  MS(4, { listening: true, muted: true }).concat(MS(3, { listening: false, muted: true }), MS(2, { listening: true, level: 0.02 })),
  // test 136 (option 3A): a muted track counts even while she talks; quiet-but-live does not; a hold (call paused / app hidden) counts nothing
  MS(20, { listening: false, muted: true, level: 0 }),
  MS(20, { listening: false, hold: true, muted: true }),
  MS(20, { listening: false, level: 0 }),
  MS(6, { listening: true, muted: true }).concat(MS(20, { listening: false, muted: true })),
];
const micCases = MIC_SEQS.map((seq, i) => {
  const s = MHW.create();
  const jump = (k) => (i === 1 && k >= 5 ? 60000 : 0);   // case 1: a 60 s stall at sample 5 (MAX_DT clamp)
  const samples = seq.map((x, k) => Object.assign({ t: 1000 + k * 1000 + jump(k) }, x));
  return { kind: 'seq', samples, out: samples.map((x) => plain(MHW.step(s, x))) };
});
const micLines = [];
for (const lang of ['en', 'he', 'fr', 'he-IL', null]) for (const key of Object.keys(MHW.LINES.en)) micLines.push({ kind: 'line', key, lang, out: MHW.line(key, lang) });
const michealth = [{ kind: 'consts', SILENT_LEVEL: MHW.SILENT_LEVEL, DEAD_MS: MHW.DEAD_MS, RECHECK_MS: MHW.RECHECK_MS, BLIND_MS: MHW.BLIND_MS, BLIND_RECHECK_MS: MHW.BLIND_RECHECK_MS, SHOW_MS: MHW.SHOW_MS, MAX_DT: MHW.MAX_DT }].concat(micCases, micLines);

// ---------------- test 136: yes / no in 54 languages, one word, read-back, name read-back (→ rules/YesNoAny.kt, RepeatBack.kt, NameGreeting.kt) ----------------
// The whole web set the real app has loaded (vcmd.js needs a document stub; a fake clock for the 30 s one-word memory).
let yFake = 1_800_000_000_000;
class YDate extends Date { static now() { return yFake; } }
const cY = ctx({ Date: YDate, document: { addEventListener() {}, removeEventListener() {}, getElementById() { return null; }, querySelector() { return null; }, querySelectorAll() { return []; }, createElement() { return { style: {}, setAttribute() {}, appendChild() {} }; }, body: null, documentElement: { lang: 'en' } } });
for (const f of ['i18n.js', 'vcmd-i18n.js', 'intent.js', 'smalltalk.js', 'wholeitem.js', 'hearvocab.js', 'hearing.js', 'vcmd.js', 'name.js', 'turntalk.js']) load(cY, f);
const YI = cY.BAIN_I18N, YV = cY.AIN_VCMD, YT = cY.BAIN_TURNTALK, YN = cY.BAIN_NAME, YINT = cY.BAIN_INTENT, YST = cY.BAIN_SMALLTALK;
if (!YV || !YV.yesNoAny || !YT._singleWordAsk || !YT._needsRepeatBack || !YN.answerConfirm) { console.error('test-136 web functions missing (vcmd.js yesNoAny / turntalk.js _singleWordAsk, _needsRepeatBack / name.js answerConfirm)'); process.exit(2); }
// ai.js echoTag is private: its own source text, run as-is
const aiSrc = fs.readFileSync(path.join(WEB, 'ai.js'), 'utf8');
const etM = /function echoTag\(s\) \{[\s\S]*?\n  \}/.exec(aiSrc);
if (!etM) { console.error('ai.js echoTag not found'); process.exit(2); }
const echoTag = vm.runInNewContext('(' + etM[0] + ')');
const yesNoIn = (text, lang) => { const was = YI.lang; YI.set(lang); try { return YV.yesNoAny(text); } finally { YI.set(was); } };
// every language: its first yes / no phrases as written, alone and wrapped in its own first filler
const YN_ANY_TEXTS = [];
for (const code of Object.keys(YI.LANGS)) {
  const v = YI.LANGS[code].v; if (!v) continue;
  const f0 = (v.fill || [])[0] || '';
  for (const id of ['yes', 'no']) (v.w[id] || []).slice(0, 3).forEach((ph, i) => { YN_ANY_TEXTS.push(ph); if (i === 0 && f0) YN_ANY_TEXTS.push(ph + ' ' + f0, f0 + ' ' + ph); });
}
YN_ANY_TEXTS.push('Ja.', 'JA!', 'oui merci', 'ja bitte', 'yes yes', 'no no', 'ok', 'OK.', 'okay sure', 'yeah', 'yup', 'that\'s right', 'ja milk', 'da nike', 'si quiero zapatos', 'tee', 'milk', 'kayak', 'nike',
  '2', 'number 2', 'stop', 'cancel', 'next', 'hello', '', '   ', 'yes please find me red running shoes under fifty dollars right now', 'nein danke', 'sí', 'да', 'כן', 'לא', 'נכון', 'יאָ', 'はい', '是', '네', 'نعم',
  'ano', 'igen', 'kyllä', 'ναι', 'हाँ', 'ndiyo', 'evet', 'tak', 'sim', 'jo', 'oke', 'the yes', 'yes the', 'sure thing', 'please yes', 'yes thanks', 'no thank you', 'never mind', 'nope', 'zorbo');
const yesnoCases = [];
for (const t of YN_ANY_TEXTS) yesnoCases.push({ kind: 'yesno', text: t, lang: 'en', out: yesNoIn(t, 'en') });
for (const lang of ['de', 'he', 'fr', 'ja', 'es']) for (const t of ['ja', 'oui', 'si', 'no', 'nein', 'non', 'כן', 'לא', 'はい', 'いいえ', 'sí', 'stop', 'ok', 'da', 'tee', 'milk', 'bitte ja', 'oui s il vous plait', 'yes please'])
  yesnoCases.push({ kind: 'yesno', text: t, lang, out: yesNoIn(t, lang) });
// bare yes / small talk with the whole app loaded (intent.js bareAck uses yesNoAny)
const ACK_ANY = ACKS.concat(['ja', 'Ja.', 'oui', 'da', 'sí', 'はい', 'ja milk', 'tee', 'stop', 'nein', 'hello ja', 'hi oui']);
for (const t of ACK_ANY) yesnoCases.push({ kind: 'ack', text: t, bare: !!YINT.bareAck(t), smalltalk: YST.kind(t) || null });
// the name read-back answer (name.js answerConfirm)
for (const t of ['yes', 'Yes.', 'yeah', 'ja', 'oui', 'sí', 'da', 'はい', 'כן', 'נכון', 'no', 'nope', 'nein', 'לא', 'that\'s right', 'thats right', 'right', 'correct', 'yes it is', 'yes please', 'ok', 'sure', 'wrong', 'not right',
  'that\'s wrong', 'no that s wrong', 'no that\'s wrong', 'Charlie', 'my name is Charlie', 'red shoes', 'tee', '', '  ', 'yes yes', 'ndiyo', 'kyllä', 'evet', 'stop',
  'да', 'Нет', 'ναι', 'はい。', 'いいえ', '是的', '네', 'نعم', 'हाँ', 'ใช่', 'Дана'])
  yesnoCases.push({ kind: 'confirm', text: t, out: YN.answerConfirm(t) });
// one word (turntalk.js singleWordAsk with its 30 s memory; sequences 100 s apart never share it)
const SW_SEQS = [[['zorbo', 0], ['zorbo', 5000]], [['zorbo', 0], ['zorbo', 31000]], [['zorbo', 0], ['glorp', 2000], ['zorbo', 4000]], [['kayak', 0]], [['nike', 0]], [['42', 0]], [['yes', 0]], [['shoes', 0]],
  [['red shoes', 0]], [['find me zorbo', 0], ['zorbo', 3000]], [['ja', 0]], [['hello', 0]], [['Zorbo.', 0], ['zorbo!', 1000]], [['the zorbo please', 0]], [['blarf wibble', 0]], [['milk', 0]], [['tee', 0]], [['stop', 0]]];
for (const seq of SW_SEQS) {
  yFake += 100000;
  const t0 = yFake;
  const steps = seq.map(([text, at]) => { yFake = t0 + at; return { text, at, out: !!YT._singleWordAsk(text) }; });
  yesnoCases.push({ kind: 'single', steps });
}
// read-back (turntalk.js needsRepeatBack / repeatLine / specCleanQuery / specContentWords)
const RB_TEXTS = ['black skinny', 'Black skinny slim skinny slim', 'skinny skinny', 'home 100 cut in minutes', 'red shoes', 'kitchen faucet', 'I want red shoes', 'zorbo', 'zorbo blarf', 'zorbo blarf wibble',
  'size 44', 'shoes size 10', 'cotton linens 100 percent', 'black leather jacket under 100', 'nike air max', 'yes', 'stop', 'find me a', '', 'the blue one', 'something for 20 minutes', 'glorp 5 hours',
  'find me sam edelman', 'please', 'ja', 'blue blue', 'wireless doorbell', 'Steve Madden boots size 8', 'um uh', 'trek 3 bike', 'black nike', 'zorbo shoes'];
for (const t of RB_TEXTS) yesnoCases.push({ kind: 'repeat', text: t, needs: !!YT._needsRepeatBack(t), line: YT._repeatLine(t), clean: YT._specCleanQuery(t), content: plain(YT._specContentWords(t)) });
// test 137 (live call "garbled" note, never a read-back): Nati's videos — "wanna it", "phone limit phone limit", "shelf for kitchen kitchen"
const RBL_TEXTS = RB_TEXTS.concat(['wanna it', 'I wanna it', 'phone limit phone limit', 'phone limit', 'shelf for kitchen kitchen', 'kitchen kitchen', 'or the kitchen', 'zorbo zorbo', 'zorbo blarf zorbo blarf', 'the pillow', 'blarf wibble glorp']);
for (const t of RBL_TEXTS) yesnoCases.push({ kind: 'repeatlive', text: t, needs: !!YT._needsRepeatBackLive(t) });
const RA = [['yes', 'black skinny'], ['Yeah.', 'black skinny'], ['that\'s right', 'black skinny'], ['no', 'black skinny'], ['wrong', 'black skinny'], ['tie', 'black skinny'], ['skinny tie', 'black skinny'],
  ['find me a red dress under 40 dollars', 'black skinny'], ['red cotton dress shirt', 'black skinny'], ['um', 'black skinny'], ['ja', 'black skinny'], ['yes please', 'black skinny'], ['okay', 'zorbo blarf'],
  ['nope', 'zorbo blarf'], ['the blue one', 'zorbo blarf'], ['', 'zorbo blarf'], ['shoes', 'zorbo']];
for (const [t, p] of RA) yesnoCases.push({ kind: 'resolve', text: t, pending: p, out: plain(YT._resolveRepeatAnswer(t, { text: p })) });
// her line: echo tag or a real question (ai.js echoTag)
for (const s of ['Zorbo shoes — right?', 'Yes. Right?', 'Right?', 'okay?', 'Black skinny - right?', 'Black skinny, right?', 'Red shoes – correct?', 'Do you want the first one?', 'Should I open Walmart?',
  'I found 3. Is this right?', 'Is that right?', 'Nike — right? Or Adidas?', '', 'Hello there.', 'This is a very long sentence that goes on and on and on for sure — right?', 'Sure, right?', 'Shall I add it, right?'])
  yesnoCases.push({ kind: 'echotag', text: s, out: !!echoTag(s) });
const yesno = yesnoCases;

// ---------------- test 137: learning his words slowly (hearlearn.js → rules/HearLearn.kt) ----------------
const cL = ctx(); for (const f of ['wholeitem.js', 'hearvocab.js', 'hearing.js', 'profilememory.js', 'hearlearn.js']) load(cL, f);
const HLW = cL.BAIN_HEARLEARN;
const L_PAIRS = [['sam edleman shoes size 10', 'sam edelman shoes size 10'], ['I want sketchers', 'skechers sneakers'], ['find me addidas socks', 'adidas socks'], ['wanna it', 'pillow'],
  ['the pillo', 'pillow'], ['zorbo blarf shoes', 'zorba shoes'], ['red shoes', 'red shoes'], ['', 'milk'], ['milk', ''], ['nikey shoes', 'nike shoes'], ['calvin cline jeans', 'calvin klein jeans'],
  ['reebock sneakers', 'reebok sneakers'], ['blarf', 'blare blurt'], ['phone limit phone limit', 'phone case'], ['shelf for kitchen kitchen', 'kitchen shelf'], ['glorp 5 hours', 'glorp'],
  ['I want the kitchen aid mixer', 'kitchenaid mixer'], ['a pair of skechers', 'skechers'], ['edleman', 'edelman'], ['edleman edleman', 'edelman']];
const L_CLEAN = [['edleman', 'edelman', ''], ['Edleman!', 'Edelman', ''], ['nati', 'natty', 'Nati'], ['x', 'x', ''], ['size 10', 'size ten', ''], ['a b c d', 'abcd', ''], ['', 'milk', ''],
  ['abcdefghijabcdefghijabcdefghijk', 'x', ''], ['sketchers', 'skechers', 'Dana'], ['dana shoes', 'diana shoes', 'Dana']];
const L_USABLE = [{ heard: 'edleman', meant: 'edelman' }, { heard: 'shoes', meant: 'socks' }, { heard: 'shoes', meant: 'socks', clear: true }, { heard: 'edleman', meant: 'edelman', off: true },
  { heard: 'red shoes', meant: 'red socks' }, { heard: 'zorbo shoes', meant: 'zorba shoes' }, { heard: 'same', meant: 'same' }, { heard: '', meant: 'x' }];
const L_MERGE = [
  [[{ heard: 'edleman', meant: 'edelman' }], [{ heard: 'edleman', meant: 'edelmann' }, { heard: 'sketchers', meant: 'skechers' }]],
  [[], [{ heard: 'sketchers', meant: 'skechers' }, { heard: 'shoes', meant: 'socks' }, { heard: 'shoes', meant: 'socks', clear: true }]],
  [[{ heard: 'zorbo blarf', meant: 'zorba' }], [{ heard: 'zorbo', meant: 'zorro' }, { heard: 'blarfo', meant: 'blare' }]],
  [[{ heard: 'pillo', meant: 'pillow' }], []], [[], []]];
const L_BARE = [['the pillow', 'Did you mean "Wanna it — right?"'], ['no, the pillow', 'Did you mean wanna it?'], ['the pillow', 'I found three pillows.'], ['yes', 'Did you mean wanna it?'],
  ['no', 'Wanna it — right?'], ['a really long answer with many words', 'Did you mean X?'], ['I said the pillow', 'Did you mean X?'], ['pillow', 'Wanna it, right?'], ['actually kitchen shelf', 'Do you mean kitchen shell?'],
  ['', 'Did you mean X?'], ['the pillow', '']];
const L_WRONG = ['no', 'No, the pillow', 'wrong', "that's wrong", 'not what I said', 'I said pillow', 'yes', 'show me more', 'nothing', 'nope', 'not that one', 'next'];
const L_SOUND = [['edleman', 'edelman'], ['sketchers', 'skechers'], ['shoes', 'socks'], ['ab', 'abc'], ['wannait', 'pillow'], ['addidas', 'adidas'], ['fone', 'phone'], ['nikey', 'nike'], ['same', 'same']];
const learn = [
  { kind: 'consts', ACTIVATE: HLW.ACTIVATE, CAND_MAX: HLW.CAND_MAX, DAILY_MAX: HLW.DAILY_MAX, DEFAULTS: plain(HLW.DEFAULTS), ASK_LINE: HLW.ASK_LINE, SHARE_KEY: HLW.SHARE_KEY, KEY: HLW.KEY },
  ...L_PAIRS.map(([t, q]) => ({ kind: 'pairs', transcript: t, query: q, out: plain(HLW.pairsFrom(t, q)) })),
  ...L_CLEAN.map(([h, m, n]) => ({ kind: 'clean', heard: h, meant: m, name: n, out: plain(HLW.cleanPair({ heard: h, meant: m }, n)) })),
  ...L_USABLE.map((f) => ({ kind: 'usable', fix: f, out: !!HLW.sharedUsable(f) })),
  ...L_MERGE.map(([p, s]) => ({ kind: 'merge', personal: p, shared: s, out: plain(HLW.mergeLists(p, s)) })),
  ...L_BARE.map(([t, her]) => ({ kind: 'bare', text: t, her, out: HLW.bareCorrection(t, her) })),
  ...L_WRONG.map((t) => ({ kind: 'wrong', text: t, out: !!HLW.wrongNext(t) })),
  ...L_SOUND.map(([h, g]) => ({ kind: 'sound', h, g, out: HLW.soundClose(h, g) })),
];

// Test 138 (Rule 2): who a request is for + the symbol report (requestintent.js -> rules/RequestIntent.kt)
const cRI = ctx(); load(cRI, 'spokenlines.js'); load(cRI, 'requestintent.js'); const RIW = cRI.BAIN_REQINTENT;   // test 139: requestintent reads its words from the one table
const RI_AUD = ['Snoopy backpack for my five-year-old', 'Bluey water bottle for my 4 year old', 'Paw Patrol sneakers for a six-year-old boy', 'backpack for my seven-year-old daughter',
  'Marvel pajamas 5T', 'yellow toddler rain boots', 'gift for my grandfather', "men's leather wallet", 'shoes for my 16 year old son', 'onesie for 18 months', 'for my son', '4yo bike',
  'kids backpack', 'lunchbox for a girl', "men's suit", 'perfume for my wife', 'Nike running shoes size 10', 'age 5 puzzle', '5 year old', 'a 2-year-old', 'twelve year old girl',
  'thirteen year old boy', "women's boots", 'teen hoodie', 'baby bottle', 'Hello Kitty lunchbox', 'shirt for my husband', '6 months old onesie', "boys' sneakers 3T", 'my 30 year old wife'];
const RI_SYM = [
  // test 139 (R3): kosher as part of the product's own NAME (kept, no report) vs a symbol request — incl. unseen examples both ways
  'coarse kosher salt', 'Diamond Crystal kosher salt 3 lb', 'kosher sea salt', 'kosher flake salt', 'kosher dill pickles', 'Claussen kosher dill spears', 'kosher dill relish',
  'kosher-style hot dogs', 'kosher style pickles', 'kosher salt with an OU symbol', 'kosher salt and kosher gum', 'is this kosher salt', 'Kosher Salt',
  'kosher marshmallows', 'kosher gummy bears', 'kosher beef jerky', 'kosher wine', 'kosher pickles', 'salt that is kosher', 'is this salt kosher', 'salt with OU',
  'kosher for passover matzah', 'pickles with a kosher symbol', 'kosher and salt', 'kosher certified salt', 'sugar free kosher gum',
  'gum with a kosher symbol', 'kosher gum', 'crackers with an OU symbol', 'chocolate with a kosher symbol', 'certified kosher chocolate', 'peace symbol necklace', 'matzah',
  'hechsher wine', 'cheese that is kosher', 'kosher salt', 'olive oil with OU-D symbol', 'cereal with a symbol on it', 'Star-K certified vinegar', 'milk', 'OK kosher cookies', 'symbol', 'shoes', 'crackers with OU', 'Star-K gum', 'OU-D cookies', 'gum that has CRC', 'phone case with ok grip', 'OU crackers'];
const requestintent = [
  ...RI_AUD.map((t) => ({ kind: 'audience', text: t, out: plain(RIW.audienceOf(t)) })),
  ...RI_SYM.map((t) => ({ kind: 'symbol', text: t, asked: !!RIW.symbolAsked(t), stripped: RIW.stripSymbolWords(t) })),
  // test 139 (R3): the model's symbol_report flag never turns a kosher NAME into a symbol request
  ...RI_SYM.flatMap((t) => [true, false, null].map((f) => ({ kind: 'wanted', text: t, flag: f, name: !!RIW.kosherIsName(t), out: !!RIW.symbolWanted(t, f) }))),
  // test 139 (R2 / R7): one result's symbol as spoken, the same for a single search and a list item
  ...['shows OU', 'shows OU-D and Star-K', 'shows OK, OU and Star-K', 'no symbol listed', '', null, 'garbage'].map((l) => ({ kind: 'spoken', line: l, out: RIW.symbolSpoken(l) })),
];

// ---------------- test 139 (R1): the ONE echo verdict (turntalk.js echoVerdict / answerTo -> rules/EchoGuard.kt) ----------------
const EV_NOW = 1000000;
const EV_LINES = {
  greet: [{ text: "Hi Dana, what are you looking for today?", at: EV_NOW - 3000 }],
  results: [{ text: 'I found 3 results. 1. Nike running shoes, $59.99 at Walmart. 2. Adidas running shoes, $49.99 at Target.', at: EV_NOW - 2000 }],
  narration: [{ text: 'Looking for red running shoes now.', at: EV_NOW - 1500 }],
  store: [{ text: 'Amazon only, or all stores?', at: EV_NOW - 1500 }],
  list: [{ text: 'Your list or the family list?', at: EV_NOW - 1500 }],
  open: [{ text: 'Okay, do you want me to open Walmart?', at: EV_NOW - 1500 }],
  blue: [{ text: 'Do you want the blue one or the red one?', at: EV_NOW - 1500 }],
  old: [{ text: 'Amazon only, or all stores?', at: EV_NOW - 25000 }],
  two: [{ text: 'I found 3 results for milk.', at: EV_NOW - 9000 }, { text: 'Do you want me to add milk to your list?', at: EV_NOW - 1500 }],
};
const EV_T = { onHer: { onHer: true, tight: false, near: true }, tight: { onHer: true, tight: true, near: true }, near: { onHer: false, tight: false, near: true }, late: { onHer: false, tight: false, near: false } };
const EV_CASES = [
  // her own words heard back: echo (greeting / results / narration)
  ['greet', 'hi dana what are you looking for today'], ['greet', 'what are you looking for today'], ['greet', 'looking for today'], ['greet', 'hello'], ['greet', 'hi'],
  ['results', 'nike running shoes 59 99 at walmart'], ['results', 'found 3 results'], ['results', 'adidas running shoes'], ['results', 'nike runnin shoes at walmart'], ['results', 'the nike running shoes please'],
  ['results', 'number two'], ['results', 'nike'], ['results', 'nike running shoes in blue'],
  ['narration', 'looking for red running shoes now'], ['narration', 'red running shoes'], ['narration', 'red running shoes size 10'], ['narration', 'red running shoes under 50 dollars'],
  ['results', 'nike running shoes 59 dollars'], ['results', 'nike running shoes 70 dollars'], ['open', 'okay do you want me to open walmart'], ['open', 'okay do you want'], ['open', 'sure open walmart'],
  // real answers that repeat her words: never swallowed
  ['store', 'all stores'], ['store', 'amazon only'], ['store', 'yes amazon only'], ['store', 'just amazon'], ['store', 'all the stores please'], ['store', 'amazon only or all stores'],
  ['list', 'the family list'], ['list', 'family list'], ['list', 'list'], ['list', 'your list or the family list'],
  ['open', 'yes'], ['open', 'yes open walmart'], ['open', 'okay open walmart'], ['open', 'open walmart'], ['open', 'no thanks'],
  ['blue', 'the blue one'], ['blue', 'blue'], ['blue', 'the red one please'], ['blue', 'one'],
  ['old', 'all stores'], ['two', 'yes add milk'], ['two', 'add milk to your list'], ['two', 'found 3 results for milk'],
];
const echoverdict = [];
for (const [k, text] of EV_CASES) for (const tn of Object.keys(EV_T)) {
  const t = EV_T[tn];
  echoverdict.push({ lines: EV_LINES[k], text, now: EV_NOW, onHer: t.onHer, tight: t.tight, near: t.near, out: !!TT._echoVerdict(text, EV_LINES[k], EV_NOW, t), answer: !!TT._answerTo(text, EV_LINES[k][EV_LINES[k].length - 1].text, t) });
}

// ---------------- test 139 (R4): a named word heard a little wrong (hearing.js nameSoundMatch -> rules/Hearing.kt) ----------------
const NS = [['snoopie', ['snoopy', 'backpack', 'peanuts']], ['bluee', ['bluey', 'bottle']], ['blooey', ['bluey']], ['barbee', ['barbie', 'barney']], ['kity', ['kitty']], ['marvle', ['marvel', 'avengers']],
  ['pikachoo', ['pikachu']], ['frozn', ['frozen']], ['garfeild', ['garfield']], ['mickie', ['mickey', 'minnie']], ['elza', ['elsa', 'eliza']], ['sketchers', ['skechers']],
  ['moana', ['moan', 'mona']], ['nike', ['mike']], ['lunar', ['lunch', 'laptop']], ['totoro', ['tortoro']], ['abc', ['abcd']], ['snoopy', ['snoopy']], ['', ['x']], ['peppa', ['pepper', 'pippa']],
  ['lila', ['lilo', 'lola']], ['grinch', ['grinch', 'french']], ['minecraf', ['minecraft']], ['pokemon', ['pokémon']], ['spongebob', ['sponge', 'bob']]];
const namesound = NS.map(([h, l]) => ({ heard: h, list: l, out: plain(HR.nameSoundMatch(h, l)) }));

// ---------------- test 139 (R7): the one spoken-lines table (spokenlines.js -> rules/SpokenLines.kt) ----------------
const cLN = ctx(); load(cLN, 'spokenlines.js'); const LNW = cLN.BAIN_LINES;
const spokenlines = [
  ...LNW.ids().map((id) => ({ id, text: LNW.LINES[id] })),
  ...[['store_ask', { store: 'Amazon' }], ['store_scope', { store: 'Walmart' }], ['symbol_item_shows', { marks: 'OU' }], ['named_heard_as', { heard: 'Bluee', name: 'Bluey' }],
    ['kind_closest', { asked: 'earbuds', n: 3, kind: 'headphones' }], ['kind_closest', {}], ['nope', { a: 1 }]].map(([id, v]) => ({ id, vars: plain(v), out: LNW.line(id, v) })),
];

// ---------------- test 140 round 2: voice style ("British man, slower"), recorded sets, line counters ----------------
const cS = ctx(); let r2lang = 'en'; cS.BAIN_APP = { S: { get lang() { return r2lang; } }, setLang: (l) => { r2lang = l; return l; } };
for (const f of ['voiceprefs.js', 'voicelines.js', 'voicechoice.js', 'lineuse.js']) load(cS, f);
const VCS = cS.BAIN_VOICECHOICE, VLS = cS.BAIN_VOICELINES, LUS = cS.BAIN_LINEUSE;
const STYLE_TEXTS = ['British man, slower', 'British man slower please', 'australian woman', 'Hebrew woman faster', 'speak with a british accent', 'slower British accent', "a british man's voice", "men's shoes", 'british tea', 'slow cooker',
  'english muffins', 'American Girl doll', 'American girl', 'speak hebrew', 'speak slower', 'sound like a british guy', 'British English, slower', 'Irish man', "use a man's voice and talk faster", 'australian voice',
  'Aussie lady voice please', 'a calm British woman', 'American woman, normal speed', 'British woman, Australian man', 'faster and slower man', "I'd like a slower Australian man's voice", 'south african man', 'give me a British voice', 'british', 'woman',
  'בעברית קול של אישה', 'make it an English woman', 'talk more slowly British lady', 'uk female voice', 'canadian guy', 'canadian guy voice', 'indian accent faster', 'the british museum', 'man united shirt', 'slow fast'];
const round2 = [];
STYLE_TEXTS.forEach((t) => round2.push({ kind: 'style', text: t, out: plain(VCS.parseStyle(t)) }));
// the one confirmation line, from a fresh phone (marin, no accent, normal speed, English) — Android computes the same
['British man, slower', 'australian woman', 'Hebrew woman faster', 'slower British accent', 'Irish man', "use a man's voice and talk faster", 'uk female voice'].forEach((t) => {
  const c2 = ctx(); let l2 = 'en'; c2.BAIN_APP = { S: { get lang() { return l2; } }, setLang: (l) => { l2 = l; return l; } };
  for (const f of ['voiceprefs.js', 'voicelines.js', 'voicechoice.js']) load(c2, f);
  const st = c2.BAIN_VOICECHOICE.parseStyle(t);
  round2.push({ kind: 'styleLine', text: t, out: c2.BAIN_VOICECHOICE.applyStyle(st), voice: c2.BAIN_VOICECHOICE.current().voice, accent: c2.BAIN_VOICECHOICE.current().accent || null });
});
[['en', null, 'woman'], ['en', 'en-US', 'woman'], ['en-US', 'en-GB', 'woman'], ['en', 'en-AU', 'woman'], ['en', 'en-IE', 'woman'], ['he', 'en-GB', 'woman'], ['he-IL', null, 'woman'], ['en', 'en-GB', 'man'], ['he', null, 'man'], ['en', null, 'neutral'], ['es', null, 'woman'], ['en', 'en-ZA', 'woman'], ['en', '', '']]
  .forEach(([lang, accent, gender]) => round2.push({ kind: 'setfor', lang, accent, gender, out: VLS.setFor(lang, { accent, gender }) }));
VLS.CATALOG.forEach((e) => { if (e.en) ['en', 'he', 'es'].forEach((l) => round2.push({ kind: 'localize', text: e.en, lang: l, out: VLS.localize(e.en, l) })); });
['Looking for milk.', 'שלום', ''].forEach((t) => round2.push({ kind: 'localize', text: t, lang: 'he', out: VLS.localize(t, 'he') }));
// counters: one sequence of spoken lines -> what is stored (never the words of a dynamic line)
const LU_SEQ = [['Still checking more stores.', 'en', null, 'phone'], ['Still checking more stores.', 'en', null, 'clip'], ['Still checking more stores.', 'en', 'en-GB', 'clip'], ['ממשיכים לבדוק עוד חנויות.', 'he', null, 'phone'],
  ['Found 12 Nike shoes at Walmart for $59.', 'en', null, 'phone'], ['Okay, forget that.', 'en', 'en-AU', 'live'], ['Abriendo la cámara.', 'es', null, 'phone'], ['Goodbye.', 'en', 'en-IE', 'weird'], ['', 'en', null, 'phone'], ['Hi Dana, welcome.', 'he', null, 'phone']];
LU_SEQ.forEach(([text, lang, accent, route]) => {
  cS.localStorage.setItem('ain.voiceChoice', JSON.stringify({ voice: 'marin', accent }));
  round2.push({ kind: 'lineuse', text, lang, accent, route, out: LUS.note(text, lang, route) });
});
const luState = JSON.parse(cS.localStorage.getItem(LUS.KEY));
round2.push({ kind: 'lineuseState', n: luState.n, other: luState.other, report: LUS.reportLine().replace(/^Since \S+:/, 'Since DATE:') });
['line counts', 'which lines do you say most', 'reset line counts', 'line counts off', 'line counts on', 'Line counts please', 'count my lines', 'line dancing shoes'].forEach((t) => round2.push({ kind: 'lineuseMatch', text: t, out: LUS.match(t) }));

// test 145 (item 1): voice replay rig — 60 synthetic clips (frames from the REAL noisegate.js frame() over synthetic PCM,
// recognizer words, her line) through voicereplay.js (noisegate judge/turnVerdict + bargein + intent bareAck + vcmd yesNoAny)
// -> Android live/VoiceReplay.kt must give the identical answer for every clip (VoiceReplayParityTest).
const { buildClips: vrBuild } = await import(pathToFileURL(path.join(WEB, 'tests', 'lib-voice-replay.mjs')).href);
const cVR = ctx({ Float32Array, Float64Array, Int16Array, document: { addEventListener() {}, removeEventListener() {}, getElementById() { return null; }, querySelector() { return null; }, querySelectorAll() { return []; }, createElement() { return { style: {}, setAttribute() {}, appendChild() {} }; }, body: null, documentElement: { lang: 'en' } } });
for (const f of ['i18n.js', 'vcmd-i18n.js', 'intent.js', 'vcmd.js', 'noisegate.js', 'bargein.js', 'voicereplay.js']) load(cVR, f);
const replay60 = vrBuild(cVR.BAIN_GATE).map((k) => ({ id: k.id, gate: k.gate, audio: k.audio, her: k.her, herMs: k.herMs, duplex: k.duplex, hop: k.hop, askedYesNo: k.askedYesNo, words: k.words, frames: k.frames, expect: k.expect, out: plain(cVR.BAIN_VOICEREPLAY.replay(k)) }));
if (replay60.length !== 60) { console.error('replay rig must have 60 clips, has ' + replay60.length); process.exit(2); }

// test 145 (item 2): phone-test trace — the same words, code alphabet and spoken line on Android (data/PhoneTrace.kt)
const cPT = ctx(); load(cPT, 'phonetrace.js'); const PT = cPT.BAIN_PHONETRACE;
const PT_TEXTS = ['that was wrong', 'That was wrong.', "that's wrong", 'thats wrong', 'that is wrong', 'wrong answer', 'Wrong answer!', 'that was the wrong answer', 'that was the wrong one', 'no that was wrong',
  'hey AIN Shop that was wrong', 'that was wrong again', 'you got that wrong', 'mark that as wrong', "that's not right", 'that was a mistake', 'זה לא נכון', 'טעות', 'זה היה לא נכון',
  'that one was wrong', 'number 2 was wrong', 'wrong', "that's right", 'right', 'what went wrong', 'wrong size shoes', 'that was wrong size', '', 'that was wrong and find me shoes'];
const phonetrace = PT_TEXTS.map((t) => ({ kind: 'match', text: t, out: PT.match(t) }))
  .concat([[0, 0, 0, 0, 0], [0.99, 0.5, 0.25, 0.75, 0.1], [0.049, 0.051, 0.999999, 0.33, 0.66]].map((seq) => { let i = 0; const id = PT.newId(() => seq[i++]); return { kind: 'id', seq, out: id, en: PT.line(id, 'en'), he: PT.line(id, 'he') }; }))
  .concat([{ kind: 'consts', ALPHA: PT.ALPHA }]);

const files = { 'round2.json': round2, 'echoverdict.json': echoverdict, 'namesound.json': namesound, 'spokenlines.json': spokenlines, 'requestintent.json': requestintent, 'michealth.json': michealth, 'noisegate.json': noisegate, 'extras.json': extras, 'hearing.json': hearing, 'wholeitem.json': wholeitem, 'theme.json': theme, 'bargein.json': bargein, 'waitsound.json': waitsound, 'cues.json': cues, 'clarify.json': clarify, 'fragments.json': fragments, 'bareack.json': bareack, 'strictyes.json': strictyes, 'buytarget.json': buytarget,
  'buyfacts.json': buyfacts, 'reviews.json': reviews, 'firstsentence.json': firstsentence, 'name.json': name, 'greet.json': greet, 'runninglow.json': runninglow, 'memory.json': memory, 'yesno.json': yesno, 'learn.json': learn, 'replay60.json': replay60, 'phonetrace.json': phonetrace };

let stale = [];
if (!CHECK) fs.mkdirSync(OUT, { recursive: true });
for (const [f, data] of Object.entries(files)) {
  const body = JSON.stringify({ source: 'config.json web_source_dir (the one web copy)', generated_by: 'ain-shop-shared/tools/make-parity-fixtures.mjs', cases: data }, null, 1) + '\n';
  const p = path.join(OUT, f);
  if (CHECK) { if (!fs.existsSync(p) || fs.readFileSync(p, 'utf8') !== body) stale.push(f); }
  else fs.writeFileSync(p, body);
}
const total = Object.values(files).reduce((a, d) => a + d.length, 0);
if (CHECK) {
  if (stale.length) { console.log('STALE parity fixtures (web rules changed; re-run without --check, then run the Android unit tests): ' + stale.join(', ')); process.exit(1); }
  console.log('parity fixtures up to date: ' + Object.keys(files).length + ' files, ' + total + ' cases');
} else console.log('wrote ' + Object.keys(files).length + ' parity fixture files, ' + total + ' cases → ' + path.relative(process.cwd(), OUT));
