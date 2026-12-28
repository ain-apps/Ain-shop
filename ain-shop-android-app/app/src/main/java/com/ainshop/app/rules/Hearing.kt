package com.ainshop.app.rules

// AIN Shop — hearing rules (free order items 4, 5, 6 — Dec 23, 2026). Kotlin port
// of the web hearing.js (the iPhone app runs that file); parity/hearing.json, made
// by running the web file, must give the same answers (HearingParityTest).
//   hintWords / promptHint  brand + item words the listener is told to expect (item 4)
//   skeleton / soundFix     sound-alike brands and item words put right (item 5)
//   pick                    the alternate hearing most consistent with the catalog (item 5)
//   unsure / resolveAsk     one short question only when really unsure (item 6)
// The words come from HearingVocab.kt (GENERATED, same lists as the web hearvocab.js)
// and the ONE brand list in WholeItem.kt.
object Hearing {
    const val CONF_LOW = 0.4
    const val CLOSE = 0.12
    const val PROMPT_MAX = 700
    private const val HINT_MULTI = 24
    private const val HINT_SINGLE = 24

    data class Alt(val text: String, val confidence: Double = 0.0)
    data class Change(val from: String, val to: String, val kind: String)
    data class Fixed(val text: String, val changes: List<Change>)
    data class Runner(val text: String, val score: Double, val hasItem: Boolean, val ratio: Double)
    data class Pick(
        val text: String, val raw: String, val index: Int, val score: Double, val ratio: Double, val hasItem: Boolean,
        val brand: String, val fragment: Boolean, val confidence: Double?, val changes: List<Change>, val runnerUp: Runner?,
    )
    data class Ask(val ask: Boolean, val kind: String? = null, val line: String? = null, val options: List<String> = emptyList())
    data class Answer(val pick: String? = null, val again: Boolean = false)

    // ---------------------------------------------------------------- words
    private fun norm(s: String?): String = WholeItem.norm(s)
    private fun words(s: String?): List<String> { val n = norm(s); return if (n.isEmpty()) emptyList() else n.split(" ") }
    fun stem(w: String): String {
        if (w.length > 4 && Regex("(ches|shes|xes|ses)$").containsMatchIn(w)) return w.dropLast(2)
        if (w.length > 4 && w.endsWith("ies")) return w.dropLast(3) + "y"
        if (w.length > 3 && w.endsWith("s") && !w.endsWith("ss")) return w.dropLast(1)
        return w
    }
    private val items: Set<String> by lazy { val s = HashSet<String>(); HearingVocab.WORDS.forEach { s.add(it); s.add(stem(it)) }; s }
    private val common: Set<String> by lazy {
        val s = HashSet<String>(HearingVocab.COMMON)
        ("a an the i me my you we some any for with of to in on and or that this it them please find get show search look looking want need would like buy can could just also um uh so okay ok hey pair pairs pack packs set sets one two three four five six seven eight nine ten eleven twelve size sized under over than more less dollars dollar bucks cheap cheaper near store stores mens womens men women kids boys girls")
            .split(" ").forEach { s.add(it) }
        s
    }
    // Dec 24: brand words from the CANONICAL list (a written variant like "sketchers" is not a known word) (= web)
    private val brandWords: Set<String> by lazy { canon.brands.flatMap { it.split(" ") }.toSet() }
    fun isItem(w: String): Boolean = items.contains(w) || items.contains(stem(w))
    fun isKnown(w: String): Boolean = Regex("^\\d").containsMatchIn(w) || common.contains(w) || brandWords.contains(w) || isItem(w)

    // ---------------------------------------------------------------- item 4: hints
    private val SKIP_MULTI = Regex("^(?:the |coach outlet|mark jacobs|black decker|ll bean|l l bean|doc martens|polo ralph)")
    private fun cap(b: String): String = b.split(" ").joinToString(" ") { p ->
        when {
            Regex("^(?:dr|mr)$").matches(p) -> p.replaceFirstChar { it.uppercaseChar() }
            p.length <= 3 && !Regex("[aeiouy]").containsMatchIn(p) -> p.uppercase()
            else -> p.replaceFirstChar { it.uppercaseChar() }
        }
    }
    fun hintWords(max: Int = 0): List<String> {
        val out = ArrayList<String>(); val seen = HashSet<String>()
        fun add(x: String) { val k = x.lowercase(); if (k.isNotEmpty() && seen.add(k)) out.add(x) }
        // Dec 24: a written variant of a brand (found by the general rule, canon.variants) is never a hint (= web)
        val vars = canon.variants.toHashSet()
        WholeItem.MULTI_BRANDS.filter { !vars.contains(it) && !SKIP_MULTI.containsMatchIn(it) }.take(HINT_MULTI).forEach { add(cap(it)) }
        WholeItem.SINGLE_BRANDS.filter { !vars.contains(it) }.take(HINT_SINGLE).forEach { add(cap(it)) }
        HearingVocab.HINT_ITEMS.forEach { add(it) }
        return if (max > 0) out.take(max) else out
    }
    // Dec 24 (= web hearing.js listenHints): his own words first (memory on only, at most 20), then the ONE list.
    const val PERSONAL_MAX = 20
    fun listenHints(personal: List<String>?, max: Int = 0): List<String> {
        val out = ArrayList<String>(); val seen = HashSet<String>()
        fun add(x: String?) { val v = (x ?: "").replace(Regex("\\s+"), " ").trim(); val k = v.lowercase(); if (v.isNotEmpty() && v.length <= 40 && seen.add(k)) out.add(v) }
        (personal ?: emptyList()).takeLast(PERSONAL_MAX).forEach { add(it) }
        hintWords().forEach { add(it) }
        return if (max > 0) out.take(max) else out
    }
    fun promptHint(maxChars: Int = PROMPT_MAX): String {
        val lead = "Brands and items they may name: "
        val limit = maxChars - lead.length - 1
        val out = ArrayList<String>(); var len = 0
        for (w in hintWords()) { if (len + w.length + 2 > limit) break; out.add(w); len += w.length + 2 }
        return if (out.isNotEmpty()) lead + out.joinToString(", ") + "." else ""
    }

    // ---------------------------------------------------------------- item 5: sound-alike
    fun skeleton(w: String?): String {
        var s = (w ?: "").lowercase().replace(Regex("[^a-z]"), "")
        if (s.isEmpty()) return ""
        s = s.replaceFirst(Regex("^kn"), "n").replaceFirst(Regex("^wr"), "r").replaceFirst(Regex("^wh"), "w").replaceFirst(Regex("^ps"), "s").replaceFirst(Regex("^x"), "s")
        s = s.replace("tch", "X").replace("sch", "sk").replace("ch", "X").replace("sh", "X").replace("ph", "f")
            .replace("ck", "k").replace("gh", "").replace("dg", "j").replace(Regex("c(?=[eiy])"), "s").replace("c", "k")
            .replace("q", "k").replace("x", "ks").replace("z", "s")
        val first = s[0]; var rest = s.substring(1)
        val head = if ("aeiouy".indexOf(first) >= 0) "A" else first.toString()
        rest = rest.replace(Regex("[aeiouywh]"), "")
        val out = head + rest
        val col = StringBuilder()
        for (i in out.indices) if (i == 0 || out[i] != out[i - 1]) col.append(out[i])
        var c = col.toString()
        if (c.length > 2 && c.last() == 's') c = c.dropLast(1)
        return c
    }
    fun editDistance(a: String, b: String): Int {
        if (a == b) return 0
        val d = Array(a.length + 1) { IntArray(b.length + 1) }
        for (i in 0..a.length) d[i][0] = i
        for (j in 0..b.length) d[0][j] = j
        for (i in 1..a.length) for (j in 1..b.length) {
            val c = if (a[i - 1] == b[j - 1]) 0 else 1
            d[i][j] = minOf(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + c)
            if (i > 1 && j > 1 && a[i - 1] == b[j - 2] && a[i - 2] == b[j - 1]) d[i][j] = minOf(d[i][j], d[i - 2][j - 2] + 1)
        }
        return d[a.length][b.length]
    }
    // Dec 24 — ONE general rule for brands AND item words, line for line = web hearing.js (see the comment there).
    // No per-brand table: WholeItem.BRAND_ALIAS is only test examples now and is never read here.
    private val ABBR: Map<String, List<String>> = mapOf("dr" to listOf("doctor", "doc"), "mr" to listOf("mister"), "st" to listOf("saint"))
    fun spell(w: String?): String {
        var s = (w ?: "").lowercase().replace(Regex("[^a-z]"), "")
        if (s.isEmpty()) return ""
        s = s.replaceFirst(Regex("^kn"), "n").replaceFirst(Regex("^wr"), "r").replaceFirst(Regex("^wh"), "w").replaceFirst(Regex("^ps"), "s").replaceFirst(Regex("^x"), "z").replaceFirst(Regex("^g(?=[eiy])"), "j")
        s = s.replace("tch", "ch").replace("ph", "f").replace("ck", "k").replace("qu", "kw").replace("q", "k")
            .replace(Regex("c(?=[eiy])"), "s").replace(Regex("c(?!h)"), "k").replace("x", "ks").replace("z", "s").replace(Regex("gh(?=t|$)"), "")
            .replace("th", "0")
        return s.replace(Regex("(?:ie|ey)$"), "y").replace(Regex("ies$"), "ys")
    }
    private fun spells(w: String): List<String> { val a = spell(w); return if (a.contains("ch")) listOf(a, a.replace("ch", "k")) else listOf(a) }
    private fun firstSound(sp: String): String { val c = sp.firstOrNull() ?: return ""; return if ("aeiou".indexOf(c) >= 0) "A" else c.toString() }
    private const val MARGIN = 1.0   // the best match must beat the next best by a whole step (= web)
    private fun allowed(len: Int): Int = if (len <= 4) 0 else if (len <= 7) 1 else if (len <= 11) 2 else 3
    private fun plusS(a: String, b: String): Boolean = a + "s" == b || b + "s" == a || a + "es" == b || b + "es" == a
    private fun plusSSpelt(a: String, b: String): Boolean = plusS(a, b) || plusS(spell(a), spell(b))
    private class Target(val b: String, val words: List<String>, val joined: String, val forms: List<String>) {
        val len: Int get() = forms[0].length
        val first: String get() = firstSound(forms[0])
    }
    private fun target(b: String): Target {
        val ws = b.split(" "); val j = ws.joinToString("")
        val forms = ArrayList(spells(j))
        ws.forEachIndexed { k, x -> (ABBR[x] ?: emptyList()).forEach { full -> forms.addAll(spells((ws.subList(0, k) + listOf(full) + ws.subList(k + 1, ws.size)).joinToString(""))) } }
        return Target(b, ws, j, forms)
    }
    private fun family(a: List<String>, b: List<String>): Boolean = b.all { a.contains(it) } || a.all { b.contains(it) }
    private class BV(val words: List<String>, val joined: String, val sp: List<String>) { val first: String = firstSound(sp[0]) }
    private fun variantOf(bv: BV, t: Target): Boolean {
        if (bv.first != t.first) return false
        val lim = allowed(minOf(bv.joined.length, t.joined.length))
        if (Math.abs(bv.joined.length - t.joined.length) > 2 * lim + 2 || family(bv.words, t.words)) return false
        return closest(bv.sp, t.forms) <= lim
    }
    // Test 137 round 2: accent sound families v/w, r/l, "th" (spell "0") said d/t/s/z/f — same list as hearing.js
    private val NEAR = listOf("aeiouy", "bp", "dt", "gkj", "fv", "mn", "sz", "vw", "rl", "0d", "0t", "0s", "0z", "0f")
    private fun subCost(x: Char, y: Char): Double { if (x == y) return 0.0; for (g in NEAR) if (g.indexOf(x) >= 0 && g.indexOf(y) >= 0) return 1.0; return 2.0 }
    private fun indelCost(s: String, k: Int): Double {
        val c = s[k]
        if ("aeiouyhw".indexOf(c) >= 0 || s.getOrNull(k - 1) == c || s.getOrNull(k + 1) == c || (c == 's' && k == s.length - 1)) return 1.0
        return 1.5
    }
    fun soundDistance(a: String, b: String): Double {
        if (a == b) return 0.0
        val ca = DoubleArray(a.length) { indelCost(a, it) }; val cb = DoubleArray(b.length) { indelCost(b, it) }
        val d = Array(a.length + 1) { DoubleArray(b.length + 1) }
        for (i in 1..a.length) d[i][0] = d[i - 1][0] + ca[i - 1]
        for (j in 1..b.length) d[0][j] = d[0][j - 1] + cb[j - 1]
        for (i in 1..a.length) for (j in 1..b.length) {
            d[i][j] = minOf(d[i - 1][j] + ca[i - 1], d[i][j - 1] + cb[j - 1], d[i - 1][j - 1] + subCost(a[i - 1], b[j - 1]))
            if (i > 1 && j > 1 && a[i - 1] == b[j - 2] && a[i - 2] == b[j - 1]) d[i][j] = minOf(d[i][j], d[i - 2][j - 2] + 1.0)
        }
        return d[a.length][b.length]
    }
    private fun closest(hs: List<String>, forms: List<String>): Double { var d = 99.0; for (h in hs) for (f in forms) d = minOf(d, soundDistance(h, f)); return d }

    // the ONE list made canonical (= web sets()): spacing twins are both right; a later sound-alike entry is a variant
    private class Canon(val brands: List<String>, val variants: List<String>, val targets: List<Target>)
    private val canon: Canon by lazy {
        val brands = ArrayList<String>(); val variants = ArrayList<String>(); val targets = ArrayList<Target>(); val byJoined = HashSet<String>()
        for (b in WholeItem.MULTI_BRANDS + WholeItem.SINGLE_BRANDS) {
            val bj = b.replace(" ", "")
            if (byJoined.contains(bj)) { brands.add(b); continue }
            val bv = BV(b.split(" "), bj, spells(bj))
            if (targets.any { variantOf(bv, it) }) { variants.add(b); continue }
            byJoined.add(bj); brands.add(b); targets.add(target(b))
        }
        Canon(brands, variants, targets)
    }
    fun brandVariants(): List<String> = canon.variants.toList()

    private data class BrandCand(val t: Target, val d: Double)
    private fun brandFor(span: List<String>): String {
        val hj = span.joinToString(""); val hs = spells(hj)
        if (hj.length < 4) return ""
        val fs = firstSound(hs[0]); val cands = ArrayList<BrandCand>()
        for (t in canon.targets) {
            if (t.first != fs) continue
            val lim = allowed(hj.length)
            if (Math.abs(hs[0].length - t.len) > lim + 1 && t.forms.size == 1) continue
            val d = closest(hs, t.forms)
            if (d > lim) continue
            if (plusSSpelt(hj, t.joined) && (hj.length < 7 || isItem(t.joined) || common.contains(t.joined))) continue
            cands.add(BrandCand(t, d))
        }
        if (cands.isEmpty()) return ""
        val sorted = cands.sortedBy { it.d }
        val best = sorted[0]
        for (k in 1 until sorted.size) {
            if (family(best.t.words, sorted[k].t.words)) continue
            if (sorted[k].d < best.d + MARGIN) return ""
            break
        }
        return best.t.b
    }
    private class ItemT(val w: String, val sp: String, val st: String)
    private val itemT: Map<String, List<ItemT>> by lazy {
        val m = LinkedHashMap<String, MutableList<ItemT>>()
        for (x in HearingVocab.WORDS) { val sp = spell(x); if (sp.length >= 2) m.getOrPut(firstSound(sp)) { ArrayList() }.add(ItemT(x, sp, stem(x))) }
        m
    }
    private data class ItemCand(val c: ItemT, val d: Double, val s: Int)
    private fun itemFor(w: String): String {
        if (w.length < 3 || isKnown(w)) return ""
        val hs = spell(w); val lim = allowed(w.length - 1); val list = itemT[firstSound(hs)] ?: emptyList()
        for (t in canon.targets) if (plusS(w, t.joined) || plusS(hs, t.forms[0])) return ""
        val cands = ArrayList<ItemCand>()
        for (c in list) {
            if (Math.abs(hs.length - c.sp.length) > lim) continue
            if (plusSSpelt(w, c.w) || w == c.w.replace(Regex("y$"), "ies")) return ""
            val d = soundDistance(hs, c.sp)
            if (d <= lim) cands.add(ItemCand(c, d, if (w.endsWith("s") == c.w.endsWith("s")) 0 else 1))
        }
        if (cands.isEmpty()) return ""
        val sorted = cands.sortedWith(compareBy<ItemCand>({ it.d }, { it.s }))
        val best = sorted[0]
        for (k in 1 until sorted.size) {
            if (sorted[k].c.st == best.c.st) continue
            if (sorted[k].d < best.d + MARGIN) return ""
            break
        }
        return best.c.w
    }
    private const val MAX_SPAN = 4
    fun soundFix(text: String?): Fixed {
        val w = words(text); val out = ArrayList<String>(); val changes = ArrayList<Change>()
        val brands = canon.brands
        fun edge(x: String) = common.contains(x) && !brandWords.contains(x)
        var i = 0
        while (i < w.size) {
            var done = false
            var n = minOf(MAX_SPAN, w.size - i)
            while (n >= 1 && !done) {
                val span = w.subList(i, i + n); val spanStr = span.joinToString(" ")
                if (brands.contains(spanStr)) { out.add(spanStr); i += n; done = true; break }
                if (span.all { isKnown(it) }) { n--; continue }
                if (span.any { Regex("^\\d").containsMatchIn(it) }) { n--; continue }
                if (n > 1 && (edge(span[0]) || edge(span[n - 1]))) { n--; continue }
                val joined = span.joinToString("")
                if (n == 2 && span[0].length >= 3 && span[1].length >= 3 && items.contains(joined)) { out.add(joined); changes.add(Change(spanStr, joined, "item")); i += n; done = true; break }
                var b = brandFor(span)
                if (b.isNotEmpty() && n > 1) {
                    val bw = b.split(" ")
                    fun extra(x: String) = isKnown(x) && !bw.contains(x)
                    val rest1 = span.subList(1, n); val rest0 = span.subList(0, n - 1)
                    if ((extra(span[0]) && (brandFor(rest1) == b || brands.contains(rest1.joinToString(" ")))) ||
                        (extra(span[n - 1]) && (brandFor(rest0) == b || brands.contains(rest0.joinToString(" "))))) b = ""
                }
                if (b.isNotEmpty()) { out.add(b); changes.add(Change(spanStr, b, "brand")); i += n; done = true }
                n--
            }
            if (done) continue
            val it2 = itemFor(w[i])
            if (it2.isNotEmpty()) { out.add(it2); changes.add(Change(w[i], it2, "item")) } else out.add(w[i])
            i++
        }
        return Fixed(if (changes.isNotEmpty()) out.joinToString(" ") else (text ?: "").trim(), changes)
    }

    // ---------------------------------------------------------------- item 5: best hearing
    private fun contentOf(text: String?): List<String> = words(text).filter { !common.contains(it) || isItem(it) }
    private fun round3(x: Double): Double = Math.round(x * 1000).toDouble() / 1000
    private fun score(alt: Alt, i: Int): Pick {
        val raw = alt.text.trim()
        val fx = soundFix(raw)
        val content = contentOf(fx.text)
        val known = content.count { isKnown(it) }
        val ratio = if (content.isNotEmpty()) known.toDouble() / content.size else 0.0
        val brand = WholeItem.brandIn(fx.text)
        val hasItem = words(fx.text).any { isItem(it) } || brand.isNotEmpty()
        val frag = WholeItem.isFragment(raw)
        val conf: Double? = if (alt.confidence > 0) alt.confidence else null
        val sc = ratio + (if (hasItem) 0.3 else 0.0) - (if (frag) 0.6 else 0.0) + (if (conf != null) 0.3 * conf else 0.15) + (if (i == 0) 0.05 else 0.0) - 0.02 * i
        return Pick(fx.text, raw, i, round3(sc), round3(ratio), hasItem, brand, frag, conf, fx.changes, null)
    }
    private fun keyOf(text: String): String = contentOf(text).map { stem(it) }.sorted().joinToString(" ")
    fun pick(alts: List<Alt>): Pick? {
        val list = alts.filter { it.text.trim().isNotEmpty() }.take(5)
        if (list.isEmpty()) return null
        val scored = list.mapIndexed { i, a -> score(a, i) }
        var best = scored[0]
        for (k in 1 until scored.size) if (scored[k].score > best.score) best = scored[k]
        val bk = keyOf(best.text)
        var runner: Pick? = null
        for (s in scored) {
            if (s === best || keyOf(s.text) == bk) continue
            if (runner == null || s.score > runner.score) runner = s
        }
        return best.copy(runnerUp = runner?.let { Runner(it.text, it.score, it.hasItem, it.ratio) })
    }

    // ---------------------------------------------------------------- item 6: ask when unsure
    private fun say(text: String): String { val t = WholeItem.stripLead(text); return t.ifEmpty { norm(text) } }
    private fun differs(a: String, b: String): Boolean {
        val x = contentOf(a).map { stem(it) }; val y = contentOf(b).map { stem(it) }
        return x.any { it !in y } && y.any { it !in x }
    }
    fun unsure(p: Pick?): Ask {
        if (p == null || p.text.isEmpty()) return Ask(false)
        if (WholeItem.isFragment(p.text)) return Ask(false)
        val r = p.runnerUp
        if (r != null && r.hasItem && p.hasItem && p.score - r.score < CLOSE && differs(p.text, r.text)) {
            return Ask(true, "choose", "Did you say " + say(p.text) + ", or " + say(r.text) + "?", listOf(p.text, r.text))
        }
        // test 136 (option 5A, = hearing.js): never "X — right?" on ONE word (Dec 27 video 3: "Ja — right?")
        if (p.confidence != null && p.confidence < CONF_LOW && p.ratio < 1 && contentOf(p.text).size > 1) {
            return Ask(true, "readback", say(p.text).replaceFirstChar { it.uppercaseChar() } + " \u2014 right?", listOf(p.text))
        }
        return Ask(false)
    }
    private val YES = Regex("^(?:yes|yeah|yep|yup|right|correct|ok|okay|sure|thats right|that is right|yes please)$")
    private val NO = Regex("^(?:no|nope|nah|wrong|not right|neither|none)$")
    private val SECOND = Regex("^(?:the )?(?:second|other|last|latter|2nd|second one|other one|last one|number two)(?: one)?$")
    private val FIRST = Regex("^(?:the )?(?:first|former|1st|first one|number one)(?: one)?$")
    fun resolveAsk(answer: String?, ask: Ask?): Answer? {
        if (ask == null || ask.options.isEmpty()) return null
        val t = norm(answer); val o = ask.options
        if (t.isEmpty()) return null
        if (YES.matches(t)) return Answer(pick = o[0])
        if (NO.matches(t)) return Answer(again = true)
        if (o.size > 1) {
            if (SECOND.matches(t)) return Answer(pick = o[1])
            if (FIRST.matches(t)) return Answer(pick = o[0])
            val aw = contentOf(t).map { stem(it) }
            fun only(x: String, y: String): List<String> { val ys = contentOf(y).map { stem(it) }; return contentOf(x).map { stem(it) }.filter { it !in ys } }
            val o1 = only(o[1], o[0]); val o0 = only(o[0], o[1])
            val hit1 = o1.any { it in aw }; val hit0 = o0.any { it in aw }
            if (hit1 && !hit0) return Answer(pick = o[1])
            if (hit0 && !hit1) return Answer(pick = o[0])
        }
        return null
    }

    // ---------------------------------------------------------------- Dec 24: numbers + sizes, ONE rule
    // Same as web hearing.js numbers(): "size ten"/"size tin" -> "size 10"; "ten and a half" -> "10.5";
    // "five hundred dollars"/"500 dollars" -> "$500". Only after "size", before "dollars/bucks", or
    // "N and a half", so "five hundred thread count" and "size for kids" are never touched.
    private val NUM_ONES = listOf("zero", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten", "eleven", "twelve",
        "thirteen", "fourteen", "fifteen", "sixteen", "seventeen", "eighteen", "nineteen")
    private val NUM_TENS = listOf("", "", "twenty", "thirty", "forty", "fifty", "sixty", "seventy", "eighty", "ninety")
    private val NUMW: Map<String, Long> by lazy {
        val m = HashMap<String, Long>()
        NUM_ONES.forEachIndexed { i, w -> m[w] = i.toLong() }
        NUM_TENS.forEachIndexed { i, w -> if (w.isNotEmpty()) m[w] = i * 10L }
        m
    }
    private val SIZE_SOUND = mapOf("tin" to 10L, "ate" to 8L)
    private fun isNumWord(w: String?): Boolean = w != null && (NUMW.containsKey(w) || w == "hundred" || w == "thousand")
    private data class Run(val n: Long, val len: Int)
    private fun numRun(ws: List<String>, i: Int): Run? {
        var total = 0L; var cur = 0L; var len = 0; var any = false; var j = i
        while (j < ws.size) {
            val w = ws[j]
            if (w == "and" && any && j + 1 < ws.size && isNumWord(ws[j + 1]) && ws[j + 1] != "hundred" && ws[j + 1] != "thousand" && ws[j - 1] == "hundred") { j++; continue }
            if (w == "hundred") { if (!any) break; cur = (if (cur == 0L) 1L else cur) * 100; any = true; j++; len = j - i; continue }
            if (w == "thousand") { if (!any) break; total += (if (cur == 0L) 1L else cur) * 1000; cur = 0; j++; len = j - i; continue }
            val v = NUMW[w] ?: break
            if (any && cur % 100 != 0L && !(cur % 10 == 0L && cur % 100 >= 20 && v < 10)) break
            cur += v; any = true; j++; len = j - i
        }
        return if (any) Run(total + cur, len) else null
    }
    private val MONEY_WORDS = setOf("dollars", "dollar", "bucks")
    private val DIGIT_MONEY = Regex("^\\$?(\\d{1,7}(?:\\.\\d{1,2})?)$")
    private val SIZE_DIGITS = Regex("^\\d{1,2}(?:\\.5)?$")
    private val TWO_DIGITS = Regex("^\\d{1,2}$")
    fun numbers(text: String?): Fixed {
        val raw = (text ?: "").trim()
        if (raw.isEmpty()) return Fixed(raw, emptyList())
        val ws = raw.lowercase().replace(Regex("[\u2019\u2018]"), "'").replace(Regex("[^a-z0-9$.' ]+"), " ").replace(Regex("\\s+"), " ").trim().split(" ")
        fun at(k: Int): String? = ws.getOrNull(k)
        fun half(k: Int): Boolean = at(k) == "and" && at(k + 1) == "a" && at(k + 2) == "half"
        val out = ArrayList<String>(); val changes = ArrayList<Change>(); var i = 0
        while (i < ws.size) {
            val w = ws[i]
            val r = if (NUMW.containsKey(w)) numRun(ws, i) else null
            if (r != null && at(i + r.len) in MONEY_WORDS) {
                val from = ws.subList(i, i + r.len + 1).joinToString(" ")
                out.add("$" + r.n); changes.add(Change(from, "$" + r.n, "money")); i += r.len + 1; continue
            }
            val dm = DIGIT_MONEY.find(w)
            if (dm != null && at(i + 1) in MONEY_WORDS) {
                out.add("$" + dm.groupValues[1]); changes.add(Change(w + " " + ws[i + 1], "$" + dm.groupValues[1], "money")); i += 2; continue
            }
            if (w == "size" && i + 1 < ws.size) {
                val nx = ws[i + 1]; var v: String? = null; var used = 0
                if (SIZE_SOUND.containsKey(nx)) { v = SIZE_SOUND[nx].toString(); used = 1 }
                else if (NUMW.containsKey(nx)) { val rs = numRun(ws, i + 1); if (rs != null && rs.n <= 60) { v = rs.n.toString(); used = rs.len } }
                else if (SIZE_DIGITS.matches(nx)) { v = nx; used = 1 }
                if (v != null) {
                    var v2 = v; var f2 = ws.subList(i, i + 1 + used).joinToString(" ")
                    if (half(i + 1 + used) && !v.contains('.')) { v2 = "$v.5"; f2 += " and a half"; used += 3 }
                    if ("size $v2" != f2) changes.add(Change(f2, "size $v2", "size"))
                    out.add("size"); out.add(v2); i += 1 + used; continue
                }
            }
            if (r != null && r.n <= 60 && half(i + r.len)) {
                val t3 = "${r.n}.5"; changes.add(Change(ws.subList(i, i + r.len + 3).joinToString(" "), t3, "half")); out.add(t3); i += r.len + 3; continue
            }
            if (TWO_DIGITS.matches(w) && half(i + 1)) { changes.add(Change("$w and a half", "$w.5", "half")); out.add("$w.5"); i += 4; continue }
            out.add(w); i++
        }
        return Fixed(if (changes.isNotEmpty()) out.joinToString(" ") else raw, changes)
    }

    // ---------------------------------------------------------------- Dec 24: his personal word list
    // Same as web hearing.js personalFix(): words he corrected or told the app, saved on his phone
    // only after his yes to memory. A whole heard phrase becomes what he meant; longest phrase first.
    data class Word(val heard: String, val meant: String)
    // ---- test 139 (R4, = web hearing.js nameSoundMatch): a named word heard a little wrong, matched
    // by the SAME sound rule against the words the listings say. null = nothing close, or two names alike.
    data class NameMatch(val word: String, val d: Double)
    private fun nameForms(w: String): List<String> = spells(w).map { it.replace("oo", "u").replace(Regex("(?:ee|ea|ie|ey|i|y)$"), "y").replace(Regex("(.)\\1+"), "$1") }
    fun nameSoundMatch(heard: String?, list: List<String>?): NameMatch? {
        val h = (heard ?: "").lowercase().replace(Regex("[^a-z]"), "")
        if (h.length < 4) return null
        val hs = nameForms(h)
        val fs = firstSound(hs[0])
        val lim = allowed(h.length)
        val seen = HashSet<String>()
        val cands = ArrayList<NameMatch>()
        for (raw in list ?: emptyList()) {
            val w = raw.lowercase().replace(Regex("[^a-z]"), "")
            if (w.length < 4 || !seen.add(w)) continue
            val ws = nameForms(w)
            if (firstSound(ws[0]) != fs) continue
            if (kotlin.math.abs(ws[0].length - hs[0].length) > lim + 1) continue
            val d = closest(hs, ws)
            if (d <= lim) cands.add(NameMatch(w, d))
        }
        if (cands.isEmpty()) return null
        val sorted = cands.sortedWith(compareBy<NameMatch>({ it.d }, { it.word }))
        val best = sorted[0]
        for (k in 1 until sorted.size) {
            if (stem(sorted[k].word) == stem(best.word) || plusS(sorted[k].word, best.word)) continue
            if (sorted[k].d < best.d + MARGIN) return null
            break
        }
        return best
    }

    fun personalFix(text: String?, list: List<Word>?): Fixed {
        val raw = (text ?: "").trim()
        val fixes = (list ?: emptyList()).map { words(it.heard) to it.meant.trim() }
            .filter { it.first.isNotEmpty() && it.second.isNotEmpty() }
            .sortedByDescending { it.first.size }
        if (raw.isEmpty() || fixes.isEmpty()) return Fixed(raw, emptyList())
        val w = words(raw); val out = ArrayList<String>(); val changes = ArrayList<Change>(); var i = 0
        while (i < w.size) {
            var hit: Pair<List<String>, String>? = null
            for (f in fixes) {
                if (hit != null) break
                if (i + f.first.size > w.size) continue
                var ok = true
                for (j in f.first.indices) if (w[i + j] != f.first[j]) { ok = false; break }
                if (ok && norm(f.second) != f.first.joinToString(" ")) hit = f
            }
            if (hit != null) { out.add(norm(hit.second)); changes.add(Change(hit.first.joinToString(" "), norm(hit.second), "personal")); i += hit.first.size }
            else { out.add(w[i]); i++ }
        }
        return Fixed(if (changes.isNotEmpty()) out.joinToString(" ") else raw, changes)
    }
}
