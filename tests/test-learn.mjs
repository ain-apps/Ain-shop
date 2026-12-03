// "Set to learn" (approved 2026-11-29) — module tests for site/learn.js.
// The rule: learning records what was searched + what was picked, on
// THIS phone only, and drafts a rule the user must approve. NOTHING
// here applies a rule on its own, shares anything, or changes search
// results. Approval happens with the user in chat (learn-review.json),
// not in code: this module deliberately exports NO approve/apply
// function. Run: node tests/test-learn.mjs  (no network, no files)
import fs from 'node:fs';
import vm from 'node:vm';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const dir = path.dirname(fileURLToPath(import.meta.url));
const src = fs.readFileSync(path.join(dir, '..', 'site', 'learn.js'), 'utf8');

function freshEnv() {
  const store = {};
  const sandbox = {
    console,
    localStorage: {
      getItem: (k) => (k in store ? store[k] : null),
      setItem: (k, v) => { store[k] = String(v); },
      removeItem: (k) => { delete store[k]; },
    },
    window: null, globalThis: null,
  };
  sandbox.window = sandbox; sandbox.globalThis = sandbox;
  vm.createContext(sandbox);
  vm.runInContext(src + '\nthis.__L = BAIN_LEARN;', sandbox);
  return { L: sandbox.__L, store };
}

let checks = 0, fails = 0;
function check(name, cond, extra) {
  checks++;
  if (!cond) { fails++; console.log('FAIL:', name, extra === undefined ? '' : JSON.stringify(extra)); }
}

const { L, store } = freshEnv();

// 1. recordPick stores query + picked product, on this phone only (localStorage)
const r1 = L.recordPick('laptop', { title: 'Apple MacBook Pro 14 inch', store: 'Best Buy', price: 1999 });
check('recordPick returns a record with id', r1 && typeof r1.id === 'string' && r1.id.length > 0, r1);
check('recordPick keeps the query', r1 && r1.query === 'laptop', r1);
check('recordPick keeps the picked title', r1 && r1.picked_title === 'Apple MacBook Pro 14 inch', r1);
check('record is pending-review (not applied)', r1 && r1.status === 'pending-review', r1);
check('recordPick saves to localStorage only', (store['ainshop.learn.cases.v1'] || '').indexOf('MacBook Pro 14') >= 0, Object.keys(store));

// 2. empty / junk input is ignored, never recorded
check('empty query is not recorded', L.recordPick('', { title: 'X' }) === null);
check('empty title is not recorded', L.recordPick('shoes', { title: '' }) === null);
check('null product is not recorded', L.recordPick('shoes', null) === null);
check('only the one real record exists', L.reviewList().length === 1, L.reviewList());

// 3. recordPick dedupes the same query+pick (no duplicate drafts)
L.recordPick('laptop', { title: 'Apple MacBook Pro 14 inch', store: 'Best Buy', price: 1999 });
check('same pick twice is one record', L.reviewList().length === 1, L.reviewList());

// 4. a different pick for the same query is a second record
L.recordPick('laptop', { title: 'Dell XPS 13 Laptop', store: 'Amazon', price: 999 });
check('different pick is a second record', L.reviewList().length === 2, L.reviewList());

// 5. suggest() drafts a rule but never applies it
const s1 = L.suggest(L.reviewList()[0]);
check('suggest returns a draft with a rule', s1 && typeof s1.rule === 'string' && s1.rule.length > 0, s1);
check('suggest draft stays pending-review', s1 && s1.status === 'pending-review', s1);
check('suggest rule says do NOT apply without the user yes', s1 && /Do NOT apply without the user's yes/.test(s1.rule), s1);
check('record is still pending-review after suggest', L.reviewList()[0].status === 'pending-review', L.reviewList()[0]);

// 6. THE constraint: no code path here can apply a rule. The module
//    exports no approve/apply function at all — approval is the user's
//    yes/no in chat, against learn-review.json.
check('no approve function exists', typeof L.approve === 'undefined', Object.keys(L));
check('no apply function exists', typeof L.apply === 'undefined', Object.keys(L));
check('no dismiss function exists', typeof L.dismiss === 'undefined', Object.keys(L));

// 7. exportJSON contains only this phone's records, nothing else
const ex = JSON.parse(L.exportJSON());
check('export is an array with both records', Array.isArray(ex) && ex.length === 2 && ex[0].status === 'pending-review', ex);

// 8. cap: max 200 records — oldest dropped first
const { L: L2 } = freshEnv();
for (let i = 0; i < 210; i++) L2.recordPick('query ' + i, { title: 'Product ' + i });
check('records cap at 200', L2.reviewList().length === 200, L2.reviewList().length);
check('cap keeps the newest', L2.reviewList()[199].query === 'query 209', L2.reviewList()[199]);

// 9. persistence: a new load of the same storage sees the records
const { L: L3 } = freshEnv(); // fresh storage is empty by design
check('fresh storage starts empty', L3.reviewList().length === 0);
// reload from the first env's storage
const sandbox2 = {
  console,
  localStorage: {
    getItem: (k) => (k in store ? store[k] : null),
    setItem: (k, v) => { store[k] = String(v); },
    removeItem: (k) => { delete store[k]; },
  },
  window: null, globalThis: null,
};
sandbox2.window = sandbox2; sandbox2.globalThis = sandbox2;
vm.createContext(sandbox2);
vm.runInContext(src + '\nthis.__L = BAIN_LEARN;', sandbox2);
check('reload from storage sees the saved records', sandbox2.__L.reviewList().length === 2, sandbox2.__L.reviewList());

console.log(JSON.stringify({ checks, fails, module: 'learn' }, null, 2));
process.exit(fails ? 1 : 0);
