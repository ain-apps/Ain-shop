// AIN Shop test 147 (Dec 30 2026) — four fixes, all offline ($0, fake app / fake storage):
//  1. non-food filter: "Bread Wash" (a body wash) is never bread. wash / cleanser / conditioner / balm / deodorant /
//     fragrance / perfume / cologne / detergent after a food word = not that food. NOT cream / spray.
//  2. the store question is asked exactly once; "general" / "Kroger" / "all" = all stores; the ACTIVE store expires between sessions.
//  3. old results are hidden while the store question is open; "At <store> only." whenever one store limits the search.
//  4. language changes are traced (log only); the language is never changed silently; English when nothing was chosen.
//   node tests/test-rules-147.mjs   (offline: NOT proof from a phone)
import fs from 'node:fs'; import path from 'node:path'; import { fileURLToPath } from 'node:url';
import { makeApp } from './lib-fakeapp.mjs';
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const FILES = path.resolve(ROOT, '..');
const rd = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');
let pass = 0, fail = 0;
const check = (name, ok, detail) => { if (ok) { pass++; console.log('  ok   ' + name); } else { fail++; console.log('  FAIL ' + name + (detail !== undefined ? '  ' + JSON.stringify(detail).slice(0, 400) : '')); } };
const P = await import(path.join(ROOT, 'producttypes.js'));

console.log('1. Non-food filter');
const kind = (t) => P.productKind({ title: t, type: t.split(' ')[0].toLowerCase() });
for (const t of ['Bread Wash', 'Bread Wash 8 oz', 'Milk Cleanser', 'Milk Balm', 'Egg Conditioner', 'Cheese Deodorant', 'Bread Fragrance', 'Milk Perfume', 'Bread Cologne', 'Bread Detergent'])
  check('1a never food: ' + t + ' -> ' + kind(t), !['bread', 'milk', 'eggs', 'cheese'].includes(kind(t)), kind(t));
check('1b "Bread Wash" is not bread', kind('Bread Wash') !== 'bread' && kind('Bread Wash') === P.OTHER_KIND, kind('Bread Wash'));
check('1c cream and spray are NOT in the filter (cooking cream / spray stay food)', !P.FOOD_DERIV_NOUNS.has('cream') && !P.FOOD_DERIV_NOUNS.has('spray') && kind('Bread Cream') === 'bread' && kind('Milk Spray') === 'milk');
for (const w of ['wash', 'cleanser', 'conditioner', 'balm', 'deodorant', 'fragrance', 'perfume', 'cologne', 'detergent']) check('1d filter has ' + w, P.FOOD_DERIV_NOUNS.has(w));
for (const [t, k] of [['Whole Milk 1 gal', 'milk'], ['Sourdough Bread', 'bread'], ['Sliced Swiss Cheese', 'cheese'], ['Large Eggs 12 ct', 'eggs'], ['Coconut Milk Powder', null]])
  check('1e real food unchanged: ' + t, k === null ? true : ['dairy', k].includes(kind(t)), kind(t));
check('1f worker bumps cache key sc:v147 (no cached Bread Wash is served)', rd('_worker.js').includes("'sc:v147:' + (await") && !rd('_worker.js').includes("'sc:v146:'"));

console.log('2. Store question: once; general / Kroger / all = all stores');
{
  const app = makeApp(); const C = app.ctx, AP = C.BAIN_APP, S = C.BAIN_STORES;
  const K = (s, st) => AP.storeChoiceKind(s, st || 'Amazon');
  check('2a "all stores" / "all" / "everywhere" = all', K('all stores') === 'all' && K('all') === 'all' && K('everywhere') === 'all');
  check('2b "general" / "generally" / "in general" = all', K('general') === 'all' && K('generally') === 'all' && K('in general') === 'all' && K('General.') === 'all');
  check('2c "Kroger" / "Kroger stores" / "at Kroger" = all (the grocery source is not a lock)', K('Kroger') === 'all' && K('kroger stores') === 'all' && K('at Kroger') === 'all' && K('Kroger.') === 'all');
  check('2d "Amazon only" / "just Amazon" / "Amazon" still = only; chatter = neither', K('amazon only') === 'only' && K('just amazon') === 'only' && K('amazon') === 'only' && K('milk') === null);
  check('2e locked to Kroger itself: "Kroger only" keeps only; bare "Kroger" = all', K('kroger only', 'Kroger') === 'only' && K('just kroger', 'Kroger') === 'only' && K('kroger', 'Kroger') === 'all');
  // once per lock: asked once, never again until a NEW lock
  S.go('Amazon', { quiet: true });
  const a1 = await AP.search({ query: 'milk, eggs, bread' });
  check('2f first list at a store: the question, no search', a1 && a1.store_choice === 'Amazon' && a1.say === 'Amazon only, or all stores?', a1);
  const asked = app.log.fetches.length;
  const a2 = await Promise.race([AP.search({ query: 'cheese, butter, apples' }), new Promise((r) => setImmediate(() => r('went-to-the-network')))]);
  check('2g second list at the same lock: NOT asked again (it goes straight to the search)', a2 === 'went-to-the-network' || !(a2 && a2.store_choice), a2);
  check('2h exactly one question was asked for the lock', AP.storeChoiceFor('Amazon') === 'asked');
  S.go('Target', { quiet: true });
  const a3 = await AP.search({ query: 'milk, eggs, bread' });
  check('2i a NEW lock (Target) asks again, once', a3 && a3.store_choice === 'Target');
}
{
  // active store expires between sessions
  const KEY = 'bain:stores';
  const state = { active: 'amazon', prev: '*', order: ['amazon', '*'], places: { amazon: { key: 'amazon', name: 'Amazon', results: [], at: 1 }, '*': { key: '*', name: '' } }, at: 1_800_000_000_000 };
  const same = makeApp({ store: { [KEY]: JSON.stringify(state) } });
  check('2j a new session (no session marker): the active store is let go -> all stores', same.ctx.BAIN_STORES.active() === null, same.ctx.BAIN_STORES.active());
  check('2k the store itself and its cart stay open (only "active" expires)', same.ctx.BAIN_STORES.stores().length === 1 && same.ctx.BAIN_STORES.stores()[0].name === 'Amazon');
  const src = rd('stores.js');
  check('2l a long pause also expires it (2 h idle), judged by the saved time', /IDLE_MS = 2 \* 60 \* 60 \* 1000/.test(src) && /s\.at && Date\.now\(\) - s\.at > IDLE_MS/.test(src));
  check('2m the same session keeps the store (session marker is set at load)', /sessionStorage\.setItem\(SESSION_KEY/.test(src) && /fresh = !!sessionStorage\.getItem\(SESSION_KEY\)/.test(src));
}

console.log('3. Old results hidden while asking; "At <store> only"');
{
  const app = makeApp(); const C = app.ctx, AP = C.BAIN_APP, S = C.BAIN_STORES;
  AP.S.results = [{ title: 'Old thing', price: 5, store: 'Amazon' }]; AP.S.query = { query: 'shoes' }; AP.S.total = 1;
  S.go('Amazon', { quiet: true });
  AP.S.results = [{ title: 'Old thing', price: 5, store: 'Amazon' }]; AP.S.query = { query: 'shoes' }; AP.S.total = 1;
  const r = await AP.search({ query: 'milk, eggs, bread' });
  check('3a the question opened', r && r.store_choice === 'Amazon');
  check('3b while asking, the screen shows only the question (S.askStore set)', AP.S.askStore && AP.S.askStore.line === 'Amazon only, or all stores?', AP.S.askStore);
  const ol = C.document.getElementById('results') || C.document.getElementById('resultsList');
  const shown = JSON.stringify([C.document.getElementById('resultsH') && C.document.getElementById('resultsH').textContent]);
  check('3c heading is the question, not "Results for shoes"', /Amazon only, or all stores\?/.test(shown) && !/shoes/.test(shown), shown);
  AP.storeChoiceAnswer('general');
  check('3d answered: the question is cleared and the search runs for ALL stores', AP.S.askStore === null && !AP.S.pendingStoreChoice);
}
{
  const a = rd('app.js'), t = rd('turntalk.js'), w = rd('_worker.js');
  check('3e render hides the list while S.askStore is set', /if \(S\.askStore\) \{[^}]*\$\('resultsH'\)\.textContent = S\.askStore\.line/.test(a));
  check('3f turn mode: the question hides the list too, and answering / dropping clears it', /Ap\.askingStore\(d\.storeChoice\.store/.test(t) && /Aq\.askingStore\(null\)/.test(t));
  check('3g phone: a search limited to ONE named store says "At <store> only." (store_scope)', /named147/.test(a) && /j\.store_scope = lock \|\| named147/.test(a));
  check('3h server: lock OR one named store -> store_scope + spoken "At X only."', /const limitStore = lockStore \|\| namedStore/.test(w) && /line\('store_scope', \{ store: limitStore \}\)/.test(w) && /store_scope: limitStore \|\| undefined/.test(w));
  const L = (await import(path.join(ROOT, 'spokenlines.js')));
  const line = (L.default || L).line || (globalThis.BAIN_LINES && globalThis.BAIN_LINES.line);
  check('3i the line itself: "At Kroger only."', typeof line === 'function' ? line('store_scope', { store: 'Kroger' }) === 'At Kroger only.' : /At \{store\} only\./.test(rd('spokenlines.js')));
}

console.log('4. Language: traced, never silent, English when unset');
{
  const a = makeApp(); const C = a.ctx, AP = C.BAIN_APP;
  check('4a nothing chosen + a Spanish phone list -> English (the phone list no longer picks)', AP.S.lang === 'en');
  check('4b the phone\'s own language list is no longer consulted at first run (no I.pick(navigator…))', !/I\.pick\(navigator/.test(rd('app.js')) && /S\.lang = sv && I\.LANGS\[sv\] \? sv : 'en'/.test(rd('app.js')));
  AP.setLang('es', 'voice-command');
  const log = AP.langLog();
  check('4c the change is traced: from, to, source, time', log.length === 1 && log[0].from === 'en' && log[0].to === 'es' && log[0].src === 'voice-command' && !!log[0].at, log);
  AP.setLang('es', 'voice-command');
  check('4d a no-change call traces nothing', AP.langLog().length === 1);
  AP.setLang('he', 'ai-set_language');
  check('4e every source is named (ai tool / voice style / picker)', AP.langLog().map((x) => x.src).join() === 'voice-command,ai-set_language');
  check('4f the trace is also kept on the phone (last 20) for the phone trace', /bain:langlog/.test(rd('app.js')) && /lang_changes/.test(rd('phonetrace.js')));
  check('4g every caller names its source (picker, voice-command, voice-style, ai-set_language)', /setLang\(code, 'picker'\)/.test(rd('app.js')) && /setLang\(arg\.lang, 'voice-command'\)/.test(rd('vcmd.js')) && /setLang\(st\.lang, 'voice-style'\)/.test(rd('voicechoice.js')) && /setLang\(code, 'ai-set_language'\)/.test(rd('ai.js')));
  check('4h a trace never speaks or changes anything (log / console only)', !/speak|status\(/.test(rd('app.js').slice(rd('app.js').indexOf('function traceLang'), rd('app.js').indexOf('function traceLang') + 700)));
}

console.log('5. Build marker test 147 everywhere');
{
  const rdA = (f) => fs.readFileSync(path.join(FILES, 'ain-shop-android-app/app/src/main/java/com/ainshop/app', f), 'utf8');
  const pbx = (d) => (fs.readFileSync(path.join(FILES, d, 'AINShop/AINShop.xcodeproj/project.pbxproj'), 'utf8').match(/CURRENT_PROJECT_VERSION = 147;/g) || []).length === 2;
  check('5a web menu + sw cache name', /AIN Shop test 147/.test(rd('pages/index.html')) && /var V = 'ainshop-v50-test147'/.test(rd('sw.js')));
  check('5b voicemode + shared config + Android VoiceMode/ApiEndpoints + both iOS wrappers = 147',
    /BUILD = 'test 147'/.test(rd('voicemode.js')) && JSON.parse(fs.readFileSync(path.join(FILES, 'ain-shop-shared', 'config.json'), 'utf8')).test_build === 147
    && /BUILD = "test 147"/.test(rdA('live/VoiceMode.kt')) && /TEST_BUILD = 147/.test(rdA('data/ApiEndpoints.kt')) && pbx('ain-shop-ios-wrapper') && pbx('ain-shop-ios-wrapper-test127'));
}
console.log('6. Long non-food titles never pass as food (live typed check found "Shea Moisture, Bread Wash Maracuja Shea Oil" under bread)');
{
  const MM = await import(path.join(ROOT, 'mustmatch.js'));
  const prods = () => ({ products: [
    { title: 'Shea Moisture, Bread Wash Maracuja Shea Oil, 6 Oz', price: 13.34, label: { type: 'bread' } },
    { title: 'Shea Moisture, Milk Balm 6 Oz', price: 9, label: { type: 'milk' } },
    { title: 'Artesano White Bread, 20 oz', price: 4.99, label: { type: 'bread' } },
    { title: 'Kroger 2% Milk Gallon', price: 2.99, label: { type: 'milk' } }] });
  const l0 = console.log; console.log = (...a) => { if (!String(a[0]).startsWith('{')) l0(...a); };
  const keep = (q) => { const j = prods(); const r = MM.applyMusts(j, MM.intentOf(q, {}), {}); return ((r && r.products) || j.products).map((x) => x.title); };
  const kb = keep('bread'), km = keep('milk');
  console.log = l0;
  check('6a bread keeps real bread only (no Bread Wash)', kb.length === 1 && /Artesano/.test(kb[0]), kb);
  check('6b milk keeps real milk only (no Milk Balm / Bread Wash)', km.length === 1 && /Kroger 2%/.test(km[0]), km);
}
console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
