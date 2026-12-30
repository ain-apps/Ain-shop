package com.ainshop.app.data

import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File

// Test 145 (Nati's five, Dec 30 2026): build number everywhere on Android. The replay rig and the
// phone-test trace have their own parity tests (live/VoiceReplayParityTest, data/PhoneTraceParityTest);
// the intent gate, preflight/canary and the eBay flag are server / deploy side (web tests/test-rules-145.mjs).
class Test145RulesTest {
    @Test fun buildIs145() {
        assertEquals(145, ApiEndpoints.TEST_BUILD)
        assertTrue(File("src/main/java/com/ainshop/app/live/VoiceMode.kt").readText().contains("BUILD = \"test 145\""))
    }
    @Test fun traceOnBothPaths() {
        assertTrue(File("src/main/java/com/ainshop/app/ui/AppViewModel.kt").readText().contains("PhoneTrace.match(heard)"))
        assertTrue(File("src/main/java/com/ainshop/app/live/LiveTurns.kt").readText().contains("PhoneTrace.match(text)) return TurnDecision.Trace"))
    }
    @Test fun freshWordsUsedForTurnVerdict() {
        assertTrue(File("src/main/java/com/ainshop/app/live/LiveCall.kt").readText().contains("BargeIn.freshWords(text, her)"))
    }
}
