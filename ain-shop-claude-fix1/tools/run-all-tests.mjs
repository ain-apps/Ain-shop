// Runs every test suite and prints each one's summary lines.
// Usage (from ain-shop-claude-fix1/):  node tools/run-all-tests.mjs [suite ...]
// Same suites as tools/run-all-tests.sh, plus test-build-number and test-build130.
import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const ALL = ['test-never-rules', 'test-phase2-search', 'test-phase3-core', 'test-phase3-golden', 'test-running-low',
  'test-screen-layout', 'test-build128-layout', 'test-build128-video2', 'test-recorded-lines', 'test-two-options',
  'test-render-phone', 'test-user-scenarios', 'test-build-number', 'test-build130', 'test-search-router', 'test-apply-five', 'test-whole-item', 'test-free-order', 'test-same-three', 'test-producttypes', 'test-labelsearch', 'test-memory-onemode', 'test-voice-set', 'test-noise-brand', 'test-mic-health', 'test-full-pipeline', 'test-allfix-136', 'test-learn-slowly', 'test-expanded-137', 'test-rules-138', 'test-shared-phrases-138', 'test-rules-139', 'test-rules-140', 'test-rules-140-round2', 'test-rules-141', 'test-rules-142', 'test-rules-143', 'test-rules-144', 'test-voice-replay', 'test-rules-145', 'test-rules-146', 'test-rules-147', 'test-rules-148', 'harness-509'];
const want = process.argv.slice(2);
const list = want.length ? ALL.filter((t) => want.some((w) => t.includes(w))) : ALL;
let bad = 0;
for (const t of list) {
  const f = join(root, 'tests', t + '.mjs');
  if (!existsSync(f)) { console.log(`== ${t}: (missing)`); continue; }
  const r = spawnSync(process.execPath, [f], { cwd: root, encoding: 'utf8', maxBuffer: 64 << 20 });
  const out = (r.stdout || '') + (r.stderr || '');
  const lines = out.trim().split('\n');
  const fails = lines.filter((l) => /^\s*(FAIL|not ok)\b/.test(l));
  console.log(`== ${t} (exit ${r.status})`);
  for (const l of fails.slice(0, 20)) console.log('   ' + l);
  for (const l of lines.slice(-3)) console.log('   ' + l);
  if (r.status !== 0) bad++;
}
console.log(`\n${list.length - bad}/${list.length} suites exited 0`);
process.exit(bad ? 1 : 0);
