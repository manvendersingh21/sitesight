package com.sitesight.hybrid.voice

import android.content.Context
import android.media.AudioAttributes
import android.media.AudioManager
import android.media.Ringtone
import android.media.RingtoneManager
import android.media.ToneGenerator
import android.os.Build
import kotlinx.coroutines.delay

object CallTones {
    private const val RING_ON_MS = 2_000L
    private const val RING_GAP_MS = 1_000L

    private var ringback: ToneGenerator? = null
    private var ringtone: Ringtone? = null

    suspend fun playRingback(rings: Int = 2) {
        val generator = runCatching { ToneGenerator(AudioManager.STREAM_VOICE_CALL, 70) }.getOrNull()
        ringback = generator
        try {
            repeat(rings) { index ->
                generator?.startTone(ToneGenerator.TONE_SUP_RINGTONE)
                delay(RING_ON_MS)
                generator?.stopTone()
                if (index < rings - 1) delay(RING_GAP_MS)
            }
        } finally {
            stopRingback()
        }
    }

    fun stopRingback() {
        val generator = ringback ?: return
        ringback = null
        runCatching { generator.stopTone() }
        runCatching { generator.release() }
    }

    fun startRingtone(context: Context) {
        if (ringtone?.isPlaying == true) return
        val uri = RingtoneManager.getActualDefaultRingtoneUri(context, RingtoneManager.TYPE_RINGTONE)
            ?: RingtoneManager.getDefaultUri(RingtoneManager.TYPE_RINGTONE)
            ?: return
        val tone = RingtoneManager.getRingtone(context.applicationContext, uri) ?: return
        runCatching {
            tone.audioAttributes = AudioAttributes.Builder()
                .setUsage(AudioAttributes.USAGE_NOTIFICATION_RINGTONE)
                .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
                .build()
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
                tone.isLooping = true
            }
            tone.play()
        }
        ringtone = tone
    }

    fun stopRingtone() {
        val tone = ringtone ?: return
        ringtone = null
        runCatching { tone.stop() }
    }
}
