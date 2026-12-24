package com.ainshop.app.live

import com.ainshop.app.rules.BuyItem
import com.ainshop.app.rules.EchoGuard
import com.ainshop.app.rules.PendingBuy
import com.ainshop.app.rules.PendingClarify
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

// Never-rules on LIVE transcripts (the Better voice): every finished sentence
// is screened on the phone before she may answer. Never act on silence, an
// echo, her own voice or a bare "yeah"; never open a store until a buy yes;
// "what are the options?" keeps the held item.
class LiveTurnsTest {
    private val now = 1_800_000_000_000L
    private val herLine = "I found 42 results for running shoes. Number one, Nike Revolution, 49 dollars at Walmart."
    private fun ctx(text: String, f: TurnContext.() -> TurnContext = { this }) =
        TurnContext(text = text, now = now, herLines = listOf(EchoGuard.SpokenLine(herLine, now - 1500)), sttPrompt = STT).f()
    private fun route(c: TurnContext, vm: VoiceMode? = null) = LiveTurns.route(c, vm)
    private val tie = PendingClarify("men's tie", listOf("neckties", "bow ties", "skinny ties"), question = "What kind of men's tie — neckties, bow ties, or skinny ties?", at = now)
    private val buy = PendingBuy(2, BuyItem("Nike Revolution 7 Running Shoe", "Walmart", 49.0), at = now)

    // ---- her own voice / silence / noise ----
    @Test fun herOwnWordsHeardBackAreNeverARequest() {
        val d = route(ctx("running shoes number one Nike Revolution") { copy(onHer = true, tight = true) })
        assertEquals(TurnDecision.Drop("self-echo"), d)
        assertFalse(d.real)
    }

    @Test fun theSameWordsSaidAfterSheFinishedAreHis() {
        val d = route(ctx("running shoes") { copy(onHer = false) })
        assertTrue("$d", d is TurnDecision.ToModel)
    }

    @Test fun silenceAndInventedWordsAreDropped() {
        for (t in listOf("", "   ", "...", "thank you for watching", "beep", "mmm", "uh")) {
            val d = route(ctx(t))
            assertTrue("'$t' → $d", d is TurnDecision.Drop)
        }
    }

    @Test fun theSpeechHintWrittenBackOnNoiseIsDropped() {
        assertEquals(TurnDecision.Drop("prompt-echo"), route(ctx("A person shopping by voice in AIN Shop.")))
        assertEquals(TurnDecision.Drop("prompt-echo"), route(ctx("Walmart, Target, Amazon, Best Buy")))
        assertTrue(route(ctx("go to Walmart")) is TurnDecision.ToModel)
    }

    @Test fun theNameGreetingHeardBackIsNotATurn() {
        val g = "Hello, Dana. What are you looking for today?"
        assertEquals(TurnDecision.GreetEcho, route(ctx("what are you looking for today") { copy(localGreet = g) }))
        // test 133: "hello" said back after "Hello, Dana." is his greeting — on her voice it is still echo
        assertTrue(route(ctx("hello") { copy(localGreet = g, onHer = false) }) is TurnDecision.SmallTalk)
        assertEquals(TurnDecision.GreetEcho, route(ctx("hello") { copy(localGreet = g, onHer = true) }))
    }

    // ---- bare yes: never a search ----
    @Test fun aBareYeahWithNothingOpenIsSmallTalkNeverASearch() {
        for (t in listOf("yeah", "yes", "okay sure", "yep", "uh huh")) {
            val d = route(ctx(t))
            assertTrue("'$t' → $d", d is TurnDecision.SmallTalk)
        }
        assertEquals(TurnDecision.SmallTalk("greet"), route(ctx("hello")))
    }

    @Test fun aYesToHerOwnQuestionGoesToHer() {
        assertTrue(route(ctx("yes") { copy(herAskedYesNo = true) }) is TurnDecision.ToModel)
    }

    // ---- the buy gate ----
    @Test fun onlyAClearYesToTheReadBackOpensTheStore() {
        assertEquals(TurnDecision.Buy("opened"), route(ctx("yes") { copy(pendingBuy = buy) }))
        assertEquals(TurnDecision.Buy("opened"), route(ctx("yes please open it") { copy(pendingBuy = buy) }))
        assertEquals(TurnDecision.Buy("declined"), route(ctx("no") { copy(pendingBuy = buy) }))
        assertEquals(TurnDecision.Buy("declined"), route(ctx("that's wrong") { copy(pendingBuy = buy) }))
        assertFalse("a question is not a yes", route(ctx("what's the return policy") { copy(pendingBuy = buy) }) is TurnDecision.Buy)
        assertFalse("yes with nothing pending never opens", route(ctx("yes")) is TurnDecision.Buy)
        assertFalse("an old read-back expires", route(ctx("yes") { copy(pendingBuy = buy.copy(at = now - 6 * 60_000)) }) is TurnDecision.Buy)
    }

    @Test fun buyNumberTwoReadsBackFirst() {
        assertEquals(TurnDecision.BuyAsk(2), route(ctx("buy number 2") { copy(resultCount = 5) }))
        assertEquals(TurnDecision.BuyAsk(1), route(ctx("I'll take the first one") { copy(resultCount = 5) }))
        assertFalse(route(ctx("buy number 2")) is TurnDecision.BuyAsk)
    }

    // ---- the held which-kind question (Dec 22 general rule, live path) ----
    @Test fun whatAreTheOptionsKeepsTheItem() {
        val d = route(ctx("what are the options?") { copy(pendingClarify = tie) })
        assertTrue("$d", d is TurnDecision.Clarify && d.result.meta == "repeat" && d.result.say!!.contains("bow ties"))
        val d2 = route(ctx("I don't know") { copy(pendingClarify = tie) })
        assertTrue("$d2", d2 is TurnDecision.Clarify && d2.result.resolved != null && d2.result.resolved!!.contains("tie"))
        val d3 = route(ctx("the second one") { copy(pendingClarify = tie) })
        assertTrue("$d3", d3 is TurnDecision.Clarify && d3.result.resolved!!.contains("bow"))
        assertTrue(route(ctx("never mind") { copy(pendingClarify = tie) }).let { it is TurnDecision.Clarify && it.result.cancel })
        assertTrue("a new item replaces the question", route(ctx("paper towels") { copy(pendingClarify = tie) }) is TurnDecision.ToModel)
    }

    // ---- name, voice mode, stop ----
    @Test fun theNameAnswerIsHandledOnThePhone() {
        assertEquals(TurnDecision.Name("set", "Dana"), route(ctx("my name is Dana") { copy(expectingName = true) }))
        assertEquals("skip", (route(ctx("skip") { copy(expectingName = true) }) as TurnDecision.Name).kind)
    }

    @Test fun betterAndCheaperByVoiceInTheCall() {
        val vm = VoiceMode(MapKeyValue()) { now }
        val d = route(ctx("use the cheaper voice"), vm)
        assertTrue(d is TurnDecision.VoiceCmd)
        d as TurnDecision.VoiceCmd
        // Dec 24 ONE mode: no switch, the call is never ended — one plain line
        assertFalse(d.said.endLiveCall)
        assertEquals("one", d.said.kind)
        assertTrue(d.said.line.contains("There's just one voice now"))
        assertEquals("better", vm.chosen())
        assertEquals("which", (route(ctx("which voice am I using"), vm) as TurnDecision.VoiceCmd).said.kind)
    }

    @Test fun stopOverHerQuietsHer() {
        assertEquals(TurnDecision.Stop, route(ctx("stop") { copy(herBusy = true) }))
        assertEquals(TurnDecision.Stop, route(ctx("wait") { copy(herBusy = true) }))
    }

    // ---- the search guard ----
    @Test fun neverSearchOnSilenceABareYesOrAnInventedItem() {
        val t = now
        assertFalse("bare yes", LiveGuards.searchAllowed("yeah", listOf("yeah"), t, t).ok)
        assertFalse("nothing said in this call", LiveGuards.searchAllowed("running shoes", emptyList(), 0, t).ok)
        assertFalse("nothing said for minutes", LiveGuards.searchAllowed("running shoes", listOf("running shoes"), t - 10 * 60_000, t).ok)
        assertFalse("an item he never said", LiveGuards.searchAllowed("laptop", listOf("find me running shoes"), t, t).ok)
        assertFalse("no item words at all", LiveGuards.searchAllowed("headphones", listOf("can you help me"), t, t).ok)
        assertTrue(LiveGuards.searchAllowed("running shoes", listOf("find me running shoes under fifty dollars"), t, t).ok)
        assertTrue("singular/plural and spelling", LiveGuards.searchAllowed("men's running shoe", listOf("I want mens running shoes"), t, t).ok)
        assertTrue("another language: the model translates", LiveGuards.searchAllowed("running shoes", listOf("נעלי ריצה"), t, t).ok)
        assertTrue("her question + his yes", LiveGuards.searchAllowed("paper towels", listOf("yes"), t, t, listOf("Do you mean paper towels?")).ok)
        assertTrue("the held which-kind item", LiveGuards.searchAllowed("bow ties", listOf("the second one"), t, t, listOf("men's tie", "bow ties")).ok)
    }

    companion object {
        const val STT = "A person shopping by voice in AIN Shop. Words they use: cart, carts, my cart, all my carts, checkout, add to my list, Walmart, Target, Amazon, Best Buy, Costco, Kroger, Meijer, Walgreens, CVS, Home Depot, IKEA, eBay, go to Walmart, back to the other store, all stores, compare, cheaper, under 50 dollars. They may mix English, Hebrew and Yiddish."
    }
}
