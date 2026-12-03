// Shop assistant accessibility extras (test copy only): NO live searches,
// NO purchases, NO network. Tests site/shopassist.js, plus the reorder
// wrapper against site/reorder.js with stubbed history.
// Run: node tests/test-shopassist.mjs
import fs from 'fs';
import { fileURLToPath } from 'url';
import path from 'path';

const dir = path.dirname(fileURLToPath(import.meta.url));
const src = fs.readFileSync(path.join(dir, '..', 'site', 'shopassist.js'), 'utf8');
eval(src);
const A = globalThis.BAIN_SHOPASSIST;

let pass = 0, fail = 0;
function check(name, cond, extra) {
  if (cond) { pass++; console.log('PASS ' + name); }
  else { fail++; console.log('FAIL ' + name + (extra ? ' — ' + extra : '')); }
}

// ---- 1. review summaries + popularity ----
const shoe = { title: 'Nike running shoes', price: 59.99, currency: 'USD', store: 'Walmart', rating: 4.5, reviewCount: 128, soldCount: 1200, reviews: ['Great shoes, very comfortable', 'Love them, fits well'] };
let s1 = A.speakProductWithReviews(shoe, 1);
check('1a full line, fixed order', s1 === '1. Nike running shoes, $59.99, rated 4.5 out of 5 from 128 reviews, Reviewers like it, lots of people buy this, at Walmart.', s1);
check('1b rating before review before popularity', s1.indexOf('rated') < s1.indexOf('Reviewers') && s1.indexOf('Reviewers') < s1.indexOf('lots of people'), s1);
check('1c ratingPhrase', A.ratingPhrase(shoe) === 'rated 4.5 out of 5 from 128 reviews', A.ratingPhrase(shoe));
check('1d reviewSummary from reviews', A.reviewSummary(shoe) === 'Reviewers like it', A.reviewSummary(shoe));
check('1e popularityPhrase soldCount>=100', A.popularityPhrase(shoe) === 'lots of people buy this');
check('1f reviewLine', A.reviewLine(shoe) === 'rated 4.5 out of 5 from 128 reviews, Reviewers like it, lots of people buy this', A.reviewLine(shoe));

// No invented rating / review / popularity when data is missing
const bare = { title: 'Mug', price: 9.99, store: 'Target' };
let sBare = A.speakProductWithReviews(bare, 1);
check('1g no rating invented', sBare.indexOf('rated') === -1 && A.ratingPhrase(bare) === '', sBare);
check('1h no review invented', sBare.indexOf('Reviewers') === -1 && A.reviewSummary(bare) === '', sBare);
check('1i no popularity invented', sBare.indexOf('lots of people') === -1 && A.popularityPhrase(bare) === '', sBare);
check('1j bare line is just name/price/store', sBare === '1. Mug, $9.99, at Target.', sBare);
check('1k missing everything', A.reviewLine({}) === '' && A.reviewLine(null) === '');
check('1l small soldCount is NOT popularity', A.popularityPhrase({ soldCount: 5 }) === '');
check('1m soldCount 99 is NOT popularity', A.popularityPhrase({ soldCount: 99 }) === '');
check('1n soldCount 100 IS popularity', A.popularityPhrase({ soldCount: 100 }) === 'lots of people buy this');
check('1o bestseller flag IS popularity', A.popularityPhrase({ bestseller: true }) === 'lots of people buy this');
check('1p 500+ reviews, no sales data', A.popularityPhrase({ reviewCount: 500 }) === 'lots of people have reviewed this');
check('1q 499 reviews is NOT popularity', A.popularityPhrase({ reviewCount: 499 }) === '');
check('1r negative reviews', A.reviewSummary({ reviews: ['Terrible, it broke in a week', 'Poor quality, disappointed'] }) === "Reviewers don't like it");
check('1s mixed reviews', A.reviewSummary({ reviews: ['Great, love them', 'Terrible, broke'] }) === "Reviewers are mixed — some like it, some don't");
check('1t feed-given review summary used verbatim', A.reviewSummary({ review_summary: 'Comfortable but runs small' }) === 'Comfortable but runs small');
check('1u rating out of range ignored', A.ratingPhrase({ rating: 9 }) === '' && A.ratingPhrase({ rating: 0 }) === '');
check('1v rating from reviews array length', A.ratingPhrase({ rating: 4, reviews: [{ text: 'ok' }, { text: 'fine' }] }) === 'rated 4 out of 5 from 2 reviews');
check('1w price missing is said, not guessed', A.speakProductWithReviews({ title: 'Coat', store: 'Target' }, 2).indexOf('price not listed') >= 0);

// Top-3 cap: 5 products in, only 3 spoken
const five = [1, 2, 3, 4, 5].map((n) => ({ title: 'Item ' + n, price: n, store: 'Walmart' }));
let list3 = A.speakListWithReviews(five);
check('1x list capped at 3', list3.indexOf('3. Item 3') >= 0 && list3.indexOf('4. Item 4') === -1, list3);
check('1y empty list honest', A.speakListWithReviews([]).indexOf("didn't find any items") >= 0);
check('1z MAX_RESULTS is 3', A.MAX_RESULTS === 3);

// ---- 2. vague-search choice preview ----
let pJeans = A.choicePreview('jeans');
check('2a jeans preview', pJeans && pJeans.text === 'What kind of jeans — skinny, straight, bootcut, or wide-leg?', pJeans && pJeans.text);
check('2b jeans choices as data', pJeans && JSON.stringify(pJeans.choices) === JSON.stringify(['skinny', 'straight', 'bootcut', 'wide-leg']));
check('2c shoes preview', A.choicePreview('shoes').text === 'What kind of shoes — running, casual, boots, or sandals?');
check('2d buy shoes still broad', A.choicePreview('buy shoes') !== null);
check('2e mens jeans still broad', A.choicePreview("men's jeans") !== null && A.choicePreview("men's jeans").key === 'jeans');
check('2f all 10 keys have 3-4 choices', ['jeans', 'shoes', 'shirts', 'phones', 'laptops', 'coffee', 'milk', 'coats', 'dresses', 'headphones'].every((k) => A.CHOICES[k] && A.CHOICES[k].length >= 3 && A.CHOICES[k].length <= 4));
check('2g specific query returns null', A.choicePreview('Nike running shoes size 10') === null);
check('2h specific query returns null (2)', A.choicePreview('red leather boots size 9') === null);
check('2i unknown query returns null', A.choicePreview('toaster') === null);
check('2j empty query returns null', A.choicePreview('') === null && A.choicePreview(null) === null);
check('2k caller-supplied choices used', (() => { const r = A.choicePreview('jeans', ['dark wash', 'light wash']); return r && r.text === 'What kind of jeans — dark wash or light wash?'; })());
check('2l isBroadQuery', A.isBroadQuery('coffee') === 'coffee' && A.isBroadQuery('cheap phones') === 'phones' && A.isBroadQuery('Nike shoes') === null);

// ---- 3. double-checks as STATEMENTS ----
let dc = A.doubleCheck({ title: 'Nike running shoes', size: '10', quantity: 1, unit: 'pair', price: 59.99, shipping: 6.99, returns: 'within 30 days', store: 'Walmart' });
check('3a full double-check', dc === "That's the Nike running shoes, size 10, one pair, $59.99, at Walmart, plus $6.99 shipping, returns within 30 days. Say yes and I'll take you to checkout.", dc);
check('3b statement: no question mark at end', !dc.endsWith('?'), dc);
check('3c statement: no question mark anywhere', dc.indexOf('?') === -1, dc);
let dc2 = A.doubleCheck({ title: 'Coffee', price: 12.99 });
check('3d missing shipping/returns said honestly', dc2 === "That's the Coffee, $12.99, shipping cost not stated, returns not stated. Say yes and I'll take you to checkout.", dc2);
check('3e free shipping', A.doubleCheck({ title: 'Book', price: 9.99, shipping: 0, returns: 30 }).indexOf('with free shipping') >= 0);
check('3f returns as days number', A.doubleCheck({ title: 'Book', price: 9.99, shipping: 0, returns: 30 }).indexOf('returns within 30 days') >= 0);
check('3g quantity two pairs', A.doubleCheck({ title: 'Socks', quantity: 2, unit: 'pair', price: 5 }).indexOf('two pairs') >= 0);
check('3h price missing, still a statement', (() => { const t = A.doubleCheck({ title: 'Mystery item' }); return t.indexOf('price not listed') >= 0 && !t.endsWith('?'); })());

// ---- 4. spoken total-cost summary, exact arithmetic ----
let t1 = A.totalSummary({ price: 59.99, shipping: 6.99 });
check('4a total before tax', t1 === "$59.99 plus $6.99 shipping is $66.98 before tax. Tax isn't stated, so the final total may be a bit more.", t1);
let t2 = A.totalSummary({ price: 59.99, shipping: 6.99, tax: 5.36 });
check('4b exact total with tax', t2 === '$59.99 plus $6.99 shipping plus $5.36 tax is $72.34 in total.', t2);
check('4c float trap: 19.99 + 0.01 = 20.00', A.totalSummary({ price: 19.99, shipping: 0.01, tax: 0 }) === '$19.99 plus $0.01 shipping is $20.00 in total.');
check('4d free shipping in total', A.totalSummary({ price: 10, shipping: 0, tax: 1 }) === '$10.00 with free shipping plus $1.00 tax is $11.00 in total.');
check('4e shipping unknown: no total guessed', A.totalSummary({ price: 59.99 }).indexOf("can't give you the exact total") >= 0 && A.totalSummary({ price: 59.99 }).indexOf(' in total.') === -1);
check('4f price unknown: no total guessed', A.totalSummary({ shipping: 6.99 }) === "I don't have a price for this one, so I can't work out the total.");
check('4g per-unit line', A.totalSummary({ price: 59.99, shipping: 6.99, unitPrice: 1.2, unitLabel: 'per 100 grams' }).endsWith(" That's $1.20 per 100 grams."));
check('4h derived per-unit: $12 for 500g = $2.40 per 100g', A.totalSummary({ price: 12, shipping: 0, tax: 0, unitAmount: 500, perUnit: 100, unitLabel: 'grams' }).indexOf("$2.40 per 100 grams") >= 0);
check('4i computeTotal cents exact', (() => { const c = A.computeTotal({ price: 59.99, shipping: 6.99, tax: 5.36 }); return c.totalCents === 7234 && c.unknown.length === 0; })());
check('4j computeTotal unknown lists shipping+tax', (() => { const c = A.computeTotal({ price: 10 }); return c.totalCents === null && c.unknown.join(',') === 'shipping,tax'; })());

// ---- 5. reorder wrapper ----
check('5a reorder unavailable when BAIN_REORDER absent', A.reorderAvailable() === false && A.reorderLine('coffee') === A.REORDER_UNAVAILABLE);
check('5b reorderCommand null when absent', A.reorderCommand('reorder my coffee') === null);
check('5c reorderCandidates empty when absent', JSON.stringify(A.reorderCandidates()) === '[]');
check('5d pastPurchaseLine exact example', A.pastPurchaseLine({ title: 'coffee', price: 12.99, store: 'Walmart' }) === 'Your usual coffee — the same one as last time, $12.99 at Walmart. Want me to get it again?');
check('5e pastPurchaseLine no price/store', A.pastPurchaseLine({ title: 'coffee' }) === 'Your usual coffee — the same one as last time. Want me to get it again?');
check('5f pastPurchaseLine price not listed, never guessed', A.pastPurchaseLine({ title: 'tea', store: 'Target' }).indexOf('$') === -1);

// Now load the real reorder module with stubs and test the wrapper delegates
const STR = { priceUnknown: 'Price unknown', reorderAsk: 'Last time you bought {name}, {price} at {store}. Shall I find it again?', reorderTimes: 'bought {n} times', reorderWhich: 'Which {what} — {items}?', reorderItem: 'item', reorderList: 'You bought before: {items}.', reorderNone: "You haven't bought anything before.", reorderNoMatch: "I don't see a {what} in what you've bought before. Want me to search for one?", reorderStopped: "No problem, I won't reorder the {name}.", reorderSearching: 'Looking for the {name} again.', reorderGone: "I couldn't find the {name} at {store} just now.", reorderNoCheck: "I couldn't check the {name} just now.", reorderFound: 'Found the {name} at {store} again.', reorderWhichUnclear: "I'm not sure which one you meant. Could you say the name again?" };
function tt(k, v) { var s = STR[k] != null ? STR[k] : k; return String(s).replace(/\{(\w+)\}/g, function (_, n) { return v && v[n] != null ? v[n] : ''; }); }
globalThis.BAIN_I18N = { speech: () => 'en-US', t: tt, lang: 'en' };
globalThis.BAIN_APP = { t: tt, shortName: (p) => String(p.title || '').slice(0, 60), sayNative: () => {}, announce: () => {}, status: () => {}, render: () => {} };
let records = [{ title: 'Colombian ground coffee', name: 'Colombian ground coffee', price: 12.99, currency: 'USD', store: 'Walmart', url: 'https://example.com/coffee', last: 1000, count: 2 }];
globalThis.BAIN_HIST = { all: () => records.slice(), money: (p, cur) => '$' + Number(p).toFixed(2), reorder: (i) => Promise.resolve({ entry: records[i], index: i, checked: true, change: 'same' }) };
globalThis.BAIN_CONVO = { speak: () => {}, ask: (q, cb) => { cb('no'); } };
const reorderSrc = fs.readFileSync(path.join(dir, '..', 'site', 'reorder.js'), 'utf8');
eval(reorderSrc);
check('5g reorder available when BAIN_REORDER present', A.reorderAvailable() === true);
let rl = A.reorderLine('coffee');
check('5h reorderLine delegates to BAIN_REORDER', rl === 'Last time you bought Colombian ground coffee, $12.99 at Walmart. Shall I find it again?', rl);
check('5i reorderLine no match says so', A.reorderLine('toothpaste').indexOf("don't see a toothpaste") >= 0, A.reorderLine('toothpaste'));
check('5j reorderCandidates delegates', A.reorderCandidates().length === 1 && A.reorderCandidates()[0].title === 'Colombian ground coffee');
check('5k reorderCommand delegates (no history match path)', A.reorderCommand('reorder my toothpaste') === 'none');
delete globalThis.BAIN_REORDER;
check('5l wrapper falls back again after removal', A.reorderAvailable() === false);

// ---- 6. visual translation on demand ----
let look1 = A.describeLook('A navy blue striped cotton shirt with a relaxed fit. It pairs with jeans.');
check('6a full look', look1 === "It's navy blue, striped, cotton, with a relaxed fit. It pairs with jeans.", look1);
let look2 = A.describeLook({ looks: 'Melange gray wool coat, oversized. It goes well with black boots.' });
check('6b coat look', look2 === "It's melange gray, wool, with an oversized fit. It goes well with black boots.", look2);
let look3 = A.describeLook('A red shirt.');
check('6c only what is stated: colour only', look3 === "It's red.", look3);
check('6d no material/fit guessed', look3.indexOf('cotton') === -1 && look3.indexOf('fit') === -1);
check('6e no description: honest line', A.describeLook('') === "I can't see a photo description for this one.");
check('6f no description: null product', A.describeLook(null) === "I can't see a photo description for this one.");
check('6g no description: object without looks', A.describeLook({ title: 'Shoes' }) === "I can't see a photo description for this one.");
check('6h unrecognised words read verbatim, not guessed', A.describeLook('A shimmering garment with sequins.').indexOf('The photo description says:') === 0, A.describeLook('A shimmering garment with sequins.'));
check('6i never in the main result line', A.speakProductWithReviews({ title: 'Shirt', price: 20, looks: 'Navy blue striped cotton shirt.' }, 1).indexOf('navy') === -1);

// ---- speak() routing + purity ----
delete globalThis.BAIN_CONVO;
check('speak: no BAIN_CONVO returns text', A.speak('Hello.') === 'Hello.');
let heard = [];
globalThis.BAIN_CONVO = { speak: (t) => { heard.push(t); } };
check('speak: uses BAIN_CONVO.speak', A.speak('Hi.') === 'Hi.' && heard.length === 1 && heard[0] === 'Hi.');
delete globalThis.BAIN_CONVO;
check('no localStorage / fetch / XHR in module', src.indexOf('localStorage') === -1 && src.indexOf('fetch(') === -1 && src.indexOf('XMLHttpRequest') === -1);

console.log(JSON.stringify({ total: pass + fail, passed: pass, failed: fail }));
if (fail) process.exit(1);
