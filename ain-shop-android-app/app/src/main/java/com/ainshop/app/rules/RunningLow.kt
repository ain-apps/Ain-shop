package com.ainshop.app.rules

// AIN Shop — optional "running low" reminders (port of runninglow.js;
// Nati, Dec 20, 2026: "running-low should be optional by any user").
// RULES (same as iPhone/web):
//   1. OFF by default, for everyone. Turned on only by the person.
//   2. The person picks where it applies: food, clothes, daily things, or all.
//   3. The ONLY purchase signal is the person's own words ("I bought milk").
//      Searches, taps, Buy buttons and store opens NEVER count.
//   4. The ONLY timing is what the person said ("I buy milk every week").
//   5. When off: nothing. When due: ONE calm line, once per purchase. Never
//      searches, never opens a store, never asks to buy.
// Stored on this phone only (LocalStore, as JSON). Parity fixture: parity/runninglow.json.

data class RunLowItem(
    val name: String,
    val cat: String,
    var everyDays: Int? = null,
    var bought: MutableList<Long> = mutableListOf(),
    var mentionedFor: Long? = null,
)

data class RunLowState(
    var on: Boolean = false,
    var cats: MutableList<String> = mutableListOf(),
    var items: MutableList<RunLowItem> = mutableListOf(),
    /** one turn only, after "turn on running low" (not saved) */
    @Transient var pendingCats: Boolean = false,
)

object RunningLow {
    private const val DAY = 86_400_000L
    private val CATS = listOf("food", "clothes", "daily", "all")
    private val CAT_WORDS = mapOf("food" to "food", "clothes" to "clothes", "daily" to "daily things", "all" to "everything you buy")

    fun norm(s: String?): String =
        (s ?: "").lowercase().replace(Regex("[’‘]"), "'").replace(Regex("[^a-z0-9\\s'-]"), " ").replace(Regex("\\s+"), " ").trim()

    fun cleanName(s: String?): String =
        norm(s).replace(Regex("^(some|the|a|an|my|more|new|another|extra)\\s+"), "").replace(Regex("\\s+(today|yesterday|this morning|this week|already|again)$"), "").trim()

    private val FOOD = Regex("\\b(milk|eggs?|bread|butter|cheese|yogh?urt|coffee|tea|sugar|flour|rice|pasta|noodles|cereal|oat(meal|s)?|snacks?|cookies?|crackers?|chips|juice|soda|water|fruit|apples?|bananas?|oranges?|grapes|berries|vegetables?|veggies|tomato(es)?|potato(es)?|onions?|carrots?|lettuce|salad|meat|chicken|beef|fish|salmon|tuna|turkey|soup|beans|lentils|honey|jam|peanut butter|oil|olive oil|salt|pepper|spices?|sauce|ketchup|chocolate|candy|nuts|baby food|formula|wine|beer|challah|matzah?|hummus|tofu|ice cream|frozen|pizza|bagels?)\\b")
    private val CLOTHES = Regex("\\b(socks?|underwear|undershirts?|t-?shirts?|shirts?|tights|stockings|bras?|pajamas|pants|jeans|leggings|dress(es)?|skirts?|sweaters?|hoodies?|jackets?|coats?|hats?|gloves|scarf|scarves|shoes?|sneakers?|boots|slippers|sandals|clothes|clothing|kippah|yarmulke)\\b")
    private val DAILY = Regex("\\b(soap|shampoo|conditioner|toothpaste|toothbrush(es)?|floss|mouthwash|deodorant|lotion|sunscreen|detergent|bleach|cleaner|dish soap|dishwasher|laundry|paper towels?|toilet paper|tissues?|napkins?|trash bags?|garbage bags?|batteries|battery|pet food|dog food|cat food|litter|diapers?|wipes|vitamins?|medicine|pills|band-?aids?|razors?|shaving|feminine|pads|tampons|sponges?|foil|plastic wrap|ziploc|light ?bulbs?|candles|cotton|q-?tips|contact lens)\\b")

    fun categoryOf(name: String?): String {
        val t = norm(name)
        if (t.isEmpty()) return "other"
        if (DAILY.containsMatchIn(t)) return "daily"
        if (CLOTHES.containsMatchIn(t)) return "clothes"
        if (FOOD.containsMatchIn(t)) return "food"
        return "other"
    }

    private fun covers(st: RunLowState, cat: String) = "all" in st.cats || cat in st.cats

    fun parseCats(s: String?): List<String>? {
        val t = norm(s)
        if (t.isEmpty()) return null
        if (Regex("\\b(everything|anything|all of it|all things|all|whatever)\\b").containsMatchIn(t)) return listOf("all")
        val out = ArrayList<String>()
        if (Regex("\\b(food|foods|groceries|grocery)\\b").containsMatchIn(t)) out.add("food")
        if (Regex("\\b(clothes|clothing)\\b").containsMatchIn(t)) out.add("clothes")
        if (Regex("\\b(daily|everyday|every day|household|toiletries|home)\\b").containsMatchIn(t)) out.add("daily")
        return out.ifEmpty { null }
    }

    private val CAT_FILLER = Regex("\\b(everything|anything|all|of|it|things?|whatever|food|foods|groceries|grocery|clothes|clothing|daily|everyday|every|day|household|toiletries|home|stuff|items?|kinds?|and|or|plus|also|too|the|my|i|we|you|actually|really|usually|buy|get|only|just|please|that|what)\\b")
    fun strictCats(s: String?): List<String>? {
        val t = norm(s)
        if (t.isEmpty() || t.replace(CAT_FILLER, " ").replace(Regex("[\\s,'-]+"), "") != "") return null
        return parseCats(t)
    }

    private val NUMS = mapOf("a" to 1, "an" to 1, "one" to 1, "two" to 2, "three" to 3, "four" to 4, "five" to 5, "six" to 6, "seven" to 7, "eight" to 8, "nine" to 9, "ten" to 10, "couple" to 2, "few" to 3)

    fun parseInterval(s: String?): Int? {
        val t = norm(s).replace(Regex("^(about|around|roughly|every|once (a|every)|each)\\s+"), "").replace(Regex("^(about|around)\\s+"), "").replace(Regex("\\s+(or so|more or less)$"), "")
        if (Regex("^other (day|week|month)$").matches(t)) return if (t.contains("day")) 2 else if (t.contains("week")) 14 else 60
        val m = Regex("^(?:(\\d+|a|an|one|two|three|four|five|six|seven|eight|nine|ten|couple|few)\\s+(?:of\\s+)?)?(day|days|week|weeks|month|months)$").find(t) ?: return null
        val g1 = m.groupValues[1]
        val n = if (g1.isEmpty()) 1 else (NUMS[g1] ?: g1.toIntOrNull() ?: return null)
        if (n < 1 || n > 365) return null
        val unit = m.groupValues[2]
        val d = if (unit.startsWith("day")) n else if (unit.startsWith("week")) n * 7 else n * 30
        return if (d in 1..365) d else null
    }

    fun intervalWords(days: Int): String = when {
        days == 1 -> "every day"
        days % 30 == 0 -> if (days == 30) "every month" else "every ${days / 30} months"
        days % 7 == 0 -> if (days == 7) "every week" else "every ${days / 7} weeks"
        else -> "every $days days"
    }

    private fun agoWords(days: Long) = if (days <= 0) "today" else if (days == 1L) "yesterday" else "$days days ago"

    private fun catList(cats: List<String>): String {
        val w = cats.map { CAT_WORDS[it] ?: it }
        return if (w.size <= 1) w.firstOrNull() ?: "" else w.dropLast(1).joinToString(", ") + " and " + w.last()
    }

    private fun findItem(st: RunLowState, name: String): Int {
        val k = cleanName(name)
        if (k.isEmpty()) return -1
        st.items.indexOfFirst { it.name == k }.let { if (it >= 0) return it }
        return st.items.indexOfFirst { " $k ".contains(" ${it.name} ") || " ${it.name} ".contains(" $k ") }
    }

    private fun getItem(st: RunLowState, name: String): RunLowItem {
        val i = findItem(st, name)
        if (i >= 0) return st.items[i]
        val it = RunLowItem(cleanName(name), categoryOf(name))
        st.items.add(it)
        if (st.items.size > 60) st.items.removeAt(0)
        return it
    }

    private fun lastBought(it: RunLowItem): Long? = it.bought.lastOrNull()

    data class Due(val item: RunLowItem, val since: Long, val lb: Long)

    fun due(st: RunLowState, now: Long, includeMentioned: Boolean): List<Due> {
        if (!st.on || st.cats.isEmpty()) return emptyList()
        val out = ArrayList<Due>()
        for (it in st.items) {
            if (!covers(st, it.cat)) continue
            val lb = lastBought(it) ?: continue
            val every = it.everyDays ?: continue
            val since = Math.floorDiv(now - lb, DAY)
            if (since < every) continue
            if (since > maxOf(120, every * 4)) continue
            if (!includeMentioned && it.mentionedFor == lb) continue
            out.add(Due(it, since, lb))
        }
        out.sortByDescending { it.since.toDouble() / (it.item.everyDays ?: 1) }
        return out
    }

    private fun dueLine(d: Due) = "you said you buy ${d.item.name} ${intervalWords(d.item.everyDays ?: 1)}, and you told me you bought it ${agoWords(d.since)}."

    /** The opening line: at most ONE item, ONCE per purchase. "" when off. Marks it mentioned. */
    fun openingLine(st: RunLowState, now: Long): String {
        val d = due(st, now, false)
        if (d.isEmpty()) return ""
        val first = d[0]
        first.item.mentionedFor = first.lb
        return "Just so you know, " + dueLine(first)
    }

    private const val RL = "(running low|running-low|running out)( reminders?| reminder| feature| alerts?)?"
    private val ON_RE = Regex("^(please )?(turn on|switch on|start|enable|activate|i want|use) (the )?$RL(?: (?:for|on|with) (.+?))?( please)?$")
    private val OFF_RE = Regex("^(please )?(turn off|switch off|stop|disable|cancel|no more|i don't want|i dont want) (the )?$RL( please)?$")
    private val OFF_RE2 = Regex("^(don'?t|do not) (tell me|remind me) (about )?(running low|what i'?m running low on)( any ?more)?$")
    private val CATS_RE = Regex("^(?:set |use |make )?$RL(?: (?:only|just))? (?:for|on|to|covers?|with) (?:only |just )?(.+?)( only)?$")
    private val ASK_RE = Regex("^(what am i running low on|what'?s running low|am i running low( on anything)?|running low|what (do i need|am i out of)|is anything (due|running low))$")
    private val STATUS_RE = Regex("^(is )?$RL (on|off|settings|status)\\??$|^(what is|what'?s) $RL (set to|on for|covering)$")
    private val BOUGHT_RE = Regex("^(?:i )?(?:just |already )?(?:bought|purchased|picked up|ordered and got) (.+?)(?: (today|yesterday|this morning))?$")
    private val EVERY_RE = Regex("^(?:i|we) (?:usually |normally |always |only )?(?:buy|get|need|run out of|go through|use up|finish|replace) (.+?) (?:every|once (?:a|every)|each) (.+)$")
    private val LASTS_RE = Regex("^(?:the |my |a |one )?([a-z0-9' -]+?) (?:lasts(?: me| us)?|(?:will |would )?last (?:me|us)) (?:about |around |for |roughly )?(.+)$")
    private val FORGET_RE = Regex("^(?:stop tracking|stop reminding me about|don'?t remind me about|do not remind me about) (?:the |my )?(.+?)( for running low)?$")
    private val VAGUE = Regex("^(it|that|this|them|those|one|something|stuff|things)$")
    private val QWORD = Regex("^(what|when|how|where|why|who|did|do|does|is|are|was|can|could|should|would)\\b")

    private fun setCats(st: RunLowState, cats: List<String>) { st.cats = if ("all" in cats) mutableListOf("all") else cats.toMutableList(); st.on = true }
    private fun catsSet(st: RunLowState, cats: List<String>): String {
        setCats(st, cats)
        return "Running low is on for ${catList(st.cats)}. I only count things you tell me you bought, like \"I bought milk\", and only remind you if you tell me how often, like \"I buy milk every week\"."
    }

    fun statusLine(st: RunLowState): String = when {
        !st.on -> "Running low is off. Say \"turn on running low\" if you want it."
        st.cats.isEmpty() -> "Running low is on, but it covers nothing yet. Say food, clothes, daily things, or everything you buy."
        else -> "Running low is on for ${catList(st.cats)}."
    }

    private fun askLine(st: RunLowState, now: Long): String {
        if (!st.on || st.cats.isEmpty()) return statusLine(st)
        val d = due(st, now, true)
        if (d.isEmpty()) return "Nothing is due right now. I only count things you tell me you bought, like \"I bought milk\", and how often you buy them, like \"I buy milk every week\"."
        val top = d.take(3)
        top.forEach { it.item.mentionedFor = it.lb }
        return top.mapIndexed { i, x -> (if (i == 0) "You" else "And you") + " " + dueLine(x).removeSuffix(".") }.joinToString(". ") + "."
    }

    /** The line to speak when the words were a running-low command, else null
     *  (the words go on as before). Mutates `st`; the caller saves it. */
    fun handle(text: String, st: RunLowState, now: Long): String? {
        val t = norm(text)
        if (t.isEmpty()) return null
        if (st.pendingCats) {
            st.pendingCats = false
            strictCats(t)?.let { return catsSet(st, it) }
            if (Regex("^(no|nope|never ?mind|not now|cancel)$").matches(t)) return "Okay. Running low stays on, but it covers nothing yet — say \"running low for food\" or another kind whenever you like."
        }
        if (OFF_RE.matches(t) || OFF_RE2.matches(t)) { st.on = false; return "Running low is off. I won't mention it. Say \"turn on running low\" if you ever want it back." }
        ON_RE.find(t)?.let { on ->
            val extra = on.groupValues[6]
            val oc = if (extra.isNotEmpty()) strictCats(extra) else null
            if (oc != null) return catsSet(st, oc)
            if (extra.isNotEmpty()) return null
            st.on = true
            if (st.cats.isNotEmpty()) return "Running low is on for ${catList(st.cats)}."
            st.pendingCats = true
            return "Running low is on. What should it cover — food, clothes, daily things, or everything you buy? You can pick more than one."
        }
        CATS_RE.find(t)?.let { cm -> strictCats(cm.groupValues[3])?.let { return catsSet(st, it) } }
        if (STATUS_RE.matches(t)) return statusLine(st)
        if (ASK_RE.matches(t)) return askLine(st, now)
        if (!st.on) return null
        val ev = EVERY_RE.find(t) ?: LASTS_RE.find(t)
        if (ev != null) {
            val days = parseInterval(ev.groupValues[2])
            val nm = cleanName(ev.groupValues[1])
            if (days != null && nm.isNotEmpty() && !VAGUE.matches(nm) && !QWORD.containsMatchIn(nm)) {
                val it = getItem(st, nm)
                it.everyDays = days
                var line = "Got it — ${it.name}, ${intervalWords(days)}."
                if (!covers(st, it.cat)) line += " Running low only covers ${if (st.cats.isNotEmpty()) catList(st.cats) else "nothing yet"}, so I won't mention it."
                else if (lastBought(it) == null) line += " When you buy it, tell me — say \"I bought ${it.name}\"."
                return line
            }
        }
        BOUGHT_RE.find(t)?.let { b ->
            val bn = cleanName(b.groupValues[1])
            if (bn.isEmpty() || VAGUE.matches(bn)) return "Tell me what you bought — for example, \"I bought milk\"."
            val yesterday = b.groupValues[2] == "yesterday"
            val whenAt = now - if (yesterday) DAY else 0
            val bi = getItem(st, bn)
            bi.bought = (bi.bought + whenAt).takeLast(12).toMutableList()
            var bl = "Got it — you bought ${bi.name} ${if (yesterday) "yesterday" else "today"}."
            if (!covers(st, bi.cat)) bl += " Running low only covers ${if (st.cats.isNotEmpty()) catList(st.cats) else "nothing yet"}, so I won't mention it."
            else if (bi.everyDays == null) bl += " If you tell me how often you buy it — like \"I buy ${bi.name} every week\" — I'll remind you once when it's due."
            return bl
        }
        FORGET_RE.find(t)?.let { fg ->
            val fi = findItem(st, fg.groupValues[1])
            if (fi < 0) return null
            val gone = st.items.removeAt(fi)
            return "Okay, I won't track ${gone.name} any more."
        }
        return null
    }

    @Suppress("unused") private val allCats = CATS
}
