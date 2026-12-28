package com.ainshop.app.voice

import android.content.Context
import android.content.Intent
import android.media.AudioAttributes
import android.os.Build
import android.os.Bundle
import android.speech.RecognitionListener
import android.speech.RecognizerIntent
import android.speech.SpeechRecognizer
import android.speech.tts.TextToSpeech
import android.speech.tts.UtteranceProgressListener
import com.ainshop.app.data.Languages
import com.ainshop.app.data.ResponseSpeed
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.launch
import java.util.Locale
import java.util.UUID

// AIN Shop — the voice: hearing and speaking, on the phone.
// Hearing: Android's own speech recognition, preferring on-device
// (EXTRA_PREFER_OFFLINE) so the voice does not have to leave the phone
// and thousands of people can listen at once without one key being the
// bottleneck. Whisper on the phone (WhisperFallback) is the backup for
// languages the phone's own hearing doesn't cover.
// Speaking: Android TextToSpeech in the chosen language. No recording is
// kept; nothing is sent to a server except typed query text.

class SpeechEngine(private val context: Context) {

    private var tts: TextToSpeech? = null
    private var ttsReady = false
    private var recognizer: SpeechRecognizer? = null
    private var currentLang: String = "en"
    private var speed: ResponseSpeed = ResponseSpeed.NORMAL

    private val _isSpeaking = MutableStateFlow(false)
    val isSpeaking: StateFlow<Boolean> = _isSpeaking.asStateFlow()
    private val _isListening = MutableStateFlow(false)
    val isListening: StateFlow<Boolean> = _isListening.asStateFlow()

    private var onDoneCallback: (() -> Unit)? = null
    private val scope = CoroutineScope(Dispatchers.Main)

    // Listening beeps (v37): a high beep when listening starts, a low beep
    // when it stops. Set from AppViewModel from the on-phone setting
    // (default on). lastBeepListening dedupes — onEndOfSpeech, onResults and
    // onError can all fire for one stop, and only one low beep must play.
    var beepsEnabled: Boolean = true
    private val beeps = Beeps()
    private var lastBeepListening: Boolean? = null

    // ---- echo guard timing (iPhone/web turntalk.js, Dec 20, 2026) ----
    // Her own line heard back through the speaker is never a request. To
    // tell her echo from his reply we keep her recent lines and when her
    // voice last stopped, and note whether each stretch of his speech
    // STARTED while her voice was sounding (≤0.6 s after it; ≤0.25 s =
    // "tight"). See rules/EchoGuard.kt.
    @Volatile var lastSpeechEndedAt: Long = 0L
        private set
    private val recent = ArrayList<com.ainshop.app.rules.EchoGuard.SpokenLine>()
    @Volatile private var utterOnHer = false
    @Volatile private var utterTight = false
    @Volatile private var utterNear = false   // test 139 (R1): started in her 2.5 s echo tail

    /** Her lines from the last minute, oldest first. */
    fun recentLines(): List<com.ainshop.app.rules.EchoGuard.SpokenLine> = synchronized(recent) {
        val now = System.currentTimeMillis()
        recent.removeAll { now - it.at > 60_000 }
        recent.toList()
    }

    /** Did the last stretch of his speech start on her voice? (onHer, tight) */
    fun lastUtteranceOnHer(): Pair<Boolean, Boolean> = utterOnHer to utterTight
    /** test 139 (R1, = web startedOnHerVoice near): did it start in her echo tail (≤2.5 s after her voice)? */
    fun lastUtteranceNear(): Boolean = utterNear

    private fun herVoiceWithin(ms: Long): Boolean {
        if (_isSpeaking.value) return true
        val end = lastSpeechEndedAt
        return end > 0 && System.currentTimeMillis() - end in 0 until ms
    }

    /** The tap beep (the same high tone as "listening"). */
    fun beepNow() { if (beepsEnabled) beeps.playHigh() }

    /** Better live voice (LiveCues): the listening-start / listening-stop tones, played by the app itself. */
    fun beepHigh() = beeps.playHigh()
    fun beepLow() = beeps.playLow()
    /** Apply-five item 5 C: the soft two-note "got it". */
    fun beepConfirm() = beeps.playConfirm()
    /** Apply-five item 5: the cheaper voice's listening change also buzzes (A start / B stop) — set by AppViewModel. */
    var onListeningCue: ((Boolean) -> Unit)? = null

    /**
     * Better live voice: while the live call is on, the phone's own voice
     * (name greeting, a results line it reads itself) plays on the
     * voice-call path, so the phone's echo canceller can hear it as "her"
     * and does not take it for his words. Back to normal media when the call ends.
     */
    fun setVoiceCallAudio(on: Boolean) {
        val usage = when {
            on -> android.media.AudioAttributes.USAGE_VOICE_COMMUNICATION
            android.os.Build.VERSION.SDK_INT >= 26 -> android.media.AudioAttributes.USAGE_ASSISTANT
            else -> android.media.AudioAttributes.USAGE_MEDIA
        }
        runCatching {
            tts?.setAudioAttributes(android.media.AudioAttributes.Builder().setUsage(usage).setContentType(android.media.AudioAttributes.CONTENT_TYPE_SPEECH).build())
        }
    }

    // Phase 2 (Nati, Dec 22: "Android does nothing"): a line asked for before the phone's
    // voice engine is ready used to be dropped without a sound (the greeting right after the
    // start tap on a fresh launch). Now it waits for the engine and is spoken then.
    private var pendingLine: Pair<String, (() -> Unit)?>? = null
    @Volatile var ttsFailed = false
        private set
    /** Set by AppViewModel: the phone has no working voice engine (it shows the words and buzzes instead). */
    var onVoiceUnavailable: ((String) -> Unit)? = null

    fun init(onReady: () -> Unit = {}) {
        tts = TextToSpeech(context) { status ->
            if (status != TextToSpeech.SUCCESS) {
                ttsFailed = true
                val p = pendingLine; pendingLine = null
                p?.let { onVoiceUnavailable?.invoke(it.first); it.second?.invoke() }
            }
            if (status == TextToSpeech.SUCCESS) {
                ttsReady = true
                applyLanguage()
                applySpeed()
                tts?.setOnUtteranceProgressListener(object : UtteranceProgressListener() {
                    override fun onStart(utteranceId: String) {
                        _isSpeaking.value = true
                    }

                    override fun onDone(utteranceId: String) {
                        _isSpeaking.value = false
                        lastSpeechEndedAt = System.currentTimeMillis()
                        val cb = onDoneCallback
                        onDoneCallback = null
                        cb?.invoke()
                    }

                    @Deprecated("Deprecated in Java")
                    override fun onError(utteranceId: String) {
                        _isSpeaking.value = false
                        lastSpeechEndedAt = System.currentTimeMillis()
                        val cb = onDoneCallback
                        onDoneCallback = null
                        cb?.invoke()
                    }

                    override fun onError(utteranceId: String, errorCode: Int) {
                        _isSpeaking.value = false
                        lastSpeechEndedAt = System.currentTimeMillis()
                        val cb = onDoneCallback
                        onDoneCallback = null
                        cb?.invoke()
                    }
                })
                onReady()
                pendingLine?.let { (text, done) -> pendingLine = null; speak(text, done) }
            }
        }
    }

    fun setLanguage(code: String) {
        currentLang = code
        applyLanguage()
    }

    // ---- test 140 round 2: the voice he chose BY VOICE (VoiceChoice: accent + man/woman), saved on the phone ----
    /** (accent like "en-GB" or null, gender "woman"/"man"/"neutral"). Set by AppViewModel from VoiceChoice. */
    var voiceChoice: () -> Pair<String?, String> = { null to "woman" }
    /** On-phone fixed-line counters (LineUse = web lineuse.js). Null = not counting. */
    var lineUse: LineUse? = null
    /** Re-applies the phone voice after an accent change (English uses the accent's own voice where the phone has one). */
    fun accentChanged() = applyLanguage()

    fun setSpeed(speed: ResponseSpeed) {
        this.speed = speed
        applySpeed()
    }

    private fun applyLanguage() {
        val lang = Languages.byCode(currentLang)
        // test 140 round 2: English + a saved accent (en-GB, en-AU, …) -> that accent's phone voice, if installed
        val accent = runCatching { voiceChoice().first }.getOrNull()
        val locale = if (lang.code.startsWith("en") && !accent.isNullOrEmpty()) Locale.forLanguageTag(accent) else Locale.forLanguageTag(lang.speechLocale)
        // Phase 2: a language whose voice data is missing on this phone falls back to
        // English instead of going silent.
        var r = runCatching { tts?.setLanguage(locale) }.getOrNull()
        // an accent voice missing on this phone -> the language's normal voice, then English (never silent)
        if ((r == TextToSpeech.LANG_MISSING_DATA || r == TextToSpeech.LANG_NOT_SUPPORTED) && locale.toLanguageTag() != lang.speechLocale) r = runCatching { tts?.setLanguage(Locale.forLanguageTag(lang.speechLocale)) }.getOrNull()
        if (r == TextToSpeech.LANG_MISSING_DATA || r == TextToSpeech.LANG_NOT_SUPPORTED) runCatching { tts?.setLanguage(Locale.US) }
        try {
            tts?.setAudioAttributes(
                AudioAttributes.Builder()
                    .setUsage(AudioAttributes.USAGE_ASSISTANT)
                    .setContentType(AudioAttributes.CONTENT_TYPE_SPEECH)
                    .build()
            )
        } catch (e: Exception) {
            // Older phones: the default audio attributes still work.
        }
    }

    private fun applySpeed() {
        tts?.setSpeechRate(speed.rate)
        tts?.setPitch(1.0f)
    }

    /** Speak text aloud. When done, `onDone` runs on the main thread. */
    fun speak(text0: String, onDone: (() -> Unit)? = null) {
        if (text0.isBlank()) { onDone?.invoke(); return }
        val text = VoiceLines.localize(text0, currentLang)   // test 140 round 2: Hebrew says the catalog's Hebrew sentence (whole line only)
        if (!ttsReady) {
            if (ttsFailed) { onVoiceUnavailable?.invoke(text); onDone?.invoke(); return }
            pendingLine = text to onDone   // spoken the moment the engine is ready (the newest line wins)
            return
        }
        onDoneCallback = onDone
        synchronized(recent) { recent.add(com.ainshop.app.rules.EchoGuard.SpokenLine(text, System.currentTimeMillis())) }   // same text whether a clip or the phone voice says it: the echo guard is unchanged
        val utteranceId = UUID.randomUUID().toString()
        val clip = clipUrlFor(text)
        runCatching { lineUse?.note(text, currentLang, voiceChoice().first, if (clip != null) "clip" else "phone") }   // catalog id + set + route only
        if (clip != null) { playClip(clip, text, utteranceId); return }
        scope.launch {
            tts?.speak(text, TextToSpeech.QUEUE_FLUSH, null, utteranceId)
        }
    }

    // ---- test 140 (Build 2): recorded fixed lines (= iPhone playClip / web voicelines.js clipFor) ----
    // A clip plays only when the WHOLE line is a catalog sentence (VoiceLines, generated from
    // voicelines.js) AND the server's /voice/manifest.json lists a recording for it. Takes rotate.
    // Any failure (no manifest, download, decode) speaks the same text with the phone voice.
    @Volatile private var clipManifest: Map<String, Map<String, Int>>? = null
    @Volatile private var clipBase: String = ""
    @Volatile private var clipOldLayout: Boolean = false
    private val clipTurn = HashMap<String, Int>()
    private var clipPlayer: android.media.MediaPlayer? = null

    /** Reads /voice/manifest.json once (background). No manifest = every line stays the phone voice. */
    fun loadClipManifest(baseUrl: String) {
        scope.launch(Dispatchers.IO) {
            runCatching {
                val c = java.net.URL(baseUrl.trimEnd('/') + "/voice/manifest.json").openConnection() as java.net.HttpURLConnection
                c.connectTimeout = 5000; c.readTimeout = 5000
                if (c.responseCode != 200) { c.disconnect(); return@runCatching }
                val body = c.inputStream.bufferedReader().use { it.readText() }; c.disconnect()
                val o = com.google.gson.JsonParser.parseString(body).asJsonObject
                val m = HashMap<String, Map<String, Int>>()
                // test 140 round 2: { sets: { "en-US": {...}, "en-GB": {...}, "en-AU": {...}, "he": {...} } }
                // (a round-1 style { en, he } manifest is read as en-US / he with its old folders)
                val sets = o.get("sets")?.takeIf { it.isJsonObject }?.asJsonObject
                clipOldLayout = sets == null
                for (set in VoiceLines.SETS) {
                    val lo = (if (sets != null) sets.get(set) else o.get(if (set == "en-US") "en" else if (set == "he") "he" else "-"))?.takeIf { it.isJsonObject }?.asJsonObject ?: continue
                    m[set] = lo.entrySet().associate { it.key to (runCatching { it.value.asInt }.getOrDefault(0)) }.filterValues { it > 0 }
                }
                val base = runCatching { o.get("base").asString }.getOrDefault("/voice/")
                clipBase = baseUrl.trimEnd('/') + (if (base.startsWith("/")) base else "/$base").trimEnd('/')
                clipManifest = m
            }
        }
    }

    /** The clip address for this whole line, or null (phone voice). */
    fun clipUrlFor(text: String): String? {
        val m = clipManifest ?: return null
        val (accent, gender) = runCatching { voiceChoice() }.getOrDefault(null to "woman")
        val set = VoiceLines.setFor(currentLang, accent, gender) ?: return null   // a man's voice / an accent with no set: phone voice
        val e = VoiceLines.lookup(text, VoiceLines.setLang(set)) ?: return null
        val n = m[set]?.get(e.id) ?: 0
        if (n <= 0) return null   // missing in HIS set: phone voice (never another set, never another language)
        val take = ((clipTurn[set + "|" + e.id] ?: 0) % n) + 1
        clipTurn[set + "|" + e.id] = take
        val dir = if (clipOldLayout) VoiceLines.setLang(set) else set
        return "$clipBase/$dir/${e.id}-$take.m4a"
    }

    private fun clipDone() {
        _isSpeaking.value = false
        lastSpeechEndedAt = System.currentTimeMillis()
        val cb = onDoneCallback
        onDoneCallback = null
        cb?.invoke()
    }

    private fun playClip(url: String, text: String, utteranceId: String) {
        stopClip()
        val fallback = { stopClip(); scope.launch { tts?.speak(text, TextToSpeech.QUEUE_FLUSH, null, utteranceId) }; Unit }
        runCatching {
            val p = android.media.MediaPlayer()
            clipPlayer = p
            p.setAudioAttributes(AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_ASSISTANT).setContentType(AudioAttributes.CONTENT_TYPE_SPEECH).build())
            p.setDataSource(url)
            p.setOnPreparedListener { mp ->
                if (clipPlayer !== mp) return@setOnPreparedListener
                if (Build.VERSION.SDK_INT >= 23) runCatching { mp.playbackParams = mp.playbackParams.setSpeed(speed.rate) }
                _isSpeaking.value = true
                mp.start()
            }
            p.setOnCompletionListener { mp -> if (clipPlayer === mp) { stopClip(); clipDone() } }
            p.setOnErrorListener { mp, _, _ -> if (clipPlayer === mp) fallback(); true }
            p.prepareAsync()
        }.onFailure { fallback() }
    }

    private fun stopClip() {
        val p = clipPlayer ?: return
        clipPlayer = null
        runCatching { p.stop() }; runCatching { p.release() }
    }

    /** Speak after the current speech finishes (for queued sentences). */
    fun speakQueued(text0: String) {
        if (!ttsReady || text0.isBlank()) return
        val text = VoiceLines.localize(text0, currentLang)
        runCatching { lineUse?.note(text, currentLang, voiceChoice().first, "phone") }
        val utteranceId = UUID.randomUUID().toString()
        tts?.speak(text, TextToSpeech.QUEUE_ADD, null, utteranceId)
    }

    fun stopSpeaking() {
        stopClip()   // test 140: a recorded clip is cut at once too (barge-in)
        tts?.stop()
        if (_isSpeaking.value) lastSpeechEndedAt = System.currentTimeMillis()
        _isSpeaking.value = false
        onDoneCallback = null
    }

    companion object {
        // Free order item 4 (Dec 23): + the brand and item words of the ONE hearing list
        // (rules/Hearing.hintWords — same words the web listener and both live calls get).
        val BIASING_STRINGS: ArrayList<String> by lazy {
            val seen = HashSet<String>(); val out = ArrayList<String>()
            for (w in SHOPPING_BIASING_STRINGS + com.ainshop.app.rules.Hearing.hintWords()) if (seen.add(w.lowercase())) out.add(w)
            out
        }
        /** His own words first (at most Hearing.PERSONAL_MAX, 40 chars each), then the fixed list. Pure (unit-tested). */
        fun biasingWith(own: List<String>): ArrayList<String> {
            val seen = HashSet<String>(); val out = ArrayList<String>()
            for (w in own.takeLast(com.ainshop.app.rules.Hearing.PERSONAL_MAX)) { val v = w.replace(Regex("\\s+"), " ").trim(); if (v.isNotEmpty() && v.length <= 40 && seen.add(v.lowercase())) out.add(v) }
            for (w in BIASING_STRINGS) if (seen.add(w.lowercase())) out.add(w)
            return out
        }
        // Build 123: keep in step with contextualPhrases in the iOS wrapper.
        val SHOPPING_BIASING_STRINGS = arrayListOf(
            "AIN Shop", "Hey AIN Shop", "I said", "I meant",
            "cotton linens", "100% cotton linens", "bed linens", "queen size linens",
            "king size sheets", "bed sheets", "sheet set", "fitted sheet", "flat sheet",
            "pillowcase", "pillow cases", "bed pillows", "queen pillows", "duvet cover",
            "comforter", "blanket", "mattress", "mattress topper", "bath towels",
            "hand towels", "washcloths", "curtains", "area rug",
            "100 percent cotton", "cotton", "linen", "wool", "leather", "silk",
            "queen size", "king size", "twin size", "full size", "extra large",
            "size ten", "wide width", "waterproof", "wireless", "organic", "kosher",
            "running shoes", "sneakers", "winter boots", "sandals", "dress shoes",
            "t-shirt", "hoodie", "winter coat", "jeans", "dress pants", "socks",
            "underwear", "pajamas", "swimsuit", "gloves", "winter hat",
            "baby bottles", "baby formula", "diapers", "baby wipes", "stroller",
            "car seat", "pacifier", "kids shoes",
            "coffee maker", "air fryer", "toaster oven", "frying pan", "knife set",
            "kitchen faucet", "bathroom faucet", "drywall screws", "wood screws",
            "power drill", "tape measure", "light bulbs", "batteries", "extension cord",
            "headphones", "earbuds", "phone charger", "laptop", "tablet", "television",
            "vitamins", "toothpaste", "shampoo", "sunscreen", "perfume", "groceries",
            "Walmart", "Target", "Amazon", "Costco", "Home Depot", "Lowe's", "IKEA",
            "Best Buy", "Macy's", "Kohl's", "Nike", "Adidas", "Apple", "Samsung",
            "Sony", "Dyson", "KitchenAid", "Cuisinart", "Lego",
        )
    }

    /** Dec 24 (= web turntalk phrases): his own words (memory on only — ProfileMemory.hintWords),
     *  put FIRST in the biasing list. Set by AppViewModel; empty when memory is off. */
    @Volatile var personalHints: () -> List<String> = { emptyList() }
    private fun biasingNow(): ArrayList<String> {
        val own = runCatching { personalHints() }.getOrDefault(emptyList())
        if (own.isEmpty()) return BIASING_STRINGS
        return biasingWith(own)
    }

    /** Free order item 5: the alternate hearings of the last final (best first), taken once. */
    @Volatile private var lastAlternates: List<com.ainshop.app.rules.Hearing.Alt> = emptyList()
    fun takeAlternates(): List<com.ainshop.app.rules.Hearing.Alt> { val a = lastAlternates; lastAlternates = emptyList(); return a }

    fun isRecognitionAvailable(): Boolean =
        SpeechRecognizer.isRecognitionAvailable(context)

    /**
     * Listen once, in [languageCode]. Calls [onFinal] with the best heard
     * sentence, [onPartial] as words arrive, and [onError] with one of:
     * "no_speech" | "network" | "language" | "busy" | "error".
     * Prefer-offline means the phone does the hearing itself where it can.
     */
    fun listen(
        languageCode: String,
        onPartial: (String) -> Unit = {},
        onFinal: (String) -> Unit,
        onError: (String) -> Unit,
    ) {
        if (!isRecognitionAvailable()) {
            onError("unavailable")
            return
        }
        stopListening()
        // A final with no "beginning of speech" event: judge by now.
        utterOnHer = herVoiceWithin(2500)
        utterTight = herVoiceWithin(1500)
        utterNear = herVoiceWithin(2500 + com.ainshop.app.rules.EchoGuard.ECHO_TAIL_MS)
        val lang = Languages.byCode(languageCode)
        val intent = Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH).apply {
            putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM)
            putExtra(RecognizerIntent.EXTRA_LANGUAGE, lang.speechLocale)
            putExtra(RecognizerIntent.EXTRA_PARTIAL_RESULTS, true)
            putExtra(RecognizerIntent.EXTRA_MAX_RESULTS, 5)
            // On-device first: the voice stays on the phone when it can.
            putExtra(RecognizerIntent.EXTRA_PREFER_OFFLINE, true)
            putExtra(RecognizerIntent.EXTRA_CALLING_PACKAGE, context.packageName)
            // Dec 24 whole sentence (= iPhone WebView.swift completeness(): a finished-sounding
            // sentence closes after ~1 s of silence, one ending "size / for / and …" waits 2.5 s).
            // Engines that ignore these extras keep their own timing; the WholeItem hold
            // (handleHeard -> holdHeard, 2.5 s) still joins the rest, same as the web page.
            putExtra(RecognizerIntent.EXTRA_SPEECH_INPUT_COMPLETE_SILENCE_LENGTH_MILLIS, 1000L)
            putExtra(RecognizerIntent.EXTRA_SPEECH_INPUT_POSSIBLY_COMPLETE_SILENCE_LENGTH_MILLIS, 2500L)
            // Build 123: shopping-vocabulary biasing (same list as the
            // iPhone wrapper) so "cotton linens" is not heard as
            // "cartoons". Biasing strings exist on Android 13+ only.
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
                putExtra(RecognizerIntent.EXTRA_BIASING_STRINGS, biasingNow())
            }
        }
        recognizer = SpeechRecognizer.createSpeechRecognizer(context).apply {
            setRecognitionListener(object : RecognitionListener {
                override fun onReadyForSpeech(params: Bundle?) { _isListening.value = true; listeningChanged(true) }
                override fun onBeginningOfSpeech() {
                    utterOnHer = herVoiceWithin(600)
                    utterTight = herVoiceWithin(250)
                    utterNear = herVoiceWithin(com.ainshop.app.rules.EchoGuard.ECHO_TAIL_MS)
                }
                override fun onRmsChanged(rmsdB: Float) {}
                override fun onBufferReceived(buffer: ByteArray?) {}
                override fun onEndOfSpeech() { _isListening.value = false; listeningChanged(false) }
                override fun onEvent(eventType: Int, params: Bundle?) {}

                override fun onError(error: Int) {
                    _isListening.value = false
                    listeningChanged(false)
                    when (error) {
                        SpeechRecognizer.ERROR_NO_MATCH,
                        SpeechRecognizer.ERROR_SPEECH_TIMEOUT -> onError("no_speech")
                        SpeechRecognizer.ERROR_NETWORK,
                        SpeechRecognizer.ERROR_NETWORK_TIMEOUT -> onError("network")
                        SpeechRecognizer.ERROR_LANGUAGE_NOT_SUPPORTED,
                        SpeechRecognizer.ERROR_LANGUAGE_UNAVAILABLE -> onError("language")
                        SpeechRecognizer.ERROR_RECOGNIZER_BUSY -> onError("busy")
                        SpeechRecognizer.ERROR_INSUFFICIENT_PERMISSIONS -> onError("permission")
                        else -> onError("error")
                    }
                }

                override fun onResults(results: Bundle?) {
                    _isListening.value = false
                    listeningChanged(false)
                    val all = results?.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION).orEmpty()
                    val heard = all.firstOrNull().orEmpty()
                    // Free order item 5 (Dec 23): keep the other hearings (EXTRA_MAX_RESULTS 5) and
                    // their confidence (-1 / missing = unknown -> 0), for Hearing.pick — same as the web.
                    val conf = results?.getFloatArray(SpeechRecognizer.CONFIDENCE_SCORES)
                    lastAlternates = all.mapIndexed { i, t -> com.ainshop.app.rules.Hearing.Alt(t, conf?.getOrNull(i)?.toDouble()?.takeIf { it > 0 } ?: 0.0) }
                    if (heard.isBlank()) onError("no_speech") else onFinal(heard)
                }

                override fun onPartialResults(partialResults: Bundle?) {
                    val heard = partialResults
                        ?.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION)
                        ?.firstOrNull().orEmpty()
                    if (heard.isNotBlank()) onPartial(heard)
                }
            })
            startListening(intent)
        }
    }

    // Listening beeps (v37): high beep on, low beep off, only when the state
    // actually changes. onEndOfSpeech + onResults + onError can all fire for
    // one stop — the dedupe keeps it to a single low beep. When beeps are off
    // the state is still remembered, so turning them back on mid-call does
    // not fire a stale beep.
    private fun listeningChanged(listening: Boolean) {
        val was = lastBeepListening
        lastBeepListening = listening
        if (listening == was) return
        try { onListeningCue?.invoke(listening) } catch (_: Exception) { }
        if (!beepsEnabled) return
        if (listening) beeps.playHigh() else beeps.playLow()
    }

    fun stopListening() {
        try {
            recognizer?.cancel()
        } catch (e: Exception) {
        }
        recognizer?.destroy()
        recognizer = null
        _isListening.value = false
        listeningChanged(false)
    }

    fun shutdown() {
        stopListening()
        stopSpeaking()
        tts?.shutdown()
        tts = null
        beeps.release()
    }
}
