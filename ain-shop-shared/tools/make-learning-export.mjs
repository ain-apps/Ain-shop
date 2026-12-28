// AIN Shop — portable LEARNING export (test 137 round 2, Nati Dec 27 2026: "copyable learning").
// Writes ain-shop-shared/learning/ain-learning.json (the formats + rules + numbers, read FROM the web
// code so it can never drift) and learning/synthetic-pairs.json (TEST DATA ONLY, never applied).
// Another AIN app copies the learning/ folder and follows README.md.
//   node ain-shop-shared/tools/make-learning-export.mjs          write
//   node ain-shop-shared/tools/make-learning-export.mjs --check  exit 1 if the files are stale
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const SHARED = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const WEB = path.resolve(SHARED, '..', 'ain-shop-claude-fix1');
const OUT = path.join(SHARED, 'learning');
const rd = (f) => fs.readFileSync(path.join(WEB, f), 'utf8');
const num = (src, name) => { const m = src.match(new RegExp('\\b' + name + '\\s*[=:]\\s*([0-9.]+)')); if (!m) throw new Error('constant not found: ' + name); return Number(m[1]); };

export async function build() {
  const hl = rd('hearlearn.js'), pm = rd('profilememory.js'), hr = rd('hearing.js'), hf = rd('hearingfixes.js');
  const near = JSON.parse(hr.match(/var NEAR = (\[[^\]]*\])/)[1].replace(/'/g, '"'));
  const defaults = JSON.parse(hl.match(/var DEFAULTS = (\{[^}]*\})/)[1].replace(/(\w+):/g, '"$1":'));
  const doc = {
    format: 'ain-learning@1',
    made_from: 'AIN Shop test 137 (web hearlearn.js, profilememory.js, hearing.js, hearingfixes.js; Android rules/HearLearn.kt, Hearing.kt)',
    privacy: 'Text pairs only. Never audio, names, emails, addresses, orders or a device id (a random number, hashed on the server). Personal list stays on the phone, only while memory is on (AIN Shop test 138 round 2: memory is ON unless the person turns it off; an explicit off always wins).',
    switches: { storage_key: 'bain:learn:<name> = on | off', defaults },
    personal_fixes: {
      what: 'His own word list: heard words -> what he meant. Filled by "no, I said X", "remember X means Y" and silent learning.',
      needs: 'memory on (default ON since test 138 round 2; an explicit "memory off" = nothing is saved or applied)',
      max: num(pm, 'MAX_WORDS'),
      item: { heard: 'string, 1-3 plain words, lower case', meant: 'string, 1-3 plain words', at: 'ms since 1970', how: 'told | said | silent' },
      rule: 'Applied first, longest heard phrase first, whole words only. Personal always wins over a shared fix touching any of its heard words. A silent word never pushes out a told/said one.',
      example: [{ heard: 'edleman', meant: 'edelman', at: 1766800000000, how: 'silent' }],
    },
    silent_learning: {
      what: 'When the assistant searched different words than the transcriber wrote, an UNKNOWN heard word (or two in a row) that SOUNDS like a searched word is a candidate.',
      activate_after_sightings: num(hl, 'ACTIVATE'),
      same_turn_ms: num(hl, 'SAME_TURN_MS'),
      candidates_kept: num(hl, 'CAND_MAX'),
      never: ['a word the app already knows (real words are never overridden)', 'a tie between two meanings', 'a name', 'anything while memory is off', 'synthetic pairs'],
    },
    sound_rule: {
      what: 'General sound-alike rule (hearing.js soundFix): only UNKNOWN words, only ONE best match that beats the next by MARGIN, distance on spell() (th written "0").',
      margin: num(hr, 'MARGIN'),
      near_families: near,
      costs: { same_family_sub: 1, other_sub: 2, swap_two_letters: 1, add_drop_vowel_h_w_y_double_final_s: 1, add_drop_other_consonant: 1.5 },
      allowed_by_length: '<=4: 0, <=7: 1, <=11: 2, else 3 (item words one step stricter)',
    },
    shared_fixes: {
      what: 'Fixes for everyone. OFF until the person says yes ("Help AIN Shop understand accents"); separate from memory. Server switch HEARING_SHARE=1 (live + test since test 138 round 2) and its OWN dedicated database (HEARING_DB; a database with any other table is refused); without it, memory only and said as persistent:false. Extra fields (audio, name, …) refuse the whole post.',
      send: { url: 'POST /api/hearing-fixes', body: { dev: 'random id', pairs: [{ heard: 'str', meant: 'str', ok: 'bool (did that search work)', lang: 'en|he|...' }] }, daily_max_per_phone: num(hf, 'DAILY_MAX'), max_len: num(hf, 'MAX_LEN') },
      review: { min_different_phones: num(hf, 'MIN_USERS'), min_ok_rate: num(hf, 'OK_RATE'), then: 'owner list -> owner presses Yes -> approved' },
      served: { url: 'GET /api/hearing-fixes.json', body: { v: 1, fixes: [{ id: 'heard>meant', heard: 'str', meant: 'str', clear: 'bool (owner says safe even if heard words are real words)' }] }, max: num(hf, 'SERVE_MAX'), refresh_ms: num(hl, 'REFRESH_MS') },
      use_rule: 'A shared fix whose heard words are all real known words is never used unless clear: true. Each fix has an off switch.',
    },
    synthetic_pairs: { file: 'synthetic-pairs.json', synthetic: true, never_apply: true, not_accent_training: true, data_kind: "word/grammar TEXT test data (spelling and word-order rewrites of the app's own words) — NOT accent or voice training: no audio, no voices, no real speakers", use: 'Test set only: measure a sound rule (fixed / wrong / real-word false positives). Never load into a word list, a shared fix or a search.' },
  };
  const { loadHearing, makePairs, evaluate, useParser } = await import(path.join(WEB, 'tools', 'synth-accent.mjs'));
  await useParser(WEB);
  const L = loadHearing(WEB), pairs = makePairs(L.WI, L.V, L.ALIAS), r = evaluate(L.H, pairs);
  const syn = { format: 'ain-learning/synthetic-pairs@1', synthetic: true, never_apply: true, not_accent_training: true, data_kind: "word/grammar TEXT test data (spelling and word-order rewrites of the app's own words) — NOT accent or voice training: no audio, no voices, no real speakers", made_by: 'tools/synth-accent.mjs (text only, $0, no audio)', note: 'WORD/GRAMMAR TEST DATA ONLY (not accent training). [heard, meant, pattern, kind]. Never apply.', measured: { pairs: r.total.n, fixed: r.total.fixed, wrong: r.total.wrong }, pairs: pairs.map((p) => [p.heard, p.meant, p.pattern, p.kind]) };
  return { 'ain-learning.json': JSON.stringify(doc, null, 1) + '\n', 'synthetic-pairs.json': JSON.stringify(syn) + '\n' };
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  const files = await build(); let stale = 0;
  fs.mkdirSync(OUT, { recursive: true });
  for (const [f, s] of Object.entries(files)) {
    const p = path.join(OUT, f), cur = fs.existsSync(p) ? fs.readFileSync(p, 'utf8') : '';
    if (process.argv.includes('--check')) { if (cur !== s) { stale++; console.log('STALE learning/' + f); } }
    else { fs.writeFileSync(p, s); console.log('wrote learning/' + f + ' (' + s.length + ' bytes)'); }
  }
  if (process.argv.includes('--check')) { console.log(stale ? 'LEARNING EXPORT STALE' : 'LEARNING EXPORT OK'); process.exit(stale ? 1 : 0); }
}
