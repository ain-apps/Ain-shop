#!/usr/bin/env node
// AIN Shop — the ONE turn vocabulary for Android, generated from the web (test 136, Dec 27 2026).
//
// Writes <android>/app/src/main/java/com/ainshop/app/rules/TurnVocab.kt from:
//   • vcmd-i18n.js (all 54 app languages): the whole-utterance yes / no phrases, the
//     looser article-free forms and the polite filler — exactly what vcmd.js yesNoAny
//     compiles (normalised with intent.js normalize, first yes/no id per phrase);
//   • turntalk.js: SPEC_STOP, SHOPPING_NOUNS, SHOPPING_WORDS, TIME_WORDS, COMMAND_WORDS
//     (the read-back "X — right?" and the one-word open question rules);
//   • vcmd.js: the article list used for the looser lookup.
// rules/YesNoAny.kt and rules/RepeatBack.kt read it; parity/yesno.json (make-parity-fixtures.mjs)
// checks the Kotlin answers against the real web functions.
//
//   node tools/make-turn-vocab.mjs          write the file
//   node tools/make-turn-vocab.mjs --check  exit 1 if it is out of date
//
// No network, no keys, no deploy. Reads the web copy, writes one source file.
import fs from 'node:fs';
import vm from 'node:vm';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const SHARED = path.resolve(HERE, '..');
const cfg = JSON.parse(fs.readFileSync(path.join(SHARED, 'config.json'), 'utf8'));
const WEB = path.resolve(SHARED, cfg.web_source_dir || '../ain-shop-claude-fix1');
const AND = path.resolve(SHARED, cfg.android_dir || '../ain-shop-android-app');
const OUT_KT = path.join(AND, 'app/src/main/java/com/ainshop/app/rules/TurnVocab.kt');
const CHECK = process.argv.includes('--check');

const c = { console: { log() {}, warn() {}, error() {} }, Math, JSON, Date };
c.window = c; c.globalThis = c; c.self = c; vm.createContext(c);
for (const f of ['i18n.js', 'vcmd-i18n.js', 'intent.js']) vm.runInContext(fs.readFileSync(path.join(WEB, f), 'utf8'), c, { filename: f });
const I = c.BAIN_I18N, N = c.BAIN_INTENT.normalize;

// the object literal after `var NAME = ` in a web file (comments allowed), evaluated as plain data
function literal(file, name) {
  const src = fs.readFileSync(path.join(WEB, file), 'utf8');
  const at = src.indexOf('var ' + name + ' = {');
  if (at < 0) throw new Error(name + ' not found in ' + file);
  let i = src.indexOf('{', at), depth = 0, j = i;
  for (; j < src.length; j++) { const ch = src[j]; if (ch === '{') depth++; else if (ch === '}' && --depth === 0) break; }
  return vm.runInNewContext('(' + src.slice(i, j + 1) + ')');
}
function artList() {
  const src = fs.readFileSync(path.join(WEB, 'vcmd.js'), 'utf8');
  const m = /var ART = \{\}; \(([\s\S]*?)\)\.split\(' '\)/.exec(src);
  if (!m) throw new Error('ART not found in vcmd.js');
  return vm.runInNewContext(m[1]).split(' ').filter(Boolean);
}
const ART = artList();
const ARTS = new Set(ART);
const loose = (t) => { const a = t.split(' '), b = a.filter((w) => !ARTS.has(w)); return b.length && b.length < a.length ? b.join(' ') : null; };

// = vcmd.js compile(), the yes / no part (yes / no phrases have no {slots})
const langs = [];
for (const code of Object.keys(I.LANGS)) {
  const L = I.LANGS[code] && I.LANGS[code].v; if (!L) continue;
  const exact = {}, lx = {};
  for (const id of Object.keys(L.w || {})) for (const ph of L.w[id] || []) {
    const raw = String(ph).replace(/\{(n|ord|lang|store)\}/g, (_, k) => ' qq' + k + 'qq ').replace(/([\u05d0-\u05ea]) (qq(?:n|ord|lang|store)qq)/g, '$1$2');
    const n = N(raw); if (!n || /qq(n|ord|lang|store)qq/.test(n)) continue;
    (exact[n] = exact[n] || []).includes(id) || exact[n].push(id);
    const ln = loose(n) || n; (lx[ln] = lx[ln] || []).includes(id) || lx[ln].push(id);
  }
  const yn = (m) => Object.keys(m).map((k) => [k, m[k].find((x) => x === 'yes' || x === 'no')]).filter(([, v]) => v).map(([k, v]) => k + '=' + v[0]);
  const fill = (L.fill || []).map(N).filter(Boolean).sort((a, b) => b.length - a.length);
  langs.push({ code, exact: yn(exact), loose: yn(lx), fill, tight: /^(zh|ja|th)/.test(code) });
}

const sorted = (o) => Object.keys(o).sort();
const SETS = {
  SPEC_STOP: sorted(literal('turntalk.js', 'SPEC_STOP')),
  SHOPPING_NOUNS: sorted(literal('turntalk.js', 'SHOPPING_NOUNS')),
  SHOPPING_WORDS: sorted(literal('turntalk.js', 'SHOPPING_WORDS')),
  TIME_WORDS: sorted(literal('turntalk.js', 'TIME_WORDS')),
  COMMAND_WORDS: sorted(literal('turntalk.js', 'COMMAND_WORDS')),
};

const q = (s) => '"' + String(s).replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/\$/g, '\\$') + '"';
const chunk = (arr) => { const lines = []; let cur = ''; for (const w of arr) { const s = q(w) + ', '; if ((cur + s).length > 110) { lines.push(cur.trimEnd()); cur = ''; } cur += s; } if (cur) lines.push(cur.trimEnd()); return lines; };
// one string per language and table ("phrase=y|phrase=n"): keeps every initializer far below the JVM method-size limit
const row = (l) => `        Lang(${q(l.code)}, ${l.tight}, ${q(l.exact.join('|'))}, ${q(l.loose.join('|'))}, ${q(l.fill.join('|'))}),`;
const kt = `package com.ainshop.app.rules

// AIN Shop — turn vocabulary. GENERATED by ain-shop-shared/tools/make-turn-vocab.mjs from the web
// (vcmd-i18n.js + vcmd.js: yes / no in all ${langs.length} app languages; turntalk.js: the read-back and
// one-word word lists). Never edit by hand — re-run the tool. Read by YesNoAny.kt and RepeatBack.kt.
object TurnVocab {
    /** code, tight (no spaces between words: zh / ja / th), exact "phrase=y|phrase=n", loose (articles dropped), filler (longest first). */
    class Lang(val code: String, val tight: Boolean, val exact: String, val loose: String, val fill: String)

    val LANGS: List<Lang> = listOf(
${langs.map(row).join('\n')}
    )
    /** vcmd.js ART: articles / possessives dropped for the looser lookup. */
    val ART: Set<String> = setOf(
        ${chunk(ART).join('\n        ')}
    )
${Object.entries(SETS).map(([k, v]) => `    val ${k}: Set<String> = setOf(\n        ${chunk(v).join('\n        ')}\n    )`).join('\n')}
}
`;
const cur = fs.existsSync(OUT_KT) ? fs.readFileSync(OUT_KT, 'utf8') : '';
const stats = `${langs.length} languages, ${langs.reduce((n, l) => n + l.exact.length, 0)} yes/no phrases, ${SETS.SHOPPING_NOUNS.length} shopping nouns`;
if (cur === kt) { console.log('up to date: ' + path.relative(SHARED, OUT_KT) + ' (' + stats + ')'); process.exit(0); }
if (CHECK) { console.log('STALE: ' + path.relative(SHARED, OUT_KT) + ' (run node tools/make-turn-vocab.mjs)'); process.exit(1); }
fs.writeFileSync(OUT_KT, kt);
console.log('wrote ' + path.relative(SHARED, OUT_KT) + ' (' + stats + ')');
