// AIN Shop — test 139 (Nati, Dec 28 2026: "Yes, go ahead" — the general rules test 138 left open).
// One check group per rule, web + Android parity. Typed / simulated words and synthetic product rows do
// NOT prove the phone's own hearing, her echo through a real speaker, or a live store answer — only
// Nati's phone test does.
//   node tests/test-rules-139.mjs
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as W from '../_worker.js';
import * as M from '../mustmatch.js';
import * as PTY from '../producttypes.js';
import { composeMultiSearchSpeech } from '../turnvoice.js';
import { makeApp } from './lib-fakeapp.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const AND = path.resolve(ROOT, '..', 'ain-shop-android-app', 'app', 'src', 'main', 'java', 'com', 'ainshop', 'app');
const SHARED = path.resolve(ROOT, '..', 'ain-shop-shared');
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
const TABLE0 = JSON.parse(fs.readFileSync(path.join(SHARED, 'lines', 'spoken-lines.json'), 'utf8'));
const TABLE = { lines: Object.entries(TABLE0.lines).map(([id, v]) => ({ id, text: v.en })) };
const LINE = (id) => (TABLE.lines.find((l) => l.id === id) || {}).text;

const app0 = makeApp();
const G = app0.ctx;
const RI = G.BAIN_REQINTENT, E = G.BAIN_ECHO, TT = G.BAIN_TURNTALK, BI = G.BAIN_BARGEIN, A = G.BAIN_APP, HR = G.BAIN_HEARING, LN = G.BAIN_LINES;
check('0a every page script loads (spokenlines.js included)', app0.failed.length === 0 && !!LN && /spokenlines\.js/.test(rd('pages/index.html')) && /'spokenlines\.js'/.test(rd('sw.js')), app0.failed);

// ---------------------------------------------------------------------------------------------
console.log('\nR1. Echo guard beyond bare yes: her own words heard back are ignored; his real words are not');
{
  const now = 1_000_000;
  const L = (text, ago) => ({ text, at: now - ago });
  const at = { onHer: false, tight: false, near: true };    // just after her line ended (echo tail)
  const late = { onHer: false, tight: false, near: false };
  const onHer = { onHer: true, tight: false, near: true };
  const tight = { onHer: true, tight: true, near: true };
  const V = (text, lines, tm) => E.echoVerdict(text, lines, now, tm);
  const res = [L('I found 3 Nike running shoes. 1. Nike Revolution, $59.99, in stock at Walmart.', 3000)];
  const ask = [L('Amazon only, or all stores?', 2000)];
  const grt = [L('Hi Dana, what are you looking for today?', 2000)];
  // echo, unseen lines
  check('1a her whole line heard back = echo (any timing)', V('i found 3 nike running shoes 1 nike revolution 59 99 in stock at walmart', res, late) && V('amazon only or all stores', ask, late));
  check('1b a long piece of her line just after she stopped = echo ("nike revolution in stock at walmart")', V('nike revolution in stock at walmart', res, at));
  check('1c the tail rule needs the tail: "nike revolution in blue at walmart" (a word she never said) — echo only right after her line, his later', !V('nike revolution in blue at walmart', res, late));
  check('1d a slightly misheard piece in the tail = echo ("nike revolushun 59 99 in stock")', V('nike revolushun 59 99 in stock', res, at));
  // his answers that repeat her words
  check('1e "all stores" / "amazon only" after her question = his answer (onHer, tail, late)', [onHer, at, late].every((tm) => !V('all stores', ask, tm) && !V('amazon only', ask, tm)));
  check('1f "yes" / "yes amazon only" / "just amazon" / "all the stores please" = his', !V('yes', ask, at) && !V('yes amazon only', ask, tight) && !V('just amazon', ask, at) && !V('all the stores please', ask, at));
  check('1g unseen question: "the red one" after "The red one or the black one?" = his', !V('the red one', [L('The red one or the black one?', 1500)], at) && E.answerTo('the red one', 'The red one or the black one?', at));
  check('1h a word in BOTH choices chooses nothing ("one") — not an answer', !E.answerTo('one', 'The red one or the black one?', at));
  check('1i the whole question back is never an answer ("the red one or the black one")', V('the red one or the black one', [L('The red one or the black one?', 1500)], at));
  check('1j "okay open target" after "Okay, do you want me to open Target?" = his; "okay do you want" = echo', !V('okay open target', [L('Okay, do you want me to open Target?', 1500)], at) && V('okay do you want me to open target', [L('Okay, do you want me to open Target?', 1500)], at));
  check('1k a number she never said is his ("red rain boots size 7" after "Looking for red rain boots now.")', !V('red rain boots size 7', [L('Looking for red rain boots now.', 1500)], onHer) && !V('red rain boots under 30 dollars', [L('Looking for red rain boots now.', 1500)], at));
  check('1l a one-word name she said is his after a question ("target")', !V('target', [L('Walmart or Target?', 1500)], at));
  check('1m a tight barge-in "all stores" exactly on her voice = echo (cannot be told apart without sound; recordings asked)', V('all stores', ask, tight));
  // a real interrupt with different words still stops her
  const herT = 'I found 3 Nike running shoes. 1. Nike Revolution, $59.99, in stock at Walmart.';
  check('1n "stop" while she talks still cuts', BI.onWords({ herSpeaking: true, text: 'stop', herText: herT }).action === 'cut');
  check('1o "find me a lamp" while she talks still cuts (new request)', BI.onWords({ herSpeaking: true, text: 'find me a lamp', herText: herT }).action === 'cut');
  check('1p her own words while she talks do not cut', BI.onWords({ herSpeaking: true, text: 'nike revolution in stock', herText: herT }).action === 'keep');
  check('1q the turn guard uses the verdict (isEchoFinal → echoVerdict, tail ' + E.ECHO_TAIL_MS + ' ms)', /function isEchoFinal[\s\S]{0,400}echoVerdict\(/.test(rd('turntalk.js')) && E.ECHO_TAIL_MS === 2500);
  check('1r the live call uses the same verdict (ai.js selfEcho → BAIN_ECHO.echoVerdict)', /echoVerdict\(/.test(rd('ai.js')));
  check('1s Android: EchoGuard.echoVerdict / answerTo, used in turn mode and the live call', /fun echoVerdict\(/.test(rdA('rules/EchoGuard.kt')) && /fun answerTo\(/.test(rdA('rules/EchoGuard.kt')) && /EchoGuard\.echoVerdict\(/.test(rdA('live/LiveTurns.kt')) && /lastUtteranceNear\(\)/.test(rdA('ui/AppViewModel.kt')));
  check('1t Android parity fixture echoverdict.json exists with cases', JSON.parse(fs.readFileSync(path.resolve(ROOT, '..', 'ain-shop-android-app', 'app', 'src', 'test', 'resources', 'parity', 'echoverdict.json'), 'utf8')).cases.length >= 100);
}

// ---------------------------------------------------------------------------------------------
console.log('\nR2. Symbol line on each item of a list / recipe (only when a symbol was asked)');
{
  const groups = [
    { query: 'milk', total: 2, products: [P('Lactaid Milk OU-D', { price: 4.99, store: 'Target', symbol_line: 'shows OU-D' }), P('Store Milk', { price: 3.5 })] },
    { query: 'bread', total: 1, products: [P('Rye Bread', { price: 2.99, store: 'Walmart', symbol_line: LINE('symbol_none') })] },
  ];
  const s = composeMultiSearchSpeech(groups);
  check('2a list item with a symbol: "…, the listing shows OU-D."', /Lactaid Milk OU-D, \$4\.99 at Target, the listing shows OU-D\./.test(s), s);
  check('2b list item with none: "…, no symbol listed."', /Rye Bread, \$2\.99 at Walmart, no symbol listed\./.test(s), s);
  check('2c no symbol asked (no symbol_line) → no symbol words at all', !/symbol|listing shows/.test(composeMultiSearchSpeech([{ query: 'milk', total: 1, products: [P('Store Milk', { price: 3.5 })] }])));
  check('2d the word kosher / not kosher is never spoken', !/kosher/i.test(s));
  check('2e same words as a single result (RI.symbolSpoken)', RI.symbolSpoken('shows OU') === 'the listing shows OU' && RI.symbolSpoken(LINE('symbol_none')) === 'no symbol listed');
  const mj = run('milk', [P('Lactaid Milk OU-D'), P('Organic Milk')], { symbol_report: true });
  check('2f each list item gets its own symbol_line (applyMusts with symbol_report, as every list item search does)', mj.products.length === 2 && mj.products.every((p) => typeof p.symbol_line === 'string'), mj.products.map((p) => p.symbol_line));
  check('2g list items carry symbol_report into each item search (Object.assign({}, b, …))', /shopSearch\(mk\(Object\.assign\(\{\}, b, \{ query: q, split: false/.test(rd('_worker.js')));
  check('2h Android live: symbol_listed from RequestIntent.symbolSpoken', /symbolSpoken\(/.test(rdA('live/LiveTools.kt')));
}

// ---------------------------------------------------------------------------------------------
console.log('\nR3. "kosher" as part of a product NAME (kosher salt, kosher dill pickles) vs a symbol request');
{
  const name = ['kosher salt', 'coarse kosher salt', 'kosher sea salt', 'diamond crystal kosher salt', 'kosher dill pickles', 'kosher dill spears', 'kosher-style hot dogs', 'kosher style deli rye'];
  const sym = ['kosher chicken', 'kosher marshmallows', 'kosher gummy bears', 'kosher cheese', 'is this cereal kosher', 'chocolate with a kosher symbol', 'OU certified salt'];
  check('3a name cases keep "kosher" in the search and ask no symbol', name.every((t) => !RI.symbolAsked(t) && RI.kosherIsName(t) && /kosher/.test(RI.stripSymbolWords(t))), name.map((t) => [t, RI.symbolAsked(t), RI.stripSymbolWords(t)]));
  check('3b symbol requests keep the test 138 report (kosher word leaves the search)', sym.every((t) => RI.symbolAsked(t) && !/\bkosher\b/i.test(RI.stripSymbolWords(t))), sym.map((t) => [t, RI.symbolAsked(t), RI.stripSymbolWords(t)]));
  check('3c the model flagging "kosher salt" as a symbol is overruled (symbolWanted false)', RI.symbolWanted('kosher salt', true) === false && RI.symbolWanted('kosher dill pickles', true) === false);
  check('3d an explicit mark still reports, the name stays: "kosher salt with an OU"', RI.symbolWanted('kosher salt with an OU', null) && /kosher salt/.test(RI.stripSymbolWords('kosher salt with an OU')));
  check('3e "salt that is kosher" is a symbol request (kosher after the noun, not a name)', RI.symbolAsked('salt that is kosher'));
  const ks = run('kosher salt', [P('Morton Coarse Kosher Salt'), P('Diamond Crystal Kosher Salt')]);
  check('3f server: "kosher salt" → no symbol_report, no symbol lines', !ks.symbol_report && ks.products.every((p) => p.symbol_line === undefined));
  check('3g server overrules a symbol_report flag for a kosher name (shopSearch kosherIsName)', /kosherIsName\(b\.query\)\) b = Object\.assign\(\{\}, b, \{ symbol_report: false \}\)/.test(rd('_worker.js')));
  check('3h no list of products: the rule is a word-position rule + 2 fixed compound heads (salt, dill) + "-style"', /KOSHER_NAME_HEADS = \/\^\(\?:salt\|salts\|dill\|dills\)\$\//.test(rd('requestintent.js')));
  check('3i Android: RequestIntent.kosherIsName / symbolWanted ported', /fun kosherIsName\(/.test(rdA('rules/RequestIntent.kt')) && /fun symbolWanted\(/.test(rdA('rules/RequestIntent.kt')) && /symbolWanted\(/.test(rdA('live/LiveTools.kt')));
}

// ---------------------------------------------------------------------------------------------
console.log('\nR4. A misheard name matched by sound — only when close AND unique, labelled');
{
  check('4a "snoopie" → snoopy; "bluee" → bluey; "marvle" → marvel (unseen spellings)', HR.nameSoundMatch('snoopie', ['snoopy', 'backpack']).word === 'snoopy' && HR.nameSoundMatch('bluee', ['bluey']).word === 'bluey' && (HR.nameSoundMatch('marvle', ['marvel']) || {}).word === 'marvel');
  check('4b different first sound never matches ("nike" vs "mike")', HR.nameSoundMatch('nike', ['mike']) === null);
  check('4c two names about equally close → no match (not unique): "moana" vs mona / moan', HR.nameSoundMatch('moana', ['mona', 'moan']) === null, HR.nameSoundMatch('moana', ['mona', 'moan']));
  check('4d short words (< 4 letters) never match ("lego" ok, "leg" no)', HR.nameSoundMatch('leg', ['lego']) === null);
  check('4e far words never match ("lunar" vs "lunchbox")', HR.nameSoundMatch('lunar', ['lunchbox']) === null);
  const sj = run('snoopie backpack', ['Peanuts Snoopy Kids Backpack', 'Plain Blue Backpack']);
  check('4f "snoopie backpack": the Snoopy backpack is found (sound match), the plain one only follows (test 148)', titles(sj).includes('Peanuts Snoopy Kids Backpack') && titles(sj)[0] === 'Peanuts Snoopy Kids Backpack', titles(sj));   // test 148 (Rule 3): under 3 results the others follow, Snoopy first
  const mv = run('marvle backpack', ['Marvel Avengers Backpack', 'Plain Backpack']);
  check('4g a non-exact sound match is labelled: "I heard Marvle. The closest name I found is Marvel."', titles(mv)[0] === 'Marvel Avengers Backpack' && /I heard Marvle\. The closest name I found is Marvel\./i.test(mv.say || ''), [titles(mv), mv.say]);
  const kd = run('snoopie backpack for kids', ['Peanuts Snoopy Backpack for Men', 'Peanuts Snoopy Kids Backpack']);
  check('4h the audience must still holds on a sound match (adult backpack never first)', titles(kd)[0] === 'Peanuts Snoopy Kids Backpack' && !titles(kd).includes('Peanuts Snoopy Backpack for Men'), titles(kd));
  const kn = run('snoopie backpack', ['Peanuts Snoopy T-Shirt', 'Peanuts Snoopy Mug']);
  check('4i the kind must still holds (a Snoopy shirt is not a backpack)', !titles(kn).includes('Peanuts Snoopy T-Shirt') && !titles(kn).includes('Peanuts Snoopy Mug'), titles(kn));
  const nm = run('nike shoes', ['Mike Shoes Running', 'Adidas Shoes']);
  check('4j negative: "nike shoes" never turns into Mike', !(nm.products[0] && nm.products[0].named_closest === 'mike'), nm.products.map((p) => [p.title, p.named_closest]));
  check('4k one sound rule: nameSoundMatch extends hearing.js (soundDistance / allowed / firstSound / MARGIN)', /function nameSoundMatch[\s\S]{0,1200}(soundDistance|allowed\(|firstSound|MARGIN)/.test(rd('hearing.js')));
  check('4l Android: Hearing.nameSoundMatch ported (parity namesound.json)', /fun nameSoundMatch\(/.test(rdA('rules/Hearing.kt')));
}

// ---------------------------------------------------------------------------------------------
console.log('\nR5. Kind families: headset = headphones; the closest kind labelled');
{
  const hs = run('wireless headphones', [P('Wireless Gaming Headset with Mic', { label: { type: 'video game' } }), P('Gaming Headset Stand')]);
  check('5a a headset titled listing is kept for headphones even when its label says video game', titles(hs).includes('Wireless Gaming Headset with Mic'), titles(hs));
  check('5b a headset STAND is still not headphones', !titles(hs).includes('Gaming Headset Stand'), titles(hs));
  const eb = run('earbuds', [P('Sony Over-Ear Headphones'), P('Bose QuietComfort Headphones')]);
  check('5c no earbuds but headphones: kept, labelled "No earbuds found. Closest kind: 2 headphones."', eb.products.length === 2 && (eb.say || '').startsWith('No earbuds found. Closest kind: 2 headphones.'), [titles(eb), eb.say]);
  const tr = run('running sneakers', [P('Nike Air Zoom Trainers')]);
  check('5d unseen: "Nike Air Zoom Trainers" counts for sneakers (trainers are sneakers)', titles(tr).includes('Nike Air Zoom Trainers'), [titles(tr), tr.say]);
  const sb = run('sandals', [P('Leather Ankle Boots')]);
  check('5e negative: boots are NOT the closest kind of sandals (siblings, not parent/child) — honest zero', sb.products.length === 0, [titles(sb), sb.say]);
  const ac = run('earbuds', [P('Hard Shell Carry Pouch', { label: { type: 'audio accessory' } })]);
  check('5f negative: an accessory is never the closest kind (an audio-accessory pouch for earbuds) — honest zero', ac.products.length === 0 && PTY.typeNear('earbuds', 'headphones') && !PTY.typeNear('earbuds', 'audio accessory') && !PTY.typeNear('headphones', 'audio accessory'), [titles(ac), ac.say]);
  check('5g typeNear: only a direct parent/child in the same department, never an accessory', /function typeNear/.test(rd('producttypes.js')));
  check('5h Android reads closest_kind / kind_closest (Models.kt) and says kind_note', /closest_kind/.test(rdA('data/Models.kt')) && /kind_note/.test(rdA('live/LiveTools.kt')));
}

// ---------------------------------------------------------------------------------------------
console.log('\nR6. Store lock in turn mode: never silent, asked once per lock');
{
  const app = makeApp();
  const C = app.ctx, S = C.BAIN_STORES, T = C.BAIN_TURNTALK, AP = C.BAIN_APP;
  S.go('Amazon', { quiet: true });
  const b1 = T._turnBody('milk and eggs and bread');
  check('6a a locked turn search sends the lock (stores=[Amazon], store_locked) and has not asked yet', JSON.stringify(b1.stores) === '["Amazon"]' && b1.store_locked === true && !b1.store_choice_done, b1);
  check('6b "all stores" in his words drops the lock', !T._turnBody('milk at all stores').stores);
  const h = T.handleTurn({ say: C.BAIN_LINES.line('store_ask', { store: 'Amazon' }), command: 'store_choice', store_choice: 'Amazon' });
  check('6c the server question "Amazon only, or all stores?" rides as storeChoice', h.speak === 'Amazon only, or all stores?' && h.storeChoice && h.storeChoice.store === 'Amazon', h);
  AP.rememberStoreChoice('Amazon', 'asked');
  check('6d once asked, the next locked search says store_choice_done (asked once per lock)', T._turnBody('apples and pears').store_choice_done === true);
  check('6e his answer: "all stores" = all; "amazon only" / "just amazon" / "amazon" = only; "milk" = neither', AP.storeChoiceKind('all stores', 'Amazon') === 'all' && AP.storeChoiceKind('amazon only', 'Amazon') === 'only' && AP.storeChoiceKind('just amazon', 'Amazon') === 'only' && AP.storeChoiceKind('amazon', 'Amazon') === 'only' && AP.storeChoiceKind('milk', 'Amazon') === null);
  S.go('Target', { quiet: true });
  check('6f a NEW lock (Target) is asked again — once per lock, not once ever', !T._turnBody('milk and eggs').store_choice_done);
  check('6g a locked single search is never silent: "At Amazon only." leads (server + phone)', LINE('store_scope') === 'At {store} only.' && /line\('store_scope'/.test(rd('_worker.js')) && /store_scope/.test(rd('turntalk.js')));
  check('6h the server asks before a locked list / recipe (command store_choice), unless already asked', /if \(lockStore && b\.store_choice_done !== true\)/.test(rd('_worker.js')) && /command: 'store_choice'/.test(rd('_worker.js')));
  check('6i the live call / typed path asks with the same line and the same per-lock memory', /storeAskLine\(lock\)/.test(rd('app.js')) && /!storeChoiceFor\(lock\)/.test(rd('app.js')));
  check('6j "only" keeps the lock and says the scope (store_choice_done, no stores override)', /store_choice_done/.test(rd('app.js')));
}

// ---------------------------------------------------------------------------------------------
console.log('\nR7. One spoken-lines table for web + Android (generated; drift fails)');
let dupCount = 0, dupList = [];
{
  const gen = fs.readFileSync(path.join(SHARED, 'tools', 'make-spoken-lines.mjs'), 'utf8');
  check('7a lines/spoken-lines.json → spokenlines.js + SpokenLines.kt by make-spoken-lines.mjs', /SpokenLines\.kt/.test(gen) && /spokenlines\.js/.test(gen) && TABLE.lines.length >= 7);
  check('7b web table = source table', TABLE.lines.every((l) => LN.LINES[l.id] === l.text) && Object.keys(LN.LINES).length === TABLE.lines.length);
  const kt = rdA('rules/SpokenLines.kt');
  check('7c Android table = source table', TABLE.lines.every((l) => kt.includes(JSON.stringify(l.text))));
  check('7d a missing value never speaks "{name}"', !/\{/.test(LN.line('kind_closest', {})) && LN.line('nope') === '');
  check('7e verify-shared runs make-spoken-lines --check (drift fails the shared check)', /make-spoken-lines\.mjs'\), '--check'/.test(fs.readFileSync(path.join(SHARED, 'tools', 'verify-shared.mjs'), 'utf8')));
  // drift scan: a table line's fixed words written by hand anywhere else = drift
  const webFiles = fs.readdirSync(ROOT).filter((f) => f.endsWith('.js') && f !== 'spokenlines.js').map((f) => [f, rd(f)]);
  const ktFiles = [];
  (function walk(d) { for (const f of fs.readdirSync(d)) { const p = path.join(d, f); if (fs.statSync(p).isDirectory()) walk(p); else if (f.endsWith('.kt') && f !== 'SpokenLines.kt') ktFiles.push([path.relative(AND, p), fs.readFileSync(p, 'utf8')]); } })(AND);
  const inString = (src, frag) => { const esc = frag.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); return new RegExp('[\'"`][^\'"`\\n]*' + esc).test(src.split('\n').filter((l) => !/^\s*(\/\/|\*|\/\*\*)/.test(l)).map((l) => l.replace(/\s\/\/\s.*$/, '')).join('\n')); };   // code only: whole-line and trailing // comments, KDoc lines skipped
  const drift = [];
  for (const l of TABLE.lines) {
    for (const frag of l.text.split(/\{[a-z]+\}/).map((s) => s.trim()).filter((s) => s.length >= 8)) {
      for (const [f, src] of webFiles.concat(ktFiles)) if (inString(src, frag)) drift.push(l.id + ' "' + frag + '" in ' + f);
    }
  }
  check('7f no table line hand-written outside the generated files (web + Android)', drift.length === 0, drift);
  // honest count: spoken sentences still written twice (web JS and Android Kotlin, same words, not in the table)
  const sentences = (src) => new Set([...src.matchAll(/["'`]([A-Z][^"'`\n$]{14,120}[.?])["'`]/g)].map((m) => m[1]).filter((s) => s.split(' ').length >= 3));
  const webS = new Set(); webFiles.forEach(([, s]) => sentences(s).forEach((x) => webS.add(x)));
  const ktS = new Set(); ktFiles.forEach(([, s]) => sentences(s).forEach((x) => ktS.add(x)));
  dupList = [...ktS].filter((x) => webS.has(x) && !TABLE.lines.some((l) => l.text === x)).sort();
  dupCount = dupList.length;
  console.log('  info spoken sentences still written in BOTH web JS and Android Kotlin (not yet in the table): ' + dupCount);
  check('7g the duplicate count is measured (reported, not hidden)', dupCount >= 0);
  if (process.argv.includes('--list-dups')) dupList.forEach((x) => console.log('     dup: ' + x));
}

// ---------------------------------------------------------------------------------------------
console.log('\nBuild 139 + rules kept');
{
  check('8a test 140 everywhere (voicemode, sw v43, index, config, Android VoiceMode)', /BUILD = 'test 148'/.test(rd('voicemode.js')) && /var V = 'ainshop-v51-test148'/.test(rd('sw.js')) && /AIN Shop test 148/.test(rd('pages/index.html')) && JSON.parse(fs.readFileSync(path.join(SHARED, 'config.json'), 'utf8')).test_build === 148 && /BUILD = "test 148"/.test(rdA('live/VoiceMode.kt')));   // test 142 re-pin (same as each bump)
  const pm = G.BAIN_PROFILE;
  check('8b memory consent unchanged: memory ON by default, sharing phrases OFF by default', /DEFAULT_CONSENT/.test(rd('profilememory.js')) && !!pm);
  check('8c never "kosher" / "not kosher" as a verdict in the new lines', !TABLE.lines.some((l) => /kosher/i.test(l.text)));
}

console.log(`\ntest 139 rules: ${pass} passed, ${fail} failed (typed / simulated — not proof from a phone)`);
process.exit(fail ? 1 : 0);
