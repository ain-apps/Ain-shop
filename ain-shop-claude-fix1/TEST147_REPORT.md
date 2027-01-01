# AIN Shop test 147 (Dec 30-31 2026) — TEST DEPLOYED; APK and GitHub push NOT done

**Status:** worker bundle built, deployed to the **TEST alias only**, typed check passed. **No APK, no GitHub push** (blocked, see below). Live untouched. $0 spent.

## Deployed
| Item | Value |
|---|---|
| Cloudflare test version | **v187** `31c5232c-e424-42ac-83ad-e4d522dcba0e`, alias `test` (staging v182–v186 inert, never deploy; first attempt v181 `ea8dc7f9…` is superseded, it still let Bread Wash through) |
| Bundle | `cloudflare-deploy/_worker.bundle.test147.js`, sha256 `da3d6d2dbe41b34cfac6a32e847a7e3475630f5b2c26038d129a5df4952609f3` (built twice, identical) |
| Script | `cloudflare-deploy/upload-test147.py` (dry run, then real run, preflight145 at every step) |
| Bindings (names/types) | ASSETS, 7 D1, HEARING_SHARE, TEST_LIMITS=1, KROGER_CLIENT_ID/SECRET `secret_text` (inherited, values never read) |
| Live | `7b66a285-cd79-4f80-a035-453878dbca05` at 100% before and after both deploys; menu on test site reads "AIN Shop test 147" |

## Extra fix found by the typed check
The first deploy (v181) still returned "Shea Moisture, Bread Wash Maracuja Shea Oil" (Herbspro feed) under bread. Cause: `productKind` only reads a trailing non-food noun when the tail is 3 words or fewer, and `mustmatch.js` `kindVerdict` rescues any title that says the food word. Fix in `mustmatch.js`: for a food kind, a title with "<food word> wash/cleanser/conditioner/balm/deodorant/fragrance/perfume/cologne/detergent" is a "no", any title length. Tests 6a/6b added to `tests/test-rules-147.mjs`.

## Typed check on the test site (POST /api/ai/turn "bread milk cheese eggs", zip 48237)
Search ran, no error, no Bread Wash anywhere in the response. Bread 16 results (14 priced, first Artesano White Bread $4.99 Kroger), milk 13 (13 priced), cheese 16 (16 priced), eggs 22 (21 priced).

## Tests
- test-rules-147: **61/61**. run-all: **43/43 suites exit 0**. Harness **496/509, same 13:** C18 C19 C20 C21 C27 C28 C61 C62 C63 C64 C71 C72 C78.
- Android `testDebugUnitTest` / `assembleDebug`: **NOT RUN.** gradlew starts now, but fails: `JAVA_HOME is not set and no 'java' command could be found`. The JDK lives in `~/toolchains/jdk-17…`, outside this session's allowed folders, so I could not look for it or point JAVA_HOME at it. No APK.
- Not done: `hidden_files/ain-shop-test147-2026-12-30-debug.apk` (versionCode 1147).

## GitHub
**Not pushed.** The earlier pushes went through a GitHub connector this session does not have, `gh` needs an approval that was not granted, and the folder is not a git repo. Last known head: `de216cd9e5a17229eb298089b0a17eeeda9653fc` (test 146). Changed since: everything listed in the test 147 changes below plus `mustmatch.js` and `tests/test-rules-147.mjs`, `tools/run-all-tests.mjs`, re-pinned build tests, and the Android/iOS version files.

## Still to do
1. Android: run gradlew with JAVA_HOME set (or approve access to the JDK folder), then copy the APK to `hidden_files/`.
2. Push `ain-apps/Ain-shop` `claude-fix1`, changed paths only (union of test146 list `test146-push-paths.txt` plus mustmatch.js and the test 147 files).

## Test 147 changes (unchanged from the earlier report)
Non-food filter (producttypes.js nouns + mustmatch.js rule above); store question once, general/Kroger/all = all stores, active store expires; old results hidden while the store question is open, "At <store> only"; language-change trace (`bain:langlog`, `lang_changes` in phonetrace); cache key `sc:v147`; build marker 147 everywhere.

## Gaps
- Offline plus one typed API check only; no real phone or browser test of store expiry or the language trace.
- "Egg Wash" / "Bread Wash" baking products are now dropped from food searches by design.
- "Kroger" always means all stores in the store answer. Native Android has no copy of the store-question or language-trace logic.

## Update: GitHub pushed, APK blocked
GitHub ain-apps/Ain-shop claude-fix1 head f1cabfdb9be944658bd9cb2e326be0f2768978fa (70 paths). Android APK still not built: gradle plugin artifacts (AGP 8.5.2/Kotlin 2.0.0) not in local repo and Java cannot fetch them (plugin repos unreachable); code/versionCode 1147 in repo. Test alias v187 menu test 147, live v36 untouched.
