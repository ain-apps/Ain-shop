package com.ainshop.app.live

import com.ainshop.app.rules.ClarifyResolver
import com.ainshop.app.rules.ClarifyResult
import com.ainshop.app.rules.EchoGuard
import com.ainshop.app.rules.NameGreeting
import com.ainshop.app.rules.PendingBuy
import com.ainshop.app.rules.PendingClarify
import com.ainshop.app.rules.StoreGate
import com.ainshop.app.rules.YesNoAny
import com.ainshop.app.voice.VoiceCommands

// AIN Shop — Better live voice: every finished sentence is screened ON THE
// PHONE before she may answer (same order as the web ai.js onEvent). The
// live session runs with create_response=false, so the model says nothing
// until the phone sends response.create for a real request.
//
// NEVER-RULES (Nati): never act on silence, an echo, her own voice heard
// back, or a bare "yeah"; never open a store until a clear buy yes; never
// search an item nobody said (LiveGuards.searchAllowed, used by the tools).
//
// Order: empty → her own greeting heard back → her own words heard back →
// noise/silence words → the speech-to-text hint written back → the name
// answer → the buy read-back yes/no → the open which-kind question →
// Better/Cheaper/version commands → "stop" over her → "buy number 2" →
// hello / bare yes → everything else goes to the model.

data class TurnContext(
    val text: String,
    val now: Long,
    /** His speech started while her voice was sounding (or ≤0.6 s after). */
    val onHer: Boolean = false,
    /** … ≤0.25 s after. */
    val tight: Boolean = false,
    /** test 139 (R1): … in her 2.5 s echo tail (loudspeaker; never on a headset / echo-cancelled line). */
    val near: Boolean = false,
    /** Her recent lines, newest last (what she said, written down). */
    val herLines: List<EchoGuard.SpokenLine> = emptyList(),
    /** The phone's own greeting line while it may still be heard back. */
    val localGreet: String? = null,
    val expectingName: Boolean = false,
    val pendingBuy: PendingBuy? = null,
    val pendingClarify: PendingClarify? = null,
    /** She is speaking or about to (for "stop"). */
    val herBusy: Boolean = false,
    /** Her last line was a yes/no question, said in the last 20 s. */
    val herAskedYesNo: Boolean = false,
    val resultCount: Int = 0,
    val currentIndex: Int = -1,
    val sttPrompt: String = "",
    val appLang: String = "en",
    val liveOn: Boolean = true,
    /** test 136 (5B): the phone holds its own read-back "X — right?" and waits for his yes / no. */
    val heldRepeat: Boolean = false,
)

sealed class TurnDecision {
    /** Real words from the person (open questions they don't answer are dropped). */
    open val real: Boolean get() = true

    data class Drop(val why: String) : TurnDecision() { override val real get() = false }
    object GreetEcho : TurnDecision() { override val real get() = false }
    data class Name(val kind: String, val name: String?) : TurnDecision()
    data class Buy(val answer: String) : TurnDecision()          // opened | declined
    data class Clarify(val result: ClarifyResult) : TurnDecision()
    data class VoiceCmd(val said: VoiceMode.Said) : TurnDecision()
    /** test 145 (item 2): "that was wrong" -> a phone-test trace is saved and its code said; never sent to the model. */
    object Trace : TurnDecision()
    object Stop : TurnDecision()
    data class BuyAsk(val n: Int) : TurnDecision()
    data class SmallTalk(val kind: String) : TurnDecision()
    data class ToModel(val text: String) : TurnDecision()
}

object LiveTurns {
    fun route(c: TurnContext, voiceMode: VoiceMode? = null): TurnDecision {
        val text = c.text.trim()
        if (text.isEmpty()) return TurnDecision.Drop("empty")
        // her own phone greeting heard back (the name greeting is spoken by the phone's voice)
        // test 133: the greeting opens "Hello, Nati." — his own "hello" begun after her voice stopped is a greeting, not echo
        if (c.localGreet != null && EchoGuard.isEchoOf(text, c.localGreet) && !(EchoGuard.smallTalkKind(text) == "greet" && !c.onHer)) return TurnDecision.GreetEcho
        // her own words heard back: only a stretch that STARTED on her voice (he started after she finished = his words, even "okay")
        // test 139 (R1, = web ai.js selfEcho): the one echo verdict — a real answer to her question is his; her line written down late (echo tail) is hers
        if ((c.onHer || c.near) && EchoGuard.echoVerdict(text, c.herLines, c.now, c.onHer, c.tight, c.onHer || c.near)) return TurnDecision.Drop("self-echo")
        val ack = EchoGuard.bareAck(text)
        val talk = EchoGuard.smallTalkKind(text)
        val anyOpen = c.expectingName || c.pendingBuy != null || c.pendingClarify != null
        // test 136 (= web): a yes / no (any app language) to the phone's own read-back is an answer, not noise
        if (VoiceCommands.isNoise(text) && talk == null && !(ack && anyOpen) && !(c.heldRepeat && YesNoAny.answer(text, c.appLang) != null)) return TurnDecision.Drop("noise")
        if (promptEcho(text, c.sttPrompt)) return TurnDecision.Drop("prompt-echo")
        // the name answer (never sent to the model as words)
        val nc = NameGreeting.classify(text, c.expectingName)
        if (nc.kind == "set" || nc.kind == "clear" || nc.kind == "change" || nc.kind == "ask" || (nc.kind == "skip" && c.expectingName)) return TurnDecision.Name(nc.kind, nc.name)
        // the buy read-back: only a clear yes opens; no = back to results; anything else = a new request
        if (c.pendingBuy != null) {
            when (StoreGate.answerBuy(text, c.pendingBuy, c.now)) {
                "opened" -> return TurnDecision.Buy("opened")
                "declined" -> return TurnDecision.Buy("declined")
            }
        }
        // the open which-kind question: meta answers keep the item (Dec 22 general rule)
        val pc = c.pendingClarify
        if (pc != null && !ClarifyResolver.isStale(pc, c.now)) {
            val r = ClarifyResolver.resolve(text, pc)
            if (r.cancel || r.meta == "repeat" || r.resolved != null || r.reask) return TurnDecision.Clarify(r)
        }
        // test 145 (item 2, = web commands.js 'phonetrace'): "that was wrong" saves a trace, never a search
        if (com.ainshop.app.data.PhoneTrace.match(text)) return TurnDecision.Trace
        // Better / Cheaper / which voice / version — done on the phone
        voiceMode?.command(text, c.appLang, liveOn = c.liveOn)?.let { return TurnDecision.VoiceCmd(it) }
        // "stop" while she talks: quiet at once, keep listening
        if (c.herBusy && VoiceCommands.quick(text) == "stop") return TurnDecision.Stop
        // "buy number 2" → the read-back first (never straight to the store)
        if (c.resultCount > 0) StoreGate.buyTarget(text, c.resultCount, c.currentIndex)?.let { n -> return TurnDecision.BuyAsk(n) }
        // hello / a bare yes: conversation, never a search. A yes to HER yes/no question is its answer.
        if (talk != null || ack) {
            val kind = talk ?: "ack"
            if (kind == "ack" && c.herAskedYesNo) return TurnDecision.ToModel(text)
            return TurnDecision.SmallTalk(kind)
        }
        return TurnDecision.ToModel(text)
    }

    /** ai.js promptEcho: on noise, speech-to-text sometimes writes back its own hint. */
    fun promptEcho(text: String, sttPrompt: String): Boolean {
        val t = EchoGuard.intentNorm(text)
        if (t.isEmpty()) return false
        if (Regex("^a person shopping|words they use|they may mix english|brands and items they may name").containsMatchIn(t)) return true
        val storeRe = Regex("\\b(walmart|target|amazon|best buy|costco|kroger|meijer|walgreens|cvs|home depot|ikea|ebay)\\b")
        val stores = storeRe.findAll(t).count()
        if (stores >= 3 && t.replace(Regex("\\b(walmart|target|amazon|best buy|costco|kroger|meijer|walgreens|cvs|home depot|ikea|ebay|and|add to my list)\\b"), "").trim().split(" ").filter { it.isNotEmpty() }.size <= 1) return true
        val n = t.split(" ").size
        val hint = EchoGuard.intentNorm(sttPrompt)
        if (hint.isNotEmpty() && n >= 5 && " $hint ".contains(" $t ")) return true
        return false
    }

    /** Her line ends with a question mark (a yes/no she just asked). */
    fun isQuestion(line: String?): Boolean = line?.trim()?.let { Regex("[?？؟]$").containsMatchIn(it) } ?: false
}

/** The search guard: never search on silence/echo, never a bare yes, never an item nobody said. */
object LiveGuards {
    data class Verdict(val ok: Boolean, val note: String = "")

    const val BARE_YES_NOTE = "The query was only a yes word and names no item, so nothing was searched. If you just asked a yes/no question that named an item, call search_products with THAT item; otherwise ask what they would like to buy."
    const val NO_TURN_NOTE = "Nothing was searched: the person has not asked for anything yet (no clear words were heard). Never search on silence, noise or your own voice. Wait for them, or ask in one short sentence what they would like to find."
    const val INVENTED_NOTE = "Nothing was searched: the person did not name this item. Never search an item they did not say. Ask in one short sentence, in their language, what they are looking for — or, if you think you know, ask \"Do you mean …?\" and search only after their yes."

    private val STOP = (
        "the a an and or for of to in on at by with from my me i im i'm you your we our it its is are was be can could would will please " +
            "find get show search look looking buy want need some any one ones something thing things like just also more less under over " +
            "about around than that this those these them they there here what which who how much many cheap cheaper best good new " +
            "dollars dollar bucks price prices store stores near me yes yeah ok okay sure do does did have has had need needs kind type " +
            "size sizes color colour men mens women womens kids"
        ).split(" ").toSet()

    fun contentWords(s: String?): List<String> =
        EchoGuard.intentNorm(s).split(" ").filter { it.length >= 3 && it !in STOP && !it.all { c -> c.isDigit() } }

    private fun related(a: String, b: String): Boolean {
        if (EchoGuard.wordSim(a, b)) return true
        val n = minOf(a.length, b.length, 5)
        return n >= 4 && a.take(n) == b.take(n)
    }

    private fun latin(s: String) = s.count { it in 'a'..'z' || it in 'A'..'Z' } >= s.count { it.isLetter() } * 0.8

    /**
     * userTurns = his recent real sentences (newest last, within the last minutes);
     * lastTurnAt = when the newest was heard (0 = none in this call);
     * context = words that may legitimately name the item: the open which-kind
     * item/options, the current results' titles, and her last line when his
     * newest words were a yes to it.
     */
    fun searchAllowed(query: String?, userTurns: List<String>, lastTurnAt: Long, now: Long, context: List<String> = emptyList()): Verdict {
        val q = query?.trim().orEmpty()
        if (q.isEmpty()) return Verdict(false, "say what to search for")
        if (EchoGuard.bareAck(q)) return Verdict(false, BARE_YES_NOTE)
        if (lastTurnAt <= 0L || now - lastTurnAt > 120_000L || userTurns.isEmpty()) return Verdict(false, NO_TURN_NOTE)
        val said = userTurns.joinToString(" ")
        if (!latin(said)) return Verdict(true)   // another language: the model translates the item into English; no word check
        val qw = contentWords(q)
        if (qw.isEmpty()) return Verdict(true)
        val pool = (contentWords(said) + context.flatMap { contentWords(it) }).toSet()
        if (pool.isEmpty()) return Verdict(false, INVENTED_NOTE)
        return if (qw.any { w -> pool.any { related(w, it) } }) Verdict(true) else Verdict(false, INVENTED_NOTE)
    }
}
