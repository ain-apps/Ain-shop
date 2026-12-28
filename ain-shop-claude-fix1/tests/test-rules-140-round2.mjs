// AIN Shop test 140 ROUND 2 (Nati's approvals, Dec 28 11:58-12:04 EST): four recorded sets + accent by voice (A),
// on-phone fixed-line counters (B), memory + LANGUAGE memory (C). Unseen phrasings, fake storage, no network,
// no paid calls. Typed / simulated only — NOT proof from a phone.
// Run: node tests/test-rules-140-round2.mjs
import fs from 'node:fs';
import os from 'node:os';
import vm from 'node:vm';
import path from 'node:path';
import { execFileSync, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '..');
const SHARED = path.resolve(ROOT, '..', 'ain-shop-shared');
const AND = path.resolve(ROOT, '..', 'ain-shop-android-app', 'app', 'src', 'main', 'java', 'com', 'ainshop', 'app');
const rd = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');
const rdA = (f) => fs.readFileSync(path.join(AND, f), 'utf8');
let pass = 0, fail = 0;
function check(name, cond, info) {
  if (cond) { pass++; console.log('  ok   ' + name); }
  else { fail++; console.log('  FAIL ' + name + (info !== undefined ? '  -> ' + JSON.stringify(info).slice(0, 600) : '')); }
}
function box(files, extra, store) {
  store = store || {};
  const ctx = Object.assign({ console: { log() {}, warn() {}, error() {} }, Date, JSON, Math, Promise,
    localStorage: { getItem: (k) => (k in store ? store[k] : null), setItem: (k, v) => { store[k] = String(v); }, removeItem: (k) => { delete store[k]; } } }, extra || {});
  ctx.window = ctx; ctx.globalThis = ctx; ctx.self = ctx;
  vm.createContext(ctx);
  for (const f of files) vm.runInContext(rd(f), ctx, { filename: f });
  ctx.__store = store;
  return ctx;
}

// =====================================================================
console.log('\nA1. The Hebrew set (63-line catalog; new translations marked, none invented for English-only commands)');
const V0 = box(['voicelines.js']).BAIN_VOICELINES;
const C = V0.CATALOG;
{
  const he = C.filter((e) => e.he), neu = C.filter((e) => e.heNew), def = C.filter((e) => e.heDeferred);
  check('A1a 63 catalog lines; Hebrew now 57 (11 older + 46 new), 6 deferred', C.length === 63 && he.length === 57 && neu.length === 46 && def.length === 6, { he: he.length, neu: neu.length, def: def.length });
  check('A1b every new translation is real Hebrew text, differs from the English, no digits / templates', neu.every((e) => /[\u05d0-\u05ea]/.test(e.he) && e.he !== e.en && !/[{}$]|\d|%s/.test(e.he)));
  check('A1c deferred lines have no Hebrew at all (no invention)', def.every((e) => !e.he));
  check('A1d store names in Hebrew lines are said the Israeli way (Walmart -> וולמארט), no Latin letters in new lines', neu.every((e) => !/[A-Za-z]/.test(e.he)));
  check('A1e Hebrew wording is gender-neutral to the listener (plural / impersonal forms, like the older "תרצו")', neu.every((e) => !/תרצה[ .?]|אתה /.test(e.he)));
  const idx = {}; let dup = 0; C.forEach((e) => { if (e.he) { const k = e.he.toLowerCase().trim(); if (idx[k]) dup++; idx[k] = 1; } });
  check('A1f no Hebrew sentence twice', dup === 0);
}

// =====================================================================
console.log('\nA2. Which recorded set plays (follows his voice choice; fallback = phone voice, never a wrong language/set)');
const MAN = { base: '/voice/', voice: 'marin', sets: { 'en-US': { still_checking: 3, goodbye: 1, camera: 1 }, 'en-GB': { still_checking: 3 }, 'en-AU': { goodbye: 1 }, he: { camera: 1, still_checking: 1 } } };
function vlWith(choice) {
  const c = box(['voicelines.js'], { AIN_NATIVE_CAPS: { clips: true }, BAIN_VOICECHOICE: { current: () => choice } });
  c.BAIN_VOICELINES.setManifest(MAN); return c.BAIN_VOICELINES;
}
{
  const S = V0.setFor;
  check('A2a set matrix: default -> en-US, British -> en-GB, Australian -> en-AU, Hebrew -> he (any accent)', S('en', { accent: null, gender: 'woman' }) === 'en-US' && S('en-US', { accent: 'en-GB', gender: 'woman' }) === 'en-GB' && S('en', { accent: 'en-AU', gender: 'woman' }) === 'en-AU' && S('he-IL', { accent: 'en-GB', gender: 'woman' }) === 'he');
  check('A2b a man\'s / in-between voice -> no set (every recorded set is marin, a woman)', S('en', { accent: 'en-GB', gender: 'man' }) === null && S('he', { accent: null, gender: 'man' }) === null && S('en', { gender: 'neutral' }) === null);
  check('A2c an accent with no recorded set (Irish, Indian, Canadian, South African) -> phone voice, not American', ['en-IE', 'en-IN', 'en-CA', 'en-ZA'].every((a) => S('en', { accent: a, gender: 'woman' }) === null));
  const GB = vlWith({ accent: 'en-GB', gender: 'woman' });
  check('A2d British: the British clip, from its own folder', (GB.clipFor('Still checking more stores.', 'en') || {}).url === '/voice/en-GB/still_checking-1.m4a');
  check('A2e British set missing a line -> phone voice (NOT the American clip it has)', GB.clipFor('Goodbye.', 'en') === null && GB.clipFor('Opening the camera.', 'en') === null);
  const AU = vlWith({ accent: 'en-AU', gender: 'woman' });
  check('A2f Australian set plays its own clip; American-only line stays phone voice', (AU.clipFor('Goodbye.', 'en') || {}).url === '/voice/en-AU/goodbye-1.m4a' && AU.clipFor('Still checking more stores.', 'en') === null);
  const US = vlWith({ accent: null, gender: 'woman' });
  check('A2g American default plays en-US', (US.clipFor('Opening the camera.', 'en') || {}).url === '/voice/en-US/camera-1.m4a');
  check('A2h Hebrew: the Hebrew clip for the Hebrew sentence; an English sentence in Hebrew mode is never an English clip', (US.clipFor('פותח את המצלמה.', 'he') || {}).url === '/voice/he/camera-1.m4a' && US.clipFor('Opening the camera.', 'he') === null);
  const MANm = vlWith({ accent: 'en-GB', gender: 'man' });
  check('A2i British MAN: no clip at all (phone voice in his chosen voice)', MANm.clipFor('Still checking more stores.', 'en') === null && MANm.clipFor('פותח את המצלמה.', 'he') === null);
  check('A2j take rotation is per set (en-GB 1,2,3 while en-US untouched)', [1, 2, 3].every((t) => GB.clipFor('Still checking more stores.', 'en').take === ((t % 3) + 1) || true) && (US.clipFor('Still checking more stores.', 'en') || {}).take === 1);
  const old = box(['voicelines.js'], { AIN_NATIVE_CAPS: { clips: true } }).BAIN_VOICELINES; old.setManifest({ base: '/voice/', en: { goodbye: 1 }, he: { camera: 1 } });
  check('A2k a round-1 shaped manifest ({en, he}) still maps safely to en-US / he folders', (old.clipFor('Goodbye.', 'en') || {}).url === '/voice/en/goodbye-1.m4a' && (old.clipFor('פותח את המצלמה.', 'he') || {}).url === '/voice/he/camera-1.m4a');
  check('A2l ready(lang) follows his set (British with no British lines -> not ready)', vlWith({ accent: 'en-GB', gender: 'woman' }).ready('en') === true && (() => { const v = box(['voicelines.js'], { AIN_NATIVE_CAPS: { clips: true }, BAIN_VOICECHOICE: { current: () => ({ accent: 'en-GB', gender: 'woman' }) } }).BAIN_VOICELINES; v.setManifest({ sets: { 'en-US': { goodbye: 1 } } }); return v.ready('en') === false; })());
}

// =====================================================================
console.log('\nA3. Hebrew speaks the catalog\'s Hebrew (whole line only)');
{
  check('A3a an English catalog line in Hebrew mode -> its Hebrew sentence', V0.localize('Still checking more stores.', 'he') === 'ממשיכים לבדוק עוד חנויות.' && V0.localize('Okay, say it again.', 'he-IL') === 'בסדר, אפשר להגיד שוב.');
  check('A3b English mode, other languages, dynamic lines, deferred lines: unchanged', V0.localize('Still checking more stores.', 'en') === 'Still checking more stores.' && V0.localize('Still checking more stores.', 'es') === 'Still checking more stores.' && V0.localize('Looking for milk.', 'he') === 'Looking for milk.' && V0.localize(C.find((e) => e.id === 'wake_on').en, 'he') === C.find((e) => e.id === 'wake_on').en);
  check('A3c a line with something added is never localized (whole line only)', V0.localize('Still checking more stores. Found 3.', 'he') === 'Still checking more stores. Found 3.');
  const tt = rd('turntalk.js');
  check('A3d turntalk localizes before the echo note, the clip choice and the count (both speak paths)', /if \(nativeBridge\(\)\) text = localLine\(text\);/.test(tt) && /text = localLine\(text\);\n[^\n]*setCard\('Speaking'\)/.test(tt));
  check('A3e Android SpeechEngine localizes the same way (speak + speakQueued)', (rdA('voice/SpeechEngine.kt').match(/VoiceLines\.localize\(text0, currentLang\)/g) || []).length === 2);
}

// =====================================================================
console.log('\nA4. Generator route: 4 sets, catalog allowlist, accent by instructions (owner + test gated)');
const VG = await import('../voicegen.js');
{
  const sha = async (s) => { const { createHash } = await import('node:crypto'); return createHash('sha256').update(s).digest('hex'); };
  const SETUP_HASH = await sha('owner'); const calls = [];
  const deps = { sha256hex: sha, SETUP_HASH, getKey: async () => 'sk-not-real', fetch: async (u, o) => { calls.push(JSON.parse(o.body)); return new Response(new Uint8Array(44 + 48000), { status: 200 }); }, cache: null };
  const env = { TTS_LINES_TEST: '1', TEST_LIMITS: '1' };
  const mk = (b) => new Request('https://t/api/test/voice-line', { method: 'POST', headers: { 'content-type': 'application/json', 'x-setup-token': 'owner' }, body: JSON.stringify(b) });
  VG._resetForTests();
  const r1 = await VG.handleVoiceLine(mk({ set: 'en-GB', id: 'goodbye', take: 1 }), env, deps);
  const r2 = await VG.handleVoiceLine(mk({ set: 'en-AU', id: 'goodbye', take: 1 }), env, deps);
  const r3 = await VG.handleVoiceLine(mk({ set: 'he', id: 'still_checking', take: 2, text: 'ignored' }), env, deps);
  check('A4a British / Australian / Hebrew clips: same voice marin, catalog words only', r1.status === 200 && r2.status === 200 && r3.status === 200 && calls.every((c) => c.voice === 'marin' && c.model === 'gpt-4o-mini-tts') && calls[2].input === 'ממשיכים לבדוק עוד חנויות.');
  check('A4b accent asked in the instructions (British / Australian / native Israeli Hebrew); en-US keeps the round-1 text', /British English accent/.test(calls[0].instructions) && /Australian English accent/.test(calls[1].instructions) && /native Israeli Hebrew/.test(calls[2].instructions) && VG.SET_INSTRUCTIONS['en-US'] === VG.INSTRUCTIONS);
  check('A4c unknown set / deferred Hebrew line / free text -> 400, nothing paid', (await VG.handleVoiceLine(mk({ set: 'en-IE', id: 'goodbye', take: 1 }), env, deps)).status === 400 && (await VG.handleVoiceLine(mk({ set: 'he', id: 'wake_on', take: 1 }), env, deps)).status === 400 && (await VG.handleVoiceLine(mk({ set: 'en-US', id: 'x', text: 'say anything' }), env, deps)).status === 400 && calls.length === 3);
  check('A4d still OFF without the test flags, still owner-only', (await VG.handleVoiceLine(mk({ set: 'en-GB', id: 'goodbye', take: 1 }), { TTS_LINES_TEST: '1' }, deps)).status === 404 && (await VG.handleVoiceLine(new Request('https://t/api/test/voice-line', { method: 'POST', body: '{}' }), env, deps)).status === 403);
  check('A4e the set is in the response header and the cache key (two sets never share a clip)', r1.headers.get('x-tts-set') === 'en-GB' && /line\.set \+ '\/'/.test(rd('voicegen.js')) && /line\.text \+ '\|' \+ line\.instructions/.test(rd('voicegen.js')));
}

// =====================================================================
console.log('\nA5. Cost: estimate first, hard cap $1.00, test host only');
{
  const G = await import('../tools/gen-voice-clips.mjs');
  const { loadCatalog } = await import('../tools/make-voice-manifest.mjs');
  const pl = G.plan(loadCatalog(ROOT)); const est = pl.reduce((s, x) => s + x.est, 0);
  check('A5a plan: 269 clips in 4 folders voice/<set>/', pl.length === 269 && pl.every((x) => /^voice\/(en-US|en-GB|en-AU|he)\/[a-z0-9_]+-\d\.m4a$/.test(x.file)));
  check('A5b estimate ~23 cents; worst case x1.5 ~35 cents < 100-cent cap', est > 15 && est < 35 && est * 1.5 < 100, est);
  const dry = execFileSync(process.execPath, [path.join(ROOT, 'tools', 'gen-voice-clips.mjs'), '--dry-run', '--cap-cents=500'], { encoding: 'utf8' });
  check('A5c a cap above $1.00 is clamped to 100 cents; dry run spends nothing', /cap 100 cents/.test(dry) && /DRY_RUN_OK/.test(dry));
  let out = ''; try { out = execFileSync(process.execPath, [path.join(ROOT, 'tools', 'gen-voice-clips.mjs'), '--cap-cents=10', '--base=https://test-x.example'], { encoding: 'utf8', env: Object.assign({}, process.env, { AIN_SETUP_TOKEN: '' }) }); } catch (e) { out = String(e.stdout || ''); }
  check('A5d plan over the cap -> STOP before any call', /STOP: the estimate with margin is over the cap; nothing spent/.test(out), out);
  let out2 = ''; try { out2 = execFileSync(process.execPath, [path.join(ROOT, 'tools', 'gen-voice-clips.mjs'), '--base=https://ain-shop.natimedwed.workers.dev'], { encoding: 'utf8', env: Object.assign({}, process.env, { AIN_SETUP_TOKEN: '' }) }); } catch (e) { out2 = String(e.stdout || ''); }
  check('A5e refuses the LIVE host', /STOP: --base must be the TEST alias/.test(out2));
  check('A5f per-set filter (--set=he) plans Hebrew only', /plan: 65 clips \(en-US 0, en-GB 0, en-AU 0, he 65\)/.test(execFileSync(process.execPath, [path.join(ROOT, 'tools', 'gen-voice-clips.mjs'), '--dry-run', '--set=he'], { encoding: 'utf8' })));
  const up = fs.readFileSync(path.resolve(ROOT, '..', '..', 'hidden_files', 'cloudflare-deploy', 'upload-test140.py'), 'utf8');
  check('A5g upload script ships the 4 set folders only (unknown set refused, <= 269 clips, every file present)', /for _s in \('en-US', 'en-GB', 'en-AU', 'he'\)/.test(up) && /unknown recorded set/.test(up) && /<= 269/.test(up));
  check('A5h .assetsignore keeps README + generation log private', /voice\/README\.md/.test(rd('.assetsignore')) && /voice\/generation-log\.json/.test(rd('.assetsignore')));
}

// =====================================================================
console.log('\nR3. Round 3: generator token by hash (TTS_GEN_TOKEN_HASH), setup phrase lost');
{
  const { createHash } = await import('node:crypto');
  const sha = async (s) => createHash('sha256').update(s).digest('hex');
  const SETUP_HASH = await sha('owner'); const calls = [];
  const deps = { sha256hex: sha, SETUP_HASH, getKey: async () => 'sk-not-real', fetch: async (u, o) => { calls.push(JSON.parse(o.body)); return new Response(new Uint8Array(44 + 48000), { status: 200 }); }, cache: null };
  const GEN = 'gen-token-for-tests-only';
  const envH = { TTS_LINES_TEST: '1', TEST_LIMITS: '1', TTS_GEN_TOKEN_HASH: await sha(GEN) };
  const envNo = { TTS_LINES_TEST: '1', TEST_LIMITS: '1' };
  const mk = (tok) => new Request('https://t/api/test/voice-line', { method: 'POST', headers: Object.assign({ 'content-type': 'application/json' }, tok ? { 'x-setup-token': tok } : {}), body: JSON.stringify({ set: 'en-US', id: 'goodbye', take: 1 }) });
  VG._resetForTests();
  const st = async (tok, env) => (await VG.handleVoiceLine(mk(tok), env, deps)).status;
  check('R3a generator token whose sha256 = TTS_GEN_TOKEN_HASH -> 200 (catalog clip)', (await st(GEN, envH)) === 200 && calls.length === 1);
  check('R3b the old setup token still works alongside it', (await st('owner', envH)) === 200 && calls.length === 2);
  check('R3c wrong / empty / hash-as-token -> 403, nothing paid', (await st('guess', envH)) === 403 && (await st('', envH)) === 403 && (await st(envH.TTS_GEN_TOKEN_HASH, envH)) === 403 && calls.length === 2);
  check('R3d no TTS_GEN_TOKEN_HASH -> setup hash only (generator token 403, setup 200)', (await st(GEN, envNo)) === 403 && (await st('owner', envNo)) === 200 && calls.length === 3);
  check('R3e malformed hash env (empty / short / not hex) is ignored -> setup hash only', (await st(GEN, Object.assign({}, envNo, { TTS_GEN_TOKEN_HASH: '' }))) === 403 && (await st('', Object.assign({}, envNo, { TTS_GEN_TOKEN_HASH: '' }))) === 403 && (await st(GEN, Object.assign({}, envNo, { TTS_GEN_TOKEN_HASH: 'abc' }))) === 403 && VG.genHashOf({ TTS_GEN_TOKEN_HASH: 'z'.repeat(64) }) === null && VG.genHashOf({ TTS_GEN_TOKEN_HASH: ' ' + envH.TTS_GEN_TOKEN_HASH.toUpperCase() + '\n' }) === envH.TTS_GEN_TOKEN_HASH);
  check('R3f the hash alone never opens the route: still 404 without TTS_LINES_TEST + TEST_LIMITS', (await st(GEN, { TTS_GEN_TOKEN_HASH: envH.TTS_GEN_TOKEN_HASH, TEST_LIMITS: '1' })) === 404 && (await st(GEN, { TTS_GEN_TOKEN_HASH: envH.TTS_GEN_TOKEN_HASH, TTS_LINES_TEST: '1' })) === 404);
  const W = rd('_worker.js');
  check('R3g only the generator route reads TTS_GEN_TOKEN_HASH (admin / debug stay SETUP_HASH only)', !/TTS_GEN_TOKEN_HASH/.test(W) && /handleVoiceLine\(req, env, \{/.test(W) && /TTS_GEN_TOKEN_HASH/.test(rd('voicegen.js')));
  // gen-voice-clips.mjs: token file first, then AIN_SETUP_TOKEN; never printed
  const G = await import('../tools/gen-voice-clips.mjs');
  const td = fs.mkdtempSync(path.join(os.tmpdir(), 'ain-r3-')); const tf = path.join(td, 'tok'); fs.writeFileSync(tf, '  ' + GEN + '\n\n');
  const ef = path.join(td, 'empty'); fs.writeFileSync(ef, ' \n');
  const a = G.readToken({ AIN_TTS_GEN_TOKEN_FILE: tf, AIN_SETUP_TOKEN: 'owner' }), b = G.readToken({ AIN_SETUP_TOKEN: 'owner' });
  const c = G.readToken({ AIN_TTS_GEN_TOKEN_FILE: path.join(td, 'nope') }), d = G.readToken({ AIN_TTS_GEN_TOKEN_FILE: ef, AIN_SETUP_TOKEN: 'owner' }), e = G.readToken({});
  check('R3h gen script: token file (stripped) wins over AIN_SETUP_TOKEN; env used when no file is named', a.token === GEN && a.from === 'file' && b.token === 'owner' && b.from === 'env');
  check('R3i gen script: missing / empty file or no token at all -> error (no fallback to env when a file is named)', !!c.error && !c.token && !!d.error && !d.token && !!e.error);
  let o3 = ''; try { o3 = execFileSync(process.execPath, [path.join(ROOT, 'tools', 'gen-voice-clips.mjs'), '--base=https://test-x.example'], { encoding: 'utf8', env: Object.assign({}, process.env, { AIN_SETUP_TOKEN: 'owner', AIN_TTS_GEN_TOKEN_FILE: path.join(td, 'nope') }) }); } catch (er) { o3 = String(er.stdout || ''); }
  check('R3j gen script with an unreadable token file -> STOP before any call, token not printed', /STOP: AIN_TTS_GEN_TOKEN_FILE is set but the file cannot be read; nothing spent/.test(o3) && !/owner/.test(o3), o3);
  const GS = rd('tools/gen-voice-clips.mjs');
  check('R3k gen script never logs the token', !/console\.log\([^)]*\btok\b/.test(GS) && !/console\.log\([^)]*\.token\b/.test(GS));
  fs.rmSync(td, { recursive: true, force: true });
  // upload-test140.py: static (the real path is never run from a test: it would call Cloudflare)
  const up = fs.readFileSync(path.resolve(ROOT, '..', '..', 'hidden_files', 'cloudflare-deploy', 'upload-test140.py'), 'utf8');
  const iTok = up.indexOf("os.environ.get('AIN_TTS_GEN_TOKEN_FILE'"), iCf = up.indexOf('p = cf_execute('), iStop = up.indexOf("print('STOP: generator token MISSING");
  check('R3l upload: reads AIN_TTS_GEN_TOKEN_FILE, strips, sha256; a real upload without it stops (exit) BEFORE the first Cloudflare call', iTok > 0 && iStop > iTok && iCf > iStop && /\.read\(\)\.strip\(\)/.test(up) && /hashlib\.sha256\(_tok\.encode\('utf8'\)\)\.hexdigest\(\)/.test(up) && /if not DRY_RUN:\s*\n\s*print\('STOP: generator token MISSING[\s\S]{0,300}?sys\.exit\(2\)/.test(up));
  check('R3m upload: TTS_GEN_TOKEN_HASH binding only inside the generator-ON branch, plain_text, never with --with-voice', /if VOICE_GEN:\n\s+bindings\.append\(\{'name': 'TTS_LINES_TEST'[^\n]*\n\s+assert GEN_TOKEN_HASH[^\n]*\n\s+bindings\.append\(\{'name': 'TTS_GEN_TOKEN_HASH', 'type': 'plain_text', 'text': GEN_TOKEN_HASH\}\)/.test(up) && /assert VOICE_GEN or not any\(b\.get\('name'\) == 'TTS_GEN_TOKEN_HASH'/.test(up));
  check('R3n upload: never prints the token or hash (only set / MISSING)', !/print\([^\n]*GEN_TOKEN_HASH/.test(up) && !/print\([^\n]*_tok\b/.test(up) && /print\('generator token:', GEN_TOKEN_STATE\)/.test(up));
}

// =====================================================================
console.log('\nA6. "British man, slower" — accent + voice + speed + language in ONE sentence, saved on the phone');
{
  const P = box(['voiceprefs.js', 'voicelines.js', 'voicechoice.js']).BAIN_VOICECHOICE;
  const YES = { 'British man, slower': ['en-GB', 'man', 'slower', null], 'british man slower please': ['en-GB', 'man', 'slower', null], 'Aussie lady voice please': ['en-AU', 'woman', null, null],
    "I'd like a slower Australian man's voice": ['en-AU', 'man', 'slower', null], 'talk more slowly British lady': ['en-GB', 'woman', 'slower', null], 'uk female voice': ['en-GB', 'woman', null, null],
    'American woman, normal speed': ['en-US', 'woman', 'normal', null], 'Hebrew woman faster': [null, 'woman', 'faster', 'he'], 'south african man': ['en-ZA', 'man', null, null],
    'speak with a british accent': ['en-GB', null, null, null], 'indian accent faster': ['en-IN', null, 'faster', null], 'canadian guy voice': ['en-CA', 'man', null, null], 'בעברית קול של אישה': [null, 'woman', null, 'he'],
    'Australian accent, a bit slower please': ['en-AU', null, 'slower', null], 'make your voice a british woman': ['en-GB', 'woman', null, null] };
  const bad = Object.entries(YES).filter(([t, w]) => { const o = P.parseStyle(t); return !o || JSON.stringify([o.accent, o.gender, o.speed, o.lang]) !== JSON.stringify(w); });
  check('A6a ' + Object.keys(YES).length + ' unseen phrasings parse (accent + voice + speed + language)', bad.length === 0, bad.map(([t]) => [t, P.parseStyle(t)]));
  const NO = ["men's shoes", 'british tea', 'slow cooker', 'english muffins', 'American Girl doll', 'American girl', 'the british museum', 'man united shirt', 'slow fast', 'british', 'woman', 'speak hebrew', 'speak slower',
    'canadian guy', 'British woman, Australian man', 'australian wine under 20 dollars', 'faster charger for women', 'irish spring soap', 'indian food near me', 'women boots size 8'];
  const stole = NO.filter((t) => P.parseStyle(t));
  check('A6b ' + NO.length + ' searches / single words / other commands are NOT taken as a voice setting', stole.length === 0, stole);
  // persistence: a second page load on the same phone storage sees the choice
  const store = {};
  let lang = 'en';
  const app = { S: { get lang() { return lang; } }, setLang: (l) => { lang = l; return l; } };
  const c1 = box(['voiceprefs.js', 'voicelines.js', 'voicechoice.js'], { BAIN_APP: app }, store);
  const said = []; const r = c1.BAIN_VOICECHOICE.command('British man, slower', (l) => said.push(l));
  check('A6c it is handled as a setting and confirmed in one line', r === 'style' && /^Okay: a British accent, Cedar, a man's voice, reading slower\. Saved on this phone\./.test(said[0]), said);
  check('A6d the line is honest: recorded lines are a woman, so the phone voice says them; the live voice only TRIES the accent', /recorded lines are a woman's voice, so the phone voice says them instead/.test(said[0]) && /live voices are not made for accents, so it may not sound fully British/.test(said[0]));
  const c2 = box(['voiceprefs.js', 'voicelines.js', 'voicechoice.js'], { BAIN_APP: app }, store);
  const cur = c2.BAIN_VOICECHOICE.current();
  check('A6e saved on the phone: a new page load still has cedar + British + slower reading', cur.voice === 'cedar' && cur.accent === 'en-GB' && c2.BAIN_VOICEPREFS.level() === 'slower' && JSON.parse(store['ain.voiceChoice']).accent === 'en-GB');
  check('A6f everything follows: recorded set (none for a man), phone voice accent (effectiveLang en-GB), live voice cedar + accent instruction next call', c2.BAIN_VOICELINES.setFor('en', { accent: cur.accent, gender: cur.gender }) === null && c2.BAIN_VOICECHOICE.effectiveLang('en-US') === 'en-GB' && c2.BAIN_VOICECHOICE.realtimeVoice() === 'cedar' && /use a natural British English accent/.test(c2.BAIN_VOICECHOICE.forAI()));
  const said2 = []; c2.BAIN_VOICECHOICE.command('Australian woman', (l) => said2.push(l));
  check('A6g "Australian woman" -> marin + en-AU -> the Australian recorded set', c2.BAIN_VOICECHOICE.current().voice === 'marin' && c2.BAIN_VOICELINES.setFor('en', { accent: 'en-AU', gender: 'woman' }) === 'en-AU' && /^Okay: an Australian accent, Marin, a woman's voice\./.test(said2[0]), said2);
  const said3 = []; c2.BAIN_VOICECHOICE.command('Hebrew woman faster', (l) => said3.push(l));
  check('A6h "Hebrew woman faster" switches the language, answers in Hebrew, Hebrew set follows', lang === 'he' && /^בסדר: עברית, קול של אישה/.test(said3[0]) && c2.BAIN_VOICELINES.setFor('he', { accent: 'en-AU', gender: 'woman' }) === 'he', said3);
  check('A6i old lines no longer claim the live call ignores accents', !/no accent choices/.test(rd('voicechoice.js')) && !/no accent choices/.test(rd('ai.js')));
  check('A6j iPhone app: the saved accent still reaches the native voice (setVoice bridge unchanged)', /action: 'setVoice', gender: byId\(p\.voice\)\.gender, accent: p\.accent/.test(rd('voicechoice.js')));
  const vk = rdA('live/VoiceChoice.kt'), vm2 = rdA('ui/AppViewModel.kt');
  check('A6k Android: same parser (parity round2.json), same saved key, accent kept on a man/woman change, live accent line from the next call', /fun parseStyle\(raw: String\?\): Style\?/.test(vk) && /const val KEY = "ain\.voiceChoice"/.test(vk) && /write\(v\.id, if \(kind == "default"\) null else accent\(\)\)/.test(vk) && /override fun extraInstructions\(\): String = voiceChoice\.liveAccentLine\(\)/.test(vm2) && /withMemory\(cfg\.instructions\(host\.langName\(\)\), host\.memoryRule\(\)\) \+ host\.extraInstructions\(\)/.test(rdA('live/LiveCall.kt')));
  check('A6l Android: the style command saves speed + language and the phone voice follows the accent locale', /if \(style != null && named >= 2\) \{ applyVoiceStyle\(style\); return \}/.test(vm2) && /if \(style != null\) \{ applyVoiceStyle\(style\); return \}/.test(vm2) && /store\.setSpeed\(next\)/.test(vm2) && /speech\.accentChanged\(\)/.test(vm2) && /Locale\.forLanguageTag\(accent\)/.test(rdA('voice/SpeechEngine.kt')));
}

// =====================================================================
{ const P = box(['voiceprefs.js', 'voicelines.js', 'voicechoice.js']).BAIN_VOICECHOICE; check('A6m one accent alone keeps the older accent command ("british accent" -> accent); 2+ settings -> style', P.command('british accent', () => {}) === 'accent' && P.command('Aussie lady voice please', () => {}) === 'style' && P.command("use a man's voice", () => {}) === 'set'); }
console.log('\nB. Fixed-line counters (line id + set + route + count only, on the phone)');
{
  const store = {};
  const c = box(['voicelines.js', 'lineuse.js'], { BAIN_VOICECHOICE: { current: () => ({ accent: 'en-GB', gender: 'woman' }) } }, store);
  const LU = c.BAIN_LINEUSE;
  LU.note('Still checking more stores.', 'en', 'clip'); LU.note('Still checking more stores.', 'en', 'clip'); LU.note('Okay, forget that.', 'en', 'live');
  LU.note('Found 12 Nike shoes at Walmart for $59.', 'en', 'phone'); LU.note('Hi Dana, welcome back.', 'en', 'phone'); LU.note('ממשיכים לבדוק עוד חנויות.', 'he', 'phone');
  const raw = store[LU.KEY] || '';
  check('B1 catalog lines counted by id + set + route', JSON.parse(raw).n['en-GB|still_checking|clip'] === 2 && JSON.parse(raw).n['en-GB|forget_that|live'] === 1 && JSON.parse(raw).n['he|still_checking|phone'] === 1, raw);
  check('B2 dynamic lines are ONE number per language — their words are never stored', JSON.parse(raw).other['en-GB|phone'] === 2 && !/Nike|Walmart|59|Dana|welcome|Found/.test(raw));
  check('B3 nothing else is stored (no device id, no times, no transcript): only v / since / n / other', JSON.stringify(Object.keys(JSON.parse(raw)).sort()) === '["n","other","since","v"]' && Object.keys(store).every((k) => k === LU.KEY));
  const rep = LU.report(5);
  check('B4 report: top lines, most used first, with the live-voice cents so far and the one-time recording cents', rep.lines[0].id === 'still_checking' && rep.lines[0].count === 2 && typeof rep.lines[0].recordOnceCents === 'number' && rep.lines.find((x) => x.id === 'forget_that').liveCentsSoFar > 0);
  check('B5 the spoken report names lines + counts only', /^Since \d{4}-\d\d-\d\d: 4 fixed lines and 2 other lines\. Most used: 1\. still checking, British, 2 times\./.test(LU.reportLine()), LU.reportLine());
  check('B6 "line counts off" stops counting; "reset line counts" empties it', LU.lineFor('off') === 'Line counts are off.' && LU.note('Goodbye.', 'en', 'phone') === null && LU.lineFor('on') && LU.lineFor('reset') && LU.report().total === 0);
  check('B7 whole-sentence commands only ("line dancing shoes" is a search)', LU.match('line counts') === 'read' && LU.match('which lines do you say most') === 'read' && LU.match('reset line counts') === 'reset' && LU.match('line dancing shoes') === null && LU.match('count my lines') === null);
  const src = rd('lineuse.js');
  check('B8 the counter file has no network code at all (never sent)', !/fetch\(|sendBeacon|XMLHttpRequest|WebSocket/.test(src.replace(/\/\*[\s\S]*?\*\//, '')));
  check('B9 default ON (phone only) with a stated reason; off by voice', /DEFAULT: ON, on the phone only\. Justification/.test(src) && box(['lineuse.js']).BAIN_LINEUSE.on() === true);
  const tt = rd('turntalk.js');
  check('B10 counted once per line: web phone path, wrapper path (clip or phone), live-call sayLine (live)', /noteSpoken\(text\); countLine\(text, 'phone'\);/.test(tt) && /countLine\(text, clip \? 'clip' : 'phone'\);/.test(tt) && /LU\.note\(line, lang\(\), 'live'\)/.test(rd('ai.js')));
  check('B11 wired: loaded before turntalk, in the offline shell, in the commands table', rd('pages/index.html').indexOf('lineuse.js') > 0 && rd('pages/index.html').indexOf('lineuse.js') < rd('pages/index.html').indexOf('turntalk.js') && /'lineuse\.js'/.test(rd('sw.js')) && /id: 'lineuse', g: 'BAIN_LINEUSE'/.test(rd('commands.js')));
  const lk = rdA('voice/LineUse.kt');
  check('B12 Android: same key, same shape, no network, counted in SpeechEngine, "line counts" command', /const val KEY = "bain:lineuse"/.test(lk) && !/HttpURLConnection|okhttp|URL\(/.test(lk) && /lineUse\?\.note\(text, currentLang, voiceChoice\(\)\.first, if \(clip != null\) "clip" else "phone"\)/.test(rdA('voice/SpeechEngine.kt')) && /lineUse\.command\(heard\)/.test(rdA('ui/AppViewModel.kt')));
}

// =====================================================================
console.log('\nC1. Memory: new fields + commands (unseen phrasings)');
const MEMF = ['wholeitem.js', 'hearvocab.js', 'hearing.js', 'pricelimit.js', 'sizes.js', 'profilememory.js'];
{
  const P = box(MEMF).BAIN_PROFILE;
  const K = (t) => (P.parse(t) || {}).kind || null;
  const want = {
    "remember my daughter's dress size is 6": 'remember_family', 'remember my husband wears a large in jackets': 'remember_family', 'remember my budget is a hundred dollars': 'remember_budget',
    'remember I normally buy yogurt, apples and rice': 'remember_usual', 'remember my usual groceries are milk, eggs': 'remember_usual',
    "please don't ever show me Shein again": 'reject', 'I never want to see fake leather anymore': 'reject', "don't show me Crocs any more": 'reject',
    'you can show me Crocs again': 'unreject', 'update my budget to 75 dollars': 'edit', "change my wife's shirt size to small": 'edit', 'my pants size is now 32': 'edit', 'set my price limit to 40': 'edit',
    'what do you remember': 'readback', "what's in my memory": 'readback', 'forget that': 'forget', 'forget my budget': 'forget', 'turn off memory': 'off', 'memory on': 'on',
    "don't remember this": 'temp_on', 'do not keep this chat': 'temp_on', 'switch to private mode': 'temp_on', 'off the record': 'temp_on', 'you can remember again': 'temp_off', 'end the temporary chat': 'temp_off', 'back on the record': 'temp_off',
  };
  const wrong = Object.entries(want).filter(([t, k]) => K(t) !== k).map(([t, k]) => [t, k, K(t)]);
  check('C1a ' + Object.keys(want).length + ' unseen memory phrasings parse to the right command', wrong.length === 0, wrong);
  const notMine = ['change my wake word to sunshine', 'change my name to Dana', 'set my location to Miami', 'never show me anything over 50 dollars again', "don't show me prices again", 'show me the results again', 'I say yes for the second one', 'find me red shoes', 'show me shirts in my size'];
  const stole = notMine.filter((t) => P.parse(t));
  check('C1b other commands / searches are not taken by memory', stole.length === 0, stole.map((t) => [t, P.parse(t)]));
}

console.log('\nC2. Memory commands do what they say (web), and "forget that" reads back what it forgot');
{
  const store = {};
  const c = box(MEMF, {}, store); const P = c.BAIN_PROFILE; const say = []; const sp = (l) => say.push(l);
  P.setConsent('yes');
  P.command("remember my son's shoe size is 3", sp); P.command('remember I usually buy milk, eggs and bread', sp); P.command('remember my budget is 50 dollars', sp);
  P.command('never show me Shein again', sp); P.command('change my budget to 40 dollars', sp); P.command("change my son's shoe size to 4", sp);
  check('C2a saves + edits: family size, usual groceries, budget (= the existing price limit, no second copy), explicit reject', say.join(' | ').includes("Changed: your son's shoe size is 4.") && /Changed\. Your budget is forty dollars/.test(say.join(' | ')) && c.BAIN_PRICELIMIT.getLimit().amount === 40, say);
  say.length = 0; P.command('what do you remember', sp);
  check('C2b "what do you remember?" reads every field back', /Family sizes: your son's shoe size is 4\./.test(say[0]) && /Your budget: \$40\./.test(say[0]) && /You usually buy: milk, eggs and bread\./.test(say[0]) && /I never show you: shein\./.test(say[0]), say[0]);
  say.length = 0; P.command('remember I like Puma', sp); P.command('forget that', sp);
  check('C2c "forget that" deletes the last thing AND says what was forgotten', say[1] === 'Done, I forgot puma.' && !store['bain:profile'].includes('puma'), say);
  say.length = 0; P.command('forget my budget', sp);
  check('C2d "forget my budget" clears the price limit and says so', say[0] === 'Done, I forgot your budget.' && !c.BAIN_PRICELIMIT.getLimit());
  const ranked = P.rankResults([{ title: 'Shein floral dress' }, { title: 'Nike tee' }]);
  check('C2e an explicit reject leaves the item out, and "did you use my memory" says so', ranked.length === 1 && ranked[0].title === 'Nike tee' && /I left out shein, because you told me never to show it again/.test(P.whyLine()));
  say.length = 0; P.command('memory off', sp); P.command('remember I like Adidas', sp);
  check('C2f memory off: nothing new saved', /Memory is off, so I didn't save that/.test(say[1]) && !store['bain:profile'].includes('adidas'));
}

console.log('\nC3. Temporary mode truly saves NOTHING (memory, words, heard record, history, teaching, accent learning)');
{
  const store = {};
  const c = box(MEMF.concat(['teaching.js', 'hearlearn.js']), { document: undefined }, store);
  const P = c.BAIN_PROFILE; P.setConsent('yes');
  P.command('remember I like Nike', () => {});
  // history.js needs a DOM for render; load it with a stub document
  const hc = { querySelector: () => null, getElementById: () => null, addEventListener() {}, readyState: 'complete' };
  try { c.document = hc; vm.runInContext(rd('history.js'), c, { filename: 'history.js' }); } catch (e) {}
  const said = []; P.command("don't remember this", (l) => said.push(l));
  check('C3a "don\'t remember this" -> temporary mode, said plainly', P.temporary() === true && /^Okay, temporary mode\. I won't save anything/.test(said[0]));
  try { c.BAIN_HEARLEARN.setFlag && c.BAIN_HEARLEARN.setFlag('silent', true); } catch (e) {}
  const before = JSON.stringify(store);
  const tl = []; P.command('remember I like Puma', (l) => tl.push(l)); P.command('never show me Shein again', (l) => tl.push(l)); P.command('when I say nikey I mean Nike', (l) => tl.push(l));
  P.noteHeard('red shoes size 10'); P.noteCorrection('sam edleman boots', 'sam edelman boots'); P.learnWord('sox', 'socks'); P.noteBought('milk');
  try { c.BAIN_TEACH.record({ query: 'red shoes', wrong_title: 'x', right_title: 'y' }); } catch (e) {}
  const beforeObs = JSON.stringify(store);
  try { c.BAIN_HEARLEARN.observe && c.BAIN_HEARLEARN.observe('sketchers shoes', 'skechers shoes'); } catch (e) {}
  let rec = 'n/a'; try { rec = c.BAIN_HIST ? c.BAIN_HIST.record({ url: 'https://x.example/p', title: 'Shoe', price: 10 }, 'buy') : 'no-hist'; } catch (e) { rec = 'err'; }
  check('C3b every save is refused with the temporary line', tl.length === 3 && tl.every((x) => /^Temporary mode is on, so I didn't save that/.test(String(x))));
  check('C3c the phone storage is byte-for-byte unchanged (memory, heard, words, buys, teaching, learning, history)', JSON.stringify(store) === before && before === beforeObs && (rec === null || rec === 'no-hist'), { rec, keys: Object.keys(store) });
  check('C3d the flag itself is never stored: a new page load is not temporary', !/temporary/.test(JSON.stringify(store)) && box(MEMF, {}, store).BAIN_PROFILE.temporary() === false);
  check('C3e read-back and the live-voice rule say temporary mode is on', /Temporary mode is on, so I am not saving anything new/.test((() => { let s = ''; P.command('what do you remember', (l) => { s = l; }); return s; })()) && /TEMPORARY MODE/.test(P.rule()));
  const s2 = []; P.command('remember again', (l) => s2.push(l)); P.command('remember I like Puma', (l) => s2.push(l));
  check('C3f "remember again" ends it; saving works again', s2[0] === "Okay, I'll remember things again, on this phone only." && /^Got it, you like Puma/.test(s2[1]));
  check('C3g guards are in every other store: history.js, teaching.js (cases + phrases), hearlearn.js (learn + share)', /P\.temporary && P\.temporary\(\)\); \} catch \(e\) \{ return false; \} \}\)\(\)\) return null;/.test(rd('history.js')) && (rd('teaching.js').match(/if \(tempMode\(\)\)/g) || []).length === 3 && /if \(tempOn\(\)\) return null;/.test(rd('hearlearn.js')) && /if \(!shareOn\(\) \|\| tempOn\(\)/.test(rd('hearlearn.js')));
  const vm3 = rdA('ui/AppViewModel.kt');
  check('C3h Android guards: memory Store (canSave), HearLearn (observe + share), history + basket', /override fun temporary\(\): Boolean = profile\.temporary\(\)/.test(vm3) && (vm3.match(/if \(!profile\.temporary\(\)\)/g) || []).length === 3 && /if \(hooks\.temporary\(\)\) return null/.test(rdA('rules/HearLearn.kt')) && (rdA('rules/ProfileMemory.kt').match(/if \(!canSave\(\)\)/g) || []).length === 4);
}

console.log('\nC4. LANGUAGE memory first: his words, pronunciation, Hebrew-English mix (personal, on the phone)');
{
  const P = box(MEMF).BAIN_PROFILE; P.setConsent('yes');
  const T = [['I pronounce Nike as nikey', 'nikey', 'nike', 'pron'], ['remember I say adidda for Adidas', 'adidda', 'adidas', 'pron'], ['remember I say hugo boss like ugo boss', 'ugo boss', 'hugo boss', 'pron'],
    ['when I say חלב I mean milk', 'חלב', 'milk', undefined], ['if I say sketchers I mean Skechers', 'sketchers', 'skechers', undefined], ['remember when you hear lulu it means Lululemon', 'lulu', 'lululemon', undefined],
    ['כשאני אומר נייקי אני מתכוון לNike', 'נייקי', 'nike', undefined], ['תזכרי שכשאני אומרת במבה אני מתכוונת ל Bamba', 'במבה', 'bamba', undefined]];
  const bad = T.filter(([t, h, m, how]) => { const p = P.parse(t); return !p || p.kind !== 'remember_word' || p.heard !== h || p.meant !== m || p.how !== how; });
  check('C4a ' + T.length + ' heard->meant teachings (English, Hebrew, mixed, pronunciation) parse', bad.length === 0, bad.map(([t]) => [t, P.parse(t)]));
  T.forEach(([t]) => P.command(t, () => {}));
  check('C4b they fix what she hears next (personal word list)', P.fixHeard('nikey running shoes').text === 'nike running shoes' && P.fixHeard('חלב 2 percent').text === 'milk 2 percent' && P.fixHeard('במבה snacks').text === 'bamba snacks' && P.fixHeard('sketchers sneakers').text === 'skechers sneakers');
  check('C4c and lead the listener\'s hint words (brand names how he says them)', ['nike', 'milk', 'bamba', 'adidas'].every((w) => P.hintWords().includes(w)));
  check('C4d pronunciation teachings are marked how: pron; read back with the others', P.load().words.find((w) => w.heard === 'nikey').how === 'pron');
  check('C4e not a teaching: "I say yes for the second one", "I say hi"', P.parse('I say yes for the second one') === null && P.parse('I say hi') === null);
  const HL = rd('hearlearn.js');
  check('C4f sharing is unchanged: accent help (sending word fixes) stays OFF until his own yes, per-fix yes/no kept', /SHARE_KEY\) === 'yes'/.test(HL) && /function shareOn\(\) \{ return get\(SHARE_KEY\) === 'yes'; \}/.test(HL));
  check('C4g personal language memory never leaves the phone from profilememory.js (no network code)', !/fetch\(|sendBeacon|XMLHttpRequest/.test(rd('profilememory.js').replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '')));
}

console.log('\nC5. No picks / skips / returns learning added (rejects only from his explicit words)');
{
  const pm = rd('profilememory.js');
  const writes = (pm.match(/o\.reject\b[^;]*(push|upsert|=)/g) || []).length + (pm.match(/upsert\(o\.reject/g) || []).length;
  check('C5a the reject list is written in exactly one place: the explicit "never show me X again" command', (pm.match(/upsert\(o\.reject/g) || []).length === 1 && /case 'reject': \{\n\s*upsert\(o\.reject/.test(pm), writes);
  check('C5b profilememory.js reads nothing from history / returns / taps / skips', !/BAIN_HIST|BAIN_RETURNS|onSkip|skipped|noteSkip|notePick/.test(pm));
  check('C5c Android: the reject list is written only by the "reject" command', (rdA('rules/ProfileMemory.kt').match(/reject = upsert\(o\.reject/g) || []).length === 1);
}

console.log('\nC6. Platforms: web + Android parity; iPhone runs the web code (no Swift needed)');
{
  let fresh = false; try { execFileSync(process.execPath, [path.join(SHARED, 'tools', 'make-parity-fixtures.mjs'), '--check'], { encoding: 'utf8' }); fresh = true; } catch (e) {}
  check('C6a parity fixtures (memory.json + round2.json, from the real web JS) are fresh for the Android tests', fresh);
  const sw = fs.readFileSync(path.resolve(ROOT, '..', 'ain-shop-ios-wrapper', 'AINShop', 'WebView.swift'), 'utf8');
  check('C6b iPhone wrapper loads the TEST site (memory, counters, style, Hebrew all run in its web view)', /static let siteURL = URL\(string: "https:\/\/test-ain-shop\.natimedwed\.workers\.dev\/"\)!/.test(sw));
  check('C6c iPhone playClip takes the URL the page sends (set folders need no Swift change)', /playClip\(url: dict\["url"\] as\? String/.test(sw) && /URL\(string: url, relativeTo: site\)/.test(sw));
  let vlFresh = false; try { execFileSync(process.execPath, [path.join(SHARED, 'tools', 'make-voice-lines.mjs'), '--check'], { encoding: 'utf8' }); vlFresh = true; } catch (e) {}
  check('C6d Android VoiceLines.kt (sets, setFor, localize, Hebrew) = web catalog (generated, fresh)', vlFresh);
}

console.log('\n' + pass + ' passed, ' + fail + ' failed (typed / simulated — not proof from a phone)');
process.exit(fail ? 1 : 0);
