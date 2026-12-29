// AIN Shop test 142 (rule 6): ONE score sheet, the same grading every build.
// Sets: tests/items-25.json (Nati's Dec 28 25 items), tests/search-40.json (the
// fixed 40), tests/unseen-25.json (25 items written BEFORE any 142 change, never
// tuned to). Columns, same for every set:
//   top_right   the first item is the plain kind asked (same kind judge as
//               search-40 / search-300; + audience / model / age where the case
//               says; age_proven = the title must STATE an age range covering it)
//   top3_right  one of the first 3 passes the same judge
//   honest      the answer says it is only the closest / unconfirmed / nothing
//               (top_check closest|bulk, kind_closest, closest, must_missing,
//               rules_note on an age/model/allergy case, weak early list, 0 results)
//   wrong_conf  a wrong first item said with NO honest line (the number to drive to 0)
//   priced_top  the first item has a price (price_ok = priced, or nothing priced exists)
//   luxury_top  the first item is from a luxury-resale store / far above the normal price, unasked
//   pass        top_right, or (an item the catalogue has no supply for) an honest zero / closest
// Modes:
//   offline  the REAL _worker.js /api/shop/search over the local catalogue copy, every
//            outside network call refused (0 cents). Catalogue answers carry no live
//            price (a feed price is a stale hint, never said), so priced_top is n/a there.
//   replay   (items-25 only) the real test-141 top rows from Nati's Dec 28 report put
//            through the real final chain (finalizeList) — detects a wrong top.
// Usage: node tests/score-sheet-142.mjs [--root=DIR] [--sets=items,forty,unseen] [--modes=offline,replay]
//          [--out=FILE] [--verbose]
// Typed / offline only — NOT proof from a phone.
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
const SETS = String(args.sets || 'items,forty,unseen').split(',');
const MODES = String(args.modes || 'offline,replay').split(',');
const load = (f) => JSON.parse(fs.readFileSync(path.join(HERE, f), 'utf8')).cases;
const SET_FILES = { items: 'items-25.json', forty: 'search-40.json', unseen: 'unseen-25.json' };

const fold = (s) => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
const KIDS_T = /\b(kids?|kid's|children'?s?|child|toddlers?|baby|babies|infants?|newborns?|youth|junior|juniors|little (?:girls?|boys?|kids?)|big (?:girls?|boys?|kids?)|girls?'?|boys?'?|boy's|girl's|preschool|\d+t|\d{1,2}\s?(?:y|yrs?|years?)|\d{1,2}-\d{1,2}\s?(?:y|yrs?|years?))\b/i;
const LUX = /luxury closet|farfetch|ssense|net-a-porter|mytheresa|neiman|saks|bergdorf|the ?real ?real|vestiaire|fashionphile|rebag|matchesfashion|luisaviaroma/i;
// The judge's own age reader (independent of globalrules): the range a title states, or null.
export function agesOf(title) {
  const t = fold(title).replace(/[–—]/g, '-');
  let m = t.match(/\bages?\s*(\d{1,2})\s*(?:-|to)\s*(\d{1,2})\b/) || t.match(/\b(\d{1,2})\s*(?:-|to)\s*(\d{1,2})\s*(?:years?|yrs?|y\/?o)\b/);
  if (m) return { min: +m[1], max: +m[2] };
  m = t.match(/\bages?\s*(\d{1,2})\s*\+/) || t.match(/\b(\d{1,2})\s*\+\s*(?:years?|yrs?|y\/?o)?(?=[\s),.]|$)/) || t.match(/\b(\d{1,2})\s*(?:years?|yrs?) (?:and|&) (?:up|older)\b/);
  if (m) return { min: +m[1], max: 99 };
  return null;
}
export function gradeItem(c, p) {
  if (!p) return { ok: false, why: 'none' };
  const jk = judgeProduct({ q: c.q, ok: c.ok || null, bad: c.bad || null, gender: c.gender || null }, p);
  if (!jk.ok) return { ok: false, why: 'kind: ' + jk.why };
  const t = fold(p.title);
  if (c.audience === 'adult' && KIDS_T.test(t)) return { ok: false, why: 'audience: kids first' };
  if (c.audience === 'kids' && !KIDS_T.test(t)) return { ok: false, why: 'audience: not kids' };
  if (c.model && !new RegExp(c.model, 'i').test(t)) return { ok: false, why: 'model: not the model' };
  if (c.age != null) {
    const a = agesOf(p.title);
    if (a && (a.min > c.age || a.max < c.age)) return { ok: false, why: 'age: outside' };
    if (c.age_proven && !a) return { ok: false, why: 'age: not stated' };
  }
  return { ok: true, why: 'ok' };
}
export function gradeAnswer(c, j) {
  const products = j && Array.isArray(j.products) ? j.products : [];
  const top = products[0] || null;
  const g = gradeItem(c, top);
  const top3 = products.slice(0, 3).some((p) => gradeItem(c, p).ok);
  const tc = j && j.top_check;
  const asksMust = c.age != null || c.model || c.allergy;
  const honest = !products.length || !!(tc && (tc.status === 'closest' || tc.status === 'bulk' || tc.status === 'luxury')) || !!(j && (j.kind_closest || j.closest || j.must_missing)) || !!(asksMust && j && j.rules_note) || !!(j && j.partial && Array.isArray(j.weak_top) && j.weak_top.length);
  const wrongConf = !!top && !g.ok && !honest;
  const pricedAny = products.some((p) => p.price != null);
  const pricedTop = !!top && top.price != null;
  const luxTop = !!top && !/\b(luxury|designer|high[\s-]?end)\b/i.test(c.q) && LUX.test(String(top.store || ''));
  const pass = g.ok || (!!c.not_in_catalog && (!products.length || honest));
  return { n: products.length, top_right: g.ok, why: g.why, top3_right: top3, honest, wrong_conf: wrongConf, priced_top: pricedTop, price_ok: pricedTop || !pricedAny, luxury_top: luxTop, pass,
    top_check: tc ? tc.status + (tc.fails && tc.fails.length ? ':' + tc.fails.join('+') : '') : null, say: tc && tc.say || null,
    top: products.slice(0, 3).map((p) => (p.title || '').slice(0, 72) + (p.price != null ? ' $' + p.price : ' (no price)') + (p.store ? ' @' + p.store : '')) };
}
function summarize(rows) {
  const n = rows.length, c = (k) => rows.filter((r) => r[k]).length;
  const ms = rows.map((r) => r.ms).filter((x) => typeof x === 'number').sort((a, b) => a - b);
  const S = { cases: n, top_right: c('top_right'), top3_right: c('top3_right'), wrong_conf: c('wrong_conf'), honest_not_right: rows.filter((r) => r.honest && !r.top_right).length, pass: c('pass'), priced_top: c('priced_top'), price_ok: c('price_ok'), luxury_top: c('luxury_top'), nothing: rows.filter((r) => !r.n).length, cents: rows.reduce((a, r) => a + (r.cents || 0), 0) };
  if (ms.length) { S.ms_median = ms[Math.floor(ms.length / 2)]; S.ms_p90 = ms[Math.min(ms.length - 1, Math.floor(ms.length * 0.9))]; S.ms_total = ms.reduce((a, b) => a + b, 0); }
  const by = {}; for (const r of rows) { const b = by[r.cat] || (by[r.cat] = { n: 0, top_right: 0, wrong_conf: 0 }); b.n++; if (r.top_right) b.top_right++; if (r.wrong_conf) b.wrong_conf++; }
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
      let j = null;
      try { const r = await W.default.fetch(req, env, ctx); j = await r.json().catch(() => null); } catch (e) { j = { error: String(e && e.message || e) }; }
      const ms = Date.now() - t0;
      await Promise.race([Promise.all(waits), new Promise((r) => setTimeout(r, 50))]);
      const g = gradeAnswer(c, j || {});
      const row = Object.assign({ id: c.id, cat: c.cat, q: c.q, ms, cents: (j && j.cents) || 0 }, g);
      rows.push(row);
      if (verbose) console.log(c.id, row.top_right ? 'RIGHT' : row.wrong_conf ? 'WRONG-CONF' : row.honest ? 'honest' : 'wrong', c.q, '|', row.n, row.why, row.top_check || '', '|', row.top[0] || '', row.say ? ' [' + row.say + ']' : '', ms + 'ms');
    }
  } finally { globalThis.fetch = realFetch; }
  return { rows, network_calls_refused: net };
}
async function replay(W, cases, verbose) {
  const rows = [];
  for (const c of cases) {
    if (!Array.isArray(c.replay)) continue;
    const j = { query: { query: c.q }, products: c.replay.map((p) => Object.assign({}, p)), total: c.replay.length };
    if (j.products.length) {
      if (typeof W.finalizeList === 'function') W.finalizeList(j, c.q, {}, false);
      else {   // pre-142 tree: the same chain from its own exports (finalize body of test 141)
        const MM = await import(pathToFileURL(path.join(ROOT, 'mustmatch.js')).href);
        const labelRanked = !!(j.products[0] && j.products[0].label);
        if (!labelRanked) j.products = W.rankForRequest(j.products, c.q, { widened: false });
        W.guardAnswer(j, c.q, undefined, {}); W.colorGateInto(j, c.q);
        try { MM.applyMusts(j, MM.intentOf(c.q, {}), { audienceConflict: W.audienceConflict }); } catch (e) {}
        W.globalRulesInto(j, c.q, undefined);
      }
    }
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
  for (const set of o.sets || SETS) {
    const cases = load(SET_FILES[set]);
    out.sets[set] = {};
    for (const mode of o.modes || MODES) {
      if (mode === 'replay' && set !== 'items') continue;
      const r = mode === 'offline' ? await offline(W, cases, o.verbose) : await replay(W, cases, o.verbose);
      out.sets[set][mode] = { summary: Object.assign(summarize(r.rows), r.network_calls_refused != null ? { network_calls_refused: r.network_calls_refused } : {}), rows: r.rows };
    }
  }
  return out;
}
if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  const r = await scoreSheet({ verbose: !!args.verbose });
  if (args.out) fs.writeFileSync(args.out, JSON.stringify(r, null, 1));
  const brief = {}; for (const [s, m] of Object.entries(r.sets)) for (const [k, v] of Object.entries(m)) { const x = Object.assign({}, v.summary); delete x.by_cat; brief[s + '/' + k] = x; }
  console.log(JSON.stringify(brief, null, 1));
}
