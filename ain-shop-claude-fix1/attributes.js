// AIN Shop — general attribute normalizer (search-core rewrite, Dec 2026).
// ONE normalizer for the query side and the candidate side: the same grammar
// functions parse a spoken query and a candidate (title + productType +
// variant/option fields + specs). Attributes are matched as STRUCTURED
// values, never as substring word lists. No per-item, per-store, or
// per-word special cases: the normalizer is data-driven from three small
// tables (SIZE_NAMES, COLORS, MATERIALS) plus numeric grammars.
// Pure ES module: no network, no Worker env, no imports from _worker.js.

import { canonSpec } from './rules148.js';   // test 148: one shared unit / synonym fold (no imports of its own)
export const SIZE_NAMES = {
  xs: 'xs', 'extra small': 'xs', 'extra-small': 'xs',
  s: 's', small: 's',
  m: 'm', medium: 'm',
  l: 'l', large: 'l',
  xl: 'xl', 'extra large': 'xl', 'extra-large': 'xl', 'x-large': 'xl',
  xxl: 'xxl', 'xx-large': 'xxl', '2xl': 'xxl', 'extra extra large': 'xxl',
  xxxl: 'xxxl', 'xxx-large': 'xxxl', '3xl': 'xxxl',
  // Bedding sizes are size names exactly like large/xl (build 122):
  // "bed linens queen size" must read queen as the SIZE, never as the
  // product head. twin/full only count next to the word size (see the
  // named-size grammar) — "twin stroller" and "full coverage" are not
  // sizes — but they belong in this table so a title ending in its
  // bedding size ("... Linens Queen") is not misread by its tail.
  queen: 'queen', king: 'king', 'california king': 'cal-king', 'cal king': 'cal-king',
  twin: 'twin', full: 'full',
};

// Spoken number words (build 122, imperfect English): a person says
// "cotton linens hundred percent" or "size ten" as naturally as digits.
// Only consulted inside a percent / size / count grammar, never as a
// bare content word, so "one" in ordinary phrasing is untouched.
export const NUMBER_WORDS = {
  one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8,
  nine: 9, ten: 10, eleven: 11, twelve: 12, thirteen: 13, fourteen: 14,
  fifteen: 15, sixteen: 16, seventeen: 17, eighteen: 18, nineteen: 19,
  twenty: 20, thirty: 30, forty: 40, fifty: 50, sixty: 60, seventy: 70,
  eighty: 80, ninety: 90, hundred: 100,
};
const NUMBER_WORD_RE = Object.keys(NUMBER_WORDS).join('|');
// "one hundred", "a hundred", "fifty", "100" -> a number, or null.
function spokenNumber(text) {
  const t = String(text || '').trim().toLowerCase();
  if (/^\d+(?:\.\d+)?$/.test(t)) return parseFloat(t);
  const parts = t.replace(/^(?:a|one)\s+hundred$/, 'hundred').split(/[\s-]+/).filter(Boolean);
  if (!parts.length || parts.some((p) => !(p in NUMBER_WORDS))) return null;
  if (parts.length === 1) return NUMBER_WORDS[parts[0]];
  // "twenty five" / "one hundred" style compounds, tens + ones only.
  if (parts.length === 2 && NUMBER_WORDS[parts[0]] >= 20 && NUMBER_WORDS[parts[1]] < 10) {
    return NUMBER_WORDS[parts[0]] + NUMBER_WORDS[parts[1]];
  }
  return null;
}

// Colour shade -> base colour. Family groups share a fit point (see
// attributeFit): exact base match +2, same family +1.
export const COLOR_BASE = {
  navy: 'blue', royal: 'blue', sky: 'blue', teal: 'blue', cobalt: 'blue',
  burgundy: 'red', maroon: 'red', crimson: 'red', wine: 'red', cherry: 'red',
  charcoal: 'grey', silver: 'grey', slate: 'grey', graphite: 'grey', ash: 'grey',
  cream: 'white', ivory: 'white', beige: 'white', offwhite: 'white', 'off-white': 'white',
  black: 'black', white: 'white', red: 'red', blue: 'blue', green: 'green',
  yellow: 'yellow', orange: 'orange', purple: 'purple', pink: 'pink',
  brown: 'brown', grey: 'grey', gray: 'grey', gold: 'gold', tan: 'brown',
};
export const COLOR_FAMILIES = {
  white: ['white', 'cream', 'ivory', 'beige', 'offwhite'],
  grey: ['grey', 'charcoal', 'silver', 'slate', 'graphite', 'ash'],
  blue: ['blue', 'navy', 'royal', 'sky', 'teal', 'cobalt'],
  red: ['red', 'burgundy', 'maroon', 'crimson', 'wine', 'cherry'],
  brown: ['brown', 'tan'],
};
export const COLOR_WORDS = Object.keys(COLOR_BASE);

export const MATERIALS = [
  'cotton', 'leather', 'wool', 'denim', 'metal', 'wood', 'plastic', 'glass',
  'ceramic', 'paper', 'silicone', 'nylon', 'polyester', 'linen', 'silk',
  'steel', 'aluminum', 'aluminium', 'iron', 'rubber', 'canvas', 'suede',
  'microfiber', 'fleece', 'cashmere', 'bamboo', 'marble', 'stone',
];

// Shoe-width spellings -> canonical width. Only consulted in a width
// context (the word "width", a Width variant field, or a bare 2e/4e token
// next to a size token) so a stray "m" never becomes a width.
export const WIDTH_MAP = {
  narrow: 'narrow', 'narrow-width': 'narrow', b: 'narrow', '2a': 'narrow',
  regular: 'regular', medium: 'regular', standard: 'regular', d: 'regular',
  wide: 'wide', 'wide-width': 'wide', '2e': 'wide', ee: 'wide', e: 'wide',
  'extra-wide': 'extra-wide', 'extra wide': 'extra-wide', '4e': 'extra-wide', eeee: 'extra-wide',
};

const IRREGULAR = {
  men: 'man', women: 'woman', children: 'child', feet: 'foot', teeth: 'tooth',
};

// Singular/plural-insensitive stem (same rule the 509 harness uses).
// No product words in any table — this is a stem rule, not a word list.
export function normalizeWord(w) {
  let s = String(w == null ? '' : w).toLowerCase().replace(/[^a-z0-9]/g, '');
  if (!s) return '';
  if (IRREGULAR[s]) return IRREGULAR[s];
  // Dec 22: "-ie" words. A 4-letter "-ies" word is "-ie" + s ("ties",
  // "pies") — a one-letter stem + y ("ty") is never the singular. And a
  // longer "-ie" singular folds to the same "-y" stem as its "-ies"
  // plural ("necktie"/"neckties" -> "neckty", "hoodie"/"hoodies" ->
  // "hoody"), so singular and plural always meet. Stem rule, no words.
  if (s.length > 3 && s.endsWith('ies')) return s.length === 4 ? s.slice(0, -1) : s.slice(0, -3) + 'y';
  if (s.length > 3 && s.endsWith('ie')) return s.slice(0, -2) + 'y';
  if (s.length > 3 && /(ses|xes|ches|shes)$/.test(s)) return s.slice(0, -2);
  if (s.length > 2 && s.endsWith('s') && !s.endsWith('ss')) return s.slice(0, -1);
  return s;
}

// Word-boundary tokens, lowercased. Possessives collapse ("men's" -> "men").
// Hyphenated compounds stay split EXCEPT t-shirt, which is one product word.
export function tokenize(text) {
  let s = canonSpec(String(text == null ? '' : text));   // test 148 (Rules 1, 5, 6): ONE fold of units / spoken numbers / shared abbreviations for the request AND every title
  s = s.replace(/['\u2019]s\b/g, ''); // men's -> men, women's -> women
  s = s.replace(/\bt[ -]?shirt\b/g, ' tshirt ');
  s = s.replace(/\btee[ -]?shirt\b/g, ' tshirt ');
  return s.split(/[^a-z0-9]+/).filter(Boolean);
}

export function tokensMatch(a, b) {
  return normalizeWord(a) === normalizeWord(b) && normalizeWord(a) !== '';
}

function tokenSet(text) {
  return new Set(tokenize(text).map(normalizeWord));
}

// ---- numeric grammars (shared by query and candidate) ----

function parseFractionText(s) {
  // "half inch", "half an inch", "quarter inch", "three quarters of an inch"
  const m = s.match(/\b(half|quarter|three[- ]quarters?|one[- ]quarter)\b(?:\s+an?)?\s*(inch|inches|in|foot|feet|ft)?\b/);
  if (m) {
    const num = m[1].startsWith('half') ? 1 : m[1].startsWith('three') ? 3 : 1;
    const den = m[1].startsWith('half') ? 2 : 4;
    return { num, den, unit: m[2] ? (m[2].startsWith('f') ? 'ft' : 'in') : null, value: num / den };
  }
  // "1/2 in", "1-1/4 in", "3/4\""
  const n = s.match(/\b(\d+)(?:\s*-\s*(\d+))?\s*\/\s*(\d+)\s*(inch|inches|in|"|foot|feet|ft)?\b/);
  if (n) {
    const whole = n[2] ? parseInt(n[1], 10) : 0;
    const num = n[2] ? parseInt(n[2], 10) : parseInt(n[1], 10);
    const den = parseInt(n[3], 10);
    if (den > 0) {
      const value = whole + num / den;
      return { num, den, unit: n[4] ? (String(n[4]).startsWith('f') ? 'ft' : 'in') : null, value };
    }
  }
  return null;
}

function parseDimsText(s) {
  // "4x8", "4 x 8", "4 by 8 feet", "4 ft x 8 ft", "1/2 in x 4 ft x 8 ft"
  // Units may carry a trailing period ("1/2 in. x 4 ft.") — allow it.
  const m = s.match(/(\d+(?:\.\d+)?|\d+\s*\/\s*\d+)\s*(ft|feet|in|inch|inches|"|cm|m)?\.?\s*(?:x|by|\u00d7)\s*(\d+(?:\.\d+)?)\s*(ft|feet|in|inch|inches|"|cm|m)?\.?/);
  if (!m) return null;
  const num = (t) => {
    const f = t.match(/(\d+)\s*\/\s*(\d+)/);
    return f ? parseInt(f[1], 10) / parseInt(f[2], 10) : parseFloat(t);
  };
  const unitRaw = m[2] || m[4] || '';
  const unit = /^(ft|feet|foot)/.test(unitRaw) ? 'ft'
    : /^(in|inch|")/.test(unitRaw) ? 'in' : unitRaw === 'cm' ? 'cm' : unitRaw === 'm' ? 'm' : null;
  return { l: num(m[1]), w: parseFloat(m[3]), unit };
}

// Gendered size ranges as written on variant labels:
// "M (W8-10 / M8)", "L (W11 / M9-12)", "W7", "M10.5", "10-13".
// Returns [{ gender: 'men'|'women'|null, lo, hi }] — never a substring hit.
function parseGenderedSizes(s) {
  const out = [];
  const re = /\b([wm])\s*(\d+(?:\.\d+)?)(?:\s*-\s*(\d+(?:\.\d+)?))?\b/gi;
  let m;
  while ((m = re.exec(s)) !== null) {
    const lo = parseFloat(m[2]);
    const hi = m[3] ? parseFloat(m[3]) : lo;
    if (lo > 0 && hi >= lo) out.push({ gender: m[1].toLowerCase() === 'm' ? 'men' : 'women', lo, hi });
  }
  return out;
}

function parseCountText(s) {
  let m = s.match(/\b(\d+)\s*[- ]?pack\b/i) || s.match(/\bpack of (\d+)\b/i);
  if (m) return { value: parseInt(m[1], 10), unit: 'pack' };
  m = s.match(/\b(\d+)\s*pairs?\b/i);
  if (m) return { value: parseInt(m[1], 10), unit: 'pair' };
  m = s.match(/\b(\d+)\s*(?:pcs|pieces?|ct|count)\b/i);
  if (m) return { value: parseInt(m[1], 10), unit: 'piece' };
  m = s.match(/\(\s*(\d+)\s*pack\s*\)/i);
  if (m) return { value: parseInt(m[1], 10), unit: 'pack' };
  return null;
}

function parseGenderText(s) {
  if (/\bwomen'?s\b|\bfor women\b|\bfemale\b|\bwomens\b/.test(s)) return 'women';
  if (/\bmen'?s\b|\bfor men\b|\bmale\b|\bmens\b/.test(s)) return 'men';
  if (/\bgirls?\b|\bfor (my )?daughter\b/.test(s)) return 'girls';
  if (/\bboys?\b|\bfor (my )?son\b/.test(s)) return 'boys';
  if (/\bbab(?:y|ies)\b|\bkids?\b|\bchildren\b|\bchild\b|\btoddler\b/.test(s)) return 'kids';
  if (/\bunisex\b/.test(s)) return 'unisex';
  return null;
}

// ---- the one attribute parser (both sides) ----
// source: { text, variantText } — text is free text (query or title);
// variantText is structured option/variant text, where a bare letter size
// IS a size (the "size" word or a Size field already said so).
function parseAttrsFrom(source) {
  const text = String(source.text || '').toLowerCase();
  const variantText = String(source.variantText || '').toLowerCase();
  const both = (text + ' ' + variantText).trim();
  const attrs = {
    size: null, sizeRanges: [], dims: null, fraction: null,
    color: [], brand: '', width: '', material: [], count: null,
    gender: null, age: null, percent: null,
  };

  // Percent (build 122): "100%", "100 percent", "percent 100",
  // "hundred percent", "cotton 100%", "100% cotton" — every order a
  // person actually says it. Before this, "cotton linens 100%" made
  // "100" the query head and real linens scored below the bar. The
  // material next to the percent (either side) is bound to it, so
  // "100% cotton" and "cotton 100 percent" mean the same thing.
  {
    const pctRe = new RegExp(
      '(\\d+(?:\\.\\d+)?)\\s*(?:%|percent|per\\s*cent|pct\\b)'
      + '|(?:%|percent|per\\s*cent|pct)\\s*(\\d+(?:\\.\\d+)?)'
      + '|\\b((?:a\\s+|one\\s+)?hundred|' + NUMBER_WORD_RE + ')\\s+(?:percent|per\\s*cent)\\b', 'i');
    const pm = both.match(pctRe);
    if (pm) {
      const value = pm[1] != null ? parseFloat(pm[1])
        : pm[2] != null ? parseFloat(pm[2]) : spokenNumber(pm[3]);
      if (value != null && value > 0 && value <= 100) {
        // Material adjacent to the percent phrase, either side.
        const around = both.slice(Math.max(0, pm.index - 24), pm.index)
          + ' ' + both.slice(pm.index + pm[0].length, pm.index + pm[0].length + 24);
        const mat = MATERIALS.find((mt) => new RegExp('\\b' + mt + '\\b').test(around)) || '';
        attrs.percent = { value, material: mat };
      }
    }
  }

  attrs.gender = parseGenderText(both);
  const ageM = both.match(/\b(\d{1,2})\s*(?:years?\s*old|yo)\b/);
  if (ageM) attrs.age = { years: parseInt(ageM[1], 10) };

  // An age range ("6-12 Months") is an AGE, never a size range. Strip
  // those spans before any size grammar runs, or a baby sock sized
  // "6-12 months" would match a men's size-10 query.
  const sizeText = both.replace(/\b\d+(?:\.\d+)?\s*-\s*\d+(?:\.\d+)?\s*(?:months?|mos?|years?|yrs?)\b/gi, ' ');

  attrs.fraction = /\bhalf\b|\bquarter\b|\d\s*\/\s*\d/.test(sizeText)
    ? (parseFractionText(text) || parseFractionText(variantText)) : null;
  attrs.dims = (/\d/.test(sizeText) && /x|by|\u00d7/.test(sizeText))
    ? (parseDimsText(text) || parseDimsText(variantText)) : null;
  attrs.count = /pack|pairs?|\bpcs\b|\bct\b/i.test(both) ? parseCountText(both) : null;

  // Gendered variant sizes first ("M9-12" beats a bare "10" anywhere).
  attrs.sizeRanges = /[wm]\s*\d/i.test(sizeText) ? parseGenderedSizes(variantText).concat(parseGenderedSizes(text)) : [];

  // Ranges: "size 10-13", "10-13", "size 10 to 13".
  let m = sizeText.match(/\bsize\s+(\d+(?:\.\d+)?)\s*(?:-|to)\s*(\d+(?:\.\d+)?)\b/)
    || sizeText.match(/\b(\d+(?:\.\d+)?)\s*-\s*(\d+(?:\.\d+)?)\b/);
  if (m && !attrs.size) {
    attrs.size = { kind: 'range', lo: parseFloat(m[1]), hi: parseFloat(m[2]) };
  }
  // Single number size: "size 10", "size 10.5", "size ten" (spoken).
  if (!attrs.size) {
    m = sizeText.match(/\bsize\s+(\d+(?:\.\d+)?)\b/);
    if (m) attrs.size = { kind: 'number', value: parseFloat(m[1]) };
    else {
      const wm = sizeText.match(new RegExp('\\bsize\\s+(' + NUMBER_WORD_RE + ')\\b'));
      if (wm) attrs.size = { kind: 'number', value: NUMBER_WORDS[wm[1]] };
    }
  }
  // Capacity size: a number with a unit attached ("8oz", "8 oz", "500ml").
  // A bare number+unit is a size token WITH its unit, so 8 oz never
  // matches a size-8 shoe.
  if (!attrs.size) {
    m = sizeText.match(/\b(\d+(?:\.\d+)?)\s*(oz|fl oz|ml|l|lb|kg|g|ct)\b/);
    if (m) attrs.size = { kind: 'number', value: parseFloat(m[1]), unit: m[2].replace(/\s+/g, '') };
  }
  // Named sizes. Multi-letter names (xl/xxl/xs) may stand alone; a bare
  // letter (s/m/l) counts ONLY after the word "size" or in variant text.
  if (!attrs.size) {
    m = both.match(/\b(xxxl|xxl|xl|xs|extra large|extra-large|x-large|extra small|extra-small)\b/);
    if (m) attrs.size = { kind: 'name', value: SIZE_NAMES[m[1]] || m[1] };
    else {
      // Bedding sizes (build 122): queen / king / california king stand
      // alone as sizes wherever they sit ("queen linens", "linens
      // queen", "queen size"); twin / full only next to "size", so
      // "twin stroller" / "full coverage" keep their meaning.
      const bm = both.match(/\b(california king|cal king|queen|king)\b/)
        || both.match(/\b(twin|full)\s+size\b/) || both.match(/\bsize\s+(twin|full)\b/);
      const sm = bm || both.match(/\b(large|medium|small)\b/);
      if (sm) attrs.size = { kind: 'name', value: SIZE_NAMES[sm[1]] || sm[1] };
      else {
        const bare = text.match(/\bsize\s+([sml])\b/) || variantText.match(/(?:^|\s)([sml])\b/);
        if (bare) attrs.size = { kind: 'name', value: bare[1] };
      }
    }
  }
  if (/\bone[- ]size\b/.test(both)) {
    if (!attrs.size) attrs.size = { kind: 'one-size' };
    else attrs.size.oneSizeAlso = true;
  }

  // Colours -> base palette. Multi-word colours collapse to the base token.
  const toks = tokenize(both);
  const colors = [];
  for (const t of toks) {
    const base = COLOR_BASE[t];
    if (base && !colors.includes(base)) colors.push(base);
  }
  attrs.color = colors;

  // Materials, whole tokens only.
  attrs.material = MATERIALS.filter((mat) => toks.includes(mat));

  // Widths: explicit word, or a 2e/4e-style token.
  const wM = both.match(/\b(extra[- ]wide|wide|narrow|regular)\b/);
  if (wM) attrs.width = WIDTH_MAP[wM[1].replace(/-/g, ' ')] || wM[1];
  else {
    const w2 = both.match(/\b(2e|4e|ee|eeee)\b/);
    if (w2) attrs.width = WIDTH_MAP[w2[1]];
  }

  return attrs;
}

// Query -> QueryAttrs. `brands` is an optional caller-supplied list of
// known brand tokens (no brand list is hardcoded here); a brand token in
// the query only matters when the caller knows the brand vocabulary.
export function parseQueryAttrs(queryText, opts = {}) {
  const raw = String(queryText || '');
  const attrs = parseAttrsFrom({ text: raw, variantText: '' });
  const knownBrands = (opts.brands || []).map((b) => String(b).toLowerCase().replace(/[^a-z0-9]/g, ''));
  const toks = tokenize(raw);

  // Brand: whole-token equality against the caller-supplied list.
  if (knownBrands.length) {
    for (const t of toks) {
      const flat = t.replace(/[^a-z0-9]/g, '');
      if (knownBrands.includes(flat)) { attrs.brand = flat; break; }
    }
  }

  // Content words: everything the attribute grammars did NOT consume.
  // These are the words the verdict scores the title against.
  const consumed = new Set();
  const low = raw.toLowerCase();
  if (attrs.size) {
    if (attrs.size.kind === 'number') {
      consumed.add(String(attrs.size.value));
      for (const w of Object.keys(NUMBER_WORDS)) {
        if (NUMBER_WORDS[w] === attrs.size.value) consumed.add(w);
      }
    }
    if (attrs.size.kind === 'range') { consumed.add(String(attrs.size.lo)); consumed.add(String(attrs.size.hi)); }
    if (attrs.size.kind === 'name') {
      consumed.add(attrs.size.value);
      // Multi-word size names consume each spoken word too
      // ("california king" / "extra large" leave no content behind).
      for (const [spoken, canon] of Object.entries(SIZE_NAMES)) {
        if (canon === attrs.size.value) for (const w of spoken.split(/[\s-]+/)) consumed.add(w);
      }
    }
    consumed.add('size');
  }
  if (attrs.fraction) { consumed.add('half'); consumed.add('quarter'); consumed.add('inch'); consumed.add('inches'); consumed.add('in'); }
  if (attrs.dims) { consumed.add(String(attrs.dims.l)); consumed.add(String(attrs.dims.w)); consumed.add('x'); consumed.add('by'); consumed.add('ft'); consumed.add('feet'); consumed.add('in'); }
  if (attrs.count) { consumed.add(String(attrs.count.value)); consumed.add('pack'); consumed.add('pair'); consumed.add('pairs'); consumed.add('pcs'); consumed.add('ct'); }
  if (attrs.gender) consumed.add(attrs.gender);
  for (const c of attrs.color) consumed.add(c);
  for (const mt of attrs.material) consumed.add(mt);
  if (attrs.width) consumed.add(attrs.width);
  if (attrs.age) { consumed.add(String(attrs.age.years)); consumed.add('years'); consumed.add('old'); }
  // Percent words/numbers are an attribute, never content (build 122):
  // "100", "percent", "hundred" must not become the head or a required
  // title word. The bound material is already consumed as material.
  if (attrs.percent) {
    consumed.add(String(attrs.percent.value));
    consumed.add('percent'); consumed.add('pct'); consumed.add('cent');
    for (const w of Object.keys(NUMBER_WORDS)) {
      if (NUMBER_WORDS[w] === attrs.percent.value) consumed.add(w);
    }
    consumed.add('hundred');
  }
  // Grammar/filler tolerance (build 122, imperfect English): sentence
  // glue and hesitation words carry no product meaning in ANY order —
  // "uh I am looking for linens cotton please", "can you find me
  // shoes", "I need like a couch" all reduce to the product words.
  // Only function words are listed, never product words.
  const stop = new Set(['for', 'a', 'an', 'the', 'of', 'and', 'in', 'my', 'please', 'find', 'me', 'get', 'show', 'i', 'want', 'need', 'some', 'any', 'with', 's', 'son', 'daughter', 'years', 'year', 'old', 'to',
    'am', 'is', 'are', 'was', 'were', 'be', 'been', 'do', 'does', 'did', 'can', 'could', 'would', 'will', 'shall', 'should', 'may', 'might',
    'you', 'we', 'us', 'it', 'this', 'that', 'there', 'here', 'thanks', 'thank', 'uh', 'um', 'er', 'hmm', 'like', 'just', 'really', 'very',
    'maybe', 'looking', 'search', 'searching', 'buy', 'give', 'size', 'percent', 'pct']);
  const contentWords = [];
  for (const t of toks) {
    const n = normalizeWord(t);
    if (!n || stop.has(n) || stop.has(t)) continue;
    if (consumed.has(t) || consumed.has(n)) continue;
    if (attrs.brand && t.replace(/[^a-z0-9]/g, '') === attrs.brand) continue;
    // A bare size number already consumed; a bare unit token from a
    // capacity ("oz" in "8oz" tokenises as "8oz", not "oz") is not separate.
    if (/^\d+$/.test(t) && attrs.size && String(attrs.size.value) === t) continue;
    if (t === '8oz' || /^\d+(oz|ml|lb|kg|ct)$/.test(t)) continue;
    if (!contentWords.includes(n)) contentWords.push(n);
  }
  // "half inch" leaves no content word behind; "8oz" leaves none either.
  // Head = last content word (English modifier+head: "bed linens" ->
  // linens, the modifier "bed" never becomes the product), EXCEPT a
  // trailing descriptor form (build 122, word-order tolerance):
  // "shoes running", "linens waterproof", "bottle insulated" name the
  // product first and describe it after, so an -ing/-ed/-proof/
  // -resistant/-free tail is a modifier and the head is the last
  // content word that is not one. Structural suffix rule, no word list.
  const isDescriptor = (w) => /(ing|ed|proof|resistant|free)$/.test(w) && w.length > 4;
  let head = contentWords.length ? contentWords[contentWords.length - 1] : '';
  if (contentWords.length > 1 && isDescriptor(head)) {
    for (let i = contentWords.length - 2; i >= 0; i--) {
      if (!isDescriptor(contentWords[i])) { head = contentWords[i]; break; }
    }
  }
  return { ...attrs, raw, tokens: toks, contentWords, head };
}

// Canonical spoken query (build 122): the same request in plain order,
// whatever order/grammar it was said in — "cotton linens 100% queen
// size", "linens cotton hundred percent queen", "uh queen size linens
// cotton 100 percent please" all become "100% cotton linens queen".
// Percent+material first, then the product words as said (filler,
// percent and size words removed), then the size name. A query with
// nothing to canonicalise is returned trimmed, unchanged in meaning.
// This is for searching/echoing; it never invents a word that was not
// said (the % sign and word order are the only additions).
export function normalizeSpokenQuery(text) {
  const raw = String(text == null ? '' : text).replace(/\s+/g, ' ').trim();
  if (!raw) return '';
  // Non-ASCII (Hebrew, Arabic, accented Latin, CJK...): the tokeniser
  // below is ASCII-only and would drop words. Those queries go to the
  // understanding path unchanged — never mangled here.
  if (/[^\x00-\x7F]/.test(raw)) return raw;
  const qa = parseQueryAttrs(raw);
  if (!qa.contentWords.length) return raw;
  const drop = new Set(['percent', 'pct', 'cent', 'size', 'hundred']);
  if (qa.percent) {
    drop.add(String(qa.percent.value));
    for (const w of Object.keys(NUMBER_WORDS)) {
      if (NUMBER_WORDS[w] === qa.percent.value) drop.add(w);
    }
    if (qa.percent.material) drop.add(qa.percent.material);
  }
  if (qa.size && qa.size.kind === 'name') {
    for (const [spoken, canon] of Object.entries(SIZE_NAMES)) {
      if (canon === qa.size.value) for (const w of spoken.split(/[\s-]+/)) drop.add(w);
    }
  }
  if (qa.size && qa.size.kind === 'number') {
    for (const w of Object.keys(NUMBER_WORDS)) {
      if (NUMBER_WORDS[w] === qa.size.value) drop.add(w);
    }
  }
  const filler = new Set(['uh', 'um', 'er', 'hmm', 'please', 'thanks', 'thank', 'like', 'just', 'really', 'very', 'maybe',
    'i', 'am', 'is', 'are', 'can', 'could', 'would', 'you', 'me', 'my', 'we', 'looking', 'search', 'searching',
    'find', 'buy', 'get', 'give', 'show', 'want', 'need', 'for', 'a', 'an', 'the']);
  // NOTE: 'any' / 'some' / 'all' are NOT filler here — "screws any"
  // means any kind (the broad-item clarify bypass), so the canonical
  // query must keep them even though content-word parsing ignores them.
  const kept = [];
  for (const t of tokenize(raw)) {
    if (drop.has(t) || filler.has(t)) continue;
    if (/^\d+$/.test(t) && qa.percent && String(qa.percent.value) === t) continue;
    if (!kept.includes(t)) kept.push(t);
  }
  // Phase 2 (Dec 20, men's wedding suit size 44): a numeric size keeps
  // its word "size". Before, "size" was dropped and the bare number
  // kept — "men's wedding suit size 44" became "men wedding suit 44",
  // where 44 parsed as a REQUIRED content word and even as the product
  // head, so the D1 index and the filter demanded "44" in every title:
  // size acting as a hard filter (96 s, zero results). Now the number
  // rides at the end as "size 44", which every parser reads as a size —
  // a soft ranking wish only.
  let sizeTail = '';
  if (qa.size && qa.size.kind === 'number' && isFinite(qa.size.value)) {
    const sv = String(qa.size.value);
    const svToks = tokenize(sv);   // "10.5" tokenizes as "10", "5"
    for (let i = 0; svToks.length && i + svToks.length <= kept.length; i++) {
      if (svToks.every((t, k) => kept[i + k] === t)) { kept.splice(i, svToks.length); sizeTail = 'size ' + sv; break; }
    }
  }
  // Who it is for said after the product ("wedding suit for men"):
  // "for" is filler here, so the canonical form used to end in "men" and
  // the parser took "men" as the product head. The audience word moves
  // to the front ("men wedding suit"), where it modifies the product.
  const AUD_FRONT = new Set(['men', 'mens', 'women', 'womens', 'ladies', 'boys', 'girls', 'kids', 'children', 'unisex']);
  const audAt = kept.findIndex((t, i) => i > 0 && AUD_FRONT.has(t));
  if (audAt > 0 && !AUD_FRONT.has(kept[0])) { const a = kept.splice(audAt, 1)[0]; kept.unshift(a); }
  if (!kept.length) return raw;
  const parts = [];
  if (qa.percent) parts.push(qa.percent.value + '%' + (qa.percent.material ? ' ' + qa.percent.material : ''));
  parts.push(kept.join(' '));
  if (sizeTail) parts.push(sizeTail);
  if (qa.size && qa.size.kind === 'name' && ['queen', 'king', 'cal-king', 'twin', 'full'].includes(qa.size.value)) {
    parts.push(qa.size.value === 'cal-king' ? 'california king' : qa.size.value);
  }
  return parts.join(' ');
}

// Build 123 (Dec 14 11 PM test): "cotton linens 100% queen size bed
// pillows, two" returned NO products, although plain linens has
// products. A zero-result search must relax stepwise — quantity
// first, then a secondary noun phrase, then size, then percent —
// until real results exist. General grammar only: quantity / size /
// percent / colour / material are modifier classes, and the first
// real content noun is kept with the modifiers said before it. No
// per-item words. Returns broader queries in the order to try them;
// the caller stops at the first one with real products.
export function relaxedSearchQueries(text) {
  const original = normalizeSpokenQuery(text);
  if (!original || /[^\x00-\x7F]/.test(original)) return [];
  const qa = parseQueryAttrs(original);
  const numWord = Object.keys(NUMBER_WORDS).join('|');
  const stripQuantity = (s) => String(s || '')
    .replace(new RegExp('\\b(?:pack|set|box|bundle)\\s+of\\s+(?:\\d+|' + numWord + ')\\b', 'gi'), ' ')
    .replace(new RegExp('\\b(?:\\d+|' + numWord + ')\\s*[- ]?\\s*(?:pack|packs|pair|pairs|piece|pieces|pcs|ct|count)\\b', 'gi'), ' ')
    .replace(new RegExp('\\b(?:quantity|qty)\\s+(?:\\d+|' + numWord + ')\\b', 'gi'), ' ')
    .replace(new RegExp('^(?:\\d+|' + numWord + ')\\s+(?=[a-z])', 'i'), ' ')
    .replace(new RegExp('\\s+(?:\\d+|' + numWord + ')$', 'i'), ' ')
    .replace(new RegExp('(?<!\\bsize\\s)\\b(?:' + numWord + ')\\b(?!\\s*(?:%|percent|pct))', 'gi'), ' ')
    .replace(/\s+/g, ' ').trim();
  const stripSize = (s) => String(s || '')
    .replace(/\b(?:california king|cal king|queen|king|twin|full)\s+size\b/gi, ' ')
    .replace(/\bsize\s+(?:california king|cal king|queen|king|twin|full|extra large|extra-large|x-large|extra small|extra-small|xxxl|xxl|xl|xs|large|medium|small|\d+(?:\.\d+)?|[a-z]+)\b/gi, ' ')
    .replace(/\b(?:california king|cal king|queen|king)\b/gi, ' ')
    .replace(/\b(?:extra large|extra-large|x-large|extra small|extra-small|xxxl|xxl|xl|xs)\b/gi, ' ')
    .replace(/\s+/g, ' ').trim();
  const stripPercent = (s) => String(s || '')
    .replace(/\b\d+(?:\.\d+)?\s*(?:%|percent\b|pct\b)/gi, ' ')
    .replace(/\s+/g, ' ').trim();
  const stripColourMaterial = (s) => tokenize(s)
    .filter((t) => !COLOR_BASE[t] && !MATERIALS.includes(t)).join(' ');
  const isDescriptor = (w) => /(ing|ed|proof|resistant|free)$/.test(w) && w.length > 4;
  const content = qa.contentWords.filter((w) => !(w in NUMBER_WORDS) && !/^\d+$/.test(w));
  const firstContent = content.find((w) => !isDescriptor(w)) || content[0] || '';
  // Everything said up to and including the first real noun keeps its
  // own modifiers ("100% cotton linens" out of "... linens queen bed
  // pillows two"); the bedding size rides along for one step, then
  // drops. A descriptor first ("running shoes") is skipped so the
  // prefix ends at the product noun, not the describing word.
  let prefix = '';
  if (firstContent) {
    const toks = stripQuantity(original).split(/\s+/).filter(Boolean);
    const at = toks.findIndex((t) => normalizeWord(t.toLowerCase().replace(/[^a-z0-9]/g, '')) === firstContent);
    if (at >= 0) prefix = toks.slice(0, at + 1).join(' ');
    if (prefix && qa.size && qa.size.kind === 'name' &&
        ['queen', 'king', 'cal-king', 'twin', 'full'].includes(qa.size.value) &&
        !new RegExp('\\b' + qa.size.value.replace('-', ' ') + '\\b').test(prefix)) {
      prefix += ' ' + (qa.size.value === 'cal-king' ? 'california king' : qa.size.value);
    }
  }
  // Phase 2 (Dec 20, Nati's men's wedding suit size 44 test): size is a
  // soft preference, never a hard filter — so the FIRST widening step
  // drops the size and keeps everything else (who it is for, the
  // occasion, the product). The old order widened "men's wedding suit
  // size 44" to "men", "man" and "44": the product itself was lost and
  // junk words were searched. Size is stripped BEFORE the quantity rule
  // (which eats a trailing number and left "... suit size" behind).
  const dropDanglingSize = (s) => String(s || '').replace(/\bsize\s*$/i, ' ').replace(/^\s*size\b/i, ' ').replace(/\s+/g, ' ').trim();
  const sizeFirst = dropDanglingSize(stripQuantity(stripSize(original)));
  const noQty = dropDanglingSize(stripQuantity(original));
  // Who it is for, as said ("men's", "for women", "girls"): kept on every
  // widening step that still names the product, so a men's request never
  // widens into a kids' or women's search.
  const audM = original.toLowerCase().match(/\b(men|mens|men's|man's|women|womens|women's|woman's|ladies|boys|boy's|girls|girl's|kids|kid's|children|unisex)\b/);
  const AUD = { men: 'men', mens: 'men', "men's": 'men', "man's": 'men', women: 'women', womens: 'women', "women's": 'women', "woman's": 'women', ladies: 'women', boys: 'boys', "boy's": 'boys', girls: 'girls', "girl's": 'girls', kids: 'kids', "kid's": 'kids', children: 'kids', unisex: 'unisex' };
  const audience = audM ? AUD[audM[1]] : '';
  const rawToks = original.split(/\s+/).filter(Boolean);
  const surfaceOf = (stem) => { if (!stem) return ''; const t = rawToks.find((x) => normalizeWord(x.toLowerCase().replace(/[^a-z0-9]/g, '')) === stem); return t ? t.toLowerCase().replace(/[^a-z0-9-]/g, '') : stem; };
  const headSurface = surfaceOf(qa.head && !(qa.head in NUMBER_WORDS) ? qa.head : firstContent);
  // Audience + product only: the occasion and other soft words dropped
  // ("men suit" out of "men's wedding suit size 44").
  // Describing words (-ing/-ed: "wedding", "running") drop; noun
  // modifiers that make the product ("phone" in "phone case") stay.
  const AUD_STEMS = new Set(['man', 'men', 'woman', 'women', 'lady', 'boy', 'girl', 'kid', 'child', 'children', 'unisex']);
  const nounPhrase = content.filter((w) => !AUD_STEMS.has(w) && !isDescriptor(w)).map(surfaceOf).join(' ');
  const audienceHead = audience && headSurface ? audience + ' ' + (nounPhrase || headSurface) : '';
  const candidates = [
    sizeFirst,
    noQty,
    prefix,
    stripSize(prefix),
    stripPercent(stripSize(prefix)),
    stripSize(noQty),
    stripColourMaterial(stripPercent(stripSize(noQty))),
    audienceHead,
    firstContent,
    qa.head && qa.head !== firstContent && !(qa.head in NUMBER_WORDS) ? qa.head : '',
  ];
  // A widened query must still name a product: never a bare number
  // ("44"), never only who it is for ("men", "man"), never filler.
  const AUD_WORDS = new Set(['men', 'man', 'mens', 'women', 'woman', 'womens', 'ladies', 'lady', 'boys', 'boy', 'girls', 'girl', 'kids', 'kid', 'children', 'child', 'unisex', 'size', 'for', 'and', 'the', 'a', 'an']);
  const productStems = new Set([qa.head, firstContent].concat(content).filter(Boolean));
  const namesProduct = (q) => {
    const toks = tokenize(q).map((t) => normalizeWord(t));
    if (!toks.length) return false;
    if (toks.every((t) => AUD_WORDS.has(t) || /^\d+(?:\.\d+)?$/.test(t) || (t in NUMBER_WORDS))) return false;
    return toks.some((t) => productStems.has(t));
  };
  const out = [];
  for (const c of candidates) {
    const q = normalizeSpokenQuery(c);
    if (q && q.toLowerCase() !== original.toLowerCase() && !out.includes(q) && namesProduct(q)) out.push(q);
    if (out.length >= 7) break;
  }
  return out;
}

// Candidate -> CandidateAttrs. Same grammar functions as the query side.
// `candidate` carries title, productType, category, brand, specs (array of
// strings, e.g. JSON-LD specs), variants (array of strings or {name,value}
// option rows — the structured place where bare-letter sizes live).
export function parseCandidateAttrs(candidate) {
  const c = candidate || {};
  const title = String(c.title || '');
  const structured = [c.productType, c.googleCategory, c.category].filter(Boolean).join(' ');
  const specs = Array.isArray(c.specs) ? c.specs.join(' ') : String(c.specs || '');
  const variantRows = Array.isArray(c.variants) ? c.variants : (Array.isArray(c.options) ? c.options : []);
  const variantText = variantRows.map((v) => {
    if (typeof v === 'string') return v;
    if (v && typeof v === 'object') return [v.name, v.value, v.title].filter(Boolean).join(' ');
    return '';
  }).join(' ');
  const attrs = parseAttrsFrom({
    text: title + ' ' + structured + ' ' + specs,
    variantText,
  });
  // Brand comes from the structured brand field, never guessed from text.
  const b = String(c.brand || '').toLowerCase().replace(/[^a-z0-9]/g, '');
  attrs.brand = b;
  // Variant colour/size fields: a "Color: Black" option row is authoritative.
  if (!attrs.color.length && variantText) {
    for (const t of tokenize(variantText)) {
      const base = COLOR_BASE[t];
      if (base && !attrs.color.includes(base)) attrs.color.push(base);
    }
  }
  return attrs;
}

// Attribute fit — ranking only, 0..10, never a veto. A mismatch on any
// row contributes 0, never negative (the Job 8 soft-preference rule,
// applied uniformly to every attribute).
// attributeFitDetail also reports `numericHit`: true when a MEASUREMENT
// row matched — a size (number / range / name containment, not one-size),
// a dimension, or a fraction. A measurement match is identity evidence:
// it is the one attribute row that corroborates a title head in Tier 2
// (searchcore.js), because an accessory shares a colour/material/width
// too easily, while a measurement is a property of the product itself.
// Descriptive rows (colour, material, width, count, gender, brand)
// never set numericHit. attributeFit keeps the plain-number contract.
export function attributeFitDetail(queryAttrs, candidateAttrs) {
  const q = queryAttrs || {};
  const c = candidateAttrs || {};
  let pts = 0;
  let numericHit = false;

  // Size: candidate range/single/one-size contains the query size.
  if (q.size && (c.size || (c.sizeRanges && c.sizeRanges.length))) {
    const qv = q.size;
    let hit = false; let oneSize = false;
    const candSingles = [];
    if (c.size) {
      if (c.size.kind === 'one-size') oneSize = true;
      else if (c.size.kind === 'number') candSingles.push({ lo: c.size.value, hi: c.size.value, unit: c.size.unit || null });
      else if (c.size.kind === 'range') candSingles.push({ lo: c.size.lo, hi: c.size.hi, unit: null });
      else if (c.size.kind === 'name') {
        if (qv.kind === 'name' && c.size.value === qv.value) hit = true;
        if (qv.kind === 'number' && c.size.oneSizeAlso) oneSize = true;
      }
    }
    for (const r of (c.sizeRanges || [])) {
      // A gendered range only answers a query of the same gender (when
      // the query names one); an ungendered query takes any range.
      if (q.gender && r.gender && r.gender !== q.gender) continue;
      candSingles.push({ lo: r.lo, hi: r.hi, unit: null });
    }
    if (!hit) {
      const qLo = qv.kind === 'range' ? qv.lo : qv.value;
      const qHi = qv.kind === 'range' ? qv.hi : qv.value;
      for (const s of candSingles) {
        // Units must agree when either side states one (8 oz never
        // matches a bare size 8, and a bare size 8 never matches 8 oz).
        if ((qv.unit || null) !== (s.unit || null)) continue;
        if (qv.kind === 'number' && s.lo <= qv.value && qv.value <= s.hi) { hit = true; break; }
        if (qv.kind === 'range' && s.lo <= qLo && qHi <= s.hi) { hit = true; break; }
        if (qv.kind === 'range' && s.lo >= qLo && s.hi <= qHi) { hit = true; break; }
      }
    }
    if (hit) { pts += 3; numericHit = true; }
    else if (oneSize) pts += 1;
  }

  // Dimensions / fraction: thickness or dimensions match.
  if ((q.fraction || q.dims) && (c.fraction || c.dims)) {
    let hit = false;
    if (q.fraction && c.fraction && Math.abs(q.fraction.value - c.fraction.value) < 0.011) hit = true;
    if (q.fraction && c.dims && Math.abs(q.fraction.value - c.dims.l) < 0.011) hit = true;
    if (q.dims && c.dims && q.dims.l === c.dims.l && q.dims.w === c.dims.w) hit = true;
    if (q.dims && c.dims && q.dims.l === c.dims.w && q.dims.w === c.dims.l) hit = true;
    if (hit) { pts += 3; numericHit = true; }
  }

  // Colour: exact base +2, same family +1.
  if (q.color && q.color.length && c.color && c.color.length) {
    if (q.color.some((qc) => c.color.includes(qc))) pts += 2;
    else {
      const fam = (col) => {
        for (const [famName, members] of Object.entries(COLOR_FAMILIES)) {
          if (members.includes(col)) return famName;
        }
        return col;
      };
      if (q.color.some((qc) => c.color.some((cc) => fam(qc) === fam(cc)))) pts += 1;
    }
  }

  // Brand: whole-token equality only.
  if (q.brand && c.brand && q.brand === c.brand) pts += 2;

  // Material: any shared material.
  if (q.material && q.material.length && c.material && c.material.length) {
    if (q.material.some((m) => c.material.includes(m))) pts += 1;
  }

  // Percent (build 122): the stated percent matches — "100% cotton"
  // asked, "100% Cotton" titled, in either word order on both sides.
  // Ranking only, like every descriptive row: a different percent
  // scores 0 here, never negative, and never sets numericHit.
  if (q.percent && c.percent && q.percent.value === c.percent.value) {
    if (!q.percent.material || !c.percent.material || q.percent.material === c.percent.material) pts += 2;
  }

  // Width: equal.
  if (q.width && c.width && q.width === c.width) pts += 1;

  // Count: equal value + unit.
  if (q.count && c.count && q.count.value === c.count.value && q.count.unit === c.count.unit) pts += 1;

  // Gender/age: compatible (incl. unisex, kids <-> boys/girls).
  if (q.gender && c.gender) {
    const compat = q.gender === c.gender || c.gender === 'unisex' || q.gender === 'unisex'
      || (q.gender === 'kids' && (c.gender === 'boys' || c.gender === 'girls'))
      || (c.gender === 'kids' && (q.gender === 'boys' || q.gender === 'girls'));
    if (compat) pts += 1;
  }

  return { points: Math.min(10, pts), numericHit };
}

export function attributeFit(queryAttrs, candidateAttrs) {
  return attributeFitDetail(queryAttrs, candidateAttrs).points;
}
