// Output discipline (test copy only): NO live calls, NO network, NO keys.
// Tests site/outdiscipline.js. Run: node tests/test-outdiscipline.mjs
import fs from 'fs';
import { fileURLToPath } from 'url';
import path from 'path';

const dir = path.dirname(fileURLToPath(import.meta.url));
const src = fs.readFileSync(path.join(dir, '..', 'site', 'outdiscipline.js'), 'utf8');
eval(src);
const O = globalThis.BAIN_OUTDISCIPLINE;

let pass = 0, fail = 0;
function check(name, cond, extra) {
  if (cond) { pass++; console.log('PASS ' + name); }
  else { fail++; console.log('FAIL ' + name + (extra ? ' — ' + extra : '')); }
}

const RAW = [
  { title: 'Nike Air Zoom Pegasus 40 running shoes', short_name: 'Nike Pegasus 40', store: 'Walmart', price: 59.99, currency: 'USD', rating: 4.5, reviews: 1203, in_stock: true, url: 'https://walmart.com/ip/123', description: 'A very long description that should never reach the model. '.repeat(20), specs: ['a', 'b'], image: 'https://x/img.jpg', notes: 'secret notes' },
  { title: 'Adidas Ultraboost 22', store: 'Target', price_text: '$79.99', rating: '4.7', reviews: '2,400', in_stock: false, url: 'https://target.com/p/456', description: 'drop me' },
  { title: 'Cheap Shoes', store: 'Amazon', price: null, in_stock: null, url: 'https://amazon.com/dp/789' }
];

// ---------- trimming: only ranking fields survive ----------
const t = O.trimToolResults(RAW);
check('trim keeps 3 items', t.items.length === 3);
check('trim keeps title/store/price/rating/stock/url',
  t.items[0].title.indexOf('Nike') === 0 && t.items[0].store === 'Walmart' && t.items[0].price === 59.99 && t.items[0].rating === 4.5 && t.items[0].in_stock === true && t.items[0].url === 'https://walmart.com/ip/123');
check('trim drops description/specs/image/notes',
  t.items[0].description === undefined && t.items[0].specs === undefined && t.items[0].image === undefined && t.items[0].notes === undefined);
check('trim parses price_text "$79.99" to 79.99', t.items[1].price === 79.99);
check('trim parses rating string "4.7" to 4.7', t.items[1].rating === 4.7);
check('trim parses reviews "2,400" to 2400', t.items[1].reviews === 2400);
check('trim keeps null price/stock as null (never invents)', t.items[2].price === null && t.items[2].in_stock === null);
check('trim reports kept fields only', t.keptFields.indexOf('description') === -1 && t.keptFields.indexOf('title') !== -1);

// ---------- trimming caps the count ----------
const many = Array.from({ length: 12 }, (_, i) => ({ title: 'Item ' + i, store: 'S', price: 1 + i, url: 'https://x/' + i }));
const tc = O.trimToolResults(many);
check('trim caps at MAX_ITEMS (8)', tc.items.length === 8 && tc.dropped === 4);
check('trim caps long titles at 120 chars',
  O.trimProduct({ title: 'x'.repeat(300), store: 'S', url: 'u' }).title.length <= 120);

// ---------- output caps ----------
check('parse cap is 256 tokens', O.maxTokensFor('parse') === 256);
check('rank cap is 512 tokens', O.maxTokensFor('rank') === 512);
check('combined cap is 768 tokens', O.maxTokensFor('combined') === 768);
check('unknown step defaults to rank cap', O.maxTokensFor('nope') === 512);

// ---------- schema validation ----------
check('validate good parse output ok',
  O.validateOutput({ product: 'shoes', max_price: 80 }, 'parse').ok === true);
check('validate parse missing product fails',
  O.validateOutput({}, 'parse').ok === false);
check('validate parse wrong type fails',
  O.validateOutput({ product: 42 }, 'parse').ok === false);
check('validate parse unexpected field fails (strict)',
  O.validateOutput({ product: 'shoes', prose: 'I think...' }, 'parse').ok === false);
check('validate good rank output ok',
  O.validateOutput({ ranked: [{ index: 0, reason: 'cheapest match' }] }, 'rank').ok === true);
check('validate rank missing ranked fails', O.validateOutput({}, 'rank').ok === false);
check('validate rank bad item type fails',
  O.validateOutput({ ranked: [{ index: 'first', reason: 'x' }] }, 'rank').ok === false);
check('validate good combined output ok',
  O.validateOutput({ parsed: { product: 'shoes' }, ranked: [{ index: 1, reason: 'match' }] }, 'combined').ok === true);
check('validate combined missing ranked fails',
  O.validateOutput({ parsed: { product: 'shoes' } }, 'combined').ok === false);
check('validate unknown schema fails', O.validateOutput({}, 'nope').ok === false);
check('validate null input fails, never throws', O.validateOutput(null, 'parse').ok === false);

// ---------- combined call: fits cleanly ----------
const good = O.buildCombinedCall('red running shoes size 9', RAW);
check('combined fits for a short query + 3 trimmed results', good.fits === true);
check('combined uses the best model (ranking)', good.model === 'gpt-4.1');
check('combined uses json_schema response format',
  good.response_format && good.response_format.type === 'json_schema');
check('combined caps output at 768', good.max_tokens === 768);
check('combined user message carries query + trimmed results only',
  (() => { const u = JSON.parse(good.messages[1].content); return u.query === 'red running shoes size 9' && u.results.length === 3 && u.results[0].description === undefined; })());

// ---------- combined call: refuses when it does not fit ----------
check('combined refuses empty query', O.buildCombinedCall('', RAW).fits === false);
check('combined refuses no results', O.buildCombinedCall('shoes', []).fits === false);
const huge = Array.from({ length: 8 }, () => ({ title: 'x'.repeat(120), store: 'S'.repeat(60), price: 9.99, url: 'https://example.com/' + 'y'.repeat(180), description: 'z'.repeat(5000) }));
const over = O.buildCombinedCall('a very long query '.repeat(400), huge);
check('combined refuses over-budget input (never silently truncates)',
  over.fits === false && String(over.reason).indexOf('over_budget') === 0);

// ---------- module hygiene ----------
check('no network / storage / keys / caching of prices',
  src.indexOf('fetch(') === -1 && src.indexOf('localStorage') === -1 && src.indexOf('api_key') === -1 && src.indexOf('setTimeout') === -1);

console.log(JSON.stringify({ total: pass + fail, passed: pass, failed: fail }));
if (fail) process.exit(1);
