// v46 live verification (Dec 10, 2026): Tier 1 head-noun gate deploy 05fb0f9e.
// Fresh searches (live path) for the bottle fix + group testing the user
// asked for: clothes, games, toys, electronics, kitchen, house. Plus
// index-first probes (video game, perfume, wig) that must answer from D1.
// Costs real OpenAI cents per fresh search (~30-60c).
// Run: node hidden_files/live-v46-verify.mjs
const UA = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1';
async function once(query, label, fresh, country = 'US', currency = 'USD') {
  const body = JSON.stringify({ query, stores: [], near: '', near_me: false, country, currency, fresh: !!fresh });
  const t0 = Date.now();
  let r;
  try {
    r = await fetch('https://ain-shop.natimedwed.workers.dev/api/shop/search', {
      method: 'POST', headers: { 'content-type': 'application/json', 'User-Agent': UA }, body,
      signal: AbortSignal.timeout(120000),
    });
  } catch (e) {
    console.log(`[${label}] FETCH ERROR in ${((Date.now() - t0) / 1000).toFixed(1)}s: ${e.message}`);
    return null;
  }
  const ms = Date.now() - t0;
  const text = await r.text();
  let j;
  try { j = JSON.parse(text); } catch (e) {
    console.log(`[${label}] HTTP ${r.status} in ${(ms / 1000).toFixed(1)}s | NON-JSON: ${text.slice(0, 200)}`);
    return null;
  }
  const prods = j.products || [];
  const stores = [...new Set(prods.map((p) => p.store))];
  console.log(`[${label}] HTTP ${r.status} in ${(ms / 1000).toFixed(1)}s | cached=${!!j.cached} from_memory=${!!j.from_memory} source=${j.source || ''} partial=${!!j.partial} total=${j.total} n=${prods.length} stores(${stores.length})=${stores.join(', ')} error=${j.error || ''}`);
  prods.slice(0, 12).forEach((p, i) => console.log(`  ${i + 1}. ${p.title} — ${p.store} — ${p.price_text || p.price || ''}${p.price_source ? ' [' + p.price_source + ']' : ''}`));
  if (prods.length > 12) console.log(`  ... +${prods.length - 12} more`);
  return j;
}
async function batch(label, jobs) {
  console.log(`===== ${label} =====`);
  await Promise.all(jobs.map(([q, l, f, c, cur]) => once(q, l, f, c, cur)));
}
await batch('v46 FRESH — bottle fix (US bras/bottles, GB bottles)', [
  ['baby bottles', 'baby bottles US FRESH', true, 'US', 'USD'],
  ['bras', 'bras FRESH', true, 'US', 'USD'],
  ['baby bottles', 'baby bottles GB FRESH', true, 'GB', 'GBP'],
]);
await batch('v46 FRESH — socks/drywall + clothes', [
  ["men's socks size 10", "men's socks size 10 FRESH", true, 'US', 'USD'],
  ['drywall screws', 'drywall screws FRESH', true, 'US', 'USD'],
  ['dress', 'dress FRESH (clothes)', true, 'US', 'USD'],
]);
await batch('v46 FRESH — toys/electronics/kitchen', [
  ['lego sets', 'lego sets FRESH (toys)', true, 'US', 'USD'],
  ['headphones', 'headphones FRESH (electronics)', true, 'US', 'USD'],
  ['blender', 'blender FRESH (kitchen)', true, 'US', 'USD'],
]);
await batch('v46 FRESH — house/games + index probes', [
  ['lamp', 'lamp FRESH (house)', true, 'US', 'USD'],
  ['nintendo switch game', 'nintendo switch game FRESH (games)', true, 'US', 'USD'],
  ['video game', 'video game index-probe', false, 'US', 'USD'],
  ['perfume', 'perfume index-probe', false, 'US', 'USD'],
]);
console.log('DONE');
