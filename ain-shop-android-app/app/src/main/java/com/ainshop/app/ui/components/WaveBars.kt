package com.ainshop.app.ui.components

import android.provider.Settings
import androidx.compose.animation.core.LinearEasing
import androidx.compose.animation.core.RepeatMode
import androidx.compose.animation.core.animateFloat
import androidx.compose.animation.core.infiniteRepeatable
import androidx.compose.animation.core.rememberInfiniteTransition
import androidx.compose.animation.core.tween
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.remember
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import kotlin.math.PI
import kotlin.math.sin

// AIN Shop — the gold/navy wave (apply-five item 3, Dec 22, 2026). Same look as the web
// wave.js + styles.css (Nati chose option 1): 9 rounded gold bars on navy. Listening =
// slow low ripple, speaking = livelier wave, searching = every bar breathes on the 3.2 s
// cycle of the searching sound. Decorative only: clearAndSetSemantics {} — TalkBack never
// lands on it; the Talk button's own words still say the state. Remove animations
// (Android's Reduce Motion) = the bars stand still.
object Wave {
    const val BARS = 9
    val NAVY = Color(0xFF09122B)
    val GOLD = Color(0xFFE8C478)
    val DEEP = Color(0xFFB38C45)
    val LIGHT = Color(0xFFFDEEC6)
    const val CYCLE_MS = 3200   // = WaitSound.CYCLE_MS
    /** Resting bar heights (fraction of the strip), centre tallest — same as the web CSS. */
    val BASE = listOf(0.22f, 0.30f, 0.38f, 0.46f, 0.52f, 0.46f, 0.38f, 0.30f, 0.22f)

    /** Pure: which wave shows (null = none). Same rule as wave.js stateFor. */
    fun stateFor(liveCard: String, isListening: Boolean, isSpeaking: Boolean, searching: Boolean): String? = when {
        liveCard == "speaking" || (liveCard == "off" && isSpeaking) -> "speaking"
        liveCard == "searching" || searching -> "searching"
        liveCard == "listening" || (liveCard == "off" && isListening) -> "listening"
        else -> null
    }
    fun periodMs(state: String?) = when (state) { "speaking" -> 1100; "searching" -> CYCLE_MS; else -> 2400 }
    fun color(i: Int) = when (i % 3) { 1 -> DEEP; 2 -> LIGHT; else -> GOLD }

    /** Pure: one bar's height scale at a phase (0..1) of its state's cycle. */
    fun scale(state: String?, phase: Float, i: Int, reduceMotion: Boolean): Float {
        if (state == null || reduceMotion) return 1f
        return when (state) {
            "searching" -> {
                // rise 31% of the cycle (1.0 s), fall to 62% (1.0 s), rest (1.2 s) — like the breath
                val p = ((phase - (4 - i) * (4 - i) * 0.004f) % 1f + 1f) % 1f
                when {
                    p < 0.31f -> 0.6f + 1.5f * (p / 0.31f)
                    p < 0.62f -> 2.1f - 1.5f * ((p - 0.31f) / 0.31f)
                    else -> 0.6f
                }
            }
            "speaking" -> 1.6f + 1.0f * sin(2 * PI * (phase + i * 0.11)).toFloat()
            else -> 0.9f + 0.35f * sin(2 * PI * (phase + i * 0.112)).toFloat()
        }
    }
}

@Composable
fun WaveBars(state: String?, modifier: Modifier = Modifier, height: Dp = 44.dp) {
    val ctx = LocalContext.current
    val reduce = remember {
        runCatching { Settings.Global.getFloat(ctx.contentResolver, Settings.Global.ANIMATOR_DURATION_SCALE, 1f) == 0f }.getOrDefault(false)
    }
    val t = rememberInfiniteTransition(label = "wave")
    val phase by t.animateFloat(0f, 1f, infiniteRepeatable(tween(Wave.periodMs(state), easing = LinearEasing), RepeatMode.Restart), label = "phase")
    Canvas(modifier.fillMaxWidth().height(height).clearAndSetSemantics { }) {
        val n = Wave.BARS
        val barW = (size.width * 0.8f / n * 0.55f).coerceIn(6f, 14.dp.toPx())
        val gap = (size.width * 0.8f - barW * n) / (n - 1)
        val x0 = size.width * 0.1f
        for (i in 0 until n) {
            val h = (size.height * Wave.BASE[i] * Wave.scale(state, phase, i, reduce)).coerceIn(barW, size.height)
            val x = x0 + i * (barW + gap)
            drawRoundRect(
                color = if (state == null) Wave.color(i).copy(alpha = 0.35f) else Wave.color(i),
                topLeft = Offset(x, (size.height - h) / 2f), size = Size(barW, h), cornerRadius = CornerRadius(barW / 2f),
            )
        }
    }
}
