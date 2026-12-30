// AIN Shop test 143: the score sheet for the 50 no-food items (Dec 29) and the
// per-category typed set. Same grading as score-sheet-142 (gradeAnswer).
// Sets: fifty = tests/items-50-143.json (offline + replay of the real test-142 top rows),
//       cats  = tests/categories-143.json (10 typed items per category, offline),
//       plus the 142 sets (items, forty, unseen) when asked.
// Modes: offline = the REAL _worker.js /api/shop/search over the local catalogue copy,
//        every outside network call refused (0 cents). replay = the recorded rows put
//        through the real final chain (finalizeList).
// Usage: node tests/score-sheet-143.mjs [--root=DIR] [--sets=fifty,cats] [--modes=offline,replay] [--out=FILE] [--verbose] [--cat=books]
// Typed / offline only — NOT proof from a phone.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { makeEnv } from './run-search-300.mjs';
import { gradeAnswer } from './score-sheet-142.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const args = Object.fromEntries(process.argv.slice(2).map((a) => { const m = a.match(/^--([^=]+)=?(.*)$/); return m ? [m[1], m[2] === '' ? true : m[2]] : [a, true]; }));
const H = path.resolve(HERE, '../../../hidden_files/catalog-labels-2026-12-23');
const CATALOG = args.catalog || path.join(H, 'catalog.sqlite');
const LABELS = args['no-labels'] ? null : (args.labels && args.labels !== true ? args.labels : path.join(H, 'labels.sqlite'));
const ROOT = path.resolve(args.root && args.root !== true ? args.root : path.join(HERE, '..'));
const SET_FILES = { fifty: 'items-50-143.json', cats: 'categories-143.json', items: 'items-25.json', forty: 'search-40.json', unseen: 'unseen-25.json' };
const load = (f) => JSON.parse(fs.readFileSync(path.join(HERE, f), 'utf8')).cases;

export function summarize(rows) {
  const n = rows.length, c = (k) => rows.filter((r) => r[k]).length;
  const ms = rows.map((r) => r.ms).filter((x) => typeof x === 'number').sort((a, b) => a - b);
  const S = { cases: n, top_right: c('top_right'), top3_right: c('top3_right'), wrong_conf: c('wrong_conf'), honest_not_right: rows.filter((r) => r.honest && !r.top_right).length, pass: c('pass'), priced_top: c('priced_top'), price_ok: c('price_ok'), luxury_top: c('luxury_top'), nothing: rows.filter((r) => !r.n).length, errors: rows.filter((r) => r.status && r.status >= 500).length, rules_said: rows.filter((r) => r.cat_rules).length, cents: rows.reduce((a, r) => a + (r.cents || 0), 0) };
  if (ms.length) { S.ms_median = ms[Math.floor(ms.length / 2)]; S.ms_p90 = ms[Math.min(ms.length - 1, Math.floor(ms.length * 0.9))]; S.ms_max = ms[ms.length - 1]; }
  const by = {}; for (const r of rows) { const b = by[r.cat] || (by[r.cat] = { n: 0, top_right: 0, wrong_conf: 0, honest: 0, rules: 0 }); b.n++; if (r.top_right) b.top_right++; if (r.wrong_conf) b.wrong_conf++; if (r.honest && !r.top_right) b.honest++; if (r.cat_rules) b.rules++; }
  S.by_cat = by;
  return S;
}
async function offline(W, cases, verbose) {
  const env = makeEnv(CATALOG, LABELS);
  let net = 0; const realFetch = globalThis.fetch;
  globalThis.fetch = async () => { net++; throw new Error('offline score sheet: network refused'); };
  const rows = [];
  try {
    for (const c of cases) {
      const waits = [];
      const ctx = { waitUntil: (p) => waits.push(Promise.resolve(p).catch(() => {})), passThroughOnException() {} };
      const req = new Request('https://test.local/api/shop/search', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ query: c.q, country: 'US' }) });
      const t0 = Date.now();
      let j = null, status = 0;
      try { const r = await W.default.fetch(req, env, ctx); status = r.status; j = await r.json().catch(() => null); } catch (e) { j = { error: String(e && e.message || e) }; status = 599; }
      const ms = Date.now() - t0;
      await Promise.race([Promise.all(waits), new Promise((r) => setTimeout(r, 50))]);
      const g = gradeAnswer(c, j || {});
      const cr = j && j.category_rules;
      const row = Object.assign({ id: c.id, cat: c.cat, q: c.q, ms, status, cents: (j && j.cents) || 0, error: (j && j.error) || null, category: (cr && cr.category) || null, cat_rules: !!(cr && cr.say), cat_say: (cr && cr.say) || null, ask: (cr && cr.ask) || null }, g);
      rows.push(row);
      if (verbose) console.log(c.id, row.top_right ? 'RIGHT' : row.wrong_conf ? 'WRONG-CONF' : row.honest ? 'honest' : 'wrong', c.q, '|', status, row.n, row.why, row.top_check || '', '|', row.top[0] || '', row.say ? ' [' + row.say + ']' : '', row.category ? '{' + row.category + '}' : '', ms + 'ms');
    }
  } finally { globalThis.fetch = realFetch; }
  return { rows, network_calls_refused: net };
}
async function replay(W, cases, verbose) {
  const rows = [];
  for (const c of cases) {
    if (!Array.isArray(c.replay)) continue;
    const j = { query: { query: c.q }, products: c.replay.map((p) => Object.assign({}, p)), total: c.replay.length };
    if (j.products.length && typeof W.finalizeList === 'function') W.finalizeList(j, c.q, {}, false);
    const g = gradeAnswer(c, j);
    const row = Object.assign({ id: c.id, cat: c.cat, q: c.q }, g);
    rows.push(row);
    if (verbose) console.log('replay', c.id, row.top_right ? 'RIGHT' : row.wrong_conf ? 'WRONG-CONF' : row.honest ? 'honest' : 'wrong', c.q, '|', row.why, row.top_check || '', '|', row.top[0] || '', row.say ? ' [' + row.say + ']' : '');
  }
  return { rows };
}
export async function scoreSheet(o = {}) {
  const root = o.root || ROOT;
  const W = await import(pathToFileURL(path.join(root, '_worker.js')).href);
  const out = { root, made: new Date().toISOString(), sets: {} };
  for (const set of o.sets) {
    let cases = load(SET_FILES[set]);
    if (o.cat) cases = cases.filter((c) => c.cat === o.cat);
    out.sets[set] = {};
    for (const mode of o.modes) {
      if (mode === 'replay' && !cases.some((c) => Array.isArray(c.replay))) continue;
      const r = mode === 'offline' ? await offline(W, cases, o.verbose) : await replay(W, cases, o.verbose);
      out.sets[set][mode] = { summary: Object.assign(summarize(r.rows), r.network_calls_refused != null ? { network_calls_refused: r.network_calls_refused } : {}), rows: r.rows };
    }
  }
  return out;
}
if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  const r = await scoreSheet({ verbose: !!args.verbose, sets: String(args.sets || 'fifty,cats').split(','), modes: String(args.modes || 'offline,replay').split(','), cat: args.cat && args.cat !== true ? args.cat : null });
  if (args.out) fs.writeFileSync(args.out, JSON.stringify(r, null, 1));
  const brief = {}; for (const [s, m] of Object.entries(r.sets)) for (const [k, v] of Object.entries(m)) { const x = Object.assign({}, v.summary); if (!args['by-cat']) delete x.by_cat; brief[s + '/' + k] = x; }
  console.log(JSON.stringify(brief, null, 1));
}
