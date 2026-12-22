// node --check on every file given (default: the build-130 changed JS). Usage: node tools/check-syntax.mjs [file ...]
import { spawnSync } from 'node:child_process';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const files = process.argv.slice(2).length ? process.argv.slice(2) : ['home.js', 'turntalk.js', 'buywalk.js', 'reviews.js', 'name.js', 'checkout.js', 'voicemode.js', 'sw.js', 'ai.js',
  'tests/test-build130.mjs', 'tests/test-build-number.mjs', 'tests/test-render-phone.mjs', 'tests/test-two-options.mjs', 'tests/test-user-scenarios.mjs',
  'tests/test-build128-layout.mjs', 'tests/test-build128-video2.mjs', 'tools/run-all-tests.mjs'];
let bad = 0;
for (const f of files) {
  const r = spawnSync(process.execPath, ['--check', join(root, f)], { encoding: 'utf8' });
  if (r.status !== 0) { bad++; console.log('BAD  ' + f + '\n' + r.stderr); } else console.log('ok   ' + f);
}
console.log(files.length - bad + '/' + files.length + ' pass node --check');
process.exit(bad ? 1 : 0);
