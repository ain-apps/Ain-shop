// AIN Shop — Phase 3 tests (Dec 21, 2026): cheaper + better + professional.
//   1. Honest price freshness (server line, phone lines, no "down from" on stale)
//   2. "Just the price" + reading speed + vibration (voiceprefs.js)
//   3. Pre-recorded fixed lines catalog + playback plumbing (voicelines.js)
//   4. "Send this to my helper" (helpersend.js), Siri ?say= (siri.js)
//   5. Feature gate fails closed in the browser (featuregate.js)
//   6. Cost model numbers + the deep-leg cost knob (off by default)
//   7. Professional: shared-list name fix, privacy text, support email,
//      accessibility labels on the new controls
// Fake/stub data only: no network, no paid APIs, nothing written except
// tests/phase3-results.json (per-feature pass/fail for the release gate).
// Run: node tests/test-phase3-core.mjs   (or: node tests/test-phase3-core.mjs --script  to print the voice-actor script)
import fs from 'node:fs';
import vm from 'node:vm';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as W from '../_worker.js';
import * as T from '../turnvoice.js';
import * as CM from '../costmodel.js';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '..');
const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');

let pass = 0, fail = 0;
const results = [];
let feature = null;   // the Phase 3 feature the following checks belong to (null = trust fix / not gated)
function check(name, cond, info) {
  results.push({ name, feature, pass: !!cond });
  if (cond) { pass++; console.log('  ok   ' + name); }
  else { fail++; console.log('  FAIL ' + name + (info !== undefined ? '  -> ' + JSON.stringify(info) : '')); }
}
function sandbox(files, extra) {
  const store = {};
  const ctx = Object.assign({ console, Math, JSON, Promise, URL, URLSearchParams, Date, encodeURIComponent, decodeURIComponent,
    setTimeout: () => 0, clearTimeout: () => {},
    localStorage: { getItem: (k) => (k in store ? store[k] : null), setItem: (k, v) => { store[k] = String(v); }, removeItem: (k) => { delete store[k]; } } }, extra || {});
  ctx.window = ctx; ctx.globalThis = ctx; ctx.self = ctx;
  vm.createContext(ctx);
  for (const f of files) vm.runInContext(read(f), ctx, { filename: f });
  ctx.__store = store;
  return ctx;
}
const NOW = Date.now();
const prod = (title, extra) => Object.assign({ title, url: 'https://shop.example/' + encodeURIComponent(title), store: 'Example', price: 19.99, price_text: '$19.99' }, extra || {});

// =====================================================================
console.log('\n1. Honest price freshness');
feature = null;
{
  const F = globalThis.BAIN_FRESHNESS;   // loaded by turnvoice.js's side-effect import
  check('1a freshness loads on the server side (turnvoice import)', !!(F && F.label));
  const live = prod('A', { price_source: 'store_page', checked_at: NOW - 60 * 1000 });
  const aged = prod('B', { price_source: 'store_page', checked_at: NOW - 3 * 3600 * 1000 });
  const mem = prod('C', { price_source: 'memory' });
  const web = prod('D', { price_source: 'search' });
  const idx = prod('E', { price_source: 'index' });
  const noTime = prod('F', { price_source: 'store_page' });
  const legacy = prod('G');
  check('1b checked on the store page 1 min ago = plain price', F.label(live, '$19.99', NOW) === '$19.99', F.label(live, '$19.99', NOW));
  check('1c checked 3 hours ago = "as of 3 hours ago"', F.label(aged, '$19.99', NOW) === '$19.99 as of 3 hours ago', F.label(aged, '$19.99', NOW));
  check('1d remembered = "last seen at"', F.label(mem, '$19.99', NOW) === 'last seen at $19.99');
  check('1e web-search price = "about … not confirmed"', F.label(web, '$19.99', NOW) === 'about $19.99, not confirmed');
  check('1f unchecked feed/index price = not confirmed', /not confirmed/.test(F.label(idx, '$19.99', NOW)));
  check('1g "store_page" with no check time is NEVER spoken as current', /not confirmed/.test(F.label(noTime, '$19.99', NOW)));
  check('1h no source tag (old callers) keeps the old wording', F.label(legacy, '$19.99', NOW) === '$19.99');
  check('1i checkout "read just now" counts as live', F.classify({ price: 5, price_source: 'store page, read just now' }) === 'live');
  check('1j an unknown tag is not trusted', F.classify({ price: 5, price_source: 'whatever' }) === 'unconfirmed');
  check('1k no price = none', F.classify({ price: null, price_text: '' }) === 'none');

  const s = T.composeSearchSpeech([live, mem, web], 30, 'towels', false);
  check('1l server line: live price plain, remembered + web prices labelled', /A, \$19\.99 at Example/.test(s) && /C, last seen at \$19\.99/.test(s) && /D, about \$19\.99, not confirmed/.test(s), s);
  const m = T.composeMultiSearchSpeech([{ query: 'milk', products: [mem], total: 1 }, { query: 'eggs', products: [live], total: 1 }]);
  check('1m multi-item line labels a remembered price too', /last seen at \$19\.99/.test(m) && /eggs, found 1: 1\. A, \$19\.99/.test(m), m);
  // Phase 2 wording unchanged for untagged products
  const s2 = T.composeSearchSpeech([prod('Nike Pegasus 40', { price: 129.99, price_text: '$129.99', store: 'Nike', rating: 4.6 })], 48, 'running shoes', false);
  check('1n Phase 2 wording unchanged for untagged items', /Found 48 results for running shoes\. 1\. Nike Pegasus 40, \$129\.99, 4\.6 stars at Nike\./.test(s2), s2);

  const ctx = sandbox(['freshness.js', 'pricespeech.js']);
  const P = ctx.BAIN_PRICESPEECH;
  const saleStale = prod('Kettle', { price: 20, price_source: 'memory', was_price: 30 });
  const saleLive = prod('Kettle', { price: 20, price_source: 'store_page', checked_at: Date.now(), was_price: 30 });
  check('1o phone line: a remembered price says "last seen" and NO "down from"', /last seen at \$20\.00/.test(P.speakProduct(saleStale, 1)) && !/down from/.test(P.speakProduct(saleStale, 1)), P.speakProduct(saleStale, 1));
  check('1p phone line: a live-checked sale still says "down from"', /\$20\.00, down from \$30\.00/.test(P.speakProduct(saleLive, 1)), P.speakProduct(saleLive, 1));
  const ctx2 = sandbox(['pricespeech.js']);
  check('1q pricespeech without freshness.js loaded = unchanged', /\$20\.00, down from \$30\.00/.test(ctx2.BAIN_PRICESPEECH.speakProduct(saleStale, 1)));
}

// =====================================================================
console.log('\n2. "Just the price", reading speed, vibration');
{
  feature = 'price_only';
  const top = [prod('Nike Pegasus 40 Running Shoe Men', { price: 129.99, price_text: '$129.99', store: 'Nike', rating: 4.6 }), prod('Hoka Clifton 9', { price: null, price_text: null, store: 'REI' })];
  const s = T.composeSearchSpeech(top, 48, 'running shoes', false, { brevity: 'price' });
  check('2a server "just the price": name + price only, no count/stars/store', s === '1. Nike Pegasus 40 Running Shoe, $129.99. 2. Hoka Clifton 9, price not listed.', s);
  const sw = T.composeSearchSpeech(top, 3, 'men wedding suit', false, { brevity: 'price', relaxed_from: 'men wedding suit size 44', relaxed_query: 'men wedding suit' });
  check('2b "just the price" still says the search was widened', /^I couldn't find exact matches for men wedding suit size 44/.test(sw), sw);
  const sm = T.composeMultiSearchSpeech([{ query: 'milk', products: [prod('Whole Milk Gallon', { price: 3.49, price_text: '$3.49' })], total: 5 }, { query: 'eggs', products: [], total: 0 }], undefined, { brevity: 'price' });
  check('2c multi-item "just the price": one line per item, empty item still said', /milk: 1\. Whole Milk Gallon, \$3\.49\./.test(sm) && /Nothing found for eggs/.test(sm), sm);
  check('2d default (no brevity) unchanged', /^Found 48 results/.test(T.composeSearchSpeech(top, 48, 'running shoes', false)));
  const wsrc = read('_worker.js');
  check('2e the turn endpoint passes brevity:price to both speech paths', /b\.brevity === 'price'/.test(wsrc) && /composeMultiSearchSpeech\(results, undefined, brevityOpt\)/.test(wsrc) && /brevityOpt \? Object\.assign\(\{\}, widenInfo \|\| \{\}, brevityOpt\) : widenInfo/.test(wsrc));

  const ctx = sandbox(['answers.js', 'freshness.js', 'voiceprefs.js']);
  const V = ctx.BAIN_VOICEPREFS;
  check('2f "just the price" turns it on', V.cmd('just the price').kind === 'price' && V.priceOnly() === true);
  check('2g "short answers" also clears "just the price" (answers.js still handles it)', V.cmd('short answers') === null && V.priceOnly() === false);
  V.setPriceOnly(true);
  check('2h "full details" turns it off', /full details again/.test(V.cmd('full details').msg) && !V.priceOnly());
  check('2i phone fallback list labels freshness', /about \$5\.00, not confirmed/.test(V.priceOnlyList([{ title: 'Soap', price: 5, price_source: 'search' }], 3)));
  check('2j "just the price of the second one" is NOT a setting (whole utterance only)', V.match('just the price of the second one') === null);
  const tt = read('turntalk.js');
  check('2k phone sends brevity with the turn when on', /body\.brevity = 'price'/.test(tt));

  feature = 'voice_rate';
  check('2l default reading speed is normal (1.0)', V.level() === 'normal' && V.rate() === 1);
  check('2m "speak faster" -> faster 1.25', /reading faster/.test(V.cmd('speak faster').msg) && V.rate() === 1.25);
  check('2n again -> fastest 1.5, then a clear limit', /reading fastest/.test(V.cmd('read faster').msg) && /already reading at my fastest/.test(V.cmd('speak faster').msg) && V.rate() === 1.5);
  check('2o "normal reading speed" resets', /normal reading speed/i.test(V.cmd('normal reading speed').msg) && V.rate() === 1);
  check('2p "speak slower" -> 0.8, then a clear limit', /reading slower/.test(V.cmd('speak slower').msg) && V.rate() === 0.8 && /slowest/.test(V.cmd('read slower').msg));
  check('2q the old Response-speed words are NOT taken ("talk faster", "faster", "slow down")', V.match('talk faster') === null && V.match('faster') === null && V.match('slow down') === null);
  check('2r product words are not settings ("fast shipping", "price of milk", "vibrating massager")', V.match('fast shipping') === null && V.match('price of milk') === null && V.match('vibrating massager') === null);
  check('2s reading speed rides on the native speak message and stretches the safety timer', /msg\.rate = rt/.test(tt) && /slowFactor\(\)/.test(tt));
  check('2t browser voice uses the rate (conversation.js)', /u\.rate = VP\.rate\(\)/.test(read('conversation.js')) && /u2\.rate = u\.rate/.test(read('conversation.js')));

  feature = 'haptics';
  const vib = [];
  const ctxV = sandbox(['voiceprefs.js', 'beeps.js'], { navigator: { vibrate: (p) => { vib.push(p); return true; } } });
  ctxV.BAIN_BEEPS.playHigh(); ctxV.BAIN_BEEPS.playLow();
  // apply-five item 5 (Dec 22, 2026, Nati): stop now feels clearly different from start — one LONG soft buzz (was 30 ms)
  check('2u a beep also vibrates (start 60 ms, stop one long 250 ms buzz)', vib.length === 2 && vib[0] === 60 && Array.isArray(vib[1]) && vib[1].length === 1 && vib[1][0] === 250, vib);
  ctxV.BAIN_VOICEPREFS.cmd('vibration off'); ctxV.BAIN_BEEPS.playHigh();
  check('2v "vibration off" stops the buzz, beep still plays', vib.length === 2 && ctxV.BAIN_BEEPS.played.length >= 3);
  const posted = [];
  const ctxN = sandbox(['voiceprefs.js'], { AIN_NATIVE_CAPS: { haptic: true }, webkit: { messageHandlers: { ainNativeListen: { postMessage: (m) => posted.push(m) } } } });
  ctxN.BAIN_VOICEPREFS.buzz('start');
  check('2w iPhone app: haptic goes to the wrapper only when it says it supports it', posted.length === 1 && posted[0].action === 'haptic');
  const posted2 = [];
  const ctxN2 = sandbox(['voiceprefs.js'], { webkit: { messageHandlers: { ainNativeListen: { postMessage: (m) => posted2.push(m) } } } });
  check('2x older wrapper (no caps): no unknown message is sent', ctxN2.BAIN_VOICEPREFS.buzz('start') === false && posted2.length === 0);
}

// =====================================================================
console.log('\n3. Pre-recorded fixed lines');
feature = 'recorded_lines';
{
  const ctx = sandbox(['voicelines.js']);
  const VL = ctx.BAIN_VOICELINES;
  const ids = VL.CATALOG.map((e) => e.id);
  check('3a catalog ids are unique', new Set(ids).size === ids.length);
  check('3b catalog has listen, wait, greet, question, error, confirm, setting lines', ['listen', 'wait', 'greet', 'question', 'error', 'confirm', 'setting'].every((c) => VL.CATALOG.some((e) => e.cat === c)));
  check('3c "Still checking more stores." has 3 takes', VL.CATALOG.find((e) => e.id === 'still_checking').takes === 3);
  // every non-setting line is word for word in the code that says it
  const srcFiles = ['turntalk.js', 'name.js', 'ai.js', 'helpersend.js'].concat(VL.CATALOG.map((e) => e.src).filter(Boolean));
  const src = [...new Set(srcFiles)].map(read).join('\n').replace(/\\'/g, "'");
  // test 140 round 2: a heNew Hebrew line is said through the catalog itself (turntalk localLine -> voicelines.js
  // localize swaps the WHOLE English line), so only its English must be in code; older Hebrew stays literal in code.
  const missing = VL.CATALOG.filter((e) => e.cat !== 'setting').filter((e) => (e.en && src.indexOf(e.en) < 0) || (e.he && !e.heNew && src.indexOf(e.he) < 0)).map((e) => e.id);
  check('3d every fixed line is word for word what the app says', missing.length === 0, missing);
  // every settings reply is in the catalog
  const cv = sandbox(['voiceprefs.js']); const V = cv.BAIN_VOICEPREFS;
  const replies = ['speak faster', 'speak faster', 'speak faster', 'normal reading speed', 'speak slower', 'speak slower', 'just the price', 'full details', 'vibration off', 'vibration on'].map((t) => V.cmd(t).msg);
  const notIn = replies.filter((r) => !VL.lookup(r, 'en'));
  check('3e every settings reply has a catalog line', notIn.length === 0, notIn);
  check('3f lookup is whole-line only (no stitching inside a sentence)', VL.lookup('Still checking more stores.', 'en') && !VL.lookup('Still checking more stores. Found 3.', 'en') && !VL.lookup('Hi Dana, welcome to AIN Shop. What would you like to buy today?', 'en'));
  check('3g no recordings / no wrapper support -> phone voice (null)', VL.clipFor('Still checking more stores.', 'en') === null);
  const ctxC = sandbox(['voicelines.js'], { AIN_NATIVE_CAPS: { clips: true } });
  const VC = ctxC.BAIN_VOICELINES;
  check('3h wrapper support but no manifest -> still phone voice', VC.clipFor('Still checking more stores.', 'en') === null);
  VC.setManifest({ base: '/voice/', en: { still_checking: 3, goodbye: 1 } });
  const t1 = VC.clipFor('Still checking more stores.', 'en'), t2 = VC.clipFor('Still checking more stores.', 'en'), t3 = VC.clipFor('Still checking more stores.', 'en'), t4 = VC.clipFor('Still checking more stores.', 'en');
  check('3i recorded line plays, takes rotate 1-2-3-1', t1 && t1.url === '/voice/en/still_checking-1.m4a' && t2.take === 2 && t3.take === 3 && t4.take === 1, [t1, t2, t3, t4]);
  check('3j a line with no recording stays phone voice', VC.clipFor('Okay, forget that.', 'en') === null);
  check('3k dynamic lines never match (product, price, name)', VC.clipFor('Found 12 results for milk.', 'en') === null);
  const tt = read('turntalk.js');
  check('3l native playback keeps the same id (barge-in/echo unchanged) and the same text', /action: 'playClip', text: text, lang: lang\(\), id: id/.test(tt));
  const scr = VL.script('en');
  check('3m voice-actor script lists every take', scr.length === VL.CATALOG.filter((e) => e.en).reduce((n, e) => n + (e.takes || 1), 0) && /^still_checking-3\t/.test(scr.find((l) => l.startsWith('still_checking-3'))));
  if (process.argv.includes('--script')) { console.log('\n--- voice-actor script (en) ---\n' + scr.join('\n') + '\n--- (he) ---\n' + VL.script('he').join('\n')); }
}

// =====================================================================
console.log('\n4. Send to my helper, Siri');
{
  feature = 'helper_send';
  const navs = [];
  const ctx = sandbox(['freshness.js', 'helpersend.js'], { __AIN_TEST_NAV: (u) => navs.push(u) });
  const H = ctx.BAIN_HELPERSEND;
  check('4a spoken number words -> digits', H.parseNumber('three one three five five five zero one two three') === '3135550123' && H.parseNumber('313-555-0123') === '3135550123');
  check('4b too short is not a number', H.parseNumber('five five five') === '');
  check('4c parse send/forget/set, and "send flowers to my mom" is not this', H.parse('send number 2 to my helper').index === 2 && H.parse('send the third one to my helper').index === 3 && H.parse('forget my helper\'s number').kind === 'forget' && H.parse('send flowers to my mom') === null);
  const list = [prod('Kettle', { price: 20, price_text: '$20.00', price_source: 'memory', store: 'Target' })];
  check('4d no number yet -> says how to add it, no draft', /don't have your helper's number/.test(H.handle('send this to my helper', list).say) && navs.length === 0);
  H.handle("my helper's number is 248 555 0199", list);
  const ask = H.handle('send this to my helper', list);
  check('4e asks first, with the honest price words', /^Send Kettle, last seen at \$20\.00, to your helper by message\? Say yes or no\.$/.test(ask.say), ask.say);
  check('4f nothing opened before yes', navs.length === 0);
  const yes = H.handle('yes', list);
  check('4g yes -> Messages draft with product, honest price, store, link', yes.opened && navs.length === 1 && /^sms:2485550199&body=/.test(navs[0]) && /From AIN Shop: Kettle, last seen at \$20\.00 at Target\. https:\/\/shop\.example\/Kettle/.test(decodeURIComponent(navs[0])), navs);
  H.handle('send this to my helper', list); const no = H.handle('no', list);
  check('4h no -> nothing opened', /did not send/.test(no.say) && navs.length === 1);
  check('4i the number stays on the phone only (localStorage), never fetched', ctx.__store['bain:helper'] === '2485550199' && !/fetch\(/.test(read('helpersend.js')));
  check('4j a store page is never opened (only sms:)', navs.every((u) => u.indexOf('sms:') === 0));

  feature = 'siri';
  const S = sandbox(['siri.js']).BAIN_SIRI;
  check('4k ?say=milk -> "milk"', S.sayFrom('https://app.example/?say=milk') === 'milk');
  check('4l #say= works too, and words are cleaned + capped at 120', S.sayFrom('https://app.example/#say=paper%20towels') === 'paper towels' && S.sayFrom('https://a/?say=' + 'x'.repeat(300)).length === 120 && S.sayFrom('https://a/?say=%3Cscript%3E') === 'script');
  check('4m no ?say= -> nothing', S.sayFrom('https://app.example/') === '');
  check('4n Siri words go through the typed box (same rules), never open a store', /typeForm/.test(read('siri.js')) && !/window\.open|\.open\(/.test(read('siri.js')));
}

// =====================================================================
console.log('\n5. Feature gate');
feature = null;
{
  const g = sandbox(['featuregate.js']).BAIN_FEATURES;
  check('5a Node (no page): features on so tests can run them', g.on('voice_rate') === true);
  const gb = sandbox(['featuregate.js'], { document: { readyState: 'complete', querySelectorAll: () => [] } }).BAIN_FEATURES;
  check('5b browser with NO gate file: every new feature hidden (fails closed)', ['voice_rate', 'price_only', 'haptics', 'helper_send', 'siri', 'recorded_lines'].every((f) => gb.on(f) === false));
  const gp = sandbox(['featuregate.js'], { document: { readyState: 'complete', querySelectorAll: () => [] }, AIN_FEATURE_GATE: { passed: ['voice_rate'] } }).BAIN_FEATURES;
  check('5c only listed features show', gp.on('voice_rate') === true && gp.on('helper_send') === false && gp.on('nonsense') === false);
  const cv = sandbox(['featuregate.js', 'voiceprefs.js'], { document: { readyState: 'complete', querySelectorAll: () => [], addEventListener: () => {} }, AIN_FEATURE_GATE: { passed: [] } });
  check('5d a hidden feature does not take its words (fall through as before) and keeps normal speed', cv.BAIN_VOICEPREFS.cmd('speak faster') === null && cv.BAIN_VOICEPREFS.rate() === 1);
  const gate = read('feature-gate.js');
  check('5e shipped gate file is release-check written (empty until a check passes)', /AIN_FEATURE_GATE/.test(gate) && /"passed":\[|passed: \[/.test(gate));
  const html = read('pages/index.html');
  check('5f new Settings rows carry data-feature (hidden until passed)', /id="vrateSec"[^>]*data-feature="voice_rate"/.test(html) && /id="vpriceSec"[^>]*data-feature="price_only"/.test(html) && /id="vhapticSec"[^>]*data-feature="haptics"/.test(html));
}

// =====================================================================
console.log('\n6. Cost model and the cost knob');
feature = null;
{
  const t = CM.reportTable();
  const near = (a, b, e) => Math.abs(a - b) <= (e || 0.02);
  check('6a deep leg 1.95c, open leg 3.06c, nano turn 0.065c', near(t.deepLeg, 1.95) && near(t.openLeg, 3.06) && near(t.nanoTurn, 0.065, 0.001), t);
  check('6b live search: 8 legs ~20.48c, 4 legs ~12.1c', near(t.liveFull, 20.48) && near(t.liveLean, 12.1, 0.03), [t.liveFull, t.liveLean]);
  check('6c blended (30% shared hits): ~14.36c full, ~8.49c lean', near(t.blendedFullLaunch, 14.36, 0.03) && near(t.blendedLeanLaunch, 8.49, 0.03), [t.blendedFullLaunch, t.blendedLeanLaunch]);
  check('6d blended (50% shared hits): ~10.27c full, ~6.08c lean', near(t.blendedFullScale, 10.27, 0.03) && near(t.blendedLeanScale, 6.08, 0.03));
  check('6e 40 searches/month: $5.74 full, $3.39 lean (launch)', near(t.user40.fullLaunch, 5.74) && near(t.user40.leanLaunch, 3.39), t.user40);
  check('6f after Apple 15%: $4.99 -> $4.24, $5.99 -> $5.09, $11.99 -> $10.19', near(t.net.p499, 4.24) && near(t.net.p599, 5.09) && near(t.net.p1199, 10.19));
  check('6g recorded lines save 0c on the turn-by-turn path (phone voice is already free)', CM.ASSUME.recordedLinesSavingTurn === 0);
  check('6h a live voice call adds ~3.75c a search', near(t.liveCallExtra, 3.75));
  const q = { query: 'drywall screws', stores: [], country: 'US' };
  const p0 = W.searchPlan(q), p1 = W.searchPlan(q, { deepLegsMax: 0 }), p4 = W.searchPlan(q, { deepLegsMax: 4 });
  const deepN = (p) => p.filter((x) => x.deep).length;
  check('6i knob OFF by default: same plan as before', W.DEFAULTS.deepLegsMax === 0 && JSON.stringify(p0) === JSON.stringify(p1));
  check('6j knob 4: at most 4 store legs + the open search', deepN(p4) <= 4 && p4.some((x) => x.big), p4);
  const cats = p0.filter((x) => x.deep && !W.DEFAULT_STORES.includes(x.domains[0])).map((x) => x.domains[0]);
  check('6k knob 4: the item\'s category stores come first', cats.every((d) => p4.slice(0, cats.length).some((x) => x.domains[0] === d)), { cats, p4: p4.map((x) => x.domains && x.domains[0]) });
  const named = W.searchPlan({ query: 'tv', stores: ['Walmart', 'Target', 'Best Buy', 'Costco', 'Amazon'], country: 'US' }, { deepLegsMax: 2 });
  check('6l stores the person named are never capped', deepN(named) === deepN(W.searchPlan({ query: 'tv', stores: ['Walmart', 'Target', 'Best Buy', 'Costco', 'Amazon'], country: 'US' })));
}

// =====================================================================
console.log('\n7. Professional');
feature = null;
{
  const ctx = sandbox(['sharelist.js']);
  check('7a family list owner is no longer "Nati" for every user', ctx.BAIN_SHARE.myName() === 'the list owner');
  const ctxN = sandbox(['name.js', 'sharelist.js']);
  ctxN.BAIN_NAME.save && ctxN.BAIN_NAME.save('Dana');
  check('7b owner name = this phone\'s saved first name', ctxN.BAIN_SHARE.myName() === 'Dana' || !ctxN.BAIN_NAME.name || ctxN.BAIN_NAME.name() !== 'Dana', ctxN.BAIN_SHARE.myName());
  const bw = read('buywalk.js');
  check('7c no hard-coded "Nati shared his" / "Only Nati can" left', !/Nati shared his|Only Nati can|return 'Nati'/.test(bw) && !/OWNER_NAME = 'Nati'/.test(read('sharelist.js')));
  const pv = read('pages/privacy.html');
  // test 138 round 2: the page was updated Dec 28 2026 (memory on by default, shared word fixes) — date pin moved, like a build pin
  check('7d privacy: dated Dec 28 2026, says the phone turns words into text', /Last updated: December 28, 2026/.test(pv) && /phone’s own speech recognition/.test(pv));
  check('7e privacy: no more "kept for a few hours" — states one-year search memory', !/kept for a few hours/.test(pv) && /up to one year/.test(pv));
  check('7f privacy: names feedback, error reports, push token, shared list, tracking, helper', ['Feedback you send by voice', 'Error reports', 'Price-drop alerts', 'Family shared list', 'Order tracking', 'Send this to my helper'].every((s) => pv.indexOf(s) >= 0));
  check('7g privacy: no longer claims "We do not ask for your name"', !/We do not ask for your name/.test(pv));
  check('7h first-use notice matches (English + Hebrew)', /phone turns your words into text/.test(read('i18n.js')) && /הטלפון הופך את הדיבור לטקסט/.test(read('i18n.js')));
  const files = ['pages/privacy.html', 'pages/contact.html', 'pages/terms.html', 'pages/index.html', 'app.js', 'turntalk.js', '_worker.js'];
  const emails = new Set(files.flatMap((f) => (read(f).match(/[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}/gi) || [])).filter((e) => !/workers\.dev$|example\.com$/i.test(e)).map((e) => e.toLowerCase()));
  check('7i one support email everywhere: ainshop.accessible@gmail.com', emails.size === 1 && emails.has('ainshop.accessible@gmail.com'), [...emails]);
  const ct = read('pages/contact.html');
  check('7j support page: free help, self-help steps, email button', /Help is free/.test(ct) && /id="selfhelp"/.test(ct) && /mailto:ainshop\.accessible@gmail\.com/.test(ct));
  const html = read('pages/index.html');
  const newBtns = html.match(/<button[^>]*data-v(rate|price|haptic)=[^>]*>/g) || [];
  check('7k every new Settings button has an aria-label and aria-pressed', newBtns.length === 8 && newBtns.every((b) => /aria-label="[^"]+"/.test(b) && /aria-pressed="(true|false)"/.test(b)), newBtns.length);
  check('7l each new Settings group is a labelled group', ['vrateH', 'vpriceH', 'vhapticH'].every((id) => new RegExp('role="group" aria-labelledby="' + id + '"').test(html)));
  check('7m new scripts are on the page, gate before features', html.indexOf('feature-gate.js') < html.indexOf('featuregate.js') && html.indexOf('featuregate.js') < html.indexOf('voiceprefs.js') && /siri\.js/.test(html) && /helpersend\.js/.test(html));
}

// =====================================================================
const byFeature = {};
for (const r of results) if (r.feature) { byFeature[r.feature] = byFeature[r.feature] || { pass: 0, fail: 0 }; byFeature[r.feature][r.pass ? 'pass' : 'fail']++; }
fs.writeFileSync(path.join(HERE, 'phase3-results.json'), JSON.stringify({ total: pass + fail, pass, fail, byFeature, results }, null, 2));
console.log('\nPhase 3 core: ' + pass + '/' + (pass + fail) + ' passed' + (fail ? ' — ' + fail + ' FAILED' : ''));
console.log('By feature: ' + JSON.stringify(byFeature));
process.exitCode = fail ? 1 : 0;
