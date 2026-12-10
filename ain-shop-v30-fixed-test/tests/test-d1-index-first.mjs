// D1-as-index tests (v45, Dec 9, 2026 — user decided: stay on D1 only,
// make it work like Shopify): the index-first retrieval plan, the
// core-ranked D1 candidates, the index-first threshold, and the
// top-12 live-recheck cap on remembered searches.
// No live D1, no network. Run: node tests/test-d1-index-first.mjs
import { d1IndexQueryPlan, feedCandidatesForD1, indexFirstReady } from '../site/_worker.js';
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
function row(id, title, brand, category, store, url) {
  return { id, title, brand, category, keywords: ' ' + norm(title) + ' ',
    offers: JSON.stringify([{ store, network: 'CJ', url, image: '' }]), networks: 'CJ' };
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
const fakeDb = {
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
            let results = ROWS.filter((r) => {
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

console.log(`test-d1-index-first: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
