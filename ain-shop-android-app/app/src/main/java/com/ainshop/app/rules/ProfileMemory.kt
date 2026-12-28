package com.ainshop.app.rules

import com.ainshop.app.live.KeyValue
import com.google.gson.JsonArray
import com.google.gson.JsonObject
import com.google.gson.JsonParser

/**
 * "Remember me": personal memory ON THIS PHONE, with his yes (Dec 24, 2026).
 * Android port of web profilememory.js. The pure parts (parse, yesNo, correctionPair,
 * rank, aiRule, readBackLine) give exactly the web answers. The parity fixture
 * parity/memory.json is made by running the real web JS.
 *
 * One question, asked once: "May I remember things about you …?" yes = memory on,
 * no = memory off (never asked again; he can say "turn on memory"). Saved in its own
 * phone-only prefs under "bain:profile". This file makes no network calls. "Delete my data" clears
 * it. "Delete my memory" clears just the memory, after a yes. Brands, stores and sizes
 * are SOFT preferences: results are re-ordered, never hidden.
 */
object ProfileMemory {
    const val KEY = "bain:profile"
    /** test 138 round 2: memory is on unless he said no (web profilememory.js DEFAULT_CONSENT). */
    const val DEFAULT_CONSENT = "yes"
    const val TOLD_KEY = "bain:profile:told"
    const val DEFAULT_NOTE = "Memory is on, on this phone only. Say \"memory off\" any time to stop."
    const val ASK_LINE = "May I remember things about you, like your sizes, brands and stores, and words I get wrong? It stays on this phone, and I'd use it to help your searches. Yes or no?"
    const val MAX_BRANDS = 20; const val MAX_AVOID = 20; const val MAX_WORDS = 40; const val MAX_BUYS = 50; const val MAX_NOTES = 30; const val MAX_HEARD = 50
    const val ASK_MS = 120_000L

    data class Brand(val name: String, val like: Boolean, val at: Long = 0)
    data class Named(val name: String, val at: Long = 0)
    data class Word(val heard: String, val meant: String, val at: Long = 0, val how: String = "")
    data class Buy(val item: String, val at: Long = 0)
    data class Note(val text: String, val at: Long = 0)
    data class State(
        val consent: String? = null, val at: Long = 0,
        val brands: List<Brand> = emptyList(), val avoid: List<Named> = emptyList(), val words: List<Word> = emptyList(),
        val buys: List<Buy> = emptyList(), val notes: List<Note> = emptyList(), val heard: List<Note> = emptyList(),
    )
    data class Extras(
        val name: String? = null, val sizes: Map<String, String> = emptyMap(), val favorites: List<String> = emptyList(),
        val excluded: List<String> = emptyList(), val voice: String = "", val listCount: Int = 0,
    )
    data class Used(val name: String, val how: String)
    data class Ranked<T>(val list: List<T>, val used: List<Used>)

    // ---------------------------------------------------------------- words
    fun norm(s: String?): String = (s ?: "").lowercase().replace(Regex("[\u2019\u2018`]"), "'").replace("'", "")
        .replace(Regex("[^a-z0-9$. \u0590-\u05ff]+"), " ").replace(Regex("\\s+"), " ").trim()
    private val LEAD = Regex("^(?:(?:please|ok|okay|hey|ain shop|ayin shop|so|and|also|oh) )+")
    private val TAIL = Regex("(?: please| thanks| thank you)+$")
    private fun strip(t: String): String = t.replace(LEAD, "").replace(TAIL, "").trim()
    private fun cleanVal(v: String?): String = (v ?: "").replace(Regex("^(?:the|a|an|some|that) "), "")
        .replace(Regex(" (?:today|yesterday|this morning|please|too|as well)$"), "").trim()
    fun title(s: String?): String = (s ?: "").split(" ").joinToString(" ") { w -> if (w.isEmpty()) w else w.substring(0, 1).uppercase() + w.substring(1) }
    fun joinList(a0: List<String>): String {
        val a = a0.filter { it.isNotEmpty() }
        return when { a.size <= 1 -> a.joinToString(""); a.size == 2 -> a[0] + " and " + a[1]; else -> a.dropLast(1).joinToString(", ") + " and " + a.last() }
    }

    // ---------------------------------------------------------------- pure: what the words are
    private val YES = Regex("^(?:yes|yeah|yep|yup|sure|ok|okay|yes please|go ahead|of course|please do|that s fine|thats fine|fine|yes you can|you can|alright|all right)$")
    private val NO = Regex("^(?:no|nope|nah|no thanks|no thank you|dont|do not|not now|never|no dont|no you cant|please dont)$")
    fun yesNo(text: String?): String? { val t = strip(norm(text)); return if (YES.matches(t)) "yes" else if (NO.matches(t)) "no" else null }

    private fun rx(vararg p: String) = p.map { Regex(it) }
    private val ON = rx("^(?:turn on|switch on|start|enable) (?:the |your |my )?memory$", "^(?:turn|switch) (?:the )?memory (?:back )?on$", "^memory on$", "^(?:you can |please )?remember me$", "^you can remember (?:things|things about me|me)$")
    private val OFF = rx("^(?:turn off|switch off|stop|disable) (?:the |your |my )?memory$", "^(?:turn|switch) (?:the )?memory off$", "^memory off$", "^stop remembering(?: me| things| things about me)?$", "^(?:dont|do not) remember (?:me|anything|things)(?: about me)?$")
    private val READBACK = rx("^what (?:do|did) you (?:remember|know|have saved|keep) about me$", "^what do you remember$", "^what have you (?:remembered|saved|kept)(?: about me)?$", "^(?:tell me|read me|say) what you remember(?: about me)?$", "^what s in (?:your|my) memory$", "^whats in (?:your|my) memory$", "^what is in (?:your|my) memory$", "^is (?:my )?memory on$")
    private val WIPE = rx("^(?:delete|erase|clear|wipe|reset) (?:all )?(?:of )?my memory$", "^(?:delete|erase|clear|wipe|reset) (?:your|the) memory(?: of me| about me)?$", "^forget everything(?: about me| you know about me| you remember)?$", "^forget all about me$")
    private val HEARD_READ = rx("^what did you (?:just )?hear(?: me say)?$", "^(?:read me |tell me |say )?what you heard$", "^what have you heard$", "^what did i say$")
    private val HEARD_WIPE = rx("^(?:delete|erase|clear|forget) what you heard$", "^(?:delete|erase|clear) (?:the )?(?:heard|hearing) (?:list|record|log)$", "^(?:delete|erase|clear|forget) what you ve heard$")
    private val WHY = rx("^did you use my memory$", "^did (?:my )?memory (?:change|affect) (?:that|this|the search|these results|the results)$", "^why these results$", "^why did you (?:put|show|read) (?:that|those|these|this|it) first$", "^did you use what you remember$")
    private fun List<Regex>.hit(t: String) = any { it.containsMatchIn(t) }
    private const val SIZE_KINDS = "(shirt|shirts|pants|shoe|shoes|jacket|jackets|hat|hats|dress|dresses|skirt|skirts|sneakers|boots)"
    private val NOT_FORGET = Regex("^(?:my )?(?:location|zip|zip code|history|data|account|name|sizes?|(?:shirt|pants|shoe|shoes|jacket|hat|dress|skirt) size|favorites?|favourites?|favorite stores?|list|shopping list|wake word|price limit|it|this|number \\d+|item \\d+|number [a-z]+|item [a-z]+)$")
    private val FORGET = Regex("^forget (?:that )?(?:i like |i love |i prefer |i dont like |i do not like |i hate |i bought |the word |my brand |about )?(.+)$")
    private val BOUGHT = Regex("^i (?:just |already )?(?:bought|purchased) (.+)$")
    private val VAGUE = Regex("^(?:it|this|that|one|them|something|stuff|things)$")
    private val REMEMBER = Regex("^remember (?:that )?(.+)$")
    private val WATCH = Regex("^(?:this|that|it|these|those|this one|that one|this item|that item|this product|the item|the second one|the first one|number \\d+|item \\d+)$")
    private val LOOKING = Regex("^(?:im|i am) looking for(?![a-z0-9_])")
    private val TO = Regex("^to(?![a-z0-9_])")
    private val QWORD = Regex("^(?:where|which|what|how)(?![a-z0-9_])")
    private val R_NAME = Regex("^my name is ([a-z\u0590-\u05ff'-]+)$")
    private val R_SIZE1 = Regex("^my $SIZE_KINDS size is (.+)$")
    private val R_SIZE2 = Regex("^my size (?:in|for) $SIZE_KINDS is (.+)$")
    private val R_WEAR = Regex("^i (?:wear|take) (?:a )?(?:size )?(.+?) (?:in )?$SIZE_KINDS$")
    private val R_WORD1 = Regex("^when i say (.+?) i mean (.+)$")
    private val R_WORD2 = Regex("^(.+?) means (.+)$")
    private val R_DIS1 = Regex("^i (?:dont|do not) (?:like|want|use|buy) (.+)$")
    private val R_DIS2 = Regex("^i (?:hate|avoid|dislike) (.+)$")
    private val R_LIKE1 = Regex("^i (?:like|love|prefer|always buy|usually buy|really like) (.+)$")
    private val R_LIKE2 = Regex("^my favou?rite (?:brand|store) is (.+)$")

    /** null or a map with "kind" (on off readback wipe heard_read heard_wipe why forget bought
     *  remember_name remember_size remember_like remember_dislike remember_word remember_buy remember_note). */
    fun parse(text: String?): Map<String, String>? {
        val t = strip(norm(text))
        if (t.isEmpty() || t.length > 140) return null
        if (ON.hit(t)) return mapOf("kind" to "on")
        if (OFF.hit(t)) return mapOf("kind" to "off")
        if (READBACK.hit(t)) return mapOf("kind" to "readback")
        if (WIPE.hit(t)) return mapOf("kind" to "wipe")
        if (HEARD_WIPE.hit(t)) return mapOf("kind" to "heard_wipe")
        if (HEARD_READ.hit(t)) return mapOf("kind" to "heard_read")
        if (WHY.hit(t)) return mapOf("kind" to "why")
        FORGET.find(t)?.let { fm ->
            val what = cleanVal(fm.groupValues[1])
            if (what.isEmpty() || NOT_FORGET.matches(what) || NOT_FORGET.matches(fm.groupValues[1])) return null
            return mapOf("kind" to "forget", "what" to if (what == "that" || what == "last one" || what == "the last one") "last" else what)
        }
        BOUGHT.find(t)?.let { bm ->
            val bi = cleanVal(bm.groupValues[1])
            return if (bi.isNotEmpty() && !VAGUE.matches(bi)) mapOf("kind" to "bought", "item" to bi) else null
        }
        val rm = REMEMBER.find(t) ?: return null
        val r = rm.groupValues[1].trim()
        if (WATCH.matches(r) || LOOKING.containsMatchIn(r) || TO.containsMatchIn(r) || QWORD.containsMatchIn(r)) return null
        R_NAME.find(r)?.let { return mapOf("kind" to "remember_name", "name" to it.groupValues[1]) }
        (R_SIZE1.find(r) ?: R_SIZE2.find(r))?.let { return mapOf("kind" to "remember_size", "size_kind" to it.groupValues[1], "value" to sizeVal(it.groupValues[2])) }
        R_WEAR.find(r)?.let { return mapOf("kind" to "remember_size", "size_kind" to it.groupValues[2], "value" to sizeVal(it.groupValues[1])) }
        (R_WORD1.find(r) ?: R_WORD2.find(r))?.let {
            val h = cleanVal(it.groupValues[1]); val mm = cleanVal(it.groupValues[2])
            return if (h.isNotEmpty() && mm.isNotEmpty() && h != mm) mapOf("kind" to "remember_word", "heard" to h, "meant" to mm) else null
        }
        BOUGHT.find(r)?.let { val b2 = cleanVal(it.groupValues[1]); return if (b2.isNotEmpty()) mapOf("kind" to "remember_buy", "item" to b2) else null }
        (R_DIS1.find(r) ?: R_DIS2.find(r))?.let { val d = cleanVal(it.groupValues[1]); return if (d.isNotEmpty()) mapOf("kind" to "remember_dislike", "name" to d) else null }
        (R_LIKE1.find(r) ?: R_LIKE2.find(r))?.let { val l = cleanVal(it.groupValues[1]); return if (l.isNotEmpty()) mapOf("kind" to "remember_like", "name" to l) else null }
        if (r.length < 3) return null
        return mapOf("kind" to "remember_note", "text" to r.take(120))
    }
    private fun sizeVal(v: String): String {
        var s = cleanVal(v)
        val n = Hearing.numbers("size $s"); if (n.changes.isNotEmpty()) s = n.text.replace(Regex("^size "), "")
        return s.take(16)
    }

    /** "no, I said Sam Edelman" right after "sam edleman boots": the words that only SOUND different. */
    fun correctionPair(prev: String?, corr: String?): Word? {
        val a = norm(prev).split(" ").filter { it.isNotEmpty() }; val b = norm(corr).split(" ").filter { it.isNotEmpty() }
        if (a.isEmpty() || b.isEmpty()) return null
        var i = 0; while (i < a.size && i < b.size && a[i] == b[i]) i++
        var ea = a.size; var eb = b.size; while (ea > i && eb > i && a[ea - 1] == b[eb - 1]) { ea--; eb-- }
        val da = a.subList(i, ea); val db = b.subList(i, eb)
        if (da.isEmpty() || db.isEmpty() || da.size > 3 || db.size > 3) return null
        val ja = da.joinToString(""); val jb = db.joinToString("")
        if (ja == jb || ja.length < 3) return null
        if (ja.any { it.isDigit() && it < '\u0080' } || jb.any { it.isDigit() && it < '\u0080' }) return null
        if (da.all { Hearing.isKnown(it) }) return null
        val close = ja[0] == jb[0] && Hearing.editDistance(ja, jb) <= maxOf(2, Math.ceil(jb.length * 0.5).toInt())
        if (!close) return null
        return Word(da.joinToString(" "), db.joinToString(" "))
    }

    private fun hasWord(hay: String?, needle: String?): Boolean { val h = " " + norm(hay) + " "; val n = norm(needle); return n.isNotEmpty() && h.contains(" $n ") }

    /** Soft order: liked brands first, disliked brands / stores last. Nothing is ever removed. */
    fun <T> rank(items: List<T>, state: State?, titleOf: (T) -> String, storeOf: (T) -> String): Ranked<T> {
        val list = items.toList(); val used = ArrayList<Used>(); val seen = HashSet<String>()
        val likes = (state?.brands ?: emptyList()).filter { it.like }.map { it.name }
        val dis = (state?.brands ?: emptyList()).filter { !it.like }.map { it.name } + (state?.avoid ?: emptyList()).map { it.name }
        if (list.isEmpty() || (likes.isEmpty() && dis.isEmpty())) return Ranked(list, used)
        data class S<T>(val p: T, val sc: Int, val idx: Int)
        val scored = list.mapIndexed { idx, p ->
            var sc = 0; val t = titleOf(p); val st = storeOf(p)
            likes.forEach { n -> if (hasWord(t, n)) { sc += 2; if (seen.add("f$n")) used.add(Used(n, "first")) } }
            dis.forEach { n -> if (hasWord(t, n) || hasWord(st, n)) { sc -= 2; if (seen.add("l$n")) used.add(Used(n, "last")) } }
            S(p, sc, idx)
        }.sortedWith(compareBy<S<T>>({ -it.sc }, { it.idx }))
        val moved = scored.withIndex().any { (k, x) -> x.idx != k }
        return Ranked(scored.map { it.p }, if (moved) used else emptyList())
    }

    private fun sizesText(sz: Map<String, String>) = sz.entries.joinToString(", ") { it.key + " " + it.value }

    /** The instruction section for the voice assistant: personal facts ONLY with his yes. */
    fun aiRule(state0: State?, extras0: Extras?): String {
        val state = state0 ?: State(); val extras = extras0 ?: Extras()
        if (state.consent != "yes") return "MEMORY: the person has not said yes to memory (or turned it off), so nothing personal from this phone is shared with you. Never claim to remember things about them. \"Remember …\", \"what do you remember about me\", \"forget …\" and \"delete my memory\" are handled by the phone itself; if they ask, the phone answers."
        val p = ArrayList<String>()
        val likes = state.brands.filter { it.like }.map { title(it.name) }
        val dis = state.brands.filter { !it.like }.map { title(it.name) } + state.avoid.map { title(it.name) }
        if (extras.sizes.isNotEmpty()) p.add("sizes: " + sizesText(extras.sizes))
        if (likes.isNotEmpty()) p.add("brands they like: " + likes.joinToString(", "))
        if (extras.favorites.isNotEmpty()) p.add("stores they like: " + extras.favorites.joinToString(", "))
        if (dis.isNotEmpty()) p.add("brands or stores they do not like: " + dis.joinToString(", "))
        if (state.words.isNotEmpty()) p.add("their own words (when the written words say the first, they meant the second): " + state.words.takeLast(12).joinToString("; ") { "\"" + it.heard + "\" = \"" + it.meant + "\"" })
        if (state.buys.isNotEmpty()) p.add("things they told you they bought: " + state.buys.takeLast(6).joinToString(", ") { it.item })
        if (state.notes.isNotEmpty()) p.add("notes they asked you to remember: " + state.notes.takeLast(6).joinToString("; ") { it.text })
        return "MEMORY (the person said yes; saved on their phone, shared with you only to help them now): " + (if (p.isNotEmpty()) p.joinToString(". ") + "." else "nothing saved yet.") +
            " Use memory as a SOFT preference only: put liked brands and stores first when they fit, mention a disliked one last, and NEVER hide, drop or refuse other results because of memory; never search only one brand unless they ask. Add a saved size to clothing and shoe searches as a preference. If they ask whether memory changed a search, say exactly which saved thing you used, or that it did not. \"Remember …\", \"what do you remember about me\", \"forget …\" and \"delete my memory\" are done by the phone itself; just acknowledge briefly."
    }

    /** What "what do you remember about me" says. */
    fun readBackLine(state0: State?, extras0: Extras?): String {
        val state = state0 ?: State(); val extras = extras0 ?: Extras()
        val p = ArrayList<String>()
        p.add(when (state.consent) { "yes" -> "Memory is on."; "no" -> "Memory is off, so I am not saving anything new."; else -> "You have not said yes to memory yet, so I am not saving anything new." })
        if (!extras.name.isNullOrEmpty()) p.add("Your name is " + extras.name + ".")
        if (extras.sizes.isNotEmpty()) p.add("Your sizes: " + sizesText(extras.sizes) + ".")
        if (extras.favorites.isNotEmpty()) p.add("Stores you like: " + joinList(extras.favorites) + ".")
        if (extras.excluded.isNotEmpty()) p.add("Stores I never search: " + joinList(extras.excluded) + ".")
        val likes = state.brands.filter { it.like }.map { title(it.name) }
        val dis = state.brands.filter { !it.like }.map { title(it.name) } + state.avoid.map { title(it.name) }
        if (likes.isNotEmpty()) p.add("Brands you like: " + joinList(likes) + ".")
        if (dis.isNotEmpty()) p.add("You do not like: " + joinList(dis) + ".")
        if (state.words.isNotEmpty()) p.add("Words I fix for you: " + state.words.takeLast(5).joinToString(", ") { it.heard + " means " + it.meant } + ".")
        if (state.buys.isNotEmpty()) p.add("You told me you bought: " + joinList(state.buys.takeLast(5).reversed().map { it.item }) + ".")
        if (state.notes.isNotEmpty()) p.add("You asked me to remember: " + state.notes.takeLast(3).joinToString("; ") { it.text } + ".")
        if (extras.voice.isNotEmpty()) p.add("My voice: " + extras.voice + ".")
        if (extras.listCount != 0) p.add("Your shopping list has " + extras.listCount + " item" + (if (extras.listCount == 1) "" else "s") + ".")
        if (state.heard.isNotEmpty()) p.add("I keep the last " + state.heard.size + " thing" + (if (state.heard.size == 1) "" else "s") + " I heard, on this phone only.")
        if (p.size == 1) p.add("I do not remember anything about you yet.")
        p.add("It all stays on this phone. To remove one thing, say forget and the thing.")
        return p.joinToString(" ")
    }

    // ---------------------------------------------------------------- JSON (same shape as the web 'bain:profile')
    fun fromJson(raw: String?): State {
        val o = runCatching { JsonParser.parseString(raw ?: "null") }.getOrNull()
        if (o == null || !o.isJsonObject) return State()
        val j = o.asJsonObject
        fun arr(k: String): List<JsonObject> = (j.get(k)?.takeIf { it.isJsonArray }?.asJsonArray ?: JsonArray()).filter { it.isJsonObject }.map { it.asJsonObject }
        fun JsonObject.s(k: String): String = get(k)?.takeIf { it.isJsonPrimitive }?.asString ?: ""
        fun JsonObject.l(k: String): Long = runCatching { get(k)?.asLong ?: 0L }.getOrDefault(0L)
        val c = j.get("consent")?.takeIf { it.isJsonPrimitive }?.asString
        return State(
            consent = if (c == "yes" || c == "no") c else null, at = j.l("at"),
            brands = arr("brands").map { Brand(it.s("name"), it.get("like")?.let { x -> runCatching { x.asBoolean }.getOrDefault(false) } ?: false, it.l("at")) },
            avoid = arr("avoid").map { Named(it.s("name"), it.l("at")) },
            words = arr("words").map { Word(it.s("heard"), it.s("meant"), it.l("at"), it.s("how")) },
            buys = arr("buys").map { Buy(it.s("item"), it.l("at")) },
            notes = arr("notes").map { Note(it.s("text"), it.l("at")) },
            heard = arr("heard").map { Note(it.s("text"), it.l("at")) },
        )
    }
    fun toJson(s: State): String {
        val o = JsonObject(); o.addProperty("v", 1); if (s.consent == null) o.add("consent", com.google.gson.JsonNull.INSTANCE) else o.addProperty("consent", s.consent); o.addProperty("at", s.at)
        fun <T> put(k: String, l: List<T>, f: (T, JsonObject) -> Unit) { val a = JsonArray(); l.forEach { x -> val e = JsonObject(); f(x, e); a.add(e) }; o.add(k, a) }
        put("brands", s.brands) { b, e -> e.addProperty("name", b.name); e.addProperty("like", b.like); e.addProperty("at", b.at) }
        put("avoid", s.avoid) { b, e -> e.addProperty("name", b.name); e.addProperty("at", b.at) }
        put("words", s.words) { b, e -> e.addProperty("heard", b.heard); e.addProperty("meant", b.meant); e.addProperty("at", b.at); e.addProperty("how", b.how) }
        put("buys", s.buys) { b, e -> e.addProperty("item", b.item); e.addProperty("at", b.at) }
        put("notes", s.notes) { b, e -> e.addProperty("text", b.text); e.addProperty("at", b.at) }
        put("heard", s.heard) { b, e -> e.addProperty("text", b.text); e.addProperty("at", b.at) }
        return o.toString()
    }

    /** What the rest of the app provides (name, sizes, favorite stores, …). Memory reuses those; never a second copy. */
    interface Hooks {
        fun saveName(name: String): String? = null
        fun setSize(kind: String, value: String): Pair<String, String>? = null
        fun knownStore(name: String): String? = null
        fun isBrand(name: String): Boolean = false
        fun addFavorite(store: String): String? = null
        fun extras(): Extras = Extras()
        fun clearOthers() {}
        fun changed() {}
        fun now(): Long = System.currentTimeMillis()
    }

    /** The memory on this phone (same spoken lines as web profilememory.js). */
    class Store(private val kv: KeyValue, private val hooks: Hooks = object : Hooks {}) {
        private var pending: Map<String, String>? = null; private var pendingSet = false; private var pendingAt = 0L
        private var pendingWipe = 0L
        private var lastSaved: Pair<String, String>? = null
        private var lastUse: List<Used>? = null

        // test 138 round 2 (Nati, Dec 27: "Make everything on, memory not only test, live too."): memory is ON unless
        // he turned it off — same as web profilememory.js. The stored consent keeps only HIS answer (null = never
        // answered); load() reports the effective value; only setConsent() writes his answer, so "memory off" stays off.
        fun rawConsent(): String? = fromJson(kv.get(KEY)).consent
        fun byDefault(): Boolean = rawConsent() == null
        fun load(): State { val s = fromJson(kv.get(KEY)); return if (s.consent == null) s.copy(consent = DEFAULT_CONSENT) else s }
        private fun save(s: State, explicit: Boolean = false) = kv.put(KEY, toJson(if (explicit) s else s.copy(consent = rawConsent())))
        fun consent(): String? = load().consent
        fun on(): Boolean = consent() == "yes"
        fun setConsent(v: String?): String? { val c = if (v == "yes" || v == "no") v else null; save(load().copy(consent = c, at = hooks.now()), explicit = true); hooks.changed(); return consent() }
        /** One short line, once per phone, the first time memory saves something while it is on by default. */
        fun defaultNote(): String {
            if (!byDefault() || kv.get(TOLD_KEY) != null) return ""
            kv.put(TOLD_KEY, "1"); return DEFAULT_NOTE
        }

        private fun <T> upsert(list: List<T>, key: (T) -> String, entry: T, max: Int): List<T> {
            val k = norm(key(entry)); val out = list.filter { norm(key(it)) != k }.toMutableList(); out.add(entry)
            while (out.size > max) out.removeAt(0); return out
        }
        fun apply(cmd: Map<String, String>): String {
            val o = load(); val now = hooks.now()
            when (cmd["kind"]) {
                "remember_name" -> { val c = hooks.saveName(cmd["name"] ?: ""); return if (c != null) "Got it, I'll call you $c. Your name stays on this phone only." else "I didn't catch the name. Say: my name is, and your first name." }
                "remember_size" -> { val r = hooks.setSize(cmd["size_kind"] ?: "", cmd["value"] ?: ""); return if (r != null) "Saved: your ${r.first} size is ${r.second}." else "I didn't catch that size." }
                "remember_like" -> {
                    val name = cmd["name"] ?: ""
                    val st = if (!hooks.isBrand(name)) hooks.knownStore(name) else null
                    if (st != null) { lastSaved = null; return hooks.addFavorite(st) ?: "" }
                    save(o.copy(brands = upsert(o.brands, { it.name }, Brand(name, true, now), MAX_BRANDS), avoid = o.avoid.filter { norm(it.name) != norm(name) }))
                    lastSaved = "brands" to name
                    return "Got it, you like ${title(name)}. I'll put it first when it fits, and still show everything else."
                }
                "remember_dislike" -> {
                    val name = cmd["name"] ?: ""; val st2 = hooks.knownStore(name)
                    if (st2 != null) { save(o.copy(avoid = upsert(o.avoid, { it.name }, Named(st2, now), MAX_AVOID))); lastSaved = "avoid" to st2 }
                    else { save(o.copy(brands = upsert(o.brands, { it.name }, Brand(name, false, now), MAX_BRANDS))); lastSaved = "brands" to name }
                    return "Got it, you don't like ${title(st2 ?: name)}. I'll put it last, but I won't hide it." + (if (st2 != null) " If you never want it searched at all, you can tell me to exclude it." else "")
                }
                "remember_word" -> {
                    val h = cmd["heard"] ?: ""; val m = cmd["meant"] ?: ""
                    save(o.copy(words = upsert(o.words, { it.heard }, Word(h, m, now, "told"), MAX_WORDS))); lastSaved = "words" to h
                    return "Got it. When I hear $h, I'll take it as $m."
                }
                "remember_buy", "bought" -> {
                    val it0 = cmd["item"] ?: ""; save(o.copy(buys = (o.buys + Buy(it0, now)).takeLast(MAX_BUYS))); lastSaved = "buys" to it0
                    return "Got it, you bought $it0."
                }
                "remember_note" -> {
                    val t = cmd["text"] ?: ""; save(o.copy(notes = upsert(o.notes, { it.text }, Note(t, now), MAX_NOTES))); lastSaved = "notes" to t
                    return "Got it, I'll remember that."
                }
            }
            return ""
        }
        fun forget(what0: String): List<String>? {
            val o = load(); val gone = ArrayList<String>()
            val what = if (what0 == "last") (lastSaved?.second ?: return null) else what0
            val w = norm(what)
            fun hit(x: String) = norm(x) == w || (x.isNotEmpty() && hasWord(x, w) && w.length >= 3)
            val brands = o.brands.filter { if (hit(it.name)) { gone.add(it.name); false } else true }
            val avoid = o.avoid.filter { if (hit(it.name)) { gone.add(it.name); false } else true }
            var words = o.words.filter { if (hit(it.heard)) { gone.add(it.heard); false } else true }
            val buys = o.buys.filter { if (hit(it.item)) { gone.add(it.item); false } else true }
            val notes = o.notes.filter { if (hit(it.text)) { gone.add(it.text); false } else true }
            if (gone.isEmpty()) words = words.filter { if (norm(it.meant) == w) { gone.add(it.heard); false } else true }
            if (gone.isEmpty()) return null
            save(o.copy(brands = brands, avoid = avoid, words = words, buys = buys, notes = notes)); lastSaved = null
            return gone
        }
        fun wipe() { save(State()); lastSaved = null; lastUse = null; hooks.clearOthers(); hooks.changed() }

        // ---- the "what she heard" record (phone only, memory on only)
        fun noteHeard(text: String?): Boolean {
            if (!on()) return false
            val t = (text ?: "").replace(Regex("\\s+"), " ").trim().take(160); if (t.isEmpty()) return false
            val o = load(); save(o.copy(heard = (o.heard + Note(t, hooks.now())).takeLast(MAX_HEARD))); return true
        }
        fun heardLine(): String {
            val h = load().heard
            if (h.isEmpty()) return if (on()) "I haven't kept anything I heard yet." else "I don't keep what I hear unless memory is on."
            return "The last things I heard, newest first: " + h.takeLast(5).reversed().joinToString(". ") { it.text } + "."
        }
        fun heardClear(): Int { val o = load(); val n = o.heard.size; save(o.copy(heard = emptyList())); return n }

        // ---- using memory
        fun <T> rankResults(items: List<T>, titleOf: (T) -> String, storeOf: (T) -> String): List<T> {
            if (!on()) { lastUse = emptyList(); return items }
            val r = rank(items, load(), titleOf, storeOf); lastUse = r.used; return r.list
        }
        fun whyLine(): String {
            if (!on()) return "No. Memory is off, so I didn't use anything about you."
            val u = lastUse; if (u.isNullOrEmpty()) return "No, nothing you asked me to remember changed those results."
            val f = u.filter { it.how == "first" }.map { title(it.name) }; val l = u.filter { it.how == "last" }.map { title(it.name) }
            return "Yes. " + (if (f.isNotEmpty()) "I put ${joinList(f)} first, because you like ${if (f.size > 1) "them" else "it"}. " else "") +
                (if (l.isNotEmpty()) "I put ${joinList(l)} last, because you don't like ${if (l.size > 1) "them" else "it"}. " else "") + "Nothing was hidden."
        }
        fun fixHeard(text: String?): Hearing.Fixed =
            if (!on()) Hearing.Fixed((text ?: "").trim(), emptyList()) else Hearing.personalFix(text, load().words.map { Hearing.Word(it.heard, it.meant) })
        fun hintWords(): List<String> { if (!on()) return emptyList(); val o = load(); return (o.words.map { it.meant } + o.brands.filter { it.like }.map { title(it.name) }).takeLast(20) }
        fun noteCorrection(prev: String?, corr: String?): Word? {
            if (!on()) return null
            val p = correctionPair(prev, corr) ?: return null
            val o = load(); save(o.copy(words = upsert(o.words, { it.heard }, Word(p.heard, p.meant, hooks.now(), "said"), MAX_WORDS))); return p
        }
        /** test 137 silent learning (same as web learnWord): memory on only; never replaces a word she was told or that was said; at the cap drops the oldest silent word, else skips. */
        fun learnWord(heard: String?, meant: String?): Word? {
            if (!on()) return null
            val h = norm(heard); val m = norm(meant); if (h.isEmpty() || m.isEmpty() || h == m) return null
            val o = load(); val words = o.words.toMutableList()
            val i = words.indexOfFirst { norm(it.heard) == h }
            if (i >= 0) { if (words[i].how != "silent") return null; words.removeAt(i) }
            if (words.size >= MAX_WORDS) { val k = words.indexOfFirst { it.how == "silent" }; if (k < 0) return null; words.removeAt(k) }
            val w = Word(h, m, hooks.now(), "silent"); words.add(w); save(o.copy(words = words)); return w
        }
        fun noteBought(item: String?): Boolean {
            if (!on()) return false
            val it0 = cleanVal(norm(item)); if (it0.isEmpty()) return false
            val o = load(); save(o.copy(buys = (o.buys + Buy(it0, hooks.now())).takeLast(MAX_BUYS))); return true
        }
        fun rule(): String = aiRule(load(), hooks.extras())

        // ---- the yes/no question (asked once)
        private fun askConsent(cmd: Map<String, String>?): String { pending = cmd; pendingSet = true; pendingAt = hooks.now(); return ASK_LINE }
        fun askPending(): Boolean = pendingSet && hooks.now() - pendingAt < ASK_MS
        fun wipePending(): Boolean = pendingWipe != 0L && hooks.now() - pendingWipe < ASK_MS
        fun answer(yn: String): String {
            val p = pending; pending = null; pendingSet = false
            if (yn == "yes") { setConsent("yes"); val l = if (p != null) apply(p) else ""; return "Thanks. I'll remember things on this phone." + (if (l.isNotEmpty()) " $l" else "") }
            setConsent("no"); return "Okay, memory stays off. I won't save anything about you or share it."
        }
        private fun withConsent(cmd: Map<String, String>): String = when (consent()) {
            "yes" -> apply(cmd).let { l -> val dn = if (l.isNotEmpty()) defaultNote() else ""; if (dn.isNotEmpty()) "$l $dn" else l }
            "no" -> "Memory is off, so I didn't save that. You can switch memory back on any time."
            else -> askConsent(cmd)
        }
        /** A size was just saved ("my shoe size is 10"): ask the memory question once, if never asked. */
        fun afterSizeSaved(): String = if (consent() == null && !askPending()) askConsent(null) else ""

        /** Runs FIRST, before every other command: only his yes / no to an open memory question. Returns the line to say, or null. */
        fun answerOnly(raw: String?): String? {
            if (wipePending()) {
                val yw = yesNo(raw)
                if (yw != null) { pendingWipe = 0; return if (yw == "yes") { wipe(); "Done. I deleted my memory of you from this phone." } else "Okay, I kept everything." }
            }
            if (!askPending()) return null
            val yn = yesNo(raw) ?: return null
            return answer(yn)
        }
        /** The memory voice commands. Returns the line to say ("" = handled, nothing to say), or null = not a memory command. */
        fun command(raw: String?): String? {
            val text = (raw ?: "").trim(); if (text.isEmpty()) return null
            if (askPending()) { val yn = yesNo(text); if (yn != null) return answer(yn); pending = null; pendingSet = false }
            val c = parse(text) ?: return null
            return when (c["kind"]) {
                "on" -> if (on()) "Memory is already on." else { setConsent("yes"); "Okay, memory is on. I'll remember what you tell me, on this phone only." }
                "off" -> { setConsent("no"); "Okay, memory is off. I won't save anything new or share it. What I saved stays on this phone until you ask me to delete it." }
                "readback" -> readBackLine(load(), hooks.extras())
                "why" -> whyLine()
                "heard_read" -> heardLine()
                "heard_wipe" -> if (heardClear() > 0) "Done. I deleted what I heard from this phone." else "There was nothing to delete."
                "wipe" -> { pendingWipe = hooks.now(); WIPE_QUESTION + " Yes or no?" }
                "forget" -> forget(c["what"] ?: "")?.let { "Done, I forgot ${joinList(it)}." }
                "bought" -> if (consent() == "no") null else withConsent(c)
                else -> withConsent(c)
            }
        }
    }
    const val WIPE_QUESTION = "Delete my memory of you? That is your name, sizes, favorite stores, brands, word fixes, what you told me you bought, notes and what I heard. Your lists and settings stay."
}
