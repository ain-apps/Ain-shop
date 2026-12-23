package com.ainshop.app.ui

import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File

// Phase 2 (Dec 22, 2026). Nati: "Android off totally, does nothing." Root causes in
// the start flow: the greeting could be dropped silently (the phone's voice engine
// not ready yet), a listener that can never work looped silently every 0.4 s, the
// Better live call could sit on "Connecting…" for up to 20 s with no sound, and
// there was no 6 s tap watchdog (the iPhone has one). Every path must now SAY
// something. These read the Kotlin sources and compare the lines with the iPhone's.
class StartFlowTest {
    private val root = File("src/main/java/com/ainshop/app")
    private val vm = File(root, "ui/AppViewModel.kt").readText()
    private val turntalk = File("../../ain-shop-claude-fix1/turntalk.js").readText()

    @Test fun theTapIsAlwaysHeardAndAWatchdogMakesSureSheSpeaks() {
        val startFn = vm.substringAfter("fun start() {").substringBefore("/** The cheaper voice's opening")
        val beep = startFn.indexOf("speech.beepNow()"); val live = startFn.indexOf("startLive()")
        assertTrue("beep at the tap in BOTH voices (before the live call starts)", beep in 0 until live)
        assertTrue(startFn.contains("armTapWatchdog(t0)"))
        assertTrue("the microphone is asked for on the tap if it was never allowed", startFn.contains("if (!micAllowed()) { askForMic(); return }"))
    }

    @Test fun watchdogLinesAndTimeAreTheIphones() {
        assertTrue(turntalk.contains("var TAP_WATCHDOG_MS = 6000;"))
        assertTrue(vm.contains("const val TAP_WATCHDOG_MS = 6_000L"))
        val fallback = Regex("var TAP_FALLBACK_LINE = \"([^\"]+)\"").find(turntalk)!!.groupValues[1]
        val wait = Regex("var TAP_WAIT_LINE = \"([^\"]+)\"").find(turntalk)!!.groupValues[1]
        assertTrue(vm.contains("const val TAP_FALLBACK_LINE = \"$fallback\""))
        assertTrue(vm.contains("const val TAP_WAIT_LINE = \"$wait\""))
        assertEquals("I'm here. What are you looking for today?", fallback)
    }

    @Test fun aListenerThatCannotWorkSaysSoAndNeverLoopsSilently() {
        val listen = vm.substringAfter("fun listenOnce() {").substringBefore("private fun offerWhisperFallback")
        assertTrue(listen.contains("error == \"permission\"") && listen.contains("askForMic()"))
        assertTrue(listen.contains("error == \"unavailable\"") && listen.contains("speak(NO_RECOGNIZER_LINE)"))
        assertTrue("3 failures in a row -> a plain line and stop", listen.contains("hearFails >= 3") && listen.contains("speak(HEAR_TROUBLE_LINE)"))
    }

    @Test fun aLineAskedBeforeTheVoiceEngineIsReadyIsSpokenNotDropped() {
        val se = File(root, "voice/SpeechEngine.kt").readText()
        val speak = se.substringAfter("fun speak(text: String, onDone: (() -> Unit)? = null) {").substringBefore("fun speakQueued")
        assertTrue(speak.contains("pendingLine = text to onDone"))
        assertTrue("spoken once ready", se.contains("pendingLine?.let { (text, done) -> pendingLine = null; speak(text, done) }"))
        assertTrue("no engine at all -> words on screen + error buzz", se.contains("onVoiceUnavailable?.invoke(text)") && vm.contains("speech.onVoiceUnavailable ="))
        assertTrue("missing voice data -> English, not silence", se.contains("LANG_MISSING_DATA") && se.contains("Locale.US"))
    }

    @Test fun micPermissionAnswerContinuesTheStart() {
        val ma = File(root, "MainActivity.kt").readText()
        assertTrue(ma.contains("UiEvent.RequestMicPermission -> micPermissionLauncher.launch(Manifest.permission.RECORD_AUDIO)"))
        assertTrue(ma.contains("viewModel.onMicPermission(granted)"))
        val fn = vm.substringAfter("fun onMicPermission(granted: Boolean) {").substringBefore("private fun armTapWatchdog")
        assertTrue("granted -> starts (live or cheaper)", fn.contains("if (!startLive()) startCheaperGreeting()"))
        assertTrue("refused -> says so", fn.contains("speak(MIC_LINE)"))
    }

    @Test fun cheaperVoiceHoldsAPieceOfASentence() {
        val hh = vm.substringAfter("fun handleHeard(raw: String, fromHold: Boolean = false) {").substringBefore("private var clarifyAsked")
        assertTrue("a held piece joins the next words", hh.contains("WholeItem.merge(h.text, heard)"))
        assertTrue("an unfinished sentence is held, never searched as a piece", hh.contains("WholeItem.isFragment(heard)") && hh.contains("holdHeard(heard)"))
        assertTrue("held only after the name step (a name answer \"Sam\" is still a name)", hh.indexOf("NameGreeting.classify(") < hh.indexOf("holdHeard(heard)"))
    }

    // Nati: "cannot interrupt." The iPhone's cheaper voice keeps the mic live over EVERY
    // line she says (turntalk.js: "mic stays live for barge-in"); Android only listened
    // over the results reading, so his words over any other line did nothing.
    @Test fun heCanTalkOverAnyLineNotOnlyTheResults() {
        assertTrue(turntalk.contains("mic stays live for barge-in"))
        val speak = vm.substringAfter("fun speak(text: String, thenListen: Boolean = false) {").substringBefore("fun stopSpeaking()")
        assertTrue("every line that waits for him also listens over her", speak.contains("if (thenListen) listenOverHer(text)"))
        val over = vm.substringAfter("private fun listenOverHer(line: String) {").substringBefore("private fun isBargeInCommand")
        assertTrue("her own words heard back never cut her (echo guard)", over.contains("!isOwnEcho(partial)") && over.contains("isOwnEcho(heard)"))
        assertTrue("same cut rule as the iPhone (bargein.js)", over.contains("BargeIn.onWords(true, partial, line, false, false).action == \"cut\""))
        assertTrue("never two listeners at once", over.contains("speech.isListening.value) return@launch"))
        assertTrue("not during a phone call", over.contains("_state.value.inCall"))
        val results = vm.substringAfter("private fun speakResults(text: String) {").substringBefore("private fun listenOverHer")
        assertTrue("the results reading uses the same listener (no second copy)", !results.contains("speech.listen("))
    }
}
