package com.ainshop.app.rules

import com.google.gson.JsonElement
import com.google.gson.JsonObject
import com.google.gson.JsonParser
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

// Free order items 4-6 (Dec 23, 2026): the Kotlin hearing rules give exactly the
// web answers (parity/hearing.json, made by running hearing.js + hearvocab.js +
// wholeitem.js): recognizer hints, sound-alike brands/items, the best of the
// alternate hearings, and the one short question when unsure.
class HearingParityTest {
    private fun cases(): List<JsonObject> {
        val stream = javaClass.classLoader!!.getResourceAsStream("parity/hearing.json") ?: error("missing parity/hearing.json")
        return JsonParser.parseReader(stream.reader()).asJsonObject.getAsJsonArray("cases").map { it.asJsonObject }
    }
    private fun JsonObject.s(k: String): String = get(k).asString
    private fun JsonElement?.isNull(): Boolean = this == null || this.isJsonNull

    private fun run(kind: String, f: (JsonObject) -> Pair<Any?, Any?>) {
        val list = cases().filter { it.get("kind").asString == kind }
        val fails = list.mapNotNull { c -> val (want, got) = f(c); if (want != got) "$c\n   want=$want\n   got =$got" else null }
        println("parity hearing $kind: ${list.size - fails.size}/${list.size}")
        assertTrue(fails.take(6).joinToString("\n"), fails.isEmpty())
        assertTrue("no $kind cases", list.isNotEmpty())
    }

    private fun fixedOf(o: JsonObject): Pair<String, List<List<String>>> =
        o.s("text") to o.getAsJsonArray("changes").map { val c = it.asJsonObject; listOf(c.s("from"), c.s("to"), c.s("kind")) }
    private fun fixedOf(f: Hearing.Fixed): Pair<String, List<List<String>>> = f.text to f.changes.map { listOf(it.from, it.to, it.kind) }

    private fun pickOf(o: JsonElement?): List<Any?>? {
        if (o.isNull()) return null
        val p = o!!.asJsonObject
        val r = p.get("runnerUp")
        return listOf(p.s("text"), p.s("raw"), p.get("index").asInt, p.get("score").asDouble, p.get("ratio").asDouble, p.get("hasItem").asBoolean,
            p.s("brand"), p.get("fragment").asBoolean, if (p.get("confidence").isNull()) null else p.get("confidence").asDouble,
            p.getAsJsonArray("changes").map { val c = it.asJsonObject; listOf(c.s("from"), c.s("to"), c.s("kind")) },
            if (r.isNull()) null else r.asJsonObject.let { listOf(it.s("text"), it.get("score").asDouble, it.get("hasItem").asBoolean, it.get("ratio").asDouble) })
    }
    private fun pickOf(p: Hearing.Pick?): List<Any?>? = p?.let {
        listOf(it.text, it.raw, it.index, it.score, it.ratio, it.hasItem, it.brand, it.fragment, it.confidence,
            it.changes.map { c -> listOf(c.from, c.to, c.kind) }, it.runnerUp?.let { r -> listOf(r.text, r.score, r.hasItem, r.ratio) })
    }
    private fun askOf(o: JsonObject): List<Any?> = if (!o.get("ask").asBoolean) listOf(false) else
        listOf(true, o.s("kind"), o.s("line"), o.getAsJsonArray("options").map { it.asString })
    private fun askOf(a: Hearing.Ask): List<Any?> = if (!a.ask) listOf(false) else listOf(true, a.kind, a.line, a.options)
    private fun answerOf(o: JsonElement?): List<Any?>? = if (o.isNull()) null else o!!.asJsonObject.let {
        listOf(if (it.has("pick")) it.s("pick") else null, it.has("again") && it.get("again").asBoolean)
    }
    private fun answerOf(a: Hearing.Answer?): List<Any?>? = a?.let { listOf(it.pick, it.again) }

    @Test fun constantsAndHints() {
        val c = cases().first { it.get("kind").asString == "consts" }
        assertEquals(c.get("CONF_LOW").asDouble, Hearing.CONF_LOW, 0.0)
        assertEquals(c.get("CLOSE").asDouble, Hearing.CLOSE, 0.0)
        assertEquals(c.get("PROMPT_MAX").asInt, Hearing.PROMPT_MAX)
        assertEquals("same hint words as the web (item 4)", c.getAsJsonArray("hints").map { it.asString }, Hearing.hintWords())
        assertEquals(c.getAsJsonArray("hints10").map { it.asString }, Hearing.hintWords(10))
        assertEquals("same speech-to-text hint as the web live call", c.s("prompt"), Hearing.promptHint())
        // Dec 24: the brand alias table (misspelling -> brand) is the same data as the web
        val al = c.getAsJsonObject("alias")
        assertEquals("same brand alias table as the web", al.keySet().associateWith { al.get(it).asString }, WholeItem.BRAND_ALIAS)
        // Dec 24 general rule: the same written variants found in the ONE brand list (no table)
        assertEquals("same brand variants as the web", c.getAsJsonArray("variants").map { it.asString }, Hearing.brandVariants())
        val own = c.getAsJsonArray("listenOwn").map { it.asString }
        assertEquals("same listener hint list (his words first) as the web", c.getAsJsonArray("listen").map { it.asString }, Hearing.listenHints(own))
        assertEquals(c.getAsJsonArray("listen10").map { it.asString }, Hearing.listenHints(own, 10))
        assertEquals(c.getAsJsonArray("listenNone").map { it.asString }, Hearing.listenHints(emptyList(), 80))
    }
    @Test fun skeletons() = run("skeleton") { c -> listOf(c.s("out"), c.get("known").asBoolean, c.get("item").asBoolean) to listOf(Hearing.skeleton(c.s("word")), Hearing.isKnown(c.s("word")), Hearing.isItem(c.s("word"))) }
    @Test fun spellings() = run("spell") { c -> c.s("out") to Hearing.spell(c.s("word")) }
    @Test fun soundFixes() = run("fix") { c -> fixedOf(c.getAsJsonObject("out")) to fixedOf(Hearing.soundFix(c.s("text"))) }
    @Test fun picksAndAsks() = run("pick") { c ->
        val alts = c.getAsJsonArray("alts").map { val a = it.asJsonObject; Hearing.Alt(a.s("text"), a.get("confidence").asDouble) }
        val p = Hearing.pick(alts)
        val u = Hearing.unsure(p)
        val ans = c.getAsJsonArray("answers").map { val a = it.asJsonObject; answerOf(a.get("out")) }
        val gotAns = if (u.ask) c.getAsJsonArray("answers").map { answerOf(Hearing.resolveAsk(it.asJsonObject.s("answer"), u)) } else emptyList()
        listOf(pickOf(c.get("pick")), askOf(c.getAsJsonObject("unsure")), ans) to listOf(pickOf(p), askOf(u), gotAns)
    }
    @Test fun resolves() = run("resolve") { c ->
        val a = c.getAsJsonObject("ask")
        val ask = Hearing.Ask(true, a.s("kind"), a.s("line"), a.getAsJsonArray("options").map { it.asString })
        c.getAsJsonArray("answers").map { answerOf(it.asJsonObject.get("out")) } to c.getAsJsonArray("answers").map { answerOf(Hearing.resolveAsk(it.asJsonObject.s("answer"), ask)) }
    }

    // The cases Nati named, in plain words.
    @Test fun natisCases() {
        assertEquals("sam edelman shoes size 10", Hearing.soundFix("sam edleman shoes size 10").text)
        assertEquals("socks", Hearing.soundFix("soks").text)
        assertEquals("couch", Hearing.soundFix("couch").text)   // a word we know is never changed
        val clear = Hearing.pick(listOf(Hearing.Alt("men's socks size 12", 0.9), Hearing.Alt("men's sacks size 12", 0.4)))
        assertFalse("a clear request gets no question", Hearing.unsure(clear).ask)
        val whole = Hearing.pick(listOf(Hearing.Alt("sam", 0.8), Hearing.Alt("sam edelman shoes size 10", 0.7)))
        assertEquals("never a fragment over the whole sentence", "sam edelman shoes size 10", whole!!.text)
        val close = Hearing.pick(listOf(Hearing.Alt("nike shoes", 0.55), Hearing.Alt("nike socks", 0.53)))
        val ask = Hearing.unsure(close)
        assertTrue(ask.ask); assertEquals("Did you say nike shoes, or nike socks?", ask.line)
        assertEquals("nike socks", Hearing.resolveAsk("the second one", ask)!!.pick)
    }
}
