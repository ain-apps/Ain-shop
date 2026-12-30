package com.ainshop.app.live

import com.google.gson.Gson
import com.google.gson.JsonObject

// AIN Shop — barge-in rules (apply-five item 2, Dec 22, 2026). A straight port of
// the web bargein.js (the one source of truth); BargeInParityTest checks this file
// against fixtures made by running the web file (ain-shop-shared/tools/
// make-parity-fixtures.mjs → parity/bargein.json).
//   - The mic stays open while she speaks; nothing here mutes it.
//   - Voice over her: cut at once on an echo-cancelled line (headset) or when the
//     gate says real nearby voice; on the loudspeaker wait for his first words.
//   - Words over her: her own words heard back never cut; "stop" / "wait" / "next" /
//     a number always cut; 2+ words with a new word (not in her line) = him: cut.
//   - Cutting = cancel the answer + flush playback + truncate to what was played.
object BargeIn {
    const val VOICED_MS = 160L
    const val RUN_MS = 90L
    const val ONSET_ECHO_MS = 350L
    const val TARGET_CUT_MS = 300L
    const val POLL_MS = 40L

    private val STOP_RE = Regex("^(?:stop|stop it|stop talking|wait|wait wait|hold on|hang on|pause|quiet|be quiet|shh+|enough|that'?s enough|ok(?:ay)? stop|no stop|cancel|next|more|next one|go on|skip|back|previous|(?:buy |open |tell me about )?(?:number |item |the )?(?:\\d+|one|two|three|four|five|six|seven|eight|nine|ten|first|second|third|fourth|fifth)(?: one)?)$")
    private val HUSH_RE = Regex("^(?:stop|stop it|stop talking|wait|wait wait|hold on|hang on|pause|quiet|be quiet|shh+|enough|that'?s enough|ok(?:ay)? stop|no stop)$")

    data class Gate(val verdict: String, val voicedMs: Long, val runMs: Long)
    data class Decision(val action: String, val why: String, val hush: Boolean = false)

    fun norm(s: String?): String = (s ?: "").lowercase()
        .replace(Regex("[’‘`]"), "'")
        .replace(Regex("[^\\p{L}\\p{N}\\s']"), " ")
        .replace(Regex("\\s+"), " ").trim()

    private fun words(s: String?): List<String> { val n = norm(s); return if (n.isEmpty()) emptyList() else n.split(" ") }

    private fun sameWord(a: String, b: String): Boolean {
        if (a == b) return true
        if (a.length < 4 || b.length < 4) return false
        return a.substring(0, 4) == b.substring(0, 4) && kotlin.math.abs(a.length - b.length) <= 3
    }
    private fun inLine(w: String, rw: List<String>) = rw.any { sameWord(w, it) }

    fun isEchoOf(text: String?, ref: String?): Boolean {
        val ws = words(text); val rw = words(ref)
        if (ws.isEmpty() || rw.isEmpty()) return false
        val inHer = ws.count { inLine(it, rw) }
        if (inHer.toDouble() / ws.size < 0.6) return false
        if (ws.size < 3) return inHer == ws.size
        var hit = 0
        for (j in 1 until ws.size) {
            for (i in 1 until rw.size) if (sameWord(ws[j - 1], rw[i - 1]) && sameWord(ws[j], rw[i])) { hit++; break }
        }
        return hit.toDouble() / (ws.size - 1) >= 0.5
    }
    fun isStopWord(text: String?) = STOP_RE.matches(norm(text))
    fun isHushWord(text: String?) = HUSH_RE.matches(norm(text))
    fun newWords(text: String?, herText: String?): List<String> { val rw = words(herText); return words(text).filter { it.length >= 3 && !inLine(it, rw) } }
    // test 145 (= bargein.js freshWords): at the end of a turn a cough + "the" / "hmm" is not a new request
    private val TURN_FILL = setOf("the", "and", "but", "hmm", "hmmm", "umm", "ummm", "uhh", "uhm", "huh", "err", "erm", "ahh", "ohh", "ooh", "ugh", "well")
    fun freshWords(text: String?, herText: String?): List<String> = newWords(text, herText).filter { it !in TURN_FILL }

    fun onSpeechStart(herSpeaking: Boolean, msSinceHerStart: Long, gate: Gate?, duplex: String?): Decision {
        if (!herSpeaking) return Decision("none", "she-is-quiet")
        if (gate != null && gate.verdict.isNotEmpty() && gate.verdict != "unknown") {
            if (gate.verdict == "voice" && gate.voicedMs >= VOICED_MS && gate.runMs >= RUN_MS) return Decision("cut", "gate-voice")
            if (gate.verdict == "noise" || gate.verdict == "far") return Decision("keep", "gate-" + gate.verdict)
            return Decision("wait", "gate-short")
        }
        if (duplex == "full") return Decision("wait", "wait-for-words")   // test 137 (= web bargein.js): a sound alone never cuts her; his words or the gate decide
        if (msSinceHerStart < ONSET_ECHO_MS) return Decision("wait", "her-onset")
        return Decision("wait", "loudspeaker-wait-for-words")
    }

    fun onWords(herSpeaking: Boolean, text: String?, herText: String?, final: Boolean, onsetTight: Boolean): Decision {
        if (!herSpeaking) return Decision("none", "she-is-quiet")
        val t = norm(text)
        if (t.isEmpty()) return Decision("keep", "empty")
        val ws = t.split(" ")
        if (isStopWord(t)) {
            if (onsetTight && (" " + words(herText).joinToString(" ") + " ").contains(" $t ")) return Decision("keep", "her-own-stop-word")
            return Decision("cut", "stop-word", isHushWord(t))
        }
        if (answersHer(t, herText, onsetTight)) return Decision("cut", "answer")   // test 142 (same as bargein.js answersHer)
        if (isEchoOf(t, herText)) return Decision("keep", "echo")
        val fresh = newWords(t, herText)
        if (ws.size >= 2 && fresh.isNotEmpty() && fresh.size * 2 >= ws.size) return Decision("cut", "new-request")
        if (final && ws.size >= 3 && fresh.isNotEmpty()) return Decision("cut", "new-request-final")
        return Decision("keep", if (ws.size < 2) "one-word" else "her-words")
    }

    // Test 142: a REAL answer over her question that repeats her words — a yes / no word she did not
    // say, or exactly ONE of the choices she offered — cuts, when it did not start on her voice.
    private val YES_NO = setOf("yes", "yeah", "yep", "yup", "ya", "ok", "okay", "sure", "no", "nope", "nah", "correct", "right")
    private val FILL = setOf("the", "just", "please", "one", "ones", "uh", "um", "oh", "well", "thanks", "thank", "you", "go", "with", "let", "lets", "do", "want", "take", "like", "a", "an", "i")
    private fun lastQuestion(herText: String?): String? = Regex("[^.?!]*\\?").findAll(herText ?: "").lastOrNull()?.value
    private fun choicesOf(q: String?): List<List<String>>? {
        if (q == null) return null
        val t = q.lowercase().replace(Regex("\\?\\s*$"), "")
        if (!Regex("\\bor\\b").containsMatchIn(t)) return emptyList()
        return t.split(Regex(",|;|\\bor\\b")).map { words(it) }.filter { it.isNotEmpty() }
    }
    private fun runIn(rest: List<String>, seg: List<String>): Boolean {
        var i = 0
        while (i + rest.size <= seg.size) {
            var ok = true
            for (k in rest.indices) if (!sameWord(rest[k], seg[i + k])) { ok = false; break }
            if (ok) return true
            i++
        }
        return false
    }
    fun answersHer(text: String?, herText: String?, onsetTight: Boolean): Boolean {
        if (onsetTight) return false
        val q = lastQuestion(herText); val segs = choicesOf(q) ?: return false
        val hw = words(text); if (hw.isEmpty() || hw.size > 6) return false
        val lw = words(q)
        val yn = hw.filter { it in YES_NO && it !in lw }
        val rest = hw.filter { it !in YES_NO && it !in FILL }
        if (yn.isNotEmpty() && rest.isEmpty()) return true
        if (rest.isEmpty() || segs.size < 2) return false
        return segs.count { runIn(rest, it) } == 1
    }

    private val gson = Gson()
    /** The data-channel messages that cut her off, in order (same as bargein.js cutMessages). */
    fun cutMessages(responding: Boolean, item: String?, playedMs: Long?): List<String> {
        val out = ArrayList<String>()
        if (responding) out.add(LiveMessages.RESPONSE_CANCEL)
        out.add(LiveMessages.AUDIO_CLEAR)
        if (!item.isNullOrEmpty() && playedMs != null && playedMs >= 0) {
            out.add(gson.toJson(JsonObject().apply {
                addProperty("type", "conversation.item.truncate"); addProperty("item_id", item)
                addProperty("content_index", 0); addProperty("audio_end_ms", playedMs)
            }))
        }
        return out
    }

    fun worstCutMs(pollMs: Long = POLL_MS) = VOICED_MS + pollMs
}
