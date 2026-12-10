// Rollback live verification (D1 plan step 1): is search working again on the
// rolled-back bundle? Same POST body as the phone. Run:
// node hidden_files/live-rollback-verify.mjs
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
const CHECKS = [
  ['bras', 'bras-normal', false, 'US'],
  ['bras', 'bras-fresh', true, 'US'],
  ['baby bottles', 'bottles-normal', false, 'US'],
  ['baby bottles', 'bottles-fresh', true, 'US'],
  ['baby bottles', 'bottles-gb-fresh', true, 'GB'],
  ["men's socks size 10", 'socks10', false, 'US'],
  ['drywall screws', 'screws', false, 'US'],
  ['half inch drywall', 'halfinch', false, 'US'],
];
for (const [q, label, fresh, country] of CHECKS) {
  console.log('===== ' + label + ' =====');
  await once(q, label, fresh, country);
}
console.log('DONE');
