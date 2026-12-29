#!/usr/bin/env node
// AIN Shop test 140 (Build 2, round 2): make the catalogued recorded lines in the
// FOUR sets (en-US American, en-GB British, en-AU Australian, he Hebrew) through
// the TEST worker's owner-only /api/test/voice-line (voicegen.js — DELETED in test 141; only --dry-run planning still works), convert them,
// and write voice/manifest.json. The OpenAI key never leaves the worker.
//
//   AIN_TTS_GEN_TOKEN_FILE=<path> (or AIN_SETUP_TOKEN=...) node tools/gen-voice-clips.mjs --base=https://test-ain-shop.natimedwed.workers.dev [--dry-run] [--set=en-GB,he] [--only=id,id] [--cap-cents=100]
//
// PRICING ASSUMPTION (gpt-4o-mini-tts, OpenAI price list as known Dec 2026 — check the
// OpenAI usage page for the real bill): text in $0.60 / 1M tokens, audio out $12 / 1M
// tokens, which OpenAI itself rounds to ~1.5 cents per minute of speech. Estimate per
// clip = minutes x 1.5 cents + (sentence + accent instructions) / 4 chars-per-token x
// $0.60/1M. Minutes are estimated at ~14 spoken characters a second.
//
// Rules:
//   - --dry-run: prints every clip + characters + the cost estimate, calls nothing.
//   - Refuses any host that is not the TEST alias (hostname must start "test-").
//   - The token is read from the AIN_TTS_GEN_TOKEN_FILE file, else AIN_SETUP_TOKEN; it is never printed or saved.
//   - HARD CAP (Nati, Dec 28 round 2: $1.00 TOTAL for all four sets): it refuses to start
//     if the whole plan x1.5 is over the cap, and stops BEFORE any clip whose worst-case
//     estimate would take the running total over --cap-cents (default 100, the most allowed;
//     a lower number is allowed, a higher one is clamped to 100).
//     Estimate = 1.5 cents a minute of audio (+ text tokens), x1.5 safety margin
//     for the clip not yet made. Actual per-clip estimates come back from the
//     server (x-tts-cents-est, from the real audio length).
//   - A clip already on disk is skipped (no second spend); a cached clip costs 0.
//   - Format: ffmpeg -> AAC in .m4a, mono, 48 kHz, 64 kbit/s, loudness -16 LUFS
//     (loudnorm, peaks -1 dBTP). Without ffmpeg it stops before spending.
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { loadCatalog, buildManifest, missingBySet, DEFAULT_ROOT } from './make-voice-manifest.mjs';

const args = Object.fromEntries(process.argv.slice(2).map((a) => { const m = a.match(/^--([^=]+)=?(.*)$/); return m ? [m[1], m[2] === '' ? true : m[2]] : [a, true]; }));
const root = args.root ? path.resolve(args.root) : DEFAULT_ROOT;
export const MAX_CAP_CENTS = 100;   // Nati, Dec 28 round 2: $1.00 total
const CAP = Math.min(MAX_CAP_CENTS, Number(args['cap-cents'] || MAX_CAP_CENTS));
const CPM = 1.5, CPS = 14;   // cents per minute; ~14 spoken characters a second
const INSTR_CHARS = 420;     // the longest accent instructions text (voicegen.js SET_INSTRUCTIONS), billed as text in
export const estCents = (chars) => Math.round(((chars / CPS) / 60 * CPM + ((chars + INSTR_CHARS) / 4) * 0.00006) * 10000) / 10000;

export const SETS = ['en-US', 'en-GB', 'en-AU', 'he'];
export function plan(VL, o = {}) {
  const out = [];
  const SET_LANG = VL.SET_LANG || { 'en-US': 'en', 'en-GB': 'en', 'en-AU': 'en', he: 'he' };
  for (const set of SETS) {
    if (o.sets && !o.sets.includes(set)) continue;
    const l = SET_LANG[set];
    for (const e of VL.CATALOG) {
      if (!e[l] || (o.only && !o.only.includes(e.id))) continue;
      for (let t = 1; t <= (e.takes || 1); t++) out.push({ set, lang: l, id: e.id, take: t, text: e[l], chars: e[l].length, est: estCents(e[l].length), file: path.join('voice', set, e.id + '-' + t + '.m4a') });
    }
  }
  return out;
}

// Round 3 (Dec 28): the token comes from the FILE named by AIN_TTS_GEN_TOKEN_FILE
// (whitespace stripped) when that is set, else from AIN_SETUP_TOKEN. Never printed.
export function readToken(envv) {
  const f = envv.AIN_TTS_GEN_TOKEN_FILE || '';
  if (f) {
    let v = '';
    try { v = fs.readFileSync(f, 'utf8').trim(); } catch (e) { return { error: 'AIN_TTS_GEN_TOKEN_FILE is set but the file cannot be read' }; }
    if (!v) return { error: 'AIN_TTS_GEN_TOKEN_FILE is empty' };
    return { token: v, from: 'file' };
  }
  const v = envv.AIN_SETUP_TOKEN || '';
  if (!v) return { error: 'set AIN_TTS_GEN_TOKEN_FILE (generator token file) or AIN_SETUP_TOKEN in the environment' };
  return { token: v, from: 'env' };
}

async function main() {
  const VL = loadCatalog(root);
  const sets = args.set ? String(args.set).split(',').filter((x) => SETS.includes(x)) : (args.lang === 'en' ? ['en-US'] : args.lang === 'he' ? ['he'] : null);
  const P = plan(VL, { sets, only: args.only ? String(args.only).split(',') : null });
  const by = (set) => P.filter((x) => x.set === set);
  const sum = (a, k) => Math.round(a.reduce((s, x) => s + x[k], 0) * 10000) / 10000;
  console.log(`plan: ${P.length} clips (${SETS.map((x) => x + ' ' + by(x).length).join(', ')}), ${sum(P, 'chars')} characters, estimate ${sum(P, 'est')} cents, worst case x1.5 = ${Math.round(sum(P, 'est') * 150) / 100} cents (cap ${CAP} cents), model gpt-4o-mini-tts, voice marin (accent by instructions)`);
  if (args['dry-run']) { for (const x of P) console.log(`${x.file}\t${x.chars} ch\t~${x.est}c\t${x.text}`); console.log('DRY_RUN_OK'); return 0; }
  if (sum(P, 'est') * 1.5 > CAP) { console.log('STOP: the estimate with margin is over the cap; nothing spent'); return 2; }
  const base = String(args.base || '');
  let host = ''; try { host = new URL(base).hostname; } catch (e) {}
  if (!/^test-/.test(host)) { console.log('STOP: --base must be the TEST alias (https://test-...); nothing spent'); return 2; }
  const t = readToken(process.env);
  if (t.error) { console.log('STOP: ' + t.error + '; nothing spent'); return 2; }
  const tok = t.token;
  if (spawnSync('ffmpeg', ['-version']).status !== 0) { console.log('STOP: ffmpeg is missing; nothing spent'); return 2; }
  const log = { at: new Date().toISOString(), base: host, clips: [], spent_est_cents: 0, stopped: null };
  const tmp = fs.mkdtempSync(path.join(process.env.TMPDIR || '/tmp', 'ainvoice-'));
  for (const x of P) {
    const dest = path.join(root, x.file);
    if (fs.existsSync(dest) && fs.statSync(dest).size > 0) { log.clips.push({ file: x.file, skipped: 'exists' }); continue; }
    if (log.spent_est_cents + x.est * 1.5 > CAP) { log.stopped = 'cap: next clip could pass ' + CAP + ' cents'; console.log('STOP at ' + x.file + ': ' + log.stopped); break; }
    const r = await fetch(base.replace(/\/$/, '') + '/api/test/voice-line', { method: 'POST', headers: { 'content-type': 'application/json', 'x-setup-token': tok }, body: JSON.stringify({ set: x.set, id: x.id, take: x.take }) });
    if (!r.ok) { let j = null; try { j = await r.json(); } catch (e) {} log.stopped = 'server ' + r.status + ' ' + JSON.stringify(j); console.log('STOP at ' + x.file + ': ' + log.stopped); break; }
    const cents = Number(r.headers.get('x-tts-cents-est') || x.est);
    log.spent_est_cents = Math.round((log.spent_est_cents + cents) * 10000) / 10000;
    const wav = path.join(tmp, x.set + '-' + x.id + '-' + x.take + '.wav');
    fs.writeFileSync(wav, Buffer.from(await r.arrayBuffer()));
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    const ff = spawnSync('ffmpeg', ['-y', '-loglevel', 'error', '-i', wav, '-af', 'adelay=300,apad=pad_dur=0.3,loudnorm=I=-16:TP=-1:LRA=11', '-ac', '1', '-ar', '48000', '-c:a', 'aac', '-b:a', '64k', dest]);
    if (ff.status !== 0) { log.stopped = 'ffmpeg failed on ' + x.file; console.log('STOP: ' + log.stopped); break; }
    log.clips.push({ file: x.file, chars: x.chars, seconds: Number(r.headers.get('x-tts-seconds') || 0), cents_est: cents, cached: r.headers.get('x-tts-cached') === '1', bytes: fs.statSync(dest).size });
    console.log(`ok ${x.file} ${cents}c (total ${log.spent_est_cents}c)`);
  }
  fs.rmSync(tmp, { recursive: true, force: true });
  const { manifest, report } = buildManifest(root);
  fs.writeFileSync(path.join(root, 'voice', 'manifest.json'), JSON.stringify(manifest, null, 2) + '\n');
  fs.writeFileSync(path.join(root, 'voice', 'generation-log.json'), JSON.stringify(log, null, 2) + '\n');
  const miss = missingBySet(VL, manifest);
  log.missing = miss;
  fs.writeFileSync(path.join(root, 'voice', 'generation-log.json'), JSON.stringify(log, null, 2) + '\n');
  console.log(`manifest: ${report.counted} clips counted (${Object.keys(manifest.sets).map((k) => k + ' ' + Object.keys(manifest.sets[k]).length + ' lines').join(', ') || 'none'}); missing per set: ${SETS.map((k) => k + ' ' + miss[k].length).join(', ')}; spent (estimate) ${log.spent_est_cents} cents${log.stopped ? '; STOPPED: ' + log.stopped : ''}. Check the OpenAI usage page for the real bill.`);
  return log.stopped ? 1 : 0;
}
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main().then((c) => process.exit(c));
