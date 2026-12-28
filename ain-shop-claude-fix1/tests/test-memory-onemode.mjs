// AIN Shop — Dec 24, 2026: memory (with his yes, on the phone) + ONE voice mode + the free
// voice-recognition items (numbers/sizes rule, personal word list, "what she heard" record).
// Runs the REAL page scripts in the whole-app sandbox (tests/lib-fakeapp.mjs): no network
// (every fetch is recorded and must never carry memory), no keys, writes nothing.
// Run:  node tests/test-memory-onemode.mjs
import fs from 'node:fs';
import path from 'node:path';
import { makeApp, read, ROOT } from './lib-fakeapp.mjs';

let pass = 0, fail = 0;
const fails = [];
function check(name, cond, info) {
  if (cond) { pass++; console.log('  ok   ' + name); }
  else { fail++; fails.push(name); console.log('  FAIL ' + name + (info !== undefined ? '  -> ' + JSON.stringify(info).slice(0, 400) : '')); }
}
function app(store) {
  const a = makeApp({ inApp: false, store: Object.assign({ 'bain:notice': '1' }, store || {}) });
  if (a.failed.length) throw new Error('scripts failed: ' + JSON.stringify(a.failed));
  // the sandbox has no dialog DOM: a stand-in for the big Yes/No box with the same API
  const LG = a.ctx.AIN_LEGAL; let box = null;
  LG.confirm = (o) => { box = o; return 'asked'; };
  LG.pending = () => !!box; LG.kind = () => (box ? 'confirm' : null);
  LG._yes = () => { const b = box; box = null; if (b && b.onYes) b.onYes(); };
  LG._no = () => { const b = box; box = null; if (b && b.onNo) b.onNo(); };
  LG.ask = (o) => { box = { kind: 'delete' }; return 'asked'; };
  return a;
}
function say(a, text, mode = 'typed') {
  const out = [];
  const id = a.ctx.BAIN_COMMANDS.handle(text, mode, (l) => out.push(String(l)));
  return { id, said: out.join(' | ') };
}
const PROFILE = (a) => JSON.parse(a.store['bain:profile'] || '{}');

console.log('== ONE voice mode ==');
{
  const a = app({ 'bain:voicemode': 'cheaper' });
  const VM = a.ctx.BAIN_VOICEMODE;
  check('O1 one mode: a stored "cheaper" from an old build is ignored — the live voice is what a tap starts', VM.ONE_MODE === true && VM.chosen() === 'better' && VM.effective() === 'better');
  const r = say(a, 'use the cheaper voice');
  check('O2 "use the cheaper voice" is not a switch: one plain line, still the live voice', r.id === 'voicemode' && /just one voice/i.test(r.said) && VM.effective() === 'better', r);
  check('O2b the line never quotes words he would say back (echo guard)', !/"/.test(r.said) && !/use the/i.test(r.said));
  const r2 = say(a, 'use the better voice'), r3 = say(a, 'switch voices');
  check('O3 "better voice" / "switch voices" → the same one-voice line', /just one voice/i.test(r2.said) && /just one voice/i.test(r3.said), [r2, r3]);
  const w = say(a, 'which voice am I using');
  check('O4 "which voice am I using" → the live voice + minutes left (+ the voice name)', /live voice/i.test(w.said) && /minutes? of it left/i.test(w.said) && /Marin|voice is/i.test(w.said) && !/cheaper|better voice/i.test(w.said), w);
  check('O5 cost unchanged: 30 live minutes a day, ~2.5 cents a minute', VM.LIMIT_MIN === 30 && VM.WARN_MIN === 25 && VM.CENTS_PER_MIN === 2.5);
}
{
  const day = new Date(1_800_000_000_000); const d = day.getFullYear() + '-' + ('0' + (day.getMonth() + 1)).slice(-2) + '-' + ('0' + day.getDate()).slice(-2);
  const a = app({ 'bain:bettermin': JSON.stringify({ day: d, ms: 30 * 60000, warned: true, over: true }) });
  const VM = a.ctx.BAIN_VOICEMODE;
  check('O6 safety net: today\'s 30 minutes used up → the phone voice answers (silently, not a mode he picks)', VM.effective() === 'cheaper' && VM.chosen() === 'better');
  const w = say(a, 'which voice am I using');
  check('O7 … and one plain line says so (no "cheaper voice" mode name)', /phone's own voice/.test(w.said) && !/cheaper voice/i.test(w.said), w);
  const u = say(a, 'use the better voice');
  check('O8 asking for the live voice when it is used up → the plain used-up line', /used up/.test(u.said) && /phone's own voice/.test(u.said), u);
}
{
  const a = app();
  const VM = a.ctx.BAIN_VOICEMODE;
  const line = VM.onLimit('limit');
  check('O9 the server refuses the live call → one plain line, the phone voice carries on', /live voice can't start/.test(line) && !/cheaper/i.test(line) && VM.effective() === 'cheaper', line);
  const L = VM._lines.en;
  check('O10 every safety-net line is plain words, never the Better/Cheaper names', [L.fellBack, L.serverLimit, L.betterUsedUp, L.whichOver, L.warn(5)].every((x) => !/cheaper voice|better voice/i.test(x)));
}

console.log('== ONE voice: the greeting ==');
async function openCall(store, prep) {
  const sent = []; let dc = null;
  const a = makeApp({ webrtc: true, store: Object.assign({ 'bain:notice': '1' }, store || {}), before(ctx) {
    ctx.RTCPeerConnection = class { addTrack() {} getSenders() { return []; } close() {}
      createDataChannel() { dc = { readyState: 'open', send: (m) => sent.push(JSON.parse(m)), close() {} }; return dc; }
      createOffer() { return Promise.resolve({ type: 'offer', sdp: 'v=0' }); } setLocalDescription() { return Promise.resolve(); } setRemoteDescription() { return Promise.resolve(); } };
    ctx.fetch = (url) => { if (String(url).includes('/api/ai/session')) return Promise.resolve({ ok: true, status: 201, headers: { get: (k) => (k === 'x-bain-call' ? 'rtc_t' : k === 'x-bain-max-seconds' ? '600' : null) }, text: () => Promise.resolve('v=0\r\n') }); return new Promise(() => {}); };
  } });
  if (prep) prep(a.ctx);
  try { a.ctx.BAIN_TOUR && a.ctx.BAIN_TOUR.markSeen && a.ctx.BAIN_TOUR.markSeen(); } catch (e) {}
  a.ctx.BAIN_AI.start(); await a.flush(20);
  if (dc) { dc.onopen(); await a.flush(5); }
  return { a, sent, dc };
}
{
  const named = { 'bain:name': JSON.stringify({ name: 'Nati', asked: true, skipped: false, asks: 1, confirmed: true }) };   // test 138: a confirmed name (no one-time re-check)
  const off = await openCall(named);
  const allOff = JSON.stringify(off.sent);
  // test 136 (Dec 27 option 1D, intentional change): no phone voice in a live call — the LIVE voice greets, without the name
  // test 138 (Nati decision 1, Dec 27, intentional change): memory off — the live voice greets with the FIRST NAME only (the name on
  // the screen is the name she says); no phone voice; nothing else personal is shared (G4 below). A confirmed name: no re-check.
  const named138 = off.sent.find((m) => m.type === 'response.create' && m.response && /Greet the person/.test(m.response.instructions || ''));
  check('G1 (test 138) memory not on: the live voice greets with the first name, no phone voice, no re-check for a confirmed name', !!named138 && /Hello, Nati\. What are you looking for today\?/.test(named138.response.instructions) && !/still Nati/.test(named138.response.instructions) && !off.a.ctx.BAIN_AI._state.localGreetText && off.a.ctx.BAIN_AI._state.greetVoiceNamed === true, named138 && named138.response.instructions);
  off.a.ctx.BAIN_AI.stop('user');
  const on = await openCall(Object.assign({ 'bain:profile': JSON.stringify({ v: 1, consent: 'yes', brands: [], avoid: [], words: [], buys: [], notes: [], heard: [] }) }, named));
  const greet = on.sent.find((m) => m.type === 'response.create' && m.response && /Greet the person/.test(m.response.instructions || ''));
  check('G2 memory on (his yes): ONE voice — the live voice itself greets him by name, no phone voice first', !!greet && /Hello, Nati/.test(greet.response.instructions) && !on.a.ctx.BAIN_AI._state.localGreetText, greet && greet.response.instructions);
  const ses = on.sent.find((m) => m.type === 'session.update' && m.session && m.session.instructions);
  check('G3 memory on: the call instructions carry the MEMORY section (soft preference, never hide results)', !!ses && /MEMORY \(the person said yes/.test(ses.session.instructions) && /NEVER hide/.test(ses.session.instructions));
  const sesOff = off.sent.find((m) => m.type === 'session.update' && m.session && m.session.instructions);
  // test 138 round 2 (Nati, Dec 27: "Make everything on, memory not only test, live too.", intentional change): never answered = memory ON
  check('G4 (round 2) memory never answered = ON by default: the instructions carry the MEMORY section', !!sesOff && /MEMORY \(the person said yes/.test(sesOff.session.instructions) && !/nothing personal from this phone is shared/.test(sesOff.session.instructions));
  const offNo = await openCall(Object.assign({ 'bain:profile': JSON.stringify({ v: 1, consent: 'no', brands: [], avoid: [], words: [], buys: [], notes: [], heard: [] }) }, named));
  const sesNo = offNo.sent.find((m) => m.type === 'session.update' && m.session && m.session.instructions);
  check('G4b memory turned OFF by him: the instructions say nothing personal is shared', !!sesNo && /nothing personal from this phone is shared/.test(sesNo.session.instructions));
  offNo.a.ctx.BAIN_AI.stop('user');
  check('G5 the greeting never blocks listening: the mic opens with the call (no wait for the greeting)', on.a.ctx.BAIN_AI._state.state === 'on');
  on.a.ctx.BAIN_AI.stop('user');
}

console.log('== memory: ON by default (test 138 round 2), on the phone ==');
{
  const a = app({ 'bain:name': JSON.stringify({ name: 'Nati', asked: true, skipped: false, asks: 1 }) });
  const P = a.ctx.BAIN_PROFILE;
  // test 138 round 2 (intentional change, Nati Dec 27 "Make everything on"): never answered = ON; nothing stored as his answer
  check('M0 (round 2) never answered: memory is ON by default, and no answer is stored for him', P.consent() === 'yes' && P.on() && P.byDefault() && P.rawConsent() === null);
  const r1 = say(a, 'remember I like Nike');
  check('M1 (round 2) "remember I like Nike" → saved at once, no question', r1.id === 'profile' && !/May I remember things about you/.test(r1.said) && PROFILE(a).brands.some((b) => b.name === 'nike' && b.like), r1);
  check('M2 (round 2) the first save under the default says ONCE that memory is on and how to stop it', /Memory is on, on this phone only\. Say "memory off" any time to stop\./.test(r1.said) && PROFILE(a).consent === null, [r1, PROFILE(a)]);
  const r2 = say(a, 'remember I like Adidas');
  check('M2b … and never again', /you like Adidas/.test(r2.said) && !/Say "memory off"/.test(r2.said), r2.said);
  say(a, 'forget Adidas');
  say(a, 'remember my shoe size is ten');
  check('M3 "remember my shoe size is ten" → sizes.js (one copy of sizes), number rule: 10', a.ctx.BAIN_SIZES.get('shoes') === '10', a.ctx.BAIN_SIZES.all());
  say(a, "remember I don't like Walmart");
  check('M4 "remember I don\'t like Walmart" → a soft dislike (not the never-search setting)', PROFILE(a).avoid.some((s) => s.name === 'Walmart') && !(a.ctx.BAIN_EXCLUDED.list() || []).length, PROFILE(a).avoid);
  say(a, 'remember when I say sam edleman I mean Sam Edelman');
  check('M5 "remember when I say X I mean Y" → his personal word list', PROFILE(a).words.some((w) => w.heard === 'sam edleman' && w.meant === 'sam edelman'), PROFILE(a).words);
  const rb = say(a, 'what do you remember about me');
  check('M6 "what do you remember about me" reads it all back: name, size, brands, dislikes, words, voice', rb.id === 'profile' && /Memory is on/.test(rb.said) && /Nati/.test(rb.said) && /shoes 10/.test(rb.said) && /Nike/.test(rb.said) && /Walmart/.test(rb.said) && /sam edleman means sam edelman/.test(rb.said) && /My voice: Marin/.test(rb.said), rb.said);
  const f = say(a, 'forget Nike');
  check('M7 "forget Nike" → gone from this phone', f.id === 'profile' && !PROFILE(a).brands.some((b) => b.name === 'nike'), f);
  check('M7b "forget my location" / "forget number 2" are NOT taken by memory (vcmd keeps them)', a.ctx.BAIN_PROFILE.parse('forget my location') === null && a.ctx.BAIN_PROFILE.parse('forget number 2') === null);
  const b = say(a, 'I bought milk');
  check('M8 past buys only from his own words: "I bought milk" (memory on) → saved', PROFILE(a).buys.some((x) => x.item === 'milk'), [b, PROFILE(a).buys]);
  const before = PROFILE(a).buys.length;
  try { a.ctx.BAIN_HIST.record({ title: 'Nike Air Max', store: 'Nike', url: 'https://nike.com/x', price: 99 }, 'buy'); } catch (e) {}
  try { a.ctx.BAIN_HIST.record({ title: 'Socks', store: 'Target', url: 'https://target.com/y', price: 5 }, 'open'); } catch (e) {}
  check('M9 a Buy tap / store open / search NEVER becomes a past buy', PROFILE(a).buys.length === before);
  check('M10 the AI rule (memory on) lists what he saved + soft-preference wording', /brands or stores they do not like: Walmart/.test(P.rule()) && /shoes 10/.test(P.rule()) && /SOFT preference/.test(P.rule()), P.rule());
  // soft order
  const list = [{ title: 'Walmart socks', store: 'Walmart' }, { title: 'Adidas socks', store: 'Target' }, { title: 'Nike crew socks', store: 'Amazon' }];
  say(a, 'remember I like Nike'); // memory on: saved straight away
  const ranked = P.rankResults(list.slice());
  check('M11 soft preference: liked brand first, disliked store last, NOTHING removed', ranked.length === 3 && ranked[0].title === 'Nike crew socks' && ranked[2].store === 'Walmart', ranked.map((x) => x.title));
  const why = say(a, 'did you use my memory');
  check('M12 "did you use my memory?" says exactly what it did', /Yes\. I put Nike first/.test(why.said) && /Walmart last/.test(why.said) && /Nothing was hidden/.test(why.said), why.said);
  // corrections → word list
  const pair = P.noteCorrection('sam edleman boots size 10', 'sam edelman boots size 10');
  check('M13 "no, I said Sam Edelman" → the word that sounded different is learned', pair && pair.heard === 'edleman' && pair.meant === 'edelman', pair);
  check('M14 a known word is never learned from a correction ("bed" → "red" would break "bed sheets")', P.noteCorrection('bed shoes', 'red shoes') === null);
  check('M15 his word list is applied to what she hears next time', P.fixHeard('edleman shoes').text === 'edelman shoes');
  // heard record
  P.noteHeard('red ties'); P.noteHeard('sam edelman size 10');
  const h = say(a, 'what did you hear');
  check('M16 "what did you hear" reads back the private record (newest first)', /sam edelman size 10\. red ties/.test(h.said), h.said);
  const hw = say(a, 'delete what you heard');
  check('M17 "delete what you heard" clears it', /deleted what I heard/.test(hw.said) && PROFILE(a).heard.length === 0, hw);
  // no network
  const net = JSON.stringify(a.log.fetches);
  check('M18 nothing from memory left the phone (no request carries his saved words)', !/edleman|Walmart|milk|bain:profile/i.test(net), a.log.fetches.map((f2) => f2.url));
  check('M19 profilememory.js has no network code at all', !/fetch\(|sendBeacon|XMLHttpRequest/.test(read('profilememory.js').replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '')));
  // delete my memory
  a.ctx.BAIN_SHOPLIST && a.ctx.BAIN_SHOPLIST.add && a.ctx.BAIN_SHOPLIST.add('milk', 1);
  const listBefore = a.ctx.BAIN_SHOPLIST ? a.ctx.BAIN_SHOPLIST.count() : 0;
  const w = say(a, 'delete my memory');
  check('M20 "delete my memory" asks first (the big yes/no box), nothing deleted yet', w.id === 'profile' && /Delete my memory of you\?/.test(w.said) && a.ctx.AIN_LEGAL.pending() && PROFILE(a).brands.length > 0, w);
  a.ctx.AIN_LEGAL._yes();
  check('M21 … his yes deletes the memory: profile, sizes, name, favorites — lists and settings stay', PROFILE(a).brands.length === 0 && PROFILE(a).consent === null && !a.ctx.BAIN_SIZES.get('shoes') && !a.ctx.BAIN_NAME.has() && (a.ctx.BAIN_SHOPLIST ? a.ctx.BAIN_SHOPLIST.count() === listBefore : true));
}
{
  const a = app();
  const offr = say(a, 'turn off memory');
  check('M22 (round 2) "turn off memory" → memory off, stored as HIS answer, nothing saved', a.ctx.BAIN_PROFILE.consent() === 'no' && PROFILE(a).consent === 'no' && /memory is off/i.test(offr.said) && !(PROFILE(a).brands || []).length, offr);
  const r = say(a, 'remember I like Adidas');
  check('M23 memory off: "remember …" saves nothing and says so plainly (no question again)', /Memory is off/.test(r.said) && !(PROFILE(a).brands || []).length, r);
  check('M24 memory off: "I bought milk" goes on exactly as before (memory does not take it)', a.ctx.BAIN_PROFILE.command('I bought milk') === null);
  a.ctx.BAIN_PROFILE.noteHeard('red ties');
  check('M25 memory off: nothing is kept of what she heard', !(PROFILE(a).heard || []).length);
  a.ctx.BAIN_SIZES.set('shoes', '10');
  check('M26 memory off: saved sizes are NOT given to the voice assistant', !/shoes 10/.test(a.ctx.BAIN_SIZES.sizesRule()) && /not shared/.test(a.ctx.BAIN_SIZES.sizesRule()));
  check('M27 memory off: the AI rule shares nothing personal', /nothing personal from this phone is shared/.test(a.ctx.BAIN_PROFILE.rule()) && !/Adidas|shoes/.test(a.ctx.BAIN_PROFILE.rule()));
  check('M28 memory off: his word list is not applied (and nothing was learned)', a.ctx.BAIN_PROFILE.fixHeard('edleman shoes').text === 'edleman shoes' && a.ctx.BAIN_PROFILE.noteCorrection('sam edleman', 'sam edelman') === null);
  const on = say(a, 'turn on memory');
  check('M29 "turn on memory" by voice → on', a.ctx.BAIN_PROFILE.consent() === 'yes' && /memory is on/i.test(on.said), on);
  say(a, 'turn off memory'); a.ctx.BAIN_PROFILE.noteHeard('red ties');
  const o2 = PROFILE(a);
  check('M29b (round 2) off stays off across other saves (a plain save never turns the default back on)', a.ctx.BAIN_PROFILE.consent() === 'no' && o2.consent === 'no');
}
{
  const a = app();
  const s1 = say(a, 'my shoe size is 10');
  const spoke = a.log.spoken.join(' | ') + ' ' + (a.els.announce ? a.els.announce.textContent : '');
  check('M30 (round 2) saving a size the old way asks NO memory question (memory is already on by default)', s1.id === 'sizes' && !a.ctx.BAIN_PROFILE.askPending() && !/May I remember things about you/.test(spoke), spoke);
  a.ctx.AIN_LEGAL.clearAll();
  check('M31 "delete my data" (clearAll) erases memory with everything else', !a.store['bain:profile'] && Object.keys(a.store).length === 0, Object.keys(a.store));
}
{
  const a = app();
  const P = a.ctx.BAIN_PROFILE;
  const notMine = ['remember this item', 'remember this', "remember I'm looking for a lamp below $50", 'remember to buy milk', 'forget my history', 'forget my name', 'forget my shoe size', 'find me red shoes', 'show me shirts in my size', 'yes'];
  const stolen = notMine.filter((t) => P.parse(t));
  check('M32 memory never steals other commands (watch list, reminders, history, name, sizes, searches)', stolen.length === 0, stolen);
  check('M33 "delete my data" stays the delete-everything command (memory does not take it; the delete box knows it)', P.parse('delete my data') === null && !!a.ctx.AIN_LEGAL.isCmd('delete my data') && !a.ctx.AIN_LEGAL.isCmd('delete my memory'));
}

console.log('== numbers + sizes: one rule ==');
{
  const H = app().ctx.BAIN_HEARING;
  const cases = [['size ten', 'size 10'], ['size tin', 'size 10'], ['size 10', 'size 10'], ['size ten and a half', 'size 10.5'], ['ten and a half', '10.5'],
    ['five hundred dollars', '$500'], ['500 dollars', '$500'], ['$500', '$500'], ['fifty bucks', '$50'], ['five hundred thread count sheets', 'five hundred thread count sheets'], ['socks size for kids', 'socks size for kids']];
  const bad = cases.filter(([i, o]) => H.numbers(i).text !== o).map(([i, o]) => i + ' -> ' + H.numbers(i).text + ' (want ' + o + ')');
  check('N1 "size ten / 10 / tin", "ten and a half", "five hundred dollars / $500" — and never outside a size/money context', bad.length === 0, bad);
}

console.log('');
console.log('   ' + pass + ' passed, ' + fail + ' failed');
if (fail) console.log('   FAILED: ' + fails.join(' | '));
process.exit(fail ? 1 : 0);
