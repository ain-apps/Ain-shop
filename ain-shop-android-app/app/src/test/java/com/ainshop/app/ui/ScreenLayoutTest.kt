package com.ainshop.app.ui

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File

// Android port of the iPhone source/layout checks (tests/test-screen-layout.mjs,
// test-build128-layout.mjs, test-build130.mjs start/greeting parts). These read
// the Kotlin sources — like the iPhone suites read the web sources — so they run
// without a phone. What a real screen reader says still needs an Android phone.
class ScreenLayoutTest {
    private val root = File("src/main/java/com/ainshop/app")
    private fun src(p: String) = File(root, p).readText()
    private val uiFiles = File(root, "ui").walkTopDown().filter { it.extension == "kt" }.toList()

    // ---- start screen stays until tapped (build 130 item 1) ----
    @Test fun startScreenHasNoTimerAndNoAutoHide() {
        val s = src("ui/screens/StartScreen.kt")
        for (bad in listOf("delay(", "LaunchedEffect", "Handler", "postDelayed", "Timer", "withTimeout")) assertFalse("StartScreen must not use $bad", s.contains(bad))
        val vm = src("ui/AppViewModel.kt")
        // `started` only ever becomes true inside start() (the tap)
        val sets = Regex("started = true").findAll(vm).count()
        assertEquals("only the tap may set started = true", 1, sets)
        val startFn = vm.substringAfter("fun start() {").substringBefore("\n    }\n")
        assertTrue(startFn.contains("started = true"))
    }

    @Test fun startScreenIsOneTalkBackButton() {
        val s = src("ui/screens/StartScreen.kt")
        assertTrue(s.contains("const val START_LABEL = \"AIN Shop. Start\""))
        assertTrue(s.contains("clearAndSetSemantics"))
        assertTrue(s.contains("role = Role.Button"))
        assertTrue(s.contains("onClick(label = \"start\")"))
        assertTrue(s.contains(".fillMaxSize()"))
    }

    @Test fun mainActivityShowsStartScreenUntilStarted() {
        val m = src("MainActivity.kt")
        assertTrue(m.contains("!state.started") && m.contains("StartScreen(viewModel)"))
    }

    @Test fun startTapBuzzesBeepsGreetsByNameAndListens() {
        val vm = src("ui/AppViewModel.kt")
        val startFn = vm.substringAfter("fun start() {").substringBefore("\n    /** Start the hands-free loop")
        val buzz = startFn.indexOf("Haptics.tap(")
        val beep = startFn.indexOf("speech.beepNow()")
        val greet = startFn.indexOf("NameGreeting.greetLine(")
        assertTrue("buzz, then beep, then greeting", buzz in 0 until beep && beep < greet)
        assertTrue(startFn.contains("NameGreeting.askLine(") && startFn.contains("thenListen = true"))
        assertTrue("a second tap is ignored", startFn.contains("if (_state.value.started) return"))
    }

    @Test fun nameStaysOnThePhone() {
        // the name is never put in a request body
        for (f in listOf("data/AinShopApi.kt", "data/SharedMemoryApi.kt", "data/OwnerApi.kt")) {
            val s = src(f)
            assertFalse("$f must not send the name", s.contains("userName") || s.contains("user_name"))
        }
    }

    // ---- whole words + TalkBack names on the four front buttons (build 130 item 2) ----
    @Test fun frontButtonsUseShortWholeWordsWithFullTalkBackNames() {
        val h = src("ui/screens/HomeScreen.kt")
        for ((word, full) in listOf("Camera" to "Take a picture", "Ask" to "Ask a question", "Share" to "Share AIN Shop", "List" to "Shopping list")) {
            assertTrue("$word / $full", Regex("BigButton\\(\"$word\".*description = \"$full\"").containsMatchIn(h))
        }
    }

    @Test fun buttonTextNeverBreaksInsideAWord() {
        val c = src("ui/components/Components.kt")
        assertTrue(c.contains("fun WholeWords("))
        assertTrue(c.contains("Hyphens.None"))
        assertTrue(c.contains("brokeWord"))
        // BigButton and ActionRow both render through WholeWords
        assertTrue(c.substringAfter("fun BigButton(").substringBefore("fun TalkButton(").contains("WholeWords("))
        assertTrue(c.substringAfter("fun ActionRow(").substringBefore("fun WholeWords(").contains("WholeWords("))
    }

    // ---- big targets ----
    @Test fun noTouchTargetUnder56dp() {
        val small = ArrayList<String>()
        for (f in uiFiles) {
            Regex("\\.height(?:In\\(min = )?\\(?(\\d+)\\.dp").findAll(f.readText()).forEach { m ->
                val dp = m.groupValues[1].toInt()
                val line = f.readText().substring(0, m.range.first).count { it == '\n' } + 1
                val ctx = f.readLines()[line - 1]
                // Spacers and images are not touch targets
                if (dp < 56 && !ctx.contains("Spacer") && !ctx.contains("Image") && !ctx.contains("AsyncImage")) small.add("${f.name}:$line ${ctx.trim()}")
            }
        }
        assertTrue("touch targets under 56dp:\n" + small.joinToString("\n"), small.isEmpty())
    }

    // ---- TalkBack labels on every control ----
    @Test fun everyRawButtonHasATalkBackLabel() {
        val missing = ArrayList<String>()
        val controls = Regex("\\b(Button|OutlinedButton|TextButton|IconButton|FilledTonalButton)\\(")
        for (f in uiFiles) {
            val lines = f.readLines()
            lines.forEachIndexed { i, l ->
                if (!controls.containsMatchIn(l) || l.trim().startsWith("//") || l.contains("fun ")) return@forEachIndexed
                // look at the call's next few lines for a label
                val window = lines.subList(i, minOf(lines.size, i + 8)).joinToString("\n")
                val labelled = window.contains("contentDescription") || window.contains("WholeWords(") && window.contains("description")
                if (!labelled) missing.add("${f.name}:${i + 1} ${l.trim()}")
            }
        }
        assertTrue("controls without a TalkBack label:\n" + missing.joinToString("\n"), missing.isEmpty())
    }

    @Test fun switchesAreWholeRowToggles() {
        val s = src("ui/screens/SettingsScreen.kt")
        assertTrue(s.contains("fun SettingSwitch(") && s.contains("role = Role.Switch"))
        val rawSwitches = Regex("Switch\\(\\s*\\n?\\s*checked = [^,]+,\\s*\\n?\\s*onCheckedChange = \\{").findAll(s).count()
        val labelled = Regex("Switch\\([\\s\\S]{0,200}?contentDescription").findAll(s).count()
        assertTrue("every raw Switch has a label ($rawSwitches raw, $labelled labelled)", labelled >= rawSwitches)
    }

    // ---- build marker in sync with iPhone/web ----
    @Test fun buildMarkerShownAndSpoken() {
        assertTrue(src("ui/screens/SettingsScreen.kt").contains("AIN Shop test \${com.ainshop.app.BuildConfig.TEST_BUILD}"))
        assertTrue(src("ui/AppViewModel.kt").contains("This is AIN Shop test \${com.ainshop.app.BuildConfig.TEST_BUILD}."))
        val g = File("build.gradle.kts").readText()
        assertTrue(g.contains("sharedConfig[\"test_build\"]") && g.contains("versionCode = 1000 + testBuild"))
    }

    // ---- never open a store without a tap or a clear yes ----
    @Test fun everyVoiceStoreOpeningIsBehindAClearYes() {
        val vm = src("ui/AppViewModel.kt")
        val opens = Regex("UiEvent\\.OpenBrowser\\(").findAll(vm).map { m ->
            // the name of the function the open sits in
            val before = vm.substring(0, m.range.first)
            Regex("fun (\\w+)\\(").findAll(before).last().groupValues[1]
        }.toList()
        val allowed = setOf(
            "handleHeard",          // pendingOpenPage: only after strictYes == "yes"
            "answerConfirm",        // REORDER: only after strictYes == "yes"
            "openResultConfirmed",  // the read-back's clear yes, or a real tap on the store's own Buy button
            "openRatingPageAfterYes", // Dec 23 parity: the Google Play rating page, only after a clear yes to the rating question (not a store)
        )
        assertTrue("store opened outside the yes gates: $opens", opens.all { it in allowed })
        val hh = vm.substringAfter("fun handleHeard(raw: String) {").substringBefore("private var clarifyAsked")
        assertTrue(hh.contains("\"yes\" -> { _events.tryEmit(UiEvent.OpenBrowser(url))"))
        assertFalse("trackOrder must ask first", vm.substringAfter("private fun trackOrder(").substringBefore("private fun returnItem(").contains("OpenBrowser"))
        assertFalse("returnItem must ask first", vm.substringAfter("private fun returnItem(").substringBefore("// ---- settings").contains("OpenBrowser"))
        // voice "buy number 2" goes to the read-back, not the store
        assertTrue(vm.contains("private fun requestOpen(index: Int) = askBuyConfirm(index + 1)"))
    }

    @Test fun bareYesIsNeverPostedAsASearch() {
        val vm = src("ui/AppViewModel.kt")
        val hh = vm.substringAfter("fun handleHeard(raw: String) {").substringBefore("private var clarifyAsked")
        val ack = hh.indexOf("// 9. a bare yes with nothing open: never a search")
        val parse = hh.indexOf("VoiceCommands.parse(")
        assertTrue("the bare-yes stop comes before the parser/search", ack in 0 until parse)
        val echo = hh.indexOf("EchoGuard.isEchoFinal(")
        assertTrue("the echo guard comes first", echo in 0 until hh.indexOf("NameGreeting.classify("))
    }

    @Test fun clarifyComesBeforeOtherHandlersAndMetaNeverTours() {
        val vm = src("ui/AppViewModel.kt")
        val hh = vm.substringAfter("fun handleHeard(raw: String) {").substringBefore("private var clarifyAsked")
        assertTrue(hh.indexOf("ClarifyResolver.resolve(") < hh.indexOf("VoiceCommands.parse("))
        assertFalse(hh.contains("help()"))
        assertTrue(vm.contains("search(cr.resolved, broadOk = if (bare) true else null)"))
    }
}
