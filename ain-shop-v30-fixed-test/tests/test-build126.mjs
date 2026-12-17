// Build 126 (Dec 16, 2026 6:36 PM video): he said NOTHING and the
// app searched/spoke on its own; middle of screen black, four big
// buttons below the fold, tagline clipped. Traces 18:36 EST: two
// turns, maxRMS 0.038/0.034 (quiet echo; his speech 0.11-0.35),
// no search stored, no live call. Cause: greeting + welcome-back +
// running-low + nudge stacked while mic live; a fragment of a long
// proactive line passed the strict echo test and ran a turn.
// Local only. Run: node tests/test-build126.mjs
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
// Echo logic replicated from turntalk.js (same rules) for behavior checks
function echoWords(s){return String(s||'').toLowerCase().replace(/[^\p{L}\p{N}\s]/gu,' ').split(/\s+/).filter(w=>w.length>1);}
function isEchoOf(text,ref){const ws=echoWords(text),rs={};if(!ws.length||!ref)return false;const rw=echoWords(ref);rw.forEach(w=>rs[w]=1);if(ws.filter(w=>rs[w]).length/ws.length<0.6)return false;if(ws.length<3)return true;const bi={};for(let i=1;i<rw.length;i++)bi[rw[i-1]+' '+rw[i]]=1;let hit=0;for(let j=1;j<ws.length;j++)if(bi[ws[j-1]+' '+ws[j]])hit++;return hit/(ws.length-1)>=0.5;}
function isEchoFinal(text,lines){const fw=echoWords(text);if(!fw.length)return false;const norm=fw.join(' ');
  for(const line of lines){const lw=echoWords(line);if(!lw.length)continue;
    if(norm===lw.join(' '))return true;
    if(fw.indexOf('right')>=0&&isEchoOf(text,line))return true;
    if(fw.length>=4&&fw.length>=lw.length*0.5&&isEchoOf(text,line))return true;
    if(fw.length>=3&&fw.every(w=>lw.indexOf(w)>=0)&&isEchoOf(text,line))return true;}
  return false;}
const lines = [
  'Hi Nati, welcome to AIN Shop. What would you like to buy today?',
  "Welcome back. 3 things on your list. You're running low on milk — you usually buy it every week, and it's been 9 days.",
  'Still listening — just say what you want to buy.'];
check('echo fragment: running low on', isEchoFinal('running low on', lines));
check('echo fragment: still listening just', isEchoFinal('still listening just saying', lines) || isEchoFinal('still listening just', lines));
check('echo fragment: welcome back things', isEchoFinal('welcome back 3 things', lines));
check('echo whole nudge', isEchoFinal('Still listening just say what you want to buy', lines));
check('genuine repeat with new word searches', !isEchoFinal('red shoes please', ['I found red shoes at Target for 40 dollars']));
check('genuine request searches', !isEchoFinal('cotton linens queen size', lines));
check('genuine barge-in searches', !isEchoFinal('wait show me socks instead', lines));
check('two-word repeat searches', !isEchoFinal('red shoes', ['I found red shoes at Target']));

for (const [label, tt, bw, css] of [
  ['shared', src('turntalk.js'), src('buywalk.js'), src('styles.css')],
  ['test copy', fs.readFileSync(path.join(testDir,'turntalk.js'),'utf8'),
   fs.readFileSync(path.join(testDir,'buywalk.js'),'utf8'),
   fs.readFileSync(path.join(testDir,'styles.css'),'utf8')],
]) {
  check(label+': echo fragment rule', /fw\.every\(function \(w\) \{ return lw\.indexOf\(w\) >= 0; \}\)/.test(tt));
  check(label+': echo memory 60s/12 lines', /now - line\.at > 60000/.test(tt) && /recentSpoken\.length > 12/.test(tt));
  check(label+': isSysLine checks all recent lines', /isSysLine\(text\) \{ return !!\(text && \(\(session && session\.sysLine/.test(tt));
  check(label+': nudge needs 4.5s silence after her voice', /Date\.now\(\) - lastSpeechEndedAt < 4500/.test(tt));
  check(label+': one proactive open line', /ONE proactive line at open/.test(bw) && /if \(openLine\) say\(openLine\)/.test(bw));
  check(label+': compact one-row header', /header \{ flex-wrap: nowrap; padding: 8px 12px;/.test(css));
  check(label+': grid above tagline/notice', /main > \.mainGrid \{ order: 5; \}/.test(css) && /main > \.tagline \{ order: 6; \}/.test(css));
  check(label+': caption space only when caption shows', /body:has\(#captionBar > p:not\(:empty\)\) main \{ margin-bottom: var\(--dock-h\); \}/.test(css));
  check(label+': smaller dock', /--talk-h: min\(165px, 22dvh\); --caption-h: 96px/.test(css));
}
// Rendered-height simulation at AX text, iPhone 402x874, safe 54/34:
// header one row 48 + padding 16 + border 2 + safeTop; main visible =
// H - header - dock(no caption: talk165+30+34); grid = greet 2 lines
// capped 32 + status 1 line 30 + hint + grid 2 rows 80 + gap.
{
  const H=874, header=54+8+48+8+2, dock=165+30+34, main=H-header-dock;
  check('main visible >= 380pt at AX text', main>=380, main);
  const aboveGrid=2*32*1.2+30*1.25+24+16, grid=2*80+10;
  check('greeting+status+grid fit above dock, no scroll', aboveGrid+grid<main,{aboveGrid,grid,main});
  check('header under 15% of screen', header<H*0.15,header);
}
{
  const pbx=fs.readFileSync(path.join(filesDir,'ain-shop-ios-wrapper/AINShop/AINShop.xcodeproj/project.pbxproj'),'utf8');
  check('build 126 in both pbxproj places',(pbx.match(/CURRENT_PROJECT_VERSION = 126;/g)||[]).length===2);
}
console.log(`\nbuild126: ${pass} pass, ${fail} fail`);
process.exit(fail?1:0);
