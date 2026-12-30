// AIN Shop test 145 (item 3, Nati approved Dec 30 2026) — the intent-match gate.
// Never present a wrong kind as the right one. The dictionary types are coarse ("hand tool" holds
// hammer, ladder, tape measure ...; "cookware" holds pan and pot), so an item can pass the kind
// group and still not be the thing asked: a "Ladder Bag" for "hammer", a "Self Watering Pot" for
// "baking sheet". This gate asks one general question of an item: does its title NAME what he asked
// (R.type_words, the exact phrase the request matched)?
//   'yes'     the title says the asked phrase (any order of its words; set / kit / pack ignored),
//             or the title's own kind phrase is the same phrase
//             or the asked phrase's head word ("pillow" of "bed pillows"), or a synonym inside a NARROW type
//   'no'      the title names a DIFFERENT kind phrase it knows (bag, pot, tool set) and not the asked one
//   'unknown' the title names no kind at all (a model name: "Brooks Ghost 15", "Sony WH-1000XM5") —
//             never judged, never hedged
// Used by globalrules.js topCheck ('intent' fail: promote an item that names it; none -> the honest
// closest line "I didn't find plain X. The closest is Y.") and labelsearch.js topQuality (an early
// answer whose top fails is weak -> the whole-web legs are waited for = sources widened).
// General rule only: no item, brand or category table here.
import * as P from './producttypes.js';

export const NARROW = 16;   // a type with at most this many phrases is one thing under several names
const TAIL = new Set(['set', 'kit', 'pack', 'pair', 'bundle', 'piece', 'pc', 'pcs']);
const stems = (s) => P.tokens(String(s || '')).map(P.stem).filter((w) => !TAIL.has(w));

export function intentVerdict(title, R) {
  try {
    if (!R || !R.type || !R.type_words) return 'unknown';
    const A = R.type_words;
    const t = String(title || '');
    if (!t) return 'unknown';
    if (P.titleSaysWords(t, A)) return 'yes';
    const aw = stems(A);
    if (!aw.length) return 'unknown';
    const tt = new Set(P.tokens(P.cleanTitle(t)).map(P.stem));
    if (aw.every((w) => tt.has(w))) return 'yes';
    // the asked phrase's head word ("pillow" of "bed pillows", "charger" of "phone charger") is in the title
    if (aw.length >= 2 && tt.has(aw[aw.length - 1])) return 'yes';
    const T = P.titleType(t);
    if (!T || !T.words) return 'unknown';
    if (stems(T.words).join(' ') === aw.join(' ')) return 'yes';
    // a NARROW type's phrases are synonyms of each other (sofa / couch, parka / coat): same type = the same thing.
    // A broad type ("hand tool": hammer, ladder, tape measure ...) is a family of different things: not a synonym.
    const ti = P.typeInfo(R.type);
    if (T.type === R.type && ti && (ti.words || []).length <= NARROW) return 'yes';
    return 'no';
  } catch (e) { return 'unknown'; }
}

// For the score sheet / tests: the verdict of each of the first n items.
export function intentOfList(products, query, n = 3) {
  let R = null; try { R = P.parseRequest(query); } catch (e) { R = null; }
  return (Array.isArray(products) ? products : []).slice(0, n).map((p) => intentVerdict(p && p.title, R));
}
