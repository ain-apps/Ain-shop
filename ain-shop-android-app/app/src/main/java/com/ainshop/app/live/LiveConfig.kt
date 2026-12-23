package com.ainshop.app.live

import com.google.gson.JsonArray
import com.google.gson.JsonObject
import com.google.gson.JsonParser

// AIN Shop — the live call's instructions, tools, speech-to-text hint, turn
// detection and greetings. GENERATED from the web live call (ai.js) into
// app/src/main/assets/live/realtime-config.json by
// ain-shop-shared/tools/make-live-config.mjs — so Android tells the model
// exactly what the iPhone tells it. Never edit the asset by hand.
class LiveConfig(private val root: JsonObject) {

    val serverModel: String get() = root.str("server_model").orEmpty()
    val defaultVoice: String get() = root.str("default_voice") ?: "marin"
    val sessionPath: String get() = root.str("session_path") ?: "/api/ai/session"
    val heartbeatPath: String get() = root.str("heartbeat_path") ?: "/api/ai/heartbeat"
    val endPath: String get() = root.str("end_path") ?: "/api/ai/end"
    val tools: JsonArray get() = root.arr("tools") ?: JsonArray()
    val toolNames: List<String> get() = tools.mapNotNull { (it as? JsonObject)?.str("name") }

    /** The web instructions + the short Android section, for the app language. */
    fun instructions(langName: String = "English"): String =
        forLang(root.str("instructions").orEmpty(), langName) + "\n\n" + root.str("android_note").orEmpty()

    fun greeting(askName: Boolean, langName: String = "English"): String =
        forLang(root.str(if (askName) "greeting_ask_name" else "greeting_plain").orEmpty(), langName)

    /** The speech-to-text hint (ai.js sttHint): model + shopping words, language = the app language when supported. */
    fun transcription(langCode: String): JsonObject {
        val t = (root.obj("transcription") ?: JsonObject()).deepCopy()
        t.remove("language")
        sttLang(langCode)?.let { t.addProperty("language", it) }
        return t
    }

    fun turnDetection(): JsonObject = (root.obj("turn_detection") ?: JsonObject()).deepCopy()

    /** The shopping-words hint itself (prompt echo guard: STT sometimes writes it back on noise). */
    val sttPrompt: String get() = root.obj("transcription")?.str("prompt").orEmpty()

    companion object {
        fun parse(json: String): LiveConfig = LiveConfig(JsonParser.parseString(json).asJsonObject)

        private val STT = mapOf("zh-CN" to "zh", "zh-TW" to "zh", "nb" to "no", "tl" to "tl")
        private val STT_OK = "af am ar az be bg bn bs ca cs cy da de el en es et fa fi fr gl gu he hi hr hu hy id is it ja ka kk kn ko lt lv mk ml mr ms ne nl no pa pl pt ro ru sk sl sr sv sw ta te th tl tr uk ur vi yi zh".split(" ")
        fun sttLang(code: String): String? { val c = STT[code] ?: code.split("-")[0].lowercase(); return if (c in STT_OK) c else null }

        /** The generated text was captured with the screen in English; other app languages swap the language name. */
        fun forLang(text: String, langName: String): String {
            if (langName == "English") return text
            return text.replace("the app screen is set to English, so start in English", "the app screen is set to $langName, so start in $langName")
                .replace("Greet the person in English", "Greet the person in $langName")
                .replace("Say all of it in English.", "Say all of it in $langName.")
        }
    }
}
