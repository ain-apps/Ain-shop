// Dec 24, 2026: the spoken test set as a regression guard (typed / simulated hearings).
// The scorer itself (tools/score-hearing.mjs) never fails; this test fails only when a line
// that passed on Dec 24 stops passing. Known gaps are listed, not hidden.
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
// Dec 24 v3: brand words are ONE general rule (hearing.js soundFix), no alias table. B04 (sketchers) and B18
// ("levi", a name, stays — the old gap) both pass; B19-B30 are brands NOT in the alias examples + must-not-change lines.
const KNOWN_GAPS = {};
const r = spawnSync(process.execPath, [path.join(ROOT, 'tools/score-hearing.mjs'), '--json'], { encoding: 'utf8' });
const s = JSON.parse(r.stdout);
let fails = 0;
const ok = (c, m) => { console.log((c ? 'ok   ' : 'FAIL ') + m); if (!c) fails++; };
ok(s.phrases >= 70 && s.phrases <= 100, `70-100 phrases in the set (${s.phrases})`);
ok(!s.failures.some((f) => f.id === 'B04'), 'B04 sketchers -> skechers passes (general rule)');
ok(!s.failures.some((f) => f.id === 'B18'), 'B18 "levi" (a name) stays — the old gap is closed by the general short-word guard');
ok(['B19', 'B20', 'B21', 'B22', 'B23', 'B24', 'B25', 'B26', 'B27', 'B28', 'B29', 'B30'].every((id) => !s.failures.some((f) => f.id === id)), 'B19-B30 general rule: brands not in the alias examples fixed, real words kept');
for (const k of ['noise', 'noise-sim']) ok(s.by_category[k] && s.by_category[k].pass === s.by_category[k].total, `${k}: ${s.by_category[k] ? s.by_category[k].pass + '/' + s.by_category[k].total : 'missing'}`);
for (const f of s.failures) ok(!!KNOWN_GAPS[f.id], `${f.id} ${KNOWN_GAPS[f.id] ? 'known gap: ' + KNOWN_GAPS[f.id] : `regressed: heard "${f.heard}" -> "${f.got}", want "${f.want}"`}`);
ok(s.passed >= 88, `at least 88 lines pass (${s.passed}/${s.scored}; ${s.needs_audio} need real audio)`);
console.log(`\nvoice set: ${s.passed}/${s.scored} pass, word accuracy ${s.word_accuracy}; ${fails ? fails + ' FAILED' : 'all checks ok'}`);
process.exit(fails ? 1 : 0);
