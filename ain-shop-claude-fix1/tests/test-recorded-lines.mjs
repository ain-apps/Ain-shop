// AIN Shop — recorded fixed lines (Dec 21, 2026): catalog, lookup,
// playback switch, take rotation, manifest tool. Fake data only: no
// network, no paid APIs, no recordings. Writes only into a temp folder.
// Run: node tests/test-recorded-lines.mjs
import fs from 'node:fs';
import os from 'node:os';
import vm from 'node:vm';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { buildManifest, loadCatalog, stats } from '../tools/make-voice-manifest.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '..');
const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');

let pass = 0, fail = 0;
function check(name, cond, info) {
  if (cond) { pass++; console.log('  ok   ' + name); }
  else { fail++; console.log('  FAIL ' + name + (info !== undefined ? '  -> ' + JSON.stringify(info) : '')); }
}
function sandbox(extra) {
  const ctx = Object.assign({ console }, extra || {});
  ctx.window = ctx; ctx.globalThis = ctx; ctx.self = ctx;
  vm.createContext(ctx);
  vm.runInContext(read('voicelines.js'), ctx, { filename: 'voicelines.js' });
  return ctx.BAIN_VOICELINES;
}

// Lines added Dec 21, 2026 (the expansion this test guards).
const NEW_IDS = ['what_else', 'searching', 'cant_hear_phone', 'cant_hear_call', 'listen_blocked_call', 'wake_unclear_short', 'camera',
  'list_ask_add', 'list_ask_remove', 'list_ask_clear', 'list_empty', 'list_already_empty', 'list_cleared', 'list_kept', 'list_empty_deals',
  'fav_ask_remove', 'fav_ask_add', 'fav_ask_set', 'excl_ask_again', 'excl_ask_stop', 'store_name_first', 'store_ask_which',
  'wake_on', 'wake_on_failed', 'wake_unavailable', 'wake_off'];
const DEFAULT_SRC = ['turntalk.js', 'name.js', 'ai.js', 'helpersend.js'];

// =====================================================================
console.log('\n1. Catalog integrity');
const VL = sandbox();
const C = VL.CATALOG;
{
  const ids = C.map((e) => e.id);
  check('1a ids are unique', new Set(ids).size === ids.length, ids.filter((x, i) => ids.indexOf(x) !== i));
  check('1b ids are file-safe (a-z 0-9 _)', ids.every((x) => /^[a-z0-9_]+$/.test(x)), ids.filter((x) => !/^[a-z0-9_]+$/.test(x)));
  check('1c every line has English or Hebrew text', C.every((e) => (typeof e.en === 'string' && e.en) || (typeof e.he === 'string' && e.he)));
  check('1d takes are 1-3 (whole numbers) when given', C.every((e) => e.takes === undefined || (Number.isInteger(e.takes) && e.takes >= 1 && e.takes <= 3)), C.filter((e) => e.takes !== undefined && !(e.takes >= 1 && e.takes <= 3)).map((e) => e.id));
  const CATS = ['listen', 'wait', 'camera', 'greet', 'question', 'error', 'confirm', 'setting', 'help'];
  check('1e every category is a known one', C.every((e) => CATS.includes(e.cat)), C.filter((e) => !CATS.includes(e.cat)).map((e) => e.id));
  // two entries with the same sentence would make lookup ambiguous
  const seen = {}, dup = [];
  const norm = (t) => String(t).toLowerCase().replace(/[’‘]/g, "'").replace(/[—–]/g, '-').replace(/\s+/g, ' ').trim();
  C.forEach((e) => ['en', 'he'].forEach((l) => { if (!e[l]) return; const k = l + '|' + norm(e[l]); if (seen[k]) dup.push(e.id + '=' + seen[k]); seen[k] = e.id; }));
  check('1f no sentence appears twice in one language', dup.length === 0, dup);
  check('1g searching / still-checking family has 3 takes', ['still_checking', 'almost_there', 'searching'].every((id) => C.find((e) => e.id === id).takes === 3));
  check('1h other frequent waits have 2 takes (nudge, what else)', ['nudge', 'what_else'].every((id) => C.find((e) => e.id === id).takes === 2));
  // nothing with a new part in it: no template holes, no digits, no {}
  check('1i no dynamic parts in any sentence', C.every((e) => ['en', 'he'].every((l) => !e[l] || !/[{}$]|\d|%s|\+/.test(e[l]))), C.filter((e) => ['en', 'he'].some((l) => e[l] && /[{}$]|\d|%s|\+/.test(e[l]))).map((e) => e.id));
  // word for word: every sentence (English AND Hebrew) is in the file that says it
  const cache = {};
  const srcOf = (f) => (cache[f] ||= read(f).replace(/\\'/g, "'"));
  const notInCode = [];
  C.forEach((e) => {
    const files = e.src ? [e.src] : DEFAULT_SRC;
    ['en', 'he'].forEach((l) => { if (e[l] && !files.some((f) => srcOf(f).indexOf(e[l]) >= 0)) notInCode.push(e.id + '.' + l); });
  });
  // voiceprefs.js builds its replies from parts; test-phase3-core 3e runs
  // those commands and checks each reply is a catalog line. All others are literal.
  const literalMissing = notInCode.filter((x) => !C.find((e) => e.id === x.split('.')[0] && e.cat === 'setting' && !e.src));
  check('1j every sentence is word for word in its source file (en + he)', literalMissing.length === 0, literalMissing);
  // Hebrew is never invented: only where an existing translation is in code (checked in 1j);
  // the new lines without one are English-only.
  const newEnOnly = NEW_IDS.filter((id) => !['camera', 'searching'].includes(id));
  check('1l new lines without an existing translation are en-only', newEnOnly.every((id) => { const e = C.find((x) => x.id === id); return e && e.en && !e.he; }));
  check('1m Hebrew "searching" has no English recording (English says "Looking for <words>.")', !C.find((e) => e.id === 'searching').en);
  check('1n all ' + NEW_IDS.length + ' new lines are in the catalog', NEW_IDS.every((id) => C.some((e) => e.id === id)), NEW_IDS.filter((id) => !C.some((e) => e.id === id)));
  check('1o catalog size: 37 old + ' + NEW_IDS.length + ' new = ' + (37 + NEW_IDS.length), C.length === 37 + NEW_IDS.length, C.length);
}

// =====================================================================
console.log('\n2. Lookup is whole-line, exact only');
{
  check('2a exact line found', VL.lookup('Still checking more stores.', 'en').id === 'still_checking');
  check('2b case / spaces / curly apostrophe / dash style do not matter', VL.lookup('  still checking MORE stores. ', 'en') && VL.lookup('I can’t hear you in the app. Trying the phone’s own listening instead.', 'en').id === 'cant_hear_phone' && VL.lookup('Almost there - still checking.', 'en').id === 'almost_there');
  check('2c a line with something added is NOT found', !VL.lookup('Still checking more stores. Found 3.', 'en') && !VL.lookup('Opening the camera. Point it at the barcode.', 'en'));
  check('2d part of a line is NOT found', !VL.lookup('Still checking', 'en') && !VL.lookup('Your shopping list', 'en'));
  check('2e punctuation is part of the line', !VL.lookup('Still checking more stores', 'en'));
  check('2f a named greeting is phone voice', !VL.lookup('Hi Dana, welcome to AIN Shop. What would you like to buy today?', 'en'));
  check('2g variable-built lines never match', ['Looking for milk.', 'Your wake word is now sunshine.', 'How many eggs should I add to your shopping list?', 'Remove eggs from your shopping list?', 'Your list has 2 items: eggs, 1; milk, 2.', 'Found 12 so far. Checking the best prices.'].every((t) => !VL.lookup(t, 'en')));
  check('2h language matters: Hebrew text is not an English line', !VL.lookup('פותח את המצלמה.', 'en') && VL.lookup('פותח את המצלמה.', 'he').id === 'camera');
  check('2i he-IL / en-US style codes work', VL.lookup('מחפש בחנויות…', 'he-IL').id === 'searching' && VL.lookup('Opening the camera.', 'en-US').id === 'camera');
  check('2j other languages fall to English lookup only (Spanish text never matches)', !VL.lookup('Abriendo la cámara.', 'es'));
  const missing = [];
  NEW_IDS.forEach((id) => { const e = C.find((x) => x.id === id); ['en', 'he'].forEach((l) => { if (e && e[l] && (VL.lookup(e[l], l) || {}).id !== id) missing.push(id + '.' + l); }); });
  check('2k every new line is found by its own sentence (en + he)', missing.length === 0, missing);
}

// =====================================================================
console.log('\n3. Off until real (caps + manifest + gate)');
const MAN = { base: '/voice/', en: { still_checking: 3, almost_there: 3, what_else: 2, list_empty: 1, camera: 1, nudge: 1 }, he: { camera: 1, searching: 2 } };
{
  check('3a no caps, no manifest -> phone voice', VL.clipFor('Still checking more stores.', 'en') === null);
  VL.setManifest(MAN);
  check('3b manifest but no caps (older wrapper / browser) -> phone voice', VL.clipFor('Still checking more stores.', 'en') === null);
  const V1 = sandbox({ AIN_NATIVE_CAPS: { clips: true } });
  check('3c caps but no manifest -> phone voice', V1.clipFor('Still checking more stores.', 'en') === null);
  const V2 = sandbox({ AIN_NATIVE_CAPS: { clips: false } }); V2.setManifest(MAN);
  check('3d caps.clips false -> phone voice', V2.clipFor('Still checking more stores.', 'en') === null);
  const V3 = sandbox({ AIN_NATIVE_CAPS: { clips: true }, BAIN_FEATURES: { on: (f) => f !== 'recorded_lines' } }); V3.setManifest(MAN);
  check('3e feature gate off -> phone voice', V3.clipFor('Still checking more stores.', 'en') === null);
  const V4 = sandbox({ AIN_NATIVE_CAPS: { clips: true }, BAIN_FEATURES: { on: () => true } }); V4.setManifest(MAN);
  check('3f caps + manifest + gate on -> clip', (V4.clipFor('Still checking more stores.', 'en') || {}).url === '/voice/en/still_checking-1.m4a');
  check('3g setManifest(garbage) turns clips off again', V4.setManifest('nope') === false && V4.clipFor('Almost there — still checking.', 'en') === null);
  const V5 = sandbox({ AIN_NATIVE_CAPS: { clips: true } });
  let fetched = 0; const V6 = sandbox({ fetch: () => { fetched++; return Promise.resolve({ ok: false }); } });
  V6.load();
  check('3h no caps -> manifest is never even requested', fetched === 0);
  let fetchedC = 0; const V7 = sandbox({ AIN_NATIVE_CAPS: { clips: true }, fetch: (u) => { fetchedC++; return Promise.resolve({ ok: false, url: u }); } });
  await V7.load();
  check('3i caps on -> one manifest request; a 404 leaves clips off', fetchedC === 1 && V7.clipFor('Still checking more stores.', 'en') === null);
  check('3j a line not in the manifest stays phone voice', (V5.setManifest(MAN), V5.clipFor('Okay, forget that.', 'en')) === null);
  check('3k manifest with 0 / junk takes -> phone voice', (V5.setManifest({ en: { goodbye: 0, say_again: 'x' } }), V5.clipFor('Goodbye.', 'en') === null && V5.clipFor('Okay, say it again.', 'en') === null));
  const tt = read('turntalk.js');
  check('3l turntalk sends playClip with the same id and text (barge-in/echo unchanged)', /action: 'playClip', text: text, lang: lang\(\), id: id/.test(tt));
  check('3m turntalk falls back to "speak" when there is no clip', /var msg = \{ action: 'speak', text: text, lang: lang\(\), id: id \};/.test(tt));
}

// =====================================================================
console.log('\n4. Take rotation');
{
  const V = sandbox({ AIN_NATIVE_CAPS: { clips: true } }); V.setManifest(MAN);
  const takes = (t, l, n) => Array.from({ length: n }, () => (V.clipFor(t, l) || {}).take);
  check('4a still checking rotates 1-2-3-1-2', JSON.stringify(takes('Still checking more stores.', 'en', 5)) === '[1,2,3,1,2]');
  check('4b almost there rotates 1-2-3-1', JSON.stringify(takes('Almost there — still checking.', 'en', 4)) === '[1,2,3,1]');
  check('4c what else rotates 1-2-1', JSON.stringify(takes('What else would you like to find?', 'en', 3)) === '[1,2,1]');
  check('4d only 1 take recorded (catalog wants 2) -> always take 1', JSON.stringify(takes('Still listening — just say what you want to buy.', 'en', 3)) === '[1,1,1]');
  check('4e Hebrew searching: 2 recorded of 3 -> 1-2-1, Hebrew url', JSON.stringify(takes('מחפש בחנויות…', 'he', 3)) === '[1,2,1]' && V.clipFor('מחפש בחנויות…', 'he').url === '/voice/he/searching-2.m4a');
  const a = V.clipFor('Opening the camera.', 'en'), b = V.clipFor('פותח את המצלמה.', 'he');
  check('4f same line, two languages: separate files', a.url === '/voice/en/camera-1.m4a' && b.url === '/voice/he/camera-1.m4a');
  check('4g rotation is per line (one line does not move another)', (V.clipFor('Your shopping list is empty.', 'en') || {}).take === 1 && (V.clipFor('Your shopping list is empty.', 'en') || {}).take === 1);
  V.setManifest(Object.assign({}, MAN, { base: 'https://cdn.example/v/' }));
  check('4h manifest base is used for the url', /^https:\/\/cdn\.example\/v\/en\/still_checking-\d\.m4a$/.test(V.clipFor('Still checking more stores.', 'en').url));
}

// =====================================================================
console.log('\n5. Script + manifest tool (temp fixture)');
{
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ain-voice-'));
  try {
    fs.copyFileSync(path.join(ROOT, 'voicelines.js'), path.join(tmp, 'voicelines.js'));
    const put = (rel, bytes = 16) => { fs.mkdirSync(path.dirname(path.join(tmp, rel)), { recursive: true }); fs.writeFileSync(path.join(tmp, rel), Buffer.alloc(bytes, 1)); };
    check('5a no voice/ folder -> empty manifest (phone voice everywhere)', JSON.stringify(buildManifest(tmp).manifest) === '{"base":"/voice/"}');
    ['en/still_checking-1.m4a', 'en/still_checking-2.m4a', 'en/still_checking-3.m4a', 'en/almost_there-1.m4a', 'en/almost_there-3.m4a',
      'en/goodbye-1.m4a', 'en/goodbye-2.m4a', 'en/not_a_line-1.m4a', 'en/camera-1.m4a', 'he/camera-1.m4a', 'he/searching-1.m4a',
      'he/goodbye-1.m4a', 'fr/camera-1.m4a'].forEach((f) => put('voice/' + f));
    put('voice/en/list_empty-1.m4a', 0);   // empty file
    put('voice/en/notes.txt'); put('voice/en/Camera-1.M4A'); put('voice/en/camera-1.wav');
    const { manifest, report } = buildManifest(tmp);
    check('5b complete takes counted', manifest.en.still_checking === 3 && manifest.en.camera === 1 && manifest.he.camera === 1 && manifest.he.searching === 1, manifest);
    check('5c a gap stops the count (almost_there 1,3 -> 1) and is reported', manifest.en.almost_there === 1 && report.gaps.some((g) => g.startsWith('en/almost_there')), report.gaps);
    check('5d unknown id / line with no Hebrew / unsupported language are reported, not listed', !('not_a_line' in manifest.en) && !('goodbye' in (manifest.he || {})) && !manifest.fr && ['en/not_a_line-1.m4a', 'he/goodbye-1.m4a', 'fr/camera-1.m4a'].every((u) => report.unknown.includes(u)), report.unknown);
    check('5e more takes than the catalog asks are reported (goodbye 2 > 1)', manifest.en.goodbye === 2 && report.extra.some((x) => x.startsWith('en/goodbye')), report.extra);
    check('5f empty file is skipped and reported', !('list_empty' in manifest.en) && report.empty.includes('en/list_empty-1.m4a'));
    check('5g other files / wrong case / wrong format ignored', Object.keys(manifest.en).sort().join(',') === 'almost_there,camera,goodbye,still_checking');
    // the CLI writes the same manifest
    const run = spawnSync(process.execPath, [path.join(ROOT, 'tools', 'make-voice-manifest.mjs'), '--root', tmp], { encoding: 'utf8' });
    const written = fs.existsSync(path.join(tmp, 'voice', 'manifest.json')) ? JSON.parse(fs.readFileSync(path.join(tmp, 'voice', 'manifest.json'), 'utf8')) : null;
    check('5h CLI writes voice/manifest.json = buildManifest()', run.status === 0 && written && JSON.stringify(written) === JSON.stringify(manifest), run.stderr || run.stdout);
    const chk = spawnSync(process.execPath, [path.join(ROOT, 'tools', 'make-voice-manifest.mjs'), '--root', tmp, '--check'], { encoding: 'utf8' });
    check('5i --check reports without writing', chk.status === 0 && /recorded clips counted: 9/.test(chk.stdout), chk.stdout);
    // the written manifest drives clipFor
    const V = sandbox({ AIN_NATIVE_CAPS: { clips: true } }); V.setManifest(written);
    check('5j written manifest plays the recorded line', V.clipFor('Opening the camera.', 'en').url === '/voice/en/camera-1.m4a' && V.clipFor('Almost there — still checking.', 'en').take === 1 && V.clipFor('Your shopping list is empty.', 'en') === null);
    const scr = spawnSync(process.execPath, [path.join(ROOT, 'tools', 'make-voice-manifest.mjs'), '--script'], { encoding: 'utf8' });
    const rows = scr.stdout.split('\n').filter((l) => /\.m4a\t/.test(l));
    const want = C.reduce((n, e) => n + (e.en ? e.takes || 1 : 0) + (e.he ? e.takes || 1 : 0), 0);
    check('5k --script prints one row per take (file name + sentence), en + he', scr.status === 0 && rows.length === want && rows.includes('still_checking-3.m4a\tStill checking more stores.') && rows.includes('searching-3.m4a\tמחפש בחנויות…'), rows.length + ' vs ' + want);
    const s = stats(loadCatalog(ROOT));
    check('5l stats agree with the script', s.en.clips + s.he.clips === want && s.en.clips === VL.script('en').length && s.he.clips === VL.script('he').length, s);
    console.log('       en: ' + s.en.lines + ' lines, ' + s.en.clips + ' clips, ' + s.en.chars + ' chars, ~' + s.en.minutes + ' min, ~' + Math.round(s.en.bytes / 1024) + ' KB');
    console.log('       he: ' + s.he.lines + ' lines, ' + s.he.clips + ' clips, ' + s.he.chars + ' chars, ~' + s.he.minutes + ' min, ~' + Math.round(s.he.bytes / 1024) + ' KB');
  } finally { fs.rmSync(tmp, { recursive: true, force: true }); }
}

// =====================================================================
console.log('\n6. Docs + wiring present');
{
  const patch = read('docs/NATIVE-PLAYCLIP-PATCH.md');
  check('6a native patch: playClip handler, AVAudioPlayer, completion, caps, fallback, stop', ['case "playClip"', 'AVAudioPlayer(data:', 'audioPlayerDidFinishPlaying', 'clips: true', 'fallbackToSpeech', 'stopClip(report: true)', 'setAppSpeaking(true)'].every((s) => patch.includes(s)));
  const readme = read('voice/README.md');
  check('6b voice/README.md: spec, naming, storage, fallback, languages', ['48', 'LUFS', '<id>-<take>.m4a', 'Cloudflare', 'phone voice', 'Hebrew'].every((s) => readme.includes(s)));
  check('6c voice/README.md and tools/ are not published with the site', /voice\/README\.md/.test(read('.assetsignore')) && /^tools$/m.test(read('.assetsignore')));
  const html = read('pages/index.html');
  check('6d voicelines.js loads before turntalk.js', html.indexOf('voicelines.js') > 0 && html.indexOf('voicelines.js') < html.indexOf('turntalk.js'));
}

console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
