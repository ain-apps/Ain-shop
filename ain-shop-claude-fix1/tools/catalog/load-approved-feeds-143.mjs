#!/usr/bin/env node
// AIN Shop test 143 (brief item 2): load the ALREADY-APPROVED store feeds into a TEST catalogue copy —
// only from feed files already on disk. No signup, no login, no spend, no network, no D1 write.
//
// The approved list (Nati's Dec 23 rule, plan claude-plan-supply-all-2026-12-29.md):
//   Books-A-Million (CJ), FYE (CJ), Parts Geek (CJ), Kaiya Baby (CJ), Vevor / Expondo (CJ, US/USD feeds only),
//   Zulily (Rakuten — its files come over Rakuten SFTP after a sign-in + a per-store feed application),
//   Office Depot / OfficeMax (CJ — ONLY with --office-depot-approved: no approval evidence on disk on Dec 29).
// Input: raw CJ GraphQL responses saved from the browser (shoppingProductCatalog / shoppingProducts / products
// arrays, the same files the Dec 9-10 pulls left in ~/workspace/browser_downloads), or plain JSON arrays of
// product objects. Rows of any other advertiser, and any non-US / non-USD row, are skipped and counted.
// Output: a small labels database in the `lp` schema of the catalogue copy (same labeller, producttypes.js),
// plus --merge-into=COPY.sqlite: a COPY of a labels database with these rows appended (for the offline
// score sheet), never the original file.
//
// Usage:
//   node tools/catalog/load-approved-feeds-143.mjs --scan                      which approved stores have data on disk
//   node tools/catalog/load-approved-feeds-143.mjs --in=DIR_OR_FILE --out=OUT.sqlite [--merge-into=COPY --from=LABELS]
//        [--office-depot-approved] [--summary=FILE.json]
// Exit 0 = done (even with 0 rows; the summary says which stores are blocked and why).
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { DatabaseSync } from 'node:sqlite';
import { fileURLToPath, pathToFileURL } from 'node:url';

globalThis.fetch = async () => { throw new Error('load-approved-feeds-143: network refused (test copy only)'); };
const HERE = path.dirname(fileURLToPath(import.meta.url));
const P = await import(pathToFileURL(path.resolve(HERE, '../../producttypes.js')).href);
const args = Object.fromEntries(process.argv.slice(2).map((a) => { const m = a.match(/^--([^=]+)=?(.*)$/); return m ? [m[1], m[2] === '' ? true : m[2]] : [a, true]; }));

export const APPROVED = [
  { id: 'booksamillion', name: 'Books-A-Million', network: 'CJ', rx: /books-?a-?million|booksamillion/i, dept: 'media', usd_only: true, approved: 'CJ welcomed Dec 17 (feed-everything-access-2026-12-22.md)' },
  { id: 'fye', name: 'FYE', network: 'CJ', rx: /\bfye\b|f\.y\.e\./i, dept: 'media', usd_only: true, approved: 'CJ active again Dec 29 (claude-plan-supply-all-2026-12-29.md)' },
  { id: 'partsgeek', name: 'Parts Geek', network: 'CJ', rx: /parts ?geek/i, dept: 'automotive', usd_only: true, approved: 'CJ welcomed Dec 15' },
  { id: 'kaiyababy', name: 'Kaiya Baby', network: 'CJ', rx: /kaiya/i, dept: 'baby', usd_only: true, approved: 'CJ welcomed Dec 16' },
  { id: 'vevor', name: 'Vevor (US)', network: 'CJ', rx: /\bvevor\b/i, dept: 'tools', usd_only: true, approved: 'CJ accepted (US feed); AU/CA/UK/MX/EU feeds are other currencies and skipped' },
  { id: 'expondo', name: 'Expondo (US)', network: 'CJ', rx: /expondo/i, dept: 'tools', usd_only: true, approved: 'CJ accepted; only US/USD rows' },
  { id: 'zulily', name: 'Zulily', network: 'Rakuten', rx: /zulily/i, dept: null, usd_only: true, approved: 'Rakuten approved Dec 16, Nati approved Dec 20', blocked_reason: 'Rakuten feed files need the Rakuten sign-in (card waiting) + a per-store Product Feeds application; not done (no login allowed)' },
  { id: 'officedepot', name: 'Office Depot / OfficeMax', network: 'CJ', rx: /office ?depot|officemax/i, dept: 'office', usd_only: true, approved: null, needs_flag: 'office-depot-approved', blocked_reason: 'no approval evidence on disk (applied in the Dec 22 sweep; status not recorded)' },
];
const CJ_PULL_BLOCK = 'no feed file on disk; a CJ pull needs the CJ Developer Portal token, which is only made in a signed-in browser session (no login allowed in this build)';

function* productArrays(j) {
  if (Array.isArray(j)) { if (j.length && typeof j[0] === 'object' && (j[0].title || j[0].name)) yield j; return; }
  if (!j || typeof j !== 'object') return;
  for (const [k, v] of Object.entries(j)) {
    if (Array.isArray(v) && v.length && v[0] && typeof v[0] === 'object' && (v[0].title || v[0].name) && (v[0].link || v[0].url || v[0].linkCode || v[0].advertiserName)) yield v;
    else if (v && typeof v === 'object') yield* productArrays(v);
  }
}
const money = (x) => { if (x == null) return null; if (typeof x === 'number') return { amount: x, currency: null }; if (typeof x === 'object') return { amount: x.amount != null ? Number(x.amount) : null, currency: x.currency || null }; const n = Number(String(x).replace(/[^0-9.]/g, '')); return isFinite(n) && n > 0 ? { amount: n, currency: null } : null; };
export function mapRow(o) {
  const store = String(o.advertiserName || o.store || o.merchant || '').trim();
  const pr = money(o.salePrice) || money(o.price);
  const currency = (pr && pr.currency) || o.currency || null;
  const country = o.advertiserCountry || o.targetCountry || o.country || null;
  return {
    store, title: String(o.title || o.name || '').trim(), brand: o.brand || null, link: o.link || o.url || null,
    category: [o.productType, o.googleProductCategory && (o.googleProductCategory.name || o.googleProductCategory)].filter(Boolean).map(String).join(' > ') || o.category || null,
    description: o.description || null, availability: o.availability || null, price: pr ? pr.amount : null, currency, country, id: String(o.id || o.catalogId || o.sku || o.link || '').slice(0, 200),
  };
}
export function approvedFor(store, opts) {
  for (const a of APPROVED) {
    if (!a.rx.test(store)) continue;
    if (a.needs_flag && !(opts && opts[a.needs_flag])) return { store: a, ok: false, why: a.blocked_reason };
    return { store: a, ok: true };
  }
  return null;
}
export function keepRow(r, a) {
  if (!r.title || !r.link) return 'no title / link';
  if (a.usd_only && r.currency && String(r.currency).toUpperCase() !== 'USD') return 'not USD';
  if (r.country && !/^(us|usa|united states)$/i.test(String(r.country))) return 'not US';
  return null;
}
function listInputs(p) {
  if (!p || !fs.existsSync(p)) return [];
  const st = fs.statSync(p);
  if (st.isFile()) return [p];
  return fs.readdirSync(p).map((f) => path.join(p, f)).filter((f) => { try { return fs.statSync(f).isFile() && /\.(json|txt)$/i.test(f); } catch (e) { return false; } });
}
// --scan: which approved stores have feed data on disk (first 200 kB of each saved response)
export function scanDisk(dirs) {
  const found = {};
  for (const d of dirs) {
    let files = [];
    try { for (const s of fs.readdirSync(d)) { const sd = path.join(d, s); try { if (fs.statSync(sd).isDirectory()) for (const f of fs.readdirSync(sd)) files.push(path.join(sd, f)); else files.push(sd); } catch (e) {} } } catch (e) {}
    for (const f of files) {
      let head = '';
      try { const fd = fs.openSync(f, 'r'); const b = Buffer.alloc(200000); const n = fs.readSync(fd, b, 0, b.length, 0); fs.closeSync(fd); head = b.slice(0, n).toString('utf8'); } catch (e) { continue; }
      const m = head.match(/"advertiserName"\s*:\s*"([^"]{1,80})"/);
      if (!m) continue;
      const hit = APPROVED.find((a) => a.rx.test(m[1]));
      if (!hit) continue;
      const cur = (head.match(/"currency"\s*:\s*"([A-Z]{3})"/) || [])[1] || null;
      (found[hit.id] = found[hit.id] || []).push({ file: f, advertiser: m[1], currency: cur, feed_list_only: /"productCount"/.test(head) && !/"link"\s*:/.test(head) });
    }
  }
  return APPROVED.map((a) => {
    const hits = found[a.id] || [];
    const usable = hits.filter((h) => !h.feed_list_only && (!h.currency || h.currency === 'USD'));
    return { id: a.id, name: a.name, network: a.network, approved: a.approved, files_on_disk: hits.length, usable_us_usd_files: usable.length,
      status: usable.length ? (a.needs_flag ? 'blocked' : 'loadable') : 'blocked',
      why: usable.length ? (a.needs_flag ? a.blocked_reason : null) : (a.blocked_reason || (hits.length ? 'only a feed list / non-USD feed on disk (' + [...new Set(hits.map((h) => h.currency || '?'))].join(',') + '); ' + CJ_PULL_BLOCK : CJ_PULL_BLOCK)) };
  });
}

export function load(o) {
  const summary = { made: new Date().toISOString(), inputs: 0, rows_seen: 0, rows_loaded: 0, by_store: {}, skipped: {}, blocked: {}, out: o.out || null };
  const rows = [];
  for (const f of listInputs(o.in)) {
    summary.inputs++;
    let j = null;
    try { j = JSON.parse(fs.readFileSync(f, 'utf8')); } catch (e) { summary.skipped['unreadable file'] = (summary.skipped['unreadable file'] || 0) + 1; continue; }
    for (const arr of productArrays(j)) for (const o0 of arr) {
      summary.rows_seen++;
      const r = mapRow(o0);
      const ap = approvedFor(r.store, o);
      if (!ap) { summary.skipped['not an approved store'] = (summary.skipped['not an approved store'] || 0) + 1; continue; }
      if (!ap.ok) { summary.blocked[ap.store.name] = ap.why; continue; }
      const why = keepRow(r, ap.store);
      if (why) { summary.skipped[why] = (summary.skipped[why] || 0) + 1; continue; }
      rows.push({ r, a: ap.store });
    }
  }
  if (o.out) {
    if (fs.existsSync(o.out)) fs.unlinkSync(o.out);
    const db = new DatabaseSync(o.out);
    db.exec(SCHEMA);
    insertRows(db, rows, summary);
    db.exec(`INSERT INTO lp_fts(lp_fts) VALUES('rebuild'); INSERT OR REPLACE INTO lp_meta (k, v) VALUES ('labeled_at', '2026-12-29'), ('rows', '${summary.rows_loaded}'), ('source', 'load-approved-feeds-143 (TEST copy)')`);
    db.close();
  } else { for (const { a } of rows) { summary.by_store[a.name] = (summary.by_store[a.name] || 0) + 1; summary.rows_loaded++; } }
  if (o.mergeInto && o.from && rows.length) {
    fs.copyFileSync(o.from, o.mergeInto);   // a COPY — the original labels file is never opened for writing
    const db = new DatabaseSync(o.mergeInto);
    const before = summary.rows_loaded; summary.rows_loaded = 0; summary.by_store = {};
    insertRows(db, rows, summary);
    db.exec(`INSERT INTO lp_fts(lp_fts) VALUES('rebuild')`);
    db.close();
    summary.merged_into = o.mergeInto; summary.rows_loaded = Math.max(before, summary.rows_loaded);
  }
  return summary;
}
const SCHEMA = `
CREATE TABLE IF NOT EXISTS lp (rid INTEGER PRIMARY KEY, src_db TEXT NOT NULL, id TEXT NOT NULL, title TEXT NOT NULL, brand TEXT, category TEXT, store TEXT, url TEXT, offers TEXT,
  type TEXT, type_words TEXT, dept TEXT, gender TEXT, colors TEXT, sizes TEXT, is_set INTEGER, pack INTEGER, price REAL, currency TEXT, in_stock INTEGER,
  vgroup TEXT, src TEXT, src_dept TEXT, src_gender TEXT, feed TEXT, labeled_at TEXT);
CREATE INDEX IF NOT EXISTS lp_type ON lp(type);
CREATE INDEX IF NOT EXISTS lp_dept ON lp(dept);
CREATE VIRTUAL TABLE IF NOT EXISTS lp_fts USING fts5(title, brand, type_words, category, content='lp', content_rowid='rid', tokenize='porter unicode61 remove_diacritics 2');
CREATE TABLE IF NOT EXISTS brands (name TEXT PRIMARY KEY, n INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS lp_meta (k TEXT PRIMARY KEY, v TEXT);
`;
function insertRows(db, rows, summary) {
  const ins = db.prepare(`INSERT INTO lp (src_db, id, title, brand, category, store, url, offers, type, type_words, dept, gender, colors, sizes, is_set, pack, price, currency, in_stock, vgroup, src, src_dept, src_gender, feed, labeled_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`);
  for (const { r, a } of rows) {
    const lab = P.labelProduct({ title: r.title, brand: r.brand, category: r.category }, { productType: r.category, description: r.description, store: r.store, feed: a.id, availability: r.availability, price: r.price, currency: r.currency });
    const tt = P.titleType(r.title);
    const dept = lab.dept || a.dept || null;
    const offers = JSON.stringify([{ store: r.store, url: r.link, price: r.price, currency: r.currency || 'USD' }]);
    ins.run('APPROVED_143', r.id || r.link, r.title, lab.brand, r.category, r.store, r.link, offers, lab.type, tt ? tt.words : null, dept, lab.gender, JSON.stringify(lab.colors), JSON.stringify(lab.sizes), lab.is_set, lab.pack, lab.price, lab.currency, lab.in_stock, lab.vgroup, lab.src, lab.src_dept, lab.src_gender, a.id, '2026-12-29');
    summary.by_store[a.name] = (summary.by_store[a.name] || 0) + 1; summary.rows_loaded++;
  }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  if (args.scan) {
    const dirs = [path.join(os.homedir(), 'workspace', 'browser_downloads'), path.resolve(HERE, '../../../../hidden_files/cj-feeds')].concat(args.dir && args.dir !== true ? [args.dir] : []);
    const s = scanDisk(dirs);
    console.log(JSON.stringify({ scanned: dirs, stores: s }, null, 1));
    if (args.summary && args.summary !== true) fs.writeFileSync(args.summary, JSON.stringify({ scanned: dirs, stores: s }, null, 1));
    process.exit(0);
  }
  if (!args.in || args.in === true) { console.error('usage: --scan | --in=DIR_OR_FILE --out=OUT.sqlite [--merge-into=COPY --from=LABELS] [--office-depot-approved]'); process.exit(2); }
  if (args['merge-into'] && args.from && path.resolve(args['merge-into']) === path.resolve(args.from)) { console.error('refused: --merge-into must be a NEW copy, never the source labels file'); process.exit(2); }
  const s = load({ in: args.in, out: args.out && args.out !== true ? args.out : null, mergeInto: args['merge-into'] && args['merge-into'] !== true ? args['merge-into'] : null, from: args.from && args.from !== true ? args.from : null, 'office-depot-approved': !!args['office-depot-approved'] });
  console.log(JSON.stringify(s, null, 1));
  if (args.summary && args.summary !== true) fs.writeFileSync(args.summary, JSON.stringify(s, null, 1));
}
