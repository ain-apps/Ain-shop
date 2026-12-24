package com.ainshop.app.live

import com.google.gson.JsonElement
import com.google.gson.JsonObject
import com.google.gson.JsonParser
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

// ONE mode (Dec 24: the live voice only, phone voice = safety net), 30 min a day, the 25-minute warning, the fall-back —
// every case was answered by the REAL web voicemode.js (the iPhone app) via
// ain-shop-shared/tools/make-live-config.mjs. VoiceMode.kt must agree.
class VoiceModeParityTest {
    private val root: JsonObject by lazy {
        val s = javaClass.classLoader!!.getResourceAsStream("parity/voicemode.json")
            ?: error("missing parity/voicemode.json — run: node ../ain-shop-shared/tools/make-live-config.mjs")
        JsonParser.parseReader(s.reader()).asJsonObject
    }
    private val day: Long get() = root.get("day_ms").asLong
    private fun JsonObject.s(k: String): String? = get(k)?.takeIf { !it.isJsonNull }?.asString
    private fun JsonObject.b(k: String): Boolean = get(k)?.takeIf { !it.isJsonNull }?.asBoolean ?: false
    private fun JsonElement.o() = asJsonObject

    private fun fresh(kv: MapKeyValue = MapKeyValue(), now: Long = day) = VoiceMode(kv) { now }

    @Test fun defaultsMatchWeb() {
        val d = root.getAsJsonObject("defaults")
        val vm = fresh()
        assertEquals(d.s("DEFAULT_MODE"), VoiceMode.DEFAULT_MODE)
        assertEquals(d.get("LIMIT_MIN").asInt, VoiceMode.LIMIT_MIN)
        assertEquals(d.get("WARN_MIN").asInt, VoiceMode.WARN_MIN)
        assertEquals(d.s("KEY"), VoiceMode.KEY)
        assertEquals(d.s("USE_KEY"), VoiceMode.USE_KEY)
        assertEquals(d.s("BUILD"), VoiceMode.BUILD)
        assertEquals("better is the default in the test build", "better", vm.chosen())
        assertEquals(d.s("effective"), vm.effective())
        assertEquals(d.s("today"), vm.today())
    }

    @Test fun voiceCommandsMatchWeb() {
        val fails = ArrayList<String>()
        val list = root.getAsJsonArray("commands").map { it.o() }
        for (c in list) {
            val kv = MapKeyValue()
            val vm = fresh(kv)
            when (c.s("start")) {
                "cheaper" -> vm.set("cheaper")
                "better-over" -> kv.put(VoiceMode.USE_KEY, "{\"day\":\"${vm.today()}\",\"ms\":1800000,\"warned\":true,\"over\":true}")
            }
            val r = vm.command(c.s("text"), "en")
            val want = listOf(c.s("result"), c.s("said"), c.s("chosen_after"), c.s("effective_after"))
            val got = listOf(r?.kind, r?.line, vm.chosen(), vm.effective())
            if (want != got) fails.add("${c.s("start")} | ${c.s("text")}\n   want=$want\n   got =$got")
        }
        println("parity voicemode commands: ${list.size - fails.size}/${list.size}")
        assertTrue("${fails.size} of ${list.size} differ from the web:\n" + fails.take(6).joinToString("\n"), fails.isEmpty())
    }

    @Test fun choosingDuringACallMatchesWeb() {
        for (c in root.getAsJsonArray("chooses").map { it.o() }) {
            val vm = fresh()
            if (c.s("mode") == "better") vm.set("cheaper")
            val said = vm.choose(c.s("mode")!!, "en", liveOn = c.b("live"), turnOn = c.b("turn"))
            assertEquals(c.toString(), c.s("line"), said.line)
            assertEquals(c.toString(), c.s("effective_after"), vm.effective())
            // Dec 24 ONE mode: asking for Better / Cheaper never ends a live call or stops listening — one plain line only.
            assertTrue("ONE mode never ends the live call", !said.endLiveCall)
            assertTrue("ONE mode never stops listening", !said.stopTurn)
            assertEquals("better", vm.chosen())
        }
    }

    @Test fun liveMinutesWarningAndFallBackMatchWeb() {
        for (t in root.getAsJsonArray("ticks").map { it.o() }) {
            val kv = MapKeyValue()
            val vm = fresh(kv)
            val start = t.get("start_ms").asLong
            if (start > 0) kv.put(VoiceMode.USE_KEY, "{\"day\":\"${vm.today()}\",\"ms\":$start,\"warned\":false,\"over\":false}")
            var now = day
            vm.tick(now, live = true)
            val steps = Math.round(t.get("minutes").asDouble * 60 / 5).toInt()
            val events = ArrayList<String>()
            for (i in 0 until steps) { now += 5000; vm.tick(now, live = true)?.let { events.add("${i + 1}|${it.kind}|${it.line}") } }
            val want = t.getAsJsonArray("events").map { e -> e.o().let { "${it.get("step").asInt}|${it.s("result")}|${it.s("said")}" } }
            assertEquals("tick run $t", want, events)
            val u = vm.use()
            assertEquals(t.get("ms_after").asDouble, u.ms, 0.0)
            assertEquals(t.b("warned_after"), u.warned)
            assertEquals(t.b("over_after"), u.over)
            assertEquals(t.s("effective_after"), vm.effective())
            assertEquals(t.get("minutes_left_after").asInt, vm.minutesLeft())
        }
    }

    @Test fun aSleepingPhoneIsNotBilledAndANewDayResets() {
        val g = root.getAsJsonObject("gap")
        val vm = fresh()
        vm.tick(day, live = true); vm.tick(day + g.get("gap_ms").asLong, live = true)
        assertEquals(g.get("ms_after").asDouble, vm.use().ms, 0.0)
        val n = root.getAsJsonObject("new_day")
        val kv = MapKeyValue(); kv.put(VoiceMode.USE_KEY, "{\"day\":\"${n.s("stored_day")}\",\"ms\":1800000,\"warned\":true,\"over\":true}")
        val vm2 = fresh(kv)
        assertEquals(n.b("over_today"), vm2.overToday())
        assertEquals(n.s("effective"), vm2.effective())
        assertEquals(n.get("minutes_left").asInt, vm2.minutesLeft())
        // not live (no call on): never counted
        val vm3 = fresh(); vm3.tick(day, live = false); vm3.tick(day + 5000, live = false)
        assertEquals(0.0, vm3.use().ms, 0.0)
    }

    @Test fun serverRefusalFallsBackToCheaperForToday() {
        val o = root.getAsJsonObject("on_limit")
        val vm = fresh()
        assertEquals(o.s("line"), vm.onLimit("en"))
        assertEquals(o.s("effective_after"), vm.effective())
        assertNull("second refusal: already cheaper, nothing new to say", vm.onLimit("en"))
    }

    @Test fun whichVoiceLinesMatchWeb() {
        for (w in root.getAsJsonArray("which").map { it.o() }) {
            val kv = MapKeyValue()
            val vm = fresh(kv)
            if (w.s("mode") == "cheaper") vm.set("cheaper")
            val ms = w.get("ms").asLong
            if (ms > 0) kv.put(VoiceMode.USE_KEY, "{\"day\":\"${vm.today()}\",\"ms\":$ms,\"warned\":${ms >= 1_500_000},\"over\":${ms >= 1_800_000}}")
            assertEquals(w.toString(), w.s("line"), vm.whichLine("en"))
            assertEquals(w.get("left").asInt, vm.minutesLeft())
        }
    }

    @Test fun choiceAndUsagePersistOnThePhone() {
        val kv = MapKeyValue()
        val a = fresh(kv)
        a.choose("cheaper", "en", liveOn = false, turnOn = false)
        a.set("better")
        a.tick(day, live = true); a.tick(day + 5000, live = true)
        // a new app run (new VoiceMode) on the same phone storage
        val b = fresh(kv, day + 60_000)
        assertEquals("better", b.chosen())
        assertEquals(5000.0, b.use().ms, 0.0)
        assertTrue(kv.get(VoiceMode.USE_KEY)!!.contains("\"day\":\"${b.today()}\""))
        assertEquals("the same key as the web", "better", kv.get("bain:voicemode"))
    }
}
