// Load the merged CJ Electronic Express feed into the test-copy index
// and run the standard test queries + in-feed queries.
// Run: node tests/test-cj-ee-load.mjs
// No ranking fixes here (user direction: keep pulling feeds; ranking
// stays deferred). Prices are never stored in the index — re-checked
// live by the worker's enrich() at search time. No network except
// none: this script reads only local files. No credentials.
import * as FI from '../site/feedindex.js';
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const HERE = dirname(fileURLToPath(import.meta.url));
const rows = JSON.parse(readFileSync(join(HERE, 'cj-electronic-express-merged.json'), 'utf8'));
console.log('merged rows:', rows.length);

const index = FI.createIndex();
const t0 = Date.now();
const res = FI.addFeedRows(index, rows, { network: 'CJ', store: 'Electronic Express' });
console.log('load:', JSON.stringify(res), 'ms:', Date.now() - t0);
console.log('stats:', JSON.stringify(FI.indexStats(index)));
console.log('index holds no prices:', FI.indexHasNoPrices(index));

// Same junk heuristic as the pilot (test-feed-pilot.mjs): junk = not
// the thing asked for. Titles are printed for hand verification.
const QUERIES = [
  { q: 'baby bottles', must: ['bottle'], junkWords: ['warmer', 'brush', 'drying', 'rack', 'steriliz', 'cleaner', 'teether', 'pacifier', 'nipple', 'bib', 'spoon', 'bowl', 'cup', 'sippy', 'toy', 'blanket', 'soap', 'lotion'] },
  { q: 'bras', must: ['bra'], junkWords: ['hipster', 'thong', 'panty', 'panties', 'brief', 'underwear', 'tank', 'camisole', 'cami', 'sleep', 'lounge', 'robe', 'slip', 'shapewear', 'swim', 'frypan', 'pan', 'organizer', 'candy'] },
  { q: "men's socks size 10", must: ['sock'], junkWords: ['shoe', 'slipper', 'hat', 'glove', 'scarf', 'underwear', 'bra', 'shirt', 'pant', 'jacket'] },
  { q: 'drywall screws', must: ['screw'], junkWords: ['driver', 'drill', 'bit', 'anchor', 'nail', 'bolt', 'washer', 'glue', 'tape', 'saw'] },
  { q: 'shoes', must: ['shoe', 'sneaker', 'boot', 'sandal', 'loafer', 'slipper', 'runner'], junkWords: ['sock', 'insole', 'lace', 'cleaner', 'spray', 'bag', 'hat', 'shirt'] },
  { q: 'lamps', must: ['lamp'], junkWords: ['bulb', 'shade', 'cord', 'switch', 'fixture', 'candle', 'lantern'] },
  // In-feed queries: what this electronics/appliance feed actually sells.
  { q: 'television', must: ['tv', 'television'], junkWords: ['mount', 'stand', 'antenna', 'remote', 'cable', 'wall'] },
  { q: 'headphones', must: ['headphone', 'earbud', 'earphone'], junkWords: ['case', 'adapter', 'cable', 'charger'] },
  { q: 'refrigerator', must: ['refrigerator', 'fridge'], junkWords: ['filter', 'shelf', 'handle', 'drawer'] },
  { q: 'microwave', must: ['microwave'], junkWords: ['trim', 'kit', 'cart', 'stand'] },
];
function classify(title, spec) {
  const t = String(title || '').toLowerCase();
  if (spec.junkWords.some((w) => t.includes(w))) return 'junk';
  // Whole-word match for the thing itself, plural-tolerant ('headphone'
  // matches 'headphones', 'bra' matches 'bras' but NOT 'brass', 'lamp'
  // does not match 'clamps'). Substring matching is the known ranking
  // gap — the classifier must not repeat it.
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
    return { title: e.title, category: e.category, url: offer.url || '', verdict: classify(e.title, spec) };
  });
  const junk = items.filter((i) => i.verdict === 'junk').length;
  results[spec.q] = { total: found.length, junk, ok: found.length - junk, ms, items };
  console.log(`QUERY "${spec.q}": ${found.length} results, ${junk} junk, ${ms}ms`);
  for (const i of items) console.log(`  [${i.verdict}] ${i.title} — ${i.category}`);
}

const summary = {
  generatedAt: new Date().toISOString(),
  feed: 'CJ Electronic Express (advertiser 7227611, adId 17363598)',
  mergedRows: rows.length,
  indexStats: FI.indexStats(index),
  indexHasNoPrices: FI.indexHasNoPrices(index),
  queries: results,
  notes: [
    'Merged file holds 4,875 unique CJ product ids (6,338 raw rows; 1,463 exact duplicate rows in the feed itself).',
    '103 titles are shared by 2-4 products; feedindex keys identity on title+brand (no brand in CJ rows), so those merge into one identity with multiple offers.',
    'Ranking NOT fixed (deferred by user direction): singular/plural, substring matching, category-aware scoring gaps remain.',
    'Prices are never stored in the index; the live worker re-checks prices on the store page via enrich().',
    'Hand check: the 2 "drywall screws" hits are speaker stands WITH mounting screws (accessory match), not drywall screws — 0 real drywall screws in this feed.',
  ],
};
writeFileSync(join(HERE, 'test-cj-ee-load-results.json'), JSON.stringify(summary, null, 2));
console.log('SUMMARY WRITTEN: tests/test-cj-ee-load-results.json');
