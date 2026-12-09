// Build ONE per-feed index asset from a merged feed file, using the
// same feedindex.js load path as the test.
// Run: node tests/build-cj-feed-index.mjs <merged-rows.json> <network> <store> <out-asset-path>
// Example: node tests/build-cj-feed-index.mjs cj-tech-for-less-merged.json CJ "Tech For Less" ../../ain-shop-shared/web/feed-cj-tfl.json
// Output: a feedindex index object (identity entries only: title /
// brand / category / offers with store + url + image). NO prices, NO
// stock, NO descriptions — by construction (feedindex.toIdentity
// strips them). One asset per feed: each stays small enough to push
// alone, and the worker loads all listed feed assets and merges them
// in memory (see FEED_INDEX_PATHS in _worker.js), so a new batch is a
// new asset file, never a rebuild of a giant combined file.
// Deterministic output: fixed createdAt so rebuilds are byte-stable.
// No credentials. No network.
import * as FI from '../site/feedindex.js';
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join, resolve } from 'node:path';

const HERE = dirname(fileURLToPath(import.meta.url));
const [rowsFile, network, store, outPath] = process.argv.slice(2);
if (!rowsFile || !network || !store || !outPath) {
  console.error('usage: node tests/build-cj-feed-index.mjs <merged-rows.json> <network> <store> <out-asset-path>');
  process.exit(2);
}
const rows = JSON.parse(readFileSync(join(HERE, rowsFile), 'utf8'));
const index = FI.createIndex();
const res = FI.addFeedRows(index, rows, { network, store });
console.log('load:', JSON.stringify(res));
console.log('stats:', JSON.stringify(FI.indexStats(index)));
console.log('index holds no prices:', FI.indexHasNoPrices(index));
if (!FI.indexHasNoPrices(index)) throw new Error('index holds a price — refusing to write');
index.createdAt = 1796793600000;
for (const f of index.feeds) f.loadedAt = 1796793600000;
for (const e of Object.values(index.entries)) { e.firstSeen = 1796793600000; e.lastSeen = 1796793600000; }
const out = resolve(HERE, outPath);
writeFileSync(out, JSON.stringify(index));
console.log('WROTE:', out, '(' + Buffer.byteLength(JSON.stringify(index)) + ' bytes, ' + Object.keys(index.entries).length + ' identities)');
