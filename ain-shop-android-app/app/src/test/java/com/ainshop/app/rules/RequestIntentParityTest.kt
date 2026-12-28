package com.ainshop.app.rules

import com.google.gson.JsonObject
import com.google.gson.JsonParser
import org.junit.Assert.assertTrue
import org.junit.Test

// Test 138 (Rule 2): the Kotlin request reading gives exactly the web answers
// (parity/requestintent.json, made by running requestintent.js): spelled and numeric
// ages, family words, men/women, and the kosher-symbol report (never a filter).
class RequestIntentParityTest {
    private fun cases(kind: String): List<JsonObject> {
        val stream = javaClass.classLoader!!.getResourceAsStream("parity/requestintent.json") ?: error("missing parity/requestintent.json")
        return JsonParser.parseReader(stream.reader()).asJsonObject.getAsJsonArray("cases").map { it.asJsonObject }.filter { it.get("kind").asString == kind }
    }
    @Test fun audience() {
        val list = cases("audience")
        val fails = list.mapNotNull { c ->
            val o = c.getAsJsonObject("out"); val a = RequestIntent.audienceOf(c.get("text").asString)
            val want = listOf(o.get("child").asBoolean, o.get("teen").asBoolean, o.get("men").asBoolean, o.get("women").asBoolean, o.get("girl").asBoolean, o.get("boy").asBoolean, if (o.get("age").isJsonNull) null else o.get("age").asInt)
            val got = listOf(a.child, a.teen, a.men, a.women, a.girl, a.boy, a.age)
            if (want != got) "${c.get("text").asString}: want=$want got=$got" else null
        }
        println("parity requestintent audience: ${list.size - fails.size}/${list.size}")
        assertTrue(fails.joinToString("\n"), fails.isEmpty() && list.isNotEmpty())
    }
    @Test fun symbol() {
        val list = cases("symbol")
        val fails = list.mapNotNull { c ->
            val t = c.get("text").asString
            val want = c.get("asked").asBoolean to c.get("stripped").asString
            val got = RequestIntent.symbolAsked(t) to RequestIntent.stripSymbolWords(t)
            if (want != got) "$t: want=$want got=$got" else null
        }
        println("parity requestintent symbol: ${list.size - fails.size}/${list.size}")
        assertTrue(fails.joinToString("\n"), fails.isEmpty() && list.isNotEmpty())
    }
}
