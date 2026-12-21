// AIN Shop — release check (Phase 3, Dec 21, 2026). Run before every release:
//   node tests/run-release-gate.mjs
// 1. node --check on every Phase 1-3 changed/new file.
// 2. Runs every suite and holds the line:
//      never-rules 51/51, Phase 2 79/79, harness 496/509 with the SAME 13
//      known failures (C18 C19 C20 C21 C27 C28 C61 C62 C63 C64 C71 C72 C78),
//      Phase 3 core all pass, golden 100/100.
// 3. Writes feature-gate.js: a Phase 3 feature is listed (shown in the app)
//    only when the older suites held AND every Phase 3 check + golden
//    request tagged with that feature passed. Anything else stays hidden.
// Exit code 0 only when everything held. Nothing is deployed or sent.
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '..');
const node = process.execPath;
const run = (args) => spawnSync(node, args, { cwd: ROOT, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });

const CHANGED = ['_worker.js', 'turnvoice.js', 'turntalk.js', 'pricespeech.js', 'conversation.js', 'beeps.js', 'app.js', 'buywalk.js', 'sharelist.js', 'i18n.js',
  'freshness.js', 'voiceprefs.js', 'voicelines.js', 'helpersend.js', 'siri.js', 'featuregate.js', 'feature-gate.js', 'costmodel.js',
  'tests/test-phase3-core.mjs', 'tests/test-phase3-golden.mjs', 'tests/run-release-gate.mjs'];
const KNOWN13 = ['C18', 'C19', 'C20', 'C21', 'C27', 'C28', 'C61', 'C62', 'C63', 'C64', 'C71', 'C72', 'C78'];
const report = { at: new Date().toISOString(), syntax: {}, suites: {}, held: true, problems: [] };
const problem = (s) => { report.held = false; report.problems.push(s); console.log('  PROBLEM: ' + s); };

console.log('1. node --check');
for (const f of CHANGED) {
  const r = run(['--check', f]);
  report.syntax[f] = r.status === 0;
  console.log('  ' + (r.status === 0 ? 'ok  ' : 'FAIL') + ' ' + f + (r.status === 0 ? '' : '  ' + (r.stderr || '').split('\n').slice(0, 3).join(' ')));
  if (r.status !== 0) problem('syntax error in ' + f);
}

function counts(out) { const m = /(\d+) passed, (\d+) failed/.exec(out || ''); return m ? { pass: +m[1], fail: +m[2] } : null; }
console.log('\n2. suites');
{
  const r = run(['tests/test-never-rules.mjs']); const c = counts(r.stdout);
  report.suites.never = c; console.log('  never-rules: ' + JSON.stringify(c));
  if (!c || c.pass !== 51 || c.fail !== 0) problem('never-rules must be 51/51, got ' + JSON.stringify(c));
}
{
  const r = run(['tests/test-phase2-search.mjs']); const c = counts(r.stdout);
  report.suites.phase2 = c; console.log('  phase 2: ' + JSON.stringify(c));
  if (!c || c.pass !== 79 || c.fail !== 0) problem('phase 2 must be 79/79, got ' + JSON.stringify(c));
}
{
  const r = run(['tests/harness-509.mjs']);
  let res = null; try { res = JSON.parse(fs.readFileSync(path.join(HERE, 'harness-509-results.json'), 'utf8')); } catch (e) {}
  const failed = res ? res.filter((x) => !x.pass).map((x) => x.id) : null;
  const passed = res ? res.length - failed.length : null;
  report.suites.harness = { total: res && res.length, passed, failed };
  console.log('  harness: ' + passed + '/' + (res && res.length) + ' failing ' + (failed || []).join(' '));
  if (r.status !== 0 && !res) problem('harness did not run: ' + (r.stderr || '').slice(0, 200));
  else if (!res || res.length !== 509 || passed !== 496 || failed.slice().sort().join() !== KNOWN13.slice().sort().join()) problem('harness must be 496/509 with the same 13, got ' + passed + ' failing ' + (failed || []).join(' '));
}
let core = null, golden = null;
{
  const r = run(['tests/test-phase3-core.mjs']);
  try { core = JSON.parse(fs.readFileSync(path.join(HERE, 'phase3-results.json'), 'utf8')); } catch (e) {}
  report.suites.phase3 = core && { pass: core.pass, total: core.total, byFeature: core.byFeature };
  console.log('  phase 3 core: ' + (core ? core.pass + '/' + core.total : 'did not run') + (r.status ? '  ' + (r.stderr || '').slice(0, 200) : ''));
  if (!core) problem('phase 3 core did not run');
  else if (core.results.some((x) => !x.pass && !x.feature)) problem('a Phase 3 trust check (not a gated feature) failed');
}
{
  const r = run(['tests/test-phase3-golden.mjs']);
  try { golden = JSON.parse(fs.readFileSync(path.join(HERE, 'golden-results.json'), 'utf8')); } catch (e) {}
  report.suites.golden = golden && { pass: golden.pass, total: golden.total, byFeature: golden.byFeature };
  console.log('  golden: ' + (golden ? golden.pass + '/' + golden.total : 'did not run') + (r.status && !golden ? '  ' + (r.stderr || '').slice(0, 200) : ''));
  if (!golden) problem('golden set did not run');
  else if (golden.results.some((x) => !x.pass && !x.feature)) problem('a golden request for an EXISTING feature failed (search / never-rules / commands)');
}

console.log('\n3. feature gate');
const FEATURES = ['voice_rate', 'price_only', 'haptics', 'helper_send', 'siri', 'recorded_lines'];
const passed = [];
for (const f of FEATURES) {
  const rows = [].concat(core ? core.results.filter((x) => x.feature === f) : [], golden ? golden.results.filter((x) => x.feature === f) : []);
  const ok = report.held && rows.length > 0 && rows.every((x) => x.pass);
  console.log('  ' + (ok ? 'SHOW' : 'hide') + ' ' + f + ' (' + rows.filter((x) => x.pass).length + '/' + rows.length + ' checks)');
  if (ok) passed.push(f);
}
const gate = { generated_at: report.at, passed, note: report.held ? 'all older suites held' : 'older suites did NOT hold — nothing new is shown' };
fs.writeFileSync(path.join(ROOT, 'feature-gate.js'),
  '// WRITTEN BY tests/run-release-gate.mjs — do not edit by hand.\n// Lists the Phase 3 features whose tests all passed in the last release check.\n// Empty = no release check has passed yet, so every new Phase 3 feature stays hidden.\nwindow.AIN_FEATURE_GATE = ' + JSON.stringify(gate) + ';\n');
report.gate = gate;
fs.writeFileSync(path.join(HERE, 'release-gate-report.json'), JSON.stringify(report, null, 2));
console.log('\nRelease check: ' + (report.held ? 'HELD' : 'DID NOT HOLD — ' + report.problems.length + ' problem(s)') + '. Shown: ' + (passed.join(', ') || 'nothing new') + '.');
console.log('Note: "recorded_lines" also needs real recordings + a wrapper build that sets AIN_NATIVE_CAPS.clips before anyone hears them.');
process.exitCode = report.held ? 0 : 1;
