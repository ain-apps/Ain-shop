/* AIN Shop — hearing rules (free order items 4, 5, 6 — Dec 23, 2026).
   One pure file for the phone listener (turntalk.js), the live call (ai.js), the
   server (searchrouter / _worker.js) and — ported line for line — Android
   (rules/Hearing.kt, checked by parity fixtures that
   ain-shop-shared/tools/make-parity-fixtures.mjs makes by running THIS file).
   General rules, never one brand or one item:
   - hintWords / promptHint (item 4): the brand + item words the listeners are
     told to expect, from the ONE brand list (wholeitem.js) and the ONE item
     vocabulary (hearvocab.js, generated from searchrouter.js). Short on
     purpose: a long hint makes speech-to-text worse.
   - skeleton / soundFix (item 5): sound-alike matching. A heard span that
     sounds like a brand ("sam edleman", "addidas", "sketchers") becomes that
     brand; an unknown word that sounds like a catalog item word ("sox") becomes
     that word. Only words we do not know are ever changed, and only to ONE
     match (two equally good matches change nothing).
   - pick (item 5): of the recognizer's alternate hearings, the one most
     consistent with the catalog (known item / brand words, not a fragment,
     the recognizer's own confidence) — never a fragment over a whole sentence.
   - unsure / resolveAsk (item 6): ask ONE short question only when the
     hearing is really unsure — two alternate hearings that name different
     items/brands and score almost the same ("Did you say X, or Y?"), or a low
     recognizer confidence on words we do not know ("X — right?"). A clear
     request never gets a question.
   Pure: no DOM, no timers, no network. */
(function (root) {
  'use strict';

  var WI = function () { return root.BAIN_WHOLEITEM || null; };
  var HV = function () { return root.BAIN_HEARVOCAB || { words: [], common: [], hintItems: [] }; };

  var CONF_LOW = 0.4;        // a recognizer confidence below this is "not sure" (0 / missing = unknown)
  var CLOSE = 0.12;          // two hearings closer than this are a tie
  var PROMPT_MAX = 700;      // characters of brand + item hint (the base hint is ~400): short on purpose

  // ---------------------------------------------------------------- words
  function norm(s) { var w = WI(); return w ? w.norm(s) : String(s == null ? '' : s).toLowerCase().replace(/[^a-z0-9 ]+/g, ' ').replace(/\s+/g, ' ').trim(); }
  function words(s) { var n = norm(s); return n ? n.split(' ') : []; }
  function stem(w) {
    if (w.length > 4 && /(ches|shes|xes|ses)$/.test(w)) return w.slice(0, -2);
    if (w.length > 4 && /ies$/.test(w)) return w.slice(0, -3) + 'y';
    if (w.length > 3 && /s$/.test(w) && !/ss$/.test(w)) return w.slice(0, -1);
    return w;
  }
  var SETS = null;
  function sets() {
    if (SETS) return SETS;
    var v = HV(), w = WI();
    var items = {}, common = {}, brandWords = {};
    (v.words || []).forEach(function (x) { items[x] = 1; items[stem(x)] = 1; });
    (v.common || []).forEach(function (x) { common[x] = 1; });
    // Dec 24 (voice set N10): + pairs/pack(s)/set(s) — "two pairs of socks" was turned into "two paper of socks"
    'a an the i me my you we some any for with of to in on and or that this it them please find get show search look looking want need would like buy can could just also um uh so okay ok hey pair pairs pack packs set sets one two three four five six seven eight nine ten eleven twelve size sized under over than more less dollars dollar bucks cheap cheaper near store stores mens womens men women kids boys girls'.split(' ').forEach(function (x) { common[x] = 1; });
    var brands = w ? w.MULTI_BRANDS.concat(w.SINGLE_BRANDS) : [];
    brands.forEach(function (b) { b.split(' ').forEach(function (x) { brandWords[x] = 1; }); });
    SETS = { items: items, common: common, brandWords: brandWords, brands: brands };
    return SETS;
  }
  function isItem(w) { var s = sets(); return !!(s.items[w] || s.items[stem(w)]); }
  function isKnown(w) { var s = sets(); return /^\d/.test(w) || !!(s.common[w] || s.brandWords[w] || isItem(w)); }

  // ---------------------------------------------------------------- item 4: hints
  // Brands first (the words a recognizer gets wrong most), multi-word brands
  // before single ones, then one plain word per item kind. Deterministic.
  var HINT_MULTI = 24, HINT_SINGLE = 24;
  function hintWords(max) {
    var w = WI(), v = HV(), out = [], seen = {};
    var add = function (x) { var k = String(x || '').toLowerCase(); if (k && !seen[k]) { seen[k] = 1; out.push(x); } };
    var cap = function (b) { return b.split(' ').map(function (p) { return /^(?:dr|mr)$/.test(p) ? p.charAt(0).toUpperCase() + p.slice(1) : (p.length <= 3 && !/[aeiouy]/.test(p)) ? p.toUpperCase() : p.charAt(0).toUpperCase() + p.slice(1); }).join(' '); };
    if (w) {
      // the first multi-word brands (said as two words, heard as pieces most), then single brands, then item words
      w.MULTI_BRANDS.filter(function (b) { return !/^(?:the |coach outlet|mark jacobs|black decker|ll bean|l l bean|doc martens|polo ralph)/.test(b); }).slice(0, HINT_MULTI).forEach(function (b) { add(cap(b)); });
      w.SINGLE_BRANDS.slice(0, HINT_SINGLE).forEach(function (b) { add(cap(b)); });
    }
    (v.hintItems || []).forEach(add);
    return max ? out.slice(0, max) : out;
  }
  function promptHint(maxChars) {
    var lead = 'Brands and items they may name: ';
    var limit = (maxChars || PROMPT_MAX) - lead.length - 1, list = hintWords(), out = [], len = 0;   // the whole hint, words + lead, stays under the cap
    for (var i = 0; i < list.length; i++) {
      if (len + list[i].length + 2 > limit) break;
      out.push(list[i]); len += list[i].length + 2;
    }
    return out.length ? lead + out.join(', ') + '.' : '';
  }

  // ---------------------------------------------------------------- item 5: sound-alike
  // A consonant skeleton: how a word sounds, spelling dropped. "sketchers" and
  // "skechers" -> "skxr"; "addidas" and "adidas" -> "Ad"; "sox" and "socks" -> "sk".
  function skeleton(w) {
    var s = String(w || '').toLowerCase().replace(/[^a-z]/g, '');
    if (!s) return '';
    s = s.replace(/^kn/, 'n').replace(/^wr/, 'r').replace(/^wh/, 'w').replace(/^ps/, 's').replace(/^x/, 's');
    s = s.replace(/tch/g, 'X').replace(/sch/g, 'sk').replace(/ch/g, 'X').replace(/sh/g, 'X').replace(/ph/g, 'f')
      .replace(/ck/g, 'k').replace(/gh/g, '').replace(/dg/g, 'j').replace(/c(?=[eiy])/g, 's').replace(/c/g, 'k')
      .replace(/q/g, 'k').replace(/x/g, 'ks').replace(/z/g, 's');
    var first = s.charAt(0), rest = s.slice(1);
    var head = /[aeiouy]/.test(first) ? 'A' : first;
    rest = rest.replace(/[aeiouywh]/g, '');
    var out = head + rest, col = '';
    for (var i = 0; i < out.length; i++) if (i === 0 || out.charAt(i) !== out.charAt(i - 1)) col += out.charAt(i);
    if (col.length > 2 && col.charAt(col.length - 1) === 's') col = col.slice(0, -1);
    return col;
  }
  function editDistance(a, b) {
    a = String(a || ''); b = String(b || '');
    if (a === b) return 0;
    var d = [], i, j;
    for (i = 0; i <= a.length; i++) d.push([i]);
    for (j = 0; j <= b.length; j++) d[0][j] = j;
    for (i = 1; i <= a.length; i++) for (j = 1; j <= b.length; j++) {
      var c = a.charAt(i - 1) === b.charAt(j - 1) ? 0 : 1;
      d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + c);
      if (i > 1 && j > 1 && a.charAt(i - 1) === b.charAt(j - 2) && a.charAt(i - 2) === b.charAt(j - 1)) d[i][j] = Math.min(d[i][j], d[i - 2][j - 2] + 1);
    }
    return d[a.length][b.length];
  }
  // The ONE brand a heard span sounds like, or ''.
  function brandFor(spanWords) {
    var s = sets(), joined = spanWords.join(''), sk = skeleton(joined);
    if (joined.length < 4) return '';
    var found = '';
    for (var i = 0; i < s.brands.length; i++) {
      var b = s.brands[i], bj = b.replace(/ /g, '');
      if (b.split(' ').length !== spanWords.length && !(spanWords.length === 1 && b.indexOf(' ') < 0)) continue;
      if (bj.charAt(0) !== joined.charAt(0)) continue;
      var bsk = skeleton(bj), ok;
      if (bsk.length >= 3) ok = bsk === sk && editDistance(joined, bj) <= Math.max(2, Math.ceil(bj.length * 0.4));
      else ok = editDistance(joined, bj) <= 1;
      if (!ok) continue;
      if (found && found !== b) return '';   // two brands sound alike: not sure, change nothing
      found = b;
    }
    return found;
  }
  // The ONE catalog item word an unknown word sounds like, or ''.
  var ITEM_BY_SK = null;
  function itemFor(w) {
    if (w.length < 3 || isKnown(w)) return '';
    if (!ITEM_BY_SK) { ITEM_BY_SK = {}; (HV().words || []).forEach(function (x) { var k = skeleton(x); if (k.length >= 2) (ITEM_BY_SK[k] = ITEM_BY_SK[k] || []).push(x); }); }
    var cands = ITEM_BY_SK[skeleton(w)] || [];
    var best = '', bestStem = '', lim = w.length <= 4 ? 1 : 2;
    for (var i = 0; i < cands.length; i++) {
      var c = cands[i];
      if (c.charAt(0) !== w.charAt(0)) continue;
      // same sound AND the same first two letters ("sox" / "socks", "shooz" / "shoes"); a brand we do not list
      // ("dell" is not "doll") or a name ("david" is not "dvd") never becomes an item word
      if (c.slice(0, 2) !== w.slice(0, 2) || editDistance(w, c) > lim + 1) continue;
      var st = stem(c);
      if (best && bestStem !== st) return '';   // two different items sound alike: change nothing
      if (!best || (/s$/.test(w) === /s$/.test(c) && /s$/.test(w) !== /s$/.test(best))) best = c;
      bestStem = st;
    }
    return best;
  }
  // The heard text with sound-alike brands and item words put right.
  // -> { text, changes: [{ from, to, kind }] }   (text unchanged when nothing matched)
  function soundFix(text) {
    var w = words(text), out = [], changes = [], i = 0;
    var s = sets();
    while (i < w.length) {
      var done = false;
      for (var n = Math.min(3, w.length - i); n >= 1 && !done; n--) {
        var span = w.slice(i, i + n);
        var spanStr = span.join(' ');
        if (s.brands.indexOf(spanStr) >= 0) { out.push(spanStr); i += n; done = true; break; }
        // a span of only words we know is never a mis-heard brand ("couch" is not "coach")
        if (span.every(function (x) { return isKnown(x); })) continue;
        if (span.some(function (x) { return /^\d/.test(x); })) continue;
        var b = brandFor(span);
        if (b) { out.push(b); changes.push({ from: spanStr, to: b, kind: 'brand' }); i += n; done = true; }
      }
      if (done) continue;
      var it = itemFor(w[i]);
      if (it) { out.push(it); changes.push({ from: w[i], to: it, kind: 'item' }); }
      else out.push(w[i]);
      i++;
    }
    return { text: changes.length ? out.join(' ') : String(text == null ? '' : text).trim(), changes: changes };
  }

  // ---------------------------------------------------------------- item 5: best hearing
  function contentOf(text) { var c = sets().common; return words(text).filter(function (x) { return !c[x] || isItem(x); }); }
  function score(alt, i) {
    var raw = String(alt.text || '').trim();
    var fx = soundFix(raw);
    var content = contentOf(fx.text);
    var known = content.filter(isKnown).length;
    var ratio = content.length ? known / content.length : 0;
    var w = WI();
    var brand = w ? w.brandIn(fx.text) : '';
    var hasItem = words(fx.text).some(isItem) || !!brand;
    var frag = w ? w.isFragment(raw) : false;
    var conf = typeof alt.confidence === 'number' && alt.confidence > 0 ? alt.confidence : null;
    var sc = ratio + (hasItem ? 0.3 : 0) - (frag ? 0.6 : 0) + (conf != null ? 0.3 * conf : 0.15) + (i === 0 ? 0.05 : 0) - 0.02 * i;
    return { text: fx.text, raw: raw, index: i, score: Math.round(sc * 1000) / 1000, ratio: Math.round(ratio * 1000) / 1000, hasItem: hasItem, brand: brand, fragment: frag, confidence: conf, changes: fx.changes };
  }
  function keyOf(text) { return contentOf(text).map(stem).sort().join(' '); }
  // alts: [{ text, confidence }] in the recognizer's order (best first).
  // -> { text, raw, index, score, ratio, hasItem, brand, fragment, confidence, changes, runnerUp }
  function pick(alts) {
    var list = (alts || []).filter(function (a) { return a && String(a.text || '').trim(); }).slice(0, 5);
    if (!list.length) return null;
    var scored = list.map(score);
    var best = scored[0];
    for (var i = 1; i < scored.length; i++) if (scored[i].score > best.score) best = scored[i];
    var bk = keyOf(best.text), runner = null;
    for (var j = 0; j < scored.length; j++) {
      if (scored[j] === best || keyOf(scored[j].text) === bk) continue;
      if (!runner || scored[j].score > runner.score) runner = scored[j];
    }
    var out = {};
    for (var k in best) out[k] = best[k];
    out.runnerUp = runner ? { text: runner.text, score: runner.score, hasItem: runner.hasItem, ratio: runner.ratio } : null;
    return out;
  }

  // ---------------------------------------------------------------- item 6: ask when unsure
  function say(text) { var w = WI(); var t = w ? w.stripLead(text) : norm(text); return t || norm(text); }
  function capFirst(s) { return s ? s.charAt(0).toUpperCase() + s.slice(1) : s; }
  // The words two hearings disagree on (item / brand / unknown words only).
  function differs(a, b) {
    var x = contentOf(a).map(stem), y = contentOf(b).map(stem);
    var onlyX = x.filter(function (w) { return y.indexOf(w) < 0; });
    var onlyY = y.filter(function (w) { return x.indexOf(w) < 0; });
    return onlyX.length > 0 && onlyY.length > 0;
  }
  // -> { ask: false } | { ask: true, kind: 'choose'|'readback', line, options }
  function unsure(p) {
    if (!p || !p.text) return { ask: false };
    var w = WI();
    if (w && w.isFragment(p.text)) return { ask: false };   // a piece waits for the rest (whole sentence), it is never asked about alone
    var r = p.runnerUp;
    if (r && r.hasItem && p.hasItem && p.score - r.score < CLOSE && differs(p.text, r.text)) {
      var a = say(p.text), b = say(r.text);
      return { ask: true, kind: 'choose', line: 'Did you say ' + a + ', or ' + b + '?', options: [p.text, r.text] };
    }
    if (p.confidence != null && p.confidence < CONF_LOW && p.ratio < 1) {
      return { ask: true, kind: 'readback', line: capFirst(say(p.text)) + ' \u2014 right?', options: [p.text] };
    }
    return { ask: false };
  }
  // His answer to that one question.
  // -> { pick: text } | { again: true } | null (a new request / a correction: the caller decides)
  function resolveAsk(answer, ask) {
    if (!ask || !ask.options || !ask.options.length) return null;
    var t = norm(answer), o = ask.options;
    if (!t) return null;
    if (/^(?:yes|yeah|yep|yup|right|correct|ok|okay|sure|thats right|that is right|yes please)$/.test(t)) return { pick: o[0] };
    if (/^(?:no|nope|nah|wrong|not right|neither|none)$/.test(t)) return { again: true };
    if (o.length > 1) {
      if (/^(?:the )?(?:second|other|last|latter|2nd|second one|other one|last one|number two)(?: one)?$/.test(t)) return { pick: o[1] };
      if (/^(?:the )?(?:first|former|1st|first one|number one)(?: one)?$/.test(t)) return { pick: o[0] };
      var aw = contentOf(t).map(stem);
      var only = function (x, y) { var ys = contentOf(y).map(stem); return contentOf(x).map(stem).filter(function (w) { return ys.indexOf(w) < 0; }); };
      var o1 = only(o[1], o[0]), o0 = only(o[0], o[1]);
      var hit1 = o1.some(function (w) { return aw.indexOf(w) >= 0; }), hit0 = o0.some(function (w) { return aw.indexOf(w) >= 0; });
      if (hit1 && !hit0) return { pick: o[1] };
      if (hit0 && !hit1) return { pick: o[0] };
    }
    return null;
  }

  // ---------------------------------------------------------------- Dec 24: numbers + sizes, ONE rule
  // "size ten" / "size 10" / "size tin" -> "size 10"; "ten and a half" / "10 and a half" -> "10.5";
  // "five hundred dollars" / "500 dollars" / "$500" -> "$500". Only in a size or money context
  // (after "size", before "dollars/bucks", or "N and a half"), so "five hundred thread count"
  // and "size for kids" are never touched. Same rule in Android rules/Hearing.kt (parity fixture).
  var NUM_ONES = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve',
    'thirteen', 'fourteen', 'fifteen', 'sixteen', 'seventeen', 'eighteen', 'nineteen'];
  var NUM_TENS = ['', '', 'twenty', 'thirty', 'forty', 'fifty', 'sixty', 'seventy', 'eighty', 'ninety'];
  var NUMW = {};
  NUM_ONES.forEach(function (w, i) { NUMW[w] = i; });
  NUM_TENS.forEach(function (w, i) { if (w) NUMW[w] = i * 10; });
  var SIZE_SOUND = { tin: 10, ate: 8 };   // only straight after "size": "size tin" is how "size ten" is often written
  function isNumWord(w) { return NUMW[w] != null || w === 'hundred' || w === 'thousand'; }
  // the longest run of number words starting at i -> { n, len } or null ("and" only inside a run, before a number word)
  function numRun(ws, i) {
    var total = 0, cur = 0, len = 0, any = false, j = i;
    while (j < ws.length) {
      var w = ws[j];
      if (w === 'and' && any && j + 1 < ws.length && isNumWord(ws[j + 1]) && ws[j + 1] !== 'hundred' && ws[j + 1] !== 'thousand' && ws[j - 1] === 'hundred') { j++; continue; }
      if (w === 'hundred') { if (!any) break; cur = (cur || 1) * 100; any = true; j++; len = j - i; continue; }
      if (w === 'thousand') { if (!any) break; total += (cur || 1) * 1000; cur = 0; j++; len = j - i; continue; }
      if (NUMW[w] == null) break;
      var v = NUMW[w];
      if (any && cur % 100 !== 0 && !(cur % 10 === 0 && cur % 100 >= 20 && v < 10)) break;   // "ten five" is two numbers, "twenty five" is one
      cur += v; any = true; j++; len = j - i;
    }
    return any ? { n: total + cur, len: len } : null;
  }
  function numbers(text) {
    var raw = String(text == null ? '' : text).trim();
    if (!raw) return { text: raw, changes: [] };
    var ws = raw.toLowerCase().replace(/[’‘]/g, "'").replace(/[^a-z0-9$.' ]+/g, ' ').replace(/\s+/g, ' ').trim().split(' ');
    var out = [], changes = [], i = 0;
    var half = function (k) { return ws[k] === 'and' && ws[k + 1] === 'a' && ws[k + 2] === 'half'; };
    while (i < ws.length) {
      var w = ws[i];
      // money: "<number words> dollars|bucks" / "<digits> dollars|bucks" -> "$N"
      var r = isNumWord(w) && NUMW[w] != null ? numRun(ws, i) : null;
      if (r && (ws[i + r.len] === 'dollars' || ws[i + r.len] === 'dollar' || ws[i + r.len] === 'bucks')) {
        var from = ws.slice(i, i + r.len + 1).join(' '); out.push('$' + r.n); changes.push({ from: from, to: '$' + r.n, kind: 'money' }); i += r.len + 1; continue;
      }
      var dm = /^\$?(\d{1,7}(?:\.\d{1,2})?)$/.exec(w);
      if (dm && (ws[i + 1] === 'dollars' || ws[i + 1] === 'dollar' || ws[i + 1] === 'bucks')) {
        out.push('$' + dm[1]); changes.push({ from: w + ' ' + ws[i + 1], to: '$' + dm[1], kind: 'money' }); i += 2; continue;
      }
      // size: "size <number words | tin | ate | digits> [and a half]"
      if (w === 'size' && i + 1 < ws.length) {
        var nx = ws[i + 1], val = null, used = 0;
        if (SIZE_SOUND[nx] != null) { val = SIZE_SOUND[nx]; used = 1; }
        else if (NUMW[nx] != null) { var rs = numRun(ws, i + 1); if (rs && rs.n <= 60) { val = rs.n; used = rs.len; } }
        else if (/^\d{1,2}(?:\.5)?$/.test(nx)) { val = nx; used = 1; }
        if (val != null) {
          var v2 = String(val), f2 = ws.slice(i, i + 1 + used).join(' ');
          if (half(i + 1 + used) && String(val).indexOf('.') < 0) { v2 = val + '.5'; f2 += ' and a half'; used += 3; }
          if ('size ' + v2 !== f2) changes.push({ from: f2, to: 'size ' + v2, kind: 'size' });
          out.push('size', v2); i += 1 + used; continue;
        }
      }
      // "<number> and a half" anywhere: "ten and a half" -> "10.5"
      if (r && r.n <= 60 && half(i + r.len)) { var t3 = r.n + '.5'; changes.push({ from: ws.slice(i, i + r.len + 3).join(' '), to: t3, kind: 'half' }); out.push(t3); i += r.len + 3; continue; }
      if (/^\d{1,2}$/.test(w) && half(i + 1)) { changes.push({ from: w + ' and a half', to: w + '.5', kind: 'half' }); out.push(w + '.5'); i += 4; continue; }
      out.push(w); i++;
    }
    return { text: changes.length ? out.join(' ') : raw, changes: changes };
  }

  // ---------------------------------------------------------------- Dec 24: his personal word list
  // list: [{ heard, meant }] — words HE corrected ("no, I said Sam Edelman") or told the app
  // ("when I say X I mean Y"), saved on his phone only, and only after his yes to memory
  // (profilememory.js). A whole heard phrase becomes what he meant; longest phrase first.
  function personalFix(text, list) {
    var raw = String(text == null ? '' : text).trim();
    var fixes = (list || []).map(function (x) { return { h: words(x && x.heard), m: String((x && x.meant) || '').trim() }; })
      .filter(function (x) { return x.h.length && x.m; })
      .sort(function (a, b) { return b.h.length - a.h.length; });
    if (!raw || !fixes.length) return { text: raw, changes: [] };
    var w = words(raw), out = [], changes = [], i = 0;
    while (i < w.length) {
      var hit = null;
      for (var k = 0; k < fixes.length && !hit; k++) {
        var f = fixes[k];
        if (i + f.h.length > w.length) continue;
        var ok = true;
        for (var j = 0; j < f.h.length; j++) if (w[i + j] !== f.h[j]) { ok = false; break; }
        if (ok && norm(f.m) !== f.h.join(' ')) hit = f;
      }
      if (hit) { out.push(norm(hit.m)); changes.push({ from: hit.h.join(' '), to: norm(hit.m), kind: 'personal' }); i += hit.h.length; }
      else { out.push(w[i]); i++; }
    }
    return { text: changes.length ? out.join(' ') : raw, changes: changes };
  }

  var api = {
    hintWords: hintWords, promptHint: promptHint, skeleton: skeleton, soundFix: soundFix, pick: pick,
    unsure: unsure, resolveAsk: resolveAsk, isKnown: isKnown, isItem: isItem,
    numbers: numbers, personalFix: personalFix, editDistance: editDistance,
    CONF_LOW: CONF_LOW, CLOSE: CLOSE, PROMPT_MAX: PROMPT_MAX,
  };
  root.BAIN_HEARING = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
