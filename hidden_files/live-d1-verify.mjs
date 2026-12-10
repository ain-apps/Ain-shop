// D1 live verification (Dec 9, 2026): the D1 worker is live (version 37).
// Standard checks (bras, bottles US+GB, socks, screws, half inch) plus
// Batch 2 queries — Batch 2 products must actually appear (by store).
// Same POST body as the phone. Run: node hidden_files/live-d1-verify.mjs
async function once(query, label, fresh, country = 'US') {
  const body = JSON.stringify({ query, stores: [], near: '', near_me: false, country, currency: country === 'US' ? 'USD' : 'GBP', fresh: !!fresh });
  const t0 = Date.now();
  let r, text;
  try {
    r = await fetch('https://ain-shop.natimedwed.workers.dev/api/shop/search', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'User-Agent': 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1' },
      body,
      signal: AbortSignal.timeout(90000),
    });
    text = await r.text();
  } catch (e) {
    console.log(`[${label}] ERROR in ${((Date.now() - t0) / 1000).toFixed(1)}s: ${e.message}`);
    return null;
  }
  const ms = Date.now() - t0;
  let j;
  try { j = JSON.parse(text); } catch (e) {
    console.log(`[${label}] HTTP ${r.status} in ${(ms / 1000).toFixed(1)}s | NON-JSON: ${text.slice(0, 200)}`);
    return null;
  }
  const prods = j.products || [];
  console.log(`[${label}] HTTP ${r.status} in ${(ms / 1000).toFixed(1)}s | cached=${!!j.cached} from_memory=${!!j.from_memory} source=${j.source || ''} partial=${!!j.partial} total=${j.total} n=${prods.length} error=${j.error || ''}`);
  prods.slice(0, 12).forEach((p) => console.log(`  ${p.title} — ${p.store} — ${p.price_text || p.price || ''}`));
  return j;
}
// Batch 2 stores by query (a hit = at least one result from these stores).
const B2 = {
  perfume: ['perfumania', 'fragranceshop', 'fragrance shop'],
  'diecast cars': ['diecast'],
  'soccer jersey': ['soccergarage', 'soccer garage'],
  'golf shoes': ['puma golf', 'cobra golf', 'pinemeadow', 'pine meadow'],
  'wedding ring': ['jeulia'],
};
const CHECKS = [
  ['bras', 'bras-normal', false, 'US'],
  ['bras', 'bras-fresh', true, 'US'],
  ['baby bottles', 'bottles-normal', false, 'US'],
  ['baby bottles', 'bottles-fresh', true, 'US'],
  ['baby bottles', 'bottles-gb-fresh', true, 'GB'],
  ["men's socks size 10", 'socks10', false, 'US'],
  ['drywall screws', 'screws', false, 'US'],
  ['half inch drywall', 'halfinch', false, 'US'],
  ['perfume', 'perfume-fresh', true, 'US'],
  ['diecast cars', 'diecast-fresh', true, 'US'],
  ['soccer jersey', 'soccer-fresh', true, 'US'],
  ['golf shoes', 'golfshoes-fresh', true, 'US'],
  ['wedding ring', 'ring-fresh', true, 'US'],
];
for (const [q, label, fresh, country] of CHECKS) {
  console.log('===== ' + label + ' =====');
  const j = await once(q, label, fresh, country);
  if (B2[q] && j) {
    const stores = (j.products || []).map((p) => String(p.store || '').toLowerCase());
    const hit = stores.some((s) => B2[q].some((b) => s.includes(b)));
    console.log(`  BATCH2 ${hit ? 'HIT' : 'MISS'} — stores seen: ${[...new Set(stores)].join(', ') || '(none)'}`);
  }
}
console.log('DONE');
