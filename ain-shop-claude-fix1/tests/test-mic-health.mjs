// AIN Shop — microphone health in the live call (test 134, Dec 25, 2026).
// Nati's Dec 25 12:22 PM TestFlight video: the card said "Listening", the
// caption sat on "You can say skip…", no word reached the server and "I'm
// here" repeated every ~10 s — the mic delivered silence and nothing checked it.
//   A. the rule (michealth.js): dead / silent / blind / alive / not-listening,
//      restart ONCE, then fallback ONCE, nothing after; the WebRTC level reader
//   B. the real app (every index.html script in one sandbox, fake clock): a
//      dead mic -> card never "Listening", restart once, then the phone's own
//      listener with ONE plain spoken line; a restart that works; mic refused
//   C. "I'm here" at most once until HE is heard (her own lines never re-arm it)
//   D. captions follow the real state (presence + mic lines shown; the
//      "still searching" nudge still never left on screen)
//   E. wiring: script order, service-worker shell, the next tap after a fallback
// No browser, no network (the fake network answers nothing). Run:
//   node tests/test-mic-health.mjs
import { createRequire } from 'node:module';
import path from 'node:path';
import { makeApp, ROOT, read, scriptList } from './lib-fakeapp.mjs';

const require = createRequire(import.meta.url);
// package.json is "type":"module", so require() hands back an empty ES-module
// namespace; the file sets globalThis.BAIN_MICHEALTH as it runs — use that.
require(path.join(ROOT, 'michealth.js'));
const MH = globalThis.BAIN_MICHEALTH;

let pass = 0, fail = 0;
function check(name, cond, info) {
  if (cond) { pass++; console.log('  ok   ' + name); }
  else { fail++; console.log('  FAIL ' + name + (info !== undefined ? '  -> ' + JSON.stringify(info) : '')); }
}

// ---------------------------------------------------------------------
console.log('\nA. The rule (michealth.js)');
function run(samples) {   // samples: [{ ...x }] at 1 s steps from t = 1000
  const s = MH.create(); const out = [];
  samples.forEach((x, i) => out.push(MH.step(s, Object.assign({ t: 1000 + i * 1000 }, x))));
  return out;
}
const rep = (n, x) => Array.from({ length: n }, () => Object.assign({}, x));
{
  const r = run(rep(40, { listening: true, muted: true, level: 0 }));
  const acts = r.map((x, i) => x.action ? i + ':' + x.action : null).filter(Boolean);
  check('A1 muted mic: restart at 10 s, fallback 6 s later, nothing after', JSON.stringify(acts) === JSON.stringify(['10:restart', '16:fallback']), acts);
  check('A2 muted mic: "suspect" first, "dead" from 3 s (the card must say so)', r[1].status === 'suspect' && r[3].status === 'dead' && r[2].status === 'suspect', r.slice(0, 5).map((x) => x.status));
  check('A3 reason is "muted"', r[10].reason === 'muted' && r[16].reason === 'muted');
  check('A4 after the fallback: status fallback, no more actions', r.slice(17).every((x) => x.status === 'fallback' && !x.action));
}
{
  const r = run(rep(30, { listening: true, muted: false, ended: false, enabled: true, level: 0 }));
  check('A5 digital silence (level 0, not muted) is a dead mic too: restart at 10 s', r[10].action === 'restart' && r[10].reason === 'silent', r[10]);
  const e = run(rep(12, { listening: true, ended: true }));
  check('A6 an ended track is dead (reason "ended")', e[10].action === 'restart' && e[10].reason === 'ended', e[10]);
  const d = run(rep(12, { listening: true, enabled: false, level: null }));
  check('A7 a switched-off track is dead (reason "disabled")', d[10].action === 'restart' && d[10].reason === 'disabled', d[10]);
}
{
  const r = run(rep(120, { listening: true, muted: false, level: 0.003 }));
  check('A8 a working mic in a quiet room (level 0.003) never trips, 2 minutes', r.every((x) => x.status === 'ok' && !x.action));
  const q = run(rep(120, { listening: true, level: MH.SILENT_LEVEL * 2 }));
  check('A9 just above SILENT_LEVEL is alive', q.every((x) => x.status === 'ok' && !x.action));
}
{
  // test 136 (Dec 27 option 3A, INTENTIONAL change): a muted / ended track is dead even while she speaks
  // (old A10/A11 paused the clock for it). Quiet-but-live while she talks and a hold (call pause / hidden) still count nothing.
  const r = run(rep(60, { listening: false, muted: true, level: 0 }));
  const acts10 = r.map((x, i) => x.action ? i + ':' + x.action : null).filter(Boolean);
  check('A10 (test 136) muted while she talks counts: restart at 10 s, fallback 6 s later', JSON.stringify(acts10) === JSON.stringify(['10:restart', '16:fallback']), acts10);
  const mix = run([].concat(rep(6, { listening: true, muted: true }), rep(20, { listening: false, muted: true }), rep(5, { listening: true, muted: true })));
  check('A11 (test 136) her talking no longer pauses the clock for a muted track (restart at 10 s)', mix.findIndex((x) => x.action === 'restart') === 10, mix.findIndex((x) => x.action === 'restart'));
  const quiet = run(rep(60, { listening: false, level: 0 }));
  check('A11b quiet (not muted) while she talks -> no action (only a muted / ended track counts)', quiet.every((x) => !x.action));
  const held = run(rep(60, { listening: false, hold: true, muted: true }));
  check('A11c a hold (phone call pause / app hidden) counts nothing, even muted', held.every((x) => !x.action));
  const ns = MH.create();
  const n1 = MH.nativeStopped(ns, 'native-none'), n2 = MH.nativeStopped(ns, 'native-none');
  check('A11d iPhone says the page mic stopped -> one restart, never a second', n1.action === 'restart' && !n2.action, [n1.action, n2.action]);
}
{
  const r = run([].concat(rep(8, { listening: true, muted: true }), [{ listening: true, muted: true, heard: true }], rep(9, { listening: true, muted: true }), rep(3, { listening: true, muted: true })));
  // 8 dead seconds, then "heard" at index 8 resets the clock (that second still counts as dead: muted) -> 10 s more at index 17
  check('A12 "heard" (speech reached the server) resets the clock', r.findIndex((x) => x.action === 'restart') === 17, r.findIndex((x) => x.action === 'restart'));
}
{
  const r = run(rep(40, { listening: true, level: null }));
  const acts = r.map((x, i) => x.action ? i + ':' + x.action + ':' + x.reason : null).filter(Boolean);
  check('A13 no level at all + nothing ever heard: restart at 20 s, fallback 10 s later (reason blind)', JSON.stringify(acts) === JSON.stringify(['20:restart:blind', '30:fallback:blind']), acts);
  check('A14 blind: the card keeps "ok" until the restart (no evidence the mic is dead)', r.slice(0, 20).every((x) => x.status === 'ok'));
  const h = run([{ listening: true, level: null, heard: true }].concat(rep(80, { listening: true, level: null })));
  check('A15 blind never trips once he was heard (a quiet person with a working mic)', h.every((x) => !x.action));
}
{
  const r = run([].concat(rep(11, { listening: true, muted: true }), rep(30, { listening: true, muted: false, level: 0.01 })));
  check('A16 a restart that works: back to ok, never a fallback', r[10].action === 'restart' && r[11].status === 'ok' && r.slice(11).every((x) => !x.action && x.status === 'ok'), r.slice(9, 13));
  const r2 = run([].concat(rep(11, { listening: true, muted: true }), rep(3, { listening: true, muted: true })));
  check('A17 between restart and fallback the status is "restarting"', r2[12].status === 'restarting' && r2[13].status === 'restarting');
}
{
  const s = MH.create(); MH.step(s, { t: 1000, listening: true, muted: true });
  const big = MH.step(s, { t: 1000 + 60000, listening: true, muted: true });
  check('A18 a stalled timer counts at most MAX_DT (no instant restart after a frozen page)', !big.action && s.deadMs === MH.MAX_DT, s.deadMs);
}
{
  const prev = {};
  const a = MH.levelFromStats([{ type: 'outbound-rtp' }, { type: 'media-source', kind: 'audio', audioLevel: 0.2, totalAudioEnergy: 1, totalSamplesDuration: 10 }], prev);
  const b = MH.levelFromStats([{ type: 'media-source', kind: 'audio', audioLevel: 0.5, totalAudioEnergy: 1 + 0.0004 * 2, totalSamplesDuration: 12 }], prev);
  check('A19 level reader: first reading = audioLevel; then RMS from the energy delta', Math.abs(a - 0.2) < 1e-9 && Math.abs(b - 0.02) < 1e-9, { a, b });
  const z = MH.levelFromStats([{ type: 'media-source', kind: 'audio', audioLevel: 0, totalAudioEnergy: 1.0008, totalSamplesDuration: 13 }], prev);
  check('A20 level reader: no new energy = 0 (digital silence)', z === 0, z);
  check('A21 level reader: no media-source report = null (unknown, never "dead")', MH.levelFromStats([{ type: 'outbound-rtp' }], {}) === null && MH.levelFromStats([], {}) === null);
  check('A22 level reader: video media-source ignored', MH.levelFromStats([{ type: 'media-source', kind: 'video', audioLevel: 1 }], {}) === null);
}
{
  check('A23 lines: the fallback line says it plainly and asks what he wants', /can't hear you/.test(MH.line('fallback', 'en')) && /phone's own listener/.test(MH.line('fallback', 'en')) && /looking for/.test(MH.line('fallback', 'en')));
  check('A24 lines: Hebrew exists for every key; unknown language -> English', Object.keys(MH.LINES.en).every((k) => MH.LINES.he[k]) && MH.line('card', 'fr') === MH.LINES.en.card && MH.line('card', 'he-IL') === MH.LINES.he.card);
  check('A25 the card line never says "Listening"', !/listen/i.test(MH.line('card', 'en')) && !/listen/i.test(MH.line('restarting', 'en')));
}

// ---------------------------------------------------------------------
// fakes for B-E: one mic track, a stream, a peer connection with getStats + replaceTrack
function mkTrack(o = {}) {
  const L = {};
  return { kind: 'audio', label: '', muted: !!o.muted, readyState: o.ended ? 'ended' : 'live', enabled: true, stopped: false, level: o.level == null ? 0.003 : o.level,
    stop() { this.stopped = true; this.readyState = 'ended'; },
    addEventListener(t, f) { (L[t] = L[t] || []).push(f); }, fire(t) { (L[t] || []).forEach((f) => f()); } };
}
function mkStream(tk) { return { getAudioTracks: () => [tk], getTracks: () => [tk] }; }
function mkPc(cur) {
  const p = { energy: 0, dur: 0, replaced: [], closed: false, cur,
    getStats() { const lv = p.cur().muted ? 0 : p.cur().level; p.dur += 1; p.energy += lv * lv; return Promise.resolve(new Map([['ms1', { type: 'media-source', kind: 'audio', totalAudioEnergy: p.energy, totalSamplesDuration: p.dur, audioLevel: lv }]])); },
    getSenders() { return [{ track: p.cur(), replaceTrack(t) { p.replaced.push(t); return Promise.resolve(); } }]; },
    close() { p.closed = true; } };
  return p;
}
function scene(o = {}) {
  let next = o.nextTracks ? o.nextTracks.slice() : [];
  const gum = [];
  const app = makeApp({ webSpeech: true, before: (ctx) => {
    ctx.BAIN_REPORT_TEST = true;
    ctx.RTCPeerConnection = class {};
    ctx.navigator.mediaDevices = { getUserMedia: (c) => { gum.push(c); if (o.gumError) return Promise.reject(Object.assign(new Error('no'), { name: o.gumError })); const tk = next.shift() || mkTrack(); return Promise.resolve(mkStream(tk)); } };
  } });
  const A = app.ctx.BAIN_AI, st = A._state, sent = [];
  const first = o.track || mkTrack();
  st.dc = { readyState: 'open', send: (m) => sent.push(JSON.parse(m)), close() {} };
  st.stream = mkStream(first);
  st.pc = mkPc(() => (st.stream ? st.stream.getAudioTracks()[0] : first));
  st.state = 'connecting';
  st.maxS = 600;   // the server's x-bain-max-seconds (start() sets it from the session answer)
  A._opened();
  const tick = async (n = 1) => { for (let i = 0; i < n; i++) { app.advance(1000); await app.flush(3); } };
  const label = () => app.els.talkLabel ? app.els.talkLabel.textContent : '';
  const presences = () => sent.filter((m) => m.type === 'response.create' && m.response && /I'm here/.test(m.response.instructions || '')).length;
  return { app, A, st, sent, gum, first, tick, label, presences, T: app.ctx.BAIN_TURNTALK };
}

// ---------------------------------------------------------------------
console.log('\nB. The real app: a dead microphone');
{
  const sc = scene({ track: mkTrack({ muted: true }), nextTracks: [mkTrack({ muted: true })] });
  const labels = [];
  for (let i = 0; i < 4; i++) { await sc.tick(); labels.push(sc.label()); }
  check('B1 dead mic: within 4 s the card says the microphone is not hearing (never "Listening")', sc.label() === MH.line('card', 'en') && sc.app.document.body.dataset.cardState === 'mic', labels);
  check('B2 the caption says the mic is not picking up sound', sc.app.els.heard.textContent === MH.line('caption', 'en'), sc.app.els.heard.textContent);
  const seen = [];
  for (let i = 0; i < 8; i++) { await sc.tick(); seen.push(sc.label()); }
  check('B3 restart ONCE at ~10 s: a fresh microphone is asked for and put on the same call (replaceTrack)', sc.gum.length === 1 && sc.st.pc && sc.st.pc.replaced.length === 1, { gum: sc.gum.length });
  check('B4 the old track is stopped after the swap', sc.first.stopped === true);
  check('B5 while restarting the card says so — never "Listening"', seen.every((l) => !/^Listening/.test(l)), seen);
  for (let i = 0; i < 8; i++) await sc.tick();
  check('B6 still dead after the restart -> the live call ends (mic let go)', sc.st.state === 'off' && !sc.A.active());
  check('B7 the phone\'s own listener takes over, its first line = the plain mic message', sc.T.active() && sc.T._pendingFirstLine() === MH.line('fallback', 'en'), { active: sc.T.active(), line: sc.T._pendingFirstLine() });
  check('B8 the caption shows that line (not the stale greeting)', sc.app.els.said.textContent.indexOf(MH.line('fallback', 'en')) >= 0, sc.app.els.said.textContent);
  check('B9 the stale mic caption is cleared', sc.app.els.heard.textContent !== MH.line('caption', 'en'));
  check('B10 "I\'m here" was never said over the dead mic', sc.presences() === 0, sc.presences());
  check('B11 the phone\'s reason is reported (no words): key mic-silent', sc.app.log.fetches.some((f) => /\/api\/ai\/fail/.test(f.url) && f.body && f.body.key === 'mic-silent'));
  check('B12 exactly one restart, never a second', sc.gum.length === 1, sc.gum.length);
  const trace = sc.st.log.join(' ');
  check('B13 the trace tells the story (mic:dead, mic:restart, mic:fallback)', /mic:dead/.test(trace) && /mic:restart:muted/.test(trace) && /mic:fallback:muted/.test(trace));
}
{
  const sc = scene({ track: mkTrack({ muted: false, level: 0 }), nextTracks: [mkTrack({ level: 0 })] });
  await sc.tick(20);
  check('B14 digital silence (not muted, level 0): the same restart then fallback', sc.gum.length === 1 && sc.st.state === 'off' && /mic:fallback:silent/.test(sc.st.log.join(' ')), sc.st.log.filter((x) => /^mic/.test(x)));
}
{
  const sc = scene({ track: mkTrack({ muted: true }), nextTracks: [mkTrack({ level: 0.01 })] });
  await sc.tick(14);
  check('B15 a restart that works: the call stays on, card back to "Listening", no fallback', sc.st.state === 'on' && /^Listening/.test(sc.label()) && sc.gum.length === 1 && !/mic:fallback/.test(sc.st.log.join(' ')), { state: sc.st.state, label: sc.label() });
  check('B16 ...and the mic caption is cleared once it hears again', sc.app.els.heard.textContent !== MH.line('caption', 'en'));
  await sc.tick(30);
  check('B17 ...and stays healthy (no second restart, no fallback)', sc.gum.length === 1 && sc.st.state === 'on');
}
{
  const sc = scene({ track: mkTrack({ muted: true }), gumError: 'NotAllowedError' });
  await sc.tick(14);
  check('B18 the microphone refused on the restart -> fallback at once with the "allow it in settings" line', sc.st.state === 'off' && sc.T._pendingFirstLine() === MH.line('denied', 'en'), sc.T._pendingFirstLine());
}
{
  const sc = scene({ track: mkTrack({ muted: true }) });
  // she is speaking the whole time: the mic check must not count it
  sc.A._event({ type: 'output_audio_buffer.started' });
  await sc.tick(30);
  // test 136 (Dec 27 option 3A, INTENTIONAL change): old B19 said "no restart in 30 s of her talking" — a muted track is dead now
  check('B19 (test 136) a muted track while she speaks IS dead: the mic restarts within the 30 s', sc.gum.length >= 1, { gum: sc.gum.length, state: sc.st.state });
  check('B20 ...and the card says Speaking (truthful)', /^Speaking/.test(sc.label()), sc.label());
}
{
  const sc = scene({ track: mkTrack({ muted: true }) });
  await sc.tick(5);
  sc.A._event({ type: 'input_audio_buffer.speech_started', item_id: 'u1' });
  await sc.tick(1);
  sc.A._event({ type: 'input_audio_buffer.speech_stopped', item_id: 'u1' });
  await sc.tick(8);
  check('B21 speech that reaches the server proves the mic works: the clock restarts (no restart at 10 s)', sc.gum.length === 0, sc.gum.length);
}

// ---------------------------------------------------------------------
console.log('\nC. "I\'m here" at most once until he is heard');
{
  const sc = scene({ track: mkTrack({ level: 0.003 }) });
  await sc.tick(40);
  check('C1 a working mic, 40 s of quiet: "I\'m here" exactly once (the old code said it every ~10 s)', sc.presences() === 1, sc.presences());
  check('C2 the card stays "Listening" (the mic really works)', /^Listening/.test(sc.label()), sc.label());
  sc.A._event({ type: 'response.created', response: { id: 'p1', metadata: { nudge: '1', show: '1' } } });
  sc.A._event({ type: 'output_audio_buffer.started' });
  await sc.tick(2);
  sc.A._event({ type: 'output_audio_buffer.stopped' });
  sc.A._event({ type: 'response.done', response: { id: 'p1', metadata: { nudge: '1', show: '1' }, output: [] } });
  await sc.tick(30);
  check('C3 her own line playing does NOT re-arm it (still once after 30 s more)', sc.presences() === 1, sc.presences());
  await sc.tick(3);
  sc.A._event({ type: 'input_audio_buffer.speech_started', item_id: 'h1' });
  await sc.tick(1);
  sc.A._event({ type: 'input_audio_buffer.speech_stopped', item_id: 'h1' });
  await sc.tick(14);
  check('C4 after HE speaks and goes quiet again, one more is allowed', sc.presences() === 2, sc.presences());
  check('C5 no mic restart in all of this', sc.gum.length === 0);
}
{
  const sc = scene({ track: mkTrack({ level: 0.003 }) });
  await sc.tick(12);
  const n0 = sc.presences();
  sc.A._event({ type: 'output_audio_buffer.stopped' });   // her voice just stopped...
  sc.A._event({ type: 'input_audio_buffer.speech_started', item_id: 'e1' });   // ...and "speech" starts at once = her echo
  sc.A._event({ type: 'input_audio_buffer.speech_stopped', item_id: 'e1' });
  await sc.tick(20);
  check('C6 her own echo (speech starting right as she stops) does not re-arm "I\'m here"', n0 === 1 && sc.presences() === 1, { n0, n: sc.presences() });
}

// ---------------------------------------------------------------------
console.log('\nD. Captions follow the real state');
{
  const sc = scene({ track: mkTrack({ level: 0.003 }) });
  const greet = "Welcome to AIN Shop. What's your name? You can say skip if you'd rather not say.";
  sc.A._event({ type: 'response.created', response: { id: 'g1' } });
  sc.A._event({ type: 'response.output_audio_transcript.done', response_id: 'g1', transcript: greet });
  check('D1 the greeting shows (as before)', sc.app.els.said.textContent.indexOf('You can say skip') >= 0);
  sc.A._event({ type: 'response.created', response: { id: 'p1', metadata: { nudge: '1', show: '1' } } });
  sc.A._event({ type: 'response.output_audio_transcript.done', response_id: 'p1', transcript: "I'm here — what are we looking for?" });
  check('D2 the presence line replaces it — the caption is no longer frozen on "You can say skip…"', sc.app.els.said.textContent.indexOf("I'm here") >= 0 && sc.app.els.said.textContent.indexOf('You can say skip') < 0, sc.app.els.said.textContent);
  sc.A._event({ type: 'response.created', response: { id: 'n1', metadata: { nudge: '1' } } });
  sc.A._event({ type: 'response.output_audio_transcript.done', response_id: 'n1', transcript: 'Still checking the stores — one moment.' });
  check('D3 the "still searching" nudge is still never left on screen', sc.app.els.said.textContent.indexOf('Still checking') < 0, sc.app.els.said.textContent);
  const src = read('ai.js');
  check('D4 presence request carries show:\'1\' (and nudge:\'1\')', /metadata: \{ nudge: '1', show: '1' \}/.test(src));
}
{
  // cardState() on its own (test-screen-layout runs it the same way): never 'listening' over a dead mic
  const src = read('ai.js');
  const ps = /  function phoneSpeaking\(\) \{[\s\S]*?\n  \}\n/.exec(src), cs = /  function cardState\(\) \{[\s\S]*?\n  \}\n/.exec(src);
  const runCs = (st) => Function('st', 'window', ps[0] + cs[0] + 'return cardState();')(st, {});
  check('D5 cardState: dead mic -> "mic", restarting -> "mic-restart", ok -> "listening"', runCs({ state: 'on', mic: { status: 'dead' } }) === 'mic' && runCs({ state: 'on', mic: { status: 'restarting' } }) === 'mic-restart' && runCs({ state: 'on', mic: { status: 'ok' } }) === 'listening' && runCs({ state: 'on' }) === 'listening');
  check('D5b cardState: fallback (dead, call ending) -> "mic", suspect -> "listening" (test 135, = Android card())', runCs({ state: 'on', mic: { status: 'fallback' } }) === 'mic' && runCs({ state: 'on', mic: { status: 'suspect' } }) === 'listening');
  check('D6 cardState: she speaking / searching still win over the mic word', runCs({ state: 'on', speaking: true, mic: { status: 'dead' } }) === 'speaking' && runCs({ state: 'on', toolBusy: true, mic: { status: 'dead' } }) === 'searching');
  const W = makeApp({ files: ['wave.js'] }).ctx.BAIN_WAVE;
  check('D7 the listening wave is hidden for the mic states', W && W.stateFor && W.stateFor('mic') === null && W.stateFor('mic-restart') === null);
}

// ---------------------------------------------------------------------
console.log('\nE. Wiring');
{
  const s = scriptList();
  check('E1 index.html loads michealth.js before ai.js', s.indexOf('michealth.js') >= 0 && s.indexOf('michealth.js') < s.indexOf('ai.js'));
  check('E2 sw.js SHELL has michealth.js', /'michealth\.js'/.test(read('sw.js')));
  const app = makeApp({ webSpeech: true });
  check('E3 the whole app still loads with no script error', app.failed.length === 0, app.failed);
  check('E4 BAIN_AI exposes the mic pieces; BAIN_TURNTALK.startWithLine exists', typeof app.ctx.BAIN_AI.micFellRecently === 'function' && typeof app.ctx.BAIN_TURNTALK.startWithLine === 'function');
}
{
  const sc = scene({ track: mkTrack({ muted: true }), nextTracks: [mkTrack({ muted: true })] });
  await sc.tick(20);
  check('E5 (setup) fell back', sc.st.state === 'off' && sc.T.active());
  sc.T.stop(true);
  const before = sc.app.log.fetches.filter((f) => /\/api\/ai\/session/.test(f.url)).length;
  sc.A.toggle();
  await sc.app.flush(3);
  const after = sc.app.log.fetches.filter((f) => /\/api\/ai\/session/.test(f.url)).length;
  check('E6 the next tap (within 15 min) goes to the phone\'s listener, not the same dead live call', sc.T.active() && !sc.A.active() && after === before, { tt: sc.T.active(), ai: sc.A.active(), before, after });
  check('E7 ...and that ordinary tap gets the ordinary greeting, not the mic message again', sc.T._pendingFirstLine() === null);
}
{
  const app = makeApp({ webSpeech: true, before: (ctx) => { ctx.navigator.mediaDevices = { getUserMedia: () => new Promise(() => {}) }; ctx.RTCPeerConnection = class { addTrack() {} createDataChannel() { return { send() {}, close() {} }; } close() {} }; } });
  check('E8 with no fallback this page, micFellRecently() is false (a tap starts the live voice as before)', app.ctx.BAIN_AI.micFellRecently() === false);
}

console.log('\n' + pass + ' passed, ' + fail + ' failed (' + (pass + fail) + ' checks)');
process.exit(fail ? 1 : 0);
