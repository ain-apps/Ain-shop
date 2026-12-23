// Try the label search on a local labels.sqlite. Usage: node tools/catalog/labelsearch-cli.mjs labels.sqlite "query"
import { DatabaseSync } from 'node:sqlite';
import { labelsCandidates } from '../../labelsearch.js';
const d = new DatabaseSync(process.argv[2], { readOnly: true });
const db = { prepare(sql) { const st = d.prepare(sql); let a = []; const o = { bind(...x) { a = x; return o; }, async all() { return { results: st.all(...a) }; }, async first() { return st.get(...a) || null; } }; return o; } };
const r = await labelsCandidates(process.argv[3], { BAIN_DB_LABELS: db }, 10);
console.log(JSON.stringify(r && r.labelRequest), (r || []).slice(0, 4).map((p) => [p.title.slice(0, 55), p.label.type, p.label.gender].join(' / ')).join(' || '));
