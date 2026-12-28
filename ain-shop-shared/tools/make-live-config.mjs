#!/usr/bin/env node
// AIN Shop — the "Better" live voice on Android, generated from the web code.
//
// The iPhone app IS the website, so the web live call (ai.js) is the
// reference. This script opens a call in the web test sandbox
// (tests/lib-fakeapp.mjs, fake WebRTC, fake server answer — no network, no
// key) and records EXACTLY what the web phone sends when the call opens:
//   - the session.update with the instructions and the tool list
//   - the speech-to-text hint (transcription model + shopping words)
//   - the turn detection (semantic VAD, create_response false: the phone
//     screens every sentence before she answers)
//   - the greeting she is asked to say (name ask / plain)
// and writes them into the Android app as an asset:
//   app/src/main/assets/live/realtime-config.json
// Android sends the same instructions and the same tool definitions (only
// the tools the Android app can actually run — listed below).
//
// It also runs the REAL voicemode.js (Better / Cheaper, 30 min a day, the
// 25-minute warning, the fall-back) on fixed inputs and writes the answers
// as a parity fixture for the Android unit tests:
//   app/src/test/resources/parity/voicemode.json
//
//   node tools/make-live-config.mjs          write both files
//   node tools/make-live-config.mjs --check  exit 1 if either is out of date
//
// No network, no keys, no deploy. Reads the web copy, writes JSON only.
import fs from 'node:fs';
import vm from 'node:vm';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const SHARED = path.resolve(HERE, '..');
const cfg = JSON.parse(fs.readFileSync(path.join(SHARED, 'config.json'), 'utf8'));
const WEB = path.resolve(SHARED, cfg.web_source_dir || '../ain-shop-claude-fix1');
const AND = path.resolve(SHARED, cfg.android_dir || '../ain-shop-android-app');
const OUT_ASSET = path.join(AND, 'app/src/main/assets/live/realtime-config.json');
const OUT_FIX = path.join(AND, 'app/src/test/resources/parity/voicemode.json');
const CHECK = process.argv.includes('--check');

// The tools the Android live call can run (LiveTools.kt). Their
// definitions are copied from the web TOOLS list unchanged.
const ANDROID_TOOLS = ['search_products', 'more_results', 'product_details', 'open_product', 'checkout_prepare', 'checkout_go',
  'ask_which_kind', 'answer_pending', 'app_tour', 'ignore_sound', 'end_conversation'];

// One short Android section added after the web instructions: which
// features the live call can do on this Android test build, and the buy
// gate as Android runs it (the phone itself reads the item back).
const ANDROID_NOTE = 'ANDROID TEST BUILD (this phone is Android): the tools you have here are ' + ANDROID_TOOLS.join(', ') + '. ' +
  'Other features named above (camera, barcode, lists, carts, watch list, reminders, coupons, store mode, language change, location) are not in the live voice on Android yet: if asked, say in one short sentence that on Android that works with the cheaper voice or the buttons for now, then ask what they would like to find. Never pretend you did it. ' +
  'BUYING ON ANDROID: when the person picks an item to buy ("buy number 2", "I\'ll take it"), call checkout_prepare with its number. Its result has say_exactly: the item, size or option, the honest total, the seller and returns, ending with "Is this right?" — say it exactly as written, in their language, then stop and wait. The phone itself hears their yes or no and opens the store page in Chrome only after a clear yes. Never call open_product or checkout_go to skip that question.';

async function capture(setup) {
  const { makeApp } = await import(pathToFileURL(path.join(WEB, 'tests', 'lib-fakeapp.mjs')).href);
  const sent = []; let dc = null; const fetches = [];
  const app = makeApp({
    webrtc: true,
    // test 138 round 2: memory is ON by default on the phone now. The Android base config is baked from the NEUTRAL
    // memory-off state (nothing personal, no sizes shared) — Android LiveCall.withMemory swaps in the person's own
    // MEMORY section at run time when memory is on (ProfileMemory.Store.on()), exactly as before round 2.
    store: Object.assign({ 'bain:profile': JSON.stringify({ v: 1, consent: 'no', brands: [], avoid: [], words: [], buys: [], notes: [], heard: [] }) }, setup.store || {}),
    before(ctx) {
      ctx.RTCPeerConnection = class {
        addTrack() {} getSenders() { return []; } close() {}
        createDataChannel() { dc = { readyState: 'open', send: (m) => sent.push(JSON.parse(m)), close() {} }; return dc; }
        createOffer() { return Promise.resolve({ type: 'offer', sdp: 'v=0' }); }
        setLocalDescription() { return Promise.resolve(); } setRemoteDescription() { return Promise.resolve(); }
      };
      ctx.fetch = (url, o) => {
        fetches.push({ url: String(url), headers: (o && o.headers) || {}, method: o && o.method });
        if (String(url).includes('/api/ai/session')) return Promise.resolve({ ok: true, status: 201, headers: { get: (k) => (k === 'x-bain-call' ? 'rtc_fixture' : k === 'x-bain-max-seconds' ? '600' : null) }, text: () => Promise.resolve('v=0\r\n') });
        return new Promise(() => {});
      };
    },
  });
  if (app.failed.length) throw new Error('web scripts failed to load: ' + JSON.stringify(app.failed));
  if (setup.prep) setup.prep(app.ctx);
  const AI = app.ctx.BAIN_AI;
  AI.start(); await app.flush(20);
  if (!dc) throw new Error('the web call never opened its data channel');
  dc.onopen(); await app.flush(5);
  AI.stop('user');
  return { sent, fetches, ctx: app.ctx };
}

function seenAll(ctx) {
  try { if (ctx.BAIN_APP && ctx.BAIN_APP.markNotice) ctx.BAIN_APP.markNotice(); } catch (e) {}
  try { if (ctx.BAIN_TOUR && ctx.BAIN_TOUR.markSeen) ctx.BAIN_TOUR.markSeen(); } catch (e) {}
}

const askRun = await capture({ prep(ctx) { seenAll(ctx); } });
const plainRun = await capture({ prep(ctx) { seenAll(ctx); try { ctx.BAIN_NAME.saveSkip(); } catch (e) {} } });

const ups = askRun.sent.filter((m) => m.type === 'session.update');
const full = ups.find((m) => m.session && m.session.instructions && m.session.tools);
const trans = ups.find((m) => m.session && m.session.audio && m.session.audio.input && m.session.audio.input.transcription);
const turn = ups.find((m) => m.session && m.session.audio && m.session.audio.input && m.session.audio.input.turn_detection);
const greetAsk = askRun.sent.find((m) => m.type === 'response.create');
const greetPlain = plainRun.sent.find((m) => m.type === 'response.create');
if (!full || !trans || !turn || !greetAsk || !greetPlain) { console.error('could not capture the web call-open messages'); process.exit(2); }
if (!/ask, in one short sentence, what their name is/.test(greetAsk.response.instructions)) { console.error('the name-ask greeting did not ask the name'); process.exit(2); }
if (/what their name is/.test(greetPlain.response.instructions)) { console.error('the plain greeting still asks the name'); process.exit(2); }

const tools = ANDROID_TOOLS.map((n) => {
  const t = full.session.tools.find((x) => x.name === n);
  if (!t) { console.error('web TOOLS has no ' + n); process.exit(2); }
  return t;
});
const sessionFetch = askRun.fetches.find((f) => f.url.includes('/api/ai/session'));
const worker = fs.readFileSync(path.join(WEB, '_worker.js'), 'utf8');
const model = (worker.match(/const MODEL = '([^']+)'/) || [])[1];
const voice = (worker.match(/const VOICE = '([^']+)'/) || [])[1];
const sessionUrl = new URL(sessionFetch.url, 'https://x');

const asset = {
  note: 'GENERATED by ain-shop-shared/tools/make-live-config.mjs from the web live call (ai.js) — do not edit by hand. No keys: the server opens the OpenAI call; the phone only sends its WebRTC offer.',
  web_source: path.basename(WEB),
  test_build: cfg.test_build,
  server_model: model,
  default_voice: voice,
  session_path: sessionUrl.pathname,
  session_query: [...sessionUrl.searchParams.keys()],
  session_headers: Object.keys(sessionFetch.headers),
  heartbeat_path: '/api/ai/heartbeat',
  end_path: '/api/ai/end',
  instructions: full.session.instructions,
  android_note: ANDROID_NOTE,
  tools,
  transcription: trans.session.audio.input.transcription,
  turn_detection: turn.session.audio.input.turn_detection,
  greeting_ask_name: greetAsk.response.instructions,
  greeting_plain: greetPlain.response.instructions,
};

// ---------------- voicemode.js parity ----------------
function vmCtx(dayMs) {
  const store = {}; const said = [];
  class FDate extends Date { constructor(...a) { if (a.length) super(...a); else super(dayMs); } static now() { return dayMs; } }
  const c = {
    console: { log() {}, warn() {}, error() {} }, Math, JSON, Date: FDate, RegExp, String, Number, Array, Object,
    setTimeout() { return 0; }, clearTimeout() {}, setInterval() { return 0; }, clearInterval() {},
    localStorage: { getItem: (k) => (k in store ? store[k] : null), setItem: (k, v) => { store[k] = String(v); }, removeItem: (k) => { delete store[k]; } },
  };
  c.window = c; c.globalThis = c;
  vm.createContext(c);
  vm.runInContext(fs.readFileSync(path.join(WEB, 'voicemode.js'), 'utf8'), c, { filename: 'voicemode.js' });
  return { c, VM: c.BAIN_VOICEMODE, store, said };
}
const DAY = Date.UTC(2026, 11, 22, 15, 0, 0);
const say = (arr) => (t) => arr.push(t);

const PHRASES = [
  'use the better voice', 'use the cheaper voice', 'switch to the cheaper voice', 'switch back to the better voice', 'please use the human voice',
  'I want the cheap voice', 'give me the premium voice', 'use the phone voice', 'cheaper voice', 'better voice please', 'use the free voice',
  'which voice am I using', 'what voice are we on', 'am I on the better voice', 'is this the cheaper voice', 'better or cheaper voice',
  'use the other voice', 'switch voices', 'the other voice', 'what version is this', 'version', 'tell me the version',
  'the other one', 'better', 'cheaper shoes', 'find me a better phone', 'use the better voice to find shoes', 'yeah', 'what are the options',
  'קול משופר', 'עברי לקול החסכוני', 'באיזה קול אני', 'איזו גרסה',
];
const commands = [];
for (const startMode of ['better', 'cheaper', 'better-over']) {
  for (const p of PHRASES) {
    const { VM, store } = vmCtx(DAY); const said = [];
    if (startMode === 'cheaper') VM.set('cheaper');
    if (startMode === 'better-over') store['bain:bettermin'] = JSON.stringify({ day: VM._today(new Date(DAY)), ms: 30 * 60000, warned: true, over: true });
    const r = VM.command(p, say(said));
    commands.push({ start: startMode, text: p, result: r, said: said[0] || null, chosen_after: VM.chosen(), effective_after: VM.effective() });
  }
}
// choose() while a live call / a turn-by-turn session is on
const chooses = [];
for (const [mode, live, turn] of [['cheaper', true, false], ['better', false, true], ['cheaper', false, false], ['better', false, false]]) {
  const { c, VM } = vmCtx(DAY); const said = [];
  if (mode === 'better') VM.set('cheaper');
  c.BAIN_AI = { active: () => live, stop() {}, sayLine() {} };
  c.BAIN_TURNTALK = { active: () => turn, stop() {}, speak() {} };
  const line = VM.choose(mode, say(said), 'en');
  chooses.push({ mode, live, turn, line, effective_after: VM.effective() });
}
// the live-minutes guard: 5 s ticks while a live call is on
function runTicks(minutes, startMs) {
  const { c, VM, store } = vmCtx(DAY); const said = [];
  if (startMs) store['bain:bettermin'] = JSON.stringify({ day: VM._today(new Date(DAY)), ms: startMs, warned: false, over: false });
  c.BAIN_AI = { active: () => true, _state: { state: 'on' }, stop() {}, sayLine: (t) => said.push(t) };
  VM._resetTick();
  const out = [];
  let t = DAY; VM.tick(t);
  const steps = Math.round(minutes * 60 / 5);
  for (let i = 0; i < steps; i++) { t += 5000; const r = VM.tick(t); if (r) out.push({ step: i + 1, result: r, said: said[said.length - 1] }); }
  const u = JSON.parse(store['bain:bettermin']);
  return { minutes, start_ms: startMs || 0, events: out, ms_after: u.ms, warned_after: u.warned, over_after: u.over, effective_after: VM.effective(), minutes_left_after: VM.minutesLeft() };
}
const ticks = [runTicks(1), runTicks(26), runTicks(31), runTicks(3, 24 * 60000), runTicks(2, 29 * 60000)];
// a big gap between ticks counts at most 2 ticks (10 s) — a phone asleep is not billed
const gap = (() => { const { c, VM, store } = vmCtx(DAY); c.BAIN_AI = { active: () => true, _state: { state: 'on' }, stop() {}, sayLine() {} }; VM._resetTick(); VM.tick(DAY); VM.tick(DAY + 600000); return { gap_ms: 600000, ms_after: JSON.parse(store['bain:bettermin']).ms }; })();
// a new day resets the minutes
const newDay = (() => { const { VM, store } = vmCtx(DAY); store['bain:bettermin'] = JSON.stringify({ day: '2026-12-21', ms: 30 * 60000, warned: true, over: true }); return { stored_day: '2026-12-21', over_today: VM.overToday(), effective: VM.effective(), minutes_left: VM.minutesLeft() }; })();
// the server refused a live call (429) → cheaper today, with the plain line
const onLimit = (() => { const { VM } = vmCtx(DAY); const line = VM.onLimit('limit'); const a = { line, effective_after: VM.effective() }; const line2 = VM.onLimit('limit'); a.second = line2; return a; })();
const which = (() => { const out = []; for (const [mode, ms] of [['better', 0], ['better', 7 * 60000], ['cheaper', 0], ['better', 30 * 60000]]) { const { VM, store } = vmCtx(DAY); if (mode === 'cheaper') VM.set('cheaper'); if (ms) store['bain:bettermin'] = JSON.stringify({ day: VM._today(new Date(DAY)), ms, warned: ms >= 25 * 60000, over: ms >= 30 * 60000 }); out.push({ mode, ms, line: VM.whichLine('en'), left: VM.minutesLeft() }); } return out; })();
const defaults = (() => { const { VM } = vmCtx(DAY); return { DEFAULT_MODE: VM.DEFAULT_MODE, LIMIT_MIN: VM.LIMIT_MIN, WARN_MIN: VM.WARN_MIN, KEY: VM.KEY, USE_KEY: VM.USE_KEY, BUILD: VM.BUILD, chosen: VM.chosen(), effective: VM.effective(), today: VM._today(new Date(DAY)) }; })();
const fixture = { note: 'GENERATED from the real voicemode.js by ain-shop-shared/tools/make-live-config.mjs — the Android VoiceMode.kt must give the same answers.', day_ms: DAY, defaults, commands, chooses, ticks, gap, new_day: newDay, on_limit: onLimit, which };

const files = [[OUT_ASSET, JSON.stringify(asset, null, 1) + '\n'], [OUT_FIX, JSON.stringify(fixture, null, 1) + '\n']];
const stale = [];
for (const [p, body] of files) {
  if (CHECK) { if (!fs.existsSync(p) || fs.readFileSync(p, 'utf8') !== body) stale.push(path.relative(SHARED, p)); }
  else { fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, body); }
}
if (CHECK) {
  if (stale.length) { console.log('STALE (the web live call or voicemode.js changed — run node tools/make-live-config.mjs, then fix Android until its tests pass): ' + stale.join(', ')); process.exit(1); }
  console.log('live config + voicemode fixture are fresh (' + tools.length + ' tools, ' + commands.length + ' voice-mode commands)');
} else console.log('wrote ' + path.relative(SHARED, OUT_ASSET) + ' (' + asset.instructions.length + ' chars of instructions, ' + tools.length + ' tools) and ' + path.relative(SHARED, OUT_FIX) + ' (' + commands.length + ' commands, ' + ticks.length + ' tick runs)');
