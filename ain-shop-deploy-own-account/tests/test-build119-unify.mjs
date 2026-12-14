// Build 119 unify: one command table in typed / turn / call modes,
// deal-watching wired (was dead code). Run: node test-build119-unify.mjs
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
const WEB = new URL('../../ain-shop-shared/web/', import.meta.url).pathname;
let pass = 0, fail = 0;
function check(name, cond, extra) {
  if (cond) { pass++; } else { fail++; console.log('FAIL', name, extra || ''); }
}
const src = (f) => readFileSync(WEB + f, 'utf8');

// ---- parity: every table entry runs in turn AND call (vcmd: call
// runs through cmdTurn, so it is the one named exception) ----
const sandbox = { console, setTimeout, clearTimeout };
sandbox.window = sandbox; sandbox.globalThis = sandbox;
vm.createContext(sandbox);
vm.runInContext(src('commands.js'), sandbox);
const C = sandbox.BAIN_COMMANDS;
check('table exists', !!C && C.TABLE.length >= 25, C && C.TABLE.length);
for (const e of C.TABLE) {
  if (e.id === 'vcmd') {
    check('vcmd typed+turn (call via cmdTurn)', e.modes.includes('typed') && e.modes.includes('turn'));
  } else {
    check(e.id + ' in typed+turn+call', ['typed', 'turn', 'call'].every((m) => e.modes.includes(m)), e.modes.join(','));
  }
}
// dispatch: a stub module handles in every mode; a search falls through
sandbox.BAIN_SIZES = { command: (t) => /shoe size/.test(t) ? 'sizes' : null };
for (const mode of ['typed', 'turn', 'call']) {
  check('dispatch sizes in ' + mode, C.handle('my shoe size is 10', mode, () => {}) === 'sizes');
  check('search falls through in ' + mode, C.handle('red shoes size 10', mode, () => {}) === null);
}
// speech route set before handler speaks
let routed = null;
sandbox.BAIN_RETURNS = { command: () => { routed = sandbox.__AIN_ROUTE_SPEAK; return true; } };
C.handle('return this', 'call', (l) => l);
check('route set before handler', typeof routed === 'function');

// ---- all three paths call the one table ----
check('typed path uses table', src('app.js').includes("BAIN_COMMANDS.handle(v, 'typed')"));
check('turn path uses table', src('turntalk.js').includes("BAIN_COMMANDS.handle(text, 'turn', speak)"));
check('call path uses table', src('ai.js').includes("C.handle(text, 'call'"));
check('commands.js loaded on page', src('pages/index.html').includes('commands.js'));
check('sayNative routes to active voice', src('app.js').includes('__AIN_ROUTE_SPEAK'));

// ---- deal-watching: watch branch reachable, items handed to watchlist ----
const sb2 = { console, setTimeout, clearTimeout };
sb2.window = sb2; sb2.globalThis = sb2;
const store = {};
sb2.localStorage = { getItem: (k) => store[k] ?? null, setItem: (k, v) => { store[k] = String(v); }, removeItem: (k) => { delete store[k]; } };
vm.createContext(sb2);
vm.runInContext(src('shoppinglist.js'), sb2);
const SL = sb2.BAIN_SHOPLIST;
check('add milk', !!SL.command('add milk to my shopping list'));
check('add eggs', !!SL.command('add eggs to my shopping list'));
const watched = [];
sb2.BAIN_WATCH = { addByQuery: (q) => watched.push(q) };
check('watch deals command hits watch branch', SL.command('watch my shopping list for deals') === 'watch');
check('both items handed to watchlist', watched.join(',') === 'milk,eggs', watched.join(','));
check('list still reads', SL.command("what's on my shopping list") === 'list');
// queued when no watchlist, flushed later (never lost)
delete sb2.BAIN_WATCH;
check('no watchlist queues', SL.command('watch my shopping list for deals') === 'watch-queued');
check('queued flag kept', SL.pendingWatch() === true);
const watched2 = [];
sb2.BAIN_WATCH = { addByQuery: (q) => watched2.push(q) };
SL.flushQueuedWatch();
check('flush watches items', watched2.length === 2 && SL.pendingWatch() === false);

console.log(`build119-unify: ${pass}/${pass + fail}`);
process.exit(fail ? 1 : 0);
