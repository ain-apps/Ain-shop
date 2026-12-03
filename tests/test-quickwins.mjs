// Quick wins (test copy only): NO live searches, NO audio needed.
// Tests site/quickwins.js. Run: node tests/test-quickwins.mjs
import fs from 'fs';
import { fileURLToPath } from 'url';
import path from 'path';

const dir = path.dirname(fileURLToPath(import.meta.url));
const src = fs.readFileSync(path.join(dir, '..', 'site', 'quickwins.js'), 'utf8');
eval(src);
const Q = globalThis.BAIN_QUICKWINS;

let pass = 0, fail = 0;
function check(name, cond, extra) {
  if (cond) { pass++; console.log('PASS ' + name); }
  else { fail++; console.log('FAIL ' + name + (extra ? ' — ' + extra : '')); }
}

// ---------- 1. priceVerdict ----------
// History is prices the app ACTUALLY recorded: {price, date}.
const hist90 = [
  { price: 69.99, date: '2026-09-10T00:00:00Z' },
  { price: 59.99, date: '2026-10-05T00:00:00Z' },
  { price: 54.99, date: '2026-11-20T00:00:00Z' }
];
const NOW = '2026-12-03T00:00:00Z';

check('verdict: lowest in 90 days',
  Q.priceVerdict({ price: 49.99, currency: 'USD' }, hist90, { now: NOW }) === "Lowest we've seen in the last 90 days.",
  Q.priceVerdict({ price: 49.99, currency: 'USD' }, hist90, { now: NOW }));

check('verdict: 21% off, was $69.99 (sale price on the listing)',
  Q.priceVerdict({ price: 54.99, was_price: 69.99, currency: 'USD' }, hist90, { now: NOW }) === '21% off \u2014 was $69.99.',
  Q.priceVerdict({ price: 54.99, was_price: 69.99, currency: 'USD' }, hist90, { now: NOW }));

check('verdict: exact discount math (49.99 from 69.99 is 29%)',
  Q.priceVerdict({ price: 49.99, was_price: 69.99, currency: 'USD' }, hist90, { now: NOW }) === '29% off \u2014 was $69.99.',
  Q.priceVerdict({ price: 49.99, was_price: 69.99, currency: 'USD' }, hist90, { now: NOW }));

const histWeek = [
  { price: 49.99, date: '2026-11-20T00:00:00Z' },
  { price: 49.99, date: '2026-11-26T00:00:00Z' }
];
check('verdict: same as last week',
  Q.priceVerdict({ price: 49.99, currency: 'USD' }, histWeek, { now: NOW }) === 'Same price as last week.',
  Q.priceVerdict({ price: 49.99, currency: 'USD' }, histWeek, { now: NOW }));

// No verdict without enough seen prices — the hard rule.
check('verdict: null with no history', Q.priceVerdict({ price: 49.99 }, [], { now: NOW }) === null);
check('verdict: null with one seen price', Q.priceVerdict({ price: 49.99 }, [{ price: 69.99, date: '2026-11-20T00:00:00Z' }], { now: NOW }) === null);
check('verdict: null with null history', Q.priceVerdict({ price: 49.99 }, null, { now: NOW }) === null);
check('verdict: null when history has bad entries only',
  Q.priceVerdict({ price: 49.99 }, [{ price: 'call for price', date: '2026-11-20' }, { price: 0, date: '2026-11-26' }], { now: NOW }) === null);

// No verdict when there is no lower price seen (price went up / flat with no last-week point).
check('verdict: null when price went up',
  Q.priceVerdict({ price: 79.99, currency: 'USD' }, hist90, { now: NOW }) === null,
  Q.priceVerdict({ price: 79.99, currency: 'USD' }, hist90, { now: NOW }));
check('verdict: null when all seen prices equal and none is last week',
  Q.priceVerdict({ price: 49.99 }, [{ price: 49.99, date: '2026-09-10T00:00:00Z' }, { price: 49.99, date: '2026-09-12T00:00:00Z' }], { now: NOW }) === null);
check('verdict: null when was_price is below current price (not a sale)',
  Q.priceVerdict({ price: 49.99, was_price: 39.99, currency: 'USD' }, histWeek, { now: NOW }) !== null &&
  Q.priceVerdict({ price: 49.99, was_price: 39.99, currency: 'USD' }, histWeek, { now: NOW }).indexOf('off') === -1,
  Q.priceVerdict({ price: 49.99, was_price: 39.99, currency: 'USD' }, histWeek, { now: NOW }));

// A price older than 90 days does not count: the old $39.99 is
// ignored, so $45.00 IS the lowest seen in the last 90 days…
const histOld = [
  { price: 39.99, date: '2026-08-01T00:00:00Z' },
  { price: 69.99, date: '2026-11-20T00:00:00Z' }
];
check('verdict: old lower price outside 90 days is ignored',
  Q.priceVerdict({ price: 45.00, currency: 'USD' }, histOld, { now: NOW }) === "Lowest we've seen in the last 90 days.",
  Q.priceVerdict({ price: 45.00, currency: 'USD' }, histOld, { now: NOW }));
// …but a lower price INSIDE the window blocks "lowest".
check('verdict: null when a lower price was seen inside 90 days',
  Q.priceVerdict({ price: 59.99, currency: 'USD' }, [
    { price: 49.99, date: '2026-11-20T00:00:00Z' },
    { price: 69.99, date: '2026-11-25T00:00:00Z' }
  ], { now: NOW }) === null);

// No current price on the product: latest seen price is "now", still needs 2+ points.
check('verdict: works off latest seen price when product has none',
  Q.priceVerdict({}, [{ price: 69.99, date: '2026-10-05T00:00:00Z' }, { price: 49.99, date: '2026-11-26T00:00:00Z' }], { now: NOW }) === "Lowest we've seen in the last 90 days.",
  Q.priceVerdict({}, [{ price: 69.99, date: '2026-10-05T00:00:00Z' }, { price: 49.99, date: '2026-11-26T00:00:00Z' }], { now: NOW }));

// ---------- 2. cheaperElsewhere ----------
const chosen = { title: 'Nike Air Zoom Pegasus 40 running shoes', price: 49.99, currency: 'USD', store: 'Nike' };
const others = [
  { title: 'Nike Air Zoom Pegasus 40 men\u2019s running shoes', price: 42.99, currency: 'USD', store: 'Walmart' },
  { title: 'Nike Air Zoom Pegasus 40 running shoes', price: 59.99, currency: 'USD', store: 'Amazon' },
  { title: 'Adidas Ultraboost running shoes', price: 29.99, currency: 'USD', store: 'Target' },
  { title: 'Nike Air Zoom Pegasus 40 running shoes', price: 44.99, currency: 'USD', store: 'Nike' }
];
check('cheaperElsewhere: names cheapest other store for the same product',
  Q.cheaperElsewhere(chosen, others) === 'Yes \u2014 the same one at Walmart for $42.99, that\'s $7.00 less.',
  Q.cheaperElsewhere(chosen, others));
check('findCheaperElsewhere: structured hit',
  (() => { const h = Q.findCheaperElsewhere(chosen, others); return h && h.store === 'Walmart' && h.price === 42.99 && Math.abs(h.saving - 7) < 0.001; })());
check('cheaperElsewhere: null when nothing else is cheaper',
  Q.cheaperElsewhere(chosen, [
    { title: 'Nike Air Zoom Pegasus 40 running shoes', price: 59.99, store: 'Amazon' },
    { title: 'Nike Air Zoom Pegasus 40 running shoes', price: 49.99, store: 'Walmart' }
  ]) === null);
check('cheaperElsewhere: null when other stores only have a different product',
  Q.cheaperElsewhere(chosen, [{ title: 'Adidas Ultraboost running shoes', price: 19.99, store: 'Target' }]) === null);
check('cheaperElsewhere: null with no other results', Q.cheaperElsewhere(chosen, []) === null);
check('cheaperElsewhere: null when chosen price is missing', Q.cheaperElsewhere({ title: 'Milk', store: 'Target' }, others) === null);
check('cheaperElsewhere: same-store listing does not count',
  Q.cheaperElsewhere(chosen, [{ title: 'Nike Air Zoom Pegasus 40 running shoes', price: 39.99, store: 'Nike' }]) === null);
check('titleSimilarity: same product, extra words', Q.titleSimilarity('Nike Air Zoom Pegasus 40 running shoes', 'Nike Air Zoom Pegasus 40 men\u2019s running shoes') >= 0.6);
check('titleSimilarity: different product is low', Q.titleSimilarity('Nike Air Zoom Pegasus 40 running shoes', 'Adidas Ultraboost running shoes') < 0.6);
check('titleSimilarity: single-word identical titles match', Q.titleSimilarity('Milk', 'Milk') === 1);

// Command matcher.
['cheaper?', 'Cheaper elsewhere', 'same thing cheaper', 'anywhere cheaper', 'find it cheaper', 'cheaper at another store', 'is it cheaper elsewhere', 'can you find it cheaper', 'cheaper please'].forEach((t, i) => {
  check('command: matches "' + t + '"', Q.isCheaperElsewhereCommand(t) === true, t);
});
['the cheaper one', 'the cheapest one', 'buy the shoes', 'tell me more about number 2', '', 'cheaper shoes please'].forEach((t) => {
  check('command: does not match "' + (t || '(empty)') + '"', Q.isCheaperElsewhereCommand(t) === false, t);
});

// ---------- 3. detectLanguage ----------
const CODES = Q.LANGUAGES;
check('detect: explicit setting always wins, never overridden',
  (() => { const r = Q.detectLanguage('quiero comprar zapatos', CODES, 'he'); return r && r.code === 'he' && r.confidence === 1 && r.source === 'explicit'; })(),
  JSON.stringify(Q.detectLanguage('quiero comprar zapatos', CODES, 'he')));
check('detect: Hebrew script', (() => { const r = Q.detectLanguage('אני רוצה לקנות נעליים', CODES, null); return r && r.code === 'he' && r.confidence >= 0.6; })());
check('detect: Yiddish (Hebrew script + Yiddish words)',
  (() => { const r = Q.detectLanguage('איך וויל קויפן שיך', CODES, null); return r && r.code === 'yi'; })(),
  JSON.stringify(Q.detectLanguage('איך וויל קויפן שיך', CODES, null)));
check('detect: Arabic script', (() => { const r = Q.detectLanguage('اريد ان اشتري حذاء', CODES, null); return r && r.code === 'ar'; })());
check('detect: Spanish words', (() => { const r = Q.detectLanguage('quiero comprar zapatos, por favor', CODES, null); return r && r.code === 'es' && r.confidence >= 0.6; })());
check('detect: French words', (() => { const r = Q.detectLanguage('je veux acheter des chaussures, merci', CODES, null); return r && r.code === 'fr'; })());
check('detect: German words', (() => { const r = Q.detectLanguage('ich will schuhe kaufen, bitte', CODES, null); return r && r.code === 'de'; })());
check('detect: Japanese script', (() => { const r = Q.detectLanguage('靴を買いたいです', CODES, null); return r && r.code === 'ja'; })());
check('detect: Korean script', (() => { const r = Q.detectLanguage('신발을 사고 싶어요', CODES, null); return r && r.code === 'ko'; })());
check('detect: Russian words (Cyrillic)', (() => { const r = Q.detectLanguage('хочу купить обувь, сколько стоит', CODES, null); return r && r.code === 'ru'; })(),
  JSON.stringify(Q.detectLanguage('хочу купить обувь, сколько стоит', CODES, null)));
check('detect: Cyrillic with no known words returns null (never guesses)',
  Q.detectLanguage('ъыь эюя', CODES, null) === null);
check('detect: null on low confidence (one English word only)',
  Q.detectLanguage('shoes', CODES, null) === null);
check('detect: null on empty transcript', Q.detectLanguage('', CODES, null) === null);
check('detect: null on a bare product phrase with no language signal',
  Q.detectLanguage('red running shoes', CODES, null) === null);
check('detect: null on a tie between two languages',
  Q.detectLanguage('quiero acheter', CODES, null) === null,
  JSON.stringify(Q.detectLanguage('quiero acheter', CODES, null)));
check('detect: only returns codes from the given list',
  Q.detectLanguage('אני רוצה לקנות נעליים', ['en', 'es'], null) === null);
check('detect: Hindi words (Devanagari)', (() => { const r = Q.detectLanguage('मुझे जूते खरीदना है, कृपया', CODES, null); return r && r.code === 'hi'; })());

// ---------- 4. earcons ----------
check('earconSpec: 1/2/3 are distinct pitches', (() => {
  const a = Q.earconSpec(1), b = Q.earconSpec(2), c = Q.earconSpec(3);
  return a && b && c && a.freq !== b.freq && b.freq !== c.freq && a.freq !== c.freq && a.freq === 523 && b.freq === 659 && c.freq === 784;
})(), JSON.stringify([Q.earconSpec(1), Q.earconSpec(2), Q.earconSpec(3)]));
check('earconSpec: invalid number is null', Q.earconSpec(0) === null && Q.earconSpec(4) === null && Q.earconSpec('x') === null);
check('resultEarcon: no audio available returns false, never throws',
  Q.resultEarcon(1) === false);
check('resultEarcon: invalid number returns false', Q.resultEarcon(9) === false);
check('resultEarcon: reuses BAIN_BEEPS when present',
  (() => {
    let heard = [];
    globalThis.BAIN_BEEPS = { play: (f, ms) => { heard.push([f, ms]); } };
    let ok = false;
    try { ok = Q.resultEarcon(2) === true && heard.length === 1 && heard[0][0] === 659; } finally { delete globalThis.BAIN_BEEPS; }
    return ok;
  })());
check('resultEarcon: a throwing BAIN_BEEPS returns false, never throws',
  (() => {
    globalThis.BAIN_BEEPS = { play: () => { throw new Error('no audio'); } };
    let ok = false;
    try { ok = Q.resultEarcon(1) === false; } catch (e) { ok = false; } finally { delete globalThis.BAIN_BEEPS; }
    return ok;
  })());

// ---------- module hygiene ----------
check('no storage or network use', src.indexOf('localStorage') === -1 && src.indexOf('fetch(') === -1 && src.indexOf('XMLHttpRequest') === -1);
check('speak: no BAIN_CONVO returns text', (() => { delete globalThis.BAIN_CONVO; return Q.speak('Hello.') === 'Hello.'; })());

console.log(JSON.stringify({ total: pass + fail, passed: pass, failed: fail }));
if (fail) process.exit(1);
