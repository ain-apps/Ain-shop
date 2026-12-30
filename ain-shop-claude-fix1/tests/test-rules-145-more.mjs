// AIN Shop test 145 — items 3, 4, 5 + build 145 (imported by tests/test-rules-145.mjs). Offline, fake fetch, 0 cents.
import fs from 'node:fs'; import path from 'node:path'; import { spawnSync } from 'node:child_process';

export async function run({ check, ROOT, FILES, SHARED, HIDDEN, rd, rdA, W }) {
  // ---------- 3. intent-match gate ----------
  console.log('3. Intent-match gate (wrong kind never presented as right)');
  const G = await import(path.join(ROOT, 'intentgate.js'));
  const P = await import(path.join(ROOT, 'producttypes.js'));
  const GR = await import(path.join(ROOT, 'globalrules.js'));
  const LS = await import(path.join(ROOT, 'labelsearch.js'));
  const v = (q, t) => G.intentVerdict(t, P.parseRequest(q));
  check('3a verdicts: Ladder Bag/hammer no, Claw Hammer yes, Sofa/couch yes (narrow type), model name unknown, Tool Set/screwdriver set no',
    v('hammer', 'Ladder Bag') === 'no' && v('hammer', 'Estwing 16 oz Claw Hammer') === 'yes' && v('couch', '3-Seat Sofa Grey') === 'yes'
    && v('running shoes', 'Brooks Ghost 15') === 'unknown' && v('screwdriver set', 'Cricut Essential Tool Set') === 'no' && v('bed pillows', 'FlexFill Pillow - Queen') === 'yes');
  const prod = (title, extra) => Object.assign({ title, store: 'Test Store', price: 10, url: 'https://x.test/' + encodeURIComponent(title) }, extra || {});
  let g = GR.applyGlobalRules([prod('Ladder Bag'), prod('Estwing 16 oz Claw Hammer')], 'hammer');
  check('3b top names another thing, a right item is near: promoted (status promoted)', g.products[0].title === 'Estwing 16 oz Claw Hammer' && g.top.status === 'promoted', g.top);
  g = GR.applyGlobalRules([prod('Ladder Bag'), prod('Cricut Essential Tool Set')], 'hammer');
  const line = GR.topCheckLine(g.top);
  check('3c nothing names it: kept, labelled closest (intent) + honest line', g.top.status === 'closest' && g.top.fails.includes('intent') && /didn't find plain hammer\. The closest is Ladder Bag/.test(line || ''), { top: g.top, line });
  const deep = [prod('Ladder Bag')].concat(Array.from({ length: 6 }, (_, i) => prod('Tool Pouch ' + i)), [prod('Claw Hammer')]);
  g = GR.applyGlobalRules(deep, 'hammer');
  check('3d a match deep in the list (#8) is NOT pulled to the top (window 5): honest closest instead', g.products[0].title === 'Ladder Bag' && g.top.status === 'closest', g.top);
  g = GR.applyGlobalRules([prod('Brooks Ghost 15'), prod('Running Shoe Laces')], 'running shoes');
  check('3e an unjudged model-name top is never hedged or demoted', g.products[0].title === 'Brooks Ghost 15' && !(g.top.fails || []).includes('intent'), g.top);
  const tq = LS.topQuality([prod('Ladder Bag', { price: 9 }), prod('Claw Hammer', { price: 9 }), prod('Rubber Mallet Hammer', { price: 9 })], 'hammer');
  check('3f early answer whose top names another thing is weak -> whole-web legs waited for (sources widened)', !tq.good && tq.reasons.includes('intent'), tq);
  check('3g worker: a catalogue retry whose top fails intent is not taken as the answer (keeps looking)', /f === 'kind' \|\| f === 'intent' \|\| f === 'format'/.test(rd('_worker.js')));
  const proof = path.join(HIDDEN, 'test145-intent-score.json');
  let pj = null; try { pj = JSON.parse(fs.readFileSync(proof, 'utf8')); } catch (e) {}
  check('3h score proof saved: wrong_conf down, books + office top_right not worse', !!pj && pj.total.wrong_conf_after < pj.total.wrong_conf_before && pj.books_office_not_worse === true, pj && pj.total);

  // ---------- 4. deploy preflight + canary ----------
  console.log('4. Deploy preflight + daily canary');
  const CF = path.join(HIDDEN, 'cloudflare-deploy');
  const pf = spawnSync('python3', [path.join(CF, 'preflight145.py'), '--self-test'], { encoding: 'utf8' });
  check('4a preflight self-test: a broken binding set (v157 dropped secrets, plain secret, TEST_LIMITS 0, missing D1) BLOCKS', pf.status === 0 && /12 passed, 0 failed/.test(pf.stdout), pf.stdout.slice(-300));
  const up = fs.existsSync(path.join(CF, 'upload-test145.py')) ? fs.readFileSync(path.join(CF, 'upload-test145.py'), 'utf8') : '';
  check('4b upload-test145.py: preflight before anything is sent, after every staging version, on the planned final; inherit chain; refuses live',
    /import preflight145/.test(up) && /problems_existing\(/.test(up) && /problems_staging\(/.test(up) && /problems_planned\(/.test(up) && /'type': 'inherit'/.test(up) && /REFUSED/.test(up) && !/KROGER_CLIENT_SECRET'\s*,\s*'type':\s*'secret_text'/.test(up));
  const can = fs.existsSync(path.join(CF, 'canary-milk-eggs.py')) ? fs.readFileSync(path.join(CF, 'canary-milk-eggs.py'), 'utf8') : '';
  check('4c canary: milk + eggs, test + live, speculative only ($0), stops on any cents, no Cloudflare API', /'speculative': True/.test(can) && /ITEMS = \['milk', 'eggs'\]/.test(can) && /FAIL_SPEND/.test(can) && !/cloudflare execute|\/opt\/hatch\/bin\/cloudflare/.test(can) && /'test':/.test(can) && /'live':/.test(can));

  // ---------- 5. eBay provider behind a flag ----------
  console.log('5. eBay provider (flag OFF by default)');
  const EB = await import(path.join(ROOT, 'ebay.js'));
  const calls = [];
  const ff = async (url, o) => { calls.push(String(url)); const j = (b, s = 200) => ({ ok: s < 300, status: s, json: async () => b });
    if (String(url).includes('/oauth2/token')) return j({ access_token: 'tok', expires_in: 7200 });
    if (String(url).includes('/item_summary/search')) { calls.headers = o && o.headers; return j({ itemSummaries: [
      { title: 'Claw Hammer 16oz', price: { value: '12.99', currency: 'USD' }, buyingOptions: ['FIXED_PRICE'], itemWebUrl: 'https://www.ebay.com/itm/1', itemAffiliateWebUrl: 'https://www.ebay.com/itm/1?aff=1', seller: { username: 'tools4u', feedbackPercentage: '99.5' }, condition: 'New', shippingOptions: [{ shippingCost: { value: '0.00' } }] },
      { title: 'Vintage Hammer (auction)', price: { value: '3.00', currency: 'USD' }, buyingOptions: ['AUCTION'] }] }); }
    throw new Error('unexpected ' + url); };
  check('5a OFF by default: no EBAY_ON / no credentials -> ebayOn false, ebayLeg null, no network', !EB.ebayOn({}) && !EB.ebayOn({ EBAY_ON: '1' }) && !EB.ebayOn({ EBAY_CLIENT_ID: 'a', EBAY_CLIENT_SECRET: 'b' }) && (await W.ebayLeg({}, { query: 'hammer' }, { fetch: ff })) === null && calls.length === 0);
  const ON = { EBAY_ON: '1', EBAY_CLIENT_ID: 'id-x', EBAY_CLIENT_SECRET: 'secret-x', EBAY_CAMPAIGN_ID: '5338000000' };
  EB._resetEbayToken();
  const r = await EB.ebayProducts(ON, { query: 'hammer' }, { fetch: ff });
  check('5b ON (fake fetch): token then Browse search, fixed-price only (auction dropped), price/shipping/seller verbatim, affiliate link',
    r.items.length === 1 && r.items[0].price === 12.99 && r.items[0].shipping === 'free shipping' && r.items[0].seller === 'tools4u' && r.items[0].url.includes('aff=1') && r.items[0].seller_trust === 'marketplace'
    && calls.some((u) => u.includes('/oauth2/token')) && calls.some((u) => u.includes('item_summary/search?q=hammer')) && calls.headers && calls.headers['X-EBAY-C-MARKETPLACE-ID'] === 'EBAY_US' && /affiliateCampaignId=5338000000/.test(calls.headers['X-EBAY-C-ENDUSERCTX'] || ''), { r, calls });
  check('5c never food, never a fast pickup search (no call)', (await W.ebayLeg(ON, { query: 'milk' }, { fetch: ff })) === null && (await W.ebayLeg(ON, { query: 'hammer', fast: 'pickup' }, { fetch: ff })) === null);
  const base = { items: [{ title: 'Walmart Hammer' }], cents: 0 };
  check('5d flag off: storeApis merge returns the Walmart answer itself (unchanged object); on: eBay rows appended', W.mergeEbay(base, null) === base && W.mergeEbay(base, { items: [] }) === base && W.mergeEbay(base, r).items.length === 2 && W.mergeEbay(base, r).source_ebay === 1);
  const eb5 = await (async () => { EB._resetEbayToken(); const f5 = async (u) => ({ ok: false, status: 500, json: async () => ({}) }); return EB.ebayProducts(ON, { query: 'hammer' }, { fetch: f5 }); })();
  check('5e eBay down -> honest error, empty items (search goes on)', eb5.items.length === 0 && /ebay_(token|api)/.test(eb5.error || ''), eb5);
  check('5f no eBay value in code; preflight refuses an EBAY_ON binding (stays OFF on test)', !/EBAY_CLIENT_SECRET\s*[:=]\s*['"][^'"]+['"]/.test(rd('ebay.js') + rd('_worker.js')) && /'EBAY_ON'/.test(fs.readFileSync(path.join(CF, 'preflight145.py'), 'utf8')));

  // ---------- 6. build 145 everywhere ----------
  console.log('6. Build 145 everywhere');
  const pbx = (d) => (fs.readFileSync(path.join(FILES, d, 'AINShop/AINShop.xcodeproj/project.pbxproj'), 'utf8').match(/CURRENT_PROJECT_VERSION = 146;/g) || []).length === 2;
  check('6a web menu / sw / voicemode / shared config / Android VoiceMode + ApiEndpoints / both iOS wrappers = 145; cache key sc:v145',
    /BUILD = 'test 146'/.test(rd('voicemode.js')) && /var V = 'ainshop-v49-test146'/.test(rd('sw.js')) && /AIN Shop test 146/.test(rd('pages/index.html'))
    && JSON.parse(fs.readFileSync(path.join(SHARED, 'config.json'), 'utf8')).test_build === 146 && /BUILD = "test 146"/.test(rdA('live/VoiceMode.kt')) && /TEST_BUILD = 146/.test(rdA('data/ApiEndpoints.kt'))
    && pbx('ain-shop-ios-wrapper') && pbx('ain-shop-ios-wrapper-test127') && rd('_worker.js').includes("'sc:v146:' + (await"));
  check('6b new web files precached (phonetrace.js); worker-only modules never public (intentgate.js, ebay.js not in sw)', /'phonetrace\.js'/.test(rd('sw.js')) && !/'intentgate\.js'|'ebay\.js'/.test(rd('sw.js')));
}
