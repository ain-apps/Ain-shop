/* AIN Shop — whole-sentence item rules (phase 2, Dec 22, 2026).
   Nati's test (Dec 22 evening): "Sam Edelman shoes size 10" was searched as
   fragments — "sam" x2, "edelman", "edelman set", "sam edelman size 10" — because
   a pause inside the sentence made each piece its own turn, and a which-kind
   answer dropped the brand and size. General rules, never one brand:
   - isFragment: an unfinished sentence (ends on "and / with / size / the…", or
     ends on the first word(s) of a multi-word brand: "sam", "find me steve",
     "calvin") — the phone waits for the rest instead of searching the piece.
   - merge: the held piece + the next words = one sentence, no doubled words.
   - wholeQuery: a search query that is only PART of what he just said (the model
     or a repeat-back searched "sam" or "sam edelman size 10" after he said "Sam
     Edelman shoes size 10") is replaced by the whole sentence.
   - keepParts: a which-kind answer keeps the brand, the size and men's/women's
     from his own words ("dress shoes" -> "sam edelman dress shoes size 10").
   - brandIn / sizeOf: multi-word brands are kept together; the size is a soft
     preference (the server ranks it first, never requires it).
   Used by turntalk.js (cheaper voice), ai.js (Better live voice) and app.js
   (typed / clarify); Android runs the same rules (rules/WholeItem.kt), checked
   against fixtures that ain-shop-shared/tools/make-parity-fixtures.mjs makes by
   running THIS file. Pure: no DOM, no timers, no network. */
(function (root) {
  'use strict';

  var HOLD_MS = 2500;      // wait this long for the rest of an unfinished sentence
  var JOIN_MS = 9000;      // turns closer than this can be one sentence
  var MAX_TURNS = 3;

  // Multi-word brands: kept together, and their first word(s) said alone are an
  // unfinished sentence. Lower case, apostrophes and dots removed.
  var MULTI_BRANDS = [
    'sam edelman', 'steve madden', 'new balance', 'calvin klein', 'michael kors', 'ralph lauren', 'polo ralph lauren',
    'tommy hilfiger', 'the north face', 'north face', 'under armour', 'kate spade', 'tory burch', 'vince camuto',
    'cole haan', 'kenneth cole', 'dr martens', 'doc martens', 'stuart weitzman', 'marc fisher', 'franco sarto',
    'dolce vita', 'free people', 'true religion', 'american eagle', 'old navy', 'banana republic', 'j crew',
    'ann taylor', 'anne klein', 'nine west', 'hush puppies', 'jessica simpson', 'betsey johnson', 'lucky brand',
    'perry ellis', 'hugo boss', 'giorgio armani', 'emporio armani', 'ray ban', 'tommy bahama', 'stride rite',
    'see kai run', 'dr scholls', 'jimmy choo', 'christian louboutin', 'salvatore ferragamo', 'ted baker',
    'kurt geiger', 'tom ford', 'yves saint laurent', 'saint laurent', 'estee lauder', 'la roche posay',
    'bath and body works', 'victorias secret', 'urban decay', 'too faced', 'fenty beauty', 'burts bees',
    'black and decker', 'black decker', 'kitchen aid', 'instant pot', 'le creuset', 'all clad', 'mr coffee',
    'hamilton beach', 'dirt devil', 'fisher price', 'melissa and doug', 'hot wheels', 'baby einstein',
    'dr browns', 'johnson and johnson', 'hoka one one', 'on running', 'brooks running', 'sperry top sider',
    'rocket dog', 'blowfish malibu', 'birkenstock arizona', 'ugg australia', 'la canadienne', 'mac cosmetics',
    'beats by dre', 'bose quietcomfort', 'apple watch', 'samsung galaxy', 'google pixel', 'lands end', 'eddie bauer',
    'l l bean', 'll bean', 'columbia sportswear', 'vera bradley', 'coach outlet', 'marc jacobs', 'mark jacobs',
    'cuisinart griddler', 'shark navigator', 'royal canin', 'blue buffalo', 'purina pro plan'
  ];
  var SINGLE_BRANDS = ('nike adidas puma reebok asics skechers vans converse crocs toms sorel ugg clarks merrell keen timberland ' +
    'birkenstock hoka brooks saucony mizuno fila columbia patagonia lululemon gap zara uniqlo levis wrangler carhartt ' +
    'sony samsung apple bose jbl lg dyson shark ninja cuisinart keurig kitchenaid lego hasbro mattel pampers huggies ' +
    'loreal neutrogena cerave olay dove nivea clinique revlon maybelline oakley fossil timex casio seiko pandora ' +
    'naturalizer aerosoles rockport ecco sketchers dansko alegria vionic aldo guess').split(' ');

  // Dec 24: EXAMPLES only — misheard forms of a brand and the brand meant (same table in Android WholeItem.kt).
  // The fix itself is ONE general rule in hearing.js / Hearing.kt that never reads this table; the tests use it
  // as known answers (tests/test-noise-brand.mjs A14 checks all of them are fixed with the table switched off).
  // Title spellings ("black decker" = BLACK+DECKER, "l l bean" = L.L.Bean, "kitchen aid") are NOT mishearings.
  var BRAND_ALIAS = {
    'sketchers': 'skechers', 'sketcher': 'skechers', 'skecher': 'skechers',
    'doc martens': 'dr martens', 'doc marten': 'dr martens', 'doctor martens': 'dr martens',
    'mark jacobs': 'marc jacobs', 'lulu lemon': 'lululemon', 'birken stock': 'birkenstock',
    'new balanced': 'new balance', 'under armor': 'under armour', 'kate spayed': 'kate spade',
    'tommy hilfigger': 'tommy hilfiger', 'calvin kline': 'calvin klein', 'michael chorus': 'michael kors'
  };

  var BRAND_PREFIX = {};    // "sam" -> true, "the north" -> true
  MULTI_BRANDS.forEach(function (b) {
    var w = b.split(' ');
    for (var k = 1; k < w.length; k++) BRAND_PREFIX[w.slice(0, k).join(' ')] = true;
  });
  // A prefix that is also a whole word people say alone for a real request is
  // still held only briefly (it is merged if more words come, else searched).

  var DANGLE = {};
  'and with for in of or the a an some size sized like to from by my your his her their than plus also'.split(' ').forEach(function (w) { DANGLE[w] = 1; });
  // Never fragments: short answers and commands.
  var COMMANDS = /^(?:yes|yeah|yep|yup|no|nope|ok|okay|sure|stop|wait|next|more|back|again|repeat|cancel|thanks|thank you|hi|hello|hey|help|buy it|buy|open it|that one|this one|number \w+|(?:the )?(?:first|second|third|fourth|fifth|last)(?: one)?|one|two|three|four|five|\d+|any|all|never mind|nevermind|skip|goodbye|bye)$/;

  var LEAD = /^(?:(?:um+|uh+|so|okay|ok|hey|please|and|also|well|oh)\s+)*(?:(?:i(?: am|'m| m)?\s+(?:want(?:\s+to\s+buy)?|need|would like|wanna|looking for|am looking for|searching for|after)|i'd like|id like|i'm looking for|im looking for|can you (?:find|get|show)(?: me)?|could you (?:find|get|show)(?: me)?|find(?: me)?|get(?: me)?|show(?: me)?|search(?: for)?|look(?:ing)? for|buy(?: me)?|do you have|i want|i need)\s+)?(?:(?:some|a|an|the|a pair of|pair of)\s+)?/;
  var TAIL = /\s+(?:please|for me|thanks|thank you|now|right now|today)$/;

  function norm(s) {
    return String(s == null ? '' : s).toLowerCase()
      .replace(/[\u2019\u2018`]/g, "'")
      .replace(/(\w)'s\b/g, '$1s')
      .replace(/(\d)\.(\d)/g, '$1_$2')
      .replace(/[^\p{L}\p{N}_'\s-]+/gu, ' ')
      .replace(/'/g, '').replace(/-/g, ' ')
      .replace(/_/g, '.')
      .replace(/\s+/g, ' ').trim();
  }
  function words(s) { var n = norm(s); return n ? n.split(' ') : []; }
  function stripLead(s) {
    var t = norm(s), prev;
    do { prev = t; t = (t + ' ').replace(LEAD, '').trim().replace(TAIL, '').trim(); } while (t !== prev && t);
    return t;
  }

  // Test 137 (Nati's Dec 27 video 4: "or the kitchen" was held as the start of "Kitchen Aid", then
  // joined to his repeat as "or the kitchen shelf in the kitchen"): a brand's first word said as an
  // ordinary word — right after "the / a / my / this …" — is not the start of a brand. ONE rule for
  // every brand ("the kitchen", "a new", "my black", "the hot"); a bare "sam" / "find me steve" is
  // still held. When the next words DO complete the brand, sentenceOf joins them (completesBrand).
  var DET = {};
  'the a an my your our his her their this that these those some any'.split(' ').forEach(function (w) { DET[w] = 1; });
  function ordinaryUse(full, word) {
    if (!full) return false;
    // ("the north" is still the start of "the north face": the article is part of that brand)
    for (var j = full.length - 1; j >= 1; j--) if (full[j] === word) return !!DET[full[j - 1]] && !BRAND_PREFIX[full[j - 1] + ' ' + word];
    return false;
  }
  function endsWithBrandPrefix(w, full) {
    for (var k = Math.min(3, w.length); k >= 1; k--) {
      var tail = w.slice(w.length - k).join(' ');
      if (BRAND_PREFIX[tail]) {
        // "new balance" said whole is not a prefix of itself
        if (k === 1 && ordinaryUse(full, tail)) continue;   // test 137: "the kitchen" is a room, not "Kitchen Aid"
        return true;
      }
    }
    return false;
  }
  var MULTI_SET = {}; MULTI_BRANDS.forEach(function (b) { MULTI_SET[b] = 1; });
  // test 137: the last word(s) of one piece + the first word(s) of the next make a multi-word brand
  // ("i want the kitchen" + "aid mixer"): only then is an ordinary-word brand start joined.
  function completesBrand(prev, next) {
    var p = words(prev), n = words(next);
    if (!p.length || !n.length) return false;
    for (var k = 1; k <= Math.min(3, p.length); k++) {
      var tail = p.slice(p.length - k).join(' ');
      if (!BRAND_PREFIX[tail]) continue;
      for (var m = 1; m <= Math.min(3, n.length); m++) if (MULTI_SET[tail + ' ' + n.slice(0, m).join(' ')]) return true;
    }
    return false;
  }

  // An unfinished sentence: wait for the rest before acting.
  function isFragment(text) {
    var t = norm(text);
    if (!t || COMMANDS.test(t)) return false;
    var w = t.split(' ');
    if (w.length > 7) return false;
    if (DANGLE[w[w.length - 1]]) return true;
    var core = stripLead(t);
    if (!core) return true;   // "find me", "i want" — the item is still coming
    var cw = core.split(' ');
    if (cw.length <= 3 && endsWithBrandPrefix(cw, w)) return true;
    return false;
  }
  function holdMs(text) { return isFragment(text) ? HOLD_MS : 0; }

  function containsSeq(hay, needle) {
    if (!needle.length || needle.length > hay.length) return false;
    var s = ' ' + hay.join(' ') + ' ';
    return s.indexOf(' ' + needle.join(' ') + ' ') >= 0;
  }
  // The held piece + the next words, as one sentence.
  function merge(prev, next) {
    var p = words(prev), n = words(next);
    if (!p.length) return n.join(' ');
    if (!n.length) return p.join(' ');
    var pc = words(stripLead(prev)), nc = words(stripLead(next));
    if (containsSeq(n, p) || (pc.length && containsSeq(nc, pc))) return n.join(' ');   // he said it all again
    if (containsSeq(p, n)) return p.join(' ');
    for (var k = Math.min(p.length, n.length); k >= 1; k--) {
      if (p.slice(p.length - k).join(' ') === n.slice(0, k).join(' ')) return p.concat(n.slice(k)).join(' ');
    }
    // test 137 (video 4): every item word of the held piece is in the new words — he said it again,
    // in other words ("or the kitchen" + "shelf in the kitchen"): the new words alone, never a
    // doubled "kitchen" (a doubled word then looked like garble and was read back as "— right?")
    var pcc = content(prev), ncc = content(next);
    if (pcc.length && pcc.every(function (x) { return ncc.indexOf(x) >= 0; })) return n.join(' ');
    // "sam" + "find me edelman shoes": drop the new lead words at the seam
    var nn = nc.length ? nc : n;
    return p.concat(nn).join(' ');
  }

  // ---- parts: brand, size, audience ----
  var ALL_BRANDS = MULTI_BRANDS.slice().sort(function (a, b) { return b.split(' ').length - a.split(' ').length || b.length - a.length; });
  function brandIn(text) {
    var s = ' ' + norm(text) + ' ';
    for (var i = 0; i < ALL_BRANDS.length; i++) if (s.indexOf(' ' + ALL_BRANDS[i] + ' ') >= 0) return ALL_BRANDS[i];
    for (var j = 0; j < SINGLE_BRANDS.length; j++) if (s.indexOf(' ' + SINGLE_BRANDS[j] + ' ') >= 0) return SINGLE_BRANDS[j];
    return '';
  }
  var NUMW = 'one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen'.split(' ');
  var SIZE_RE = /\bsize\s+((?:\d+(?:\.\d+)?|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen)(?:\s+and a half|\s+half)?(?:\s+(?:wide|narrow|w|m))?|x*s|small|medium|large|x+l|xl|xxl|xxxl|extra large|extra small|petite|plus)\b/;
  function sizeOf(text) {
    var m = SIZE_RE.exec(norm(text));
    if (!m) return '';
    var v = m[1].replace(/^(\w+)/, function (x) { var i = NUMW.indexOf(x); return i >= 0 ? String(i + 1) : x; });
    return 'size ' + v;
  }
  function audienceOf(text) {
    var t = ' ' + norm(text) + ' ';
    if (/ (?:women|womens|woman|ladies|lady|girls) /.test(t)) return /girls/.test(t) ? 'girls' : 'womens';
    if (/ (?:men|mens|man|guys|boys) /.test(t)) return /boys/.test(t) ? 'boys' : 'mens';
    if (/ (?:kids|kid|children|childrens|toddler|baby) /.test(t)) return 'kids';
    return '';
  }

  // A which-kind answer keeps his brand, size and audience.
  function keepParts(original, chosen) {
    var out = norm(chosen);
    if (!out) return String(chosen || '');
    var b = brandIn(original), s = sizeOf(original), a = audienceOf(original);
    if (a && !audienceOf(out)) out = a + ' ' + out;
    if (b && (' ' + out + ' ').indexOf(' ' + b + ' ') < 0) out = b + ' ' + out;
    if (s && !sizeOf(out)) out = out + ' ' + s;
    return out;
  }

  // ---- whole query ----
  var FILL = {};
  ('i me my you we a an the some any find get show search look looking for want need would like please buy can could ' +
   'to of in on with and or that this it them those these just also really um uh so okay ok hey pair one ones me').split(' ').forEach(function (w) { FILL[w] = 1; });
  // Words that only shape a search (price, place) — never "item words".
  var SHAPE = {};
  'under below over above less more than around about dollars dollar bucks cheap cheaper cheapest near nearby me store stores online delivery pickup fast today now'.split(' ').forEach(function (w) { SHAPE[w] = 1; });
  var PRICE_RE = /\b(?:under|below|less than|over|above|more than|around|about|up to|no more than)\s+\$?\d+(?:\.\d+)?\s*(?:dollars?|bucks|usd)?/g;
  // ...and a price said in words ("under fifty dollars", "less than two hundred bucks")
  var PRICE_WORDS_RE = /\b(?:under|below|less than|over|above|more than|around|about|up to|no more than)\s+(?:[a-z]+\s+){0,4}?(?:dollars?|bucks)\b/g;
  function noPrice(s) { return norm(s).replace(PRICE_RE, ' ').replace(PRICE_WORDS_RE, ' ').replace(/\s+/g, ' ').trim(); }
  // A spoken list ("sam edelman shoes and nike socks"): its items, brands with
  // "and" in the name kept whole ("black and decker").
  function segments(s) {
    var t = ' ' + norm(s) + ' ';
    MULTI_BRANDS.forEach(function (b) { if (b.indexOf(' and ') >= 0) t = t.split(' ' + b + ' ').join(' ' + b.replace(/ /g, '~') + ' '); });
    return t.split(/,| and | plus | also | then /).map(function (x) { return x.replace(/~/g, ' ').trim(); }).filter(Boolean);
  }
  function stem(w) { return w.length > 3 ? w.replace(/(?:es|s)$/, '') : w; }
  function content(s) { return words(s).filter(function (w) { return !FILL[w]; }).map(stem); }

  // The whole sentence he just said: the newest turn, joined with the turns
  // before it when they were pieces of it (said close together, and the earlier
  // one unfinished — or the newer one only adds to it).
  function sentenceOf(turns, now) {
    var list = (turns || []).filter(function (t) { return t && t.text && (now == null || now - (t.at || 0) < 120000); });
    if (!list.length) return '';
    var i = list.length - 1, s = norm(list[i].text), used = 1;
    while (i > 0 && used < MAX_TURNS) {
      var prev = list[i - 1], cur = list[i];
      if ((cur.at || 0) - (prev.at || 0) > JOIN_MS) break;
      var pc = content(prev.text), sc = content(s);
      var refine = sc.length && sc.every(function (w) { return SHAPE[w] || /^\d/.test(w) || w === 'size' || w === 'wide' || w === 'narrow' || NUMW.indexOf(w) >= 0; });
      var subset = pc.length && pc.every(function (w) { return sc.indexOf(w) >= 0; });
      if (subset) { i--; used++; continue; }   // he said it again, longer: keep the longer one
      if (!(isFragment(prev.text) || completesBrand(prev.text, s) || refine || pc.length <= 1)) break;
      s = merge(prev.text, s); i--; used++;
    }
    return s;
  }

  // A search query that is only part of his whole sentence → the whole sentence.
  function wholeQuery(query, turns, now) {
    var q = String(query == null ? '' : query);
    var sent = noPrice(sentenceOf(turns, now));
    if (!sent) return q;
    var segs = segments(sent);
    if (segs.length > 1) {
      // a list: only the item the query names can be completed, never the whole list
      var qq = content(q);
      var seg = null;
      for (var si = 0; si < segs.length; si++) { var c2 = content(segs[si]); if (qq.length && qq.every(function (w) { return c2.indexOf(w) >= 0; })) { seg = segs[si]; break; } }
      if (!seg) return q;
      sent = seg;
    }
    var qc = content(q), sc = content(sent);
    if (!qc.length || !sc.length) return q;
    var inSent = qc.every(function (w) { return sc.indexOf(w) >= 0; });
    if (!inSent) return q;
    var extra = sc.filter(function (w) { return qc.indexOf(w) < 0 && !SHAPE[w]; });
    if (!extra.length) return q;
    var whole = stripLead(sent);
    return whole || q;
  }

  var api = {
    isFragment: isFragment, holdMs: holdMs, merge: merge, completesBrand: completesBrand, wholeQuery: wholeQuery, sentenceOf: sentenceOf,
    keepParts: keepParts, brandIn: brandIn, sizeOf: sizeOf, audienceOf: audienceOf, stripLead: stripLead, norm: norm,
    HOLD_MS: HOLD_MS, JOIN_MS: JOIN_MS, MULTI_BRANDS: MULTI_BRANDS, SINGLE_BRANDS: SINGLE_BRANDS, BRAND_ALIAS: BRAND_ALIAS,
  };
  root.BAIN_WHOLEITEM = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
