// Test 137 round 2: run one or more searches through the REAL _worker.js
// /api/shop/search against the local SQLite copy of the product DBs (same
// fake D1 as tests/run-search-300.mjs). Outside network is refused, so no
// whole-web leg and no cost. Prints the spoken line and the top rows.
//   node tools/offline-search.mjs "gift for wife" '{"query":"bananas and flour","recipe":"banana cake"}'
//   --labels=<labels.sqlite> to use the label search
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { makeEnv } from '../tests/run-search-300.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const argv = process.argv.slice(2);
const opt = Object.fromEntries(argv.filter((a) => a.startsWith('--')).map((a) => { const m = a.match(/^--([^=]+)=?(.*)$/); return [m[1], m[2] || true]; }));
const qs = argv.filter((a) => !a.startsWith('--'));
const CATALOG = opt.catalog || path.resolve(HERE, '../../../hidden_files/catalog-labels-2026-12-23/catalog.sqlite');

export async function offlineSearch(bodies, o = {}) {
  const W = await import('../_worker.js');
  const env = makeEnv(o.catalog || CATALOG, o.labels || null);
  const realFetch = globalThis.fetch;
  globalThis.fetch = async () => { throw new Error('offline: network refused'); };
  const out = [];
  try {
    for (const b of bodies) {
      const body = typeof b === 'string' ? { query: b, country: 'US' } : Object.assign({ country: 'US' }, b);
      const waits = [];
      const ctx = { waitUntil: (p) => waits.push(Promise.resolve(p).catch(() => {})), passThroughOnException() {} };
      const req = new Request('https://test.local/api/shop/search', { method: 'POST', headers: { 'content-type': 'application/json', origin: 'https://test.local' }, body: JSON.stringify(body) });
      const r = await W.default.fetch(req, env, ctx);
      const j = await r.json().catch(() => null);
      await Promise.race([Promise.all(waits), new Promise((res) => setTimeout(res, 50))]);
      out.push({ body, status: r.status, j });
    }
  } finally { globalThis.fetch = realFetch; }
  return out;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  const bodies = qs.map((q) => (q.trim().startsWith('{') ? JSON.parse(q) : q));
  const res = await offlineSearch(bodies, { labels: opt.labels && opt.labels !== true ? opt.labels : null });
  for (const x of res) {
    const j = x.j || {};
    console.log('== ' + JSON.stringify(x.body) + ' -> ' + x.status);
    if (j.say) console.log('   say: ' + String(j.say).slice(0, 400));
    if (j.multi) for (const g of j.results || []) console.log('   [' + g.asked + '] ' + (g.products || []).slice(0, 3).map((p) => p.title).join(' | '));
    else console.log('   ' + (j.products || []).slice(0, 6).map((p) => p.title + (p.store ? ' @' + p.store : '')).join('\n   '));
  }
}
