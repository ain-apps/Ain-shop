package com.ainshop.app.live

import android.content.Context
import android.media.AudioAttributes
import android.media.AudioDeviceInfo
import android.media.AudioFocusRequest
import android.media.AudioManager
import android.os.Build
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.suspendCancellableCoroutine
import kotlinx.coroutines.withContext
import kotlinx.coroutines.withTimeoutOrNull
import kotlinx.coroutines.delay
import org.webrtc.AudioSource
import org.webrtc.AudioTrack
import org.webrtc.DataChannel
import org.webrtc.IceCandidate
import org.webrtc.MediaConstraints
import org.webrtc.MediaStream
import org.webrtc.PeerConnection
import org.webrtc.PeerConnectionFactory
import org.webrtc.RtpReceiver
import org.webrtc.SdpObserver
import org.webrtc.SessionDescription
import org.webrtc.audio.JavaAudioDeviceModule
import java.nio.ByteBuffer
import kotlin.coroutines.resume
import kotlin.coroutines.resumeWithException

// AIN Shop — the Better live voice's audio + event pipe on Android: WebRTC
// (Google's libwebrtc, prebuilt as io.getstream:stream-webrtc-android), the
// same transport the iPhone/web uses — the AIN Shop server only accepts a
// WebRTC offer (it opens the OpenAI call with its own key). No key here.
//
// Echo: the phone's hardware echo canceller + noise suppressor are used
// when the phone has them, and WebRTC's own echo cancelling runs too — so
// she can be interrupted on the loudspeaker and her voice is not heard
// back as his words. Audio: voice-communication mode, loudspeaker on,
// audio focus held for the call and given back when it ends.

interface TransportListener {
    fun onOpen()
    fun onMessage(json: String)
    fun onState(failed: Boolean, detail: String)
}

interface LiveTransport {
    var listener: TransportListener?
    /** Microphone + data channel "oai-events"; returns the offer SDP. Throws SecurityException when the mic is not allowed. */
    suspend fun offer(): String
    suspend fun answer(sdp: String)
    fun send(json: String): Boolean
    fun close()
    /** Dec 24: the noise gate's verdict for a stretch (ms since epoch); null = no gate (behaves as before). */
    fun gate(t0: Long, t1: Long): com.ainshop.app.rules.NoiseGate.Result? = null
    /** Test 134: the microphone's health right now (rules/MicHealth); null = not measured (no checks run). */
    fun mic(): MicProbe? = null
    /** Test 134: restart the microphone once (unmute + re-enable + take the audio focus again); false = could not. */
    fun restartMic(): Boolean = false
}

/** Test 134: what the phone can tell about its microphone (null = unknown). level = loudest RMS (0..1) since the last probe. */
data class MicProbe(val muted: Boolean?, val ended: Boolean?, val enabled: Boolean?, val level: Double?)

class RealtimeClient(context: Context, gateOn: Boolean = true) : LiveTransport {
    private val app = context.applicationContext
    // Dec 24 (noise clean): the web noisegate.js on Android — listens to a COPY of the recorded samples
    // (never changes what is sent). Kill switch: prefs "ain_profile" "ain:gate" = "off" (gateOn = false).
    private val noise: com.ainshop.app.rules.NoiseGate.Live? = if (gateOn) com.ainshop.app.rules.NoiseGate.Live() else null
    override fun gate(t0: Long, t1: Long): com.ainshop.app.rules.NoiseGate.Result? = noise?.let { g -> if (g.running()) g.between(t0, t1) else null }
    override var listener: TransportListener? = null

    // Test 134 (Nati's Dec 25 video, dead mic): the recorder's own samples give the level
    // (the loudest RMS since the last probe) and prove the recorder is running at all.
    @Volatile private var peak = -1.0
    @Volatile private var samplesAt = 0L
    private fun noteSamples(data: ByteArray?, format: Int) {
        val lv = com.ainshop.app.rules.MicHealth.pcmLevel(data, format) ?: return
        samplesAt = System.currentTimeMillis()
        if (lv > peak) peak = lv
    }
    override fun mic(): MicProbe? {
        if (closed || track == null) return null
        val at = samplesAt
        val now = System.currentTimeMillis()
        val lv = peak; peak = -1.0
        return MicProbe(
            muted = runCatching { audio.isMicrophoneMute }.getOrNull(),
            ended = if (at == 0L) null else now - at > SAMPLES_STALL_MS,   // the recorder ran, then stopped delivering
            enabled = runCatching { track?.enabled() }.getOrNull(),
            level = if (at == 0L || lv < 0) null else lv,
        )
    }
    override fun restartMic(): Boolean = runCatching {
        audio.isMicrophoneMute = false
        adm?.setMicrophoneMute(false)
        track?.setEnabled(false); track?.setEnabled(true)
        refocus()
        peak = -1.0
        true
    }.getOrDefault(false)

    private var adm: JavaAudioDeviceModule? = null
    private var factory: PeerConnectionFactory? = null
    private var pc: PeerConnection? = null
    private var dc: DataChannel? = null
    private var source: AudioSource? = null
    private var track: AudioTrack? = null
    @Volatile private var gatheringDone = false
    @Volatile private var closed = false

    private val audio = app.getSystemService(Context.AUDIO_SERVICE) as AudioManager
    private var focus: AudioFocusRequest? = null
    private var oldMode = AudioManager.MODE_NORMAL

    override suspend fun offer(): String = withContext(Dispatchers.Default) {
        ensureInit(app)
        audioOn()
        val m = JavaAudioDeviceModule.builder(app)
            .setUseHardwareAcousticEchoCanceler(JavaAudioDeviceModule.isBuiltInAcousticEchoCancelerSupported())
            .setUseHardwareNoiseSuppressor(JavaAudioDeviceModule.isBuiltInNoiseSuppressorSupported())
            .setSamplesReadyCallback { a ->
                runCatching { noteSamples(a.data, a.audioFormat) }   // test 134: the mic level, always (gate on or off)
                noise?.let { g -> runCatching { g.feed(a.data, a.sampleRate, a.channelCount, a.audioFormat) } }
            }
            .setAudioRecordErrorCallback(object : JavaAudioDeviceModule.AudioRecordErrorCallback {
                override fun onWebRtcAudioRecordInitError(p0: String?) { listener?.onState(true, "mic-init:$p0") }
                override fun onWebRtcAudioRecordStartError(p0: JavaAudioDeviceModule.AudioRecordStartErrorCode?, p1: String?) { listener?.onState(true, "mic-start:$p1") }
                override fun onWebRtcAudioRecordError(p0: String?) { listener?.onState(true, "mic:$p0") }
            })
            .createAudioDeviceModule()
        adm = m
        val f = PeerConnectionFactory.builder().setAudioDeviceModule(m).createPeerConnectionFactory()
        factory = f
        val cfg = PeerConnection.RTCConfiguration(emptyList()).apply { sdpSemantics = PeerConnection.SdpSemantics.UNIFIED_PLAN }
        val p = f.createPeerConnection(cfg, object : PeerConnection.Observer {
            override fun onSignalingChange(s: PeerConnection.SignalingState?) {}
            override fun onIceConnectionChange(s: PeerConnection.IceConnectionState?) {
                if (s == PeerConnection.IceConnectionState.FAILED) listener?.onState(true, "ice:failed")
            }
            override fun onConnectionChange(s: PeerConnection.PeerConnectionState?) {
                if (!closed && (s == PeerConnection.PeerConnectionState.FAILED || s == PeerConnection.PeerConnectionState.CLOSED)) listener?.onState(true, "pc:" + s.name.lowercase())
            }
            override fun onIceConnectionReceivingChange(b: Boolean) {}
            override fun onIceGatheringChange(s: PeerConnection.IceGatheringState?) { if (s == PeerConnection.IceGatheringState.COMPLETE) gatheringDone = true }
            override fun onIceCandidate(c: IceCandidate?) {}
            override fun onIceCandidatesRemoved(c: Array<out IceCandidate>?) {}
            override fun onAddStream(s: MediaStream?) {}
            override fun onRemoveStream(s: MediaStream?) {}
            override fun onDataChannel(d: DataChannel?) {}
            override fun onRenegotiationNeeded() {}
            override fun onAddTrack(r: RtpReceiver?, s: Array<out MediaStream>?) {}   // remote audio plays by itself through the audio module
        }) ?: throw IllegalStateException("no peer connection")
        pc = p
        val constraints = MediaConstraints().apply {
            mandatory.add(MediaConstraints.KeyValuePair("googEchoCancellation", "true"))
            mandatory.add(MediaConstraints.KeyValuePair("googNoiseSuppression", "true"))
            mandatory.add(MediaConstraints.KeyValuePair("googAutoGainControl", "true"))
            mandatory.add(MediaConstraints.KeyValuePair("googHighpassFilter", "true"))
        }
        val s = f.createAudioSource(constraints); source = s
        val t = f.createAudioTrack("ain-mic", s); track = t
        p.addTrack(t, listOf("ain"))
        val d = p.createDataChannel("oai-events", DataChannel.Init()); dc = d
        d.registerObserver(object : DataChannel.Observer {
            override fun onBufferedAmountChange(l: Long) {}
            override fun onStateChange() { if (d.state() == DataChannel.State.OPEN) listener?.onOpen() }
            override fun onMessage(b: DataChannel.Buffer) {
                if (b.binary) return
                val bytes = ByteArray(b.data.remaining()); b.data.get(bytes)
                listener?.onMessage(String(bytes, Charsets.UTF_8))
            }
        })
        val offer = suspendCancellableCoroutine<SessionDescription> { k ->
            p.createOffer(object : SdpAdapter() {
                override fun onCreateSuccess(sd: SessionDescription?) { if (sd != null) k.resume(sd) else k.resumeWithException(IllegalStateException("no offer")) }
                override fun onCreateFailure(e: String?) { k.resumeWithException(IllegalStateException("offer:$e")) }
            }, MediaConstraints())
        }
        suspendCancellableCoroutine<Unit> { k ->
            p.setLocalDescription(object : SdpAdapter() {
                override fun onSetSuccess() { k.resume(Unit) }
                override fun onSetFailure(e: String?) { k.resumeWithException(IllegalStateException("local:$e")) }
            }, offer)
        }
        // up to 1.5 s for the phone's own network addresses (the offer works without them too)
        withTimeoutOrNull(1500) { while (!gatheringDone) delay(50) }
        p.localDescription?.description ?: offer.description
    }

    override suspend fun answer(sdp: String) {
        val p = pc ?: throw IllegalStateException("closed")
        suspendCancellableCoroutine<Unit> { k ->
            p.setRemoteDescription(object : SdpAdapter() {
                override fun onSetSuccess() { k.resume(Unit) }
                override fun onSetFailure(e: String?) { k.resumeWithException(IllegalStateException("remote:$e")) }
            }, SessionDescription(SessionDescription.Type.ANSWER, sdp))
        }
    }

    override fun send(json: String): Boolean {
        val d = dc ?: return false
        if (d.state() != DataChannel.State.OPEN) return false
        return runCatching { d.send(DataChannel.Buffer(ByteBuffer.wrap(json.toByteArray(Charsets.UTF_8)), false)) }.getOrDefault(false)
    }

    override fun close() {
        if (closed) return
        closed = true
        listener = null
        runCatching { dc?.unregisterObserver(); dc?.close(); dc?.dispose() }
        runCatching { pc?.close(); pc?.dispose() }
        runCatching { source?.dispose() }
        runCatching { factory?.dispose() }
        runCatching { adm?.release() }
        runCatching { noise?.close() }
        dc = null; pc = null; track = null; source = null; factory = null; adm = null
        audioOff()
    }

    // ---- audio route: voice call mode, loudspeaker, audio focus ----
    private fun audioOn() {
        runCatching {
            oldMode = audio.mode
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                val r = AudioFocusRequest.Builder(AudioManager.AUDIOFOCUS_GAIN_TRANSIENT)
                    .setAudioAttributes(AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_VOICE_COMMUNICATION).setContentType(AudioAttributes.CONTENT_TYPE_SPEECH).build())
                    .build()
                focus = r
                audio.requestAudioFocus(r)
            } else {
                @Suppress("DEPRECATION")
                audio.requestAudioFocus(null, AudioManager.STREAM_VOICE_CALL, AudioManager.AUDIOFOCUS_GAIN_TRANSIENT)
            }
            audio.mode = AudioManager.MODE_IN_COMMUNICATION
            speaker(true)
        }
    }

    /** Test 134: take the audio focus + call mode again (restartMic) — the saved old mode is kept for audioOff. */
    private fun refocus() {
        runCatching {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) focus?.let { audio.requestAudioFocus(it) }
            audio.mode = AudioManager.MODE_IN_COMMUNICATION
            speaker(true)
        }
    }

    private fun audioOff() {
        runCatching {
            speaker(false)
            audio.mode = oldMode
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) focus?.let { audio.abandonAudioFocusRequest(it) }
            else @Suppress("DEPRECATION") audio.abandonAudioFocus(null)
        }
    }

    private fun speaker(on: Boolean) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            if (on) {
                // a headset / Bluetooth stays the route when one is connected; otherwise the loudspeaker
                val outs = audio.availableCommunicationDevices
                val headset = outs.firstOrNull { it.type == AudioDeviceInfo.TYPE_WIRED_HEADSET || it.type == AudioDeviceInfo.TYPE_BLUETOOTH_SCO || it.type == AudioDeviceInfo.TYPE_USB_HEADSET || it.type == AudioDeviceInfo.TYPE_BLE_HEADSET }
                val dev = headset ?: outs.firstOrNull { it.type == AudioDeviceInfo.TYPE_BUILTIN_SPEAKER }
                if (dev != null) audio.setCommunicationDevice(dev)
            } else audio.clearCommunicationDevice()
        } else {
            @Suppress("DEPRECATION")
            audio.isSpeakerphoneOn = on && !audio.isWiredHeadsetOn && !audio.isBluetoothScoOn
        }
    }

    private open class SdpAdapter : SdpObserver {
        override fun onCreateSuccess(sd: SessionDescription?) {}
        override fun onSetSuccess() {}
        override fun onCreateFailure(e: String?) {}
        override fun onSetFailure(e: String?) {}
    }

    companion object {
        /** Test 134: no samples from a recorder that was running for this long = it stopped (dead mic). */
        const val SAMPLES_STALL_MS = 2_500L
        @Volatile private var inited = false
        @Synchronized fun ensureInit(ctx: Context) {
            if (inited) return
            PeerConnectionFactory.initialize(PeerConnectionFactory.InitializationOptions.builder(ctx.applicationContext).createInitializationOptions())
            inited = true
        }
    }
}
