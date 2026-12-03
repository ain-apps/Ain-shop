// Free product index (item 4) + no-feed fallback (item 5) — tests for
// site/feedindex.js and site/nofeed.js. No network: feed text and page
// HTML are inline, fetch is mocked. Run: node tests/test-feedindex.mjs
import * as FI from '../site/feedindex.js';
import * as NF from '../site/nofeed.js';
import * as FR from '../site/feedreader.js';
import * as W from '../site/_worker.js';

let checks = 0, fails = 0;
function check(name, cond, extra) {
  checks++;
  if (!cond) { fails++; console.log('FAIL:', name, extra === undefined ? '' : JSON.stringify(extra)); }
}

// ---------- sample feeds: same Nike shoe in CJ (JSON) and Rakuten (CSV) ----------
const CJ_JSON = JSON.stringify([
  { title: 'Nike Running Shoes for Men', price: 59.99, currency: 'USD', link: 'https://example.com/nike-cj', image_link: 'https://example.com/nike.jpg', availability: 'in stock', advertiser_name: 'Electronic Express', brand: 'Nike', category: 'Shoes' },
  { title: 'Adidas Running Shoes', sale_price: 49.99, list_price: 69.99, link: 'https://example.com/adidas-cj', availability: 'in stock', brand: 'Adidas' },
  { title: 'Leather Office Chair', price: 199.00, link: 'https://example.com/chair-cj', availability: 'out of stock', brand: 'OfficePro' },
  { title: 'Wireless Headphones', link: 'https://example.com/phones-cj', availability: 'in stock' }, // no price
  { name: '', price: 5 }, // no title: dropped
]);
const RAKUTEN_CSV = 'title,price,currency,link,availability,brand\n"Nike Running Shoes for Men",59.99,USD,https://example.com/nike-rakuten,in stock,Nike\n"Adidas Running Shoes",49.99,USD,https://example.com/adidas-rakuten,in stock,Adidas';
const FIVE_SHOES = JSON.stringify([
  { title: 'Nike Running Shoes Red', price: 59.99, link: 'https://example.com/s1', brand: 'Nike' },
  { title: 'Nike Running Shoes Blue', price: 61.99, link: 'https://example.com/s2', brand: 'Nike' },
  { title: 'Nike Running Shoes Green', price: 62.99, link: 'https://example.com/s3', brand: 'Nike' },
  { title: 'Nike Running Shoes Black', price: 63.99, link: 'https://example.com/s4', brand: 'Nike' },
  { title: 'Nike Running Shoes White', price: 64.99, link: 'https://example.com/s5', brand: 'Nike' },
]);

// ---------- feed sources: the four networks, all disabled, no keys ----------
check('four feed sources: CJ, Rakuten, Impact, Awin',
  FI.FEED_SOURCES.length === 4 && FI.NETWORKS.join(',') === 'CJ,Rakuten,Impact,Awin',
  FI.FEED_SOURCES.map((s) => s.network));
check('all feed sources disabled', FI.FEED_SOURCES.every((s) => s.enabled === false));
check('no key stored on any feed source', FI.FEED_SOURCES.every((s) => s.apiKey == null));
check('auditSources: all disabled, zero keys', (() => { const a = FI.auditSources(); return a.allDisabled === true && a.keysStored === 0 && a.enabled === 0; })());
check('CJ source points at the CJ API url from feedreader.js',
  FI.FEED_SOURCES[0].apiUrl === FR.CJ_API_URL && FR.CJ_API_URL === 'https://ads.api.cj.com/query');

// ---------- identity: price and stock are stripped, never stored ----------
const priced = { title: 'Nike Running Shoes for Men', price: 59.99, was_price: 79.99, currency: 'USD', url: 'https://example.com/nike', in_stock: true, brand: 'Nike', category: 'Shoes', store: 'Electronic Express' };
const ident = FI.toIdentity(priced, 'CJ', 1000);
check('toIdentity keeps the title', ident.title === 'Nike Running Shoes for Men', ident);
check('toIdentity drops the price (null, never stored)', ident.price === null, ident);
check('toIdentity drops stock (null, never stored)', ident.in_stock === null, ident);
check('toIdentity drops was_price entirely', ident.was_price === undefined, ident);
check('toIdentity keeps the offer link + store + network', ident.offers[0].url === 'https://example.com/nike' && ident.offers[0].store === 'Electronic Express' && ident.offers[0].network === 'CJ', ident);
check('toIdentity returns null for a row with no title', FI.toIdentity({ price: 5 }, 'CJ', 1000) === null);
check('identity key: same title + brand is one identity',
  FI.identityKeyFor('Nike Running Shoes', 'Nike') === FI.identityKeyFor('nike running shoes!', 'NIKE'));
check('identity key: same title, different brand is a different identity',
  FI.identityKeyFor('Running Shoes', 'Nike') !== FI.identityKeyFor('Running Shoes', 'Adidas'));
check('identity key: no title is null', FI.identityKeyFor('', 'Nike') === null);

// ---------- building the index from feeds ----------
const idx = FI.createIndex();
check('new index is empty', FI.indexStats(idx).identities === 0 && FI.indexStats(idx).feeds === 0);
const r1 = FI.addFeedText(idx, CJ_JSON, { network: 'CJ', store: 'Electronic Express', loadedAt: 1000 });
check('CJ feed: 4 rows parsed (no-title row dropped)', r1.rows === 4, r1);
check('CJ feed: 4 identities added', r1.added === 4 && r1.total === 4, r1);
check('CJ feed: format recorded', idx.feeds[0].format === 'json' && idx.feeds[0].network === 'CJ', idx.feeds[0]);
check('index holds NO prices after the CJ feed', FI.indexHasNoPrices(idx) === true);
check('index stats: 4 identities, 4 offers', FI.indexStats(idx).identities === 4 && FI.indexStats(idx).offers === 4, FI.indexStats(idx));

// Same Nike + Adidas rows arrive again via Rakuten: they MERGE into the
// existing identities (new offer each), they do not duplicate them.
const r2 = FI.addFeedText(idx, RAKUTEN_CSV, { network: 'Rakuten', store: 'Electronic Express', loadedAt: 2000 });
check('Rakuten feed: 2 rows, 0 added, 2 merged', r2.rows === 2 && r2.added === 0 && r2.merged === 2, r2);
check('merged index still has 4 identities', FI.indexStats(idx).identities === 4, FI.indexStats(idx));
const nike = idx.entries[FI.identityKeyFor('Nike Running Shoes for Men', 'Nike')];
check('merged Nike entry has 2 offers (CJ + Rakuten)', nike.offers.length === 2, nike.offers);
check('merged Nike entry lists both networks', nike.networks.includes('CJ') && nike.networks.includes('Rakuten'), nike.networks);
check('index still holds NO prices after merging', FI.indexHasNoPrices(idx) === true);
check('index stats record both feeds', FI.indexStats(idx).feeds === 2 && FI.indexStats(idx).networks.CJ === 4 && FI.indexStats(idx).networks.Rakuten === 2, FI.indexStats(idx));

// Rows added directly (already-parsed shape) also strip prices.
const idx2 = FI.createIndex();
const rr = FI.addFeedRows(idx2, [{ title: 'Red Running Shoes', price: 10, link: 'https://example.com/r', brand: 'Acme' }], { network: 'Impact', store: 'Shop X', loadedAt: 3000 });
check('addFeedRows: 1 row added', rr.added === 1 && rr.total === 1, rr);
check('addFeedRows entry has no price', FI.indexHasNoPrices(idx2) === true);
check('addFeedText throws on unparseable feed', (() => { try { FI.addFeedText(FI.createIndex(), '   ', { network: 'Awin' }); return false; } catch (e) { return true; } })());
check('addProducts throws on a bad index', (() => { try { FI.addProducts(null, [], {}); return false; } catch (e) { return true; } })());

// ---------- searching the index ----------
const found = FI.searchIndex('running shoes', idx, 8);
check('index search finds the two shoe identities', found.length === 2, found.map((e) => e.title));
check('index search results carry no price', found.every((e) => e.price === null));
check('index search finds nothing for an unrelated query', FI.searchIndex('toaster oven', idx, 8).length === 0);
check('index search is case-insensitive', FI.searchIndex('RUNNING SHOES', idx, 8).length === 2);
check('index search on an empty index finds nothing', FI.searchIndex('shoes', FI.createIndex(), 8).length === 0);
const gated = found.filter((e) => W.relevant(e.title, 'running shoes'));
check('relevant() gate keeps both shoe identities', gated.length === 2);
check('relevant() rejects the chair for shoes', W.relevant('Leather Office Chair', 'running shoes') === false);

// ---------- live re-check: only the top 3, never written back ----------
const idx5 = FI.createIndex();
FI.addFeedText(idx5, FIVE_SHOES, { network: 'Awin', store: 'Shoe Store', loadedAt: 4000 });
const top5 = FI.searchIndex('running shoes', idx5, 8);
check('five matching identities found', top5.length === 5, top5.length);
const top3 = FI.top3(idx5, 'running shoes');
check('top3 returns at most 3', top3.length === 3, top3.length);

let calls = 0;
const checker = async (entry) => {
  calls++;
  // Live price only for the first entry; the second page has no price.
  if (entry.title.indexOf('Red') >= 0) return { price: 54.99, currency: 'USD', in_stock: true };
  return null;
};
const re = await FI.recheckTop3(top3, checker);
check('recheckTop3 checked exactly the 3 passed in', re.rechecked === 3 && calls === 3, { rechecked: re.rechecked, calls });
check('recheckTop3 reports nothing skipped when given 3', re.skipped === 0, re);
check('recheckTop3: live price attached to the spoken copy', re.spoken[0].price === 54.99 && re.spoken[0].currency === 'USD' && re.spoken[0].in_stock === true, re.spoken[0]);
check('recheckTop3: live price marked as live_recheck with a timestamp', re.spoken[0].price_source === 'live_recheck' && typeof re.spoken[0].price_checked_at === 'number', re.spoken[0]);
check('recheckTop3: missing live price stays null (never invented)', re.spoken[1].price === null && re.spoken[1].price_source === null, re.spoken[1]);
check('recheckTop3 NEVER writes the price back into the index', FI.indexHasNoPrices(idx5) === true && FI.searchIndex('running shoes', idx5, 8).every((e) => e.price === null));

// More than 3 passed in: only the first 3 are checked, rest skipped.
calls = 0;
const re5 = await FI.recheckTop3(top5, async () => { calls++; return { price: 10, currency: 'USD', in_stock: true }; });
check('recheckTop3 caps at 3 even when given 5', re5.rechecked === 3 && calls === 3, { rechecked: re5.rechecked, calls });
check('recheckTop3 reports 2 skipped when given 5', re5.skipped === 2, re5);

// Bad live prices stay null; a throwing checker stays null, not a crash.
const bad = await FI.recheckTop3(top3.slice(0, 1), async () => ({ price: 0, currency: 'USD', in_stock: true }));
check('live price of 0 stays null', bad.spoken[0].price === null, bad.spoken[0]);
const neg = await FI.recheckTop3(top3.slice(0, 1), async () => ({ price: -5, currency: 'USD' }));
check('live price of -5 stays null', neg.spoken[0].price === null, neg.spoken[0]);
const throwing = await FI.recheckTop3(top3.slice(0, 1), async () => { throw new Error('network down'); });
check('a throwing price checker gives null, not a crash', throwing.spoken[0].price === null && throwing.rechecked === 1, throwing.spoken[0]);
const noChecker = await FI.recheckTop3(top3.slice(0, 1), null);
check('no checker at all gives null prices', noChecker.spoken[0].price === null, noChecker.spoken[0]);

// ---------- no-feed fallback: reading a store page ----------
const HTML_JSONLD = '<html><head><title>Ignored Title</title><script type="application/ld+json">{"@type":"Product","name":"Nike Running Shoes for Men","brand":"Nike","image":"https://example.com/nike.jpg","offers":{"price":59.99,"priceCurrency":"USD","availability":"https://schema.org/InStock"}}</script></head><body></body></html>';
const p1 = NF.extractProductFromHtml(HTML_JSONLD, 'https://example.com/nike', 'Shoe Store');
check('JSON-LD page: title read', p1.title === 'Nike Running Shoes for Men', p1);
check('JSON-LD page: price read', p1.price === 59.99 && p1.currency === 'USD', p1);
check('JSON-LD page: in stock is true', p1.in_stock === true, p1);
check('JSON-LD page: brand read', p1.brand === 'Nike', p1);
check('JSON-LD page: source is store_page', p1.source === 'store_page' && typeof p1.checked_at === 'number', p1);

const HTML_OG = '<html><head><meta property="og:title" content="Adidas Running Shoes"><meta property="og:price:amount" content="49.99"><meta property="og:price:currency" content="USD"></head><body></body></html>';
const p2 = NF.extractProductFromHtml(HTML_OG, 'https://example.com/adidas', 'Shoe Store');
check('og tags: title + price read', p2.title === 'Adidas Running Shoes' && p2.price === 49.99 && p2.currency === 'USD', p2);

const HTML_DOLLAR = '<html><head><title>Leather Office Chair</title></head><body><span class="price">$199.00</span></body></html>';
const p3 = NF.extractProductFromHtml(HTML_DOLLAR, 'https://example.com/chair', 'Office Store');
check('plain $ amount on the page: price read', p3.title === 'Leather Office Chair' && p3.price === 199.00, p3);

const HTML_NOPRICE = '<html><head><title>Wireless Headphones</title></head><body><p>Great sound.</p></body></html>';
const p4 = NF.extractProductFromHtml(HTML_NOPRICE, 'https://example.com/phones', 'Audio Store');
check('page with no price: title kept, price stays null (never invented)', p4.title === 'Wireless Headphones' && p4.price === null, p4);
check('page with no price: stock stays null', p4.in_stock === null, p4);

const HTML_OUT = '<html><head><title>Old Boots</title><script type="application/ld+json">{"@type":"Product","name":"Old Boots","offers":{"price":25,"priceCurrency":"USD","availability":"https://schema.org/OutOfStock"}}</script></head><body></body></html>';
check('JSON-LD out of stock is false', NF.extractProductFromHtml(HTML_OUT, 'https://example.com/boots', 'Shoe Store').in_stock === false);
check('page with no title returns null', NF.extractProductFromHtml('<html><body>no title here</body></html>', 'https://example.com/x', 'Store') === null);
check('empty page returns null', NF.extractProductFromHtml('', 'https://example.com/x', 'Store') === null);
check('parsePriceValue: 0 / negative / junk are not prices',
  NF.parsePriceValue(0) === null && NF.parsePriceValue(-5) === null && NF.parsePriceValue('free') === null && NF.parsePriceValue('$29.99') === 29.99);

// ---------- matching, fit reason, ranking ----------
check('matchesQuery: shoe title matches shoes query', NF.matchesQuery('Nike Running Shoes for Men', 'running shoes') === true);
check('matchesQuery: chair title does not match shoes query', NF.matchesQuery('Leather Office Chair', 'running shoes') === false);
check('fitReason names the matched words', NF.fitReason(p1, 'running shoes').indexOf("'running'") >= 0 && NF.fitReason(p1, 'running shoes').indexOf("'shoes'") >= 0, NF.fitReason(p1, 'running shoes'));
check('fitReason names the brand when the query names it', NF.fitReason(p1, 'nike running shoes').indexOf('Nike') >= 0, NF.fitReason(p1, 'nike running shoes'));
const ranked = NF.rankNoFeed('running shoes', [p3, p1, p2, p4], 3);
check('rankNoFeed drops the chair and the unrelated headphones for a shoes query', ranked.length === 2 && ranked.every((p) => p.title.indexOf('Chair') < 0 && p.title.indexOf('Headphones') < 0), ranked.map((p) => p.title));
check('rankNoFeed puts the cheaper shoe first on a full-match tie', ranked[0].title.indexOf('Adidas') === 0 && ranked[0].price === 49.99, ranked[0].title);
// A matching shoe with NO price on its page must sort last — a missing
// price never wins by looking cheap.
const HTML_NOPRICE_SHOE = '<html><head><title>Nike Running Shoes Basic</title></head><body><p>Great shoes.</p></body></html>';
const p5 = NF.extractProductFromHtml(HTML_NOPRICE_SHOE, 'https://example.com/basic', 'Shoe Store');
const ranked3 = NF.rankNoFeed('running shoes', [p5, p1, p2], 3);
check('rankNoFeed: a price-less match sorts last, never first by looking cheap', ranked3.length === 3 && ranked3[2].title.indexOf('Basic') >= 0 && ranked3[2].price === null, ranked3.map((p) => p.title));
const gatedNF = ranked.filter((p) => W.relevant(p.title, 'running shoes'));
check('relevant() gate keeps the no-feed results', gatedNF.length === 2);
const sp = NF.speakableResult(p4, 'wireless headphones');
check('speakableResult: missing price stays null with no price source', sp.price === null && sp.price_source === null, sp);
check('speakableResult: fit reason included', sp.fit.indexOf("'wireless'") >= 0, sp.fit);
check('speakableResult: priced item carries store_page source', NF.speakableResult(p1, 'running shoes').price_source === 'store_page');
check('speakableResult returns null with no product', NF.speakableResult(null, 'shoes') === null);

// ---------- live checking pages: at most 3 fetched, never a crawl ----------
const PAGES = {
  'https://example.com/nike': HTML_JSONLD,
  'https://example.com/adidas': HTML_OG,
  'https://example.com/chair': HTML_DOLLAR,
  'https://example.com/phones': HTML_NOPRICE,
  'https://example.com/boots': HTML_OUT,
};
let fetchCalls = 0;
const mockFetch = async (url) => {
  fetchCalls++;
  const html = PAGES[url];
  if (!html) return { ok: false, status: 404, text: async () => '' };
  return { ok: true, text: async () => html };
};
const fivePages = [
  { url: 'https://example.com/nike', store: 'Shoe Store' },
  { url: 'https://example.com/adidas', store: 'Shoe Store' },
  { url: 'https://example.com/chair', store: 'Office Store' },
  { url: 'https://example.com/phones', store: 'Audio Store' },
  { url: 'https://example.com/boots', store: 'Shoe Store' },
];
const live = await NF.liveCheckPages('running shoes', fivePages, mockFetch);
check('liveCheckPages fetches at most 3 pages (cap, never a crawl)', fetchCalls === 3, fetchCalls);
check('liveCheckPages reports checked 3, skipped 2', live.checked === 3 && live.skipped === 2, live);
check('liveCheckPages returns the 2 matching shoes, not the chair', live.results.length === 2 && live.results.every((r) => r.title.indexOf('Chair') < 0), live.results.map((r) => r.title));
check('liveCheckPages results are spoken-ready with fit + live price', live.results[0].fit.length > 0 && live.results[0].price === 49.99, live.results[0]);
check('liveCheckPages with an explicit limit of 1 fetches 1', (await NF.liveCheckPages('running shoes', fivePages.slice(0, 2), mockFetch, 1)).checked === 1);
const one = await NF.checkStorePage('https://example.com/nike', mockFetch, 'Shoe Store');
check('checkStorePage reads one page', one.title === 'Nike Running Shoes for Men' && one.price === 59.99, one);
const badPage = await NF.checkStorePage('https://example.com/missing', mockFetch, 'Store');
check('checkStorePage reports a fetch failure instead of inventing a product', badPage.error === 'page_fetch_failed', badPage);
const empty = await NF.checkStorePage('https://example.com/phones', mockFetch, 'Audio Store');
check('checkStorePage on a price-less page still returns the product with null price', empty.price === null && empty.title === 'Wireless Headphones', empty);
check('liveCheckPages on no pages returns empty, not an error', (await NF.liveCheckPages('shoes', [], mockFetch)).results.length === 0);

console.log(JSON.stringify({ checks, fails, module: 'feedindex+nofeed' }, null, 2));
process.exit(fails ? 1 : 0);
