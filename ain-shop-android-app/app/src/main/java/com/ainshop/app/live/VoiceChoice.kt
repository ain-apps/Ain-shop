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
        kv.put(KEY, "{\"voice\":\"${v.id}\",\"accent\":null}")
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

    companion object {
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
