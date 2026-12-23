// Phase 2 (Dec 22, 2026) — whole-sentence recognition + brand/item/size search.
// Nati's test: "Sam Edelman shoes size 10" was searched as "sam" x2, "edelman",
// "edelman set", "sam edelman shoes", "sam edelman size 10"; socks as "socks size
// 12" / "men socks size 12". General rules (wholeitem.js, searchrouter.wholeItemGate,
// turntalk/ai/app wiring, worker turn rewrite) — never Sam-Edelman-only.
// Run: node tests/test-whole-item.mjs   (from ain-shop-claude-fix1/)
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
import { makeApp } from './lib-fakeapp.mjs';
import * as R from '../searchrouter.js';
import * as W from '../_worker.js';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (f) => fs.readFileSync(path.join(root, f), 'utf8');
const realLog = console.log;
console.log = (...a) => { if (typeof a[0] === 'string' && a[0].startsWith('{"dept_guard"')) return; realLog(...a); };
let pass = 0, fail = 0;
const check = (id, cond, extra) => { if (cond) { pass++; console.log('  ok   ' + id); } else { fail++; console.log('FAIL ' + id + (extra !== undefined ? '  ' + JSON.stringify(extra).slice(0, 300) : '')); } };

const ctx = {}; ctx.globalThis = ctx; vm.createContext(ctx); vm.runInContext(read('wholeitem.js'), ctx);
const WI = ctx.BAIN_WHOLEITEM;
const T = (arr) => arr.map(([text, at]) => ({ text, at }));

console.log('A. unfinished sentences (isFragment)');
for (const t of ['sam', 'Sam.', 'find me sam', 'steve', 'calvin', 'I want', 'find me', 'socks size', 'red shoes and', 'tommy', 'the north', 'michael', 'sam edelman shoes size', 'new'])
  check('A frag   "' + t + '"', WI.isFragment(t) === true);
for (const t of ['sam edelman', 'sam edelman shoes size 10', 'Sam Edelman shoes, size 10.', 'socks size 12', 'men socks size 12', 'new balance', 'yes', 'no', 'stop', 'next', 'number two', 'the second one',
  'calvin klein jeans', 'red shoes', 'milk', 'socks', 'buy it', 'hello', 'steve madden boots size 8', 'shoes', '', 'thank you'])
  check('A whole  "' + t + '"', WI.isFragment(t) === false);
check('A hold is 2.5 s for a piece, 0 for a whole sentence', WI.holdMs('sam') === 2500 && WI.holdMs('sam edelman shoes') === 0);

console.log('B. merging the pieces');
const M = [
  ['sam', 'edelman', 'sam edelman'], ['sam', 'edelman shoes size 10', 'sam edelman shoes size 10'], ['sam edelman', 'sam edelman shoes size 10', 'sam edelman shoes size 10'],
  ['sam edelman', 'edelman shoes', 'sam edelman shoes'], ['socks', 'size 12', 'socks size 12'], ['sam', 'find me edelman shoes', 'sam edelman shoes'],
  ['find me sam', 'sam edelman shoes', 'sam edelman shoes'], ['steve', 'madden boots size 8', 'steve madden boots size 8'], ['red shoes and', 'a blue hat', 'red shoes and blue hat'],
  ['calvin', 'klein jeans size 32', 'calvin klein jeans size 32'], ['new', 'balance sneakers size 11', 'new balance sneakers size 11'],
];
for (const [a, b, want] of M) check('B "' + a + '" + "' + b + '" -> "' + want + '"', WI.merge(a, b) === want, WI.merge(a, b));

console.log('C. a search that is only part of his sentence -> the whole sentence');
const nati = T([['sam', 0], ['edelman', 2000], ['shoes size 10', 4000]]);
check('C sentence of the three pieces = "sam edelman shoes size 10"', WI.sentenceOf(nati, 5000) === 'sam edelman shoes size 10', WI.sentenceOf(nati, 5000));
for (const q of ['sam', 'edelman', 'sam edelman', 'sam edelman shoes', 'sam edelman size 10', 'shoes', 'shoes size 10'])
  check('C "' + q + '" -> whole', WI.wholeQuery(q, nati, 5000) === 'sam edelman shoes size 10', WI.wholeQuery(q, nati, 5000));
const said = T([['I want Sam Edelman shoes size 10 please', 0]]);
check('C one sentence, model searched "sam edelman size 10" -> "sam edelman shoes size 10"', WI.wholeQuery('sam edelman size 10', said, 900) === 'sam edelman shoes size 10', WI.wholeQuery('sam edelman size 10', said, 900));
const GEN = [
  ['find me steve madden boots size 8', 'steve madden', 'steve madden boots size 8'],
  ['new balance sneakers size eleven', 'sneakers', 'new balance sneakers size eleven'],
  ['calvin klein jeans size 32', 'calvin jeans', 'calvin klein jeans size 32'],
  ['men socks size 12', 'socks', 'men socks size 12'],
  ['socks size 12', 'socks size 12', 'socks size 12'],
  ['the north face jacket size large', 'north face jacket', 'north face jacket size large'],
  ['ugg slippers size 7', 'ugg slippers', 'ugg slippers size 7'],
];
for (const [s, q, want] of GEN) check('C general: said "' + s + '", searched "' + q + '" -> "' + want + '"', WI.wholeQuery(q, T([[s, 0]]), 500) === want, WI.wholeQuery(q, T([[s, 0]]), 500));
// never rewrite: a new request, a translated query, a list item, a price phrase, a refinement he did not say
check('C a new request is never rewritten ("lamp" after shoes 20 s ago)', WI.wholeQuery('lamp', T([['red shoes', 0], ['find me a lamp', 20000]]), 21000) === 'lamp');
check('C a word he did not say keeps the query ("nike shoes")', WI.wholeQuery('nike shoes', nati, 5000) === 'nike shoes');
check('C a list item stays one item ("milk" from "milk and eggs")', WI.wholeQuery('milk', T([['milk and eggs', 0]]), 100) === 'milk');
check('C a list item is completed only within its own item', WI.wholeQuery('sam edelman', T([['sam edelman shoes and nike socks', 0]]), 100) === 'sam edelman shoes');
check('C a brand with "and" in the name stays whole', WI.wholeQuery('black and decker', T([['black and decker drill', 0]]), 100) === 'black and decker drill');
check('C a price phrase is not an item word (the price goes as max_price)', WI.wholeQuery('red shoes', T([['find red shoes under 50 dollars', 0]]), 100) === 'red shoes');
check('C a price said in words is not an item word either', WI.wholeQuery('running shoes', T([['find me running shoes under fifty dollars', 0]]), 100) === 'running shoes');
check('C another language (the model translates): never rewritten', WI.wholeQuery('running shoes', T([['נעלי ריצה', 0]]), 100) === 'running shoes');
check('C old turns (2 min+) are not his sentence', WI.wholeQuery('sam', T([['sam edelman shoes', 0]]), 200000) === 'sam');

console.log('D. which-kind answers keep brand / size / men-women');
check('D "dress shoes" keeps Sam Edelman + size 10', WI.keepParts('sam edelman shoes size 10', 'dress shoes') === 'sam edelman dress shoes size 10', WI.keepParts('sam edelman shoes size 10', 'dress shoes'));
check('D "crew socks" keeps men + size 12', WI.keepParts("men's socks size 12", 'crew socks') === 'mens crew socks size 12', WI.keepParts("men's socks size 12", 'crew socks'));
check('D no brand / size -> the option as it is', WI.keepParts('screws', 'wood screws') === 'wood screws');
check('D a size said in words is kept as a number', WI.sizeOf('size ten and a half') === 'size 10 and a half' && WI.sizeOf('size 10') === 'size 10' && WI.sizeOf('socks size twelve') === 'size 12');
check('D multi-word brands are found whole', WI.brandIn('Steve Madden boots') === 'steve madden' && WI.brandIn('the north face jacket') === 'the north face' && WI.brandIn('sam edelman shoes') === 'sam edelman' && WI.brandIn('nike socks') === 'nike' && WI.brandIn('red shoes') === '');
{
  const a = makeApp({ webSpeech: true });
  const TT = a.ctx.BAIN_TURNTALK;
  TT._setPendingClarify({ item: 'shoes', options: ['sneakers', 'dress shoes', 'boots'], said: 'Sam Edelman shoes size 10' }, 'What kind of shoes?');
  const r1 = TT._resolveClarify('dress shoes', TT._pendingClarify());
  check('D turntalk resolver: "dress shoes" -> "sam edelman dress shoes size 10"', r1.resolved === 'sam edelman dress shoes size 10', r1);
  const r2 = TT._resolveClarify('the second one', TT._pendingClarify());
  check('D turntalk resolver: "the second one" keeps brand + size too', r2.resolved === 'sam edelman dress shoes size 10', r2);
  const r3 = TT._resolveClarify('any', TT._pendingClarify());
  check('D "any" still searches the broad item as asked (unchanged)', r3.resolved === 'shoes', r3);
  TT._setPendingClarify({ item: 'screws', options: ['wood screws', 'drywall screws'] }, 'What kind?');
  check('D no said words (old callers) -> unchanged option', TT._resolveClarify('wood', TT._pendingClarify()).resolved === 'wood screws');
}

console.log('E. server: brand + item must match, size ranked first, honest nothing-found');
const P = (titles) => titles.map((t) => (typeof t === 'string' ? { title: t, store: 'Shop' } : Object.assign({ store: 'Shop' }, t)));
{
  const j = W.guardAnswer({ products: P(['Nike Revolution 6 Running Shoes', "Women's Sock Set 6 Pack", 'Sam Edelman Hazel Pointed Toe Pump', 'Sam Edelman Loraine Loafer size 10', 'Edelman Classic Loafer', 'Sam Edelman Petty Dress']), total: 6 }, 'sam edelman shoes size 10');
  const t = j.products.map((p) => p.title);
  check('E Sam Edelman shoes: no Nike, no socks, no other "Edelman", no Sam Edelman dress', !t.some((x) => /Nike|Sock|^Edelman|Dress/.test(x)), t);
  check('E Sam Edelman shoes: both Sam Edelman shoes kept, size 10 first', t[0] === 'Sam Edelman Loraine Loafer size 10' && t.includes('Sam Edelman Hazel Pointed Toe Pump'), t);
  const j2 = W.guardAnswer({ products: P(['Nike Revolution 6 Running Shoes', 'Adidas Grand Court Sneakers']), total: 2 }, 'sam edelman shoes size 10');
  check('E only wrong brands -> nothing read, honest line naming the request', j2.products.length === 0 && j2.nothing_found === true && /couldn't find sam edelman shoes size 10/i.test(j2.say), j2);
  const j3 = W.guardAnswer({ products: P(['Gold Toe Men\'s Crew Socks 6 Pack', 'Nike Air Max Running Shoes', 'Hanes Men\'s Ankle Socks size 10-13']), total: 3 }, 'men socks size 12');
  check('E socks size 12: shoes dropped, socks kept', j3.products.length === 2 && j3.products.every((p) => /Socks/.test(p.title)), j3.products);
  const j4 = W.guardAnswer({ products: P(['Steve Madden Troopa Boot', 'Steve Madden Irenee Sandal', 'Dr. Martens 1460 Boot', 'Steve Madden Crossbody Bag']), total: 4 }, 'steve madden boots size 8');
  check('E Steve Madden boots: only Steve Madden boots (no sandal, no other brand, no bag)', j4.products.map((p) => p.title).join('|') === 'Steve Madden Troopa Boot', j4.products);
  const j5 = W.guardAnswer({ products: P([{ title: 'Fresh Foam 880v14 Running Shoe', brand: 'New Balance' }, { title: 'Pegasus 41', brand: 'Nike' }, { title: 'NewBalance 574 Sneaker' }]), total: 3 }, 'new balance sneakers size 11');
  check('E brand found in the brand field or written joined ("NewBalance")', j5.products.length === 2 && !j5.products.some((p) => p.brand === 'Nike'), j5.products);
  const j6 = W.guardAnswer({ products: P(['Nike Pegasus Running Shoes', 'Asics Gel Kayano Shoes', "Men's Crew Socks"]), total: 3 }, 'running shoes size 10');
  check('E no brand named: every brand of shoes stays, socks dropped', j6.products.length === 2, j6.products);
  const j7 = W.guardAnswer({ products: P(['Silk Necktie Navy', 'Classic Wool Suit size 44R']), total: 2 }, 'men tie');
  check('E unrelated old request unchanged (men tie keeps the tie)', j7.products.some((p) => /Necktie/.test(p.title)), j7.products);
  { const j8 = W.guardAnswer({ products: P(['Teva Sandal', 'Nike Running Shoe', 'Ugg Classic Boot']), total: 3 }, 'shoes'); check('E plain "shoes" keeps every sort of shoe (sandal, boot, running shoe)', j8.products.length === 3, j8.products); }
  check('E kind of "dress shoes" is footwear (last kind word), of "shoe rack" none', R.queryKind('dress shoes') === 'footwear' && R.queryKind('sam edelman shoes size 10') === 'footwear' && R.queryKind('socks size 12') === 'socks');
}

console.log('F. wiring');
{
  const h = read('pages/index.html'), i = (f) => h.indexOf('src="' + f + '"');
  check('F page loads wholeitem.js before turntalk.js and ai.js (app.js only uses it at run time)', i('wholeitem.js') > 0 && i('wholeitem.js') < i('turntalk.js') && i('wholeitem.js') < i('ai.js'));
  check('F offline list has wholeitem.js', /'wholeitem\.js'/.test(read('sw.js')));
  check('F worker turn step keeps the whole sentence (wholeQuery after the parse)', /BAIN_WHOLEITEM[\s\S]{0,200}wholeQuery\(parsed\.args\.query/.test(read('_worker.js')));
  check('F worker guard runs the brand/kind gate', /wholeItemGate\(f0\.kept, query\)/.test(read('_worker.js')));
  check('F searchrouter imports the ONE brand list (wholeitem.js)', /import '\.\/wholeitem\.js'/.test(read('searchrouter.js')));
  check('F typed which-kind answers carry his words (app.js said)', /said: \(j\.query && j\.query\.query\)/.test(read('app.js')));
}

console.log('G. Better live voice (ai.js): pieces held + joined, search completed');
{
  const a = makeApp({ webrtc: true });
  const A = a.ctx.BAIN_AI, st = A._state;
  const sent = [];
  Object.assign(st, { state: 'on', dc: { readyState: 'open', send: (x) => sent.push(JSON.parse(x)) }, speaking: false, responding: false, duplex: 'guarded', hushed: {}, partial: {}, earlyMap: {}, early: null, turns: [] });
  const fin = (id, text) => A._event({ type: 'conversation.item.input_audio_transcription.completed', item_id: id, transcript: text });
  const creates = () => sent.filter((x) => x.type === 'response.create').length;
  fin('u1', 'Sam');
  check('G "Sam" alone: held, nothing asked of the model yet', creates() === 0 && st.heldFrag && st.heldFrag.text === 'Sam', sent.map((x) => x.type));
  a.advance(1200);
  fin('u2', 'Edelman shoes size 10');
  const turnText = sent.filter((x) => x.type === 'conversation.item.create').map((x) => JSON.stringify(x)).join(' ');
  check('G next words joined: the model gets "sam edelman shoes size 10" as ONE turn', creates() === 1 && /sam edelman shoes size 10/i.test(turnText), turnText.slice(0, 300));
  check('G his whole sentence is remembered for the search check', (st.turns || []).some((t) => /sam edelman shoes size 10/i.test(t.text)));
  let asked = null;
  a.ctx.BAIN_APP.search = (args) => { asked = args.query; return Promise.resolve({ products: [], total: 0 }); };
  A._tool('search_products', { query: 'sam edelman size 10' });
  check('G model searched "sam edelman size 10" -> searched "sam edelman shoes size 10"', asked === 'sam edelman shoes size 10', asked);
  A._tool('search_products', { query: 'sam' });
  check('G model searched "sam" -> searched the whole sentence', asked === 'sam edelman shoes size 10', asked);
  // a piece with nothing after it: she asks for the whole thing, never searches it
  sent.length = 0; st.turns = [];
  fin('u3', 'find me steve');
  a.advance(2600);
  const askLine = sent.filter((x) => x.type === 'conversation.item.create').map((x) => JSON.stringify(x)).join(' ');
  check('G "find me steve" + silence: she asks for the whole thing (no search)', /Say the whole thing/.test(askLine) && /Do not search yet/.test(askLine), askLine.slice(0, 300));
  a.advance(3000);
  fin('u4', 'Madden boots size 8');
  const t2 = sent.filter((x) => x.type === 'conversation.item.create').map((x) => JSON.stringify(x)).join(' ');
  check('G his answer within 20 s joins the piece: "steve madden boots size 8"', /steve madden boots size 8/i.test(t2), t2.slice(-300));
}

console.log('H. Cheaper voice (turntalk.js): pieces held 2.5 s, never searched alone');
{
  const a = makeApp({ webSpeech: true });
  const TT = a.ctx.BAIN_TURNTALK;
  TT._setSession({ idleS: 30, idleDefers: 0 });
  check('H "sam" is a piece; "sam edelman shoes size 10" is whole', TT._wiFragment('sam') === true && TT._wiFragment('sam edelman shoes size 10') === false);
  check('H the ask line names what was heard and asks for brand + item', /I heard "sam"\. Say the whole thing, the brand and the item/.test(TT._fragmentAsk('sam')));
  const src = read('turntalk.js');
  check('H handleFinal holds a piece 2.5 s (WHOLE_HOLD_MS) even with no recent partial', /\|\| wiFragment\(text\)\)\)/.test(src) && /WHOLE_HOLD_MS = 2500/.test(src));
  check('H a piece still alone after the hold -> she asks, keeps it 20 s (fragCarry), no search', /fragCarry = \{ text: mine\.text, at: Date\.now\(\) \}; speak\(fragmentAsk\(mine\.text\)\); return;/.test(src) && /Date\.now\(\) - fc\.at < 20000/.test(src));
}

realLog('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
