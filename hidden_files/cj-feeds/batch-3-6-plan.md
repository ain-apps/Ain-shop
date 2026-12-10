# CJ feed batches 3–6 — plan (from the 318-feed partnered map, file -14- in sess-3384155599)

Batch 1 (13,731) and Batch 2 (138,666 US) are done. The Batch 2 pull covered the six main
categories (electronics, home, clothing, beauty, toys, sports). What remains unpulled and
ELIGIBLE (US, not giant, not mirrored, not test, not pending-offer): ~324,000 products.

## Batch 3 — 149,006 products, 3 feeds
- Rainbow Shops, adId 14040981, 57,095
- GAMIVO INT, adId 15857927, "All products USD", 47,552
- Dream Pairs US, adId 15454440, "Dream Pairs Product Feed for US", 44,359

## Batch 4 — 103,195 products, 3 feeds
- eCosmetics.com, adId 14096339, 41,984
- Herbspro.com, adId 13784153, 32,800
- Abracadabra NYC, adId 17278691, 28,411

## Batch 5 — 60,967 products, 5 feeds
- Trinity Road Websites, adId 13680647, "Catholic Company Product Feed", 20,420
- Trinity Road Websites, adId 15345893, "Feedonomics product feed", 18,554
- GreaterGood, adId 15247349, "Charity USA", 12,160
- Yarnspirations, adId 15885949, "Feedonomics: US", 4,918
- Nilight Led Light, adId 17271032, 4,915

## Batch 6 — ~11,000 products, ~25 small feeds (verify country/live count first)
- GraphicAudio 14571050, 2,068; Flowers Fast 13655373, 1,639; Adrenaline 13645223, 1,449
  and 17363168, 1,448; Oedro 17047386, 1,151; Power Systems 13695453, 710;
  KSP Performance 17186874, 527; FRP Moto 17330629, 487; Botanic Choice 15706338, 432;
  Whokeys 17323412, 294 (verify country); Rexing 17183529, 183; Raw Paws 15843773, 165;
  CityPASS 13716051, 149; Magic Story 17360475, 89; GroundLuxe 17170356, 54;
  Racemeofficial 17179585, 36; Heivy 15532644, 14 (verify); Corel 13411245, 4;
  Roxio USD 13440713, 9; Pinnacle 13425646, 4; Wondershare 15045776, 2;
  NordVPN US 13999888, 3; ABBYY USA USD 15049371, 8; O&O EN 17094923, 6.
- Yarnspirations.com 13759646, 2,712 in map but Batch 1 check said 0 — pull verifies live count.

## HELD — needs the user's say-so (do NOT pull)
- TikTok Shop US, adId 17099898, 138,743 (US marketplace, giant-scale — not in his giant list, but same size class)
- Lighting New York, adId 17013501, 300,278 (giant-scale)
- DHGate all feeds (934,011 mirrored + 10k-capped + category feeds); PandaHall all 7 (225,472 each, mirrored);
  Luxury Closet all 14 (63–73k each, mirrored catalog); TicketNetwork 13378336, 183,867 (travel tickets, not products)

## EXCLUDED — never pull
- All non-US regional feeds (Creality regional, Torras UK/CA/SG/DE, Ugreen UK/EU/FR/DE, Zepter Europe,
  Gabiona, YUPLAY UK/EU/CAD, Vevor FR/DE/EU/IT/ES/NL/PL, Sports Events 365 EUR, MOVA CA, HOROW CA,
  X-Sense DE/FR/EU, SwitchBot GB, UNice GBP/EUR, RSE FR/UK/AU, Corel non-USD, ABBYY non-US,
  Yarnspirations CA, Canada/Budget/Best Vet Care, DUOTTS EU feeds, Air Serbia, Bilet BG, Abelssoft)
- Zero-product feeds (90 in map), test feeds (WellBefore test 17369561, BIOptimizers test 15417194,
  FUFU&GAGA hidden 17387163), PatchMD (pending offer — DO NOT touch), GearUP (pending offer)

## Pull method for batches 3–6 (needs a browser task — CJ token lives in the browser only)
- Streaming subscription query, one call per feed, whole feed, no paging (verified in Batch 2:
  up to 20,127 products in ~10 s):
  POST https://ads.api.cj.com/query, Authorization: Bearer <token>
  {"query":"subscription { shoppingProductCatalog(companyId: 8111386, adId: <adId>) { id adId title description price { amount currency } salePrice { amount currency } link imageLink availability advertiserId advertiserName productType googleProductCategory { id name } } }"}
- Verify each feed by line count (last product line minus 2) and totalCount.
- Paging caps at 10,000 (limit+offset); feeds over 10,000 can ONLY be completed by streaming.
- After Batch 6 there are NO eligible feeds left — batches 7–10 have nothing to pull.
  Anything further needs the user's decision on the HELD list above.

## Memory note
- The Batch 2 loader is measuring worker heap with all Batch 2 wired in. Batches 3–6 add
  ~324k more products. If Batch 2 alone strains the 128MB isolate limit, batches 3+ cannot
  all be wired eagerly — lazy/category loading would be needed first. Check the Batch 2
  heap result before wiring 3–6.
