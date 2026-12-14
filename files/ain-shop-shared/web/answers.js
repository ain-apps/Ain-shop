/* AIN Shop: short answers mode (v37, Nati Nov 29: "make the answers shorter").
   The voice keeps its answers short: the count and the top 3 results, one short
   line each, and no extra sentences. Short is the default. The person can say
   "tell me more" / "more detail" any time for the full detail of the results on
   screen, and "long answers" to switch back to full answers. The setting is
   kept on this phone only (localStorage bain:answers, 'long' = full answers;
   anything else = short) and is never shared. Own module: ai.js reads the
   prompt section from here, app.js calls cmd() for typed words. */
(function (root) {
  'use strict';
  var KEY = 'bain:answers';   // 'long' = full answers; absent = short answers (the default)
  var mem = null;   // in-memory fallback when localStorage is not there (tests, private mode)

  function store() { try { return root.localStorage || null; } catch (e) { return null; } }
  function mode() {
    var ls = store(), v = '';
    try { v = ls ? (ls.getItem(KEY) || '') : (mem || ''); } catch (e) { v = mem || ''; }
    return v === 'long' ? 'long' : 'short';
  }
  function setMode(m) {
    var v = m === 'long' ? 'long' : 'short', ls = store();
    try { if (ls) { if (v === 'long') ls.setItem(KEY, 'long'); else ls.removeItem(KEY); } else mem = v; } catch (e) { mem = v; }
    return v;
  }

  // Whole utterance only (plus a leading / trailing "please"), so "shorts",
  // "a long dress" or "tell me more about number 2" are never a mode command.
  // "Tell me more" with no item = full detail of the results on screen (a
  // one-time detail, not a mode change); with an item number it stays the
  // AI's product_details, as before.
  var PHRASES = {
    short: ['short answers', 'short answer', 'keep it short', 'shorter answers', 'be brief', 'brief answers', 'less detail', 'less talking',
      'תשובות קצרות', 'בקצרה', 'קצר יותר'],
    long: ['long answers', 'long answer', 'full answers', 'full answer', 'detailed answers', 'switch to long answers',
      'תשובות ארוכות', 'תשובות מלאות'],
    detail: ['tell me more', 'more detail', 'more details', 'give me more detail', 'tell me more about it',
      'תספר יותר', 'ספר לי יותר', 'יותר פרטים'],
    ask: ['what are my answers', 'short or long answers', 'are answers short', 'answers setting', 'what is my answers setting',
      'מה מצב התשובות']
  };
  var SET = null;
  function norm(text) {
    var I = root.BAIN_INTENT;
    if (I && I.normalize) return I.normalize(text);
    return String(text || '').toLowerCase().replace(/[''']/g, "'").replace(/[^a-z0-9\u0590-\u05FF ]/g, ' ').replace(/\s+/g, ' ').trim();
  }
  function buildSet() {
    if (SET) return;
    SET = {};
    Object.keys(PHRASES).forEach(function (k) { PHRASES[k].forEach(function (w) { SET[norm(w)] = k; }); });
  }
  function match(text, strict) {
    var t = norm(text); if (!t || t.length > 48) return null;
    var u = t.replace(/^please /, '').replace(/ please$/, '').trim() || t;
    buildSet();
    return SET[u] || null;
  }
  function cmd(text, strict) {
    var k = match(text, strict); if (!k) return null;
    var m = mode(), msg = '';
    if (k === 'short') { m = setMode('short'); msg = 'Short answers on.'; }
    else if (k === 'long') { m = setMode('long'); msg = 'Long answers on.'; }
    else if (k === 'ask') { msg = m === 'long' ? 'Long answers are on.' : 'Short answers are on.'; }
    else if (k === 'detail') { msg = ''; }   // one-time detail: the AI's system note carries the instruction
    return { cmd: k, mode: m, msg: msg };
  }

  var SHORT_RULE = 'SHORT ANSWERS (v37): keep every spoken answer short. When you read search results, first say how many you found, then read only the top 3, one short line each: number, short name, price, store — nothing else (no rating, no stock words unless out of stock, no source sentence, no follow-up question beyond one short "Want more?"). Skip every extra sentence you would normally add. "Tell me more" / "more detail" right after results means: re-read the SAME top 3 with the full detail (price, store, rating if known, stock, source) and then ask the usual follow-up question — do not change the setting. "Tell me more about number 2" still means product_details for that item. "Long answers" switches to full answers and saves it on this phone. "Short answers" switches back.';
  var LONG_RULE = 'LONG ANSWERS (v37): the person asked for full answers, so give the full detail as in READING RESULTS and the other rules (ratings, stock, source, follow-up question). "Short answers" switches back to short answers and saves it on this phone. "Tell me more" / "more detail" still means full detail of the current results.';
  function promptSection() { return mode() === 'long' ? LONG_RULE : SHORT_RULE; }
  function detailNote() {
    return '[The person asked for more detail on the results you just read. Re-read the SAME top 3 with the full detail: each as its number, short name, price, store, rating if known, and stock (say "out of stock" right after the name when it is false), and say briefly where the prices come from. Then ask the usual follow-up question ("Want more, details on one, or a comparison?"). If there are no results on the screen right now, say so in one short sentence and ask what they would like to find. Do not change the answers setting — short answers stay on. Say it in the language of the voice.]';
  }

  var api = { mode: mode, setMode: setMode, match: match, cmd: cmd, promptSection: promptSection, detailNote: detailNote };
  root.BAIN_ANSWERS = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
