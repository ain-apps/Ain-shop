package com.ainshop.app.rules

import com.ainshop.app.live.MapKeyValue
import com.google.gson.JsonElement
import com.google.gson.JsonObject
import com.google.gson.JsonParser
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

// Dec 24, 2026 (memory + ONE mode): the Kotlin memory rules give exactly the web answers
// (parity/memory.json, made by running hearing.js + profilememory.js): the numbers/sizes rule,
// his personal word list, "remember …" words, yes/no, corrections, the soft order, the
// AI memory rule and the "what do you remember about me" line.
class MemoryParityTest {
    private fun cases(): List<JsonObject> {
        val stream = javaClass.classLoader!!.getResourceAsStream("parity/memory.json") ?: error("missing parity/memory.json")
        return JsonParser.parseReader(stream.reader()).asJsonObject.getAsJsonArray("cases").map { it.asJsonObject }
    }
    private fun JsonObject.s(k: String): String = get(k).asString
    private fun JsonElement?.isNull(): Boolean = this == null || this.isJsonNull

    private fun run(kind: String, f: (JsonObject) -> Pair<Any?, Any?>) {
        val list = cases().filter { it.get("kind").asString == kind }
        val fails = list.mapNotNull { c -> val (want, got) = f(c); if (want != got) "$c\n   want=$want\n   got =$got" else null }
        println("parity memory $kind: ${list.size - fails.size}/${list.size}")
        assertTrue(fails.take(6).joinToString("\n"), fails.isEmpty())
        assertTrue("no $kind cases", list.isNotEmpty())
    }
    private fun fixedOf(o: JsonObject): Pair<String, List<List<String>>> =
        o.s("text") to o.getAsJsonArray("changes").map { val c = it.asJsonObject; listOf(c.s("from"), c.s("to"), c.s("kind")) }
    private fun fixedOf(f: Hearing.Fixed): Pair<String, List<List<String>>> = f.text to f.changes.map { listOf(it.from, it.to, it.kind) }
    private fun mapOf(o: JsonElement?): Map<String, String>? = if (o.isNull()) null else o!!.asJsonObject.entrySet().associate { it.key to it.value.asString }

    private fun state(o: JsonObject): ProfileMemory.State = ProfileMemory.fromJson(o.toString())
    private fun extras(o: JsonObject): ProfileMemory.Extras = ProfileMemory.Extras(
        name = o.get("name").let { if (it.isNull()) null else it.asString },
        sizes = o.getAsJsonObject("sizes").entrySet().associate { it.key to it.value.asString },
        favorites = o.getAsJsonArray("favorites").map { it.asString },
        excluded = o.getAsJsonArray("excluded").map { it.asString },
        voice = o.s("voice"), listCount = o.get("listCount").asInt,
        budget = o.get("budget").let { if (it.isNull()) null else it.asString },   // test 140 round 2
        temporary = o.get("temporary")?.let { !it.isJsonNull && it.asBoolean } ?: false,
    )

    @Test fun constants() {
        val c = cases().first { it.get("kind").asString == "consts" }
        assertEquals("same memory question as the web", c.s("ASK_LINE"), ProfileMemory.ASK_LINE)
        assertEquals(c.s("KEY"), ProfileMemory.KEY)
    }
    @Test fun numbersRule() = run("numbers") { c -> fixedOf(c.getAsJsonObject("out")) to fixedOf(Hearing.numbers(c.s("text"))) }
    @Test fun personalWords() = run("personal") { c ->
        val list = c.getAsJsonArray("list").map { val w = it.asJsonObject; Hearing.Word(w.s("heard"), w.s("meant")) }
        fixedOf(c.getAsJsonObject("out")) to fixedOf(Hearing.personalFix(c.s("text"), list))
    }
    @Test fun parses() = run("parse") { c -> mapOf(c.get("out")) to ProfileMemory.parse(c.s("text")) }
    @Test fun yesNo() = run("yesno") { c -> (if (c.get("out").isNull()) null else c.s("out")) to ProfileMemory.yesNo(c.s("text")) }
    @Test fun corrections() = run("correction") { c ->
        mapOf(c.get("out")) to ProfileMemory.correctionPair(c.s("prev"), c.s("corr"))?.let { kotlin.collections.mapOf("heard" to it.heard, "meant" to it.meant) }
    }
    @Test fun softOrder() = run("rank") { c ->
        val items = c.getAsJsonArray("items").map { it.asJsonObject }
        val out = c.getAsJsonObject("out")
        val want = out.getAsJsonArray("list").map { it.asJsonObject.s("title") } to out.getAsJsonArray("used").map { val u = it.asJsonObject; u.s("name") to u.s("how") }
        val r = ProfileMemory.rank(items, state(c.getAsJsonObject("state")), { it.s("title") }, { it.s("store") })
        want to (r.list.map { it.s("title") } to r.used.map { it.name to it.how })
    }
    @Test fun aiRule() = run("airule") { c -> c.s("out") to ProfileMemory.aiRule(state(c.getAsJsonObject("state")), extras(c.getAsJsonObject("extras"))) }
    @Test fun readBack() = run("readback") { c -> c.s("out") to ProfileMemory.readBackLine(state(c.getAsJsonObject("state")), extras(c.getAsJsonObject("extras"))) }

    // test 138 round 2 (Nati, Dec 27: "Make everything on, memory not only test, live too.", intentional change):
    // memory is ON unless he turns it off; the first save under the default says so once; his "off" always wins.
    @Test fun memoryIsOnByDefaultThenRemember() {
        val kv = MapKeyValue(); val m = ProfileMemory.Store(kv)
        assertEquals("yes", m.consent()); assertTrue(m.on()); assertTrue(m.byDefault()); assertNull(m.rawConsent())
        assertEquals("Got it, you like Nike. I'll put it first when it fits, and still show everything else. " + ProfileMemory.DEFAULT_NOTE, m.command("remember I like Nike"))
        assertFalse(m.askPending())
        assertNull("a plain save never stores an answer for him", m.rawConsent())
        assertEquals("Got it, you like Adidas. I'll put it first when it fits, and still show everything else.", m.command("remember I like Adidas"))
        assertTrue(kv.map[ProfileMemory.KEY]!!.contains("nike"))
        assertTrue(m.command("what do you remember about me")!!.contains("Brands you like: Nike and Adidas."))
        assertEquals("Done, I forgot nike.", m.command("forget Nike"))
        assertEquals("", m.afterSizeSaved())   // no memory question: memory is already on
    }
    @Test fun offMeansNothingSaved() {
        val kv = MapKeyValue(); val m = ProfileMemory.Store(kv)
        m.command("turn off memory")
        assertEquals("no", m.rawConsent()); assertFalse(m.on())
        assertEquals("Memory is off, so I didn't save that. You can switch memory back on any time.", m.command("remember I like Adidas"))
        assertFalse(kv.map[ProfileMemory.KEY]!!.contains("adidas"))
        assertNull("memory off: 'I bought milk' goes on as before", m.command("I bought milk"))
        assertFalse(m.noteHeard("red shoes"))
        assertEquals("sam edleman", m.fixHeard("sam edleman").text)
        assertEquals("no", m.consent())   // still off after everything else
    }
    @Test fun wipeNeedsYes() {
        var others = 0
        val m = ProfileMemory.Store(MapKeyValue(), object : ProfileMemory.Hooks { override fun clearOthers() { others++ } })
        m.setConsent("yes"); m.command("remember I like Nike")
        assertEquals(ProfileMemory.WIPE_QUESTION + " Yes or no?", m.command("delete my memory"))
        assertEquals("Okay, I kept everything.", m.answerOnly("no"))
        assertEquals(1, m.load().brands.size)
        m.command("delete my memory")
        assertEquals("Done. I deleted my memory of you from this phone.", m.answerOnly("yes"))
        assertEquals(0, m.load().brands.size); assertEquals(1, others)
        assertEquals("his own answer (yes) is a setting: deleting the memory keeps it", "yes", m.rawConsent())
    }
    @Test fun correctionsAndHeardRecord() {
        val m = ProfileMemory.Store(MapKeyValue()); m.setConsent("yes")
        assertEquals("edleman", m.noteCorrection("sam edleman boots", "sam edelman boots")!!.heard)
        assertEquals("sam edelman boots", m.fixHeard("sam edleman boots").text)
        assertTrue(m.noteHeard("red shoes size 10"))
        assertEquals("The last things I heard, newest first: red shoes size 10.", m.heardLine())
        assertEquals("Done. I deleted what I heard from this phone.", m.command("delete what you heard"))
        val ranked = m.rankResults(listOf("Walmart socks" to "Walmart", "Nike socks" to "Target"), { it.first }, { it.second })
        assertEquals("Walmart socks", ranked[0].first)   // nothing liked yet: same order
        m.command("remember I like Nike")
        val r2 = m.rankResults(listOf("Walmart socks" to "Walmart", "Nike socks" to "Target"), { it.first }, { it.second })
        assertEquals(listOf("Nike socks", "Walmart socks"), r2.map { it.first })
        assertEquals(2, r2.size)   // soft: nothing hidden
        assertEquals("Yes. I put Nike first, because you like it. Nothing was hidden.", m.whyLine())
    }
}
