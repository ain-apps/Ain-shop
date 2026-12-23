package com.ainshop.app.live

import com.ainshop.app.data.ClarifyPayload
import com.ainshop.app.data.DetailsResponse
import com.ainshop.app.data.Product
import com.ainshop.app.data.SearchResponse
import com.ainshop.app.rules.PendingBuy
import com.ainshop.app.rules.PendingClarify
import com.ainshop.app.rules.StoreGate
import com.google.gson.JsonObject
import com.google.gson.JsonParser
import kotlinx.coroutines.runBlocking
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/** A fake app: records searches, holds results and the open questions. */
open class FakeToolHost : LiveToolHost {
    val searches = ArrayList<Triple<String, JsonObject, Boolean?>>()
    var nextResponse: SearchResponse? = null
    var nextError: String? = null
    var res: List<Product> = emptyList()
    var total = 0
    var shownN = 0
    override suspend fun liveSearch(query: String, args: JsonObject, broadOk: Boolean?): SearchOutcome {
        searches.add(Triple(query, args, broadOk))
        nextError?.let { return SearchOutcome(error = it) }
        val r = nextResponse ?: SearchResponse(query = query, products = products(query, 7), total = 7)
        if (r.clarify == null) { res = r.products; total = r.total }
        return SearchOutcome(response = r)
    }
    override fun results() = res
    override fun totalResults() = total
    override fun shown() = shownN
    override fun setShown(n: Int) { shownN = n }
    override fun currentIndex() = if (res.isEmpty()) -1 else 0
    override suspend fun details(index: Int): DetailsResponse? = null
    override var pendingClarify: PendingClarify? = null
    override var pendingBuy: PendingBuy? = null

    companion object {
        fun products(q: String, n: Int) = (1..n).map { Product(title = "$q model $it", price = 10.0 * it + 0.49, store = if (it % 2 == 0) "Target" else "Walmart", url = "https://store.example/$it", inStock = it != 3) }
    }
}

class LiveToolsTest {
    private val ok = LiveGuards.Verdict(true)
    private fun args(json: String) = JsonParser.parseString(json).asJsonObject

    @Test fun searchReadsTheTopThreeFromTheServerAnswerOnly() = runBlocking {
        val h = FakeToolHost()
        val r = LiveTools(h) { ok }.run("search_products", args("{\"query\":\"running shoes\",\"max_price\":50}"))
        assertEquals(1, h.searches.size)
        assertEquals("running shoes", h.searches[0].first)
        assertEquals(50.0, h.searches[0].second.get("max_price").asDouble, 0.0)
        assertEquals(7, r.output.get("found").asInt)
        assertEquals(3, r.output.getAsJsonArray("first").size())
        val speak = r.output.get("speak_first_3").asString
        assertTrue(speak, speak.startsWith("1. running shoes model 1, 10 dollars and 49 cents at Walmart, in stock."))
        assertTrue(speak.contains("3. running shoes model 3, 30 dollars and 49 cents at Walmart, out of stock."))
        assertTrue(r.output.get("say_if_silent").asString.startsWith("I found 7 results for running shoes."))
        assertTrue(r.output.get("more_available").asBoolean)
        assertTrue(r.resultsReady)
        assertEquals(3, h.shownN)
    }

    @Test fun moreResultsAreTheNextThreeNumberedOn() = runBlocking {
        val h = FakeToolHost()
        val t = LiveTools(h) { ok }
        t.run("search_products", args("{\"query\":\"mugs\"}"))
        val m = t.run("more_results", JsonObject()).output
        assertEquals(listOf(4, 5, 6), m.getAsJsonArray("items").map { it.asJsonObject.get("item").asInt })
        assertTrue(m.get("speak_next_3").asString.startsWith("4. mugs model 4"))
        val m2 = t.run("more_results", JsonObject()).output
        assertEquals(1, m2.getAsJsonArray("items").size())
        assertFalse(m2.get("more_available").asBoolean)
        assertTrue(t.run("more_results", JsonObject()).output.get("note").asString.contains("all of them"))
    }

    @Test fun theGuardStopsASearchBeforeTheServerIsAsked() = runBlocking {
        val h = FakeToolHost()
        val r = LiveTools(h) { LiveGuards.Verdict(false, LiveGuards.NO_TURN_NOTE) }.run("search_products", args("{\"query\":\"laptop\"}"))
        assertEquals(0, h.searches.size)
        assertEquals("not searched", r.output.get("error").asString)
        assertFalse(r.resultsReady)
    }

    @Test fun aServerWhichKindQuestionIsHeldOnThePhone() = runBlocking {
        val h = FakeToolHost()
        h.nextResponse = SearchResponse(command = "clarify", needsType = true, say = "What kind of men's tie — neckties, bow ties, or skinny ties?", clarify = ClarifyPayload("men's tie", listOf("neckties", "bow ties", "skinny ties")))
        val r = LiveTools(h) { ok }.run("search_products", args("{\"query\":\"men's tie\"}"))
        assertTrue(r.output.get("needs_type").asBoolean)
        assertEquals("men's tie", h.pendingClarify!!.item)
        assertEquals("What kind of men's tie — neckties, bow ties, or skinny ties?", r.output.get("question").asString)
    }

    @Test fun clarifyAnswersFollowTheSameResolverAsIphone() = runBlocking {
        val h = FakeToolHost()
        val t = LiveTools(h) { ok }
        val ask = t.run("ask_which_kind", args("{\"item\":\"men's tie\",\"options\":[\"neckties\",\"bow ties\",\"skinny ties\"]}")).output
        assertEquals("What kind of men's tie — neckties, bow ties, or skinny ties?", ask.get("question").asString)
        val rep = t.run("answer_pending", args("{\"answer\":\"what are the options?\"}")).output
        assertEquals("repeat_options", rep.get("answered").asString)
        assertTrue(rep.get("say").asString.contains("bow ties"))
        assertEquals("no search for a meta question", 0, h.searches.size)
        assertNotNull("the item is kept", h.pendingClarify)
        val tour = t.run("app_tour", JsonObject()).output
        assertTrue("never the tour while the question is open", tour.get("say").asString.contains("skinny ties"))
        t.run("answer_pending", args("{\"answer\":\"I don't know\"}"))
        assertEquals(1, h.searches.size)
        assertTrue(h.searches[0].first.contains("tie"))
        assertEquals(true, h.searches[0].third)
        assertNull(h.pendingClarify)
        t.run("ask_which_kind", args("{\"item\":\"screws\",\"options\":[\"wood screws\",\"drywall screws\"]}"))
        assertEquals("cancel", t.run("answer_pending", args("{\"answer\":\"never mind\"}")).output.get("answered").asString)
        assertFalse(t.run("ask_which_kind", args("{\"item\":\"faucet\",\"options\":[\"kitchen faucet\"]}")).output.get("ok").asBoolean)
    }

    @Test fun buyingNeverOpensFromATool() = runBlocking {
        val h = FakeToolHost()
        val t = LiveTools(h) { ok }
        t.run("search_products", args("{\"query\":\"kettle\"}"))
        val r = t.run("checkout_prepare", args("{\"item\":2}")).output
        assertFalse(r.get("opened").asBoolean)
        assertEquals(2, h.pendingBuy!!.n)
        assertEquals(StoreGate.buyFactsLine(LiveTools.buyItemOf(h.res[1]), 2), r.get("say_exactly").asString)
        assertTrue(r.get("say_exactly").asString.endsWith("Is this right?"))
        assertTrue(r.get("say_exactly").asString.contains("Total about $20.49 — not confirmed yet"))
        assertTrue(r.get("say_exactly").asString.contains("Returns not shown."))
        assertFalse(t.run("checkout_go", JsonObject()).output.get("opened").asBoolean)
        assertFalse(t.run("open_product", args("{\"item\":1}")).output.get("opened").asBoolean)
        assertEquals("open_product also only reads back", 1, h.pendingBuy!!.n)
        h.pendingBuy = null
        assertEquals("not_confirmed", t.run("checkout_go", JsonObject()).output.get("error").asString)
    }

    @Test fun failuresAreSaidPlainly() = runBlocking {
        val h = FakeToolHost(); h.nextError = "offline"
        val r = LiveTools(h) { ok }.run("search_products", args("{\"query\":\"kettle\"}")).output
        assertTrue(r.get("say_if_silent").asString.startsWith("I'm offline"))
        assertTrue(LiveTools(FakeToolHost()) { ok }.run("end_conversation", JsonObject()).endCall)
        assertEquals("unknown tool", LiveTools(FakeToolHost()) { ok }.run("camera_open", JsonObject()).output.get("error").asString)
    }

    @Test fun cuesBeepAndBuzz() {
        // apply-five item 5 (Dec 22, 2026): every event its own feel; stop = one long SOFT buzz
        assertEquals(CueAction(Tone.HIGH, listOf(LiveCues.BUZZ_MS)), LiveCues.actionFor(Cue.LISTEN_START, true))
        assertEquals(CueAction(Tone.LOW, listOf(250L), LiveCues.SOFT_AMPLITUDE), LiveCues.actionFor(Cue.LISTEN_STOP, true))
        assertEquals("beeps off: still the buzz", CueAction(null, listOf(LiveCues.BUZZ_MS)), LiveCues.actionFor(Cue.LISTEN_START, false))
        assertTrue(LiveCues.actionFor(Cue.RESULTS_READY, true).let { it.tone == null && it.vibrateMs == listOf(120L, 80L, 30L) })
        assertTrue("her answer starting no longer buzzes (it felt like results)", LiveCues.actionFor(Cue.ANSWER_READY, true).let { it.tone == null && it.vibrateMs.isEmpty() })
    }
}
