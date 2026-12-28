package com.ainshop.app.ui

import com.ainshop.app.ui.components.talkLabel
import com.ainshop.app.ui.screens.START_HINT
import com.ainshop.app.ui.screens.START_LABEL
import com.ainshop.app.ui.screens.TAGLINE
import com.ainshop.app.ui.screens.TALK_HINT
import com.ainshop.app.ui.screens.greetLine
import com.ainshop.app.ui.screens.menuGroups
import com.ainshop.app.ui.theme.AinColors
import com.google.gson.JsonParser
import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File

// Phase 2 (Dec 22, 2026). Nati: "colors not same" and "no big button beginning,
// just says tap to talk, wrong — exact iPhone start screen". These compare Android
// with the REAL iPhone/web files: the colour hex values (parity/theme.json, read
// from styles.css + wave.js), the start screen (the same splash image file and the
// same VoiceOver words as the iPhone wrapper), and the home screen's words.
class ThemeParityTest {
    private val files = File("../..")   // .../files (app/ -> ain-shop-android-app/ -> files/)
    private val web = File(files, "ain-shop-claude-fix1")
    private val ios = File(files, "ain-shop-ios-wrapper-test127/AINShop")
    private val root = File("src/main/java/com/ainshop/app")

    @Test fun everyColourIsTheIphoneColour() {
        val stream = javaClass.classLoader!!.getResourceAsStream("parity/theme.json") ?: error("missing parity/theme.json")
        val want = JsonParser.parseReader(stream.reader()).asJsonObject.getAsJsonArray("cases")[0].asJsonObject.getAsJsonObject("colors")
        val got = AinColors.hex()
        val names = want.keySet()
        assertEquals("same colour names", names, got.keys)
        for (k in names) assertEquals("colour $k", want.get(k).asString, got[k])
        println("parity theme colours: ${names.size}/${names.size}")
    }

    @Test fun noGreenThemeLeftAnywhere() {
        val ui = File(root, "ui").walkTopDown().filter { it.extension == "kt" }.map { it.readText() }.joinToString("\n")
        for (green in listOf("0xFF1B5E20", "0xFF33691E", "0xFFA5D6A7", "0xFFC8E6C9", "0xFF2E7D32", "0xFFFFFBF2", "lightColorScheme")) assertFalse("old green/light theme: $green", ui.contains(green))
        val themes = File("src/main/res/values/themes.xml").readText()
        assertTrue("the window is black like the iPhone app (no white flash)", themes.contains("@color/ain_black") && !themes.contains("Light"))
    }

    @Test fun startScreenIsTheIphoneSplashExactly() {
        val mine = File("src/main/res/drawable-nodpi/splash.png").readBytes()
        val theirs = File(ios, "Assets.xcassets/Splash.imageset/Splash@3x.png").readBytes()
        assertArrayEquals("the same splash art file as the iPhone test build", theirs, mine)
        val swift = File(ios, "ContentView.swift").readText()
        assertTrue("same VoiceOver/TalkBack name", swift.contains("Text(\"$START_LABEL\")"))
        assertTrue("same hint", swift.contains("Text(\"$START_HINT\")"))
        val s = File(root, "ui/screens/StartScreen.kt").readText()
        assertTrue("fills the screen, cropped like .scaledToFill()", s.contains("R.drawable.splash") && s.contains("ContentScale.Crop") && s.contains(".fillMaxSize()"))
        val code = s.lines().filterNot { it.trimStart().startsWith("//") }.joinToString("\n")
        assertFalse("no small 'tap to talk' text on the start screen", code.contains("Text(") || code.lowercase().contains("tap to talk"))
    }

    @Test fun homeHasTheIphoneWords() {
        val i18n = File(web, "i18n.js").readText()
        assertTrue("talk hint = web", i18n.contains("\"talkHint\": \"$TALK_HINT\""))
        assertTrue("tagline = web", i18n.contains("\"tagline\": \"$TAGLINE\""))
        assertTrue("Tap to talk = web", i18n.contains("\"talk\": \"Tap to talk\"") && talkLabel("off", false, false) == "Tap to talk")
        val ai = File(web, "ai.js").readText()
        for (st in listOf("speaking" to "Speaking… tap to end", "searching" to "Searching… tap to end", "listening" to "Listening… tap to end")) {
            assertTrue(ai.contains("'${st.second}'")); assertEquals(st.second, talkLabel(st.first, false, false))
        }
        assertTrue(File(web, "turntalk.js").readText().contains("'Listening… tap to stop'") && talkLabel("off", true, false) == "Listening… tap to stop")
        assertEquals("Hello, Nati", greetLine("Nati", "en")); assertEquals("Hello", greetLine(null, "en"))
        assertTrue(File(web, "menu.js").readText().contains("'Hello, ' + name"))
        val html = File(web, "pages/index.html").readText()
        // the sidebar: the same group titles, and every Android item uses the iPhone's word + VoiceOver name
        for ((group, items) in menuGroups(true, 0)) {
            assertTrue("group $group", html.contains(">$group</h2>"))
            for (m in items) assertTrue("menu item ${m.label}", html.contains("aria-label=\"${m.description.replace("'", "&#39;")}\">${m.label}</button>") || html.contains("aria-label=\"${m.description}\">${m.label}</button>") || html.contains(">${m.label}</button>"))
        }
        val home = File(root, "ui/screens/HomeScreen.kt").readText()
        assertTrue("wide yellow Search like the iPhone", Regex("BigButton\\(\"Search\".*description = \"Search: say what you want to buy\", accent = true").containsMatchIn(home))
        assertTrue(html.contains("aria-label=\"Search: say what you want to buy\">Search</button>"))
        assertTrue("Menu button like the iPhone", home.contains("\"☰ Menu\", \"Menu: More options, settings and help\"") && html.contains("aria-label=\"Menu: More options, settings and help\""))
    }

    @Test fun talkButtonColoursFollowTheIphoneStates() {
        val c = File(root, "ui/components/Components.kt").readText()
        assertTrue("yellow when idle", c.contains("Triple(AinColors.ACCENT, AinColors.ACCENT_FG, AinColors.ACCENT)"))
        assertTrue("light blue while the live call is on (body.ai-on #talk)", c.contains("Triple(AinColors.LIVE_ON, AinColors.ACCENT_FG, AinColors.LIVE_ON)"))
        assertTrue("navy + gold while the wave moves (body.wave-on #talk)", c.contains("Triple(AinColors.NAVY, AinColors.GOLD_LIGHT, AinColors.GOLD)"))
        assertTrue("190 dp like the web's 190px", c.contains(".height(if (showWave) (if (wave != null) STRIP_DP.dp else 190.dp) else 96.dp)"))
    }
}
