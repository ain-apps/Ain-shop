package com.ainshop.app.rules

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

// Android port of the iPhone tests/test-never-rules.mjs + the build-128
// bare-yes rule + the build-130 buy read-back (test-build130.mjs §buy).
class NeverRulesTest {
    private val now = 1_800_000_000_000L
    private fun her(vararg lines: String) = lines.mapIndexed { i, t -> EchoGuard.SpokenLine(t, now - 5_000 + i) }

    // ---- Rule 1: never search on her own voice ----
    @Test fun herWholeLineHeardBackIsEcho() =
        assertTrue(EchoGuard.isEchoFinal("Still checking more stores", her("Still checking more stores."), now, onHer = false, tight = false))

    @Test fun herTwoWordPieceOnHerVoiceIsEcho() =
        assertTrue(EchoGuard.isEchoFinal("still checking", her("Still checking more stores."), now, onHer = true, tight = true))

    @Test fun misheardPieceOnHerVoiceIsEcho() {
        assertTrue(EchoGuard.isEchoFinal("still checkin more store", her("Still checking more stores."), now, true, true))
        assertTrue(EchoGuard.isEchoFinal("chicken more stores", her("Still checking more stores."), now, true, true))
    }

    @Test fun herLongLineFragmentIsEcho() =
        assertTrue(EchoGuard.isEchoFinal("running low on", her("Just so you know, you are running low on milk."), now, true, false))

    @Test fun herReadBackQuestionHeardBackIsEcho() =
        assertTrue(EchoGuard.isEchoFinal("is this right", her("Returns not shown. Is this right?"), now, false, false))

    @Test fun hisNewRequestOverHerLineIsHis() =
        assertFalse(EchoGuard.isEchoFinal("red running shoes please", her("Here are the top three running shoes."), now, true, true))

    @Test fun hisShortRepeatAfterSheStoppedIsHis() =
        assertFalse(EchoGuard.isEchoFinal("red shoes", her("I found red shoes and blue shoes."), now, false, false))

    @Test fun herWordsPlusOneNewWordIsHis() =
        assertFalse(EchoGuard.isEchoFinal("track my order at target", her("Say \"track my order at Walmart\" and I'll offer to open its order page."), now, true, true))

    @Test fun oneWordIsAlwaysHis() =
        assertFalse(EchoGuard.isEchoFinal("yes", her("Say yes to open Walmart."), now, true, true))

    @Test fun lineOlderThanAMinuteIsNotCompared() =
        assertFalse(EchoGuard.isEchoFinal("still checking more stores", listOf(EchoGuard.SpokenLine("Still checking more stores.", now - 61_000)), now, true, true))

    // ---- Rule: a bare "yeah" is never a search ----
    @Test fun bareYesWordsAreAcks() {
        for (t in listOf("yeah", "Yeah.", "yes please", "okay sure", "uh huh", "mm hmm", "yep go ahead", "כן")) assertTrue(t, EchoGuard.bareAck(t))
    }

    @Test fun yesWithAnItemIsNotBare() {
        for (t in listOf("yeah milk", "yes red shoes", "okay find me shoes", "sure, show me red shoes")) assertFalse(t, EchoGuard.bareAck(t))
    }

    @Test fun greetingsAreSmallTalkNotSearches() {
        assertEquals("greet", EchoGuard.smallTalkKind("hello"))
        assertEquals("greet", EchoGuard.smallTalkKind("hey AIN Shop"))
        assertNull(EchoGuard.smallTalkKind("hi milk"))
        assertEquals("ack", EchoGuard.smallTalkKind("yeah"))
    }

    @Test fun smallTalkReplyAsksWhatToBuyByName() {
        assertEquals("Hi Nati, what are you looking for today?", EchoGuard.smallTalkReply("ack", false, "Nati"))
        assertEquals("Okay. Say next to hear more, or tell me what else you're looking for.", EchoGuard.smallTalkReply("ack", true, "Nati"))
    }

    // ---- Rule 2: never open a store until he says buy (a clear yes) ----
    @Test fun okayFindMeShoesIsNotAYes() {
        assertNull(StoreGate.strictYes("Okay, find me shoes"))
        assertNull(StoreGate.strictYes("sure, show me red shoes"))
    }

    @Test fun clearYesesAreYes() {
        for (t in listOf("yes", "okay go ahead", "yeah do it", "yes please", "Yes please, order it from Walmart")) assertEquals(t, "yes", StoreGate.strictYes(t, listOf("Walmart")))
    }

    @Test fun noIsNo() {
        for (t in listOf("no thanks", "nope", "cancel", "wait")) assertEquals(t, "no", StoreGate.strictYes(t))
    }

    // ---- Build 130: buy read-back gate ----
    private val tie = BuyItem(title = "Silk Necktie Navy", store = "Walmart", price = 19.99)

    @Test fun buyNumberIsATargetNotAnOpen() {
        assertEquals(2, StoreGate.buyTarget("buy number 2", 5, 0))
        assertEquals(1, StoreGate.buyTarget("I'll take the first one", 5, 0))
        assertEquals(3, StoreGate.buyTarget("buy it", 5, 2))
        assertNull(StoreGate.buyTarget("buy shoes", 5, 0))
    }

    @Test fun readBackSaysItemTotalStoreReturnsAndAsks() {
        val line = StoreGate.buyFactsLine(tie, 2)
        assertTrue(line, line.startsWith("Before I open the store: number 2, Silk Necktie Navy."))
        assertTrue(line, line.contains("Total about $19.99 — not confirmed yet"))
        assertTrue(line, line.contains("From Walmart."))
        assertTrue(line, line.contains("Returns not shown."))
        assertTrue(line, line.endsWith("Is this right?"))
    }

    @Test fun readBackNeverInventsReturnsOrConfirmation() {
        val line = StoreGate.buyFactsLine(tie.copy(priceConfirmed = true, returns = "Free returns within 30 days."), 1)
        assertTrue(line, line.contains("Total $19.99, confirmed by the store."))
        assertTrue(line, line.contains("Returns: Free returns within 30 days."))
    }

    @Test fun onlyAClearYesOpens() {
        val pb = PendingBuy(2, tie, at = now)
        assertEquals("opened", StoreGate.answerBuy("yes", pb, now))
        assertEquals("opened", StoreGate.answerBuy("yes please", pb, now))
        assertEquals("declined", StoreGate.answerBuy("no", pb, now))
        assertEquals("declined", StoreGate.answerBuy("that's wrong", pb, now))
        assertNull(StoreGate.answerBuy("find me red shoes", pb, now))      // a new request — nothing opens
        assertNull(StoreGate.answerBuy("Okay, find me shoes", pb, now))
    }

    @Test fun herOwnIsThisRightHeardBackNeverOpens() {
        // her echo is dropped before the gate; and even if it got through it is not a yes
        assertTrue(EchoGuard.isEchoFinal("is this right", her(StoreGate.buyFactsLine(tie, 2)), now, true, true))
        assertNull(StoreGate.answerBuy("is this right", PendingBuy(2, tie, at = now), now))
    }

    @Test fun aLateYesNeverOpensAnOldQuestion() =
        assertNull(StoreGate.answerBuy("yes", PendingBuy(2, tie, at = now - 6 * 60_000), now))

    // ---- running low: off by default, never searches, never opens ----
    @Test fun runningLowIsOffByDefaultAndSilent() {
        val st = RunLowState()
        assertFalse(st.on)
        assertNull(RunningLow.handle("I bought milk", st, now))      // off: not ours, goes on as before
        assertEquals("", RunningLow.openingLine(st, now))
    }

    @Test fun runningLowOnlyFromHisOwnWords() {
        val st = RunLowState()
        RunningLow.handle("turn on running low for food", st, now)
        RunningLow.handle("I buy milk every week", st, now)
        assertEquals("", RunningLow.openingLine(st, now + 30L * 86_400_000))   // never told he bought it → nothing
        RunningLow.handle("I bought milk", st, now)
        assertEquals("", RunningLow.openingLine(st, now + 3L * 86_400_000))
        val line = RunningLow.openingLine(st, now + 8L * 86_400_000)
        assertTrue(line, line.startsWith("Just so you know") && !line.contains("search") && !line.contains("open"))
        assertEquals("", RunningLow.openingLine(st, now + 9L * 86_400_000))   // once per purchase
    }
}
