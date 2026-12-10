import json, subprocess, sys, re, gzip, base64, os

# D1 plan step 4/5: deploy the D1 worker (queries all six D1 product
# databases per search, no loader route, no token) as the live worker.
# Assets unchanged (0 buckets expected). No JWT is ever written to disk.
# NOTE: this script does NOT read wrangler.toml — the bindings below are
# the ones that actually reach the deployed worker. wrangler.toml
# (files/ain-shop-deploy-own-account/wrangler.toml) carries the same six
# bindings for `wrangler deploy` users; keep the two lists in step (v47).
BASE = '/home/hatch/workspace/goals/ain-shop-voice-only-shopping-app/hidden_files/cloudflare-deploy'

s = subprocess.run(['python3', BASE + '/upload-session.py'],
                   capture_output=True, text=True, timeout=1500)
print('--- session RC:', s.returncode)
print(s.stdout[:800])
print(s.stderr[:500])
m_session = re.search(r'(cfwau_[A-Za-z0-9_\-\.]+)', s.stdout)
m_completion = re.search(r'_jwt\\?":\s*\\?"(eyJ[A-Za-z0-9_\-\.]+)', s.stdout)
completion_jwt = None
if m_session:
    session_jwt = m_session.group(1)
    print('session JWT obtained (unexpected buckets), len', len(session_jwt))
    print('UNEXPECTED_BUCKETS: assets changed since last deploy; aborting')
    sys.exit(1)
elif m_completion:
    completion_jwt = m_completion.group(1)
    print('assets already uploaded (0 buckets); completion JWT len', len(completion_jwt))
else:
    print('NO_JWT'); print(s.stdout[:1500]); sys.exit(1)

bundle = open(BASE + '/_worker.bundle.d1.js', 'rb').read()
import hashlib
print('bundle sha256:', hashlib.sha256(bundle).hexdigest(), 'bytes:', len(bundle))
b64 = base64.b64encode(gzip.compress(bundle, compresslevel=9)).decode()
print('bundle gzip+base64', len(b64), 'chars')

code = (
    "async () => {"
    " const b64 = \"" + b64 + "\";"
    " const bytes = Uint8Array.from(atob(b64), c => c.charCodeAt(0));"
    " let bundle;"
    " try {"
    "   const ds = new DecompressionStream('gzip');"
    "   bundle = await new Response(new Blob([bytes]).stream().pipeThrough(ds)).text();"
    " } catch (e) { return { error: 'gunzip failed: ' + String(e && e.message || e) }; }"
    " if (!bundle || bundle.length < 100000) return { error: 'bundle too short', bundleLen: bundle ? bundle.length : 0 };"
    " const metadata = {"
    "   main_module: '_worker.js',"
    "   bindings: ["
    "     { name: 'ASSETS', type: 'assets' },"
    "     { name: 'BAIN_DB', type: 'd1', id: 'af2bee35-d60a-4717-b5b5-d63959de0b2f' },"
    "     { name: 'BAIN_DB_SHOES', type: 'd1', id: '85a7cec2-2142-4ac3-a0ea-028736dd85bb' },"
    "     { name: 'BAIN_DB_BEAUTY', type: 'd1', id: '450756e5-6b54-4a31-94bc-1d969749b6b7' },"
    "     { name: 'BAIN_DB_GAMES', type: 'd1', id: '9dbcc30b-560b-44c0-9ad7-6f4e291dcdbd' },"
    "     { name: 'BAIN_DB_HOME', type: 'd1', id: '6c5f0e13-5325-49b6-b832-be2d7202ba3c' },"
    "     { name: 'BAIN_DB_LUXURY', type: 'd1', id: 'f15cf8a9-8376-4b70-9d52-34a9c44297cd' }"
    "   ],"
    "   compatibility_date: '2026-08-01',"
    "   compatibility_flags: ['nodejs_compat'],"
    "   assets: { jwt: '" + completion_jwt + "' }"
    " };"
    " const form = new FormData();"
    " form.append('metadata', new Blob([JSON.stringify(metadata)], { type: 'application/json' }));"
    " form.append('_worker.js', new Blob([bundle], { type: 'application/javascript+module' }), '_worker.js');"
    " let put;"
    " try {"
    "   put = await cloudflare.request({ method: 'PUT',"
    "     path: '/accounts/1c2af07314007bab930917de72a287f4/workers/scripts/ain-shop', body: form });"
    " } catch (e) { put = { error: String(e && e.message || e) }; }"
    " return { bundleLen: bundle.length,"
    "   hasFilterWithCore: bundle.includes('filterWithCore'),"
    "   hasTitleHeadNoun: bundle.includes('titleHeadNoun'),"
    "   hasHeadConfirmed: bundle.includes('head-confirmed'),"
    "   hasFeedMatchesForD1: bundle.includes('feedMatchesForD1'),"
    "   hasSplitDbs: bundle.includes('BAIN_DB_LUXURY') && bundle.includes('BAIN_DB_HOME'),"
    "   hasIndexFirstApplies: bundle.includes('indexFirstApplies'),"
    "   hasCacheV31u: bundle.includes('sc:v31u'),"
    "   hasLoadFeed: bundle.includes('loadFeedToD1'),"
    "   hasLoadToken: bundle.includes('LOAD_TOKEN'),"
    "   bundleHead: bundle.slice(0, 80), put };"
    "}"
)
args = {"code": code}
proc = subprocess.run(
    ["/opt/hatch/bin/cloudflare", "execute", "--arguments-json", json.dumps(args)],
    capture_output=True, text=True, timeout=1500,
)
print('--- put RC:', proc.returncode)
print('STDOUT:', proc.stdout[:5000])
print('STDERR:', proc.stderr[:1000])
