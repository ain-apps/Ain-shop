package com.ainshop.app.live

import com.ainshop.app.rules.NoiseGate
import com.google.gson.JsonObject
import com.google.gson.JsonParser
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

// Test 145 (item 1): the voice replay rig on Android. The 60 synthetic clips of parity/replay60.json
// (frames from the web noise gate over synthetic PCM + recognizer words) run through VoiceReplay.kt;
// every answer must equal the web voicereplay.js answer, and every hand-written gate expectation
// (G1 barge-in, G2 silence never searches, G3 yes/right never searches, G4 requests still search) must hold.
class VoiceReplayParityTest {
    private fun cases(): List<JsonObject> {
        val stream = javaClass.classLoader!!.getResourceAsStream("parity/replay60.json") ?: error("missing parity/replay60.json")
        return JsonParser.parseReader(stream.reader()).asJsonObject.getAsJsonArray("cases").map { it.asJsonObject }
    }
    private fun JsonObject.s(k: String): String? = get(k)?.takeIf { !it.isJsonNull }?.asString

    private fun clip(c: JsonObject) = VoiceReplay.Clip(
        her = c.s("her"), herMs = c.get("herMs").asLong, duplex = c.s("duplex"), hop = c.get("hop").asLong,
        frames = c.getAsJsonArray("frames").map { val f = it.asJsonObject; NoiseGate.Frame(f.get("lvl").asDouble, f.get("voicing").asDouble, f.get("snr").asDouble) },
        words = c.getAsJsonArray("words").map { val w = it.asJsonObject; VoiceReplay.Word(w.get("text").asString, w.get("final").asBoolean) },
        askedYesNo = c.get("askedYesNo").asBoolean,
    )

    @Test fun sixtyClipsMatchWeb() {
        val list = cases()
        assertEquals(60, list.size)
        val fails = ArrayList<String>()
        for (c in list) {
            val got = VoiceReplay.replay(clip(c))
            val w = c.getAsJsonObject("out")
            val same = got.gate == w.s("gate") && got.start == w.s("start") && got.cut == w.get("cut").asBoolean && got.cutAt == w.get("cutAt").asInt &&
                got.cutWhy == w.s("cutWhy") && got.hush == w.get("hush").asBoolean && got.turn == w.s("turn") &&
                got.search == w.get("search").asBoolean && got.query == w.s("query") && got.why == w.s("why")
            if (!same) fails.add("${c.s("id")}: web=$w android=$got")
        }
        println("parity replay60: ${list.size - fails.size}/${list.size}")
        assertTrue(fails.take(8).joinToString("\n"), fails.isEmpty())
    }

    @Test fun gatesHoldOnAndroid() {
        val per = LinkedHashMap<String, IntArray>()
        val fails = ArrayList<String>()
        for (c in cases()) {
            val got = VoiceReplay.replay(clip(c)); val e = c.getAsJsonObject("expect"); val g = c.s("gate")!!
            val p = per.getOrPut(g) { intArrayOf(0, 0) }; p[1]++
            var ok = true
            if (e.has("cut") && got.cut != e.get("cut").asBoolean) ok = false
            if (e.has("search") && got.search != e.get("search").asBoolean) ok = false
            if (e.has("query") && got.query != e.s("query")) ok = false
            if (e.has("why") && got.why != e.s("why")) ok = false
            if (ok) p[0]++ else fails.add("${c.s("id")} $g expect=$e got=$got")
        }
        println("replay gates (android): " + per.entries.joinToString(", ") { "${it.key} ${it.value[0]}/${it.value[1]}" })
        assertTrue(fails.joinToString("\n"), fails.isEmpty())
    }
}
