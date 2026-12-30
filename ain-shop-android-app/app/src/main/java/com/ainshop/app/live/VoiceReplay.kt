package com.ainshop.app.live

import com.ainshop.app.rules.EchoGuard
import com.ainshop.app.rules.NoiseGate
import com.ainshop.app.rules.YesNoAny

// AIN Shop test 145 (item 1) — voice replay rig, Android side. A straight port of the web
// voicereplay.js: ONE decision for a replayed clip, made by the same live rules in the same order
// (NoiseGate.judge -> BargeIn.onSpeechStart / onWords -> NoiseGate.turnVerdict + echo + bare yes/no).
// VoiceReplayParityTest runs the 60 synthetic clips of parity/replay60.json (made by running the web
// file) and requires identical answers. Pure: no audio, no network.
object VoiceReplay {
    data class Word(val text: String, val final: Boolean)
    data class Clip(
        val her: String?, val herMs: Long, val duplex: String?, val hop: Long,
        val frames: List<NoiseGate.Frame>, val words: List<Word>, val askedYesNo: Boolean,
    )
    data class Out(
        val gate: String, val start: String, val cut: Boolean, val cutAt: Int, val cutWhy: String, val hush: Boolean,
        val turn: String, val search: Boolean, val query: String, val why: String,
    )

    private fun countWords(t: String): Int { val n = t.trim(); return if (n.isEmpty()) 0 else n.split(Regex("\\s+")).size }

    fun replay(c: Clip): Out {
        val g = NoiseGate.judge(c.frames, c.hop)
        val her = c.her?.takeIf { it.isNotEmpty() }
        var start = "none"; var cut = false; var cutAt = -1; var cutWhy = ""; var hush = false
        val onsetTight = her != null && c.herMs < BargeIn.ONSET_ECHO_MS
        if (her != null) {
            val gate = if (g.verdict == "unknown") null else BargeIn.Gate(g.verdict, g.voicedMs, g.runMs)
            val s = BargeIn.onSpeechStart(true, c.herMs, gate, c.duplex ?: "guarded")
            start = s.action
            if (s.action == "cut") { cut = true; cutWhy = s.why }
            var i = 0
            while (i < c.words.size && !cut) {
                val w = BargeIn.onWords(true, c.words[i].text, her, c.words[i].final, onsetTight)
                if (w.action == "cut") { cut = true; cutAt = i; cutWhy = w.why; hush = w.hush }
                i++
            }
        }
        var fin = ""; for (w in c.words) if (w.final) fin = w.text
        val n = countWords(fin)
        val fresh = n > 0 && !(her != null && BargeIn.isEchoOf(fin, her)) && BargeIn.freshWords(fin, her ?: "").isNotEmpty()
        val turn = NoiseGate.turnVerdict(g.verdict, n, fresh, her != null, c.askedYesNo, n == 0)
        fun no(why: String) = Out(g.verdict, start, cut, cutAt, cutWhy, hush, turn, false, "", why)
        if (n == 0) return no(if (g.verdict == "voice") "no-words" else "silence")
        if (turn == "drop") return no("gate-drop")
        if (her != null && !cut && BargeIn.isEchoOf(fin, her)) return no("echo")
        if (hush) return no("hush")
        if (BargeIn.isStopWord(fin)) return no("command")
        val yn = YesNoAny.answer(fin)
        if (EchoGuard.bareAck(fin) || yn == "yes") return no(if (c.askedYesNo) "answer-yes" else "bare-yes")
        if (yn == "no") return no(if (c.askedYesNo) "answer-no" else "bare-no")
        if (her != null && BargeIn.answersHer(fin, her, onsetTight)) return no("answer-choice")
        return Out(g.verdict, start, cut, cutAt, cutWhy, hush, turn, true, fin, if (turn == "caution") "search-caution" else "search")
    }
}
