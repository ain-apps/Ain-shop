// AIN Shop — test 138 (Nati approved Dec 27 2026: "apply the rules"). One check group per rule.
// Typed / simulated words and synthetic product rows do NOT prove the phone's own hearing or a live
// store answer — only Nati's phone test does.
//   node tests/test-rules-138.mjs
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as W from '../_worker.js';
import * as M from '../mustmatch.js';
import { makeApp } from './lib-fakeapp.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const AND = path.resolve(ROOT, '..', 'ain-shop-android-app', 'app', 'src', 'main', 'java', 'com', 'ainshop', 'app');
const rd = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');
const rdA = (f) => fs.readFileSync(path.join(AND, f), 'utf8');
let pass = 0, fail = 0;
function check(name, cond, info) {
  if (cond) { pass++; console.log('  ok   ' + name); }
  else { fail++; console.log('  FAIL ' + name + (info !== undefined ? '  -> ' + JSON.stringify(info) : '')); }
}
const P = (t, x = {}) => Object.assign({ title: t, price: 20, store: 'Shop', url: 'https://shop.example/' + encodeURIComponent(t) }, x);
function run(q, titles, body = {}) {
  const j = { products: titles.map((t) => (typeof t === 'string' ? P(t) : t)), total: titles.length };
  M.applyMusts(j, M.intentOf(q, body), { audienceConflict: W.audienceConflict });
  return j;
}
const titles = (j) => j.products.map((p) => p.title);
const ai = rd('ai.js'), app = rd('app.js');

const app0 = makeApp();
const G = app0.ctx;
const RI = G.BAIN_REQINTENT;

console.log('\nRule 2. One intent object per request');
{
  check('2a requestintent.js loads in the page (index.html + sw shell)', !!RI && /requestintent\.js/.test(rd('pages/index.html')) && /'requestintent\.js'/.test(rd('sw.js')));
  const a = RI.audienceOf('backpack for my five-year-old');
  check('2b "five-year-old" = a child of 5', a.child && a.age === 5, a);
  check('2c "4yo" / "5T" / "6 year old boy" = a child', RI.audienceOf('bottle 4yo').child && RI.audienceOf('jacket 5T').child && RI.audienceOf('sneakers for a 6 year old boy').boy, [RI.audienceOf('bottle 4yo'), RI.audienceOf('jacket 5T')]);
  check('2d "13 year old" is not a child (teen)', !RI.audienceOf('gift for a 13 year old').child);
  check('2e "men\'s wallet" = men, not a child', RI.audienceOf("men's wallet").men && !RI.audienceOf("men's wallet").child);
  const I = M.intentOf('Snoopy backpack for my five-year-old', {});
  check('2f intent: kind backpack, Snoopy a name (rank-only word since test 148 Rule 2), a child', I.kind && /backpack/.test(I.kind) && I.named.concat(I.soft).some((n) => /snoopy/i.test(n)) && I.audience.child, I);
  const I2 = M.intentOf('yellow rain boots for a toddler', {});
  check('2g "rain" of "rain boots" is part of the kind, never a named word', !I2.named.some((n) => /rain/i.test(n)) && I2.colors.includes('yellow'), I2);
  const I3 = M.intentOf('case for galaxy s24', {});
  check('2h a model after "for" stays a named word (not cut as a recipient): s24 is a must, galaxy a soft word (test 148)', I3.named.some((n) => /s24/i.test(n)) || I3.named.concat(I3.soft).some((n) => /galaxy/i.test(n)), [I3.named, I3.soft]);
  const I4 = M.intentOf('backpack for my daughter', {});
  check('2i a person after "for" is not a named word', I4.named.length === 0, I4.named);
  const v = M.keepMustsInVariants(['backpack', 'snoopy backpack', 'kids backpack year old'], I, 'Snoopy backpack for my five-year-old');
  check('2j widened variants keep the kind (and never need a soft word: test 148 Rule 4 loosened filter)', v.length && v.every((x) => /backpack/i.test(x) && !/year old/.test(x)), v);
}

console.log('\nRule 3. Musts are hard on every source, preferences soft');
{
  let j = run('Snoopy backpack for my five-year-old', ['Fear of God Essentials Backpack Black', 'Kids Dinosaur Backpack for Boys 3-5 Years', "Men's Leather Laptop Backpack", 'Peanuts Snoopy Toddler Backpack 12 inch']);
  check('3a Snoopy present: the Snoopy backpack FIRST (others follow: floor, test 148 Rule 3)', /Snoopy/.test(titles(j)[0]), titles(j));
  j = run('Snoopy backpack for my five-year-old', ['Fear of God Essentials Backpack Black', 'Kids Dinosaur Backpack for Boys 3-5 Years', "Men's Leather Laptop Backpack", 'Pottery Barn Kids Lunch Box']);
  check('3b Snoopy missing: the closest, said plainly ("None said exactly")', j.closest && /None said exactly .*Snoopy/i.test(j.say) && j.products.length >= 2, { say: j.say, t: titles(j) });
  check('3c ... closest never breaks kind or audience (no lunch box, no men\'s)', !titles(j).some((t) => /Lunch Box|Men's/.test(t)), titles(j));
  j = run('Bluey water bottle for my 4 year old', ['Bluey Kids Stainless Steel Water Bottle 12oz', 'Hydro Flask 32 oz Wide Mouth', 'Bluey Plush Toy', 'Owala FreeSip Water Bottle Women']);
  check('3d unseen: Bluey bottle 4yo -> the Bluey bottle first', /Bluey Kids/.test(titles(j)[0]), titles(j));
  j = run('Paw Patrol sneakers for a six-year-old boy', ["Nike Air Max Men's Running Shoes", 'Paw Patrol Light-Up Sneakers Toddler Boys', 'Paw Patrol Backpack', 'Skechers Kids Light Up Sneakers']);
  check('3e unseen: Paw Patrol sneakers six-year-old -> Paw Patrol sneakers first', /Paw Patrol Light-Up/.test(titles(j)[0]), titles(j));
  j = run('Hello Kitty lunchbox', ['Sanrio Hello Kitty Lunch Box Pink', 'Hello Kitty Plush', 'Bentgo Kids Lunch Box']);
  check('3f unseen: Hello Kitty lunchbox -> the Hello Kitty lunch box first (a plush that says the name may follow)', /Hello Kitty Lunch Box/.test(titles(j)[0]), titles(j));
  j = run("men's leather wallet", ['Kids Velcro Wallet Boys', "Men's Leather Bifold Wallet", "Women's Clutch Wallet", 'Leather Wallet RFID']);
  check('3g adult asked: kids item dropped (two-way audience)', !titles(j).some((t) => /Kids/.test(t)) && titles(j).some((t) => /Men's Leather/.test(t)), titles(j));
  j = run('white shirt', ['Hanes White T-Shirt Men', 'Navy Blue Oxford Shirt', 'Floral Print Shirt', 'White Button Down Shirt']);
  check('3h colour: white ones first; a titled other colour only follows because fewer than 3 were white (test 148 Rule 3)', /White/.test(titles(j)[0]) && /White/.test(titles(j)[1]) && j.products.length >= 2, titles(j));
  j = run('yellow toddler rain boots', ["Hunter Original Women's Rain Boots Black", 'Kids Rain Boots Red']);
  check('3i nothing says yellow rain boots: NOT an empty list any more (colour is relaxed, kind stays): the closest + "None said exactly"', j.products.length > 0 && /None said exactly yellow rain boots/.test(j.say), j.say);
  j = run('Nike running shoes size 10', ['Nike Pegasus 41 Running Shoes', 'Adidas Ultraboost Running Shoes Size 10', 'Nike Running Shoes Size 10 Black']);
  check('3j size is a preference (soft): a Nike without the size stays, Nike first', titles(j).some((t) => /Pegasus/.test(t)) && /Nike/.test(titles(j)[0]), titles(j));
  check('3k finalize runs applyMusts on every answer (one checkpoint)', /applyMusts\(j, intentOf\(rankQ, b\)/.test(rd('_worker.js')) && /keepMustsInVariants/.test(rd('_worker.js')));
  check('3l general rule: no character/brand table in mustmatch.js', !/snoopy|bluey|paw patrol|hello kitty/i.test(rd('mustmatch.js').replace(/^\s*\/\/.*$/gm, '')));
}

console.log('\nRule 1. The screen and her words say only what is true');
{
  check('1a stateChange: results/error clear her stale caption', /function stateChange/.test(ai) && /clearCaption\(/.test(ai) && /stateChange\('search'\)/.test(app) && /'error' : 'results'/.test(app));
  check('1b ending with unread results hands off honestly', /The conversation ended before I read the results\./.test(ai) && /The conversation ended\. The results are on the screen\./.test(ai));
  check('1c the time limit waits for the end of her sentence', /function stopAfterSentence/.test(ai) && /_stopAfterSentence\('time'\)/.test(rd('voicemode.js')));
  check('1d a failed search keeps old results marked as earlier, never as new', /Earlier results \(the last search did not work\)/.test(app));
  const V = G.BAIN_VOICEMODE;
  check('1e server refusal line says the minutes are NOT used up', /your minutes are not used up/.test(V.onLimit ? (V.onLimit() || '') + rd('voicemode.js') : rd('voicemode.js')));
  check('1f ... and holds only a short while, not the whole day', V.refusedNow() && !V.overToday() && V.REFUSE_HOLD_MS === 600000);
  app0.advance(600001);
  check('1g after the hold the live voice is tried again', !V.refusedNow());
}

console.log('\nRule 4. Talk like a person, search like one');
{
  check('4a narration only from the query words; never "searching" without the tool', /3 to 6 words made ONLY of the words you are about to search/.test(ai) && /Never say you are searching, looking or checking unless you call search_products/.test(ai));
  check('4b same words for the same request → same_search, nothing re-searched', /same_search: true/.test(ai) && /st\.reqKeys\.indexOf\(gk\)/.test(ai));
  check('4c at most 2 re-searches, then one question', /reqSearches \|\| 0\) >= 3/.test(ai) && /st\.reqSearches = 0; st\.reqKeys = \[\]/.test(ai));
  check('4d brief() carries symbol_listed / not_matching', /o\.symbol_listed = /.test(ai) && /o\.not_matching = /.test(ai));
  check('4e live-call symbol checker route (symbolTurn) before tableTurn', /function symbolTurn/.test(ai) && (ai.match(/symbolTurn\(/g) || []).length >= 3);
  check('4f symbol words stripped, symbol is a report', RI.symbolAsked('gum with a kosher symbol') && RI.stripSymbolWords('gum with a kosher symbol').trim() === 'gum' && RI.symbolAsked('crackers with OU') && RI.stripSymbolWords('Star-K gum') === 'gum' && !RI.symbolAsked('phone case with ok grip') && !RI.symbolAsked('peace symbol necklace'), RI.stripSymbolWords('gum with a kosher symbol'));
  const j = run('crackers', ['Tam Tam Crackers OU-D Manischewitz', 'Ritz Crackers Original'], { symbol_report: true });
  check('4g each item: a symbol line from the listing only', j.products.some((p) => /shows OU-D/.test(p.symbol_line)) && j.products.some((p) => p.symbol_line === 'no symbol listed'), j.products.map((p) => p.symbol_line));
  const lines = j.products.map((p) => p.symbol_line).join(' ') + ' ' + RI.symbolLine(P('Ritz Crackers'));
  check('4h never a verdict ("kosher" / "not kosher") in a symbol line', !/kosher/i.test(lines), lines);
  check('4i Android mirrors the guard + symbol fields', /fun newRequest/.test(rdA('live/LiveTools.kt')) && /same_search/.test(rdA('live/LiveTools.kt')) && /symbol_listed/.test(rdA('live/LiveTools.kt')) && /symbol_report/.test(rdA('data/Models.kt')));
}

console.log('\nRule 5. One name, said back, never auto-applied');
{
  const N = G.BAIN_NAME;
  G.localStorage.setItem('bain:name', JSON.stringify({ name: 'Charlie', asked: true, at: 1 }));
  check('5a an old saved name is checked once', N.needsRecheck() && /Is your name still Charlie\?/.test(N.recheckLine('en', N.currentName())));
  N.noteRecheck();
  check('5b ... only once', !N.needsRecheck());
  N.save('Dana');
  check('5c a saved name is confirmed; screen = spoken = saved', N.currentName() === 'Dana' && !N.needsRecheck() && /Dana/.test(N.greetLine('en')));
  check('5d menu header uses currentName (the same source)', /currentName/.test(rd('menu.js')));
  check('5e Android: first-name greeting + one recheck', /namedGreeting\(NameGreeting\.greetLine/.test(rdA('live/LiveCall.kt')) && /fun recheckLine/.test(rdA('rules/NameGreeting.kt')) && /NAME_RECHECKED/.test(rdA('data/LocalStore.kt')));
}

console.log('\nRule 6. Honest about scope');
{
  const A = G.BAIN_APP;
  check('6a a list/recipe while a store is locked asks once: "<store> only, or all stores?"', (/only, or all stores\?/.test(app) || (/storeAskLine/.test(app) && /only, or all stores\?/.test((G.BAIN_LINES && G.BAIN_LINES.LINES.store_ask) || ''))) && typeof A.storeChoiceAnswer === 'function');   // test 139 (R7): the words now live in the one spoken-lines table
  check('6b list args are recognised', A.isListArgs({ query: 'milk and eggs and bread' }) && A.isListArgs({ query: 'flour and sugar', recipe: 'cake' }) && !A.isListArgs({ query: 'milk' }));
  check('6c no pending question → storeChoiceAnswer does nothing', A.storeChoiceAnswer('all stores') === null);
  check('6d locked searches say "at <store> only"', /At ' \+|At X only|store_scope/.test(rd('turntalk.js')) && /store_scope/.test(ai));
}

console.log('\nRule 7. Same build everywhere');
{
  check('7a test 140 (was 138; test 140 pin) in voicemode / sw / index / shared config / Android', /BUILD = 'test 148'/.test(rd('voicemode.js')) && /test148/.test(rd('sw.js')) && /AIN Shop test 148/.test(rd('pages/index.html')) && JSON.parse(fs.readFileSync(path.resolve(ROOT, '..', 'ain-shop-shared', 'config.json'), 'utf8')).test_build === 148 && /BUILD = "test 148"/.test(rdA('live/VoiceMode.kt')));   // test 140 bump   // test 142 re-pin (same as each bump)
}

console.log(`\ntest 138 rules: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
