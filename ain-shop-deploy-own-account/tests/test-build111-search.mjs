// AIN Shop — build 111: search any store across the web (TEST COPY ONLY).
// NO live searches, NO network: fetch is stubbed so every store page
// refuses us (403, the way Lowe's/Menards bot protection does) and every
// robots.txt is unreachable. Imports the real searchPlan, domainFor,
// storeName, processSearchResults and enrich from
// ain-shop-shared/web/_worker.js and composeSearchSpeech from turnvoice.js.
// Run: node test-build111-search.mjs
import * as W from '../../ain-shop-shared/web/_worker.js';
import { composeSearchSpeech } from '../../ain-shop-shared/web/turnvoice.js';

let pass = 0, fail = 0;
function check(name, cond) {
  if (cond) { pass++; console.log('PASS', name); }
  else { fail++; console.log('FAIL', name); }
}

// ---- stubbed fetch: bot protection everywhere ----
globalThis.fetch = async (u, opts) => {
  const s = String(u);
  if (s.includes('/robots.txt')) throw new Error('robots unreachable');
  if (s.includes('9999999')) return { ok: false, status: 404 };   // dead link
  return { ok: false, status: 403 };   // page refuses to be read
};
// Fake D1: nothing cached, writes accepted.
const fakeDb = {
  prepare: () => ({ bind: () => ({ first: async () => null, run: async () => ({}) }), run: async () => ({}) }),
};
const env = { BAIN_DB: fakeDb };
const L = W.DEFAULTS;

// ---- 1. spoken store names map to their domains ----
check("domainFor('Menards') is menards.com", W.domainFor('Menards') === 'menards.com');
check("domainFor('Ace Hardware') is acehardware.com", W.domainFor('Ace Hardware') === 'acehardware.com');
check("domainFor('Tractor Supply') is tractorsupply.com", W.domainFor('Tractor Supply') === 'tractorsupply.com');
check("domainFor('Harbor Freight') is harborfreight.com", W.domainFor('Harbor Freight') === 'harborfreight.com');
check("domainFor('Dollar Tree') is dollartree.com", W.domainFor('Dollar Tree') === 'dollartree.com');
check("domainFor('Family Dollar') is familydollar.com", W.domainFor('Family Dollar') === 'familydollar.com');
check("storeName(menards.com URL) is Menards", W.storeName('https://www.menards.com/main/p-1444422687094.htm') === 'Menards');
check("storeName(lowes.com URL) is Lowe's", W.storeName('https://www.lowes.com/pd/DEWALT-20V-Drill/1234567') === "Lowe's");

// ---- 2. a plain query deep-searches the home-improvement stores too ----
const plan = W.searchPlan(W.cleanQuery({ query: 'drywall' }));
const deep = plan.filter((p) => p.deep).map((p) => p.domains[0]);
check('default plan deep-searches Home Depot', deep.includes('homedepot.com'));
check("default plan deep-searches Lowe's", deep.includes('lowes.com'));
check('default plan deep-searches Menards', deep.includes('menards.com'));

// ---- 3. the pipeline keeps real panels from stores that refuse to be read ----
const web = {
  items: [
    { title: 'USG Sheetrock Brand 1/2 in. x 4 ft. x 8 ft. UltraLight Drywall Panels', short_name: 'USG drywall panel 4x8', store: "Lowe's", price: 16.68, price_text: '$16.68', url: 'https://www.lowes.com/pd/USG-Sheetrock-Brand-1-2-in-x-4-ft-x-8-ft-UltraLight-Drywall-Panels/1234567', source: 'web' },
    { title: 'USG Sheetrock Brand 1/2 in. x 4 ft. x 8 ft. UltraLight Drywall Panels', short_name: 'USG drywall panel 4x8', store: 'Menards', price: 15.99, price_text: '$15.99', url: 'https://www.menards.com/main/p-1444422687094.htm', source: 'web' },
    { title: 'USG Sheetrock Brand 1/2 in. x 4 ft. x 8 ft. UltraLight Drywall Panels', short_name: 'USG drywall panel 4x8', store: 'The Home Depot', price: 16.68, price_text: '$16.68', url: 'https://www.homedepot.com/p/USG-Sheetrock-Brand-1-2-in-x-4-ft-x-8-ft-UltraLight-Drywall-Panels/123456789', source: 'web' },
    // a review article about drywall must still drop
    { title: 'Best drywall panels 2026', short_name: 'best drywall panels', store: 'Bob Vila', price: null, url: 'https://www.bobvila.com/articles/best-drywall-panels/', source: 'web' },
  ],
  urls: [], cents: 0, text: '', incomplete: 0,
};
const q = W.cleanQuery({ query: 'drywall' });
const out = await W.processSearchResults(env, web, null, q, L, false);
const outStores = out.list.map((p) => p.store);
check("Lowe's panel survives when its page refuses us", outStores.includes("Lowe's"));
check('Menards panel survives when its page refuses us', outStores.includes('Menards'));
check('Home Depot panel survives', outStores.includes('The Home Depot'));
check('review article still drops', !out.list.some((p) => (p.url || '').includes('bobvila.com')));
check('total counts the survivors', out.total === out.list.length && out.total >= 3);

// ---- 4. a dead link still drops ----
// (Menards, not a NO_FETCH store, so its page is actually fetched and the
// 404 is seen. NO_FETCH stores like Lowe's are never fetched at all —
// their cited links are trusted by design, v37.)
const webDead = {
  items: [
    { title: 'USG Sheetrock Drywall Panels', short_name: 'USG drywall panel', store: 'Menards', price: 16.68, price_text: '$16.68', url: 'https://www.menards.com/main/p-9999999.htm', source: 'web' },
  ],
  urls: [], cents: 0, text: '', incomplete: 0,
};
const outDead = await W.processSearchResults(env, webDead, null, q, L, false);
check('dead link still drops', outDead.list.length === 0 && outDead.total === 0);

// ---- 5. the spoken count is said once, and only once the list is final ----
// A partial answer names no number; a final answer names the final number.
const p1 = { title: 'USG Sheetrock Drywall Panel', short_name: 'USG drywall panel', store: "Lowe's", price: 16.68 };
const p2 = { title: 'USG Sheetrock Drywall Panel 4x10', short_name: 'USG drywall panel 4x10', store: 'The Home Depot', price: 18.60 };
const partialSay = composeSearchSpeech([p1, p2], 6, 'garbage cans', true);
check('partial answer says no number', !/found \d+/.test(partialSay) && partialSay.includes('first results'));
const finalSay = composeSearchSpeech([p1, p2], 6, 'garbage cans', false);
check('final answer says the final number once', (finalSay.match(/Found 6 results/g) || []).length === 1);
const oneSay = composeSearchSpeech([p1], 1, 'garbage cans', false);
check('final answer for one result is singular', oneSay.includes('Found 1 result for'));
const emptySay = composeSearchSpeech([], 0, 'drywall', false);
check('empty answer says nothing found', emptySay.includes("couldn't find"));

// ---- 6. a named store with an apostrophe keeps its own items ----
// (Build 111 fix: wantsStore used plain substring matching, so "Lowe's"
// never matched "lowes.com" and every genuine Lowe's item was dropped
// whenever Lowe's was the named store — same for BJ's and Sam's Club.)
check("domainFor(\"Sam's Club\") is samsclub.com", W.domainFor("Sam's Club") === 'samsclub.com');
check("domainFor(\"Lowe's\") is lowes.com", W.domainFor("Lowe's") === 'lowes.com');
check('wantsStore keeps Lowe\'s for lowes.com', W.wantsStore({ stores: ['lowes.com'] }, "Lowe's") === true);
check("wantsStore keeps BJ's for bjs.com", W.wantsStore({ stores: ['bjs.com'] }, "BJ's") === true);
check("wantsStore keeps Sam's Club for samsclub.com", W.wantsStore({ stores: ['samsclub.com'] }, "Sam's Club") === true);
check('wantsStore drops Walmart when only Lowe\'s is named', W.wantsStore({ stores: ['lowes.com'] }, 'Walmart') === false);
check('wantsStore with no named store keeps everything', W.wantsStore({ stores: [] }, "Lowe's") === true);
const qLowes = W.cleanQuery({ query: 'drywall panels', stores: ['lowes.com'] });
const outLowes = await W.processSearchResults(env, web, null, qLowes, L, false);
check("pipeline with stores=['lowes.com'] keeps the Lowe's panel", outLowes.list.some((p) => p.store === "Lowe's") && outLowes.total >= 1);
check("pipeline with stores=['lowes.com'] drops other stores", !outLowes.list.some((p) => p.store === 'Menards' || p.store === 'The Home Depot'));
const webBjs = {
  items: [
    { title: 'Kirkland Signature Paper Towels 12 Rolls', short_name: 'Kirkland paper towels', store: "BJ's", price: 19.99, price_text: '$19.99', url: 'https://www.bjs.com/product/kirkland-paper-towels-12-rolls/123456', source: 'web' },
  ],
  urls: [], cents: 0, text: '', incomplete: 0,
};
const qBjs = W.cleanQuery({ query: 'paper towels', stores: ["BJ's"] });
const outBjs = await W.processSearchResults(env, webBjs, null, qBjs, L, false);
check("pipeline with stores=[\"BJ's\"] keeps the BJ's item", outBjs.list.length === 1 && outBjs.total === 1);

console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
