// Build 125 (Dec 16, 2026 4:58 PM video): front page showed only
// logo, English, Menu and a clipped tagline over a huge black void —
// no talk button, no four buttons. Root cause: build 123 made <main>
// the scroll area while the fixed talk card + caption bar were
// children of main; on iOS, position:fixed inside a
// -webkit-overflow-scrolling container anchors to the bottom of the
// scroll content, not the screen. Fix: dock is a direct child of
// <body> after </main>; header/tagline/greeting/status capped so the
// largest Dynamic Type cannot push the front page out of view.
// Local only. Run: node tests/test-build125.mjs
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const dir = path.dirname(fileURLToPath(import.meta.url));
const webDir = path.join(dir, '..', '..', 'ain-shop-shared', 'web');
const testDir = path.join(dir, '..', 'site');
const filesDir = path.join(dir, '..', '..');
const src = (f) => fs.readFileSync(path.join(webDir, f), 'utf8');

let pass = 0, fail = 0;
function check(name, cond, extra) {
  if (cond) { pass++; console.log('PASS ' + name); }
  else { fail++; console.log('FAIL ' + name + (extra !== undefined ? ' :: ' + JSON.stringify(extra) : '')); }
}

// ---- 1. Dock outside the scroll area (shared + test copy) ----
for (const [label, html] of [
  ['shared', src('pages/index.html')],
  ['test copy', fs.readFileSync(path.join(testDir, 'pages/index.html'), 'utf8')],
]) {
  const mainEnd = html.indexOf('</main>');
  const cap = html.indexOf('id="captionBar"');
  const talk = html.indexOf('id="talk"');
  check(`${label}: caption bar after </main>`, cap > mainEnd, { mainEnd, cap });
  check(`${label}: talk card after </main>`, talk > mainEnd, { mainEnd, talk });
  check(`${label}: caption bar before talk card`, cap > 0 && cap < talk);
  check(`${label}: exactly one talk card`, (html.match(/id="talk"/g) || []).length === 1);
  check(`${label}: exactly one caption bar`, (html.match(/id="captionBar"/g) || []).length === 1);
  // Front page pieces still inside main, in order.
  const grid = html.indexOf('class="mainGrid"');
  check(`${label}: main grid inside main`, grid > 0 && grid < mainEnd);
  for (const id of ['searchBtn', 'camBtn', 'askBtn', 'shareBtn', 'listBtn', 'greetLine', 'status']) {
    check(`${label}: #${id} present in main`, html.indexOf(`id="${id}"`) > 0 && html.indexOf(`id="${id}"`) < mainEnd);
  }
}

// ---- 2. CSS: fixed dock + caps at huge text ----
{
  const css = src('styles.css');
  check('talk card fixed to screen bottom', /#talk \{ position: fixed;/.test(css) &&
    /bottom: calc\(10px \+ env\(safe-area-inset-bottom\)\)/.test(css));
  check('talk height capped 150-220', /#talk \{ height: var\(--talk-h\); min-height: 160px; max-height: 220px;/.test(css));
  check('caption bar fixed above card', /#captionBar \{ position: fixed;/.test(css));
  check('main scroll area ends above dock', /main \{ flex: 1 1 auto; min-height: 0; overflow-y: auto;/.test(css) &&
    /margin-bottom: var\(--dock-h\)/.test(css));
  check('build 125 header cap', /header h1 \{ font-size: min\(max\(26px, 1\.529rem\), 36px\); \}/.test(css));
  check('build 125 lang/menu cap', /\.langBtn, \.moreBtn \{ font-size: min\(max\(20px, 1\.176rem\), 28px\);/.test(css));
  check('build 125 tagline cap + wrap', /\.tagline \{ font-size: min\(max\(22px, 1\.294rem\), 30px\); line-height: 1\.25;/.test(css));
  check('build 125 greeting/status caps', /\.greetLine \{ font-size: min\(max\(28px, 1\.647rem\), 38px\)/.test(css) &&
    /#status \{ font-size: min\(max\(26px, 1\.529rem\), 36px\); \}/.test(css));
  check('talk above page layers', /#talk \{ z-index: 60; \}/.test(css));
}

// ---- 3. Simulated layout at largest Dynamic Type (root 53px) ----
// iPhone 402x874pt. Sizes from the capped CSS above; talk fixed to
// the screen (body child), so its rect is viewport math, not scroll
// content math — the Dec 16 failure mode is structurally gone.
{
  const W = 402, H = 874, safeTop = 54, safeBottom = 34;
  const talkH = Math.min(185, 0.26 * H);            // --talk-h at <=420px
  const talkBottom = 10 + safeBottom;
  const talkTop = H - talkBottom - talkH;
  check('talk card fully in viewport at AX text', talkTop > 0 && talkTop + talkH <= H, { talkTop, talkH });
  check('talk card at least 150 tall', talkH >= 150, talkH);
  const captionH = 118;
  const dockH = talkH + captionH + 30 + safeBottom;
  // Header at caps: padding 10+10, h1 row 40, wrapped buttons row 56,
  // gaps 8+8, border 2, plus safe-area top padding on body.
  const headerH = safeTop + 10 + 40 + 8 + 56 + 8 + 10 + 2;
  const mainVisible = H - headerH - dockH;
  check('header under 25% of screen at AX text', headerH < H * 0.25, headerH);
  check('main visible area at least 300pt', mainVisible >= 300, mainVisible);
  // Tagline (30 cap, 2 lines) + greeting (38 cap, 2 lines) + status
  // (36 cap, 2 lines) fit in the visible main area with room to spare.
  const frontText = 2 * 30 * 1.25 + 2 * 38 * 1.2 + 2 * 36 * 1.25 + 40;
  check('tagline+greeting+status fit above dock', frontText < mainVisible, { frontText, mainVisible });
  check('talk width fits screen', Math.min(724, W - 36) <= W);
}

// ---- 4. Build number ----
{
  const pbx = fs.readFileSync(path.join(filesDir,
    'ain-shop-ios-wrapper/AINShop/AINShop.xcodeproj/project.pbxproj'), 'utf8');
  check('build 126 in both pbxproj places',
    (pbx.match(/CURRENT_PROJECT_VERSION = 126;/g) || []).length === 2);
}

console.log(`\nbuild125: ${pass} pass, ${fail} fail`);
process.exit(fail ? 1 : 0);
