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
