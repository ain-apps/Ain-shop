// D1-as-index tests (v45, Dec 9, 2026 — user decided: stay on D1 only,
// make it work like Shopify): the index-first retrieval plan, the
// core-ranked D1 candidates, the index-first threshold, and the
// top-12 live-recheck cap on remembered searches.
// No live D1, no network. Run: node tests/test-d1-index-first.mjs
import { d1IndexQueryPlan, feedCandidatesForD1, indexFirstReady, indexFirstApplies, D1_INDEX_DB_BINDINGS, d1IndexDatabases, d1IndexMissingDatabases } from '../site/_worker.js';
import { monthMemoryRecheck } from '../site/monthmemory.js';

let pass = 0, fail = 0;
function check(name, ok, extra) {
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${ok ? '' : ' — ' + (extra || '')}`);
  if (ok) pass++; else fail++;
}

// ---- query plan (pure) ----
{
  const p = d1IndexQueryPlan("men's socks size 10");
  check('plan socks: AND is content words only (man/sock, no size/10)',
    p.and.length === 1 && p.and[0].includes('sock') && p.and[0].includes('socks') &&
    !JSON.stringify(p.and).includes('size') && !JSON.stringify(p.and).includes('"10"'),
    JSON.stringify(p.and));
  check('plan socks: OR adds the hosiery synonym', p.or.some((g) => g.includes('hosiery')), JSON.stringify(p.or));
}
{
  const p = d1IndexQueryPlan('half inch drywall');
  check('plan halfinch: AND is drywall only (half/inch are modifiers)',
    p.and.length === 1 && p.and[0].includes('drywall'), JSON.stringify(p.and));
  check('plan halfinch: OR adds sheetrock/plasterboard synonyms',
    JSON.stringify(p.or).includes('sheetrock') && JSON.stringify(p.or).includes('plasterboard'), JSON.stringify(p.or));
}
{
  const p = d1IndexQueryPlan('sneakers');
  check('plan sneakers: OR adds shoe + runner synonyms',
    JSON.stringify(p.or).includes('shoe') && JSON.stringify(p.or).includes('runner'), JSON.stringify(p.or));
}
{
  const p = d1IndexQueryPlan('jewellery');
  check('plan jewellery: AND includes the jewelry spelling variant',
    p.and[0].includes('jewelry'), JSON.stringify(p.and));
}
{
  const p = d1IndexQueryPlan('soks');
  check('plan soks: fuzzy has a first-3 substring + a prefix pattern',
    p.fuzzy.includes('%sok%') && p.fuzzy.includes('% sok%'), JSON.stringify(p.fuzzy));
}
{
  const p = d1IndexQueryPlan('baby bottles');
  check('plan bottles: AND is baby + bottle',
    p.and.length === 2 && JSON.stringify(p.and).includes('baby') && JSON.stringify(p.and).includes('bottle'), JSON.stringify(p.and));
}

// ---- D1 candidates over a small fixture corpus ----
function norm(s) { return String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim().replace(/\\s+/g, ' '); }
function row(id, title, brand, category, store, url, price, currency) {
  return { id, title, brand, category, keywords: ' ' + norm(title) + ' ',
    offers: JSON.stringify([{ store, network: 'CJ', url, image: '' }]), networks: 'CJ',
    // Split-DB rows carry a feed price + currency; the worker must never
    // surface them (the SELECT never reads those columns, toProduct
    // always sets price null). The mock returns whole rows, so a price
    // leaking through here would be caught by the tests below.
    price: price || null, currency: currency || null };
}
const ROWS = [
  row('socks1', "Men's Cotton Crew Athletic Dress Socks", 'Dream Pairs', 'Socks', 'Dream Pairs, Bruno Marc, Nortiv 8 & Allswift Shoes', 'https://www.dreampairs.com/socks1'),
  row('socks2', "Men's GOLDTOE 6-Pack Athletic Short Crew Socks", 'GOLDTOE', 'Socks', "Kohl's", 'https://www.kohls.com/socks2'),
  row('socks3', "Women's Cotton Ankle Socks 6-Pack", 'Hanes', 'Socks', 'Target', 'https://www.target.com/socks3'),
  row('hotend', 'i7 Hotend Sock', 'Creality', 'Accessories', 'Creality US', 'https://us.store.creality.com/hotend'),
  row('shoes1', "Women's Running Shoes", 'Dream Pairs', 'Shoes', 'Dream Pairs', 'https://www.dreampairs.com/shoes1'),
  row('shoes2', "Men's Wool Runner Shoes", 'Allbirds', 'Shoes', 'Allbirds', 'https://www.allbirds.com/shoes2'),
  row('shoes3', 'Wool Runner Mizzles', 'Allbirds', 'Shoes', 'Allbirds', 'https://www.allbirds.com/shoes3'),
  row('perfume1', 'Floral Perfume - 1.0 oz', 'Perfumania', 'Fragrance', 'Perfumania.com', 'https://www.perfumania.com/p1'),
  row('perfume2', 'Narciso Ambree Perfume for Women by Narciso Rodriguez Eau de Parfum Spray', 'Narciso Rodriguez', 'Fragrance', 'FragranceShop.com', 'https://www.fragranceshop.com/p2'),
  row('bottle1', 'Philips Avent Natural Baby Bottle 9oz', 'Philips Avent', 'Feeding', 'Target', 'https://www.target.com/bottle1'),
  row('warmer', 'Baby Bottle Warmer', 'Baby Brezza', 'Feeding', 'Target', 'https://www.target.com/warmer'),
  row('cleaner', 'Baby Bottle Cleaner 8oz', "Dr. Brown's", 'Feeding', 'Target', 'https://www.target.com/cleaner'),
  row('trombone', 'FOR TROMBONES ONLY MORE BRAS', '', 'Music', 'Best Buy', 'https://www.bestbuy.com/trombone'),
  row('sim', 'SIM (BRA) Card', '', 'Electronics', 'Best Buy', 'https://www.bestbuy.com/sim'),
  row('brass', 'Brass Table Lamp', '', 'Home', 'Wayfair', 'https://www.wayfair.com/lamp'),
  // Video games (Dec 10, 2026 — "video game" used to resolve to the
  // toys node, so plush toys outranked real games): real games live
  // under 'Software > Video Game Software'; the plush and the adapter
  // share console words in the title but are not games.
  row('game1', 'Nintendo Switch Sports', 'Nintendo', 'Software > Video Game Software', 'GameFly', 'https://www.gamefly.com/game1'),
  row('game2', 'Jumanji: The Video Game', '', 'Software > Video Game Software', 'GameFly', 'https://www.gamefly.com/game2'),
  row('game3', 'Nioh 2', '', 'Software > Video Game Software', 'YUPLAY', 'https://www.yuplay.com/game3'),
  row('plush', 'Little Buddy Nintendo Splatoon Plush', 'Nintendo', 'Toys & Games', 'GameFly', 'https://www.gamefly.com/plush'),
  row('adapter', 'Nintendo Switch USB AC Adapter', 'Nintendo', 'Electronics > Video Game Console Accessories', 'GameFly', 'https://www.gamefly.com/adapter'),
  row('toy1', 'Sing and Go Purple Monkey Baby Stroller Plush Sensory Toy', '', 'Toys & Games', 'Electronic Express', 'https://example.com/toy1'),
];
function likeMatch(text, pattern) {
  const parts = pattern.split('%');
  if (parts.length === 1) return text === pattern;
  let pos = 0;
  if (parts[0] !== '') { if (!text.startsWith(parts[0])) return false; pos = parts[0].length; }
  for (let i = 1; i < parts.length - 1; i++) {
    const p = parts[i]; if (!p) continue;
    const idx = text.indexOf(p, pos); if (idx < 0) return false; pos = idx + p.length;
  }
  const last = parts[parts.length - 1];
  if (last !== '') return text.endsWith(last) && text.lastIndexOf(last) >= pos;
  return true;
}
function makeFakeDb(rows) {
  return {
  prepare(sql) {
    const wherePart = sql.split('ORDER BY')[0];
    const groupTexts = [...wherePart.matchAll(/\(([^()]+)\)/g)].map((m) => m[1]);
    const topOp = /\)\s+AND\s+\(/.test(wherePart) ? 'AND' : 'OR';
    const likeCount = groupTexts.reduce((n, g) => n + (g.match(/keywords LIKE \?/g) || []).length, 0);
    const hasOrder = /ORDER BY/.test(sql);
    return {
      bind(...params) {
        return {
          async all() {
            const wp = params.slice(0, likeCount);
            const groupHits = (r) => {
              let pi = 0;
              return groupTexts.map((g) => {
                const k = (g.match(/keywords LIKE \?/g) || []).length;
                const pats = wp.slice(pi, pi + k); pi += k;
                return pats.some((p) => likeMatch(r.keywords, p));
              });
            };
            let results = rows.filter((r) => {
              const hits = groupHits(r);
              return topOp === 'AND' ? hits.every(Boolean) : hits.some(Boolean);
            });
            if (hasOrder) {
              results = results.map((r, i) => ({ r, c: groupHits(r).filter(Boolean).length, i }))
                .sort((a, b) => b.c - a.c || a.i - b.i).map((x) => x.r);
            }
            return { results: results.slice(0, 300) };
          },
        };
      },
    };
  },
  };
}
const fakeDb = makeFakeDb(ROWS);
const env = { BAIN_DB: fakeDb };
const titles = (list) => (list || []).map((p) => p.title);

{
  const list = await feedCandidatesForD1("men's socks size 10", env, 40);
  const t = titles(list);
  check('candidates socks: real socks first, 3D-printer sock last',
    t.length === 4 && t[0].includes('Socks') && t[t.length - 1] === 'i7 Hotend Sock', JSON.stringify(t));
}
{
  const list = await feedCandidatesForD1("men's socks size 10", env, 40, ["Kohl's"]);
  check('candidates socks named-store: only the Kohl\'s row',
    titles(list).length === 1 && titles(list)[0].includes('GOLDTOE'), JSON.stringify(titles(list)));
}
{
  const list = await feedCandidatesForD1('baby bottles', env, 40);
  check('candidates bottles: real bottle only, warmer/cleaner dropped',
    titles(list).length === 1 && titles(list)[0].includes('Baby Bottle 9oz'), JSON.stringify(titles(list)));
}
{
  const list = await feedCandidatesForD1('bras', env, 40);
  check('candidates bras: trombone book, SIM card and brass lamp all dropped',
    titles(list).length === 0, JSON.stringify(titles(list)));
}
{
  const list = await feedCandidatesForD1('sneakers', env, 40);
  const t = titles(list);
  check('candidates sneakers: synonym retrieval finds running shoes + runner shoes',
    t.includes("Women's Running Shoes") && t.includes("Men's Wool Runner Shoes") && t.includes('Wool Runner Mizzles'), JSON.stringify(t));
}
{
  const list = await feedCandidatesForD1('perfum', env, 40);
  const t = titles(list);
  check('candidates perfum (typo): repaired from the index, real perfumes found',
    t.includes('Floral Perfume - 1.0 oz') && t.includes('Narciso Ambree Perfume for Women by Narciso Rodriguez Eau de Parfum Spray'), JSON.stringify(t));
}
{
  // Honest limit, locked in: a typo that changes one of the first 3
  // letters ('soks' for 'socks' — the 'c' is missing at position 3)
  // shares no 3-letter prefix with the right word, so no LIKE pattern
  // can find it. That is what a real fuzzy index does and D1 cannot.
  const list = await feedCandidatesForD1('soks', env, 40);
  check('candidates soks (typo in first 3 letters): not repairable in D1, answers []',
    titles(list).length === 0, JSON.stringify(titles(list)));
}
{
  const list = await feedCandidatesForD1('drywall screws', env, 40);
  check('candidates drywall screws: empty corpus answers [] (falls through live)',
    titles(list).length === 0, JSON.stringify(titles(list)));
}
{
  const list = await feedCandidatesForD1('perfume', env, 40);
  check('candidates perfume: both real perfumes, no node needed',
    titles(list).length === 2, JSON.stringify(titles(list)));
}
{
  // "video game" is its own product class, not toys (Dec 10, 2026:
  // live it returned 91 items topped by plush toys). Real games pass;
  // the Nintendo plush and the Switch adapter share console words in
  // the title but are not games, so the verdict drops them.
  const list = await feedCandidatesForD1('video game', env, 40);
  const t = titles(list);
  check('candidates video game: real games first, toys/adapter dropped',
    t.length === 2 && t[0] === 'Jumanji: The Video Game' && t[1] === 'Nintendo Switch Sports', JSON.stringify(t));
  // Honest limit, locked in: a bare game name ("Nioh 2") carries no
  // video/game/console token in its title, and D1 keywords are
  // title-only, so no LIKE phase can retrieve it — the verdict would
  // pass it on its category alone, but retrieval never sees it.
  // Fixing that needs category tokens in the keywords column (a
  // loader change + a full D1 reload), not a ranking tweak.
  check('candidates video game: bare-name game not retrievable in D1 (limit)',
    !t.includes('Nioh 2'), JSON.stringify(t));
}
{
  const list = await feedCandidatesForD1('games', env, 40);
  const t = titles(list);
  check('candidates games: game-titled rows pass, toys do not',
    t.includes('Jumanji: The Video Game') && !t.some((x) => /Toy|Plush|Adapter/i.test(x)), JSON.stringify(t));
}
{
  const list = await feedCandidatesForD1('toys', env, 40);
  const t = titles(list);
  check('candidates toys: the toys node still works, games excluded',
    t.includes('Sing and Go Purple Monkey Baby Stroller Plush Sensory Toy') && !t.some((x) => /Video Game|Switch Sports|Nioh/i.test(x)), JSON.stringify(t));
}
{
  const noDb = await feedCandidatesForD1('perfume', {}, 8);
  check('candidates no-db returns null', noDb === null, JSON.stringify(noDb));
}

// ---- index-first threshold ----
check('indexFirstReady: 9 is not enough', indexFirstReady(new Array(9).fill({}), 10) === false);
check('indexFirstReady: 10 is enough', indexFirstReady(new Array(10).fill({}), 10) === true);
check('indexFirstReady: default min is 10', indexFirstReady(new Array(10).fill({})) === true);

// ---- month-memory recheck cap ----
{
  let calls = 0;
  const readPage = async () => { calls++; return { ok: true, data: { price: 9.99 } }; };
  const items = Array.from({ length: 20 }, (_, i) => ({ title: 'Item ' + (i + 1), url: 'https://example.com/' + (i + 1), price: 5 + i, price_text: '$' + (5 + i) + '.00', price_source: 'store_page' }));
  const rc = await monthMemoryRecheck({}, items, {}, readPage, 12);
  check('recheck cap: only the top 12 get a live page read',
    calls === 12 && rc.rechecked === 12, `calls=${calls} rechecked=${rc.rechecked}`);
  check('recheck cap: tail keeps its remembered price marked memory',
    rc.items.slice(12).every((p) => p.price_source === 'memory' && p.price != null) && rc.items.length === 20,
    JSON.stringify(rc.items.slice(12).map((p) => p.price_source)));
  check('recheck cap: head prices are freshly checked',
    rc.items.slice(0, 12).every((p) => p.price_source === 'store_page' && p.price === 9.99),
    JSON.stringify(rc.items.slice(0, 3).map((p) => p.price_source)));
}
{
  let calls = 0;
  const readPage = async () => { calls++; return { ok: true, data: { price: 9.99 } }; };
  const items = Array.from({ length: 5 }, (_, i) => ({ title: 'Item ' + (i + 1), url: 'https://example.com/' + (i + 1), price: 5 + i }));
  const rc = await monthMemoryRecheck({}, items, {}, readPage);
  check('recheck no-cap: old behaviour checks everything',
    calls === 5 && rc.rechecked === 5, `calls=${calls}`);
}

// ---- multi-DB (v47): every database must contribute ----
// One probe per database: a title that exists ONLY in that DB's
// fixture, so the test fails if that DB stops being queried. The
// fixtures carry feed price/currency fields, like the real split
// tables, to prove prices are never surfaced.
const SHOES_ROWS = [
  row('loafer1', "Men's Leather Loafers", 'Dream Pairs', 'Shoes', 'Dream Pairs', 'https://www.dreampairs.com/loafer1', '59.99', 'USD'),
  // Same product as main's shoes1, same id, in a second DB.
  row('shoes1', "Women's Running Shoes", 'Dream Pairs', 'Shoes', 'Dream Pairs', 'https://www.dreampairs.com/shoes1', '49.99', 'USD'),
  // Same title+brand as main's shoes2, DIFFERENT id — identity dedupe.
  row('woolrunner-x', "Men's Wool Runner Shoes", 'Allbirds', 'Shoes', 'Allbirds', 'https://www.allbirds.com/shoes2', '98.00', 'USD'),
];
const BEAUTY_ROWS = [
  row('serum1', 'Hydrating Vitamin C Face Serum', 'eCosmetics', 'Beauty', 'eCosmetics', 'https://www.ecosmetics.com/serum1', '24.99', 'USD'),
];
const GAMES_ROWS = [
  row('mariokart1', 'Mario Kart 8 Deluxe Nintendo Switch', 'Nintendo', 'Software > Video Game Software', 'YUPLAY', 'https://www.yuplay.com/mariokart1', '49.99', 'USD'),
];
const HOME_ROWS = [
  row('chandelier1', 'Crystal Chandelier', 'Lighting New York', 'Home > Lighting', 'Lighting New York', 'https://www.lightingnewyork.com/chandelier1', '199.99', 'USD'),
];
const LUXURY_ROWS = [
  row('handbag1', 'Designer Leather Handbag', 'Luxury Closet', 'Luxury', 'Luxury Closet', 'https://www.luxurycloset.com/handbag1', '899.00', 'USD'),
];
const env6 = {
  BAIN_DB: makeFakeDb(ROWS),
  BAIN_DB_SHOES: makeFakeDb(SHOES_ROWS),
  BAIN_DB_BEAUTY: makeFakeDb(BEAUTY_ROWS),
  BAIN_DB_GAMES: makeFakeDb(GAMES_ROWS),
  BAIN_DB_HOME: makeFakeDb(HOME_ROWS),
  BAIN_DB_LUXURY: makeFakeDb(LUXURY_ROWS),
};
const PROBES = [
  ['BAIN_DB', 'perfume', 'Floral Perfume - 1.0 oz'],
  ['BAIN_DB_SHOES', 'leather loafers', "Men's Leather Loafers"],
  ['BAIN_DB_BEAUTY', 'face serum', 'Hydrating Vitamin C Face Serum'],
  ['BAIN_DB_GAMES', 'nintendo switch', 'Mario Kart 8 Deluxe Nintendo Switch'],
  ['BAIN_DB_HOME', 'chandelier', 'Crystal Chandelier'],
  ['BAIN_DB_LUXURY', 'leather handbag', 'Designer Leather Handbag'],
];
{
  // All six wired: each DB's exclusive title is found, and the
  // returned list says that DB was queried.
  let ok = true, why = '';
  for (const [binding, q, title] of PROBES) {
    const list = await feedCandidatesForD1(q, env6, 40);
    if (!titles(list).includes(title)) { ok = false; why += ` ${binding}: ${title} missing from ${JSON.stringify(titles(list))};`; }
    if (!(list.dbsQueried || []).includes(binding)) { ok = false; why += ` ${binding}: not in dbsQueried ${JSON.stringify(list.dbsQueried)};`; }
  }
  check('multi-db all wired: each DB contributes its exclusive item', ok, why);
  check('multi-db all wired: dbsQueried lists all six bindings',
    (await feedCandidatesForD1('perfume', env6, 40)).dbsQueried.length === 6,
    JSON.stringify((await feedCandidatesForD1('perfume', env6, 40)).dbsQueried));
}
{
  // Each DB unwired in turn: that DB's item is gone, its binding is
  // named in dbsMissing, and the other five DBs still answer. This is
  // what makes the suite fail if any single DB is unwired.
  let ok = true, why = '';
  for (const missing of D1_INDEX_DB_BINDINGS) {
    const envMinus = { ...env6 }; delete envMinus[missing];
    for (const [binding, q, title] of PROBES) {
      const list = await feedCandidatesForD1(q, envMinus, 40);
      if (binding === missing) {
        if (titles(list).includes(title)) { ok = false; why += ` ${missing} unwired but ${title} still found;`; }
        if (!(list.dbsMissing || []).includes(missing)) { ok = false; why += ` ${missing} unwired but not in dbsMissing ${JSON.stringify(list.dbsMissing)};`; }
      } else if (!titles(list).includes(title)) { ok = false; why += ` ${missing} unwired but ${binding} lost ${title};`; }
    }
  }
  check('multi-db one unwired: gap is visible (dbsMissing) and the rest still answer', ok, why);
}
{
  // A DB that throws: its item is gone, it is named in dbsFailed, the
  // other DBs still answer. (Main holds no row that passes the verdict
  // for "nintendo switch" — its "Nintendo Switch Sports" has head noun
  // "sports", not "switch" — so the still-answering proof uses the
  // perfume probe instead.)
  const throwingDb = { prepare() { throw new Error('D1 boom'); } };
  const envThrow = { ...env6, BAIN_DB_GAMES: throwingDb };
  const list = await feedCandidatesForD1('nintendo switch', envThrow, 40);
  const perf = await feedCandidatesForD1('perfume', envThrow, 40);
  const t = titles(list);
  check('multi-db throwing DB: games item gone, main still answers, failure named',
    !t.includes('Mario Kart 8 Deluxe Nintendo Switch') && titles(perf).length === 2 &&
    (list.dbsFailed || []).includes('BAIN_DB_GAMES') && (perf.dbsFailed || []).includes('BAIN_DB_GAMES'),
    JSON.stringify(t) + ' perfume=' + JSON.stringify(titles(perf)) + ' failed=' + JSON.stringify(list.dbsFailed));
}
{
  // All DBs throwing: D1 cannot answer at all — null, so the caller
  // falls through to the live path (not an empty answer).
  const throwingDb = { prepare() { throw new Error('D1 boom'); } };
  const envAllThrow = {};
  for (const b of D1_INDEX_DB_BINDINGS) envAllThrow[b] = throwingDb;
  const res = await feedCandidatesForD1('perfume', envAllThrow, 40);
  check('multi-db all throwing: returns null (live fallthrough)', res === null, JSON.stringify(res));
}
{
  // Cross-DB dedupe: the same product in two DBs (same id, and same
  // title+brand under a different id) shows once.
  const run = await feedCandidatesForD1("women's running shoes", env6, 40);
  const wool = await feedCandidatesForD1('wool runner shoes', env6, 40);
  check('multi-db dedupe: same id in main + shoes shows once',
    titles(run).filter((x) => x === "Women's Running Shoes").length === 1, JSON.stringify(titles(run)));
  check('multi-db dedupe: same title+brand under a different id shows once',
    titles(wool).filter((x) => x === "Men's Wool Runner Shoes").length === 1, JSON.stringify(titles(wool)));
}
{
  // Prices never invented: every product from every probe has price
  // null, even though the fixtures carry feed price/currency.
  let ok = true, why = '';
  for (const [, q] of PROBES) {
    const list = await feedCandidatesForD1(q, env6, 40);
    for (const p of list || []) if (p.price !== null) { ok = false; why += ` ${q}: ${p.title} price=${p.price};`; }
  }
  check('multi-db prices: all null, never the feed price', ok, why);
}
{
  // Single-DB deploy (only BAIN_DB bound): searches exactly like
  // v45/v46, and the missing five are named, not silent.
  const list = await feedCandidatesForD1('perfume', env, 40);
  check('multi-db main-only env: still answers, missing five named',
    titles(list).length === 2 && (list.dbsQueried || []).length === 1 && (list.dbsMissing || []).length === 5,
    JSON.stringify({ q: list.dbsQueried, m: list.dbsMissing }));
  check('multi-db helpers: binding list is the six, in order',
    JSON.stringify(D1_INDEX_DB_BINDINGS) === JSON.stringify(['BAIN_DB', 'BAIN_DB_SHOES', 'BAIN_DB_BEAUTY', 'BAIN_DB_GAMES', 'BAIN_DB_HOME', 'BAIN_DB_LUXURY']) &&
    d1IndexDatabases(env).length === 1 && d1IndexMissingDatabases(env).length === 5,
    JSON.stringify(D1_INDEX_DB_BINDINGS));
}

// ---- option F gate (v47) ----
check('indexFirstApplies: fresh search uses the index', indexFirstApplies(true, false) === true);
check('indexFirstApplies: non-fresh search uses the index', indexFirstApplies(false, false) === true);
check('indexFirstApplies: debug never uses the index', indexFirstApplies(false, true) === false && indexFirstApplies(true, true) === false);

console.log(`test-d1-index-first: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
