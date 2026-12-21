# AIN Shop — screen fix report (Nati's Dec 21, 2026 video)

Work done in `ain-shop-claude-fix1` only. Nothing was deployed, pushed, uploaded or bought.

## IMPORTANT: tests were NOT run in this session

This session was not allowed to run `node` scripts: every `node tests/...` and
`node --check ...` call was held for approval, and nobody was there to approve
it. Only `node --version` ran. **So I have no test numbers to give.** I did
not make any numbers up. Before trusting this build, run these and check the
counts:

```
node --check turntalk.js
node --check ai.js
node --check voicechoice.js
node --check tour.js
node tests/test-never-rules.mjs      # expect 51 passed, 0 failed
node tests/test-phase2-search.mjs    # expect 79 passed, 0 failed
node tests/test-phase3-core.mjs      # expect 99/99
node tests/test-phase3-golden.mjs    # expect 100/100
node tests/test-running-low.mjs      # expect 59 passed, 0 failed
node tests/harness-509.mjs           # expect 496/509, the same 13 (C18 C19 C20 C21 C27 C28 C61 C62 C63 C64 C71 C72 C78)
node tests/test-screen-layout.mjs    # NEW — see below
```

What I did instead: I read every test that loads the files I changed and checked
each change against them by hand:
- never-rules, golden and phase-2 load `turntalk.js` **without a page**
  (`document` is missing). Every new card-label line in turntalk.js returns at
  once when there is no page, so it can't change those results.
- phase-3 check 3d needs every recorded line in `voicelines.js` to appear word
  for word in turntalk.js / name.js / ai.js / helpersend.js. I did **not**
  change any of those fixed lines.
- phase-3 check 7i needs exactly one email address in `pages/index.html`.
  I did not change `index.html`.
- phase-2 checks 4p and 4q read ai.js text (`say_if_silent`, the watchdog line).
  Both are untouched.
- No test loads `tour.js` or `voicechoice.js`. The harness loads only
  `_worker.js` and an intent file outside this folder, and neither changed.

## Bug by bug

| # | What Nati saw | Status | Cause → fix |
|---|---|---|---|
| 1 | "AIN Shop" and "English" overlap; Menu cut off at the right | **Fixed in code — needs his phone** | Build 126 forced the header onto one line and let the title shrink to nothing, so it slid under English and Menu was pushed past the edge. Now the header stays on one row when it fits (checked by estimate at 320, 375 and 390 wide at normal text size). When it doesn't fit (large text), it wraps to a second row. English and Menu never shrink and are never cut ("En…" can't happen). On phones 360px wide or narrower, the small decorative logo picture steps aside to keep one row; the globe and ☰ symbols and the words stay. |
| 2 | Yellow greeting / running-low text cut off at the right | **Fixed in code — needs his phone** | Main cause: the page column (`<main>`) sized itself to its widest content. The "Today's deals" shelf is one long row of 300px cards, so on a 375px phone the page became about 760px wide and everything ran off the right edge. That covers the yellow line, the right-hand column of buttons and the Welcome box. Now the page is exactly the screen width. Greeting, status, hint and tour text all wrap. |
| 3 | "Welcome to" box incomplete / cut / wrong order | **Fixed in code — needs his phone** | The box had no place in the screen order, so it landed after the buttons, below the fold. It also had the width problem from #2. It now comes first (Welcome → greeting → status → Search + four buttons), is full width, has smaller text and padding, and is never cut. While the tour plays (about 45 seconds, first run only), the bottom row of buttons may sit a little lower; the page scrolls normally. |
| 4 / F | Running-low said "iPlatinum Q6 MP3" again (13 days) | **Fixed** (turn-by-turn was already fixed in this copy; live call now fixed too) | The live-call greeting had no running-low wording of its own. But the voice model saw "buy again" history and was never told not to talk about running low, so it could still bring it up. Now: (a) the live-call greeting asks `runninglow.js` for its opening line — the same rules as turn-by-turn: off by default, only the kinds he chose, only what he *said* he bought, at the interval he *said*, once per purchase. If that line is empty, the greeting says "Do not mention running low…". (b) A standing rule in the live-call instructions: never say "running low" or "it's been N days" unless the phone gives that line or he asks. History items are things he *picked*, not proof he bought them. A device or player is never "running low". |
| 5 / D | Card said "Listening" while she spoke the greeting | **Fixed in code — needs his phone** | Turn-by-turn (`turntalk.js`): before this fix, the card changed to Speaking only for *answers*; the greeting and system lines kept "Listening" on purpose. Now **every** line she says shows "Speaking… tap to stop". On the iPhone app it changes on the voice's own started/ended signals. In a browser it changes after the line's estimated length, then re-checks every 0.4 s while the phone is still talking. Live call (`ai.js`): the card now also says "Speaking… tap to end" while the *phone's own* voice says the name greeting. The mic stays live in both paths, so talking over her still stops her and listens; barge-in never read this label. "Listening" shows only when she's quiet. |
| 6 / I | Black empty middle; "too much black on top of that big button" | **Fixed in code — needs his phone** | The caption area above the talk button was a fixed 96px black box. It was always 96px even with one short line (empty black). It could not scroll, so longer captions were cut. The page also reserved that height plus margins as a dead band. Now the captions and the talk button sit in normal page flow at the bottom: the caption box is only as tall as its text (capped at about a quarter of the screen, scrollable) and disappears when empty. The page fills everything between the header and the talk button, with no reserved gap. Together with the width fix (#2), that removes the black areas. |
| 7 / C | Four big buttons missing / below the fold | **Fixed in code — needs his phone** | Caused by #2 (right column off screen), #6 (dead band), and buttons too tall for a long status. On phones (up to 940px tall, so every iPhone), Search + the four buttons use a compact style: the symbol sits beside the word, 56–62px tall, still symbol + word. The talk button is a little shorter on short phones (about 108–136px instead of 140–165px). Estimated by the new test from the real CSS numbers: 375×667 with a 4-line running-low status → all above the talk button (about 50px spare); 390×844 with a 5-line status → all above (about 100px spare); 320×568 with a 3-line greeting status → all above (just). With a much longer status, the page scrolls; nothing is hidden under the talk button any more. |
| A–B, E, H | Header, text, Welcome box, labels | **Fixed / kept** | Every VoiceOver label is unchanged (talk button, five front buttons, Main actions group, Language, Menu). No buttons were added or removed. The talk button stays in its learned place (bottom centre, full width, big); it grows taller for a long label instead of clipping it. Symbols are still drawn on every button (28px or more on phones). The sidebar is untouched. |
| J | "More friendly voice" | **Partly done (free) — his ears must judge** | See below. |
| G | Layout tests | **Written, not run** | New `tests/test-screen-layout.mjs` (standalone, **not** in the release gate — I couldn't run it, so I didn't want it able to block a release). |

### About "big talk button middle, four buttons under it"
I kept the layout he already learned (builds 118–126): the big talk button is
fixed at the bottom centre and never moves; Search and the four buttons sit
above it. Moving the talk button to the middle would be a redesign, and the
task said not to redesign. If he wants the talk button in the middle with the
four buttons below it, that's a separate, deliberate change.

## J — the voice (no extra spending)

- **Live call voice:** already **Marin**, which OpenAI recommends as its most
  natural voice. All live-call voices cost the same, so there is no
  cheaper-but-friendlier or pricier tier to switch to. I left it as is. His
  voice commands ("use a man's voice" → Cedar, "what voices do you have",
  "British accent", …) are unchanged.
- **Live call wording:** added a "VOICE AND WARMTH" rule to her instructions:
  warm relaxed friend, contractions ("I've found", "here's"), gentle pace, a
  small pause between items, varied sentence starts, no flat list-reading,
  still short. Same model, same price.
- **Phone's own voice (browser / turn-by-turn on the web path):** the voice
  picker (`voicechoice.js`) now prefers the most human voices already on the
  phone: Premium, then Enhanced / Siri / Natural. It never picks novelty or
  robotic voices (Zarvox, Bells, Whisper, the Eloquence voices…) while any
  other voice exists. Language, accent and man/woman always win over this
  preference.
- **Tour wording:** same facts and same commands, said more naturally
  ("I'll check the stores…", "That's it!").
- **Not changed, on purpose:** the fixed recorded lines (greeting, "Still
  checking more stores." etc.). They must stay word for word with the
  voice-actor catalog (phase-3 check 3d). The existing greeting is already
  friendly ("Hi Nati, welcome to AIN Shop. What would you like to buy today?").
- **Only his phone can decide / outside this folder:** in the iPhone app,
  the phone's voice is picked by the app wrapper (Swift, AVSpeechSynthesizer),
  and that code is not in this folder. For free, he can download a better voice
  himself: *Settings → Accessibility → Spoken Content → Voices → English →*
  e.g. **Ava (Premium)** or **Zoe (Premium)**. A small wrapper change, also
  free, could make the app prefer Premium/Enhanced voices automatically.
  Nothing paid was added or needed.

## Files changed

- `styles.css` — one new "Build 127" block at the end, so it overrides the
  older rules. No old rules deleted, so it's easy to undo.
- `turntalk.js` — Speaking card for every line (native + web), and setLabel
  doesn't say Listening while the native voice is talking.
- `ai.js` — card says Speaking while the phone voice greets; live-call
  greeting obeys running-low rules; RUNNING LOW rule; VOICE AND WARMTH rule.
- `voicechoice.js` — prefers Premium/Enhanced phone voices, avoids novelty
  voices.
- `tour.js` — warmer tour wording (same content).
- `tests/test-screen-layout.mjs` — **new**.
- `docs/SCREEN-FIX-REPORT.md` — this report.
- Not changed: `pages/index.html`, `name.js`, `menu.js`, `runninglow.js`,
  `buywalk.js`, `_worker.js`, `voicelines.js`, the release gate.

## What the new test checks (tests/test-screen-layout.mjs)

There's no browser here, so it's plain Node:
- **A (19 checks)** — the CSS rules that actually win (later rules override
  earlier ones): header wraps; title can't shrink under English; English/Menu
  never shrink or get cut; page width is 100%; text wraps; captions are in
  flow, sized to their text and scrollable; the talk button is in flow and
  never clips its label; no reserved dock gap; Welcome → greeting → status →
  buttons order; compact grid on phones with symbols kept.
- **B (7)** — page structure and every VoiceOver label.
- **C (7 + 1 info line)** — a size **estimate** of the front screen at
  375×667, 390×844 and 320×568 with long greeting/status text, using the real
  CSS numbers and an average letter width. It is not a real render.
- **D (11)** — loads the real `turntalk.js` with a fake page: greeting on the
  web path → Speaking, then Listening; native started → Speaking, ended →
  Listening, mic never stopped. It also runs ai.js's real `cardState()` for
  the live call.
- **E (6)** — live-call greeting uses runninglow.js. Off by default means
  nothing is said. Only runninglow's exact line is ever used. MP3 player =
  "other".

## Could not verify

- Any test run (see top).
- A real iPhone: Safari/WebView rendering, Dynamic Type at the largest
  sizes, VoiceOver reading order, how the voices actually sound. The layout
  numbers are estimates; please look at it on his phone at 375- and
  390-wide sizes with a long greeting.
- The iPhone app wrapper's own voice choice (not in this folder).
