package com.ainshop.app.rules

// AIN Shop — limits for the background (closed-app) price-drop notification
// (Dec 25, 2026 full-pipeline audit). Before: PriceCheckWorker re-sent the SAME
// drop every 6 hours for as long as the price stayed under the first price
// (up to 4 identical notifications a day, for ever). One general rule for every
// watched item:
//   1. A watch is news only when its price is LOWER than the last price we
//      already told him about (first alert: any real drop counts).
//   2. At most ONE notification per MIN_GAP_MS (20 h — the same once-a-day
//      rhythm as the web's on-open roundup). A capped drop is not lost: its
//      alerted price is not saved, so the next allowed run tells him.
// Asking by voice ("any price drops?") is NOT limited — that is him asking.
// Pure: no Android types, unit-tested in AlertLimitTest.
object AlertLimit {
    const val MIN_GAP_MS = 20L * 3600_000L

    /** Is this drop news? [alertedPrice] = the price last notified for this watch (null = never). */
    fun isNews(low: Double, dropped: Boolean, alertedPrice: Double?): Boolean =
        dropped && (alertedPrice == null || low < alertedPrice - 0.004)

    /** May a notification go out now? [lastNotifiedAt] 0 = never. */
    fun mayNotify(now: Long, lastNotifiedAt: Long): Boolean =
        lastNotifiedAt <= 0L || now - lastNotifiedAt >= MIN_GAP_MS || now < lastNotifiedAt
}
