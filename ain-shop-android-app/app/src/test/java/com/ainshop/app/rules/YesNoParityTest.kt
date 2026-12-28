package com.ainshop.app.rules

import com.google.gson.JsonElement
import com.google.gson.JsonObject
import com.google.gson.JsonParser
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

// Test 136 (Dec 27 2026, options 5A / 5B / 5C / 7B): the Android ports give the web answers
// (parity/yesno.json, made by running the REAL web functions in
// ain-shop-shared/tools/make-parity-fixtures.mjs):
//   vcmd.js yesNoAny (54 languages)        → YesNoAny.answer
//   intent.js bareAck + smalltalk.js kind  → EchoGuard.bareAck / smallTalkKind
//   name.js answerConfirm                  → NameGreeting.answerConfirm
//   turntalk.js singleWordAsk (30 s memory), needsRepeatBack, repeatLine, specCleanQuery,
//   specContentWords, resolveRepeatAnswer  → RepeatBack
//   ai.js echoTag                          → RepeatBack.echoTag
class YesNoParityTest {
    private fun cases(kind: String): List<JsonObject> {
        val stream = javaClass.classLoader!!.getResourceAsStream("parity/yesno.json")
            ?: error("missing parity/yesno.json — run: node ain-shop-shared/tools/make-parity-fixtures.mjs")
        return JsonParser.parseReader(stream.reader()).asJsonObject.getAsJsonArray("cases").map { it.asJsonObject }.filter { it.get("kind").asString == kind }
    }
    private fun JsonElement?.str(): String? = this?.takeIf { !it.isJsonNull }?.asString
    private fun check(kind: String, fails: List<String>, n: Int) {
        assertTrue("$kind: no cases", n > 0)
        assertTrue("$kind: ${fails.size} of $n differ from the web:\n" + fails.take(40).joinToString("\n"), fails.isEmpty())
    }

    @Test fun yesNoInAll54Languages() {
        val list = cases("yesno")
        val fails = list.mapNotNull { c ->
            val text = c.get("text").asString
            val lang = c.get("lang").asString
            val want = c.get("out").str()
            val got = YesNoAny.answer(text, lang)
            if (got != want) "[$lang] \"$text\": web=$want android=$got" else null
        }
        check("yesno", fails, list.size)
    }

    @Test fun bareYesAndSmallTalkWithEveryLanguage() {
        val list = cases("ack")
        val fails = list.mapNotNull { c ->
            val text = c.get("text").asString
            val bare = c.get("bare").asBoolean
            val kind = c.get("smalltalk").str()
            val gb = EchoGuard.bareAck(text)
            val gk = EchoGuard.smallTalkKind(text)
            if (gb != bare || gk != kind) "\"$text\": web=($bare,$kind) android=($gb,$gk)" else null
        }
        check("ack", fails, list.size)
    }

    @Test fun nameReadBackAnswer() {
        val list = cases("confirm")
        val fails = list.mapNotNull { c ->
            val text = c.get("text").asString
            val want = c.get("out").str()
            val got = NameGreeting.answerConfirm(text)
            if (got != want) "\"$text\": web=$want android=$got" else null
        }
        check("confirm", fails, list.size)
    }

    @Test fun oneWordOpenQuestionWithItsThirtySecondMemory() {
        val list = cases("single")
        val fails = ArrayList<String>()
        var n = 0
        val t0 = 1_800_000_000_000L
        for (c in list) {
            val ask = RepeatBack.OpenAsk()
            for (s in c.getAsJsonArray("steps").map { it.asJsonObject }) {
                n++
                val text = s.get("text").asString
                val want = s.get("out").asBoolean
                val got = ask.ask(text, t0 + s.get("at").asLong)
                if (got != want) fails.add("\"$text\" at ${s.get("at").asLong}: web=$want android=$got")
            }
        }
        check("single", fails, n)
    }

    @Test fun readBackRules() {
        val list = cases("repeat")
        val fails = list.mapNotNull { c ->
            val text = c.get("text").asString
            val want = listOf(c.get("needs").asBoolean.toString(), c.get("line").asString, c.get("clean").asString, c.getAsJsonArray("content").joinToString(",") { it.asString })
            val got = listOf(RepeatBack.needsRepeatBack(text).toString(), RepeatBack.repeatLine(text), RepeatBack.specCleanQuery(text), RepeatBack.specContentWords(text).joinToString(","))
            if (got != want) "\"$text\": web=$want android=$got" else null
        }
        check("repeat", fails, list.size)
    }

    // test 137 (= web turntalk needsRepeatBackLive): the live call's "garbled" test — repeated words, two-word phrases, nouns
    @Test fun liveGarbledRule() {
        val list = cases("repeatlive")
        val fails = list.mapNotNull { c ->
            val text = c.get("text").asString; val want = c.get("needs").asBoolean; val got = RepeatBack.needsRepeatBackLive(text)
            if (got != want) "\"$text\": web=$want android=$got" else null
        }
        check("repeatlive", fails, list.size)
    }

    @Test fun readBackAnswer() {
        val list = cases("resolve")
        val fails = list.mapNotNull { c ->
            val text = c.get("text").asString
            val pending = c.get("pending").asString
            val o = c.get("out")
            val want = if (o == null || o.isJsonNull) null else RepeatBack.Answer(search = o.asJsonObject.get("search").str(), again = o.asJsonObject.get("again")?.asBoolean ?: false)
            val got = RepeatBack.resolveRepeatAnswer(text, pending)
            if (got != want) "\"$text\" / \"$pending\": web=$want android=$got" else null
        }
        check("resolve", fails, list.size)
    }

    @Test fun herEchoTagIsNotAYesNoQuestion() {
        val list = cases("echotag")
        val fails = list.mapNotNull { c ->
            val text = c.get("text").asString
            val want = c.get("out").asBoolean
            val got = RepeatBack.echoTag(text)
            if (got != want) "\"$text\": web=$want android=$got" else null
        }
        check("echotag", fails, list.size)
    }

    // the web's own Hebrew line (turntalk.js openAskLine) — see the test-136 report: the web currently
    // falls back to English there (BAIN_I18N.lang is a getter, not a function); Android uses the intended line
    @Test fun openAskLines() {
        assertEquals("Sorry — what are you looking for?", RepeatBack.openAskLine("en"))
        assertEquals("סליחה — מה אתם מחפשים?", RepeatBack.openAskLine("he"))
    }

    // 7B turn-by-turn (= turntalk.js nameConfirmAnswer)
    @Test fun nameReadBackStepTurnByTurn() {
        val at = 1_000_000L
        assertEquals(NameGreeting.ConfirmStep("save", "Charlie"), NameGreeting.confirmStep("yes", "Charlie", at, at + 2_000))
        assertEquals(NameGreeting.ConfirmStep("save", "Charlie"), NameGreeting.confirmStep("ja", "Charlie", at, at + 2_000))
        assertEquals(NameGreeting.ConfirmStep("save", "Charlie"), NameGreeting.confirmStep("はい", "Charlie", at, at + 2_000))
        assertEquals(NameGreeting.ConfirmStep("again"), NameGreeting.confirmStep("no", "Charlie", at, at + 2_000))
        assertEquals(NameGreeting.ConfirmStep("reask", "Dana"), NameGreeting.confirmStep("Dana", "Charlie", at, at + 2_000))
        assertEquals(NameGreeting.ConfirmStep("reask", "Dana"), NameGreeting.confirmStep("my name is Dana", "Charlie", at, at + 2_000))
        assertEquals(NameGreeting.ConfirmStep("drop"), NameGreeting.confirmStep("red running shoes", "Charlie", at, at + 2_000))
        assertEquals("after 60 s the read-back is gone", NameGreeting.ConfirmStep("drop"), NameGreeting.confirmStep("yes", "Charlie", at, at + 61_000))
        assertEquals("her own long read-back heard back is echo", NameGreeting.ConfirmStep("echo"), NameGreeting.confirmStep("did I get that right Charlie say yes to save it", "Charlie", at, at + 2_000, echo = true))
        assertEquals("a short yes beats the echo check", NameGreeting.ConfirmStep("save", "Charlie"), NameGreeting.confirmStep("yes", "Charlie", at, at + 2_000, echo = true))
    }
}
