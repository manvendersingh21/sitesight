package com.sitesight.hybrid.voice

import android.content.Context
import android.media.AudioAttributes
import android.media.AudioFormat
import android.media.AudioTrack
import android.speech.tts.TextToSpeech
import android.speech.tts.UtteranceProgressListener
import com.google.firebase.Firebase
import com.google.firebase.ai.ai
import com.google.firebase.ai.type.GenerativeBackend
import com.google.firebase.ai.type.InlineDataPart
import com.google.firebase.ai.type.PublicPreviewAPI
import com.google.firebase.ai.type.ResponseModality
import com.google.firebase.ai.type.SpeechConfig
import com.google.firebase.ai.type.Voice
import com.google.firebase.ai.type.generationConfig
import com.google.firebase.remoteconfig.remoteConfig
import com.sitesight.hybrid.SiteSightApp
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import java.util.Locale

sealed interface VoiceReaderStatus {
    data object Idle : VoiceReaderStatus
    data object Preparing : VoiceReaderStatus
    data object SpeakingGemini : VoiceReaderStatus
    data class SpeakingDevice(val reason: String) : VoiceReaderStatus

    val isSpeaking: Boolean get() = this != Idle

    val label: String
        get() = when (this) {
            Idle -> "Reads the answer in a Gemini voice"
            Preparing -> "Getting Gemini voice…"
            SpeakingGemini -> "Speaking · Gemini voice (cloud)"
            is SpeakingDevice -> "Speaking · device voice ($reason)"
        }
}

/**
 * Reads repair guidance aloud with a Gemini text-to-speech voice (Firebase AI Logic,
 * `responseModalities = AUDIO`), falling back to the device voice offline or on error.
 */
class GeminiVoiceReader(context: Context) {
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.Main.immediate)
    private val _status = MutableStateFlow<VoiceReaderStatus>(VoiceReaderStatus.Idle)
    val status: StateFlow<VoiceReaderStatus> = _status.asStateFlow()

    private var job: Job? = null
    private var track: AudioTrack? = null
    private var deviceVoiceReady = false
    private val deviceVoice: TextToSpeech = TextToSpeech(context.applicationContext) { result ->
        deviceVoiceReady = result == TextToSpeech.SUCCESS
    }

    init {
        deviceVoice.setOnUtteranceProgressListener(
            object : UtteranceProgressListener() {
                override fun onStart(utteranceId: String?) {}
                override fun onDone(utteranceId: String?) {
                    scope.launch { if (_status.value is VoiceReaderStatus.SpeakingDevice) _status.value = VoiceReaderStatus.Idle }
                }
                @Deprecated("Required override of a deprecated platform callback")
                override fun onError(utteranceId: String?) {
                    scope.launch { _status.value = VoiceReaderStatus.Idle }
                }
            },
        )
    }

    fun speak(text: String, isOnline: Boolean) {
        stop()
        val script = text.trim().take(MAX_CHARS)
        if (script.isEmpty()) return
        if (!isOnline) {
            speakOnDevice(script, "offline")
            return
        }
        _status.value = VoiceReaderStatus.Preparing
        job = scope.launch {
            try {
                val pcm = synthesize(script)
                play(pcm)
                _status.value = VoiceReaderStatus.SpeakingGemini
                delay(pcm.size * 1_000L / (SAMPLE_RATE * BYTES_PER_SAMPLE))
                if (_status.value == VoiceReaderStatus.SpeakingGemini) _status.value = VoiceReaderStatus.Idle
            } catch (t: Throwable) {
                if (t is CancellationException) throw t
                speakOnDevice(script, t.message?.take(60) ?: "Gemini voice unavailable")
            }
        }
    }

    fun stop() {
        job?.cancel()
        job = null
        runCatching { track?.stop() }
        runCatching { track?.release() }
        track = null
        runCatching { deviceVoice.stop() }
        _status.value = VoiceReaderStatus.Idle
    }

    fun release() {
        stop()
        runCatching { deviceVoice.shutdown() }
        scope.cancel()
    }

    @OptIn(PublicPreviewAPI::class)
    private suspend fun synthesize(script: String): ByteArray {
        val voiceName = runCatching { Firebase.remoteConfig.getString(SiteSightApp.RC_LIVE_VOICE_NAME) }
            .getOrDefault("")
            .ifBlank { "Aoede" }
        val model = Firebase.ai(backend = GenerativeBackend.googleAI()).generativeModel(
            modelName = TTS_MODEL,
            generationConfig = generationConfig {
                responseModalities = listOf(ResponseModality.AUDIO)
                speechConfig = SpeechConfig(voice = Voice(voiceName))
            },
        )
        val response = model.generateContent(
            "Read these repair steps aloud clearly and calmly, like a senior technician guiding a colleague:\n$script",
        )
        val audio = response.candidates.firstOrNull()?.content?.parts
            ?.filterIsInstance<InlineDataPart>()
            ?.firstOrNull { it.mimeType.lowercase().startsWith("audio/") }
            ?: throw IllegalStateException("Gemini returned no audio")
        return audio.inlineData
    }

    /** Gemini TTS returns 24 kHz mono 16-bit little-endian PCM. */
    private suspend fun play(pcm: ByteArray) = withContext(Dispatchers.IO) {
        val audioTrack = AudioTrack.Builder()
            .setAudioAttributes(
                AudioAttributes.Builder()
                    .setUsage(AudioAttributes.USAGE_MEDIA)
                    .setContentType(AudioAttributes.CONTENT_TYPE_SPEECH)
                    .build(),
            )
            .setAudioFormat(
                AudioFormat.Builder()
                    .setEncoding(AudioFormat.ENCODING_PCM_16BIT)
                    .setSampleRate(SAMPLE_RATE)
                    .setChannelMask(AudioFormat.CHANNEL_OUT_MONO)
                    .build(),
            )
            .setTransferMode(AudioTrack.MODE_STATIC)
            .setBufferSizeInBytes(pcm.size)
            .build()
        audioTrack.write(pcm, 0, pcm.size)
        audioTrack.play()
        track = audioTrack
    }

    private fun speakOnDevice(script: String, reason: String) {
        if (deviceVoiceReady) {
            deviceVoice.language = Locale.US
            deviceVoice.speak(script, TextToSpeech.QUEUE_FLUSH, null, "sitesight_repair_steps")
            _status.value = VoiceReaderStatus.SpeakingDevice(reason)
        } else {
            _status.value = VoiceReaderStatus.Idle
        }
    }

    companion object {
        const val TTS_MODEL = "gemini-2.5-flash-preview-tts"
        private const val SAMPLE_RATE = 24_000
        private const val BYTES_PER_SAMPLE = 2
        private const val MAX_CHARS = 1_500
    }
}
