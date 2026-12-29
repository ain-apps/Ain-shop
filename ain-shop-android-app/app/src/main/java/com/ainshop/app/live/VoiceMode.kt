package com.ainshop.app.live

import com.google.gson.Gson
import java.util.Calendar
import kotlin.math.ceil
import kotlin.math.floor
import kotlin.math.max
import kotlin.math.min

// AIN Shop — two voice options, the same rules as the iPhone (port of the web
// voicemode.js, test 128–130). Parity: app/src/test/resources/parity/voicemode.json
// is generated from the REAL voicemode.js by ain-shop-shared/tools/make-live-config.mjs
// and VoiceModeParityTest requires the same answers here.
//
// BETTER (default in this test build, like the iPhone test): the live
//   OpenAI voice (marin), opened by the AIN Shop server. Per phone: 30
//   minutes a day (local day). At 25 minutes she says how much is left; at 30
//   the live call ends with a plain spoken note and this phone uses the
//   CHEAPER voice until tomorrow. A refused live call (429) also falls back.
// CHEAPER: the phone's own hearing + the phone's own voice, turn by turn.
//
// Saved on this phone only, under the same names as the web
// ('bain:voicemode', 'bain:bettermin' = {day, ms, warned, over}).

/** Tiny synchronous key/value store (SharedPreferences on the phone, a map in tests). */
interface KeyValue {
    fun get(key: String): String?
    fun put(key: String, value: String)
}

class MapKeyValue(val map: MutableMap<String, String> = HashMap()) : KeyValue {
    override fun get(key: String): String? = map[key]
    override fun put(key: String, value: String) { map[key] = value }
}

class VoiceMode(private val kv: KeyValue, private val clock: () -> Long = { System.currentTimeMillis() }) {

    data class Use(var day: String = "", var ms: Double = 0.0, var warned: Boolean = false, var over: Boolean = false, var refusedAt: Long = 0L)

    /** What a command / choice did, and what the phone must do next. */
    data class Said(
        val kind: String,          // better | cheaper | which | version
        val line: String,
        /** Choosing Cheaper during a live call: end the call ~7 s after the line. */
        val endLiveCall: Boolean = false,
        /** Choosing Better while the cheaper voice is listening: stop listening ~7 s after the line. */
        val stopTurn: Boolean = false,
    )

    data class Tick(val kind: String, val line: String)   // warned | over

    private val gson = Gson()
    private var lastTick = 0L

    fun today(ms: Long = clock()): String {
        val c = Calendar.getInstance()
        c.timeInMillis = ms
        return String.format(java.util.Locale.US, "%04d-%02d-%02d", c.get(Calendar.YEAR), c.get(Calendar.MONTH) + 1, c.get(Calendar.DAY_OF_MONTH))
    }

    /** Dec 24 ONE mode: always the live voice; the phone's own voice is only the silent safety net (effective()). */
    fun chosen(): String { if (ONE_MODE) return "better"; val v = kv.get(KEY); return if (v == "better" || v == "cheaper") v else DEFAULT_MODE }

    fun use(): Use {
        val o = runCatching { gson.fromJson(kv.get(USE_KEY) ?: "null", Use::class.java) }.getOrNull()
        val d = today()
        val u = if (o == null || o.day != d) Use(d, 0.0, false, false) else o
        u.ms = max(0.0, u.ms)
        return u
    }

    private fun saveUse(u: Use) {
        // Whole milliseconds, like the web (JSON numbers without a ".0").
        val ms = if (u.ms == floor(u.ms)) u.ms.toLong().toString() else u.ms.toString()
        kv.put(USE_KEY, "{\"day\":\"${u.day}\",\"ms\":$ms,\"warned\":${u.warned},\"over\":${u.over}" + (if (u.refusedAt > 0) ",\"refusedAt\":${u.refusedAt}" else "") + "}")
    }

    fun minutesUsed(): Double = use().ms / 60000.0
    fun minutesLeft(): Int = max(0.0, floor(LIMIT_MIN - minutesUsed())).toInt()
    fun overToday(): Boolean { val u = use(); return u.over || u.ms >= LIMIT_MIN * 60000.0 }

    /** What a tap starts right now: the chosen voice, except Better after today's minutes are used up. */
    fun effective(): String = if (chosen() == "better" && !overToday() && !refusedNow()) "better" else "cheaper"
    /** Test 138 (Rule 6, = web refusedNow / liveStarted): a SERVER refusal holds the phone's voice only for REFUSE_HOLD_MS, never the whole day. */
    fun refusedNow(): Boolean { val u = use(); return u.refusedAt > 0 && clock() - u.refusedAt < REFUSE_HOLD_MS }
    fun liveStarted(): Boolean { val u = use(); if (u.refusedAt > 0) { u.refusedAt = 0; saveUse(u) }; return true }

    fun set(mode: String): String? {
        if (mode != "better" && mode != "cheaper") return null
        val m = if (ONE_MODE) "better" else mode   // one mode: nothing to switch
        kv.put(KEY, m)
        return m
    }

    // ---------------- the spoken lines (English + Hebrew, same words as the web) ----------------
    private fun he(lang: String?) = (lang ?: "en").lowercase().startsWith("he")

    fun betterLine(lang: String?) = if (he(lang)) "בסדר, הקול המשופר פועל: קול חי ואנושי שמבין אותך היטב. הוא עולה יותר, ולכן יש לו $LIMIT_MIN דקות ביום."
        else "Okay, the better voice is on: a live, human-sounding voice that understands you well. It costs more, so it has $LIMIT_MIN minutes a day."
    fun cheaperLine(lang: String?) = if (he(lang)) "בסדר, הקול החסכוני פועל: הקול של הטלפון, תור אחרי תור."
        else "Okay, the cheaper voice is on: the phone's own voice, one turn at a time."
    private fun nextTap(lang: String?) = if (he(lang)) " הוא יתחיל בפעם הבאה שתלחצו על דברו." else " It starts the next time you tap Talk."
    private fun endCall(lang: String?) = if (he(lang)) " אני מסיימת את השיחה החיה עכשיו. לחצו על דברו כדי להמשיך בקול החסכוני."
        else " I'll end this live call now. Tap Talk to go on with the cheaper voice."
    private fun stopTurnLine(lang: String?) = if (he(lang)) " אני מפסיקה להקשיב עכשיו. לחצו פעם אחת על דברו כדי להתחיל בקול המשופר."
        else " I'll stop listening now. Tap Talk once to start the better voice."
    private fun already(mode: String, lang: String?) = if (he(lang)) { if (mode == "better") "את כבר בקול המשופר." else "את כבר בקול החסכוני." }
        else { if (mode == "better") "You're already on the better voice." else "You're already on the cheaper voice." }
    private fun whichBetter(left: Int, lang: String?) = if (he(lang)) "עכשיו זה הקול המשופר, הקול החי. נשארו בערך $left דקות שלו היום. כדי לשנות, פשוט בקשו ממני להחליף."
        else "You're using the better voice, the live human-sounding one. You have about $left minute${if (left == 1) "" else "s"} of it left today. To change it, just ask me to switch."
    private fun whichCheaper(lang: String?) = if (he(lang)) "עכשיו זה הקול החסכוני: הקול של הטלפון. כדי לשנות, פשוט בקשו ממני להחליף."
        else "You're using the cheaper voice: the phone's own voice. To change it, just ask me to switch."
    // Dec 24 ONE mode: the same words as web voicemode.js (live talking / the phone's own voice).
    private fun whichOver(lang: String?) = if (he(lang)) "$LIMIT_MIN הדקות של הקול החי נגמרו להיום, אז עד מחר אני עונה בקול של הטלפון. הקול החי יחזור מחר."
        else "Today's $LIMIT_MIN minutes of live talking are used up, so until tomorrow I'm answering in the phone's own voice. The live voice comes back tomorrow."
    private fun betterUsedUp(lang: String?) = if (he(lang)) "$LIMIT_MIN הדקות של הקול החי נגמרו להיום, אז עד מחר אני עונה בקול של הטלפון."
        else "Today's $LIMIT_MIN minutes of live talking are used up, so until tomorrow I'm answering in the phone's own voice."
    fun warnLine(left: Int, lang: String? = "en") = if (he(lang)) "לידיעתך: נשארו בערך $left דקות של הקול החי היום. אחר כך אענה בקול של הטלפון עד מחר."
        else "Just so you know: about $left minutes of live talking are left today. After that I'll answer in the phone's own voice until tomorrow."
    fun fellBackLine(lang: String? = "en") = if (he(lang)) "אלה $LIMIT_MIN הדקות של הקול החי להיום. עד מחר אענה בקול של הטלפון. לחצו על דברו כדי להמשיך."
        else "That's today's $LIMIT_MIN minutes of live talking. Until tomorrow I'll answer in the phone's own voice. Tap Talk to keep going."
    // test 138 (Rule 1 truthful, = web serverLimit): the server said no — the minutes are not used up
    fun serverLimitLine(lang: String? = "en") = if (he(lang)) "הקול החי לא זמין כרגע — השרת סירב, הדקות שלכם לא נגמרו. בדקות הקרובות אענה בקול של הטלפון, ואז אנסה שוב את הקול החי. לחצו על דברו כדי להמשיך."
        else "The live voice can't start right now — the server said no, your minutes are not used up. For the next few minutes I'll answer in the phone's own voice, then I'll try the live voice again. Tap Talk to keep going."
    fun oneLine(lang: String?) = if (he(lang)) "יש עכשיו קול אחד בלבד, הקול החי, והוא נשאר. כדי לשנות איך אני נשמעת, בקשו קול של גבר או של אישה."
        else "There's just one voice now, the live one, and it stays on. To change how I sound, ask me for a man or a woman."
    private fun whichOne(left: Int, lang: String?) = if (he(lang)) "זה הקול החי. נשארו בערך $left דקות שלו היום."
        else "You're on the live voice. You have about $left minute${if (left == 1) "" else "s"} of it left today."
    /** Which live voice (a man's or a woman's), set by the app; "" when none. Same words as web voiceName(). */
    var voiceName: (lang: String?) -> String = { "" }
    fun versionLine(lang: String?) = if (he(lang)) "זו גרסת $BUILD של AIN Shop." else "This is AIN Shop $BUILD."

    /** test 138 (Rule 1, = web whichRefused): the short server-refusal hold, said truthfully. */
    fun whichRefused(lang: String?) = if (he(lang)) "הקול החי לא הצליח להתחיל לפני רגע — השרת סירב, הדקות שלכם לא נגמרו. בדקות הקרובות אני עונה בקול של הטלפון, ואז אנסה שוב את הקול החי."
        else "The live voice couldn't start a moment ago — the server said no, your minutes are not used up. For the next few minutes I'm answering in the phone's own voice, then I'll try the live voice again."
    fun whichLine(lang: String?): String {
        if (chosen() == "better" && overToday()) return whichOver(lang)
        if (chosen() == "better" && refusedNow()) return whichRefused(lang)   // test 138
        if (ONE_MODE) return whichOne(minutesLeft(), lang) + voiceName(lang)
        return if (effective() == "better") whichBetter(minutesLeft(), lang) else whichCheaper(lang)
    }

    /** The Settings line under the two buttons (whichLine without "To change it…"). */
    fun settingsLine(lang: String?): String =
        if (ONE_MODE) { if (overToday()) whichOver(lang) else if (refusedNow()) whichRefused(lang) else whichOne(minutesLeft(), lang) } else whichLine(lang).replace(Regex(" To change it.*$| כדי לשנות.*$"), "")

    /** The one place a choice is made (voice + Settings). */
    fun choose(mode: String, lang: String?, liveOn: Boolean, turnOn: Boolean): Said {
        val before = effective()
        if (ONE_MODE) { set("better"); return Said("one", if (overToday()) betterUsedUp(lang) else if (refusedNow()) whichRefused(lang) else oneLine(lang)) }   // test 138
        if (mode == "better" && overToday()) { set("better"); return Said("better", betterUsedUp(lang)) }
        if (chosen() == mode && before == mode) return Said(mode, already(mode, lang))
        set(mode)
        var line = if (mode == "cheaper") cheaperLine(lang) else betterLine(lang)
        var end = false
        var stop = false
        if (mode == "cheaper" && liveOn) { line += endCall(lang); end = true }
        else if (mode == "better" && turnOn) { line += stopTurnLine(lang); stop = true }
        else line += nextTap(lang)
        return Said(mode, line, end, stop)
    }

    // ---------------- the voice / typed command (whole sentence only) ----------------
    fun norm(text: String?): String =
        (text ?: "").lowercase().replace(Regex("[’‘]"), "'").replace(Regex("[^a-z0-9'\\u0590-\\u05ff ]"), " ")
            .replace("'", "").replace(Regex("\\s+"), " ").trim()

    /** Returns what was said, or null when the words are not a voice command. */
    fun command(raw: String?, appLang: String = "en", liveOn: Boolean = false, turnOn: Boolean = false): Said? {
        val t = norm(raw)
        if (t.isEmpty() || t.length > 80) return null
        val lang = if (Regex("[\\u0590-\\u05ff]").containsMatchIn(t)) "he" else appLang
        if (RE_VERSION.any { it.containsMatchIn(t) } || Regex("^(איזו|מה ה)גרסה").containsMatchIn(t)) return Said("version", versionLine(lang))
        if (RE_WHICH.any { it.containsMatchIn(t) } || Regex("^(באיזה|איזה) קול (אני|זה|את)").containsMatchIn(t)) return Said("which", whichLine(lang))
        if (RE_OTHER.any { it.containsMatchIn(t) } || Regex("^(תעבור |תעברי |עבור |עברי )?(ל|ב)?קול (השני|האחר)$").containsMatchIn(t)) {
            val to = if (effective() == "better") "cheaper" else "better"
            return choose(to, lang, liveOn, turnOn)
        }
        if (RE_BETTER.containsMatchIn(t) || Regex("^(תעבור |תעברי |עבור |עברי |תשתמש |תשתמשי )?(ל|ב)?קול (המשופר|משופר|הטוב יותר|טוב יותר|האנושי|אנושי)$").containsMatchIn(t)) return choose("better", lang, liveOn, turnOn)
        if (RE_CHEAPER.containsMatchIn(t) || Regex("^(תעבור |תעברי |עבור |עברי |תשתמש |תשתמשי )?(ל|ב)?קול (החסכוני|חסכוני|הזול|זול|המוקלט|מוקלט)$").containsMatchIn(t)) return choose("cheaper", lang, liveOn, turnOn)
        return null
    }

    // ---------------- the live-minutes guard ----------------
    /** Call every ~5 s. `live` = a Better call is on and connected. */
    fun tick(now: Long = clock(), live: Boolean, lang: String? = "en"): Tick? {
        val dt = if (lastTick != 0L) min((now - lastTick).toDouble(), 2.0 * TICK_MS) else 0.0
        lastTick = now
        if (!live || dt <= 0) return null
        val u = use()
        u.ms += dt
        val used = u.ms / 60000.0
        var out: Tick? = null
        if (!u.over && used >= LIMIT_MIN) {
            u.over = true
            saveUse(u)
            out = Tick("over", fellBackLine(lang))
        } else {
            if (!u.warned && used >= WARN_MIN) {
                u.warned = true
                out = Tick("warned", warnLine(max(1, ceil(LIMIT_MIN - used).toInt()), lang))
            }
            saveUse(u)
        }
        return out
    }

    fun resetTick() { lastTick = 0L }

    /** The server refused a live call (429 / no credit): Cheaper for today, and the plain line to say. Null when not on Better. */
    fun onLimit(lang: String? = "en"): String? {
        if (effective() != "better") return null
        val u = use()
        u.refusedAt = clock()   // test 138: a short hold, never the whole day
        saveUse(u)
        return serverLimitLine(lang)
    }

    companion object {
        const val BUILD = "test 142"
        const val REFUSE_HOLD_MS = 10 * 60_000L
        const val KEY = "bain:voicemode"
        const val USE_KEY = "bain:bettermin"
        const val DEFAULT_MODE = "better"
        /** Dec 24, 2026 (Nati): ONE conversation mode only — the live voice greets and listens at once, can be
         *  interrupted any time; no Better / Cheaper choice. The phone voice stays only as the silent safety net
         *  (live call can't start, today's 30 minutes used up, offline). About 2.5 cents a live minute; cap unchanged. */
        const val ONE_MODE = true
        const val CENTS_PER_MIN = 2.5
        const val LIMIT_MIN = 30
        const val WARN_MIN = 25
        const val TICK_MS = 5000L

        private const val LEAD = "(?:please |ok |okay |hey |can you |could you |can i |could i |i want to |id like to |i would like to |lets |let s )*"
        private const val VERB = "(?:use|switch to|switch back to|change to|go to|go back to|turn on|put on|give me|try|i want|i d like|id like|i would like|i prefer|back to)"
        private const val BETTER_W = "(?:better|best|human|nicer|premium|live|natural|real|expensive|more expensive|good)"
        private const val CHEAPER_W = "(?:cheaper|cheap|cheapest|recorded|phone|basic|free|economy|simple|saving|less expensive)"
        private const val TAIL = "(?: one)?(?: voice| option| mode)(?: option| mode)?(?: please| now| instead)*"
        private val RE_BETTER = Regex("^$LEAD(?:$VERB )?(?:the |a )?$BETTER_W(?: sounding)?$TAIL$")
        private val RE_CHEAPER = Regex("^$LEAD(?:$VERB )?(?:the |a )?$CHEAPER_W$TAIL$")
        private val RE_WHICH = listOf(
            Regex("^(which|what) (voice|voice option|option|mode|voice mode) (am i|are we|are you|is this|is it)( using| on| in)?( now| right now)?$"),
            Regex("^(which|what) voice (am i|are we) (using|on|in)( now| right now)?$"),
            Regex("^am i (on|using) the (better|cheaper|cheap|human|recorded|live|phone) voice( now)?$"),
            Regex("^is (this|it) the (better|cheaper|cheap|human|recorded|live|phone) voice$"),
            Regex("^(better|cheaper) or (cheaper|better) voice$"),
        )
        private val RE_OTHER = listOf(
            Regex("^$LEAD(?:use|switch to|change to|go to|try|give me|i want|turn on) the other (?:voice|one voice|voice option)(?: please| now| instead)*$"),
            Regex("^the other voice( please)?$"),
            Regex("^(?:please )?(?:switch|swap) (?:the )?voices?( please| now)*$"),
        )
        private val RE_VERSION = listOf(
            Regex("^(what|which) (app )?(version|build)( number)?( is this| is it| are you| am i (on|using)| of the app| of ain shop| is the app)?$"),
            Regex("^(app )?version( number)?$"),
            Regex("^(tell me |say )(the )?(app )?(version|build)( number)?$"),
        )
    }
}
