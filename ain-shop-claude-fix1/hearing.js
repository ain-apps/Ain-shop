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
   - spell / soundFix (item 5; Dec 24: ONE general rule for every brand and item,
     no per-brand table): a heard span of 1-4 words that sounds like a brand,
     split or joined ("sam edleman", "addidas", "sketchers", "lulu lemon",
     "calvinklein") becomes that brand; an unknown word that sounds like a
     catalog item word ("sox") becomes that word. Only spans with a word we do
     not know are ever changed, and only to ONE clear best match (a tie, or a
     runner-up less than one step behind, changes nothing). Names / short words, numbers and
     everyday words stay.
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
  // Dec 24 (general rule, Nati: "a general rule for across the board"): the brands we correct TO are the ONE
  // list (wholeitem.js) made canonical by a general rule, not a table: an entry that is a sound-alike of an
  // EARLIER entry (same first sound, close spelling, not just more/fewer words) is a written variant of that
  // brand ("sketchers" after "skechers", "mark jacobs" after "marc jacobs", "doc martens" after "dr martens").
  // A variant stays in the list (a typed variant still counts as a brand in wholeitem.js) but is never a
  // target and never makes a word "known", so it is corrected like any other mishearing. The same brand written
  // with or without spaces ("ll bean" / "l l bean", "kitchen aid" / "kitchenaid") is one brand, both right.
  function sets() {
    if (SETS) return SETS;
    var v = HV(), w = WI();
    var items = {}, common = {}, brandWords = {};
    (v.words || []).forEach(function (x) { items[x] = 1; items[stem(x)] = 1; });
    (v.common || []).forEach(function (x) { common[x] = 1; });
    // Dec 24 (voice set N10): + pairs/pack(s)/set(s) — "two pairs of socks" was turned into "two paper of socks"
    'a an the i me my you we some any for with of to in on and or that this it them please find get show search look looking want need would like buy can could just also um uh so okay ok hey pair pairs pack packs set sets one two three four five six seven eight nine ten eleven twelve size sized under over than more less dollars dollar bucks cheap cheaper near store stores mens womens men women kids boys girls'.split(' ').forEach(function (x) { common[x] = 1; });
    var listed = w ? w.MULTI_BRANDS.concat(w.SINGLE_BRANDS) : [];
    var brands = [], variants = [], byJoined = {}, targets = [];
    listed.forEach(function (b) {
      var bj = b.replace(/ /g, '');
      if (byJoined[bj]) { brands.push(b); return; }                         // same brand, other spacing: right too
      var bv = { words: b.split(' '), joined: bj, sp: spells(bj) }; bv.first = firstSound(bv.sp[0]);
      for (var k = 0; k < targets.length; k++) if (variantOf(bv, targets[k])) { variants.push(b); return; }
      byJoined[bj] = 1; brands.push(b); targets.push(target(b));
    });
    brands.forEach(function (b) { b.split(' ').forEach(function (x) { brandWords[x] = 1; }); });
    SETS = { items: items, common: common, brandWords: brandWords, brands: brands, variants: variants, targets: targets, itemT: null };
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
      // Dec 24: a written variant of a brand (sets().variants, found by the general rule) is never a hint — it would
      // pull the listener toward the wrong spelling
      var AL = {}; sets().variants.forEach(function (b) { AL[b] = 1; });
      w.MULTI_BRANDS.filter(function (b) { return !AL[b] && !/^(?:the |coach outlet|mark jacobs|black decker|ll bean|l l bean|doc martens|polo ralph)/.test(b); }).slice(0, HINT_MULTI).forEach(function (b) { add(cap(b)); });
      w.SINGLE_BRANDS.filter(function (b) { return !AL[b]; }).slice(0, HINT_SINGLE).forEach(function (b) { add(cap(b)); });
    }
    (v.hintItems || []).forEach(add);
    return max ? out.slice(0, max) : out;
  }
  // Dec 24: the phone listener's hint list = HIS own words first (memory on only: the words he corrected and
  // brands he likes, profilememory.js hintWords, at most 20), then the ONE list — capped, because a long list
  // makes recognition worse. Same in Android Hearing.listenHints (parity fixture).
  var PERSONAL_MAX = 20;
  function listenHints(personal, max) {
    var out = [], seen = {};
    var add = function (x) { var v = String(x == null ? '' : x).replace(/\s+/g, ' ').trim(), k = v.toLowerCase(); if (v && v.length <= 40 && !seen[k]) { seen[k] = 1; out.push(v); } };
    (personal || []).slice(-PERSONAL_MAX).forEach(add);
    hintWords().forEach(add);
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
  // (Kept: hints and the parity fixtures use it. The Dec 24 general rule below matches on spell().)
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

  // Dec 24 — ONE general rule for brands AND item words (no per-brand table; wholeitem.js BRAND_ALIAS is only
  // test examples now and is never read here):
  //   spell(): the word as it sounds — the spellings English uses for the same sound made one
  //     (ph=f, ck/c/q=k, soft c=s, x=ks, z=s, tch=ch, silent kn/wr/wh/ps at the start, silent gh, final ie/ey=y).
  //     Vowels and real letters stay, so "dave" is not "dove" and "clerk" is not "clarks".
  //   first sound must be the same (c/k/q, ph/f, soft c/s, kn/n, wr/r, soft g/j, any vowel = any vowel).
  //   allowed difference (edit distance on spell(), a swap of two letters = 1) grows with length:
  //     <= 4 letters: none (a short word or a name is only re-spelt, never changed: "levi" stays, "sox" -> socks)
  //     5-7: 1   8-11: 2   12+: 3
  //   a heard span of 1-3 words is compared JOINED with each brand JOINED, so splits and joins cost nothing
  //     ("lulu lemon" -> lululemon, "birken stock" -> birkenstock, "calvinklein" -> calvin klein);
  //     dr/mr/st also match doctor/mister/saint.
  //   only the ONE best match, and only when the next best (not the same brand with more/fewer words) is worse.
  //   guards: a span of only words we know is never changed ("couch" is not "coach"); a span that starts or
  //     ends with a small word that is not part of the brand is not a brand span; numbers are never touched;
  //     a brand said right is never changed; a word that is a brand / item plus or minus a final s stays
  //     (a short or ordinary word: "doves", "crock", "smoothies") unless long and the brand is not a word.
  var ABBR = { dr: ['doctor', 'doc'], mr: ['mister'], st: ['saint'] };
  function spell(w) {
    var s = String(w || '').toLowerCase().replace(/[^a-z]/g, '');
    if (!s) return '';
    s = s.replace(/^kn/, 'n').replace(/^wr/, 'r').replace(/^wh/, 'w').replace(/^ps/, 's').replace(/^x/, 'z').replace(/^g(?=[eiy])/, 'j');
    s = s.replace(/tch/g, 'ch').replace(/ph/g, 'f').replace(/ck/g, 'k').replace(/qu/g, 'kw').replace(/q/g, 'k')
      .replace(/c(?=[eiy])/g, 's').replace(/c(?!h)/g, 'k').replace(/x/g, 'ks').replace(/z/g, 's').replace(/gh(?=t|$)/g, '')
      .replace(/th/g, '0');                                    // "th" is its own sound ("thank" is not "tank")
    return s.replace(/(?:ie|ey)$/, 'y').replace(/ies$/, 'ys');
  }
  // the spellings of a word: as spelt, and with "ch" said "k" (chorus, chrome, christian)
  function spells(w) { var a = spell(w); return a.indexOf('ch') >= 0 ? [a, a.replace(/ch/g, 'k')] : [a];
  }
  function firstSound(sp) { var c = sp.charAt(0); return /[aeiou]/.test(c) ? 'A' : c; }
  var MARGIN = 1;              // the best match must beat the next best (another brand / item) by a whole step
  function allowed(len) { return len <= 4 ? 0 : len <= 7 ? 1 : len <= 11 ? 2 : 3; }
  function plusS(a, b) { return a + 's' === b || b + 's' === a || a + 'es' === b || b + 'es' === a; }
  function plusSSpelt(a, b) { return plusS(a, b) || plusS(spell(a), spell(b)); }
  function target(b) {
    var ws = b.split(' '), j = ws.join(''), forms = spells(j);
    ws.forEach(function (x, k) { (ABBR[x] || []).forEach(function (full) { forms = forms.concat(spells(ws.slice(0, k).concat([full], ws.slice(k + 1)).join(''))); }); });
    return { b: b, words: ws, joined: j, forms: forms, len: forms[0].length, first: firstSound(forms[0]) };
  }
  function family(a, b) {      // the same brand with more or fewer words ("north face" / "the north face")
    var inA = function (x) { return a.indexOf(x) >= 0; }, inB = function (x) { return b.indexOf(x) >= 0; };
    return b.every(inA) || a.every(inB);
  }
  function variantOf(bv, t) {   // a later list entry that is only another spelling of an earlier brand
    if (bv.first !== t.first) return false;                                  // cheap checks first
    var lim = allowed(Math.min(bv.joined.length, t.joined.length));
    if (Math.abs(bv.joined.length - t.joined.length) > 2 * lim + 2 || family(bv.words, t.words)) return false;
    return closest(bv.sp, t.forms) <= lim;
  }
  // Sound distance on spell(): swap two letters = 1; change a vowel to a vowel, or a consonant to one that sounds
  // close (b/p, d/t, g/k/j, f/v, m/n, s/z) = 1, any other change = 2 ("trail" is not "train"); add / drop a vowel,
  // h, w, y, a doubled letter or a final s = 1, any other consonant = 1.5 ("speed" is not "seed", "brook" not "book").
  // Test 137 round 2: ACCENT sound families (measured on 2,850 made-up heard->meant text pairs, see ain-shop-shared/learning/README.md:
  // put right 760 -> 1450, wrong 44 -> 23, real-word false positives unchanged): v/w ("wacuum" = vacuum),
  // "th" said d/t/s/z/f ("0" is spell()'s th: "toothbrus" / "toofbrush"), r/l ("brender" = blender).
  // A letter may sit in more than one family, so every family is checked (same as Hearing.kt).
  var NEAR = ['aeiouy', 'bp', 'dt', 'gkj', 'fv', 'mn', 'sz', 'vw', 'rl', '0d', '0t', '0s', '0z', '0f'];
  function subCost(x, y) { if (x === y) return 0; for (var g = 0; g < NEAR.length; g++) if (NEAR[g].indexOf(x) >= 0 && NEAR[g].indexOf(y) >= 0) return 1; return 2; }
  function indelCost(s, k) {    // add or drop the letter s[k]
    var c = s.charAt(k);
    if ('aeiouyhw'.indexOf(c) >= 0 || s.charAt(k - 1) === c || s.charAt(k + 1) === c || (c === 's' && k === s.length - 1)) return 1;
    return 1.5;
  }
  function soundDistance(a, b) {
    if (a === b) return 0;
    var W = b.length + 1, d = new Array((a.length + 1) * W), i, j, ca = [], cb = [];   // one flat table: d[i * W + j]
    for (i = 0; i < a.length; i++) ca.push(indelCost(a, i));
    for (j = 0; j < b.length; j++) cb.push(indelCost(b, j));
    d[0] = 0;
    for (i = 1; i <= a.length; i++) d[i * W] = d[(i - 1) * W] + ca[i - 1];
    for (j = 1; j <= b.length; j++) d[j] = d[j - 1] + cb[j - 1];
    for (i = 1; i <= a.length; i++) for (j = 1; j <= b.length; j++) {
      var v = Math.min(d[(i - 1) * W + j] + ca[i - 1], d[i * W + j - 1] + cb[j - 1], d[(i - 1) * W + j - 1] + subCost(a.charAt(i - 1), b.charAt(j - 1)));
      if (i > 1 && j > 1 && a.charAt(i - 1) === b.charAt(j - 2) && a.charAt(i - 2) === b.charAt(j - 1)) v = Math.min(v, d[(i - 2) * W + j - 2] + 1);
      d[i * W + j] = v;
    }
    return d[a.length * W + b.length];
  }
  function closest(hs, forms) { var d = 99; for (var h = 0; h < hs.length; h++) for (var k = 0; k < forms.length; k++) d = Math.min(d, soundDistance(hs[h], forms[k])); return d; }
  // The ONE brand a heard span sounds like, or ''.
  function brandFor(spanWords) {
    var s = sets(), hj = spanWords.join(''), hs = spells(hj);
    if (hj.length < 4) return '';
    var fs = firstSound(hs[0]), cands = [];
    for (var i = 0; i < s.targets.length; i++) {
      var t = s.targets[i];
      if (t.first !== fs) continue;
      var lim = allowed(hj.length);
      if (Math.abs(hs[0].length - t.len) > lim + 1 && t.forms.length === 1) continue;
      var d = closest(hs, t.forms);
      if (d > lim) continue;
      if (plusSSpelt(hj, t.joined) && (hj.length < 7 || isItem(t.joined) || s.common[t.joined])) continue;
      cands.push({ t: t, d: d });
    }
    if (!cands.length) return '';
    cands.sort(function (a, b) { return a.d - b.d; });
    var best = cands[0];
    for (var k = 1; k < cands.length; k++) {
      if (family(best.t.words, cands[k].t.words)) continue;
      if (cands[k].d < best.d + MARGIN) return '';     // two brands sound alike: not sure, change nothing
      break;
    }
    return best.t.b;
  }
  // The ONE catalog item word an unknown word sounds like, or ''. Same rule, one word at a time.
  function itemFor(w) {
    if (w.length < 3 || isKnown(w)) return '';
    var s = sets();
    if (!s.itemT) { s.itemT = {}; (HV().words || []).forEach(function (x) { var sp = spell(x); if (sp.length >= 2) (s.itemT[firstSound(sp)] = s.itemT[firstSound(sp)] || []).push({ w: x, sp: sp, st: stem(x) }); }); }
    // item words are everyday words with everyday neighbours ("witch" is not "watch"): one step stricter than brands
    var hs = spell(w), lim = allowed(w.length - 1), list = s.itemT[firstSound(hs)] || [], cands = [];
    for (var t = 0; t < s.targets.length; t++) if (plusS(w, s.targets[t].joined) || plusS(hs, s.targets[t].forms[0])) return '';   // a brand said with / without s: leave it
    for (var i = 0; i < list.length; i++) {
      var c = list[i];
      if (Math.abs(hs.length - c.sp.length) > lim) continue;
      if (plusSSpelt(w, c.w) || w === c.w.replace(/y$/, 'ies')) return '';   // a plural / singular we do not list: leave it
      var d = soundDistance(hs, c.sp);
      if (d <= lim) cands.push({ c: c, d: d, s: /s$/.test(w) === /s$/.test(c.w) ? 0 : 1 });
    }
    if (!cands.length) return '';
    cands.sort(function (a, b) { return a.d - b.d || a.s - b.s; });
    var best = cands[0];
    for (var k = 1; k < cands.length; k++) {
      if (cands[k].c.st === best.c.st) continue;
      if (cands[k].d < best.d + MARGIN) return '';     // two different items sound alike: change nothing
      break;
    }
    return best.c.w;
  }
  // The heard text with sound-alike brands and item words put right.
  // -> { text, changes: [{ from, to, kind }] }   (text unchanged when nothing matched)
  var MAX_SPAN = 4;            // the longest brand in the list has 4 words ("bath and body works")
  function soundFix(text) {
    var w = words(text), out = [], changes = [], i = 0;
    var s = sets();
    var edge = function (x) { return !!s.common[x] && !s.brandWords[x]; };
    while (i < w.length) {
      var done = false;
      for (var n = Math.min(MAX_SPAN, w.length - i); n >= 1 && !done; n--) {
        var span = w.slice(i, i + n);
        var spanStr = span.join(' ');
        if (s.brands.indexOf(spanStr) >= 0) { out.push(spanStr); i += n; done = true; break; }
        // a span of only words we know is never a mis-heard brand ("couch" is not "coach")
        if (span.every(function (x) { return isKnown(x); })) continue;
        if (span.some(function (x) { return /^\d/.test(x); })) continue;
        if (n > 1 && (edge(span[0]) || edge(span[n - 1]))) continue;
        // an item word heard in two pieces: an exact join only, both pieces 3+ letters, one not a word we know ("t shirt" stays)
        if (n === 2 && span[0].length >= 3 && span[1].length >= 3 && s.items[span.join('')]) { out.push(span.join('')); changes.push({ from: spanStr, to: span.join(''), kind: 'item' }); i += n; done = true; break; }
        var b = brandFor(span);
        // every heard word must be part of the brand: a span that still matches without its first or last word
        // has swallowed a real word ("samsung tv" is not the brand "samsung")
        if (b && n > 1) {
          var bw = b.split(' '), extra = function (x) { return isKnown(x) && bw.indexOf(x) < 0; };
          var rest1 = span.slice(1), rest0 = span.slice(0, -1);
          if ((extra(span[0]) && (brandFor(rest1) === b || s.brands.indexOf(rest1.join(' ')) >= 0)) ||
              (extra(span[n - 1]) && (brandFor(rest0) === b || s.brands.indexOf(rest0.join(' ')) >= 0))) b = '';
        }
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

  // ---------------------------------------------------------------- test 139 (R4): a named word heard a little wrong
  // A brand / character / model word the person said (mustmatch.js named words) that NO listing says
  // as heard — "snoopie" when the listings say Snoopy, "bluee" for Bluey — is matched against the words
  // the listings DO say, with the SAME sound rule as soundFix (spell(), soundDistance(), the same first
  // sound, the same length allowance, the same MARGIN). No list of names anywhere.
  // words = the candidate words from the listings (the caller passes only words that are not ordinary
  // shopping vocabulary, so an everyday word is never snapped to a name).
  // -> { word, d } for the ONE closest word (d = 0: the same sound, only spelt another way), or null:
  //    nothing close enough, or two different words almost as close (never a guess).
  // Names only (never soundFix): a doubled letter is one sound ("kity" = Kitty), "oo" = "u" ("blooey"),
  // and a name's final ee / ea / ie / ey / y is one sound ("bluee" = Bluey, "barbee" = Barbie).
  function nameForms(w) { return spells(w).map(function (x) { return x.replace(/oo/g, 'u').replace(/(?:ee|ea|ie|ey|i|y)$/, 'y').replace(/(.)\1+/g, '$1'); }); }
  function nameSoundMatch(heard, list) {
    var h = String(heard || '').toLowerCase().replace(/[^a-z]/g, '');
    if (h.length < 4) return null;
    var hs = nameForms(h), fs = firstSound(hs[0]), lim = allowed(h.length), seen = {}, cands = [];
    for (var i = 0; i < (list || []).length; i++) {
      var w = String(list[i] || '').toLowerCase().replace(/[^a-z]/g, '');
      if (w.length < 4 || seen[w]) continue;
      seen[w] = 1;
      var ws = nameForms(w);
      if (firstSound(ws[0]) !== fs) continue;
      if (Math.abs(ws[0].length - hs[0].length) > lim + 1) continue;
      var d = closest(hs, ws);
      if (d <= lim) cands.push({ w: w, d: d });
    }
    if (!cands.length) return null;
    cands.sort(function (a, b) { return a.d - b.d || (a.w < b.w ? -1 : a.w > b.w ? 1 : 0); });
    var best = cands[0];
    for (var k = 1; k < cands.length; k++) {
      if (stem(cands[k].w) === stem(best.w) || plusS(cands[k].w, best.w)) continue;   // the same word, singular / plural
      if (cands[k].d < best.d + MARGIN) return null;     // two different names sound alike: not sure, no guess
      break;
    }
    return { word: best.w, d: best.d };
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
    // test 136 (option 5A): never "X — right?" on ONE word (video 3: "Ja — right?") — a lone word is asked about / searched instead
    if (p.confidence != null && p.confidence < CONF_LOW && p.ratio < 1 && contentOf(p.text).length > 1) {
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
    hintWords: hintWords, listenHints: listenHints, promptHint: promptHint, skeleton: skeleton, soundFix: soundFix, pick: pick,
    unsure: unsure, resolveAsk: resolveAsk, isKnown: isKnown, isItem: isItem, spell: spell, brandVariants: function () { return sets().variants.slice(); },
    numbers: numbers, personalFix: personalFix, editDistance: editDistance, nameSoundMatch: nameSoundMatch,
    CONF_LOW: CONF_LOW, CLOSE: CLOSE, PROMPT_MAX: PROMPT_MAX,
  };
  root.BAIN_HEARING = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
