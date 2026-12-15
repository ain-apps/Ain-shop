// AIN Shop — new search core (search-engine rewrite, Dec 2026).
// Candidate verdict + scoring + sort + ceilings. Pure ES module: no
// network, no Worker env, no imports from _worker.js, so it can be
// unit-tested in plain Node and reused by the feed path. The old
// relevant()/relevanceScore()/filterSearchResults()/sortSearchResults()
// stay in _worker.js untouched — this is a PARALLEL path; the flip is a
// patch point (design D.1), not part of this build.
import { parseQueryAttrs, parseCandidateAttrs, attributeFitDetail, normalizeWord, tokenize, COLOR_BASE, MATERIALS, SIZE_NAMES } from './attributes.js';
import {
  CATEGORY_VOCABULARY, resolveQueryNode, resolveCategoryNode, resolveCategoryNodeDetail,
  categoryScoreFor, titleHasNodeKeyword, titleHasNodeName, titleHasAnyNodeName,
  nodeVocabTokens, isPartnerStore,
} from './plans.js';

export const SEARCHCORE_BUDGET = { maxCandidates: 400, maxMs: 1500 };

// ---- title head noun (Item 1) ----
// The product a title is ABOUT is its head noun: the last content noun.
// Trailing tokens that are not the product — measurements and units
// ("8oz", "1/2 in", "size 10"), colours, materials, size names, gender
// words, pack words ("twin", "set") — are skipped from the end, because
// they describe the product rather than naming it. The skip sets are the
// attribute grammars' own vocabularies, not product words: a colour or a
// unit can never be the product. Examples: "Baby Bottle Cleaner 8oz" ->
// "cleaner"; "Drywall Panel 1/2 in x 4 ft x 8 ft" -> "panel"; "Men's
// Crew Socks Size 10" -> "sock"; "Baby Bottle 8oz" -> "bottle".
const HEAD_NOUN_SKIP = new Set([
  ...Object.keys(COLOR_BASE), ...Object.values(COLOR_BASE),
  ...MATERIALS,
  ...Object.keys(SIZE_NAMES), ...Object.values(SIZE_NAMES),
  'size', 'oz', 'fl', 'ml', 'lb', 'kg', 'ct', 'in', 'inch', 'inches',
  'ft', 'feet', 'foot', 'cm', 'mm', 'x', 'by',
  'men', 'man', 'women', 'woman', 'boy', 'boys', 'girl', 'girls',
  'kid', 'kids', 'child', 'children', 'unisex',
  'pack', 'twin', 'set', 'bundle', 'pair', 'pairs', 'piece', 'pieces',
  'the', 'for', 'with', 'and', 'of', 'a', 'an',
]);

export function titleHeadNoun(title) {
  // A trailing parenthesised/bracketed group ("(Blizzard Sole)",
  // "[CD]") and a trailing " - ..." variant suffix ("- Natural
  // Black") describe the product — colourway, pack, format — they do
  // not name it. Strip them before taking the head noun, or a real
  // product whose title ends in its colourway ("... Sock - Natural
  // Black" -> "natural", "... Sock - Ochre (Blizzard Sole)" ->
  // "sole") is misread as a different product, while the bracketed
  // head word in "SIM (BRA)" is correctly dropped to "sim".
  // Same for a trailing "by <brand>" attribution ("... Model Cars by
  // Auto World" -> "cars", not "world") and a trailing " / ..."
  // variant group ("... Shoes Puma black / puma silver / 9.5" loses
  // the slash groups first, like the dash groups). All four are
  // suffixes about the listing, never the product itself.
  let s = String(title || '');
  let prev = '';
  while (prev !== s) {
    prev = s;
    s = s.replace(/\s*\([^()]*\)\s*$/, '').replace(/\s*\[[^\[\]]*\]\s*$/, '');
    s = s.replace(/\s+-\s+[^-]+$/, '');
    s = s.replace(/\s+by\s+[^/]+$/, '');
    s = s.replace(/\s+\/\s+[^/]+$/, ''); // spaced slash only: "1/64" fractions must survive
  }
  const toks = tokenize(s).map(normalizeWord).filter(Boolean);
  for (let i = toks.length - 1; i >= 0; i--) {
    const t = toks[i];
    if (/^\d/.test(t)) continue; // a number (or a number+unit token like "8oz") is a measurement, not a noun
    if (HEAD_NOUN_SKIP.has(t)) continue;
    return t;
  }
  return '';
}

// Does the title's head noun confirm the queried product? It confirms
// when it IS the query head, or when it is one of the query node's own
// vocabulary tokens (a name token — "panel" from "drywall panel",
// "board" from "gypsum board", "bralette" — or a keyword token —
// "runner" for shoes). An accessory's head noun ("cleaner", "warmer")
// is none of those: it names a different product that happens to
// mention the queried one. Structural, never a list of accessory words.
export function headNounConfirms(headNoun, queryNode, queryAttrs) {
  if (!headNoun) return false;
  // The literal head match needs no vocabulary node: the title's head
  // noun IS the query's own head word ("Floral Perfume" for "perfume").
  // The old code returned false here whenever the query had no node,
  // so a real product whose type is not in the vocabulary could never
  // pass the title-only gate, however exact its title — "perfume" and
  // "diecast cars" returned 0 live while "bras" passed. The node is
  // only needed for synonym/name matching below it.
  if (queryAttrs && queryAttrs.head && normalizeWord(queryAttrs.head) === headNoun) return true;
  if (!queryNode) return false;
  return nodeVocabTokens(queryNode).has(headNoun);
}

// Shared title evidence, used identically by verdictFor() and by the
// cheap prefilter (so the prefilter can never drop a candidate the
// verdict would pass, or keep one it would reject, on title grounds).
// headHit is EFFECTIVE: a title token that is any name of the query
// node ("bralette" for bras, "plasterboard" for drywall) counts as the
// head — the title IS the product even when it never says the query's
// head word. keywordHit counts node keywords AND node names that bring
// a word the query did not already contain.
function titleEvidence(title, q, queryNode) {
  const titleTokens = tokenize(title).map(normalizeWord);
  const titleSet = new Set(titleTokens);
  const head = q.head ? normalizeWord(q.head) : '';
  const rawHeadHit = !!head && titleSet.has(head);
  const contentWords = (q.contentWords || []).map(normalizeWord).filter(Boolean);
  const otherWords = contentWords.filter((w) => w !== head);
  let otherHits = 0;
  for (const w of otherWords) if (titleSet.has(w)) otherHits++;
  const nameHit = titleHasAnyNodeName(title, queryNode);
  const keywordHit = titleHasNodeKeyword(title, queryNode)
    || titleHasNodeName(title, queryNode, contentWords);
  const headNoun = titleHeadNoun(title);
  const headOk = headNounConfirms(headNoun, queryNode, q);
  // Modifier-only match (build 122, head-noun identity): the title
  // matches a MODIFIER word of the query ("bed" in "bed linens",
  // "shoe" in "shoe rack", "phone" in "phone case") but never the
  // head, a node synonym of the head, or a node keyword, and the
  // title's own head noun is a different product ("frame", "polish",
  // "charger"). That title is about the modifier's world, not the
  // product asked for — however the store filed it. A model-named
  // title matching NO query word ("Tree Breezer" for shoes) is NOT
  // modifier-only: category evidence may still carry it (feed rows).
  const modifierOnly = otherHits > 0 && !rawHeadHit && !nameHit && !keywordHit && !headOk;
  return {
    headHit: rawHeadHit || nameHit, rawHeadHit, nameHit, keywordHit, otherHits,
    otherTotal: otherWords.length,
    headNoun, headOk, modifierOnly,
  };
}


// ---- candidate normalisation (B.1.1) ----
// Every candidate, from every source, becomes one SearchCandidate before
// any verdict is computed. Prices are never invented: null stays null.

function parsePriceValue(v) {
  if (v == null || v === '') return null;
  if (typeof v === 'number') return isFinite(v) && v > 0 ? v : null;
  const s = String(v).replace(/[^0-9.,-]/g, '').replace(/,(?=\d{3}\b)/g, '').replace(',', '.');
  const n = parseFloat(s);
  return isFinite(n) && n > 0 ? n : null;
}

function hostOf(url) {
  try {
    return new URL(String(url)).hostname.replace(/^www\./, '').toLowerCase();
  } catch (e) {
    return '';
  }
}

export function toCandidate(raw, opts = {}) {
  const r = raw || {};
  const title = String(r.title || r.name || '').replace(/\s+/g, ' ').trim();
  const url = String(r.url || r.link || r.product_url || '').trim();
  const store = String(r.store || r.merchant || r.advertiser_name || hostOf(url) || '').trim();
  const googleCategory = typeof r.googleCategory === 'object' && r.googleCategory
    ? String(r.googleCategory.name || '')
    : String(r.googleCategory || r.google_product_category || '');
  const c = {
    title,
    url,
    store,
    price: parsePriceValue(r.sale_price != null && r.sale_price !== '' ? r.sale_price : r.price),
    currency: String(r.currency || '').toUpperCase().slice(0, 3),
    brand: String(r.brand || r.manufacturer || '').trim(),
    productType: String(r.productType || r.product_type || '').trim(),
    googleCategory: googleCategory.trim(),
    category: String(r.category || '').trim(),
    gtin: String(r.gtin || r.gtin13 || r.gtin8 || r.upc || r.ean || r.isbn || '').trim(),
    sku: String(r.sku || r.model || '').trim(),
    attrs: null,
    // Structured fields the attribute parser reads (variant sizes live
    // here — e.g. Allbirds "L (W11 / M9-12)"). Passed through, never invented.
    variants: Array.isArray(r.variants) ? r.variants : [],
    options: Array.isArray(r.options) ? r.options : [],
    specs: Array.isArray(r.specs) ? r.specs : (r.specs ? [String(r.specs)] : []),
    verdict: 0,
    verdictWhy: 'not-scored',
    identityScore: 0,
    tier: 0,
    source: opts.source || r.source || 'feed',
    // Affiliate URL: set ONLY when the source itself supplied a tracking
    // URL (an explicit trackingUrl field, or the caller verifies this
    // feed's link field IS the tracking link). A feed row's plain link is
    // never treated as a tracking link — an unverified tracking-looking
    // link leaves affiliateUrl null (counted in stats.untagged_partner).
    affiliateUrl: null,
    isPartner: false,
    in_stock: r.in_stock != null ? r.in_stock : null,
    rating: typeof r.rating === 'number' ? r.rating : null,
    reviews: typeof r.reviews === 'number' ? r.reviews : 0,
    price_source: r.price_source || 'feed',
    image: r.image || r.image_link || '',
    product: r,
  };
  c.attrs = parseCandidateAttrs(c);
  c.isPartner = isPartnerStore(store) || isPartnerStore(url);
  if (r.trackingUrl) c.affiliateUrl = String(r.trackingUrl);
  else if (opts.trackingVerified && url) c.affiliateUrl = url;
  else if (opts.trackingUrl) c.affiliateUrl = String(opts.trackingUrl);
  return c;
}

// ---- identity verdict (B.1.2) ----
// Computed ONCE per candidate, from structured data first, title last.
// Each step is a score contribution, never a veto, except the two hard
// rejects R1/R2. Returns { verdict, score, why, catPts, titlePts, attrPts,
// tier, keywordHit, numericHit, queryNodeId, candidateNodeId }.

export function verdictFor(candidate, queryAttrs, opts = {}) {
  const c = candidate || {};
  const q = queryAttrs || {};
  const vocab = opts.vocabulary || CATEGORY_VOCABULARY;
  const out = {
    verdict: 0, score: 0, why: 'no-evidence', catPts: 0, titlePts: 0, attrPts: 0,
    tier: 0, keywordHit: false, numericHit: false, queryNodeId: null, candidateNodeId: null,
    headOk: false, modifierOnly: false, titleHeadNoun: '',
  };
  if (!c.title) { out.why = 'no-title'; out.tier = 3; return out; }

  // Query node (resolved once per search by the caller ideally; resolved
  // lazily here so a bare verdictFor call also works).
  const queryNode = q.node || resolveQueryNode(q, vocab);
  out.queryNodeId = queryNode ? queryNode.id : null;

  // Title tokens first: the head hit is an input to category scoring
  // (a broad ancestor category only counts when the title confirms it).
  const ev = titleEvidence(c.title, q, queryNode);
  const headHit = ev.headHit;
  const keywordHit = ev.keywordHit;
  out.keywordHit = keywordHit;
  out.headOk = ev.headOk;
  out.modifierOnly = ev.modifierOnly;
  out.titleHeadNoun = ev.headNoun;

  // 1. Category evidence (+50 / -50 / 0). A COMBINED category (one
  // segment listing several product types, e.g. "Hats, Socks & Mitts")
  // resolves to one of its types but lists others too, so on category
  // evidence alone it is neutral (0) — it counts only when the title
  // head confirms that node. A single-type category is unchanged.
  const catText = [c.productType, c.googleCategory, c.category].filter(Boolean).join(' > ');
  const catDetail = catText ? resolveCategoryNodeDetail(catText, vocab) : { node: null, combined: false };
  const candNode = catDetail.node;
  out.candidateNodeId = candNode ? candNode.id : null;
  let catPts = categoryScoreFor(queryNode, candNode, vocab, ev.headOk);
  if (catDetail.combined && !headHit) catPts = 0;
  out.catPts = catPts;

  // 2. GTIN identity (+30 only against a previously confirmed identity).
  let gtinPts = 0;
  if (c.gtin && opts.knownGtins && opts.knownGtins.has(String(c.gtin))) gtinPts = 30;

  // Whether any structured evidence exists decides the tier — and,
  // per step 3, whether a node-name title counts as the head.
  const hasEvidence = catPts !== 0 || gtinPts > 0;

  // 3. Title evidence (+0..+40): head +25, each additional query content
  // word +5 (cap +15), a keyword of the query node +5 (inside the cap).
  // The head point counts a node-name title ("bralette", "plasterboard")
  // exactly like the head word itself — but ONLY when structured
  // evidence exists (Tier 1): the category confirms the name means the
  // queried product. Title-only (Tier 2), a node name counts as a
  // keyword (+5), not as the head: a bare name token is ambiguous
  // without any confirming evidence — "Trainer" is a shoe name AND a
  // fitness-watch name, and a title-only "G-Shock Power Trainer" must
  // not pass for "shoes" on the name alone. Unambiguous synonym titles
  // (plasterboard, gypsum board) still pass title-only through the
  // keyword+measurement corroboration below, whose head-noun gate
  // checks the title is about that synonym.
  const headForTitle = hasEvidence ? headHit : ev.rawHeadHit;
  const titlePts = (headForTitle ? 25 : 0) + Math.min(15, 5 * (ev.otherHits + (keywordHit ? 1 : 0)));
  out.titlePts = titlePts;

  // 4. Attribute fit (+0..+10, ranking only). The detail form also
  // reports numericHit: a MEASUREMENT row matched (size / dims /
  // fraction) — identity evidence, used by the Tier 2 corroboration
  // rule below. Descriptive rows never set it.
  const fit = attributeFitDetail(q, c.attrs || {});
  const attrPts = fit.points;
  const numericHit = fit.numericHit;
  out.attrPts = attrPts;
  out.numericHit = numericHit;

  const total = catPts + gtinPts + titlePts + attrPts;

  // 5. Hard rejects.
  // R0 — modifier-only match (build 122): title matches only a
  // modifier word, never the head/synonym/keyword, and its own head
  // noun names a different product. Rejected on EVERY source,
  // including feed rows: the feed exemption below exists for
  // model-named titles matching no query word, not for a title that
  // plainly names another product ("King Platform Bed Frame" for
  // "bed linens" took +50 furniture category points and tied/topped
  // real linens). A confirmed GTIN is identity by itself, exempt.
  if (ev.modifierOnly && gtinPts === 0) {
    out.verdict = 0; out.score = 0; out.why = 'modifier-only-head-mismatch';
    out.tier = catText ? 1 : 2;
    return out;
  }
  // R1 — category contradiction with high confidence.
  if (catPts === -50 && titlePts < 25) {
    out.verdict = 0; out.score = 0; out.why = 'category-contradiction'; out.tier = 1;
    return out;
  }
  // R2 — empty identity.
  if (titlePts === 0 && catPts === 0 && gtinPts === 0) {
    out.verdict = 0; out.score = 0; out.why = 'no-evidence'; out.tier = catText ? 1 : 3;
    return out;
  }

  if (!hasEvidence) {
    // Tier 2 — no category, title + attributes only, higher bar.
    out.tier = 2;
    const tier2 = titlePts + attrPts;
    if (tier2 >= 40) {
      out.verdict = 1; out.score = Math.min(100, tier2); out.why = 'title-only';
      return out;
    }
    // Head-confirmed (fix Dec 9, bras/baby-bottles): the 40-point bar
    // assumes the query has a second content word to corroborate the
    // head. A short query with no measurement has no second
    // corroborator, so a real title-only product can never reach 40
    // (head 25; head + one word 30) — the fresh path returned 0 for
    // "bras" (max 25) and "baby bottles" (max 35) while the same
    // titles pass the moment a category is attached. The title's own
    // head noun IS the corroboration: the product the title is about
    // must be the queried product (headOk), the literal head word
    // must appear in the title (rawHeadHit — a bare node synonym like
    // "trainer" for shoes stays ambiguous title-only, per the design
    // guard), and every query content word must appear (full
    // coverage). That is what separates "Sports Bra" (head "bra") from
    // "Bra Organizer" (head "organizer"), "Baby Bottle" (head
    // "bottle") from "Baby Bottle Warmer" (head "warmer"), and "BRA
    // Frypan" (head "frypan") — structurally, for every item, never a
    // list of accessory words. A title carrying a parenthesised or
    // bracketed qualifier ("SIM (BRA)", "Bras [CD]") is not decided
    // here: the bracket may carry the product type, so it still needs
    // category evidence or a measurement match below. Kept at verdict
    // 1 with its low score, so it ranks last — never silently passed.
    if (ev.headOk && ev.rawHeadHit && ev.otherHits === ev.otherTotal && !/[(\[]/.test(c.title)) {
      out.verdict = 1; out.score = Math.min(100, tier2); out.why = 'title-only:head-confirmed';
      return out;
    }
    // Corroboration: the 40-point bar assumes the query has at least
    // two content words, so a second content word can corroborate the
    // head. When the query's content is ONE head word plus structured
    // modifiers (a measurement: size, dims, fraction), there IS no
    // second content word — a title-only candidate can then never reach
    // 40 however real it is (head 25 + a full measurement match 3 =
    // 28; a synonym-titled panel scores 5 + 3 = 8). A structured
    // measurement match is identity evidence, not title evidence: it
    // corroborates the head — or a node synonym/keyword in the title
    // ("sheetrock" for drywall) — the way a second content word would.
    // Descriptive attributes (colour, material, width, gender, count)
    // do NOT corroborate: an accessory shares those too easily, and
    // only a measurement is a property of the product itself. Like the
    // salvage rule below, this keeps the candidate with verdict 1 and
    // its low score, so it ranks last — never silently passed, never
    // silently dropped. It cannot fire for a query with no measurement
    // ("baby bottles", "bras", "drywall screws"), so the known junk
    // titles are unaffected.
    // HEAD-NOUN GATE (Item 1): the measurement corroborates only when
    // the title is ABOUT the queried product — its head noun must be
    // the query head or a node vocabulary token ("bottle", "sock",
    // "panel" from "drywall panel", "board" from "gypsum board",
    // "runner" for shoes). A title-only accessory carries the head
    // word as a modifier ("Baby Bottle Cleaner/Warmer 8oz": head noun
    // "cleaner"/"warmer") and the measurement as a property of the
    // accessory, not of a bottle — so no corroboration, whatever the
    // measurement says. Structural: the check is the title's own head
    // noun against the query node's vocabulary, never a list of
    // accessory words.
    if (headHit && numericHit && ev.headOk) {
      out.verdict = 1; out.score = Math.min(100, tier2); out.why = 'title-only:attr-corroborated';
      return out;
    }
    // Salvage rule: 25-39 with a query-node keyword in the title that is
    // NOT in the query itself — kept, flagged, never silently passed.
    // Same head-noun gate: a keyword in the title does not rescue a
    // title that is about something else.
    if (tier2 >= 25 && tier2 <= 39 && keywordHit && ev.headOk) {
      out.verdict = 1; out.score = Math.min(100, tier2); out.why = 'title-only:weak';
      return out;
    }
    // Same corroboration through a node synonym/keyword instead of the
    // head word: the title never says "drywall", but "sheetrock" IS
    // drywall and the thickness matches. Kept as weak, ranked last.
    // Same head-noun gate.
    if (keywordHit && numericHit && ev.headOk) {
      out.verdict = 1; out.score = Math.min(100, tier2); out.why = 'title-only:weak';
      return out;
    }
    out.verdict = 0; out.score = Math.min(100, Math.max(0, tier2)); out.why = 'title-only:below-bar';
    return out;
  }

  // Tier 1 — structured evidence present: verdict from the total.
  out.tier = 1;
  const score = Math.min(100, Math.max(0, total));
  out.score = score;
  // Category-only gate (general, Dec 9 — the fresh-path trombone-book /
  // DVD leak): a category label alone never confirms identity. The
  // title must carry some trace of the queried product — the head word,
  // a node name ("bralette"), or a node keyword ("Runner" for shoes) —
  // or the item is rejected however the store filed it. A mis-filed or
  // model-invented category ("Bras" on a trombone book) can no longer
  // smuggle a title that never names the product into the answer. A
  // confirmed GTIN is identity by itself and is exempt. Structural,
  // for every item: no product words, no lists of accessory words.
  // Provenance (measured Dec 9): the gate applies to web/affiliate
  // items only, NOT to feed rows (source 'feed'). A feed row's
  // category is the store's own filing — first-party data — and
  // model-named products legitimately pass on it alone ("Tree Breezer",
  // "Wool Cruiser", "Trino Sprinters" never say "shoe"/"sock" in the
  // title; gating feed rows dropped 195 real shoes and 2 real socks
  // from the saved corpus). A web item's category is second-hand —
  // inferred by the search model or scraped from a page — and the
  // observed leak is exactly a wrong second-hand label. The stricter
  // form (requiring the title's HEAD NOUN itself to confirm, on every
  // source) was tried and reverted for the same reason: real feed rows
  // end in qualifier tails ("Wool Runner Mizzles", "Wool Runner NZ",
  // "Baby Socks ... 0-6 Months", "Baby Bottle Gen 2", "Bra + Hipster
  // Bundle") whose head noun is a variant/age/bundle word, not the
  // product. A title that carries the head word but is ABOUT something
  // else ("... Instruction Manual", "...: A Novel") with a same-node
  // category can still pass; that needs a head-noun rule that
  // understands qualifier tails, and it is left as a known residual
  // rather than risk real rows.
  if (score >= 40 && gtinPts === 0 && !ev.headHit && !ev.keywordHit && c.source !== 'feed') {
    out.verdict = 0; out.why = 'category-only-no-title'; return out;
  }
  // Head-noun gate (general, Dec 10 — the fresh-path accessory leak):
  // a category label alone never confirms identity when the title is
  // ABOUT a different product. "Baby Bottle Sterilizer" filed under
  // "Baby Bottles" took the +50 and passed (score 81) on the head word
  // "bottle" as a modifier, and the gate above did not fire because the
  // title DOES carry the head word — so the measuring cup and the
  // sterilizer came back as the fresh "baby bottles" answer while the
  // real bottles were nowhere. The title's own head noun is the
  // identity: when it does not confirm the queried product (headOk
  // false) AND the title alone scores below the bar, the category
  // cannot rescue it. Web items only (source !== 'feed') — a feed
  // row's category is the store's own filing, and real feed rows end
  // in qualifier tails ("Baby Bottle Gen 2", "Bra + Hipster Bundle")
  // whose head noun is a variant word, not the product; the same
  // provenance line the category-only gate draws. A confirmed GTIN is
  // identity by itself and is exempt. Structural, for every item: no
  // product words, no lists of accessory words. A web title whose head
  // noun is a variant tail ("Baby Bottle Gen 2") is dropped with the
  // accessories — that is the known cost of the gate on web items, and
  // the title-only rules already treat such titles the same way.
  if (score >= 40 && gtinPts === 0 && !ev.headOk && c.source !== 'feed' && (titlePts + gtinPts + attrPts) < 40) {
    out.verdict = 0; out.why = 'category-only-head-mismatch'; return out;
  }
  if (score < 40) { out.verdict = 0; out.why = catPts < 0 ? 'category-contradiction' : 'below-bar'; }
  else if (score >= 80) { out.verdict = 2; out.why = catPts > 0 ? 'category:' + out.candidateNodeId : 'exact'; }
  else { out.verdict = 1; out.why = catPts > 0 ? 'category:' + out.candidateNodeId : 'title+attrs'; }
  return out;
}

// ---- score once, sort on stored numbers (B.1.4, B.7) ----

export function scoreCandidates(candidates, queryAttrs, budget = SEARCHCORE_BUDGET, opts = {}) {
  const maxCandidates = budget && budget.maxCandidates != null ? budget.maxCandidates : SEARCHCORE_BUDGET.maxCandidates;
  const maxMs = budget && budget.maxMs != null ? budget.maxMs : SEARCHCORE_BUDGET.maxMs;
  const list = Array.isArray(candidates) ? candidates : [];
  const t0 = Date.now();
  let stopped = null;
  let scored = 0;
  for (let i = 0; i < list.length; i++) {
    if (i >= maxCandidates) { stopped = 'count'; break; }
    if (i > 0 && i % 32 === 0 && Date.now() - t0 > maxMs) { stopped = 'time'; break; }
    const v = verdictFor(list[i], queryAttrs, opts);
    list[i].verdict = v.verdict;
    list[i].identityScore = v.score;
    list[i].verdictWhy = v.why;
    list[i].tier = v.tier;
    list[i].headOk = v.headOk === true;
    scored++;
    if (opts.onVerdict) opts.onVerdict(list[i], v);
  }
  const verdictMs = Date.now() - t0;
  return {
    scored,
    stopped,
    verdictMs,
    verdictN: scored,
    overBudgetDropped: Math.max(0, list.length - scored),
    verdictTimeout: stopped === 'time',
  };
}

export function sortCandidates(candidates) {
  // Numbers only. Nothing in the comparator calls verdictFor().
  return [...(candidates || [])].sort((a, b) =>
    (b.identityScore - a.identityScore) ||
    (b.verdict - a.verdict) ||
    // Head-confirmed identity wins a tie (build 122): a title that IS
    // the head product never sits below a same-score title that only
    // mentions it or rides its category.
    ((b.headOk ? 1 : 0) - (a.headOk ? 1 : 0)) ||
    ((b.price != null ? 1 : 0) - (a.price != null ? 1 : 0)) ||
    ((b.price_source !== 'search' ? 1 : 0) - (a.price_source !== 'search' ? 1 : 0)) ||
    ((b.rating || 0) - (a.rating || 0)));
}

export function filterCandidates(candidates) {
  return (candidates || []).filter((c) => c && c.verdict > 0);
}

// ---- feed path (B.3): replaces searchFeedItems + relevant() filter ----
// Category-node pruning BEFORE scoring (design E.3): a candidate whose
// category resolves to a node unrelated to the query node can never pass
// (-50 + max title 40 + max attrs 10 = 0 < 40), and a candidate with no
// category evidence and no head/keyword hit in the title can score at
// most 15 (other words) + 10 (attrs) = 25 — and every Tier 2 pass below
// 40 requires a head or keyword hit (the attr-corroboration and salvage
// rules), which this prefilter keeps — so dropping either before scoring
// is provably equivalent to scoring everything, and it keeps a 20k-row
// feed inside the B.7 budget.

function cheapPrefilter(candidates, queryAttrs, opts) {
  const vocab = opts.vocabulary || CATEGORY_VOCABULARY;
  const queryNode = queryAttrs.node || resolveQueryNode(queryAttrs, vocab);
  const kept = [];
  let dropped = 0;
  for (const c of candidates) {
    if (!c.title) { dropped++; continue; }
    const catText = [c.productType, c.googleCategory, c.category].filter(Boolean).join(' > ');
    const candNode = catText ? resolveCategoryNode(catText, vocab) : null;
    // Same title evidence as verdictFor (head = head word OR any node
    // name; keyword = node keyword OR a node name new to the query), so
    // the prefilter keeps exactly the candidates the verdict could pass.
    // Note it does NOT apply the combined-category neutralisation or
    // the Tier 2 head-noun gate: those only narrow passes further, so
    // the prefilter stays a superset and the equivalence holds.
    const ev = titleEvidence(c.title, queryAttrs, queryNode);
    const catPts = categoryScoreFor(queryNode, candNode, vocab, ev.headOk);
    if (catPts === -50) { dropped++; continue; }
    if (catPts === 50) { kept.push(c); continue; }
    if (c.gtin && opts.knownGtins && opts.knownGtins.has(String(c.gtin))) { kept.push(c); continue; }
    if (ev.headHit || ev.keywordHit) kept.push(c);
    else dropped++;
  }
  return { kept, dropped };
}

// Map raw products to candidates once (the live feed path holds the
// index in memory; rebuilding candidates per query would re-pay the
// parse cost every search).
export function toCandidates(products, opts = {}) {
  return (Array.isArray(products) ? products : []).map((p) => toCandidate(p, opts));
}

export function searchFeedCandidates(query, products, opts = {}) {
  const t0 = Date.now();
  const queryAttrs = parseQueryAttrs(query, opts);
  queryAttrs.node = resolveQueryNode(queryAttrs, opts.vocabulary);
  // opts.candidates: pre-built SearchCandidates (the feed index, built
  // once). Otherwise the raw products are mapped here, once per call.
  // Reused candidates carry a previous query's verdict, so reset the
  // scored fields before this query scores its own subset.
  const candidates = opts.candidates || toCandidates(products, opts);
  if (opts.candidates) {
    for (const c of candidates) { c.verdict = 0; c.verdictWhy = 'not-scored'; c.identityScore = 0; c.tier = 0; c.headOk = false; }
  }
  const pre = cheapPrefilter(candidates, queryAttrs, opts);
  // Score category-evidence rows first so the budget, if it ever binds,
  // spends on the candidates most likely to pass.
  const withCat = []; const withoutCat = [];
  for (const c of pre.kept) {
    const catText = [c.productType, c.googleCategory, c.category].filter(Boolean).join(' > ');
    (catText ? withCat : withoutCat).push(c);
  }
  const ordered = [...withCat, ...withoutCat];
  const budget = opts.budget || SEARCHCORE_BUDGET;
  const res = scoreCandidates(ordered, queryAttrs, budget, opts);
  const passed = filterCandidates(ordered);
  const sorted = sortCandidates(passed);
  const maxN = opts.maxN != null ? opts.maxN : 24;
  const results = sorted.slice(0, maxN);
  const stats = {
    total: candidates.length,
    prefilter_dropped: pre.dropped,
    verdict_ms: res.verdictMs,
    verdict_n: res.verdictN,
    over_budget_dropped: res.overBudgetDropped,
    verdict_timeout: res.verdictTimeout,
    stopped: res.stopped,
    title_only_weak: passed.filter((c) => c.verdictWhy === 'title-only:weak').length,
    no_identity: candidates.filter((c) => c.verdict === 0 && (c.verdictWhy === 'no-evidence' || c.verdictWhy === 'no-title')).length,
    untagged_partner: results.filter((c) => c.isPartner && !c.affiliateUrl).length,
    returned: results.length,
    passed: passed.length,
    feed_ms: Date.now() - t0,
  };
  return { results, stats, queryAttrs };
}

// ---- partial-cache rule (B.6) ----
// The background fill's settle step as a pure, testable helper: on success
// the full result overwrites the partial; on failure the partial is
// DELETED so the next identical search goes live instead of re-serving a
// 1-result partial for 300 s. _worker.js shopSearch() calls this at the
// D.1 step-5 patch point; until then it is tested standalone with a mock
// store. `store` needs { put(k, v), delete(k) }.
export async function backgroundFillSettle(store, key, produceFull) {
  try {
    const full = await produceFull();
    await store.put(key, JSON.stringify(full));
    return { ok: true };
  } catch (e) {
    try { await store.delete(key); } catch (_) { /* delete is best-effort; the 300 s TTL is the fallback */ }
    return { ok: false, error: String((e && e.message) || e) };
  }
}
