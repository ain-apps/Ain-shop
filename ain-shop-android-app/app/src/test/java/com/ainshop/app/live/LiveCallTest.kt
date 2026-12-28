package com.ainshop.app.live

import com.google.gson.JsonParser
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.delay
import kotlinx.coroutines.runBlocking
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File

// The Better live call end to end with a fake WebRTC pipe and a fake server:
// how it connects (no key), greets, screens sentences, runs tools, gates the
// buy, and falls back to the cheaper voice on any failure.
class LiveCallTest {
    private val scope = CoroutineScope(Dispatchers.Unconfined + SupervisorJob())
    @After fun done() = scope.cancel()
    private val cfg = LiveConfig.parse(File("src/main/assets/live/realtime-config.json").readText())
    private var now = 1_800_000_000_000L

    class FakeTransport : LiveTransport {
        override var listener: TransportListener? = null
        val raw = ArrayList<String>()
        /** what was sent, with Gson's \u0027-style escapes turned back into the letters */
        val sent: List<String> get() = raw.map { it.replace("\\u0027", "'").replace("\\u003d", "=").replace("\\u0026", "&").replace("\\u003c", "<").replace("\\u003e", ">") }
        var answered: String? = null
        var offerError: Exception? = null
        var closed = false
        override suspend fun offer(): String { offerError?.let { throw it }; return "v=0\r\no=offer" }
        override suspend fun answer(sdp: String) { answered = sdp }
        override fun send(json: String): Boolean { raw.add(json); return true }
        override fun close() { closed = true }
        var gateResult: com.ainshop.app.rules.NoiseGate.Result? = null   // Dec 24: the noise gate's verdict (null = no gate)
        override fun gate(t0: Long, t1: Long) = gateResult
        // test 134: the microphone as the phone sees it (null = not measured), and the one restart
        var micProbe: MicProbe? = null
        var restarts = 0
        var restartOk = true
        var afterRestart: MicProbe? = null
        override fun mic() = micProbe
        override fun restartMic(): Boolean { restarts++; if (restartOk && afterRestart != null) micProbe = afterRestart; return restartOk }
    }

    inner class Host : FakeToolHost(), LiveCallHost {
        override val voiceMode = VoiceMode(MapKeyValue()) { now }
        override val baseUrl = "https://test-ain-shop.natimedwed.workers.dev"
        var name: String? = null
        var asks = 0
        var recheck = false   // test 138
        var rechecks = 0
        override fun nameNeedsRecheck() = recheck
        override fun noteNameRecheck() { recheck = false; rechecks++ }
        val spoken = ArrayList<String>()
        var stopped = 0
        val cues = ArrayList<Cue>()
        val opened = ArrayList<Int>()
        val ended = ArrayList<Pair<String, String?>>()
        val posts = ArrayList<LiveSession.Request>()
        val json = ArrayList<String>()
        var reply = HttpReply(201, "rtc_1", "600", "v=0\r\nanswer")
        var isOnline = true
        var localTalking = false
        override fun appLang() = "en"
        override fun langName() = "English"
        override fun userName() = name
        override fun shouldAskName() = com.ainshop.app.rules.NameGreeting.shouldAsk(name, false, asks)
        override fun noteNameAsk() { asks++ }
        override fun saveName(name: String) { this.name = name }
        override fun skipName() {}
        override fun clearName() { name = null }
        override fun speakLocal(text: String) { spoken.add(text); localTalking = true }
        override fun stopLocal(): Boolean { val w = localTalking; if (w) stopped++; localTalking = false; return w }
        override fun localSpeaking() = localTalking
        override fun cue(c: Cue) { cues.add(c) }
        var headset = false
        var interrupts = 0
        override fun headsetRoute() = headset
        override fun interrupted() { interrupts++ }
        val cards = ArrayList<String>()   // test 134: every card word, in order
        val heardLines = ArrayList<String>()
        override fun onCard(state: String) { cards.add(state) }
        override fun onHeard(text: String) { heardLines.add(text) }
        override fun onSaid(text: String) {}
        override fun openStore(index: Int) { opened.add(index) }
        override fun onEnded(why: String, line: String?) { ended.add(why to line) }
        override fun online() = isOnline
        override suspend fun postSession(req: LiveSession.Request): HttpReply { posts.add(req); return reply }
        override fun postJson(path: String, body: String) { json.add("$path $body") }
    }

    private val transports = ArrayList<FakeTransport>()
    private fun call(h: Host) = LiveCall(cfg, h, { FakeTransport().also { transports.add(it) } }, scope) { now }
    private fun ev(json: String) = RealtimeEvent.parse(json)!!
    private fun open(h: Host): LiveCall { val c = call(h); c.start(); transports.last().listener!!.onOpen(); return c }
    private fun types(t: FakeTransport) = t.sent.map { JsonParser.parseString(it).asJsonObject.get("type").asString }
    private fun said(c: LiveCall, text: String, item: String = "i" + (++seq)) {
        c.onEvent(ev("{\"type\":\"input_audio_buffer.speech_started\",\"item_id\":\"$item\"}"))
        now += 1500
        c.onEvent(ev("{\"type\":\"input_audio_buffer.speech_stopped\",\"item_id\":\"$item\"}"))
        c.onEvent(RealtimeEvent.TranscriptDone(item, text))
    }
    private var seq = 0
    /** Dec 24: like said(), with the voice detector's commit (that is when the noise gate judges the stretch). */
    private fun saidGated(c: LiveCall, text: String, item: String = "g" + (++seq)) {
        c.onEvent(ev("{\"type\":\"input_audio_buffer.speech_started\",\"item_id\":\"$item\"}"))
        now += 1500
        c.onEvent(ev("{\"type\":\"input_audio_buffer.speech_stopped\",\"item_id\":\"$item\"}"))
        c.onEvent(ev("{\"type\":\"input_audio_buffer.committed\",\"item_id\":\"$item\"}"))
        c.onEvent(RealtimeEvent.TranscriptDone(item, text))
    }
    /** test 136 (5B, INTENTIONAL change): his words reach her — as his latest words, or as the phone's own read-back
     *  "… — right?" (= web ai.js repeatTurn: a short sentence with no known shopping noun, e.g. "flip flops", is read
     *  back first, exactly as on the website / iPhone). Either way they are never dropped or lost. */
    private fun reachedHer(m: String, words: String) = (m.contains("latest words") || m.contains("— right?")) && m.contains(words, ignoreCase = true)
    private fun gate(v: String) = com.ainshop.app.rules.NoiseGate.Result(v, if (v == "voice") 600 else 60, if (v == "voice") 400 else 40, if (v == "far") 10.0 else 30.0, 50)

    // ---- Dec 24 noise clean: the noise gate on Android (= web gateDrop / noWords / BG_NOTE) ----
    @Test fun aCoughWithAWordOrTwoIsDroppedNothingHappens() {
        val h = Host(); h.name = "Dana"
        val c = open(h); now += 8000
        val t = transports.last(); t.gateResult = gate("noise")
        val n = t.sent.size
        saidGated(c, "uh", "c1")
        assertTrue(t.sent.drop(n).any { it.contains("conversation.item.delete") && it.contains("c1") })
        assertFalse(t.sent.drop(n).any { it.contains("latest words") || it.contains("response.create") })
        assertNull("the dropped stretch is forgotten", c.gateOf("c1"))
    }
    @Test fun aTvLikeStretchReachesHerWithTheMaybeATvCaution() {
        val h = Host(); h.name = "Dana"
        val c = open(h); now += 8000; h.localTalking = false   // her greeting is over: a quiet room
        val t = transports.last(); t.gateResult = gate("far")
        val n = t.sent.size
        saidGated(c, "breaking news tonight in the city", "tv1")
        val lw = t.sent.drop(n).single { it.contains("latest words") }
        assertTrue(lw.contains("CAUTION: this sound was quiet compared with the background"))
        assertTrue(lw.contains("ignore_sound"))
    }
    @Test fun aClearNearVoiceGetsNoCautionAndFlipFlopsIsSearched() {
        val h = Host(); h.name = "Dana"
        val c = open(h); now += 8000
        val t = transports.last(); t.gateResult = gate("voice")
        val n = t.sent.size
        saidGated(c, "flip flops", "v1")
        val lw = t.sent.drop(n).single { reachedHer(it, "flip flops") }   // test 136: reachedHer (was: latest words only)
        assertFalse(lw.contains("CAUTION"))
    }
    @Test fun hisNewWordsOnNoiseAreNeverDroppedOnlyCautioned() {
        val h = Host(); h.name = "Dana"
        val c = open(h); now += 8000
        val t = transports.last(); t.gateResult = gate("noise")
        val n = t.sent.size
        saidGated(c, "flip flops", "f2")
        assertTrue("2 new words are never dropped by the gate", t.sent.drop(n).any { reachedHer(it, "flip flops") })
    }
    @Test fun hisNewWordsBegunOverHerVoiceAreTrustedNoCaution() {
        val h = Host(); h.name = "Dana"
        // test 136 (option 1D, INTENTIONAL update): in a call the LIVE voice greets (no phone voice any more), so "her
        // greeting" is now her live greeting. He begins right as it ends (inside the 2.5 s busy window, = web sp.busy),
        // so the noise gate still judges the stretch — and his "far" reading came from her own loud voice: his new
        // words are trusted, no caution (same protection as test 133; begun in a quiet room the caution stays,
        // see aTvLikeStretchReachesHerWithTheMaybeATvCaution)
        val c = open(h); now += 500
        c.onEvent(ev("{\"type\":\"response.created\",\"response\":{\"id\":\"rg\"}}"))
        c.onEvent(ev("{\"type\":\"output_audio_buffer.started\"}"))
        now += 3000
        herStops(c)
        now += 800
        val t = transports.last(); t.gateResult = gate("far")
        val n = t.sent.size
        saidGated(c, "flip flops size ten", "b1")
        assertEquals("the gate did judge it far (the trust rule is what keeps the caution off)", "far", c.gateOf("b1")?.verdict)
        val lw = t.sent.drop(n).single { it.contains("latest words") }
        assertFalse(lw.contains("CAUTION"))
    }
    @Test fun aHeadsetAsksForNearFieldNoiseReductionTheLoudspeakerLeavesFarField() {
        val h = Host(); h.headset = true
        open(h)
        assertTrue(transports.last().sent.any { it.contains("\"noise_reduction\":{\"type\":\"near_field\"}") })
        val h2 = Host()
        open(h2)
        assertFalse("loudspeaker: nothing sent, the server's far_field stays", transports.last().sent.any { it.contains("noise_reduction") })
    }
    @Test fun noGateBehavesExactlyAsBefore() {
        val h = Host(); h.name = "Dana"
        val c = open(h); now += 8000
        val t = transports.last()
        val n = t.sent.size
        saidGated(c, "uh", "u1")
        assertNull(c.gateOf("u1"))
        assertFalse(t.sent.drop(n).any { it.contains("CAUTION") })
    }
    @Test fun noWordsAndNoClearVoiceIsDroppedNotAskedAgain() {
        val h = Host(); h.name = "Dana"
        val c = open(h); now += 8000
        val t = transports.last(); t.gateResult = gate("far")
        val n = t.sent.size
        c.onEvent(ev("{\"type\":\"input_audio_buffer.speech_started\",\"item_id\":\"w1\"}"))
        now += 1500
        c.onEvent(ev("{\"type\":\"input_audio_buffer.speech_stopped\",\"item_id\":\"w1\"}"))
        c.onEvent(ev("{\"type\":\"input_audio_buffer.committed\",\"item_id\":\"w1\"}"))
        c.onEvent(RealtimeEvent.TranscriptFailed("w1"))
        assertTrue(t.sent.drop(n).any { it.contains("conversation.item.delete") && it.contains("w1") })
        assertFalse(t.sent.drop(n).any { it.contains("say it again") })
    }

    @Test fun connectsThroughTheServerWithNoKeyAndSetsUpTheIphoneSession() {
        val h = Host()
        val c = open(h)
        assertEquals(LiveCall.State.ON, c.state)
        val req = h.posts.single()
        assertEquals("https://test-ain-shop.natimedwed.workers.dev/api/ai/session?lang=en&voice=marin", req.url)
        assertEquals("v=0\r\no=offer", req.body)
        assertFalse(req.headers.keys.any { it.equals("Authorization", true) })
        val t = transports.single()
        assertEquals("v=0\r\nanswer", t.answered)
        val first = JsonParser.parseString(t.sent[0]).asJsonObject.getAsJsonObject("session")
        assertTrue(first.get("instructions").asString.startsWith("You are AIN Shop"))
        assertEquals(cfg.tools.size(), first.getAsJsonArray("tools").size())
        assertTrue(t.sent[1].contains("gpt-4o-mini-transcribe"))
        assertTrue(t.sent[2].contains("\"create_response\":false"))
        assertEquals(Cue.LISTEN_START, h.cues.first())
        // no name yet: she greets and asks the name once
        val greet = JsonParser.parseString(t.sent[3]).asJsonObject
        assertEquals("response.create", greet.get("type").asString)
        assertTrue(greet.getAsJsonObject("response").get("instructions").asString.contains("what their name is"))
        assertEquals(1, h.asks)
        c.stop("user")
        assertEquals(Cue.LISTEN_STOP, h.cues.last())
        assertTrue(t.closed)
        assertTrue(h.json.any { it.startsWith("/api/ai/end") && it.contains("rtc_1") })
    }

    // test 136 (Dec 27 option 1D/4B, INTENTIONAL change): in a live call the LIVE voice greets, without the
    // name; the phone's own voice never plays over the call's microphone (it was "the phone greets by name").
    @Test fun aKnownNameIsGreetedByTheLiveVoiceWithoutTheName() {
        val h = Host(); h.name = "Dana"
        val c = open(h)
        assertTrue("no phone voice in the call", h.spoken.isEmpty())
        val t = transports.last()
        val greet = t.sent.map { JsonParser.parseString(it).asJsonObject }.firstOrNull { it.get("type").asString == "response.create" && (it.getAsJsonObject("response")?.get("instructions")?.asString ?: "").contains("Greet the person") }
        assertTrue("the live voice greets", greet != null)
        // test 138 (Rule 5, Nati decision 1, INTENTIONAL change): the FIRST NAME goes to the live voice for the greeting
        // (screen = spoken = saved); still never the phone's own voice over the call's mic.
        assertTrue(greet!!.getAsJsonObject("response").get("instructions").asString.contains("Hello, Dana. What are you looking for today?"))
        now += 2000
        c.onEvent(ev("{\"type\":\"input_audio_buffer.speech_started\",\"item_id\":\"x1\"}"))
        assertEquals("nothing of the phone's to stop", 0, h.stopped)
    }

    // test 136 (option 7B, INTENTIONAL change): the heard name is read back (screen + a nameless question) and saved only after his yes
    @Test fun theNameAnswerIsReadBackThenSavedOnHisYesAndRemovedFromTheModel() {
        val h = Host()
        val c = open(h)
        said(c, "my name is Dana", "n1")
        assertEquals("not saved before his yes", null, h.name)
        assertTrue("the screen / TalkBack shows the name", h.heardLines.any { it.contains("Save the name Dana?") })
        val t = transports.last()
        assertTrue(t.sent.any { it.contains("put the name I heard on the screen") })
        said(c, "yes", "n2")
        assertEquals("Dana", h.name)
        assertTrue(t.sent.any { it.contains("conversation.item.delete") && it.contains("n1") })
        assertTrue(t.sent.any { it.contains("conversation.item.delete") && it.contains("n2") })
        assertFalse("the name is never written to the model", t.sent.any { it.contains("Dana") })
    }

    @Test fun aNoToTheNameReadBackSavesNothingAndAsksAgain() {
        val h = Host()
        val c = open(h)
        said(c, "my name is Dana", "n1")
        said(c, "no", "n2")
        assertEquals(null, h.name)
        assertTrue(transports.last().sent.any { it.contains("what name to use") })
    }

    // test 136 (option 7A): "it's black" is not a name when no name question is open
    @Test fun everydayLeadInsAreNotANameOutsideTheNameQuestion() {
        assertEquals("none", com.ainshop.app.rules.NameGreeting.classify("it's black", expecting = false).kind)
        assertEquals("set", com.ainshop.app.rules.NameGreeting.classify("I'm Charlie", expecting = true).kind)
        assertEquals("set", com.ainshop.app.rules.NameGreeting.classify("call me Dana", expecting = false).kind)
    }

    @Test fun echoesNoiseAndABareYeahNeverReachTheModelAsARequest() {
        // a known name (while "What's your name?" is open, web name.js takes a one-word answer as the name)
        val h = Host(); h.name = "Dana"
        val c = open(h)
        val t = transports.last()
        c.onEvent(ev("{\"type\":\"output_audio_buffer.started\"}"))
        c.onEvent(RealtimeEvent.SaidDone("I found 7 results for running shoes. Number one, Nike Revolution."))
        c.onEvent(ev("{\"type\":\"input_audio_buffer.speech_started\",\"item_id\":\"e1\"}"))
        c.onEvent(RealtimeEvent.TranscriptDone("e1", "seven results for running shoes"))
        assertEquals(TurnDecision.Drop("self-echo"), c.lastDecision)
        assertTrue(t.sent.last().contains("conversation.item.delete"))
        c.onEvent(ev("{\"type\":\"output_audio_buffer.stopped\"}"))
        now += 5000
        val before = t.sent.size
        said(c, "thank you for watching")
        assertTrue("${c.lastDecision}", c.lastDecision is TurnDecision.Drop)
        assertFalse(t.sent.drop(before).any { it.contains("latest words") })
        said(c, "yeah")
        assertTrue("${c.lastDecision}", c.lastDecision is TurnDecision.SmallTalk)
        assertFalse("a bare yeah is never sent as a request", t.sent.any { it.contains("latest words") })
        assertTrue(h.searches.isEmpty())
    }

    @Test fun aRealRequestGoesToHerAndHerSearchRunsOnTheServer() = runBlocking {
        val h = Host()
        val c = open(h)
        val t = transports.last()
        said(c, "find me running shoes under fifty dollars")
        assertTrue(t.sent.any { it.contains("latest words") && it.contains("running shoes") })
        assertEquals("response.create", types(t).last())
        c.onEvent(ev("{\"type\":\"response.done\",\"response\":{\"status\":\"completed\",\"output\":[{\"type\":\"function_call\",\"name\":\"search_products\",\"call_id\":\"c1\",\"arguments\":\"{\\\"query\\\":\\\"running shoes\\\",\\\"max_price\\\":50}\"}]}}"))
        assertEquals("running shoes", h.searches.single().first)
        assertTrue(t.sent.any { it.contains("function_call_output") && it.contains("c1") && it.contains("speak_first_3") })
        assertTrue(h.cues.contains(Cue.RESULTS_READY))
        assertEquals("response.create", types(t).last())
    }

    @Test fun herSearchWithoutAnyRealRequestIsRefused() {
        val h = Host()
        val c = open(h)
        c.onEvent(ev("{\"type\":\"response.done\",\"response\":{\"status\":\"completed\",\"output\":[{\"type\":\"function_call\",\"name\":\"search_products\",\"call_id\":\"c9\",\"arguments\":\"{\\\"query\\\":\\\"headphones\\\"}\"}]}}"))
        assertTrue("never search on silence / her own voice", h.searches.isEmpty())
        assertTrue(transports.last().sent.any { it.contains("c9") && it.contains("not searched") })
    }

    @Test fun buyReadsBackAndOnlyAClearYesOpensChromeAfterTheCall() = runBlocking {
        val h = Host()
        h.res = FakeToolHost.products("kettle", 5); h.total = 5
        val c = open(h)
        val t = transports.last()
        said(c, "yes")
        assertTrue("yes with nothing to buy opens nothing", h.opened.isEmpty())
        now += 7000
        said(c, "buy number 2")
        assertEquals(2, h.pendingBuy!!.n)
        assertTrue("${c.lastDecision} ${t.sent.takeLast(3)}", t.sent.any { it.contains("Before I open the store: number 2") && it.contains("Is this right?") })
        assertTrue(h.opened.isEmpty())
        said(c, "yes")
        assertTrue(t.sent.any { it.contains("Opening Target now") })
        assertTrue("not before she has said it", h.opened.isEmpty())
        c.onEvent(ev("{\"type\":\"output_audio_buffer.started\"}"))
        c.onEvent(ev("{\"type\":\"output_audio_buffer.stopped\"}"))
        delay(1800)
        assertEquals(listOf(1), h.opened)
        assertEquals(LiveCall.State.OFF, c.state)
    }

    @Test fun aNoToTheReadBackGoesBackToTheResults() {
        val h = Host()
        h.res = FakeToolHost.products("kettle", 5); h.total = 5
        val c = open(h)
        said(c, "buy number 1")
        said(c, "no")
        assertTrue(transports.last().sent.any { it.contains("I won't open it") })
        assertTrue(h.opened.isEmpty())
        assertEquals(null, h.pendingBuy)
    }

    @Test fun whatAreTheOptionsInTheLiveCallKeepsTheItem() {
        val h = Host()
        h.pendingClarify = com.ainshop.app.rules.PendingClarify("men's tie", listOf("neckties", "bow ties", "skinny ties"), question = "What kind of men's tie — neckties, bow ties, or skinny ties?", at = now)
        val c = open(h)
        said(c, "what are the options?")
        assertTrue(transports.last().sent.any { it.contains("The options are neckties, bow ties, or skinny ties") })
        assertTrue(h.searches.isEmpty())
        assertEquals("men's tie", h.pendingClarify!!.item)
        said(c, "I don't know")
        assertTrue(h.searches.single().first.contains("tie"))
        assertEquals(true, h.searches.single().third)
    }

    // Dec 24 ONE mode: asking for the cheaper voice in a call never ends it — one plain line, the call goes on.
    @Test fun askingForTheCheaperVoiceKeepsTheOneLiveVoice() = runBlocking {
        val h = Host()
        val c = open(h)
        said(c, "use the cheaper voice")
        assertTrue(transports.last().sent.any { it.contains("There's just one voice now, the live one, and it stays on.") })
        assertEquals("better", h.voiceMode.chosen())
        c.onEvent(ev("{\"type\":\"output_audio_buffer.started\"}"))
        c.onEvent(ev("{\"type\":\"output_audio_buffer.stopped\"}"))
        delay(1800)
        assertTrue("the live call stays on", c.state != LiveCall.State.OFF)
        assertTrue(h.ended.isEmpty())
    }

    @Test fun aRefusedCallFallsBackToThePhoneVoiceWithAPlainLine() {
        val h = Host(); h.reply = HttpReply(429, null, null, "{\"error\":\"rate_limited\",\"scope\":\"device\"}")
        val c = call(h); c.start()
        assertEquals(LiveCall.State.OFF, c.state)
        assertEquals("fail:limit", h.ended.single().first)
        // test 138 (Rules 1 + 6, INTENTIONAL change): a server refusal is said truthfully and holds the phone voice only a short while
        assertEquals("The live voice can't start right now — the server said no, your minutes are not used up. For the next few minutes I'll answer in the phone's own voice, then I'll try the live voice again. Tap Talk to keep going.", h.ended.single().second)
        assertEquals("the silent safety net for a few minutes", "cheaper", h.voiceMode.effective())
        assertTrue(h.voiceMode.refusedNow())
        assertFalse("not the whole day", h.voiceMode.overToday())
    }

    @Test fun test138AnOldSavedNameIsCheckedOnceByTheLiveVoice() {
        val h = Host(); h.name = "Charlie"; h.recheck = true
        open(h)
        val t = transports.last()
        assertTrue(t.sent.any { it.contains("Is your name still Charlie?") })
        assertEquals(1, h.rechecks)
    }

    @Test fun offlineMicAndServerErrorsNeverHang() {
        val off = Host(); off.isOnline = false
        call(off).start()
        assertEquals("fail:offline", off.ended.single().first)
        assertTrue(off.ended.single().second!!.contains("phone's own voice"))
        val mic = Host()
        val c = LiveCall(cfg, mic, { FakeTransport().apply { offerError = SecurityException("denied") } }, scope) { now }
        c.start()
        assertEquals("fail:mic", mic.ended.single().first)
        assertTrue(mic.ended.single().second!!.contains("microphone"))
        val bad = Host(); bad.reply = HttpReply(503, null, null, "{\"error\":\"not_configured\"}")
        call(bad).start()
        assertEquals("fail:unavailable", bad.ended.single().first)
        assertTrue(bad.ended.single().second!!.contains("I'll answer in the phone's own voice for now"))
        assertEquals("better stays chosen for next time", "better", bad.voiceMode.effective())
    }

    @Test fun aDroppedConnectionReconnectsOnceThenFallsBack() {
        val h = Host()
        val c = open(h)
        transports.last().listener!!.onState(true, "pc:failed")
        assertEquals(2, transports.size)
        assertTrue(h.spoken.contains("One moment — reconnecting."))
        transports.last().listener!!.onOpen()
        assertEquals(LiveCall.State.ON, c.state)
        transports.last().listener!!.onState(true, "pc:failed")
        assertEquals(2, transports.size)
        assertEquals("fail:unavailable", h.ended.last().first)
        assertEquals(LiveCall.State.OFF, c.state)
    }

    @Test fun stopOverHerQuietsHerAtOnce() {
        // a known name: right after "What's your name?" a one-word answer is the name (same as web name.js)
        val h = Host(); h.name = "Dana"
        val c = open(h)
        val t = transports.last()
        c.onEvent(ev("{\"type\":\"response.created\",\"response\":{\"id\":\"r1\"}}"))
        c.onEvent(ev("{\"type\":\"output_audio_buffer.started\"}"))
        said(c, "stop")
        assertEquals(TurnDecision.Stop, c.lastDecision)
        assertTrue(types(t).contains("response.cancel"))
        assertTrue(types(t).contains("output_audio_buffer.clear"))
        assertFalse("she says nothing after a stop", types(t).last() == "response.create")
    }

    // ---- apply-five item 2: the interrupt state machine ----
    private fun herTalking(c: LiveCall) {
        c.onEvent(ev("{\"type\":\"response.created\",\"response\":{\"id\":\"r9\"}}"))
        c.onEvent(ev("{\"type\":\"response.output_item.added\",\"item\":{\"id\":\"out_9\"}}"))
        c.onEvent(ev("{\"type\":\"output_audio_buffer.started\"}"))
        c.onEvent(ev("{\"type\":\"response.output_audio_transcript.delta\",\"delta\":\"I found three red running shoes.\"}"))
    }

    @Test fun headsetVoiceOverHerFlushesCancelsAndTruncatesAtOnce() {
        // test 137 round 2 (Nati: static / a noise burst must never cut her off mid-sentence): on headphones too,
        // a sound alone waits; his WORDS cut her at once (= web tests/test-apply-five.mjs 2v0 / 2v)
        val h = Host(); h.headset = true
        val c = open(h); val t = transports.last()
        herTalking(c); now += 1500
        val n = t.sent.size
        c.onEvent(ev("{\"type\":\"input_audio_buffer.speech_started\",\"item_id\":\"u1\"}"))
        assertFalse(types(t).drop(n).toString(), types(t).drop(n).contains("output_audio_buffer.clear"))
        assertEquals(0, h.interrupts)
        c.onEvent(ev("{\"type\":\"conversation.item.input_audio_transcription.delta\",\"item_id\":\"u1\",\"delta\":\"find me a lamp\"}"))
        val after = types(t).drop(n)
        assertTrue(after.toString(), after.containsAll(listOf("response.cancel", "output_audio_buffer.clear", "conversation.item.truncate")))
        val tr = t.sent.drop(n).map { JsonParser.parseString(it).asJsonObject }.first { it.get("type").asString == "conversation.item.truncate" }
        assertEquals("out_9", tr.get("item_id").asString)
        assertEquals(1500L, tr.get("audio_end_ms").asLong)
        assertEquals(1, h.interrupts)
    }

    @Test fun loudspeakerSpeechStartAloneNeverCutsHerEchoNeverCuts() {
        val h = Host()
        val c = open(h); val t = transports.last()
        herTalking(c); now += 1500
        val n = t.sent.size
        c.onEvent(ev("{\"type\":\"input_audio_buffer.speech_started\",\"item_id\":\"u2\"}"))
        c.onEvent(ev("{\"type\":\"conversation.item.input_audio_transcription.delta\",\"item_id\":\"u2\",\"delta\":\"red running\"}"))
        assertFalse(types(t).drop(n).toString(), types(t).drop(n).contains("output_audio_buffer.clear"))
        assertEquals(0, h.interrupts)
    }

    @Test fun hisNewWordsOrStopOverHerCutAtOnce() {
        for (words in listOf("find me a lamp", "stop")) {
            val h = Host()
            val c = open(h); val t = transports.last()
            herTalking(c); now += 1500
            val n = t.sent.size
            c.onEvent(ev("{\"type\":\"input_audio_buffer.speech_started\",\"item_id\":\"u3\"}"))
            c.onEvent(ev("{\"type\":\"conversation.item.input_audio_transcription.delta\",\"item_id\":\"u3\",\"delta\":\"$words\"}"))
            assertTrue(words, types(t).drop(n).containsAll(listOf("response.cancel", "output_audio_buffer.clear")))
            assertEquals(words, 1, h.interrupts)
        }
    }

    // ---- phase 2 (Dec 22): Nati's "Sam Edelman shoes size 10" searched as pieces ----
    @Test fun aPieceWaitsForTheRestAndTheModelGetsTheWholeSentence() = runBlocking {
        val h = Host().apply { name = "Nati" }   // name known: "Sam" is not a name answer here
        val c = open(h)
        val t = transports.last()
        val before = types(t).count { it == "response.create" }
        said(c, "Sam")
        assertEquals("\"Sam\" alone never reaches the model", before, types(t).count { it == "response.create" })
        said(c, "Edelman shoes size 10")
        assertTrue("one turn with the whole sentence", t.sent.any { it.contains("latest words") && it.contains("sam edelman shoes size 10") })
        // the model searched only part of it -> the whole sentence is searched
        c.onEvent(ev("{\"type\":\"response.done\",\"response\":{\"status\":\"completed\",\"output\":[{\"type\":\"function_call\",\"name\":\"search_products\",\"call_id\":\"c5\",\"arguments\":\"{\\\"query\\\":\\\"sam edelman size 10\\\"}\"}]}}"))
        assertEquals("sam edelman shoes size 10", h.searches.single().first)
        assertEquals("sam edelman shoes size 10", c.sentence())
    }

    @Test fun aPieceWithNothingAfterItIsAskedAboutNeverSearched() = runBlocking {
        val h = Host().apply { name = "Nati" }
        val c = open(h)
        val t = transports.last()
        said(c, "find me steve")
        delay(com.ainshop.app.rules.WholeItem.HOLD_MS + 300)
        assertTrue("she asks for the whole thing", t.sent.any { it.contains("Say the whole thing") && it.contains("Do not search yet") })
        assertTrue(h.searches.isEmpty())
        said(c, "Madden boots size 8")
        assertTrue("his answer joins the piece", t.sent.any { it.contains("latest words") && it.contains("steve madden boots size 8") })
    }

    // test 136 (option 7B, INTENTIONAL update): "Sam" is still taken as his NAME (never held as a piece, never sent
    // to the model, never searched) — but now it is read back first and saved only on his yes (= web ai.js askNameBack)
    @Test fun rightAfterTheNameQuestionSamIsHisNameNotAPiece() {
        val h = Host()   // no name: she asks "What's your name?"
        val c = open(h)
        val t = transports.last()
        val n = t.sent.size   // the session's own instructions mention "Sam" — only what his answer causes counts
        said(c, "Sam", "s1")
        assertEquals("not saved before his yes", null, h.name)
        assertTrue("read back as a name", h.heardLines.any { it.contains("Save the name Sam?") })
        assertNull("not held as a piece of a sentence", c.heldText)
        assertFalse("never reaches the model as words", t.sent.drop(n).any { it.contains("latest words") || it.contains("Sam") })
        assertTrue("his name words are removed from the model", t.sent.drop(n).any { it.contains("conversation.item.delete") && it.contains("s1") })
        assertTrue("never searched", h.searches.isEmpty())
        said(c, "yes", "s2")
        assertEquals("Sam", h.name)
    }

    // ---- test 133 (Nati's test-132 video): "flip flops" said over her on the loudspeaker is never lost ----
    private fun herStops(c: LiveCall) {
        c.onEvent(ev("{\"type\":\"response.done\",\"response\":{\"status\":\"completed\",\"output\":[]}}"))
        c.onEvent(ev("{\"type\":\"output_audio_buffer.stopped\"}"))
    }

    @Test fun aClearRequestSaidOverHerCutsHerAndIsAnsweredNow() {
        val h = Host().apply { name = "Nati" }
        val c = open(h); val t = transports.last()
        herTalking(c); now += 1500
        val n = t.sent.size
        said(c, "flip flops", "ff1")
        val after = types(t).drop(n)
        assertTrue(after.toString(), after.contains("output_audio_buffer.clear"))
        assertTrue("the request reaches her", t.sent.drop(n).any { reachedHer(it, "flip flops") })
        assertEquals("response.create", after.last())
        assertEquals(null, c.heldText)
    }

    @Test fun oneNewWordOverHerIsHeldThenAnsweredWhenSheStops() {
        val h = Host().apply { name = "Nati" }
        val c = open(h); val t = transports.last()
        herTalking(c); now += 1500
        val n = t.sent.size
        said(c, "sandals", "ff2")
        assertEquals("held while she talks — not dropped, not stacked on her", "sandals", c.heldText)
        assertFalse(t.sent.drop(n).any { it.contains("latest words") })
        herStops(c)
        assertEquals(null, c.heldText)
        assertTrue("answered the moment she stops", t.sent.drop(n).any { it.contains("latest words") && it.contains("sandals") })
    }

    @Test fun aHeldRequestCutsHerAfterTheLongestWait() = runBlocking {
        val h = Host().apply { name = "Nati" }
        val c = open(h); val t = transports.last()
        herTalking(c); now += 1500
        val n = t.sent.size
        said(c, "sandals", "ff3")
        delay(LiveCall.HOLD_MAX_MS + 300)
        assertTrue(types(t).drop(n).contains("output_audio_buffer.clear"))
        assertTrue(t.sent.drop(n).any { it.contains("latest words") && it.contains("sandals") })
        assertEquals(null, c.heldText)
    }

    @Test fun herOwnWordsHeardBackOverHerAreStillDropped() {
        val h = Host().apply { name = "Nati" }
        val c = open(h); val t = transports.last()
        herTalking(c); now += 300
        val n = t.sent.size
        said(c, "I found three red running shoes", "ff4")
        assertEquals(null, c.heldText)
        assertFalse(t.sent.drop(n).any { it.contains("latest words") })
    }

    // test 136 (1D, INTENTIONAL change): there is no phone greeting in a call any more — his words right
    // after the open still reach her (was: "real words over the phone greeting stop it")
    @Test fun realWordsRightAfterTheOpenReachHer() {
        val h = Host(); h.name = "Dana"
        val c = open(h)
        assertFalse(h.localTalking)
        now += 300
        said(c, "flip flops", "ff5")
        assertTrue(transports.last().sent.any { reachedHer(it, "flip flops") })
    }

    @Test fun withNoSavedNameTheNameIsAskedOnEveryOpen() {
        val h = Host(); h.asks = 5
        open(h).stop("user")
        assertTrue(transports.last().sent.any { it.contains("what their name is") })
        assertTrue("the name question is the last thing she says", transports.last().sent.any { it.contains("The name question is the LAST thing you say") })
    }

    // ---- test 134 (Nati's Dec 25 video): a dead microphone in the live call ----
    private val deadMic = MicProbe(muted = true, ended = false, enabled = true, level = 0.0)
    private val goodMic = MicProbe(muted = false, ended = false, enabled = true, level = 0.003)
    private fun secs(c: LiveCall, n: Int, presence: Boolean = true) { repeat(n) { now += 1000; c.micTick(); if (presence) c.presenceTick() } }
    // test 135: count only her spoken "I'm here" lines (response.create), like web test-mic-health.mjs presences().
    // The session.update instructions hold the welcome text "I'm here to help you shop…", which is not a presence line.
    private fun imHere(t: FakeTransport) = t.sent.count { s ->
        val o = JsonParser.parseString(s).asJsonObject
        o.get("type")?.asString == "response.create" && (o.getAsJsonObject("response")?.get("instructions")?.asString ?: "").contains("I'm here")
    }
    private fun quietCall(): Triple<Host, LiveCall, FakeTransport> {
        val h = Host(); h.name = "Dana"
        val c = open(h); h.localTalking = false   // the phone's greeting is over
        return Triple(h, c, transports.last())
    }

    @Test fun deadMicTheCardSaysSoThenOneRestartThenThePhoneListenerWithOnePlainLine() {
        val (h, c, t) = quietCall()
        t.micProbe = deadMic; t.afterRestart = deadMic
        secs(c, 4)
        assertEquals("dead", c.micStatus)
        assertEquals("never \"Listening\" over a dead mic", "mic", h.cards.last())
        assertTrue("the caption says the mic hears nothing", h.heardLines.contains(com.ainshop.app.rules.MicHealth.line("caption", "en")))
        secs(c, 7)
        assertEquals("one restart at ~10 s", 1, t.restarts)
        assertEquals("restarting", c.micStatus)
        assertEquals("mic-restart", h.cards.last())
        secs(c, 6)
        assertFalse("still dead after the restart: the live call ends", c.active)
        assertTrue("the mic is let go", t.closed)
        assertEquals(1, t.restarts)
        val end = h.ended.single()
        assertEquals("fail:micSilent", end.first)
        assertEquals("the plain line the phone says before its own listener carries on", com.ainshop.app.rules.MicHealth.line("fallback", "en"), end.second)
        val firstMic = h.cards.indexOf("mic")
        assertFalse("after the card first said mic, it never said listening", h.cards.drop(firstMic).contains("listening"))
        assertEquals("no \"I'm here\" over a dead mic", 0, imHere(t))
    }

    @Test fun aRestartThatWorksKeepsTheCallAndTheCardSaysListeningAgain() {
        val (h, c, t) = quietCall()
        t.micProbe = deadMic; t.afterRestart = goodMic.copy(level = 0.01)
        secs(c, 12, presence = false)
        assertEquals(1, t.restarts)
        assertEquals("ok", c.micStatus)
        assertEquals("listening", h.cards.last())
        secs(c, 30, presence = false)
        assertTrue(c.active)
        assertTrue(h.ended.isEmpty())
        assertEquals("never a second restart", 1, t.restarts)
    }

    @Test fun aRestartThatCannotRunFallsBackAtOnce() {
        val (h, c, t) = quietCall()
        t.micProbe = deadMic; t.restartOk = false
        secs(c, 11, presence = false)
        assertEquals(1, t.restarts)
        assertFalse(c.active)
        assertEquals("fail:micSilent", h.ended.single().first)
    }

    @Test fun noMicMeasurementMeansNoChecksExactlyAsBefore() {
        val (h, c, t) = quietCall()
        t.micProbe = null
        secs(c, 60, presence = false)
        assertEquals("ok", c.micStatus)
        assertEquals(0, t.restarts)
        assertTrue(c.active && h.ended.isEmpty())
    }

    // test 136 (Dec 27 option 3A, INTENTIONAL change; = web B19): a MUTED track is dead even while she speaks
    @Test fun whileSheSpeaksAMutedMicIsStillDead() {
        val (_, c, t) = quietCall()
        t.micProbe = deadMic; t.afterRestart = goodMic
        c.onEvent(ev("{\"type\":\"output_audio_buffer.started\"}"))
        secs(c, 30, presence = false)
        assertEquals(1, t.restarts)
        assertTrue(c.active)
    }

    @Test fun whileSheSpeaksAQuietLiveMicCountsNothing() {
        val (_, c, t) = quietCall()
        t.micProbe = MicProbe(muted = false, ended = false, enabled = true, level = 0.0)
        c.onEvent(ev("{\"type\":\"output_audio_buffer.started\"}"))
        secs(c, 30, presence = false)
        assertEquals(0, t.restarts)
    }

    // test 136 (option 2A): speech STARTED alone is not proof the mic works (only stopped / words are)
    @Test fun speechStartedWithNoStopIsNotProofTheMicWorks() {
        val (_, c, t) = quietCall()
        t.micProbe = MicProbe(muted = false, ended = false, enabled = true, level = null); t.afterRestart = goodMic
        c.onEvent(ev("{\"type\":\"input_audio_buffer.speech_started\",\"item_id\":\"st1\"}"))
        secs(c, 25, presence = false)
        assertEquals("blind 20 s -> the one restart (it used to be blocked forever)", 1, t.restarts)
    }

    // test 136 (option 2B): a stuck "he is speaking" flag clears after 15 s — "I'm here" is no longer blocked forever
    @Test fun aStuckUserSpeakingFlagClearsAfter15s() {
        val (_, c, t) = quietCall()
        t.micProbe = goodMic
        c.onEvent(ev("{\"type\":\"input_audio_buffer.speech_started\",\"item_id\":\"st2\"}"))
        secs(c, 40)
        assertEquals(1, imHere(t))
    }

    @Test fun speechThatReachesTheServerRestartsTheMicClock() {
        val (_, c, t) = quietCall()
        t.micProbe = deadMic
        secs(c, 5, presence = false)
        c.onEvent(ev("{\"type\":\"input_audio_buffer.speech_started\",\"item_id\":\"u1\"}"))
        secs(c, 1, presence = false)
        c.onEvent(ev("{\"type\":\"input_audio_buffer.speech_stopped\",\"item_id\":\"u1\"}"))
        secs(c, 8, presence = false)
        assertEquals(0, t.restarts)
    }

    @Test fun imHereAtMostOnceUntilHeSpeaksHerOwnLinesNeverReArmIt() {
        val (_, c, t) = quietCall()
        t.micProbe = goodMic
        secs(c, 40)
        assertEquals("a working mic, 40 s quiet: once (the old code: every ~10 s)", 1, imHere(t))
        c.onEvent(ev("{\"type\":\"output_audio_buffer.started\"}"))
        now += 2000
        c.onEvent(ev("{\"type\":\"output_audio_buffer.stopped\"}"))
        secs(c, 30)
        assertEquals("her own line playing does not re-arm it", 1, imHere(t))
        now += 3000
        c.onEvent(ev("{\"type\":\"input_audio_buffer.speech_started\",\"item_id\":\"h1\"}"))
        now += 1000
        c.onEvent(ev("{\"type\":\"input_audio_buffer.speech_stopped\",\"item_id\":\"h1\"}"))
        secs(c, 14)
        assertEquals("after HE speaks and goes quiet, one more", 2, imHere(t))
        assertEquals(0, t.restarts)
    }

    @Test fun herEchoRightAsSheStopsDoesNotReArmImHere() {
        val (_, c, t) = quietCall()
        t.micProbe = goodMic
        secs(c, 12)
        assertEquals(1, imHere(t))
        c.onEvent(ev("{\"type\":\"output_audio_buffer.stopped\"}"))
        c.onEvent(ev("{\"type\":\"input_audio_buffer.speech_started\",\"item_id\":\"e1\"}"))
        c.onEvent(ev("{\"type\":\"input_audio_buffer.speech_stopped\",\"item_id\":\"e1\"}"))
        secs(c, 20)
        assertEquals(1, imHere(t))
    }

    @Test fun theTalkButtonNeverSaysListeningForTheMicStates() {
        val m = com.ainshop.app.ui.components.talkLabel("mic", false, false)
        val r = com.ainshop.app.ui.components.talkLabel("mic-restart", false, false)
        assertEquals(com.ainshop.app.rules.MicHealth.line("card", "en"), m)
        assertFalse(m.contains("Listening") || r.contains("Listening"))
        assertEquals(null, com.ainshop.app.ui.components.Wave.stateFor("mic", false, false, false))
    }

    // ---- test 136 (option 5B, = web ai.js repeatTurn / heldRepeatTurn / echoTag) ----
    private fun herLine(c: LiveCall, line: String) {
        c.onEvent(ev("{\"type\":\"output_audio_buffer.started\"}"))
        c.onEvent(RealtimeEvent.SaidDone(line))
        c.onEvent(ev("{\"type\":\"output_audio_buffer.stopped\"}"))
        now += 3000   // his next words start well after her voice
    }
    private fun readBackOpen(): Triple<Host, LiveCall, FakeTransport> {
        val h = Host(); h.name = "Dana"
        val c = open(h); now += 8000
        val t = transports.last()
        val n = t.sent.size
        said(c, "black skinny", "rb1")
        assertEquals("the phone holds its own read-back", "black skinny", c.heldRepeatText)
        assertTrue(t.sent.drop(n).any { it.contains("Black skinny — right?") && it.contains("The app itself takes their yes or no") })
        assertFalse("nothing is searched or forwarded yet", t.sent.drop(n).any { it.contains("latest words") })
        return Triple(h, c, t)
    }

    @Test fun aGarbledPieceIsReadBackByThePhoneAndHisYesSearchesItWithNoSecondQuestion() = runBlocking {
        val (h, c, t) = readBackOpen()
        val m = t.sent.size
        said(c, "yeah", "rb2")
        assertNull(c.heldRepeatText)
        val after = t.sent.drop(m)
        assertTrue(after.any { it.contains("confirmed the words") && it.contains("black skinny") })
        val last = JsonParser.parseString(after.last()).asJsonObject
        assertEquals("response.create", last.get("type").asString)
        assertEquals("search_products", last.getAsJsonObject("response").getAsJsonObject("tool_choice").get("name").asString)
        assertFalse("a bare yes is never forwarded to her as his words", after.any { it.contains("latest words") })
        // her forced search is allowed by the search guard (the confirmed words are his)
        c.onEvent(ev("{\"type\":\"response.done\",\"response\":{\"status\":\"completed\",\"output\":[{\"type\":\"function_call\",\"name\":\"search_products\",\"call_id\":\"cr1\",\"arguments\":\"{\\\"query\\\":\\\"black skinny\\\"}\"}]}}"))
        assertEquals("black skinny", h.searches.single().first)
    }

    @Test fun aYesInAnotherAppLanguageAnswersTheReadBack() {
        val (_, c, t) = readBackOpen()
        val m = t.sent.size
        said(c, "ja", "rb3")
        assertNull(c.heldRepeatText)
        assertTrue(t.sent.drop(m).any { it.contains("confirmed the words") && it.contains("black skinny") })
    }

    @Test fun aNoToTheReadBackAsksAgainAndSearchesNothing() {
        val (h, c, t) = readBackOpen()
        val m = t.sent.size
        said(c, "no", "rb4")
        assertNull(c.heldRepeatText)
        assertTrue(t.sent.drop(m).any { it.contains("Okay, say it again.") })
        assertFalse(t.sent.drop(m).any { it.contains("confirmed the words") || it.contains("latest words") })
        assertTrue(h.searches.isEmpty())
    }

    @Test fun theMissingWordMergesIntoTheReadBack() {
        val (_, c, t) = readBackOpen()
        val m = t.sent.size
        said(c, "tie", "rb5")
        assertTrue(t.sent.drop(m).any { it.contains("confirmed the words") && it.contains("black skinny tie") })
    }

    @Test fun aFreshRequestDropsTheReadBackAndGoesToHer() {
        val (_, c, t) = readBackOpen()
        val m = t.sent.size
        said(c, "find me red running shoes under fifty dollars", "rb6")
        assertNull(c.heldRepeatText)
        assertTrue(t.sent.drop(m).any { it.contains("latest words") && it.contains("red running shoes") })
        assertFalse(t.sent.drop(m).any { it.contains("confirmed the words") })
    }

    @Test fun oneWordIsNeverReadBack() {
        val h = Host(); h.name = "Dana"
        val c = open(h); now += 8000
        val t = transports.last()
        val n = t.sent.size
        said(c, "zorbo", "rb7")
        assertNull(c.heldRepeatText)
        assertFalse(t.sent.drop(n).any { it.contains("— right?") })
    }

    @Test fun herEchoTagIsNotAYesNoQuestionSoABareYeahIsSmallTalk() {
        val h = Host(); h.name = "Dana"
        val c = open(h); now += 8000
        val t = transports.last()
        herLine(c, "Zorbo shoes — right?")
        val n = t.sent.size
        said(c, "yeah", "et1")
        assertTrue("${c.lastDecision}", c.lastDecision is TurnDecision.SmallTalk)
        assertFalse("never forwarded to her (that was the 'Yes. Right?' loop)", t.sent.drop(n).any { it.contains("latest words") })
        // a real yes/no question from her still gets his yes
        now += 7000
        herLine(c, "Should I open Walmart?")
        val m = t.sent.size
        said(c, "yeah", "et2")
        assertTrue("${c.lastDecision}", c.lastDecision is TurnDecision.ToModel)
        assertTrue(t.sent.drop(m).any { it.contains("latest words") && it.contains("yeah") })
    }
}
