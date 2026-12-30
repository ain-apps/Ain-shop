// verify-shared.mjs — the one check after any change, on any platform.
// Usage: node tools/verify-shared.mjs
// Checks, all offline, nothing deployed, no keys or tokens:
//   1. api-contract.json matches the ONE web copy's _worker.js (both directions)
//   2. addresses: Android generated file + both iPhone wrappers match config.json
//   3. the generated Android ApiEndpoints.kt is up to date
//   4. build markers in sync: config test_build = web BUILD ('test N') = sw.js
//      cache = both iPhone wrappers' CURRENT_PROJECT_VERSION = Android TEST_BUILD
//   5b. the hearing vocabulary (make-hearing-vocab.mjs) is fresh on web + Android
//   5a. the turn vocabulary (make-turn-vocab.mjs, test 136: 54-language yes / no + read-back words) is fresh on Android
//   5. voice-rule parity fixtures are fresh (the web rules did not change
//      without the Android ports being re-checked)
//   6. the Android app answers the search clarify contract (fields it must read)
//   7. every path in features.json exists on disk
// Exit 0 when everything matches, 1 with a list when it does not.
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { checkContract, sharedDir, webDir } from './extract-contract.mjs';
import { generateApiEndpoints, androidApiPath, androidDir } from './generate-android-api.mjs';

const dir = sharedDir();
const WEB = webDir();
const AND = androidDir(dir);
let fail = 0;
function check(name, ok, extra) {
  console.log((ok ? 'PASS ' : 'FAIL ') + name + (extra ? ' :: ' + extra : ''));
  if (!ok) fail++;
}
const read = (p) => fs.readFileSync(p, 'utf8');
const config = JSON.parse(read(path.join(dir, 'config.json')));
console.log('web source: ' + path.relative(process.cwd(), WEB) + '   android: ' + path.relative(process.cwd(), AND));

// 1. Contract vs worker
const c = checkContract();
check('contract matches worker', c.problems.length === 0,
  c.problems.length ? c.problems.join('; ') : `${c.workerCount} worker routes, ${c.contractCount} contract routes`);

// 2. Addresses
const apiKt = read(androidApiPath(dir));
check('Android LIVE_BASE_URL matches config.api_base_url', apiKt.includes(`LIVE_BASE_URL = "${config.api_base_url}"`));
check('Android TEST_BASE_URL matches config.test_site_url', apiKt.includes(`TEST_BASE_URL = "${config.test_site_url}"`));
const wrappers = (config.ios_wrapper_dirs || []).map((d) => path.resolve(dir, d));
for (const w of wrappers) {
  const swift = path.join(w, 'AINShop', 'WebView.swift');
  if (!fs.existsSync(swift)) { check(`iPhone wrapper ${path.basename(w)} exists`, false, swift); continue; }
  const src = read(swift);
  const m = /static let siteURL = URL\(string: "([^"]+)"\)/.exec(src);
  const url = m ? m[1].replace(/\/$/, '') : '(not found)';
  check(`iPhone wrapper ${path.basename(w)} siteURL is the test or live address in config`, url === config.test_site_url || url === config.site_url, url);
}

// 3. Generated file freshness
const strip = (s) => s.split('\n').filter((l) => !l.startsWith('// Generated: ')).join('\n');
check('generated ApiEndpoints.kt is up to date', strip(generateApiEndpoints(dir)) === strip(apiKt), 're-run node tools/generate-android-api.mjs if FAIL');

// 4. Build markers
const N = Number(config.test_build);
const vm = read(path.join(WEB, 'voicemode.js'));
const sw = read(path.join(WEB, 'sw.js'));
const webBuild = (/var BUILD = 'test (\d+)'/.exec(vm) || [])[1];
const swBuild = (/ainshop-v\d+-test(\d+)/.exec(sw) || [])[1];
check(`web voicemode.js BUILD = test ${N}`, Number(webBuild) === N, 'found ' + webBuild);
check(`web sw.js cache = test${N}`, Number(swBuild) === N, 'found ' + swBuild);
for (const w of wrappers) {
  const pbx = path.join(w, 'AINShop', 'AINShop.xcodeproj', 'project.pbxproj');
  if (!fs.existsSync(pbx)) { check(`iPhone ${path.basename(w)} project.pbxproj exists`, false); continue; }
  const nums = [...read(pbx).matchAll(/CURRENT_PROJECT_VERSION = (\d+);/g)].map((m) => Number(m[1]));
  check(`iPhone ${path.basename(w)} CURRENT_PROJECT_VERSION = ${N}`, nums.length > 0 && nums.every((x) => x === N), nums.join(','));
}
check(`Android ApiEndpoints.TEST_BUILD = ${N}`, apiKt.includes(`TEST_BUILD = ${N}`));
const gradle = read(path.join(AND, 'app', 'build.gradle.kts'));
check('Android build.gradle reads the build number from the shared config', /test_build/.test(gradle) && /config\.json/.test(gradle));

// 5. Parity fixtures
try {
  const out = execFileSync(process.execPath, [path.join(dir, 'tools', 'make-parity-fixtures.mjs'), '--check'], { encoding: 'utf8' });
  check('voice-rule parity fixtures are fresh', true, out.trim());
} catch (e) {
  check('voice-rule parity fixtures are fresh', false, String(e.stdout || e.message).trim());
}
// Free order items 4-5 (Dec 23): the ONE hearing vocabulary (web hearvocab.js +
// Android rules/HearingVocab.kt) is generated from the web search vocabulary.
try {
  const out = execFileSync(process.execPath, [path.join(dir, 'tools', 'make-hearing-vocab.mjs'), '--check'], { encoding: 'utf8' });
  check('hearing vocabulary (web hearvocab.js = Android HearingVocab.kt) is fresh', true, out.trim().split('\n').join('; '));
} catch (e) {
  check('hearing vocabulary (web hearvocab.js = Android HearingVocab.kt) is fresh', false, String(e.stdout || e.message).trim());
}

// 5a. Test 136: the turn vocabulary (yes / no in all 54 languages + the read-back word lists) on Android = the web
try {
  const out = execFileSync(process.execPath, [path.join(dir, 'tools', 'make-turn-vocab.mjs'), '--check'], { encoding: 'utf8' });
  check('turn vocabulary (web vcmd-i18n.js + turntalk.js = Android TurnVocab.kt) is fresh', true, out.trim());
} catch (e) {
  check('turn vocabulary (web vcmd-i18n.js + turntalk.js = Android TurnVocab.kt) is fresh', false, String(e.stdout || e.message).trim());
}

// 5b. Better live voice on Android: the session set-up and voice-mode rules generated from the web
try {
  const out = execFileSync(process.execPath, [path.join(dir, 'tools', 'make-live-config.mjs'), '--check'], { encoding: 'utf8' });
  check('Android live-voice config + voicemode fixture are fresh', true, out.trim());
} catch (e) {
  check('Android live-voice config + voicemode fixture are fresh', false, String(e.stdout || e.message).trim());
}

// 5c. Test 139 (R7): one spoken-lines table — web spokenlines.js and Android SpokenLines.kt generated from lines/spoken-lines.json
try {
  const out = execFileSync(process.execPath, [path.join(dir, 'tools', 'make-spoken-lines.mjs'), '--check'], { encoding: 'utf8' });
  check('spoken lines (web spokenlines.js = Android SpokenLines.kt = lines/spoken-lines.json) are fresh', true, out.trim());
} catch (e) {
  check('spoken lines (web spokenlines.js = Android SpokenLines.kt = lines/spoken-lines.json) are fresh', false, String(e.stdout || e.message).trim());
}

// 5c2. Test 143: one category-rules table — web categoryrules.js, Android CategoryRules.kt and the parity
// fixture parity/categoryrules.json generated from lines/category-rules.json (+ the cat_* spoken lines)
try {
  const out = execFileSync(process.execPath, [path.join(dir, 'tools', 'make-category-rules.mjs'), '--check'], { encoding: 'utf8' });
  check('category rules (web categoryrules.js = Android CategoryRules.kt = lines/category-rules.json, parity fixture) are fresh', true, out.trim());
} catch (e) {
  check('category rules (web categoryrules.js = Android CategoryRules.kt = lines/category-rules.json, parity fixture) are fresh', false, String(e.stdout || e.message).trim());
}

// 5d. Test 140 (Build 2): recorded-lines catalog — Android VoiceLines.kt generated from web voicelines.js
try {
  const out = execFileSync(process.execPath, [path.join(dir, 'tools', 'make-voice-lines.mjs'), '--check'], { encoding: 'utf8' });
  check('recorded-lines catalog (web voicelines.js = Android VoiceLines.kt) is fresh', true, out.trim());
} catch (e) {
  check('recorded-lines catalog (web voicelines.js = Android VoiceLines.kt) is fresh', false, String(e.stdout || e.message).trim());
}

// 6. Search clarify contract — the server's fields the Android app must read
const worker = read(path.join(WEB, '_worker.js'));
{
  const live = JSON.parse(read(path.join(AND, 'app/src/main/assets/live/realtime-config.json')));
  const lc = read(path.join(AND, 'app/src/main/java/com/ainshop/app/live/LiveAndroid.kt'));
  check('Android live voice uses the server session route (same as web/iPhone)', worker.includes(`url.pathname === '${live.session_path}'`) && worker.includes(`'${live.heartbeat_path}'`) && worker.includes(`'${live.end_path}'`), live.session_path);
  check('server answers with x-bain-call + x-bain-max-seconds (Android reads both)', /'x-bain-call': id, 'x-bain-max-seconds'/.test(worker) && lc.includes('x-bain-call') && lc.includes('x-bain-max-seconds'));
  check(`Android live config model = server MODEL (${live.server_model})`, worker.includes(`const MODEL = '${live.server_model}'`));
}
const modelsAll = read(path.join(AND, 'app/src/main/java/com/ainshop/app/data/Models.kt'));
const models = modelsAll.split('data class SearchResponse(')[1].split('\n)')[0] + '\n' + modelsAll.split('data class SearchRequest(')[1].split('\n)')[0];
check('server search sends clarify {item, options} + say + needs_type', /needs_type: true, clarify: \{ item: bc\.item, options: bc\.options \}, say: bc\.question/.test(worker));
check('server honours broad_ok', /b\.broad_ok !== true/.test(worker));
check('Android SearchResponse reads query as text from either shape (string or {query, raw_query}: test 143 QueryTextAdapter)', /@JsonAdapter\(QueryTextAdapter::class\)\s*val query: String\?/.test(models) && /class QueryTextAdapter/.test(modelsAll));
check('Android SearchResponse reads clarify + say + needs_type', /val clarify: ClarifyPayload\?/.test(models) && /"needs_type"/.test(models) && /val say: String\?/.test(models));
check('Android SearchRequest can send broad_ok', /"broad_ok"\) val broadOk/.test(models));

// 7. Feature registry paths exist
const features = JSON.parse(read(path.join(dir, 'features.json')));
const missing = [];
for (const f of features.features) {
  for (const p of f.website || []) {
    const rel = p.replace(/^web\//, '');
    if (!fs.existsSync(path.join(WEB, rel))) missing.push(`${f.id}: website ${p}`);
  }
  for (const p of f.android || []) {
    if (!fs.existsSync(path.join(AND, 'app', 'src', 'main', 'java', 'com', 'ainshop', 'app', p))) missing.push(`${f.id}: android ${p}`);
  }
}
check('features.json paths exist', missing.length === 0, missing.join('; '));

console.log(fail === 0 ? 'ALL SHARED CHECKS PASS' : `${fail} CHECK(S) FAILED`);
process.exitCode = fail === 0 ? 0 : 1;
