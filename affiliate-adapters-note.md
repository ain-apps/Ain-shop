# Affiliate / feed adapters — what each service needs before it can be used

AIN Shop, test copy only. Written 2026-12-03.

**Nothing here is signed up, no key exists, and every adapter is OFF.**
The code for all seven lives in
`ain-shop-v30-fixed-test/site/feedadapters.js` (`window.BAIN_FEEDADAPTERS`).
Each adapter's `call()` refuses until an account and a key exist, and no
key is stored anywhere. Nothing is bought or recommended here — this is
only the list of what you would need to give, per service, if you decide
later. **All prices are vendor claims from the research report (checked
on the vendors' own pages 25 Oct 2026) or from vendor docs checked
2026-12-03 — re-check the vendor's pricing page before paying anything.**

## 1. Sovrn Commerce (auto-affiliate any link, 50,000+ merchants)

- **Account / sign-up:** a Sovrn Commerce publisher account, then your
  site must be approved by Sovrn's Network Quality team.
- **API key:** a site API key + a Secret key, both from the Settings page
  of the Sovrn Commerce account. The product-search API (Product
  Affiliate API, legacy) uses *different* keys from the "Monetizer 101"
  product — you have to ask Sovrn for those.
- **Cost:** no joining fee stated in the research. Sovrn takes a cut of
  the commission — widely reported as ~25% to the platform, but that
  figure is **not confirmed on Sovrn's own payments page**; verify it in
  the publisher agreement before forecasting any income.

## 2. Datafeedr (one product-search API across 30+ networks)

- **Account / sign-up:** a Datafeedr account with a paid API plan.
- **API key:** an ACCESS ID and an ACCESS KEY (both go in every request).
  For commissions you also need your own affiliate IDs for each network
  (CJ, Rakuten, Impact, Awin and the rest) and approval from each merchant
  — without those, links work but earn nothing.
- **Cost:** the research report says "paid API plan" and gives no price.
  A secondary review (Vetteroo, 31 Oct 2026) lists Starter at $49/month
  for 10,000 searches — **vendor-claim, re-check at datafeedr.com/pricing
  before paying**.

## 3. SerpApi — Google Shopping (structured prices, seller, rating)

- **Account / sign-up:** a SerpApi account (free tier needs no card, per
  the vendor).
- **API key:** one SerpApi API key.
- **Cost:** free 250 searches/month; Starter $25/month for 1,000 searches
  (vendor claim, re-check on serpapi.com/pricing).

## 4. ShopSavvy Data API (barcode / ASIN → every retailer's price + price history)

- **Account / sign-up:** a ShopSavvy Data API account at shopsavvy.com/data.
- **API key:** one API key, sent as an `Authorization: Bearer` header.
- **Cost:** Starter $49/month, with a 14-day trial (vendor claim,
  re-check). Its MCP server is also listed as free without a key at
  10 calls/minute — vendor claim, not tested.

## 5. BuyWhere (product catalog / price comparison API)

- **Account / sign-up:** a BuyWhere account.
- **API key:** one BuyWhere API key.
- **Cost:** free 1,000 calls/month (no card); Starter $9 for 50,000 calls
  (vendor claim, re-check). Note: the vendor's examples cover Singapore —
  confirm it covers US stores for AIN Shop's searches before relying on it.

## 6. datawebot (product search across shops + store-page extraction)

- **Account / sign-up:** a datawebot account — sign in by email, then
  create a key on the dashboard.
- **API key:** one API key (starts with `dwb_`), sent as an
  `Authorization: Bearer` header. Never put it in a URL.
- **Cost:** 200 free credits to start; a search costs 5 credits on one
  shop or 25 across shops, a product read costs 1 credit; credit packs
  from $10, credits last 6 months (vendor claim, re-check).

## 7. Zyte API (structured product fields from any store URL)

- **Account / sign-up:** a Zyte account.
- **API key:** one Zyte API key (used as the username in HTTP Basic auth).
- **Cost:** $5 of free credit for 30 days, then pay-as-you-go from $0.06
  per 1,000 successful responses (rate depends on the site and on whether
  a browser renders the page); monthly commitments of $100/$200/$500 are
  listed at lower rates (vendor claim, re-check).

## Skimlinks — DO NOT re-apply

Skimlinks (48,500+ merchants, same auto-affiliate idea as Sovrn) was
**declined on 2026-12-02**. Do not apply again. It is listed here only so
nobody chases it a second time. Its reported ~25% platform share is
likewise unconfirmed.

## If you want one switched on later

1. You sign up yourself (nothing here signs up for you).
2. You hand over the key through the secure route — never pasted into
   chat or a file — and the person wiring it in sets `enabled` and the
   key in the Worker, not in the test copy.
3. Start with a free tier where one exists (SerpApi, BuyWhere, datawebot,
   Zyte) and test it on real searches before paying for a monthly plan.
