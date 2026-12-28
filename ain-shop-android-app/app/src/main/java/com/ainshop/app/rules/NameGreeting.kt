package com.ainshop.app.rules

// AIN Shop — greeting by name, the name saved on this phone only (port of
// name.js, build 130; test 133). Known name: "Hello, <name>. What are you looking
// for today?". No name: she asks ("What's your name? You can say skip") on
// every open until a name is saved; "skip" is respected forever.
// A shopping request said instead of a name is a search, not a name.
// The name is never sent to the server. Parity fixture: parity/name.json.

data class NameClass(val kind: String, val name: String? = null)

object NameGreeting {
    private val STOP = setOf(
        // test 136 (= name.js): + the common bare acks ("yeah" was taken as the name "Yeah")
        "skip", "name", "shop", "ain", "hello", "hi", "yes", "no", "yeah", "yep", "yup", "ok", "okay", "sure", "right", "correct", "nope", "nah", "hey", "please", "thanks", "thank", "you", "me", "my", "the", "a", "an",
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
        // test 136 (option 7A, = name.js): an explicit lead-in counts any time; "I'm / it's / this is …"
        // count ONLY right after the name question ("it's black" about an item is not a name)
        val everyday = Regex("^(i m |i am |it is |it s |this is)")
        if (Regex("^(my name is|my name s|name is|call me|שמי|קוראים לי|קורא לי)").containsMatchIn(t) || (expecting && everyday.containsMatchIn(t))) {
            val n2 = parseName(raw)
            return if (n2 != null) NameClass("set", n2) else NameClass("none")
        }
        if (everyday.containsMatchIn(t)) return NameClass("none")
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

    // ---- test 136 (option 7B, = name.js): the heard name is read back; saved only after his yes ----
    fun confirmLine(lang: String, nm: String): String =
        if (he(lang)) "הבנתי נכון — $nm? אמרו כן כדי לשמור, או אמרו את השם שוב." else "Did I get that right — $nm? Say yes to save it, or say your name again."
    fun confirmScreenLine(lang: String, nm: String): String =
        if (he(lang)) "לשמור את השם $nm? אמרו כן או לא." else "Save the name $nm? Say yes or no."
    fun confirmLineNoName(lang: String): String =
        if (he(lang)) "כתבתי על המסך את השם ששמעתי. זה נכון? אמרו כן כדי לשמור, או אמרו את השם שוב."
        else "I've put the name I heard on the screen. Is that right? Say yes to save it, or say your name again."
    private val CONFIRM_NO = Regex("^(no|nope|nah|wrong|not right|that s wrong|that's wrong|thats wrong|no that s wrong|no that's wrong|לא|לא נכון)$")
    /** "yes" | "no" | null (anything else). Whole utterance only (= name.js answerConfirm):
     *  the no words, then a yes / no in ANY of the 54 app languages (YesNoAny = vcmd.js yesNoAny), then a bare yes. */
    fun answerConfirm(text: String?): String? {
        // only a truly empty answer stops here: norm() drops non-Latin scripts ("はい", "да" must still reach YesNoAny)
        val t = norm(text ?: ""); if ((text ?: "").isBlank()) return null
        if (CONFIRM_NO.matches(t)) return "no"
        YesNoAny.answer(text)?.let { return it }
        if (EchoGuard.bareAck(text)) return "yes"
        return null
    }

    // ---- test 136 (option 7B) turn-by-turn, = turntalk.js nameConfirmAnswer ----
    const val CONFIRM_MS = 60_000L
    /** kind: save (his yes: save [name]) | again (his no: ask the name again) | reask (another name: read [name] back)
     *  | echo (her own read-back heard back: ignore, keep waiting) | drop (not an answer: nothing saved, his words run as usual). */
    data class ConfirmStep(val kind: String, val name: String? = null)
    fun confirmStep(text: String?, pendingName: String, pendingAt: Long, now: Long, echo: Boolean = false): ConfirmStep {
        if (now - pendingAt > CONFIRM_MS) return ConfirmStep("drop")
        val a = answerConfirm(text)
        // the read-back itself offers "say yes", so a short yes / no is the answer, never echo; the whole line heard back is echo
        val shortAns = (text ?: "").trim().split(Regex("\\s+")).size <= 4
        if (!(a != null && shortAns) && echo) return ConfirmStep("echo")
        if (a == "yes") return ConfirmStep("save", pendingName)
        if (a == "no") return ConfirmStep("again")
        val c2 = classify(text, expecting = true)
        if (c2.kind == "set") return ConfirmStep("reask", c2.name)
        return ConfirmStep("drop")
    }

    fun greetLine(lang: String, name: String?): String {
        val nm = name?.takeIf { it.isNotBlank() }
        if (he(lang)) return if (nm != null) "שלום $nm, מה אתם מחפשים היום?" else "שלום, ברוכים הבאים ל־AIN Shop. מה תרצו לקנות היום?"
        // test 133 (Nati, Dec 24; name.js): a saved name is greeted "Hello, <name>." first
        return if (nm != null) "Hello, $nm. What are you looking for today?" else "Hi, welcome to AIN Shop. What would you like to buy today?"
    }

    /** Test 138 (Rule 5, = web name.js recheckLine): the one-time check of a name saved before test 138. */
    fun recheckLine(lang: String, name: String): String =
        if (he(lang)) "שלום $name. השם שלך עדיין $name? אמרו כן, או אמרו את השם שלכם."
        else "Hello, $name. Is your name still $name? Say yes, or tell me your name."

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

    /** Test 133 (Nati, Dec 24; name.js): with no saved name the name question is ALWAYS asked
     *  (the old cap of two asks left a new phone nameless for good); an explicit skip is still respected forever.
     *  [asks] is kept for callers / storage but no longer limits the question. */
    @Suppress("UNUSED_PARAMETER")
    fun shouldAsk(name: String?, skipped: Boolean, asks: Int): Boolean = name.isNullOrBlank() && !skipped
}
