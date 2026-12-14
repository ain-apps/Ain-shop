// Build 121 command routing (Dec 14 live-test broken list):
// #27 "show/read my shopping list" read the empty cart (buywalk
// claimed it before shoppinglist in the command table);
// #52 "call a store" parsed "a" as the store and dialed Amazon;
// #2 wake-word on/off was silent (no speak fn reached wakeword.js).
// Run: node test-build121-routing.mjs
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
const WEB = new URL('../../ain-shop-shared/web/', import.meta.url).pathname;
let pass = 0, fail = 0;
function check(name, cond, extra) {
  if (cond) { pass++; } else { fail++; console.log('FAIL', name, extra || ''); }
}
const src = (f) => readFileSync(WEB + f, 'utf8');

function makeSandbox(withSpeech) {
  const store = {};
  const spoken = [];
  const sb = { console, setTimeout, clearTimeout,
    localStorage: { getItem: (k) => (k in store ? store[k] : null),
      setItem: (k, v) => { store[k] = String(v); },
      removeItem: (k) => { delete store[k]; } },
    location: { href: '' } };
  sb.window = sb; sb.globalThis = sb;
  sb.BAIN_APP = { S: { results: [] }, status() {}, announce() {},
    sayNative: (t) => spoken.push(t), render() {} };
  // the cart/product list (buywalk) holds scissors; the shopping
  // list (shoppinglist.js) starts empty — the two must not mix.
  const cart = [{ title: 'Scissors', qty: 1, price: 10, store: 'Walmart', url: 'https://x' }];
  sb.BAIN_CO = { list: () => cart, groups: () => [{ store: 'Walmart', items: cart }], render() {} };
  if (withSpeech) {
    sb.SpeechRecognition = class { start() {} stop() {} };
  }
  vm.createContext(sb);
  for (const f of ['favorites.js', 'storeinfo.js', 'storecall.js', 'wakeword.js',
                   'shoppinglist.js', 'buywalk.js', 'commands.js']) {
    vm.runInContext(src(f), sb, { filename: f });
  }
  return { sb, store, spoken, C: sb.BAIN_COMMANDS };
}

// ---- #27 list reading, all three modes ----
{
  const { sb, spoken, C } = makeSandbox(false);
  const say = (t) => spoken.push(t);
  check('add milk', C.handle('add milk', 'turn', say) === 'shoppinglist');
  for (const mode of ['typed', 'turn', 'call']) {
    for (const phrase of ['show my shopping list', 'read my shopping list',
                          "what's on my shopping list", 'what is on my shopping list',
                          'my shopping list', 'show shopping list']) {
      spoken.length = 0;
      const id = C.handle(phrase, mode, say);
      check(`#27 "${phrase}" in ${mode} reads shopping list`,
        id === 'shoppinglist' && spoken.some((s) => /milk/.test(s)) &&
        !spoken.some((s) => /empty|Scissors/.test(s)), id + ' | ' + spoken.join(' | '));
    }
  }
  // cart reading untouched: "show my list" is still the cart, and
  // "show my cart" is claimed by neither list (stores/vcmd carts).
  spoken.length = 0;
  check('#27 "show my list" still cart', C.handle('show my list', 'turn', say) === 'buywalk' &&
    spoken.some((s) => /Scissors/.test(s)), spoken.join(' | '));
  check('#27 "show my cart" not stolen by a list',
    sb.BAIN_BUYWALK.handleText('show my cart') === false &&
    sb.BAIN_SHOPLIST.command('show my cart') === null);
  check('#27 carts phrase still in i18n', src('i18n.js').includes('my cart'));
  // buy-walk untouched
  spoken.length = 0;
  check('#27 buy one by one still buywalk',
    C.handle('buy them one by one', 'turn', say) === 'buywalk', spoken.join(' | '));
}

// ---- #52 call a store ----
{
  const { sb, spoken, C } = makeSandbox(false);
  const say = (t) => spoken.push(t);
  for (const phrase of ['call a store', 'call the store', 'call my store',
                        'call a shop', 'call the shop', 'call store', 'call shop']) {
    spoken.length = 0; sb.location.href = '';
    const id = C.handle(phrase, 'turn', say);
    check(`#52 "${phrase}" asks which store, dials nothing`,
      id === 'callstore' && spoken.some((s) => /Which store\?/.test(s)) &&
      !spoken.some((s) => /Calling/.test(s)) && sb.location.href === '',
      id + ' | ' + spoken.join(' | ') + ' | ' + sb.location.href);
    // clear the pending question with a fresh search phrase
    check('#52 fresh search not stolen while asking',
      C.handle('red shoes', 'turn', say) === null);
  }
  // the answer to "Which store?" is heard and dialed
  spoken.length = 0; sb.location.href = '';
  C.handle('call a store', 'turn', say);
  spoken.length = 0;
  check('#52 answer "Walmart" dials Walmart',
    C.handle('Walmart', 'turn', say) === 'callstore' &&
    spoken.some((s) => /Calling Walmart at 1-800-925-6278/.test(s)) &&
    sb.location.href === 'tel:+18009256278', spoken.join(' | ') + ' | ' + sb.location.href);
  // a known store with no public number: honest, no dial
  C.handle('call a store', 'call', say);
  spoken.length = 0; sb.location.href = '';
  check('#52 answer "eBay" honest no-number',
    C.handle('eBay', 'call', say) === 'callstore' &&
    spoken.some((s) => /do not have a public phone number for eBay/.test(s)) &&
    sb.location.href === '', spoken.join(' | '));
  // named stores keep working, articles/generic suffix stripped
  for (const [phrase, name] of [['call Walmart', 'Walmart'], ['call the Walmart store', 'Walmart'],
                                ['call a Walmart store', 'Walmart'], ['call Target', 'Target'],
                                ['please call Costco', 'Costco']]) {
    spoken.length = 0; sb.location.href = '';
    check(`#52 "${phrase}" still calls ${name}`,
      C.handle(phrase, 'typed', say) === 'callstore' &&
      spoken.some((s) => s.includes('Calling ' + name + ' at ')) &&
      sb.location.href.startsWith('tel:'), spoken.join(' | ') + ' | ' + sb.location.href);
  }
  check('#52 "call help" falls through', C.handle('call help', 'turn', say) === null);
  check('#52 numberFor("a") is null', sb.BAIN_CALL.numberFor('a') === null);
  // the live-call AI tool path (callStore directly) asks too
  sb.location.href = '';
  const tool = sb.BAIN_CALL.callStore('a store');
  check('#52 callStore("a store") asks, dials nothing',
    tool.error === 'which_store' && /Which store\?/.test(tool.note) && sb.location.href === '',
    JSON.stringify(tool));
}

// ---- #2 wake word confirmation, all three modes ----
{
  const { sb, store, spoken, C } = makeSandbox(true);
  for (const mode of ['typed', 'turn', 'call']) {
    spoken.length = 0;
    if (mode === 'typed') { delete sb.__AIN_ROUTE_SPEAK; }  // typed passes no voice
    const speak = mode === 'typed' ? undefined : (t) => spoken.push(t);
    check(`#2 wake on speaks in ${mode}`,
      C.handle('turn on the wake word', mode, speak) === 'wakeword' &&
      spoken.some((s) => /Wake word on/.test(s) && /app is open/.test(s) && /closed/.test(s)),
      spoken.join(' | '));
    check(`#2 wake on saved in ${mode}`, store['ain.wakeWord'] === 'on');
    spoken.length = 0;
    if (mode === 'typed') { delete sb.__AIN_ROUTE_SPEAK; }
    check(`#2 wake off speaks in ${mode}`,
      C.handle('turn off the wake word', mode, speak) === 'wakeword' &&
      spoken.some((s) => /Wake word off/.test(s)), spoken.join(' | '));
    check(`#2 wake off saved in ${mode}`, store['ain.wakeWord'] === 'off');
  }
  // no speech recognition here: still spoken, honest, not silent
  const noSr = makeSandbox(false);
  const said = [];
  check('#2 wake on unsupported still speaks',
    noSr.C.handle('turn on the wake word', 'turn', (t) => said.push(t)) === 'wakeword' &&
    said.some((s) => /not available here/.test(s)), said.join(' | '));
  // a product search mentioning wake words is not stolen
  check('#2 plain search falls through',
    C.handle('wake word alarm clock', 'turn', () => {}) === null);
}

console.log(`build121-routing: ${pass} pass, ${fail} fail`);
process.exit(fail ? 1 : 0);
