package com.ainshop.app.rules

import com.google.gson.JsonObject
import com.google.gson.JsonParser
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

// Phase 2 (Dec 22, 2026): the Kotlin whole-sentence rules give exactly the web
// answers (parity/wholeitem.json, made by running wholeitem.js + turntalk.js).
// Nati's case "Sam Edelman shoes size 10" (searched as "sam", "edelman", …) and
// general brand + item + size, fragment-merge and socks-size-12 cases.
class WholeItemParityTest {
    private fun cases(): List<JsonObject> {
        val stream = javaClass.classLoader!!.getResourceAsStream("parity/wholeitem.json") ?: error("missing parity/wholeitem.json")
        return JsonParser.parseReader(stream.reader()).asJsonObject.getAsJsonArray("cases").map { it.asJsonObject }
    }
    private fun JsonObject.s(k: String): String = get(k).asString
    private fun turns(c: JsonObject) = c.getAsJsonArray("turns").map { val t = it.asJsonObject; WholeItem.Turn(t.get("text").asString, t.get("at").asLong) }

    private fun run(kind: String, f: (JsonObject) -> Pair<Any?, Any?>) {
        val list = cases().filter { it.get("kind").asString == kind }
        val fails = list.mapNotNull { c -> val (want, got) = f(c); if (want != got) "$c\n   want=$want got=$got" else null }
        println("parity wholeitem $kind: ${list.size - fails.size}/${list.size}")
        assertTrue(fails.joinToString("\n"), fails.isEmpty())
        assertTrue("no $kind cases", list.isNotEmpty())
    }

    @Test fun constants() {
        val c = cases().first { it.get("kind").asString == "consts" }
        assertEquals(c.get("HOLD_MS").asLong, WholeItem.HOLD_MS)
        assertEquals(c.get("JOIN_MS").asLong, WholeItem.JOIN_MS)
        assertEquals("the ONE brand list", c.get("brands").asInt, WholeItem.MULTI_BRANDS.size + WholeItem.SINGLE_BRANDS.size)
    }
    @Test fun fragments() = run("text") { c -> c.get("fragment").asBoolean to WholeItem.isFragment(c.s("text")) }
    @Test fun normAndStrip() = run("text") { c -> (c.s("norm") to c.s("strip")) to (WholeItem.norm(c.s("text")) to WholeItem.stripLead(c.s("text"))) }
    @Test fun brandSizeAudience() = run("text") { c -> listOf(c.s("brand"), c.s("size"), c.s("audience")) to listOf(WholeItem.brandIn(c.s("text")), WholeItem.sizeOf(c.s("text")), WholeItem.audienceOf(c.s("text"))) }
    @Test fun askLine() = run("text") { c -> c.s("ask") to WholeItem.fragmentAsk(c.s("text")) }
    @Test fun merges() = run("merge") { c -> c.s("out") to WholeItem.merge(c.s("a"), c.s("b")) }
    @Test fun sentences() = run("sentence") { c -> c.s("out") to WholeItem.sentenceOf(turns(c), c.get("now").asLong) }
    @Test fun wholeQueries() = run("whole") { c -> c.s("out") to WholeItem.wholeQuery(c.s("query"), turns(c), c.get("now").asLong) }
    @Test fun keepParts() = run("keep") { c -> c.s("out") to WholeItem.keepParts(c.s("original"), c.s("chosen")) }

    @Test fun natisShoeSearchIsOneItem() {
        val t = listOf(WholeItem.Turn("sam", 0), WholeItem.Turn("edelman", 2000), WholeItem.Turn("shoes size 10", 4000))
        assertTrue(WholeItem.isFragment("sam"))
        for (q in listOf("sam", "edelman", "sam edelman size 10", "shoes")) assertEquals(q, "sam edelman shoes size 10", WholeItem.wholeQuery(q, t, 5000))
        assertEquals("sam edelman dress shoes size 10", WholeItem.keepParts("Sam Edelman shoes size 10", "dress shoes"))
        val held = PendingClarify("shoes", listOf("sneakers", "dress shoes", "boots"), said = "Sam Edelman shoes size 10")
        assertEquals("sam edelman dress shoes size 10", ClarifyResolver.resolve("the second one", held).resolved)
        assertEquals("mens crew socks size 12", ClarifyResolver.resolve("crew", PendingClarify("socks", listOf("crew socks", "ankle socks"), said = "men's socks size 12")).resolved)
    }
}
