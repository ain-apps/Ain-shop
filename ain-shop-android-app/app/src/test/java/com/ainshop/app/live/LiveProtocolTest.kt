package com.ainshop.app.live

import com.google.gson.JsonParser
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File

// The Better live voice's wire format: the session request (the same
// /api/ai/session the iPhone uses — the phone's WebRTC offer, NO key), the
// server's answer, the Realtime events, and the generated config.
class LiveProtocolTest {
    private val test = "https://test-ain-shop.natimedwed.workers.dev"

    @Test fun sessionRequestIsTheIphoneRequestWithNoKey() {
        val r = LiveSession.request(test, "/api/ai/session", "en", "marin", "app-123 <x>", "v=0\r\noffer")
        assertEquals("$test/api/ai/session?lang=en&voice=marin", r.url)
        assertEquals("POST", r.method)
        assertEquals("application/sdp", r.contentType)
        assertEquals("v=0\r\noffer", r.body)
        assertEquals("app-123x", r.headers["x-bain-app"])
        val all = (r.headers.keys + r.headers.values + r.url + r.body).joinToString(" ")
        assertFalse("no Authorization header", r.headers.keys.any { it.equals("Authorization", true) })
        assertFalse("no key-looking string", Regex("sk-[A-Za-z0-9_-]{10,}|Bearer ").containsMatchIn(all))
        assertEquals("marin when no voice is saved", "$test/api/ai/session?lang=he&voice=marin", LiveSession.request(test, "/api/ai/session", "he", "", "a", "v=0").url)
    }

    @Test fun serverAnswerIsReadLikeTheWeb() {
        val ok = LiveSession.parse(201, "rtc_abc", "600", "v=0\r\nanswer")
        assertTrue(ok is LiveSession.Result.Ok)
        ok as LiveSession.Result.Ok
        assertEquals("rtc_abc", ok.callId); assertEquals(600, ok.maxSeconds)
        assertEquals(600, (LiveSession.parse(201, null, null, "v=0") as LiveSession.Result.Ok).maxSeconds)
        fun key(status: Int, body: String) = (LiveSession.parse(status, null, null, body) as LiveSession.Result.Fail).key
        assertEquals("limit", key(429, "{\"error\":\"rate_limited\",\"scope\":\"device\"}"))
        assertEquals("busy", key(429, "{\"error\":\"busy\"}"))
        assertEquals("noCredit", key(402, "{\"error\":\"no_credit\"}"))
        assertEquals("unavailable", key(503, "{\"error\":\"not_configured\"}"))
        assertEquals("unavailable", key(403, "{\"error\":\"forbidden\"}"))
        assertEquals("unavailable", key(502, "<html>bad gateway</html>"))
        assertEquals("unavailable", key(201, "{\"not\":\"sdp\"}"))
        assertEquals("session:429:rate_limited:device", (LiveSession.parse(429, null, null, "{\"error\":\"rate_limited\",\"scope\":\"device\"}") as LiveSession.Result.Fail).detail)
    }

    @Test fun realtimeEventsAreParsed() {
        fun p(s: String) = RealtimeEvent.parse(s)
        assertEquals(RealtimeEvent.TranscriptDone("i1", "find shoes"), p("{\"type\":\"conversation.item.input_audio_transcription.completed\",\"item_id\":\"i1\",\"transcript\":\"find shoes\"}"))
        assertEquals(RealtimeEvent.SpeechStarted("i2"), p("{\"type\":\"input_audio_buffer.speech_started\",\"item_id\":\"i2\",\"audio_start_ms\":10}"))
        assertEquals(RealtimeEvent.SpeechStopped("i2"), p("{\"type\":\"input_audio_buffer.speech_stopped\",\"item_id\":\"i2\"}"))
        assertEquals(RealtimeEvent.Committed("i2"), p("{\"type\":\"input_audio_buffer.committed\",\"item_id\":\"i2\"}"))
        assertEquals(RealtimeEvent.TranscriptFailed("i3"), p("{\"type\":\"conversation.item.input_audio_transcription.failed\",\"item_id\":\"i3\"}"))
        assertEquals(RealtimeEvent.AudioStarted, p("{\"type\":\"output_audio_buffer.started\"}"))
        assertEquals(RealtimeEvent.AudioStopped(false), p("{\"type\":\"output_audio_buffer.stopped\"}"))
        assertEquals(RealtimeEvent.AudioStopped(true), p("{\"type\":\"output_audio_buffer.cleared\"}"))
        assertEquals(RealtimeEvent.SaidDone("Hi there."), p("{\"type\":\"response.output_audio_transcript.done\",\"transcript\":\"Hi there.\"}"))
        assertEquals(RealtimeEvent.Error("session_expired", "x", ""), p("{\"type\":\"error\",\"error\":{\"code\":\"session_expired\",\"message\":\"x\"}}"))
        val done = p("{\"type\":\"response.done\",\"response\":{\"id\":\"r1\",\"status\":\"completed\",\"output\":[{\"type\":\"message\"},{\"type\":\"function_call\",\"name\":\"search_products\",\"call_id\":\"c1\",\"arguments\":\"{\\\"query\\\":\\\"running shoes\\\",\\\"max_price\\\":50}\"}]}}")
        assertTrue(done is RealtimeEvent.ResponseDone)
        done as RealtimeEvent.ResponseDone
        assertEquals(1, done.calls.size)
        assertEquals("search_products", done.calls[0].name)
        assertEquals("running shoes", done.calls[0].args().get("query").asString)
        assertEquals(50.0, done.calls[0].args().get("max_price").asDouble, 0.0)
        val failed = p("{\"type\":\"response.done\",\"response\":{\"status\":\"failed\",\"status_details\":{\"error\":{\"code\":\"insufficient_quota\"}}}}") as RealtimeEvent.ResponseDone
        assertEquals("insufficient_quota", failed.errorCode)
        assertEquals(null, p("not json"))
        assertTrue(p("{\"type\":\"session.created\"}") is RealtimeEvent.Other)
        assertEquals("{}", FunctionCall("x", "c", "garbage").args().toString())
    }

    @Test fun clientMessagesHaveTheWebShapes() {
        val cfg = config()
        val full = JsonParser.parseString(LiveMessages.sessionFull(cfg.instructions(), cfg.tools)).asJsonObject
        assertEquals("session.update", full.get("type").asString)
        assertEquals("realtime", full.getAsJsonObject("session").get("type").asString)
        assertEquals(cfg.tools.size(), full.getAsJsonObject("session").getAsJsonArray("tools").size())
        val td = JsonParser.parseString(LiveMessages.sessionAudioInput("turn_detection", cfg.turnDetection())).asJsonObject
        val det = td.getAsJsonObject("session").getAsJsonObject("audio").getAsJsonObject("input").getAsJsonObject("turn_detection")
        assertEquals("semantic_vad", det.get("type").asString)
        assertEquals("low", det.get("eagerness").asString)   // whole sentence (build 122)
        assertFalse("the phone screens every sentence first", det.get("create_response").asBoolean)
        assertFalse("test 137: the voice detector never cuts her by itself (his words or the gate do — LiveCall/BargeIn)", det.get("interrupt_response").asBoolean)
        val out = JsonParser.parseString(LiveMessages.functionOutput("c1", com.google.gson.JsonObject().apply { addProperty("ok", true) })).asJsonObject
        assertEquals("function_call_output", out.getAsJsonObject("item").get("type").asString)
        assertEquals("{\"ok\":true}", out.getAsJsonObject("item").get("output").asString)
        val n = JsonParser.parseString(LiveMessages.nudge("Still \"checking\"")).asJsonObject.getAsJsonObject("response")
        assertEquals("none", n.get("conversation").asString); assertEquals("none", n.get("tool_choice").asString)
        assertTrue(LiveMessages.sayOnly("He said \"hi\"").contains("He said 'hi'"))
    }

    // ---- the generated config (from the web live call) ----
    private fun config(): LiveConfig = LiveConfig.parse(File("src/main/assets/live/realtime-config.json").readText())

    @Test fun generatedConfigIsTheIphoneCall() {
        val raw = File("src/main/assets/live/realtime-config.json").readText()
        val cfg = config()
        assertEquals("gpt-realtime-2.1-mini", cfg.serverModel)
        assertEquals("marin", cfg.defaultVoice)
        assertEquals("/api/ai/session", cfg.sessionPath)
        assertEquals(listOf("search_products", "more_results", "product_details", "open_product", "checkout_prepare", "checkout_go", "ask_which_kind", "answer_pending", "app_tour", "ignore_sound", "end_conversation"), cfg.toolNames)
        val ins = cfg.instructions()
        assertTrue(ins.startsWith("You are AIN Shop"))
        assertTrue("which-kind questions go through ask_which_kind", ins.contains("ask_which_kind"))
        assertTrue("the bare-yes rule is in", ins.contains("BARE YES (never a search)"))
        assertTrue("facts only from tools", ins.contains("FACTS ONLY FROM TOOLS"))
        assertTrue("the Android section is added", ins.contains("ANDROID TEST BUILD") && ins.contains("Is this right?"))
        assertTrue(cfg.greeting(true).contains("what their name is"))
        assertFalse(cfg.greeting(false).contains("what their name is"))
        assertTrue(cfg.greeting(false, "Hebrew").contains("Greet the person in Hebrew"))
        assertTrue(cfg.instructions("Hebrew").contains("the app screen is set to Hebrew"))
        assertEquals("gpt-4o-mini-transcribe", cfg.transcription("en").get("model").asString)
        assertEquals("he", cfg.transcription("he").get("language").asString)
        assertEquals(null, cfg.transcription("xx").get("language"))
        assertFalse("no key in the config", Regex("sk-[A-Za-z0-9_-]{10,}|Bearer |openai_key|Authorization").containsMatchIn(raw))
    }

    @Test fun noKeysOrTokensAnywhereInTheAndroidApp() {
        val bad = Regex("sk-[A-Za-z0-9_-]{16,}|api\\.openai\\.com|header\\(\"Authorization\"|Bearer [A-Za-z0-9]")
        val hits = File("src/main").walkTopDown().filter { it.isFile && (it.extension in setOf("kt", "json", "xml", "kts", "properties")) }
            .flatMap { f -> f.readLines().mapIndexedNotNull { i, l -> if (bad.containsMatchIn(l)) "${f.path}:${i + 1}: ${l.trim()}" else null } }.toList()
        assertTrue("keys / direct OpenAI calls found:\n" + hits.joinToString("\n"), hits.isEmpty())
        assertNotNull(File("src/main/assets/live/realtime-config.json").takeIf { it.exists() })
    }
}
