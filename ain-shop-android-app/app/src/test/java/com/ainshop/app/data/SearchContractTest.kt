package com.ainshop.app.data

import com.google.gson.Gson
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File

// The search contract with the shared backend (same server as the iPhone).
// The JSON below is the exact shape ain-shop-claude-fix1/_worker.js sends.
class SearchContractTest {
    private val gson = Gson()

    @Test fun normalAnswerParses_queryIsAString() {
        // Before Dec 22, 2026 SearchResponse.query was an object, so Gson threw
        // on this exact answer and every Android search failed.
        val json = """{"query":"men's tie","products":[{"title":"Silk Necktie","price":19.99,"currency":"USD","store":"Walmart","url":"https://walmart.com/x","rating":4.5,"reviews":120,"in_stock":true,
            "short_name":"Silk Necktie","seller":"Walmart","returns":{"text":"90 days"},"variant":{"id":"v1","name":"Navy"},"price_confirmed":false,
            "reviews_text":[{"text":"Great tie.","rating":5,"author":"A","date":"2026-12-01"}]}],"total":30,"partial":false,"searched_at":1797959692648,"source":"live","cents":18}"""
        val r = gson.fromJson(json, SearchResponse::class.java)
        assertEquals("men's tie", r.query)
        assertEquals(1, r.products.size)
        assertEquals(30, r.total)
        val p = r.products[0]
        assertEquals("90 days", p.returnsText())
        assertEquals("Navy", p.optionText())
        assertEquals("Great tie.", p.reviewsText!![0].text)
        assertNull(r.clarify)
    }

    @Test fun returnsAndVariantAsPlainStringsParseToo() {
        val json = """{"query":"drill","products":[{"title":"Drill","store":"Amazon","url":"u","returns":"Free returns within 30 days.","variant":"20V"}],"total":1}"""
        val p = gson.fromJson(json, SearchResponse::class.java).products[0]
        assertEquals("Free returns within 30 days.", p.returnsText())
        assertEquals("20V", p.optionText())
        val none = gson.fromJson("""{"query":"x","products":[{"title":"X","store":"S","url":"u","returns":null}],"total":1}""", SearchResponse::class.java).products[0]
        assertEquals("", none.returnsText())   // never invented
    }

    @Test fun clarifyAnswerParses() {
        val json = """{"query":"tie","products":[],"total":0,"command":"clarify","needs_type":true,"clarify":{"item":"men's tie","options":["neckties","bow ties","skinny ties"]},"say":"What kind of tie — neckties, bow ties, or skinny ties?","cents":0}"""
        val r = gson.fromJson(json, SearchResponse::class.java)
        assertEquals("clarify", r.command)
        assertEquals(true, r.needsType)
        assertEquals("men's tie", r.clarify!!.item)
        assertEquals(listOf("neckties", "bow ties", "skinny ties"), r.clarify!!.options)
        assertTrue(r.say!!.startsWith("What kind of tie"))
    }

    @Test fun broadOkIsSentOnlyWhenSet() {
        assertFalse(gson.toJson(SearchRequest(query = "tie")).contains("broad_ok"))
        assertTrue(gson.toJson(SearchRequest(query = "men's tie", broadOk = true)).contains("\"broad_ok\":true"))
    }

    @Test fun detailsCarryWrittenReviews() {
        val d = gson.fromJson("""{"url":"u","store":"s","rating":4.2,"reviews":88,"reviews_text":[{"text":"Good.","rating":4}]}""", DetailsResponse::class.java)
        assertEquals("Good.", d.reviewsText!![0].text)
    }

    // The same server as the iPhone test build, and the same build marker.
    @Test fun testServerAndBuildComeFromTheSharedConfig() {
        val cfg = File("../../ain-shop-shared/config.json").takeIf { it.exists() } ?: File("../ain-shop-shared/config.json")
        val text = cfg.readText()
        assertTrue(text.contains("\"test_site_url\": \"${ApiEndpoints.TEST_BASE_URL}\""))
        assertTrue(text.contains("\"test_build\": ${ApiEndpoints.TEST_BUILD}"))
        assertTrue(text.contains("\"api_base_url\": \"${ApiEndpoints.LIVE_BASE_URL}\""))
    }

    @Test fun serverStillSendsTheClarifyShapeAndHonoursBroadOk() {
        val worker = File("../../ain-shop-claude-fix1/_worker.js").takeIf { it.exists() } ?: File("../ain-shop-claude-fix1/_worker.js")
        val src = worker.readText()
        assertTrue(src.contains("command: 'clarify', needs_type: true, clarify: { item: bc.item, options: bc.options }, say: bc.question"))
        assertTrue(src.contains("b.broad_ok !== true"))
    }
}
