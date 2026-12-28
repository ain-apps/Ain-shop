package com.ainshop.app.rules

// AIN Shop — test 138, Rule 2 (one request, one understood intent): a line-for-line
// port of the web requestintent.js (checked by parity/requestintent.json, made by
// running THAT file: ain-shop-shared/tools/make-parity-fixtures.mjs).
// - ageOf / audienceOf: who the request is for — spelled and numeric ages
//   ("five-year-old", "5 year old", "4yo", "18 months", "5T"), family words
//   (son, daughter, grandson), kids / toddler / baby words, men / women words.
//   13+ is a teen or adult, never a child; an age wins over a family word.
// - symbolAsked / stripSymbolWords: a kosher-symbol request is a REPORT, never a
//   filter — the symbol words leave the search words (Nati decision 3, Dec 27).
// General rules only, never one item or brand. No network, no state.
object RequestIntent {
    private val NUM = mapOf("one" to 1, "two" to 2, "three" to 3, "four" to 4, "five" to 5, "six" to 6, "seven" to 7, "eight" to 8, "nine" to 9, "ten" to 10,
        "eleven" to 11, "twelve" to 12, "thirteen" to 13, "fourteen" to 14, "fifteen" to 15, "sixteen" to 16, "seventeen" to 17, "eighteen" to 18, "nineteen" to 19, "twenty" to 20)
    private val NUM_RX = "(\\d{1,2}|" + NUM.keys.joinToString("|") + ")"
    private fun num(w: String?): Int? { val x = (w ?: "").lowercase(); return if (Regex("^\\d+$").matches(x)) x.toInt() else NUM[x] }
    private fun norm(t: String?): String = " " + (t ?: "").lowercase().replace(Regex("[’`]"), "'").replace(Regex("[^a-z0-9'\\s-]"), " ").replace(Regex("\\s+"), " ").trim() + " "

    private val YEARS_RX = Regex("(?:^|[\\s-])$NUM_RX[\\s-]*(?:years?|yrs?|y)[\\s-]*(?:old|o)(?=[\\s-]|$)|(?:^|\\s)$NUM_RX\\s*yo(?=\\s|$)|(?:^|\\s)(?:age|ages|aged)\\s+$NUM_RX(?=[\\s-]|$)", RegexOption.IGNORE_CASE)
    private val MONTHS_RX = Regex("(?:^|[\\s-])$NUM_RX[\\s-]*(?:months?|mos?)(?:[\\s-]*old)?(?=[\\s-]|$)", RegexOption.IGNORE_CASE)
    private val TSIZE_RX = Regex("(?:^|\\s)([1-6])t(?=\\s|$)", RegexOption.IGNORE_CASE)
    private val FAMILY_CHILD_RX = Regex("\\s(son|sons|daughter|daughters|grandson|grandsons|granddaughter|granddaughters|grandkids?|grandchild|grandchildren|stepson|stepdaughter|godson|goddaughter)\\s")
    private val CHILD_RX = Regex("\\s(kids?|kid's|kiddos?|children|children's|child|child's|toddlers?|baby|babies|baby's|infants?|newborns?|preschool(?:er)?s?|little (?:boys?|girls?|ones?)|big (?:boys?|girls?)|boys?|boy's|girls?|girl's|youth|junior|juniors)\\s")
    private val TEEN_RX = Regex("\\s(teens?|teenagers?|tweens?|teen's)\\s")
    private val MEN_RX = Regex("\\s(men|mens|men's|man's|male|gentlemen|gents?|husband|dad|father|grandfather|grandpa|boyfriend|him)\\s")
    private val WOMEN_RX = Regex("\\s(women|womens|women's|woman's|ladies|lady's|female|wife|mom|mother|grandmother|grandma|girlfriend|her)\\s")
    private val GIRL_RX = Regex("\\s(daughters?|granddaughters?|stepdaughter|goddaughter|girls?|girl's|little girls?|big girls?)\\s")
    private val BOY_RX = Regex("\\s(sons?|grandsons?|stepson|godson|boys?|boy's|little boys?|big boys?)\\s")

    fun ageOf(text: String?): Int? {
        val t = norm(text)
        var age: Int? = null
        YEARS_RX.find(t)?.let { m -> age = num(m.groupValues[1].ifEmpty { m.groupValues[2].ifEmpty { m.groupValues[3] } }) }
        if (age == null) MONTHS_RX.find(t)?.let { m -> num(m.groupValues[1])?.let { months -> age = if (months >= 12) months / 12 else 0 } }
        if (age == null) TSIZE_RX.find(t)?.let { m -> age = m.groupValues[1].toInt() }
        return age
    }

    data class Audience(val child: Boolean, val teen: Boolean, val men: Boolean, val women: Boolean, val girl: Boolean, val boy: Boolean, val age: Int?)

    fun audienceOf(text: String?): Audience {
        val t = norm(text)
        val age = ageOf(text)
        var child = false; var teen = false
        if (age != null) {
            if (age <= 12) child = true else if (age <= 17) teen = true
        } else {
            if (CHILD_RX.containsMatchIn(t) || FAMILY_CHILD_RX.containsMatchIn(t)) child = true
            if (TEEN_RX.containsMatchIn(t)) { teen = true; child = false }
        }
        var men = false; var women = false
        if (!child && !teen) { men = MEN_RX.containsMatchIn(t); women = WOMEN_RX.containsMatchIn(t) }
        return Audience(child, teen, men, women, GIRL_RX.containsMatchIn(t), BOY_RX.containsMatchIn(t), age)
    }

    // ---- symbol report (kosher certification marks) ----
    private const val MARKS = "(?:ou(?:-[dpm])?|ok|star[-\\s]?k|triangle\\s+k|kof[-\\s]?k|crc|badatz|chof[-\\s]?k|hechsh?er|heksher)"
    private val SYMBOL_ASK_RX = Regex("\\b(?:kosher|hechsh?er|heksher)\\b|\\b$MARKS\\s+(?:symbol|certified|certification|mark|label|sign|hechsh?er)\\b|\\b(?:symbol|certification|certified)\\b", RegexOption.IGNORE_CASE)
    // = web MARK_ONLY_RX / MARK_STRIP_RX: a mark said on its own ("Star-K gum", "crackers with OU"); never the everyday word "ok"
    private val MARK_ONLY_RX = Regex("\\b(?:star[-\\s]?k|kof[-\\s]?k|chof[-\\s]?k|ou-[dpm]|triangle\\s+k|badatz)\\b|\\b(?:with|has|have|having|showing|shows)\\s+(?:an?\\s+|the\\s+)?(?:ou(?:-[dpm])?|crc|star[-\\s]?k|kof[-\\s]?k|chof[-\\s]?k|triangle\\s+k|badatz)\\b", RegexOption.IGNORE_CASE)
    private val MARK_STRIP_RX = Regex("\\s(?:(?:that\\s+)?(?:with|has|have|having|showing|shows)\\s+(?:an?\\s+|the\\s+)?)?(?:ou-[dpm]|star[-\\s]?k|kof[-\\s]?k|chof[-\\s]?k|triangle\\s+k|badatz)(?=\\s)|\\s(?:that\\s+)?(?:with|has|have|having|showing|shows)\\s+(?:an?\\s+|the\\s+)?(?:ou|crc)(?=\\s)", RegexOption.IGNORE_CASE)
    // test 139 (R3, = web): "kosher" as part of the product's own name ("kosher salt", "kosher dill pickles",
    // "kosher-style hot dogs") is masked as "koshername" — a name word, never a symbol request
    private val KOSHER_NAME_HEADS = Regex("^(?:salt|salts|dill|dills)$")
    private val NAME_GAP_STOP = Regex("^(?:and|or|with|for|in|on|the|a|an|that|which|not|no|free|is|are|certified|only|symbol|symbols)$")
    private fun nameKosherAt(after: String): Boolean {
        if (Regex("^[-\\s]+style\\b", RegexOption.IGNORE_CASE).containsMatchIn(after)) return true
        val ws = after.lowercase().replace(Regex("[^a-z\\s]"), " ").trim().split(Regex("\\s+")).filter { it.isNotEmpty() }.take(2)
        if (ws.isNotEmpty() && KOSHER_NAME_HEADS.matches(ws[0])) return true
        if (ws.size >= 2 && KOSHER_NAME_HEADS.matches(ws[1]) && !NAME_GAP_STOP.matches(ws[0])) return true
        return false
    }
    private fun maskNameKosher(text: String?): String {
        val s = text ?: ""
        return Regex("\\bkosher\\b", RegexOption.IGNORE_CASE).replace(s) { m -> if (nameKosherAt(s.substring(m.range.last + 1))) "koshername" else m.value }
    }
    private fun unmaskNameKosher(text: String): String = text.replace("koshername", "kosher")
    fun kosherIsName(text: String?): Boolean = maskNameKosher(text).contains("koshername")
    /** test 139 (R3, = web symbolWanted): the words decide first; the model's flag counts unless the only "kosher" is a name. */
    fun symbolWanted(text: String?, flag: Boolean?): Boolean = symbolAsked(text) || (flag == true && !kosherIsName(text))
    fun symbolAsked(text: String?): Boolean {
        val t = maskNameKosher(text)
        if (t.isBlank()) return false
        if (MARK_ONLY_RX.containsMatchIn(t)) return true
        if (!SYMBOL_ASK_RX.containsMatchIn(t)) return false
        if (!Regex("\\b(?:kosher|hechsh?er|heksher)\\b", RegexOption.IGNORE_CASE).containsMatchIn(t) && !Regex("\\b$MARKS\\b", RegexOption.IGNORE_CASE).containsMatchIn(t) && !Regex("\\bcertif(?:ied|ication)\\b", RegexOption.IGNORE_CASE).containsMatchIn(t)) {
            return Regex("\\b(?:with|has|have|having|showing|shows|show)\\s+(?:a|an|the|any)?\\s*symbol\\b|\\bsymbol\\s+on\\s+(?:it|them|the)\\b", RegexOption.IGNORE_CASE).containsMatchIn(t) &&
                !Regex("\\b(?:necklace|pendant|tattoo|sticker|charm|ring|decal|print|shirt)\\b", RegexOption.IGNORE_CASE).containsMatchIn(t)
        }
        return true
    }
    fun stripSymbolWords(text: String?): String {
        var s = " " + maskNameKosher(text) + " "
        val rx = listOf(
            Regex("\\s(?:that\\s+(?:has|have|shows?)|with|having|showing|which\\s+(?:has|have))\\s+(?:a|an|the|any|some)?\\s*(?:kosher\\s+)?(?:$MARKS\\s+)?(?:kosher\\s+)?(?:symbol|symbols|certification|mark|label|sign|hechsh?er|heksher)s?(?:\\s+on\\s+(?:it|them))?(?=\\s)", RegexOption.IGNORE_CASE),
            Regex("\\s(?:that\\s+is|that\\s+are|which\\s+is|which\\s+are|is|are)?\\s*(?:certified\\s+kosher|kosher\\s+certified)(?=\\s)", RegexOption.IGNORE_CASE),
            Regex("\\s(?:kosher\\s+)?$MARKS\\s+(?:symbol|symbols|certified|certification|mark|label|sign)(?=\\s)", RegexOption.IGNORE_CASE),
            Regex("\\s(?:kosher\\s+)?(?:symbol|symbols|certification)(?=\\s)", RegexOption.IGNORE_CASE),
            Regex("\\s(?:that\\s+is|that\\s+are|which\\s+is|which\\s+are)\\s+kosher(?=\\s)", RegexOption.IGNORE_CASE),
            Regex("\\s(?:kosher|hechsh?er|heksher)(?=\\s)", RegexOption.IGNORE_CASE),
            MARK_STRIP_RX,
        )
        for (r in rx) s = r.replace(s, " ")
        s = unmaskNameKosher(Regex("\\s(?:with|that|which|and)\\s*$", RegexOption.IGNORE_CASE).replace(s, " ").replace(Regex("\\s+"), " ").trim())
        return s.ifEmpty { (text ?: "").trim() }
    }
    /** The symbol line for one listing, from its own text only: "shows OU" / "no symbol listed" — never a verdict. */
    fun symbolLine(p: com.ainshop.app.data.Product): String {
        val syms = com.ainshop.app.features.Kosher.symbolsOf(p)
        if (syms.isEmpty()) return SpokenLines.line("symbol_none")   // test 139 (R7): the one shared table
        return SpokenLines.line("symbol_shows", mapOf("marks" to if (syms.size == 1) syms[0] else syms.dropLast(1).joinToString(", ") + " and " + syms.last()))
    }
    /** test 139 (R2, = web symbolSpoken): one result's symbol as SPOKEN — "the listing shows OU" / "no symbol listed". */
    fun symbolSpoken(symbolLine: String?): String {
        val m = Regex("^shows\\s+(.+)$").find(symbolLine ?: "")
        return if (m != null) SpokenLines.line("symbol_item_shows", mapOf("marks" to m.groupValues[1])) else SpokenLines.line("symbol_none")
    }
}
