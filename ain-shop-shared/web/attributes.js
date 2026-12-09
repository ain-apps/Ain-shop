// AIN Shop — general attribute normalizer (search-core rewrite, Dec 2026).
// ONE normalizer for the query side and the candidate side: the same grammar
// functions parse a spoken query and a candidate (title + productType +
// variant/option fields + specs). Attributes are matched as STRUCTURED
// values, never as substring word lists. No per-item, per-store, or
// per-word special cases: the normalizer is data-driven from three small
// tables (SIZE_NAMES, COLORS, MATERIALS) plus numeric grammars.
// Pure ES module: no network, no Worker env, no imports from _worker.js.

export const SIZE_NAMES = {
  xs: 'xs', 'extra small': 'xs', 'extra-small': 'xs',
  s: 's', small: 's',
  m: 'm', medium: 'm',
  l: 'l', large: 'l',
  xl: 'xl', 'extra large': 'xl', 'extra-large': 'xl', 'x-large': 'xl',
  xxl: 'xxl', 'xx-large': 'xxl', '2xl': 'xxl', 'extra extra large': 'xxl',
  xxxl: 'xxxl', 'xxx-large': 'xxxl', '3xl': 'xxxl',
};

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
  if (s.length > 3 && s.endsWith('ies')) return s.slice(0, -3) + 'y';
  if (s.length > 3 && /(ses|xes|ches|shes)$/.test(s)) return s.slice(0, -2);
  if (s.length > 2 && s.endsWith('s') && !s.endsWith('ss')) return s.slice(0, -1);
  return s;
}

// Word-boundary tokens, lowercased. Possessives collapse ("men's" -> "men").
// Hyphenated compounds stay split EXCEPT t-shirt, which is one product word.
export function tokenize(text) {
  let s = String(text == null ? '' : text).toLowerCase();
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
    gender: null, age: null,
  };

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
  // Single number size: "size 10", "size 10.5".
  if (!attrs.size) {
    m = sizeText.match(/\bsize\s+(\d+(?:\.\d+)?)\b/);
    if (m) attrs.size = { kind: 'number', value: parseFloat(m[1]) };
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
      const sm = both.match(/\b(large|medium|small)\b/);
      if (sm) attrs.size = { kind: 'name', value: SIZE_NAMES[sm[1]] };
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
    if (attrs.size.kind === 'number') consumed.add(String(attrs.size.value));
    if (attrs.size.kind === 'range') { consumed.add(String(attrs.size.lo)); consumed.add(String(attrs.size.hi)); }
    if (attrs.size.kind === 'name') consumed.add(attrs.size.value);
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
  const stop = new Set(['for', 'a', 'an', 'the', 'of', 'and', 'in', 'my', 'please', 'find', 'me', 'get', 'show', 'i', 'want', 'need', 'some', 'any', 'with', 's', 'son', 'daughter', 'years', 'year', 'old', 'to']);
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
  const head = contentWords.length ? contentWords[contentWords.length - 1] : '';
  return { ...attrs, raw, tokens: toks, contentWords, head };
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
