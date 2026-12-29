package com.ainshop.app.data

import com.google.gson.Gson
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File

// Test 141 (Nati Dec 28, TEST only): the 12 global search rules live on the
// SERVER (globalrules.js, one final pass in _worker.js finalize), so Android
// gets the order, the drops and the fields for free. What Android must do
// itself: read the new fields and say them the same way as the web.
class Test141RulesTest {
    private val gson = Gson()
    private val json = """{"query":"eggs","products":[
        {"title":"Large Eggs 12 count","price":4.99,"currency":"USD","store":"Walmart","url":"https://www.walmart.com/ip/1","price_status":"shown",
         "unit_price":{"amount":0.4158,"unit":"each","text":"${'$'}0.42 each","size_from_title":"12 count"},"was_price":5.49,"on_sale":true},
        {"title":"Cage Free Eggs","price":null,"store":"Kroger","url":"https://www.kroger.com/p/x/0001","price_status":"not_shown"}],
        "total":2,"rules_note":"Some of these do not say gluten-free on the listing. Check the label before you buy.","cost_capped":true}"""

    @Test fun newFieldsParse() {
        val r = gson.fromJson(json, SearchResponse::class.java)
        assertEquals("Some of these do not say gluten-free on the listing. Check the label before you buy.", r.rulesNote)
        assertTrue(r.costCapped == true)
        val a = r.products[0]
        assertEquals("\$0.42 each", a.unitPrice?.text)
        assertEquals("shown", a.priceStatus)
        assertTrue(a.onSale == true)
        assertEquals(5.49, a.wasPrice!!, 1e-9)
        assertEquals("not_shown", r.products[1].priceStatus)
    }

    @Test fun spokenPrice_unitPriceOnlyBesideARealPrice() {
        val r = gson.fromJson(json, SearchResponse::class.java)
        val s = r.products[0].spokenPrice()
        assertTrue(s, s.endsWith("(\$0.42 each)"))
        assertEquals("price not shown", r.products[1].spokenPrice())
        // a unit price without a price is never spoken (never a guessed price)
        val odd = Product(title = "X", price = null, unitPrice = UnitPrice(0.1, "oz", "\$0.10 per ounce"))
        assertEquals("price not shown", odd.spokenPrice())
    }

    @Test fun oldAnswersStillParse() {
        val r = gson.fromJson("""{"query":"tie","products":[{"title":"Silk Tie","price":19.99,"store":"S","url":"u"}],"total":1}""", SearchResponse::class.java)
        assertNull(r.rulesNote); assertNull(r.costCapped); assertNull(r.products[0].unitPrice)
    }

    @Test fun speechSitesUseTheSharedWords() {
        val root = File("src/main/java/com/ainshop/app")
        val vm = File(root, "ui/AppViewModel.kt").readText()
        val lt = File(root, "live/LiveTools.kt").readText()
        assertTrue(vm.contains("response.rulesNote"))
        assertTrue(vm.contains("p.spokenLine(p.title)"))
        assertTrue(lt.contains("addProperty(\"rules_note\""))
        assertTrue(lt.contains("p.spokenLine(p.spokenName(80)"))
        assertFalse("no client re-sort may undo the server order", Regex("sortedBy \\{ it\\.price").containsMatchIn(vm))
    }

    // rules 13-16 (Nati Dec 28): the same words as web globalrules.offerSpoken / pricespeech offerBits
    @Test fun offerFieldsParseAndSpeak() {
        val j = """{"query":"lamp","products":[
            {"title":"Lamp","price":20.0,"store":"Target","url":"u","delivery":"Pickup today","delivery_status":"shown",
             "shipping_cost":0,"shipping_status":"shown","total_price":20.0,"stock_status":"in_stock","in_stock":true,
             "return_policy":"Free 90-day returns","return_status":"shown"},
            {"title":"Desk Lamp","price":12.5,"store":"Walmart","url":"u2","shipping_cost":4.99,"total_price":17.49,
             "stock_status":"not_shown","return_status":"not_shown","delivery_status":"not_shown"}],"total":2}"""
        val r = gson.fromJson(j, SearchResponse::class.java)
        val a = r.products[0].offerSpoken()
        assertEquals("Pickup today", a.head)
        assertTrue(a.tail, a.tail.startsWith("free shipping, ") && a.tail.endsWith(", in stock, returns: Free 90-day returns"))
        assertEquals("", a.missing)
        val b = r.products[1].offerSpoken()
        assertEquals("", b.head)
        assertTrue(b.tail, b.tail.startsWith("plus ") && b.tail.contains(" shipping, ") && b.tail.endsWith(" total"))
        assertEquals("delivery, stock and return policy not shown", b.missing)
        val line = r.products[1].spokenLine("Desk Lamp")
        assertTrue(line, line.startsWith("Desk Lamp, ") && line.endsWith(". Delivery, stock and return policy not shown."))
    }

    @Test fun neverFakeStockOrShipping() {
        val p = Product(title = "X", price = 5.0)   // nothing stated
        val o = p.offerSpoken()
        assertEquals("delivery, shipping, stock and return policy not shown", o.missing)
        assertFalse(o.tail.contains("in stock"))
        // stock_status not_shown wins over nothing; out_of_stock is said
        assertTrue(Product(title = "Y", stockStatus = "out_of_stock").offerSpoken().tail.contains("out of stock"))
        // the old free-form returns field is still read (never invented)
        val ret = gson.fromJson("""{"title":"Z","returns":{"text":"30-day returns"}}""", Product::class.java)
        assertTrue(ret.offerSpoken().tail.contains("returns: 30-day returns"))
    }

    @Test fun buildIs141OrLater() {
        // test 142 keeps every test-141 rule; the exact build number is checked in Test142RulesTest
        assertTrue(ApiEndpoints.TEST_BUILD >= 141)
    }
}
