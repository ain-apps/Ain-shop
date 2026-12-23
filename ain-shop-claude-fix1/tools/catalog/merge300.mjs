// Merge shard result files of run-search-300 into one, recompute the summary.
import fs from 'node:fs';
import { summarize } from '../../tests/run-search-300.mjs';
const [out, ...files] = process.argv.slice(2);
const all = []; let meta = null;
for (const f of files) { const j = JSON.parse(fs.readFileSync(f, 'utf8')); all.push(...j.results); meta = meta || j.summary; }
all.sort((a, b) => a.id.localeCompare(b.id));
const S = summarize(all); S.method = meta.method; S.search = meta.search; S.shards = files.length;
fs.writeFileSync(out, JSON.stringify({ summary: S, results: all }, null, 1));
console.log(JSON.stringify(Object.fromEntries(Object.entries(S).filter(([k]) => k !== 'by_group')), null, 1));
