// Batch 1 live re-check (Dec 9): the first run was cut off by head -80
// before 'laptop battery' finished enriching and before 'headphones'
// ran. Re-run both with full polling. Same phone-shaped POST, no
// Origin header. Costs real OpenAI cents only for a fresh search;
// a cache hit is free.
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
    items.forEach((p) => console.log(`    - ${p.title} — price=${p.price_text || p.price} source=${p.price_source || ''}`));
  }
  return j;
}
async function search(query) {
  const first = await once(query, query + ' t0');
  if (first && first.partial) {
    for (let i = 1; i <= 10; i++) {
      await new Promise((r) => setTimeout(r, 5000));
      const j = await once(query, query + ' poll+' + (i * 5) + 's');
      if (j && !j.partial) { console.log(`FULL LIST LANDED for "${query}" on poll ${i}`); return j; }
    }
    console.log(`STILL PARTIAL for "${query}" after 10 polls`);
    return first;
  }
  return first;
}
for (const q of ['laptop battery', 'headphones']) {
  console.log('===== LIVE SEARCH:', q, '=====');
  await search(q);
}
