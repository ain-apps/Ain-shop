#!/usr/bin/env python3
# Split-D1 loader driver (Dec 10, 2026): loads slimmed SQL chunk files into a
# D1 database via the D1 REST import API (init -> upload to presigned R2 URL
# -> ingest -> poll until complete). Resumable: progress saved to
# split-d1-load-progress.json after every chunk; re-running continues.
# Usage:
#   python3 import-split-d1.py --db shoes [--only part-003.sql] [--smoke]
#   python3 import-split-d1.py --db shoes --verify   (counts only, no import)
# DB names/UUIDs come from hidden_files/split-d1/DATABASES.md (kept here too).
import json, os, sys, time, hashlib, urllib.request, urllib.error, subprocess

ACCOUNT = '1c2af07314007bab930917de72a287f4'
GOAL = '/home/hatch/workspace/goals/ain-shop-voice-only-shopping-app'
BASE = os.path.join(GOAL, 'hidden_files', 'split-d1')
PROGRESS = os.path.join(BASE, 'split-d1-load-progress.json')

DBS = {
    'shoes':  ('ainshopdb-shoes',  '85a7cec2-2142-4ac3-a0ea-028736dd85bb'),
    'beauty': ('ainshopdb-beauty', '450756e5-6b54-4a31-94bc-1d969749b6b7'),
    'games':  ('ainshopdb-games',  '9dbcc30b-560b-44c0-9ad7-6f4e291dcdbd'),
    'home':   ('ainshopdb-home',   '6c5f0e13-5325-49b6-b832-be2d7202ba3c'),
    'luxury': ('ainshopdb-luxury', 'f15cf8a9-8376-4b70-9d52-34a9c44297cd'),
}

proxy = os.environ.get('HTTPS_PROXY') or os.environ.get('https_proxy')
opener = urllib.request.build_opener(urllib.request.ProxyHandler({'https': proxy}))

def cf_execute(code):
    """Run JS through the cloudflare connector; returns parsed stdout JSON-ish text."""
    args = {'code': code}
    p = subprocess.run(['/opt/hatch/bin/cloudflare', 'execute', '--arguments-json',
                        json.dumps(args)], capture_output=True, text=True, timeout=1800)
    out = p.stdout.strip()
    try:
        return json.loads(out)['content'][0]['text']
    except Exception:
        return out

def cf_import(db_uuid, action, extra):
    body = dict(action=action)
    body.update(extra)
    code = ('async () => { const r = await cloudflare.request({method:"POST", '
            'path:"/accounts/' + ACCOUNT + '/d1/database/' + db_uuid + '/import", '
            'body:' + json.dumps(body) + '}); return r; }')
    raw = cf_execute(code)
    try:
        return json.loads(raw)
    except Exception:
        return {'raw': raw}

def cf_query(db_uuid, sql):
    code = ('async () => { const r = await cloudflare.request({method:"POST", '
            'path:"/accounts/' + ACCOUNT + '/d1/database/' + db_uuid + '/query", '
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

def import_chunk(db_uuid, path):
    data = open(path, 'rb').read()
    etag = hashlib.md5(data).hexdigest()
    init = cf_import(db_uuid, 'init', {'etag': etag})
    res = init.get('result') or {}
    # init is idempotent by etag: if a previous attempt already ingested this
    # exact file, init returns status 'complete' with no upload_url — the
    # chunk is already loaded, not a failure.
    if res.get('status') == 'complete':
        return True, init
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
    ing = cf_import(db_uuid, 'ingest', {'etag': etag, 'filename': filename})
    ires = ing.get('result') or {}
    status = ires.get('status')
    if status == 'complete':
        return True, ires
    # poll until complete (import is usually fast; give it up to 10 minutes)
    bookmark = ires.get('at_bookmark')
    for _ in range(60):
        time.sleep(10)
        pol = cf_import(db_uuid, 'poll', {'current_bookmark': bookmark} if bookmark else {})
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
        return {'dbs': {}}

def save_progress(p):
    with open(PROGRESS, 'w') as f:
        json.dump(p, f, indent=1)

def main():
    db = None
    only = None
    verify_only = False
    smoke = False
    for a in sys.argv[1:]:
        if a.startswith('--db='): db = a[5:]
        elif a.startswith('--only='): only = a[7:]
        elif a == '--verify': verify_only = True
        elif a == '--smoke': smoke = True
    if db not in DBS:
        print('usage: import-split-d1.py --db shoes|beauty|games|home|luxury [--only part-003.sql] [--smoke] [--verify]')
        return 2
    name, uuid = DBS[db]
    if verify_only:
        q = cf_query(uuid, "SELECT COUNT(*) AS n FROM products")
        print('COUNT:', json.dumps(q)[:600])
        q2 = cf_query(uuid, "SELECT feed, COUNT(*) AS n FROM products GROUP BY feed ORDER BY feed")
        print('PER FEED:', json.dumps(q2)[:1200])
        return 0
    parts_dir = os.path.join(BASE, db)
    files = sorted(f for f in os.listdir(parts_dir) if f.startswith('part-') and f.endswith('.sql'))
    if only:
        files = [only] if only in files else []
    if smoke:
        files = files[:1]
    if not files:
        print(f'no part files found in {parts_dir} (only={only})')
        return 1
    prog = load_progress()
    state = prog['dbs'].setdefault(db, {'done': [], 'failed': []})
    for fn in files:
        if fn in state['done']:
            print(f'{db}/{fn}: already done', flush=True)
            continue
        path = os.path.join(parts_dir, fn)
        print(f'{db}/{fn}: importing ({os.path.getsize(path)} bytes)...', flush=True)
        ok, info = import_chunk(uuid, path)
        if ok:
            res = info.get('result') or {}
            meta = res.get('meta') or {}
            print(f'{db}/{fn}: OK queries={res.get("num_queries")} rows_written={meta.get("rows_written")} size_after={meta.get("size_after")}', flush=True)
            state['done'].append(fn)
            save_progress(prog)
        else:
            print(f'{db}/{fn}: FAILED {info}', flush=True)
            state['failed'].append(fn)
            state.setdefault('errors', {})[fn] = str(info)
            save_progress(prog)
            print('STOPPED — re-run to resume')
            return 1
    print(f'{db}: ALL {len(files)} chunks imported')
    q = cf_query(uuid, "SELECT COUNT(*) AS n FROM products")
    print('COUNT:', json.dumps(q)[:600])
    return 0

if __name__ == '__main__':
    sys.exit(main())
