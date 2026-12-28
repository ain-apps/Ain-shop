/* AIN Shop test 137 round 2 (Nati, Dec 27 2026, video 5: "what is my phone
   limit" got "— right?" and the limit message hid which limit it was).
   The truth about the daily search limit, on every path (typed, turn-by-turn,
   live call):
   - which limit refused: this internet address's searches / the whole site's
     searches (site busy) / the whole site's AI money cap;
   - how many are left, and the reset time in HIS local time (the counters
     reset at 00:00 UTC on the server);
   - a warning once near the end (at the server's warn_at, then 5, then 1);
   - "what's my limit" / "how many searches do I have left" by voice.
   The facts come from the server (/api/limits, and `limits` on every search
   answer). Counts only — nothing personal. */
(function (root) {
  'use strict';
  var KEY = 'bain:limwarn';
  function lang() { try { return (root.BAIN_APP && root.BAIN_APP.S && root.BAIN_APP.S.lang) || 'en'; } catch (e) { return 'en'; } }
  function he() { return /^he/.test(lang()); }
  // Reset time in his own local time: "7 PM tonight" / "2 AM tomorrow".
  function resetWords(at, now) {
    at = Number(at) || 0; if (!at) return he() ? 'מחר' : 'tomorrow';
    now = now || Date.now();
    var d = new Date(at), n = new Date(now), time = '';
    try { time = d.toLocaleTimeString(he() ? 'he-IL' : 'en-US', { hour: 'numeric', minute: '2-digit' }); } catch (e) { time = d.getHours() + ':' + String(d.getMinutes()).padStart(2, '0'); }
    time = time.replace(/:00(?=\s|$)/, '');
    var sameDay = d.getFullYear() === n.getFullYear() && d.getMonth() === n.getMonth() && d.getDate() === n.getDate();
    if (he()) return 'ב-' + time + (sameDay ? ' היום' : ' מחר') + ' לפי השעון שלך';
    return 'at ' + time + (sameDay ? ' today' : ' tomorrow') + ', your time';
  }
  function scopeWords(scope) {
    if (he()) return scope === 'budget' ? 'תקרת העלות היומית של כל האתר' : scope === 'global' ? 'מגבלת החיפושים היומית של כל האתר (האתר עמוס)' : 'מגבלת החיפושים היומית של כתובת האינטרנט הזאת';
    return scope === 'budget' ? 'the whole site\'s daily cost cap' : scope === 'global' ? 'the whole site\'s daily search limit (the site is busy)' : 'the daily search limit for this internet address';
  }
  // The line for a refused search (a 429 rate_limited answer).
  function refusedLine(j) {
    j = j || {};
    var scope = j.scope || (j.limit_kind === 'site_budget' ? 'budget' : j.limit_kind === 'site_searches' ? 'global' : 'device');
    var at = j.reset_at || (j.limits && j.limits.reset_at);
    if (he()) {
      if (scope === 'device') return 'הגעת ל' + scopeWords(scope) + ': ' + (j.limit || '') + ' חיפושים ביום, נשארו 0. היא מתאפסת ' + resetWords(at) + '. כל הטלפונים באותו Wi-Fi חולקים אותה.';
      return 'הגענו ל' + scopeWords(scope) + '. זה לא החשבון שלך. זה מתאפס ' + resetWords(at) + '.';
    }
    if (scope === 'device') return 'You\'ve reached ' + scopeWords(scope) + ': ' + (j.limit || 'the') + ' searches a day, 0 left. It resets ' + resetWords(at) + '. Every phone on the same Wi-Fi shares it.';
    return 'AIN Shop reached ' + scopeWords(scope) + '. It is not your own limit. It resets ' + resetWords(at) + '.';
  }
  // "what's my limit" — from /api/limits facts.
  function factsLine(f) {
    f = f || {};
    if (f.owner_exempt) return he() ? 'בגרסת הבדיקה אין לך מגבלת חיפושים לכתובת, כי נכנסת כבעלים. האתר עדיין מוגבל לתקרת העלות היומית.' : 'On this test version your owner login has no per-address search limit. The whole site still has its daily cost cap.';
    var site = f.site_budget_ok === false ? (he() ? ' שימו לב: תקרת העלות של האתר להיום כבר מלאה.' : ' Note: the whole site\'s cost cap for today is already full.') : f.site_searches_ok === false ? (he() ? ' שימו לב: האתר כולו הגיע למגבלת החיפושים להיום.' : ' Note: the whole site reached its search limit for today.') : '';
    if (he()) return 'נשארו לך ' + f.left + ' מתוך ' + f.limit + ' חיפושים היום. זה נספר לפי כתובת האינטרנט, וכל הטלפונים באותו Wi-Fi חולקים אותה. זה מתאפס ' + resetWords(f.reset_at) + '.' + site;
    return 'You have ' + f.left + ' of ' + f.limit + ' searches left today. It is counted by internet address, so every phone on the same Wi-Fi shares it. It resets ' + resetWords(f.reset_at) + '.' + site;
  }
  // Near the end: warn once at warn_at, once at 5 and once at 1 (per UTC day).
  function warnLine(f, now) {
    if (!f || f.owner_exempt || typeof f.left !== 'number' || !f.limit) return null;
    var step = f.left <= 1 ? 1 : f.left <= 5 ? 5 : f.left <= (f.warn_at || 10) ? (f.warn_at || 10) : 0;
    if (!step) return null;
    var tag = String(f.reset_at || '') + ':' + step, seen = '';
    try { seen = root.localStorage.getItem(KEY) || ''; } catch (e) {}
    if (seen === tag) return null;
    try { root.localStorage.setItem(KEY, tag); } catch (e) {}
    if (he()) return 'רק שתדעו: נשארו ' + f.left + ' חיפושים היום. זה מתאפס ' + resetWords(f.reset_at, now) + '.';
    return 'Just so you know: ' + f.left + ' search' + (f.left === 1 ? '' : 'es') + ' left today. It resets ' + resetWords(f.reset_at, now) + '.';
  }
  function fetchFacts() {
    try { return fetch('/api/limits', { method: 'GET', credentials: 'same-origin' }).then(function (r) { return r.json(); }).catch(function () { return null; }); } catch (e) { return Promise.resolve(null); }
  }
  // Voice / typed: "what's my limit", "how many searches do I have left", "search limit",
  // "what is my phone limit" (video 5) — never the price limit or the live-voice minutes.
  var ASK = /\b(what('?s| is| are)? (my|the) (daily |search |phone |searching )?limits?|how many (searches|search(es)?) (do i have |have i got |are )?(left|remaining)|(searches|search) (left|remaining)|(search|daily|phone) limit|my limits?\b|limit for (this|my) phone)\b|מגבלת (ה)?חיפוש|כמה חיפושים (נשארו|נשאר)|מה המגבלה/i;
  var NOT = /\b(price|budget|spend|cost of|dollars?|minutes?|voice|talk(ing)? time)\b|מחיר|דקות/i;
  function isAsk(text) { var t = String(text || ''); return ASK.test(t) && !NOT.test(t); }
  function command(text, speak) {
    if (!isAsk(text)) return null;
    var say = function (line) { try { if (speak) speak(line); else if (root.BAIN_APP && root.BAIN_APP.sayNative) root.BAIN_APP.sayNative(line); } catch (e) {} };
    fetchFacts().then(function (f) { say(f && typeof f.left === 'number' ? factsLine(f) : (he() ? 'אני לא מצליחה לבדוק את המגבלה כרגע.' : 'I can\'t check the limit right now.')); });
    return 'limits';
  }
  root.BAIN_LIMITS = { refusedLine: refusedLine, factsLine: factsLine, warnLine: warnLine, resetWords: resetWords, fetchFacts: fetchFacts, isAsk: isAsk, command: command, _KEY: KEY };
})(typeof window !== 'undefined' ? window : globalThis);
