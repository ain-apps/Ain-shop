#!/usr/bin/env python3
# Verify baby-feeds load in main ainshopdb (Dec 10, 2026).
# Prints: total rows, per-feed counts for the new shopify feeds,
# bottle counts (all / baby-bottle / head-noun bottle vs accessories),
# and the full bottle-row list from the new feeds.
import json, subprocess, sys

ACCOUNT = '1c2af07314007bab930917de72a287f4'
DB = 'af2bee35-d60a-4717-b5b5-d63959de0b2f'

def q(sql):
    code = ('async () => { const r = await cloudflare.request({method:"POST", '
            'path:"/accounts/' + ACCOUNT + '/d1/database/' + DB + '/query", '
            'body:{sql:' + json.dumps(sql) + '}}); return r; }')
    p = subprocess.run(['/opt/hatch/bin/cloudflare', 'execute', '--arguments-json',
                        json.dumps({'code': code})],
                       capture_output=True, text=True, timeout=300)
    try:
        txt = json.loads(p.stdout)['content'][0]['text']
        return json.loads(txt)['result'][0]
    except Exception:
        return {'error': p.stdout[:500], 'stderr': p.stderr[:500]}

QUERIES = [
    ("total_rows", "SELECT COUNT(*) AS n FROM products"),
    ("baby_feed_counts",
     "SELECT feed, COUNT(*) AS n FROM products WHERE feed LIKE '/feed-shopify-%' GROUP BY feed ORDER BY feed"),
    ("bottle_rows_all", "SELECT COUNT(*) AS n FROM products WHERE lower(title) LIKE '%bottle%'"),
    ("baby_bottle_rows",
     "SELECT COUNT(*) AS n FROM products WHERE lower(title) LIKE '%baby bottle%' OR lower(title) LIKE '%bottles%'"),
    ("bottle_rows_new_feeds",
     "SELECT COUNT(*) AS n FROM products WHERE feed LIKE '/feed-shopify-%' AND lower(title) LIKE '%bottle%'"),
    ("bottle_rows_bc",
     "SELECT COUNT(*) AS n FROM products WHERE feed = '/feed-cj-bc-babycare.json' AND lower(title) LIKE '%bottle%'"),
    ("bottle_list_new_feeds",
     "SELECT feed, title FROM products WHERE feed LIKE '/feed-shopify-%' AND lower(title) LIKE '%bottle%' ORDER BY feed, title"),
    ("bottle_list_all",
     "SELECT feed, title FROM products WHERE lower(title) LIKE '%bottle%' AND feed NOT LIKE '/feed-shopify-%' AND feed <> '/feed-cj-bc-babycare.json' ORDER BY feed, title LIMIT 200"),
]

out = {}
for name, sql in QUERIES:
    r = q(sql)
    out[name] = r
    print(f'== {name} ==')
    print(json.dumps(r, indent=1)[:4000])
    print()

json.dump(out, open('/tmp/baby-feeds-verify.json', 'w'), indent=1)
