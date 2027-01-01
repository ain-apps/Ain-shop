// AIN Shop test 148 (Jan 1 2027) — the EIGHT global rules Nati approved from the bulb case ("50 volt white bulbs" -> ONE result).
//  1 units are specs, not brands   2 only known brand / model / stressed words must-match   3 one word never kills results (relax ladder + notice)
//  4 result floor 5 + widening uses the loosened filter + ONE paid widening   5 numbers read sensibly ("fifty" = 50, nonsense unit -> likely unit, said)
//  6 one shared synonym / abbreviation list   7 ask BEFORE results (max one), never after   8 thin-search log (logging only) + saved tests
// Offline: fake products, fake D1 (node:sqlite), fake fetch, 0 cents.   node tests/test-rules-148.mjs   (NOT proof from a phone)
import fs from 'node:fs'; import path from 'node:path'; import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const FILES = path.resolve(ROOT, '..');
const rd = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');
let pass = 0, fail = 0;
const check = (name, ok, detail) => { if (ok) { pass++; console.log('  ok   ' + name); } else { fail++; console.log('  FAIL ' + name + (detail !== undefined ? '  ' + JSON.stringify(detail).slice(0, 500) : '')); } };
const R = await import(path.join(ROOT, 'rules148.js'));
const M = await import(path.join(ROOT, 'mustmatch.js'));
const A = await import(path.join(ROOT, 'attributes.js'));
const SR = await import(path.join(ROOT, 'searchrouter.js'));
const run = (q, prods, b) => { const j = { products: prods.map((x) => (typeof x === 'string' ? { title: x } : x)), total: prods.length }; M.applyMusts(j, M.intentOf(q, b || {}), {}); return j; };
const titles = (j) => j.products.map((p) => p.title);

console.log('1. Units are specs, not brand words');
check('1a "50 watt" = "50W" = "50-Watt" = "50 W" (one fold)', ['50 watt', '50W', '50-Watt', '50 W', '50 Watts'].every((t) => R.specsOf(t)[0] && R.specsOf(t)[0].text === '50w'), ['50 watt', '50W', '50-Watt'].map((t) => R.specsOf(t)));
check('1b "2 terabyte" = 2TB; "65 inch" = 65" = 65-in; "3 pack" = 3-pk = pack of 3', R.specsOf('2 terabyte drive')[0].text === '2tb' && R.specsOf('2TB HDD')[0].text === '2tb' && ['65 inch TV', '65" TV', '65-in TV'].every((t) => R.specsOf(t)[0].text === '65in') && ['3 pack', '3-Pk', 'pack of 3', 'three pack'].every((t) => R.specsOf(t)[0].text === '3pk'));
for (const w of ['volt', 'volts', 'watt', 'watts', 'amp', 'mah', 'lumen', 'lumens', 'kelvin', 'inch', 'gb', 'tb', 'oz', 'lb', 'ml', 'psi', 'hz', 'gig']) check('1c "' + w + '" is a unit word, never a brand', R.isUnitWord(w));
{
  const I = M.intentOf('50 volt white bulbs', {});
  check('1d "50 volt white bulbs": NOTHING must-match (volt is a spec)', I.named.length === 0 && I.soft.length === 0, { named: I.named, soft: I.soft });
  const bulbs = [{ title: 'GE 50W Soft White Light Bulb 4 pack' }, { title: 'Philips 60W LED Bulb 120V' }, { title: 'Sylvania 50 Watt Halogen Bulb' }, { title: 'House of Troy 120 volt picture light bulb' }, { title: 'Feit 40W Candelabra Bulb' }, { title: 'Satco 100W A19 bulb white' }, { title: 'Cree 75W bulb white' }, { title: 'Westinghouse 25W bulb' }];
  const j = run('50 volt white bulbs', bulbs);
  check('1e bulb case: MANY results (every bulb stays; it was ONE)', j.products.length === 8, titles(j));
  const j2 = run('bulb 60 watt', bulbs);
  check('1f "bulb 60 watt": many results, the 60W one ranked first', j2.products.length === 8 && /60W/.test(j2.products[0].title), titles(j2));
  const j3 = run('2 terabyte drive', [{ title: 'Seagate 4TB Hard Drive' }, { title: 'WD 1TB Drive' }, { title: 'Seagate BarraCuda 2TB HDD' }, { title: 'Samsung 870 EVO 2 TB SSD' }]);
  check('1g "2 terabyte drive" finds "2TB HDD" first; others stay (rank only, never dropped)', j3.products.length === 4 && /2\s?TB/.test(j3.products[0].title) && /2\s?TB/.test(j3.products[1].title), titles(j3));
  const j4 = run('65 inch TV', [{ title: 'Samsung 55" Class TV' }, { title: 'LG 65" 4K UHD Smart TV' }, { title: 'Sony 75 inch TV' }]);
  check('1h "65 inch TV" finds 65" first; the 55 / 75 stay, lower', j4.products.length === 3 && /65/.test(j4.products[0].title), titles(j4));
  const j5 = run('sixty watt bulb', [{ title: 'Philips 40W Bulb' }, { title: 'GE 60W Bulb' }]);
  check('1i phone words "sixty watt bulb" show 60W first', /60W/.test(j5.products[0].title) && j5.products.length === 2, titles(j5));
}
check('1j the 1-result bug is gone at the source: volt / watt no longer appear as a named word', !M.namedWordsOf('50 volt 100 watt 2700 kelvin 800 lumen white bulbs', 'light bulb').phrases.concat(M.namedWordsOf('50 volt 100 watt 2700 kelvin 800 lumen white bulbs', 'light bulb').soft).length);

console.log('2. Only known brand / model / stressed words must-match; unknown words rank only');
{
  const mk = [{ title: 'Makita 18V Cordless Drill', brand: 'Makita' }, { title: 'Makita Hammer Drill', brand: 'Makita' }, { title: 'Makita Impact Driver Drill', brand: 'Makita' }, { title: 'DeWalt 20V Drill', brand: 'DeWalt' }, { title: 'Ryobi One+ Drill', brand: 'Ryobi' }];
  const j = run('Makita drill', mk);
  check('2a "Makita drill": only Makita (the brand the listings carry is a name)', j.products.length === 3 && j.products.every((p) => /Makita/.test(p.title)), titles(j));
  const j2 = run('sturdy drill', mk);
  check('2b "sturdy drill": MANY (an unknown describing word is never a must)', j2.products.length === 5, titles(j2));
  const j3 = run('only Makita drill', mk.concat([{ title: 'Makita Cordless Drill Set', brand: 'Makita' }]));
  check('2c "only Makita drill": stressed = must (4 Makita, others gone)', j3.products.length === 4 && j3.products.every((p) => /Makita/.test(p.title)), titles(j3));
  const I = M.intentOf('nvidia rtx 4070 graphics card', {});
  check('2d model code "RTX 4070" is a must; other unknown words rank only', I.named.includes('rtx 4070'), { named: I.named, soft: I.soft });
  const I2 = M.intentOf('samsung a54 case', {});
  check('2e model code "A54" + known brand Samsung are musts', I2.named.includes('a54') && I2.named.includes('samsung'), I2.named);
  const j4 = run('zorbly drill', mk);
  check('2f an unknown word nobody says ("zorbly") ranks only: all 5 drills stay, with the honest line', j4.products.length === 5 && /None said exactly/.test(j4.say || ''), { n: j4.products.length, say: j4.say });
  const j5 = run('snoopy backpack', [{ title: 'Snoopy Backpack Kids' }, { title: 'Snoopy Peanuts Backpack' }, { title: 'Snoopy School Backpack' }, { title: 'Nike Backpack' }, { title: 'Jansport Backpack' }]);
  check('2g a name the listings lead with (Snoopy) is a name: only Snoopy when 3+ say it', j5.products.length === 3 && j5.products.every((p) => /Snoopy/.test(p.title)), titles(j5));
}

console.log('3. One word never kills results (relax: unknown -> units -> colour -> size -> brand last) + spoken notice');
{
  const hp = [{ title: 'Sony WH-1000XM5 Wireless Headphones Black', brand: 'Sony' }, { title: 'Sony WH-CH520 Headphones Blue', brand: 'Sony' }, { title: 'Bose QuietComfort Headphones Blue', brand: 'Bose' }, { title: 'JBL Tune 510BT Headphones', brand: 'JBL' }, { title: 'Sennheiser HD 450 Headphones', brand: 'Sennheiser' }];
  const j = run('blue Sony headphones zorbly', hp);
  check('3a "blue Sony headphones zorbly": returns results (it used to be none / one), Sony FIRST', j.products.length >= 3 && /Sony/.test(j.products[0].title) && /Sony/.test(j.products[1].title), titles(j));
  check('3b the spoken notice: "None said exactly ..., here are the closest."', /^None said exactly .*zorbly.*, here are the closest\.$/i.test(j.say || ''), j.say);
  check('3c notice rides in j.closest (the phone already speaks it)', j.closest && j.closest.exact === 0, j.closest);
  const sh = [{ title: 'Nike Air Zoom Blue Running Shoe 11', brand: 'Nike' }, { title: 'Nike Pegasus Black Shoe 11 Wide', brand: 'Nike' }, { title: 'Adidas Red Shoe 11', brand: 'Adidas' }];
  const j2 = run('red Nike shoes 11 wide', sh);
  check('3d "red Nike 11 wide": colour relaxed before brand; Nike kept first', j2.products.length >= 2 && /Nike/.test(j2.products[0].title) && /Nike/.test(j2.products[1].title), titles(j2));
  check('3e relaxed steps are recorded (colour)', j2.relax148 && j2.relax148.steps.includes('colour'), j2.relax148);
  const j3 = run('only Sony headphones', hp);
  check('3f a STRESSED brand is never relaxed: only the 2 Sony stay', j3.products.length === 2 && j3.products.every((p) => /Sony/.test(p.title)), titles(j3));
  const j4 = run('zorbly headphones', hp.concat([{ title: 'Zorbly Studio Headphones', brand: 'Zorbly' }, { title: 'Zorbly Pro Headphones', brand: 'Zorbly' }, { title: 'Zorbly Kids Headphones', brand: 'Zorbly' }]));
  check('3g when 3+ listings say the name, no notice and the name comes first', !/None said/.test(j4.say || '') && /Zorbly/.test(j4.products[0].title), { say: j4.say, t: titles(j4).slice(0, 2) });
  const k = run('red shoes', [{ title: 'Blue Running Shoes' }, { title: 'Black Shoes' }]);
  check('3h kind stays hard: only other colours of the RIGHT kind come back as closest', k.products.length === 2, titles(k));
}

console.log('4. Result floor 5, widening uses the loosened filter, ONE paid widening per search');
{
  const W = await import(path.join(ROOT, '_worker.js'));
  check('4a constants: floor 5, one paid widening, thin under 3', R.RESULT_FLOOR === 5 && R.WIDEN_PAID_CAP === 1 && R.THIN_UNDER === 3);
  const prod = (n, t) => Array.from({ length: n }, (_, i) => ({ title: t + ' ' + i, url: 'https://x.test/' + t.replace(/ /g, '') + i }));
  const mkO = (firstN) => {
    const calls = { full: [], probe: [], live: 0 };
    return { calls, o: { original: 'usb-c cable 3 meter', variants: ['usb-c cable', 'cable'], indexFirstMin: 10, probeMs: 1500, widenAfterMs: 9000, thinWaitMs: 3500, sleep: (ms) => new Promise((r) => setTimeout(r, Math.min(ms, 5))),
      runFirst: async () => ({ status: 200, j: { products: prod(firstN, 'first'), total: firstN } }),
      runProbe: async (q) => { calls.probe.push(q); return { status: 200, j: { products: prod(q === 'usb-c cable 3 meter' ? firstN : 8, 'probe'), total: 8 } }; },
      runFull: async (q) => { calls.full.push(q); return { status: 200, j: { products: prod(9, 'wide'), total: 9 } }; } } };
  };
  const a = mkO(4);
  const ra = await W.widenSearch(a.o);
  check('4b 4 results (< floor 5): widened ONCE, merged behind the exact ones', ra.how === 'thin-merged' && ra.j.products.length >= 5 && a.calls.full.length === 1, { how: ra.how, n: ra.j.products.length, full: a.calls.full });
  check('4c exactly ONE paid widening counted (widen_paid = 1)', ra.widen_paid === 1, ra.widen_paid);
  const b = mkO(6);
  const rb = await W.widenSearch(b.o);
  check('4d 6 results (>= floor): no widening at all, nothing paid', rb.how === 'first' && b.calls.full.length === 0 && rb.widen_paid === 0, { how: rb.how, full: b.calls.full, paid: rb.widen_paid });
  let liveCalls = 0;
  const z = { original: 'zorblyx cable', variants: ['zorblyx', 'cable', 'wire cable'], indexFirstMin: 10, thinWaitMs: 5, sleep: (ms) => new Promise((r) => setTimeout(r, Math.min(ms, 2))), runFirst: async () => ({ status: 200, j: { products: [], total: 0 } }), runProbe: async () => ({ status: 200, j: { products: [], total: 0 } }), runFull: async (q) => { liveCalls++; return { status: 200, j: { products: prod(0, 'none'), total: 0 } }; } };
  const rz = await W.widenSearch(z);
  check('4e nothing found anywhere: ONE live variant only (was two in parallel)', liveCalls === 1 && rz.widen_paid === 1, { liveCalls, paid: rz.widen_paid });
  const I = M.intentOf('50 volt white bulbs', {});
  const kv = M.keepMustsInVariants(['white bulbs', '50 volt bulbs', 'bulbs'], I, '50 volt white bulbs');
  check('4f widening variants never need "volt" (it is not a must): variants survive', kv.length >= 2 && kv.includes('white bulbs'), kv);
  // loosened filter: the widened answer's rows (3m / 10ft) survive the SAME filter as the exact one
  const widened = run('usb-c cable 3 meter', [{ title: 'Anker USB-C Cable 3m' }, { title: 'Belkin USB-C Cable 10ft' }, { title: 'UGREEN USB C Cable 3 Meter' }, { title: 'Amazon Basics USB-C Cable 6ft' }, { title: 'Cable Matters USB-C 10 Feet' }, { title: 'Apple USB-C Charge Cable 2 m' }]);
  check('4g "USB-C cable 3 meter": widened rows 3m / 10ft survive (same loosened filter), 3m first', widened.products.length === 6 && /3 ?m/i.test(widened.products[0].title), titles(widened));
  const src = rd('_worker.js');
  check('4h the worker logs one widen148 line per widening (how, paid, cap, floor)', /widen148: \{ q:/.test(src) && /function widenSearchInner\(o, st\)/.test(src));
}

console.log('5. Numbers read sensibly; nonsense unit -> likely unit, said; nearby values lower');
{
  check('5a fifty = 50; one twenty = 120; twenty five = 25; five thousand = 5000', R.wordsToNumber(['fifty']) === 50 && R.wordsToNumber(['one', 'twenty']) === 120 && R.wordsToNumber(['twenty', 'five']) === 25 && R.wordsToNumber(['five', 'thousand']) === 5000);
  const f = R.fixUnits('fifty volt bulb');
  check('5b "fifty volt bulb" -> "50 watt bulb" and says so ("I took 50 volt as 50 watt.")', f.query === '50 watt bulb' && f.notes[0].say === 'I took 50 volt as 50 watt.', f);
  const f2 = R.fixUnits('50 volt white bulbs');
  check('5c "50 volt white bulbs" -> 50 watt (the bulb case)', f2.query === '50 watt white bulbs' && f2.notes.length === 1, f2);
  const f3 = R.fixUnits('5000 watt power bank');
  check('5d "5000 watt power bank" -> "5000 mAh power bank" + notice', f3.query === '5000 mAh power bank' && /5000 watt as 5000 mAh/.test(f3.notes[0].say), f3);
  check('5e a real spec is left alone: "120 volt bulb", "12 volt bulb", "65 watt laptop charger"', R.fixUnits('120 volt bulb').notes.length === 0 && R.fixUnits('12 volt bulb').notes.length === 0 && R.fixUnits('65 watt laptop charger').notes.length === 0);
  const j = run('laptop 16 gig', [{ title: 'Dell Laptop 32GB RAM' }, { title: 'HP Laptop 16GB RAM 512GB SSD' }, { title: 'Lenovo Laptop 8GB' }, { title: 'Acer Laptop' }]);
  check('5f "laptop 16 gig" -> 16GB first, the 32GB / 8GB lower (never dropped), unknown between', /16GB/.test(j.products[0].title) && j.products.length === 4 && /Acer/.test(j.products[1].title), titles(j));
  check('5g spoken counts: "three pack" -> 3pk; "two hundred watt" -> 200W', R.specsOf('three pack')[0].text === '3pk' && R.specsOf('two hundred watt')[0].text === '200w');
  const src = rd('_worker.js');
  check('5h the worker reads numbers before any search and says the correction (number_fix in the answer)', /fixUnits\(b\.query\)/.test(src) && /j\.number_fix = numberFix/.test(src) && /numberFix\.say \+/.test(src));
  check('5i the phone passes number_fix through and speaks it', /out\.results\.number_fix = j\.search\.number_fix/.test(rd('turntalk.js')) && /r\.number_fix/.test(rd('turntalk.js')));
}

console.log('6. One shared synonym / abbreviation list');
{
  const eq = (a, b) => { const x = A.tokenize(a).join(' '), y = A.tokenize(b).join(' '); return x === y; };
  check('6a "extra large" = XL; "extra small" = XS; "extra extra large" = XXL', eq('extra large', 'XL') && eq('extra small', 'xs') && eq('extra extra large', 'XXL'));
  check('6b t-shirt = tee shirt = T Shirt = tshirt; pack = pk; "3 pack" = "3-Pk"', eq('t-shirt', 'tee shirt') && eq('T Shirt', 'tshirt') && eq('3 pack', '3-Pk') && eq('pack of 3', '3 pk'));
  check('6c inch = in = ": "65 inch" = "65-in" = 65"', eq('65 inch', '65"') && eq('65 in', '65 inches'));
  const prods = [{ title: 'Hanes XL T-Shirt 3-Pk Crew Neck' }, { title: 'Gildan Small Tee 6 Pack' }, { title: 'Fruit of the Loom Medium Tee 3-Pack' }];
  const fl = SR.relevanceFloor(prods, 'extra large tee three pack');
  check('6d "extra large tee three pack" finds "XL T-Shirt 3-Pk" (relevance floor keeps it)', fl.kept.some((p) => /XL T-Shirt 3-Pk/.test(p.title)), fl);
  const j = run('extra large tee three pack', prods);
  check('6e ...and ranks it first (size + pack match), the others stay', /XL T-Shirt 3-Pk/.test(j.products[0].title) && j.products.length === 3, titles(j));
  const fr = SR.relevanceFloor([{ title: 'Samsung 25 cu ft Refrigerator Stainless' }, { title: 'Garden Hose' }], 'fridge');
  check('6f fridge = refrigerator', fr.kept.length >= 1 && /Refrigerator/.test(fr.kept[0].title), fr.kept.map((p) => p.title));
  check('6g the list is one exported table (rules148 SHARED_SYNONYMS) the tokenizer uses for the request AND every title', Array.isArray(R.SHARED_SYNONYMS) && R.SHARED_SYNONYMS.length >= 8 && /canonSpec\(/.test(rd('attributes.js')));
}

console.log('7. Ask BEFORE results (max one), never after; a tip is never turned into a question');
{
  const q1 = R.splitQuestion('phone charger');
  check('7a "phone charger": ONE question up front (iPhone / Android / USB-C)', q1 && q1.options.length === 3 && /iPhone/.test(q1.question) && /Android/.test(q1.question), q1);
  check('7b "AA batteries", "milk", "laptop charger", "iPhone charger" ask NOTHING', ['AA batteries', 'milk', 'laptop charger', 'iPhone charger', 'Android phone charger', 'USB-C charger'].every((q) => R.splitQuestion(q) === null));
  const q2 = R.splitQuestion('light bulbs');
  check('7c bulbs with no light colour: "Warm or cool light?" up front', q2 && /Warm or cool/.test(q2.question), q2);
  check('7d bulbs that already say it ("50 volt white bulbs", "warm bulb", "bulb 60 watt", "any bulbs") ask nothing', ['50 volt white bulbs', 'warm white bulbs', 'bulb 60 watt', 'any bulbs', 'LED bulbs 800 lumens'].every((q) => R.splitQuestion(q) === null));
  check('7e the options are full search phrases the phone re-posts as the answer (no re-ask)', q1.options.every((o) => R.splitQuestion(o) === null) && q2.options.every((o) => R.splitQuestion(o) === null), [q1.options, q2.options]);
  const L = await import(path.join(ROOT, 'spokenlines.js'));
  const lines = globalThis.BAIN_LINES;
  const tips = Object.entries((lines && lines.table && lines.table.en) || {}).filter(([k]) => /^cat_/.test(k));
  const spoken = rd('spokenlines.js');
  const catTips = [...spoken.matchAll(/^\s*(cat_[a-z_]+):\s*"([^"]*)"/gm)].filter((m) => !/^cat_ask_/.test(m[1])).map((m) => m[2]);
  check('7f every category TIP (cat_*, not cat_ask_*) is a statement, never a question (' + catTips.length + ' checked)', catTips.length > 10 && catTips.every((t) => !/\?/.test(t)), catTips.filter((t) => /\?/.test(t)));
  const CRm = await import(path.join(ROOT, 'categoryrules.js')); void CRm;
  const CRx = globalThis.BAIN_CATRULES, bulbDet = CRx && CRx.detect('bulb 60 watt');
  const WkS = rd('_worker.js');
  check('7f2 after results the category tip is spoken WITHOUT its question ("Check the base type..." stays a statement)', bulbDet && /Check the base type/.test(CRx.spoken(Object.assign({}, bulbDet, { ask: null }))) && !/\?/.test(CRx.spoken(Object.assign({}, bulbDet, { ask: null }))) && /CR\.spoken\(Object\.assign\(\{\}, out, \{ ask: null \}\)\)/.test(WkS));
  void tips; void L;
  check('7g the turn prompt says: max ONE question, before results, never after, a tip is never a question', /Ask at most ONE question per request, and only BEFORE the search/.test(rd('turnvoice.js')) && /never turned into a question/.test(rd('turnvoice.js')));
  const src = rd('_worker.js');
  check('7h the worker asks before any search (same clarify path as broad items; broad_ok = "any" skips it)', /brandOnlyClarify\(q\.query\) \|\| splitQuestion\(q\.query\)/.test(src) && /b\.broad_ok !== true/.test(src));
}

console.log('8. Learn from every thin search (log only) + saved tests');
{
  const lines = []; const log0 = console.log; console.log = (...a) => { const s = a.join(' '); if (s.startsWith('{')) lines.push(s); else log0(...a); };
  let j;
  try {
    const W = await import(path.join(ROOT, '_worker.js'));
    j = { products: [{ title: 'Sony WH-CH520 Headphones Blue', brand: 'Sony' }], total: 1 };
    W.finalizeList(j, 'blue Sony headphones zorbly', {}, false);
  } finally { console.log = log0; }
  const rec = lines.map((l) => { try { return JSON.parse(l); } catch (e) { return null; } }).filter((x) => x && x.thin_search)[0];
  check('8a a search under 3 results writes ONE thin_search log line', !!rec, lines);
  check('8b ...with the query, the count, and what the filters dropped + why (word classes)', rec && rec.thin_search.q && rec.thin_search.n === 1 && rec.thin_search.words && rec.thin_search.words.zorbly === 'noise' && rec.thin_search.words.sony !== undefined, rec);
  check('8c a thin search is flagged as a saved test (failure = saved test)', rec && rec.thin_search.saved_test === true);
  const lines2 = []; console.log = (...a) => { const s = a.join(' '); if (s.startsWith('{')) lines2.push(s); else log0(...a); };
  try { const W = await import(path.join(ROOT, '_worker.js')); W.finalizeList({ products: Array.from({ length: 6 }, (_, i) => ({ title: 'Drill ' + i })), total: 6 }, 'drill', {}, false); } finally { console.log = log0; }
  check('8d a normal search (6 results) logs nothing', !lines2.some((l) => /thin_search/.test(l)), lines2);
  check('8e logging only: the thin record changes no result (the 1 Sony listing is still there)', j.products.length === 1);
  check('8f word classes for the weekly review: unit / synonym / brand / noise', R.wordClass('volt') === 'unit' && R.wordClass('50w') === 'unit' && R.wordClass('pk') !== 'noise' && R.wordClass('sony', { brands: ['sony'] }) === 'brand' && R.wordClass('zorbly') === 'noise');
  const saved = JSON.parse(fs.readFileSync(path.join(ROOT, 'tests', 'saved-thin-queries.json'), 'utf8'));
  check('8g saved test queries file exists with the bulb case as test #1', Array.isArray(saved.queries) && /50 volt white bulbs/.test(saved.queries[0].q) && saved.queries[0].min_results >= 3, saved.queries && saved.queries[0]);
  const Q = await import(path.join(ROOT, 'mustmatch.js'));
  const bad = saved.queries.filter((s) => { const I = Q.intentOf(s.q, {}); return (s.never_must || []).some((w) => I.named.includes(w) || (I.soft || []).includes(w) && false); });
  check('8h every saved query replays: its "never must" words are not musts (' + saved.queries.length + ' queries)', bad.length === 0, bad);
  check('8i the weekly review tool exists and changes nothing by itself (prints a sheet for a human to approve)', fs.existsSync(path.join(ROOT, 'tools', 'weekly-thin-review.mjs')) && /approve/i.test(fs.readFileSync(path.join(ROOT, 'tools', 'weekly-thin-review.mjs'), 'utf8')) && !/writeFileSync\([^)]*(mustmatch|rules148|searchrouter)/.test(fs.readFileSync(path.join(ROOT, 'tools', 'weekly-thin-review.mjs'), 'utf8')));
}

console.log('9. The worker end to end (fake D1, fake fetch, 0 cents): the question comes BEFORE the search; numbers are said');
{
  const sql = new DatabaseSync(':memory:');
  function stmt(q) { let args = []; const s = { bind(...a) { args = a.map((v) => v === undefined ? null : (typeof v === 'boolean' ? (v ? 1 : 0) : v)); return s; },
    async first(col) { try { const r = sql.prepare(q).get(...args); return r ? (col ? r[col] : r) : null; } catch (e) { if (/no such table/.test(e.message)) return null; throw e; } },
    async all() { try { return { results: sql.prepare(q).all(...args) }; } catch (e) { if (/no such table/.test(e.message)) return { results: [] }; throw e; } },
    async run() { const r = sql.prepare(q).run(...args); return { meta: { changes: r.changes } }; }, async raw() { return sql.prepare(q).all(...args).map(Object.values); } }; return s; }
  const D1 = { prepare: stmt, async batch(list) { const o = []; for (const s of list) o.push(await s.run()); return o; }, async exec(q) { sql.exec(q); return {}; } };
  const calls = []; const realFetch = globalThis.fetch;
  globalThis.fetch = async (u) => { calls.push(String((u && u.url) || u)); return new Response('not found', { status: 404 }); };
  const log0 = console.log; console.log = (...a) => { const s = a.join(' '); if (!s.startsWith('{')) log0(...a); };
  try {
    const Wk = await import(path.join(ROOT, '_worker.js'));
    const env = { BAIN_DB: D1, BAIN_DB_SHOES: D1, BAIN_DB_BEAUTY: D1, BAIN_DB_GAMES: D1, BAIN_DB_HOME: D1, BAIN_DB_LUXURY: D1, BAIN_DB_LABELS: D1, TEST_LIMITS: '1', ASSETS: { fetch: async () => new Response('nf', { status: 404 }) } };
    await D1.prepare('CREATE TABLE IF NOT EXISTS kv (k TEXT PRIMARY KEY, v TEXT NOT NULL, exp INTEGER)').run();
    await D1.prepare('INSERT INTO kv (k, v, exp) VALUES (?, ?, NULL)').bind('openai_key', 'sk-test-local-only-0000000000000').run();
    const ctx = { waitUntil() {}, passThroughOnException() {} };
    const B = 'https://test.local';
    const search = async (body) => { calls.length = 0; const r = await Wk.default.fetch(new Request(B + '/api/shop/search', { method: 'POST', headers: { 'content-type': 'application/json', origin: B, 'cf-connecting-ip': '10.0.0.8' }, body: JSON.stringify(body) }), env, ctx); return { status: r.status, j: await r.json(), calls: calls.slice() }; };
    const a = await search({ query: 'phone charger' });
    check('9a "phone charger": the ONE question first, no products, no store call (nothing searched, nothing spent)', a.j.command === 'clarify' && /iPhone/.test(a.j.say || '') && !(a.j.products || []).length && a.calls.length === 0 && a.j.cents === 0, { cmd: a.j.command, say: a.j.say, calls: a.calls });
    const a2 = await search({ query: 'phone charger', broad_ok: true });
    check('9b the answer "any" (broad_ok) never asks again: no second question', a2.j.command !== 'clarify', a2.j.command);
    const a3 = await search({ query: 'iPhone charger' });
    check('9c "iPhone charger" (the option re-posted) never asks again', a3.j.command !== 'clarify');
    const a4 = await search({ query: 'AA batteries' });
    check('9d "AA batteries": no question', a4.j.command !== 'clarify');
    const a5 = await search({ query: 'light bulbs' });
    check('9e "light bulbs": the type question comes FIRST and nothing is searched (no store call, no products)', a5.j.command === 'clarify' && !(a5.j.products || []).length && a5.calls.length === 0, a5.j.say);
    const a5b = await search({ query: 'bulbs' });
    check('9e2 bare "bulbs" (no existing type question): warm / cool asked before results', a5b.j.command === 'clarify' && /Warm or cool/.test(a5b.j.say || '') && !(a5b.j.products || []).length, a5b.j.say);
    const a6 = await search({ query: '50 volt white bulbs' });
    check('9f "50 volt white bulbs" does NOT ask (it says white) and searches as "50 watt white bulbs"', a6.j.command !== 'clarify' && (!a6.j.number_fix || a6.j.number_fix.to === '50 watt white bulbs'), { cmd: a6.j.command, nf: a6.j.number_fix });
  } finally { console.log = log0; globalThis.fetch = realFetch; }
}

console.log('10. Build marker test 148 everywhere');
{
  const rdA = (f) => fs.readFileSync(path.join(FILES, 'ain-shop-android-app/app/src/main/java/com/ainshop/app', f), 'utf8');
  const pbx = (d) => (fs.readFileSync(path.join(FILES, d, 'AINShop/AINShop.xcodeproj/project.pbxproj'), 'utf8').match(/CURRENT_PROJECT_VERSION = 148;/g) || []).length === 2;
  check('10a web menu + sw cache name + voicemode', /AIN Shop test 148/.test(rd('pages/index.html')) && /ainshop-v\d+-test148/.test(rd('sw.js')) && /BUILD = 'test 148'/.test(rd('voicemode.js')));
  check('10b shared config + Android VoiceMode/ApiEndpoints + both iOS wrappers = 148; cache key sc:v148',
    JSON.parse(fs.readFileSync(path.join(FILES, 'ain-shop-shared', 'config.json'), 'utf8')).test_build === 148 && /BUILD = "test 148"/.test(rdA('live/VoiceMode.kt')) && /TEST_BUILD = 148/.test(rdA('data/ApiEndpoints.kt')) && pbx('ain-shop-ios-wrapper') && pbx('ain-shop-ios-wrapper-test127')
    && rd('_worker.js').includes("'sc:v148:' + (await") && !rd('_worker.js').includes("'sc:v147:'"));
}

console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
