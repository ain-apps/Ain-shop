// AIN Shop — family shared list (Dec 8, Job 6).
// One list, many phones: the owner says "share my list with [name]",
// the app makes an invite link, and the invited person taps it, installs
// AIN Shop if they do not have it, and joins. Anything they add shows on
// the owner's list, and vice versa. Only invited people can see or add —
// nothing is shared by default, and the invite code is the secret: the
// server (shared_lists in D1) refuses anyone who does not know it, and
// only the owner can remove someone.
// The list itself stays the phone's own bain:basket (checkout.js);
// this module only moves items between that list and the server, through
// BAIN_BUYWALK (push on add, pull on sync). The owner's display name is
// Nati; a member is known by the name they joined with.
// window.BAIN_SHARE
(function (root) {
  'use strict';

  var KEY = 'bain:share';   // { code, owner, name, role, invited: [names] }
  // Phase 3 fix (Dec 21): the owner used to be hard-coded as 'Nati' for
  // EVERY user (and sent to the server with each added item). Now it is
  // this phone's own saved first name (name.js), or a neutral word.
  function ownerName() { try { var N = root.BAIN_NAME; var n = N && N.name ? N.name() : ''; if (n) return String(n).slice(0, 30); } catch (e) {} return 'the list owner'; }
  var joinNotice = null;    // set by a join from an invite link; spoken once at mic-live
  var mem = null;           // in-memory fallback when localStorage is unavailable (tests)

  function store() { try { return root.localStorage || null; } catch (e) { return null; } }
  function load() {
    if (mem) return mem;
    try { var s = store(); if (s) { var v = s.getItem(KEY); if (v) return JSON.parse(v); } } catch (e) {}
    return null;
  }
  function save(st) {
    mem = st;
    try { var s = store(); if (s) s.setItem(KEY, JSON.stringify(st)); } catch (e) {}
  }
  function clear() {
    mem = null;
    try { var s = store(); if (s) s.removeItem(KEY); } catch (e) {}
  }
  function token() {
    var a = new Uint8Array(16), out = '', i;
    try { if (root.crypto && root.crypto.getRandomValues) root.crypto.getRandomValues(a); } catch (e) {}
    for (i = 0; i < 16; i++) out += ('0' + (a[i] || Math.floor(Math.random() * 256)).toString(16)).slice(-2);
    return out;
  }
  function post(path, body) {
    var f = root.fetch;
    if (!f) return Promise.resolve({ error: 'offline' });
    return f(path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body || {}) })
      .then(function (r) { return r.json().catch(function () { return { error: 'bad_answer' }; }); })
      .catch(function () { return { error: 'offline' }; });
  }
  function origin() { try { return root.location.origin; } catch (e) { return ''; } }
  function link(code) { return origin() + '/share?code=' + code; }
  function state() { return load(); }
  function myName() {
    var st = load();
    if (!st) return ownerName();
    return st.role === 'owner' ? ownerName() : (st.name || 'a family member');
  }
  function createShare() {
    var st = load();
    if (st && st.code) return Promise.resolve({ ok: true, code: st.code, link: link(st.code) });
    var owner = token();
    return post('/api/share/create', { owner: owner }).then(function (j) {
      if (!j || j.error || !j.code) return { error: (j && j.error) || 'share_failed' };
      st = { code: j.code, owner: owner, name: ownerName(), role: 'owner', invited: [] };
      save(st);
      return { ok: true, code: j.code, link: link(j.code) };
    });
  }
  function invite(name) {
    name = String(name || '').trim().slice(0, 60);
    if (!name) return Promise.resolve({ error: 'bad_name' });
    return createShare().then(function (r) {
      if (!r || r.error) return r;
      var st = load();
      if (st && st.invited.indexOf(name) === -1) { st.invited.push(name); save(st); }
      return { ok: true, code: r.code, link: r.link, name: name };
    });
  }
  function joinShare(code, name) {
    code = String(code || '').trim().toUpperCase();
    name = String(name || '').trim().slice(0, 60);
    if (!code || !name) return Promise.resolve({ error: 'bad_request' });
    return post('/api/share/join', { code: code, name: name }).then(function (j) {
      if (!j || j.error) return { error: (j && j.error) || 'join_failed' };
      save({ code: code, owner: '', name: name, role: 'member', invited: [] });
      joinNotice = 'You joined the shared shopping list.';
      return { ok: true };
    });
  }
  function takeJoinNotice() { var n = joinNotice; joinNotice = null; return n; }
  function joinFromUrl(search) {
    var m = /[?&]share=([A-Za-z0-9]+)/.exec(String(search || ''));
    if (!m) return Promise.resolve({ joined: false });
    var code = m[1].toUpperCase();
    var st = load();
    if (st && st.code === code) return Promise.resolve({ joined: false, already: true });
    var nm = /[?&]name=([^&]+)/.exec(String(search || ''));
    var name = '';
    try { name = nm ? decodeURIComponent(nm[1].replace(/\+/g, ' ')).trim().slice(0, 60) : ''; } catch (e) {}
    if (!name) return Promise.resolve({ joined: false, needName: true });
    return joinShare(code, name).then(function (r) { return { joined: !!(r && r.ok) }; });
  }
  function sync() {
    var st = load();
    if (!st || !st.code) return Promise.resolve({ error: 'not_shared' });
    var body = { code: st.code, name: st.name || '' };
    if (st.role === 'owner' && st.owner) body.owner = st.owner;
    return post('/api/share/list', body);
  }
  function pushItem(item) {
    var st = load();
    if (!st || !st.code || !item || !item.url) return Promise.resolve({ ok: false, skipped: true });
    var body = { code: st.code, name: myName(), item: { url: item.url, title: item.title || '', price: (typeof item.price === 'number') ? item.price : null, store: item.store || '' } };
    if (st.role === 'owner' && st.owner) body.owner = st.owner;
    return post('/api/share/add', body);
  }
  function removeItem(url) {
    var st = load();
    if (!st || !st.code || !url) return Promise.resolve({ ok: false, skipped: true });
    var body = { code: st.code, name: myName(), url: url };
    if (st.role === 'owner' && st.owner) body.owner = st.owner;
    return post('/api/share/remove', body);
  }
  function revokeMember(name) {
    var st = load();
    if (!st || !st.code || st.role !== 'owner' || !st.owner) return Promise.resolve({ error: 'not_owner' });
    name = String(name || '').trim().slice(0, 60);
    if (!name) return Promise.resolve({ error: 'bad_name' });
    return post('/api/share/revoke', { code: st.code, owner: st.owner, name: name }).then(function (j) {
      if (j && j.ok) {
        var s2 = load();
        if (s2 && s2.invited) { s2.invited = s2.invited.filter(function (n) { return n !== name; }); save(s2); }
      }
      return j;
    });
  }

  var api = { state: state, myName: myName, createShare: createShare, invite: invite, joinShare: joinShare,
    joinFromUrl: joinFromUrl, takeJoinNotice: takeJoinNotice, sync: sync, pushItem: pushItem,
    removeItem: removeItem, revokeMember: revokeMember, link: link, _clear: clear };
  root.BAIN_SHARE = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
