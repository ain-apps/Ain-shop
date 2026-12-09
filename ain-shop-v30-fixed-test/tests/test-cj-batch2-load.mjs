// Load CJ Batch 1 + Batch 2 (all 43 feeds) into ONE test-copy index —
// the same merge the worker does in memory from the per-feed assets —
// and run the standard test queries plus in-feed queries for Batch 2.
// Run: node tests/test-cj-batch2-load.mjs
// Prices are never stored in the index — re-checked live by the
// worker's enrich() at search time. No network. No credentials.
import * as FI from '../site/feedindex.js';
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const HERE = dirname(fileURLToPath(import.meta.url));
function loadRows(file) { return JSON.parse(readFileSync(join(HERE, file), 'utf8')); }

const FEEDS = [
  ['cj-electronic-express-merged.json', 'Electronic Express'],
  ['cj-tech-for-less-merged.json', 'Tech For Less'],
  ['cj-creality-us-merged.json', 'Creality'],
  ['cj-torras-enus-merged.json', 'Torras'],
  ['cj-torras-us-merged.json', 'Torras'],
  ['cj-ugreen-us-merged.json', 'Ugreen'],
  ['cj-ugreen-nas-merged.json', 'Ugreen'],
  ['cj-aurzen-merged.json', 'Aurzen'],
  ['cj-horow-us-merged.json', 'HOROW'],
  ['cj-homsee-merged.json', 'Homsee'],
  ['cj-click-grow-merged.json', 'Click & Grow'],
  ['cj-aootek-merged.json', 'Aootek'],
  ['cj-switchbot-us-merged.json', 'SwitchBot'],
  ['cj-mova-us-merged.json', 'MOVA'],
  ['cj-xsense-us-merged.json', 'X-Sense'],
  ['cj-topoak-merged.json', 'TOPOAK'],
  ['cj-fufu-gaga-merged.json', 'FUFU&GAGA'],
  ['cj-kincmo-merged.json', 'Kincmo'],
  ['cj-nortiv8-merged.json', 'Nortiv 8'],
  ['cj-bruno-marc-merged.json', 'Bruno Marc'],
  ['cj-allswift-merged.json', 'ALLSWIFT'],
  ['cj-destira-merged.json', 'Destira'],
  ['cj-watchgang-merged.json', 'Watch Gang'],
  ['cj-jeulia-merged.json', 'Jeulia'],
  ['cj-cashmere-merged.json', 'Cashmere Boutique'],
  ['cj-durango-merged.json', 'DurangoBoots'],
  ['cj-vy-jewelry-merged.json', 'VY Jewelry'],
  ['cj-fragranceshop-merged.json', 'FragranceShop'],
  ['cj-perfumania-merged.json', 'Perfumania'],
  ['cj-unice-seo-merged.json', 'UNice'],
  ['cj-amore-mall-merged.json', 'Amore Mall'],
  ['cj-unice-merged.json', 'UNice'],
  ['cj-rse-bgmgirl-merged.json', 'RSE BGMgirl'],
  ['cj-rse-iseehair-merged.json', 'RSE iseehair'],
  ['cj-gamefly-rentals-merged.json', 'GameFly Rentals'],
  ['cj-gamefly-sales-merged.json', 'GameFly Sales'],
  ['cj-diecast-merged.json', 'Diecast'],
  ['cj-yuplay-merged.json', 'YUPLAY'],
  ['cj-bc-babycare-merged.json', 'Bc Babycare'],
  ['cj-soccergarage-merged.json', 'SoccerGarage'],
  ['cj-puma-golf-merged.json', 'Puma Golf'],
  ['cj-cobra-golf-merged.json', 'Cobra Golf'],
  ['cj-pinemeadow-merged.json', 'Pinemeadow Golf'],
];
const loaded = FEEDS.map(([f, store]) => ({ rows: loadRows(f), store, file: f }));
let totalRows = 0;
for (const l of loaded) totalRows += l.rows.length;
console.log('feeds:', loaded.length, '| total merged rows:', totalRows);

const index = FI.createIndex();
const t0 = Date.now();
for (const l of loaded) console.log(l.store, JSON.stringify(FI.addFeedRows(index, l.rows, { network: 'CJ', store: l.store })));
console.log('load ms:', Date.now() - t0, '| stats:', JSON.stringify(FI.indexStats(index)));
console.log('index holds no prices:', FI.indexHasNoPrices(index));
console.log('heap MB after load:', (process.memoryUsage().heapUsed / 1048576).toFixed(1));

const QUERIES = [
  // standard queries (must not regress vs Batch 1)
  { q: 'baby bottles', must: ['bottle'], junkWords: ['warmer', 'brush', 'drying', 'rack', 'steriliz', 'cleaner', 'teether', 'pacifier', 'nipple', 'bib', 'spoon', 'bowl', 'cup', 'sippy', 'toy', 'blanket', 'soap', 'lotion'] },
  { q: 'bras', must: ['bra'], junkWords: ['hipster', 'thong', 'panty', 'panties', 'brief', 'underwear', 'tank', 'camisole', 'cami', 'sleep', 'lounge', 'robe', 'slip', 'shapewear', 'swim', 'frypan', 'pan', 'organizer', 'candy'] },
  { q: "men's socks size 10", must: ['sock'], junkWords: ['shoe', 'slipper', 'hat', 'glove', 'scarf', 'underwear', 'bra', 'shirt', 'pant', 'jacket'] },
  { q: 'drywall screws', must: ['screw'], junkWords: ['driver', 'drill', 'bit', 'anchor', 'nail', 'bolt', 'washer', 'glue', 'tape', 'saw'] },
  { q: 'shoes', must: ['shoe', 'sneaker', 'boot', 'sandal', 'loafer', 'slipper', 'runner'], junkWords: ['sock', 'insole', 'lace', 'cleaner', 'spray', 'bag', 'hat', 'shirt'] },
  { q: 'headphones', must: ['headphone', 'earbud', 'earphone'], junkWords: ['case', 'adapter', 'cable', 'charger'] },
  { q: '3d printer', must: ['printer'], junkWords: ['ink', 'paper', 'toner', 'cartridge', 'cable'] },
  // Batch 2 in-feed queries (one per category + spot checks)
  { q: 'phone case', must: ['case'], junkWords: [] },
  { q: 'toilet', must: ['toilet'], junkWords: ['seat', 'paper', 'brush', 'cleaner'] },
  { q: 'dining table', must: ['table'], junkWords: ['cloth', 'lamp', 'chair'] },
  { q: 'sneakers', must: ['sneaker', 'shoe'], junkWords: ['sock', 'lace', 'cleaner'] },
  { q: 'wedding ring', must: ['ring'], junkWords: ['box', 'holder', 'cleaner'] },
  { q: 'perfume', must: ['perfume', 'fragrance', 'cologne'], junkWords: ['candle', 'lotion', 'soap'] },
  { q: 'wig', must: ['wig'], junkWords: ['cap', 'stand', 'brush'] },
  { q: 'video game', must: ['game'], junkWords: ['chair', 'controller', 'headset'] },
  { q: 'diecast car', must: ['diecast', 'car'], junkWords: ['track', 'garage'] },
  { q: 'soccer jersey', must: ['jersey', 'soccer'], junkWords: ['ball', 'sock', 'shorts'] },
  { q: 'golf driver', must: ['driver'], junkWords: ['glove', 'bag', 'ball', 'tee'] },
  { q: 'golf shoes', must: ['shoe'], junkWords: ['sock', 'glove', 'bag'] },
  { q: 'projector', must: ['projector'], junkWords: ['screen', 'mount', 'cable'] },
  { q: 'baby stroller', must: ['stroller'], junkWords: ['toy', 'blanket'] },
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
  feeds: loaded.map((l) => `${l.store} (${l.rows.length} rows)`),
  mergedRows: totalRows,
  indexStats: FI.indexStats(index),
  indexHasNoPrices: FI.indexHasNoPrices(index),
  queries: results,
};
writeFileSync(join(HERE, 'test-cj-batch2-load-results.json'), JSON.stringify(summary, null, 2));
console.log('SUMMARY WRITTEN: tests/test-cj-batch2-load-results.json');
