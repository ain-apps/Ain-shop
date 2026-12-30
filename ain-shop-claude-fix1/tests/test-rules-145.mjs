// AIN Shop test 145 — Nati's five (Dec 30 2026): replay rig, phone-test trace, intent-match gate,
// deploy preflight + canary, eBay provider behind a flag. Offline, fake fetch / fake D1, 0 cents.
//   node tests/test-rules-145.mjs        (NOT proof from a phone)
import fs from 'node:fs'; import vm from 'node:vm'; import path from 'node:path'; import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const FILES = path.resolve(ROOT, '..'); const SHARED = path.join(FILES, 'ain-shop-shared');
const HIDDEN = path.resolve(FILES, '..', 'hidden_files');
const rd = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');
const rdA = (f) => fs.readFileSync(path.join(FILES, 'ain-shop-android-app/app/src/main/java/com/ainshop/app', f), 'utf8');
let pass = 0, fail = 0;
const check = (name, ok, detail) => { if (ok) { pass++; console.log('  ok   ' + name); } else { fail++; console.log('  FAIL ' + name + (detail !== undefined ? '  ' + JSON.stringify(detail).slice(0, 400) : '')); } };

// ---------- 1. voice replay rig ----------
console.log('1. Voice replay rig (60 synthetic clips; web gates + Android parity fixture)');
const vr = spawnSync(process.execPath, [path.join(ROOT, 'tests/test-voice-replay.mjs')], { cwd: ROOT, encoding: 'utf8' });
const perGate = (/per gate: (.*)/.exec(vr.stdout) || [])[1] || '';
check('1a replay rig exits 0: ' + perGate, vr.status === 0, vr.stdout.split('\n').filter((l) => /FAIL/.test(l)).slice(0, 5));
check('1b 60 clips, 4 gates each 100% (G1 21/21, G2 14/14, G3 15/15, G4 10/10) + parity fixture current', /G1 21\/21, G2 14\/14, G3 15\/15, G4 10\/10, G5 current/.test(perGate), perGate);
check('1c cough + "the"/"hmm" no longer skips the noise drop: freshWords on web (ai.js realNewWords) + Android (LiveCall)', /freshWords/.test(rd('bargein.js')) && /\(b\.freshWords \|\| b\.newWords\)\(text, her\)/.test(rd('ai.js')) && /BargeIn\.freshWords\(text, her\)/.test(rdA('live/LiveCall.kt')) && /fun freshWords/.test(rdA('live/BargeIn.kt')));
check('1d Android port + parity test exist', /object VoiceReplay/.test(rdA('live/VoiceReplay.kt')) && fs.existsSync(path.join(FILES, 'ain-shop-android-app/app/src/test/java/com/ainshop/app/live/VoiceReplayParityTest.kt')));

// ---------- 2. phone-test trace ----------
console.log('2. "that was wrong" -> trace saved + code said');
const store = {}; const posted = [];
const c = { console, Math, JSON, Date, Promise, navigator: { userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0)' },
  localStorage: { getItem: (k) => (k in store ? store[k] : null), setItem: (k, v) => { store[k] = String(v); }, removeItem: (k) => { delete store[k]; } },
  fetch: (u, o) => { posted.push({ u, body: JSON.parse(o.body) }); return Promise.resolve({ ok: true }); } };
c.window = c; vm.createContext(c);
c.BAIN_APP = { S: { lang: 'en', query: { query: 'milk' }, results: [{ title: 'Kroger 2% Milk', price: 2.99, store: 'Kroger' }, { title: 'Mochi Milk Detergent', price: 24.5, store: 'eCosmetics' }] } };
c.BAIN_VOICEMODE = { BUILD: 'test 145' }; c.BAIN_AI = { _state: { log: ['--- start', 'turn:milk', 'tool:search'] } };
vm.runInContext(rd('phonetrace.js'), c);
const PT = c.BAIN_PHONETRACE; let said = null;
const handled = PT.command('That was wrong.', (l) => { said = l; }, 'call');
const saved = JSON.parse(store['bain:phonetraces'] || '[]');
check('2a handled (never a search), code said, saved on phone, posted to /api/test/trace', handled === true && /^Saved\. Trace code [A-Z0-9](, [A-Z0-9]){4}\.$/.test(said) && saved.length === 1 && posted.length === 1 && posted[0].u === '/api/test/trace', { said, saved, posted });
const t = saved[0] || {};
check('2b trace holds build, platform, mode, what he asked, top results, event log; spoken code = saved id', t.build === 'test 145' && t.platform === 'iphone' && t.mode === 'call' && t.query === 'milk' && t.results.length === 2 && t.results[1].store === 'eCosmetics' && t.log.length === 3 && said.replace(/[^A-Z0-9]/g, '').endsWith(t.id) && /^[ACEFHJKLMNPRTUWXY347]{5}$/.test(t.id), t);
check('2c not for one result ("that one was wrong" stays feedback.js) / not "wrong size shoes"', !PT.match('that one was wrong') && !PT.match('number 2 was wrong') && !PT.match('wrong size shoes') && PT.match('זה לא נכון'));
check('2d wired: commands.js table (typed/turn/call), index.html + sw precache; Android turn + live paths', /id: 'phonetrace', g: 'BAIN_PHONETRACE'/.test(rd('commands.js')) && /<script src="phonetrace\.js">/.test(rd('pages/index.html')) && /'phonetrace\.js'/.test(rd('sw.js'))
  && /PhoneTrace\.match\(heard\)/.test(rdA('ui/AppViewModel.kt')) && /PhoneTrace\.match\(text\)\) return TurnDecision\.Trace/.test(rdA('live/LiveTurns.kt')) && /TurnDecision\.Trace ->/.test(rdA('live/LiveCall.kt')));
// worker endpoint with a fake D1
const W = await import(path.join(ROOT, '_worker.js'));
function fakeDB() {
  const kv = {}, traces = {};
  return { traces, prepare(sql) { let args = []; const st = { bind(...a) { args = a; return st; },
    async run() { if (/INSERT OR REPLACE INTO phone_traces/.test(sql)) traces[args[0]] = { id: args[0], at: args[2], build: args[4], platform: args[5], body: args[6] }; return { meta: {} }; },
    async first() { if (/INSERT INTO kv/.test(sql)) { kv[args[0]] = (kv[args[0]] || 0) + args[1]; return { v: String(kv[args[0]]) }; } if (/FROM phone_traces/.test(sql)) return traces[args[0]] || null; return null; },
    async all() { return { results: [] }; } }; return st; } };
}
const db = fakeDB();
const post = (env, body) => W.default.fetch(new Request('https://test-ain-shop.natimedwed.workers.dev/api/test/trace', { method: 'POST', headers: { 'content-type': 'application/json', origin: 'https://test-ain-shop.natimedwed.workers.dev' }, body: JSON.stringify(body) }), env, { waitUntil() {} });
const get = (env, id) => W.default.fetch(new Request('https://test-ain-shop.natimedwed.workers.dev/api/test/trace?id=' + id), env, { waitUntil() {} });
let r = await post({ BAIN_DB: db, TEST_LIMITS: '1' }, t);
let rGet = await get({ BAIN_DB: db, TEST_LIMITS: '1' }, t.id); const gj = await rGet.json();
check('2e test site: POST stores under the code, GET ?id=CODE reads it back (cleaned)', r.status === 200 && db.traces[t.id] && rGet.status === 200 && gj.trace.query === 'milk' && gj.trace.results.length === 2, { s: r.status, gj });
const db2 = fakeDB();
r = await post({ BAIN_DB: db2 }, t); rGet = await get({ BAIN_DB: db2 }, t.id);
check('2f live (no TEST_LIMITS): 404 on POST and GET, nothing stored', r.status === 404 && rGet.status === 404 && Object.keys(db2.traces).length === 0);
r = await post({ BAIN_DB: db, TEST_LIMITS: '1' }, { id: 'bad!!', said: 'x' });
check('2g bad code refused (400)', r.status === 400);
const scriptDoc = path.join(SHARED, 'phone-test-145.md');
check('2h 10-minute phone-test script exists (3 platforms, trace codes)', fs.existsSync(scriptDoc) && /that was wrong/i.test(fs.readFileSync(scriptDoc, 'utf8')) && /Android/.test(fs.readFileSync(scriptDoc, 'utf8')) && /iPhone/.test(fs.readFileSync(scriptDoc, 'utf8')));

// ---------- 3-5 appended below ----------
const MORE = path.join(ROOT, 'tests', 'test-rules-145-more.mjs');
if (fs.existsSync(MORE)) { const m = await import(MORE); const res = await m.run({ check, ROOT, FILES, SHARED, HIDDEN, rd, rdA, W }); }

console.log(`\ntest 145 rules: ${pass} passed, ${fail} failed (offline / fake fetch / fake D1 — not proof from a phone)`);
process.exit(fail ? 1 : 0);
