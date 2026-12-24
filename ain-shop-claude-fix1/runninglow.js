/* AIN Shop — optional "running low" reminders (Nati, Dec 20, 2026, 10:40 PM:
   "running-low should be optional by any user; people choose where to apply
   it — only food, clothes, daily things, whatever they actually buy").

   WHY THIS FILE EXISTS: on Dec 16 she said "You're running low on iPlatinum
   Q6 mp3 player, you usually buy it every two weeks, it's been 8 days". He
   never bought it — he only tapped/searched it twice. The old code counted a
   Buy tap / store open as a purchase (history.js — AIN Shop never sees the
   store's checkout, so it cannot know he paid) and then worked out a "rhythm"
   from those taps. Both were wrong.

   RULES:
   1. OFF by default, for everyone. Each person turns it on themselves, by
      voice ("turn on running low") or in Settings. No ask-once prompt, no
      nagging. "Turn off running low" stops it at once.
   2. The person chooses where it applies: food, clothes, daily things, or
      everything they buy (one or more). Stored ONLY on this phone
      (localStorage "bain:runningLow"), never sent anywhere, never shared.
   3. The ONLY purchase signal is the person's own words: "I bought milk".
      Searches, taps, Buy buttons, store opens, list adds and Buy-again
      history NEVER count. AIN Shop cannot see store receipts.
   4. The ONLY timing is what the person said: "I buy milk every week".
      She never works out a rhythm or a number of days by herself.
   5. When off: nothing — no mention, no search, nothing in the opening line.
      On but the item's kind isn't chosen: nothing. On, chosen kind, told
      bought, told how often, and that time has passed: ONE calm line, once
      per purchase. Never searches, never opens a store, never asks to buy.
   English, whole-sentence commands (same as buywalk.js handleText). */
(function (root) {
  'use strict';
  var KEY = 'bain:runningLow';
  var DAY = 86400000;
  var CATS = ['food', 'clothes', 'daily', 'all'];
  var CAT_WORDS = { food: 'food', clothes: 'clothes', daily: 'daily things', all: 'everything you buy' };

  var mem = {};
  function store() { try { return root.localStorage || null; } catch (e) { return null; } }
  function sget(k) { var s = store(); if (s) { try { return s.getItem(k); } catch (e) { return null; } } return (k in mem) ? mem[k] : null; }
  function sset(k, v) { var s = store(); if (s) { try { s.setItem(k, v); return; } catch (e) {} } mem[k] = v; }
  function now() { return Date.now(); }

  function blank() { return { on: false, cats: [], items: [] }; }
  function load() {
    try {
      var v = JSON.parse(sget(KEY) || 'null');
      if (!v || typeof v !== 'object') return blank();
      return {
        on: v.on === true,
        cats: Array.isArray(v.cats) ? v.cats.filter(function (c) { return CATS.indexOf(c) >= 0; }) : [],
        items: Array.isArray(v.items) ? v.items.filter(function (x) { return x && x.name; }) : []
      };
    } catch (e) { return blank(); }
  }
  function save(st) { try { sset(KEY, JSON.stringify(st)); } catch (e) {} refreshUI(); }

  function norm(s) { return String(s == null ? '' : s).toLowerCase().replace(/[’‘]/g, "'").replace(/[^a-z0-9\s'-]/g, ' ').replace(/\s+/g, ' ').trim(); }
  function cleanName(s) { return norm(s).replace(/^(some|the|a|an|my|more|new|another|extra)\s+/, '').replace(/\s+(today|yesterday|this morning|this week|already|again)$/, '').trim(); }

  // ---------------- what kind of thing is it ----------------
  var FOOD = /\b(milk|eggs?|bread|butter|cheese|yogh?urt|coffee|tea|sugar|flour|rice|pasta|noodles|cereal|oat(meal|s)?|snacks?|cookies?|crackers?|chips|juice|soda|water|fruit|apples?|bananas?|oranges?|grapes|berries|vegetables?|veggies|tomato(es)?|potato(es)?|onions?|carrots?|lettuce|salad|meat|chicken|beef|fish|salmon|tuna|turkey|soup|beans|lentils|honey|jam|peanut butter|oil|olive oil|salt|pepper|spices?|sauce|ketchup|chocolate|candy|nuts|baby food|formula|wine|beer|challah|matzah?|hummus|tofu|ice cream|frozen|pizza|bagels?)\b/;
  var CLOTHES = /\b(socks?|underwear|undershirts?|t-?shirts?|shirts?|tights|stockings|bras?|pajamas|pants|jeans|leggings|dress(es)?|skirts?|sweaters?|hoodies?|jackets?|coats?|hats?|gloves|scarf|scarves|shoes?|sneakers?|boots|slippers|sandals|clothes|clothing|kippah|yarmulke)\b/;
  var DAILY = /\b(soap|shampoo|conditioner|toothpaste|toothbrush(es)?|floss|mouthwash|deodorant|lotion|sunscreen|detergent|bleach|cleaner|dish soap|dishwasher|laundry|paper towels?|toilet paper|tissues?|napkins?|trash bags?|garbage bags?|batteries|battery|pet food|dog food|cat food|litter|diapers?|wipes|vitamins?|medicine|pills|band-?aids?|razors?|shaving|feminine|pads|tampons|sponges?|foil|plastic wrap|ziploc|light ?bulbs?|candles|cotton|q-?tips|contact lens)\b/;
  function categoryOf(name) {
    var t = norm(name);
    if (!t) return 'other';
    if (DAILY.test(t)) return 'daily';    // "dog food", "dish soap" before "food"/"soap" readings
    if (CLOTHES.test(t)) return 'clothes';
    if (FOOD.test(t)) return 'food';
    return 'other';
  }
  function covers(st, cat) { return st.cats.indexOf('all') >= 0 || st.cats.indexOf(cat) >= 0; }

  // ---------------- the person's own words ----------------
  function parseCats(s) {
    var t = norm(s);
    if (!t) return null;
    if (/\b(everything|anything|all of it|all things|all|whatever)\b/.test(t)) return ['all'];
    var out = [];
    if (/\b(food|foods|groceries|grocery)\b/.test(t)) out.push('food');
    if (/\b(clothes|clothing)\b/.test(t)) out.push('clothes');
    if (/\b(daily|everyday|every day|household|toiletries|home)\b/.test(t)) out.push('daily');
    return out.length ? out : null;
  }
  // Only when the words are NOTHING BUT kinds ("food and daily things",
  // "everything I buy") — "running low on all purpose flour" is a person
  // telling us they're low on flour, not a setting.
  var CAT_FILLER = /\b(everything|anything|all|of|it|things?|whatever|food|foods|groceries|grocery|clothes|clothing|daily|everyday|every|day|household|toiletries|home|stuff|items?|kinds?|and|or|plus|also|too|the|my|i|we|you|actually|really|usually|buy|get|only|just|please|that|what)\b/g;
  function strictCats(s) {
    var t = norm(s);
    if (!t || t.replace(CAT_FILLER, ' ').replace(/[\s,'-]+/g, '') !== '') return null;
    return parseCats(t);
  }
  var NUMS = { a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, couple: 2, few: 3 };
  // "week", "two weeks", "3 days", "month", "other week", "couple of weeks"
  function parseInterval(s) {
    var t = norm(s).replace(/^(about|around|roughly|every|once (a|every)|each)\s+/, '').replace(/^(about|around)\s+/, '').replace(/\s+(or so|more or less)$/, '');
    if (/^other (day|week|month)$/.test(t)) return /day/.test(t) ? 2 : /week/.test(t) ? 14 : 60;
    var m = /^(?:(\d+|a|an|one|two|three|four|five|six|seven|eight|nine|ten|couple|few)\s+(?:of\s+)?)?(day|days|week|weeks|month|months)$/.exec(t);
    if (!m) return null;
    var n = m[1] ? (NUMS[m[1]] || parseInt(m[1], 10)) : 1;
    if (!n || !isFinite(n) || n < 1 || n > 365) return null;
    var d = /^day/.test(m[2]) ? n : /^week/.test(m[2]) ? n * 7 : n * 30;
    return d >= 1 && d <= 365 ? d : null;
  }
  function intervalWords(days) {
    if (days === 1) return 'every day';
    if (days % 30 === 0) return days === 30 ? 'every month' : 'every ' + (days / 30) + ' months';
    if (days % 7 === 0) return days === 7 ? 'every week' : 'every ' + (days / 7) + ' weeks';
    return 'every ' + days + ' days';
  }
  function agoWords(days) { return days <= 0 ? 'today' : days === 1 ? 'yesterday' : days + ' days ago'; }
  function catList(cats) {
    var w = cats.map(function (c) { return CAT_WORDS[c]; });
    return w.length <= 1 ? (w[0] || '') : w.slice(0, -1).join(', ') + ' and ' + w[w.length - 1];
  }

  function findItem(st, name) {
    var k = cleanName(name);
    if (!k) return -1;
    for (var i = 0; i < st.items.length; i++) if (st.items[i].name === k) return i;
    for (var j = 0; j < st.items.length; j++) {
      var n = st.items[j].name;
      if ((' ' + k + ' ').indexOf(' ' + n + ' ') >= 0 || (' ' + n + ' ').indexOf(' ' + k + ' ') >= 0) return j;
    }
    return -1;
  }
  function getItem(st, name) {
    var i = findItem(st, name);
    if (i >= 0) return st.items[i];
    var it = { name: cleanName(name), cat: categoryOf(name), everyDays: null, bought: [], mentionedFor: null };
    st.items.push(it);
    if (st.items.length > 60) st.items.shift();
    return it;
  }
  function lastBought(it) { return (Array.isArray(it.bought) && it.bought.length) ? it.bought[it.bought.length - 1] : null; }

  // ---------------- what is due (honest only) ----------------
  // An item is due ONLY when ALL hold: running low is on; its kind is one
  // the person chose; the person SAID they bought it (bought[] is filled
  // only by "I bought …"); the person SAID how often (everyDays); that many
  // days have passed since the purchase they told us about; and it was not
  // already mentioned for that purchase.
  function due(st, includeMentioned) {
    st = st || load();
    if (!st.on || !st.cats.length) return [];
    var t = now(), out = [];
    st.items.forEach(function (it) {
      if (!covers(st, it.cat)) return;
      var lb = lastBought(it);
      if (lb == null || !it.everyDays) return;
      var since = Math.floor((t - lb) / DAY);
      if (since < it.everyDays) return;
      if (since > Math.max(120, it.everyDays * 4)) return;   // long ago: stale, stay quiet
      if (!includeMentioned && it.mentionedFor === lb) return;
      out.push({ name: it.name, cat: it.cat, everyDays: it.everyDays, since: since, item: it, lb: lb });
    });
    out.sort(function (a, b) { return (b.since / b.everyDays) - (a.since / a.everyDays); });
    return out;
  }
  function dueLine(d) {
    return 'you said you buy ' + d.name + ' ' + intervalWords(d.everyDays) + ', and you told me you bought it ' + agoWords(d.since) + '.';
  }
  // The opening line: at most ONE item, ONCE per purchase. '' when off.
  function openingLine() {
    var st = load();
    var d = due(st, false);
    if (!d.length) return '';
    var first = d[0];
    first.item.mentionedFor = first.lb;
    save(st);
    return 'Just so you know, ' + dueLine(first);
  }

  // ---------------- voice commands ----------------
  var pendingCats = false;   // one turn only, after "turn on running low"
  var RL = '(running low|running-low|running out)( reminders?| reminder| feature| alerts?)?';
  var ON_RE = new RegExp('^(please )?(turn on|switch on|start|enable|activate|i want|use) (the )?' + RL + '(?: (?:for|on|with) (.+?))?( please)?$');
  var OFF_RE = new RegExp('^(please )?(turn off|switch off|stop|disable|cancel|no more|i don\'t want|i dont want) (the )?' + RL + '( please)?$');
  var OFF_RE2 = /^(don'?t|do not) (tell me|remind me) (about )?(running low|what i'?m running low on)( any ?more)?$/;
  var CATS_RE = new RegExp('^(?:set |use |make )?' + RL + '(?: (?:only|just))? (?:for|on|to|covers?|with) (?:only |just )?(.+?)( only)?$');
  var ASK_RE = /^(what am i running low on|what'?s running low|am i running low( on anything)?|running low|what (do i need|am i out of)|is anything (due|running low))$/;
  var STATUS_RE = new RegExp('^(is )?' + RL + ' (on|off|settings|status)\\??$|^(what is|what\'?s) ' + RL + ' (set to|on for|covering)$');
  var BOUGHT_RE = /^(?:i )?(?:just |already )?(?:bought|purchased|picked up|ordered and got) (.+?)(?: (today|yesterday|this morning))?$/;
  // must start with "I"/"we" — "buy milk every week" is an instruction, not a fact about him
  var EVERY_RE = /^(?:i|we) (?:usually |normally |always |only )?(?:buy|get|need|run out of|go through|use up|finish|replace) (.+?) (?:every|once (?:a|every)|each) (.+)$/;
  // "milk lasts (me) a week", "the milk lasts about two weeks", "milk will last me a week" —
  // never "what did I buy last week" (bare "last" needs "me"/"us")
  var LASTS_RE = /^(?:the |my |a |one )?([a-z0-9' -]+?) (?:lasts(?: me| us)?|(?:will |would )?last (?:me|us)) (?:about |around |for |roughly )?(.+)$/;
  var FORGET_RE = /^(?:stop tracking|stop reminding me about|don'?t remind me about|do not remind me about) (?:the |my )?(.+?)( for running low)?$/;
  var VAGUE = /^(it|that|this|them|those|one|something|stuff|things)$/;

  function setOn(on) { var st = load(); st.on = !!on; save(st); return st; }
  function setCats(cats) { var st = load(); st.cats = cats.indexOf('all') >= 0 ? ['all'] : cats.slice(); st.on = true; save(st); return st; }
  function catsSet(cats) { var st = setCats(cats); return 'Running low is on for ' + catList(st.cats) + '. I only count things you tell me you bought, like "I bought milk", and only remind you if you tell me how often, like "I buy milk every week".'; }

  // Returns the line to speak when the words were a running-low command,
  // or null (the words are not ours — they go on as before).
  function handle(text) {
    var t = norm(text);
    if (!t) return null;
    // the one follow-up after "turn on running low": a category answer,
    // or anything else drops it and goes on as a normal request
    if (pendingCats) {
      pendingCats = false;
      var pc = strictCats(t);
      if (pc) return catsSet(pc);
      if (/^(no|nope|never ?mind|not now|cancel)$/.test(t)) return 'Okay. Running low stays on, but it covers nothing yet — say "running low for food" or another kind whenever you like.';
    }
    if (OFF_RE.test(t) || OFF_RE2.test(t)) { setOn(false); return 'Running low is off. I won\'t mention it. Say "turn on running low" if you ever want it back.'; }
    var on = ON_RE.exec(t);
    if (on) {
      var oc = on[6] ? strictCats(on[6]) : null;
      if (oc) return catsSet(oc);
      if (on[6]) return null;   // "start running low on milk"? not a setting — words go on as before
      var st = setOn(true);
      if (st.cats.length) return 'Running low is on for ' + catList(st.cats) + '.';
      pendingCats = true;
      return 'Running low is on. What should it cover — food, clothes, daily things, or everything you buy? You can pick more than one.';
    }
    var cm = CATS_RE.exec(t);
    if (cm) { var cc = strictCats(cm[3]); if (cc) return catsSet(cc); }
    if (STATUS_RE.test(t)) return statusLine();
    if (ASK_RE.test(t)) return askLine();

    var st2 = load();
    if (!st2.on) return null;   // off: "I bought milk" etc. are not ours — words go on as before

    var ev = EVERY_RE.exec(t) || LASTS_RE.exec(t);
    if (ev) {
      var days = parseInterval(ev[2]);
      var nm = cleanName(ev[1]);
      if (days && nm && !VAGUE.test(nm) && !/^(what|when|how|where|why|who|did|do|does|is|are|was|can|could|should|would)\b/.test(nm)) {
        var it = getItem(st2, nm);
        it.everyDays = days;
        save(st2);
        var line = 'Got it — ' + it.name + ', ' + intervalWords(days) + '.';
        if (!covers(st2, it.cat)) line += ' Running low only covers ' + (st2.cats.length ? catList(st2.cats) : 'nothing yet') + ', so I won\'t mention it.';
        else if (lastBought(it) == null) line += ' When you buy it, tell me — say "I bought ' + it.name + '".';
        return line;
      }
    }
    var b = BOUGHT_RE.exec(t);
    if (b) {
      var bn = cleanName(b[1]);
      if (!bn || VAGUE.test(bn)) return 'Tell me what you bought — for example, "I bought milk".';
      var when = now() - (b[2] === 'yesterday' ? DAY : 0);
      var bi = getItem(st2, bn);
      bi.bought = (bi.bought || []).concat([when]).slice(-12);
      save(st2);
      try { var PM = root.BAIN_PROFILE; if (PM && PM.noteBought) PM.noteBought(bi.name); } catch (ePM) {}   // Dec 24: his own words also go into his memory (only with his yes)
      var bl = 'Got it — you bought ' + bi.name + ' ' + (b[2] === 'yesterday' ? 'yesterday' : 'today') + '.';
      if (!covers(st2, bi.cat)) bl += ' Running low only covers ' + (st2.cats.length ? catList(st2.cats) : 'nothing yet') + ', so I won\'t mention it.';
      else if (!bi.everyDays) bl += ' If you tell me how often you buy it — like "I buy ' + bi.name + ' every week" — I\'ll remind you once when it\'s due.';
      return bl;
    }
    var fg = FORGET_RE.exec(t);
    if (fg) {
      var fi = findItem(st2, fg[1]);
      if (fi < 0) return null;
      var gone = st2.items.splice(fi, 1)[0];
      save(st2);
      return 'Okay, I won\'t track ' + gone.name + ' any more.';
    }
    return null;
  }
  function statusLine() {
    var st = load();
    if (!st.on) return 'Running low is off. Say "turn on running low" if you want it.';
    if (!st.cats.length) return 'Running low is on, but it covers nothing yet. Say food, clothes, daily things, or everything you buy.';
    return 'Running low is on for ' + catList(st.cats) + '.';
  }
  function askLine() {
    var st = load();
    if (!st.on || !st.cats.length) return statusLine();
    var d = due(st, true);
    if (!d.length) return 'Nothing is due right now. I only count things you tell me you bought, like "I bought milk", and how often you buy them, like "I buy milk every week".';
    // asked out loud: say them (still never searches, never opens a store)
    d.slice(0, 3).forEach(function (x) { x.item.mentionedFor = x.lb; });
    save(st);
    return d.slice(0, 3).map(function (x, i) { return (i === 0 ? 'You' : 'And you') + ' ' + dueLine(x).replace(/\.$/, ''); }).join('. ') + '.';
  }

  // ---------------- Settings row (buttons, aria-pressed) ----------------
  function refreshUI() {
    var d = root.document; if (!d || !d.querySelectorAll) return;
    var st = load();
    Array.prototype.forEach.call(d.querySelectorAll('button[data-rlow]'), function (bt) { bt.setAttribute('aria-pressed', (bt.getAttribute('data-rlow') === 'on') === st.on ? 'true' : 'false'); });
    Array.prototype.forEach.call(d.querySelectorAll('button[data-rlowcat]'), function (bt) { bt.setAttribute('aria-pressed', st.cats.indexOf(bt.getAttribute('data-rlowcat')) >= 0 ? 'true' : 'false'); });
  }
  function announce(msg) {
    try { var a = root.BAIN_APP; if (a) { if (a.status) a.status(msg); if (a.announce) a.announce(msg); } } catch (e) {}
  }
  function bindUI() {
    var d = root.document; if (!d || !d.querySelectorAll) return;
    Array.prototype.forEach.call(d.querySelectorAll('button[data-rlow]'), function (bt) {
      bt.addEventListener('click', function () { var st = setOn(bt.getAttribute('data-rlow') === 'on'); announce(st.on ? statusLine() : 'Running low is off.'); });
    });
    Array.prototype.forEach.call(d.querySelectorAll('button[data-rlowcat]'), function (bt) {
      bt.addEventListener('click', function () {
        var c = bt.getAttribute('data-rlowcat'), st = load();
        if (c === 'all') st.cats = st.cats.indexOf('all') >= 0 ? [] : ['all'];
        else {
          st.cats = st.cats.filter(function (x) { return x !== 'all'; });
          st.cats = st.cats.indexOf(c) >= 0 ? st.cats.filter(function (x) { return x !== c; }) : st.cats.concat([c]);
        }
        save(st);
        announce(st.cats.length ? 'Running low covers ' + catList(st.cats) + (st.on ? '.' : '. It is still off.') : 'Running low covers nothing.');
      });
    });
    refreshUI();
  }

  var api = {
    handle: handle, openingLine: openingLine, due: function () { return due(load(), true); },
    state: load, isOn: function () { return load().on; },
    setOn: setOn, setCats: setCats,
    _categoryOf: categoryOf, _parseCats: parseCats, _parseInterval: parseInterval, _pendingCats: function () { return pendingCats; },
    KEY: KEY
  };
  root.BAIN_RUNLOW = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  if (root.document && root.document.addEventListener) {
    if (root.document.readyState === 'loading') root.document.addEventListener('DOMContentLoaded', bindUI); else bindUI();
  }
})(typeof window !== 'undefined' ? window : globalThis);
