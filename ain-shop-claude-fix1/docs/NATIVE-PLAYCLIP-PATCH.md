# Native `playClip` patch for the iPhone wrapper

> **Build 129 update (Dec 21, 2026):** this patch is now APPLIED to the test
> wrapper `ain-shop-ios-wrapper-test127/AINShop/WebView.swift` (not the old
> `ain-shop-ios-wrapper/`). One difference: `clips: true` is set in the same
> document-start caps script as `haptic: true` (`installUserScripts`).
> Not compiled here (no Mac); Codemagic decides. No recordings exist yet, so
> every line is still the phone voice until recordings + manifest are on the site.

Dec 21, 2026. This is the exact Swift to add to
`ain-shop-ios-wrapper/AINShop/WebView.swift` so the app can play the
pre-recorded fixed lines. The wrapper has **not** been edited; apply this
in a wrapper build when Nati decides recordings are going ahead.

Nothing changes for anyone until all three are true:
1. a wrapper build with this patch (it sets `window.AIN_NATIVE_CAPS.clips = true`),
2. recordings in `/voice/<lang>/` plus `voice/manifest.json` on the site,
3. the `recorded_lines` feature gate on (it is in `feature-gate.js` today).

Without any one of them, `voicelines.js clipFor()` returns `null` and the
page sends the normal `{action:"speak"}` — the phone voice, exactly as now.

## What the page already sends (turntalk.js `speakSystem`)

```js
{ action: 'playClip', text, lang, id, clip, take, url, rate? }
// url is site-relative, e.g. "/voice/en/still_checking-2.m4a"
```

It then waits for the same `BAIN_NATIVE_LISTEN.onSpeech({id, state})`
events as a spoken line: `started`, then `ended` or `cancelled`. Barge-in
sends `{action:"stopSpeak"}`. So the native side only has to make a clip
behave exactly like a spoken line with the same `id`.

## 1. Advertise the capability (in `makeUIView`, after the two `userContentController.add` lines, ~line 70)

`voicelines.js` fetches the manifest once, when it loads, and only if the
capability is already set — so it must be injected at document start.

```swift
        // Recorded fixed lines: tell the page this build can play them
        // ({action:"playClip"} below). Injected before any page script
        // runs, because voicelines.js reads it once at load. Merges, so
        // any other caps the page or a later build sets are kept.
        let capsJS = "window.AIN_NATIVE_CAPS = Object.assign(window.AIN_NATIVE_CAPS || {}, { clips: true });"
        config.userContentController.addUserScript(
            WKUserScript(source: capsJS, injectionTime: .atDocumentStart, forMainFrameOnly: true))
```

## 2. State on the Coordinator (next to `speechSynth`, ~line 154)

Add `AVAudioPlayerDelegate` to the class declaration:

```swift
    final class Coordinator: NSObject, WKNavigationDelegate, WKUIDelegate, WKScriptMessageHandler, AVSpeechSynthesizerDelegate, AVAudioPlayerDelegate {
```

and these properties:

```swift
        // Recorded fixed lines (Dec 21, 2026). One clip at a time, like
        // one spoken line at a time. clipSeq drops a download that
        // finishes after a newer line or a stopSpeak.
        private var clipPlayer: AVAudioPlayer?
        private var clipLineId = ""
        private var clipSeq = 0
        // Clips are tiny (~10-50 KB) and the same for everyone: keep
        // them in memory + on disk so a repeat plays instantly offline.
        private static let clipSession: URLSession = {
            let c = URLSessionConfiguration.default
            c.requestCachePolicy = .returnCacheDataElseLoad
            c.urlCache = URLCache(memoryCapacity: 4 << 20, diskCapacity: 20 << 20, diskPath: "ain-voice-clips")
            c.timeoutIntervalForRequest = 4
            return URLSession(configuration: c)
        }()
```

## 3. Message handler cases (in `handleNativeListen`, next to `case "speak":`)

```swift
            case "playClip":
                // A recorded fixed line. Same id / events as "speak";
                // any failure speaks the same text with the phone voice.
                playClip(url: dict["url"] as? String ?? "",
                         text: dict["text"] as? String ?? "",
                         lang: dict["lang"] as? String ?? "en",
                         id: dict["id"] as? String ?? "",
                         rate: (dict["rate"] as? NSNumber)?.floatValue ?? 1)
```

and change the existing `case "stopSpeak":` to also stop a clip:

```swift
            case "stopSpeak":
                // Barge-in / tap: cut the native line at once.
                AINNativeListener.setAppSpeaking(false)
                stopClip(report: true)
                if speechSynth.isSpeaking { speechSynth.stopSpeaking(at: .immediate) }
```

## 4. A new spoken line stops a playing clip (first lines of `speakNativeLine`)

So a clip and the phone voice can never overlap:

```swift
        private func speakNativeLine(text: String, lang: String, id: String) {
            stopClip(report: true)   // never a clip under the phone voice
            let line = text.trimmingCharacters(in: .whitespacesAndNewlines)
            // … rest unchanged …
```

## 5. The player (new methods, e.g. after `speakNativeLine`)

```swift
        /// Play one recorded fixed line. Only same-site https files under
        /// /voice/ ending .m4a are accepted (the page cannot point the
        /// app at another server). On ANY failure — bad URL, network,
        /// 404, undecodable file, play() refused — the same text is
        /// spoken by the phone voice under the same id, so the page's
        /// turn flow continues exactly as if it had sent "speak".
        private func playClip(url: String, text: String, lang: String, id: String, rate: Float) {
            stopClip(report: true)
            if speechSynth.isSpeaking { speechSynth.stopSpeaking(at: .immediate) }   // no TTS overlap
            clipSeq += 1
            let seq = clipSeq
            clipLineId = id
            // The page's own origin (a preview deploy works too), else the live site.
            let site = mainWebView?.url ?? AINShopWebView.siteURL
            guard let full = URL(string: url, relativeTo: site)?.absoluteURL,
                  full.scheme == "https", full.host == site.host,
                  full.path.hasPrefix("/voice/"), full.pathExtension == "m4a" else {
                fallbackToSpeech(text: text, lang: lang, id: id)
                return
            }
            // Mark speaking now (echo/deaf guard), as speakNativeLine does.
            AINNativeListener.setAppSpeaking(true)
            Self.clipSession.dataTask(with: full) { [weak self] data, resp, err in
                DispatchQueue.main.async {
                    guard let self = self, seq == self.clipSeq, self.clipLineId == id else { return }   // superseded / stopped
                    let ok = (resp as? HTTPURLResponse).map { (200..<300).contains($0.statusCode) } ?? false
                    guard err == nil, ok, let data = data, !data.isEmpty,
                          let player = try? AVAudioPlayer(data: data) else {
                        self.fallbackToSpeech(text: text, lang: lang, id: id)
                        return
                    }
                    player.delegate = self
                    if rate > 0, rate != 1 { player.enableRate = true; player.rate = max(0.5, min(2, rate)) }
                    player.prepareToPlay()
                    self.clipPlayer = player
                    if player.play() {
                        self.postNativeListenJSON(function: "onSpeech",
                            payload: ["id": id, "state": "started", "voice": "recorded", "voiceQuality": "recorded"])
                    } else {
                        self.clipPlayer = nil
                        self.fallbackToSpeech(text: text, lang: lang, id: id)
                    }
                }
            }.resume()
        }

        /// Stop the clip (barge-in, a newer line). report = tell the page
        /// the line was cancelled, mirroring didCancel for spoken lines.
        private func stopClip(report: Bool) {
            clipSeq += 1   // also drops a download still in flight
            guard let p = clipPlayer else { return }
            p.delegate = nil
            p.stop()
            clipPlayer = nil
            AINNativeListener.setAppSpeaking(false)
            if report && !clipLineId.isEmpty {
                postNativeListenJSON(function: "onSpeech", payload: ["id": clipLineId, "state": "cancelled"])
            }
        }

        private func fallbackToSpeech(text: String, lang: String, id: String) {
            clipPlayer = nil
            // speakNativeLine reports started/ended under the same id.
            speakNativeLine(text: text, lang: lang, id: id)
        }

        // AVAudioPlayerDelegate — the completion callback that keeps the
        // turn flow going (the page re-listens / flushes its queue on "ended").
        func audioPlayerDidFinishPlaying(_ player: AVAudioPlayer, successfully flag: Bool) {
            guard player === clipPlayer else { return }
            clipPlayer = nil
            AINNativeListener.setAppSpeaking(false)
            postNativeListenJSON(function: "onSpeech", payload: ["id": clipLineId, "state": "ended"])
        }

        func audioPlayerDecodeErrorDidOccur(_ player: AVAudioPlayer, error: Error?) {
            guard player === clipPlayer else { return }
            clipPlayer = nil
            AINNativeListener.setAppSpeaking(false)
            // Mid-clip decode failure: the page still gets an end, never a hang.
            postNativeListenJSON(function: "onSpeech", payload: ["id": clipLineId, "state": "ended"])
        }
```

Note on `fallbackToSpeech` inside `playClip`: `speakNativeLine` calls
`stopClip(report: true)` first; at that point `clipPlayer` is `nil`, so no
spurious `cancelled` is sent for the id that is about to be spoken.

## Echo guard

- The page's "never search on her own voice" guard (turntalk.js
  `isEchoOf` against `nativeSpeech.text`) works on the **words**, and the
  page sends the same `text` with every `playClip`, so a recording is
  guarded exactly like a spoken line. The catalog only holds sentences
  recorded word for word.
- Native side: `AINNativeListener.setAppSpeaking(true)` is set from the
  moment the clip is requested until it ends/is stopped, the same as
  spoken lines, so the deaf detector never counts the clip as the person.
- `AVAudioPlayer` plays in the shared `AVAudioSession` the listener
  already owns (`.playAndRecord`, mode `.voiceChat`, speaker — set in
  `makeUIView`). It does not change the category, so the mic stays live,
  barge-in still works, and `.voiceChat`'s echo cancellation covers the
  clip just as it covers the phone voice.
- Recording spec keeps clips at about −16 LUFS, close to the TTS level,
  so the echo canceller sees a similar loudness.

## Test plan for the build that includes this

1. Build with the patch, no recordings on the site → every line is the
   phone voice (manifest 404 → `clipFor` null). Trace shows no `playClip`.
2. Put 2–3 test clips + manifest on a preview deploy (never live first):
   "Still checking more stores." plays the recording, takes rotate 1-2-3.
3. Talk over a clip → it stops at once, she listens (stopSpeak path).
4. Delete one clip file but keep it in the manifest → that line falls back
   to the phone voice, the conversation continues (fallback path).
5. Airplane mode after one play → the cached clip still plays.
