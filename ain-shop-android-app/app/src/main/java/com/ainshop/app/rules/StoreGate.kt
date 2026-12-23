package com.ainshop.app.rules

import java.util.Locale

// AIN Shop — the ONE store gate + the buy read-back (ports of the
// iPhone/web rules in ain-shop-claude-fix1/storegate.js and buywalk.js).
//
// Nati's rule (Dec 20, 2026): "She must never open a store until he says
// buy." Build 130: "buy number 2" no longer opens the store — she reads
// back the item, size/option, the total (honest: "about … not confirmed
// yet" unless the store checked it), the seller/store and returns
// ("Returns not shown" — never invented), then "Is this right?". Only a
// CLEAR yes opens the store. No / "that's wrong" = back to the results.
// Any other words drop the question and go on as a new request.
// Parity fixtures: parity/storegate.json.

data class BuyItem(
    val title: String,
    val store: String,
    val price: Double?,
    val currency: String = "USD",
    val seller: String? = null,
    val option: String? = null,
    val returns: String? = null,
    val priceConfirmed: Boolean = false,
    val priceSource: String? = null,
    /** The server's short name, when it sent one. */
    val shortName: String? = null,
)

data class PendingBuy(val n: Int, val item: BuyItem, val at: Long = System.currentTimeMillis())

object StoreGate {
    const val TTL_MS = 5 * 60 * 1000L

    fun norm(s: String?): String =
        (s ?: "").lowercase().replace(Regex("[’‘]"), "'").replace(Regex("[^a-z0-9\\s'-]"), " ").replace(Regex("\\s+"), " ").trim()

    private val YES_HEAD = Regex("^(yes|yeah|yep|yup|yes sir|sure|ok|okay|alright|all right|correct|right|absolutely|definitely|of course|go ahead|go for it|please do|do it|let's do it|lets do it|sounds good)\\b")
    private val YES_FILL = setOf(
        "yes", "yeah", "yep", "yup", "sure", "ok", "okay", "alright", "all", "right", "correct", "absolutely", "definitely",
        "of", "course", "please", "go", "ahead", "do", "it", "that", "that's", "thats", "this", "one", "the", "a",
        "let's", "lets", "sounds", "good", "great", "fine", "perfect", "thanks", "thank", "you", "now", "sir",
        "open", "buy", "order", "reorder", "checkout", "check", "out", "take", "me", "there", "store", "page", "to",
        "from", "at", "on", "and", "again", "i", "want", "would", "like", "i'd", "id", "love", "sounds_good",
        "please_do", "its", "it's", "is", "my", "for", "with", "them", "those", "these", "oh", "um", "uh", "well", "number",
    )
    private val NO_RE = Regex("^(no|nope|nah|not now|no thanks|no thank you|don't|dont|do not|cancel|never mind|nevermind|stop|wait)\\b")

    /** "yes" | "no" | null (null = not an answer: a new request). */
    fun strictYes(text: String, extraWords: List<String> = emptyList()): String? {
        val t = norm(text)
        if (t.isEmpty()) return null
        if (NO_RE.containsMatchIn(t)) return "no"
        if (!YES_HEAD.containsMatchIn(t)) return null
        val extra = HashSet<String>()
        extraWords.forEach { w -> norm(w).split(" ").forEach { if (it.isNotEmpty()) extra.add(it) } }
        for (w in t.split(" ")) {
            if (w in YES_FILL || w in extra) continue
            if (w.matches(Regex("^\\d+$"))) continue
            return null
        }
        return "yes"
    }

    // ---- buy read-back (buywalk.js build 130) ----
    private val NUMW = mapOf(
        "one" to 1, "two" to 2, "three" to 3, "four" to 4, "five" to 5, "six" to 6, "seven" to 7, "eight" to 8, "nine" to 9, "ten" to 10,
        "first" to 1, "second" to 2, "third" to 3, "fourth" to 4, "fifth" to 5, "sixth" to 6, "seventh" to 7, "eighth" to 8, "ninth" to 9, "tenth" to 10,
        "1st" to 1, "2nd" to 2, "3rd" to 3, "4th" to 4, "5th" to 5,
    )
    private val BUY_ONE_RE = Regex("^(?:(?:ok(?:ay)?|yes|please)\\s+)?(?:i(?:'ll| will)? take|i want to buy|i'd like to buy|let's buy|buy|purchase|order|get me)\\s+(?:the\\s+)?(?:(?:number|item|no)\\s+)?([a-z0-9]+)(?:\\s+one)?(?:\\s+please)?$")
    private val BUY_NO_RE = Regex("^(?:no|nope|nah|wrong|that's wrong|thats wrong|that is wrong|not right|that's not right|thats not right|not that one|wrong one|cancel|never mind|nevermind|don't|dont|do not|stop|wait)\\b")

    /** "buy number 2" → 2; "buy it" → current (1-based); null when not a buy command. */
    fun buyTarget(text: String, resultCount: Int, currentIndex: Int): Int? {
        val m = BUY_ONE_RE.find(norm(text)) ?: return null
        val w = m.groupValues[1]
        if (w == "it" || w == "this" || w == "that") {
            if (resultCount <= 0) return null
            val ci = if (currentIndex in 0 until resultCount) currentIndex else 0
            return ci + 1
        }
        val n = w.toIntOrNull() ?: NUMW[w]
        return n?.takeIf { it > 0 }
    }

    /** Same as buywalk.js money(): always "$" + two decimals. */
    fun money(p: Double): String = "$" + String.format(Locale.US, "%.2f", p)

    fun priceConfirmed(p: BuyItem): Boolean {
        if (p.priceConfirmed) return true
        val src = p.priceSource.orEmpty()
        return src.isNotEmpty() && Regex("store page|checked|confirmed", RegexOption.IGNORE_CASE).containsMatchIn(src) &&
            !Regex("search listing|not checked|estimate", RegexOption.IGNORE_CASE).containsMatchIn(src)
    }

    /** buywalk.js fallback: short name (or title), trimmed, max 60 chars.
     *  (The iPhone page can shorten further with textkit.js when loaded.) */
    fun shortName(p: BuyItem): String = (p.shortName?.takeIf { it.isNotBlank() } ?: p.title).trim().take(60).ifEmpty { "item" }

    /** The read-back line: item, option, total (honest), store, returns, "Is this right?". */
    fun buyFactsLine(p: BuyItem, n: Int): String {
        val parts = ArrayList<String>()
        val title = shortName(p)
        parts.add("Before I open the store: number $n, $title.")
        val opt = p.option?.trim().orEmpty()
        if (opt.isNotEmpty() && !norm(title).contains(norm(opt))) parts.add("Size or option: $opt.")
        else if (opt.isEmpty()) {
            val sm = Regex("\\bsize\\s+([a-z0-9][a-z0-9./-]*)", RegexOption.IGNORE_CASE).find(p.title)
            if (sm != null && !norm(title).contains(norm(sm.groupValues[1]))) parts.add("Size ${sm.groupValues[1]}, as the listing says.")
        }
        val pr = p.price?.takeIf { it.isFinite() && it > 0 }
        when {
            pr == null -> parts.add("The price is not shown, so the store will show the total.")
            priceConfirmed(p) -> parts.add("Total ${money(pr)}, confirmed by the store. Tax or delivery, if any, show at the store.")
            else -> parts.add("Total about ${money(pr)} — not confirmed yet; the store shows the final total.")
        }
        val store = p.store.trim().ifEmpty { "the store" }
        val seller = p.seller?.trim().orEmpty()
        parts.add(if (seller.isNotEmpty() && norm(seller) != norm(store)) "Sold by $seller on $store." else "From $store.")
        val r = p.returns?.replace(Regex("\\s+"), " ")?.trim().orEmpty()
        parts.add(if (r.isNotEmpty()) "Returns: " + r.replace(Regex("[.\\s]+$"), "") + "." else "Returns not shown.")
        parts.add("Is this right?")
        return parts.joinToString(" ")
    }

    /** "opened" (clear yes) | "declined" | null (a new request — forget the question). */
    fun answerBuy(text: String, pending: PendingBuy?, now: Long = System.currentTimeMillis()): String? {
        if (pending == null) return null
        if (now - pending.at > TTL_MS) return null
        val t = norm(text)
        if (BUY_NO_RE.containsMatchIn(t)) return "declined"
        val extra = listOf(pending.item.store) + pending.item.title.split(Regex("\\s+"))
        return if (strictYes(t, extra) == "yes") "opened" else null
    }

    const val DECLINED_LINE = "Okay, I won't open it. Back to the results — say a number to hear one again, or say next for more."
}
