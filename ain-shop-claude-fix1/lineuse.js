/* AIN Shop — fixed-line use counters, test 140 round 2 (Nati, Dec 28 2026:
   "set records to see what word could be record in order to not cost me more money").
   PURPOSE: know which fixed sentences she says most, so future recording covers the
   high-use lines first.

   WHAT IS STORED (this phone only, localStorage 'bain:lineuse') — and nothing else:
     { v: 1, since: 'YYYY-MM-DD',
       n:     { '<set>|<catalog id>|<route>': count, ... },   e.g. 'en-GB|still_checking|phone': 4
       other: { '<language>|<route>': count } }                every line that is NOT a catalog
                                                                sentence (products, prices, names,
                                                                his own words) is ONE number per
                                                                language — never its text.
     set   = the language / accent set the line was said in: en-US | en-GB | en-AU | other
             English accents (en-IE …) | he | another language code (es …)
     route = clip (a recording played) | phone (the phone's own voice) | live (said by the
             paid live voice, inside a live call)
   NEVER stored: the words of a dynamic line, anything he said, audio, names, device or
   account ids, times of day, transcripts. NEVER sent: this file has no fetch, sendBeacon,
   XMLHttpRequest or WebSocket. "Delete my data" (localStorage.clear) erases it; so does
   "reset line counts".
   DEFAULT: ON, on the phone only. Justification: it is only catalog ids and counts that
   never leave the phone, so nothing personal is collected or shared; a server copy would
   need his yes (none is built — see the test 140 round 2 report). He can still say
   "line counts off".
   Voice: "line counts" (or "which lines do you say most") reads the top 5;
   "reset line counts"; "line counts off" / "line counts on".
   window.BAIN_LINEUSE — Android: voice/LineUse.kt (same keys, same rules). */
(function (root) {
  'use strict';
  var KEY = 'bain:lineuse', OFF_KEY = 'bain:lineuse:off';
  var mem = {};
  function ls() { try { return root.localStorage || null; } catch (e) { return null; } }
  function get(k) { var s = ls(); try { return s ? s.getItem(k) : (mem[k] == null ? null : mem[k]); } catch (e) { return mem[k] == null ? null : mem[k]; } }
  function put(k, v) { var s = ls(); try { if (s) { if (v == null) s.removeItem(k); else s.setItem(k, v); } else { if (v == null) delete mem[k]; else mem[k] = v; } } catch (e) { if (v == null) delete mem[k]; else mem[k] = v; } }
  function today() { var d = new Date(); return d.getFullYear() + '-' + ('0' + (d.getMonth() + 1)).slice(-2) + '-' + ('0' + d.getDate()).slice(-2); }
  function blank() { return { v: 1, since: today(), n: {}, other: {} }; }
  function load() {
    var o = null; try { o = JSON.parse(get(KEY) || 'null'); } catch (e) { o = null; }
    if (!o || typeof o !== 'object' || o.v !== 1) return blank();
    var b = blank(); b.since = typeof o.since === 'string' ? o.since.slice(0, 10) : b.since;
    ['n', 'other'].forEach(function (k) { var src = o[k] && typeof o[k] === 'object' ? o[k] : {}; for (var x in src) { var c = Number(src[x]); if (/^[a-zA-Z-]{2,6}\|[a-z0-9_|]+$/.test(x) && isFinite(c) && c > 0) b[k][x] = Math.floor(c); } });
    return b;
  }
  function save(o) { put(KEY, JSON.stringify(o)); }
  function on() { return get(OFF_KEY) !== '1'; }
  function setOn(b) { put(OFF_KEY, b ? null : '1'); return on(); }
  function lang2(l) { return String(l || 'en').slice(0, 2).toLowerCase(); }
  // the set label used for counting (accent counts even with a man's voice: the question is
  // which SENTENCES in which accent would be worth recording)
  function setLabel(lang) {
    var l = lang2(lang);
    if (l === 'he') return 'he';
    if (l !== 'en') return /^[a-z]{2}$/.test(l) ? l : 'xx';
    var a = null; try { var V = root.BAIN_VOICECHOICE; a = V && V.current ? V.current().accent : null; } catch (e) {}
    return a && /^en-[A-Z]{2}$/.test(a) ? a : 'en-US';
  }
  var ROUTES = { clip: 1, phone: 1, live: 1 };
  // note(text, lang, route) — called once per spoken line (turntalk.js speak paths, ai.js sayLine).
  function note(text, lang, route) {
    if (!on() || !text) return null;
    route = ROUTES[route] ? route : 'phone';
    var VL = root.BAIN_VOICELINES, e = null, set = setLabel(lang);
    try { e = VL && VL.lookup ? VL.lookup(text, lang) : null; } catch (x) { e = null; }
    var o = load();
    if (e && (set === 'he' || set.slice(0, 2) === 'en')) { var k = set + '|' + e.id + '|' + route; o.n[k] = (o.n[k] || 0) + 1; }
    else { var k2 = set + '|' + route; o.other[k2] = (o.other[k2] || 0) + 1; e = null; }
    save(o);
    return e ? e.id : 'other';
  }

  // ---- the report (top lines + estimated saving) ----
  // Repo cost assumptions (costmodel.js): live voice ~2.5 cents a minute of audio; one recording
  // ~1.5 cents a minute, ONCE per take. ~14 spoken characters a second.
  var LIVE_CPM = 2.5, GEN_CPM = 1.5, CPS = 14;
  function secondsOf(id, set) {
    var VL = root.BAIN_VOICELINES, e = null;
    try { e = VL.CATALOG.filter(function (x) { return x.id === id; })[0]; } catch (x) {}
    var t = e ? (set === 'he' ? e.he : e.en) : ''; return t ? t.length / CPS : 0;
  }
  // -> { since, total, other, lines: [{ set, id, count, clip, phone, live, liveCentsSoFar, recordOnceCents }] } (most used first)
  function report(limit) {
    var o = load(), by = {}, total = 0, other = 0;
    for (var k in o.n) { var p = k.split('|'), key = p[0] + '|' + p[1]; by[key] = by[key] || { set: p[0], id: p[1], count: 0, clip: 0, phone: 0, live: 0 }; by[key][p[2]] += o.n[k]; by[key].count += o.n[k]; total += o.n[k]; }
    for (var k2 in o.other) other += o.other[k2];
    var VL = root.BAIN_VOICELINES;
    var lines = Object.keys(by).map(function (key) {
      var r = by[key], s = secondsOf(r.id, r.set), takes = 1;
      try { takes = (VL.CATALOG.filter(function (x) { return x.id === r.id; })[0] || {}).takes || 1; } catch (x) {}
      r.liveCentsSoFar = Math.round(r.live * s / 60 * LIVE_CPM * 1000) / 1000;            // what those live-voice plays cost (estimate)
      r.recordOnceCents = Math.round(takes * s / 60 * GEN_CPM * 1000) / 1000;              // making its recording(s) once
      return r;
    }).sort(function (a, b) { return b.count - a.count || (a.set + a.id < b.set + b.id ? -1 : 1); });
    return { since: o.since, total: total, other: other, lines: limit ? lines.slice(0, limit) : lines };
  }
  function setName(s) { return { 'en-US': 'American', 'en-GB': 'British', 'en-AU': 'Australian', he: 'Hebrew' }[s] || s; }
  function reportLine() {
    var r = report(5);
    if (!r.total && !r.other) return on() ? 'No fixed lines counted yet.' : 'Line counts are off.';
    var parts = r.lines.map(function (x, i) { return (i + 1) + '. ' + x.id.replace(/_/g, ' ') + ', ' + setName(x.set) + ', ' + x.count + (x.count === 1 ? ' time' : ' times'); });
    return 'Since ' + r.since + ': ' + r.total + ' fixed lines and ' + r.other + ' other lines. Most used: ' + (parts.join('. ') || 'none') + '. Only line names and counts are kept, on this phone.';
  }
  function reset() { save(blank()); return true; }

  // ---- voice commands (whole sentence only) ----
  function norm(t) { return String(t || '').toLowerCase().replace(/[’‘']/g, '').replace(/[^a-z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim(); }
  var READ = /^(?:read |tell me |say )?(?:the |my )?(?:fixed )?line (?:counts|use|usage)(?: report)?$|^which lines do you (?:say|use) (?:the )?most$|^what lines do you say most$/;
  var RESET = /^(?:reset|clear|delete) (?:the )?(?:fixed )?line (?:counts|use|usage)$/;
  var OFF = /^(?:fixed )?line (?:counts|counting) off$|^(?:turn off|stop) (?:the )?line (?:counts|counting)$/;
  var ON = /^(?:fixed )?line (?:counts|counting) on$|^(?:turn on|start) (?:the )?line (?:counts|counting)$/;
  function match(text) { var t = norm(text).replace(/^(?:please|ok|okay|hey) /, '').replace(/ please$/, ''); if (!t || t.length > 60) return null; if (RESET.test(t)) return 'reset'; if (OFF.test(t)) return 'off'; if (ON.test(t)) return 'on'; if (READ.test(t)) return 'read'; return null; }
  function lineFor(kind) {
    if (kind === 'reset') { reset(); return 'Done, line counts are reset.'; }
    if (kind === 'off') { setOn(false); return 'Line counts are off.'; }
    if (kind === 'on') { setOn(true); return 'Line counts are on. Only line names and counts are kept, on this phone.'; }
    if (kind === 'read') return reportLine();
    return null;
  }
  function command(raw, speak) {
    var k = match(raw); if (!k) return null;
    var line = lineFor(k);
    try { if (typeof speak === 'function') speak(line); else if (root.__AIN_ROUTE_SPEAK) root.__AIN_ROUTE_SPEAK(line); else if (root.BAIN_APP && root.BAIN_APP.sayNative) root.BAIN_APP.sayNative(line); } catch (e) {}
    return k;
  }

  var api = { KEY: KEY, OFF_KEY: OFF_KEY, note: note, report: report, reportLine: reportLine, reset: reset, on: on, setOn: setOn, match: match, lineFor: lineFor, command: command, setLabel: setLabel, load: load, LIVE_CPM: LIVE_CPM, GEN_CPM: GEN_CPM };
  root.BAIN_LINEUSE = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
