package com.ainshop.app.live

// AIN Shop — what he hears and feels for each event (apply-five item 5, Dec 22, 2026;
// Nati: "the high beep is not the same as the low, and I want to know I actually got it").
// Same table as the web (voiceprefs.js BUZZ + beeps.js SHAPES + cues.js), checked by
// CueParityTest against parity/cues.json made from the web files:
//   LISTEN_START  A  HIGH beep (short, glides up)       + one short strong pulse  60
//   LISTEN_STOP   B  LOW beep (long, soft, glides down)  + one long SOFT buzz      250 (low amplitude)
//   PICKED        C  soft two-note "got it"              + quick double tap        40 · 70 · 40
//   ERROR         D  (she says it)                       + three short             50 · 50 · 50 · 50 · 50
//   RESULTS_READY E  (she reads them)                    + long then short         120 · 80 · 30
//   BREATH           searching, "vibrate instead" mode  + one faint tick          15
// ANSWER_READY no longer buzzes (it felt like the results buzz). With beeps off the
// buzz still comes; with vibration off nothing buzzes. Pure mapping, unit-tested; the
// phone plays it through Beeps + Haptics (CuePlayer in AppViewModel).

enum class Cue { LISTEN_START, LISTEN_STOP, RESULTS_READY, ANSWER_READY, PICKED, ERROR, BREATH }

enum class Tone { HIGH, LOW, CONFIRM }

/** amplitude: 1..255, or -1 = the phone's default strength. */
data class CueAction(val tone: Tone?, val vibrateMs: List<Long>, val amplitude: Int = -1)

object LiveCues {
    const val BUZZ_MS = 60L
    const val SOFT_AMPLITUDE = 70

    /** The web key for each cue (voiceprefs.js BUZZ) — parity. */
    val WEB_KEY = mapOf(Cue.LISTEN_START to "start", Cue.LISTEN_STOP to "stop", Cue.PICKED to "picked", Cue.ERROR to "error", Cue.RESULTS_READY to "results", Cue.BREATH to "breath")

    fun pattern(cue: Cue): List<Long> = when (cue) {
        Cue.LISTEN_START -> listOf(BUZZ_MS)
        Cue.LISTEN_STOP -> listOf(250L)
        Cue.PICKED -> listOf(40L, 70L, 40L)
        Cue.ERROR -> listOf(50L, 50L, 50L, 50L, 50L)
        Cue.RESULTS_READY -> listOf(120L, 80L, 30L)
        Cue.BREATH -> listOf(15L)
        Cue.ANSWER_READY -> emptyList()
    }

    fun actionFor(cue: Cue, beepsOn: Boolean, hapticsOn: Boolean = true, liveCall: Boolean = false): CueAction {
        val tone = if (!beepsOn) null else when (cue) {
            Cue.LISTEN_START -> Tone.HIGH
            Cue.LISTEN_STOP -> Tone.LOW
            Cue.PICKED -> if (liveCall) null else Tone.CONFIRM   // the live call's mic could hear it; the double tap still comes
            else -> null
        }
        val vib = if (hapticsOn) pattern(cue) else emptyList()
        return CueAction(tone, vib, if (cue == Cue.LISTEN_STOP || cue == Cue.BREATH) SOFT_AMPLITUDE else -1)
    }
}

/** Plays a cue on the phone (Beeps + Haptics); a fake in tests records them. */
fun interface CuePlayer {
    fun play(cue: Cue)
}
