package com.ainshop.app.features

import android.content.Context
import android.content.Intent
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.speech.RecognitionListener
import android.speech.RecognizerIntent
import android.speech.SpeechRecognizer

// AIN Shop — wake word "Hey AIN Shop" on Android (Dec 23, 2026 parity row 73).
// Same rule and same honest limits as the web (wakeword.js) and the iPhone
// wrapper's native foreground wake word: OFF by default, turned on by voice
// ("turn on wake word"), saved on this phone, and it listens ONLY while the
// app is open and idle — never with the app closed, never over her voice or
// a turn (AppViewModel.wakeIdleCheck decides when). On a match it stops and
// starts a normal turn, exactly like tapping Talk.
class WakeWord(private val context: Context, private val onWake: () -> Unit) {
    companion object {
        /** wakeword.js isWake — the same words. */
        fun isWake(text: String?): Boolean {
            val t = (text ?: "").lowercase().replace(Regex("[^a-z ]"), " ").replace(Regex("\\s+"), " ").trim()
            return Regex("\\b(hey|hi|ok|okay) (ain|a i n|ainshop|ain shop)\\b").containsMatchIn(t) || t == "ain shop"
        }
        fun supported(context: Context): Boolean = runCatching { SpeechRecognizer.isRecognitionAvailable(context) }.getOrDefault(false)
    }

    private val main = Handler(Looper.getMainLooper())
    private var rec: SpeechRecognizer? = null
    private var wanted = false

    /** Start listening for the wake phrase; false when this phone has no recognizer. */
    fun start(): Boolean {
        if (!supported(context)) return false
        if (wanted) return true
        wanted = true
        main.post { listen() }
        return true
    }

    fun stop() {
        wanted = false
        main.post { runCatching { rec?.cancel(); rec?.destroy() }; rec = null }
    }

    private fun listen() {
        if (!wanted) return
        val r = rec ?: SpeechRecognizer.createSpeechRecognizer(context).also { rec = it }
        r.setRecognitionListener(object : RecognitionListener {
            override fun onReadyForSpeech(params: Bundle?) {}
            override fun onBeginningOfSpeech() {}
            override fun onRmsChanged(rmsdB: Float) {}
            override fun onBufferReceived(buffer: ByteArray?) {}
            override fun onEndOfSpeech() {}
            override fun onEvent(eventType: Int, params: Bundle?) {}
            override fun onPartialResults(partialResults: Bundle?) { check(partialResults) }
            override fun onResults(results: Bundle?) { if (!check(results)) again() }
            override fun onError(error: Int) { again() }
        })
        val intent = Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH).apply {
            putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM)
            putExtra(RecognizerIntent.EXTRA_LANGUAGE, "en-US")
            putExtra(RecognizerIntent.EXTRA_PARTIAL_RESULTS, true)
            putExtra(RecognizerIntent.EXTRA_PREFER_OFFLINE, true)
        }
        runCatching { r.startListening(intent) }.onFailure { again() }
    }

    private fun check(b: Bundle?): Boolean {
        val heard = b?.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION).orEmpty()
        if (heard.any { isWake(it) }) { stop(); main.post { onWake() }; return true }
        return false
    }

    /** wakeword.js onend: restart after 600 ms while still wanted. */
    private fun again() { if (wanted) main.postDelayed({ listen() }, 600) }
}
