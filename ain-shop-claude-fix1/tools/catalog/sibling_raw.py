#!/usr/bin/env python3
"""Rows that share one product page (same offer URL, e.g. one row per size)
get that page's raw feed fields too, marked src='cj-raw-sibling'.
Usage: sibling_raw.py CATALOG.sqlite"""
import sqlite3, sys, time
con = sqlite3.connect(sys.argv[1])
con.execute('CREATE INDEX IF NOT EXISTS ou_dbid ON offer_url(db, id)')
todo = con.execute('SELECT p.db, p.id FROM products p WHERE NOT EXISTS (SELECT 1 FROM raw r WHERE r.db=p.db AND r.id=p.id)').fetchall()
print('rows without raw', len(todo), flush=True)
cols = 'adv, raw_id, link, raw_title, product_type, gpc, description, availability, price, sale_price, currency, image'
n = 0
t = time.time()
for db, rid in todo:
    hit = None
    for (url,) in con.execute('SELECT url FROM offer_url WHERE db=? AND id=?', (db, rid)):
        hit = con.execute(f"SELECT {cols} FROM offer_url o INDEXED BY ou JOIN raw r ON r.db=o.db AND r.id=o.id WHERE o.url=? AND o.db=? AND r.src<>'cj-raw-sibling' LIMIT 1", (url, db)).fetchone()
        if hit: break
    if hit:
        con.execute(f"INSERT OR IGNORE INTO raw (db, id, {cols}, src) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,'cj-raw-sibling')", (db, rid) + tuple(hit))
        n += 1
con.commit()
print('sibling filled', n, 'in', round(time.time() - t), 's', flush=True)
for r in con.execute("SELECT db, COUNT(*), SUM(src='cj-raw-sibling') FROM raw GROUP BY db"): print('raw', r)
for r in con.execute("SELECT p.db, p.feed, COUNT(*) FROM products p WHERE NOT EXISTS (SELECT 1 FROM raw r WHERE r.db=p.db AND r.id=p.id) GROUP BY p.db, p.feed ORDER BY 3 DESC LIMIT 30"): print('still no raw', r)
