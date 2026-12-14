# Native iOS listener fix — Dec 12, 2026 (build 113)

Status: web side LIVE (deploy `1e0d3a56ee5945eebbfb2b211baeb532`,
2026-12-13T02:04:57Z; live turntalk.js verified containing `native-diag`).
Swift side pushed to GitHub, build bumped to 113 — Codemagic/TestFlight
build still to run (needs the live browser; email-code sign-in may need
the user). Nothing submitted to the App Store. NOT called fixed until
the user tests on his phone.

GitHub: commit `04173c34dac388eb5bbaa9588f2fb1eaeb5a7b5a` (10 files),
sync record 95 → 96. Remote markers verified for WebView.swift,
turntalk.js, ai.js.

## What was actually wrong in the code (ranked causes checked)

1. **Wrong preset — REFUTED for the analyzer path, FIXED anyway.**
   Code already used `.progressiveTranscription` (volatile streaming).
   But it was `SpeechTranscriber`, which ignores contextual strings,
   and there was no silence endpointing/finalize except on stop.
   Now: `DictationTranscriber .progressiveShortDictation` +
   contextualStrings + own ~1 s silence endpoint → finalize.
2. **Buffers never reach recognizer — CONFIRMED plausible, FIXED.**
   Tap was installed with `inputNode.outputFormat` read BEFORE the
   audio-session flip to recognition mode (stale format), converter
   failures counted but only reported at 25 with no levels/timings,
   result-stream errors swallowed (`catch {}`), `.measurement` mode
   stripping gain (near-silent speech). Now: session first, tap
   format nil, `.default` mode, every buffer metered (RMS), every
   conversion/result/analyze error logged with domain+code.
3. **Model assets — CONFIRMED gap, FIXED.** Warm-up deliberately never
   downloaded the model; missing assets → silent fallback to
   SFSpeechRecognizer with no diagnostics. Now warm-up downloads at
   launch (serialized), `prepareToAnalyze`, model lingering;
   recognizer `requiresOnDeviceRecognition` only if supported.
4. **Audio-session contention / doubling — CONFIRMED, FIXED.**
   Greeting spoken in native phase AND again as local greet in the
   live call; greet watchdog stood down on an optimistic flag;
   handover line swallowed by the session flip; low+high beeps
   overlapped. Now: greeted flag suppresses second greeting,
   greetHeard only on actual speech start, watchdog one path at a
   time, handover line finishes before toggle, low beep delayed/
   cancelled on restart. One AudioCoordinator owner state in Swift.

## Changes
- `WebView.swift`: Diag counters + snapshots (auth, locale, assets,
  preset, session/route, tap format, buffers/yielded, convert
  failures+first error, maxRMS, first-buffer/speech/partial/final
  ms, error domain+code) emitted to page; DictationTranscriber
  progressive preset; prewarm download+prepare; session-first tap
  (format nil); RMS endpointing (~1 s silence → finalize → onEnded,
  page restarts, no re-greeting); deaf detection (speech 3 s, zero
  partials → `native-deaf` error at once, not 10 s silence);
  recognizer contextualStrings + on-device only if supported.
- `turntalk.js`: onDiagnostic → upload to `/api/ai/fail`
  (`key=native-diag`, no transcript text); dead-native codes go
  straight to live call; handover line spoken to completion before
  toggle; greeted flag; onEnded restart.
- `ai.js`: no second greeting after native greeting; local greet
  confirmed-started before watchdog stands down; watchdog single-path.
- `beeps.js`: low beep 400 ms delay, cancelled on restart (no dual tone).
- Test copy site files synced for turntalk/ai/beeps; tests updated
  for handover timing + beep delay, dual-tone check added.
- Build 112 → 113 in both project.pbxproj locations.

## Tests
- 509 harness: **496/509** (unchanged). v36: 75/75. verify-shared: pass.
- turntalk-pausebeep 50/50, interrupt 38/38, ack 15/15,
  conversation 53/53, beeps 13/13, name 56/56,
  turntalk-native 28/28, turntalk 33/33.
- Swift: NOT compiled here (no Mac/iOS SDK). New API surface to watch
  in Codemagic log: `DictationTranscriber.supportedLocale`,
  `SpeechAnalyzer.Options(modelRetention:)`, `AnalysisContext`
  contextualStrings + `analyzer.setContext`, `analyzer.start(
  inputSequence:)`, `finalizeAndFinishThroughEndOfInput()`.

## User test (after TestFlight build 113 clears)
1. Open app, tap logo once, say one thing ("red shoes"). She should
   greet once, beep high once, hear him, answer.
2. Say a second thing without tapping (endpoint restart).
3. 20 taps in a row, including right after the greeting.
4. If she still doesn't hear: she should say the handover line out
   loud within ~3 s of his speaking and switch to the live call —
   and the native-diag trace on the server will name the stage.

## Build 113 compile fix (Codemagic #27 → rebuild)
Codemagic build #27 (Xcode 27.2, commit e26d678) FAILED SwiftCompile,
nothing uploaded. One error: WebView.swift:1475
`SpeechAnalyzer.Options(modelRetention:)` missing `priority:` —
init is `init(priority:modelRetention:)`. Fixed with
`priority: .userInitiated`. Two Sendable-capture warnings (wake-restart
Task and results-task catch hopping back to the listener queue) fixed
properly with a WeakListener weak-reference box (weak reads are
runtime-synchronized; state touched only on the serial queue); same
pattern applied to the analyze-task catch. Build stays 113 (never
uploaded). Tests re-run: 509 harness 496/509, v36 75/75,
verify-shared pass, pausebeep 50/50, interrupt 38/38, ack 15/15,
conversation 56/56, beeps 13/13, name 56/56, turntalk-native 28/28,
turntalk 33/33.

## Build 114 — zero-buffer fix (Dec 13, 2026, ~1:07 AM EST, user: "Fix now")

Build 113 test failed the same way (~10.5 s Listening, Connecting, no
answer), but the native-diag trace named the stage: preset/auth/assets
all correct, session PlayAndRecord, tap 48000Hz/1ch — and buffers=0,
yielded=0, maxRMS=0, firstBufferMs=-1. Four attempts that night all
buffers=0. Deaf detection never fired (keys on speech RMS; no buffers
= no RMS). Greeting once but ~4.4 s after the beep; beeps clean; no
doubling. supportedLocale wandered en_CA → en_US → en_AU.

Changes:
- `WebView.swift` zero-buffer watchdog (turn sessions): buffers==0 at
  1.5 s → restart engine once (stop → session re-assert → tap → start,
  same generation, no page flicker); still 0 at 3 s → diag stage
  `zero-buffer`, error `native-zero-buffer`, page speaks the handover
  line and switches to the live call. Deadlines don't slip on restart.
- Configuration-change observer: AVAudioEngine stopped itself (session
  flip under it) → restart at once. Restarts capped at 3/session,
  1 s debounce. Wake-restart serial guard so a replaced engine's
  completion can't tear down the fresh one.
- Mic contention: no WebRTC getUserMedia warm-up exists in web code
  (checked) — the contenders are WebKit TTS/beep playback flipping the
  shared session and our own speaker override. Speaker override now
  suppressed while the native listener owns the mic
  (`micIsOwned`), re-applied when listening ends.
- Diag stage logging: engineRunning at summary/handover, sessionError
  (setCategory/setActive failures were swallowed), interruptions +
  routeChanges counts, configChanges, restarts, watchdog outcome,
  pinnedLocale. Session snapshot shortened (prefixes stripped) —
  build 113's entry was cut mid-value by the server's 80-char cap.
- Locale pinned: bare "en" → en_US (phone region when it matches,
  else fixed default); warm-up and tap share the pinned key, so
  warmed assets match the resolved locale every tap.
- Greeting 4.4 s late — cause: silent 'Ready' prime queued ahead of
  the greeting in speechSynthesis; stuck guard only cleared it at the
  next speak() after 1500 ms. Fix in conversation.js (shared + test
  copy): prime marked, cleared at once when a real line speaks; plus
  a 1.2 s start watchdog that clears + re-speaks a stuck line once.
- `turntalk.js`: `native-zero-buffer` is proven-dead (straight to live
  call, handover line spoken); diag trace ordered key-fields-first,
  `zero-buffer` stage uploads.
- `_worker.js` cleanFail: per-entry cap 80 → 220, total 2500 → 4000.
- Build 113 → 114 in both project.pbxproj locations.

Tests: 509 harness **496/509** (unchanged), v36 75/75, verify-shared
pass, pausebeep 50/50, interrupt 38/38, ack 15/15, conversation
57/57 (56 + prime check), beeps 13/13, name 56/56, turntalk-native
35/35 (28 + 7 zero-buffer checks), turntalk 33/33. Swift not compiled
here — Codemagic is the compile test. New API surface: none beyond
Foundation/AVFoundation basics (DispatchWorkItem, notification
observers, string-named config-change notification).

Website deploy needed (parent): shared web turntalk.js +
conversation.js + _worker.js. TestFlight only; not called fixed until
the user tests build 114 on his phone. If she still can't hear: the
handover should now land at ~3 s, and the trace will carry
engineRunning/sessionError/configChanges/interruptions/routeChanges.

## Build 114 website deploy (Dec 13, 2026, ~1:28 AM EST)
Deployed to ain-shop.natimedwed.workers.dev, deployment
9e3669a7d6d44dbb905171bfe811241c (modified 2026-12-13T06:28:37Z).
Assets: exactly 2 buckets (turntalk.js a2a102e2…, conversation.js
e16be482…), upload HTTP 201. Worker bundle rebuilt with esbuild
(--bundle --format=esm --keep-names --sourcemap) from shared
_worker.js, sha256 4b50dcb8a76ed2670f30d7aa7d64eed595721ff9c386684590bdbc04991e9196,
347,853 bytes; diff vs live v48 bundle is ONLY cleanFail caps
80→220 / 2500→4000 (+ path comments), so no minification was needed:
gzip+base64 129,272 chars, arguments-json 130,771 bytes, 301 bytes
headroom under the 131,072 limit. Driver: deploy-build114.py;
manifest backup manifest.pre-build114.json; old bundle kept as
_worker.bundle.pre-build114.js; _worker.bundle.d1.js now = b114.
Verified live: homepage HTTP 200 (title "AIN Shop · Shop by voice");
/turntalk.js and /conversation.js byte-identical to shared (sha256
match), native-zero-buffer present; live worker bundle fetched back
via connector, sha256 matches 4b50dcb8…, cap220/cap4000 present, old
80 cap gone.

## Build 115 (Dec 13, 2026 evening — user approved ~5:13 PM EST)

Build 114 test (Dec 13 afternoon, 4 attempts) still failed: 3 attempts
delivered 8 buffers (~0.68 s, firstBufferMs ≈1384–1392) just before the
one-shot 1.5 s zero-buffer check, then the engine died
(engineRunning=false, interruptions=2, routeChanges=4, no
configChanges, no sessionError) and nothing restarted it — ~10 s of
silence again. 15:55 attempt: watchdog restart worked, audio flowed at
speech-level RMS, analyzer gave zero partials in ~3 s of speech → deaf
handover at 5.5 s. Greeting once but ~3.85 s after the beep, merged
with the 5 s nudge; handover line swallowed. Store exclusion did not
exist ("search again, don't include Amazon" returned empty; scope()
forced Amazon back in).

Fixes:
1. Continuous buffer-flow watchdog (Swift): ticks every 500 ms in turn
   sessions; no buffer for >1 s (clock from last buffer / engine start /
   last restart, whichever latest) → restart engine (bypass debounce,
   cap still 3/session); still dead after 2 watchdog restarts or >4 s
   from listen start → diag stage flow-dead, error native-flow-dead,
   page speaks handover + live call. Healthy flowing buffers (even
   silence) never trip it. Covers burst-then-die.
2. Restart on interruption-ended and route-change (the events that
   actually fire), only when engine stopped or flow stale >1 s;
   healthy engine untouched.
3. System lines spoken natively: greeting, nudge, handover, name
   lines, wake-word lines go through AVSpeechSynthesizer with
   usesApplicationAudioSession=true (same session the listener owns,
   mic stays live, barge-in preserved), tracked by id via onSpeech
   started/ended/cancelled. No WebKit TTS while native owns the mic.
   Nudge defers while greeting is speaking (no merging). Handover
   toggle waits for the line's ended event (5 s cap) — old poll
   toggled at 600 ms before WebKit TTS had even started, swallowing
   the line. Answers/ack/goodbye stay WebKit speak() (flow watchdog
   is the safety net). No bridge (browser): old path unchanged.
4. Analyzer zero-partials: results-stream clean end logs
   resultsEnded=clean (errors already logged resultsError); deaf on
   the analyzer now tries legacy SFSpeechRecognizer once
   (deafFallback=legacy-recognizer) before the live call.
5. Store exclusion end-to-end: exclude_stores + all_stores in
   search_products schema + prompt line; stores.js scope() never
   re-imposes an excluded active store; worker filters every path
   (processSearchResults, index candidates, feed items, cached/
   remembered lists, shared memory, Walmart leg, deep-search domains,
   open-search prompt, cache + month-memory keys); turnvoice args +
   cleaning. Test: earbuds excluding Amazon returns Walmart/Target.
6. Build 114 → 115 in both project.pbxproj locations.

Tests (all green): 509 harness 496/509, v36 75/75, verify-shared pass,
pausebeep 51/51, interrupt 38/38, ack 15/15, conversation 53/53
(deploy) + 57/57 (v30), beeps 13/13, name 56/56, turntalk-native
41/41, turntalk 33/33, store-exclusion 22/22 (new). Swift not compiled
here — Codemagic is the compile test. New API surface:
AVSpeechSynthesizer/AVSpeechUtterance/AVSpeechSynthesisVoice +
delegate (AVFoundation, already imported).

Website deploy needed (parent): shared web turntalk.js, ai.js,
stores.js, app.js, turnvoice.js, monthmemory.js, _worker.js.
TestFlight only; not called fixed until the user tests build 115 on
his phone. If she still can't hear: handover should land by ~4 s and
the trace will carry lastBufferMs, watchdog flow-restart/flow-handover,
interruptions/routeChanges, deafFallback, resultsEnded/resultsError.

## Build 116 — speculative search while speaking + turn cap (Dec 14, 2026)

Approved Dec 14 ~8:30 AM EST ("Yeah"): start searching while he speaks,
whole picture correctly and faster, plus turn cap. Research:
~/workspace/research_notes/chatgpt-voice-streaming-20261214-1328/report.md
(ChatGPT voice is native speech-to-speech; what we copy is the overlap —
Alexa/Google prefetch + LiveKit preemptive generation pattern).
Build 115 test evidence (Dec 13 evening): mic flows, words recognized,
search ran (dog bow tie) — but turns ran 10–45 s because speech kept
arriving and silence-endpointing never triggered; no answer heard. Two
silent turn-start deaths (engineStartError 'what', sessionError '!int').

1. Speculative search on stable partials (turntalk.js + _worker.js):
   native/web interim partials feed a stable-prefix tracker (common word
   prefix across updates). When the cleaned prefix has ≥2 content words
   and is unchanged for 300 ms, one read-only speculative POST
   /api/shop/search {speculative:true} fires; generation-numbered,
   abort/replace on material change, max 3 attempts/turn, none past
   10 s of speech. Server speculation uses ONLY cheap paths (cache,
   month memory held as-is, shared memory, D1 index-first) — never live
   AI search, never search caps/budget, never popularity counting; thin
   index = clean miss. Results are NEVER spoken/shown from speculation.
   On the final, postTurn sends speculative_query hint only on exact
   content-word match; server counts spec_hit/spec_miss in usage_day and
   answers from the warmed cache, composing speech as always. Changed
   or superset sentence discards and searches normally.
2. Completeness-aware endpointing (Swift Diag.meter + JS mirror):
   latest partial classified complete/incomplete/unknown (trailing
   and/for/with/the/um/size… = incomplete). Silence needed: 0.5 s
   complete, 2.5 s incomplete, 1.0 s unknown (was flat 1.0 s).
   Diag snapshot carries endpointReason + completeness, never text.
3. Hard turn cap: Swift meter finalizes at ~12 s speech span on a
   0.3 s micro-pause, 15 s unconditionally. Page backstop: partials
   flowing 12 s with no final -> native {action:"finish"} (new bridge
   action -> finishTurn -> endpoint finish), spoken progress line, and
   if no final lands in 2 s the turn runs on the heard words; late
   native final for same words is deduped. Session/context kept.
4. Turn-start failure: runTurnStart retries launchEngine once after
   500 ms (diag turnStartRetry=1); still failing -> existing
   no-listener-available error -> page speaks handover + live call.
5. Build 115 → 116 in both project.pbxproj locations.

Tests (all green): 509 harness 496/509, v36 75/75, verify-shared pass,
pausebeep 51/51, interrupt 38/38, ack 15/15, conversation 57/57,
beeps 13/13, name 56/56, turntalk-native 41/41, turntalk 33/33,
store-exclusion 22/22, speculative-search 50/50 (new: stable/debounce,
cancel-replace, attempts cap, never-speak, final-match hint, discard,
completeness, cap backstop + dedupe, server/Swift source guards).
The cap test caught a real bug: dedupe armed before the cap's own final
blocked it — fixed (arm after). Swift not compiled here — Codemagic is
the compile test. New Swift surface: CharacterSet.alphanumerics.inverted
components, Task.sleep(nanoseconds:), Set<String> literal — all standard.
finishTurn reads _lastEngineName directly (already on listener queue;
lastEngineName queue.sync would deadlock).

Website deploy needed (parent): shared web turntalk.js, _worker.js only.
Codemagic build needed for Swift + build number. TestFlight only;
nothing to the App Store; not called fixed until the user tests build
116 on his phone with no Muse call running (tap once, full sentence,
second thing without tapping, repeated taps).

## Build 116 website deploy (Dec 14, 2026, ~8:42 AM EST)
Deployed to ain-shop.natimedwed.workers.dev, deployment
3c41cfe4617a4c7e954fc35b535f03f7 (modified 2026-12-14T13:42:43Z).
Assets: exactly 1 bucket (turntalk.js bc098c26…, 96,822 bytes), upload
HTTP 201. Worker bundle rebuilt with esbuild (--bundle --format=esm
--keep-names --minify --sourcemap) from shared _worker.js, sha256
6411ba1b9a1a19d76f7fd514fd385313faacd3c31757fd680259b3494c9fcd8b,
238,531 bytes; gzip+base64 108,540 chars, arguments-json 110,070
bytes, 21,002 headroom. Driver: deploy-build116.py; manifest backup
manifest.pre-build116.json; bundle _worker.bundle.b116.js.
Verified live: homepage HTTP 200; /turntalk.js byte-identical to
shared (sha256 bc098c26…), specNotePartial + speculative_query
present; PUT response spec=true, excl=true; live search "red shoes"
HTTP 200 in 4.8 s, 98 products, source feed_index, 0 cents;
speculative POST 200 in 0.59 s, 98 products from cache, 0 cents.
Codemagic build for head 6c40650 still to start (live browser;
email-code sign-in may need the user). TestFlight only; not called
fixed until the user tests build 116 on his phone, no call running.

## Build 117 (Dec 14, 2026, approved ~3:38 PM EST)
Build 116 phone test (no call running): mic works, turns close in
2.9–6.8 s, but every turn endpointed silence-complete at 0.5 s and
sentences were chopped into garbled searches ("black skinny slim
skinny slim", "skinny skinny"); two voices alternated (native system
lines vs WebKit answers) interrupting each other; re-listen heard her
own answer and answered herself (6 finals in 30 s); one turn-start
death after the 500 ms retry ('!int') with no live-call handover in
records. Kitchen faucet search worked end to end. Speculation
spec_miss=1, spec_hit=0 (finals were fragments; no harm shown).

Fixes:
1. Endpointing: complete-silence 0.5 s → 0.9 s; a partial is
   "complete" only with >= 3 content words, a known shopping noun
   ("red shoes", "kitchen faucet"), or a lone command word ("yes",
   "stop"); fragments default to incomplete (2.5 s). Same rule in
   turntalk.js completeness() and Swift Diag.completeness(). Hard cap
   kept 12 s micro-pause / 15 s unconditional.
2. Echo guard: re-listen deferred while she is speaking, restart at
   speech end + ~300 ms (nativeSpeechEvent wakes the waiter; tap
   still restarts at once); finals matching a line she just spoke
   (recentSpoken, ~20 s) are dropped — near-identical, a large chunk
   of a longer line, or the repeat-back question heard back. A short
   genuine repeat ("red shoes") still searches. Echo finals no
   longer disarm the watchdog. Cap-fallback final bypasses the echo
   check (the progress line just spoke those words — caught by the
   speculative suite).
3. One voice: speak() routes answers/acks through the native
   synthesizer (same voice/rate as system lines) whenever the bridge
   exists; browser/no-bridge path unchanged WebKit. Native-speech
   safety timer scales with line length (~90 ms/char, 20 s floor).
   Barge-in over a native answer verified in tests (stopSpeak + new
   turn). Residual: buywalk.js say() still speaks via BAIN_CONVO
   (WebKit) — list/buy-walk lines may still use the second voice.
4. Turn-start '!int': two retries, 500 ms then 1.5 s backoff
   (turnStartRetry diag counts 1, 2); page logs native-diag
   handover=live-call-opened when the live-call toggle actually
   fires; endpointReason/completeness/turnStartRetry/handover/code
   moved to the front of the diag trace order so server caps cannot
   truncate them.
5. Repeat-back: short/garbled final (repeated words, or <3 content
   words with no shopping noun) is read back once ("Black skinny —
   right?") and she listens for yes (search as heard), no ("Okay,
   say it again."), or a correction (missing words merge in,
   deduped: "black skinny" + "tie" → "black skinny tie"). A full new
   request replaces the fragment. Clear requests never repeat back.
   No speculation while a repeat-back answer is pending.
6. Build 116 → 117 in both project.pbxproj locations.

Tests (all green): 509 harness 496/509, v36 75/75, verify-shared
pass, pausebeep 51/51, interrupt 38/38, ack 15/15, conversation
53/53 deploy + 57/57 test-copy, beeps 13/13, name 56/56,
turntalk-native 41/41, turntalk 33/33, store-exclusion 22/22,
speculative-search 50/50, build117-voice 42/42 (new: fragment not
complete, echo final dropped, no re-listen during answer + 300 ms,
one-voice routing, repeat-back garbled-only + yes/no/correction,
barge-in over native answer, handover log, Swift guards). Harness
updates for one voice: ack/speculative capture native speak posts;
pausebeep tap-stop accepts stopSpeak; turntalk-native/turntalk
answer checks expect native post. Swift not compiled here —
Codemagic is the compile test. New Swift surface: Set literals,
contains(where:), String(retries), ternary nanoseconds — standard.

Website deploy needed (parent): shared web turntalk.js only
(test-copy site/turntalk.js synced byte-identical). Codemagic build
needed for Swift + build number. TestFlight only; nothing to the App
Store; not called fixed until the user tests build 117 on his phone
with no Muse call running (tap once, full sentence about a black
skinny tie, second thing without tapping, repeated taps; a garbled
hearing should repeat back and wait for yes/no/correction).

## Build 118 (Dec 14, 2026, approved ~4:08–4:12 PM EST)

Narrate the hunt, voice feedback email, new screen layout, come-back
psychology, buywalk one-voice residual, build 117 → 118. On top of
117 (main 1bc6a04a); 117's TestFlight build untouched.

1. Narrate the hunt (turntalk.js + worker progress): while searching
   she speaks REAL progress only — speculative total only on an
   exact-match hit ("Found 42 so far. Checking the best prices."),
   honest elapsed lines ("Still checking more stores."), and during
   partial fill-in one line with real pending store names + real best
   price ("Still checking Best Buy and Costco. Best so far $34.99 at
   Target."). Worker webSearch now reports legsDone; progressOf()
   derives stores_total/done/pending from the plan's own domains;
   partial + final search responses and the turn response carry
   progress. Visual #huntBox: line + "Checking X…" chips. Barge-in:
   any final stops narration instantly; answer arrival clears timers;
   build 111 one-count rule kept (full list still silent). "Quiet
   while you search" / "talk me through it" toggle (bain:narrate).
   Live-call path has no client progress events — narration is
   turn-path only.
2. Voice feedback email: "send feedback" / "I want email" (+ Hebrew,
   Spanish, French, German, Portuguese, Russian, Arabic, Chinese,
   Japanese, Hindi triggers) → dictate → read back → yes → POST
   /api/feedback. Worker stores every feedback in D1 feedback_msgs
   (never lost) and emails ainshop.accessible@gmail.com ONLY when an
   env.SEND_EMAIL binding (Cloudflare Email Sending) is configured —
   no such binding exists yet and nothing was signed up for; until
   the owner configures a verified sending domain + destination,
   she honestly says "Saved. Thank you — AIN Shop will read your
   feedback." (never claims sent). Failure keeps words in
   bain:feedback-pending and offers retry. Includes language + app
   UA/build line. Live call: send_feedback tool (dictate → read back
   → yes) + savings_tally tool. NOTE: corrections.js/report_mistake
   still point at the old ainshop.corrections@mail.tab.bot — left
   unchanged, flagged for a decision.
3. Screen layout (user approved ~4:12 PM EST, research
   ain-shop-screen-design-20261214): greeting line + "More options"
   button (words + icon, settings/help only) top; large status line
   + hunt progress; big talk button fixed center-lower (min-height
   240px, state-labeled, never moves); 2×2 grid ≥96px icon+word
   buttons (Take a picture, Shopping list, Ask a question, Share);
   grouped sections below, each an h2 rotor heading — My shopping
   (My cart, Family list, Buy again, Price watches) · Stores and
   deals (Scan barcode, Track, Return) · Help and feedback (Email us
   feedback, Help, Settings). menu.js wires every button to the same
   handler as its voice command. No hamburger main nav, no tab bar.
4. Come-back psychology (approved ~4:12 PM EST): savings tally
   (savings.js) records ONLY a real was-price minus chosen price on a
   confirmed add; "You've saved $X this month" spoken then and on
   "how much have I saved"; no records = silence, never invented.
   Price-drop watches already existed (watchlist.js: fresh-only,
   same item/store, drop vs first-seen) — verified + tested, button
   added. Top-3 order name/price/real-rating/store in
   composeSearchSpeech + pricespeech; rating only when the listing
   has one. Double-check before add kept and strengthened
   (summaryLine: name, price, rating, store, "Add it?"). No fake
   scarcity/spin/guilt anywhere.
5. One-voice residual fixed: buywalk.js say() and pricespeech speak()
   route through BAIN_TURNTALK.speak (native synthesizer) first.
6. Build 117 → 118 in both project.pbxproj locations. No Swift
   changes in 118 (Codemagic still needed for the build number).

Tests (all green): 509 harness 496/509, v36 75/75, verify-shared
pass (contract + regenerated Android ApiEndpoints.kt for
/api/feedback), pausebeep 51/51, interrupt 38/38, ack 15/15,
conversation 53/53 deploy + 57/57 test-copy, beeps 13/13, name
56/56, turntalk-native 41/41, turntalk 33/33, store-exclusion
22/22, speculative-search 50/50, build117-voice 42/42, buywalk
45/45, pricespeech 30/30, watchlist 34/34, build118 59/59 (new:
narration real-only + barge-in, feedback dictate/read-back/confirm/
cancel/failure-kept, layout labels/headings, buywalk one-voice,
savings real-only, watch drop-only, top-3 order, double-check,
build bump). Two 117-suite build-number assertions updated 117→118.

Website deploy needed (parent, after 117 clears): shared web
_worker.js, turntalk.js, buywalk.js, ai.js, app.js, pricespeech.js,
turnvoice.js, savings.js (new), menu.js (new), pages/index.html,
styles.css. Test-copy synced: turntalk.js, ai.js, turnvoice.js
byte-identical; pricespeech.js patched in place (pre-existing
humanized divergence kept). Codemagic for build number. TestFlight
only; nothing to the App Store; not called fixed until the user
tests 118 himself. Open owner step: configure Cloudflare Email
Sending (SEND_EMAIL binding) for feedback to actually email;
until then feedback is stored in D1 feedback_msgs.

## Build 119 — spoken feedback address + right email everywhere (Dec 14, 2026)

User decision ~4:27 PM EST: stay free, no domain purchase. His
words: "Stay for free, but if someone says he wants to send an
email, I should allow them to know what's my email address. Like
AIN shop accessible at gmail.com. Should be in the app. Make sure
we have the right email over there."

1. Feedback flow speaks the address: at dictate start she adds
   "You can also email us yourself at ainshop.accessible@gmail.com."
   "Spell it" / "what's the email" inside the flow (dictate or
   confirm) spells it letter by letter (a, i, n, s, h, o, p, dot,
   a, c, c, e, s, s, i, b, l, e, at gmail, dot, com) and carries on
   where she was. Standalone "what's your email?" / "how do I email
   you" answered anywhere with address + spelling + send-feedback
   offer; product searches never stolen. Dictation merely
   mentioning email is kept as feedback. Dictate → read back →
   save unchanged; still says "Saved", never claims emailed.
   Live call: ai.js instructions + send_feedback description tell
   her the same (address clearly, spell if asked).
2. Right email everywhere: ainshop.corrections@mail.tab.bot →
   ainshop.accessible@gmail.com in 29 files (shared web ai.js,
   corrections.js, contact-page.js, legal-common.js, teaching.js,
   pages index/contact/privacy/terms EN+HE; test copy mirrors +
   README + legal/build_legal.py; Android test copy mirrors),
   including the spoken form "ain shop dot corrections at mail dot
   tab dot bot" → "ainshop dot accessible at gmail dot com"
   (corrections.js spoken(), ai.js corrections line / tour /
   report_mistake note). Grep proof: zero old address and zero
   "tab dot bot" left in shared + test copy + Android copies
   (node_modules excluded). Not changed: ainshop.sites.tab.bot
   domain references (og:image, user-agent strings, "clear website
   data for…" text) — stale domain, not a contact address; and the
   worker feedback from-address, which still needs a domain.
3. Build 118 → 119 in both project.pbxproj locations. No Swift
   changes.

Tests (all green): 509 harness 496/509 (same pass set as baseline),
build119 24/24 (new: address spoken at start, spell mid-flow both
stages, standalone email question, searches not stolen, zero old
address grep, corrections EMAIL/spoken form, live-call address,
build bump), build118 59/59, build117-voice 42/42,
speculative-search 50/50, store-exclusion 22/22, v36 75/75,
conversation 53/53 deploy + 57/57 test-copy, ack 15/15, interrupt
38/38, pausebeep 51/51, buywalk 45/45, pricespeech 30/30,
watchlist 34/34, turntalk 33/33, turntalk-native 41/41, name
56/56, beeps 13/13, feedback 45/45, verify-shared pass. Three
suites' build-number assertions updated 118→119.

Website deploy needed (parent, after 117/118 TestFlight builds):
shared web turntalk.js, ai.js, corrections.js, contact-page.js,
legal-common.js, teaching.js, pages/index.html, pages/contact.html,
pages/privacy.html, pages/terms.html. Codemagic for build number.
TestFlight only; nothing to the App Store; not called fixed until
the user tests 119 himself.

### Build 119 add-ons (approved Dec 14 ~4:28–4:29 PM EST)

Delete-my-account + all six features, same build 119.

0. Delete my account/data: already existed in part (voice command
   in 54 languages + yes/no box + phone storage wipe). Added:
   "Delete my account" button in Help and feedback (same box),
   confirm TWICE in plain words (second: what exactly goes, cannot
   be undone), server delete POST /api/delete-my-data (family
   shared lists this phone owns + items/members, subscription
   device row, push token; sub cookie cleared), then phone wipe
   (lists, name, saved place, watches, sizes, settings) and spoken
   confirmation. Feedback messages carry no name/account (hashed
   address only) so none are tied to a person.
1. First-run tour: already existed (v40, once, skippable, Settings
   switch). Lines updated to spec (tap Talk → say what you want →
   top three → buy opens store page, never sees card); "show me
   how it works" / "how does it work" replays it.
2. Price-drop push: plain-words permission ask on FIRST watch
   only (push.js); iOS wrapper registers with APNs only then
   (PushRegistrar + requestPush bridge; token → BAIN_PUSH.onToken
   → POST /api/push/register, push_tokens table); verified real
   drop → POST /api/push/drop → APNs send (ES256 JWT). BLOCKED on
   owner step: create an APNs Auth Key (.p8) in Apple Developer
   (Certificates, Identifiers & Profiles → Keys, Apple Push
   Notifications service) and enable Push Notifications capability
   for the App ID; then set worker env APNS_KEY_P8 / APNS_KEY_ID /
   APNS_TEAM_ID. Until then tokens are stored, sent:false honest,
   alerts speak when the app checks. True background price
   checking (server-side watch sync + scheduled checks) is future
   work — drops are detected when the app checks today.
3. Owner page: already existed with spoken counts. Added feedback
   total + waiting to /api/owner/usage and the spoken line. Owner
   PIN was unset; set directly in D1 (kv owner_pin_hash) Dec 14
   and verified live (login 200). PIN told to the user via parent,
   never in GitHub.
4. Ratings ask (ratings.js): after 3rd completed shop (buy tap),
   ask by voice at most every 60 days; yes opens App Store review
   page; no = never again; other words = shopping wins. Never
   blocks shopping. Phone-only state.
5. Returns help: returns.js guide — "this arrived wrong" / "I want
   to return this" names the store (chosen item or last buy),
   reads the real return window (directory/item page/live lookup,
   honest when unknown, never invented), opens the store page and
   guides to Orders → return/refund. Live-call instruction added.
6. Fit memory: already existed (sizes.js, phone-only, set by
   voice). Added "forget my shoe size" / "forget my sizes" by
   voice; sizesRule now says soft preference, never hide others.

Tests (all green): 509 harness 496/509, build119 51/51 (24 email +
27 add-ons), build118 59/59, build117-voice 42/42,
speculative-search 50/50, store-exclusion 22/22, v36 75/75,
conversation 53/53 + 57/57, ack 15/15, interrupt 38/38,
pausebeep 51/51, buywalk 45/45, pricespeech 30/30, watchlist
34/34, turntalk 33/33, turntalk-native 41/41, name 56/56, beeps
13/13, feedback 45/45, verify-shared pass (api-contract updated
with the 3 new routes). Swift not compiled here — Codemagic is
the compile test (PushRegistrar/UserNotifications, requestPush).

Website deploy add-ons: shared web _worker.js, ai.js, app.js,
legal-common.js, menu.js, tour.js, sizes.js, returns.js, usage.js,
watchlist.js, admin-page.js, ratings.js (new), push.js (new),
pages/index.html; api-contract.json. Test copy synced: ai.js,
app.js, legal-common.js, watchlist.js (its index.html is the older
layout — restored untouched; delete button is shared-layout only,
voice command works there). Codemagic needed for Swift push code.
TestFlight only; not fixed until the user tests.

### Build 119 unify — one command table + deal-watching (approved Dec 14 ~4:47 PM EST)

Feature audit (85 approved: 75 live, 10 built-not-wired): root cause
was features split between turn-by-turn, live call, and typed box.

1. commands.js (new): ONE table, 26 feature commands (ratings, tour,
   reminders, buywalk, vcmd, delete, returns, tracking, checkout
   steps, orders, location, history, watch, barcode, sizes, memory,
   storeinfo, favorites, shoppinglist, reorder, deals, savings,
   feed, roundup, corrections, stores), each with its modes. Typed
   box, turntalk handleFinal, and ai.js tableTurn all call
   BAIN_COMMANDS.handle(text, mode, speak). Every entry runs in
   typed+turn+call except vcmd (in a call cmdTurn runs it, AI_IN_CALL
   tools stay with the AI). Parity test fails if a mode is missing.
2. One voice while a command runs: caller passes its speak (native
   synthesizer in turn mode, call voice in a call); __AIN_ROUTE_SPEAK
   routes module speech (app.sayNative, buywalk.say,
   shoppinglist.speak, and the "not in a call" guards in returns,
   sizes, dealssummary, memory, storeinfo, corrections, feedback,
   history, location) there for 30 s so async lines land in the
   same voice. Fixed a pre-existing ai.js syntax error from the
   add-ons ("that store's orders page" unescaped).
3. Deal-watching was dead code: shoppinglist command() matched
   "watch my shopping list for deals" as a list read before the
   watch branch. Watch branch now first (+ "deals on my shopping
   list"); items handed to BAIN_WATCH.addByQuery (deduped there);
   queued request flushed on app init, never lost. Real drops only
   (watchlist fresh-check rules unchanged).
4. Items 3–10 of the brief (delete confirm-twice, tour, push,
   owner PIN, ratings, returns, fit memory, feedback address) were
   already done in the build 119 email + add-ons sections above.
   Build stays 119.

Tests (all green): 509 harness 496/509 (same pass set as baseline),
build119-unify 47/47 (new: parity every mode, dispatch, route set
before handler, all three paths use table, deal-watch reachable +
queued flush), build119 51/51, build118 59/59, build117-voice
42/42, speculative-search 50/50, store-exclusion 22/22, v36 75/75,
conversation 53/53, ack 15/15, interrupt 38/38, pausebeep 51/51,
buywalk 45/45, pricespeech 30/30, watchlist 34/34, feedback 45/45,
shoppinglist 53/53, dealssummary 40/40, turntalk-native 41/41,
turntalk 33/33, name 56/56, beeps 13/13, verify-shared pass.

Website deploy needed (parent): shared web commands.js (new),
app.js, turntalk.js, ai.js, shoppinglist.js, buywalk.js, returns.js,
sizes.js, dealssummary.js, memory.js, storeinfo.js, corrections.js,
feedback.js, history.js, location.js, pages/index.html. Test copy
synced: commands.js, app.js, turntalk.js, ai.js, shoppinglist.js
byte-identical; guard patches in dealssummary/corrections/feedback/
history/location; commands script tag. No Swift changes. TestFlight
only; not fixed until the user tests.

## Build 120 (Dec 14, 2026 evening) — Settings excluded stores + feature accuracy fixes

User decisions: excluded stores belong in Settings — default search
all stores including Amazon; a person chooses stores not to be
searched; voice exclusion stays, not advertised. "Now go through
every feature... We have it in the app? Test it out see if they all
work." All 66 combined-list items tested (dispatch typed/turn/call,
suites, safe live checks): WORKS 34, IN APP BUT BROKEN 31, NOT IN
APP 1 (voice choices men/women/accents). Verified list:
files/feature-list-verified-2026-12-14.md. Real-person help confirmed
absent by decision; subscription off; no kosher filter.

1. New excludedstores.js: Settings section "Stores not to search"
   (list, add input+button, per-store undo, clear all), voice
   add/remove/list/clear with standing words only ("don't search
   Amazon anymore", "search Amazon again", "search everywhere
   again") so one-off search exclusion is untouched. Phone-only
   localStorage ain.excludedStores, max 8. Every search merges it
   (app.js searchBody, turntalk turnBody incl. speculative, live
   call via app search); a store named on purpose overrides for
   that search only (applyToExclude + worker turn override).
   Command table entry in all modes; spoken confirm each change.
2. Accuracy fixes (small/safe): sizes query; call-store + share/ask
   voice (table); help/about voice; kosher "this" parse; returns
   window before guide; store hours/phone phrases; tracking speech
   route in call; duplicate rating; watch-my-list/add-milk phrases;
   barcode before tracking (teach not stolen as FedEx); aisle
   store split + teach-aisle phrase; invite-to-family-list phrase;
   add ordinal/number to cart; gift flow drops on fresh request;
   tell-me-more in turn mode; typed send feedback; savings record
   on buy tap (real was-price only); delete first confirm spoken +
   turn yes/no; storeinfo fetch guard.
3. Build 119 -> 120 both pbxproj locations.

Tests: 509 harness 496/509 (same 13); build120 51/51 (new),
build119-unify 50/50, build119 51/51, build118 59/59,
build117-voice 42/42, speculative 50/50, store-exclusion 22/22,
buywalk 45/45, shoppinglist 53/53, favorites 56/56, conversation
53/53, turntalk ack/interrupt/pausebeep 15/38/51, v36 75/75,
watchlist/feedback/dealssummary/roundup/reorder/pricespeech
34/45/40/21/36/30, ai-awake 9/9, verify-shared pass. Pre-existing:
test-turntalk-multi 33/34 (per-item answer; fails without build 120
changes too). Bigger items left listed in the verified feature list.

Website deploy needed (parent): shared web excludedstores.js (new),
commands.js, app.js, turntalk.js, ai.js, _worker.js, sizes.js,
storecall.js, menu.js, tour.js, koshersymbols.js, returns.js,
storeinfo.js, tracking.js, pricespeech.js, shoppinglist.js,
memory.js, buywalk.js, legal-common.js, pages/index.html.
Test copy synced (same js files + index section/script tag + worker
override hunk). No Swift changes except build number. TestFlight
only; not fixed until the user tests.
