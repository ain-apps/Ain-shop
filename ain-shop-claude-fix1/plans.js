// AIN Shop — shared plan table: per-country store lists, partner-store
// routing, the category vocabulary, and the affiliate-tagging hook.
// Data + pure functions. This module owns the SHAPE; the feed-loader agent
// owns the CONTENTS (which partners/feeds are loaded). Pure ES module:
// no network, no Worker env. Only import is the attribute normalizer
// (tokenize / normalizeWord) — never searchcore (no cycle).
import { normalizeWord, tokenize } from './attributes.js';

// ---- Category vocabulary (B.3) ----
// Each node: id, names (synonyms of the category name, shared with the
// query side), parent (a broader node), keywords (words that imply the
// node when they appear in a title, e.g. "runner" -> shoes).
// The seed below covers the query concepts and the known junk categories.
// It is EXTENDED at runtime by buildCategoryVocabulary(), which derives
// nodes from the feed data itself (distinct productType / category values)
// — the vocabulary is data-driven, not a hand-written per-item list.
export const CATEGORY_VOCABULARY = [
  { id: 'shoes', names: ['shoe', 'shoes', 'sneaker', 'sneakers', 'trainer', 'trainers', 'footwear'], parent: 'clothing', keywords: ['runner', 'runners', 'sneaker', 'sneakers', 'trainer', 'trainers', 'footwear', 'athletic'] },
  { id: 'boots', names: ['boot', 'boots'], parent: 'shoes', keywords: [] },
  { id: 'socks', names: ['sock', 'socks', 'hosiery'], parent: 'clothing', keywords: ['hosiery'] },
  { id: 'bras', names: ['bra', 'bras', 'brassiere', 'brassieres', 'bralette', 'bralettes'], parent: 'underwear', keywords: [] },
  { id: 'underwear', names: ['underwear', 'panties', 'panty', 'briefs', 'boxers', 'underpants', 'lingerie'], parent: 'clothing', keywords: [] },
  { id: 'sleepwear', names: ['sleepwear', 'pajamas', 'pyjamas', 'nightwear'], parent: 'clothing', keywords: [] },
  { id: 'tshirts', names: ['tshirt', 't-shirt', 'tee shirt', 'tee', 't shirt'], parent: 'clothing', keywords: [] },
  { id: 'clothing', names: ['clothing', 'apparel'], parent: null, keywords: [] },
  { id: 'baby', names: ['baby', 'babies', 'infant', 'infants'], parent: null, keywords: [] },
  { id: 'baby-feeding', names: ['baby feeding', 'feeding', 'baby food'], parent: 'baby', keywords: ['breastfeeding', 'nursing', 'infant', 'newborn'] },
  { id: 'baby-bottles', names: ['baby bottle', 'baby bottles'], parent: 'baby-feeding', keywords: ['breastfeeding', 'nursing', 'infant', 'newborn', 'formula'] },
  { id: 'baby-bottle-parts', names: ['baby bottle nipple', 'baby bottle nipples', 'replacement nipple', 'nipple', 'nipples'], parent: 'baby-feeding', keywords: [] },
  { id: 'baby-bottle-accessories', names: ['bottle accessories', 'baby bottle accessories', 'bottle accessory'], parent: 'baby-feeding', keywords: [] },
  { id: 'baby-bottle-sets', names: ['baby bottle set', 'baby bottle sets', 'newborn starter set'], parent: 'baby-bottles', keywords: [] },
  { id: 'baby-soothers', names: ['baby soother', 'baby soothers', 'teether', 'teethers', 'pacifier', 'pacifiers'], parent: 'baby', keywords: [] },
  { id: 'toddler-tumbler', names: ['toddler tumbler', 'toddler tumblers', 'tumbler', 'tumblers', 'sippy cup', 'sippy cups'], parent: 'baby-feeding', keywords: [] },
  { id: 'drywall', names: ['drywall', 'sheetrock', 'plasterboard', 'gypsum', 'gypsum board', 'drywall panel', 'drywall panels'], parent: 'building-materials', keywords: ['sheetrock', 'gypsum'] },
  { id: 'drywall-screws', names: ['drywall screw', 'drywall screws'], parent: 'screws', keywords: [] },
  { id: 'screws', names: ['screw', 'screws'], parent: 'tools', keywords: [] },
  { id: 'drills', names: ['drill', 'drills', 'drill driver', 'screwgun', 'screwdriver', 'screwdrivers'], parent: 'tools', keywords: [] },
  { id: 'tools', names: ['tool', 'tools', 'tool accessories'], parent: null, keywords: [] },
  { id: 'building-materials', names: ['building material', 'building materials', 'lumber'], parent: null, keywords: [] },
  { id: 'cookware', names: ['cookware', 'fry pan', 'frypan', 'fry pans', 'frying pan', 'saucepan', 'pot', 'pots', 'pan', 'pans'], parent: 'kitchen', keywords: [] },
  { id: 'kitchen', names: ['kitchen', 'kitchen accessories'], parent: 'home', keywords: [] },
  { id: 'music', names: ['music', 'cd', 'cds', 'album', 'albums', 'vinyl'], parent: 'entertainment', keywords: [] },
  { id: 'entertainment', names: ['entertainment'], parent: null, keywords: [] },
  { id: 'storage', names: ['storage', 'organizer', 'organizers', 'drawer divider', 'drawer dividers'], parent: 'home', keywords: [] },
  { id: 'home', names: ['home', 'household'], parent: null, keywords: [] },
  { id: 'electronics', names: ['electronics', 'electronic'], parent: null, keywords: [] },
  { id: '3d-printers', names: ['3d printer', '3d printers'], parent: 'electronics', keywords: [] },
  { id: 'appliances', names: ['appliance', 'appliances', 'refrigerator', 'refrigerators', 'microwave', 'microwaves', 'dishwasher', 'dishwashers', 'dryer', 'dryers', 'range', 'ranges'], parent: 'home', keywords: [] },
  { id: 'televisions', names: ['television', 'televisions', 'tv', 'tvs'], parent: 'electronics', keywords: [] },
  { id: 'headphones', names: ['headphone', 'headphones', 'earphone', 'earphones'], parent: 'electronics', keywords: [] },
  { id: 'lamps', names: ['lamp', 'lamps', 'lighting', 'light'], parent: 'home', keywords: [] },
  { id: 'ceiling-lights', names: ['ceiling light', 'ceiling lights', 'pendant', 'pendants', 'chandelier', 'chandeliers'], parent: 'lamps', keywords: [] },
  { id: 'phone-cases', names: ['phone case', 'phone cases', 'case', 'cases'], parent: 'electronics', keywords: [] },
  { id: 'furniture', names: ['furniture', 'chair', 'chairs', 'table', 'tables', 'bed', 'beds', 'sofa', 'sofas', 'couch', 'couches', 'desk', 'desks'], parent: 'home', keywords: [] },
  // Bedding is its own product class, a cousin of furniture under home
  // (build 122): "bed linens" is bedding — the head is linens — while a
  // bed frame is furniture. Without this node the modifier "bed"
  // resolved the whole query to furniture and a king platform bed
  // frame tied/topped real linens. Names are the category's own words,
  // exactly like shoes/bras above; the ranking rule stays general.
  { id: 'bedding', names: ['bedding', 'linens', 'linen', 'bed linens', 'bed linen', 'sheets', 'sheet', 'bed sheets', 'bed sheet', 'sheet set', 'duvet', 'duvets', 'comforter', 'comforters', 'pillowcase', 'pillowcases', 'bedspread', 'bedspreads', 'quilt', 'quilts'], parent: 'home', keywords: ['bedding'] },
  { id: 'toys', names: ['toy', 'toys', 'toys & games'], parent: null, keywords: [] },
  // Video games are their own product class, NOT toys: "video game"
  // used to resolve to the toys node because 'games' was listed as a
  // toys name, so a plush toy (category Toys & Games, head noun "toy")
  // outranked real games and real games were dropped as contradictions.
  // Console words are keywords, not names: a title saying "Nintendo"
  // or "Xbox" is a game, an adapter/controller/plush saying the same
  // word is not — the category decides that (Software > Video Game
  // Software is the node; Toys & Games contradicts it; console
  // accessories resolve to no node and fall on title alone).
  { id: 'video-games', names: ['video game', 'video games', 'video game software'], parent: null, keywords: ['xbox', 'playstation', 'nintendo', 'switch', 'ps5', 'ps4'] },
  { id: 'food', names: ['food', 'candy', 'snacks'], parent: null, keywords: [] },
  { id: 'cleaning', names: ['cleaning', 'cleaner', 'cleaners'], parent: 'home', keywords: [] },
];

export function vocabularyMap(vocab) {
  const map = new Map();
  for (const n of vocab || CATEGORY_VOCABULARY) map.set(n.id, n);
  return map;
}

function normPhrase(s) {
  return tokenize(s).map(normalizeWord).join(' ');
}

// Per-vocabulary caches: normalised node names (computed once) and
// resolved category strings (feeds repeat the same few hundred category
// strings across tens of thousands of rows — resolving each from scratch
// is what makes a 20k-row feed scan take seconds).
const VOCAB_CACHE = new WeakMap();
function vocabCache(vocab) {
  let c = VOCAB_CACHE.get(vocab);
  if (!c) {
    c = { normNames: new Map(), resolveCache: new Map() };
    for (const n of vocab) c.normNames.set(n.id, (n.names || []).map(normPhrase));
    VOCAB_CACHE.set(vocab, c);
  }
  return c;
}

function nodeNamesNorm(node, vocab) {
  const c = vocab ? vocabCache(vocab) : null;
  if (c && c.normNames.has(node.id)) return c.normNames.get(node.id);
  return (node.names || []).map(normPhrase);
}

// Is `phrase` (already normalised) one of the node's names?
function nodeMatchesPhrase(node, phrase, vocab) {
  return nodeNamesNorm(node, vocab).includes(phrase);
}

// Ancestor chain of a node id (guards against cycles).
export function ancestorsOf(nodeId, vocab) {
  const map = vocabularyMap(vocab);
  const out = [];
  const seen = new Set([nodeId]);
  let cur = map.get(nodeId);
  while (cur && cur.parent && !seen.has(cur.parent)) {
    seen.add(cur.parent);
    out.push(cur.parent);
    cur = map.get(cur.parent);
  }
  return out;
}

export function nodesRelated(aId, bId, vocab) {
  if (!aId || !bId) return false;
  if (aId === bId) return true;
  return ancestorsOf(aId, vocab).includes(bId) || ancestorsOf(bId, vocab).includes(aId);
}

// ---- Title matching against node NAMES (not just keywords) ----
// General bug fix: title matching consulted only node `keywords`, so a
// title named by a node synonym that lives in `names` ("plasterboard",
// "bralette", "gypsum") scored 0. Names must count wherever keywords
// count. Two forms, kept separate because the verdict uses them
// differently:
// - titleHasAnyNodeName: the title contains ANY name of the query node
//   (including the query head word itself) — the title IS the product,
//   so it counts as a head hit.
// - titleHasNodeName(title, node, excludeWords): the title contains a
//   node name that brings a word the query did NOT already contain
//   ("bralette" for query "bras", "plasterboard" for "half inch
//   drywall") — the same role as a keyword hit. A name whose every token
//   is already a query word ("baby bottle" for "baby bottles") adds
//   nothing here, so a plain title-only bottle stays below the bar.
export function titleHasAnyNodeName(titleText, queryNode) {
  if (!queryNode || !queryNode.names || !queryNode.names.length) return false;
  const toks = new Set(tokenize(titleText).map(normalizeWord));
  const titleNorm = ' ' + tokenize(titleText).map(normalizeWord).join(' ') + ' ';
  for (const name of queryNode.names) {
    const nn = normPhrase(name);
    if (!nn) continue;
    if (nn.includes(' ')) { if (titleNorm.includes(' ' + nn + ' ')) return true; }
    else if (toks.has(nn)) return true;
  }
  return false;
}

export function titleHasNodeName(titleText, queryNode, excludeWords) {
  if (!queryNode || !queryNode.names || !queryNode.names.length) return false;
  const exclude = new Set((excludeWords || []).map((w) => normalizeWord(w)));
  const toks = new Set(tokenize(titleText).map(normalizeWord));
  const titleNorm = ' ' + tokenize(titleText).map(normalizeWord).join(' ') + ' ';
  for (const name of queryNode.names) {
    const nn = normPhrase(name);
    if (!nn) continue;
    const nameToks = nn.split(' ');
    if (nameToks.every((t) => exclude.has(t))) continue;
    if (nameToks.length > 1) { if (titleNorm.includes(' ' + nn + ' ')) return true; }
    else if (toks.has(nn)) return true;
  }
  return false;
}

// Every vocabulary token of a node: all tokens of its names and keywords.
// Used by the Tier 2 head-noun check: the title's head noun confirms the
// product when it is one of these tokens (or the query head itself).
export function nodeVocabTokens(queryNode) {
  const out = new Set();
  if (!queryNode) return out;
  for (const name of queryNode.names || []) for (const t of normPhrase(name).split(' ')) if (t) out.add(t);
  for (const kw of queryNode.keywords || []) for (const t of normPhrase(kw).split(' ')) if (t) out.add(t);
  return out;
}

// Resolve a candidate category string to a node. The category string may
// be a ">" path ("Cookware > Fry Pans") or a single label ("Bras").
// Deepest segment wins; segments are tried last-to-first.
export function resolveCategoryNode(categoryText, vocab) {
  const list = vocab || CATEGORY_VOCABULARY;
  if (!categoryText) return null;
  const cache = vocabCache(list);
  const key = String(categoryText);
  if (cache.resolveCache.has(key)) return cache.resolveCache.get(key);
  const found = resolveCategoryNodeDetail(key, list).node;
  cache.resolveCache.set(key, found);
  return found;
}

// Same resolution, plus whether the resolving segment is a COMBINED
// category: one level listing several product types ("Hats, Socks &
// Mitts", "Shoes, Hats", "Shoes / Gloves"). A combined level resolves
// to one of its types but lists others too, so the category alone is
// not evidence for that node (see the verdict: it counts only when the
// title head confirms it).
//
// The rule is separator-general, never a list of category names:
// hierarchy is split ONLY on '>' and '\'. Every other separator —
// ',', ';', '/', '&', and the word 'and' — joins a LIST of types
// within one level, whatever character joins it. A level is NOT
// combined when every listed part resolves to the same node ("Toys &
// Games" is one department, "Shoes, Footwear" is one kind) or to a
// broader/narrower kind of the resolved node ("Clothing / Shoes" is
// one hierarchy path, not two types — the parts sit on one
// ancestor/descendant chain). '/' is ambiguous in feeds — hierarchy
// in "Clothing / Shoes", a list in "Shoes / Gloves" — and that
// ancestor/descendant test is what tells the two apart: different,
// unrelated product nodes mean a list; same node or one chain means
// a path. A listed part that resolves to NO node at all ("Hats",
// "Gloves" — no hats/gloves node in the vocabulary) still counts as
// a different listed type, exactly as the old '&' rule treated it:
// the level lists something the vocabulary cannot name, so it cannot
// be evidence for the one type it can name.
export function resolveCategoryNodeDetail(categoryText, vocab) {
  const list = vocab || CATEGORY_VOCABULARY;
  if (!categoryText) return { node: null, combined: false };
  // Hierarchy levels: '>' and '\' only.
  const levels = String(categoryText).split(/[>\\]/).map((s) => s.trim()).filter(Boolean);
  for (let i = levels.length - 1; i >= 0; i--) {
    const level = levels[i];
    // List separators inside one level: ',', ';', '/', '&', 'and'.
    const parts = level.split(/[,;/&]/).flatMap((p) => p.split(/\s+and\s+/i)).map((p) => p.trim()).filter(Boolean);
    if (!parts.length) continue;
    // Resolve every part to its node (null when the part names no node).
    const resolved = parts.map((part) => {
      const phrase = normPhrase(part);
      if (!phrase) return null;
      for (const node of list) if (nodeMatchesPhrase(node, phrase, list)) return node;
      return null;
    });
    if (!resolved.some(Boolean)) continue; // nothing in this level resolves; try an earlier level
    // Most specific node in this level: a node that is not an ancestor
    // of any other resolved node here (the deepest kind listed). Among
    // equally specific nodes, a product node is preferred over a
    // parts/accessories node — the same structural rule categoryScoreFor
    // uses (a part node never rescues a product) — then the first listed.
    const isPartNode = (n) => /-parts?|-accessories?/.test(n.id);
    let best = null;
    for (const node of resolved) {
      if (!node) continue;
      if (resolved.some((other) => other && other !== node && ancestorsOf(other.id, list).includes(node.id))) continue;
      if (!best) { best = node; continue; }
      if (isPartNode(best) && !isPartNode(node)) best = node;
    }
    const node = best || resolved.find(Boolean);
    // Combined iff this level lists something that is NOT the same
    // product or a broader/narrower kind of it: a part resolving to an
    // unrelated node, or a part resolving to no node at all.
    const combined = parts.length >= 2 && resolved.some((other) => !other || !nodesRelated(other.id, node.id, list));
    return { node, combined };
  }
  return { node: null, combined: false };
}

// Resolve the query's head concept to a category node (build 122,
// head-noun identity): a node name counts only when it is anchored on
// the query HEAD — the name contains the head word ("linens" in "bed
// linens", "shoe" in "running shoes", "baby bottle" in "baby bottle
// 8oz") — or when the name covers EVERY content word, which is the
// word-order-tolerant form ("bottle baby", "screw drywall" still name
// the whole product, just said backwards). Longest anchored name wins
// ("baby bottle" beats "bottle").
//
// A MODIFIER word alone never resolves the node. The old fallback tried
// every content word, so "bed linens" resolved to furniture through
// the modifier "bed", a bed frame took the +50 category points, and
// furniture topped bedding. Same shape everywhere: "shoe rack" is not
// shoes, "phone case" is not phones, "dog food" is not dogs. When the
// head names no known node, the answer is null and title evidence
// decides — never the modifier's category.
export function resolveQueryNode(queryAttrs, vocab) {
  const list = vocab || CATEGORY_VOCABULARY;
  const q = queryAttrs || {};
  const words = (q.contentWords || []).map((w) => normalizeWord(w)).filter(Boolean);
  if (!words.length) return null;
  const head = q.head ? normalizeWord(q.head) : words[words.length - 1];
  const wordSet = new Set(words);
  let best = null; let bestLen = 0; let bestAnchored = false;
  for (const node of list) {
    for (const name of nodeNamesNorm(node, list)) {
      const toks = name.split(' ').filter(Boolean);
      if (!toks.length || !toks.every((t) => wordSet.has(t))) continue;
      const anchored = toks.includes(head);
      const coversAll = toks.length === wordSet.size;
      if (!anchored && !coversAll) continue; // modifier-only name: not this product
      if (toks.length > bestLen || (toks.length === bestLen && anchored && !bestAnchored)) {
        best = node; bestLen = toks.length; bestAnchored = anchored;
      }
    }
  }
  return best;
}

// Category evidence for the verdict.
// +50 when the candidate's category IS the queried thing or a NARROWER
// kind of it (same node, or a descendant of the query node).
// An ANCESTOR category ("Baby", "Tools", "Feeding") is weak evidence on
// its own — a bathtub seat, a bowl, and a string trimmer all sit under
// "Baby"/"Tools" — so it only counts (+50) when the TITLE confirms it
// with the head token (title says "bottle"/"screw"). Without the title
// confirmation an ancestor is 0 evidence (Tier 2 title rules apply).
// A COUSIN category (shares an ancestor with the query node — e.g.
// ThirdLove files 47 of its 118 real bras under "Sleepwear", a cousin
// of "Bras" under "clothing") counts +50 ONLY when the title head
// confirms it; without the title head it contradicts (-50), exactly
// like a sibling. A node on a different branch always contradicts (-50).
// No node on either side: 0.
// (Design B.1.2 step 1 as written gives +50 for any ancestor and -50
// for any other node at the same level; measured against the saved feeds
// the ancestor leg admits bathtub seats, bowls, trimmers and T-shirts
// as "baby bottles"/"drywall screws", and the flat -50 drops 47 real
// bras the store itself files as Sleepwear — so both legs are tightened
// to title-confirmed here. See the build report.)
export function categoryScoreFor(queryNode, candidateNode, vocab, headOk) {
  if (!queryNode || !candidateNode) return 0;
  if (queryNode.id === candidateNode.id) return 50;
  if (ancestorsOf(candidateNode.id, vocab).includes(queryNode.id)) return 50; // candidate is a narrower kind
  // Broad category, needs title proof — and the proof is the title's
  // HEAD NOUN, not mere token presence (fix Dec 9, bras/baby-bottles):
  // "Baby Bottle Warmer" carries the head word "bottle" precisely
  // because it is an accessory FOR bottles, so token presence let it
  // take the +50. headOk requires the title to BE the queried product.
  if (ancestorsOf(queryNode.id, vocab).includes(candidateNode.id)) return headOk ? 50 : 0;
  const qAnc = new Set(ancestorsOf(queryNode.id, vocab));
  const cAnc = ancestorsOf(candidateNode.id, vocab);
  // A parts/accessories node (e.g. baby-bottle-accessories) is never
  // rescued by the cousin rule: "Baby Bottle Warmer" has the head word
  // "bottle" in its title precisely because it is an accessory FOR
  // bottles, not a bottle. Part-nodes always contradict the product.
  const isPartNode = /-parts?|-accessories?/.test(candidateNode.id);
  if (isPartNode) return -50;
  // A cousin category needs the same head-noun proof (fix Dec 9):
  // a title that merely mentions the queried product ("Sleepwear Bra
  // Organizer") must not take the +50, and without head-noun proof it
  // contradicts instead.
  if (cAnc.some((a) => qAnc.has(a))) return headOk ? 50 : -50; // cousin category, needs title proof
  return -50;
}

// Does a title contain a keyword of the query node (a word that implies
// the node when the title never says its name, e.g. "runner" -> shoes)?
export function titleHasNodeKeyword(titleText, queryNode) {
  if (!queryNode || !queryNode.keywords || !queryNode.keywords.length) return false;
  const toks = new Set(tokenize(titleText).map(normalizeWord));
  const titleNorm = ' ' + tokenize(titleText).map(normalizeWord).join(' ') + ' ';
  for (const kw of queryNode.keywords) {
    const kn = normPhrase(kw);
    if (!kn) continue;
    if (kn.includes(' ')) { if (titleNorm.includes(' ' + kn + ' ')) return true; }
    else if (toks.has(kn)) return true;
  }
  return false;
}

// ---- Build the vocabulary from feed data (B.3) ----
// Distinct productType / category values become nodes; a ">" path gives
// the parent chain. No hand-written product words: the feed supplies them.
export function buildCategoryVocabulary(rows) {
  const nodes = new Map();
  const slug = (s) => normPhrase(s).replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'unknown';
  const addNode = (segment, parentId) => {
    const id = slug(segment);
    if (!id || id === 'unknown') return null;
    if (!nodes.has(id)) {
      nodes.set(id, { id, names: [normPhrase(segment)], parent: parentId || null, keywords: [] });
    }
    return id;
  };
  for (const row of rows || []) {
    const cats = [row.productType, row.product_type, row.googleCategory, row.google_product_category, row.category]
      .filter((v) => v && typeof v === 'string');
    for (const cat of cats) {
      const path = String(cat).split(/[>\\/]/).map((s) => s.trim()).filter(Boolean);
      let parentId = null;
      for (const seg of path) {
        // Skip segments that are pure noise ("[]", "Default", "").
        if (/^(\[\]|default|none|n\/a)$/i.test(seg)) continue;
        parentId = addNode(seg, parentId);
      }
    }
  }
  return [...nodes.values()];
}

// Merge a built vocabulary into the seed: seed nodes win on id clash
// (their parents/keywords are the curated ones); built nodes add breadth.
export function mergeVocabulary(base, extra) {
  const out = [...(base || CATEGORY_VOCABULARY)];
  const ids = new Set(out.map((n) => n.id));
  for (const n of extra || []) {
    if (!ids.has(n.id)) { out.push(n); ids.add(n.id); }
  }
  return out;
}

// ---- Country routing (B.4) ----
// Adding a country = adding one table entry. No `if (country === ...)`
// branches anywhere. DEFAULT is open-web only — never empty.
export const PLAN_TABLE = {
  US: {
    deep: ['walmart.com', 'target.com', 'amazon.com', 'bestbuy.com', 'wayfair.com'],
    fast: { delivery: ['walmart.com', 'target.com', 'amazon.com', 'cvs.com', 'walgreens.com'], pickup: ['walmart.com', 'target.com', 'cvs.com', 'walgreens.com', 'bestbuy.com'] },
    open: true, currency: 'USD', lang: 'en',
  },
  GB: {
    deep: ['amazon.co.uk', 'argos.co.uk', 'tesco.com', 'sainsburys.co.uk', 'asda.com'],
    fast: { delivery: ['amazon.co.uk', 'tesco.com', 'sainsburys.co.uk', 'asda.com', 'argos.co.uk'], pickup: ['argos.co.uk', 'tesco.com', 'sainsburys.co.uk', 'asda.com', 'amazon.co.uk'] },
    open: true, currency: 'GBP', lang: 'en',
  },
  IL: {
    deep: ['amazon.com', 'ebay.com', 'aliexpress.com', 'ksp.co.il', 'zap.co.il'],
    fast: { delivery: ['amazon.com', 'ebay.com', 'aliexpress.com', 'ksp.co.il', 'zap.co.il'], pickup: ['ksp.co.il', 'zap.co.il', 'amazon.com', 'ebay.com', 'aliexpress.com'] },
    open: true, currency: 'ILS', lang: 'he',
  },
  CA: {
    deep: ['amazon.ca', 'walmart.ca', 'canadiantire.ca', 'bestbuy.ca', 'loblaws.ca'],
    fast: { delivery: ['amazon.ca', 'walmart.ca', 'canadiantire.ca', 'bestbuy.ca', 'loblaws.ca'], pickup: ['walmart.ca', 'canadiantire.ca', 'bestbuy.ca', 'amazon.ca', 'loblaws.ca'] },
    open: true, currency: 'CAD', lang: 'en',
  },
  DEFAULT: { deep: [], fast: { delivery: [], pickup: [] }, open: true, currency: 'USD', lang: 'en' },
};

export function planForCountry(countryCode, namedStores, fast) {
  const code = String(countryCode || 'US').toUpperCase();
  const entry = PLAN_TABLE[code] || PLAN_TABLE.DEFAULT;
  const named = (namedStores || []).map((s) => String(s).toLowerCase().replace(/^www\./, '').trim()).filter(Boolean).slice(0, 5);
  let deep;
  if (named.length) deep = named;
  else if (fast && entry.fast && entry.fast[fast]) deep = [...entry.fast[fast]];
  else deep = [...entry.deep];
  deep = deep.slice(0, 5); // B.7: max 5 deep legs + 1 open leg
  const isDefault = entry === PLAN_TABLE.DEFAULT;
  return {
    country: code,
    country_routed: code,
    deep,
    open: entry.open,
    currency: entry.currency,
    lang: entry.lang,
    plan_note: isDefault ? `open-web only for ${code} — no partnered stores yet` : undefined,
  };
}

// ---- Partner routing + affiliate tagging (B.5) ----
// PARTNER_TABLE holds ONLY partners verified from the loaded feed files:
// CJ Electronic Express, CJ Tech For Less, CJ Creality US (their merged
// feed files are on disk in the test copy). ORO's four stores are NOT
// listed: their domains were never recorded, and no domain is invented
// here. The loader agent owns adding partners as feeds land.
// categories: category-node ids the partner's feed actually carries,
// derived from the merged files' distinct category values.
export const PARTNER_TABLE = [
  { domain: 'electronicexpress.com', network: 'CJ', feedId: 'cj-electronic-express', country: 'US', categories: ['electronics', 'appliances', 'televisions', 'headphones', 'tools', 'furniture'] },
  { domain: 'techforless.com', network: 'CJ', feedId: 'cj-tech-for-less', country: 'US', categories: ['electronics'] },
  { domain: 'us.store.creality.com', network: 'CJ', feedId: 'cj-creality-us', country: 'US', categories: ['electronics', '3d-printers'] },
];

export function isPartnerStore(storeOrUrl) {
  if (!storeOrUrl) return false;
  let host = String(storeOrUrl).toLowerCase().trim();
  try {
    if (host.includes('://')) host = new URL(host).hostname;
  } catch (e) { /* not a URL, treat as a domain */ }
  host = host.replace(/^www\./, '');
  return PARTNER_TABLE.some((p) => host === p.domain || host.endsWith('.' + p.domain));
}

export function partnerForStore(storeOrUrl) {
  if (!storeOrUrl) return null;
  let host = String(storeOrUrl).toLowerCase().trim();
  try {
    if (host.includes('://')) host = new URL(host).hostname;
  } catch (e) { /* not a URL */ }
  host = host.replace(/^www\./, '');
  return PARTNER_TABLE.find((p) => host === p.domain || host.endsWith('.' + p.domain)) || null;
}

// Partner legs for a query: partners whose feed categories overlap the
// query's category node (or its ancestors/descendants) come FIRST, capped
// so total deep legs stay within the B.7 budget. `partners` defaults to
// PARTNER_TABLE; tests may pass a fixture table to prove the ordering rule
// without claiming an unverified partner.
export function partnerLegsFor(queryAttrs, country, limit = 5, partners = PARTNER_TABLE) {
  const q = queryAttrs || {};
  const nodeId = q.node ? q.node.id : null;
  const nodeAncestors = nodeId ? [nodeId, ...ancestorsOf(nodeId)] : [];
  const scored = (partners || []).map((p) => {
    const overlap = (p.categories || []).some((c) => nodeAncestors.includes(c) || (nodeId && nodesRelated(c, nodeId)));
    const countryMatch = !country || !p.country || String(p.country).toUpperCase() === String(country).toUpperCase();
    return { partner: p, overlap, countryMatch };
  });
  scored.sort((a, b) => (b.overlap - a.overlap) || (b.countryMatch - a.countryMatch));
  return scored
    .filter((s) => s.overlap || s.countryMatch)
    .slice(0, Math.max(0, limit))
    .map((s) => ({
      domain: s.partner.domain, network: s.partner.network, feedId: s.partner.feedId,
      kind: 'feed', // feed-index leg first (free, 1-4 ms); deep web-search only for partners with no loaded feed
      reason: s.overlap ? 'category-overlap' : 'country-match',
    }));
}

// Affiliate parameters that must NEVER be stripped from a URL.
// `ref/aref/athbdg` are the ones canonUrl() strips today; `pid/clickid`
// style parameters are preserved until the per-network tagging spec lands
// (B.5) — preserved, never generated. This list is data, not code: the
// tagging spec adds per-network names here, one line.
export const PRESERVE_PARAMS = ['ref', 'aref', 'athbdg', 'pid', 'clickid', 'click_id', 'cjevent'];

// The intended canonUrl rule (D.1 step 7): delete ONLY the three utm
// analytics parameters; keep everything else, including PRESERVE_PARAMS.
// _worker.js still strips ref/aref/athbdg today — wiring this in is a
// one-line patch (blocked item, not done by this build).
export function applyPreserveParams(url) {
  try {
    const u = new URL(String(url));
    for (const p of ['utm_source', 'utm_medium', 'utm_campaign']) u.searchParams.delete(p);
    return u.toString();
  } catch (e) {
    return String(url);
  }
}
