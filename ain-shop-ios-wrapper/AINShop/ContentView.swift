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
// on open, no fallback listen. Tapping ANYWHERE on the logo starts
// listening right away: the tap posts .ainShopSplashTapped, the
// Coordinator tells the page (onSplashTap), and the page starts a
// normal turn WITH its beep when the mic goes live. The logo stays up
// until the tap. If the site never loads (no network, slow load), the
// logo still goes away after 10 seconds so the person is never trapped
// behind it — that fallback only hides the logo, it never starts
// listening.
import SwiftUI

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
                    .transition(.opacity)
                    .onTapGesture {
                        // Build 111: any tap on the logo starts listening.
                        hideSplash()
                        NotificationCenter.default.post(name: .ainShopSplashTapped, object: nil)
                    }
            }
        }
        .preferredColorScheme(.dark)
        .animation(.easeOut(duration: 0.6), value: showSplash)
        .onAppear {
            DispatchQueue.main.asyncAfter(deadline: .now() + 10) { hideSplash() }
        }
    }

    private func hideSplash() {
        if showSplash { showSplash = false }
    }
}
