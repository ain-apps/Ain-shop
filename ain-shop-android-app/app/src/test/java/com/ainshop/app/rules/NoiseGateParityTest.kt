package com.ainshop.app.rules

import com.google.gson.JsonObject
import com.google.gson.JsonParser
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

// Dec 24, 2026 (noise clean + brand words): the Android noise gate gives the web answers
// (parity/noisegate.json, made by running noisegate.js): the per-window measurements and the
// room floor, the verdict for a stretch, and what a finished turn's verdict means.
class NoiseGateParityTest {
    private fun cases(): List<JsonObject> {
        val stream = javaClass.classLoader!!.getResourceAsStream("parity/noisegate.json") ?: error("missing parity/noisegate.json")
        return JsonParser.parseReader(stream.reader()).asJsonObject.getAsJsonArray("cases").map { it.asJsonObject }
    }
    private fun near(a: Double, b: Double, tol: Double = 1e-6) = Math.abs(a - b) <= tol * maxOf(1.0, Math.abs(a))

    @Test fun constants() {
        val c = cases().first { it.get("kind").asString == "consts" }
        assertEquals(c.get("VOICING").asDouble, NoiseGate.VOICING, 0.0)
        assertEquals(c.get("MIN_DB").asDouble, NoiseGate.MIN_DB, 0.0)
        assertEquals(c.get("SILENT_DB").asDouble, NoiseGate.SILENT_DB, 0.0)
    }

    @Test fun framesAndFloor() {
        val list = cases().filter { it.get("kind").asString == "frame" }
        val states = HashMap<Int, NoiseGate.State>()
        val fails = ArrayList<String>()
        for (c in list) {
            val sr = c.get("sr").asInt; val seq = c.get("seq").asInt
            val st = if (seq == 99) NoiseGate.State() else states.getOrPut(sr) { NoiseGate.State() }
            val pcm = c.getAsJsonArray("pcm").map { it.asInt / 32768f }.toFloatArray()
            val got = NoiseGate.frame(pcm, sr, st, c.get("dt").asLong)
            val want = c.get("out")
            if (want == null || want.isJsonNull) { if (got != null) fails.add("$sr/$seq want null got $got"); continue }
            val w = want.asJsonObject
            if (got == null) { fails.add("$sr/$seq got null"); continue }
            val silent = w.has("silent") && w.get("silent").asBoolean
            if (!near(w.get("lvl").asDouble, got.lvl) || !near(w.get("voicing").asDouble, got.voicing) || !near(w.get("snr").asDouble, got.snr) || silent != got.silent)
                fails.add("$sr/$seq want $w got $got")
            val fl = c.get("floor")
            if (seq != 99 && !(fl == null || fl.isJsonNull) && !near(fl.asDouble, st.floor ?: Double.NaN)) fails.add("$sr/$seq floor want $fl got ${st.floor}")
        }
        println("parity noisegate frame: ${list.size - fails.size}/${list.size}")
        assertTrue(fails.take(5).joinToString("\n"), fails.isEmpty())
        assertTrue(list.size >= 30)
    }

    @Test fun judges() {
        val list = cases().filter { it.get("kind").asString == "judge" }
        for (c in list) {
            val frames = c.getAsJsonArray("frames").map { val f = it.asJsonObject; NoiseGate.Frame(f.get("lvl").asDouble, f.get("voicing").asDouble, f.get("snr").asDouble) }
            val r = NoiseGate.judge(frames, c.get("hop").asLong)
            val w = c.getAsJsonObject("out")
            assertEquals("$c", w.get("verdict").asString, r.verdict)
            assertEquals("$c", w.get("voicedMs").asLong, r.voicedMs)
            assertEquals("$c", w.get("runMs").asLong, r.runMs)
            if (w.get("snr").isJsonNull) assertNull(r.snr) else assertEquals(w.get("snr").asDouble, r.snr!!, 1e-9)
        }
        println("parity noisegate judge: ${list.size}/${list.size}")
        assertTrue(list.size >= 10)
    }

    @Test fun turnVerdicts() {
        val list = cases().filter { it.get("kind").asString == "turn" }
        for (c in list) {
            val o = c.getAsJsonObject("in")
            fun b(k: String) = o.has(k) && !o.get(k).isJsonNull && o.get(k).asBoolean
            fun i(k: String) = if (o.has(k) && !o.get(k).isJsonNull) o.get(k).asInt else 0
            val v = if (o.has("verdict") && !o.get("verdict").isJsonNull) o.get("verdict").asString else null
            assertEquals("$o", c.get("out").asString, NoiseGate.turnVerdict(v, i("words"), b("fresh"), b("busy"), b("askedYesNo"), b("noWords"), b("cjk"), i("chars")))
        }
        println("parity noisegate turn: ${list.size}/${list.size}")
        assertTrue(list.size >= 100)
    }

    @Test fun noiseReductionChoice() {
        val list = cases().filter { it.get("kind").asString == "nr" }
        for (c in list) {
            val ov = if (c.get("override").isJsonNull) null else c.get("override").asString
            val want = if (c.get("out").isJsonNull) null else c.get("out").asString
            assertEquals("$c", want, NoiseGate.noiseReductionFor(c.get("headset").asBoolean, ov))
        }
        assertTrue(list.size >= 16)
    }

    // The live feed: PCM16 bytes in 10 ms chunks (WebRTC's record callback) -> frames -> a verdict.
    private fun pcmChunks(sr: Int, ms: Int, gen: (Int) -> Double): List<ByteArray> {
        val per = sr / 100; val out = ArrayList<ByteArray>(); var i = 0
        repeat(ms / 10) {
            val b = ByteArray(per * 2)
            for (k in 0 until per) { val v = (gen(i++) * 32767).toInt().coerceIn(-32768, 32767); b[2 * k] = (v and 0xff).toByte(); b[2 * k + 1] = (v shr 8).toByte() }
            out.add(b)
        }
        return out
    }
    private fun voice(sr: Int, amp: Double): (Int) -> Double = { i -> var v = 0.0; for (h in 1..12) v += Math.sin(2 * Math.PI * 150 * h * i / sr) / h; v * 0.45 * amp }
    private fun noise(amp: Double): (Int) -> Double { var x = 12345L; return { _ -> x = (x * 1103515245 + 12345) and 0x7fffffff; (x / 2147483648.0 - 0.5) * amp } }

    @Test fun liveFeedJudgesAStretch() {
        var now = 1_000_000L
        val g = NoiseGate.Live { now }
        val sr = 48000
        // 1 s of quiet room, then 1 s of a near voice
        for (b in pcmChunks(sr, 1000, noise(0.004))) { g.process(b, sr, 1, now); now += 10 }
        val t0 = now
        for (b in pcmChunks(sr, 1000, voice(sr, 0.3))) { g.process(b, sr, 1, now); now += 10 }
        assertTrue(g.running())
        assertEquals("voice", g.between(t0, now).verdict)
        // a quiet room with a cough-like burst only: not a voice
        val t1 = now
        for (b in pcmChunks(sr, 600, noise(0.5))) { g.process(b, sr, 1, now); now += 10 }
        assertEquals("noise", g.between(t1, now).verdict)
        // stopped feed -> unknown (the app behaves as before)
        now += 2000
        assertEquals("unknown", g.between(t1, now).verdict)
        g.close()
    }

    @Test fun stereoAndBadInputAreSafe() {
        var now = 5_000L
        val g = NoiseGate.Live { now }
        g.process(ByteArray(0), 48000, 2, now)
        g.feed(null, 48000, 1)
        g.feed(ByteArray(10), 0, 1)
        g.feed(ByteArray(10), 48000, 1, audioFormat = 4)   // float: ignored
        for (b in pcmChunks(96000, 500, voice(48000, 0.3))) { g.process(b, 48000, 2, now); now += 10 }   // 2 channels interleaved
        assertTrue(g.running())
        g.close()
        assertEquals("unknown", g.between(0, now).verdict)
    }
}
