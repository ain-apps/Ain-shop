package com.ainshop.app.rules

// AIN Shop — two-sentence review summary (port of reviews.js twoSentences,
// build 130). Only real data already in the product data: the rating, the
// count and the buyers' own words, quoted. Never invents a rating; a bad
// value (0 or above 5) is dropped. With no review data: "There are no
// reviews for this one yet." Parity fixture: parity/reviews.json.

data class ReviewText(val text: String, val rating: Double? = null)
data class ReviewData(val rating: Double? = null, val reviews: Int? = null, val texts: List<ReviewText> = emptyList())
data class ReviewSummaryResult(val has: Boolean, val text: String)

object ReviewSummary {
    private fun clip(s: String?, n: Int): String {
        val t = (s ?: "").replace(Regex("\\s+"), " ").trim()
        return if (t.length > n) t.substring(0, n - 1) + "…" else t
    }

    data class Split(val good: List<String>, val bad: List<String>, val mixed: List<String>)

    fun split(list: List<ReviewText>): Split {
        val good = ArrayList<String>()
        val bad = ArrayList<String>()
        val mixed = ArrayList<String>()
        for (r in list) {
            if (r.text.isEmpty()) continue
            val t = clip(r.text, 160)
            when {
                r.rating != null && r.rating >= 4 -> good.add(t)
                r.rating != null && r.rating <= 2 -> bad.add(t)
                else -> mixed.add(t)
            }
        }
        return Split(good, bad, mixed)
    }

    fun firstSentence(s: String?): String {
        var t = (s ?: "").replace(Regex("\\s+"), " ").replace(Regex("[\"“”]"), "").trim()
        Regex("^(.+?[a-z0-9)])[.!?](\\s|$)", RegexOption.IGNORE_CASE).find(t)?.let { t = it.groupValues[1] }
        t = t.replace(Regex("[.!?;:,\\s]+$"), "")
        return if (t.length > 90) t.substring(0, 89).replace(Regex("\\s+\\S*$"), "") + "…" else t
    }

    /** JS number formatting: 4.0 → "4", 4.5 → "4.5". */
    private fun fmt(d: Double): String = if (d == Math.floor(d) && !d.isInfinite()) d.toLong().toString() else d.toString()

    fun twoSentences(d: ReviewData?): ReviewSummaryResult {
        val data = d ?: ReviewData()
        var rating = data.rating?.takeIf { it.isFinite() }
        val count = data.reviews
        if (rating != null && (rating <= 0 || rating > 5)) rating = null
        val parts = split(data.texts)
        val nTexts = parts.good.size + parts.bad.size + parts.mixed.size
        var head = when {
            rating != null -> "Buyers rate it ${fmt(rating)} out of 5" + (if (count != null) " from $count" + (if (count == 1) " review" else " reviews") else "") + "."
            count != null && count > 0 -> "The store shows $count" + (if (count == 1) " review" else " reviews") + ", with no average rating."
            else -> ""
        }
        if (nTexts == 0) {
            if (head.isEmpty()) return ReviewSummaryResult(false, "There are no reviews for this one yet.")
            return ReviewSummaryResult(false, "$head I can't read what the buyers wrote, so that is all I can honestly tell you.")
        }
        if (head.isEmpty()) head = "I read $nTexts written " + (if (nTexts == 1) "review" else "reviews") + " from the store."
        val g = parts.good.firstOrNull()?.let { firstSentence(it) }
        val b = parts.bad.firstOrNull()?.let { firstSentence(it) }
        val m = parts.mixed.firstOrNull()?.let { firstSentence(it) }
        val second = when {
            !g.isNullOrEmpty() && !b.isNullOrEmpty() -> "One buyer liked it: \"$g\", and one complained: \"$b\"."
            !g.isNullOrEmpty() -> "One buyer said: \"$g\"."
            !b.isNullOrEmpty() -> "One buyer complained: \"$b\"."
            else -> "One buyer said: \"$m\"."
        }
        return ReviewSummaryResult(true, "$head $second")
    }
}
