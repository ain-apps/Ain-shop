// AIN Shop — test 137 (Dec 27, 2026, Nati: "Let's do it."): learning his words slowly.
//   1. trust the AI / no phone "X — right?" in the live call (Nati's videos: "wanna it", "shelf for kitchen kitchen", "phone limit phone limit")
//   2. personal words first   3. silent learning (3 sightings, memory consent)   4. shared learning (test only, consent OFF by default)
// Simulated scenes (no phone here): the REAL app scripts (lib-fakeapp) and the real server module (hearingfixes.js).
// Typed / simulated words do NOT prove the phone's own hearing — only a real call does.
//   node tests/test-learn-slowly.mjs
import { createHash } from 'node:crypto';
import { makeApp, read } from './lib-fakeapp.mjs';
import * as HFS from '../hearingfixes.js';

let pass = 0, fail = 0;
function check(name, cond, info) {
  if (cond) { pass++; console.log('  ok   ' + name); }
  else { fail++; console.log('  FAIL ' + name + (info !== undefined ? '  -> ' + JSON.stringify(info) : '')); }
}
const J = (o) => JSON.parse(JSON.stringify(o === undefined ? null : o));

// ---- live call scene (as tests/test-allfix-136.mjs) ----
function mkTrack() { return { kind: 'audio', label: '', muted: false, readyState: 'live', enabled: true, level: 0.003, stop() {}, addEventListener() {} }; }
function mkStream(tk) { return { getAudioTracks: () => [tk], getTracks: () => [tk] }; }
function scene(o = {}) {
  const winL = {};
  const app = makeApp({ webSpeech: true, store: Object.assign({ 'bain:notice': '1' }, o.store || {}), before: (ctx) => {
    ctx.BAIN_REPORT_TEST = true;
    ctx.RTCPeerConnection = class {};
    ctx.addEventListener = (t, f) => { (winL[t] = winL[t] || []).push(f); };
    ctx.navigator.mediaDevices = { getUserMedia: () => Promise.resolve(mkStream(mkTrack())) };
  } });
  const A = app.ctx.BAIN_AI, st = A._state, sent = [];
  const tk = mkTrack();
  st.dc = { readyState: 'open', send: (m) => sent.push(JSON.parse(m)), close() {} };
  st.stream = mkStream(tk);
  st.pc = { getStats: () => Promise.resolve(new Map()), getSenders: () => [{ track: tk, replaceTrack: () => Promise.resolve() }], close() {} };
  st.state = 'connecting'; st.maxS = 600;
  A._opened();
  const tick = async (n = 1) => { for (let i = 0; i < n; i++) { app.advance(1000); await app.flush(3); } };
  const heard = (id, text) => { A._event({ type: 'input_audio_buffer.speech_started', item_id: id }); app.advance(800); A._event({ type: 'input_audio_buffer.speech_stopped', item_id: id }); A._event({ type: 'conversation.item.input_audio_transcription.completed', item_id: id, transcript: text }); };
  return { app, A, st, sent, tick, heard };
}
const readBackSaid = (msgs) => msgs.some((m) => /Say only this[^\]]*right\?/i.test(JSON.stringify(m)));
const forcedSearch = (msgs) => msgs.some((m) => m.type === 'response.create' && m.response && m.response.tool_choice);

const base = makeApp({});
const C = base.ctx, TT = C.BAIN_TURNTALK, WI = C.BAIN_WHOLEITEM, HL = C.BAIN_HEARLEARN, PM = C.BAIN_PROFILE;

console.log('\n1. Trust the AI: no phone "X — right?" in the live call');
{
  check('1a hearlearn.js is loaded by the page (index.html) and the read-back switch is OFF by default', !!HL && HL.flag('readback') === false && HL.flag('ownfirst') === true);
  const L = TT._needsRepeatBackLive;
  check('1b video "wanna it" / "I wanna it" is not garble', L('wanna it') === false && L('I wanna it') === false, [L('wanna it'), L('I wanna it')]);
  check('1c video "phone limit phone limit": a repeated phrase is NOT garble any more (the old rule said yes)', L('phone limit phone limit') === false && TT._needsRepeatBack('phone limit phone limit') === true);
  check('1d video "shelf for kitchen kitchen": a doubled word is not garble', L('shelf for kitchen kitchen') === false && L('kitchen kitchen') === false);
  check('1e two invented words are still marked garbled (the AI gets the note, not a read-back)', L('zorbo blarf') === true);
  check('1f one word is never garbled, a size request is never garbled', L('zorbo') === false && L('size 44') === false);
  check('1g video "or the kitchen" is not held as a brand start (determiner before the word)', WI.isFragment('or the kitchen') === false && WI.isFragment('the kitchen') === false);
  check('1h a real brand start is still held ("the north", "new")', WI.isFragment('the north') === true && WI.isFragment('new') === true);
  check('1i video doubling: "or the kitchen" + "shelf in the kitchen" -> said once', WI.merge('or the kitchen', 'shelf in the kitchen') === 'shelf in the kitchen', WI.merge('or the kitchen', 'shelf in the kitchen'));
  check('1j the old joins still work ("red shoes and" + "a blue hat")', WI.merge('red shoes and', 'a blue hat') === 'red shoes and blue hat', WI.merge('red shoes and', 'a blue hat'));
  check('1k a brand start joins the next words only when they complete the brand', WI.completesBrand('I want the north', 'face jacket') === true && WI.completesBrand('or the kitchen', 'shelf in the kitchen') === false);
}
{
  const sc = scene();
  const n = sc.sent.length;
  sc.heard('g1', 'zorbo blarf');
  await sc.tick(3);
  const after = sc.sent.slice(n);
  check('1l live garbled words: no read-back, no forced search, the AI gets the "go by the voice" note', !readBackSaid(after) && !forcedSearch(after) && !sc.st.heldRepeat && after.some((m) => /never read their words back/.test(JSON.stringify(m))), after.map((m) => JSON.stringify(m).slice(0, 160)));
}
{
  const sc = scene();
  const n = sc.sent.length;
  sc.heard('w1', 'I wanna it');
  await sc.tick(3);
  const after = sc.sent.slice(n);
  check('1m live "I wanna it": no "— right?" read-back', !readBackSaid(after) && !sc.st.heldRepeat, after.map((m) => JSON.stringify(m).slice(0, 160)));
}
{
  const sc = scene({ store: { 'bain:learn:readback': 'on' } });
  sc.heard('r1', 'zorbo blarf');
  await sc.tick(1);
  check('1n kill switch: bain:learn:readback = on brings back the test 136 read-back exactly', !!sc.st.heldRepeat && sc.st.heldRepeat.text === 'zorbo blarf', sc.st.heldRepeat);
}

console.log('\n2. Personal words first (+ approved shared fixes; personal wins)');
{
  const app = makeApp({}); const H2 = app.ctx.BAIN_HEARLEARN, P2 = app.ctx.BAIN_PROFILE;
  P2.setConsent('yes');
  P2.apply({ kind: 'remember_word', heard: 'zorbo', meant: 'zorba' });
  H2._setShared({ fixes: [{ heard: 'zorbo', meant: 'zorro' }, { heard: 'blarfo', meant: 'blare' }] });
  const r = H2.ownFix('zorbo blarfo shoes');
  check('2a his own word wins over a shared fix for the same word; the other shared fix applies', r.text === 'zorba blare shoes', J(r));
  check('2b the shared change is marked as shared', r.changes.some((c) => c.from === 'blarfo' && c.kind === 'shared'), J(r.changes));
  H2._setShared({ off: true, fixes: [{ heard: 'blarfo', meant: 'blare' }] });
  check('2c the owner\'s global off switch: shared fixes are not used', H2.ownFix('blarfo shoes').text === 'blarfo shoes');
  check('2d a shared fix of real words ("shoes" -> "socks") is never used unless marked clear-cut', !H2.sharedUsable({ heard: 'shoes', meant: 'socks' }) && H2.sharedUsable({ heard: 'shoes', meant: 'socks', clear: true }));
  check('2e a fix turned off by the owner is never used', !H2.sharedUsable({ heard: 'blarfo', meant: 'blare', off: true }));
  P2.setConsent('no');
  H2._setShared({ fixes: [] });
  check('2f memory off: his own words are not applied', H2.ownFix('zorbo shoes').text === 'zorbo shoes');
}
{
  const sc = scene();
  const P3 = sc.app.ctx.BAIN_PROFILE; P3.setConsent('yes'); P3.apply({ kind: 'remember_word', heard: 'zorbo', meant: 'zorba' });
  const n = sc.sent.length;
  sc.heard('o1', 'zorbo shoes');
  await sc.tick(3);
  const after = sc.sent.slice(n).map((m) => JSON.stringify(m));
  check('2g live: his word list fixes the words BEFORE the checks; the AI is told up front', after.some((s) => /zorba shoes/.test(s) && /saved word list/.test(s)), after.map((s) => s.slice(0, 200)));
}

console.log('\n3. Silent learning on this phone (3 separate turns, memory consent only)');
{
  check('3a pairsFrom: an unknown word that sounds like the AI\'s search word', JSON.stringify(J(HL.pairsFrom('zorbo shoes', 'zorba shoes'))) === '[{"heard":"zorbo","meant":"zorba"}]', J(HL.pairsFrom('zorbo shoes', 'zorba shoes')));
  check('3b nothing when the words are the same / unrelated', HL.pairsFrom('red shoes', 'red shoes').length === 0 && HL.pairsFrom('zorbo shoes', 'lamp').length === 0);
  check('3c a pair with digits or his own name is never kept', HL.cleanPair({ heard: 'size 10', meant: 'size ten' }) === null && HL.cleanPair({ heard: 'dana', meant: 'diana' }, 'Dana') === null);
  const app = makeApp({}); const H3 = app.ctx.BAIN_HEARLEARN, P3 = app.ctx.BAIN_PROFILE;
  P3.setConsent('yes');
  const words = () => J(P3.wordList()).filter((w) => w.how === 'silent');
  H3.observe('zorbo shoes', 'zorba shoes'); app.advance(5000); H3.observe('zorbo shoes', 'zorba shoes');
  check('3d a retried search within 20 s counts once', words().length === 0 && J(H3.candidates())[0].n === 1, J(H3.candidates()));
  app.advance(30000); H3.observe('zorbo shoes', 'zorba shoes');
  check('3e not after 2 sightings', words().length === 0);
  app.advance(30000); const r = H3.observe('zorbo shoes', 'zorba shoes');
  check('3f the 3rd separate sighting joins his word list (how: silent)', words().length === 1 && words()[0].heard === 'zorbo' && words()[0].meant === 'zorba' && r.activated.length === 1, words());
  P3.apply({ kind: 'remember_word', heard: 'glorpa', meant: 'glorp' });
  check('3g a learned word never replaces a word he taught', P3.learnWord('glorpa', 'gloria') === null && J(P3.wordList()).find((w) => w.heard === 'glorpa').meant === 'glorp');
  check('3h "what words have you learned" lists them by voice', /zorbo means zorba/.test(H3.listLine()) && /learned by myself/.test(H3.listLine()), H3.listLine());
  P3.wipe();
  check('3i "forget everything" also forgets the candidates', H3.candidates().length === 0 && P3.wordList().length === 0);
  const app2 = makeApp({}); const H4 = app2.ctx.BAIN_HEARLEARN, P4 = app2.ctx.BAIN_PROFILE;
  P4.setConsent('no');
  for (let i = 0; i < 5; i++) { H4.observe('zorbo shoes', 'zorba shoes'); app2.advance(30000); }
  check('3j memory off: nothing learned, nothing kept', H4.observe('zorbo shoes', 'zorba shoes') === null && H4.candidates().length === 0 && P4.wordList().length === 0);
  check('3k word cap stays 40 (a silent word never pushes out a word he said)', /MAX_WORDS = 40/.test(read('profilememory.js')));
}
{
  check('3l bare correction answering her check ("Did you mean …?") is his meaning', HL.bareCorrection('the pillow', 'Did you mean "Wanna it — right?"') === 'the pillow' && HL.bareCorrection('no, the pillow', 'Wanna it — right?') === 'the pillow');
  check('3m a plain yes / no / long sentence / "I said …" is not a bare correction', HL.bareCorrection('yes', 'Did you mean X?') === null && HL.bareCorrection('no', 'X — right?') === null && HL.bareCorrection('a really long answer with many words', 'Did you mean X?') === null && HL.bareCorrection('I said the pillow', 'Did you mean X?') === null);
  check('3n no check line from her = not a correction', HL.bareCorrection('the pillow', 'I found three pillows.') === null);
  const sc = scene();
  const P5 = sc.app.ctx.BAIN_PROFILE; P5.setConsent('yes');
  sc.heard('b1', 'zorbo shoes'); await sc.tick(2);
  sc.st.lastSaid = 'Did you mean zorbo shoes?'; sc.st.spokeEnd = sc.app.ctx.Date.now();
  sc.heard('b2', 'zorba shoes'); await sc.tick(2);
  check('3o live bare correction is learned (memory on; the same sounds-close rule decides)', J(P5.wordList()).some((w) => w.heard === 'zorbo' && w.meant === 'zorba'), J(P5.wordList()));
}

console.log('\n4. Shared learning: phone side (OFF until his yes; text pairs only)');
{
  const app = makeApp({}); const H5 = app.ctx.BAIN_HEARLEARN;
  const posts = () => app.log.fetches.filter((f) => /\/api\/hearing-fixes$/.test(f.url));
  check('4a accent help is OFF by default', H5.shareOn() === false);
  check('4b consent off: nothing is sent', H5.queueShare([{ heard: 'zorbo', meant: 'zorba' }], true) === 0 && posts().length === 0);
  H5.setShare(true);
  check('4c on: one text pair sent', H5.queueShare([{ heard: 'zorbo', meant: 'zorba' }], true) === 1 && posts().length === 1);
  const b = posts()[0].body;
  check('4d the body is ONLY {device, pairs:[{heard, meant, ok, lang}]} — no name, email, address, order or audio', JSON.stringify(Object.keys(b)) === '["device","pairs"]' && JSON.stringify(Object.keys(b.pairs[0])) === '["heard","meant","ok","lang"]' && /^[a-f0-9]{32}$/.test(b.device), b);
  check('4e the same pair is sent at most once a day', H5.queueShare([{ heard: 'zorbo', meant: 'zorba' }], true) === 0);
  let sent = 0; for (let i = 0; i < 30; i++) sent += H5.queueShare([{ heard: 'zorbo' + String.fromCharCode(97 + (i % 26)) + (i >= 26 ? 'x' : ''), meant: 'zorba' }], true);
  check('4f at most 20 pairs a day from one phone', sent === 19, sent);
  H5.setShare(false);
  check('4g off again: nothing is sent', H5.queueShare([{ heard: 'glorpo', meant: 'glorp' }], true) === 0);
  check('4h voice: "help AIN Shop understand accents" asks yes/no first', H5.command('help ain shop understand accents', () => {}) === 'share-ask' && H5.askPending());
  check('4i ... "yes" turns it on', H5.command('yes', () => {}) === 'share-yes' && H5.shareOn());
  check('4j "stop sharing word fixes" turns it off', H5.command('stop sharing word fixes', () => {}) === 'share-off' && !H5.shareOn());
  const html = read('pages/index.html'), priv = read('pages/privacy.html');
  check('4k settings switch with the exact consent words, Off pressed by default', /Help AIN Shop understand accents/.test(html) && /data-sharefix="off"[^>]*aria-pressed="true"|aria-pressed="true"[^>]*data-sharefix="off"/.test(html));
  check('4l privacy page explains the word fixes (English + Hebrew)', /id="words"/.test(priv) && /id="words-he"/.test(priv));
}

console.log('\n5. Shared learning: server side (test flag only; review threshold; approved only; Nati decides)');
{
  const hash = async (s) => createHash('sha256').update(s).digest('hex');
  const dev = (i) => (i.toString(16).padStart(2, '0')).repeat(16);
  const off = {};
  check('5a without HEARING_SHARE_TEST = "1" (live): receive writes nothing, served is empty', J(await HFS.receive(off, { device: dev(1), pairs: [{ heard: 'zorbo', meant: 'zorba' }] }, hash)).off === true && (await HFS.served(off)).fixes.length === 0);
  check('5b the module never touches BAIN_DB', !/env\.BAIN_DB|BAIN_DB\.prepare/.test(read('hearingfixes.js')));
  HFS._resetMemStore();
  const env = { HEARING_SHARE_TEST: '1' };
  for (let i = 1; i <= 4; i++) await HFS.receive(env, { device: dev(i), pairs: [{ heard: 'zorbo', meant: 'zorba', ok: true }] }, hash);
  await HFS.receive(env, { device: dev(1), pairs: [{ heard: 'zorbo', meant: 'zorba', ok: true }] }, hash);
  let row = (await HFS.ownerList(env)).fixes.find((f) => f.heard === 'zorbo');
  check('5c 4 different phones (one twice) = still collecting', row && row.users === 4 && row.status === 'collecting', row);
  check('5d not ready: the owner cannot approve it yet', J(await HFS.ownerDecide(env, { heard: 'zorbo', meant: 'zorba', action: 'approve' })).error === 'not_ready');
  await HFS.receive(env, { device: dev(5), pairs: [{ heard: 'zorbo', meant: 'zorba', ok: true }] }, hash);
  row = (await HFS.ownerList(env)).fixes.find((f) => f.heard === 'zorbo');
  check('5e 5 different phones, mostly worked = waits for the owner\'s Yes/No (review)', row.status === 'review', row);
  check('5f nothing reaches anyone before the owner says Yes', (await HFS.served(env)).fixes.length === 0);
  check('5g owner Yes -> served in /api/hearing-fixes.json', J(await HFS.ownerDecide(env, { heard: 'zorbo', meant: 'zorba', action: 'approve' })).ok === true && (await HFS.served(env)).fixes.some((f) => f.heard === 'zorbo' && f.meant === 'zorba'));
  await HFS.ownerDecide(env, { heard: 'zorbo', meant: 'zorba', action: 'off' });
  check('5h per-fix off switch removes it from everyone', (await HFS.served(env)).fixes.length === 0);
  for (let i = 1; i <= 6; i++) await HFS.receive(env, { device: dev(10 + i), pairs: [{ heard: 'glorpo', meant: 'glorp', ok: i > 4 }] }, hash);
  row = (await HFS.ownerList(env)).fixes.find((f) => f.heard === 'glorpo');
  check('5i 6 phones but mostly "it did not work" = never sent for review', row.status === 'collecting', row);
  const many = []; for (let i = 0; i < 20; i++) many.push({ heard: 'blarf' + String.fromCharCode(97 + i), meant: 'blare' });
  const r1 = await HFS.receive(env, { device: dev(99), pairs: many }, hash);
  const r2 = await HFS.receive(env, { device: dev(99), pairs: [{ heard: 'wibblo', meant: 'wibble' }] }, hash);
  check('5j daily limit per phone (20)', r1.stored === 20 && r2.stored === 0, [r1, r2]);
  check('5k bad device id / personal-looking data is refused', J(await HFS.receive(env, { device: 'someone@example.com', pairs: [{ heard: 'zorbo', meant: 'zorba' }] }, hash)).error === 'bad_request' && HFS.cleanPair({ heard: 'size 10', meant: 'size ten' }) === null);
  const w = read('_worker.js');
  check('5l worker: GET /api/hearing-fixes.json, POST /api/hearing-fixes (same origin), owner list + decide behind the owner PIN', /\/api\/hearing-fixes\.json/.test(w) && /\/api\/hearing-fixes'\) \{[^\n]*\n\s*if \(!sameOrigin/.test(w) && /\/api\/owner\/hearing-fixes/.test(w) && /\/api\/owner\/hearing-fix'/.test(w));
  const admin = read('admin-page.js');
  check('5m admin page: Yes / No / Off buttons for the review list', /hearing-fix/.test(admin) && /Yes/.test(admin) && /No/.test(admin));
}

console.log('\n6. Build label');
{
  check('6a test 140 everywhere (page, service worker, voice mode)', /AIN Shop test 148/.test(read('pages/index.html')) && /test148/.test(read('sw.js')) && /BUILD = 'test 148'/.test(read('voicemode.js')));   // test 142 re-pin
  check('6b hearlearn.js is in the offline shell', /'hearlearn\.js'/.test(read('sw.js')));
}

console.log(`\n${pass} passed, ${fail} failed (typed / simulated words — not proof of the phone's own hearing)`);
process.exit(fail ? 1 : 0);
