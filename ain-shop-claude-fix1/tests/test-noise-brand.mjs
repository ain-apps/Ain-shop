// AIN Shop — Dec 24, 2026: noise clean + brand words (free items, test copy only).
// Reads the real source of web + Android (+ checks the iPhone wrapper was NOT touched) and runs the
// pure web rules in a sandbox. No network, writes nothing.
//   A. brand words: ONE general sound-alike rule (hearing.js = Hearing.kt), proven with the alias example
//      table switched OFF on unseen mishearings from every brand + a false-positive set; never a variant as a hint.
//   B. listener hints: his own words (memory on only) lead the list, capped; Chrome phrases + Android
//      biasing use them; the live-call prompt still adds them (unchanged).
//   C. noise gate on Android: the web rule (turnVerdict) and the same caution text (BG_NOTE); the gate
//      only listens (a copy of the samples), has a kill switch, and is never used to cut her off.
//   D. noise reduction choice: nothing sent by default on the web; headset -> near_field on Android;
//      test hook near|far|off on both.
// Run: node tests/test-noise-brand.mjs
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const WEB = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const FILES = process.env.AIN_FILES_DIR ? path.resolve(process.env.AIN_FILES_DIR) : path.resolve(WEB, '..');
const AND = path.join(FILES, 'ain-shop-android-app/app/src/main/java/com/ainshop/app');
const HAS_AND = fs.existsSync(AND);
let pass = 0, fail = 0;
const check = (n, c, info) => { if (c) { pass++; console.log('  ok   ' + n); } else { fail++; console.log('  FAIL ' + n + (info !== undefined ? '  -> ' + JSON.stringify(info).slice(0, 300) : '')); } };
const read = (p) => fs.readFileSync(p, 'utf8');

const store = {};
const c = { console, Math, JSON, Date, Float32Array, Float64Array, navigator: { userAgent: 'node' },
  localStorage: { getItem: (k) => (k in store ? store[k] : null), setItem: (k, v) => { store[k] = String(v); }, removeItem: (k) => { delete store[k]; } } };
c.window = c; c.globalThis = c;
vm.createContext(c);
for (const f of ['wholeitem.js', 'hearvocab.js', 'hearing.js', 'noisegate.js']) vm.runInContext(read(path.join(WEB, f)), c, { filename: f });
const WI = c.BAIN_WHOLEITEM, H = c.BAIN_HEARING, NG = c.BAIN_GATE;

console.log('A. brand words: ONE general rule (Dec 24, Nati: "a general rule for across the board"); the alias table is only examples');
const AL = WI.BRAND_ALIAS;
check('A1 the alias example table exists and is small data (<= 40 entries)', AL && Object.keys(AL).length >= 10 && Object.keys(AL).length <= 40);
check('A2 every alias example points to a brand in the ONE brand list', Object.values(AL).every((b) => WI.MULTI_BRANDS.includes(b) || WI.SINGLE_BRANDS.includes(b)), Object.values(AL).filter((b) => !WI.MULTI_BRANDS.includes(b) && !WI.SINGLE_BRANDS.includes(b)));
// a second sandbox with the alias table EMPTIED before the first call: the rule must not need it
const c2 = { console }; c2.window = c2; c2.globalThis = c2; vm.createContext(c2);
for (const f of ['wholeitem.js', 'hearvocab.js', 'hearing.js']) vm.runInContext(read(path.join(WEB, f)), c2, { filename: f });
c2.BAIN_WHOLEITEM.BRAND_ALIAS = {};
const fx = (t) => c2.BAIN_HEARING.soundFix(t).text;
check('A3 (alias OFF) sketchers for men -> skechers for men', fx('sketchers for men') === 'skechers for men');
check('A4 (alias OFF) doc martens / lulu lemon / michael chorus / mark jacobs -> the brand', fx('doc martens boots') === 'dr martens boots' && fx('lulu lemon leggings') === 'lululemon leggings' && fx('michael chorus watch') === 'michael kors watch' && fx('mark jacobs bag') === 'marc jacobs bag');
check('A5 title spellings stay (black decker, l l bean, kitchen aid)', fx('black decker drill') === 'black decker drill' && fx('l l bean boots') === 'l l bean boots' && fx('kitchen aid mixer') === 'kitchen aid mixer');
check('A6 a right brand is never changed (skechers, new balance)', fx('skechers for women') === 'skechers for women' && fx('new balance shoes') === 'new balance shoes');
const hints = H.hintWords().map((w) => w.toLowerCase());
check('A7 no written variant / misspelling is ever a listener hint', !Object.keys(AL).concat(H.brandVariants()).some((k) => hints.includes(k)), Object.keys(AL).filter((k) => hints.includes(k)));
check('A8 the live-call prompt hint is still under its cap', H.promptHint().length <= H.PROMPT_MAX);
check('A9 the general rule finds the variants in the ONE list by itself (no table): doc martens, mark jacobs, sketchers', JSON.stringify(H.brandVariants()) === JSON.stringify(['doc martens', 'mark jacobs', 'sketchers']), H.brandVariants());
const hsrc = read(path.join(WEB, 'hearing.js')).replace(/\/\/.*$/gm, '').replace(/\/\*[\s\S]*?\*\//g, '');
check('A10 web hearing.js never reads BRAND_ALIAS (code, not comments)', !/BRAND_ALIAS/.test(hsrc));
{
  const { execFileSync } = await import('node:child_process');
  const r = JSON.parse(execFileSync(process.execPath, [path.join(WEB, 'tools/brand-rule-eval.mjs'), '--alias', 'off'], { encoding: 'utf8', maxBuffer: 1 << 24 }));
  check('A11 unseen mishearings from ' + r.brandsTested + ' brands NOT in the alias table (split/join/vowel/double/ph-f/c-k/silent/ending s): >= 85% fixed (' + r.unseen.fixed + '/' + r.unseen.n + ')', r.unseen.rate >= 0.85, r.unseen);
  check('A12 never the wrong brand on those (0)', r.unseen.wrongBrand === 0, r.unseen.wrongBrand);
  check('A13 split and join: every joined brand and >= 95% of split brands fixed', r.unseen.byKind.join.ok === r.unseen.byKind.join.n && r.unseen.byKind.split.ok >= 0.95 * r.unseen.byKind.split.n, r.unseen.byKind);
  check('A14 all 15 alias examples fixed with the table OFF', r.aliasExamples.fixed === r.aliasExamples.n, r.aliasExamples.misses);
  check('A15 no brand said right is changed', r.exactBrandsChanged.length === 0, r.exactBrandsChanged);
  // known, listed: "nicky" (a name that sounds exactly like "nikey"), "fossils" / "colombia" (a word one sound from a brand);
  // "sam edleman", "soks", "sneekers" are real mishearings in the test texts, fixed on purpose
  const KNOWN = /"(?:sam edleman sandals|soks|sneekers|nicky|my son nicky|fossils|fossils for men|colombia|colombia for men)"/;
  const fpNew = r.falsePositives.list.filter((x) => !KNOWN.test(x));
  check('A16 false positives: of ' + r.falsePositives.checked + ' real requests / item words / names / everyday words / numbers, none changed beyond the 3 known (nicky, fossils, colombia)', fpNew.length === 0, fpNew);
}
if (HAS_AND) {
  const kt = read(path.join(AND, 'rules/WholeItem.kt'));
  const m = /BRAND_ALIAS: Map<String, String> = linkedMapOf\(([\s\S]*?)\n    \)/.exec(kt);
  const pairs = m ? [...m[1].matchAll(/"([^"]+)" to "([^"]+)"/g)].map((x) => [x[1], x[2]]) : [];
  check('A17 Android WholeItem.BRAND_ALIAS = web BRAND_ALIAS (same example pairs, same order)', JSON.stringify(pairs) === JSON.stringify(Object.entries(AL)), pairs.length);
  const hk = read(path.join(AND, 'rules/Hearing.kt')).replace(/\/\/.*$/gm, '');
  check('A18 Android Hearing.kt never reads BRAND_ALIAS either; hints skip the variants the rule finds', !/BRAND_ALIAS/.test(hk) && /canon\.variants/.test(hk) && /fun soundDistance/.test(hk));
}

console.log('B. listener hints (his own words first)');
const lh = H.listenHints(['Florsheim', 'Florsheim', '  hush   puppies ', 'x'.repeat(60)], 80);
check('B1 his words lead, no duplicates, cleaned, too-long dropped', lh[0] === 'Florsheim' && lh[1] === 'hush puppies' && lh.filter((w) => w.toLowerCase() === 'florsheim').length === 1 && !lh.some((w) => w.length > 40), lh.slice(0, 4));
check('B2 capped at 80 for the phone listener', lh.length === 80 && H.listenHints([], 80).length === 80);
check('B3 at most 20 of his words', H.listenHints(Array.from({ length: 30 }, (_, i) => 'word' + i), 0).filter((w) => /^word\d+$/.test(w)).length === 20);
check('B4 memory off = no words of his (empty list = the ONE list)', JSON.stringify(H.listenHints([], 0)) === JSON.stringify(H.hintWords()));
const tt = read(path.join(WEB, 'turntalk.js'));
check('B5 Chrome phrases use listenHints with profile hintWords (memory on only)', /HP\.listenHints \? HP\.listenHints\(own, 80\)/.test(tt) && /BAIN_PROFILE\.hintWords\(\)/.test(tt));
check('B6 live-call speech-to-text prompt still adds his words (unchanged)', /Their own words: /.test(read(path.join(WEB, 'ai.js'))));
if (HAS_AND) {
  const se = read(path.join(AND, 'voice/SpeechEngine.kt'));
  check('B7 Android biasing strings: his words first (biasingNow), set from ProfileMemory', /EXTRA_BIASING_STRINGS, biasingNow\(\)/.test(se) && /speech\.personalHints = \{ profile\.hintWords\(\) \}/.test(read(path.join(AND, 'ui/AppViewModel.kt'))));
}

console.log('C. noise gate rule + Android gate');
const tv = (o) => NG.turnVerdict(o);
check('C1 a cough + "uh" is dropped; his new words on noise are not', tv({ verdict: 'noise', words: 1, fresh: false }) === 'drop' && tv({ verdict: 'noise', words: 2, fresh: true }) === 'caution');
check('C2 a TV-like stretch in a quiet room gets the caution; over her voice his new words are trusted', tv({ verdict: 'far', words: 5, fresh: true }) === 'caution' && tv({ verdict: 'far', words: 4, fresh: true, busy: true }) === 'ok');
check('C3 a yes right after her yes/no question is never dropped', tv({ verdict: 'noise', words: 1, fresh: false, askedYesNo: true }) === 'caution');
check('C4 voice / unknown / no gate = as before', tv({ verdict: 'voice', words: 1 }) === 'ok' && tv({ verdict: 'unknown' }) === 'ok' && tv({}) === 'ok');
check('C5 no words + no clear voice = dropped', tv({ verdict: 'far', noWords: true }) === 'drop' && tv({ verdict: 'voice', noWords: true }) === 'ok');
const ai = read(path.join(WEB, 'ai.js'));
const bg = /var BG_NOTE = '((?:[^'\\]|\\.)*)';/.exec(ai)[1].replace(/\\'/g, "'");
if (HAS_AND) {
  const lp = read(path.join(AND, 'live/LiveProtocol.kt'));
  check('C6 Android BG_NOTE = web BG_NOTE, word for word', lp.includes('const val BG_NOTE = "' + bg.replace(/"/g, '\\"') + '"'));
  const rc = read(path.join(AND, 'live/RealtimeClient.kt'));
  check('C7 Android gate listens to a COPY of the samples (setSamplesReadyCallback), closed with the call', /setSamplesReadyCallback \{ a ->(?:(?!\.setAudioRecordErrorCallback)[\s\S]){0,400}?runCatching \{ g\.feed\(/.test(rc) && /noise\?\.close\(\)/.test(rc));
  check('C8 kill switch: prefs "ain:gate" = "off" builds the client with no gate', /RealtimeClient\(application, gateOn = profilePrefs\.getString\("ain:gate", null\) != "off"\)/.test(read(path.join(AND, 'ui/AppViewModel.kt'))));
  const lc = read(path.join(AND, 'live/LiveCall.kt'));
  check('C9 the gate never cuts her off: speech-start barge-in still passes no gate (loudspeaker echo would read as voice)', /BargeIn\.onSpeechStart\(true, now - audioStartedAt, null,/.test(lc));
  check('C10 gate judged on commit, used only when she is not talking, noWords drops far/noise', /gateJudge\(id\)/.test(lc) && /if \(!speaking\) \{\s*when \(gateTurn\(itemId, text\)\)/.test(lc) && /it == "noise" \|\| it == "far"/.test(lc));
  const ng = read(path.join(AND, 'rules/NoiseGate.kt'));
  check('C11 Android NoiseGate has the web thresholds and never writes audio', /VOICING = 0\.7/.test(ng) && /MIN_DB = -78\.0/.test(ng) && !/AudioTrack|AudioRecord\(|write\(/.test(ng));
}
check('C12 iPhone: the gate stays off on Apple phones (v22 static fix unchanged)', /return !apple\(\);/.test(read(path.join(WEB, 'noisegate.js'))));

console.log('D. noise reduction choice');
const nr = (h, o) => NG.noiseReductionFor({ headset: h, override: o });
check('D1 default loudspeaker: nothing sent (the server keeps far_field)', nr(false, null) === null && nr(false, '') === null);
check('D2 a headset asks for near_field', nr(true, null) === 'near_field');
check('D3 test hook near / far / off wins', nr(true, 'far') === 'far_field' && nr(false, 'near') === 'near_field' && nr(true, 'off') === 'off' && nr(false, 'loud') === null);
check('D4 web nrHint: own session.update, only with localStorage bain:nr', /function nrHint\(\)/.test(ai) && /localStorage\.getItem\('bain:nr'\)/.test(ai) && /noise_reduction: r === 'off' \? null : \{ type: r \}/.test(ai));
const wk = read(path.join(WEB, '_worker.js'));
check('D5 the server session still opens with far_field + the same speech-to-text model (no server change)', /noise_reduction: \{ type: 'far_field' \}/.test(wk) && /model: 'gpt-4o-mini-transcribe'/.test(wk));
if (HAS_AND) check('D6 Android: headset -> near_field, hook prefs "ain:nr"', /NoiseGate\.noiseReductionFor\(host\.headsetRoute\(\), host\.noiseReductionOverride\(\)\)/.test(read(path.join(AND, 'live/LiveCall.kt'))) && /getString\("ain:nr", null\)/.test(read(path.join(AND, 'ui/AppViewModel.kt'))));

console.log(`\nnoise-brand: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
