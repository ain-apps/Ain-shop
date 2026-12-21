# AIN Shop — Phase 3 report (cheaper + better + professional)
Claude Code, Mon Dec 21, 2026 · copy `ain-shop-claude-fix1` only · live app untouched ·
nothing deployed, pushed, installed, bought, signed up or sent.

## 0. Read this first — what I could NOT do in this session
- **I could not run any test.** This session was not allowed to run `node`
  (every run needed an approval nobody was there to give). So the numbers
  below are **what the tests check, not results.** Muse must run
  `node tests/run-release-gate.mjs` once; it runs everything and writes the
  real numbers to `tests/release-gate-report.json`. Nothing counts as fixed
  until that passes AND Nati tests on his phone.
- **I could not read the brief** (`claude-code-brief-draft-2026-12-20.md` is
  outside the folder I was allowed to read). I worked from the Phase 3 prompt.
- **I could not check prices on the web** (web search was blocked). Cost
  numbers use the OpenAI prices already written in the code (checked by the
  code's author on Dec 1, 2026). Apple's 15%/30% comes from my own knowledge, so
  check it before relying on it.
- The copy has no `.git` folder, so I committed nothing. Muse pushes to `claude-fix1`.

## 1. Plan (what I did, in order)
1. Read the code first: how a search is paid for, how she speaks, what is cached, what the privacy page promises.
2. Fix the trust problem I found: cached or remembered prices were being **spoken as current**.
3. Build the pieces that cost nothing to run: "just the price", reading speed, vibration, send-to-helper, Siri entry, recorded-line catalog and player.
4. Put every new feature behind a gate that **hides it until its tests pass**.
5. Golden set of 100 requests plus a release-check script.
6. Rewrite the privacy policy to match the code; support page; accessibility labels.
7. Cost model with stated assumptions; price and two-tier answers; written marketing plan.

## 2. Files (one line each)
New:
- `freshness.js`: one honest rule for how a price is spoken (current / "as of 2 hours ago" / "last seen at" / "about …, not confirmed").
- `voiceprefs.js`: reading speed, "just the price" and vibration, by voice and in Settings, saved on the phone only.
- `voicelines.js`: catalog of 37 fixed sentences plus the player for recordings. Off until recordings and iPhone-app support exist.
- `helpersend.js`: "send this to my helper". Asks yes/no first, then opens a Messages draft that the person sends.
- `siri.js`: `?say=…` link entry for Siri Shortcuts. The words go through the typed-box path.
- `featuregate.js`: hides each new feature until the release check lists it.
- `feature-gate.js`: the list of features allowed to show. Written only by the release check; empty today.
- `costmodel.js`: cost per search and per user, with every assumption named.
- `tests/test-phase3-core.mjs`: 99 checks across freshness, the new features, the cost model and cost switch, and the professional fixes.
- `tests/golden-100.json` + `tests/test-phase3-golden.mjs`: 100 real-style requests run through the real phone code.
- `tests/run-release-gate.mjs`: runs everything, holds 51/51, 79/79 and 496/509 (same 13), then writes `feature-gate.js`.
- `docs/PHASE3-SIRI.md`: iPhone-app messages to add, plus the Siri App Intent design (Swift).
- `docs/PHASE3-RECORDINGS.md`: recording options and costs. Nothing bought.
- `docs/PHASE3-MARKETING-PLAN.md`: written plan only. Nothing sent.

Changed:
- `turnvoice.js`: spoken prices carry freshness words; "just the price" short form.
- `_worker.js`: the turn endpoint passes `brevity:'price'`; new cost switch `deepLegsMax` (default 0 = off, so search is unchanged).
- `turntalk.js`: catches the new voice commands before the search; sends reading speed and the recorded-clip message to the iPhone app; labels prices in the fallback line.
- `pricespeech.js`: freshness words; no "down from" sale claim on a stale price.
- `conversation.js`: browser voice uses the reading speed.
- `beeps.js`: vibration with the start and stop beeps.
- `app.js`: the typed box understands the new commands too.
- `buywalk.js` + `sharelist.js`: **bug fix.** The family list said "Nati shared his list" and named **every** user "Nati". It now uses the phone's own saved name, or "the list owner".
- `i18n.js`: first-use notice (English + Hebrew) now says the phone turns your words into text.
- `pages/index.html`: new Settings rows (labelled, hidden until they pass); new scripts.
- `pages/privacy.html`: rewritten to match the code (details in §3.6).
- `pages/contact.html`: free self-help section.

**Not touched:** running-low (waiting for Nati's choice, build 127 on hold), the $4.99 subscription (stays OFF), the never-rules code, the Phase 2 search logic.

## 3. How each item works

### 3.1 Pre-recorded fixed lines
- `voicelines.js` lists 37 fixed sentences, word for word as the code says them: listening, still checking (3 takes), almost there (2 takes), greetings without a name, name questions, errors, confirmations, settings replies, helper replies. 9 are also in Hebrew. A test proves every line matches the code exactly.
- A recording plays **only when the whole line** matches. A line with a name, product, price or count in it is spoken entirely by the phone voice, never half and half.
- The recording keeps the same text and id, so barge-in and the "never search on her own voice" guard work the same way.
- **Today it plays nothing.** It needs (a) recordings and (b) an iPhone-app build that can play them. Neither exists yet, so every line stays the phone voice, exactly as now.
- **Correction to the earlier estimate:** recordings **do not make search cheaper.** On the cheaper voice (the default), the phone's voice is already free; on the live call they save about 0.25¢ at most. Their value is sound quality.
- Risk: a human voice next to Apple's voice means two voices in one conversation. Listen to a sample first. Options and costs: `docs/PHASE3-RECORDINGS.md` ($0 volunteer, or roughly $100–$400 for a professional; unverified, nothing bought).
- "Opening the camera": the code has no fixed sentence for this today (the live call's AI says it in its own words), so it isn't in the catalog yet.

### 3.2 Shared search results with honest prices
- **Already built before Phase 3:** a 5-minute shared copy, a 60-minute copy for popular searches, and a year-long "search memory". The year-long memory re-checks the top 12 prices on the store page before answering. Results are stored by the search words only, never who asked.
- **The gap I found and fixed:** the **spoken** answer read every price as current, including prices marked "remembered" (re-check failed) and "from a web search" (never checked). The screen labelled them, but the voice didn't.
- Now one rule, `freshness.js`, is used by the server line and by both phone fallback lines:
  - checked on the store page within 15 minutes → "$12.99"
  - checked longer ago → "$12.99 as of 2 hours ago"
  - remembered → "last seen at $12.99"
  - web search or feed file → "about $12.99, not confirmed"
- "Down from $30" is only said next to a price checked as current.
- This is a trust fix, so it isn't gated.

### 3.3 Cheaper listening and voice: cost per search (from `costmodel.js`)
What a search costs, read from the code:

| path | cost |
|---|---|
| one store-specific ("deep") search (gpt-5-mini, ~1.5 web calls) | 1.95¢ |
| the open search (gpt-4.1-mini) | 3.06¢ |
| one cheap-voice turn (nano) | 0.065¢ |
| **live search, 8 store legs (today)** | **20.5¢** (plausible range 14–30¢) |
| live search with the cost switch at 4 legs | 12.1¢ |
| shared-copy / memory / feed hit | ~0.07¢ (no AI search) |
| live-call voice instead of cheap voice | +3.75¢ a search (2.5¢/min × 1.5 min) |

Average per search ("blended"):

| | today's search (8 legs) | cost switch at 4 legs |
|---|---|---|
| launch (30% of searches answered from shared results) | **14.4¢** | **8.5¢** |
| more users (50% from shared results) | 10.3¢ | 6.1¢ |

Before and after:
- **Phase 3 as delivered (switch off) does not change the cost per search.** 20.5¢ live / 14.4¢ average, same as before. I won't claim savings that aren't there.
- **The real saving is Nati's choice:** `deepLegsMax: 4` (one admin config change) takes a live search from 20.5¢ to 12.1¢ (−41%) and the launch average from 14.4¢ to 8.5¢. The trade-off is fewer stores per search; specialty stores go first, and stores he names are never cut.
- Compared with the earlier estimate:
  - "today ~18¢": close. My model says 20.5¢, range 14–30¢.
  - "recorded lines 14–16¢": **not supported.** Recordings save about 0¢.
  - "+ shared 7–11¢": shared results already exist. 6–10¢ is reachable only with the switch on or as more users repeat searches.
- Apple's on-phone listener is still the main listener, and turn-by-turn is still the default. I didn't touch either.
- Real numbers: the server already records cents per search. After a week of use, `/api/admin/usage` gives the true average, which then replaces these assumptions.

### 3.4 Golden tests and hiding broken features
- `tests/golden-100.json` has 100 requests: 54 product searches, 8 lists, 22 phone commands, 4 "sounds like a command but is a product", 8 of her own lines heard back, and 4 noises.
- Each one runs through the real `turntalk.js`. Every run also checks that no store page was opened.
- `node tests/run-release-gate.mjs` runs it all and lists a new feature in `feature-gate.js` only when every check for it passed **and** never-rules 51/51, Phase 2 79/79 and harness 496/509 (same 13) held.
- If anything older slips, nothing new is shown. With no gate file, the app hides every new feature (it fails closed).
- The golden phrases are realistic, not copied from logs (this copy has none). Add Nati's real phrases at the end of the file.

### 3.5 Reading speed, "just the price", vibration
- **Reading speed:** "speak faster / read faster / speak slower / normal reading speed / what is my reading speed". Levels are 0.8, 1, 1.25 and 1.5.
  - The old "talk faster / faster / slow down" still mean **Response speed** (how long she waits). I didn't change their meaning; Nati can decide later whether "talk faster" should mean voice speed instead.
  - In the browser it works now. In the iPhone app it needs the wrapper to honour `rate` (`docs/PHASE3-SIRI.md`).
- **"Just the price" / "only the prices" / "prices only":** results read as "1. Nike Pegasus 40 Running Shoe, $129.99. 2. …". No count, stars or store, but it still says when a search was widened and still uses the freshness words. "Full details", "short answers" or "long answers" turn it off.
- **Vibration** with the start and stop beeps, with its own on/off ("vibration off"):
  - Android and browsers: works.
  - iPhone app: needs the wrapper's haptic message. It's sent only when the wrapper says it supports it, so the current app is never sent anything unknown.

### 3.6 Professional
- **Privacy policy** now matches the code:
  - the phone turns your words into text, and only text goes to OpenAI (the live call is different, and the policy says how)
  - shared results are kept up to a year, by search words only, with prices re-checked before they're spoken as current
  - name, helper number, sizes, price limit, stores not to search and voice settings stay on the phone only
  - on the server: voice feedback (also emailed to us), error reports (no words, no voice), push token, family list, order tracking (not kept)
  - removed "we do not ask for your name" and "results kept a few hours", both of which were no longer true
  - Hebrew summary added
- **Accessibility labels:** the existing page was already well labelled. Every new control has an `aria-label`, `aria-pressed` and a labelled group (tests 7k and 7l).
- **Support page** (`/contact`): free, `ainshop.accessible@gmail.com`, no domain needed, and a new self-help section. Use it as the App Store Support URL. A test checks that only one support email appears across all pages.
- **Siri:** the web side is done (`?say=`). Today's app works with a Shortcut ("Open URL …?say=Ask Each Time"). The full "Hey Siri, shop with AIN Shop" App Intent is designed in Swift in `docs/PHASE3-SIRI.md` (needs a wrapper build).
- **Send to my helper:** works by voice or typing. Save the helper's number once (kept on the phone), then say "send this to my helper" or "send number 2 to my helper". She asks yes or no; yes opens Messages with the product name, the honest price words, the store, the link and "Can you check it for me?". The person presses Send. It never opens the store, and a yes only counts within one minute of the question.

### 3.7 Marketing
`docs/PHASE3-MARKETING-PLAN.md`, a written plan only: testers first, then AppleVis, NFB/ACB chapters, blind-run podcasts, rehab agencies, the Hebrew community, and the App Store page. No paid ads, no fake reviews, nothing sent.

## 4. Test numbers
| suite | expected | result |
|---|---|---|
| never-rules | 51/51 | **not run here**. My changes there are inert when the new modules aren't loaded, which is how this test loads the code. |
| Phase 2 | 79/79 | **not run here**. Untagged prices keep the exact old wording; check 1n repeats Phase 2's 4a. |
| harness | 496/509, same 13 (C18 C19 C20 C21 C27 C28 C61 C62 C63 C64 C71 C72 C78) | **not run here**. The functions it calls are unchanged. |
| Phase 3 core | 99 checks | **not run here** |
| golden | 100 requests | **not run here** |
| node --check | all 21 changed/new files | **not run here**. The release check does it first. |

One command does all of it: `node tests/run-release-gate.mjs`. A failing new-feature check only hides that feature. A failing older suite blocks everything new.

## 5. Nati's questions

### A. What monthly price?
Assumptions (replace with real data after a month):
- A typical user does **40 searches a month** (light 15, heavy 120).
- Cost per search: 14.4¢ today, or 8.5¢ with the cost switch at 4.
- Apple keeps **15%** (Small Business Program, under $1M a year, and subscriptions after a subscriber's first year); 30% otherwise. From my knowledge; check it.
- Affiliate income isn't counted in the floor. It's maybe $0.50–$2 per user per month once Amazon, Walmart and CJ links are active, but that's unproven.
- AI cost per typical user per month: **$5.74** today; **$3.39** with the switch; $4.11 / $2.43 as more users share results.

| price | Nati keeps (15%) | typical user, today's search | typical user, switch at 4 |
|---|---|---|---|
| $3.99 | $3.39 | loses $2.35 | breaks even (±$0) |
| **$4.99** | **$4.24** | loses $1.50 | **earns $0.85** |
| $5.99 | $5.09 | loses $0.65 | earns $1.70 |

**Recommendation: $4.99 a month or $49.99 a year, with the cost switch at 4 for paid searches.** That doesn't lose money on a typical user. It's about half a percent of a ~$1,000/month disability income (approximate). Free tier: **15 searches a month** (costs us about $1.27 per free user per month), and every accessibility feature stays free. The $4.99 plan stays **OFF** until Nati says to turn it on.

### B. Two versions, basic and professional?
**Yes, but as one app with in-app tiers, not two apps.** Two near-identical apps risk Apple rejecting them as duplicates (guideline 4.3), split the reviews, double the work, and confuse VoiceOver users searching the App Store.

| | Free | Basic **$4.99/mo** ($49.99/yr) | Pro **$11.99/mo** ($119.99/yr) |
|---|---|---|---|
| searches / month | 15 | 100 (fair use) | 200 (fair use) |
| search width | 4 stores + open search | 4 stores + open search | all 8–11 stores (widest) |
| voice | phone voice (+ recordings if made) | same | + live AI conversation, 60 min/month |
| reading speed, just the price, beeps, vibration, honest prices, send to helper, Siri, list, help | ✅ | ✅ | ✅ |
| typical cost to us / Nati keeps | $1.27 / $0 | $3.39 / $4.24 | $10.12 / $10.19 (break-even at launch, about +$2.50 with more shared results) |

Accessibility is never paywalled. Only what really costs money is paid: the number of searches, how wide each search is, and live-call minutes.

**My recommendation:** launch with **Free + Basic only.** Add Pro after 1–2 months of real cost numbers, and only if testers ask for the live conversation voice. At launch Pro only breaks even, and the live call is the costliest part.

## 6. Risks and what's unverified
- **Nothing has been run** (§0). There could be a typo-level error I couldn't catch; the release check finds it before anything ships.
- The prices in the cost model come from the code (Dec 1) plus my assumptions (calls and tokens per leg, 30% shared hits, 40 searches a month). The real average needs a week of `/api/admin/usage`.
- iPhone app: `rate`, `playClip`, `haptic` and `openURL` do nothing until a wrapper build adds them. Even then, test whether an older wrapper ignores an unknown `rate` field (I expect so; unverified).
- Recordings: two different voices; listen to a sample first.
- The privacy policy should get a quick read by Nati, and a lawyer if he wants. The other 52 languages of the first-use notice still have the old sentence; English and Hebrew are fixed.
- The golden phrases are realistic, not from real logs.
- The support page mentions "speak slower", "just the price" and "send to my helper". Publish that page together with the release that shows those features.
- There's an older comment in `_worker.js` (about line 2570) that also says "Phase 3" (a typo/prefix fallback). It's not from this work.

## 7. How Nati tests on his phone (after Muse runs the release check and deploys the copy to a test link, with his yes)
1. Search "paper towels". Prices from a remembered search should say "last seen at …"; fresh ones say just the price.
2. Say "just the price", then search "milk": you hear names and prices only. Then say "full details".
3. Say "speak faster", then "speak slower". In the iPhone app this needs the wrapper update; in Safari it works now.
4. Say "my helper's number is …", search, then "send this to my helper", then "yes". Messages opens and nothing is sent until you press Send. Try "no" too.
5. Open the test link with `?say=milk` added: it searches milk once.
6. Family list: share your list. The message uses your name, or "Someone", never "Nati" on other people's phones.
7. Read `/privacy` and `/contact`.

## 8. Only Nati can decide or do
- **Running-low:** ask after the store, tell her, or remove it. Still waiting; untouched; build 127 on hold.
- **Cost switch:** `deepLegsMax` 4 or keep 0 (cheaper vs wider search).
- **Price and tiers:** turning on the subscription (it stays OFF), and the free-tier size.
- **Recordings:** do them or not, which option, any spending.
- **iPhone app build:** for speed, vibration, recordings, Messages and Siri, then TestFlight.
- **Apple push key**, **Amazon Associates signup**, store/affiliate approvals.
- **Marketing:** every channel, text and send.
- **Whether "talk faster" should mean voice speed** instead of wait time.
