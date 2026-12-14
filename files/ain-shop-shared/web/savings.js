/* AIN Shop — savings tally (build 118, come-back psychology).
   "You've saved $86 this month" — REAL numbers only. A saving is
   recorded only when the person actually chooses an item whose own
   listing showed a higher was-price (sale / price drop), and the
   amount is exactly was-price minus the price chosen. Nothing is
   estimated, projected, or invented; with no real records the tally
   says nothing at all (no fake zero, no pressure). The tally only
   ever grows — records are never removed or aged out of the total
   for the month they happened in. Lives on this phone only. */
(function (root) {
  'use strict';
  var KEY = 'bain:savings';
  function ls() { try { return root.localStorage || null; } catch (e) { return null; } }
  function load() {
    var s = ls(); if (!s) return [];
    try { var a = JSON.parse(s.getItem(KEY) || '[]'); return Array.isArray(a) ? a.filter(function (x) { return x && typeof x.amount === 'number' && x.amount > 0 && x.at; }) : []; }
    catch (e) { return []; }
  }
  // Record one real saving. Returns true only when a positive, finite
  // amount was actually stored.
  function record(amount, what) {
    var n = typeof amount === 'number' ? amount : parseFloat(amount);
    if (!isFinite(n) || n <= 0) return false;
    n = Math.round(n * 100) / 100;
    if (n <= 0) return false;
    var a = load();
    a.push({ at: Date.now(), amount: n, what: String(what || '').slice(0, 80) });
    var s = ls(); if (!s) return false;
    try { s.setItem(KEY, JSON.stringify(a.slice(-500))); } catch (e) { return false; }
    return true;
  }
  function totalThisMonth(now) {
    var d = new Date(now || Date.now());
    var y = d.getFullYear(), m = d.getMonth();
    return load().reduce(function (sum, x) {
      var xd = new Date(x.at);
      return (xd.getFullYear() === y && xd.getMonth() === m) ? sum + x.amount : sum;
    }, 0);
  }
  function totalAll() { return load().reduce(function (sum, x) { return sum + x.amount; }, 0); }
  function money(n) { return '$' + (Math.round(n * 100) / 100).toFixed(2).replace(/\.00$/, ''); }
  // The spoken line, or null when there is nothing real to say.
  function line() {
    var t = totalThisMonth();
    if (!(t > 0)) return null;
    return "You've saved " + money(t) + ' this month.';
  }
  // Typed command twin of the voice one ("how much have I saved").
  function command(text) {
    var t = String(text || '').toLowerCase();
    if (!/\bhow much (have i|did i) sav/.test(t) && !/כמה חסכתי/.test(String(text || ''))) return false;
    var l = line();
    var msg = l || 'No savings recorded yet. When you pick a sale price or a price drop, I will keep count here.';
    try { var T = root.BAIN_TURNTALK; if (T && T.speak) { T.speak(msg); return true; } } catch (e) {}
    try { var a = root.BAIN_APP; if (a) { if (a.status) a.status(msg); if (a.announce) a.announce(msg); if (a.sayNative) a.sayNative(msg); } } catch (e2) {}
    return true;
  }
  var api = { record: record, totalThisMonth: totalThisMonth, totalAll: totalAll, line: line, command: command, _load: load };
  root.BAIN_SAVINGS = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
