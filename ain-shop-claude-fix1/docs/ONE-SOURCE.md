# ONE SOURCE — which copy is the real one (frozen Dec 21, 2026)

From now on there are exactly **two working copies**. Every fix goes into
these two and nowhere else:

| Copy | What it is |
|---|---|
| `ain-shop-claude-fix1/` | The website + Cloudflare worker (branch `claude-fix1`, test version). The page, voice, search, Settings — all of it. |
| `ain-shop-ios-wrapper-test127/` | The iPhone test wrapper (the Swift app around the website). Build number **129** (128 is already on TestFlight — never reuse it). |

The test build marker is **"test 129"** (`voicemode.js BUILD`, `sw.js` cache `ainshop-v38-test129`):
- shown in plain words at the bottom of the Menu ("AIN Shop test 129"),
- spoken when he says "what version" / "which version is this".

## OLD — DO NOT USE

These folders are older copies. They are **kept** (nothing was deleted),
but no fix goes into them and nothing is built from them:

| Folder | Status |
|---|---|
| `ain-shop-shared/` | OLD — DO NOT USE (old shared config; the site address in the wrapper now lives in the wrapper itself) |
| `ain-shop-v30-fixed-test/` | OLD — DO NOT USE |
| `ain-shop-deploy-own-account/` | OLD — DO NOT USE |
| `ain-shop-test-link/` | OLD — DO NOT USE |
| `ain-shop-ios-wrapper/` | OLD — DO NOT USE (the original wrapper; `ain-shop-ios-wrapper-test127/` replaces it for testing) |

Other old folders in the workspace (`ain-shop-v30-source/`,
`ain-shop-v48-source/`, `ain-shop-android-app/`, `ain-shop-android-test/`,
`ain-shop-claude-checkpoints/`) are also not working copies. They were
not touched.

## Rules

- The **live** app, live site and `main` branch are untouched by this
  work. Deploy, push, TestFlight, spending and API keys are Muse's job,
  after checking.
- A fix found in an old copy is **copied into** `ain-shop-claude-fix1/`
  (or the wrapper), tested there, and only then shipped.
- If a later session finds a third "working" copy, stop and ask before
  editing it.
