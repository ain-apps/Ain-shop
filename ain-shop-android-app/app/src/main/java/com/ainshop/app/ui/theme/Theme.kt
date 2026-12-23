package com.ainshop.app.ui.theme

import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.darkColorScheme
import androidx.compose.material3.Typography
import androidx.compose.runtime.Composable
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.sp

// AIN Shop — the look, the SAME as the iPhone (phase 2, Dec 22, 2026).
// Nati's test: "colors not same". Android used a deep green on warm white; the
// iPhone app is the website: white on black with the yellow/gold accent
// (styles.css :root), the light blue live-call button, and the navy/gold wave.
// These hex values are checked against the web files by ThemeParityTest
// (parity/theme.json, made by make-parity-fixtures.mjs from styles.css + wave.js).
// Dark only, like the iPhone app (.preferredColorScheme(.dark)).
object AinColors {
    // styles.css :root
    val BG = Color(0xFF000000)          // --bg
    val FG = Color(0xFFFFFFFF)          // --fg
    val ACCENT = Color(0xFFFFD400)      // --accent (Talk + Search buttons, focus, group titles)
    val ACCENT_FG = Color(0xFF000000)   // --accent-fg
    val MUTED = Color(0xFFD9D9D9)       // --muted
    val CARD = Color(0xFF141414)        // --card
    val LINE = Color(0xFF555555)        // --line
    val OK = Color(0xFF7CFC9A)          // --ok
    val WARN = Color(0xFFFFB36B)        // --warn
    // body.ai-on #talk: the live (Better voice) call is on
    val LIVE_ON = Color(0xFFB3BEFF)
    // the wave (wave.js / styles.css body.wave-on #talk)
    val NAVY = Color(0xFF09122B)
    val GOLD = Color(0xFFE8C478)
    val GOLD_DEEP = Color(0xFFB38C45)
    val GOLD_LIGHT = Color(0xFFFDEEC6)

    /** name -> "#RRGGBB" (for the parity test). */
    fun hex(): Map<String, String> = mapOf(
        "bg" to BG, "fg" to FG, "accent" to ACCENT, "accent-fg" to ACCENT_FG, "muted" to MUTED, "card" to CARD,
        "line" to LINE, "ok" to OK, "warn" to WARN, "live-on" to LIVE_ON, "navy" to NAVY, "gold" to GOLD,
        "gold-deep" to GOLD_DEEP, "gold-light" to GOLD_LIGHT,
    ).mapValues { (_, c) -> toHex(c) }

    fun toHex(c: Color): String {
        fun ch(v: Float) = Math.round(v * 255).coerceIn(0, 255)
        return "#%02X%02X%02X".format(ch(c.red), ch(c.green), ch(c.blue))
    }
}

private val AinDark = darkColorScheme(
    primary = AinColors.ACCENT,
    onPrimary = AinColors.ACCENT_FG,
    primaryContainer = AinColors.CARD,
    onPrimaryContainer = AinColors.FG,
    secondary = AinColors.FG,
    onSecondary = AinColors.BG,
    background = AinColors.BG,
    onBackground = AinColors.FG,
    surface = AinColors.BG,
    onSurface = AinColors.FG,
    surfaceVariant = AinColors.CARD,
    onSurfaceVariant = AinColors.MUTED,
    outline = AinColors.LINE,
    error = AinColors.WARN,
    onError = AinColors.BG,
)

// Large by default (the web body is max(22px, 1.294rem)). A blind or low-vision
// shopper never has to squint at this app.
private val AinTypography = Typography(
    displayLarge = TextStyle(fontSize = 34.sp, fontWeight = FontWeight.Bold),
    headlineMedium = TextStyle(fontSize = 30.sp, fontWeight = FontWeight.SemiBold),
    titleLarge = TextStyle(fontSize = 28.sp, fontWeight = FontWeight.Bold),
    titleMedium = TextStyle(fontSize = 24.sp, fontWeight = FontWeight.Bold),
    titleSmall = TextStyle(fontSize = 22.sp, fontWeight = FontWeight.Bold),
    bodyLarge = TextStyle(fontSize = 22.sp),
    bodyMedium = TextStyle(fontSize = 20.sp),
    labelLarge = TextStyle(fontSize = 24.sp, fontWeight = FontWeight.ExtraBold),
    labelMedium = TextStyle(fontSize = 20.sp),
)

@Composable
fun AinShopTheme(content: @Composable () -> Unit) {
    MaterialTheme(colorScheme = AinDark, typography = AinTypography, content = content)
}
