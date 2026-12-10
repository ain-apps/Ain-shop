import json, subprocess, sys, re, gzip, base64, os, hashlib

# v48 worker PUT (minimal-wrapper PUT, as in v47: the gzip+base64 bundle
# is 129,320 chars and the verbose wrapper would push the single CLI
# argument over the 131,072-byte limit). This script runs the
# session+upload steps (assets already in the store -> 0 buckets -> empty
# upload finalises the session and returns a fresh completion JWT), then
# PUTs the v48 bundle with a MINIMAL code wrapper (single quotes in the
# JS so JSON escaping adds nothing, no marker diagnostics — the live
# bundle is verified by sha256 + markers afterwards, as usual). No JWT
# is ever written to disk. Args length is checked before the PUT call;
# if it exceeds the limit, this script exits STILL_TOO_LONG and the
# fallback is a minified bundle rebuild (see v48 report).
BASE = '/home/hatch/workspace/goals/ain-shop-voice-only-shopping-app/hidden_files/cloudflare-deploy'

s = subprocess.run(['python3', BASE + '/upload-session.py'],
                   capture_output=True, text=True, timeout=1500)
print('--- session RC:', s.returncode)
m_session = re.search(r'(cfwau_[A-Za-z0-9_\-\.]+)', s.stdout)
bucket_hashes = []
try:
    dec = json.JSONDecoder()
    obj, _ = dec.raw_decode(s.stdout[s.stdout.find('{'):])
    def find_buckets(o):
        if isinstance(o, str):
            try:
                return find_buckets(json.loads(o))
            except Exception:
                return None
        if isinstance(o, dict):
            if isinstance(o.get('buckets'), list):
                return o['buckets']
            for v in o.values():
                r = find_buckets(v)
                if r is not None:
                    return r
        if isinstance(o, list):
            for v in o:
                r = find_buckets(v)
                if r is not None:
                    return r
        return None
    buckets = find_buckets(obj)
    for b in (buckets or []):
        if isinstance(b, list):
            bucket_hashes.extend([h for h in b if isinstance(h, str)])
    print('session buckets:', len(bucket_hashes), 'hashes')
except Exception as e:
    print('bucket parse failed:', e)
if not m_session:
    # 0-bucket case: the session returns the completion JWT directly (eyJ).
    m_completion = re.search(r'_jwt\\?\":\s*\\?\"(eyJ[A-Za-z0-9_\-\.]+)', s.stdout)
    if m_completion:
        completion_jwt = m_completion.group(1)
        print('0 buckets; completion JWT from session, len', len(completion_jwt))
    else:
        print('NO_JWT'); print(s.stdout[:1500]); sys.exit(1)
else:
    session_jwt = m_session.group(1)
    print('session JWT obtained, len', len(session_jwt))

    uenv = dict(os.environ)
    uenv['WANT_HASHES'] = ','.join(bucket_hashes)  # empty string when 0 buckets -> empty upload
    u = subprocess.run(['python3', BASE + '/upload-assets.py'],
                       input=session_jwt, capture_output=True, text=True, timeout=600, env=uenv)
    print('--- upload RC:', u.returncode)
    print(re.sub(r'\"jwt\":\s*\"[^\"]*\"', '"jwt":"<redacted>"', u.stdout[:1500]))
    print(u.stderr[:500])
    m2 = re.search(r'\"jwt\":\s*\"([^\"]+)\"', u.stdout)
    if not m2:
        print('NO_COMPLETION_JWT'); sys.exit(1)
    completion_jwt = m2.group(1)
    print('completion JWT obtained, len', len(completion_jwt))

bundle = open(BASE + '/_worker.bundle.d1.js', 'rb').read()
print('bundle sha256:', hashlib.sha256(bundle).hexdigest(), 'bytes:', len(bundle))
assert hashlib.sha256(bundle).hexdigest() == 'a06ba6a43f9e48335e084d3321a436cc82dc7997a08a1e86c3986d78ca1352bb', 'bundle is not the v48 bundle'
b64 = base64.b64encode(gzip.compress(bundle, compresslevel=9)).decode()
print('bundle gzip+base64', len(b64), 'chars')

code = (
    "async()=>{const b='" + b64 + "';"
    "const u=Uint8Array.from(atob(b),c=>c.charCodeAt(0));"
    "const w=await new Response(new Blob([u]).stream().pipeThrough(new DecompressionStream('gzip'))).text();"
    "const m={main_module:'_worker.js',bindings:["
    "{name:'ASSETS',type:'assets'},"
    "{name:'BAIN_DB',type:'d1',id:'af2bee35-d60a-4717-b5b5-d63959de0b2f'},"
    "{name:'BAIN_DB_SHOES',type:'d1',id:'85a7cec2-2142-4ac3-a0ea-028736dd85bb'},"
    "{name:'BAIN_DB_BEAUTY',type:'d1',id:'450756e5-6b54-4a31-94bc-1d969749b6b7'},"
    "{name:'BAIN_DB_GAMES',type:'d1',id:'9dbcc30b-560b-44c0-9ad7-6f4e291dcdbd'},"
    "{name:'BAIN_DB_HOME',type:'d1',id:'6c5f0e13-5325-49b6-b832-be2d7202ba3c'},"
    "{name:'BAIN_DB_LUXURY',type:'d1',id:'f15cf8a9-8376-4b70-9d52-34a9c44297cd'}],"
    "compatibility_date:'2026-08-01',compatibility_flags:['nodejs_compat'],"
    "assets:{jwt:'" + completion_jwt + "'}};"
    "const f=new FormData();"
    "f.append('metadata',new Blob([JSON.stringify(m)],{type:'application/json'}));"
    "f.append('_worker.js',new Blob([w],{type:'application/javascript+module'}),'_worker.js');"
    "const p=await cloudflare.request({method:'PUT',path:'/accounts/1c2af07314007bab930917de72a287f4/workers/scripts/ain-shop',body:f});"
    "return{len:w.length,put:p};}"
)
args = {"code": code}
argstr = json.dumps(args)
print('arguments-json bytes:', len(argstr), 'limit 131072, headroom:', 131072 - len(argstr))
if len(argstr) >= 131072:
    print('STILL_TOO_LONG'); sys.exit(1)
proc = subprocess.run(
    ["/opt/hatch/bin/cloudflare", "execute", "--arguments-json", argstr],
    capture_output=True, text=True, timeout=1500,
)
print('--- put RC:', proc.returncode)
print('STDOUT:', proc.stdout[:5000])
print('STDERR:', proc.stderr[:1000])
