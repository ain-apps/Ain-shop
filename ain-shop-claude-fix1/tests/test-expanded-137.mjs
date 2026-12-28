// AIN Shop — test 137 ROUND 2 (Nati, Dec 27 2026: "build everything discussed, recipes included").
// One check per promise, items 1-9. Typed / simulated words and offline catalog rows do NOT prove the
// phone's own hearing or a live store answer — only a real phone test does.
//   node tests/test-expanded-137.mjs
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import * as SR from '../searchrouter.js';
import * as PT from '../producttypes.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SHARED = path.resolve(ROOT, '..', 'ain-shop-shared');
const AND = path.resolve(ROOT, '..', 'ain-shop-android-app', 'app', 'src', 'main', 'java', 'com', 'ainshop', 'app');
const rd = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');
const rdA = (f) => fs.readFileSync(path.join(AND, f), 'utf8');
let pass = 0, fail = 0;
function check(name, cond, info) {
  if (cond) { pass++; console.log('  ok   ' + name); }
  else { fail++; console.log('  FAIL ' + name + (info !== undefined ? '  -> ' + JSON.stringify(info) : '')); }
}
const T = (titles) => titles.map((t) => ({ title: t, price: 10, url: 'https://shop.example/' + encodeURIComponent(t) }));
const ai = rd('ai.js'), worker = rd('_worker.js');

console.log('\n1. Recipes = ingredients, never refused');
{
  check('1a scope rule: a dish to make IS shopping (ai.js + worker)', /IS shopping — never refuse it/.test(ai) && /IS shopping — never refuse it/.test(worker));
  check('1b old "recipes or cooking advice" refusal is gone', !/recipes or cooking advice/.test(ai) && !/recipes or cooking advice/.test(worker));
  check('1c search_products has a recipe param; ONE call for all ingredients', /recipe: \{ type: 'string'/.test(ai) && /ONE search_products call/.test(ai));
  const r = SR.recipeRouteFrom('banana cake', ['bananas', 'flour', 'eggs', 'butter', 'sugar', 'baking soda', 'cake pan']);
  check('1d recipe route: every ingredient its own search (parallel), food dept, a pan stays kitchen', r && r.items.length === 7 && r.items[0].department === 'food' && r.items[6].department !== 'food', r && r.items);
  check('1e ingredient list is said first', /For banana cake you need .*bananas.*flour/.test(SR.recipeIntro(r)), SR.recipeIntro(r));
  const g = SR.ingredientGuard(T(['Tooth Gel Strawberry Banana', 'Fresh Bananas 3 lb', 'After Sun Milk Lotion', 'Organic Bananas Bunch']), 'bananas');
  check('1f non-cooking junk dropped for an ingredient (tooth gel, after-sun)', g.kept.length === 2 && g.dropped.length === 2, g);
  const m = SR.ingredientGuard(T(['After Sun Milk', 'Whole Milk Gallon', 'Oat Milk Soap Bar']), 'milk');
  check('1g milk: only the milk you cook with', m.kept.length === 1 && /Whole Milk/.test(m.kept[0].title), m);
  check('1h grocery stores join a thin ingredient search (whole-web fallback)', /GROCERY_STORES/.test(worker) && /q\.ingredient/.test(worker));
  check('1i app sends the dish name with the search', /body\.recipe = args\.recipe/.test(rd('app.js')));
}

console.log('\n2. Open request / gift: junk floor never skipped, stale card cleared');
{
  check('2a "gift for wife" is an open request', SR.isOpenRequest('gift for wife'));
  const o = SR.openFloor(T(['S.O.N.A.R. Steam Key Global', 'Roblox Gift Card 800 Robux', 'Torras $500 Gift Card']), 'gift for wife');
  check('2b digital game codes (S.O.N.A.R.-type) dropped', !o.kept.some((p) => /S\.O\.N\.A\.R|Robux/.test(p.title)), o);
  const og = SR.openFloor(T(['Steam Gift Card 50 USD']), 'gift for a gamer');
  check('2c ... unless gaming was asked', og.kept.length === 1);
  check('2d relevanceFloor skip path still runs openFloor', /return openFloor\(list, query\)/.test(rd('searchrouter.js')));
  const app = rd('app.js');
  check('2e new search clears the old card (pendingQ + render before the answer)', /S\.pendingQ/.test(app) && /searching-now/.test(app));
}

console.log('\n3. Exact colour (white != colorful), colorful = colour words');
{
  const w = PT.colorGate(T(['Red & White Hawaiian Shirt', 'Men White Oxford Shirt', 'White Cotton Tee Shirt', 'Plain White Dress Shirt', 'Floral Print Shirt']), 'white shirt');
  check('3a white shirt: white shirts first, prints/other colours dropped', /White/.test(w.products[0].title) && !w.products.some((p) => /Floral/.test(p.title)) && w.products[w.products.length - 1].title !== 'Men White Oxford Shirt', w.products.map((p) => p.title));
  check('3b "Red & White" is only near white (never ahead of plain white)', w.products.findIndex((p) => /Red & White/.test(p.title)) > w.products.findIndex((p) => /Oxford/.test(p.title)));
  check('3c "colorful" reads as a colour (multicolor), not a title word', PT.colorsOf('colorful shirt').includes('multicolor'));
  const c = PT.colorGate(T(['Tie Dye Rainbow Shirt', 'Hawaiian Floral Shirt', 'Multicolor Stripe Shirt', 'Plain White Shirt']), 'colorful shirt');
  check('3d colorful shirt: plain solid white dropped', !c.products.some((p) => /Plain White/.test(p.title)), c.products.map((p) => p.title));
  const pr = PT.parseRequest('white shirt');
  check('3e shirt type general: t-shirt / polo count as shirts (type_also)', (pr.type_also || []).includes('t-shirt'), pr.type_also);
}

console.log('\n4. Static never cuts her off; iPhone noise filter stays off');
{
  const c = { console }; c.window = c; c.globalThis = c; vm.createContext(c); vm.runInContext(rd('bargein.js'), c);
  const B = c.BAIN_BARGEIN || c.BAIN_BARGE || Object.values(c).find((v) => v && typeof v.onSpeechStart === 'function');
  const s1 = B.onSpeechStart({ herSpeaking: true, duplex: 'full' }), s2 = B.onSpeechStart({ herSpeaking: true, duplex: 'guarded', msSinceHerStart: 5000 });
  check('4a a sound alone (headphones or speaker) never cuts her', s1.action === 'wait' && s2.action === 'wait', [s1, s2]);
  check('4b server VAD never interrupts her (interrupt_response false, web + Android)', !/interrupt_response: ir\b/.test(ai) && /interrupt_response: false/.test(ai) && /"interrupt_response":\s*false/.test(fs.readFileSync(path.resolve(AND, '..', '..', '..', '..', 'assets', 'live', 'realtime-config.json'), 'utf8')) && !/"interrupt_response":\s*true/.test(fs.readFileSync(path.resolve(AND, '..', '..', '..', '..', 'assets', 'live', 'realtime-config.json'), 'utf8')));
  check('4c iPhone noise filter not re-enabled (no new near_field on the iPhone path)', !/noise_reduction:\s*\{\s*type:\s*'near_field'\s*\}\s*\/\/\s*test 137/.test(ai));
}

console.log('\n5. Limits: test 180, live 60, truthful words, $25 cap unchanged');
{
  const W = await import('../_worker.js');
  const live = await W.limits({}), test = await W.limits({ TEST_LIMITS: '1' });
  check('5a live per-address limit unchanged (60)', live.ipSearchesDay === 60, live.ipSearchesDay);
  check('5b test build per-address limit 180', test.ipSearchesDay === 180 && test.testLimits === true, test.ipSearchesDay);
  check('5c money cap NOT raised ($25/day = 2500 cents) in both', live.dailyBudgetCents === 2500 && test.dailyBudgetCents === 2500, [live.dailyBudgetCents, test.dailyBudgetCents]);
  check('5d owner exemption only on the test build', (await W.limits({ __ownerExempt: true })).ipSearchesDay === 60 && (await W.limits({ TEST_LIMITS: '1', __ownerExempt: true })).ipSearchesDay === W.OWNER_TEST_SEARCHES_DAY);
  const ra = W.resetAt(Date.UTC(2026, 11, 27, 15, 0));
  check('5e reset = next 00:00 UTC', ra === Date.UTC(2026, 11, 28));
  const c = { console, Date, Intl }; c.window = c; c.globalThis = c; c.localStorage = { _m: {}, getItem(k) { return this._m[k] || null; }, setItem(k, v) { this._m[k] = String(v); } };
  vm.createContext(c); vm.runInContext(rd('limits.js'), c);
  const L = c.BAIN_LIMITS;
  const facts = { limit: 180, left: 12, warn_at: 18, reset_at: ra, site_searches_ok: true, site_budget_ok: true };
  check('5f "what\'s my limit": how many left, of what, counted how, resets when (local time)', /12 of 180 searches left/.test(L.factsLine(facts)) && /internet address/.test(L.factsLine(facts)) && /your time/.test(L.factsLine(facts)), L.factsLine(facts));
  check('5g refusal says which limit + 0 left + reset', /daily search limit for this internet address: 180 searches a day, 0 left\. It resets/.test(L.refusedLine({ error: 'rate_limited', scope: 'device', limit: 180, reset_at: ra })));
  check('5h site cap refusal says it is NOT his own limit', /not your own limit/.test(L.refusedLine({ error: 'rate_limited', scope: 'budget', reset_at: ra })));
  check('5i warns near the limit, once per step', !!L.warnLine(facts) && L.warnLine(facts) === null && !!L.warnLine(Object.assign({}, facts, { left: 4 })));
  check('5j voice ask understood; price/minutes are not this', L.isAsk("what's my limit") && L.isAsk('how many searches do I have left') && !L.isAsk("what's my price limit") && !L.isAsk('how many minutes left'));
  check('5k live tool my_limits + Android port', /name: 'my_limits'/.test(ai) && /"my_limits"/.test(rdA('live/LiveTools.kt')) && fs.existsSync(path.join(AND, 'rules', 'Limits.kt')));
}

console.log('\n6. Layout: language button off the top, Menu left, name right, wave strip');
{
  const html = rd('pages/index.html');
  const hdr = (html.match(/<header[\s\S]*?<\/header>/) || [''])[0];
  check('6a header: Menu first, app name last, no language button in it', hdr.indexOf('moreBtn') >= 0 && hdr.indexOf('moreBtn') < hdr.indexOf('<h1') && !/langBtn/.test(hdr));
  check('6b first-use language button outside the header, hidden once chosen', /id="langFirst"[^>]*hidden/.test(html) && /\$\('langFirst'\); if \(lf\) lf\.hidden = langChosen\(\)/.test(rd('app.js')));
  check('6c wave strip (shorter) while searching, tap-to-end kept', /--talk-h: 92px/.test(rd('styles.css')) && /Tap to end/.test(ai));
  check('6d Android: first-use language button + 96dp strip', /languageChosen/.test(rdA('ui/screens/HomeScreen.kt')) && /STRIP_DP = 96/.test(rdA('ui/components/Components.kt')));
}

console.log('\n7. Synthetic accent pairs ($0, text only): proof + safe sound families');
{
  const { loadHearing, makePairs, evaluate } = await import('../tools/synth-accent.mjs');
  const { useParser } = await import('../tools/synth-accent.mjs'); await useParser(ROOT);
  const L = loadHearing(ROOT), pairs = makePairs(L.WI, L.V, L.ALIAS), r = evaluate(L.H, pairs);
  check('7a large pair set across the patterns (>= 3000, v-w/th/r-l/drop/order)', pairs.length >= 3000 && ['v-w', 'th', 'r-l', 'drop-final', 'word-order'].every((k) => r.byPattern[k] && r.byPattern[k].n > 0), pairs.length);
  check('7b general rule puts >= 45% right', r.total.fixed / r.total.n >= 0.45, r.total);
  check('7c wrong fixes stay under 1%', r.total.wrong / r.total.n < 0.01, r.total.wrong);
  const fx = ['toofbrush', 'brender'].map((w) => L.H.soundFix(w).text);
  check('7d accent families: "toofbrush" -> toothbrush (th), "brender" -> blender (r/l)', fx[0] === 'toothbrush' && fx[1] === 'blender', fx);
  check('7e real words never changed ("west", "rice", "think" stay)', ['west', 'rice', 'think', 'light', 'very'].every((w) => L.H.soundFix(w).text === w));
  const jsNear = rd('hearing.js').match(/var NEAR = (\[[^\]]*\])/)[1].replace(/'/g, '"');
  const ktNear = rdA('rules/Hearing.kt').match(/val NEAR = listOf\(([^)]*)\)/)[1];
  check('7f Android uses the same sound families', JSON.stringify(JSON.parse(jsNear)) === JSON.stringify(JSON.parse('[' + ktNear + ']')), [jsNear, ktNear]);
  const runtime = fs.readdirSync(ROOT).filter((f) => /\.(js|html)$/.test(f)).map((f) => rd(f)).join('\n') + rdA('ui/AppViewModel.kt');
  check('7g no app file loads the synthetic pairs (never auto-applied)', !/synthetic-pairs|synth-accent/.test(runtime));
  const syn = JSON.parse(fs.readFileSync(path.join(SHARED, 'learning', 'synthetic-pairs.json'), 'utf8'));
  check('7h synthetic file is flagged synthetic + never_apply', syn.synthetic === true && syn.never_apply === true);
  check('7i shared fixes accept only phone reports / owner yes (no synthetic path)', !/synthetic/i.test(rd('hearingfixes.js')));
}

console.log('\n8. Copyable learning module (JSON + README)');
{
  const r = spawnSync(process.execPath, [path.join(SHARED, 'tools', 'make-learning-export.mjs'), '--check'], { encoding: 'utf8' });
  check('8a learning export up to date with the code', r.status === 0, (r.stdout || '') + (r.stderr || ''));
  const j = JSON.parse(fs.readFileSync(path.join(SHARED, 'learning', 'ain-learning.json'), 'utf8'));
  check('8b documents personal fixes, silent learning, sound rule, shared fixes, synthetic pairs', ['personal_fixes', 'silent_learning', 'sound_rule', 'shared_fixes', 'synthetic_pairs'].every((k) => j[k]));
  check('8c numbers read from the code (3 sightings, cap 40, 5 phones)', j.silent_learning.activate_after_sightings === 3 && j.personal_fixes.max === 40 && j.shared_fixes.review.min_different_phones === 5);
  check('8d README present', fs.existsSync(path.join(SHARED, 'learning', 'README.md')));
}

console.log('\n9. Android accent help: Settings button + voice in the live call');
{
  const vm2 = rdA('ui/AppViewModel.kt'), lc = rdA('live/LiveCall.kt'), st = rdA('ui/screens/SettingsScreen.kt');
  check('9a Settings switch "Help AIN Shop understand accents"', /Help AIN Shop understand accents/.test(st) && /setAccentHelp/.test(st));
  check('9b live call asks the phone first (livePhoneCommand) and she only says the line', /fun livePhoneCommand/.test(lc) && /host\.livePhoneCommand\(heardRaw\)/.test(lc) && /override fun livePhoneCommand/.test(vm2));
  check('9c same words as the web buttons', vm2.includes('Accent help is on. Only word fixes are sent — no voice, no personal info.') && rd('hearlearn.js').includes('Accent help is on. Only word fixes are sent — no voice, no personal info.'));
}

console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
