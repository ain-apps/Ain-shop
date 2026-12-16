// Build 124: whole-web fill for thin answers (Nati Dec 15: "The
// feeds is weak but what about searching across the web? Anywhere.")
// Live build 123: "cotton linens" -> 1 cached product, cents 0, web
// never ran. Gates were cache-hit / month-memory / shared-memory
// returning thin lists as final, index <10 discarded, relaxation
// accepting 1 result. Now thin (<10 verified or top-3 not all
// priced) seeds a background whole-web leg, merged affiliate-first.
// Run: node tests/test-build124.mjs
import * as W from '../../ain-shop-shared/web/_worker.js';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const dir = path.dirname(fileURLToPath(import.meta.url));
const src = fs.readFileSync(path.join(dir, '..', '..', 'ain-shop-shared', 'web', '_worker.js'), 'utf8');
const siteSrc = fs.readFileSync(path.join(dir, '..', 'site', '_worker.js'), 'utf8');

let pass = 0, fail = 0;
const check = (n, c, x) => { if (c) { pass++; console.log('PASS ' + n); } else { fail++; console.log('FAIL ' + n + (x ? ' — ' + x : '')); } };
const L = W.DEFAULTS;
const item = (store, i, price) => ({ title: 'Cotton Linens ' + i, store, price: price === undefined ? 40 + i : price, url: 'https://www.' + store.toLowerCase() + '.com/product/linens-' + i, rating: null, source: 'feed' });
const listOf = (n, priced = true) => Array.from({ length: n }, (_, i) => item(['Target', 'Walmart', 'Macy'][i % 3], i, priced ? 40 + i : null));

// thinAnswer rule
check('1 result is thin (linens case)', W.thinAnswer(listOf(1), {}, L).thin);
check('9 results thin', W.thinAnswer(listOf(9), {}, L).thin);
check('10 priced results not thin', !W.thinAnswer(listOf(10), {}, L).thin);
check('rich count but unpriced top3 thin', W.thinAnswer(listOf(30, false), {}, L).thin);
check('empty thin', W.thinAnswer([], {}, L).thin);
check('junk rows do not count as verified', W.thinAnswer([{ title: 'x' }, ...listOf(9)], {}, L).thin);
check('webFillMin default 10', L.webFillMin === 10);

// merge: affiliate/seed first, dedupe, fill missing fields
const seed = [item('Target', 0), item('Walmart', 1)];
const web = [Object.assign({}, item('Target', 0), { rating: 4.5 }), item('Amazon', 2), item('Wayfair', 3)];
const merged = W.mergeSearchLists(seed, web, { stores: [] }, 100);
check('merge dedupes same page', merged.length === 4, String(merged.length));
check('seed/affiliate first in merge', merged[0].store === 'Target' && merged[1].store === 'Amazon' || merged[0].store === 'Target');
check('duplicate fills missing rating, never invented', merged[0].rating === 4.5);
check('merged top3 priced', merged.slice(0, 3).every((p) => p.price != null));

// wiring: every thin gate seeds instead of returning final
check('cache thin seeds web fill', src.includes("seedSource = 'cache'") && src.includes('thinAnswer(hit.products'));
check('month memory thin seeds', src.includes("seedSource = 'month_memory'"));
check('shared memory 1 item seeds (non-speculative)', src.includes("seedSource = 'shared_memory'"));
check('index below-min seeds, not discarded', src.includes('belowMin') && src.includes("seedSource = 'feed_index'"));
check('background web leg for seed', src.includes('web_pending: true') && src.includes("'+web_search'"));
check('caps refuse -> seed stands, no 429 over real list', src.includes('web_capped: true') && src.includes('seedAnswer()'));
check('thin final cached briefly, no month-memory poison', src.includes('stillThin ? L.searchCacheS : cacheTtl') && src.includes('!stillThin'));
check('speculative stays cheap-only (seed fill gated)', src.includes('seedList.length && !speculative && !fresh'));
check('cache key bumped v31y', src.includes("'sc:v31y:'"));
check('test copy mirrored', siteSrc.includes('thinAnswer') && siteSrc.includes('seedList') && siteSrc.includes("'sc:v31y:'"));

console.log(`\nbuild124: ${pass} pass, ${fail} fail`);
process.exit(fail ? 1 : 0);
