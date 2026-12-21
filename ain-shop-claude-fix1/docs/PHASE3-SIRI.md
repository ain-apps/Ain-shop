# AIN Shop — iPhone app (wrapper) additions for Phase 3, and the Siri design

Status: **design + web side only.** Nothing here is built into the iPhone app
yet. Every item needs a new wrapper build → TestFlight, which needs Nati's
separate yes. The web side already works without these (it simply does not
use them): every message below is sent **only** when the wrapper says it
supports it, so an older wrapper is never sent anything new.

## 1. One capability flag

At page load the wrapper injects (WKUserScript, at document start):

```js
window.AIN_NATIVE_CAPS = { clips: true, haptic: true, openURL: true };
```

Only list what that build really supports. No flag = the page behaves exactly
as in build 127.

## 2. New messages on the existing `ainNativeListen` handler

| action | sent by | what the wrapper does |
|---|---|---|
| `speak` + **`rate`** (0.8 / 1.25 / 1.5; absent = 1) | turntalk.js speakSystem | `utterance.rate = AVSpeechUtteranceDefaultSpeechRate * rate` (clamp to Apple's min/max). Same id/started/ended events as today. |
| `playClip` `{id, text, lang, clip, take, url, rate?}` | turntalk.js speakSystem (only with `caps.clips`) | Play the bundled/cached file for `url` with AVAudioPlayer in the SAME audio session as speech; send the same `onSpeech {id, state:'started'/'ended'/'cancelled'}` events as `speak`; `stopSpeak` stops it. If the file is missing, speak `text` instead (never silence). |
| `haptic` `{style: 'medium'/'light'/'error'}` | voiceprefs.js buzz (only with `caps.haptic`) | `UIImpactFeedbackGenerator(.medium/.light).impactOccurred()`; `error` → `UINotificationFeedbackGenerator().notificationOccurred(.error)`. |
| `openURL` `{url}` | helpersend.js (only with `caps.openURL`) | Allow **only** `sms:` URLs: `UIApplication.shared.open(url)`. Anything else: ignore. (Never opens a store — the never-rule stays in the page's storegate.) |

Recordings: ship them inside the app bundle (offline, instant) or let the
wrapper download `/voice/manifest.json` + files once and keep them in
Caches. The page loads `/voice/manifest.json` only when `caps.clips` is true.

## 3. Siri

Two levels, cheapest first:

**A. No app change (works with today's app if the site URL opens in it):**
a Shortcut the person (or a helper) makes once: *Open URL*
`https://<app-site>/?say=[Ask Each Time]`, named "AIN Shop". Then
"Hey Siri, AIN Shop" → Siri asks "what?" → the words open the app and are
handled by `siri.js` exactly like typed words (same commands, same
never-rules, no store opened, runs once, 120-character cap).

**B. Proper App Intent (wrapper build, iOS 16+):**

```swift
import AppIntents

struct ShopIntent: AppIntent {
    static var title: LocalizedStringResource = "Shop with AIN Shop"
    static var openAppWhenRun = true
    @Parameter(title: "What to find") var what: String
    func perform() async throws -> some IntentResult {
        let q = what.addingPercentEncoding(withAllowedCharacters: .urlQueryAllowed) ?? ""
        await MainActor.run { AppRouter.shared.load(path: "/?say=" + q) }  // the web view loads it; siri.js does the rest
        return .result()
    }
}

struct AINShortcuts: AppShortcutsProvider {
    static var appShortcuts: [AppShortcut] {
        AppShortcut(intent: ShopIntent(), phrases: ["Shop with \(.applicationName)", "Find something in \(.applicationName)"],
                    shortTitle: "Shop", systemImageName: "cart")
    }
}
```

"Hey Siri, shop with AIN Shop" then works with no setup by the person.
The web side (`siri.js`) is already in this copy and tested (4k–4n).

## 4. What Nati tests after a wrapper build (only then)

1. Settings → Reading speed → Faster: answers read faster. "Speak slower" by voice.
2. Turn Vibration on, tap Talk: a buzz at start and stop of listening.
3. "My helper's number is …", search, "send this to my helper", "yes" → Messages opens with the text; nothing is sent until he presses Send.
4. "Hey Siri, shop with AIN Shop" → "paper towels" → app opens and searches.
5. With recordings installed: "Still checking more stores" sounds like the recorded voice, and tapping Talk while it plays still stops it.
