// AIN Shop — "set to learn" runner (TEST COPY ONLY, v31, 2026-12-02).
// Usage:
//   node learn-loop.mjs                 re-run 509 tests + all learn cases, write review list
//   node learn-loop.mjs add --query laptop --picked "Apple MacBook Pro 14 inch" [--store "Best Buy"]
//                                          add a case, then re-run everything and report that case
//   node learn-loop.mjs suggest         print the review list (suggestions, all pending-review)
// What it does NOT do: it never edits _worker.js, never applies a suggested
// rule, never touches the live app, and never runs a live search. A case
// whose pick the search would NOT have found is a learning OPPORTUNITY, not
// a failure — it stays pending-review until the user says yes to THAT rule,
// one by one, in chat (spoken and written: what was said, what was picked,
// the exact rule). After his yes, a person edits the code by hand, re-runs
// this script, and the change ships in a future approved update (1.0.1).
// Learn records live on the phone only (site/learn.js, localStorage); this
// runner reads the seed/test copy site/learn-cases.json. Nothing here is
// ever uploaded or shared.
import * as W from './site/_worker.js';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { execFileSync } from 'child_process';

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const CASES_FILE = path.join(ROOT, 'site', 'learn-cases.json');
const REVIEW_FILE = path.join(ROOT, 'learn-review.json');
const RESULTS_FILE = path.join(ROOT, 'learn-loop-results.json');

export function loadCases() {
  try { const v = JSON.parse(fs.readFileSync(CASES_FILE, 'utf8')); return Array.isArray(v) ? v : []; } catch (e) { return []; }
}
function saveCases(list) { fs.writeFileSync(CASES_FILE, JSON.stringify(list, null, 2) + '\n'); }
export function idFor(query, picked) { return 'l-' + String(query + '|' + picked).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 80); }

// Draft the exact rule that would make this pick findable, checked against
// the real worker functions. Suggestion only — this function never edits
// any code and never applies anything.
export function suggestRule(c) {
  const q = c.query, picked = c.picked_title;
  const rel = W.relevant(picked, q);
  const survives = W.filterSearchResults([{ title: picked }], q).length === 1;
  if (rel && survives) {
    return { type: 'already-understood', file: 'site/_worker.js', status: 'pending-review',
      rule: `No new rule needed: relevant("${picked}", "${q}") is true and the category filter keeps it, ` +
        `so the search already finds this pick. Keep this case as proof the wording works.` };
  }
  if (rel && !survives) {
    return { type: 'category-exclusion', file: 'site/_worker.js', status: 'pending-review',
      rule: `categoryMatches() in _worker.js removes "${picked}" for query "${q}" even though relevant() says yes. ` +
        `Check CATEGORIES covers this pair; if the pick really is what was asked for, add the trigger phrase. ` +
        `Do NOT apply without the user's yes — it changes what is shown for every "${q}" search.` };
  }
  return { type: 'word-form', file: 'site/_worker.js', status: 'pending-review',
    rule: `SYNONYM_GROUPS / word forms in _worker.js: "${picked}" was picked for "${q}" but relevant() says no. ` +
      `Add the word form that makes this title count for this query (e.g. a brand/model word for the product kind), ` +
      `then verify with relevant() and re-run the 509 tests. Do NOT apply without the user's yes — it changes results for everyone.` };
}

// would_find = the search, as it stands, would have shown this pick.
export function checkCase(c) {
  const rel = W.relevant(c.picked_title, c.query);
  const survives = W.filterSearchResults([{ title: c.picked_title }], c.query).length === 1;
  const wouldFind = rel && survives;
  return { id: c.id, query: c.query, picked_title: c.picked_title, picked_store: c.picked_store || '',
    relevant: rel, survives_filter: survives, would_find: wouldFind,
    suggestion: suggestRule(c) };
}

function runHarness509() {
  const out = execFileSync('node', [path.join(ROOT, 'tests', 'harness-509.mjs')], { encoding: 'utf8', cwd: ROOT });
  const json = out.slice(out.indexOf('{'), out.lastIndexOf('}') + 1);
  return JSON.parse(json);
}

function main() {
  const args = process.argv.slice(2);
  let cases = loadCases();

  if (args[0] === 'add') {
    const get = f => { const i = args.indexOf(f); return i >= 0 && args[i + 1] ? args[i + 1] : ''; };
    const c = { id: idFor(get('--query'), get('--picked')), date: new Date().toISOString().slice(0, 10),
      query: get('--query'), picked_title: get('--picked'), picked_store: get('--store') || '',
      source: 'added via learn-loop.mjs', status: 'pending-review' };
    if (!c.query || !c.picked_title) { console.error('add needs --query and --picked'); process.exit(2); }
    if (cases.some(r => r.id === c.id)) { console.log('Case already in learn-cases.json (not duplicated): ' + c.id); }
    else { cases.push(c); saveCases(cases); console.log('Added learn case: ' + c.id); }
  }

  const harness = runHarness509();
  const checked = cases.map(checkCase);
  const found = checked.filter(c => c.would_find).length;

  const review = checked.map(c => ({ id: c.id, date: '', query: c.query, picked_title: c.picked_title, picked_store: c.picked_store,
    // What Muse brings to the user in chat for his yes/no on this one rule:
    bring_to_user: { said: c.query, picked: '"' + c.picked_title + '" was picked for "' + c.query + '"',
      rule: c.suggestion.rule, question: 'Yes or no — apply this rule for everyone?' },
    suggestion: c.suggestion, status: (cases.find(r => r.id === c.id) || {}).status || 'pending-review' }));
  checked.forEach((c, i) => { review[i].date = (cases.find(r => r.id === c.id) || {}).date || ''; });
  fs.writeFileSync(REVIEW_FILE, JSON.stringify(review, null, 2) + '\n');

  const results = { date: new Date().toISOString(), live_searches_run: 0,
    harness_509: harness, learn_cases: { total: checked.length, would_find: found, needs_rule: checked.length - found }, cases: checked };
  fs.writeFileSync(RESULTS_FILE, JSON.stringify(results, null, 2) + '\n');

  console.log(JSON.stringify({ harness_509: harness, learn_cases: { total: checked.length, would_find: found, needs_rule: checked.length - found } }, null, 2));
  for (const c of checked) console.log((c.would_find ? 'UNDERSTOOD' : 'LEARN     ') + '  ' + c.query + ' → "' + c.picked_title + '"  [' + c.suggestion.type + ']');
  if (args[0] === 'suggest') console.log(JSON.stringify(review, null, 2));
  console.log('Review list (pending ones are not auto-applied): ' + REVIEW_FILE);
  console.log('Results: ' + RESULTS_FILE);
  // A case the search would not have found is a pending suggestion, not a
  // failure — only the 509 harness gates the exit code (same bar as the
  // teaching loop: 13 known failures).
  if (harness.failed > 13) process.exitCode = 1;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) main();
