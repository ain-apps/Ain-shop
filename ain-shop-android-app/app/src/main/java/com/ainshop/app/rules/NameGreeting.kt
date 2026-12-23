package com.ainshop.app.rules

// AIN Shop — greeting by name, the name saved on this phone only (port of
// name.js, build 130). Known name: "Hi <name>, what are you looking for
// today?". No name: she asks once ("What's your name? You can say skip"),
// at most twice in total over later opens; "skip" is respected forever.
// A shopping request said instead of a name is a search, not a name.
// The name is never sent to the server. Parity fixture: parity/name.json.

data class NameClass(val kind: String, val name: String? = null)

object NameGreeting {
    private val STOP = setOf(
        "skip", "name", "shop", "ain", "hello", "hi", "yes", "no", "please", "thanks", "thank", "you", "me", "my", "the", "a", "an",
        "it", "is", "am", "call", "buy", "search", "find", "want", "need", "like", "would", "looking",
    )
    private val DEFLECT = listOf(
        "^i want\\b", "^i need\\b", "^i would like\\b", "^i m looking for\\b", "^i am looking for\\b", "^looking for\\b", "^find\\b",
        "^search\\b", "^buy\\b", "^get me\\b", "^show me\\b", "אני רוצה", "אני צריך", "אני מחפש", "^מחפש", "^רוצה לקנות", "^חפש",
    ).map { Regex(it) }
    private val SKIP_RE = listOf(
        "^skip", "don'?t want to say", "do not want to say", "rather not say", "prefer not to say", "not saying", "don'?t tell",
        "no name", "no thanks", "דלג", "לא רוצה לומר", "לא רוצה להגיד", "מעדיף לא לומר", "מעדיפה לא לומר", "בלי שם", "לא רוצה להגיד את השם",
    ).map { Regex(it) }
    private val LEAD_EN = Regex("^(my name is|my name's|name is|call me|i'm|i am|it is|it's|this is|just)\\s+", RegexOption.IGNORE_CASE)
    private val LEAD_HE = Regex("^(שמי|שם שלי הוא|שם שלי|קוראים לי|קורא לי|אני)\\s+")

    fun norm(s: String?): String {
        var t = (s ?: "").lowercase()
        t = java.text.Normalizer.normalize(t, java.text.Normalizer.Form.NFKD).replace(Regex("[\\u0300-\\u036f]"), "")
        return t.replace(Regex("[^a-z0-9\\u05d0-\\u05ea\\u0600-\\u06ff\\u00c0-\\u024f\\s']"), " ").replace(Regex("\\s+"), " ").trim()
    }

    fun cleanName(raw: String?): String? {
        if (raw == null) return null
        var w = raw.trim().split(Regex("\\s+")).firstOrNull().orEmpty()
        w = w.replace(Regex("^[^A-Za-z\\u05d0-\\u05ea\\u0600-\\u06ff\\u00c0-\\u024f]+|[^A-Za-z\\u05d0-\\u05ea\\u0600-\\u06ff\\u00c0-\\u024f]+$"), "")
        if (w.length < 2 || w.length > 30) return null
        if (!Regex("^\\p{L}[\\p{L}'\\-]*$").matches(w)) return null
        if (w.any { it.isDigit() }) return null
        if (w.lowercase() in STOP) return null
        return w
    }

    fun isDeflect(text: String?): Boolean { val t = norm(text); return DEFLECT.any { it.containsMatchIn(t) } }
    fun isSkip(text: String?): Boolean { val t = norm(text); return SKIP_RE.any { it.containsMatchIn(t) } }

    fun parseName(text: String?): String? {
        if (text.isNullOrEmpty()) return null
        if (isDeflect(text)) return null
        var s = text.trim()
        s = s.replace(LEAD_EN, "")
        s = s.replace(LEAD_HE, "")
        return cleanName(s)
    }

    /** kind: set | skip | clear | change | ask | none */
    fun classify(text: String?, expecting: Boolean): NameClass {
        val raw = text ?: ""
        val t = norm(raw)
        if (t.isEmpty()) return NameClass("none")
        if (Regex("forget my name|remove my name|delete my name|erase my name|forget the name|שכח את השם שלי|מחק את השם שלי|תשכח את השם").containsMatchIn(t)) return NameClass("clear")
        if (Regex("what'?s my name|what is my name|do you know my name|מה השם שלי|מה שמי").containsMatchIn(t)) return NameClass("ask")
        val ch = Regex("change my name to (.+)|change the name to (.+)|שנה את השם שלי ל(.+)", RegexOption.IGNORE_CASE).find(raw)
        if (ch != null) {
            val n1 = parseName((ch.groupValues.drop(1).firstOrNull { it.isNotEmpty() } ?: "").trim())
            return if (n1 != null) NameClass("set", n1) else NameClass("change")
        }
        if (Regex("change my name|change the name|שנה את השם שלי|לשנות את השם").containsMatchIn(t)) return NameClass("change")
        if (isSkip(t)) return NameClass("skip")
        if (Regex("^(my name is|my name s|name is|call me|i m |i am |it is |it s |this is|שמי|קוראים לי|קורא לי)").containsMatchIn(t)) {
            val n2 = parseName(raw)
            return if (n2 != null) NameClass("set", n2) else NameClass("none")
        }
        if (expecting) {
            if (isDeflect(raw)) return NameClass("none")
            val stripped = raw.trim().replace(LEAD_EN, "").replace(LEAD_HE, "")
            if (stripped.split(Regex("\\s+")).filter { it.isNotEmpty() }.size > 1) return NameClass("none")
            val n3 = parseName(raw)
            return if (n3 != null) NameClass("set", n3) else NameClass("none")
        }
        return NameClass("none")
    }

    private fun he(lang: String) = lang.lowercase().startsWith("he")

    fun greetLine(lang: String, name: String?): String {
        val nm = name?.takeIf { it.isNotBlank() }
        if (he(lang)) return if (nm != null) "שלום $nm, מה אתם מחפשים היום?" else "שלום, ברוכים הבאים ל־AIN Shop. מה תרצו לקנות היום?"
        return if (nm != null) "Hi $nm, what are you looking for today?" else "Hi, welcome to AIN Shop. What would you like to buy today?"
    }

    fun askLine(lang: String): String =
        if (he(lang)) "ברוכים הבאים ל־AIN Shop. מה שמך? אפשר לומר דלג אם לא רוצים לומר."
        else "Welcome to AIN Shop. What's your name? You can say skip if you'd rather not say."

    fun skipLine(lang: String): String =
        if (he(lang)) "אין בעיה — אגיד שלום בלי שם. מה תרצו לקנות היום?"
        else "No problem — I'll just say hi without a name. What would you like to buy today?"

    fun clearedLine(lang: String): String =
        if (he(lang)) "בסדר, שכחתי את השם. מה תרצו לקנות היום?" else "Done — I forgot your name. What would you like to buy today?"

    fun askAgainLine(lang: String): String = if (he(lang)) "בסדר, מה השם החדש?" else "Sure — what name should I use now?"

    fun whatIsLine(lang: String, name: String?): String {
        if (name.isNullOrBlank()) return if (he(lang)) "עוד לא אמרת לי את השם שלך." else "You haven't told me your name yet."
        return if (he(lang)) "השם שלך הוא $name." else "Your name is $name."
    }

    /** Ask at most twice in total, never after an explicit skip. */
    fun shouldAsk(name: String?, skipped: Boolean, asks: Int): Boolean = name.isNullOrBlank() && !skipped && asks < 2
}
