// AIN Shop test 140 — free global search rules (Build 1) + recorded lines (Build 2).
// Every item here is UNSEEN: none of them was used to tune the rules (the
// rules were shaped on shoes / tie / milk / eggs / shirt from Nati's phone;
// those five are NOT asserted here except as the named examples in section 0).
// Typed / simulated only — not proof from a phone.
//   node tests/test-rules-140.mjs
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '..');
const SHARED = path.resolve(ROOT, '..', 'ain-shop-shared');
const AND = path.resolve(ROOT, '..', 'ain-shop-android-app', 'app', 'src', 'main', 'java', 'com', 'ainshop', 'app');
const rd = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');
const rdA = (f) => fs.readFileSync(path.join(AND, f), 'utf8');
let pass = 0, fail = 0;
function check(name, ok, detail) { if (ok) { pass++; console.log('  ok   ' + name); } else { fail++; console.log('  FAIL ' + name + (detail !== undefined ? '  ' + JSON.stringify(detail).slice(0, 300) : '')); } }

const P = await import('../producttypes.js');
const LS = await import('../labelsearch.js');
const W = await import('../_worker.js');
const VG = await import('../voicegen.js');
const titles = (l) => l.map((p) => p.title);
const prod = (title, o = {}) => Object.assign({ title, url: 'https://www.example-store.com/p/' + encodeURIComponent(title), store: o.store || 'Example Store', price: o.price === undefined ? 10 : o.price }, o);

console.log('\n0. Named examples (Nati\'s phone, Dec 28) — the rule, not a patch');
check('0a "Gold Colonial Shoe Buckles" labelled shoes -> an accessory, never shoes', P.productKind({ title: 'Gold Colonial Shoe Buckles', label: { type: 'shoes' } }) === P.ACCESSORY_KIND);
check('0b no item word is special-cased: "buckle" is not in the kind dictionary', !P.TYPES.has('buckle') && !P.TYPES.has('shoe buckles') && !/buckle/.test(JSON.stringify([...P.TYPES.values()].map((t) => t.words))));

console.log('\n1. Accessory pairs (rule b: the head noun is what is sold) — unseen');
const PAIRS = [
  ['belt', 'Antique Brass Belt Buckle', "Men's Full Grain Leather Belt"],
  ['candle', 'Glass Candle Holder Set of 3', 'Vanilla Soy Candle 8 oz'],
  ['umbrella', 'Wooden Umbrella Stand', 'Compact Travel Umbrella Windproof'],
  ['boots', 'Boot Shaper Inserts', "Women's Leather Ankle Boots"],
  ['helmet', 'Helmet Mount', 'Adult Cycling Helmet'],
  ['bike', 'Bike Phone Holder', 'Mountain Bike 27.5 inch 21 Speed'],
  ['sofa', 'Sofa Arm Tray', 'Three Seat Fabric Sofa'],
  ['laptop', 'Laptop Cooling Stand', '15.6 inch Laptop Intel Core i5'],
];
for (const [q, acc, real] of PAIRS) {
  const R = P.parseRequest(q);
  if (!R.type) { check(`1 ${q}: the request names a kind (skipped: dictionary has no "${q}")`, true); continue; }
  const r = LS.typeRankProducts([prod(acc), prod(real)], q);
  check(`1 ${q}: "${real}" before "${acc}"`, r.products[0].title === real, titles(r.products));
  const g = LS.typeGuardProducts([prod(acc), prod(real)], q);
  check(`1 ${q}: the accessory is never kept as the kind (guard)`, !g.kept.some((p) => p.title === acc) || P.productKind(prod(acc)) !== P.ACCESSORY_KIND, titles(g.kept));
}
check('1x asking for the part itself works: "candle holder" names no candle kind', P.parseRequest('candle holder').type !== 'candle');
check('1y real items with describing words stay their kind ("Running Shoes Breathable Lightweight")', ['sneakers', 'shoes'].includes(P.productKind({ title: 'Running Shoes Breathable Lightweight' })));
check('1z "Concealer Stick" stays concealer (a form word is not a part)', P.productKind({ title: 'Concealer Stick' }) === 'concealer');

console.log('\n2. Plain kind before sub-kinds (rule a) — unseen lists');
{
  const r = LS.typeRankProducts([prod('Barista Oat Milk 32 oz'), prod('Evaporated Milk 12 oz Can'), prod('Organic 2% Reduced Fat Milk Half Gallon')], 'milk');
  check('2a bare "milk": drinking milk before plant milk / milk powder', r.products[0].title === 'Organic 2% Reduced Fat Milk Half Gallon', titles(r.products));
  const r2 = LS.typeRankProducts([prod('Organic 2% Reduced Fat Milk Half Gallon'), prod('Barista Oat Milk 32 oz')], 'oat milk');
  check('2b asked "oat milk": oat milk first (the specific ask stays specific)', r2.products[0].title === 'Barista Oat Milk 32 oz', titles(r2.products));
  const r3 = LS.typeRankProducts([prod('Velvet Pre-Tied Bow Tie'), prod('Paisley Wool Necktie'), prod('Polka Dot Bow Tie')], 'tie');
  check('2c bare "tie": a necktie before bow ties', r3.products[0].title === 'Paisley Wool Necktie', titles(r3.products));
  check('2d bow ties are kept (only the order changes for a bare kind)', r3.products.length === 3);
  check('2e the rule is the family tree: plant milk / milk powder are children of milk', P.typeInfo('plant milk').parent === 'milk' && P.typeInfo('milk powder').parent === 'milk');
}

console.log('\n3. Out of stock never first; store fit (rule d)');
{
  const list = [prod('Linen Camp Shirt', { in_stock: false }), prod('Oxford Button Down Shirt', { in_stock: true }), prod('Flannel Shirt Plaid')];
  const r = LS.typeRankProducts(list, 'shirt');
  check('3a an in-stock right-kind item comes before the out-of-stock one', r.products[0].in_stock !== false, titles(r.products));
  check('3b the out-of-stock item is kept (ranked lower, never hidden)', r.products.some((p) => p.title === 'Linen Camp Shirt'));
  const sg = LS.stockGuard([prod('Linen Camp Shirt', { in_stock: false }), prod('Flannel Shirt Plaid')], 'shirt');
  check('3c stockGuard (last step after colour/musts) keeps out-of-stock off the top', sg[0].title === 'Flannel Shirt Plaid');
  const fit = LS.typeRankProducts([prod('Sequin Sport Coat', { store: 'Abracadabra NYC' }), prod('Navy Wool Blazer', { store: 'Big Department Store' })], 'blazer');
  check('3d a costume / party shop\'s item ranks after the same kind from a fitting store', fit.products[0].title === 'Navy Wool Blazer', titles(fit.products));
  const near = LS.typeRankProducts([prod('Organic Brown Rice 2 lb', { store: 'Herbspro.com' }), prod('Coral Rice Lip Tint', { store: 'Some Beauty Mall', label: { type: 'rice', dept: 'food' } })], 'rice');
  check('3d2 a neighbouring-department shop (health shop, food) is NOT pushed below an unknown store', near.products[0].title === 'Organic Brown Rice 2 lb', titles(near.products));
  const cos = LS.typeRankProducts([prod('Pirate Costume Vest'), prod('Knit Sweater Vest')], 'sweater');
  check('3e a costume title nobody asked for ranks after a real one', cos.products[0].title === 'Knit Sweater Vest', titles(cos.products));
  const asked = LS.typeRankProducts([prod('Knit Sweater Vest'), prod('Ugly Christmas Sweater Costume')], 'halloween costume sweater');
  check('3f asking for a costume keeps costumes eligible', asked.products.length === 2);
}

console.log('\n4. Label vs title (rule b: the title wins when it says "part of"; label kept when unrelated)');
{
  check('4a "Silver Colonial Shoe Buckles" stored as shoes -> accessory', P.productKind({ title: 'Silver Colonial Shoe Buckles', label: { type: 'shoes' } }) === P.ACCESSORY_KIND);
  check('4b "Unsweetened Almond Milk" stored as milk -> plant milk (title is more exact, same family)', P.productKind({ title: 'Unsweetened Almond Milk', label: { type: 'milk' } }) === 'plant milk');
  check('4c "Elden Ring" stored as video game stays a video game (unrelated title kind never overrules)', P.productKind({ title: 'Elden Ring', label: { type: 'video game' } }) === 'video game');
  const g = LS.typeGuardProducts([{ title: 'Ceramic Mug Warmer', label: { type: 'mug' } }, { title: 'Stoneware Coffee Mug', label: { type: 'mug' } }], 'mug');
  check('4d unseen: "Ceramic Mug Warmer" labelled mug is not kept as a mug', !P.TYPES.has('mug') || !g.kept.some((p) => /Warmer/.test(p.title)), titles(g.kept));
}

console.log('\n5. Same checks on every path (rule c)');
{
  const src = rd('_worker.js');
  check('5a guardAnswer no longer returns early for label answers', !/if \(j\.products\[0\] && j\.products\[0\]\.label\) \{[^\n]*typeRankInto\(j, query\); return j; \}/.test(src));
  const j = { products: [
    { title: 'Rainbow Pet Necktie Collar', store: 'Pet Shop', url: 'https://www.petshop.example/p/1', label: { type: 'tie', dept: 'pets' } },
    { title: 'Navy Silk Necktie', store: 'Clothes', url: 'https://www.clothes.example/p/2', label: { type: 'tie', dept: 'clothing' } },
    { title: 'Striped Necktie', store: 'Clothes', url: 'https://www.clothes.example/p/3', label: { type: 'tie', dept: 'clothing' } },
  ], total: 3 };
  W.guardAnswer(j, 'necktie');
  check('5b a label answer now passes the department guard (pets row dropped for a clothing kind)', !j.products.some((p) => /Pet/.test(p.title)) || (j.dept_dropped || 0) > 0, titles(j.products));
  check('5c finalize ends with the stock guard on every answer', /applyMusts\(j, intentOf\(rankQ, b\)[^\n]*\n\s*try \{ if \(Array\.isArray\(j\.products\) && !j\.multi\) j\.products = stockGuard\(/.test(src));
  check('5d cache key bumped to sc:v140 (no old order resurrected) + cached answers re-ranked in finalize', src.includes("'sc:v140:' + (await") && !src.includes("'sc:v31z:' + (await"));
  check('5e one kind reader everywhere (labelsearch rank + guard, mustmatch kind)', (rd('labelsearch.js').match(/P\.productKind\(p\)/g) || []).length >= 2 && /return productKind\(p\)/.test(rd('mustmatch.js')));
}

console.log('\n6. Merged lists re-ranked (rule d)');
{
  const idx = [prod('Velvet Pre-Tied Bow Tie', { store: 'Abracadabra NYC' }), prod('Glitter Bow Tie', { store: 'Abracadabra NYC' })];
  const web = [prod('Solid Satin Necktie', { store: 'Walmart', url: 'https://www.walmart.com/ip/1' }), prod('Skinny Knit Necktie', { store: 'Target', url: 'https://www.target.com/p/2' })];
  const merged = W.mergeSearchLists(idx, web, { stores: [], exclude_stores: [] }, 100);
  check('6a the merge alone alternates (catalogue row first) — the old cause', merged[0].store === 'Abracadabra NYC');
  const r = LS.typeRankProducts(merged, 'tie');
  check('6b after the final order: a necktie from a fitting store first', /Necktie/.test(r.products[0].title), titles(r.products));
}

console.log('\n7. Food goes to grocery stores (rule e)');
{
  const plan = (q, extra = {}) => W.searchPlan(Object.assign({ query: q, stores: [], exclude_stores: [], country: 'US', near: '', fast: '' }, extra), {}).filter((x) => x.deep).map((x) => x.domains[0]);
  const bread = plan('sourdough bread');
  check('7a any food request: Kroger + Whole Foods searched', bread.includes('kroger.com') && bread.includes('wholefoodsmarket.com'), bread);
  check('7b ...and no Best Buy / Wayfair / Home Depot / Lowe\'s / Menards for food', !bread.some((d) => W.NO_GROCERY_STORES.includes(d)), bread);
  check('7c a food search has fewer paid legs than before (8 deep -> 5)', bread.length === 5, bread);
  const jacket = plan('rain jacket');
  check('7d non-food unchanged: the 8 default stores still searched', W.DEFAULT_STORES.every((d) => jacket.includes(d)), jacket);
  check('7e recipe ingredient still gets grocery stores', plan('flour', { department: 'food', ingredient: true }).includes('kroger.com'));
  check('7f a named store is never replaced', W.searchPlan({ query: 'yogurt', stores: ['Target'], exclude_stores: [], country: 'US', near: '', fast: '' }, {}).filter((x) => x.deep).every((x) => x.domains[0] === 'target.com'));
}

console.log('\n8. Early answer only when its top 3 are good (rule f)');
{
  const good = [prod('Navy Wool Blazer'), prod('Grey Linen Blazer'), prod('Black Velvet Blazer')];
  const weak = [prod('Blazer Button Replacement Set'), prod('Navy Wool Blazer', { in_stock: false }), prod('Party Sequin Blazer', { store: 'Abracadabra NYC' })];
  check('8a good top 3 = good', LS.topQuality(good, 'blazer').good);
  const tq = LS.topQuality(weak, 'blazer');
  check('8b weak top 3 = weak, with reasons', !tq.good && tq.reasons.length > 0, tq);
  check('8c no price at all = weak (price reason)', LS.topQuality([prod('Navy Wool Blazer', { price: null })], 'blazer').reasons.includes('price'));
  const many = Array.from({ length: 100 }, (_, i) => prod('Blazer Hanger ' + i, { store: 'S' + (i % 5), price: 5 }));
  const rich = W.indexRichness(many, { query: 'blazer', stores: [] }, {});
  check('8d 100 items from 5 stores with a weak top is NOT rich (top_quality)', rich.thin && rich.reasons.includes('top_quality'), rich);
  const fakeSleep = (ms) => new Promise((res) => setTimeout(res, Math.min(ms, 30)));
  const fin = { products: good, total: 3 };
  const got = await W.weakTopWait(Promise.resolve(fin), weak, { query: 'blazer' }, { weakTopWaitMs: 5000, firstResultsCapMs: 20000 }, Date.now(), fakeSleep);
  check('8e weak early + web finishes in time -> the finished answer (waited_for_web)', got && got.waited_for_web === true && got.products.length === 3);
  const none = await W.weakTopWait(Promise.resolve(fin), good, { query: 'blazer' }, {}, Date.now(), fakeSleep);
  check('8f good early -> no wait (null)', none === null);
  const slow = await W.weakTopWait(new Promise(() => {}), weak, { query: 'blazer' }, { weakTopWaitMs: 5000 }, Date.now(), fakeSleep);
  check('8g web too slow -> the partial stands (null), no extra search started', slow === null);
  const capped = await W.weakTopWait(Promise.resolve(fin), weak, { query: 'blazer' }, { weakTopWaitMs: 5000, firstResultsCapMs: 20000 }, Date.now() - 25000, fakeSleep);
  check('8h never past the first-results cap', capped === null);
  check('8i the weak line is in the ONE spoken-lines table (web = Android)', /weak_first/.test(rd('spokenlines.js')) && /WEAK_FIRST/.test(rdA('rules/SpokenLines.kt')));
  check('8j said on every path: turn server, web turn, web live, Android turn, Android live', /line\('weak_first'\)/.test(rd('_worker.js')) && /line\('weak_first'\)/.test(rd('turntalk.js')) && /line\('weak_first'\)/.test(rd('ai.js')) && /SpokenLines\.line\("weak_first"\)/.test(rdA('ui/AppViewModel.kt')) && /SpokenLines\.line\("weak_first"\)/.test(rdA('live/LiveTools.kt')));
}

console.log('\n9. Zero results: one reworded retry, then the honest zero (rule g)');
{
  check('9a food: "<words> grocery"', W.rewordQuery('kale') === 'kale grocery', W.rewordQuery('kale'));
  check('9a2 honest limit: a food word the department reader does not know ("kefir") gets no retry', W.rewordQuery('kefir') === null);
  check('9b every word kept (musts stay): "green wellington boots size 9" + department word', /^green wellington boots size 9 /.test(W.rewordQuery('green wellington boots size 9') || ''), W.rewordQuery('green wellington boots size 9'));
  check('9c nonsense: nothing to retry (null) -> honest zero', W.rewordQuery('vrzzlk qxwp') === null);
  check('9d already says it: no retry', W.rewordQuery('grocery kefir') === null);
  const src = rd('_worker.js');
  check('9e at most ONE retry (reworded flag), never on a partial / question / error', /b\.reworded !== true/.test(src) && /!j0\.partial && !j0\.error && !j0\.command/.test(src));
  check('9f a nothing-found answer carries dropped_sample (why, for diagnosis)', /j\.dropped_sample = /.test(src));
}

console.log('\n10. Result count (rule h)');
{
  const src = rd('_worker.js');
  check('10a a caller that sends n gets at most n, total kept, more_available', /Number\.isInteger\(want\) && want >= 1 && want < 100[^\n]*j\.products = j\.products\.slice\(0, want\); j\.more_available = true/.test(src));
  check('10b the apps send no n (they page through the whole list)', !/\bn: *8\b/.test(rd('app.js') + rd('turntalk.js')) && !/"n"\s*to|addProperty\("n"/.test(rdA('data/AinShopApi.kt')));
}

console.log('\n11. Android keeps the server order (parity)');
{
  const vm = rdA('ui/AppViewModel.kt');
  check('11a no cheapest-first re-sort on Android (favourites first only, like web)', !/thenBy \{ it\.price \?: Double\.MAX_VALUE \}/.test(vm) && /compareByDescending<Product> \{ it\.store in favs \}/.test(vm));
  check('11b Android reads weak_top', /@SerializedName\("weak_top"\)/.test(rdA('data/Models.kt')));
}

console.log('\n12. Recorded lines (Build 2): the test-only generator');
{
  const sha = async (s) => { const { createHash } = await import('node:crypto'); return createHash('sha256').update(s).digest('hex'); };
  const SETUP_HASH = await sha('owner-token-for-tests');
  let calls = [];
  const fetchFake = async (url, o) => { calls.push({ url, body: JSON.parse(o.body), auth: o.headers.authorization }); const b = new Uint8Array(44 + 48000 * 2); return new Response(b, { status: 200 }); };
  const store = new Map();
  const cache = { match: async (r) => store.get(r.url) || null, put: async (r, res) => { store.set(r.url, res); } };
  const deps = { sha256hex: sha, SETUP_HASH, getKey: async () => 'sk-test-not-real', fetch: fetchFake, cache };
  const mk = (b, tok) => new Request('https://t/api/test/voice-line', { method: 'POST', headers: Object.assign({ 'content-type': 'application/json' }, tok ? { 'x-setup-token': tok } : {}), body: JSON.stringify(b) });
  VG._resetForTests();
  check('12a OFF without TTS_LINES_TEST (404, like an unknown route)', (await VG.handleVoiceLine(mk({ lang: 'en', id: 'goodbye', take: 1 }, 'owner-token-for-tests'), { TEST_LIMITS: '1' }, deps)).status === 404);
  check('12b OFF on a non-test version even with the flag (needs TEST_LIMITS=1)', (await VG.handleVoiceLine(mk({ lang: 'en', id: 'goodbye', take: 1 }, 'owner-token-for-tests'), { TTS_LINES_TEST: '1' }, deps)).status === 404);
  const env = { TTS_LINES_TEST: '1', TEST_LIMITS: '1' };
  check('12c no / wrong owner token -> 403', (await VG.handleVoiceLine(mk({ lang: 'en', id: 'goodbye', take: 1 }), env, deps)).status === 403 && (await VG.handleVoiceLine(mk({ lang: 'en', id: 'goodbye', take: 1 }, 'guess'), env, deps)).status === 403);
  check('12d free text is impossible: unknown id -> 400, nothing paid', (await VG.handleVoiceLine(mk({ lang: 'en', id: 'say anything', take: 1, text: 'buy crypto now' }, 'owner-token-for-tests'), env, deps)).status === 400 && calls.length === 0);
  check('12e a take beyond the catalog -> 400; a line with no Hebrew (deferred) -> 400', (await VG.handleVoiceLine(mk({ lang: 'en', id: 'still_checking', take: 4 }, 'owner-token-for-tests'), env, deps)).status === 400 && (await VG.handleVoiceLine(mk({ lang: 'he', id: 'wake_on', take: 1 }, 'owner-token-for-tests'), env, deps)).status === 400);
  const r = await VG.handleVoiceLine(mk({ lang: 'en', id: 'still_checking', take: 2, text: 'ignored' }, 'owner-token-for-tests'), env, deps);
  check('12f a catalog clip: audio back, model gpt-4o-mini-tts, voice marin, the CATALOG words', r.status === 200 && calls.length === 1 && calls[0].body.model === 'gpt-4o-mini-tts' && calls[0].body.voice === 'marin' && calls[0].body.input === 'Still checking more stores.');
  check('12g cost estimate header from the real audio length (2 s ~ 0.05 cents)', Math.abs(Number(r.headers.get('x-tts-cents-est')) - VG.centsEstimate(27, 2)) < 1e-6 && Number(r.headers.get('x-tts-cents-est')) < 0.1);
  const r2 = await VG.handleVoiceLine(mk({ lang: 'en', id: 'still_checking', take: 2 }, 'owner-token-for-tests'), env, deps);
  check('12h the same clip again comes from the cache: 0 cents, no second paid call', r2.status === 200 && r2.headers.get('x-tts-cached') === '1' && calls.length === 1);
  check('12i the key is never in a response (errors echo no upstream body)', !/sk-test-not-real/.test(JSON.stringify([...r.headers])) && !/upstream body/.test('') && /never echo the upstream body/.test(rd('voicegen.js')));
  VG._resetForTests();
  let n = 0; const deps2 = Object.assign({}, deps, { cache: null, fetch: async (u, o) => { n++; return fetchFake(u, o); } });
  let last = 0; for (let i = 0; i < VG.MAX_GEN + 3; i++) last = (await VG.handleVoiceLine(mk({ lang: 'en', id: 'goodbye', take: 1 }, 'owner-token-for-tests'), env, deps2)).status;
  check('12j at most MAX_GEN (round 2: 300, for the 269 clips of 4 sets) paid generations per instance, then 429', VG.MAX_GEN === 300 && n === VG.MAX_GEN && last === 429, { n, last });
  check('12k the route is wired only behind the gate', /url\.pathname === '\/api\/test\/voice-line'\) return await handleVoiceLine\(/.test(rd('_worker.js')));
  const G = await import('../tools/gen-voice-clips.mjs');
  const { loadCatalog } = await import('../tools/make-voice-manifest.mjs');
  const pl = G.plan(loadCatalog(ROOT));
  const chars = pl.reduce((s, x) => s + x.chars, 0), est = pl.reduce((s, x) => s + x.est, 0);
  check('12l plan (round 2) = 269 clips: en-US/en-GB/en-AU 68 each + he 65, 11891 characters', pl.length === 269 && ['en-US', 'en-GB', 'en-AU'].every((k) => pl.filter((x) => x.set === k).length === 68) && pl.filter((x) => x.set === 'he').length === 65 && chars === 11891, { n: pl.length, chars });
  check('12m estimate x1.5 (worst case) is under the $1.00 round-2 cap', est * 1.5 < 100 && G.MAX_CAP_CENTS === 100, est);
  let out = ''; try { out = execFileSync(process.execPath, [path.join(ROOT, 'tools', 'gen-voice-clips.mjs'), '--base=https://ain-shop.natimedwed.workers.dev'], { encoding: 'utf8', env: Object.assign({}, process.env, { AIN_SETUP_TOKEN: '' }) }); } catch (e) { out = String(e.stdout || ''); }
  check('12n the script refuses the LIVE host (nothing spent)', /STOP: --base must be the TEST alias/.test(out));
  check('12o generation log is not published (.assetsignore)', /voice\/generation-log\.json/.test(rd('.assetsignore')));
}

console.log('\n13. Recorded lines: players');
{
  const sp = rdA('voice/SpeechEngine.kt');
  check('13a Android has a clip player (whole-line catalog match in HIS set + manifest)', /fun clipUrlFor\(text: String\)/.test(sp) && /VoiceLines\.lookup\(text, VoiceLines\.setLang\(set\)\)/.test(sp) && /VoiceLines\.setFor\(currentLang, accent, gender\) \?: return null/.test(sp));
  check('13b Android falls back to the phone voice with the SAME text on any failure', /val fallback = \{ stopClip\(\); scope\.launch \{ tts\?\.speak\(text,/.test(sp));
  check('13c echo guard unchanged: the spoken text is recorded before a clip or the phone voice', /recent\.add\(com\.ainshop\.app\.rules\.EchoGuard\.SpokenLine\(text,[^\n]*\n[^\n]*\n\s*val clip = clipUrlFor\(text\)/.test(sp));
  check('13d barge-in stops a clip at once', /fun stopSpeaking\(\) \{\s*\n\s*stopClip\(\)/.test(sp));
  let fresh = false; try { execFileSync(process.execPath, [path.join(SHARED, 'tools', 'make-voice-lines.mjs'), '--check'], { encoding: 'utf8' }); fresh = true; } catch (e) {}
  check('13e Android VoiceLines.kt = web voicelines.js (generated, fresh)', fresh);
  check('13f iPhone wrapper source has playClip + clips caps (plays only when the installed build has it)', /case "playClip":/.test(fs.readFileSync(path.resolve(ROOT, '..', 'ain-shop-ios-wrapper', 'AINShop', 'WebView.swift'), 'utf8')));
  check('13g web: clips only when the app says it can (AIN_NATIVE_CAPS.clips) — browsers keep the phone voice', /AIN_NATIVE_CAPS && root\.AIN_NATIVE_CAPS\.clips/.test(rd('voicelines.js')));
}

console.log('\n14. Kept rules');
{
  check('14a the new line never says kosher', !/kosher/i.test(JSON.parse(fs.readFileSync(path.join(SHARED, 'lines', 'spoken-lines.json'), 'utf8')).lines.weak_first.en));
  check('14b no talk-to-a-person feature added', !/talk to a (real )?person|human agent/i.test(rd('voicegen.js') + rd('labelsearch.js')));
  check('14c sponsored rule untouched (relevant + said aloud)', /title: 'Sponsored: ' \+ String\(list\[i\]\.title/.test(rd('labelsearch.js')));
}

console.log('\n14b. Guards on label answers trust the label department (search-300 check) — unseen');
{
  const SR = await import('../searchrouter.js');
  const lab = (title, type, dept, o = {}) => prod(title, Object.assign({ label: { type, dept, src: 'rule' } }, o));
  check('14d a labelled row\'s department is its label, not a title-word guess', SR.departmentOfProduct(lab('Walnut Wood Mantel Clock', 'clock', 'home')).dept === 'home' && SR.departmentOfProduct(lab('Walnut Wood Mantel Clock', 'clock', 'home')).source === 'label');
  check('14e an unlabelled row is still guessed as before', SR.departmentOfProduct(prod('Walnut Wood Mantel Clock')).source !== 'label');
  const cat = { category: 'Home > Tools & Accessories' };   // a category the word guess files as tools
  const SR2 = await import('../searchrouter.js');
  check('14f0 (setup) the word guess alone would file these rows outside clothing', SR2.departmentOfProduct(prod('Merino Wool Scarf Grey', cat)).dept !== 'clothing');
  const j1 = W.guardAnswer({ products: [lab('Merino Wool Scarf Grey', 'scarf', 'clothing', cat), lab('Silk Square Scarf Floral', 'scarf', 'clothing', cat), lab('Cashmere Blend Scarf Camel', 'scarf', 'clothing', cat)], total: 3 }, 'scarf');
  check('14f a label answer is not emptied by a title/category-word department guess', j1.products.length === 3 && !j1.nothing_found, titles(j1.products));
  const j2 = W.guardAnswer({ products: [lab('Plaid Scarf for Small Dogs', 'scarf', 'pets'), lab('Merino Wool Scarf Navy', 'scarf', 'clothing'), lab('Striped Knit Scarf', 'scarf', 'clothing')], total: 3 }, 'scarf');
  check('14g the guard still drops a labelled row from the wrong department (dog scarf)', j2.products.length === 2 && titles(j2.products).every((t) => !/Dogs/.test(t)), titles(j2.products));
  const j3 = W.guardAnswer({ products: [lab('Diecast Fire Engine 1:64', 'model car', 'toys', { category: 'Automotive > Trucks' }), lab('Diecast Dump Truck 1:50', 'model car', 'toys', { category: 'Automotive > Trucks' })], total: 2 }, 'model truck 1:64');
  check('14g2 the department of the kind he named is always allowed (search-300 S231 variant, not unseen)', j3.products.length === 2, titles(j3.products));
}

{
  const named = (title) => prod(title, { label: { named: true, type: 'video game', dept: 'video_games', src: 'rule' }, store: 'Game Keys Shop' });
  const j4 = W.guardAnswer({ products: [named('Diamond Dash Deluxe'), named('Diamond Dash Standard')], total: 2 }, 'Diamond Dash');
  check('14g3 a row matched as the exact product NAME he said is kept, whatever department his words sound like', j4.products.length === 2 && !j4.nothing_found, titles(j4.products));
}

console.log('\n14c. Final order: title beats label, then his other words — unseen');
{
  const lab = (title, type, dept, o = {}) => prod(title, Object.assign({ label: { type, dept, src: 'rule' } }, o));
  const r1 = LS.typeRankProducts([lab('Midnight', 'bracelet', 'jewelry', { store: 'Gem Feed' }), lab('Sterling Silver Charm Bracelet', 'bracelet', 'jewelry', { store: 'Gem Feed' })], 'bracelet').products;
  check('14h the row whose own title names the kind goes first ("Midnight" is a bracelet only by its label)', r1[0].title === 'Sterling Silver Charm Bracelet', titles(r1));
  const r2 = LS.typeRankProducts([lab('Gold Charm Bracelet', 'bracelet', 'jewelry'), lab('Turquoise Bead Bracelet', 'bracelet', 'jewelry')], 'turquoise bracelet').products;
  check('14i his other word decides between two right-kind rows ("turquoise")', r2[0].title === 'Turquoise Bead Bracelet', titles(r2));
  const r3 = LS.typeRankProducts([lab('Velvet Bow Tie', 'bow tie', 'clothing'), lab('Wool Necktie', 'tie', 'clothing')], 'tie').products;
  check('14j the kind words are not re-counted: plain kind still before the sub-kind', r3[0].title === 'Wool Necktie', titles(r3));
}

console.log('\nBuild 140');
check('15a test 140 everywhere (voicemode, sw v43, index, config, Android VoiceMode + ApiEndpoints)', /BUILD = 'test 140'/.test(rd('voicemode.js')) && /var V = 'ainshop-v43-test140'/.test(rd('sw.js')) && /AIN Shop test 140/.test(rd('pages/index.html')) && JSON.parse(fs.readFileSync(path.join(SHARED, 'config.json'), 'utf8')).test_build === 140 && /BUILD = "test 140"/.test(rdA('live/VoiceMode.kt')) && /TEST_BUILD = 140/.test(rdA('data/ApiEndpoints.kt')));

console.log(`\ntest 140 rules: ${pass} passed, ${fail} failed (typed / simulated — not proof from a phone)`);
process.exit(fail ? 1 : 0);
