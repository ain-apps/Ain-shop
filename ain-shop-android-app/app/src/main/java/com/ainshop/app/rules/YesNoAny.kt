package com.ainshop.app.rules

// AIN Shop — a bare yes / no in ANY of the 54 app languages (test 136, option 5C; port of
// vcmd.js yesNoAny, Nati's Dec 27 video 3: "Ja" was read back as "Ja — right?").
// The WHOLE utterance only — the exact phrase, or the phrase with that language's polite
// filler taken off — never a word inside a sentence ("da Nike", "si quiero zapatos" are not
// answers). The screen language and English first (vcmd.js readings: also the repeated-word
// and article-free forms), then every other language (exact + filler only).
// Words: TurnVocab.kt (generated from vcmd-i18n.js). Parity fixture: parity/yesno.json.
// Not ported: intent.js fix() — it only rewrites mis-heard "carts" phrases, never a yes / no.

object YesNoAny {
    private class Compiled(val exact: Map<String, String>, val loose: Map<String, String>, val lead: Regex?, val tail: Regex?)

    private val byCode: Map<String, TurnVocab.Lang> by lazy { TurnVocab.LANGS.associateBy { it.code } }
    private val cache = HashMap<String, Compiled>()

    private fun table(s: String): Map<String, String> {
        if (s.isEmpty()) return emptyMap()
        val m = LinkedHashMap<String, String>()
        for (e in s.split('|')) { val i = e.lastIndexOf('='); if (i > 0) m[e.substring(0, i)] = if (e.substring(i + 1) == "y") "yes" else "no" }
        return m
    }

    @Synchronized private fun compile(code: String): Compiled? {
        cache[code]?.let { return it }
        val l = byCode[code] ?: return null
        val fill = if (l.fill.isEmpty()) emptyList() else l.fill.split('|').filter { it.isNotEmpty() }
        val sp = if (l.tight) " ?" else " "
        val alt = fill.joinToString("|") { Regex.escape(it) }
        val c = Compiled(
            table(l.exact), table(l.loose),
            if (fill.isEmpty()) null else Regex("^(?:(?:$alt)$sp)+"),
            if (fill.isEmpty()) null else Regex("(?:$sp(?:$alt))+$"),
        )
        cache[code] = c
        return c
    }

    /** vcmd.js strip: the polite filler around the words, taken off (the words themselves if nothing is left). */
    private fun strip(t: String, c: Compiled): String {
        if (c.lead == null || c.tail == null) return t
        var u = t
        var prev: String
        do { prev = u; u = u.replace(c.lead, "").replace(c.tail, "").trim() } while (u.isNotEmpty() && u != prev)
        return u.ifEmpty { t }
    }

    /** vcmd.js loose: articles / possessives dropped (null when none were there). */
    private fun loose(t: String): String? {
        val a = t.split(' ')
        val b = a.filter { it !in TurnVocab.ART }
        return if (b.isNotEmpty() && b.size < a.size) b.joinToString(" ") else null
    }

    private fun dedupeRepeats(x: String): String { val w = x.split(' '); return w.filterIndexed { i, s -> i == 0 || s != w[i - 1] }.joinToString(" ") }

    /** vcmd.js yesNo: the yes / no reading of the whole sentence in the screen language + English, or null. */
    fun yesNo(text: String?, lang: String = "en"): String? {
        val t0 = EchoGuard.intentNorm(text)
        if (t0.isEmpty() || t0.length > 90) return null
        val codes = if (lang == "en") listOf("en") else listOf(lang, "en")
        for (code in codes) {
            val c = compile(code) ?: continue
            val u0 = listOf(t0, strip(t0, c)).filter { it.isNotEmpty() }.distinct()
            val u = u0.map { dedupeRepeats(it) } + u0
            for (x in u) {
                c.exact[x]?.let { return it }
                val lz = if (x.indexOf(' ') > 0) loose(x) else null
                if (lz != null) c.loose[lz]?.let { return it }
            }
        }
        return null
    }

    // common-word list may hold these, but alone they are a yes (vcmd.js NOT_ITEM_YES)
    private val NOT_ITEM_YES = setOf("ja", "oui", "si", "da", "sim", "tak", "ok", "oke", "jo", "ano")

    /** "yes" | "no" | null — a bare yes / no in any app language (whole utterance only). */
    fun answer(text: String?, lang: String = "en"): String? {
        val t0 = EchoGuard.intentNorm(text)
        if (t0.isEmpty() || t0.length > 40) return null
        yesNo(text, lang)?.let { return it }
        // another language's yes that is an item / brand word here ("tee" = Finnish "do it", a golf tee) stays a request
        if (t0.indexOf(' ') < 0 && (Hearing.isItem(t0) || (Hearing.isKnown(t0) && !Regex("^\\d").containsMatchIn(t0) && Regex("^[a-z]+$").matches(t0) && t0 !in NOT_ITEM_YES))) return null
        for (l in TurnVocab.LANGS) {
            val c = compile(l.code) ?: continue
            for (x in listOf(t0, strip(t0, c))) { if (x.isNotEmpty()) c.exact[x]?.let { return it } }
        }
        return null
    }
}
