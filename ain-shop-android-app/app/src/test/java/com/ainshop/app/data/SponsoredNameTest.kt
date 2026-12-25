package com.ainshop.app.data

import com.ainshop.app.features.Extras
import com.ainshop.app.live.LiveTools
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

// Dec 25 audit: a sponsored item is always said "Sponsored: …" (= web textkit.js shortName).
class SponsoredNameTest {
    private val spon = Product(title = "Sponsored: Nike Revolution 7 Running Shoe Mens Black", shortName = "Nike Revolution 7 Running Shoe", sponsored = true, store = "Walmart", price = 49.99)

    @Test fun storeShortNameKeepsSponsored() {   // the bug: the short name dropped the title's prefix
        assertEquals("Sponsored: Nike Revolution 7 Running Shoe", spon.spokenName())
        assertEquals("Sponsored: Nike Revolution 7 Running Shoe", Extras.shortName(spon))
    }
    @Test fun titlePrefixAloneIsEnough() {
        assertEquals("Sponsored: Adidas Ultraboost", Product(title = "Sponsored: Adidas Ultraboost").spokenName())
    }
    @Test fun neverDoubled() {
        assertEquals("Sponsored: Adidas Ultraboost", Product(title = "Sponsored: Adidas Ultraboost", sponsored = true, shortName = "Sponsored: Adidas Ultraboost").spokenName())
    }
    @Test fun normalItemsUnchanged() {
        assertEquals("Nike Revolution 7 Running Shoe", Product(title = "Nike Revolution 7 Running Shoe Mens", shortName = "Nike Revolution 7 Running Shoe").spokenName())
        assertEquals("Plain Title", Product(title = "Plain Title").spokenName())
    }
    @Test fun liveCallToolOutputAndListSayIt() {
        val b = LiveTools.brief(spon, 0)
        assertEquals("Sponsored: Nike Revolution 7 Running Shoe", b.get("short_name").asString)
        assertTrue(b.has("sponsored"))
        assertTrue(LiveTools.speakList(listOf(spon), 0).startsWith("1. Sponsored: Nike Revolution 7 Running Shoe,"))
    }
}
