package com.ainshop.app.voice

import android.media.AudioAttributes
import android.media.AudioFormat
import android.media.AudioTrack
import kotlin.math.PI
import kotlin.math.sin

// AIN Shop — listening beeps (v37), made clearly different (apply-five item 5, Dec 22,
// 2026 — Nati: the high and low beeps sounded too alike). Same two notes he approved,
// now different in pitch AND length AND shape (same as the web beeps.js SHAPES,
// CueParityTest checks the numbers):
//   HIGH     180 ms, bright, glides UP 880 -> 1320 Hz, crisp ends      (listening starts)
//   LOW      420 ms, softer, glides DOWN 440 -> 294 Hz, slow fade out  (listening stops)
//   CONFIRM  two quick soft notes going up, 523 then 784 Hz           ("got it")
// Tones are made in code (PCM), built once and replayed; no audio files ship.
class Beeps {
    private val tracks = HashMap<String, AudioTrack?>()

    fun playHigh() { track("high")?.let { play(it) } }
    fun playLow() { track("low")?.let { play(it) } }
    fun playConfirm() { track("confirm")?.let { play(it) } }

    fun release() {
        tracks.values.forEach { try { it?.release() } catch (_: Exception) { } }
        tracks.clear()
    }

    private fun play(track: AudioTrack) {
        try {
            if (track.playState == AudioTrack.PLAYSTATE_PLAYING) track.stop()
            track.setPlaybackHeadPosition(0)
            track.play()
        } catch (_: Exception) { }
    }

    private fun track(name: String): AudioTrack? = tracks.getOrPut(name) { build(pcm(SHAPES.getValue(name))) }

    private fun build(samples: ShortArray): AudioTrack? {
        return try {
            val attrs = AudioAttributes.Builder()
                .setUsage(AudioAttributes.USAGE_ASSISTANCE_SONIFICATION)
                .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
                .build()
            val fmt = AudioFormat.Builder()
                .setChannelMask(AudioFormat.CHANNEL_OUT_MONO)
                .setEncoding(AudioFormat.ENCODING_PCM_16BIT)
                .setSampleRate(SAMPLE_RATE)
                .build()
            val track = AudioTrack.Builder()
                .setAudioAttributes(attrs)
                .setAudioFormat(fmt)
                .setBufferSizeInBytes(samples.size * 2)
                .setTransferMode(AudioTrack.MODE_STATIC)
                .build()
            track.write(samples, 0, samples.size)
            track
        } catch (_: Exception) {
            null
        }
    }

    data class Note(val f0: Double, val f1: Double, val ms: Int)
    /** fadeIn / fadeOut in samples at 48 kHz (same numbers as the web). */
    data class Shape(val notes: List<Note>, val gain: Double, val fadeIn: Int, val fadeOut: Int) {
        val ms: Int get() = notes.sumOf { it.ms }
    }

    companion object {
        const val HIGH_FREQ = 880
        const val LOW_FREQ = 440
        const val DURATION_MS = 300   // the old single length (kept for reference; the shapes below are used)
        const val SAMPLE_RATE = 48000
        val SHAPES = mapOf(
            "high" to Shape(listOf(Note(880.0, 1320.0, 180)), 0.25, 240, 480),
            "low" to Shape(listOf(Note(440.0, 294.0, 420)), 0.2, 960, 9600),
            "confirm" to Shape(listOf(Note(523.0, 523.0, 90), Note(784.0, 784.0, 130)), 0.13, 240, 1200),
        )

        /** Pure: the samples for a shape (unit-tested: length, rising / falling pitch). */
        fun pcm(shape: Shape): ShortArray {
            val n = SAMPLE_RATE * shape.ms / 1000
            val out = ShortArray(n)
            var i = 0
            var phase = 0.0
            for (note in shape.notes) {
                val m = SAMPLE_RATE * note.ms / 1000
                var k = 0
                while (k < m && i < n) {
                    val f = note.f0 + (note.f1 - note.f0) * (k.toDouble() / m)
                    phase += 2.0 * PI * f / SAMPLE_RATE
                    val env = minOf(1.0, k.toDouble() / shape.fadeIn, (m - k).toDouble() / minOf(shape.fadeOut, m))
                    out[i] = (sin(phase) * env * shape.gain * 32767).toInt().toShort()
                    k++; i++
                }
            }
            return out
        }
    }
}
