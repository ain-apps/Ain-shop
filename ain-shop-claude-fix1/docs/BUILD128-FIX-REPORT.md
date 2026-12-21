# AIN Shop — build 128 fix report (Nati's Dec 21, 2026 8:33 AM video, build 127)

Work done in `ain-shop-claude-fix1` only. Nothing was deployed, pushed,
uploaded to TestFlight or paid for. Only Nati's test on his phone decides
whether these are fixed.

## IMPORTANT: no tests were run in this session

Every `node` command (including `node --check`) needed an approval, and
nobody was there to give it. This happened to the previous session too.
**There are no test numbers to report.** None were made up. Before
trusting this copy, Muse should run:

```
node --check home.js && node --check menu.js && node --check name.js && node --check miniplayer.js
node --check location.js && node --check stores.js && node --check ai.js && node --check i18n.js
node tests/test-never-rules.mjs
node tests/test-phase2-search.mjs
node tests/test-phase3-core.mjs
node tests/test-phase3-golden.mjs
node tests/test-running-low.mjs
node tests/test-screen-layout.mjs
node tests/test-build128-layout.mjs      # NEW
node tests/harness-509.mjs               # must stay 496/509, the same 13
```

Checked by reading instead:
- `harness-509` loads only `_worker.js` and an intent file outside this
  folder. Neither changed.
- never-rules / golden / phase-2 load `turntalk.js`, `conversation.js` and
  similar files. None of those changed. In `ai.js` only two plain-text
  strings changed (the "Shrink" wording). Phase-2 checks 4p/4q read other
  ai.js text, which is untouched.
- phase-3 3d (recorded lines word for word in turntalk/name/ai/helpersend):
  no recorded line was changed. phase-3 7b loads `name.js` in a sandbox. The
  new name-change event is guarded (`typeof dispatchEvent`, try/catch), so it
  does nothing there. phase-3 7i (one email in index.html): no email added.
- running-low 7a–7c read index.html Settings rows: untouched.
- `test-screen-layout.mjs`: **two checks were changed on purpose.** A16 now
  expects the new order (greeting → Search + four buttons → Welcome box →
  status → hint). B4 now expects the new Search label "Search: say what you
  want to buy". Every other check there was compared against the new CSS by
  hand: the mainBtn minimum height is 60px on phones (A17 needs ≤ 64) and
  56px on the smallest (A17 needs ≥ 56). The new `@supports` block is skipped
  by that test's CSS reader.

## Bug by bug

| # | Seen in the video | Cause | Change |
|---|---|---|---|
| 1 | Logo ~8 s | The web logo already had a 1.6 s safety timer, so the web page cannot hold it 8 s. Most of the wait is before the page draws: the iPhone wrapper's own launch/logo screen and the ~3 MB of scripts (i18n.js 1.8 MB, vcmd-i18n.js 1.1 MB). The wrapper is Swift, not in this folder. | `home.js`: web logo safety timer 1.2 s (≤ 2 s). Tapping the logo hides it at once **and starts listening** through the same `BAIN_NATIVE_LISTEN.onSplashTap` the wrapper uses: one tap starts one turn. If he taps before the scripts finish, listening starts as soon as they finish. **If his 8 s is the wrapper's native logo, this change cannot shorten it.** That needs the Swift wrapper (see Risks). |
| 2 | "Hello" with no name | The on-screen greeting was drawn **once**, at page start. A name saved later (said in the first conversation, or typed in Settings) never showed until the app was reopened. | `name.js` sends an in-page `bain:namechange` event whenever the saved name changes. Nothing leaves the phone. `menu.js` redraws "Hello, <name>" on that event, on `pageshow` and on `storage`. The spoken greeting already used the saved name (`name.js greetLine`, used by turntalk and ai.js). The test now checks it. With no saved name, the existing ask-once flow is unchanged and nothing is made up. **If his phone has no saved name**, for example because he said "skip" or it was asked twice already, it will still say "Hello". He can say "my name is Nati", or type it in Menu → Settings → Your name. |
| 3 | Take a picture / Ask a question cut in half behind the talk button | The page is a column: header, then the scrolling page, then three things at the bottom in flow: the caption bar (up to **200px** while she speaks the greeting), the talk button, and the white Shrink row (**~80px**). That bottom block took about 450px, so the scrolling page ended partway through the first row of buttons. It looked as if the talk button covered them. A long status line above the buttons pushed them down even more. The build 127 size estimate counted neither the captions nor Shrink, which is why it "passed". | `styles.css` "Build 128" block (added at the end, nothing old deleted): (a) Search + the four buttons come **right after the greeting**; the Welcome box, status line and hint come after them and may scroll. The VoiceOver reading order (the HTML order) is unchanged. (b) The caption bar is capped lower: ≤ 132px, ≤ 92px on SE-size phones, 60px on the smallest. It scrolls, and `menu.js` keeps the newest words in view. (c) Shrink left the front screen (see 5). (d) The page height follows the visible iPhone screen (`100dvh`). (e) The talk button stays bottom centre, in normal flow, never layered over anything. Buttons stay ≥ 56px everywhere. |
| 4 | Search opened the keyboard ("Search or Ask" box) | `menu.js` Search focused and scrolled to the type box. | Search now **starts listening**, exactly like tapping the big talk button (same path as Ask a question). If he is already listening, it asks "What would you like to search for?" and keeps the mic on. Its VoiceOver label is now "Search: say what you want to buy". Typing happens only if he picks the type box below the buttons, labelled "Or type what you want". Two more places that popped the keyboard after a spoken question were also stopped: "fastest delivery" with no item (`location.js`) and going to a new store (`stores.js`). |
| 5 | White "Shrink" button confusing | It is the mini window that keeps talking while he uses other apps. | Renamed **"Keep talking in background"** (English i18n; Hebrew falls back to English; the few languages that had their own "Shrink" word keep it). **Moved into the Menu**, Settings group, with VoiceOver label "Keep talking in background: a small window keeps talking while you use other apps". There is also a one-line note in the Menu's Settings hint. The mini window itself is unchanged. The AI's instructions now call it by the new name, so "what can you do" says it right. **Why the Menu:** the front screen was already too tight. Its 80px row was one of the two things cutting the four buttons in half. It is an occasional feature, not a front-page action. |

## Files changed

- `home.js`: logo 1.2 s max; tap = skip + start listening.
- `menu.js`: Search = voice (`searchByVoice`); greeting follows the saved name; captions keep the newest words in view.
- `name.js`: `bain:namechange` in-page event on save / skip / clear.
- `miniplayer.js`: wires the Menu button. Creates one only on an old cached page (in the Menu if there is one). The mini window's Expand now focuses the real talk button (`talk`, was a missing `talkBtn`).
- `pages/index.html`: Search label; "Keep talking in background" button + hint line in the Menu.
- `styles.css`: new "Build 128" block at the end.
- `i18n.js`: English `miniShrink` = "Keep talking in background".
- `ai.js`: two text strings: the new name for the button.
- `location.js`, `stores.js`: no automatic keyboard after a spoken question.
- `tests/test-build128-layout.mjs`: **new**.
- `tests/test-screen-layout.mjs`: A16 and B4 updated for the deliberate changes.
- `docs/BUILD128-FIX-REPORT.md`: this report.

## What the new test checks (`tests/test-build128-layout.mjs`)

- **A**: Search, Take a picture, Ask a question, Share, Shopping list are in the Main actions group with their labels and words. The talk button label/hint is intact and comes after `</main>`.
- **B**: CSS cascade winners: talk is `position: relative`, no transform/offset/negative margin, `z-index: auto`, at 320/375/390/430 widths. No rule makes the buttons fixed/absolute. The grid comes right after the greeting. Captions are capped. Buttons are ≥ 56px. Plus a size **estimate** (not a render) that now counts a **full caption bar** and the talk button, at 320×568, 375×667, 390×844 and 430×932, at default text and at large Dynamic Type (fonts are capped). My hand calculation: room vs need is about 387 vs 254px at 390×844 and about 302 vs 284px at 375×667 with large text (tight).
- **C**: real menu.js: Search presses the talk button and never focuses or scrolls to the type box. While already listening it asks and does not toggle the mic off.
- **D**: the type box has its visible label; no `autofocus`; no script focuses the type box on its own.
- **E**: real home.js: timer ≤ 2 s; the logo fades by 1.5 s even while loading; a tap hides it and calls onSplashTap; a tap before loading still starts listening after.
- **F**: real name.js + menu.js + turntalk.js: "Hello, Nati" on screen; "Hi Nati, welcome…" spoken; no name → "Hello" + ask-once; saving "Dana" later updates the screen at once; forget → "Hello"; skip → no name and no ask.
- **G**: English word, button in the Menu (not in main, not under talk), no "Shrink" shown, real miniplayer.js wires it once and opens the mini window, ai.js uses the new name.

## Risks / not verified

- **Nothing was run** (see top). The new test could have a mistake of its own.
- **Logo 8 s**: if it is the native wrapper's logo/launch screen, this folder cannot fix it. The wrapper should hide its logo as soon as the page's first paint is done, and call `BAIN_NATIVE_LISTEN.onSplashTap()` when its logo is tapped.
- **Name**: whether his phone has a saved name is unknown. If the wrapper clears website storage, the name is lost on every open. That would be a wrapper issue (WKWebView data store).
- At the **largest** Dynamic Type sizes on a 375-wide phone, a long word like "Shopping" may break across two lines inside its half-width button. 320×568 with large text is reported as info only: the second row may need a small scroll there.
- The order change means "Listening…" / status text now shows **below** the buttons (the talk button itself still shows Listening/Speaking). The Welcome box on first run also sits below the buttons.
- In languages with their own old "Shrink" word (Catalan, Kannada, Malayalam, Odia) the button keeps that word, while its VoiceOver label is English.
- Not a real render: no iPhone, no VoiceOver, no Safari here.

## How Nati tests on his phone (after Muse builds it)

1. Open the app. Count: the AIN Shop logo should be gone in about 1 second once the page shows. Open again and **tap the logo**: it should go at once, and the beep + greeting should start (listening).
2. Main screen: "Hello, Nati" at the top. If it says only "Hello", say "my name is Nati" (or Menu → Settings → Your name → Save). The screen should change to "Hello, Nati" **right away**, and the next greeting should say "Hi Nati".
3. Without scrolling, he should see: yellow Search (full width), then Take a picture + Ask a question, then Share + Shopping list, then the big talk button at the bottom. None cut, none behind the talk button. Check again **while she is speaking the greeting** (captions showing). That is when it broke before.
4. Tap **Search**: no keyboard. It should beep and listen. Say "milk". Tap Search again while listening: she asks "What would you like to search for?"
5. The white "Shrink" button is gone from the bottom. Open **Menu → Settings → "Keep talking in background"**: the small window opens. Switch to another app; the voice keeps going.
6. VoiceOver: swipe through the main screen. Search reads "Search: say what you want to buy"; the other buttons and "Talk to AIN Shop" are as before.
7. Optional: iPhone Settings → Accessibility → Display & Text Size → Larger Text, set large. The buttons must still be whole, above the talk button.
