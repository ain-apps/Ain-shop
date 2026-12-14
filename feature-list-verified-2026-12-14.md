# AIN Shop — feature list, verified by testing (Dec 14, 2026)

He said the combined list was "not accurate" and asked two things for
every feature: (1) is it in the app, (2) test it — does it work.
Every item below was run: command dispatch in typed / turn-by-turn /
live-call modes against the real modules, existing suites, and safe
live checks on ain-shop.natimedwed.workers.dev (build 119 live).
Phone mic/speaker and a real purchase cannot be tested from here.

**Tally before build 120 fixes: WORKS 34 · IN APP BUT BROKEN 31 ·
NOT IN APP 1** (of 66). Build 120 fixes the small safe breakages
(marked FIXED IN 120); bigger ones are listed at the end, not rushed.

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
