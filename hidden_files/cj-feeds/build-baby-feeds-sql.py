#!/usr/bin/env python3
# Baby feeds -> main ainshopdb SQL builder (Dec 10, 2026).
# Source: files/ain-shop-v30-fixed-test/tests/feed-batches/batch-3-feeds.json
# (public web scan batch 3, Shopify-public pulls, all USD, Dec 9, 2026).
# Replicates the Batch 1+2 loader semantics from
# hidden_files/cloudflare-deploy/_worker.bundle.loader.js loadFeedToD1:
#   id = identityKeyFor(title, brand) = normKey(title) [+ ' || ' + normKey(brand)]
#   normKey = lowercase, [^a-z0-9]+ -> ' ', collapse spaces
#   keywords = ' ' + loadNorm(title) + ' '
#   offers = [{store, network, url, image}] merged by URL across rows/feeds
#   title<=200, brand<=80, category<=120, store<=60, network<=40, url<=500
#   category = feed category where present, '' otherwise (never invented)
#   ON CONFLICT(id) DO UPDATE SET offers, last_seen, networks, feed
#     (title/brand/category/keywords keep the existing row, as the loader does)
# Main ainshopdb schema has NO price/currency columns (unlike the split DBs),
# so no price is stored; the worker re-checks prices live before display.
# Output: hidden_files/cj-feeds/baby-feeds-sql/part-*.sql (<=1000 rows/stmt).
import json, os, re, subprocess, sys
from datetime import datetime, timezone

GOAL = '/home/hatch/workspace/goals/ain-shop-voice-only-shopping-app'
SRC = os.path.join(GOAL, 'files/ain-shop-v30-fixed-test/tests/feed-batches/batch-3-feeds.json')
OUTDIR = os.path.join(GOAL, 'hidden_files/cj-feeds/baby-feeds-sql')
ACCOUNT = '1c2af07314007bab930917de72a287f4'
DB = 'af2bee35-d60a-4717-b5b5-d63959de0b2f'

def norm_key(s):
    s = str(s or '').lower()
    s = re.sub(r'[^a-z0-9]+', ' ', s).strip()
    return re.sub(r'\s+', ' ', s)

def identity_key(title, brand):
    t = norm_key(title)
    if not t:
        return None
    b = norm_key(brand)
    return t + ' || ' + b if b else t

def sql_str(v):
    return "'" + str(v).replace("'", "''") + "'"

def to_ms(iso):
    try:
        return int(datetime.fromisoformat(iso.replace('Z', '+00:00')).timestamp() * 1000)
    except Exception:
        return 1796793600000

def cf_query(sql):
    code = ('async () => { const r = await cloudflare.request({method:"POST", '
            'path:"/accounts/' + ACCOUNT + '/d1/database/' + DB + '/query", '
            'body:{sql:' + json.dumps(sql) + '}}); return r; }')
    p = subprocess.run(['/opt/hatch/bin/cloudflare', 'execute', '--arguments-json',
                        json.dumps({'code': code})],
                       capture_output=True, text=True, timeout=300)
    try:
        txt = json.loads(p.stdout)['content'][0]['text']
        return json.loads(txt)
    except Exception:
        return {'raw': p.stdout[:500], 'stderr': p.stderr[:500]}

def main():
    rows = json.load(open(SRC))
    print(f'source rows: {len(rows)}')
    grouped = {}
    order = []
    skipped = 0
    for r in rows:
        title = str(r.get('title') or '').strip()
        url = str(r.get('link') or '').strip()
        if not title or not url.startswith('http'):
            skipped += 1
            continue
        key = identity_key(title, r.get('brand'))
        if not key:
            skipped += 1
            continue
        store = str(r.get('store') or '').strip()
        feed = '/feed-shopify-' + store + '.json'
        offer = {'store': store[:60],
                 'network': str(r.get('network') or '')[:40],
                 'url': url.replace('http://', 'https://')[:500],
                 'image': ''}
        ms = to_ms(r.get('pulledAt') or '')
        if key not in grouped:
            grouped[key] = {
                'id': key,
                'title': title[:200],
                'brand': str(r.get('brand') or '')[:80],
                'category': str(r.get('category') or '')[:120],
                'keywords': ' ' + norm_key(title) + ' ',
                'offers': [offer],
                'networks': set([str(r.get('network') or '')]) - {''},
                'feed': feed,
                'first_seen': ms,
                'last_seen': ms,
            }
            order.append(key)
        else:
            g = grouped[key]
            if not any(o['url'] == offer['url'] for o in g['offers']):
                g['offers'].append(offer)
            g['networks'] |= set([str(r.get('network') or '')]) - {''}
            g['first_seen'] = min(g['first_seen'], ms)
            g['last_seen'] = max(g['last_seen'], ms)
    print(f'unique identities: {len(order)} (skipped {skipped})')
    print(f"total offers across identities: {sum(len(grouped[k]['offers']) for k in order)}")

    # Check collisions with existing D1 rows (loader merges offers on conflict).
    existing = {}
    CH = 400
    for i in range(0, len(order), CH):
        chunk = order[i:i + CH]
        cond = ','.join(sql_str(k) for k in chunk)
        res = cf_query(f'SELECT id, offers, networks FROM products WHERE id IN ({cond})')
        try:
            for row in res['result'][0]['results']:
                existing[row['id']] = row
        except Exception:
            print('COLLISION QUERY FAILED:', json.dumps(res)[:500])
            sys.exit(1)
    print(f'collisions with existing D1 rows: {len(existing)}')
    merged_n = 0
    for k, row in existing.items():
        g = grouped[k]
        try:
            prev = json.loads(row['offers'] or '[]')
        except Exception:
            prev = []
        final = list(prev)
        for o in g['offers']:
            if not any(x.get('url') == o['url'] for x in final):
                final.append(o)
        if len(final) != len(prev):
            merged_n += 1
        g['offers'] = final
        old_nets = set((row.get('networks') or '').split(',')) - {''}
        g['networks'] |= old_nets
        # feed overwritten by the new feed on conflict, exactly like the loader
    print(f'colliding rows gaining new offers: {merged_n}')

    # Sanity: Bc Babycare already in D1 == asset keys?
    bc = json.load(open(os.path.join(GOAL, 'files/ain-shop-shared/web/feed-cj-bc-babycare.json')))
    bc_keys = set(bc['entries'].keys())
    res = cf_query("SELECT id FROM products WHERE feed = '/feed-cj-bc-babycare.json'")
    d1_bc = set(r['id'] for r in res['result'][0]['results'])
    print(f'Bc Babycare: asset {len(bc_keys)} ids, D1 {len(d1_bc)} ids, '
          f'missing in D1: {len(bc_keys - d1_bc)}, extra in D1: {len(d1_bc - bc_keys)}')

    os.makedirs(OUTDIR, exist_ok=True)
    # D1 REST import rejects long statements (SQLITE_TOOBIG): keep each
    # INSERT <= 100 rows (~46 KB) and each file <= 1000 rows.
    for old in os.listdir(OUTDIR):
        if old.startswith('part-') and old.endswith('.sql'):
            os.remove(os.path.join(OUTDIR, old))
    per_file = 1000
    per_stmt = 100
    files = []
    for fi in range(0, len(order), per_file):
        part = order[fi:fi + per_file]
        fn = f'part-{fi // per_file + 1:03d}.sql'
        path = os.path.join(OUTDIR, fn)
        with open(path, 'w') as f:
            f.write('CREATE TABLE IF NOT EXISTS products (id TEXT PRIMARY KEY, title TEXT NOT NULL, brand TEXT, category TEXT, keywords TEXT NOT NULL, offers TEXT NOT NULL, networks TEXT, feed TEXT, first_seen INTEGER, last_seen INTEGER);\n\n')
            for si in range(0, len(part), per_stmt):
                stmt_rows = part[si:si + per_stmt]
                f.write('INSERT INTO products (id, title, brand, category, keywords, offers, networks, feed, first_seen, last_seen) VALUES\n')
                vals = []
                for k in stmt_rows:
                    g = grouped[k]
                    vals.append('(' + ','.join([
                        sql_str(g['id']), sql_str(g['title']), sql_str(g['brand']),
                        sql_str(g['category']), sql_str(g['keywords']),
                        sql_str(json.dumps(g['offers'], ensure_ascii=False)),
                        sql_str(','.join(sorted(g['networks']))),
                        sql_str(g['feed']), str(g['first_seen']), str(g['last_seen']),
                    ]) + ')')
                f.write(',\n'.join(vals))
                f.write('\nON CONFLICT(id) DO UPDATE SET offers = excluded.offers, last_seen = excluded.last_seen, networks = excluded.networks, feed = excluded.feed;\n\n')
        files.append(fn)
        print(f'wrote {fn}: {len(part)} rows, {os.path.getsize(path)} bytes')

    # Per-store summary
    from collections import Counter
    per_store = Counter()
    per_store_bottle = Counter()
    for r in rows:
        per_store[r.get('store')] += 1
        if 'bottle' in str(r.get('title') or '').lower():
            per_store_bottle[r.get('store')] += 1
    summary = {
        'source': 'batch-3-feeds.json',
        'source_rows': len(rows),
        'unique_identities': len(order),
        'skipped': skipped,
        'collisions_with_d1': len(existing),
        'collisions_gaining_offers': merged_n,
        'bc_babycare_asset_ids': len(bc_keys),
        'bc_babycare_d1_ids': len(d1_bc),
        'bc_babycare_missing_in_d1': sorted(bc_keys - d1_bc),
        'per_store_rows': dict(sorted(per_store.items())),
        'per_store_bottle_rows': dict(sorted(per_store_bottle.items())),
        'sql_files': files,
    }
    with open(os.path.join(OUTDIR, 'build-summary.json'), 'w') as f:
        json.dump(summary, f, indent=1)
    print(json.dumps(summary, indent=1))

if __name__ == '__main__':
    main()
