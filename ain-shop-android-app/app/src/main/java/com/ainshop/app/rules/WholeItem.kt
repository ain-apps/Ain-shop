package com.ainshop.app.rules

// AIN Shop — whole-sentence item rules (phase 2, Dec 22, 2026). Kotlin port of
// the web wholeitem.js (the iPhone app runs that file); parity/wholeitem.json,
// made by running the web file, must give the same answers (WholeItemParityTest).
//
// Nati's test: "Sam Edelman shoes size 10" was searched as "sam", "edelman",
// "edelman set", "sam edelman size 10" — a pause made each piece a turn, and a
// which-kind answer dropped the brand and size. General rules, never one brand:
//   isFragment  an unfinished sentence ("sam", "find me steve", "socks size")
//   merge       the held piece + the next words = one sentence
//   wholeQuery  a search that is only part of his sentence -> the whole sentence
//   keepParts   a which-kind answer keeps brand, size, men's/women's
object WholeItem {
    const val HOLD_MS = 2500L
    const val JOIN_MS = 9000L
    private const val MAX_TURNS = 3

    val MULTI_BRANDS = listOf(
        "sam edelman", "steve madden", "new balance", "calvin klein", "michael kors", "ralph lauren", "polo ralph lauren",
        "tommy hilfiger", "the north face", "north face", "under armour", "kate spade", "tory burch", "vince camuto",
        "cole haan", "kenneth cole", "dr martens", "doc martens", "stuart weitzman", "marc fisher", "franco sarto",
        "dolce vita", "free people", "true religion", "american eagle", "old navy", "banana republic", "j crew",
        "ann taylor", "anne klein", "nine west", "hush puppies", "jessica simpson", "betsey johnson", "lucky brand",
        "perry ellis", "hugo boss", "giorgio armani", "emporio armani", "ray ban", "tommy bahama", "stride rite",
        "see kai run", "dr scholls", "jimmy choo", "christian louboutin", "salvatore ferragamo", "ted baker",
        "kurt geiger", "tom ford", "yves saint laurent", "saint laurent", "estee lauder", "la roche posay",
        "bath and body works", "victorias secret", "urban decay", "too faced", "fenty beauty", "burts bees",
        "black and decker", "black decker", "kitchen aid", "instant pot", "le creuset", "all clad", "mr coffee",
        "hamilton beach", "dirt devil", "fisher price", "melissa and doug", "hot wheels", "baby einstein",
        "dr browns", "johnson and johnson", "hoka one one", "on running", "brooks running", "sperry top sider",
        "rocket dog", "blowfish malibu", "birkenstock arizona", "ugg australia", "la canadienne", "mac cosmetics",
        "beats by dre", "bose quietcomfort", "apple watch", "samsung galaxy", "google pixel", "lands end", "eddie bauer",
        "l l bean", "ll bean", "columbia sportswear", "vera bradley", "coach outlet", "marc jacobs", "mark jacobs",
        "cuisinart griddler", "shark navigator", "royal canin", "blue buffalo", "purina pro plan",
    )
    val SINGLE_BRANDS = ("nike adidas puma reebok asics skechers vans converse crocs toms sorel ugg clarks merrell keen timberland " +
        "birkenstock hoka brooks saucony mizuno fila columbia patagonia lululemon gap zara uniqlo levis wrangler carhartt " +
        "sony samsung apple bose jbl lg dyson shark ninja cuisinart keurig kitchenaid lego hasbro mattel pampers huggies " +
        "loreal neutrogena cerave olay dove nivea clinique revlon maybelline oakley fossil timex casio seiko pandora " +
        "naturalizer aerosoles rockport ecco sketchers dansko alegria vionic aldo guess").split(" ")

    // Dec 24: EXAMPLES only, same table as the web wholeitem.js BRAND_ALIAS (parity/hearing.json). The fix is ONE
    // general rule in Hearing.soundFix that never reads this table; tests use it as known answers.
    val BRAND_ALIAS: Map<String, String> = linkedMapOf(
        "sketchers" to "skechers", "sketcher" to "skechers", "skecher" to "skechers",
        "doc martens" to "dr martens", "doc marten" to "dr martens", "doctor martens" to "dr martens",
        "mark jacobs" to "marc jacobs", "lulu lemon" to "lululemon", "birken stock" to "birkenstock",
        "new balanced" to "new balance", "under armor" to "under armour", "kate spayed" to "kate spade",
        "tommy hilfigger" to "tommy hilfiger", "calvin kline" to "calvin klein", "michael chorus" to "michael kors",
    )

    private val BRAND_PREFIX: Set<String> = HashSet<String>().apply {
        for (b in MULTI_BRANDS) { val w = b.split(" "); for (k in 1 until w.size) add(w.subList(0, k).joinToString(" ")) }
    }
    private val DANGLE = "and with for in of or the a an some size sized like to from by my your his her their than plus also".split(" ").toSet()
    private val COMMANDS = Regex("^(?:yes|yeah|yep|yup|no|nope|ok|okay|sure|stop|wait|next|more|back|again|repeat|cancel|thanks|thank you|hi|hello|hey|help|buy it|buy|open it|that one|this one|number \\w+|(?:the )?(?:first|second|third|fourth|fifth|last)(?: one)?|one|two|three|four|five|\\d+|any|all|never mind|nevermind|skip|goodbye|bye)$")
    private val LEAD = Regex("^(?:(?:um+|uh+|so|okay|ok|hey|please|and|also|well|oh)\\s+)*(?:(?:i(?: am|'m| m)?\\s+(?:want(?:\\s+to\\s+buy)?|need|would like|wanna|looking for|am looking for|searching for|after)|i'd like|id like|i'm looking for|im looking for|can you (?:find|get|show)(?: me)?|could you (?:find|get|show)(?: me)?|find(?: me)?|get(?: me)?|show(?: me)?|search(?: for)?|look(?:ing)? for|buy(?: me)?|do you have|i want|i need)\\s+)?(?:(?:some|a|an|the|a pair of|pair of)\\s+)?")
    private val TAIL = Regex("\\s+(?:please|for me|thanks|thank you|now|right now|today)$")

    fun norm(s: String?): String = (s ?: "").lowercase()
        .replace(Regex("[\u2019\u2018`]"), "'")
        .replace(Regex("(\\w)'s\\b"), "$1s")
        .replace(Regex("(\\d)\\.(\\d)"), "$1_$2")
        .replace(Regex("[^\\p{L}\\p{N}_'\\s-]+"), " ")
        .replace("'", "").replace("-", " ")
        .replace("_", ".")
        .replace(Regex("\\s+"), " ").trim()

    private fun words(s: String?): List<String> { val n = norm(s); return if (n.isEmpty()) emptyList() else n.split(" ") }

    fun stripLead(s: String?): String {
        var t = norm(s)
        while (true) {
            val prev = t
            t = TAIL.replace(LEAD.replaceFirst("$t ", "").trim(), "").trim()
            if (t == prev || t.isEmpty()) break
        }
        return t
    }

    // Test 137 (= web wholeitem.js ordinaryUse / completesBrand): a brand's first word right after
    // "the / a / my / this …" is an ordinary word ("or the kitchen" is a room, not "Kitchen Aid").
    private val DET = "the a an my your our his her their this that these those some any".split(" ").toSet()
    private fun ordinaryUse(full: List<String>?, word: String): Boolean {
        if (full == null) return false
        for (j in full.size - 1 downTo 1) if (full[j] == word) return full[j - 1] in DET && (full[j - 1] + " " + word) !in BRAND_PREFIX
        return false
    }
    private fun endsWithBrandPrefix(w: List<String>, full: List<String>? = null): Boolean {
        for (k in minOf(3, w.size) downTo 1) {
            val tail = w.subList(w.size - k, w.size).joinToString(" ")
            if (tail in BRAND_PREFIX) {
                if (k == 1 && ordinaryUse(full, tail)) continue   // test 137
                return true
            }
        }
        return false
    }
    private val MULTI_SET: Set<String> = MULTI_BRANDS.toSet()
    /** Test 137: the last word(s) of one piece + the first word(s) of the next make a multi-word brand. */
    fun completesBrand(prev: String?, next: String?): Boolean {
        val p = words(prev); val n = words(next)
        if (p.isEmpty() || n.isEmpty()) return false
        for (k in 1..minOf(3, p.size)) {
            val tail = p.subList(p.size - k, p.size).joinToString(" ")
            if (tail !in BRAND_PREFIX) continue
            for (m in 1..minOf(3, n.size)) if ((tail + " " + n.subList(0, m).joinToString(" ")) in MULTI_SET) return true
        }
        return false
    }

    fun isFragment(text: String?): Boolean {
        val t = norm(text)
        if (t.isEmpty() || COMMANDS.matches(t)) return false
        val w = t.split(" ")
        if (w.size > 7) return false
        if (w.last() in DANGLE) return true
        val core = stripLead(t)
        if (core.isEmpty()) return true
        val cw = core.split(" ")
        return cw.size <= 3 && endsWithBrandPrefix(cw, w)
    }
    fun holdMs(text: String?): Long = if (isFragment(text)) HOLD_MS else 0L

    private fun containsSeq(hay: List<String>, needle: List<String>): Boolean {
        if (needle.isEmpty() || needle.size > hay.size) return false
        return (" " + hay.joinToString(" ") + " ").contains(" " + needle.joinToString(" ") + " ")
    }

    fun merge(prev: String?, next: String?): String {
        val p = words(prev); val n = words(next)
        if (p.isEmpty()) return n.joinToString(" ")
        if (n.isEmpty()) return p.joinToString(" ")
        val pc = words(stripLead(prev)); val nc = words(stripLead(next))
        if (containsSeq(n, p) || (pc.isNotEmpty() && containsSeq(nc, pc))) return n.joinToString(" ")
        if (containsSeq(p, n)) return p.joinToString(" ")
        for (k in minOf(p.size, n.size) downTo 1) {
            if (p.subList(p.size - k, p.size).joinToString(" ") == n.subList(0, k).joinToString(" ")) return (p + n.subList(k, n.size)).joinToString(" ")
        }
        // test 137 (= web): every item word of the held piece is in the new words — the new words alone, no doubled word
        val pcc = content(prev); val ncc = content(next)
        if (pcc.isNotEmpty() && pcc.all { it in ncc }) return n.joinToString(" ")
        val nn = if (nc.isNotEmpty()) nc else n
        return (p + nn).joinToString(" ")
    }

    private val ALL_BRANDS = MULTI_BRANDS.sortedWith(compareByDescending<String> { it.split(" ").size }.thenByDescending { it.length })
    fun brandIn(text: String?): String {
        val s = " " + norm(text) + " "
        for (b in ALL_BRANDS) if (s.contains(" $b ")) return b
        for (b in SINGLE_BRANDS) if (s.contains(" $b ")) return b
        return ""
    }
    private val NUMW = "one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen".split(" ")
    private val SIZE_RE = Regex("\\bsize\\s+((?:\\d+(?:\\.\\d+)?|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen)(?:\\s+and a half|\\s+half)?(?:\\s+(?:wide|narrow|w|m))?|x*s|small|medium|large|x+l|xl|xxl|xxxl|extra large|extra small|petite|plus)\\b")
    fun sizeOf(text: String?): String {
        val m = SIZE_RE.find(norm(text)) ?: return ""
        val v = Regex("^(\\w+)").replace(m.groupValues[1]) { x -> val i = NUMW.indexOf(x.value); if (i >= 0) (i + 1).toString() else x.value }
        return "size $v"
    }
    fun audienceOf(text: String?): String {
        val t = " " + norm(text) + " "
        if (Regex(" (?:women|womens|woman|ladies|lady|girls) ").containsMatchIn(t)) return if (t.contains("girls")) "girls" else "womens"
        if (Regex(" (?:men|mens|man|guys|boys) ").containsMatchIn(t)) return if (t.contains("boys")) "boys" else "mens"
        if (Regex(" (?:kids|kid|children|childrens|toddler|baby) ").containsMatchIn(t)) return "kids"
        return ""
    }

    fun keepParts(original: String?, chosen: String?): String {
        var out = norm(chosen)
        if (out.isEmpty()) return chosen ?: ""
        val b = brandIn(original); val s = sizeOf(original); val a = audienceOf(original)
        if (a.isNotEmpty() && audienceOf(out).isEmpty()) out = "$a $out"
        if (b.isNotEmpty() && !" $out ".contains(" $b ")) out = "$b $out"
        if (s.isNotEmpty() && sizeOf(out).isEmpty()) out = "$out $s"
        return out
    }

    private val FILL = ("i me my you we a an the some any find get show search look looking for want need would like please buy can could " +
        "to of in on with and or that this it them those these just also really um uh so okay ok hey pair one ones me").split(" ").toSet()
    private val SHAPE = "under below over above less more than around about dollars dollar bucks cheap cheaper cheapest near nearby me store stores online delivery pickup fast today now".split(" ").toSet()
    private val PRICE_RE = Regex("\\b(?:under|below|less than|over|above|more than|around|about|up to|no more than)\\s+\\$?\\d+(?:\\.\\d+)?\\s*(?:dollars?|bucks|usd)?")
    private val PRICE_WORDS_RE = Regex("\\b(?:under|below|less than|over|above|more than|around|about|up to|no more than)\\s+(?:[a-z]+\\s+){0,4}?(?:dollars?|bucks)\\b")
    private fun noPrice(s: String) = PRICE_WORDS_RE.replace(PRICE_RE.replace(norm(s), " "), " ").replace(Regex("\\s+"), " ").trim()
    private fun segments(s: String): List<String> {
        var t = " " + norm(s) + " "
        for (b in MULTI_BRANDS) if (b.contains(" and ")) t = t.split(" $b ").joinToString(" " + b.replace(" ", "~") + " ")
        return t.split(Regex(",| and | plus | also | then ")).map { it.replace("~", " ").trim() }.filter { it.isNotEmpty() }
    }
    private fun stem(w: String) = if (w.length > 3) w.replace(Regex("(?:es|s)$"), "") else w
    private fun content(s: String?) = words(s).filter { it !in FILL }.map { stem(it) }

    data class Turn(val text: String, val at: Long)

    fun sentenceOf(turns: List<Turn>, now: Long?): String {
        val list = turns.filter { it.text.isNotEmpty() && (now == null || now - it.at < 120_000L) }
        if (list.isEmpty()) return ""
        var i = list.size - 1; var s = norm(list[i].text); var used = 1
        while (i > 0 && used < MAX_TURNS) {
            val prev = list[i - 1]; val cur = list[i]
            if (cur.at - prev.at > JOIN_MS) break
            val pc = content(prev.text); val sc = content(s)
            val refine = sc.isNotEmpty() && sc.all { it in SHAPE || Regex("^\\d").containsMatchIn(it) || it == "size" || it == "wide" || it == "narrow" || it in NUMW }
            val subset = pc.isNotEmpty() && pc.all { it in sc }
            if (subset) { i--; used++; continue }
            if (!(isFragment(prev.text) || completesBrand(prev.text, s) || refine || pc.size <= 1)) break
            s = merge(prev.text, s); i--; used++
        }
        return s
    }

    fun wholeQuery(query: String?, turns: List<Turn>, now: Long?): String {
        val q = query ?: ""
        var sent = noPrice(sentenceOf(turns, now))
        if (sent.isEmpty()) return q
        val segs = segments(sent)
        if (segs.size > 1) {
            val qq = content(q)
            val seg = segs.firstOrNull { sg -> val c2 = content(sg); qq.isNotEmpty() && qq.all { it in c2 } } ?: return q
            sent = seg
        }
        val qc = content(q); val sc = content(sent)
        if (qc.isEmpty() || sc.isEmpty()) return q
        if (!qc.all { it in sc }) return q
        val extra = sc.filter { it !in qc && it !in SHAPE }
        if (extra.isEmpty()) return q
        val whole = stripLead(sent)
        return whole.ifEmpty { q }
    }

    /** The spoken ask when only a piece was heard (turntalk.js fragmentAsk). */
    fun fragmentAsk(text: String?): String {
        val t = (text ?: "").trim().replace(Regex("[.?!,]+$"), "")
        return "I heard " + (if (t.isNotEmpty()) "\"$t\"" else "part of it") + ". Say the whole thing, the brand and the item, and I'll find it."
    }
}
