package com.ainshop.app.live

import com.google.gson.Gson
import com.google.gson.JsonArray
import com.google.gson.JsonElement
import com.google.gson.JsonObject
import com.google.gson.JsonParser
import java.net.URLEncoder

// AIN Shop — the Better live voice, wire format. Pure Kotlin (no Android, no
// WebRTC) so every piece is unit-tested.
//
// HOW BETTER CONNECTS (exactly like the iPhone / web ai.js):
//   1. the phone makes a WebRTC offer (its microphone + a data channel
//      named "oai-events") and POSTs the offer SDP to the AIN Shop server:
//        POST <test server>/api/ai/session?lang=en&voice=marin
//        Content-Type: application/sdp, x-bain-app: <one id per app run>
//   2. the SERVER (it holds the OpenAI key, the phone never does) opens the
//      OpenAI Realtime call (gpt-realtime-2.1-mini, voice marin) and answers
//      201 with the answer SDP + x-bain-call (call id) + x-bain-max-seconds.
//   3. the phone sets the answer; audio flows both ways; the data channel
//      carries the Realtime events (JSON) — session.update, response.create,
//      transcripts, function calls.
//   4. heartbeat every 30 s (POST /api/ai/heartbeat {call}), and
//      POST /api/ai/end {call, usage} when the call ends.
// No Authorization header, no key, no token anywhere in this app.

object LiveSession {
    data class Request(val url: String, val method: String, val contentType: String, val headers: Map<String, String>, val body: String)

    fun request(baseUrl: String, sessionPath: String, lang: String, voice: String, appId: String, offerSdp: String): Request {
        val q = "lang=" + enc(lang) + "&voice=" + enc(voice.ifBlank { "marin" })
        return Request(
            url = baseUrl.trimEnd('/') + sessionPath + "?" + q,
            method = "POST",
            contentType = "application/sdp",
            headers = mapOf("Content-Type" to "application/sdp", "x-bain-app" to appId.replace(Regex("[^\\w-]"), "").take(40)),
            body = offerSdp,
        )
    }

    private fun enc(s: String) = URLEncoder.encode(s, "UTF-8")

    sealed class Result {
        data class Ok(val sdp: String, val callId: String?, val maxSeconds: Int) : Result()
        /** key = limit | busy | noCredit | unavailable (the web ai.js fail keys). */
        data class Fail(val key: String, val detail: String) : Result()
    }

    /** The server's answer to the offer, read the same way as ai.js start(). */
    fun parse(status: Int, callId: String?, maxSeconds: String?, body: String?): Result {
        val text = body.orEmpty()
        if (status !in 200..299) {
            val j = runCatching { JsonParser.parseString(text).asJsonObject }.getOrNull()
            val err = j?.str("error").orEmpty()
            val scope = j?.str("scope").orEmpty()
            val up = j?.str("upstream_code").orEmpty()
            val det = "session:$status:$err" + (if (scope.isNotEmpty()) ":$scope" else "") + (if (up.isNotEmpty()) ":$up" else "")
            val key = when (err) { "rate_limited" -> "limit"; "busy" -> "busy"; "no_credit" -> "noCredit"; else -> "unavailable" }
            return Result.Fail(key, det)
        }
        if (!text.trim().startsWith("v=0")) return Result.Fail("unavailable", "answer:not-sdp")
        return Result.Ok(text, callId, maxSeconds?.toIntOrNull()?.takeIf { it > 0 } ?: 600)
    }

    fun heartbeatBody(callId: String) = "{\"call\":" + Gson().toJson(callId) + "}"
    fun endBody(callId: String, gaveUp: Boolean) = "{\"call\":" + Gson().toJson(callId) + (if (gaveUp) ",\"gave_up\":true" else "") + "}"
}

/** One function call from response.done. */
data class FunctionCall(val name: String, val callId: String, val arguments: String) {
    fun args(): JsonObject = runCatching { JsonParser.parseString(arguments.ifBlank { "{}" }).asJsonObject }.getOrElse { JsonObject() }
}

/** The Realtime server events the phone acts on (same list as ai.js onEvent). */
sealed class RealtimeEvent {
    data class TranscriptDone(val itemId: String, val text: String) : RealtimeEvent()
    data class TranscriptDelta(val itemId: String, val delta: String) : RealtimeEvent()
    data class TranscriptFailed(val itemId: String) : RealtimeEvent()
    data class SpeechStarted(val itemId: String) : RealtimeEvent()
    data class SpeechStopped(val itemId: String) : RealtimeEvent()
    data class Committed(val itemId: String) : RealtimeEvent()
    data class ResponseCreated(val id: String) : RealtimeEvent()
    data class ResponseDone(val id: String, val status: String, val calls: List<FunctionCall>, val errorCode: String?) : RealtimeEvent()
    object AudioStarted : RealtimeEvent()
    data class AudioStopped(val cleared: Boolean) : RealtimeEvent()
    data class SaidDelta(val delta: String) : RealtimeEvent()
    data class OutputItemAdded(val itemId: String) : RealtimeEvent()
    data class SaidDone(val text: String) : RealtimeEvent()
    data class Error(val code: String, val message: String, val param: String) : RealtimeEvent()
    data class Other(val type: String) : RealtimeEvent()

    companion object {
        fun parse(json: String): RealtimeEvent? {
            val o = runCatching { JsonParser.parseString(json).asJsonObject }.getOrNull() ?: return null
            val type = o.str("type").orEmpty()
            val item = o.str("item_id").orEmpty()
            return when (type) {
                "conversation.item.input_audio_transcription.completed" -> TranscriptDone(item, o.str("transcript").orEmpty())
                "conversation.item.input_audio_transcription.delta" -> TranscriptDelta(item, o.str("delta").orEmpty())
                "conversation.item.input_audio_transcription.failed" -> TranscriptFailed(item)
                "input_audio_buffer.speech_started" -> SpeechStarted(item)
                "input_audio_buffer.speech_stopped" -> SpeechStopped(item)
                "input_audio_buffer.committed" -> Committed(item)
                "response.created" -> ResponseCreated(o.obj("response")?.str("id").orEmpty())
                "response.done" -> {
                    val r = o.obj("response") ?: JsonObject()
                    val out = r.arr("output") ?: JsonArray()
                    val calls = out.mapNotNull { e ->
                        val x = e as? JsonObject ?: return@mapNotNull null
                        if (x.str("type") != "function_call") null
                        else FunctionCall(x.str("name").orEmpty(), x.str("call_id").orEmpty(), x.str("arguments").orEmpty())
                    }
                    val err = r.obj("status_details")?.obj("error")
                    ResponseDone(r.str("id").orEmpty(), r.str("status").orEmpty(), calls, err?.str("code") ?: err?.str("type"))
                }
                "output_audio_buffer.started" -> AudioStarted
                "output_audio_buffer.stopped" -> AudioStopped(false)
                "output_audio_buffer.cleared" -> AudioStopped(true)
                "response.output_item.added" -> OutputItemAdded(o.obj("item")?.str("id").orEmpty())
                "response.output_audio_transcript.delta" -> SaidDelta(o.str("delta").orEmpty())
                "response.output_audio_transcript.done" -> SaidDone(o.str("transcript").orEmpty())
                "error" -> { val e = o.obj("error") ?: JsonObject(); Error(e.str("code") ?: e.str("type").orEmpty(), e.str("message").orEmpty(), e.str("param").orEmpty()) }
                else -> Other(type)
            }
        }
    }
}

/** The client events the phone sends on the data channel (same shapes as ai.js). */
object LiveMessages {
    private val gson = Gson()

    fun sessionFull(instructions: String, tools: JsonArray): String = gson.toJson(JsonObject().apply {
        addProperty("type", "session.update")
        add("session", JsonObject().apply {
            addProperty("type", "realtime"); addProperty("instructions", instructions); add("tools", tools); addProperty("tool_choice", "auto")
        })
    })

    fun sessionInstructions(instructions: String): String = gson.toJson(JsonObject().apply {
        addProperty("type", "session.update")
        add("session", JsonObject().apply { addProperty("type", "realtime"); addProperty("instructions", instructions) })
    })

    fun sessionAudioInput(key: String, value: JsonElement): String = gson.toJson(JsonObject().apply {
        addProperty("type", "session.update")
        add("session", JsonObject().apply {
            addProperty("type", "realtime")
            add("audio", JsonObject().apply { add("input", JsonObject().apply { add(key, value) }) })
        })
    })

    fun responseCreate(instructions: String? = null): String = gson.toJson(JsonObject().apply {
        addProperty("type", "response.create")
        if (instructions != null) add("response", JsonObject().apply { addProperty("instructions", instructions) })
    })

    /** test 136 (5B, = web): she must call this tool now (the phone already has his confirmed words). */
    fun responseTool(name: String): String = gson.toJson(JsonObject().apply {
        addProperty("type", "response.create")
        add("response", JsonObject().apply { add("tool_choice", JsonObject().apply { addProperty("type", "function"); addProperty("name", name) }) })
    })

    /** A line said outside the conversation (no tools): "still checking", "I'm here". */
    fun nudge(line: String): String = gson.toJson(JsonObject().apply {
        addProperty("type", "response.create")
        add("response", JsonObject().apply {
            addProperty("conversation", "none"); addProperty("tool_choice", "none")
            add("output_modalities", JsonArray().apply { add("audio") })
            add("metadata", JsonObject().apply { addProperty("nudge", "1") })
            add("input", JsonArray())
            addProperty("instructions", "Say exactly this and nothing else, in the language of the voice: \"" + line.replace("\"", "'") + "\"")
        })
    })

    fun systemText(text: String): String = gson.toJson(JsonObject().apply {
        addProperty("type", "conversation.item.create")
        add("item", JsonObject().apply {
            addProperty("type", "message"); addProperty("role", "system")
            add("content", JsonArray().apply { add(JsonObject().apply { addProperty("type", "input_text"); addProperty("text", text) }) })
        })
    })

    fun functionOutput(callId: String, output: JsonObject): String = gson.toJson(JsonObject().apply {
        addProperty("type", "conversation.item.create")
        add("item", JsonObject().apply { addProperty("type", "function_call_output"); addProperty("call_id", callId); addProperty("output", gson.toJson(output)) })
    })

    fun itemDelete(itemId: String): String = gson.toJson(JsonObject().apply { addProperty("type", "conversation.item.delete"); addProperty("item_id", itemId) })
    const val RESPONSE_CANCEL = "{\"type\":\"response.cancel\"}"
    const val AUDIO_CLEAR = "{\"type\":\"output_audio_buffer.clear\"}"

    /** The app did it; she says only this line (ai.js sayLine / sysSay). */
    fun sayOnly(line: String) = "[The app did what the person asked. Say only this, in the language of the voice: \"" +
        line.replace("\"", "'").take(400) + "\" Nothing else, no question.]"

    /** ai.js userTurn: the person's latest words, for the model to answer. */
    fun latestWords(text: String, lang: String, caution: Boolean = false, extra: String = ""): String =
        "[latest words: \"" + text.take(240).replace("\"", "'") + "\" - answer in the language of these words (if unclear, " + lang + ")." +
            " Shopping topics only: if this is not about shopping or this app, give only the one short refusal sentence." +
            " But if it sounds like a TV, radio or other people talking (not said to you), call ignore_sound and say nothing instead." +
            extra + (if (caution) " " + BG_NOTE else "") + "]"

    /** test 137 (= web ai.js GARBLED_NOTE, word for word): no phone read-back — the AI goes by the voice. */
    const val GARBLED_NOTE = " (The written words may be garbled or cut off: go by what you heard in their voice. If you understood what they want, just do it - never read their words back and never ask \"- right?\". Only if you truly could not tell, ask one short open question, like \"Sorry, what are you looking for?\".)"
    /** test 137 (= web ai.js ofx note): his own word list fixed the transcript before any check. */
    fun ownFixedNote(raw: String, shared: Boolean): String =
        " (the transcriber wrote \"" + raw.take(200).replace("\"", "'") + "\"; their own saved word list" +
            (if (shared) " and the word fixes the app owner approved" else "") + " already corrected it to the words above - use them)"

    /** Dec 24 noise clean: web ai.js BG_NOTE, word for word (test-noise-brand checks it) — a stretch the noise gate heard as background. */
    const val BG_NOTE = "CAUTION: this sound was quiet compared with the background or mostly noise — it may be a TV, a radio or other people talking nearby, not the person. If these words were not clearly said TO you (a shopping request or a question for you), call ignore_sound and say nothing at all. If it is a request that would add, remove, buy or change something, do not do it yet: first ask one short yes/no question to confirm (for example \"Add milk to your Walmart cart?\")."
}

internal fun JsonObject.str(k: String): String? = get(k)?.takeIf { it.isJsonPrimitive }?.asString
internal fun JsonObject.obj(k: String): JsonObject? = get(k)?.takeIf { it.isJsonObject }?.asJsonObject
internal fun JsonObject.arr(k: String): JsonArray? = get(k)?.takeIf { it.isJsonArray }?.asJsonArray
