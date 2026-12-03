// Intent-endpoint model routing (test copy only): the /api/ai/intent
// parse step must go to the small cheap model for clear short requests
// (gpt-5.4-nano), stay on the best model for hard ones, and hand a
// low-confidence / unusable small-model answer up to the best model once.
// Drives the real worker fetch handler with a mock D1 + mock OpenAI.
// No network, no key. Run: node tests/test-intent-routing.mjs
import W from '../site/_worker.js';

let pass = 0, fail = 0;
function check(name, cond, extra) {
  if (cond) { pass++; console.log('PASS ' + name); }
  else { fail++; console.log('FAIL ' + name + (extra ? ' — ' + extra : '')); }
}

// ---- mock D1: in-memory kv table ----
function makeDb(seed) {
  const kv = new Map(Object.entries(seed || {}));
  return {
    kv,
    prepare(sql) {
      const s = String(sql);
      const execFirst = async (args) => {
        if (/CREATE TABLE/i.test(s)) return null;
        if (/SELECT v, exp FROM kv/i.test(s)) {
          const row = kv.get(args[0]);
          return row ? { v: row.v, exp: row.exp } : null;
        }
        if (/INSERT INTO kv/i.test(s) && /RETURNING v/i.test(s)) {
          // incr(): args = (k, by, exp, now)
          const [k, by, exp, now] = args;
          const cur = kv.get(k);
          let nv;
          if (cur && !(cur.exp && cur.exp < now)) nv = Number(cur.v) + Number(by);
          else nv = Number(by);
          kv.set(k, { v: String(nv), exp });
          return { v: String(nv) };
        }
        return null;
      };
      return {
        bind(...args) {
          return {
            async first() { return execFirst(args); },
            async run() { return {}; },
          };
        },
        async first() { return execFirst([]); },
        async run() { return {}; },
      };
    },
  };
}

// ---- mock OpenAI: canned parses per model, per scenario ----
let calls = []; // {model}
let scenario = 'high'; // high | low | garbage (for the nano answer)
const realFetch = globalThis.fetch;
function installFetch() {
  globalThis.fetch = async (url, opts) => {
    const body = JSON.parse(opts.body);
    calls.push({ model: body.model });
    let text;
    if (body.model === 'gpt-5.4-nano') {
      if (scenario === 'low') text = JSON.stringify({ command: 'search', args: {}, confidence: 0.4 });
      else if (scenario === 'garbage') text = 'not json at all';
      else text = JSON.stringify({ command: 'search', args: {}, confidence: 0.95 });
    } else {
      text = JSON.stringify({ command: 'search', args: {}, confidence: 0.92 });
    }
    return new Response(JSON.stringify({
      output: [{ type: 'message', content: [{ text }] }],
      usage: { input_tokens: 100, output_tokens: 40 },
    }), { status: 200, headers: { 'content-type': 'application/json' } });
  };
}
function restoreFetch() { globalThis.fetch = realFetch; }

const ctx = { waitUntil(p) { if (p && p.catch) p.catch(() => {}); } };
async function callIntent(text) {
  const env = { BAIN_DB: makeDb({ openai_key: { v: 'test-key', exp: null } }) };
  const req = new Request('https://ain-shop.test/api/ai/intent', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ text, lang: 'en' }),
  });
  const res = await W.fetch(req, env, ctx);
  return { status: res.status, body: await res.json() };
}

// ---- cases ----
installFetch();
try {
  // 1. Clear short request -> the small cheap model, one call.
  calls = []; scenario = 'high';
  let r1 = await callIntent('red shoes');
  check('clear request routes to the small cheap model', calls.length === 1 && calls[0].model === 'gpt-5.4-nano',
    JSON.stringify(calls));
  check('clear request still answers search with its confidence', r1.status === 200 && r1.body.command === 'search' && r1.body.confidence === 0.95,
    JSON.stringify(r1.body));

  // 2. Hard request -> the best model for this step, one call.
  calls = []; scenario = 'high';
  let r2 = await callIntent('what is the best gift for someone who likes hiking and also needs new boots under fifty dollars');
  check('hard request goes straight to the best model', calls.length === 1 && calls[0].model === 'gpt-4.1-mini',
    JSON.stringify(calls));
  check('hard request still answers', r2.status === 200 && r2.body.command === 'search');

  // 3. Low-confidence small-model answer -> one retry on the best model.
  calls = []; scenario = 'low';
  let r3 = await callIntent('red shoes');
  check('low-confidence small answer escalates to the best model once',
    calls.length === 2 && calls[0].model === 'gpt-5.4-nano' && calls[1].model === 'gpt-4.1-mini',
    JSON.stringify(calls));
  check('escalated answer is the best model answer', r3.status === 200 && r3.body.command === 'search' && r3.body.confidence === 0.92,
    JSON.stringify(r3.body));

  // 4. Unusable small-model answer -> one retry on the best model.
  calls = []; scenario = 'garbage';
  let r4 = await callIntent('red shoes');
  check('unusable small answer escalates to the best model once',
    calls.length === 2 && calls[0].model === 'gpt-5.4-nano' && calls[1].model === 'gpt-4.1-mini',
    JSON.stringify(calls));
  check('escalated garbage case still answers', r4.status === 200 && r4.body.command === 'search');

  // 5. Ranking is untouched: the worker never routes a search/rank call
  // through the cheap router.
  const src = (await import('fs')).readFileSync(new URL('../site/_worker.js', import.meta.url), 'utf8');
  const uses = (src.match(/BAIN_CHEAPROUTE/g) || []).length;
  check('router is used only in the intent parse step (not in search/rank)',
    uses >= 2 && !/oneSearch\([^)]*BAIN_CHEAPROUTE/.test(src) && !/shopSearch[\s\S]{0,400}BAIN_CHEAPROUTE/.test(src),
    'mentions=' + uses);
} finally {
  restoreFetch();
}

console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
