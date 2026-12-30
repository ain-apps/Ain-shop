package com.ainshop.app.ui

import android.annotation.SuppressLint
import android.app.Application
import androidx.lifecycle.AndroidViewModel
import androidx.lifecycle.viewModelScope
import com.ainshop.app.data.*
import com.ainshop.app.util.Money
import com.ainshop.app.voice.*
import com.ainshop.app.rules.*
import com.ainshop.app.live.*
import com.ainshop.app.features.*
import com.google.gson.Gson
import kotlinx.coroutines.*
import kotlinx.coroutines.flow.*

// AIN Shop — the app's brain. One ViewModel owns the whole conversation:
// what is on screen, what is being said, what was heard, and what happens
// next. Every screen reads this state; every voice command lands here.
//
// The rules that matter, all in one place:
//   • Search is whole-web, top 3 + total count, more by voice ("next").
//   • First spoken answer within 15 seconds; repeats use a SHORT cache
//     of about 5 minutes, then go live again.
//   • The fixed matching (category gate, synonyms, wrong items removed)
//     and the bicycle accessory rule live in the server; the app gets
//     them by calling the same backend. The slippers rule is NOT
//     applied anywhere — it is still waiting for his yes/no.
//   • Buying, paying and deleting are confirmed by voice first.
//   • Nothing secret lives here: no keys, no tokens. The server holds
//     the key; the app sends query text only.
//   • A phone call pauses the voice and resumes exactly where it left
//     off; the session is also saved to the phone, so even if Android
//     kills the app mid-call, coming back restores the same search.

enum class AppScreen { HOME, RESULTS, BARCODE, IDENTIFY, LISTS, STORES, SETTINGS, OWNER }

sealed class UiEvent {
    data class OpenBrowser(val url: String) : UiEvent()
    /** Opens the phone's dialer with the number shown — never auto-dials. */
    data class Dial(val number: String) : UiEvent()
    object EnterPip : UiEvent()
    object ExitPip : UiEvent()
    /** Ask MainActivity for the location permission (from Settings). */
    object RequestLocationPermission : UiEvent()
    /** Phase 2: the microphone was never allowed — ask for it on the start tap (never a silent start). */
    object RequestMicPermission : UiEvent()
    data class ShareText(val text: String) : UiEvent()
}

data class UiState(
    val screen: AppScreen = AppScreen.HOME,
    val language: String = "en",
    /** Test 137 round 2: a language was chosen — Home hides its first-use Language button (Menu → Settings and voice stay). */
    val languageChosen: Boolean = false,
    val speed: ResponseSpeed = ResponseSpeed.NORMAL,
    val statusText: String = "",
    val isSpeaking: Boolean = false,
    val isListening: Boolean = false,
    val handsFree: Boolean = false,
    val inPip: Boolean = false,
    val inCall: Boolean = false,
    val query: String = "",
    val results: List<Product> = emptyList(),
    val totalResults: Int = 0,
    val partial: Boolean = false,
    val shownCount: Int = 0,
    val currentIndex: Int = -1,
    val place: SavedPlace? = null,
    val favorites: List<String> = emptyList(),
    val shoppingList: List<ListItem> = emptyList(),
    val watchlist: List<WatchItem> = emptyList(),
    val history: List<HistoryEntry> = emptyList(),
    val openStores: List<OpenStore> = emptyList(),
    val activeStore: String? = null,
    val roundupEnabled: Boolean = false,
    val beepsOn: Boolean = true,
    /** Apply-five item 4: the searching sound (breath / words / vibrate / off) and its level. */
    val waitSettings: com.ainshop.app.voice.WaitSettings = com.ainshop.app.voice.WaitSettings(),
    /** Apply-five item 3: a search is running (the wave breathes). */
    val searching: Boolean = false,
    val nearbyStores: List<NearbyStore> = emptyList(),
    val nearbyPlace: String? = null,
    val lastSpoken: String = "",
    val pendingQuestion: String? = null,
    val whisperReady: Boolean = false,
    val whisperAsked: Boolean = false,
    val sizes: MySizes = MySizes(),
    val stockWatches: List<StockWatch> = emptyList(),
    /** The last barcode no source could name — so "this barcode is…"
     *  knows which number the shopper is teaching. */
    val lastUnknownBarcode: String? = null,
    /** Increments each time a photo is requested ("take it", or the
     *  steady detector); the camera screen watches this number. */
    val photoRequest: Int = 0,
    /** True when the results on screen came from shared memory — no live
     *  web search was run for them. */
    val fromSharedMemory: Boolean = false,
    /** The shopper's choice: share item facts (never personal) or not. */
    val shareMemoryEnabled: Boolean = true,
    /** "barcode" when the photo is a barcode fallback (the vision prompt
     *  reads digits then); null for a normal "what is this?" photo. */
    val identifyMode: String? = null,
    /** Owner page: unlocked when a valid owner session cookie is kept. */
    val ownerUnlocked: Boolean = false,
    val ownerLoading: Boolean = false,
    val ownerUsage: OwnerUsageResponse? = null,
    val ownerError: String? = null,
    val ownerTriesLeft: Int? = null,
    // ---- build 130 parity with the iPhone (Dec 22, 2026) ----
    /** The start screen stays until it is tapped — no timer, no auto-hide. */
    val started: Boolean = false,
    /** The shopper's first name, on this phone only — never sent anywhere. */
    val userName: String? = null,
    /** "better" (the live OpenAI voice — default in this test build, like the iPhone test) or "cheaper"
     *  (the phone's own voice). This is what a tap starts right now (VoiceMode.effective). */
    val voiceMode: String = "better",
    /** The Settings line under the voice buttons ("You're using the better voice… about 30 minutes left today"). */
    val voiceModeLine: String = "",
    /** Better live voice card: off | connecting | listening | speaking | searching. */
    val liveCard: String = "off",
    /** Running low: OFF by default for everyone. */
    val runningLowOn: Boolean = false,
    /** test 137 round 2: "Help AIN Shop understand accents" (HearLearn shared sending, OFF until his yes) */
    val accentHelpOn: Boolean = false,
    val runningLowCats: List<String> = emptyList(),
    /** The open "which kind?" options, shown on screen while the question is open. */
    val clarifyOptions: List<String> = emptyList(),
)

class AppViewModel(application: Application) : AndroidViewModel(application) {

    private val store = LocalStore(application)
    private val speech = SpeechEngine(application).also { it.loadClipManifest(com.ainshop.app.data.AinShopApi.BASE_URL) }   // test 140 (Build 2): recorded lines when the server lists them
    private val callHandler = CallHandler(application)
    private val conversation = ConversationManager()
    private val reviewsReader = ReviewsReader(AinShopApi)
    private val couponFinder = CouponFinder(AinShopApi)
    private val storeInfoProvider = StoreInfoProvider(AinShopApi)
    private val ownerApi = OwnerApi(store)
    private val gson = Gson()

    private val _state = MutableStateFlow(UiState())
    val state: StateFlow<UiState> = _state.asStateFlow()

    private val _events = MutableSharedFlow<UiEvent>(extraBufferCapacity = 8)
    val events: SharedFlow<UiEvent> = _events.asSharedFlow()

    private val searchScope = CoroutineScope(Dispatchers.Main + SupervisorJob())

    /** query-key → (response, when it arrived). Repeats within ~5 minutes
     *  come back fast; after that the search goes live again. */
    private data class CachedSearch(val response: SearchResponse, val at: Long)
    private val searchCache = HashMap<String, CachedSearch>()
    private val cacheTtlMs = 5 * 60 * 1000L

    /** Countries a place choice can name ("I'm looking to buy in England"). */
    private val placeCountries = mapOf(
        "england" to "GB", "united kingdom" to "GB", "uk" to "GB", "britain" to "GB",
        "scotland" to "GB", "wales" to "GB",
        "america" to "US", "united states" to "US", "usa" to "US", "us" to "US",
        "canada" to "CA", "israel" to "IL", "australia" to "AU", "france" to "FR",
        "germany" to "DE", "spain" to "ES", "italy" to "IT", "netherlands" to "NL",
        "ireland" to "IE", "mexico" to "MX", "india" to "IN", "japan" to "JP",
        "brazil" to "BR", "new zealand" to "NZ",
    )

    private var wasHandsFreeBeforeCall = false
    private var listeningLoopActive = false

    // ---- the open questions (one of each at most; see handleHeard) ----
    /** The server's "which kind?" question, held until answered (5 min TTL). */
    private var pendingClarify: PendingClarify? = null
    /** The buy read-back, waiting for a clear yes (5 min TTL). */
    private var pendingBuy: PendingBuy? = null
    /** A store page she offered to open ("Do you want me to open … now?"). */
    private var pendingOpenPage: Triple<String, String, Long>? = null   // url, store, at
    /** True right after she asked "What's your name?". */
    private var expectingName = false
    /** Running low state (loaded from the phone; saved after every change). */
    private var runLow = RunLowState()
    /** She is reading results; short commands said over her cut her off. */
    private var readingResults = false

    // ---- Better live voice (Dec 22, 2026: same as the iPhone) ----
    /** Better / Cheaper + the 30-minutes-a-day guard, saved on this phone (VoiceMode = the web voicemode.js rules). */
    // test 145 (item 2): phone-test traces (declared early: speak() may run during init)
    private val tracePrefs = application.getSharedPreferences("ain_traces", android.content.Context.MODE_PRIVATE)
    private val heardLog = ArrayDeque<String>()
    private val voiceRules = VoiceMode(PrefsKeyValue(application.getSharedPreferences("ain_voicemode", android.content.Context.MODE_PRIVATE)))
    // ---- Dec 24, 2026: memory on this phone, with his yes (ProfileMemory = web profilememory.js) + his live voice (man / woman) ----
    private val profilePrefs = application.getSharedPreferences("ain_profile", android.content.Context.MODE_PRIVATE)
    private val voiceChoice = VoiceChoice(PrefsKeyValue(profilePrefs))
    private val profile: ProfileMemory.Store = ProfileMemory.Store(PrefsKeyValue(profilePrefs), object : ProfileMemory.Hooks {
        override fun saveName(name: String): String? {
            val c = NameGreeting.cleanName(name) ?: return null
            viewModelScope.launch { store.saveName(c) }; return c
        }
        override fun setSize(kind: String, value: String): Pair<String, String>? {
            val k = when (kind) { "shoe", "shoes", "sneakers", "boots" -> "shoe"; "shirt", "shirts" -> "shirt"; "pants" -> "pants"; else -> return null }
            if (value.isBlank()) return null
            viewModelScope.launch {
                if (k == "pants") {
                    val parts = value.split(Regex("\\s*(?:x|by)\\s*"))
                    store.setSize("pantsWaist", parts[0].trim()); if (parts.size == 2) store.setSize("pantsLength", parts[1].trim())
                } else store.setSize(k, value)
            }
            return k to value
        }
        override fun knownStore(name: String): String? {
            val k = ProfileMemory.norm(name).removePrefix("the ").replace(" ", "")
            return StoreDirectory.STORES.firstOrNull { ProfileMemory.norm(it.name).removePrefix("the ").replace(Regex("[ ']"), "") == k }?.name
        }
        override fun isBrand(name: String): Boolean = runCatching { WholeItem.brandIn(name) == WholeItem.norm(name) }.getOrDefault(false)
        override fun addFavorite(store: String): String? {
            viewModelScope.launch { this@AppViewModel.store.addFavorite(store) }
            return "$store is now one of your favorite stores. I'll check it first."
        }
        override fun extras(): ProfileMemory.Extras {
            val st = _state.value; val z = st.sizes
            val sizes = LinkedHashMap<String, String>()
            if (z.shirt.isNotBlank()) sizes["shirt"] = z.shirt
            if (z.pantsWaist.isNotBlank()) sizes["pants"] = z.pantsWaist + (if (z.pantsLength.isNotBlank()) " by " + z.pantsLength else "")
            if (z.shoe.isNotBlank()) sizes["shoe"] = z.shoe
            val v = voiceChoice.current()
            return ProfileMemory.Extras(name = st.userName, sizes = sizes, favorites = st.favorites, excluded = emptyList(),
                voice = v.name + when (v.gender) { "man" -> ", a man's voice"; "woman" -> ", a woman's voice"; else -> "" }, listCount = st.shoppingList.size,
                budget = profilePrefs.getString(ProfileMemory.BUDGET_KEY, null)?.takeIf { it.isNotEmpty() })
        }
        // test 140 round 2: Android has no standing price limit yet, so the budget is kept on this phone and read back / told to the live voice
        override fun setBudget(value: String): String? {
            val v = Hearing.numbers(value).text.trim().take(24); if (v.isEmpty() || !Regex("\\d").containsMatchIn(v)) return null
            profilePrefs.edit().putString(ProfileMemory.BUDGET_KEY, v).apply(); return v
        }
        override fun clearBudget(): Boolean { val had = !profilePrefs.getString(ProfileMemory.BUDGET_KEY, null).isNullOrEmpty(); profilePrefs.edit().remove(ProfileMemory.BUDGET_KEY).apply(); return had }
        override fun clearOthers() {
            runCatching { profilePrefs.edit().remove(ProfileMemory.BUDGET_KEY).apply() }
            runCatching { hearLearn.clear() }   // test 137: "forget everything" also forgets the words being learned
            viewModelScope.launch { store.clearSizes(); store.clearName(); st0favorites().forEach { runCatching { store.removeFavorite(it) } } }
        }
    })
    private fun st0favorites(): List<String> = _state.value.favorites
    init { voiceRules.voiceName = { voiceChoice.voiceName(it) } }
    init { speech.personalHints = { profile.hintWords() } }
    // ---- test 140 round 2: recorded set follows his voice choice; on-phone fixed-line counters (LineUse = web lineuse.js) ----
    private val lineUse = LineUse(PrefsKeyValue(application.getSharedPreferences("ain_lineuse", android.content.Context.MODE_PRIVATE)))
    init { speech.voiceChoice = { voiceChoice.accent() to voiceChoice.current().gender }; speech.lineUse = lineUse }   // Dec 24: his own words lead the listener's biasing list (memory on only)
    // ---- test 137: learning his words slowly (HearLearn = web hearlearn.js; accent help OFF until his yes) ----
    private var livePrevHeard: String? = null
    private val hearLearn: HearLearn.Store = HearLearn.Store(PrefsKeyValue(profilePrefs), object : HearLearn.Hooks {
        override fun memoryOn(): Boolean = profile.on()
        override fun temporary(): Boolean = profile.temporary()   // test 140 round 2
        override fun wordList(): List<Hearing.Word> = profile.load().words.map { Hearing.Word(it.heard, it.meant) }
        override fun learnWord(heard: String, meant: String): Boolean = profile.learnWord(heard, meant) != null
        override fun name(): String = _state.value.userName.orEmpty()
        override fun lang(): String = _state.value.language
        override fun send(body: String) = LiveHttp.postJson(AinShopApi.BASE_URL + HearLearn.SEND_URL, body)
    })
    /** test 137 round 2 (= web Settings #shareSec buttons): accent help on/off from Settings. Same words as the web. */
    fun setAccentHelp(on: Boolean) {
        hearLearn.setShare(on); syncAccentHelp()
        speak(if (on) "Accent help is on. Only word fixes are sent — no voice, no personal info." else "Accent help is off. Nothing is sent.")
    }
    private fun syncAccentHelp() { _state.update { it.copy(accentHelpOn = hearLearn.shareOn()) } }
    init { syncAccentHelp() }
    init {   // the fixes Nati approved for everyone (empty unless the server's shared learning is on) — 3 s after start, like the web
        if (hearLearn.flag("shared")) viewModelScope.launch { delay(3000); LiveHttp.getText(AinShopApi.BASE_URL + HearLearn.SHARED_URL)?.let { hearLearn.setShared(it) } }
    }
    private val liveConfig: LiveConfig? = runCatching {
        LiveConfig.parse(application.assets.open("live/realtime-config.json").bufferedReader().use { it.readText() })
    }.getOrNull()
    private val liveCall: LiveCall? = liveConfig?.let { cfg -> LiveCall(cfg, LiveHostImpl(), { RealtimeClient(application, gateOn = profilePrefs.getString("ain:gate", null) != "off") }, viewModelScope) }
    private var nameSkippedNow = false
    private var nameAsksNow = 0
    private var liveBeforeCall = false
    /** After a Better failure this session, the cheaper voice carries on until the next tap. */
    private var cheaperAfterFail = false

    // ---- Dec 23 parity: the iPhone/website features Android was missing (features/Extras.kt) ----
    private val extrasPrefs = application.getSharedPreferences("ain_extras", android.content.Context.MODE_PRIVATE)
    /** "Buy them one by one": the list items still to open, one store page at a time (each behind a clear yes). */
    private var walkItems: List<ListItem> = emptyList()
    private var walkIdx = -1
    private val wake = WakeWord(application) { onWakeWord() }
    val extras = Extras(object : ExtrasHost {
        override fun say(line: String) { val lc = liveCall; if (lc != null && lc.active) lc.sayFromApp(line) else speak(line, thenListen = true) }
        override fun results() = _state.value.results
        override fun lastQuery() = _state.value.query
        override fun search(query: String, maxPrice: Double?, done: (List<Product>?) -> Unit) {
            viewModelScope.launch {
                when (val r = AinShopApi.search(SearchRequest(query = query, maxPrice = maxPrice))) {
                    is AinShopApi.Result.Ok -> done(r.value.products)
                    is AinShopApi.Result.Err -> done(null)
                }
            }
        }
        override fun listItems() = _state.value.shoppingList
        override fun addToList(p: Product) {
            val item = ListItem(p.title, p.price, p.currency, p.store, p.url, p.image)
            // the count she says next must include it at once (the saved list catches up a moment later)
            _state.update { s -> val i = s.shoppingList.indexOfFirst { it.url.isNotEmpty() && it.url == item.url }
                s.copy(shoppingList = if (i >= 0) s.shoppingList.mapIndexed { k, x -> if (k == i) x.copy(qty = x.qty + 1) else x } else listOf(item) + s.shoppingList) }
            viewModelScope.launch { store.addToList(item) }
            playCue(Cue.PICKED)
        }
        override fun history() = _state.value.history
        override fun startWalk() = this@AppViewModel.startWalk()
        override fun openReceiptCamera(): Boolean { openIdentify("receipt"); return true }
        override fun shareLink(text: String, url: String) { _events.tryEmit(UiEvent.ShareText("$text $url")) }
        override fun post(path: String, body: com.google.gson.JsonObject, done: (com.google.gson.JsonObject?) -> Unit) {
            viewModelScope.launch {
                when (val r = AinShopApi.postJson(path, body)) {
                    is AinShopApi.Result.Ok -> done(runCatching { com.google.gson.JsonParser.parseString(r.value).asJsonObject }.getOrNull())
                    is AinShopApi.Result.Err -> done(null)
                }
            }
        }
        override fun userName() = _state.value.userName.orEmpty()
        override fun openUrl(url: String) { openRatingPageAfterYes(url) }
        override fun now() = System.currentTimeMillis()
        override fun get(key: String): String? = extrasPrefs.getString(key, null)
        override fun put(key: String, value: String?) { extrasPrefs.edit().apply { if (value == null) remove(key) else putString(key, value) }.apply() }
        override fun setWake(on: Boolean): Boolean { if (!on) { wake.stop(); return true }; return wake.start() }
        override fun wakeSupported() = WakeWord.supported(getApplication())
        override fun siteOrigin() = AinShopApi.BASE_URL.trimEnd('/')
        override fun stopSpeaking() { speech.stopSpeaking() }
    })

    // ---- "buy them one by one" (= web buywalk startWalk): each store page only after a clear yes ----
    private fun startWalk() {
        walkItems = _state.value.shoppingList.filter { it.url.isNotBlank() }
        if (walkItems.isEmpty()) { walkIdx = -1; speak("Your list is empty.", thenListen = true); return }
        walkIdx = 0; askNextWalk()
    }
    private fun askNextWalk() {
        val it = walkItems.getOrNull(walkIdx)
        if (it == null) { walkIdx = -1; walkItems = emptyList(); speak("That's everything on your list.", thenListen = true); return }
        val storeName = it.store.ifBlank { "the store" }
        pendingOpenPage = Triple(it.url, storeName, System.currentTimeMillis())
        speak("Next is $storeName — ${Extras.shortName(it.title)}" + (if (it.price != null) ", ${Extras.money(it.price)}" else "") + ". Say yes to open $storeName, or next to skip.", thenListen = true)
    }

    /** The walk's store page just opened after his clear yes: count it as a buy and move on. */
    private fun walkOpened(url: String, storeName: String): Boolean {
        val walked = walkItems.getOrNull(walkIdx)?.takeIf { walkIdx >= 0 && it.url == url } ?: return false
        extras.noteBuy(Product(title = walked.title, price = walked.price, store = walked.store, url = walked.url))
        if (!profile.temporary()) viewModelScope.launch { store.recordHistory(HistoryEntry(walked.title, walked.price, walked.currency, walked.store, walked.url, walked.image)) }   // test 140 round 2: temporary mode saves nothing
        walkIdx++
        speak("Opening $storeName. When you're back, say next for the next store." + (extras.ratingQuestion()?.let { " $it" } ?: ""), thenListen = true)
        return true
    }
    /** Google Play rating page — only ever called by Extras after a clear yes to the rating question (ratings.js). */
    private fun openRatingPageAfterYes(url: String) { _events.tryEmit(UiEvent.OpenBrowser(url)) }

    // ---- wake word "Hey AIN Shop" (= web wakeword.js / iPhone native): foreground only, off by default ----
    private fun onWakeWord() {
        if (_state.value.inCall) return
        if (!_state.value.started) start() else listenOnce()
    }
    /** Listen for the wake word only while the app is open and idle (never over her voice or a turn). */
    /** The activity is visible again: the wake word (if she turned it on) may listen again. */
    fun onAppStarted() { appOnScreen = true; wakeIdleCheck() }
    private var appOnScreen = true

    fun wakeIdleCheck() {
        if (appOnScreen && !_state.value.inPip && extras.wakeOn() && !listeningLoopActive && !_state.value.inCall && !speech.isSpeaking.value && !speech.isListening.value) wake.start() else wake.stop()
    }

    init {
        // Phase 2: no working voice engine on this phone -> the words go on screen (TalkBack reads them) + the error buzz, never silence
        speech.onVoiceUnavailable = { line -> _state.update { it.copy(statusText = line, lastSpoken = line) }; playCue(Cue.ERROR) }
        speech.init { }
        callHandler.start()
        viewModelScope.launch {
            launch { store.languageChosen.collect { c -> _state.update { it.copy(languageChosen = c) } } }   // test 137 round 2
            store.language.collect { code ->
                _state.update { it.copy(language = code) }
                speech.setLanguage(code)
            }
        }
        viewModelScope.launch {
            store.speed.collect { speed ->
                _state.update { it.copy(speed = speed) }
                speech.setSpeed(speed)
            }
        }
        viewModelScope.launch { store.place.collect { _state.update { s -> s.copy(place = it) } } }
        viewModelScope.launch { store.favorites.collect { _state.update { s -> s.copy(favorites = it) } } }
        viewModelScope.launch { store.shoppingList.collect { _state.update { s -> s.copy(shoppingList = it) } } }
        viewModelScope.launch { store.watchlist.collect { _state.update { s -> s.copy(watchlist = it) } } }
        viewModelScope.launch { store.history.collect { _state.update { s -> s.copy(history = it) } } }
        viewModelScope.launch { store.openStores.collect { _state.update { s -> s.copy(openStores = it) } } }
        viewModelScope.launch { store.activeStore.collect { _state.update { s -> s.copy(activeStore = it) } } }
        viewModelScope.launch { store.roundupEnabled.collect { _state.update { s -> s.copy(roundupEnabled = it) } } }
        viewModelScope.launch { store.waitSettings.collect { w -> _state.update { s -> s.copy(waitSettings = w) } } }
        // Apply-five item 5: the cheaper voice's listening change buzzes too (A start / B stop)
        speech.onListeningCue = { on -> playCue(if (on) Cue.LISTEN_START else Cue.LISTEN_STOP, toneToo = false) }
        viewModelScope.launch {
            store.beepsOn.collect { beepsOn ->
                _state.update { s -> s.copy(beepsOn = beepsOn) }
                speech.beepsEnabled = beepsOn
            }
        }
        viewModelScope.launch { store.sizes.collect { _state.update { s -> s.copy(sizes = it) } } }
        viewModelScope.launch { store.stockWatches.collect { _state.update { s -> s.copy(stockWatches = it) } } }
        viewModelScope.launch { store.shareMemoryEnabled.collect { _state.update { s -> s.copy(shareMemoryEnabled = it) } } }
        viewModelScope.launch {
            // A kept owner session: check it still works; if it expired,
            // the owner page asks for the PIN again.
            when (val result = ownerApi.usage()) {
                is OwnerApi.UsageResult.Ok -> _state.update { it.copy(ownerUnlocked = true, ownerUsage = result.value) }
                else -> Unit
            }
        }
        viewModelScope.launch { store.whisperAsked.collect { _state.update { s -> s.copy(whisperAsked = it) } } }
        viewModelScope.launch { store.userName.collect { _state.update { s -> s.copy(userName = it) } } }
        viewModelScope.launch { store.nameNeedsRecheck.collect { nameRecheck = it } }   // test 138 (Rule 5)
        refreshVoiceMode()
        viewModelScope.launch { store.nameSkipped.collect { nameSkippedNow = it } }
        viewModelScope.launch { store.nameAsks.collect { nameAsksNow = it } }
        viewModelScope.launch {
            store.runningLowItems.collect { json ->
                val loaded = runCatching { gson.fromJson(json, RunLowState::class.java) }.getOrNull()
                if (loaded != null) runLow = loaded.also { it.pendingCats = runLow.pendingCats }
                _state.update { s -> s.copy(runningLowOn = runLow.on, runningLowCats = runLow.cats.toList()) }
            }
        }
        viewModelScope.launch {
            speech.isSpeaking.collect { _state.update { s -> s.copy(isSpeaking = it) }; wakeIdleCheck() }
        }
        viewModelScope.launch {
            speech.isListening.collect { _state.update { s -> s.copy(isListening = it) }; wakeIdleCheck() }
        }
        viewModelScope.launch {
            callHandler.inCall.collect { inCall ->
                _state.update { it.copy(inCall = inCall) }
                if (inCall) { waitBackground("call"); pauseForCall() } else resumeAfterCall()   // apply-five item 4: a call stops the breath, no auto-resume
                wakeIdleCheck()
            }
        }
        viewModelScope.launch {
            // Restore the last session (a call, a killed app) — same search,
            // same results, nothing lost.
            val json = store.lastSession.firstOrNull() ?: return@launch
            runCatching {
                val snap = gson.fromJson(json, SearchSnapshot::class.java)
                if (snap != null && System.currentTimeMillis() - snap.at < 24 * 60 * 60 * 1000L) {
                    conversation.restore(snap)
                    _state.update {
                        it.copy(
                            query = snap.query, results = snap.results, totalResults = snap.total,
                            shownCount = snap.shown.coerceAtLeast(3).coerceAtMost(snap.results.size),
                            screen = if (snap.results.isNotEmpty()) AppScreen.RESULTS else AppScreen.HOME,
                        )
                    }
                }
            }
        }
        viewModelScope.launch {
            _state.update { it.copy(whisperReady = WhisperFallback.isAvailable(getApplication())) }
        }
    }

    // ---- speaking + listening ----

    /** Speak, then (when hands-free) listen again. */
    fun speak(text: String, thenListen: Boolean = false) {
        if (text.isBlank()) return
        noteTraceEvent("said: $text")   // test 145
        lastSpokeAt = System.currentTimeMillis()
        _state.update { it.copy(lastSpoken = text, statusText = text) }
        speech.speak(text) {
            readingResults = false
            // The barge-in listener may already be listening (results reading);
            // don't restart the recogniser under it.
            if (thenListen && listeningLoopActive && !_state.value.inCall && !speech.isListening.value) listenOnce()
        }
        // Phase 2 (Nati: "cannot interrupt"): like the iPhone, the mic stays live over
        // every line that waits for him, not only the results reading.
        if (thenListen) listenOverHer(text)
    }

    fun stopSpeaking() = speech.stopSpeaking()

    /**
     * The start tap (the whole start screen is one button). Same as the
     * iPhone build 130: buzz at once, beep, then the greeting — by name
     * when the name is saved on this phone, otherwise she asks once — and
     * she listens. A second tap is ignored. Nothing starts without a tap.
     */
    fun start() {
        if (_state.value.started) return
        _state.update { it.copy(started = true) }
        Haptics.tap(getApplication())
        // Phase 2 (Nati, Dec 22: "Android does nothing"): the tap is always heard — a beep at
        // once in BOTH voices (the iPhone's soft tick when the live call starts connecting),
        // the microphone is asked for if it was never allowed, and a 6 s watchdog makes sure
        // something is said (turntalk.js armTapWatchdog). Never a silent start.
        speech.beepNow()
        val t0 = System.currentTimeMillis()
        armTapWatchdog(t0)
        if (!micAllowed()) { askForMic(); return }
        // Better (default in this test build): the live voice greets — by name with the phone's voice, or she asks once.
        if (startLive()) return
        startCheaperGreeting()
    }

    /** The cheaper voice's opening: greeting by name (or she asks once), then listen. */
    private fun startCheaperGreeting() {
        listeningLoopActive = true
        _state.update { it.copy(handsFree = true) }
        viewModelScope.launch {
            val lang = _state.value.language
            val name = store.userName.firstOrNull()
            val skipped = store.nameSkipped.firstOrNull() ?: false
            val asks = store.nameAsks.firstOrNull() ?: 0
            val line = if (NameGreeting.shouldAsk(name, skipped, asks)) {
                expectingName = true
                store.noteNameAsk()
                NameGreeting.askLine(lang)
            } else {
                NameGreeting.greetLine(lang, name)
            }
            val low = RunningLow.openingLine(runLow, System.currentTimeMillis())
            if (low.isNotEmpty()) saveRunLow()
            // Dec 23 parity (= web tour.js maybePlay + reminders.js speakDue): the first-run tour once, and reminders that are due
            val tour = extras.takeTourText()
            val due = extras.takeDueLine()
            val opening = listOf(if (low.isNotEmpty() && !expectingName) "$line $low" else line, tour.orEmpty(), due).filter { it.isNotBlank() }.joinToString(" ")
            speak(opening, thenListen = true)
        }
    }

    // ---- phase 2: never a silent start (same lines as the iPhone, turntalk.js) ----
    @Volatile private var lastSpokeAt = 0L
    @Volatile private var nameRecheck = false   // test 138 (Rule 5): an old saved name is checked once
    private var hearFails = 0
    private var micAsked = false
    private fun micAllowed(): Boolean = androidx.core.content.ContextCompat.checkSelfPermission(getApplication(), android.Manifest.permission.RECORD_AUDIO) == android.content.pm.PackageManager.PERMISSION_GRANTED
    private fun askForMic() {
        micAsked = true
        _state.update { it.copy(statusText = MIC_LINE) }
        speak(MIC_ASK_LINE)
        _events.tryEmit(UiEvent.RequestMicPermission)
    }
    /** MainActivity: the answer to the microphone question. */
    fun onMicPermission(granted: Boolean) {
        if (!micAsked) return
        micAsked = false
        if (granted) { lastSpokeAt = 0L; armTapWatchdog(System.currentTimeMillis()); if (!startLive()) startCheaperGreeting() }
        else { _state.update { it.copy(statusText = MIC_LINE) }; speak(MIC_LINE) }
    }
    private fun armTapWatchdog(t0: Long) {
        viewModelScope.launch {
            delay(TAP_WATCHDOG_MS)
            if (lastSpokeAt >= t0 || speech.isSpeaking.value || _state.value.liveCard == "speaking") return@launch
            if (micAsked) return@launch   // the phone's own microphone question is on screen
            if (liveCall?.active == true) { speakAside(TAP_WAIT_LINE); return@launch }
            speak(TAP_FALLBACK_LINE, thenListen = true)
            if (!listeningLoopActive) { listeningLoopActive = true; _state.update { it.copy(handsFree = true) } }
        }
    }
    /** A line in the phone's voice that does not restart listening (the live call is still opening). */
    private fun speakAside(line: String) { lastSpokeAt = System.currentTimeMillis(); _state.update { it.copy(statusText = line, lastSpoken = line) }; speech.speak(line) }

    companion object {
        const val TAP_WATCHDOG_MS = 6_000L
        /** legal-common.js secondAsk / clearDoneAll — the same words as the iPhone and the website. */
        const val DELETE_SURE = "Are you sure? This deletes your lists, your name, what I remember about you, your saved place, your price watches and your settings from this phone, and your family list from our server. It cannot be undone."
        const val DELETE_DONE = "Done. AIN Shop keeps no account, so there is no account to delete. Everything AIN Shop saved on this phone is now erased."
        const val TAP_FALLBACK_LINE = "I'm here. What are you looking for today?"
        const val TAP_WAIT_LINE = "One moment, I'm getting ready."
        const val MIC_ASK_LINE = "AIN Shop needs the microphone to hear you. Please tap Allow."
        const val MIC_LINE = "I need the microphone. Please allow it in your phone settings and try again."
        const val HEAR_TROUBLE_LINE = "I'm having trouble hearing you. Check your internet, then tap Talk to try again."
        const val NO_RECOGNIZER_LINE = "This phone's speech recognition isn't available. Please turn on Google voice typing in your phone settings, then tap Talk."
    }

    /** Start the hands-free loop: listen → act → speak → listen again. */
    fun startHandsFree() {
        if (!_state.value.started) { start(); return }
        if (!micAllowed()) { askForMic(); return }   // phase 2: never a silent tap
        // Better live voice: a tap during the live call ends it (iPhone v26); otherwise a tap starts it.
        liveCall?.let { lc ->
            if (lc.active) { lc.stop("user"); return }
            if (!listeningLoopActive || cheaperAfterFail) {
                cheaperAfterFail = false
                Haptics.tap(getApplication())
                if (startLive()) return
            }
        }
        listeningLoopActive = true
        _state.update { it.copy(handsFree = true) }
        // Tapping Talk while she reads cuts her off at once and listens.
        if (_state.value.isSpeaking) { stopSpeaking(); readingResults = false; listenOnce(); return }
        speak(EchoGuard.smallTalkReply("greet", false, _state.value.userName, _state.value.language), thenListen = true)
    }

    private fun saveRunLow() {
        val json = gson.toJson(runLow)
        viewModelScope.launch { store.setRunningLowItems(json) }
        _state.update { it.copy(runningLowOn = runLow.on, runningLowCats = runLow.cats.toList()) }
    }

    fun stopHandsFree() {
        liveCall?.takeIf { it.active }?.stop("user")
        listeningLoopActive = false
        speech.stopListening()
        _state.update { it.copy(handsFree = false) }
    }

    fun listenOnce() {
        if (_state.value.inCall) return
        speech.listen(
            languageCode = _state.value.language,
            onPartial = {},
            onFinal = { heard -> hearFails = 0; handleHeard(heard, alts = speech.takeAlternates()) },
            onError = { error ->
                // Phase 2: a listener that can never work says so in plain words and stops —
                // it never loops silently (Nati: "Android does nothing").
                if (error == "permission") { stopHandsFree(); if (!micAllowed()) askForMic() else speak(MIC_LINE); return@listen }
                if (error == "unavailable") { stopHandsFree(); speak(NO_RECOGNIZER_LINE); return@listen }
                if (error == "network" || error == "busy" || error == "error") {
                    hearFails++
                    if (hearFails >= 3) { hearFails = 0; stopHandsFree(); _state.update { it.copy(statusText = HEAR_TROUBLE_LINE) }; speak(HEAR_TROUBLE_LINE); return@listen }
                }
                if (error == "language") {
                    // The phone's own hearing doesn't cover this language:
                    // offer the on-phone Whisper backup once, then keep going.
                    offerWhisperFallback()
                }
                if (listeningLoopActive && !_state.value.inCall) {
                    // A missed sentence is not a failure — listen again.
                    searchScope.launch { delay(400); listenOnce() }
                }
            },
        )
    }

    private fun offerWhisperFallback() {
        viewModelScope.launch {
            if (store.whisperAsked.firstOrNull() == true) return@launch
            store.setWhisperAsked()
            speak(
                "This phone's own hearing doesn't cover that language. " +
                    "I can use Whisper on the phone instead — it works in 99 languages. " +
                    "Shall I download it? It's about 75 megabytes, once.",
                thenListen = true,
            )
            conversation.askConfirm(
                ConfirmRequest(ConfirmKind.WATCH, "download Whisper", payload = "whisper-download")
            )
        }
    }

    // ---- what was heard ----

    /**
     * Everything he says lands here. The order is the iPhone's (turntalk.js
     * + buywalk.js, build 130 + Dec 22):
     *   1. her own voice heard back is never a request (echo guard);
     *   2. the name answer right after "What's your name?";
     *   3. the buy read-back question ("…Is this right?") — only a clear yes opens;
     *   4. the open "which kind?" question — meta answers repeat the options
     *      or search the broad item, never drop it, never the tour;
     *   5. a store page she offered to open — only a clear yes opens;
     *   6. other yes/no questions (delete, share, reorder…) — strict yes;
     *   7. "buy number 2" → the read-back (never straight to the store);
     *   8. running low, name, voice and version commands (on the phone);
     *   9. a bare "yeah"/"okay" with nothing open is NEVER a search;
     *  10. everything else → the command parser / search.
     * Any open question that the words don't answer is dropped, and the
     * words go on as a new request.
     */
    fun handleHeard(raw: String, fromHold: Boolean = false, alts: List<Hearing.Alt> = emptyList()) {
        var heard = raw.trim()
        if (heard.isEmpty()) return
        noteTraceEvent("heard: $heard")   // test 145: the phone-test trace's event log
        val now = System.currentTimeMillis()
        // 1. echo guard — on the words actually heard first (never-search-on-echo)
        val (onHer, tight) = speech.lastUtteranceOnHer()
        val near = speech.lastUtteranceNear()   // test 139 (R1): her echo tail
        // test 136 (7B): the name read-back offers "say yes", so a short yes / no to it is his answer, never her echo
        val nameAnswer = pendingName != null && NameGreeting.answerConfirm(heard) != null && heard.split(Regex("\\s+")).size <= 4
        if (!nameAnswer && EchoGuard.isEchoFinal(heard, speech.recentLines(), now, onHer, tight, near)) {
            if (listeningLoopActive && !_state.value.inCall) listenOnce()
            return
        }
        // Free order item 5 (Dec 23, = web turntalk finalWithHearing): of the alternate
        // hearings, the one most consistent with the catalog (Hearing.pick); never her echo.
        var hearing: Hearing.Pick? = null
        if (alts.isNotEmpty()) {
            val p = Hearing.pick(alts)
            if (p != null && p.text.isNotBlank() && !EchoGuard.isEchoFinal(p.text, speech.recentLines(), now, onHer, tight, near)) { hearing = p; heard = p.text }
        }
        // Dec 24 (= web turntalk ownWords): his own word list (memory on only), then the ONE numbers/sizes rule.
        // test 137 (= web ownWords): + the fixes the owner approved for everyone (personal wins); switch 'ownfirst' off = his own words only, as before
        heard = Hearing.numbers((if (hearLearn.flag("ownfirst")) hearLearn.ownFix(heard) else profile.fixHeard(heard)).text).text.ifBlank { heard }
        val s = _state.value
        val lang = s.language
        val ack = EchoGuard.bareAck(heard)
        val anyOpen = profile.askPending() || hearLearn.askPending() || profile.wipePending() || expectingName || pendingName != null || pendingBuy != null || pendingClarify != null || pendingOpenPage != null || conversation.hasConfirm()
        if (VoiceCommands.isNoise(heard) && !(ack && anyOpen) && !nameAnswer) {
            if (listeningLoopActive && !s.inCall) listenOnce()
            return
        }
        hearFails = 0
        // test 136 (option 7B, = web turntalk nameConfirmAnswer): his answer to the name read-back.
        // yes = saved; no = asked again; another name = read back again; anything else = nothing
        // saved and his words run as usual (not taken as a name).
        var nameDropped = false
        pendingName?.let { (pn, at) ->
            val step = NameGreeting.confirmStep(heard, pn, at, now)
            when (step.kind) {
                "save" -> {
                    pendingName = null; expectingName = false
                    viewModelScope.launch { store.saveName(pn) }
                    speak(NameGreeting.greetLine(lang, pn), thenListen = true); return
                }
                "again" -> { pendingName = null; expectingName = true; speak(NameGreeting.askAgainLine(lang), thenListen = true); return }
                "reask" -> { askNameConfirm(step.name.orEmpty(), lang); return }
                "echo" -> { if (listeningLoopActive && !s.inCall) listenOnce(); return }
                else -> { pendingName = null; nameDropped = true }
            }
        }
        // Dec 24: "no, I said X" (= web turntalk correctionText) — searches X only, and with memory on
        // saves the sound-alike word to his own word list (never shared; teaching.js still asks per correction).
        if (!fromHold && !expectingName) correctionText(heard)?.let { corr ->
            lastTurnText?.let { profile.noteCorrection(it, corr)?.let { fx -> hearLearn.queueShare(listOf(HearLearn.Pair2(fx.heard, fx.meant)), true) } }   // test 137: + accent help (its own yes)
            heldJob?.cancel(); heldHeard = null
            handleHeard(corr, fromHold = true); return
        }
        lastTurnText = heard
        profile.noteHeard(heard)   // the private "what she heard" record — memory on only, this phone only
        if (!expectingName) hearLearn.outcome(heard)   // test 137: did the last learned search work (accent help only)
        // Phase 2 (Dec 22, Nati: "Sam Edelman shoes size 10" searched as "sam", "edelman"…):
        // an unfinished piece held a moment ago joins these words — one sentence.
        heldHeard?.let { h ->
            heldJob?.cancel(); heldHeard = null
            val ttl = if (h.asked) 20_000L else WholeItem.HOLD_MS + 4_000L
            if (!fromHold && now - h.at <= ttl) { handleHeard(WholeItem.merge(h.text, heard), fromHold = true); return }
        }
        // apply-five item 4: the ~20 s "Keep waiting, or try again?" answer, then the
        // searching-sound settings ("searching sound off / quieter / louder / words
        // instead / vibrate instead / reset sounds") — on the phone, said back.
        if (waiter.asked && waiter.active) {
            when (waiter.answer(heard)) {
                "wait" -> { speak("Okay, still looking.", thenListen = false); return }
                "retry" -> { val q = lastSearchQuery; if (q.isNotBlank()) { search(q, fresh = true); return } }
            }
        }
        if (waitTimedOut && lastSearchQuery.isNotBlank() && Regex("^(?:please )?(?:try (?:it )?again|again|retry|search again)(?: please)?$").matches(WaitSound.norm(heard))) {
            waitTimedOut = false; search(lastSearchQuery, fresh = true); return
        }
        WaitSound.cmd(heard, _state.value.waitSettings, waiter.playing)?.let { r ->
            setWaitSettings(r.settings); speak(r.msg, thenListen = true); return
        }
        // Dec 24: his yes / no to the open memory question (or "delete my memory?") comes first
        profile.answerOnly(heard)?.let { line -> speak(line, thenListen = true); return }
        // 2. name
        // (a read-back his words did not answer is dropped, and those words are not a name either — = web)
        val nc = if (nameDropped) NameClass("none") else NameGreeting.classify(heard, expectingName)
        when (nc.kind) {
            // test 136 (option 7B): a name heard by voice is read back first, saved only on his yes
            "set" -> { askNameConfirm(nc.name!!, lang); return }
            "skip" -> if (expectingName) {
                expectingName = false
                viewModelScope.launch { store.skipName() }
                speak(NameGreeting.skipLine(lang), thenListen = true); return
            }
            "clear" -> { expectingName = false; viewModelScope.launch { store.clearName() }; speak(NameGreeting.clearedLine(lang), thenListen = true); return }
            "change" -> { expectingName = true; speak(NameGreeting.askAgainLine(lang), thenListen = true); return }
            "ask" -> { speak(NameGreeting.whatIsLine(lang, s.userName), thenListen = true); return }
        }
        if (expectingName) expectingName = false   // a search said instead of a name: the ask is done
        // Phase 2: an unfinished sentence ("sam", "find me steve", "socks size") waits up to
        // 2.5 s for the rest; still alone after that, she asks for the whole thing and keeps
        // the piece 20 s — it is never searched (or read back) as a piece.
        if (!fromHold && pendingBuy == null && pendingClarify == null && pendingOpenPage == null && !conversation.hasConfirm() && WholeItem.isFragment(heard)) {
            holdHeard(heard); return
        }
        // Free order item 6: the answer to "Did you say X, or Y?" / "X — right?"
        pendingHearing?.let { (ask, at) ->
            pendingHearing = null
            if (now - at <= 30_000L) {
                val ra = Hearing.resolveAsk(heard, ask)
                if (ra?.pick != null) { search(ra.pick); return }
                if (ra?.again == true) { speak("Okay, say it again.", thenListen = true); return }
            }
        }
        // 3. buy read-back
        pendingBuy?.let { pb ->
            when (StoreGate.answerBuy(heard, pb, now)) {
                "opened" -> { pendingBuy = null; playCue(Cue.PICKED); openResultConfirmed(pb.n - 1); return }
                "declined" -> { pendingBuy = null; _state.update { it.copy(pendingQuestion = null) }; speak(StoreGate.DECLINED_LINE, thenListen = true); return }
                else -> { pendingBuy = null; _state.update { it.copy(pendingQuestion = null) } }   // new request: forget the question
            }
        }
        // 4. the "which kind?" question
        val pc = pendingClarify
        if (pc != null && ClarifyResolver.isStale(pc, now)) clearClarify()
        pendingClarify?.let { held ->
            val cr = ClarifyResolver.resolve(heard, held)
            when {
                cr.cancel -> { clearClarify(); speak("Okay, forget that.", thenListen = true); return }
                cr.meta == "repeat" -> {
                    pendingClarify = held.copy(repeats = held.repeats + 1, at = now)
                    speak(cr.say ?: ClarifyResolver.optionsLine(held.options, held.question), thenListen = true); return
                }
                cr.resolved != null -> {
                    val bare = ClarifyResolver.norm(cr.resolved) == ClarifyResolver.norm(held.item)
                    clearClarify()
                    search(cr.resolved, broadOk = if (bare) true else null); return
                }
                cr.reask && clarifyAsked < 2 -> {
                    clarifyAsked++
                    speak(held.question.ifBlank { ClarifyResolver.questionLine(held.item, held.options) }, thenListen = true); return
                }
                else -> clearClarify()   // a fresh request — falls through
            }
        }
        // 5. a store page she offered to open
        pendingOpenPage?.let { (url, storeName, at) ->
            pendingOpenPage = null
            if (now - at <= StoreGate.TTL_MS) {
                when (StoreGate.strictYes(heard, listOf(storeName))) {
                    "yes" -> { _events.tryEmit(UiEvent.OpenBrowser(url)); if (walkOpened(url, storeName)) return; speak("Opening $storeName.", thenListen = listeningLoopActive); return }
                    "no" -> { speak("Okay, I won't open it.", thenListen = true); return }
                }
            }
        }
        // 5b. "buy them one by one": next / skip moves on to the next store
        if (walkIdx >= 0 && Regex("^(next|skip( this one| it)?|skip this)$").matches(Extras.norm(heard))) { pendingOpenPage = null; walkIdx++; askNextWalk(); return }
        // 5c. Dec 23 parity: the iPhone/website features (my cart, family list, weekly shop,
        // reminders, recipe to cart, gift finder, cheaper one, kosher, savings, spending,
        // follow brand, receipt, email feedback, tour, rating ask, wake word) — same words.
        if (extras.handle(heard)) return
        // 6. other yes/no questions — a clear yes, a clear no, or a new request
        conversation.takeConfirm()?.let { pending ->
            when (StoreGate.strictYes(heard)) {
                "yes" -> { answerConfirm(pending, yes = true); return }
                "no" -> { answerConfirm(pending, yes = false); return }
                else -> _state.update { it.copy(pendingQuestion = null) }   // dropped; the words go on
            }
        }
        // 7. "buy number 2" → read back first
        StoreGate.buyTarget(heard, s.results.size, s.currentIndex)?.let { n -> askBuyConfirm(n); return }
        // test 145 (item 2): "that was wrong" -> phone-test trace saved + its code said; never a search
        if (PhoneTrace.match(heard)) { speak(savePhoneTrace(heard, "turn"), thenListen = true); return }
        // 8. phone-side commands
        RunningLow.handle(heard, runLow, now)?.let { line ->
            ProfileMemory.parse(heard)?.takeIf { it["kind"] == "bought" }?.let { profile.noteBought(it["item"]) }   // his own "I bought X" (memory on only)
            saveRunLow(); speak(line, thenListen = true); return
        }
        // Dec 24: "use a man's voice" / "use a woman's voice" (the next live call uses it), then the memory commands
        // test 140 round 2: "British man, slower" — accent + voice + speed (+ language) in one sentence, saved on this phone
        // (= web voicechoice.js command: 2+ settings -> style; one accent alone keeps the older accent command first)
        val style = VoiceChoice.parseStyle(heard)
        val named = style?.let { listOfNotNull(it.accent, it.gender, it.speed, it.lang).size } ?: 0
        if (style != null && named >= 2) { applyVoiceStyle(style); return }
        lineUse.command(heard)?.let { line -> speak(line, thenListen = true); return }   // "line counts" / "reset line counts"
        voiceChoice.command(heard, inCall = liveCall?.active == true)?.let { line -> speak(line, thenListen = true); return }
        if (style != null) { applyVoiceStyle(style); return }
        profile.command(heard)?.let { line -> if (line.isNotEmpty()) speak(line, thenListen = true) else if (listeningLoopActive && !s.inCall) listenOnce(); return }
        // test 137 (= web commands.js 'hearlearn'): accent help on/off/status (its own yes), "what words have you learned"
        hearLearn.command(heard, { ProfileMemory.yesNo(it) }, { if (profile.on()) profile.load().words else emptyList() })?.let { r -> syncAccentHelp(); speak(r.line, thenListen = true); return }
        // test 137 round 2 (= web limits.js command): "what's my limit" / "how many searches do I have left"
        if (Limits.isAsk(heard)) { viewModelScope.launch { speak(Limits.factsLine(LiveHttp.getText(AinShopApi.BASE_URL + Limits.URL)), thenListen = true) }; return }
        if (Regex("\\b(what|which) version\\b|^version$", RegexOption.IGNORE_CASE).containsMatchIn(heard)) {
            speak("This is AIN Shop test ${com.ainshop.app.BuildConfig.TEST_BUILD}.", thenListen = true); return
        }
        voiceModeCommand(heard)?.let { line -> speak(line, thenListen = true); return }
        // 9. a bare yes with nothing open: never a search
        if (ack || EchoGuard.smallTalkKind(heard) != null) {
            val kind = EchoGuard.smallTalkKind(heard) ?: "ack"
            speak(EchoGuard.smallTalkReply(kind, s.results.isNotEmpty(), s.userName, lang), thenListen = true)
            return
        }
        // 10. everything else
        val action = VoiceCommands.parse(heard, s.results, s.currentIndex, s.favorites)
        // Free order item 6 (= web turntalk): really unsure what was heard -> ONE short
        // question before searching; a clear request never gets one (Hearing.unsure).
        if (action is VoiceAction.Search && hearing != null && !fromHold) {
            val u = Hearing.unsure(hearing)
            if (u.ask && u.line != null) { pendingHearing = u to now; speak(u.line, thenListen = true); return }
        }
        // test 136 (option 5A, = web turntalk singleWordAsk): one lone word that is not a yes, a
        // greeting, a command, a number or a known item / brand gets an OPEN question once — never
        // "X — right?". The same word again within 30 s is searched as it is.
        if (action is VoiceAction.Search && !fromHold && openAsk.ask(heard, now)) {
            speak(RepeatBack.openAskLine(lang), thenListen = true); return
        }
        dispatch(action, heard)
    }
    private val openAsk = RepeatBack.OpenAsk()
    // test 136 (option 7B): the name heard by voice, waiting for his yes (60 s at most)
    private var pendingName: Pair<String, Long>? = null
    private fun askNameConfirm(nm: String, lang: String) {
        pendingName = nm to System.currentTimeMillis()
        expectingName = false
        _state.update { it.copy(statusText = NameGreeting.confirmScreenLine(lang, nm)) }   // on the screen too (TalkBack)
        speak(NameGreeting.confirmLine(lang, nm), thenListen = true)
    }
    private var pendingHearing: Pair<Hearing.Ask, Long>? = null
    private var lastTurnText: String? = null
    private fun correctionText(text: String): String? {
        val t = text.replace(Regex("\\s+"), " ").trim()
        val m = Regex("^(?:no|nope|wait|sorry|actually)?[,.!\\s]*(?:i said|i meant|i mean|what i said was|what i meant was)[:,\\s]+(.+)$", RegexOption.IGNORE_CASE).find(t)
            ?: Regex("^correction[:,\\s]+(.+)$", RegexOption.IGNORE_CASE).find(t) ?: return null
        val out = m.groupValues[1].replace(Regex("[.!?]+$"), "").trim()
        return if (out.length >= 2) out else null
    }

    private var clarifyAsked = 1

    // ---- phase 2: whole sentence (WholeItem = web wholeitem.js) ----
    private data class HeldHeard(val text: String, val at: Long, val asked: Boolean = false)
    private var heldHeard: HeldHeard? = null
    private var heldJob: Job? = null
    private fun holdHeard(text: String) {
        val h = HeldHeard(text, System.currentTimeMillis())
        heldHeard = h
        heldJob?.cancel()
        heldJob = searchScope.launch {
            delay(WholeItem.HOLD_MS)
            if (heldHeard !== h) return@launch
            heldHeard = h.copy(at = System.currentTimeMillis(), asked = true)
            speak(WholeItem.fragmentAsk(text), thenListen = true)
        }
        _state.update { it.copy(statusText = "You said: $text …") }
        if (listeningLoopActive && !_state.value.inCall) listenOnce()
    }
    private fun clearClarify() {
        pendingClarify = null
        clarifyAsked = 1
        _state.update { it.copy(clarifyOptions = emptyList(), pendingQuestion = null) }
    }

    /** "use the better voice" / "use the cheaper voice" / "which voice am I using" — the iPhone's exact rules (VoiceMode). */
    private fun voiceModeCommand(text: String): String? {
        val said = voiceRules.command(text, _state.value.language, liveOn = liveCall?.active == true, turnOn = listeningLoopActive) ?: return null
        refreshVoiceMode()
        if (said.stopTurn) {
            // Better chosen while the cheaper voice listens: say it, then stop listening; one tap starts the better voice.
            searchScope.launch { delay(7_000); if (listeningLoopActive && liveCall?.active != true) stopHandsFree() }
        }
        return said.line
    }

    /**
     * Two voice options, same names and rules as the iPhone (VoiceMode):
     * "better" = the live human-sounding OpenAI voice (30 minutes a day),
     * "cheaper" = the phone's own voice. Saved on this phone. Settings buttons land here.
     */
    fun setVoiceMode(mode: String, speakIt: Boolean = true): String {
        val said = voiceRules.choose(mode, _state.value.language, liveOn = liveCall?.active == true, turnOn = listeningLoopActive)
        viewModelScope.launch { store.setVoiceMode(voiceRules.chosen()) }
        refreshVoiceMode()
        if (said.endLiveCall) {
            searchScope.launch { delay(7_000); liveCall?.takeIf { it.active }?.stop("cheaper") }
        }
        if (said.stopTurn) searchScope.launch { delay(7_000); if (listeningLoopActive && liveCall?.active != true) stopHandsFree() }
        if (speakIt) {
            if (liveCall?.active == true) liveSay(said.line) else speak(said.line, thenListen = listeningLoopActive && !said.stopTurn)
        }
        return said.line
    }

    private fun refreshVoiceMode() {
        _state.update { it.copy(voiceMode = voiceRules.effective(), voiceModeLine = voiceRules.settingsLine(it.language)) }
    }

    // ---- Better live voice: the app side of LiveCall ----

    /** Start the live call when Better is what a tap starts now. False = use the cheaper voice. */
    private fun startLive(): Boolean {
        val lc = liveCall ?: return false
        if (voiceRules.effective() != "better" || _state.value.inCall) return false
        if (lc.active) return true
        speech.stopListening()
        speech.stopSpeaking()
        speech.setVoiceCallAudio(true)
        listeningLoopActive = true
        _state.update { it.copy(handsFree = true, liveCard = "connecting", statusText = "Connecting the better voice…") }
        lc.start()
        return true
    }

    /** A line said by her in the live call (the app's own confirmation). */
    private fun liveSay(line: String) {
        val lc = liveCall
        if (lc != null && lc.active) lc.sayFromApp(line) else speak(line, thenListen = listeningLoopActive)
    }

    /** The activity is no longer visible (and not the mini window): the microphone can't stay open — the live call ends. */
    fun onAppStopped() {
        appOnScreen = false; wake.stop()   // the wake word never listens with the app off the screen
        waitBackground("background")   // apply-five item 4: app left the screen — the breath stops, never resumes by itself
        if (_state.value.inPip) return
        liveCall?.takeIf { it.active }?.stop("hidden")
    }

    // test 145 (item 2, = web phonetrace.js): the trace of what just happened, kept on this phone (last 30)
    // and posted to the TEST server only (the worker refuses on live). Returns the spoken line with the code.
    internal fun noteTraceEvent(e: String) { synchronized(heardLog) { heardLog.addLast(e.take(200)); while (heardLog.size > 60) heardLog.removeFirst() } }
    internal fun savePhoneTrace(said: String, mode: String): String {
        val s = _state.value
        val id = PhoneTrace.newId()
        val log = synchronized(heardLog) { heardLog.toList() }
        val body = PhoneTrace.body(id, java.time.Instant.now().toString(), "test ${com.ainshop.app.BuildConfig.TEST_BUILD}", mode, s.language, said, s.query,
            s.results.take(5).map { Triple(it.title, it.price, it.store) }, log)
        runCatching {
            val arr = runCatching { com.google.gson.JsonParser.parseString(tracePrefs.getString("list", "[]")).asJsonArray }.getOrElse { com.google.gson.JsonArray() }
            arr.add(body); while (arr.size() > PhoneTrace.MAX) arr.remove(0)
            tracePrefs.edit().putString("list", arr.toString()).apply()
        }
        if (com.ainshop.app.BuildConfig.USE_TEST_SERVER) viewModelScope.launch { AinShopApi.postJson(PhoneTrace.PATH, body) }
        return PhoneTrace.line(id, PhoneTrace.langOf(said, s.language))
    }

    private inner class LiveHostImpl : LiveCallHost {
        override val voiceMode: VoiceMode get() = voiceRules
        override val baseUrl: String get() = AinShopApi.BASE_URL
        override fun phoneTrace(said: String, mode: String): String = savePhoneTrace(said, mode)
        override fun appLang() = _state.value.language
        override fun langName() = Languages.byCode(_state.value.language).englishName
        override fun userName() = _state.value.userName
        override fun shouldAskName() = NameGreeting.shouldAsk(_state.value.userName, nameSkippedNow, nameAsksNow)
        override fun noteNameAsk() { nameAsksNow++; viewModelScope.launch { store.noteNameAsk() } }
        override fun saveName(name: String) { if (name.isNotBlank()) viewModelScope.launch { store.saveName(name) } }
        // test 138 (Rule 5 + Rule 1, = web name.js / ai.js)
        override fun nameNeedsRecheck(): Boolean = nameRecheck
        override fun noteNameRecheck() { nameRecheck = false; viewModelScope.launch { store.noteNameRecheck() } }
        override fun confirmName() { nameRecheck = false; viewModelScope.launch { store.confirmName() } }
        override fun clearCaption() { _state.update { it.copy(lastSpoken = "") } }
        override fun skipName() { viewModelScope.launch { store.skipName() } }
        override fun clearName() { viewModelScope.launch { store.clearName() } }
        override fun speakLocal(text: String) { lastSpokeAt = System.currentTimeMillis(); _state.update { it.copy(lastSpoken = text, statusText = text) }; speech.speak(text) }
        override fun stopLocal(): Boolean { val was = speech.isSpeaking.value; if (was) speech.stopSpeaking(); return was }
        override fun localSpeaking() = speech.isSpeaking.value
        override fun memoryRule(): String = if (profile.on()) profile.rule() else ""
        override fun liveVoice(): String? = voiceChoice.realtimeVoice()
        override fun extraInstructions(): String = voiceChoice.liveAccentLine()   // test 140 round 2: the saved accent, from the NEXT call (an approximation)
        override fun hintWords(): List<String> = profile.hintWords()
        // test 137 (= web ai.js ownFirst / memoryNote / liveObserve): learning his words slowly
        override fun learnFlag(name: String): Boolean? = hearLearn.flag(name)
        override fun liveOwnFix(text: String): Hearing.Fixed? = hearLearn.ownFix(text).takeIf { it.changes.isNotEmpty() }
        override fun liveHeard(raw: String, herLine: String, herAgoMs: Long) {
            hearLearn.outcome(raw)
            if (!profile.on() || raw.isBlank()) return
            val m = Regex("^(?:no|nope|wait|sorry|actually)?[,.!\\s]*(?:i said|i meant|i mean|what i said was|what i meant was)[:,\\s]+(.+)$", RegexOption.IGNORE_CASE).find(raw.replace(Regex("\\s+"), " ").trim())
            val prev = livePrevHeard
            var bare: String? = null
            var fixed: ProfileMemory.Word? = null
            if (m != null && prev != null) fixed = profile.noteCorrection(prev, m.groupValues[1].replace(Regex("[.!?]+$"), ""))
            else if (m == null && prev != null && herAgoMs < 20_000) { bare = HearLearn.bareCorrection(raw, herLine); if (bare != null) fixed = profile.noteCorrection(prev, bare) }
            fixed?.let { hearLearn.queueShare(listOf(HearLearn.Pair2(it.heard, it.meant)), true) }
            livePrevHeard = m?.groupValues?.get(1) ?: bare ?: raw
        }
        override fun liveObserve(raw: String, query: String) { hearLearn.observe(raw, query) }
        override fun livePhoneCommand(text: String): String? =   // test 137 round 2: accent help by voice in the live call (= web tableTurn)
            hearLearn.command(text, { ProfileMemory.yesNo(it) }, { if (profile.on()) profile.load().words else emptyList() })?.line
                .also { syncAccentHelp() }
        override fun cue(c: Cue) = playCue(c)
        override fun headsetRoute(): Boolean = headsetOn()
        override fun noiseReductionOverride(): String? = profilePrefs.getString("ain:nr", null)   // Dec 24 test hook
        override fun interrupted() { waiter.stop("interrupt") }
        override fun onCard(state: String) {
            val label = when (state) {
                "connecting" -> "Connecting the better voice…"
                "speaking" -> "Speaking… tap Talk to end"
                "searching" -> "Searching… tap Talk to end"
                "listening" -> "Listening… tap Talk to end"
                "mic" -> com.ainshop.app.rules.MicHealth.line("card", appLang())          // test 134: never "Listening" over a dead mic
                "mic-restart" -> com.ainshop.app.rules.MicHealth.line("restarting", appLang())
                else -> null
            }
            _state.update { it.copy(liveCard = state, statusText = label ?: it.statusText, isListening = state == "listening", isSpeaking = state == "speaking") }
        }
        override fun onHeard(text: String) { noteTraceEvent("heard(call): $text"); _state.update { it.copy(statusText = "You said: $text") } }
        override fun onSaid(text: String) { lastSpokeAt = System.currentTimeMillis(); _state.update { it.copy(lastSpoken = text) } }
        // only reached after the read-back's clear yes (LiveTurns -> StoreGate.answerBuy); the live call already said "Opening …"
        override fun openStore(index: Int) {
            openResultConfirmed(index, say = false)
        }
        override fun onEnded(why: String, line: String?) {
            speech.setVoiceCallAudio(false)
            refreshVoiceMode()
            _state.update { it.copy(liveCard = "off", isListening = false, isSpeaking = false) }
            val failed = why.startsWith("fail:")
            if (failed && why != "fail:mic" && line != null) {
                // a plain spoken notice, then the cheaper voice carries on — never a silent dead end
                cheaperAfterFail = true
                listeningLoopActive = true
                _state.update { it.copy(handsFree = true, statusText = line) }
                speak(line, thenListen = true)
                return
            }
            listeningLoopActive = false
            _state.update { it.copy(handsFree = false, statusText = line ?: "Conversation ended. Tap Talk to start again.") }
            if (line != null) speak(line)
        }
        override fun online(): Boolean {
            val cm = getApplication<Application>().getSystemService(android.content.Context.CONNECTIVITY_SERVICE) as? android.net.ConnectivityManager ?: return true
            return runCatching { cm.getNetworkCapabilities(cm.activeNetwork)?.hasCapability(android.net.NetworkCapabilities.NET_CAPABILITY_INTERNET) == true }.getOrDefault(true)
        }
        override suspend fun postSession(req: LiveSession.Request): HttpReply = LiveHttp.postSession(req)
        override fun postJson(path: String, body: String) = LiveHttp.postJson(AinShopApi.BASE_URL + path, body)

        // ---- tools (LiveToolHost) ----
        override fun extraTool(name: String, args: com.google.gson.JsonObject): String? = extras.liveTool(name, args)
        override suspend fun limitFacts(): String? = LiveHttp.getText(AinShopApi.BASE_URL + Limits.URL)   // test 137 round 2
        override fun limitWarning(response: SearchResponse): String? = runCatching { Limits.warnLine(response.limits, PrefsKeyValue(profilePrefs)) }.getOrNull()
        override suspend fun liveSearch(query: String, args: com.google.gson.JsonObject, broadOk: Boolean?): SearchOutcome = liveSearchImpl(query, args, broadOk)
        override fun results() = _state.value.results
        override fun saidSentence(): String = liveCall?.sentence().orEmpty()
        override fun totalResults() = _state.value.totalResults
        override fun shown() = _state.value.shownCount
        override fun setShown(n: Int) { _state.update { it.copy(shownCount = n) }; conversation.rememberMore(n) }
        override fun currentIndex() = _state.value.currentIndex
        override suspend fun details(index: Int): DetailsResponse? {
            val p = _state.value.results.getOrNull(index) ?: return null
            return (AinShopApi.details(p.url, p.store, p.image) as? AinShopApi.Result.Ok)?.value
        }
        override var pendingClarify: PendingClarify?
            get() = this@AppViewModel.pendingClarify
            set(v) {
                this@AppViewModel.pendingClarify = v
                _state.update { it.copy(clarifyOptions = v?.options ?: emptyList(), pendingQuestion = v?.question ?: if (pendingBuy == null) null else it.pendingQuestion) }
            }
        override var pendingBuy: PendingBuy?
            get() = this@AppViewModel.pendingBuy
            set(v) {
                this@AppViewModel.pendingBuy = v
                if (v != null) _state.update { it.copy(pendingQuestion = StoreGate.buyFactsLine(v.item, v.n), currentIndex = v.n - 1) }
                else if (this@AppViewModel.pendingClarify == null) _state.update { it.copy(pendingQuestion = null) }
            }
    }

    /** The live call's search: the same server search as the cheaper voice (/api/shop/search), results put on screen; nothing spoken here (she reads them). */
    private suspend fun liveSearchImpl(query: String, args: com.google.gson.JsonObject, broadOk: Boolean?): SearchOutcome {
        val s = _state.value
        fun strs(k: String) = (args.get(k)?.takeIf { it.isJsonArray }?.asJsonArray)?.mapNotNull { runCatching { it.asString }.getOrNull() } ?: emptyList()
        fun num(k: String) = args.get(k)?.let { runCatching { it.asDouble }.getOrNull() }
        fun str(k: String) = args.get(k)?.let { runCatching { it.asString }.getOrNull() }
        val near = str("near").orEmpty()
        val request = SearchRequest(
            broadOk = broadOk, query = query, stores = strs("stores"),
            minPrice = num("min_price"), maxPrice = num("max_price"),
            near = near, nearMe = near.isEmpty() && (args.get("near_me")?.let { runCatching { it.asBoolean }.getOrNull() } == true || s.place != null),
            country = str("country") ?: s.place?.country ?: "US", currency = str("currency") ?: "USD",
            fast = str("fast")?.takeIf { it == "delivery" || it == "pickup" }, zip = s.place?.zip ?: "",
            recipe = str("recipe")?.trim()?.take(60)?.takeIf { it.isNotEmpty() },
            symbolReport = if (args.get("symbol_report")?.let { runCatching { it.asBoolean }.getOrNull() } == true) true else null,   // test 138
        )
        // Test 137 (= web app.js search): the old list is hidden at once while the new search runs, and comes back as it was on an error.
        val before = s.results
        _state.update { it.copy(statusText = "Searching for $query…", screen = AppScreen.RESULTS, results = emptyList()) }
        val r = withTimeoutOrNull(25_000L) { AinShopApi.search(request) } ?: run { _state.update { it.copy(results = before) }; return SearchOutcome(error = "timeout") }
        return when (r) {
            is AinShopApi.Result.Err -> { _state.update { it.copy(results = before) }; SearchOutcome(error = r.error, errorBody = r.message) }
            is AinShopApi.Result.Ok -> {
                val resp = r.value
                val isClarify = (resp.command == "clarify" || resp.needsType == true) && resp.clarify != null
                if (!isClarify) {
                    applySearchResult(query, resp, quiet = true)
                    if (resp.partial) pollForRest(query, request, listOf(query.lowercase(), "live").joinToString("|"))
                } else _state.update { it.copy(results = before) }   // test 137: a which-kind question keeps the old list
                SearchOutcome(response = resp)
            }
        }
    }

    fun setRunningLowOn(on: Boolean) {
        runLow.on = on
        saveRunLow()
        speak(if (on) RunningLow.statusLine(runLow) else "Running low is off. I won't mention it.", thenListen = listeningLoopActive)
    }

    fun toggleRunningLowCat(cat: String) {
        if (cat == "all") runLow.cats = if ("all" in runLow.cats) mutableListOf() else mutableListOf("all")
        else {
            val c = runLow.cats.filter { it != "all" }.toMutableList()
            if (cat in c) c.remove(cat) else c.add(cat)
            runLow.cats = c
        }
        saveRunLow()
    }

    /** "Share AIN Shop" — same words and address as the iPhone menu (menu.js shareApp). */
    fun shareApp() {
        _events.tryEmit(UiEvent.ShareText("AIN Shop — shop by voice, for blind and low-vision shoppers. ${ApiEndpoints.LIVE_BASE_URL}/"))
    }

    fun forgetName() {
        expectingName = false
        viewModelScope.launch { store.clearName() }
        speak(NameGreeting.clearedLine(_state.value.language), thenListen = listeningLoopActive)
    }

    private fun answerConfirm(request: ConfirmRequest, yes: Boolean) {
        _state.update { it.copy(pendingQuestion = null) }
        if (!yes) {
            if (request.kind == ConfirmKind.SHARE) {
                val entry = runCatching { gson.fromJson(request.payload, SharedMemoryEntry::class.java) }.getOrNull()
                speak("Okay, it stays on this phone only.")
                if (entry != null) search(entry.name)
            } else {
                speak("Okay, I won't.")
            }
            if (listeningLoopActive) listenOnce()
            return
        }
        when (request.kind) {
            ConfirmKind.BUY -> openResultConfirmed(request.index)
            ConfirmKind.DELETE -> {
                viewModelScope.launch {
                    when (request.payload) {
                        // Dec 23 2026 parity with the iPhone/web (legal-common.js): the first yes only asks again,
                        // the second yes deletes the family list (if she owns one) on our server, then wipes the phone.
                        "delete-all" -> askConfirmDelete("delete-all-2", DELETE_SURE)
                        "delete-all-2" -> {
                            extras.serverDeleteBody().let { body -> searchScope.launch { runCatching { AinShopApi.postJson("/api/delete-my-data", body) } } }
                            liveCall?.takeIf { it.active }?.stop("user")
                            wake.stop(); extrasPrefs.edit().clear().apply(); profilePrefs.edit().clear().apply()   // Dec 24: memory + voice choice too
                            store.clearAll(); speak(DELETE_DONE)
                        }
                        "forget-location" -> { store.forgetPlace(); speak("I've forgotten your place.") }
                        else -> {
                            val parts = request.payload.split("|")
                            if (parts.size == 2) {
                                store.removeFromList(parts[1])
                                speak("Removed ${parts[0]} from your list.")
                            }
                        }
                    }
                }
            }
            ConfirmKind.REORDER -> {
                viewModelScope.launch {
                    val entry = store.history.firstOrNull().orEmpty().firstOrNull { it.url == request.payload }
                    if (entry != null) {
                        store.addToList(ListItem(entry.title, entry.price, entry.currency, entry.store, entry.url, entry.image))
                        _events.tryEmit(UiEvent.OpenBrowser(entry.url))
                        speak("Opening ${entry.title} at ${entry.store}.")
                    }
                }
            }
            ConfirmKind.WATCH -> {
                if (request.payload == "whisper-download") {
                    viewModelScope.launch {
                        speak("Downloading Whisper now. I'll tell you when it's ready.")
                        val ok = WhisperFallback.downloadModel(getApplication()) { }
                        if (ok) speak("Whisper is ready. I'll use it when the phone's own hearing doesn't cover a language.")
                        else speak("The download didn't work just now. I'll keep using the phone's own hearing.")
                    }
                }
            }
            ConfirmKind.ROUNDUP_CHECK -> checkWatchlist(announce = true)
            ConfirmKind.SHARE -> {
                // A user-taught fact, confirmed by voice. Share it (item
                // facts only — never personal), then find the item.
                val entry = runCatching { gson.fromJson(request.payload, SharedMemoryEntry::class.java) }.getOrNull()
                if (entry == null) {
                    speak("I couldn't share that just now.")
                } else {
                    viewModelScope.launch {
                        when (SharedMemoryApi.teach(entry, "user")) {
                            is SharedMemoryApi.Result.Ok -> speak("Shared — other shoppers will find it instantly now.", thenListen = false)
                            is SharedMemoryApi.Result.Err -> speak("The shared memory isn't available yet, so it stays on this phone.", thenListen = false)
                        }
                        search(entry.name)
                    }
                }
            }
        }
        if (listeningLoopActive) listenOnce()
    }

    // ---- dispatch ----

    fun dispatch(action: VoiceAction, raw: String = "") {
        when (action) {
            is VoiceAction.Search -> searchWithPlace(action.query)
            VoiceAction.More -> searchMore()
            VoiceAction.Previous -> searchPrevious()
            VoiceAction.GoBack -> goBack()
            VoiceAction.StartOver -> startOver()
            VoiceAction.Stop -> { stopSpeaking(); speech.stopListening(); speak("Stopped.") }
            is VoiceAction.OpenResult -> requestOpen(action.index)
            is VoiceAction.DescribeResult -> describeResult(action.index)
            is VoiceAction.AddToList -> addResultToList(action.index)
            is VoiceAction.RememberWatch -> rememberWatch(action.index, action.targetPrice)
            is VoiceAction.WatchByWords -> watchByWords(action.query, action.targetPrice)
            VoiceAction.CheckWatchlist -> checkWatchlist(announce = true)
            is VoiceAction.GoToStore -> goToStore(action.name)
            VoiceAction.AllStores -> goToAllStores()
            VoiceAction.MyList -> goToLists()
            VoiceAction.BuyAgain -> goToLists(buyAgain = true)
            is VoiceAction.Reorder -> reorder(action.name)
            is VoiceAction.TrackOrder -> trackOrder(action.store)
            is VoiceAction.ReturnItem -> returnItem(action.store)
            VoiceAction.Deals -> dealsSummary()
            VoiceAction.Roundup -> roundup()
            VoiceAction.StoresNearMe -> storesNearMe()
            is VoiceAction.FastestDelivery -> fastestDelivery(action.query)
            VoiceAction.Help -> help()
            VoiceAction.Settings -> _state.update { it.copy(screen = AppScreen.SETTINGS) }
            is VoiceAction.SetLanguage -> setLanguage(action.code)
            is VoiceAction.SetSpeed -> setSpeed(action.speed)
            VoiceAction.ForgetLocation -> askConfirmDelete("forget-location", "Shall I forget your saved place?")
            VoiceAction.DeleteData -> askConfirmDelete("delete-all", "This deletes everything on this phone — your list, watched items and history. Are you sure?")
            is VoiceAction.Feedback -> recordFeedback(action.verdict, action.index)
            is VoiceAction.ReportMistake -> reportMistake(action.index)
            VoiceAction.MiniWindow -> enterMiniWindow()
            VoiceAction.FullWindow -> exitMiniWindow()
            VoiceAction.ConfirmYes -> { /* handled in handleHeard */ }
            VoiceAction.ConfirmNo -> { /* handled in handleHeard */ }
            VoiceAction.ScanBarcode -> _state.update { it.copy(screen = AppScreen.BARCODE) }
            VoiceAction.Identify -> openIdentify(null)
            is VoiceAction.ReadReviews -> readReviews(action.index)
            is VoiceAction.Compare -> compareResults(action.first, action.second)
            is VoiceAction.FindCoupon -> findCoupons(action.store)
            is VoiceAction.CallStore -> callStore(action.store)
            is VoiceAction.PriceHistory -> priceHistory(action.index)
            is VoiceAction.TellAboutStore -> tellAboutStore(action.store)
            is VoiceAction.SetSize -> setSize(action.kind, action.value)
            is VoiceAction.SearchInMySize -> searchInMySize(action.kind)
            is VoiceAction.MySizes -> mySizes(action.kind)
            is VoiceAction.ReturnWindow -> returnWindow(action.index)
            is VoiceAction.BackInStockWatch -> backInStockWatch(action.index)
            VoiceAction.CheckStockWatches -> checkStockWatches()
            is VoiceAction.TeachBarcode -> teachBarcode(action.name)
            VoiceAction.TakePhoto -> requestPhotoCapture()
            is VoiceAction.TeachAisle -> teachAisle(action.aisle, action.shelf)
            is VoiceAction.AskAisle -> askAisle(action.index)
            VoiceAction.Owner -> openOwner()
            VoiceAction.ReadOwnerNumbers -> speakOwnerNumbers()
            is VoiceAction.OwnerLogin -> ownerLogin(action.pin)
            is VoiceAction.AddFavorite -> addFavorite(action.store)
            is VoiceAction.RemoveFavorite -> removeFavorite(action.store)
            VoiceAction.ListFavorites -> listFavorites()
            is VoiceAction.Unknown -> {
                // The local parser didn't know it and it isn't noise:
                // ask the server's natural-language interpreter.
                interpretFallback(raw)
            }
        }
    }

    private fun askConfirmDelete(payload: String, question: String) {
        conversation.askConfirm(ConfirmRequest(ConfirmKind.DELETE, question, payload = payload))
        _state.update { it.copy(pendingQuestion = question) }
        speak(question, thenListen = true)
    }

    // ---- search: whole web, top 3 + count, 15-second cap, 5-minute cache ----

    /** A search, with a place choice ("in England") taken out of the words. */
    fun searchWithPlace(rawQuery: String) {
        val (query, country, placeName) = extractPlace(rawQuery)
        search(query, country = country, placeName = placeName)
    }

    private fun extractPlace(raw: String): Triple<String, String, String?> {
        val t = VoiceCommands.fix(raw)
        val m = Regex("\\b(?:in|from)\\s+([a-z][a-z ]{2,30})$").find(t)
        val place = m?.groupValues?.get(1)?.trim()
        if (place != null) {
            val code = placeCountries[place] ?: placeCountries.entries.firstOrNull { place.startsWith(it.key) }?.value
            if (code != null) {
                val query = t.removeSuffix(m.value).trim()
                    .removePrefix("search for ").removePrefix("search ").removePrefix("shop for ").removePrefix("buy ")
                    .trim()
                return Triple(query.ifEmpty { raw.trim() }, code, place)
            }
        }
        return Triple(raw.trim(), _state.value.place?.country ?: "US", null)
    }

    fun search(
        query: String,
        country: String = _state.value.place?.country ?: "US",
        placeName: String? = null,
        storeScope: String? = null,
        fresh: Boolean = false,
        fast: String? = null,
        broadOk: Boolean? = null,
    ) {
        val s = _state.value
        val request = SearchRequest(
            broadOk = broadOk,
            query = query,
            stores = storeScope?.let { listOf(it) } ?: emptyList(),
            near = placeName ?: "",
            nearMe = placeName == null && s.place != null,
            country = country,
            currency = "USD",
            fast = fast,
            fresh = fresh,
            zip = s.place?.zip ?: "",
        )
        val cacheKey = listOf(query.lowercase(), storeScope ?: "", placeName ?: "", country, fast ?: "", if (broadOk == true) "broad" else "").joinToString("|")
        if (!fresh) {
            val cached = searchCache[cacheKey]
            if (cached != null && System.currentTimeMillis() - cached.at < cacheTtlMs) {
                applySearchResult(query, cached.response, fromCache = true)
                return
            }
        }
        _state.update { it.copy(statusText = "Searching the whole web for $query…", screen = AppScreen.RESULTS) }
        waitStart(query)
        searchScope.launch {
            // Shared pure memory first: an item someone already remembered
            // answers instantly, with no live web search. A slow or
            // missing memory service never delays the live search.
            if (storeScope == null && fast == null && placeName == null && _state.value.shareMemoryEnabled) {
                val mem = withTimeoutOrNull(5_000L) { SharedMemoryApi.lookupByQuery(query) }
                if (mem is SharedMemoryApi.Result.Ok && mem.value != null) {
                    waitGap("results")
                    applyMemoryEntry(query, mem.value)
                    return@launch
                }
            }
            // 15-second cap: the first spoken answer never hangs.
            val first = withTimeoutOrNull(15_000L) { AinShopApi.search(request) }
            if (first == null) {
                // apply-five item 4: the waiter already said "Still checking more stores." at ~8 s
                // (unless sound + words are off); without it, the old line stays.
                if (waiter.spoke.isEmpty()) speak("Still checking — I'll read the first results as soon as they come in.", thenListen = false)
                // Keep checking in the background; the answer lands when it lands.
                val done = AinShopApi.search(request)
                if (waitTimedOut) return@launch   // the ~30 s stop was said: the late answer never lands
                when (done) {
                    is AinShopApi.Result.Ok -> { waitGap("results"); applySearchResult(query, done.value) }
                    is AinShopApi.Result.Err -> { waitGap("error"); lastLimitBody = done.message; searchFailed(done.error, query) }
                }
                return@launch
            }
            when (first) {
                is AinShopApi.Result.Ok -> {
                    if (!fresh) searchCache[cacheKey] = CachedSearch(first.value, System.currentTimeMillis())
                    waitGap("results")
                    applySearchResult(query, first.value)
                    if (first.value.partial) pollForRest(query, request, cacheKey)
                }
                is AinShopApi.Result.Err -> { waitGap("error"); lastLimitBody = first.message; searchFailed(first.error, query) }
            }
        }
    }

    private fun pollForRest(query: String, request: SearchRequest, cacheKey: String) {
        searchScope.launch {
            repeat(11) {
                delay(4_000)
                when (val r = AinShopApi.search(request.copy(fresh = true))) {
                    is AinShopApi.Result.Ok -> {
                        if (!r.value.partial) {
                            searchCache[cacheKey] = CachedSearch(r.value, System.currentTimeMillis())
                            applySearchResult(query, r.value, quiet = true)
                            return@launch
                        }
                    }
                    is AinShopApi.Result.Err -> return@launch
                }
            }
        }
    }

    private fun applySearchResult(query: String, response: SearchResponse, fromCache: Boolean = false, quiet: Boolean = false) {
        // test 137 (= web turntalk after learnPhrase): the server's search words vs his words — the same silent learning as the live call
        runCatching { val lq = response.query; val t = lastTurnText; if (!quiet && !fromCache && lq != null && t != null && response.products.isNotEmpty() && !lq.equals(t, ignoreCase = true)) hearLearn.observe(t, lq) }
        // The server asked "which kind?" first (a vague item, same contract
        // as the iPhone: {command:'clarify', clarify:{item, options}, say}).
        // Hold the question; never show an empty result list for it.
        val cq = response.clarify
        if (!quiet && (response.command == "clarify" || response.needsType == true) && cq != null) {
            val held = ClarifyResolver.from(cq.item, cq.options, response.say, cq.queries, said = query)
            if (held != null) {
                val question = response.say?.takeIf { it.isNotBlank() } ?: ClarifyResolver.questionLine(held.item, held.options)
                pendingClarify = held.copy(question = question)
                clarifyAsked = 1
                searchCache.entries.removeIf { it.value.response === response }
                _state.update { it.copy(pendingQuestion = question, clarifyOptions = held.options, statusText = question) }
                speak(question, thenListen = true)
                return
            }
        }
        val favs = _state.value.favorites
        // Dec 24: memory is a SOFT order only (liked brands first, disliked last, nothing hidden) — memory on only
        // Test 140 (rule d, = web turntalk): the server's ONE final order (right kind, in stock, store
        // fit, plain kind first) is kept — only favourite stores move up (stable). The old cheapest-first
        // sort put $9.95 shoe buckles / bow ties first on Android whatever the server ranked.
        val ordered = profile.rankResults(response.products.sortedWith(
            compareByDescending<Product> { it.store in favs }
        ), { it.title }, { it.store })
        val total = response.total.takeIf { it > 0 } ?: ordered.size
        conversation.rememberSearch(query, ordered, total)
        _state.update {
            it.copy(
                query = query, results = ordered, totalResults = total,
                partial = response.partial, shownCount = minOf(3, ordered.size),
                currentIndex = if (ordered.isNotEmpty()) 0 else -1,
                screen = AppScreen.RESULTS, fromSharedMemory = false,
            )
        }
        viewModelScope.launch {
            store.recordSightings(ordered)
            store.saveLastSession(gson.toJson(conversation.toSnapshot()))
        }
        // A brand-new item gets remembered: the next person asking for it
        // gets the answer instantly. Public web facts only, in the
        // background — the answer is never held up by this.
        rememberProductsToMemory(ordered.take(3))
        if (quiet) return
        if (ordered.isEmpty()) {
            playCue(Cue.ERROR)   // apply-five item 5 D: couldn't find
            // test 143 (= web resultsSpeech): a failed source is said as a failure, never "nothing exists"
            if (response.sourceFailed == true && !response.say.isNullOrBlank()) { speak(listOfNotNull(response.say, response.categoryRules?.spokenLine()).joinToString(" ")); return }   // + the category line ("I can't book hotels…")
            speak("I couldn't find anything for $query. Try different words, or say it again.")
            return
        }
        playCue(Cue.RESULTS_READY)   // apply-five item 5 E
        // Dec 23 parity, recipe to cart (= web turntalk land → buywalk setPendingRecipe): the server
        // turned a dish into its ingredients and already asked "Want me to add them all to your list?"
        val rc = response.recipe
        val groups = response.results.orEmpty()
        if (response.intent == "make_recipe" && rc != null && groups.isNotEmpty() && !response.say.isNullOrBlank()) {
            extras.setPendingRecipe(rc.dish, groups.map { it.query to it.products.firstOrNull() })
            speakResults(response.say + limitTail(response))
            return
        }
        val top = ordered.take(3)
        val spoken = buildString {
            if (response.partial && !response.weakTop.isNullOrEmpty()) append(SpokenLines.line("weak_first") + " ")   // test 140 (rule f, = web turn): a weak early list is said to be weak
            response.rulesNote?.takeIf { it.isNotBlank() }?.let { append("$it ") }   // test 141 (rules 6/10/11, = web turn): an unconfirmed allergy / model / age is said first
            if (response.closest == null && response.kindClosest == null && response.namedHeard == null)
                response.topCheck?.spokenLine()?.let { append("$it ") }   // test 142 (rule 5, = web turn say): the top is only the closest / a bulk pack / luxury, said first
            if (response.timeCapped == true) response.timeCapSay?.takeIf { it.isNotBlank() }?.let { append("$it ") }   // test 143 (= web): the 12 s cap, said honestly
            append("We found $total results for $query. Here are the top three. ")
            top.forEachIndexed { i, p ->
                append("${i + 1}. ${shortSpoken(p)}. ")
            }
            response.groceryNote?.say?.takeIf { it.isNotBlank() }?.let { append("$it ") }   // test 144 (= web): Kroger store/ZIP line
            categoryLineFor(response, query)?.let { append("$it ") }   // test 143 (= web resultsSpeech): the category safety / fit line + one question, after the items
            append("Say \"next\" for more, or say a number to hear one in detail.")
        }
        speakResults(spoken + limitTail(response))
    }
    /** Test 137 round 2 (= web turntalk resultsSpeech): near the daily search limit, the results line ends with the one-time warning. */
    private fun limitTail(response: SearchResponse): String = runCatching { Limits.warnLine(response.limits, PrefsKeyValue(profilePrefs))?.let { " $it" } }.getOrNull().orEmpty()

    // ---- shared pure memory: instant answers, then remembering ----

    /** An item the shared memory already knows: answer instantly, with
     *  no live web search. The price is labelled with its age, and an
     *  old price is flagged honestly. */
    private fun applyMemoryEntry(query: String, entry: SharedMemoryEntry) {
        val latest = entry.latestPrice()
        val offer = entry.offers.firstOrNull()
        val product = Product(
            title = entry.name, brand = entry.brand.ifEmpty { null },
            store = offer?.store ?: latest?.store ?: "",
            price = latest?.price, currency = latest?.currency ?: "USD",
            url = offer?.url ?: "", rating = entry.rating, reviews = entry.reviews,
            inStock = offer?.inStock,
        )
        conversation.rememberSearch(query, listOf(product), 1)
        _state.update {
            it.copy(
                query = query, results = listOf(product), totalResults = 1,
                partial = false, shownCount = 1, currentIndex = 0,
                screen = AppScreen.RESULTS, fromSharedMemory = true,
            )
        }
        viewModelScope.launch { store.saveLastSession(gson.toJson(conversation.toSnapshot())) }
        val ageDays = latest?.let { (System.currentTimeMillis() - it.at) / 86_400_000L } ?: -1
        val spoken = buildString {
            append("From shared memory — no search needed. ")
            append("${entry.name}. ")
            if (latest != null) {
                append("${Money.speak(latest.price, latest.currency)} at ${latest.store}. ")
                if (ageDays > 7) append("That price is from $ageDays days ago — say search live if you want it checked now. ")
            } else {
                append("No price remembered yet. ")
            }
            val aisle = entry.aisles.firstOrNull()
            if (aisle != null) {
                append("In ${aisle.store} it sits in aisle ${aisle.aisle}")
                if (aisle.shelf.isNotBlank()) append(", shelf ${aisle.shelf}")
                append(". ")
            }
            if (entry.allergens.isNotEmpty()) append("Allergens: ${entry.allergens.joinToString(", ")}. ")
            if (entry.photoFacts.isNotBlank()) append("From a photo: ${entry.photoFacts} ")
        }
        speak(spoken.toString().trim(), thenListen = listeningLoopActive)
    }

    /** Remember live-search results in the shared memory (public web
     *  facts only). Background, best-effort: a missing memory service
     *  changes nothing about the answer. */
    private fun rememberProductsToMemory(products: List<Product>) {
        if (!_state.value.shareMemoryEnabled || products.isEmpty()) return
        searchScope.launch {
            for (p in products) {
                SharedMemoryApi.teach(SharedMemoryEntry.Companion.fromProduct(p, _state.value.query), "web")
            }
        }
    }

    private fun rememberEntryToMemory(entry: SharedMemoryEntry?, origin: String) {
        if (entry == null || !_state.value.shareMemoryEnabled) return
        searchScope.launch { SharedMemoryApi.teach(entry, origin) }
    }

    /** "Where is this in the store?" — the on-phone aisle first, then
     *  the shared memory. If nobody taught it, say so — never guess. */
    private fun askAisle(index: Int) {
        val p = _state.value.results.getOrNull(index) ?: run {
            speak("I don't have a result number ${index + 1}."); return
        }
        viewModelScope.launch {
            val mine = store.myAisleFor(p.store)
            if (mine != null) {
                speak("${p.title} sits in aisle ${mine.aisle} at ${p.store}" + if (mine.shelf.isNotBlank()) ", shelf ${mine.shelf}" else "" + ".", thenListen = listeningLoopActive)
                return@launch
            }
            val mem = withTimeoutOrNull(5_000L) { SharedMemoryApi.lookupByQuery(p.title) }
            val aisle = (mem as? SharedMemoryApi.Result.Ok)?.value
                ?.aisles?.firstOrNull { it.store.equals(p.store, ignoreCase = true) }
            if (aisle != null) {
                speak("${p.title} sits in aisle ${aisle.aisle} at ${p.store}" + if (aisle.shelf.isNotBlank()) ", shelf ${aisle.shelf}" else "" + ".", thenListen = listeningLoopActive)
            } else {
                speak("Nobody has taught me where ${p.title} sits in ${p.store} yet. If you know, say: this is in aisle 5.", thenListen = listeningLoopActive)
            }
        }
    }

    /** "This is in aisle 5" — saved on this phone at once; shared only
     *  after a voice yes. */
    private fun teachAisle(aisle: String, shelf: String) {
        val s = _state.value
        val p = s.results.getOrNull(s.currentIndex) ?: s.results.firstOrNull()
        if (p == null) {
            speak("I need an item on screen first — search for it, then tell me the aisle.", thenListen = listeningLoopActive)
            return
        }
        viewModelScope.launch {
            store.saveMyAisle(MemoryAisle(store = p.store, aisle = aisle, shelf = shelf))
            val entry = SharedMemoryEntry.Companion.fromProduct(p, s.query).copy(
                aisles = listOf(MemoryAisle(store = p.store, aisle = aisle, shelf = shelf)),
                origin = "user",
            )
            val question = "Shall I share that ${p.title} is in aisle $aisle at ${p.store} with other shoppers?"
            conversation.askConfirm(ConfirmRequest(ConfirmKind.SHARE, question, payload = gson.toJson(entry)))
            _state.update { it.copy(pendingQuestion = question) }
            speak("Saved on this phone — aisle $aisle at ${p.store}. $question", thenListen = true)
        }
    }

    fun setShareMemoryEnabled(enabled: Boolean) {
        viewModelScope.launch {
            store.setShareMemoryEnabled(enabled)
            speak(
                if (enabled) "Shared memory is on. I'll share item facts only — never anything personal."
                else "Shared memory is off. Nothing will leave this phone.",
                thenListen = listeningLoopActive,
            )
        }
    }

    private var lastLimitBody: String? = null   // test 137 round 2: the last 429 body (which limit + reset_at)
    private fun searchFailed(error: String, query: String) {
        val message = when (error) {
            "offline" -> "I'm offline just now, so I can't search. Check your connection and try again."
            "timeout" -> "The search took too long and I stopped it, so it never hangs. Try again."
            "rate_limited" -> Limits.refusedLine(lastLimitBody)   // test 137 round 2: was "give it a minute" — it is a DAILY limit; now which limit, 0 left, reset time
            "off_topic" -> "I only help with shopping, so I can't search for that."
            else -> "The search didn't work just now. Try again."
        }
        playCue(Cue.ERROR)   // apply-five item 5 D
        speak(message, thenListen = listeningLoopActive)
    }

    /**
     * Results are read 3 at a time and can be interrupted (iPhone build 130):
     * while she reads, the phone also listens, and a SHORT command said over
     * her ("next", "more", "stop", "wait", "number 2", "buy number 2") cuts
     * her off at once. "stop"/"wait" over her reading only quiets her and she
     * keeps listening. Her own words heard back are ignored (echo guard).
     * Tapping Talk also cuts her off. Numbers stay the same across pages.
     * NEEDS A REAL PHONE: listening while speaking depends on the phone's
     * echo cancelling; on phones where the recogniser refuses to start while
     * the voice plays, the tap still interrupts.
     */
    private fun speakResults(text: String) {
        readingResults = true
        speak(text, thenListen = listeningLoopActive)   // speak() opens the listener over her (listenOverHer)
    }

    /** True while the listener opened over one of her lines is running. */
    private var overHer = false

    /**
     * Phase 2 (Nati: "cannot interrupt"). While she speaks a line that waits for him,
     * the phone also listens, same as the iPhone's cheaper voice (turntalk.js keeps
     * the mic live for barge-in over every line). A stop word or a new request said
     * over her (bargein.js rules: 2+ words with a word not in her line) cuts her at
     * once; her own words heard back never do (echo guard). "stop"/"wait" only quiets
     * her and she keeps listening. NEEDS A REAL PHONE: listening while the voice
     * plays depends on the phone's echo cancelling; tapping Talk always cuts her.
     */
    private fun listenOverHer(line: String) {
        if (!listeningLoopActive || _state.value.inCall) return
        viewModelScope.launch {
            delay(400)   // let her first words start, so the echo guard has her line (apply-five item 2: was 700)
            if (!speech.isSpeaking.value || _state.value.inCall || speech.isListening.value) return@launch
            overHer = true
            speech.listen(
                languageCode = _state.value.language,
                onPartial = { partial ->
                    if (overHer && speech.isSpeaking.value && !isOwnEcho(partial) &&
                        (isBargeInCommand(partial) || BargeIn.onWords(true, partial, line, false, false).action == "cut")) { stopSpeaking() }
                },
                onFinal = { heard ->
                    val wasOver = overHer
                    overHer = false
                    readingResults = false
                    if (wasOver && isOwnEcho(heard)) { if (!speech.isSpeaking.value && listeningLoopActive) listenOnce(); return@listen }
                    if (wasOver && Regex("^(stop|wait|hold on|pause|quiet)$").matches(VoiceCommands.fix(heard))) {
                        stopSpeaking(); listenOnce(); return@listen
                    }
                    stopSpeaking()
                    handleHeard(heard)
                },
                onError = {
                    overHer = false
                    readingResults = false
                    // If her line already ended while this listener ran, nobody else will
                    // listen — pick the normal listening back up (never go deaf).
                    if (listeningLoopActive && !_state.value.inCall && !speech.isSpeaking.value && !speech.isListening.value) listenOnce()
                },
            )
        }
    }

    private fun isBargeInCommand(text: String): Boolean {
        val t = VoiceCommands.fix(text)
        return Regex("^(next|more|stop|wait|hold on|pause|quiet|previous|back|(buy )?(number |the )?(\\d+|one|two|three|four|five|six|seven|eight|nine|ten|first|second|third|fourth|fifth)( one)?)$").matches(t)
    }

    private fun isOwnEcho(text: String): Boolean {
        val (onHer, tight) = speech.lastUtteranceOnHer()
        val near = speech.lastUtteranceNear()   // test 139 (R1): her echo tail
        return EchoGuard.isEchoFinal(text, speech.recentLines(), System.currentTimeMillis(), onHer, tight, near)
    }

    // test 141 (rules 4/9 + 13-16, = web): delivery first, exact price (+ unit price) or "price not shown",
    // shipping total / stock / return words only as listed; the unknowns named once ("... not shown").
    private fun shortSpoken(p: Product): String = p.spokenLine(p.title).removeSuffix(".")

    fun searchMore() {
        val s = _state.value
        if (s.results.isEmpty()) { speak("There's nothing to show more of yet. Tell me what you're looking for."); return }
        val next = (s.shownCount + 3).coerceAtMost(s.results.size)
        if (next == s.shownCount) { speak("That's all ${s.results.size} results I have for ${s.query}."); return }
        val chunk = s.results.subList(s.shownCount, next)
        _state.update { it.copy(shownCount = next) }
        conversation.rememberMore(next)
        val spoken = chunk.mapIndexed { i, p -> "${s.shownCount + i + 1}. ${shortSpoken(p)}." }.joinToString(" ")
        speakResults(spoken)
    }

    private fun searchPrevious() {
        val s = _state.value
        if (s.shownCount <= 3) { speak("You're already at the first three."); return }
        val prev = (s.shownCount - 3).coerceAtLeast(3)
        val chunk = s.results.subList(prev - 3, prev)
        _state.update { it.copy(shownCount = prev) }
        speak(chunk.mapIndexed { i, p -> "${prev - 2 + i}. ${shortSpoken(p)}." }.joinToString(" "), thenListen = listeningLoopActive)
    }

    private fun goBack() {
        _state.update { it.copy(screen = AppScreen.HOME) }
        speak("Back at the start. What are you looking for?", thenListen = listeningLoopActive)
    }

    private fun startOver() {
        conversation.clearSearch()
        _state.update { it.copy(screen = AppScreen.HOME, results = emptyList(), totalResults = 0, shownCount = 0, query = "", currentIndex = -1) }
        speak("Starting over. What are you looking for?", thenListen = listeningLoopActive)
    }

    // ---- one result: describe, open, buy ----

    /** "Open number 2" / a Buy button pressed by voice — the read-back first. */
    private fun requestOpen(index: Int) = askBuyConfirm(index + 1)

    /**
     * Build 130 read-back (same words as the iPhone, rules/StoreGate.kt):
     * the item, its size/option, the total (honest: "about … not confirmed
     * yet" unless the store checked it), the seller/store, returns ("Returns
     * not shown" — never invented), then "Is this right?". Only a clear yes
     * opens the store; no = back to the results; anything else = new request.
     */
    private fun askBuyConfirm(n: Int) {
        val res = _state.value.results
        if (res.isEmpty()) { speak("Search for something first, then say buy and its number.", thenListen = true); return }
        if (n < 1 || n > res.size) {
            speak("I have ${res.size}" + (if (res.size == 1) " result" else " results") + ". Say buy and a number from 1 to ${res.size}.", thenListen = true); return
        }
        val p = res[n - 1]
        val item = BuyItem(
            title = p.title, store = p.store, price = p.price, currency = p.currency, seller = p.seller,
            option = p.optionText().ifEmpty { null }, returns = p.returnsText().ifEmpty { null },
            priceConfirmed = p.priceConfirmed == true, priceSource = p.priceSource, shortName = p.shortName,
        )
        pendingBuy = PendingBuy(n, item)
        conversation.clearConfirm()   // one question at a time
        val line = StoreGate.buyFactsLine(item, n)
        _state.update { it.copy(pendingQuestion = line, currentIndex = n - 1) }
        speak(line, thenListen = true)
    }

    fun openResultConfirmed(index: Int, say: Boolean = true) {
        val p = _state.value.results.getOrNull(index) ?: return
        _state.update { it.copy(currentIndex = index) }
        viewModelScope.launch {
            if (!profile.temporary()) store.recordHistory(HistoryEntry(p.title, p.price, p.currency, p.store, p.url, p.image))   // test 140 round 2: temporary mode saves nothing
        }
        if (!profile.temporary()) extras.noteBuy(p)   // test 140 round 2: temporary mode saves nothing. Dec 23 parity: the usual basket (weekly shop) + the rating ask count
        _state.update { it.copy(pendingQuestion = null) }
        _events.tryEmit(UiEvent.OpenBrowser(p.checkoutUrl?.takeIf { it.isNotBlank() } ?: p.url))
        val rate = extras.ratingQuestion()
        if (say) speak("Opening ${p.store.ifBlank { "the store" }}. The store's own page will take your payment — I never see your card." + (rate?.let { " $it" } ?: ""), thenListen = listeningLoopActive || rate != null)
    }

    fun describeResult(index: Int) {
        val p = _state.value.results.getOrNull(index) ?: run {
            speak("I don't have a result number ${index + 1}."); return
        }
        _state.update { it.copy(currentIndex = index) }
        viewModelScope.launch {
            when (val d = AinShopApi.details(p.url, p.store, p.image)) {
                is AinShopApi.Result.Ok -> {
                    val det = d.value
                    val parts = ArrayList<String>()
                    if (!det.looks.isNullOrBlank()) parts.add(det.looks)
                    if (!det.description.isNullOrBlank()) parts.add(det.description)
                    det.highlights.take(2).forEach { parts.add(it) }
                    val price = det.price?.let { Money.speak(it, det.currency ?: p.currency) }
                        ?: p.price?.let { Money.speak(it, p.currency) }
                    val rating = det.rating?.let { "$it stars" + (det.reviews?.let { r -> " from $r reviews" } ?: "") }
                        ?: p.rating?.let { "$it stars" }
                    speak(
                        "${p.title}. " +
                            (price?.let { "It costs $it. " } ?: "") +
                            (rating?.let { "Rated $it. " } ?: "") +
                            (det.inStock?.let { if (it) "In stock. " else "Out of stock. " } ?: "") +
                            parts.joinToString(" "),
                        thenListen = listeningLoopActive,
                    )
                }
                is AinShopApi.Result.Err -> speak("${p.title}. I couldn't read its page just now.", thenListen = listeningLoopActive)
            }
        }
    }

    // ---- the five features from Nov 20, part 2 ----

    /** "What do buyers say about this?" — rating + description + what the
     *  web says. Never invents a review. */
    private fun readReviews(index: Int) {
        val p = _state.value.results.getOrNull(index) ?: run {
            speak("I don't have a result number ${index + 1}."); return
        }
        _state.update { it.copy(currentIndex = index) }
        viewModelScope.launch {
            // Build 130: TWO sentences from real review data only — the
            // rating, the count and a buyer's own words (rules/ReviewSummary.kt,
            // same as the iPhone). Never invented; none = "no reviews yet".
            val det = (withTimeoutOrNull(12_000L) { AinShopApi.details(p.url, p.store, p.image) } as? AinShopApi.Result.Ok)?.value
            val texts = (det?.reviewsText?.takeIf { it.isNotEmpty() } ?: p.reviewsText.orEmpty())
                .filter { it.text.isNotBlank() }.map { ReviewText(it.text, it.rating) }
            val data = ReviewData(det?.rating ?: p.rating, det?.reviews ?: p.reviews, texts)
            speak(ReviewSummary.twoSentences(data).text, thenListen = listeningLoopActive)
        }
    }

    /** "Compare the first one and the second one" — price, rating and key
     *  differences, spoken side by side. */
    private fun compareResults(first: Int, second: Int) {
        val s = _state.value
        if (first < 0 || second < 0 || first >= s.results.size || second >= s.results.size || first == second) {
            speak("I need two results to compare. Say \"compare the first one and the second one\".", thenListen = listeningLoopActive)
            return
        }
        val a = s.results[first]
        val b = s.results[second]
        speak(
            Comparison.speak(Comparison.ComparedPair(a, b), ordinalLabel(first), ordinalLabel(second)),
            thenListen = listeningLoopActive,
        )
    }

    private fun ordinalLabel(index: Int): String = when (index) {
        0 -> "the first one"; 1 -> "the second one"; 2 -> "the third one"
        3 -> "the fourth one"; 4 -> "the fifth one"; else -> "number ${index + 1}"
    }

    /** "Is there a coupon for Walmart?" — from the web, read as found,
     *  with the warning. Never invents a code. */
    private fun findCoupons(store: String?) {
        val s = _state.value
        val storeName = store ?: s.results.getOrNull(s.currentIndex)?.store
        val product = if (store == null) s.results.getOrNull(s.currentIndex) else null
        viewModelScope.launch {
            val result = couponFinder.find(storeName, product)
            speak(couponFinder.speak(result, storeName), thenListen = listeningLoopActive)
        }
    }

    /** "Call Walmart" — opens the dialer with the store's public number
     *  shown. The app never dials by itself. This is different from
     *  pausing for an incoming call (see CallHandler). */
    private fun callStore(store: String?) {
        val s = _state.value
        val name = store
            ?: s.results.getOrNull(s.currentIndex)?.store
            ?: s.activeStore
        if (name.isNullOrBlank()) {
            speak("Which store shall I call?", thenListen = listeningLoopActive)
            return
        }
        val contact = StoreDirectory.byName(name)
        if (contact?.phone.isNullOrBlank()) {
            speak("I don't have a public phone number for $name.", thenListen = listeningLoopActive)
            return
        }
        val readable = contact!!.phone!!.replace(Regex("[^0-9]"), " ").replace(Regex("\\s+"), " ").trim()
        speak(
            "Calling $name at $readable. Your phone will show the number first — you choose to call.",
            thenListen = false,
        )
        _events.tryEmit(UiEvent.Dial(contact.phone!!))
    }

    /** "Was this cheaper before?" — only from prices this phone has
     *  actually seen (searches + watchlist). Never guessed. */
    private fun priceHistory(index: Int) {
        val p = _state.value.results.getOrNull(index) ?: run {
            speak("I don't have a result number ${index + 1}."); return
        }
        val current = p.price
        if (current == null) {
            speak("This one has no price shown, so I can't compare it.", thenListen = listeningLoopActive)
            return
        }
        viewModelScope.launch {
            val sightings = store.priceHistoryFor(p.title, p.store, p.url)
            val watch = store.watchlist.firstOrNull().orEmpty()
                .firstOrNull { it.url == p.url || (it.title == p.title && it.store == p.store) }
            val priorPrices = sightings.map { it.price } +
                listOfNotNull(watch?.firstPrice, watch?.lastPrice)
            if (priorPrices.size <= 1) {
                speak(
                    "I haven't seen ${p.title} before, so I can't tell yet whether this is the best price. " +
                        "I'll remember ${Money.speak(current, p.currency)} from now on.",
                    thenListen = listeningLoopActive,
                )
                return@launch
            }
            val lowest = priorPrices.min()
            when {
                lowest < current -> speak(
                    "Yes — it was cheaper before. The lowest I've seen is ${Money.speak(lowest, p.currency)}, " +
                        "and it's ${Money.speak(current, p.currency)} now.",
                    thenListen = listeningLoopActive,
                )
                else -> speak(
                    "This is the best price I've seen so far — ${Money.speak(current, p.currency)}.",
                    thenListen = listeningLoopActive,
                )
            }
        }
    }

    /** "Tell me about Walmart" — nearest location, hours, phone, delivery,
     *  online-only. Only verified facts; unknowns are said as unknown. */
    private fun tellAboutStore(store: String?) {
        val s = _state.value
        val name = store
            ?: s.activeStore
            ?: s.results.getOrNull(s.currentIndex)?.store
            ?: s.results.firstOrNull()?.store
        if (name.isNullOrBlank()) {
            speak("Which store shall I tell you about?", thenListen = listeningLoopActive)
            return
        }
        viewModelScope.launch {
            val info = storeInfoProvider.tellMeAbout(name, _state.value.place)
            speak(storeInfoProvider.speak(info, _state.value.place), thenListen = listeningLoopActive)
        }
    }

    // ---- sizes: remembered on this phone only, men's clothing first ----

    private fun setSize(kind: String, value: String) {
        viewModelScope.launch {
            when (kind) {
                "pants" -> {
                    val parts = value.split("x")
                    if (parts.size == 2) {
                        store.setSize("pantsWaist", parts[0])
                        store.setSize("pantsLength", parts[1])
                        speak(askMemory("Your pants size is saved as ${parts[0]} by ${parts[1]}."), thenListen = listeningLoopActive)
                    }
                }
                "shirt" -> { store.setSize("shirt", value); speak(askMemory("Your shirt size is saved as $value."), thenListen = listeningLoopActive) }
                "shoe" -> { store.setSize("shoe", value); speak(askMemory("Your shoe size is saved as $value."), thenListen = listeningLoopActive) }
                "pantsWaist" -> { store.setSize("pantsWaist", value); speak(askMemory("Your pants waist is saved as $value."), thenListen = listeningLoopActive) }
                "pantsLength" -> { store.setSize("pantsLength", value); speak(askMemory("Your pants length is saved as $value."), thenListen = listeningLoopActive) }
            }
        }
    }

    /** Dec 24 (= web sizes.js -> profilememory afterSizeSaved): the first saved size asks the memory question once. */
    private fun askMemory(line: String): String { val q = profile.afterSizeSaved(); return if (q.isNotEmpty()) "$line $q" else line }

    /** "Show me shirts in my size" — the saved size goes into the search.
     *  If the size isn't saved, the app asks instead of guessing. */
    private fun searchInMySize(kind: String) {
        viewModelScope.launch {
            val sizes = store.sizes.firstOrNull() ?: MySizes()
            when (kind) {
                "shirt" -> {
                    if (sizes.shirt.isBlank()) {
                        speak("I don't have your shirt size saved yet. What is it? Say, for example, my shirt size is large.", thenListen = true)
                    } else search("men's shirts size ${sizes.shirt}")
                }
                "pants" -> {
                    if (sizes.pantsWaist.isBlank()) {
                        speak("I don't have your pants size saved yet. What is it? Say, for example, my pants are 34 by 32.", thenListen = true)
                    } else {
                        val size = if (sizes.pantsLength.isNotBlank()) "${sizes.pantsWaist}x${sizes.pantsLength}" else sizes.pantsWaist
                        search("men's pants size $size")
                    }
                }
                "shoe" -> {
                    if (sizes.shoe.isBlank()) {
                        speak("I don't have your shoe size saved yet. What is it? Say, for example, my shoe size is 10.", thenListen = true)
                    } else search("men's shoes size ${sizes.shoe}")
                }
            }
        }
    }

    private fun mySizes(kind: String?) {
        viewModelScope.launch {
            val sizes = store.sizes.firstOrNull() ?: MySizes()
            val out = when (kind) {
                "shirt" -> if (sizes.shirt.isBlank()) "I don't have your shirt size saved yet." else "Your shirt size is ${sizes.shirt}."
                "pants" -> if (sizes.pantsWaist.isBlank()) "I don't have your pants size saved yet." else "Your pants are ${sizes.pantsWaist}" + if (sizes.pantsLength.isNotBlank()) " by ${sizes.pantsLength}." else "."
                "shoe" -> if (sizes.shoe.isBlank()) "I don't have your shoe size saved yet." else "Your shoe size is ${sizes.shoe}."
                else -> {
                    val parts = ArrayList<String>()
                    parts.add(if (sizes.shirt.isBlank()) "no shirt size" else "shirt ${sizes.shirt}")
                    parts.add(if (sizes.pantsWaist.isBlank()) "no pants size" else "pants ${sizes.pantsWaist}" + if (sizes.pantsLength.isNotBlank()) " by ${sizes.pantsLength}" else "")
                    parts.add(if (sizes.shoe.isBlank()) "no shoe size" else "shoe ${sizes.shoe}")
                    "Your sizes: " + parts.joinToString(", ") + "."
                }
            }
            speak(out, thenListen = listeningLoopActive)
        }
    }

    // ---- return windows: the store's published window, or "I don't know" ----

    private fun returnWindow(index: Int) {
        val p = _state.value.results.getOrNull(index) ?: run {
            speak("I don't have a result number ${index + 1}."); return
        }
        val contact = StoreDirectory.byUrl(p.url) ?: StoreDirectory.byName(p.store)
        if (contact?.returnWindow.isNullOrBlank()) {
            speak("I don't know the return window for ${p.store}.", thenListen = listeningLoopActive)
            return
        }
        val note = contact!!.returnNote?.let { " $it." } ?: ""
        speak(
            "${contact.name} gives you ${contact.returnWindow} to return this.$note " +
                "Return windows can change, so the store's own page is the final word.",
            thenListen = listeningLoopActive,
        )
    }

    // ---- back in stock: watch what was out of stock, alert when it's back ----

    private fun backInStockWatch(index: Int) {
        val p = _state.value.results.getOrNull(index) ?: run {
            speak("I don't have a result number ${index + 1}."); return
        }
        if (p.inStock == true) {
            speak("That one is in stock now, so there's nothing to watch for.", thenListen = listeningLoopActive)
            return
        }
        viewModelScope.launch {
            val added = store.addStockWatch(
                StockWatch(title = p.title, query = _state.value.query, store = p.store, url = p.url, lastPrice = p.price, currency = p.currency)
            )
            speak(
                if (added) "I'll watch it and tell you as soon as ${p.title} is back in stock at ${p.store}."
                else "I'm already watching that one for you.",
                thenListen = listeningLoopActive,
            )
        }
    }

    fun checkStockWatches() {
        viewModelScope.launch {
            val alerts = checkStockWatchesInternal()
            if (alerts.isEmpty()) {
                speak("Nothing you're watching is back in stock yet.", thenListen = listeningLoopActive)
            } else {
                speak(alerts.joinToString(" "), thenListen = listeningLoopActive)
            }
        }
    }

    /** One fresh check of every stock watch. Returns spoken alerts for
     *  items that are back in stock; those watches are removed. An item
     *  that still isn't listed, or is still out of stock, keeps waiting. */
    private suspend fun checkStockWatchesInternal(): List<String> {
        val watches = store.stockWatches.firstOrNull().orEmpty()
        if (watches.isEmpty()) return emptyList()
        val alerts = ArrayList<String>()
        for (watch in watches) {
            val request = SearchRequest(query = watch.query, country = _state.value.place?.country ?: "US", currency = "USD", fresh = true)
            when (val result = withTimeoutOrNull(15_000L) { AinShopApi.search(request) }) {
                is AinShopApi.Result.Ok -> {
                    val match = result.value.products.firstOrNull { p ->
                        (watch.url.isNotBlank() && p.url == watch.url) ||
                            (p.title.equals(watch.title, ignoreCase = true) && p.store == watch.store)
                    }
                    if (match != null && match.inStock == true) {
                        val price = match.price?.let { " for ${Money.speak(it, match.currency)}" } ?: ""
                        alerts.add("Good news — ${watch.title} is back in stock at ${match.store}$price.")
                        store.removeStockWatch(watch.url.ifEmpty { watch.title })
                    }
                }
                else -> Unit // A failed check changes nothing; the watch stays.
            }
        }
        return alerts
    }

    // ---- shopping list, Buy again, reorder ----

    private fun addResultToList(index: Int?) {
        val s = _state.value
        val p = index?.let { s.results.getOrNull(it) } ?: s.results.getOrNull(s.currentIndex)
        if (p == null) { speak("There's nothing to add to your list yet."); return }
        viewModelScope.launch {
            store.addToList(ListItem(p.title, p.price, p.currency, p.store, p.url, p.image))
            playCue(Cue.PICKED)   // apply-five item 5 C: it really is on the list
            speak("Added ${p.title} to your list.", thenListen = listeningLoopActive)
        }
    }

    private fun goToLists(buyAgain: Boolean = false) {
        _state.update { it.copy(screen = AppScreen.LISTS) }
        if (buyAgain) {
            viewModelScope.launch {
                val bought = store.history.firstOrNull().orEmpty().take(5)
                if (bought.isEmpty()) {
                    speak("You haven't bought anything through the app yet, so there's nothing to buy again.", thenListen = listeningLoopActive)
                } else {
                    speak(
                        "Buy again: " + bought.mapIndexed { i, e -> "${i + 1}. ${e.title} at ${e.store}." }.joinToString(" ") +
                            " Say \"reorder\" and the name to buy one again.",
                        thenListen = listeningLoopActive,
                    )
                }
            }
        } else {
            val items = _state.value.shoppingList
            speak(
                if (items.isEmpty()) "Your list is empty."
                else "Your list: " + items.mapIndexed { i, e -> "${i + 1}. ${e.title}." }.joinToString(" "),
                thenListen = listeningLoopActive,
            )
        }
    }

    private fun reorder(name: String) {
        viewModelScope.launch {
            val entry = store.history.firstOrNull().orEmpty()
                .firstOrNull { it.title.contains(name, ignoreCase = true) || name.contains(it.title, ignoreCase = true) }
            if (entry == null) {
                speak("I can't find $name in what you bought before.", thenListen = listeningLoopActive)
                return@launch
            }
            val question = "Shall I order ${entry.title} again from ${entry.store}?"
            conversation.askConfirm(ConfirmRequest(ConfirmKind.REORDER, question, payload = entry.url))
            _state.update { it.copy(pendingQuestion = question) }
            speak(question, thenListen = true)
        }
    }

    // ---- watchlist: price-drop alerts + daily roundup ----

    private fun rememberWatch(index: Int?, targetPrice: Double?) {
        val s = _state.value
        val p = index?.let { s.results.getOrNull(it) } ?: s.results.getOrNull(s.currentIndex)
        if (p == null) { speak("There's nothing to watch yet."); return }
        viewModelScope.launch {
            val added = store.addWatch(
                WatchItem(title = p.title, query = s.query, store = p.store, url = p.url,
                    firstPrice = p.price, currency = p.currency, targetPrice = targetPrice, lastPrice = p.price)
            )
            speak(
                if (added) "I'll watch ${p.title} and tell you when the price drops" + (targetPrice?.let { " below ${Money.speak(it, p.currency)}" } ?: "") + "."
                else "Your watchlist is full — twenty items at most. Remove one first.",
                thenListen = listeningLoopActive,
            )
        }
    }

    private fun watchByWords(query: String, targetPrice: Double?) {
        viewModelScope.launch {
            val added = store.addWatch(
                WatchItem(title = query, query = query, targetPrice = targetPrice)
            )
            speak(
                if (added) "I'll watch for $query and tell you when the price drops" + (targetPrice?.let { " below ${Money.speak(it)}" } ?: "") + "."
                else "Your watchlist is full — twenty items at most. Remove one first.",
                thenListen = listeningLoopActive,
            )
        }
    }

    /** Fresh-check every watched item; speak every price drop and every
     *  item that came back in stock. A failed check changes nothing. */
    fun checkWatchlist(announce: Boolean) {
        viewModelScope.launch {
            val watches = store.watchlist.firstOrNull().orEmpty()
            val alerts = ArrayList<String>()
            for (watch in watches) {
                val request = SearchRequest(
                    query = watch.query, country = _state.value.place?.country ?: "US",
                    currency = watch.currency, fresh = true,
                )
                when (val result = withTimeoutOrNull(15_000L) { AinShopApi.search(request) }) {
                    is AinShopApi.Result.Ok -> {
                        val cheapest = result.value.products
                            .filter { it.price != null }
                            .minByOrNull { it.price!! }
                        if (cheapest != null) {
                            val low = cheapest.price!!
                            val dropped = (watch.targetPrice != null && low <= watch.targetPrice!!) ||
                                (watch.firstPrice != null && low < watch.firstPrice!!) ||
                                (watch.lastPrice != null && low < watch.lastPrice!!)
                            if (dropped) {
                                alerts.add(
                                    "Price drop — ${watch.title} is now ${Money.speak(low, cheapest.currency)} at ${cheapest.store}" +
                                        (watch.firstPrice?.let { ", down from ${Money.speak(it, watch.currency)}" } ?: "") + "."
                                )
                            }
                            store.updateWatch(watch.copy(lastPrice = low, lastCheckedAt = System.currentTimeMillis()))
                        }
                    }
                    else -> Unit
                }
            }
            alerts.addAll(checkStockWatchesInternal())
            if (alerts.isEmpty()) {
                if (announce) speak("No price drops on your list today.", thenListen = listeningLoopActive)
            } else {
                speak(alerts.joinToString(" "), thenListen = listeningLoopActive)
            }
            store.setLastRoundup(System.currentTimeMillis())
        }
    }

    /** The daily spoken roundup: price drops on the list, read aloud. */
    private fun roundup() {
        speak("Checking your list for price drops.", thenListen = false)
        checkWatchlist(announce = true)
    }

    /** Spoken deals summary across favorite stores: one fresh search per
     *  favorite store (at most five), deals only. */
    private fun dealsSummary() {
        val favs = _state.value.favorites.take(5)
        if (favs.isEmpty()) {
            speak("You have no favorite stores yet. Say a store's name and I'll add it to your favorites.", thenListen = listeningLoopActive)
            return
        }
        viewModelScope.launch {
            val deals = ArrayList<Product>()
            for (fav in favs) {
                val request = SearchRequest(query = "deals", stores = listOf(fav), country = _state.value.place?.country ?: "US", currency = "USD", fresh = true)
                when (val result = withTimeoutOrNull(15_000L) { AinShopApi.search(request) }) {
                    is AinShopApi.Result.Ok -> {
                        deals.addAll(result.value.products.filter { it.wasPrice != null && it.price != null && it.price!! < it.wasPrice!! })
                    }
                    else -> Unit
                }
            }
            if (deals.isEmpty()) {
                speak("No deals at your favorite stores just now.", thenListen = listeningLoopActive)
            } else {
                val spoken = deals.take(5).mapIndexed { i, p ->
                    "${i + 1}. ${p.title}, ${Money.speak(p.price!!, p.currency)} at ${p.store}, down from ${Money.speak(p.wasPrice!!, p.currency)}."
                }.joinToString(" ")
                speak("Deals at your favorite stores: $spoken", thenListen = listeningLoopActive)
            }
        }
    }

    // ---- stores: go to one, all stores, near me, tracking, returns ----

    private fun goToStore(name: String) {
        viewModelScope.launch {
            store.setActiveStore(name)
            store.rememberStore(OpenStore(key = name.lowercase().replace(Regex("[^a-z0-9]"), ""), name = name, site = name, lastQuery = _state.value.query))
            when (val result = withTimeoutOrNull(15_000L) { AinShopApi.searchStore(name, _state.value.query.ifEmpty { "deals" }) }) {
                is AinShopApi.Result.Ok -> {
                    applySearchResult(
                        _state.value.query.ifEmpty { "deals" },
                        SearchResponse(products = result.value.products, total = result.value.total),
                    )
                }
                is AinShopApi.Result.Err -> speak("I couldn't open $name just now.", thenListen = listeningLoopActive)
                null -> speak("Opening $name is taking too long. Try again.", thenListen = listeningLoopActive)
            }
        }
    }

    private fun goToAllStores() {
        viewModelScope.launch {
            store.setActiveStore(null)
            val q = _state.value.query
            if (q.isBlank()) speak("Searching all stores. What are you looking for?", thenListen = true)
            else search(q)
        }
    }

    private fun storesNearMe() {
        val place = _state.value.place
        if (place == null) {
            speak("I don't have a place saved yet, so I can't find stores near you. Save your ZIP in settings first.", thenListen = listeningLoopActive)
            return
        }
        viewModelScope.launch {
            when (val result = AinShopApi.nearby(place.zip, place.city, place.region, place.country)) {
                is AinShopApi.Result.Ok -> {
                    _state.update { it.copy(nearbyStores = result.value.stores, nearbyPlace = result.value.place, screen = AppScreen.STORES) }
                    val stores = result.value.stores
                    if (stores.isEmpty()) {
                        speak("I couldn't find stores near ${result.value.place ?: "you"} just now.", thenListen = listeningLoopActive)
                    } else {
                        val spoken = stores.take(5).mapIndexed { i, s ->
                            "${i + 1}. ${s.name}" + (s.address?.let { ", $it" } ?: "") + (s.hoursToday?.let { ", open $it today" } ?: "") + "."
                        }.joinToString(" ")
                        speak("Stores near you: $spoken", thenListen = listeningLoopActive)
                    }
                }
                is AinShopApi.Result.Err -> speak("I couldn't look up stores near you just now.", thenListen = listeningLoopActive)
            }
        }
    }

    private fun fastestDelivery(query: String?) {
        val q = query ?: _state.value.query
        if (q.isBlank()) { speak("What shall I find with the fastest delivery?"); return }
        // The server sorts fastest first; the top result is the fastest.
        search(q, fast = "delivery")
    }

    private fun trackOrder(storeName: String?) {
        val s = _state.value
        val name = storeName ?: s.activeStore ?: s.results.getOrNull(s.currentIndex)?.store
        val contact = name?.let { StoreDirectory.byName(it) }
        val url = contact?.trackUrl
        if (url == null) {
            speak("I don't have a tracking page for ${name ?: "that store"}.", thenListen = listeningLoopActive)
            return
        }
        // Nati's rule: never open a store until he says so. Offer, then a clear yes.
        pendingOpenPage = Triple(url, contact.name, System.currentTimeMillis())
        speak(
            "I can open ${contact.name}'s order tracking page." + (if (contact.trackNeedsSignIn) " You'll need to sign in there." else "") + " Do you want me to open it now?",
            thenListen = true,
        )
    }

    private fun returnItem(storeName: String?) {
        val s = _state.value
        val name = storeName ?: s.activeStore ?: s.results.getOrNull(s.currentIndex)?.store
        val contact = name?.let { StoreDirectory.byName(it) }
        val url = contact?.returnsUrl
        if (url == null) {
            speak("I don't have a returns page for ${name ?: "that store"}.", thenListen = listeningLoopActive)
            return
        }
        pendingOpenPage = Triple(url, contact.name, System.currentTimeMillis())
        speak(
            "I can open ${contact.name}'s returns page." + (if (contact.returnsNeedsSignIn) " You'll need to sign in there." else "") + " Do you want me to open it now?",
            thenListen = true,
        )
    }

    // ---- settings, help, language, speed ----

    private fun setLanguage(code: String?) {
        if (code.isNullOrBlank()) {
            speak("Which language? Say English, Hebrew, Spanish — any of the fifty.", thenListen = true)
            return
        }
        viewModelScope.launch {
            store.setLanguage(code)
            val name = Languages.byCode(code).englishName
            speak("Language set to $name.", thenListen = listeningLoopActive)
        }
    }

    fun setLanguageByName(name: String) {
        val found = Languages.ALL.firstOrNull {
            it.englishName.equals(name, ignoreCase = true) || it.name.equals(name, ignoreCase = true)
        }
        if (found == null) {
            speak("I don't know the language $name. Try English, Hebrew, or Spanish.", thenListen = listeningLoopActive)
            return
        }
        setLanguage(found.code)
    }

    /** test 140 round 2 (= web voicechoice.js applyStyle): saves voice + accent (VoiceChoice), speed (ResponseSpeed, one step)
     *  and language, then says ONE line. Silent setters: the style line is the only confirmation. */
    private fun applyVoiceStyle(st: VoiceChoice.Style) {
        voiceChoice.applyVoice(st)
        val cur = _state.value.speed
        val next = when (st.speed) {
            "slower" -> if (cur == ResponseSpeed.FAST) ResponseSpeed.NORMAL else ResponseSpeed.SLOW
            "faster" -> if (cur == ResponseSpeed.SLOW) ResponseSpeed.NORMAL else ResponseSpeed.FAST
            "normal" -> ResponseSpeed.NORMAL
            else -> null
        }
        val level = next?.let { if (it == ResponseSpeed.SLOW) "slower" else if (it == ResponseSpeed.FAST) "faster" else "normal" }
        val lang = st.lang ?: _state.value.language
        viewModelScope.launch {
            if (next != null) store.setSpeed(next)
            if (st.lang != null) { store.setLanguage(st.lang); speech.setLanguage(st.lang) }
            speech.accentChanged()
            speak(voiceChoice.styleLine(st, lang, level, inCall = liveCall?.active == true), thenListen = listeningLoopActive)
        }
    }

    private fun setSpeed(speed: String) {
        val value = when (speed) { "fast" -> ResponseSpeed.FAST; "slow" -> ResponseSpeed.SLOW; else -> ResponseSpeed.NORMAL }
        viewModelScope.launch {
            store.setSpeed(value)
            speak("Okay — ${if (value == ResponseSpeed.FAST) "faster" else if (value == ResponseSpeed.SLOW) "slower" else "normal"} speed.", thenListen = listeningLoopActive)
        }
    }

    fun setRoundupEnabled(enabled: Boolean) {
        viewModelScope.launch { store.setRoundupEnabled(enabled) }
    }

    // ---- apply-five items 4 + 5: searching sound + distinct cues ----
    private val breath = BreathPlayer()
    @Volatile private var waitTimedOut = false
    private var lastSearchQuery = ""
    private val mainHandler = android.os.Handler(android.os.Looper.getMainLooper())
    val waiter = Waiter(object : WaitHost {
        override fun schedule(ms: Long, fn: () -> Unit): Any { val r = Runnable { fn() }; mainHandler.postDelayed(r, ms); return r }
        override fun cancel(handle: Any) { (handle as? Runnable)?.let { mainHandler.removeCallbacks(it) } }
        override fun now() = System.currentTimeMillis()
        override fun playBreath(cycle: Int, peakDb: Int) = breath.play(peakDb)
        override fun fadeOut(ms: Long) = breath.fadeOut(ms)
        override fun stopNow() = breath.stopNow()
        override fun say(text: String, kind: String) {
            if (kind == "hard") {
                waitTimedOut = true
                _state.update { it.copy(searching = false) }
            }
            speak(text, thenListen = kind != "still")
        }
        override fun vibrate() = playCue(Cue.BREATH)
        override fun isSpeaking() = speech.isSpeaking.value
        override fun micRisk() = liveCall?.active == true   // the live call's mic could hear it
        override fun settings() = _state.value.waitSettings
    })
    private fun waitStart(query: String) {
        waitTimedOut = false
        lastSearchQuery = query
        waiter.unblock(); waiter.start("search")
        _state.update { it.copy(searching = true) }
    }
    /** Stops the breath; waits the fade + short silence before she speaks (only if it was playing). */
    private suspend fun waitGap(why: String) {
        val gap = withContext(Dispatchers.Main) { waiter.stop(why) }
        _state.update { it.copy(searching = false) }
        if (gap > 0) delay(gap)
    }
    /** App to the background / a phone call: stop, never start again by itself. */
    fun waitBackground(why: String = "background") { waiter.stop(why); _state.update { it.copy(searching = false) } }
    fun setWaitSettings(w: WaitSettings) { viewModelScope.launch { store.setWaitSettings(w.clean()) } }
    /** Settings screen buttons: same words as by voice, said back. */
    fun waitSetting(kind: String) {
        val phrase = mapOf("breath" to "searching sound on", "off" to "searching sound off", "words" to "words instead", "vibrate" to "vibrate instead",
            "quieter" to "searching sound quieter", "louder" to "searching sound louder", "reset" to "reset sounds")[kind] ?: return
        val r = WaitSound.cmd(phrase, _state.value.waitSettings, false) ?: return
        setWaitSettings(r.settings)
        if (r.settings.mode == "breath") breath.play(WaitSound.LEVELS_DB[r.settings.level])   // hear it
        speak(r.msg, thenListen = false)
    }
    private fun headsetOn(): Boolean = try {
        val am = getApplication<Application>().getSystemService(android.content.Context.AUDIO_SERVICE) as android.media.AudioManager
        am.getDevices(android.media.AudioManager.GET_DEVICES_OUTPUTS).any {
            it.type == android.media.AudioDeviceInfo.TYPE_WIRED_HEADSET || it.type == android.media.AudioDeviceInfo.TYPE_WIRED_HEADPHONES ||
                it.type == android.media.AudioDeviceInfo.TYPE_BLUETOOTH_SCO || it.type == android.media.AudioDeviceInfo.TYPE_USB_HEADSET
        }
    } catch (_: Exception) { false }
    private var lastCueAt = HashMap<Cue, Long>()
    /** One place for every cue (LiveCues table): tone (Listening beeps setting) + buzz. */
    fun playCue(c: Cue, toneToo: Boolean = true) {
        val now = System.currentTimeMillis()
        if (c != Cue.BREATH && now - (lastCueAt[c] ?: 0L) < 700) return   // one event, one cue
        lastCueAt[c] = now
        val a = LiveCues.actionFor(c, _state.value.beepsOn && toneToo, true, liveCall?.active == true)
        when (a.tone) { Tone.HIGH -> speech.beepHigh(); Tone.LOW -> speech.beepLow(); Tone.CONFIRM -> speech.beepConfirm(); null -> Unit }
        if (a.vibrateMs.isNotEmpty()) Haptics.pattern(getApplication(), a.vibrateMs, a.amplitude)
    }

    fun setBeepsOn(enabled: Boolean) {
        viewModelScope.launch { store.setBeepsOn(enabled) }
    }

    private fun help() {
        speak(
            "You can say: find something, like \"find men's shoes\". Say \"next\" for more results, " +
                "\"the second one\" to hear it in detail, \"buy it\" to open it at the store. " +
                "Say \"add it to my list\", \"remember I'm looking for\" to watch a price, " +
                "\"scan barcode\", \"what is this\", \"stores near me\", \"tell me about Walmart\", " +
                "\"what do buyers say\", \"compare the first one and the second one\", " +
                "\"was this cheaper before\", \"call Walmart\", or \"mini window\" to keep me talking in a small window.",
            thenListen = listeningLoopActive,
        )
    }

    /** Anything the on-phone parser doesn't know: the server's
     *  natural-language interpreter, in any of the 50 languages. */
    private fun interpretFallback(raw: String) {
        viewModelScope.launch {
            when (val result = AinShopApi.interpret(raw, _state.value.language)) {
                is AinShopApi.Result.Ok -> {
                    val r = result.value
                    when (r.command) {
                        "search" -> if (!r.query.isNullOrBlank()) searchWithPlace(r.query) else speak("What shall I search for?", thenListen = true)
                        "more" -> searchMore()
                        "help" -> help()
                        "home" -> goBack()
                        "lists" -> goToLists()
                        "settings" -> _state.update { it.copy(screen = AppScreen.SETTINGS) }
                        else -> {
                            if (!r.answer.isNullOrBlank()) speak(r.answer, thenListen = listeningLoopActive)
                            else speak("I didn't catch that. Try saying it another way, or ask me what I can do.", thenListen = listeningLoopActive)
                        }
                    }
                }
                is AinShopApi.Result.Err -> speak("I didn't catch that. Try saying it another way.", thenListen = listeningLoopActive)
            }
        }
    }

    // ---- feedback + report a mistake: on this phone only ----

    private fun recordFeedback(verdict: String, index: Int?) {
        val s = _state.value
        val p = index?.let { s.results.getOrNull(it) } ?: s.results.getOrNull(s.currentIndex)
        if (p == null) { speak("Thanks — but there's nothing on screen to give feedback on."); return }
        viewModelScope.launch {
            store.recordFeedback(FeedbackEvent(p.title, p.store, p.url, s.query, verdict))
            speak("Thanks — noted on this phone only.", thenListen = listeningLoopActive)
        }
    }

    private fun reportMistake(index: Int?) {
        val s = _state.value
        val p = index?.let { s.results.getOrNull(it) } ?: s.results.getOrNull(s.currentIndex)
        if (p == null) { speak("There's nothing on screen to report."); return }
        viewModelScope.launch {
            store.recordTeaching(
                TeachingRecord(query = s.query, wrongTitle = p.title, wrongStore = p.store, whatWasWrong = "Shopper said this result was wrong.")
            )
            speak("Thanks. I've saved that on this phone so we can fix the rule — nothing is sent anywhere until you say so.", thenListen = listeningLoopActive)
        }
    }

    // ---- barcode + camera ----

    /** A scanned barcode number → what the product is. The lookup order:
     *    1. Taught on this phone ("this barcode is…") — answered at once.
     *    2. The server, which checks in order: Open Food Facts, Open
     *       Beauty Facts, Open Products Facts, Open Pet Food Facts, then
     *       UPCitemdb's free trial (100 lookups a day, no sign-up).
     *    3. A whole-web search for the barcode number itself.
     *  If nothing finds it: say so honestly, read the digits aloud, and
     *  offer to be taught. Never invent a product for a barcode. */
    fun onBarcodeRead(code: String, format: String) {
        val digits = code.filter { it.isDigit() }
        viewModelScope.launch {
            // 1. Taught on this phone.
            store.findBarcodeTeaching(digits)?.let { taught ->
                speak("That's ${taught.name}. You taught me that barcode.", thenListen = false)
                if (taught.name.isNotBlank()) search(taught.name)
                return@launch
            }
            // 1b. Shared pure memory: someone already remembered this barcode.
            val mem = withTimeoutOrNull(5_000L) { SharedMemoryApi.lookupByBarcode(digits) }
            if (mem is SharedMemoryApi.Result.Ok && mem.value != null) {
                val entry = mem.value!!
                speak(
                    "From shared memory — ${entry.name}" +
                        (entry.brand.ifBlank { null }?.let { ", by $it" } ?: "") + ". " +
                        (entry.allergens.takeIf { it.isNotEmpty() }?.let { "Allergens: ${it.joinToString(", ")}. " } ?: "") +
                        (entry.ingredients.takeIf { it.isNotBlank() }?.let { "Ingredients: $it. " } ?: ""),
                    thenListen = false,
                )
                search(entry.name)
                return@launch
            }
            // 2. The server's ordered lookup.
            when (val result = AinShopApi.barcode(code, format, _state.value.language)) {
                is AinShopApi.Result.Ok -> {
                    val b = result.value
                    if (b.found) {
                        _state.update { it.copy(lastUnknownBarcode = null) }
                        val name = b.product?.name ?: b.product?.title ?: "a product"
                        speak("That's $name" + (b.product?.brand?.let { ", by $it" } ?: "") + ".", thenListen = false)
                        // Remember it (public database facts, incl. allergens
                        // and ingredients for food) for the next person.
                        rememberEntryToMemory(SharedMemoryEntry.Companion.fromBarcode(b), "web")
                        if (b.searchQuery.isNotBlank()) search(b.searchQuery)
                        return@launch
                    }
                    if (b.error != null) {
                        // The check digit failed — a digit was misread.
                        speak(b.note.ifBlank { "Those digits aren't a valid product barcode — a digit was probably misread. Try scanning it again." }, thenListen = listeningLoopActive)
                        return@launch
                    }
                    // 3. Whole-web search for the number itself, last resort.
                    val web = searchBarcodeOnWeb(digits)
                    if (web != null) {
                        speak("I found this on the web for that barcode: $web", thenListen = false)
                        search(digits)
                        return@launch
                    }
                    // Nothing found anywhere: honest answer + digits + teach offer.
                    _state.update { it.copy(lastUnknownBarcode = digits) }
                    speak(
                        "I don't know what this barcode is — it's not in any of the free product databases I can check. " +
                            "The number is ${readableDigits(digits)}. " +
                            "If you know what it is, say: this barcode is, and then the name, and I'll remember it on this phone.",
                        thenListen = listeningLoopActive,
                    )
                }
                is AinShopApi.Result.Err -> speak("I couldn't look up that barcode just now.", thenListen = listeningLoopActive)
            }
        }
    }

    /** Last resort for an unknown barcode: search the whole web for the
     *  number itself. Returns a spoken line, or null when the web says
     *  nothing useful. */
    private suspend fun searchBarcodeOnWeb(digits: String): String? {
        val request = SearchRequest(query = digits, country = "US", currency = "USD")
        return when (val result = withTimeoutOrNull(15_000L) { AinShopApi.search(request) }) {
            is AinShopApi.Result.Ok -> {
                result.value.products
                    .firstOrNull { it.title.isNotBlank() && !it.title.equals(digits, ignoreCase = true) }
                    ?.let { "${it.title} at ${it.store}" }
            }
            else -> null
        }
    }

    /** "This barcode is oat milk" — remember it on this phone, then ask
     *  whether to share it. User-taught facts are shared only after a
     *  voice yes. */
    private fun teachBarcode(name: String) {
        val code = _state.value.lastUnknownBarcode
        if (code.isNullOrBlank()) {
            speak("There's no unknown barcode to teach right now. Scan one first, and if I don't know it, tell me what it is.", thenListen = listeningLoopActive)
            return
        }
        viewModelScope.launch {
            store.teachBarcode(code, name)
            _state.update { it.copy(lastUnknownBarcode = null) }
            val entry = SharedMemoryEntry(
                key = "barcode:${code.filter { it.isDigit() }}", name = name,
                barcode = code.filter { it.isDigit() }, origin = "user",
            )
            val question = "Shall I share that $code is $name with other shoppers, so they find it instantly?"
            conversation.askConfirm(ConfirmRequest(ConfirmKind.SHARE, question, payload = gson.toJson(entry)))
            _state.update { it.copy(pendingQuestion = question) }
            speak("Got it — $code is $name. I'll remember that on this phone. $question", thenListen = true)
        }
    }

    /** Digits spaced out so text-to-speech reads them one by one. */
    private fun readableDigits(code: String): String =
        code.map { it.toString() }.joinToString(" ")

    /** "Take it" — ask the camera screen to take the photo now. */
    fun requestPhotoCapture() {
        _state.update { it.copy(photoRequest = it.photoRequest + 1) }
    }

    /** Open the camera "what is this?" screen. mode is "barcode" when the
     *  photo is a barcode fallback (the vision prompt reads digits then). */
    fun openIdentify(mode: String? = null) {
        _state.update { it.copy(screen = AppScreen.IDENTIFY, identifyMode = mode) }
    }

    /** Remove one item from the shopping list (from the Lists screen). */
    fun removeFromList(item: ListItem) {
        viewModelScope.launch {
            store.removeFromList(item.url.ifEmpty { item.title })
            speak("Removed ${item.title} from your list.", thenListen = listeningLoopActive)
        }
    }

    /** Stop watching one item for it coming back in stock. */
    fun removeStockWatch(item: StockWatch) {
        viewModelScope.launch {
            store.removeStockWatch(item.url.ifEmpty { item.title })
            speak("Stopped watching ${item.title}.", thenListen = listeningLoopActive)
        }
    }

    /** Stop watching one item's price. */
    fun removeWatch(item: WatchItem) {
        viewModelScope.launch {
            store.removeWatch(item.url.ifEmpty { item.title })
            speak("Stopped watching ${item.title}.", thenListen = listeningLoopActive)
        }
    }

    // ---- favorite stores: checked first in every search ----

    fun addFavorite(storeName: String) {
        viewModelScope.launch {
            val added = store.addFavorite(storeName)
            speak(
                if (added) "$storeName is now one of your favorite stores. I'll check it first."
                else "You already have ten favorite stores — remove one first.",
                thenListen = listeningLoopActive,
            )
        }
    }

    fun removeFavorite(storeName: String) {
        viewModelScope.launch {
            store.removeFavorite(storeName)
            speak("$storeName is no longer one of your favorites.", thenListen = listeningLoopActive)
        }
    }

    private fun listFavorites() {
        val favs = _state.value.favorites
        speak(
            if (favs.isEmpty()) "You have no favorite stores yet. Say a store's name and I'll add it."
            else "Your favorite stores: ${favs.joinToString(", ")}.",
            thenListen = listeningLoopActive,
        )
    }

    /** A photo → what it is. The photo is not stored anywhere. */
    fun identifyPhoto(imageDataUrl: String, mode: String? = null) {
        if (mode == "receipt") {
            // Dec 23 parity, "read my receipt": the same photo prompt reads receipts; the answer is read with a sum check.
            viewModelScope.launch {
                when (val result = AinShopApi.identify(imageDataUrl, _state.value.language, null)) {
                    is AinShopApi.Result.Ok -> { val r = result.value; extras.receiptResult(r.receipt, barcode = r.barcodeOk && r.receipt == null) }
                    is AinShopApi.Result.Err -> extras.receiptResult(null, error = true)
                }
                _state.update { it.copy(screen = AppScreen.HOME, identifyMode = null) }
            }
            return
        }
        viewModelScope.launch {
            when (val result = AinShopApi.identify(imageDataUrl, _state.value.language, mode)) {
                is AinShopApi.Result.Ok -> {
                    val r = result.value
                    if (!r.identified) {
                        speak("I couldn't tell what that is from the photo. Try again with more light, or closer.", thenListen = listeningLoopActive)
                        return@launch
                    }
                    val parts = ArrayList<String>()
                    if (r.description.isNotBlank()) parts.add(r.description)
                    if (r.brand.isNotBlank()) parts.add("Brand: ${r.brand}.")
                    if (r.product.isNotBlank()) parts.add(r.product)
                    if (r.modelOrSize.isNotBlank()) parts.add(r.modelOrSize)
                    if (r.color.isNotBlank()) parts.add("Colour: ${r.color}.")
                    if (r.tip.isNotBlank()) parts.add(r.tip)
                    // An impression, not a certainty: the vision model
                    // describes only what is visible and never guesses a
                    // brand, size or price. Low confidence is said as such.
                    val spoken = when (r.confidence) {
                        "high" -> parts.joinToString(" ")
                        "medium" -> "From the picture, it looks like " + parts.joinToString(" ").replaceFirstChar { it.lowercaseChar() }
                        else -> "From the picture, it looks like " + parts.joinToString(" ").replaceFirstChar { it.lowercaseChar() } + " I'm not sure, though — try a clearer photo if you want me to look again."
                    }
                    speak(spoken, thenListen = false)
                    // Remember what the photo showed (facts only — the
                    // photo itself is never sent or stored) for the next
                    // person who asks about this item.
                    rememberEntryToMemory(SharedMemoryEntry.Companion.fromPhoto(r), "photo")
                    if (r.barcode.isNotBlank()) onBarcodeRead(r.barcode, "EAN_13")
                    else if (r.searchQuery.isNotBlank()) search(r.searchQuery)
                }
                is AinShopApi.Result.Err -> speak("I couldn't read that photo just now.", thenListen = listeningLoopActive)
            }
        }
    }

    // ---- picture-in-picture: keep talking in a small window ----

    fun enterMiniWindow() {
        _events.tryEmit(UiEvent.EnterPip)
        speak("Small window. I'll keep talking while you use other apps.", thenListen = false)
    }

    fun exitMiniWindow() {
        _events.tryEmit(UiEvent.ExitPip)
    }

    /** Called by MainActivity when the PiP state changes. Voice keeps
     *  going in the small window — shopping continues by voice there. */
    fun onPipChanged(inPip: Boolean) {
        _state.update { it.copy(inPip = inPip) }
        if (inPip && listeningLoopActive && !_state.value.isListening && !_state.value.isSpeaking) {
            listenOnce()
        }
    }

    // ---- phone calls: pause the voice, resume where it left off ----

    private fun pauseForCall() {
        liveBeforeCall = liveCall?.active == true
        liveCall?.takeIf { it.active }?.stop("phone-call")
        wasHandsFreeBeforeCall = listeningLoopActive
        speech.stopSpeaking()
        speech.stopListening()
        saveSessionSnapshot()
        // The call takes over. Nothing is spoken — the shopper is on the phone.
    }

    private fun resumeAfterCall() {
        if (liveBeforeCall) {
            // the live call ended for the phone call; it costs per minute, so it waits for a tap
            liveBeforeCall = false; wasHandsFreeBeforeCall = false
            speak("Welcome back. Tap Talk to go on.")
            return
        }
        if (!wasHandsFreeBeforeCall) return
        wasHandsFreeBeforeCall = false
        val q = _state.value.query
        if (q.isNotBlank()) {
            speak("Welcome back — you were looking at $q.", thenListen = true)
        } else {
            speak("Welcome back. What are you looking for?", thenListen = true)
        }
    }

    private fun saveSessionSnapshot() {
        val snap = conversation.toSnapshot() ?: return
        viewModelScope.launch { store.saveLastSession(gson.toJson(snap)) }
    }

    // ---- location: asked once, only ZIP/town saved ----

    fun onLocationPermissionResult(granted: Boolean) {
        if (granted) fetchPhoneLocation()
        else speak("That's fine — you can type your ZIP in settings instead.", thenListen = listeningLoopActive)
    }

    @SuppressLint("MissingPermission")
    fun fetchPhoneLocation() {
        val context = getApplication<Application>()
        val fine = androidx.core.content.ContextCompat.checkSelfPermission(
            context, android.Manifest.permission.ACCESS_FINE_LOCATION
        ) == android.content.pm.PackageManager.PERMISSION_GRANTED
        val coarse = androidx.core.content.ContextCompat.checkSelfPermission(
            context, android.Manifest.permission.ACCESS_COARSE_LOCATION
        ) == android.content.pm.PackageManager.PERMISSION_GRANTED
        if (!fine && !coarse) {
            _events.tryEmit(UiEvent.RequestLocationPermission)
            return
        }
        viewModelScope.launch(Dispatchers.IO) {
            try {
                val manager = context.getSystemService(android.content.Context.LOCATION_SERVICE) as android.location.LocationManager
                val providers = listOf(
                    android.location.LocationManager.GPS_PROVIDER,
                    android.location.LocationManager.NETWORK_PROVIDER,
                )
                val location = providers.firstNotNullOfOrNull { provider ->
                    runCatching { manager.getLastKnownLocation(provider) }.getOrNull()
                }
                if (location == null) {
                    withContext(Dispatchers.Main) {
                        speak("I couldn't work out where you are. Type your ZIP in settings instead.", thenListen = listeningLoopActive)
                    }
                    return@launch
                }
                val geocoder = android.location.Geocoder(context, java.util.Locale.getDefault())
                val addresses = runCatching { geocoder.getFromLocation(location.latitude, location.longitude, 1) }.getOrNull()
                val address = addresses?.firstOrNull()
                val place = SavedPlace(
                    zip = address?.postalCode ?: "",
                    city = address?.locality ?: address?.subAdminArea ?: "",
                    region = address?.adminArea ?: "",
                    country = address?.countryCode ?: "US",
                    how = "phone",
                )
                store.savePlace(place)
                withContext(Dispatchers.Main) {
                    val label = listOf(place.city, place.zip).filter { it.isNotBlank() }.joinToString(" ")
                    speak(
                        if (label.isNotBlank()) "Your place is saved as $label. I only keep the ZIP and town — nothing exact."
                        else "Your place is saved. I only keep the ZIP and town — nothing exact.",
                        thenListen = listeningLoopActive,
                    )
                }
            } catch (e: Exception) {
                withContext(Dispatchers.Main) {
                    speak("I couldn't work out where you are. Type your ZIP in settings instead.", thenListen = listeningLoopActive)
                }
            }
        }
    }

    fun savePlace(zip: String, city: String, country: String = "US") {
        viewModelScope.launch {
            store.savePlace(SavedPlace(zip = zip.trim(), city = city.trim(), country = country, how = "typed"))
            speak("Your place is saved as ${listOf(city.trim(), zip.trim()).filter { it.isNotBlank() }.joinToString(" ")}.", thenListen = listeningLoopActive)
        }
    }

    fun forgetPlace() = askConfirmDelete("forget-location", "Shall I forget your saved place?")

    fun clearAllData() = askConfirmDelete("delete-all", "This deletes everything on this phone — your list, watched items and history. Are you sure?")

    // ---- owner usage page: counts only, behind the owner PIN ----

    private fun openOwner() {
        _state.update { it.copy(screen = AppScreen.OWNER) }
        if (_state.value.ownerUnlocked) {
            refreshOwnerUsage()
        } else {
            speak("Owner page. Enter your PIN — the same one as the website's owner page.", thenListen = listeningLoopActive)
        }
    }

    /** Unlock the owner page with the PIN. The PIN is never stored — only
     *  the session cookie the server returns is kept. */
    fun ownerLogin(pin: String) {
        if (!Regex("^\\d{6,12}$").matches(pin)) {
            _state.update { it.copy(ownerError = "A PIN is 6 to 12 digits.") }
            speak("A PIN is 6 to 12 digits.", thenListen = listeningLoopActive)
            return
        }
        _state.update { it.copy(ownerLoading = true, ownerError = null) }
        viewModelScope.launch {
            when (val result = ownerApi.login(pin)) {
                is OwnerApi.LoginResult.Ok -> {
                    _state.update { it.copy(ownerLoading = false, ownerUnlocked = true, ownerTriesLeft = null) }
                    refreshOwnerUsage()
                    speak("You're in. Loading the numbers.", thenListen = false)
                }
                is OwnerApi.LoginResult.WrongPin -> {
                    _state.update { it.copy(ownerLoading = false, ownerTriesLeft = result.triesLeft) }
                    speak(
                        "Wrong PIN." + (result.triesLeft?.let { " $it tries left." } ?: "") +
                            " If you never set one, set it on the website's owner page first.",
                        thenListen = listeningLoopActive,
                    )
                }
                is OwnerApi.LoginResult.Locked -> {
                    _state.update { it.copy(ownerLoading = false, ownerError = result.message) }
                    speak(result.message, thenListen = listeningLoopActive)
                }
                is OwnerApi.LoginResult.Err -> {
                    _state.update { it.copy(ownerLoading = false, ownerError = "Couldn't reach the server just now.") }
                    speak("I couldn't reach the server just now.", thenListen = listeningLoopActive)
                }
            }
        }
    }

    fun refreshOwnerUsage() {
        _state.update { it.copy(ownerLoading = true, ownerError = null) }
        viewModelScope.launch {
            when (val result = ownerApi.usage()) {
                is OwnerApi.UsageResult.Ok -> {
                    _state.update { it.copy(ownerLoading = false, ownerUsage = result.value, ownerUnlocked = true) }
                }
                is OwnerApi.UsageResult.LoginRequired -> {
                    _state.update { it.copy(ownerLoading = false, ownerUnlocked = false, ownerUsage = null) }
                    speak("Your owner session expired. Enter the PIN again.", thenListen = listeningLoopActive)
                }
                is OwnerApi.UsageResult.Err -> {
                    _state.update { it.copy(ownerLoading = false, ownerError = "Couldn't reach the server just now.") }
                    speak("I couldn't reach the server just now.", thenListen = listeningLoopActive)
                }
            }
        }
    }

    fun ownerLogout() {
        viewModelScope.launch {
            ownerApi.logout()
            _state.update { it.copy(ownerUnlocked = false, ownerUsage = null, screen = AppScreen.SETTINGS) }
            speak("Signed out of the owner page.", thenListen = listeningLoopActive)
        }
    }

    /** Speak the numbers aloud — counts only, never who. Anything the
     *  server doesn't count yet is said as "not counted yet", never
     *  invented. */
    fun speakOwnerNumbers() {
        val usage = _state.value.ownerUsage
        if (!_state.value.ownerUnlocked || usage == null) {
            speak("Open the owner page and enter your PIN first.", thenListen = listeningLoopActive)
            return
        }
        val v = usage.visitors
        val today = usage.days.firstOrNull()
        val out = StringBuilder()
        if (v != null) {
            out.append("Today: ${v.today} visitors — ${v.todayNew} new, ${v.todayReturning} returning. ")
            out.append("Last 7 days: ${v.week} different visitors. All time: ${v.allTime}. ")
            if (v.byPlatform.isNotEmpty()) {
                val parts = v.byPlatform.entries.map { (platform, count) ->
                    val label = when (platform.lowercase()) {
                        "iphone" -> "iPhone"; "android" -> "Android"
                        "computer" -> "web"; else -> platform
                    }
                    "$count on $label"
                }
                out.append("By device, last 14 days: ${parts.joinToString(", ")}. ")
            }
        }
        if (today != null) {
            out.append("Searches today: ${today.searches}. ")
        }
        val weekSearches = usage.days.sumOf { it.searches }
        if (usage.days.isNotEmpty()) out.append("Searches in the last ${usage.days.size} days: $weekSearches. ")
        // What the server doesn't count yet — said plainly, never invented.
        val missing = ArrayList<String>()
        if (usage.days.all { it.barcodeScans == null }) missing.add("barcode scans per day")
        if (usage.days.all { it.mostSearched.isEmpty() }) missing.add("most-searched items")
        if (usage.days.all { it.mostTappedBuy.isEmpty() }) missing.add("most-tapped buy buttons")
        if (v == null || v.byLang.isEmpty()) missing.add("language breakdown")
        if (missing.isNotEmpty()) {
            out.append("The server doesn't count ${missing.joinToString(", ")} yet, so I have no numbers for those. ")
        } else {
            usage.days.firstOrNull { it.barcodeScans != null }?.let {
                out.append("Barcode scans today: ${it.barcodeScans}. ")
            }
        }
        out.append("That's counts only — never who. ")
        speak(out.toString().trim(), thenListen = listeningLoopActive)
    }

    override fun onCleared() {
        super.onCleared()
        wake.stop()
        liveCall?.takeIf { it.active }?.stop("hidden")
        waiter.stop("done"); breath.release()
        speech.shutdown()
        callHandler.stop()
        searchScope.cancel()
    }
}
