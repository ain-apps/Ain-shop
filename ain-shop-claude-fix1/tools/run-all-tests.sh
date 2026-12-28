#!/bin/sh
# Runs every test suite in this folder and prints the last lines of each.
# Usage (from ain-shop-claude-fix1/):  sh tools/run-all-tests.sh
cd "$(dirname "$0")/.." || exit 1
for t in test-never-rules test-phase2-search test-phase3-core test-phase3-golden test-running-low test-screen-layout test-build128-layout test-build128-video2 test-recorded-lines test-two-options test-render-phone test-user-scenarios test-build-number test-build130 test-search-router test-apply-five test-whole-item test-free-order test-same-three test-producttypes test-labelsearch test-memory-onemode test-voice-set test-noise-brand test-mic-health test-full-pipeline test-allfix-136 test-learn-slowly test-expanded-137; do
  if [ -f "tests/$t.mjs" ]; then
    echo "== $t"
    node "tests/$t.mjs" 2>&1 | tail -4
  fi
done
echo "== harness-509"
node tests/harness-509.mjs 2>&1 | tail -6
