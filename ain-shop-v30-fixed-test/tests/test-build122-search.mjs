// Build 122 chunk C — search relevance + imperfect-English understanding
// + personal phrasing learning. Local only, no network, no live spend.
// Run: node tests/test-build122-search.mjs
import fs from 'node:fs';
import vm from 'node:vm';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseQueryAttrs, parseCandidateAttrs, normalizeSpokenQuery, attributeFit } from '../site/attributes.js';
import { resolveQueryNode } from '../site/plans.js';
import { searchFeedCandidates, verdictFor, toCandidate } from '../site/searchcore.js';
import * as W from '../site/_worker.js';

const dir = path.dirname(fileURLToPath(import.meta.url));
let pass = 0, fail = 0;
function check(name, cond, extra) {
  if (cond) { pass++; console.log('PASS ' + name); }
  else { fail++; console.log('FAIL ' + name + (extra !== undefined ? ' :: ' + JSON.stringify(extra) : '')); }
}

// ---- 1. Head-noun identity: modifier-only titles never top results ----
// The Dec 14 night case: "bed linens" (head = linens) topped by a king
// platform bed frame (furniture) from the feed index.
const feed = [
  { title: 'King Platform Bed Frame with Headboard', store: 'FeedStore', price: null, category: 'Furniture > Beds', url: 'https://example.com/frame', source: 'feed' },
  { title: 'Queen 100% Cotton Bed Linens Set White', store: 'Target', price: 49, category: 'Home > Bedding', url: 'https://example.com/linens', source: 'feed' },
  { title: 'Cotton Bed Sheets Queen', store: 'Walmart', price: 39, category: 'Home > Bedding', url: 'https://example.com/sheets', source: 'feed' },
  { title: 'Queen Bed Frame Wood', store: 'FeedStore', price: 199, category: 'Furniture', url: 'https://example.com/frame2', source: 'feed' },
];
for (const q of ['bed linens', 'cotton linens 100%', 'bed linens queen size', 'linens cotton hundred percent queen']) {
  const r = searchFeedCandidates(q, feed.map((c) => ({ ...c })), { maxN: 10 });
  const titles = r.results.map((c) => c.title);
  check(`"${q}" top hit is linens/sheets, not furniture`, /Linens|Sheets/.test(titles[0] || ''), titles);
  check(`"${q}" no bed frame in results`, !titles.some((t) => /Bed Frame/.test(t)), titles);
}
// The frame is rejected as modifier-only on every source, feed included.
{
  const qa = parseQueryAttrs('bed linens');
  check('query node is bedding, not furniture (modifier "bed")', resolveQueryNode(qa)?.id === 'bedding', resolveQueryNode(qa)?.id);
  const v = verdictFor(toCandidate({ ...feed[0] }), qa);
  check('bed frame verdict 0 modifier-only', v.verdict === 0 && v.why === 'modifier-only-head-mismatch', v);
  const vWeb = verdictFor(toCandidate({ ...feed[0], source: 'web' }), qa);
  check('bed frame rejected on web source too', vWeb.verdict === 0, vWeb);
}
// General rule, other items (never a bed-linens special case):
const general = [
  // [query, modifier-only junk, real product]
  ['shoe rack', { title: 'Shoe Polish Black', category: 'Shoes', source: 'feed' }, { title: 'Wooden Shoe Rack', category: 'Storage', source: 'feed' }],
  ['phone case', { title: 'Phone Charger USB', category: 'Electronics', source: 'feed' }, { title: 'Clear Phone Case', category: 'Electronics', source: 'feed' }],
  ['dog food', { title: 'Dog Toy Ball', category: 'Pets', source: 'feed' }, { title: 'Grain Free Dog Food', category: 'Pets', source: 'feed' }],
  ['baby bottles', { title: 'Baby Warmer Deluxe', category: 'Baby Bottles', source: 'feed' }, { title: 'Baby Bottle 8oz', category: 'Baby Bottles', source: 'feed' }],
];
for (const [q, junk, real] of general) {
  const r = searchFeedCandidates(q, [{ ...junk, url: 'https://example.com/j', price: 5 }, { ...real, url: 'https://example.com/r', price: 9 }], { maxN: 10 });
  const titles = r.results.map((c) => c.title);
  check(`"${q}" real product tops, modifier-only junk out`, titles[0] === real.title && !titles.includes(junk.title), titles);
}
// Model-named feed title matching NO query word still passes on its
// store category (the feed exemption is preserved, not widened).
{
  const r = searchFeedCandidates('shoes', [{ title: 'Tree Breezer', category: 'Shoes', source: 'feed', url: 'https://example.com/tb', price: null }], { maxN: 5 });
  check('model-named feed shoe still passes', r.results.length === 1, r.results.map((c) => c.title));
}
// Worker fallback filter agrees.
check('worker relevant: frame out, linens in', W.relevant(feed[0].title, 'bed linens') === false && W.relevant(feed[1].title, 'bed linens') === true);
check('worker relevant: sheets count as linens', W.relevant(feed[2].title, 'bed linens') === true);

// ---- 2. Imperfect English: percent, size, filler, word order ----
const canon = [
  ['cotton linens 100%', '100% cotton linens'],
  ['linens cotton hundred percent', '100% cotton linens'],
  ['100 percent cotton linens queen', '100% cotton linens queen'],
  ['bed linens queen size', 'bed linens queen'],
  ['uh I am looking for queen size linens cotton 100 percent please', '100% cotton linens queen'],
  ['shoes running', 'shoes running'],
];
for (const [said, want] of canon) {
  check(`canonical "${said}" -> "${want}"`, normalizeSpokenQuery(said) === want, normalizeSpokenQuery(said));
}
{
  const qa = parseQueryAttrs('cotton linens 100%');
  check('percent is not the head', qa.head === 'linen' && qa.percent?.value === 100 && qa.percent?.material === 'cotton', qa);
  const qb = parseQueryAttrs('bed linens queen size');
  check('queen is size, linens is head', qb.head === 'linen' && qb.size?.value === 'queen' && !qb.contentWords.includes('queen'), qb);
  const qc = parseQueryAttrs('shoes running');
  check('trailing descriptor does not steal head', qc.head === 'shoe', qc);
  const qd = parseQueryAttrs('running shoes size ten');
  check('spoken size number consumed', qd.head === 'shoe' && qd.size?.value === 10 && !qd.contentWords.includes('ten'), qd);
  const cand = parseCandidateAttrs({ title: 'Queen Cotton 100 Percent Bed Linens' });
  check('candidate percent either order', cand.percent?.value === 100 && attributeFit(qa, cand) >= 2, cand.percent);
  check('non-ASCII query untouched', normalizeSpokenQuery('מצעים כותנה') === 'מצעים כותנה');
  check('cleanQuery canonicalises + keeps raw', W.cleanQuery({ query: 'cotton linens 100%' }).query === '100% cotton linens'
    && W.cleanQuery({ query: 'cotton linens 100%' }).raw_query === 'cotton linens 100%');
  const plan = W.d1IndexQueryPlan('cotton linens 100% queen size');
  check('D1 plan stems are content only', JSON.stringify(plan.stems) === '["linen"]', plan.stems);
  check('worker relevant survives percent phrasing', W.relevant(feed[1].title, 'cotton linens 100%') === true);
}

// ---- 3. Learn his way: personal phrasing, phone only ----
// teaching.js + intent.js share one localStorage key; intent.fix()
// applies the learned phrasing for every existing caller.
function freshBrowser() {
  const store = {};
  const sandbox = {
    console,
    localStorage: {
      getItem: (k) => (k in store ? store[k] : null),
      setItem: (k, v) => { store[k] = String(v); },
      removeItem: (k) => { delete store[k]; },
      clear: () => { for (const k of Object.keys(store)) delete store[k]; },
    },
    window: null, globalThis: null,
  };
  sandbox.window = sandbox; sandbox.globalThis = sandbox;
  vm.createContext(sandbox);
  vm.runInContext(fs.readFileSync(path.join(dir, '..', 'site', 'intent.js'), 'utf8'), sandbox);
  vm.runInContext(fs.readFileSync(path.join(dir, '..', 'site', 'teaching.js'), 'utf8'), sandbox);
  return { sandbox, store, TEACH: sandbox.BAIN_TEACH, INTENT: sandbox.BAIN_INTENT };
}
{
  const { store, TEACH, INTENT } = freshBrowser();
  const rec = TEACH.learnPhrase('cotton linens 100% queen', '100% cotton linens queen');
  check('learnPhrase stores personal-only', rec && rec.status === 'personal-only', rec);
  check('stored only in localStorage phrase key', Object.keys(store).join() === 'ainshop.teaching.phrases.v1', Object.keys(store));
  check('recall exact phrasing', TEACH.recallPhrase('cotton linens 100% queen') === '100% cotton linens queen');
  check('recall same words, different order', TEACH.recallPhrase('queen cotton 100% linens') === '100% cotton linens queen');
  check('recall ignores filler', TEACH.recallPhrase('uh cotton linens 100% queen please') === '100% cotton linens queen');
  check('intent.fix applies learned phrasing', INTENT.fix('queen cotton 100% linens') === '100 cotton linens queen', INTENT.fix('queen cotton 100% linens'));
  check('unlearned phrasing unchanged by fix', INTENT.fix('running shoes') === 'running shoes');
  // Teaching loop intact: a shared correction still waits pending-review,
  // and personal learning never enters the shared review list.
  const corr = TEACH.record({ query: 'bed linens', wrong_title: 'King Platform Bed Frame', correct_title: 'Queen Cotton Bed Linens' });
  check('correction stays pending-review', corr && corr.status === 'pending-review', corr);
  check('review list holds only the correction', TEACH.reviewList().length === 1 && TEACH.reviewList()[0].status === 'pending-review', TEACH.reviewList());
  check('personal recall from correction correct title', TEACH.recallPhrase('bed linens') === 'Queen Cotton Bed Linens');
  TEACH.forgetPhrase('bed linens');
  check('forgetPhrase removes it', TEACH.recallPhrase('bed linens') === null);
  check('learnPhrase same words is a no-op', TEACH.learnPhrase('shoes', 'shoes') === null);
}

console.log(JSON.stringify({ checks: pass + fail, pass, fail, module: 'build122-search' }, null, 2));
process.exit(fail ? 1 : 0);
