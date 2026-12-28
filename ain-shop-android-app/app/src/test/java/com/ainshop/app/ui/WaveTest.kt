package com.ainshop.app.ui

import com.ainshop.app.ui.components.Wave
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File

// Apply-five item 3: the gold/navy wave — same states, colours and breath cycle as the web.
class WaveTest {
    @Test fun statesMatchTheWebRule() {
        assertEquals("listening", Wave.stateFor("listening", false, false, false))
        assertEquals("speaking", Wave.stateFor("speaking", false, false, false))
        assertEquals("searching", Wave.stateFor("searching", false, false, false))
        assertEquals("searching", Wave.stateFor("off", false, false, true))
        assertEquals("listening", Wave.stateFor("off", true, false, false))
        assertEquals("speaking", Wave.stateFor("off", false, true, true))
        assertNull(Wave.stateFor("off", false, false, false))
        assertNull(Wave.stateFor("connecting", false, false, false))
    }

    @Test fun colorsBarsAndCycleMatchTheWeb() {
        val web = File("../../ain-shop-claude-fix1/wave.js").takeIf { it.exists() }?.readText()
        assertEquals(9, Wave.BARS)
        assertEquals(3200, Wave.CYCLE_MS)
        assertEquals(androidx.compose.ui.graphics.Color(0xFF09122B), Wave.NAVY)
        if (web != null) {
            assertTrue(web.contains("navy: '#09122B'") && web.contains("gold: '#E8C478'") && web.contains("var BARS = 9") && web.contains("CYCLE_MS = 3200"))
        }
    }

    @Test fun reduceMotionStandsStill() {
        for (s in listOf("listening", "speaking", "searching")) for (p in listOf(0f, 0.3f, 0.7f)) assertEquals(1f, Wave.scale(s, p, 4, reduceMotion = true))
        assertTrue("searching breathes: big at the top, rests after", Wave.scale("searching", 0.31f, 4, false) > 2f && Wave.scale("searching", 0.8f, 4, false) < 0.7f)
    }

    @Test fun decorativeOnlyAndTheButtonKeepsItsSize() {
        val src = File("src/main/java/com/ainshop/app/ui/components/WaveBars.kt").readText()
        assertTrue("TalkBack never lands on the wave", src.contains("clearAndSetSemantics { }"))
        val c = File("src/main/java/com/ainshop/app/ui/components/Components.kt").readText()
        assertTrue("test 137 round 2: 190 dp with words, the short wave strip (STRIP_DP) while the wave shows", c.contains(".height(if (showWave) (if (wave != null) STRIP_DP.dp else 190.dp) else 96.dp)"))   // phase 2: 190 dp = the web/iPhone Talk button (min-height 190px)
        assertTrue("the words stay the TalkBack label", c.contains("contentDescription = label; role = Role.Button"))
    }
}
