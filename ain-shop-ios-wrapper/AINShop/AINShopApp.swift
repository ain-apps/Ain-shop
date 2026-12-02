// AIN Shop — iPhone wrapper (own build, no Tab).
// Thin native shell around the website. All shopping logic, voice,
// search and prices live in the website; this app only shows it
// full-screen and lets it use the microphone and camera.
import SwiftUI
import UIKit

/// Keeps the screen on while the person is using the app, and lets it
/// sleep again after 20 seconds of no use (Nati, Dec 1: the screen went
/// dark in the middle of using the app). Any tap, scroll, voice result or
/// spoken answer counts as use and restarts the 20 seconds — the website
/// reports voice activity through the "ainActive" message handler (see
/// WebView.swift) and taps/scrolls are caught there too, so a long
/// hands-free conversation with no touches still keeps the screen on.
final class IdleGuard {
    static let shared = IdleGuard()
    private var timer: Timer?
    private init() {}

    /// The person did something, or the app spoke: the screen stays on
    /// and the 20-second countdown restarts from zero.
    func noteActivity() {
        DispatchQueue.main.async { [weak self] in
            guard let self = self else { return }
            UIApplication.shared.isIdleTimerDisabled = true
            self.timer?.invalidate()
            self.timer = Timer.scheduledTimer(withTimeInterval: 20, repeats: false) { _ in
                // 20 seconds with no use at all: the phone may dim and
                // lock again, exactly as it does for any other app.
                UIApplication.shared.isIdleTimerDisabled = false
            }
        }
    }

    /// The app left the foreground: stop counting and let the phone
    /// sleep normally, as before.
    func suspend() {
        DispatchQueue.main.async { [weak self] in
            guard let self = self else { return }
            self.timer?.invalidate()
            self.timer = nil
            UIApplication.shared.isIdleTimerDisabled = false
        }
    }
}

@main
struct AINShopApp: App {
    @Environment(\.scenePhase) private var scenePhase

    init() {
        // Hands-free voice shopping: the user is not touching the
        // screen while the app talks, so the phone must not dim or
        // lock in the middle of a conversation. Keep the screen on
        // from launch; the 20-second rule above lets it sleep again
        // only after 20 seconds of no use.
        IdleGuard.shared.noteActivity()
    }

    var body: some Scene {
        WindowGroup {
            ContentView()
        }
        .onChange(of: scenePhase) { phase in
            // Screen stays on while AIN Shop is open and in use. In the
            // background the phone may sleep normally again.
            if phase == .active { IdleGuard.shared.noteActivity() }
            else { IdleGuard.shared.suspend() }
        }
    }
}
