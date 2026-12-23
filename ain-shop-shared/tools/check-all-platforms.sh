#!/usr/bin/env bash
# AIN Shop — the ONE check after any update, for iPhone + Android + website.
# Offline: nothing is deployed, pushed, uploaded or signed. No keys.
#
#   bash tools/check-all-platforms.sh            all three
#   SKIP_ANDROID=1 bash tools/check-all-platforms.sh   (no Android toolchain here)
#
# 1. shared checks: contract, addresses, build markers (web BUILD = sw.js =
#    both iPhone wrappers = Android), parity fixtures fresh, clarify contract
# 2. iPhone/web suites (the iPhone app IS the website): ain-shop-claude-fix1/tools/run-all-tests.mjs
# 3. Android: unit tests (parity with the web rules + never-rules + buy gate +
#    clarify + contract + start/greeting + layout/labels), lint, debug build
# Exit code is non-zero if any part fails.
set -u
HERE="$(cd "$(dirname "$0")/.." && pwd)"
WEB="$(cd "$HERE" && node -e "console.log(require('path').resolve(require('./config.json').web_source_dir))")"
AND="$(cd "$HERE" && node -e "console.log(require('path').resolve(require('./config.json').android_dir))")"
fail=0

echo "== 1. shared checks =="
node "$HERE/tools/verify-shared.mjs" || fail=1

echo "== 2. iPhone / website suites ($WEB) =="
if [ -f "$WEB/tools/run-all-tests.mjs" ]; then
  # The web suites write result files and some edit wrapper copies, so they run in
  # a throw-away REAL copy (cp -a, never symlinks — a symlinked wrapper once let a
  # test write into the real one). Nothing in the source folders is touched.
  FILES="$(dirname "$WEB")"
  TMP="$(mktemp -d -t ainweb-XXXXXX)"
  for x in "$(basename "$WEB")" ain-shop-ios-wrapper ain-shop-ios-wrapper-test127 codemagic.yaml ain-shop-v30-source; do
    [ -e "$FILES/$x" ] && cp -a "$FILES/$x" "$TMP/"
  done
  (cd "$TMP/$(basename "$WEB")" && node tools/run-all-tests.mjs) || fail=1
  rm -rf "$TMP"
else
  echo "missing $WEB/tools/run-all-tests.mjs"; fail=1
fi

echo "== 3. Android ($AND) =="
if [ "${SKIP_ANDROID:-0}" = "1" ]; then
  echo "SKIPPED (SKIP_ANDROID=1)"
else
  # Uses ~/toolchains/env.sh when present (JDK 17 + Android SDK; see the Android README).
  [ -f "$HOME/toolchains/env.sh" ] && . "$HOME/toolchains/env.sh"
  if declare -f gr >/dev/null 2>&1; then G=gr; else G="$AND/gradlew"; fi
  (cd "$AND" && $G testDebugUnitTest lintDebug assembleDebug) || fail=1
fi

[ $fail -eq 0 ] && echo "ALL PLATFORMS PASS" || echo "SOMETHING FAILED — see above"
exit $fail
