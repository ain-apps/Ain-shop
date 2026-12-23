package com.ainshop.app.live

import com.google.gson.JsonElement
import com.google.gson.JsonObject
import com.google.gson.JsonParser
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

// Apply-five item 2: the Kotlin barge-in rules give exactly the web answers
// (parity/bargein.json, made by running bargein.js), plus the interrupt state
// machine inside LiveCall (speech over her -> flush + cancel + truncate).
class BargeInParityTest {
    private fun cases(file: String): List<JsonObject> {
        val stream = javaClass.classLoader!!.getResourceAsStream("parity/$file") ?: error("missing parity/$file")
        return JsonParser.parseReader(stream.reader()).asJsonObject.getAsJsonArray("cases").map { it.asJsonObject }
    }
    private fun JsonObject.s(k: String): String? = get(k)?.takeIf { !it.isJsonNull }?.asString
    private fun JsonElement?.n(): Long? = this?.takeIf { !it.isJsonNull }?.asDouble?.let { Math.round(it) }

    @Test fun constantsMatchWeb() {
        val c = cases("bargein.json").first { it.s("kind") == "consts" }
        assertEquals(c.get("VOICED_MS").asLong, BargeIn.VOICED_MS)
        assertEquals(c.get("RUN_MS").asLong, BargeIn.RUN_MS)
        assertEquals(c.get("ONSET_ECHO_MS").asLong, BargeIn.ONSET_ECHO_MS)
        assertEquals(c.get("TARGET_CUT_MS").asLong, BargeIn.TARGET_CUT_MS)
        assertEquals(c.get("worst").asLong, BargeIn.worstCutMs())
        assertTrue("voice start -> silence under 300 ms", BargeIn.worstCutMs() <= BargeIn.TARGET_CUT_MS)
    }

    @Test fun speechStartMatchesWeb() {
        val fails = ArrayList<String>()
        val list = cases("bargein.json").filter { it.s("kind") == "start" }
        for (c in list) {
            val g = c.get("gate")?.takeIf { it.isJsonObject }?.asJsonObject?.let { BargeIn.Gate(it.s("verdict") ?: "", it.get("voicedMs").n() ?: 0, it.get("runMs").n() ?: 0) }
            val got = BargeIn.onSpeechStart(c.get("herSpeaking").asBoolean, c.get("msSinceHerStart").n() ?: 0, g, c.s("duplex"))
            val want = c.getAsJsonObject("out")
            if (got.action != want.s("action") || got.why != want.s("why")) fails.add("$c -> $got")
        }
        println("parity bargein start: ${list.size - fails.size}/${list.size}")
        assertTrue(fails.joinToString("\n"), fails.isEmpty())
    }

    @Test fun wordsMatchWeb() {
        val fails = ArrayList<String>()
        val list = cases("bargein.json").filter { it.s("kind") == "words" }
        for (c in list) {
            val got = BargeIn.onWords(true, c.s("text"), c.s("herText"), c.get("final").asBoolean, c.get("onsetTight").asBoolean)
            val want = c.getAsJsonObject("out")
            if (got.action != want.s("action") || got.why != want.s("why") || got.hush != want.get("hush").asBoolean) fails.add("$c -> $got")
        }
        println("parity bargein words: ${list.size - fails.size}/${list.size}")
        assertTrue(fails.take(8).joinToString("\n"), fails.isEmpty())
    }

    @Test fun cutMessagesMatchWeb() {
        for (c in cases("bargein.json").filter { it.s("kind") == "cut" }) {
            val got = BargeIn.cutMessages(c.get("responding").asBoolean, c.s("item"), c.get("playedMs").n()).map { JsonParser.parseString(it).asJsonObject }
            val want = c.getAsJsonArray("out").map { it.asJsonObject }
            assertEquals(c.toString(), want.map { it.s("type") }, got.map { it.s("type") })
            want.zip(got).filter { it.first.s("type") == "conversation.item.truncate" }.forEach { (w, g) ->
                assertEquals(w.s("item_id"), g.s("item_id")); assertEquals(w.get("audio_end_ms").asLong, g.get("audio_end_ms").asLong); assertEquals(0, g.get("content_index").asInt)
            }
        }
    }
}
