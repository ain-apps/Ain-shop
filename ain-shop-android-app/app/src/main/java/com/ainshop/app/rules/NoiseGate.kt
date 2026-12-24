package com.ainshop.app.rules

import java.util.ArrayDeque
import java.util.concurrent.Executors
import kotlin.math.PI
import kotlin.math.cos
import kotlin.math.ln
import kotlin.math.max
import kotlin.math.min
import kotlin.math.sin

// AIN Shop — background-noise gate on Android (Dec 24, 2026: noise clean + brand words).
// A straight port of the web noisegate.js (the page runs it in Android Chrome; until now the
// native Android live call never had it — BargeIn always got a null gate). NoiseGateParityTest
// checks frame / judge / turnVerdict against fixtures made by running the web file
// (ain-shop-shared/tools/make-parity-fixtures.mjs -> parity/noisegate.json).
//
// It only LISTENS (a copy of the microphone samples WebRTC records, on its own thread) and never
// changes the sound that is sent. For each stretch the voice detector heard it says:
//   "voice"  the person near the phone (voiced, clearly above the room)
//   "far"    voices hardly louder than the room (TV across the room, a crowd)
//   "noise"  a cough / door / clap (almost no vowel sound), or steady noise (fan, traffic)
//   "unknown" too few frames / not running -> the app behaves exactly as before.
// Kill switch without a new build: prefs "ain_profile" key "ain:gate" = "off".
object NoiseGate {
    const val N = 2048
    const val SILENT_DB = -95.0
    const val MIN_DB = -78.0
    const val VOICING = 0.7
    const val HOP_MS = 20L
    const val KEEP_MS = 30_000L

    data class Frame(val lvl: Double, val voicing: Double, val snr: Double, val silent: Boolean = false, val t: Long = 0L)
    data class Result(val verdict: String, val voicedMs: Long, val runMs: Long, val snr: Double?, val frames: Int = 0)
    class State { var floor: Double? = null }

    // ---- pure DSP (same arithmetic as noisegate.js) ----
    private fun fft(re: DoubleArray, im: DoubleArray) {
        val n = re.size
        var j = 0
        for (i in 1 until n) {
            var bit = n shr 1
            while (j and bit != 0) { j = j xor bit; bit = bit shr 1 }
            j = j xor bit
            if (i < j) { var t = re[i]; re[i] = re[j]; re[j] = t; t = im[i]; im[i] = im[j]; im[j] = t }
        }
        var l = 2
        while (l <= n) {
            val a = -2 * PI / l; val wr = cos(a); val wi = sin(a)
            var i = 0
            while (i < n) {
                var cr = 1.0; var ci = 0.0
                for (k in 0 until l / 2) {
                    val p = i + k; val q = p + l / 2
                    val xr = re[q] * cr - im[q] * ci; val xi = re[q] * ci + im[q] * cr
                    re[q] = re[p] - xr; im[q] = im[p] - xi; re[p] += xr; im[p] += xi
                    val nr = cr * wr - ci * wi; ci = cr * wi + ci * wr; cr = nr
                }
                i += l
            }
            l = l shl 1
        }
    }

    private class Hann(val w: DoubleArray, val ac: DoubleArray)
    private val hannCache = HashMap<Int, Hann>()
    @Synchronized private fun hann(m: Int): Hann {
        hannCache[m]?.let { return it }
        val w = DoubleArray(m) { i -> 0.5 - 0.5 * cos(2 * PI * (i + 0.5) / m) }
        val re = DoubleArray(N); val im = DoubleArray(N)
        for (i in 0 until m) re[i] = w[i]
        fft(re, im)
        for (i in 0 until N) { re[i] = re[i] * re[i] + im[i] * im[i]; im[i] = 0.0 }
        fft(re, im)
        val ac = DoubleArray(N) { re[it] / re[0] }
        return Hann(w, ac).also { hannCache[m] = it }
    }

    private val LOG10 = ln(10.0)
    private fun db(x: Double): Double = 10 * ln(max(x, 1e-12)) / LOG10

    /** One analysis window -> lvl (dB, speech band), voicing (0..1), snr (dB above the room); [st] carries the room's floor. */
    fun frame(samples: FloatArray, sampleRate: Int, st: State, dtMs: Long = HOP_MS): Frame? {
        val dec = max(1, Math.round(sampleRate / 16000.0).toInt())
        val fs = sampleRate.toDouble() / dec
        val m = min(samples.size / dec, 1024)
        if (m < 256) return null
        val x = DoubleArray(m); var mean = 0.0
        val off = samples.size - m * dec
        for (i in 0 until m) { var s = 0.0; for (k in 0 until dec) s += samples[off + i * dec + k]; x[i] = s / dec; mean += x[i] }
        mean /= m
        val h = hann(m)
        val re = DoubleArray(N); val im = DoubleArray(N)
        for (i in 0 until m) re[i] = (x[i] - mean) * h.w[i]
        fft(re, im)
        val bw = fs / N
        val k80 = Math.ceil(80 / bw).toInt(); val k300 = Math.ceil(300 / bw).toInt(); val k3400 = min(N / 2 - 1, Math.floor(3400 / bw).toInt())
        var band = 0.0
        val p = DoubleArray(N)
        for (k in 0..N / 2) {
            val pw = re[k] * re[k] + im[k] * im[k]
            if (k in k80..k3400) { p[k] = pw; if (k > 0 && k < N / 2) p[N - k] = pw; if (k >= k300) band += pw }
        }
        val lvl = db(band / (m.toDouble() * m) * 8 + 1e-14)
        for (i in 0 until N) { re[i] = p[i]; im[i] = 0.0 }
        fft(re, im)
        var voicing = 0.0
        if (re[0] > 0) {
            val lo = Math.floor(fs / 400).toInt(); val hi = min(Math.ceil(fs / 75).toInt(), m - 64)
            for (i in lo..hi) { val r = (re[i] / re[0]) / max(h.ac[i], 0.05); if (r > voicing) voicing = r }
        }
        voicing = min(1.0, voicing)
        val dt = if (dtMs > 0) dtMs else HOP_MS
        if (lvl < SILENT_DB) return Frame(lvl, 0.0, 0.0, silent = true)
        val f0 = st.floor
        st.floor = when {
            f0 == null -> lvl
            lvl < f0 -> f0 + (lvl - f0) * min(1.0, dt / 60.0)
            else -> f0 + 1.5 * dt / 1000.0
        }
        return Frame(lvl, voicing, lvl - st.floor!!)
    }

    fun voiced(f: Frame?): Boolean = f != null && f.voicing >= VOICING && f.snr >= 6 && f.lvl >= MIN_DB

    /** One stretch of frames -> verdict (same thresholds as noisegate.js judge). */
    fun judge(frames: List<Frame>?, hopMs: Long = HOP_MS): Result {
        if (frames == null || frames.size < 5) return Result("unknown", 0, 0, null)
        var v = 0; var run = 0; var best = 0; val snrs = ArrayList<Double>()
        for (f in frames) { if (voiced(f)) { v++; run++; if (run > best) best = run; snrs.add(f.snr) } else run = 0 }
        snrs.sort()
        val snr = if (snrs.isNotEmpty()) snrs[Math.floor(snrs.size * 0.8).toInt()] else null
        val voicedMs = v * hopMs; val runMs = best * hopMs
        val verdict = when {
            voicedMs < 120 || runMs < 80 -> "noise"
            snr!! < 15 -> "far"
            else -> "voice"
        }
        return Result(verdict, voicedMs, runMs, snr?.let { Math.round(it * 10) / 10.0 })
    }

    /** noisegate.js turnVerdict: "ok" | "caution" (maybe a TV: tell the AI) | "drop" (nothing happens). */
    fun turnVerdict(verdict: String?, words: Int, fresh: Boolean, busy: Boolean, askedYesNo: Boolean, noWords: Boolean = false, cjk: Boolean = false, chars: Int = 0): String {
        if (verdict.isNullOrEmpty() || verdict == "unknown" || verdict == "voice") return "ok"
        if (noWords) return "drop"
        if (verdict == "noise" && !askedYesNo && (if (cjk) chars <= 3 else words <= 2) && !fresh) return "drop"
        if (fresh && busy) return "ok"
        return "caution"
    }

    /** noisegate.js noiseReductionFor: "near_field" | "far_field" | "off" | null (leave the server's far_field). */
    fun noiseReductionFor(headset: Boolean, override: String?): String? {
        val ov = (override ?: "").lowercase().trim()
        if (ov == "off") return "off"
        if (ov == "near" || ov == "near_field") return "near_field"
        if (ov == "far" || ov == "far_field") return "far_field"
        return if (headset) "near_field" else null
    }

    /**
     * Follows the live call's microphone: PCM16 samples from WebRTC's record callback are copied
     * to one background thread; every 20 ms of sound one 2048-sample window is judged (the web
     * page's AnalyserNode fftSize). Never blocks the audio thread, never changes the sent sound.
     */
    class Live(private val clock: () -> Long = { System.currentTimeMillis() }) {
        private val exec = Executors.newSingleThreadExecutor { r -> Thread(r, "ain-noise-gate").apply { isDaemon = true } }
        private val ring = FloatArray(N); private var pos = 0; private var filled = 0
        private var since = 0
        @Volatile private var last = 0L
        private val st = State()
        private val frames = ArrayDeque<Frame>()
        @Volatile private var closed = false

        /** WebRTC record thread: copy and hand off (format 2 = PCM16). */
        fun feed(pcm16: ByteArray?, sampleRate: Int, channels: Int, audioFormat: Int = 2) {
            if (closed || pcm16 == null || pcm16.isEmpty() || sampleRate <= 0 || audioFormat != 2) return
            val now = clock()
            runCatching { exec.execute { process(pcm16, sampleRate, max(1, channels), now) } }
        }

        internal fun process(b: ByteArray, sr: Int, ch: Int, now: Long) {
            if (closed) return
            val n = b.size / 2 / ch
            val hop = sr * HOP_MS.toInt() / 1000
            for (i in 0 until n) {
                var s = 0f
                for (c in 0 until ch) { val k = (i * ch + c) * 2; s += ((b[k].toInt() and 0xff) or (b[k + 1].toInt() shl 8)).toShort() / 32768f }
                ring[pos] = s / ch; pos = (pos + 1) % N; if (filled < N) filled++
                since++
                if (since >= hop && filled >= N) {
                    since = 0
                    val win = FloatArray(N) { ring[(pos + it) % N] }
                    val dt = if (last > 0) min(200L, now - last) else HOP_MS
                    last = now
                    val f = frame(win, sr, st, dt) ?: continue
                    synchronized(frames) {
                        frames.addLast(f.copy(t = now))
                        while (frames.isNotEmpty() && now - frames.first.t > KEEP_MS) frames.removeFirst()
                    }
                }
            }
        }

        fun running(): Boolean = !closed && last > 0 && clock() - last < 500

        /** What was heard between two moments (ms since epoch). */
        fun between(t0: Long, t1: Long): Result {
            if (!running()) return Result("unknown", 0, 0, null)
            val fr = synchronized(frames) { frames.filter { it.t in t0..t1 } }
            return judge(fr, HOP_MS).copy(frames = fr.size)
        }

        fun close() { closed = true; runCatching { exec.shutdownNow() } }
    }
}
