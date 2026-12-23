// Dec 23 catalog labels: label search rules on a tiny in-memory labels DB
// (same schema as the TEST labels DB). Run: node tests/test-labelsearch.mjs
import { DatabaseSync } from 'node:sqlite';
import { labelsCandidates, labelSearchMode, groupVariants, sponsoredFirst, broadTypes, LABELS_BINDING } from '../labelsearch.js';
import { labelProduct, variantKey } from '../producttypes.js';

let pass = 0, fail = 0;
const ok = (name, cond, extra) => { if (cond) pass++; else { fail++; console.log('FAIL', name, extra !== undefined ? JSON.stringify(extra) : ''); } };

const d = new DatabaseSync(':memory:');
d.exec(`CREATE TABLE lp(rid INTEGER PRIMARY KEY, src_db TEXT, id TEXT, title TEXT, brand TEXT, category TEXT, store TEXT, url TEXT, offers TEXT, type TEXT, type_words TEXT, dept TEXT, gender TEXT, colors TEXT, sizes TEXT, is_set INTEGER, pack INTEGER, price REAL, currency TEXT, in_stock INTEGER, vgroup TEXT, src TEXT, src_dept TEXT, src_gender TEXT, feed TEXT, labeled_at TEXT);
CREATE VIRTUAL TABLE lp_fts USING fts5(title, brand, type_words, category, content='lp', content_rowid='rid', tokenize='porter unicode61 remove_diacritics 2');
CREATE TABLE brands(name TEXT PRIMARY KEY, n INTEGER);`);
const rows = [
  ['Silk Necktie Navy', '', 'Ties', 'Shop A', 1],
  ['Slim Fit Suit with Tie', '', 'Suits', 'Shop A', 1],
  ['Odin Sofa Grey', '', 'Sofas', 'Shop B', 1],
  ['Table Lamp Brass', '', 'Lamps', 'Shop B', 1],
  ['Sam Edelman Nellie Sandals Black - 10', 'Sam Edelman', 'Sandals', 'Shop C', 1],
  ['Sam Edelman Nellie Sandals Black - 9', 'Sam Edelman', 'Sandals', 'Shop C', 1],
  ['Mens Crew Socks', '', 'Socks', 'Shop D', 1],
  ['Womens Ankle Socks', '', 'Socks', 'Shop D', 1],
  ['Pajama Set Blue', '', 'Sleepwear', 'Shop D', 1],
  ['Pajama Top Blue', '', 'Sleepwear', 'Shop D', 1],
  ['Elden Ring', '', 'Software', 'GAMIVO INT', 1],
  ['Gold Band Ring', '', 'Rings', 'Shop E', 1],
  ['Zx-114 B', '', '', 'Shop F', 1],
  ['Watch Gang Pick Watch', '', 'Watch', 'Watch Gang', 1],
];
const ins = d.prepare('INSERT INTO lp(rid,src_db,id,title,brand,category,store,url,offers,type,type_words,dept,gender,colors,sizes,is_set,pack,price,currency,in_stock,vgroup,src) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)');
rows.forEach(([title, brand, category, store, stock], i) => {
  const L = labelProduct({ title, brand, category }, { store, productType: category });
  const url = 'https://example.com/p/' + (i + 1);
  ins.run(i + 1, 'main', String(i + 1), title, brand, category, store, url, JSON.stringify([{ url, store }]), L.type, L.type ? L.type : null, L.dept, L.gender, (L.colors || []).join(','), (L.sizes || []).join(','), L.is_set, L.pack, 10, 'USD', stock, variantKey(title, brand), L.src);
});
d.exec(`INSERT INTO lp_fts(lp_fts) VALUES('rebuild'); INSERT INTO brands VALUES('sam edelman', 2);`);
const db = { prepare(sql) { const st = d.prepare(sql); let a = []; const o = { bind(...x) { a = x; return o; }, async all() { return { results: st.all(...a) }; }, async first() { return st.get(...a) || null; } }; return o; } };
const env = { [LABELS_BINDING]: db };
const S = async (q) => (await labelsCandidates(q, env, 20)) || [];
const titles = (l) => l.map((p) => p.title.replace(/^Sponsored: /, ''));

// switch / undo
ok('no binding = old', labelSearchMode({}, {}) === 'old');
ok('binding = labels', labelSearchMode(env, {}) === 'labels');
ok('SEARCH_MODE old = old (undo)', labelSearchMode(Object.assign({ SEARCH_MODE: 'old' }, env), {}) === 'old');
ok('request search_mode old = old', labelSearchMode(env, { search_mode: 'old' }) === 'old');

// hard type gate
let r = await S("man's tie");
ok('tie: necktie first', titles(r)[0] === 'Silk Necktie Navy', titles(r));
ok('tie: never the suit', !titles(r).includes('Slim Fit Suit with Tie'), titles(r));
r = await S('couch');
ok('couch -> sofa, no lamp', titles(r)[0] === 'Odin Sofa Grey' && !titles(r).includes('Table Lamp Brass'), titles(r));
// brand + size, variants grouped
r = await S('Sam Edelman sandals size 10');
ok('brand: Sam Edelman only', r.length >= 1 && titles(r).every((t) => t.startsWith('Sam Edelman')), titles(r));
// gender
r = await S("men's socks");
ok("men's socks: not women's", titles(r).includes('Mens Crew Socks') && !titles(r).includes('Womens Ankle Socks'), titles(r));
// set vs piece
r = await S('pajama top');
ok('piece asked: no set', !titles(r).includes('Pajama Set Blue'), titles(r));
r = await S('pajama set');
ok('set asked: set first', titles(r)[0] === 'Pajama Set Blue', titles(r));
// named product of another kind
r = await S('Elden Ring');
ok('Elden Ring = the game', titles(r)[0] === 'Elden Ring', titles(r));
// honest nothing
r = await S('flibbertigibbet wand of snorkels');
ok('nonsense = nothing', r.length === 0, titles(r));
// broad words
ok('broad clothes', Array.isArray(broadTypes('clothes')) && broadTypes('clothes').includes('dress'));
ok('not broad: dress', broadTypes('dress') === null);
// grouping
const g = groupVariants([{ id: 1, vgroup: 'a', label: { colors: ['red'], sizes: ['9'] } }, { id: 2, vgroup: 'a', label: { colors: ['blue'], sizes: ['10'] } }, { id: 3, vgroup: 'b', label: {} }]);
ok('variants grouped', g.length === 2 && g[0].variants === 2 && g[0].variant_colors.join() === 'red,blue', g);
// sponsored: off by default, only relevant, said aloud
const list = [{ title: 'A', store: 'X' }, { title: 'B', store: 'Watch Gang' }];
ok('sponsored off by default', sponsoredFirst(list, {}) === list);
const sp = sponsoredFirst(list, { SPONSORED_TEST_STORES: 'watch gang' });
ok('sponsored first + spoken', sp[0].sponsored === true && sp[0].title === 'Sponsored: B' && sp.length === 2);
ok('sponsored never adds junk', sponsoredFirst(list, { SPONSORED_TEST_STORES: 'nobody' }) === list);

// Dec 23 fix: month memory must not block the label index in labels mode
// (test site: "Sam Edelman shoes size 10" got remembered junk -> guard dropped
// all 6 -> nothing, label search never ran). Old mode keeps month memory.
{
  const W = await import('../_worker.js');
  const fs = await import('node:fs');
  const src = fs.readFileSync(new URL('../_worker.js', import.meta.url), 'utf8');
  const memEnv = Object.assign({ BAIN_DB: {} }, env);
  ok('mm: labels mode -> memory not used', W.memoryAllowed(memEnv, { query: 'Sam Edelman shoes size 10' }) === false);
  ok('mm: no labels binding (live) -> memory used', W.memoryAllowed({ BAIN_DB: {} }, { query: 'x' }) === true);
  ok('mm: SEARCH_MODE old -> memory used', W.memoryAllowed(Object.assign({ SEARCH_MODE: 'old' }, memEnv), { query: 'x' }) === true);
  ok('mm: request search_mode old -> memory used', W.memoryAllowed(memEnv, { query: 'x', search_mode: 'old' }) === true);
  ok('mm: old names gone', !('monthMemoryReadAllowed' in W) && !('monthMemoryAllowed' in W) && !/monthMemoryReadAllowed|monthMemoryAllowed|\bmmRead\b|\bmmUse\b/.test(src));
  // every month-memory lookup in the search path is gated, and the gate sits
  // before the index-first (label) search
  const GATE = 'const memUse = memoryAllowed(env, q);';
  const gateAt = src.indexOf(GATE);
  const inner = src.slice(gateAt);
  const idxAt = inner.indexOf('indexFirstSearch(env, q, L)');
  const pre = inner.slice(0, idxAt);
  ok('mm: gate defined before lookups', gateAt > 0 && idxAt > 0 && src.indexOf(GATE, gateAt + 1) === -1);
  ok('mm: speculative lookup gated', /if \(speculative && !debug && memUse\) \{[\s\S]{0,400}monthMemoryLookup/.test(pre));
  ok('mm: main lookup gated', /if \(!fresh && !debug && !speculative && memUse\) \{\s*const mmKey = await monthMemoryKey\(q\);\s*const mm = mmKey \? await monthMemoryLookup/.test(pre));
  ok('mm: exactly 2 lookups, none ungated', (src.match(/monthMemoryLookup\(env/g) || []).length === 2);
  // Dec 23 follow-up: TEST and live share BAIN_DB, so labels-mode results must
  // not be WRITTEN to month memory either. All 5 write sites gated by memUse,
  // all after the gate, inside the same function (before nearbyPrompt).
  const endAt = src.indexOf('export function nearbyPrompt(');
  const writes = [...src.matchAll(/monthMemoryRemember\(env/g)].map((m) => m.index);
  const gatedWrites = [...src.matchAll(/if \((mk\d?) && memUse\) await monthMemoryRemember\(env, \1,/g)].map((m) => m.index + m[0].indexOf('monthMemoryRemember'));
  ok('mm: exactly 5 month-memory writes', writes.length === 5, writes.length);
  ok('mm: all 5 writes gated by memUse', gatedWrites.length === 5 && writes.every((i) => gatedWrites.includes(i)), gatedWrites.length);
  ok('mm: writes sit after the gate, in the search function', writes.every((i) => i > gateAt && i < endAt));
  for (const k of ['mk4', 'mk', 'mk5', 'mk2', 'mk3']) ok(`mm: write ${k} gated`, src.includes(`if (${k} && memUse) await monthMemoryRemember(env, ${k},`));
  // Dec 23 follow-up 2: shared pure memory is also in BAIN_DB (DBOF), so in
  // labels mode it is neither read (memoryGet seed) nor written
  // (memoryRememberSearch) by the search. 4 write sites, each gated.
  const smCalls = [...src.matchAll(/(?<!function )memoryRememberSearch\(env/g)].map((m) => m.index);   // call sites, not the definition
  const smGated = [
    'if (!debug && memUse) await memoryRememberSearch(env, merged).catch(',
    'if (!debug && !stillThin && memUse) await memoryRememberSearch(env, merged3).catch(',
    'if (!debug && !thinBg && memUse) await memoryRememberSearch(env, mergedBg);',
    'if (!fresh && !debug && !finalThin && memUse) ctx.waitUntil(memoryRememberSearch(env, finalList).catch(',
  ].map((s) => { const i = src.indexOf(s); return i < 0 ? -1 : i + s.indexOf('memoryRememberSearch'); });
  ok('sm: exactly 4 shared-memory search writes', smCalls.length === 4, smCalls.length);
  ok('sm: all 4 writes gated by memUse', smGated.every((i) => i > 0) && smCalls.every((i) => smGated.includes(i)), smGated);
  ok('sm: writes sit after the gate, in the search function', smCalls.every((i) => i > gateAt && i < endAt));
  const seedRe = /if \(!fresh && !debug && memUse\) \{\s*const mk = memoryKey\('nm', q\.query\);\s*if \(mk\) \{\s*const m = await memoryGet\(env, mk\);/;
  ok('sm: memoryGet seed gated by memUse', seedRe.test(pre));
  ok('sm: only one memoryGet before the label search, and it is gated', (pre.match(/memoryGet\(env/g) || []).length === 1);
  ok('sm: memoryRememberSearch itself unchanged (still defined)', /async function memoryRememberSearch\(env, items\)/.test(src));
  // with memory skipped, the label index answers the Sam Edelman query
  r = await S('Sam Edelman sandals size 10');   // tiny fixture has sandals only
  ok('mm: label search serves Sam Edelman (size 10 first)', r.length >= 1 && titles(r).every((t) => t.startsWith('Sam Edelman')) && /- 10$/.test(titles(r)[0]), titles(r));
}

console.log(`labelsearch: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
