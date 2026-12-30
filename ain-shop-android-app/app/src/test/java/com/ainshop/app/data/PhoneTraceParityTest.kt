package com.ainshop.app.data

import com.ainshop.app.live.LiveTurns
import com.ainshop.app.live.TurnContext
import com.ainshop.app.live.TurnDecision
import com.google.gson.JsonObject
import com.google.gson.JsonParser
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

// Test 145 (item 2): "that was wrong" -> phone-test trace. Same words, code alphabet and spoken
// line as the web phonetrace.js (parity/phonetrace.json); body fields match the web snapshot.
class PhoneTraceParityTest {
    private fun cases(): List<JsonObject> {
        val stream = javaClass.classLoader!!.getResourceAsStream("parity/phonetrace.json") ?: error("missing parity/phonetrace.json")
        return JsonParser.parseReader(stream.reader()).asJsonObject.getAsJsonArray("cases").map { it.asJsonObject }
    }

    @Test fun matchesWeb() {
        val fails = cases().filter { it.get("kind").asString == "match" }.filter { PhoneTrace.match(it.get("text").asString) != it.get("out").asBoolean }
        assertTrue(fails.joinToString("\n"), fails.isEmpty())
    }

    @Test fun codeAndLineMatchWeb() {
        assertEquals(cases().first { it.get("kind").asString == "consts" }.get("ALPHA").asString, PhoneTrace.ALPHA)
        for (c in cases().filter { it.get("kind").asString == "id" }) {
            val seq = c.getAsJsonArray("seq").map { it.asDouble }; var i = 0
            val id = PhoneTrace.newId { seq[i++] }
            assertEquals(c.get("out").asString, id)
            assertEquals(c.get("en").asString, PhoneTrace.line(id, "en"))
            assertEquals(c.get("he").asString, PhoneTrace.line(id, "he"))
        }
        repeat(200) { val id = PhoneTrace.newId(); assertTrue(id, id.length == 5 && id.all { it in PhoneTrace.ALPHA }) }
    }

    @Test fun bodyHasWebFields() {
        val b = PhoneTrace.body("K7M3P", "2026-12-30T00:00:00Z", "test 145", "call", "en", "that was wrong", "milk",
            listOf(Triple("Kroger 2% Milk", 2.99, "Kroger"), Triple("Oat Milk", null, "Target")), listOf("heard: milk"))
        for (k in listOf("id", "at", "build", "platform", "mode", "lang", "said", "query", "results", "log")) assertTrue(k, b.has(k))
        assertEquals("android", b.get("platform").asString)
        assertTrue(b.getAsJsonArray("results")[1].asJsonObject.get("price").isJsonNull)
    }
}
