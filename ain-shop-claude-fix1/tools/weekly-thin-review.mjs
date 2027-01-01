// AIN Shop test 148 (Rule 8) — the WEEKLY REVIEW sheet for thin searches. READ-ONLY.
// Input: worker log lines (Cloudflare Workers Logs export / `wrangler tail` output), one JSON per line, on stdin or as file arguments.
//   node tools/weekly-thin-review.mjs logs.txt > review.md
// It groups every `thin_search` line by the words involved and sorts them unit / synonym / brand / noise, then prints a sheet with an
// "approve?" box per proposed change and a ready-to-paste saved-test entry for each query. A PERSON approves each change.
// This tool NEVER edits a rule, a word list, a threshold or a test file: nothing is automatic.
import fs from 'node:fs';
const files = process.argv.slice(2);
const text = files.length ? files.map((f) => fs.readFileSync(f, 'utf8')).join('\n') : fs.readFileSync(0, 'utf8');
const recs = [];
for (const line of text.split('\n')) {
  const i = line.indexOf('{"thin_search"');
  if (i < 0) continue;
  try { const o = JSON.parse(line.slice(i)); if (o.thin_search) recs.push(o.thin_search); } catch (e) { /* a cut line */ }
}
const byClass = { unit: new Map(), synonym: new Map(), brand: new Map(), model: new Map(), noise: new Map() };
for (const r of recs) for (const [w, c] of Object.entries(r.words || {})) { const m = byClass[c] || byClass.noise; m.set(w, (m.get(w) || []).concat(r.q)); }
const out = [];
out.push('# Weekly thin-search review (' + recs.length + ' thin searches)');
out.push('Nothing below is applied. Tick "approve" by hand; a developer then makes each approved change and adds the query as a saved test.\n');
const advice = { unit: 'Unit / spec word: should rank only, never drop. Approve = confirm it is in the unit table (rules148.js).', synonym: 'Synonym / abbreviation: approve = add the pair to SHARED_SYNONYMS (rules148.js).', brand: 'Brand: approve = confirm it is a must-match brand.', model: 'Model code: approve = confirm it must match.', noise: 'Unknown word: stays rank-only. Approve only if it is really a brand (then add it) or a real synonym.' };
for (const c of ['unit', 'synonym', 'brand', 'model', 'noise']) {
  const m = byClass[c];
  out.push('## ' + c + ' (' + m.size + ' words)\n' + advice[c]);
  for (const [w, qs] of [...m.entries()].sort((a, b) => b[1].length - a[1].length).slice(0, 40)) out.push('- [ ] approve  **' + w + '**  x' + qs.length + '  e.g. "' + qs[0] + '"');
  out.push('');
}
out.push('## Saved-test candidates (paste into tests/saved-thin-queries.json after a person approves)');
for (const r of recs.slice(0, 60)) out.push('    { "q": ' + JSON.stringify(r.q) + ', "why": "thin search (' + r.n + ' results; dropped: ' + Object.keys(r.dropped || {}).join(', ') + ')", "min_results": 3, "never_must": [], "rule": 8 },');
console.log(out.join('\n'));
