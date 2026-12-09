// Partial-cache rule tests (design C.1, B.6): simulate a background-fill
// failure and assert the cache entry is deleted; simulate success and
// assert the full result overwrites the partial. The rule is implemented
// in searchcore.js: backgroundFillSettle() — the _worker.js shopSearch()
// call site is a D.1 step-5 patch point (blocked item: this build must not
// edit _worker.js). Plain Node, no network.
import { backgroundFillSettle } from '../site/searchcore.js';

let pass = 0, fail = 0;
const failures = [];
function check(name, cond, detail) {
  if (cond) { pass++; }
  else { fail++; failures.push(`${name} — ${detail || ''}`); console.log(`FAIL: ${name} — ${detail || ''}`); }
}

// Mock store() with a Map + delete, the shape _worker.js store() will
// gain at the D.1 step-5 patch point.
function mockStore() {
  const map = new Map();
  return {
    map,
    async put(k, v) { map.set(k, v); },
    async get(k) { return map.has(k) ? map.get(k) : null; },
    async delete(k) { map.delete(k); },
  };
}

const KEY = 'sc:v31l:test-key';

// ---- 1. success: full result overwrites the partial ----
{
  const store = mockStore();
  await store.put(KEY, JSON.stringify({ partial: true, results: [{ title: 'One result' }] }));
  const r = await backgroundFillSettle(store, KEY, async () => ({ partial: false, results: [{ title: 'A' }, { title: 'B' }] }));
  check('success: settle reports ok', r.ok === true, JSON.stringify(r));
  const after = JSON.parse(await store.get(KEY));
  check('success: full result overwrote the partial', after.partial === false && after.results.length === 2, JSON.stringify(after));
}

// ---- 2. failure: the partial is DELETED (the B.6 rule) ----
{
  const store = mockStore();
  await store.put(KEY, JSON.stringify({ partial: true, results: [{ title: 'One result' }] }));
  const r = await backgroundFillSettle(store, KEY, async () => { throw new Error('1102: worker exceeded resource limits'); });
  check('failure: settle reports not-ok with the error', r.ok === false && /1102/.test(r.error || ''), JSON.stringify(r));
  const after = await store.get(KEY);
  check('failure: partial entry deleted (next search goes live)', after === null, `after=${after}`);
}

// ---- 3. failure of the delete itself: still returns, never throws ----
{
  const store = mockStore();
  await store.put(KEY, JSON.stringify({ partial: true }));
  store.delete = async () => { throw new Error('D1 down'); };
  let threw = null; let r = null;
  try { r = await backgroundFillSettle(store, KEY, async () => { throw new Error('fill failed'); }); }
  catch (e) { threw = e; }
  check('delete failure: settle still returns (300 s TTL is the fallback)', threw === null && r && r.ok === false, `threw=${threw} r=${JSON.stringify(r)}`);
  check('delete failure: partial still there (TTL fallback)', (await store.get(KEY)) !== null, 'entry gone');
}

// ---- 4. success path never deletes ----
{
  const store = mockStore();
  let deletes = 0;
  const origDelete = store.delete.bind(store);
  store.delete = async (k) => { deletes++; return origDelete(k); };
  await store.put(KEY, JSON.stringify({ partial: true }));
  await backgroundFillSettle(store, KEY, async () => ({ partial: false }));
  check('success path never calls delete', deletes === 0, `deletes=${deletes}`);
}

// ---- 5. the partial is still written first (the phone needs something) ----
// (This is a property of shopSearch, not of settle — recorded here as the
// contract settle relies on: settle only ever sees a key that already
// holds the partial.)
{
  const store = mockStore();
  await store.put(KEY, JSON.stringify({ partial: true, results: [] }));
  check('contract: partial exists before settle runs', (await store.get(KEY)) !== null, 'no partial');
}

console.log(`test-searchcore-cache: ${pass} passed, ${fail} failed`);
if (fail) { console.log('failures:'); for (const f of failures) console.log(' - ' + f); process.exit(1); }
