#!/usr/bin/env node
// AIN Shop — recorded fixed lines: build voice/manifest.json from the
// recordings actually present (Dec 21, 2026). Costs nothing, calls nothing.
//
//   node tools/make-voice-manifest.mjs              scan voice/<set>/<id>-<take>.m4a, write voice/manifest.json
//                                                   (set = en-US | en-GB | en-AU | he — test 140 round 2)
//   node tools/make-voice-manifest.mjs --check      scan + report only, write nothing
//   node tools/make-voice-manifest.mjs --script     print the script for every set
//   node tools/make-voice-manifest.mjs --script en-GB   one set only (en = en-US)
//   node tools/make-voice-manifest.mjs --stats      lines / clips / characters / estimated minutes + size
//   --root <dir>   folder that holds voicelines.js and voice/ (default: this repo)
//
// Manifest shape (what voicelines.js clipFor reads):
//   { "base": "/voice/", "voice": "marin", "sets": { "en-US": { "still_checking": 3, ... }, "en-GB": {...}, "en-AU": {...}, "he": {...} } }
// A line counts as recorded only with takes 1..n all present (clipFor
// rotates 1..n); a gap stops the count at the gap and is reported.
// Files whose id is not in the catalog are reported and ignored, so a
// stale recording of a changed sentence can never play.
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
export const DEFAULT_ROOT = path.resolve(HERE, '..');
const FILE_RE = /^([a-z0-9_]+)-(\d+)\.m4a$/;
// Estimates for planning only: ~14 spoken characters a second, plus
// 0.3 s silence head + tail per clip; AAC mono 64 kbit/s = 8 KB a second.
const CHARS_PER_SEC = 14, PAD_SEC = 0.6, BYTES_PER_SEC = 8000;

export function loadCatalog(root = DEFAULT_ROOT) {
  const code = fs.readFileSync(path.join(root, 'voicelines.js'), 'utf8');
  const ctx = {}; vm.createContext(ctx); vm.runInContext(code, ctx, { filename: 'voicelines.js' });
  if (!ctx.BAIN_VOICELINES) throw new Error('voicelines.js did not define BAIN_VOICELINES');
  return ctx.BAIN_VOICELINES;
}

export function buildManifest(root = DEFAULT_ROOT, opts = {}) {
  const VL = opts.catalog || loadCatalog(root);
  const byId = new Map(VL.CATALOG.map((e) => [e.id, e]));
  const SETS = VL.SETS || ['en-US', 'en-GB', 'en-AU', 'he'];
  const SET_LANG = VL.SET_LANG || { 'en-US': 'en', 'en-GB': 'en', 'en-AU': 'en', he: 'he' };
  const voiceDir = path.join(root, 'voice');
  // test 140 round 2: one folder per recorded set (voice/en-US, voice/en-GB, voice/en-AU, voice/he)
  const manifest = { base: opts.base || '/voice/', voice: 'marin', sets: {} };
  const report = { unknown: [], gaps: [], extra: [], empty: [], strayDirs: [], counted: 0, perSet: {} };
  const dirs = fs.existsSync(voiceDir) ? fs.readdirSync(voiceDir).filter((d) => fs.statSync(path.join(voiceDir, d)).isDirectory()).sort() : [];
  for (const d of dirs) if (!SETS.includes(d)) report.strayDirs.push(d);   // e.g. an old voice/en/ — never published as a set
  for (const set of SETS) {
    if (!dirs.includes(set)) continue;
    const l = SET_LANG[set];
    const takes = {};
    for (const f of fs.readdirSync(path.join(voiceDir, set)).sort()) {
      const m = FILE_RE.exec(f); if (!m) continue;
      const e = byId.get(m[1]);
      if (!e || !e[l]) { report.unknown.push(set + '/' + f); continue; }
      if (fs.statSync(path.join(voiceDir, set, f)).size === 0) { report.empty.push(set + '/' + f); continue; }
      (takes[m[1]] ||= new Set()).add(Number(m[2]));
    }
    const out = {};
    for (const id of Object.keys(takes).sort()) {
      const want = byId.get(id).takes || 1;
      let n = 0; while (takes[id].has(n + 1)) n++;
      if ([...takes[id]].some((t) => t > n)) report.gaps.push(set + '/' + id + ' (have ' + [...takes[id]].sort((a, b) => a - b).join(',') + ', using 1..' + n + ')');
      if (n > want) report.extra.push(set + '/' + id + ' (' + n + ' takes, catalog asks ' + want + ')');
      if (n > 0) { out[id] = n; report.counted += n; }
    }
    if (Object.keys(out).length) { manifest.sets[set] = out; report.perSet[set] = Object.keys(out).length; }
  }
  return { manifest, report };
}

// Per-set check: which catalog lines of each set have NO recording (the phone voice says them).
export function missingBySet(VL, manifest) {
  const SETS = VL.SETS || ['en-US', 'en-GB', 'en-AU', 'he'];
  const SET_LANG = VL.SET_LANG || { 'en-US': 'en', 'en-GB': 'en', 'en-AU': 'en', he: 'he' };
  const res = {};
  for (const set of SETS) {
    const have = (manifest && manifest.sets && manifest.sets[set]) || {};
    res[set] = VL.CATALOG.filter((e) => e[SET_LANG[set]] && !(Number(have[e.id]) >= (e.takes || 1))).map((e) => e.id);
  }
  return res;
}

export function stats(VL) {
  const res = {};
  const SETS = VL.SETS || ['en-US', 'en-GB', 'en-AU', 'he'];
  const SET_LANG = VL.SET_LANG || { 'en-US': 'en', 'en-GB': 'en', 'en-AU': 'en', he: 'he' };
  for (const set of SETS) {
    const l = SET_LANG[set];
    let lines = 0, clips = 0, chars = 0, sec = 0;
    for (const e of VL.CATALOG) {
      if (!e[l]) continue;
      const n = e.takes || 1; lines++; clips += n; chars += e[l].length * n;
      sec += n * (e[l].length / CHARS_PER_SEC + PAD_SEC);
    }
    res[set] = { lines, clips, chars, minutes: Math.round(sec / 6) / 10, bytes: Math.round(sec * BYTES_PER_SEC) };
  }
  return res;
}

function main(argv) {
  const ri = argv.indexOf('--root');
  const root = ri >= 0 ? path.resolve(argv[ri + 1]) : DEFAULT_ROOT;
  const VL = loadCatalog(root);
  if (argv.includes('--script')) {
    const si = argv.indexOf('--script'), arg = argv[si + 1] || '';
    const sets = VL.SETS || ['en-US', 'en-GB', 'en-AU', 'he'];
    const only = sets.includes(arg) ? [arg] : arg === 'en' ? ['en-US'] : arg === 'he' ? ['he'] : sets;
    for (const set of only) {
      console.log('--- ' + set + ' — save each as voice/' + set + '/<file>.m4a ---');
      for (const row of VL.script(set)) { const [id, text] = row.split('\t'); console.log(id + '.m4a\t' + text); }
    }
    return 0;
  }
  if (argv.includes('--stats')) {
    const s = stats(VL);
    for (const l of Object.keys(s)) console.log(l + ': ' + s[l].lines + ' lines, ' + s[l].clips + ' clips, ' + s[l].chars + ' chars, ~' + s[l].minutes + ' min, ~' + Math.round(s[l].bytes / 1024) + ' KB (AAC mono 64 kbit/s)');
    return 0;
  }
  const { manifest, report } = buildManifest(root);
  const sets = Object.keys(manifest.sets);
  console.log('recorded clips counted: ' + report.counted + (sets.length ? ' (' + sets.map((l) => l + ': ' + Object.keys(manifest.sets[l]).length + ' lines').join(', ') + ')' : ' — no recordings yet, every line stays the phone voice'));
  for (const k of ['unknown', 'gaps', 'extra', 'empty', 'strayDirs']) if (report[k].length) console.log(k + ': ' + report[k].join('; '));
  const miss = missingBySet(VL, manifest);
  for (const set of Object.keys(miss)) console.log('missing in ' + set + ': ' + miss[set].length + (miss[set].length && miss[set].length <= 12 ? ' (' + miss[set].join(', ') + ')' : ''));
  if (argv.includes('--check')) return 0;
  const out = path.join(root, 'voice', 'manifest.json');
  fs.mkdirSync(path.dirname(out), { recursive: true });
  fs.writeFileSync(out, JSON.stringify(manifest, null, 2) + '\n');
  console.log('wrote ' + path.relative(process.cwd(), out));
  return 0;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) process.exit(main(process.argv.slice(2)));
