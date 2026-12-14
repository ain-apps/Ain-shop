/* AIN Shop — affiliate / product-feed adapters (TEST COPY ONLY).
   Integration points ONLY, from the missed-ideas research section 4.
   Seven services: Sovrn Commerce, Datafeedr, SerpApi (Google
   Shopping), ShopSavvy Data API, BuyWhere, datawebot, Zyte API.

   Every adapter is OFF and stays off:
     enabled: false, apiKey: null, and call() REFUSES with
     {error: 'disabled', needs: '...'} because no account and no key
     exists. NOTHING here makes a network call — there is no fetch,
     no XMLHttpRequest, no key stored anywhere. buildRequest() only
     builds the request object that WOULD be sent (method + URL +
     params/body), with the key left as null, so the wiring can be
     reviewed without ever talking to a vendor.

   Endpoints: the research report itself lists no endpoint URLs, so
   each endpoint below comes from the vendor's own public docs
   (see each adapter's `docs` field). Two are flagged to confirm at
   sign-up: Sovrn's legacy Product Affiliate API (its exact path is
   issued with the Monetizer 101 keys) and BuyWhere's search path
   (as used by its official SDK). Re-check every endpoint and every
   price on the vendor's page before paying for anything.

   normalise() is a pure function: one record in that adapter's
   documented sample shape -> one app product
   {title, price, currency, store, url, image, in_stock}. A field
   the sample does not carry stays null — it is never invented.
   In particular: SerpApi and Datafeedr results carry no stock
   state, so in_stock is null for them, not a guess.
   Each adapter carries its `sample` — the documented example input
   its normalise() was written against.

   No recommendation to buy anything is made here. What each service
   needs from the user (account, key, cost) is listed separately in
   files/affiliate-adapters-note.md. */
(function (root) {
  'use strict';

  function clean(s, max) {
    var t = String(s == null ? '' : s).replace(/\s+/g, ' ').trim();
    return max ? t.slice(0, max) : t;
  }

  // A real price is a finite number greater than zero. Same rule as
  // pricespeech.js: 0, negative, NaN or non-numeric is NOT a price.
  function parsePrice(v) {
    if (v == null || v === '') return null;
    var n;
    if (typeof v === 'number') n = v;
    else {
      var s = String(v).replace(/[^0-9.,-]/g, '').replace(/,(?=\d{3}\b)/g, '').replace(',', '.');
      if (s === '' || s === '-' || s === '.') return null;
      n = parseFloat(s);
    }
    return (isFinite(n) && n > 0) ? n : null;
  }

  function pick() {
    for (var i = 0; i < arguments.length; i++) {
      var v = arguments[i];
      if (v != null && v !== '') return v;
    }
    return null;
  }

  // Stock: true / false only when the record actually says so.
  // Anything else (missing, "unknown", a sale flag) stays null.
  function stockFrom(v) {
    if (typeof v === 'boolean') return v;
    if (typeof v === 'number') return v > 0 ? true : null;
    if (typeof v !== 'string') return null;
    var s = v.toLowerCase().replace(/[_-]/g, ' ');
    if (s === 'instock' || s === 'in stock' || s === 'available' || s === 'instore only') return true;
    if (s === 'outofstock' || s === 'out of stock' || s === 'unavailable' || s === 'sold out') return false;
    if (/^in stock/.test(s) || /available/.test(s)) return true;
    if (/out of stock|unavailable|sold out/.test(s)) return false;
    return null;
  }

  function currencyOrNull(v) {
    var c = v != null ? String(v).trim().toUpperCase() : '';
    return /^[A-Z]{3}$/.test(c) ? c : null;
  }

  function urlOrNull(v) {
    var u = v != null ? String(v).trim() : '';
    return /^https?:\/\//.test(u) ? u.slice(0, 500) : null;
  }

  function imageOrNull(v) {
    if (Array.isArray(v)) v = v.length ? v[0] : null;
    return urlOrNull(v);
  }

  // Shared finish: already-picked fields -> the app's product shape.
  // Missing stays null; nothing is invented here.
  function toProduct(o) {
    var title = clean(o.title, 160) || null;
    return {
      title: title,
      price: parsePrice(o.price),
      currency: currencyOrNull(o.currency),
      store: clean(o.store, 60) || null,
      url: urlOrNull(o.url),
      image: imageOrNull(o.image),
      in_stock: o.in_stock === true ? true : o.in_stock === false ? false : stockFrom(o.in_stock)
    };
  }

  function disabledCall(needs) {
    return function () {
      return { error: 'disabled', needs: needs };
    };
  }

  function noKeyAuth(type) {
    return { type: type, key: null, note: 'No key stored. Add the user\u2019s own key at call time, from the secure store — never in this file.' };
  }

  var ADAPTERS = [
    {
      name: 'Sovrn Commerce',
      kind: 'affiliate',
      what: 'Auto-affiliates any plain store/product link (50,000+ merchants, incl. Amazon, Nike, Walmart, Wayfair, Etsy) and can search products across merchants. This adapter builds the link-affiliation request: give it a plain product URL and it returns the request that would turn it into a tracked affiliate link.',
      endpoint: 'https://api.viglink.com/api',
      endpointNote: 'Base host is the documented Sovrn/VigLink API host (api.viglink.com, used for aliased Commerce API calls). The legacy Product Affiliate API product-search path is issued with the Monetizer 101 keys — confirm the exact path at developer.sovrn.com when the key is issued.',
      docs: 'https://developer.sovrn.com/reference/sovrn-commerce-product-affiliate-api',
      enabled: false,
      apiKey: null,
      buildRequest: function (query, opts) {
        opts = opts || {};
        var url = opts.url || query;   // a plain product/store URL to affiliate
        return {
          method: 'GET',
          url: 'https://api.viglink.com/api/ping',
          params: { key: null, url: url || null },
          headers: {},
          auth: noKeyAuth('query param: key'),
          note: 'Link-affiliation check. A product-keyword search uses the legacy Product Affiliate API (markets usd_en etc.) — path confirmed at sign-up.'
        };
      },
      // Documented Product Affiliate API record: product name, brand,
      // purchase URL, image, merchant name, retail price, sale price,
      // in-stock indicator. The price spoken is the sale price when
      // there is one, otherwise the retail price.
      sample: { name: 'Nike Air Zoom Pegasus 40', brand: 'Nike', retail_price: 69.99, sale_price: 49.99, currency: 'USD', merchant: 'Walmart', url: 'https://www.walmart.com/ip/123', image: 'https://example.com/img.jpg', in_stock: true },
      normalise: function (sample) {
        if (!sample || typeof sample !== 'object') return null;
        return toProduct({
          title: pick(sample.name, sample.title, sample.product_name),
          price: pick(sample.sale_price, sample.retail_price, sample.price),
          currency: sample.currency,
          store: pick(sample.merchant, sample.merchant_name, sample.store),
          url: pick(sample.url, sample.purchase_url, sample.direct_url),
          image: pick(sample.image, sample.image_url, sample.thumbnail),
          in_stock: sample.in_stock != null ? sample.in_stock : sample.availability
        });
      },
      call: disabledCall('Sovrn Commerce account + site approval by Sovrn Network Quality + site API key and Secret key (none stored).')
    },
    {
      name: 'Datafeedr',
      kind: 'feed',
      what: 'One searchable API across 30+ affiliate networks (ShareASale, Partnerize, AvantLink, Webgains, TradeTracker, Adtraction, 2Performant, Admitad and more) — ~1 billion products, no per-network feed parsing. Needs the user\u2019s affiliate IDs per network for commissions.',
      endpoint: 'https://api.datafeedr.com/search',
      endpointNote: 'Documented in the Datafeedr API docs: POST only, HTTPS only, JSON body with aid + akey + a query array of "field operator argument" conditions.',
      docs: 'https://datafeedr.github.io/datafeedr-api-docs/',
      enabled: false,
      apiKey: null,
      buildRequest: function (query, opts) {
        opts = opts || {};
        var q = ['name LIKE ' + String(query || '')];
        if (opts.brand) q.push('brand LIKE ' + String(opts.brand));
        if (opts.currency) q.push('currency = ' + String(opts.currency));
        if (opts.maxPrice != null) q.push('price < ' + Math.round(Number(opts.maxPrice) * 100));
        return {
          method: 'POST',
          url: 'https://api.datafeedr.com/search',
          params: null,
          headers: { 'Content-Type': 'application/json' },
          body: { aid: null, akey: null, query: q },
          auth: noKeyAuth('body fields: aid + akey'),
          note: 'Prices in Datafeedr are integer cents: price < 5000 means under $50.00.'
        };
      },
      // Documented Product fields: name, brand, price (integer
      // cents), saleprice (integer cents), currency, merchant,
      // direct_url, image, thumbnail, source, onsale. There is NO
      // stock field in the documented product record, so in_stock
      // stays null — onsale is a sale flag, not stock.
      sample: { name: 'Nike Air Zoom Pegasus 40', brand: 'Nike', price: 6999, saleprice: 4999, currency: 'USD', merchant: 'Walmart', direct_url: 'https://www.walmart.com/ip/123', image: 'https://example.com/img.jpg', onsale: 1 },
      normalise: function (sample) {
        if (!sample || typeof sample !== 'object') return null;
        var cents = pick(sample.saleprice, sample.price, sample.finalprice);
        var price = (typeof cents === 'number' && isFinite(cents)) ? cents / 100 : parsePrice(cents);
        return toProduct({
          title: pick(sample.name, sample.title),
          price: price,
          currency: sample.currency,
          store: pick(sample.merchant, sample.store),
          url: pick(sample.direct_url, sample.url),
          image: pick(sample.image, sample.thumbnail),
          in_stock: null
        });
      },
      call: disabledCall('Datafeedr account + paid API plan + ACCESS ID and ACCESS KEY + affiliate IDs for each network (none stored).')
    },
    {
      name: 'SerpApi',
      kind: 'shopping-search',
      what: 'Google Shopping as structured JSON: price, extracted_price, seller, rating, reviews, multiple_sources — one call instead of parsing a web page. Free tier for a first test.',
      endpoint: 'https://serpapi.com/search.json',
      endpointNote: 'Documented SerpApi endpoint: GET /search.json with engine=google_shopping.',
      docs: 'https://serpapi.com/google-shopping-api',
      enabled: false,
      apiKey: null,
      buildRequest: function (query, opts) {
        opts = opts || {};
        return {
          method: 'GET',
          url: 'https://serpapi.com/search.json',
          params: { engine: 'google_shopping', q: String(query || ''), api_key: null, gl: opts.country || 'us', hl: opts.hl || 'en', num: opts.limit || 10 },
          headers: {},
          auth: noKeyAuth('query param: api_key'),
          note: 'Google Shopping only. Amazon/Walmart search pages use engine=amazon / engine=walmart on the same endpoint.'
        };
      },
      // Documented Google Shopping result: title, price ("$59.99"),
      // extracted_price (59.99), source (seller), link, thumbnail,
      // rating, reviews, multiple_sources. No stock state is
      // returned, so in_stock stays null.
      sample: { title: 'Nike Air Zoom Pegasus 40', price: '$49.99', extracted_price: 49.99, source: 'Walmart', link: 'https://www.walmart.com/ip/123', thumbnail: 'https://example.com/img.jpg', rating: 4.6, reviews: 1200, multiple_sources: true },
      normalise: function (sample) {
        if (!sample || typeof sample !== 'object') return null;
        return toProduct({
          title: pick(sample.title, sample.name),
          price: pick(sample.extracted_price, sample.price),
          currency: sample.currency || null,
          store: pick(sample.source, sample.store, sample.seller),
          url: pick(sample.link, sample.url),
          image: pick(sample.thumbnail, sample.image),
          in_stock: null
        });
      },
      call: disabledCall('SerpApi account + API key (none stored).')
    },
    {
      name: 'ShopSavvy Data API',
      kind: 'feed',
      what: 'Barcode / ASIN / URL / model / MPN lookup returning the product plus current offers from tens of thousands of retailers, and price history up to 366 days. Built for the app\u2019s barcode/photo lookup and for "is this a good price?" turns. Keyword search is NOT supported — look up by identifier only.',
      endpoint: 'https://api.shopsavvy.com/v1/products/offers',
      endpointNote: 'Documented base URL https://api.shopsavvy.com/v1, key in an Authorization: Bearer header. GET /v1/products/offers?ids=<barcode, ASIN or URL>.',
      docs: 'https://shopsavvy.com/data/documentation',
      enabled: false,
      apiKey: null,
      buildRequest: function (query, opts) {
        opts = opts || {};
        return {
          method: 'GET',
          url: 'https://api.shopsavvy.com/v1/products/offers',
          params: { ids: String(opts.id || query || '') },
          headers: { Authorization: 'Bearer <key>' },
          auth: noKeyAuth('header: Authorization Bearer'),
          note: 'ids is a barcode (UPC/EAN), ASIN, product URL, model or MPN — not a keyword. Use /v1/products for the record alone, /v1/products/offers for every retailer\u2019s price.'
        };
      },
      // Documented offer: retailer, price, currency, condition,
      // availability, marketplace seller, link, last-seen time — plus
      // the product title/image from the product record. normalise()
      // takes ONE offer (with the product title/image attached).
      sample: { title: 'Nike Air Zoom Pegasus 40', image: 'https://example.com/img.jpg', retailer: 'Walmart', price: 49.99, currency: 'USD', condition: 'new', availability: 'in stock', link: 'https://www.walmart.com/ip/123', last_seen: '2026-12-03T00:00:00Z' },
      normalise: function (sample) {
        if (!sample || typeof sample !== 'object') return null;
        return toProduct({
          title: pick(sample.title, sample.name, sample.product_title),
          price: pick(sample.price, sample.offer_price),
          currency: sample.currency,
          store: pick(sample.retailer, sample.seller, sample.store, sample.merchant),
          url: pick(sample.link, sample.url),
          image: pick(sample.image, sample.thumbnail),
          in_stock: sample.availability
        });
      },
      call: disabledCall('ShopSavvy Data API account + paid plan + API key (none stored).')
    },
    {
      name: 'BuyWhere',
      kind: 'feed',
      what: 'Agent-native product catalog / price-comparison API (REST + MCP) with a free tier to prototype against before paying for a feed aggregator.',
      endpoint: 'https://api.buywhere.io/products/search',
      endpointNote: 'Base URL https://api.buywhere.io is documented in the official BuyWhere SDK; the search path follows the SDK\u2019s products.search operation — confirm the exact path in the BuyWhere API docs when the key is issued.',
      docs: 'https://pypi.org/project/buywhere/',
      enabled: false,
      apiKey: null,
      buildRequest: function (query, opts) {
        opts = opts || {};
        return {
          method: 'GET',
          url: 'https://api.buywhere.io/products/search',
          params: { q: String(query || ''), country: opts.country || 'us', limit: opts.limit || 10 },
          headers: {},
          auth: noKeyAuth('header: API key'),
          note: 'Catalog covers Singapore in the SDK examples; confirm US coverage for AIN\u2019s queries before relying on it.'
        };
      },
      // SDK record: title, price.amount, price.currency, plus
      // merchant/store, url/link and image. Field names for store
      // and link follow the SDK\u2019s product shape; missing stays null.
      sample: { title: 'Nike Air Zoom Pegasus 40', price: { amount: 49.99, currency: 'USD' }, merchant: 'Walmart', url: 'https://www.walmart.com/ip/123', image: 'https://example.com/img.jpg', in_stock: true },
      normalise: function (sample) {
        if (!sample || typeof sample !== 'object') return null;
        var pr = sample.price;
        var amount = (pr && typeof pr === 'object') ? pr.amount : pr;
        var cur = (pr && typeof pr === 'object') ? pr.currency : sample.currency;
        return toProduct({
          title: pick(sample.title, sample.name),
          price: amount,
          currency: cur,
          store: pick(sample.merchant, sample.store, sample.seller),
          url: pick(sample.url, sample.link),
          image: pick(sample.image, sample.thumbnail),
          in_stock: sample.in_stock != null ? sample.in_stock : sample.availability
        });
      },
      call: disabledCall('BuyWhere account + API key (none stored).')
    },
    {
      name: 'datawebot',
      kind: 'shopping-search',
      what: 'MCP + REST product search across online shops: keyword search, one product with every seller\u2019s price, and extraction Jobs on store pages. 200 free credits to try it.',
      endpoint: 'https://api.datawebot.com/v1/requests',
      endpointNote: 'Documented in the datawebot API reference: base URL https://api.datawebot.com, key (dwb_…) as Authorization: Bearer. POST /v1/requests asks by intent (capability search / product / endpoint).',
      docs: 'https://www.datawebot.com/docs/api/reference',
      enabled: false,
      apiKey: null,
      buildRequest: function (query, opts) {
        opts = opts || {};
        var body = { capability: 'search', query: String(query || ''), limit: opts.limit || 10 };
        if (opts.site) body.site = String(opts.site);
        if (opts.country) body.country = String(opts.country);
        return {
          method: 'POST',
          url: 'https://api.datawebot.com/v1/requests',
          params: null,
          headers: { 'Content-Type': 'application/json', Authorization: 'Bearer <key>' },
          body: body,
          auth: noKeyAuth('header: Authorization Bearer (dwb_ key)'),
          note: 'A search costs 5 credits on one shop, 25 across shops; a product read costs 1. If it answers status working, poll GET /v1/requests/{id}.'
        };
      },
      // datawebot answers "in common product fields": title, price,
      // currency, availability, seller, link, image.
      sample: { title: 'Nike Air Zoom Pegasus 40', price: 49.99, currency: 'USD', seller: 'Walmart', url: 'https://www.walmart.com/ip/123', image: 'https://example.com/img.jpg', availability: 'in stock' },
      normalise: function (sample) {
        if (!sample || typeof sample !== 'object') return null;
        return toProduct({
          title: pick(sample.title, sample.name),
          price: pick(sample.price, sample.offer_price),
          currency: sample.currency,
          store: pick(sample.seller, sample.store, sample.merchant),
          url: pick(sample.url, sample.link),
          image: pick(sample.image, sample.thumbnail),
          in_stock: sample.availability
        });
      },
      call: disabledCall('datawebot account (sign in by email) + API key (dwb_…) (none stored).')
    },
    {
      name: 'Zyte API',
      kind: 'extraction',
      what: 'Structured product fields from ANY store URL, with no per-site parser — the fallback extractor for long-tail store pages the app\u2019s own parser cannot read, so the spoken price is not a guess.',
      endpoint: 'https://api.zyte.com/v1/extract',
      endpointNote: 'Documented Zyte API endpoint: POST /v1/extract with a URL and the product flag; HTTP Basic auth with the API key as the username.',
      docs: 'https://docs.zyte.com/zyte-api/',
      enabled: false,
      apiKey: null,
      buildRequest: function (query, opts) {
        opts = opts || {};
        return {
          method: 'POST',
          url: 'https://api.zyte.com/v1/extract',
          params: null,
          headers: { 'Content-Type': 'application/json', Authorization: 'Basic <api-key-as-username>' },
          body: { url: String(opts.url || query || ''), product: true },
          auth: noKeyAuth('header: HTTP Basic, API key as username'),
          note: 'Give it a product-page URL, not a keyword. Use only when the app\u2019s own parser fails on that page.'
        };
      },
      // Zyte returns AI-extracted product fields: name, price,
      // currency, availability (InStock / OutOfStock), images, url —
      // nested under `product`, or flat in older shapes. Both are accepted.
      sample: { product: { name: 'Nike Air Zoom Pegasus 40', price: 49.99, currency: 'USD', availability: 'InStock', images: ['https://example.com/img.jpg'], url: 'https://www.walmart.com/ip/123' } },
      normalise: function (sample) {
        if (!sample || typeof sample !== 'object') return null;
        var p = (sample.product && typeof sample.product === 'object') ? sample.product : sample;
        return toProduct({
          title: pick(p.name, p.title),
          price: pick(p.price, p.currentPrice),
          currency: p.currency,
          store: pick(p.store, p.merchant, sample.store),
          url: pick(p.url, sample.url),
          image: pick(p.images, p.image),
          in_stock: p.availability
        });
      },
      call: disabledCall('Zyte account + API key (none stored).')
    }
  ];

  function get(name) {
    var want = String(name || '').toLowerCase();
    for (var i = 0; i < ADAPTERS.length; i++) {
      if (ADAPTERS[i].name.toLowerCase() === want) return ADAPTERS[i];
    }
    return null;
  }

  function list() {
    return ADAPTERS.map(function (a) {
      return { name: a.name, kind: a.kind, endpoint: a.endpoint, enabled: a.enabled, apiKey: a.apiKey };
    });
  }

  // Audit: proves from the live objects that nothing is enabled and
  // no key is stored anywhere. Returns counts, not values.
  function audit() {
    var keys = 0, on = 0;
    ADAPTERS.forEach(function (a) {
      if (a.enabled) on++;
      if (a.apiKey != null && a.apiKey !== '') keys++;
    });
    return { adapters: ADAPTERS.length, enabled: on, keysStored: keys, allDisabled: on === 0 && keys === 0 };
  }

  root.BAIN_FEEDADAPTERS = {
    adapters: ADAPTERS,
    get: get,
    list: list,
    audit: audit,
    parsePrice: parsePrice,
    stockFrom: stockFrom
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = root.BAIN_FEEDADAPTERS;
})(typeof window !== 'undefined' ? window : globalThis);
