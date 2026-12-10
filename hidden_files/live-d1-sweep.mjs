// D1 live sweep (Dec 9, 2026): repeated fresh searches to prove the
// 1102/timeout errors are gone. Before the D1 worker, 6 of 12 sampled
// fresh searches errored after the Batch 2 deploy; the fix must show
// 0 errors across a repeated sweep. Run after live-d1-verify.mjs passes:
// node hidden_files/live-d1-sweep.mjs
async function once(query, i) {
  const body = JSON.stringify({ query, stores: [], near: '', near_me: false, country: 'US', currency: 'USD', fresh: true });
  const t0 = Date.now();
  try {
    const r = await fetch('https://ain-shop.natimedwed.workers.dev/api/shop/search', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'User-Agent': 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1' },
      body,
      signal: AbortSignal.timeout(90000),
    });
    const text = await r.text();
    let j = null; try { j = JSON.parse(text); } catch (e) {}
    const err = !j ? 'non-json' : (j.error || '');
    const bad = r.status >= 500 || err === 'search_timeout' || /1102/.test(text);
    console.log(`[${i} ${query}] HTTP ${r.status} in ${((Date.now() - t0) / 1000).toFixed(1)}s | total=${j ? j.total : '?'} n=${j && j.products ? j.products.length : '?'} error=${err} ${bad ? '*** FAIL ***' : 'ok'}`);
    return !bad;
  } catch (e) {
    console.log(`[${i} ${query}] ERROR in ${((Date.now() - t0) / 1000).toFixed(1)}s: ${e.message} *** FAIL ***`);
    return false;
  }
}
const QUERIES = ['perfume', 'diecast cars', 'bras', 'baby bottles', 'headphones', 'soccer jersey', 'golf shoes', 'wedding ring', "men's socks size 10", 'drywall screws', 'laptop', '3d printer'];
let ok = 0;
for (let i = 0; i < QUERIES.length; i++) if (await once(QUERIES[i], i + 1)) ok++;
console.log(`SWEEP: ${ok}/${QUERIES.length} fresh searches clean (0 errors = pass)`);
