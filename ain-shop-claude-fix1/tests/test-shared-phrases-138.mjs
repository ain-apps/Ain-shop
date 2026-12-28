// AIN Shop — test 138 round 2 (Dec 28 2026). Nati, Dec 27: "Make everything on, memory not only test, live too."
// + "yes shared phrases memory". End-to-end SIMULATION of shared phrase memory:
//   real phone scripts (lib-fakeapp: hearlearn.js, profilememory.js, hearing.js …) in 8 simulated phones
//   -> their fetch goes to the REAL _worker.js fetch handler (routes, owner PIN login, cookie)
//   -> hearingfixes.js -> a separate SQLite-backed fake D1 bound as HEARING_DB (BAIN_DB is a different fake D1).
// Proves: consent gate (off by default, explicit yes), non-consenting phones send nothing, text-only fields
// (name/audio refused), hashed phone ids, 5-phone threshold, owner PIN Yes -> served to others, No -> not
// served, per-fix off, personal wins, truthful persistence (d1 vs memory), wrong/product DB refused, off
// without HEARING_SHARE. Simulated phones and typed words — NOT proof from real phones.
//   node tests/test-shared-phrases-138.mjs
import { DatabaseSync } from 'node:sqlite';
import { createHash } from 'node:crypto';
import { makeApp, read } from './lib-fakeapp.mjs';
import * as HFS from '../hearingfixes.js';

let pass = 0, fail = 0;
function check(name, cond, info) {
  if (cond) { pass++; console.log('  ok   ' + name); }
  else { fail++; console.log('  FAIL ' + name + (info !== undefined ? '  -> ' + JSON.stringify(info) : '')); }
}

// ---------- fake D1 over node:sqlite (same shape as tests/run-search-300.mjs) ----------
class FakeStmt {
  constructor(db, sql) { this.db = db; this.sql = sql; this.params = []; }
  bind(...p) { const s = new FakeStmt(this.db, this.sql); s.params = p.map((v) => (typeof v === 'boolean' ? (v ? 1 : 0) : v === undefined ? null : v)); return s; }
  _st() { return this.db.prepare(this.sql); }
  async all() { return { results: this._st().all(...this.params), success: true, meta: {} }; }
  async first(col) { const r = this._st().get(...this.params); return r == null ? null : (col ? r[col] : r); }
  async run() { const r = this._st().run(...this.params); return { success: true, meta: { changes: r.changes } }; }
  async raw() { return this._st().all(...this.params).map((r) => Object.values(r)); }
}
class FakeD1 {
  constructor() { this.db = new DatabaseSync(':memory:'); }
  prepare(sql) { return new FakeStmt(this.db, sql); }
  async batch(stmts) { const out = []; for (const s of stmts) out.push(await s.all()); return out; }
  async exec(sql) { this.db.exec(sql); return { count: 1 }; }
  tables() { return this.db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name").all().map((r) => r.name); }
  rows(t) { return this.db.prepare('SELECT * FROM ' + t).all(); }
}

const W = (await import('../_worker.js')).default;
const ORIGIN = 'https://ainshop.test';
const sha = (s) => createHash('sha256').update(s).digest('hex');
const PIN = '24681357';

function makeEnv(o = {}) {
  const env = Object.assign({ BAIN_DB: new FakeD1() }, o);
  env.BAIN_DB.db.exec('CREATE TABLE IF NOT EXISTS kv (k TEXT PRIMARY KEY, v TEXT NOT NULL, exp INTEGER)');
  env.BAIN_DB.db.prepare('INSERT INTO kv (k, v, exp) VALUES (?, ?, NULL)').run('owner_pin_hash', sha('bain-pin:' + PIN));
  return env;
}
async function call(env, pathName, opts = {}) {
  const headers = Object.assign({ 'content-type': 'application/json', 'cf-connecting-ip': '203.0.113.7' }, opts.headers || {});
  const init = { method: opts.method || 'GET', headers };
  if (opts.body !== undefined) init.body = typeof opts.body === 'string' ? opts.body : JSON.stringify(opts.body);
  const res = await W.fetch(new Request(ORIGIN + pathName, init), env, { waitUntil() {}, passThroughOnException() {} });
  let j = null; try { j = await res.clone().json(); } catch (e) {}
  return { status: res.status, j, cookie: res.headers.get('set-cookie') || '' };
}

// ---------- simulated phones: the real app scripts, fetch routed to the real worker ----------
function phone(env, name) {
  const posts = [], pending = [];
  const app = makeApp({ store: { 'bain:notice': '1' }, before: (ctx) => {
    ctx.fetch = (url, o) => {
      const u = String(url);
      let body; try { body = o && o.body ? JSON.parse(o.body) : undefined; } catch (e) { body = o && o.body; }
      if (o && o.method === 'POST') posts.push({ url: u, body });
      if (!/^\/api\/hearing-fixes/.test(u)) return new Promise(() => {});
      const p = call(env, u, { method: (o && o.method) || 'GET', body }).then((r) => ({ ok: r.status >= 200 && r.status < 300, status: r.status, json: () => Promise.resolve(r.j) }));
      pending.push(p); return p;
    };
  } });
  const H = app.ctx.BAIN_HEARLEARN;
  return { name, app, H, P: app.ctx.BAIN_PROFILE, posts, settle: async () => { while (pending.length) await pending.shift(); await app.flush(3); } };
}
const PAIR = { heard: 'sam edleman', meant: 'sam edelman' };   // a two-word phrase pair
const sentPairs = (ph) => ph.posts.filter((p) => p.url === '/api/hearing-fixes').flatMap((p) => (p.body && p.body.pairs) || []);

const HEARING_DB = new FakeD1();
const env = makeEnv({ HEARING_SHARE: '1', HEARING_DB });

console.log('\n1. Consent gate on the phone (off by default, explicit yes)');
const phones = [1, 2, 3, 4, 5, 6, 7, 8].map((i) => phone(env, 'P' + i));
{
  check('1a every phone starts with sharing OFF (nothing asked, nothing on)', phones.every((p) => p.H.shareOn() === false));
  check('1b memory is ON by default on every phone (round 2), sharing is a separate switch', phones.every((p) => p.P.on() && p.P.byDefault() && !p.H.shareOn()));
  for (const p of phones.slice(0, 5)) {
    const a = p.H.command('help ain shop understand accents', () => {});
    const y = p.H.command('yes', () => {});
    if (a !== 'share-ask' || y !== 'share-yes') check('1c ' + p.name + ' explicit yes', false, [a, y]);
  }
  check('1c phones P1-P5: "help AIN Shop understand accents" asks first, then their "yes" turns sending on', phones.slice(0, 5).every((p) => p.H.shareOn()));
  const p7 = phones[6]; p7.H.command('help ain shop understand accents', () => {}); p7.H.command('no', () => {});
  check('1d P7 said no -> stays off; P6 and P8 never asked -> off', !p7.H.shareOn() && !phones[5].H.shareOn() && !phones[7].H.shareOn());
}

console.log('\n2. Five phones send the same phrase; non-consenting phones send nothing');
{
  for (const p of phones.slice(0, 4)) { p.H.queueShare([PAIR], true); await p.settle(); }
  const n6 = phones[5].H.queueShare([PAIR], true), n7 = phones[6].H.queueShare([PAIR], true);
  await phones[5].settle(); await phones[6].settle();
  check('2a P6 (never asked) and P7 (said no) send NOTHING — no request at all', n6 === 0 && n7 === 0 && phones[5].posts.length === 0 && phones[6].posts.length === 0, [n6, n7, phones[5].posts, phones[6].posts]);
  const body = phones[0].posts.find((x) => x.url === '/api/hearing-fixes').body;
  check('2b a phone sends only { device, pairs:[{ heard, meant, ok, lang }] } — text only, no name/audio/order fields', Object.keys(body).sort().join() === 'device,pairs' && body.pairs.every((pp) => Object.keys(pp).sort().join() === 'heard,lang,meant,ok'), body);
  const res = await call(env, '/api/hearing-fixes', { method: 'POST', body: { device: 'ab'.repeat(16), pairs: [] } });
  check('2c the server says truthfully where pairs go: its own HEARING_DB, persistent', res.j && res.j.store === 'd1' && res.j.persistent === true, res.j);
}

console.log('\n3. Owner PIN gate and the 5-phone threshold');
let cookie = '';
{
  const anon = await call(env, '/api/owner/hearing-fixes');
  check('3a without the owner PIN the review list is closed (401)', anon.status === 401 && anon.j.error === 'login_required', anon);
  const wrong = await call(env, '/api/owner/login', { method: 'POST', body: { pin: '00000000' } });
  check('3b a wrong PIN is refused', wrong.status === 401 && wrong.j.error === 'wrong_pin', wrong.j);
  const ok = await call(env, '/api/owner/login', { method: 'POST', body: { pin: PIN } });
  cookie = (ok.cookie.match(/bain_owner=[^;]+/) || [''])[0];
  check('3c the right PIN opens it (owner cookie)', ok.status === 200 && !!cookie, ok.j);
  const owner = (p, o = {}) => call(env, p, Object.assign({ headers: { cookie } }, o));
  let L = (await owner('/api/owner/hearing-fixes')).j;
  let row = L.fixes.find((f) => f.heard === PAIR.heard);
  check('3d after 4 different phones: still collecting (needs 5), stored in its own DB', L.enabled && L.store === 'd1' && L.persistent === true && row && row.users === 4 && row.status === 'collecting', [L.store, row]);
  const early = (await owner('/api/owner/hearing-fix', { method: 'POST', body: { heard: PAIR.heard, meant: PAIR.meant, action: 'approve' } })).j;
  check('3e the owner cannot say Yes before 5 phones', early.error === 'not_ready' && early.needs_users === 5, early);
  phones[0].H.queueShare([PAIR], true); await phones[0].settle();   // the same phone again: still 4 people
  row = (await owner('/api/owner/hearing-fixes')).j.fixes.find((f) => f.heard === PAIR.heard);
  check('3f the same phone twice counts once (4 people)', row.users === 4, row);
  phones[4].H.queueShare([PAIR], true); await phones[4].settle();
  row = (await owner('/api/owner/hearing-fixes')).j.fixes.find((f) => f.heard === PAIR.heard);
  check('3g the 5th different phone -> waits for the owner (review)', row.users === 5 && row.status === 'review', row);
}

console.log('\n4. Owner Yes -> served to everyone; No -> never served; per-fix off; personal wins');
{
  const owner = (p, o = {}) => call(env, p, Object.assign({ headers: { cookie } }, o));
  const p6 = phones[5], p8 = phones[7];
  await p6.H.loadShared(true); await p6.settle();
  check('4a before the owner\'s Yes nothing reaches other phones (served list empty, P6 unchanged)', (await call(env, '/api/hearing-fixes.json')).j.fixes.length === 0 && p6.H.ownFix('sam edleman boots').text === 'sam edleman boots');
  const yes = (await owner('/api/owner/hearing-fix', { method: 'POST', body: { heard: PAIR.heard, meant: PAIR.meant, action: 'approve' } })).j;
  check('4b owner Yes (behind the PIN) approves it', yes.ok && yes.fix.status === 'approved', yes);
  const anonYes = await call(env, '/api/owner/hearing-fix', { method: 'POST', body: { heard: 'zorbo', meant: 'zorba', action: 'approve' } });
  check('4c nobody without the PIN can approve', anonYes.status === 401);
  const served = (await call(env, '/api/hearing-fixes.json')).j;
  check('4d served list = only the approved phrase (heard, meant, id, clear — nothing else)', served.fixes.length === 1 && Object.keys(served.fixes[0]).sort().join() === 'clear,heard,id,meant', served);
  await p6.H.loadShared(true); await p6.settle();
  check('4e P6 — who never shared anything — now gets the fix: "sam edleman boots" -> "sam edelman boots"', p6.H.ownFix('sam edleman boots').text === 'sam edelman boots', p6.H.ownFix('sam edleman boots'));
  check('4f … and still sent nothing', p6.posts.length === 0);
  // personal wins: P8 taught its own meaning for "edleman"
  p8.P.command('remember when I say edleman I mean edelstein', () => {});
  await p8.H.loadShared(true); await p8.settle();
  check('4g personal wins: P8\'s own word beats the shared fix ("sam edleman" -> "sam edelstein")', p8.H.ownFix('sam edleman boots').text === 'sam edelstein boots', p8.H.ownFix('sam edleman boots'));
  // a second phrase that the owner says No to
  const P2 = { heard: 'zorbo', meant: 'zorba' };
  for (const p of phones.slice(0, 5)) { p.H.queueShare([P2], true); await p.settle(); }
  const no = (await owner('/api/owner/hearing-fix', { method: 'POST', body: { heard: P2.heard, meant: P2.meant, action: 'reject' } })).j;
  await p6.H.loadShared(true); await p6.settle();
  check('4h owner No -> never served (P6 keeps "zorbo")', no.ok && no.fix.status === 'rejected' && !(await call(env, '/api/hearing-fixes.json')).j.fixes.some((f) => f.heard === 'zorbo') && p6.H.ownFix('zorbo shoes').text === 'zorbo shoes');
  // per-fix off, and back on
  await owner('/api/owner/hearing-fix', { method: 'POST', body: { heard: PAIR.heard, meant: PAIR.meant, action: 'off' } });
  await p6.H.loadShared(true); await p6.settle();
  check('4i per-fix off: gone from the served list and from P6 at its next refresh', (await call(env, '/api/hearing-fixes.json')).j.fixes.length === 0 && p6.H.ownFix('sam edleman boots').text === 'sam edleman boots');
  await owner('/api/owner/hearing-fix', { method: 'POST', body: { heard: PAIR.heard, meant: PAIR.meant, action: 'on' } });
  check('4j switched back on: served again', (await call(env, '/api/hearing-fixes.json')).j.fixes.length === 1);
  p6.H.setFlag('shared', false);
  check('4k a phone\'s own "shared" switch off: approved fixes are not used on it', p6.H.ownFix('sam edleman boots').text === 'sam edleman boots');
  p6.H.setFlag('shared', null);
  phones[0].H.command('stop sharing word fixes', () => {});
  const before = phones[0].posts.length; phones[0].H.queueShare([{ heard: 'wibblo', meant: 'wibble' }], true); await phones[0].settle();
  check('4l "stop sharing word fixes": that phone sends nothing more', !phones[0].H.shareOn() && phones[0].posts.length === before);
}

console.log('\n5. Text only: name / audio / extra fields are refused; ids are hashed');
{
  const countRows = () => HEARING_DB.rows('hearing_fix_users').length;
  const n0 = countRows(), dev = 'cd'.repeat(16);
  const bad = [
    { device: dev, pairs: [{ heard: 'flimbo', meant: 'flimb', ok: true }], name: 'Nati' },
    { device: dev, pairs: [{ heard: 'flimbo', meant: 'flimb', ok: true, audio: 'UklGRg==' }] },
    { device: dev, pairs: [{ heard: 'flimbo', meant: 'flimb', ok: true, name: 'Nati' }] },
    { device: dev, pairs: [{ heard: 'flimbo', meant: 'flimb' }], order: { id: 1 } },
    { device: dev, audio: 'UklGRg==', pairs: [] },
  ];
  const rs = []; for (const b of bad) rs.push((await call(env, '/api/hearing-fixes', { method: 'POST', body: b })).j);
  check('5a any extra field (name, audio, order) refuses the WHOLE post (bad_request), nothing stored', rs.every((r) => r && r.error === 'bad_request') && countRows() === n0, rs);
  const digits = (await call(env, '/api/hearing-fixes', { method: 'POST', body: { device: dev, pairs: [{ heard: 'size 10', meant: 'size ten' }, { heard: 'my name is dana', meant: 'dana' }] } })).j;
  check('5b numbers and long phrases (> 3 words) are dropped by the text rule', digits.ok && digits.stored === 0, digits);
  const users = HEARING_DB.rows('hearing_fix_users');
  const raw = phones.map((p) => p.app.store['bain:learn:dev']).filter(Boolean);
  check('5c phone ids are kept only as salted SHA-256 hashes (64 hex), never the raw id', users.length > 0 && users.every((u) => /^[a-f0-9]{64}$/.test(u.dev)) && raw.length === 5 && !users.some((u) => raw.includes(u.dev)), [raw.length, users.slice(0, 2)]);
  const cols = HEARING_DB.tables().filter((t) => /^hearing_/.test(t)).flatMap((t) => HEARING_DB.db.prepare('PRAGMA table_info(' + t + ')').all().map((c) => c.name));
  check('5d the database has no column for names, audio, emails, addresses or orders', !cols.some((c) => /name|audio|voice|email|addr|order|phone|ip/.test(c)), cols);
  check('5e BAIN_DB (product/app database) got no hearing table', !env.BAIN_DB.tables().some((t) => /hearing/.test(t)), env.BAIN_DB.tables());
}

console.log('\n6. Truthful persistence; wrong database refused; off without HEARING_SHARE');
{
  HFS._resetMemStore();
  const memEnv = makeEnv({ HEARING_SHARE: '1' });
  const r = (await call(memEnv, '/api/hearing-fixes', { method: 'POST', body: { device: 'ef'.repeat(16), pairs: [{ heard: 'flimbo', meant: 'flimb', ok: true }] } })).j;
  check('6a HEARING_SHARE=1 but no HEARING_DB: memory only, and it SAYS so (persistent:false) — never fakes saving', r.ok && r.stored === 1 && r.store === 'memory' && r.persistent === false, r);
  check('6b … and nothing was written to BAIN_DB', !memEnv.BAIN_DB.tables().some((t) => /hearing/.test(t)));
  const prod = new FakeD1(); prod.db.exec('CREATE TABLE products (id TEXT, title TEXT)'); prod.db.exec('CREATE TABLE kv (k TEXT PRIMARY KEY, v TEXT, exp INTEGER)');
  const prodEnv = makeEnv({ HEARING_SHARE: '1', HEARING_DB: prod });
  const rr = (await call(prodEnv, '/api/hearing-fixes', { method: 'POST', body: { device: 'ef'.repeat(16), pairs: [{ heard: 'flimbo', meant: 'flimb', ok: true }] } })).j;
  check('6c a product database bound as HEARING_DB by mistake is REFUSED; nothing written to it', rr && rr.error === 'hearing_db_not_dedicated' && rr.persistent === false && prod.tables().join() === 'kv,products', [rr, prod.tables()]);
  check('6d … the served list stays empty there', (await call(prodEnv, '/api/hearing-fixes.json')).j.fixes.length === 0);
  const offDb = new FakeD1(), offEnv = makeEnv({ HEARING_DB: offDb });
  const ro = (await call(offEnv, '/api/hearing-fixes', { method: 'POST', body: { device: 'ef'.repeat(16), pairs: [{ heard: 'flimbo', meant: 'flimb', ok: true }] } })).j;
  check('6e without HEARING_SHARE=1: writes nothing (even with a HEARING_DB bound), serves nothing', ro.off === true && offDb.tables().length === 0 && (await call(offEnv, '/api/hearing-fixes.json')).j.fixes.length === 0, ro);
  check('6f test 137 uploads (HEARING_SHARE_TEST=1) still work the same way', HFS.hfEnabled({ HEARING_SHARE_TEST: '1' }) && HFS.hfEnabled({ HEARING_SHARE: '1' }) && !HFS.hfEnabled({}) && !HFS.hfEnabled({ HEARING_SHARE: '0' }));
  check('6g hearingfixes.js never touches BAIN_DB', !/BAIN_DB\b(?!\*)/.test(read('hearingfixes.js').replace(/\/\/.*$/gm, '')));
}

console.log('\n7. Android: the same consent and send rules');
{
  const kt = read('../ain-shop-android-app/app/src/main/java/com/ainshop/app/rules/HearLearn.kt');
  check('7a Android sends only after an explicit yes (shareOn = "yes"), same endpoints', /fun shareOn\(\): Boolean = kv\.get\(SHARE_KEY\) == "yes"/.test(kt) && /SEND_URL = "\/api\/hearing-fixes"/.test(kt) && /SHARED_URL = "\/api\/hearing-fixes\.json"/.test(kt));
}

console.log(`\nshared phrases 138: ${pass} passed, ${fail} failed (simulated phones — not proof from real phones)`);
process.exit(fail ? 1 : 0);
