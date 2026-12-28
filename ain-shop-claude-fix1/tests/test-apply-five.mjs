// Apply-five (Dec 22, 2026) items 2-5: barge-in, wave, breath waiting sound,
// distinct vibrations + beeps. Item 1 (search) is tests/test-search-router.mjs.
// Usage (from ain-shop-claude-fix1/): node tests/test-apply-five.mjs
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
import { makeApp } from './lib-fakeapp.mjs';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');
let pass = 0, fail = 0;
function check(name, ok, info) {
  if (ok) { pass++; console.log('  ok   ' + name); }
  else { fail++; console.log('  FAIL ' + name + (info !== undefined ? '  ' + JSON.stringify(info).slice(0, 400) : '')); }
}
// tiny fake clock sandbox for the pure modules
function sandbox(files, extra) {
  const store = {};
  const clock = { t: 1_800_000_000_000 };
  let seq = 0; const timers = new Map();
  const advance = (ms) => {
    const end = clock.t + ms;
    for (let g = 0; g < 10000; g++) {
      let nid = null, nx = null;
      for (const [id, x] of timers) if (x.at <= end && (!nx || x.at < nx.at)) { nx = x; nid = id; }
      if (!nx) break;
      timers.delete(nid); clock.t = Math.max(clock.t, nx.at); nx.fn();
    }
    clock.t = end;
  };
  class FDate extends Date { constructor(...a) { if (a.length) super(...a); else super(clock.t); } static now() { return clock.t; } }
  const ctx = Object.assign({ console, Math, JSON, Promise, Date: FDate, ArrayBuffer, DataView, RegExp, String, Number, Array, Object,
    setTimeout: (fn, ms) => { const id = ++seq; timers.set(id, { fn, at: clock.t + (Number(ms) || 0) }); return id; },
    clearTimeout: (id) => timers.delete(id),
    setInterval: () => 0, clearInterval: () => {},
    localStorage: { getItem: (k) => (k in store ? store[k] : null), setItem: (k, v) => { store[k] = String(v); }, removeItem: (k) => { delete store[k]; } } }, extra || {});
  ctx.window = ctx; ctx.globalThis = ctx; ctx.self = ctx;
  vm.createContext(ctx);
  for (const f of files) vm.runInContext(read(f), ctx, { filename: f });
  return { ctx, store, advance, clock, timers };
}

// =====================================================================
console.log('\n2. Barge-in rules (bargein.js) — the interrupt state machine');
{
  const { ctx } = sandbox(['bargein.js']);
  const B = ctx.BAIN_BARGEIN;
  const her = 'I found three red running shoes. Number one, Nike Pegasus, 129 dollars at Nike.';
  // speech started
  check('2a she is quiet -> nothing to cut', B.onSpeechStart({ herSpeaking: false }).action === 'none');
  check('2b gate says real voice 160 ms+ -> cut at once', B.onSpeechStart({ herSpeaking: true, gate: { verdict: 'voice', voicedMs: 180, runMs: 120 } }).action === 'cut');
  check('2c gate says noise / far voice -> she keeps going (no self-interrupt)', B.onSpeechStart({ herSpeaking: true, gate: { verdict: 'noise', voicedMs: 300, runMs: 300 } }).action === 'keep' && B.onSpeechStart({ herSpeaking: true, gate: { verdict: 'far', voicedMs: 300, runMs: 300 } }).action === 'keep');
  check('2d gate: a click / cough (short run) -> wait, not cut', B.onSpeechStart({ herSpeaking: true, gate: { verdict: 'voice', voicedMs: 180, runMs: 40 } }).action === 'wait');
  check('2e echo-cancelled line (headphones): test 137 — a sound alone never cuts her, it waits for his words', B.onSpeechStart({ herSpeaking: true, duplex: 'full', msSinceHerStart: 2000 }).action === 'wait');
  check('2f loudspeaker, no gate, her own onset -> wait for words (her echo never cuts)', B.onSpeechStart({ herSpeaking: true, duplex: 'guarded', msSinceHerStart: 120 }).action === 'wait');
  check('2g loudspeaker, no gate, later -> wait for first words', B.onSpeechStart({ herSpeaking: true, duplex: 'guarded', msSinceHerStart: 3000 }).action === 'wait');
  // words
  const W = (text, o) => B.onWords(Object.assign({ herSpeaking: true, text, herText: her, final: false }, o || {}));
  check('2h "stop" cuts and hushes (quiet, listen, no new search)', W('stop').action === 'cut' && W('stop').hush === true);
  check('2i "wait" / "hold on" / "be quiet" cut and hush', ['wait', 'hold on', 'be quiet', 'Stop talking.'].every((t) => W(t).action === 'cut' && W(t).hush));
  check('2j "next" / "number two" cut (not hush — they are commands)', W('next').action === 'cut' && !W('next').hush && W('number two').action === 'cut');
  check('2k a full new request cuts ("find me a lamp")', W('find me a lamp').action === 'cut' && !W('find me a lamp').hush);
  check('2l two new words cut ("blue sandals")', W('blue sandals').action === 'cut');
  check('2m her own words heard back never cut (echo)', ['red running shoes', 'number one Nike Pegasus', 'three red running', 'Nike Pegasus 129 dollars at Nike'].every((t) => W(t).action === 'keep'), ['red running shoes', 'number one Nike Pegasus'].map((t) => W(t)));
  check('2n mis-heard echo ("red runnin shoe") never cuts', W('red runnin shoe').action === 'keep');
  check('2o one ordinary word (bare "yeah") never cuts', W('yeah').action === 'keep' && W('okay').action === 'keep');
  check('2p "stop" inside her own line, heard the instant she said it, is her (onset)', B.onWords({ herSpeaking: true, text: 'stop', herText: 'Say stop any time.', onsetTight: true }).action === 'keep');
  check('2q … but "stop" from him later still cuts', B.onWords({ herSpeaking: true, text: 'stop', herText: 'Say stop any time.', onsetTight: false }).action === 'cut');
  check('2r she is quiet -> words are never a barge-in', B.onWords({ herSpeaking: false, text: 'stop' }).action === 'none');
  // cut messages
  const m = B.cutMessages({ responding: true, item: 'item_9', playedMs: 1834.6 });
  check('2s cut = cancel answer + flush playback + truncate to what was played, in that order', m.map((x) => x.type).join() === 'response.cancel,output_audio_buffer.clear,conversation.item.truncate' && m[2].item_id === 'item_9' && m[2].audio_end_ms === 1835 && m[2].content_index === 0, m);
  check('2t no answer running -> no cancel, still flush', B.cutMessages({ responding: false }).map((x) => x.type).join() === 'output_audio_buffer.clear');
  check('2u worst case voice-start -> silence is under the 300 ms target (gate 160 + poll 40)', B.worstCutMs(B.POLL_MS) <= B.TARGET_CUT_MS && B.worstCutMs(B.POLL_MS) === 200);
}

console.log('\n2b. Barge-in wired into the live call (ai.js)');
{
  const a = makeApp({ webrtc: true });
  const A = a.ctx.BAIN_AI, st = A._state;
  const sent = [];
  const prime = (duplex) => {
    sent.length = 0;
    Object.assign(st, { state: 'on', dc: { readyState: 'open', send: (x) => sent.push(JSON.parse(x)) }, speaking: true, responding: true, duplex, vad: 'semantic', outAt: a.clock.t - 1500, outItem: 'out_1', curSaid: 'I found three red running shoes.', lastSaid: '', hushed: {}, partial: {}, earlyMap: {}, early: null });
  };
  prime('full');
  A._event({ type: 'input_audio_buffer.speech_started', item_id: 'u1', audio_start_ms: 10 });
  check('2v0 test 137: headphones, a sound starting (static / noise burst) does NOT cut her', !sent.some((x) => x.type === 'output_audio_buffer.clear'), sent.map((x) => x.type));
  A._event({ type: 'conversation.item.input_audio_transcription.delta', item_id: 'u1', delta: 'find me a lamp' });
  const types = sent.map((x) => x.type);
  check('2v headphones: his first new words -> response.cancel + flush + truncate at once', types.includes('response.cancel') && types.includes('output_audio_buffer.clear') && types.includes('conversation.item.truncate'), types);
  const tr = sent.find((x) => x.type === 'conversation.item.truncate');
  check('2w truncate cuts her turn at what he actually heard (~1500 ms, her item)', tr && tr.item_id === 'out_1' && tr.audio_end_ms >= 1400 && tr.audio_end_ms <= 1600, tr);
  prime('guarded');
  A._event({ type: 'input_audio_buffer.speech_started', item_id: 'u2', audio_start_ms: 10 });
  check('2x loudspeaker, no gate: speech start alone does not cut (could be her echo)', !sent.some((x) => x.type === 'output_audio_buffer.clear'), sent.map((x) => x.type));
  A._event({ type: 'conversation.item.input_audio_transcription.delta', item_id: 'u2', delta: 'red running' });
  check('2y … her own words coming back as text do not cut', !sent.some((x) => x.type === 'output_audio_buffer.clear'), sent.map((x) => x.type));
  prime('guarded');
  A._event({ type: 'input_audio_buffer.speech_started', item_id: 'u3', audio_start_ms: 10 });
  A._event({ type: 'conversation.item.input_audio_transcription.delta', item_id: 'u3', delta: 'find me a lamp' });
  check('2z … his new words cut her at once (flush + cancel)', sent.some((x) => x.type === 'output_audio_buffer.clear') && sent.some((x) => x.type === 'response.cancel'), sent.map((x) => x.type));
  check('2z2 after the cut she is not speaking (listening at once)', st.speaking === false);
  check('2z3 the mic is never muted while she talks (only pauseVoice — a phone call — mutes it)', (read('ai.js').match(/micOpen\(false\)/g) || []).length === 1 && /function pauseVoice[\s\S]{0,600}micOpen\(false\)/.test(read('ai.js')));
}

console.log('\n2c. Barge-in in the Cheaper turn voice (turntalk.js)');
{
  const a = makeApp({ webSpeech: true });
  const TT = a.ctx.BAIN_TURNTALK;
  TT._setSession({ idleS: 30, idleDefers: 0 });
  TT.speak('I found three red running shoes. Number one, Nike Pegasus, 129 dollars at Nike.');
  a.ctx.speechSynthesis.speaking = true;
  check('2c1 her echo as interim words does not cut her', TT._bargeIn('red running shoes', false) === false);
  check('2c2 bare "yeah" does not cut her', TT._bargeIn('yeah', false) === false);
  check('2c3 "stop" cuts her at once (interim)', TT._bargeIn('stop', false) === true);
  TT.speak('I found three red running shoes. Number one, Nike Pegasus, 129 dollars at Nike.');
  a.ctx.speechSynthesis.speaking = true;
  check('2c4 a new request cuts her at once (interim, before the final)', TT._bargeIn('find me a desk lamp', false) === true);
  a.ctx.speechSynthesis.speaking = false;
  check('2c5 she is quiet -> nothing to cut', TT._bargeIn('stop', false) === false);
}

// =====================================================================
console.log('\n3. The gold/navy wave (wave.js + styles.css)');
{
  const { ctx } = sandbox(['wave.js']);
  const W = ctx.BAIN_WAVE;
  check('3a 9 bars, app colours navy + gold', W.BARS === 9 && W.COLORS.navy === '#09122B' && W.COLORS.gold === '#E8C478');
  check('3b listening / speaking / searching show the wave; off hides it', W.stateFor('listening') === 'listening' && W.stateFor('speaking') === 'speaking' && W.stateFor('searching') === 'searching' && W.stateFor('off') === null && W.stateFor('connecting') === null && W.stateFor('') === null);
  check('3c a search running (typed / menu) shows the searching wave', W.stateFor('', true) === 'searching' && W.stateFor('speaking', true) === 'speaking');
  check('3d the wave breathes on the same 3.2 s cycle as the searching sound', W.CYCLE_MS === 3200);
  const a = makeApp({ webSpeech: true });
  const body = a.document.body;
  body.dataset.cardState = 'listening'; a.ctx.BAIN_WAVE.apply();
  check('3e page: listening -> body.wave-on + wave-listening', body.classList.contains('wave-on') && body.classList.contains('wave-listening'));
  body.dataset.cardState = 'speaking'; a.ctx.BAIN_WAVE.apply();
  check('3f page: speaking -> wave-speaking (and not listening)', body.classList.contains('wave-speaking') && !body.classList.contains('wave-listening'));
  body.dataset.cardState = 'off'; a.ctx.BAIN_WAVE.apply();
  check('3g page: off -> wave hidden', !body.classList.contains('wave-on'));
  const css = read('styles.css'), js = read('wave.js');
  check('3h decorative: aria-hidden, never focusable, no live region', /setAttribute\('aria-hidden', 'true'\)/.test(js) && !/tabindex|aria-live|role=/.test(js.replace(/\/\*[\s\S]*?\*\//, '')));
  check('3i Reduce Motion: bars stand still', /@media \(prefers-reduced-motion: reduce\) \{ #talk \.wave i \{ animation: none !important;/.test(css));
  check('3j takes no room: wave is absolutely placed, the mic keeps its box (visibility hidden)', /#talk \.wave \{ position: absolute;/.test(css) && /body\.wave-on #talk \.mic \{ visibility: hidden;/.test(css));
  check('3k the button words stay on top and readable (light gold on navy)', /body\.wave-on #talk \{ background: #09122B; border-color: #E8C478; color: #FDEEC6; \}/.test(css) && /body\.wave-on #talk #talkLabel \{ position: relative; z-index: 1; \}/.test(css));
  check('3l the page loads wave.js / waitsound.js / cues.js / bargein.js before ai.js and turntalk.js', (() => { const h = read('pages/index.html'); const i = (f) => h.indexOf('src="' + f + '"'); return ['wave.js', 'waitsound.js', 'cues.js', 'bargein.js'].every((f) => i(f) > 0 && i(f) < i('ai.js') && i(f) < i('turntalk.js')); })());
}

// =====================================================================
console.log('\n4. The breath waiting sound (waitsound.js) — fake timers');
{
  const mk = (over) => {
    const s = sandbox(['waitsound.js']);
    const WS = s.ctx.BAIN_WAITSOUND;
    const ev = { breath: [], say: [], fade: [], stopNow: 0, vib: 0 };
    let speaking = false, risk = false, narrate = true;
    const w = WS.createWaiter(Object.assign({
      setTimeout: s.ctx.setTimeout, clearTimeout: s.ctx.clearTimeout, now: () => s.clock.t,
      playBreath: (c, db) => ev.breath.push({ c, db, at: s.clock.t }), fadeOut: (ms) => ev.fade.push(ms), stopNow: () => { ev.stopNow++; },
      say: (t, k) => ev.say.push({ t, k, at: s.clock.t }), vibrate: () => { ev.vib++; },
      isSpeaking: () => speaking, micRisk: () => risk, narrate: () => narrate, settings: () => WS.settings(),
    }, over || {}));
    return { s, WS, w, ev, set: (o) => { if ('speaking' in o) speaking = o.speaking; if ('risk' in o) risk = o.risk; if ('narrate' in o) narrate = o.narrate; } };
  };
  {
    const { s, w, ev } = mk(); const t0 = s.clock.t;
    w.start('t'); s.advance(1400);
    check('4a silence for the first 1.5 s (a fast answer = no sound)', ev.breath.length === 0);
    const gap = w.stop('results');
    check('4b a fast answer: stop returns 0 — she speaks at once, nothing faded', gap === 0 && ev.fade.length === 0 && ev.stopNow === 0);
  }
  {
    const { s, w, ev, WS } = mk(); const t0 = s.clock.t;
    w.start('t'); s.advance(1500);
    check('4c first breath at 1.5 s', ev.breath.length === 1 && ev.breath[0].at - t0 === 1500);
    s.advance(3200 * 3);
    check('4d one breath every 3.2 s (rise 1.0, fade 1.0, rest 1.2)', ev.breath.length === 4 && ev.breath[1].at - ev.breath[0].at === 3200 && WS.TIMING.riseMs === 1000 && WS.TIMING.fadeMs === 1000 && WS.TIMING.gapMs === 1200 && WS.TIMING.cycleMs === 3200);
    check('4e fades in over the first 2 breaths, then holds (quietest default -28 dB peak)', ev.breath[0].db === -34 && ev.breath[1].db === -31 && ev.breath[2].db === -28 && ev.breath[3].db === -28, ev.breath.map((b) => b.db));
    check('4f quietest default is at least 20 dB under the voice (peak <= -20 dBFS); hard max -19 dBFS', WS.LEVELS_DB[0] <= -20 && Math.max(...WS.LEVELS_DB) === -19);
    const gap = w.stop('results');
    check('4g results: fade 200 ms + short silence before speech (gap 400 ms)', gap === 400 && ev.fade[0] === 200);
    const n = ev.breath.length, ns = ev.say.length; s.advance(20000);
    check('4h after stop: never another breath, never another line', ev.breath.length === n && ev.say.length === ns);
  }
  {
    const { s, w, ev } = mk(); const t0 = s.clock.t;
    w.start('t'); s.advance(8000);
    check('4i ~8 s: "Still checking more stores." once (the recorded line)', ev.say.length === 1 && ev.say[0].k === 'still' && ev.say[0].t === 'Still checking more stores.' && ev.say[0].at - t0 === 8000);
    check('4j the breath stops before she speaks (never under her voice)', ev.stopNow >= 1);
    s.advance(12000);
    check('4k ~20 s: asks keep waiting or try again', ev.say.length === 2 && ev.say[1].k === 'ask' && /Keep waiting, or try again\?/.test(ev.say[1].t) && w.asked());
    check('4l "keep waiting" -> wait; the search goes on', w.answer('keep waiting') === 'wait' && w.active());
    s.advance(10000);
    check('4m ~30 s: hard stop, said plainly, then nothing more', ev.say.length === 3 && ev.say[2].k === 'hard' && !w.active());
    const n = ev.say.length + ev.breath.length; s.advance(60000);
    check('4n never loops after the hard stop', ev.say.length + ev.breath.length === n);
  }
  {
    const { s, w, ev, set } = mk();
    w.start('t'); s.advance(1500);
    check('4o breathing…', ev.breath.length === 1);
    set({ speaking: true }); s.advance(3200 * 2);
    check('4p while she speaks: breath paused', ev.breath.length === 1);
    set({ speaking: false }); s.advance(3200);
    check('4q she stops: breath resumes', ev.breath.length === 2);
    const g = w.stop('user');
    check('4r he speaks: stop at once (no fade, gap 0)', g === 0 && ev.stopNow >= 1 && ev.fade.length === 0);
  }
  {
    const { s, w, ev } = mk();
    w.start('t'); s.advance(5000);
    check('4s tap / interrupt: instant stop', w.stop('tap') === 0 && ev.stopNow === 1);
    w.start('t'); s.advance(2000); w.stop('background');
    check('4t app to background: stops …', !w.active());
    check('4u … and does not start again by itself', w.start('auto') === false);
    w.unblock();
    check('4v he starts something new: allowed again', w.start('new') === true);
    w.stop('call'); check('4w phone call: stop, no auto-resume', w.start('auto') === false);
  }
  {
    const { s, w, ev, set } = mk(); set({ risk: true });
    w.start('t'); s.advance(10000);
    check('4x live call (its mic could hear it): no breath at all', ev.breath.length === 0);
  }
  {
    const { s, w, ev, WS } = mk();
    WS.cmd('vibrate instead'); w.start('t'); s.advance(5000);
    check('4y vibrate instead: soft pulses, no sound', ev.breath.length === 0 && ev.vib === 2);
    WS.cmd('searching sound off'); w.stop('user'); ev.vib = 0; w.start('t'); s.advance(9000);
    check('4z sound off: no breath, no buzz (the 8 s words still come — narration is its own setting)', ev.breath.length === 0 && ev.vib === 0 && ev.say.length === 1);
  }
  {
    const { WS, store } = (() => { const x = mk(); return { WS: x.WS, store: x.s.store }; })();
    check('4A default: breath on, quietest', WS.settings().mode === 'breath' && WS.settings().level === 0);
    check('4B "searching sound quieter" at quietest -> said back, stays quietest', /already at the quietest/.test(WS.cmd('searching sound quieter').msg));
    check('4C "searching sound louder" x3 -> level 3, then a hard maximum', /louder/.test(WS.cmd('make the searching sound louder').msg) && WS.cmd('searching sound louder') && WS.cmd('searching sound louder') && WS.settings().level === 3 && /loudest/.test(WS.cmd('searching sound louder').msg) && WS.settings().level === 3);
    check('4D 3 dB steps', WS.LEVELS_DB.every((d, i) => i === 0 || d - WS.LEVELS_DB[i - 1] === 3));
    check('4E kept on the phone (localStorage bain:waitsound)', JSON.parse(store['bain:waitsound']).level === 3);
    check('4F "turn off the searching sound" -> off, confirmed aloud', WS.cmd('turn off the searching sound').msg === 'Searching sound off.' && WS.settings().mode === 'off');
    check('4G "words instead" -> words, confirmed', /in words/.test(WS.cmd('words instead').msg) && WS.settings().mode === 'words');
    check('4H "reset sounds" -> breath on, quietest, confirmed', /reset/i.test(WS.cmd('reset sounds').msg) && WS.settings().mode === 'breath' && WS.settings().level === 0);
    check('4I product words are not settings ("sound machine", "white noise machine", "quieter blender")', WS.cmd('sound machine') === null && WS.cmd('white noise machine') === null && WS.cmd('quieter blender') === null && WS.cmd('louder speaker') === null);
    check('4J bare "quieter" only counts while the breath is playing', WS.match('quieter') === null);
  }
  {
    const s = sandbox(['waitsound.js']); const WS = s.ctx.BAIN_WAITSOUND;
    const buf = WS.buildBreathWav(-28), v = new DataView(buf);
    const n = (buf.byteLength - 44) / 2; let peak = 0, cross = 0, prev = 0;
    for (let i = 0; i < n; i++) { const x = v.getInt16(44 + i * 2, true); peak = Math.max(peak, Math.abs(x)); if (prev < 0 && x >= 0) cross++; prev = x; }
    const hz = cross / (n / 16000);
    const dbfs = 20 * Math.log10(peak / 32767);
    check('4K breath WAV: 2.0 s (rise + fade), mono 16 kHz', n === 32000 && v.getUint32(24, true) === 16000);
    check('4L low tone, 150-400 Hz (zero crossings ~196 Hz)', hz >= 150 && hz <= 400, hz);
    check('4M peak level is about -28 dBFS (baked in: iPhone ignores volume)', dbfs <= -26 && dbfs >= -31, dbfs);
    check('4N starts and ends in silence (swell, no click)', Math.abs(v.getInt16(44, true)) < 50 && Math.abs(v.getInt16(44 + (n - 1) * 2, true)) < 50);
  }
}

console.log('\n4b. Breath wired into the Cheaper voice search (turntalk.js)');
{
  const a = makeApp({ webSpeech: true });
  const TT = a.ctx.BAIN_TURNTALK, WS = a.ctx.BAIN_WAITSOUND;
  TT._setSession({ idleS: 30, idleDefers: 0 });
  TT.askServer('red running shoes');
  check('4b1 a search starts the waiter', WS.active());
  a.advance(1400);
  check('4b2 … no breath in the first 1.5 s', !WS.playing());
  a.advance(200);
  check('4b3 … breath after 1.5 s (she is quiet)', WS.playing());
  TT._huntStop();
  check('4b4 he speaks / search cancelled: the breath stops at once', !WS.active() && !WS.playing());
  const src = read('turntalk.js');
  check('4b5 results: breath fades and the answer waits the gap (never over her voice)', /gap = ws\.stop\('results'\)/.test(src) && /if \(gap > 0\) \{ root\.setTimeout\(function \(\) \{ if \(mySeq === turnSeq\) land\(j\); \}, gap\); return; \}/.test(src));
  check('4b6 voice settings are caught before any search ("searching sound off")', /WSc\.cmd\(text\)/.test(src));
  check('4b7 the generic 4 s / 14 s lines give way to waitsound (8 s / 20 s / 30 s)', /if \(ws\) return;   \/\/ apply-five item 4/.test(src));
}

// =====================================================================
console.log('\n5. Distinct vibrations + beeps (voiceprefs.js / beeps.js / cues.js)');
{
  const vib = [];
  const s = sandbox(['voiceprefs.js', 'beeps.js', 'cues.js'], { navigator: { vibrate: (p) => { vib.push(JSON.stringify(p)); return true; } } });
  const V = s.ctx.BAIN_VOICEPREFS, B = s.ctx.BAIN_BEEPS, C = s.ctx.BAIN_CUES;
  const pat = V.BUZZ;
  const shapes = Object.keys(pat).filter((k) => k !== 'breath').map((k) => JSON.stringify(pat[k].web));
  check('5a every event has its own vibration (A-E all different)', new Set(shapes).size === 5, shapes);
  const pulses = (p) => Array.isArray(p) ? Math.ceil(p.length / 2) : 1;
  const total = (p) => Array.isArray(p) ? p.filter((_, i) => i % 2 === 0).reduce((x, y) => x + y, 0) : p;
  check('5b A start = one short pulse; B stop = one LONG pulse (different length)', pulses(pat.start.web) === 1 && pulses(pat.stop.web) === 1 && total(pat.stop.web) >= 3 * total(pat.start.web));
  check('5c C picked = double tap; D error = three short; E results = long then short', pulses(pat.picked.web) === 2 && pulses(pat.error.web) === 3 && pulses(pat.results.web) === 2 && pat.results.web[0] > pat.results.web[2]);
  check('5d iPhone (wrapper styles light / medium / error only): sequences differ per event', new Set(Object.keys(pat).filter((k) => k !== 'breath').map((k) => pat[k].ios.join('+'))).size === 5 && pat.start.ios.join() === 'medium' && pat.stop.ios.join() === 'light' && pat.error.ios.join() === 'error');
  // the beeps
  const H = B.SHAPES.high, L = B.SHAPES.low;
  const ms = (sh) => sh.notes.reduce((a, n) => a + n.ms, 0);
  check('5e HIGH != LOW in pitch (880 up to 1320 Hz vs 440 down to 294 Hz)', H.notes[0].f0 === 880 && H.notes[0].f1 > H.notes[0].f0 && L.notes[0].f0 === 440 && L.notes[0].f1 < L.notes[0].f0 && Math.min(H.notes[0].f0, H.notes[0].f1) > 2 * Math.max(L.notes[0].f1, 294) - 1);
  check('5f HIGH != LOW in length + shape (180 ms crisp rise vs 420 ms soft fall)', ms(H) === 180 && ms(L) === 420 && L.gain < H.gain);
  // pitch check on the real WAV: count zero crossings in the first / last 40 ms
  const hz = (buf, fromMs, toMs) => { const v = new DataView(buf); let c = 0, p = 0; const a0 = Math.round(48 * fromMs), a1 = Math.round(48 * toMs); for (let i = a0; i < a1; i++) { const x = v.getInt16(44 + i * 2, true); if (p < 0 && x >= 0) c++; p = x; } return c / ((toMs - fromMs) / 1000); };
  const hw = B._buildWav(B.HIGH, B.DUR), lw = B._buildWav(B.LOW, B.DUR);
  check('5g HIGH WAV really rises (start < end pitch) and is 180 ms', hz(hw, 10, 50) < hz(hw, 130, 170) && (hw.byteLength - 44) / 2 === 48 * 180, [hz(hw, 10, 50), hz(hw, 130, 170)]);
  check('5h LOW WAV really falls and is 420 ms', hz(lw, 10, 80) > hz(lw, 300, 370) && (lw.byteLength - 44) / 2 === 48 * 420, [hz(lw, 10, 80), hz(lw, 300, 370)]);
  check('5i "got it" tone is two notes, unlike either beep', B.SHAPES.confirm.notes.length === 2 && B.SHAPES.confirm.notes[1].f0 > B.SHAPES.confirm.notes[0].f0);
  // events -> patterns
  vib.length = 0; B.played.length = 0;
  B.playHigh(); B.playLow();
  check('5j listening start -> HIGH + pulse A; stop -> LOW + buzz B', vib[0] === '60' && vib[1] === '[250]' && B.played[0].freq === 880 && B.played[1].freq === 440, { vib, p: B.played });
  vib.length = 0; B.played.length = 0;
  C.fire('picked'); s.advance(1000); C.fire('error'); s.advance(1000); C.fire('results');
  check('5k picked -> double tap + soft two-note; error -> three short; results -> long+short', vib.join(' ') === '[40,70,40] [50,50,50,50,50] [120,80,30]' && B.played.length === 1 && B.played[0].freq === 'confirm', { vib, p: B.played });
  vib.length = 0; C.fire('picked'); C.fire('picked');
  check('5l one event, one cue (a list add + its confirm do not buzz twice)', vib.length <= 1);
  s.advance(1000); vib.length = 0; B.played.length = 0;
  V.cmd('vibration off'); B.setOn(false);
  C.fire('picked'); B.playHigh(); B.playLow(); C.fire('error'); C.fire('results');
  check('5m settings off = silent and no buzz', vib.length === 0 && B.played.length === 0, { vib, p: B.played });
  check('5n unknown / spurious event names do nothing', C.fire('echo') === null && C.fire('') === null);
}
{
  // iPhone wrapper: sequences go over the haptic bridge
  const a = makeApp({ inApp: true });
  const V = a.ctx.BAIN_VOICEPREFS, C = a.ctx.BAIN_CUES;
  const n0 = a.log.native.length;
  C.fire('picked'); a.advance(400);
  const got = a.log.native.slice(n0).filter((m) => m.action === 'haptic').map((m) => m.style);
  check('5o iPhone: picked = two medium taps over the wrapper bridge', got.join() === 'medium,medium', got);
  const n1 = a.log.native.length;
  C.fire('results'); a.advance(400);
  const got2 = a.log.native.slice(n1).filter((m) => m.action === 'haptic').map((m) => m.style);
  check('5p iPhone: results = medium then light', got2.join() === 'medium,light', got2);
  const n2 = a.log.native.length; V.setHaptics(false); C.fire('error'); a.advance(400);
  check('5q iPhone: vibration off -> nothing sent', a.log.native.slice(n2).filter((m) => m.action === 'haptic').length === 0);
}
{
  // events fire from the real code paths
  const a = makeApp({ webSpeech: true });
  const L = a.ctx.BAIN_LIST || a.ctx.BAIN_SHOPLIST, C = a.ctx.BAIN_CUES;
  const before = C.log().length;
  const SL = a.ctx.BAIN_SHOPLIST;
  if (SL) SL.add('eggs', 2);
  check('5r adding to the list fires "picked" (it really is on the list)', !!SL && C.log().slice(before).some((e) => e.kind === 'picked'));
  check('5s buy read-back yes fires "picked" (storegate.js)', /return 'opened';/.test(read('storegate.js')) && /CU\.fire\('picked'\)[\s\S]{0,200}return 'opened';/.test(read('storegate.js')));
  check('5t search answer fires results / error (turntalk + app.js)', /CUr\.fire\('results'\)/.test(read('turntalk.js')) && /CUr\.fire\('error'\)/.test(read('turntalk.js')) && /cue\(S\.results\.length/.test(read('app.js')));
}

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
