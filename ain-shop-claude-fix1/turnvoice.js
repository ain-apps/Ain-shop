// Turn-by-turn voice (v42) — the cheap voice path: the phone's own free
// speech-to-text produces text, a tiny fast text model (gpt-5.4-nano) answers
// in text, and the phone's own free voice reads the answer back. No live
// Realtime session, no per-second open-mic charge. Pure helpers only —
// _worker.js calls these; nothing here touches D1, fetch or the network.
// The long shared cache for popular searches lives in shopSearch()
// (_worker.js): a search asked for again and again by anyone is served from
// the shared cache for up to 60 minutes instead of 5, and its prices are
// always re-checked on the store page first — never read from the cache.
//
// Prices: gpt-5.4-nano $0.20 per 1M input tokens, $0.02 cached input,
// $1.25 per 1M output (OpenAI docs, checked 2026-12-01). NOTE: OpenAI marks
// gpt-5.4-nano Deprecated, shutdown April 1, 2027; the successor is
// gpt-6-luna ($0.10 / $0.50 per 1M) — one config change (DEFAULTS.turnModel)
// away, no code change. See the build report for the full cost note.

import { parseQueryAttrs } from './attributes.js';   // Phase 2: the list splitter checks each part names a product
import { tokens as ptTokens, findTypes as ptFindTypes, FOOD_DERIV_NOUNS as PT_DERIV, HEAD_NOUNS as PT_HEADS, PART_NOUNS as PT_PARTS, stem as ptStem } from './producttypes.js';   // test 146: a spoken list with no commas
import './freshness.js';   // Phase 3: honest price labels (side effect: globalThis.BAIN_FRESHNESS)
import './spokenlines.js';   // test 139 (R7): the one shared table of spoken lines (BAIN_LINES)
import './koshersymbols.js';
import { offerSpoken } from './globalrules.js';   // test 141 (rules 13-16): delivery first, shipping total, stock, return words — one shared wording
import './requestintent.js';   // test 139 (R2): symbolSpoken — the same symbol words for a list item as for a single result

// Phase 3 (Dec 21): the spoken price says how fresh it is — a price is
// said as current only when it was checked on the store page in the
// last 15 minutes ("last seen at", "about … not confirmed", "as of 2
// hours ago" otherwise; freshness.js). A product with no source tag
// keeps the old wording (old callers and tests).
function priceSay(p) {
  const pt = p.price_text ? String(p.price_text).trim() : (p.price != null ? '$' + p.price : '');
  if (!pt) return '';
  const F = globalThis.BAIN_FRESHNESS;
  if (!F || !F.label) return pt;
  const l = F.label(p, pt);
  return l === 'price not listed' ? '' : l;
}
// Phase 3 "just the price": the shortest spoken answer — name + price
// only (no count, no rating, no store), still honest about widening and
// about price freshness. Asked for by voice; kept on the phone; the
// phone sends brevity:'price' with each turn.
function shortName(p) {
  const n = String(p.short_name || p.title || '').trim();
  return (n.split(/\s+/).slice(0, 5).join(' ') || 'item').slice(0, 40);
}
function priceOnlyLines(list, n) {
  return list.slice(0, n).map(function (p, i) {
    const pr = priceSay(p);
    return (i + 1) + '. ' + shortName(p) + ', ' + (pr || 'price not listed') + (p.in_stock === false ? ', out of stock' : '') + '.';
  }).join(' ');
}

// The answer the nano model must give back: one JSON object only.
export const TURN_COMMANDS = ['search', 'clarify', 'recipe', 'help', 'greeting', 'stop', 'none'];

// Phase 2 (Dec 20; feature 72, verified Dec 8: only the first item of a
// list was searched). "milk and eggs and bread", "milk, eggs, bread",
// "shampoo plus conditioner" — the shopper listed several things. The
// model is asked for args.queries, but when it answers with one query
// (or drops items), this deterministic splitter recovers every item.
// General grammar only: split on commas / "and" / "plus" / "&" /
// "also", keep fixed pairs that are ONE product ("salt and pepper
// grinder", "mac and cheese", "black and white" printer), and refuse
// the split when any part does not name a product (a colour, a size, a
// material or an adjective alone — "black and white shoes" is one
// item). Returns the items (2..max), or [] when this is not a list.
export const LIST_MAX = 8;   // same as a recipe's ingredients; more than 8 is said out loud, never dropped silently
const FIXED_PAIRS = /\b(salt and pepper|pepper and salt|mac(?:aroni)? and cheese|peanut butter and jelly|bread and butter|fish and chips|rock and roll|black and white|bed and breakfast|oil and vinegar|sweet and sour|surf and turf|cookies and cream|ham and cheese|pork and beans|rice and beans|chips and salsa|chips and dip|shampoo and conditioner set|2 in 1|two in one|hide and seek|arts and crafts|nuts and bolts|pots and pans|knife and fork|cup and saucer|pen and pencil set|lock and key|hook and eye|tongue and groove|nut and bolt|lord and taylor|barnes and noble|bath and body works|dolce and gabbana|crate and barrel|marks and spencer|johnson and johnson|procter and gamble|ben and jerry'?s|m and m'?s|a and w|h and m|at and t|black and decker)\b/gi;
const LIST_LEAD = /^(?:(?:hey|hi|ok|okay|so|um+|uh+|please|can you|could you|would you|i'?d like to|i would like to|i want to|i need to|help me)\s+)*(?:find|get|buy|order|search for|search|look for|looking for|show me|i need|i want|i'?m looking for|i am looking for|we need|add)?\s*(?:me\s+)?/i;
const PART_LEAD = /^(?:(?:and|also|plus|then|some|a|an|the|me|find|get|buy|order|i need|i want|add)\s+)+/i;
const PART_NOT_PRODUCT = /^(?:tell|read|show|call|open|compare|check|what|how|where|which|who|why|is|are|can|could|do|does|did|remind|delete|remove|cancel|stop|go|take|send|say|repeat|put|it|that|this|them|those|these)\b/i;
const ADJ_ONLY = new Set(['cheap', 'cheaper', 'cheapest', 'best', 'good', 'nice', 'new', 'used', 'big', 'bigger', 'small', 'smaller', 'little', 'organic', 'fresh', 'natural', 'regular', 'light', 'dark', 'hot', 'cold', 'sweet', 'plain', 'extra', 'more', 'other', 'another', 'one', 'two', 'three', 'four', 'five', 'six', 'dozen', 'pack', 'pair', 'lot', 'lots', 'thing', 'things', 'stuff', 'item', 'items', 'everything']);
// Test 146 (Dec 30 phone video: "bread cheese milk eggs" -> "the search didn't
// work"): phone speech-to-text gives a spoken list with NO commas and no "and".
// General rule, no word list per item: the words split into items only when
// the product-kind table (producttypes.findTypes, longest phrase first) names
// EVERY word, in 3 or more kinds ("bread cheese milk eggs", "paper towels
// toilet paper dish soap"). One leftover word ("milk chocolate BAR", "ice
// cream cone", "black dress shoes") keeps it one product. A kind followed by a
// part / derivative noun the table already knows ("coffee filter", "bread
// crumbs") stays joined. Two kinds alone ("chocolate milk", "cheese bread")
// are never split — that is how English names one product.
export const RUN_MIN = 3;
const RUN_TAIL = /\s+(?:please|thanks|thank you|for me|too|as well)$/i;
export function splitSpokenRun(text, max) {
  const cap = (typeof max === 'number' && max >= 2) ? max : LIST_MAX;
  let t = String(text || '').replace(/\s+/g, ' ').trim();
  if (!t || /[^\x00-\x7F]/.test(t)) return [];
  t = t.replace(/[.!?]+$/, '').replace(LIST_LEAD, '').replace(RUN_TAIL, '').trim();
  if (!t || /,|;|&|\band\b|\bor\b|\bplus\b|\balso\b|\bwith\b|\bfor\b|\d/i.test(t)) return [];   // separators / "for" / sizes: not a bare run
  let toks = [], hits = [];
  try { toks = ptTokens(t); hits = ptFindTypes(t); } catch (e) { return []; }
  if (hits.length < RUN_MIN) return [];
  if (hits.reduce((n, h) => n + h.n, 0) !== toks.length) return [];   // a word no kind names: one product, not a list
  const joinNoun = (w) => { const s = ptStem(w); return PT_DERIV.has(s) || PT_HEADS.has(s) || PT_PARTS.has(s) || PT_DERIV.has(w) || PT_HEADS.has(w) || PT_PARTS.has(w); };
  const items = [];
  for (const h of hits) {
    if (items.length && h.n === 1 && joinNoun(h.words)) { items[items.length - 1] += ' ' + h.words; continue; }
    items.push(h.words);
  }
  const out = [];
  for (const it of items) if (!out.some((x) => x.toLowerCase() === it.toLowerCase())) out.push(it.slice(0, 120));
  return out.length >= RUN_MIN ? out.slice(0, cap) : [];
}
export function splitShoppingList(text, max, opts) {
  const cap = (typeof max === 'number' && max >= 2) ? max : LIST_MAX;
  const run = !(opts && opts.run === false);   // test 146: run = also split a comma-free spoken list
  let t = String(text || '').replace(/\s+/g, ' ').trim();
  if (!t || /[^\x00-\x7F]/.test(t)) return [];   // non-Latin requests go to the model's own queries
  t = t.replace(/[.!?]+$/, '');
  const kept = [];
  t = t.replace(FIXED_PAIRS, (m) => { kept.push(m); return ' \u0001' + (kept.length - 1) + '\u0001 '; });
  t = t.replace(LIST_LEAD, '').trim();
  if (!/,|;|&|\band\b|\bplus\b|\balso\b/i.test(t)) return (run && !kept.length) ? splitSpokenRun(t, cap) : [];
  if (/\b(set|sets|combo|bundle|kit|duo)\b/i.test(t)) return [];   // "table and chairs set" is one product
  const raw = t.split(/\s*(?:,|;|&|\band also\b|\band then\b|\band\b|\bplus\b|\balso\b)\s*/i);
  const restore = (s) => s.replace(/\u0001(\d+)\u0001/g, (_, i) => kept[+i]).replace(/\s+/g, ' ').trim();
  const parts = [];
  for (let p of raw) {
    p = restore(p).replace(PART_LEAD, '').replace(/^(?:and|or)\s+/i, '').trim();
    if (!p) continue;
    if (/\bor\b/i.test(p)) return [];   // "milk or cream" is one choice, not a list
    if (PART_NOT_PRODUCT.test(p)) return [];
    let qa = null;
    try { qa = parseQueryAttrs(p); } catch (e) { qa = null; }
    const words = qa ? (qa.contentWords || []).filter((w) => !ADJ_ONLY.has(w) && !/^\d+$/.test(w)) : [];
    if (!words.length) return [];   // a colour / size / adjective alone: not its own item
    const sub = run ? splitSpokenRun(p, cap) : [];   // test 146: "bread cheese milk and eggs" -> the comma-free run is its own items too
    for (const x of (sub.length ? sub : [p])) if (!parts.some((y) => y.toLowerCase() === x.toLowerCase())) parts.push(x.slice(0, 120));
  }
  return parts.length >= 2 ? parts.slice(0, cap) : [];
}
// Test 146: the turn model could not answer (down, refused, over budget, bad
// JSON). A turn whose words name products is still a search — the same parse
// shape parseTurnAnswer returns, query = his words (the list splitter then makes
// one search per item). Questions, commands and chatter ("hello", "what is my
// order", "read that again") return null: the honest error stays. No cost.
export function turnFallbackParse(text) {
  const t = String(text || '').replace(/\s+/g, ' ').trim();
  if (!t || t.length > 200) return null;
  const body = t.replace(/[.!?]+$/, '').replace(LIST_LEAD, '').trim();
  if (!body || PART_NOT_PRODUCT.test(body) || /\?\s*$/.test(t)) return null;
  let named = false;
  try { named = splitShoppingList(t, LIST_MAX).length >= 2 || ptFindTypes(body).length > 0; } catch (e) { named = false; }
  if (!named) return null;
  return { say: '', command: 'search', args: { query: body.slice(0, 200) }, fallback: true };
}
// Decide the item list for one search turn: the model's queries, the
// splitter on the model's single query, or — when the model kept only
// one item of a spoken list — the splitter on the words he said (only
// when the model's query is one of those items, so chatter around a
// single request is never searched as an extra item).
export function listQueriesFor(args, rawText, max) {
  const cap = (typeof max === 'number' && max >= 2) ? max : LIST_MAX;
  const a = args || {};
  const model = Array.isArray(a.queries) ? a.queries.filter(Boolean) : [];
  // test 146: the model's own list is never overridden by the comma-free run split (it may know "orange juice" is one item)
  const fromRawSep = model.length >= 2 ? splitShoppingList(rawText, cap, { run: false }) : [];
  const fromRaw = model.length >= 2 ? fromRawSep : splitShoppingList(rawText, cap);
  const low = (s) => String(s || '').toLowerCase();
  const covers = (q) => fromRaw.some((p) => low(p).indexOf(low(q)) >= 0 || low(q).indexOf(low(p)) >= 0);
  if (model.length >= 2) {
    if (fromRaw.length > model.length && model.every(covers)) return fromRaw;
    return model.slice(0, cap);
  }
  const single = typeof a.query === 'string' ? a.query.trim() : (model[0] || '');
  const fromQuery = splitShoppingList(single, cap);
  if (fromQuery.length >= 2) return fromQuery;
  if (fromRaw.length >= 2 && single && covers(single)) return fromRaw;
  return [];
}

// Build 123 (Dec 14 11 PM test): she heard "cartoons", he corrected
// "I said I'm looking for cotton linens..." — a correction REPLACES
// the wrong request, it never merges with it. correctionText returns
// only the corrected words, or null when this is not an explicit
// correction. The phone cancels the in-flight wrong search and
// searches these words fresh; the server strips the same prefix so
// the model never sees (or merges) the wrong query either.
export function correctionText(text) {
  const t = String(text || '').replace(/\s+/g, ' ').trim();
  const m = t.match(/^(?:no|nope|wait|sorry|actually)?[,.!\s]*(?:i said|i meant|i mean|what i said was|what i meant was)[:,\s]+(.+)$/i)
    || t.match(/^correction[:,\s]+(.+)$/i);
  if (!m) return null;
  const out = m[1].replace(/[.!?]+$/, '').trim();
  return out.length >= 2 ? out : null;
}

// The prompt sent to the nano model for one turn of talk.
export function turnInput(lang, text) {
  const L = String(lang || 'en').slice(0, 5);
  return 'You are AIN Shop, a voice-only shopping helper for blind and ' +
    'visually impaired shoppers. The shopper speaks ' + L + '; answer in ' +
    'the same language. Reply with ONE JSON object only, no other text: ' +
    '{"say":"what to speak aloud, one or two short sentences, max 400 characters", ' +
    '"command":"search|clarify|help|greeting|stop|none", ' +
    '"args":{"query":"the exact product to search for, when command is search", ' +
    '"clarify":{"item":"the vague item in their own words, when command is clarify", "options":["one full search phrase per real common type, 2 to 4, e.g. \\"wood screws\\", \\"drywall screws\\", \\"machine screws\\""]}, ' +
    '"queries":["one product query per item, when the shopper lists several items — every item they named, up to 8, each with its own details, e.g. \\"belt for 8 year old boy\\"; use instead of query when several items are asked for", "..."], ' +
    '"recipe":{"dish":"the dish they want to make, when they ask for a recipe", "ingredients":["one ingredient per item, up to 8, plain product words, e.g. \\"chicken\\", \\"carrots\\""]}, ' +
    '"max_price":null, "near":null, "stores":[], "exclude_stores":[]}}. ' +
    'args.stores names stores to search ONLY in; args.exclude_stores names stores to leave OUT — "not Amazon", "don\'t include Amazon", "other stores", "search again without Amazon" means exclude_stores:["Amazon"] and stores:[]. ' +
    'Rules: only help with shopping (finding products, prices, stores, ' +
    'checkout help, the shopping list, help with this app). Anything else ' +
    '— news, weather, trivia, advice, chat — answer with command "none" and ' +
    'say, in their language, that you can only help with shopping. ' +
    'If the shopper lists several items (two or more things at once, e.g. "milk and eggs and bread"), ' +
    'put one query per item in args.queries — every item, up to 8, each with its own ' +
    'details (size, age, colour) — and leave args.query empty. If they ask ' +
    'for one thing only, use args.query exactly as before. ' +
    // Ask-to-identify (Dec 8, Job 8): a broad or vague item with no type
    // gets ONE short question naming the real common types — then the
    // person answers by voice and the search runs for the type they
    // picked. Only when the request is genuinely vague AND the type
    // changes what to search for. Never ask when the request already
    // names the type. With several items, clarify the vague one first
    // and keep the others in args.queries.
    'If they ask for a broad or vague item with no type — "screws", ' +
    '"faucets", "concrete", "drywall" — and the type changes what to ' +
    'search for, command "clarify": args.clarify.item is the vague item ' +
    'in their own words, args.clarify.options is 2 to 4 real common ' +
    'types as full search phrases ("wood screws", "drywall screws", ' +
    '"machine screws" for screws; "kitchen faucet", "bathroom faucet" ' +
    'for faucets; "concrete mix", "concrete patch" for concrete; ' +
    '"half inch drywall", "5/8 inch drywall" for drywall). Never invent ' +
    'a type. If the request already names the type ("wood screws", ' +
    '"kitchen faucet", "half inch drywall"), search at once — never ask. ' +
    'With several items, if one is vague, clarify that one first and ' +
    'keep the others in args.queries. ' +
    // Test 148 (Rule 7): ask BEFORE results, never after
    'Ask at most ONE question per request, and only BEFORE the search, and only when the answer would split the results (warm or cool light, iPhone or Android). ' +
    'After results are shown never ask a question, and a search tip ("check the base type") is said as a statement, never turned into a question. ' +
    'If they ask to make a dish ("I want to make chicken soup"), command ' +
    '"recipe": args.recipe.dish is the dish, args.recipe.ingredients is ' +
    'one plain product word per ingredient, up to 8, no quantities, no ' +
    'recipe steps — the app searches for each ingredient and offers to ' +
    'add them all to the list. ' +
    'If they ask for a gift for someone ("find a gift for my 8-year-old ' +
    'under 20 dollars"), command "search": args.query keeps "gift" and ' +
    'the age ("gift for 8 year old boy"), and args.max_price is the budget. ' +
    'Never invent a price, a store, a product or a fact. If they ask what ' +
    'the app can do, command "help" and say it briefly. If they say stop, ' +
    'goodbye or end, command "stop" and say a short goodbye. ' +
    'The shopper said: "' + String(text || '').slice(0, 200) + '"';
}

// Multi-item search (Dec 8): when the shopper lists several items at
// once, the model may answer with args.queries — one query per item.
// Cleaned the same way every time: trimmed, de-duplicated (case-insensitive),
// empty entries dropped, capped at max (3 for a search, 8 for a recipe's
// ingredients — the first max win).
export function cleanQueries(queries, max) {
  if (!Array.isArray(queries)) return [];
  var cap = (typeof max === 'number' && max >= 1) ? max : LIST_MAX;   // Phase 2: every listed item, up to 8 (was 3)
  var seen = {};
  var out = [];
  queries.forEach(function (x) {
    var q = typeof x === 'string' ? x.trim().slice(0, 200) : '';
    if (!q) return;
    var k = q.toLowerCase();
    if (seen[k]) return;
    seen[k] = true;
    out.push(q);
  });
  return out.slice(0, cap);
}

// Ask-to-identify (Dec 8, Job 8): the one short spoken question for a
// vague item — the item, then its real common types, so the person can
// answer with a type word ("wood"), an ordinal ("the second one") or
// "any". Composed here from the validated item + options, never from
// the model's free words, so the question always names exactly the
// options the phone matches the answer against. Returns '' when there
// is no real question to ask (fewer than 2 options).
export function clarifyQuestion(item, options) {
  const it = String(item || '').trim();
  const opts = (Array.isArray(options) ? options : []).map(function (o) { return String(o || '').trim(); }).filter(Boolean);
  if (!it || opts.length < 2) return '';
  const last = opts[opts.length - 1];
  const rest = opts.slice(0, -1).join(', ');
  return 'What kind of ' + it + ' — ' + rest + ', or ' + last + '?';
}

// Build 121 (Job 8 on every path): the deterministic broad-item table.
// The turn model used to be the only place the type question could come
// from, so a typed/API search for plain "screws" just searched (verified
// live Dec 14). This table is the same items the typed box already routed
// to the server turn (app.js) plus the turn prompt's own examples, with
// their real common types as full search phrases. _worker.js asks this
// before any search runs; the model path is unchanged for anything not
// listed here. Options are types, never brands or invented facts.
export const BROAD_ITEMS = {
  'screws': ['wood screws', 'drywall screws', 'machine screws'],
  'screw': ['wood screws', 'drywall screws', 'machine screws'],
  'faucets': ['kitchen faucet', 'bathroom faucet', 'utility faucet'],
  'faucet': ['kitchen faucet', 'bathroom faucet', 'utility faucet'],
  'concrete': ['concrete mix', 'concrete patch', 'concrete sealer'],
  'drywall': ['half inch drywall', '5/8 inch drywall', 'quarter inch drywall'],
  'nails': ['framing nails', 'finish nails', 'roofing nails'],
  'nail': ['framing nails', 'finish nails', 'roofing nails'],
  'bolts': ['hex bolts', 'carriage bolts', 'anchor bolts'],
  'bolt': ['hex bolts', 'carriage bolts', 'anchor bolts'],
  'paint': ['interior paint', 'exterior paint', 'spray paint'],
  'glue': ['wood glue', 'super glue', 'hot glue sticks'],
  'tape': ['duct tape', 'masking tape', 'packing tape', 'electrical tape'],
  'batteries': ['AA batteries', 'AAA batteries', '9 volt batteries', 'coin cell batteries'],
  'battery': ['AA batteries', 'AAA batteries', '9 volt batteries', 'coin cell batteries'],
  'light bulbs': ['LED light bulbs', 'smart light bulbs', 'flood light bulbs'],
  'light bulb': ['LED light bulbs', 'smart light bulbs', 'flood light bulbs'],
  'filters': ['furnace filters', 'water filters', 'air filters'],
  'filter': ['furnace filters', 'water filters', 'air filters'],
  'pipes': ['PVC pipes', 'copper pipes', 'drain pipes'],
  'pipe': ['PVC pipes', 'copper pipes', 'drain pipes'],
  'valves': ['ball valves', 'gate valves', 'check valves'],
  'valve': ['ball valves', 'gate valves', 'check valves'],
  'hinges': ['door hinges', 'cabinet hinges', 'piano hinges'],
  'hinge': ['door hinges', 'cabinet hinges', 'piano hinges'],
};
// Words that do not name a type: asking words around the item, and
// preference words (cheap/best) that still leave the type unknown.
// Anything else left over ("wood", "AA", "tape measure", "paint brush")
// means a type or a different product was named — search at once.
const BROAD_FILLER = /^(please|i need|i want|i am looking for|i'm looking for|looking for|buy|get me|get|find me|find|search for|search|show me|show|some|a|an|the|cheap|cheapest|best|good|quality|new|for me|near me|online)\b\s*/;
// "any/all/options" means: do not ask, search the broad item as asked.
const BROAD_ANY = /\b(any|all|options?|whatever|doesn'?t matter|don'?t care|any kind|every kind|show me options)\b/;
// broadItemClarify(query) -> {item, options, question} when the query is
// a broad item with no type named, else null (search normally). Pure.
export function broadItemClarify(query) {
  let t = String(query || '').toLowerCase().replace(/[.,!?;:]+/g, ' ').replace(/\s+/g, ' ').trim();
  if (!t) return null;
  if (BROAD_ANY.test(t)) return null;
  // a budget does not name a type ("screws under 10 dollars")
  t = t.replace(/\b(under|below|less than|up to|max|maximum)\s*\$?\s*\d+(\.\d+)?\s*(dollars?|bucks?)?\b/g, ' ').replace(/\s+/g, ' ').trim();
  let prev;
  do { prev = t; t = t.replace(BROAD_FILLER, '').trim(); } while (t !== prev && t);
  t = t.replace(/\s+(please|for me|near me|online)$/, '').trim();
  const options = BROAD_ITEMS[t];
  if (!options) return null;
  const question = clarifyQuestion(t, options);
  if (!question) return null;
  return { item: t, options: options.slice(), question };
}

// Dec 22, 2026: the type question was already asked and answered with
// "any" / "I don't know" / "show me" — the phone re-posts the bare item
// with broad_ok. The turn model may still answer that bare item with a
// clarify (any item it thinks is broad: a tie, a faucet), which would ask
// the same question again in a loop. With broad_ok a model clarify
// becomes a search of the item (or the listed items). Pure; returns the
// same parsed object, changed in place, or untouched without broad_ok.
export function honorBroadOk(parsed, broadOk) {
  if (!parsed || !broadOk || parsed.command !== 'clarify') return parsed;
  const args = parsed.args || {};
  const c = args.clarify || {};
  delete args.clarify;
  parsed.command = 'search';
  if (!(Array.isArray(args.queries) && args.queries.length)) args.query = String(c.item || args.query || '').trim();
  parsed.args = args;
  return parsed;
}

// Parse the nano model's answer. Returns {say, command, args} or null
// when the model did not answer in the shape we can trust. The caller
// answers 502 (ai_bad_answer) on null, the same as /api/ai/intent.
export function parseTurnAnswer(txt, rawText) {
  if (!txt) return null;
  let s = String(txt).replace(/^```(?:json)?/m, '').replace(/```\s*$/m, '');
  const a = s.indexOf('{'), b = s.lastIndexOf('}');
  if (a < 0 || b < a) return null;
  let j;
  try { j = JSON.parse(s.slice(a, b + 1)); } catch (e) { return null; }
  if (!j || typeof j !== 'object') return null;
  const say = typeof j.say === 'string' ? j.say.trim().slice(0, 400) : '';
  if (!say) return null;
  const command = TURN_COMMANDS.indexOf(j.command) >= 0 ? j.command : 'none';
  const args = (j.args && typeof j.args === 'object') ? j.args : {};
  // Multi-item: args.queries (up to 3) wins when present; a single
  // query keeps working exactly as before.
  if (Array.isArray(args.exclude_stores)) {
    args.exclude_stores = args.exclude_stores.filter(function (x) { return typeof x === 'string' && x.trim(); }).map(function (x) { return x.trim().slice(0, 40); }).slice(0, 8);
    if (!args.exclude_stores.length) delete args.exclude_stores;
  } else delete args.exclude_stores;
  const queries = cleanQueries(args.queries);
  if (queries.length) args.queries = queries; else delete args.queries;
  // Ask-to-identify (Dec 8, Job 8): a vague item gets one short question
  // naming the real common types. A question with fewer than 2 options
  // is no question — fall back to a plain search for the item (or the
  // listed items) instead of asking, so the turn never dead-ends.
  if (command === 'clarify') {
    const c = (args.clarify && typeof args.clarify === 'object') ? args.clarify : {};
    const item = typeof c.item === 'string' ? c.item.trim().slice(0, 200) : '';
    const options = cleanQueries(c.options, 4);
    if (item && options.length >= 2) {
      args.clarify = { item: item, options: options };
      return { say, command, args };
    }
    delete args.clarify;
    if (queries.length) return { say, command: 'search', args };
    const q = item || (typeof args.query === 'string' ? args.query.trim() : '') || String(rawText || '').trim().slice(0, 200);
    if (!q) return null;
    return { say, command: 'search', args: Object.assign({}, args, { query: q }) };
  }
  // Recipe to cart (Dec 8, Job 5): a dish becomes one search per
  // ingredient, up to 8. With no ingredients to search for, the dish
  // itself is the search — a plain search never fails the turn.
  if (command === 'recipe') {
    const r = (args.recipe && typeof args.recipe === 'object') ? args.recipe : {};
    const dish = typeof r.dish === 'string' ? r.dish.trim().slice(0, 200) : '';
    const ingredients = cleanQueries(r.ingredients, 8);
    if (ingredients.length) { args.recipe = { dish: dish, ingredients: ingredients }; }
    else {
      return { say, command: 'search', args: Object.assign({}, args, { query: dish || String(rawText || '').trim().slice(0, 200) }) };
    }
    return { say, command, args };
  }
  if (command === 'search') {
    if (!args.queries) {
      const q = typeof args.query === 'string' ? args.query.trim() : '';
      args.query = q || String(rawText || '').trim().slice(0, 200);
      if (!args.query) return null;
    }
  }
  return { say, command, args };
}

// The spoken answer for a search: how many results, then the top 3, one
// short line each — the same shape the Realtime path speaks. Prices come
// from the products handed in (already fresh-checked by the caller); this
// function invents nothing and never fills a missing price.
// Build 111 (one count, spoken once): a partial answer is the first rough
// list, not the final one — saying its number out loud would give the
// person a count that changes a moment later. A partial says no number at
// all ("Here are the first results…"); only the final, checked list speaks
// its count, once.
// Phase 2 (Dec 20): the honest lead-in when the search was widened —
// what was asked, what was searched instead. Composed only from the two
// queries the server actually used; nothing invented.
export function widenedLead(info) {
  const o = info || {};
  const from = String(o.relaxed_from || '').trim(), to = String(o.relaxed_query || '').trim();
  if (!to) return '';
  if (o.widened_added) return 'Only a few exact matches' + (from ? ' for ' + from : '') + ', so I added results for ' + to + '.';
  if (o.widened_early) return 'Still checking for exact matches' + (from ? ' for ' + from : '') + '. Meanwhile I widened it to ' + to + '.';
  return 'I couldn\'t find exact matches' + (from ? ' for ' + from : '') + ', so I widened the search to ' + to + '.';
}
export function composeSearchSpeech(products, total, query, partial, info) {
  const q = String(query || '').trim();
  const list = Array.isArray(products) ? products : [];
  if (!list.length) return q ? ('I couldn\'t find anything for ' + q + '. Say it another way, or name a store.') : 'I couldn\'t find anything. Say it another way, or name a store.';
  const n = typeof total === 'number' && total > 0 ? total : list.length;
  const lead = widenedLead(info);
  if (info && info.brevity === 'price') return (lead ? lead + ' ' : '') + priceOnlyLines(list, 3);
  let out = (lead ? lead + ' ' : '') + (partial ? ('Here are the first results' + (q ? ' for ' + q : '') + '.') : ('Found ' + n + (n === 1 ? ' result' : ' results') + (q ? ' for ' + q : '') + '.'));
  list.slice(0, 3).forEach(function (p, i) {
    const name = String(p.short_name || p.title || '').trim().slice(0, 60) || 'item';
    // test 141 (rule 4): an unpriced item says so ("price not shown"), never silent, never guessed;
    // (rule 9) the unit price from the title's own size when the server computed one
    const price = priceSay(p) || 'price not shown';
    const unit = p.unit_price && p.unit_price.text && priceSay(p) ? ' (' + String(p.unit_price.text) + ')' : '';
    const store = p.store ? ' at ' + String(p.store).trim() : '';
    // test 141 (rules 13-16): delivery said first, word for word; the total with
    // shipping only when stated; stock / return words only as the data says;
    // the unknowns named once ("shipping and return policy not shown")
    let off = { head: '', tail: '', missing: '' }; try { off = offerSpoken(p); } catch (e) {}
    const stock = off.tail ? ', ' + off.tail : '';
    // Build 118 top-3: name, price, rating, store — rating ONLY when
    // the listing really has one (never invented).
    const rating = (p.rating != null && isFinite(parseFloat(p.rating)) && parseFloat(p.rating) > 0 && parseFloat(p.rating) <= 5)
      ? ', ' + parseFloat(p.rating).toFixed(1) + ' stars' : '';
    out += ' ' + (i + 1) + '. ' + name + (off.head ? ', ' + off.head : '') + (price ? ', ' + price : '') + unit + rating + store + stock + '.' + (off.missing ? ' ' + off.missing.charAt(0).toUpperCase() + off.missing.slice(1) + '.' : '');
  });
  return out;
}

// The spoken answer for a multi-item search: one short section per
// item — the item's name, then its top results (name, price, store),
// topN per item (2 for a shopping list, 1 for a recipe — eight
// ingredients at two lines each would talk far too long).
// No combined count across items (the counts belong to different
// searches, and speaking one total would be wrong the way the old
// double count was). An item with nothing found says so briefly and
// the rest still go on. Prices come from the products handed in, as
// with composeSearchSpeech; nothing is invented here.
function symbolSpokenOf(symbolLine) { const RI = globalThis.BAIN_REQINTENT; return RI && RI.symbolSpoken ? RI.symbolSpoken(symbolLine) : ''; }
export function composeMultiSearchSpeech(results, topN, opts) {
  const groups = Array.isArray(results) ? results : [];
  const priceOnly = !!(opts && opts.brevity === 'price');
  if (!groups.length) return 'I couldn\'t find anything.';
  // Phase 2: every item gets its own section with its own count (a
  // partial item says "first results", never a number that changes);
  // four or more items read one top result each so the answer stays
  // short; a failed item says so and the rest still go on.
  const n = (typeof topN === 'number' && topN >= 1) ? topN : (groups.length > 3 ? 1 : 2);
  const parts = [];
  if (groups.length > 1) parts.push('I searched ' + groups.length + ' items.');
  groups.forEach(function (g) {
    const q = String((g && (g.relaxed_from || g.query)) || '').trim();
    const list = Array.isArray(g && g.products) ? g.products : [];
    if (g && g.error && !list.length) { parts.push('The search for ' + (q || 'one item') + ' didn\'t work right now.'); return; }
    if (g && g.source_failed && !list.length && typeof g.say === 'string' && g.say) { parts.push(g.say); return; }   // test 143: a failed source is said as a failure
    if (!list.length) { parts.push('Nothing found' + (q ? ' for ' + q : '') + '.'); return; }
    const cnt = (typeof g.total === 'number' && g.total > 0) ? g.total : list.length;
    if (priceOnly) { parts.push((q || 'That') + (g.relaxed_query ? ', widened to ' + g.relaxed_query : '') + ': ' + priceOnlyLines(list, 1)); return; }
    let line = 'For ' + (q || 'that') + (g.relaxed_query ? ', widened to ' + g.relaxed_query : '') + (g.partial ? ', first results:' : ', found ' + cnt + ':');
    // Test 142 (rule 5): an item whose top is not the plain kind (or only a bulk pack) says so first
    if (g && g.top_check && typeof g.top_check.say === 'string' && g.top_check.say) line += ' ' + g.top_check.say;
    list.slice(0, n).forEach(function (p, i) {
      const name = String(p.short_name || p.title || '').trim().slice(0, 60) || 'item';
      const price = priceSay(p);
      const store = p.store ? ' at ' + String(p.store).trim() : '';
      const stock = p.in_stock === false ? ', out of stock' : '';
      // Test 139 (R2): a symbol was asked (each product then carries symbol_line, set only for a symbol
      // request) — the same words a single result says, short, after the item: "the listing shows OU" /
      // "no symbol listed". From the listing only; never "kosher" / "not kosher".
      const sym = (p && typeof p.symbol_line === 'string' && p.symbol_line) ? ', ' + symbolSpokenOf(p.symbol_line) : '';
      line += ' ' + (i + 1) + '. ' + name + (price ? ', ' + price : '') + store + stock + sym + '.';
    });
    // test 143: one item searched — its category's safety / fit line (+ one question) after the items
    if (groups.length === 1 && g && g.grocery_note && typeof g.grocery_note.say === 'string' && g.grocery_note.say) line += ' ' + g.grocery_note.say;   // test 144
    if (groups.length === 1 && g && g.category_rules && typeof g.category_rules.say === 'string' && g.category_rules.say) line += ' ' + g.category_rules.say;
    parts.push(line);
  });
  return parts.join(' ');
}

// Popular searches: a search asked for again and again by anyone is
// "popular" — its answer stays in the shared cache for up to 60 minutes
// instead of 5, so popular searches cost no AI at all. The counter is a
// fixed 24-hour window; it is the demand, not the cache entry.
export function popularKey(ck) { return 'scpop:' + String(ck || '').slice(7); }
export function popularTtl(isPopular, L) { return isPopular ? (L.popularSearchCacheS || 3600) : (L.searchCacheS || 300); }

// Cost of one nano turn in cents, from the usage the Responses API
// returns. gpt-5.4-nano: $0.20/1M input, $0.02/1M cached input,
// $1.25/1M output.
export function nanoCents(usage) {
  const u = usage || {};
  const input = Number(u.input_tokens) || 0;
  const cached = (u.input_tokens_details && Number(u.input_tokens_details.cached_tokens)) || 0;
  const output = Number(u.output_tokens) || 0;
  const uncached = Math.max(0, input - cached);
  // dollars = tokens * $/1M / 1e6; cents = dollars * 100, so divide by 1e4.
  const cents = ((uncached * 0.20) + (cached * 0.02) + (output * 1.25)) / 10000;
  return Math.round(cents * 10000) / 10000;
}
