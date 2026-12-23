package com.ainshop.app.features

import com.ainshop.app.data.HistoryEntry
import com.ainshop.app.data.ListItem
import com.ainshop.app.data.Product
import com.google.gson.JsonArray
import com.google.gson.JsonObject
import com.google.gson.JsonParser
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.util.Calendar

// Dec 23, 2026 parity rows 57–73: the iPhone/website features Android was
// missing (features/Extras.kt). Part 1 checks the Kotlin port against the REAL
// web modules (parity/extras.json, made by make-parity-fixtures.mjs from
// koshersymbols.js, reminders.js, tour.js, wakeword.js, savings.js, ratings.js).
// Part 2 walks every new feature end to end with a fake phone, using the exact
// sentences the web says (buywalk.js, stores.js, sharelist.js, turntalk.js).
class ExtrasTest {
    /** Wed Dec 23 2026 12:00, local time — the same fixed clock the fixture used. */
    private val NOON = Calendar.getInstance().apply { clear(); set(2026, Calendar.DECEMBER, 23, 12, 0, 0) }.timeInMillis

    class FakeHost(var nowMs: Long) : ExtrasHost {
        val said = ArrayList<String>()
        var results: List<Product> = emptyList()
        var query = ""
        val list = ArrayList<ListItem>()
        val hist = ArrayList<HistoryEntry>()
        val kv = HashMap<String, String>()
        var searchAnswer: (String, Double?) -> List<Product>? = { _, _ -> emptyList() }
        val searches = ArrayList<Pair<String, Double?>>()
        val posts = ArrayList<Pair<String, JsonObject>>()
        var postAnswer: (String, JsonObject) -> JsonObject? = { _, _ -> JsonObject().apply { addProperty("ok", true) } }
        var walks = 0; var cameras = 0; var stops = 0
        val shared = ArrayList<String>(); val opened = ArrayList<String>()
        var wakeOk = true; var wakeState = false
        override fun say(line: String) { said.add(line) }
        override fun results() = results
        override fun lastQuery() = query
        override fun search(query: String, maxPrice: Double?, done: (List<Product>?) -> Unit) { searches.add(query to maxPrice); done(searchAnswer(query, maxPrice)) }
        override fun listItems() = list
        override fun addToList(p: Product) { list.add(0, ListItem(p.title, p.price, p.currency, p.store, p.url)) }
        override fun history() = hist
        override fun startWalk() { walks++ }
        override fun openReceiptCamera(): Boolean { cameras++; return true }
        override fun shareLink(text: String, url: String) { shared.add("$text $url") }
        override fun post(path: String, body: JsonObject, done: (JsonObject?) -> Unit) { posts.add(path to body); done(postAnswer(path, body)) }
        override fun userName() = "Nati"
        override fun openUrl(url: String) { opened.add(url) }
        override fun now() = nowMs
        override fun get(key: String) = kv[key]
        override fun put(key: String, value: String?) { if (value == null) kv.remove(key) else kv[key] = value }
        override fun setWake(on: Boolean): Boolean { wakeState = on; return wakeOk }
        override fun wakeSupported() = true
        override fun siteOrigin() = "https://test-ain-shop.natimedwed.workers.dev"
        override fun stopSpeaking() { stops++ }
        fun last() = said.last()
    }

    private fun p(title: String, price: Double?, store: String = "Walmart", url: String = "https://s/" + title.replace(' ', '-'), brand: String? = null, was: Double? = null) =
        Product(title = title, price = price, store = store, url = url, brand = brand, wasPrice = was)

    // ------------------------------------------------------------------ part 1: web parity
    private fun cases(): List<JsonObject> {
        val stream = javaClass.classLoader!!.getResourceAsStream("parity/extras.json") ?: error("missing parity/extras.json")
        return JsonParser.parseReader(stream.reader()).asJsonObject.getAsJsonArray("cases").map { it.asJsonObject }
    }
    private fun strs(a: JsonArray?) = a?.map { it.asString } ?: emptyList()

    @Test fun kosherMatchesWeb() {
        val list = cases().filter { it.get("kind").asString == "kosher" }
        var n = 0
        list.forEach { c ->
            val prod = Product(title = c.get("title").asString)
            assertEquals(c.get("title").asString, strs(c.getAsJsonArray("symbols")), Kosher.symbolsOf(prod))
            c.getAsJsonArray("answers").forEach { a0 ->
                val a = a0.asJsonObject; val q = a.get("q").asString
                val h = FakeHost(NOON).apply { results = listOf(prod) }
                val handled = Extras(h).handle(q)
                val cmd = a.get("command").takeIf { !it.isJsonNull }?.asJsonObject
                val words = cmd?.get("words")?.takeIf { !it.isJsonNull }?.asString
                // a named product must be found among the results first (buywalk.js findProduct), same as the web
                val want = if (words != null && !prod.title.lowercase().contains(words)) "Search for it first, then ask me about its kosher symbol."
                    else a.get("answer").takeIf { !it.isJsonNull }?.asString
                if (want == null) assertTrue("$q should not be a kosher question", !handled || h.said.none { it.contains("symbol") })
                else { assertTrue(q, handled); assertEquals("${c.get("title").asString} / $q", want, h.last()) }
                n++
            }
        }
        println("parity extras kosher: $n/$n"); assertTrue(n > 50)
    }

    @Test fun reminderTimesMatchWeb() {
        val e = Extras(FakeHost(NOON))
        val list = cases().filter { it.get("kind").asString == "when" }
        list.forEach { c ->
            val r = e.parseWhen(c.get("text").asString, NOON)
            val wantLabel = c.get("label").takeIf { !it.isJsonNull }?.asString
            assertEquals(c.get("text").asString, wantLabel, r?.label)
            if (wantLabel != null) assertEquals(c.get("text").asString, c.get("delta").asLong, r!!.at - NOON)
        }
        println("parity extras when: ${list.size}/${list.size}")
    }

    @Test fun reminderCommandsMatchWeb() {
        val h = FakeHost(NOON); val e = Extras(h)
        val list = cases().filter { it.get("kind").asString == "remind" }
        list.forEach { c ->
            h.said.clear()
            val handled = e.handle(c.get("text").asString)
            val want = strs(c.getAsJsonArray("said"))
            assertEquals(c.get("text").asString, !c.get("handled").isJsonNull, handled)
            assertEquals(c.get("text").asString, want, h.said)
        }
        println("parity extras remind: ${list.size}/${list.size}")
    }

    @Test fun wakeWordMatchesWeb() {
        cases().filter { it.get("kind").asString == "wake" }.forEach { c -> assertEquals(c.get("text").asString, c.get("wake").asBoolean, WakeWord.isWake(c.get("text").asString)) }
    }

    @Test fun tourMatchesWeb() {
        assertEquals(cases().first { it.get("kind").asString == "tourText" }.get("text").asString, Extras.tourText())
        cases().filter { it.get("kind").asString == "tour" }.forEach { c ->
            val h = FakeHost(NOON); val e = Extras(h)
            val text = c.get("text").asString
            val handled = e.handle(text)
            assertEquals(text, !c.get("handled").isJsonNull, handled)
            assertEquals(text, c.get("on").asBoolean, e.tourEnabled())
            assertEquals(text, strs(c.getAsJsonArray("said")), h.said)
        }
    }

    @Test fun savingsMatchesWeb() {
        val c = cases().first { it.get("kind").asString == "savings" }
        val h = FakeHost(NOON); val e = Extras(h)
        assertNull(e.savingsLine())
        e.recordSaving(12.5, "socks"); e.recordSaving(0.004, "tiny"); e.recordSaving(-3.0, "neg"); e.recordSaving(7.0, "shoes")
        assertEquals(c.get("after").asString, e.savingsLine())
        assertTrue(e.handle("how much have I saved?"))
        assertEquals(strs(c.getAsJsonArray("said")), h.said)
        val h2 = FakeHost(NOON); assertTrue(Extras(h2).handle("how much did I save"))
        assertEquals("No savings recorded yet. When you pick a sale price or a price drop, I will keep count here.", h2.last())
    }

    @Test fun ratingAskMatchesWeb() {
        val run = cases().first { it.get("kind").asString == "ratings" }.getAsJsonArray("run").map { it.asJsonObject }
        val h = FakeHost(NOON); val e = Extras(h)
        run.forEach { r ->
            if (r.has("shop")) {
                val asked = e.shopDone(r.get("now").asLong)
                assertEquals("shop ${r.get("shop")}", r.get("asked").asBoolean, asked)
                if (asked) assertEquals(strs(r.getAsJsonArray("said")).single().replace("on the App Store", "on Google Play"), e.ratingQuestion())
            } else {
                h.said.clear(); assertTrue(e.handle(r.get("answer").asString))
                assertEquals(strs(r.getAsJsonArray("said")), h.said)
            }
        }
        // a yes opens the Google Play page
        val h2 = FakeHost(NOON); val e2 = Extras(h2)
        repeat(3) { e2.shopDone(NOON + it) }
        assertTrue(e2.handle("yes")); assertEquals("Thank you. Opening the Google Play rating page.", h2.last()); assertEquals(listOf(Extras.REVIEW_URL), h2.opened)
    }

    // ------------------------------------------------------------------ part 2: flows (exact web sentences)
    @Test fun myCartReadsEveryStoreWithTotals() {
        val h = FakeHost(NOON); val e = Extras(h)
        assertTrue(e.handle("all my carts")); assertEquals("All your carts are empty.", h.last())
        h.list += ListItem("Socks", 5.0, store = "Walmart", url = "u1", qty = 2)
        h.list += ListItem("Shoes", 40.0, store = "Target", url = "u2")
        h.list += ListItem("Hat", null, store = "Target", url = "u3")
        assertTrue(e.handle("my cart"))
        assertEquals("Walmart: items: 2, total: $10.00. Target: items: 2, total: $40.00. Stores with a cart: 2. All together: $50.00. Some prices are not known yet; the store's checkout shows the final price.", h.last())
    }

    @Test fun cheaperOneSearchesAndReadsOnlyCheaper() {
        val h = FakeHost(NOON); val e = Extras(h)
        assertTrue(e.handle("find me a cheaper one")); assertEquals("Search for something first, then ask me to find a cheaper one.", h.last())
        h.said.clear(); h.results = listOf(p("Nike socks", 20.0)); h.query = "nike socks"
        h.searchAnswer = { _, _ -> listOf(p("Nike socks", 20.0), p("Hanes socks", 8.0, "Target"), p("Gold socks", 30.0), p("Fruit socks", 12.0, "Amazon")) }
        assertTrue(e.handle("is there a cheaper one"))
        assertEquals(listOf("Looking for a cheaper one.", "Cheaper than $20.00: 1. Hanes socks, $8.00 at Target. 2. Fruit socks, $12.00 at Amazon."), h.said)
        h.said.clear(); h.searchAnswer = { _, _ -> listOf(p("Gold socks", 30.0)) }
        e.handle("cheaper one"); assertEquals("I couldn't find a cheaper one — $20.00 is the lowest I found.", h.last())
    }

    @Test fun followBrandAndCheck() {
        val h = FakeHost(NOON); val e = Extras(h)
        assertTrue(e.handle("follow nike"))
        assertEquals("I'll watch nike and tell you when it has a sale. Say \"check my brand watches\" any time to check now.", h.last())
        e.handle("follow nike"); assertEquals("I'm already watching nike for sales.", h.last())
        h.results = listOf(p("Adidas shoe", 50.0, brand = "Adidas"))
        e.handle("follow this brand"); assertTrue(h.last().startsWith("I'll watch Adidas"))
        h.said.clear(); h.searchAnswer = { q, _ -> if (q.startsWith("nike")) listOf(p("Nike tee", 15.0)) else emptyList() }
        e.handle("check my brand watches")
        assertEquals(listOf("Checking your brands.", "nike: Nike tee, $15.00 at Walmart. Adidas: no sale found right now."), h.said)
    }

    @Test fun spentThisMonthFromPickedItems() {
        val h = FakeHost(NOON); val e = Extras(h)
        e.handle("how much did I spend this month"); assertEquals("This month you haven't picked anything to buy yet.", h.last())
        h.hist += HistoryEntry("Socks", 10.0, store = "Walmart", at = NOON - 3600_000)
        h.hist += HistoryEntry("Shoes", 40.5, store = "Target", at = NOON - 86_400_000)
        h.hist += HistoryEntry("Old", 99.0, store = "Target", at = NOON - 40L * 86_400_000)
        e.handle("how much did i spend")
        assertEquals("This month you picked $50.50 worth — $10.00 at Walmart, $40.50 at Target. That's the items you picked to buy; I can't see the store's receipts.", h.last())
        e.handle("how much did i spend last month"); assertEquals("Last month you picked $99.00 worth — $99.00 at Target. That's the items you picked to buy; I can't see the store's receipts.", h.last())
    }

    @Test fun weeklyShopFromWhatHeBuysMost() {
        val h = FakeHost(NOON); val e = Extras(h)
        e.handle("weekly shop"); assertEquals("You don't have a usual basket yet — buy a few things more than once and I'll build one from what you buy most.", h.last())
        val milk = p("Milk", 3.5); val eggs = p("Eggs", 4.0, "Target")
        repeat(3) { e.noteBuy(milk) }; repeat(2) { e.noteBuy(eggs) }; e.noteBuy(p("Once", 1.0))
        e.handle("buy my weekly shop")
        assertEquals("Your usual basket: 1. Milk, $3.50 last time at Walmart. 2. Eggs, $4.00 last time at Target. About $7.50 in all. Buy them one by one?", h.last())
        h.said.clear(); assertTrue(e.handle("yes"))
        assertEquals(listOf("Your weekly shop is on your list — 2 things. Now buying them one by one."), h.said.filter { !it.startsWith("Glad") })
        assertEquals(1, h.walks); assertEquals(2, h.list.size)
    }

    @Test fun everyTwoWeeksSchedule() {
        val h = FakeHost(NOON); val e = Extras(h)
        h.results = listOf(p("Paper towels 12 pack", 19.0))
        e.handle("order it every two weeks"); assertEquals("I'll order Paper towels 12 pack every 2 weeks — I'll ask you before each order goes through.", h.last())
        e.handle("what am i ordering"); assertEquals("You're ordering Paper towels 12 pack every 2 weeks.", h.last())
        e.handle("stop ordering paper towels"); assertEquals("Stopped ordering Paper towels 12 pack.", h.last())
        e.handle("my reorders"); assertEquals("Nothing is set to reorder.", h.last())
        assertEquals(14, Extras.parseInterval("2 weeks")); assertEquals(30, Extras.parseInterval("month")); assertNull(Extras.parseInterval("sometimes"))
    }

    @Test fun recipeToCartAddsEveryIngredientOnOneYes() {
        val h = FakeHost(NOON); val e = Extras(h)
        e.setPendingRecipe("banana cake", listOf("bananas" to p("Bananas", 2.0), "flour" to p("Flour", 3.0), "vanilla" to null))
        assertTrue(e.handle("yes please"))
        assertEquals("Added 2 ingredients to your list, about $5.00 in all. I couldn't find vanilla.", h.last())
        e.setPendingRecipe("cake", listOf("eggs" to p("Eggs", 4.0)))
        assertTrue(e.handle("no")); assertEquals("Okay, not added.", h.last())
        e.setPendingRecipe("cake", listOf("eggs" to p("Eggs", 4.0)))
        assertFalse("a new request is never a yes", e.handle("find me red shoes"))
    }

    @Test fun giftFinderAsksInterestBudgetThenIdeas() {
        val h = FakeHost(NOON); val e = Extras(h)
        assertTrue(e.handle("a gift for my wife"))
        assertEquals("A gift for your wife. What does she like? Tell me an interest — or say skip.", h.last())
        e.handle("she loves gardening"); assertEquals("And how much do you want to spend? Say an amount, or skip.", h.last())
        h.searchAnswer = { _, _ -> listOf(p("Garden gloves", 15.0), p("Trowel set", 45.0), p("Seed kit", 25.0, "Target")) }
        h.said.clear(); e.handle("under 30 dollars")
        assertEquals(Pair("gift for wife gardening", 30.0), h.searches.last())
        assertEquals(listOf("Searching for gift ideas for your wife.", "Here are some ideas for your wife: 1. Garden gloves, $15.00 at Walmart. 2. Seed kit, $25.00 at Target. Say the first, second or third one — or the cheaper one — and I'll put it on your list."), h.said)
        e.handle("the second one"); assertEquals("Seed kit is on your list.", h.last())
        assertFalse("an age or budget = a plain search", e.handle("a gift for my 8 year old under 20 dollars"))
    }

    @Test fun familyListShareSyncAndChoice() {
        val h = FakeHost(NOON); val e = Extras(h)
        e.handle("show the family list"); assertEquals("Your list isn't shared with anyone yet. Say \"share my list with\" and a name to start a family list.", h.last())
        h.postAnswer = { path, _ -> when (path) {
            "/api/share/create" -> JsonObject().apply { addProperty("ok", true); addProperty("code", "ABC123") }
            "/api/share/list" -> JsonParser.parseString("""{"items":[{"url":"u9","title":"Diapers","price":20,"store":"Target","added_by":"Rivka"}],"members":[{"name":"Rivka","status":"joined"},{"name":"Avi","status":"invited"}]}""").asJsonObject
            else -> JsonObject().apply { addProperty("ok", true) } } }
        e.handle("share my list with Rivka")
        assertEquals("I made an invite link for rivka. Pick how to send it — text or WhatsApp.", h.last())   // web norm() lower-cases the words too
        assertEquals("Nati shared their AIN Shop shopping list with you — tap the link to join: https://test-ain-shop.natimedwed.workers.dev/share?code=ABC123", h.shared.single())
        e.handle("who is on my list"); assertEquals("On your shared list: Rivka.", h.last())
        h.said.clear(); e.handle("sync my list")
        assertEquals(listOf("Syncing your shared list.", "Synced. 1 thing on the family list. New: Diapers added by Rivka."), h.said)
        e.handle("family list"); assertEquals("Family list: 1. Diapers, $20.00 at Target, added by Rivka.", h.last())
        // now an add asks which list
        e.proposeAdd(p("Wipes", 6.0), null); e.handle("yes"); assertEquals("Your list or the family list?", h.last())
        e.handle("the family list"); assertTrue(h.last().startsWith("Wipes is on the family list now — your family can see it. That is 2 things"))
        assertTrue(h.posts.any { it.first == "/api/share/add" && it.second.get("code").asString == "ABC123" })
        // delete my data (same as iPhone/web legal-common.js serverDelete): the owner token she made goes to the server
        val del = e.serverDeleteBody()
        assertTrue(del.get("owner").asString.isNotBlank()); assertEquals("", del.get("push_token").asString)
    }

    @Test fun deleteMyDataSendsNoOwnerWithoutAFamilyList() {
        val e = Extras(FakeHost(NOON))
        assertEquals("", e.serverDeleteBody().get("owner").asString)
    }

    @Test fun receiptIsReadWithAnHonestSumCheck() {
        val h = FakeHost(NOON); val e = Extras(h)
        e.handle("read my receipt"); assertEquals(1, h.cameras); assertEquals("Hold the receipt toward the camera.", h.last())
        e.receiptResult(Extras.Receipt("Walmart", listOf(Extras.ReceiptItem("Milk", 3.5), Extras.ReceiptItem("Bread", 2.5)), 6.48))
        assertEquals("Receipt from Walmart: 2 items. Milk $3.50 Bread $2.50 Total $6.48. That's $0.48 more than the items add up to — the difference may be tax.", h.last())
        e.receiptResult(null); assertEquals("I couldn't read a receipt in that photo. Try again with the receipt flat and well lit.", h.last())
    }

    @Test fun emailFeedbackDictateReadBackSend() {
        val h = FakeHost(NOON); val e = Extras(h)
        h.postAnswer = { _, _ -> JsonObject().apply { addProperty("ok", true); addProperty("sent", false) } }
        assertTrue(e.handle("send feedback"))
        assertEquals("Tell me your feedback. Say it all, then stop talking. You can also email us yourself at ainshop.accessible@gmail.com.", h.last())
        e.handle("the app is great"); assertEquals("You said: the app is great. Say yes to send it, add more, or cancel.", h.last())
        e.handle("yes"); assertEquals("Saved. Thank you — AIN Shop will read your feedback.", h.last())
        assertEquals("the app is great", h.posts.single().second.get("text").asString)
        // offline: the words are kept and offered next time
        h.postAnswer = { _, _ -> null }
        e.handle("I want to send feedback"); e.handle("fix the socks"); e.handle("send it")
        assertEquals("I could not send it right now, but I kept your words. Say send feedback to try again.", h.last())
        e.handle("feedback"); assertEquals("You have feedback that did not send yet: fix the socks. Say yes to send it now, or cancel.", h.last())
        e.handle("cancel"); assertEquals("Okay, cancelled. Nothing was sent.", h.last())
        e.handle("what's your email"); assertTrue(h.last().contains("a, i, n, s, h, o, p, dot"))
    }

    @Test fun wakeWordOnOffIsSaidBack() {
        val h = FakeHost(NOON); val e = Extras(h)
        assertTrue(e.handle("turn on wake word"))
        assertEquals("Wake word on. While the app is open, say Hey AIN Shop and I will listen. It cannot listen when the app is closed.", h.last())
        assertTrue(e.wakeOn() && h.wakeState)
        e.handle("turn off the wake word"); assertEquals("Wake word off. Tap the talk button when you want me to listen.", h.last()); assertFalse(e.wakeOn())
    }

    @Test fun firstRunTourOnceThenReplayAndDueReminders() {
        val h = FakeHost(NOON); val e = Extras(h)
        assertEquals(Extras.tourText(), e.takeTourText()); assertNull("only the first time", e.takeTourText())
        e.handle("replay the tour"); assertEquals(Extras.tourText(), h.last())
        e.handle("skip"); assertEquals(1, h.stops)
        e.handle("remind me to buy milk in 5 minutes")
        assertEquals("", e.takeDueLine(NOON + 60_000))
        assertEquals("Reminder: buy milk. Say \"add it to my list\" to add it.", e.takeDueLine(NOON + 6 * 60_000))
        assertEquals("spoken once", "", e.takeDueLine(NOON + 7 * 60_000))
    }

    @Test fun liveVoiceToolsReachTheSameFeatures() {
        val h = FakeHost(NOON); val e = Extras(h)
        val r = e.liveTool("set_reminder", JsonObject().apply { addProperty("item", "milk"); addProperty("when", "tomorrow") })
        assertEquals("Reminder set: buy milk tomorrow morning.", r); assertTrue("captured, not spoken twice", h.said.isEmpty())
        assertEquals("You have no reminders set.".let { "Your reminders: buy milk tomorrow morning." }, e.liveTool("list_reminders", JsonObject()))
        assertEquals("All your carts are empty.", e.liveTool("carts_read", JsonObject()))
        assertNull("unknown stays unknown", e.liveTool("no_such_tool", JsonObject()))
    }

    @Test fun newRequestsAndPlainSearchesFallThrough() {
        val h = FakeHost(NOON); val e = Extras(h)
        listOf("red shoes", "socks size 12", "make a banana cake", "buy number 2", "yes", "next", "show my list", "help me find a tie").forEach {
            assertFalse(it, e.handle(it))
        }
        assertTrue(h.said.isEmpty())
    }
}
