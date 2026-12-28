// AIN Shop label search (Dec 23, 2026, TEST ONLY until Nati says yes).
// Searches the TEST labels database (binding BAIN_DB_LABELS: table lp +
// FTS5 index lp_fts + brands) instead of matching words in raw titles:
//   1. read the request: product type, gender, brand, size, colour, set?
//      (producttypes.js, the same dictionary that labelled the catalogue)
//   2. HARD filters: stored type must be the asked type (or a child type),
//      gender and brand when said, a set is never offered as one piece
//   3. rank with BM25 (FTS5) + small boosts (colour/size said, in stock)
//   4. rows whose type is UNKNOWN but whose title names the asked item come
//      after every labelled match (never hidden, never first)
//   5. same item in other colours/sizes is grouped into one result
//   6. nothing passes -> [] (an honest "nothing", never the wrong kind)
// Undo switch: env.SEARCH_MODE = 'old' (or a request with search_mode:'old',
// or no BAIN_DB_LABELS binding) -> the old title search runs unchanged.
// Price stays a sorting hint only (price_hint); the live price check before
// anything is spoken is unchanged.
import * as P from './producttypes.js';
import { typoFixQuery } from './searchrouter.js';

export const LABELS_BINDING = 'BAIN_DB_LABELS';

export function labelSearchMode(env, b) {
  if (!env || !env[LABELS_BINDING]) return 'old';
  if (b && (b.search_mode === 'old' || b.search_mode === 'labels')) return b.search_mode;
  const m = String(env.SEARCH_MODE || 'labels').toLowerCase();
  return m === 'old' ? 'old' : 'labels';
}

const STOP = new Set(['i', 'need', 'want', 'looking', 'for', 'find', 'me', 'get', 'show', 'can', 'you', 'do', 'have', 'search', 'buy', 'order', 'please', 'a', 'an', 'the', 'my', 'some', 'pair', 'of', 'and', 'or', 'with', 'in', 'on', 'to', 'size', 'sz', 'inch', 'in.', 'is', 'it', 'that', 'this', 'any', 'one', 'new', 'good', 'best', 'cheap', 'nice', 'year', 'old', 'mens', 'men', 'man', 'womens', 'women', 'woman', 'ladies', 'kids', 'kid', 'girls', 'boys', 'girl', 'boy', 'baby', 'toddler', 'husband', 'wife', 'mom', 'dad', 'son', 'daughter', 'small', 'medium', 'large', 'xl', 'xxl', 'xs']);
const fold = (s) => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
function ftsQuote(t) { return '"' + String(t).replace(/"/g, '') + '"'; }
function contentTokens(q) {
  const raw = P.tokens(q);
  const keep1 = new Set(raw.filter((t, i) => /^[a-z]$/.test(t) && /^vitamins?$/.test(raw[i - 1] || '')));
  return raw.filter((t) => keep1.has(t) || !STOP.has(t) && !/^\d+$/.test(t) && !/^\d+(\.\d+)?$/.test(t) && t.length > 1 && !/^[a-z]?\d+[a-z]?$/.test(t) || /^\d+:\d+$/.test(t));
}

// Brand said in the request (longest known brand phrase), via the brands table.
async function brandOf(db, q) {
  const toks = P.tokens(q).map((t) => t.replace(/'s$/, ''));
  const grams = [];
  for (let n = 4; n >= 1; n--) for (let i = 0; i + n <= toks.length; i++) grams.push(toks.slice(i, i + n).join(' '));
  if (!grams.length) return null;
  const uniq = [...new Set(grams)].slice(0, 40);
  try {
    // longest known brand phrase that really names products ("puma golf" is a
    // store name but titles say "Puma": fall back to the shorter brand)
    const rs = (await db.prepare(`SELECT name FROM brands WHERE name IN (${uniq.map(() => '?').join(',')}) ORDER BY length(name) DESC LIMIT 4`).bind(...uniq).all()).results || [];
    for (const r of rs) {
      const hit = await db.prepare('SELECT rowid FROM lp_fts WHERE lp_fts MATCH ? LIMIT 1').bind('brand:"' + r.name.replace(/"/g, '') + '" OR title:"' + r.name.replace(/"/g, '') + '"').first();
      if (hit) return r.name;
    }
    return null;
  } catch (e) { return null; }
}

// Broad words ("clothes", "furniture") name a whole department: answer with a
// spread of its main kinds (in stock, single pieces), never a word match like
// "Too Many Clothes" (a game) or a "Jewelry Box".
const BROAD = [
  [/^(clothes|clothing|apparel|outfits?|garments?)$/, ['dress', 'shirt', 't-shirt', 'top', 'pants', 'jeans', 'skirt', 'sweater', 'sweatshirt', 'jacket', 'coat', 'leggings', 'shorts', 'cardigan']],
  [/^(furniture|furnishings?)$/, ['sofa', 'chair', 'table', 'desk', 'bed', 'dresser', 'nightstand', 'cabinet', 'bookcase', 'shelf', 'stool', 'ottoman', 'bench', 'coffee table', 'dining table', 'recliner', 'tv stand']],
  [/^(electronics?|gadgets?|tech)$/, ['tv', 'laptop', 'headphones', 'earbuds', 'speaker', 'charger', 'monitor', 'tablet', 'camera', 'projector', 'keyboard', 'power bank', 'printer']],
  [/^(make ?up|cosmetics?)$/, ['lipstick', 'mascara', 'foundation', 'eyeliner', 'eyeshadow', 'blush', 'bronzer', 'concealer', 'face powder', 'primer', 'lip gloss', 'highlighter', 'makeup palette']],
  [/^(jewelry|jewellery|jewels?)$/, ['ring', 'necklace', 'earrings', 'bracelet', 'brooch']],
];
export function broadTypes(q) {
  const t = P.tokens(q).filter((w) => !STOP.has(w)).join(' ');
  for (const [re, list] of BROAD) if (re.test(t)) return list.filter((x) => P.TYPES.has(x));
  return null;
}

function genderOk(want, have) {
  if (want === 'kids' && have === 'baby' || want === 'baby' && have === 'kids') return true;
  if (!want || !have || have === 'unisex') return true;
  if (want === have) return true;
  return false;
}

function toProduct(r) {
  let offers = []; try { offers = JSON.parse(r.offers) || []; } catch (e) { offers = []; }
  const offer = offers.find((o) => o && /^https:\/\//.test(String(o.url || ''))) || (r.url ? { url: r.url, store: r.store } : null);
  if (!offer) return null;
  return {
    id: r.id, title: r.title, brand: r.brand || '', category: r.category || '', price: null, in_stock: r.in_stock == null ? null : !!r.in_stock,
    url: String(offer.url), store: String(offer.store || r.store || ''), image: '', offers, networks: ['CJ'], source: 'feed', feed_network: 'CJ',
    price_hint: r.price != null ? { amount: r.price, currency: r.currency || null } : null,
    label: { named: r._tier === 0 || undefined, type: r.type || null, dept: r.dept || null, gender: r.gender || null, set: !!r.is_set, pack: r.pack || null, colors: r.colors ? r.colors.split(',') : [], sizes: r.sizes ? r.sizes.split(',') : [], src: r.src || 'unknown' },
    vgroup: r.vgroup || null,
  };
}

// Group the same item in other colours/sizes into one result (first = best ranked).
export function groupVariants(list) {
  const byKey = new Map();
  const out = [];
  for (const p of list) {
    const k = p.vgroup || ('id:' + p.id);
    const g = byKey.get(k);
    if (!g) { const first = Object.assign({}, p, { variants: 1, variant_colors: [...(p.label && p.label.colors || [])], variant_sizes: [...(p.label && p.label.sizes || [])] }); byKey.set(k, first); out.push(first); continue; }
    g.variants++;
    for (const c of (p.label && p.label.colors) || []) if (!g.variant_colors.includes(c)) g.variant_colors.push(c);
    for (const s of (p.label && p.label.sizes) || []) if (!g.variant_sizes.includes(s)) g.variant_sizes.push(s);
    if (g.in_stock !== true && p.in_stock === true) g.in_stock_other = true;
  }
  return out;
}

// Main entry: returns product list (possibly []) or null when the labels DB
// cannot answer (caller falls back to the old search).
export async function labelsCandidates(query, env, maxN, stores) {
  const db = env && env[LABELS_BINDING];
  if (!db) return null;
  const n = maxN || 40;
  try {
    let q = String(query || '').trim();
    let R = P.parseRequest(q);
    let fixed = null;
    const sayToks = contentTokens(q);
    let asSaid = 0;
    if (!R.type && sayToks.length) {
      try { const r0 = await db.prepare('SELECT count(*) AS n FROM (SELECT rowid FROM lp_fts WHERE lp_fts MATCH ? LIMIT 3)').bind(sayToks.map(ftsQuote).join(' AND ')).first(); asSaid = r0 ? r0.n : 0; } catch (e) { asSaid = 0; }
    }
    if (!R.type && !asSaid) {
      const tf = typoFixQuery(q);
      if (tf && tf.query) { const R2 = P.parseRequest(tf.query); if (R2.type) { fixed = tf.query; q = tf.query; R = R2; } }
    }
    const brand = await brandOf(db, q);
    const toks = contentTokens(q);
    const brandToks = brand ? new Set(P.tokens(brand)) : new Set();
    const typeToks = R.type_words ? new Set(P.tokens(R.type_words)) : new Set();
    const extra = toks.filter((t) => !brandToks.has(t));
    const rows = [];
    const seen = new Set();
    const push = (list, tier) => { for (const r of list || []) { if (seen.has(r.rid)) continue; seen.add(r.rid); r._tier = tier; rows.push(r); } };
    const COLS = 'lp.rid, lp.src_db, lp.id, lp.title, lp.brand, lp.category, lp.store, lp.url, lp.offers, lp.type, lp.dept, lp.gender, lp.colors, lp.sizes, lp.is_set, lp.pack, lp.price, lp.currency, lp.in_stock, lp.vgroup, lp.src';
    const W = 'bm25(lp_fts, 10.0, 4.0, 3.0, 1.0)';
    const broad = !R.type && !brand ? broadTypes(q) : null;
    const nameStems = R.type ? P.tokens(P.typeInfo(R.type).name).map(P.stem) : [];
    // words that only say the type ("peanut butter" = pantry, "necktie" = tie) are not extra words
    const phraseIsType = R.type && R.type_words && P.findTypes(R.type_words).some((h) => h.type === R.type);
    const otherWords = extra.filter((t) => !/^(colou?rful|multicolou?r(ed)?|multi)$/.test(t)).filter((t) => !nameStems.includes(P.stem(t)) && !(typeToks.has(t) && !/^[a-z]$/.test(t) && (phraseIsType || P.findTypes(t).some((h) => h.type === R.type))));
    // the said type words in the TITLE rank higher (a "Perfume" title before "Linen - 4 oz.")
    const saidTypeToks = [...typeToks].filter((t) => !STOP.has(t) && t.length > 1);
    const bMatch = brand ? '(brand:' + ftsQuote(brand) + ' OR title:' + ftsQuote(brand) + ')' : null;
    if (broad && broad.length) {
      const per = Math.max(2, Math.ceil(n / broad.length));
      const lists = [];
      for (const t of broad) lists.push((await db.prepare(`SELECT ${COLS}, 0 AS score FROM lp WHERE lp.type = ? AND lp.in_stock = 1 AND lp.is_set = 0 LIMIT ?`).bind(t, per).all()).results || []);
      const mixed = []; for (let i = 0; i < per; i++) for (const l of lists) if (l[i]) mixed.push(l[i]);
      push(mixed, 1);
    } else if (R.type) {
      const fam = [...new Set([...P.typeFamily(R.type), ...(R.type_also || []).flatMap((a) => P.typeFamily(a))])];   // test 137: bare "shirt" also = t-shirt / polo shirt
      const typeName = P.typeInfo(R.type).name;
      const inFam = `lp.type IN (${fam.map(() => '?').join(',')})`;
      const tq = 'type_words:' + ftsQuote(typeName);
      const sqlT = `SELECT ${COLS}, ${W} AS score FROM lp_fts JOIN lp ON lp.rid = lp_fts.rowid WHERE lp_fts MATCH ? AND ${inFam} ORDER BY score LIMIT ?`;
      const tq2 = saidTypeToks.length ? '(' + tq + ' OR title:(' + saidTypeToks.map(ftsQuote).join(' ') + '))' : tq;
      const base = bMatch ? tq2 + ' AND ' + bMatch : tq2;
      // strict: the type + every other word said (and the brand)
      let strictN = 0;
      if (otherWords.length) {
        const st = (await db.prepare(sqlT).bind(base + ' AND ' + otherWords.map(ftsQuote).join(' AND '), ...fam, 200).all()).results || [];
        strictN = st.length; push(st, 1);
      }
      // a named product of another kind ("Elden Ring" = a game, not a ring): the said
      // words never appear with this type, but the exact phrase is a real title
      if (otherWords.length && !strictN && !brand) {
        const phrase = (await db.prepare(`SELECT ${COLS}, ${W} AS score FROM lp_fts JOIN lp ON lp.rid = lp_fts.rowid WHERE lp_fts MATCH ? AND lp.type IS NOT NULL ORDER BY score LIMIT 60`).bind('title:' + ftsQuote(P.tokens(q).filter((w) => !STOP.has(w)).join(' '))).all()).results || [];
        if (phrase.length) { push(phrase, 0); }
      }
      // then the rest of the type, ranked by how much of the request it covers
      if (!rows.some((r) => r._tier === 0)) push((await db.prepare(sqlT).bind(otherWords.length ? base + ' OR (' + base + ' AND (' + otherWords.map(ftsQuote).join(' OR ') + '))' : base, ...fam, 400).all()).results, 1.5);
      // unknown-type rows whose title literally names the item: after all labelled ones
      const tw = [...typeToks].filter((t) => !STOP.has(t));
      if (tw.length) {
        const sqlU = `SELECT ${COLS}, ${W} AS score FROM lp_fts JOIN lp ON lp.rid = lp_fts.rowid WHERE lp_fts MATCH ? AND lp.type IS NULL AND (lp.dept IS NULL OR lp.dept = ?) ORDER BY score LIMIT 60`;
        push((await db.prepare(sqlU).bind('title:(' + tw.map(ftsQuote).join(' AND ') + ')' + (extra.length > tw.length ? ' AND (' + extra.map(ftsQuote).join(' OR ') + ')' : ''), R.dept || P.typeInfo(R.type).dept || '').all()).results, 3);
      }
    } else if (extra.length || brand) {
      // (untyped: the words as said, or the typo-fixed words)
      // no known type said: every content word must be in the title/brand (AND), brand-only = that brand
      const must = extra.length ? extra.map(ftsQuote).join(' AND ') : null;
      const bq = brand ? 'brand:' + ftsQuote(brand) + ' OR title:' + ftsQuote(brand) : null;
      const match = must && bq ? '(' + must + ') AND (' + bq + ')' : (must || bq);
      const sql = `SELECT ${COLS}, ${W} AS score FROM lp_fts JOIN lp ON lp.rid = lp_fts.rowid WHERE lp_fts MATCH ? ORDER BY score LIMIT 300`;
      push((await db.prepare(sql).bind(match).all()).results, 2);
    }
    // hard filters
    const bFold = brand ? fold(brand) : null;
    const gateStems = [...new Set(otherWords.map(P.stem))];
    const needCover = R.type && gateStems.length >= 2 ? Math.ceil(gateStems.length / 2) : 0;
    // umbrella kinds (35+ customer words: pantry, supplement, garden, …): asking a
    // specific word inside one ("peanut butter") needs that word in the title,
    // not just any pantry item
    const umbrella = R.type && (P.typeInfo(R.type).words || []).length >= 35;
    const nameToks = R.type ? P.tokens(P.typeInfo(R.type).name).map(P.stem) : [];
    const mustTitle = umbrella ? [...new Set(saidTypeToks.map(P.stem))].filter((w) => !nameToks.includes(w)) : [];
    const KIDS_RX = /\b(baby|babies|infant|newborn|toddler|kids?|girls?|boys?|children|youth)\b/i;
    let kept = rows.filter((r) => {
      if ((R.gender === 'men' || R.gender === 'women') && KIDS_RX.test(r.title || '')) return false;
      if (mustTitle.length && r._tier !== 3) { const tt = new Set(P.tokens(r.title || '').map(P.stem)); if (!mustTitle.every((w) => tt.has(w))) return false; }
      if (needCover && r._tier !== 0) {
        const have = new Set(P.tokens((r.title || '') + ' ' + (r.brand || '') + ' ' + (r.category || '')).map(P.stem));
        if (gateStems.filter((w) => have.has(w)).length < needCover) return false;   // ignores most of what was said
      }
      if (!genderOk(R.gender, r.gender)) return false;
      if (bFold && !fold((r.brand || '') + ' ' + r.title).includes(bFold) && !fold((r.brand || '') + ' ' + r.title).replace(/\s+/g, '').includes(bFold.replace(/\s+/g, ''))) return false;
      if (!R.wants_set && r.is_set) return false;                // never a set as one piece
      if (stores && stores.length) { const s = fold(r.store); if (!stores.some((x) => s.includes(fold(x)))) return false; }
      return true;
    });
    // rank: tier, then BM25 (lower = better) with small boosts
    const colors = R.colors || [], sizes = (R.sizes || []).map((s) => s.replace(/^size\s*/, ''));
    // free rerank vs the WHOLE request: share of the request's other words
    // (not the type word, not the brand) found in title/brand/category, stemmed.
    const wantStems = [...new Set(extra.filter((t) => !typeToks.has(t)).map(P.stem))];
    for (const r of kept) {
      let s = r.score || 0;            // bm25: negative, more negative = better
      const t = fold(r.title);
      if (wantStems.length) {
        const have = new Set(P.tokens((r.title || '') + ' ' + (r.brand || '') + ' ' + (r.category || '')).map(P.stem));
        const cover = wantStems.filter((w) => have.has(w)).length / wantStems.length;
        s -= 6 * cover; r._cover = cover;
      }
      if (colors.length && colors.some((c) => t.includes(c) || (r.colors || '').includes(c))) s -= 4;
      if (sizes.length && sizes.some((z) => new RegExp('\\b' + z.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\b', 'i').test(r.title + ' ' + (r.sizes || '')))) s -= 3;
      if (r.in_stock === 1) s -= 1; else if (r.in_stock === 0) s += 6;
      if (R.wants_set && r.is_set) s -= 3;
      if (R.gender && (r.gender === R.gender || (R.gender === 'kids' && r.gender === 'baby'))) s -= (R.gender === 'kids' ? 4 : 1);
      if (r.src === 'unknown') s += 2;
      r._rank = s;
    }
    kept.sort((a, b) => (a._tier - b._tier) || (a._rank - b._rank));
    const products = kept.map(toProduct).filter(Boolean);
    let grouped = groupVariants(products).slice(0, n);
    grouped = sponsoredFirst(grouped, env);
    grouped.dbsQueried = [LABELS_BINDING];
    grouped.dbsMissing = [];
    grouped.dbsFailed = [];
    grouped.fixedQuery = fixed;
    grouped.synonymQueries = [];
    grouped.labelRequest = { type: R.type, gender: R.gender, brand, colors, sizes, wants_set: R.wants_set };
    return grouped;
  } catch (e) {
    try { console.warn('labelsCandidates failed, old search used: ' + String(e && e.message || e)); } catch (x) {}
    return null;
  }
}

// TEST-ONLY sponsored placement (Nati addendum Dec 23): off unless
// env.SPONSORED_TEST_STORES lists stores (no real ad money, no signup).
// Only an item that ALREADY passed every hard gate above (same type,
// department, gender, brand, set rule) and sits in the top 10 may move to
// first; it is marked sponsored and its spoken title starts "Sponsored:", so
// iPhone, Android and the website all say it aloud. Never junk first: if no
// relevant sponsored item is in the top 10, nothing changes.
export function sponsoredFirst(list, env) {
  const raw = env && env.SPONSORED_TEST_STORES;
  if (!raw || !Array.isArray(list) || !list.length) return list;
  const stores = String(raw).split(',').map((x) => fold(x).trim()).filter(Boolean);
  if (!stores.length) return list;
  const i = list.slice(0, 10).findIndex((p) => p && p.in_stock !== false && stores.some((x) => fold(p.store).includes(x)));
  if (i < 0) return list;
  const sp = Object.assign({}, list[i], { sponsored: true, title: 'Sponsored: ' + String(list[i].title || '') });
  const out = [sp, ...list.slice(0, i), ...list.slice(i + 1)];
  for (const k of ['dbsQueried', 'dbsMissing', 'dbsFailed', 'fixedQuery', 'synonymQueries', 'labelRequest']) if (k in list) out[k] = list[k];
  return out;
}

// Test 136 (option 6B, Nati's Dec 27 video 3: sunglasses — "Nike Classic 63 mm",
// a title that names no kind — came back first for "black Nike men's sneakers"):
// when the request names a type, items CONFIRMED to be that type (label or title)
// rank above items whose type is unknown, and those above items of another type;
// once 3 or more are confirmed, the unknown and other-type items are dropped (the
// answer is full without guessing). Fewer than 3 confirmed: nothing is dropped,
// only the order changes (an unknown title may still be the right thing).
// One general rule for every answer list (labels, index, whole web).
export const TYPE_CONFIRMED_MIN = 3;
export function typeRankProducts(products, query) {
  if (!Array.isArray(products) || products.length < 2) return { products: products || [], dropped: [] };
  let R = null; try { R = P.parseRequest(query); } catch (e) { R = null; }
  if (!R || !R.type) return { products, dropped: [] };
  const yes = [], unk = [], no = [];
  for (const p of products) {
    let t = null;
    try { t = P.scentCarrierType(p && p.title) || (p && p.label && p.label.type ? p.label.type : (P.titleType(p && p.title) || {}).type || null); } catch (e) { t = null; }   // test 137: a scent carrier is never the item its scent is named after
    const m = P.typeMatches(R.type, t, R.type_also);
    (m === 'yes' ? yes : m === 'no' ? no : unk).push(p);
  }
  // Dropping only for a QUALIFIED request (a colour, a gender or a brand word
  // beside the type: "black Nike men's sneakers") — a bare type ("shoes",
  // "3d printer") keeps every item, only the order changes.
  const extra = String(query || '').toLowerCase().replace(/[^a-z0-9\s]/g, ' ').split(/\s+/).filter(Boolean)
    .filter((w) => !String(R.type_words || '').toLowerCase().split(/\s+/).includes(w)).length;
  const qualified = (R.colors && R.colors.length) || R.gender || extra > 0;
  if (qualified && yes.length >= TYPE_CONFIRMED_MIN) return { products: copyMeta(products, yes), dropped: unk.concat(no), type: R.type };
  if (!yes.length) return { products, dropped: [], type: R.type };
  return { products: copyMeta(products, yes.concat(unk, no)), dropped: [], type: R.type };
}
function copyMeta(from, to) {
  for (const k of ['dbsQueried', 'dbsMissing', 'dbsFailed', 'fixedQuery', 'synonymQueries', 'labelRequest', 'search_mode', 'belowMin']) if (k in from) to[k] = from[k];
  return to;
}

// Hard type guard for ANY answer list (index or whole-web titles): a product
// whose own title clearly names a different kind of item than the request
// (a suit for "tie", a lamp for "couch") is dropped. Unknown stays.
export function typeGuardProducts(products, query) {
  const R = P.parseRequest(query);
  if (!R.type || !Array.isArray(products)) return { kept: products || [], dropped: [] };
  const kept = [], dropped = [];
  for (const p of products) {
    const t = P.scentCarrierType(p && p.title) || (p && p.label && p.label.type ? p.label.type : (P.titleType(p && p.title) || {}).type || null);
    const m = P.typeMatches(R.type, t, R.type_also);
    if (m === 'no') dropped.push(p); else kept.push(p);
  }
  return { kept, dropped, type: R.type };
}
