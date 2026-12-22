// AIN Shop — the one screen: the website, full-screen.
// The site is dark, so the app stays dark too.
//
// Dec 7 opening screen: the app opens on a full-screen splash — ONLY
// the gold eye-with-shopping-cart logo and "AinShop" in big gold
// letters (the approved splash art, Assets.xcassets/Splash.imageset,
// converted from the approved webp — nothing else on screen, no text
// added here). The website loads underneath.
//
// Build 111 (Dec 8): the logo screen WAITS FOR A TAP — no auto-listen
// on open. Tapping ANYWHERE on the logo starts listening right away:
// the tap posts .ainShopSplashTapped, the Coordinator tells the page
// (onSplashTap), and the page starts a normal turn WITH its beep when
// the mic goes live.
//
// Build 130 (Dec 21, 2026 — Nati, build 129: "the start button
// disappears after 1-2 seconds, I cannot activate the app"). Root
// cause: build 128 added a 2.5 s timer that hid this screen, and build
// 129 also hid it the moment the page finished loading — so a blind
// person who had not found the screen yet lost the one big start
// button. Now there is NO timer and NO page-ready hide: this screen is
// the start button and it stays until it is tapped, however long that
// takes (30 s, 5 minutes — it is still there). Only a tap (or the
// VoiceOver double-tap, same action) hides it and starts listening.
// If the site has not loaded yet, the Coordinator keeps the tap and
// starts listening the moment the page is ready (pendingSplashTap); if
// the site cannot be reached, the tap reveals the plain "could not be
// reached" message underneath. The tap also gives a short vibration at
// once, so the person feels it was taken.
import SwiftUI
import UIKit

struct ContentView: View {
    @State private var showSplash = true

    var body: some View {
        ZStack {
            AINShopWebView()
                .ignoresSafeArea()
            if showSplash {
                Image("Splash")
                    .resizable()
                    .scaledToFill()
                    .frame(maxWidth: .infinity, maxHeight: .infinity)
                    .clipped()
                    .ignoresSafeArea()
                    .contentShape(Rectangle())
                    .transition(.opacity)
                    .onTapGesture { startTapped() }
                    // VoiceOver: the whole screen is one big button.
                    .accessibilityLabel(Text("AIN Shop. Start"))
                    .accessibilityHint(Text("Double tap anywhere to start talking."))
                    .accessibilityAddTraits(.isButton)
                    .accessibilityAction { startTapped() }
            }
        }
        .preferredColorScheme(.dark)
        .animation(.easeOut(duration: 0.4), value: showSplash)
        // Build 130: no timer and no .ainShopSiteReady hide here — the
        // start screen only ever goes away on the person's own tap.
    }

    /// One tap = start: vibrate at once, hide the start screen, and tell
    /// the page to start listening (with its beep and greeting).
    private func startTapped() {
        guard showSplash else { return }
        UIImpactFeedbackGenerator(style: .medium).impactOccurred()
        showSplash = false
        NotificationCenter.default.post(name: .ainShopSplashTapped, object: nil)
    }
}
