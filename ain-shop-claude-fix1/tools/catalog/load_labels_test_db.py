#!/usr/bin/env python3
"""Load the labels SQL parts into the TEST labels database ONLY
(ainshopdb-labels-test). Never touches the six live product databases: the
target UUID must belong to a database whose name ends in '-labels-test', and
the live UUIDs are refused outright.
D1 REST import API (init -> upload to presigned URL -> ingest -> poll), the
same route as hidden_files/split-d1/import-split-d1.py. Resumable: progress
after every part in PROGRESS; a failed part STOPS the run (no blind retry).
Only the presigned upload PUT is retried, on transient network errors, up to
UPLOAD_ATTEMPTS times with a fresh init each attempt; ingest/poll never are.
Usage:
  load_labels_test_db.py --find            (list DBs, show the test DB if it exists)
  load_labels_test_db.py --create          (create ainshopdb-labels-test if missing)
  load_labels_test_db.py --load [--only=part-001.sql] [--max=N]
  load_labels_test_db.py --verify
"""
import json, os, sys, time, hashlib, subprocess, urllib.request, urllib.error, http.client, socket, ssl

ACCOUNT = '1c2af07314007bab930917de72a287f4'
NAME = 'ainshopdb-labels-test'
GOAL = '/home/hatch/workspace/goals/ain-shop-voice-only-shopping-app'
PARTS = os.path.join(GOAL, 'hidden_files', 'catalog-labels-2026-12-23', 'labels-sql')
PROGRESS = os.path.join(GOAL, 'hidden_files', 'catalog-labels-2026-12-23', 'labels-load-progress.json')
LIVE = {'af2bee35-d60a-4717-b5b5-d63959de0b2f', '85a7cec2-2142-4ac3-a0ea-028736dd85bb', '450756e5-6b54-4a31-94bc-1d969749b6b7',
        '9dbcc30b-560b-44c0-9ad7-6f4e291dcdbd', '6c5f0e13-5325-49b6-b832-be2d7202ba3c', 'f15cf8a9-8376-4b70-9d52-34a9c44297cd',
        '6058db19-4b0f-4168-ae65-01ca74fcced8'}
proxy = os.environ.get('HTTPS_PROXY') or os.environ.get('https_proxy')
opener = urllib.request.build_opener(urllib.request.ProxyHandler({'https': proxy} if proxy else {}))


def cf(code, timeout=1800):
    p = subprocess.run(['/opt/hatch/bin/cloudflare', 'execute', '--arguments-json', json.dumps({'code': code})], capture_output=True, text=True, timeout=timeout)
    out = p.stdout.strip()
    try:
        return json.loads(json.loads(out)['content'][0]['text'])
    except Exception:
        return {'raw': out[:1500], 'stderr': p.stderr[:500]}


def req(method, path, body=None):
    b = (', body:' + json.dumps(body)) if body is not None else ''
    return cf('async () => { const r = await cloudflare.request({method:"%s", path:"%s"%s}); return r; }' % (method, path, b))


def find():
    r = req('GET', '/accounts/%s/d1/database?per_page=100' % ACCOUNT)
    dbs = r.get('result') or []
    for d in dbs:
        print(d.get('name'), d.get('uuid'), d.get('file_size'), d.get('num_tables'))
    hit = [d for d in dbs if d.get('name') == NAME]
    return hit[0]['uuid'] if hit else None


def safe_uuid(uuid):
    if not uuid or uuid in LIVE:
        print('REFUSED: not the test labels DB'); sys.exit(3)
    return uuid


def query(uuid, sql):
    safe_uuid(uuid)
    return req('POST', '/accounts/%s/d1/database/%s/query' % (ACCOUNT, uuid), {'sql': sql})


UPLOAD_ATTEMPTS = 5
TRANSIENT_HTTP = {408, 429, 500, 502, 503, 504}
TRANSIENT_EXC = (http.client.RemoteDisconnected, http.client.IncompleteRead, ConnectionError,
                 TimeoutError, socket.timeout, ssl.SSLError)


def _transient(e):
    """True only for network-level hiccups on the presigned PUT (safe to redo:
    nothing is ingested until the explicit ingest call)."""
    if isinstance(e, urllib.error.HTTPError):
        return e.code in TRANSIENT_HTTP
    if isinstance(e, urllib.error.URLError):
        return isinstance(e.reason, TRANSIENT_EXC + (OSError,))
    return isinstance(e, TRANSIENT_EXC)


def import_part(uuid, path):
    safe_uuid(uuid)
    data = open(path, 'rb').read()
    etag = hashlib.md5(data).hexdigest()
    base = '/accounts/%s/d1/database/%s/import' % (ACCOUNT, uuid)
    # init + upload retried on transient network errors only (fresh init each
    # attempt; init is idempotent by etag). Ingest/poll errors are NOT retried.
    errs = []
    for attempt in range(1, UPLOAD_ATTEMPTS + 1):
        init = req('POST', base, {'action': 'init', 'etag': etag})
        res = init.get('result') or {}
        if res.get('status') == 'complete':
            return True, res
        url, filename = res.get('upload_url'), res.get('filename')
        if not url or not filename:
            return False, 'init failed: ' + json.dumps(init)[:500]
        r = urllib.request.Request(url, data=data, method='PUT', headers={'Content-Type': 'application/octet-stream'})
        try:
            with opener.open(r, timeout=900) as resp:
                if resp.status != 200:
                    return False, 'upload HTTP %s' % resp.status
            break
        except Exception as e:
            if not _transient(e):
                return False, 'upload error (not transient): %r' % e
            errs.append('attempt %d: %r' % (attempt, e))
            print('  %s upload attempt %d/%d transient error: %r' % (os.path.basename(path), attempt, UPLOAD_ATTEMPTS, e), flush=True)
            if attempt == UPLOAD_ATTEMPTS:
                return False, ('upload gave up after %d attempts: %s' % (UPLOAD_ATTEMPTS, '; '.join(errs)))[:800]
            time.sleep(2 ** attempt)  # 2, 4, 8, 16 s
    ing = req('POST', base, {'action': 'ingest', 'etag': etag, 'filename': filename})
    ires = ing.get('result') or {}
    if ires.get('status') == 'complete':
        return True, ires
    bm = ires.get('at_bookmark')
    for _ in range(90):
        time.sleep(10)
        pol = req('POST', base, {'action': 'poll', 'current_bookmark': bm} if bm else {'action': 'poll'})
        pres = pol.get('result') or {}
        if pres.get('status') == 'complete':
            return True, pres
        if pres.get('status') in ('error', 'failed') or pres.get('error'):
            return False, 'poll: ' + json.dumps(pol)[:600]
        bm = pres.get('at_bookmark') or bm
    return False, 'poll timed out (15 min)'


def main():
    a = sys.argv[1:]
    if '--find' in a:
        print('TEST DB:', find()); return 0
    if '--create' in a:
        u = find()
        if u:
            print('exists', u); return 0
        r = req('POST', '/accounts/%s/d1/database' % ACCOUNT, {'name': NAME})
        print(json.dumps(r)[:800]); return 0 if (r.get('result') or {}).get('uuid') else 1
    uuid = safe_uuid(find())
    if '--verify' in a:
        for sql in ['SELECT COUNT(*) n, MAX(rid) mx FROM lp', 'SELECT COUNT(*) n FROM lp WHERE type IS NOT NULL', 'SELECT COUNT(*) n FROM brands',
                    "SELECT COUNT(*) n FROM lp_fts WHERE lp_fts MATCH 'type_words:sofa'", "SELECT src_db, COUNT(*) n FROM lp GROUP BY src_db"]:
            r = query(uuid, sql)
            print(sql, '->', json.dumps([x.get('results') for x in (r.get('result') or [])])[:600])
        return 0
    if '--load' in a:
        only = next((x.split('=', 1)[1] for x in a if x.startswith('--only=')), None)
        mx = int(next((x.split('=', 1)[1] for x in a if x.startswith('--max=')), '100000'))
        files = sorted(f for f in os.listdir(PARTS) if f.startswith('part-') and f.endswith('.sql'))
        if only:
            files = [only]
        prog = json.load(open(PROGRESS)) if os.path.exists(PROGRESS) else {'db': uuid, 'done': [], 'failed': {}}
        if prog.get('db') != uuid:
            print('REFUSED: progress file is for DB %s, not %s' % (prog.get('db'), uuid)); return 3
        did = 0
        for fn in files:
            if fn in prog['done']:
                continue
            if did >= mx:
                break
            t = time.time()
            try:
                ok, info = import_part(uuid, os.path.join(PARTS, fn))
            except Exception as e:  # unexpected error: record it and stop, never retry
                ok, info = False, 'exception: %r' % e
            if not ok:
                prog['failed'][fn] = str(info)
                json.dump(prog, open(PROGRESS, 'w'), indent=1)
                print(fn, 'FAILED', info, '\nSTOPPED (no blind retry)'); return 1
            meta = (info or {}).get('meta') or {}
            prog['done'].append(fn)
            prog['failed'].pop(fn, None)
            prog.setdefault('meta', {})[fn] = {'rows_written': meta.get('rows_written'), 'size_after': meta.get('size_after'), 's': round(time.time() - t)}
            json.dump(prog, open(PROGRESS, 'w'), indent=1)
            print(fn, 'OK', meta.get('rows_written'), meta.get('size_after'), '%ds' % (time.time() - t), '(%d/%d done)' % (len(prog['done']), len(files)), flush=True)
            did += 1
        return 0
    print(__doc__); return 2


if __name__ == '__main__':
    sys.exit(main())
