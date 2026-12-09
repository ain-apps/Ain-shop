// Build the shippable CJ Electronic Express index asset from the merged
// feed file, using the same feedindex.js load path as the test.
// Run: node tests/build-cj-ee-index.mjs
// Output: ../ain-shop-shared/web/feed-cj-ee.json — the feedindex index
// object (identity entries only: title / brand / category / offers with
// store + url + image). NO prices, NO stock, NO descriptions — by
// construction (feedindex.toIdentity strips them).
// The live worker loads this file from its own static assets
// (env.ASSETS) and searches it in memory; prices are re-checked live
// on the store page at search time. No credentials. No network.
import * as FI from '../site/feedindex.js';
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const HERE = dirname(fileURLToPath(import.meta.url));
const OUT = join(HERE, '..', '..', 'ain-shop-shared', 'web', 'feed-cj-ee.json');

const rows = JSON.parse(readFileSync(join(HERE, 'cj-electronic-express-merged.json'), 'utf8'));
const index = FI.createIndex();
const res = FI.addFeedRows(index, rows, { network: 'CJ', store: 'Electronic Express' });
console.log('load:', JSON.stringify(res));
console.log('stats:', JSON.stringify(FI.indexStats(index)));
console.log('index holds no prices:', FI.indexHasNoPrices(index));
if (!FI.indexHasNoPrices(index)) throw new Error('index holds a price — refusing to write');
// Deterministic output: fixed createdAt so rebuilds are byte-stable.
index.createdAt = 1796793600000;
for (const f of index.feeds) f.loadedAt = 1796793600000;
for (const e of Object.values(index.entries)) { e.firstSeen = 1796793600000; e.lastSeen = 1796793600000; }
writeFileSync(OUT, JSON.stringify(index));
const bytes = Buffer.byteLength(JSON.stringify(index));
console.log('WROTE:', OUT, '(' + bytes + ' bytes, ' + Object.keys(index.entries).length + ' identities)');
