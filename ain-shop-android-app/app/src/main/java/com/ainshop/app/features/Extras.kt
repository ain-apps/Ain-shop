package com.ainshop.app.features

import com.ainshop.app.data.HistoryEntry
import com.ainshop.app.data.ListItem
import com.ainshop.app.data.Product
import com.google.gson.Gson
import com.google.gson.JsonObject
import com.google.gson.reflect.TypeToken
import java.util.Calendar
import java.util.Locale

// AIN Shop — the iPhone/website features Android was missing (Dec 23, 2026,
// parity rows 57–73). A line-for-line port of the web modules, same words
// and same rules, so the three apps behave the same:
//   my cart / all my carts ........ stores.js cartsSentence (i18n en lines)
//   family list ................... buywalk.js readFamilyList / shareWith / syncShared /
//                                   shareMembers + sharelist.js (server /api/share/*)
//   weekly shop, every two weeks .. buywalk.js usualBasket / startWeeklyShop /
//                                   scheduleRebuy / listSchedules / cancelSchedule
//   voice reminders ............... reminders.js (parseWhen / command / dueLine)
//   recipe to cart ................ buywalk.js setPendingRecipe / confirmPending('recipe')
//   gift finder ................... buywalk.js startGift / handleGiftAnswer / giftPick
//   find a cheaper one ............ buywalk.js cheaperOne
//   spent this month .............. buywalk.js spending / spendingTotals
//   savings tally ................. savings.js
//   follow a brand ................ buywalk.js followBrand / checkBrandWatches
//   read my receipt ............... buywalk.js readReceipt / receiptResult
//   kosher symbol reader .......... koshersymbols.js (report-only, never a verdict)
//   email us feedback by voice .... turntalk.js feedback flow (POST /api/feedback)
//   first-run tour / replay ....... tour.js
//   rating ask after a good shop .. ratings.js (Google Play instead of the App Store)
//   wake word on/off .............. wakeword.js (foreground only, honest limits)
// RULES kept from the web: nothing invented (prices only from real results /
// what this phone saw), nothing added without his yes, the family list only
// by his choice, every step spoken, a new request always wins over a
// question, nothing opens a store page here (buying stays behind the buy
// read-back in AppViewModel). Pure: no Android classes, so it runs in unit
// tests with a fake host.

interface ExtrasHost {
    fun say(line: String)
    fun results(): List<Product>
    fun lastQuery(): String
    /** A fresh product search (the same /api/shop/search); null = failed. */
    fun search(query: String, maxPrice: Double?, done: (List<Product>?) -> Unit)
    fun listItems(): List<ListItem>
    fun addToList(p: Product)
    fun history(): List<HistoryEntry>
    /** "Buy them one by one" on his own list (the existing Android walk). */
    fun startWalk()
    /** Opens the camera; the photo comes back through Extras.receiptResult. */
    fun openReceiptCamera(): Boolean
    /** The phone's share sheet (text + link) — the app never sends by itself. */
    fun shareLink(text: String, url: String)
    /** POST JSON to the AIN Shop server; done(null) = offline / failed. */
    fun post(path: String, body: JsonObject, done: (JsonObject?) -> Unit)
    fun userName(): String
    fun openUrl(url: String)
    fun now(): Long
    fun get(key: String): String?
    fun put(key: String, value: String?)
    /** Wake word listening on/off; returns false when it cannot run here. */
    fun setWake(on: Boolean): Boolean
    fun wakeSupported(): Boolean
    fun siteOrigin(): String
    /** Stop her voice at once (tour skip). */
    fun stopSpeaking() {}
}

class Extras(private val host: ExtrasHost) {
    companion object {
        const val FEEDBACK_EMAIL = "ainshop.accessible@gmail.com"
        const val REVIEW_URL = "https://play.google.com/store/apps/details?id=com.ainshop.app"
        const val ASK_AFTER_SHOPS = 3
        const val ASK_GAP_MS = 60L * 86_400_000L
        /** ratings.js line — Google Play instead of the App Store on Android (the only word that differs). */
        const val RATING_ASK = "Glad that worked. If AIN Shop helps you, would you rate it on Google Play? Say yes, or no and I will never ask again."
        val TOUR_LINES = listOf(
            "Welcome to AIN Shop! I'm here to help you shop by voice, made for blind and low-vision shoppers.",
            "Just tap the big Talk button and tell me what you'd like. For example: find me red shoes.",
            "I'll check the stores and read you the top three, with prices. Say \"more\" to hear the rest.",
            "Say a number to hear more about an item. Say \"buy it\" and I'll open the store's page, so you pay the store yourself. I never see your card.",
            "You can also say: show my list, take a picture, send feedback, or what can I say.",
            "That's it! Say \"skip\" any time to stop this tour, and \"show me how it works\" to hear it again.",
        )
        fun tourText() = TOUR_LINES.joinToString(" ")

        // keys (same names as the web's localStorage keys, on this phone only)
        const val K_SHARE = "bain:share"
        const val K_FAMILY = "bain:familylist"
        const val K_BRANDS = "bain:brandwatch"
        const val K_SCHEDULES = "bain:schedules"
        const val K_REMINDERS = "bain:reminders"
        const val K_SAVINGS = "bain:savings"
        const val K_RATINGS = "bain:ratings"
        const val K_TOUR_SEEN = "bain:tourSeen"
        const val K_TOUR_ON = "bain:tour"
        const val K_WAKE = "ain.wakeWord"
        const val K_FEEDBACK_PENDING = "bain:feedback-pending"
        const val K_BUYS = "bain:buycounts"

        private val gson = Gson()

        fun norm(s: String?): String = (s ?: "").lowercase(Locale.US).replace(Regex("[’‘]"), "'")
            .replace(Regex("[^a-z0-9\\s'-]"), " ").replace(Regex("\\s+"), " ").trim()
        private val STOP = setOf("the", "a", "an", "and", "for", "of", "with", "to", "my")
        fun wordsOf(s: String?): List<String> = norm(s).split(" ").filter { it.length > 2 && it !in STOP }
        fun money(p: Double?): String = if (p == null || p.isNaN() || p.isInfinite()) "" else "$" + String.format(Locale.US, "%.2f", p)
        fun shortName(title: String?, short: String? = null): String =
            ((short?.takeIf { it.isNotBlank() } ?: title?.takeIf { it.isNotBlank() } ?: "item").trim().take(60)).ifBlank { "item" }
        fun shortName(p: Product): String = p.spokenName(60)   // Dec 25 audit: keeps "Sponsored: " (Product.spokenName)

        private val YES = setOf("yes", "yeah", "yep", "yup", "sure", "ok", "okay", "correct", "right", "please", "go ahead", "yes please")
        private val NO = setOf("no", "nope", "nah", "no thanks", "no thank you", "not now", "don't", "dont")
        /** buywalk.js yesNo: a clear yes / no only — anything else is a new request. */
        fun yesNo(text: String): String? {
            val t = norm(text)
            if (t.isEmpty()) return null
            if (t in YES) return "yes"
            if (t in NO) return "no"
            if (Regex("^(no|nope|nah)\\b").containsMatchIn(t)) return "no"
            if (Regex("^(yes|yeah|yep|yup|sure|ok|okay)( please| go ahead| do it)?$").matches(t)) return "yes"
            return null
        }

        private val NUM_WORDS = mapOf("one" to 1, "two" to 2, "three" to 3, "four" to 4, "five" to 5, "six" to 6)
        fun parseInterval(text: String?): Int? {
            val t = (text ?: "").lowercase(Locale.US).trim()
            val m = Regex("^(?:every\\s+)?(?:(\\d+|one|two|three|four|five|six)\\s+)?(day|days|week|weeks|month|months)\\s*$").find(t) ?: return null
            val nRaw = m.groupValues[1]
            val n = if (nRaw.isEmpty()) 1 else (NUM_WORDS[nRaw] ?: nRaw.toIntOrNull() ?: return null)
            if (n < 1) return null
            val unit = m.groupValues[2]
            return when {
                unit.startsWith("day") -> n
                unit.startsWith("week") -> n * 7
                unit.startsWith("month") -> n * 30
                else -> null
            }
        }
        fun intervalWords(days: Int): String = when {
            days <= 1 -> "every day"
            days <= 8 -> "every week"
            days <= 15 -> "every 2 weeks"
            days <= 32 -> "every month"
            else -> "every $days days"
        }
    }

    // ------------------------------------------------------------ storage
    private inline fun <reified T> load(key: String): T? = try {
        host.get(key)?.let { gson.fromJson<T>(it, object : TypeToken<T>() {}.type) }
    } catch (e: Exception) { null }
    private fun save(key: String, v: Any?) { host.put(key, if (v == null) null else gson.toJson(v)) }

    data class ShareState(val code: String = "", val owner: String = "", val name: String = "", val role: String = "", val invited: MutableList<String> = mutableListOf())
    data class FamilyItem(val url: String = "", val title: String = "", val price: Double? = null, val store: String = "", @com.google.gson.annotations.SerializedName("added_by") val addedBy: String = "")
    data class BrandWatch(val brand: String = "", val display: String = "", val addedAt: Long = 0)
    data class Schedule(val id: String = "", val title: String = "", val store: String = "", val url: String = "", val price: Double? = null, val everyDays: Int = 7, val nextDue: Long = 0)
    data class Reminder(val id: String = "", val item: String = "", val `when`: Long = 0, val label: String = "", var done: Boolean = false, val added: Long = 0)
    data class Saving(val at: Long = 0, val amount: Double = 0.0, val what: String = "")
    data class Ratings(var shops: Int = 0, var lastAsk: Long = 0, var never: Boolean = false, var rated: Boolean = false)
    data class BuyCount(val url: String = "", val title: String = "", val store: String = "", val price: Double? = null, var count: Int = 0, var last: Long = 0)

    // ------------------------------------------------------------ pending questions
    private var pendingListChoice: ((String) -> Unit)? = null
    private var pendingRecipe: Pair<String, List<Pair<String, Product?>>>? = null
    private var pendingWeekly: List<BuyCount>? = null
    private var pendingAdd: Pair<Product, String?>? = null
    private var pendingRating = false
    private var pendingFeedback: Array<String>? = null   // [stage, text]
    private class Gift(val word: String, val display: String, val pronoun: String) {
        var interests: String? = null; var budget: Double? = null; var stage = "interests"; var ideas: List<Product> = emptyList()
    }
    private var pendingGift: Gift? = null
    var tourPlaying = false; private set

    fun hasPending(): Boolean = pendingListChoice != null || pendingRecipe != null || pendingWeekly != null ||
        pendingAdd != null || pendingRating || pendingFeedback != null || pendingGift != null

    /** The words that start a fresh request (buywalk.js FRESH_START). */
    private val FRESH_START = Regex("^(find|search|looking for|look for|show|add|buy|check|tell me|how much|where|who|remove|share|sync|undo|read|i'?m|in[- ]store|follow|was|is|do i|did i|what'?s on|what is on|what are|make|recipe|my favorite|invite|call|help|send feedback)\\b")

    /**
     * The words he said → true when one of these features handled them
     * (spoken already), false when they go on to the normal commands/search.
     */
    fun handle(raw: String): Boolean {
        val text = raw.trim()
        val t = norm(text)
        if (t.isEmpty()) return false
        // 1. questions waiting for an answer (a new request always wins)
        if (pendingFeedback != null && feedbackHandle(text)) return true
        if (pendingListChoice != null) {
            when (handleListChoice(t)) { "handled", "not-added", "clarify" -> return true }
        }
        if (pendingGift != null && handleGiftAnswer(t)) return true
        if (pendingRating) { if (ratingAnswer(t)) return true }
        pendingRecipe?.let { val a = yesNo(t); if (a != null) return confirmRecipe(a); pendingRecipe = null }
        pendingWeekly?.let { val a = yesNo(t); if (a != null) return confirmWeekly(a); pendingWeekly = null }
        pendingAdd?.let { val a = yesNo(t); if (a != null) return confirmAdd(a); pendingAdd = null }

        // 2. commands (same order as the web command table)
        tourCommand(t)?.let { return true }
        reminderCommand(t)?.let { return true }
        if (savingsCommand(text)) return true
        if (wakeCommand(t)) return true
        if (feedbackTrigger(text)) { feedbackStart(); return true }
        if (emailAddressCommand(text)) return true
        kosherCommand(t)?.let { kc ->
            val kp = if (!kc.second.isNullOrBlank()) findProduct(kc.second!!.split(" ")) else host.results().firstOrNull()
            if (kp == null) { say("Search for it first, then ask me about its kosher symbol."); return true }
            say(Kosher.answerFor(kp, kc.first)); return true
        }
        if (Regex("^(buy my weekly shop|buy (my )?usual (basket|shop|groceries)|weekly shop)\\s*$").matches(t)) return startWeeklyShop()
        if (Regex("^buy (them|it|my list|everything|all) one by one\\s*$").matches(t) || Regex("^check ?out one by one\\s*$").matches(t)) { host.startWalk(); return true }
        if (Regex("^(my cart|my carts|all my carts|read my carts?|what'?s in my carts?|what is in my carts?|how much is everything|show my cart)\\s*$").matches(t)) return readCarts()
        if (Regex("^(show|read|what'?s on|what is on|whats on)\\s+(the )?(family|shared|our)( shopping)? list\\s*$").matches(t) || t == "family list" || t == "the family list" || t == "shared list") return readFamilyList()
        if (Regex("^(find( me)? a cheaper( one| version)?|is there a cheaper one|cheaper one( please)?)\\s*$").matches(t)) return cheaperOne()
        if (Regex("^(follow( this| the)? brand|follow this one)\\s*$").matches(t)) {
            val fb = host.results().firstOrNull()
            if (fb == null || fb.brand.isNullOrBlank()) { say("Tell me the brand — say \"follow Nike\"."); return true }
            return followBrand(fb.brand, fb.brand)
        }
        Regex("^(?:tell me when|follow)(?: the)? (.+?) (?:has|have|goes on|is on)(?: a)? sale\\s*$").find(t)?.let { return followBrand(it.groupValues[1], it.groupValues[1]) }
        if (Regex("^check my brand watches\\s*$").matches(t)) return checkBrandWatches()
        Regex("^follow(?: the)? (.+?)\\s*$").find(t)?.let { return followBrand(it.groupValues[1], it.groupValues[1]) }
        Regex("^how much did i spend(?: (this month|last month|this week))?\\s*$").find(t)?.let {
            val w = it.groupValues[1]
            return spending(if (w == "last month") "last" else if (w == "this week") "week" else "this")
        }
        Regex("^(?:share my list with|invite) (.+?)(?:\\s+to\\s+(?:my\\s+)?(?:family\\s+|shared\\s+)?list)?\\s*$").find(t)?.let {
            return shareWith(it.groupValues[1].replace(Regex("\\s+please\\s*$"), ""))
        }
        if (Regex("^(sync my list|sync the (shared )?list|sync)\\s*$").matches(t)) return syncShared()
        if (Regex("^(who('s| is) on my (shared )?list|who can see my list)\\s*$").matches(t)) return shareMembers()
        if (Regex("^(read( my| this)? receipt|check my receipt)\\s*$").matches(t)) return readReceipt()
        Regex("^(?:order|reorder)\\s+(it|this|that|the\\s+.+?)\\s+every\\s+(.+?)\\s*$").find(t)?.let {
            val w = it.groupValues[1]
            val words = if (Regex("^(it|this|that)$").matches(w)) emptyList() else w.replace(Regex("^the\\s+"), "").split(" ")
            val p = if (words.isNotEmpty()) findProduct(words) else host.results().firstOrNull()
            return scheduleRebuy(p, parseInterval(it.groupValues[2]))
        }
        if (Regex("^(what am i ordering( regularly)?|what (do i have|am i) reordering|my reorders|my subscriptions)\\s*$").matches(t)) return listSchedules()
        Regex("^(?:stop ordering|stop the order for)\\s+(?:the\\s+)?(.+?)\\s*$").find(t)?.let { return cancelSchedule(it.groupValues[1].split(" ")) }
        Regex("^cancel (?:the )?(.+?) order\\s*$").find(t)?.let { return cancelSchedule(it.groupValues[1].split(" ")) }
        val gm = Regex("^(?:(?:i'?m|i am) looking for|looking for|find|get|buy)?\\s*a gift for (?:my |the )?([a-z]+(?: [a-z]+){0,2})\\s*$").find(t)
        if (gm != null && !Regex("\\d").containsMatchIn(t) && !Regex("\\b(under|up to|less than|dollars?|bucks|cheap|budget)\\b").containsMatchIn(t)) return startGift(gm.groupValues[1])
        return false
    }

    // ------------------------------------------------------------ helpers
    private fun findProduct(words: List<String>): Product? {
        val ws = words.map { norm(it) }.filter { it.isNotEmpty() && it !in setOf("the", "a", "an", "one") }
        if (ws.isEmpty()) return host.results().firstOrNull()
        return host.results().firstOrNull { p -> val hay = norm(p.title + " " + p.store + " " + (p.brand ?: "")); ws.all { hay.contains(it) } }
    }
    private fun productOf(it: ListItem) = Product(title = it.title, price = it.price, currency = it.currency, store = it.store, url = it.url, image = it.image)

    // ------------------------------------------------------------ my cart (stores.js cartsSentence)
    fun readCarts(only: String? = null): Boolean {
        val items = host.listItems()
        val groups = LinkedHashMap<String, MutableList<ListItem>>()
        items.forEach { groups.getOrPut(it.store.ifBlank { "Other store" }) { mutableListOf() }.add(it) }
        fun totals(xs: List<ListItem>): Triple<Int, String, Int> {
            var n = 0; var unknown = 0; val by = LinkedHashMap<String, Double>()
            xs.forEach { x -> val q = if (x.qty > 0) x.qty else 1; n += q; if (x.price == null) { unknown++ } else by[x.currency.ifBlank { "USD" }] = (by[x.currency.ifBlank { "USD" }] ?: 0.0) + x.price * q }
            val text = if (by.isEmpty()) "Price not shown" else by.entries.joinToString(" + ") { (c, v) -> if (c == "USD") money(Math.round(v * 100) / 100.0) else String.format(Locale.US, "%.2f %s", v, c) }
            return Triple(n, text, unknown)
        }
        val list = if (only != null) groups.filterKeys { norm(it) == norm(only) } else groups
        if (only != null && list.isEmpty()) { say("Your $only cart is empty."); return true }
        if (list.isEmpty()) { say("All your carts are empty."); return true }
        val out = ArrayList<String>()
        var anyUnknown = false
        list.forEach { (store, xs) -> val tt = totals(xs); if (tt.third > 0) anyUnknown = true; out.add("$store: items: ${tt.first}, total: ${tt.second}.") }
        if (only == null && list.size > 1) out.add("Stores with a cart: ${list.size}. All together: ${totals(items).second}.")
        if (anyUnknown) out.add("Some prices are not known yet; the store's checkout shows the final price.")
        say(out.joinToString(" "))
        return true
    }

    // ------------------------------------------------------------ list choice (own / family)
    /** legal-common.js serverDelete: the owner token only when SHE made the family list (no push token / no cookie on Android). */
    fun serverDeleteBody(): JsonObject = JsonObject().apply {
        val st = shareState(); addProperty("owner", if (st != null && st.role == "owner") st.owner else ""); addProperty("push_token", "")
    }

    private fun shareState(): ShareState? = load<ShareState>(K_SHARE)?.takeIf { it.code.isNotBlank() }
    fun isShared() = shareState() != null
    private fun listNameWords(list: String) = if (list == "family") "the family list" else "your list"
    private fun addWithChoice(named: String?, apply: (String) -> Unit): Boolean {
        if (named == "family" && !isShared()) {
            say("Your list isn't shared yet — say \"share my list with\" and a name to start a family list. I'll put it on your own list for now.")
            apply("own"); return true
        }
        if (named != null) { apply(named); return true }
        if (!isShared()) { apply("own"); return true }
        pendingListChoice = apply
        say("Your list or the family list?")
        return true
    }
    private fun handleListChoice(t: String): String {
        val g = pendingListChoice ?: return "fallthrough"
        if (Regex("^(never mind|forget it|cancel|stop|no|nope|not now)\\s*$").matches(t)) { pendingListChoice = null; say("Okay, not added."); return "not-added" }
        if (FRESH_START.containsMatchIn(t)) { pendingListChoice = null; return "fallthrough" }
        if (Regex("^(my|your|mine|my own|own|private)\\s*(list)?\\s*$").matches(t) || Regex("^(my|your)\\s+list\\s*$").matches(t)) { pendingListChoice = null; g("own"); return "handled" }
        if (Regex("^(family|shared|our)\\s*(list)?\\s*$").matches(t) || Regex("^(the )?(family|shared)\\s+list\\s*$").matches(t)) { pendingListChoice = null; g("family"); return "handled" }
        say("Say \"my list\" or \"the family list\".")
        return "clarify"
    }

    // ------------------------------------------------------------ family list (sharelist.js + buywalk.js)
    fun familyList(): List<FamilyItem> = load<List<FamilyItem>>(K_FAMILY) ?: emptyList()
    private fun myShareName(): String {
        val st = shareState()
        val owner = host.userName().take(30).ifBlank { "the list owner" }
        if (st == null) return owner
        return if (st.role == "owner") owner else st.name.ifBlank { "a family member" }
    }
    private fun shareBody(st: ShareState): JsonObject = JsonObject().apply {
        addProperty("code", st.code)
        if (st.role == "owner" && st.owner.isNotBlank()) addProperty("owner", st.owner)
    }
    private fun addFamilyItem(p: Product): FamilyItem? {
        if (p.url.isBlank()) return null
        val item = FamilyItem(p.url, p.title, p.price, p.store, myShareName())
        val mirror = familyList().filter { it.url != item.url } + item
        save(K_FAMILY, mirror)
        shareState()?.let { st ->
            val body = shareBody(st).apply {
                addProperty("name", myShareName())
                add("item", JsonObject().apply { addProperty("url", item.url); addProperty("title", item.title); if (item.price != null) addProperty("price", item.price) else add("price", com.google.gson.JsonNull.INSTANCE); addProperty("store", item.store) })
            }
            host.post("/api/share/add", body) { }
        }
        return item
    }
    private fun refreshFamilyMirror(serverItems: List<FamilyItem>): Pair<Int, List<FamilyItem>> {
        val prev = familyList()
        val prevByUrl = prev.associateBy { it.url }
        val merged = ArrayList<FamilyItem>(); val seen = HashSet<String>()
        serverItems.forEach { if (it.url.isNotBlank() && seen.add(it.url)) merged.add(it) }
        prev.forEach { if (it.url !in seen) merged.add(it) }
        save(K_FAMILY, merged)
        return merged.size to merged.filter { it.url !in prevByUrl }
    }
    private fun serverItems(j: JsonObject): List<FamilyItem> = try {
        gson.fromJson(j.getAsJsonArray("items") ?: com.google.gson.JsonArray(), object : TypeToken<List<FamilyItem>>() {}.type)
    } catch (e: Exception) { emptyList() }
    private fun shareSync(done: (JsonObject?) -> Unit) {
        val st = shareState() ?: return done(JsonObject().apply { addProperty("error", "not_shared") })
        host.post("/api/share/list", shareBody(st).apply { addProperty("name", st.name) }, done)
    }
    fun readFamilyList(): Boolean {
        if (shareState() == null) { say("Your list isn't shared with anyone yet. Say \"share my list with\" and a name to start a family list."); return true }
        shareSync { j ->
            if (j == null || j.has("error")) { say("I couldn't check the family list just now."); return@shareSync }
            refreshFamilyMirror(serverItems(j))
            val a = familyList()
            if (a.isEmpty()) { say("The family list is empty."); return@shareSync }
            say("Family list: " + a.mapIndexed { i, x -> "${i + 1}. ${shortName(x.title)}" + (if (x.price != null) ", ${money(x.price)}" else "") + (if (x.store.isNotBlank()) " at ${x.store}" else "") + (if (x.addedBy.isNotBlank()) ", added by ${x.addedBy}" else "") }.joinToString(". ") + ".")
        }
        return true
    }
    private fun token(): String { val r = java.security.SecureRandom(); val b = ByteArray(16); r.nextBytes(b); return b.joinToString("") { String.format("%02x", it) } }
    fun shareWith(nameIn: String): Boolean {
        val name = nameIn.trim().take(60)
        if (name.isEmpty()) { say("Who should I share your list with? Say \"share my list with\" and their name."); return true }
        val st0 = shareState()
        if (st0 != null && st0.role == "member") { say("Only the person who made this list can invite people to it."); return true }
        fun invited(st: ShareState) {
            if (name !in st.invited) { st.invited.add(name); save(K_SHARE, st) }
            val link = host.siteOrigin() + "/share?code=" + st.code
            say("I made an invite link for $name. Pick how to send it — text or WhatsApp.")
            val who = myShareName(); val whoTxt = if (who == "the list owner") "Someone shared their" else "$who shared their"
            host.shareLink("$whoTxt AIN Shop shopping list with you — tap the link to join:", link)
        }
        if (st0 != null) { invited(st0); return true }
        val owner = token()
        host.post("/api/share/create", JsonObject().apply { addProperty("owner", owner) }) { j ->
            val code = j?.get("code")?.takeIf { it.isJsonPrimitive }?.asString
            if (j == null || j.has("error") || code.isNullOrBlank()) { say("I couldn't make an invite for $name just now."); return@post }
            val st = ShareState(code, owner, host.userName().take(30).ifBlank { "the list owner" }, "owner", mutableListOf())
            save(K_SHARE, st)
            invited(st)
        }
        return true
    }
    fun syncShared(): Boolean {
        if (shareState() == null) { say("Your list isn't shared with anyone yet. Say \"share my list with\" and a name to invite someone."); return true }
        say("Syncing your shared list.")
        shareSync { j ->
            if (j == null || j.has("error")) { say("I couldn't sync the shared list just now."); return@shareSync }
            val (count, fresh) = refreshFamilyMirror(serverItems(j))
            var line = "Synced. $count" + (if (count == 1) " thing" else " things") + " on the family list."
            if (fresh.isNotEmpty()) line += " New: " + fresh.joinToString(", ") { shortName(it.title) + (if (it.addedBy.isNotBlank()) " added by ${it.addedBy}" else "") } + "."
            say(line)
        }
        return true
    }
    fun shareMembers(): Boolean {
        if (shareState() == null) { say("Your list isn't shared with anyone yet."); return true }
        shareSync { j ->
            if (j == null || j.has("error")) { say("I couldn't check the shared list just now."); return@shareSync }
            val names = (j.getAsJsonArray("members") ?: com.google.gson.JsonArray()).mapNotNull { m ->
                val o = m.takeIf { it.isJsonObject }?.asJsonObject ?: return@mapNotNull null
                if (o.get("status")?.asString == "joined") o.get("name")?.asString else null
            }
            if (names.isEmpty()) say("Nobody has joined your shared list yet.") else say("On your shared list: " + names.joinToString(", ") + ".")
        }
        return true
    }

    // ------------------------------------------------------------ add a result (summary first, yes adds it)
    /** "Add it" with a list named or not — summary first, his yes adds it (buywalk.js proposeAdd). */
    fun proposeAdd(p: Product, listName: String?): Boolean {
        pendingAdd = p to listName
        say(shortName(p) + (if (p.price != null) ", ${money(p.price)}" else "") + (if (p.store.isNotBlank()) " at ${p.store}" else "") + ". Add it?")
        return true
    }
    private fun confirmAdd(a: String): Boolean {
        val (p, named) = pendingAdd ?: return false
        pendingAdd = null
        if (a == "no") { say("Okay, not added."); return true }
        return addWithChoice(named) { chosen ->
            var savedLine = ""
            if (p.wasPrice != null && p.price != null && p.wasPrice > p.price) { if (recordSaving(p.wasPrice - p.price, shortName(p))) savedLine = " " + (savingsLine() ?: "") }
            if (chosen == "family") { addFamilyItem(p); val n = familyList().size; say(shortName(p) + " is on the family list now — your family can see it. That is $n" + (if (n == 1) " thing" else " things") + " on the family list." + savedLine) }
            else { host.addToList(p); val n = host.listItems().size; say(shortName(p) + " added. That is $n" + (if (n == 1) " thing" else " things") + " on your list now." + savedLine) }
        }
    }

    // ------------------------------------------------------------ recipe to cart
    /** The server answered a recipe ("make a banana cake"): hold one yes to add every ingredient. */
    fun setPendingRecipe(dish: String, groups: List<Pair<String, Product?>>): Boolean {
        if (groups.isEmpty()) return false
        pendingRecipe = dish to groups
        return true
    }
    private fun confirmRecipe(a: String): Boolean {
        val (_, items) = pendingRecipe ?: return false
        pendingRecipe = null
        if (a == "no") { say("Okay, not added."); return true }
        return addWithChoice(null) { list ->
            var added = 0; val missing = ArrayList<String>()
            items.forEach { (q, p) -> if (p == null) missing.add(q) else { if (list == "family") addFamilyItem(p) else host.addToList(p); added++ } }
            var total = 0.0; items.forEach { (_, p) -> if (p?.price != null) total += p.price }
            var line = "Added $added" + (if (added == 1) " ingredient" else " ingredients") + " to ${listNameWords(list)}" + (if (total > 0) ", about ${money(total)} in all" else "") + "."
            if (missing.isNotEmpty()) line += " I couldn't find ${missing.joinToString(", ")}."
            say(line)
        }
    }

    // ------------------------------------------------------------ weekly shop + every N weeks
    /** Every buy tap (the store page opened after his yes) counts toward the usual basket. */
    fun noteBuy(p: Product) {
        if (p.url.isBlank()) return
        val all = (load<MutableList<BuyCount>>(K_BUYS) ?: mutableListOf())
        val e = all.firstOrNull { it.url == p.url }
        if (e != null) { e.count++; e.last = host.now() } else all.add(BuyCount(p.url, p.title, p.store, p.price, 1, host.now()))
        save(K_BUYS, all.sortedByDescending { it.last }.take(200))
        shopDone()
    }
    fun usualBasket(): List<BuyCount> = (load<List<BuyCount>>(K_BUYS) ?: emptyList())
        .filter { it.count >= 2 && it.url.isNotBlank() && it.title.isNotBlank() }
        .sortedWith(compareByDescending<BuyCount> { it.count }.thenByDescending { it.last })
        .take(8)
    fun startWeeklyShop(): Boolean {
        val items = usualBasket()
        if (items.isEmpty()) { say("You don't have a usual basket yet — buy a few things more than once and I'll build one from what you buy most."); return true }
        var total = 0.0; items.forEach { if (it.price != null) total += it.price }
        val line = "Your usual basket: " + items.mapIndexed { i, it -> "${i + 1}. ${shortName(it.title)}" + (if (it.price != null) ", ${money(it.price)} last time" else "") + (if (it.store.isNotBlank()) " at ${it.store}" else "") }.joinToString(". ") + "." +
            (if (total > 0) " About ${money(total)} in all." else "") + " Buy them one by one?"
        pendingWeekly = items
        say(line)
        return true
    }
    private fun confirmWeekly(a: String): Boolean {
        val items = pendingWeekly ?: return false
        pendingWeekly = null
        if (a == "no") { say("Okay, not added."); return true }
        return addWithChoice(null) { list ->
            items.forEach { val p = Product(title = it.title, store = it.store, url = it.url, price = it.price); if (list == "family") addFamilyItem(p) else host.addToList(p) }
            if (list == "family") say("Your weekly shop is on the family list — ${items.size} things. Say \"buy the family list one by one\" when you're ready.")
            else { say("Your weekly shop is on your list — ${items.size} things. Now buying them one by one."); host.startWalk() }
        }
    }
    fun schedules(): List<Schedule> = load<List<Schedule>>(K_SCHEDULES) ?: emptyList()
    fun scheduleRebuy(p: Product?, days: Int?): Boolean {
        if (p == null || p.url.isBlank()) { say("Search for it first, then tell me how often to order it."); return true }
        if (days == null) { say("How often — every week, every two weeks, or every month?"); return true }
        val id = "s-" + p.url.substringBefore('#').replace(Regex("[^A-Za-z0-9]+"), "-").take(80)
        val entry = Schedule(id, p.title, p.store, p.url, p.price, days, host.now() + days * 86_400_000L)
        save(K_SCHEDULES, schedules().filter { it.id != id } + entry)
        say("I'll order ${shortName(p)} ${intervalWords(days)} — I'll ask you before each order goes through.")
        return true
    }
    fun listSchedules(): Boolean {
        val a = schedules()
        if (a.isEmpty()) { say("Nothing is set to reorder."); return true }
        say("You're ordering " + a.joinToString(", ") { shortName(it.title) + " " + intervalWords(it.everyDays) } + ".")
        return true
    }
    fun cancelSchedule(words: List<String>): Boolean {
        val a = schedules()
        if (a.isEmpty()) { say("Nothing is set to reorder."); return true }
        val cands = a.filter { x -> val hay = norm(x.title); words.isNotEmpty() && words.all { hay.contains(it) } }
        val hit = cands.singleOrNull()
        if (hit == null) { say("Which one — say \"stop ordering\" and the item name."); return true }
        save(K_SCHEDULES, a.filter { it.id != hit.id })
        say("Stopped ordering ${shortName(hit.title)}.")
        return true
    }

    // ------------------------------------------------------------ find a cheaper one
    fun cheaperOne(): Boolean {
        val cur = host.results().firstOrNull()
        if (cur == null) { say("Search for something first, then ask me to find a cheaper one."); return true }
        val curPrice = cur.price
        if (curPrice == null) { say("That one has no price listed, so I can't tell what would be cheaper."); return true }
        val q = host.lastQuery().ifBlank { cur.title.ifBlank { cur.shortName.orEmpty() } }
        if (q.isBlank()) { say("Search for something first, then ask me to find a cheaper one."); return true }
        say("Looking for a cheaper one.")
        host.search(q, null) { ps ->
            if (ps.isNullOrEmpty()) { say("I couldn't search for a cheaper one just now."); return@search }
            val cheaper = ps.filter { it.price != null && it.price < curPrice && it.url != cur.url }.sortedBy { it.price }.take(3)
            if (cheaper.isEmpty()) { say("I couldn't find a cheaper one — ${money(curPrice)} is the lowest I found."); return@search }
            say("Cheaper than ${money(curPrice)}: " + cheaper.mapIndexed { i, p -> "${i + 1}. ${shortName(p)}, ${money(p.price)} at ${p.store.ifBlank { "a store" }}" }.joinToString(". ") + ".")
        }
        return true
    }

    // ------------------------------------------------------------ follow a brand
    fun brandWatches(): List<BrandWatch> = load<List<BrandWatch>>(K_BRANDS) ?: emptyList()
    fun followBrand(brandIn: String, displayIn: String?): Boolean {
        val brand = norm(brandIn)
        val display = (displayIn ?: brand).trim().ifBlank { brand }
        if (brand.isEmpty()) { say("Tell me the brand — say \"follow Nike\"."); return true }
        val all = brandWatches()
        if (all.any { it.brand == brand }) { say("I'm already watching $display for sales."); return true }
        save(K_BRANDS, all + BrandWatch(brand, display, host.now()))
        say("I'll watch $display and tell you when it has a sale. Say \"check my brand watches\" any time to check now.")
        return true
    }
    fun checkBrandWatches(): Boolean {
        val all = brandWatches()
        if (all.isEmpty()) { say("You're not following any brand yet. Say \"follow Nike\" to watch a brand."); return true }
        say("Checking your brands.")
        val lines = arrayOfNulls<String>(all.size); var left = all.size
        all.forEachIndexed { i, w ->
            host.search(w.display + " sale", null) { ps ->
                val top = (ps ?: emptyList()).filter { it.price != null }.take(2)
                lines[i] = if (top.isEmpty()) "${w.display}: no sale found right now." else "${w.display}: " + top.joinToString("; ") { "${shortName(it)}, ${money(it.price)} at ${it.store.ifBlank { "a store" }}" } + "."
                left--
                if (left == 0) say(lines.filterNotNull().joinToString(" "))
            }
        }
        return true
    }

    // ------------------------------------------------------------ spent this month (from what he picked to buy)
    fun spending(which: String): Boolean {
        val now = host.now()
        val cal = Calendar.getInstance().apply { timeInMillis = now }
        val from: Long; var to = now; val label: String
        when (which) {
            "last" -> {
                val c = Calendar.getInstance().apply { clear(); set(cal.get(Calendar.YEAR), cal.get(Calendar.MONTH), 1); add(Calendar.MONTH, -1) }
                from = c.timeInMillis
                val c2 = Calendar.getInstance().apply { clear(); set(cal.get(Calendar.YEAR), cal.get(Calendar.MONTH), 1) }
                to = c2.timeInMillis - 1; label = "Last month"
            }
            "week" -> { from = now - 7 * 86_400_000L; label = "This week" }
            else -> { val c = Calendar.getInstance().apply { clear(); set(cal.get(Calendar.YEAR), cal.get(Calendar.MONTH), 1) }; from = c.timeInMillis; label = "This month" }
        }
        var total = 0.0; val byStore = LinkedHashMap<String, Double>()
        host.history().forEach { x ->
            val p = x.price ?: return@forEach
            if (p.isNaN() || x.at < from || x.at > to) return@forEach
            total += p; val s = x.store.ifBlank { "a store" }; byStore[s] = (byStore[s] ?: 0.0) + p
        }
        if (total <= 0.0) { say("$label you haven't picked anything to buy yet."); return true }
        say("$label you picked ${money(total)} worth — " + byStore.entries.joinToString(", ") { "${money(it.value)} at ${it.key}" } + ". That's the items you picked to buy; I can't see the store's receipts.")
        return true
    }

    // ------------------------------------------------------------ savings tally (savings.js)
    fun savings(): List<Saving> = (load<List<Saving>>(K_SAVINGS) ?: emptyList()).filter { it.amount > 0 && it.at > 0 }
    fun recordSaving(amount: Double, what: String): Boolean {
        if (amount.isNaN() || amount <= 0) return false
        val n = Math.round(amount * 100) / 100.0
        if (n <= 0) return false
        save(K_SAVINGS, (savings() + Saving(host.now(), n, what.take(80))).takeLast(500))
        return true
    }
    fun savingsThisMonth(): Double {
        val c = Calendar.getInstance().apply { timeInMillis = host.now() }
        val y = c.get(Calendar.YEAR); val m = c.get(Calendar.MONTH)
        return savings().filter { val x = Calendar.getInstance().apply { timeInMillis = it.at }; x.get(Calendar.YEAR) == y && x.get(Calendar.MONTH) == m }.sumOf { it.amount }
    }
    fun savingsLine(): String? {
        val t = savingsThisMonth()
        if (t <= 0) return null
        val s = "$" + String.format(Locale.US, "%.2f", Math.round(t * 100) / 100.0).removeSuffix(".00")
        return "You've saved $s this month."
    }
    private fun savingsCommand(text: String): Boolean {
        val t = text.lowercase(Locale.US)
        if (!Regex("\\bhow much (have i|did i) sav").containsMatchIn(t) && !text.contains("כמה חסכתי")) return false
        say(savingsLine() ?: "No savings recorded yet. When you pick a sale price or a price drop, I will keep count here.")
        return true
    }

    // ------------------------------------------------------------ read my receipt
    fun readReceipt(): Boolean {
        if (!host.openReceiptCamera()) { say("I can't open the camera right now."); return true }
        say("Hold the receipt toward the camera.")
        return true
    }
    data class ReceiptItem(val name: String = "", val price: Double? = null)
    data class Receipt(val store: String = "", val items: List<ReceiptItem> = emptyList(), val total: Double? = null)
    /** buywalk.js receiptResult — the photo's answer, read with an honest sum check. */
    fun receiptResult(rc: Receipt?, error: Boolean = false, barcode: Boolean = false) {
        if (error) { say("I couldn't read a receipt in that photo. Try again with the receipt flat and well lit."); return }
        if (barcode) { say("I see a barcode, not a receipt — hold the receipt flat and try again."); return }
        if (rc == null || (rc.items.isEmpty() && rc.total == null)) { say("I couldn't read a receipt in that photo. Try again with the receipt flat and well lit."); return }
        val items = rc.items
        val parts = arrayListOf("Receipt" + (if (rc.store.isNotBlank()) " from ${rc.store}" else "") + ": ${items.size}" + (if (items.size == 1) " item" else " items") + ".")
        items.take(10).forEach { parts.add(shortName(it.name) + (if (it.price != null) " ${money(it.price)}" else "")) }
        var sum = 0.0; var priced = 0
        items.forEach { if (it.price != null) { sum += it.price; priced++ } }
        if (rc.total != null) {
            parts.add("Total ${money(rc.total)}.")
            if (priced == items.size && items.isNotEmpty()) {
                val diff = rc.total - sum
                when {
                    Math.abs(diff) < 0.005 -> parts.add("That checks out — the items add up to ${money(sum)}.")
                    diff > 0 -> parts.add("That's ${money(diff)} more than the items add up to — the difference may be tax.")
                    else -> parts.add("That's ${money(-diff)} less than the items add up to.")
                }
            }
        } else parts.add("I couldn't read the total.")
        say(parts.joinToString(" "))
    }

    // ------------------------------------------------------------ gift finder
    private val GIFT_PEOPLE = mapOf("wife" to "she", "mother" to "she", "daughter" to "she", "sister" to "she", "grandma" to "she", "grandmother" to "she", "granddaughter" to "she",
        "son" to "he", "father" to "he", "brother" to "he", "husband" to "he", "grandpa" to "he", "grandfather" to "he", "grandson" to "he")
    fun startGift(personRaw: String): Boolean {
        val word = norm(personRaw).replace(Regex("^(my|the)\\s+"), "").trim().ifBlank { "someone" }
        val kin = GIFT_PEOPLE.containsKey(word)
        val g = Gift(word, if (kin) "your $word" else word, GIFT_PEOPLE[word] ?: "they")
        pendingGift = g
        say("A gift for ${g.display}. What does ${g.pronoun} like? Tell me an interest — or say skip.")
        return true
    }
    private fun giftBudgetFrom(t: String): Double? {
        val m = Regex("(?:under|up to|about|around|less than|no more than|at most)\\s*\\$?\\s*(\\d+(?:\\.\\d+)?)").find(t) ?: Regex("\\$\\s*(\\d+(?:\\.\\d+)?)").find(t) ?: Regex("(\\d+(?:\\.\\d+)?)\\s*dollars?").find(t)
        if (m != null) return m.groupValues[1].toDoubleOrNull()
        val words = mapOf("ten" to 10.0, "fifteen" to 15.0, "twenty" to 20.0, "twentyfive" to 25.0, "thirty" to 30.0, "forty" to 40.0, "fifty" to 50.0, "sixty" to 60.0, "seventy" to 70.0, "eighty" to 80.0, "ninety" to 90.0, "hundred" to 100.0, "a hundred" to 100.0, "one hundred" to 100.0)
        val wm = Regex("(?:under|up to|about|around|less than)?\\s*(a hundred|one hundred|twentyfive|fifteen|twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety|ten)\\s*(dollars?|bucks)?").find(t)
        return wm?.let { words[it.groupValues[1]] }
    }
    private fun runGiftSearch() {
        val g = pendingGift ?: return
        val q = "gift for ${g.word}" + (g.interests?.let { " $it" } ?: "")
        val budget = g.budget
        say("Searching for gift ideas for ${g.display}.")
        host.search(q, budget) { ps ->
            if (pendingGift !== g) return@search
            if (ps == null) { pendingGift = null; say("I couldn't search for gift ideas just now."); return@search }
            val ideas = ps.filter { it.url.isNotBlank() && (budget == null || it.price == null || it.price <= budget) }.take(3)
            if (ideas.isEmpty()) {
                pendingGift = null
                say(if (budget != null) "I couldn't find a gift for ${g.display} under ${money(budget)}. Say it again with a bigger budget, or say skip." else "I couldn't find gift ideas for ${g.display} just now.")
                return@search
            }
            g.ideas = ideas; g.stage = "pick"
            say("Here are some ideas for ${g.display}: " + ideas.mapIndexed { i, p -> "${i + 1}. ${shortName(p)}" + (if (p.price != null) ", ${money(p.price)}" else "") + " at ${p.store.ifBlank { "a store" }}" }.joinToString(". ") + ". Say the first, second or third one — or the cheaper one — and I'll put it on your list.")
        }
    }
    private fun giftPick(p: Product?): Boolean {
        pendingGift = null
        if (p == null) { say("I couldn't find that one."); return true }
        return addWithChoice(null) { list ->
            if (list == "family") addFamilyItem(p) else host.addToList(p)
            say(shortName(p) + " is on ${listNameWords(list)}" + (if (list == "family") " — your family can see it." else "."))
        }
    }
    private fun handleGiftAnswer(t: String): Boolean {
        val g = pendingGift ?: return false
        if (Regex("^(never mind|forget it|cancel|stop|nevermind)\\s*$").matches(t)) { pendingGift = null; say("Okay, forget the gift."); return true }
        if (FRESH_START.containsMatchIn(t)) { pendingGift = null; return false }
        if (g.stage == "interests") {
            if (Regex("^(skip|no|i don'?t know|not sure|no idea|anything)\\s*$").matches(t)) g.interests = null
            else if (t.split(" ").size > 8) { say("Tell me in a few words — an interest, or say skip."); return true }
            else g.interests = t.replace(Regex("^(she|he|they) (likes?|loves?|enjoys?)\\s+"), "").replace(Regex("^(what about|about)\\s+"), "").trim().take(60).ifBlank { null }
            g.stage = "budget"
            say("And how much do you want to spend? Say an amount, or skip.")
            return true
        }
        if (g.stage == "budget") {
            g.budget = if (Regex("^(skip|no|i don'?t know|not sure|any|whatever)\\s*$").matches(t)) null else giftBudgetFrom(t)
            runGiftSearch(); return true
        }
        if (Regex("^(make|find|search|show|add|buy|what|where|how|my favorite|share|invite|call|read|check)\\b").containsMatchIn(t) && !Regex("^(add it|add this|add that|add the (first|second|third))\\b").containsMatchIn(t)) { pendingGift = null; return false }
        if (g.stage == "pick") {
            val m = Regex("^(?:add )?(?:the )?(first|second|third|cheaper|cheapest)(?: one)?\\s*$").find(t)
            if (m != null) {
                val w = m.groupValues[1]
                if (w == "cheaper" || w == "cheapest") {
                    val priced = g.ideas.filter { it.price != null }
                    if (priced.isEmpty()) { say("None of these has a price listed, so I can't tell which is cheaper. Say the first, second or third one."); return true }
                    return giftPick(priced.minByOrNull { it.price!! })
                }
                return giftPick(g.ideas.getOrNull(listOf("first", "second", "third").indexOf(w)))
            }
            Regex("^(?:add )?(?:number )?(\\d)\\s*$").find(t)?.let { return giftPick(g.ideas.getOrNull(it.groupValues[1].toInt() - 1)) }
            say("Say the first, second or third one — or the cheaper one.")
            return true
        }
        return false
    }

    // ------------------------------------------------------------ voice reminders (reminders.js)
    fun reminders(): List<Reminder> = (load<List<Reminder>>(K_REMINDERS) ?: emptyList())
    private fun saveReminders(a: List<Reminder>) = save(K_REMINDERS, a.take(50))
    fun activeReminders(): List<Reminder> = reminders().filter { !it.done }.sortedBy { it.`when` }
    private val DAYS = mapOf("sunday" to Calendar.SUNDAY, "monday" to Calendar.MONDAY, "tuesday" to Calendar.TUESDAY, "wednesday" to Calendar.WEDNESDAY, "thursday" to Calendar.THURSDAY, "friday" to Calendar.FRIDAY, "saturday" to Calendar.SATURDAY)
    private fun at(base: Long, dayOffset: Int, h: Int, m: Int = 0): Long = Calendar.getInstance().apply { timeInMillis = base; add(Calendar.DAY_OF_MONTH, dayOffset); set(Calendar.HOUR_OF_DAY, h); set(Calendar.MINUTE, m); set(Calendar.SECOND, 0); set(Calendar.MILLISECOND, 0) }.timeInMillis
    private fun nextDay(base: Long, dow: Int, h: Int): Long {
        val c = Calendar.getInstance().apply { timeInMillis = base }
        var add = (dow - c.get(Calendar.DAY_OF_WEEK) + 7) % 7; if (add == 0) add = 7
        return at(base, add, h)
    }
    data class When(val at: Long, val label: String)
    fun parseWhen(text: String, nowMs: Long = host.now()): When? {
        val t = text.lowercase(Locale.US).replace(Regex("\\s+"), " ").trim()
        if (t.isEmpty()) return null
        Regex("^in (\\d+)\\s*(minutes?|mins?)\\b").find(t)?.let { val n = it.groupValues[1]; return When(nowMs + n.toLong() * 60000, "in $n minute" + if (n == "1") "" else "s") }
        Regex("^in (\\d+)\\s*hours?\\b").find(t)?.let { val n = it.groupValues[1]; return When(nowMs + n.toLong() * 3600000, "in $n hour" + if (n == "1") "" else "s") }
        if (Regex("^in an? hour\\b").containsMatchIn(t)) return When(nowMs + 3600000, "in an hour")
        if (Regex("^in half an? hour\\b").containsMatchIn(t)) return When(nowMs + 1800000, "in half an hour")
        Regex("^at (\\d{1,2})(?::(\\d{2}))?\\s*(am|pm)\\b").find(t)?.let {
            val h = (it.groupValues[1].toInt() % 12) + if (it.groupValues[3] == "pm") 12 else 0
            var w = at(nowMs, 0, h, it.groupValues[2].ifEmpty { "0" }.toInt()); if (w <= nowMs) w += 86_400_000L
            return When(w, "at " + it.groupValues[1] + (if (it.groupValues[2].isNotEmpty()) ":" + it.groupValues[2] else "") + " " + it.groupValues[3].uppercase(Locale.US))
        }
        if (Regex("^tomorrow morning\\b").containsMatchIn(t) || Regex("^in the morning\\b").containsMatchIn(t)) return When(at(nowMs, 1, 9), "tomorrow morning")
        if (Regex("^tomorrow afternoon\\b").containsMatchIn(t)) return When(at(nowMs, 1, 15), "tomorrow afternoon")
        if (Regex("^tomorrow (evening|night)\\b").containsMatchIn(t)) return When(at(nowMs, 1, 19), "tomorrow evening")
        if (Regex("^tomorrow\\b").containsMatchIn(t)) return When(at(nowMs, 1, 9), "tomorrow morning")
        fun today(h: Int, todayLabel: String, tomorrowLabel: String): When { var w = at(nowMs, 0, h); val past = w <= nowMs; if (past) w += 86_400_000L; return When(w, if (past) tomorrowLabel else todayLabel) }
        if (Regex("^tonight\\b").containsMatchIn(t) || Regex("^this evening\\b").containsMatchIn(t)) return today(19, "tonight", "tomorrow evening")
        if (Regex("^this afternoon\\b").containsMatchIn(t)) return today(15, "this afternoon", "tomorrow afternoon")
        if (Regex("^this morning\\b").containsMatchIn(t)) return today(9, "this morning", "tomorrow morning")
        if (Regex("^this weekend\\b").containsMatchIn(t)) return When(nextDay(nowMs, Calendar.SATURDAY, 9), "on Saturday")
        (Regex("^(?:next\\s+)?(sunday|monday|tuesday|wednesday|thursday|friday|saturday)\\b").find(t) ?: Regex("^on\\s+(sunday|monday|tuesday|wednesday|thursday|friday|saturday)\\b").find(t))?.let {
            val d = it.groupValues[1]; return When(nextDay(nowMs, DAYS.getValue(d), 9), "on " + d.replaceFirstChar { c -> c.uppercase() })
        }
        if (Regex("^today\\b").containsMatchIn(t)) return today(9, "today", "tomorrow morning")
        return null
    }
    private val WHEN_TAIL = Regex("(tomorrow (morning|afternoon|evening|night)|tomorrow|tonight|this (morning|afternoon|evening)|in the morning|in an? hour|in half an? hour|in \\d+ (minutes?|mins?|hours?)|at \\d{1,2}(:\\d{2})?\\s*(am|pm)|on (sunday|monday|tuesday|wednesday|thursday|friday|saturday)|next (sunday|monday|tuesday|wednesday|thursday|friday|saturday)|(sunday|monday|tuesday|wednesday|thursday|friday|saturday)|this weekend|today)\\s*$")
    fun addReminder(item: String, whenText: String, nowMs: Long = host.now()): Reminder? {
        val it = item.replace(Regex("^(remind me to|remind me|please)\\s+"), "").replace(Regex("^(to\\s+)?(buy|get|pick up|order)\\s+"), "").replace(Regex("\\s+for me\\s*$"), "").trim()
        if (it.isEmpty()) return null
        val p = parseWhen(whenText, nowMs) ?: parseWhen("tomorrow morning", nowMs)!!
        val r = Reminder("${host.now()}-${(Math.random() * 1000).toInt()}", it, p.at, p.label, false, host.now())
        saveReminders(reminders() + r)
        return r
    }
    /** reminders.js dueLine — spoken when the app opens / at the greeting. Marks them spoken. */
    fun takeDueLine(nowMs: Long = host.now()): String {
        val all = reminders(); val due = all.filter { !it.done && it.`when` <= nowMs }
        if (due.isEmpty()) return ""
        due.forEach { it.done = true }
        saveReminders(all)
        return due.joinToString(" ") { "Reminder: buy ${it.item}." } + " Say \"add it to my list\" to add it."
    }
    private fun reminderCommand(t: String): String? {
        if (Regex("^(what are|show|list|read)?\\s*(my )?reminders?\\b").containsMatchIn(t) && !t.contains("remind me")) {
            val l = activeReminders()
            say(if (l.isNotEmpty()) "Your reminders: " + l.joinToString(", ") { "buy ${it.item} ${it.label}" } + "." else "You have no reminders set.")
            return "reminders"
        }
        if (Regex("^(cancel|forget|remove|delete)\\b").containsMatchIn(t) && t.contains("reminder") && !Regex("running[ -]low|running out").containsMatchIn(t)) {
            val what = t.replace(Regex("^(cancel|forget|remove|delete)\\s+(my\\s+|the\\s+)?"), "").replace(Regex("\\s*reminder(s)?\\s*$"), "").trim()
            val all = reminders().toMutableList()
            val i = if (what.isEmpty()) -1 else all.indexOfFirst { !it.done && (it.item.lowercase() == what || it.item.lowercase().contains(what) || what.contains(it.item.lowercase())) }
            if (i >= 0) { val r = all.removeAt(i); saveReminders(all); say("Reminder cancelled: buy ${r.item}.") } else say("I couldn't find a reminder for that.")
            return "reminders"
        }
        if (Regex("^remind me\\b").containsMatchIn(t)) {
            val m = WHEN_TAIL.find(t)
            val item = if (m == null) t else t.substring(0, m.range.first).trim()
            val r = addReminder(item, m?.value?.trim().orEmpty())
            say(if (r == null) "I couldn't understand that reminder. Say it like: remind me to buy milk tomorrow." else "Reminder set: buy ${r.item} ${r.label}.")
            return "reminders"
        }
        return null
    }

    // ------------------------------------------------------------ first-run tour (tour.js)
    fun tourSeen() = !host.get(K_TOUR_SEEN).isNullOrEmpty()
    fun tourEnabled() = host.get(K_TOUR_ON) != "off"
    fun tourShouldPlay() = !tourSeen() && tourEnabled()
    fun playTour(force: Boolean = false): Boolean {
        if (!force && !tourShouldPlay()) return false
        host.put(K_TOUR_SEEN, "1"); tourPlaying = true
        say(tourText())
        return true
    }
    fun tourDone() { tourPlaying = false }
    /** The tour words for the opening greeting (first run only); marks it heard. */
    fun takeTourText(): String? { if (!tourShouldPlay()) return null; host.put(K_TOUR_SEEN, "1"); tourPlaying = true; return tourText() }
    fun setTour(on: Boolean) = host.put(K_TOUR_ON, if (on) "on" else "off")
    private fun tourCommand(t: String): String? {
        if (Regex("^(skip|stop) (the )?tour$").matches(t) || (tourPlaying && Regex("^(skip|stop)$").matches(t))) { tourPlaying = false; host.put(K_TOUR_SEEN, "1"); host.stopSpeaking(); return "tour" }   // = tour.js skip(): stops at once, says nothing
        if (Regex("^(replay|play|show|give) (the )?tour$").matches(t) || t == "tour" || t == "show me the tour" || Regex("^(show me |tell me )?how (does )?(it|this|ain ?shop) works?$").matches(t) || t == "how it works" || t == "replay the tour") { playTour(force = true); return "tour" }
        if (Regex("turn (the )?tour off").containsMatchIn(t) || t == "tour off") { setTour(false); say("The tour is off."); return "tour" }
        if (Regex("turn (the )?tour on").containsMatchIn(t) || t == "tour on") { setTour(true); say("The tour plays the first time the app opens."); return "tour" }
        // tour.js: help / what can you do / what are the options → the tour (a pending which-kind question is answered first in AppViewModel)
        if (Regex("^(help|about|about the app|about ain ?shop|what can you do|what can i say|what are the options|common questions|questions)$").matches(t)) { playTour(force = true); return "tour" }
        return null
    }

    // ------------------------------------------------------------ rating ask (ratings.js)
    private fun ratings(): Ratings = load<Ratings>(K_RATINGS) ?: Ratings()
    /** After a completed shop (a buy tap): at most once every 60 days, from the 3rd shop, a no is forever. */
    fun shopDone(now: Long = host.now()): Boolean {
        val st = ratings()
        st.shops++
        val ask = !st.never && !st.rated && st.shops >= ASK_AFTER_SHOPS && (st.lastAsk == 0L || now - st.lastAsk >= ASK_GAP_MS)
        if (ask) { st.lastAsk = now; pendingRating = true }
        save(K_RATINGS, st)
        return ask
    }
    /** The rating question, spoken after the store page opened (separate so it never cuts the buy line). */
    fun ratingQuestion(): String? = if (pendingRating) RATING_ASK else null
    private fun ratingAnswer(t: String): Boolean {
        pendingRating = false
        if (Regex("^(yes|yeah|yep|sure|ok|okay)$").matches(t)) { val st = ratings(); st.rated = true; save(K_RATINGS, st); say("Thank you. Opening the Google Play rating page."); host.openUrl(REVIEW_URL); return true }
        if (Regex("^(no|nope|never|not now)$").matches(t)) { val st = ratings(); st.never = true; save(K_RATINGS, st); say("Okay, I will not ask again."); return true }
        return false
    }

    // ------------------------------------------------------------ wake word (wakeword.js; foreground only)
    fun wakeOn() = host.get(K_WAKE) == "on"
    private fun wakeCommand(t: String): Boolean {
        if (Regex("\\b(turn on|switch on|enable|start) (the )?wake word\\b").containsMatchIn(t) || Regex("\\bwake word on\\b").containsMatchIn(t) || Regex("\\bturn (the )?wake word on\\b").containsMatchIn(t)) {
            if (!host.wakeSupported()) { say("Wake word listening is not available here. Tap the talk button instead."); return true }
            host.put(K_WAKE, "on")
            if (host.setWake(true)) say("Wake word on. While the app is open, say Hey AIN Shop and I will listen. It cannot listen when the app is closed.")
            else say("Wake word is on, but listening could not start here. While the app is open, say Hey AIN Shop, or tap the talk button.")
            return true
        }
        if (Regex("\\b(turn off|switch off|disable|stop) (the )?wake word\\b").containsMatchIn(t) || Regex("\\bwake word off\\b").containsMatchIn(t) || Regex("\\bturn (the )?wake word off\\b").containsMatchIn(t)) {
            host.put(K_WAKE, "off"); host.setWake(false)
            say("Wake word off. Tap the talk button when you want me to listen.")
            return true
        }
        return false
    }

    // ------------------------------------------------------------ email us feedback by voice (turntalk.js)
    private fun addressLine() = "You can also email us yourself at $FEEDBACK_EMAIL."
    private fun spelledLine() = "That is: a, i, n, s, h, o, p, dot, a, c, c, e, s, s, i, b, l, e, at gmail, dot, com."
    private val FEEDBACK_TRIGGERS = listOf(
        Regex("\\b(send|email|write|give|leave|share)\\b[^.]{0,30}\\b(feedback|an? email|a message)\\b", RegexOption.IGNORE_CASE),
        Regex("\\bi (want|need|would like) (to )?(send )?(an? )?(email|feedback)\\b", RegexOption.IGNORE_CASE),
        Regex("^feedback[.!]?$", RegexOption.IGNORE_CASE),
        Regex("שלח(י)? (משוב|אימייל|מייל|הודעה)"), Regex("אני רוצה (לשלוח )?(משוב|אימייל|מייל)"), Regex("^משוב[.!]?$"),
    )
    fun feedbackTrigger(text: String): Boolean { val t = text.trim(); return t.isNotEmpty() && t.length <= 80 && FEEDBACK_TRIGGERS.any { it.containsMatchIn(t) } }
    private fun spellAsk(text: String): Boolean {
        val t = text.trim().lowercase(Locale.US)
        return Regex("\\bspell\\b").containsMatchIn(t) || Regex("what('s| is) (your|the) (e-?mail|address)").containsMatchIn(t) || Regex("\\b(repeat|say) (the|that|it|your e-?mail|the address)( again)?[.!]?$").containsMatchIn(t)
    }
    private fun emailAddressCommand(text: String): Boolean {
        val t = text.trim().lowercase(Locale.US)
        if (!Regex("^(what('s| is) (your|the) (e-?mail( address)?|address)|how (do|can) i (e-?mail|contact) (you|ain ?shop)|your e-?mail( address)?|e-?mail address)[.?!]?$").matches(t)) return false
        say(addressLine() + " " + spelledLine() + " Or just say send feedback, and tell me here.")
        return true
    }
    fun feedbackStart() {
        val kept = host.get(K_FEEDBACK_PENDING).orEmpty()
        if (kept.isNotEmpty()) { pendingFeedback = arrayOf("confirm", kept); say("You have feedback that did not send yet: $kept. Say yes to send it now, or cancel."); return }
        pendingFeedback = arrayOf("dictate", "")
        say("Tell me your feedback. Say it all, then stop talking. " + addressLine())
    }
    private fun feedbackReadBack() { val f = pendingFeedback ?: return; f[0] = "confirm"; say("You said: ${f[1]}. Say yes to send it, add more, or cancel.") }
    private fun feedbackSendNow() {
        val text = pendingFeedback?.get(1).orEmpty(); pendingFeedback = null
        if (text.isEmpty()) return
        host.post("/api/feedback", JsonObject().apply { addProperty("text", text); addProperty("lang", "en"); addProperty("app", "AIN Shop · Android") }) { j ->
            if (j != null && j.get("ok")?.asBoolean == true) {
                host.put(K_FEEDBACK_PENDING, null)
                say(if (j.get("sent")?.asBoolean == true) "Sent. Thank you — your feedback is on its way to AIN Shop." else "Saved. Thank you — AIN Shop will read your feedback.")
            } else {
                host.put(K_FEEDBACK_PENDING, text)
                say("I could not send it right now, but I kept your words. Say send feedback to try again.")
            }
        }
    }
    private fun feedbackHandle(text: String): Boolean {
        val f = pendingFeedback ?: return false
        val t = text.trim(); val low = t.lowercase(Locale.US)
        if (Regex("^(cancel|never ?mind|forget it|stop)[.!]?$").matches(low) || Regex("^(בטל|עזוב)[.!]?$").matches(t)) { pendingFeedback = null; say("Okay, cancelled. Nothing was sent."); return true }
        if (spellAsk(t)) { say(addressLine() + " " + spelledLine() + " " + if (f[0] == "dictate") "Now tell me your feedback." else "Say yes to send your feedback, add more, or cancel."); return true }
        if (f[0] == "dictate") { if (t.isEmpty()) return true; f[1] = if (f[1].isNotEmpty()) f[1] + " " + t else t; feedbackReadBack(); return true }
        if (Regex("\\b(add more|more|continue)\\b").containsMatchIn(low)) { f[0] = "dictate"; say("Go ahead, I am listening."); return true }
        val yn = yesNo(t)
        if (yn == "yes" || Regex("\\b(send it|send|yes)\\b").containsMatchIn(low)) { feedbackSendNow(); return true }
        if (yn == "no") { pendingFeedback = null; say("Okay, not sent."); return true }
        if (t.length > 12) { f[1] = t; feedbackReadBack(); return true }
        say("Say yes to send it, add more, or cancel.")
        return true
    }

    // ------------------------------------------------------------ kosher (koshersymbols.js)
    /** (asked symbol or null, product words or null), or null when not a kosher question. */
    private fun kosherCommand(t: String): Pair<String?, String?>? {
        val sym = "(ou|ok|star[-\\s]?k|triangle\\s+k|crc|badatz|kof[-\\s]?k)"
        Regex("^(?:is|does)\\s+(?:this|that|it)\\s+(?:have\\s+)?(?:an?\\s+)?$sym(?:\\s+symbol)?\\s*$").find(t)?.let { return it.groupValues[1].replace(Regex("[-\\s]+"), " ").trim() to null }
        Regex("^what\\s+(?:kosher\\s+)?symbol\\s+does\\s+(?:the\\s+)?(.+?)\\s+have\\s*$").find(t)?.let { val w = it.groupValues[1].trim(); return null to (if (Regex("^(this|that|it)$").matches(w)) null else w) }
        if (Regex("^(?:is|does)\\s+(?:this|that|it)\\s+kosher\\s*$").matches(t)) return null to null
        if (Regex("^what\\s+kosher\\s+symbol").containsMatchIn(t)) return null to null
        return null
    }

    // ------------------------------------------------------------ live voice (Better) tools → the same features
    /** A tool the live call asked for that Android did not have: run it here and return what she should say. */
    fun liveTool(name: String, args: JsonObject): String? {
        val said = ArrayList<String>()
        fun s(k: String) = args.get(k)?.takeIf { it.isJsonPrimitive }?.asString.orEmpty()
        val phrase = when (name) {
            "set_reminder" -> "remind me to buy ${s("item")} ${s("when")}".trim()
            "list_reminders" -> "what are my reminders"
            "cancel_reminder" -> "cancel ${s("item")} reminder"
            "savings_tally" -> "how much have i saved"
            "app_tour" -> if (s("topic") == "questions") null else "replay the tour"
            "carts_read" -> if (s("store").isNotBlank()) { readCartsCaptured(s("store"), said); return said.joinToString(" ") } else "all my carts"
            "send_feedback" -> { val tx = s("text"); if (tx.isBlank()) return null; pendingFeedback = arrayOf("confirm", tx); feedbackSendNow(); return "Sending their feedback now; tell them the result when it comes." }
            else -> null
        } ?: return null
        val saved = captured; captured = said
        try { if (!handle(phrase)) return null } finally { captured = saved }
        return said.joinToString(" ").ifBlank { null }
    }
    private var captured: MutableList<String>? = null
    private fun readCartsCaptured(store: String, out: MutableList<String>) { val saved = captured; captured = out; try { readCarts(store) } finally { captured = saved } }
    /** Every spoken line goes through here: captured for a live tool, else spoken by the host. */
    private fun say(line: String) { val c = captured; if (c != null) c.add(line) else host.say(line) }
}

/** koshersymbols.js — report-only: reads the symbols a listing shows, never a verdict, never a filter. */
object Kosher {
    private class Sym(val name: String, val textRe: Regex, val labelRe: Regex, val upper: Boolean = false)
    private val SYMBOLS = listOf(
        Sym("OU", Regex("\\bOU(?:-[DPM])?\\b", RegexOption.IGNORE_CASE), Regex("\\bOU(?:-[DPM])?\\b", RegexOption.IGNORE_CASE), upper = true),
        Sym("Star-K", Regex("star[-\\s]?k", RegexOption.IGNORE_CASE), Regex("star[-\\s]?k", RegexOption.IGNORE_CASE)),
        Sym("Triangle K", Regex("triangle\\s+k", RegexOption.IGNORE_CASE), Regex("triangle\\s+k", RegexOption.IGNORE_CASE)),
        Sym("Kof-K", Regex("kof[-\\s]?k", RegexOption.IGNORE_CASE), Regex("kof[-\\s]?k", RegexOption.IGNORE_CASE)),
        Sym("CRC", Regex("\\bCRC\\b|\\bcRc\\b"), Regex("\\bCRC\\b|\\bcRc\\b", RegexOption.IGNORE_CASE)),
        Sym("Badatz", Regex("badatz", RegexOption.IGNORE_CASE), Regex("badatz", RegexOption.IGNORE_CASE)),
        Sym("OK", Regex("\\bOK\\s+kosher\\b|\\bkosher\\s+OK\\b|\\bOK\\s+certified\\b|\\bcertified\\s+OK\\b", RegexOption.IGNORE_CASE), Regex("^\\s*OK\\s*$", RegexOption.IGNORE_CASE)),
    )
    private fun article(name: String) = if (Regex("^(OU|OK)\\b").containsMatchIn(name)) "an" else "a"
    fun symbolsOf(p: Product): List<String> {
        val text = listOfNotNull(p.title, p.shortName).filter { it.isNotBlank() }.joinToString(" ")
        val found = ArrayList<String>()
        SYMBOLS.forEach { s -> s.textRe.find(text)?.let { m -> val hit = if (s.upper) m.value.uppercase(Locale.US) else s.name; if (hit !in found) found.add(hit) } }
        return found
    }
    private val MAP = mapOf("ou" to "OU", "ok" to "OK", "star k" to "Star-K", "triangle k" to "Triangle K", "kof k" to "Kof-K", "crc" to "CRC", "badatz" to "Badatz")
    fun answerFor(p: Product, asked: String?): String {
        val syms = symbolsOf(p)
        if (asked != null) {
            val want = MAP[Extras.norm(asked).replace(Regex("[-\\s]+"), " ").trim()] ?: return "I can check for OU, OK, Star-K, Triangle K, CRC, Badatz or Kof-K — which one do you mean?"
            return if (syms.contains(want)) "Yes — it shows ${article(want)} $want symbol." else "No — I don't see ${article(want)} $want symbol listed for this one."
        }
        if (syms.isEmpty()) return "I don't see a kosher symbol listed for this one."
        if (syms.size == 1) return "It has ${article(syms[0])} ${syms[0]} symbol."
        return "It has " + syms.dropLast(1).joinToString(", ") + " and " + syms.last() + " symbols."
    }
}
