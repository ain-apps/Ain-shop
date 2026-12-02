/* AIN Shop v40 — checkout read aloud (Nati, Nov 30 2026). When the person is about to pay on a store's site, she reads each
   checkout step aloud from the checkout facts the store page itself gave (checkout.js BAIN_CO.current / lastCo): the item and
   store, the price and the total, shipping as the store page says it, delivery, the returns window — then what the store will
   ask for (address, then payment) and that she will NOT pay anything until the person says so. A fact the store page does not
   say is said as "the store page doesn't say" — never estimated, never invented. Nothing is stored. */
(function (root) {
  'use strict';
  function APP() { return root.BAIN_APP; }
  function CO() { return root.BAIN_CO; }
  function aiOn() { return !!(root.BAIN_AI && root.BAIN_AI.active()); }
  function say(txt) { if (!txt || aiOn()) return; if (APP()) { APP().sayNative(txt); APP().announce(txt); } }
  function fmt(price, cur) {
    if (price == null) return null;
    try { return new Intl.NumberFormat('en-US', { style: 'currency', currency: cur || 'USD' }).format(price); } catch (e) { return (cur || '$') + ' ' + price; }
  }
  // the checkout facts to read: the current checkout (or the one we just left for, within 6 hours) — null when there is none
  function info() {
    var C = CO(); if (!C) return null;
    var cur = C.current ? C.current() : null;
    if (cur && cur.info && !cur.error) return cur.info;
    var lc = C.lastCo ? C.lastCo() : null;
    if (lc) return { title: lc.title, store: lc.store, path: lc.path };
    return null;
  }
  // the steps, in order, as plain lines — only facts the store page gave; anything missing is said as not said
  function steps(f) {
    f = f || info(); if (!f) return null;
    var out = [];
    out.push('You are buying ' + (f.title || 'this item') + (f.store ? ' from ' + f.store : '') + '.');
    var price = fmt(f.price, f.currency), total = fmt(f.total != null ? f.total : (f.price != null ? f.price * (f.quantity || 1) : null), f.currency);
    if (price) out.push('Price: ' + price + (f.quantity > 1 ? ' each, ' + f.quantity + ' of them' : '') + (total && total !== price ? ', ' + total + ' altogether' : '') + '.');
    else out.push('The store page doesn\'t say the price.');
    if (f.shipping && f.shipping.text) out.push('Shipping: ' + f.shipping.text + '.');
    else out.push('The store page doesn\'t say about shipping.');
    if (f.delivery && f.delivery.text) out.push('Delivery: ' + f.delivery.text + '.');
    if (f.returns && f.returns.text) out.push('Returns: ' + f.returns.text + '.');
    else out.push('The store page doesn\'t say about returns.');
    out.push('Next the store will ask for your delivery address, then your payment. Check the total before you pay — I will not pay anything until you say so.');
    out.push('Say "take me to checkout" when you\'re ready.');
    return out;
  }
  function text(f) { var s = steps(f); return s ? s.join(' ') : null; }
  function speak(f) { var t = text(f); if (!t) { say('There is no checkout open right now. Pick an item and say buy, and I will read the checkout steps before you pay.'); return null; } say(t); return t; }
  // typed: "read the checkout steps", "what are the checkout steps", "read the steps"
  function command(raw) {
    var text0 = String(raw || '').toLowerCase().replace(/\s+/g, ' ').trim(); if (!text0) return null;
    if (!/checkout/.test(text0) && !/read (the )?steps/.test(text0)) return null;
    if (!/steps?|read|what/.test(text0)) return null;
    if (!/checkout/.test(text0) && !/steps/.test(text0)) return null;
    speak();
    return 'checkout_steps';
  }
  function promptSection() {
    return 'CHECKOUT READ-ALOUD (v40): before the person pays on a store site, read the checkout steps aloud with checkout_steps: the item and store, the price and the total, shipping as the store page says it, delivery, the returns window — then that the store will ask for the delivery address and then payment, and that you will NOT pay anything until they say so. A fact the store page does not say must be said as "the store page doesn\'t say" — never estimate a price, shipping cost, delivery time, or return window. After reading the steps, ask if they want to go to checkout; never open the store checkout page until they say yes.';
  }
  root.BAIN_COSTEPS = { info: info, steps: steps, text: text, speak: speak, command: command, promptSection: promptSection, _fmt: fmt };
  if (typeof module !== 'undefined' && module.exports) module.exports = root.BAIN_COSTEPS;
})(typeof window !== 'undefined' ? window : globalThis);
