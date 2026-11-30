package com.sitesight.hybrid.voice

import android.content.Context
import android.media.AudioManager
import android.net.ConnectivityManager
import android.net.NetworkCapabilities
import com.google.firebase.Firebase
import com.google.firebase.ai.ai
import com.google.firebase.ai.type.AudioTranscriptionConfig
import com.google.firebase.ai.type.GenerativeBackend
import com.google.firebase.ai.type.InlineData
import com.google.firebase.ai.type.LiveSession
import com.google.firebase.ai.type.PublicPreviewAPI
import com.google.firebase.ai.type.ResponseModality
import com.google.firebase.ai.type.SpeechConfig
import com.google.firebase.ai.type.Transcription
import com.google.firebase.ai.type.Voice
import com.google.firebase.ai.type.content
import com.google.firebase.ai.type.liveAudioConversationConfig
import com.google.firebase.ai.type.liveGenerationConfig
import com.google.firebase.remoteconfig.remoteConfig
import com.sitesight.hybrid.SiteSightApp
import com.sitesight.hybrid.ai.isAppCheckRejection
import com.sitesight.hybrid.model.ServiceTrade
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
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch

enum class LiveCoachStatus { CONNECTING, LIVE, ERROR, ENDED }

data class CoachLine(val speaker: String, val text: String)

data class LiveCoachUiState(
    val status: LiveCoachStatus = LiveCoachStatus.CONNECTING,
    val lines: List<CoachLine> = emptyList(),
    val notice: String? = null,
    val muted: Boolean = false,
)

object LiveCoachText {
    fun instruction(trade: ServiceTrade, jobContext: String): String =
        "You are SiteSight Tech Coach, a senior ${trade.displayLabel.lowercase()} technician coaching a contractor live on a job. " +
            "You can see their phone camera and hear them. Speak in short, clear steps. Safety first: lockout/tagout, gas, live voltage, water shutoff. " +
            "Ask them to point the camera at specific parts, labels or meter readings when that helps. Never invent readings or part numbers you cannot see. " +
            (if (jobContext.isBlank()) "" else "Job notes from the contractor: ${jobContext.take(600)}")

    const val OPENING_CUE =
        "Introduce yourself in one short sentence as the contractor's live coach, then ask what they are working on and to show you the equipment."
}

/** True when the device currently has a network that can reach the internet. */
fun isNetworkOnline(context: Context): Boolean {
    val manager = context.getSystemService(ConnectivityManager::class.java) ?: return false
    val capabilities = manager.getNetworkCapabilities(manager.activeNetwork) ?: return false
    return capabilities.hasCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET)
}

/**
 * Live voice + camera coaching: a Gemini Live session (voice in, Gemini voice out, transcription)
 * that also receives about one camera JPEG per second through `sendVideoRealtime`.
 * Separate from [GeminiLiveVoiceManager] so the AI receptionist call flow is untouched.
 */
class LiveCoachSession(context: Context) {
    private val appContext = context.applicationContext
    private val audioManager = appContext.getSystemService(AudioManager::class.java)
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.Main.immediate)
    private val _state = MutableStateFlow(LiveCoachUiState())
    val state: StateFlow<LiveCoachUiState> = _state.asStateFlow()

    @OptIn(PublicPreviewAPI::class)
    private var session: LiveSession? = null
    private val callerBuffer = StringBuilder()
    private val coachBuffer = StringBuilder()
    private var flushJob: Job? = null
    private var micWasMuted = false

    @OptIn(PublicPreviewAPI::class)
    fun start(instruction: String) {
        micWasMuted = audioManager?.isMicrophoneMute == true
        scope.launch {
            try {
                val modelName = remoteString(SiteSightApp.RC_LIVE_VOICE_MODEL, "gemini-2.5-flash-native-audio-preview-12-2025")
                val voiceName = remoteString(SiteSightApp.RC_LIVE_VOICE_NAME, "Aoede")
                val liveModel = Firebase.ai(backend = GenerativeBackend.googleAI()).liveModel(
                    modelName = modelName,
                    generationConfig = liveGenerationConfig {
                        responseModality = ResponseModality.AUDIO
                        speechConfig = SpeechConfig(voice = Voice(voiceName))
                        inputAudioTranscription = AudioTranscriptionConfig()
                        outputAudioTranscription = AudioTranscriptionConfig()
                    },
                    systemInstruction = content { text(instruction) },
                )
                val live = liveModel.connect()
                session = live
                _state.update { it.copy(status = LiveCoachStatus.LIVE, notice = null) }
                scope.launch {
                    try {
                        live.startAudioConversation(
                            liveAudioConversationConfig {
                                transcriptHandler = { input: Transcription?, output: Transcription? ->
                                    onTranscription(input?.text, output?.text)
                                }
                            },
                        )
                    } catch (t: Throwable) {
                        if (t is CancellationException) throw t
                        _state.update {
                            it.copy(status = LiveCoachStatus.ERROR, notice = "Microphone or audio failed: ${t.message?.take(120) ?: t::class.java.simpleName}")
                        }
                    }
                }
                delay(OPENING_CUE_DELAY_MS)
                live.send(LiveCoachText.OPENING_CUE, true)
            } catch (t: Throwable) {
                if (t is CancellationException) throw t
                val reason = if (t.isAppCheckRejection()) {
                    "Gemini Live was blocked by Firebase App Check on this build."
                } else {
                    t.message?.take(120) ?: t::class.java.simpleName
                }
                _state.update { it.copy(status = LiveCoachStatus.ERROR, notice = "Live coach couldn't connect: $reason") }
            }
        }
    }

    /** Sends one camera frame (JPEG) so Gemini can see what the contractor sees. */
    @OptIn(PublicPreviewAPI::class)
    fun sendFrame(jpeg: ByteArray) {
        val live = session ?: return
        if (_state.value.status != LiveCoachStatus.LIVE) return
        scope.launch {
            runCatching { live.sendVideoRealtime(InlineData(jpeg, "image/jpeg")) }
        }
    }

    /** Mutes the microphone without ending the session (the coach can still speak). */
    fun setMuted(muted: Boolean) {
        runCatching { audioManager?.isMicrophoneMute = muted }
        _state.update { it.copy(muted = muted) }
    }

    fun setNotice(notice: String?) {
        _state.update { it.copy(notice = notice) }
    }

    @OptIn(PublicPreviewAPI::class)
    fun stop() {
        flushTranscripts()
        runCatching { audioManager?.isMicrophoneMute = micWasMuted }
        val live = session
        session = null
        _state.update { it.copy(status = LiveCoachStatus.ENDED) }
        scope.launch {
            runCatching { live?.stopAudioConversation() }
            runCatching { live?.close() }
            scope.cancel()
        }
    }

    private fun remoteString(key: String, fallback: String): String =
        runCatching { Firebase.remoteConfig.getString(key) }.getOrDefault("").ifBlank { fallback }

    private fun onTranscription(input: String?, output: String?) {
        scope.launch {
            if (!input.isNullOrEmpty()) {
                if (coachBuffer.isNotEmpty()) flushCoach()
                callerBuffer.append(input)
            }
            if (!output.isNullOrEmpty()) {
                if (callerBuffer.isNotEmpty()) flushCaller()
                coachBuffer.append(output)
            }
            flushJob?.cancel()
            flushJob = scope.launch {
                delay(TRANSCRIPT_QUIET_MS)
                flushTranscripts()
            }
        }
    }

    private fun flushTranscripts() {
        flushJob?.cancel()
        flushJob = null
        flushCaller()
        flushCoach()
    }

    private fun flushCaller() {
        val text = callerBuffer.toString().replace(Regex("\\s+"), " ").trim()
        callerBuffer.clear()
        if (text.isNotEmpty()) appendLine(CoachLine("You", text))
    }

    private fun flushCoach() {
        val text = coachBuffer.toString().replace(Regex("\\s+"), " ").trim()
        coachBuffer.clear()
        if (text.isNotEmpty()) appendLine(CoachLine("Coach", text))
    }

    private fun appendLine(line: CoachLine) {
        _state.update { it.copy(lines = (it.lines + line).takeLast(MAX_LINES)) }
    }

    companion object {
        private const val TRANSCRIPT_QUIET_MS = 1_400L
        private const val MAX_LINES = 40
        private const val OPENING_CUE_DELAY_MS = 400L
    }
}
