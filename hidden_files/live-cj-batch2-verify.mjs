// Batch 2 live verification (Dec 9): does the deployed worker return
// Batch 2 CJ feed products with LIVE prices?
// Same body as the phone, fresh:true to force a live search, polling
// like the phone's fillIn until the full list lands.
// Queries chosen so ONLY Batch 2 feeds can answer them, plus bras and
// baby bottles re-checks (must still be real after the deploy).
// Run: node hidden_files/live-cj-batch2-verify.mjs
// Costs real OpenAI cents per search (~30-60c each) — run once.
const BATCH2_STORES = new Set([
  'Perfumania', 'FragranceShop', 'Diecast', 'SoccerGarage', 'SoccerGarage.com',
  'Jeulia', 'Puma Golf', 'Cobra Golf', 'UNice', 'GameFly', 'Watch Gang',
  'YUPLAY', 'Bruno Marc', 'Dream Pairs', 'Nortiv 8', 'Torras', 'Ugreen',
  'Aurzen', 'Horow', 'SwitchBot', 'MOVA', 'X-Sense', 'Topo', 'FuFu&Gaga',
  'Kincmo', 'Allswater', 'Destira', 'Cashmere Boutique', 'Durango',
  'VY Jewelry', 'Amore Mall', 'Bc Babycare', 'RSE', 'ISEE Hair',
  'GameFly Rentals', 'GameFly Sales', 'Pine Meadow', 'Aootek', 'Homsee',
  'Click & Grow', 'Creality',
]);
async function once(query, label, fresh) {
  const body = JSON.stringify({ query, stores: [], near: '', near_me: false, country: 'US', currency: 'USD', fresh: !!fresh });
  const t0 = Date.now();
  const r = await fetch('https://ain-shop.natimedwed.workers.dev/api/shop/search', {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'User-Agent': 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1' },
    body,
    signal: AbortSignal.timeout(90000),
  });
  const ms = Date.now() - t0;
  const text = await r.text();
  let j;
  try {
    j = JSON.parse(text);
  } catch (e) {
    console.log(`[${label}] HTTP ${r.status} in ${(ms / 1000).toFixed(1)}s | NON-JSON RESPONSE: ${text.slice(0, 200)}`);
    return { partial: false, products: [], error: 'non-json http ' + r.status };
  }
  const prods = j.products || [];
  const b2 = prods.filter((p) => BATCH2_STORES.has(p.store));
  console.log(`[${label}] HTTP ${r.status} in ${(ms / 1000).toFixed(1)}s | cached=${!!j.cached} from_memory=${!!j.from_memory} source=${j.source || ''} partial=${!!j.partial} total=${j.total} n=${prods.length} batch2=${b2.length} error=${j.error || ''}`);
  prods.forEach((p) => console.log(`  ${BATCH2_STORES.has(p.store) ? '[B2] ' : '      '}${p.title} — ${p.store} — ${p.price_text || p.price || ''}`));
  return j;
}
async function search(query, b2stores) {
  const first = await once(query, query + ' t0', true);
  if (first && first.partial) {
    for (let i = 1; i <= 8; i++) {
      await new Promise((r) => setTimeout(r, 4000));
      const j = await once(query, query + ' poll+' + (i * 4) + 's', false);
      if (j && !j.partial) { console.log(`FULL LIST LANDED for "${query}" on poll ${i}`); return j; }
    }
    console.log(`STILL PARTIAL for "${query}" after 8 polls`);
    return first;
  }
  return first;
}
const QUERIES = ['perfume', 'diecast cars', 'soccer jersey', 'wedding ring', 'golf shoes', 'bras', 'baby bottles'];
for (const q of QUERIES) {
  console.log('===== LIVE SEARCH:', q, '=====');
  await search(q);
}
