#!/usr/bin/env python3
# Baby-feeds D1 import driver (Dec 10, 2026): loads SQL chunk files from
# hidden_files/cj-feeds/baby-feeds-sql/ into the MAIN ainshopdb via the D1
# REST import API (init -> upload to presigned R2 URL -> ingest -> poll).
# Same method as hidden_files/split-d1/import-split-d1.py, retargeted at the
# main DB. Does NOT touch the worker (no deploy): the /api/admin/load-feed
# route was removed from the live worker after Batch 1+2, so direct D1
# import is the only load path that leaves the worker alone.
# Resumable: progress saved to baby-feeds-load-progress.json after each chunk.
# Usage: python3 import-baby-feeds-d1.py [--only part-001.sql] [--verify]
import json, os, sys, time, hashlib, urllib.request, urllib.error, subprocess

ACCOUNT = '1c2af07314007bab930917de72a287f4'
DB_UUID = 'af2bee35-d60a-4717-b5b5-d63959de0b2f'
GOAL = '/home/hatch/workspace/goals/ain-shop-voice-only-shopping-app'
BASE = os.path.join(GOAL, 'hidden_files', 'cj-feeds', 'baby-feeds-sql')
PROGRESS = os.path.join(GOAL, 'hidden_files', 'cj-feeds', 'baby-feeds-load-progress.json')

proxy = os.environ.get('HTTPS_PROXY') or os.environ.get('https_proxy')
opener = urllib.request.build_opener(urllib.request.ProxyHandler({'https': proxy}))

def cf_execute(code):
    p = subprocess.run(['/opt/hatch/bin/cloudflare', 'execute', '--arguments-json',
                        json.dumps({'code': code})],
                       capture_output=True, text=True, timeout=3600)
    out = p.stdout.strip()
    try:
        return json.loads(out)['content'][0]['text']
    except Exception:
        return out

def cf_import(action, extra):
    body = dict(action=action)
    body.update(extra)
    code = ('async () => { const r = await cloudflare.request({method:"POST", '
            'path:"/accounts/' + ACCOUNT + '/d1/database/' + DB_UUID + '/import", '
            'body:' + json.dumps(body) + '}); return r; }')
    raw = cf_execute(code)
    try:
        return json.loads(raw)
    except Exception:
        return {'raw': raw}

def cf_query(sql):
    code = ('async () => { const r = await cloudflare.request({method:"POST", '
            'path:"/accounts/' + ACCOUNT + '/d1/database/' + DB_UUID + '/query", '
            'body:{sql:' + json.dumps(sql) + '}}); return r; }')
    raw = cf_execute(code)
    try:
        return json.loads(raw)
    except Exception:
        return {'raw': raw}

def upload_file(url, path):
    data = open(path, 'rb').read()
    req = urllib.request.Request(url, data=data, method='PUT',
                                 headers={'Content-Type': 'application/octet-stream'})
    with opener.open(req, timeout=600) as r:
        return r.status

def import_chunk(path):
    data = open(path, 'rb').read()
    etag = hashlib.md5(data).hexdigest()
    init = cf_import('init', {'etag': etag})
    res = init.get('result') or {}
    url = res.get('upload_url')
    filename = res.get('filename')
    if not url or not filename:
        return False, f'init failed: {json.dumps(init)[:400]}'
    try:
        st = upload_file(url, path)
    except Exception as e:
        return False, f'upload failed: {e}'
    if st != 200:
        return False, f'upload HTTP {st}'
    ing = cf_import('ingest', {'etag': etag, 'filename': filename})
    ires = ing.get('result') or {}
    status = ires.get('status')
    if status == 'complete':
        return True, ires
    bookmark = ires.get('at_bookmark')
    for _ in range(60):
        time.sleep(10)
        pol = cf_import('poll', {'current_bookmark': bookmark} if bookmark else {})
        pres = pol.get('result') or {}
        status = pres.get('status')
        if status == 'complete':
            return True, pres
        if status in ('error', 'failed'):
            return False, f'poll status {status}: {json.dumps(pol)[:400]}'
        if pres.get('at_bookmark'):
            bookmark = pres['at_bookmark']
    return False, 'poll timed out after 10 minutes'

def load_progress():
    try:
        return json.load(open(PROGRESS))
    except Exception:
        return {'done': [], 'failed': []}

def save_progress(p):
    with open(PROGRESS, 'w') as f:
        json.dump(p, f, indent=1)

def main():
    only = None
    verify_only = False
    for a in sys.argv[1:]:
        if a.startswith('--only='):
            only = a[7:]
        elif a == '--verify':
            verify_only = True
    if verify_only:
        q = cf_query('SELECT COUNT(*) AS n FROM products')
        print('COUNT:', json.dumps(q)[:600])
        q2 = cf_query("SELECT feed, COUNT(*) AS n FROM products WHERE feed LIKE '/feed-shopify-%' GROUP BY feed ORDER BY feed")
        print('BABY FEEDS:', json.dumps(q2)[:2000])
        return 0
    files = sorted(f for f in os.listdir(BASE) if f.startswith('part-') and f.endswith('.sql'))
    if only:
        files = [only] if only in files else []
    if not files:
        print(f'no part files found in {BASE} (only={only})')
        return 1
    prog = load_progress()
    for fn in files:
        if fn in prog.get('done', []):
            print(f'{fn}: already done', flush=True)
            continue
        path = os.path.join(BASE, fn)
        print(f'{fn}: importing ({os.path.getsize(path)} bytes)...', flush=True)
        ok, info = import_chunk(path)
        if ok:
            res = info.get('result') or {}
            meta = res.get('meta') or {}
            print(f"{fn}: OK queries={res.get('num_queries')} rows_written={meta.get('rows_written')} size_after={meta.get('size_after')}", flush=True)
            prog.setdefault('done', []).append(fn)
            save_progress(prog)
        else:
            print(f'{fn}: FAILED {info}', flush=True)
            prog.setdefault('failed', []).append(fn)
            save_progress(prog)
            print('STOPPED — re-run to resume')
            return 1
    print(f'ALL {len(files)} chunks imported')
    q = cf_query('SELECT COUNT(*) AS n FROM products')
    print('COUNT:', json.dumps(q)[:600])
    return 0

if __name__ == '__main__':
    sys.exit(main())
