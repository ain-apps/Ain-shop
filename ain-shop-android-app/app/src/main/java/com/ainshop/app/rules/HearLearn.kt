package com.ainshop.app.rules

import com.ainshop.app.live.KeyValue
import com.google.gson.JsonObject
import com.google.gson.JsonParser

/**
 * AIN Shop — learning his words slowly (test 137, Dec 27 2026). Nati approved Dec 27: "Let's do it."
 * Line-for-line mirror of web hearlearn.js (window.BAIN_HEARLEARN). Parity fixture: parity/learn.json.
 *
 * General rules only (never one item, never an alias table). Every part has a switch (flag()):
 *   readback  off  the live call's own phone read-back "X — right?" (test 136). Off: trust the AI's hearing.
 *   ownfirst  on   his word list (+ approved shared fixes) applied BEFORE any live-call check.
 *   silent    on   silent learning on this phone (memory consent only).
 *   shared    on   download + apply the fixes Nati approved (/api/hearing-fixes.json).
 * 'off' on any of them = exactly the test 136 behaviour for that part.
 *
 * Shared sending (accent help) is OFF until he says yes, separate from memory. Only text pairs
 * {heard, meant, ok, lang} are sent — never audio, names, emails, addresses, orders.
 */
object HearLearn {
    const val KEY = "bain:learn"
    const val SHARE_KEY = "bain:share-fixes"
    const val SHARED_KEY = "bain:learn:shared"
    const val DEV_KEY = "bain:learn:dev"
    val DEFAULTS = mapOf("readback" to false, "ownfirst" to true, "silent" to true, "shared" to true)
    const val ACTIVATE = 3
    const val SAME_TURN_MS = 20000L
    const val CAND_MAX = 60
    const val DAILY_MAX = 20
    const val SHARED_MAX = 200
    const val SHARED_URL = "/api/hearing-fixes.json"
    const val SEND_URL = "/api/hearing-fixes"
    const val REFRESH_MS = 6L * 3600 * 1000
    const val OUTCOME_MS = 600000L
    const val ASK_MS = 120000L
    const val ASK_LINE = "Help AIN Shop understand accents? It sends anonymous word fixes — no voice, no personal info. You can turn it off any time. Yes or no?"

    data class Pair2(val heard: String, val meant: String)
    data class Shared(val id: String = "", val heard: String, val meant: String, val clear: Boolean = false, val off: Boolean = false)
    data class ListWord(val heard: String, val meant: String, val shared: Boolean = false)

    fun norm(s: String?): String = (s ?: "").lowercase().replace(Regex("[\u2019\u2018`]"), "'").replace("'", "")
        .replace(Regex("[^a-z0-9 ]+"), " ").replace(Regex("\\s+"), " ").trim()
    fun words(s: String?): List<String> { val n = norm(s); return if (n.isEmpty()) emptyList() else n.split(" ") }

    // ------------------------------------------------------------ pure (parity with hearlearn.js)
    /** -1 = not close, else the distance (smaller = closer). */
    fun soundClose(h: String, g: String): Int {
        if (h == g || h.length < 3 || g.length < 3) return -1
        val sh = Hearing.spell(h); val sg = Hearing.spell(g)
        if (h.first() != g.first() && sh.firstOrNull() != sg.firstOrNull()) return -1
        val d = minOf(Hearing.editDistance(h, g), Hearing.editDistance(sh, sg))
        val lim = maxOf(1, g.length / 3)
        return if (d <= lim) d else -1
    }
    private fun plain(w: String) = !Regex("\\d").containsMatchIn(w) && w.length >= 3

    private data class Cand(val d: Int, val s0: Int, val s1: Int, val j: Int, val m: Int, val meant: String)

    /** transcript vs the AI's search words -> at most 3 {heard, meant}. A tie between two meanings learns nothing. */
    fun pairsFrom(transcript: String?, query: String?): List<Pair2> {
        val a = words(transcript); val q = words(query)
        if (a.isEmpty() || q.isEmpty() || a.size > 14 || q.size > 14) return emptyList()
        val inA = a.toHashSet()
        val qfree = q.map { !inA.contains(it) && plain(it) }
        val out = ArrayList<Pair2>(); val usedQ = HashSet<Int>()
        var i = 0
        while (i < a.size && out.size < 3) {
            val w = a[i]
            if (!plain(w) || Hearing.isKnown(w)) { i++; continue }
            val spans = ArrayList<IntArray>(); spans.add(intArrayOf(i, i + 1))
            if (i + 1 < a.size && plain(a[i + 1]) && !Hearing.isKnown(a[i + 1])) spans.add(0, intArrayOf(i, i + 2))
            val cands = ArrayList<Cand>()
            for (sp in spans) {
                val hj = a.subList(sp[0], sp[1]).joinToString("")
                for (j in q.indices) {
                    var m = 1
                    while (m <= 2 && j + m <= q.size) {
                        var okq = true
                        for (k in 0 until m) if (!qfree[j + k] || usedQ.contains(j + k)) { okq = false; break }
                        if (okq) {
                            val d = soundClose(hj, q.subList(j, j + m).joinToString(""))
                            if (d >= 0) cands.add(Cand(d, sp[0], sp[1], j, m, q.subList(j, j + m).joinToString(" ")))
                        }
                        m++
                    }
                }
            }
            if (cands.isEmpty()) { i++; continue }
            val sorted = cands.sortedWith(compareBy<Cand> { it.d }.thenByDescending { it.s1 - it.s0 }.thenBy { it.j })
            val best = sorted[0]
            val tie = sorted.any { it !== best && it.d == best.d && it.meant != best.meant }
            if (tie) { i++; continue }
            out.add(Pair2(a.subList(best.s0, best.s1).joinToString(" "), best.meant))
            for (u in 0 until best.m) usedQ.add(best.j + u)
            i = best.s1
        }
        return out
    }

    /** Text-only pair safe to keep / send: 1-3 plain words each side, letters only, short. Never his name. */
    fun cleanPair(heard: String?, meant: String?, name: String? = ""): Pair2? {
        val h = norm(heard); val m = norm(meant)
        if (h.isEmpty() || m.isEmpty() || h == m) return null
        if (Regex("\\d").containsMatchIn(h + m) || h.length > 30 || m.length > 30) return null
        if (h.split(" ").size > 3 || m.split(" ").size > 3) return null
        val nm = norm(name)
        if (nm.isNotEmpty() && (" $h ".contains(" $nm ") || " $m ".contains(" $nm "))) return null
        return Pair2(h, m)
    }

    /** A shared fix may be used: its heard words are not all real words the app knows (unless clear-cut). */
    fun sharedUsable(f: Shared?): Boolean {
        if (f == null || f.heard.isEmpty() || f.meant.isEmpty() || f.off) return false
        val hw = words(f.heard); if (hw.isEmpty() || norm(f.heard) == norm(f.meant)) return false
        if (f.clear) return true
        return !hw.all { Hearing.isKnown(it) }
    }

    /** personal + shared -> ONE list; personal wins (a shared fix touching any personal heard word is left out). */
    fun mergeLists(personal: List<Hearing.Word>?, shared: List<Shared>?): List<ListWord> {
        val mine = (personal ?: emptyList()).filter { it.heard.isNotEmpty() && it.meant.isNotEmpty() }
        val taken = HashSet<String>(); mine.forEach { x -> words(x.heard).forEach { taken.add(it) } }
        val out = mine.map { ListWord(it.heard, it.meant) }.toMutableList()
        (shared ?: emptyList()).take(SHARED_MAX).forEach { f ->
            if (!sharedUsable(f)) return@forEach
            if (words(f.heard).any { taken.contains(it) }) return@forEach
            out.add(ListWord(f.heard, f.meant, true))
        }
        return out
    }

    private val CHECK_Q = Regex("\\b(?:did you (?:mean|say)|do you mean|you said|you mean)\\b[^?]*\\?[\"'\u201d\u2019]*\\s*$", RegexOption.IGNORE_CASE)
    private val TAG_Q = Regex("(?:^|[.!?\"'\u201c]\\s*)[^?]{0,60}(?:\\s[\u2014\u2013-]\\s*|,\\s*)(?:right|correct)\\s*\\?[\"'\u201d\u2019]*\\s*$", RegexOption.IGNORE_CASE)
    private val BARE_LEAD = Regex("^(?:no|nope|sorry|actually|wait|no no)\\s+(?:i want\\s+|its\\s+|it is\\s+)?")
    private val BARE_ANSWER = Regex("^(?:yes|yeah|yep|yup|no|nope|ok|okay|sure|right|correct|thats right|that s right|stop|cancel|never mind|nevermind)$")
    private val BARE_SAID = Regex("\\b(?:i said|i meant|i mean)\\b")

    /** Her last line checked his words; his short answer is what he meant (or null). */
    fun bareCorrection(text: String?, herLine: String?): String? {
        val her = (herLine ?: "").trim()
        if (her.isEmpty() || !(CHECK_Q.containsMatchIn(her) || TAG_Q.containsMatchIn(her))) return null
        val t = norm(text).replaceFirst(BARE_LEAD, "").trim()
        if (t.isEmpty()) return null
        if (t.split(" ").size > 4) return null
        if (BARE_ANSWER.matches(t)) return null
        if (BARE_SAID.containsMatchIn(t)) return null
        return t
    }

    private val WRONG = Regex("^(?:no|nope|nah|wrong|not that|not this|that s wrong|thats wrong|that is wrong|thats not it|that s not it|not what i (?:said|meant|asked)|i said|i meant|i mean)\\b")
    fun wrongNext(text: String?): Boolean = WRONG.containsMatchIn(norm(text))

    /** Parse /api/hearing-fixes.json (same filter as web loadShared). */
    fun parseShared(raw: String?): Pair<Boolean, List<Shared>>? {
        val j = runCatching { JsonParser.parseString(raw ?: "null") }.getOrNull()
        if (j == null || !j.isJsonObject) return null
        val o = j.asJsonObject
        val off = o.get("off")?.let { it.isJsonPrimitive && it.asJsonPrimitive.isBoolean && it.asBoolean } ?: false
        val arr = o.get("fixes")?.takeIf { it.isJsonArray }?.asJsonArray
        val fixes = ArrayList<Shared>()
        arr?.forEach { e ->
            if (fixes.size >= SHARED_MAX || !e.isJsonObject) return@forEach
            val f = e.asJsonObject
            val h = f.get("heard")?.takeIf { it.isJsonPrimitive && it.asJsonPrimitive.isString }?.asString ?: return@forEach
            val m = f.get("meant")?.takeIf { it.isJsonPrimitive && it.asJsonPrimitive.isString }?.asString ?: return@forEach
            val clear = f.get("clear")?.let { it.isJsonPrimitive && it.asJsonPrimitive.isBoolean && it.asBoolean } ?: false
            val id = f.get("id")?.takeIf { it.isJsonPrimitive }?.asString ?: ""
            fixes.add(Shared(id, norm(h), norm(m), clear))
        }
        return off to fixes
    }

    // ------------------------------------------------------------ state (this phone only)
    /** What the app provides. */
    interface Hooks {
        fun memoryOn(): Boolean = false
        /** test 140 round 2: temporary mode ("don't remember this") — nothing learned, kept or sent. */
        fun temporary(): Boolean = false
        fun wordList(): List<Hearing.Word> = emptyList()
        fun learnWord(heard: String, meant: String): Boolean = false
        fun name(): String = ""
        fun lang(): String = ""
        /** POST body (JSON) to SEND_URL; fire and forget. */
        fun send(body: String) {}
        fun now(): Long = System.currentTimeMillis()
        fun randomHex32(): String = java.util.UUID.randomUUID().toString().replace("-", "")
    }

    data class Observed(val pairs: List<Pair2>, val activated: List<Pair2>)

    class Store(private val kv: KeyValue, private val hooks: Hooks = object : Hooks {}) {
        private var pend: Pair<List<Pair2>, Long>? = null
        private var sharedMem: Pair<Boolean, List<Shared>>? = null
        private var sharedLoaded = false
        private var asking = 0L

        fun flag(name: String): Boolean = when (kv.get("bain:learn:$name")) { "on" -> true; "off" -> false; else -> DEFAULTS[name] ?: false }
        fun setFlag(name: String, on: Boolean) = kv.put("bain:learn:$name", if (on) "on" else "off")

        private fun load(): JsonObject {
            val o = runCatching { JsonParser.parseString(kv.get(KEY) ?: "null") }.getOrNull()
            val b = JsonObject(); b.addProperty("v", 1); b.add("cand", JsonObject()); b.addProperty("day", ""); b.addProperty("sentToday", 0); b.add("sent", JsonObject())
            if (o == null || !o.isJsonObject) return b
            val src = o.asJsonObject
            src.get("cand")?.takeIf { it.isJsonObject }?.let { b.add("cand", it) }
            src.get("day")?.takeIf { it.isJsonPrimitive }?.let { b.addProperty("day", it.asString) }
            src.get("sentToday")?.takeIf { it.isJsonPrimitive }?.let { b.addProperty("sentToday", runCatching { it.asInt }.getOrDefault(0)) }
            src.get("sent")?.takeIf { it.isJsonObject }?.let { b.add("sent", it) }
            return b
        }
        private fun save(o: JsonObject) = kv.put(KEY, o.toString())

        fun observe(transcript: String?, query: String?): Observed? {
            if (hooks.temporary()) return null
            val learn = flag("silent") && hooks.memoryOn(); val share = shareOn()
            if (!learn && !share) return null
            val nm = hooks.name()
            val pairs = pairsFrom(transcript, query).mapNotNull { cleanPair(it.heard, it.meant, nm) }
            if (pairs.isEmpty()) return Observed(emptyList(), emptyList())
            val now = hooks.now(); val act = ArrayList<Pair2>()
            pend = if (share) pairs to now else null
            if (!learn) return Observed(pairs, act)
            val st = load(); val cand = st.getAsJsonObject("cand")
            for (p in pairs) {
                val key = p.heard + ">" + p.meant
                val c = cand.get(key)?.takeIf { it.isJsonObject }?.asJsonObject ?: JsonObject().also {
                    it.addProperty("heard", p.heard); it.addProperty("meant", p.meant); it.addProperty("n", 0); it.addProperty("first", now); it.addProperty("last", 0); cand.add(key, it)
                }
                val last = c.get("last")?.asLong ?: 0L
                if (last != 0L && now - last < SAME_TURN_MS) continue
                val n = (c.get("n")?.asInt ?: 0) + 1
                c.addProperty("n", n); c.addProperty("last", now)
                val on = c.get("on")?.asBoolean ?: false
                if (n >= ACTIVATE && !on) {
                    val r = runCatching { hooks.learnWord(p.heard, p.meant) }.getOrDefault(false)
                    if (r) { c.addProperty("on", true); act.add(p) }
                }
            }
            val keys = cand.keySet().toList()
            if (keys.size > CAND_MAX) {
                keys.sortedBy { cand.getAsJsonObject(it).get("last")?.asLong ?: 0L }.take(keys.size - CAND_MAX).forEach { cand.remove(it) }
            }
            save(st)
            return Observed(pairs, act)
        }
        fun outcome(text: String?): Boolean? {
            val p = pend; pend = null
            if (p == null || hooks.now() - p.second > OUTCOME_MS) return null
            val ok = !wrongNext(text); queueShare(p.first, ok); return ok
        }
        fun candidates(): List<JsonObject> { val c = load().getAsJsonObject("cand"); return c.keySet().map { c.getAsJsonObject(it) } }
        fun clear() { kv.put(KEY, ""); pend = null }

        // ---- personal first
        fun setShared(raw: String?): Boolean {
            val r = parseShared(raw) ?: return false
            sharedMem = r; sharedLoaded = true; kv.put(SHARED_KEY, raw ?: ""); return true
        }
        fun sharedList(): List<Shared> {
            if (!flag("shared")) return emptyList()
            if (!sharedLoaded) { sharedMem = parseShared(kv.get(SHARED_KEY)); sharedLoaded = true }
            val m = sharedMem ?: return emptyList()
            return if (m.first) emptyList() else m.second
        }
        fun ownFix(text: String?): Hearing.Fixed {
            val raw = (text ?: "").trim()
            if (raw.isEmpty()) return Hearing.Fixed(raw, emptyList())
            val mine = if (hooks.memoryOn()) runCatching { hooks.wordList() }.getOrDefault(emptyList()) else emptyList()
            val list = mergeLists(mine, sharedList())
            if (list.isEmpty()) return Hearing.Fixed(raw, emptyList())
            val r = Hearing.personalFix(raw, list.map { Hearing.Word(it.heard, it.meant) })
            val sh = list.filter { it.shared }.map { words(it.heard).joinToString(" ") }.toHashSet()
            return Hearing.Fixed(r.text, r.changes.map { if (sh.contains(it.from)) it.copy(kind = "shared") else it })
        }

        // ---- shared learning (consent OFF by default)
        fun shareOn(): Boolean = kv.get(SHARE_KEY) == "yes"
        fun setShare(v: Boolean): Boolean {
            kv.put(SHARE_KEY, if (v) "yes" else "no")
            if (!v) { val st = load(); st.add("sent", JsonObject()); save(st) }
            return v
        }
        fun deviceId(): String {
            val d = kv.get(DEV_KEY); if (d != null && Regex("^[a-f0-9]{32}$").matches(d)) return d
            var hex = hooks.randomHex32().lowercase().filter { it in "0123456789abcdef" }.take(32)
            while (hex.length < 32) hex += "0"
            kv.put(DEV_KEY, hex); return hex
        }
        private fun today(): String {
            val c = java.util.Calendar.getInstance(java.util.TimeZone.getTimeZone("UTC")); c.timeInMillis = hooks.now()
            return "${c.get(java.util.Calendar.YEAR)}-${c.get(java.util.Calendar.MONTH) + 1}-${c.get(java.util.Calendar.DAY_OF_MONTH)}"
        }
        /** -> the pairs actually sent (0 when sharing is off). */
        fun queueShare(pairs: List<Pair2>?, ok: Boolean): Int {
            if (!shareOn() || hooks.temporary()) return 0
            val nm = hooks.name(); val st = load(); val d = today()
            if (st.get("day").asString != d) { st.addProperty("day", d); st.addProperty("sentToday", 0); st.add("sent", JsonObject()) }
            val sent = st.getAsJsonObject("sent"); var n = st.get("sentToday").asInt
            val out = com.google.gson.JsonArray()
            val lang = hooks.lang().takeIf { Regex("^[a-z]{2}$").matches(it) } ?: ""
            for (p in pairs ?: emptyList()) {
                val c = cleanPair(p.heard, p.meant, nm) ?: continue
                val k = c.heard + ">" + c.meant
                if (sent.has(k) || n >= DAILY_MAX) continue
                sent.addProperty(k, 1); n++
                val e = JsonObject(); e.addProperty("heard", c.heard); e.addProperty("meant", c.meant); e.addProperty("ok", ok); e.addProperty("lang", lang); out.add(e)
            }
            st.addProperty("sentToday", n); save(st)
            if (out.size() == 0) return 0
            val body = JsonObject(); body.addProperty("device", deviceId()); body.add("pairs", out)
            runCatching { hooks.send(body.toString()) }
            return out.size()
        }

        // ---- voice (same lines as web)
        private val RE_ON = Regex("^(?:(?:please )?(?:help ain shop|help ayin shop|help the app) understand (?:my )?accents?|(?:turn on|switch on|start) (?:accent help|sharing (?:my )?word fixes|word fix sharing)|share (?:my )?word fixes|send (?:my )?word fixes)$")
        private val RE_OFF = Regex("^(?:(?:turn off|switch off|stop) (?:accent help|sharing (?:my )?word fixes|word fix sharing)|(?:stop|dont|do not) (?:share|send|sending|sharing) (?:my )?word fixes|accent help off)$")
        private val RE_LIST = Regex("^(?:what words (?:have you learned|did you learn|do you fix(?: for me)?|are you fixing)|which words (?:have you learned|do you fix(?: for me)?)|read (?:me )?(?:my )?(?:word fixes|learned words))$")
        private val RE_STATUS = Regex("^(?:is accent help on|am i sharing (?:my )?word fixes|are (?:my )?word fixes shared)$")
        private fun strip(t: String) = t.replaceFirst(Regex("^(?:(?:ok|okay|hey|ain shop|ayin shop|so|and) )+"), "").replaceFirst(Regex("(?: please| thanks| thank you)+$"), "").trim()
        fun askPending(): Boolean = asking != 0L && hooks.now() - asking < ASK_MS

        fun listLine(words: List<ProfileMemory.Word>): String {
            if (!hooks.memoryOn()) return "Memory is off, so I am not learning your words. Say \"turn on memory\" if you want me to."
            if (words.isEmpty()) return "I have not learned any of your words yet."
            val learned = words.count { it.how == "silent" }
            return "Words I fix for you: " + words.takeLast(8).joinToString(", ") { it.heard + " means " + it.meant } + "." +
                (if (learned > 0) " $learned of them I learned by myself." else "") + " To remove one, say forget the word, and the word."
        }
        data class Said(val id: String, val line: String)
        /** yesNo: ProfileMemory's yes/no reader; words: his saved word list. */
        fun command(raw: String?, yesNo: (String) -> String?, words: () -> List<ProfileMemory.Word>): Said? {
            val t = strip(norm(raw)); if (t.isEmpty()) return null
            if (askPending()) {
                val yn = yesNo(t)
                if (yn != null) {
                    asking = 0; setShare(yn == "yes")
                    return Said("share-$yn", if (yn == "yes") "Thanks. I'll send word fixes only — never your voice, name or anything personal. Say \"stop sharing word fixes\" to turn it off." else "Okay, nothing is sent.")
                }
                asking = 0
            }
            if (RE_ON.matches(t)) { if (shareOn()) return Said("share-on", "Accent help is already on."); asking = hooks.now(); return Said("share-ask", ASK_LINE) }
            if (RE_OFF.matches(t)) { setShare(false); return Said("share-off", "Okay, I stopped sending word fixes.") }
            if (RE_STATUS.matches(t)) return Said("share-status", if (shareOn()) "Yes, accent help is on: I send anonymous word fixes, no voice, no personal info." else "No, accent help is off. Nothing is sent.")
            if (RE_LIST.matches(t)) return Said("words", listLine(words()))
            return null
        }
    }
}
