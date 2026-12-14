/* AIN Shop build 120 — excluded stores, in Settings (Dec 14 2026).
   The person's own choice, never a built-in block: by default every
   store is searched, Amazon included. In Settings (or by voice) a
   person can name stores not to be searched; the list lives on this
   phone only (localStorage "ain.excludedStores", at most 8 — the
   worker clips exclude_stores to 8). Every search respects it,
   except a search that names that store on purpose ("shoes at
   Amazon") — naming a store overrides the setting for that one
   search only. One-off "don't include Amazon" in a search still
   works exactly as before (build 115); this module only handles
   the standing setting, so its voice phrases need standing words
   ("anymore", "never", "always skip", "excluded stores"). */
(function (root) {
  'use strict';
  var KEY = 'ain.excludedStores';
  var MAX = 8;

  function ls() { try { return root.localStorage || null; } catch (e) { return null; } }
  function fav() { return root.BAIN_FAVORITES || null; }
  function normalize(name) {
    var F = fav();
    if (F && F.normalize) return F.normalize(name);
    return String(name == null ? '' : name).replace(/\s+/g, ' ').trim().slice(0, 40);
  }
  function sameName(a, b) {
    var F = fav();
    if (F && F.sameName) return F.sameName(a, b);
    return String(a).toLowerCase() === String(b).toLowerCase();
  }
  function speak(text) {
    try { if (root.__AIN_ROUTE_SPEAK) { root.__AIN_ROUTE_SPEAK(text); return; } } catch (e) {}
    var A = root.BAIN_APP;
    if (A) {
      try { if (A.status) A.status(text); } catch (e2) {}
      try { if (A.announce) A.announce(text); } catch (e3) {}
      try { if (A.sayNative) A.sayNative(text); } catch (e4) {}
    }
  }
  function joinNames(names) {
    if (names.length === 1) return names[0];
    if (names.length === 2) return names[0] + ' and ' + names[1];
    return names.slice(0, -1).join(', ') + ', and ' + names[names.length - 1];
  }

  function list() {
    var s = ls(); if (!s) return [];
    try {
      var a = JSON.parse(s.getItem(KEY) || '[]');
      if (!Array.isArray(a)) return [];
      var out = [];
      a.forEach(function (x) { var n = normalize(x); if (n && !out.some(function (y) { return sameName(y, n); })) out.push(n); });
      return out.slice(0, MAX);
    } catch (e) { return []; }
  }
  function saveAll(a) {
    var s = ls(); if (!s) return false;
    try { if (a.length) s.setItem(KEY, JSON.stringify(a.slice(0, MAX))); else s.removeItem(KEY); return true; }
    catch (e) { return false; }
  }
  function isExcluded(name) { return list().some(function (n) { return sameName(n, name); }); }
  function listSentence() {
    var a = list();
    if (!a.length) return 'I search every store. No stores are excluded in your settings.';
    return 'In your settings, I do not search ' + joinNames(a) + '. Every other store is searched.';
  }

  function add(name) {
    var n = normalize(name); if (!n) return null;
    var a = list();
    if (a.some(function (x) { return sameName(x, n); })) {
      speak(n + ' is already excluded in your settings. I do not search it.');
      return { added: false, name: n };
    }
    if (a.length >= MAX) {
      speak('You already have ' + MAX + ' excluded stores, so I did not add ' + n + '. Say "search everywhere again" to clear them first.');
      return { added: false, name: n, full: true };
    }
    a.push(n); saveAll(a); refreshUI();
    speak('Okay. I will not search ' + n + ' anymore. It is saved in your settings, and you can undo it any time by saying "search ' + n + ' again".');
    return { added: true, name: n };
  }
  function remove(name) {
    var n = normalize(name); if (!n) return null;
    var a = list(), i = -1;
    for (var k = 0; k < a.length; k++) if (sameName(a[k], n)) { i = k; break; }
    if (i < 0) { speak(n + ' is not excluded in your settings, so I already search it.'); return null; }
    var gone = a.splice(i, 1)[0]; saveAll(a); refreshUI();
    speak('Okay. I will search ' + gone + ' again, like every other store.');
    return gone;
  }
  function clear() {
    var had = list().length;
    saveAll([]); refreshUI();
    speak(had ? 'Okay. No stores are excluded now. I search everywhere again.' : 'No stores were excluded. I already search everywhere.');
    return true;
  }

  /* Merge the standing setting into a search's exclude_stores.
     A store named on purpose in this search (args.stores) wins over
     the setting for this search only. Per-search exclusions the
     person just asked for are kept. Returns a new array. */
  function applyToExclude(exclude, namedStores) {
    var out = [];
    (exclude || []).forEach(function (x) { var n = normalize(x); if (n && !out.some(function (y) { return sameName(y, n); })) out.push(n); });
    list().forEach(function (n) {
      var named = (namedStores || []).some(function (s) { return sameName(s, n); });
      if (!named && !out.some(function (y) { return sameName(y, n); })) out.push(n);
    });
    return out.slice(0, MAX);
  }

  // ---------------- voice / typed commands ----------------
  function parseNames(text) {
    return String(text || '').split(/,|\band\b|&|\+/i)
      .map(function (x) { return x.replace(/^(the|please)\s+/i, '').trim(); })
      .filter(function (x) { return x.length > 0 && x.length <= 40; });
  }
  function stripCmd(text, phrases) {
    var t = ' ' + String(text || '').toLowerCase().trim() + ' ';
    phrases.forEach(function (p) { t = t.split(' ' + p + ' ').join(' '); t = t.split(' ' + p).join(' '); t = t.split(p + ' ').join(' '); });
    return t.replace(/\s+/g, ' ').trim();
  }
  var SETTING_WORDS = ['excluded stores', 'excluded store', 'stores to skip', 'skip list', 'do not search list', "don't search list", 'blocked stores', 'stores i blocked', 'in my settings', 'in settings'];
  function hasSettingWords(t) { return SETTING_WORDS.some(function (p) { return t.indexOf(p) >= 0; }); }

  // Returns 'add'|'remove'|'list'|'clear'|'ask'|null (not this command).
  // One-off search exclusions ("don't include Amazon", "search again
  // without Amazon") deliberately do NOT match: no standing words.
  function command(raw) {
    var text = String(raw || '').toLowerCase().trim(); if (!text) return null;
    var standing = hasSettingWords(text) || /\b(anymore|never|always|from now on|standing)\b/.test(text);
    // clear all
    if (/\b(search everywhere again|clear (my )?(excluded|blocked) stores|remove all (excluded|blocked) stores|unblock all stores|exclude no stores|no excluded stores)\b/.test(text)) { clear(); return 'clear'; }
    // list
    if (hasSettingWords(text) && /^(what|which|show|list|tell|read|say|name|remind|are there|do you|is)\b/.test(text) && !/\b(add|remove|clear|never|anymore)\b/.test(text)) {
      speak(listSentence()); return 'list';
    }
    if (/^(which|what) stores do you (skip|not search|exclude|block)\b/.test(text)) { speak(listSentence()); return 'list'; }
    // remove: "search Amazon again", "remove Amazon from excluded stores", "unblock Amazon"
    var m = /^(?:please )?(?:search|include|check|use)\s+(.+?)\s+again$/.exec(text);
    if (m) { var rn = parseNames(m[1]); if (rn.length) { remove(rn[0]); return 'remove'; } }
    if (/\b(remove|delete|take|unblock)\b/.test(text) && hasSettingWords(text)) {
      var r = stripCmd(text, ['remove', 'delete', 'take', 'unblock', 'from my excluded stores', 'from excluded stores', 'from my settings', 'from settings', 'excluded stores', 'excluded store', 'blocked stores', 'off the skip list', 'off my skip list', 'please']);
      var rns = parseNames(r);
      if (!rns.length) { speak('Which store should I search again?'); return 'ask'; }
      rns.forEach(function (x) { remove(x); });
      return 'remove';
    }
    // add: needs standing intent so a one-off search exclusion is untouched
    var addMatch = null;
    m = /^(?:please )?(?:do not|don't|dont|never|stop)\s+(?:search|check|use|include|show)\s+(.+?)(?:\s+(?:anymore|again|ever|from now on))?$/.exec(text);
    if (m && standing) addMatch = m[1];
    if (!addMatch) {
      m = /^(?:please )?(?:always\s+)?(?:skip|exclude|block)\s+(.+?)(?:\s+(?:always|anymore|from now on))?$/.exec(text);
      if (m && (standing || /^(always\s+)?(skip|exclude|block)\b/.test(text))) addMatch = m[1];
    }
    if (!addMatch && /\badd\b/.test(text) && hasSettingWords(text)) {
      addMatch = stripCmd(text, ['add', 'to my excluded stores', 'to excluded stores', 'to my settings', 'to settings', 'excluded stores', 'excluded store', 'blocked stores', 'to the skip list', 'please']);
    }
    if (addMatch != null) {
      var ans = parseNames(addMatch);
      if (!ans.length) { speak('Which store should I stop searching?'); return 'ask'; }
      ans.forEach(function (x) { add(x); });
      return 'add';
    }
    return null;
  }

  function forAI() {
    var a = list();
    return a.length
      ? 'Excluded stores in Settings (the person chose these; every search skips them unless the person names that store on purpose): ' + a.join(', ') + '. Default is to search every store.'
      : 'No excluded stores in Settings; every store is searched by default.';
  }

  // ---------------- Settings UI ----------------
  function refreshUI() {
    try {
      if (typeof document === 'undefined') return;
      var cur = document.getElementById('exclCur');
      var ul = document.getElementById('exclList');
      if (!cur && !ul) return;
      var a = list();
      if (cur) cur.textContent = a.length
        ? 'Not searched: ' + a.join(', ') + '. Every other store is searched.'
        : 'Every store is searched. Add a store here only if you never want it searched.';
      if (ul) {
        ul.innerHTML = '';
        a.forEach(function (n) {
          var li = document.createElement('li');
          var b = document.createElement('button');
          b.type = 'button'; b.className = 'big alt exclRemove';
          b.textContent = 'Search ' + n + ' again';
          b.setAttribute('aria-label', 'Remove ' + n + ' from excluded stores, search it again');
          b.addEventListener('click', function () { remove(n); });
          li.appendChild(b); ul.appendChild(li);
        });
      }
    } catch (e) {}
  }
  function wireUI() {
    try {
      if (typeof document === 'undefined') return;
      var addBtn = document.getElementById('exclAdd');
      var input = document.getElementById('exclInput');
      var clearBtn = document.getElementById('exclClear');
      if (addBtn && input && !addBtn._exclWired) {
        addBtn._exclWired = true;
        addBtn.addEventListener('click', function () {
          var v = String(input.value || '').trim();
          if (!v) { speak('Type or say a store name first.'); return; }
          parseNames(v).forEach(function (x) { add(x); });
          input.value = '';
        });
      }
      if (clearBtn && !clearBtn._exclWired) {
        clearBtn._exclWired = true;
        clearBtn.addEventListener('click', function () { clear(); });
      }
      refreshUI();
    } catch (e) {}
  }
  if (typeof document !== 'undefined') {
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', wireUI);
    else wireUI();
  }

  root.BAIN_EXCLUDED = { KEY: KEY, MAX: MAX, list: list, add: add, remove: remove,
    clear: clear, isExcluded: isExcluded, listSentence: listSentence,
    applyToExclude: applyToExclude, command: command, forAI: forAI,
    refreshUI: refreshUI, wireUI: wireUI };
  if (typeof module !== 'undefined' && module.exports) module.exports = root.BAIN_EXCLUDED;
})(typeof window !== 'undefined' ? window : globalThis);
