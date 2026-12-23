// Label every catalogue row with FREE rules (producttypes.js) and write the
// TEST labels database: table `lp` (one row per product, labels + the offer
// to open) + FTS5 word index `lp_fts` (title, brand, type words, category;
// BM25 ranking) + `brands` (brand words for reading requests).
// Feed fields first (productType / googleProductCategory / description
// "Category:" / availability / price), then title rules, else 'unknown'.
// Nothing is guessed: a row with no rule match keeps type = NULL.
//
// Usage: node tools/catalog/label_catalog.mjs CATALOG.sqlite OUT_LABELS.sqlite
import fs from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import * as P from '../../producttypes.js';

const [catalogPath, outPath] = process.argv.slice(2);
if (!catalogPath || !outPath) { console.error('usage: label_catalog.mjs CATALOG OUT'); process.exit(2); }
if (fs.existsSync(outPath)) fs.unlinkSync(outPath);
const cat = new DatabaseSync(catalogPath, { readOnly: true });
const out = new DatabaseSync(outPath);
out.exec(`PRAGMA journal_mode=OFF; PRAGMA synchronous=OFF;`);
export const SCHEMA = `
CREATE TABLE IF NOT EXISTS lp (rid INTEGER PRIMARY KEY, src_db TEXT NOT NULL, id TEXT NOT NULL, title TEXT NOT NULL, brand TEXT, category TEXT, store TEXT, url TEXT, offers TEXT,
  type TEXT, type_words TEXT, dept TEXT, gender TEXT, colors TEXT, sizes TEXT, is_set INTEGER, pack INTEGER, price REAL, currency TEXT, in_stock INTEGER,
  vgroup TEXT, src TEXT, src_dept TEXT, src_gender TEXT, feed TEXT, labeled_at TEXT);
CREATE INDEX IF NOT EXISTS lp_type ON lp(type);
CREATE INDEX IF NOT EXISTS lp_dept ON lp(dept);
CREATE INDEX IF NOT EXISTS lp_vgroup ON lp(vgroup);
CREATE INDEX IF NOT EXISTS lp_srcid ON lp(src_db, id);
CREATE VIRTUAL TABLE IF NOT EXISTS lp_fts USING fts5(title, brand, type_words, category, content='lp', content_rowid='rid', tokenize='porter unicode61 remove_diacritics 2');
CREATE TABLE IF NOT EXISTS brands (name TEXT PRIMARY KEY, n INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS lp_meta (k TEXT PRIMARY KEY, v TEXT);
`;
out.exec(SCHEMA);

// ---- brands: stored brand values + Lighting NY "Brand:" + known lists ----
const KNOWN_BRANDS = ['sam edelman', 'louis vuitton', 'chanel', 'gucci', 'hermes', 'prada', 'dior', 'christian dior', 'fendi', 'celine', 'balenciaga', 'bottega veneta', 'saint laurent', 'yves saint laurent', 'givenchy', 'valentino', 'burberry', 'goyard', 'loewe', 'miu miu', 'versace', 'dolce & gabbana', 'dolce and gabbana', 'chloe', 'cartier', 'van cleef & arpels', 'tiffany & co', 'bvlgari', 'bulgari', 'rolex', 'omega', 'tag heuer', 'breitling', 'patek philippe', 'audemars piguet', 'hublot', 'tudor', 'iwc', 'panerai', 'seiko', 'citizen', 'casio', 'g-shock', 'tissot', 'hamilton', 'bulova', 'invicta', 'fossil', 'orient', 'longines', 'nike', 'adidas', 'puma', 'cobra', 'new balance', 'asics', 'under armour', 'reebok', 'converse', 'vans', 'skechers', 'durango', 'dream pairs', 'bruno marc', 'nortiv 8', 'nortiv8', 'allswift', 'samsung', 'lg', 'apple', 'sony', 'ugreen', 'anker', 'torras', 'creality', 'xbox', 'playstation', 'nintendo', 'steam', 'mattel', 'barbie', 'hot wheels', 'frida', 'maxi-cosi', 'tula', 'baby brezza', 'momcozy', 'halo', 'burt\'s bees', 'gerber', 'little sleepies', 'kyte baby', 'posh peanut', 'copper pearl', 'magnetic me', 'newton baby', 'mamas & papas', 'unice', 'bernat', 'caron', 'red heart', 'patons', 'lily sugar n cream', 'dyson', 'kitchenaid', 'whirlpool', 'frigidaire', 'ge', 'maytag', 'bosch', 'kohler', 'moen', 'delta', 'kichler', 'hinkley', 'visual comfort', 'minka aire', 'quorum', 'z-lite', 'progress lighting', 'sea gull', 'savoy house', 'feiss', 'currey & company', 'uttermost', 'stylecraft home collection', 'crystorama', 'troy lighting', 'hudson valley lighting', 'maxim lighting', 'elk lighting', 'craftmade', 'monte carlo', 'fanimation', 'casablanca', 'hunter', 'kalco', 'schonbek', 'eurofase', 'livex lighting', 'golden lighting', 'wac lighting', 'tech lighting', 'generation lighting', 'acclaim lighting', 'designers fountain', 'world imports', 'forte lighting', 'nuvo lighting', 'satco', 'lumanity', 'mova', 'switchbot', 'x-sense', 'aurzen', 'horow', 'homsee', 'click & grow', 'topoak', 'kincmo', 'fufu&gaga', 'destira', 'jeulia', 'clinique', 'estee lauder', 'lancome', 'mac', 'maybelline', 'l\'oreal', 'loreal', 'revlon', 'nyx', 'elf', 'urban decay', 'too faced', 'benefit', 'tarte', 'fenty', 'charlotte tilbury', 'la mer', 'kiehl\'s', 'cerave', 'neutrogena', 'olaplex', 'redken', 'paul mitchell', 'moroccanoil', 'tom ford', 'versace', 'carolina herrera', 'paco rabanne', 'rabanne', 'jean paul gaultier', 'calvin klein', 'ralph lauren', 'hugo boss', 'boss', 'armani', 'giorgio armani', 'viktor & rolf', 'marc jacobs', 'michael kors', 'coach', 'kate spade', 'tory burch', 'montblanc', 'creed', 'maison francis kurkdjian', 'le labo', 'jo malone', 'byredo', 'diptyque', 'kilian', 'parfums de marly', 'initio', 'xerjoff', 'mancera', 'montale', 'lattafa', 'afnan', 'armaf', 'rasasi', 'ajmal', 'al haramain', 'swiss arabian', 'nautica', 'davidoff', 'azzaro', 'lacoste', 'guess', 'dkny', 'juicy couture', 'ariana grande', 'billie eilish', 'britney spears', 'paris hilton', 'elizabeth arden', 'shiseido', 'nars', 'bobbi brown', 'smashbox', 'it cosmetics', 'anastasia beverly hills', 'huda beauty', 'laura mercier', 'bareminerals', 'physicians formula', 'covergirl', 'rimmel', 'essie', 'opi', 'sally hansen', 'mehron', 'ben nye', 'kryolan', 'snazaroo', 'rubie\'s', 'rubies', 'disguise', 'california costumes', 'leg avenue', 'fun world', 'forum novelties', 'now foods', 'nature\'s bounty', 'garden of life', 'solgar', 'nature made', 'nordic naturals', 'jarrow formulas', 'doctor\'s best', 'life extension', 'optimum nutrition', 'vital proteins', 'orgain', 'puma golf', 'cobra golf', 'pinemeadow', 'wilson', 'callaway', 'taylormade', 'titleist', 'ping', 'mizuno', 'cleveland', 'srixon', 'electronic express', 'insignia', 'tcl', 'hisense', 'vizio', 'toshiba', 'philips', 'jbl', 'bose', 'beats', 'skullcandy', 'logitech', 'razer', 'corsair', 'hp', 'dell', 'lenovo', 'asus', 'acer', 'msi', 'microsoft', 'google', 'amazon', 'gopro', 'dji', 'canon', 'nikon', 'fujifilm', 'panasonic', 'sharp', 'haier', 'midea', 'frigidaire', 'amana', 'hotpoint', 'ninja', 'instant pot', 'cuisinart', 'keurig', 'nespresso', 'breville', 'hamilton beach', 'shark', 'bissell', 'hoover', 'eureka', 'irobot', 'roborock', 'ecovacs', 'eufy', 'dreame'];
const brandCount = new Map();
const addBrand = (b, n = 1) => { const k = String(b || '').toLowerCase().replace(/[®™©]/g, '').replace(/\s+/g, ' ').trim(); if (k.length < 2 || k.length > 40 || /^\d+$/.test(k)) return; brandCount.set(k, (brandCount.get(k) || 0) + n); };
for (const b of KNOWN_BRANDS) addBrand(b, 1000);
for (const r of cat.prepare("SELECT lower(brand) b, COUNT(*) n FROM products WHERE brand IS NOT NULL AND brand <> '' GROUP BY lower(brand) HAVING n >= 2").all()) addBrand(r.b, r.n);
const descBrand = (d) => { const m = String(d || '').match(/\bBrand:\s*([^,.;]{2,40})/); return m ? m[1].trim() : null; };
for (const r of cat.prepare("SELECT description FROM raw WHERE adv = 'Lighting New York'").iterate()) { const b = descBrand(r.description); if (b) addBrand(b); }
const BRAND_JUNK = new Set(['new', 'women', 'men', 'womens', 'mens', 'kids', 'baby', 'girls', 'boys', 'the', 'a', 'unisex', 'plus size', 'black', 'white', 'red', 'blue', 'gold', 'silver', 'pink', 'green', 'set', 'pack', 'mini', 'large', 'small', 'global', 'en', 'us', 'eu', 'pc', 'steam', 'na']);
for (const k of [...brandCount.keys()]) if (BRAND_JUNK.has(k)) brandCount.delete(k);
const brandList = [...brandCount.entries()].filter(([k, n]) => n >= 3);
const brandSet = new Set(brandList.map(([k]) => k));
const MAXB = 5;
function brandFromTitle(title) {
  const toks = String(title || '').toLowerCase().replace(/[®™©]/g, '').split(/\s+/).filter(Boolean);
  for (let n = Math.min(MAXB, toks.length); n >= 1; n--) { const k = toks.slice(0, n).join(' ').replace(/[,:;]+$/, ''); if (brandSet.has(k)) return k; }
  return null;
}
const insB = out.prepare('INSERT OR REPLACE INTO brands (name, n) VALUES (?, ?)');
for (const [k, n] of brandList) insB.run(k, n);
console.log('brands', brandList.length);

// ---- label every row ----
const rows = cat.prepare(`SELECT p.rowid AS prow, p.db, p.id, p.title, p.brand, p.category, p.offers, p.feed, p.price AS dprice, p.currency AS dcur,
  r.adv, r.link, r.product_type, r.gpc, r.description, r.availability, r.price, r.sale_price, r.currency, r.src AS rsrc
  FROM products p LEFT JOIN raw r ON r.db = p.db AND r.id = p.id ORDER BY p.db, p.rowid`);
const ins = out.prepare(`INSERT INTO lp (src_db, id, title, brand, category, store, url, offers, type, type_words, dept, gender, colors, sizes, is_set, pack, price, currency, in_stock, vgroup, src, src_dept, src_gender, feed, labeled_at)
  VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`);
const today = '2026-12-23';
let n = 0, typed = 0;
out.exec('BEGIN');
for (const r of rows.iterate()) {
  let offers = []; try { offers = JSON.parse(r.offers) || []; } catch (e) { offers = []; }
  const offer = offers.find((o) => o && /^https:\/\//.test(String(o.url || '')));
  const store = offer ? String(offer.store || '') : (r.adv || '');
  let brand = String(r.brand || '').trim() || descBrand(r.description) || brandFromTitle(r.title) || null;
  const L = P.labelProduct({ title: r.title, brand, category: r.category }, {
    productType: r.product_type, gpc: r.gpc, description: r.description, store, feed: r.feed, link: r.link,
    availability: r.availability, price: r.price != null ? r.price : (r.dprice != null && r.dprice !== '' ? Number(r.dprice) : null), salePrice: r.sale_price, currency: r.currency || r.dcur,
  });
  const tw = L.type ? [P.typeInfo(L.type).name, ...P.typeAncestors(L.type).map((t) => P.typeInfo(t).name)].join(' ') : '';
  if (L.type) typed++;
  const offersSlim = JSON.stringify(offers.slice(0, 3).map((o) => ({ store: o.store, network: o.network, url: o.url })));
  ins.run(r.db, r.id, r.title, brand, r.category || '', store, offer ? String(offer.url) : null, offersSlim, L.type, tw, L.dept, L.gender,
    L.colors.join(',') || null, L.sizes.join(',') || null, L.is_set, L.pack, L.price, L.currency, L.in_stock, L.vgroup, L.src, L.src_dept, L.src_gender, r.feed, today);
  n++;
  if (n % 50000 === 0) { out.exec('COMMIT'); out.exec('BEGIN'); console.log('labeled', n, 'typed', typed); }
}
out.exec('COMMIT');
console.log('labeled', n, 'typed', typed);
out.exec("INSERT INTO lp_fts(lp_fts) VALUES('rebuild')");
out.prepare('INSERT OR REPLACE INTO lp_meta (k, v) VALUES (?, ?)').run('labeled_at', today);
out.prepare('INSERT OR REPLACE INTO lp_meta (k, v) VALUES (?, ?)').run('rows', String(n));
out.prepare('INSERT OR REPLACE INTO lp_meta (k, v) VALUES (?, ?)').run('types', String(P.TYPE_COUNT));
console.log('fts built');
