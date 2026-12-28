package com.ainshop.app.live

import android.content.SharedPreferences
import com.ainshop.app.data.ApiEndpoints
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import java.util.concurrent.TimeUnit

// AIN Shop — the Better live voice's phone-side plumbing.

/** VoiceMode's storage on the phone (synchronous, small). */
class PrefsKeyValue(private val prefs: SharedPreferences) : KeyValue {
    override fun get(key: String): String? = prefs.getString(key, null)
    override fun put(key: String, value: String) { prefs.edit().putString(key, value).apply() }
}

/**
 * The only network the live call does besides WebRTC itself — all to the
 * AIN Shop server (the test server in test builds), never to OpenAI, never
 * with a key: the session (the WebRTC offer), the heartbeat and the end.
 */
object LiveHttp {
    private val client = OkHttpClient.Builder()
        .connectTimeout(10, TimeUnit.SECONDS)
        .readTimeout(20, TimeUnit.SECONDS)
        .writeTimeout(10, TimeUnit.SECONDS)
        .build()
    private val io = CoroutineScope(Dispatchers.IO + SupervisorJob())
    private val appHeader = "android/${ApiEndpoints.APP_VERSION}-test${ApiEndpoints.TEST_BUILD}"

    suspend fun postSession(req: LiveSession.Request): HttpReply = withContext(Dispatchers.IO) {
        val b = Request.Builder().url(req.url).post(req.body.toRequestBody(req.contentType.toMediaType()))
        req.headers.forEach { (k, v) -> if (!k.equals("Content-Type", true)) b.header(k, v) }
        b.header("X-AIN-App", appHeader)
        client.newCall(b.build()).execute().use { r ->
            HttpReply(r.code, r.header("x-bain-call"), r.header("x-bain-max-seconds"), r.body?.string().orEmpty())
        }
    }

    fun postJson(url: String, body: String) {
        io.launch {
            runCatching {
                val r = Request.Builder().url(url).post(body.toRequestBody("application/json".toMediaType())).header("X-AIN-App", appHeader).build()
                client.newCall(r).execute().close()
            }
        }
    }

    /** test 137: a plain GET (the approved shared word fixes); null on any failure. */
    suspend fun getText(url: String): String? = withContext(Dispatchers.IO) {
        runCatching {
            val r = Request.Builder().url(url).get().header("X-AIN-App", appHeader).build()
            client.newCall(r).execute().use { if (it.isSuccessful) it.body?.string() else null }
        }.getOrNull()
    }
}
