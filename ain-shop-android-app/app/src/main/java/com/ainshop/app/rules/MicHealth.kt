package com.ainshop.app.rules

// AIN Shop — microphone health in the live call (Dec 25, 2026, test 134).
// Line-for-line port of the web michealth.js (parity fixtures parity/michealth.json,
// made by ain-shop-shared/tools/make-parity-fixtures.mjs from the web file).
//
// Nati's Dec 25 12:22 PM video: "Listening" on the card, no word ever reached the
// server, "I'm here" every ~10 s — the microphone delivered silence and nothing
// checked it. ONE rule on every platform:
//  - only time when he is EXPECTED to speak counts (call on, she is quiet, no search)
//  - dead = the recording stopped, the mic is muted / switched off, or the level is
//    digital silence (<= SILENT_LEVEL; a working mic always carries room noise)
//  - any sign of life (he was heard, or a level above SILENT_LEVEL) clears it
//  - DEAD_MS dead -> "restart" (once); still dead RECHECK_MS later -> "fallback"
//    (the phone's own listener, said plainly by voice); nothing after that
//  - level unknown: only when nothing was EVER heard, BLIND_MS -> restart,
//    BLIND_RECHECK_MS -> fallback
object MicHealth {
    const val SILENT_LEVEL = 0.00002   // under one 16-bit step (1/32768): only digital silence, never a quiet room
    const val DEAD_MS = 10_000L
    const val RECHECK_MS = 6_000L
    const val BLIND_MS = 20_000L
    const val BLIND_RECHECK_MS = 10_000L
    const val SHOW_MS = 3_000L
    const val MAX_DT = 3_000L

    class State {
        var deadMs = 0L; var blindMs = 0L; var restarts = 0; var fellBack = false
        var heardEver = false; var lastT = 0L; var restarting = false; var reason = ""
    }

    /** One sample. muted / ended / enabled / level: null = unknown. */
    data class Sample(
        val t: Long, val listening: Boolean, val heard: Boolean = false,
        val muted: Boolean? = null, val ended: Boolean? = null, val enabled: Boolean? = null, val level: Double? = null,
        val hold: Boolean = false,   // test 136: call paused / app hidden — nothing counts
    )

    /** status: ok | suspect | dead | restarting | fallback; action: null | restart | fallback. */
    data class Result(val status: String, val action: String?, val reason: String)

    fun step(s: State, x: Sample): Result {
        val t = x.t
        val dt = if (s.lastT != 0L) (t - s.lastT).coerceIn(0L, MAX_DT) else 0L
        s.lastT = t
        if (s.fellBack) return Result("fallback", null, s.reason)
        if (x.heard) { s.heardEver = true; s.deadMs = 0; s.blindMs = 0; s.restarting = false; s.reason = "" }
        // test 136 (Dec 27 option 3A): while she talks only a system-muted / ended track counts (hard evidence); a hold counts nothing
        val sysHard = when { x.ended == true -> "ended"; x.muted == true -> "muted"; else -> "" }
        if (!x.listening && (x.hold || sysHard.isEmpty())) return Result(if (s.restarting) "restarting" else if (s.deadMs >= SHOW_MS) "dead" else "ok", null, s.reason)
        val level = x.level?.takeIf { it.isFinite() }
        val hard = if (!x.listening) sysHard else when { x.ended == true -> "ended"; x.muted == true -> "muted"; x.enabled == false -> "disabled"; else -> "" }
        val silent = hard.isEmpty() && level != null && level <= SILENT_LEVEL
        val alive = hard.isEmpty() && level != null && level > SILENT_LEVEL
        if (alive) { s.deadMs = 0; s.blindMs = 0; s.restarting = false; s.reason = ""; return Result("ok", null, "") }
        if (hard.isNotEmpty() || silent) { s.deadMs += dt; s.reason = hard.ifEmpty { "silent" } }
        else if (!s.heardEver) { s.blindMs += dt; s.reason = s.reason.ifEmpty { "blind" } }
        val deadLimit = if (s.restarts > 0) RECHECK_MS else DEAD_MS
        val blindLimit = if (s.restarts > 0) BLIND_RECHECK_MS else BLIND_MS
        if (s.deadMs >= deadLimit || s.blindMs >= blindLimit) {
            val why = if (s.deadMs >= deadLimit) s.reason else "blind"
            if (s.restarts < 1) {
                s.restarts = 1; s.deadMs = 0; s.blindMs = 0; s.restarting = true; s.reason = why
                return Result("restarting", "restart", why)
            }
            s.fellBack = true; s.restarting = false; s.reason = why
            return Result("fallback", "fallback", why)
        }
        if (s.restarting) return Result("restarting", null, s.reason)
        val deadNow = hard.isNotEmpty() || silent
        if (deadNow && s.deadMs >= SHOW_MS) return Result("dead", null, s.reason)
        if (deadNow) return Result("suspect", null, s.reason)
        return Result("ok", null, s.reason)
    }

    /** Test 136 (web nativeStopped): the platform says the mic stopped capturing — the ONE restart now; nothing after it. */
    fun nativeStopped(s: State, reason: String?): Result {
        if (s.fellBack || s.restarts >= 1) return Result(if (s.fellBack) "fallback" else if (s.restarting) "restarting" else "ok", null, s.reason)
        s.restarts = 1; s.deadMs = 0; s.blindMs = 0; s.restarting = true; s.reason = reason?.ifEmpty { null } ?: "native"
        return Result("restarting", "restart", s.reason)
    }

    /** RMS level (0..1) of 16-bit little-endian PCM, the WebRTC recorder's samples. null = not 16-bit / empty. */
    fun pcmLevel(data: ByteArray?, audioFormat: Int = 2): Double? {
        if (data == null || data.size < 2 || audioFormat != 2) return null
        var sum = 0.0
        val n = data.size / 2
        for (i in 0 until n) {
            val v = ((data[2 * i + 1].toInt() shl 8) or (data[2 * i].toInt() and 0xff)).toShort().toDouble() / 32768.0
            sum += v * v
        }
        return Math.sqrt(sum / n)
    }

    private val EN = mapOf(
        "card" to "Microphone not hearing… tap to end",
        "restarting" to "Restarting the microphone… tap to end",
        "caption" to "The microphone is not picking up any sound. Restarting it…",
        "fallback" to "I can't hear you through the microphone on this call, so I'm switching to the phone's own listener. Tell me what you're looking for.",
        "denied" to "I can't use the microphone. Please allow it for AIN Shop in your phone's settings. For now I'll use the phone's own listener — tell me what you're looking for.",
        "none" to "I can't hear you through the microphone. Please check that the microphone is allowed for AIN Shop, then tap Talk to try again.",
    )
    private val HE = mapOf(
        "card" to "המיקרופון לא שומע… הקישו לסיום",
        "restarting" to "מפעילה מחדש את המיקרופון… הקישו לסיום",
        "caption" to "המיקרופון לא קולט שום צליל. מפעילה אותו מחדש…",
        "fallback" to "אני לא שומעת אותך דרך המיקרופון בשיחה הזאת, אז אני עוברת להאזנה של הטלפון עצמו. ספרו לי מה אתם מחפשים.",
        "denied" to "אין לי גישה למיקרופון. אנא אשרו אותו ל־AIN Shop בהגדרות הטלפון. בינתיים אשתמש בהאזנה של הטלפון — ספרו לי מה אתם מחפשים.",
        "none" to "אני לא שומעת אותך דרך המיקרופון. בדקו שהמיקרופון מאושר ל־AIN Shop, ואז הקישו על דברו כדי לנסות שוב.",
    )
    fun line(key: String, lang: String?): String {
        val m = if ((lang ?: "en").take(2) == "he") HE else EN
        return m[key] ?: EN[key] ?: ""
    }
}
