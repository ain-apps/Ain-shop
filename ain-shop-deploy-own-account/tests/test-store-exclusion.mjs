// Build 115 store exclusion (Dec 13, 2026): "search again, don't
// include Amazon" found nothing — exclusion did not exist and the app
// stayed stuck at Amazon. Covers: cleanQuery parses exclude_stores,
// excludedStore/dropExcluded, processSearchResults removes excluded
// stores even with no named stores, searchPlan gives an excluded
// store no deep leg, searchPrompt says do-not-include, stores.js
// scope() never re-imposes an excluded active store, ai.js schema
// exposes exclude_stores + all_stores, turnvoice cleans it.
// No live searches, no network.
// Run: node tests/test-store-exclusion.mjs
import * as W from '../../ain-shop-shared/web/_worker.js';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const dir = path.dirname(fileURLToPath(import.meta.url));
const webDir = path.join(dir, '..', '..', 'ain-shop-shared', 'web');

let pass = 0, fail = 0;
function check(name, cond, extra) {
  if (cond) { pass++; console.log('PASS ' + name); }
  else { fail++; console.log('FAIL ' + name + (extra ? ' — ' + extra : '')); }
}

// ---- cleanQuery ----
const q1 = W.cleanQuery({ query: 'wireless earbuds', exclude_stores: ['Amazon'] });
check('cleanQuery keeps exclude_stores', JSON.stringify(q1.exclude_stores) === '["Amazon"]');
const q2 = W.cleanQuery({ query: 'earbuds', exclude_stores: 'Amazon, Walmart' });
check('cleanQuery parses a comma string', JSON.stringify(q2.exclude_stores) === '["Amazon","Walmart"]');
const q3 = W.cleanQuery({ query: 'wireless earbuds' });
check('cleanQuery defaults exclude_stores to []', Array.isArray(q3.exclude_stores) && q3.exclude_stores.length === 0);

// ---- excludedStore / dropExcluded ----
check('excludedStore matches Amazon', W.excludedStore(q1, 'Amazon') === true);
check('excludedStore matches amazon.com', W.excludedStore(q1, 'amazon.com') === true);
check('excludedStore leaves Walmart alone', W.excludedStore(q1, 'Walmart') === false);
check('excludedStore with no exclusions is false', W.excludedStore(q3, 'Amazon') === false);
const mixed = [
  { title: 'JBL Vibe Beam True Wireless Earbuds', store: 'Amazon', price: 19.99, url: 'https://www.amazon.com/Wireless-Earbuds/dp/B0ABC12345' },
  { title: 'Sony WF-C510 Wireless Earbuds Bluetooth Headphones', store: 'Walmart', price: 24.99, url: 'https://www.walmart.com/ip/Wireless-Earbuds-Bluetooth/123456789' },
  { title: 'Apple AirPods Pro Wireless Earbuds', store: 'Target', price: 29.99, url: 'https://www.target.com/p/wireless-earbuds-bluetooth/-/A-12345678' },
];
check('dropExcluded removes only Amazon', W.dropExcluded(mixed, q1).map(p => p.store).join(',') === 'Walmart,Target');

// ---- processSearchResults: earbuds excluding Amazon, no named stores ----
const L = { maxResults: 100 };
const res = await W.processSearchResults({}, { items: mixed, urls: [] }, null, q1, L, true);
check('earbuds excluding Amazon returns non-Amazon results',
  res.list.length >= 1 && res.list.every(p => p.store !== 'Amazon'),
  JSON.stringify(res.list.map(p => p.store)));
const resAll = await W.processSearchResults({}, { items: mixed, urls: [] }, null, q3, L, true);
check('without exclusion Amazon results stay', resAll.list.some(p => p.store === 'Amazon'),
  JSON.stringify(resAll.list.map(p => p.store)));

// ---- searchPlan: no deep leg for an excluded store ----
const planEx = W.searchPlan(q1, false);
check('searchPlan gives Amazon no deep leg when excluded',
  !planEx.some(leg => leg.domains && leg.domains.some(d => d.includes('amazon'))),
  JSON.stringify(planEx));
const planAll = W.searchPlan(q3, false);
check('searchPlan still deep-searches Amazon when not excluded',
  planAll.some(leg => leg.domains && leg.domains.some(d => d.includes('amazon'))));

// ---- searchPrompt says do-not-include ----
const prompt = W.searchPrompt(q1, false);
check('searchPrompt names the excluded store', /Do NOT include products from: Amazon/.test(prompt));

// ---- stores.js scope(): excluded active store is not re-imposed ----
globalThis.window = globalThis;
globalThis.localStorage = { getItem: () => null, setItem: () => {} };
globalThis.document = { getElementById: () => null, addEventListener: () => {}, readyState: 'complete' };
globalThis.BAIN_APP = { S: { results: [], shown: 0 }, status: () => {}, announce: () => {}, sayNative: () => {}, render: () => {}, t: (k) => k };
eval(fs.readFileSync(path.join(webDir, 'stores.js'), 'utf8'));
const ST = globalThis.BAIN_STORES;
ST.go('Amazon', { quiet: true });
check('setup: active store is Amazon', ST.active() && ST.active().name === 'Amazon');
const scoped = ST.scope({ query: 'wireless earbuds', exclude_stores: ['Amazon'] });
check('scope() does not re-impose excluded Amazon', !(scoped.stores || []).includes('Amazon'),
  JSON.stringify(scoped.stores));
check('scope() leaves the excluded store (back to all stores)', ST.active() === null);
const scoped2 = ST.scope({ query: 'earbuds', stores: ['Amazon'], exclude_stores: ['Amazon'] });
check('scope() drops a named-but-excluded store', !(scoped2.stores || []).includes('Amazon'));
ST.go('Walmart', { quiet: true });
const scoped3 = ST.scope({ query: 'wireless earbuds', exclude_stores: ['Amazon'] });
check('scope() keeps a non-excluded active store', JSON.stringify(scoped3.stores) === '["Walmart"]');

// ---- ai.js schema + prompt ----
const aiSrc = fs.readFileSync(path.join(webDir, 'ai.js'), 'utf8');
check('ai.js schema has exclude_stores', /exclude_stores: \{ type: 'array'/.test(aiSrc));
check('ai.js schema has all_stores', /all_stores: \{ type: 'boolean'/.test(aiSrc));
check('ai.js prompt teaches not-X exclusion', aiSrc.includes('exclude_stores=["X"]'));

// ---- turnvoice cleans exclude_stores ----
const tv = await import('../../ain-shop-shared/web/turnvoice.js');
const parsed = tv.parseTurnAnswer(JSON.stringify({
  say: 'Looking at other stores.', command: 'search',
  args: { query: 'earbuds', stores: [], exclude_stores: [' Amazon ', 42, ''] },
}));
check('turnvoice cleans exclude_stores', JSON.stringify(parsed.args.exclude_stores) === '["Amazon"]',
  JSON.stringify(parsed.args));

console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
