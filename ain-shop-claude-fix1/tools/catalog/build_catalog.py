#!/usr/bin/env python3
"""Build a LOCAL catalogue copy (SQLite) of every product row loaded into the
six AIN Shop D1 databases, then attach the raw feed fields the D1 loader
dropped (productType path, googleProductCategory, description, availability,
price/salePrice, feed product id) by matching the offer URL (then title).

Sources (all local, read-only):
  - split DBs: hidden_files/split-d1/<db>/part-*.sql   (exact loaded rows)
  - main CJ:   files/ain-shop-claude-fix1/feed-cj-*.json (exact loaded entries,
               merged by id in hidden_files/cj-feeds/d1-load-progress.json order)
  - main baby: hidden_files/cj-feeds/baby-feeds-sql/part-*.sql (exact rows)
  - raw CJ responses: ~/workspace/browser_downloads/sess-*/ (one product per line)
  - raw Shopify baby: files/ain-shop-v30-fixed-test/tests/feed-batches/batch-3-feeds.json
Nothing is written anywhere except the output SQLite file.

Usage: build_catalog.py OUT.sqlite
"""
import json, os, re, sys, glob, sqlite3, html, time

GOAL = '/home/hatch/workspace/goals/ain-shop-voice-only-shopping-app'
HF = os.path.join(GOAL, 'hidden_files')
FIX = os.path.join(GOAL, 'files', 'ain-shop-claude-fix1')
RAW_DIRS = [os.path.expanduser('~/workspace/browser_downloads/' + d) for d in ('sess-1520214279', 'sess-3384155599', 'sess-721203960')]
sys.path.insert(0, os.path.dirname(__file__))
from rawscan import iter_products  # noqa: E402

SKIP_ADV = {'PandaHall', 'DHGate', 'Gabiona EU', 'Zepter Europe'}   # never loaded (non-USD / excluded)


def norm_url(u):
    u = html.unescape(str(u or '')).strip()
    u = re.sub(r'^http://', 'https://', u, flags=re.I)
    m = re.match(r'(https://[^/]+)(.*)', u)
    if not m:
        return u.lower()
    return m.group(1).lower() + m.group(2).rstrip('/')


def norm_key(s):
    return re.sub(r'\s+', ' ', re.sub(r'[^a-z0-9]', ' ', str(s or '').lower())).strip()


def main(out):
    if os.path.exists(out):
        os.remove(out)
    con = sqlite3.connect(out)
    con.execute('PRAGMA journal_mode=OFF')
    con.execute('PRAGMA synchronous=OFF')
    con.execute('''CREATE TABLE products (db TEXT, id TEXT, title TEXT, brand TEXT, category TEXT, keywords TEXT, offers TEXT,
        networks TEXT, feed TEXT, first_seen INTEGER, last_seen INTEGER, price TEXT, currency TEXT, PRIMARY KEY (db, id))''')
    # 1) split DBs + baby from the exact loaded SQL parts
    t = time.time()
    for db in ('shoes', 'beauty', 'games', 'home', 'luxury', 'baby'):
        parts = sorted(glob.glob(os.path.join(HF, 'split-d1', db, 'part-*.sql'))) if db != 'baby' else sorted(glob.glob(os.path.join(HF, 'cj-feeds', 'baby-feeds-sql', 'part-*.sql')))
        con.execute('DROP TABLE IF EXISTS _stage')
        for p in parts:
            sql = open(p, encoding='utf-8').read()
            sql = sql.replace('CREATE TABLE IF NOT EXISTS products (', 'CREATE TABLE IF NOT EXISTS _stage (').replace('INSERT INTO products (', 'INSERT INTO _stage (').replace('INSERT OR IGNORE INTO products (', 'INSERT OR IGNORE INTO _stage (').replace('INSERT OR REPLACE INTO products (', 'INSERT OR REPLACE INTO _stage (')
            con.executescript(sql)
        cols = [r[1] for r in con.execute('PRAGMA table_info(_stage)')]
        has_price = 'price' in cols
        dbname = 'main' if db == 'baby' else db
        con.execute(f'''INSERT OR IGNORE INTO products SELECT '{dbname}', id, title, brand, category, keywords, offers, networks, feed, first_seen, last_seen,
            {'price' if has_price else 'NULL'}, {'currency' if has_price else 'NULL'} FROM _stage''')
        n = con.execute('SELECT COUNT(*) FROM _stage').fetchone()[0]
        print(f'{db}: {n} rows from {len(parts)} SQL parts ({time.time()-t:.0f}s)', flush=True)
        con.execute('DROP TABLE _stage')
        con.commit()
    # 2) main CJ: feed asset files, merged by id in load order
    prog = json.load(open(os.path.join(HF, 'cj-feeds', 'd1-load-progress.json')))['feeds']
    n_entries = 0
    for feedpath in prog.keys():
        fp = os.path.join(FIX, feedpath.lstrip('/'))
        d = json.load(open(fp))
        for k, e in d['entries'].items():
            n_entries += 1
            rid = e.get('id') or k
            row = con.execute("SELECT offers FROM products WHERE db='main' AND id=?", (rid,)).fetchone()
            offers = [dict(store=o.get('store'), network=o.get('network'), url=o.get('url')) for o in (e.get('offers') or [])]
            if row:
                old = json.loads(row[0])
                urls = {o.get('url') for o in old}
                old += [o for o in offers if o.get('url') not in urls]
                con.execute("UPDATE products SET offers=? WHERE db='main' AND id=?", (json.dumps(old), rid))
            else:
                con.execute('INSERT INTO products VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)', ('main', rid, e.get('title') or '', e.get('brand') or '', e.get('category') or '',
                            ' ' + norm_key(e.get('title')) + ' ', json.dumps(offers), 'CJ', feedpath, None, None, None, None))
    con.commit()
    print('main CJ entries', n_entries, 'rows now', con.execute("SELECT COUNT(*) FROM products WHERE db='main'").fetchone()[0], flush=True)
    # 3) offer URL map
    con.execute('CREATE TABLE offer_url (url TEXT, db TEXT, id TEXT)')
    batch = []
    for db, rid, offers in con.execute('SELECT db, id, offers FROM products'):
        try:
            for o in json.loads(offers):
                batch.append((norm_url(o.get('url')), db, rid))
        except Exception:
            pass
    con.executemany('INSERT INTO offer_url VALUES (?,?,?)', batch)
    con.execute('CREATE INDEX ou ON offer_url(url)')
    con.commit()
    print('offer urls', len(batch), flush=True)
    del batch
    # 4) raw CJ fields, streamed; only first raw record per (db,id) is kept,
    #    preferring USD records (luxury mirrors carry other currencies).
    con.execute('''CREATE TABLE raw (db TEXT, id TEXT, adv TEXT, raw_id TEXT, link TEXT, raw_title TEXT, product_type TEXT, gpc TEXT, description TEXT,
        availability TEXT, price REAL, sale_price REAL, currency TEXT, image TEXT, src TEXT, PRIMARY KEY (db, id))''')
    con.execute('CREATE TABLE raw_unmatched (adv TEXT, n INTEGER)')
    unmatched = {}
    seen_files = 0
    for d in RAW_DIRS:
        for p in sorted(glob.glob(os.path.join(d, '*'))):
            if os.path.getsize(p) > 900_000_000:
                continue
            seen_files += 1
            for o in iter_products(p):
                adv = o.get('advertiserName') or ''
                if adv in SKIP_ADV:
                    continue
                link = norm_url(o.get('link'))
                hit = con.execute('SELECT db, id FROM offer_url WHERE url=? LIMIT 1', (link,)).fetchone()
                if not hit:
                    unmatched[adv] = unmatched.get(adv, 0) + 1
                    continue
                pr = o.get('price') or {}
                sp = o.get('salePrice') or {}
                gpc = o.get('googleProductCategory') or {}
                pt = o.get('productType') or []
                cur = (sp.get('currency') if sp else None) or pr.get('currency')
                exists = con.execute('SELECT currency FROM raw WHERE db=? AND id=?', hit).fetchone()
                if exists and (exists[0] == 'USD' or cur != 'USD'):
                    continue
                def num(x):
                    try:
                        return float(x)
                    except Exception:
                        return None
                con.execute('INSERT OR REPLACE INTO raw VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)', (hit[0], hit[1], adv, str(o.get('id') or ''), link, o.get('title') or '',
                            ' | '.join(pt) if isinstance(pt, list) else str(pt), gpc.get('name') if isinstance(gpc, dict) else None,
                            (o.get('description') or '')[:700], o.get('availability'), num(pr.get('amount')), num(sp.get('amount')) if sp else None, cur,
                            o.get('imageLink'), 'cj-raw'))
            con.commit()
    for k, v in unmatched.items():
        con.execute('INSERT INTO raw_unmatched VALUES (?,?)', (k, v))
    con.commit()
    print('raw files', seen_files, 'raw matched rows', con.execute('SELECT COUNT(*) FROM raw').fetchone()[0], 'unmatched', sum(unmatched.values()), flush=True)
    # 5) Shopify-public baby batch (title, price, currency, link, brand, category only)
    bp = os.path.join(GOAL, 'files', 'ain-shop-v30-fixed-test', 'tests', 'feed-batches', 'batch-3-feeds.json')
    nb = 0
    for pr in json.load(open(bp)):
        hit = con.execute('SELECT db, id FROM offer_url WHERE url=? LIMIT 1', (norm_url(pr.get('link')),)).fetchone()
        if not hit:
            continue
        try:
            price = float(pr.get('price'))
        except Exception:
            price = None
        con.execute('INSERT OR IGNORE INTO raw VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)', (hit[0], hit[1], pr.get('store') or '', '', norm_url(pr.get('link')), pr.get('title') or '',
                    pr.get('category') or '', None, '', None, price, None, pr.get('currency'), None, 'shopify-batch3'))
        nb += 1
    con.commit()
    print('shopify baby matched', nb, flush=True)
    for r in con.execute('SELECT db, COUNT(*) FROM products GROUP BY db'):
        print('products', r)
    for r in con.execute('SELECT db, COUNT(*) FROM raw GROUP BY db'):
        print('raw matched', r)
    con.close()


if __name__ == '__main__':
    main(sys.argv[1])
