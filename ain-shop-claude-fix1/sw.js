/* AIN Shop service worker: the app shell works offline; /api is never cached.
   Test 128 (Dec 21, 2026): version bumped so every phone drops the old
   cache and takes the new shell (install → skipWaiting → activate deletes
   every other cache → clients.claim). SHELL now lists exactly the scripts
   pages/index.html loads (it had fallen ~50 files behind, turntalk.js and
   menu.js included), plus smalltalk.js and voicemode.js. Pages still load
   network-first: the cache is only the offline fallback.
   tests/test-two-options.mjs checks SHELL == the index.html script list.
   Test 129 (Dec 21, 2026): bumped again (native name keeping + recorded-line
   player in the wrapper) — never reuse a 128 cache name.
   Test 130 (Dec 21, 2026): bumped again (start screen stays until tapped,
   whole-word buttons, buy read-back, 3-at-a-time, two-sentence reviews) —
   never reuse a 129 cache name.
   Test 134 (Dec 25, 2026): bumped again (microphone health in the live call,
   michealth.js added to the shell) — never reuse a 133 cache name.
   Test 137 (Dec 27, 2026): bumped again (learn his words slowly, hearlearn.js added
   to the shell) — never reuse a 136 cache name. Round 2 (same day, never uploaded in
   between): limits.js added to the shell under the same unused test137 name.
   Test 138 (Dec 27, 2026): bumped (general rules build) — requestintent.js joins the shell.
   Test 138 round 2 (Dec 28, 2026): bumped again (memory on by default, shared phrase memory,
   privacy page) because round 1 may already have been uploaded to the test site under v40 —
   a phone holding the v40 shell must drop it and fetch the new profilememory.js.
   Test 139 (Dec 28, 2026): bumped (general rules R1-R7) — spokenlines.js joins the shell;
   turntalk.js, ai.js, app.js, requestintent.js, hearing.js changed.
   Test 140 (Dec 28, 2026): bumped (free global search rules + recorded lines) — turntalk.js,
   ai.js, spokenlines.js changed; never reuse a 139 cache name.
   Test 141 (Dec 28, 2026): bumped (the 12 global search rules) — turntalk.js, ai.js,
   pricespeech.js, turnvoice.js changed; never reuse a 140 cache name.
   Test 142 (Dec 29, 2026): bumped (six general rules: main noun, common meaning, normal pack,
   toy age proven, final top check, one score sheet + talk-over answer fix) — spokenlines.js,
   turntalk.js, ai.js, turnvoice.js, bargein.js, voicemode.js changed; never reuse a 141 cache name.
   Test 143 (Dec 29, 2026): bumped (shared search fixes, category rules, honest source failure /
   12 s cap) — spokenlines.js, turntalk.js, ai.js, turnvoice.js, voicemode.js changed; never reuse a 142 cache name.
   Test 146 (Dec 30, 2026): bumped (turn-model failure still searches; comma-free spoken lists split —
   server only) — pages/index.html, voicemode.js (build marker) changed; never reuse a 145 cache name.
   Test 147 (Dec 30, 2026): bumped (store question once / general+Kroger = all stores / old results hidden while asking /
   language changes traced, English default) — app.js, stores.js, turntalk.js, vcmd.js, voicechoice.js, ai.js, phonetrace.js,
   voicemode.js, pages/index.html changed; never reuse a 146 cache name. */
var V = 'ainshop-v51-test148';
var SHELL = ['./', 'styles.css', 'manifest.webmanifest', 'icons/icon-192.png', 'icons/apple-touch-icon.png', 'icons/logo-512.png', 'icons/splash.png',
  'boot.js', 'home.js', 'i18n.js', 'textkit.js', 'feature-gate.js', 'featuregate.js', 'freshness.js', 'voiceprefs.js', 'voicelines.js', 'lineuse.js', 'spokenlines.js', 'helpersend.js', 'storegate.js',
  'app.js', 'checkout.js', 'intent.js', 'stores.js', 'history.js', 'watchlist.js', 'conversation.js', 'name.js', 'favorites.js', 'excludedstores.js', 'voicechoice.js',
  'wakeword.js', 'pricespeech.js', 'shoppinglist.js', 'reorder.js', 'dealssummary.js', 'shelves.js', 'langfallback.js', 'feedback.js', 'roundup.js', 'teaching.js',
  'corrections.js', 'location.js', 'barcode.js', 'orders.js', 'noisegate.js', 'show.js', 'miniplayer.js', 'callpause.js', 'reviews.js', 'coupons.js', 'storecall.js',
  'pricehistory.js', 'storeinfo.js', 'returns.js', 'sizes.js', 'memory.js', 'profilememory.js', 'usage.js', 'answers.js', 'emptysearch.js', 'returntop.js', 'koshersymbols.js', 'requestintent.js', 'savings.js',
  'ratings.js', 'push.js', 'runninglow.js', 'buywalk.js', 'sharelist.js', 'beeps.js', 'cues.js', 'wave.js', 'waitsound.js', 'bargein.js', 'wholeitem.js', 'hearvocab.js', 'hearing.js', 'hearlearn.js', 'limits.js', 'pricelimit.js', 'tracking.js', 'checkoutsteps.js', 'tour.js', 'reminders.js',
  'smalltalk.js', 'voicemode.js', 'phonetrace.js', 'commands.js', 'michealth.js', 'ai.js', 'turntalk.js', 'pay.js', 'legal-common.js', 'vcmd-i18n.js', 'vcmd.js', 'menu.js', 'siri.js'];
self.addEventListener('install', function (e) { e.waitUntil(caches.open(V).then(function (c) { return c.addAll(SHELL); }).then(function () { return self.skipWaiting(); })); });
self.addEventListener('activate', function (e) { e.waitUntil(caches.keys().then(function (ks) { return Promise.all(ks.filter(function (k) { return k !== V; }).map(function (k) { return caches.delete(k); })); }).then(function () { return self.clients.claim(); })); });
self.addEventListener('fetch', function (e) {
  var u = new URL(e.request.url);
  if (e.request.method !== 'GET' || u.origin !== location.origin || u.pathname.indexOf('/api/') === 0 || u.pathname.indexOf('/admin') === 0) return;
  e.respondWith(caches.open(V).then(function (c) {
    return fetch(e.request).then(function (r) { if (r && r.ok) c.put(e.request, r.clone()); return r; })
      .catch(function () { return c.match(e.request, { ignoreSearch: true }).then(function (hit) { return hit || c.match('./'); }); });
  }));
});
