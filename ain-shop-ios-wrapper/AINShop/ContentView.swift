// AIN Shop — the one screen: the website, full-screen.
// The site is dark, so the app stays dark too.
//
// Dec 7 opening screen: the app opens on a full-screen splash — ONLY
// the gold eye-with-shopping-cart logo and "AinShop" in big gold
// letters (the approved splash art, Assets.xcassets/Splash.imageset,
// converted from the approved webp — nothing else on screen, no text
// added here). The website loads underneath; when it reports ready
// (Coordinator's webView(_:didFinish:) posts .ainShopSiteReady) the
// logo fades and the site shows — and the app starts listening on its
// own (see prepareAutoStart / onAutoListen in WebView.swift and
// turntalk.js). If the site never reports back (no network, slow
// load), the logo still goes away after 10 seconds: the person is
// never trapped behind it.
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
            }
        }
        .preferredColorScheme(.dark)
        .animation(.easeOut(duration: 0.6), value: showSplash)
        .onReceive(NotificationCenter.default.publisher(for: .ainShopSiteReady)) { _ in
            hideSplash()
        }
        .onAppear {
            DispatchQueue.main.asyncAfter(deadline: .now() + 10) { hideSplash() }
        }
    }

    private func hideSplash() {
        if showSplash { showSplash = false }
    }
}
