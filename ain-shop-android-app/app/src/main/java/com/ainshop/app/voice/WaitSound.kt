package com.ainshop.app.voice

import android.media.AudioAttributes
import android.media.AudioFormat
import android.media.AudioTrack
import android.os.Handler
import android.os.Looper
import kotlin.math.PI
import kotlin.math.abs
import kotlin.math.cos
import kotlin.math.exp
import kotlin.math.floor
import kotlin.math.max
import kotlin.math.min
import kotlin.math.pow
import kotlin.math.roundToInt
import kotlin.math.sin

// AIN Shop — the searching ("breath") sound (apply-five item 4, Dec 22, 2026).
// A straight port of the web waitsound.js (the one source of truth); WaitSoundParityTest
// checks the timing / stop / settings logic against parity/waitsound.json, made by running
// the web file with the same scripted clock.
//   - Silence for the first 1.5 s (a fast answer = no sound).
//   - Then a very soft low swell (196 Hz sine + quieter 294 Hz triangle, highs cut):
//     rise 1.0 s, fade 1.0 s, 1.2 s silence — one breath per 3.2 s, the wave's cycle.
//   - Quietest by default (-28 dBFS peak, 20+ dB under her voice), fades in over 2 breaths,
//     louder / quieter in 3 dB steps with a hard maximum.
//   - ~8 s "Still checking more stores.", ~20 s "Keep waiting, or try again?", ~30 s hard stop.
//   - Results: fade 200 ms + 200 ms silence before she speaks; he speaks / taps: stop at once;
//     background / phone call: stop, never resume by itself; never in the live call
//     (its microphone could hear it).
//   - Settings by voice and in Settings, kept on this phone: on / off / words instead /
//     vibrate instead / quieter / louder / reset sounds; every change said back.

data class WaitSettings(val mode: String = "breath", val level: Int = 0) {
    fun clean(): WaitSettings = WaitSettings(if (mode in WaitSound.MODES) mode else "breath", level.coerceIn(0, WaitSound.LEVELS_DB.size - 1))
}

/** What the waiter needs from the phone (a fake in tests). */
interface WaitHost {
    fun schedule(ms: Long, fn: () -> Unit): Any
    fun cancel(handle: Any)
    fun now(): Long
    fun playBreath(cycle: Int, peakDb: Int) {}
    fun fadeOut(ms: Long) {}
    fun stopNow() {}
    fun say(text: String, kind: String) {}
    fun vibrate() {}
    fun isSpeaking(): Boolean = false
    fun micRisk(): Boolean = false
    fun narrate(): Boolean = true
    fun settings(): WaitSettings
}

object WaitSound {
    val MODES = listOf("breath", "words", "vibrate", "off")
    val LEVELS_DB = listOf(-28, -25, -22, -19)
    val FADE_IN_DB = listOf(-6, -3, 0)
    const val START_DELAY_MS = 1500L
    const val RISE_MS = 1000L
    const val FADE_MS = 1000L
    const val GAP_MS = 1200L
    const val CYCLE_MS = 3200L
    const val STILL_AT_MS = 8000L
    const val ASK_AT_MS = 20000L
    const val HARD_STOP_MS = 30000L
    const val RESULTS_FADE_MS = 200L
    const val PRE_SPEECH_GAP_MS = 200L
    val LINES = mapOf(
        "still" to "Still checking more stores.",
        "ask" to "This is taking long. Keep waiting, or try again?",
        "hard" to "Sorry, this search is taking too long. Say try again, or ask for something else.",
    )

    // ---------- voice commands (same words as the web) ----------
    fun norm(t: String?): String = (t ?: "").lowercase().replace(Regex("[’']"), "")
        .replace(Regex("[^\\p{L}\\p{N}\\s]"), " ").replace(Regex("\\s+"), " ").trim()
    private const val SOUND = "(?:the )?(?:search(?:ing)?|waiting|breath(?:ing)?|thinking) (?:sound|noise|tone)"
    private val RX: LinkedHashMap<String, Regex> = linkedMapOf(
        "off" to Regex("^(?:turn |switch )?(?:off $SOUND|$SOUND off)$|^(?:no|stop the|mute the) " + SOUND.replace("(?:the )?", "") + "$|^silence while (?:you )?search(?:ing)?$"),
        "on" to Regex("^(?:turn |switch )?(?:on $SOUND|$SOUND on)$"),
        "quieter" to Regex("^(?:make )?$SOUND (?:quieter|softer|lower)$|^(?:quieter|softer) $SOUND$"),
        "louder" to Regex("^(?:make )?$SOUND (?:louder|higher)$|^louder $SOUND$"),
        "words" to Regex("^(?:use )?words instead$|^(?:just |only )?(?:tell me|say it) (?:in words|with words)$"),
        "vibrate" to Regex("^(?:use )?(?:vibrate|vibration|buzz) instead$|^vibrate while (?:you )?search(?:ing)?$"),
        "reset" to Regex("^reset (?:the |all )?sounds?$|^(?:sounds?|searching sound) (?:back to )?(?:default|normal)$"),
    )
    fun match(text: String?): String? {
        val t = norm(text); if (t.isEmpty()) return null
        for ((k, r) in RX) if (r.containsMatchIn(t)) return k
        return null
    }
    data class CmdResult(val kind: String, val msg: String, val settings: WaitSettings)
    /** null = not ours; else the new settings (to save) and the line to say back. */
    fun cmd(text: String?, current: WaitSettings, playingNow: Boolean): CmdResult? {
        var k = match(text); val t = norm(text)
        if (k == null && playingNow && Regex("^(quieter|softer|louder)$").matches(t)) k = if (t == "louder") "louder" else "quieter"
        if (k == null) return null
        var s = current.clean()
        return when (k) {
            "off" -> CmdResult(k, "Searching sound off.", s.copy(mode = "off"))
            "on" -> CmdResult(k, "Searching sound on.", s.copy(mode = "breath"))
            "words" -> CmdResult(k, "Searching sound off. I will tell you in words while I search.", s.copy(mode = "words"))
            "vibrate" -> CmdResult(k, "I will vibrate gently while I search, instead of the sound.", s.copy(mode = "vibrate"))
            "reset" -> CmdResult(k, "Sounds reset. The searching sound is on, at the quietest.", WaitSettings())
            "quieter" -> {
                s = s.copy(mode = "breath")
                if (s.level == 0) CmdResult(k, "The searching sound is already at the quietest.", s)
                else CmdResult(k, "Searching sound quieter.", s.copy(level = s.level - 1))
            }
            "louder" -> {
                s = s.copy(mode = "breath")
                if (s.level >= LEVELS_DB.size - 1) CmdResult(k, "That is the loudest the searching sound goes.", s)
                else CmdResult(k, "Searching sound louder.", s.copy(level = s.level + 1))
            }
            else -> null
        }
    }

    fun peakDb(cycle: Int, level: Int) = LEVELS_DB[level.coerceIn(0, LEVELS_DB.size - 1)] + FADE_IN_DB[min(cycle, FADE_IN_DB.size - 1)]

    // ---------- the breath samples (same synthesis as the web WAV) ----------
    const val SAMPLE_RATE = 16000
    fun breathPcm(peakDb: Int): ShortArray {
        val n = (SAMPLE_RATE * (RISE_MS + FADE_MS) / 1000).toInt()
        val nRise = (SAMPLE_RATE * RISE_MS / 1000).toInt()
        val peak = 10.0.pow(peakDb / 20.0)
        val a = 1 - exp(-2 * PI * 400 / SAMPLE_RATE)
        var lp = 0.0
        return ShortArray(n) { i ->
            val env = if (i < nRise) sin(PI / 2 * i / nRise).pow(2) else cos(PI / 2 * (i - nRise) / (n - nRise)).pow(2)
            val ph = 293.66 * i / SAMPLE_RATE
            val tri = 4 * abs(ph - floor(ph + 0.5)) - 1
            val x = sin(2 * PI * 196 * i / SAMPLE_RATE) * 0.75 + tri * 0.25 * 0.35
            lp += a * (x - lp)
            (max(-1.0, min(1.0, lp * env * peak / 0.8)) * 32767).roundToInt().toShort()
        }
    }
}

/** The timing / stop state machine (pure; same as waitsound.js createWaiter). */
class Waiter(private val host: WaitHost) {
    var active = false; private set
    var playing = false; private set
    var asked = false; private set
    private var id = 0
    private var cycle = 0
    private var startedAt = 0L
    private var blocked = false
    private val timers = ArrayList<Any>()
    val events = ArrayList<String>()   // "t:event" — same strings as the web events() (parity)
    val spoke = ArrayList<String>()

    private fun later(ms: Long, fn: () -> Unit) { timers.add(host.schedule(ms, fn)) }
    private fun clearAll() { timers.forEach { runCatching { host.cancel(it) } }; timers.clear() }
    private fun opt(): WaitSettings = runCatching { host.settings().clean() }.getOrDefault(WaitSettings())
    private fun log(e: String) { events.add("${host.now() - startedAt}:$e") }

    private fun breathe(myId: Int) {
        if (!active || myId != id) return
        val s = opt()
        if (!host.isSpeaking() && !host.micRisk()) {
            if (s.mode == "breath") { playing = true; val db = WaitSound.peakDb(cycle, s.level); log("breath:$cycle:$db"); runCatching { host.playBreath(cycle, db) }; cycle++ }
            else if (s.mode == "vibrate") { log("vibrate:$cycle"); runCatching { host.vibrate() }; cycle++ }
        } else log("paused")
        later(WaitSound.CYCLE_MS) { breathe(myId) }
    }
    private fun sayNow(kind: String) {
        if (!active) return
        if (playing) { runCatching { host.stopNow() }; playing = false }
        spoke.add(kind); log("say:$kind")
        runCatching { host.say(WaitSound.LINES.getValue(kind), kind) }
    }
    fun start(why: String = ""): Boolean {
        clearAll()
        if (blocked) return false
        active = true; id++; cycle = 0; playing = false; startedAt = host.now(); asked = false; spoke.clear(); events.clear()
        val myId = id
        log("start:$why")
        later(WaitSound.START_DELAY_MS) { breathe(myId) }
        later(WaitSound.STILL_AT_MS) { if (active && myId == id && (host.narrate() || opt().mode == "words")) sayNow("still") }
        later(WaitSound.ASK_AT_MS) { if (active && myId == id) { asked = true; sayNow("ask") } }
        later(WaitSound.HARD_STOP_MS) { if (active && myId == id) { sayNow("hard"); stop("timeout") } }
        return true
    }
    /** -> ms to wait before speaking (0 = speak now). */
    fun stop(why: String): Long {
        val wasPlaying = playing; val wasActive = active
        clearAll()
        active = false; playing = false
        if (why == "background" || why == "call") blocked = true
        if (wasActive) log("stop:$why")
        if (!wasPlaying) return 0
        if (why == "results" || why == "error" || why == "done") {
            runCatching { host.fadeOut(WaitSound.RESULTS_FADE_MS) }
            return WaitSound.RESULTS_FADE_MS + WaitSound.PRE_SPEECH_GAP_MS
        }
        runCatching { host.stopNow() }
        return 0
    }
    fun unblock() { blocked = false }
    fun answer(text: String?): String? {
        if (!asked) return null
        val t = WaitSound.norm(text)
        if (Regex("^(?:yes |ok(?:ay)? )?(?:keep waiting|wait|keep going|keep looking|yes keep (?:waiting|looking)|i ?ll wait)$").matches(t)) { asked = false; return "wait" }
        if (Regex("^(?:try again|again|retry|search again|try it again|start over)$").matches(t)) { asked = false; stop("retry"); return "retry" }
        return null
    }
}

/** Plays the breath on the phone (AudioTrack, sonification — not the voice path). */
class BreathPlayer {
    private val tracks = HashMap<Int, AudioTrack?>()
    private var current: AudioTrack? = null
    private val main = Handler(Looper.getMainLooper())

    fun play(peakDb: Int) {
        val t = tracks.getOrPut(peakDb) { build(WaitSound.breathPcm(peakDb)) } ?: return
        try {
            current = t
            if (t.playState == AudioTrack.PLAYSTATE_PLAYING) t.stop()
            t.setVolume(1f); t.setPlaybackHeadPosition(0); t.play()
        } catch (_: Exception) { }
    }
    fun fadeOut(ms: Long) {
        val t = current ?: return
        for (i in 1..4) main.postDelayed({ try { t.setVolume(1f - i / 4f); if (i == 4) t.stop() } catch (_: Exception) { } }, ms * i / 4)
    }
    fun stopNow() { try { current?.stop() } catch (_: Exception) { } }
    fun release() { tracks.values.forEach { try { it?.release() } catch (_: Exception) { } }; tracks.clear(); current = null }

    private fun build(samples: ShortArray): AudioTrack? = try {
        AudioTrack.Builder()
            .setAudioAttributes(AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_ASSISTANCE_SONIFICATION).setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION).build())
            .setAudioFormat(AudioFormat.Builder().setChannelMask(AudioFormat.CHANNEL_OUT_MONO).setEncoding(AudioFormat.ENCODING_PCM_16BIT).setSampleRate(WaitSound.SAMPLE_RATE).build())
            .setBufferSizeInBytes(samples.size * 2)
            .setTransferMode(AudioTrack.MODE_STATIC)
            .build().also { it.write(samples, 0, samples.size) }
    } catch (_: Exception) { null }
}
