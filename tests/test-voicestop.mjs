// Don't pay for silence + offline-only Batch pre-computation (test copy only):
// NO live searches, NO network, NO keys. Tests site/voicestop.js and
// site/batchprep.js. Run: node tests/test-voicestop.mjs
import fs from 'fs';
import { fileURLToPath } from 'url';
import path from 'path';

const dir = path.dirname(fileURLToPath(import.meta.url));
const vsSrc = fs.readFileSync(path.join(dir, '..', 'site', 'voicestop.js'), 'utf8');
const bpSrc = fs.readFileSync(path.join(dir, '..', 'site', 'batchprep.js'), 'utf8');
eval(vsSrc);
eval(bpSrc);
const V = globalThis.BAIN_VOICESTOP;
const B = globalThis.BAIN_BATCHPREP;

let pass = 0, fail = 0;
function check(name, cond, extra) {
  if (cond) { pass++; console.log('PASS ' + name); }
  else { fail++; console.log('FAIL ' + name + (extra ? ' — ' + extra : '')); }
}
const sleep = ms => new Promise(r => setTimeout(r, ms));

// Feed a list of dB levels, 20 ms apart, starting at t=0.
function feedLevels(vs, levels, startT) {
  let t = startT || 0;
  let last = null;
  for (const db of levels) { last = vs.feed(db, t); t += 20; }
  return last;
}
const SILENCE = db => db; // readability alias
function silenceFrames(n, db) { return Array(n).fill(db == null ? -70 : db); }
function speechFrames(n, db) { return Array(n).fill(db == null ? -25 : db); }

// ---------- 1a. voice-activity cutoff: silence is not sent ----------
{
  // 500 ms of leading silence, then speech, then silence: leading silence dropped.
  const vs = V.createVoiceStop({});
  feedLevels(vs, silenceFrames(25)); // 500 ms of room silence at -70 dB
  feedLevels(vs, speechFrames(25), 500); // 500 ms of speech at -25 dB
  const r = vs.result();
  check('cutoff: leading silence is never sent', r.droppedLeadingMs === 500 && r.audioToSend.length === 25, JSON.stringify({ dropped: r.droppedLeadingMs, sent: r.audioToSend.length }));
  check('cutoff: silence saved is counted', r.silenceSavedMs === 500, 'saved=' + r.silenceSavedMs);
  check('cutoff: state is speech while the user is talking', vs.state() === 'speech');
  check('cutoff: pure silence alone never starts speech', (() => { const v2 = V.createVoiceStop({}); feedLevels(v2, silenceFrames(100)); return v2.state() === 'idle' && v2.result().audioToSend.length === 0; })());
}

// ---------- 1b. NEVER cut off a real speaker ----------
{
  // A pause INSIDE speech (300 ms quiet) does not end the turn.
  const vs = V.createVoiceStop({ silenceMs: 500 });
  feedLevels(vs, speechFrames(25), 0); // 500 ms speech
  const mid = feedLevels(vs, silenceFrames(15), 500); // 300 ms pause — inside the grace period
  check('safety: a 300 ms pause mid-sentence does not end the turn', vs.state() === 'speech' && mid.event !== 'speech-ended', JSON.stringify(mid));
  feedLevels(vs, speechFrames(10), 800); // speaker resumes
  check('safety: speaker resuming after a pause is still the same turn', vs.state() === 'speech' && vs.result().speechMs === 700, 'speechMs=' + vs.result().speechMs);

  // 500 ms of CONTINUOUS silence after speech DOES end the turn.
  const vs2 = V.createVoiceStop({ silenceMs: 500 });
  feedLevels(vs2, speechFrames(25), 0);
  const end = feedLevels(vs2, silenceFrames(25), 500);
  check('cutoff: 500 ms continuous silence ends the turn', end.state === 'ended' && end.event === 'speech-ended', JSON.stringify(end));
  check('cutoff: the grace tail is KEPT, not trimmed (audio with speech is never dropped)', vs2.result().audioToSend.length === 50, 'kept=' + vs2.result().audioToSend.length);
  const after = vs2.feed(-25, 2000);
  check('cutoff: frames after the end are ignored', after.state === 'ended' && vs2.result().audioToSend.length === 50, JSON.stringify(after));

  // A cough / door slam before the real words cannot end the turn:
  // only ~100 ms of speech, below minSpeechMs (300 ms), so silence after it cannot end anything.
  const vs3 = V.createVoiceStop({ silenceMs: 500, minSpeechMs: 300 });
  feedLevels(vs3, speechFrames(5), 0); // 100 ms burst (a cough)
  const e3 = feedLevels(vs3, silenceFrames(40), 100); // 800 ms silence after it
  check('safety: a short burst (cough) + silence does NOT end the turn', vs3.state() !== 'ended' && e3.event !== 'speech-ended', JSON.stringify(e3));
  feedLevels(vs3, speechFrames(25), 900); // the real speaker starts
  check('safety: the real speech after the cough is still captured', vs3.state() === 'speech' && vs3.result().speechMs === 600, 'speechMs=' + vs3.result().speechMs);

  // Hysteresis: a speaker who dips quiet mid-sentence (still above the
  // lower keep threshold) is NOT cut off, even though the dip is below
  // the higher start threshold.
  const vs4 = V.createVoiceStop({ silenceMs: 500, floorDb: -60 });
  const th = vs4.thresholds();
  check('safety: keep threshold is lower than start threshold (hysteresis)', th.keep < th.start, JSON.stringify(th));
  feedLevels(vs4, speechFrames(25, -25), 0);
  const dipDb = th.keep + 1; // above keep, below start
  const dip = feedLevels(vs4, Array(10).fill(dipDb), 500);
  check('safety: a quiet dip above the keep threshold keeps the turn open', vs4.state() === 'speech' && dip.event !== 'speech-ended', JSON.stringify({ dipDb, th, dip }));
  feedLevels(vs4, speechFrames(10, -25), 700);
  check('safety: speech after the dip is in the same turn', vs4.result().speechMs === 900, 'speechMs=' + vs4.result().speechMs); // 500 speech + 200 dip (still speech) + 200 speech

  // A quiet voice in a quiet room still counts: level above the floor
  // matters, not absolute loudness alone.
  const vs5 = V.createVoiceStop({ floorDb: -65 });
  feedLevels(vs5, speechFrames(25, -52), 0); // quiet voice, 13 dB above a -65 floor
  check('safety: a quiet voice above the room floor counts as speech', vs5.state() === 'speech', JSON.stringify(vs5.thresholds()));

  // One quiet frame never ends anything (grace period, not a hair trigger).
  const vs6 = V.createVoiceStop({ silenceMs: 500 });
  feedLevels(vs6, speechFrames(25), 0);
  const one = vs6.feed(-70, 500);
  check('safety: a single silent frame does not end the turn', one.state === 'speech' && one.event === null, JSON.stringify(one));

  // reset() starts a fresh turn.
  vs6.reset();
  check('cutoff: reset starts a fresh turn', vs6.state() === 'idle' && vs6.result().audioToSend.length === 0);
}

// ---------- 1c. rmsDb + trimSilence (pure helpers) ----------
{
  check('rmsDb: digital silence is -120, never -Infinity', V.rmsDb([0, 0, 0, 0]) === -120);
  const loud = V.rmsDb([0.5, -0.5, 0.5, -0.5]);
  check('rmsDb: 0.5 RMS is about -6 dBFS', loud > -7 && loud < -5, 'loud=' + loud);
  check('rmsDb: empty input is -120', V.rmsDb([]) === -120);

  const frames = [];
  for (let i = 0; i < 10; i++) frames.push({ db: -70, t: i * 20 }); // leading silence
  for (let i = 10; i < 30; i++) frames.push({ db: -25, t: i * 20 }); // speech
  for (let i = 30; i < 32; i++) frames.push({ db: -70, t: i * 20 }); // 40 ms trailing (inside grace)
  for (let i = 32; i < 60; i++) frames.push({ db: -70, t: i * 20 }); // long trailing silence
  const tr = V.trimSilence(frames, { thresholdDb: -60, graceMs: 40 });
  check('trimSilence: leading silence dropped, speech + grace tail kept', tr.speechFound === true && tr.droppedLeading === 10 && tr.send.length === 22 && tr.send[0].db === -25, JSON.stringify({ droppedLeading: tr.droppedLeading, send: tr.send.length, droppedTrailing: tr.droppedTrailing }));
  check('trimSilence: trailing silence beyond the grace tail is dropped', tr.droppedTrailing === 28, 'droppedTrailing=' + tr.droppedTrailing);
  const tr2 = V.trimSilence(silenceFrames(20).map((db, i) => ({ db, t: i * 20 })), {});
  check('trimSilence: all-silence input sends nothing', tr2.speechFound === false && tr2.send.length === 0);
  const tr3 = V.trimSilence([], {});
  check('trimSilence: empty input sends nothing', tr3.send.length === 0 && tr3.speechFound === false);
}

// ---------- 2. no audio history re-sent ----------
{
  check('summarizeTurn: transcript + outcome become one short text', V.summarizeTurn('red running shoes under fifty dollars', 'found 3, spoke number 1') === 'red running shoes under fifty dollars -> found 3, spoke number 1');
  check('summarizeTurn: capped at 200 chars by default', V.summarizeTurn('x'.repeat(500), '').length === 200);
  check('summarizeTurn: empty turn is empty text', V.summarizeTurn('', '') === '');

  const ctx = V.createTurnContext({});
  ctx.startTurn();
  const done = ctx.endTurn({ transcript: 'red shoes', outcome: 'spoke 3 results', audio: [0.1, 0.2], audioHistory: [{ t: 0 }], audioTokens: 12000 });
  check('turnContext: audio fields are DROPPED at end of turn', done.droppedAudio === true, JSON.stringify(done));
  const payload = ctx.payloadForNextTurn();
  check('turnContext: next-turn payload is text only (turn + summary)', JSON.stringify(Object.keys(payload).sort()) === JSON.stringify(['summary', 'turn']) && payload.summary === 'red shoes -> spoke 3 results', JSON.stringify(payload));
  check('turnContext: payload carries no audio (assert proves it)', V.assertNoAudioHistory(payload).clean === true);
  check('assertNoAudioHistory: nested audio is caught', V.assertNoAudioHistory({ turn: 1, history: { audioTokens: 5 } }).clean === false);
  check('assertNoAudioHistory: clean payload passes', V.assertNoAudioHistory({ turn: 2, summary: 'shoes' }).clean === true);
  ctx.startTurn();
  const done2 = ctx.endTurn({ transcript: 'headphones', outcome: '' });
  check('turnContext: a turn with no audio reports nothing dropped', done2.droppedAudio === false && ctx.payloadForNextTurn().turn === 2);
}

// ---------- 3. per-user cost ceilings: enforced BEFORE any call ----------
{
  let now = Date.parse('2026-12-03T10:00:00Z');
  const cap = V.createCostCeiling({ now: () => now });
  check('ceiling: defaults are 60 searches/day and 1080c/day', cap.limits().maxSearchesPerDay === 60 && cap.limits().maxSpendCentsPerDay === 1080, JSON.stringify(cap.limits()));
  check('ceiling: defaults match the existing daily limit', V.DEFAULT_MAX_SEARCHES_PER_DAY === 60);

  const c1 = cap.check('user-1', 18);
  check('ceiling: a normal 18c search is allowed', c1.allowed === true && c1.remainingSearches === 60 && c1.remainingCents === 1080, JSON.stringify(c1));
  check('ceiling: no user id is refused (fail closed)', cap.check('', 18).allowed === false);
  check('ceiling: a bad estimate is refused (fail closed)', cap.check('user-1', NaN).allowed === false && cap.check('user-1', -5).allowed === false);
  check('ceiling: a single search estimated above the per-search cap is refused', cap.check('user-1', 51).allowed === false);

  // guardCall: the call runs when allowed, and the real cost is recorded.
  let called = 0;
  const g1 = await cap.guardCall('user-1', 18, async () => { called++; return { answer: 'shoes', costCents: 15 }; });
  check('guardCall: allowed call runs and settles its real cost', g1.allowed === true && g1.called === true && called === 1 && g1.actualCents === 15, JSON.stringify(g1));
  const u1 = cap.usage('user-1');
  check('guardCall: usage counts the search and the real spend', u1.searches === 1 && u1.spentCents === 15 && u1.remainingSearches === 59, JSON.stringify(u1));

  // Spend cap: 59 more searches at 18c would pass 1080c — the ceiling stops it first.
  const cap2 = V.createCostCeiling({ maxSearchesPerDay: 100, maxSpendCentsPerDay: 100, now: () => now });
  let calls2 = 0;
  for (let i = 0; i < 5; i++) await cap2.guardCall('user-2', 18, async () => { calls2++; return { costCents: 18 }; });
  const blocked = await cap2.guardCall('user-2', 18, async () => { calls2++; return { costCents: 18 }; });
  check('guardCall: the call that would break the spend cap NEVER runs', blocked.allowed === false && blocked.called === false && calls2 === 5, JSON.stringify({ blocked, calls2 }));
  check('guardCall: blocked call reports the reason', blocked.reason.indexOf('spend cap') >= 0, blocked.reason);

  // Search cap: 60 searches, then the 61st is refused without running.
  const cap3 = V.createCostCeiling({ now: () => now });
  let calls3 = 0;
  for (let i = 0; i < 60; i++) await cap3.guardCall('user-3', 1, async () => { calls3++; return { costCents: 1 }; });
  const over = await cap3.guardCall('user-3', 1, async () => { calls3++; return { costCents: 1 }; });
  check('guardCall: the 61st search is refused without running', over.allowed === false && over.called === false && calls3 === 60, JSON.stringify({ over, calls3 }));
  check('guardCall: the spoken fallback is the report wording', cap3.spokenFallback() === "You've reached today's free searches — try again tomorrow.");

  // A failing call releases its reservation — the user is not charged for it.
  const cap4 = V.createCostCeiling({ maxSpendCentsPerDay: 20, now: () => now });
  let threw = false;
  try { await cap4.guardCall('user-4', 18, async () => { throw new Error('provider down'); }); } catch (e) { threw = true; }
  const u4 = cap4.usage('user-4');
  check('guardCall: a failed call releases its reservation (no spend recorded)', threw === true && u4.spentCents === 0 && u4.remainingCents === 20 && u4.searches === 0, JSON.stringify(u4));
  const retry = await cap4.guardCall('user-4', 18, async () => ({ costCents: 18 }));
  check('guardCall: the user can retry after a released reservation', retry.allowed === true && retry.called === true);

  // authorize/commit/release round-trip.
  const cap5 = V.createCostCeiling({ now: () => now });
  const auth = cap5.authorize('user-5', 18);
  check('authorize: reserves the estimate before the call', auth.allowed === true && auth.reservationId !== null && cap5.usage('user-5').reservedCents === 18, JSON.stringify(auth));
  const committed = cap5.commit(auth.reservationId, 12);
  check('commit: settles the real cost and counts the search', committed.ok === true && committed.spentCents === 12 && committed.searches === 1, JSON.stringify(committed));
  const auth2 = cap5.authorize('user-5', 18);
  const released = cap5.release(auth2.reservationId);
  check('release: gives the reservation back without spending', released.ok === true && cap5.usage('user-5').spentCents === 12 && cap5.usage('user-5').reservedCents === 0, JSON.stringify(cap5.usage('user-5')));
  check('commit: an unknown reservation is rejected', cap5.commit('res-999', 5).ok === false);
  check('record: direct accounting counts against the same caps', cap5.record('user-5', 10).searches === 2);

  // A new UTC day resets the counters.
  now += 24 * 60 * 60 * 1000;
  const u5next = cap5.usage('user-5');
  check('ceiling: counters reset on a new UTC day', u5next.searches === 0 && u5next.spentCents === 0, JSON.stringify(u5next));

  // Gateway policy: pure config, no network — the hard wall lives server-side.
  const pol = cap5.gatewayPolicy('user-5');
  check('gatewayPolicy: names the gateway, the per-user daily limit and the hard ceiling', pol.gateway === 'cloudflare-ai-gateway' && pol.rateLimit.perUserPerDay === 60 && pol.hardCeilingCentsPerDay === 1080, JSON.stringify(pol));
}

// ---------- 4. batchprep: offline-only by construction ----------
{
  check('offline: runForLiveUser always refuses', B.runForLiveUser({ query: 'red shoes' }).ok === false && B.runForLiveUser({}).error === B.OFFLINE_REFUSAL);
  check('offline: runForLiveUser refuses even a bare live flag', B.runForLiveUser({ live: true }).ok === false);
  check('offline: assertOffline passes an empty nightly context', B.assertOffline({}).ok === true && B.assertOffline().ok === true);
  check('offline: assertOffline refuses a user id', B.assertOffline({ userId: 'u1' }).ok === false);
  check('offline: assertOffline refuses a live flag', B.assertOffline({ live: true }).ok === false);
  check('offline: assertOffline refuses a session id', B.assertOffline({ sessionId: 's1' }).ok === false);
  check('offline: module exposes no live path (no serve/live function)', typeof B.serveLive === 'undefined' && typeof B.answerLive === 'undefined' && typeof B.search === 'undefined');
  check('offline: batchprep source has no fetch, no key, no network', bpSrc.indexOf('fetch(') === -1 && bpSrc.indexOf('XMLHttpRequest') === -1 && bpSrc.indexOf('apiKey') === -1 && bpSrc.indexOf('API_KEY') === -1);
  check('offline: voicestop source has no fetch, no key, no network', vsSrc.indexOf('fetch(') === -1 && vsSrc.indexOf('XMLHttpRequest') === -1 && vsSrc.indexOf('apiKey') === -1);
}

// ---------- 5. batchprep: query list — anonymise, dedupe, rank ----------
{
  check('anonymize: email addresses are stripped', B.anonymizeQuery('shoes for bob@example.com').indexOf('bob@example.com') === -1 && B.anonymizeQuery('shoes for bob@example.com').indexOf('[email]') >= 0);
  check('anonymize: phone-like digit runs are stripped', B.anonymizeQuery('call me on 07700 900123 about shoes').indexOf('07700') === -1);
  check('normalize: case and spacing collapse', B.normalizeQuery('  Red   Running SHOES ') === 'red running shoes');
  check('dedupe: same query in different cases counts once', JSON.stringify(B.dedupeQueries(['Red Shoes', 'red shoes', 'RED  SHOES', 'headphones'])) === JSON.stringify(['red shoes', 'headphones']));
  const ranked = B.rankQueries(['shoes', 'Shoes', 'headphones', 'shoes', 'shoes', 'coat']);
  check('rank: most-asked first with counts', ranked[0].query === 'shoes' && ranked[0].count === 4 && ranked[1].query === 'coat' && ranked[2].query === 'headphones', JSON.stringify(ranked));
  check('rank: {query,count} entries are honoured', B.rankQueries([{ query: 'shoes', count: 5 }, 'coat'])[0].count === 5);
  const top = B.topQueries(Array(600).fill(0).map((_, i) => 'query ' + i), 1000);
  check('topQueries: clamped to at most 500', top.length === 500, 'len=' + top.length);
  check('topQueries: default is 100', B.topQueries(['a', 'b', 'c']).length === 3 && B.TOP_QUERIES_DEFAULT === 100 && B.TOP_QUERIES_MAX === 500);
}

// ---------- 6. batchprep: Batch request objects + 50% pricing ----------
{
  const req = B.buildBatchRequest('red running shoes under $50', 'gpt-5.4-nano', 0);
  check('batchRequest: OpenAI Batch shape (custom_id, method, url, body)', req.method === 'POST' && req.url === '/v1/chat/completions' && typeof req.custom_id === 'string' && req.body.model === 'gpt-5.4-nano', JSON.stringify(req.custom_id));
  check('batchRequest: marked offline, never live', req.offline === true && req.live === false);
  check('batchRequest: the system prompt forbids prices in the script', req.body.messages[0].content.indexOf('Do NOT include prices') >= 0);
  check('batchRequest: no API key anywhere in the request', JSON.stringify(req).indexOf('apiKey') === -1 && JSON.stringify(req).indexOf('key') === -1 || JSON.stringify(req).indexOf('apiKey') === -1);
  const req2 = B.buildBatchRequest('red running shoes under $50', 'gpt-5.4-nano', 0);
  check('batchRequest: same query gives the same custom_id (deterministic)', req2.custom_id === req.custom_id);
  let threwModel = false;
  try { B.buildBatchRequest('shoes', '', 0); } catch (e) { threwModel = true; }
  check('batchRequest: a missing model throws instead of silently defaulting', threwModel === true);
  const file = B.buildBatchFile(['Shoes', 'shoes', 'headphones'], 'gpt-5.4-nano');
  check('batchFile: deduped to one request per unique query', file.length === 2 && file[0].custom_id !== file[1].custom_id, 'len=' + file.length);
  check('batchCost: Batch is 50% of standard', B.batchCostCents(18) === 9 && B.batchCostCents(100) === 50 && B.batchSavingCents(18) === 9, 'batch(18c)=' + B.batchCostCents(18));
  check('batchCost: bad input is null, never a number', B.batchCostCents(-1) === null && B.batchCostCents(NaN) === null);
}

// ---------- 7. batchprep: answer packs never contain a price ----------
{
  const now = 1000000000000;
  const good = B.buildAnswerPack('red running shoes under $50', {
    top3: [
      { title: 'Air Zoom', store: 'Nike', url: 'https://nike.com/zoom', price: 59.99 },
      { title: 'Runner Pro', store: 'Adidas', url: 'https://adidas.com/pro', price: 49.99 },
      { title: 'Flex Lite', store: 'Puma', url: 'https://puma.com/flex' }
    ],
    script: 'Here are the top three running shoes. Number one is Air Zoom at Nike.'
  }, { now });
  check('pack: builds from a Batch result', good.ok === true && good.pack.top3.length === 3, JSON.stringify(good));
  check('pack: prices are STRIPPED from results', good.pack.top3.every(p => p.price === undefined) && JSON.stringify(good.pack).indexOf('59.99') === -1, JSON.stringify(good.pack.top3));
  check('pack: prices are marked must-revalidate-live, never stored', good.pack.prices === 'must-revalidate-live' && good.pack.priceCheckedAt === null);
  check('pack: marked offline, never live', good.pack.batch === true && good.pack.live === false);
  check('pack: expires 24 hours after generation', good.pack.expiresAt - good.pack.generatedAt === 24 * 60 * 60 * 1000 && B.PACK_TTL_MS === 24 * 60 * 60 * 1000);
  check('pack: validates clean while fresh', B.validatePack(good.pack, now + 1000).ok === true, JSON.stringify(B.validatePack(good.pack, now + 1000)));
  check('pack: fresh before expiry, stale after', B.isPackFresh(good.pack, now + 1000) === true && B.isPackFresh(good.pack, now + 25 * 60 * 60 * 1000) === false);
  check('pack: expired pack fails validation', B.validatePack(good.pack, now + 25 * 60 * 60 * 1000).ok === false);
  check('pack: prices ALWAYS need a live re-check, however fresh', B.packNeedsRevalidation(good.pack).prices === true);

  const pricedScript = B.buildAnswerPack('shoes', {
    top3: [{ title: 'Shoe', store: 'Nike', url: 'https://nike.com/s' }],
    script: 'Number one is Air Zoom at $59.99.'
  }, { now });
  check('pack: a script containing a price is REFUSED', pricedScript.ok === false && pricedScript.error.indexOf('price') >= 0, JSON.stringify(pricedScript));
  const noTop3 = B.buildAnswerPack('shoes', { top3: [], script: 'Here are the top three.' }, { now });
  check('pack: no usable top 3 is refused', noTop3.ok === false);
  const tampered = JSON.parse(JSON.stringify(good.pack));
  tampered.top3[0].price = 59.99;
  const vTampered = B.validatePack(tampered, now + 1000);
  check('validatePack: a smuggled price field is caught', vTampered.ok === false && vTampered.errors.some(e => e.indexOf('price') >= 0), JSON.stringify(vTampered.errors));
  const tampered2 = JSON.parse(JSON.stringify(good.pack));
  tampered2.prices = 'cached';
  check('validatePack: a pack claiming cached prices is caught', B.validatePack(tampered2, now + 1000).ok === false);

  const packs = [good.pack];
  check('findPack: build-time lookup finds the pack by query', B.findPack(packs, 'RED running shoes under $50') === good.pack);
  check('findPack: unknown query is null (no pack, no live fallback here)', B.findPack(packs, 'blue boots') === null);
  check('sanitizeTop3: keeps at most 3, drops price fields', B.sanitizeTop3([{ title: 'a', store: 's', url: 'u', price: 1 }, { title: 'b', store: 's', url: 'u2' }, { title: 'c', store: 's', url: 'u3' }, { title: 'd', store: 's', url: 'u4' }]).length === 3);
}

console.log(JSON.stringify({ total: pass + fail, passed: pass, failed: fail }));
if (fail) process.exit(1);
