// AIN Shop — store-page check broad test (TEST COPY ONLY, v43).
// NO live searches, NO network. Imports the real isStoreProductPage() from
// ain-shop-shared/web/_worker.js and runs it against generated URL lists:
// real store product pages (must KEEP) vs review articles, news, blogs,
// buying guides and video/forum pages (must REJECT). Ground truth is the
// construction label, NOT the function under test.
// Run: node test-storepage.mjs
import * as W from '../../ain-shop-shared/web/_worker.js';

const STORE_PRODUCT_URLS = [
  // big known stores — canonical product URL shapes (from PATTERNS)
  'https://www.walmart.com/ip/Nike-Air-Max-Shoes-12345678',
  'https://www.walmart.com/ip/123456789',
  'https://www.walmart.com/ip/Best-Choice-Products-Folding-Chair-987654321',
  'https://www.amazon.com/Nike-Mens-Air-Max-Shoes/dp/B08N5WRWNW',
  'https://www.amazon.com/dp/B07FZ8S74R?ref_=Oct_d_obs_d_12345_0',
  'https://www.target.com/p/nike-air-max-shoes/-/A-87654321',
  'https://www.bestbuy.com/site/sony-wh-1000xm5-headphones/1234567.p?skuId=1234567',
  'https://www.wayfair.com/furniture/pdp/three-posts-dining-table-w001234567.html',
  'https://www.homedepot.com/p/Milwaukee-18-Volt-Drill-123456789',
  'https://www.lowes.com/pd/DEWALT-20V-Drill-Driver-Kit/1234567',
  'https://www.ikea.com/us/en/p/kallax-shelf-unit-80275887/',
  'https://www.macys.com/shop/product/nike-air-max-shoes?ID=12345678',
  'https://www.costco.com/kirkland-signature-athletic-shoes.product.100123456.html',
  'https://www.kohls.com/product/prd-1234567/nike-air-max-shoes.jsp',
  'https://www.ebay.com/itm/123456789012',
  'https://www.etsy.com/listing/1234567890/handmade-leather-wallet',
  // other real stores — product pages of many shapes
  'https://www.nike.com/t/air-max-90-mens-shoes-123456/DM0028-001',
  'https://www.adidas.com/us/ultraboost-light-shoes/HP1234.html',
  'https://www.chewy.com/dp/123456',
  'https://www.sephora.com/product/rare-beauty-blush-P123456',
  'https://www.ulta.com/p/maybelline-lipstick-p12345',
  'https://www.cvs.com/shop/prod/123456',
  'https://www.walgreens.com/store/c/product/123456',
  'https://www.gap.com/browse/product.do?pid=123456789',
  'https://www.oldnavy.com/browse/product.do?pid=987654321',
  'https://www.zara.com/us/en/oversized-shirt-p012345678.html',
  'https://www.hm.com/us/productpage.1234567890.html',
  'https://www.bedbathandbeyond.com/store/product/dyson-v15-vacuum/1234567',
  'https://www.tractorsupply.com/tsc/product/dewalt-drill-123456',
  'https://www.petco.com/shop/en/petcostore/product/blue-buffalo-dog-food-1234567',
  'https://www.dickssportinggoods.com/p/nike-air-max-shoes-123abc',
  'https://www.rei.com/product/123456/salomon-hiking-boots',
  'https://www.officedepot.com/a/products/123456/HP-LaserJet-Printer/',
  'https://www.staples.com/hp-laserjet-printer/product_123456',
  'https://www.samsclub.com/p/kirkland-paper-towels/prod123456',
  'https://www.bjs.com/product/kirkland-diaper-pack/123456',
  'https://www.meijer.com/shopping/product/nike-shoes-123456789.html',
  'https://www.kroger.com/p/nike-air-max/0012345678901',
  'https://www.instacart.com/products/123456-nike-shoes',
  'https://www.barnesandnoble.com/w/book-title/1234567890',
  'https://www.booksamillion.com/p/book-title/9781234567890',
  'https://www.acehardware.com/departments/tools/drills/1234567',
  'https://www.harborfreight.com/drill-driver-12345.html',
  'https://www.northerntool.com/products/12345',
  'https://www.shoes.com/en/nike-air-max/123456',
  'https://www.famousfootwear.com/product/123456/nike-air-max',
  'https://www.dsw.com/en/us/product/nike-air-max/123456',
  'https://www.skechers.com/en-us/nike-air-max/123456',
  'https://www.newbalance.com/pd/running-shoes/M990GL6-12345.html',
  'https://www.underarmour.com/en-us/p/1234567',
  'https://www.puma.com/us/en/pd/running-shoes/123456',
  'https://www.vans.com/en-us/p/old-skool-shoes-12345',
  'https://www.converse.com/us/en/p/chuck-taylor/123456',
  'https://www.lululemon.com/p/women-pants/12345.html',
  'https://www.ae.com/us/en/p/women/jeans/1234_5678',
  'https://www.abercrombie.com/shop/us/p/jeans-123456',
  'https://www.hollisterco.com/shop/us/p/jeans-123456',
  'https://www.express.com/clothing/women/jeans-12345',
  'https://www.bananarepublic.com/browse/product.do?pid=123456',
  'https://www.jcrew.com/p/women/shoes/12345',
  'https://www.nordstrom.com/s/nike-air-max-shoes/1234567',
  'https://www.bloomingdales.com/shop/product/nike-shoes?ID=1234567',
  'https://www.saksfifthavenue.com/product/nike-shoes-1234567.html',
  'https://www.neimanmarcus.com/p/nike-shoes-prod123456',
  'https://www.wayfair.com/bed-bath/pdp/fieldcrest-bath-towels-1234567.html',
  'https://www.overstock.com/Home-Garden/Dining-Table/12345678/product.html',
  'https://www.amazon.com/gp/product/B08N5WRWNW',
  'https://smile.amazon.com/dp/B08N5WRWNW',
  'https://us.amazon.com/dp/B08N5WRWNW',
  'https://www.walmart.com/ip/Samsung-55-Inch-TV/123456789?athbdg=L1100',
];

const EDITORIAL_URLS = [
  // known review/editorial domains — any path
  'https://www.tomsguide.com/us/best-running-shoes',
  'https://www.tomsguide.com/reviews/nike-pegasus-42',
  'https://www.tomsguide.com/news/nike-air-max-deal',
  'https://www.techradar.com/best/best-running-shoes',
  'https://www.techradar.com/reviews/nike-air-max',
  'https://www.cnet.com/news/best-shoes-2026/',
  'https://www.cnet.com/tech/mobile/nike-air-max-review/',
  'https://www.theverge.com/2026/1/5/best-laptop-review',
  'https://www.wired.com/review/nike-pegasus-42/',
  'https://www.wired.com/story/best-running-shoes/',
  'https://www.pcmag.com/reviews/nike-air-max',
  'https://www.digitaltrends.com/home/best-running-shoes/',
  'https://www.androidauthority.com/best-running-shoes-1234567/',
  'https://www.gsmarena.com/nike_air_max-review-1234.php',
  'https://www.rtings.com/headphones/reviews/sony-wh-1000xm5',
  'https://www.nytimes.com/wirecutter/reviews/best-running-shoes/',
  'https://www.consumerreports.org/shoes/best-running-shoes-a123456/',
  'https://www.goodhousekeeping.com/clothing/best-running-shoes/',
  'https://www.thespruce.com/best-running-shoes-1234567',
  'https://www.bobvila.com/articles/best-running-shoes/',
  'https://www.forbes.com/sites/forbes-personal-shopper/article/best-running-shoes/',
  'https://www.theguardian.com/technology/2026/jan/05/best-running-shoes',
  'https://www.bbc.com/news/articles/best-shoes-2026',
  'https://www.cnn.com/cnn-underscored/reviews/best-running-shoes',
  // video / forum / social — never a store page
  'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
  'https://youtu.be/dQw4w9WgXcQ',
  'https://www.reddit.com/r/running/comments/best_shoes/',
  'https://www.quora.com/What-are-the-best-running-shoes',
  'https://en.wikipedia.org/wiki/Shoe',
  'https://www.facebook.com/nike/posts/123456',
  'https://www.instagram.com/p/ABC123/',
  'https://www.tiktok.com/@nike/video/1234567890',
  'https://www.pinterest.com/pin/123456789/',
  // unknown hosts with editorial paths / article slugs
  'https://runrepeat.com/guides/best-running-shoes',
  'https://runrepeat.com/best-running-shoes-2026',
  'https://randomblog.com/blog/best-coffee-makers',
  'https://somesite.com/news/new-shoes-2026',
  'https://somesite.com/reviews/nike-air-max',
  'https://somesite.com/article/how-to-pick-running-shoes',
  'https://somesite.com/how-to/choose-running-shoes',
  'https://somesite.com/buying-guide/best-laptops',
  'https://somesite.com/roundup/top-10-headphones',
  'https://somesite.com/top-10-headphones-2026',
  'https://somesite.com/best-cheap-laptops',
  'https://somesite.com/ultimate-guide-to-shoes',
  'https://somesite.com/deals/best-shoe-deals',
  'https://somesite.com/gift-guide/best-gifts-for-runners',
  'https://somesite.com/editorial/why-nike-wins',
  'https://somesite.com/comparison/nike-vs-adidas',
  'https://somesite.com/vs/nike-vs-adidas-shoes',
  'https://somesite.com/best-running-shoes',
  'https://somesite.com/best-running-shoes/',
  // store editorial sections (real stores, but guide/review pages, not products)
  'https://www.bestbuy.com/site/buying-guides/best-laptops',
  'https://www.bestbuy.com/site/electronics/buying-guide',
  'https://www.walmart.com/browse/electronics/tvs/12345',
  'https://www.amazon.com/gp/browse.html?node=12345',
  // product-page traps: reviews pages of a product, search pages
  'https://www.walmart.com/ip/123456789/reviews',
  'https://www.amazon.com/dp/B08N5WRWNW/reviews',
  'https://www.target.com/p/nike-air-max-shoes/-/A-87654321/reviews',
  // invalid
  'not a url',
  '',
  'ftp://example.com/product/123',
  'http://www.walmart.com/ip/123456789',
];

// The pipeline drops a result when EITHER check fails (processSearchResults
// runs looksLikeProductUrl AND isStoreProductPage), so the honest test is the
// pair: a store page must pass BOTH, an editorial page must fail AT LEAST ONE.
// (walmart.com/browse/... is caught by looksLikeProductUrl, not by the new
// check — and Gap's /browse/product.do is a real product page, so "browse"
// alone can never be a reject word.)
let keepPass = 0, keepFail = [], rejPass = 0, rejFail = [];
for (const u of STORE_PRODUCT_URLS) {
  if (W.isStoreProductPage(u) && W.looksLikeProductUrl(u)) keepPass++;
  else keepFail.push(u + ' [store=' + W.isStoreProductPage(u) + ' productUrl=' + W.looksLikeProductUrl(u) + ']');
}
for (const u of EDITORIAL_URLS) {
  if (!W.isStoreProductPage(u) || !W.looksLikeProductUrl(u)) rejPass++;
  else rejFail.push(u);
}
const total = STORE_PRODUCT_URLS.length + EDITORIAL_URLS.length;
const passed = keepPass + rejPass;
console.log(JSON.stringify({
  total, passed, failed: total - passed,
  keep: { total: STORE_PRODUCT_URLS.length, pass: keepPass, falseRejects: keepFail },
  reject: { total: EDITORIAL_URLS.length, pass: rejPass, falseKeeps: rejFail },
}, null, 2));
