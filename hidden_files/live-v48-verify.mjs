// v48 live verification (Dec 10, 2026): speed squeeze + name greeting.
// 1. Served assets byte-compared to local + name/squeeze markers.
// 2. Fresh searches socks / bras / perfume (v47: 4.7s / 5.1s / 1.6s).
// Run: node hidden_files/live-v48-verify.mjs  (log to live-v48-verify.log)
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
const BASE = 'https://ain-shop.natimedwed.workers.dev';
const WEB = '/home/hatch/workspace/goals/ain-shop-voice-only-shopping-app/files/ain-shop-shared/web';
const UA = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1';
const md5 = (s) => createHash('md5').update(s).digest('hex');
async function asset(path, markers) {
  const local = readFileSync(WEB + path, 'utf8');
  const r = await fetch(BASE + path, { headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(60000) });
  const live = await r.text();
  const same = live === local;
  console.log(`[asset ${path}] HTTP ${r.status} live=${live.length} local=${local.length} md5live=${md5(live).slice(0, 12)} md5local=${md5(local).slice(0, 12)} BYTE-IDENTICAL=${same}`);
  for (const m of markers || []) console.log(`    marker ${JSON.stringify(m)}: ${live.includes(m)}`);
  return same;
}
console.log('===== v48 LIVE ASSETS =====');
await asset('/name.js', ['bain:name', 'BAIN_NAME', 'live since v48']);
await asset('/turntalk.js', ['listenLine', 'bargeInGreeting', '_expectingName', 'isNameAnswer']);
await asset('/ai.js', ['BAIN_NAME', 'expectingName', 'nameTurn']);
await asset('/monthmemory.js', ['mapLimitLocal(items || [], 10']);
await asset('/app.js', ['nameInput', 'nameSave']);
const idx = await fetch(BASE + '/pages/index.html', { headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(60000) });
const idxText = await idx.text();
const idxLocal = readFileSync(WEB + '/pages/index.html', 'utf8');
console.log(`[asset /pages/index.html] HTTP ${idx.status} live=${idxText.length} local=${idxLocal.length} BYTE-IDENTICAL=${idxText === idxLocal}`);
console.log(`    marker name.js script tag: ${idxText.includes('name.js')}`);
console.log(`    marker nameInput: ${idxText.includes('nameInput')}`);

async function once(query, label) {
  const body = JSON.stringify({ query, stores: [], near: '', near_me: false, country: 'US', currency: 'USD', fresh: true });
  const t0 = Date.now();
  let r;
  try {
    r = await fetch(BASE + '/api/shop/search', { method: 'POST', headers: { 'content-type': 'application/json', 'User-Agent': UA }, body, signal: AbortSignal.timeout(120000) });
  } catch (e) { console.log(`[${label}] FETCH ERROR in ${((Date.now() - t0) / 1000).toFixed(1)}s: ${e.message}`); return null; }
  const ms = Date.now() - t0;
  const text = await r.text();
  let j;
  try { j = JSON.parse(text); } catch (e) { console.log(`[${label}] HTTP ${r.status} in ${(ms / 1000).toFixed(1)}s | NON-JSON: ${text.slice(0, 200)}`); return null; }
  const prods = j.products || [];
  const stores = [...new Set(prods.map((p) => p.store))];
  console.log(`[${label}] HTTP ${r.status} in ${(ms / 1000).toFixed(1)}s | cached=${!!j.cached} from_memory=${!!j.from_memory} source=${j.source || ''} partial=${!!j.partial} total=${j.total} n=${prods.length} stores(${stores.length})=${stores.join(', ')} error=${j.error || ''}`);
  prods.slice(0, 8).forEach((p, i) => console.log(`  ${i + 1}. ${p.title} — ${p.store} — ${p.price_text || p.price || ''}`));
  if (prods.length > 8) console.log(`  ... +${prods.length - 8} more`);
  return j;
}
console.log('===== v48 FRESH SEARCHES =====');
await once("men's socks size 10", "men's socks size 10 FRESH");
await once('bras', 'bras FRESH');
await once('perfume', 'perfume FRESH');
console.log('DONE');
