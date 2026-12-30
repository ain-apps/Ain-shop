// AIN Shop test 141 (Dec 28, 2026) — the 12 GLOBAL search rules Nati approved
// (TEST only). One pure, network-free final pass for EVERY answer list,
// whatever it came from (catalogue labels, index, whole web, widened, cache,
// merged): `applyGlobalRules(products, query, opts)`, called last in the
// worker's finalize. General rules only — no item has its own entry; the
// example words (shoes, iPhone 15, gluten-free, four years old) are examples.
//
//   rule 3  audience from the words: "kids shoes" -> kids first; men / women /
//           adult -> adults first (the explicit filter already drops the
//           other side); a bare clothing / shoe request -> adult items before
//           kids items (nothing dropped; never for toys / baby requests).
//   rule 4  priced items before unpriced ones of the same kind (looking deeper
//           in the list); never a made-up price; every item carries
//           price_status 'shown' | 'not_shown'.
//   rule 6  allergy / diet must-haves when ASKED (gluten / nut / dairy /
//           lactose free, vegan, latex free): the title / label must say it.
//           A title that says the opposite ("contains peanuts") is dropped;
//           an item that does not say is marked allergy_unknown and goes
//           last — dropped once 3 confirmed items exist. Never called safe
//           when unknown (allergy_ok only when the listing says it).
//   rule 7  normal price range: a price far above the kind's middle price
//           (or a luxury-resale store) goes down unless luxury / a brand was
//           asked; a sale keeps both prices (was_price, on_sale).
//   rule 8  the same product once: duplicates / variants merged, the best
//           copy kept (in stock, priced, cheaper), the others named in also_at.
//   rule 9  unit price for food / household from the title's own size
//           ($/oz, $/fl oz, $/lb, each); never an invented size.
//   rule 10 model fit only when a model is named (iPhone 15, Galaxy S24, PS5,
//           USB-C, Lightning…): the title must name the same model; a
//           different model is dropped when a fitting one exists.
//   rule 11 toy age only when a specific age is asked ("four years old"):
//           stated age ranges that exclude it are dropped (3+ / small parts
//           for under 3); a general toy request has NO age filter.
//   rule 12 trusted / known stores above unknown marketplace sellers.
//   rule 13 return policy said per result where the listing has it ("return
//           policy not shown" otherwise); no return filter unless asked
//   rule 14 delivery said first, word for word, never guessed ("delivery not shown")
//   rule 15 total with shipping only when the listing states the shipping
//   rule 16 stock only as the data says ("stock not shown" when unknown)
// Test 142 (Dec 29, Nati "Okay, do it", TEST only):
//   rule 1/2 main noun + common meaning live in producttypes.js (the kind reader
//           every pass uses); here they decide the kind group of each item.
//   142-3   normal pack: a case / bulk / wholesale pack of a household item goes
//           under the normal packs unless he asked for a pack / case / bulk / a number.
//   142-4   toy age PROVEN: a specific age asked -> an item whose listing states
//           an age range covering it is above one that states none; with none
//           proven the answer says so (rules_note), never silent.
//   142-5   the FINAL TOP CHECK (topCheck), on every answer whatever its path
//           (catalogue, web, cache, partial, widened, merged, each list item):
//           the first item must be the right kind, priced when any right-kind
//           item is priced, a normal pack, not luxury / far above the normal
//           price unless asked, age-proven when asked and one exists. The best
//           passing item is moved up; when none is the right kind the answer
//           says the shared top_closest line (I didn't find plain X ...) (top_check.status
//           'closest'), never a confident wrong top. A catalogue feed price is
//           a stale hint: it may rank (normal price) but is never said.
// Stable; the earlier passes' kind group and stock order are never undone.
import * as P from './producttypes.js';
import { intentVerdict } from './intentgate.js';   // test 145 (item 3): the intent-match gate

const fold = (s) => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
const numWords = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12, thirteen: 13, fourteen: 14, fifteen: 15, sixteen: 16 };
const textOf = (p) => [p && p.title, p && p.notes, p && p.label && Array.isArray(p.label.diet) ? p.label.diet.join(' ') : ''].filter(Boolean).join(' ');

// ---------------- rule 6: allergy / diet must-haves ----------------
export const ALLERGY_RULES = [
  { key: 'gluten', name: 'gluten-free', ask: /\bgluten[\s-]?free\b|\bno gluten\b|\bwithout gluten\b|\bceliac\b|\bcoeliac\b/i, ok: /\bgluten[\s-]?free\b|\bno gluten\b|\bcertified gf\b|\bgf\b(?![\s-]?(?:ready|compatible))/i, no: /\b(?:contains|with|made with) (?:wheat|gluten|barley|rye)\b|\bwhole wheat\b|\bwheat flour\b/i },
  { key: 'nut', name: 'nut-free', ask: /\b(?:pea)?nut[\s-]?free\b|\btree[\s-]?nut[\s-]?free\b|\bno nuts?\b|\bwithout nuts\b|\bnut allerg(?:y|ies)\b/i, ok: /\b(?:pea)?nut[\s-]?free\b|\btree[\s-]?nut[\s-]?free\b|\bno nuts\b|\bfree (?:of|from) (?:pea)?nuts\b|\btop[\s-]?\d+[\s-]?allergen[\s-]?free\b|\ballergen[\s-]?free\b/i, no: /\b(?:contains|with|made with) (?:pea)?nuts?\b|\bpeanut butter\b|\balmonds?\b|\bcashews?\b|\bwalnuts?\b|\bpecans?\b|\bhazelnuts?\b|\bpistachios?\b|\bmixed nuts\b/i },
  { key: 'dairy', name: 'dairy-free', ask: /\bdairy[\s-]?free\b|\bno dairy\b|\bwithout dairy\b|\bnon[\s-]?dairy\b|\bmilk[\s-]?free\b/i, ok: /\bdairy[\s-]?free\b|\bnon[\s-]?dairy\b|\bmilk[\s-]?free\b|\bvegan\b|\bplant[\s-]?based\b|\ballergen[\s-]?free\b/i, no: /\bmilk chocolate\b|\bwhey\b|\bcasein\b|\b(?:contains|with|made with) (?:milk|dairy|cream|butter|cheese)\b|\bbuttermilk\b|\bcheddar\b/i },
  { key: 'lactose', name: 'lactose-free', ask: /\blactose[\s-]?free\b|\bno lactose\b/i, ok: /\blactose[\s-]?free\b|\bdairy[\s-]?free\b|\bnon[\s-]?dairy\b|\bvegan\b|\bplant[\s-]?based\b/i, no: null },
  { key: 'vegan', name: 'vegan', ask: /\bvegan\b|\bplant[\s-]?based\b/i, ok: /\bvegan\b|\bplant[\s-]?based\b|\b100% plant\b/i, no: /\bnon[\s-]?vegan\b|\bgelatin\b|\bhoney\b|\bbeef\b|\bchicken\b|\bpork\b|\bwhey\b/i },
  { key: 'latex', name: 'latex-free', ask: /\blatex[\s-]?free\b|\bno latex\b|\bwithout latex\b|\blatex allerg(?:y|ies)\b/i, ok: /\blatex[\s-]?free\b|\bnon[\s-]?latex\b|\bno latex\b/i, no: /\b(?:natural )?latex (?:gloves|balloons?|condoms?)\b(?![\s\S]*\bfree\b)/i },
];
export function allergyAsks(query) {
  const q = String(query || '');
  const out = ALLERGY_RULES.filter((r) => r.ask.test(q));
  // "vegan" also covers dairy; "dairy-free" asked with vegan is the same must
  return out;
}
// 'yes' (the listing says it) | 'no' (the listing says the opposite) | 'unknown'
export function allergyFit(p, asks) {
  if (!asks || !asks.length) return { fit: 'yes', ok: [], unknown: [], conflict: [] };
  const t = textOf(p);
  const ok = [], unknown = [], conflict = [];
  for (const r of asks) {
    const said = r.ok.test(t);
    const opp = r.no && r.no.test(t.replace(r.ok, ' '));
    if (opp && !said) conflict.push(r.key);
    else if (said) ok.push(r.key);
    else unknown.push(r.key);
  }
  return { fit: conflict.length ? 'no' : unknown.length ? 'unknown' : 'yes', ok, unknown, conflict };
}

// ---------------- rule 10: model fit ----------------
// A named model in the request: a family (iphone / galaxy-s / pixel /
// playstation / xbox / switch / airpods / connector) + its model id.
const IPHONE_RX = /\biphone\s?(\d{1,2}|x[rs]?|se)(?:\s?(pro\s?max|pro|plus|mini|max))?\b/gi;
const GALAXY_RX = /\b(?:galaxy\s?|samsung\s?)?\b(s|a|note|z\s?fold|z\s?flip)\s?(\d{1,2})(?:\s?(ultra|plus|\+|fe))?\b/gi;
const PIXEL_RX = /\bpixel\s?(\d{1,2}a?)(?:\s?(pro\s?xl|pro|xl))?\b/gi;
const PS_RX = /\b(?:ps\s?|playstation\s?)([1-5])\b/gi;
const XBOX_RX = /\bxbox\s?(series\s?[xs](?:\s?\|\s?[xs])?|series|one|360)\b/gi;
const SWITCH_RX = /\b(?:nintendo\s)?switch\s?(oled|lite|2)?\b/gi;
const CONNECTORS = [
  { id: 'usb-c', rx: /\busb[\s-]?c\b|\btype[\s-]?c\b|\busb[\s-]?type[\s-]?c\b/i },
  { id: 'lightning', rx: /\blightning\b/i },
  { id: 'micro-usb', rx: /\bmicro[\s-]?usb\b/i },
];
function normVariant(v) { return fold(v || '').replace(/\s+/g, ' ').replace('+', 'plus').trim(); }
function mentions(rx, text, build) {
  const out = []; const re = new RegExp(rx.source, 'gi'); let m;
  while ((m = re.exec(text))) { const x = build(m); if (x) out.push(x); }
  return out;
}
// iPhone titles often list several ("iPhone 15/15 Plus/14", "iPhone 15 & 15 Pro").
function iphoneMentions(text) {
  const t = fold(text);
  const out = [];
  const re = /\biphone\s?((?:(?:\d{1,2}|x[rs]?|se)(?:\s?(?:pro\s?max|pro|plus|mini|max))?(?:\s?(?:\/|,|&|and|or)\s?)?)+)/gi;
  let m;
  while ((m = re.exec(t))) {
    const seq = m[1];
    const parts = seq.split(/\s?(?:\/|,|&|\band\b|\bor\b)\s?/).map((s) => s.trim()).filter(Boolean);
    let lastNum = null;
    for (const part of parts) {
      const pm = part.match(/^(\d{1,2}|x[rs]?|se)?\s?(pro\s?max|pro|plus|mini|max)?$/);
      if (!pm) continue;
      const num = pm[1] || lastNum; if (!num) continue;
      lastNum = num;
      out.push({ num, variant: normVariant(pm[2]), series: /^\s*series\b/.test(t.slice(m.index + m[0].length)) });
    }
  }
  return out;
}
export function namedModel(query) {
  const q = fold(query);
  let m;
  m = [...q.matchAll(new RegExp(IPHONE_RX.source, 'gi'))][0];
  if (m) return { family: 'iphone', num: m[1], variant: normVariant(m[2]), label: ('iPhone ' + m[1] + (m[2] ? ' ' + m[2] : '')).replace(/\s+/g, ' ') };
  if (/\b(galaxy|samsung)\b/.test(q) || /\bs\d{2}\b/.test(q)) {
    m = [...q.matchAll(new RegExp(GALAXY_RX.source, 'gi'))].find((x) => /galaxy|samsung/.test(x[0]) || (x[1] === 's' && /^s\d{2}$/.test(x[0].trim())));
    if (m) return { family: 'galaxy-' + m[1].replace(/\s/g, ''), num: m[2], variant: normVariant(m[3]), label: ('Galaxy ' + m[1].toUpperCase() + m[2] + (m[3] ? ' ' + m[3] : '')).replace(/\s+/g, ' ') };
  }
  m = [...q.matchAll(new RegExp(PIXEL_RX.source, 'gi'))][0];
  if (m) return { family: 'pixel', num: m[1], variant: normVariant(m[2]), label: ('Pixel ' + m[1] + (m[2] ? ' ' + m[2] : '')).trim() };
  m = [...q.matchAll(new RegExp(PS_RX.source, 'gi'))][0];
  if (m) return { family: 'playstation', num: m[1], variant: '', label: 'PS' + m[1] };
  m = [...q.matchAll(new RegExp(XBOX_RX.source, 'gi'))][0];
  if (m) return { family: 'xbox', num: normVariant(m[1]).replace(/\s?\|\s?/, '|'), variant: '', label: 'Xbox ' + m[1] };
  if (/\bnintendo switch\b|\bswitch (?:oled|lite|2)\b|\bswitch games?\b/.test(q)) { m = q.match(/\bswitch\s?(oled|lite|2)?\b/); return { family: 'switch', num: (m && m[1]) || '', variant: '', label: 'Nintendo Switch' + (m && m[1] ? ' ' + m[1] : '') }; }
  for (const c of CONNECTORS) if (c.rx.test(q)) return { family: 'connector', num: c.id, variant: '', label: c.id === 'usb-c' ? 'USB-C' : c.id === 'lightning' ? 'Lightning' : 'Micro USB' };
  return null;
}
// 'yes' | 'no' (names another model of the same family) | 'unknown' (names none)
export function modelFit(p, model) {
  if (!model) return 'yes';
  const t = fold((p && p.title) || '');
  if (model.family === 'iphone') {
    const ms = iphoneMentions(t);
    if (!ms.length) return /\biphone\b/.test(t) ? 'unknown' : 'unknown';
    const hit = ms.some((x) => x.num === model.num && (x.variant === model.variant || (!x.variant && (x.series || !model.variant)) || (!model.variant && false)));
    if (hit) return 'yes';
    // "iPhone 15 Series" / bare "iPhone 15" when asked "15 Pro": the series name covers its models
    if (ms.some((x) => x.num === model.num && x.series)) return 'yes';
    return 'no';
  }
  if (model.family.startsWith('galaxy-')) {
    const letter = model.family.slice(7);
    const re = new RegExp('\\b' + letter.replace(/(fold|flip)/, '\\s?$1') + '\\s?(\\d{1,2})(?:\\s?(ultra|plus|\\+|fe))?\\b', 'gi');
    const ms = mentions(re, t, (m) => ({ num: m[1], variant: normVariant(m[2]) }));
    if (!ms.length) return 'unknown';
    if (ms.some((x) => x.num === model.num && (x.variant === model.variant || (!x.variant && !model.variant) || (!x.variant && /\bseries\b/.test(t))))) return 'yes';
    return 'no';
  }
  if (model.family === 'pixel') {
    const ms = mentions(PIXEL_RX, t, (m) => ({ num: fold(m[1]), variant: normVariant(m[2]) }));
    if (!ms.length) return 'unknown';
    return ms.some((x) => x.num === fold(model.num) && (x.variant === model.variant || !model.variant && !x.variant)) ? 'yes' : 'no';
  }
  if (model.family === 'playstation') {
    const ms = mentions(PS_RX, t, (m) => m[1]);
    if (!ms.length) return 'unknown';
    return ms.includes(model.num) ? 'yes' : 'no';
  }
  if (model.family === 'xbox') {
    const ms = mentions(XBOX_RX, t, (m) => normVariant(m[1]).replace(/\s?\|\s?/, '|'));
    if (!ms.length) return 'unknown';
    const want = model.num;
    return ms.some((x) => x === want || (want.startsWith('series') && x.startsWith('series'))) ? 'yes' : 'no';
  }
  if (model.family === 'switch') {
    if (!/\bswitch\b/.test(t)) return /\b(ps[1-5]|playstation|xbox)\b/.test(t) ? 'no' : 'unknown';
    if (!model.num) return 'yes';
    return new RegExp('\\bswitch\\s?' + model.num + '\\b').test(t) || !/\bswitch\s?(oled|lite|2)\b/.test(t) ? 'yes' : 'no';
  }
  if (model.family === 'connector') {
    const want = CONNECTORS.find((c) => c.id === model.num);
    if (want && want.rx.test(t)) return 'yes';
    return CONNECTORS.some((c) => c.id !== model.num && c.rx.test(t)) ? 'no' : 'unknown';
  }
  return 'unknown';
}

// ---------------- rule 11: toy age ----------------
const TOY_ASK_RX = /\b(toys?|games?|puzzles?|lego|blocks|dolls?|plush|stuffed|play\s?set|playset|gift|present|presents|ride[\s-]?on|stem kit|craft kit)\b/i;
export function askedAge(query) {
  const q = fold(query).replace(/-/g, ' ');
  const nw = '(\\d{1,2}|' + Object.keys(numWords).join('|') + ')';
  let m = q.match(new RegExp('\\b' + nw + '\\s*(?:years?|yrs?|yr)\\s*olds?\\b')) || q.match(new RegExp('\\bage[sd]?\\s*' + nw + '\\b')) || q.match(new RegExp('\\b' + nw + '\\s*(?:yo|y\\/o)\\b'));
  if (m) { const v = numWords[m[1]] != null ? numWords[m[1]] : Number(m[1]); return v >= 0 && v <= 18 ? v : null; }
  m = q.match(new RegExp('\\b' + nw + '\\s*months?\\s*olds?\\b'));
  if (m) { const v = numWords[m[1]] != null ? numWords[m[1]] : Number(m[1]); return v >= 0 && v <= 48 ? Math.round((v / 12) * 10) / 10 : null; }
  return null;
}
export function statedAges(title) {
  const t = fold(title).replace(/[–—]/g, '-');
  let m = t.match(/\bages?\s*(\d{1,2})\s*(?:-|to)\s*(\d{1,2})\b/) || t.match(/\b(\d{1,2})\s*(?:-|to)\s*(\d{1,2})\s*(?:years?|yrs?|y\/?o)\b/);
  if (m && +m[1] <= +m[2]) return { min: +m[1], max: +m[2] };
  m = t.match(/\bages?\s*(\d{1,2})\s*\+/) || t.match(/(?:^|[\s(])(\d{1,2})\s*\+\s*(?:years?|yrs?|y\/?o)?(?=[\s),.]|$)/) || t.match(/\b(\d{1,2})\s*(?:years?|yrs?) (?:and|&) (?:up|older)\b/);
  if (m) return { min: +m[1], max: 99 };
  m = t.match(/\b(\d{1,2})\s*(?:-|to)\s*(\d{1,2})\s*months?\b/);
  if (m) return { min: +m[1] / 12, max: +m[2] / 12 };
  return null;
}
const CHOKING_RX = /\bchoking\b|\bsmall parts\b|not (?:suitable )?for (?:children|kids) under (?:3|three)\b|\b(?:0|zero)[\s-]?3\b.*\bwarning\b/i;
// 'yes' (a stated range covers the age) | 'unknown' (says nothing) | 'no' (clearly outside / a choking warning under 3)
export function ageFit(p, age) {
  if (age == null) return 'yes';
  const title = (p && p.title) || '';
  if (age < 3 && CHOKING_RX.test(title + ' ' + ((p && p.notes) || ''))) return 'no';
  const a = statedAges(title);
  if (!a) return 'unknown';
  return a.min <= age && a.max >= age ? 'yes' : 'no';
}

// ---------------- rule 3: audience ----------------
const KIDS_RX = /\b(kids?|kid's|children'?s?|child|toddlers?|baby|babies|infants?|newborns?|youth|junior|juniors|little (?:girls?|boys?|kids?)|big (?:girls?|boys?|kids?)|girls?'?|boys?'?|boy's|girl's|preschool|tween)\b|\b\d{1,2}\s?t\b|\b\d{1,2}\s?(?:y|yrs?)\b|\b\d{1,2}\s?-\s?\d{1,2}\s?(?:y|yrs?|years?)\b/i;
const ADULT_Q = /\b(men|mens|men's|man's|male|gents?|women|womens|women's|woman's|ladies|lady's|female|adults?|grown[\s-]?ups?|for (?:my )?(?:husband|wife|dad|mom|mother|father|boyfriend|girlfriend))\b/i;
const KIDS_Q = /\b(kids?|kid's|children'?s?|child|toddlers?|baby|babies|infants?|newborns?|youth|juniors?|boys?|girls?|boy's|girl's|preschool|tween|for (?:my )?(?:son|daughter|grandson|granddaughter|nephew|niece))\b/i;
export function askedAudience(query) {
  const q = String(query || '');
  if (KIDS_Q.test(q) && !ADULT_Q.test(q.replace(/\bgirls?\b|\bboys?\b/gi, ' '))) return 'kids';
  if (ADULT_Q.test(q)) return 'adult';
  return null;
}
export function isKidsItem(p) {
  const t = String((p && p.title) || '');
  if (KIDS_RX.test(t)) return true;
  const g = p && p.label && p.label.gender;
  return g === 'kids' || g === 'baby';
}
// The bare-request default: adult first for wearables (clothing / shoes) only.
function wearableRequest(R) {
  if (!R || !R.type) return false;
  const d = (P.typeInfo(R.type) || {}).dept;
  return d === 'clothing';
}

// ---------------- rule 9: unit price ----------------
const UNIT_DEPTS = new Set(['food', 'cleaning', 'health', 'baby', 'pets', 'beauty', 'home']);
const UNIT_RX = /(\d+\/\d+|\d+(?:\.\d+)?)\s*-?\s*(fl\.?\s?oz|fluid ounces?|oz|ounces?|lbs?|pounds?|kg|kilograms?|g|grams?|ml|milliliters?|millilitres?|l|liters?|litres?|gal|gallons?|qt|quarts?|pt|pints?|count|ct|pack|pk|pcs|pieces|rolls|sheets|bags|pods|tablets|capsules|dozen|each)\b(?!\s*(?:of\s+)?(?:protein|sugars?|fat|carbs?|carbohydrates?|fiber|fibre|net carbs|caffeine|sodium))/gi;
const PACK_RX = /\b(?:pack of|case of|box of|set of)\s*(\d{1,3})\b|\b(\d{1,3})\s*-?\s*(?:pack|pk)\b|\b(\d{1,3})\s*x\s*(?=\d)/i;
function unitOf(u) {
  u = fold(u).replace(/\s+/g, ' ').replace(/\.$/, '');
  if (/^(fl ?\.? ?oz|fluid ounces?)$/.test(u)) return { base: 'floz', f: 1 };
  if (/^(oz|ounces?)$/.test(u)) return { base: 'oz', f: 1 };
  if (/^(lbs?|pounds?)$/.test(u)) return { base: 'oz', f: 16, show: 'lb' };
  if (/^(kg|kilograms?)$/.test(u)) return { base: 'oz', f: 35.274 };
  if (/^(g|grams?)$/.test(u)) return { base: 'oz', f: 1 / 28.3495 };
  if (/^(ml|millilit(?:er|re)s?)$/.test(u)) return { base: 'floz', f: 1 / 29.5735 };
  if (/^(l|lit(?:er|re)s?)$/.test(u)) return { base: 'floz', f: 33.814 };
  if (/^(gal|gallons?)$/.test(u)) return { base: 'floz', f: 128 };
  if (/^(qt|quarts?)$/.test(u)) return { base: 'floz', f: 32 };
  if (/^(pt|pints?)$/.test(u)) return { base: 'floz', f: 16 };
  if (/^dozen$/.test(u)) return { base: 'each', f: 12 };
  if (/^(count|ct|pcs|pieces|rolls|sheets|bags|pods|tablets|capsules|each)$/.test(u)) return { base: 'each', f: 1 };
  if (/^(pack|pk)$/.test(u)) return null;   // a pack count multiplies a size; alone it is a count below
  return null;
}
// The total amount the title states, in a base unit (oz weight, fl oz, each), or null.
export function parseSize(title) {
  const t = String(title || '');
  const sizes = [];
  const re = new RegExp(UNIT_RX.source, 'gi'); let m;
  while ((m = re.exec(t))) {
    const u = unitOf(m[2]);
    const n = /\//.test(m[1]) ? (Number(m[1].split('/')[0]) / Number(m[1].split('/')[1])) : +m[1];
    if (t[m.index - 1] === '/' || t[m.index - 1] === '.') continue;   // part of another number
    if (u && isFinite(n) && n > 0) sizes.push({ n, u, raw: m[0] });
  }
  const weightOrVol = sizes.find((s) => s.u.base !== 'each');
  const count = sizes.find((s) => s.u.base === 'each');
  let pack = 1; const pm = t.match(PACK_RX); if (pm) pack = Number(pm[1] || pm[2] || pm[3]) || 1;
  if (pack > 200) pack = 1;
  // a per-piece size beside a count ("2.1 oz bars, 12 count") is ambiguous: never guessed
  if (weightOrVol && count && count.n > 1 && pack === 1) return null;
  if (weightOrVol) {
    // "12 x 16 oz", "Pack of 6, 12 oz each": the pack multiplies the size
    return { amount: weightOrVol.n * weightOrVol.u.f * pack, base: weightOrVol.u.base, show: weightOrVol.u.show || null, from: weightOrVol.raw + (pack > 1 ? ' x' + pack : '') };
  }
  if (count) return { amount: count.n * count.u.f * (count.u.f === 12 ? pack : 1), base: 'each', show: null, from: count.raw };
  if (pack > 1) return { amount: pack, base: 'each', show: null, from: 'pack of ' + pack };
  return null;
}
export function unitPrice(p) {
  const price = p && typeof p.price === 'number' && isFinite(p.price) && p.price > 0 ? p.price : null;
  if (price == null) return null;
  const s = parseSize(p.title);
  if (!s || !(s.amount > 0)) return null;
  let amount = price / s.amount, unit = s.base === 'oz' ? 'oz' : s.base === 'floz' ? 'fl oz' : 'each';
  let showAmt = amount, showUnit = unit;
  if (s.show === 'lb') { showAmt = amount * 16; showUnit = 'lb'; }
  const word = { oz: 'per ounce', 'fl oz': 'per fluid ounce', lb: 'per pound', each: 'each' }[showUnit];
  const txt = '$' + (showAmt < 0.1 ? showAmt.toFixed(3) : showAmt.toFixed(2)) + ' ' + word;
  return { amount: Math.round(amount * 10000) / 10000, unit, text: txt, size_from_title: s.from };
}

// ---------------- rule 12: store trust ----------------
export const TRUSTED_HOSTS = new Set(['walmart.com', 'target.com', 'amazon.com', 'bestbuy.com', 'ikea.com', 'wayfair.com', 'homedepot.com', 'lowes.com', 'costco.com', 'macys.com', 'kohls.com', 'menards.com', 'acehardware.com', 'tractorsupply.com', 'harborfreight.com', 'dollartree.com', 'familydollar.com', 'bjs.com', 'samsclub.com', 'biglots.com', 'ruralking.com', 'fleetfarm.com', 'buybuybaby.com', 'albeebaby.com', 'carters.com', 'nordstrom.com', 'herroom.com', 'electronicexpress.com', 'kroger.com', 'wholefoodsmarket.com', 'walgreens.com', 'cvs.com', 'dollargeneral.com', 'staples.com', 'officedepot.com', 'petsmart.com', 'petco.com', 'chewy.com', 'ulta.com', 'sephora.com', 'dickssportinggoods.com', 'rei.com', 'gap.com', 'oldnavy.com', 'zappos.com', 'apple.com', 'samsung.com', 'bhphotovideo.com', 'newegg.com', 'gamestop.com', 'meijer.com', 'heb.com', 'publix.com', 'safeway.com', 'albertsons.com', 'aldi.us', 'traderjoes.com', 'instacart.com']);
const MARKETPLACE_HOSTS = /(^|\.)(ebay\.[a-z.]+|etsy\.com|aliexpress\.[a-z.]+|temu\.com|wish\.com|dhgate\.com|mercari\.com|poshmark\.com|depop\.com|alibaba\.com|shein\.com|joom\.com|bonanza\.com|offerup\.com|facebook\.com)$/;
const hostOf = (u) => { try { return new URL(u).hostname.replace(/^www\./, '').toLowerCase(); } catch (e) { return ''; } };
// 0 = known / trusted store (or our own catalogue feed, or the brand's own site), 1 = unknown store, 2 = marketplace / third-party seller
export function sellerTier(p) {
  const h = hostOf(p && p.url);
  const st = fold(p && p.store), seller = fold(p && p.seller);
  if (MARKETPLACE_HOSTS.test(h)) return 2;
  const known = TRUSTED_HOSTS.has(h) || [...TRUSTED_HOSTS].some((x) => h.endsWith('.' + x));
  // a third-party seller on a big store's marketplace ("sold by XYZ Trading")
  if (known && seller && st && !seller.includes(st.split(/\s|\./)[0]) && !st.includes(seller.split(/\s/)[0]) && !/\b(walmart|amazon|target|best ?buy|sold by (?:walmart|amazon|target))\b/.test(seller)) return 2;
  if (known) return 0;
  if (p && p.source && p.source !== 'web') return 0;            // our own affiliate / catalogue feed
  const b = fold(p && p.brand).replace(/[^a-z0-9]/g, '');
  if (b && b.length >= 3 && h.replace(/[^a-z0-9]/g, '').includes(b)) return 0;   // the brand's own site
  return 1;
}

// ---------------- rule 7: normal price range ----------------
export const LUXURY_STORES = /luxury closet|farfetch|ssense|net-a-porter|mytheresa|neiman|saks|bergdorf|the ?real ?real|vestiaire|fashionphile|rebag|matchesfashion|24s\b|luisaviaroma/i;
const LUXURY_ASK = /\b(luxury|designer|high[\s-]?end|premium|couture|expensive|fancy)\b/i;
function brandAsked(query, products) {
  const qw = new Set(fold(query).split(/[^a-z0-9]+/).filter((w) => w.length >= 3));
  for (const p of products) { const b = fold(p && p.brand).replace(/[^a-z0-9 ]/g, ' ').trim(); if (b && b.length >= 3 && b.split(/\s+/).every((w) => qw.has(w))) return true; }
  return false;
}
function median(xs) { const s = xs.slice().sort((a, b) => a - b); const n = s.length; return n ? (n % 2 ? s[(n - 1) / 2] : (s[n / 2 - 1] + s[n / 2]) / 2) : null; }

// ---------------- rule 8: same product once ----------------
const VARIANT_WORDS = /\b(xxs|xs|s|m|l|xl|xxl|xxxl|2xl|3xl|4xl|small|medium|large|x-large|petite|plus|tall|regular|wide|narrow|size|sz|us|uk|eu)\b/g;
const COLOR_WORDS = new RegExp('\\b(' + P.COLORS.slice().sort((a, b) => b.length - a.length).map((c) => c.replace(/ /g, '\\s')).join('|') + '|grey|multicolou?r)\\b', 'g');
export function productKey(p) {
  const brand = fold(p && p.brand).replace(/[^a-z0-9]+/g, ' ').trim();
  // colour / clothing-size / "- colour" tails are the same product; model numbers and food sizes are NOT stripped (iPhone 14 != iPhone 15, 16 oz != 32 oz)
  let t = fold((p && p.title) || '').replace(/\(\s*[^)]*\)/g, ' ').replace(/\s-\s[^-]*$/, ' ').replace(/\bsize\s*\w+/g, ' ').replace(COLOR_WORDS, ' ').replace(/[^a-z0-9.]+/g, ' ').replace(VARIANT_WORDS, ' ').replace(/\s+/g, ' ').trim();
  if (brand && t.startsWith(brand + ' ')) t = t.slice(brand.length + 1);
  const words = t.split(' ').filter(Boolean);
  if (words.length < 3 || t.length < 12) return null;   // too generic to call two listings the same product
  return t;
}
function better(a, b) {   // is a a better copy than b?
  const s = (p) => [p.in_stock === false ? 1 : 0, p.price != null ? 0 : 1, sellerTier(p)];
  const x = s(a), y = s(b);
  for (let i = 0; i < x.length; i++) if (x[i] !== y[i]) return x[i] < y[i];
  if (a.price != null && b.price != null && a.price !== b.price) return a.price < b.price;
  return false;
}
export function dedupeProducts(products) {
  const out = [], byKey = new Map(), byUrl = new Map();
  let merged = 0;
  for (const p of products) {
    if (!p) continue;
    const u = hostOf(p.url) + (() => { try { return new URL(p.url).pathname.replace(/\/+$/, '').toLowerCase(); } catch (e) { return ''; } })();
    const k = productKey(p);
    const at = (u && byUrl.has(u)) ? byUrl.get(u) : (k && byKey.has(k) ? byKey.get(k) : -1);
    if (at < 0) { const i = out.length; out.push(p); if (u) byUrl.set(u, i); if (k) byKey.set(k, i); continue; }
    merged++;
    const kept = out[at];
    const win = better(p, kept) ? p : kept, lose = win === p ? kept : p;
    const also = (kept.also_at || []).slice();
    if (lose.store && fold(lose.store) !== fold(win.store) && !also.some((a) => fold(a.store) === fold(lose.store))) also.push({ store: lose.store, price: lose.price != null ? lose.price : null, url: lose.url || null, in_stock: lose.in_stock == null ? null : lose.in_stock });
    const rep = Object.assign({}, win, { variants_merged: (kept.variants_merged || 1) + 1 });
    const also2 = also.filter((a) => fold(a.store) !== fold(rep.store));
    if (also2.length) rep.also_at = also2.slice(0, 5); else delete rep.also_at;
    out[at] = rep;
    if (u) byUrl.set(u, at); if (k) byKey.set(k, at);
  }
  return { products: out, merged };
}

// ---------------- rule 4/7: price fields (never invented) ----------------
function wasOf(p) {
  for (const v of [p.was_price, p.was, p.list_price, p.regular_price, p.compare_at_price, p.old_price]) {
    const n = typeof v === 'number' ? v : parseFloat(String(v == null ? '' : v).replace(/[^0-9.]/g, ''));
    if (isFinite(n) && n > 0) return n;
  }
  return null;
}
export function priceFields(p) {
  const out = {};
  out.price_status = p.price != null && isFinite(p.price) ? 'shown' : 'not_shown';
  const was = wasOf(p);
  if (out.price_status === 'shown' && was != null && was > p.price * 1.005) { out.was_price = Math.round(was * 100) / 100; out.on_sale = true; }
  return out;
}

// ---------------- rules 13-16 (Nati Dec 28): return policy, delivery, shipping total, stock ----------------
// Every field comes ONLY from what the listing / store page says. Unknown is
// labelled "not_shown" (spoken "... not shown"), never guessed, never a default.
const clipS = (s, n) => String(s == null ? '' : s).replace(/\s+/g, ' ').trim().slice(0, n);
// rule 13: the return words as the listing gives them (string or {text|summary|days})
export function cleanReturns(v) {
  if (v == null || v === false) return '';
  if (typeof v === 'object') {
    const t = v.text || v.summary || v.says || '';
    if (t) return cleanReturns(t);
    const d = parseInt(v.days, 10);
    return isFinite(d) && d > 0 ? d + '-day returns' : '';
  }
  const s = clipS(v, 160);
  if (!s || /^(null|none|n\/?a|unknown|not (?:shown|stated|listed)|-)$/i.test(s)) return '';
  // only words that are about returning / refunds / final sale count as a policy
  return /\b(returns?|returnable|refunds?|exchanges?|final sale|all sales final|no returns?)\b/i.test(s) ? s : '';
}
// rule 15: shipping cost only when the listing states it ("free shipping" = 0)
export function parseShipping(p) {
  const cands = [p && p.shipping_cost, p && p.shipping_price, p && p.shipping];
  for (const v of cands) {
    if (v == null || v === '') continue;
    if (typeof v === 'number') { if (isFinite(v) && v >= 0) return { cost: Math.round(v * 100) / 100, text: v === 0 ? 'free shipping' : '' }; continue; }
    if (typeof v === 'object') {
      const c = typeof v.cost === 'number' ? v.cost : null;
      if (c != null && isFinite(c) && c >= 0) return { cost: Math.round(c * 100) / 100, text: clipS(v.text, 80) };
      const t = clipS(v.text || v.says, 120);
      if (t) { const r = parseShipping({ shipping: t }); if (r) return r; }
      continue;
    }
    const s = clipS(v, 120); if (!s) continue;
    // a threshold ("free shipping over $35") is NOT this item's cost — not known
    if (/\b(over|above|orders? of|on orders|min(imum)?|with \$|when you spend|for members|with (prime|plus|w\+|redcard|membership))\b/i.test(s)) continue;
    if (/\bfree\s+(standard\s+|ground\s+|economy\s+)?(shipping|delivery)\b|\bships free\b|\bshipping:?\s*free\b/i.test(s)) return { cost: 0, text: 'free shipping' };
    const m = s.match(/(?:\$|usd\s?)(\d+(?:\.\d{1,2})?)\s*(?:shipping|delivery|s&h)|(?:shipping|delivery|s&h)\s*(?:fee|cost|is|:)?\s*(?:\$|usd\s?)(\d+(?:\.\d{1,2})?)/i);
    if (m) { const n = parseFloat(m[1] || m[2]); if (isFinite(n) && n >= 0) return { cost: n, text: '' }; }
  }
  return null;
}
// rule 16: stock only as the data says (boolean or listing words)
export function stockOf(p) {
  if (!p) return null;
  if (p.in_stock == null && p.stock_status === 'in_stock') return true;
  if (p.in_stock == null && p.stock_status === 'out_of_stock') return false;
  for (const v of [p.in_stock, p.available, p.availability, p.stock]) {
    if (typeof v === 'boolean') return v;
    if (v === 1 || v === 0) return v === 1;   // database rows store stock as 1 / 0
    if (typeof v === 'string' && v.trim()) {
      const s = v.toLowerCase();
      if (/out of stock|outofstock|sold ?out|unavailable|not available|discontinued/.test(s)) return false;
      if (/backorder|pre-?order/.test(s)) return null;   // not in stock now, not out either: said "stock not shown"
      if (/^(true|yes)$/.test(s.trim())) return true;
      if (/^(false|no)$/.test(s.trim())) return false;
      if (/in stock|instock|in_stock|available|limited stock|only \d+ left/.test(s)) return true;
    }
  }
  return null;
}
const RETURN_ASK = /\b(easy|free|simple|hassle[\s-]?free|no[\s-]?hassle|good|generous|long)\s+returns?\b|\breturn(?:able| policy)\b|\b(can|could) (?:i |be )?return(?:ed)?\b/i;
const NO_RETURN = /\b(final sale|all sales final|non[\s-]?returnable|no returns?|not returnable|cannot be returned)\b/i;
export function returnsAsked(query) { return RETURN_ASK.test(String(query || '')); }
export function offerFields(p) {
  const out = {};
  const ret = cleanReturns(p.return_policy != null ? p.return_policy : p.returns);
  out.return_status = ret ? 'shown' : 'not_shown';
  out.return_policy = ret || null;
  out.delivery_status = p.delivery && String(p.delivery).trim() ? 'shown' : 'not_shown';
  const sh = parseShipping(p);
  out.shipping_status = sh ? 'shown' : 'not_shown';
  out.shipping_cost = sh ? sh.cost : null;
  out.total_price = sh && typeof p.price === 'number' && isFinite(p.price) ? Math.round((p.price + sh.cost) * 100) / 100 : null;
  const st = stockOf(p);
  out.stock_status = st === true ? 'in_stock' : st === false ? 'out_of_stock' : 'not_shown';
  out.in_stock = st;
  return out;
}
// The spoken offer details for ONE result (web turnvoice + pricespeech + Android
// Product.offerSpoken say the same words). Delivery first, verbatim; the total
// with shipping only when both are known; the unknowns named once, "not shown".
export function offerSpoken(p, money) {
  const fmt = money || ((n) => '$' + Number(n).toFixed(2));
  const f = offerFields(p);
  const head = [], tail = [], missing = [];
  if (f.delivery_status === 'shown') head.push(clipS(p.delivery, 80)); else missing.push('delivery');
  if (f.shipping_status === 'shown') {
    if (f.shipping_cost === 0) tail.push('free shipping' + (f.total_price != null ? ', ' + fmt(f.total_price) + ' total' : ''));
    else tail.push('plus ' + fmt(f.shipping_cost) + ' shipping' + (f.total_price != null ? ', ' + fmt(f.total_price) + ' total' : ''));
  } else missing.push('shipping');
  if (f.stock_status === 'in_stock') tail.push('in stock'); else if (f.stock_status === 'out_of_stock') tail.push('out of stock'); else missing.push('stock');
  if (f.return_status === 'shown') tail.push('returns: ' + f.return_policy); else missing.push('return policy');
  const miss = missing.length ? (missing.length === 1 ? missing[0] : missing.slice(0, -1).join(', ') + ' and ' + missing[missing.length - 1]) + ' not shown' : '';
  return { head: head.join(', '), tail: tail.join(', '), missing: miss };
}

// ---------------- test 142 rule 3: normal pack ----------------
// Bulk = the listing says case / bulk / wholesale / catering, or (household
// consumables) a multipack of 6+, an "N x size" of 4+, or a food total over
// 25 lb / 3 gallons. Asked = his words name a pack, a case, bulk or a number.
const BULK_WORD_RX = /\b(bulk|wholesale|catering|food ?service|restaurant (?:size|pack)|institutional|club pack|case pack|master case|bulk pack|value case|jumbo case)\b/i;
const CASE_OF_RX = /\bcase\s*(?:of|\/)\s*(\d{1,3})\b|\b(\d{1,3})\s*(?:\/|-)?\s*(?:per\s+)?case\b|\b(\d{1,3})\s*cs\b/i;
const MULTI_OF_RX = /\b(?:pack|box|carton|bundle|lot) of\s*(\d{1,3})\b|\b(\d{1,3})\s*-?\s*(?:pack|pk|packs)\b/i;
const NX_RX = /\b(\d{1,3})\s*x\s*\d+(?:\.\d+)?\s*-?\s*(?:fl\.?\s?oz|oz|lbs?|pounds?|kg|g|ml|l|liters?|gal(?:lons?)?|qt|ct|count)\b/i;
const PACK_ASK_RX = /\b(cases?|bulk|wholesale|packs?|multi[\s-]?packs?|box(?:es)? of|cartons?|count|ct|dozens?|pallets?|family size|value size|club size|catering|\d+)\b/i;
export function packAsked(query) { return PACK_ASK_RX.test(String(query || '')); }
export function bulkOf(p, dept) {
  const t = String((p && p.title) || '');
  if (!t) return false;
  if (BULK_WORD_RX.test(t)) return true;
  if (!UNIT_DEPTS.has(dept)) return false;
  let m = t.match(CASE_OF_RX); if (m && Number(m[1] || m[2] || m[3]) >= 2) return true;
  m = t.match(MULTI_OF_RX); if (m && Number(m[1] || m[2]) >= 6) return true;
  m = t.match(NX_RX); if (m && Number(m[1]) >= 4) return true;
  if (dept === 'food') { const sz = parseSize(t); if (sz && ((sz.base === 'oz' && sz.amount > 400) || (sz.base === 'floz' && sz.amount > 384))) return true; }
  return false;
}
// The amount used to judge a NORMAL price (ranking only): the live price, else the
// catalogue feed hint. The hint is never said or shown as a price (rule 4).
function rankAmount(p) {
  if (p && typeof p.price === 'number' && isFinite(p.price) && p.price > 0) return p.price;
  const h = p && p.price_hint && p.price_hint.amount;
  return typeof h === 'number' && isFinite(h) && h > 0 ? h : null;
}
const shortName = (t) => { const s = String(t || '').replace(/\s+/g, ' ').trim(); return s.length > 70 ? s.slice(0, 70).replace(/\s+\S*$/, '') : s; };
// ---------------- test 143: physical item first ----------------
// A request for a thing (a book, a board game, a puzzle, a toy …) means the physical thing:
// an ebook / audiobook / CD / DVD / digital edition / game key goes below every physical copy,
// unless his words ask for that format. Read from the listing's own title, category and store
// (a store that only sells digital keys). Never dropped — only ordered, and a top that is only a
// digital / disc copy fails the final top check (said as the closest).
const DIGITAL_TEXT_RX = /\b(?:e-?books?|kindle(?: edition)?|nook book|audio ?books?|audible|mp3|digital (?:edition|download|code|copy|version|deluxe|album)|downloadable|instant download|steam(?: key| gift| global)?|cd ?keys?|game ?keys?|activation (?:key|code)|dlc|(?:en|eu|row|us|na) global|global key)\b/i;
const DISC_RX = /\b(?:audio cds?|music cds?|cd music|cds?|dvds?|blu-?rays?|vinyl|lp records?|cassettes?)\b/i;
const DIGITAL_STORE_RX = /\b(?:yuplay|gamivo|kinguin|g2a|eneba|cdkeys|fanatical|humble ?bundle|instant gaming|gamesplanet|voidu|gamersgate|dlgamer|indiegala|2game)\b/i;
const FORMAT_ASK_RX = /\b(?:e-?books?|kindle|nook|audio ?books?|audible|mp3|digital|download|downloadable|steam|keys?|codes?|dlc|cds?|dvds?|blu-?rays?|vinyl|records?|lps?|cassettes?|albums?|movies?|films?|songs?|music|soundtrack|video games?|pc games?|xbox|playstation|ps[345]|switch|nintendo|app)\b/i;
const FORMAT_FREE_DEPTS = new Set(['video_games']);
export function formatAsked(query) { return FORMAT_ASK_RX.test(String(query || '')); }
// The format he named, when it is one format: 'digital' (ebook / kindle / download / key) or 'disc' (CD / DVD /
// vinyl). Null when he named none or a word that fits both (audiobook, album, movie).
const WANT_DIGITAL_RX = /\b(?:e-?books?|kindle|nook|audible|mp3|digital|download|downloadable|steam|keys?|codes?|dlc)\b/i;
const WANT_DISC_RX = /\b(?:cds?|dvds?|blu-?rays?|vinyl|records?|lps?|cassettes?)\b/i;
export function formatWanted(query) {
  const q = String(query || ''); const d = WANT_DIGITAL_RX.test(q), c = WANT_DISC_RX.test(q);
  return d && !c ? 'digital' : c && !d ? 'disc' : null;
}
// Audiobook / audible alone is not proof of digital: "Audiobook CD" is a disc. Strong digital words win first.
const AUDIO_BOOK_RX = /\b(?:audio ?books?|audible)\b/i;
export function formatOf(p) {
  const title = String((p && p.title) || ''), cat = String((p && p.category) || ''), store = String((p && p.store) || '');
  const strong = (t) => DIGITAL_TEXT_RX.test(t.replace(AUDIO_BOOK_RX, ' '));
  if (DIGITAL_STORE_RX.test(store) || strong(title) || strong(cat)) return 'digital';
  if (DISC_RX.test(title) || DISC_RX.test(cat)) return 'disc';
  if (AUDIO_BOOK_RX.test(title) || AUDIO_BOOK_RX.test(cat)) return 'digital';
  return 'physical';
}
// ---------------- test 142 rule 5: the final top check ----------------
// x = keyed item after the sort. Returns the failed checks, most important first.
const TOP_CHECKS = ['kind', 'intent', 'near', 'format', 'stock', 'age', 'audience', 'pack', 'price', 'luxury'];
const INTENT_WINDOW = 5;   // test 145: the spoken top 3 + 2
function intentOf(x, ctx) { return x.iv || (x.iv = intentVerdict(x.p && x.p.title, ctx.R)); }   // test 145: cached per item
function topFails(x, ctx) {
  const f = {};
  f.kind = (ctx.hasType && x.group !== 0) || x.group === 2 ? 1 : 0;   // group 2 = proven other kind (also when the dictionary has no kind for the request)
  // a FOOD kind found only at a neighbouring-department specialist (a health shop's "Milk Thistle",
  // "Egg Nog Stevia", "Shea Butter") is not the plain grocery item: closest, unless a grocery-able store has it
  // test 145 (item 3): the kind group passed, but the title names ANOTHER thing than the phrase he asked (Ladder Bag for hammer)
  // Only when the FIRST item names another thing does this count, and then only an item that NAMES the asked thing
  // ('yes') escapes it — an item the gate cannot judge is never promoted over it (no new guesses at the top).
  // A deep title-word match is noise (a Dog Tug Toy at #11 for "toys for a four year old"): only the first INTENT_WINDOW items may be promoted for it.
  f.intent = !f.kind && ctx.topIntentNo ? (intentOf(x, ctx) === 'yes' && x.pos != null && x.pos < INTENT_WINDOW ? 0 : 1) : 0;
  f.near = ctx.food && x.near ? 1 : 0;
  f.format = x.fmtTier ? 1 : 0;   // test 143: an ebook / disc / digital copy when the physical thing was asked
  f.stock = x.p.in_stock === false ? 1 : 0;
  f.age = ctx.age != null && ctx.ageProvenExists && x.gf !== 'yes' ? 1 : 0;
  f.audience = x.audTier ? 1 : 0;   // the audience he named (kids / adult) or the adult default for clothing
  f.pack = x.bulk ? 1 : 0;
  f.price = ctx.pricedRightExists && x.p.price == null ? 1 : 0;
  f.luxury = x.luxTier ? 1 : 0;
  return f;
}
export function topCheck(kept, ctx) {
  const out = { status: 'ok', fails: [], promoted_from: null };
  if (!kept.length) return { status: 'empty', fails: [], promoted_from: null };
  ctx.topIntentNo = !!(ctx.R && ctx.R.type) && intentOf(kept[0], ctx) === 'no';   // test 145 (item 3)
  kept.forEach((x, i) => { x.pos = i; });
  const N = Math.min(kept.length, 60);
  const key = (x) => { const f = topFails(x, ctx); return TOP_CHECKS.map((k) => f[k]); };
  let best = 0, bk = key(kept[0]);
  const firstFails = TOP_CHECKS.filter((k, i) => bk[i]);
  for (let i = 1; i < N && bk.some(Boolean); i++) {
    const k = key(kept[i]);
    let better = false;
    for (let j = 0; j < k.length; j++) { if (k[j] !== bk[j]) { better = k[j] < bk[j]; break; } }
    if (better) { best = i; bk = k; }
  }
  if (best > 0) { const [x] = kept.splice(best, 1); kept.unshift(x); out.status = 'promoted'; out.promoted_from = best; out.was = firstFails; }
  out.fails = TOP_CHECKS.filter((k, i) => bk[i]);
  if (out.fails.includes('kind') || out.fails.includes('intent') || out.fails.includes('near') || out.fails.includes('format')) out.status = 'closest';
  else if (out.fails.includes('pack') && !ctx.packAsked) out.status = 'bulk';
  else if (out.fails.includes('luxury')) out.status = 'luxury';
  return out;
}

// ---------------- the one final pass ----------------
export function applyGlobalRules(products, query, opts) {
  const o = opts || {};
  const list0 = Array.isArray(products) ? products.filter(Boolean) : [];
  const report = { merged: 0, allergy: null, model: null, age: null, audience: null, dropped: { allergy: 0, model: 0, age: 0, returns: 0 }, unit_prices: 0, luxury_down: 0, marketplace_down: 0 };
  if (!list0.length) return { products: list0, report, notes: [] };
  const notes = [];
  let R = null; try { R = P.parseRequest(query); } catch (e) { R = null; }
  // 8: same product once
  const d = dedupeProducts(list0);
  let list = d.products; report.merged = d.merged;
  // 6 / 10 / 11: the explicit musts
  const asks = allergyAsks(query);
  const model = namedModel(query);
  const age = (TOY_ASK_RX.test(String(query || '')) || (R && R.dept === 'toys')) ? askedAge(query) : null;
  const aud = askedAudience(query);
  const reqDept = (R && R.type && (P.typeInfo(R.type) || {}).dept) || o.department || null;
  const keyed = list.map((p, i) => {
    const af = allergyFit(p, asks);
    const mf = modelFit(p, model);
    const gf = ageFit(p, age);
    return { p, i, af, mf, gf };
  });
  let kept = keyed;
  if (asks.length) {
    report.allergy = asks.map((a) => a.name);
    const conflict = kept.filter((x) => x.af.fit === 'no');
    kept = kept.filter((x) => x.af.fit !== 'no');
    const yes = kept.filter((x) => x.af.fit === 'yes');
    let unknownDropped = 0;
    if (yes.length >= 3) { unknownDropped = kept.length - yes.length; kept = yes; }
    report.dropped.allergy = conflict.length + unknownDropped;
    if (kept.some((x) => x.af.fit === 'unknown')) notes.push('allergy_unknown');
    if (!kept.length) notes.push('allergy_none');
  }
  if (model) {
    report.model = model.label;
    const yes = kept.filter((x) => x.mf === 'yes');
    if (yes.length) {
      const before = kept.length;
      kept = kept.filter((x) => x.mf !== 'no');
      if (yes.length >= 3) kept = kept.filter((x) => x.mf === 'yes');
      report.dropped.model = before - kept.length;
    } else if (kept.length) notes.push('model_unconfirmed');
  }
  if (age != null) {
    report.age = age;
    const fits = kept.filter((x) => x.gf !== 'no');
    if (fits.length >= 3 || (fits.length && age < 3)) { report.dropped.age = kept.length - fits.length; kept = fits; }
    // test 142 (rule 4, age PROVEN): no item states an age range covering it -> said, never silent
    if (kept.length && !kept.some((x) => x.gf === 'yes')) notes.push('age_unconfirmed');
  }
  // 13: returns only shape the list when ASKED ("easy returns"): a stated
  // no-return / final-sale item goes last (left out only when >= 3 others
  // remain); unknown policies are kept. Not asked = no return filter at all.
  const retAsk = returnsAsked(query);
  if (retAsk) {
    report.returns = 'asked';
    const ok = kept.filter((x) => !NO_RETURN.test(cleanReturns(x.p.return_policy != null ? x.p.return_policy : x.p.returns)));
    if (ok.length >= 3 && ok.length < kept.length) { report.dropped.returns = kept.length - ok.length; kept = ok; }
  }
  report.audience = aud || (wearableRequest(R) ? 'adult-default' : null);
  // 7: the kind's middle price (priced rows only), luxury unless asked
  const luxAsked = LUXURY_ASK.test(String(query || '')) || brandAsked(query, kept.map((x) => x.p));
  // test 142: the normal price from live prices AND catalogue hints (ranking only, never said)
  const prices = kept.map((x) => rankAmount(x.p)).filter((v) => v != null);
  const mid = prices.length >= 4 ? median(prices) : null;
  const pkAsk = packAsked(query);
  // test 143: physical first unless a format was asked (or the request is itself a video game)
  const fmtOn = !formatAsked(query) && !FORMAT_FREE_DEPTS.has(reqDept);
  const fmtWant = !FORMAT_FREE_DEPTS.has(reqDept) ? formatWanted(query) : null;   // he named one format: that one first
  // 9: unit price (food / household)
  const unitOn = UNIT_DEPTS.has(reqDept) || o.unitPrices === true;
  const units = new Map();
  for (const x of kept) {
    if (unitOn) { const up = unitPrice(x.p); if (up) { x.up = up; if (!units.has(up.unit)) units.set(up.unit, []); units.get(up.unit).push(up.amount); } }
  }
  const unitMid = new Map([...units].filter(([, v]) => v.length >= 3).map(([k, v]) => [k, median(v)]));
  // the one stable sort (earlier passes decided kind group + stock: kept as first keys)
  const finalKeys = (p) => { try { return o.orderKeys ? o.orderKeys(p) : { group: 0, stock: p.in_stock === false ? 1 : 0 }; } catch (e) { return { group: 0, stock: 0 }; } };
  for (const x of kept) {
    const k = finalKeys(x.p);
    x.group = k.group || 0; x.stock = k.stock || 0; x.fit = k.fit || 0; x.near = k.near || 0; x.says = k.says || 0; x.words = k.words || 0; x.sense = k.sense || 0;
    x.fmtTier = fmtOn ? (formatOf(x.p) !== 'physical' ? 1 : 0) : fmtWant ? (formatOf(x.p) !== fmtWant ? 1 : 0) : 0; if (x.fmtTier) report.format_down = (report.format_down || 0) + 1;
    x.fitTier = (x.af.fit === 'yes' ? 0 : 1) + (x.mf === 'yes' ? 0 : x.mf === 'unknown' ? 1 : 2) + (x.gf === 'yes' ? 0 : x.gf === 'unknown' ? 1 : 2);
    const kid = isKidsItem(x.p);
    x.audTier = aud === 'kids' ? (kid ? 0 : 1) : aud === 'adult' ? (kid ? 1 : 0) : (wearableRequest(R) && age == null ? (kid ? 1 : 0) : 0);
    x.priceTier = x.p.price != null ? 0 : (x.p.price_hint && x.p.price_hint.amount != null) ? 1 : 2;
    const amt = rankAmount(x.p);
    const lux = !luxAsked && ((mid != null && amt != null && amt > mid * 3) || LUXURY_STORES.test(String(x.p.store || '')));
    x.bulk = !pkAsk && bulkOf(x.p, reqDept) ? 1 : 0; if (x.bulk) report.bulk_down = (report.bulk_down || 0) + 1;
    x.luxTier = lux ? 1 : 0; if (lux) report.luxury_down++;
    x.sellTier = sellerTier(x.p); if (x.sellTier === 2) report.marketplace_down++;
    if (retAsk) { const rt = cleanReturns(x.p.return_policy != null ? x.p.return_policy : x.p.returns); x.retTier = !rt ? 1 : NO_RETURN.test(rt) ? 2 : 0; } else x.retTier = 0;
    x.unitTier = x.up && unitMid.has(x.up.unit) && x.up.amount > unitMid.get(x.up.unit) * 1.5 ? 1 : 0;
  }
  // relevance first (kind, stock, his musts, audience, store fit, the title names it, his other words,
  // plain kind before sub-kinds), THEN priced before unpriced, normal price before luxury, trusted
  // store before marketplace seller, sensible unit price, then the order it came in.
  kept.sort((a, b) => (a.group - b.group) || (a.fmtTier - b.fmtTier) || (a.stock - b.stock) || (a.fitTier - b.fitTier) || (a.audTier - b.audTier) || (a.retTier - b.retTier) || (a.fit - b.fit) || (a.says - b.says) || (b.words - a.words) || (a.sense - b.sense) || (a.near - b.near) || (a.bulk - b.bulk) || (a.priceTier - b.priceTier) || (a.luxTier - b.luxTier) || (a.sellTier - b.sellTier) || (a.unitTier - b.unitTier) || (a.i - b.i));
  // test 142 (rule 5): the final top check on THIS list, whatever path it came from
  const top = topCheck(kept, { R, hasType: !!(R && R.type), food: reqDept === 'food' && !!(R && R.type), age, ageProvenExists: age != null && kept.some((x) => x.gf === 'yes'), pricedRightExists: kept.some((x) => x.p.price != null && (!(R && R.type) || x.group === 0)), packAsked: pkAsk });
  if (top.status === 'closest' || top.status === 'bulk' || top.status === 'luxury') { top.asked = (R && R.type_words) || String(query || '').trim(); top.item = shortName(kept[0] && kept[0].p.title); }
  report.top = top;
  const out = kept.map((x) => {
    const q = Object.assign({}, x.p, priceFields(x.p), offerFields(x.p));   // 13-16: return / delivery / shipping total / stock, never invented
    if (x.up) { q.unit_price = x.up; report.unit_prices++; }
    if (asks.length) { if (x.af.fit === 'yes') q.allergy_ok = x.af.ok; else { q.allergy_unknown = x.af.unknown; delete q.allergy_ok; } }
    if (model) q.model_fit = x.mf;
    if (age != null) q.age_fit = x.gf;
    if (x.sellTier) q.seller_trust = x.sellTier === 2 ? 'marketplace' : 'unknown_store'; else if (q.seller_trust) delete q.seller_trust;
    return q;
  });
  for (const k of ['dbsQueried', 'dbsMissing', 'dbsFailed', 'fixedQuery', 'synonymQueries', 'labelRequest', 'search_mode', 'belowMin']) if (k in products) out[k] = products[k];
  if (out[0] && (top.status === 'closest' || top.status === 'bulk')) out[0].top_closest = true;
  return { products: out, report, notes, asks, model, age, top };
}
// Test 142 (rule 5): the honest line for a top that did not pass (shared table words).
export function topCheckLine(top, lineFn) {
  if (!top || !top.item) return null;
  const id = top.status === 'closest' ? 'top_closest' : top.status === 'bulk' ? 'top_bulk' : top.status === 'luxury' ? 'top_luxury' : null;
  if (!id) return null;
  const L = globalThis.BAIN_LINES;
  const fill = lineFn || (L && L.line ? L.line : null);
  if (!fill) return null;
  return fill(id, { asked: top.asked, item: top.item }) || null;
}

// Spoken honesty lines for the musts (English; the phone voice reads them
// before the items). Never claims safety, never invents a fit.
export function rulesNote(r) {
  if (!r || !r.notes || !r.notes.length) return null;
  const parts = [];
  if (r.notes.includes('allergy_none')) parts.push('None of these say ' + r.asks.map((a) => a.name).join(' and ') + ' on the listing, so I left them out.');
  else if (r.notes.includes('allergy_unknown')) parts.push('Some of these do not say ' + r.asks.map((a) => a.name).join(' and ') + ' on the listing. Check the label before you buy.');
  if (r.notes.includes('model_unconfirmed')) parts.push('None of these say they fit the ' + r.model.label + '. Check the fit before you buy.');
  if (r.notes.includes('age_unconfirmed')) parts.push('I could not confirm these are right for a ' + r.age + ' year old. Check the age on the box.');
  return parts.join(' ') || null;
}
