# AIN Shop — how one update reaches all three platforms

Standing rule (Nati, Dec 22 2026): every update goes to iPhone, Android and
the website, and Android runs the same tests as iPhone.

## The three receivers

| Platform | What it is | Where it lives |
|---|---|---|
| Website + server | Web pages + `_worker.js` (Cloudflare) | `config.json` → `web_source_dir` = `../ain-shop-claude-fix1` (THE one web copy; see its `docs/ONE-SOURCE.md`) |
| iPhone | Thin Swift shell (WKWebView) that opens the test site | `ain-shop-ios-wrapper/` + `ain-shop-ios-wrapper-test127/` (kept byte-identical) |
| Android | Native app (Kotlin + Compose) on the same server and API | `ain-shop-android-app/` |

The old `ain-shop-shared/web/` copy is NOT the source any more. Every tool
reads the web copy through `config.json` → `web_source_dir`.

## What keeps them together

| Piece | One source | How the others follow |
|---|---|---|
| Server, search, clarify answer, `broad_ok` | `_worker.js` in the web copy | Android calls the same `/api/shop/search` → gets server fixes free. `verify-shared` checks the clarify contract on both sides. |
| Addresses (live + test site) | `config.json` | `tools/generate-android-api.mjs` writes `ApiEndpoints.kt`; both wrappers checked. |
| Build number | `config.json` → `test_build` (130) | web `voicemode.js BUILD`, `sw.js`, both wrapper pbxproj, Android `versionCode 1000+N`, `versionName`, Settings marker — all checked. |
| Voice rules (clarify, never-search-on-echo/bare-yes, buy read-back gate, names, reviews, running-low) | the web JS files | `tools/make-parity-fixtures.mjs` runs the REAL web JS and writes JSON answers into the Android tests. If the web rule changes, `--check` says which fixture is stale, and the Android tests fail until the Kotlin port matches. |
| Yes / no in all 54 languages + read-back word lists (test 136) | `vcmd-i18n.js`, `vcmd.js`, `turntalk.js` | `tools/make-turn-vocab.mjs` writes Android `rules/TurnVocab.kt` (read by `YesNoAny.kt`, `RepeatBack.kt`); `verify-shared` fails while it is stale. The answers are parity-checked in `parity/yesno.json`. |
| Feature list | `features.json` | Each entry lists the web file and the Android file. |

## Doing an update

1. Change the web copy (`ain-shop-claude-fix1`), like now.
2. If a voice rule changed: `node tools/make-parity-fixtures.mjs` (and
   `node tools/make-turn-vocab.mjs` when the command words or turntalk word lists changed), then
   change the matching Kotlin file in `app/src/main/java/com/ainshop/app/rules/`
   (`features.json` names it) until the Android tests pass.
3. If the build number changes: bump `config.json` `test_build`, the web
   markers and both wrappers. Android picks it up from `config.json` by itself.
4. If an address or route changes: `config.json` / `api-contract.json`, then
   `node tools/generate-android-api.mjs`.
5. Run the one check:

```
bash tools/check-all-platforms.sh            # shared + iPhone/web suites + Android tests/lint/build
SKIP_ANDROID=1 bash tools/check-all-platforms.sh   # when no Android toolchain is around
```

The web suites run in a throw-away real copy, so the check never writes into
the source folders. Nothing is deployed, pushed, uploaded or signed.

6. Ship: website deploy (his Cloudflare token), iPhone build (his
   Codemagic/App Store), Android build (Play Console internal testing with
   his upload key). Each needs his say-so. Nothing counts fixed until he has
   tried it on the real phone.

## Differences that cannot be shared (said plainly)

- TalkBack (Android) vs VoiceOver (iPhone): Android labels are Compose
  semantics; checked by `ScreenLayoutTest`, but only a real phone proves them.
- Opening a store: Android hands the link to the phone's browser/Chrome;
  iPhone opens it in Safari. Both only after the spoken "yes".
- Push: Android would use FCM, iPhone APNs. Neither is used now.
- Assistant (Android) vs Siri (iPhone) shortcuts.
- "Better" voice (OpenAI live voice): web/iPhone use the browser's WebRTC;
  Android (test 130) has its own WebRTC client to the same `/api/ai/session`
  route, with the session set-up generated from web `ai.js` by
  `tools/make-live-config.mjs` (re-run it after changing ai.js or
  voicemode.js; `verify-shared.mjs` fails if it is stale). Android's live
  call has fewer tools (search, more, details, buy read-back, which-kind,
  tour, end); the store opens in Chrome after the call ends. Not yet tried
  on a real Android phone.
- Cutting her off mid-sentence depends on the phone's echo cancelling.
- Shared memory: Android still calls `/api/memory/*`, the server has
  `/api/shop/memory` (status `drift` in `api-contract.json`).
