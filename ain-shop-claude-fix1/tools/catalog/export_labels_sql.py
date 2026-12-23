#!/usr/bin/env python3
"""Export labels.sqlite into chunked SQL files for the D1 import API (TEST DB
only). part-000.sql = schema + brands + meta; part-NNN.sql = up to ROWS lp rows
(at most 50 rows per INSERT statement, D1 refuses huge statements) followed by
the FTS5 rows for exactly that rid range. Re-running the SAME file is a no-op
at the import API (etag), so a part is never applied twice.
Usage: export_labels_sql.py LABELS.sqlite OUTDIR [ROWS=4000]"""
import os, sqlite3, sys, json

src, outdir = sys.argv[1], sys.argv[2]
ROWS = int(sys.argv[3]) if len(sys.argv) > 3 else 4000
PER_STMT = 50
os.makedirs(outdir, exist_ok=True)
con = sqlite3.connect(src)

def lit(v):
    if v is None:
        return 'NULL'
    if isinstance(v, (int, float)):
        return repr(v)
    return "'" + str(v).replace("'", "''") + "'"

SCHEMA = """CREATE TABLE IF NOT EXISTS lp (rid INTEGER PRIMARY KEY, src_db TEXT NOT NULL, id TEXT NOT NULL, title TEXT NOT NULL, brand TEXT, category TEXT, store TEXT, url TEXT, offers TEXT,
  type TEXT, type_words TEXT, dept TEXT, gender TEXT, colors TEXT, sizes TEXT, is_set INTEGER, pack INTEGER, price REAL, currency TEXT, in_stock INTEGER,
  vgroup TEXT, src TEXT, src_dept TEXT, src_gender TEXT, feed TEXT, labeled_at TEXT);
CREATE INDEX IF NOT EXISTS lp_type ON lp(type);
CREATE INDEX IF NOT EXISTS lp_dept ON lp(dept);
CREATE INDEX IF NOT EXISTS lp_vgroup ON lp(vgroup);
CREATE INDEX IF NOT EXISTS lp_srcid ON lp(src_db, id);
CREATE VIRTUAL TABLE IF NOT EXISTS lp_fts USING fts5(title, brand, type_words, category, content='lp', content_rowid='rid', tokenize='porter unicode61 remove_diacritics 2');
CREATE TABLE IF NOT EXISTS brands (name TEXT PRIMARY KEY, n INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS lp_meta (k TEXT PRIMARY KEY, v TEXT);
"""
COLS = ['rid', 'src_db', 'id', 'title', 'brand', 'category', 'store', 'url', 'offers', 'type', 'type_words', 'dept', 'gender', 'colors', 'sizes', 'is_set', 'pack', 'price', 'currency', 'in_stock', 'vgroup', 'src', 'src_dept', 'src_gender', 'feed', 'labeled_at']

with open(os.path.join(outdir, 'part-000.sql'), 'w') as f:
    f.write(SCHEMA)
    brands = con.execute('SELECT name, n FROM brands ORDER BY name').fetchall()
    for i in range(0, len(brands), 200):
        f.write('INSERT OR REPLACE INTO brands (name, n) VALUES ' + ','.join('(%s,%s)' % (lit(a), lit(b)) for a, b in brands[i:i + 200]) + ';\n')
    for k, v in con.execute('SELECT k, v FROM lp_meta'):
        f.write('INSERT OR REPLACE INTO lp_meta (k, v) VALUES (%s,%s);\n' % (lit(k), lit(v)))

maxrid = con.execute('SELECT MAX(rid) FROM lp').fetchone()[0]
total = con.execute('SELECT COUNT(*) FROM lp').fetchone()[0]
parts = []
part = 1
for lo in range(1, maxrid + 1, ROWS):
    hi = lo + ROWS - 1
    rows = con.execute('SELECT %s FROM lp WHERE rid BETWEEN ? AND ? ORDER BY rid' % ','.join(COLS), (lo, hi)).fetchall()
    if not rows:
        continue
    fn = 'part-%03d.sql' % part
    with open(os.path.join(outdir, fn), 'w') as f:
        for i in range(0, len(rows), PER_STMT):
            f.write('INSERT OR REPLACE INTO lp (%s) VALUES\n' % ','.join(COLS))
            f.write(',\n'.join('(' + ','.join(lit(v) for v in r) + ')' for r in rows[i:i + PER_STMT]) + ';\n')
        # FTS rows for exactly this range. (No DELETE: on an external-content FTS5
        # table a delete of rows never indexed corrupts the index. The import API
        # is idempotent per file etag, so a part is never applied twice.)
        f.write('INSERT INTO lp_fts (rowid, title, brand, type_words, category) SELECT rid, title, brand, type_words, category FROM lp WHERE rid BETWEEN %d AND %d;\n' % (lo, hi))
    parts.append({'file': fn, 'lo': lo, 'hi': hi, 'rows': len(rows), 'bytes': os.path.getsize(os.path.join(outdir, fn))})
    part += 1
json.dump({'total_rows': total, 'max_rid': maxrid, 'rows_per_part': ROWS, 'parts': parts}, open(os.path.join(outdir, 'parts.json'), 'w'), indent=1)
print('parts', len(parts) + 1, 'rows', total, 'bytes', sum(p['bytes'] for p in parts))
