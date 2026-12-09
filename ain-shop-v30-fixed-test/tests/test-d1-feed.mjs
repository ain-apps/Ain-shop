// D1 feed search test (Dec 9, 2026): feedMatchesForD1 must return the SAME
// results as the file-index path (feedMatchesFor over the merged feed JSONs)
// on the same corpus — D1 is a storage change, not a ranking change.
// Loose candidates the ranking passes (e.g. water bottles for 'baby
// bottles' when the corpus holds no real ones) are filtered downstream by
// filterWithCore in the real pipeline, exactly like the file path.
// No live D1, no network. Run: node tests/test-d1-feed.mjs
import { readFileSync } from 'node:fs';
import { feedMatchesForD1 } from '../site/_worker.js';
import { searchIndex } from '../site/feedindex.js';

function norm(s) { return String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim().replace(/\s+/g, ' '); }
const WEB = new URL('../../ain-shop-shared/web/', import.meta.url).pathname;
const FEEDS = ['feed-cj-ee.json', 'feed-cj-perfumania.json', 'feed-cj-diecast.json', 'feed-cj-fragranceshop.json'];

// The rows the loader writes, and the merged file index — same corpus.
const rows = [];
const fileIndex = { version: 1, createdAt: 0, feeds: [], entries: {} };
for (const f of FEEDS) {
  const j = JSON.parse(readFileSync(WEB + f, 'utf8'));
  for (const [k, e] of Object.entries(j.entries || {})) {
    const offers = (e.offers || []).filter((o) => o && /^https?:\/\//.test(String(o.url || '')))
      .map((o) => ({ store: String(o.store || ''), network: String(o.network || ''), url: String(o.url || '').replace(/^http:\/\//, 'https://'), image: String(o.image || '') }));
    if (!e.title || !offers.length) continue;
    rows.push({ id: k, title: e.title, brand: e.brand || '', category: e.category || '', keywords: ' ' + norm(e.title) + ' ', offers: JSON.stringify(offers), networks: (e.networks || []).join(',') });
    const ex = fileIndex.entries[k];
    if (ex) { for (const o of (e.offers || [])) if (!ex.offers.some((x) => x.url === o.url)) ex.offers.push(o); }
    else fileIndex.entries[k] = e;
  }
}
const byId = new Map();
for (const r of rows) {
  const ex = byId.get(r.id);
  if (!ex) { byId.set(r.id, r); continue; }
  const have = JSON.parse(ex.offers);
  for (const o of JSON.parse(r.offers)) if (!have.some((x) => x.url === o.url)) have.push(o);
  ex.offers = JSON.stringify(have);
}
const PRODUCTS = [...byId.values()];
console.log('corpus products:', PRODUCTS.length, 'file index identities:', Object.keys(fileIndex.entries).length);

function likeMatch(text, pattern) {
  const parts = pattern.split('%');
  if (parts.length === 1) return text === pattern;
  let pos = 0;
  if (parts[0] !== '') { if (!text.startsWith(parts[0])) return false; pos = parts[0].length; }
  for (let i = 1; i < parts.length - 1; i++) {
    const p = parts[i]; if (!p) continue;
    const idx = text.indexOf(p, pos); if (idx < 0) return false; pos = idx + p.length;
  }
  const last = parts[parts.length - 1];
  if (last !== '') return text.endsWith(last) && text.lastIndexOf(last) >= pos;
  return true;
}
const fakeDb = {
  prepare(sql) {
    // Evaluate the worker's grouped WHERE: parenthesised groups of
    // (LIKE ? OR LIKE ?), joined by AND or OR at the top level, plus an
    // optional ORDER BY (count) DESC. Params are positional: WHERE first,
    // then ORDER BY repeats the same values — only the WHERE params count.
    const wherePart = sql.split('ORDER BY')[0];
    const groupTexts = [...wherePart.matchAll(/\(([^()]+)\)/g)].map((m) => m[1]);
    const topOp = /\)\s+AND\s+\(/.test(wherePart) ? 'AND' : 'OR';
    const likeCount = groupTexts.reduce((n, g) => n + (g.match(/keywords LIKE \?/g) || []).length, 0);
    const hasOrder = /ORDER BY/.test(sql);
    return {
      bind(...params) {
        return {
          async all() {
            const wp = params.slice(0, likeCount);
            const groupHits = (r) => {
              let pi = 0;
              return groupTexts.map((g) => {
                const k = (g.match(/keywords LIKE \?/g) || []).length;
                const pats = wp.slice(pi, pi + k); pi += k;
                return pats.some((p) => likeMatch(r.keywords, p));
              });
            };
            let results = PRODUCTS.filter((r) => {
              const hits = groupHits(r);
              return topOp === 'AND' ? hits.every(Boolean) : hits.some(Boolean);
            });
            if (hasOrder) {
              // ORDER BY match-count DESC, stable (array order = rowid order).
              results = results.map((r, i) => ({ r, c: groupHits(r).filter(Boolean).length, i }))
                .sort((a, b) => b.c - a.c || a.i - b.i).map((x) => x.r);
            }
            return { results: results.slice(0, 300) };
          },
        };
      },
    };
  },
};
const env = { BAIN_DB: fakeDb };

const QUERIES = ['bras', 'baby bottles', "men's socks size 10", 'perfume', 'diecast cars', 'headphones', 'laptop', 'refrigerator'];
let pass = 0, fail = 0;
for (const q of QUERIES) {
  const d1 = await feedMatchesForD1(q, env, 8);
  const oldEntries = searchIndex(q, fileIndex, 8);
  const oldTitles = oldEntries.map((e) => e.title);
  const d1Titles = (d1 || []).map((p) => p.title);
  // Same SET of top candidates, and the same top-ranked item. Exact order
  // of equal-score ties may differ: the D1 pool orders phase-2 rows by
  // matched-word count (better retrieval), the file path by input order.
  // The downstream core re-ranks by its own verdict either way.
  const sameSet = d1Titles.length === oldTitles.length && d1Titles.every((t) => oldTitles.includes(t));
  const sameTop = d1Titles[0] === oldTitles[0];
  const same = sameSet && sameTop;
  console.log(`${same ? 'PASS' : 'FAIL'} ${q}: D1 ${d1Titles.length} vs file ${oldTitles.length}${same ? '' : ' — D1: ' + d1Titles.slice(0, 3).join(' | ') + ' || file: ' + oldTitles.slice(0, 3).join(' | ')}`);
  if (same) pass++; else fail++;
}
const noDb = await feedMatchesForD1('bras', {}, 8);
console.log(noDb === null ? 'PASS no-db returns null' : `FAIL no-db returned ${JSON.stringify(noDb)}`);
if (noDb === null) pass++; else fail++;
console.log(`test-d1-feed: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
