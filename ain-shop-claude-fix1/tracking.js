/* AIN Shop v40 — "Where is my order?" (Nati, Nov 30 2026). When the person has a tracking number (from the store's shipped
   email), AIN Shop reads the carrier's public tracking page on our server (/api/shop/track) and says the status aloud — instead of
   only opening the store's page. A store's own order page is NOT readable (sign-in, or a form with the order number and the email
   used at checkout), so without a tracking number, or when the carrier page cannot be read, it says so plainly and opens the
   store's tracking page (orders.js) — it never invents a status, a date, or a step. Nothing is stored. */
(function (root) {
  'use strict';
  function APP() { return root.BAIN_APP; }
  function ORD() { return root.BAIN_ORDERS; }
  function aiOn() { return !!(root.BAIN_AI && root.BAIN_AI.active()); }
  function say(txt) { if (!txt) return; try { if (root.__AIN_ROUTE_SPEAK) { root.__AIN_ROUTE_SPEAK(txt); if (APP()) APP().announce(txt); return; } } catch (e) {} if (aiOn()) return; if (APP()) { APP().sayNative(txt); APP().announce(txt); } }
  function status(txt) { if (APP()) APP().status(txt); }
  // a tracking number says the carrier (same rules as the server's detectCarrier in _worker.js — keep them in step):
  // 1Z… = UPS, 94… = USPS, 12 or 15 digits = FedEx, 10 digits = DHL
  function detectCarrier(num) {
    var n = String(num || '').replace(/[\s-]/g, '').toUpperCase();
    if (/^1Z[0-9A-Z]{16}$/.test(n)) return 'ups';
    if (/^(94|95|92|93|96)\d{18,20}$/.test(n) || /^\d{22}$/.test(n)) return 'usps';
    if (/^\d{12}$/.test(n) || /^\d{15}$/.test(n)) return 'fedex';
    if (/^\d{10}$/.test(n)) return 'dhl';
    return null;
  }
  // a tracking number in the words: a 1Z… code, or a run of 10+ digits (a phone number is not one — it has 10 or 11 digits
  // and starts with the area code, so a 10-digit run is only taken when "track" words are in the sentence too)
  function numberIn(text) {
    var t = String(text || '');
    var z = t.match(/1Z[0-9A-Z]{16}/i); if (z) return z[0].toUpperCase();
    var runs = t.match(/\d[\d\s-]{9,25}\d/g) || [];
    for (var i = 0; i < runs.length; i++) { var d = runs[i].replace(/[\s-]/g, ''); if (/^\d{12}$/.test(d) || /^\d{15}$/.test(d) || /^\d{20,22}$/.test(d)) return d; }
    return null;
  }
  // the store's tracking page to open when the status cannot be read (orders.js resolve)
  function pageFor(store, item) {
    var O = ORD(); if (!O || !O.resolve) return null;
    var p = O.resolve('track', store, item);
    return p && !p.ask ? p : null;
  }
  // ask the server for the status; always resolves (never rejects) with { found, status, detail, carrier, number } or { found:false, reason, page }
  function check(o) {
    o = o || {};
    var num = String(o.tracking_number || o.number || '').replace(/[\s-]/g, '');
    var page = pageFor(o.store, o.item);
    if (!num) return Promise.resolve({ found: false, reason: 'no_number', page: page });
    return fetch('/api/shop/track', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ tracking_number: num, carrier: o.carrier || detectCarrier(num) || '' }) })
      .then(function (r) { return r.json().catch(function () { return { found: false, reason: 'unreadable' }; }); })
      .catch(function () { return { found: false, reason: 'offline' }; })
      .then(function (j) { j.page = page; return j; });
  }
  // one plain spoken line for any result — found, or the honest reason why not
  function speak(r) {
    if (!r) return 'I could not check the tracking right now.';
    if (r.found) {
      var s = r.status || 'in transit';
      var line = 'Your package is ' + s + '.';
      if (r.detail) line += ' The tracking page says: ' + r.detail + '.';
      return line;
    }
    if (r.reason === 'no_number') return 'I need the tracking number from the store\'s shipped email. It is a long number — say it, or say the store name and I will open its tracking page.';
    if (r.reason === 'unknown_carrier') return 'I don\'t recognise that tracking number, so I can\'t tell which carrier has it. Check the number and say it again, or I can open the store\'s tracking page.';
    if (r.reason === 'offline') return 'I could not reach the tracking page right now — check the connection and try again.';
    return 'I couldn\'t read the tracking page — the store needs you signed in.';
  }
  // Dec 20, 2026 — never open a store by itself: the store's tracking
  // page is OFFERED (orders.js offerOpen → storegate.js); his clear yes
  // or a tap on that store's own button opens it.
  function openPage(r) {
    var O = ORD(); if (!r || !r.page || !O) return;
    try { if (O.offerOpen) O.offerOpen(r.page, { speak: say }); } catch (e) {}
  }
  // typed: "track 1Z999AA10123456784", "where is my order 940011189956...". A tracking number must be in the words;
  // plain "where is my order" (no number) is not ours — it falls through to orders.js, which opens the store page.
  function command(raw) {
    var text = String(raw || '').trim(); if (!text) return null;
    var num = numberIn(text); if (!num) return null;
    var O = ORD(), st = O && O._kind ? O._kind(text.toLowerCase()) : null;
    var store = st && st.key ? st.key : null;
    check({ tracking_number: num, store: store }).then(function (r) {
      var line = speak(r); status(line); say(line);
      if (!r.found) openPage(r);
    });
    return 'track';
  }
  function promptSection() {
    return 'ORDER TRACKING (v40): "Where is my order?" — when the person says a tracking number (from the store\'s shipped email), call order_help with tracking_number and read the status back exactly as returned, in their language, in one or two short sentences. When there is no tracking number, do NOT invent a status or a date: ask for the tracking number, or open the store\'s tracking page (order_help with the store) and say plainly that the store needs them signed in. When the tracking page cannot be read, say so plainly and open the store\'s tracking page — never guess a status, a delivery date, or where the package is.';
  }
  root.BAIN_TRACK = { detectCarrier: detectCarrier, numberIn: numberIn, check: check, speak: speak, openPage: openPage, command: command, promptSection: promptSection };
  if (typeof module !== 'undefined' && module.exports) module.exports = root.BAIN_TRACK;
})(typeof window !== 'undefined' ? window : globalThis);
