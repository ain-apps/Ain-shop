package com.ainshop.app.data

import com.ainshop.app.live.BargeIn
import com.ainshop.app.rules.SpokenLines
import com.google.gson.Gson
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File

// Test 142 (Nati Dec 28 "Okay, do it", TEST only). The six general rules (main noun, common
// meaning, normal pack, toy age proven, final top check, one score sheet) run on the SERVER
// (producttypes.js + globalrules.js, the one final pass), so Android gets the order for free.
// What Android must do itself, the same way as the web: read top_check and say its honest
// line first (from the shared spoken-lines table), and cut her off on a real ANSWER over her
// question (BargeIn.answersHer = bargein.js). Typed / simulated only — not phone proof.
class Test142RulesTest {
    private val gson = Gson()

    @Test fun topCheckParsesAndSpeaksFromTheSharedTable() {
        val j = """{"query":"milk","products":[{"title":"Coconut Milk Powder 8 Oz","price":15.19,"store":"Herbspro.com","url":"u"}],"total":1,
            "top_check":{"status":"closest","fails":["kind"],"promoted_from":null,"asked":"milk","item":"Coconut Milk Powder 8 Oz"}}"""
        val r = gson.fromJson(j, SearchResponse::class.java)
        assertEquals("closest", r.topCheck?.status)
        assertEquals(listOf("kind"), r.topCheck?.fails)
        assertEquals(SpokenLines.line("top_closest", mapOf("asked" to "milk", "item" to "Coconut Milk Powder 8 Oz")), r.topCheck?.spokenLine())
        assertEquals("I didn't find plain milk. The closest is Coconut Milk Powder 8 Oz.", r.topCheck?.spokenLine())
    }

    @Test fun serverSayWinsAndPassedTopsSayNothing() {
        assertEquals("X.", TopCheck(status = "closest", asked = "a", item = "b", say = "X.").spokenLine())
        assertNull(TopCheck(status = "ok").spokenLine())
        assertNull(TopCheck(status = "promoted", fails = emptyList(), promotedFrom = 3).spokenLine())
        assertEquals("I didn't find a normal pack of bread. The closest is Flour Case of 8.", TopCheck(status = "bulk", asked = "bread", item = "Flour Case of 8").spokenLine())
        assertEquals("I didn't find a normal-priced shirt. The closest is Balenciaga Shirt.", TopCheck(status = "luxury", asked = "shirt", item = "Balenciaga Shirt").spokenLine())
        assertNull("never a line without the item it names", TopCheck(status = "closest", asked = "milk").spokenLine())
        // an old answer without top_check still parses
        assertNull(gson.fromJson("""{"query":"tie","products":[],"total":0}""", SearchResponse::class.java).topCheck)
    }

    @Test fun speechSitesSayTheTopCheck() {
        val root = File("src/main/java/com/ainshop/app")
        val vm = File(root, "ui/AppViewModel.kt").readText()
        val lt = File(root, "live/LiveTools.kt").readText()
        assertTrue(vm.contains("response.topCheck?.spokenLine()"))
        assertTrue(lt.contains("addProperty(\"top_note\""))
        assertTrue(lt.contains("CLOSEST TOP: say top_note first"))
        assertFalse("the line text is never typed by hand outside the generated table", vm.contains("didn't find plain") || lt.contains("didn't find plain"))
    }

    @Test fun answerOverHerCutsEchoDoesNot() {
        val her = "I found two lamps. Do you want the red one or the blue one?"
        assertEquals("answer", BargeIn.onWords(true, "the red one", her, true, false).why)
        assertEquals("cut", BargeIn.onWords(true, "blue", her, true, false).action)
        assertEquals("keep", BargeIn.onWords(true, "the red one", her, true, true).action)   // started on her voice: her echo
        assertEquals("keep", BargeIn.onWords(true, "the red one or the blue one", her, true, false).action)   // both choices = her line back
        assertEquals("answer", BargeIn.onWords(true, "yes", "Do you want me to open Walmart?", true, false).why)
        assertEquals("keep", BargeIn.onWords(true, "yes", "Here are three lamps. The first one is red.", true, false).action)   // not a question
        assertEquals("new-request", BargeIn.onWords(true, "find me a desk", her, true, false).why)
    }

    @Test fun buildIs142() {
        assertTrue(ApiEndpoints.TEST_BUILD >= 142)   // test 143 re-pin: the exact number is checked in Test143RulesTest
    }
}
