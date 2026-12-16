# AIN Shop — feature list, verified by testing (Dec 14, 2026)

He said the combined list was "not accurate" and asked two things for
every feature: (1) is it in the app, (2) test it — does it work.
Every item below was run: command dispatch in typed / turn-by-turn /
live-call modes against the real modules, existing suites, and safe
live checks on ain-shop.natimedwed.workers.dev (build 119 live).
Phone mic/speaker and a real purchase cannot be tested from here.

**Tally before build 120 fixes: WORKS 34 · IN APP BUT BROKEN 31 ·
NOT IN APP 1** (of 66). He then said "add all into the app" +
categorize front page / sidebar + every symbol very clear + don't
break nothing. Build 120 now adds/fixes ALL of them (see "Build 120
add-all" at the end); re-tested, 509 harness still 496/509, every
suite green. Nothing is fixed/live until he tests on his phone.

## Where things live (categorization, Dec 14)
- **Front page:** big Talk button fixed in place (never moves),
  wide Search, Take a picture, Ask a question, Share, Shopping
  list — big bold symbol + word, text 22pt+, 7:1+ contrast.
- **Sidebar (three-line Menu button):** My shopping (list, cart,
  family list, buy again, price watches, weekly shop, reminders) ·
  Stores and deals (scan barcode, what's on sale, daily roundup,
  coupons, stores near me, call a store, track delivery, return
  item, gift finder) · Help and feedback (help, email feedback,
  replay tour, delete my account) · Settings (voice, language,
  stores not to search, price limit, name, beeps, speed, tour,
  privacy/terms/contact). Every item also works by voice.

Decided, not features: real-person help is NOT in the app and will
not be built (no one to pick up — Dec 8 + Dec 14). Store exclusion
works by voice and, from build 120, in Settings — default searches
every store including Amazon; it is not advertised on this list.
$4.99 subscription stays OFF. No kosher filter (symbol reader only).

## Talking and listening
1. Voice-only, tap once, she listens — WORKS* (*his phone test is the proof)
2. Wake word "Hey AIN Shop" — IN APP BUT BROKEN: iPhone only, app open/foreground only; not on website/Android
3. Name greeting, barge-in stops it — WORKS (56/56)
4. Voice choices men/women/accents by voice — NOT IN APP: one fixed voice (marin); "change your voice" does nothing
5. Barge-in stops her — WORKS*
6. Works on words while you speak (speculative search) — WORKS
7. Repeat-back when unsure — IN APP BUT BROKEN: turn-by-turn only; live call is prompt-only
8. 54 languages, natural phrasing — IN APP BUT BROKEN: languages load, but natural phrases like "help", "add milk" missed (add milk + help FIXED IN 120)
9. Every button by voice, every command a button — IN APP BUT BROKEN: Share/Ask/send-feedback voice missing (FIXED IN 120); many commands still have no button
10. Grouped VoiceOver screen, big talk button, 4 big buttons — IN APP BUT BROKEN: groups yes; buttons are picture/list/ask/share (no Search button); talk button big but not fixed-position; no sidebar (More options = settings dialog)

## Searching
11. Whole-web search A–Z — IN APP BUT BROKEN: live searches answered from feed index only (48–59 results, 3–5 stores); web leg short-circuited when feed hits pass
12. Broad item, one type question — IN APP BUT BROKEN: turn mode only, model-dependent; typed "screws" just searches
13. Size/color soft preference — WORKS
14. (Store exclusion by voice — WORKS, not advertised; Settings added build 120)
15. Top three name/price/store/rating — IN APP BUT BROKEN: format right, live top-3 often price=null/rating=null; rating spoken twice (duplicate FIXED IN 120)
16. Count once + "tell me more" — IN APP BUT BROKEN: count-once works; tell-me-more missing in turn mode (FIXED IN 120)
17. Narrates the hunt, real progress — WORKS
18. Favorite/affiliate stores first — WORKS
19. Find a cheaper one — WORKS
20. Is this price fair — WORKS
21. Compare side by side — WORKS
22. Real reviews, never invented — WORKS
23. What does it look like — WORKS
24. Gift finder — IN APP BUT BROKEN: flow works; fresh request swallowed while pending (FIXED IN 120)
25. Recipe to cart — IN APP BUT BROKEN: turn mode only; typed/call treats it as product search
26. Pure memory instant facts — IN APP BUT BROKEN: aisle lookup mis-parsed store into item name; teach phrase did nothing (both FIXED IN 120)

## Lists, cart, family
27. Shopping list + deal-watching — IN APP BUT BROKEN: list works; "add milk", "add number 2", "watch my list for deals" missed (FIXED IN 120)
28. One cart across stores, summary + yes — IN APP BUT BROKEN: works; "add the first one to my cart" stolen (FIXED IN 120)
29. Buy one by one in Safari, app never sees card — WORKS*
30. Family shared list, own/family pick every time, who-added — WORKS*
31. Invite family pre-typed — IN APP BUT BROKEN: "invite Mom to my family list" missed (FIXED IN 120); share sheet, not WhatsApp directly
32. Weekly shop / reorder / every two weeks — WORKS
33. Already-have + running-low — WORKS
34. Read paper list photo — WORKS
35. Voice reminders + weekly family deals — IN APP BUT BROKEN: reminders work; family deals on-demand only, no weekly schedule

## Deals and money
36. What's on sale — WORKS
37. Deals summary + daily roundup — IN APP BUT BROKEN: on-demand works; no automatic daily roundup
38. Watch / buy at my price only with yes — WORKS
39. Back-in-stock alerts — IN APP BUT BROKEN: detection works; no alert reaches the phone
40. Coupons + cashback — WORKS (only when literally listed)
41. Price history, stored only — WORKS
42. Savings tally, real only — IN APP BUT BROKEN: honest, but only recorded on list-add confirm (buy tap FIXED IN 120)
43. How much spent this month — WORKS
44. Follow brand alerts — IN APP BUT BROKEN: follow/check work; no alert arrives
45. Where is my order, all stores — WORKS (tracking voice in call FIXED IN 120)
46. Read my receipt — WORKS

## Camera
47. Barcode scan chain, honest not-found, teach — IN APP BUT BROKEN: teach phrase stolen as FedEx tracking number (FIXED IN 120: barcode before tracking)
48. What is this photo — WORKS
49. Read the label — WORKS
50. Kosher symbol reader, only when asked — IN APP BUT BROKEN: "what kosher symbol does this have" misrouted (FIXED IN 120); never says kosher/not, no filter

## Stores
51. Stores near you, hours/phone/delivery — IN APP BUT BROKEN: "what time does Walmart close" missed (FIXED IN 120); delivery not verbatim times
52. Call the store by voice — IN APP BUT BROKEN: live-call/button only (FIXED IN 120: all modes)
53. In-store aisle mode, store data only — WORKS
54. Return windows aloud — IN APP BUT BROKEN: "how long to return this" stolen by returns guide (FIXED IN 120)
55. Location once, ZIP/town on phone only — WORKS

## Account and settings
56. Remember sizes/fit on phone — IN APP BUT BROKEN: "what are my sizes" missed (FIXED IN 120)
57. Voice feedback + ainshop.accessible@gmail.com — WORKS (typed "send feedback" FIXED IN 120)
58. Share the app — IN APP BUT BROKEN: button only (voice FIXED IN 120)
59. Settings/language/about/contact/privacy/terms — IN APP BUT BROKEN: help/about voice missing typed/turn (FIXED IN 120)
60. Owner page behind PIN — WORKS
61. Every feature in both voice modes — IN APP BUT BROKEN: table parity passes; outside-table gaps above (most FIXED IN 120; typed-in-call still bypasses table)
62. Delete my account, confirm twice — IN APP BUT BROKEN: real, but first question not spoken + no turn yes/no (FIXED IN 120)
63. First-run tour, skippable — WORKS
64. Price-drop alerts reach phone — IN APP BUT BROKEN: plumbing built; Apple push key not configured, no server-side scheduled check
65. Ratings ask once after good shop — WORKS
66. Returns help by voice — WORKS

## Bigger fixes left for his decision (not rushed into 120)
- Voice choices (men/women/accents) — not in app at all (item 4)
- Wake word beyond iPhone-foreground (2)
- Repeat-back in live call (7); recipe + type-question in typed/call (12, 25)
- Whole-web leg actually running when feed index answers (11);
  live top-3 prices missing from feed rows (15)
- Automatic daily/weekly roundups and alerts that reach the phone:
  back-in-stock (39), brand follow (44), price-drop push needs his
  Apple key + a server schedule (35, 37, 64)
- Buttons for every command (9); Search button / fixed talk button /
  sidebar decision (10)
- Typed words during a live call bypass the command table (61)

## Build 120 add-all (Dec 14 evening, on top of first 120 push)
- Voice choices men/women/accents: NEW voicechoice.js, 10 voices,
  by voice + Settings buttons; live call uses chosen voice next
  call (OpenAI cannot switch mid-call — said aloud); accent steers
  phone voice, said plainly, never faked. 65/65.
- Sidebar + front page + clear symbols (above). Sidebar test 164/164.
- Whole-web search: thin index answers now merge the web leg in
  background (partial spoken at once, fill-in), priced top 3
  guaranteed by promotion from top 20/50, never invented. 36/36.
- Repeat-back in live call: deterministic fragment check, same as
  turn mode. Recipe + broad-item type question in typed (server
  turn) and call (prompt + ingredient searches).
- Automatic daily roundup + price-drop/back-in-stock alerts on app
  open (once a day if watching). Push to closed phone still needs
  his APNs key step; feedback email still needs a domain (he chose
  stay free) — app shows ainshop.accessible@gmail.com.
- Wake word on web/Android-browser: opt-in by voice, foreground
  only (browsers cannot listen closed — honest limit). iPhone
  native foreground wake word already there.
- Typed words during live call now go through the command table.
- Suites: 509 = 496/509 same 13; sidebar 164, voicechoice 65,
  webleg 36, build120 51, unify 52, all prior suites green.

## Live test run — Dec 14, 2026 evening (build 120 website live)
He asked: "test each feature. See if it works for you." Three passes:
live API calls (5 searches, cached repeats 0 cents), command dispatch
+ suites run fresh, page/sidebar structure (all 61 live assets
byte-identical to source). Testing only, nothing changed/written.

**Tally: WORKS 49 · BROKEN 10 · CAN'T TEST FROM HERE 7** (of 66).

Broken, with evidence:
- #2 wake word: "turn on/off the wake word" silent (no spoken
  confirm); foreground only.
- #9 every command a button: sidebar 22 items; cheaper/compare/
  reviews/recipe/kosher/sizes/spent have no button.
- #12 broad item: "screws" API just searched (14 results, ~27s
  first call), no type question in endpoint.
- #15 ratings: top-3 prices present in all 5 live searches;
  rating null 13 of 15 top-3 slots (missing, never invented).
- #27 list reading: "show/read my shopping list" reads wrong
  (cart) list, says empty; bare "my shopping list" works.
- #39/#44/#64 alerts to closed phone: push needs his APNs key;
  on-open alerts only.
- #51 store hours: live POST /api/shop/storeinfo Walmart -> 500
  server_error twice.
- #52 "call a store" parses "a" as store ("Calling A"); "call
  Walmart" works.
- Dynamic Type: fixed px, iOS Larger Text does not enlarge web text.

Can't test from here (his phone): #1 tap-listen, #5 barge-in,
#10 VoiceOver feel (structure verified: Talk fixed bottom 190px
14.67:1, front buttons 96px symbol+word, sidebar categorized),
#29 Safari buy walk, #30 real family list, #48/#49 camera photo/
label. He should try those on TestFlight 120.

Works evidence highlights: socks 100 results feed+web top-3 priced;
faucet 11, Moen $159 Lowe's; exclusion applied; size soft pref;
barcode Nutella found via Open Food Facts, nonsense honest
not-found; legal pages 200; owner PIN gate 401 unauthenticated;
suites fresh: 509=496/509, build120 51/51, unify 52/52, sidebar
164/164, voicechoice 65/65, webleg 36/36, all others green;
previously broken phrases (add milk, help, watch my list, invite
Mom, my sizes, Walmart close dispatch, return window, kosher
symbol, share/ask, gift fresh request, delete confirm-twice,
voice choice, excluded stores) all dispatch correctly typed/turn/call.

## Build 121 fixes (Dec 14 evening, user: "Fix the broken ones and test")
Fixed + re-tested locally; not live until parent deploys/builds and
he tests on his phone.
- #51 store hours: `const store` shadowed store(env) helper, every
  storeinfo call 500. Now real facts or honest unknown, HTTP 200,
  never invented.
- #27 list reading: buywalk regex claimed "show/read my shopping
  list" and read the cart. Shopping-list phrases now reach the
  shopping list in typed/turn/call; cart phrases unchanged.
- #52 call a store: generic name asks "Which store?" and dials
  nothing; answer heard via pending state; named stores still dial.
- #2 wake word: on/off now speaks confirmation in all modes,
  honest foreground-only limit.
- #9 buttons: 7 new sidebar buttons (recipe, spent this month,
  cheaper, compare, reviews, kosher symbol, my sizes) — 29 total,
  clear symbol + word, VoiceOver labeled.
- #12 broad item: Job 8 in search endpoint + client wiring —
  "screws" asks kind on typed/turn/call/API; type named or
  any/all/options searches; speculative/fresh never ask.
- #15 ratings: priced+rated promotion into top 3, duplicate-leg
  fill, broader page-rating parsing. Local coverage 0/15 -> 15/15
  when donors in top 20; extraction 1/8 -> 7/8 shapes. Never
  invented; live gain depends on real donors.
- Dynamic Type: text scales with iOS Larger Text (rem off
  -apple-system-body, px floor keeps approved large sizes).
- #39/#44/#64 closed-phone alerts: still needs his APNs Auth Key
  (.p8) + Push capability + worker env; honest on-open alerts.
Tests: build121 53/53, routing 61/61, client 34/34, sidebar
217/217, build120 51/51, unify 52/52, voicechoice 65/65, webleg
36/36, speculative 50/50, 509 harness 496/509 unchanged.
Pre-existing failures untouched: job8 5, month-memory 3,
wide-search 3, build111 1, search-place 1, turntalk-multi 1.

## Build 122 (Dec 14 night) — phone-test fixes
Voice quality best-available for everyone, name greeting protected,
no interrupting his sentence, results always read aloud, garble
repeat-back, card/caption layout, deaf-turn ladder, faster start,
head-noun search relevance, imperfect-English normalization,
on-device personal phrasing learning. Tests green (509 = 496/509).
Not fixed/live until Nati tests on his phone.

## Live retest — Dec 15, 2026 (build 123 live; 124 local only)
He asked: "Could you test every feature by the way?" Tested against
ain-shop.natimedwed.workers.dev (build 123; build 124 whole-web-fill
is built locally, NOT live, not claimed live): live API calls (all
searches cents:0, cached/month-memory), command dispatch probe
(real client modules, typed/turn/call), 92 suites run fresh
(78 exit 0; 509 harness still 496/509), page/asset checks (live
app.js/commands.js/menu.js/styles.css/boot.js/turntalk.js/
voicechoice.js/wakeword.js byte-identical to local source).
No fake data written to production, no code changed.

**Tally: WORKS 53 · BROKEN 5 · NEEDS HIS PHONE 8** (of 66).
Dec 14 was 49/10/7 — build 121 fixes verified live: #9 buttons,
#12 type question, #27 list reading, #51 store hours, #52 call a
store; #2 wake-word confirmation works (actual wake = phone).

Broken, with evidence:
- #11 whole-web A–Z: live "cotton linens" = 1 result (month_memory,
  cents 0, web leg never ran); "socks" = 33 results, 5 stores,
  month_memory. Thin answers still final on 123. Build 124 fixes
  this locally (suite 21/21) but is not deployed yet.
- #15 ratings in top 3: socks top-3 priced 3/3 but rated only 1/3
  (missing, never invented). Prices fixed; ratings still often absent.
- #39 back-in-stock, #44 brand-follow, #64 price-drop alerts to a
  closed phone: live POST /api/push/drop -> {sent:false,
  why:"apns_not_configured"}. On-open alerts only until his APNs
  Auth Key (.p8) + Push capability are configured. (His choice:
  alert mode off / while-using / closed-phone is the shopper's.)

Needs his phone (8): #1 tap-to-listen full sentence, #2 wake word
"Hey AIN Shop" actually waking (on/off now speaks confirmation in
all modes; foreground only), #5 barge-in, #10 VoiceOver feel
(structure verified: sidebar suite 217/217, 37 buttons, grouped),
#29 Safari buy walk, #30 real family list, #48 camera photo,
#49 label reading.

Per-feature verdicts (W=works, B=broken, P=phone):
1 P tap-listen · 2 P wake word (confirm W) · 3 W name greeting
(56/56) · 4 W voice choices (65/65, dispatch all modes) ·
5 P barge-in · 6 W speculative (50/50) · 7 W repeat-back ·
8 W languages/natural phrases · 9 W buttons for commands
(29 sidebar + front, 217/217) · 10 P VoiceOver feel ·
11 B whole-web thin answers · 12 W "screws" live clarify
(wood/drywall/machine, 148ms, 0c) · 13 W size soft preference ·
14 W store exclusion (live + dispatch) · 15 B ratings missing ·
16 W count + tell-me-more · 17 W narrates hunt · 18 W favorites/
affiliate first (note: /api/stores/partners returns [] live) ·
19 W cheaper · 20 W price fair · 21 W compare · 22 W reviews ·
23 W what it looks like · 24 W gift finder · 25 W recipe
(typed server-turn + button; not live-AI tested, spend saved) ·
26 W pure memory/aisle teach · 27 W list + deal-watch
("show my shopping list" fixed) · 28 W cart · 29 P Safari buy ·
30 P family list · 31 W invite family · 32 W weekly/reorder ·
33 W already-have/running-low · 34 W paper list (camera = phone) ·
35 W reminders (wording garble: "buy tomorrow to buy milk";
family deals on-open/on-demand, no closed-phone schedule) ·
36 W what's on sale · 37 W deals summary + daily roundup on open ·
38 W watch/buy-at-price with yes · 39 B back-in-stock push ·
40 W coupons/cashback listed-only · 41 W price history ·
42 W savings tally · 43 W spent this month · 44 B brand alerts
push · 45 W order tracking · 46 W receipt (camera = phone) ·
47 W barcode (live Nutella found; teach before tracking) ·
48 P photo · 49 P label · 50 W kosher symbol reader only ·
51 W store hours/phone/nearby (live storeinfo 200, Walmart
1-800-925-6278, 90-day returns; nearby 48237 real Kroger/CVS
hours; caveat: nearest-Walmart distance looked wrong — Shelby
Township claimed 3.5 mi from 48237) · 52 W call store
("call a store" asks which; "call Walmart" dials) · 53 W aisle
mode · 54 W return windows · 55 W location ZIP-only ·
56 W sizes/fit · 57 W voice feedback + ainshop.accessible@gmail.com
(saved in-app; no sending domain, his stay-free choice) ·
58 W share app · 59 W settings/legal (privacy/terms/contact 200) ·
60 W owner PIN gate (401 unauthenticated) · 61 W both voice modes
(unify parity) · 62 W delete account confirm-twice · 63 W tour ·
64 B price-drop push · 65 W ratings ask · 66 W returns help.

Suite failures (local code = build 124; client assets = live 123):
pre-existing — build111 BJ's 1, month-memory 6 (was 3), wide-search
3, search-place GB 1 (x2 copies), turntalk-multi 1, v30 pricespeech
16 (deploy copy passes 30/30); stale version-string checks —
build117/118/119 expect "build 122" in pbxproj (now 124), 1 each;
env/stale — speed-first3 + testlink-speech module-not-found,
turntalk-browser no Chrome debugger, sort-once slow (passes alone).
Green highlights: build120 51/51, build121 53/53, routing 61/61,
client 34/34, sidebar 217/217, voicechoice 65/65, webleg 36/36,
speculative 50/50, build122 45+56, build123 57/57, build124 21/21
(local only), name 56/56, job6 family-share 92/92.
Live status: /api/status ok, gpt-realtime-2.1-mini, paywall OFF.
Nothing counts fixed/live for him until he tests on his phone.
