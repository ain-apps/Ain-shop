// Load CJ Batch 1 (Tech For Less + Creality US) together with the
// Electronic Express feed into ONE test-copy index — the same merge the
// worker does in memory from the three per-feed assets — and run the
// standard test queries plus in-feed queries for the two new feeds.
// Run: node tests/test-cj-batch1-load.mjs
// No ranking fixes here (user direction: ranking stays deferred).
// Prices are never stored in the index — re-checked live by the
// worker's enrich() at search time. No network. No credentials.
import * as FI from '../site/feedindex.js';
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const HERE = dirname(fileURLToPath(import.meta.url));
function loadRows(file) { return JSON.parse(readFileSync(join(HERE, file), 'utf8')); }
const ee = loadRows('cj-electronic-express-merged.json');
const tfl = loadRows('cj-tech-for-less-merged.json');
const cr = loadRows('cj-creality-us-merged.json');
console.log('rows: EE', ee.length, '| TFL', tfl.length, '| Creality US', cr.length);

// Cross-feed title overlap: same title in 2+ feeds merges into one
// identity (offers from every feed kept, first offer shown).
const titles = new Map();
for (const [feed, rows] of [['EE', ee], ['TFL', tfl], ['CR', cr]]) {
  for (const r of rows) {
    const k = r.title.toLowerCase();
    if (!titles.has(k)) titles.set(k, new Set());
    titles.get(k).add(feed);
  }
}
const shared = [...titles.values()].filter((s) => s.size > 1).length;
console.log('titles shared by 2+ feeds:', shared, 'of', titles.size, 'distinct titles');

const index = FI.createIndex();
const t0 = Date.now();
for (const [rows, meta] of [[ee, { network: 'CJ', store: 'Electronic Express' }], [tfl, { network: 'CJ', store: 'Tech For Less' }], [cr, { network: 'CJ', store: 'Creality' }]]) {
  console.log(meta.store, FI.addFeedRows(index, rows, meta));
}
console.log('load ms:', Date.now() - t0, '| stats:', JSON.stringify(FI.indexStats(index)));
console.log('index holds no prices:', FI.indexHasNoPrices(index));

const QUERIES = [
  { q: 'baby bottles', must: ['bottle'], junkWords: ['warmer', 'brush', 'drying', 'rack', 'steriliz', 'cleaner', 'teether', 'pacifier', 'nipple', 'bib', 'spoon', 'bowl', 'cup', 'sippy', 'toy', 'blanket', 'soap', 'lotion'] },
  { q: 'bras', must: ['bra'], junkWords: ['hipster', 'thong', 'panty', 'panties', 'brief', 'underwear', 'tank', 'camisole', 'cami', 'sleep', 'lounge', 'robe', 'slip', 'shapewear', 'swim', 'frypan', 'pan', 'organizer', 'candy'] },
  { q: "men's socks size 10", must: ['sock'], junkWords: ['shoe', 'slipper', 'hat', 'glove', 'scarf', 'underwear', 'bra', 'shirt', 'pant', 'jacket'] },
  { q: 'drywall screws', must: ['screw'], junkWords: ['driver', 'drill', 'bit', 'anchor', 'nail', 'bolt', 'washer', 'glue', 'tape', 'saw'] },
  { q: 'shoes', must: ['shoe', 'sneaker', 'boot', 'sandal', 'loafer', 'slipper', 'runner'], junkWords: ['sock', 'insole', 'lace', 'cleaner', 'spray', 'bag', 'hat', 'shirt'] },
  { q: 'lamps', must: ['lamp'], junkWords: ['bulb', 'shade', 'cord', 'switch', 'fixture', 'candle', 'lantern'] },
  { q: 'headphones', must: ['headphone', 'earbud', 'earphone'], junkWords: ['case', 'adapter', 'cable', 'charger'] },
  { q: 'refrigerator', must: ['refrigerator', 'fridge'], junkWords: ['filter', 'shelf', 'handle', 'drawer'] },
  { q: 'microwave', must: ['microwave'], junkWords: ['trim', 'kit', 'cart', 'stand'] },
  // Batch 1 in-feed queries.
  { q: '3d printer', must: ['printer'], junkWords: ['ink', 'paper', 'toner', 'cartridge', 'cable'] },
  { q: 'inkjet paper', must: ['paper'], junkWords: ['printer', 'ink', 'toner', 'towel', 'toilet', 'notebook'] },
  { q: 'laptop battery', must: ['battery'], junkWords: ['charger', 'adapter', 'cable', 'case', 'remote'] },
  { q: 'ssd drive', must: ['ssd', 'drive'], junkWords: ['cable', 'adapter', 'case', 'screwdriver'] },
  { q: 'filament', must: ['filament'], junkWords: ['printer', 'nozzle', 'extruder', 'bed', 'plate'] },
];
function classify(title, spec) {
  const t = String(title || '').toLowerCase();
  if (spec.junkWords.some((w) => t.includes(w))) return 'junk';
  if (!spec.must.some((w) => new RegExp('\\b' + w.replace(/[^a-z0-9]/g, '') + 's?\\b').test(t))) return 'junk';
  return 'ok';
}
const results = {};
for (const spec of QUERIES) {
  const t1 = Date.now();
  const found = FI.searchIndex(spec.q, index, 8);
  const ms = Date.now() - t1;
  const items = found.map((e) => {
    const offer = (e.offers && e.offers[0]) || {};
    return { title: e.title, store: offer.store || '', category: e.category, url: offer.url || '', verdict: classify(e.title, spec) };
  });
  const junk = items.filter((i) => i.verdict === 'junk').length;
  results[spec.q] = { total: found.length, junk, ok: found.length - junk, ms, items };
  console.log(`QUERY "${spec.q}": ${found.length} results, ${junk} junk, ${ms}ms`);
  for (const i of items) console.log(`  [${i.verdict}] [${i.store}] ${i.title} — ${i.category}`);
}

const summary = {
  generatedAt: new Date().toISOString(),
  feeds: ['CJ Electronic Express (4,875 rows)', 'CJ Tech For Less (4,137 rows)', 'CJ Creality US (1,781 rows)'],
  mergedRows: ee.length + tfl.length + cr.length,
  crossFeedSharedTitles: shared,
  indexStats: FI.indexStats(index),
  indexHasNoPrices: FI.indexHasNoPrices(index),
  queries: results,
  notes: [
    'TFL: 5,242 raw rows -> 4,137 unique ids (1,105 exact duplicate rows in the feed). Creality US: 2,151 raw -> 1,781 unique (370 duplicates). EE: 6,338 raw -> 4,875 unique (1,463 duplicates).',
    'Ranking NOT fixed (deferred by user direction): singular/plural, substring matching, category-aware scoring gaps remain.',
    'Prices are never stored in the index; the live worker re-checks prices on the store page via enrich().',
  ],
};
writeFileSync(join(HERE, 'test-cj-batch1-load-results.json'), JSON.stringify(summary, null, 2));
console.log('SUMMARY WRITTEN: tests/test-cj-batch1-load-results.json');
