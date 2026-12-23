package com.ainshop.app.rules

import com.google.gson.JsonElement
import com.google.gson.JsonObject
import com.google.gson.JsonParser
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

// Parity with the iPhone/web rules. Every case below was answered by the REAL
// web JavaScript (ain-shop-claude-fix1) via ain-shop-shared/tools/make-parity-fixtures.mjs.
// The Kotlin port must give exactly the same answer for every case.
// If a web rule changes, re-run the generator: these tests then fail until
// the Kotlin port is updated — that is the "one update reaches all three" check.
class ParityTest {
    private fun cases(file: String): List<JsonObject> {
        val stream = javaClass.classLoader!!.getResourceAsStream("parity/$file")
            ?: error("missing parity/$file — run: node ../ain-shop-shared/tools/make-parity-fixtures.mjs")
        val root = JsonParser.parseReader(stream.reader()).asJsonObject
        return root.getAsJsonArray("cases").map { it.asJsonObject }
    }

    private fun JsonObject.str(k: String): String? = get(k)?.takeIf { !it.isJsonNull }?.asString
    private fun JsonObject.dbl(k: String): Double? = get(k)?.takeIf { !it.isJsonNull }?.asDouble
    private fun JsonObject.bool(k: String): Boolean = get(k)?.takeIf { !it.isJsonNull }?.asBoolean ?: false
    private fun JsonElement?.strList(): List<String>? = this?.takeIf { it.isJsonArray }?.asJsonArray?.map { it.asString }

    private fun runAll(name: String, list: List<JsonObject>, check: (JsonObject) -> Pair<Any?, Any?>) {
        val fails = ArrayList<String>()
        for (c in list) {
            val (want, got) = check(c)
            if (want != got) fails.add("$c\n    want=$want\n    got =$got")
        }
        println("parity $name: ${list.size - fails.size}/${list.size}")
        assertTrue("$name: ${fails.size} of ${list.size} differ from the web:\n" + fails.take(8).joinToString("\n"), fails.isEmpty())
    }

    @Test fun clarifyResolverMatchesWeb() = runAll("clarify", cases("clarify.json")) { c ->
        val h = c.getAsJsonObject("held")
        val held = PendingClarify(
            item = h.str("item")!!, options = h.get("options").strList()!!, question = h.str("question") ?: "",
            queries = h.get("queries").strList(), repeats = h.get("repeats")?.asInt ?: 0,
            said = h.str("said"),   // phase 2: his own words (brand / size kept)
        )
        val o = c.getAsJsonObject("out")
        val want = ClarifyResult(o.str("resolved"), o.bool("cancel"), o.bool("reask"), o.str("meta"), o.str("say"))
        want to ClarifyResolver.resolve(c.str("text")!!, held)
    }

    @Test fun echoFragmentsMatchWeb() = runAll("fragments", cases("fragments.json")) { c ->
        val tight = c.get("tight")?.takeIf { !it.isJsonNull }?.asBoolean
        c.bool("out") to EchoGuard.isFragmentOf(c.str("text")!!, c.str("line")!!, c.bool("onHer"), tight)
    }

    @Test fun bareAckAndSmallTalkMatchWeb() = runAll("bareack", cases("bareack.json")) { c ->
        (c.bool("bare") to c.str("kind")) to (EchoGuard.bareAck(c.str("text")) to EchoGuard.smallTalkKind(c.str("text")))
    }

    @Test fun strictYesMatchesWeb() = runAll("strictyes", cases("strictyes.json")) { c ->
        c.str("out") to StoreGate.strictYes(c.str("text")!!, c.get("extra").strList()!!)
    }

    @Test fun buyTargetMatchesWeb() = runAll("buytarget", cases("buytarget.json")) { c ->
        // The generator runs with no results on screen, so "buy it" has no target there either.
        c.get("out")?.takeIf { !it.isJsonNull }?.asInt to StoreGate.buyTarget(c.str("text")!!, 0, -1)
    }

    @Test fun buyReadBackMatchesWeb() = runAll("buyfacts", cases("buyfacts.json")) { c ->
        val p = c.getAsJsonObject("product")
        val item = BuyItem(
            title = p.str("title") ?: "", store = p.str("store") ?: "", price = p.dbl("price"),
            seller = p.str("seller"), option = p.str("variant") ?: p.str("size") ?: p.str("option"), returns = p.str("returns"),
            priceConfirmed = p.bool("price_confirmed"), priceSource = p.str("price_source"), shortName = p.str("short_name"),
        )
        c.str("out") to StoreGate.buyFactsLine(item, c.get("n").asInt)
    }

    @Test fun twoSentenceReviewsMatchWeb() = runAll("reviews", cases("reviews.json")) { c ->
        val d = c.getAsJsonObject("data")
        val texts = d.get("reviews_text")?.takeIf { it.isJsonArray }?.asJsonArray?.map {
            val o = it.asJsonObject; ReviewText(o.str("text") ?: "", o.dbl("rating"))
        } ?: emptyList()
        val data = ReviewData(d.dbl("rating"), d.get("reviews")?.takeIf { !it.isJsonNull }?.asInt, texts)
        val o = c.getAsJsonObject("out")
        ReviewSummaryResult(o.bool("has"), o.str("text")!!) to ReviewSummary.twoSentences(data)
    }

    @Test fun firstSentenceMatchesWeb() = runAll("firstsentence", cases("firstsentence.json")) { c ->
        c.str("out") to ReviewSummary.firstSentence(c.str("text"))
    }

    @Test fun nameClassifyMatchesWeb() = runAll("name", cases("name.json")) { c ->
        val o = c.getAsJsonObject("out")
        NameClass(o.str("kind")!!, o.str("name")) to NameGreeting.classify(c.str("text"), c.bool("expecting"))
    }

    @Test fun greetingMatchesWeb() = runAll("greet", cases("greet.json")) { c ->
        c.str("out") to NameGreeting.greetLine(c.str("lang")!!, c.str("name"))
    }

    @Test fun runningLowMatchesWeb() {
        val list = cases("runninglow.json")
        var steps = 0
        val fails = ArrayList<String>()
        for (c in list) {
            var now = c.get("start").asLong
            val st = RunLowState()
            for (e in c.getAsJsonArray("steps")) {
                val o = e.asJsonObject
                val step = o.str("step")!!
                val want = o.str("out")
                val got: String? = when {
                    step.startsWith("+") -> { now += step.drop(1).toLong() * 86_400_000L; null }
                    step == "@open" -> RunningLow.openingLine(st, now)
                    else -> RunningLow.handle(step, st, now)
                }
                steps++
                if (want != got) fails.add("$step\n    want=$want\n    got =$got")
            }
        }
        println("parity runninglow: ${steps - fails.size}/$steps steps")
        assertTrue("runninglow: ${fails.size} steps differ from the web:\n" + fails.take(8).joinToString("\n"), fails.isEmpty())
    }

    @Test fun fixturesAreNotEmpty() {
        val n = listOf("clarify.json", "fragments.json", "bareack.json", "strictyes.json", "buytarget.json", "buyfacts.json",
            "reviews.json", "firstsentence.json", "name.json", "greet.json", "runninglow.json").sumOf { cases(it).size }
        assertTrue("expected hundreds of parity cases, got $n", n > 500)
    }
}
