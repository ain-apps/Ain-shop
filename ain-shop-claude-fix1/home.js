/* AIN Shop – index page script (moved out of the page so inline scripts can be refused by the security policy) */
// v24 (Nati, Nov 1: "respond quicker"): the splash goes the moment the page is ready (was a fixed 1.6 s + 0.55 s fade, ~2.3 s per open).
// Build 128 (Dec 21 video: logo ~8 s): the safety net is now 1.2 s (was 1.6 s), so the web logo never stays longer than that,
// even while the big scripts are still loading. Tapping the logo skips straight to the main screen AND starts listening
// (the same path the iPhone wrapper's own logo tap uses: BAIN_NATIVE_LISTEN.onSplashTap — one tap starts one turn).
(function(){var s=document.getElementById('splash');if(!s)return;var done=false;
var SPLASH_MAX_MS=1200;
function hide(){if(done)return;done=true;s.style.transition='opacity .15s ease';s.style.opacity='0';setTimeout(function(){if(s.parentNode)s.remove()},160)}
function listen(){try{var N=window.BAIN_NATIVE_LISTEN;if(N&&N.onSplashTap){N.onSplashTap();return true}}catch(e){}return false}
function tapped(e){if(e&&e.stopPropagation)e.stopPropagation();hide();
  // scripts ready: start now (inside the tap, so the browser counts it as the person's own gesture);
  // still loading: start as soon as the page's scripts have run (after every DOMContentLoaded handler).
  if(listen())return;if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',function(){setTimeout(listen,0)});else setTimeout(listen,0)}
s.addEventListener('click',tapped);
if(document.readyState!=='loading')hide();else document.addEventListener('DOMContentLoaded',hide);setTimeout(hide,SPLASH_MAX_MS);
window.BAIN_SPLASH={hide:hide,tap:tapped,maxMs:SPLASH_MAX_MS};})();
// Build 128 (video 2: the "Before you start" notice walled the screen): once "OK, got it" was tapped
// (or the notice was spoken in a first conversation), it is hidden before the page draws — never again.
(function(){try{if(localStorage.getItem('bain:notice')==='1')document.documentElement.classList.add('noticeSeen')}catch(e){}})();
if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('sw.js').catch(function () {});
