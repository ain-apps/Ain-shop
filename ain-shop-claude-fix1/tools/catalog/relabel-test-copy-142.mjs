// AIN Shop test 142 — catalogue organizing on a TEST COPY (never the live D1).
// Reads the local labels copy (hidden_files/catalog-labels-2026-12-23/labels.sqlite,
// READ-ONLY), re-reads every row's kind with the test-142 kind reader
// (producttypes.productKind: main noun + common meaning) and compares it with
// the kind the pre-142 reader gives (--old-root, the backup tree). Writes:
//   * <out>/label-fixes-test142.sqlite — ONLY the rows whose kind changed
//     (rid, src_db, id, title, store, stored_type, old_kind, new_kind) — a TEST
//     artefact; nothing is written to any live database, no network, $0.
//   * a JSON summary: rows, label coverage (kind known / dept / gender / price
//     hint / stock), kind changes by (old -> new), samples per change.
// Usage: node tools/catalog/relabel-test-copy-142.mjs --old-root=DIR [--labels=PATH] [--out=DIR] [--limit=N]
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { DatabaseSync } from 'node:sqlite';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '../..');
const args = Object.fromEntries(process.argv.slice(2).map((a) => { const m = a.match(/^--([^=]+)=?(.*)$/); return m ? [m[1], m[2] === '' ? true : m[2]] : [a, true]; }));
const LABELS = args.labels || path.resolve(ROOT, '../../hidden_files/catalog-labels-2026-12-23/labels.sqlite');
const OUT = args.out || path.resolve(ROOT, '../../hidden_files/catalog-labels-test142');
const LIMIT = args.limit ? Number(args.limit) : 0;
if (!args['old-root']) { console.error('need --old-root=<pre-142 web tree>'); process.exit(2); }
const NEW = await import(pathToFileURL(path.join(ROOT, 'producttypes.js')).href);
const OLD = await import(pathToFileURL(path.join(path.resolve(args['old-root']), 'producttypes.js')).href + '?old');
const db = new DatabaseSync(LABELS, { readOnly: true });
fs.mkdirSync(OUT, { recursive: true });
const fixPath = path.join(OUT, 'label-fixes-test142.sqlite');
try { fs.unlinkSync(fixPath); } catch (e) {}
const fx = new DatabaseSync(fixPath);
fx.exec('CREATE TABLE label_fixes (rid INTEGER PRIMARY KEY, src_db TEXT, id TEXT, title TEXT, store TEXT, stored_type TEXT, old_kind TEXT, new_kind TEXT, new_dept TEXT)');
fx.exec('CREATE TABLE meta (k TEXT PRIMARY KEY, v TEXT)');
const ins = fx.prepare('INSERT INTO label_fixes VALUES (?,?,?,?,?,?,?,?,?)');
const real = (k) => k && !String(k).startsWith('(');
const S = { rows: 0, old: { kind_known: 0, kind_other: 0 }, new: { kind_known: 0, kind_other: 0 }, dept: 0, gender: 0, price_hint: 0, stock_known: 0, changed: 0, by_change: {}, samples: {} };
const sql = 'SELECT rid, src_db, id, title, store, type, dept, gender, price, in_stock FROM lp' + (LIMIT ? ' LIMIT ' + LIMIT : '');
fx.exec('BEGIN');
for (const r of db.prepare(sql).iterate()) {
  S.rows++;
  const p = { title: r.title, label: r.type ? { type: r.type } : undefined };
  const ok = OLD.productKind(p), nk = NEW.productKind(p);
  if (real(ok)) S.old.kind_known++; else if (ok) S.old.kind_other++;
  if (real(nk)) S.new.kind_known++; else if (nk) S.new.kind_other++;
  if (r.dept) S.dept++; if (r.gender) S.gender++; if (r.price != null) S.price_hint++; if (r.in_stock != null) S.stock_known++;
  if (ok !== nk) {
    S.changed++;
    const key = (ok || 'null') + ' -> ' + (nk || 'null');
    S.by_change[key] = (S.by_change[key] || 0) + 1;
    if (!S.samples[key]) S.samples[key] = [];
    if (S.samples[key].length < 4) S.samples[key].push(r.title.slice(0, 90) + ' @' + (r.store || ''));
    const nd = real(nk) ? (NEW.typeInfo(nk) || {}).dept || null : null;
    ins.run(r.rid, r.src_db, r.id, r.title, r.store || null, r.type || null, ok || null, nk || null, nd);
  }
  if (S.rows % 100000 === 0) console.error('..', S.rows, 'changed', S.changed);
}
fx.prepare('INSERT INTO meta VALUES (?,?)').run('made', new Date().toISOString());
fx.prepare('INSERT INTO meta VALUES (?,?)').run('note', 'TEST copy of label fixes from the test-142 kind reader; never loaded into a live DB by this tool');
fx.exec('COMMIT');
const top = Object.entries(S.by_change).sort((a, b) => b[1] - a[1]);
S.by_change_top = top.slice(0, 60).map(([k, n]) => ({ change: k, n, samples: S.samples[k] }));
delete S.samples; delete S.by_change;
S.coverage = { old_kind_known_pct: +(100 * S.old.kind_known / S.rows).toFixed(2), new_kind_known_pct: +(100 * S.new.kind_known / S.rows).toFixed(2), dept_pct: +(100 * S.dept / S.rows).toFixed(2), gender_pct: +(100 * S.gender / S.rows).toFixed(2), price_hint_pct: +(100 * S.price_hint / S.rows).toFixed(2), stock_known_pct: +(100 * S.stock_known / S.rows).toFixed(2) };
fs.writeFileSync(path.join(OUT, 'relabel-summary-test142.json'), JSON.stringify(S, null, 1));
console.log(JSON.stringify({ rows: S.rows, changed: S.changed, coverage: S.coverage, old: S.old, new: S.new, top10: S.by_change_top.slice(0, 10).map((x) => x.change + ' ' + x.n) }, null, 1));
