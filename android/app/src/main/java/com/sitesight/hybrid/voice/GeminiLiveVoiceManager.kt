package com.sitesight.hybrid.voice

import android.Manifest
import android.content.Context
import android.content.pm.PackageManager
import android.content.Intent
import android.os.Bundle
import android.speech.RecognitionListener
import android.speech.RecognizerIntent
import android.speech.SpeechRecognizer
import android.speech.tts.TextToSpeech
import androidx.core.content.ContextCompat
import com.google.firebase.Firebase
import com.google.firebase.ai.ai
import com.google.firebase.ai.type.AudioTranscriptionConfig
import com.google.firebase.ai.type.FunctionCallPart
import com.google.firebase.ai.type.GenerativeBackend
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
import com.sitesight.hybrid.ai.HybridAiException
import com.sitesight.hybrid.ai.HybridAiService
import com.sitesight.hybrid.ai.isAppCheckRejection
import com.sitesight.hybrid.model.FieldNoteOutput
import com.sitesight.hybrid.model.HybridModeOption
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import java.util.Locale

enum class LiveVoiceStatus {
    IDLE,
    CONNECTING,
    LIVE_GEMINI_AUDIO,
    OFFLINE_ON_DEVICE_VOICE,
    ERROR,
}

data class LiveVoiceUiState(
    val status: LiveVoiceStatus = LiveVoiceStatus.IDLE,
    val activeModel: String = "gemini-2.5-flash-native-audio-preview-12-2025",
    val activeVoice: String = "Aoede",
    val transcriptLog: List<String> = emptyList(),
    val structuredFieldNote: FieldNoteOutput? = null,
    val errorMessage: String? = null,
)

data class CallVoiceHooks(
    val systemInstruction: String,
    val onCallerText: (String) -> Unit,
    val onAiText: (String) -> Unit,
)

class GeminiLiveVoiceManager(
    private val context: Context,
    private val hybridAiService: HybridAiService,
    private val toolExecutor: LiveVoiceToolExecutor? = null,
    private val usageContractor: () -> String? = { null },
) {
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.Main.immediate)

    private val _state = MutableStateFlow(LiveVoiceUiState())
    val state: StateFlow<LiveVoiceUiState> = _state.asStateFlow()

    @OptIn(PublicPreviewAPI::class)
    private var liveSession: LiveSession? = null
    private var speechRecognizer: SpeechRecognizer? = null
    private var tts: TextToSpeech? = null
    private var ttsReady = false
    private var callHooks: CallVoiceHooks? = null
    private val callerBuffer = StringBuilder()
    private val aiBuffer = StringBuilder()
    private var flushJob: Job? = null

    val isLiveAudio: Boolean
        get() = _state.value.status == LiveVoiceStatus.LIVE_GEMINI_AUDIO

    fun startCallConversation(simulateDeadZone: Boolean, hooks: CallVoiceHooks) {
        callHooks = hooks
        startConversation(simulateDeadZone)
    }

    private fun flushTranscripts() {
        flushJob?.cancel()
        flushJob = null
        val hooks = callHooks
        val caller = callerBuffer.toString().trim()
        val ai = aiBuffer.toString().trim()
        callerBuffer.clear()
        aiBuffer.clear()
        if (hooks == null) return
        if (caller.isNotEmpty()) hooks.onCallerText(caller)
        if (ai.isNotEmpty()) hooks.onAiText(ai)
    }

    private fun onTranscription(input: String?, output: String?) {
        scope.launch {
            if (!input.isNullOrEmpty()) {
                if (aiBuffer.isNotEmpty()) {
                    val ai = aiBuffer.toString().trim()
                    aiBuffer.clear()
                    if (ai.isNotEmpty()) callHooks?.onAiText(ai)
                }
                callerBuffer.append(input)
            }
            if (!output.isNullOrEmpty()) {
                if (callerBuffer.isNotEmpty()) {
                    val caller = callerBuffer.toString().trim()
                    callerBuffer.clear()
                    if (caller.isNotEmpty()) callHooks?.onCallerText(caller)
                }
                aiBuffer.append(output)
            }
            flushJob?.cancel()
            flushJob = scope.launch {
                delay(TRANSCRIPT_QUIET_MS)
                flushTranscripts()
            }
        }
    }

    private fun onToolCall(name: String) {
        scope.launch {
            _state.update { it.copy(transcriptLog = it.transcriptLog + "Running Firestore tool: $name") }
        }
    }

    fun resumeCallListening() {
        if (callHooks == null || _state.value.status != LiveVoiceStatus.OFFLINE_ON_DEVICE_VOICE) return
        listenOnce()
    }

    init {
        tts = TextToSpeech(context.applicationContext) { status ->
            if (status == TextToSpeech.SUCCESS) {
                tts?.language = Locale.US
                ttsReady = true
            }
        }
    }

    private fun configuredVoiceModel(): String =
        runCatching { Firebase.remoteConfig.getString(SiteSightApp.RC_LIVE_VOICE_MODEL) }
            .getOrDefault("")
            .ifBlank { "gemini-2.5-flash-native-audio-preview-12-2025" }

    private fun configuredVoiceName(): String =
        runCatching { Firebase.remoteConfig.getString(SiteSightApp.RC_LIVE_VOICE_NAME) }
            .getOrDefault("")
            .ifBlank { "Aoede" }

    @OptIn(PublicPreviewAPI::class)
    fun startConversation(simulateDeadZone: Boolean) {
        val modelName = configuredVoiceModel()
        val voiceName = configuredVoiceName()
        _state.update {
            it.copy(
                status = LiveVoiceStatus.CONNECTING,
                activeModel = modelName,
                activeVoice = voiceName,
                errorMessage = null,
            )
        }

        if (simulateDeadZone) {
            startOfflineOnDeviceFallback("Offline mode: using on-device speech.")
            return
        }

        scope.launch {
            try {
                val hooks = callHooks
                val executor = toolExecutor.takeIf { hooks == null }
                val instruction = hooks?.systemInstruction
                    ?: ("You are SiteSight Live Dispatch, a concise field-service voice assistant for HVAC, plumbing, and electrical technicians. " +
                        "Confirm equipment, safety hazards, and parts needed in short spoken turns. " +
                        "Use your Firestore tools to create service requests, book visits, check truck stock, and log field notes.")
                val liveModel = Firebase.ai(backend = GenerativeBackend.googleAI()).liveModel(
                    modelName = modelName,
                    generationConfig = liveGenerationConfig {
                        responseModality = ResponseModality.AUDIO
                        speechConfig = SpeechConfig(voice = Voice(voiceName))
                        inputAudioTranscription = AudioTranscriptionConfig()
                        outputAudioTranscription = AudioTranscriptionConfig()
                    },
                    tools = if (executor != null) LiveVoiceTools.tools() else null,
                    systemInstruction = content { text(instruction) },
                )
                val session = liveModel.connect()
                liveSession = session
                _state.update {
                    it.copy(
                        status = LiveVoiceStatus.LIVE_GEMINI_AUDIO,
                        transcriptLog = it.transcriptLog + "Connected to Google Gemini Live ($voiceName / $modelName). Speak now.",
                    )
                }
                session.startAudioConversation(
                    liveAudioConversationConfig {
                        transcriptHandler = { input: Transcription?, output: Transcription? ->
                            onTranscription(input?.text, output?.text)
                        }
                        if (executor != null) {
                            functionCallHandler = { call: FunctionCallPart ->
                                onToolCall(call.name)
                                executor.executeBlocking(call, usageContractor())
                            }
                        }
                    },
                )
            } catch (t: Throwable) {
                if (t is CancellationException) throw t
                val reason = if (t.isAppCheckRejection()) {
                    "Gemini Live was blocked by Firebase App Check on this build."
                } else {
                    "Gemini Live unavailable (${t.message?.take(80) ?: t::class.java.simpleName})."
                }
                startOfflineOnDeviceFallback("$reason Using on-device speech instead.")
            }
        }
    }

    fun startOfflineOnDeviceFallback(reason: String) {
        _state.update {
            it.copy(
                status = LiveVoiceStatus.OFFLINE_ON_DEVICE_VOICE,
                activeModel = "android-speech + gemini-nano",
                transcriptLog = it.transcriptLog + reason,
                errorMessage = null,
            )
        }

        if (!hasMicPermission()) {
            _state.update {
                it.copy(transcriptLog = it.transcriptLog + "Microphone permission is off. Allow it or type instead.")
            }
            return
        }

        if (!SpeechRecognizer.isRecognitionAvailable(context)) {
            _state.update {
                it.copy(
                    transcriptLog = it.transcriptLog + "Speech recognition isn't available on this device. Type instead.",
                )
            }
            return
        }

        listenOnce()
    }

    private fun listenOnce() {
        runCatching {
            speechRecognizer?.destroy()
            val recognizer = SpeechRecognizer.createSpeechRecognizer(context)
            speechRecognizer = recognizer
            recognizer.setRecognitionListener(
                object : RecognitionListener {
                    override fun onReadyForSpeech(params: Bundle?) {}
                    override fun onBeginningOfSpeech() {}
                    override fun onRmsChanged(rmsdB: Float) {}
                    override fun onBufferReceived(buffer: ByteArray?) {}
                    override fun onEndOfSpeech() {}
                    override fun onError(error: Int) {
                        val quiet = error == SpeechRecognizer.ERROR_NO_MATCH || error == SpeechRecognizer.ERROR_SPEECH_TIMEOUT
                        if (callHooks != null && quiet) {
                            scope.launch {
                                delay(300L)
                                if (callHooks != null) listenOnce()
                            }
                            return
                        }
                        val detail = if (error == SpeechRecognizer.ERROR_INSUFFICIENT_PERMISSIONS) {
                            "Microphone permission is off."
                        } else {
                            "Didn't catch that (code $error)."
                        }
                        _state.update {
                            it.copy(transcriptLog = it.transcriptLog + "$detail Tap the mic to retry or type instead.")
                        }
                    }

                    override fun onResults(results: Bundle?) {
                        val spoken = results
                            ?.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION)
                            ?.firstOrNull()
                            ?.trim()
                            .orEmpty()
                        if (spoken.isNotEmpty()) {
                            val hooks = callHooks
                            if (hooks != null) hooks.onCallerText(spoken) else processOfflineDictation(spoken)
                        }
                    }

                    override fun onPartialResults(partialResults: Bundle?) {}
                    override fun onEvent(eventType: Int, params: Bundle?) {}
                },
            )
            val intent = Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH).apply {
                putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM)
                putExtra(RecognizerIntent.EXTRA_LANGUAGE, Locale.getDefault())
                putExtra(RecognizerIntent.EXTRA_PARTIAL_RESULTS, false)
            }
            recognizer.startListening(intent)
        }.onFailure { err ->
            _state.update {
                it.copy(transcriptLog = it.transcriptLog + "Offline recognizer fallback: ${err.message}")
            }
        }
    }

    private fun hasMicPermission(): Boolean =
        ContextCompat.checkSelfPermission(context, Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED

    fun processOfflineDictation(spokenText: String) {
        scope.launch {
            _state.update {
                it.copy(
                    transcriptLog = it.transcriptLog + "Tech (offline): $spokenText",
                    errorMessage = null,
                )
            }
            try {
                val structured = hybridAiService.structureDeadZoneFieldNote(
                    rawDictation = spokenText,
                    mode = HybridModeOption.PREFER_ON_DEVICE,
                    simulateDeadZone = true,
                    usageContractorId = usageContractor(),
                )
                val reply = "Logged ${structured.trade.displayLabel} note for ${structured.equipment}. " +
                    "Parts: ${structured.partsNeeded.joinToString(", ")}."
                _state.update {
                    it.copy(
                        structuredFieldNote = structured,
                        transcriptLog = it.transcriptLog + "SiteSight (${structured.meta.source}): $reply",
                    )
                }
                if (ttsReady) {
                    tts?.speak(reply, TextToSpeech.QUEUE_FLUSH, null, "sitesight_offline_reply")
                }
            } catch (t: Throwable) {
                if (t is CancellationException) throw t
                val message = when (t) {
                    is HybridAiException -> "[${t.kind.name}] ${t.message}"
                    else -> t.message ?: "On-device Gemini Nano unavailable."
                }
                _state.update {
                    it.copy(
                        errorMessage = message,
                        transcriptLog = it.transcriptLog + "AICore error: $message",
                    )
                }
            }
        }
    }

    @OptIn(PublicPreviewAPI::class)
    fun stopConversation() {
        flushTranscripts()
        callHooks = null
        scope.launch {
            runCatching { liveSession?.stopAudioConversation() }
            runCatching { liveSession?.close() }
            liveSession = null
            runCatching { speechRecognizer?.stopListening() }
            runCatching { speechRecognizer?.destroy() }
            speechRecognizer = null
            runCatching { tts?.stop() }
            _state.update {
                it.copy(
                    status = LiveVoiceStatus.IDLE,
                    transcriptLog = it.transcriptLog + "Voice session ended.",
                )
            }
        }
    }

    companion object {
        private const val TRANSCRIPT_QUIET_MS = 1_400L
    }

    fun release() {
        stopConversation()
        runCatching { tts?.shutdown() }
        tts = null
        scope.cancel()
    }
}
