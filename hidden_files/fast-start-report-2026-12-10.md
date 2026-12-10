# Fast start — research, build in the test copy, and options to pick

Dec 10, 2026. His words: "Look at other apps see how they do it. Pick up our app."
And: give him several options to fix the slow start, not only one. Nothing here
is live and nothing was pushed to GitHub — this is the report first, as he asked.

## What the video showed (recap)

Tap → mic live ~1 s → 10 s of silence while the native listener waited and
the watchdog handed over → Realtime connect ~4–5 s → tap → live call ~16 s.
The app never spoke once in 51 s. The server did hear him and ran one fresh
search, but fresh searches take 54–70 s, so the 51 s video ended before any
answer could exist. The page itself loads in 0.79 s — page load is not the
problem. The page-side code adds ~0 ms (measured below): the delays are the
silent 10 s wait, the Realtime connect, and the fresh search.

## 1. How other voice apps start instantly

The pattern is the same in all four. None of them cold-starts anything on the
tap, none of them waits in silence, and none of them fetches the answer live
per turn.

| App | How it starts | What the user hears | Time to first feedback |
|---|---|---|---|
| **Siri** | A tiny always-on low-power DNN wake-word detector runs on the phone in 10 ms audio slices — the mic is effectively already listening, so activation feels instant | A short tone / "ding" the moment it wakes | ~1 s total from wake word to listening |
| **Alexa (Echo)** | Wake-word detection runs on-device on a low-power DSP / neural edge chip (AZ2), triggers in ~120 ms; audio is buffered locally and only then streamed | The light ring + a chime the instant the wake word lands | Wake word to first reply ~550–800 ms median; under 700 ms feels instant, past 1,400 ms people start repeating themselves |
| **Google Assistant** | A small on-device hotword model listens continuously without recording; only after detection does audio go to the cloud; newer hardware does on-device hotword + local fulfillment | A chime / the lights the moment the hotword lands | Wake-word detection ~0.24 s; median total ~0.5–1.5 s depending on hardware (0.3–0.6 s on newer on-device hardware) |
| **ChatGPT voice mode** | Full-duplex speech-to-speech over OpenAI Realtime (GPT-Live): no separate turn detector in the audio path, media flow separated from app logic, everything streams | The voice answers as soon as speech ends — no separate "listening" state to wait for | End-of-speech to first audio 300–600 ms typical, <320 ms median; the inter-turn budget is 200–300 ms, >500 ms feels laggy, >2,000 ms and the user hangs up |

What applies to our setup (WKWebView + native listener + OpenAI Realtime):

1. **Warm before the tap, not on it.** All four keep the mic and the model
   warm at all times. Our wrapper already warms the phone's locale at launch
   (Dec 6 fix 1); the page never asked it to warm the app's chosen language,
   and the phone's voice list was never warmed either.
2. **One instant audible confirmation when listening starts.** A beep / chime
   / tone the moment the mic is truly live — not when the tap was taken. All
   four confirm within ~1 s of the trigger.
3. **Never wait in silence.** If the user has not spoken within a few seconds,
   the app says something ("I'm listening", a nudge) instead of sitting quiet
   until a timer fires. Silence is what reads as "broken" to a blind user.
4. **The first answer comes from an index, not a live fetch.** The fast apps
   answer from something already on the device or already indexed; the live
   fetch happens in the background. Our fresh searches bypass the D1 index by
   design and block 54–70 s on live store pages.
5. **A silent failure must be impossible, and diagnosable.** When the greeting
   never sounds, the phone should say something itself — and upload what
   happened, so the next investigation does not have to guess from the outside.

## 2. What I found in our own code (before building)

- **The test copy was behind the live site.** The test copy's `turntalk.js`
  (586 lines) did not have the shared tree's build 110/111 work (1,096
  lines): the mic-live moment (beep/label/timers at mic-live), `onSplashTap`,
  `postWarmLocale`, the Dec 6 barge-in fix, the clarify handling. So options
  A and B below are already live in the shared tree — the test copy simply
  caught up to them. The `ai.js` files diverge both ways: the test copy has
  Dec 2 voice-options work the shared tree lacks, and the shared tree has
  build 108–111 work the test copy lacks. My `ai.js` changes were made in the
  test copy's `ai.js`; the same small patch must be applied to the shared
  tree's `ai.js` at deploy time (patch points listed in §5).
- **The test copy had no `beeps.js` at all** — no beep file, no script tag.
  The shared tree has it (high 880 Hz / 300 ms, low 440 Hz / 300 ms).
- **`ai.js` overwrote `window.BAIN_BEEPS`.** `beeps.js` loads before `ai.js`,
  and `ai.js` line ~1001 replaced the whole object with its own tick
  functions — so `BAIN_BEEPS.prime()` (called by `turntalk.js`) was a no-op
  on the live site. The beeps still played (beeps.js watches the class
  itself), but the prime call did nothing.
- **The 'Ready' prime was untracked.** Both `turntalk.js` and `ai.js` speak
  a volume-0 "Ready" inside the tap to unlock speechSynthesis. It was spoken
  directly, never recorded anywhere — so `conversation.js`'s stuck-utterance
  guard (which only knows about utterances it spoke) could not clear it if
  it stalled. That is the Dec 3 bug class, and the most likely reason the
  handover line never sounded in the video.
- **No echo guard in `handleFinal`.** The app's own lines coming back through
  the speaker could run a turn and disarm the watchdog. (Barge-in already
  had the echo check; the final-transcript path did not.)
- **No greeting watchdog in `ai.js`.** If the Realtime greeting produced no
  audio, nothing ever noticed, and the phone kept no trace of it.
- **No nudge.** The watchdog was a plain 10 s silent wait, then a handover.

## 3. What was built in the test copy (per option)

All changes are in `files/ain-shop-v30-fixed-test/`. General fixes only,
never per-item. Nothing deployed, nothing pushed.

- **Option A — warm at launch.** `turntalk.js`: `warmAtBoot()` runs at bind
  — warms the phone's voice list (`getVoices()`) and posts `warmLocale` for
  the app's language to the wrapper. The wrapper already warms the phone
  locale at launch; this is the missing page side.
- **Option B — beep the instant the mic is truly live.** `beeps.js` copied
  byte-identical from the shared tree into `site/beeps.js`; script tag added
  to `site/pages/index.html` before `ai.js`. `turntalk.js`: the `ai-on` class
  (which fires the beep), the "Listening…" label and the timers moved from
  tap time to the mic-live moment — native `onStarted` and web `rec.onstart`
  both call a new `micLive()` function. The tap now shows "Getting ready…"
  until the mic is live. `ai.js`: the `BAIN_BEEPS` overwrite is now a merge,
  so beeps.js's `playHigh` / `playLow` / `prime` survive.
- **Option C — speak a short line right away.** `turntalk.js`: `micLive()`
  speaks one short line at once — "I'm listening. What would you like to
  buy?" (Hebrew: "אני מקשיב. מה תרצה לקנות?"). The echo guard keeps the app
  from hearing its own line as a search: `isSysLine()` drops a final
  transcript matching the last system line, and it never disarms the
  watchdog. The guard is deliberately narrow — only the exact system lines
  (listen line, nudge) are checked, never an answer the app read back, so
  the person repeating a product name they just heard still works.
- **Option D — spoken nudge, then handover.** `turntalk.js`: the watchdog
  is now two legs — a nudge at 5 s ("Still listening — just say what you
  want to buy."), then the handover at 10 s. Total time to handover is
  unchanged (10 s); no silent stretch is longer than 5 s.
- **Option E — the greeting can never go silent.** `ai.js`: a greeting
  watchdog — if no Realtime audio has played within 5 s of the call
  opening, the phone greets in its own voice and the greeting is asked for
  once more. `conversation.js`: new `notePrime()` — the 'Ready' prime is
  now tracked exactly like a spoken line, so the stuck-utterance guard can
  clear it if it never starts; both `turntalk.js` and `ai.js` prime through
  it. `ai.js` teardown: a call whose greeting never sounded uploads its
  trace (`/api/ai/fail`, key `no-greeting`, no words the person said).
- **Option F — fresh searches from the D1 index first. NOT built in this
  run.** It is a search-pipeline change (the v45/v46 lane), not a voice
  change. Caveat: items with thin D1 coverage (bras, baby bottles — the
  v46 baby-feed load added only ~12 real bottles) will not improve from the
  index alone.

## 4. Measured timings (test copy)

Page-side code adds essentially nothing — the delays are the native engine
starting (~1 s, wrapper side, already measured) and the network.

- Tap → `start()` returns: **0.40 ms**. `onStarted` → mic-live done: **0.19 ms**.
- Tap → mic live → beep + "I'm listening": **~1 s** (the native engine's
  own start time, unchanged).
- Nudge at **5,000 ms**, handover at **10,000 ms** (verified by the tests).
- Live call after handover: ~4–5 s connect (unchanged), greeting watchdog
  5 s after the call opens.

## 5. The options — pick any, they stack

| Option | What it changes | How fast the start gets |
|---|---|---|
| **A — Warm at launch** | Warms the app's language on the phone and the voice list before the first tap | First tap ~0.5–2 s faster on a cold start; later taps unchanged. Small, cheap. Already live in the shared tree (build 110); the test copy just caught up. |
| **B — Beep the instant the mic is truly live** | Adds beeps.js to the test copy; the high beep fires when the mic reports live, the low beep when it stops; fixes ai.js overwriting BAIN_BEEPS | Beep at ~1 s after tap, and it means "listening now" (before, the test copy had no beeps at all). Certainty, not seconds. Already live in the shared tree (build 110). |
| **C — Speak "I'm listening" at mic-live** | The app speaks one short line the moment the mic is live; its own lines can never run a turn or disarm the watchdog | First spoken word ~1 s after tap (was: never in 51 s). The user speaks ~2–3 s sooner, so the 10 s watchdog almost never fires. Biggest perceived-speed win for the least code. |
| **D — Nudge at 5 s, handover at 10 s** | The watchdog speaks a nudge at 5 s, then hands over at 10 s | Worst case unchanged (~16 s to the live call), but no silent stretch longer than 5 s. The 10 s of silence becomes: line at 1 s, nudge at 5 s, handover at 10 s. |
| **E — Greeting watchdog + tracked prime + trace upload** | The greeting can never go silent (phone greets in its own voice if no Realtime audio in 5 s, one retry); the 'Ready' prime is tracked so a stuck prime can't block later lines; a greeting failure uploads its trace | Tap → first word in the live-call path ≤ ~10 s worst case (was: never). Fixes the silent-speech bug class instead of working around it. |
| **F — Fresh searches answer from the D1 index first** | Fresh searches serve index results in seconds, then re-check prices live in the background (the v45 index-first path, extended to fresh) | Tap → results ~10–15 s total (was 70 s+). Biggest end-to-end win. NOT built here — needs the search lane; thin-coverage items (bras, bottles) need their feeds loaded first. |

Combined (A+B+C+D+E): tap → beep + "I'm listening" at ~1 s; the user
speaks; if he doesn't, nudge at 5 s, handover at 10 s, live call ~15–16 s,
greeting guaranteed by ~21 s worst case. With F as well: results in ~10–15 s.

## 6. Tests (test copy only)

- `tests/test-beeps.mjs` — **12/12** (new: WAV headers, pitches, state
  changes, silenceNext, on/off).
- `tests/test-turntalk-native.mjs` — **28/28** (was 24; new: boot warm,
  no beep before mic-live, listen line at mic-live, echo dropped, nudge
  at 5 s).
- `tests/test-turntalk.mjs` — **33/33** (was 30; new: tracked prime,
  Getting-ready label, mic-live beep/line).
- `tests/test-turntalk-browser.mjs` — **cannot run here** (needs a Chrome
  debugger; environment limit, not a failure).
- `tests/harness-509.mjs` — **496/509**, the same 13 known Section C
  failures (C18–C21, C27–C28, C61–C64, C71–C72, C78). Unchanged.
- Searchcore suites — **233 checks, 0 failed** (budget 15, cache 8,
  country 25, feed 37, nodeless 18, partners 19, plural 27, verdict 84).
- `tests/test-humanvoice.mjs` — **0 fails** (conversation.js change safe).

## 7. Files changed (test copy only — nothing deployed, nothing pushed)

- `site/beeps.js` — new, byte-identical copy from the shared tree.
- `site/pages/index.html` — script tag for beeps.js before ai.js.
- `site/turntalk.js` — 586 → 685 lines (micLive, nudge watchdog, echo
  guard, tracked prime, warmAtBoot, onStarted wiring).
- `site/conversation.js` — 429 → 449 lines (notePrime).
- `site/ai.js` — 1,472 → 1,508 lines (notePrime routing, BAIN_BEEPS
  merge, greeting watchdog, no-greeting trace upload).
- `tests/test-beeps.mjs` — new. `tests/test-turntalk-native.mjs`,
  `tests/test-turntalk.mjs` — extended. `tests/harness-509-results.json`
  — regenerated by the run.

Deploy notes for the parent: the turntalk.js / conversation.js changes
mirror cleanly onto the shared tree (the shared tree already has its own
micLive — the new bits there are the listen line, the nudge, and the echo
guard). The ai.js changes must be applied to the shared tree's ai.js
separately: primeSpeech → notePrime routing, the BAIN_BEEPS merge, the
greeting watchdog in `opened()` + the `output_audio_buffer.started` clear +
the teardown upload. beeps.js is already in the shared tree.

## 8. Not done in this run

- No deploy to the live site, no GitHub push (his rule: report first).
- No App Store submission, no new sign-ups, no spending.
- Option F (D1 index-first for fresh) not built — search lane.
- The split-D1 load was not touched.
- The browser suite (test-turntalk-browser.mjs) needs a real Chrome and
  was not run here.
