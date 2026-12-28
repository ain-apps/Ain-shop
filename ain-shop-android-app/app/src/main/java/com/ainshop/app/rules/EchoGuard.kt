package com.ainshop.app.rules

// AIN Shop — never act on her own voice, never search on a bare "yeah".
// Ports of the iPhone/web rules (ain-shop-claude-fix1):
//   • turntalk.js isEchoOf / isFragmentOf / isEchoFinal (Dec 20, 2026):
//     her own line heard back through the speaker is never a request.
//   • intent.js bareAck + smalltalk.js kind (build 128, Nati's Dec 21
//     video 2): a bare yes ("yeah", "yes please", "okay sure") with no item
//     is NEVER a search. It only answers a question that is open right now;
//     with no open question she says the small-talk line and keeps listening.
// Parity fixtures: parity/echo.json, parity/bareack.json.

object EchoGuard {
    data class SpokenLine(val text: String, val at: Long)

    fun echoWords(s: String?): List<String> =
        (s ?: "").lowercase().replace(Regex("[^\\p{L}\\p{N}\\s]"), " ").split(Regex("\\s+")).filter { it.length > 1 }

    fun isEchoOf(text: String, ref: String?): Boolean {
        val ws = echoWords(text)
        if (ws.isEmpty() || ref.isNullOrEmpty()) return false
        val rw = echoWords(ref)
        val rs = rw.toSet()
        if (ws.count { it in rs }.toDouble() / ws.size < 0.6) return false
        if (ws.size < 3) return true
        val bi = HashSet<String>()
        for (i in 1 until rw.size) bi.add(rw[i - 1] + " " + rw[i])
        var hit = 0
        for (j in 1 until ws.size) if ((ws[j - 1] + " " + ws[j]) in bi) hit++
        return hit.toDouble() / (ws.size - 1) >= 0.5
    }

    fun editDist(a: String, b: String): Int {
        if (a == b) return 0
        val m = a.length
        val n = b.length
        if (m == 0) return n
        if (n == 0) return m
        var prev = IntArray(n + 1) { it }
        for (i in 1..m) {
            val cur = IntArray(n + 1)
            cur[0] = i
            for (j in 1..n) cur[j] = minOf(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + if (a[i - 1] == b[j - 1]) 0 else 1)
            prev = cur
        }
        return prev[n]
    }

    private fun stem(w: String) = if (w.length > 4) w.replace(Regex("(ing|ed|es|s)$"), "") else w
    private fun skel(w: String) = if (w.isEmpty()) w else w[0] + w.substring(1).replace(Regex("[aeiouy]"), "")

    fun wordSim(a: String, b: String): Boolean {
        if (a == b) return true
        val sa = stem(a)
        val sb = stem(b)
        if (sa.length >= 3 && sa == sb) return true
        if (a.length >= 4 && b.length >= 4 && editDist(a, b) <= (if (maxOf(a.length, b.length) >= 7) 2 else 1)) return true
        val ka = skel(a)
        val kb = skel(b)
        if (a.isNotEmpty() && b.isNotEmpty() && a[0] == b[0] && ka.length >= 4 && kb.length >= 4 && editDist(ka, kb) <= 1) return true
        return false
    }

    /** Is `text` a piece of her line? onHerVoice: the speech started while she talked. */
    fun isFragmentOf(text: String, line: String, onHerVoice: Boolean, tight: Boolean? = null, strict: Boolean = false): Boolean {
        val fw = echoWords(text)
        val lw = echoWords(line)
        if (fw.isEmpty() || lw.isEmpty()) return false
        if (fw.joinToString(" ") == lw.joinToString(" ")) return true
        if (!onHerVoice) return false
        if (fw.size < 2) return false
        if (fw.size == 2 && tight == false) return false
        var at = -1
        var unmatched = 0
        var first = -1
        var last = -1
        for (i in fw.indices) {
            var hit = -1
            var j = at + 1
            while (j < lw.size && j <= at + 3) { if (wordSim(fw[i], lw[j])) { hit = j; break }; j++ }
            if (hit < 0 && at < 0) { for (k in lw.indices) if (wordSim(fw[i], lw[k])) { hit = k; break } }
            if (hit < 0) {
                if (fw.size >= 3 && fw[i].length <= 3 && unmatched == 0 && !strict) { unmatched++; continue }   // test 139: strict = every word hers
                return false
            }
            if (first < 0) first = hit
            last = hit
            at = hit
        }
        if (first < 0) return false
        if (fw.size == 2 && last - first != 1) return false
        return true
    }

    /**
     * Is this FINAL her own recent line heard back? `recent` = her lines,
     * newest last. `onHer`/`tight` = did his speech start while her voice
     * was sounding (≤0.6 s / ≤0.25 s after it)? `near` (test 139) = in her
     * 2.5 s echo tail. = web turntalk.js isEchoFinal → echoVerdict.
     */
    fun isEchoFinal(text: String, recent: List<SpokenLine>, now: Long, onHer: Boolean, tight: Boolean, near: Boolean = false): Boolean =
        echoVerdict(text, recent, now, onHer, tight, near)

    // ---- test 139 (R1, = web turntalk.js echoVerdict / answerTo) ----
    // 1. her whole line heard back = echo; 2. a real ANSWER to her newest question (a yes / no word
    // she did not say, or exactly ONE of her offered choices, unless heard while her voice still
    // sounded) = his; 3. the older rules; 4. the late tail: 3+ words, every word hers in her order,
    // started in her echo tail = echo. Fixture: parity/echoverdict.json.
    const val ECHO_TAIL_MS = 2500L
    private val ANSWER_YES_NO = setOf("yes", "yeah", "yep", "yup", "ya", "ok", "okay", "sure", "no", "nope", "nah", "correct", "right")
    private val ANSWER_FILL = setOf("the", "just", "please", "one", "ones", "uh", "um", "oh", "well", "thanks", "thank", "you", "go", "with", "let", "lets", "do", "want", "take", "like")
    private fun choicesOf(line: String): List<List<String>>? {
        val t = line.lowercase()
        if (!Regex("[?？؟]\\s*$").containsMatchIn(t.trim())) return null
        if (!Regex("\\bor\\b").containsMatchIn(t)) return emptyList()   // a yes / no question: no choices
        return t.replace(Regex("[?？؟]\\s*$"), "").split(Regex(",|;|\\bor\\b")).map { echoWords(it) }.filter { it.isNotEmpty() }
    }
    private fun numsOf(s: String): List<String> = Regex("\\d+").findAll(s).map { it.value }.toList()
    private fun newNumber(text: String, line: String): Boolean { val ln = numsOf(line); return numsOf(text).any { it !in ln } }
    private fun runIn(rest: List<String>, seg: List<String>): Boolean {
        var i = 0
        while (i + rest.size <= seg.size) {
            var ok = true
            for (k in rest.indices) { val a = rest[k]; val b = seg[i + k]; if (!(a == b || (stem(a).length >= 3 && stem(a) == stem(b)))) { ok = false; break } }
            if (ok) return true
            i++
        }
        return false
    }
    fun answerTo(text: String, line: String, tight: Boolean): Boolean {
        val segs = choicesOf(line) ?: return false
        val hw = echoWords(text)
        if (hw.isEmpty() || hw.size > 6) return false
        val lw = echoWords(line)
        val yn = hw.filter { it in ANSWER_YES_NO && it !in lw }
        val rest = hw.filter { it !in ANSWER_YES_NO && it !in ANSWER_FILL }
        if (yn.isNotEmpty() && (rest.isEmpty() || runIn(rest, lw))) return true
        // a yes word she DID say leads his reply and the rest is a run of her line that does not follow that word there
        if (hw[0] in ANSWER_YES_NO && rest.isNotEmpty() && hw.drop(1).none { it in ANSWER_YES_NO } && runIn(rest, lw)) {
            val at = lw.indexOf(hw[0])
            if (at >= 0 && lw.drop(at + 1).take(rest.size).joinToString(" ") != rest.joinToString(" ")) return true
        }
        if (rest.isEmpty() || segs.size < 2 || tight) return false
        return segs.count { runIn(rest, it) } == 1
    }
    fun echoVerdict(text: String, lines: List<SpokenLine>, now: Long, onHer: Boolean, tight: Boolean, near: Boolean, skip: String? = null): Boolean {
        val fw = echoWords(text)
        if (fw.isEmpty()) return false
        val norm = fw.joinToString(" ")
        val list = lines.filter { now - it.at <= 60_000 && !(skip != null && it.text == skip) }
        val newest = list.lastOrNull()
        if (newest != null && norm == echoWords(newest.text).joinToString(" ")) return true
        if (newest != null && now - newest.at <= 20_000 && answerTo(text, newest.text, tight)) return false
        for (line in list.asReversed()) {
            val lw = echoWords(line.text)
            if (lw.isEmpty()) continue
            if (norm == lw.joinToString(" ")) return true
            if (newNumber(text, line.text)) continue   // a number she never said is his
            if (fw.size >= 2 && onHer && isFragmentOf(text, line.text, onHerVoice = true, tight = tight)) return true
            if ("right" in fw && isEchoOf(text, line.text)) return true
            if (fw.size >= 4 && fw.size >= lw.size * 0.5 && isEchoOf(text, line.text)) return true
            if (fw.size >= 3 && fw.all { it in lw } && isEchoOf(text, line.text)) return true
            if (fw.size >= 3 && near && !onHer && now - line.at <= 30_000 && isFragmentOf(text, line.text, onHerVoice = true, strict = true)) return true
        }
        return false
    }

    // ---- bare yes (intent.js bareAck) ----
    private val ACK_WORDS = setOf(
        "yes", "yeah", "yea", "ya", "yah", "yep", "yup", "ok", "okay", "okey", "k", "sure", "right", "correct", "alright", "exactly",
        "definitely", "absolutely", "mhm", "mmhm", "uhhuh", "aha", "please", "totally", "indeed",
        "כן", "בטח", "בסדר", "אוקיי", "אוקי", "נכון", "סבבה", "יופי", "בהחלט", "ודאי",
    )
    private val ACK_FILL = setOf(
        "oh", "um", "umm", "uh", "ah", "well", "so", "hmm", "hm", "mm", "and", "all", "of", "course", "sounds", "good", "that",
        "thats", "s", "is", "it", "go", "ahead", "do", "fine", "cool", "great", "thanks", "thank", "you", "טוב",
    )

    /** intent.js normalize (the parts that matter for English + Hebrew). */
    fun intentNorm(s: String?): String {
        var t = (s ?: "").lowercase()
        t = java.text.Normalizer.normalize(t, java.text.Normalizer.Form.NFKD)
        t = t.replace(Regex("[\\u0300-\\u036f]"), "")
            .replace(Regex("[\\u0591-\\u05c7]"), "")
            .replace("\u05f0", "\u05d5\u05d5").replace("\u05f1", "\u05d5\u05d9").replace("\u05f2", "\u05d9\u05d9")   // Yiddish ligatures → two letters (= intent.js)
            .replace(Regex("[\\u064b-\\u065f\\u0670]"), "")
            .replace(Regex("[\\u200b-\\u200f\\u202a-\\u202e\\u2066-\\u2069]"), "")
            .replace(Regex("[’'`´]"), "")
            .replace(Regex("[^\\p{L}\\p{N}]+"), " ")
        return t.replace(Regex("\\s+"), " ").trim()
    }

    fun bareAck(text: String?): Boolean {
        val t = intentNorm(text).replace(Regex("\\buh huh\\b"), "uhhuh").replace(Regex("\\bmm hmm\\b"), "mmhm").replace(Regex("\\bmm hm\\b"), "mmhm")
        if (t.isEmpty() || t.length > 40) return false
        // test 136 (option 5C, = intent.js): a bare yes in ANY of the 54 app languages (whole utterance only)
        if (YesNoAny.answer(text) == "yes") return true
        var ack = 0
        for (w in t.split(" ").filter { it.isNotEmpty() }) {
            if (w in ACK_WORDS) { ack++; continue }
            if (w in ACK_FILL) continue
            return false
        }
        return ack > 0
    }

    // ---- small talk (smalltalk.js kind / reply) ----
    private val GREET = setOf(
        "hello", "hi", "hey", "hiya", "howdy", "heya", "good morning", "good afternoon", "good evening", "good day",
        "שלום", "היי", "הי", "אהלן", "בוקר טוב", "ערב טוב", "צהריים טובים",
    )
    private val AROUND = setOf("there", "ain", "shop", "ayin", "again", "everyone", "you", "oh", "um", "uh", "well", "so", "עין", "שופ")

    private fun stNorm(s: String?): String {
        var t = (s ?: "").lowercase()
        t = java.text.Normalizer.normalize(t, java.text.Normalizer.Form.NFKD).replace(Regex("[\\u0300-\\u036f]"), "")
        // test 136 (= smalltalk.js norm): every script survives — "да", "はい", "نعم" used to normalise
        // to nothing, so smallTalkKind gave up before bareAck ever saw them
        return t.replace(Regex("[^\\p{L}\\p{N}\\s]"), " ").replace(Regex("\\s+"), " ").trim()
    }

    /** "greet" | "ack" | null */
    fun smallTalkKind(text: String?): String? {
        val t = stNorm(text)
        if (t.isEmpty()) return null
        val w = t.split(" ")
        if (w.size > 6) return null
        var greet = false
        val rest = ArrayList<String>()
        var i = 0
        while (i < w.size) {
            val two = if (i + 1 < w.size) w[i] + " " + w[i + 1] else null
            if (two != null && two in GREET) { greet = true; i += 2; continue }
            if (w[i] in GREET) greet = true else if (w[i] !in AROUND) rest.add(w[i])
            i++
        }
        if (greet) return if (rest.isEmpty() || bareAck(rest.joinToString(" "))) "greet" else null
        return if (bareAck(text)) "ack" else null
    }

    fun smallTalkReply(kind: String?, hasResults: Boolean, name: String?, lang: String = "en"): String {
        val nm = name?.takeIf { it.isNotBlank() }
        if (lang.startsWith("he")) {
            if (kind == "ack" && hasResults) return "בסדר. אמרו \"הבא\" כדי לשמוע עוד, או מה עוד אתם מחפשים."
            return "היי" + (if (nm != null) " $nm" else "") + ", מה אתם מחפשים היום?"
        }
        if (kind == "ack" && hasResults) return "Okay. Say next to hear more, or tell me what else you're looking for."
        return "Hi" + (if (nm != null) " $nm" else "") + ", what are you looking for today?"
    }
}
