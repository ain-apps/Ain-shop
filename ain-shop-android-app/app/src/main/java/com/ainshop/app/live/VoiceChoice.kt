package com.ainshop.app.live

import com.google.gson.JsonParser

/**
 * Dec 24, 2026 (ONE mode): which live voice, a man's or a woman's, saved on this phone.
 * A small part of web voicechoice.js, using the same key, voices and lines: "use a man's voice",
 * "use a woman's voice", "what voice are you", "original voice". The voice is used for the
 * NEXT live call (it can't change mid-call), the same as on the iPhone.
 */
class VoiceChoice(private val kv: KeyValue) {
    data class Voice(val id: String, val name: String, val gender: String, val desc: String)

    fun current(): Voice {
        val raw = kv.get(KEY)
        val id = runCatching { JsonParser.parseString(raw ?: "null").asJsonObject.get("voice").asString }.getOrNull()
        return CATALOG.firstOrNull { it.id == id?.lowercase() } ?: CATALOG.first { it.id == DEFAULT_ID }
    }
    fun realtimeVoice(): String = current().id
    /** test 140 round 2: the saved accent ("en-GB" …) or null — same JSON field as web voicechoice.js. */
    fun accent(): String? {
        val a = runCatching { JsonParser.parseString(kv.get(KEY) ?: "null").asJsonObject.get("accent").asString }.getOrNull()
        return ACCENTS.keys.firstOrNull { it.equals(a, ignoreCase = true) }
    }
    fun setAccent(a: String?): String? { val ok = ACCENTS.keys.firstOrNull { it.equals(a, ignoreCase = true) }; write(current().id, ok); return ok }
    private fun write(voice: String, accent: String?) = kv.put(KEY, "{\"voice\":\"$voice\",\"accent\":${if (accent == null) "null" else "\"$accent\""}}")
    fun label(v: Voice = current()): String {
        val who = when (v.gender) { "woman" -> "a woman's voice"; "man" -> "a man's voice"; else -> "an in-between voice" }
        return v.name + ", " + who + ", " + v.desc
    }
    /** Same words as web voicemode.js voiceName() (the "which voice" line). */
    fun voiceName(lang: String?): String {
        val c = current()
        if ((lang ?: "en").lowercase().startsWith("he")) return " הקול הוא ${c.name}."
        return " The voice is " + c.name + when (c.gender) { "man" -> ", a man's voice."; "woman" -> ", a woman's voice."; else -> "." }
    }
    fun set(kind: String): Voice {
        val cur = current()
        val v = when (kind) {
            "man" -> if (cur.gender == "man") cur else CATALOG.first { it.id == "cedar" }
            "woman" -> if (cur.gender == "woman") cur else CATALOG.first { it.id == "marin" }
            else -> CATALOG.first { it.id == DEFAULT_ID }
        }
        write(v.id, if (kind == "default") null else accent())   // test 140 round 2: a man/woman change keeps his accent
        return v
    }
    fun confirmLine(v: Voice, inCall: Boolean): String =
        if (inCall) "Okay, saved. I cannot change my voice in the middle of this call, so from the next call I will be ${label(v)}. This call keeps the voice it started with."
        else "Hi, this is my new voice. I am ${label(v)}. It is saved on this phone, and the live call will use it too. Say \"next voice\" to hear another, or \"list voices\" for all of them."

    private fun norm(t: String?) = (t ?: "").lowercase().replace(Regex("[\u2019\u2018]"), "'").replace(Regex("[^a-z0-9'\u0590-\u05ff ]"), " ").replace(Regex("\\s+"), " ").trim()

    /** The line to say, or null when the words are not about her voice ("men's shoes" is a search). */
    fun command(raw: String?, inCall: Boolean): String? {
        val t = norm(raw); if (t.isEmpty() || t.length > 90) return null
        val u = t.replace(Regex("^please "), "").replace(Regex(" please$"), "").trim().ifEmpty { t }
        if (Regex("\\b(recorder|recording|voice assistant|voice control|voice command|voice search)\\b").containsMatchIn(u)) return null
        if (u.contains("קול")) {
            if (Regex("קול של גבר|קול גבר").containsMatchIn(u)) return confirmLine(set("man"), inCall)
            if (Regex("קול של אישה|קול אישה").containsMatchIn(u)) return confirmLine(set("woman"), inCall)
            return null
        }
        // test 140 round 2: accent + voice + speed + language in ONE sentence -> handled by the caller (style())
        val hasVoice = Regex("\\bvoices?\\b").containsMatchIn(u)
        if (Regex("^(what|which) voice (are you|is this|do you have)( using)?$").matches(u) || u == "what's your voice" || u == "what is your voice" || u == "your voice")
            return "Right now I am ${label()}. Say \"list voices\" to hear the choices."
        if ((hasVoice && Regex("\\b(original|default|first) voice\\b").containsMatchIn(u)) || u == "back to your original voice" || u == "use your original voice")
            return confirmLine(set("default"), inCall)
        val man = Regex("\\b(man|male|guy)('s)?\\b").containsMatchIn(u) && (hasVoice || Regex("\\bsound like a (man|guy)\\b").containsMatchIn(u))
        val woman = Regex("\\b(woman|female|lady|girl)('s)?\\b").containsMatchIn(u) && (hasVoice || Regex("\\bsound like a (woman|lady|girl)\\b").containsMatchIn(u))
        if (man || woman) return confirmLine(set(if (man) "man" else "woman"), inCall)
        return null
    }

    // ---------------- test 140 round 2: = web voicechoice.js parseStyle / applyStyle ----------------
    data class Style(val accent: String?, val gender: String?, val speed: String?, val lang: String?)
    /** Saves voice + accent here; returns the parsed style so the caller also saves speed / language. */
    fun applyVoice(st: Style): Voice {
        if (st.gender != null) set(st.gender)
        if (st.accent != null) setAccent(st.accent)
        return current()
    }
    /** The one confirmation line (same words as web applyStyle). level = the reading speed after the change
     *  ("slower" / "normal" / "faster") or null; lang = the language in use after the change. */
    fun styleLine(st: Style, lang: String, level: String?, inCall: Boolean): String {
        val cur = current(); val acc0 = accent()
        if (lang.take(2) == "he") {
            val hb = mutableListOf("עברית")
            if (st.gender != null) hb.add(if (cur.gender == "man") "קול של גבר" else "קול של אישה")
            if (level != null) hb.add(when (level) { "normal" -> "מהירות הקראה רגילה"; "slower" -> "הקראה איטית יותר"; else -> "הקראה מהירה יותר" })
            return "בסדר: " + hb.joinToString(", ") + ". נשמר בטלפון הזה." + (if (cur.gender != "woman") " המשפטים המוקלטים הם בקול של אישה, אז קול הטלפון יגיד אותם." else "")
        }
        fun an(w: String) = (if (Regex("^[aeiouAEIOU]").containsMatchIn(w)) "an " else "a ") + w
        val bits = mutableListOf<String>(); val notes = mutableListOf<String>()
        if (st.accent != null) bits.add(an(ACCENTS[st.accent] + " accent"))
        if (st.gender != null) bits.add(cur.name + ", " + when (cur.gender) { "man" -> "a man's voice"; "woman" -> "a woman's voice"; else -> "an in-between voice" })
        if (level != null) bits.add(if (level == "normal") "normal reading speed" else "reading $level")
        if (st.lang == "en") bits.add(0, "English")
        val rec = com.ainshop.app.voice.VoiceLines.setFor(lang, acc0, cur.gender)
        if (rec == null) notes.add(if (cur.gender != "woman") "My recorded lines are a woman's voice, so the phone voice says them instead." else "There are no recorded lines in that accent, so the phone voice says them.")
        val acc = if (acc0 != null && acc0 != "en-US") ACCENTS[acc0] ?: "" else ""
        if (inCall) notes.add("This call keeps the voice it started with; the next live call uses the new voice" + (if (acc.isNotEmpty()) " and will try the $acc accent, though the live voices are not made for accents, so it may not sound fully $acc." else "."))
        else if (acc.isNotEmpty()) notes.add("In a live call I will try the $acc accent too, but the live voices are not made for accents, so it may not sound fully $acc.")
        return "Okay: " + (bits.joinToString(", ").ifEmpty { label(cur) }) + ". Saved on this phone." + (if (notes.isNotEmpty()) " " + notes.joinToString(" ") else "")
    }
    /** = web forAI accent sentence: added to the live call's instructions from the NEXT call (an approximation). */
    fun liveAccentLine(): String {
        val a = accent() ?: return ""
        if (a == "en-US") return ""
        return " ACCENT (test 140 round 2, the person asked for it by voice): when you speak English, use a natural ${ACCENTS[a]} English accent and pronunciation, consistently. Never claim it is perfect."
    }

    companion object {
        // = web voicechoice.js ACCENTS (id -> label)
        val ACCENTS = linkedMapOf("en-US" to "American", "en-GB" to "British", "en-AU" to "Australian", "en-IE" to "Irish", "en-IN" to "Indian", "en-CA" to "Canadian", "en-ZA" to "South African")
        private val STYLE_ACCENT = mapOf("american" to "en-US", "british" to "en-GB", "uk" to "en-GB", "australian" to "en-AU", "aussie" to "en-AU", "irish" to "en-IE", "indian" to "en-IN", "canadian" to "en-CA")
        private val STYLE_FILL = "a an the with and in on please use make it its be you your me to change switch set i id im want would like prefer read reading more bit little of okay ok now one person speaker then but also can could talk talking speak speaking sound sounding voice voices accent accents language just bit lets let us try go give have my in a של עם יותר בבקשה".split(" ").toSet()
        private val STYLE_CUE = setOf("voice", "voices", "accent", "accents", "speak", "speaking", "talk", "talking", "sound", "sounding", "language", "קול", "מבטא")
        fun styleNorm(t: String?): String = (t ?: "").lowercase().replace(Regex("[’‘`]"), "'").replace(Regex("'s\\b"), "").replace("'", "")
            .replace(Regex("[^a-z0-9֐-׿ ]"), " ").replace(Regex("\\bsouth african\\b"), "southafrican").replace(Regex("\\bmore slowly\\b"), "slower")
            .replace(Regex("\\bmore quickly\\b"), "faster").replace(Regex("\\bnormal (?:speed|pace)\\b"), "normalspeed").replace(Regex("\\s+"), " ").trim()
        /** = web parseStyle: null unless EVERY word is a setting/filler word and two settings (or an accent + a voice word) are named. */
        fun parseStyle(raw: String?): Style? {
            val t = styleNorm(raw); if (t.isEmpty() || t.length > 90) return null
            var accent: String? = null; var gender: String? = null; var speed: String? = null; var lang: String? = null
            var n = 0; var cue = false; var soft: String? = null
            for (x in t.split(" ")) {
                if (STYLE_ACCENT.containsKey(x) || x == "southafrican") { val a = if (x == "southafrican") "en-ZA" else STYLE_ACCENT[x]; if (accent != null && accent != a) return null; if (accent == null) n++; accent = a; continue }
                if (x == "man" || x == "male" || x == "men" || x == "גבר" || x == "גברי") { if (gender == "woman") return null; if (gender == null) n++; gender = "man"; continue }
                if (x == "woman" || x == "female" || x == "women" || x == "אישה" || x == "נשי") { if (gender == "man") return null; if (gender == null) n++; gender = "woman"; continue }
                if (x == "guy" || x == "gentleman" || x == "boy") { if (soft == null) soft = "man"; continue }
                if (x == "lady" || x == "girl") { if (soft == null) soft = "woman"; continue }
                if (x == "slower" || x == "slow" || x == "slowly" || x == "לאט" || x == "איטי") { if (speed != null && speed != "slower") return null; if (speed == null) n++; speed = "slower"; continue }
                if (x == "faster" || x == "fast" || x == "quicker" || x == "quickly" || x == "מהר" || x == "מהיר") { if (speed != null && speed != "faster") return null; if (speed == null) n++; speed = "faster"; continue }
                if (x == "normalspeed") { if (speed == null) n++; speed = "normal"; continue }
                if (x == "hebrew" || x == "עברית" || x == "בעברית") { if (lang != null && lang != "he") return null; if (lang == null) n++; lang = "he"; continue }
                if (x == "english" || x == "אנגלית" || x == "באנגלית") { if (accent != null) continue; if (lang != null && lang != "en") return null; if (lang == null) n++; lang = "en"; continue }
                if (x in STYLE_CUE) { cue = true; continue }
                if (x in STYLE_FILL) continue
                return null
            }
            if (accent != null && lang == "en") lang = null
            if (soft != null && gender == null && cue) { gender = soft; n++ }
            return if (n >= 2 || (n >= 1 && cue && accent != null)) Style(accent, gender, speed, lang) else null
        }
        const val KEY = "ain.voiceChoice"
        const val DEFAULT_ID = "marin"
        val CATALOG = listOf(
            Voice("marin", "Marin", "woman", "warm and natural"), Voice("coral", "Coral", "woman", "warm and friendly"),
            Voice("sage", "Sage", "woman", "calm and soft"), Voice("shimmer", "Shimmer", "woman", "bright and clear"),
            Voice("cedar", "Cedar", "man", "warm and natural"), Voice("ash", "Ash", "man", "clear and steady"),
            Voice("echo", "Echo", "man", "deep and calm"), Voice("ballad", "Ballad", "man", "warm and smooth"),
            Voice("verse", "Verse", "man", "bright and lively"), Voice("alloy", "Alloy", "neutral", "in between, not clearly a man or a woman"),
        )
    }
}
