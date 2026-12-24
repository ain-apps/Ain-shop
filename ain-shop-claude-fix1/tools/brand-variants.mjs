// AIN Shop — Dec 24, 2026: unseen brand mishearings made by a program (no recordings, no alias table), and the
// words that must never change. Shared by tools/brand-rule-eval.mjs and ain-shop-shared/tools/make-parity-fixtures.mjs
// so web and Android are checked on exactly the same cases. Pure: no files, no network.
export function brandCases(WI, V, ALIAS_TABLE) {
  const all = WI.MULTI_BRANDS.concat(WI.SINGLE_BRANDS);
  const aliasBrands = new Set(Object.values(ALIAS_TABLE));
  const aliasKeys = new Set(Object.keys(ALIAS_TABLE));
  // a brand-list entry that is itself a written variant of an earlier entry (sketchers, mark jacobs, doc martens)
  // is not a target; the same brand written with/without spaces (ll bean / l l bean) counts once
  const seenJoined = new Set();
  const targets = [];
  for (const b of all) {
    if (aliasBrands.has(b) || aliasKeys.has(b)) continue;
    const j = b.replace(/ /g, '');
    if (seenJoined.has(j)) continue; seenJoined.add(j);
    targets.push(b);
  }
  const brandSet = new Set(all), brandJoined = new Set(all.map((b) => b.replace(/ /g, '')));
  const itemSet = new Set(V.words), commonSet = new Set(V.common);

  // ---------------------------------------------------------------- variant makers (one change each)
  const VOW = { a: 'e', e: 'i', i: 'e', o: 'u', u: 'o', y: 'i' };
  function variants(word) {
    const out = [], add = (kind, v) => { if (v && v !== word) out.push({ kind, v }); };
    // split (one word heard as two): split near the middle at a vowel->consonant edge, both parts >= 2
    if (word.length >= 6) { for (let k = Math.floor(word.length / 2), d = 0; d < 3; d++) for (const p of [k + d, k - d]) if (p >= 3 && word.length - p >= 3 && /[aeiouy]/.test(word[p - 1]) && !/[aeiouy]/.test(word[p])) { add('split', word.slice(0, p) + ' ' + word.slice(p)); d = 9; break; } }
    // vowel swap (first vowel after the first letter)
    const vi = word.slice(1).search(/[aeiou]/) + 1; if (vi > 0) add('vowel', word.slice(0, vi) + VOW[word[vi]] + word.slice(vi + 1));
    // double letter: undouble a double, else double the first single consonant after a vowel
    const dd = /([a-z])\1/.exec(word); if (dd) add('double', word.slice(0, dd.index) + word.slice(dd.index + 1));
    else { const m = /[aeiou]([bdfglmnprst])(?![bdfglmnprst])/.exec(word.slice(1)); if (m) { const i = m.index + 2; add('double', word.slice(0, i) + word[i] + word.slice(i)); } }
    if (/ph/.test(word)) add('ph-f', word.replace('ph', 'f')); else if (/f/.test(word.slice(1))) add('ph-f', word.slice(0, 1) + word.slice(1).replace('f', 'ph'));
    if (/ck/.test(word)) add('c-k', word.replace('ck', 'k'));
    else if (/c(?![eihy])/.test(word)) add('c-k', word.replace(/c(?![eihy])/, 'k'));
    else if (/k/.test(word)) add('c-k', word.replace('k', 'c'));
    // silent letter: an h after a consonant, a final e, gh, a k before n, a w before r
    if (/[bcgkprstw]h/.test(word.slice(1))) add('silent', word.replace(/(.[^aeiou]?[bcgkprstw])h/, '$1'));
    else if (/kn|wr/.test(word)) add('silent', word.replace(/k(?=n)|w(?=r)/, ''));
    else if (/[^aeiou]e$/.test(word) && word.length > 4) add('silent', word.slice(0, -1));
    // ending s: drop a final s, else add one
    add('ending-s', /s$/.test(word) ? word.slice(0, -1) : word + 's');
    return out;
  }
  const cases = [];
  for (const b of targets) {
    const ws = b.split(' ');
    if (ws.length > 1) cases.push({ brand: b, heard: ws.join(''), kind: 'join' });
    ws.forEach((w, wi) => { if (w.length < 3) return; for (const { kind, v } of variants(w)) { const h = ws.slice(0, wi).concat([v], ws.slice(wi + 1)).join(' '); cases.push({ brand: b, heard: h, kind }); } });
  }
  // a variant that is itself a brand / a real catalog or common word is a different request, not a mishearing
  const guardedWord = (h) => h.split(' ').every((x) => itemSet.has(x) || commonSet.has(x) || brandSet.has(x) || /^\d/.test(x));
  const uniq = new Map();
  for (const x of cases) {
    if (brandSet.has(x.heard)) continue;                    // the brand itself, or its other spacing (ll bean / l l bean)
    if (x.heard.replace(/ /g, '').length < 4) continue;
    if (!uniq.has(x.heard)) uniq.set(x.heard, x);
  }
  const real = [], guarded = [];
  for (const x of uniq.values()) (guardedWord(x.heard) ? guarded : real).push(x);
  return { targets, real, guarded, all, brandSet, itemSet, commonSet };
}

// words that must come out unchanged: names, everyday words near a brand or item, numbers
export const FP_WORDS = {
  NAMES: 'levi mark david kate steve tommy calvin michael john mary james anna nick nicky nike jordan tory vince cole kenneth stuart franco ann anne jessica perry hugo ted tom victoria eddie vera ray marc max sam sean adam eve rose lily jack jill bob rob dan ben tim joe sue amy beth carl chris dave doug gary greg hank jake jeff jim ken kevin larry matt mike nate pat paul pete phil rick ron scott tony walt'.split(' '),
  COMMON: 'couch cotton sketch nickel crock cord coat cold color comfort corner court cover crew cross polo pole poll pool loop lace lemon lime stock stick store sort sole soul shark sharp shirt short skirt sky ski sneak snack snake keen key king kind kite vans van vase vest best boss box bose bows boat bolt bowl bones nine fine wine wind west east old new true blue free lucky luck brand band hand sand land sky gap cap cup clip club clubs dove doves glove gloves love olay okay play puma pump pumps fila filler film fossil fossils pandora panda guess gas glass grass toms tomb tom tomato crocs rocks rock socks clocks clarks clerk keen kin seiko psycho casio cash dyson dice ninja lego leg legs legos jbl lg sony son sunny sun apple ample ripple gloss floss mac max ugg egg eggs huggies hugs dansko dance aldo alto echo ecco rockport rocket wrangler wrangle carhartt car heart columbia colombia oakley oak timex time witch trail speed thank pearl brook barbie wrangle prices grain'.split(' '),
  NUMS: ['size 10', '2 pairs', 'under 300 dollars', 'number 2', '1990s', 'twelve pack', '4k tv', '55 inch', 'model 3', 'x 100'],
};
