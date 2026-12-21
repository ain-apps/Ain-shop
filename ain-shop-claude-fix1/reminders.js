/* AIN Shop v40 — voice reminders (Nati, Nov 30 2026). "Remind me to buy milk tomorrow" creates a spoken reminder tied to
   the shopping list. It is spoken at the right time: when the app opens at that time (app.js init), in the greeting of the
   next voice call (ai.js greeting()), or at the top of the daily roundup (roundup.js). When it fires, she offers to add the
   item to the shopping list. Reminders live on this phone only (localStorage bain:reminders) — no server, no push, no timer:
   nothing is checked unless the app is open, because there is no live server access. A reminder with no time means tomorrow
   morning. Nothing is shared. */
(function (root) {
  'use strict';
  var KEY = 'bain:reminders';
  var mem = '[]';   // in-memory fallback when localStorage is not there (tests, private mode)
  function store() { try { return root.localStorage || null; } catch (e) { return null; } }
  function load() {
    var ls = store(), raw = '';
    try { raw = ls ? (ls.getItem(KEY) || '[]') : mem; } catch (e) { raw = mem; }
    try { var a = JSON.parse(raw); return Array.isArray(a) ? a : []; } catch (e) { return []; }
  }
  function save(a) {
    var s = JSON.stringify((a || []).slice(0, 50)), ls = store();
    try { if (ls) ls.setItem(KEY, s); else mem = s; } catch (e) { mem = s; }
  }
  function APP() { return root.BAIN_APP; }
  function aiOn() { return !!(root.BAIN_AI && root.BAIN_AI.active()); }
  function sayNative(t) { var A = APP(); if (A && A.sayNative) { try { A.sayNative(t); } catch (e) {} } if (A && A.announce) { try { A.announce(t); } catch (e) {} } }

  // ---------- when: words → a time ----------
  var DAYS = { sunday: 0, monday: 1, tuesday: 2, wednesday: 3, thursday: 4, friday: 5, saturday: 6 };
  var DAYNAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
  function at(d, h, m) { var x = new Date(d.getTime()); x.setHours(h, m || 0, 0, 0); return x.getTime(); }
  function nextDay(d, dow, h) { var x = new Date(d.getTime()); var add = (dow - x.getDay() + 7) % 7 || 7; x.setDate(x.getDate() + add); return at(x, h, 0); }
  // "tomorrow morning", "tonight", "in 2 hours", "at 9am", "on Friday", "next Monday", "this weekend" → { when, label } or null.
  // Morning means 9 AM, afternoon 3 PM, evening/night 7 PM. A time already past today moves to tomorrow.
  function parseWhen(text, nowMs) {
    var now = new Date(nowMs == null ? Date.now() : nowMs);
    var t = String(text || '').toLowerCase().replace(/\s+/g, ' ').trim();
    if (!t) return null;
    var m;
    if ((m = t.match(/^in (\d+)\s*(minutes?|mins?)\b/))) return { when: now.getTime() + parseInt(m[1], 10) * 60000, label: 'in ' + m[1] + ' minute' + (m[1] === '1' ? '' : 's') };
    if ((m = t.match(/^in (\d+)\s*hours?\b/))) return { when: now.getTime() + parseInt(m[1], 10) * 3600000, label: 'in ' + m[1] + ' hour' + (m[1] === '1' ? '' : 's') };
    if (/^in an? hour\b/.test(t)) return { when: now.getTime() + 3600000, label: 'in an hour' };
    if (/^in half an? hour\b/.test(t)) return { when: now.getTime() + 1800000, label: 'in half an hour' };
    if ((m = t.match(/^at (\d{1,2})(?::(\d{2}))?\s*(am|pm)\b/))) {
      var h = parseInt(m[1], 10) % 12 + (m[3] === 'pm' ? 12 : 0), w = at(now, h, parseInt(m[2] || '0', 10));
      if (w <= now.getTime()) w += 86400000;
      return { when: w, label: 'at ' + m[1] + (m[2] ? ':' + m[2] : '') + ' ' + m[3].toUpperCase() };
    }
    if (/^tomorrow morning\b/.test(t) || /^in the morning\b/.test(t)) { var tm = new Date(now.getTime() + 86400000); return { when: at(tm, 9), label: 'tomorrow morning' }; }
    if (/^tomorrow afternoon\b/.test(t)) { var ta = new Date(now.getTime() + 86400000); return { when: at(ta, 15), label: 'tomorrow afternoon' }; }
    if (/^tomorrow (evening|night)\b/.test(t)) { var te = new Date(now.getTime() + 86400000); return { when: at(te, 19), label: 'tomorrow evening' }; }
    if (/^tomorrow\b/.test(t)) { var to = new Date(now.getTime() + 86400000); return { when: at(to, 9), label: 'tomorrow morning' }; }
    if (/^tonight\b/.test(t) || /^this evening\b/.test(t)) { var w = at(now, 19); var wp = w <= now.getTime(); if (wp) w += 86400000; return { when: w, label: wp ? 'tomorrow evening' : 'tonight' }; }
    if (/^this afternoon\b/.test(t)) { var wa = at(now, 15); var ap = wa <= now.getTime(); if (ap) wa += 86400000; return { when: wa, label: ap ? 'tomorrow afternoon' : 'this afternoon' }; }
    if (/^this morning\b/.test(t)) { var wm = at(now, 9); var mp = wm <= now.getTime(); if (mp) wm += 86400000; return { when: wm, label: mp ? 'tomorrow morning' : 'this morning' }; }
    if (/^this weekend\b/.test(t)) return { when: nextDay(now, 6, 9), label: 'on Saturday' };
    if ((m = t.match(/^(?:next\s+)?(sunday|monday|tuesday|wednesday|thursday|friday|saturday)\b/)) || (m = t.match(/^on\s+(sunday|monday|tuesday|wednesday|thursday|friday|saturday)\b/))) {
      var dow = DAYS[m[1]];
      return { when: nextDay(now, dow, 9), label: 'on ' + DAYNAMES[dow] };
    }
    if (/^today\b/.test(t)) { var td = at(now, 9); var tp = td <= now.getTime(); if (tp) td += 86400000; return { when: td, label: tp ? 'tomorrow morning' : 'today' }; }
    return null;
  }
  // the when-phrase at the END of the words ("buy milk tomorrow" → "tomorrow"); the rest is the item
  var WHEN_TAIL = /(tomorrow (morning|afternoon|evening|night)|tomorrow|tonight|this (morning|afternoon|evening)|in the morning|in an? hour|in half an? hour|in \d+ (minutes?|mins?|hours?)|at \d{1,2}(:\d{2})?\s*(am|pm)|on (sunday|monday|tuesday|wednesday|thursday|friday|saturday)|next (sunday|monday|tuesday|wednesday|thursday|friday|saturday)|(sunday|monday|tuesday|wednesday|thursday|friday|saturday)|this weekend|today)\s*$/;
  function splitItemWhen(text) {
    var t = String(text || '').toLowerCase().replace(/\s+/g, ' ').trim();
    var m = t.match(WHEN_TAIL);
    if (!m) return { item: t, whenText: '' };
    return { item: t.slice(0, m.index).trim(), whenText: m[0].trim() };
  }
  function cleanItem(item) {
    var s = String(item || '').replace(/^(remind me to|remind me|please)\s+/, '').replace(/^(to\s+)?(buy|get|pick up|order)\s+/, '').replace(/\s+for me\s*$/, '').trim();
    return s;
  }

  // ---------- the list (this phone only) ----------
  function add(item, whenText, nowMs) {
    var it = cleanItem(item); if (!it) return null;
    var p = parseWhen(whenText, nowMs);
    if (!p) p = parseWhen('tomorrow morning', nowMs);   // no time said → tomorrow morning
    var a = load();
    var r = { id: Date.now() + '-' + Math.floor(Math.random() * 1000), item: it, when: p.when, label: p.label, done: false, added: Date.now() };
    a.push(r); save(a);
    return r;
  }
  function list() { return load().filter(function (r) { return !r.done; }).sort(function (a, b) { return a.when - b.when; }); }
  function due(nowMs) { var n = nowMs == null ? Date.now() : nowMs; return list().filter(function (r) { return r.when <= n; }); }
  function markSpoken(rs) {
    var a = load(), ids = {};
    (rs || []).forEach(function (r) { ids[r.id] = 1; });
    var changed = false;
    a.forEach(function (r) { if (ids[r.id] && !r.done) { r.done = true; changed = true; } });
    if (changed) save(a);
    return changed;
  }
  function remove(itemWords) {
    var q = String(itemWords || '').toLowerCase().replace(/\s+/g, ' ').trim(); if (!q) return null;
    var a = load();
    var i = -1;
    for (var k = 0; k < a.length; k++) if (!a[k].done && (a[k].item.toLowerCase() === q || a[k].item.toLowerCase().indexOf(q) >= 0 || q.indexOf(a[k].item.toLowerCase()) >= 0)) { i = k; break; }
    if (i < 0) return null;
    var r = a.splice(i, 1)[0]; save(a);
    return r;
  }
  function clearAll() { save([]); }
  // one spoken line per due reminder ("Reminder: buy milk.")
  function dueLine(nowMs) {
    var d = due(nowMs);
    if (!d.length) return '';
    return d.map(function (r) { return 'Reminder: buy ' + r.item + '.'; }).join(' ');
  }
  // speak what is due now; in a call, ask about adding the first one to the shopping list
  function speakDue(nowMs) {
    var d = due(nowMs);
    if (!d.length) return false;
    // the first-run tour speaks first when it is playing — wait for it
    if (root.BAIN_TOUR && root.BAIN_TOUR.playing && root.BAIN_TOUR.playing()) { setTimeout(function () { speakDue(nowMs); }, 45000); return true; }
    var line = dueLine(nowMs);
    markSpoken(d);
    var first = d[0];
    if (aiOn() && root.BAIN_CONVO && root.BAIN_CONVO.askConfirm) {
      try {
        root.BAIN_CONVO.askConfirm('You asked me to remind you to buy ' + first.item + '. Shall I add ' + first.item + ' to your shopping list?',
          function () { try { if (root.BAIN_SHOPLIST) root.BAIN_SHOPLIST.addNow(first.item, 1); } catch (e) {} },
          function () {});
        var AI = root.BAIN_AI; if (AI && AI.tell) { try { AI.tell('Reminders due now: ' + line + ' Say each one briefly, then ask if they want it added to the shopping list.'); } catch (e) {} }
        return true;
      } catch (e) {}
    }
    sayNative(line + ' Say "add it to my list" to add it.');
    return true;
  }
  // typed: "remind me to buy milk tomorrow", "what are my reminders", "cancel the milk reminder"
  function command(raw) {
    var t = String(raw || '').toLowerCase().replace(/\s+/g, ' ').trim(); if (!t) return null;
    if (/^(what are|show|list|read)?\s*(my )?reminders?\b/.test(t) && !/remind me/.test(t)) {
      var l = list();
      sayNative(l.length ? 'Your reminders: ' + l.map(function (r) { return 'buy ' + r.item + ' ' + r.label; }).join(', ') + '.' : 'You have no reminders set.');
      return 'reminders';
    }
    // Dec 21, 2026: "cancel running low reminders" is the running-low
    // switch (runninglow.js via buywalk), not a dated reminder
    if (/^(cancel|forget|remove|delete)\b/.test(t) && /reminder/.test(t) && !/running[ -]low|running out/.test(t)) {
      var what = t.replace(/^(cancel|forget|remove|delete)\s+(my\s+|the\s+)?/, '').replace(/\s*reminder(s)?\s*$/, '').trim();
      var r = remove(what);
      sayNative(r ? 'Reminder cancelled: buy ' + r.item + '.' : 'I couldn\'t find a reminder for that.');
      return 'reminders';
    }
    if (/^remind me\b/.test(t)) {
      var s = splitItemWhen(t), r2 = add(s.item, s.whenText);
      if (!r2) { sayNative('I couldn\'t understand that reminder. Say it like: remind me to buy milk tomorrow.'); return 'reminders'; }
      sayNative('Reminder set: buy ' + r2.item + ' ' + r2.label + '.');
      return 'reminders';
    }
    return null;
  }
  function promptSection() {
    return 'VOICE REMINDERS (v40): "remind me to buy milk tomorrow" — call set_reminder with item "milk" and when "tomorrow morning" (the words they said: "tomorrow", "tonight", "in 2 hours", "at 9am", "on Friday", "next Monday" — no time said means tomorrow morning). Then say the reminder back ("Reminder set: buy milk tomorrow morning."). Reminders live on this phone only and are spoken when the app opens at that time, in the next call\'s greeting, or in the daily roundup; when one fires, offer to add the item to the shopping list (list_add). "What are my reminders" = list_reminders (read them briefly: item and when). "Cancel the milk reminder" = cancel_reminder with the item. Never invent a reminder they did not set.';
  }

  var api = { parseWhen: parseWhen, splitItemWhen: splitItemWhen, cleanItem: cleanItem, add: add, list: list, due: due, dueLine: dueLine, markSpoken: markSpoken, remove: remove, clearAll: clearAll, speakDue: speakDue, command: command, promptSection: promptSection };
  root.BAIN_REMIND = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
