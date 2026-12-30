package com.ainshop.app.live

import com.ainshop.app.data.DetailsResponse
import com.ainshop.app.data.Product
import com.ainshop.app.data.SearchResponse
import com.ainshop.app.data.spokenPrice
import com.ainshop.app.data.spokenLine
import com.ainshop.app.rules.BuyItem
import com.ainshop.app.rules.ClarifyResolver
import com.ainshop.app.rules.PendingBuy
import com.ainshop.app.rules.PendingClarify
import com.ainshop.app.rules.RequestIntent
import com.ainshop.app.rules.StoreGate
import com.ainshop.app.util.Money
import com.google.gson.JsonArray
import com.google.gson.JsonObject

// AIN Shop — the live call's tools on Android (the web ai.js tool() for the
// tools in the generated config). Every fact she speaks comes from these
// outputs — the server's search answer or the store page — never invented.
// Search goes through the SAME backend as the cheaper voice and the iPhone
// (/api/shop/search); nothing here calls OpenAI.
//
// Buying: open_product / checkout_prepare / checkout_go never open a store.
// They all produce the phone's read-back (item, size, honest total, seller,
// returns, "Is this right?") and hold it; the phone opens the store in
// Chrome only after it hears his own clear yes (LiveTurns → Buy("opened")).

data class SearchOutcome(val response: SearchResponse? = null, val error: String? = null, val errorBody: String? = null)

/** What the tools need from the app (AppViewModel implements it; tests use a fake). */
interface LiveToolHost {
    /** Run the search on the AIN Shop server and, when products come back, put them on screen (results() then returns them). */
    suspend fun liveSearch(query: String, args: JsonObject, broadOk: Boolean?): SearchOutcome
    fun results(): List<Product>
    /** Phase 2: his whole recent sentence (WholeItem.sentenceOf), for the which-kind answer. */
    fun saidSentence(): String = ""
    fun totalResults(): Int
    fun shown(): Int
    fun setShown(n: Int)
    fun currentIndex(): Int
    suspend fun details(index: Int): DetailsResponse?
    var pendingClarify: PendingClarify?
    var pendingBuy: PendingBuy?
    /** Dec 23 parity: a tool the web has that Android routes to features/Extras.kt (reminders,
     *  savings, carts, tour, feedback) — what she should say, or null when not handled. */
    fun extraTool(name: String, args: JsonObject): String? = null
    /** Test 137 round 2: "what's my limit" (my_limits) — the server's /api/limits text, or null. */
    suspend fun limitFacts(): String? = null
    /** Test 137 round 2: the one-time near-limit warning for a search answer's limits facts (null = none). */
    fun limitWarning(response: SearchResponse): String? = null
}

data class ToolResult(
    val output: JsonObject,
    /** end the call once she has finished speaking */
    val endCall: Boolean = false,
    /** search came back with products (buzz) */
    val resultsReady: Boolean = false,
)

class LiveTools(
    private val host: LiveToolHost,
    private val clock: () -> Long = { System.currentTimeMillis() },
    /** Phase 2: a query that is only part of his whole sentence -> the whole sentence (WholeItem.wholeQuery). */
    private val whole: (String) -> String = { it },
    private val guard: (String) -> LiveGuards.Verdict,
) {

    suspend fun run(name: String, args: JsonObject): ToolResult = when (name) {
        "search_products" -> guardedSearch(args)
        "more_results" -> ToolResult(more())
        "product_details" -> ToolResult(details(args))
        "open_product", "checkout_prepare" -> ToolResult(readBackOutput(args.int("item") ?: (host.currentIndex() + 1)))
        "checkout_go" -> ToolResult(checkoutGo())
        "ask_which_kind" -> ToolResult(askWhichKind(args))
        "answer_pending" -> answerPending(args.str("answer").orEmpty())
        "my_limits" -> ToolResult(JsonObject().apply { val line = com.ainshop.app.rules.Limits.factsLine(host.limitFacts()); addProperty("say_this", line); addProperty("note", "say say_this, in the person's language; only these facts") })   // test 137 round 2 (= web ai.js my_limits)
        "app_tour" -> ToolResult(tour())
        "ignore_sound" -> ToolResult(JsonObject().apply { addProperty("ok", true); addProperty("ignored", true) })
        "end_conversation" -> ToolResult(JsonObject().apply { addProperty("ok", true); addProperty("note", "say a very short goodbye in the person's language; the conversation ends when you finish") }, endCall = true)
        else -> host.extraTool(name, args)?.let { line -> ToolResult(JsonObject().apply { addProperty("ok", true); addProperty("say", line); addProperty("note", "say this to the person in their language, briefly") }) }
            ?: ToolResult(JsonObject().apply { addProperty("error", "unknown tool"); addProperty("note", "that is not available on Android yet; say so in one short sentence") })
    }

    // ---------------- test 138 (Rule 4, = web ai.js tool('search_products')) ----------------
    private var reqSearches = 0
    private val reqKeys = mutableListOf<String>()
    /** A new request from the person starts its own search count (= web userTurn). */
    fun newRequest() { reqSearches = 0; reqKeys.clear() }
    private suspend fun guardedSearch(args: JsonObject): ToolResult {
        var q = args.str("query").orEmpty()
        if (RequestIntent.symbolWanted(q, args.get("symbol_report")?.asBooleanOrNull())) {
            // a symbol is a REPORT, never a filter: search the item only
            q = RequestIntent.stripSymbolWords(q).ifBlank { q }
            args.addProperty("query", q); args.addProperty("symbol_report", true)
        } else if (args.get("symbol_report")?.asBooleanOrNull() == true) args.addProperty("symbol_report", false)   // test 139 (R3, = web): "kosher salt" is the product's name, never a symbol request
        val key = searchKey(args)
        if (key in reqKeys && host.results().isNotEmpty()) {
            val res = host.results()
            return ToolResult(JsonObject().apply {
                addProperty("same_search", true); addProperty("found", host.totalResults().takeIf { it > 0 } ?: res.size)
                add("first", JsonArray().apply { res.take(3).forEachIndexed { i, p -> add(brief(p, i)) } })
                addProperty("note", "SAME SEARCH: these exact words were already searched for this request — nothing new was searched; the results are the ones on screen. Read them, or ask the person one short question (another word, a store or a budget). Never say you are searching again.")
            })
        }
        if (reqSearches >= 3) return ToolResult(JsonObject().apply {
            addProperty("error", "no more searches for this request")
            addProperty("note", "SEARCH GUARD: this request was already searched 3 times (the first search and 2 re-searches). Do NOT search again and do not say you are searching: ask the person ONE short question (other words, a store, or a budget) and wait.")
        })
        reqSearches++; reqKeys.add(key)
        return search(whole(q), args, if (args.get("broad_ok")?.asBooleanOrNull() == true) true else null, guarded = true)
    }

    // ---------------- search ----------------
    suspend fun search(query: String, args: JsonObject = JsonObject(), broadOk: Boolean?, guarded: Boolean): ToolResult {
        if (guarded) {
            val v = guard(query)
            if (!v.ok) return ToolResult(JsonObject().apply { addProperty("error", if (query.isBlank()) "say what to search for" else "not searched"); addProperty("note", v.note) })
        }
        // a new search answers or replaces an open which-kind question (the server may ask again below)
        host.pendingClarify = null
        val o = host.liveSearch(query, args, broadOk)
        val j = o.response
        if (o.error != null || j == null) {
            val err = o.error ?: "server"
            val line = when (err) {
                "offline" -> "I'm offline just now, so I can't search. Check your connection and try again."
                "rate_limited" -> com.ainshop.app.rules.Limits.refusedLine(o.errorBody)   // test 137 round 2: which limit, 0 left, reset in his local time
                "off_topic" -> "I can only help with shopping and comparing products. What would you like to find?"
                else -> "The search didn't work right now. Please try again."
            }
            return ToolResult(JsonObject().apply {
                addProperty("error", if (err == "rate_limited") "daily search limit reached for this phone" else if (err == "off_topic") "not a shopping request" else "the search did not work right now ($err); say so and offer to try again")
                addProperty("say_if_silent", line)
                if (err == "rate_limited") { addProperty("say_this", line); addProperty("note", "LIMIT: say say_this exactly, in the person's language; never suggest a different store or item later") }
            })
        }
        val cq = j.clarify
        if ((j.command == "clarify" || j.needsType == true) && cq != null) {
            val held = ClarifyResolver.from(cq.item, cq.options, j.say, cq.queries, said = query)
            if (held != null) {
                val question = j.say?.takeIf { it.isNotBlank() } ?: ClarifyResolver.questionLine(held.item, held.options)
                host.pendingClarify = held.copy(question = question, at = clock())
                return ToolResult(JsonObject().apply {
                    addProperty("needs_type", true); addProperty("question", question); addProperty("found", 0)
                    add("clarify", JsonObject().apply { addProperty("item", held.item); add("options", JsonArray().apply { held.options.forEach { add(it) } }) })
                    addProperty("note", "BROAD ITEM: ask the question in this result exactly as written, in the person's language, and nothing else — then wait. The question is held on the phone: their answer is handled by the phone. Do not read any results.")
                })
            }
        }
        val res = host.results()
        val total = host.totalResults().takeIf { it > 0 } ?: res.size
        host.setShown(minOf(3, res.size))
        val first = JsonArray().apply { res.take(3).forEachIndexed { i, p -> add(brief(p, i)) } }
        val speak = speakList(res.take(3), 0)
        val silent = if (res.isEmpty()) "I couldn't find anything for $query. Try different words, or name a store." else "I found $total result${if (total == 1) "" else "s"} for $query. $speak"
        return ToolResult(JsonObject().apply {
            addProperty("found", total); addProperty("query", j.query ?: query)
            add("first", first)
            addProperty("speak_first_3", speak.ifEmpty { null })
            addProperty("more_available", res.size > 3); addProperty("partial", j.partial)
            addProperty("say_if_silent", silent)
            host.limitWarning(j)?.let { addProperty("limit_warning", it) }   // test 137 round 2 (= web): say it once, briefly, after the results
            // test 138 (Rules 3 + 4, = web t138 fields)
            val closestNote = if (j.closest != null && res.isNotEmpty()) j.say?.takeIf { it.isNotBlank() } else null
            val mustSay = if (!j.mustMissing.isNullOrBlank() && res.isEmpty()) j.say?.takeIf { it.isNotBlank() } else null
            // test 139 (R4 / R5, = web label_note): a sound-alike name or the closest kind, labelled
            val labelNote = if (closestNote == null && (j.namedHeard != null || j.kindClosest != null) && res.isNotEmpty()) j.say?.takeIf { it.isNotBlank() } else null
            closestNote?.let { addProperty("closest_note", it) }
            val weakNote = if (j.partial && !j.weakTop.isNullOrEmpty() && res.isNotEmpty()) com.ainshop.app.rules.SpokenLines.line("weak_first") else null   // test 140 (rule f, = web weak_note)
            weakNote?.let { addProperty("weak_note", it) }
            val rulesNote = j.rulesNote?.takeIf { it.isNotBlank() && res.isNotEmpty() }   // test 141 (rules 6/10/11, = web rules_note)
            rulesNote?.let { addProperty("rules_note", it) }
            labelNote?.let { addProperty("label_note", it) }
            // test 142 (rule 5, = web top_note): the top is only the closest (not the plain kind / a bulk pack / luxury)
            val topNote = if (closestNote == null && labelNote == null && res.isNotEmpty()) j.topCheck?.spokenLine() else null
            topNote?.let { addProperty("top_note", it) }
            // test 143 (= web category_note / time_note / source_say)
            j.groceryNote?.say?.takeIf { it.isNotBlank() }?.let { addProperty("grocery_note", it) }   // test 144 (= web grocery_note)
            val categoryNote = com.ainshop.app.data.categoryLineFor(j, query)
            categoryNote?.let { addProperty("category_note", it) }
            val timeNote = if (j.timeCapped == true && res.isNotEmpty()) j.timeCapSay?.takeIf { it.isNotBlank() } else null
            timeNote?.let { addProperty("time_note", it) }
            val sourceSay = if (j.sourceFailed == true && res.isEmpty()) j.say?.takeIf { it.isNotBlank() } else null
            sourceSay?.let { addProperty("source_say", it); addProperty("say_if_silent", it) }
            mustSay?.let { addProperty("must_say", it); addProperty("say_if_silent", it) }
            if (j.symbolReport == true) addProperty("symbol_report", "every item has symbol_listed from its own listing: read it exactly for each item; never say kosher or not kosher")
            val missing = runCatching { j.closest?.getAsJsonArray("missing")?.joinToString(" ") { it.asString } }.getOrNull().orEmpty()
            addProperty("note", (if (closestNote != null) "CLOSEST: say closest_note first, then read the items, each one \"not $missing\"; " else "") +
                (if (mustSay != null) "NOTHING MATCHED what they asked: say must_say exactly, nothing else; " else "") +
                (if (j.symbolReport == true) "SYMBOL: after each item say its symbol_listed exactly; " else "") +
                (if (labelNote != null) "LABEL: say label_note first, exactly, then read the items; " else "") +
                (if (topNote != null) "CLOSEST TOP: say top_note first, exactly, then read the items — never call the first item what they asked for; " else "") +
                (if (weakNote != null) "WEAK: say weak_note first, exactly, then read the items; " else "") +
                (if (rulesNote != null) "MUST NOT CONFIRMED: say rules_note first, exactly — never call an item allergy-safe, a model fit or age-right unless its listing says so; " else "") +
                (if (timeNote != null) "TIME CAP: say time_note first, exactly; " else "") +
                (if (categoryNote != null) "CATEGORY RULE: after the items say category_note exactly; never give medical advice, never say a product is kosher or not, never book travel or upload photos; " else "") +
                (if (sourceSay != null) "SOURCE FAILED: say source_say exactly — never say the item does not exist; " else "") +
                "read the top 3 as instructed; only these facts" +
                (if (res.isEmpty() && !j.partial) "; NOTHING FOUND: say so plainly in one short sentence and offer to search another way or name a store — never stay silent" else "") +
                (if (speak.isNotEmpty()) "; read them exactly as in speak_first_3 — exact price and in stock or not, in plain words" else ""))
        }, resultsReady = res.isNotEmpty())
    }

    fun more(): JsonObject {
        val res = host.results()
        if (res.isEmpty()) return JsonObject().apply { addProperty("error", "no search yet") }
        val from = host.shown().coerceIn(0, res.size)
        val next = res.subList(from, minOf(res.size, from + 3))
        host.setShown(minOf(res.size, from + 3))
        return JsonObject().apply {
            add("items", JsonArray().apply { next.forEachIndexed { k, p -> add(brief(p, from + k)) } })
            if (next.isEmpty()) addProperty("note", "that was all of them; offer a new search")
            else {
                addProperty("speak_next_3", speakList(next, from))
                addProperty("more_available", host.shown() < res.size)
                addProperty("note", "read them exactly as in speak_next_3 — exact price and in stock or not, in plain words")
            }
        }
    }

    private suspend fun details(args: JsonObject): JsonObject {
        val res = host.results()
        val n = args.int("item") ?: return JsonObject().apply { addProperty("error", "which item number?") }
        if (n < 1 || n > res.size) return JsonObject().apply { addProperty("error", "no item $n in the list of ${res.size}") }
        val o = brief(res[n - 1], n - 1)
        val d = runCatching { host.details(n - 1) }.getOrNull()
        if (d != null) {
            if (d.pageRead && d.price != null) { o.addProperty("price", d.price); o.addProperty("price_note", "checked on the store page just now") }
            d.brand?.let { o.addProperty("brand", it) }; d.color?.let { o.addProperty("color", it) }
            d.rating?.let { o.addProperty("rating", it) }; d.reviews?.let { o.addProperty("reviews", it) }
            d.inStock?.let { o.addProperty("in_stock", it) }; d.seller?.let { o.addProperty("seller", it) }
            d.description?.let { o.addProperty("description", it.take(500)) }
            if (d.specs.isNotEmpty()) o.add("specs", JsonArray().apply { d.specs.take(12).forEach { add(it) } })
            if (d.highlights.isNotEmpty()) o.add("highlights", JsonArray().apply { d.highlights.take(6).forEach { add(it) } })
            o.addProperty("looks", d.looks); o.addProperty("page", d.pageNote)
        } else o.addProperty("page", "details could not be loaded; only the search listing is known")
        return o
    }

    // ---------------- buying: the read-back, held on the phone ----------------
    /** The read-back line for item n (1-based), held as the pending buy; null when there is no such item. */
    fun readBack(n: Int): String? {
        val res = host.results()
        if (n < 1 || n > res.size) return null
        val item = buyItemOf(res[n - 1])
        host.pendingBuy = PendingBuy(n, item, at = clock())
        return StoreGate.buyFactsLine(item, n)
    }

    private fun readBackOutput(n: Int): JsonObject {
        val res = host.results()
        if (res.isEmpty()) return JsonObject().apply { addProperty("error", "no results yet"); addProperty("note", "say they need to search first, then say buy and a number") }
        val line = readBack(n) ?: return JsonObject().apply { addProperty("error", "no item $n in the list of ${res.size}") }
        return JsonObject().apply {
            addProperty("item", n); addProperty("opened", false)
            addProperty("say_exactly", line)
            addProperty("note", "NOTHING was opened yet. Say say_exactly exactly as written, in their language, then stop and wait. The phone hears their answer: a clear yes opens the store page in Chrome; no goes back to the results. Do not call open_product or checkout_go again for this.")
        }
    }

    private fun checkoutGo(): JsonObject {
        val pb = host.pendingBuy
        return JsonObject().apply {
            addProperty("opened", false)
            if (pb != null) {
                addProperty("note", "NOTHING was opened. The read-back question for item ${pb.n} is open: wait for their clear yes — the phone opens the store itself after it. Say nothing more now unless they ask.")
            } else {
                addProperty("error", "not_confirmed")
                addProperty("note", "NOTHING was opened. Never open a store until the person clearly says yes to the read-back. Call checkout_prepare with the item number first.")
            }
        }
    }

    // ---------------- the which-kind question (Dec 22) ----------------
    private fun askWhichKind(args: JsonObject): JsonObject {
        val item = args.str("item")?.trim().orEmpty()
        val opts = (args.arr("options") ?: JsonArray()).mapNotNull { runCatching { it.asString.trim() }.getOrNull() }.filter { it.isNotEmpty() }.take(4)
        if (item.isEmpty() || opts.size < 2) {
            host.pendingClarify = null
            return JsonObject().apply { addProperty("ok", false); addProperty("note", "no real choice of types to ask about — do not ask; call search_products for \"${item.ifEmpty { "the item" }}\" now") }
        }
        val q = "What kind of $item — " + opts.dropLast(1).joinToString(", ") + ", or " + opts.last() + "?"
        host.pendingClarify = PendingClarify(item, opts, question = q, at = clock(), said = host.saidSentence().ifBlank { null })
        return JsonObject().apply {
            addProperty("ok", true); addProperty("question", q)
            addProperty("note", "ask exactly this question, in the person's language, and nothing else — then wait. Their answer is handled by the phone (a type, a number, any/all, \"what are the options?\", \"I don't know\", \"never mind\"). Do not call app_tour for it.")
        }
    }

    /** The same resolver as the cheaper voice and the iPhone; also used when the phone hears the answer itself. */
    suspend fun answerPending(answer: String): ToolResult {
        val pc = host.pendingClarify
        if (pc != null) {
            val cr = ClarifyResolver.resolve(answer, pc)
            if (cr.cancel) { host.pendingClarify = null; return ToolResult(JsonObject().apply { addProperty("ok", true); addProperty("answered", "cancel"); addProperty("note", "the which-kind question is dropped; say only \"Okay, forget that.\" in their language, then wait") }) }
            if (cr.meta == "repeat") {
                host.pendingClarify = pc.copy(repeats = pc.repeats + 1, at = clock())
                return ToolResult(JsonObject().apply { addProperty("ok", true); addProperty("answered", "repeat_options"); addProperty("say", cr.say); addProperty("note", "they asked what the options are: say exactly this line, in their language, and nothing else — this is NOT the app tour; the question stays open") })
            }
            if (cr.resolved != null) {
                val bare = ClarifyResolver.norm(cr.resolved) == ClarifyResolver.norm(pc.item)
                host.pendingClarify = null
                return search(cr.resolved, JsonObject(), if (bare) true else null, guarded = false)
            }
            if (cr.reask) return ToolResult(JsonObject().apply { addProperty("ok", true); addProperty("answered", "unclear"); addProperty("say", pc.question.ifBlank { ClarifyResolver.questionLine(pc.item, pc.options) }); addProperty("note", "the answer was unclear: ask the question once more, exactly this line, then wait") })
            host.pendingClarify = null
            return ToolResult(JsonObject().apply { addProperty("ok", true); addProperty("answered", "new_request"); addProperty("note", "that was not an answer to the which-kind question — it is a new request; the question is dropped. Handle their words as a new request now (search_products for a product), never app_tour unless they asked about the app itself") })
        }
        return ToolResult(JsonObject().apply { addProperty("ok", false); addProperty("note", "no question is waiting right now; ask what they meant") })
    }

    private fun tour(): JsonObject {
        val pc = host.pendingClarify
        if (pc != null) {
            host.pendingClarify = pc.copy(repeats = pc.repeats + 1, at = clock())
            return JsonObject().apply { addProperty("ok", true); addProperty("answered", "repeat_options"); addProperty("say", ClarifyResolver.optionsLine(pc.options, pc.question)); addProperty("note", "a which-kind question about ${pc.item} is open, so this is NOT the app tour: say exactly this line, in their language, and nothing else") }
        }
        val lines = JsonArray().apply {
            listOf(
                "search and compare" to "\"Find me a talking watch under 50 dollars\"",
                "results" to "\"Next\" for three more, a number to hear one, \"stop\" to quiet me",
                "buying" to "\"Buy number 2\" — I read it back and open the store only after your yes",
                "voices" to "\"Use the cheaper voice\" or \"use the better voice\"; \"which voice am I using\"",
                "stop" to "\"Goodbye\" ends the conversation",
            ).forEach { (f, s) -> add(JsonObject().apply { addProperty("feature", f); addProperty("say", s) }) }
        }
        return JsonObject().apply { add("lines", lines); addProperty("end_with", "Say a feature to hear more.") }
    }

    companion object {
        fun buyItemOf(p: Product) = BuyItem(
            title = p.title, store = p.store, price = p.price, currency = p.currency, seller = p.seller,
            option = p.optionText().ifEmpty { null }, returns = p.returnsText().ifEmpty { null },
            priceConfirmed = p.priceConfirmed == true, priceSource = p.priceSource, shortName = p.shortName,
        )

        fun brief(p: Product, i: Int): JsonObject = JsonObject().apply {
            addProperty("item", i + 1)
            addProperty("short_name", p.spokenName(60))   // Dec 25 audit: a sponsored item keeps "Sponsored: "
            if (p.sponsored == true || p.spokenName(60).startsWith("Sponsored: ")) addProperty("sponsored", "paid placement: say \"Sponsored\" when you name this item")
            addProperty("title", p.title.take(140)); addProperty("store", p.store)
            if (p.price != null) addProperty("price", p.price) else add("price", null)
            addProperty("currency", p.currency)
            addProperty("price_note", if (p.price == null) "no price shown" else when (p.priceSource) {
                "store_page" -> "checked on the store page"
                "store_api" -> "from the store's own product data"
                else -> "from a web search, may be out of date"
            })
            p.unitPrice?.text?.takeIf { it.isNotBlank() && p.price != null }?.let { addProperty("unit_price", it) }   // test 141 (rule 9)
            p.rating?.let { addProperty("rating", it) }; p.reviews?.let { addProperty("reviews", it) }
            p.brand?.let { addProperty("brand", it) }; p.inStock?.let { addProperty("in_stock", it) }
            if (p.delivery.isNullOrBlank()) addProperty("delivery", "not shown: say \"delivery not shown\"")   // test 141 (rule 14)
            else addProperty("delivery", p.delivery)
            // test 141 (rules 13/15/16, = web ai.js brief): only what the listing states
            val shc = p.shippingCost?.takeIf { it >= 0 }
            if (shc == null) addProperty("shipping", "not shown: say \"shipping not shown\"") else if (shc == 0.0) addProperty("shipping", "free shipping") else addProperty("shipping", shc)
            if (shc != null && p.price != null) addProperty("total_price", p.totalPrice ?: (Math.round((p.price + shc) * 100) / 100.0))
            val rpol = p.returnPolicy?.takeIf { it.isNotBlank() } ?: p.returnsText().takeIf { it.isNotBlank() }
            addProperty("return_policy", rpol?.take(160) ?: "not shown: say \"return policy not shown\"")
            addProperty("stock", when (p.stockStatus ?: (when (p.inStock) { true -> "in_stock"; false -> "out_of_stock"; null -> "not_shown" })) { "in_stock" -> "in stock"; "out_of_stock" -> "out of stock"; else -> "not shown: say \"stock not shown\"" })
            // test 138 (= web brief): symbol from the listing only, never a verdict; labelled closest
            p.symbolLine?.let { sl -> val said = RequestIntent.symbolSpoken(sl); addProperty("symbol_listed", if (sl == com.ainshop.app.rules.SpokenLines.SYMBOL_NONE) "no mark in the listing text (say: \"$said\")" else "the listing $sl (say exactly: \"$said\")") }   // test 139 (R7): words from the one table
            p.closestMissing?.let { addProperty("not_matching", "closest only: this item is NOT $it — say \"not $it\"") }
            p.namedClosest?.let { addProperty("name_match", "matched by SOUND only: the listing says $it, not the exact word heard — label_note says so once") }   // test 139 (R4)
            p.closestKind?.let { addProperty("kind_note", "closest kind only: this item is $it, not the kind asked — say so") }   // test 139 (R5)
        }

        /** = web ai.js searchKey: the same words + stores + budget + place = the same search. */
        fun searchKey(a: JsonObject): String {
            fun s(k: String) = a.get(k)?.let { runCatching { if (it.isJsonPrimitive) it.asString else null }.getOrNull() }.orEmpty()
            val stores = (a.get("stores")?.takeIf { it.isJsonArray }?.asJsonArray)?.mapNotNull { runCatching { it.asString }.getOrNull() }?.joinToString(",")?.lowercase().orEmpty()
            val q = s("query").lowercase().replace(Regex("[^a-z0-9\u0590-\u05ff\\s]"), " ").replace(Regex("\\s+"), " ").trim()
            return listOf(q, stores, if (a.get("all_stores")?.asBooleanOrNull() == true) "all" else "", s("max_price"), s("min_price"), s("recipe"), s("near")).joinToString("|")
        }

        /** "1. Name, 12 dollars and 49 cents at Walmart, in stock." — the exact words, numbers kept across pages. */
        fun speakList(ps: List<Product>, from: Int): String = ps.mapIndexed { k, p ->
            // test 141 (rules 4/9 + 13-16, = web): delivery first, price, shipping total, stock, returns; unknowns "not shown"
            "${from + k + 1}. " + p.spokenLine(p.spokenName(80), p.store.ifBlank { "the store" })
        }.joinToString(" ")
    }
}

internal fun com.google.gson.JsonElement.asBooleanOrNull(): Boolean? = runCatching { if (isJsonPrimitive) asBoolean else null }.getOrNull()
internal fun JsonObject.int(k: String): Int? = get(k)?.let { runCatching { if (it.isJsonPrimitive) it.asDouble.toInt() else null }.getOrNull() }
