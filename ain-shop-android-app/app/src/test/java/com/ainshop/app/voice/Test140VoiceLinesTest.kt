package com.ainshop.app.voice

import com.ainshop.app.rules.SpokenLines
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

// Test 140 (Build 2): the Android recorded-line catalog (VoiceLines, generated from web voicelines.js) uses the
// same whole-line rule as voicelines.js lookup/norm: lower case, curly quotes -> ', dashes -> -, spaces collapsed.
// A line with any new part (a name, a price) is never a catalog line, so it always stays the phone voice.
class Test140VoiceLinesTest {
    @Test fun catalogSize() {
        assertEquals(63, VoiceLines.CATALOG.size)
        assertEquals(68, VoiceLines.CATALOG.filter { it.en != null }.sumOf { it.takes })
        assertEquals(65, VoiceLines.CATALOG.filter { it.he != null }.sumOf { it.takes })   // round 2: the Hebrew set (57 lines, 46 new translations; was 14 takes)
    }

    @Test fun everyCatalogSentenceFindsItself() {
        for (e in VoiceLines.CATALOG) {
            e.en?.let { assertEquals(e.id, VoiceLines.lookup(it, "en")?.id) }
            e.he?.let { assertEquals(e.id, VoiceLines.lookup(it, "he-IL")?.id) }
        }
    }

    @Test fun sameNormAsWeb() {
        assertEquals("still_checking", VoiceLines.lookup("  STILL checking   more stores. ", "en")?.id)
        assertEquals("almost_there", VoiceLines.lookup("Almost there \u2013 still checking.", "en")?.id)
        assertEquals("listen", VoiceLines.lookup("I\u2019m listening. What would you like to buy?", "en")?.id)
        assertEquals(3, VoiceLines.lookup("Still checking more stores.", "en")?.takes)
    }

    @Test fun newPartsStayPhoneVoice() {
        assertNull(VoiceLines.lookup("Hi Dana, welcome to AIN Shop. What would you like to buy today?", "en"))
        assertNull(VoiceLines.lookup("Goodbye.", "he"))                     // no Hebrew text for this line: phone voice
        assertNull(VoiceLines.lookup("We found 12 results for shoes.", "en"))
    }

    @Test fun weakLineInSharedTable() {
        val s = SpokenLines.line("weak_first")
        assertTrue(s.startsWith("Still looking"))
        assertTrue(!s.contains("kosher", ignoreCase = true))
    }
}
