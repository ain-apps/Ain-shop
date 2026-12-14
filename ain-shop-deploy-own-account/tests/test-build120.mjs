// Build 120: Settings excluded stores (default search everywhere,
// person's choice only) + feature accuracy fixes.
// Run: node test-build120.mjs
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
const WEB = new URL('../../ain-shop-shared/web/', import.meta.url).pathname;
let pass = 0, fail = 0;
function check(name, cond, extra) {
  if (cond) { pass++; } else { fail++; console.log('FAIL', name, extra || ''); }
}
const src = (f) => readFileSync(WEB + f, 'utf8');

const store = {};
const spoken = [];
const sandbox = { console, setTimeout, clearTimeout,
  localStorage: { getItem: (k) => (k in store ? store[k] : null),
    setItem: (k, v) => { store[k] = String(v); },
    removeItem: (k) => { delete store[k]; } } };
sandbox.window = sandbox; sandbox.globalThis = sandbox;
sandbox.BAIN_APP = { status() {}, announce() {}, sayNative: (t) => spoken.push(t) };
vm.createContext(sandbox);
vm.runInContext(src('favorites.js'), sandbox);
vm.runInContext(src('excludedstores.js'), sandbox);
vm.runInContext(src('commands.js'), sandbox);
const X = sandbox.BAIN_EXCLUDED, C = sandbox.BAIN_COMMANDS;

// default: search everywhere, nothing excluded
check('default empty', X.list().length === 0);
check('default apply adds nothing', X.applyToExclude([], []).length === 0);
check('default sentence says every store', /every store/i.test(X.listSentence()));

// add by voice (standing words)
check('add anymore', C.handle("don't search Amazon anymore", 'turn', (t) => spoken.push(t)) === 'excludedstores');
check('amazon excluded', X.isExcluded('Amazon') && X.isExcluded('amazon.com'));
check('spoken confirm', spoken.some((s) => /will not search Amazon anymore/i.test(s)), spoken.join(' | '));
check('persisted on phone', JSON.parse(store['ain.excludedStores']).includes('Amazon'));
check('never search walmart', X.command('never search Walmart') === 'add' && X.isExcluded('Walmart'));
check('add to excluded stores', X.command('add Target to my excluded stores') === 'add' && X.isExcluded('Target'));
check('duplicate stays one', X.add('Amazon').added === false && X.list().filter((n) => n === 'Amazon').length === 1);

// one-off search exclusion is NOT stolen by the settings command
check('one-off dont include falls through', X.command("don't include Amazon") === null);
check('one-off search again without falls through', X.command('search again without Amazon') === null);
check('plain search falls through', X.command('red shoes at Amazon') === null);

// search respects setting; explicit store overrides once
check('apply merges setting', JSON.stringify(X.applyToExclude([], [])) === JSON.stringify(['Amazon', 'Walmart', 'Target']));
check('explicit store overrides', !X.applyToExclude([], ['Amazon']).includes('Amazon'));
check('explicit other store keeps setting', X.applyToExclude([], ['Costco']).includes('Amazon'));
check('per-search exclusion kept', X.applyToExclude(['eBay'], []).includes('eBay'));

// list / remove / clear by voice
check('list command', X.command('which stores do you skip') === 'list');
check('list sentence names stores', /Amazon/.test(X.listSentence()));
check('search amazon again removes', X.command('search Amazon again') === 'remove' && !X.isExcluded('Amazon'));
check('remove from excluded stores', X.command('remove Walmart from my excluded stores') === 'remove' && !X.isExcluded('Walmart'));
check('remove not-excluded honest', X.remove('Amazon') === null);
check('clear all', X.command('search everywhere again') === 'clear' && X.list().length === 0);

// dispatch in all three modes
for (const mode of ['typed', 'turn', 'call']) {
  check('dispatch add in ' + mode, C.handle("don't search eBay anymore", mode, () => {}) === 'excludedstores');
  check('dispatch clear in ' + mode, C.handle('search everywhere again', mode, () => {}) === 'excludedstores');
}
check('table parity excludedstores', C.TABLE.some((e) => e.id === 'excludedstores' && ['typed', 'turn', 'call'].every((m) => e.modes.includes(m))));

// wiring: every search path merges the setting
check('app searchBody merges', src('app.js').includes('BAIN_EXCLUDED.applyToExclude(body.exclude_stores, body.stores)'));
check('turn body carries setting', src('turntalk.js').includes('body.exclude_stores = xl'));
check('worker explicit-store override', src('_worker.js').includes('named on purpose in this search overrides'));
check('settings UI section', src('pages/index.html').includes('id="exclSec"') && src('pages/index.html').includes('Stores not to search'));
check('script tag', src('pages/index.html').includes('<script src="excludedstores.js"></script>'));
check('not advertised as feature in tour/menu', !/excluded stores/i.test(src('tour.js')));


// ---- feature accuracy fixes (Dec 14 test) ----
const sb2 = { console, setTimeout, clearTimeout, localStorage: sandbox.localStorage, navigator: {} };
sb2.window = sb2; sb2.globalThis = sb2;
const said2 = [];
sb2.BAIN_APP = { S: { results: [{ title: 'Test Shoes', price: 20, was_price: 30, store: 'Walmart', url: 'https://x' }, { title: 'Other Shoes', price: 25, store: 'Target', url: 'https://y' }], chosen: 0 },
  status() {}, announce() {}, sayNative: (t) => said2.push(t) };
vm.createContext(sb2);
for (const f of ['favorites.js','excludedstores.js','sizes.js','storecall.js','storeinfo.js','menu.js','tour.js','koshersymbols.js','returns.js','tracking.js','pricespeech.js','shoppinglist.js','memory.js','commands.js']) {
  try { vm.runInContext(src(f), sb2); } catch (e) { check('load ' + f, false, e.message); }
}
const C2 = sb2.BAIN_COMMANDS;
check('what are my sizes dispatch', C2.handle('what are my sizes', 'turn', () => {}) === 'sizes');
check('call walmart dispatch', C2.handle('call Walmart', 'turn', () => {}) === 'callstore');
check('share the app dispatch', C2.handle('share the app', 'call', () => {}) === 'share' || C2.handle('share the app', 'turn', () => {}) === 'menu');
check('ask a question dispatch', C2.handle('ask a question', 'typed', () => {}) === 'menu');
check('help dispatch', C2.handle('help', 'turn', () => {}) === 'tour');
check('what can you do dispatch', C2.handle('what can you do', 'typed', () => {}) === 'tour');
check('kosher symbol this', sb2.BAIN_KOSHER.command('what kosher symbol does this have').words === null);
check('store close time dispatch', C2.handle('what time does Walmart close', 'turn', () => {}) === 'storeinfo');
check('how long return is window not guide', C2.handle('how long do I have to return this', 'turn', () => {}) === 'returns' && !said2.some((x) => /arrived wrong/i.test(x)));
check('watch my list for deals', C2.handle('watch my list for deals', 'turn', () => {}) === 'shoppinglist');
check('add milk bare', C2.handle('add milk', 'turn', () => {}) === 'shoppinglist');
check('teach aisle phrase', C2.handle('the Heinz ketchup is on aisle 7 at Walmart', 'turn', () => {}) === 'memory');
check('rating not duplicated', (() => { const line = sb2.BAIN_PRICESPEECH.speakProduct({ title: 'Shoes rated 4.5 out of 5', price: 20, rating: 4.5, store: 'Walmart', in_stock: true }, 1, 1); return (line.match(/4\.5/g) || []).length === 1; })());
check('barcode before tracking in table', C2.TABLE.findIndex((e) => e.id === 'barcode') < C2.TABLE.findIndex((e) => e.id === 'tracking'));
check('callstore+menu parity', ['callstore','menu'].every((id) => { const e = C2.TABLE.find((x) => x.id === id); return e && ['typed','turn','call'].every((m) => e.modes.includes(m)); }));

console.log(`build120: ${pass} pass, ${fail} fail`);
process.exit(fail ? 1 : 0);
