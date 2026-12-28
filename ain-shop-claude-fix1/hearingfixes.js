// AIN Shop — shared word fixes on the server (test 137, Dec 27 2026; test 138 round 2: live + test).
//
// TEST 138 ROUND 2 (Nati, Dec 27 2026: "Make everything on, memory not only test, live too." + "yes shared
// phrases memory"): the switch is now the plain-text env HEARING_SHARE = "1", set by BOTH the test and the
// live upload scripts (HEARING_SHARE_TEST = "1" from test 137 uploads is still honoured). Unchanged:
//  - phones send only after their owner said yes (hearlearn.js shareOn, OFF by default);
//  - text pairs only; extra fields (audio, name, email, address, order, …) make the whole post refused;
//  - never BAIN_DB or any product database: only a SEPARATE D1 bound as HEARING_DB, and that database
//    is refused at run time if it holds any table that is not ours (a product DB bound by mistake);
//  - without HEARING_DB: this worker's memory only, and every answer says persistent:false (no fake saving).
// The test 137 notes below still describe the rules; read "HEARING_SHARE" where they say HEARING_SHARE_TEST.
// Phones whose owner turned on "Help AIN Shop understand accents" send text pairs
// { heard, meant, ok, lang }. Nothing else: no audio, no names, emails, addresses or orders;
// the phone's random id is kept only as a salted SHA-256 hash, to count DIFFERENT people and to
// cap how many pairs one phone sends a day.
//
// SAFETY (Nati, Dec 27: "TEST ONLY. Live untouched."):
//  - Everything here is OFF unless the worker has the plain-text binding HEARING_SHARE_TEST = "1".
//    The live version has no such binding: there, POST /api/hearing-fixes writes nothing and
//    GET /api/hearing-fixes.json answers an empty list.
//  - It NEVER uses BAIN_DB (or any other existing database; the test version shares the live D1
//    ids). It writes only to a SEPARATE D1 bound as HEARING_DB — and only if one was bound on
//    purpose. With the flag on but no HEARING_DB, pairs are kept in this worker's memory only
//    (lost on restart; enough to try the admin page on the test site).
//  - Nothing reaches other phones by itself: a pair goes to the owner's review list only after
//    MIN_USERS different phones sent it and most said the search worked; it is served to phones
//    (GET /api/hearing-fixes.json) only after the owner pressed Yes, and each fix has an off switch.
// Imported by _worker.js. Pure ESM, no DOM; tests/test-learn-slowly.mjs runs it with the memory store.

export const HF = { MIN_USERS: 5, OK_RATE: 0.7, DAILY_MAX: 20, PER_POST: 20, MAX_LEN: 30, LIST_MAX: 300, SERVE_MAX: 200 };

export function hfEnabled(env) { return String((env && env.HEARING_SHARE) || '') === '1' || String((env && env.HEARING_SHARE_TEST) || '') === '1'; }
// the ONLY fields a phone may send; anything else (audio, name, email, address, order, …) refuses the whole post
export const BODY_FIELDS = ['device', 'pairs'], PAIR_FIELDS = ['heard', 'meant', 'ok', 'lang'];
function onlyFields(o, allowed) { return !!o && typeof o === 'object' && !Array.isArray(o) && Object.keys(o).every((k) => allowed.includes(k)); }

function norm(s) { return String(s == null ? '' : s).toLowerCase().replace(/[\u2019\u2018`]/g, "'").replace(/'/g, '').replace(/[^a-z0-9 ]+/g, ' ').replace(/\s+/g, ' ').trim(); }

// the same text-only rule as the phone (hearlearn.js cleanPair): 1-3 plain words a side, letters only
export function cleanPair(p) {
  if (!p || typeof p !== 'object') return null;
  const h = norm(p.heard), m = norm(p.meant);
  if (!h || !m || h === m) return null;
  if (/\d/.test(h + m) || h.length > HF.MAX_LEN || m.length > HF.MAX_LEN) return null;
  if (h.split(' ').length > 3 || m.split(' ').length > 3) return null;
  const lang = /^[a-z]{2}$/.test(String(p.lang || '')) ? String(p.lang) : '';
  return { heard: h, meant: m, ok: p.ok !== false, lang };
}
export function cleanBody(body) {
  if (!onlyFields(body, BODY_FIELDS)) return null;
  if (body.pairs != null && (!Array.isArray(body.pairs) || !body.pairs.every((p) => onlyFields(p, PAIR_FIELDS)))) return null;
  const dev = String((body && body.device) || '');
  if (!/^[a-f0-9]{32}$/.test(dev)) return null;
  const seen = new Set(), pairs = [];
  for (const p of (Array.isArray(body.pairs) ? body.pairs : []).slice(0, HF.PER_POST)) {
    const c = cleanPair(p); if (!c) continue;
    const k = c.heard + '>' + c.meant; if (seen.has(k)) continue; seen.add(k); pairs.push(c);
  }
  return { dev, pairs };
}
// ready for the owner's Yes / No: enough DIFFERENT phones, and mostly "the search worked"
export function reviewReady(row, minUsers = HF.MIN_USERS, okRate = HF.OK_RATE) {
  const users = Number(row && row.users) || 0, ok = Number(row && row.ok) || 0;
  return users >= minUsers && users > 0 && ok / users >= okRate;
}
export function statusAfter(row, minUsers, okRate) {
  const s = (row && row.status) || 'collecting';
  if (s === 'collecting' && reviewReady(row, minUsers, okRate)) return 'review';
  return s;   // 'review' / 'approved' / 'rejected' never change by themselves
}

// ---------------------------------------------------------------- stores
// memory store: this worker instance only (no database at all)
export class MemStore {
  constructor() { this.kind = 'memory'; this.fixes = new Map(); this.users = new Map(); this.daily = new Map(); }
  async ready() {}
  async dailyAdd(dayStr, dev, n) { const k = dayStr + '|' + dev, cur = this.daily.get(k) || 0; const allowed = Math.max(0, Math.min(n, HF.DAILY_MAX - cur)); this.daily.set(k, cur + allowed); return allowed; }
  async record(dev, p, now, minUsers, okRate) {
    const key = p.heard + '>' + p.meant;
    let u = this.users.get(key); if (!u) { u = new Map(); this.users.set(key, u); }
    u.set(dev, p.ok ? 1 : 0);
    let f = this.fixes.get(key);
    if (!f) { f = { heard: p.heard, meant: p.meant, lang: p.lang, status: 'collecting', users: 0, ok: 0, first_at: now, last_at: now, decided_at: null, off: 0, clear: 0 }; this.fixes.set(key, f); }
    f.users = u.size; f.ok = [...u.values()].reduce((a, b) => a + b, 0); f.last_at = now; if (p.lang) f.lang = p.lang;
    f.status = statusAfter(f, minUsers, okRate);
    return f;
  }
  async list(limit = HF.LIST_MAX) { return [...this.fixes.values()].sort((a, b) => rank(a) - rank(b) || b.users - a.users).slice(0, limit).map((f) => Object.assign({}, f)); }
  async get(heard, meant) { const f = this.fixes.get(heard + '>' + meant); return f ? Object.assign({}, f) : null; }
  async set(heard, meant, fields) { const f = this.fixes.get(heard + '>' + meant); if (!f) return null; Object.assign(f, fields); return Object.assign({}, f); }
  async approved(limit = HF.SERVE_MAX) { return [...this.fixes.values()].filter((f) => f.status === 'approved' && !f.off).slice(0, limit).map((f) => Object.assign({}, f)); }
}
function rank(f) { return { review: 0, collecting: 1, approved: 2, rejected: 3 }[f.status] ?? 4; }

// D1 store: ONLY a dedicated database (env.HEARING_DB), created here if missing
export const OWN_TABLES = ['hearing_fixes', 'hearing_fix_users', 'hearing_fix_daily'];
export class D1Store {
  constructor(db) { this.kind = 'd1'; this.db = db; this.ok = false; this.refused = false; }
  // a database holding ANY table that is not ours is not a dedicated hearing database: refuse it, write nothing
  async dedicated() {
    const r = await this.db.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all();
    const names = ((r && r.results) || []).map((x) => String(x.name)).filter((n) => !n.startsWith('sqlite_') && !n.startsWith('_cf_') && !n.startsWith('d1_'));   // engine-internal tables
    return names.every((n) => OWN_TABLES.includes(n));
  }
  async ready() {
    if (this.ok) return;
    if (this.refused || !(await this.dedicated())) { this.refused = true; throw new HearingDbRefused(); }
    await this.db.prepare("CREATE TABLE IF NOT EXISTS hearing_fixes (heard TEXT NOT NULL, meant TEXT NOT NULL, lang TEXT NOT NULL DEFAULT '', status TEXT NOT NULL DEFAULT 'collecting', users INTEGER NOT NULL DEFAULT 0, ok INTEGER NOT NULL DEFAULT 0, first_at INTEGER, last_at INTEGER, decided_at INTEGER, off INTEGER NOT NULL DEFAULT 0, clear INTEGER NOT NULL DEFAULT 0, PRIMARY KEY (heard, meant))").run();
    await this.db.prepare('CREATE TABLE IF NOT EXISTS hearing_fix_users (heard TEXT NOT NULL, meant TEXT NOT NULL, dev TEXT NOT NULL, ok INTEGER NOT NULL, at INTEGER, PRIMARY KEY (heard, meant, dev))').run();
    await this.db.prepare('CREATE TABLE IF NOT EXISTS hearing_fix_daily (day TEXT NOT NULL, dev TEXT NOT NULL, n INTEGER NOT NULL DEFAULT 0, PRIMARY KEY (day, dev))').run();
    this.ok = true;
  }
  async dailyAdd(dayStr, dev, n) {
    const r = await this.db.prepare('SELECT n FROM hearing_fix_daily WHERE day = ? AND dev = ?').bind(dayStr, dev).first();
    const cur = Number(r && r.n) || 0, allowed = Math.max(0, Math.min(n, HF.DAILY_MAX - cur));
    if (allowed) await this.db.prepare('INSERT INTO hearing_fix_daily (day, dev, n) VALUES (?, ?, ?) ON CONFLICT(day, dev) DO UPDATE SET n = n + excluded.n').bind(dayStr, dev, allowed).run();
    return allowed;
  }
  async record(dev, p, now, minUsers, okRate) {
    await this.db.prepare('INSERT INTO hearing_fix_users (heard, meant, dev, ok, at) VALUES (?, ?, ?, ?, ?) ON CONFLICT(heard, meant, dev) DO UPDATE SET ok = excluded.ok, at = excluded.at').bind(p.heard, p.meant, dev, p.ok ? 1 : 0, now).run();
    const c = await this.db.prepare('SELECT COUNT(*) AS users, COALESCE(SUM(ok), 0) AS ok FROM hearing_fix_users WHERE heard = ? AND meant = ?').bind(p.heard, p.meant).first();
    await this.db.prepare("INSERT INTO hearing_fixes (heard, meant, lang, status, users, ok, first_at, last_at) VALUES (?, ?, ?, 'collecting', 0, 0, ?, ?) ON CONFLICT(heard, meant) DO NOTHING").bind(p.heard, p.meant, p.lang || '', now, now).run();
    const f = await this.get(p.heard, p.meant);
    const row = Object.assign({}, f, { users: Number(c && c.users) || 0, ok: Number(c && c.ok) || 0 });
    row.status = statusAfter(row, minUsers, okRate);
    await this.db.prepare('UPDATE hearing_fixes SET users = ?, ok = ?, status = ?, last_at = ?, lang = CASE WHEN ? <> \'\' THEN ? ELSE lang END WHERE heard = ? AND meant = ?').bind(row.users, row.ok, row.status, now, p.lang || '', p.lang || '', p.heard, p.meant).run();
    return row;
  }
  async list(limit = HF.LIST_MAX) {
    const r = await this.db.prepare("SELECT heard, meant, lang, status, users, ok, first_at, last_at, decided_at, off, clear FROM hearing_fixes ORDER BY CASE status WHEN 'review' THEN 0 WHEN 'collecting' THEN 1 WHEN 'approved' THEN 2 ELSE 3 END, users DESC LIMIT ?").bind(limit).all();
    return (r && r.results) || [];
  }
  async get(heard, meant) { return await this.db.prepare('SELECT heard, meant, lang, status, users, ok, first_at, last_at, decided_at, off, clear FROM hearing_fixes WHERE heard = ? AND meant = ?').bind(heard, meant).first(); }
  async set(heard, meant, fields) {
    const cols = Object.keys(fields).filter((k) => ['status', 'decided_at', 'off', 'clear'].includes(k));
    if (!cols.length) return await this.get(heard, meant);
    await this.db.prepare('UPDATE hearing_fixes SET ' + cols.map((k) => k + ' = ?').join(', ') + ' WHERE heard = ? AND meant = ?').bind(...cols.map((k) => fields[k]), heard, meant).run();
    return await this.get(heard, meant);
  }
  async approved(limit = HF.SERVE_MAX) {
    const r = await this.db.prepare("SELECT heard, meant, clear FROM hearing_fixes WHERE status = 'approved' AND off = 0 ORDER BY users DESC LIMIT ?").bind(limit).all();
    return (r && r.results) || [];
  }
}

export class HearingDbRefused extends Error { constructor() { super('HEARING_DB is not a dedicated hearing database (it has other tables); nothing written'); this.code = 'hearing_db_not_dedicated'; } }
let memStore = null;
// the store for this request, or null when shared learning is off (live: always null)
export function hfStore(env) {
  if (!hfEnabled(env)) return null;
  if (env.HEARING_DB) return new D1Store(env.HEARING_DB);
  if (!memStore) memStore = new MemStore();
  return memStore;
}
export function _resetMemStore() { memStore = null; }
function cfg(env) {
  const mu = Number(env && env.HEARING_MIN_USERS), ok = Number(env && env.HEARING_OK_RATE);
  return { minUsers: mu >= 2 && mu <= 50 ? Math.floor(mu) : HF.MIN_USERS, okRate: ok > 0 && ok <= 1 ? ok : HF.OK_RATE };
}

// ---------------------------------------------------------------- handlers (no Request objects: easy to test)
// POST /api/hearing-fixes  body { device, pairs }  -> { ok, stored, dropped } | { ok:false, off:true }
// where pairs go, said truthfully: 'd1' = the dedicated HEARING_DB (kept), 'memory' = this worker only (lost on restart)
function where(st) { return { store: st.kind, persistent: st.kind === 'd1' }; }
async function readyOr(st) {
  try { await st.ready(); return null; }
  catch (e) { if (e && e.code === 'hearing_db_not_dedicated') return { ok: false, error: e.code, store: 'refused', persistent: false }; throw e; }
}
export async function receive(env, body, hashFn, now = Date.now()) {
  const st = hfStore(env);
  if (!st) return { ok: false, off: true };
  const c = cleanBody(body);
  if (!c) return { ok: false, error: 'bad_request' };
  if (!c.pairs.length) return Object.assign({ ok: true, stored: 0, dropped: 0 }, where(st));
  { const bad = await readyOr(st); if (bad) return bad; }
  const dev = await hashFn('bain-hf:' + c.dev);
  const dayStr = new Date(now).toISOString().slice(0, 10);
  const allowed = await st.dailyAdd(dayStr, dev, c.pairs.length);
  const { minUsers, okRate } = cfg(env);
  for (const p of c.pairs.slice(0, allowed)) await st.record(dev, p, now, minUsers, okRate);
  return Object.assign({ ok: true, stored: allowed, dropped: c.pairs.length - allowed }, where(st));
}
// GET /api/hearing-fixes.json -> only what the owner approved and did not switch off
export async function served(env) {
  const st = hfStore(env);
  if (!st) return { v: 1, fixes: [] };
  if (await readyOr(st)) return { v: 1, fixes: [] };
  const rows = await st.approved();
  return { v: 1, fixes: rows.map((r) => ({ id: r.heard + '>' + r.meant, heard: r.heard, meant: r.meant, clear: !!Number(r.clear) })) };
}
// owner (PIN) view
export async function ownerList(env) {
  const st = hfStore(env), { minUsers, okRate } = cfg(env);
  if (!st) return { enabled: false, store: 'none', persistent: false, min_users: minUsers, ok_rate: okRate, fixes: [] };
  { const bad = await readyOr(st); if (bad) return { enabled: false, store: 'refused', persistent: false, error: bad.error, min_users: minUsers, ok_rate: okRate, fixes: [] }; }
  return Object.assign({ enabled: true, min_users: minUsers, ok_rate: okRate, fixes: await st.list() }, where(st));
}
// owner decision: approve | reject | off | on | clear | unclear. Approve only from the review list.
export async function ownerDecide(env, body, now = Date.now()) {
  const st = hfStore(env);
  if (!st) return { ok: false, off: true };
  { const bad = await readyOr(st); if (bad) return bad; }
  const heard = norm(body && body.heard), meant = norm(body && body.meant), act = String((body && body.action) || '');
  const f = heard && meant ? await st.get(heard, meant) : null;
  if (!f) return { ok: false, error: 'not_found' };
  let fields = null;
  const { minUsers, okRate } = cfg(env);
  if (act === 'approve') { if (!(f.status === 'review' || (f.status === 'rejected' && reviewReady(f, minUsers, okRate)))) return { ok: false, error: 'not_ready', needs_users: minUsers }; fields = { status: 'approved', decided_at: now, off: 0 }; }
  else if (act === 'reject') fields = { status: 'rejected', decided_at: now };
  else if (act === 'off') fields = { off: 1 };
  else if (act === 'on') fields = { off: 0 };
  else if (act === 'clear') fields = { clear: 1 };
  else if (act === 'unclear') fields = { clear: 0 };
  else return { ok: false, error: 'bad_action' };
  return { ok: true, fix: await st.set(heard, meant, fields) };
}
