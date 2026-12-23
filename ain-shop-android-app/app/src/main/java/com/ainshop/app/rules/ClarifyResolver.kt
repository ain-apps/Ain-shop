package com.ainshop.app.rules

// AIN Shop — the open "which kind?" question (port of the iPhone/web
// rule in ain-shop-claude-fix1/turntalk.js resolveClarifyAnswer, Dec 22, 2026).
//
// Nati's build-130 test: "a man's tie" -> "what kind of tie?" -> "what are
// the options?" -> she brought a $500 suit. The GENERAL rule, every item:
//   • ONE pending question; a meta answer ("what are the options?", "I don't
//     know", "show me", "what do you have?") never clears it, never becomes a
//     fresh search and never starts the app tour.
//   • A repeat cue repeats the options once; a broad cue (or a second repeat
//     request) searches the broad item as asked.
//   • Cancel and a clearly new item still work while a question is open.
//
// Parity: app/src/test/resources/parity/clarify.json is generated from the
// real JavaScript by ain-shop-shared/tools/make-parity-fixtures.mjs, and
// ClarifyResolverParityTest checks every case gives the same answer here.

data class PendingClarify(
    val item: String,
    val options: List<String>,
    val question: String = "",
    val queries: List<String>? = null,
    val repeats: Int = 0,
    val at: Long = System.currentTimeMillis(),
    /** Phase 2: his own words, so a picked type keeps his brand / size / men's-women's (WholeItem.keepParts). */
    val said: String? = null,
)

data class ClarifyResult(
    val resolved: String? = null,
    val cancel: Boolean = false,
    val reask: Boolean = false,
    /** "repeat" | "broad" | null */
    val meta: String? = null,
    val say: String? = null,
)

object ClarifyResolver {
    const val TTL_MS = 5 * 60 * 1000L

    private val META_REPEAT_CUES = setOf(
        "options", "option", "choices", "choice", "kinds", "kind", "types", "type", "sorts", "sort",
        "varieties", "variety", "styles", "difference", "differences", "repeat", "again", "pardon",
        "sorry", "huh", "were", "was",
    )
    private val META_BROAD_CUES = setOf(
        "know", "sure", "idea", "show", "have", "got", "sell", "carry", "recommend", "suggest", "choose",
        "pick", "decide", "surprise", "anything", "everything", "whatever", "best", "popular", "much",
        "cost", "costs", "price", "prices", "cheapest",
    )
    val META_FILLER: Set<String> = (
        "what which whats are is the there do does did you your yours i me my s t don dont not no can could would will please of it them those " +
            "these that a an to for say tell list read give available um uh hmm well oh ok okay so just really hey let hear see us some one ones about how many " +
            "offer here they we in on with mean between"
        ).split(" ").filter { it.isNotEmpty() }.toSet()

    private val CANCEL_RE = Regex("^(never mind|nevermind|forget it|forget about it|forget that|cancel|cancel that|cancel it|stop|no thanks|no thank you|none|nothing|neither|skip it)\\s*$")
    private val ANY_RE = Regex("^(any|all|any kind|any of them|all of them|doesn'?\\s?t matter|don'?\\s?t care|it doesn'?\\s?t matter|either|either one|both)\\b")
    private val ORD_RE = Regex("^(?:the\\s+)?(first|second|third|fourth|1st|2nd|3rd|4th|number\\s*(\\d+)|(\\d+))\\b")
    private val ORD_WORDS = mapOf("first" to 0, "second" to 1, "third" to 2, "fourth" to 3, "1st" to 0, "2nd" to 1, "3rd" to 2, "4th" to 3)

    /** JS: lower, keep letters/digits/space/slash, collapse. */
    fun norm(s: String?): String =
        (s ?: "").lowercase().replace(Regex("[^\\p{L}\\p{N}\\s/]"), " ").replace(Regex("\\s+"), " ").trim()

    private fun words(s: String): List<String> = s.split(" ").filter { it.isNotEmpty() }

    /** A held question nobody answered for 5 minutes is stale. */
    fun isStale(c: PendingClarify?, now: Long = System.currentTimeMillis()): Boolean =
        c == null || now - c.at > TTL_MS

    /** Build the held question from a server clarify; null when unusable. */
    fun from(item: String?, options: List<String>?, question: String?, queries: List<String>? = null, said: String? = null): PendingClarify? {
        val it0 = item?.trim().orEmpty()
        val opts = (options ?: emptyList()).map { it.trim() }.filter { it.isNotEmpty() }
        if (it0.isEmpty() || opts.size < 2) return null
        val qs = queries?.map { it.trim() }?.filter { it.isNotEmpty() }?.takeIf { it.size > 1 }
        return PendingClarify(it0, opts, question ?: "", qs, said = said?.trim()?.take(200)?.takeIf { it.isNotEmpty() })
    }

    fun resolveText(item: String, chosen: String?, queries: List<String>?, said: String? = null): String {
        if (queries != null && queries.size > 1) {
            var replaced = false
            val list = queries.map { q ->
                if (!replaced && norm(q) == norm(item)) { replaced = true; chosen ?: q } else q
            }.toMutableList()
            if (!replaced && chosen != null) {
                val iw = words(norm(item))
                for (i in list.indices) {
                    val qw = norm(list[i])
                    if (iw.isNotEmpty() && iw.all { qw.contains(it) }) { list[i] = chosen; replaced = true; break }
                }
            }
            return list.joinToString(", ")
        }
        // Phase 2 (Nati's shoes): a picked type keeps the brand, size and men's/women's he said
        if (chosen != null && !said.isNullOrBlank()) return WholeItem.keepParts(said, chosen)
        return chosen ?: item
    }

    fun clarifyWords(item: String, options: List<String>): List<String> {
        val out = words(norm(item)).toMutableList()
        options.forEach { o -> norm(o).split(" ").forEach { w -> if (w !in out) out.add(w) } }
        return out
    }

    private fun meta(t: String, item: String, options: List<String>): String {
        val tw = words(t)
        if (tw.isEmpty()) return ""
        val own = HashSet<String>()
        clarifyWords(item, options).forEach { w -> own.add(w); own.add(w.replace(Regex("s$"), "")); own.add(w + "s") }
        var repeat = false
        var broad = false
        for (w in tw) {
            if (w in META_REPEAT_CUES) { repeat = true; continue }
            if (w in META_BROAD_CUES) { broad = true; continue }
            if (w in META_FILLER || w in own) continue
            return ""
        }
        if (!repeat && !broad && tw.none { it in META_FILLER }) return ""
        if (repeat) return "repeat"
        if (broad) return "broad"
        return if (tw.size <= 3) "repeat" else ""
    }

    /** The spoken repeat: the options again, nothing else (never the tour). */
    fun optionsLine(options: List<String>, question: String = ""): String {
        val opts = options.map { it.trim() }.filter { it.isNotEmpty() }
        if (opts.size < 2) return question
        val list = opts.dropLast(1).joinToString(", ") + ", or " + opts.last()
        return "The options are $list. Which one would you like? Or say any."
    }

    /** The question as first asked (server sends `say`; this is the fallback). */
    fun questionLine(item: String, options: List<String>): String {
        val opts = options.map { it.trim() }.filter { it.isNotEmpty() }
        if (opts.size < 2) return "What kind of $item?"
        return "What kind of $item — " + opts.dropLast(1).joinToString(", ") + ", or " + opts.last() + "?"
    }

    fun resolve(text: String, c: PendingClarify?): ClarifyResult {
        if (c == null || c.options.isEmpty()) return ClarifyResult()
        val t = norm(text)
        if (CANCEL_RE.containsMatchIn(t)) return ClarifyResult(cancel = true)
        val item = c.item.trim()
        val options = c.options.map { it.trim() }.filter { it.isNotEmpty() }
        if (item.isEmpty() || options.isEmpty()) return ClarifyResult()
        if (ANY_RE.containsMatchIn(t)) return ClarifyResult(resolved = resolveText(item, null, c.queries, c.said))
        var idx = -1
        ORD_RE.find(t)?.let { m ->
            val g1 = m.groupValues[1]
            val g2 = m.groupValues[2]
            val g3 = m.groupValues[3]
            idx = when {
                ORD_WORDS[g1] != null -> ORD_WORDS.getValue(g1)
                g2.isNotEmpty() -> g2.toInt() - 1
                g3.isNotEmpty() -> g3.toInt() - 1
                else -> -1
            }
        }
        if (idx < 0 || idx >= options.size) {
            val itemWords = words(norm(item))
            var best = -1
            var bestCount = 0
            for (i in options.indices) {
                val o = norm(options[i])
                if (t == o || t.contains(o)) { best = i; bestCount = 99; break }
                val distinct = o.split(" ").filter { it !in itemWords }
                if (distinct.isEmpty()) continue
                val count = distinct.count { t.contains(it) }
                val qualifies = count == distinct.size || count >= 2 || distinct.size == 1 || t.contains(distinct[0])
                if (count > 0 && qualifies && count > bestCount) { best = i; bestCount = count }
            }
            idx = best
        }
        if (idx >= 0 && idx < options.size) return ClarifyResult(resolved = resolveText(item, options[idx], c.queries, c.said))
        val m = meta(t, item, options)
        if (m == "repeat" && c.repeats < 1) return ClarifyResult(meta = "repeat", say = optionsLine(options, c.question))
        if (m.isNotEmpty()) return ClarifyResult(resolved = resolveText(item, null, c.queries, c.said), meta = "broad")
        val aw = words(t)
        if ("one" in aw || "ones" in aw) {
            val ownW = clarifyWords(item, options).toSet()
            val mods = aw.filter { it !in META_FILLER && it !in ownW && it != "one" && it != "ones" }
            if (mods.size in 1..3) return ClarifyResult(resolved = resolveText(item, mods.joinToString(" ") + " " + item, c.queries, c.said))
        }
        if (aw.size in 1..3) {
            val qw = clarifyWords(item, options).toSet()
            if (aw.any { it.length > 2 && it in qw }) return ClarifyResult(reask = true)
        }
        return ClarifyResult()
    }
}
