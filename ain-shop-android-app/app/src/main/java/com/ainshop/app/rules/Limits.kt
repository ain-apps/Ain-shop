package com.ainshop.app.rules

import com.ainshop.app.live.KeyValue
import com.google.gson.JsonObject
import com.google.gson.JsonParser
import java.time.Instant
import java.time.ZoneId
import java.time.format.DateTimeFormatter
import java.util.Locale

/**
 * Test 137 round 2 (= web limits.js, line for line in English; Hebrew too):
 * the truth about the daily search limit — which limit refused, how many are
 * left, the reset time in HIS local time, a one-time warning near the end, and
 * "what's my limit" by voice. Facts come from the server (/api/limits and
 * `limits` on every search answer). Counts only — nothing personal.
 */
object Limits {
    const val KEY = "bain:limwarn"
    const val URL = "/api/limits"

    private fun obj(text: String?): JsonObject? = runCatching { JsonParser.parseString(text ?: "").asJsonObject }.getOrNull()
    private fun JsonObject.s(k: String): String? = get(k)?.takeIf { it.isJsonPrimitive }?.asString
    private fun JsonObject.n(k: String): Long? = get(k)?.takeIf { it.isJsonPrimitive }?.let { runCatching { it.asDouble.toLong() }.getOrNull() }
    private fun JsonObject.b(k: String): Boolean? = get(k)?.takeIf { it.isJsonPrimitive }?.let { runCatching { it.asBoolean }.getOrNull() }

    fun resetWords(at: Long?, now: Long = System.currentTimeMillis(), zone: ZoneId = ZoneId.systemDefault(), hebrew: Boolean = false): String {
        if (at == null || at <= 0) return if (hebrew) "מחר" else "tomorrow"
        val d = Instant.ofEpochMilli(at).atZone(zone)
        val n = Instant.ofEpochMilli(now).atZone(zone)
        var time = d.format(DateTimeFormatter.ofPattern(if (hebrew) "H:mm" else "h:mm a", if (hebrew) Locale("he") else Locale.US))
        time = time.replace(Regex(":00(?=\\s|$)"), "")
        val sameDay = d.toLocalDate() == n.toLocalDate()
        return if (hebrew) "ב-" + time + (if (sameDay) " היום" else " מחר") + " לפי השעון שלך"
        else "at " + time + (if (sameDay) " today" else " tomorrow") + ", your time"
    }

    private fun scopeWords(scope: String, hebrew: Boolean): String = if (hebrew) when (scope) {
        "budget" -> "תקרת העלות היומית של כל האתר"; "global" -> "מגבלת החיפושים היומית של כל האתר (האתר עמוס)"; else -> "מגבלת החיפושים היומית של כתובת האינטרנט הזאת"
    } else when (scope) {
        "budget" -> "the whole site's daily cost cap"; "global" -> "the whole site's daily search limit (the site is busy)"; else -> "the daily search limit for this internet address"
    }

    /** The line for a refused search (the 429 rate_limited body; null body = the old generic answer, still truthful about "daily"). */
    fun refusedLine(body: String?, now: Long = System.currentTimeMillis(), zone: ZoneId = ZoneId.systemDefault(), hebrew: Boolean = false): String {
        val j = obj(body) ?: JsonObject()
        val kind = j.s("limit_kind")
        val scope = j.s("scope") ?: when (kind) { "site_budget" -> "budget"; "site_searches" -> "global"; else -> "device" }
        val at = j.n("reset_at") ?: (j.get("limits")?.takeIf { it.isJsonObject }?.asJsonObject?.n("reset_at"))
        val limit = j.n("limit")
        if (hebrew) {
            if (scope == "device") return "הגעת ל" + scopeWords(scope, true) + ": " + (limit ?: "") + " חיפושים ביום, נשארו 0. היא מתאפסת " + resetWords(at, now, zone, true) + ". כל הטלפונים באותו Wi-Fi חולקים אותה."
            return "הגענו ל" + scopeWords(scope, true) + ". זה לא החשבון שלך. זה מתאפס " + resetWords(at, now, zone, true) + "."
        }
        if (scope == "device") return "You've reached " + scopeWords(scope, false) + ": " + (limit?.toString() ?: "the") + " searches a day, 0 left. It resets " + resetWords(at, now, zone) + ". Every phone on the same Wi-Fi shares it."
        return "AIN Shop reached " + scopeWords(scope, false) + ". It is not your own limit. It resets " + resetWords(at, now, zone) + "."
    }

    /** "what's my limit" — from the /api/limits facts (JSON text or object). */
    fun factsLine(facts: JsonObject?, now: Long = System.currentTimeMillis(), zone: ZoneId = ZoneId.systemDefault(), hebrew: Boolean = false): String {
        val f = facts ?: return if (hebrew) "אני לא מצליחה לבדוק את המגבלה כרגע." else "I can't check the limit right now."
        val left = f.n("left") ?: return if (hebrew) "אני לא מצליחה לבדוק את המגבלה כרגע." else "I can't check the limit right now."
        if (f.b("owner_exempt") == true) return if (hebrew) "בגרסת הבדיקה אין לך מגבלת חיפושים לכתובת, כי נכנסת כבעלים. האתר עדיין מוגבל לתקרת העלות היומית." else "On this test version your owner login has no per-address search limit. The whole site still has its daily cost cap."
        val site = when {
            f.b("site_budget_ok") == false -> if (hebrew) " שימו לב: תקרת העלות של האתר להיום כבר מלאה." else " Note: the whole site's cost cap for today is already full."
            f.b("site_searches_ok") == false -> if (hebrew) " שימו לב: האתר כולו הגיע למגבלת החיפושים להיום." else " Note: the whole site reached its search limit for today."
            else -> ""
        }
        val limit = f.n("limit") ?: 0
        if (hebrew) return "נשארו לך " + left + " מתוך " + limit + " חיפושים היום. זה נספר לפי כתובת האינטרנט, וכל הטלפונים באותו Wi-Fi חולקים אותה. זה מתאפס " + resetWords(f.n("reset_at"), now, zone, true) + "." + site
        return "You have " + left + " of " + limit + " searches left today. It is counted by internet address, so every phone on the same Wi-Fi shares it. It resets " + resetWords(f.n("reset_at"), now, zone) + "." + site
    }
    fun factsLine(text: String?, now: Long = System.currentTimeMillis(), zone: ZoneId = ZoneId.systemDefault(), hebrew: Boolean = false): String = factsLine(obj(text), now, zone, hebrew)

    /** Near the end: once at warn_at, once at 5, once at 1 (per reset day). null = say nothing. */
    fun warnLine(f: JsonObject?, kv: KeyValue, now: Long = System.currentTimeMillis(), zone: ZoneId = ZoneId.systemDefault(), hebrew: Boolean = false): String? {
        if (f == null || f.b("owner_exempt") == true) return null
        val left = f.n("left") ?: return null
        val limit = f.n("limit") ?: 0
        if (limit <= 0) return null
        val warnAt = f.n("warn_at") ?: 10
        val step = when { left <= 1 -> 1L; left <= 5 -> 5L; left <= warnAt -> warnAt; else -> 0L }
        if (step == 0L) return null
        val tag = (f.n("reset_at")?.toString() ?: "") + ":" + step
        if (kv.get(KEY) == tag) return null
        kv.put(KEY, tag)
        if (hebrew) return "רק שתדעו: נשארו " + left + " חיפושים היום. זה מתאפס " + resetWords(f.n("reset_at"), now, zone, true) + "."
        return "Just so you know: " + left + " search" + (if (left == 1L) "" else "es") + " left today. It resets " + resetWords(f.n("reset_at"), now, zone) + "."
    }

    private val ASK = Regex("\\b(what('?s| is| are)? (my|the) (daily |search |phone |searching )?limits?|how many (searches|search(es)?) (do i have |have i got |are )?(left|remaining)|(searches|search) (left|remaining)|(search|daily|phone) limit|my limits?\\b|limit for (this|my) phone)\\b|מגבלת (ה)?חיפוש|כמה חיפושים (נשארו|נשאר)|מה המגבלה", RegexOption.IGNORE_CASE)
    private val NOT = Regex("\\b(price|budget|spend|cost of|dollars?|minutes?|voice|talk(ing)? time)\\b|מחיר|דקות", RegexOption.IGNORE_CASE)
    fun isAsk(text: String?): Boolean { val t = text.orEmpty(); return ASK.containsMatchIn(t) && !NOT.containsMatchIn(t) }
}
