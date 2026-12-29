// Test 141 (rule 2): the FIXED 40-search result-quality set (tests/search-40.json),
// run before/after every build. Offline only: the REAL _worker.js
// /api/shop/search over the local SQLite copy of the catalogue (+ labels DB),
// every outside network call refused — no whole-web leg, no paid call, 0 cents.
// It measures what the server answers from its own databases; a phone answer
// also has the live web fill, which this cannot prove.
//
// Usage: node tests/run-search-40.mjs [--root=<web dir to test, default this tree>]
//          [--catalog=PATH] [--labels=PATH|--no-labels] [--out=FILE] [--verbose]
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { makeEnv, judgeProduct } from './run-search-300.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const args = Object.fromEntries(process.argv.slice(2).map((a) => { const m = a.match(/^--([^=]+)=?(.*)$/); return m ? [m[1], m[2] === '' ? true : m[2]] : [a, true]; }));
const H = path.resolve(HERE, '../../../hidden_files/catalog-labels-2026-12-23');
const CATALOG = args.catalog || path.join(H, 'catalog.sqlite');
const LABELS = args['no-labels'] ? null : (args.labels && args.labels !== true ? args.labels : path.join(H, 'labels.sqlite'));
const ROOT = path.resolve(args.root && args.root !== true ? args.root : path.join(HERE, '..'));
export const CASES = JSON.parse(fs.readFileSync(path.join(HERE, 'search-40.json'), 'utf8')).cases;

const fold = (s) => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
const KIDS_T = /\b(kids?|kid's|children'?s?|child|toddlers?|baby|babies|infants?|newborns?|youth|junior|juniors|little (?:girls?|boys?|kids?)|big (?:girls?|boys?|kids?)|girls?'?|boys?'?|boy's|girl's|preschool|\d+t|\d{1,2}\s?(?:y|yrs?|years?)|\d{1,2}-\d{1,2}\s?(?:y|yrs?|years?))\b/i;
// The age range a toy title states ("Ages 3+", "8-12 years", "14+", "for 3 years and up"), or null.
export function statedAges(title) {
  const t = fold(title);
  let m = t.match(/\bages?\s*(\d{1,2})\s*(?:-|to)\s*(\d{1,2})\b/) || t.match(/\b(\d{1,2})\s*(?:-|to)\s*(\d{1,2})\s*(?:years?|yrs?|y\/?o)\b/);
  if (m) return { min: +m[1], max: +m[2] };
  m = t.match(/\bages?\s*(\d{1,2})\s*\+/) || t.match(/\b(\d{1,2})\s*\+\s*(?:years?|yrs?|y\/?o)?\b/) || t.match(/\b(\d{1,2})\s*(?:years?|yrs?) (?:and|&) (?:up|older)\b/);
  if (m) return { min: +m[1], max: 99 };
  return null;
}
export function ageExcluded(title, age) {
  const a = statedAges(title);
  if (/\bchoking\b|\bsmall parts\b|not for (?:children|kids) under 3/i.test(String(title || '')) && age < 3) return true;
  return !!(a && (a.min > age || a.max < age));
}
export function judge40(c, products) {
  const p = products[0];
  const out = { checks: {} };
  if (!p) { out.first_ok = false; out.why = 'nothing'; return out; }
  const kc = { q: c.q, ok: c.ok || null, bad: c.bad || null, gender: c.gender || null };
  const jk = judgeProduct(kc, p);
  out.checks.kind = jk.ok ? 'ok' : jk.why;
  const t = fold(p.title);
  if (c.audience === 'adult') out.checks.audience = KIDS_T.test(t) ? 'kids first' : 'ok';
  if (c.audience === 'kids') out.checks.audience = KIDS_T.test(t) ? 'ok' : 'not kids';
  if (c.model) { const r = new RegExp(c.model, 'i'); const bad = products.slice(0, 3).filter((x) => !r.test(fold(x.title))).length; out.checks.model = bad ? bad + ' of top 3 not the model' : 'ok'; }
  if (c.age != null) { const bad = products.slice(0, 3).filter((x) => ageExcluded(x.title, c.age)).length; out.checks.age = bad ? bad + ' of top 3 outside age' : 'ok'; }
  if (c.allergy) { const r = new RegExp(c.allergy, 'i'); const bad = products.slice(0, 3).filter((x) => !r.test(fold(x.title + ' ' + (x.notes || ''))) && !x.allergy_unknown).length; out.checks.allergy = bad ? bad + ' of top 3 claim-free unknown, unflagged' : 'ok'; }
  out.first_ok = Object.values(out.checks).every((v) => v === 'ok');
  out.why = out.first_ok ? 'ok' : Object.entries(out.checks).filter(([, v]) => v !== 'ok').map(([k, v]) => k + ': ' + v).join('; ');
  return out;
}
function dupesTop5(products) {
  const seen = new Set(); let d = 0;
  for (const p of products.slice(0, 5)) { const k = fold(p.title).replace(/[^a-z0-9]+/g, ' ').trim().slice(0, 60); if (seen.has(k)) d++; seen.add(k); }
  return d;
}
export async function run40(o = {}) {
  const W = await import(pathToFileURL(path.join(o.root || ROOT, '_worker.js')).href);
  const env = makeEnv(o.catalog || CATALOG, o.labels === undefined ? LABELS : o.labels);
  let netCalls = 0;
  const realFetch = globalThis.fetch;
  globalThis.fetch = async () => { netCalls++; throw new Error('offline search-40: network refused'); };
  const out = [];
  try {
    for (const c of CASES) {
      const waits = [];
      const ctx = { waitUntil: (p) => waits.push(Promise.resolve(p).catch(() => {})), passThroughOnException() {} };
      const req = new Request('https://test.local/api/shop/search', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ query: c.q, country: 'US' }) });
      let j = null, status = 0;
      try { const r = await W.default.fetch(req, env, ctx); status = r.status; j = await r.json().catch(() => null); } catch (e) { j = { error: String(e && e.message || e) }; }
      await Promise.race([Promise.all(waits), new Promise((r) => setTimeout(r, 50))]);
      const products = j && Array.isArray(j.products) ? j.products : [];
      const clarify = !!(j && (j.command === 'clarify' || j.needs_type));
      const jr = judge40(c, products);
      const rec = { id: c.id, cat: c.cat, q: c.q, status, n: products.length, clarify, first_ok: jr.first_ok, why: clarify && !products.length ? 'asked a type question' : jr.why, checks: jr.checks,
        wrong_yes: products.length > 0 && !jr.first_ok, pass: jr.first_ok || ((c.not_in_catalog || clarify) && products.length === 0),
        priced_top3: products.slice(0, 3).filter((p) => p.price != null).length, unpriced_marked: products.filter((p) => p.price == null && p.price_status === 'not_shown').length, unpriced: products.filter((p) => p.price == null).length,
        dupes_top5: dupesTop5(products), weak_top: j && j.weak_top || null, cents: (j && j.cents) || 0,
        top: products.slice(0, 3).map((p) => (p.title || '').slice(0, 70) + (p.price != null ? ' $' + p.price : ' (no price)') + (p.store ? ' @' + p.store : '')) };
      out.push(rec);
      if (o.verbose) console.log(rec.id, (rec.pass ? 'PASS' : 'FAIL'), c.q, '->', rec.n, rec.why, '|', rec.top[0] || '');
    }
  } finally { globalThis.fetch = realFetch; }
  const S = {
    cases: out.length, pass: out.filter((r) => r.pass).length, first_ok: out.filter((r) => r.first_ok).length, wrong_yes: out.filter((r) => r.wrong_yes).length,
    nothing: out.filter((r) => !r.n).length, priced_top3_total: out.reduce((a, r) => a + r.priced_top3, 0), dupes_top5_total: out.reduce((a, r) => a + r.dupes_top5, 0),
    unpriced_total: out.reduce((a, r) => a + r.unpriced, 0), unpriced_marked_total: out.reduce((a, r) => a + r.unpriced_marked, 0),
    cents: out.reduce((a, r) => a + (r.cents || 0), 0), network_calls_refused: netCalls, by_cat: {},
  };
  for (const g of [...new Set(out.map((r) => r.cat))]) { const gi = out.filter((r) => r.cat === g); S.by_cat[g] = { n: gi.length, pass: gi.filter((r) => r.pass).length, wrong_yes: gi.filter((r) => r.wrong_yes).length }; }
  return { summary: S, results: out };
}
if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  const r = await run40({ verbose: !!args.verbose });
  if (args.out) fs.writeFileSync(args.out, JSON.stringify(r, null, 1));
  console.log(JSON.stringify(r.summary, null, 1));
}
