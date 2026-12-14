/* AIN Shop: return to the top and ask "Do you want to continue shopping?"
   (v39, Nati Nov 29: after the app takes the shopper to a store's page to
   pay, coming back does NOT return automatically — they have to scroll all
   the way up and press the big button again).
   When the shopper returns to the app from a store checkout page, the app
   scrolls back to the TOP by itself, lands on the big talk button, and the
   voice asks ONE question: "Do you want to continue shopping?" On yes,
   listening starts and shopping continues as usual. On no, she stays quiet
   on the home screen. The app NEVER asks whether they paid — it cannot see
   the store's page and never knows if they paid.
   Detection uses the existing last-checkout memory (checkout.js remember() /
   lastCo(), 6-hour window) plus a "left for checkout" flag that remember()
   sets when the shopper leaves for the store. A fresh open — no flag, no
   recent checkout — never asks. One question per checkout, never more.
   Own module, same pattern as emptysearch.js: ai.js reads the prompt
   section from here, the yes/no answer comes back through answer_pending,
   and app.js needs nothing new. Everything is kept on this phone only
   (localStorage flags + in-memory pending) and is never shared. */
(function (root) {
  'use strict';

  var LEFT_KEY = 'bain:leftForCheckout';    // the checkout timestamp we left for (set by checkout.js remember())
  var ASKED_KEY = 'bain:continueAskedAt';   // the checkout timestamp we already asked about

  var mem = {};   // in-memory fallback when localStorage is not there (tests, private mode)
  function store() { try { return root.localStorage || null; } catch (e) { return null; } }
  function sget(k) { var s = store(); if (s) { try { return s.getItem(k); } catch (e) { return null; } } return (k in mem) ? mem[k] : null; }
  function sset(k, v) { var s = store(); if (s) { try { s.setItem(k, v); return; } catch (e) {} } mem[k] = v; }
  function sdel(k) { var s = store(); if (s) { try { s.removeItem(k); } catch (e) {} } delete mem[k]; }

  function question() {
    return 'Do you want to continue shopping?';
  }
  // The text sent into the voice call (start/tell) so the AI asks the
  // question in the person's language and waits for the answer.
  function askText() {
    return "The shopper just came back to AIN Shop from the store's payment page. Say exactly this question in the person's language and nothing else: \"Do you want to continue shopping?\" Then wait — their yes or no comes back to answer_pending.";
  }

  var YES = { yes: 1, yeah: 1, yep: 1, yup: 1, sure: 1, ok: 1, okay: 1, correct: 1, right: 1, please: 1, go: 1, ahead: 1, 'go ahead': 1, 'yes please': 1, 'כן': 1, 'בסדר': 1, 'נכון': 1 };
  var NO = { no: 1, nope: 1, nah: 1, not: 1, never: 1, stop: 1, cancel: 1, 'no thanks': 1, 'no thank you': 1, 'not now': 1, "don't": 1, dont: 1, 'לא': 1 };
  function norm(t) {
    return String(t == null ? '' : t).replace(/[''']/g, "'").replace(/[^a-z0-9\u0590-\u05FF\s'-]/g, ' ').replace(/\s+/g, ' ').trim().toLowerCase();
  }
  function parseAnswer(text) {
    var t = norm(text);
    if (!t) return null;
    if (YES[t] || /^yes\b/.test(t) || /\byes please\b/.test(t) || /\bgo ahead\b/.test(t) || t === 'ok' || t === 'okay' || t === 'sure') return 'yes';
    if (NO[t] || /^no\b/.test(t) || /\bno thanks\b/.test(t) || /\bnot now\b/.test(t)) return 'no';
    return null;
  }

  var pending = null;   // { at } or null — one question at a time, in memory only

  function lastCo() {
    try { if (root.BAIN_CO && root.BAIN_CO.lastCo) return root.BAIN_CO.lastCo(); } catch (e) {}
    return null;
  }
  // Should the app ask on this return? A real return from a checkout page:
  // the shopper left for a checkout (flag set by remember()) and that
  // checkout is still the last one (within 6 hours) and we have not asked
  // about it yet. Anything else — fresh open, expired checkout, a different
  // checkout, already asked — returns null.
  function shouldAsk() {
    var lc = lastCo();
    if (!lc || lc.at == null) { sdel(LEFT_KEY); return null; }
    var left = sget(LEFT_KEY);
    if (!left || String(left) !== String(lc.at)) return null;
    var asked = sget(ASKED_KEY);
    if (asked && String(asked) === String(lc.at)) return null;
    return { at: lc.at, store: lc.store || '' };
  }
  function pendingQuestion() {
    return pending ? { at: pending.at } : null;
  }
  function clearPending() { pending = null; return true; }
  // The person's reply to the question. 'yes' / 'no' clears the question;
  // anything else leaves it open (null) and nothing is guessed. A reply
  // only counts for the checkout the question was asked about.
  function handleReply(text) {
    if (!pending) return null;
    var a = parseAnswer(text);
    if (!a) return null;
    var p = pending;
    pending = null;
    if (a === 'yes') return { answer: 'yes', at: p.at };
    return { answer: 'no', at: p.at };
  }

  function scrollToTop() {
    try { if (root.scrollTo) root.scrollTo(0, 0); } catch (e) {}
    try { var d = root.document; if (d) { if (d.documentElement) d.documentElement.scrollTop = 0; if (d.body) d.body.scrollTop = 0; } } catch (e) {}
  }
  function focusTalk() {
    try {
      var d = root.document; if (!d || !d.getElementById) return false;
      var talk = d.getElementById('talk'); if (!talk || !talk.focus) return false;
      try { talk.focus({ preventScroll: true }); } catch (e) { talk.focus(); }
      return true;
    } catch (e) { return false; }
  }

  // The return itself: scroll to the top, land on the big talk button, ask
  // the question once. Returns { asked, via, at } — via is 'tell' when the
  // voice call is already on, 'start' when it is started to ask, 'native'
  // when there is no voice call available and the phone's own voice asks.
  // On yes the caller makes sure listening is on (the call is already on
  // in the tell/start paths); on no the caller stops the call quietly.
  function onReturn(source) {
    // Buy-one-by-one walk (Dec 8, Job 4): a walk in progress owns the
    // return — it speaks the done/next steps itself (every step out
    // loud) instead of asking whether to keep shopping.
    try { if (root.BAIN_BUYWALK && BAIN_BUYWALK.walkReturn) { var w = BAIN_BUYWALK.walkReturn(); if (w && w.handled) return { asked: false, via: 'walk' }; } } catch (e) {}
    var ask = shouldAsk();
    if (!ask) return { asked: false };
    sset(ASKED_KEY, String(ask.at));
    sdel(LEFT_KEY);
    pending = { at: ask.at };
    scrollToTop();
    focusTalk();
    var via = 'native';
    try {
      if (root.BAIN_AI) {
        if (root.BAIN_AI.active && root.BAIN_AI.active()) { root.BAIN_AI.tell(askText()); via = 'tell'; }
        else if (root.BAIN_AI.start) { root.BAIN_AI.start(askText()); via = 'start'; }
      }
    } catch (e) {}
    if (via === 'native') {
      try { if (root.BAIN_APP && root.BAIN_APP.sayNative) root.BAIN_APP.sayNative(question()); } catch (e) {}
    }
    return { asked: true, via: via, at: ask.at };
  }

  var RULE = 'RETURN FROM CHECKOUT — CONTINUE SHOPPING (v39): the shopper just came back to AIN Shop from a store\'s payment page. Say exactly this question in the person\'s language and nothing else: "Do you want to continue shopping?" Then wait — their yes or no comes back to answer_pending. On yes, continue shopping as usual: ask what they are looking for. On no, say nothing more; the conversation ends quietly. Never ask whether they completed the payment — AIN Shop cannot see the store\'s page and never knows if they paid. Ask this question at most once per return.';
  var RULE_PENDING = 'RETURN FROM CHECKOUT — CONTINUE SHOPPING (v39): you already asked "Do you want to continue shopping?" — do not ask it again. Wait for their yes or no (answer_pending). On yes, continue shopping as usual: ask what they are looking for. On no, say nothing more; the conversation ends quietly. Never ask whether they completed the payment — AIN Shop cannot see the store\'s page and never knows if they paid.';
  function promptSection() { return pending ? RULE_PENDING : RULE; }

  function init() {
    try {
      var d = root.document; if (!d || !d.addEventListener) return;
      d.addEventListener('pageshow', function () { onReturn('pageshow'); });
      d.addEventListener('visibilitychange', function () { if (!d.hidden) onReturn('visible'); });
    } catch (e) {}
  }

  var api = { question: question, askText: askText, shouldAsk: shouldAsk, onReturn: onReturn, handleReply: handleReply, pendingQuestion: pendingQuestion, clearPending: clearPending, promptSection: promptSection, LEFT_KEY: LEFT_KEY, ASKED_KEY: ASKED_KEY };
  root.BAIN_RETURN = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  init();
})(typeof window !== 'undefined' ? window : globalThis);
