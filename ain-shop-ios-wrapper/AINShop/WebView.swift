// AIN Shop — the web view that shows the website.
//
// Rules this file follows:
//  1. Only our own site loads inside the app. Anything else (a store
//     page, an email link) opens outside the app, in Safari or Mail.
//     Buying always happens on the store's own page, never inside here.
//  2. The site may use the microphone (voice shopping, OpenAI Realtime
//     over WebRTC) and the camera (barcode scan, "what is this?").
//     That permission is granted only to our own site, never to others.
//  3. Audio may play without a tap, so the voice can answer. Video
//     stays inline and never jumps to fullscreen on its own.
//  4. If the web page crashes, the site is reloaded automatically.
import SwiftUI
import WebKit
import UIKit
import AVFoundation
import Speech
// Speech: the native on-device listener (AINNativeListener, bottom of
// this file). SpeechAnalyzer needs the iOS 26 SDK (Xcode 26) to compile;
// the SFSpeechRecognizer fallback is the same framework on older iOS.

struct AINShopWebView: UIViewRepresentable {
    /// The live site. This is the app — the wrapper adds nothing else.
    /// The address is the shared config's site_url
    /// (ain-shop-shared/config.json). If the address ever changes, change
    /// it there first, then this one line. Every website update reaches
    /// the iPhone app on the next deploy — no wrapper rebuild needed.
    static let siteHost = "test-ain-shop.natimedwed.workers.dev"
    static let siteURL = URL(string: "https://test-ain-shop.natimedwed.workers.dev/")!
    // Build 123 (Dec 14 11 PM video): TestFlight builds used to load
    // the site with ?diag=1, which put diagnostic text ("Native
    // endpoint buf=90 rms=0.2210 res=8/9") on the user's screen.
    // Diagnostics upload to the server only now — the page is loaded
    // plain in TestFlight and the App Store alike, so what he tests
    // is exactly what a regular user sees.
    static var loadURL: URL { siteURL }

    func makeUIView(context: Context) -> WKWebView {
        let config = WKWebViewConfiguration()
        config.allowsInlineMediaPlayback = true
        // The voice must be able to speak without the user tapping first.
        config.mediaTypesRequiringUserActionForPlayback = []
        config.defaultWebpagePreferences.allowsContentJavaScript = true
        // Deliberately NOT set: limitsNavigationsToAppBoundDomains.
        // That would trap store pages inside the app; they must open
        // in Safari instead (see the navigation delegate below).
        // Picture-in-picture for the web content's video (on by default
        // since iOS 9; set explicitly so it survives future defaults).
        // Honest limit: this covers video PiP, not a floating window
        // over other apps for web audio — the voice keeps going through
        // background audio (see the audio session below).
        config.allowsPictureInPictureMediaPlayback = true
        // The page must be able to tell it is inside the app wrapper,
        // so it keeps the voice going in the background instead of
        // pausing when the app is hidden (see callpause.js).
        config.applicationNameForUserAgent = "AINShopiOS/1.0"
        // The website reports voice activity (a turn session, the app
        // talking) back here: voice counts as use, so the screen stays
        // on even when the person never touches it (see IdleGuard in
        // AINShopApp.swift). In a browser there is no such handler and
        // the page's call is a no-op.
        config.userContentController.add(context.coordinator, name: "ainActive")
        // Native listening, on request only (see AINNativeListener at the
        // bottom of this file). The page asks for it FIRST when it runs
        // inside the app — webkitSpeechRecognition in the web view starts
        // but never delivers a word (WebKit bug 321436: after audio plays,
        // the recognizer never gets a mic buffer), so the page uses the
        // phone's own listener as its primary path and keeps the web
        // listener as the fallback.
        config.userContentController.add(context.coordinator, name: "ainNativeListen")
        // Build 129: the page's few "remember me" settings (name, notice
        // OK'd, tour, voice choice) are also kept in UserDefaults, so they
        // survive even if iOS clears the web view's storage. See
        // AINShopWebView.prefsScriptSource below.
        config.userContentController.add(context.coordinator, name: "ainPrefs")
        // Build 128: vibration with the beeps (caps.haptic). Build 129:
        // recorded fixed lines (caps.clips, {action:"playClip"}) and the
        // saved settings restored before any page script runs — so the
        // greeting already knows the name. All document-start scripts
        // live in installUserScripts (rebuilt when a setting changes).
        Self.installUserScripts(config.userContentController)

        let webView = WKWebView(frame: .zero, configuration: config)
        webView.uiDelegate = context.coordinator
        webView.navigationDelegate = context.coordinator
        webView.allowsBackForwardNavigationGestures = false
        webView.scrollView.bounces = false
        // Build 130 (black space under Tap to talk): the page already
        // keeps clear of the notch and home bar itself (CSS
        // env(safe-area-inset-*), viewport-fit=cover). Letting the scroll
        // view ALSO inset its content by the safe area could add the home
        // bar height a second time — a black band under the talk button.
        webView.scrollView.contentInsetAdjustmentBehavior = .never
        webView.backgroundColor = .black
        webView.isOpaque = true
        // Any touch or scroll counts as use for the 20-second screen
        // rule. The recognizers never swallow the touch — the page
        // still gets it exactly as before.
        let tap = UITapGestureRecognizer(target: context.coordinator, action: #selector(Coordinator.noteUserActivity))
        tap.cancelsTouchesInView = false
        webView.addGestureRecognizer(tap)
        let pan = UIPanGestureRecognizer(target: context.coordinator, action: #selector(Coordinator.noteUserActivity))
        pan.cancelsTouchesInView = false
        webView.addGestureRecognizer(pan)
        // Background audio: the voice keeps playing when the user
        // switches apps, and a phone call interrupts it cleanly.
        do {
            let session = AVAudioSession.sharedInstance()
            try session.setCategory(.playAndRecord, mode: .voiceChat, options: [.allowBluetoothHFP, .defaultToSpeaker])
            try session.setActive(true)
        } catch {
            // The voice still works in the foreground; background audio
            // just will not continue. Nothing else changes.
        }
        // Dec 6 fix 1 (slow start): warm the phone's own listener up at
        // launch — authorization, locale and model check in the
        // background — so the first tap starts listening at once. This
        // never holds the microphone and never starts listening on its
        // own.
        AINNativeListener.warmUp()
        // The answers must come out of the loud speaker, not the earpiece:
        // .voiceChat mode routes to the receiver by default, and
        // .defaultToSpeaker alone did not move it on the user's phone.
        AINShopWebView.routeToSpeakerIfOnReceiver()
        context.coordinator.mainWebView = webView
        // Test 136 (Dec 27 bug 1B): watch whether the page's microphone
        // is really capturing during a live voice call.
        context.coordinator.watchMicCapture(webView)
        webView.load(URLRequest(url: Self.loadURL))
        return webView
    }

    /// Force the loud speaker, but only when the sound is on the built-in
    /// receiver (the earpiece). Headphones, Bluetooth and AirPlay are left
    /// alone — the person's earphones are never overruled.
    static func routeToSpeakerIfOnReceiver() {
        // Build 114: never change the route while the native listener
        // owns the mic — a route change stops AVAudioEngine delivering
        // buffers (zero-buffer failure). Re-applied when listening ends.
        guard !AINNativeListener.micIsOwned else { return }
        let session = AVAudioSession.sharedInstance()
        let onReceiver = session.currentRoute.outputs.contains { $0.portType == .builtInReceiver }
        guard onReceiver else { return }
        do { try session.overrideOutputAudioPort(.speaker) } catch { }
    }

    // MARK: - Build 129: saved settings kept natively + capability flags
    //
    // The page keeps the person's name ('bain:name'), "OK, got it" on the
    // first-run notice ('bain:notice'), the tour ('bain:tourSeen',
    // 'bain:tour') and the voice choice ('bain:voicemode') in its own
    // localStorage. If iOS ever clears the web view's storage, they were
    // lost and the greeting said "Hi" with no name. Now a copy also lives
    // in UserDefaults (this phone only; never sent anywhere):
    //  - restore: at document start, before ANY page script (so name.js
    //    and the greeting see it), a saved value is put back into
    //    localStorage only when localStorage has none;
    //  - mirror: the same script wraps Storage.setItem / removeItem /
    //    clear, so every change to those five keys is posted to
    //    "ainPrefs" (handled in the Coordinator). "Delete AIN Shop data
    //    on this phone" (localStorage.clear) clears the native copy too.
    //  - backfill: a value already in localStorage that native does not
    //    have yet (a name saved under build 128) is posted once.
    // Only on our own site: the script checks location.hostname, so a
    // store page opened in a popup never gets the name.
    static let prefsDefaultsKey = "ainPagePrefs"
    static let mirroredPrefKeys = ["bain:name", "bain:notice", "bain:tourSeen", "bain:tour", "bain:voicemode"]
    static let maxPrefValueLength = 2000

    static func savedPrefs() -> [String: String] {
        let raw = UserDefaults.standard.dictionary(forKey: prefsDefaultsKey) ?? [:]
        var out: [String: String] = [:]
        for k in mirroredPrefKeys {
            if let v = raw[k] as? String, v.count <= maxPrefValueLength { out[k] = v }
        }
        return out
    }

    static func jsLiteral(_ obj: Any) -> String {
        guard let data = try? JSONSerialization.data(withJSONObject: obj, options: []),
              let s = String(data: data, encoding: .utf8) else { return "null" }
        return s
    }

    /// The document-start restore + mirror script (see above). Kept in
    /// step with tests/test-two-options.mjs section N, which extracts and
    /// runs this exact JavaScript against a fake localStorage.
    static func prefsScriptSource() -> String {
        let saved = jsLiteral(savedPrefs())
        let keys = jsLiteral(mirroredPrefKeys)
        let host = jsLiteral([siteHost])
        return """
        /*AIN_PREFS_BEGIN*/(function(){var S=\(saved),K=\(keys),H=\(host)[0];
        try{if(String(location.hostname)!==H)return;}catch(e){return;}
        var ls=null;try{ls=window.localStorage;}catch(e){}if(!ls)return;
        function post(m){try{window.webkit.messageHandlers.ainPrefs.postMessage(m);}catch(e){}}
        function mine(k){return K.indexOf(String(k))>=0;}
        for(var k in S){if(mine(k)&&typeof S[k]==='string'){try{if(ls.getItem(k)===null)ls.setItem(k,S[k]);}catch(e){}}}
        K.forEach(function(k){try{var v=ls.getItem(k);if(v!==null&&S[k]!==v)post({action:'set',key:k,value:v});}catch(e){}});
        try{var P=Object.getPrototypeOf(ls),oS=P.setItem,oR=P.removeItem,oC=P.clear;
        P.setItem=function(k,v){var r=oS.apply(this,arguments);if(this===ls&&mine(k))post({action:'set',key:String(k),value:String(v)});return r;};
        P.removeItem=function(k){var r=oR.apply(this,arguments);if(this===ls&&mine(k))post({action:'remove',key:String(k)});return r;};
        P.clear=function(){var r=oC.apply(this,arguments);if(this===ls)post({action:'clear'});return r;};}catch(e){}
        window.AIN_NATIVE_CAPS=Object.assign({},window.AIN_NATIVE_CAPS,{prefs:true});})();/*AIN_PREFS_END*/
        """
    }

    /// All document-start scripts, in order. Called at setup and again
    /// whenever a saved setting changes, so a page reload (crash
    /// recovery) restores the latest values, never stale ones.
    static func installUserScripts(_ ucc: WKUserContentController) {
        ucc.removeAllUserScripts()
        // Build 128: haptic (vibration with the beeps). Build 129:
        // clips — this build plays recorded fixed lines ({action:
        // "playClip"}); voicelines.js reads the flag once at load, so it
        // must be set at document start. Merges with any other caps.
        ucc.addUserScript(WKUserScript(
            source: "window.AIN_NATIVE_CAPS = Object.assign({}, window.AIN_NATIVE_CAPS, { haptic: true, clips: true });",
            injectionTime: .atDocumentStart, forMainFrameOnly: true))
        ucc.addUserScript(WKUserScript(
            source: prefsScriptSource(),
            injectionTime: .atDocumentStart, forMainFrameOnly: true))
    }

    func updateUIView(_ uiView: WKWebView, context: Context) {
        // Nothing to update: the website drives itself.
    }

    func makeCoordinator() -> Coordinator {
        Coordinator()
    }

    final class Coordinator: NSObject, WKNavigationDelegate, WKUIDelegate, WKScriptMessageHandler, AVSpeechSynthesizerDelegate, AVAudioPlayerDelegate {
        weak var mainWebView: WKWebView?
        // Build 129 — recorded fixed lines (docs/NATIVE-PLAYCLIP-PATCH.md).
        // One clip at a time, like one spoken line at a time. clipSeq
        // drops a download that finishes after a newer line or a
        // stopSpeak. Nothing plays unless the site has the recordings +
        // voice/manifest.json AND the page's recorded_lines gate is on;
        // otherwise the page keeps sending {action:"speak"} as before.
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
        // Native listener (SpeechAnalyzer on iOS 26+, SFSpeechRecognizer
        // below that). Dormant until the page asks for it; see
        // handleNativeListen below.
        private let nativeListener = AINNativeListener()
        // Build 115: system lines (greeting, nudge, handover) are
        // spoken NATIVELY through the app's own audio session, never
        // through WebKit speechSynthesis while the native listener
        // owns the mic. WebKit TTS flipped the shared session
        // (interruptions=2, routeChanges=4 in every build 114 trace),
        // started ~3.85 s late, merged greeting+nudge, and the
        // handover line was swallowed. AVSpeechSynthesizer with
        // usesApplicationAudioSession plays inside the session the
        // listener already owns; the mic stays live, so barge-in
        // over the greeting still works. The page tracks the line
        // by id through onSpeech events (started/ended/cancelled).
        private let speechSynth = AVSpeechSynthesizer()
        private var speechLineId = ""
        private var speechUtterance: AVSpeechUtterance?
        // Build 120 voice choices: the person's saved voice kind
        // ("woman" default / "man" / "neutral") and accent ("en-GB"
        // etc., "" = none), told by the page (voicechoice.js posts
        // {action:"setVoice"} on load and on every change; the choice
        // itself lives in the page's localStorage). Defaults keep the
        // old behaviour exactly: warm female voice, no accent.
        private var voiceGender = "woman"
        private var voiceAccent = ""
        // The wake word ("Hey AIN Shop") only runs once the page has
        // asked for it (it posts "wakeStart" when a turn session ends).
        // The wrapper remembers that here, so coming back to the
        // foreground can resume it without the page saying so again.
        private var wakeEnabled = false
        // Build 111 (logo waits for a tap): whether the site has finished
        // loading, and whether the person already tapped the logo before
        // it did — a fast tap is remembered and starts listening the
        // moment the page is ready, never lost.
        private var pageLoaded = false
        private var pendingSplashTap = false
        // Popup windows from window.open() / target="_blank" are kept
        // alive here so the page's window reference stays valid.
        private var popupWebViews: [WKWebView] = []
        // Test 136 (Dec 27 bug 1B + 1C): the page posts
        // {action:"liveCall", on:true/false} when the live voice call
        // opens and ends. While it is on:
        //  - the web view's microphoneCaptureState is watched; every
        //    change is told to the page as the window event
        //    'ain-mic-capture' {state:"active"|"muted"|"none"}, and the
        //    page restarts its mic if it is still not "active" ~1 s later;
        //  - the wrapper does NOT start the phone voice (speak/playClip
        //    answer "cancelled" at once so the page never waits), does
        //    NOT switch the audio mode (prepare/unprepare) and does NOT
        //    start the wake listener — the live call owns the mic.
        // Turn-by-turn (no live call) is unchanged: the build 114/115
        // paths run exactly as before.
        private var liveCallOn = false
        private var micCaptureObservation: NSKeyValueObservation?

        override init() {
            super.init()
            speechSynth.delegate = self
            // Play inside the app's session (the one the listener
            // owns) instead of taking over / flipping it.
            speechSynth.usesApplicationAudioSession = true
            // A phone call (or Siri, or an alarm) interrupts the audio:
            // the page pauses the voice and resumes it when the call ends.
            NotificationCenter.default.addObserver(
                self,
                selector: #selector(audioInterrupted(_:)),
                name: AVAudioSession.interruptionNotification,
                object: nil
            )
            // The speaker override is temporary: a route change (a call,
            // a plug-in, the voice call starting) can drop it back to the
            // earpiece, so put it back whenever the route changes or the
            // app comes back to the front.
            NotificationCenter.default.addObserver(
                self,
                selector: #selector(audioRouteChanged(_:)),
                name: AVAudioSession.routeChangeNotification,
                object: nil
            )
            NotificationCenter.default.addObserver(
                self,
                selector: #selector(appBecameActive(_:)),
                name: UIApplication.didBecomeActiveNotification,
                object: nil
            )
            // The wake word only listens while the app is open: stop it
            // when the app leaves the foreground (the mic is not ours
            // out there), and let appBecameActive below start it again.
            NotificationCenter.default.addObserver(
                self,
                selector: #selector(appWillResignActive(_:)),
                name: UIApplication.willResignActiveNotification,
                object: nil
            )
            // Build 111: the person tapped anywhere on the logo screen —
            // start listening right away (see splashTapped below).
            NotificationCenter.default.addObserver(
                self,
                selector: #selector(splashTapped(_:)),
                name: .ainShopSplashTapped,
                object: nil
            )
            // Build 119: APNs device token → the page registers it.
            NotificationCenter.default.addObserver(
                self,
                selector: #selector(pushTokenArrived(_:)),
                name: PushRegistrar.tokenNote,
                object: nil
            )
        }

        deinit {
            NotificationCenter.default.removeObserver(self)
        }

        // Build 119: APNs token arrived — hand it to the page.
        @objc private func pushTokenArrived(_ note: Notification) {
            guard let hex = note.object as? String, !hex.isEmpty else { return }
            mainWebView?.evaluateJavaScript(
                "window.BAIN_PUSH && BAIN_PUSH.onToken('\(hex)')",
                completionHandler: nil)
        }

        @objc private func audioInterrupted(_ note: Notification) {
            guard let info = note.userInfo,
                  let typeValue = info[AVAudioSessionInterruptionTypeKey] as? UInt,
                  let type = AVAudioSession.InterruptionType(rawValue: typeValue) else { return }
            let began = type == .began
            // The page pauses the voice on began and resumes it on ended —
            // the search and the results stay exactly where they were.
            mainWebView?.evaluateJavaScript(
                "window.BAIN_CALLPAUSE && BAIN_CALLPAUSE.onInterruption(\(began))",
                completionHandler: nil
            )
            // Dec 3 fix: an interruption can also drop the speaker
            // override when the session reactivates — put it back when
            // the call ends so the next answer still comes out loud.
            if !began { AINShopWebView.routeToSpeakerIfOnReceiver() }
        }

        @objc private func audioRouteChanged(_ note: Notification) {
            AINShopWebView.routeToSpeakerIfOnReceiver()
        }

        @objc private func appBecameActive(_ note: Notification) {
            AINShopWebView.routeToSpeakerIfOnReceiver()
            // Back in the foreground: the wake word listens again, but
            // only if the page asked for it (wakeEnabled) and no turn
            // is running — never over a live voice call or a turn.
            if wakeEnabled && !nativeListener.isRunning && !liveCallOn {
                startWakeListener()
            }
        }

        // MARK: - Test 136: live call mic watch (Dec 27 bug 1B)

        func watchMicCapture(_ webView: WKWebView) {
            if #available(iOS 15.0, *) {
                micCaptureObservation = webView.observe(\.microphoneCaptureState, options: [.new]) { [weak self] wv, _ in
                    let state: String
                    switch wv.microphoneCaptureState {
                    case .active: state = "active"
                    case .muted: state = "muted"
                    case .none: state = "none"
                    @unknown default: state = "none"
                    }
                    DispatchQueue.main.async { self?.postMicCapture(state) }
                }
            }
        }

        /// Only during a live call: the page decides (1 s debounce) whether
        /// to restart its mic. Outside a live call nothing is sent.
        private func postMicCapture(_ state: String) {
            guard liveCallOn else { return }
            mainWebView?.evaluateJavaScript(
                "window.dispatchEvent(new CustomEvent('ain-mic-capture',{detail:{state:'\(state)'}}))",
                completionHandler: nil)
        }

        /// A phone-voice line refused during a live call: tell the page at
        /// once that it was cancelled, so its turn flow never waits.
        private func refuseLineDuringLiveCall(id: String) {
            postNativeListenJSON(function: "onSpeech", payload: ["id": id, "state": "cancelled", "reason": "live-call"])
        }

        @objc private func appWillResignActive(_ note: Notification) {
            // Leaving the foreground: stop the wake listener cleanly
            // instead of letting the engine die mid-buffer out there.
            // wakeEnabled stays as it was, so coming back resumes it.
            nativeListener.stopWake()
        }

        // Build 111: the person tapped anywhere on the logo screen.
        // Tell the page to start a normal listening turn WITH its beep
        // (onSplashTap — never silenced, unlike the old auto-listen).
        // If the site has not finished loading yet, the page cannot hear
        // the message, so remember the tap and fire it in didFinish.
        @objc private func splashTapped(_ note: Notification) {
            // Build 122 speed: at the TAP, before the page even asks
            // to listen and before any greeting is spoken, warm the
            // analyzer locale/model and pre-pick the voice. When the
            // page then posts "start" the analyzer launches at once
            // — recognition never waits for the greeting to end or
            // for an echo guard; echo suppression stays where it
            // was, on finals matching lines she just spoke (page).
            AINNativeListener.prepareForTap()
            _ = Self.pickNativeVoice(lang: "en", gender: voiceGender, accent: voiceAccent)
            if pageLoaded {
                postNativeListenJSON(function: "onSplashTap", payload: [:])
            } else {
                pendingSplashTap = true
            }
        }

        // MARK: - Screen awake (20-second rule)

        // The website reports voice activity: a tap is not needed for
        // the screen to stay on while the app talks.
        func userContentController(_ userContentController: WKUserContentController, didReceive message: WKScriptMessage) {
            if message.name == "ainActive" {
                IdleGuard.shared.noteActivity()
                // Dec 3 fix: the page is talking (or was just tapped).
                // The speaker override can drop when the web view's audio
                // session reactivates for a call, without any route
                // change firing — put it back here too, so spoken
                // answers come out of the loud speaker, not the earpiece.
                AINShopWebView.routeToSpeakerIfOnReceiver()
            }
            if message.name == "ainNativeListen" { handleNativeListen(message.body) }
            if message.name == "ainPrefs" {
                // Build 129: only our own site may save settings here.
                guard message.frameInfo.isMainFrame,
                      message.frameInfo.securityOrigin.host == AINShopWebView.siteHost else { return }
                handlePrefs(message.body)
            }
        }

        // MARK: - Build 129: saved settings (name, notice, tour, voice choice)

        /// {action:"set", key, value} / {action:"remove", key} /
        /// {action:"clear"} from the document-start mirror script.
        /// Only the five known keys, values up to 2000 characters. After
        /// a change the document-start scripts are rebuilt, so a page
        /// reload restores the new value, never a stale one.
        private func handlePrefs(_ body: Any) {
            guard let dict = body as? [String: Any] else { return }
            let action = dict["action"] as? String ?? ""
            var saved = AINShopWebView.savedPrefs()
            switch action {
            case "set":
                guard let key = dict["key"] as? String,
                      AINShopWebView.mirroredPrefKeys.contains(key),
                      let value = dict["value"] as? String,
                      value.count <= AINShopWebView.maxPrefValueLength else { return }
                if saved[key] == value { return }
                saved[key] = value
            case "remove":
                guard let key = dict["key"] as? String,
                      AINShopWebView.mirroredPrefKeys.contains(key),
                      saved[key] != nil else { return }
                saved.removeValue(forKey: key)
            case "clear":
                // "Delete AIN Shop data on this phone": the native copy goes too.
                if saved.isEmpty { return }
                saved = [:]
            default:
                return
            }
            UserDefaults.standard.set(saved, forKey: AINShopWebView.prefsDefaultsKey)
            if let ucc = mainWebView?.configuration.userContentController {
                AINShopWebView.installUserScripts(ucc)
            }
        }

        // MARK: - Native listening (page asks, native transcribes)

        // The page may ask the wrapper to listen with the phone's own
        // speech recognition instead of the web voice path, by posting:
        //   { action: "start", locale: "en-US" }   — start listening
        //   { action: "stop" }                     — stop listening
        //   { action: "status" }                   — which listener is available
        // Answers come back by calling window.BAIN_NATIVE_LISTEN.onResult /
        // .onError / .onStarted / .onStopped / .onStatus on the page. If
        // the page never defines BAIN_NATIVE_LISTEN, the calls are no-ops.
        // Nothing here starts on its own: the web voice path is untouched
        // until the page is wired to send "start", so the microphone can
        // never go dead because of this code. The page must stop its own
        // capture before asking native to start — the two must not hold
        // the microphone at the same time.
        // The page may also send "prepare" / "unprepare" around its web
        // listener (Dec 6 fix 2, quiet mic): the wrapper gives the web
        // listener the same recognition audio mode the native listener
        // gets, and puts the voice-chat mode back when it ends.
        private func handleNativeListen(_ body: Any) {
            guard let dict = body as? [String: Any] else { return }
            let action = dict["action"] as? String ?? ""
            switch action {
            case "liveCall":
                // Test 136: see liveCallOn above.
                let on = (dict["on"] as? Bool) ?? false
                if on == liveCallOn { return }
                liveCallOn = on
                if on {
                    // The live voice greets; the phone voice stands down.
                    AINNativeListener.setAppSpeaking(false)
                    stopClip(report: true)
                    if speechSynth.isSpeaking { speechSynth.stopSpeaking(at: .immediate) }
                    nativeListener.stopWake()
                } else if wakeEnabled && !nativeListener.isRunning {
                    startWakeListener()
                }
            case "prepare" where liveCallOn, "unprepare" where liveCallOn:
                // Test 136 (1C): never switch the audio mode under a live call.
                break
            case "wakeStart" where liveCallOn:
                // Remembered; started when the live call ends.
                wakeEnabled = true
            case "speak" where liveCallOn, "playClip" where liveCallOn:
                // Test 136 (1C): no phone voice during a live call.
                refuseLineDuringLiveCall(id: dict["id"] as? String ?? "")
            case "prepare":
                // The page is about to start its web listener: give it
                // the same recognition mode the native listener gets, so
                // the web listener gets a clean mic feed too. Ignored
                // while the native listener runs — it owns the session
                // then. The live voice call never sends this.
                if !nativeListener.isRunning { AINNativeListener.prepareForWebListening() }
            case "unprepare":
                // The web session ended: voice-chat mode back for spoken
                // answers. Ignored while the native listener runs.
                if !nativeListener.isRunning { AINNativeListener.restoreVoiceChat() }
            case "requestPush":
                // Build 119: first price watch — the page already
                // explained in plain words; now ask iOS and register.
                // The token comes back through PushRegistrar and is
                // handed to window.BAIN_PUSH.onToken below.
                PushRegistrar.requestPermissionAndRegister()
                if !PushRegistrar.lastToken.isEmpty {
                    mainWebView?.evaluateJavaScript(
                        "window.BAIN_PUSH && BAIN_PUSH.onToken('\(PushRegistrar.lastToken)')",
                        completionHandler: nil)
                }
            case "warmLocale":
                // Build 110: the page's chosen language, warmed before
                // the first tap (locale + model + audio format cached).
                // Deduped inside warmLocale — already-warmed is skipped.
                AINNativeListener.warmLocale(localeIdentifier: dict["locale"] as? String)
            case "start":
                // Build 110: the turn now owns the mic — the page no
                // longer posts a separate wakeStop for the native path.
                // Build 122: start at once even while a greeting line
                // is still speaking — the synthesizer and the
                // listener share the session and neither waits for
                // the other (barge-in preserved; the deaf detector
                // ignores our own voice via setAppSpeaking).
                wakeEnabled = false
                let locale = dict["locale"] as? String
                nativeListener.start(localeIdentifier: locale) { [weak self] event in
                    self?.postNativeListenEvent(event)
                }
            case "finish":
                // Build 116: page turn cap — finalize this turn now.
                nativeListener.finishTurn()
            case "stop":
                nativeListener.stop()
                postNativeListenJSON(function: "onStopped", payload: ["engine": nativeListener.lastEngineName])
            case "status":
                postNativeListenJSON(function: "onStatus", payload: [
                    "engine": AINNativeListener.preferredEngineName,
                    "running": nativeListener.isRunning,
                    "speechAnalyzerAvailable": AINNativeListener.supportsSpeechAnalyzer,
                    "speechAuthorized": AINNativeListener.isSpeechAuthorized,
                    "wakeWord": AINNativeListener.currentWakeWord,
                    "wakeRunning": nativeListener.isWakeRunning
                ])
            case "wakeStart":
                // The page asks for the wake word (a turn session just
                // ended, or the page loaded with no session): listen
                // for "Hey AIN Shop" until a turn starts. Never while
                // a turn is already running.
                wakeEnabled = true
                startWakeListener()
            case "wakeStop":
                // A turn (or the live voice call) is starting: the wake
                // listener stands down so the two never hold the mic
                // at the same time.
                wakeEnabled = false
                nativeListener.stopWake()
            case "setVoice":
                // Build 120: the saved voice choice (see voiceGender).
                let g = (dict["gender"] as? String ?? "").lowercased()
                if g == "woman" || g == "man" || g == "neutral" { voiceGender = g }
                voiceAccent = (dict["accent"] as? String ?? "").lowercased()
            case "speak":
                // Build 115: speak one system line natively (see
                // speechSynth above). One line at a time: a new line
                // stops the old, like conversation.js speak().
                // Build 120: a speak message may also carry the voice
                // choice directly (gender/accent); absent = the stored
                // setVoice choice.
                if let g = (dict["gender"] as? String)?.lowercased(),
                   g == "woman" || g == "man" || g == "neutral" { voiceGender = g }
                if let a = (dict["accent"] as? String)?.lowercased() { voiceAccent = a }
                speakNativeLine(text: dict["text"] as? String ?? "",
                                lang: dict["lang"] as? String ?? "en",
                                id: dict["id"] as? String ?? "")
            case "playClip":
                // Build 129: a recorded fixed line. Same id / events as
                // "speak"; any failure speaks the same text with the
                // phone voice, so the turn flow never hangs.
                playClip(url: dict["url"] as? String ?? "",
                         text: dict["text"] as? String ?? "",
                         lang: dict["lang"] as? String ?? "en",
                         id: dict["id"] as? String ?? "",
                         rate: (dict["rate"] as? NSNumber)?.floatValue ?? 1)
            case "stopSpeak":
                // Barge-in / tap: cut the native line at once (a
                // recorded clip too — build 129).
                AINNativeListener.setAppSpeaking(false)
                stopClip(report: true)
                if speechSynth.isSpeaking { speechSynth.stopSpeaking(at: .immediate) }
            case "setWakeWord":
                // The person said "change my wake word to …": keep the
                // new word on this phone and say it back through the page.
                let word = dict["word"] as? String ?? ""
                let saved = nativeListener.setWakeWord(word)
                postNativeListenJSON(function: "onWakeWordSet", payload: ["word": saved])
            case "haptic":
                // Build 128: short buzz with the high beep (listening
                // starts, medium) and the low beep (listening stops,
                // light); error = notification buzz. Page setting
                // "vibration on/off" decides whether this is sent.
                let style = (dict["style"] as? String ?? "").lowercased()
                DispatchQueue.main.async {
                    if style == "error" {
                        UINotificationFeedbackGenerator().notificationOccurred(.error)
                    } else {
                        UIImpactFeedbackGenerator(style: style == "light" ? .light : .medium).impactOccurred()
                    }
                }
            default:
                break
            }
        }

        /// Build 115, widened build 117: speak one line through
        /// AVSpeechSynthesizer — system lines AND answers/acks now
        /// ride this same synthesizer, voice and rate (one voice;
        /// WebKit answers alternating with native system lines was
        /// the "2 different voices" the user reported Dec 14).
        /// in the app's own audio session. Warm female voice first,
        /// never a known-male voice while another exists — the same
        /// rule conversation.js pickVoice() applies to WebKit voices.
        private func speakNativeLine(text: String, lang: String, id: String) {
            stopClip(report: true)   // build 129: never a clip under the phone voice
            let line = text.trimmingCharacters(in: .whitespacesAndNewlines)
            guard !line.isEmpty else {
                AINNativeListener.setAppSpeaking(false)
                postNativeListenJSON(function: "onSpeech", payload: ["id": id, "state": "ended"])
                return
            }
            if speechSynth.isSpeaking { speechSynth.stopSpeaking(at: .immediate) }
            let utterance = AVSpeechUtterance(string: line)
            utterance.voice = Self.pickNativeVoice(lang: lang, gender: voiceGender, accent: voiceAccent)
            // Build 122: slightly under the default rate (0.5) with
            // natural pitch — the default rate on a compact voice was
            // the robotic sound the user reported Dec 14. Applies to
            // every native line: greeting, answers, acks, handover.
            utterance.rate = 0.48
            utterance.pitchMultiplier = 1.0
            utterance.volume = 1.0
            // The mic may already be live (recognition starts at the
            // tap, before this greeting ends — build 122). Mark that
            // WE are speaking so the deaf detector does not count
            // our own voice echoing into the mic as the person
            // speaking to a dead recognizer. Cleared on finish /
            // cancel / stopSpeak below.
            AINNativeListener.setAppSpeaking(true)
            speechLineId = id
            speechUtterance = utterance
            speechSynth.speak(utterance)
        }

        // MARK: - Build 129: recorded fixed lines (docs/NATIVE-PLAYCLIP-PATCH.md)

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
            // The page's own origin (a preview deploy works too), else the site.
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
            // speakNativeLine reports started/ended under the same id
            // (its stopClip finds no player, so no spurious "cancelled").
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

        // Build 120: gender/accent steer the same name scoring.
        // Default (woman, no accent) is the old behaviour exactly.
        // An accent only steers English; another language keeps its
        // own voices.
        // Build 122: voice QUALITY is scored — the old picker never
        // looked at it, so a compact (robotic) voice won on name
        // alone while premium/enhanced voices sat unused (user,
        // Dec 14 night: "sounds AI/robotic"). Premium > enhanced >
        // compact/default within the same language+gender; a
        // personal voice (the person's own, iOS 17+) beats all.
        // Exact-locale still beats another region's premium voice,
        // so a chosen accent is never silently overridden, and the
        // wrong-gender penalty still beats any quality bonus.
        // Gender: name lists, plus voice.gender on iOS 17+ (premium
        // voices like Zoe/Evan/Nathan are not in the name lists).
        // The pick is cached per lang/gender/accent: enumerating
        // speechVoices() on every line delayed the greeting.
        private static var voiceCache: [String: AVSpeechSynthesisVoice] = [:]

        private static func voiceQualityName(_ voice: AVSpeechSynthesisVoice) -> String {
            if #available(iOS 16, *) {
                switch voice.quality {
                case .premium: return "premium"
                case .enhanced: return "enhanced"
                default: return "default"
                }
            }
            return "unknown"
        }

        private static func pickNativeVoice(lang: String, gender: String = "woman", accent: String = "") -> AVSpeechSynthesisVoice? {
            var want = lang.lowercased().replacingOccurrences(of: "_", with: "-")
            if !accent.isEmpty && (want == "en" || want.hasPrefix("en-")) { want = accent }
            let cacheKey = "\(want)|\(gender)"
            if let cached = voiceCache[cacheKey] { return cached }
            let wantLang = want.split(separator: "-").first.map(String.init) ?? "en"
            let femaleNames = ["samantha", "karen", "moira", "tessa", "veena", "fiona", "susan", "zira", "ava", "aria", "jenny", "sonia", "natasha", "kate", "serena", "allison", "joana", "zoe", "female"]
            let maleNames = ["alex", "daniel", "fred", "jorge", "thomas", "david", "mark", "james", "aaron", "arthur", "rishi", "gordon", "evan", "nathan", "tom", " male"]
            var best: AVSpeechSynthesisVoice?
            var bestScore = Int.min
            for voice in AVSpeechSynthesisVoice.speechVoices() {
                let vl = voice.language.lowercased()
                let name = voice.name.lowercased()
                var score = 0
                if vl == want { score += 30 }
                else if vl.split(separator: "-").first.map(String.init) == wantLang { score += 6 }
                else { continue }
                var female = femaleNames.contains { name.contains($0) }
                var male = maleNames.contains { name.contains($0) }
                if #available(iOS 17, *) {
                    if voice.gender == .female { female = true; male = false }
                    else if voice.gender == .male { male = true; female = false }
                    // The person's own personal voice first of all;
                    // novelty voices never (they are joke voices).
                    if voice.voiceTraits.contains(.isPersonalVoice) { score += 80 }
                    if voice.voiceTraits.contains(.isNoveltyVoice) { score -= 100 }
                }
                if gender == "man" {
                    if male && !female { score += 20 }
                    if female { score -= 50 }
                } else if gender == "woman" {
                    if female && !male { score += 20 }
                    if male { score -= 50 }
                }
                // Quality tier: premium > enhanced > compact/default.
                if #available(iOS 16, *) {
                    switch voice.quality {
                    case .premium: score += 20
                    case .enhanced: score += 12
                    default: break
                    }
                } else if voice.identifier.contains(".premium.") {
                    score += 20
                } else if voice.identifier.contains(".enhanced.") {
                    score += 12
                }
                if score > bestScore { bestScore = score; best = voice }
            }
            let picked = best ?? AVSpeechSynthesisVoice(language: want)
            if let picked = picked { voiceCache[cacheKey] = picked }
            return picked
        }

        // AVSpeechSynthesizerDelegate: report the line's life to the
        // page, so it knows she is talking (barge-in, idle clock) and
        // when the handover line has actually finished.
        func speechSynthesizer(_ synthesizer: AVSpeechSynthesizer, didStart utterance: AVSpeechUtterance) {
            guard utterance === speechUtterance else { return }
            // Build 122: name the voice actually speaking (and its
            // quality tier) so a trace can prove a premium/enhanced
            // voice was picked, not a compact one. Extra fields —
            // the page ignores what it does not read.
            var payload: [String: Any] = ["id": speechLineId, "state": "started"]
            if let v = utterance.voice {
                payload["voice"] = v.name
                payload["voiceQuality"] = Self.voiceQualityName(v)
            }
            postNativeListenJSON(function: "onSpeech", payload: payload)
        }

        func speechSynthesizer(_ synthesizer: AVSpeechSynthesizer, didFinish utterance: AVSpeechUtterance) {
            guard utterance === speechUtterance else { return }
            AINNativeListener.setAppSpeaking(false)
            postNativeListenJSON(function: "onSpeech", payload: ["id": speechLineId, "state": "ended"])
        }

        func speechSynthesizer(_ synthesizer: AVSpeechSynthesizer, didCancel utterance: AVSpeechUtterance) {
            guard utterance === speechUtterance else { return }
            AINNativeListener.setAppSpeaking(false)
            postNativeListenJSON(function: "onSpeech", payload: ["id": speechLineId, "state": "cancelled"])
        }

        /// Start the wake-word listener (foreground only, never during
        /// a turn). On hearing the wake word, tell the page, which
        /// starts a normal listening turn.
        private func startWakeListener() {
            guard !nativeListener.isRunning else { return }
            nativeListener.startWake { [weak self] in
                self?.postNativeListenJSON(function: "onWakeWord", payload: ["word": AINNativeListener.currentWakeWord])
            }
        }

        private func postNativeListenEvent(_ event: AINNativeListener.Event) {
            switch event {
            case .started(let engine):
                postNativeListenJSON(function: "onStarted", payload: ["engine": engine])
            case .result(let text, let isFinal, let engine, let alternatives, let confidence):
                var payload: [String: Any] = ["text": text, "isFinal": isFinal, "engine": engine]
                // Dec 23 (free order items 5-6): the other hearings + confidence, final results only —
                // the page already accepts them (turntalk.js nativeResult → finalWithHearing).
                if isFinal {
                    if !alternatives.isEmpty { payload["alternatives"] = alternatives }
                    if confidence > 0 { payload["confidence"] = confidence }
                }
                postNativeListenJSON(function: "onResult", payload: payload)
            case .error(let code):
                postNativeListenJSON(function: "onError", payload: ["code": code])
            case .diagnostic(let fields):
                postNativeListenJSON(function: "onDiagnostic", payload: fields)
            case .ended(let engine):
                postNativeListenJSON(function: "onEnded", payload: ["engine": engine])
            }
        }

        private func postNativeListenJSON(function: String, payload: [String: Any]) {
            guard let data = try? JSONSerialization.data(withJSONObject: payload, options: []),
                  let json = String(data: data, encoding: .utf8) else { return }
            DispatchQueue.main.async { [weak self] in
                self?.mainWebView?.evaluateJavaScript(
                    "window.BAIN_NATIVE_LISTEN && BAIN_NATIVE_LISTEN.\(function)(\(json))",
                    completionHandler: nil
                )
            }
        }

        @objc func noteUserActivity() { IdleGuard.shared.noteActivity() }

        // MARK: - Navigation

        func webView(
            _ webView: WKWebView,
            decidePolicyFor navigationAction: WKNavigationAction,
            decisionHandler: @escaping (WKNavigationActionPolicy) -> Void
        ) {
            guard let url = navigationAction.request.url else {
                decisionHandler(.allow)
                return
            }

            // Email and phone links: hand them to the system (Mail, Phone).
            if let scheme = url.scheme, scheme != "http", scheme != "https" {
                if UIApplication.shared.canOpenURL(url) {
                    UIApplication.shared.open(url)
                }
                decisionHandler(.cancel)
                return
            }

            // Our own site stays inside the app.
            if url.host == AINShopWebView.siteHost {
                decisionHandler(.allow)
                return
            }

            // Anything else (a store page, any other website) opens in
            // Safari and never loads inside the app. This also catches
            // the site's own fallback: if window.open() returns nothing,
            // the site sets location.href to the store, which lands here.
            UIApplication.shared.open(url)
            decisionHandler(.cancel)
        }

        func webView(
            _ webView: WKWebView,
            decidePolicyFor navigationResponse: WKNavigationResponse,
            decisionHandler: @escaping (WKNavigationResponsePolicy) -> Void
        ) {
            decisionHandler(.allow)
        }

        // target="_blank" links and window.open() come here. A store link
        // gets a throwaway web view whose navigation is caught by the
        // decidePolicy above (off-site -> Safari, exactly once). Our own
        // site's links load in the main web view instead.
        func webView(
            _ webView: WKWebView,
            createWebViewWith configuration: WKWebViewConfiguration,
            for navigationAction: WKNavigationAction,
            windowFeatures: WKWindowFeatures
        ) -> WKWebView? {
            guard let url = navigationAction.request.url else { return nil }

            if url.host == AINShopWebView.siteHost {
                mainWebView?.load(URLRequest(url: url))
                return nil
            }

            let popup = WKWebView(frame: .zero, configuration: configuration)
            popup.navigationDelegate = self
            popup.uiDelegate = self
            popupWebViews.append(popup)
            return popup
        }

        // MARK: - Microphone and camera

        // The page asks for the microphone (voice call) or the camera
        // (barcode scan, "what is this?"). Grant it only when the request
        // comes from our own site; every other site is refused.
        func webView(
            _ webView: WKWebView,
            requestMediaCapturePermissionFor origin: WKSecurityOrigin,
            initiatedByFrame frame: WKFrameInfo,
            type: WKMediaCaptureType,
            decisionHandler: @escaping (WKPermissionDecision) -> Void
        ) {
            if origin.host == AINShopWebView.siteHost {
                decisionHandler(.grant)
            } else {
                decisionHandler(.deny)
            }
        }

        // MARK: - JavaScript dialogs (the site rarely uses them; answer
        // them instead of letting the page wait forever).

        func webView(
            _ webView: WKWebView,
            runJavaScriptAlertPanelWithMessage message: String,
            initiatedByFrame frame: WKFrameInfo,
            completionHandler: @escaping () -> Void
        ) {
            completionHandler()
        }

        func webView(
            _ webView: WKWebView,
            runJavaScriptConfirmPanelWithMessage message: String,
            initiatedByFrame frame: WKFrameInfo,
            completionHandler: @escaping (Bool) -> Void
        ) {
            completionHandler(false)
        }

        func webView(
            _ webView: WKWebView,
            runJavaScriptTextInputPanelWithPrompt prompt: String,
            defaultText: String?,
            initiatedByFrame frame: WKFrameInfo,
            completionHandler: @escaping (String?) -> Void
        ) {
            completionHandler(nil)
        }

        // MARK: - Recovery

        // If the web page crashes, load the site again.
        func webViewWebContentProcessDidTerminate(_ webView: WKWebView) {
            webView.load(URLRequest(url: AINShopWebView.loadURL))
        }

        // The site finished loading. The splash logo stays up until the
        // person taps it (Build 111: no auto-listen on open) — this only
        // marks the page loaded, so a tap from before the load can start
        // listening now instead of being lost. Nothing starts listening
        // here on its own.
        func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
            NotificationCenter.default.post(name: .ainShopSiteReady, object: nil)
            pageLoaded = true
            if pendingSplashTap {
                pendingSplashTap = false
                postNativeListenJSON(function: "onSplashTap", payload: [:])
            }
        }

        // If the site cannot be reached at all (no internet), show a
        // plain message instead of a blank page. The user relaunches
        // the app to try again.
        func webView(
            _ webView: WKWebView,
            didFailProvisionalNavigation navigation: WKNavigation!,
            withError error: Error
        ) {
            let message = """
            <html><body style="background:#000;color:#fff;font-family:-apple-system;font-size:22px;padding:40px;">
            <h1>AIN Shop</h1>
            <p>The shop could not be reached. Please check your internet connection and open the app again.</p>
            </body></html>
            """
            webView.loadHTMLString(message, baseURL: AINShopWebView.siteURL)
        }
    }
}

// The site finished loading: posted by the Coordinator's
// webView(_:didFinish:). Build 111: the splash no longer fades on this
// — it waits for a tap. The person tapped anywhere on the logo screen:
// posted by ContentView, the Coordinator tells the page to start
// listening (onSplashTap).
extension Notification.Name {
    static let ainShopSiteReady = Notification.Name("ainShopSiteReady")
    static let ainShopSplashTapped = Notification.Name("ainShopSplashTapped")
}

// MARK: - Native listening: SpeechAnalyzer (iOS 26+) with SFSpeechRecognizer fallback
//
// What this is (TEST COPY ONLY, Dec 2026, research report section 2.1):
// the phone's own on-device speech recognition, run natively instead of
// in the web page. Apple's SpeechAnalyzer (iOS 26+) replaces
// SFSpeechRecognizer: entirely on-device, long-form, no duration cap,
// system-managed models — nothing in the app bundle, no model download
// by the app. The old SFSpeechRecognizer stays as the fallback for
// iOS 15–25 and for any phone where the new path cannot run.
//
// HOW IT IS WIRED — READ BEFORE CHANGING:
// The wrapper shipped with NO native speech code at all: listening
// happened in the web page (Web Speech / OpenAI Realtime in the web
// view). There was no SFSpeechRecognizer listener to swap. So this
// class is dormant by default: it only runs when the page asks for it
// through the "ainNativeListen" message handler (see Coordinator above).
// The page asks FIRST whenever it runs inside the app (turntalk.js,
// test copy Dec 3): webkitSpeechRecognition in the web view starts but
// never delivers a word (WebKit bug 321436), so the phone's own listener
// is the primary path and the web listener is only the fallback. The
// page-side opt-in lives in turntalk.js, not here — do not wire it here,
// and do not start this listener at launch: native listening and the
// web voice call must never hold the microphone at the same time.
//
// NEVER A DEAD MIC — the order inside start():
//   1. SpeechAnalyzer, but ONLY if the system model is already on the
//      phone. If AssetInventory says a download is needed, we do NOT
//      download it (no model download, per the task) — fall through.
//   2. SFSpeechRecognizer, the listener the wrapper already had
//      permission for (Info.plist NSSpeechRecognitionUsageDescription).
//   3. If both fail, an error goes back to the page and the page keeps
//      its own web voice path. Nothing here disables that path.
// No new permission: both paths use the microphone + speech-recognition
// permissions the wrapper already declares. No bundle change, no bundle
// ID change, no site URL change.
//
// UNCOMPILED — NO MAC HERE (Dec 2026): this code was written against
// Apple's SpeechAnalyzer documentation (developer.apple.com/
// documentation/speech/speechanalyzer, read 2026-12-03) and has NOT
// been built. It needs Xcode 26 (iOS 26 SDK) to compile — the
// SpeechAnalyzer symbols do not exist in older SDKs — and the project
// also needs SWIFT_VERSION raised from 5.0 to at least 5.5, because
// SpeechAnalyzer is async-only (AsyncStream / async sequences) and
// Swift 5.0 language mode has no async/await. Do NOT claim it builds
// until a Mac or Codemagic build says so.
//
// DEC 7 CRASH FIX (build 108 closed on its own ~20 s after the tap to
// listen; Apple recorded 2 crashes, no symbolicated report — the user
// did not tap Share, so this is diagnosed from the code alone):
// the old code had three unguarded races, all at the listen -> stop /
// restart transition, which is exactly where the 10 s watchdog and the
// 18 s idle timer fire:
//   1. A start() Task kept running after stop(): start() launched an
//      unstructured Task that awaited permission / locale / model
//      checks, and stop() could run while it was still suspended.
//      When the Task resumed it started a NEW engine, set isRunning
//      back to true and fired .started — after the page had already
//      ended the session and handed over to the live voice call.
//      Two mic owners, stale events arriving out of order (the
//      button flickering back to yellow with ghosted overlapping
//      text), and an engine torn down while its tap was still firing.
//   2. Teardown flushed the analyzer converter WHILE the audio tap
//      was still converting: resetForRestart() called analyzerStop()
//      (converter.flush() + stream finish) BEFORE engine.stop() /
//      removeTap(). AnalyzerInputConverter is stateful and not
//      thread-safe — convert() on the real-time audio thread racing
//      flush() on the main thread is a heap-corruption crash.
//   3. warmUp() downloaded the system speech model at launch, against
//      this file's own "no model download" rule — a large download
//      racing the first listen's asset check on the same asset store.
// The fix, below: every engine-lifecycle step runs on one serial
// queue; a generation counter makes a stale start Task abort instead
// of resurrecting a stopped session; teardown stops the engine and
// removes the tap BEFORE flushing the converter, with a lock around
// convert/flush/append; and warmUp() only checks whether the model is
// already on the phone — it never downloads. The four Dec 6 fixes
// (warm-up, recognition mode re-assert, barge-in/final-only,
// post-turn results) are all kept.
final class AINNativeListener {
    enum Event {
        case started(engine: String)
        /// Dec 23: alternatives/confidence are filled on final results by the
        /// recognizer path; empty / 0 when the engine gives none.
        case result(text: String, isFinal: Bool, engine: String, alternatives: [[String: Any]], confidence: Double)
        case error(code: String)
        /// Dec 12 listener fix: one diagnostics snapshot (stage + fields).
        /// Never carries transcript text — lengths and timings only — so
        /// the page can upload it to /api/ai/fail and a silent failure
        /// can never happen again.
        case diagnostic([String: String])
        /// The engine ended on its own after finalizing (silence
        /// endpoint): the page restarts listening for the next turn.
        case ended(engine: String)
    }

    // MARK: - Diagnostics (Dec 12 listener fix)
    /// Per-session counters, updated from the real-time audio tap under
    /// a lock, read when a snapshot is emitted. This is what was
    /// missing for a week of guessing: buffers tapped vs yielded,
    /// mic level, conversion errors, and the times of first buffer /
    /// first partial / final.
    final class Diag {
        private let lock = NSLock()
        let t0 = Date()
        var fields: [String: String] = [:]
        var buffers = 0
        var yielded = 0
        var convertFailures = 0
        var firstConvertError = ""
        var maxRMS: Float = 0
        var speechAt: Date?
        var lastSpeechAt: Date?
        var firstBufferAt: Date?
        /// Build 115: when the most recent tap buffer arrived. The
        /// continuous flow watchdog reads this — build 114's failure
        /// was a burst of 8 buffers (~0.68 s) then death, which a
        /// one-shot "any buffers yet?" check cannot see.
        var lastBufferAt: Date?
        var firstPartialAt: Date?
        var finalAt: Date?
        var resultCount = 0
        var endpointFired = false
        var deafFired = false
        /// Build 122 staged deaf detection: accumulated seconds of
        /// LOUD speech (RMS > 0.1, our own voice excluded) with zero
        /// partials, and the highest deaf stage already fired
        /// (1 = restart analyzer, 2 = legacy recognizer,
        /// 3 = hand over). Dec 14 night: RMS 0.40, zero partials,
        /// the one-shot legacy fallback failed and the turn died
        /// claiming a live call that never opened.
        var loudSpeechSeconds: TimeInterval = 0
        var lastMeterAt: Date?
        var deafStageFired = 0
        /// Build 116: the latest partial transcript and how the turn
        /// ended (silence-complete / silence-incomplete / cap /
        /// cap-hard) — completeness-aware endpointing reads the words,
        /// and the diag snapshot proves which rule fired.
        var lastPartialText = ""
        var endpointReason = ""
        func note(_ k: String, _ v: String) { lock.lock(); fields[k] = v; lock.unlock() }
        /// Build 114: locked read for the zero-buffer watchdog (the tap
        /// increments under tapLock + this lock; the watchdog reads on
        /// the listener queue).
        func bufferCount() -> Int { lock.lock(); defer { lock.unlock() }; return buffers }
        /// Build 122: locked result count (error paths ask whether
        /// anything was ever heard before choosing a fallback).
        func resultCountValue() -> Int { lock.lock(); defer { lock.unlock() }; return resultCount }
        /// Build 115: seconds since the last tap buffer (nil = none yet),
        /// and whether any result has streamed — the flow watchdog's inputs.
        func flowState() -> (lastBufferAge: TimeInterval?, results: Int) {
            lock.lock(); defer { lock.unlock() }
            return (lastBufferAt.map { Date().timeIntervalSince($0) }, resultCount)
        }
        /// Build 116 completeness, tightened build 117: does the
        /// latest partial sound finished? Trailing conjunction /
        /// preposition / filler / article ("shoes for…", "red and…",
        /// "size…") = incomplete, wait longer so hesitant speakers are
        /// never cut off. Build 116 called every other fragment
        /// "complete" and closed the turn after 0.5 s of silence,
        /// chopping sentences into pieces ("black skinny slim skinny
        /// slim" — Dec 14 test). Now complete needs >= 3 content
        /// words, a known shopping noun ("red shoes", "kitchen
        /// faucet"), or a lone command word ("yes", "stop");
        /// fragments default to incomplete (2.5 s). Same word lists
        /// as turntalk.js completeness() — keep the two in step.
        func completeness() -> String {
            let words = lastPartialText.lowercased()
                .components(separatedBy: CharacterSet.alphanumerics.inverted)
                .filter { !$0.isEmpty }
            guard let last = words.last else { return "unknown" }
            let tail: Set<String> = ["and", "or", "but", "for", "with", "without",
                "to", "the", "a", "an", "of", "in", "on", "at", "by", "from",
                "than", "then", "if", "because", "um", "uh", "er",
                "size", "number", "color", "colour"]
            if tail.contains(last) { return "incomplete" }
            // Content words: the spoken wrapper stripped, stop words
            // dropped — same rule as turntalk.js specContentWords.
            let lead: Set<String> = ["i", "want", "need", "would", "like",
                "looking", "look", "find", "search", "show", "get", "buy",
                "give", "me", "please", "can", "you", "could", "for",
                "a", "an", "the", "some"]
            var rest = words
            while rest.count > 1, let first = rest.first, lead.contains(first) {
                rest.removeFirst()
            }
            let stop: Set<String> = ["i", "me", "my", "the", "a", "an",
                "please", "for", "to", "of", "in", "on", "at", "with",
                "and", "or", "some", "any", "want", "need", "looking",
                "look", "find", "search", "show", "get", "buy", "give",
                "can", "you", "could", "would", "like", "um", "uh", "er"]
            let content = rest.filter { !stop.contains($0) }
            if content.isEmpty { return "incomplete" }
            if content.count >= 3 { return "complete" }
            let nouns: Set<String> = ["shoes", "shoe", "sneakers", "sneaker",
                "boots", "boot", "sandals", "tie", "ties", "dress",
                "dresses", "shirt", "shirts", "pants", "jeans", "jacket",
                "coat", "hat", "gloves", "socks", "faucet", "faucets",
                "bottle", "bottles", "diapers", "diaper", "stroller",
                "headphones", "earbuds", "perfume", "screws", "screw",
                "drywall", "lamp", "chair", "table", "sofa", "bed",
                "phone", "laptop", "tv", "watch", "bag", "toys", "toy",
                "lego", "curtains", "curtain", "rug", "pillow", "blanket",
                "towel", "soap", "shampoo", "toothbrush", "player",
                "groceries", "milk", "bread", "eggs", "cheese", "chicken",
                "coffee", "crib", "bike", "bicycle", "helmet", "glasses",
                "sunglasses", "wallet", "belt", "skirt", "sweater",
                "hoodie", "shorts", "underwear", "bra", "bras", "makeup",
                "lipstick", "game", "games", "book", "books", "charger",
                "cable", "battery", "batteries", "fridge", "oven",
                "washer", "dryer", "vacuum", "blender", "toaster",
                "microwave", "sink", "toilet", "shower", "mirror", "desk",
                "couch", "mattress", "sheets", "wipes", "formula",
                "pacifier"]
            if content.contains(where: { nouns.contains($0) }) { return "complete" }
            let commands: Set<String> = ["yes", "no", "stop", "next",
                "back", "any", "all", "cancel", "goodbye", "thanks",
                "okay", "ok", "right", "correct", "sure", "yeah", "nope"]
            if content.count == 1, commands.contains(content[0]) { return "complete" }
            return "incomplete"
        }
        /// One tap buffer's metering, under the lock. Returns which
        /// detector fired: endpoint (speech, results, then silence —
        /// build 117: 0.9 s after a complete intent, 2.5 s after an
        /// incomplete tail, 1 s when unknown; hard turn cap ~12 s at
        /// a micro-pause, 15 s no matter what) or deaf (clear speech
        /// 3 s, zero partials). Zero buffers can fire neither — that
        /// is the watchdog's job (build 114). Dec 13 (build 115): the
        /// mic flowed and words streamed, but speech kept arriving so
        /// the 1 s silence never came and turns ran 10-45 s with no
        /// answer — the cap is what makes that impossible now.
        func meter(rms: Float) -> (endpoint: Bool, deafStage: Int) {
            lock.lock(); defer { lock.unlock() }
            let now = Date()
            // Build 122: accumulate loud-speech time buffer by
            // buffer (dt capped, so a stall cannot fake seconds of
            // speech). Our own spoken lines echoing into the mic do
            // not count — recognition now starts before the greeting
            // ends, and she must not declare herself deaf for
            // hearing herself.
            if let lastMeter = lastMeterAt, rms > 0.1, resultCount == 0,
               !AINNativeListener.isAppSpeaking {
                loudSpeechSeconds += min(now.timeIntervalSince(lastMeter), 0.2)
            }
            lastMeterAt = now
            if firstBufferAt == nil { firstBufferAt = now }
            lastBufferAt = now
            buffers += 1
            if rms > maxRMS { maxRMS = rms }
            if rms > 0.03 {
                if speechAt == nil { speechAt = now }
                lastSpeechAt = now
            }
            if !endpointFired, resultCount > 0, let speech = speechAt, let last = lastSpeechAt {
                let silence = now.timeIntervalSince(last)
                let span = now.timeIntervalSince(speech)
                if span >= 15.0 {
                    endpointFired = true
                    endpointReason = "cap-hard"
                    return (true, 0)
                }
                if span >= 12.0, silence >= 0.3 {
                    endpointFired = true
                    endpointReason = "cap"
                    return (true, 0)
                }
                let c = completeness()
                let need = c == "complete" ? 0.9 : (c == "incomplete" ? 2.5 : 1.0)
                if silence > need {
                    endpointFired = true
                    endpointReason = "silence-" + c
                    return (true, 0)
                }
            }
            // Build 122 staged deaf, zero partials throughout:
            // loud speech (RMS > 0.1) 2 s -> restart the analyzer
            // once mid-turn; still nothing at 3 s -> legacy
            // recognizer; still nothing at 4 s of loud speech ->
            // hand over (error to the page, live call). Each stage
            // gets ~1 s to produce a first partial — the old single
            // 3 s jump straight to legacy gave the analyzer no
            // second chance and bounded nothing after the fallback
            // failed. Quieter speech (never loud) keeps a slower
            // version of the same ladder: legacy at 4.5 s of speech,
            // handover at 6 s. Recent speech required, so a person
            // who simply stopped talking is never handed over.
            if resultCount == 0, let last = lastSpeechAt,
               now.timeIntervalSince(last) < 1.5 {
                var desired = 0
                if loudSpeechSeconds >= 4.0 { desired = 3 }
                else if loudSpeechSeconds >= 3.0 { desired = 2 }
                else if loudSpeechSeconds >= 2.0 { desired = 1 }
                if let speech = speechAt {
                    let speakingFor = now.timeIntervalSince(speech)
                    if speakingFor > 6.0 { desired = max(desired, 3) }
                    else if speakingFor > 4.5 { desired = max(desired, 2) }
                }
                if desired > deafStageFired {
                    deafStageFired = desired
                    deafFired = true
                    return (false, desired)
                }
            }
            return (false, 0)
        }
        /// One recognizer result, under the lock (build 114: meter()
        /// reads resultCount under the same lock).
        func noteResult(text: String, isFinal: Bool) {
            lock.lock(); defer { lock.unlock() }
            if firstPartialAt == nil { firstPartialAt = Date() }
            if isFinal { finalAt = Date() }
            // Build 116: keep the latest words for completeness-aware
            // endpointing (never uploaded — snapshot carries only the
            // completeness class and endpoint reason).
            if !text.isEmpty { lastPartialText = text }
            resultCount += 1
        }
        func ms(_ d: Date?) -> String { d.map { String(Int($0.timeIntervalSince(t0) * 1000)) } ?? "-1" }
        func snapshot(stage: String) -> [String: String] {
            lock.lock(); defer { lock.unlock() }
            var f = fields
            f["stage"] = stage
            f["buffers"] = String(buffers)
            f["yielded"] = String(yielded)
            f["convertFailures"] = String(convertFailures)
            if !firstConvertError.isEmpty { f["convertError"] = firstConvertError }
            f["maxRMS"] = String(format: "%.4f", maxRMS)
            f["firstBufferMs"] = ms(firstBufferAt)
            f["lastBufferMs"] = ms(lastBufferAt)
            f["speechMs"] = ms(speechAt)
            f["firstPartialMs"] = ms(firstPartialAt)
            f["finalMs"] = ms(finalAt)
            f["results"] = String(resultCount)
            f["loudSpeechMs"] = String(Int(loudSpeechSeconds * 1000))
            if deafStageFired > 0 { f["deafStage"] = String(deafStageFired) }
            if !endpointReason.isEmpty { f["endpointReason"] = endpointReason }
            f["completeness"] = completeness()
            f["elapsedMs"] = String(Int(Date().timeIntervalSince(t0) * 1000))
            return f
        }
    }
    /// Diagnostics of the live turn session (nil in wake mode).
    private var diag: Diag?
    /// True while an endpoint finalize is flushing: no double finish.
    private var finishing = false
    /// Product words the recognizer should expect (shopping names).
    /// Build 123 (Dec 14 11 PM test): "cotton linens" was heard as
    /// "cartoons" — the old list had ten phrases and no bedding,
    /// materials, sizes, stores or brands at all. This is the
    /// shopping vocabulary a blind shopper actually says, so the
    /// recognizer biases toward product words over sound-alikes.
    /// Phrases, not single common words, so ordinary speech is not
    /// pulled sideways. Applied to BOTH engines (SpeechAnalyzer
    /// context and the legacy request's contextualStrings).
    static let contextualPhrases = [
        "AIN Shop", "Hey AIN Shop", "I said", "I meant",
        // bedding / home textiles (the Dec 14 mishearing)
        "cotton linens", "100% cotton linens", "bed linens", "queen size linens",
        "king size sheets", "bed sheets", "sheet set", "fitted sheet", "flat sheet",
        "pillowcase", "pillow cases", "bed pillows", "queen pillows", "duvet cover",
        "comforter", "blanket", "mattress", "mattress topper", "bath towels",
        "hand towels", "washcloths", "curtains", "area rug",
        // materials / sizes / colours people name
        "100 percent cotton", "cotton", "linen", "wool", "leather", "silk",
        "queen size", "king size", "twin size", "full size", "extra large",
        "size ten", "wide width", "waterproof", "wireless", "organic", "kosher",
        // clothing / shoes
        "running shoes", "sneakers", "winter boots", "sandals", "dress shoes",
        "t-shirt", "hoodie", "winter coat", "jeans", "dress pants", "socks",
        "underwear", "pajamas", "swimsuit", "gloves", "winter hat",
        // baby / kids
        "baby bottles", "baby formula", "diapers", "baby wipes", "stroller",
        "car seat", "pacifier", "kids shoes",
        // kitchen / home / tools
        "coffee maker", "air fryer", "toaster oven", "frying pan", "knife set",
        "kitchen faucet", "bathroom faucet", "drywall screws", "wood screws",
        "power drill", "tape measure", "light bulbs", "batteries", "extension cord",
        // electronics / health / beauty
        "headphones", "earbuds", "phone charger", "laptop", "tablet", "television",
        "vitamins", "toothpaste", "shampoo", "sunscreen", "perfume", "groceries",
        // stores / brands shoppers name
        "Walmart", "Target", "Amazon", "Costco", "Home Depot", "Lowe's", "IKEA",
        "Best Buy", "Macy's", "Kohl's", "Nike", "Adidas", "Apple", "Samsung",
        "Sony", "Dyson", "KitchenAid", "Cuisinart", "Lego",
    ]

    // BEGIN GENERATED hearing hints — ain-shop-shared/tools/make-hearing-vocab.mjs (never edit by hand)
    static let hearingHintWords: [String] = [
        "Sam Edelman", "Steve Madden", "New Balance", "Calvin Klein", "Michael Kors", "Ralph Lauren",
        "Tommy Hilfiger", "North Face", "Under Armour", "Kate Spade", "Tory Burch", "Vince Camuto", "Cole Haan",
        "Kenneth Cole", "Dr Martens", "Stuart Weitzman", "Marc Fisher", "Franco Sarto", "Dolce Vita", "Free People",
        "True Religion", "American Eagle", "Old Navy", "Banana Republic", "Nike", "Adidas", "Puma", "Reebok",
        "Asics", "Skechers", "Vans", "Converse", "Crocs", "Toms", "Sorel", "Ugg", "Clarks", "Merrell", "Keen",
        "Timberland", "Birkenstock", "Hoka", "Brooks", "Saucony", "Mizuno", "Fila", "Columbia", "Patagonia", "shoes",
        "socks", "bags", "hats", "shirts", "jeans", "dresses", "jackets", "bra", "ties", "suits", "vests", "belts",
        "scarves", "gloves", "swimsuits", "pyjamas", "sofas", "tables", "chairs", "beds", "lamps", "desks", "pans",
        "pots", "knives", "plates", "bowls", "mugs", "phones", "tvs", "headphones", "chargers", "cables", "speakers",
        "cameras", "laptops", "tablets", "shampoos", "conditioners", "perfumes", "lipsticks", "mascaras", "dolls",
        "strollers", "cribs", "diapers",
    ]
    // END GENERATED hearing hints

    /// Free order item 4 on iPhone (Dec 23, 2026): the shopping phrases above
    /// plus the ONE brand/item hint list every platform uses (hearing.js
    /// hintWords = Android Hearing.hintWords: Sam Edelman, Steve Madden, …),
    /// no duplicates — exactly how Android builds its BIASING_STRINGS.
    /// Used by BOTH engines.
    static let listenerPhrases: [String] = {
        var seen = Set<String>()
        var out: [String] = []
        for w in contextualPhrases + hearingHintWords where seen.insert(w.lowercased()).inserted { out.append(w) }
        return out
    }()

    /// Free order items 5-6 on iPhone (Dec 23, 2026): the recognizer's other
    /// hearings (best first, up to 4 more — Android keeps 5 in all) with
    /// their average word confidence, plus the top hearing's confidence.
    /// Final results only (partial results carry no confidence). The page
    /// (turntalk.js finalWithHearing → hearing.js pick / unsure) chooses the
    /// hearing that fits the catalog and asks ONE short question only when
    /// really unsure — the same rules Android runs (rules/Hearing.kt).
    static func hearings(_ result: SFSpeechRecognitionResult) -> ([[String: Any]], Double) {
        guard result.isFinal else { return ([], 0) }
        func avg(_ t: SFTranscription) -> Double {
            let segs = t.segments
            if segs.isEmpty { return 0 }
            var sum = 0.0
            for seg in segs { sum += Double(seg.confidence) }
            return sum / Double(segs.count)
        }
        let best = result.bestTranscription.formattedString.trimmingCharacters(in: .whitespacesAndNewlines)
        var seen = Set<String>([best.lowercased()])
        var alts: [[String: Any]] = []
        for t in result.transcriptions {
            if alts.count >= 4 { break }
            let text = t.formattedString.trimmingCharacters(in: .whitespacesAndNewlines)
            if text.isEmpty || !seen.insert(text.lowercased()).inserted { continue }
            alts.append(["text": text, "confidence": avg(t)])
        }
        return (alts, avg(result.bestTranscription))
    }

#if AIN_ANALYZER_ALTERNATES
    /// Dec 24: the same shape as hearings() above, for the iOS 27 SpeechAnalyzer
    /// path: up to 4 other hearings with their average word confidence, plus the
    /// top hearing's confidence. Final results only.
    @available(iOS 27, *)
    static func analyzerHearings(_ result: DictationTranscriber.Result) -> ([[String: Any]], Double) {
        func conf(_ s: AttributedString) -> Double {
            var sum = 0.0
            var n = 0
            for run in s.runs { if let c = run.transcriptionConfidence { sum += Double(c); n += 1 } }
            return n > 0 ? sum / Double(n) : 0
        }
        let best = String(result.text.characters).trimmingCharacters(in: .whitespacesAndNewlines)
        var seen = Set<String>([best.lowercased()])
        var alts: [[String: Any]] = []
        for a in result.alternatives {
            if alts.count >= 4 { break }
            let text = String(a.characters).trimmingCharacters(in: .whitespacesAndNewlines)
            if text.isEmpty || !seen.insert(text.lowercased()).inserted { continue }
            alts.append(["text": text, "confidence": conf(a)])
        }
        return (alts, conf(result.text))
    }
#endif

    /// True on iOS 27+, where the SpeechAnalyzer path exists.
    /// (The path needs iOS 27, not 26: AnalyzerInputConverter, which
    /// feeds the engine's audio into the analyzer, is iOS 27+.)
    static var supportsSpeechAnalyzer: Bool {
        if #available(iOS 27, *) { return true }
        return false
    }

    /// Which listener a "start" would prefer on this phone.
    static var preferredEngineName: String {
        supportsSpeechAnalyzer ? "speech-analyzer" : "speech-recognizer"
    }

    // --- Dec 7 crash fix: one serial queue owns every engine-lifecycle
    // step (start, stop, teardown, tap install/remove). Nothing touches
    // audioEngine / the tasks / the converter from outside it, except
    // through the small async hops below. A generation counter, bumped
    // on every teardown, makes a stale async start Task abort instead
    // of starting an engine after its session was stopped.
    private let queue = DispatchQueue(label: "com.natimedwed.ainshop.native-listen")
    /// Weak-reference box for hopping from a Task back onto the
    /// listener queue: a weak reference read is synchronized by the
    /// runtime, so the box is safe to capture in a @Sendable closure,
    /// and all listener state is then touched only on the serial
    /// queue. (Build 113 compile fix: capturing self directly in
    /// those closures warned as non-Sendable.)
    private final class WeakListener: @unchecked Sendable {
        weak var listener: AINNativeListener?
        init(_ listener: AINNativeListener) { self.listener = listener }
    }
    private var generation = 0
    /// The in-flight start Task (turn or wake): cancelled on teardown so
    /// it cannot resume later and resurrect a stopped session.
    private var startTask: Task<Void, Never>?

    // isRunning / lastEngineName are read from the main thread (the
    // Coordinator's "status" answer) and written only on the queue
    // (through the underscored storage below — never the property
    // itself from a queue block, or it would deadlock on queue.sync).
    private var _isRunning = false
    var isRunning: Bool { queue.sync { _isRunning } }
    /// Engine of the last session ("speech-analyzer" / "speech-recognizer" / "none").
    private var _lastEngineName = "none"
    var lastEngineName: String { queue.sync { _lastEngineName } }
    /// True while the wake-word listener (not a turn) is running.
    private var _isWakeRunning = false
    var isWakeRunning: Bool { queue.sync { _isWakeRunning } }

    /// Launch warm-up (Dec 6 fix 1: slow start). The first tap was slow
    /// because everything happened on tap: authorization, the locale
    /// lookup, the system-model check. warmUp() does them once at
    /// launch, in the background, and remembers the answers, so the
    /// first tap only has to start the engine. It never holds the
    /// microphone and never starts listening on its own.
    private static var warmUpStarted = false
    private static var warmedLocale: Locale?
    private static var modelReady = false

    // Build 110 warm-up cache: one entry per warmed locale — the
    // supported locale, whether the system model is on the phone, and
    // the best audio format for that locale. warmUp() fills the phone
    // locale at launch; warmLocale() fills the app's chosen language
    // (posted by the page). launchAnalyzer uses a warmed entry and
    // skips the slow supportedLocale / asset / format checks, so the
    // first tap starts at once. An entry is only stored when the model
    // IS on the phone: when it is not, the tap takes the normal path
    // (which may find the model later) and falls back to the old
    // listener — never a model download, as before.
    private struct WarmedLocale {
        var locale: Locale
        var modelReady: Bool
        var audioFormat: AVAudioFormat?
    }
    private static var warmedEntries: [String: WarmedLocale] = [:]

    /// Build 114: pin a region onto a bare language. The page asks for
    /// "en", and supportedLocale(equivalentTo:) resolved it to en_AU,
    /// en_CA and en_US on different taps (build 113 traces) — the
    /// warmed model/assets for one region never matched the next tap's
    /// resolution. A bare language gets the phone's region when the
    /// phone speaks that language, else a fixed default region, so the
    /// resolved locale — and the warmed entry key — is stable.
    static func pinnedLocale(identifier: String?) -> Locale {
        let raw = (identifier ?? "").trimmingCharacters(in: .whitespacesAndNewlines)
        let id = raw.isEmpty ? Locale.current.identifier : raw
        let parts = id.replacingOccurrences(of: "-", with: "_").split(separator: "_").map(String.init)
        guard let lang = parts.first, !lang.isEmpty else { return Locale.current }
        if parts.count > 1, parts[1].count == 2 {
            return Locale(identifier: "\(lang)_\(parts[1].uppercased())")
        }
        let current = Locale.current.identifier.replacingOccurrences(of: "-", with: "_").split(separator: "_").map(String.init)
        if current.first == lang, current.count > 1, current[1].count == 2 {
            return Locale(identifier: "\(lang)_\(current[1].uppercased())")
        }
        let defaults = ["en": "US", "he": "IL", "es": "US", "pt": "BR", "zh": "CN"]
        if let region = defaults[lang] { return Locale(identifier: "\(lang)_\(region)") }
        return Locale(identifier: lang)
    }

    /// Warm the listener up at app launch. Safe to call more than once.
    /// Dec 12 listener fix: warm-up DOES download the system model at
    /// launch when it is missing — serialized in warmLocaleEntry, long
    /// before any tap, so it cannot race a listen (the Dec 7 concern).
    /// A missing model was one ranked cause of total silence: the tap
    /// fell back to a recognizer that also had no assets. If the
    /// download is deferred, nothing is cached and the tap falls back
    /// exactly as before, with diagnostics saying why.
    /// Build 110: the launch warm-up now also caches the best audio
    /// format, and warmLocaleEntry() is shared with warmLocale().
    static func warmUp() {
        guard !warmUpStarted else { return }
        warmUpStarted = true
        Task {
            let status = await Self.requestAuthorization()
            guard status == .authorized else { return }
            if #available(iOS 27, *) {
                await Self.warmLocaleEntry(Self.pinnedLocale(identifier: Locale.current.identifier))
            }
        }
    }

    /// Warm one locale the same way warmUp() warms the phone locale:
    /// supported locale + model check + audio format, cached for the
    /// first tap. Called by the page for the app's chosen language.
    /// Dedup: a locale already warmed is skipped.
    static func warmLocale(localeIdentifier: String?) {
        guard #available(iOS 27, *) else { return }
        let id = (localeIdentifier ?? "").trimmingCharacters(in: .whitespacesAndNewlines)
        guard !id.isEmpty else { return }
        // Build 114: warm under the PINNED identifier, the same key the
        // tap looks up — warming "en" and tapping "en" used to resolve
        // to different regions and miss each other.
        let pinned = pinnedLocale(identifier: id)
        guard warmedEntries[pinned.identifier] == nil else { return }
        Task {
            guard warmedEntries[pinned.identifier] == nil else { return }
            let status = await Self.requestAuthorization()
            guard status == .authorized else { return }
            await Self.warmLocaleEntry(pinned)
        }
    }

    /// Resolve + check + cache one locale (iOS 27+ only). Stores an
    /// entry only when the system model is already on the phone.
    @available(iOS 27, *)
    private static func warmLocaleEntry(_ locale: Locale) async {
        guard let supported = await DictationTranscriber.supportedLocale(equivalentTo: locale) else { return }
        // Dec 12 listener fix: DictationTranscriber with the streaming
        // preset (.progressiveShortDictation: volatile results +
        // frequent finalization), warmed at launch — download the
        // system model NOW if it is missing (serialized here at launch,
        // never on tap, never racing a listen), then prepareToAnalyze
        // so the first tap does not cold-start the model.
        let transcriber = DictationTranscriber(locale: supported, preset: .progressiveShortDictation)
        if let request = try? await AssetInventory.assetInstallationRequest(supporting: [transcriber]) {
            try? await request.downloadAndInstall()
            if (try? await AssetInventory.assetInstallationRequest(supporting: [transcriber])) != nil {
                // Still not installed (deferred/failed): nothing cached;
                // the tap falls back to the old listener, and diagnostics
                // will say assets were missing.
                return
            }
        }
        let format = await SpeechAnalyzer.bestAvailableAudioFormat(compatibleWith: [transcriber])
        if let format = format {
            let analyzer = SpeechAnalyzer(modules: [transcriber])
            try? await analyzer.prepareToAnalyze(in: format)
        }
        warmedLocale = supported
        modelReady = true
        warmedEntries[locale.identifier] = WarmedLocale(locale: supported, modelReady: true, audioFormat: format)
    }

    /// Web-listener path only (Dec 6 fix 2): the page's web listener is
    /// about to start — recognition mode for it, same as the native
    /// listener gets.
    static func prepareForWebListening() { setRecognitionSession() }
    /// Web-listener path only: the web session ended — voice-chat mode back for spoken answers.
    static func restoreVoiceChat() { setVoiceChatSession() }

    private var audioEngine: AVAudioEngine?
    private var resultsTask: Task<Void, Never>?
    private var analyzeTask: Task<Void, Never>?
    // Build 114 — zero-buffer watchdog + engine restart. Build 113's
    // trace: engine started, session PlayAndRecord, tap format fine,
    // but buffers=0 for the whole 10.5 s. The tap never fired (engine
    // stopped by a configuration change / session flip, or never truly
    // ran), and deaf detection could not fire — it keys on speech RMS
    // and there were no buffers to meter. So: if no buffer has arrived
    // 1.5 s after listen start, restart the engine once; if still none
    // at 3 s, hand over to the live call out loud. Never 10 s of
    // silence on a dead tap again. A configuration-change notification
    // (the canonical "engine stopped" signal) restarts the engine at
    // once too. Restarts are capped per session so a flapping route
    // cannot loop forever; the 3 s handover still bounds a turn.
    private var watchdogItems: [DispatchWorkItem] = []
    /// Generation the watchdog is armed for: an engine restart (same
    /// generation) must NOT re-arm it, or the handover deadline slips
    /// by 1.5 s every restart.
    private var watchdogGeneration = -1
    private var restartCount = 0
    private var lastRestartAt: Date?
    // Build 115 — continuous buffer-flow watchdog. Build 114 checked
    // ONCE at 1.5 s ("any buffers yet?"); the afternoon traces show
    // the engine delivering 8 buffers starting at ~1.38 s — just in
    // time to pass — then dying, so listening sat silent ~10 s again.
    // Now the flow is checked every 500 ms: no new buffer for >1 s
    // restarts the engine; if flow does not recover after 2 watchdog
    // restarts, or by ~4 s from listen start with flow still dead,
    // hand over to the live call out loud. A healthy listen (buffers
    // flowing, even in silence) never trips it.
    /// When this turn's listening first started (handover deadline).
    private var flowStartedAt: Date?
    /// When the current engine started (grace while it spins up).
    private var engineStartedAt: Date?
    /// Restarts the flow watchdog itself has caused this turn.
    private var flowRestarts = 0
    /// Build 115: deaf on the analyzer tries the legacy recognizer
    /// once before the live call (consumed by launchEngine).
    private var forceLegacyOnce = false
    private var triedLegacyAfterDeaf = false
    /// Build 122: deaf stage 1 already restarted the analyzer once.
    private var triedAnalyzerRestartAfterDeaf = false
    /// Bumped on every engine start/stop: a stale analyze/recognition
    /// completion from a replaced engine must not schedule a wake
    /// restart over the fresh engine (build 114 restart path).
    private var engineSerial = 0
    /// What the live engine was launched with, so a restart relaunches
    /// the same thing (same generation — the page never sees a flicker).
    private var activeLocale: Locale?
    private var activeMode: ListenMode?
    /// Build 114 diagnostics: interruptions / route changes seen while
    /// listening (queue-only counters, noted into diag when they move).
    private var interruptCount = 0
    private var routeChangeCount = 0
    private var configChangeCount = 0
    /// Set by the SpeechAnalyzer path: flushes the converter and ends
    /// the input stream so the analyzer can finish on its own.
    private var analyzerStop: (() -> Void)?
    private var recognitionTask: SFSpeechRecognitionTask?
    private var recognitionRequest: SFSpeechAudioBufferRecognitionRequest?
    private var onEvent: ((Event) -> Void)?

    // --- Wake word ("Hey AIN Shop", Dec 7) ---
    /// The wake word lives on this phone only (UserDefaults). Default
    /// "Hey AIN Shop" — A-I-N, no S — never "Hey Muse".
    private static let wakeWordDefaultsKey = "ainWakeWord"
    static var defaultWakeWord: String { "Hey AIN Shop" }
    static var currentWakeWord: String {
        let saved = UserDefaults.standard.string(forKey: wakeWordDefaultsKey) ?? ""
        return saved.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty ? defaultWakeWord : saved
    }
    /// The wake-word listener: same engine as a turn, but partial
    /// results go to the matcher instead of the page. Fires once per
    /// hearing; the Coordinator tells the page, which starts a turn.
    private var onWake: (() -> Void)?
    /// Rolling tail of what the wake listener heard, normalized
    /// (lowercase, letters and digits only, no spaces) — the matcher
    /// runs on this, so "Hey, A in Shop" still matches "heyainshop".
    private var wakeBuffer = ""
    /// The wake restart Task (re-engages the engine if it ends on its
    /// own): cancelled on teardown so it cannot restart a stopped wake.
    private var wakeRestartTask: Task<Void, Never>?
    /// Guards the audio tap against teardown (Dec 7 crash fix 2): the
    /// tap converts/appends only while tapLive, and the converter
    /// flush / request endAudio happen under this lock, never while a
    /// tap is converting on the real-time audio thread.
    private let tapLock = NSLock()
    private var tapLive = false

    /// Current speech-recognition permission, synchronously (for the
    /// page's "status" answer — no prompt is shown by reading it).
    static var isSpeechAuthorized: Bool {
        SFSpeechRecognizer.authorizationStatus() == .authorized
    }

    init() {
        // Build 114: watch the three ways a running engine dies quietly.
        // Interruption + route change are logged into diagnostics (the
        // Coordinator already pauses the page on interruption — this is
        // evidence, not behaviour). Configuration change is the signal
        // AVAudioEngine itself sends when it has stopped and must be
        // restarted; that one acts (see engineConfigChanged).
        let nc = NotificationCenter.default
        nc.addObserver(self, selector: #selector(audioInterrupted(_:)),
                       name: AVAudioSession.interruptionNotification, object: nil)
        nc.addObserver(self, selector: #selector(audioRouteChanged(_:)),
                       name: AVAudioSession.routeChangeNotification, object: nil)
        // String name on purpose: the AVAudioEngineConfigurationChange
        // constant's Swift spelling varies by SDK; the notification name
        // itself never changes.
        nc.addObserver(self, selector: #selector(engineConfigChanged(_:)),
                       name: Notification.Name("AVAudioEngineConfigurationChangeNotification"), object: nil)
    }

    deinit {
        NotificationCenter.default.removeObserver(self)
        // The listener lives as long as the web view, so this almost
        // never runs. Minimal synchronous cleanup only: never hop to
        // the queue or retain self from deinit.
        startTask?.cancel()
        wakeRestartTask?.cancel()
        resultsTask?.cancel()
        recognitionTask?.cancel()
        audioEngine?.stop()
    }

    // Build 114: interruption / route-change evidence. Counted on the
    // listener queue and noted into the live session's diagnostics, so
    // the next trace says whether something grabbed the session or
    // changed the route while she was listening.
    @objc private func audioInterrupted(_ note: Notification) {
        let typeValue = note.userInfo?[AVAudioSessionInterruptionTypeKey] as? UInt
        let began = typeValue.flatMap { AVAudioSession.InterruptionType(rawValue: $0) } == .began
        queue.async { [weak self] in
            guard let self = self else { return }
            self.interruptCount += 1
            self.diag?.note("interruptions", String(self.interruptCount))
            self.diag?.note("lastInterruption", began ? "began" : "ended")
            // Build 115: interruption-ended is one of the events that
            // actually occurs while listening (interruptions=2 in every
            // build 114 trace; configChanges never fired). If it left
            // the engine dead, restart at once instead of waiting for
            // the flow watchdog. A healthy engine is left alone.
            if !began { self.restartIfEngineDeadLocked(reason: "interruption-ended") }
        }
    }

    @objc private func audioRouteChanged(_ note: Notification) {
        let reasonValue = note.userInfo?[AVAudioSessionRouteChangeReasonKey] as? UInt
        queue.async { [weak self] in
            guard let self = self else { return }
            self.routeChangeCount += 1
            self.diag?.note("routeChanges", String(self.routeChangeCount))
            if let r = reasonValue { self.diag?.note("lastRouteReason", String(r)) }
            // Build 115: same as interruption-ended — routeChanges=4 in
            // every build 114 trace. Restart only a dead/stale engine;
            // our own restart's session flip must not retrigger one
            // (fresh engine + debounce inside restartEngineLocked).
            self.restartIfEngineDeadLocked(reason: "route-change")
        }
    }

    /// Queue-only: restart when the live turn engine is stopped or its
    /// buffer flow has been stale >1 s. No-op for wake mode, a healthy
    /// engine, or while an endpoint finalize is flushing.
    private func restartIfEngineDeadLocked(reason: String) {
        guard _isRunning, !finishing, let mode = activeMode, case .turn = mode else { return }
        let engineDead = audioEngine.map { !$0.isRunning } ?? true
        let stale = diag?.flowState().lastBufferAge.map { $0 > 1.0 } ?? false
        // Before the first buffer the flow watchdog owns the timing
        // (spin-up grace) — only a stopped engine restarts here.
        guard engineDead || stale else { return }
        diag?.note("engineRunning", String(audioEngine?.isRunning ?? false))
        restartEngineLocked(reason: reason)
    }

    /// Build 114: AVAudioEngine stopped itself (hardware/session
    /// configuration changed under it — e.g. WebKit flipping the shared
    /// session for the greeting or the beep). The tap will never fire
    /// again on this engine; restart it at once instead of sitting
    /// silent until a watchdog. Only our live engine counts.
    @objc private func engineConfigChanged(_ note: Notification) {
        let changed = note.object as? AVAudioEngine
        queue.async { [weak self] in
            guard let self = self, let engine = self.audioEngine, changed === engine else { return }
            guard !self.finishing else { return }
            self.configChangeCount += 1
            self.diag?.note("configChanges", String(self.configChangeCount))
            self.diag?.note("engineRunning", String(engine.isRunning))
            self.restartEngineLocked(reason: "config-change")
        }
    }

    // --- Dec 7 crash fix: the audio-session mode flips (recognition
    // <-> voiceChat) all run on this one serial queue, so a flip from
    // a start Task, a teardown, and a page "prepare"/"unprepare" can
    // never interleave mid-flip and leave the mic in the wrong mode.
    // Every call below goes through it with .sync; the queue never
    // calls back into anything that touches it, so it cannot deadlock.
    private static let sessionQueue = DispatchQueue(label: "com.natimedwed.ainshop.audio-session")
    // Dec 12 listener fix — one AudioCoordinator: every audio-session
    // change goes through here and records who owns the session
    // (idle / listening / voiceChat), so greeting, listening and the
    // live call serialize instead of contending. The owner string
    // rides in every diagnostics snapshot.
    private static var audioOwner = "idle"
    static var currentAudioOwner: String { sessionQueue.sync { audioOwner } }
    /// Build 114: the last setCategory/setActive failure, verbatim.
    /// Build 113 swallowed these (catch { }) — a failed session flip
    /// looks exactly like the zero-buffer failure (engine starts, no
    /// buffers ever arrive), so the error now rides in every snapshot.
    private static var lastSessionError = ""
    /// Dec 24, 2026 — THE ONE sound-session change in this job: Apple's
    /// echo-cancelled input for the built-in listener (iOS 18.2+), so her
    /// own voice from the speaker is cancelled at the sound level while he
    /// talks over her, not only by the word checks. It does NOT change the
    /// category or mode (.playAndRecord/.default stays exactly as the Dec 12
    /// fix set it — mode flips are what killed the mic in builds 113-115),
    /// and it is NOT the noise gate. Only when the phone says it is
    /// available; a refusal is noted and listening goes on as before.
    /// Kill switch without a new build: UserDefaults "ainEchoCancelListen" = false.
    /// Needs the test rig on Nati's iPhone before it counts as fixed.
    private static var echoCancelNote = "not-tried"
    private static var useEchoCancelledListen: Bool {
        (UserDefaults.standard.object(forKey: "ainEchoCancelListen") as? Bool) ?? true
    }
    static var sessionError: String { sessionQueue.sync { lastSessionError } }
    /// Build 114: true while the native listener owns the microphone.
    /// The speaker override (routeToSpeakerIfOnReceiver) must not fire
    /// then: changing the route mid-listen is a configuration change,
    /// and AVAudioEngine stops delivering buffers on one. The override
    /// is re-applied when listening ends (setVoiceChatSession).
    private static let micOwnedLock = NSLock()
    private static var micOwned = false
    static var micIsOwned: Bool { micOwnedLock.lock(); defer { micOwnedLock.unlock() }; return micOwned }
    static func setMicOwned(_ owned: Bool) { micOwnedLock.lock(); micOwned = owned; micOwnedLock.unlock() }
    /// Build 122: true while AVSpeechSynthesizer is speaking one of
    /// our lines. The deaf detector's loud-speech clock ignores
    /// that time (her own voice in the mic is not the person
    /// talking to a dead recognizer). It never blocks listening:
    /// recognition starts at the tap, greeting or no greeting.
    private static var appSpeaking = false
    static var isAppSpeaking: Bool { micOwnedLock.lock(); defer { micOwnedLock.unlock() }; return appSpeaking }
    static func setAppSpeaking(_ speaking: Bool) { micOwnedLock.lock(); appSpeaking = speaking; micOwnedLock.unlock() }
    /// Build 122 speed: the splash was tapped — warm the analyzer
    /// for the phone locale NOW (deduped; a warmed entry makes the
    /// page's "start" skip locale/asset/format checks), instead of
    /// paying those checks after the greeting. Never holds the mic.
    static func prepareForTap() {
        warmLocale(localeIdentifier: Locale.current.identifier)
    }
    private static func sessionSnapshot() -> String {
        // Build 114: short values. The server caps each trace entry, and
        // "cat=AVAudioSessionCategoryPlayAndRecord mode=AVAudioSessionModeDefault"
        // was cut off mid-entry in build 113's trace — mode/route/rate
        // never arrived. Strip the constant prefixes.
        sessionQueue.sync {
            let s = AVAudioSession.sharedInstance()
            let route = s.currentRoute.inputs.map { $0.portType.rawValue }.joined(separator: ",")
            let cat = s.category.rawValue.replacingOccurrences(of: "AVAudioSessionCategory", with: "")
            let mode = s.mode.rawValue.replacingOccurrences(of: "AVAudioSessionMode", with: "")
            return "owner=\(audioOwner) cat=\(cat) mode=\(mode) in=[\(route)] rate=\(Int(s.sampleRate)) aec=\(echoCancelNote)"
        }
    }

    /// Recognition mode for the listen: the wrapper runs .voiceChat at
    /// launch (for spoken answers). For listening we switch to
    /// .playAndRecord/.default (Dec 12: .measurement stripped the gain
    /// and speech arrived near-silent). The voice-chat mode is put
    /// back in stop(), so spoken answers still come out of the loud
    /// speaker. All flips go through the AudioCoordinator queue above.
    private static func setRecognitionSession() {
        sessionQueue.sync {
            do {
                let session = AVAudioSession.sharedInstance()
                // Dec 12 listener fix: .default, NOT .measurement.
                // .measurement strips gain/noise processing — speech at
                // shopping distance arrives near-silent (RMS ~0.01) and
                // the recognizer never endpoints or emits. .default
                // keeps the phone's level processing on.
                try session.setCategory(.playAndRecord, mode: .default, options: [.allowBluetoothHFP, .defaultToSpeaker])
                // Dec 24: the ONE sound-session change (see echoCancelNote).
                if useEchoCancelledListen {
                    if #available(iOS 18.2, *) {
                        if session.isEchoCancelledInputAvailable {
                            if !session.prefersEchoCancelledInput {
                                do { try session.setPrefersEchoCancelledInput(true); echoCancelNote = "on" }
                                catch { let e = error as NSError; echoCancelNote = "refused:\(e.domain):\(e.code)" }
                            } else { echoCancelNote = "on" }
                        } else { echoCancelNote = "unavailable" }
                    } else { echoCancelNote = "ios-too-old" }
                } else { echoCancelNote = "off-by-switch" }
                try session.setActive(true)
                audioOwner = "listening"
                lastSessionError = ""
            } catch {
                // Build 114: never silent — see lastSessionError above.
                let e = error as NSError
                lastSessionError = "recognition:\(e.domain):\(e.code)"
            }
        }
    }

    /// Put the voice-chat mode back for spoken answers (loud speaker).
    private static func setVoiceChatSession() {
        sessionQueue.sync {
            do {
                let session = AVAudioSession.sharedInstance()
                try session.setCategory(.playAndRecord, mode: .voiceChat, options: [.allowBluetoothHFP, .defaultToSpeaker])
                try session.setActive(true)
                audioOwner = "voiceChat"
                lastSessionError = ""
            } catch {
                let e = error as NSError
                lastSessionError = "voiceChat:\(e.domain):\(e.code)"
            }
        }
        AINShopWebView.routeToSpeakerIfOnReceiver()
    }

    /// What one engine start is for: a turn (results go to the page)
    /// or the wake word (results go to the matcher, never the page).
    private enum ListenMode {
        case turn(onEvent: (Event) -> Void)
        case wake
    }

    /// Run synchronous work on the listener queue and return its result.
    /// Engine setup and teardown must never run on two threads at once.
    private func runOnListenerQueue<T>(_ work: @escaping () -> T) async -> T {
        await withCheckedContinuation { continuation in
            queue.async { continuation.resume(returning: work()) }
        }
    }

    /// True when this generation is still the live one. Only ever call
    /// from OFF the listener queue (use `generation` directly on it).
    private func isCurrent(_ gen: Int) -> Bool {
        queue.sync { gen == generation }
    }

    /// Start listening. Results arrive through `onEvent`; the caller
    /// (Coordinator) forwards them to the page. Safe to call when a
    /// session is already running — the old one is stopped first.
    /// Dec 7 crash fix: the old code launched the start Task straight
    /// from here, so a stop() while the Task was still awaiting
    /// permission / locale / model checks let the Task resume afterwards
    /// and start an engine after its session had ended. Now the Task
    /// carries the generation from the teardown below, and checks it
    /// after every await — a stale Task aborts without touching the
    /// engine. A turn also always stands the wake listener down first.
    func start(localeIdentifier: String?, onEvent: @escaping (Event) -> Void) {
        queue.async { [weak self] in
            guard let self = self else { return }
            self.teardownLocked()
            self._isWakeRunning = false
            self.onWake = nil
            self.onEvent = onEvent
            self.diag = Diag()
            self.finishing = false
            let gen = self.generation
            self.startTask = Task { [weak self] in
                guard let self = self else { return }
                await self.runTurnStart(generation: gen, localeIdentifier: localeIdentifier, onEvent: onEvent)
            }
        }
    }

    private func runTurnStart(generation gen: Int, localeIdentifier: String?, onEvent: @escaping (Event) -> Void) async {
        if Task.isCancelled { return }
        // Permission first, through the same speech-recognition
        // permission the wrapper already declares. Denied means the
        // page keeps its own web voice path — never a dead mic.
        // Build 110: read the status synchronously first — only prompt
        // when it is .notDetermined (see authorizationIfDetermined).
        let status = await Self.authorizationIfDetermined()
        guard isCurrent(gen), !Task.isCancelled else { return }
        diag?.note("auth", String(describing: status))
        diag?.note("locale", localeIdentifier ?? Locale.current.identifier)
        diag?.note("analyzerSupported", String(Self.supportsSpeechAnalyzer))
        guard status == .authorized else {
            if let d = diag { onEvent(.diagnostic(d.snapshot(stage: "error"))) }
            onEvent(.error(code: "speech-permission-denied"))
            return
        }
        // Build 110: NO audio-session flip here any more — one flip per
        // start, inside beginAnalyzerEngine / beginRecognizerEngine
        // right before engine.start() (Dec 6 fix 2 position). The early
        // flip here was the second of two flips per tap.
        guard isCurrent(gen), !Task.isCancelled else { return }
        // Build 114: pin the region (see pinnedLocale) so the resolved
        // locale and warmed assets match tap after tap.
        let locale = Self.pinnedLocale(identifier: localeIdentifier)
        diag?.note("pinnedLocale", locale.identifier)
        var engine = await launchEngine(locale: locale, generation: gen, mode: .turn(onEvent: onEvent))
        // Build 116 turn-start retry, lengthened build 117: re-listens
        // died at birth (engineStartError / sessionError '!int' —
        // cannot interrupt others while another call held the
        // session). Dec 14 the single 500 ms retry still failed and
        // no live-call handover followed in the records. Two retries
        // now, 500 ms then 1.5 s backoff; if both fail, the error
        // below makes the page speak the handover line and switch to
        // the live call, and the page logs handover=live-call-opened
        // when the toggle actually fires — never a silent death.
        var retries = 0
        while engine == nil, retries < 2 {
            retries += 1
            diag?.note("turnStartRetry", String(retries))
            try? await Task.sleep(nanoseconds: retries == 1 ? 500_000_000 : 1_500_000_000)
            guard isCurrent(gen), !Task.isCancelled else { return }
            engine = await launchEngine(locale: locale, generation: gen, mode: .turn(onEvent: onEvent))
        }
        if let engine = engine {
            onEvent(.started(engine: engine))
        } else {
            guard isCurrent(gen) else { return }
            if let d = diag { onEvent(.diagnostic(d.snapshot(stage: "error"))) }
            Self.setVoiceChatSession()
            onEvent(.error(code: "no-listener-available"))
        }
    }

    /// Build 116: the page's hard turn cap asks to finalize the turn
    /// now (partials flowed ~12 s with no final). Same endpoint finish
    /// as silence: final transcript lands, page searches what was
    /// heard and restarts listening — context kept for continuation.
    func finishTurn() {
        queue.async { [weak self] in
            guard let self = self, let mode = self.activeMode, case .turn = mode else { return }
            self.diag?.note("endpointReason", "page-cap")
            self.finishEndpointLocked(generation: self.generation, mode: mode, engineName: self._lastEngineName)
        }
    }

    /// Stop listening. The SpeechAnalyzer session is left to finish on
    /// its own once its input stream ends; the old listener is ended
    /// immediately. Safe to call when nothing is running. The teardown
    /// runs on the listener queue; the caller does not wait for it —
    /// the page already ended its session before posting "stop".
    func stop() {
        queue.async { [weak self] in
            guard let self = self else { return }
            self.teardownLocked()
            // The listen is over: put the voice-chat mode back for spoken
            // answers (loud speaker), and re-apply the speaker override.
            Self.setVoiceChatSession()
        }
    }

    /// End the old engine and tasks WITHOUT touching the audio session.
    /// Queue-only. start() uses this instead of stop(): the new session
    /// sets the recognition mode itself, so the session never flips to
    /// voiceChat and straight back while an answer may still be reading
    /// — that double flip cut her voice off mid-sentence (Dec 6 fix 3).
    /// The full stop() above (voiceChat restored) is only for a real end
    /// of listening.
    /// Dec 7 crash fix — the ORDER below is the crash fix. The old code
    /// flushed the analyzer converter FIRST, while the audio tap was
    /// still converting on the real-time thread; converter.flush()
    /// racing converter.convert() corrupts the converter's state and
    /// kills the app. Now: (1) taps become no-ops, (2) the engine stops
    /// and the tap is removed, (3) only then is the converter flushed
    /// and the stream finished — with the tap lock held, so no tap can
    /// be converting any more. The old analyzeTask is still deliberately
    /// NOT cancelled: it finalizes the analyzer after the input stream
    /// ends, then ends by itself.
    private func teardownLocked() {
        // Dec 12: every turn session ends with a diagnostics summary to
        // the page (uploaded to /api/ai/fail) — failure is never silent.
        // Build 114: the summary also carries whether the engine was
        // actually running and any session-flip error — the two facts
        // build 113's trace could not tell us.
        if let d = diag, let cb = onEvent {
            d.note("session", Self.sessionSnapshot())
            d.note("engineRunning", String(audioEngine?.isRunning ?? false))
            let sessionError = Self.sessionError
            if !sessionError.isEmpty { d.note("sessionError", sessionError) }
            cb(.diagnostic(d.snapshot(stage: "summary")))
        }
        diag = nil
        finishing = false
        generation += 1
        startTask?.cancel()
        startTask = nil
        wakeRestartTask?.cancel()
        wakeRestartTask = nil
        cancelWatchdogLocked()
        restartCount = 0
        lastRestartAt = nil
        flowStartedAt = nil
        engineStartedAt = nil
        flowRestarts = 0
        forceLegacyOnce = false
        triedLegacyAfterDeaf = false
        triedAnalyzerRestartAfterDeaf = false
        interruptCount = 0
        routeChangeCount = 0
        configChangeCount = 0
        activeLocale = nil
        activeMode = nil
        _isRunning = false
        stopEngineLocked(keepResults: false)
        onEvent = nil
    }

    /// Build 114: stop just the engine/tap/tasks, keeping the session
    /// (diag, generation, onEvent) alive — the shared core of teardown,
    /// endpoint finish, and engine restart. Same crash-fix ORDER as
    /// teardown always had: taps no-op first, engine stops and tap is
    /// removed, only then is the converter flushed. keepResults leaves
    /// the results task / recognition task alive so a final transcript
    /// can still land (endpoint finish).
    private func stopEngineLocked(keepResults: Bool) {
        // 1. Taps become no-ops first: no new buffer reaches the
        // converter or the recognition request while we tear down.
        tapLock.lock()
        tapLive = false
        tapLock.unlock()
        // 2. Stop the engine and remove the tap BEFORE flushing.
        if let engine = audioEngine {
            engine.stop()
            engine.inputNode.removeTap(onBus: 0)
        }
        audioEngine = nil
        Self.setMicOwned(false)
        engineSerial += 1
        if !keepResults {
            resultsTask?.cancel()
            resultsTask = nil
        }
        // 3. Now flush the converter (it takes the tap lock itself)
        // and end the input stream, so the analyzer can finish.
        analyzerStop?()
        analyzerStop = nil
        if !keepResults {
            recognitionTask?.cancel()
            recognitionTask = nil
        }
        recognitionRequest?.endAudio()
        recognitionRequest = nil
    }

    /// Build 114: restart the engine in place — same session, same
    /// generation, no page flicker, no second beep/greeting. Used by
    /// the zero-buffer watchdog (1.5 s, no buffers yet) and by the
    /// configuration-change signal. Capped and debounced: a flapping
    /// route must not restart-loop, and our own session flip during a
    /// restart must not retrigger one.
    private func restartEngineLocked(reason: String, bypassDebounce: Bool = false, bypassRestartCap: Bool = false) {
        guard let locale = activeLocale, let mode = activeMode else { return }
        // Build 122: deaf stages bypass the cap — flow-watchdog
        // restarts must not use up the deaf ladder's second chances.
        guard bypassRestartCap || restartCount < 3 else {
            diag?.note("restartCapped", reason)
            return
        }
        if !bypassDebounce, let last = lastRestartAt, Date().timeIntervalSince(last) < 1.0 { return }
        restartCount += 1
        lastRestartAt = Date()
        diag?.note("restarts", String(restartCount))
        diag?.note("lastRestart", reason)
        let gen = generation
        stopEngineLocked(keepResults: false)
        startTask = Task { [weak self] in
            guard let self = self else { return }
            let engine = await self.launchEngine(locale: locale, generation: gen, mode: mode)
            guard self.isCurrent(gen), !Task.isCancelled else { return }
            if engine == nil {
                // Neither listener could restart: say so at once instead
                // of leaving a dead session on screen.
                let weakSelf = WeakListener(self)
                self.queue.async {
                    guard let self = weakSelf.listener, self.generation == gen else { return }
                    switch mode {
                    case .turn(let onEvent):
                        // Build 122: native only SENDS the error; it
                        // cannot verify the page opened the live
                        // call, so the trace says exactly that.
                        self.diag?.note("handover", "error-sent-live-call-not-verified")
                        if let d = self.diag { onEvent(.diagnostic(d.snapshot(stage: "error"))) }
                        self.teardownLocked()
                        Self.setVoiceChatSession()
                        onEvent(.error(code: "no-listener-available"))
                    case .wake:
                        self._isWakeRunning = false
                        Self.setVoiceChatSession()
                    }
                }
            }
        }
    }

    /// Build 115 continuous buffer-flow watchdog (turn sessions
    /// only): armed when the engine starts, ticks every 500 ms.
    /// Flow is dead when no tap buffer has arrived for >1 s (measured
    /// from the last buffer, or from engine start while none has
    /// arrived yet — a fresh engine gets its spin-up grace). Dead
    /// flow restarts the engine; still dead after 2 watchdog restarts
    /// or ~4 s from listen start hands over to the live call (the
    /// page speaks the handover line). This covers zero buffers AND
    /// burst-then-die, which build 114's one-shot check missed.
    private func armFlowWatchdog(generation gen: Int, mode: ListenMode) {
        guard case .turn = mode else { return }
        guard watchdogGeneration != gen else { return }
        watchdogGeneration = gen
        flowStartedAt = Date()
        flowRestarts = 0
        cancelWatchdogItemsLocked()
        scheduleFlowTick(generation: gen, mode: mode)
    }

    private func scheduleFlowTick(generation gen: Int, mode: ListenMode) {
        let tick = DispatchWorkItem { [weak self] in
            guard let self = self else { return }
            self.flowTick(generation: gen, mode: mode)
        }
        watchdogItems = [tick]
        queue.asyncAfter(deadline: .now() + 0.5, execute: tick)
    }

    /// Queue-only flow check. See armFlowWatchdog.
    private func flowTick(generation gen: Int, mode: ListenMode) {
        guard generation == gen, _isRunning, !finishing, case .turn(let onEvent) = mode else { return }
        guard let d = diag else { return }
        let now = Date()
        let flow = d.flowState()
        // Stale = no buffer for >1 s. Before the first buffer, the
        // clock runs from engine start (spin-up grace); after a
        // restart it runs from the restart, so a recovering engine
        // is not judged by the dead one's last buffer.
        let reference = [flow.lastBufferAge.map { now.addingTimeInterval(-$0) },
                         engineStartedAt, lastRestartAt].compactMap { $0 }.max()
        let staleFor = reference.map { now.timeIntervalSince($0) } ?? 0
        if staleFor <= 1.0 {
            scheduleFlowTick(generation: gen, mode: mode)
            return
        }
        // Flow is dead. Hand over when restarts are used up or the
        // ~4 s deadline has passed; otherwise restart and keep watch.
        let elapsed = flowStartedAt.map { now.timeIntervalSince($0) } ?? 0
        if flowRestarts >= 2 || elapsed > 4.0 {
            d.note("watchdog", "flow-handover")
            d.note("handover", "error-sent-live-call-not-verified")
            d.note("engineRunning", String(audioEngine?.isRunning ?? false))
            let sessionError = Self.sessionError
            if !sessionError.isEmpty { d.note("sessionError", sessionError) }
            onEvent(.diagnostic(d.snapshot(stage: "flow-dead")))
            teardownLocked()
            onEvent(.error(code: "native-flow-dead"))
            return
        }
        flowRestarts += 1
        d.note("watchdog", "flow-restart")
        restartEngineLocked(reason: "flow-dead", bypassDebounce: true)
        scheduleFlowTick(generation: gen, mode: mode)
    }

    private func cancelWatchdogLocked() {
        watchdogGeneration = -1
        cancelWatchdogItemsLocked()
    }

    private func cancelWatchdogItemsLocked() {
        watchdogItems.forEach { $0.cancel() }
        watchdogItems = []
    }

    /// Try the analyzer, then the recognizer. Returns the engine name
    /// on success, nil when neither can run. isRunning / lastEngineName
    /// are set inside the queue hop, so teardown cannot interleave.
    private func launchEngine(locale: Locale, generation gen: Int, mode: ListenMode) async -> String? {
        // Build 114: remember what is live so a watchdog/config-change
        // restart relaunches the same thing.
        await runOnListenerQueue { [self] in
            if self.generation == gen {
                self.activeLocale = locale
                self.activeMode = mode
            }
        }
        // Build 115: deaf-legacy trial — skip the analyzer once.
        let forceLegacy: Bool = await runOnListenerQueue { [self] in
            let f = self.forceLegacyOnce
            self.forceLegacyOnce = false
            return f
        }
        if forceLegacy {
            diag?.note("engine", "speech-recognizer (deaf fallback)")
            return await launchRecognizer(locale: locale, generation: gen, mode: mode)
        }
        if #available(iOS 27, *) {
            if let engine = await launchAnalyzer(locale: locale, generation: gen, mode: mode) { return engine }
            guard isCurrent(gen), !Task.isCancelled else { return nil }
            // Analyzer unavailable (locale not supported, system
            // model not on the phone, or it failed to start):
            // fall through to the old listener.
        }
        return await launchRecognizer(locale: locale, generation: gen, mode: mode)
    }

    // MARK: - Wake word ("Hey AIN Shop")

    /// Start listening for the wake word (foreground only, never during
    /// a turn). Same engine as a turn; partial results go to the
    /// matcher instead of the page. On hearing it, `onWake` fires once
    /// and the listener stops — the page then starts a normal turn.
    /// Honest limit: this only works while the app is open and in the
    /// foreground. iOS gives third-party apps no always-on background
    /// wake word; when the app is closed or backgrounded, the mic is
    /// not ours and nothing listens.
    func startWake(onWake: @escaping () -> Void) {
        queue.async { [weak self] in
            guard let self = self else { return }
            self.onWake = onWake
            self.startWakeLocked()
        }
    }

    /// Queue-only: (re)start the wake engine. No-op while a turn runs.
    private func startWakeLocked() {
        guard !_isRunning else { return }
        teardownLocked()
        diag = nil
        _isWakeRunning = true
        wakeBuffer = ""
        let gen = generation
        startTask = Task { [weak self] in
            guard let self = self else { return }
            await self.runWakeStart(generation: gen)
        }
    }

    private func runWakeStart(generation gen: Int) async {
        // Let an answer still reading finish first, so the mic does not
        // hear the app's own voice saying "AIN Shop" and wake itself.
        try? await Task.sleep(nanoseconds: 2_000_000_000)
        guard isCurrent(gen), !Task.isCancelled else { return }
        // Build 110: cached authorization (see authorizationIfDetermined).
        let status = await Self.authorizationIfDetermined()
        guard isCurrent(gen), !Task.isCancelled else { return }
        guard status == .authorized else {
            // Denied: wake stays off, quietly — the tap still works.
            await runOnListenerQueue { self._isWakeRunning = false }
            return
        }
        Self.setRecognitionSession()
        guard isCurrent(gen), !Task.isCancelled else { return }
        let locale = Self.pinnedLocale(identifier: Locale.current.identifier)
        if await launchEngine(locale: locale, generation: gen, mode: .wake) == nil {
            guard isCurrent(gen) else { return }
            await runOnListenerQueue { self._isWakeRunning = false }
            Self.setVoiceChatSession()
        }
    }

    /// Stop the wake-word listener. Never touches a running turn.
    func stopWake() {
        queue.async { [weak self] in
            guard let self = self else { return }
            guard self._isWakeRunning else { return }
            self._isWakeRunning = false
            self.onWake = nil
            self.teardownLocked()
        }
    }

    /// Save a new wake word on this phone (from the page: "change my
    /// wake word to …"). Returns the word actually saved — the old one
    /// when the new one is not usable (empty, too long, not words).
    func setWakeWord(_ word: String) -> String {
        let cleaned = word.trimmingCharacters(in: .whitespacesAndNewlines)
        let words = cleaned.split(separator: " ").filter { !$0.isEmpty }
        let letters = cleaned.filter { $0.isLetter }.count
        let ok = !words.isEmpty && words.count <= 5 && cleaned.count <= 48 && letters >= 3
            && cleaned.allSatisfy { $0.isLetter || $0 == " " || $0 == "'" || $0 == "-" }
        if ok {
            UserDefaults.standard.set(cleaned, forKey: Self.wakeWordDefaultsKey)
            return cleaned
        }
        return Self.currentWakeWord
    }

    /// The site finished loading: tell the page to start listening on
    /// its own — but only after speech permission is settled. If the
    /// system dialog is still up, this waits for the person's answer;
    /// if permission is denied, completion never runs and the tap
    /// still works as before.
    /// Normalize for matching: lowercase, letters and digits only, no
    /// spaces — "Hey, A in Shop" and "hey ain shop" both become
    /// "heyainshop", so the recognizer mishearing the spacing still
    /// wakes the app.
    private static func normalizeWakeText(_ text: String) -> String {
        text.lowercased().filter { $0.isLetter || $0.isNumber }
    }

    /// Feed one heard fragment to the wake matcher. Queue-only (the
    /// rolling buffer is only touched on the listener queue). Returns
    /// true on a match. The word without its leading "hey" also wakes
    /// the app — saying just "AIN Shop" is enough.
    private func handleWakeResult(text: String) -> Bool {
        let norm = Self.normalizeWakeText(text)
        guard !norm.isEmpty else { return false }
        wakeBuffer += norm
        if wakeBuffer.count > 120 {
            wakeBuffer = String(wakeBuffer.suffix(120))
        }
        let want = Self.normalizeWakeText(Self.currentWakeWord)
        guard want.count >= 3 else { return false }
        var bare = want
        if bare.hasPrefix("hey") { bare = String(bare.dropFirst(3)) }
        if wakeBuffer.contains(want) || (!bare.isEmpty && bare.count >= 3 && wakeBuffer.contains(bare)) {
            wakeBuffer = ""
            return true
        }
        return false
    }

    /// Queue-only: the wake word was heard. Stop the wake engine
    /// (teardown bumps the generation, so no stale result can fire
    /// again) and tell the page, which starts a normal listening turn.
    private func wakeMatchedLocked() {
        _isWakeRunning = false
        let callback = onWake
        onWake = nil
        teardownLocked()
        callback?()
    }

    /// The wake engine ended on its own (a pause, a blip): start it
    /// again after half a second, while the app is in the foreground
    /// and wake is still wanted. Never restarts after a stop or after
    /// a turn took over — the generation and flag checks below are the
    /// guards, both re-checked when the restart actually runs.
    private func scheduleWakeRestart(serial: Int) {
        queue.async { [weak self] in
            guard let self = self else { return }
            // Build 114: a replaced engine's completion (watchdog /
            // config-change restart already relaunched) must not tear
            // the fresh engine down.
            guard self.engineSerial == serial else { return }
            guard self._isWakeRunning else { return }
            guard UIApplication.shared.applicationState == .active else { return }
            self.wakeRestartTask?.cancel()
            let gen = self.generation
            self.wakeRestartTask = Task { [weak self] in
                try? await Task.sleep(nanoseconds: 500_000_000)
                guard let self = self else { return }
                guard !Task.isCancelled else { return }
                let weakSelf = WeakListener(self)
                self.queue.async {
                    guard let self = weakSelf.listener else { return }
                    guard self.generation == gen, self.engineSerial == serial, self._isWakeRunning, !self._isRunning else { return }
                    guard UIApplication.shared.applicationState == .active else { return }
                    self.startWakeLocked()
                }
            }
        }
    }

    /// One heard fragment, routed by mode. Turn mode forwards it to the
    /// page — generation-checked, so a stale engine cannot report after
    /// its session ended (the out-of-order events behind the Dec 7
    /// button flicker and ghosted overlapping text). Wake mode feeds
    /// the matcher on the listener queue.
    private func resultSink(generation gen: Int, mode: ListenMode, engineName: String) -> (String, Bool, [[String: Any]], Double) -> Void {
        { [weak self] text, isFinal, alternatives, confidence in
            guard let self = self else { return }
            switch mode {
            case .turn(let onEvent):
                guard self.isCurrent(gen) else { return }
                self.diag?.noteResult(text: text, isFinal: isFinal)
                onEvent(.result(text: text, isFinal: isFinal, engine: engineName, alternatives: alternatives, confidence: confidence))
            case .wake:
                self.queue.sync {
                    guard self.generation == gen, self._isWakeRunning else { return }
                    if self.handleWakeResult(text: text) {
                        self.wakeMatchedLocked()
                    }
                }
            }
        }
    }


    // MARK: - Mic metering, silence endpoint, deaf detection (Dec 12)

    /// RMS level of one tap buffer (channel 0). 0 when unreadable.
    private static func rmsLevel(_ buffer: AVAudioPCMBuffer) -> Float {
        guard let ch = buffer.floatChannelData, buffer.frameLength > 0 else { return 0 }
        let n = Int(buffer.frameLength)
        var sum: Float = 0
        for i in 0..<n { let v = ch[0][i]; sum += v * v }
        return (sum / Float(n)).squareRoot()
    }

    /// Called from the audio tap (tapLock held) for every buffer, both
    /// engines. Updates diagnostics, detects speech, and fires:
    ///  - endpoint: speech was heard, results streamed, then ~1 s of
    ///    silence -> finalize properly (never cancel as normal stop);
    ///  - deaf: clear speech for 3 s but not one partial result -> the
    ///    recognizer is starved/dead; error out at once instead of
    ///    10 s of silence, so the page hands over to the live call.
    private func tapMeter(buffer: AVAudioPCMBuffer, generation gen: Int, mode: ListenMode, engineName: String) {
        guard case .turn = mode, let d = diag else { return }
        let fired = d.meter(rms: Self.rmsLevel(buffer))
        if fired.endpoint {
            queue.async { [weak self] in self?.finishEndpointLocked(generation: gen, mode: mode, engineName: engineName) }
        } else if fired.deafStage > 0 {
            let stage = fired.deafStage
            queue.async { [weak self] in self?.deafLocked(generation: gen, mode: mode, engineName: engineName, stage: stage) }
        }
    }

    /// Queue-only: silence endpoint. Stop the tap/engine, flush the
    /// analyzer / end recognizer audio so the final result is
    /// delivered, give it a moment, then end the session and tell the
    /// page (it restarts listening for the next turn, no re-greeting).
    private func finishEndpointLocked(generation gen: Int, mode: ListenMode, engineName: String) {
        guard generation == gen, !finishing, case .turn(let onEvent) = mode else { return }
        finishing = true
        cancelWatchdogLocked()
        diag?.note("endpoint", engineName)
        if let d = diag { onEvent(.diagnostic(d.snapshot(stage: "endpoint"))) }
        // keepResults: the final transcript must still land.
        stopEngineLocked(keepResults: true)
        _isRunning = false
        // Let the final result land (results task / recognizer handler
        // still live, generation unchanged), then tear down + ended.
        DispatchQueue.global().asyncAfter(deadline: .now() + 1.2) { [weak self] in
            guard let self = self else { return }
            self.queue.async { [weak self] in
                guard let self = self, self.generation == gen else { return }
                let cb = self.onEvent
                self.teardownLocked()
                cb?(.ended(engine: engineName))
            }
        }
    }

    /// Queue-only: speech is reaching the mic but the recognizer
    /// has produced nothing. Build 122 ladder (see Diag.meter for
    /// the timings): stage 1 restarts the analyzer once mid-turn,
    /// stage 2 falls back to the legacy recognizer, stage 3 hands
    /// over — diagnostics first, then the native-deaf error the
    /// page turns into the handover line + live call. Native never
    /// claims the live call opened: it cannot see the page's call,
    /// so the trace says "error-sent-live-call-not-verified" and
    /// only the page may log a verified connection. (Dec 14 night
    /// a trace claimed live-call-opened with no call running.)
    /// A stage whose engine is already the fallback restarts that
    /// engine once instead of skipping a rung.
    private func deafLocked(generation gen: Int, mode: ListenMode, engineName: String, stage: Int) {
        guard generation == gen, case .turn(let onEvent) = mode else { return }
        // A partial may have landed between the tap firing and this
        // queue hop — then she is not deaf; stand down.
        guard (diag?.resultCountValue() ?? 0) == 0 else { return }
        diag?.note("deaf", engineName)
        diag?.note("deafStage", String(stage))
        if stage == 1, engineName == "speech-analyzer", !triedAnalyzerRestartAfterDeaf {
            triedAnalyzerRestartAfterDeaf = true
            diag?.note("deafFallback", "analyzer-restart")
            if let d = diag { onEvent(.diagnostic(d.snapshot(stage: "deaf"))) }
            restartEngineLocked(reason: "deaf-analyzer-restart", bypassDebounce: true, bypassRestartCap: true)
            return
        }
        if stage <= 2, !triedLegacyAfterDeaf {
            triedLegacyAfterDeaf = true
            if engineName == "speech-analyzer" { forceLegacyOnce = true }
            flowStartedAt = Date()
            flowRestarts = 0
            diag?.note("deafFallback", engineName == "speech-analyzer" ? "legacy-recognizer" : "legacy-restart")
            if let d = diag { onEvent(.diagnostic(d.snapshot(stage: "deaf"))) }
            restartEngineLocked(reason: "deaf-legacy", bypassDebounce: true, bypassRestartCap: true)
            return
        }
        if stage <= 2 {
            // Both fallbacks already tried and a lower stage fired
            // again (restart race): do not loop — the meter's next
            // stage hands over on its own clock.
            return
        }
        diag?.note("handover", "error-sent-live-call-not-verified")
        if let d = diag { onEvent(.diagnostic(d.snapshot(stage: "deaf"))) }
        teardownLocked()
        onEvent(.error(code: "native-deaf"))
    }

    // MARK: - SpeechAnalyzer (iOS 26+)

    // Follows Apple's SpeechAnalyzer documentation example:
    // DictationTranscriber (.progressiveShortDictation) -> AssetInventory
    // check -> AsyncStream of AnalyzerInput fed by AVAudioEngine through
    // AnalyzerInputConverter -> analyzer.start -> transcriber.results.
    // Requires iOS 27: AnalyzerInputConverter is iOS 27+, so on iOS 26
    // this function is never called and the caller falls back to
    // SFSpeechRecognizer. Returns false when the new path cannot run,
    // so the caller falls back to SFSpeechRecognizer.
    @available(iOS 27, *)
    private func launchAnalyzer(locale: Locale, generation gen: Int, mode: ListenMode) async -> String? {
        // Build 110: a warmed entry (launch warm-up for the phone
        // locale, or warmLocale() for the app's language) already
        // resolved the locale, confirmed the model is on the phone,
        // and cached the audio format — skip all three slow checks
        // and start at once. Any other language takes the normal path.
        let warmed = Self.warmedEntries[locale.identifier]
        let supportedLocale: Locale
        if let w = warmed {
            supportedLocale = w.locale
        } else if let s = await DictationTranscriber.supportedLocale(equivalentTo: locale) {
            supportedLocale = s
        } else {
            diag?.note("analyzer", "locale-unsupported")
            return nil
        }
        guard isCurrent(gen), !Task.isCancelled else { return nil }
        // LIVE transcription, not file transcription: .transcription only
        // delivers a result when a segment finalizes, so while the person
        // speaks nothing streams back and the page's watchdog kills the
        // listener at 10 seconds. .progressiveTranscription is Apple's
        // preset "for immediate transcription of live audio" (volatile
        // and fast results): partial words stream while he speaks, so
        // the watchdog stands down at the first word.
        // Dec 12: DictationTranscriber .progressiveShortDictation —
        // volatile results stream while he speaks AND finalization is
        // frequent, and it honours contextualStrings (product names).
        // Dec 24 (iOS 27 alternate hearings): with the AIN_ANALYZER_ALTERNATES build flag the
        // transcriber also reports alternative transcriptions + word confidence (Apple's
        // DictationTranscriber reportingOptions .alternativeTranscriptions / attributeOptions
        // .transcriptionConfidence). Off by default until one Xcode build compiles it — this
        // job had no Swift compiler. Without the flag: exactly as before (the page's safe fallback:
        // no alternates means one hearing and the sound-alike fix, which already runs).
#if AIN_ANALYZER_ALTERNATES
        let transcriber = DictationTranscriber(locale: supportedLocale, contentHints: [.shortForm], transcriptionOptions: [],
                                               reportingOptions: [.volatileResults, .frequentFinalization, .alternativeTranscriptions],
                                               attributeOptions: [.transcriptionConfidence])
#else
        let transcriber = DictationTranscriber(locale: supportedLocale, preset: .progressiveShortDictation)
#endif
        diag?.note("preset", "progressiveShortDictation")
        diag?.note("supportedLocale", supportedLocale.identifier)
        // A warmed entry already confirmed the model is on the phone
        // for this language: skip the check. Otherwise: if the system
        // model is not on the phone, assetInstallationRequest returns a
        // request — the old listener runs instead (warmUp no longer
        // downloads the model at launch — Dec 7 crash fix).
        let modelOnPhone = warmed?.modelReady == true
        diag?.note("assetsInstalled", String(modelOnPhone))
        if !modelOnPhone, let _ = try? await AssetInventory.assetInstallationRequest(supporting: [transcriber]) {
            diag?.note("analyzer", "assets-missing")
            return nil
        }
        guard isCurrent(gen), !Task.isCancelled else { return nil }
        // A warmed entry already cached the format: use it. Otherwise
        // resolve it now, as before.
        let audioFormat: AVAudioFormat?
        if let w = warmed, let f = w.audioFormat {
            audioFormat = f
        } else {
            audioFormat = await SpeechAnalyzer.bestAvailableAudioFormat(compatibleWith: [transcriber])
        }
        guard let audioFormat = audioFormat else {
            diag?.note("analyzer", "no-audio-format")
            return nil
        }
        diag?.note("analyzerFormat", "\(Int(audioFormat.sampleRate))Hz/\(audioFormat.channelCount)ch")
        guard isCurrent(gen), !Task.isCancelled else { return nil }
        // Engine setup runs on the listener queue: teardown cannot
        // interleave between creating the engine and starting it.
        let started: Bool = await runOnListenerQueue { [self] in
            guard self.generation == gen else { return false }
            return self.beginAnalyzerEngine(transcriber: transcriber, audioFormat: audioFormat, generation: gen, mode: mode)
        }
        return started ? "speech-analyzer" : nil
    }

    /// Queue-only: build the analyzer engine and start it. Returns false
    /// when the engine cannot start (the caller falls back).
    @available(iOS 27, *)
    private func beginAnalyzerEngine(transcriber: DictationTranscriber, audioFormat: AVAudioFormat, generation gen: Int, mode: ListenMode) -> Bool {
        let (inputSequence, inputBuilder) = AsyncStream.makeStream(of: AnalyzerInput.self)
        // Dec 12: model stays lingering between taps; contextual
        // strings bias recognition toward shopping words.
        let analyzer = SpeechAnalyzer(modules: [transcriber], options: SpeechAnalyzer.Options(priority: .userInitiated, modelRetention: .lingering))
        let converter = AnalyzerInputConverter(analyzerFormat: audioFormat)
        let context = AnalysisContext()
        context.contextualStrings = [.general: Self.listenerPhrases]
        Task { try? await analyzer.setContext(context) }
        Task { try? await analyzer.prepareToAnalyze(in: audioFormat) }

        // Dec 12 listener fix — ORDER: audio session FIRST (recognition
        // mode, .default), only then create the engine and read/install
        // the tap. The old code installed the tap with the format read
        // under .voiceChat and flipped the session afterwards: a stale
        // format the converter could reject buffer after buffer.
        // Tap format nil = the live hardware format.
        Self.setRecognitionSession()
        let engine = AVAudioEngine()
        let inputNode = engine.inputNode
        diag?.note("engine", "speech-analyzer")
        diag?.note("session", Self.sessionSnapshot())
        diag?.note("tapFormat", "\(Int(inputNode.outputFormat(forBus: 0).sampleRate))Hz/\(inputNode.outputFormat(forBus: 0).channelCount)ch")
        inputNode.installTap(onBus: 0, bufferSize: 1024, format: nil) { [weak self] buffer, _ in
            guard let self = self else { return }
            self.tapLock.lock()
            defer { self.tapLock.unlock() }
            guard self.tapLive else { return }
            self.tapMeter(buffer: buffer, generation: gen, mode: mode, engineName: "speech-analyzer")
            do {
                let inputs = try converter.convert(buffer, at: nil)
                for input in inputs { inputBuilder.yield(input) }
                if let d = self.diag { d.yielded += inputs.count }
            } catch {
                // Never silent: count every refused buffer, keep the
                // first error verbatim for diagnostics.
                if let d = self.diag {
                    d.convertFailures += 1
                    if d.firstConvertError.isEmpty {
                        let e = error as NSError
                        d.firstConvertError = "\(e.domain):\(e.code)"
                    }
                    if d.convertFailures == 25, case .turn(let onEvent) = mode {
                        onEvent(.diagnostic(d.snapshot(stage: "converter-failed")))
                        onEvent(.error(code: "converter-failed"))
                    }
                }
            }
        }
        // Results task BEFORE the engine starts, so no early volatile
        // result can be missed.
        let sink = resultSink(generation: gen, mode: mode, engineName: "speech-analyzer")
        self.resultsTask = Task { [weak self] in
            guard let self = self else { return }
            do {
                for try await result in transcriber.results {
                    let text = String(result.text.characters)
#if AIN_ANALYZER_ALTERNATES
                    let (alternatives, confidence) = result.isFinal ? Self.analyzerHearings(result) : ([], 0)
                    sink(text, result.isFinal, alternatives, confidence)
#else
                    sink(text, result.isFinal, [], 0)
#endif
                }
                // Build 115: the stream ended WITHOUT an error. Log it
                // with the result count — zero results + clean end is
                // a different failure from a thrown error, and build
                // 114's trace could not tell them apart.
                let weakSelf = WeakListener(self)
                self.queue.async {
                    guard let self = weakSelf.listener, self.generation == gen else { return }
                    self.diag?.note("resultsEnded", "clean")
                }
            } catch {
                // Dec 12: a dead result stream is reported, not swallowed.
                let e = error as NSError
                let weakSelf = WeakListener(self)
                self.queue.async {
                    guard let self = weakSelf.listener, self.generation == gen else { return }
                    self.diag?.note("resultsError", "\(e.domain):\(e.code)")
                    if case .turn(let onEvent) = mode, !self.finishing {
                        // Build 122: a dead results stream with zero
                        // partials is deafness with a name — run the
                        // legacy rung of the ladder (resultsError
                        // rides in that snapshot) instead of dying
                        // on the spot. Only when the fallback was
                        // already tried does the error go out, and
                        // the trace never claims a live call opened.
                        if (self.diag?.resultCountValue() ?? 0) == 0, !self.triedLegacyAfterDeaf {
                            self.deafLocked(generation: gen, mode: mode, engineName: "speech-analyzer", stage: 2)
                        } else {
                            self.diag?.note("handover", "error-sent-live-call-not-verified")
                            if let d = self.diag { onEvent(.diagnostic(d.snapshot(stage: "error"))) }
                            onEvent(.error(code: "analyzer-ended"))
                        }
                    }
                }
            }
        }
        // Build 114: this engine's serial (bumped on start below, and
        // again on stop) — a stale completion must not restart wake
        // over a replacement engine.
        let serial = engineSerial + 1
        self.analyzeTask = Task { [weak self] in
            guard let self = self else { return }
            do {
                try await analyzer.start(inputSequence: inputSequence)
                try await analyzer.finalizeAndFinishThroughEndOfInput()
            } catch {
                let e = error as NSError
                let weakSelf = WeakListener(self)
                self.queue.async {
                    guard let self = weakSelf.listener, self.generation == gen else { return }
                    self.diag?.note("analyzeError", "\(e.domain):\(e.code)")
                }
            }
            if case .wake = mode {
                self.scheduleWakeRestart(serial: serial)
            }
        }
        do {
            engine.prepare()
            try engine.start()
        } catch {
            let e = error as NSError
            diag?.note("engineStartError", "\(e.domain):\(e.code)")
            inputNode.removeTap(onBus: 0)
            return false
        }
        tapLock.lock()
        tapLive = true
        tapLock.unlock()
        self.audioEngine = engine
        self.analyzerStop = { [weak self] in
            guard let self = self else { return }
            self.tapLock.lock()
            defer { self.tapLock.unlock() }
            do {
                let tail = try converter.flush()
                for input in tail { inputBuilder.yield(input) }
            } catch {
                if let d = self.diag, d.firstConvertError.isEmpty {
                    let e = error as NSError
                    d.firstConvertError = "flush:\(e.domain):\(e.code)"
                }
            }
            inputBuilder.finish()
        }
        _lastEngineName = "speech-analyzer"
        if case .turn = mode { _isRunning = true }
        // Build 114: mic owned (no speaker-override route changes),
        // serial bump, session-flip error into diag, zero-buffer watchdog.
        Self.setMicOwned(true)
        engineSerial += 1
        let sessionError = Self.sessionError
        if !sessionError.isEmpty { diag?.note("sessionError", sessionError) }
        engineStartedAt = Date()
        armFlowWatchdog(generation: gen, mode: mode)
        return true
    }

    // MARK: - SFSpeechRecognizer fallback (iOS 15–25, and when the new path cannot run)

    /// SFSpeechRecognizer setup runs on the listener queue (no awaits
    /// in it, so the whole setup is one hop): teardown cannot
    /// interleave between creating the engine and starting it.
    private func launchRecognizer(locale: Locale, generation gen: Int, mode: ListenMode) async -> String? {
        await runOnListenerQueue { [self] in
            guard self.generation == gen else { return nil as String? }
            return self.beginRecognizerEngine(locale: locale, generation: gen, mode: mode)
        }
    }

    /// Queue-only: build the recognizer engine and start it. Returns the
    /// engine name on success, nil when it cannot run.
    private func beginRecognizerEngine(locale: Locale, generation gen: Int, mode: ListenMode) -> String? {
        guard let recognizer = SFSpeechRecognizer(locale: locale) else {
            diag?.note("recognizer", "no-recognizer-for-locale")
            return nil
        }
        diag?.note("recognizerAvailable", String(recognizer.isAvailable))
        diag?.note("supportsOnDevice", String(recognizer.supportsOnDeviceRecognition))
        guard recognizer.isAvailable else { return nil }
        let request = SFSpeechAudioBufferRecognitionRequest()
        request.shouldReportPartialResults = true
        // Dec 12: on-device only when the phone actually supports it
        // for this locale; otherwise server recognition (never a
        // silent asset-less on-device request).
        request.requiresOnDeviceRecognition = recognizer.supportsOnDeviceRecognition
        request.contextualStrings = Self.listenerPhrases
        diag?.note("requiresOnDevice", String(request.requiresOnDeviceRecognition))
        // Session FIRST, then engine/tap (see analyzer path).
        Self.setRecognitionSession()
        let engine = AVAudioEngine()
        let inputNode = engine.inputNode
        diag?.note("engine", "speech-recognizer")
        diag?.note("session", Self.sessionSnapshot())
        diag?.note("tapFormat", "\(Int(inputNode.outputFormat(forBus: 0).sampleRate))Hz/\(inputNode.outputFormat(forBus: 0).channelCount)ch")
        inputNode.installTap(onBus: 0, bufferSize: 1024, format: nil) { [weak self] buffer, _ in
            guard let self = self else { return }
            self.tapLock.lock()
            defer { self.tapLock.unlock() }
            guard self.tapLive else { return }
            self.tapMeter(buffer: buffer, generation: gen, mode: mode, engineName: "speech-recognizer")
            request.append(buffer)
            if let d = self.diag { d.yielded += 1 }
        }
        do {
            engine.prepare()
            try engine.start()
        } catch {
            let e = error as NSError
            diag?.note("engineStartError", "\(e.domain):\(e.code)")
            inputNode.removeTap(onBus: 0)
            return nil
        }
        tapLock.lock()
        tapLive = true
        tapLock.unlock()
        self.audioEngine = engine
        self.recognitionRequest = request
        let serial = engineSerial + 1
        let sink = resultSink(generation: gen, mode: mode, engineName: "speech-recognizer")
        self.recognitionTask = recognizer.recognitionTask(with: request) { [weak self] result, error in
            guard let self = self else { return }
            if let result = result {
                let (alternatives, confidence) = Self.hearings(result)
                sink(result.bestTranscription.formattedString, result.isFinal, alternatives, confidence)
            } else if let error = error {
                let e = error as NSError
                switch mode {
                case .turn(let onEvent):
                    guard self.isCurrent(gen) else { return }
                    self.diag?.note("recognizerError", "\(e.domain):\(e.code)")
                    // Build 122: also as resultsError, so the trace
                    // names the fallback's failure under the same
                    // key whichever engine died (Dec 14: the legacy
                    // fallback failed and the trace could not say
                    // why). If this WAS the deaf fallback and still
                    // nothing was heard, this is the handover rung:
                    // native-deaf (the page's proven-dead path),
                    // never a claimed live call.
                    self.diag?.note("resultsError", "\(e.domain):\(e.code)")
                    if self.triedLegacyAfterDeaf, (self.diag?.resultCountValue() ?? 0) == 0 {
                        self.queue.async { [weak self] in
                            guard let self = self, self.generation == gen else { return }
                            self.diag?.note("handover", "error-sent-live-call-not-verified")
                            if let d = self.diag { onEvent(.diagnostic(d.snapshot(stage: "deaf"))) }
                            self.teardownLocked()
                            onEvent(.error(code: "native-deaf"))
                        }
                    } else {
                        self.diag?.note("handover", "error-sent-live-call-not-verified")
                        if let d = self.diag { onEvent(.diagnostic(d.snapshot(stage: "error"))) }
                        onEvent(.error(code: "recognizer-ended"))
                    }
                case .wake:
                    self.scheduleWakeRestart(serial: serial)
                }
            }
        }
        _lastEngineName = "speech-recognizer"
        if case .turn = mode { _isRunning = true }
        // Build 114: same wiring as the analyzer path.
        Self.setMicOwned(true)
        engineSerial += 1
        let sessionError = Self.sessionError
        if !sessionError.isEmpty { diag?.note("sessionError", sessionError) }
        engineStartedAt = Date()
        armFlowWatchdog(generation: gen, mode: mode)
        return "speech-recognizer"
    }

    // MARK: - Permission (existing, already declared in Info.plist)

    /// Build 110: speech permission, synchronously when already
    /// decided — only prompt (requestAuthorization) when the status is
    /// .notDetermined. Reading authorizationStatus() never prompts,
    /// so a tap after permission was already granted or denied skips
    /// the slow async prompt round-trip entirely.
    private static func authorizationIfDetermined() async -> SFSpeechRecognizerAuthorizationStatus {
        let current = SFSpeechRecognizer.authorizationStatus()
        if current != .notDetermined { return current }
        return await requestAuthorization()
    }

    private static func requestAuthorization() async -> SFSpeechRecognizerAuthorizationStatus {
        await withCheckedContinuation { continuation in
            SFSpeechRecognizer.requestAuthorization { status in
                continuation.resume(returning: status)
            }
        }
    }
}
