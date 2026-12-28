package com.ainshop.app.rules

import com.google.gson.JsonObject
import com.google.gson.JsonParser
import org.junit.Assert.assertTrue
import org.junit.Test

// Test 139: the Kotlin ports give exactly the web answers (fixtures made by running the web JS):
//   R1 echoverdict.json  — her own words heard back vs his real answer (EchoGuard.echoVerdict / answerTo)
//   R3 requestintent.json kinds "wanted" / "spoken" — kosher as part of a product name; the per-result symbol line
//   R4 namesound.json    — a misheard name matched only when close AND unique (Hearing.nameSoundMatch)
//   R7 spokenlines.json  — one spoken-lines table (SpokenLines is generated from lines/spoken-lines.json)
class Test139ParityTest {
    private fun cases(file: String): List<JsonObject> {
        val stream = javaClass.classLoader!!.getResourceAsStream("parity/$file") ?: error("missing parity/$file")
        return JsonParser.parseReader(stream.reader()).asJsonObject.getAsJsonArray("cases").map { it.asJsonObject }
    }
    private fun check(name: String, list: List<JsonObject>, fails: List<String>) {
        println("parity 139 $name: ${list.size - fails.size}/${list.size}")
        assertTrue(fails.joinToString("\n"), fails.isEmpty() && list.isNotEmpty())
    }

    @Test fun echoVerdict() {
        val list = cases("echoverdict.json")
        val fails = list.mapNotNull { c ->
            val lines = c.getAsJsonArray("lines").map { val o = it.asJsonObject; EchoGuard.SpokenLine(o.get("text").asString, o.get("at").asLong) }
            val text = c.get("text").asString
            val onHer = c.get("onHer").asBoolean; val tight = c.get("tight").asBoolean; val near = c.get("near").asBoolean
            val got = EchoGuard.echoVerdict(text, lines, c.get("now").asLong, onHer, tight, near)
            val ans = EchoGuard.answerTo(text, lines.last().text, tight)
            if (got != c.get("out").asBoolean || ans != c.get("answer").asBoolean)
                "$text | ${lines.last().text} on=$onHer t=$tight n=$near: want ${c.get("out")}/${c.get("answer")} got $got/$ans" else null
        }
        check("echoverdict", list, fails)
    }

    @Test fun nameSound() {
        val list = cases("namesound.json")
        val fails = list.mapNotNull { c ->
            val heard = c.get("heard").asString
            val got = Hearing.nameSoundMatch(heard, c.getAsJsonArray("list").map { it.asString })
            val o = c.get("out")
            val ok = if (o == null || o.isJsonNull) got == null else {
                val w = o.asJsonObject
                got != null && got.word == w.get("word").asString && Math.abs(got.d - w.get("d").asDouble) < 1e-9
            }
            if (!ok) "$heard: want $o got $got" else null
        }
        check("namesound", list, fails)
    }

    @Test fun spokenLines() {
        val list = cases("spokenlines.json")
        val fails = list.mapNotNull { c ->
            val id = c.get("id").asString
            if (c.has("text")) {
                if (SpokenLines.LINES[id] != c.get("text").asString) "$id: table differs" else null
            } else {
                val vars = c.getAsJsonObject("vars").entrySet().associate { it.key to (it.value.asString as Any?) }
                val got = SpokenLines.line(id, vars)
                if (got != c.get("out").asString) "$id $vars: want '${c.get("out").asString}' got '$got'" else null
            }
        }
        val ids = list.filter { it.has("text") }.map { it.get("id").asString }.toSet()
        val extra = SpokenLines.LINES.keys - ids
        check("spokenlines", list, fails + extra.map { "Kotlin-only line $it" })
    }

    private fun riCases(kind: String) = cases("requestintent.json").filter { it.get("kind").asString == kind }

    @Test fun symbolWanted() {
        val list = riCases("wanted")
        val fails = list.mapNotNull { c ->
            val t = c.get("text").asString
            val f = c.get("flag"); val flag = if (f == null || f.isJsonNull) null else f.asBoolean
            val got = RequestIntent.symbolWanted(t, flag) to RequestIntent.kosherIsName(t)
            val want = c.get("out").asBoolean to c.get("name").asBoolean
            if (got != want) "$t flag=$flag: want=$want got=$got" else null
        }
        check("symbolWanted", list, fails)
    }

    @Test fun symbolSpoken() {
        val list = riCases("spoken")
        val fails = list.mapNotNull { c ->
            val l = c.get("line"); val line = if (l == null || l.isJsonNull) null else l.asString
            val got = RequestIntent.symbolSpoken(line)
            if (got != c.get("out").asString) "$line: want '${c.get("out").asString}' got '$got'" else null
        }
        check("symbolSpoken", list, fails)
    }
}
