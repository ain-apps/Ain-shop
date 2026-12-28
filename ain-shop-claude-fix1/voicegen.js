// AIN Shop — TEST-ONLY recorded-line generator (test 140, Dec 28 2026).
// Round 1: Nati approved generating the catalogued fixed lines in the live voice
// "marin". Round 2 (Nati, Dec 28 11:58-12:04 EST): FOUR sets — American, British,
// Australian English and Hebrew — HARD CAP $1.00 TOTAL (enforced by
// tools/gen-voice-clips.mjs before every clip; this route caps the clip COUNT).
// The OpenAI key lives only in the server's own store, so the clips are made
// HERE, server side, and the key never leaves the worker.
//
// POST /api/test/voice-line   body { set: 'en-US'|'en-GB'|'en-AU'|'he', id: '<catalog id>', take: 1..n }
//   (round-1 callers' { lang: 'en'|'he' } still mean en-US / he)
// Same base voice (marin) for every set; the ACCENT is asked for in the TTS
// "instructions" text (gpt-4o-mini-tts follows instructions for accent, tone and
// pace). That is an instruction, not a different trained voice: whether it really
// sounds British / Australian / native Hebrew must be judged BY EAR (coordinator /
// Nati) — this file never claims it.
//   -> audio/wav (24 kHz mono, what the TTS returns) + headers
//      x-tts-chars, x-tts-seconds, x-tts-cents-est, x-tts-model, x-tts-voice, x-tts-cached
//
// Locked four ways — there is NEVER a public text-to-speech endpoint:
//   1. OFF unless env TTS_LINES_TEST === '1' AND env TEST_LIMITS === '1' (both
//      plain_text vars set ONLY by upload-test140.py; no live upload script
//      sets them) -> otherwise 404, exactly like an unknown route.
//   2. The owner's setup token (x-setup-token, same SETUP_HASH as /api/admin), or
//      (round 3) the generator token whose sha256 is env TTS_GEN_TOKEN_HASH.
//   3. The caller never sends text: only a set + catalog id + take. The words come
//      from voicelines.js CATALOG, so only catalog sentences x the 4 sets (269
//      clips) can ever be spoken (an exact allowlist; a take beyond the catalog's,
//      or a set/language the line has no sentence in, is refused).
//   4. At most MAX_GEN (300) paid generations per worker instance, and a clip
//      already made is served from the edge cache (0 cents) for a day.
// Removal (documented in the test 140 report): the next test upload leaves
// TTS_LINES_TEST unset (the route is 404 again); the file and route are deleted
// in the following build once Nati has heard the clips.
import './voicelines.js';

export const TTS_MODEL = 'gpt-4o-mini-tts';
export const TTS_VOICE = 'marin';
export const MAX_GEN = 300;   // 269 clips in the 4 sets + a little room for a re-run of failed ones
export const SETS = ['en-US', 'en-GB', 'en-AU', 'he'];
export const SET_LANG = { 'en-US': 'en', 'en-GB': 'en', 'en-AU': 'en', he: 'he' };
// ~1.5 cents per minute of audio out ($12 / 1M audio tokens) + $0.60 / 1M text
// tokens in (~4 chars a token). An ESTIMATE; the OpenAI usage page is the bill.
export const CENTS_PER_MIN = 1.5;
export const INSTRUCTIONS = 'Speak in a warm, calm, friendly voice at a natural, unhurried pace, like a kind shop assistant helping someone who cannot see the screen. Say exactly the given words.';
// One base instruction + the accent / language line per set. American keeps the
// round-1 text exactly (so an en-US clip is what round 1 planned).
export const SET_INSTRUCTIONS = {
  'en-US': INSTRUCTIONS,
  'en-GB': INSTRUCTIONS + ' Use a natural British English accent (standard southern British pronunciation), consistently on every word.',
  'en-AU': INSTRUCTIONS + ' Use a natural Australian English accent, consistently on every word.',
  he: INSTRUCTIONS + ' The words are Hebrew: speak them as a native Israeli Hebrew speaker would, with natural modern Israeli pronunciation and stress. Read any English brand name the way Israelis say it.',
};
export function setOf(b) {
  const s = String((b && b.set) || '');
  if (SETS.includes(s)) return s;
  const l = String((b && b.lang) || '');
  return l === 'en' ? 'en-US' : l === 'he' ? 'he' : null;   // round-1 callers
}
let generated = 0;

export function catalogLine(set, id, take) {
  const VL = globalThis.BAIN_VOICELINES;
  if (!VL || !Array.isArray(VL.CATALOG)) return null;
  if (!SETS.includes(set)) return null;
  const l = SET_LANG[set];
  const e = VL.CATALOG.find((x) => x && x.id === id);
  if (!e || typeof e[l] !== 'string' || !e[l]) return null;
  const t = Number(take);
  if (!Number.isInteger(t) || t < 1 || t > (e.takes || 1)) return null;
  return { set, lang: l, id: e.id, take: t, text: e[l], instructions: SET_INSTRUCTIONS[set] };
}
export function centsEstimate(chars, seconds) {
  return Math.round(((seconds / 60) * CENTS_PER_MIN + (chars / 4) * 0.00006) * 10000) / 10000;
}
export function wavSeconds(bytes) { return Math.max(0, (bytes - 44) / 48000); }   // 24 kHz, 16-bit, mono PCM
// Round 3 (Dec 28): the owner setup phrase behind SETUP_HASH is lost, so the
// generator ALSO accepts a separate generator token whose sha256 is in env
// TTS_GEN_TOKEN_HASH (plain_text, set by upload-test140.py ONLY together with
// TTS_LINES_TEST). Only the hash is in the worker; the token stays in the
// coordinator's file. Unset / malformed hash -> the setup hash alone, as before.
// This route only: /api/admin and debug still use SETUP_HASH only.
export function genHashOf(env) { const h = String((env && env.TTS_GEN_TOKEN_HASH) || '').trim().toLowerCase(); return /^[0-9a-f]{64}$/.test(h) ? h : null; }
export async function tokenOk(tok, env, deps) {
  if (!tok) return false;
  const h = await deps.sha256hex(tok);
  if (h === deps.SETUP_HASH) return true;
  const g = genHashOf(env);
  return !!g && h === g;
}
export function voiceGenEnabled(env) { return !!(env && env.TTS_LINES_TEST === '1' && env.TEST_LIMITS === '1'); }

// deps: { sha256hex, SETUP_HASH, getKey: async () => key, fetch, cache }
export async function handleVoiceLine(req, env, deps) {
  const json = (o, s) => new Response(JSON.stringify(o), { status: s, headers: { 'content-type': 'application/json', 'cache-control': 'no-store' } });
  if (!voiceGenEnabled(env)) return json({ error: 'not_found' }, 404);
  if (req.method !== 'POST') return json({ error: 'method_not_allowed' }, 405);
  const tok = req.headers.get('x-setup-token') || '';
  if (!tok || !(await tokenOk(tok, env, deps))) return json({ error: 'forbidden' }, 403);
  let b = {}; try { b = await req.json(); } catch (e) {}
  const line = catalogLine(setOf(b), String(b.id || ''), b.take);
  if (!line) return json({ error: 'not_in_catalog' }, 400);
  const ckey = new Request('https://voicegen.ain-shop.invalid/' + line.set + '/' + line.id + '-' + line.take + '?m=' + TTS_MODEL + '&v=' + TTS_VOICE + '&h=' + (await deps.sha256hex(line.text + '|' + line.instructions)).slice(0, 16));
  const cache = deps.cache || null;
  if (cache) { try { const hit = await cache.match(ckey); if (hit) { const h = new Headers(hit.headers); h.set('x-tts-cached', '1'); h.set('x-tts-cents-est', '0'); return new Response(hit.body, { status: 200, headers: h }); } } catch (e) {} }
  if (generated >= MAX_GEN) return json({ error: 'cap_reached', max: MAX_GEN }, 429);
  const key = await deps.getKey();
  if (!key) return json({ error: 'not_configured' }, 503);
  generated++;
  let r;
  try {
    r = await (deps.fetch || fetch)('https://api.openai.com/v1/audio/speech', {
      method: 'POST', headers: { authorization: 'Bearer ' + key, 'content-type': 'application/json' },
      body: JSON.stringify({ model: TTS_MODEL, voice: TTS_VOICE, input: line.text, instructions: line.instructions, response_format: 'wav' }),
    });
  } catch (e) { return json({ error: 'tts_unreachable' }, 502); }
  if (!r || !r.ok) { let code = r ? r.status : 0; return json({ error: 'tts_failed', status: code }, 502); }   // never echo the upstream body (no key, no account detail)
  const buf = await r.arrayBuffer();
  const secs = wavSeconds(buf.byteLength);
  const headers = { 'content-type': 'audio/wav', 'cache-control': 'no-store', 'x-tts-chars': String(line.text.length), 'x-tts-seconds': secs.toFixed(2), 'x-tts-cents-est': String(centsEstimate(line.text.length, secs)), 'x-tts-model': TTS_MODEL, 'x-tts-voice': TTS_VOICE, 'x-tts-set': line.set, 'x-tts-cached': '0', 'x-tts-count': String(generated) };
  if (cache) { try { await cache.put(ckey, new Response(buf.slice(0), { headers: Object.assign({}, headers, { 'cache-control': 'max-age=86400' }) })); } catch (e) {} }
  return new Response(buf, { status: 200, headers });
}
export function _resetForTests() { generated = 0; }
