// For every item case in tests/search-300.json: how many catalogue rows pass
// that case's own "right kind" judge (title/category regexes, gender, brand).
// 0 = the catalogue has no such item, so an honest "nothing" is correct.
// Usage: node tools/catalog/avail300.mjs CATALOG.sqlite OUT.json
import fs from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { judgeProduct } from '../../tests/run-search-300.mjs';
const [catalog, outFile] = process.argv.slice(2);
const cases = JSON.parse(fs.readFileSync(new URL('../../tests/search-300.json', import.meta.url))).cases.filter((c) => c.kind === 'item');
const db = new DatabaseSync(catalog, { readOnly: true });
const pre = cases.map((c) => ({ c, ok: new RegExp(c.ok, 'i'), n: 0, ex: [] }));
let rows = 0;
for (const r of db.prepare('SELECT title, brand, category, db FROM products').iterate()) {
  rows++;
  const t = String(r.title || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  const tc = t + ' ' + String(r.category || '').toLowerCase();
  for (const x of pre) {
    if (!x.ok.test(t) && !x.ok.test(tc)) continue;
    if (judgeProduct(x.c, r).ok) { x.n++; if (x.ex.length < 3) x.ex.push(r.title); }
  }
}
const out = {};
for (const x of pre) out[x.c.id] = { q: x.c.q, n: x.n, ex: x.ex };
fs.writeFileSync(outFile, JSON.stringify(out, null, 1));
console.log('rows', rows, 'cases', pre.length, 'in catalog', pre.filter((x) => x.n > 0).length, 'not in catalog', pre.filter((x) => !x.n).map((x) => x.c.q).join(' | '));
