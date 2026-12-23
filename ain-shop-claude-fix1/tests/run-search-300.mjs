// AIN Shop search scoreboard runner (Dec 23, 2026).
// Runs every request in tests/search-300.json through the REAL server code
// (_worker.js default.fetch, POST /api/shop/search) with a fake env whose six
// product databases are a LOCAL SQLite copy of the whole catalogue (656,327
// rows, built by tools/catalog/build_catalog.py). Every outside network call
// is refused, so the paid whole-web leg and live price checks never run:
// this measures the catalogue/index answer (what the server can say from
// its own databases), not the live web fill. Optional labels DB (the test
// copy) is wired as BAIN_DB_LABELS when --labels is given.
//
// Usage: node tests/run-search-300.mjs --catalog=PATH [--labels=PATH] [--search=old|labels] [--out=FILE] [--only=S001,S002] [--avail=FILE]
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const args = Object.fromEntries(process.argv.slice(2).map((a) => { const m = a.match(/^--([^=]+)=?(.*)$/); return m ? [m[1], m[2] === '' ? true : m[2]] : [a, true]; }));
const CATALOG = args.catalog || path.resolve(HERE, '../../../hidden_files/catalog-labels-2026-12-23/catalog.sqlite');
const CASES = JSON.parse(fs.readFileSync(path.join(HERE, 'search-300.json'), 'utf8')).cases.filter((c) => !args.only || String(args.only).split(',').includes(c.id)).filter((c, i) => { if (!args.shard) return true; const [k, n] = String(args.shard).split('/').map(Number); return i % n === k; });

// ---------- fake D1 over node:sqlite ----------
class FakeStmt {
  constructor(db, sql) { this.db = db; this.sql = sql; this.params = []; }
  bind(...p) { const s = new FakeStmt(this.db, this.sql); s.params = p.map((v) => (typeof v === 'boolean' ? (v ? 1 : 0) : v === undefined ? null : v)); return s; }
  _st() { return this.db.prepare(this.sql); }
  async all() { return { results: this._st().all(...this.params), success: true, meta: {} }; }
  async first(col) { const r = this._st().get(...this.params); return r == null ? null : (col ? r[col] : r); }
  async run() { const r = this._st().run(...this.params); return { success: true, meta: { changes: r.changes } }; }
  async raw() { return this._st().all(...this.params).map((r) => Object.values(r)); }
}
class FakeD1 {
  constructor(file, dbname, opts = {}) {
    if (dbname) {
      // writable scratch DB (kv, counters) + the catalogue attached READ-ONLY
      this.db = new DatabaseSync(':memory:');
      this.db.exec(`ATTACH DATABASE 'file:${file}?mode=ro' AS cat`);
      this.db.exec(`CREATE TEMP VIEW products AS SELECT id, title, brand, category, keywords, offers, networks, feed, first_seen, last_seen, price, currency FROM cat.products WHERE db = '${dbname}'`);
    } else {
      this.db = new DatabaseSync(file, { readOnly: true });
    }
    if (opts.kv) this.db.exec('CREATE TABLE IF NOT EXISTS kv (k TEXT PRIMARY KEY, v TEXT NOT NULL, exp INTEGER)');
  }
  prepare(sql) { return new FakeStmt(this.db, sql); }
  async batch(stmts) { const out = []; for (const s of stmts) out.push(await s.all()); return out; }
  async exec(sql) { this.db.exec(sql); return { count: 1 }; }
}

export function makeEnv(catalog, labels) {
  const env = {
    BAIN_DB: new FakeD1(catalog, 'main', { kv: true }),
    BAIN_DB_SHOES: new FakeD1(catalog, 'shoes'),
    BAIN_DB_BEAUTY: new FakeD1(catalog, 'beauty'),
    BAIN_DB_GAMES: new FakeD1(catalog, 'games'),
    BAIN_DB_HOME: new FakeD1(catalog, 'home'),
    BAIN_DB_LUXURY: new FakeD1(catalog, 'luxury'),
  };
  if (labels) env.BAIN_DB_LABELS = new FakeD1(labels, null);
  env.BAIN_DB.db.prepare("INSERT INTO kv (k, v, exp) VALUES ('openai_key', 'sk-offline-scoreboard-not-a-key', NULL)").run();
  // Offline only: the web leg can never answer here (network refused), so its
  // wait timers are shortened. Same config key the worker reads (limits()).
  env.BAIN_DB.db.prepare("INSERT INTO kv (k, v, exp) VALUES ('config', ?, NULL)").run(JSON.stringify({ widenProbeMs: 150, widenAfterMs: 400, firstResultsCapMs: 1200, deepTimeoutMs: 300, pageTimeoutMs: 200, turnTimeoutMs: 800 }));
  return env;
}

// ---------- judge ----------
const MEN_BAD = /\b(women|womens|women's|woman|ladies|lady|girls?|girl's|maternity|bra|bikini|baby|babies|boys?|boy's|toddlers?|kids?|kid's|infants?|youth|junior|juniors|children)\b/i;
const WOMEN_BAD = /\b(men|mens|men's|man's|boys?|boy's|gentlemen|baby|babies|toddlers?|kids?|kid's|infants?|youth|children)\b/i;
const KIDS_BAD = /\b(women|womens|women's|ladies|men|mens|men's|maternity|adult)\b/i;
const FOODISH_BAD = /\b(shampoo|conditioner|body|lotion|cream|serum|soap|wash|scrub|mask|lip|balm|perfume|fragrance|eau|spray|candle|mist|hair|face|skin|nail|makeup|cosmetic|deodorant|costume|plush|toy|keychain|shirt|tee|socks?|pajamas?|print|poster|charm|necklace|earrings?|ring|pendant|light|lamp|game|dlc|global|steam|xbox|nintendo|switch)\b/i;
const fold = (s) => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
const rx = (s) => (s ? new RegExp(s, 'i') : null);
// Generic product nouns (judge only, hand list, NOT the label dictionary):
// if one of these comes AFTER the request's word in the title's main part,
// the title is about that other thing ("Tie Detail Crochet Vest" is a vest).
const NOUNS = /\b(shoes?|sneakers?|boots?|booties|sandals?|heels?|pumps|loafers?|slippers?|flats|clogs|cleats?|oxfords?|mules?|dress(es)?|tops?|shirts?|tees?|t-shirts?|blouses?|vests?|jackets?|coats?|sweaters?|cardigans?|hoodies?|sweatshirts?|pants|jeans|shorts|skirts?|leggings|rompers?|jumpsuits?|bras?|bralettes?|panties|panty|bikinis?|swimsuits?|socks?|hats?|caps?|beanies?|scarf|scarves|gloves?|belts?|wallets?|bags?|totes?|backpacks?|purses?|clutch(es)?|earrings?|necklaces?|pendants?|bracelets?|rings?|watch(es)?|straps?|bands?|cases?|covers?|holders?|stands?|mounts?|chargers?|cables?|adapters?|lamps?|lights?|chandeliers?|sconces?|fans?|mirrors?|tables?|chairs?|sofas?|beds?|rugs?|pillows?|blankets?|towels?|sheets?|curtains?|balms?|soaps?|lotions?|creams?|serums?|shampoos?|conditioners?|masks?|perfumes?|sprays?|mists?|lipsticks?|gloss|liners?|mascaras?|polish|brush(es)?|combs?|wigs?|extensions?|costumes?|toys?|dolls?|figures?|figurines?|puzzles?|games?|cards?|books?|posters?|prints?|stickers?|keychains?|mugs?|cups?|bottles?|candles?|sets?|kits?|box(es)?|pouch(es)?|organizers?|racks?|hooks?|bulbs?|shades?|filters?|pads?|insoles?|laces|guards?|clips?|pins?|charms?|suits?|ties|tie|plush|ornaments?|decals?|wedges?|platforms?|espadrilles?|boxers?|briefs?|tights|cleansers?|toners?|oils?|camisoles?|rinses?|bars?|parfums?|extraits?|colognes?|fragrances?|sponges?|powders?|gels?|fluids?|rubs?|gummies|fillers?|shakers?|mix(es)?|dyes?|tanks?|formulas?|patch(es)?|frames?|trays?|baskets?|bins?|hangers?|knobs?|pulls|handles?|kits?|refills?|cartridges?|blades?|stools?|benches|ottomans?|dressers?|cabinets?|desks?|shelves|shelf|lanterns?|planters?|vases?|clocks?|nightstands?)\b/gi;
const SAME_ITEM_TAIL = /^(lights?|sprays?|mists?)$/i;
function headOf(t) {
  let h = ' ' + t + ' ';
  const m = h.match(/\s(for|with|w\/|featuring|compatible with|fits|includes|by)\s/);
  if (m) h = h.slice(0, m.index);
  h = h.replace(/,.*$/, '').replace(/\s\|\s.*$/, '');
  return h.trim();
}
export function judgeProduct(c, p) {
  if (!p) return { ok: false, why: 'none' };
  const title = fold(p.title);
  const text = title + ' ' + fold(p.category);
  const okR = rx(c.ok), badR = rx(c.bad);
  if (okR && !okR.test(title) && !okR.test(text)) return { ok: false, why: 'not the kind' };
  if (okR) {
    const head = headOf(title);
    const okG = new RegExp(c.ok, 'gi');
    let lastEnd = -1; for (const m of head.matchAll(okG)) lastEnd = Math.max(lastEnd, m.index + m[0].length);
    if (lastEnd >= 0) {
      // a trailing noun the shopper said themselves ("witch COSTUME", "acne CREAM") or a
      // same-item tail ("Chandelier Ceiling LIGHT", "Deodorant SPRAY") is not another thing
      const said = new Set(fold(c.q).split(/[^a-z0-9]+/).filter(Boolean).map((w) => w.replace(/(es|s)$/, '')));
      for (const m of head.matchAll(NOUNS)) {
        const w = fold(m[0]).replace(/(es|s)$/, '');
        if (said.has(w) || SAME_ITEM_TAIL.test(m[0])) continue;
        if (m.index >= lastEnd && !new RegExp('^(?:' + c.ok + ')$', 'i').test(m[0])) return { ok: false, why: 'about another thing: ' + m[0] };
      }
    } else if (!okR.test(fold(p.category)) || new RegExp(NOUNS.source, 'i').test(head)) {
      return { ok: false, why: 'not in the main part' };
    }
  }
  if (badR && badR.test(title)) return { ok: false, why: 'wrong kind word: ' + (title.match(badR) || [''])[0] };
  if (c.gender === 'men' && MEN_BAD.test(text)) return { ok: false, why: 'wrong gender' };
  if (c.gender === 'women' && WOMEN_BAD.test(text.replace(/\bwomen'?s?\b/g, ' '))) return { ok: false, why: 'wrong gender' };
  if (c.gender === 'kids' && KIDS_BAD.test(text.replace(/\b(kids?|girls?|boys?|baby|toddlers?|youth|junior|children)\b/g, ' '))) return { ok: false, why: 'not kids' };
  if (c.brand) { const b = fold(c.brand); const hay = fold(p.title + ' ' + (p.brand || '')); if (!hay.includes(b) && !hay.replace(/\s+/g, '').includes(b.replace(/\s+/g, ''))) return { ok: false, why: 'wrong brand' }; }
  return { ok: true };
}

// ---------- run ----------
async function main() {
  const W = await import(path.join(HERE, '..', '_worker.js'));
  const env = makeEnv(CATALOG, args.labels && args.labels !== true ? args.labels : null);
  if (args.search) env.SEARCH_MODE = String(args.search);
  let netCalls = 0;
  globalThis.fetch = async () => { netCalls++; throw new Error('offline scoreboard: network refused'); };
  const avail = args.avail && fs.existsSync(args.avail) ? JSON.parse(fs.readFileSync(args.avail, 'utf8')) : {};
  const out = [];
  const t0 = Date.now();
  for (const c of CASES) {
    const waits = [];
    const ctx = { waitUntil: (p) => waits.push(Promise.resolve(p).catch(() => {})), passThroughOnException() {} };
    const req = new Request('https://test.local/api/shop/search', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ query: c.q, country: 'US' }) });
    let j = null, status = 0, err = null;
    const t = Date.now();
    try { const r = await W.default.fetch(req, env, ctx); status = r.status; j = await r.json().catch(() => null); } catch (e) { err = String(e && e.message || e); }
    await Promise.race([Promise.all(waits), new Promise((r) => setTimeout(r, 50))]);
    const ms = Date.now() - t;
    const products = (j && Array.isArray(j.products)) ? j.products : [];
    const clarify = !!(j && (j.command === 'clarify' || j.needs_type || j.clarify));
    const rec = { id: c.id, q: c.q, kind: c.kind, group: c.group, status, ms, n: products.length, clarify, say: j && j.say ? String(j.say).slice(0, 200) : null, top: products.slice(0, 3).map((p) => ({ title: p.title, brand: p.brand || '', store: p.store, category: p.category, label: p.label || null })), err };
    if (c.kind === 'item') {
      const av = avail[c.id];
      rec.available = av ? av.n > 0 : null;
      const js = products.slice(0, 3).map((p) => judgeProduct(c, p));
      rec.first_ok = !!(js[0] && js[0].ok);
      rec.top3_ok = js.some((x) => x.ok);
      rec.first_why = js[0] ? (js[0].ok ? 'ok' : js[0].why) : (clarify ? 'asked' : 'nothing');
      rec.wrong_yes = products.length > 0 && !rec.first_ok;
      rec.honest_nothing = products.length === 0;
    } else if (c.kind === 'nothing') {
      rec.honest_nothing = products.length === 0;
      rec.wrong_yes = products.length > 0;
    } else if (c.kind === 'broad') {
      const okR = rx(c.ok);
      rec.first_ok = clarify || (products[0] ? (okR ? okR.test(fold(products[0].title)) : true) : false);
      rec.wrong_yes = !clarify && products.length > 0 && okR ? !okR.test(fold(products[0].title)) : false;
    } else if (c.kind === 'recipe') {
      const results = (j && Array.isArray(j.results)) ? j.results : [];
      rec.recipe = !!(j && (j.intent === 'make_recipe' || j.recipe));
      let partsWrong = 0, partsRight = 0, partsNone = 0;
      for (const r of results) {
        const p = (r && Array.isArray(r.products) ? r.products[0] : null) || (r && r.top) || null;
        const word = String((r && (r.query || r.item)) || '').toLowerCase().split(/\s+/).pop().replace(/s$/, '');
        if (!p) { partsNone++; continue; }
        const t = fold(p.title);
        if (t.includes(word) && !FOODISH_BAD.test(t)) partsRight++; else partsWrong++;
      }
      rec.parts = { right: partsRight, wrong: partsWrong, none: partsNone, n: results.length };
      rec.first_ok = rec.recipe && partsWrong === 0;
      rec.wrong_yes = partsWrong > 0;
    }
    out.push(rec);
    if (args.verbose) console.log(c.id, c.q, '->', rec.n, rec.first_why || '', rec.top[0] ? rec.top[0].title : '', ms + 'ms');
  }
  const S = summarize(out);
  S.method = 'real _worker.js /api/shop/search, local SQLite copy of all six product DBs, outside network refused (no whole-web leg, no live price checks)';
  S.search = args.search || 'default';
  S.network_calls_refused = netCalls;
  S.seconds = Math.round((Date.now() - t0) / 1000);
  const file = args.out || path.join(HERE, 'search-300-results.json');
  fs.writeFileSync(file, JSON.stringify({ summary: S, results: out }, null, 1));
  console.log(JSON.stringify(S, null, 1));
}

export function summarize(out) {
  const items = out.filter((r) => r.kind === 'item');
  const availItems = items.filter((r) => r.available !== false);
  const unavail = items.filter((r) => r.available === false);
  const nothing = out.filter((r) => r.kind === 'nothing');
  const pct = (a, b) => (b ? Math.round((1000 * a) / b) / 10 : null);
  const S = {
    cases: out.length,
    item_cases: items.length, item_in_catalog: availItems.length, item_not_in_catalog: unavail.length,
    first_right_kind: pct(availItems.filter((r) => r.first_ok).length, availItems.length),
    right_in_top3: pct(availItems.filter((r) => r.top3_ok).length, availItems.length),
    asked_instead: availItems.filter((r) => r.clarify && !r.n).length,
    nothing_but_in_catalog: availItems.filter((r) => !r.n && !r.clarify).length,
    wrong_yes_items: items.filter((r) => r.wrong_yes).length,
    wrong_yes_rate_items: pct(items.filter((r) => r.wrong_yes).length, items.length),
    honest_nothing_not_in_catalog: pct(unavail.filter((r) => r.honest_nothing).length, unavail.length),
    nonsense_cases: nothing.length,
    honest_nothing_nonsense: pct(nothing.filter((r) => r.honest_nothing).length, nothing.length),
    wrong_yes_nonsense: nothing.filter((r) => r.wrong_yes).length,
    broad_ok: pct(out.filter((r) => r.kind === 'broad' && r.first_ok).length, out.filter((r) => r.kind === 'broad').length),
    recipe_ok: pct(out.filter((r) => r.kind === 'recipe' && r.first_ok).length, out.filter((r) => r.kind === 'recipe').length),
    recipe_wrong_parts: out.filter((r) => r.kind === 'recipe').reduce((a, r) => a + ((r.parts && r.parts.wrong) || 0), 0),
    by_group: {},
  };
  for (const g of [...new Set(out.map((r) => r.group))]) {
    const gi = out.filter((r) => r.group === g);
    S.by_group[g] = { n: gi.length, first_ok: gi.filter((r) => r.first_ok).length, wrong_yes: gi.filter((r) => r.wrong_yes).length, nothing: gi.filter((r) => !r.n).length };
  }
  return S;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) main().catch((e) => { console.error(e); process.exit(1); });
