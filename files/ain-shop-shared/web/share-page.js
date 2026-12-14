// AIN Shop — family share invite page (/share?code=...).
// The invited person types their name, taps Join, and opens the app —
// the app joins the shared list from the link itself. No inline script:
// the security policy refuses it, so this file is loaded from the page.
(function () {
  'use strict';
  var q = new URLSearchParams(location.search);
  var code = (q.get('code') || '').trim().toUpperCase();
  function $(id) { return document.getElementById(id); }
  function show(id, text) { var e = $(id); if (e) e.textContent = text; }
  if (!code) {
    show('msg', 'This invite link is missing its code. Ask the person who shared it to send it again.');
    var f = $('joinForm');
    if (f) f.hidden = true;
    return;
  }
  show('codeLine', 'Invite code: ' + code);
  $('joinForm').addEventListener('submit', function (e) {
    e.preventDefault();
    var name = ($('name').value || '').trim().slice(0, 60);
    if (!name) { show('msg', 'Type your name first.'); return; }
    show('msg', 'Joining…');
    $('joinBtn').disabled = true;
    fetch('/api/share/join', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ code: code, name: name }) })
      .then(function (r) { return r.json().catch(function () { return { error: 'bad_answer' }; }); })
      .then(function (j) {
        if (!j || j.error) {
          show('msg', 'That didn\'t work — the invite may have expired. Ask for a fresh link.');
          $('joinBtn').disabled = false;
          return;
        }
        show('msg', 'You joined the shared list, ' + name + '.');
        var open = $('openApp');
        open.href = '/?share=' + encodeURIComponent(code) + '&name=' + encodeURIComponent(name);
        open.hidden = false;
      })
      .catch(function () { show('msg', 'No connection right now — try again.'); $('joinBtn').disabled = false; });
  });
})();
