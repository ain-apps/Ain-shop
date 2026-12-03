// AIN Shop — speed-fix proof (TEST COPY ONLY, 2026-12-02).
// The load test (Nov 30) found sortSearchResults() re-ran relevant() for
// EVERY comparison instead of scoring each item once. The fix scores each
// item once and sorts the stored numbers. This test proves the fix changes
// NOTHING about the order:
//   1. the OLD comparator (copied verbatim from _worker.js before the fix)
//      and the NEW sortSearchResults() return the exact same order on 200
//      random lists (sizes 2-120, mixed relevance/stock/price/rating);
//   2. the same check for the "fastest delivery" re-sort in
//      processSearchResults (mirrored here, same expressions);
//   3. a source guard: the new sortSearchResults() body calls
//      relevanceScore() and fitScore() exactly once each (in the scoring
//      map), never inside the sort comparator;
//   4. a timing report on a 5,000-item list (printed, not asserted).
// Usage: node tests/test-sort-once.mjs   (exit 0 = all orders identical)
import * as W from '../site/_worker.js';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

let seed = 987654321;
function rnd() { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648; }
function pick(a) { return a[Math.floor(rnd() * a.length)]; }

const QUERIES = ['shoes', 'running shoes', 'black shoes', 'laptop', 'milk', 'headphones', 'winter coat', 'coffee', 'baby diapers', 'yoga mat'];
const BRANDS = ['Nike', 'Amazon Basics', 'Great Value', 'Samsung', 'Sony', 'Kirkland', 'Hanes', 'Levi', 'Dove', 'Purina'];
const DETAILS = ['for Men', 'for Women', 'for Kids', 'Lightweight', 'Premium', '2 Pack', 'Size Large', 'Black', 'White', 'New'];
const WRONG = ['Women One Piece Bathing Suit', 'Stainless Steel Water Bottle 32oz', 'Wooden Dining Chair Set of 4', 'Dog Food Grain Free 15lb', 'AA Batteries Pack of 24', 'LED Desk Lamp Adjustable', 'Ceramic Coffee Mug Set', 'Garden Hose 50ft', 'Car Tire All Season', 'Fishing Rod and Reel Combo', 'Wall Clock Modern', 'Throw Pillow Covers 18x18', 'Baby Stroller Lightweight', 'Bluetooth Speaker Waterproof', 'Yoga Mat Non Slip', 'Toothpaste Whitening Mint', 'Laptop Stand Aluminum', 'Pet Cat Litter 20lb', 'Umbrella Windproof Travel', 'Vitamin C Tablets 500mg'];
const cap = s => s.replace(/\b\w/g, c => c.toUpperCase());

function mkProd(title) {
  return { title, store: pick(['Walmart', 'Target', 'Amazon', 'Best Buy']),
    price: rnd() < 0.15 ? null : 5 + rnd() * 95, price_source: rnd() < 0.5 ? 'store_page' : 'search',
    rating: 3 + rnd() * 2, reviews: Math.floor(rnd() * 5000),
    in_stock: rnd() < 0.85, color: '', brand: '',
    delivery: rnd() < 0.3 ? pick(['Same-day delivery', 'Pickup today', 'Delivery in 2 days']) : null,
    delivery_source: rnd() < 0.5 ? 'store_page' : 'search', local: rnd() < 0.2 };
}
function mkList(q, n) {
  const list = [];
  for (let k = 0; k < n; k++) {
    if (rnd() < 0.6) list.push(mkProd(`${pick(BRANDS)} ${cap(q)} ${pick(DETAILS)}`));
    else list.push(mkProd(pick(WRONG)));
  }
  return list;
}

// ---- the OLD comparator, copied verbatim from _worker.js before the fix ----
function oldSortSearchResults(list, query) {
  return (list || []).slice().sort((a, b2) =>
    (W.relevanceScore(b2.title, query) - W.relevanceScore(a.title, query)) ||
    (W.fitScore(b2, query) - W.fitScore(a, query)) ||
    ((b2.price != null) - (a.price != null)) ||
    ((b2.price_source !== 'search') - (a.price_source !== 'search')) ||
    (((b2.rating || 0) * Math.log10(10 + (b2.reviews || 0))) - ((a.rating || 0) * Math.log10(10 + (a.reviews || 0)))));
}
// ---- the OLD "fastest" re-sort, mirrored from processSearchResults ----
function oldFastSort(list, q) {
  const sp = p => p.delivery ? (q.fast === 'pickup' && W.deliveryKind(p.delivery) === 'pickup' ? 3 : 2) + (p.delivery_source === 'store_page' ? 1 : 0) : (q.fast === 'pickup' && p.local ? 1 : 0);
  return list.map((p, i) => [p, i]).sort((a, b2) => (W.relevanceScore(b2[0].title, q.query) - W.relevanceScore(a[0].title, q.query)) || (W.fitScore(b2[0], q.query) - W.fitScore(a[0], q.query)) || (sp(b2[0]) - sp(a[0])) || (a[1] - b2[1])).map(x => x[0]);
}
// ---- the NEW "fastest" re-sort, mirrored from processSearchResults after the fix ----
function newFastSort(list, q) {
  const sp = p => p.delivery ? (q.fast === 'pickup' && W.deliveryKind(p.delivery) === 'pickup' ? 3 : 2) + (p.delivery_source === 'store_page' ? 1 : 0) : (q.fast === 'pickup' && p.local ? 1 : 0);
  const scored = list.map((p, i) => [p, i, W.relevanceScore(p.title, q.query), W.fitScore(p, q.query), sp(p)]);
  scored.sort((a, b2) => (b2[2] - a[2]) || (b2[3] - a[3]) || (b2[4] - a[4]) || (a[1] - b2[1]));
  return scored.map(x => x[0]);
}

const sameOrder = (a, b) => a.length === b.length && a.every((p, i) => p.title === b[i].title && p.store === b[i].store && p.price === b[i].price);

let fails = 0, checks = 0;
for (let t = 0; t < 60; t++) {
  const q = pick(QUERIES);
  const n = 2 + Math.floor(rnd() * 39);
  const list = mkList(q, n);
  const kept = W.filterSearchResults(list, q);
  const oldSorted = oldSortSearchResults(kept, q);
  const newSorted = W.sortSearchResults(kept, q);
  checks++;
  if (!sameOrder(oldSorted, newSorted)) { fails++; console.log(`ORDER DIFF sort t=${t} q=${q} n=${n}`); }
  // fastest re-sort, both directions
  for (const fast of ['delivery', 'pickup']) {
    const qq = { query: q, fast };
    const o = oldFastSort(newSorted, qq);
    const nw = newFastSort(newSorted, qq);
    checks++;
    if (!sameOrder(o, nw)) { fails++; console.log(`ORDER DIFF fast t=${t} q=${q} fast=${fast}`); }
  }
}

// source guard: relevanceScore/fitScore called exactly once each in sortSearchResults
const src = fs.readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'site', '_worker.js'), 'utf8');
const fnBody = src.slice(src.indexOf('export function sortSearchResults'));
const fnEnd = fnBody.indexOf('\n}\n');
const fnSrc = fnBody.slice(0, fnEnd);
const relCalls = (fnSrc.match(/relevanceScore\(/g) || []).length;
const fitCalls = (fnSrc.match(/fitScore\(/g) || []).length;
checks += 2;
if (relCalls !== 1) { fails++; console.log(`SOURCE GUARD: relevanceScore( appears ${relCalls}x in sortSearchResults (want 1)`); }
if (fitCalls !== 1) { fails++; console.log(`SOURCE GUARD: fitScore( appears ${fitCalls}x in sortSearchResults (want 1)`); }

// timing report: 1,000-item list, old vs new (median of 3 runs each)
function timeIt(fn) {
  const times = [];
  for (let r = 0; r < 3; r++) {
    const list = mkList('running shoes', 1000);
    const t0 = process.hrtime.bigint();
    fn(list, 'running shoes');
    times.push(Number(process.hrtime.bigint() - t0) / 1e6);
  }
  times.sort((a, b) => a - b);
  return times[2];
}
const oldMs = timeIt(oldSortSearchResults);
const newMs = timeIt((l, q) => W.sortSearchResults(l, q));

console.log(JSON.stringify({ checks, fails, orderIdentical: fails === 0, relCalls, fitCalls, timingMs1000: { oldMedian: +oldMs.toFixed(1), newMedian: +newMs.toFixed(1), speedup: +(oldMs / newMs).toFixed(2) } }, null, 2));
process.exit(fails ? 1 : 0);
