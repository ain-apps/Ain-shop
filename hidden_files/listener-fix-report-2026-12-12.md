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
