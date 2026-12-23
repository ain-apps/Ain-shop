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

console.log(`labelsearch: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
