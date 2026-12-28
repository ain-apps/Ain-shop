package com.ainshop.app.voice

import com.ainshop.app.live.MapKeyValue
import com.ainshop.app.live.VoiceChoice
import com.ainshop.app.rules.ProfileMemory
import com.google.gson.JsonElement
import com.google.gson.JsonObject
import com.google.gson.JsonParser
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

// Test 140 round 2 (Nati, Dec 28 2026): the Android twins of the web rules, checked against parity/round2.json
// (made by running the real web voicechoice.js / voicelines.js / lineuse.js):
//   A. "British man, slower" (accent + voice + speed + language in one sentence), the recorded set it picks, Hebrew localize
//   B. on-phone fixed-line counters (catalog id + set + route + count only)
//   C. memory: temporary mode truly saves nothing, explicit-only rejects, edits, language memory
class Test140Round2Test {
    private fun cases(kind: String): List<JsonObject> {
        val stream = javaClass.classLoader!!.getResourceAsStream("parity/round2.json") ?: error("missing parity/round2.json")
        return JsonParser.parseReader(stream.reader()).asJsonObject.getAsJsonArray("cases").map { it.asJsonObject }.filter { it.get("kind").asString == kind }
    }
    private fun JsonElement?.str(): String? = if (this == null || this.isJsonNull) null else this.asString

    // ---------------- A ----------------
    @Test fun styleParityWithWeb() {
        val list = cases("style"); assertTrue(list.size >= 40)
        val fails = list.mapNotNull { c ->
            val o = c.get("out"); val want = if (o.isJsonNull) null else o.asJsonObject.let { VoiceChoice.Style(it.get("accent").str(), it.get("gender").str(), it.get("speed").str(), it.get("lang").str()) }
            val got = VoiceChoice.parseStyle(c.get("text").asString)
            if (want != got) "${c.get("text")}: want=$want got=$got" else null
        }
        assertTrue(fails.joinToString("\n"), fails.isEmpty())
    }
    @Test fun styleLineSameWordsAsWeb() {
        for (c in cases("styleLine")) {
            val vc = VoiceChoice(MapKeyValue())
            val st = VoiceChoice.parseStyle(c.get("text").asString)!!
            vc.applyVoice(st)
            // a fresh phone is at normal speed: one step slower / faster (= web voiceprefs levels from normal)
            val level = when (st.speed) { "slower" -> "slower"; "faster" -> "faster"; "normal" -> "normal"; else -> null }
            val lang = st.lang ?: "en"
            assertEquals(c.get("text").asString, c.get("out").asString, vc.styleLine(st, lang, level, inCall = false))
            assertEquals(c.get("voice").asString, vc.current().id)
            assertEquals(c.get("accent").str(), vc.accent())
        }
    }
    @Test fun choiceIsSavedOnThePhoneAndSurvives() {
        val kv = MapKeyValue()
        val vc = VoiceChoice(kv)
        vc.applyVoice(VoiceChoice.parseStyle("British man, slower")!!)
        val again = VoiceChoice(kv)   // a new screen / app start reads the same prefs
        assertEquals("cedar", again.current().id); assertEquals("en-GB", again.accent())
        again.set("woman")
        assertEquals("a man/woman change keeps his accent", "en-GB", VoiceChoice(kv).accent())
        assertTrue(kv.map[VoiceChoice.KEY]!!.contains("\"accent\":\"en-GB\""))
        assertTrue(again.liveAccentLine().contains("British English accent"))
        again.set("default")
        assertNull(VoiceChoice(kv).accent()); assertEquals("", VoiceChoice(kv).liveAccentLine())
    }
    @Test fun recordedSetParity() {
        for (c in cases("setfor")) assertEquals(c.toString(), c.get("out").str(), VoiceLines.setFor(c.get("lang").str(), c.get("accent").str(), c.get("gender").str()))
        for (c in cases("localize")) assertEquals(c.toString(), c.get("out").asString, VoiceLines.localize(c.get("text").asString, c.get("lang").asString))
    }
    @Test fun neverAWrongLanguageClip() {
        assertNull("a man's voice: the woman's recordings never play", VoiceLines.setFor("en", "en-GB", "man"))
        assertEquals("he", VoiceLines.setFor("he", "en-GB", "woman"))
        assertNull("Irish has no recorded set: phone voice, not the American set", VoiceLines.setFor("en", "en-IE", "woman"))
        for (e in VoiceLines.CATALOG) e.en?.let { assertNull("English text is never a Hebrew line", VoiceLines.lookup(it, "he")) }
        assertEquals(4, VoiceLines.SETS.size)
        assertEquals(57, VoiceLines.CATALOG.count { it.he != null }); assertEquals(46, VoiceLines.CATALOG.count { it.heNew }); assertEquals(6, VoiceLines.CATALOG.count { it.heDeferred })
        assertTrue(VoiceLines.CATALOG.filter { it.heDeferred }.all { it.he == null })
    }

    // ---------------- B ----------------
    @Test fun lineCountersParityAndPrivacy() {
        val kv = MapKeyValue(); val lu = LineUse(kv) { "2026-12-28" }
        for (c in cases("lineuse")) assertEquals(c.toString(), c.get("out").str(), lu.note(c.get("text").asString, c.get("lang").asString, c.get("accent").str(), c.get("route").asString))
        val st = cases("lineuseState").first()
        val raw = JsonParser.parseString(kv.map[LineUse.KEY]).asJsonObject
        assertEquals(st.getAsJsonObject("n"), raw.getAsJsonObject("n"))
        assertEquals(st.getAsJsonObject("other"), raw.getAsJsonObject("other"))
        assertEquals(st.get("report").asString, lu.reportLine().replace(Regex("^Since \\S+:"), "Since DATE:"))
        val stored = kv.map.values.joinToString(" ")
        for (w in listOf("Nike", "Walmart", "59", "Dana", "cámara", "Found")) assertFalse("never the words of a dynamic line: $w", stored.contains(w))
        for (c in cases("lineuseMatch")) assertEquals(c.toString(), c.get("out").str(), lu.match(c.get("text").asString))
    }
    @Test fun lineCountersOffAndReset() {
        val kv = MapKeyValue(); val lu = LineUse(kv) { "2026-12-28" }
        assertEquals("Line counts are off.", lu.command("line counts off"))
        assertNull(lu.note("Goodbye.", "en", null, "phone"))
        assertEquals("Line counts are off.", lu.reportLine())
        lu.command("line counts on"); lu.note("Goodbye.", "en", null, "phone")
        assertEquals(1, lu.report().total)
        assertEquals("Done, line counts are reset.", lu.command("reset line counts")); assertEquals(0, lu.report().total)
    }

    // ---------------- C ----------------
    @Test fun temporaryModeTrulySavesNothing() {
        val kv = MapKeyValue(); val m = ProfileMemory.Store(kv)
        m.command("remember I like Nike")
        assertTrue(m.command("don't remember this")!!.startsWith("Okay, temporary mode."))
        val before = kv.map.toMap()
        assertEquals(ProfileMemory.TEMP_LINE, m.command("remember I like Puma"))
        assertEquals(ProfileMemory.TEMP_LINE, m.command("never show me Shein again"))
        assertEquals(ProfileMemory.TEMP_LINE, m.command("when I say nikey I mean Nike"))
        assertNull(m.noteCorrection("sam edleman boots", "sam edelman boots"))
        assertFalse(m.noteHeard("red shoes")); assertNull(m.learnWord("sox", "socks")); assertFalse(m.noteBought("milk"))
        assertEquals("nothing on the phone changed", before, kv.map.toMap())
        assertTrue(m.command("what do you remember")!!.contains("Temporary mode is on"))
        assertTrue(m.rule().contains("TEMPORARY MODE"))
        assertEquals("Okay, I'll remember things again, on this phone only.", m.command("remember again"))
        assertTrue(m.command("remember I like Puma")!!.startsWith("Got it, you like Puma"))
        // the flag is never stored: a new Store (app restart) is not temporary
        m.command("temporary chat"); assertFalse(ProfileMemory.Store(kv).temporary())
    }
    @Test fun rejectsOnlyFromHisWordsAndEditsAndForget() {
        val m = ProfileMemory.Store(MapKeyValue(), object : ProfileMemory.Hooks {
            var budget: String? = null
            override fun setBudget(value: String): String? { budget = value; return value }
            override fun clearBudget(): Boolean { val h = budget != null; budget = null; return h }
            override fun extras(): ProfileMemory.Extras = ProfileMemory.Extras(budget = budget)
        })
        m.setConsent("yes")   // his explicit yes: no one-time "Memory is on" note after the lines below
        assertNull("prices / limits are never a rejected item", m.command("never show me anything over 50 dollars again"))
        assertEquals("Okay, I won't show you shein again. Say show me shein again to undo it.", m.command("never show me Shein again"))
        val r = m.rankResults(listOf("Shein dress" to "Shein", "Nike tee" to "Target"), { it.first }, { it.second })
        assertEquals(listOf("Nike tee"), r.map { it.first })
        assertTrue(m.whyLine().contains("I left out shein, because you told me never to show it again."))
        assertEquals("Okay, I can show you shein again.", m.command("show me Shein again"))
        assertEquals("Saved: your son's shoe size is 3.", m.command("remember my son's shoe size is 3"))
        assertEquals("Changed: your son's shoe size is 4.", m.command("change my son's shoe size to 4"))
        assertEquals("Saved: your budget is 50 dollars.", m.command("remember my budget is 50 dollars"))
        assertEquals("Changed. Your budget is 40 dollars.", m.command("change my budget to 40 dollars"))
        assertTrue(m.command("what do you remember")!!.contains("Your budget: 40 dollars."))
        assertEquals("Done, I forgot your budget.", m.command("forget my budget"))
        assertEquals("Got it, you usually buy milk, eggs and bread.", m.command("remember I usually buy milk, eggs and bread"))
        assertEquals("Done, I forgot bread.", m.command("forget that"))
        assertNull("not memory's: the wake word command keeps its words", m.command("change my wake word to banana"))
    }
    @Test fun languageMemoryHeardToMeant() {
        val m = ProfileMemory.Store(MapKeyValue()); m.setConsent("yes")
        m.command("I pronounce Nike as nikey")
        m.command("when I say חלב I mean milk")
        m.command("כשאני אומר במבה אני מתכוון לBamba")
        assertEquals("nike running shoes", m.fixHeard("nikey running shoes").text)
        assertEquals("milk 2 percent", m.fixHeard("חלב 2 percent").text)
        assertTrue(m.hintWords().containsAll(listOf("nike", "milk", "bamba")))
        assertEquals("pron", m.load().words.first { it.heard == "nikey" }.how)
        assertNull("'I say yes for the second one' is not a word fix", ProfileMemory.parse("I say yes for the second one"))
    }
}
