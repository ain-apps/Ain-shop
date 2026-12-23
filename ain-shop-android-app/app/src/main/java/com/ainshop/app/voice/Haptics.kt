package com.ainshop.app.voice

import android.content.Context
import android.os.Build
import android.os.VibrationEffect
import android.os.Vibrator
import android.os.VibratorManager

// AIN Shop — one short buzz on the start tap (same as the iPhone build 130:
// a tap vibrates at once, then the beep, then the greeting). Uses the
// VIBRATE permission already in the manifest. Silent on phones without a
// vibrator; never throws.
object Haptics {
    fun tap(context: Context) {
        try {
            val vib: Vibrator? = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
                (context.getSystemService(Context.VIBRATOR_MANAGER_SERVICE) as? VibratorManager)?.defaultVibrator
            } else {
                @Suppress("DEPRECATION")
                context.getSystemService(Context.VIBRATOR_SERVICE) as? Vibrator
            }
            if (vib == null || !vib.hasVibrator()) return
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                vib.vibrate(VibrationEffect.createOneShot(40, VibrationEffect.DEFAULT_AMPLITUDE))
            } else {
                @Suppress("DEPRECATION")
                vib.vibrate(40)
            }
        } catch (_: Exception) {
        }
    }

    /** A buzz pattern: on, off, on… in milliseconds (LiveCues table). Silent without a vibrator.
     *  amplitude 1..255 makes a SOFT buzz (listening stop) where the phone supports it; -1 = default. */
    fun pattern(context: Context, onOff: List<Long>, amplitude: Int = -1) {
        if (onOff.isEmpty()) return
        try {
            val vib: Vibrator? = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
                (context.getSystemService(Context.VIBRATOR_MANAGER_SERVICE) as? VibratorManager)?.defaultVibrator
            } else {
                @Suppress("DEPRECATION")
                context.getSystemService(Context.VIBRATOR_SERVICE) as? Vibrator
            }
            if (vib == null || !vib.hasVibrator()) return
            val timings = LongArray(onOff.size + 1)
            for (i in onOff.indices) timings[i + 1] = onOff[i]
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                if (amplitude in 1..255 && vib.hasAmplitudeControl()) {
                    val amps = IntArray(timings.size) { i -> if (i % 2 == 1) amplitude else 0 }
                    vib.vibrate(VibrationEffect.createWaveform(timings, amps, -1))
                } else vib.vibrate(VibrationEffect.createWaveform(timings, -1))
            } else {
                @Suppress("DEPRECATION")
                vib.vibrate(timings, -1)
            }
        } catch (_: Exception) {
        }
    }
}
