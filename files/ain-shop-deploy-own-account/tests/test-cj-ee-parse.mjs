// Job 10 (Dec 8): parseGeneric must read a price from a Next.js
// store page (Electronic Express) — those pages carry no JSON-LD and
// no price meta, so before this fix every EE item was dropped by
// enrich() as "not a product page" and the feed never surfaced.
// Run: node tests/test-cj-ee-parse.mjs (from ain-shop-deploy-own-account/tests)
// No network. No credentials.
import * as W from '../../ain-shop-shared/web/_worker.js';

const EE_HTML = `<!DOCTYPE html><html><head><title>Midea 18 Cu. Ft. Stainless Garage Ready Top Freezer Refrigerator | Electronic Express</title><meta name="description" content="Buy the Midea 18 Cu. Ft. Stainless Garage Ready Top Freezer Refrigerator."></head><body><script id="__NEXT_DATA__" type="application/json">{"props":{"pageProps":{"skuDetails":{"hasStock":true,"hasPrice":true,"price":{"priceGroupId":"EE_PRICEGROUP","effectivePrice":"$499.99","listPrice":{"price":"$669.99"}}}}}}</script></body></html>`;
const EE_NO_SALE = `<!DOCTYPE html><html><head><title>Widget | Electronic Express</title></head><body><script id="__NEXT_DATA__" type="application/json">{"props":{"pageProps":{"skuDetails":{"price":{"priceGroupId":"EE_PRICEGROUP","listPrice":{"price":"$129.99"}}}}}}</script></body></html>`;
const JSONLD_HTML = `<!DOCTYPE html><html><head><script type="application/ld+json">{"@type":"Product","name":"Test Widget","offers":{"price":100,"priceCurrency":"USD"}}</script></head><body><script id="__NEXT_DATA__" type="application/json">{"props":{"pageProps":{"skuDetails":{"price":{"effectivePrice":"$200.00"}}}}}</script></body></html>`;
const META_HTML = `<!DOCTYPE html><html><head><meta property="product:price:amount" content="75.50"><meta property="product:price:currency" content="USD"></head><body><script id="__NEXT_DATA__" type="application/json">{"props":{"pageProps":{"skuDetails":{"price":{"effectivePrice":"$200.00"}}}}}</script></body></html>`;
const NO_PRICE_HTML = `<!DOCTYPE html><html><head><title>About Us | Some Store</title></head><body><p>We sell things.</p></body></html>`;

let pass = 0, fail = 0;
function check(name, cond, detail) {
  if (cond) { pass++; console.log('PASS', name); }
  else { fail++; console.log('FAIL', name, detail || ''); }
}

const ee = W.parseGeneric(EE_HTML);
check('EE page: effectivePrice is the price', ee.price === 499.99, 'price=' + ee.price);
const ee2 = W.parseGeneric(EE_NO_SALE);
check('EE page without sale: list price used', ee2.price === 129.99, 'price=' + ee2.price);
const jl = W.parseGeneric(JSONLD_HTML);
check('JSON-LD price still wins over NEXT_DATA', jl.price === 100, 'price=' + jl.price);
check('JSON-LD title still read', jl.title === 'Test Widget', 'title=' + jl.title);
const mt = W.parseGeneric(META_HTML);
check('meta price still wins over NEXT_DATA', mt.price === 75.5, 'price=' + mt.price);
const np = W.parseGeneric(NO_PRICE_HTML);
check('no price anywhere: null, never invented', np.price == null, 'price=' + np.price);

// Ground truth: the real EE refrigerator page saved during the live
// check (1.3 MB, no JSON-LD, no og tags) must now parse a price.
import { readFileSync, existsSync } from 'node:fs';
if (existsSync('/tmp/ee-page.html')) {
  const real = W.parseGeneric(readFileSync('/tmp/ee-page.html', 'utf8'));
  check('real EE page: price 499.99', real.price === 499.99, 'price=' + real.price);
} else {
  console.log('SKIP real EE page (no /tmp/ee-page.html saved)');
}

// Batch 1 (Dec 9): Creality US pages carry no JSON-LD, no OG/price
// meta and no __NEXT_DATA__ — the price lives in a Klaviyo "Viewed
// Product" script as Price: "$269.00" (the only dollar amount on the
// page). parseGeneric reads that as a fallback, only when no price was
// found above. Tech For Less pages parse via JSON-LD (no fix needed).
const KLAVIYO_HTML = '<html><head><title>SPARKX i7 3D Printer</title></head><body><script id="viewed_product">var item = { Name: "i7 Nano Combo 3D Printer", Brand: "Creality", Price: "$269.00", Value: "269.00", CompareAtPrice: "$279.00" };</script></body></html>';
const kl = W.parseGeneric(KLAVIYO_HTML);
check('Creality: Klaviyo Price fallback', kl.price === 269, 'price=' + kl.price);
const KL_OVER = '<html><head><script type="application/ld+json">{"@type":"Product","name":"Widget","offers":{"price":100,"priceCurrency":"USD"}}</script></head><body><script>var item = { Price: "$5.00" };</script></body></html>';
check('Creality: Klaviyo Price does not override JSON-LD price', W.parseGeneric(KL_OVER).price === 100, 'price=' + W.parseGeneric(KL_OVER).price);
if (existsSync('/tmp/creality-page.html')) {
  const realCr = W.parseGeneric(readFileSync('/tmp/creality-page.html', 'utf8'));
  check('real Creality page: price 269', realCr.price === 269, 'price=' + realCr.price);
} else {
  console.log('SKIP real Creality page (no /tmp/creality-page.html saved)');
}
if (existsSync('/tmp/tfl-page.html')) {
  const realTfl = W.parseGeneric(readFileSync('/tmp/tfl-page.html', 'utf8'));
  check('real Tech For Less page: title + price', realTfl.title === 'HP L4Z44A Bright White Inkjet Paper' && realTfl.price === 48.97, 'title=' + realTfl.title + ' price=' + realTfl.price);
} else {
  console.log('SKIP real Tech For Less page (no /tmp/tfl-page.html saved)');
}

console.log(JSON.stringify({ pass, fail }));
if (fail) process.exit(1);
