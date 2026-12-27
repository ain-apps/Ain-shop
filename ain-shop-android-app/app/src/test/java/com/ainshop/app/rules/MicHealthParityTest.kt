package com.ainshop.app.rules

import com.google.gson.JsonElement
import com.google.gson.JsonObject
import com.google.gson.JsonParser
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

// Test 134 (Dec 25, 2026, Nati's dead-mic video): the Android mic-health rule gives the web
// answers (parity/michealth.json, made by running michealth.js in
// ain-shop-shared/tools/make-parity-fixtures.mjs): whole sample sequences (restart once,
// fallback once), the constants and every spoken / card line.
class MicHealthParityTest {
    private fun cases(): List<JsonObject> {
        val stream = javaClass.classLoader!!.getResourceAsStream("parity/michealth.json")
            ?: error("missing parity/michealth.json — run: node ain-shop-shared/tools/make-parity-fixtures.mjs")
        return JsonParser.parseReader(stream.reader()).asJsonObject.getAsJsonArray("cases").map { it.asJsonObject }
    }
    private fun JsonObject.optBool(k: String): Boolean? = get(k)?.takeIf { !it.isJsonNull }?.asBoolean
    private fun JsonObject.optDouble(k: String): Double? = get(k)?.takeIf { !it.isJsonNull }?.asDouble
    private fun JsonElement?.optString(): String? = this?.takeIf { !it.isJsonNull }?.asString

    @Test fun constants() {
        val c = cases().first { it.get("kind").asString == "consts" }
        assertEquals(c.get("SILENT_LEVEL").asDouble, MicHealth.SILENT_LEVEL, 0.0)
        assertEquals(c.get("DEAD_MS").asLong, MicHealth.DEAD_MS)
        assertEquals(c.get("RECHECK_MS").asLong, MicHealth.RECHECK_MS)
        assertEquals(c.get("BLIND_MS").asLong, MicHealth.BLIND_MS)
        assertEquals(c.get("BLIND_RECHECK_MS").asLong, MicHealth.BLIND_RECHECK_MS)
        assertEquals(c.get("SHOW_MS").asLong, MicHealth.SHOW_MS)
        assertEquals(c.get("MAX_DT").asLong, MicHealth.MAX_DT)
    }

    @Test fun sequences() {
        val list = cases().filter { it.get("kind").asString == "seq" }
        val fails = ArrayList<String>()
        var steps = 0
        list.forEachIndexed { i, c ->
            val s = MicHealth.State()
            val samples = c.getAsJsonArray("samples").map { it.asJsonObject }
            val outs = c.getAsJsonArray("out").map { it.asJsonObject }
            samples.forEachIndexed { k, x ->
                steps++
                val got = MicHealth.step(s, MicHealth.Sample(
                    t = x.get("t").asLong, listening = x.optBool("listening") == true, heard = x.optBool("heard") == true,
                    muted = x.optBool("muted"), ended = x.optBool("ended"), enabled = x.optBool("enabled"), level = x.optDouble("level"),
                    hold = x.optBool("hold") == true))
                val w = outs[k]
                val wa = w.get("action").optString()
                if (got.status != w.get("status").asString || got.action != wa || got.reason != w.get("reason").asString)
                    fails.add("seq $i step $k want $w got $got")
            }
        }
        println("parity michealth: ${steps - fails.size}/$steps steps in ${list.size} sequences")
        assertTrue(fails.take(5).joinToString("\n"), fails.isEmpty())
        assertTrue(list.size >= 12)
    }

    // Test 136 (web nativeStopped): the platform reports the mic stopped -> ONE restart, never a second.
    @Test fun nativeStoppedOnce() {
        val s = MicHealth.State()
        assertEquals("restart", MicHealth.nativeStopped(s, "native-none").action)
        assertNull(MicHealth.nativeStopped(s, "native-none").action)
    }

    @Test fun lines() {
        val list = cases().filter { it.get("kind").asString == "line" }
        val fails = list.filter { MicHealth.line(it.get("key").asString, it.get("lang").optString()) != it.get("out").asString }
        println("parity michealth lines: ${list.size - fails.size}/${list.size}")
        assertTrue(fails.take(3).joinToString("\n"), fails.isEmpty())
        assertTrue(list.size >= 30)
    }

    // The Android-only piece (the recorder's 16-bit samples -> level): digital silence is 0, a full-scale square wave ~1.
    @Test fun pcmLevel() {
        assertEquals(0.0, MicHealth.pcmLevel(ByteArray(960))!!, 0.0)
        val loud = ByteArray(960) { i -> if (i % 2 == 0) 0xFF.toByte() else 0x7F.toByte() }   // 0x7FFF little-endian
        assertEquals(32767.0 / 32768.0, MicHealth.pcmLevel(loud)!!, 1e-9)
        val quiet = ByteArray(960) { i -> (if (i % 2 == 0) 1 else 0).toByte() }   // +1 LSB everywhere: even the faintest live floor is above SILENT_LEVEL
        assertTrue(MicHealth.pcmLevel(quiet)!! > MicHealth.SILENT_LEVEL)
        assertNull(MicHealth.pcmLevel(ByteArray(960), audioFormat = 4))   // float PCM: not measured here (unknown, never "dead")
        assertNull(MicHealth.pcmLevel(null))
    }
}
