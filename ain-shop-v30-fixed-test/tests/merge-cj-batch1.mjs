// Merge CJ Batch 1 feed parts into deduped feed files (test copy only).
// Run: node tests/merge-cj-batch1.mjs
// Inputs (all parsed + verified by the parent):
//   Tech For Less (advertiser 3297514, adId 17299852), 5,242 products,
//     ~/workspace/browser_downloads/sess-3384155599/ files -16..-26
//     (offsets 0..4500 x500 + offset 5000 x242)
//   Creality US (advertiser 8023201, adId 17338512), 2,151 products,
//     same folder, files -27..-31 (offsets 0..1500 x500 + offset 2000 x151)
// Outputs (adapted rows, description dropped — the index keeps facts
// only — title / brand / category / store / link / image):
//   tests/cj-tech-for-less-merged.json
//   tests/cj-creality-us-merged.json
// Dedupe is by CJ product id, exactly like the Electronic Express merge
// (whose feed repeated 1,463 rows). No credentials. No network. Nothing
// here touches the live worker.
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const HERE = dirname(fileURLToPath(import.meta.url));
const PARTS_DIR = '/home/hatch/workspace/browser_downloads/sess-3384155599';

function filesInRange(lo, hi) {
  return readdirSync(PARTS_DIR)
    .filter((f) => f.endsWith('.txt'))
    .map((f) => ({ f, n: Number((f.match(/-(\d+)-Untitled/) || [])[1]) }))
    .filter(({ n }) => Number.isInteger(n) && n >= lo && n <= hi)
    .sort((a, b) => a.n - b.n)
    .map(({ f }) => f);
}

// CJ row -> feedreader row shape (feedreader.js normalizeItem keys).
// CJ price is a nested {amount, currency} object; salePrice likewise.
// CJ has no brand field; category is productType[0] or the Google
// category name. Link is the plain store URL (NOT a CJ tracking link —
// commission tracking needs the CJ Website ID (PID), which is not in
// any file here; see the Job 10 report, do not invent it). The utm/cj
// params on the link are analytics, not commission tracking; the
// worker's canonUrl strips utm params, as for every store.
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
    store: String(p.advertiserName || ''),
  };
}

function merge(name, lo, hi, outName) {
  const files = filesInRange(lo, hi);
  const byId = new Map();
  let rawTotal = 0;
  for (const f of files) {
    const j = JSON.parse(readFileSync(join(PARTS_DIR, f), 'utf8'));
    const list = (j && j.data && j.data.shoppingProducts && j.data.shoppingProducts.resultList) || [];
    rawTotal += list.length;
    for (const p of list) {
      const id = String(p.id || '');
      if (!id || byId.has(id)) continue;
      byId.set(id, p);
    }
  }
  const rows = [...byId.values()].map(adapt).filter((r) => r.title && r.link);
  const titleCount = new Map();
  for (const r of rows) titleCount.set(r.title.toLowerCase(), (titleCount.get(r.title.toLowerCase()) || 0) + 1);
  const dupTitles = [...titleCount.entries()].filter(([, n]) => n > 1).length;
  const cats = new Map();
  for (const r of rows) cats.set(r.category || '(none)', (cats.get(r.category || '(none)') || 0) + 1);
  console.log(`${name}: parts=${files.length} raw=${rawTotal} unique_ids=${byId.size} adapted=${rows.length} distinct_titles=${titleCount.size} dup_titles=${dupTitles} no_price=${rows.filter((r) => !r.price && !r.sale_price).length} no_image=${rows.filter((r) => !r.image_link).length}`);
  console.log('  top categories: ' + [...cats.entries()].sort((a, b) => b[1] - a[1]).slice(0, 8).map(([c, n]) => `${n} ${c}`).join(' | '));
  writeFileSync(join(HERE, outName), JSON.stringify(rows, null, 1));
  console.log('  WROTE tests/' + outName);
  return { name, raw: rawTotal, unique: byId.size, rows: rows.length, identities: titleCount.size };
}

const results = [
  merge('Tech For Less', 16, 26, 'cj-tech-for-less-merged.json'),
  merge('Creality US', 27, 31, 'cj-creality-us-merged.json'),
];
console.log(JSON.stringify(results));
