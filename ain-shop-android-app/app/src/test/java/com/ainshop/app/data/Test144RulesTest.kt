package com.ainshop.app.data

import com.google.gson.Gson
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File

// Test 144: Kroger nearest store by shopper ZIP. The lookup runs on the SERVER (Locations + Product
// APIs, $0); Android sends the saved ZIP with the search (already did) and says grocery_note after
// the items, the same words as the web. Typed / simulated only — not phone proof.
class Test144RulesTest {
    private val gson = Gson()

    @Test fun groceryNoteParsesAllKinds() {
        val store = gson.fromJson(
            """{"query":"milk","products":[{"title":"Kroger Milk","price":2.99,"store":"Kroger","url":"u"}],"total":1,
               "grocery_note":{"kind":"store","zip":"48237","say":"Kroger prices are from Kroger in Oak Park, the nearest Kroger store to ZIP 48237."}}""",
            SearchResponse::class.java)
        assertEquals("store", store.groceryNote?.kind)
        assertTrue(store.groceryNote!!.say!!.contains("Oak Park"))
        val noZip = gson.fromJson("""{"query":"milk","products":[],"total":0,"grocery_note":{"kind":"no_zip","say":"Tell me your ZIP code."}}""", SearchResponse::class.java)
        assertEquals("no_zip", noZip.groceryNote?.kind)
        val noStore = gson.fromJson("""{"query":"milk","products":[],"total":0,"grocery_note":{"kind":"no_store","zip":"99701","say":"There is no Kroger store near ZIP 99701."}}""", SearchResponse::class.java)
        assertEquals("99701", noStore.groceryNote?.zip)
        // an answer without the field (old server) still parses
        assertEquals(null, gson.fromJson("""{"query":"milk","products":[],"total":0}""", SearchResponse::class.java).groceryNote)
    }

    @Test fun wiringSaysTheNoteAndSendsZip() {
        val root = File("src/main/java/com/ainshop/app")
        val vm = File(root, "ui/AppViewModel.kt").readText()
        val lt = File(root, "live/LiveTools.kt").readText()
        assertTrue(vm.contains("groceryNote") && lt.contains("grocery_note"))
        assertTrue(vm.contains("zip = s.place?.zip"))   // saved ZIP rides the search (= web app.js / turntalk)
    }

    @Test fun buildIs144() {
        assertTrue(ApiEndpoints.TEST_BUILD >= 144)   // test 145 re-pin: exact build in Test145RulesTest
    }
}
