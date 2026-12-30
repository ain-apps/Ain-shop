package com.ainshop.app.data

import com.ainshop.app.rules.CategoryRules
import com.ainshop.app.rules.SpokenLines
import com.google.gson.Gson
import com.google.gson.JsonParser
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File

// Test 143 (Nati Dec 29 "Okay. Do it.", TEST only). The main-word / common-meaning / parts / format
// rules, the 502 retry + honest source_failed answer and the 12 s cap run on the SERVER, so Android
// gets the order for free. What Android must do itself, the same way as the web: detect the category
// with the SAME shared table (CategoryRules.kt generated from category-rules.json), say the server's
// category line (or the same one from the table), say source_failed / time_cap honestly.
// Typed / simulated only — not phone proof.
class Test143RulesTest {
    private val gson = Gson()

    @Test fun categoryDetectionMatchesTheWebOnEveryParityCase() {
        val f = File("src/test/resources/parity/categoryrules.json")
        val cases = JsonParser.parseString(f.readText()).asJsonObject.getAsJsonArray("cases")
        assertTrue(cases.size() >= 400)
        var bad = 0
        val firstBad = mutableListOf<String>()
        for (e in cases) {
            val c = e.asJsonObject
            val q = c.get("q").asString
            val want = if (c.get("category").isJsonNull) null else c.get("category").asString
            val r = CategoryRules.detect(q)
            val say = CategoryRules.spoken(r)
            val wantLines = c.getAsJsonArray("lines").map { it.asString }
            val wantAsk = if (c.get("ask").isJsonNull) null else c.get("ask").asString
            val wantSub = if (c.get("sub") == null || c.get("sub").isJsonNull) null else c.get("sub").asString
            if (r?.category != want || r?.sub != wantSub || (r?.lines ?: emptyList()) != wantLines || r?.ask != wantAsk || say != c.get("say").asString) {
                bad++; if (firstBad.size < 5) firstBad.add("$q -> ${r?.category} want $want")
            }
        }
        assertEquals("parity mismatches: $firstBad", 0, bad)
    }

    @Test fun newCategoriesAndSubcategories() {
        assertTrue(CategoryRules.CATS.size >= 57)
        assertEquals("mobility", CategoryRules.detect("rollator")?.category)
        assertEquals("walkers", CategoryRules.detect("rollator")?.sub)
        assertEquals("hearing", CategoryRules.detect("otc hearing aid")?.category)
        assertEquals("eyeglasses", CategoryRules.detect("reading glasses")?.category)
        assertEquals("cat_ask_reader_strength", CategoryRules.detect("reading glasses")?.ask)
        assertNull(CategoryRules.detect("reading glasses +2.0")?.ask)
        assertEquals("flooring", CategoryRules.detect("vinyl plank flooring")?.category)
        assertEquals("cat_ask_sqft", CategoryRules.detect("vinyl plank flooring")?.ask)
        assertEquals("bikes", CategoryRules.detect("mountain bike")?.category)
        assertEquals("fitness", CategoryRules.detect("exercise bike")?.category)
        assertEquals("collectibles", CategoryRules.detect("pokemon cards")?.category)
        assertTrue(CategoryRules.spoken(CategoryRules.detect("pokemon cards")).contains("authentic"))
    }

    @Test fun keySafetyLines() {
        val ph = CategoryRules.detect("ibuprofen")!!
        assertEquals("pharmacy", ph.category)
        assertTrue(ph.flags.contains("otc_only"))
        assertTrue(CategoryRules.detect("vitamin d")!!.flags.contains("otc_only"))
        assertTrue(CategoryRules.spoken(CategoryRules.detect("brake pads")).contains("year", ignoreCase = true))
        assertFalse(CategoryRules.spoken(CategoryRules.detect("mezuzah")).contains("kosher", ignoreCase = true))
        assertTrue(CategoryRules.spoken(CategoryRules.detect("print my photos")).contains("upload", ignoreCase = true))
        assertTrue(CategoryRules.rxOnly("Ibuprofen 800mg Rx Only"))
        assertFalse(CategoryRules.rxOnly("Advil Ibuprofen 200mg Tablets"))
        assertNull(CategoryRules.detect("hello"))
    }

    @Test fun serverCategorySayWinsElseTheSameTableLine() {
        val j = """{"query":"ibuprofen","products":[{"title":"Advil 200mg","price":11.0,"store":"Walmart","url":"u"}],"total":1,
            "category_rules":{"category":"pharmacy","name":"pharmacy","lines":["cat_rx","cat_pharmacy"],"ask":null,"flags":["otc_only","no_claims"],"rx_dropped":1,"say":"S."}}"""
        val r = gson.fromJson(j, SearchResponse::class.java)
        assertEquals("pharmacy", r.categoryRules?.category)
        assertEquals(1, r.categoryRules?.rxDropped)
        assertEquals("S.", categoryLineFor(r, "ibuprofen"))
        val noSay = CategoryRulesInfo(category = "pharmacy", lines = listOf("cat_pharmacy"))
        assertEquals(SpokenLines.line("cat_pharmacy"), noSay.spokenLine())
        // an old server answer without category_rules: the phone detects it with the same table
        val old = gson.fromJson("""{"query":"crib","products":[],"total":0}""", SearchResponse::class.java)
        assertEquals(CategoryRules.spoken(CategoryRules.detect("crib")), categoryLineFor(old, "crib"))
        assertNull(categoryLineFor(old, "hello"))
    }

    @Test fun sourceFailedAndTimeCapParse() {
        // the worker sends query as plain text on this path too (an object made Gson throw before Dec 22)
        val j = """{"query":"sticky notes","products":[],"total":0,"partial":false,"source_failed":true,"say":"I couldn't reach the stores."}"""
        val r = gson.fromJson(j, SearchResponse::class.java)
        assertEquals(true, r.sourceFailed)
        assertTrue(r.products.isEmpty())
        val t = gson.fromJson("""{"query":"x","products":[],"total":0,"time_capped":true,"time_cap_say":"T."}""", SearchResponse::class.java)
        assertEquals(true, t.timeCapped)
        assertEquals("T.", t.timeCapSay)
        assertNotNull(SpokenLines.line("source_failed", mapOf("asked" to "sticky notes")).takeIf { it.contains("sticky notes") })
        assertTrue(SpokenLines.line("time_cap").contains("12"))
    }

    @Test fun queryParsesAsTextOrObject() {
        // the worker's main answer (feed index / web) sends query as an object; error / honest paths send text
        val obj = gson.fromJson("""{"query":{"query":"wireless mouse","raw_query":"wireless mouse","stores":[],"max_price":null,"n":8},"products":[{"title":"M310 Wireless Mouse","store":"S","url":"u"}],"total":32,"source":"feed_index"}""", SearchResponse::class.java)
        assertEquals("wireless mouse", obj.query)
        assertEquals(1, obj.products.size)
        assertEquals("tie", gson.fromJson("""{"query":"tie","products":[],"total":0}""", SearchResponse::class.java).query)
        assertEquals("said", gson.fromJson("""{"query":{"raw_query":"said"},"products":[],"total":0}""", SearchResponse::class.java).query)
        assertNull(gson.fromJson("""{"query":null,"products":[],"total":0}""", SearchResponse::class.java).query)
        assertNull(gson.fromJson("""{"products":[],"total":0}""", SearchResponse::class.java).query)
    }

    @Test fun wiringInViewModelAndLiveTools() {
        val root = File("src/main/java/com/ainshop/app")
        val vm = File(root, "ui/AppViewModel.kt").readText()
        val lt = File(root, "live/LiveTools.kt").readText()
        assertTrue(vm.contains("categoryLineFor") && vm.contains("sourceFailed") && vm.contains("timeCap"))
        assertTrue(lt.contains("category_note") && lt.contains("source_say") && lt.contains("time_note"))
    }

    @Test fun buildIs143() {
        assertTrue(ApiEndpoints.TEST_BUILD >= 143)   // test 144 re-pin: exact build in Test144RulesTest
        assertTrue(File("src/main/java/com/ainshop/app/live/VoiceMode.kt").readText().contains("BUILD = \"test "))
    }
}
