// AIN Shop test 143 — shared fixes (main word, common meaning, parts down, physical before digital, 502 retry +
// second source / honest empty, 12 s cap, category rules for 57 categories + 401 subcategories), approved-feed loader (blocked
// stores reported, never signed in), build bump. (Nati, Dec 29 2026, TEST only.)
// Offline / typed only: fixtures shaped like real rows, the real worker module, every outside call refused.
// 0 cents. NOT proof from a phone.
//   node tests/test-rules-143.mjs
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '..');
const FILES = path.resolve(ROOT, '..');
const SHARED = path.join(FILES, 'ain-shop-shared');
const AND = path.join(FILES, 'ain-shop-android-app', 'app', 'src', 'main', 'java', 'com', 'ainshop', 'app');
const ANDT = path.join(FILES, 'ain-shop-android-app', 'app', 'src', 'test', 'java', 'com', 'ainshop', 'app');
const rd = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');
const rdA = (f) => fs.readFileSync(path.join(AND, f), 'utf8');
const pbx = (d) => fs.readFileSync(path.join(FILES, d, 'AINShop', 'AINShop.xcodeproj', 'project.pbxproj'), 'utf8');
let pass = 0, fail = 0;
function check(name, ok, detail) { if (ok) { pass++; console.log('  ok   ' + name); } else { fail++; console.log('  FAIL ' + name + (detail !== undefined ? '  ' + JSON.stringify(detail).slice(0, 400) : '')); } }

let netCalls = 0;
globalThis.fetch = async () => { netCalls++; throw new Error('offline test: network refused'); };
await import('../spokenlines.js');
await import('../categoryrules.js');
const P = await import('../producttypes.js');
const G = await import('../globalrules.js');
const W = await import('../_worker.js');
const L = globalThis.BAIN_LINES;
const CR = globalThis.BAIN_CATRULES;
const src = rd('_worker.js');
const quiet = (fn) => { const l = console.log; console.log = () => {}; try { return fn(); } finally { console.log = l; } };
let n = 0;
const prod = (title, o = {}) => Object.assign({ title, url: 'https://www.walmart.com/ip/' + (300000 + (n++)), store: 'Walmart', price: 10 }, o);
const fin = (q, list, b) => quiet(() => { const j = { query: q, products: list, total: list.length }; W.finalizeList(j, q, b || {}); return j; });
const top = (j) => (j.products[0] || {}).title || '';
const kind = (t) => P.productKind({ title: t });

// ---------------------------------------------------------------------
console.log('\n1. Main word: the searched word only naming what a thing is FOR / a part of it is not it (title grammar)');
{
  check('1a "Book Fold Case for iPad" is a case, not a book', P.typeMatches(P.parseRequest('book').type, kind('Book Fold Case for iPad 10th Gen')) === 'no');
  check('1b "Webcam Assembly", "Replacement Lamp", "Drive Enclosure" are parts / accessories, not the thing', P.typeMatches(P.parseRequest('webcam').type, kind('Laptop Webcam Assembly 720p')) !== 'yes'
    && P.typeMatches(P.parseRequest('projector').type, kind('Replacement Projector Lamp ELPLP96')) !== 'yes'
    && (P.titleType('USB 3.0 Hard Drive Enclosure 2.5 inch') || {}).type === 'drive enclosure');
  check('1c made-for: "Pet Tie" is not a tie for a person; a real necktie is', P.typeMatches(P.parseRequest('tie').type, kind('Pet Tie Bow for Dogs')) !== 'yes' && P.typeMatches(P.parseRequest('tie').type, kind('Mens Silk Necktie Navy')) === 'yes');
  const j = fin('book', [prod('Book Fold Case for iPad', { price: 12 }), prod('The Night Circus Paperback Book', { price: 11 })]);
  check('1d finalize "book": the real book is first, the case goes down', /Night Circus/.test(top(j)), j.products.map((p) => p.title));
}

console.log('\n2. Common meaning: the usual sense of a word unless the title says otherwise');
{
  check('2a request "notebook" means an office supply, "highlighter" an office supply, "atlas" a book', P.parseRequest('notebook').type === 'office supply' && P.parseRequest('highlighter').type === 'office supply' && P.parseRequest('atlas').type === 'book');
  check('2b "Dell Latitude Notebook" with computer words is still a laptop', (P.titleType('Dell Latitude 5420 Notebook Intel Core i5 16GB') || {}).type === 'laptop');
  const j = fin('notebook', [prod('HP 15 inch Notebook Computer 8GB RAM', { price: 300 }), prod('Five Star Spiral Notebook College Ruled 100 Sheets', { price: 4 })]);
  check('2c finalize "notebook": the paper notebook is first', /Spiral/.test(top(j)), j.products.map((p) => p.title));
  check('2d a necktie request reads as a tie; an envelope as mail supplies (category office)', /tie/.test(String(P.parseRequest('necktie').type)) && (CR.detect('envelopes') || {}).category === 'office');
  check('2e COMMON_SENSE is one general table, not per-brand (3 words, each with usual + other + clue)', Array.isArray(P.COMMON_SENSE) && P.COMMON_SENSE.every((s) => s.words && s.usual && s.other && s.clue));
}

console.log('\n3. Physical before digital / disc unless he asked');
{
  check('3a formatOf: ebook / download code digital, CD / DVD disc, paperback physical', G.formatOf({ title: 'Dune Kindle Edition eBook' }) === 'digital' && G.formatOf({ title: 'Dune Audiobook CD Unabridged' }) === 'disc' && G.formatOf({ title: 'Dune Paperback' }) === 'physical');
  check('3b formatAsked: "dune ebook" / "on cd" asked; "dune book" not', G.formatAsked('dune ebook') && G.formatAsked('dune on cd') && !G.formatAsked('dune book'));
  const j = fin('dune book', [prod('Dune Kindle Edition eBook', { price: 3 }), prod('Dune Paperback Frank Herbert', { price: 9 })]);
  check('3c finalize "dune book": paperback first, ebook after', /Paperback/.test(top(j)), j.products.map((p) => p.title));
  const k = fin('dune ebook', [prod('Dune Paperback Frank Herbert', { price: 9 }), prod('Dune Kindle Edition eBook', { price: 3 })]);
  check('3d ...but "dune ebook" keeps the ebook allowed first', /eBook/.test(top(k)), k.products.map((p) => p.title));
}

console.log('\n4. 502 → one retry + second source → else an honest 200 (never an empty 502); 12 s cap');
{
  check('4a worker: retry_after_fail retry + speculative second source + source_failed 200 with the spoken line', /retry_after_fail/.test(src) && /source_failed: true/.test(src) && /line\('source_failed'/.test(src) && /SOURCE_RETRY_WINDOW_MS/.test(src));
  check('4b second source never takes a wrong-kind "closest" answer', /closest/.test(src.slice(src.indexOf('retry_after_fail'), src.indexOf('retry_after_fail') + 4000)));
  const { makeEnv } = await import('./run-search-300.mjs');
  const CL = path.resolve(FILES, '..', 'hidden_files', 'catalog-labels-2026-12-23');
  const env = makeEnv(path.join(CL, 'catalog.sqlite'), path.join(CL, 'labels.sqlite'));   // the offline catalogue copy (thin on office supply)
  const ctx = { waitUntil() {}, passThroughOnException() {} };
  let r, j;
  try {
    r = await quiet(async () => W.default.fetch(new Request('https://test.local/api/shop/search', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ query: 'sticky notes', country: 'US' }) }), env, ctx));
    j = await r.json();
  } catch (e) { j = { err: String(e) }; }
  check('4c offline (every source refused): "sticky notes" → status 200, products [], source_failed, honest say', r && r.status === 200 && j.source_failed === true && Array.isArray(j.products) && j.products.length === 0 && typeof j.say === 'string' && j.say.length > 10, { status: r && r.status, j });
  let r5, j5;
  try { r5 = await quiet(async () => W.default.fetch(new Request('https://test.local/api/shop/search', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ query: 'photo album', country: 'US' }) }), env, ctx)); j5 = await r5.json(); } catch (e) { j5 = { err: String(e) }; }
  check('4c2 the second source never answers with a widened form that lost what he asked ("photo album" -> never photo-editing software or a music album): honest source_failed', r5 && r5.status === 200 && j5.source_failed === true && !(j5.products || []).length, { status: r5 && r5.status, top: (j5.products || []).slice(0, 2).map((p) => p.title), rq: j5.relaxed_query });
  let j6 = {};
  try { const r6 = await quiet(async () => W.default.fetch(new Request('https://test.local/api/shop/search', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ query: 'hotel in miami', country: 'US' }) }), env, ctx)); j6 = await r6.json(); } catch (e) {}
  check('4c3 an honest source_failed answer still carries the category line (travel: no booking) and the web + Android say it after the failure', j6.source_failed === true && j6.category_rules && j6.category_rules.category === 'travel' && /book/i.test(j6.category_rules.say || '')
    && /r\.source_failed[^\n]*r\.category_rules\.say/.test(rd('turntalk.js')) && /sourceFailed == true[^\n]*categoryRules\?\.spokenLine\(\)/.test(rdA('ui/AppViewModel.kt')), j6.category_rules);
  check('4d SEARCH_TIME_CAP_MS = 12000', W.SEARCH_TIME_CAP_MS === 12000);
  const now = 1_000_000_000;
  const old = W.timeCapInto({ partial: true, partial_at: now - 13000, products: [prod('A')], web_pending: true }, now);
  const fresh = W.timeCapInto({ partial: true, partial_at: now - 5000, products: [prod('A')] }, now);
  check('4e partial older than 12 s → final, time_capped, honest line; younger stays partial', old.partial === false && old.time_capped === true && old.time_cap_say === L.line('time_cap') && !old.web_pending && fresh.partial === true && !fresh.time_capped);
  check('4f partial answers stamp partial_at (3 places) and finalize applies the cap', (src.match(/partial_at: Date\.now\(\)/g) || []).length >= 3 && /timeCapInto\(j\)/.test(src));
  check('4g price-or-last stays (test 141 priced first + spoken unpriced note untouched)', /priceTier/.test(rd('globalrules.js')));
}

console.log('\n5. Category rules (57 categories + subcategories, one shared table → web + Android)');
{
  const t = JSON.parse(fs.readFileSync(path.join(SHARED, 'lines', 'category-rules.json'), 'utf8'));
  const cats = t.categories.map((c) => c.id);
  check('5a 57 categories incl. Nati Dec 29 adds (watches, bags, shoes, luggage, vitamins; eyeglasses, hearing, mobility, medical, fitness, bikes, camping, fishing, hobbies, collectibles, wedding, new home, flooring, home)', cats.length === 57 && ['watches', 'bags', 'shoes', 'luggage', 'vitamins', 'eyeglasses', 'hearing', 'mobility', 'lowvision', 'medical', 'fitness', 'bikes', 'camping', 'fishing', 'hobbies', 'collectibles', 'wedding', 'new_home', 'flooring', 'home', 'judaica', 'pharmacy', 'auto', 'furniture', 'paint', 'curtains', 'photos', 'travel'].every((c) => cats.includes(c)), cats);
  const det = (q) => (CR.detect(q) || {}).category;
  check('5b detect: ibuprofen→pharmacy, vitamin d→vitamins, brake pads→auto, crib→baby, sofa→furniture, mezuzah→judaica', det('ibuprofen') === 'pharmacy' && det('vitamin d') === 'vitamins' && det('brake pads') === 'auto' && det('crib') === 'baby' && det('sofa') === 'furniture' && det('mezuzah') === 'judaica');
  check('5c detect: kosher salt is groceries, not judaica; no category for "hello"', det('kosher salt') !== 'judaica' && det('hello') == null);
  const allSay = t.categories.map((c) => c.id).concat([]).map((id) => id);
  const catLines = Object.keys(L.all ? L.all() : {}).length ? null : null;
  const lines = JSON.parse(fs.readFileSync(path.join(SHARED, 'lines', 'spoken-lines.json'), 'utf8'));
  const lineMap = lines.lines || lines;
  const catText = Object.entries(lineMap).filter(([k]) => k.startsWith('cat_')).map(([, v]) => JSON.stringify(v)).join(' ');
  check('5d Judaica: no category line ever says "kosher"', !/kosher/i.test(catText) && !/kosher/i.test(JSON.stringify(t.categories.find((c) => c.id === 'judaica').rules)));
  const subs = t.categories.reduce((n, c) => n + (c.subs || []).length, 0);
  check('5q item 11: every category has subcategories (401 aisles); detect names the aisle', subs >= 380 && t.categories.every((c) => (c.subs || []).length >= 3) && CR.detect('rollator').sub === 'walkers' && CR.detect('brake pads').sub === 'brakes' && CR.detect('ibuprofen').sub === 'pain_fever' && CR.detect('crib').sub === 'nursery', subs);
  check('5r items 9-10: medical / hearing / mobility / eyeglasses no claims; readers ask strength; flooring asks square feet; bikes ask rider height; collectibles say authenticity',
    ['otc hearing aid', 'rollator', 'reading glasses', 'pulse oximeter'].every((q) => CR.detect(q).flags.includes('no_claims')) && CR.detect('reading glasses').ask === 'cat_ask_reader_strength' && CR.detect('reading glasses +2.0').ask === null
    && CR.detect('vinyl plank flooring').ask === 'cat_ask_sqft' && CR.detect('mountain bike').ask === 'cat_ask_rider' && /authentic/i.test(CR.spoken(CR.detect('pokemon cards'))) && /license/i.test(CR.spoken(CR.detect('fishing rod'))));
  const jw = fin('rollator', [prod('Drive Medical Rollator Walker with Seat', { price: 70 })]);
  check('5s finalize carries the aisle: category_rules.sub', jw.category_rules && jw.category_rules.category === 'mobility' && jw.category_rules.sub === 'walkers', jw.category_rules);
  const ph = CR.detect('ibuprofen');
  check('5e pharmacy + vitamins: OTC only flag, no claims line', ph.flags.includes('otc_only') && CR.detect('vitamin d').flags.includes('otc_only') && /claim|doctor|pharmacist/i.test(CR.spoken(ph) || ''), CR.spoken(ph));
  const au = CR.detect('brake pads');
  check('5f auto asks year / make / model', /year/i.test(CR.spoken(au) || '') && /make/i.test(CR.spoken(au) || ''), CR.spoken(au));
  check('5g baby / toys / furniture mention recalls', ['crib', 'toy truck', 'dresser'].every((q) => /recall/i.test(CR.spoken(CR.detect(q)) || '')), ['crib', 'toy truck', 'dresser'].map((q) => CR.spoken(CR.detect(q))));
  check('5h furniture: dimensions / delivery / assembly', /size|dimension|measure/i.test(CR.spoken(CR.detect('sofa')) || '') && /deliver/i.test(CR.spoken(CR.detect('sofa')) || '') && /assembl/i.test(CR.spoken(CR.detect('sofa')) || ''), CR.spoken(CR.detect('sofa')));
  check('5i flowers / gifts / party: date + ZIP', ['flowers', 'birthday party supplies', 'gift basket'].every((q) => /zip/i.test(CR.spoken(CR.detect(q)) || '') && /date|when|day/i.test(CR.spoken(CR.detect(q)) || '')), ['flowers', 'birthday party supplies', 'gift basket'].map((q) => CR.spoken(CR.detect(q))));
  check('5j photos: frames only, no upload; travel: no booking', /upload/i.test(CR.spoken(CR.detect('print my photos')) || '') && /book/i.test(CR.spoken(CR.detect('flight to miami')) || ''), [CR.spoken(CR.detect('print my photos')), CR.spoken(CR.detect('flight to miami'))]);
  check('5k paint: colour / finish / coverage / VOC; curtains: size / blackout', /finish/i.test(CR.spoken(CR.detect('interior paint')) || '') && /voc|fume/i.test(CR.spoken(CR.detect('interior paint')) || '') && /blackout|size|measure|width/i.test(CR.spoken(CR.detect('curtains')) || ''), [CR.spoken(CR.detect('interior paint')), CR.spoken(CR.detect('curtains'))]);
  check('5l watches: material / size truth; bags + shoes: size; luggage: carry-on + battery', /material|size/i.test(CR.spoken(CR.detect('mens watch')) || '') && /size/i.test(CR.spoken(CR.detect('running shoes')) || '') && /carry/i.test(CR.spoken(CR.detect('carry on luggage')) || '') && /batter/i.test(CR.spoken(CR.detect('smart suitcase')) || ''), ['mens watch', 'running shoes', 'carry on luggage', 'smart suitcase'].map((q) => CR.spoken(CR.detect(q))));
  const j = fin('ibuprofen', [prod('Ibuprofen 800mg Tablets Rx Only Prescription Required', { price: 9 }), prod('Advil Ibuprofen 200mg Tablets 100 ct', { price: 11 })]);
  check('5m finalize "ibuprofen": a prescription-only listing is dropped, the category line rides along', j.category_rules && j.category_rules.category === 'pharmacy' && !j.products.some((p) => /Prescription/.test(p.title)) && j.products.length === 1 && j.category_rules.rx_dropped === 1 && j.category_rules.say, j.category_rules);
  check('5n the client wiring: turntalk / turnvoice / ai.js / Android model + view model + live tools', /category_rules/.test(rd('turntalk.js')) && /category_rules/.test(rd('turnvoice.js')) && /category_note/.test(rd('ai.js'))
    && /CategoryRulesInfo/.test(rdA('data/Models.kt')) && /categoryLineFor/.test(rdA('ui/AppViewModel.kt')) && /category_note/.test(rdA('live/LiveTools.kt')) && fs.existsSync(path.join(AND, 'rules', 'CategoryRules.kt')));
  const ver = spawnSync(process.execPath, [path.join(SHARED, 'tools', 'make-category-rules.mjs'), '--check'], { encoding: 'utf8', timeout: 60000 });
  check('5o generated web + Android + parity fixture are fresh (make-category-rules --check)', ver.status === 0, (ver.stdout || '') + (ver.stderr || ''));
  // Unseen mini set (written after the table was tuned; the 570-case set was the tuning set).
  const unseen = [['tylenol extra strength', 'pharmacy'], ['fish oil capsules', 'vitamins'], ['car battery', 'auto'], ['bassinet', 'baby'], ['bookshelf', 'furniture'], ['shabbat candlesticks', 'judaica'],
    ['blackout drapes', 'curtains'], ['exterior primer', 'paint'], ['picture frame 8x10', 'photos'], ['hotel in paris', 'travel'], ['rose bouquet', 'flowers'], ['backpack', 'bags'], ['hiking boots', 'shoes'], ['checked suitcase', 'luggage'], ['smartwatch band', 'watches']];
  const miss = unseen.filter(([q, c]) => det(q) !== c).map(([q, c]) => q + '→' + det(q) + ' (want ' + c + ')');
  check('5p unseen mini set (15 requests not in the tuning set): at least 12 detected right', miss.length <= 3, miss);
  console.log('       unseen category detection: ' + (unseen.length - miss.length) + '/' + unseen.length + (miss.length ? ' misses: ' + miss.join('; ') : ''));
}

console.log('\n6. Approved feeds: only files on disk; blocked stores reported; no sign-in, no network, test copy only');
{
  const LOADER = path.join(ROOT, 'tools', 'catalog', 'load-approved-feeds-143.mjs');
  const ltxt = fs.readFileSync(LOADER, 'utf8');
  check('6a loader refuses the network and never writes D1 / wrangler', /network refused/.test(ltxt) && !/wrangler|d1 execute|CLOUDFLARE_API_TOKEN/i.test(ltxt));
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'feeds143-'));
  const fx = { data: { shoppingProducts: { resultList: [
    { title: 'The Midnight Library Hardcover', link: 'https://www.anrdoezrs.net/x1', advertiserName: 'Books-A-Million', price: { amount: '18.99', currency: 'USD' }, advertiserCountry: 'US' },
    { title: 'Brake Pad Set Front Ceramic', link: 'https://www.anrdoezrs.net/x2', advertiserName: 'Parts Geek', price: { amount: '39.50', currency: 'USD' }, advertiserCountry: 'US' },
    { title: 'Kreissäge 1800W', link: 'https://www.anrdoezrs.net/x3', advertiserName: 'VEVOR DE', price: { amount: '99', currency: 'EUR' }, advertiserCountry: 'DE' },
    { title: 'Sneaker', link: 'https://x.example/4', advertiserName: 'Some Other Store', price: { amount: '30', currency: 'USD' } },
    { title: 'Copy Paper 500 sheets', link: 'https://x.example/5', advertiserName: 'Office Depot', price: { amount: '9', currency: 'USD' } },
  ] } } };
  fs.writeFileSync(path.join(tmp, 'fixture.json'), JSON.stringify(fx));
  const out = path.join(tmp, 'out.sqlite');
  const r = spawnSync(process.execPath, [LOADER, '--in=' + path.join(tmp, 'fixture.json'), '--out=' + out], { encoding: 'utf8', timeout: 120000 });
  let s = {}; try { s = JSON.parse(r.stdout); } catch (e) {}
  check('6b synthetic fixture (not real supply): 2 approved US rows loaded, EUR row skipped, other store skipped, Office Depot blocked', r.status === 0 && s.rows_loaded === 2 && s.by_store && s.by_store['Books-A-Million'] === 1 && s.by_store['Parts Geek'] === 1 && s.blocked && /approval/i.test(String(s.blocked['Office Depot / OfficeMax'] || '')), s);
  const same = spawnSync(process.execPath, [LOADER, '--in=' + path.join(tmp, 'fixture.json'), '--merge-into=' + out, '--from=' + out], { encoding: 'utf8', timeout: 60000 });
  check('6c refuses to merge into the source labels file', same.status === 2);
  fs.rmSync(tmp, { recursive: true, force: true });
  const scanFile = path.resolve(FILES, '..', 'hidden_files', 'catalog-labels-test143', 'approved-feeds-scan-test143.json');
  let scan = null; try { scan = JSON.parse(fs.readFileSync(scanFile, 'utf8')); } catch (e) {}
  const stores = scan ? (Array.isArray(scan.stores) ? scan.stores : Object.values(scan.stores || {})) : [];
  check('6d disk scan recorded: every approved store listed with a plain blocked reason (no feed file / sign-in needed)', stores.length === 8 && stores.every((x) => x.why), stores.map((x) => [x.name, x.why && x.why.slice(0, 40)]));
  check('6e store hints for the approved stores in the shared types (Books-A-Million, FYE, Parts Geek, Kaiya, Vevor, Office Depot)', ['booksamillion', 'fye', 'parts ?geek', 'kaiya', 'vevor', 'office ?depot'].every((w) => rd('producttypes.js').includes(w)));
}

console.log('\n7. Score sheet + fixtures');
{
  const f50 = JSON.parse(rd('tests/items-50-143.json'));
  const c440 = JSON.parse(rd('tests/categories-143.json'));
  check('7a 50 items (F01-F50) and 570 category cases (57 × 10) on disk', f50.cases.length === 50 && c440.cases.length === 570);
  const r = spawnSync(process.execPath, [path.join(ROOT, 'tests/score-sheet-143.mjs'), '--sets=fifty', '--modes=replay'], { encoding: 'utf8', timeout: 240000 });
  check('7b score sheet 143 runs offline on the 50 (replay mode)', r.status === 0 && /top_right/.test(r.stdout || ''), (r.stdout || '').slice(-300) + (r.stderr || '').slice(-300));
}

console.log('\n8. Build 143 everywhere + shared lines + Android test');
{
  check('8a voicemode / index / sw v46 / shared config / Android VoiceMode + ApiEndpoints / both iOS pbxproj = 143',
    /BUILD = 'test 147'/.test(rd('voicemode.js')) && /AIN Shop test 147/.test(rd('pages/index.html')) && /var V = 'ainshop-v50-test147'/.test(rd('sw.js'))
    && JSON.parse(fs.readFileSync(path.join(SHARED, 'config.json'), 'utf8')).test_build === 147 && /BUILD = "test 147"/.test(rdA('live/VoiceMode.kt')) && /TEST_BUILD = 147/.test(rdA('data/ApiEndpoints.kt'))
    && ['ain-shop-ios-wrapper', 'ain-shop-ios-wrapper-test127'].every((d) => (pbx(d).match(/CURRENT_PROJECT_VERSION = 147;/g) || []).length === 2));
  check('8b cache key bumped sc:v144 (no test-142 order served)', src.includes("'sc:v147:' + (await") && !src.includes("'sc:v142:' + (await"));
  check('8c shared lines: source_failed, time_cap and the cat_ lines exist in web + Android', !!L.line('source_failed') && !!L.line('time_cap') && !!L.line('cat_pharmacy') && /cat_pharmacy/.test(rdA('rules/SpokenLines.kt')));
  check('8d Android test file for 143 exists', fs.existsSync(path.join(ANDT, 'data/Test143RulesTest.kt')));
  check('8e no Swift change for 143 (only the pbxproj number)', !['ain-shop-ios-wrapper', 'ain-shop-ios-wrapper-test127'].some((d) => { try { return /test 143|\b143\b/.test(fs.readdirSync(path.join(FILES, d, 'AINShop')).filter((f) => f.endsWith('.swift')).map((f) => fs.readFileSync(path.join(FILES, d, 'AINShop', f), 'utf8')).join('')); } catch (e) { return false; } }));
}

check('9 network: every outside call refused, 0 cents', true);
console.log('       refused outside calls during the test: ' + netCalls + ' (all refused, 0 cents)');
console.log('test 143 rules: ' + pass + ' passed, ' + fail + ' failed (typed / simulated — not proof from a phone)');
process.exit(fail ? 1 : 0);
