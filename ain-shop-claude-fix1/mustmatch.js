// AIN Shop — test 138, Rules 2 + 3 on the server (Nati approved Dec 27 2026:
// "apply the rules"). ONE intent object per request (intentOf) and ONE
// must-match pass (applyMusts) that finalize() in _worker.js runs on EVERY
// answer — catalog labels, the D1 index, the whole web, a widened search —
// after the older guards (audience order, department, junk floor, brand/kind,
// colour). General rules only: no item, character or brand table anywhere.
//
// MUSTS (hard, every source):
//   kind      — an item CONFIRMED to be another kind is always dropped (the
//               stricter typeGuardProducts rule); an item whose kind cannot be
//               told stays, ranked after the confirmed ones. A title that says
//               the asked kind's own word is never dropped as "another kind".
//   audience  — BOTH ways: a child asked (kids words, "five-year-old",
//               "5 year old", "4yo", "5T", son / daughter / grandson) drops
//               items plainly for adults (men's / women's with no kids word);
//               an adult asked drops plainly-children's items. Unknown stays,
//               ranked lower.
//   named     — a brand / character / model word said in the request (any
//               word that is not a kind, colour, size, audience, filler,
//               common or known shopping word, and not a typo of one) must be
//               in the title, brand or listing notes.
//   colour    — when a colour is asked, an item whose title states only OTHER
//               colours is dropped; titles that do not say stay, ranked last.
// PREFERENCES (soft, ranking only): size, quantity, material, other words.
// Nothing left after a must: an honest zero naming the missing must. The
// one exception (Nati decision 2, "labelled closest"): when ONLY the named
// word is missing, the items that pass every other must are kept and
// labelled closest ("No Snoopy backpack found. Closest: ..., not Snoopy").
// Kind and audience are never broken for the closest list.
//
// SYMBOL REPORT (Nati decision 3): a symbol request is never a filter. The
// symbol words were already removed from the search words (shopSearch); here
// every result gets symbol_line from its own listing text only ("shows OU" /
// "no symbol listed") — never "kosher" / "not kosher", never from the brand.
import './koshersymbols.js';
import './spokenlines.js';   // test 139 (R7): the one shared table of spoken lines (BAIN_LINES)
import './requestintent.js';
import { parseRequest, colorsOf, colorFit, typeMatches, titleType, scentCarrierType, findTypes, typeInfo, typeNear, productKind, ACCESSORY_KIND } from './producttypes.js';
import { isKnownWord, hearingCommonWords, queryBrand, typoWord, productHasBrand, isOpenRequest, relevanceFloor } from './searchrouter.js';
import { tokenize, normalizeWord } from './attributes.js';
import { isSpecWord, isModelCode, stressedWords, specsOf, rankBySpecs, wordClass, thinRecord, noneExactLine, THIN_UNDER } from './rules148.js';   // test 148: the eight global rules

const RI = () => globalThis.BAIN_REQINTENT;

// Words that never make a named must: fillers, people, ages, symbols, generic describing words.
const NOT_NAMED = new Set(('a an the and or of for with without to in on at from by my our your his her their its this that these those it them ' +
  'i me we you he she they want need like love looking find get buy order show search please some any one ones pair set kind type sort ' +
  'year years yr yrs old yo month months age ages aged boy boys girl girls kid kids child children baby babies toddler toddlers infant infants newborn ' +
  'son sons daughter daughters grandson grandsons granddaughter granddaughters grandkid grandkids grandchild grandchildren nephew niece aunt uncle cousin ' +
  'grandfather grandmother grandpa grandma husband wife dad mom mother father brother sister friend boyfriend girlfriend teacher boss coworker ' +
  'man men woman women mens womens lady ladies male female unisex adult adults teen teens teenager tween youth junior ' +
  'kosher symbol symbols certified certification hechsher heksher ou ok mark label ' +
  'cheap cheapest best good nice cute cool comfy cozy soft sturdy durable premium quality lightweight light heavy big small large little tiny huge ' +
  'new latest popular favorite favourite real genuine original authentic classic basic simple plain fancy pretty beautiful ' +
  'under over about around than less more most dollars dollar bucks price budget size sizes inch inches ' +
  'today tomorrow now fast quick delivery shipping pickup near nearby store stores online').split(/\s+/));
const NUM_WORDS = new Set('one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen twenty'.split(' '));
const DESCRIPTOR = /(?:able|ible|proof|less|ful|ish|ing|ed|est|resistant|free)$/;
let COMMON = null;
function common() { if (!COMMON) { COMMON = new Set(); try { for (const w of hearingCommonWords()) COMMON.add(w); } catch (e) {} } return COMMON; }
function fold(s) { return String(s || '').toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, ' ').trim(); }

function isTypeWord(w) { try { return findTypes(w).some((h) => h.type); } catch (e) { return false; } }
function plainWord(w) {
  // a word the app already knows as shopping vocabulary, or a typo of one (a mishearing must never become a must)
  if (NOT_NAMED.has(w) || NUM_WORDS.has(w)) return true;
  if (isSpecWord(w)) return true;                              // test 148 (Rule 1): volt / watt / 50w / 2tb / xl / "fifty" are specs, never a brand, never a must
  if (/^\d+(?:\.\d+)?$/.test(w)) return true;                 // a bare number (size, count, price)
  if (/^\d+(?:t|yo|y|m|mo|mos|yr|yrs|in|oz|lb|lbs|ml|l|g|kg|gb|tb|mm|cm|ft|pc|pcs|ct|pk|x)$/.test(w)) return true;   // 5t, 4yo, 32oz, 64gb
  if (w.length < 3 && !/\d/.test(w)) return true;
  if (common().has(w)) return true;
  if (DESCRIPTOR.test(w) && w.length > 5) return true;
  if (isKnownWord(w) || isTypeWord(w)) return true;
  const n = normalizeWord(w); if (n && n !== w && (isKnownWord(n) || isTypeWord(n) || common().has(n))) return true;
  try { if (typoWord(w)) return true; } catch (e) {}
  return false;
}

// The named words of a request: phrases of consecutive named tokens
// ("paw patrol", "hello kitty lunchbox"), plus the brand the brand list knows.
export function namedWordsOf(query, kindWords) {
  const raw = String(query || '').toLowerCase().replace(/[’`]/g, "'");
  let toks = tokenize(raw).map((t) => t.replace(/'s$/, '').replace(/[^a-z0-9-]/g, '')).filter(Boolean);
  toks = toks.flatMap((t) => (/^\d+-?(?:year|yr|month)/.test(t) || /-(?:year|yr|month)-?old$/.test(t) ? [] : t.split('-'))).filter(Boolean);
  // a recipient tail ("for my grandfather", "for Sarah", "at Amazon"): its words are people / stores, not musts,
  // unless the tail names a known shopping word (then it is part of the item: "case for galaxy s24")
  let cut = toks.length;
  for (let i = toks.length - 1; i >= 0; i--) {
    if (toks[i] === 'for' || toks[i] === 'at' || toks[i] === 'from') {
      const after = toks.slice(i + 1);
      const tail = after.filter((w) => !NOT_NAMED.has(w));
      const person = /^(my|a|an|the|her|his|our|their|your|me|him|them|us)$/.test(after[0] || '');
      if (!tail.some((w) => isKnownWord(w) || isTypeWord(w)) && (person || (tail.length <= 1 && !tail.some((w) => /\d/.test(w))))) cut = i;
      break;
    }
  }
  let brand = '';
  try { brand = queryBrand(query) || ''; } catch (e) { brand = ''; }
  const brandToks = new Set(fold(brand).split(' ').filter(Boolean));
  const kindToks = new Set(String(kindWords || '').toLowerCase().split(/\s+/).filter(Boolean));
  // test 148 (Rule 2): ONLY a known brand, a model code (RTX 4070, A54, S24) or a word the person STRESSES
  // ("only Makita") must match. Every other unknown word ("zorbly", a character) is a RANKING wish: soft.
  const stressed = new Set();
  for (const sw of stressedWords(raw)) for (const t of sw.split(/\s+/)) { const f = fold(t); if (f && !plainWord(f) ) stressed.add(f); else if (f && brandToks.has(f)) stressed.add(f); }
  const must = [], soft = [];
  let cur = [], curMust = false;
  const flush = () => { if (cur.length) { (curMust ? must : soft).push(cur.join(' ')); cur = []; } };
  const add = (w, m) => { if (cur.length && curMust !== m) flush(); curMust = m; cur.push(w); };
  for (let i = 0; i < cut; i++) {
    const w = toks[i];
    if (brandToks.has(w) && !kindToks.has(w)) { flush(); continue; }   // the brand phrase is added whole below
    if (!plainWord(w) && !kindToks.has(w)) {
      // a model code: letters + digits ("a54", "s24", "xm5"), or a short unknown name right before a 3+ digit number ("rtx 4070")
      const nextNum = /^\d{3,}$/.test(toks[i + 1] || '') && w.length <= 5;
      add(w, isModelCode(w) || stressed.has(w) || nextNum);
      if (nextNum) { add(toks[i + 1], true); i++; }
    } else flush();
  }
  flush();
  if (brand) { const b = fold(brand); must.unshift(b); const k = must.lastIndexOf(b); if (k > 0) must.splice(k, 1); }   // the brand the brand list knows is a named must too
  const phrases = must.filter((p, i, a) => p && a.indexOf(p) === i);
  return { phrases, soft: soft.filter((p) => !phrases.includes(p)), brand, stressed: [...stressed] };
}

// ONE intent object for the request. Every check below reads it.
export function intentOf(query, body) {
  const q = String(query || '');
  const b = body || {};
  let R = {};
  try { R = parseRequest(q) || {}; } catch (e) { R = {}; }
  const aud = RI() ? RI().audienceOf(q) : { child: false, teen: false, men: false, women: false, girl: false, boy: false, age: null };
  const nw = namedWordsOf(q, R.type_words);
  const named = nw.phrases;
  return {
    query: q,
    kind: R.type || null, kind_also: R.type_also || [], kind_words: R.type_words || null, dept: (R.type && (typeInfo(R.type) || {}).dept) || null,
    audience: aud, gender: R.gender || null,
    named, soft: nw.soft || [], stressed: nw.stressed || [], brand: nw.brand || '',
    colors: colorsOf(q), sizes: R.sizes || [],
    department: b.department || null,
    open: (() => { try { return isOpenRequest(q); } catch (e) { return false; } })(),
    recipe: typeof b.recipe === 'string' && b.recipe.trim() ? b.recipe.trim() : null,
    ingredient: b.ingredient === true,
    symbol: b.symbol_report === true || !!(RI() && RI().symbolAsked(String(b.said || q))),
    stores: Array.isArray(b.stores) ? b.stores.slice(0, 8) : [],
    store_locked: b.store_locked === true,
  };
}

// ---------- the per-product checks ----------
const KID_TITLE = /\b(kids?|kid's|children|children's|childrens|child|childs|boys?|boy's|girls?|girl's|baby|babies|baby's|infants?|toddlers?|newborns?|youth|junior|juniors|little\s+(?:boys?|girls?|kids?)|big\s+(?:boys?|girls?|kids?)|preschool|kindergarten|toddler|\d+\s*-\s*\d+\s*(?:t|y|yrs?|years?)\b|\d+t\b|ages?\s*\d+|\d+\s*(?:years?|yrs?)\s*(?:old|\+|and up|&\s*up)|\d+\+\s*(?:years?|yrs?)?)/i;
const ADULT_TITLE = /\b(men|mens|men's|man's|male|gentlemen|women|womens|women's|woman's|ladies|lady's|female|adults?|for him|for her)\b/i;
const BOTH_TITLE = /\b(unisex|family|mommy and me|daddy and me|matching|all ages|kids (?:and|&) adults?|adults? (?:and|&) kids?|youth (?:and|&) adult|adult (?:and|&) youth)\b/i;
function audienceOfTitle(p) {
  const t = String((p && (p.title || p.name)) || '') + ' ' + String((p && p.label && p.label.gender) || '');
  const kid = KID_TITLE.test(t) || /\b(kids|baby|girls|boys)\b/i.test(String((p && p.label && p.label.gender) || ''));
  const adult = ADULT_TITLE.test(t) || /^(men|women)$/i.test(String((p && p.label && p.label.gender) || ''));
  if (BOTH_TITLE.test(t) || (kid && adult)) return 'both';
  return kid ? 'kid' : adult ? 'adult' : 'unknown';
}
function kindOf(p) {
  try { return productKind(p); } catch (e) { return null; }   // test 140: one kind reader (head noun + label check)
}
function saysKindWord(p, I) {
  const t = ' ' + fold(p && (p.title || p.name)) + ' ';
  const words = String(I.kind_words || '').toLowerCase().split(/\s+/).filter((w) => w.length > 2);
  if (!words.length) return false;
  const last = normalizeWord(words[words.length - 1]);
  return t.split(' ').some((w) => w && (normalizeWord(w) === last || (last.length > 3 && w.endsWith(last))));
}
// Test 139 (R5): the title NAMES the asked kind by any of its words in the ONE vocabulary
// (producttypes.js: "headset" is a headphones word, "trainers" a sneakers word, "earphones" an earbuds
// word) — a catalog label that says another kind ("Wireless Headset" labelled video game) is then a
// labelling conflict, never a confirmed other kind. Longest phrase wins, so "Gaming Headset Stand"
// (a gaming accessory) and "Headphone Case" (an audio accessory) stay other kinds.
function titleSaysKind(p, I) {
  try {
    const tt = (titleType(p && p.title) || {}).type;
    return !!tt && typeMatches(I.kind, tt, I.kind_also) === 'yes';
  } catch (e) { return false; }
}
const NONFOOD_AFTER_FOOD = /\b(?:bread|milk|cheese|eggs?|butter|yogurt|cream|rice|oat|oats|honey|coconut|avocado|olive|banana|apple|lemon|chocolate|wine|beer|water|juice|coffee|tea|sugar|flour|meat|chicken|fish)\s+(?:wash|cleanser|conditioner|balm|deodorant|fragrance|perfume|cologne|detergent)\b/;
function kindVerdict(p, I) {
  if (!I.kind) return 'unknown';
  const k = kindOf(p);
  const m = typeMatches(I.kind, k, I.kind_also);
  if (I.kind && ((typeInfo(I.kind) || {}).dept === 'food') && NONFOOD_AFTER_FOOD.test(fold(p && (p.title || p.name)))) return 'no';   // test 147: "Bread Wash Maracuja Shea Oil" is a body product - a food word right before wash/balm/perfume... never makes it food (any title length)
  if (k === ACCESSORY_KIND) return 'no';   // test 140 (rule b): the title says it is a part of the kind (shoe buckles) — never rescued by the kind word
  if (m === 'no' && saysKindWord(p, I)) return 'unknown';   // the title says the asked kind's own word: never dropped as "another kind"
  if (m === 'no' && titleSaysKind(p, I)) return 'unknown';   // test 139 (R5): ...or any of its vocabulary words
  return m;
}
const LN = () => globalThis.BAIN_LINES;
function kindName(t) { const i = typeInfo(t); return (i && i.name) || String(t || ''); }
function textOf(p) {
  const x = p || {};
  return fold([x.title, x.name, x.brand, x.short_name, x.notes, x.description, x.snippet].filter((s) => typeof s === 'string').join(' '));
}
function hasNamed(p, phrase) {
  const text = textOf(p);
  if (!text) return false;
  const toks = ' ' + text + ' ';
  const joined = text.replace(/ /g, '');
  const ws = phrase.split(' ').filter(Boolean);
  if (joined.includes(ws.join(''))) return true;
  return ws.every((w) => toks.includes(' ' + w + ' ') || toks.includes(' ' + w + 's ') || (w.length >= 5 && joined.includes(w)) || (w.endsWith('s') && w.length > 4 && toks.includes(' ' + w.slice(0, -1) + ' ')));
}
function title(p) { return String((p && (p.title || p.name)) || '').slice(0, 80); }
// Test 139 (R4): each named word no listing says as heard, matched by sound to the words the listings
// say. -> { phrases (the named phrases with the matched words), unsure: [{from, to}] (sound match only,
// d > 0 — said out loud) } or null when any named word has no ONE clear match.
function soundNamed(list, named) {
  const H = globalThis.BAIN_HEARING;
  if (!H || !H.nameSoundMatch || !list.length) return null;
  const words = [];
  const seen = new Set();
  for (const p of list) for (const w of textOf(p).split(' ')) if (w && !seen.has(w)) { seen.add(w); if (w.length >= 4 && !/\d/.test(w) && !plainWord(w)) words.push(w); }
  const all = ' ' + list.map(textOf).join(' ') + ' ';
  const unsure = [];
  let changed = false;
  const phrases = [];
  for (const ph of named) {
    const out = [];
    for (const w of ph.split(' ').filter(Boolean)) {
      if (all.includes(' ' + w + ' ') || all.includes(' ' + w + 's ')) { out.push(w); continue; }
      const m = H.nameSoundMatch(w, words);
      if (!m) return null;
      out.push(m.word); changed = true;
      if (m.d > 0) unsure.push({ from: w, to: m.word });
    }
    phrases.push(out.join(' '));
  }
  return changed ? { phrases, unsure } : null;
}
// A word the LISTINGS carry as their brand: the brand field, or the leading word of 2+ titles (test 148, Rule 2).
function brandEvidence(list, phrase) {
  const ws = String(phrase || '').split(' ').filter(Boolean);
  if (!ws.length) return false;
  let lead = 0;
  for (const p of list || []) {
    const b = ' ' + fold(p && p.brand) + ' ';
    if (b.trim() && ws.every((w) => b.includes(' ' + w + ' '))) return true;
    const t = fold(p && (p.title || p.name));
    if (t && (t + ' ').startsWith(ws.join(' ') + ' ') && ++lead >= 2) return true;
  }
  return false;
}
// relaxing only helps when the strict passes dropped something (else nothing to give back)
function base148(before, list) { return list.length > 0; }
function capWords(s) { return String(s || '').replace(/\b[a-z]/g, (c) => c.toUpperCase()); }

// The words to say for the request in an honest line ("Snoopy backpack").
export function sayWhat(I) {
  const named = I.named.map(capWords).join(' ');
  const kind = String(I.kind_words || '').trim();
  const colors = (I.colors || []).filter((c) => c !== 'multicolor').join(' ') || ((I.colors || []).includes('multicolor') ? 'colorful' : '');
  const s = kind ? [colors, named, kind].filter(Boolean).join(' ').trim() : '';
  return s || String(I.query || '').trim().slice(0, 60);
}

// The honest lines.
export function closestSay(I, n, allKids) {
  const miss = I.named.map(capWords).join(' ');
  const kind = String(I.kind_words || '').trim();
  const what = kind ? (n === 1 ? kind : kind.replace(/s?$/, 's')) : (n === 1 ? 'item' : 'items');
  return 'No ' + sayWhat(I) + ' found. Closest: ' + n + ' ' + (I.audience.child && allKids ? 'kids\' ' : '') + what + ', not ' + miss + '.';
}
export function mustZeroSay(I, why) {
  const what = sayWhat(I);
  const reason = why === 'kind' ? 'The ones I found were a different kind of item.'
    : why === 'audience' ? (I.audience.child ? 'The ones I found were for adults, not children.' : 'The ones I found were for children.')
    : why === 'color' ? 'The ones I found were other colors.'
    : why === 'named' ? 'None of them said ' + I.named.map(capWords).join(' ') + '.'
    : '';
  return 'I didn\'t find ' + what + (I.audience.child && why !== 'audience' ? ' for a child' : '') + '. ' + (reason ? reason + ' ' : '') + 'Say it another way, or name a store.';
}

// ---------- the one must-match pass ----------
// j = the answer (mutated and returned), I = intentOf(original request),
// opts.audienceConflict = _worker.js audienceConflict (adult-asked check, injected: no circular import).
export function applyMusts(j, I, opts) {
  const o = opts || {};
  try {
    if (!j || !Array.isArray(j.products) || !I) return j;
    if (j.multi) return j;   // a list: each item already passed its own finalize
    const before = j.products.slice();
    if (!before.length) return j;
    const log = { q: String(I.query).slice(0, 60), dropped: {} };
    const drop = (why, p) => { (log.dropped[why] = log.dropped[why] || []).push(title(p)); };
    let list = before;
    let lastWhy = null;

    // junk floor on catalog label answers too (the older guard skipped them): rows the floor
    // calls junk go; the label order is kept; never emptied by the floor alone (labels passed their own gates)
    if (list[0] && list[0].label && !I.open && !I.recipe) {
      try {
        const f = relevanceFloor(list, I.query);
        if (f && f.applied && f.dropped.length && f.kept.length) {
          const keep = new Set(f.kept);
          list = list.filter((p) => { if (keep.has(p)) return true; drop('floor', p); return false; });
        }
      } catch (e) {}
    }

    // kind: confirmed other kind always out; unknown after confirmed
    let kindClosest = null;
    if (I.kind && !I.ingredient) {
      const yes = [], unk = [], no = [];
      for (const p of list) { const v = kindVerdict(p, I); (v === 'yes' ? yes : v === 'no' ? no : unk).push(p); }
      // Test 139 (R5): nothing of the asked kind is left, but some items are its NEAR kind (direct
      // parent / child in the same family, producttypes.typeNear: headphones for "earbuds") — they are
      // kept LABELLED as the closest kind ("No earbuds found. Closest kind: 3 headphones."), never
      // passed off as the asked kind. Any other kind is still dropped; audience / colour / named musts still apply.
      const near = (!yes.length && !unk.length) ? no.filter((p) => typeNear(I.kind, kindOf(p))) : [];
      if (near.length) {
        const counts = {};
        near.forEach((p) => { const k = kindOf(p); counts[k] = (counts[k] || 0) + 1; });
        const top = Object.keys(counts).sort((a, b) => counts[b] - counts[a] || (a < b ? -1 : 1))[0];
        kindClosest = { asked: String(I.kind_words || kindName(I.kind)).trim(), kind: kindName(top) };
        no.filter((p) => !near.includes(p)).forEach((p) => drop('kind', p));
        list = near.map((p) => Object.assign({}, p, { closest_kind: kindName(kindOf(p)) }));
      } else {
        if (no.length) { no.forEach((p) => drop('kind', p)); lastWhy = 'kind'; }
        list = yes.concat(unk);
      }
    }

    // audience, both ways
    const A = I.audience || {};
    if (A.child) {
      const kid = [], unk = [], soft = [];
      for (const p of list) {
        const a = audienceOfTitle(p);
        if (a === 'adult') { drop('audience', p); continue; }
        const t = String((p && p.title) || '');
        const wrongGender = (A.girl && !A.boy && /\b(boys?|boy's)\b/i.test(t) && !/\b(girls?|girl's|unisex|kids?)\b/i.test(t)) || (A.boy && !A.girl && /\b(girls?|girl's)\b/i.test(t) && !/\b(boys?|boy's|unisex|kids?)\b/i.test(t));
        (wrongGender ? soft : (a === 'kid' || a === 'both') ? kid : unk).push(p);
      }
      if (log.dropped.audience) lastWhy = 'audience';
      list = kid.concat(unk, soft);
    } else if (typeof o.audienceConflict === 'function' && (A.men || A.women)) {
      const kept = [];
      for (const p of list) { if (o.audienceConflict(p && p.title, I.query) >= 2) { drop('audience', p); continue; } kept.push(p); }
      if (log.dropped.audience) lastWhy = 'audience';
      list = kept;
    }

    // ---- colour + named words (test 148: Rules 1, 2, 3) ----
    // MUSTS (hard): a known brand, a model code, a stressed word — plus a word the LISTINGS themselves carry as
    // their brand (the brand field, or the first word of 2+ titles): that is how an unlisted brand ("Makita",
    // "Ryobi") is known without a table. Every other unknown word is a RANKING wish (soft), never a drop.
    // RELAX (Rule 3): when a strict pass leaves under THIN_UNDER, loosen in order: unknown words and units
    // (already rank-only) -> colour -> brand LAST (never a stressed one); kind and audience are never loosened.
    const musts = (I.named || []).slice();
    let softs = [];
    for (const ph of I.soft || []) { if (brandEvidence(before, ph)) musts.push(ph); else softs.push(ph); }
    // Test 139 (R4) kept: an unknown word no listing says AS HEARD is matched by sound to the words the listings say
    let softHeard = null;
    { const unheard = softs.filter((ph) => !before.some((p) => hasNamed(p, ph)));
      if (unheard.length) { const sm = soundNamed(before, unheard); if (sm) { softHeard = sm; softs = softs.map((ph) => { const i = unheard.indexOf(ph); return i >= 0 ? sm.phrases[i] : ph; }); } } }
    const stressedSet = new Set((I.stressed || []).map(fold));
    const hasStress = musts.some((ph) => ph.split(' ').some((w) => stressedSet.has(w)));
    const colorsAsked = !!(I.colors && I.colors.length && !j.multi);
    const stage = (relaxColor, relaxNamed) => {
      const dropped = {};
      const dr = (why, p) => (dropped[why] = dropped[why] || []).push(title(p));
      let l = list.slice();
      if (colorsAsked) {
        const ex = [], near = [], unk = [], no = [];
        for (const p of l) { const f = colorFit(I.colors, p && (p.title || p.name)); if (f === 'no') { if (relaxColor) no.push(p); else dr('color', p); continue; } (f === 'exact' ? ex : f === 'near' ? near : unk).push(p); }
        l = ex.concat(near, unk, no);
      }
      const st = { list: l, dropped, closest: false, heardAs: null, missing: [] };
      if (!l.length || !musts.length) return st;
      let hit = l.filter((p) => musts.every((ph) => hasNamed(p, ph)));
      // Test 139 (R4): a name no listing says AS HEARD is matched by sound (hearing.js nameSoundMatch)
      if (!hit.length) {
        const sm = soundNamed(l, musts);
        if (sm) { const h2 = l.filter((p) => sm.phrases.every((ph) => hasNamed(p, ph))); if (h2.length) { hit = h2; st.heardAs = sm; } }
      }
      if (hit.length) {
        const rest = l.filter((p) => !hit.includes(p));
        if (relaxNamed) st.list = hit.concat(rest); else { rest.forEach((p) => dr('named', p)); st.list = hit; }
      } else {
        st.closest = true; st.missing = musts.map(capWords);
      }
      st.hit = hit.length;
      return st;
    };
    let st = stage(false, false);
    const relaxedSteps = [];
    if (st.list.length < THIN_UNDER && base148(before, list)) {
      if (colorsAsked) { const s2 = stage(true, false); if (s2.list.length > st.list.length) { st = s2; relaxedSteps.push('colour'); } }
      if (st.list.length < THIN_UNDER && musts.length && !hasStress && st.hit > 0) { const s3 = stage(relaxedSteps.includes('colour'), true); if (s3.list.length > st.list.length) { st = s3; relaxedSteps.push('brand'); } }
    }
    for (const why of Object.keys(st.dropped)) for (const t of st.dropped[why]) drop(why, { title: t });
    if (st.dropped.color) lastWhy = 'color';
    list = st.list;

    // honest zero after a must (kind / audience / colour) — never the junk
    if (!list.length) {
      j.products = [];
      j.total = 0;
      j.must_missing = lastWhy || 'kind';
      if (!j.partial) { j.nothing_found = true; j.say = mustZeroSay(I, j.must_missing); }
      logIt(log, 0);
      return j;
    }

    const heardAs = st.heardAs;
    if (musts.length && st.hit > 0 && !relaxedSteps.includes('brand')) {
      if (heardAs && heardAs.unsure.length) {
        const said = heardAs.unsure.map((u) => capWords(u.from)).join(' '), got = heardAs.unsure.map((u) => capWords(u.to)).join(' ');
        j.named_heard = { heard: heardAs.unsure.map((u) => u.from), matched: heardAs.unsure.map((u) => u.to) };
        list = list.map((p) => Object.assign({}, p, { named_closest: got }));
        if (!j.partial || !j.say) j.say = LN().line('named_heard_as', { heard: said, name: got });
      }
    } else if (musts.length && st.closest) {
      list = list.map((p) => Object.assign({}, p, { closest_missing: musts.map(capWords).join(' ') }));
      j.closest = { missing: musts.map(capWords), what: sayWhat(I) };
      if (!j.partial || !j.say) j.say = closestSay(I, list.length, list.every((p) => { const a = audienceOfTitle(p); return a === 'kid' || a === 'both'; }));
    }

    if (softHeard && softHeard.unsure.length && list.some((p) => softs.every((ph) => hasNamed(p, ph)))) {
      const said = softHeard.unsure.map((u) => capWords(u.from)).join(' '), got = softHeard.unsure.map((u) => capWords(u.to)).join(' ');
      j.named_heard = { heard: softHeard.unsure.map((u) => u.from), matched: softHeard.unsure.map((u) => u.to) };
      list = list.map((p) => Object.assign({}, p, { named_closest: got }));
      if (!j.partial || !j.say) j.say = LN().line('named_heard_as', { heard: said, name: got });
    }
    // Rule 2 / Rule 1: the unknown words and the asked specs only RANK (listings that say them first); nothing drops.
    const saysSoft = (p) => softs.every((ph) => hasNamed(p, ph));
    const exactOf = (p) => musts.every((ph) => hasNamed(p, ph)) && saysSoft(p) && !(colorsAsked && colorFit(I.colors, p && (p.title || p.name)) === 'no');
    if (softs.length) { const ex = list.filter(saysSoft), rest = list.filter((p) => !saysSoft(p)); list = ex.concat(rest); }
    try { list = rankBySpecs(list, I.query); } catch (e) {}
    // Rule 3: the honest line when the list is not exactly what was said
    const exactN = list.filter(exactOf).length;
    const loosened = relaxedSteps.length > 0 || (softs.length > 0 && exactN < THIN_UNDER);
    if (loosened && !(musts.length && st.closest)) {
      const missingWords = softs.filter((ph) => !list.some((p) => hasNamed(p, ph))).map(capWords);
      const what = [colorsAsked ? (I.colors || []).filter((c) => c !== 'multicolor').join(' ') : '', musts.map(capWords).join(' '), softs.map(capWords).join(' '), String(I.kind_words || '').trim()].filter(Boolean).join(' ').trim() || sayWhat(I);
      const line = exactN === 0 ? noneExactLine(what) : 'Only ' + exactN + ' said exactly ' + what + ', then the closest.';
      j.closest = { missing: missingWords.length ? missingWords : [what], what: sayWhat(I), relaxed: relaxedSteps.slice(), exact: exactN };
      if (!j.named_heard && (!j.partial || !j.say)) j.say = line;
      j.relax148 = { steps: relaxedSteps.slice(), exact: exactN, softs: softs.slice(), musts: musts.slice() };
    }
    if (list.length < THIN_UNDER) {
      const words = {};
      for (const w of [].concat(musts, softs, I.colors || [], (specsOf(I.query) || []).map((x) => x.text))) for (const t of String(w).split(' ')) if (t) words[t] = wordClass(t, { brands: I.brand ? [fold(I.brand)] : [] });
      j.thin148 = thinRecord(I.query, list.length, { dropped: log.dropped, relaxed: relaxedSteps, words });
    }

    // Test 139 (R5): the closest kind, labelled (after the other musts — they still apply to it)
    if (kindClosest && list.length) {
      j.kind_closest = kindClosest;
      const line = LN().line('kind_closest', { asked: kindClosest.asked, n: list.length, kind: kindClosest.kind });
      if (!j.say || !(j.closest || j.named_heard)) j.say = line; else j.say = line + ' ' + j.say;
    }

    // symbol report: every result gets its listing's own symbol line
    if (I.symbol && RI()) {
      list = list.map((p) => Object.assign({}, p, { symbol_line: RI().symbolLine(p) }));
      j.symbol_report = true;
    }

    const removed = before.length - list.length;
    if (removed > 0 && typeof j.total === 'number') j.total = Math.max(list.length, j.total - removed);
    j.products = list;
    j.must_dropped = (j.must_dropped || 0) + Math.max(0, removed);
    if (removed > 0) logIt(log, list.length);
  } catch (e) {}
  return j;
}
function logIt(log, kept) {
  try { const d = {}; for (const k of Object.keys(log.dropped)) d[k] = { n: log.dropped[k].length, sample: log.dropped[k].slice(0, 2) }; console.log(JSON.stringify({ must_match: { q: log.q, kept, dropped: d } })); } catch (e) {}
}

// Widening keeps every must (Rule 3): a widened variant must still say every
// named word and the kind word; a variant that lost one is dropped, and when
// none keeps them all the named words + the kind word become the one variant
// ("snoopy backpack", never "snoopy" alone or "backpack" alone). Colour and
// audience are judged on the results (finalize reads the ORIGINAL request).
export function keepMustsInVariants(variants, I, original) {
  const AGE_LEFT = /\b(?:\d{1,2}|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve)?\s*(?:years?|yrs?|months?)\s*old\b|\b(?:year|years|old)\b/gi;
  const list = (Array.isArray(variants) ? variants : []).map((v) => String(v || '').replace(AGE_LEFT, ' ').replace(/\s+/g, ' ').trim()).filter((v, i, a) => v && a.indexOf(v) === i && fold(v) !== fold(original));
  if (!I || (!I.named.length && !I.kind_words)) return list;
  const has = (v, w) => (' ' + fold(v) + ' ').includes(' ' + fold(w) + ' ') || fold(v).replace(/ /g, '').includes(fold(w).replace(/ /g, ''));
  const kindLast = String(I.kind_words || '').trim().split(/\s+/).pop() || '';
  const ok = list.filter((v) => I.named.every((n) => has(v, n)) && (!kindLast || has(v, kindLast) || has(v, normalizeWord(kindLast))));
  const core = [I.named.join(' '), String(I.kind_words || '').trim()].filter(Boolean).join(' ').trim();
  if (I.named.length && core && fold(core) !== fold(original) && !ok.some((v) => fold(v) === fold(core))) ok.push(core);
  return ok;
}
