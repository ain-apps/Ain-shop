package com.ainshop.app.rules

import com.ainshop.app.live.MapKeyValue
import com.google.gson.JsonElement
import com.google.gson.JsonObject
import com.google.gson.JsonParser
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

// test 137 (Dec 27, 2026, Nati: "Let's do it."): learning his words slowly — the Kotlin rules give exactly
// the web answers (parity/learn.json, made by running hearlearn.js with hearing.js + profilememory.js),
// plus the phone-only state rules (3 sightings, memory consent, accent help OFF sends nothing, personal wins).
class LearnParityTest {
    private fun cases(kind: String): List<JsonObject> {
        val stream = javaClass.classLoader!!.getResourceAsStream("parity/learn.json") ?: error("missing parity/learn.json")
        return JsonParser.parseReader(stream.reader()).asJsonObject.getAsJsonArray("cases").map { it.asJsonObject }.filter { it.get("kind").asString == kind }
    }
    private fun JsonElement?.str(): String? = if (this == null || isJsonNull) null else asString
    private fun pairs(e: JsonElement?): String = if (e == null || e.isJsonNull) "null" else e.asJsonArray.joinToString(";") { val o = it.asJsonObject; o.get("heard").asString + ">" + o.get("meant").asString + (if (o.get("shared")?.asBoolean == true) "*" else "") }
    private fun shared(o: JsonObject) = HearLearn.Shared("", o.get("heard")?.asString ?: "", o.get("meant")?.asString ?: "", o.get("clear")?.asBoolean == true, o.get("off")?.asBoolean == true)
    private fun check(kind: String, list: List<JsonObject>, f: (JsonObject) -> Pair<Any?, Any?>) {
        val fails = list.mapNotNull { c -> val (want, got) = f(c); if (want != got) "$c\n   web=$want android=$got" else null }
        println("parity learn $kind: ${list.size - fails.size}/${list.size}")
        assertTrue("$kind: no cases", list.isNotEmpty())
        assertTrue(fails.joinToString("\n"), fails.isEmpty())
    }

    @Test fun constants() {
        val c = cases("consts").first()
        assertEquals(c.get("ACTIVATE").asInt, HearLearn.ACTIVATE)
        assertEquals(c.get("CAND_MAX").asInt, HearLearn.CAND_MAX)
        assertEquals(c.get("DAILY_MAX").asInt, HearLearn.DAILY_MAX)
        assertEquals(c.get("ASK_LINE").asString, HearLearn.ASK_LINE)
        assertEquals(c.get("SHARE_KEY").asString, HearLearn.SHARE_KEY)
        assertEquals(c.get("KEY").asString, HearLearn.KEY)
        val d = c.getAsJsonObject("DEFAULTS"); for (k in d.keySet()) assertEquals(k, d.get(k).asBoolean, HearLearn.DEFAULTS[k])
    }
    @Test fun pairsFromTranscriptAndQuery() = check("pairs", cases("pairs")) { c ->
        pairs(c.get("out")) to HearLearn.pairsFrom(c.get("transcript").asString, c.get("query").asString).joinToString(";") { it.heard + ">" + it.meant }
    }
    @Test fun cleanPair() = check("clean", cases("clean")) { c ->
        val o = c.get("out"); val want = if (o == null || o.isJsonNull) "null" else o.asJsonObject.let { it.get("heard").asString + ">" + it.get("meant").asString }
        want to (HearLearn.cleanPair(c.get("heard").asString, c.get("meant").asString, c.get("name").asString)?.let { it.heard + ">" + it.meant } ?: "null")
    }
    @Test fun sharedUsable() = check("usable", cases("usable")) { c -> c.get("out").asBoolean to HearLearn.sharedUsable(shared(c.getAsJsonObject("fix"))) }
    @Test fun personalWinsOverShared() = check("merge", cases("merge")) { c ->
        val p = c.getAsJsonArray("personal").map { val o = it.asJsonObject; Hearing.Word(o.get("heard").asString, o.get("meant").asString) }
        val s = c.getAsJsonArray("shared").map { shared(it.asJsonObject) }
        pairs(c.get("out")) to HearLearn.mergeLists(p, s).joinToString(";") { it.heard + ">" + it.meant + (if (it.shared) "*" else "") }
    }
    @Test fun bareCorrection() = check("bare", cases("bare")) { c -> c.get("out").str() to HearLearn.bareCorrection(c.get("text").asString, c.get("her").asString) }
    @Test fun wrongNext() = check("wrong", cases("wrong")) { c -> c.get("out").asBoolean to HearLearn.wrongNext(c.get("text").asString) }
    @Test fun soundClose() = check("sound", cases("sound")) { c -> c.get("out").asInt to HearLearn.soundClose(c.get("h").asString, c.get("g").asString) }

    // ---- phone state (same rules as web hearlearn.js; tests/test-learn-slowly.mjs checks the web side) ----
    private class Fake(var mem: Boolean = true) : HearLearn.Hooks {
        var t = 1_000_000L; val learned = ArrayList<Pair<String, String>>(); val sent = ArrayList<String>()
        override fun memoryOn() = mem
        override fun learnWord(heard: String, meant: String): Boolean { learned.add(heard to meant); return true }
        override fun send(body: String) { sent.add(body) }
        override fun now() = t
    }
    private fun firstPair(): Pair<String, String>? {
        // any parity case whose web answer found a pair is a real learnable example (no item list here)
        val c = cases("pairs").firstOrNull { it.getAsJsonArray("out").size() > 0 } ?: return null
        return c.get("transcript").asString to c.get("query").asString
    }
    @Test fun silentLearningNeedsThreeSeparateTurns() {
        val (t, q) = firstPair() ?: return
        val f = Fake(); val s = HearLearn.Store(MapKeyValue(), f)
        s.observe(t, q); f.t += 5_000; s.observe(t, q)              // a retried search within 20 s counts once
        assertTrue("not before the 3rd turn", f.learned.isEmpty())
        f.t += 30_000; s.observe(t, q)
        assertTrue("still only 2 separate turns", f.learned.isEmpty())
        f.t += 30_000; val r = s.observe(t, q)
        assertEquals(1, f.learned.size); assertEquals(1, r!!.activated.size)
        f.t += 30_000; s.observe(t, q)
        assertEquals("learned once", 1, f.learned.size)
    }
    @Test fun memoryOffLearnsNothingAndAccentHelpOffSendsNothing() {
        val (t, q) = firstPair() ?: return
        val f = Fake(mem = false); val s = HearLearn.Store(MapKeyValue(), f)
        assertNull(s.observe(t, q))
        repeat(5) { f.t += 30_000; s.observe(t, q); s.outcome("yes thanks") }
        assertTrue(f.learned.isEmpty()); assertTrue(f.sent.isEmpty())
        assertEquals(0, s.queueShare(listOf(HearLearn.Pair2("edleman", "edelman")), true))
        assertTrue("accent help is OFF by default", !s.shareOn())
    }
    @Test fun accentHelpOnSendsTextPairsOnlyOncePerDay() {
        val kv = MapKeyValue(); val f = Fake(); val s = HearLearn.Store(kv, f)
        s.setShare(true)
        assertEquals(1, s.queueShare(listOf(HearLearn.Pair2("edleman", "edelman")), true))
        assertEquals("same pair same day: once", 0, s.queueShare(listOf(HearLearn.Pair2("edleman", "edelman")), true))
        assertEquals("digits never sent", 0, s.queueShare(listOf(HearLearn.Pair2("size 10", "size ten")), true))
        val body = JsonParser.parseString(f.sent.single()).asJsonObject
        assertEquals(setOf("device", "pairs"), body.keySet())
        assertEquals(setOf("heard", "meant", "ok", "lang"), body.getAsJsonArray("pairs")[0].asJsonObject.keySet())
        assertTrue(Regex("^[a-f0-9]{32}$").matches(body.get("device").asString))
        s.setShare(false); assertEquals(0, s.queueShare(listOf(HearLearn.Pair2("sketchers", "skechers")), true))
    }
    @Test fun readbackSwitchDefaultsOffAndCanBeTurnedOn() {
        val kv = MapKeyValue(); val s = HearLearn.Store(kv)
        assertEquals(false, s.flag("readback")); assertEquals(true, s.flag("ownfirst"))
        s.setFlag("readback", true); assertEquals(true, s.flag("readback"))
    }
    @Test fun ownFixPersonalFirstSharedOnlyApproved() {
        val kv = MapKeyValue(); val f = object : HearLearn.Hooks {
            override fun memoryOn() = true
            override fun wordList() = listOf(Hearing.Word("zorbo", "zorba"))
        }
        val s = HearLearn.Store(kv, f)
        s.setShared("{\"v\":1,\"fixes\":[{\"id\":\"1\",\"heard\":\"zorbo\",\"meant\":\"zorro\"},{\"id\":\"2\",\"heard\":\"blarfo\",\"meant\":\"blare\"}]}")
        val r = s.ownFix("zorbo blarfo shoes")
        assertEquals("zorba blare shoes", r.text)
        assertEquals("shared", r.changes.first { it.from == "blarfo" }.kind)
        s.setShared("{\"v\":1,\"off\":true,\"fixes\":[{\"id\":\"2\",\"heard\":\"blarfo\",\"meant\":\"blare\"}]}")
        assertEquals("the owner's off switch", "zorba blarfo shoes", s.ownFix("zorbo blarfo shoes").text)
    }
}
