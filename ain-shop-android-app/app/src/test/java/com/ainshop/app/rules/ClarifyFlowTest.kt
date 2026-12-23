package com.ainshop.app.rules

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

// Android port of the iPhone tests/test-clarify-answers.mjs (Dec 22, 2026):
// Nati's build-130 test — "a man's tie" → "what kind of tie?" → "what are the
// options?" → she brought a $500 suit. The fix is general: meta answers keep
// the held question, repeat the options once, then search the broad item;
// they never start the app tour.
class ClarifyFlowTest {
    private val TOUR = Regex("talking watch|first-run tour|what can you do|searches Walmart|tour", RegexOption.IGNORE_CASE)
    private val items = listOf(
        PendingClarify("men's tie", listOf("neckties", "bow ties", "skinny ties"), "What kind of tie — neckties, bow ties, or skinny ties?"),
        PendingClarify("screws", listOf("wood screws", "drywall screws", "machine screws")),
        PendingClarify("faucet", listOf("kitchen faucet", "bathroom faucet", "utility faucet")),
    )

    @Test fun nathisTieExchangeNeverBecomesASuit() {
        var held: PendingClarify? = items[0]
        // "what are the options?" → the options again, question still open
        val r1 = ClarifyResolver.resolve("what are the options?", held)
        assertEquals("repeat", r1.meta)
        assertNull(r1.resolved)
        assertFalse(r1.cancel)
        assertTrue(r1.say!!, listOf("neckties", "bow ties", "skinny ties").all { r1.say!!.contains(it) })
        assertFalse(TOUR.containsMatchIn(r1.say!!))
        held = held!!.copy(repeats = held.repeats + 1)
        // asked again → search the broad item as asked (no loop), never a suit
        val r2 = ClarifyResolver.resolve("what are the options?", held)
        assertEquals("broad", r2.meta)
        assertEquals("men's tie", r2.resolved)
        // the broad search goes with broad_ok, exactly like the iPhone
        assertEquals(ClarifyResolver.norm(held.item), ClarifyResolver.norm(r2.resolved))
    }

    @Test fun iDontKnowAndShowMeSearchTheBroadItem() {
        for (c in items) for (t in listOf("I don't know", "show me", "what do you have?", "you choose", "which is cheapest")) {
            val r = ClarifyResolver.resolve(t, c)
            assertEquals("$t / ${c.item}", "broad", r.meta)
            assertEquals(c.item, r.resolved)
        }
    }

    @Test fun ordinalsAndTypeWordsPickAnOption() {
        for (c in items) {
            assertEquals(c.options[1], ClarifyResolver.resolve("the second one", c).resolved)
            assertEquals(c.options[2], ClarifyResolver.resolve("number 3", c).resolved)
            assertEquals(c.options[1], ClarifyResolver.resolve(c.options[1].split(" ")[0], c).resolved)
        }
    }

    @Test fun cancelAndNewItemStillWork() {
        for (c in items) {
            assertTrue(ClarifyResolver.resolve("never mind", c).cancel)
            val fresh = ClarifyResolver.resolve("paper towels", c)
            assertNull(fresh.resolved); assertNull(fresh.meta); assertFalse(fresh.reask); assertFalse(fresh.cancel)
        }
    }

    @Test fun describingTheHeldItemKeepsIt() {
        assertEquals("red men's tie", ClarifyResolver.resolve("the red one", items[0]).resolved)
        assertEquals("silk men's tie", ClarifyResolver.resolve("silk ones please", items[0]).resolved)
    }

    @Test fun staleQuestionIsDropped() {
        val old = items[0].copy(at = 0L)
        assertTrue(ClarifyResolver.isStale(old, ClarifyResolver.TTL_MS + 1))
        assertFalse(ClarifyResolver.isStale(items[0].copy(at = 1000L), 1000L + 60_000))
    }

    @Test fun serverClarifyNeedsAnItemAndTwoOptions() {
        assertNull(ClarifyResolver.from("tie", listOf("neckties"), "q"))
        assertNull(ClarifyResolver.from("", listOf("a", "b"), "q"))
        assertEquals(listOf("neckties", "bow ties"), ClarifyResolver.from("tie", listOf(" neckties ", "bow ties", ""), "q")!!.options)
    }

    @Test fun multiItemListReplacesOnlyTheVagueItem() {
        val c = PendingClarify("milk", listOf("whole milk", "2% milk", "oat milk"), queries = listOf("eggs", "milk", "bread"))
        assertEquals("eggs, oat milk, bread", ClarifyResolver.resolve("oat", c).resolved)
        assertEquals("eggs, milk, bread", ClarifyResolver.resolve("any", c).resolved)
    }
}
