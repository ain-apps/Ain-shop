// AIN Shop — standalone search-core test harness (design D.2).
// Loads the SAVED feed files directly (no Worker, no network, no live
// search), builds SearchCandidates with toCandidate(), scores them with
// scoreCandidates(), and prints the before/after table from design C.2:
// the OLD path (searchFeedItems + relevant(), imported for comparison
// only) next to the NEW path, same inputs.
// Run: node tests/searchcore-test-harness.mjs  (from the test-copy root)
// Importing this file has no side effects; the loader is exported so the
// feed suite can reuse the same corpus.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { normalizeItems, searchFeedItems } from '../site/feedreader.js';
import { relevant, sortSearchResults } from '../site/_worker.js';
import { searchFeedCandidates, toCandidates } from '../site/searchcore.js';
import { parseQueryAttrs } from '../site/attributes.js';
import { planForCountry } from '../site/plans.js';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = join(HERE, '..');
const readJSON = (rel) => JSON.parse(readFileSync(join(ROOT, rel), 'utf8'));

// Shopify /products.json row -> a normalised feed row (the same shape the
// batch-1 file already has), KEEPING variants/options: sizes live there
// ("M (W8-10 / M8)", "L (W11 / M9-12)") and the normalised batch-1 rows
// stripped them away. Prices come from the first variant; a row with no
// usable price keeps price null (never invented).
const PILOT_STORE = {
  allbirds_com: 'allbirds.com', bombas_com: 'bombas.com', comotomo_com: 'comotomo.com',
  lamps_com: 'lamps.com', schoolhouse_com: 'schoolhouse.com',
  thirdlove_com: 'thirdlove.com', toolnut_com: 'toolnut.com',
};
export function shopifyProductsToRows(products, store) {
  const out = [];
  for (const p of products || []) {
    if (!p || !p.title) continue;
    const variants = Array.isArray(p.variants) ? p.variants : [];
    const firstPrice = variants.length ? variants[0].price : null;
    const options = Array.isArray(p.options) ? p.options : [];
    out.push({
      title: String(p.title).replace(/\s+/g, ' ').trim(),
      price: firstPrice != null ? String(firstPrice) : null,
      currency: 'USD',
      link: `https://${store}/products/${p.handle || ''}`,
      brand: p.vendor || '',
      category: p.product_type || '',
      store,
      network: 'Shopify-public',
      variants: variants.map((v) => String(v.title || '')).filter(Boolean),
      options: options.map((o) => ({ name: o.name, value: (o.values || []).join(' / ') })),
    });
  }
  return out;
}

// Load every saved feed once. Returns { rows, counts } where rows are
// normalised feed rows. Dedup by (store + normalised title), preferring
// the row that carries variants (the pilot raw files) over the stripped
// batch-1 row for the same product.
export function loadSearchCorpus() {
  const counts = {};
  let rows = [];
  const batch1 = readJSON('tests/feed-batches/batch-1-feeds.json');
  counts.batch1 = batch1.length;
  rows.push(...batch1);
  for (const f of ['tests/cj-electronic-express-merged.json', 'tests/cj-tech-for-less-merged.json', 'tests/cj-creality-us-merged.json']) {
    const cj = readJSON(f);
    counts[f.split('/').pop()] = cj.length;
    rows.push(...cj);
  }
  let pilot = 0;
  for (const [file, store] of Object.entries(PILOT_STORE)) {
    const products = readJSON(`tests/feed-pilot-data/${file}.json`);
    const converted = shopifyProductsToRows(products, store);
    pilot += converted.length;
    rows.push(...converted);
  }
  counts.pilot = pilot;
  // Dedup: same store + same normalised title = same product.
  const seen = new Map();
  for (const r of rows) {
    const key = `${String(r.store || '').toLowerCase()}|${String(r.title || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim()}`;
    const prev = seen.get(key);
    if (!prev) { seen.set(key, r); continue; }
    const prevRich = (prev.variants && prev.variants.length) || (prev.options && prev.options.length);
    const curRich = (r.variants && r.variants.length) || (r.options && r.options.length);
    if (curRich && !prevRich) seen.set(key, r);
  }
  const deduped = [...seen.values()];
  counts.raw = rows.length;
  counts.deduped = deduped.length;
  return { rows: deduped, counts };
}

// The OLD path, for comparison only: feedScore + relevant() + old sort.
// Mirrors feedSearch() in _worker.js (searchFeedItems 24 -> relevant
// filter -> sortSearchResults, top 8).
export function oldPathTop(query, products, n = 8) {
  const scored = searchFeedItems(query, products, 24);
  const kept = scored.filter((p) => p && p.title && relevant(p.title, query));
  return sortSearchResults(kept, query).slice(0, n);
}

const JUNK = {
  'baby bottles': /(warmer|sterilizer|sanitizer|candy|brush|teether|tumbler|nipple|soap|refill|holder|food container)/i,
  bras: null, // junk = title has no whole-word "bra"
  "men's socks size 10": null, // junk = title has no "sock"
  'drywall screws': null, // junk = title has no "screw"
  'half inch drywall': /(screwgun|screwdriver|drill)/i, // junk = a tool, not a panel
  shoes: null, // junk = no shoe-ish word and category is not Shoes
};
function isJunk(query, p) {
  const t = String(p.title || '');
  const cat = String(p.category || p.productType || '');
  if (query === 'bras') return !/\bbra(s)?\b|\bbralette(s)?\b/i.test(t);
  if (query === "men's socks size 10") return !/sock/i.test(t);
  if (query === 'drywall screws') return !/screw/i.test(t);
  if (query === 'shoes') return !/(shoe|runner|sneaker|boot|footwear)/i.test(t) && cat !== 'Shoes';
  const re = JUNK[query];
  return re ? re.test(t) : false;
}

export const BEFORE_AFTER_QUERIES = [
  { query: 'baby bottles', country: 'US' },
  { query: 'bras', country: 'US' },
  { query: "men's socks size 10", country: 'US' },
  { query: 'drywall screws', country: 'US' },
  { query: 'half inch drywall', country: 'US' },
  { query: 'baby bottles', country: 'GB' },
  { query: 'shoes', country: 'US' },
];

export function runBeforeAfter(rowsArray) {
  const products = normalizeItems(rowsArray);
  // Candidates are built ONCE from the RAW rows (the live feed path holds
  // the index in memory); each query then only scores, exactly like the
  // live path. Raw rows — not the normalised products — because the
  // normaliser strips variants, and sizes live in variants.
  const candidates = toCandidates(rowsArray);
  const table = [];
  for (const { query, country } of BEFORE_AFTER_QUERIES) {
    const t0 = Date.now();
    const oldTop = oldPathTop(query, products, 8);
    const oldMs = Date.now() - t0;
    const t1 = Date.now();
    const { results, stats } = searchFeedCandidates(query, products, { maxN: 8, candidates });
    const newMs = Date.now() - t1;
    const oldJunk = oldTop.filter((p) => isJunk(query, p)).length;
    const newJunk = results.filter((c) => isJunk(query, c)).length;
    const plan = planForCountry(country);
    table.push({
      query, country,
      oldCount: oldTop.length, oldJunk, oldMs,
      newPassed: stats.passed, newCount: results.length, newJunk,
      newMs, verdictMs: stats.verdict_ms, verdictN: stats.verdict_n,
      titleOnlyWeak: stats.title_only_weak,
      planLegs: plan.deep.length + (plan.open ? 1 : 0),
      planNote: plan.plan_note || '',
      newTop: results.map((c) => c.title),
    });
  }
  return table;
}

function main() {
  const { rows, counts } = loadSearchCorpus();
  console.log('searchcore harness — saved feeds only, no network');
  console.log(`corpus: raw=${counts.raw} deduped=${counts.deduped} (batch-1=${counts.batch1}, pilot=${counts.pilot})`);
  const table = runBeforeAfter(rows);
  console.log('');
  console.log('QUERY | COUNTRY | OLD top8 (junk) | NEW passed -> top8 (junk) | NEW ms / verdict_ms | PLAN legs');
  for (const r of table) {
    console.log(`- ${r.query} [${r.country}]: OLD ${r.oldCount} (${r.oldJunk} junk, ${r.oldMs}ms) -> NEW passed=${r.newPassed} top8=${r.newCount} (${r.newJunk} junk, weak=${r.titleOnlyWeak}) ${r.newMs}ms / verdict ${r.verdictMs}ms n=${r.verdictN} | plan legs=${r.planLegs}${r.planNote ? ' — ' + r.planNote : ''}`);
    for (const t of r.newTop) console.log(`    new: ${t}`);
  }
  console.log('');
  console.log('NOTE: 400-candidate timing is measured by tests/test-searchcore-budget.mjs (B.7 ceiling 1500 ms).');
}

const isMain = process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1];
if (isMain) main();
