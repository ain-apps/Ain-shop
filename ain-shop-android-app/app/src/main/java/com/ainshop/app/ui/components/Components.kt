package com.ainshop.app.ui.components

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.*
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.role
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.unit.sp
import com.ainshop.app.ui.theme.AinColors
import androidx.compose.ui.unit.dp
import com.ainshop.app.data.Product
import com.ainshop.app.util.Money

// AIN Shop — the shared pieces. Every button is at least 64dp tall
// (a big touch target), every control has a TalkBack label, and every
// screen is usable by voice alone — these pieces are the visual half of
// that promise.

/** A big button: 64dp tall, large text, TalkBack label. Same looks as the web (styles.css):
 *  default = white with black words (button), secondary = white outline on black
 *  (.mainBtn / .camBtn), accent = yellow with black words (.searchBtn). */
@Composable
fun BigButton(
    text: String,
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
    enabled: Boolean = true,
    secondary: Boolean = false,
    description: String? = null,
    accent: Boolean = false,
) {
    val shape = RoundedCornerShape(if (secondary) 20.dp else 16.dp)
    val colors = when {
        accent -> ButtonDefaults.buttonColors(containerColor = AinColors.ACCENT, contentColor = AinColors.ACCENT_FG)
        secondary -> ButtonDefaults.buttonColors(containerColor = AinColors.BG, contentColor = AinColors.FG)
        else -> ButtonDefaults.buttonColors(containerColor = AinColors.FG, contentColor = AinColors.BG)
    }
    Button(
        onClick = onClick,
        enabled = enabled,
        modifier = modifier
            .fillMaxWidth()
            .heightIn(min = 64.dp)
            .semantics {
                contentDescription = description ?: text
                role = Role.Button
            },
        shape = shape,
        border = BorderStroke(3.dp, if (accent) AinColors.ACCENT else AinColors.FG),
        colors = colors,
    ) {
        WholeWords(text, MaterialTheme.typography.labelLarge)
    }
}

/** The words on the big Talk button — the web's exact words (ai.js ui() + turntalk.js setLabel). */
fun talkLabel(liveCard: String, isListening: Boolean, isSpeaking: Boolean): String = when (liveCard) {
    "connecting" -> "Connecting…"
    "listening" -> "Listening… tap to end"
    "speaking" -> "Speaking… tap to end"
    "searching" -> "Searching… tap to end"
    "mic" -> com.ainshop.app.rules.MicHealth.line("card", "en")              // test 134: never "Listening" over a dead mic
    "mic-restart" -> com.ainshop.app.rules.MicHealth.line("restarting", "en")
    else -> when {
        isListening -> "Listening… tap to stop"
        isSpeaking -> "Speaking… tap to stop"
        else -> "Tap to talk"
    }
}

/** The big "talk" button, the iPhone's: yellow with the mic ring and "Tap to talk";
 *  light blue while the Better live call is on; navy + gold while the wave moves. */
/** Test 137 round 2: the Talk button height while it is the wave strip (= web 92-96px). */
const val STRIP_DP = 96

@Composable
fun TalkButton(
    isListening: Boolean,
    isSpeaking: Boolean,
    handsFree: Boolean,
    onTalk: () -> Unit,
    onStop: () -> Unit,
    modifier: Modifier = Modifier,
    /** Better live voice: off | connecting | listening | speaking | searching (whole words, read by TalkBack). */
    liveCard: String = "off",
    /** Apply-five item 3: a search is running (the wave breathes). */
    searching: Boolean = false,
    /** The wave strip (Home). Off = the old 96 dp button (mini window, results list). */
    showWave: Boolean = false,
) {
    Column(modifier = modifier) {
        val label = talkLabel(liveCard, isListening, isSpeaking)
        // Apply-five item 3: the gold/navy wave sits in its own strip above the words (the
        // button is a fixed 136 dp+, so nothing moves when the wave comes and goes).
        val wave = if (showWave) Wave.stateFor(liveCard, isListening, isSpeaking, searching) else null
        val (bg, fg, edge) = when {
            wave != null -> Triple(AinColors.NAVY, AinColors.GOLD_LIGHT, AinColors.GOLD)
            liveCard != "off" && liveCard != "connecting" -> Triple(AinColors.LIVE_ON, AinColors.ACCENT_FG, AinColors.LIVE_ON)
            else -> Triple(AinColors.ACCENT, AinColors.ACCENT_FG, AinColors.ACCENT)
        }
        Button(
            onClick = { if (liveCard != "off" || isListening || isSpeaking) onStop() else onTalk() },
            modifier = Modifier
                .fillMaxWidth()
                .height(if (showWave) (if (wave != null) STRIP_DP.dp else 190.dp) else 96.dp)   // test 137 round 2: the short wave strip while Listening / Speaking / Searching
                .semantics { contentDescription = label; role = Role.Button },
            shape = RoundedCornerShape(32.dp),
            border = BorderStroke(3.dp, edge),
            colors = ButtonDefaults.buttonColors(containerColor = bg, contentColor = fg),
        ) {
            Column(horizontalAlignment = androidx.compose.ui.Alignment.CenterHorizontally) {
                if (showWave && wave != null) {
                    // Test 137 round 2 (= web): only the wave on screen; TalkBack still reads the words (contentDescription above).
                    WaveBars(wave, height = 60.dp)
                } else {
                    if (showWave) { MicRing(fg); Spacer(Modifier.height(6.dp)) }
                    Text(label, style = MaterialTheme.typography.titleLarge.copy(fontSize = 34.sp), textAlign = androidx.compose.ui.text.style.TextAlign.Center)
                }
            }
        }
    }
}

/** The web's mic symbol (#talk .mic): a ring with a rounded bar, in the text colour. Decorative. */
@Composable
fun MicRing(color: androidx.compose.ui.graphics.Color) {
    androidx.compose.foundation.Canvas(Modifier.size(64.dp).clearAndSetSemantics { }) {
        val stroke = 7.dp.toPx()
        drawCircle(color, radius = size.minDimension / 2 - stroke / 2, style = androidx.compose.ui.graphics.drawscope.Stroke(stroke))
        val w = 16.dp.toPx(); val h = 28.dp.toPx()
        drawRoundRect(color, topLeft = androidx.compose.ui.geometry.Offset(center.x - w / 2, center.y - h / 2 - 3.dp.toPx()), size = androidx.compose.ui.geometry.Size(w, h), cornerRadius = androidx.compose.ui.geometry.CornerRadius(w / 2, w / 2))
    }
}

/** What the app just said, in large text — the spoken answer, written. */
@Composable
fun SpokenText(text: String, modifier: Modifier = Modifier) {
    if (text.isBlank()) return
    Card(
        modifier = modifier.fillMaxWidth(),
        colors = CardDefaults.cardColors(containerColor = AinColors.CARD, contentColor = AinColors.FG),
        border = BorderStroke(3.dp, AinColors.LINE),
    ) {
        Text(
            text,
            style = MaterialTheme.typography.bodyLarge,
            modifier = Modifier.padding(20.dp),
        )
    }
}

/** One search result: title, price, store, rating, stock, and the
 *  actions — every one of them also works by voice. */
@Composable
fun ProductCard(
    product: Product,
    index: Int,
    onHear: () -> Unit,
    onBuy: () -> Unit,
    onAddToList: () -> Unit,
    onWatch: () -> Unit,
    onReviews: () -> Unit,
    onCompare: (() -> Unit)?,
    onPriceHistory: () -> Unit,
    onCallStore: () -> Unit,
    onReturnWindow: () -> Unit,
    onWatchBackInStock: (() -> Unit)?,
    onAisle: () -> Unit,
    modifier: Modifier = Modifier,
) {
    Card(
        modifier = modifier
            .fillMaxWidth()
            .semantics { contentDescription = "${index + 1}. ${product.title}, ${Money.speak(product.price, product.currency)} at ${product.store}" },
    ) {
        Column(Modifier.padding(16.dp)) {
            Text("${index + 1}. ${product.title}", style = MaterialTheme.typography.titleMedium)
            Spacer(Modifier.height(8.dp))
            Text(
                Money.format(product.price, product.currency) + "  •  " + product.store,
                style = MaterialTheme.typography.titleSmall,
            )
            val rating = product.rating?.let { "$it stars" + (product.reviews?.let { r -> " from $r reviews" } ?: "") }
            val stock = when (product.inStock) { true -> "In stock"; false -> "Out of stock"; null -> null }
            val bits = listOfNotNull(rating, stock, product.delivery?.takeIf { it.isNotBlank() })
            if (bits.isNotEmpty()) {
                Spacer(Modifier.height(4.dp))
                Text(bits.joinToString("  •  "), style = MaterialTheme.typography.bodyMedium)
            }
            Spacer(Modifier.height(12.dp))
            Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                OutlinedButton(
                    onClick = onHear,
                    modifier = Modifier.weight(1f).height(56.dp)
                        .semantics { contentDescription = "Hear ${product.title} in detail" },
                ) { Text("Hear it") }
                Button(
                    onClick = onBuy,
                    modifier = Modifier.weight(1f).height(56.dp)
                        .semantics { contentDescription = "Buy ${product.title} at ${product.store}" },
                ) { Text("Buy at ${product.store}") }
            }
            Spacer(Modifier.height(8.dp))
            Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                OutlinedButton(
                    onClick = onAddToList,
                    modifier = Modifier.weight(1f).height(56.dp)
                        .semantics { contentDescription = "Add ${product.title} to my list" },
                ) { Text("Save to list") }
                OutlinedButton(
                    onClick = onWatch,
                    modifier = Modifier.weight(1f).height(56.dp)
                        .semantics { contentDescription = "Watch the price of ${product.title}" },
                ) { Text("Watch price") }
            }
            Spacer(Modifier.height(8.dp))
            // One full-width action per row: big targets (56dp), whole words
            // at any text size (no squeezed three-across buttons that break
            // words), and a TalkBack label that names the product.
            ActionRow("Reviews", "What buyers say about ${product.title}", onReviews)
            ActionRow("Was it cheaper?", "Was ${product.title} cheaper before", onPriceHistory)
            ActionRow("Call store", "Call ${product.store}", onCallStore)
            if (onCompare != null) ActionRow("Compare", "Compare ${product.title} with the next result", onCompare)
            ActionRow("Return window", "How long I have to return ${product.title}", onReturnWindow)
            if (onWatchBackInStock != null) ActionRow("Tell me when back", "Tell me when ${product.title} is back in stock", onWatchBackInStock)
            ActionRow("Where is it in the store?", "Where is ${product.title} in the store", onAisle)
        }
    }
}

/** A full-width secondary action: 56dp tall, one line of whole words. */
@Composable
fun ActionRow(text: String, description: String, onClick: () -> Unit) {
    TextButton(
        onClick = onClick,
        modifier = Modifier.fillMaxWidth().heightIn(min = 56.dp)
            .semantics { contentDescription = description; role = Role.Button },
    ) { WholeWords(text, MaterialTheme.typography.labelLarge) }
}

/**
 * Button text that never breaks inside a word (iPhone build 130 fix:
 * "Camer a", "questi on"). Words wrap only at spaces; a single word that is
 * too wide is shrunk a little instead of being cut. Hyphenation off.
 */
@Composable
fun WholeWords(text: String, style: androidx.compose.ui.text.TextStyle, maxLines: Int = 2) {
    var scaled by androidx.compose.runtime.remember(text) { androidx.compose.runtime.mutableStateOf(style) }
    Text(
        text,
        style = scaled.copy(
            lineBreak = androidx.compose.ui.text.style.LineBreak.Heading,
            hyphens = androidx.compose.ui.text.style.Hyphens.None,
        ),
        maxLines = maxLines,
        softWrap = true,
        textAlign = androidx.compose.ui.text.style.TextAlign.Center,
        onTextLayout = { r ->
            // A word broken across lines, or cut off: shrink the text 10% and retry.
            val brokeWord = (0 until r.lineCount - 1).any { i ->
                val end = r.getLineEnd(i, visibleEnd = true)
                end in 1 until text.length && text[end - 1].isLetterOrDigit() && text[end].isLetterOrDigit()
            }
            if ((brokeWord || r.hasVisualOverflow) && scaled.fontSize.value > 12f) {
                scaled = scaled.copy(fontSize = scaled.fontSize * 0.9f)
            }
        },
    )
}

/** A row in a list screen (shopping list, watchlist, history). */
@Composable
fun ListRow(
    title: String,
    subtitle: String?,
    actionLabel: String,
    onAction: () -> Unit,
    modifier: Modifier = Modifier,
) {
    Card(modifier = modifier.fillMaxWidth()) {
        Row(
            Modifier.fillMaxWidth().padding(16.dp),
            horizontalArrangement = Arrangement.SpaceBetween,
        ) {
            Column(Modifier.weight(1f)) {
                Text(title, style = MaterialTheme.typography.titleSmall)
                if (!subtitle.isNullOrBlank()) {
                    Text(subtitle, style = MaterialTheme.typography.bodyMedium)
                }
            }
            TextButton(
                onClick = onAction,
                modifier = Modifier.heightIn(min = 56.dp).semantics { contentDescription = "$actionLabel $title"; role = Role.Button },
            ) { WholeWords(actionLabel, MaterialTheme.typography.labelLarge, maxLines = 1) }
        }
    }
}
