// AIN Shop — iPhone wrapper (own build, no Tab).
// Thin native shell around the website. All shopping logic, voice,
// search and prices live in the website; this app only shows it
// full-screen and lets it use the microphone and camera.
import SwiftUI
import UIKit

@main
struct AINShopApp: App {
    @Environment(\.scenePhase) private var scenePhase

    init() {
        // Hands-free voice shopping: the user is not touching the
        // screen while the app talks, so the phone must not dim or
        // lock in the middle of a conversation. Keep the screen on
        // from launch; the scene phase below keeps it that way only
        // while the app is in the foreground.
        UIApplication.shared.isIdleTimerDisabled = true
    }

    var body: some Scene {
        WindowGroup {
            ContentView()
        }
        .onChange(of: scenePhase) { phase in
            // Screen stays on while AIN Shop is open. In the
            // background the phone may sleep normally again.
            UIApplication.shared.isIdleTimerDisabled = (phase == .active)
        }
    }
}
