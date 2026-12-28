package com.ainshop.app.rules

// AIN Shop — the read-back "X — right?" and the one-word open question (test 136; ports of
// turntalk.js specWords / specCleanQuery / specContentWords / needsRepeatBack / repeatLine /
// resolveRepeatAnswer / singleWordAsk / openAskLine and ai.js echoTag).
//   • 5A: ONE word is never read back as "X — right?". A lone word that is not a yes, a
//     greeting, a command, a number or a known item / brand gets an OPEN question once —
//     "Sorry — what are you looking for?" — the same word again within 30 s is searched.
//   • 5B: a short / garbled sentence in the live call is read back by the PHONE and the phone
//     takes his answer (yes = search those words, no = say it again, a missing word merges in);
//     "X — right?" / "Yes. Right?" from her is an echo tag, not a yes/no question.
// Word lists: TurnVocab.kt (generated from turntalk.js). Parity fixture: parity/yesno.json.

object RepeatBack {
    private val SPACE = Regex("(?U)\\s+")
    private val NOT_WORD = Regex("[^\\p{L}\\p{N}\\s]")

    fun specWords(text: String?): List<String> =
        (text ?: "").lowercase().replace(NOT_WORD, " ").split(SPACE).filter { it.isNotEmpty() }

    private val LEAD = listOf("i", "want", "need", "would", "like", "looking", "look", "find", "search", "show", "get", "buy", "give", "me", "please", "can", "you", "could", "for", "a", "an", "the", "some")
    /** The spoken wrapper ("I want…", "find me…") taken off. */
    fun specCleanQuery(text: String?): String {
        val w = specWords(text).toMutableList()
        while (w.size > 1 && w[0] in LEAD) w.removeAt(0)
        return w.joinToString(" ")
    }

    fun specContentWords(text: String?): List<String> = specWords(specCleanQuery(text)).filter { it !in TurnVocab.SPEC_STOP }

    fun hasShoppingNoun(content: List<String>): Boolean = content.any { it in TurnVocab.SHOPPING_NOUNS }

    private val NUM = Regex("^\\d+(\\.\\d+)?$")
    private val DIGITS = Regex("^\\d+$")
    /** A short or garbled sentence that is read back once before any search. */
    fun needsRepeatBack(text: String?): Boolean {
        val content = specContentWords(text)
        if (content.isEmpty()) return false
        val seen = HashSet<String>()
        for (w in content) { if (!seen.add(w)) return true }   // repeated word: garbled
        if (hasShoppingNoun(content)) return false             // clear request: never read back
        for (s in 0 until content.size - 1) if (content[s] == "size" && NUM.matches(content[s + 1])) return false
        if (content.size == 1 && content[0] in TurnVocab.COMMAND_WORDS) return false
        if (content.size == 1) return false                    // test 136 (5A): one word is never "X — right?"
        if (content.size < 3) return true
        val known = content.count { it in TurnVocab.SHOPPING_WORDS || it in TurnVocab.SHOPPING_NOUNS }
        val hasNumber = content.any { DIGITS.matches(it) }
        val hasTime = content.any { it in TurnVocab.TIME_WORDS }
        return known.toDouble() / content.size < 0.34 && (hasNumber || hasTime)
    }

    /** Test 137 (= web turntalk.js needsRepeatBackLive): the LIVE call's garble check — only whether
     *  the model is told "the written words look garbled, go by the voice" (the phone reads nothing back
     *  unless LiveFlags.readBack is on). Repeated words count once; two words are garble only when
     *  neither is a word the app knows (Hearing.isKnown / isItem). Turn-by-turn keeps needsRepeatBack. */
    fun needsRepeatBackLive(text: String?): Boolean {
        val content = LinkedHashSet(specContentWords(text)).toList()
        if (content.isEmpty()) return false
        if (hasShoppingNoun(content)) return false
        for (s in 0 until content.size - 1) if (content[s] == "size" && NUM.matches(content[s + 1])) return false
        if (content.size == 1) return false
        if (content.size == 2) return content.none { Hearing.isKnown(it) || Hearing.isItem(it) }
        val known = content.count { it in TurnVocab.SHOPPING_WORDS || it in TurnVocab.SHOPPING_NOUNS }
        val hasNumber = content.any { DIGITS.matches(it) }
        val hasTime = content.any { it in TurnVocab.TIME_WORDS }
        return known.toDouble() / content.size < 0.34 && (hasNumber || hasTime)
    }

    /** "Black skinny — right?" (3+ words: the words as heard). */
    fun repeatLine(text: String?): String {
        val words = LinkedHashSet(specContentWords(text)).toList()
        val q = if (words.size >= 3) (text ?: "").trim().replace(Regex("[.,!?]+$"), "")
        else words.joinToString(" ").ifEmpty { specCleanQuery(text).ifEmpty { (text ?: "").trim() } }
        if (q.isEmpty()) return " — right?"
        return q.substring(0, 1).uppercase() + q.substring(1) + " — right?"
    }

    /** His answer to the read-back. search = the words to search | again = say it again | null = a fresh request. */
    data class Answer(val search: String? = null, val again: Boolean = false)
    private val YES_RE = Regex("^(yes|yeah|yep|yup|right|correct|ok|okay|sure|that s right|thats right)$")
    private val NO_RE = Regex("^(no|nope|nah|not right|wrong)$")
    fun resolveRepeatAnswer(text: String?, pendingText: String): Answer? {
        val joined = specWords(text).joinToString(" ")
        if (YES_RE.matches(joined)) return Answer(search = pendingText)
        if (NO_RE.matches(joined)) return Answer(again = true)
        val content = specContentWords(text)
        if (content.isEmpty()) return null
        val orig = specContentWords(pendingText)
        val shares = content.any { it in orig }
        // a full new request (noun + 3 content words, nothing shared) replaces the piece
        if (!shares && content.size >= 3 && hasShoppingNoun(content)) return null
        // a correction: the missing word(s) merge in, duplicates dropped ("black skinny" + "tie")
        return Answer(search = LinkedHashSet(orig + content).joinToString(" "))
    }

    // ---- 5A: the one-word open question ----
    const val OPEN_ASK_MS = 30_000L
    /** The one lone word this sentence is (not a shopping noun, not a command), or null. */
    fun singleWord(text: String?): String? {
        val content = specContentWords(text)
        if (content.size != 1 || hasShoppingNoun(content) || content[0] in TurnVocab.COMMAND_WORDS) return null
        return content[0]
    }
    /** Remembers the last word asked about (turntalk.js lastOpenAsk). One per conversation. */
    class OpenAsk {
        private var word: String? = null
        private var at = 0L
        /** true = ask "Sorry — what are you looking for?" now; false = go on (search / other rules). */
        fun ask(text: String?, now: Long): Boolean {
            val w = singleWord(text) ?: return false
            if (Hearing.isItem(w) || Hearing.isKnown(w)) return false
            if (Regex("^\\d").containsMatchIn(w)) return false
            if (word == w && now - at < OPEN_ASK_MS) { word = null; return false }   // the same word again: he meant it
            word = w; at = now
            return true
        }
        fun reset() { word = null }
    }
    fun openAskLine(lang: String): String = if (lang.lowercase().startsWith("he")) "סליחה — מה אתם מחפשים?" else "Sorry — what are you looking for?"

    // ---- 5B: ai.js echoTag ----
    private val QUESTION = Regex("[^.!?]*\\?")
    private val TAG1 = Regex("(?iU)^(?:right|correct|ok|okay)\\s*\\?$")
    private val TAG2 = Regex("(?iU)^[^?]{0,48}\\s[—–-]\\s*(?:right|correct)\\s*\\?$")
    private val TAG3 = Regex("(?iU)^[^?]{0,48},\\s*(?:right|correct)\\s*\\?$")
    /** "X — right?" / "Yes. Right?" is an echo tag, not a yes/no question with something to confirm. */
    fun echoTag(s: String?): Boolean {
        val qs = QUESTION.findAll((s ?: "").trim()).map { it.value }.toList()
        if (qs.isEmpty()) return false
        val q = qs.last().trim()
        return TAG1.matches(q) || TAG2.matches(q) || TAG3.matches(q)
    }
}
