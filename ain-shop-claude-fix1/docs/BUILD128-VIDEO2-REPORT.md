# AIN Shop — build 128, part 2 (Nati's 2nd video of build 127, Mon Dec 21 2026 8:36 AM, 70 s)

Work done only in `ain-shop-claude-fix1` and the test wrapper `ain-shop-ios-wrapper-test127`.
Nothing was deployed, pushed, uploaded to TestFlight or paid for. The live site is untouched.
**Nothing here is proven fixed.** Only Nati's test on his phone decides that.

## IMPORTANT: no tests were run

Every `node` command (even `node --check`) needed an approval nobody could give, so
**no test numbers exist and none are claimed.** Muse should run, in this folder:

```
node --check turntalk.js && node --check intent.js && node --check app.js && node --check menu.js && node --check home.js && node --check ai.js
node tests/test-build128-video2.mjs      # NEW (this report)
node tests/test-build128-layout.mjs
node tests/test-screen-layout.mjs
node tests/test-phase3-golden.mjs        # 100 requests through the real turntalk.js (bare "ok" G099 now asks instead of staying silent — still no search, should still pass)
node tests/test-phase3-core.mjs
node tests/test-never-rules.mjs
node tests/test-phase2-search.mjs
node tests/test-running-low.mjs
node tests/test-recorded-lines.mjs
node tests/harness-509.mjs               # must stay 496/509, the same 13 (it loads _worker.js + an intent.js OUTSIDE this folder — neither changed)
```

If a test fails, the failure is real; the new test could also have a mistake of its own.

## Bug by bug

| # | Seen in video 2 | Cause found | Change |
|---|---|---|---|
| 1 | VoiceOver: "Before you start" walls the front screen; "OK, got it" cut in half behind Tap to talk | The notice came **first in the page source** but was **drawn last** (CSS `order`). VoiceOver follows the source, so it read the long notice first and scrolled the page all the way down to it, leaving OK half out of view at the page's bottom edge, right above the talk button. Also, for a returning person the notice was visible until the 3 MB of scripts had loaded (it was only hidden by `app.js`). | `pages/index.html`: the front of `<main>` is now **in screen order**: greeting → Search + 4 buttons → Welcome box → status → hint → tagline → "Before you start" (heading, text, links, **OK, got it** last) → "Type instead". `styles.css`: OK is a full-width 60px yellow button that scrolls fully clear (`scroll-margin-bottom`), the page has 40px of end room. **Never again once OK'd:** `home.js` hides it before the page draws when `bain:notice` is saved (`html.noticeSeen`). `app.js` OK sets the same flag. The first spoken conversation already marked it (`ai.js`, unchanged). The wrapper uses the default (persistent) WebKit storage, so the flag survives restarts. |
| 2 | Share and Shopping list cut at the right edge | A button's word plus its symbol could be wider than its half of the row (big text, narrow phone). The text spilled past the button and off the screen edge. | `styles.css`: each front button is exactly its column wide. Inside it, the word **drops under the symbol** and wraps between words (`flex-wrap`, `overflow-wrap: anywhere` as a last resort, so it never runs sideways). Estimate: "Shopping" at the largest capped size (24px) ≈ 119px fits the ≈128px button on a 320-wide phone. |
| 3 | "Or type what you want" hidden behind Tap to talk | Same edge clipping as #1: the box sits low in the page, and the page ends right above the talk button. | Typing is now **folded behind its own "Type instead" button** (`aria-expanded`). Only a tap on it opens the box, scrolls it fully into view and puts the cursor there (`menu.js toggleTyping`). Tap again ("Close typing") to fold it. The talk button and captions stay **in flow below the page** (never layered over it), and a thin line marks where the page ends. While typing, the caption bar folds away for room. |
| 4 | A bare "Yeah" said Searching | The turn-by-turn server gets **only the words**, with no conversation history. "yes", "yep", "sure", "yeah yeah" etc. were posted as a search ("Searching…"). A plain "yeah" was dropped as noise, so it could not even answer the phone's own yes/no questions. | New `BAIN_INTENT.bareAck()` (`intent.js`). `turntalk.js`: a bare yes with **no item** is **never posted**. If a yes/no question is really open (repeat-back, type question, delete box, store gate, list / buy walk, helper message, empty-search question, or her last line was a yes/no question), the yes answers it. Her own "Want me to look for red running shoes?" → searches **red running shoes**. "Want to hear more?" → reads the next ones. Otherwise she says **"What would you like to buy?"** and keeps listening (at most once per 6 s, silent if a search is already running). A question counts as answered once he has said anything after it. "yeah, milk" searches milk. The 12 s cap no longer says "Looking for yeah.", and the speculative early search never fires on "yeah yeah". **Live call** (`ai.js`): a `search_products` call whose query is only a yes word is refused before searching, with an instruction to ask what to buy, plus a BARE YES rule in her instructions. |
| 5 | Speaking / Listening text overlaps while changing | The state word lived in **two places**: the talk card ("Speaking…") and the yellow status line ("Listening…", written when the mic went live). They disagreed while she spoke, and the status line (a live region) made VoiceOver say "Listening…" over her voice. | One home for the state word: **the talk card label**. `app.js status()` never writes a bare Listening / Speaking / Searching word into `#status`; it clears the old message instead, as before. `#status` is the single message line: `role=status aria-live=polite aria-atomic=true`, swapped in one write, and the same text is never re-written (no repeat announcement). The card label sits on its own line, clear of the pulsing mic. |
| — | Native wrapper (test copy) | — | `AINShop/ContentView.swift`: logo fallback **10 s → 2.5 s** (comment updated). A tap still hides it at once and starts listening. `project.pbxproj`: `CURRENT_PROJECT_VERSION` **127 → 128** in both Debug and Release. `siteHost` stays `test-ain-shop.natimedwed.workers.dev`. |

Kept from the earlier build-128 work (not touched): buttons visible above the talk button, Search = voice (no keyboard), logo tap = skip + listen, "Hello, <name>", "Keep talking in background" in Menu → Settings.

## Files changed

- `pages/index.html`: `<main>` front reordered (no element removed). The notice's OK is now `class="big noticeOk"`. `#status` gained `aria-atomic="true"`. New `#typeShow` button. `#typeForm` starts `hidden`.
- `styles.css`: new "Build 128, part 2" block at the end (nothing old deleted).
- `home.js`: early `html.noticeSeen`.
- `app.js`: `status()` state-word filter + no duplicate writes; OK handler also sets `html.noticeSeen`.
- `menu.js`: `toggleTyping` ("Type instead"), exported as `BAIN_MENU.toggleTyping`.
- `intent.js`: `bareAck()`.
- `turntalk.js`: bare-yes gate in `handleFinal`, `openYesNo` / `isYesNoQuestion` / `askWhatToBuy` / `answerSaidQuestion`, cap + speculative guards, test hooks.
- `ai.js`: `BARE_YES_RULE` in the instructions, and a bare-yes refusal in `search_products`.
- `tests/test-build128-video2.mjs`: **new** (sections A–F, see its header).
- `docs/BUILD128-VIDEO2-REPORT.md`: this report.
- Wrapper: `ain-shop-ios-wrapper-test127/AINShop/ContentView.swift` and `AINShop/AINShop.xcodeproj/project.pbxproj`.

## Risks / not verified

- **Nothing was run.** There is no iPhone, no VoiceOver and no Safari here. Layout claims are CSS rules plus estimates, not renders.
- **Why the OK button was "half"**: my reading (source order ≠ screen order, plus VoiceOver scrolling a nested scroll area) is an inference from the code, not seen on a device. If VoiceOver still scrolls oddly, the next step is to make the notice a separate screen (a dialog) shown once.
- **Bare yes, new behavior**: speech-to-text sometimes invents "okay" or "yeah" from room noise. Those used to be ignored silently. Now, with no open question, she says "What would you like to buy?" (at most once per 6 s). That is what the brief asked for, but it may feel chatty in a noisy room.
- **Server questions**: the turn server has no history. A yes to one of *its* questions is only understood when her line named the item ("look / search for / find X?") or was "hear more?". Any other yes → "What would you like to buy?". `_worker.js` was not changed.
- **"Type instead"** is an English-only label (no i18n key yet). The busy / limit message "You can still type what you want in the box below" now points at the "Type instead" button rather than an open box.
- **Status line**: "Listening…" no longer appears in the yellow status line at all. The state shows only on the talk card. The status line now shows only real messages.
- **Another Claude session** (files-43) worked in this same folder during this session. It added `voicemode.js`, `smalltalk.js` and `docs/ONE-SOURCE.md`, plus one line in `commands.js`. Those two new scripts are not loaded by `index.html`. It said it had not edited `turntalk.js`, `ai.js` or `intent.js`. My reply could not be delivered (it had already ended), so the two sets of work were not coordinated. Muse should check the combined folder before building.

## How Nati tests (after Muse builds test 128)

1. **Logo**: open the app. The logo should be gone within about 2.5 s even without a tap. Tap it on another open: it goes at once and listening starts.
2. **First-run notice** (to see it again: Menu → Settings → "Delete AIN Shop data on this phone"): with VoiceOver on, swipe right from the top. It should read the greeting, then Search and the four buttons, then later "Before you start", its text, links and **"OK, got it"**. OK must be fully visible when VoiceOver lands on it. Double-tap it. Close and reopen the app: the notice must **not** appear again, not even for a moment.
3. **Right edge**: look at Share and Shopping list, also with large text (Settings → Accessibility → Display & Text Size → Larger Text). Both whole, nothing cut at the right. With big text the word may sit under the symbol.
4. **Typing**: scroll down. You should see a "Type instead" button, not an open box. Tap it: the "Or type what you want" box opens fully, above the talk button, with the keyboard. Tap "Close typing" to fold it.
5. **"Yeah"**: tap talk, wait for the greeting, then say just **"Yeah"**. She must not say Searching and the card must not say Searching. She should say "What would you like to buy?". Then say **"yeah, milk"**: it searches milk. Then say "black skinny", wait for "Black skinny — right?", and say "yeah": it searches.
6. **Status**: while she speaks the greeting and then listens, watch the card: "Speaking… tap to stop" turns into "Listening… tap to stop", with one word at a time and no overlapping text. With VoiceOver on, it should not say "Listening" over her voice.
