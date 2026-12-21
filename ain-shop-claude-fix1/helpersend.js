/* AIN Shop — "send this to my helper" by Messages (Phase 3, Dec 21, 2026).
   A blind shopper often checks with a sighted helper (family, a friend,
   a caregiver) before buying. By voice:
     "my helper's number is 313 555 0123"  -> saved on THIS phone only
     "send this to my helper"              -> the first result on screen
     "send number 2 to my helper"          -> that result
     "forget my helper's number"
   It always asks first ("Send … to your helper? Say yes or no.") and on
   yes opens the phone's Messages app with the text already written —
   Messages is where the person presses Send. Nothing is sent by AIN
   Shop, nothing goes to our server, and the store page is NOT opened
   (the never-open-a-store-until-buy rule is untouched: this only puts a
   link in a message draft). The price in the message carries the same
   honest freshness words as the voice ("last seen at", "not confirmed").
   Opening Messages: the iPhone app's openURL message when the wrapper
   supports it (window.AIN_NATIVE_CAPS.openURL), else the sms: link. */
(function (root) {
  'use strict';
  var KEY = 'bain:helper';
  var mem = '';
  var pending = null;   // { item, number, body }
  function ls() { try { return root.localStorage || null; } catch (e) { return null; } }
  function number() { var s = ls(); try { return (s ? s.getItem(KEY) : mem) || ''; } catch (e) { return mem || ''; } }
  function setNumber(n) { var s = ls(); try { if (s) { if (n) s.setItem(KEY, n); else s.removeItem(KEY); } else mem = n || ''; } catch (e) { mem = n || ''; } return n; }

  var DIG = { zero: '0', oh: '0', o: '0', one: '1', two: '2', to: '2', too: '2', three: '3', four: '4', for: '4', five: '5', six: '6', seven: '7', eight: '8', ate: '8', nine: '9' };
  // Spoken or typed number -> digits (7-15 long, an optional leading +), or ''.
  function parseNumber(t) {
    var s = String(t || '').toLowerCase().replace(/double (\w+)/g, '$1 $1');
    var out = '';
    s.split(/[\s,.\-()]+/).forEach(function (w) {
      if (!w) return;
      if (/^\+?\d+$/.test(w)) out += w; else if (DIG[w]) out += DIG[w];
    });
    var plus = out.charAt(0) === '+'; out = out.replace(/\D/g, '');
    return out.length >= 7 && out.length <= 15 ? (plus ? '+' : '') + out : '';
  }
  function last4(n) { return String(n).replace(/\D/g, '').slice(-4).split('').join(' '); }

  var ORD = { one: 1, first: 1, two: 2, second: 2, three: 3, third: 3, four: 4, fourth: 4, five: 5, fifth: 5 };
  // -> {kind:'set', number} | {kind:'forget'} | {kind:'send', index} | null
  function parse(text) {
    var t = String(text || '').toLowerCase().replace(/[’']/g, '').replace(/\s+/g, ' ').trim().replace(/^(please|ok|okay|hey) /, '').replace(/ please$/, '');
    var m = /^(?:my )?helpers? (?:phone )?number is (.+)$/.exec(t) || /^(?:save|set) (?:my )?helpers? (?:phone )?number (?:to |as )?(.+)$/.exec(t);
    if (m) { var n = parseNumber(m[1]); return n ? { kind: 'set', number: n } : { kind: 'set', number: '' }; }
    if (/^(?:forget|delete|remove|clear) (?:my )?helpers? (?:phone )?number$/.test(t)) return { kind: 'forget' };
    m = /^(?:send|text|message) (this|it|that|this one|that one|(?:number|item) (\w+)|the (\w+) one) to my helper(?: by (?:message|text))?$/.exec(t);
    if (m) {
      var w = m[2] || m[3] || '';
      var idx = w ? (ORD[w] || parseInt(w, 10) || 0) : 1;
      return idx >= 1 && idx <= 20 ? { kind: 'send', index: idx } : null;
    }
    return null;
  }

  function priceWords(p) {
    var pt = p && p.price_text ? String(p.price_text).trim() : (p && typeof p.price === 'number' ? '$' + Number(p.price).toFixed(2) : '');
    if (!pt) return 'price not listed';
    var F = root.BAIN_FRESHNESS; return F && F.label ? F.label(p, pt) : pt;
  }
  function itemName(p) { return String((p && (p.short_name || p.title)) || 'this item').replace(/\s+/g, ' ').trim().slice(0, 90); }
  function messageBody(p) {
    var line = 'From AIN Shop: ' + itemName(p) + ', ' + priceWords(p) + (p && p.store ? ' at ' + String(p.store).trim() : '') + '.';
    if (p && p.url) line += ' ' + String(p.url);
    return line + ' Can you check it for me?';
  }
  function smsUrl(num, body) { return 'sms:' + encodeURIComponent(num).replace(/%2B/g, '+') + '&body=' + encodeURIComponent(body); }
  function openMessages(num, body) {
    var url = smsUrl(num, body);
    try {
      var caps = root.AIN_NATIVE_CAPS || {}, m = root.webkit && root.webkit.messageHandlers && root.webkit.messageHandlers.ainNativeListen;
      if (caps.openURL && m && m.postMessage) { m.postMessage({ action: 'openURL', url: url }); return url; }
    } catch (e) {}
    try { if (typeof root.__AIN_TEST_NAV === 'function') { root.__AIN_TEST_NAV(url); return url; } } catch (e2) {}
    try { root.location.href = url; } catch (e3) {}
    return url;
  }

  // results: the list on screen. -> {say} when handled, else null.
  function handle(text, results) {
    try { var FG = root.BAIN_FEATURES; if (FG && !FG.on('helper_send')) return null; } catch (eG) { return null; }   // hidden until its tests pass
    if (pending && Date.now() - pending.at > 60000) pending = null;   // a yes/no only counts within a minute of the question
    if (pending) {
      var y =String(text || '').toLowerCase().replace(/[^a-z ]/g, ' ').replace(/\s+/g, ' ').trim();
      if (/^(yes|yeah|yep|yes please|send it|send|ok send it|sure)$/.test(y)) { var p = pending; pending = null; openMessages(p.number, p.body); return { say: 'Opening Messages with the message written. Press Send when you are ready.', opened: true }; }
      if (/^(no|nope|cancel|dont send it|do not send it|never mind|stop)$/.test(y)) { pending = null; return { say: 'Okay, I did not send it.' }; }
      pending = null;   // something else: a fresh request — fall through
    }
    var c = parse(text); if (!c) return null;
    if (c.kind === 'set') {
      if (!c.number) return { say: "I didn't catch the number. Say: my helper's number is, then the number." };
      setNumber(c.number); return { say: "Saved your helper's number, ending in " + last4(c.number) + '. It stays on this phone.' };
    }
    if (c.kind === 'forget') { setNumber(''); return { say: "Done — I forgot your helper's number." }; }
    var list = Array.isArray(results) ? results : [];
    if (!list.length) return { say: 'There is nothing to send yet. Search for something first, then say send this to my helper.' };
    var num = number();
    if (!num) return { say: "I don't have your helper's number yet. Say: my helper's number is, then the number." };
    var item = list[c.index - 1];
    if (!item) return { say: 'There is no number ' + c.index + ' on the list right now.' };
    pending = { item: item, number: num, body: messageBody(item), at: Date.now() };
    return { say: 'Send ' + itemName(item) + ', ' + priceWords(item) + ', to your helper by message? Say yes or no.', pending: true };
  }

  var api = { parse: parse, parseNumber: parseNumber, handle: handle, messageBody: messageBody, smsUrl: smsUrl, number: number, setNumber: setNumber,
    pending: function () { return pending; }, _reset: function () { pending = null; } };
  root.BAIN_HELPERSEND = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
