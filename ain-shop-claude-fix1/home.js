/* AIN Shop – index page script (moved out of the page so inline scripts can be refused by the security policy) */
// Build 130 (Dec 21, 2026 — Nati, build 129: "the start button disappears after 1-2 seconds, I cannot activate the app").
// Root cause: build 128 hid this logo screen on a 1.2 s safety timer AND the moment the page was ready, so a blind
// person who had not found it yet lost the one big start button. Now the logo screen IS the start button:
//   - NO timer and NO page-ready hide. It stays until the person taps it (30 s, 5 minutes — it is still there).
//   - The whole screen is one button (role=button, VoiceOver label "AIN Shop. Start", Enter/Space work too).
//   - One tap: the screen goes and listening starts (BAIN_NATIVE_LISTEN.onSplashTap — beep + greeting + listening,
//     in the chosen voice; one tap starts one turn). Inside the iPhone app the native start screen covers this one;
//     its tap calls the same onSplashTap, which also removes this screen (turntalk.js).
//   - Never dead: if the app's scripts never answer the tap, a plain spoken line says what to do.
(function(){var s=document.getElementById('splash');if(!s)return;var done=false,started=false;
function hide(){if(done)return;done=true;s.style.transition='opacity .15s ease';s.style.opacity='0';s.setAttribute('aria-hidden','true');setTimeout(function(){if(s.parentNode)s.remove()},160)}
function listen(){try{var N=window.BAIN_NATIVE_LISTEN;if(N&&N.onSplashTap){started=true;N.onSplashTap();return true}}catch(e){}return false}
function plainFallback(){if(started)return;try{var u=new SpeechSynthesisUtterance('AIN Shop is still loading. Tap the Talk button at the bottom of the screen to start.');window.speechSynthesis.speak(u)}catch(e){}}
function tapped(e){if(e&&e.stopPropagation)e.stopPropagation();if(e&&e.preventDefault&&e.type==='keydown')e.preventDefault();hide();
  // scripts ready: start now (inside the tap, so the browser counts it as the person's own gesture);
  // still loading: start as soon as the page's scripts have run (after every DOMContentLoaded handler).
  if(listen())return;
  function later(){setTimeout(function(){if(!listen())plainFallback()},0)}
  if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',later);else later()}
s.setAttribute('role','button');s.setAttribute('tabindex','0');s.setAttribute('aria-label','AIN Shop. Start');s.setAttribute('aria-hidden','false');
s.addEventListener('click',tapped);
s.addEventListener('keydown',function(e){if(e&&(e.key==='Enter'||e.key===' '))tapped(e)});
window.BAIN_SPLASH={hide:hide,tap:tapped,shown:function(){return !done},maxMs:0};})();
// Build 128 (video 2: the "Before you start" notice walled the screen): once "OK, got it" was tapped
// (or the notice was spoken in a first conversation), it is hidden before the page draws — never again.
(function(){try{if(localStorage.getItem('bain:notice')==='1')document.documentElement.classList.add('noticeSeen')}catch(e){}})();
if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('sw.js').catch(function () {});
