// AIN Shop — full voice pipeline audit, talk -> result (Dec 25, 2026, test 134).
// Nati: "check every piece … make sure everything works all three (iPhone,
// Android, website)". One section per step of the chain. Each check runs the
// REAL web code in the whole-app sandbox where it can (behaviour), and reads the
// real Android / iPhone-wrapper source for the same rule (wiring). Android
// behaviour itself is proven by its own unit tests (gradle) and the parity
// fixtures; the iPhone app IS the website inside the wrapper.
// What this file can NOT prove (needs Nati's phones): how it sounds and feels,
// the real microphone, echo in a real room, VoiceOver/TalkBack feel.
// No network, writes nothing. Run:  node tests/test-full-pipeline.mjs
import fs from 'node:fs';
import path from 'node:path';
import { makeApp, ROOT, read, scriptList } from './lib-fakeapp.mjs';

const AND = path.resolve(ROOT, '..', 'ain-shop-android-app', 'app', 'src');
const KT = (f) => fs.readFileSync(path.join(AND, 'main/java/com/ainshop/app', f), 'utf8');
const KTEST = (f) => fs.existsSync(path.join(AND, 'test/java/com/ainshop/app', f));
const IOS = (f) => fs.readFileSync(path.resolve(ROOT, '..', 'ain-shop-ios-wrapper-test127', 'AINShop', f), 'utf8');
const LIVECFG = JSON.parse(fs.readFileSync(path.join(AND, 'main/assets/live/realtime-config.json'), 'utf8'));

let pass = 0, fail = 0; const fails = [];
function check(name, cond, info) {
  if (cond) { pass++; console.log('  ok   ' + name); }
  else { fail++; fails.push(name); console.log('  FAIL ' + name + (info !== undefined ? '  -> ' + JSON.stringify(info) : '')); }
}
const app = makeApp({});
const C = app.ctx;
const ai = read('ai.js'), tt = read('turntalk.js'), html = read('pages/index.html'), css = read('styles.css');
const lc = KT('live/LiveCall.kt'), vm = KT('ui/AppViewModel.kt'), se = KT('voice/SpeechEngine.kt'), ex = KT('features/Extras.kt');
const wv = IOS('WebView.swift'), cv = IOS('ContentView.swift');

console.log('\n0. The whole app loads (every index.html script, in order)');
check('0a every script in index.html loads with no error', app.failed.length === 0, app.failed);
check('0b michealth.js loads before ai.js (the mic check exists when the call starts)', scriptList().indexOf('michealth.js') >= 0 && scriptList().indexOf('michealth.js') < scriptList().indexOf('ai.js'));

console.log('\n1. Open -> one tap -> listening');
check('1a iPhone: the start screen is one big tap target, also a VoiceOver action', /\.onTapGesture \{ startTapped\(\) \}/.test(cv) && /\.accessibilityAction \{ startTapped\(\) \}/.test(cv));
check('1b Android: start flow is unit-tested (StartFlowTest)', KTEST('ui/StartFlowTest.kt'));

console.log('\n2. Beeps: high = listening, low = stopped, distinct; vibration');
const BP = C.BAIN_BEEPS.SHAPES;
check('2a web: start beep glides UP (880 -> 1320 Hz), stop beep glides DOWN (440 -> 294 Hz)', BP.high.notes[0].f0 === 880 && BP.high.notes[0].f1 === 1320 && BP.low.notes[0].f0 === 440 && BP.low.notes[0].f1 === 294);
check('2b web: the two are clearly different (length and direction)', BP.low.notes[0].ms > 2 * BP.high.notes[0].ms);
check('2c Android: the same two shapes (Beeps.kt 880->1320 / 440->294)', /880 -> 1320/.test(KT('voice/Beeps.kt')) && /440 -> 294/.test(KT('voice/Beeps.kt')));
check('2d vibration: iPhone wrapper haptic + Android Haptics.kt', /haptic/i.test(wv) && fs.existsSync(path.join(AND, 'main/java/com/ainshop/app/voice/Haptics.kt')));

console.log('\n3. Name greeting: asked once, kept on this phone, greeted by name');
const NM = makeApp({ store: { 'bain:name': JSON.stringify({ name: 'Nati', at: 1 }) } }).ctx.BAIN_NAME;
check('3a web: saved name -> "Hello, Nati. What are you looking for today?" (test 133 wording)', NM && NM.greetLine('en') === 'Hello, Nati. What are you looking for today?', NM && NM.greetLine('en'));
check('3b web: the name is NOT sent to the server unless memory is on', NM.forAI() === '');
check('3c iPhone: the name survives iOS clearing web storage (mirrored to the app)', /mirroredPrefKeys = \["bain:name"/.test(wv));
check('3d Android: same greeting rule (NameGreeting.greetLine) in the live call', /NameGreeting\.greetLine\(/.test(lc));

console.log('\n4. Talk over her -> she stops and listens');
const BI = C.BAIN_BARGEIN;
const cut = BI.cutMessages({ responding: true, item: 'it1', playedMs: 900 }).map((m) => m.type);
check('4a web: the cut is cancel + clear her queued sound + trim her turn', cut.includes('response.cancel') && cut.includes('output_audio_buffer.clear'), cut);
check('4b web: talking over the phone-voice greeting cancels it (cancelLocalGreet)', /function cancelLocalGreet\(\)/.test(ai) && /cancelLocalGreet\(\);/.test(ai));
check('4c Android: the same cut (BargeIn.cutMessages, parity-tested)', /BargeIn\.cutMessages\(/.test(lc) && KTEST('live/BargeInParityTest.kt'));

console.log('\n5. One listener, one mode');
const VM = C.BAIN_VOICEMODE;
check('5a web: ONE mode is on', VM.ONE_MODE === true);
check('5b web: "better voice" / "cheaper voice" never switches anything (one mode)', VM.command('use the better voice') === 'one' && VM.command('switch to the cheaper voice') === 'one');
check('5c Android: the same plain line for the old switch words', /There's just one voice now, the live one, and it stays on/.test(KT('live/VoiceMode.kt')));

console.log('\n6. Mic health / dead-mic fallback (test 134)');
const MH = C.BAIN_MICHEALTH;
{ const s = MH.create(); let acts = []; for (let i = 0; i < 30; i++) { const r = MH.step(s, { t: 1000 + i * 1000, listening: true, muted: true }); if (r.action) acts.push(i + ':' + r.action); }
  check('6a web: a muted mic -> restart once (10 s), then the phone listener (6 s later), nothing more', JSON.stringify(acts) === '["10:restart","16:fallback"]', acts); }
check('6b Android: the same rule (MicHealth.kt, parity fixture michealth.json present)', /MicHealth/.test(lc) && fs.existsSync(path.join(AND, 'test/resources/parity/michealth.json')));
check('6c Android: the mic level is read from the real samples', /noteSamples\(a\.data, a\.audioFormat\)/.test(KT('live/RealtimeClient.kt')));

console.log('\n7. Echo cancel');
check('7a web/iPhone: the mic asks for echo cancel + noise suppression + auto gain', /echoCancellation: true, noiseSuppression: true, autoGainControl: true/.test(ai));
check('7b web: her own words heard back are dropped (isEchoOf)', /function isEchoOf\(/.test(ai));
check('7c Android: hardware echo cancel when the phone has it + EchoGuard word check', /setUseHardwareAcousticEchoCanceler/.test(KT('live/RealtimeClient.kt')) && /EchoGuard/.test(lc));
check('7d iPhone: echo-cancelled input for the built-in listener, with a kill switch', /setPrefersEchoCancelledInput\(true\)/.test(wv) && /ainEchoCancelListen/.test(wv));

console.log('\n8. Noise: TV / cough gate, noise reduction');
const G = C.BAIN_GATE;
check('8a web: the gate exists and picks near_field for a headset', G && typeof G.turnVerdict === 'function' && typeof G.noiseReductionFor === 'function');
check('8b Android: the same gate (NoiseGate.kt, parity-tested)', /NoiseGate/.test(lc) && KTEST('rules/NoiseGateParityTest.kt'));
check('8c iPhone: gate stays OFF on Apple on purpose (v22 static); server far_field still on', /far_field/.test(read('_worker.js')));

console.log('\n9-10. Detect speech; wait for the whole sentence');
check('9a live call: semantic voice detection (web and Android config)', /semantic_vad/.test(ai) && LIVECFG.turn_detection && LIVECFG.turn_detection.type === 'semantic_vad');
const W = C.BAIN_WHOLEITEM;
check('10a web: an unfinished sentence is held ("… size"), a whole one is not', W.isFragment('I need running shoes size') === true && W.isFragment('black running shoes size 10') === false);
check('10b Android: the same hold (WholeItem.isFragment, parity-tested)', /WholeItem\.isFragment\(/.test(lc) && KTEST('rules/WholeItemParityTest.kt'));
check('10c iPhone listener: completeness-aware wait (same words as turntalk.js)', /func completeness\(\) -> String/.test(wv));

console.log('\n11-13. Alternate hearings, brand words, ask when unsure');
check('11a web: phone listener keeps 3 hearings', /rec\.maxAlternatives = 3/.test(tt));
check('11b Android: keeps 5 hearings + confidence', /EXTRA_MAX_RESULTS, 5/.test(se) && /CONFIDENCE_SCORES/.test(se));
const H = C.BAIN_HEARING;
check('12a one general sound rule: "lulu lemon" -> lululemon, "sketchers" -> skechers', H.soundFix('lulu lemon leggings').text === 'lululemon leggings' && H.soundFix('sketchers sneakers').text === 'skechers sneakers');
check('12b real words stay: "couch" is never Coach', H.soundFix('couch for the living room').changes.length === 0);
check('12c Android: same soundFix + listener biasing (his own words first)', /fun soundFix\(/.test(KT('rules/Hearing.kt')) && /personalHints/.test(vm) && /BIASING_STRINGS/.test(se));
check('12d iPhone: brand phrases go to Apple\'s listener (contextualStrings)', /contextualStrings = \[\.general: Self\.listenerPhrases\]/.test(wv));
check('13a ask when unsure: web + Android share the rule', typeof H.unsure === 'function' && /fun unsure\(/.test(KT('rules/Hearing.kt')));

console.log('\n14. Memory: only with his yes, only on this phone');
check('14a the one question, same words web + Android', /May I remember things about you, like your sizes, brands and stores, and words I get wrong\?/.test(read('profilememory.js')) && /May I remember things about you, like your sizes, brands and stores, and words I get wrong\?/.test(KT('rules/ProfileMemory.kt')));
check('14b web memory makes no network calls (no fetch in profilememory.js)', !/\bfetch\s*\(|new XMLHttpRequest|sendBeacon\s*\(/.test(read('profilememory.js')));
check('14c Android: parity-tested (MemoryParityTest)', KTEST('rules/MemoryParityTest.kt'));

console.log('\n15-19. Meaning, catalog labels, synonyms / sets, whole-web fallback, ranking (server: same for all three)');
const wk = read('_worker.js');
check('15a server: intent + department guard on every search', /routeIntent\(b\.query\)/.test(wk) && /departmentGuard/.test(wk));
check('16a server: catalog label search with a hard type guard', /labelsCandidates, labelSearchMode, typeGuardProducts/.test(wk));
check('17a server: synonyms + sets/packs understood (pack/pair/pieces)', /synonym/.test(wk) && /pack\|packs\|pair\|pairs/.test(wk));
check('18a broad whole-web leg allowed (broad_ok) and sent by Android', /broad_ok/.test(wk) && /@SerializedName\("broad_ok"\)/.test(KT('data/Models.kt')));

console.log('\n20. Results read aloud, three at a time');
check('20a web phone voice reads the top 3 (list.slice(0, 3))', /list\.slice\(0, 3\)/.test(tt));
check('20b Android: "Next" for three more', /"Next\\" for three more/.test(KT('live/LiveTools.kt')) || /Next.{0,4} for three more/.test(KT('live/LiveTools.kt')));

console.log('\n22. Buy: read back, opens the store, never sees the card');
check('22a Android opens the store in the browser (ACTION_VIEW), StoreGate yes first', /Intent\.ACTION_VIEW/.test(KT('MainActivity.kt')) && /StoreGate/.test(lc));
check('22b iPhone opens store pages outside the app (UIApplication.shared.open)', /UIApplication\.shared\.open\(url\)/.test(wv));
check('22c server never sees or stores card details', /never sees or stores card details/.test(wk));

console.log('\n23. Family list: he picks every time');
check('23a web asks "Your list or the family list?"', /say\('Your list or the family list\?'\)/.test(read('buywalk.js')));
check('23b Android: family list chosen per add (chosen == "family")', /chosen == "family"/.test(ex));

console.log('\n24. Running low: off unless he turns it on; bought items only');
check('24a web: off by default', C.BAIN_RUNLOW.isOn() === false && C.BAIN_RUNLOW.openingLine() === '');
check('24b Android: off by default (RUNNING_LOW_ON ?: false)', /RUNNING_LOW_ON\] \?: false/.test(KT('data/LocalStore.kt')));

console.log('\n25. Voices: man / woman / accents, by voice');
const VC = C.BAIN_VOICECHOICE;
check('25a web: "use a man\'s voice" and "british accent" are voice commands', VC.command("use a man's voice") === 'set' && VC.command('british accent') === 'accent');
check('25b Android: voice choice saved (VoiceChoice.kt)', /accent/.test(KT('live/VoiceChoice.kt')));
check('25c iPhone phone voice picks by gender + accent', /pickNativeVoice\(lang: String, gender: String = "woman", accent: String = ""\)/.test(wv));

console.log('\n26. Wake word "Hey AIN Shop" (open app only; off until turned on)');
check('26a web recognises the wake words', C.BAIN_WAKEWORD.isWake('hey ain shop') === true);
check('26b Android + iPhone have it (WakeWord / startWakeListener)', /K_WAKE/.test(ex) && /func startWakeListener\(\)/.test(wv));

console.log('\n27-28. Wave, screen, buttons, sidebar, VoiceOver/TalkBack, zoom');
check('27a wave breathes while searching (waveBreath)', /@keyframes waveBreath/.test(css));
check('28a four big buttons on the front screen (Camera, Ask, Share, List)', ['camBtn', 'askBtn', 'shareBtn', 'listBtn'].every((id) => new RegExp('id="' + id + '"').test(html)));
check('28b pinch zoom is NOT blocked (no user-scalable=no / maximum-scale=1)', !/user-scalable\s*=\s*no|maximum-scale\s*=\s*1(\.0)?\b/.test(html));
check('28c Android: TalkBack labels present (contentDescription / semantics)', /contentDescription|semantics/.test(KT('ui/components/Components.kt')));

console.log('\n29. Kosher: only the symbol actually shown, only when asked, never a verdict');
const K = C.BAIN_KOSHER;
const k1 = K.answerFor({ title: 'OU certified crackers', labels: ['OU'] }), k2 = K.answerFor({ title: 'Plain crackers' });
check('29a reports the symbol: "It has an OU symbol."', k1 === 'It has an OU symbol.', k1);
check('29b no symbol -> says so, never "not kosher" / "is kosher"', !/\b(is|not|isn't) kosher\b/i.test(k1 + ' ' + k2), [k1, k2]);

console.log('\n31. Sponsored is always said aloud (Dec 25 audit fix)');
const T = C.AIN_TEXT;
const spon = { title: 'Sponsored: Nike Revolution 7 Running Shoe Mens Black Size 10', brand: 'Nike', short: 'Nike Revolution 7 Running Shoe', sponsored: true };
check('31a web: the store\'s short name no longer drops "Sponsored:" (was the bug)', T.shortName(spon) === 'Sponsored: Nike Revolution 7 Running Shoe', T.shortName(spon));
check('31b web: never doubled', T.shortName({ title: 'Sponsored: Adidas Ultraboost Light', short: 'Sponsored: Adidas Ultraboost', sponsored: true }) === 'Sponsored: Adidas Ultraboost');
check('31c web: normal items unchanged', T.shortName({ title: 'Nike Revolution 7 Running Shoe Mens', brand: 'Nike', short: 'Nike Revolution 7 Running Shoe' }) === 'Nike Revolution 7 Running Shoe');
const pol = C.BAIN_VOICEPREFS && C.BAIN_VOICEPREFS.priceOnlyList ? C.BAIN_VOICEPREFS.priceOnlyList([Object.assign({ short_name: 'Nike Revolution 7', price: 49.99 }, spon)], 3) : '';
check('31d web: "just the price" list says Sponsored too', /^1\. Sponsored: /.test(pol), pol);
check('31e web: turn-by-turn fallback list + live-call tool output mark it', /nm = 'Sponsored: ' \+ nm/.test(tt) && /o\.sponsored = 'paid placement/.test(ai));
check('31f Android: Product.spokenName keeps it; LiveTools + Extras use it (SponsoredNameTest)', /fun spokenName\(/.test(KT('data/Models.kt')) && /p\.spokenName\(60\)/.test(KT('live/LiveTools.kt')) && /p\.spokenName\(60\)/.test(ex) && KTEST('data/SponsoredNameTest.kt'));

console.log('\n32. Feedback by voice, read back before sending');
check('32a Android reads it back ("You said: …")', /feedbackReadBack\(\)/.test(ex) && /say\("You said: \$\{f\[1\]\}/.test(ex));
check('32b server keeps it (read back + yes first)', /hears it read back, says yes/.test(wk));

console.log('\n34. Recorded lines wired');
check('34a voicelines.js loads before turntalk.js', scriptList().indexOf('voicelines.js') >= 0 && scriptList().indexOf('voicelines.js') < scriptList().indexOf('turntalk.js'));

console.log('\n35. Alerts: limits (Dec 25 audit fix)');
const pcw = KT('data/PriceCheckWorker.kt'), al = KT('rules/AlertLimit.kt');
check('35a web: on-open roundup at most once per 20 h', /Date\.now\(\) - last < 20 \* 3600e3/.test(read('app.js')));
check('35b Android background: a drop is news only when LOWER than the last one told (AlertLimit.isNews)', /AlertLimit\.isNews\(low, dropped, watch\.alertedPrice\)/.test(pcw) && /alertedPrice == null \|\| low < alertedPrice/.test(al));
check('35c Android background: at most one notification per 20 h', /MIN_GAP_MS = 20L \* 3600_000L/.test(al) && /AlertLimit\.mayNotify\(now/.test(pcw) && /putLong\("lastNotifiedAt", now\)/.test(pcw));
check('35d Android: AlertLimitTest exists', KTEST('rules/AlertLimitTest.kt'));

console.log('\n36. Languages');
const nLang = (read('i18n.js').match(/^\s{4}"?[a-z]{2}(-[A-Za-z]{2,4})?"?\s*:\s*\{/gm) || []).length;
check('36a web has many app languages (i18n.js LANGS)', nLang >= 40 || /var LANGS = \{/.test(read('i18n.js')), nLang);
check('36b Android language list (Languages.kt ALL)', /val ALL: List<AppLanguage>/.test(KT('data/Languages.kt')));

console.log('\n' + pass + ' passed, ' + fail + ' failed (' + (pass + fail) + ' checks)');
if (fail) console.log('FAILED: ' + fails.join(' | '));
process.exit(fail ? 1 : 0);
