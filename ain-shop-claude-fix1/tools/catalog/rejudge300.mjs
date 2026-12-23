// Re-grade saved run-search-300 results with the current judge (same judge for before and after).
// Usage: node tools/catalog/rejudge300.mjs in.json out.json
import fs from 'node:fs';
import { judgeProduct, summarize } from '../../tests/run-search-300.mjs';
const [inp, outp] = process.argv.slice(2);
const J = JSON.parse(fs.readFileSync(inp, 'utf8'));
const cases = Object.fromEntries(JSON.parse(fs.readFileSync(new URL('../../tests/search-300.json', import.meta.url), 'utf8')).cases.map((c) => [c.id, c]));
for (const r of J.results) {
  if (r.kind !== 'item') continue;
  const c = cases[r.id];
  const js = (r.top || []).map((p) => judgeProduct(c, p));
  r.first_ok = !!(js[0] && js[0].ok);
  r.top3_ok = js.some((x) => x.ok);
  r.first_why = js[0] ? (js[0].ok ? 'ok' : js[0].why) : (r.clarify ? 'asked' : 'nothing');
  r.wrong_yes = r.n > 0 && !r.first_ok;
}
const S = summarize(J.results); S.method = J.summary.method; S.search = J.summary.search; S.rejudged = new Date().toISOString();
fs.writeFileSync(outp, JSON.stringify({ summary: S, results: J.results }, null, 1));
console.log(JSON.stringify(Object.fromEntries(Object.entries(S).filter(([k]) => !['by_group', 'method'].includes(k)))));
