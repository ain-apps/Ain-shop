# Pulling the Electronic Express product feed from CJ

Status: **not pulled yet.** The feed reader is built (site/feedreader.js,
endpoint POST /api/shop/feed-search in the test copy) and can consume the
feed the moment it is downloaded. Nothing below was done by Muse — it
needs a signed-in CJ session, which only the user (or a browser task
with his sign-in) can do. Do NOT sign up for anything new; this uses
the CJ account he already has.

## What the feed is

- Advertiser: **Electronic Express** — CJ advertiser ID **7227611**
- Publisher: AIN Shop — CJ company ID (CID) **8111386**
- Status in CJ: Active partner since 28-Oct-2026, 2% commission
- API: CJ Product Feed API (GraphQL), endpoint `https://ads.api.cj.com/query`
  (verified from the CJ Developer Portal, https://developers.cj.com/graphql/reference/Product Feed)

## Exactly what is needed (2 things)

1. **A CJ Personal Access Token** — created inside CJ, by the user:
   - Sign in to CJ as ainshop.accessible@gmail.com (Superuser).
   - Go to the CJ Developer Portal (developers.cj.com) → Personal Access Tokens → create one.
   - It is a Bearer token, sent as `Authorization: Bearer <token>`. It is a
     secret: it is used once to pull the feed and never stored in the app,
     never in GitHub, never in a file.
2. **The feed's adId** — the product-feed ID for Electronic Express:
   - Run the `productFeeds` query (already saved in site/feedreader.js as
     `CJ_PRODUCT_FEEDS_QUERY`) with `companyId: 8111386`.
   - It returns one row per feed (adId, advertiserId, advertiserName,
     feedName, productCount, lastUpdated). Take the adId whose
     advertiserId is 7227611.

## The pull itself

- Run the `shoppingProducts` query (saved in site/feedreader.js as
  `CJ_SHOPPING_PRODUCTS_QUERY`) with `companyId: 8111386`,
  `adIds: [<the adId>]`, `limit: 10000`, paging with `offset` until
  `count` is covered. Each product has id, title, description, price /
  salePrice (amount + currency), link, imageLink, availability,
  advertiserId, advertiserName, category.
- Save the result as a JSON file. Then either:
  - (a) hand the file to the app: POST /api/shop/feed-search with
    `{ query, store: "Electronic Express", items: [...] }`, or
  - (b) host the file at a public URL and call the endpoint with
    `{ query, store: "Electronic Express", feedUrl: "<url>" }`.
- The reader normalises it to the app's product shape and every result
  passes the same relevant() check as whole-web search before it is spoken.

## What is NOT needed

- No new CJ sign-up, no account change, no payment details change.
- No CJ API key in the app: the token is used once, by hand, to download
  the feed. If CJ later offers a standing feed URL, that URL can be
  called directly with no token at all.
