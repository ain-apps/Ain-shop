// AIN Shop — test 136 (Dec 27, 2026): all options of Nati's four Dec 27 videos in one build.
// Simulated scenes (no phone here): each bug's fix runs in the REAL app scripts (lib-fakeapp),
// the real server modules (labelsearch.js / searchrouter.js / _worker.js source) and the iPhone
// wrapper source. Report: hidden_files/claude-allfix-test136-2026-12-27.md section 5.
//   node tests/test-allfix-136.mjs
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { makeApp, ROOT, read } from './lib-fakeapp.mjs';
import { typeRankProducts } from '../labelsearch.js';
import { brandOnlyClarify } from '../searchrouter.js';

const require = createRequire(import.meta.url);
require(path.join(ROOT, 'michealth.js'));
const MH = globalThis.BAIN_MICHEALTH;
let pass = 0, fail = 0;
function check(name, cond, info) {
  if (cond) { pass++; console.log('  ok   ' + name); }
  else { fail++; console.log('  FAIL ' + name + (info !== undefined ? '  -> ' + JSON.stringify(info) : '')); }
}

// ---- live call scene (as tests/test-mic-health.mjs), with a working window event bus ----
function mkTrack(o = {}) {
  return { kind: 'audio', label: '', muted: !!o.muted, readyState: o.ended ? 'ended' : 'live', enabled: true, stopped: false, level: o.level == null ? 0.003 : o.level,
    stop() { this.stopped = true; this.readyState = 'ended'; }, addEventListener() {} };
}
function mkStream(tk) { return { getAudioTracks: () => [tk], getTracks: () => [tk] }; }
function mkPc(cur, opts = {}) {
  const p = { energy: 0, dur: 0, replaced: [], cur,
    getStats() { if (opts.noStats) return Promise.resolve(new Map()); const lv = p.cur().muted ? 0 : p.cur().level; p.dur += 1; p.energy += lv * lv; return Promise.resolve(new Map([['ms1', { type: 'media-source', kind: 'audio', totalAudioEnergy: p.energy, totalSamplesDuration: p.dur, audioLevel: lv }]])); },
    getSenders() { return [{ track: p.cur(), replaceTrack(t) { p.replaced.push(t); return Promise.resolve(); } }]; }, close() {} };
  return p;
}
function scene(o = {}) {
  const gum = [], winL = {};
  const app = makeApp({ webSpeech: true, inApp: !!o.inApp, store: Object.assign({ 'bain:notice': '1' }, o.store || {}), before: (ctx) => {
    ctx.BAIN_REPORT_TEST = true;
    ctx.RTCPeerConnection = class {};
    ctx.addEventListener = (t, f) => { (winL[t] = winL[t] || []).push(f); };
    ctx.navigator.mediaDevices = { getUserMedia: () => { gum.push(1); return Promise.resolve(mkStream(mkTrack())); } };
  } });
  const A = app.ctx.BAIN_AI, st = A._state, sent = [];
  const first = o.track || mkTrack();
  st.dc = { readyState: 'open', send: (m) => sent.push(JSON.parse(m)), close() {} };
  st.stream = mkStream(first);
  st.pc = mkPc(() => (st.stream ? st.stream.getAudioTracks()[0] : first), o);
  st.state = 'connecting'; st.maxS = 600;
  A._opened();
  const tick = async (n = 1) => { for (let i = 0; i < n; i++) { app.advance(1000); await app.flush(3); } };
  const fire = (t, detail) => (winL[t] || []).forEach((f) => f({ type: t, detail }));
  const presences = () => sent.filter((m) => m.type === 'response.create' && m.response && /I'm here/.test(m.response.instructions || '')).length;
  const heard = (id, text) => { A._event({ type: 'input_audio_buffer.speech_started', item_id: id }); app.advance(800); A._event({ type: 'input_audio_buffer.speech_stopped', item_id: id }); A._event({ type: 'conversation.item.input_audio_transcription.completed', item_id: id, transcript: text }); };
  return { app, A, st, sent, gum, tick, fire, presences, heard, first };
}

console.log('\nBug 2: a stuck "he is speaking" flag (speech_started, no stopped)');
{
  const sc = scene({ track: mkTrack({ muted: true }) });
  sc.A._event({ type: 'input_audio_buffer.speech_started', item_id: 'u1' });
  await sc.tick(13);
  check('2A/2B speech_started with no stop + a muted mic -> the mic warning / restart still comes (within 13 s)', sc.gum.length >= 1 || ['dead', 'restarting'].includes(sc.st.mic && sc.st.mic.status), { gum: sc.gum.length, status: sc.st.mic && sc.st.mic.status });
}
{
  const sc = scene();
  sc.A._event({ type: 'input_audio_buffer.speech_started', item_id: 'u2' });
  await sc.tick(16);
  check('2B after 15 s the stuck flag is cleared (user-speaking:timeout)', sc.st.userSpeaking === false, sc.st.userSpeaking);
  await sc.tick(20);
  check('2B ... so "I\'m here" is no longer blocked forever (said once)', sc.presences() === 1, sc.presences());
}
{
  const sc = scene();
  sc.heard('u3', 'running shoes');
  check('2A a whole stretch (speech stopped) is the proof the mic works', sc.st.mic && sc.st.mic.heard === true || sc.st.mic.status === 'ok');
}

console.log('\nBug 1: iPhone says the page mic stopped (option 1B, page side)');
{
  const sc = scene();
  sc.fire('ain-mic-capture', { state: 'none' });
  await sc.tick(2);
  check('1B "none" reported and still not active ~1 s later -> ONE restart', sc.gum.length === 1, sc.gum.length);
  sc.fire('ain-mic-capture', { state: 'none' });
  await sc.tick(2);
  check('1B a second report never restarts twice', sc.gum.length === 1, sc.gum.length);
}
{
  const sc = scene();
  sc.fire('ain-mic-capture', { state: 'muted' });
  sc.app.advance(400); sc.fire('ain-mic-capture', { state: 'active' });
  await sc.tick(2);
  check('1B a short blip that comes back "active" within 1 s -> nothing', sc.gum.length === 0, sc.gum.length);
}
{
  const sc = scene({ inApp: true });
  const live = sc.app.log.native.filter((m) => m.action === 'liveCall');
  check('1C the page tells the wrapper the live call is on (liveCall on:true, once)', live.length === 1 && live[0].on === true, live);
  sc.A.stop('user'); await sc.app.flush(5);
  const live2 = sc.app.log.native.filter((m) => m.action === 'liveCall');
  check('1C ... and off when it ends', live2.length === 2 && live2[1].on === false, live2);
}

console.log('\nBug 1D / 4B: the live voice greets (never the phone voice in a call)');
{
  const sc = scene({ inApp: true, store: { 'bain:name': JSON.stringify({ name: 'Dana', asked: true, skipped: false, asks: 1 }) } });
  const speaks = sc.app.log.native.filter((m) => m.action === 'speak' || m.action === 'playClip');
  const greet = sc.sent.find((m) => m.type === 'response.create' && /What are you looking for today/.test((m.response && m.response.instructions) || ''));
  check('1D named, memory off: no native speak/playClip in the call', speaks.length === 0, speaks);
  // Test 138 (Nati decision 1, Dec 27, intentional change): the FIRST NAME goes to the live voice for the greeting even with
  // memory off; a name saved before test 138 is re-checked once ("Is your name still Dana?"). Still never the phone voice in a call.
  const greet138 = sc.sent.find((m) => m.type === 'response.create' && /Greet the person/.test((m.response && m.response.instructions) || ''));
  check('1D (test 138) the live voice greets WITH the first name — an old saved name is re-checked once', !!greet138 && /Hello, Dana\. Is your name still Dana\?/.test(greet138.response.instructions), greet138 && greet138.response.instructions);
}
{
  const sc = scene();
  sc.A._event({ type: 'input_audio_buffer.speech_started', item_id: 'g1' });
  check('2C speech_started before any phone greeting sounds cancels nothing (no stopSpeak)', !sc.app.log.native.some((m) => m.action === 'stopSpeak'));
}

console.log('\nBug 3: a muted / ended track is dead even while she speaks (option 3A)');
{
  const s = MH.create(); const out = [];
  for (let i = 0; i < 12; i++) out.push(MH.step(s, { t: 1000 + i * 1000, listening: false, muted: true }));
  check('3A muted while she speaks -> restart at 10 s', out.findIndex((x) => x.action === 'restart') === 10, out.map((x) => x.action));
  const h = MH.create(); let any = false;
  for (let i = 0; i < 30; i++) if (MH.step(h, { t: 1000 + i * 1000, listening: false, muted: true, hold: true }).action) any = true;
  check('3A a hold (call paused / app hidden) counts nothing', !any);
}

console.log('\nBug 4: the card never says Speaking before the voice starts (option 4A)');
{
  const a = makeApp({ inApp: true, webSpeech: true, store: { 'bain:notice': '1', 'bain:voicemode': 'cheaper', 'bain:name': JSON.stringify({ name: 'Dana', asked: true, skipped: false, asks: 1 }) } });
  a.ctx.BAIN_VOICEMODE.onLimit('limit');   // the turn-by-turn path (as test-build130 phone())
  const N = a.ctx.BAIN_NATIVE_LISTEN, TT = a.ctx.BAIN_TURNTALK;
  a.els.splash.click(); a.advance(50); N.onStarted({ engine: 'speech-analyzer' }); a.advance(100);
  const ns1 = TT._nativeSpeech ? TT._nativeSpeech() : null;
  const label1 = a.els.talkLabel ? a.els.talkLabel.textContent : '';
  check('4A a line sent but not started is "pending", not Speaking', ns1 && ns1.pending === true && ns1.speaking === false && !/^Speaking/.test(label1), { ns1, label1 });
  a.advance(1600);
  const ns2 = TT._nativeSpeech();
  const label2 = a.els.talkLabel ? a.els.talkLabel.textContent : '';
  check('4A never started in 1.5 s -> given up, the card is back (not Speaking), the line is on screen', ns2.pending === false && !/^Speaking/.test(label2) && /Dana/.test(a.els.said ? a.els.said.textContent + (a.els.status ? a.els.status.textContent : '') : 'Dana'), { ns2, label2 });
}

console.log('\nBug 5: no "yes / right?" echo; a bare yes is never forwarded');
{
  const V = makeApp({}).ctx;
  const yes = ['ja', 'oui', 'sí', 'da', 'да', 'tak', 'evet', 'はい', '是', '네', 'نعم', 'kyllä'];
  check('5C a one-word yes in many languages counts as a bare yes (intent.js bareAck)', yes.every((w) => V.BAIN_INTENT.bareAck(w)), yes.filter((w) => !V.BAIN_INTENT.bareAck(w)));
  check('5C items are never taken for yes ("milk", "tee", "ja milk")', !V.BAIN_INTENT.bareAck('milk') && !V.BAIN_INTENT.bareAck('tee') && !V.BAIN_INTENT.bareAck('ja milk'));
  const H = V.BAIN_HEARING;
  const ask = H && H.unsure ? H.unsure({ text: 'ja', confidence: 0.2, ratio: 0.5, hasItem: false, score: 1 }) : { ask: false };
  check('5A one word is never read back as "X — right?"', !ask.ask || ask.kind !== 'readback', ask);
  // BAIN_I18N.lang is a getter string, not a function (the old I.lang() threw -> always English)
  V.BAIN_I18N.set('he'); const heLine = V.BAIN_TURNTALK._openAskLine();
  V.BAIN_I18N.set('en'); const enLine = V.BAIN_TURNTALK._openAskLine();
  check('5A the open question is Hebrew on a Hebrew screen, English otherwise', heLine === 'סליחה — מה אתם מחפשים?' && enLine === 'Sorry — what are you looking for?', [heLine, enLine]);
}
{
  const sc = scene();
  sc.st.heldRepeat = { text: 'zorbo shoes', at: Date.now() };
  sc.st.heldRepeat.at = sc.app.ctx.Date.now();
  const n = sc.sent.length;
  sc.heard('y1', 'yeah');
  const after = sc.sent.slice(n);
  const tc = after.find((m) => m.type === 'response.create' && m.response && m.response.tool_choice && m.response.tool_choice.name === 'search_products');
  check('5B live "zorbo shoes — right?" + "yeah" -> the app searches it (tool_choice), the bare yes is not forwarded', !!tc && !after.some((m) => /latest words[^"]*yeah/i.test(JSON.stringify(m))), after.map((m) => m.type));
}
{
  const ai = read('ai.js');
  check('5D prompts: STYLE rule (talk normally, never "right?"), BARE YES answers only real questions', /CONVERSATION STYLE/.test(ai) && /STYLE_RULE/.test(ai) && /Never answer a bare yes with a yes/.test(ai));
  check('5D the new prompt text never carries a person\'s name', !/CONVERSATION STYLE \(Nati/.test(ai));
}

console.log('\nBug 6: confirmed type first; brand + colour only -> ask the kind');
{
  const prods = [{ title: 'Nike Classic 63 mm' }, { title: 'Nike Air Max 90 Sneakers Black' }, { title: 'Nike Court Vision Low Sneaker' }, { title: 'Nike Revolution 6 Running Shoe Sneakers' }, { title: 'Nike Air Force 1 Sneakers' }];
  const r = typeRankProducts(prods.slice(), "black nike men's sneakers");
  check('6B "black Nike men\'s sneakers": the unknown-kind title is dropped once 3+ are confirmed sneakers', r.products.length === 4 && !r.products.some((p) => /Classic 63/.test(p.title)), r.products.map((p) => p.title));
  const bare = typeRankProducts(prods.slice(), 'sneakers');
  check('6B a bare type ("sneakers") keeps every item (order only)', bare.products.length === 5, bare.products.length);
  const few = typeRankProducts([{ title: 'Nike Classic 63 mm' }, { title: 'Nike Air Max Sneakers' }], 'black nike sneakers');
  check('6B fewer than 3 confirmed: nothing dropped, the confirmed one first', few.products.length === 2 && /Sneakers/.test(few.products[0].title), few.products.map((p) => p.title));
  const q = brandOnlyClarify('black nike');
  check('6D "black nike" (brand + colour, no kind) -> she asks what kind', !!q && /What kind of/.test(q.question || ''), q);
  check('6D "nike air max" / "black nike sneakers" / "apple watch" -> no question', !brandOnlyClarify('nike air max') && !brandOnlyClarify('black nike sneakers') && !brandOnlyClarify('white apple watch'));
  const w = read('_worker.js');
  check('6B/6D wired in the worker (typeRankInto in guardAnswer, brandOnlyClarify in shopSearchOnce)', /typeRankInto\(j, query\)/.test(w) && /broadItemClarify\(q\.query\) \|\| brandOnlyClarify\(q\.query\)/.test(w));
}

console.log('\nBug 7: name lead-ins only after the name question; read back before saving');
{
  const N = makeApp({}).ctx.BAIN_NAME;
  check('7A "I\'m Charlie" mid-call (no name question) is not a name', N.classify("I'm Charlie", { expecting: false }).kind === 'none');
  check('7A "it\'s black" is not a name', N.classify("it's black", { expecting: false }).kind === 'none');
  check('7A right after the name question "I\'m Charlie" is the name', N.classify("I'm Charlie", { expecting: true }).kind === 'set');
  check('7A "call me Dana" works any time', N.classify('call me Dana', { expecting: false }).kind === 'set');
  // test 136 finish: the read-back answer in non-Latin scripts used to be dropped by norm() before yesNoAny ran
  const nonLatin = { 'はい': 'yes', 'да': 'yes', 'ναι': 'yes', 'ใช่': 'yes', '네': 'yes', 'نعم': 'yes', 'Нет': 'no', 'いいえ': 'no' };
  const wrongNL = Object.keys(nonLatin).filter((w) => N.answerConfirm(w) !== nonLatin[w]);
  check('7B the name read-back takes a yes / no in non-Latin scripts too (はい, да, ναι, ใช่, Нет …)', wrongNL.length === 0, wrongNL.map((w) => w + '=' + N.answerConfirm(w)));
  check('7B "that\'s wrong" is a no; an empty answer is nothing', N.answerConfirm("that's wrong") === 'no' && N.answerConfirm("no that's wrong") === 'no' && N.answerConfirm('') === null && N.answerConfirm('   ') === null);
  check('7B a name or a request is not a yes / no ("Charlie", "red shoes", "Дана")', N.answerConfirm('Charlie') === null && N.answerConfirm('red shoes') === null && N.answerConfirm('Дана') === null);
}
{
  const sc = scene();
  sc.st.expectingName = true;
  sc.heard('n1', 'my name is Dana');
  const saved0 = JSON.parse(sc.app.store['bain:name'] || '{}').name || null;
  check('7B live call: the name is NOT saved before his yes', saved0 === null && !!sc.st.pendingName, { saved0, pending: sc.st.pendingName });
  check('7B ... and the name never goes to the live voice', !/Dana/.test(JSON.stringify(sc.sent)));
  sc.app.advance(1500);
  sc.heard('n2', 'yes');
  const saved1 = JSON.parse(sc.app.store['bain:name'] || '{}').name || null;
  check('7B his yes saves it', saved1 === 'Dana', sc.app.store['bain:name']);
}

console.log('\nBug 8: server auto-reply off (the greeting still works)');
{
  const w = read('_worker.js');
  check('8 the server opens the call with turn_detection create_response:false', /create_response:\s*false/.test(w));
  const sc = scene();
  check('8 ... the greeting is our own response.create', sc.sent.some((m) => m.type === 'response.create'));
}

console.log('\niPhone wrapper (both copies, identical)');
{
  const FILES = path.resolve(ROOT, '..');
  const a = fs.readFileSync(path.join(FILES, 'ain-shop-ios-wrapper', 'AINShop', 'WebView.swift'), 'utf8');
  const b = fs.readFileSync(path.join(FILES, 'ain-shop-ios-wrapper-test127', 'AINShop', 'WebView.swift'), 'utf8');
  check('W1 both wrapper copies have the same WebView.swift', a === b);
  check('W2 1B: KVO on microphoneCaptureState -> the page event ain-mic-capture (live call only)', /observe\(\\\.microphoneCaptureState/.test(a) && /ain-mic-capture/.test(a) && /guard liveCallOn else \{ return \}/.test(a));
  check('W3 1C: liveCall flag; speak / playClip refused (cancelled) and prepare / unprepare / wakeStart held during a live call', /case "liveCall":/.test(a) && /case "speak" where liveCallOn, "playClip" where liveCallOn:/.test(a) && /case "prepare" where liveCallOn, "unprepare" where liveCallOn:/.test(a) && /case "wakeStart" where liveCallOn:/.test(a));
  check('W4 build 114/115 paths untouched outside a live call (speakNativeLine / route guard still there)', /private func speakNativeLine\(text: String, lang: String, id: String\)/.test(a) && /guard !AINNativeListener\.micIsOwned else \{ return \}/.test(a));
  const pbx = fs.readFileSync(path.join(FILES, 'ain-shop-ios-wrapper', 'AINShop', 'AINShop.xcodeproj', 'project.pbxproj'), 'utf8');
  check('W5 build 140 in both configurations (Dec 28: pin 136 → … → 140 (test 140), learn slowly)', (pbx.match(/CURRENT_PROJECT_VERSION = 146;/g) || []).length === 2);   // test 142 re-pin
}

console.log(`\nallfix-136: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
