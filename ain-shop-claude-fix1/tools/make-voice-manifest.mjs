#!/usr/bin/env node
// AIN Shop — recorded fixed lines: build voice/manifest.json from the
// recordings actually present (Dec 21, 2026). Costs nothing, calls nothing.
//
//   node tools/make-voice-manifest.mjs              scan voice/<lang>/<id>-<take>.m4a, write voice/manifest.json
//   node tools/make-voice-manifest.mjs --check      scan + report only, write nothing
//   node tools/make-voice-manifest.mjs --script     print the voice-actor script (en, then he)
//   node tools/make-voice-manifest.mjs --script he  print one language only
//   node tools/make-voice-manifest.mjs --stats      lines / clips / characters / estimated minutes + size
//   --root <dir>   folder that holds voicelines.js and voice/ (default: this repo)
//
// Manifest shape (what voicelines.js clipFor reads):
//   { "base": "/voice/", "en": { "still_checking": 3, ... }, "he": { ... } }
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
  const voiceDir = path.join(root, 'voice');
  const manifest = { base: opts.base || '/voice/' };
  const report = { unknown: [], gaps: [], extra: [], empty: [], counted: 0 };
  const langs = fs.existsSync(voiceDir) ? fs.readdirSync(voiceDir).filter((d) => /^[a-z]{2}$/.test(d) && fs.statSync(path.join(voiceDir, d)).isDirectory()).sort() : [];
  for (const l of langs) {
    const takes = {};
    for (const f of fs.readdirSync(path.join(voiceDir, l)).sort()) {
      const m = FILE_RE.exec(f); if (!m) continue;
      const e = byId.get(m[1]);
      if (!e || !e[l]) { report.unknown.push(l + '/' + f); continue; }
      if (fs.statSync(path.join(voiceDir, l, f)).size === 0) { report.empty.push(l + '/' + f); continue; }
      (takes[m[1]] ||= new Set()).add(Number(m[2]));
    }
    const out = {};
    for (const id of Object.keys(takes).sort()) {
      const want = byId.get(id).takes || 1;
      let n = 0; while (takes[id].has(n + 1)) n++;
      if ([...takes[id]].some((t) => t > n)) report.gaps.push(l + '/' + id + ' (have ' + [...takes[id]].sort((a, b) => a - b).join(',') + ', using 1..' + n + ')');
      if (n > want) report.extra.push(l + '/' + id + ' (' + n + ' takes, catalog asks ' + want + ')');
      if (n > 0) { out[id] = n; report.counted += n; }
    }
    if (Object.keys(out).length) manifest[l] = out;
  }
  return { manifest, report };
}

export function stats(VL) {
  const res = {};
  for (const l of ['en', 'he']) {
    let lines = 0, clips = 0, chars = 0, sec = 0;
    for (const e of VL.CATALOG) {
      if (!e[l]) continue;
      const n = e.takes || 1; lines++; clips += n; chars += e[l].length * n;
      sec += n * (e[l].length / CHARS_PER_SEC + PAD_SEC);
    }
    res[l] = { lines, clips, chars, minutes: Math.round(sec / 6) / 10, bytes: Math.round(sec * BYTES_PER_SEC) };
  }
  return res;
}

function main(argv) {
  const ri = argv.indexOf('--root');
  const root = ri >= 0 ? path.resolve(argv[ri + 1]) : DEFAULT_ROOT;
  const VL = loadCatalog(root);
  if (argv.includes('--script')) {
    const si = argv.indexOf('--script'), only = /^[a-z]{2}$/.test(argv[si + 1] || '') ? argv[si + 1] : null;
    for (const l of only ? [only] : ['en', 'he']) {
      console.log('--- ' + l + ' — save each as voice/' + l + '/<file>.m4a ---');
      for (const row of VL.script(l)) { const [id, text] = row.split('\t'); console.log(id + '.m4a\t' + text); }
    }
    return 0;
  }
  if (argv.includes('--stats')) {
    const s = stats(VL);
    for (const l of Object.keys(s)) console.log(l + ': ' + s[l].lines + ' lines, ' + s[l].clips + ' clips, ' + s[l].chars + ' chars, ~' + s[l].minutes + ' min, ~' + Math.round(s[l].bytes / 1024) + ' KB (AAC mono 64 kbit/s)');
    return 0;
  }
  const { manifest, report } = buildManifest(root);
  const langs = Object.keys(manifest).filter((k) => k !== 'base');
  console.log('recorded clips counted: ' + report.counted + (langs.length ? ' (' + langs.map((l) => l + ': ' + Object.keys(manifest[l]).length + ' lines').join(', ') + ')' : ' — no recordings yet, every line stays the phone voice'));
  for (const k of ['unknown', 'gaps', 'extra', 'empty']) if (report[k].length) console.log(k + ': ' + report[k].join('; '));
  if (argv.includes('--check')) return 0;
  const out = path.join(root, 'voice', 'manifest.json');
  fs.mkdirSync(path.dirname(out), { recursive: true });
  fs.writeFileSync(out, JSON.stringify(manifest, null, 2) + '\n');
  console.log('wrote ' + path.relative(process.cwd(), out));
  return 0;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) process.exit(main(process.argv.slice(2)));
