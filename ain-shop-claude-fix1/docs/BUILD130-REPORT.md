# Build 130 — report (Dec 21–22, 2026)

Approved by Nati Dec 21, 2026, 9:44 PM EST ("Okay I like this ideas. Let's do it.").
Built in `ain-shop-claude-fix1/` (web) and both wrappers (`ain-shop-ios-wrapper/`, the one Codemagic builds, and `ain-shop-ios-wrapper-test127/`).
**Nothing was pushed, deployed, sent to Codemagic or TestFlight. No money spent, no sign-ups, no API keys.** Live/main untouched.
This is **not** a "fixed" or "live" claim. Everything below is tested in Node only. Nothing was run on an iPhone, and the Swift has not been compiled. Codemagic is the first compile.

## 1. What went wrong in build 129 (root causes)

| What Nati saw | Root cause |
|---|---|
| The whole-screen start button disappeared after 1–2 s, so he could not start the app | Three things hid it on their own. (1) A native 2.5 s timer (`ContentView.swift`, build 128). (2) A native "page finished loading" hide (`.ainShopSiteReady`, build 129). (3) The web start screen's own 1.2 s timer, plus a hide as soon as the page was ready (`home.js`, build 128). A blind person who had not found the screen yet lost the only big start button. |
| She never talked, and never greeted him by name | Nothing was tapped, so no turn ever started. The greeting runs only after the start tap, and that tap was never possible. |
| Words broke inside buttons ("Camer a", "questi on", "Shopp ing") at his large text size | Each label sat beside its symbol with `overflow-wrap: anywhere` (build 129). When the space next to the symbol was narrower than a word, the word broke in the middle. On the iPhone the camera button's text was "Camera: what is this?" (`checkout.js` replaced the HTML text with `t('camBtn')`). |
| Big black space under Tap to talk | Best explanation, **not confirmed on a device**. The body kept the home-bar safe area as bottom padding, the talk button added a 10 px margin under that, and the wrapper's web view may have added the same safe area again as a scroll inset (`contentInsetAdjustmentBehavior` defaulted to automatic). |

## 2. What changed

### Start fix (item 1)
- **Native `ContentView.swift`**: no timer and no page-ready hide. The start screen stays until it is tapped. The whole screen is one button for VoiceOver: label "AIN Shop. Start", a hint, `.isButton`, and `accessibilityAction` does the same as a tap. A tap vibrates at once (`UIImpactFeedbackGenerator`), hides the screen and tells the page. If the page has not loaded yet, the existing `pendingSplashTap` in `WebView.swift` keeps the tap and starts listening once the page is ready.
- **Web `home.js` + `pages/index.html`**: the web start screen has no timer and no page-ready hide either. It is `role=button`, `tabindex=0`, labelled "AIN Shop. Start", and works with Enter or Space. Under the logo it says "Tap anywhere to start". If the app's scripts never answer the tap, a plain spoken line says to tap the Talk button.
- **`turntalk.js` `onSplashTap`**: a native tap also removes the web start screen. It still allows one tap = one turn and uses the chosen voice (Better/live by default in test, or Cheaper).
- **Never silent after the tap** (`armTapWatchdog`, 6 s after the tap). If nothing at all has been spoken:
  - If the live call is still connecting, she says "One moment, I'm getting ready."
  - Otherwise she says "I'm here. What are you looking for today?" and the phone listener starts, so he can just talk.
  - A normal start never gets this extra line.
- **Greeting with a known name** (`name.js`): "Hi \<name\>, what are you looking for today?" (Hebrew equivalent too). With no name she asks once, saves the name in web storage, and the wrapper copies it to UserDefaults (the existing build-129 `ainPrefs` code). After that she greets by name. The nameless greeting is unchanged because it is a recorded clip. Talking over the greeting still stops it and she keeps listening.

### Screen (item 2)
- The four buttons now show short whole words: **Camera / Ask / Share / List**. VoiceOver still reads the full names: "Take a picture", "Ask a question", "Share AIN Shop", "Shopping list".
- The grid buttons use `overflow-wrap: normal`, no hyphens and `white-space: nowrap`. Text is capped at 22 px, so "Camera" (about 80 px) always fits beside its symbol, even on a 320 px phone (about 94 px of room).
- I tried putting the symbol above the word and dropped it: each button got about 25 px taller, which pushed the second row under the caption bar at large text.
- `checkout.js` no longer overwrites the English label with "Camera: what is this?". Other languages keep their translated label.
- Black space: the body has no bottom padding, and the talk button's bottom margin is the safe area + 4 px. The wrapper's web view now sets `scrollView.contentInsetAdjustmentBehavior = .never`, so the page's own CSS is the only thing that handles the notch and home bar.

### Top 3 ideas (item 3)
- **a. Read back before Buy** (`buywalk.js`; spoken and typed only, a live call keeps its own `checkout_prepare` read-back):
  - "Buy number 2", "I'll take the first one" and "buy it" no longer open the store.
  - She reads back: the item; its size or option (from a separate field, or "size …" in the listing's own title); the total; the seller/store; the returns policy; then "Is this right?".
  - The total is honest: "Total about $X — not confirmed yet" unless the store page checked the price, then "confirmed by the store".
  - Returns: "Returns: …" only when the product data says so. Otherwise "Returns not shown." It is never invented.
  - Only a clear yes opens the store, through the one store gate (`how = 'yes'`).
  - "No" or "that's wrong" goes back to the results and nothing opens. Any other words are treated as a new request.
  - Her own "…right?" heard back by the mic never opens anything.
- **b. Results 3 at a time** (most of this already existed; the interrupt part is new in `turntalk.js`):
  - Short commands said over her reading cut her off at once: "next", "more", "stop", "wait", "number 2", "buy number 2".
  - "Stop" or "wait" said over her reading only quiets her, and she keeps listening. Said when she is already quiet, "stop" still ends the conversation as before.
  - Numbers stay the same across pages ("buy number 5" after "next" reads back item 5).
- **c. Two-sentence review summary** (`reviews.js` `twoSentences`, used by voice in `buywalk.js` and by the live call through the `two_sentences` field + the `ai.js` instruction):
  - It uses only real data already in the product data: rating, count and the buyers' own words (quoted).
  - With no review data she says "There are no reviews for this one yet."
  - With a rating but no written reviews, she says the rating and that she can't say what buyers wrote.
  - It never invents a rating; a bad value (0 or above 5) is dropped.

### Build number 130 everywhere (item 4)
- `CURRENT_PROJECT_VERSION = 130` in Debug and Release of **both** wrappers. The two wrappers are byte-identical (`diff -rq` shows nothing).
- `sw.js` cache `ainshop-v39-test130`. `voicemode.js` `BUILD = 'test 130'` (spoken). `#buildMark` "AIN Shop test 130" (Menu).
- `tests/test-build-number.mjs` passes. Check 5c now checks only ainPrefs + playClip. The new 5d requires the build-130 start screen in the built wrapper (no timer, no page-ready hide, `startTapped`, `pendingSplashTap`).
- `test-build130` F4/F5 prove the guard **still catches a mismatch**. In a temporary copy where the test wrapper is left at 129, it exits 1 (2e, 4a and 5b fail). In a copy where the built wrapper still has the 2.5 s timer, it exits 1 (5d fails).

## 3. Files changed
- Web: `home.js`, `pages/index.html`, `styles.css` (build-130 block at the end), `turntalk.js`, `name.js`, `buywalk.js`, `reviews.js`, `ai.js` (reviews instruction line only), `checkout.js` (camera label line), `voicemode.js` (BUILD), `sw.js` (cache name).
- Native (identical in both wrappers): `AINShop/ContentView.swift`, `AINShop/WebView.swift` (one line: `contentInsetAdjustmentBehavior = .never`; the `pendingSplashTap` it relies on was already there), `AINShop.xcodeproj/project.pbxproj` (130).
- Tests, new: `tests/test-build130.mjs` (79 checks). Tools, new: `tools/run-all-tests.mjs` (runs every suite), `tools/check-syntax.mjs` (`node --check` on the changed files). `tools/run-all-tests.sh` now also runs build-number and build130.
- Scratch files `tests/_scratch*.mjs` removed.

### Stale tests I updated (behaviour changed on purpose)
- `test-build128-layout.mjs`:
  - A2/A3/A5 now expect the labels Camera/Ask/List, with full aria-labels kept.
  - E1/E2/E3 were reversed: they now check that there is no timer and that the screen is still there after 30 s, instead of "fades by 1.5 s" and "goes at page-ready".
  - E7 regex allows the new web start-screen hide line.
  - F2/F7 check the new greeting wording.
- `test-build128-video2.mjs`: F1 checks that there is no timer (was 2.5 s). F2 checks `startTapped`. F3 checks 130.
- `test-two-options.mjs`: A4/A5/A6/A8 check 130. H1/N3 check the new greeting. I14 checks the tap-only start screen (was "page-ready + 2.5 s"). C11 regex allows the `try` around `startChosen()`.
- `test-render-phone.mjs`:
  - D1 checks the new labels; new D1b checks the full VoiceOver names.
  - R5 (whole words) now applies at **every** text size, not only the default.
  - M2 expects `overflow-wrap: normal` + `hyphens: manual`. New M2b checks that nothing gives the grid buttons `anywhere`/`break-all`. New M5 checks the black-space rule.
- `test-user-scenarios.mjs`: scenarios 1/1b/11 use the new greeting. New 13 (open, wait 30 s, tap) and 14 (buy read-back no/yes).
- `test-build-number.mjs`: 5c split into 5c + new 5d, as described above.

## 4. Test results (exact, all run here on Dec 22, 2026)
`node tools/check-syntax.mjs`: 17/17 changed files pass `node --check`.
`node tools/run-all-tests.mjs`: **15/15 suites exit 0**.

| Suite | Result |
|---|---|
| never-rules | 51 passed, 0 failed |
| phase2-search | 79 passed, 0 failed |
| phase3-core | 99/99 |
| phase3-golden | 100/100 |
| running-low | 59 passed, 0 failed |
| screen-layout | 50 passed, 0 failed |
| build128-layout | 60 passed, 0 failed |
| build128-video2 | 59 passed, 0 failed |
| recorded-lines | 62 passed, 0 failed |
| two-options | 108 passed, 0 failed |
| render-phone | 110 passed, 0 failed (geometry model, not a render; still info-only: 320×568 at large text, the last button row ends 1 px below the page edge with the caption bar full) |
| user-scenarios | 16/16 |
| build-number | 16 passed, 0 failed |
| **build130 (new)** | **79 passed, 0 failed** |
| harness-509 | **496/509**, the same 13 failures as before: C18 C19 C20 C21 C27 C28 C61 C62 C63 C64 C71 C72 C78 |

What test-build130 covers:
- Open, wait 30 s untouched (fake clock, every timer run): the start screen is still there and nothing has started.
- Tap: beep, vibration, greeting by name, listening.
- A second tap is ignored.
- A native tap removes the web screen.
- Name: asked once, saved in web storage, copied to the wrapper through the real injected Swift script, greeted by name, never sent to the server.
- Talking over the greeting stops it.
- The Better voice tap starts the live call.
- Never silent (3 cases).
- Buy read-back: yes, no, "that's wrong", a new request, a number past the list, her own "right" heard back.
- 3 at a time, with next, more, stop and wait said over her reading.
- Two-sentence reviews: real data, none, rating only, no rating.
- Build 130 everywhere, and the guard catching a mismatch.

## 5. How Nati tests build 130 (after Muse deploys the test site and Codemagic builds 130)
1. **30-second wait test**: open AIN Shop and don't touch anything for 30 s. The gold start screen must still be there, and she must not talk on her own.
2. Tap anywhere once. You should hear and feel a short buzz, then a beep, then "Hi Nati, what are you looking for today?", and she should be listening. If your name is not saved, she asks for it once; say it, and next time she greets you by it.
3. Start talking while she greets you. She should stop at once and listen.
4. Search for something. She reads 3. Say "next" while she is still reading: she must stop at once and read 4–6. Say "stop" while she reads: she goes quiet and keeps listening.
5. Say "buy number 2". She reads back the item, the price ("about … not confirmed yet" unless the store confirmed it), the store and returns ("returns not shown" if unknown), then asks "Is this right?". Say "no": nothing opens. Say "buy number 2" again, then "yes": the store opens.
6. Say "what do people say about number 1". You should hear two sentences from real reviews, or "There are no reviews for this one yet."
7. Look at the front screen at your large text size. The buttons should read Camera / Ask / Share / List with no broken words, the talk button should sit just above the home bar with no black band, and the header should not overlap. Menu → bottom should say "AIN Shop test 130", and "what version is this" should answer test 130.

## 6. Risks and limits (honest)
- **Swift is not compiled until Codemagic.** The ContentView and WebView changes are small and use standard SwiftUI/UIKit API (`contentShape`, `accessibilityAction`, `UIImpactFeedbackGenerator`, `contentInsetAdjustmentBehavior`). Even so, a compile error would only show in Codemagic.
- **The black-space cause is not confirmed** on a device. Two changes were made (CSS + `.never`). If a band is still there, a screenshot would show which part is left.
- With `.never`, the page relies only on CSS `env(safe-area-inset-*)` (already in place, `viewport-fit=cover`). If WebKit reported zero insets, the header could sit under the notch. That is not expected, but check it in step 7.
- The start screen never leaves without a tap. That is the point, but it also means a sighted tester has to tap too. VoiceOver users double-tap anywhere.
- The read-back applies to spoken and typed "buy" commands. A tap on a store's own Buy button and the live call's own checkout flow are unchanged (the live call already reads its checkout details out loud).
- Test results come from a Node sandbox with a fake clock, a fake network and a fake wrapper bridge. There was no browser, no WebKit and no real voice. `render-phone` is a geometry model, not a screenshot.
- A stray temp file `/tmp/render-before.mjs` (a copy of a test) was left outside the project. I didn't have permission to delete outside the workspace. It is harmless.

## 7. Costs
Unchanged. No new paid service, no new API calls. The Better-voice limits are unchanged (30 min a day, warn at 25). No price or subscription was turned on. Two-sentence reviews use only data that is already there and make no extra AI calls. The tap watchdog only speaks with the phone's own voice.
