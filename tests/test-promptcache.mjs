// Prompt caching (test copy only): NO live calls, NO network, NO keys.
// Tests site/promptcache.js. Run: node tests/test-promptcache.mjs
import fs from 'fs';
import { fileURLToPath } from 'url';
import path from 'path';

const dir = path.dirname(fileURLToPath(import.meta.url));
const src = fs.readFileSync(path.join(dir, '..', 'site', 'promptcache.js'), 'utf8');
eval(src);
const P = globalThis.BAIN_PROMPTCACHE;

let pass = 0, fail = 0;
function check(name, cond, extra) {
  if (cond) { pass++; console.log('PASS ' + name); }
  else { fail++; console.log('FAIL ' + name + (extra ? ' — ' + extra : '')); }
}

// ---------- TTL is the 30-minute tier only ----------
check('TTL is 30 minutes in ms', P.TTL_MS === 30 * 60 * 1000);
check('no 12-hour tier anywhere', src.indexOf('12 * 60') === -1 && src.indexOf('43200000') === -1);

// ---------- what may / may not be cached ----------
check('system_prompt is cacheable', P.isCacheable('system_prompt') === true);
check('tool_definitions is cacheable', P.isCacheable('tool_definitions') === true);
check('few_shot_examples is cacheable', P.isCacheable('few_shot_examples') === true);
check('format_instructions is cacheable', P.isCacheable('format_instructions') === true);
check('search_results is NOT cacheable', P.isCacheable('search_results') === false);
check('user_query is NOT cacheable', P.isCacheable('user_query') === false);
check('price is NOT cacheable', P.isCacheable('price') === false);
check('stock is NOT cacheable', P.isCacheable('stock') === false);
check('user_data is NOT cacheable', P.isCacheable('user_data') === false);

// ---------- put() refuses forbidden kinds and price data ----------
const c = P.createCache();
check('put system_prompt ok', c.put('system_prompt', 'You are AIN Shop.', 1000).ok === true);
check('put search_results refused', c.put('search_results', '[{"title":"shoes"}]', 1000).ok === false);
check('put user_query refused', c.put('user_query', 'red shoes', 1000).ok === false);
check('put price refused', c.put('price', '$49.99', 1000).ok === false);
check('put system prompt containing a literal price refused',
  c.put('system_prompt', 'Prices like $49.99 are spoken.', 1000).ok === false);
check('refused put does not grow the cache', c.size() === 1);

// ---------- the key comes from stable content only ----------
check('same stable content -> same key', P.stableKey('abc') === P.stableKey('abc'));
check('different stable content -> different key', P.stableKey('abc') !== P.stableKey('abd'));
check('user text never enters the key: splitRequest key ignores variable part',
  P.splitRequest('STABLE', 'red shoes').cacheKey === P.splitRequest('STABLE', 'blue boots').cacheKey);
check('splitRequest puts stable first, variable last',
  (() => { const s = P.splitRequest('STABLE', 'red shoes'); return s.messages[0].role === 'system' && s.messages[0].content === 'STABLE' && s.messages[1].role === 'user' && s.messages[1].content === 'red shoes'; })());
check('splitRequest carries the 30-min TTL', P.splitRequest('S', 'q').ttlMs === P.TTL_MS);

// ---------- expiry: fresh inside 30 min, gone after ----------
check('get inside TTL returns the entry', c.get(P.stableKey('You are AIN Shop.'), 1000 + 29 * 60 * 1000) !== null);
check('get at exactly TTL still fresh', c.get(P.stableKey('You are AIN Shop.'), 1000 + P.TTL_MS) !== null);
check('get after TTL returns null (expired)', c.get(P.stableKey('You are AIN Shop.'), 1000 + P.TTL_MS + 1) === null);
check('expired entry is removed from the cache', c.size() === 0);
check('isFresh false for unknown key', c.isFresh('pc-nope', 1000) === false);
check('get unknown key is null', c.get('pc-nope', 1000) === null);

// ---------- price detection ----------
check('containsPriceData spots $49.99', P.containsPriceData('Nike shoes $49.99') === true);
check('containsPriceData spots price: 12', P.containsPriceData('price: 12') === true);
check('containsPriceData clean on plain prompt', P.containsPriceData('You are AIN Shop, a voice shopping assistant.') === false);

// ---------- module hygiene ----------
check('no network / storage / keys', src.indexOf('fetch(') === -1 && src.indexOf('localStorage') === -1 && src.indexOf('api_key') === -1);

console.log(JSON.stringify({ total: pass + fail, passed: pass, failed: fail }));
if (fail) process.exit(1);
