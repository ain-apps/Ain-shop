package com.ainshop.app.data

import com.google.gson.JsonArray
import com.google.gson.JsonObject

// AIN Shop test 145 (item 2) — phone-test trace (= web phonetrace.js). He says "that was wrong":
// a short code anyone can say back is made, what just happened is saved on this phone (prefs
// "ain_traces", last 30) and, on the TEST server only, posted to /api/test/trace; she says the code.
// Same words, same code alphabet, same spoken line as the web (PhoneTraceParityTest, parity/phonetrace.json).
object PhoneTrace {
    const val ALPHA = "ACEFHJKLMNPRTUWXY347"
    const val PATH = "/api/test/trace"
    const val MAX = 30
    private val RE_EN = Regex("^(?:(?:no|nope|hey|ain shop|okay|ok)\\s+){0,3}(?:that was wrong|thats wrong|that is wrong|that was the wrong (?:answer|one|thing|item|result)s?|wrong answer|that answer was wrong|that was not right|thats not right|that is not right|you got that wrong|you got it wrong|mark that wrong|mark that as wrong|that was a mistake|thats a mistake)(?:\\s+again)?$")
    private val RE_HE = Regex("^(?:זה היה לא נכון|זה לא נכון|זה היה שגוי|טעות|זאת טעות|זו טעות)$")

    fun norm(s: String?): String = (s ?: "").lowercase().replace(Regex("[’‘`']"), "")
        .replace(Regex("[^\\p{L}\\p{N}\\s]"), " ").replace(Regex("\\s+"), " ").trim()

    fun match(text: String?): Boolean { val t = norm(text); return t.isNotEmpty() && t.length <= 60 && (RE_EN.matches(t) || RE_HE.matches(t)) }

    fun newId(rnd: () -> Double = { Math.random() }): String {
        val sb = StringBuilder()
        repeat(5) { sb.append(ALPHA[(Math.floor(rnd() * ALPHA.length).toInt()) % ALPHA.length]) }
        return sb.toString()
    }

    fun spell(id: String) = id.toCharArray().joinToString(", ")

    fun line(id: String, lang: String?): String =
        if ((lang ?: "").startsWith("he")) "נשמר. קוד המעקב: ${spell(id)}." else "Saved. Trace code ${spell(id)}."

    fun langOf(text: String?, appLang: String?): String = if (Regex("[\\u0590-\\u05ff]").containsMatchIn(text ?: "")) "he" else (appLang ?: "en")

    /** The trace body (same fields as the web snapshot). results = (title, price, store). */
    fun body(id: String, at: String, build: String, mode: String, lang: String, said: String, query: String,
             results: List<Triple<String, Double?, String>>, log: List<String>): JsonObject {
        val o = JsonObject()
        o.addProperty("id", id); o.addProperty("at", at); o.addProperty("build", build); o.addProperty("platform", "android")
        o.addProperty("mode", mode); o.addProperty("lang", lang); o.addProperty("said", said.take(120)); o.addProperty("query", query.take(200))
        val rs = JsonArray()
        for ((t, p, s) in results.take(5)) { val r = JsonObject(); r.addProperty("title", t.take(140)); if (p != null) r.addProperty("price", p) else r.add("price", com.google.gson.JsonNull.INSTANCE); r.addProperty("store", s.take(60)); rs.add(r) }
        o.add("results", rs)
        val lg = JsonArray(); for (x in log.takeLast(60)) lg.add(x.take(200)); o.add("log", lg)
        return o
    }
}
