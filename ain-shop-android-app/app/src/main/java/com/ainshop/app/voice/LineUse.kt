package com.ainshop.app.voice

import com.ainshop.app.live.KeyValue
import com.google.gson.JsonObject
import com.google.gson.JsonParser

/**
 * Test 140 round 2 (Nati, Dec 28 2026: "set records to see what word could be record in order to not
 * cost me more money"): fixed-line use counters — the Android twin of web lineuse.js, same key, same
 * shape, same rules, same spoken lines.
 *
 * STORED (this phone only, prefs key "bain:lineuse"):
 *   { v: 1, since: "YYYY-MM-DD", n: { "<set>|<catalog id>|<route>": count }, other: { "<lang>|<route>": count } }
 * set = en-US | en-GB | en-AU | other English accents | he | other language code;
 * route = clip | phone | live. NEVER stored: the words of a dynamic line, anything he said, audio, names,
 * device or account ids, times, transcripts. NEVER sent: no network code here.
 * Default ON (catalog ids + counts only, never leave the phone). "line counts off" stops it.
 */
class LineUse(private val kv: KeyValue, private val today: () -> String = { java.text.SimpleDateFormat("yyyy-MM-dd", java.util.Locale.US).format(java.util.Date()) }) {
    data class Row(val set: String, val id: String, var count: Int = 0, var clip: Int = 0, var phone: Int = 0, var live: Int = 0)
    data class Report(val since: String, val total: Int, val other: Int, val lines: List<Row>)

    private data class State(val since: String, val n: MutableMap<String, Int>, val other: MutableMap<String, Int>)
    private val KEY_RE = Regex("^[a-zA-Z-]{2,6}\\|[a-z0-9_|]+$")

    private fun load(): State {
        val o = runCatching { JsonParser.parseString(kv.get(KEY) ?: "null").asJsonObject }.getOrNull()
        if (o == null || runCatching { o.get("v").asInt }.getOrDefault(0) != 1) return State(today(), LinkedHashMap(), LinkedHashMap())
        fun map(k: String): MutableMap<String, Int> {
            val m = LinkedHashMap<String, Int>()
            o.get(k)?.takeIf { it.isJsonObject }?.asJsonObject?.entrySet()?.forEach { (key, v) ->
                val c = runCatching { v.asDouble }.getOrDefault(0.0)
                if (KEY_RE.matches(key) && c > 0) m[key] = Math.floor(c).toInt()
            }
            return m
        }
        val since = runCatching { o.get("since").asString.take(10) }.getOrDefault(today())
        return State(since, map("n"), map("other"))
    }
    private fun save(s: State) {
        val o = JsonObject(); o.addProperty("v", 1); o.addProperty("since", s.since)
        val n = JsonObject(); s.n.forEach { (k, v) -> n.addProperty(k, v) }; o.add("n", n)
        val ot = JsonObject(); s.other.forEach { (k, v) -> ot.addProperty(k, v) }; o.add("other", ot)
        kv.put(KEY, o.toString())
    }
    fun on(): Boolean = kv.get(OFF_KEY) != "1"
    fun setOn(b: Boolean): Boolean { kv.put(OFF_KEY, if (b) "" else "1"); return on() }

    /** = web lineuse.js setLabel (accent passed in: VoiceChoice's saved accent). */
    fun setLabel(lang: String?, accent: String?): String {
        val l = (lang ?: "en").take(2).lowercase()
        if (l == "he") return "he"
        if (l != "en") return if (Regex("^[a-z]{2}$").matches(l)) l else "xx"
        return if (accent != null && Regex("^en-[A-Z]{2}$").matches(accent)) accent else "en-US"
    }

    /** Count one spoken line. -> the catalog id, "other", or null when counting is off. */
    fun note(text: String?, lang: String?, accent: String?, route0: String): String? {
        if (!on() || text.isNullOrEmpty()) return null
        val route = if (route0 in ROUTES) route0 else "phone"
        val set = setLabel(lang, accent)
        val e = VoiceLines.lookup(text, lang)
        val s = load()
        return if (e != null && (set == "he" || set.startsWith("en"))) {
            val k = "$set|${e.id}|$route"; s.n[k] = (s.n[k] ?: 0) + 1; save(s); e.id
        } else {
            val k = "$set|$route"; s.other[k] = (s.other[k] ?: 0) + 1; save(s); "other"
        }
    }

    fun report(limit: Int = 0): Report {
        val s = load(); val by = LinkedHashMap<String, Row>(); var total = 0; var other = 0
        s.n.forEach { (k, v) ->
            val p = k.split("|"); if (p.size != 3) return@forEach
            val r = by.getOrPut(p[0] + "|" + p[1]) { Row(p[0], p[1]) }
            when (p[2]) { "clip" -> r.clip += v; "live" -> r.live += v; else -> r.phone += v }
            r.count += v; total += v
        }
        s.other.values.forEach { other += it }
        val lines = by.values.sortedWith(compareByDescending<Row> { it.count }.thenBy { it.set + it.id })
        return Report(s.since, total, other, if (limit > 0) lines.take(limit) else lines)
    }
    private fun setName(s: String) = when (s) { "en-US" -> "American"; "en-GB" -> "British"; "en-AU" -> "Australian"; "he" -> "Hebrew"; else -> s }
    fun reportLine(): String {
        val r = report(5)
        if (r.total == 0 && r.other == 0) return if (on()) "No fixed lines counted yet." else "Line counts are off."
        val parts = r.lines.mapIndexed { i, x -> "${i + 1}. ${x.id.replace('_', ' ')}, ${setName(x.set)}, ${x.count}${if (x.count == 1) " time" else " times"}" }
        return "Since ${r.since}: ${r.total} fixed lines and ${r.other} other lines. Most used: ${parts.joinToString(". ").ifEmpty { "none" }}. Only line names and counts are kept, on this phone."
    }
    fun reset() { save(State(today(), LinkedHashMap(), LinkedHashMap())) }

    private fun norm(t: String?) = (t ?: "").lowercase().replace(Regex("[\u2019\u2018']"), "").replace(Regex("[^a-z0-9 ]"), " ").replace(Regex("\\s+"), " ").trim()
    private val READ = Regex("^(?:read |tell me |say )?(?:the |my )?(?:fixed )?line (?:counts|use|usage)(?: report)?$|^which lines do you (?:say|use) (?:the )?most$|^what lines do you say most$")
    private val RESET = Regex("^(?:reset|clear|delete) (?:the )?(?:fixed )?line (?:counts|use|usage)$")
    private val OFF = Regex("^(?:fixed )?line (?:counts|counting) off$|^(?:turn off|stop) (?:the )?line (?:counts|counting)$")
    private val ON = Regex("^(?:fixed )?line (?:counts|counting) on$|^(?:turn on|start) (?:the )?line (?:counts|counting)$")
    fun match(text: String?): String? {
        val t = norm(text).replace(Regex("^(?:please|ok|okay|hey) "), "").replace(Regex(" please$"), "")
        if (t.isEmpty() || t.length > 60) return null
        return when { RESET.matches(t) -> "reset"; OFF.matches(t) -> "off"; ON.matches(t) -> "on"; READ.matches(t) -> "read"; else -> null }
    }
    /** The line to say, or null when the words are not a line-count command. */
    fun command(text: String?): String? = when (match(text)) {
        "reset" -> { reset(); "Done, line counts are reset." }
        "off" -> { setOn(false); "Line counts are off." }
        "on" -> { setOn(true); "Line counts are on. Only line names and counts are kept, on this phone." }
        "read" -> reportLine()
        else -> null
    }

    companion object {
        const val KEY = "bain:lineuse"
        const val OFF_KEY = "bain:lineuse:off"
        val ROUTES = setOf("clip", "phone", "live")
    }
}
