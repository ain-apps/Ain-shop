// AIN Shop — Dec 23, 2026: "exact same on all three" guard (Nati: same app on
// iPhone, Android and the website — same start button, same colours, same features).
// Checks, reading the real source files of all three (no network, writes nothing):
//   A. the start screen: the SAME gold eye-and-cart picture (byte-identical file) on
//      black, the whole screen ONE button, the same VoiceOver/TalkBack label + hint;
//   B. the colours: web styles.css (the iPhone app shows this same page) = Android AinColors,
//      navy / gold / black / yellow included;
//   C. one build number on all three (config, web, both iPhone wrappers; Android reads config);
//   D. the iPhone native listener sends the brand/item hints + other hearings + confidence;
//   E. every feature Android was missing (parity rows 57–73) has a real Android handler,
//      not an empty button.
// Run: node tests/test-same-three.mjs   (files dir = ../ ; override with AIN_FILES_DIR)
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const WEB = path.resolve(HERE, '..');
const FILES = process.env.AIN_FILES_DIR ? path.resolve(process.env.AIN_FILES_DIR) : path.resolve(WEB, '..');
const AND = path.join(FILES, 'ain-shop-android-app');
const IOS = ['ain-shop-ios-wrapper', 'ain-shop-ios-wrapper-test127'].map((d) => path.join(FILES, d));
const HAS_AND = fs.existsSync(AND), HAS_IOS = IOS.every((d) => fs.existsSync(d));
let pass = 0, fail = 0, skip = 0;
const check = (n, c, info) => { if (c) { pass++; console.log('  ok   ' + n); } else { fail++; console.log('  FAIL ' + n + (info !== undefined ? '  -> ' + JSON.stringify(info).slice(0, 300) : '')); } };
const skipped = (n) => { skip++; console.log('  skip ' + n + ' (folder not beside this copy)'); };
const read = (p) => { try { return fs.readFileSync(p, 'utf8'); } catch (e) { return null; } };
const bytes = (p) => { try { return fs.readFileSync(p); } catch (e) { return null; } };
const KT = (f) => path.join(AND, 'app/src/main/java/com/ainshop/app', f);

console.log('A. start screen (the big button at the beginning)');
const html = read(path.join(WEB, 'pages/index.html'));
const webImg = bytes(path.join(WEB, 'icons/splash.png'));
check('A1 web start screen = one whole-screen button "AIN Shop. Start"', /<div id="splash" role="button" tabindex="0" aria-label="AIN Shop\. Start"[^>]*position:fixed;inset:0/.test(html));
check('A2 web start screen = the eye-and-cart picture, full screen, on black', /id="splash"[^>]*background:#000 url\(\/icons\/splash\.png\) center\/cover/.test(html) && !!webImg);
check('A3 web hint "Double tap anywhere to start talking."', /id="splashHint"[^>]*>Double tap anywhere to start talking\.</.test(html));
check('A4 web start screen has no second look (no navy box, no extra text)', !/id="splash"[^>]*#17243f/.test(html) && !/Tap anywhere to start</.test(html));
check('A5 the offline cache keeps the start picture', /'icons\/splash\.png'/.test(read(path.join(WEB, 'sw.js')) || ''));
if (HAS_IOS) {
  const iosImg = Buffer.from(read(path.join(IOS[0], 'AINShop/splash-b64/Splash@3x.png.b64')).replace(/\s+/g, ''), 'base64');
  check('A6 iPhone start picture is byte-identical to the web one', webImg && iosImg.equals(webImg));
  const cv = read(path.join(IOS[0], 'AINShop/ContentView.swift'));
  check('A7 iPhone: whole screen one button, same label + hint', /Image\("Splash"\)[\s\S]*\.scaledToFill\(\)[\s\S]*\.onTapGesture \{ startTapped\(\) \}[\s\S]*accessibilityLabel\(Text\("AIN Shop\. Start"\)\)[\s\S]*accessibilityHint\(Text\("Double tap anywhere to start talking\."\)\)[\s\S]*\.isButton/.test(cv));
} else { skipped('A6'); skipped('A7'); }
if (HAS_AND) {
  const andImg = bytes(path.join(AND, 'app/src/main/res/drawable-nodpi/splash.png'));
  check('A8 Android start picture is byte-identical to the web one', webImg && andImg && andImg.equals(webImg));
  const ss = read(KT('ui/screens/StartScreen.kt'));
  check('A9 Android: whole screen one button, same label + hint, black behind the picture',
    /START_LABEL = "AIN Shop\. Start"/.test(ss) && /START_HINT = "Double tap anywhere to start talking\."/.test(ss) && /fillMaxSize\(\)[\s\S]*background\(AinColors\.BG\)/.test(ss) && /role = Role\.Button/.test(ss) && /painterResource\(R\.drawable\.splash\)[\s\S]*ContentScale\.Crop/.test(ss));
} else { skipped('A8'); skipped('A9'); }

console.log('B. colours (navy / gold / black / yellow)');
const css = read(path.join(WEB, 'styles.css'));
const root = (css.match(/:root\s*\{([^}]*)\}/) || [])[1] || '';
const cssVar = (n) => { const m = new RegExp('--' + n + '\\s*:\\s*(#[0-9a-fA-F]{3,8})').exec(root); if (!m) return null; let h = m[1].toUpperCase(); if (h.length === 4) h = '#' + h[1] + h[1] + h[2] + h[2] + h[3] + h[3]; return h; };
check('B1 web: black background, yellow accent (Talk button)', cssVar('bg') === '#000000' && cssVar('accent') === '#FFD400', { bg: cssVar('bg'), accent: cssVar('accent') });
check('B2 web: navy + gold wave colours present', /#09122b/i.test(css) && /#e8c478/i.test(css));
if (HAS_AND) {
  const th = read(KT('ui/theme/Theme.kt'));
  const val = {}; for (const m of th.matchAll(/val (\w+) = Color\(0xFF([0-9A-Fa-f]{6})\)/g)) val[m[1]] = '#' + m[2].toUpperCase();
  const map = {}; for (const m of th.matchAll(/"([a-z-]+)" to (\w+)/g)) map[m[1]] = val[m[2]];
  const fx = JSON.parse(read(path.join(AND, 'app/src/test/resources/parity/theme.json'))).cases[0].colors;
  const diff = Object.keys(fx).filter((k) => map[k] !== fx[k]);
  check('B3 Android colours = the web colours (all ' + Object.keys(fx).length + ', fixture from styles.css)', diff.length === 0, diff.map((k) => [k, fx[k], map[k]]));
  check('B4 the colour fixture is generated from THIS styles.css (bg/accent/navy/gold)', fx.bg === cssVar('bg') && fx.accent === cssVar('accent') && fx.navy === '#09122B' && fx.gold === '#E8C478');
} else { skipped('B3'); skipped('B4'); }

console.log('C. one build number on all three');
const cfg = JSON.parse(read(path.join(FILES, 'ain-shop-shared/config.json')) || '{}');
const n = cfg.test_build;
const webN = [(/var BUILD = 'test (\d+)'/.exec(read(path.join(WEB, 'voicemode.js'))) || [])[1], (/AIN Shop test (\d+)</.exec(html) || [])[1], (/ainshop-v\d+-test(\d+)'/.exec(read(path.join(WEB, 'sw.js'))) || [])[1]].map(Number);
if (cfg.test_build) check('C1 web marker + cache = config test_build ' + n, webN.every((x) => x === n), webN); else skipped('C1');
if (HAS_IOS && n) {
  const vs = IOS.flatMap((d) => [...read(path.join(d, 'AINShop/AINShop.xcodeproj/project.pbxproj')).matchAll(/CURRENT_PROJECT_VERSION = (\d+);/g)].map((m) => Number(m[1])));
  check('C2 both iPhone wrappers = ' + n, vs.length >= 4 && vs.every((x) => x === n), vs);
} else skipped('C2');
if (HAS_AND) check('C3 Android version comes from config test_build (versionCode 1000+N, "test N")', /versionCode = 1000 \+ testBuild/.test(read(path.join(AND, 'app/build.gradle.kts'))) && /"\$sharedAppVersion \(test \$testBuild\)"/.test(read(path.join(AND, 'app/build.gradle.kts')))); else skipped('C3');
if (HAS_AND && n) { const m = /const val TEST_BUILD = (\d+)/.exec(read(KT('data/ApiEndpoints.kt')) || ''); check('C4 Android app header build (ApiEndpoints.TEST_BUILD) = ' + n + ' (was 130)', m && Number(m[1]) === n, m && m[1]); } else skipped('C4');
if (HAS_AND && n) { const m = /const val BUILD = "test (\d+)"/.exec(read(KT('live/VoiceMode.kt')) || ''); check('C5 Android spoken version (VoiceMode.BUILD) = "test ' + n + '" (was test 130)', m && Number(m[1]) === n, m && m[1]); } else skipped('C5');

console.log('D. iPhone native listener = Android listener (free order items 4-6)');
if (HAS_IOS) {
  const sw = IOS.map((d) => read(path.join(d, 'AINShop/WebView.swift')));
  check('D1 both wrapper copies have the same WebView.swift', sw[0] === sw[1]);
  const c = vm.createContext({ console }); c.window = c; c.globalThis = c;
  for (const f of ['wholeitem.js', 'hearvocab.js', 'hearing.js']) vm.runInContext(read(path.join(WEB, f)), c);
  const hints = Array.from(c.BAIN_HEARING.hintWords());
  const block = (/static let hearingHintWords: \[String\] = \[([\s\S]*?)\n    \]/.exec(sw[0]) || [])[1] || '';
  const swiftHints = [...block.matchAll(/"([^"]*)"/g)].map((m) => m[1]);
  check('D2 iPhone hint words = web/Android hint words (' + hints.length + ', incl. Sam Edelman)', JSON.stringify(swiftHints) === JSON.stringify(hints) && swiftHints.includes('Sam Edelman'));
  check('D3 both iPhone engines use the merged phrases (shopping list + hints)', (sw[0].match(/Self\.listenerPhrases/g) || []).length === 2 && !/contextualStrings = (\[\.general: )?Self\.contextualPhrases/.test(sw[0]));
  check('D4 recognizer path sends other hearings + confidence on final results', /static func hearings\(_ result: SFSpeechRecognitionResult\)/.test(sw[0]) && /payload\["alternatives"\] = alternatives/.test(sw[0]) && /payload\["confidence"\] = confidence/.test(sw[0]) && /let \(alternatives, confidence\) = Self\.hearings\(result\)/.test(sw[0]));
  check('D5 the page takes them (turntalk.js nativeResult → finalWithHearing with alternatives/confidence)', /finalWithHearing\(text\.trim\(\), Array\.isArray\(r\.alternatives\)/.test(read(path.join(WEB, 'turntalk.js'))));
} else { for (const k of ['D1', 'D2', 'D3', 'D4']) skipped(k); }

console.log('E. Android has every feature the iPhone/website has (rows 57-73), voice-first');
if (HAS_AND) {
  const ex = read(KT('features/Extras.kt')) || '', vmk = read(KT('ui/AppViewModel.kt')) || '';
  const feats = [
    ['my cart (all my carts)', /fun readCarts/, /\^\(my cart\|my carts\|all my carts/],
    ['family list + invite + sync', /fun shareWith/, /\/api\/share\/create/],
    ['weekly shop / every two weeks', /fun startWeeklyShop/, /fun scheduleRebuy/],
    ['voice reminders', /fun reminderCommand/, /Reminder set: buy/],
    ['recipe to cart', /fun setPendingRecipe/, /Added \$added/],
    ['gift finder', /fun startGift/, /Here are some ideas for/],
    ['find a cheaper one', /fun cheaperOne/, /Cheaper than/],
    ['spent this month', /fun spending/, /you picked/],
    ['savings tally', /fun savingsLine/, /You've saved/],
    ['follow a brand', /fun followBrand/, /fun checkBrandWatches/],
    ['read my receipt', /fun readReceipt/, /fun receiptResult/],
    ['kosher symbol reader', /object Kosher/, /fun answerFor/],
    ['email us feedback by voice', /fun feedbackStart/, /\/api\/feedback/],
    ['first-run tour / replay', /fun playTour/, /fun takeTourText/],
    ['rating ask after a good shop', /fun shopDone/, /RATING_ASK/],
    ['wake word on/off', /fun wakeCommand/, /Wake word on\./],
  ];
  for (const [name, a, b] of feats) check('E ' + name, a.test(ex) && b.test(ex));
  check('E hooked into every heard sentence (cheaper voice) before the general commands', /if \(extras\.handle\(heard\)\) return/.test(vmk) && vmk.indexOf('extras.handle(heard)') < vmk.indexOf('VoiceCommands.parse(heard'));
  check('E hooked into the Better (live) voice tools', /override fun extraTool\(name: String, args: com\.google\.gson\.JsonObject\): String\? = extras\.liveTool\(name, args\)/.test(vmk));
  check('E buy counts for the weekly shop + rating ask; recipe answer held; receipt camera; tour + reminders at the greeting',
    /extras\.noteBuy\(p\)/.test(vmk) && /extras\.setPendingRecipe/.test(vmk) && /mode == "receipt"/.test(vmk) && /extras\.takeTourText\(\)/.test(vmk) && /extras\.takeDueLine\(\)/.test(vmk));
  check('E the wake word listens only while the app is open (foreground)', /class WakeWord/.test(read(KT('features/WakeWord.kt')) || '') && /fun wakeIdleCheck/.test(vmk));
  check('E Android unit tests cover them (ExtrasTest + web fixture extras.json)', fs.existsSync(path.join(AND, 'app/src/test/java/com/ainshop/app/features/ExtrasTest.kt')) && fs.existsSync(path.join(AND, 'app/src/test/resources/parity/extras.json')));
} else skipped('E');

console.log(`\nsame-three: ${pass}/${pass + fail} passed` + (skip ? `, ${skip} skipped` : ''));
process.exit(fail ? 1 : 0);
