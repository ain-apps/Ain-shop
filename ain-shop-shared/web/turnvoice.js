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

// The answer the nano model must give back: one JSON object only.
export const TURN_COMMANDS = ['search', 'help', 'greeting', 'stop', 'none'];

// The prompt sent to the nano model for one turn of talk.
export function turnInput(lang, text) {
  const L = String(lang || 'en').slice(0, 5);
  return 'You are AIN Shop, a voice-only shopping helper for blind and ' +
    'visually impaired shoppers. The shopper speaks ' + L + '; answer in ' +
    'the same language. Reply with ONE JSON object only, no other text: ' +
    '{"say":"what to speak aloud, one or two short sentences, max 400 characters", ' +
    '"command":"search|help|greeting|stop|none", ' +
    '"args":{"query":"the exact product to search for, when command is search", ' +
    '"max_price":null, "near":null, "stores":[]}}. ' +
    'Rules: only help with shopping (finding products, prices, stores, ' +
    'checkout help, the shopping list, help with this app). Anything else ' +
    '— news, weather, trivia, advice, chat — answer with command "none" and ' +
    'say, in their language, that you can only help with shopping. ' +
    'Never invent a price, a store, a product or a fact. If they ask what ' +
    'the app can do, command "help" and say it briefly. If they say stop, ' +
    'goodbye or end, command "stop" and say a short goodbye. ' +
    'The shopper said: "' + String(text || '').slice(0, 200) + '"';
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
  if (command === 'search') {
    const q = typeof args.query === 'string' ? args.query.trim() : '';
    args.query = q || String(rawText || '').trim().slice(0, 200);
    if (!args.query) return null;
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
export function composeSearchSpeech(products, total, query, partial) {
  const q = String(query || '').trim();
  const list = Array.isArray(products) ? products : [];
  if (!list.length) return q ? ('I couldn\'t find anything for ' + q + '.') : 'I couldn\'t find anything.';
  const n = typeof total === 'number' && total > 0 ? total : list.length;
  let out = partial ? ('Here are the first results' + (q ? ' for ' + q : '') + '.') : ('Found ' + n + (n === 1 ? ' result' : ' results') + (q ? ' for ' + q : '') + '.');
  list.slice(0, 3).forEach(function (p, i) {
    const name = String(p.short_name || p.title || '').trim().slice(0, 60) || 'item';
    const price = p.price_text ? String(p.price_text).trim() : (p.price != null ? '$' + p.price : '');
    const store = p.store ? ' at ' + String(p.store).trim() : '';
    const stock = p.in_stock === false ? ', out of stock' : '';
    out += ' ' + (i + 1) + '. ' + name + (price ? ', ' + price : '') + store + stock + '.';
  });
  return out;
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
