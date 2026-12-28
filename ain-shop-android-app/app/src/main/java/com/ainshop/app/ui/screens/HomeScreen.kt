package com.ainshop.app.ui.screens

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.Text
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.role
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.dp
import androidx.compose.ui.window.Dialog
import androidx.compose.ui.window.DialogProperties
import com.ainshop.app.data.Languages
import com.ainshop.app.ui.AppViewModel
import com.ainshop.app.ui.components.BigButton
import com.ainshop.app.ui.components.SpokenText
import com.ainshop.app.ui.components.TalkButton
import com.ainshop.app.ui.components.WholeWords
import com.ainshop.app.ui.theme.AinColors
import com.ainshop.app.voice.VoiceAction

// AIN Shop — home, the SAME screen as the iPhone (phase 2, Dec 22, 2026; web
// pages/index.html + styles.css, build 130). Nati: "colors not same … check every
// feature, make sure Android identical to iPhone". Top to bottom, like the page:
//   header: AIN Shop · Language · ☰ Menu (the sidebar: My shopping / Stores and
//           deals / Help and feedback / Settings — the same words as the iPhone)
//   "Hello, <name>" (menu.js greetLine)
//   Search (wide, yellow) + Camera / Ask / Share / List (white outline, whole words,
//           full TalkBack names)
//   what she just said (status) · "Starts a voice conversation…" · the tagline
//   the big yellow Talk button, fixed at the bottom, always in the same place.
// Everything here also works by voice; the buttons are the visual half.

@Composable
fun HomeScreen(viewModel: AppViewModel) {
    val state by viewModel.state.collectAsState()
    var menuOpen by remember { mutableStateOf(false) }
    Box(Modifier.fillMaxSize().background(AinColors.BG)) {
        Column(
            modifier = Modifier
                .fillMaxSize()
                .verticalScroll(rememberScrollState())
                .padding(start = 18.dp, end = 18.dp, top = 12.dp, bottom = if (waveStrip(state)) 136.dp else 230.dp),   // room so nothing hides behind the Talk button (test 137 round 2: less while it is the short wave strip)
            verticalArrangement = Arrangement.spacedBy(12.dp),
        ) {
            // header
            // Test 137 round 2 (= web index.html): ☰ Menu fixed top-left, the name fixed top-right, in
            // every language (laid out left-to-right on purpose — one place to learn). Language left the
            // top row: Menu → Settings and voice; a first-use button below until a language is chosen.
            androidx.compose.runtime.CompositionLocalProvider(androidx.compose.ui.platform.LocalLayoutDirection provides androidx.compose.ui.unit.LayoutDirection.Ltr) {
                Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                    HeaderButton("☰ Menu", "Menu: More options, settings and help") { menuOpen = true }
                    Text("AIN Shop", style = MaterialTheme.typography.titleLarge, color = AinColors.FG, textAlign = androidx.compose.ui.text.style.TextAlign.End, modifier = Modifier.weight(1f).semantics { heading() })
                }
            }
            if (!state.languageChosen) {
                Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.Center) {
                    HeaderButton("🌐 " + (Languages.ALL.firstOrNull { it.code == state.language }?.englishName ?: "English"), "Language") { viewModel.dispatch(VoiceAction.Settings) }
                }
            }
            androidx.compose.material3.HorizontalDivider(thickness = 2.dp, color = AinColors.LINE)
            Text(
                greetLine(state.userName, state.language),
                style = MaterialTheme.typography.titleMedium, color = AinColors.FG,
                modifier = Modifier.semantics { heading() },
            )
            // Search + the same four front buttons as the iPhone (build 130): short whole
            // words on screen — Camera / Ask / Share / List — and the full names for TalkBack
            // ("Take a picture", "Ask a question", "Share AIN Shop", "Shopping list").
            BigButton("Search", onClick = { viewModel.startHandsFree() }, modifier = Modifier.heightIn(min = 96.dp), description = "Search: say what you want to buy", accent = true)
            Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(14.dp)) {
                BigButton("Camera", onClick = { viewModel.dispatch(VoiceAction.Identify) }, modifier = Modifier.weight(1f).heightIn(min = 104.dp), description = "Take a picture", secondary = true)
                BigButton("Ask", onClick = { viewModel.startHandsFree() }, modifier = Modifier.weight(1f).heightIn(min = 104.dp), description = "Ask a question", secondary = true)
            }
            Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(14.dp)) {
                BigButton("Share", onClick = { viewModel.shareApp() }, modifier = Modifier.weight(1f).heightIn(min = 104.dp), description = "Share AIN Shop", secondary = true)
                BigButton("List", onClick = { viewModel.dispatch(VoiceAction.MyList) }, modifier = Modifier.weight(1f).heightIn(min = 104.dp), description = "Shopping list", secondary = true)
            }
            SpokenText(state.lastSpoken)
            if (state.query.isNotBlank() && state.results.isNotEmpty()) {
                BigButton(
                    text = "Back to ${state.query} — ${state.totalResults} results",
                    onClick = { viewModel.dispatch(VoiceAction.Search(state.query)) },
                    secondary = true,
                )
            }
            Text(TALK_HINT, style = MaterialTheme.typography.bodyMedium, color = AinColors.MUTED)
            Text(TAGLINE, style = MaterialTheme.typography.bodyLarge, color = AinColors.FG)
            state.place?.let { place ->
                Text(
                    "Your place: " + listOf(place.city, place.zip).filter { it.isNotBlank() }.joinToString(" "),
                    style = MaterialTheme.typography.bodyMedium, color = AinColors.MUTED,
                )
            }
        }
        // The big talk button never moves: fixed at the bottom centre (styles.css #talk).
        TalkButton(
            isListening = state.isListening,
            isSpeaking = state.isSpeaking,
            handsFree = state.handsFree,
            onTalk = { viewModel.startHandsFree() },
            onStop = { viewModel.stopHandsFree(); viewModel.stopSpeaking() },
            liveCard = state.liveCard,
            searching = state.searching,
            showWave = true,
            modifier = Modifier.align(Alignment.BottomCenter).fillMaxWidth().background(AinColors.BG).navigationBarsPadding().padding(start = 18.dp, end = 18.dp, bottom = 10.dp, top = 6.dp),
        )
        if (menuOpen) MenuSheet(viewModel, state.results.isNotEmpty(), state.currentIndex) { menuOpen = false }
    }
}

/** Test 137 round 2: the Talk button is the short wave strip right now (Listening / Speaking / Searching). */
fun waveStrip(state: com.ainshop.app.ui.UiState): Boolean = com.ainshop.app.ui.components.Wave.stateFor(state.liveCard, state.isListening, state.isSpeaking, state.searching) != null

const val TALK_HINT = "Starts a voice conversation. Say what you want to buy."
const val TAGLINE = "Shop by voice. You choose, the store sells."

/** menu.js greetLine: "Hello, <name>" (שלום in Hebrew), "Hello" with no name. */
fun greetLine(name: String?, lang: String): String {
    val he = lang == "he"
    return if (!name.isNullOrBlank()) (if (he) "שלום, $name" else "Hello, $name") else (if (he) "שלום" else "Hello")
}

@Composable
private fun HeaderButton(text: String, description: String, onClick: () -> Unit) {
    OutlinedButton(
        onClick = onClick,
        modifier = Modifier.heightIn(min = 60.dp).semantics { contentDescription = description; role = Role.Button },
        border = BorderStroke(3.dp, AinColors.FG),
        colors = ButtonDefaults.outlinedButtonColors(contentColor = AinColors.FG),
    ) { WholeWords(text, MaterialTheme.typography.labelMedium, maxLines = 1) }
}

/**
 * The sidebar behind ☰ Menu — the iPhone's groups and words (index.html sideDlg).
 * Only what works on Android today is listed; the iPhone items Android does not
 * have yet (My cart, Family list, Weekly shop, Reminders, Recipe to cart, Spent this
 * month, Find a cheaper one, Kosher symbol, Gift finder, Email us feedback, Replay
 * the tour) are named in the phase-2 parity report, never shown as dead buttons.
 */
@Composable
fun MenuSheet(viewModel: AppViewModel, hasResults: Boolean, currentIndex: Int, onClose: () -> Unit) {
    fun go(a: VoiceAction) { onClose(); viewModel.dispatch(a) }
    Dialog(onDismissRequest = onClose, properties = DialogProperties(usePlatformDefaultWidth = false)) {
        Column(
            Modifier.fillMaxSize().background(AinColors.BG).verticalScroll(rememberScrollState()).padding(18.dp),
            verticalArrangement = Arrangement.spacedBy(10.dp),
        ) {
            Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
                Text("Menu", style = MaterialTheme.typography.titleLarge, color = AinColors.FG, modifier = Modifier.weight(1f).semantics { heading() })
                HeaderButton("✕ Close", "Close menu", onClose)
            }
            for ((group, items) in menuGroups(hasResults, currentIndex)) {
                Text(group, style = MaterialTheme.typography.titleMedium, color = AinColors.ACCENT, modifier = Modifier.padding(top = 16.dp).semantics { heading() })
                for (it in items) BigButton(it.label, onClick = { go(it.action) }, description = it.description, secondary = true, modifier = Modifier.heightIn(min = 72.dp))
            }
        }
    }
}

data class MenuItem(val label: String, val description: String, val action: VoiceAction)

/** The sidebar's groups and words, the iPhone's (index.html sideDlg). */
fun menuGroups(hasResults: Boolean, currentIndex: Int): List<Pair<String, List<MenuItem>>> {
    val idx = if (currentIndex >= 0) currentIndex else 0
    return listOf(
        "My shopping" to listOf(
            MenuItem("Shopping list", "Shopping list", VoiceAction.MyList),
            MenuItem("Buy again", "Buy again", VoiceAction.BuyAgain),
            MenuItem("Price watches", "Price watches: check for price drops", VoiceAction.CheckWatchlist),
        ),
        "Stores and deals" to listOfNotNull(
            MenuItem("Scan barcode", "Scan barcode", VoiceAction.ScanBarcode),
            MenuItem("What's on sale", "What's on sale", VoiceAction.Deals),
            MenuItem("Daily roundup", "Daily roundup: what dropped today", VoiceAction.Roundup),
            MenuItem("Coupons", "Coupons: find me a coupon", VoiceAction.FindCoupon(null)),
            MenuItem("Stores near me", "Stores near me", VoiceAction.StoresNearMe),
            MenuItem("Call a store", "Call a store", VoiceAction.CallStore(null)),
            MenuItem("Track my delivery", "Track my delivery", VoiceAction.TrackOrder(null)),
            MenuItem("Return an item", "Return an item", VoiceAction.ReturnItem(null)),
            if (hasResults) MenuItem("Compare these", "Compare these side by side", VoiceAction.Compare(idx, idx + 1)) else null,
            if (hasResults) MenuItem("Reviews", "Reviews: what do buyers say about this", VoiceAction.ReadReviews(idx)) else null,
        ),
        "Help and feedback" to listOf(
            MenuItem("Help: what can I say", "Help: what can I say", VoiceAction.Help),
            MenuItem("Delete my account", "Delete my account and my data", VoiceAction.DeleteData),
        ),
        "Settings" to listOf(
            MenuItem("Settings", "Settings", VoiceAction.Settings),
            MenuItem("Language", "Language", VoiceAction.Settings),
            MenuItem("My sizes", "My sizes: what are my sizes", VoiceAction.MySizes(null)),
            MenuItem("Keep talking in background", "Keep talking in background: a small window keeps talking while you use other apps", VoiceAction.MiniWindow),
        ),
    )
}
