package com.ainshop.app.rules

import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

// Dec 25 audit: background price-drop notification limits (rules/AlertLimit).
class AlertLimitTest {
    @Test fun firstRealDropIsNews() {
        assertTrue(AlertLimit.isNews(40.0, dropped = true, alertedPrice = null))
    }
    @Test fun noDropIsNeverNews() {
        assertFalse(AlertLimit.isNews(40.0, dropped = false, alertedPrice = null))
    }
    @Test fun sameDropAgainIsNotNews() {   // the old bug: every 6 h, same price, same notification
        assertFalse(AlertLimit.isNews(40.0, dropped = true, alertedPrice = 40.0))
        assertFalse(AlertLimit.isNews(41.0, dropped = true, alertedPrice = 40.0))
    }
    @Test fun aLowerPriceThanLastToldIsNews() {
        assertTrue(AlertLimit.isNews(35.0, dropped = true, alertedPrice = 40.0))
    }
    @Test fun atMostOneNotificationPer20Hours() {
        val t = 1_800_000_000_000L
        assertTrue(AlertLimit.mayNotify(t, 0L))
        assertFalse(AlertLimit.mayNotify(t + 6 * 3600_000L, t))
        assertFalse(AlertLimit.mayNotify(t + 19 * 3600_000L, t))
        assertTrue(AlertLimit.mayNotify(t + 20 * 3600_000L, t))
    }
    @Test fun aClockSetBackNeverBlocksForEver() {
        val t = 1_800_000_000_000L
        assertTrue(AlertLimit.mayNotify(t - 1000L, t))
    }
}
