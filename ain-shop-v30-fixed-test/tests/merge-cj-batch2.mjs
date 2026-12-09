// Merge CJ Batch 2 US feeds into deduped feed files (test copy only).
// Run: node tests/merge-cj-batch2.mjs
// Inputs: ~/workspace/browser_downloads/sess-3384155599/ files, identified
// BY CONTENT (advertiserName, currency, totalCount, map adId cross-check
// against file -14-, the authoritative 318-feed map). -N- numbers in
// filenames do NOT match the browser task's f-numbers; every feed below
// was verified by content before merging (see loader report).
// Two shapes: paged (data.shoppingProducts.resultList) and streamed
// (data.shoppingProductCatalog is a bare array). Watch Gang: use the
// streamed single file (208) ONLY — paged files 188-207 cover only the
// first 10,000 of 14,232 and are superseded. Aurzen: use paged file 69
// (156 is a streaming re-pull of the same 184 products). Lofree: 0
// products (file 70) — nothing to load. Zero-product files 72, 106, 157,
// 186, 227 carry no identifying info — not loaded.
// Outputs: tests/cj-<slug>-merged.json (adapted rows, description
// dropped, deduped by CJ product id — same adapt() as merge-cj-batch1).
// Throws on any count / advertiser / currency mismatch.
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const HERE = dirname(fileURLToPath(import.meta.url));
const PARTS_DIR = '/home/hatch/workspace/browser_downloads/sess-3384155599';

const FILES = {};
for (const f of readdirSync(PARTS_DIR)) {
  const m = f.match(/-(\d+)-Untitled/);
  if (m) FILES[Number(m[1])] = join(PARTS_DIR, f);
}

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

function readList(n) {
  const j = JSON.parse(readFileSync(FILES[n], 'utf8'));
  const d = j && j.data;
  if (!d) throw new Error(`file ${n}: no data`);
  if (d.shoppingProducts) {
    return { list: d.shoppingProducts.resultList || [], tc: d.shoppingProducts.totalCount, shape: 'paged' };
  }
  if (d.shoppingProductCatalog) {
    const cat = d.shoppingProductCatalog;
    const list = Array.isArray(cat) ? cat : (cat.products || cat.resultList || []);
    return { list, tc: cat.totalCount, shape: 'stream' };
  }
  throw new Error(`file ${n}: unknown shape ${Object.keys(d).join(',')}`);
}

function merge(name, nums, expectedRaw, expectedAdv, outName) {
  const byId = new Map();
  let rawTotal = 0;
  for (const n of nums) {
    const { list, tc, shape } = readList(n);
    if (shape === 'paged' && tc !== undefined && nums.length > 1) {
      // every page of one feed must carry the feed totalCount
      if (tc !== expectedRaw) throw new Error(`${name} file ${n}: totalCount ${tc} != expected ${expectedRaw}`);
    }
    if (shape === 'paged' && nums.length === 1 && tc !== expectedRaw) {
      throw new Error(`${name} file ${n}: totalCount ${tc} != expected ${expectedRaw}`);
    }
    for (const p of list) {
      if (expectedAdv && p.advertiserName !== expectedAdv) {
        throw new Error(`${name} file ${n}: advertiserName "${p.advertiserName}" != expected "${expectedAdv}"`);
      }
      const cur = p.price && p.price.currency;
      if (cur && cur !== 'USD') throw new Error(`${name} file ${n}: currency ${cur} != USD`);
    }
    rawTotal += list.length;
    for (const p of list) {
      const id = String(p.id || '');
      if (!id || byId.has(id)) continue;
      byId.set(id, p);
    }
  }
  if (rawTotal !== expectedRaw) throw new Error(`${name}: raw total ${rawTotal} != expected ${expectedRaw}`);
  const rows = [...byId.values()].map(adapt).filter((r) => r.title && r.link);
  const titleCount = new Map();
  for (const r of rows) titleCount.set(r.title.toLowerCase(), (titleCount.get(r.title.toLowerCase()) || 0) + 1);
  console.log(`${name}: parts=${nums.length} raw=${rawTotal} unique_ids=${byId.size} adapted=${rows.length} distinct_titles=${titleCount.size} no_price=${rows.filter((r) => !r.price && !r.sale_price).length} no_image=${rows.filter((r) => !r.image_link).length}`);
  writeFileSync(join(HERE, outName), JSON.stringify(rows, null, 1));
  console.log('  WROTE tests/' + outName);
  return { name, raw: rawTotal, unique: byId.size, rows: rows.length, identities: titleCount.size };
}

const F = (lo, hi) => { const a = []; for (let i = lo; i <= hi; i++) a.push(i); return a; };
const results = [
  // Electronics US
  merge('Torras en-US', F(51, 52), 799, 'Torras', 'cj-torras-enus-merged.json'),
  merge('Torras US', F(53, 54), 577, 'Torras', 'cj-torras-us-merged.json'),
  merge('Ugreen US', [67], 148, 'Ugreen', 'cj-ugreen-us-merged.json'),
  merge('Ugreen NAS', [68], 60, 'Ugreen', 'cj-ugreen-nas-merged.json'),
  merge('Aurzen', [69], 184, 'Aurzen', 'cj-aurzen-merged.json'),
  // Home US
  merge('HOROW US', [89], 141, 'HOROW NA', 'cj-horow-us-merged.json'),
  merge('Homsee', [91], 399, 'Homsee', 'cj-homsee-merged.json'),
  merge('Click & Grow', [92], 151, 'Click & Grow', 'cj-click-grow-merged.json'),
  merge('Aootek', [93], 14, 'Aootek Amazon Marketplace', 'cj-aootek-merged.json'),
  merge('SwitchBot US', [94], 21, 'SwitchBot', 'cj-switchbot-us-merged.json'),
  merge('MOVA US', [96], 158, 'MOVA North America', 'cj-mova-us-merged.json'),
  merge('X-Sense US', [100], 131, 'X-Sense', 'cj-xsense-us-merged.json'),
  merge('TOPOAK', [102], 103, 'TOPOAK Overland', 'cj-topoak-merged.json'),
  merge('FUFU&GAGA', F(103, 105), 1196, 'FUFU&GAGA', 'cj-fufu-gaga-merged.json'),
  merge('Kincmo', F(107, 108), 988, 'Kincmo', 'cj-kincmo-merged.json'),
  // Clothing US
  merge('Nortiv 8 US', F(159, 168), 5000, 'Dream Pairs, Bruno Marc, Nortiv 8 & Allswift Shoes', 'cj-nortiv8-merged.json'),
  merge('Bruno Marc US', F(169, 182), 6809, 'Dream Pairs, Bruno Marc, Nortiv 8 & Allswift Shoes', 'cj-bruno-marc-merged.json'),
  merge('ALLSWIFT US', F(183, 185), 1374, 'Dream Pairs, Bruno Marc, Nortiv 8 & Allswift Shoes', 'cj-allswift-merged.json'),
  merge('Destira Snow', [187], 342, 'Destira', 'cj-destira-merged.json'),
  merge('Watch Gang', [208], 14232, 'Watch Gang', 'cj-watchgang-merged.json'),
  merge('Jeulia', [211], 21554, 'Jeulia Jewelry', 'cj-jeulia-merged.json'),
  merge('Cashmere Boutique', F(212, 214), 1018, 'Cashmere Boutique', 'cj-cashmere-merged.json'),
  merge('DurangoBoots', F(217, 222), 2989, 'DurangoBoots.com', 'cj-durango-merged.json'),
  merge('VY Jewelry', F(223, 226), 1803, 'VY Jewelry', 'cj-vy-jewelry-merged.json'),
  // Beauty US
  merge('FragranceShop', F(228, 240), 6178, 'FragranceShop.com ', 'cj-fragranceshop-merged.json'),
  merge('Perfumania', F(241, 252), 5793, 'Perfumania.com', 'cj-perfumania-merged.json'),
  merge('UNice seo-us-feed', F(253, 258), 2567, 'UNice', 'cj-unice-seo-merged.json'),
  merge('Amore Mall', F(259, 262), 1550, 'Amore Mall', 'cj-amore-mall-merged.json'),
  merge('UNice', F(263, 264), 627, 'UNice', 'cj-unice-merged.json'),
  merge('RSE BGMgirl', [265], 265, 'RSE', 'cj-rse-bgmgirl-merged.json'),
  merge('RSE iseehair', [266], 214, 'RSE- ISEE Hair, BGMgirl and WigFever', 'cj-rse-iseehair-merged.json'),
  // Toys US
  merge('GameFly Rentals', F(269, 279), 5329, 'GameFly - Online Video Game Rentals', 'cj-gamefly-rentals-merged.json'),
  merge('GameFly Sales', F(280, 291), 5535, 'GameFly - Online Video Game Rentals', 'cj-gamefly-sales-merged.json'),
  merge('Diecast', F(292, 309), 8555, 'Diecast', 'cj-diecast-merged.json'),
  merge('YUPLAY US', [310], 11740, 'YUPLAY', 'cj-yuplay-merged.json'),
  merge('Bc Babycare', F(311, 312), 510, 'Bc Babycare', 'cj-bc-babycare-merged.json'),
  // Sports US
  merge('SoccerGarage', [313], 20127, 'SoccerGarage.com', 'cj-soccergarage-merged.json'),
  merge('Puma Golf', F(314, 330), 8407, 'Puma Golf and Cobra Golf', 'cj-puma-golf-merged.json'),
  merge('Cobra Golf', F(331, 333), 1020, 'Puma Golf and Cobra Golf', 'cj-cobra-golf-merged.json'),
  merge('Pinemeadow Golf', [334], 58, 'pinemeadowgolf.com', 'cj-pinemeadow-merged.json'),
];
const tot = results.reduce((a, r) => ({ raw: a.raw + r.raw, unique: a.unique + r.unique, rows: a.rows + r.rows }), { raw: 0, unique: 0, rows: 0 });
console.log('TOTAL raw=' + tot.raw + ' unique=' + tot.unique + ' rows=' + tot.rows + ' (expected raw 138666)');
if (tot.raw !== 138666) throw new Error('Batch 2 raw total mismatch');
console.log(JSON.stringify(results));
