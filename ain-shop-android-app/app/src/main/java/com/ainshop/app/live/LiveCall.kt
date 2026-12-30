package com.ainshop.app.live

import com.ainshop.app.rules.ClarifyResolver
import com.ainshop.app.rules.EchoGuard
import com.ainshop.app.rules.NameGreeting
import com.ainshop.app.rules.RepeatBack
import com.ainshop.app.rules.StoreGate
import com.ainshop.app.rules.WholeItem
import com.ainshop.app.rules.YesNoAny
import com.google.gson.Gson
import com.google.gson.JsonObject
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.isActive
import kotlinx.coroutines.launch
import java.util.UUID

// AIN Shop — the Better live voice on Android: one live conversation with
// the OpenAI Realtime voice (marin), opened by the AIN Shop server, the same
// as the iPhone (web ai.js). This class is the conversation's brain; the
// audio pipe is a LiveTransport (RealtimeClient = WebRTC on the phone, a fake
// in tests); the app side is a LiveCallHost (AppViewModel).
//
//  • whole sentences: semantic turn detection, eagerness low (the web value)
//  • interruptible by his WORDS: a stop word or a new request over her stops
//    her at once (BargeIn.onWords) and she listens; "stop" quiets her. Test 137:
//    a sound alone (static, a noise burst) never cuts her — interrupt_response
//    is false in the generated config, same as the web
//  • the phone screens every sentence first (LiveTurns) — she answers only
//    real requests (create_response false + response.create from here)
//  • name greeting by the PHONE's voice (the name never goes to the server);
//    talking over it stops it
//  • 30 min/day/phone with a warning at 25 (VoiceMode), then Cheaper
//  • any failure: a plain spoken line and the cheaper voice — never a crash,
//    never a silent hang (connect cap 20 s, greeting watchdog 5 s, results
//    watchdog 6 s, presence line after 8 s of silence)

interface LiveCallHost : LiveToolHost {
    val voiceMode: VoiceMode
    val baseUrl: String
    fun appLang(): String
    fun langName(): String
    fun userName(): String?
    /** Test 138 (Rule 5, = web name.js): an old saved name is checked once ("Is your name still X?"). */
    fun nameNeedsRecheck(): Boolean = false
    fun noteNameRecheck() {}
    fun confirmName() {}
    /** Test 138 (Rule 1, = web ai.js clearCaption): her stale caption goes when results / an error land after it, and when the call ends. */
    fun clearCaption() {}
    fun shouldAskName(): Boolean
    fun noteNameAsk()
    fun saveName(name: String)
    fun skipName()
    fun clearName()
    /** Apply-five item 2: true when her voice goes to a headset (echo-cancelled line — his voice can cut her at once). */
    fun headsetRoute(): Boolean = false
    /** Apply-five item 4: the searching sound stops at once when he talks over her. */
    fun interrupted() {}
    /** The phone's own voice (name greeting, watchdog, results read by the phone). */
    fun speakLocal(text: String)
    /** Stop the phone's own voice if it is talking; true when it was. */
    fun stopLocal(): Boolean
    fun localSpeaking(): Boolean
    /** Dec 24 memory: the MEMORY section for the instructions (ProfileMemory.aiRule): personal facts only with his yes. "" = keep the built-in "not said yes" section. */
    fun memoryRule(): String = ""
    /** Dec 24 ONE mode: the live voice he chose (a man's or a woman's); null = the config default. */
    fun liveVoice(): String? = null
    /** test 140 round 2: extra instruction text for the NEXT call (the saved accent, VoiceChoice.liveAccentLine); "" = none. */
    fun extraInstructions(): String = ""
    /** test 145 (item 2): save a phone-test trace for his "that was wrong"; returns the line to say (the code), null = not saved. */
    fun phoneTrace(said: String, mode: String): String? = null
    /** Dec 24 memory: his own words (corrections + liked brands) for the speech-to-text hint — memory on only. */
    fun hintWords(): List<String> = emptyList()
    /** Dec 24 noise clean: test hook for OpenAI input noise reduction ("near" | "far" | "off"; null = automatic). */
    fun noiseReductionOverride(): String? = null
    fun cue(c: Cue)
    /** connecting | listening | speaking | searching | off */
    fun onCard(state: String)
    fun onHeard(text: String)
    fun onSaid(text: String)
    /** The buy yes: open the store page (index 0-based) in Chrome. Called after the call has ended. */
    fun openStore(index: Int)
    /** The call ended. line = the spoken notice when it fell back to the cheaper voice (null = a normal end). */
    fun onEnded(why: String, line: String?)
    fun online(): Boolean
    suspend fun postSession(req: LiveSession.Request): HttpReply
    fun postJson(path: String, body: String)
    // ---- test 137 learning (rules/HearLearn = web hearlearn.js). The defaults keep exactly the test 136 behaviour. ----
    /** A HearLearn switch ("readback" | "ownfirst" | …); null = no learning layer (test 136 behaviour). */
    fun learnFlag(name: String): Boolean? = null
    /** His own word list + approved shared fixes, applied BEFORE any live-call check (null = nothing changed). */
    fun liveOwnFix(text: String): com.ainshop.app.rules.Hearing.Fixed? = null
    /** Each sentence he said (as written): the success flag of the last learned pair + "I said X" / bare-correction learning. */
    fun liveHeard(raw: String, herLine: String, herAgoMs: Long) {}
    /** The AI searched `query` for words the transcriber wrote as `raw` (silent learning). */
    fun liveObserve(raw: String, query: String) {}
    /** test 137 round 2 (= web ai.js tableTurn + commands.js 'hearlearn'): a phone command said in the call
     *  ("help AIN Shop understand accents", its yes/no, "stop sharing word fixes", "what words have you learned").
     *  Returns the line she must say (the phone already did it), or null = not a phone command. */
    fun livePhoneCommand(text: String): String? = null
}

data class HttpReply(val status: Int, val callId: String?, val maxSeconds: String?, val body: String)

class LiveCall(
    private val cfg: LiveConfig,
    private val host: LiveCallHost,
    private val transportFactory: () -> LiveTransport,
    private val scope: CoroutineScope,
    private val clock: () -> Long = { System.currentTimeMillis() },
) {
    enum class State { OFF, CONNECTING, ON }

    var state = State.OFF; private set
    private val tools = LiveTools(host, clock, whole = { q -> wholeQuery(q) }, guard = { q -> guard(q) })
    private var transport: LiveTransport? = null
    private var tok = 0
    private val appId = UUID.randomUUID().toString()
    private var callId: String? = null
    private var maxS = 600
    private var reconnects = 0
    private val gson = Gson()

    // conversation state (ai.js st.*)
    private var speaking = false
    private var responding = false
    private var toolBusy = false
    private var userSpeaking = false
    private var spokeEnd = 0L
    private var lastAct = 0L
    private var curSaid = ""
    private var lastSaid = ""
    private val herLines = ArrayList<EchoGuard.SpokenLine>()
    private var sp: Speech? = null
    private data class Speech(val item: String, val at: Long, val herVoice: Boolean, val herTight: Boolean, val busy: Boolean, var end: Long? = null)
    private var answered = HashSet<String>()
    // Dec 24 noise clean (web ai.js gateJudge / gateDrop / BG_NOTE): the noise gate's verdict per stretch
    private val gateMap = LinkedHashMap<String, com.ainshop.app.rules.NoiseGate.Result>()
    private var cautionText: String? = null
    private var expectingName = false
    private var localGreet: String? = null
    private var localGreetAt = 0L
    private var greetHeard = false
    private var greetRetried = false
    private var smallAt = 0L
    private val userTurns = ArrayList<Pair<String, Long>>()
    private var pendingAfterSpeech: (() -> Unit)? = null
    private var answerCue = false
    private var silentSince = 0L
    private var presenceSaid = false
    // test 134 (Nati's Dec 25 video, dead mic): the microphone's health (rules/MicHealth = web michealth.js)
    private var mic = com.ainshop.app.rules.MicHealth.State()
    /** ok | suspect | dead | restarting | fallback (tests + diagnostics) */
    var micStatus = "ok"; private set
    private var micHeard = false
    private var audioStartedAt = 0L
    private var outItem: String? = null            // apply-five item 2: her current audio item (for truncate)
    private val partials = HashMap<String, String>()
    // test 133 (web ai.js holdTurn): his words heard while she keeps talking are HELD, never lost
    private data class HeldTurn(val item: String, val text: String, val at: Long)
    private var heldTurn: HeldTurn? = null
    private var heldJob: Job? = null

    private var jobs = ArrayList<Job>()
    private var greetJob: Job? = null
    private var resultsJob: Job? = null
    private var nudgeJob: Job? = null
    private var flushJob: Job? = null
    private val lateJobs = HashMap<String, Job>()

    val active: Boolean get() = state != State.OFF
    val sentLog = ArrayList<String>()   // what was sent on the data channel (tests + diagnostics; no audio, no keys)

    private fun send(json: String): Boolean { sentLog.add(json); if (sentLog.size > 400) sentLog.removeAt(0); return transport?.send(json) ?: false }
    private fun sysSay(text: String) { send(LiveMessages.systemText(text)); send(LiveMessages.responseCreate()) }
    private fun sayLine(line: String) {
        if (responding) send(LiveMessages.RESPONSE_CANCEL)
        send(LiveMessages.AUDIO_CLEAR)
        sysSay(LiveMessages.sayOnly(line))
    }
    /** The phone's own voice in the call: kept as localGreet so hearing it back is never a turn. */
    private fun localSay(line: String) {
        localGreet = line; localGreetAt = clock()
        host.speakLocal(line)
    }

    private fun card() {
        host.onCard(when {
            state == State.CONNECTING -> "connecting"
            state != State.ON -> "off"
            speaking || host.localSpeaking() -> "speaking"
            toolBusy -> "searching"
            micStatus == "restarting" -> "mic-restart"   // test 134: never "Listening" over a dead mic
            // test 135: "fallback" is a dead mic too (the call is ending) — only ok / suspect may say Listening
            micStatus == "dead" || micStatus == "fallback" -> "mic"
            else -> "listening"
        })
    }

    /** The app's own confirmation (Settings button pressed during the call), said by her. */
    fun sayFromApp(line: String) { if (state == State.ON) sayLine(line) else host.speakLocal(line) }

    // ---------------- start ----------------
    fun start() {
        if (active) return
        if (!host.online()) { fail("offline", "offline"); return }
        state = State.CONNECTING; card()
        connect(++tok, reconnect = false)
    }

    private fun connect(t: Int, reconnect: Boolean) {
        val tr = transportFactory()
        transport = tr
        tr.listener = object : TransportListener {
            override fun onOpen() { scope.launch { if (t == tok) opened(reconnect) } }
            override fun onMessage(json: String) { scope.launch { if (t == tok) RealtimeEvent.parse(json)?.let { onEvent(it) } } }
            override fun onState(failed: Boolean, detail: String) { scope.launch { if (t == tok && failed) lost(detail) } }
        }
        jobs.add(scope.launch {
            val offer = try { tr.offer() } catch (e: SecurityException) { if (t == tok) fail("mic", "mic:" + e.message); return@launch }
                catch (e: Exception) { if (t == tok) fail(if (host.online()) "unavailable" else "offline", "offer:" + e.message); return@launch }
            if (t != tok) return@launch
            val req = LiveSession.request(host.baseUrl, cfg.sessionPath, host.appLang(), host.liveVoice() ?: cfg.defaultVoice, appId, offer)
            val reply = try { host.postSession(req) } catch (e: Exception) { if (t == tok) fail(if (host.online()) "unavailable" else "offline", "session:" + e.javaClass.simpleName); return@launch }
            if (t != tok) { reply.callId?.let { host.postJson(cfg.endPath, LiveSession.endBody(it, true)) }; return@launch }
            when (val r = LiveSession.parse(reply.status, reply.callId, reply.maxSeconds, reply.body)) {
                is LiveSession.Result.Fail -> fail(r.key, r.detail)
                is LiveSession.Result.Ok -> {
                    callId = r.callId; maxS = r.maxSeconds
                    try { tr.answer(r.sdp) } catch (e: Exception) { if (t == tok) fail("unavailable", "answer:" + e.message) }
                }
            }
        })
        // never a silent hang: 20 s to connect (ai.js), then the cheaper voice
        jobs.add(scope.launch { delay(CONNECT_MS); if (t == tok && (state == State.CONNECTING || (reconnect && !dcOpen))) fail("unavailable", "timeout") })
    }

    private var dcOpen = false

    private fun opened(reconnect: Boolean) {
        dcOpen = true
        mic = com.ainshop.app.rules.MicHealth.State(); micStatus = "ok"; micHeard = false   // test 134: a fresh watch for this pipe
        val wasOn = state == State.ON
        state = State.ON; lastAct = clock(); card(); runCatching { host.voiceMode.liveStarted() }   // test 138 (= web opened → liveStarted)
        send(LiveMessages.sessionFull(withMemory(cfg.instructions(host.langName()), host.memoryRule()) + host.extraInstructions(), cfg.tools))
        send(LiveMessages.sessionAudioInput("transcription", cfg.transcription(host.appLang()).also { tr ->
            // Dec 24 (= web ai.js sttHint): + " Their own words: …" (240 chars max), memory on only
            val hw = host.hintWords()
            if (hw.isNotEmpty() && tr.has("prompt")) tr.addProperty("prompt", tr.get("prompt").asString + (" Their own words: " + hw.joinToString(", ") + ".").take(240))
        }))
        // Dec 24 noise clean: a headset is a close-talking mic -> near_field (the server opens with far_field);
        // test hook prefs "ain:nr" = near|far|off. Its own session.update: a refusal loses nothing else.
        com.ainshop.app.rules.NoiseGate.noiseReductionFor(host.headsetRoute(), host.noiseReductionOverride())?.let { nr ->
            send(LiveMessages.sessionAudioInput("noise_reduction", if (nr == "off") com.google.gson.JsonNull.INSTANCE else JsonObject().apply { addProperty("type", nr) }))
        }
        send(LiveMessages.sessionAudioInput("turn_detection", cfg.turnDetection()))
        if (reconnect && wasOn) {
            sysSay("[The connection dropped for a moment and came back. Say only, in the language of the voice: \"I'm back — go on.\" Nothing else.]")
        } else {
            host.cue(Cue.LISTEN_START)   // high beep + buzz: she is listening
            greet()
        }
        startTimers()
    }

    private fun greet() {
        greetHeard = false; greetRetried = false; expectingName = false; localGreet = null; greetNameless = false
        val name = host.userName()
        if (!name.isNullOrBlank() && host.nameNeedsRecheck()) {
            // test 138 (Rule 5, = web greet:voice-recheck): a name saved before test 138 is checked ONCE by the live voice
            val nm = NameGreeting.cleanName(name) ?: name
            pendingName = PendingName(nm, clock(), recheck = true)
            host.noteNameRecheck()
            send(LiveMessages.responseCreate(namedGreeting(NameGreeting.recheckLine(host.appLang(), nm))))
        } else if (!name.isNullOrBlank()) {
            // test 138 (Rule 5, Nati decision 1, = web nameToVoice): the FIRST NAME goes to the live voice for the greeting,
            // memory on or off — the name on the screen is the name she says. Never the phone's own voice over the call's mic.
            send(LiveMessages.responseCreate(namedGreeting(NameGreeting.greetLine(host.appLang(), NameGreeting.cleanName(name) ?: name))))
        } else {
            val ask = host.shouldAskName()
            if (ask) { expectingName = true; host.noteNameAsk() }
            send(LiveMessages.responseCreate(cfg.greeting(ask, host.langName())))
        }
        greetJob?.cancel()
        greetJob = scope.launch { delay(GREET_WATCHDOG_MS); greetWatchdog() }
    }

    /** The greeting must actually sound: ask the model once more, then the phone greets. */
    private fun greetWatchdog() {
        if (state != State.ON || speaking || greetHeard) return
        if (!greetRetried) {
            greetRetried = true
            send(LiveMessages.responseCreate(if (greetNameless) namelessGreeting() else cfg.greeting(expectingName, host.langName())))
            greetJob = scope.launch { delay(GREET_WATCHDOG_MS); greetWatchdog() }
            return
        }
        greetHeard = true
        // test 136 (option 1D, = web greet:screen-only): the last resort is the screen / TalkBack caption,
        // never the phone voice on top of the live call's microphone
        host.onHeard(NameGreeting.greetLine(host.appLang(), host.userName()))
    }

    private var greetNameless = false
    /** test 138 (= web greetNamed / greetRecheck): the live voice says this exact line with the first name. */
    private fun namedGreeting(line: String): String =
        "Greet the person with exactly this one short line, warmly, in the language of the app, and nothing else; then stop and listen (the app takes their answer): \"" + line.replace("\"", "'") + "\" Do not mention running low, anything being due, or how many days since anything was bought. "
    /** = web namelessLine + greetNameless (the running-low line is web-only). */
    private fun namelessGreeting(): String {
        val line = if (host.appLang().lowercase().startsWith("he")) "שלום, מה אתם מחפשים היום?" else "Hello. What are you looking for today?"
        return "Greet the person with exactly this one short line, warmly, in the language of the app, and nothing else; then stop and listen: \"$line\" Do not mention running low, anything being due, or how many days since anything was bought. "
    }

    private fun startTimers() {
        // heartbeat: the server hears the call is alive (and can end it at its own cap)
        jobs.add(scope.launch { while (isActive && state == State.ON) { callId?.let { host.postJson(cfg.heartbeatPath, LiveSession.heartbeatBody(it)) }; delay(30_000) } })
        jobs.add(scope.launch { delay(maxS * 1000L); if (state == State.ON) stopAfterSentence("time") })   // test 138: her sentence finishes first
        // the live-minutes guard (VoiceMode, the iPhone rules): 25 min warning, 30 min → cheaper
        host.voiceMode.resetTick()
        jobs.add(scope.launch {
            while (isActive && state == State.ON) {
                host.voiceMode.tick(clock(), live = true, lang = host.appLang())?.let { t ->
                    sayLine(t.line)
                    if (t.kind == "over") scope.launch { delay(9_000); if (state == State.ON) stopAfterSentence("limit-day") }   // test 138: her sentence finishes first
                }
                delay(VoiceMode.TICK_MS)
            }
        })
        // idle: 150 s with nothing said → the call ends (no open mic forever)
        jobs.add(scope.launch { while (isActive && state == State.ON) { delay(10_000); if (!speaking && !responding && clock() - lastAct > 150_000) stop("idle") } })
        // presence: ONE "I'm here" until he is heard again (never a mute call, never a loop — test 134)
        jobs.add(scope.launch { while (isActive && state == State.ON) { delay(2_000); presenceTick() } })
        // test 134: the microphone's health, every second
        jobs.add(scope.launch { while (isActive && state == State.ON) { delay(MIC_TICK_MS); micTick() } })
    }

    // test 134 (Nati's Dec 25 video: "I'm here" every ~10 s over a dead mic): her own line
    // starting used to re-arm it (noteActivity). Now only HIS voice re-arms it, and a dead /
    // doubtful microphone gets the one mic message instead.
    fun presenceTick() {
        if (state != State.ON) return
        card()
        userSpeakingCheck()   // test 136 (2B)
        if (speaking || responding || toolBusy || userSpeaking || host.localSpeaking()) { silentSince = 0; return }
        if (silentSince == 0L) { silentSince = clock(); return }
        if (micStatus != "ok") return
        if (clock() - silentSince >= PRESENCE_MS && !presenceSaid) {
            presenceSaid = true
            send(LiveMessages.nudge(PRESENCE_LINE))
        }
    }

    private fun noteActivity() { silentSince = 0; lastAct = clock() }

    // test 136 (option 2B, = web ai.js userSpeakingCheck): speech_started with no speech_stopped
    // for USER_SPEAKING_MAX_MS is a stuck flag — cleared, so "I'm here" and the mic check run again
    private fun userSpeakingCheck() {
        val s = sp
        if (userSpeaking && s != null && s.end == null && clock() - s.at > USER_SPEAKING_MAX_MS) { userSpeaking = false; silentSince = 0 }
    }

    // ---- test 134: microphone health (= web ai.js micTick / restartMic / micFallback) ----
    /** One check (every second in a call; tests call it directly). */
    fun micTick() {
        if (state != State.ON) return
        val probe = transport?.mic() ?: return
        userSpeakingCheck()
        val listening = !speaking && !responding && !toolBusy && !host.localSpeaking()
        // test 136 (option 2A, = web): only real proof he was heard (speech STOPPED, or words) — a
        // userSpeaking flag stuck on (speech_started with no stopped) no longer hides a dead mic
        val heard = micHeard
        micHeard = false
        val r = com.ainshop.app.rules.MicHealth.step(mic, com.ainshop.app.rules.MicHealth.Sample(clock(), listening, heard, probe.muted, probe.ended, probe.enabled, probe.level))
        if (r.status != micStatus) {
            micStatus = r.status
            card()
            if (r.status == "dead" || r.status == "restarting") host.onHeard(com.ainshop.app.rules.MicHealth.line("caption", host.appLang()))
        }
        when (r.action) {
            "restart" -> { val ok = runCatching { transport?.restartMic() ?: false }.getOrDefault(false); if (!ok) micFallback(r.reason) }
            "fallback" -> micFallback(r.reason)
        }
    }

    /** The live call cannot hear him: it ends (the mic is let go) and the phone's own listener carries on, with ONE plain line. */
    private fun micFallback(reason: String) {
        if (state != State.ON) return
        lastFail = "micSilent:$reason"
        teardown(gaveUp = false)
        host.onEnded("fail:micSilent", com.ainshop.app.rules.MicHealth.line(if (reason == "denied") "denied" else "fallback", host.appLang()))
    }

    // ---------------- events ----------------
    fun onEvent(ev: RealtimeEvent) {
        when (ev) {
            is RealtimeEvent.SpeechStarted -> {
                val now = clock()
                lastAct = now; userSpeaking = true; noteActivity()
                val phoneVoice = localGreet != null && host.localSpeaking()   // test 133 (web ai.js): the phone's own greeting sounding counts as her voice
                sp = Speech(ev.itemId, now, herVoice = speaking || phoneVoice || now - spokeEnd < 600, herTight = speaking || now - spokeEnd < 250, busy = speaking || responding || phoneVoice || now - spokeEnd < 2500)
                // test 136 (option 2A): speech STARTED is not proof the mic works (micHeard moves to speech stopped)
                if (sp?.herVoice != true) presenceSaid = false   // test 134: only HIS voice re-arms "I'm here"
                // talking over the phone's name greeting stops it at once — except a "speech" that begins
                // within 0.7 s of the greeting itself (that is the greeting's own sound through the speaker;
                // its words are then dropped as GreetEcho). test 136 (2C): only while it is really sounding.
                if (localGreet != null && phoneVoice && now - localGreetAt > LOCAL_ECHO_ONSET_MS) host.stopLocal()
                // apply-five item 2: on a headset (echo-cancelled line) his voice cuts her at once;
                // on the loudspeaker wait for his first words (her own sound could start this)
                if (speaking) {
                    val d = BargeIn.onSpeechStart(true, now - audioStartedAt, null, if (host.headsetRoute()) "full" else "guarded")
                    if (d.action == "cut") cutHer("speech-start")
                }
                card()
            }
            is RealtimeEvent.SpeechStopped -> { userSpeaking = false; silentSince = 0; micHeard = true; sp?.takeIf { it.item == ev.itemId }?.end = clock() }   // test 136 (2A): a whole stretch of speech = the mic works
            is RealtimeEvent.Committed -> {
                val id = ev.itemId
                gateJudge(id)   // Dec 24 (= web gateJudge on input_audio_buffer.committed)
                lateJobs[id]?.cancel()
                lateJobs[id] = scope.launch { delay(LATE_TRANSCRIPT_MS); if (id !in answered) noWords(id) }
            }
            is RealtimeEvent.TranscriptDone -> { lateJobs.remove(ev.itemId)?.cancel(); if (ev.text.isNotBlank()) micHeard = true; transcript(ev.itemId, ev.text) }
            is RealtimeEvent.TranscriptFailed -> noWords(ev.itemId)
            is RealtimeEvent.TranscriptDelta -> {
                // apply-five item 2: his first words over her cut her at once when they are clearly
                // his (a stop word, or a new word not in her line); her own words heard back never do
                val acc = (partials[ev.itemId] ?: "") + ev.delta
                partials[ev.itemId] = acc; while (partials.size > 20) partials.remove(partials.keys.first())
                if (speaking && ev.itemId !in answered) {
                    val d = BargeIn.onWords(true, acc, "$curSaid $lastSaid", false, sp?.takeIf { it.item == ev.itemId }?.herTight == true)
                    if (d.action == "cut") cutHer(if (d.hush) "hush" else "words")
                }
            }
            is RealtimeEvent.OutputItemAdded -> outItem = ev.itemId
            is RealtimeEvent.ResponseCreated -> { responding = true; curSaid = "" }
            is RealtimeEvent.AudioStarted -> {
                speaking = true; lastAct = clock(); audioStartedAt = clock(); greetHeard = true
                greetJob?.cancel(); resultsJob?.cancel(); noteActivity()
                if (answerCue) { answerCue = false; host.cue(Cue.ANSWER_READY) }
                card()
            }
            is RealtimeEvent.AudioStopped -> {
                speaking = false; lastAct = clock(); spokeEnd = clock(); silentSince = 0; outItem = null
                card()
                if (heldTurn != null) { releaseHeldTurn("she-stopped"); return }   // test 133: what he said over her is answered now
                flushSoon()
            }
            is RealtimeEvent.SaidDelta -> curSaid += ev.delta
            is RealtimeEvent.SaidDone -> if (ev.text.isNotBlank()) {
                lastSaid = ev.text; saidAt = clock()
                herLines.add(EchoGuard.SpokenLine(ev.text, clock())); while (herLines.size > 8) herLines.removeAt(0)
                host.onSaid(ev.text)
            }
            is RealtimeEvent.ResponseDone -> responseDone(ev)
            is RealtimeEvent.Error -> {
                if (Regex("insufficient_quota|invalid_api_key").containsMatchIn(ev.code)) fail("unavailable", ev.code)
                else if (ev.code == "session_expired") fail("timeUp", ev.code)
            }
            is RealtimeEvent.Other -> {}
        }
    }

    private fun herRecentLines(): List<EchoGuard.SpokenLine> {
        val l = ArrayList(herLines)
        if (curSaid.isNotBlank()) l.add(EchoGuard.SpokenLine(curSaid, clock()))
        localGreet?.let { l.add(EchoGuard.SpokenLine(it, localGreetAt)) }
        return l.sortedBy { it.at }   // test 139: newest last (the answer boundary reads her newest line)
    }

    /** One finished sentence from him: the phone decides first (LiveTurns), then maybe the model. */
    fun transcript(itemId: String, said: String) {
        if (state != State.ON || itemId in answered) return
        answered.add(itemId)
        lastAct = clock()
        val now = clock()
        // Phase 2 (Dec 22): an unfinished piece held a moment ago joins these words —
        // unless these words are her own echo / noise (those are dropped as before).
        var text = said
        heldFrag?.let { h ->
            val probe = LiveTurns.route(turnCtx(itemId, said, now), host.voiceMode)
            if (probe !is TurnDecision.Drop && probe != TurnDecision.GreetEcho) {
                heldFrag = null; fragJob?.cancel()
                if (now - h.at <= (if (h.asked) 20_000L else WholeItem.HOLD_MS + 4_000L)) text = WholeItem.merge(h.text, said)
            }
        }
        // Dec 24 noise clean (= web gateDrop, the part for a stretch NOT under her voice; under her voice the
        // test-133 BargeIn / holdTurn rules run as before): a cough + a word or two is dropped, a TV-like
        // stretch is answered with the "maybe a TV" caution so the AI can call ignore_sound.
        // test 136 (7B): his answer to the name read-back — before the noise gate (a lone "yes" is never noise here, = web exemption)
        if (pendingName != null && !speaking && nameConfirmTurn(itemId, text)) return
        // test 137 (= web onTranscript after nameTurn): his own words first — the success flag / corrections, then his word list
        val heardRaw = text
        this.heardRaw = heardRaw to now
        runCatching { host.liveHeard(heardRaw, lastSaid, now - spokeEnd) }
        text = ownFirst(text)
        // test 137 round 2: accent help on/off/its yes/status/"what words have you learned" — done on the phone, she only says the line
        val phoneLine = runCatching { host.livePhoneCommand(heardRaw) }.getOrNull()
        if (!phoneLine.isNullOrBlank()) {
            hush()
            host.onHeard(heardRaw.trim().take(60))
            sysSay("[The person said \"" + heardRaw.trim().take(60).replace("\"", "'") + "\". The app already did it on the phone. Say only this, in the language of the voice: \"" + phoneLine.replace("\"", "'").take(600) + "\" Nothing else, no question unless the line asks one.]")
            return
        }
        if (!speaking) {
            when (gateTurn(itemId, text)) {
                "drop" -> { gateMap.remove(itemId); send(LiveMessages.itemDelete(itemId)); return }
                "caution" -> cautionText = text.trim()
            }
        }
        val d0 = LiveTurns.route(turnCtx(itemId, text, now), host.voiceMode)
        // test 136 (5B, = web heldRepeatTurn): his answer to the phone's own "X — right?" — resolved on the phone
        // (after the name / buy / which-kind answers, the voice commands and "stop", like the web order)
        if (heldRepeat != null && (d0 is TurnDecision.ToModel || d0 is TurnDecision.SmallTalk) && heldRepeatTurn(text)) return
        if (d0 is TurnDecision.ToModel && WholeItem.isFragment(text)) { holdFragment(itemId, text); return }
        if (d0 is TurnDecision.ToModel) tools.newRequest()   // test 138 (Rule 4, = web userTurn): a new request starts its own search count
        routeAndAct(itemId, text, now, d0)
    }

    // ---- test 136 (option 5B, = web ai.js repeatTurn / heldRepeatTurn) ----
    private data class HeldRepeat(val text: String, val at: Long)
    private var heldRepeat: HeldRepeat? = null
    /** Tests / diagnostics: the words the phone read back and waits on (null = none). */
    val heldRepeatText: String? get() = heldRepeat?.text
    /** A short / garbled sentence: the PHONE reads it back and holds it (like turn-by-turn); she does not search yet. */
    private fun repeatTurn(text: String): Boolean {
        // test 137: readback off (the default with the learning layer) = no phone "X — right?"; garbled words only add a note for her
        if (host.learnFlag("readback") == false) {
            if (RepeatBack.needsRepeatBackLive(text)) garbled = text.trim()
            return false
        }
        if (!RepeatBack.needsRepeatBack(text)) return false
        val line = RepeatBack.repeatLine(text)
        hush()
        heldRepeat = HeldRepeat(text.trim(), clock())
        sysSay("[The words came through garbled or cut off. Say only this, in the language of the voice: \"" + line.replace("\"", "'") +
            "\" Then stop and wait. The app itself takes their yes or no; do not search yet.]")
        return true
    }
    /** yes = search the held words (tool_choice search_products), no = "say it again", a missing word merges in, anything else = a fresh request. */
    private fun heldRepeatTurn(text: String): Boolean {
        val h = heldRepeat ?: return false
        if (clock() - h.at > HELD_REPEAT_MS) { heldRepeat = null; return false }
        val yn = YesNoAny.answer(text, host.appLang())
        val rr = when {
            yn == "yes" || EchoGuard.bareAck(text) -> RepeatBack.Answer(search = h.text)
            yn == "no" -> RepeatBack.Answer(again = true)
            else -> RepeatBack.resolveRepeatAnswer(text, h.text)
        }
        if (rr == null) { heldRepeat = null; return false }   // a fresh request: the normal path
        heldRepeat = null
        host.onHeard(text.trim().take(60))
        hush()
        if (rr.again) { sysSay("[Say only this, in the language of the voice: \"Okay, say it again.\" Nothing else, no question.]"); return true }
        val q = rr.search.orEmpty().replace("\"", "'").take(200)
        noteTurn(q)
        send(LiveMessages.systemText("[The person confirmed the words \"$q\". Search for them now: call search_products with that query. Do not ask anything first and do not repeat it back.]"))
        send(LiveMessages.responseTool("search_products"))
        return true
    }
    // ---- test 137 (= web ai.js ownFirst / liveObserve / st.garbled) ----
    private data class OwnFixed(val text: String, val raw: String, val shared: Boolean)
    private var ownFixed: OwnFixed? = null
    private var garbled: String? = null
    private var heardRaw: Pair<String, Long>? = null
    private fun ownFirst(text: String): String {
        if (text.isBlank() || host.learnFlag("ownfirst") == false) return text
        val r = runCatching { host.liveOwnFix(text) }.getOrNull() ?: return text
        if (r.changes.isEmpty() || r.text.isBlank()) return text
        ownFixed = OwnFixed(r.text.trim(), text, r.changes.any { it.kind == "shared" })
        return r.text
    }
    private fun liveObserve(query: String) {
        val h = heardRaw ?: return
        if (query.isBlank() || clock() - h.second > 60_000) return
        runCatching { host.liveObserve(h.first, query) }
    }
    /** Tests / diagnostics: the garbled-words note is waiting for the next words to her. */
    val garbledText: String? get() = garbled

    /** His words for her: the phone's read-back first when they came through garbled (= web onTranscript order), else to her. */
    private fun answerTurn(text: String) { if (!repeatTurn(text)) toModel(text) }

    // ---- test 136 (option 7B, = web ai.js askNameBack / nameConfirmTurn) ----
    private data class PendingName(val name: String, val at: Long, val recheck: Boolean = false)
    private var pendingName: PendingName? = null
    /** The heard name is put on the screen (TalkBack reads it) and she asks, without the name, whether it is right. */
    private fun askNameBack(nm: String) {
        expectingName = false
        pendingName = PendingName(nm, clock())
        val lang = host.appLang()
        host.onHeard(NameGreeting.confirmScreenLine(lang, nm))
        sysSay(LiveMessages.sayOnly(NameGreeting.confirmLineNoName(lang)))
    }
    private fun nameConfirmTurn(itemId: String, text: String): Boolean {
        val p = pendingName ?: return false
        if (clock() - p.at > NAME_CONFIRM_MS) { pendingName = null; return false }
        val a = NameGreeting.answerConfirm(text)
        val c2 = if (a == null) NameGreeting.classify(text, expecting = true) else null
        if (a == null && c2?.kind != "set") { pendingName = null; return false }   // not an answer: nothing saved, his words run as usual
        send(LiveMessages.itemDelete(itemId))   // the name words never stay with the model
        hush(); host.onHeard(text.trim().take(80))
        when {
            a == "yes" && p.recheck -> { pendingName = null; host.confirmName(); sysSay("[The person confirmed their name is still the same. Say only this, in the language of the voice: \"Thanks. What are you looking for today?\" Nothing else.]") }   // test 138
            a == "yes" -> { pendingName = null; host.saveName(p.name); sysSay("[The person confirmed their name. It is saved on this phone only — never repeat it, never send it anywhere. Say only this, in the language of the voice: \"Thanks — got it.\" Nothing else, no question.]") }
            a == "no" -> { pendingName = null; expectingName = true; sysSay("[The name was wrong and is not saved. Ask, in one short sentence in the language of the voice, what name to use. Nothing else.]") }
            else -> askNameBack(c2?.name.orEmpty())
        }
        return true
    }

    // ---- phase 2: the whole sentence (WholeItem = web wholeitem.js) ----
    private data class Held(val text: String, var at: Long, var asked: Boolean = false)
    private var heldFrag: Held? = null
    private var fragJob: Job? = null
    /** His whole recent sentence (pieces joined), for the which-kind answer. */
    fun sentence(): String = WholeItem.sentenceOf(userTurns.map { WholeItem.Turn(it.first, it.second) }, clock())
    /** A search query that is only part of his sentence -> the whole sentence. */
    fun wholeQuery(q: String): String = WholeItem.wholeQuery(q, userTurns.map { WholeItem.Turn(it.first, it.second) }, clock())
    private fun holdFragment(itemId: String, text: String) {
        host.onHeard(text.trim().take(80))
        if (responding) send(LiveMessages.RESPONSE_CANCEL)
        val h = Held(text.trim(), clock())
        heldFrag = h
        fragJob?.cancel()
        fragJob = scope.launch {
            delay(WholeItem.HOLD_MS)
            if (heldFrag !== h || state != State.ON) return@launch
            h.asked = true; h.at = clock()
            sysSay("[Only part of a sentence was heard. Say only this, in the language of the voice: \"" + WholeItem.fragmentAsk(h.text).replace("\"", "'") + "\" Then stop and wait. Do not search yet.]")
        }
    }

    private fun turnCtx(itemId: String, text: String, now: Long): TurnContext {
        val s = sp?.takeIf { it.item == itemId }
        val onHer = s?.herVoice ?: (speaking || now - spokeEnd < 2500)
        val tight = s?.herTight ?: (speaking || now - spokeEnd < 1500)
        // test 139 (R1, = web ai.js selfEcho): her echo tail — started ≤2.5 s after her voice stopped; none on a headset
        val tail = com.ainshop.app.rules.EchoGuard.ECHO_TAIL_MS
        val near = onHer || (!host.headsetRoute() && spokeEnd > 0 && (if (s != null) s.at - spokeEnd in 0 until tail else now - spokeEnd < 2500 + tail))
        return TurnContext(
            text = text, now = now, onHer = onHer, tight = tight, near = near, herLines = herRecentLines(),
            localGreet = localGreet?.takeIf { now - localGreetAt < 15_000 },
            expectingName = expectingName, pendingBuy = host.pendingBuy, pendingClarify = host.pendingClarify,
            herBusy = (s?.busy ?: false) || speaking || responding,
            // test 136 (5B, = web herYesNo): "X — right?" / "Yes. Right?" is an echo tag, not a yes/no
            // question — a bare yes to it is small talk, never forwarded to her
            herAskedYesNo = LiveTurns.isQuestion(lastSaid) && !RepeatBack.echoTag(lastSaid) && now - spokeEnd < 20_000,
            resultCount = host.results().size, currentIndex = host.currentIndex(),
            sttPrompt = cfg.sttPrompt, appLang = host.appLang(), liveOn = true,
            heldRepeat = heldRepeat != null,
        )
    }

    private fun routeAndAct(itemId: String, text: String, now: Long, decided: TurnDecision) {
        val d = decided
        lastDecision = d
        if (d.real) {
            if (d !is TurnDecision.Buy) host.pendingBuy = null
            if (d !is TurnDecision.Clarify && d !is TurnDecision.Name) { if (host.pendingClarify != null && d is TurnDecision.ToModel) host.pendingClarify = null }
            if (expectingName && d !is TurnDecision.Name) expectingName = false
            host.onHeard(text.trim().take(80))
            // test 133: his real words over the phone's own greeting stop it (web: realNewWords → cancelLocalGreet)
            if (localGreet != null && host.localSpeaking() && BargeIn.newWords(text, localGreet).isNotEmpty()) host.stopLocal()
        }
        act(itemId, text, d)
    }

    var lastDecision: TurnDecision? = null; private set

    /** Apply-five item 2: cancel + flush + truncate her turn to what he heard; she listens at once. */
    private fun cutHer(why: String) {
        val played = if (audioStartedAt > 0) clock() - audioStartedAt else null
        BargeIn.cutMessages(responding, outItem, played).forEach { send(it) }
        speaking = false; responding = false; outItem = null
        nudgeJob?.cancel()
        host.interrupted()
        card()
    }

    private fun hush() {
        if (responding) send(LiveMessages.RESPONSE_CANCEL)
        send(LiveMessages.AUDIO_CLEAR)
        speaking = false; responding = false
        nudgeJob?.cancel()
    }

    private fun act(itemId: String, text: String, d: TurnDecision) {
        val lang = host.appLang()
        when (d) {
            is TurnDecision.Drop -> send(LiveMessages.itemDelete(itemId))   // noise / her own voice leaves the conversation
            TurnDecision.GreetEcho -> { send(LiveMessages.itemDelete(itemId)); localGreet = null }
            is TurnDecision.Name -> {
                send(LiveMessages.itemDelete(itemId))   // the name words never stay with the model
                hush(); host.stopLocal()
                when (d.kind) {
                    // test 136 (option 7B, = web askNameBack): read back first, saved only after his yes
                    "set" -> askNameBack(d.name.orEmpty())
                    "skip" -> { expectingName = false; host.skipName(); sysSay("[The person would rather not say their name. Say only this, in the language of the voice: \"No problem.\" Nothing else, no question.]") }
                    "clear" -> { host.clearName(); sysSay("[The person asked you to forget their name. It is forgotten on this phone. Say only this, in the language of the voice: \"Done — I forgot your name.\" Nothing else, no question.]") }
                    "change" -> { expectingName = true; sysSay("[The person wants to change the name you call them. Ask, in one short sentence in the language of the voice, what name to use now. Nothing else.]") }
                    // test 136 (1D, = web): no phone voice in a call — the name goes to the screen / TalkBack, the live voice says where
                    // test 138 (Rule 5, = web): one name source — the name on the screen is the name she says
                    "ask" -> {
                        val nm = host.userName()?.let { NameGreeting.cleanName(it) ?: it }
                        if (!nm.isNullOrBlank()) host.onHeard(NameGreeting.whatIsLine(lang, nm))
                        sysSay(LiveMessages.sayOnly(NameGreeting.whatIsLine(lang, nm)))
                    }
                }
            }
            is TurnDecision.Buy -> {
                val pb = host.pendingBuy
                host.pendingBuy = null
                hush()
                if (d.answer == "opened" && pb != null) {
                    val store = pb.item.store.ifBlank { "the store" }
                    sayLine("Opening $store now. You pay the store on its own page — I never see your card. Please check the final price and size there.")
                    // the store opens in Chrome once she has said it (the call ends: the mic can't stay open behind Chrome)
                    afterSpeech { stop("store"); host.openStore(pb.n - 1) }
                } else sayLine(StoreGate.DECLINED_LINE)
            }
            is TurnDecision.Clarify -> {
                hush()
                val r = d.result
                when {
                    r.cancel -> { host.pendingClarify = null; sayLine("Okay, forget that.") }
                    r.meta == "repeat" -> {
                        host.pendingClarify?.let { host.pendingClarify = it.copy(repeats = it.repeats + 1, at = clock()) }
                        sayLine(r.say ?: ClarifyResolver.optionsLine(host.pendingClarify?.options.orEmpty()))
                    }
                    r.resolved != null -> { noteTurn(text); phoneTool("answer_pending", text) { tools.answerPending(text) } }
                    r.reask -> sayLine(host.pendingClarify?.question?.ifBlank { null } ?: ClarifyResolver.questionLine(host.pendingClarify?.item.orEmpty(), host.pendingClarify?.options.orEmpty()))
                }
            }
            is TurnDecision.VoiceCmd -> {
                hush()
                sayLine(d.said.line)
                if (d.said.endLiveCall) afterSpeech(maxWaitMs = 9_000) { stop("cheaper") }
            }
            TurnDecision.Trace -> {
                hush()
                host.phoneTrace(text, "call")?.let { sayLine(it) }
            }
            TurnDecision.Stop -> {
                hush()
                send(LiveMessages.systemText("[The person said \"" + text.trim().take(40).replace("\"", "'") + "\": the app stopped you at once. Say nothing now; wait for what they say next. Do not repeat what you were saying unless they ask.]"))
            }
            is TurnDecision.BuyAsk -> {
                hush()
                val line = tools.readBack(d.n)
                if (line == null) sayLine("I have ${host.results().size} results. Say buy and a number from 1 to ${host.results().size}.")
                else sysSay("[The person wants to buy item ${d.n}. The phone holds the read-back. Say exactly this, in the language of the voice, then stop and wait — the phone hears their yes or no: \"" + line.replace("\"", "'") + "\"]")
            }
            is TurnDecision.SmallTalk -> {
                hush()
                if (clock() - smallAt < 6_000) return   // never nag: heard, nothing said
                smallAt = clock()
                val name = host.userName()
                // test 136 (1D, = web smallTalkTurn): never the phone's voice in a call — the live voice, WITHOUT the name
                if (!name.isNullOrBlank()) sysSay("[The person only said hello / yes, with no request. Say only this, in the language of the voice: \"" + EchoGuard.smallTalkReply(d.kind, host.results().isNotEmpty(), null, lang).replace("\"", "'") + "\" Nothing else, call no tool.]")
                else sysSay("[The person only said hello / yes, with no request. Say only this, in the language of the voice: \"" + EchoGuard.smallTalkReply(d.kind, host.results().isNotEmpty(), null, "en").replace("\"", "'") + "\" Nothing else, call no tool.]")
            }
            is TurnDecision.ToModel -> {
                // test 133 (Nati's test-132 video: "flip flops" said over her greeting on the loudspeaker
                // never reached the search). His words while her voice still plays: a clear new request
                // cuts her and is answered now; anything else is HELD and answered the moment she stops
                // (cut after HOLD_MAX_MS) — never dropped, never stacked on top of her.
                if (speaking) {
                    val dw = BargeIn.onWords(true, text, "$curSaid $lastSaid ${localGreet ?: ""}", true, sp?.takeIf { it.item == itemId }?.herTight == true)
                    if (dw.action == "cut") cutHer("far-words")
                    else { holdTurn(itemId, text); return }
                }
                answerTurn(text)   // test 136 (5B): a garbled sentence is read back by the phone first
            }
        }
    }

    private fun toModel(text: String) {
        noteTurn(text)
        val caution = cautionText != null && cautionText == text.trim()
        cautionText = null
        // test 137: his word list already fixed these words (ofx) / the written words look garbled (gbl) — notes for her, no read-back
        val t0 = text.trim()
        val ofx = ownFixed?.takeIf { it.text == t0 }; ownFixed = null
        val gbl = if (garbled != null && garbled == t0) LiveMessages.GARBLED_NOTE else ""; garbled = null
        val extra = (if (ofx != null) LiveMessages.ownFixedNote(ofx.raw, ofx.shared) else "") + gbl
        send(LiveMessages.systemText(LiveMessages.latestWords(text, host.langName(), caution, extra)))
        if (responding) send(LiveMessages.RESPONSE_CANCEL)
        send(LiveMessages.responseCreate())
    }

    // ---- test 133: never lose a request (web ai.js holdTurn / releaseHeldTurn) ----
    private fun holdTurn(itemId: String, text: String) {
        val h = HeldTurn(itemId, text, clock())
        heldTurn = h
        heldJob?.cancel()
        heldJob = scope.launch {
            delay(HOLD_MAX_MS)
            if (heldTurn !== h || state != State.ON) return@launch
            if (speaking || responding) cutHer("held-timeout")
            releaseHeldTurn("timeout")
        }
    }

    private fun releaseHeldTurn(why: String): Boolean {
        val h = heldTurn ?: return false
        if (state != State.ON) return false
        if (speaking && why != "timeout") return false
        heldTurn = null; heldJob?.cancel()
        answerTurn(h.text)   // test 136 (5B): = web (a held turn replays the whole order, read-back included)
        return true
    }

    /** Tests / diagnostics: the words held while she talks (null = none). */
    val heldText: String? get() = heldTurn?.text

    private fun noteTurn(text: String) {
        userTurns.add(text to clock())
        while (userTurns.size > 4) userTurns.removeAt(0)
    }

    /** The search guard's view of what he really said (LiveGuards.searchAllowed). */
    private fun guard(query: String): LiveGuards.Verdict {
        val now = clock()
        val recent = userTurns.filter { now - it.second < 180_000 }
        val ctx = ArrayList<String>()
        host.pendingClarify?.let { ctx.add(it.item); ctx.addAll(it.options) }
        host.results().take(10).forEach { ctx.add(it.title) }
        val last = recent.lastOrNull()?.first
        if (last != null && (EchoGuard.bareAck(last) || Regex("\\b(that|it|those|them|this|one)\\b", RegexOption.IGNORE_CASE).containsMatchIn(last))) ctx.addAll(herLines.takeLast(2).map { it.text })
        return LiveGuards.searchAllowed(query, recent.map { it.first }, recent.lastOrNull()?.second ?: 0L, now, ctx)
    }

    // ---- Dec 24 noise clean: the gate (rules/NoiseGate = web noisegate.js) ----
    private fun gateJudge(itemId: String) {
        val tr = transport ?: return
        val s = sp?.takeIf { it.item == itemId }
        val now = clock()
        val g = runCatching { tr.gate((s?.at ?: (now - 1500)) - 700, now) }.getOrNull() ?: return
        gateMap[itemId] = g; while (gateMap.size > 20) gateMap.remove(gateMap.keys.first())
    }
    /** "ok" | "caution" | "drop" for his finished words (NoiseGate.turnVerdict, same rule as the web). */
    private fun gateTurn(itemId: String, text: String): String {
        val g = gateMap[itemId] ?: return "ok"
        val her = "$curSaid $lastSaid ${localGreet ?: ""}"
        val fresh = !BargeIn.isEchoOf(text, her) && BargeIn.freshWords(text, her).isNotEmpty()   // test 145 (= ai.js realNewWords)
        val s = sp?.takeIf { it.item == itemId }
        val asked = Regex("[?？؟]$").containsMatchIn(lastSaid.trim()) && clock() - spokeEnd < 20_000
        val n = text.trim().split(Regex("\\s+")).count { it.isNotEmpty() }
        val cjk = Regex("[\\u3040-\\u30ff\\u3400-\\u9fff\\uac00-\\ud7af]").containsMatchIn(text)
        return com.ainshop.app.rules.NoiseGate.turnVerdict(g.verdict, n, fresh, s?.busy == true, asked, false, cjk, text.trim().length)
    }
    /** Tests / diagnostics: the gate verdict stored for a stretch. */
    fun gateOf(itemId: String): com.ainshop.app.rules.NoiseGate.Result? = gateMap[itemId]

    /** The words never came: act only on a real stretch of speech. */
    private fun noWords(itemId: String) {
        if (state != State.ON || itemId in answered) return
        answered.add(itemId)
        val s = sp?.takeIf { it.item == itemId }
        val ms = s?.end?.let { it - s.at }
        if (ms == null || ms < 900) { send(LiveMessages.itemDelete(itemId)); return }
        // Dec 24 (= web noWords): no words and no clear voice (gate noise / far) -> nothing happens
        if (gateMap[itemId]?.verdict.let { it == "noise" || it == "far" }) { send(LiveMessages.itemDelete(itemId)); return }
        send(LiveMessages.systemText("[The words could not be written down. Do NOT search or act. Only ask them, in one short sentence, to say it again.]"))
        if (responding) send(LiveMessages.RESPONSE_CANCEL)
        send(LiveMessages.responseCreate())
    }

    // ---------------- tools ----------------
    private fun responseDone(ev: RealtimeEvent.ResponseDone) {
        responding = false; lastAct = clock()
        if (heldTurn != null && !speaking) scope.launch { if (!speaking && !responding) releaseHeldTurn("response-done") }   // test 133: an answer with no audio ended
        if (ev.status == "failed" && ev.errorCode != null && Regex("insufficient_quota|billing").containsMatchIn(ev.errorCode)) { fail("noCredit", ev.errorCode); return }
        var calls = ev.calls
        if (calls.any { it.name == "ignore_sound" }) {
            calls.filter { it.name == "ignore_sound" }.forEach { send(LiveMessages.functionOutput(it.callId, JsonObject().apply { addProperty("ok", true); addProperty("ignored", true) })) }
            calls = calls.filter { it.name != "ignore_sound" }
            if (calls.isEmpty()) { if (speaking) send(LiveMessages.AUDIO_CLEAR); flushSoon(); return }
        }
        if (calls.isEmpty()) { flushSoon(); return }
        handleCalls(calls)
    }

    private fun handleCalls(calls: List<FunctionCall>) {
        toolBusy = true; card()
        val spokeBefore = curSaid.isNotBlank() || speaking
        if (calls.any { it.name == "search_products" }) {
            nudgeJob?.cancel()
            nudgeJob = scope.launch { delay(NUDGE_MS); if (state == State.ON && toolBusy && !speaking && !responding && !userSpeaking) send(LiveMessages.nudge("Still checking the stores — one moment.")) }
            if (!spokeBefore) send(LiveMessages.nudge("Looking now."))
        }
        scope.launch {
            var end = false
            var silentLine: String? = null
            var results = false
            for (c in calls) {
                if (c.name == "search_products") { liveObserve(runCatching { c.args().str("query").orEmpty() }.getOrDefault("")); searchAt = clock(); searching++ }   // test 137 silent learning; test 138 (Rule 1)
                val r = try { tools.run(c.name, c.args()) } catch (e: Exception) {
                    ToolResult(JsonObject().apply { addProperty("error", "failed"); if (c.name == "search_products") addProperty("say_if_silent", "The search didn't work right now. Please try again.") })
                }
                if (c.name == "search_products") { searching = maxOf(0, searching - 1); if (saidAt <= searchAt) host.clearCaption() }   // test 138 (Rule 1): her line from before the search is stale now
                if (state != State.ON) return@launch
                send(LiveMessages.functionOutput(c.callId, r.output))
                if (r.endCall) end = true
                if (r.resultsReady) results = true
                if (c.name == "search_products" || c.name == "answer_pending") r.output.str("say_if_silent")?.let { silentLine = it }
            }
            toolBusy = false; nudgeJob?.cancel(); card()
            if (results) host.cue(Cue.RESULTS_READY)
            answerCue = true
            silentLine?.let { resultsWatchdog(it) }
            if (end) afterSpeech { stop("user") }
            send(LiveMessages.responseCreate())
        }
    }

    /** A tool the phone runs itself (the which-kind answer it heard): the result goes to her to read. */
    private fun phoneTool(name: String, text: String, run: suspend () -> ToolResult) {
        toolBusy = true; card()
        scope.launch {
            val r = try { run() } catch (e: Exception) { ToolResult(JsonObject().apply { addProperty("error", "failed"); addProperty("say_if_silent", "The search didn't work right now. Please try again.") }) }
            if (state != State.ON) return@launch
            toolBusy = false; card()
            if (r.resultsReady) host.cue(Cue.RESULTS_READY)
            answerCue = true
            r.output.str("say_if_silent")?.let { resultsWatchdog(it) }
            sysSay("[The person answered the open question: \"" + text.trim().take(80).replace("\"", "'") + "\". The app already did it ($name) — the result: " + gson.toJson(r.output) +
                ". Say it now as in READING RESULTS (or ask the question in it exactly), in the language of the voice, no sentence before. Do not call any tool for this.]")
        }
    }

    /** 6-second fallback: if her voice does not start after a search answer, the phone says it itself (never invented — composed from the answer). */
    // test 138 (Rule 1, = web ai.js unreadResults / handOff)
    private var searchAt = 0L
    private var saidAt = 0L
    private var searching = 0
    private var unreadLine: String? = null
    private var unreadArmedAt = 0L
    private fun unreadResults(): String? = unreadLine?.takeIf { resultsJob?.isActive == true && audioStartedAt == unreadArmedAt }
    /** The line the phone speaks when the call ends: unread results are read by the phone (the call is over — one voice at a time still holds), or one honest line when he ended it himself. */
    private fun handOffLine(why: String, unread: String?, inFlight: Boolean): String? = when {
        unread != null && (why == "user" || why == "hidden") -> "The conversation ended. The results are on the screen."
        unread != null -> "The conversation ended before I read the results. $unread"
        inFlight -> "The conversation ended. I'll read the results when they arrive."
        else -> null
    }
    private fun resultsWatchdog(line: String) {
        resultsJob?.cancel()
        val armed = audioStartedAt
        unreadLine = line; unreadArmedAt = armed
        resultsJob = scope.launch {
            delay(RESULTS_WATCHDOG_MS)
            if (state != State.ON || speaking || userSpeaking || audioStartedAt != armed) return@launch
            unreadLine = null
            if (responding) send(LiveMessages.RESPONSE_CANCEL)
            // test 136 (1D, = web resultsWatchdog): the live voice is asked once more to say it exactly — never the phone voice over the call's mic
            host.onHeard(line.take(200))
            sysSay(LiveMessages.sayOnly(line))
            noteActivity()
        }
    }

    private fun afterSpeech(maxWaitMs: Long = 12_000, fn: () -> Unit) {
        pendingAfterSpeech = fn
        val t0 = clock()
        flushJob?.cancel()
        flushJob = scope.launch {
            delay(1_200)   // let her start
            while (isActive && (speaking || responding) && clock() - t0 < maxWaitMs) delay(200)
            runPending()
        }
    }

    private fun flushSoon() {
        if (pendingAfterSpeech == null) return
        flushJob?.cancel()
        flushJob = scope.launch { delay(400); if (!speaking && !responding) runPending() else flushSoon() }
    }

    private fun runPending() { val f = pendingAfterSpeech ?: return; pendingAfterSpeech = null; f() }

    // ---------------- end ----------------
    /** The connection dropped mid-call: try once more, quietly; then the cheaper voice. */
    private fun lost(detail: String) {
        if (state == State.CONNECTING) { fail(if (host.online()) "unavailable" else "offline", detail); return }
        if (state != State.ON) return
        if (reconnects >= 1 || !host.online()) { fail(if (host.online()) "unavailable" else "offline", detail); return }
        reconnects++
        closeTransport(gaveUp = false)
        dcOpen = false
        localSay("One moment — reconnecting.")
        connect(++tok, reconnect = true)
    }

    private fun closeTransport(gaveUp: Boolean) {
        callId?.let { host.postJson(cfg.endPath, LiveSession.endBody(it, gaveUp)) }
        callId = null
        runCatching { transport?.close() }
        transport = null
    }

    private fun teardown(gaveUp: Boolean) {
        tok++
        jobs.forEach { it.cancel() }; jobs.clear()
        greetJob?.cancel(); resultsJob?.cancel(); nudgeJob?.cancel(); flushJob?.cancel(); fragJob?.cancel(); heldFrag = null
        heldJob?.cancel(); heldTurn = null   // test 133
        lateJobs.values.forEach { it.cancel() }; lateJobs.clear()
        closeTransport(gaveUp)
        val wasOn = state != State.OFF
        state = State.OFF
        speaking = false; responding = false; toolBusy = false; userSpeaking = false; dcOpen = false
        expectingName = false; localGreet = null; answered.clear(); reconnects = 0
        pendingName = null; greetNameless = false; heldRepeat = null   // test 136
        garbled = null; ownFixed = null; heardRaw = null   // test 137
        micStatus = "ok"; micHeard = false; presenceSaid = false; silentSince = 0   // test 134: the next call starts fresh
        if (wasOn) host.cue(Cue.LISTEN_STOP)   // low beep + buzz: not listening any more
        card()
    }

    /** A normal end (tap, goodbye, idle, time, store, cheaper chosen). */
    fun stop(why: String) {
        if (!active) return
        val gaveUp = state == State.CONNECTING
        val unread = unreadResults(); val inFlight = searching > 0   // test 138 (Rule 1)
        pendingAfterSpeech = null
        teardown(gaveUp)
        host.clearCaption()
        val base = when (why) {
            "time" -> "The conversation reached its time limit. Tap to talk again."
            "idle" -> "I stopped listening because it was quiet. Tap Talk when you need me."
            "limit-day" -> null   // the fall-back line was already said by her
            else -> null
        }
        val hand = handOffLine(why, unread, inFlight)
        unreadLine = null; searching = 0
        host.onEnded(why, listOfNotNull(hand, base).joinToString(" ").ifBlank { null })
    }
    /** Test 138 (Rules 1 + 6, = web stopAfterSentence): the time limit waits for the end of her sentence (at most 12 s). */
    fun stopAfterSentence(why: String) {
        if (!active) return
        val t0 = clock()
        scope.launch {
            while (isActive && state == State.ON && (speaking || responding) && clock() - t0 < 12_000) delay(300)
            if (state == State.ON) stop(why)
        }
    }

    /** Any failure: one plain spoken line, then the cheaper voice. Never a crash, never silence. */
    fun fail(key: String, detail: String) {
        lastFail = "$key:$detail"
        val unread0 = unreadResults(); val inFlight0 = searching > 0   // test 138 (Rule 1)
        teardown(gaveUp = state == State.CONNECTING)
        host.clearCaption()
        val hand0 = handOffLine("fail", unread0, inFlight0); unreadLine = null; searching = 0
        val lang = host.appLang()
        var msg = when (key) {
            "offline" -> "No internet connection."
            "mic" -> "I need the microphone. Please allow it in your phone settings and try again."
            "busy" -> "Many people are talking to AIN Shop right now. Please try again in a minute."
            "limit" -> "You have reached today's limit for this phone. Please come back tomorrow."
            "noCredit" -> "The assistant is not available right now."
            "timeUp" -> "The conversation reached its time limit. Tap to talk again."
            else -> "The voice assistant is not available right now. Please try again in a minute."
        }
        if (key == "limit" || key == "noCredit") host.voiceMode.onLimit(lang)?.let { msg = it }
        else if (key != "mic" && key != "timeUp") msg += " I'll answer in the phone's own voice for now."   // Dec 24 ONE mode wording (the safety net)
        host.onEnded("fail:$key", if (hand0 != null) "$hand0 $msg" else msg)
    }

    var lastFail: String? = null; private set

    companion object {
        const val CONNECT_MS = 20_000L
        const val GREET_WATCHDOG_MS = 5_000L
        const val RESULTS_WATCHDOG_MS = 6_000L
        const val NUDGE_MS = 4_000L
        const val PRESENCE_MS = 8_000L
        const val PRESENCE_LINE = "I'm here — what are we looking for?"
        /** test 134: how often the microphone's health is checked in a call. */
        const val MIC_TICK_MS = 1_000L
        const val LATE_TRANSCRIPT_MS = 2_500L
        const val LOCAL_ECHO_ONSET_MS = 700L
        const val USER_SPEAKING_MAX_MS = 15_000L   // test 136 (2B, = web ai.js)
        const val NAME_CONFIRM_MS = 60_000L        // test 136 (7B, = web ai.js)
        const val HELD_REPEAT_MS = 30_000L         // test 136 (5B, = web ai.js): the phone's own "X — right?" waits this long
        /** test 133 (web ai.js HOLD_MAX_MS): words held while she talks wait at most this long, then she is cut. */
        const val HOLD_MAX_MS = 8_000L
    }
}

/** Dec 24 memory: swap the built-in "not said yes" MEMORY section for his saved one (only when consent is on). */
fun withMemory(instructions: String, rule: String): String {
    if (rule.isBlank()) return instructions
    val off = com.ainshop.app.rules.ProfileMemory.aiRule(null, null)
    return if (instructions.contains(off)) instructions.replace(off, rule) else instructions + "\n\n" + rule
}

