// Merge the 13 raw CJ Electronic Express feed parts into one deduped
// feed file (test copy only). Run: node tests/merge-cj-ee.mjs
// Input: ~/workspace/browser_downloads/sess-721203960/*.txt (CJ
// shoppingProducts GraphQL responses, 500 products per part, last 338).
// Output: tests/cj-electronic-express-merged.json — one adapted row per
// unique CJ product id (description dropped: no consumer needs store
// prose; the index keeps facts only — title / brand / category / store /
// link / image). Verifies 6,338 unique products.
// No credentials. No network. Nothing here touches the live worker.
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const HERE = dirname(fileURLToPath(import.meta.url));
const PARTS_DIR = '/home/hatch/workspace/browser_downloads/sess-721203960';
const OUT = join(HERE, 'cj-electronic-express-merged.json');

const files = readdirSync(PARTS_DIR)
  .filter((f) => f.endsWith('.txt'))
  .sort((a, b) => {
    const na = Number((a.match(/-(\d+)-Untitled/) || [])[1]);
    const nb = Number((b.match(/-(\d+)-Untitled/) || [])[1]);
    return na - nb;
  });
console.log('parts:', files.length);

const byId = new Map();
let rawTotal = 0;
const dupIds = [];
for (const f of files) {
  const j = JSON.parse(readFileSync(join(PARTS_DIR, f), 'utf8'));
  const list = (j && j.data && j.data.shoppingProducts && j.data.shoppingProducts.resultList) || [];
  rawTotal += list.length;
  for (const p of list) {
    const id = String(p.id || '');
    if (!id) continue;
    if (byId.has(id)) { dupIds.push(id); continue; }
    byId.set(id, p);
  }
}
console.log('raw rows:', rawTotal, '| unique ids:', byId.size, '| dup ids:', dupIds.length);

// CJ row -> feedreader row shape (feedreader.js normalizeItem keys).
// CJ price is a nested {amount, currency} object; salePrice likewise.
// CJ has no brand field; category is productType[0] or the Google
// category name. Link is the plain store URL (NOT a CJ tracking link —
// commission tracking needs the CJ Website ID / PID, which is not in
// any file here; see the report, do not invent it).
function adapt(p) {
  const price = p.price && typeof p.price === 'object' ? p.price : null;
  const sale = p.salePrice && typeof p.salePrice === 'object' ? p.salePrice : null;
  const gpc = p.googleProductCategory && typeof p.googleProductCategory === 'object' ? p.googleProductCategory : null;
  const pt = Array.isArray(p.productType) ? p.productType.filter(Boolean) : [];
  return {
    cj_id: String(p.id || ''),
    title: String(p.title || '').replace(/\s+/g, ' ').trim(),
    price: price && price.amount != null ? String(price.amount) : '',
    sale_price: sale && sale.amount != null ? String(sale.amount) : '',
    currency: (price && price.currency) || 'USD',
    link: String(p.link || ''),
    image_link: String(p.imageLink || ''),
    availability: String(p.availability || ''),
    brand: '',
    category: pt[0] || (gpc && gpc.name) || '',
    store: String(p.advertiserName || 'Electronic Express'),
  };
}

const rows = [...byId.values()].map(adapt).filter((r) => r.title && r.link);
// Title collisions: feedindex keys identity on title+brand, and CJ has
// no brand — identical titles would merge distinct products. Count them.
const titleCount = new Map();
for (const r of rows) titleCount.set(r.title.toLowerCase(), (titleCount.get(r.title.toLowerCase()) || 0) + 1);
const dupTitles = [...titleCount.entries()].filter(([, n]) => n > 1);
console.log('adapted rows:', rows.length, '| distinct titles:', titleCount.size, '| titles shared by >1 product:', dupTitles.length);
for (const [t, n] of dupTitles.slice(0, 10)) console.log('  DUP TITLE x' + n + ':', t.slice(0, 100));
// Category spread (top 15) — shows what this feed actually covers.
const cats = new Map();
for (const r of rows) cats.set(r.category || '(none)', (cats.get(r.category || '(none)') || 0) + 1);
console.log('top categories:');
for (const [c, n] of [...cats.entries()].sort((a, b) => b[1] - a[1]).slice(0, 15)) console.log('  ' + n + '  ' + c);
const noPrice = rows.filter((r) => !r.price && !r.sale_price).length;
const noImage = rows.filter((r) => !r.image_link).length;
console.log('rows with no price:', noPrice, '| rows with no image:', noImage);

writeFileSync(OUT, JSON.stringify(rows, null, 1));
console.log('WROTE:', OUT, '(' + rows.length + ' rows)');
