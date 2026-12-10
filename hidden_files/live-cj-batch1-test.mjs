// Batch 1 live verification (Dec 9): does the deployed worker return
// CJ Tech For Less and Creality US feed products with LIVE prices?
// 3 searches, exactly as the phone does them (same body, no Origin
// header), polling like the phone's fillIn until the full list lands.
// Queries: '3d printer' (Creality + TFL + EE sell these), 'laptop
// battery' (TFL sells these), 'headphones' (EE — re-check after the
// loader change; memory/popular path).
// Run: node hidden_files/live-cj-batch1-test.mjs
// Costs real OpenAI cents per search (~30-60c each) — run once.
async function once(query, label) {
  const body = JSON.stringify({ query, stores: [], near: '', near_me: false, country: 'US', currency: 'USD' });
  const t0 = Date.now();
  const r = await fetch('https://ain-shop.natimedwed.workers.dev/api/shop/search', {
    method: 'POST', headers: { 'content-type': 'application/json' }, body,
    signal: AbortSignal.timeout(90000)
  });
  const ms = Date.now() - t0;
  const j = await r.json();
  console.log(`[${label}] HTTP ${r.status} in ${ms}ms | cached=${!!j.cached} partial=${!!j.partial} total=${j.total} products=${(j.products || []).length} error=${j.error || ''}`);
  for (const store of ['Creality', 'Tech For Less', 'Electronic Express']) {
    const items = (j.products || []).filter((p) => p.store === store);
    console.log(`  ${store} items: ${items.length}`);
    items.forEach((p) => console.log(`    - ${p.title} — price=${p.price_text || p.price} source=${p.price_source || ''} — ${p.url}`));
  }
  return j;
}
async function search(query) {
  const first = await once(query, query + ' t0');
  if (first && first.partial) {
    for (let i = 1; i <= 8; i++) {
      await new Promise((r) => setTimeout(r, 4000));
      const j = await once(query, query + ' poll+' + (i * 4) + 's');
      if (j && !j.partial) { console.log(`FULL LIST LANDED for "${query}" on poll ${i}`); return j; }
    }
    console.log(`STILL PARTIAL for "${query}" after 8 polls`);
    return first;
  }
  return first;
}
for (const q of ['3d printer', 'laptop battery', 'headphones']) {
  console.log('===== LIVE SEARCH:', q, '=====');
  await search(q);
}
