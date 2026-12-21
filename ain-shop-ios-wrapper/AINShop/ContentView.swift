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
// logo still goes away on its own so the person is never trapped
// behind it — that fallback only hides the logo, it never starts
// listening.
//
// Build 128 (Dec 21, 2026 — Nati: the logo stayed ~8 s): the fallback
// is now 2.5 seconds (was 10). A tap on the logo still skips it AT ONCE
// and starts listening (one tap = one turn, same as before). The page
// keeps its own short web logo (home.js) for the last moments of loading.
//
// Build 129 (Dec 21, 2026): the logo also goes the moment the page has
// finished loading (.ainShopSiteReady, posted by the Coordinator's
// didFinish), whichever comes first — page ready or 2.5 s. So the logo
// is never up longer than 2.5 s, and shorter on a fast load. Page-ready
// only hides the logo; it never starts listening (a tap does that).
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
            // Build 128: 2.5 s fallback (was 10 s). Only hides the logo —
            // it never starts listening; a tap does that.
            DispatchQueue.main.asyncAfter(deadline: .now() + 2.5) { hideSplash() }
        }
        // Build 129: page ready → logo goes at once (never starts listening).
        .onReceive(NotificationCenter.default.publisher(for: .ainShopSiteReady)) { _ in
            hideSplash()
        }
    }

    private func hideSplash() {
        if showSplash { showSplash = false }
    }
}
