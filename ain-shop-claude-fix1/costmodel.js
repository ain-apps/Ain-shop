// AIN Shop — cost per search and per user (Phase 3, Dec 21, 2026).
// Pure arithmetic, no network. Every PRICE below is the one the code
// already uses to bill itself (oneSearch() in _worker.js, nanoCents() in
// turnvoice.js, DEFAULTS.centsPerMinute) — OpenAI list prices recorded
// in the code on 2026-12-01, NOT re-checked live today. Every ASSUMPTION
// is named and can be changed; the real numbers come from the server's
// own per-search `cents` once Nati reads /api/admin/usage after a week.
//
// What a search costs, by path (from reading the code):
//  - LIVE web search (US, no store named): one paid deep search per
//    store — 8 default stores (+0-3 category stores) on gpt-5-mini, up to
//    2 web-search calls each — plus one open search on gpt-4.1-mini, plus
//    a second wave for thin stores. ~80% of the cost is the deep legs.
//  - CACHE / SEARCH MEMORY / RICH FEED INDEX hit: 0 AI cents (the store
//    pages are re-read for prices on the Cloudflare server, which is
//    covered by the flat Workers plan). Only the nano turn is paid.
//  - VOICE: turn-by-turn = the phone's own listening + the phone's own
//    voice (free) + one gpt-5.4-nano turn. Live call (Realtime) =
//    ~2.5 cents a minute (DEFAULTS.centsPerMinute) on top.

export const PRICES = {
  deep: { inPerM: 0.25, outPerM: 2.0, centsPerCall: 1.0 },      // gpt-5-mini (oneSearch P table)
  open: { inPerM: 0.4, outPerM: 1.6, centsPerCall: 2.5 },       // gpt-4.1-mini (quick open search, no place named)
  nano: { inPerM: 0.20, cachedPerM: 0.02, outPerM: 1.25 },      // gpt-5.4-nano (turnvoice.js nanoCents)
  realtimeCentsPerMin: 2.5,                                      // DEFAULTS.centsPerMinute
};

export const ASSUME = {
  deepLegs: 8,                 // DEFAULT_STORES; category stores can add 1-3 more (not counted: conservative-low)
  deepCalls: 1.5,              // max_tool_calls 2 per leg; assume half the legs use both
  deepIn: 6000, deepOut: 1500, // tokens per deep leg (search results come back as input; low reasoning output)
  openCalls: 1, openIn: 8000, openOut: 1500,
  wave2Prob: 0.3,              // share of live searches thin enough to start wave 2 (thinWaveMin 40)
  nanoIn: 2500, nanoCached: 0, nanoOut: 120,
  realtimeMinPerSearch: 1.5,   // only when the person turned the cheaper voice OFF
  recordedLinesSavingTurn: 0,  // the phone's voice is already free — recordings save nothing here
  recordedLinesSavingCall: 0.25, // upper bound: ~5 s of fixed lines a search no longer generated as AI audio
};

const c = (tokens, perM) => tokens * perM / 1e4;   // tokens x $/1M -> cents
const r2 = (x) => Math.round(x * 100) / 100;

export function deepLegCents(a = ASSUME, p = PRICES) { return a.deepCalls * p.deep.centsPerCall + c(a.deepIn, p.deep.inPerM) + c(a.deepOut, p.deep.outPerM); }
export function openLegCents(a = ASSUME, p = PRICES) { return a.openCalls * p.open.centsPerCall + c(a.openIn, p.open.inPerM) + c(a.openOut, p.open.outPerM); }
export function nanoTurnCents(a = ASSUME, p = PRICES) { return c(a.nanoIn - a.nanoCached, p.nano.inPerM) + c(a.nanoCached, p.nano.cachedPerM) + c(a.nanoOut, p.nano.outPerM); }
export function wave2Legs(legs) { return Math.min(3, Math.ceil(legs / 2)); }

// One live web search, in cents. legs = deep store legs actually run.
export function liveSearchCents(legs = ASSUME.deepLegs, a = ASSUME, p = PRICES) {
  const d = deepLegCents(a, p);
  return legs * d + openLegCents(a, p) + a.wave2Prob * wave2Legs(legs) * d + nanoTurnCents(a, p);
}
// Average over all searches: hitRate = share answered from the shared
// cache / year-long search memory / rich feed index (no AI search).
export function blendedCents(hitRate, legs = ASSUME.deepLegs, a = ASSUME, p = PRICES) {
  return (1 - hitRate) * liveSearchCents(legs, a, p) + hitRate * nanoTurnCents(a, p);
}
export function liveCallExtraCents(a = ASSUME, p = PRICES) { return a.realtimeMinPerSearch * p.realtimeCentsPerMin; }

// Monthly AI cost for one user, in dollars.
export function userMonthDollars(searchesPerMonth, centsPerSearch) { return searchesPerMonth * centsPerSearch / 100; }
// What the owner keeps from a price after Apple's cut.
export function netAfterApple(price, cut = 0.15) { return price * (1 - cut); }

// The table in the Phase 3 report.
export function reportTable() {
  const full = ASSUME.deepLegs, lean = 4;
  const rows = {
    deepLeg: r2(deepLegCents()), openLeg: r2(openLegCents()), nanoTurn: r2(nanoTurnCents() * 100) / 100,
    liveFull: r2(liveSearchCents(full)), liveLean: r2(liveSearchCents(lean)),
    blendedFullLaunch: r2(blendedCents(0.30, full)), blendedLeanLaunch: r2(blendedCents(0.30, lean)),
    blendedFullScale: r2(blendedCents(0.50, full)), blendedLeanScale: r2(blendedCents(0.50, lean)),
    liveCallExtra: r2(liveCallExtraCents()),
  };
  rows.user40 = {
    fullLaunch: r2(userMonthDollars(40, blendedCents(0.30, full))), leanLaunch: r2(userMonthDollars(40, blendedCents(0.30, lean))),
    fullScale: r2(userMonthDollars(40, blendedCents(0.50, full))), leanScale: r2(userMonthDollars(40, blendedCents(0.50, lean))),
  };
  rows.net = { p399: r2(netAfterApple(3.99)), p499: r2(netAfterApple(4.99)), p599: r2(netAfterApple(5.99)), p1199: r2(netAfterApple(11.99)), p499at30: r2(netAfterApple(4.99, 0.30)) };
  return rows;
}
