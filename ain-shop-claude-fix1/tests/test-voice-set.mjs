// Dec 24, 2026: the spoken test set as a regression guard (typed / simulated hearings).
// The scorer itself (tools/score-hearing.mjs) never fails; this test fails only when a line
// that passed on Dec 24 stops passing. Known gaps are listed, not hidden.
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const KNOWN_GAPS = { B04: '"sketchers" is in the word lists as a known word, so it is never turned into the brand Skechers (needs a brand alias or his own word list)' };
const r = spawnSync(process.execPath, [path.join(ROOT, 'tools/score-hearing.mjs'), '--json'], { encoding: 'utf8' });
const s = JSON.parse(r.stdout);
let fails = 0;
const ok = (c, m) => { console.log((c ? 'ok   ' : 'FAIL ') + m); if (!c) fails++; };
ok(s.phrases >= 40 && s.phrases <= 60, `40-60 phrases in the set (${s.phrases})`);
for (const f of s.failures) ok(!!KNOWN_GAPS[f.id], `${f.id} ${KNOWN_GAPS[f.id] ? 'known gap: ' + KNOWN_GAPS[f.id] : `regressed: heard "${f.heard}" -> "${f.got}", want "${f.want}"`}`);
ok(s.passed >= 49, `at least 49 lines pass (${s.passed}/${s.scored}; ${s.needs_audio} need real audio)`);
console.log(`\nvoice set: ${s.passed}/${s.scored} pass, word accuracy ${s.word_accuracy}; ${fails ? fails + ' FAILED' : 'all checks ok'}`);
process.exit(fails ? 1 : 0);
