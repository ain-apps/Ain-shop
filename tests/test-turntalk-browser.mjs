// Real-browser test for site/turntalk.js — runs the actual page code in
// headless Chromium (real DOM, real timers, real fetch) with controllable
// fake speech recognition / speechSynthesis / wrapper bridge.
// Run: node tests/test-turntalk-browser.mjs [bug|fixed]
//   bug   — expectations for the PRE-fix code: dead recognition sits
//           silent until the idle timer and never falls back (reproduces
//           the Dec 3 11:48 video bug). Against fixed code the dead-bug
//           expectations fail by design — the watchdog speaks the
//           handover and falls back instead.
//   fixed — expectations after the watchdog + native-listener fix,
//           with the native listener primary inside the app (the web
//           listener is only the fallback; web-path scenarios delete
//           the bridge so they test the Safari path).
// Requires /opt/meta-chromium/chrome.
//
// The page is loaded as a single self-contained data: URL (harness HTML
// with site/intent.js and site/turntalk.js inlined; /api/ai/turn is
// stubbed in-page by the harness) because headless Chrome in this
// environment blocks navigation to local servers
// (ERR_BLOCKED_BY_LOCAL_NETWORK_ACCESS_CHECKS), and the Hatch Chromium
// build refuses to start at all without a WebGL domain policy file
// (see POLICY_FILE below — the page never uses WebGL; the file just
// has to be valid).
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { spawn } from 'child_process';

const dir = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(dir, '..');
const mode = process.argv[2] || 'bug';
const CHROME = '/opt/meta-chromium/chrome';

let pass = 0, fail = 0;
function check(name, cond, extra) {
  if (cond) { pass++; console.log('PASS ' + name); }
  else { fail++; console.log('FAIL ' + name + (extra ? ' — ' + extra : '')); }
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// ---- build the self-contained harness page ----
function buildHarnessPage() {
  let html = fs.readFileSync(path.join(root, 'tests/turntalk-browser-harness.html'), 'utf8');
  const intent = fs.readFileSync(path.join(root, 'site/intent.js'), 'utf8');
  const turntalk = fs.readFileSync(path.join(root, 'site/turntalk.js'), 'utf8');
  if (intent.includes('</script') || turntalk.includes('</script')) throw new Error('refusing to inline: script contains </script');
  html = html.replace('<script src="/site/intent.js"></script>', '<script>\n' + intent + '\n</script>');
  html = html.replace('<script src="/site/turntalk.js"></script>', '<script>\n' + turntalk + '\n</script>');
  return 'data:text/html;base64,' + Buffer.from(html, 'utf8').toString('base64');
}

// ---- launch chrome ----
const userDir = '/tmp/chrome-turntalk-' + Date.now();
// Hatch build needs a WebGL domain policy to start at all (the test page
// never uses WebGL — the file just has to be valid). Policy file:
// first line "hatch-webgl-allowed-domains-v1", then one registrable
// domain per line, trailing newline. Verified with:
//   chrome --hatch-webgl-allowed-domains-file=... --hatch-webgl-allowed-domains-sha256=... --hatch-validate-webgl-allowed-domains --version
const POLICY_FILE = '/tmp/webgl-policy.json';
const POLICY_SHA = 'c5c85869591ff8b3491450f49cfd62912c6dd41e5cecada4e831191d3185035e';
const chrome = spawn(CHROME, ['--headless=new', '--no-sandbox', '--disable-gpu', '--hatch-webgl-allowed-domains-file=' + POLICY_FILE, '--hatch-webgl-allowed-domains-sha256=' + POLICY_SHA, '--remote-debugging-port=9333', '--user-data-dir=' + userDir, 'about:blank'], { stdio: 'ignore' });
async function waitForDebugger() {
  for (let i = 0; i < 50; i++) {
    try {
      const r = await fetch('http://127.0.0.1:9333/json/list');
      const list = await r.json();
      const page = list.find((t) => t.type === 'page');
      if (page) return page.webSocketDebuggerUrl;
    } catch (e) {}
    await sleep(200);
  }
  throw new Error('chrome debugger did not come up');
}
const wsUrl = await waitForDebugger();
const ws = new WebSocket(wsUrl);
await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
let nextId = 1;
const pending = new Map();
const exceptions = [];
ws.onmessage = (ev) => {
  const m = JSON.parse(ev.data);
  if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); }
  if (m.method === 'Runtime.exceptionThrown') exceptions.push(m.params.exceptionDetails && m.params.exceptionDetails.text || JSON.stringify(m.params).slice(0, 300));
  if (m.method === 'Runtime.consoleAPICalled' && m.params.type === 'error') exceptions.push('console.error: ' + JSON.stringify(m.params.args).slice(0, 300));
};
function send(method, params) {
  return new Promise((resolve) => {
    const id = nextId++;
    pending.set(id, resolve);
    ws.send(JSON.stringify({ id, method, params: params || {} }));
  });
}
async function evalJs(expr) {
  const r = await send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true });
  if (r.result && r.result.exceptionDetails) throw new Error('page eval failed: ' + JSON.stringify(r.result.exceptionDetails).slice(0, 400));
  return r.result && r.result.result ? r.result.result.value : undefined;
}
await send('Page.enable');
await send('Runtime.enable');

async function loadHarness() {
  await send('Page.navigate', { url: buildHarnessPage() });
  for (let i = 0; i < 50; i++) {
    try { if (await evalJs('!!(window.BAIN_TURNTALK && window.BAIN_INTENT)')) return; } catch (e) {}
    await sleep(200);
  }
  throw new Error('harness did not load');
}
async function state() { return evalJs('window.__state()'); }
async function turnLog() { return evalJs('window.__turnLog.slice()'); }
async function clickTalk() { await evalJs("document.getElementById('talkBtn').click()"); }

// ---- scenarios ----
async function scenarioWorkingFlow() {
  console.log('\n--- working flow: tap, speak, search runs, answer spoken ---');
  await loadHarness();
  await evalJs("delete window.webkit.messageHandlers.ainNativeListen;"); // Safari path: no wrapper bridge
  await evalJs("window.__recogMode = 'working'");
  await clickTalk();
  await sleep(300);
  let s = await state();
  check('working: label shows Listening after tap', s.label.indexOf('Listening') === 0, s.label);
  check('working: prime spoken is the real word Ready', s.spoken.length === 1 && s.spoken[0].text === 'Ready' && s.spoken[0].volume === 0, JSON.stringify(s.spoken));
  await evalJs("window.__fireResult('red', false)");
  await sleep(200);
  s = await state();
  check('working: interim transcript shows while speaking', s.heard === 'red', s.heard);
  await evalJs("window.__fireResult('red shoes', true)");
  await sleep(1500);
  s = await state();
  check('working: search result renders on screen', s.rendered.indexOf('Red Wing Classic Moc') >= 0, JSON.stringify(s.rendered));
  check('working: spoken answer is handed to the voice', s.said.length >= 1 && s.said[0].indexOf('Red Wing') >= 0, JSON.stringify(s.said));
  const tl = await turnLog();
  check('working: turn was posted to the server', tl.indexOf('red shoes') >= 0, JSON.stringify(tl));
  check('working: session stays on after the turn', s.active === true);
  await evalJs("window.__fireResult('stop', true)");
  await sleep(2000);
  s = await state();
  check('working: "stop" speaks Goodbye and ends the session', s.said.some((x) => x.indexOf('Goodbye') === 0) && s.active === false, JSON.stringify(s.said) + ' active=' + s.active);
}

async function scenarioCommands() {
  console.log('\n--- voice commands: help and speed ---');
  await loadHarness();
  await evalJs("delete window.webkit.messageHandlers.ainNativeListen;"); // Safari path: no wrapper bridge
  await evalJs("window.__recogMode = 'working'");
  await clickTalk();
  await sleep(300);
  await evalJs("window.__fireResult('help', true)");
  await sleep(1200);
  let s = await state();
  check('command: "help" is answered out loud', s.said.some((x) => x.indexOf('Say what you want to buy') === 0), JSON.stringify(s.said));
  await evalJs("window.__fireResult('talk faster', true)");
  await sleep(500);
  s = await state();
  check('command: "talk faster" answers with the speed message', s.said.some((x) => x.indexOf('Speaking fast') >= 0), JSON.stringify(s.said));
  const tl = await turnLog();
  check('command: speed change does not post a turn', tl.indexOf('talk faster') < 0, JSON.stringify(tl));
}

async function scenarioDeadBug() {
  console.log('\n--- DEAD recognition (bug repro): tap, say nothing heard, 19 s ---');
  await loadHarness();
  await evalJs("delete window.webkit.messageHandlers.ainNativeListen;"); // web path only: the bug is the web listener
  await evalJs("window.__recogMode = 'dead'");
  await clickTalk();
  await sleep(10000);
  let s = await state();
  const tl1 = await turnLog();
  check('dead/bug: still listening at 10 s', s.active === true, 'active=' + s.active);
  check('dead/bug: no turn posted by 10 s', tl1.length === 0, JSON.stringify(tl1));
  check('dead/bug: nothing spoken by 10 s (no answer, no handover)', s.said.length === 0, JSON.stringify(s.said));
  check('dead/bug: no fallback to the live call by 10 s', s.origToggleCalls === 0, 'calls=' + s.origToggleCalls);
  await sleep(9000);
  s = await state();
  check('dead/bug: session ends silently at the 18 s idle stop', s.active === false, 'active=' + s.active);
  check('dead/bug: still nothing spoken and no fallback after the stop', s.said.length === 0 && s.origToggleCalls === 0, JSON.stringify(s.said) + ' calls=' + s.origToggleCalls);
}

async function scenarioAbortBug() {
  console.log('\n--- ABORT recognition (bug repro): session ends at once, restarts forever ---');
  await loadHarness();
  await evalJs("delete window.webkit.messageHandlers.ainNativeListen;"); // web path only
  await evalJs("window.__recogMode = 'abort-on-start'");
  await clickTalk();
  await sleep(5000);
  let s = await state();
  const starts = s.recogLog.filter((x) => x === 'start').length;
  check('abort/bug: recognition restarts again and again', starts >= 3, 'starts=' + starts);
  check('abort/bug: still listening with nothing heard', s.active === true && s.said.length === 0, 'active=' + s.active + ' said=' + JSON.stringify(s.said));
  const tl = await turnLog();
  check('abort/bug: no turn posted, no fallback', tl.length === 0 && s.origToggleCalls === 0, JSON.stringify(tl));
}

async function scenarioNativePrimary() {
  console.log('\n--- FIXED: tap goes straight to the phone\'s own listener (native primary) ---');
  await loadHarness();
  await evalJs("window.__recogMode = 'dead'; window.__nativeMode = 'working'"); // bridge present: the app
  await clickTalk();
  await sleep(300);
  let s = await state();
  check('native-primary: tap starts the native listener at once', s.nativeMsgs.some((m) => m.action === 'start'), JSON.stringify(s.nativeMsgs));
  check('native-primary: no web recognition session starts', !s.recogLog.includes('start'), JSON.stringify(s.recogLog));
  check('native-primary: prime spoken is the real word Ready', s.spoken.length === 1 && s.spoken[0].text === 'Ready' && s.spoken[0].volume === 0, JSON.stringify(s.spoken));
  const mode = await evalJs("window.BAIN_NATIVE_LISTEN.onStatus()");
  check('native-primary: session runs on the native listener', mode && mode.mode === 'native' && mode.active === true, JSON.stringify(mode));
  await evalJs("window.__fireNativeResult('red shoes', true)");
  await sleep(1500);
  s = await state();
  check('native-primary: native transcript runs the search and speaks the answer', s.rendered.indexOf('Red Wing Classic Moc') >= 0 && s.said.some((x) => x.indexOf('Red Wing') >= 0), JSON.stringify(s.rendered) + ' said=' + JSON.stringify(s.said));
  check('native-primary: session stays on after the turn', s.active === true);
}

async function scenarioDeadNative() {
  console.log('\n--- FIXED: native listener starts but stays silent -> watchdog -> live call ---');
  await loadHarness();
  await evalJs("window.__recogMode = 'dead'; window.__nativeMode = 'dead'"); // bridge present: the app
  await clickTalk();
  await sleep(300);
  let s = await state();
  check('dead/native: tap starts the native listener at once (no 10 s wait)', s.nativeMsgs.some((m) => m.action === 'start'), JSON.stringify(s.nativeMsgs));
  check('dead/native: no web recognition session starts', !s.recogLog.includes('start'), JSON.stringify(s.recogLog));
  await sleep(11500); // watchdog (10 s) + margin
  s = await state();
  check('dead/native: silent native listener is handed over out loud', s.said.some((x) => x.indexOf('live voice call') >= 0), JSON.stringify(s.said));
  check('dead/native: session is over (handed to the call)', s.active === false, 'active=' + s.active);
  await sleep(2000);
  s = await state();
  check('dead/native: falls back to the live call', s.origToggleCalls >= 1, 'calls=' + s.origToggleCalls);
}

async function scenarioDeadNoBridge() {
  console.log('\n--- FIXED: dead web recognition, no native bridge -> live call ---');
  await loadHarness();
  await evalJs("window.__recogMode = 'dead'; delete window.webkit.messageHandlers.ainNativeListen;");
  await clickTalk();
  await sleep(11500);
  let s = await state();
  check('dead/nolive: handover is spoken out loud', s.said.some((x) => x.indexOf("can't hear you") >= 0 || x.indexOf('live voice call') >= 0), JSON.stringify(s.said));
  await sleep(2000);
  s = await state();
  check('dead/nolive: falls back to the live call', s.origToggleCalls >= 1, 'calls=' + s.origToggleCalls);
  check('dead/nolive: session is over (handed to the call)', s.active === false, 'active=' + s.active);
}

async function scenarioWatchdogAlive() {
  console.log('\n--- FIXED: watchdog does NOT fire while recognition is alive ---');
  await loadHarness();
  await evalJs("delete window.webkit.messageHandlers.ainNativeListen;"); // web path: the watchdog guards it
  await evalJs("window.__recogMode = 'working'");
  await clickTalk();
  await sleep(3000);
  await evalJs("window.__fireResult('red', false)");
  await sleep(9000); // past the 10 s watchdog point
  const s = await state();
  check('watchdog-alive: still on the web path after 12 s', s.active === true && s.nativeMsgs.length === 0 && s.origToggleCalls === 0, 'active=' + s.active + ' native=' + JSON.stringify(s.nativeMsgs) + ' calls=' + s.origToggleCalls);
}

async function scenarioNativeError() {
  console.log('\n--- FIXED: native listener errors -> web fallback -> watchdog -> live call ---');
  await loadHarness();
  await evalJs("window.__recogMode = 'dead'; window.__nativeMode = 'working'"); // bridge present: the app
  await clickTalk();
  await sleep(300);
  let s = await state();
  check('native-error: tap starts the native listener at once', s.nativeMsgs.some((m) => m.action === 'start'), JSON.stringify(s.nativeMsgs));
  await evalJs("window.__fireNativeError('denied')");
  await sleep(500);
  s = await state();
  check('native-error: falls back to the web listener right away', s.recogLog.includes('start'), JSON.stringify(s.recogLog));
  check('native-error: session is still on (web), not stopped', s.active === true, 'active=' + s.active);
  await sleep(11500); // web watchdog (10 s) + margin
  s = await state();
  check('native-error: silent web fallback is handed over out loud', s.said.some((x) => x.indexOf('live voice call') >= 0), JSON.stringify(s.said));
  await sleep(2000);
  s = await state();
  check('native-error: falls back to the live call', s.origToggleCalls >= 1, 'calls=' + s.origToggleCalls);
}

try {
  if (mode === 'bug') {
    await scenarioWorkingFlow();
    await scenarioCommands();
    await scenarioDeadBug();
    await scenarioAbortBug();
  } else {
    await scenarioWorkingFlow();
    await scenarioCommands();
    await scenarioNativePrimary();
    await scenarioDeadNative();
    await scenarioDeadNoBridge();
    await scenarioWatchdogAlive();
    await scenarioNativeError();
  }
} catch (e) {
  fail++;
  console.log('FAIL runner error — ' + (e && e.message || e));
}
console.log('\npage exceptions: ' + (exceptions.length ? exceptions.join(' | ') : 'none'));
console.log('\n' + pass + ' passed, ' + fail + ' failed');
ws.close();
chrome.kill();
try { fs.rmSync(userDir, { recursive: true, force: true }); } catch (e) {}
process.exit(fail || exceptions.length ? 1 : 0);
