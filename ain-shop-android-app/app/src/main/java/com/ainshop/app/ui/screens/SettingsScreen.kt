package com.ainshop.app.ui.screens

import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier
import androidx.compose.ui.Alignment
import androidx.compose.foundation.selection.toggleable
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.dp
import com.ainshop.app.data.Languages
import com.ainshop.app.ui.AppViewModel
import com.ainshop.app.voice.WaitSound
import com.ainshop.app.ui.components.BigButton
import com.ainshop.app.voice.VoiceAction

// AIN Shop — settings. Language (50), speech speed, the saved place
// (ZIP/town only), clothing sizes (on the phone only), shared memory
// on or off, the daily price-drop roundup, and deleting everything.
// Every setting is also changeable by voice; this screen is the
// visual half.

@Composable
fun SettingsScreen(viewModel: AppViewModel) {
    val state by viewModel.state.collectAsState()
    Column(
        modifier = Modifier
            .fillMaxSize()
            .verticalScroll(rememberScrollState())
            .padding(20.dp)
            .semantics { contentDescription = "Settings" },
        verticalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        Text("Settings", style = MaterialTheme.typography.displayLarge)

        Text("Language", style = MaterialTheme.typography.titleMedium)
        Text(
            "Now: ${Languages.ALL.firstOrNull { it.code == state.language }?.englishName ?: state.language}. Say \"change language to Spanish\" or pick one.",
            style = MaterialTheme.typography.bodyMedium,
        )
        LanguagePicker(
            current = state.language,
            onPick = { viewModel.setLanguageByName(it) },
        )

        Text("Speech speed", style = MaterialTheme.typography.titleMedium)
        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            listOf(
                com.ainshop.app.data.ResponseSpeed.FAST to "Fast",
                com.ainshop.app.data.ResponseSpeed.NORMAL to "Normal",
                com.ainshop.app.data.ResponseSpeed.SLOW to "Slow",
            ).forEach { (value, label) ->
                BigButton(
                    text = label,
                    onClick = { viewModel.dispatch(VoiceAction.SetSpeed(value.name.lowercase())) },
                    secondary = state.speed != value,
                    modifier = Modifier.weight(1f),
                    description = "Speech speed $label" + if (state.speed == value) ", selected" else "",
                )
            }
        }

        Text("Your place", style = MaterialTheme.typography.titleMedium)
        PlaceEditor(viewModel)

        Text("My sizes", style = MaterialTheme.typography.titleMedium)
        Text(
            "Saved on this phone only. Say \"my shirt size is large\" any time to change one.",
            style = MaterialTheme.typography.bodyMedium,
        )
        SizeEditor(viewModel)

        Row(
            Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.SpaceBetween,
        ) {
            Text("Shared memory", style = MaterialTheme.typography.titleMedium)
            Switch(
                checked = state.shareMemoryEnabled,
                onCheckedChange = { viewModel.setShareMemoryEnabled(it) },
                modifier = Modifier.semantics { contentDescription = "Shared memory, ${if (state.shareMemoryEnabled) "on" else "off"}" },
            )
        }
        Text(
            "On: answers about items other people have taught come back instantly, " +
                "and your confirmed facts can help the next person. Off: only your phone's own memory. " +
                "Only item facts are ever shared — never sizes, lists, purchases, location or names — " +
                "and only after you confirm each one.",
            style = MaterialTheme.typography.bodyMedium,
        )

        Row(
            Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.SpaceBetween,
        ) {
            Text("Daily price-drop roundup", style = MaterialTheme.typography.titleMedium)
            Switch(
                checked = state.roundupEnabled,
                onCheckedChange = { viewModel.setRoundupEnabled(it) },
                modifier = Modifier.semantics { contentDescription = "Daily price drop roundup, ${if (state.roundupEnabled) "on" else "off"}" },
            )
        }
        Text(
            "On: once a day the app reads out any price drops on your list.",
            style = MaterialTheme.typography.bodyMedium,
        )

        Row(
            Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.SpaceBetween,
        ) {
            Text("Listening beeps", style = MaterialTheme.typography.titleMedium)
            Switch(
                checked = state.beepsOn,
                onCheckedChange = { viewModel.setBeepsOn(it) },
                modifier = Modifier.semantics { contentDescription = "Listening beeps, ${if (state.beepsOn) "on" else "off"}" },
            )
        }
        Text(
            "On: a high beep when the app starts listening, a low beep when it stops — so you always know without looking.",
            style = MaterialTheme.typography.bodyMedium,
        )

        // ---- apply-five item 4: the searching sound (same choices + words as the web Settings) ----
        Text("Searching sound", style = MaterialTheme.typography.titleMedium)
        val ws = state.waitSettings
        Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            BigButton("Soft sound", onClick = { viewModel.waitSetting("breath") }, modifier = Modifier.weight(1f), description = "Searching sound: soft sound, ${if (ws.mode == "breath") "selected" else "not selected"}", secondary = ws.mode != "breath")
            BigButton("Off", onClick = { viewModel.waitSetting("off") }, modifier = Modifier.weight(1f), description = "Searching sound off, ${if (ws.mode == "off") "selected" else "not selected"}", secondary = ws.mode != "off")
        }
        Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            BigButton("Words", onClick = { viewModel.waitSetting("words") }, modifier = Modifier.weight(1f), description = "Words instead of the sound, ${if (ws.mode == "words") "selected" else "not selected"}", secondary = ws.mode != "words")
            BigButton("Vibrate", onClick = { viewModel.waitSetting("vibrate") }, modifier = Modifier.weight(1f), description = "Vibrate instead of the sound, ${if (ws.mode == "vibrate") "selected" else "not selected"}", secondary = ws.mode != "vibrate")
        }
        Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            BigButton("Quieter", onClick = { viewModel.waitSetting("quieter") }, modifier = Modifier.weight(1f), description = "Searching sound quieter", secondary = true)
            BigButton("Louder", onClick = { viewModel.waitSetting("louder") }, modifier = Modifier.weight(1f), description = "Searching sound louder", secondary = true)
        }
        BigButton("Reset sounds", onClick = { viewModel.waitSetting("reset") }, description = "Reset sounds", secondary = true)
        Text(
            "Level ${ws.level + 1} of ${WaitSound.LEVELS_DB.size}" + (if (ws.level == 0) " (quietest)" else if (ws.level == WaitSound.LEVELS_DB.size - 1) " (loudest)" else "") +
                ". A very soft breath while AIN Shop searches — only when it takes more than a second and a half. Or say: searching sound off, quieter, louder.",
            style = MaterialTheme.typography.bodyMedium,
        )

        // ---- the name, on this phone only (same as the iPhone) ----
        Text("Your name", style = MaterialTheme.typography.titleMedium)
        Text(
            if (state.userName.isNullOrBlank()) "Not saved. She asks once when you start; say \"my name is …\" any time."
            else "She greets you as ${state.userName}. Saved on this phone only — never sent anywhere.",
            style = MaterialTheme.typography.bodyMedium,
        )
        if (!state.userName.isNullOrBlank()) {
            BigButton("Forget my name", onClick = { viewModel.forgetName() }, secondary = true)
        }

        // ---- voice: ONE mode (Dec 24, 2026 — same words as the iPhone/web Settings) ----
        Text("Voice", style = MaterialTheme.typography.titleMedium)
        if (state.voiceModeLine.isNotBlank()) Text(state.voiceModeLine, style = MaterialTheme.typography.bodyLarge)
        Text(
            "One voice: the live voice greets you and listens at the same time, and you can talk over it any time. It has 30 minutes a day; after that, and when the phone is offline, the phone's own voice answers until tomorrow. To change how she sounds, ask for a man or a woman.",
            style = MaterialTheme.typography.bodyMedium,
        )

        // ---- memory: on this phone only, with your yes (Dec 24) ----
        Text("Memory", style = MaterialTheme.typography.titleMedium)
        Text(
            "She asks once before remembering anything. With your yes she keeps your sizes, brands, stores, words she got wrong and what you said you bought — on this phone only. Say \"what do you remember about me\", \"forget Nike\", \"turn off memory\" or \"delete my memory\".",
            style = MaterialTheme.typography.bodyMedium,
        )

        // ---- test 137 round 2 (= web Settings #shareSec): accent help, OFF unless he turns it on ----
        SettingSwitch(
            title = "Help AIN Shop understand accents",
            checked = state.accentHelpOn,
            onChange = { viewModel.setAccentHelp(it) },
        )
        Text(
            "Off unless you turn it on. When on, AIN Shop sends anonymous word fixes only (a misheard word and the word you meant) — never your voice, name, email, address or orders. A fix reaches other people only after the AIN Shop owner checks it. Say \"stop sharing word fixes\" any time.",
            style = MaterialTheme.typography.bodyMedium,
        )

        // ---- running low: OFF by default ----
        SettingSwitch(
            title = "Running low reminders",
            checked = state.runningLowOn,
            onChange = { viewModel.setRunningLowOn(it) },
        )
        Text(
            "Off unless you turn it on. It only counts what you tell me you bought (\"I bought milk\") and how often (\"I buy milk every week\"). It never searches or opens a store.",
            style = MaterialTheme.typography.bodyMedium,
        )
        if (state.runningLowOn) {
            Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                listOf("food" to "Food", "clothes" to "Clothes").forEach { (k, label) ->
                    BigButton(label, onClick = { viewModel.toggleRunningLowCat(k) }, secondary = k !in state.runningLowCats,
                        modifier = Modifier.weight(1f), description = "Running low for $label, " + if (k in state.runningLowCats) "on" else "off")
                }
            }
            Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                listOf("daily" to "Daily things", "all" to "Everything").forEach { (k, label) ->
                    BigButton(label, onClick = { viewModel.toggleRunningLowCat(k) }, secondary = k !in state.runningLowCats,
                        modifier = Modifier.weight(1f), description = "Running low for $label, " + if (k in state.runningLowCats) "on" else "off")
                }
            }
        }

        Text("Owner", style = MaterialTheme.typography.titleMedium)
        BigButton("Owner numbers", onClick = { viewModel.dispatch(VoiceAction.Owner) }, secondary = true)

        Text("Your data", style = MaterialTheme.typography.titleMedium)
        BigButton("Forget my place", onClick = { viewModel.forgetPlace() }, secondary = true)
        BigButton("Delete everything on this phone", onClick = { viewModel.clearAllData() }, secondary = true)

        // The same build marker as the iPhone Menu ("AIN Shop test 130"),
        // from the shared config. Also spoken: "what version is this".
        Text(
            "AIN Shop test ${com.ainshop.app.BuildConfig.TEST_BUILD}",
            style = MaterialTheme.typography.titleMedium,
            modifier = Modifier.semantics { contentDescription = "AIN Shop test ${com.ainshop.app.BuildConfig.TEST_BUILD}" },
        )
        Text(
            "AIN Shop ${com.ainshop.app.BuildConfig.VERSION_NAME}. Voice-only shopping, for the blind. " +
                "Buying opens the store's own page — AIN Shop never sees your card.",
            style = MaterialTheme.typography.bodyMedium,
        )
        BigButton("Back home", onClick = { viewModel.dispatch(VoiceAction.GoBack) }, secondary = true)
    }
}

@Composable
private fun LanguagePicker(current: String, onPick: (String) -> Unit) {
    var expanded by remember { mutableStateOf(false) }
    Box {
        BigButton(
            text = "Change language",
            onClick = { expanded = true },
            secondary = true,
        )
        DropdownMenu(expanded = expanded, onDismissRequest = { expanded = false }) {
            LazyColumn(Modifier.heightIn(max = 320.dp)) {
                items(Languages.ALL) { language ->
                    DropdownMenuItem(
                        text = {
                            Text(
                                language.name +
                                    if (language.englishName != language.name) " (${language.englishName})" else "" +
                                    if (language.code == current) " — now" else ""
                            )
                        },
                        onClick = { onPick(language.name); expanded = false },
                    )
                }
            }
        }
    }
}

@Composable
private fun PlaceEditor(viewModel: AppViewModel) {
    val state by viewModel.state.collectAsState()
    var zip by remember { mutableStateOf(state.place?.zip ?: "") }
    var city by remember { mutableStateOf(state.place?.city ?: "") }
    OutlinedTextField(
        value = zip,
        onValueChange = { zip = it },
        label = { Text("ZIP code") },
        singleLine = true,
        modifier = Modifier.fillMaxWidth(),
    )
    OutlinedTextField(
        value = city,
        onValueChange = { city = it },
        label = { Text("Town or city") },
        singleLine = true,
        modifier = Modifier.fillMaxWidth(),
    )
    BigButton(
        text = "Save my place",
        onClick = { viewModel.savePlace(zip.trim(), city.trim()) },
        secondary = true,
    )
    BigButton(
        text = "Use my phone's location",
        onClick = { viewModel.fetchPhoneLocation() },
        secondary = true,
    )
}

@Composable
private fun SizeEditor(viewModel: AppViewModel) {
    val state by viewModel.state.collectAsState()
    var shirt by remember { mutableStateOf(state.sizes?.shirt ?: "") }
    var pants by remember { mutableStateOf(state.sizes?.pantsWaist ?: "") }
    var shoe by remember { mutableStateOf(state.sizes?.shoe ?: "") }
    OutlinedTextField(
        value = shirt,
        onValueChange = { shirt = it },
        label = { Text("Shirt size (e.g. Large)") },
        singleLine = true,
        modifier = Modifier.fillMaxWidth(),
    )
    OutlinedTextField(
        value = pants,
        onValueChange = { pants = it },
        label = { Text("Pants waist (e.g. 34)") },
        singleLine = true,
        modifier = Modifier.fillMaxWidth(),
    )
    OutlinedTextField(
        value = shoe,
        onValueChange = { shoe = it },
        label = { Text("Shoe size (e.g. 10)") },
        singleLine = true,
        modifier = Modifier.fillMaxWidth(),
    )
    BigButton(
        text = "Save my sizes",
        onClick = {
            if (shirt.isNotBlank()) viewModel.dispatch(VoiceAction.SetSize("shirt", shirt.trim()))
            if (pants.isNotBlank()) viewModel.dispatch(VoiceAction.SetSize("pants", pants.trim()))
            if (shoe.isNotBlank()) viewModel.dispatch(VoiceAction.SetSize("shoes", shoe.trim()))
        },
        secondary = true,
    )
}

/** A whole-row switch: the entire 64dp row is the touch target, and TalkBack
 *  reads it as one switch with its state ("Running low reminders, off"). */
@Composable
fun SettingSwitch(title: String, checked: Boolean, onChange: (Boolean) -> Unit) {
    Row(
        Modifier
            .fillMaxWidth()
            .heightIn(min = 64.dp)
            .toggleable(value = checked, role = Role.Switch, onValueChange = onChange),
        horizontalArrangement = Arrangement.SpaceBetween,
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Text(title, style = MaterialTheme.typography.titleMedium, modifier = Modifier.weight(1f))
        Switch(checked = checked, onCheckedChange = null)
    }
}
