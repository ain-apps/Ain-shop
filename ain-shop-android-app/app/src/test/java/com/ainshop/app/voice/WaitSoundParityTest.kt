package com.ainshop.app.voice

import com.google.gson.JsonObject
import com.google.gson.JsonParser
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

// Apply-five item 4: the searching sound's timing / stop / settings logic gives
// exactly the web answers (parity/waitsound.json — the REAL waitsound.js run on
// the same scripted clock), with a fake scheduler (no real timers).
class WaitSoundParityTest {
    private fun cases(): List<JsonObject> {
        val stream = javaClass.classLoader!!.getResourceAsStream("parity/waitsound.json") ?: error("missing parity/waitsound.json")
        return JsonParser.parseReader(stream.reader()).asJsonObject.getAsJsonArray("cases").map { it.asJsonObject }
    }
    private fun JsonObject.s(k: String): String? = get(k)?.takeIf { !it.isJsonNull }?.asString

    class FakeHost(var settings: WaitSettings) : WaitHost {
        var t = 1_800_000_000_000L
        private var seq = 0
        private val timers = LinkedHashMap<Int, Pair<Long, () -> Unit>>()
        var speaking = false; var risk = false; var narrateOn = true
        val calls = ArrayList<String>()
        override fun schedule(ms: Long, fn: () -> Unit): Any { val id = ++seq; timers[id] = (t + ms) to fn; return id }
        override fun cancel(handle: Any) { timers.remove(handle as Int) }
        override fun now() = t
        override fun playBreath(cycle: Int, peakDb: Int) { calls.add("play:$cycle:$peakDb") }
        override fun fadeOut(ms: Long) { calls.add("fade:$ms") }
        override fun stopNow() { calls.add("stopNow") }
        override fun say(text: String, kind: String) { calls.add("say:$kind") }
        override fun vibrate() { calls.add("vibrate") }
        override fun isSpeaking() = speaking
        override fun micRisk() = risk
        override fun narrate() = narrateOn
        override fun settings() = settings
        fun advance(ms: Long) {
            val end = t + ms
            while (true) {
                val nx = timers.entries.filter { it.value.first <= end }.minWithOrNull(compareBy({ it.value.first }, { it.key })) ?: break
                timers.remove(nx.key); t = nx.value.first; nx.value.second()
            }
            t = end
        }
    }

    @Test fun constantsMatchWeb() {
        val c = cases().first { it.s("kind") == "consts" }
        assertEquals(c.getAsJsonArray("LEVELS_DB").map { it.asInt }, WaitSound.LEVELS_DB)
        assertEquals(c.getAsJsonArray("FADE_IN_DB").map { it.asInt }, WaitSound.FADE_IN_DB)
        val tm = c.getAsJsonObject("TIMING")
        assertEquals(tm.get("startDelayMs").asLong, WaitSound.START_DELAY_MS)
        assertEquals(tm.get("cycleMs").asLong, WaitSound.CYCLE_MS)
        assertEquals(tm.get("riseMs").asLong, WaitSound.RISE_MS)
        assertEquals(tm.get("fadeMs").asLong, WaitSound.FADE_MS)
        assertEquals(tm.get("gapMs").asLong, WaitSound.GAP_MS)
        assertEquals(tm.get("stillAtMs").asLong, WaitSound.STILL_AT_MS)
        assertEquals(tm.get("askAtMs").asLong, WaitSound.ASK_AT_MS)
        assertEquals(tm.get("hardStopMs").asLong, WaitSound.HARD_STOP_MS)
        assertEquals(tm.get("resultsFadeMs").asLong, WaitSound.RESULTS_FADE_MS)
        assertEquals(tm.get("preSpeechGapMs").asLong, WaitSound.PRE_SPEECH_GAP_MS)
        val lines = c.getAsJsonObject("LINES"); WaitSound.LINES.forEach { (k, v) -> assertEquals(lines.get(k).asString, v) }
        val peaks = c.getAsJsonArray("peak").map { r -> r.asJsonArray.map { it.asInt } }
        listOf(0, 1, 2, 5).forEachIndexed { i, cy -> listOf(0, 3).forEachIndexed { j, l -> assertEquals(peaks[i][j], WaitSound.peakDb(cy, l)) } }
        // the breath samples themselves: same synthesis (every 1000th sample, within rounding)
        val want = c.getAsJsonArray("samples").map { it.asInt }
        val got = WaitSound.breathPcm(-28).filterIndexed { i, _ -> i % 1000 == 0 }.map { it.toInt() }
        assertEquals(want.size, got.size)
        want.zip(got).forEach { (w, g) -> assertTrue("sample $w vs $g", kotlin.math.abs(w - g) <= 1) }
        assertTrue("quietest is 20+ dB under the voice; hard max -19", WaitSound.LEVELS_DB[0] <= -20 && WaitSound.LEVELS_DB.max() == -19)
    }

    @Test fun timelinesMatchWeb() {
        val list = cases().filter { it.s("kind") == "timeline" }
        for (sc in list) {
            val st = sc.getAsJsonObject("settings")
            val h = FakeHost(WaitSettings(st.s("mode")!!, st.get("level").asInt))
            val w = Waiter(h)
            for (stepObj in sc.getAsJsonArray("steps").map { it.asJsonObject }) {
                val step = stepObj.s("step")!!
                var ret: Any? = null
                when {
                    step.startsWith("+") -> h.advance(step.substring(1).toLong())
                    step == "start" -> ret = w.start("t")
                    step == "unblock" -> w.unblock()
                    step.startsWith("stop:") -> ret = w.stop(step.substring(5))
                    step.startsWith("answer:") -> ret = w.answer(step.substring(7))
                    step.startsWith("speak:") -> h.speaking = step.endsWith("on")
                    step.startsWith("risk:") -> h.risk = step.endsWith("on")
                    step.startsWith("narrate:") -> h.narrateOn = step.endsWith("on")
                }
                val wantRet = stepObj.get("ret")?.takeIf { !it.isJsonNull }
                val wantStr = when { wantRet == null -> null; wantRet.asJsonPrimitive.isBoolean -> wantRet.asBoolean.toString(); wantRet.asJsonPrimitive.isNumber -> wantRet.asLong.toString(); else -> wantRet.asString }
                assertEquals("${sc.s("name")} / $step ret", wantStr, ret?.toString())
                assertEquals("${sc.s("name")} / $step active", stepObj.get("active").asBoolean, w.active)
                assertEquals("${sc.s("name")} / $step playing", stepObj.get("playing").asBoolean, w.playing)
                assertEquals("${sc.s("name")} / $step asked", stepObj.get("asked").asBoolean, w.asked)
            }
            assertEquals("${sc.s("name")} events", sc.getAsJsonArray("events").map { it.asString }, w.events)
            assertEquals("${sc.s("name")} calls", sc.getAsJsonArray("calls").map { it.asString }, h.calls)
        }
        println("parity waitsound timelines: ${list.size}/${list.size}")
    }

    @Test fun voiceCommandsMatchWeb() {
        val list = cases().filter { it.s("kind") == "cmd" }
        var cur = WaitSettings()
        val fails = ArrayList<String>()
        for (c in list) {
            val b = c.getAsJsonObject("before")
            if (b.s("mode") != cur.mode || b.get("level").asInt != cur.level) fails.add("before differs at ${c.s("text")}: $cur")
            val r = WaitSound.cmd(c.s("text"), cur, c.get("playing").asBoolean)
            val want = c.get("out")?.takeIf { it.isJsonObject }?.asJsonObject
            if ((want == null) != (r == null) || (want != null && (want.s("kind") != r!!.kind || want.s("msg") != r.msg))) fails.add("${c.s("text")}: want=$want got=$r")
            if (r != null) cur = r.settings
            val a = c.getAsJsonObject("after")
            if (a.s("mode") != cur.mode || a.get("level").asInt != cur.level) fails.add("after differs at ${c.s("text")}: $cur vs $a")
        }
        println("parity waitsound commands: ${list.size - fails.size}/${list.size}")
        assertTrue(fails.take(8).joinToString("\n"), fails.isEmpty())
    }
}
