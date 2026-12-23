package com.ainshop.app.live

import com.ainshop.app.voice.Beeps
import com.google.gson.JsonObject
import com.google.gson.JsonParser
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotEquals
import org.junit.Assert.assertTrue
import org.junit.Test

// Apply-five item 5: the Android cue table = the web table (parity/cues.json from
// voiceprefs.js BUZZ + beeps.js SHAPES); every event distinct; high != low in pitch
// AND length AND shape; settings off = silent / no buzz.
class CueParityTest {
    private fun cases(): List<JsonObject> {
        val stream = javaClass.classLoader!!.getResourceAsStream("parity/cues.json") ?: error("missing parity/cues.json")
        return JsonParser.parseReader(stream.reader()).asJsonObject.getAsJsonArray("cases").map { it.asJsonObject }
    }

    @Test fun vibrationTableMatchesWeb() {
        val table = cases().first { it.get("kind").asString == "buzz" }.getAsJsonObject("table")
        for ((cue, key) in LiveCues.WEB_KEY) {
            val web = table.getAsJsonObject(key).get("web")
            val want = if (web.isJsonArray) web.asJsonArray.map { it.asLong } else listOf(web.asLong)
            assertEquals("$cue", want, LiveCues.pattern(cue))
        }
    }

    @Test fun everyEventFeelsDifferent() {
        val main = listOf(Cue.LISTEN_START, Cue.LISTEN_STOP, Cue.PICKED, Cue.ERROR, Cue.RESULTS_READY)
        assertEquals(5, main.map { LiveCues.pattern(it) }.toSet().size)
        val start = LiveCues.actionFor(Cue.LISTEN_START, true); val stop = LiveCues.actionFor(Cue.LISTEN_STOP, true)
        assertTrue("stop is a long soft buzz, start a short strong one", stop.vibrateMs[0] >= 3 * start.vibrateMs[0] && stop.amplitude in 1..120 && start.amplitude == -1)
        assertEquals(2, (LiveCues.pattern(Cue.PICKED).size + 1) / 2)
        assertEquals(3, (LiveCues.pattern(Cue.ERROR).size + 1) / 2)
    }

    @Test fun beepShapesMatchWebAndHighIsNotLow() {
        val shapes = cases().first { it.get("kind").asString == "shapes" }.getAsJsonObject("shapes")
        for (name in listOf("high", "low", "confirm")) {
            val w = shapes.getAsJsonObject(name); val k = Beeps.SHAPES.getValue(name)
            assertEquals(name, w.get("gain").asDouble, k.gain, 1e-9)
            assertEquals(name, w.get("fadeIn").asInt, k.fadeIn); assertEquals(name, w.get("fadeOut").asInt, k.fadeOut)
            val notes = w.getAsJsonArray("notes").map { it.asJsonObject }
            assertEquals(name, notes.size, k.notes.size)
            notes.zip(k.notes).forEach { (a, b) -> assertEquals(a.get("f0").asDouble, b.f0, 1e-9); assertEquals(a.get("f1").asDouble, b.f1, 1e-9); assertEquals(a.get("ms").asInt, b.ms) }
        }
        val hi = Beeps.SHAPES.getValue("high"); val lo = Beeps.SHAPES.getValue("low")
        assertTrue("high glides up, low glides down", hi.notes[0].f1 > hi.notes[0].f0 && lo.notes[0].f1 < lo.notes[0].f0)
        assertNotEquals(hi.ms, lo.ms)
        // the real samples: count zero crossings early vs late
        fun hz(p: ShortArray, a: Int, b: Int): Double { var c = 0; var prev = 0; for (i in a until b) { val x = p[i].toInt(); if (prev < 0 && x >= 0) c++; prev = x }; return c / ((b - a) / 48000.0) }
        val hp = Beeps.pcm(hi); val lp = Beeps.pcm(lo)
        assertEquals(48 * 180, hp.size); assertEquals(48 * 420, lp.size)
        assertTrue(hz(hp, 480, 2400) < hz(hp, 6240, 8160))
        assertTrue(hz(lp, 480, 3840) > hz(lp, 14400, 17760))
        assertTrue("high is far above low", hz(hp, 480, 2400) > 2 * hz(lp, 480, 3840) * 0.9)
    }

    @Test fun settingsOffIsSilentAndStill() {
        for (c in Cue.values()) {
            val a = LiveCues.actionFor(c, beepsOn = false, hapticsOn = false)
            assertEquals("$c", null, a.tone); assertTrue("$c", a.vibrateMs.isEmpty())
        }
        assertEquals("live call: no got-it tone (its mic could hear it), the double tap still comes", null, LiveCues.actionFor(Cue.PICKED, true, true, liveCall = true).tone)
        assertEquals(Tone.CONFIRM, LiveCues.actionFor(Cue.PICKED, true).tone)
    }
}
