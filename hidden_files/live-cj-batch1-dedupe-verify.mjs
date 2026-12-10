// Batch 1 dedupe live verification (Dec 9): the polluted headphones
// search-cache entry (14 EE items, total 31) was deleted from D1; the
// year-long monthMemory record (clean, 7 EE) is untouched. This checks:
//   1. the next search serves the clean answer (7 EE, total 24);
//   2. after the 5-minute fresh window, the repeat (longServe path)
//      still shows 7 EE / total 24 — the dedupe holds, no growth.
// Same phone-shaped POST, no Origin header.
async function once(query, label) {
  const body = JSON.stringify({ query, stores: [], near: '', near_me: false, country: 'US', currency: 'USD' });
  const t0 = Date.now();
  const r = await fetch('https://ain-shop.natimedwed.workers.dev/api/shop/search', {
    method: 'POST', headers: { 'content-type': 'application/json' }, body,
    signal: AbortSignal.timeout(90000)
  });
  const ms = Date.now() - t0;
  const j = await r.json();
  const ee = (j.products || []).filter((p) => p.store === 'Electronic Express');
  const titles = ee.map((p) => p.title);
  const dupes = titles.length - new Set(titles).size;
  console.log(`[${label}] HTTP ${r.status} in ${ms}ms | cached=${!!j.cached} partial=${!!j.partial} from_memory=${!!j.from_memory} popular=${!!j.popular} total=${j.total} products=${(j.products || []).length} EE=${ee.length} EE_dupes=${dupes}`);
  ee.forEach((p) => console.log(`    - ${p.title} — price=${p.price_text || p.price} source=${p.price_source || ''}`));
  return j;
}
console.log('===== headphones, right after cache clear =====');
await once('headphones', 't0');
console.log('waiting 310s for the fresh window to pass...');
await new Promise((r) => setTimeout(r, 310000));
console.log('===== headphones, repeat (longServe path) =====');
await once('headphones', 't+310s');
console.log('waiting 10s, one more repeat to confirm no growth...');
await new Promise((r) => setTimeout(r, 10000));
await once('headphones', 't+320s');
