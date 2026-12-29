// AIN Shop — Dec 21, 2026: build-number guard.
// Why: Codemagic build 42 shipped a duplicate 128. The root codemagic.yaml
// builds ain-shop-ios-wrapper/, but only ain-shop-ios-wrapper-test127/ had
// been bumped to 129 (and only it had the build-129 Swift changes). Apple
// rejected the IPA as a duplicate build number.
// This test fails unless ALL of these agree on one build number NNN:
//   - the wrapper Codemagic actually builds (read from codemagic.yaml's
//     "Build IPA" step) — CURRENT_PROJECT_VERSION, every config
//   - ain-shop-ios-wrapper-test127/ — CURRENT_PROJECT_VERSION, every config
//   - voicemode.js BUILD ('test NNN', the spoken / Menu marker)
//   - pages/index.html #buildMark ('AIN Shop test NNN', on screen)
//   - sw.js cache name (...-testNNN)
// and the two wrapper copies have identical native sources (Swift, plist,
// project file), so the built IPA carries the same native code as the copy
// that was tested.
// Wrappers live next to this repo (../ from the repo root); override with
// AIN_FILES_DIR=/path/to/files or a first argument. Reads only; writes nothing; no network.
// Run:  node tests/test-build-number.mjs
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '..');
const FILES_ARG = process.argv[2] || process.env.AIN_FILES_DIR;
const FILES = FILES_ARG ? path.resolve(FILES_ARG) : path.resolve(ROOT, '..');
const TEST_COPY = 'ain-shop-ios-wrapper-test127';

let pass = 0, fail = 0;
function check(name, cond, info) {
  if (cond) { pass++; console.log('  ok   ' + name); }
  else { fail++; console.log('  FAIL ' + name + (info !== undefined ? '  -> ' + JSON.stringify(info) : '')); }
}
const read = (p) => { try { return fs.readFileSync(p, 'utf8'); } catch (e) { return null; } };

function projectVersions(wrapperDir) {
  const pbx = read(path.join(FILES, wrapperDir, 'AINShop/AINShop.xcodeproj/project.pbxproj'));
  if (pbx === null) return null;
  return [...pbx.matchAll(/CURRENT_PROJECT_VERSION\s*=\s*"?([^";\s]+)"?\s*;/g)].map(m => m[1]);
}

function listFiles(dir, base = dir, out = []) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) {
      if (e.name === 'build' || e.name === 'xcuserdata' || e.name === 'DerivedData') continue;
      listFiles(p, base, out);
    } else out.push(path.relative(base, p));
  }
  return out.sort();
}

// =====================================================================
console.log('\n1. Which wrapper does Codemagic build?');
const yaml = read(path.join(FILES, 'codemagic.yaml'));
check('1a root codemagic.yaml found (' + path.join(FILES, 'codemagic.yaml') + ')', yaml !== null);
let BUILT = null;
if (yaml) {
  const step = yaml.split(/\n\s*-\s*name:\s*/).find(s => /^Build IPA/.test(s)) || '';
  const m = step.match(/\bcd\s+([\w.\-\/]+)/);
  BUILT = m ? m[1].replace(/\/$/, '') : null;
  check('1b "Build IPA" step cds into a wrapper dir', !!BUILT, step.slice(0, 200));
  check('1c Codemagic does not override the build number (no agvtool / --build-number / CFBundleVersion edit)',
    !/agvtool|--build-number|CFBundleVersion|CURRENT_PROJECT_VERSION/.test(yaml));
}

// =====================================================================
console.log('\n2. CURRENT_PROJECT_VERSION in both wrapper copies');
const builtV = BUILT ? projectVersions(BUILT) : null;
const testV = projectVersions(TEST_COPY);
check('2a Codemagic-built wrapper (' + BUILT + ') has CURRENT_PROJECT_VERSION', !!builtV && builtV.length >= 2, builtV);
check('2b ' + TEST_COPY + ' has CURRENT_PROJECT_VERSION', !!testV && testV.length >= 2, testV);
check('2c built wrapper: every config has the same number', !!builtV && new Set(builtV).size === 1, builtV);
check('2d ' + TEST_COPY + ': every config has the same number', !!testV && new Set(testV).size === 1, testV);
const NATIVE_BUILT = builtV && builtV[0];
const NATIVE_TEST = testV && testV[0];
check('2e built wrapper == ' + TEST_COPY, NATIVE_BUILT && NATIVE_BUILT === NATIVE_TEST, { built: NATIVE_BUILT, test: NATIVE_TEST });

// =====================================================================
console.log('\n3. Web markers (spoken, on screen, service worker)');
const vm = read(path.join(ROOT, 'voicemode.js')) || '';
const html = read(path.join(ROOT, 'pages/index.html')) || '';
const sw = read(path.join(ROOT, 'sw.js')) || '';
const spoken = (vm.match(/var\s+BUILD\s*=\s*'test\s+(\d+)'/) || [])[1];
const screen = (html.match(/id="buildMark"[^>]*>\s*AIN Shop test\s+(\d+)\s*</) || [])[1];
const cache = (sw.match(/var\s+V\s*=\s*'[^']*-test(\d+)'/) || [])[1];
check('3a voicemode.js BUILD = test NNN (spoken)', !!spoken, spoken);
check('3b pages/index.html #buildMark = AIN Shop test NNN (on screen)', !!screen, screen);
check('3c sw.js cache name ends -testNNN', !!cache, cache);
// test 142: the Android spoken marker (VoiceMode.BUILD) and the shared test_build must agree too (141->142 missed it once)
const avm = read(path.join(FILES, 'ain-shop-android-app/app/src/main/java/com/ainshop/app/live/VoiceMode.kt')) || '';
const androidSpoken = (avm.match(/const\s+val\s+BUILD\s*=\s*"test\s+(\d+)"/) || [])[1];
const sharedCfg = (() => { try { return String(JSON.parse(read(path.join(FILES, 'ain-shop-shared/config.json')) || '{}').test_build || ''); } catch (e) { return ''; } })();
check('3d Android VoiceMode.BUILD = test NNN == web spoken', !!androidSpoken && androidSpoken === spoken, { androidSpoken, spoken });
check('3e shared config.json test_build == web spoken', !!sharedCfg && sharedCfg === spoken, { sharedCfg, spoken });

// =====================================================================
console.log('\n4. All five agree');
const all = { codemagicWrapper: NATIVE_BUILT, test127Wrapper: NATIVE_TEST, spoken, screen, swCache: cache };
check('4a built wrapper == test127 wrapper == spoken == on-screen == sw cache', new Set(Object.values(all)).size === 1 && !!spoken, all);

// =====================================================================
console.log('\n5. Native sources identical in both wrapper copies (no IPA without the tested native code)');
if (BUILT && fs.existsSync(path.join(FILES, BUILT, 'AINShop')) && fs.existsSync(path.join(FILES, TEST_COPY, 'AINShop'))) {
  const a = listFiles(path.join(FILES, BUILT, 'AINShop'));
  const b = listFiles(path.join(FILES, TEST_COPY, 'AINShop'));
  check('5a same file list', JSON.stringify(a) === JSON.stringify(b), { onlyBuilt: a.filter(x => !b.includes(x)), onlyTest: b.filter(x => !a.includes(x)) });
  const differ = a.filter(f => b.includes(f) && !fs.readFileSync(path.join(FILES, BUILT, 'AINShop', f)).equals(fs.readFileSync(path.join(FILES, TEST_COPY, 'AINShop', f))));
  check('5b every file byte-identical', differ.length === 0, differ);
  const wvB = read(path.join(FILES, BUILT, 'AINShop/WebView.swift')) || '';
  const cvB = read(path.join(FILES, BUILT, 'AINShop/ContentView.swift')) || '';
  check('5c built wrapper has the build-129 native code (ainPrefs, playClip)',
    /name:\s*"ainPrefs"/.test(wvB) && /case "playClip"/.test(wvB));
  // Build 130: the start screen stays until tapped — the built wrapper must
  // NOT carry the build-128/129 2.5 s timer or the page-ready hide.
  check('5d built wrapper has the build-130 start screen (no timer, no page-ready hide; tap = startTapped; early tap kept)',
    !/asyncAfter/.test(cvB) && !/publisher\(for: \.ainShopSiteReady\)/.test(cvB) && /private func startTapped\(\)/.test(cvB) && /pendingSplashTap = true/.test(wvB));
} else {
  check('5a both wrapper AINShop/ folders exist', false, { BUILT, TEST_COPY, FILES });
}

console.log('\n' + pass + ' passed, ' + fail + ' failed (' + (pass + fail) + ' checks)');
process.exit(fail ? 1 : 0);
