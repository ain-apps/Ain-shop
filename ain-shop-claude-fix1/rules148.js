// AIN Shop — test 148. The eight global rules Nati approved (Dec 31 2026, from the bulb case
// "50 volt white bulbs" -> ONE result). General rules only: no item table, no per-query patch.
// Pure functions, no imports (attributes.js imports this, so it must stay standalone).
//
//  1. UNITS ARE SPECS, NOT BRANDS: volt / watt / amp / mAh / lumen / kelvin / inch / GB / TB / oz / lb / ml / psi / Hz
//     never must-match; "50 watt" = "50W" = "50-Watt"; they RANK, they never drop (specRank).
//  5. NUMBERS READ SENSIBLY: fifty = 50, one twenty = 120; a number + unit that is nonsense for the item
//     is read as the likely unit and SAID ("I took 50 volt as 50 watt"); nearby values rank lower (fixUnits).
//  6. ONE SHARED SYNONYM / ABBREVIATION LIST: inch / in / ", pack / pk, XL / extra large, fridge /
//     refrigerator, tee / t-shirt (canonSpec + SHARED_SYNONYMS, used by the tokenizer for query AND title).
//  7. ASK BEFORE RESULTS, NOT AFTER: at most ONE question, only when the answer splits the results, before
//     the search (splitQuestion). A tip is never turned into a question after results.
//  8. LEARN FROM EVERY THIN SEARCH: a search that ends under 3 results is logged with which filter dropped
//     what and why (thinRecord / wordClass). Logging only: nothing changes by itself.
//  (2 = only known brand / model / stressed words must-match, 3 = one word never kills results, 4 = result
//   floor + one widening: see mustmatch.js (musts + relax ladder) and _worker.js widenSearch.)

// ---------------------------------------------------------------- numbers
const ONES = { zero: 0, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12, thirteen: 13, fourteen: 14, fifteen: 15, sixteen: 16, seventeen: 17, eighteen: 18, nineteen: 19 };
const TENS = { twenty: 20, thirty: 30, forty: 40, fifty: 50, sixty: 60, seventy: 70, eighty: 80, ninety: 90 };
const NUMWORD = Object.keys(ONES).concat(Object.keys(TENS), ['hundred', 'thousand', 'and', 'a']).filter((w) => w !== 'a' && w !== 'and');

// Unit words a number can carry -> the short canonical token. The canonical token is what titles and
// requests are both folded to ("50 watt", "50-Watt", "50W" -> "50w").
const UNIT_CANON = {
  watt: 'w', watts: 'w', w: 'w',
  volt: 'v', volts: 'v', v: 'v',
  amp: 'a', amps: 'a', ampere: 'a', amperes: 'a',
  mah: 'mah', milliamp: 'mah', milliamps: 'mah',
  lumen: 'lm', lumens: 'lm', lm: 'lm',
  kelvin: 'k', kelvins: 'k',
  terabyte: 'tb', terabytes: 'tb', tb: 'tb',
  gigabyte: 'gb', gigabytes: 'gb', gig: 'gb', gigs: 'gb', gb: 'gb',
  megabyte: 'mb', megabytes: 'mb', mb: 'mb',
  inch: 'in', inches: 'in',
  foot: 'ft', feet: 'ft', ft: 'ft',
  meter: 'm', meters: 'm', metre: 'm', metres: 'm',
  centimeter: 'cm', centimeters: 'cm', centimetre: 'cm', centimetres: 'cm', cm: 'cm',
  millimeter: 'mm', millimeters: 'mm', millimetre: 'mm', millimetres: 'mm', mm: 'mm',
  ounce: 'oz', ounces: 'oz', oz: 'oz',
  pound: 'lb', pounds: 'lb', lb: 'lb', lbs: 'lb',
  kilogram: 'kg', kilograms: 'kg', kg: 'kg',
  gram: 'g', grams: 'g',
  milliliter: 'ml', milliliters: 'ml', millilitre: 'ml', millilitres: 'ml', ml: 'ml',
  liter: 'l', liters: 'l', litre: 'l', litres: 'l',
  psi: 'psi', hz: 'hz', hertz: 'hz', rpm: 'rpm', btu: 'btu', btus: 'btu', hp: 'hp', horsepower: 'hp',
  pack: 'pk', packs: 'pk', pk: 'pk', pck: 'pk', pcs: 'pc', pc: 'pc', piece: 'pc', pieces: 'pc',
  count: 'ct', ct: 'ct',
};
// Words (spoken forms) that are units by themselves: never a brand, never a must (Rule 1).
const UNIT_WORDS = new Set(Object.keys(UNIT_CANON).filter((w) => w.length > 1 || w === 'w' || w === 'v'));
['ah', 'kwh', 'wh', 'mp', 'megapixel', 'megapixels', 'kbps', 'mbps', 'ghz', 'mhz', 'khz', 'dpi', 'fps', 'cc', 'gal', 'gallon', 'gallons', 'qt', 'quart', 'quarts', 'pint', 'pints', 'yard', 'yards', 'mile', 'miles', 'degree', 'degrees', 'percent', 'watthour', 'amphour', 'candela', 'mph', 'kph']
  .forEach((w) => UNIT_WORDS.add(w));
export const isUnitWord = (w) => UNIT_WORDS.has(String(w || '').toLowerCase());
// A joined spec token: 50w, 120v, 2tb, 5000mah, 3pk, 16gb, 10ft, 65in, 2700k, 800lm, 3m, xl-sizes are NOT specs.
const SPEC_TOKEN = /^(\d+(?:\.\d+)?)(w|v|a|mah|lm|k|tb|gb|mb|in|ft|m|cm|mm|oz|lb|kg|g|ml|l|psi|hz|rpm|btu|hp|pk|pc|ct|qt|gal|ah|kwh|wh|mp|ghz|mhz|dpi|fps)$/;
export function specToken(t) { const m = SPEC_TOKEN.exec(String(t || '').toLowerCase()); return m ? { text: m[0], num: parseFloat(m[1]), unit: m[2] } : null; }
export const isSpecToken = (t) => !!specToken(t);

// "fifty" -> 50, "one twenty" -> 120, "twenty five" -> 25, "five thousand" -> 5000, "two hundred" -> 200.
// Returns null when the words are not a number.
export function wordsToNumber(words) {
  const ws = (Array.isArray(words) ? words : String(words || '').toLowerCase().split(/[\s-]+/)).filter(Boolean);
  if (!ws.length) return null;
  if (ws.length === 1 && /^\d+$/.test(ws[0])) return parseInt(ws[0], 10);
  let total = 0, cur = 0, any = false, lastTens = false, lastOnes = false, hundredsDigit = null;
  // "one twenty" / "two fifty" = hundreds digit + tens (120, 250): a digit word followed directly by a tens word
  if (ws.length === 2 && ONES[ws[0]] >= 1 && ONES[ws[0]] <= 9 && TENS[ws[1]] != null) return ONES[ws[0]] * 100 + TENS[ws[1]];
  if (ws.length === 3 && ONES[ws[0]] >= 1 && ONES[ws[0]] <= 9 && TENS[ws[1]] != null && ONES[ws[2]] >= 1 && ONES[ws[2]] <= 9 && ws[0] !== ws[1]) return ONES[ws[0]] * 100 + TENS[ws[1]] + ONES[ws[2]];
  for (const w of ws) {
    if (w === 'and') continue;
    if (ONES[w] != null) { if (lastOnes) return null; cur += ONES[w]; lastOnes = true; lastTens = false; any = true; }
    else if (TENS[w] != null) { if (lastTens || lastOnes) return null; cur += TENS[w]; lastTens = true; lastOnes = false; any = true; }
    else if (w === 'hundred') { if (!any) return null; cur = (cur || 1) * 100; lastTens = false; lastOnes = false; }
    else if (w === 'thousand') { if (!any) return null; total += (cur || 1) * 1000; cur = 0; lastTens = false; lastOnes = false; }
    else return null;
  }
  void hundredsDigit;
  return any ? total + cur : null;
}

const NUMW_RE = new RegExp('\\b(?:' + NUMWORD.join('|') + ')(?:[\\s-]+(?:and[\\s-]+)?(?:' + NUMWORD.join('|') + ')){0,3}\\b', 'g');
const UNITISH = new Set([...UNIT_WORDS, 'pack', 'packs', 'count', 'pieces', 'piece', 'inch', 'inches', 'foot', 'feet']);
// Spoken numbers in front of a unit / pack word become digits: "fifty volt" -> "50 volt", "three pack" -> "3 pack",
// "one twenty volt" -> "120 volt". A number word NOT followed by a unit is left alone ("one piece swimsuit" stays).
export function numberize(text) {
  const s = String(text == null ? '' : text);
  return s.replace(NUMW_RE, (m, off) => {
    const after = s.slice(off + m.length).replace(/^[\s-]+/, '').split(/[^a-zA-Z"]+/)[0].toLowerCase();
    if (!after || !UNITISH.has(after)) return m;
    if (/^pieces?$|^pc$/.test(after) && /^(one|two)$/i.test(m.trim())) return m;   // "one piece" / "two piece" swimsuits
    const words = m.toLowerCase().split(/[\s-]+/);
    const n = wordsToNumber(words);
    return n == null ? m : String(n);
  });
}

// ---------------------------------------------------------------- shared synonyms / abbreviations (Rule 6)
// ONE list. Each group: the words that mean the same for matching. The FIRST is the canonical form the
// tokenizer folds the others to (phrases fold before words).
export const SHARED_SYNONYMS = [
  ['xxl', 'extra extra large', '2xl', 'xx-large', 'double xl'],
  ['xl', 'extra large', 'x-large', 'x large'],
  ['xs', 'extra small', 'x-small', 'x small'],
  ['refrigerator', 'fridge'],
  ['tshirt', 't-shirt', 't shirt', 'tee shirt', 'tee-shirt', 'tshirts'],   // a bare "tee" = t-shirt too, but only through the SYNONYMS pair (golf tee stays a tee)
  ['tee', 'tshirt'],
  ['pack', 'pk', 'pck'],
  ['inch', 'in', '"'],
  ['television', 'tv'],
  ['cellphone', 'cell phone', 'mobile phone'],
];
const PHRASES = [];
for (const g of SHARED_SYNONYMS) for (const v of g.slice(1)) if (/[\s-]/.test(v) && v !== '"') PHRASES.push([v, g[0]]);
PHRASES.sort((a, b) => b[0].length - a[0].length);
const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const PHRASE_RES = PHRASES.map(([from, to]) => [new RegExp('(?<![a-z0-9])' + esc(from).replace(/[\s-]+/g, '[\\s-]+') + '(?![a-z0-9])', 'g'), to]);

// The ONE text fold used for BOTH the request and every title (attributes.js tokenize calls it first):
// spoken numbers -> digits, number + unit joined and canonical ("50 watt" / "50-Watt" / "50 W" -> "50w",
// "2 terabyte" -> "2tb", "65 inch" / 65" -> "65in", "3 pack" / "3-pk" / "pack of 3" -> "3pk"),
// sizes and tee words folded ("extra large" -> "xl", "tee" / "t-shirt" -> "tshirt").
const JOIN_RE = /(?<![a-z0-9.])(\d+(?:\.\d+)?)\s*-?\s*([a-z]{1,11})(?![a-z0-9])/g;   // the unit is looked up in UNIT_CANON (no big alternation: this runs on every title)
const PACK_OF = /(?<![a-z0-9])(?:pack|pk|case|box|set)\s+of\s+(\d{1,3})(?![a-z0-9])/gi;
const QUOTE_INCH = /(?<![a-z0-9.])(\d+(?:\.\d+)?)\s*(?:"|”|″|''|’’)/g;
const IN_AMB = /(?<![a-z0-9])(\d+(?:\.\d+)?)\s*-?\s*in(?![a-z0-9])(?!\s*(?:1\b|one\b|the\b|a\b|an\b|my\b|your\b|our\b|\d))/gi;
const NUMSET = new Set(NUMWORD);
function hasNumWord(s) { const ws = s.match(/[a-z]{3,8}/g); if (!ws) return false; for (let i = 0; i < ws.length; i++) if (NUMSET.has(ws[i])) return true; return false; }
const PHRTRIG = /extra|x[\s-]?(?:large|small)|double|t[\s-]?shirt|tee[\s-]?shirt|tshirts/;
const CANON_MEMO = new Map();
export function canonSpec(text) {
  const key = String(text == null ? '' : text);
  const hit = CANON_MEMO.get(key);
  if (hit !== undefined) return hit;
  const out = canonSpecRaw(key);
  if (CANON_MEMO.size > 40000) CANON_MEMO.clear();
  CANON_MEMO.set(key, out);
  return out;
}
function canonSpecRaw(text) {
  let s = String(text == null ? '' : text).toLowerCase();
  if (!s) return s;
  const hasDigit = /\d/.test(s), hasQuote = /["\u201d\u2033]|''/.test(s);
  const hasPhrase = PHRTRIG.test(s);
  const numWord = hasNumWord(s), pk = /\bpc?k\b|\bpck\b/.test(s);
  if (!hasDigit && !hasQuote && !hasPhrase && !numWord && !pk) return s;   // speed: the tokenizer runs on every title
  if (numWord) s = numberize(s);
  if (hasQuote) s = s.replace(QUOTE_INCH, ' $1in ');
  if (hasDigit || numWord) { if (/\bof\s+\d/.test(s)) s = s.replace(PACK_OF, ' $1pk '); }
  if (hasPhrase) for (const [re, to] of PHRASE_RES) s = s.replace(re, ' ' + to + ' ');
  if (hasDigit || numWord) {
    s = s.replace(JOIN_RE, (m, n, u) => { const c = Object.prototype.hasOwnProperty.call(UNIT_CANON, u) ? UNIT_CANON[u] : null; return c ? ' ' + n + c + ' ' : m; });
    if (/\d\s*-?\s*in\b/.test(s)) s = s.replace(IN_AMB, ' $1in ');
  }
  if (pk) s = s.replace(/(?<![a-z0-9])(?:pk|pck)(?![a-z0-9])/g, 'pack');   // a bare "pk" = "pack"
  return s;
}

// ---------------------------------------------------------------- specs of a request (Rule 1 ranking)
// -> [{ text: '50w', num: 50, unit: 'w' }] for every number + unit the text says, in any spelling.
export function specsOf(text) {
  const out = [];
  const s = canonSpec(text).replace(/[^a-z0-9.]+/g, ' ');
  for (const t of s.split(' ')) { const sp = specToken(t); if (sp && !out.some((o) => o.text === sp.text)) out.push(sp); }
  return out;
}
// Spec rank of ONE listing against the asked specs: 2 = shows every asked spec, 1 = says nothing about the
// asked units (unknown), 0 = shows the unit with ANOTHER value (nearby / different: ranked lower, never dropped).
export function specRank(title, asked) {
  if (!asked || !asked.length) return 1;
  const have = specsOf(title);
  let best = 2;
  for (const a of asked) {
    if (have.some((h) => h.text === a.text)) continue;
    const sameUnit = have.filter((h) => h.unit === a.unit);
    if (a.unit === 'pk' || a.unit === 'ct') { if (sameUnit.length) best = Math.min(best, 0); else best = Math.min(best, 1); continue; }
    best = Math.min(best, sameUnit.length ? 0 : 1);
  }
  // all asked specs present -> 2; otherwise the lowest applies
  return asked.every((a) => have.some((h) => h.text === a.text)) ? 2 : best === 2 ? 1 : best;
}
// "nearby" value of a listing for the same unit (within 25%) — a tie-break inside rank 0 only.
export function specNear(title, asked) {
  const have = specsOf(title);
  return (asked || []).some((a) => have.some((h) => h.unit === a.unit && h.num !== a.num && Math.abs(h.num - a.num) / Math.max(h.num, a.num) <= 0.25));
}
// Stable re-order by spec rank (exact first, unknown next, other value last). Never drops.
export function rankBySpecs(products, query) {
  const asked = specsOf(query);
  if (!asked.length || !Array.isArray(products)) return products;
  const tier = (p) => { const r = specRank(String((p && (p.title || p.name)) || '') + ' ' + String((p && p.short_name) || ''), asked); return r === 2 ? 0 : r === 1 ? (specNear(String((p && p.title) || ''), asked) ? 1 : 2) : 3; };
  return products.map((p, i) => [tier(p), i, p]).sort((a, b) => a[0] - b[0] || a[1] - b[1]).map((x) => x[2]);
}

// ---------------------------------------------------------------- numbers that do not fit the item (Rule 5)
// A number + unit that cannot be right for the item is read as the likely unit and said out loud.
const REAL_BULB_VOLTS = new Set([1.5, 3, 5, 6, 12, 24, 36, 48, 110, 115, 120, 125, 130, 220, 230, 240, 277]);
const CONTEXTS = [
  { id: 'bulb', re: /\b(?:light\s*bulbs?|bulbs?|lamps?)\b/, fix: (n, u) => (u === 'volt' && !REAL_BULB_VOLTS.has(n) ? 'watt' : null) },
  { id: 'powerbank', re: /\b(?:power\s*banks?|portable\s*chargers?|battery\s*packs?|external\s*batter(?:y|ies))\b/, fix: (n, u) => ((u === 'watt' || u === 'volt' || u === 'amp') && n >= 500 ? 'mAh' : null) },
  { id: 'storage', re: /\b(?:hard\s*drives?|ssds?|hdds?|flash\s*drives?|thumb\s*drives?|usb\s*drives?|sd\s*cards?|memory\s*cards?|external\s*drives?)\b/, fix: (n, u) => (u === 'watt' || u === 'volt' ? (n >= 16 && n <= 32768 ? 'GB' : null) : null) },
  { id: 'tv', re: /\b(?:tvs?|televisions?|monitors?)\b/, fix: (n, u) => ((u === 'volt' || u === 'amp') && n >= 13 && n <= 110 ? 'inch' : null) },
];
const READ_UNIT = /(?<![a-z0-9.])(\d+(?:\.\d+)?)\s*-?\s*(volts?|watts?|amps?)(?![a-z0-9])/gi;
export function fixUnits(query) {
  const q0 = String(query == null ? '' : query);
  if (!q0.trim()) return { query: q0, notes: [] };
  const q1 = numberize(q0);
  const low = q1.toLowerCase();
  const ctx = CONTEXTS.find((c) => c.re.test(low));
  if (!ctx) return { query: q0 === q1 ? q0 : q1, notes: [], numberized: q0 !== q1 };
  const notes = [];
  const out = q1.replace(READ_UNIT, (m, n, u) => {
    const unit = u.toLowerCase().replace(/s$/, '');
    const to = ctx.fix(parseFloat(n), unit);
    if (!to) return m;
    notes.push({ from: n + ' ' + unit, to: n + ' ' + to, context: ctx.id, say: 'I took ' + n + ' ' + unit + (unit === 'amp' ? '' : '') + ' as ' + n + ' ' + to + '.' });
    return n + ' ' + to;
  });
  return { query: out, notes, numberized: q0 !== q1 };
}

// ---------------------------------------------------------------- which words a request can MUST (Rule 1 + 2)
// A word that can never be a brand / name: units, joined specs, shared abbreviations, number words.
export function isSpecWord(w) {
  const x = String(w || '').toLowerCase();
  if (!x) return false;
  if (isUnitWord(x) || isSpecToken(x)) return true;
  if (/^\d+(?:\.\d+)?$/.test(x)) return true;
  if (x in ONES || x in TENS || x === 'hundred' || x === 'thousand') return true;
  if (/^(?:xs|s|m|l|xl|xxl|xxxl|2xl|3xl|4xl|5xl|tshirt|tee|tees|refrigerator|fridge|television)$/.test(x)) return true;
  return false;
}
// A model / part code: letters AND digits mixed ("rtx 4070" -> 4070 / rtx, "a54", "s24", "wh-1000xm5", "mx master 3").
export function isModelCode(w) {
  const x = String(w || '').toLowerCase();
  if (!/^[a-z0-9-]{2,}$/.test(x)) return false;
  if (isSpecToken(x) || isUnitWord(x) || /^\d+(?:\.\d+)?$/.test(x)) return false;
  if (/^(?:\d+t|\d+yo|\d+y|\d+x|\d+th|\d+st|\d+nd|\d+rd|\d+s|\d+pcs?|\d+p)$/.test(x)) return false;   // 5t, 4yo, 2x, 3rd, 1080p
  return /[a-z]/.test(x) && /\d/.test(x) && x.length >= 3;
}
const STRESS = /\b(?:only|just|exclusively|specifically|strictly|solely|nothing but)\s+(?:the\s+)?([a-z0-9][a-z0-9'&.-]*(?:\s+[a-z0-9][a-z0-9'&.-]*)?)/gi;
// "only Makita" / "just Sony" / "Makita only" -> the stressed word(s). The caller keeps it only when it is a NAME (not an item word).
export function stressedWords(query) {
  const q = String(query || '').toLowerCase();
  const out = [];
  let m; STRESS.lastIndex = 0;
  while ((m = STRESS.exec(q))) out.push(m[1].trim());
  const after = /\b([a-z0-9][a-z0-9'&.-]*)\s+(?:only|exclusively|brand only)\b/.exec(q);
  if (after) out.push(after[1]);
  return out;
}

// ---------------------------------------------------------------- ask before results (Rule 7)
// Only when the ANSWER splits the results and the request does not already say it. One question at most,
// never after a list, never a tip turned into a question. Pure: -> { item, options, question } | null.
const SPLITS = [
  { id: 'charger', re: /\b(?:phone\s*|usb\s*)?chargers?\b(?!\s*(?:for|cable))/, skip: /\b(?:iphone|lightning|apple|ipad|airpods|android|samsung|galaxy|pixel|usb[- ]?c|type[- ]?c|micro[- ]?usb|magsafe|car|laptop|macbook|battery|batteries|aa|aaa|drill|tool|watch|wireless|qi|power\s*bank|solar|any|all|options?)\b/, need: /\bphone\b|^\s*(?:a\s+|the\s+|my\s+)?chargers?\s*$/, item: 'phone charger', options: ['iPhone charger', 'Android charger', 'USB-C charger'], question: 'Which kind of phone charger: iPhone, Android, or USB-C?' },
  { id: 'bulb', re: /\b(?:light\s*)?bulbs?\b/, skip: /\b(?:warm|cool|soft|daylight|white|bright|yellow|blue|red|green|color|colou?r|\d+\s*k|kelvin|edison|tulip|plant|grow|fish|tank|car|headlight|smart|any|all|options?|\d+(?:w|\s*watts?|\s*volts?|\s*lumens?)\b|incandescent|led|halogen|cfl|fluorescent|uv|ultraviolet|infrared|heat)\b/, item: 'light bulb', options: ['warm white light bulbs', 'cool white light bulbs'], question: 'Warm or cool light?' },
];
export function splitQuestion(query) {
  try {
    const q = canonSpec(String(query || '')).replace(/[.,!?;:]+/g, ' ').replace(/\s+/g, ' ').trim();
    if (!q || /\b(?:any|all|options?|whatever|anything)\b/.test(q)) return null;
    for (const s of SPLITS) {
      if (!s.re.test(q) || s.skip.test(q)) continue;
      if (s.need && !s.need.test(q)) continue;
      const opts = s.options.slice();
      const question = s.question || ('Which kind of ' + s.item + ' — ' + opts.slice(0, -1).join(', ') + ', or ' + opts[opts.length - 1] + '?');
      return { item: s.item, options: opts, question, split: s.id };
    }
  } catch (e) {}
  return null;
}

// ---------------------------------------------------------------- the weekly review log (Rule 8)
// What KIND of word a dropped / relaxed word was, for the weekly human review: unit / synonym / brand / noise.
export function wordClass(w, opts) {
  const x = String(w || '').toLowerCase();
  const o = opts || {};
  if (isSpecWord(x)) return 'unit';
  if (SHARED_SYNONYMS.some((g) => g.includes(x))) return 'synonym';
  if (o.brands && o.brands.some((b) => String(b).toLowerCase() === x)) return 'brand';
  if (isModelCode(x)) return 'model';
  return 'noise';
}
// One log record for a search that ended under 3 results. thinRecord(query, n, info) -> plain object.
// info: { dropped: {why: [titles]}, relaxed: [step names], words: {word: class}, source }.
export function thinRecord(query, n, info) {
  const i = info || {};
  const d = {};
  for (const k of Object.keys(i.dropped || {})) { const a = i.dropped[k]; d[k] = { n: Array.isArray(a) ? a.length : Number(a) || 0, sample: Array.isArray(a) ? a.slice(0, 2) : [] }; }
  return { q: String(query || '').slice(0, 80), n: n | 0, dropped: d, relaxed: Array.isArray(i.relaxed) ? i.relaxed.slice() : [], words: i.words || {}, source: i.source || null, saved_test: true };
}
export const THIN_UNDER = 3;          // Rule 8: under this many results = a thin search (logged)
export const RESULT_FLOOR = 5;        // Rule 4: aim for at least this many results
export const WIDEN_PAID_CAP = 1;      // Rule 4: one paid widening round per search

// The one spoken line for Rule 3 (plain English; other languages use the same words until translated).
export function noneExactLine(what) { return 'None said exactly ' + String(what || 'that').trim() + ', here are the closest.'; }

// Exposed for the phone side too (web parity); the worker imports the functions directly.
try { globalThis.BAIN_RULES148 = { canonSpec, numberize, wordsToNumber, specsOf, specRank, rankBySpecs, fixUnits, splitQuestion, isUnitWord, isSpecWord, isModelCode, stressedWords, wordClass, thinRecord, noneExactLine, SHARED_SYNONYMS, THIN_UNDER, RESULT_FLOOR, WIDEN_PAID_CAP }; } catch (e) {}
