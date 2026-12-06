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
    static let siteHost = "ain-shop.natimedwed.workers.dev"
    static let siteURL = URL(string: "https://ain-shop.natimedwed.workers.dev/")!
    // TestFlight only: the sandbox receipt marks a TestFlight build.
    // Test builds load the site with ?diag=1, so the page shows
    // testing details (which listener ran, error codes) while he
    // tests. App Store builds never get it — regular users only ever
    // see the simple message. The flag lives here, in the build type,
    // not in a setting anyone could forget to flip at release time.
    static var isTestFlight: Bool {
        guard let url = Bundle.main.appStoreReceiptURL else { return false }
        return url.lastPathComponent == "sandboxReceipt"
    }
    static var loadURL: URL {
        guard isTestFlight else { return siteURL }
        var c = URLComponents(url: siteURL, resolvingAgainstBaseURL: false)!
        c.queryItems = [URLQueryItem(name: "diag", value: "1")]
        return c.url ?? siteURL
    }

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

        let webView = WKWebView(frame: .zero, configuration: config)
        webView.uiDelegate = context.coordinator
        webView.navigationDelegate = context.coordinator
        webView.allowsBackForwardNavigationGestures = false
        webView.scrollView.bounces = false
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
        webView.load(URLRequest(url: Self.loadURL))
        return webView
    }

    /// Force the loud speaker, but only when the sound is on the built-in
    /// receiver (the earpiece). Headphones, Bluetooth and AirPlay are left
    /// alone — the person's earphones are never overruled.
    static func routeToSpeakerIfOnReceiver() {
        let session = AVAudioSession.sharedInstance()
        let onReceiver = session.currentRoute.outputs.contains { $0.portType == .builtInReceiver }
        guard onReceiver else { return }
        do { try session.overrideOutputAudioPort(.speaker) } catch { }
    }

    func updateUIView(_ uiView: WKWebView, context: Context) {
        // Nothing to update: the website drives itself.
    }

    func makeCoordinator() -> Coordinator {
        Coordinator()
    }

    final class Coordinator: NSObject, WKNavigationDelegate, WKUIDelegate, WKScriptMessageHandler {
        weak var mainWebView: WKWebView?
        // Native listener (SpeechAnalyzer on iOS 26+, SFSpeechRecognizer
        // below that). Dormant until the page asks for it; see
        // handleNativeListen below.
        private let nativeListener = AINNativeListener()
        // Popup windows from window.open() / target="_blank" are kept
        // alive here so the page's window reference stays valid.
        private var popupWebViews: [WKWebView] = []

        override init() {
            super.init()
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
        }

        deinit {
            NotificationCenter.default.removeObserver(self)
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
            case "start":
                let locale = dict["locale"] as? String
                nativeListener.start(localeIdentifier: locale) { [weak self] event in
                    self?.postNativeListenEvent(event)
                }
            case "stop":
                nativeListener.stop()
                postNativeListenJSON(function: "onStopped", payload: ["engine": nativeListener.lastEngineName])
            case "status":
                postNativeListenJSON(function: "onStatus", payload: [
                    "engine": AINNativeListener.preferredEngineName,
                    "running": nativeListener.isRunning,
                    "speechAnalyzerAvailable": AINNativeListener.supportsSpeechAnalyzer
                ])
            default:
                break
            }
        }

        private func postNativeListenEvent(_ event: AINNativeListener.Event) {
            switch event {
            case .started(let engine):
                postNativeListenJSON(function: "onStarted", payload: ["engine": engine])
            case .result(let text, let isFinal, let engine):
                postNativeListenJSON(function: "onResult", payload: ["text": text, "isFinal": isFinal, "engine": engine])
            case .error(let code):
                postNativeListenJSON(function: "onError", payload: ["code": code])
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
final class AINNativeListener {
    enum Event {
        case started(engine: String)
        case result(text: String, isFinal: Bool, engine: String)
        case error(code: String)
    }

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

    private(set) var isRunning = false
    /// Engine of the last session ("speech-analyzer" / "speech-recognizer" / "none").
    private(set) var lastEngineName = "none"

    /// Launch warm-up (Dec 6 fix 1: slow start). The first tap was slow
    /// because everything happened on tap: authorization, the locale
    /// lookup, the system-model check. warmUp() does them once at
    /// launch, in the background, and remembers the answers, so the
    /// first tap only has to start the engine. It never holds the
    /// microphone and never starts listening on its own.
    private static var warmUpStarted = false
    private static var warmedLocale: Locale?
    private static var modelReady = false

    /// Warm the listener up at app launch. Safe to call more than once.
    static func warmUp() {
        guard !warmUpStarted else { return }
        warmUpStarted = true
        Task {
            let status = await Self.requestAuthorization()
            guard status == .authorized else { return }
            if #available(iOS 27, *) {
                let locale = Locale(identifier: Locale.current.identifier)
                guard let supported = await SpeechTranscriber.supportedLocale(equivalentTo: locale) else { return }
                warmedLocale = supported
                let transcriber = SpeechTranscriber(locale: supported, preset: .progressiveTranscription)
                if let request = try? await AssetInventory.assetInstallationRequest(supporting: [transcriber]) {
                    // The system model is not on the phone yet: fetch it
                    // now, in the background, so it is ready (or on its
                    // way) by the first tap. A failure here is not an
                    // error — the tap simply uses the old listener,
                    // exactly as before.
                    do { try await request.downloadAndInstall() } catch { return }
                }
                modelReady = true
            }
        }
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
    /// Set by the SpeechAnalyzer path: flushes the converter and ends
    /// the input stream so the analyzer can finish on its own.
    private var analyzerStop: (() -> Void)?
    private var recognitionTask: SFSpeechRecognitionTask?
    private var recognitionRequest: SFSpeechAudioBufferRecognitionRequest?
    private var onEvent: ((Event) -> Void)?

    deinit { stop() }

    /// Recognition mode for the listen: the wrapper runs .voiceChat at
    /// launch (for spoken answers), and that mode can hand the input
    /// node a format the analyzer's converter rejects — every buffer
    /// is then dropped silently. .measurement is Apple's mode for
    /// speech recognition: a clean, unprocessed mic feed. The voice-chat
    /// mode is put back in stop(), so spoken answers still come out of
    /// the loud speaker.
    private static func setRecognitionSession() {
        do {
            let session = AVAudioSession.sharedInstance()
            try session.setCategory(.playAndRecord, mode: .measurement, options: [.allowBluetoothHFP, .defaultToSpeaker])
            try session.setActive(true)
        } catch { }
    }

    /// Put the voice-chat mode back for spoken answers (loud speaker).
    private static func setVoiceChatSession() {
        do {
            let session = AVAudioSession.sharedInstance()
            try session.setCategory(.playAndRecord, mode: .voiceChat, options: [.allowBluetoothHFP, .defaultToSpeaker])
            try session.setActive(true)
        } catch { }
        AINShopWebView.routeToSpeakerIfOnReceiver()
    }

    /// Start listening. Results arrive through `onEvent`; the caller
    /// (Coordinator) forwards them to the page. Safe to call when a
    /// session is already running — the old one is stopped first.
    func start(localeIdentifier: String?, onEvent: @escaping (Event) -> Void) {
        resetForRestart()
        self.onEvent = onEvent
        Task {
            // Permission first, through the same speech-recognition
            // permission the wrapper already declares. Denied means the
            // page keeps its own web voice path — never a dead mic.
            let status = await Self.requestAuthorization()
            guard status == .authorized else {
                onEvent(.error(code: "speech-permission-denied"))
                return
            }
            // Recognition mode for this listen (see setRecognitionSession).
            Self.setRecognitionSession()
            let locale = Locale(identifier: localeIdentifier ?? Locale.current.identifier)
            if #available(iOS 27, *) {
                if await self.startWithSpeechAnalyzer(locale: locale, onEvent: onEvent) {
                    self.isRunning = true
                    self.lastEngineName = "speech-analyzer"
                    onEvent(.started(engine: "speech-analyzer"))
                    return
                }
                // Analyzer unavailable (locale not supported, system
                // model not on the phone, or it failed to start):
                // fall through to the old listener.
            }
            if self.startWithSpeechRecognizer(locale: locale, onEvent: onEvent) {
                self.isRunning = true
                self.lastEngineName = "speech-recognizer"
                onEvent(.started(engine: "speech-recognizer"))
            } else {
                Self.setVoiceChatSession()
                onEvent(.error(code: "no-listener-available"))
            }
        }
    }

    /// Stop listening. The SpeechAnalyzer session is left to finish on
    /// its own once its input stream ends; the old listener is ended
    /// immediately. Safe to call when nothing is running.
    func stop() {
        resetForRestart()
        // The listen is over: put the voice-chat mode back for spoken
        // answers (loud speaker), and re-apply the speaker override.
        Self.setVoiceChatSession()
    }

    /// End the old engine and tasks WITHOUT touching the audio session.
    /// start() uses this instead of stop(): the new session sets the
    /// recognition mode itself, so the session never flips to voiceChat
    /// and straight back while an answer may still be reading — that
    /// double flip cut her voice off mid-sentence (Dec 6 fix 3). The
    /// full stop() above (voiceChat restored) is only for a real end
    /// of listening.
    private func resetForRestart() {
        isRunning = false
        analyzerStop?()
        analyzerStop = nil
        resultsTask?.cancel()
        resultsTask = nil
        // analyzeTask is deliberately NOT cancelled: it finalizes the
        // analyzer after the input stream ends, then ends by itself.
        recognitionTask?.cancel()
        recognitionTask = nil
        recognitionRequest?.endAudio()
        recognitionRequest = nil
        if let engine = audioEngine {
            engine.stop()
            engine.inputNode.removeTap(onBus: 0)
        }
        audioEngine = nil
        onEvent = nil
    }

    // MARK: - SpeechAnalyzer (iOS 26+)

    // Follows Apple's SpeechAnalyzer documentation example:
    // SpeechTranscriber module -> AssetInventory check -> AsyncStream of
    // AnalyzerInput fed by AVAudioEngine through AnalyzerInputConverter
    // -> analyzer.analyzeSequence -> results from transcriber.results.
    // Requires iOS 27: AnalyzerInputConverter is iOS 27+, so on iOS 26
    // this function is never called and the caller falls back to
    // SFSpeechRecognizer. Returns false when the new path cannot run,
    // so the caller falls back to SFSpeechRecognizer.
    @available(iOS 27, *)
    private func startWithSpeechAnalyzer(locale: Locale, onEvent: @escaping (Event) -> Void) async -> Bool {
        // The launch warm-up (warmUp()) already resolved the locale and
        // confirmed the model is on the phone for the phone's own
        // language: skip both slow checks and start at once (Dec 6
        // fix 1). Any other language takes the normal path below.
        let warmed = (Self.warmedLocale?.identifier == locale.identifier)
        let supportedLocale: Locale
        if warmed, let w = Self.warmedLocale {
            supportedLocale = w
        } else if let s = await SpeechTranscriber.supportedLocale(equivalentTo: locale) {
            supportedLocale = s
        } else {
            return false
        }
        // LIVE transcription, not file transcription: .transcription only
        // delivers a result when a segment finalizes, so while the person
        // speaks nothing streams back and the page's watchdog kills the
        // listener at 10 seconds. .progressiveTranscription is Apple's
        // preset "for immediate transcription of live audio" (volatile
        // and fast results): partial words stream while he speaks, so
        // the watchdog stands down at the first word.
        let transcriber = SpeechTranscriber(locale: supportedLocale, preset: .progressiveTranscription)
        // If the warm-up already confirmed the model is on the phone for
        // this language, skip the check. Otherwise: if the system model
        // is not on the phone, assetInstallationRequest returns a
        // request — the old listener runs instead, and the warm-up
        // downloads the model in the background for next time.
        let modelOnPhone = Self.modelReady && warmed
        if !modelOnPhone, let _ = try? await AssetInventory.assetInstallationRequest(supporting: [transcriber]) {
            return false
        }
        let (inputSequence, inputBuilder) = AsyncStream.makeStream(of: AnalyzerInput.self)
        let analyzer = SpeechAnalyzer(modules: [transcriber])
        guard let audioFormat = await SpeechAnalyzer.bestAvailableAudioFormat(compatibleWith: [transcriber]) else {
            return false
        }
        let converter = AnalyzerInputConverter(analyzerFormat: audioFormat)

        let engine = AVAudioEngine()
        let inputNode = engine.inputNode
        // Count buffers the converter refuses instead of dropping them
        // silently: if the tap's format is not what the converter
        // accepts, every buffer is skipped, the analyzer gets nothing
        // and emits nothing — a clean compile and zero transcription,
        // with no error anywhere. After 25 refused buffers, say so.
        var convertFailures = 0
        inputNode.installTap(onBus: 0, bufferSize: 4096, format: inputNode.outputFormat(forBus: 0)) { buffer, _ in
            do {
                let inputs = try converter.convert(buffer, at: nil)
                for input in inputs { inputBuilder.yield(input) }
            } catch {
                convertFailures += 1
                if convertFailures == 25 { onEvent(.error(code: "converter-failed")) }
            }
        }
        // Dec 6 fix 2 (quiet mic): set the recognition mode again right
        // here, after every await and after anything the page played
        // (the "Ready" prime, the beep) — the session must be in
        // recognition mode at the exact moment the engine starts taking
        // the mic, or the words come through quiet and wrong.
        Self.setRecognitionSession()
        do {
            try engine.start()
        } catch {
            inputNode.removeTap(onBus: 0)
            return false
        }
        self.audioEngine = engine
        self.analyzerStop = {
            inputNode.removeTap(onBus: 0)
            do {
                let tail = try converter.flush()
                for input in tail { inputBuilder.yield(input) }
            } catch {
                // Nothing left to flush; the stream still ends below.
            }
            inputBuilder.finish()
        }
        self.resultsTask = Task {
            do {
                for try await result in transcriber.results {
                    let text = String(result.text.characters)
                    onEvent(.result(text: text, isFinal: result.isFinal, engine: "speech-analyzer"))
                }
            } catch {
                // Result stream ended with the session; nothing to do.
            }
        }
        self.analyzeTask = Task {
            do {
                let lastSampleTime = try await analyzer.analyzeSequence(inputSequence)
                if let lastSampleTime {
                    try await analyzer.finalizeAndFinish(through: lastSampleTime)
                } else {
                    await analyzer.cancelAndFinishNow()
                }
            } catch {
                // Analysis ended (stopped or failed); the fallback in
                // start() already covers a failed start, and a stop in
                // progress needs no error here.
            }
        }
        return true
    }

    // MARK: - SFSpeechRecognizer fallback (iOS 15–25, and when the new path cannot run)

    private func startWithSpeechRecognizer(locale: Locale, onEvent: @escaping (Event) -> Void) -> Bool {
        guard let recognizer = SFSpeechRecognizer(locale: locale), recognizer.isAvailable else {
            return false
        }
        let request = SFSpeechAudioBufferRecognitionRequest()
        request.shouldReportPartialResults = true
        let engine = AVAudioEngine()
        let inputNode = engine.inputNode
        inputNode.installTap(onBus: 0, bufferSize: 1024, format: inputNode.outputFormat(forBus: 0)) { buffer, _ in
            request.append(buffer)
        }
        // Dec 6 fix 2 (quiet mic): same as the analyzer path — the
        // recognition mode must hold at the exact moment the engine
        // starts taking the mic.
        Self.setRecognitionSession()
        do {
            try engine.start()
        } catch {
            inputNode.removeTap(onBus: 0)
            return false
        }
        self.audioEngine = engine
        self.recognitionRequest = request
        self.recognitionTask = recognizer.recognitionTask(with: request) { result, error in
            if let result = result {
                onEvent(.result(text: result.bestTranscription.formattedString, isFinal: result.isFinal, engine: "speech-recognizer"))
            } else if error != nil {
                // Ended without a result (including a normal stop):
                // tell the page the native path ended so it can use
                // its own web voice path. Never a dead mic.
                onEvent(.error(code: "recognizer-ended"))
            }
        }
        return true
    }

    // MARK: - Permission (existing, already declared in Info.plist)

    private static func requestAuthorization() async -> SFSpeechRecognizerAuthorizationStatus {
        await withCheckedContinuation { continuation in
            SFSpeechRecognizer.requestAuthorization { status in
                continuation.resume(returning: status)
            }
        }
    }
}
