// Store product feeds (item 3) — tests for site/feedreader.js + the
// /api/shop/feed-search gate in site/_worker.js. No network: feed text
// is inline. Run: node tests/test-feedreader.mjs
import * as FR from '../site/feedreader.js';
import * as W from '../site/_worker.js';

let checks = 0, fails = 0;
function check(name, cond, extra) {
  checks++;
  if (!cond) { fails++; console.log('FAIL:', name, extra === undefined ? '' : JSON.stringify(extra)); }
}

// ---------- sample feeds (one store, three formats, same products) ----------
const JSON_FEED = JSON.stringify([
  { title: 'Nike Running Shoes for Men', price: 59.99, currency: 'USD', link: 'https://example.com/nike', image_link: 'https://example.com/nike.jpg', availability: 'in stock', advertiser_name: 'Electronic Express', brand: 'Nike', category: 'Shoes' },
  { title: 'Adidas Running Shoes', sale_price: 49.99, list_price: 69.99, link: 'https://example.com/adidas', availability: 'in stock', brand: 'Adidas' },
  { title: 'Leather Office Chair', price: 199.00, link: 'https://example.com/chair', availability: 'out of stock', brand: 'OfficePro' },
  { title: 'Wireless Headphones', link: 'https://example.com/phones', availability: 'in stock' }, // no price: must stay null, never invented
  { name: '', price: 5 }, // no title: dropped
]);
const CSV_FEED = 'title,price,currency,link,availability,brand\n"Nike Running Shoes for Men",59.99,USD,https://example.com/nike,in stock,Nike\n"Adidas Running Shoes",49.99,USD,https://example.com/adidas,in stock,Adidas\n"Leather Office Chair",199.00,USD,https://example.com/chair,out of stock,OfficePro';
const XML_FEED = '<?xml version="1.0"?><rss version="2.0" xmlns:g="http://base.google.com/ns/1.0"><channel>' +
  '<item><title>Nike Running Shoes for Men</title><link>https://example.com/nike</link><g:price>59.99 USD</g:price><g:availability>in stock</g:availability><g:brand>Nike</g:brand></item>' +
  '<item><title>Adidas Running Shoes</title><link>https://example.com/adidas</link><g:price>49.99 USD</g:price><g:availability>in stock</g:availability><g:brand>Adidas</g:brand></item>' +
  '<item><title>Leather Office Chair</title><link>https://example.com/chair</link><g:price>199.00 USD</g:price><g:availability>out of stock</g:availability><g:brand>OfficePro</g:brand></item>' +
  '</channel></rss>';

// ---------- format detection + parsing ----------
check('detect json', FR.detectFormat(JSON_FEED) === 'json');
check('detect csv', FR.detectFormat(CSV_FEED) === 'csv');
check('detect xml', FR.detectFormat(XML_FEED) === 'xml');
check('detect empty', FR.detectFormat('   ') === 'empty');

const j = FR.parseFeedText(JSON_FEED, 'Electronic Express');
check('json: format', j.format === 'json', j.format);
check('json: 4 products (no-title row dropped)', j.products.length === 4, j.products.length);
check('json: title kept', j.products[0].title === 'Nike Running Shoes for Men', j.products[0]);
check('json: price kept', j.products[0].price === 59.99, j.products[0]);
check('json: store from row', j.products[0].store === 'Electronic Express', j.products[0]);
check('json: sale price + was price', j.products[1].price === 49.99 && j.products[1].was_price === 69.99, j.products[1]);
check('json: out of stock is false', j.products[2].in_stock === false, j.products[2]);
check('json: missing price stays null (never invented)', j.products[3].price === null, j.products[3]);
check('json: source is feed', j.products.every((p) => p.source === 'feed'));

const c = FR.parseFeedText(CSV_FEED, 'Electronic Express');
check('csv: 3 products', c.products.length === 3, c.products.length);
check('csv: first price', c.products[0].price === 59.99, c.products[0]);
check('csv: store fallback from storeName', c.products[0].store === 'Electronic Express', c.products[0]);

const x = FR.parseFeedText(XML_FEED, 'Electronic Express');
check('xml: 3 products', x.products.length === 3, x.products.length);
check('xml: price with currency in value', x.products[0].price === 59.99 && x.products[0].currency === 'USD', x.products[0]);
check('xml: brand kept', x.products[0].brand === 'Nike', x.products[0]);

// ---------- searching a feed ----------
// A chair must NOT match "running shoes", and a feed row that does not
// match the query must never be spoken: the worker's relevant() is the
// final gate, exactly like whole-web search.
const found = FR.searchFeedItems('running shoes', j.products, 8);
check('feed search finds the two shoe rows', found.length === 2, found.map((p) => p.title));
check('feed search on a full-match tie puts the cheaper one first', found[0].title.indexOf('Adidas') === 0 && found[0].price === 49.99, found[0].title);
check('feed search finds nothing for an unrelated query', FR.searchFeedItems('toaster oven', j.products, 8).length === 0);
check('feed search is case-insensitive', FR.searchFeedItems('RUNNING SHOES', j.products, 8).length === 2);

// The gate: relevant() from the worker decides what may be spoken.
const gated = found.filter((p) => W.relevant(p.title, 'running shoes'));
check('relevant() keeps both shoe rows', gated.length === 2, gated.map((p) => p.title));
check('relevant() rejects a chair for shoes', W.relevant('Leather Office Chair', 'running shoes') === false);
const chairOnly = FR.searchFeedItems('chair', j.products, 8).filter((p) => W.relevant(p.title, 'chair'));
check('relevant() keeps the chair for a chair query', chairOnly.length === 1 && chairOnly[0].title.indexOf('Chair') >= 0, chairOnly);

// Sorting a feed result list with the worker's (score-once) sorter works.
const sorted = W.sortSearchResults(gated.slice(), 'running shoes');
check('worker sorter accepts feed products', sorted.length === 2 && sorted[0].title === gated[0].title, sorted.map((p) => p.title));

// ---------- fetch helper (mock fetch, no network) ----------
const mockFetch = async (url) => ({ ok: true, text: async () => JSON_FEED });
const fetched = await FR.fetchFeedText('https://example.com/feed.json', mockFetch);
check('fetchFeedText returns the feed text', fetched === JSON_FEED);
const badFetch = async () => ({ ok: false, status: 404, text: async () => '' });
let threw = false;
try { await FR.fetchFeedText('https://example.com/nope.json', badFetch); } catch (e) { threw = true; }
check('fetchFeedText throws on a bad status', threw === true);

// ---------- CJ query constants (no credentials anywhere) ----------
check('CJ feeds query names companyId', FR.CJ_PRODUCT_FEEDS_QUERY.indexOf('productFeeds') >= 0 && FR.CJ_PRODUCT_FEEDS_QUERY.indexOf('companyId') >= 0);
check('CJ products query names shoppingProducts', FR.CJ_SHOPPING_PRODUCTS_QUERY.indexOf('shoppingProducts') >= 0);
check('CJ API url is the CJ endpoint', FR.CJ_API_URL === 'https://ads.api.cj.com/query');
check('no token or secret in the module source', !/Bearer [A-Za-z0-9]|api[_-]?key\s*[:=]\s*['"][A-Za-z0-9]{8,}/i.test(JSON.stringify(FR.CJ_SHOPPING_PRODUCTS_QUERY + FR.CJ_PRODUCT_FEEDS_QUERY)));

console.log(JSON.stringify({ checks, fails, module: 'feedreader' }, null, 2));
process.exit(fails ? 1 : 0);
