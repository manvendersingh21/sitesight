package com.sitesight.hybrid.voice

import android.content.Context
import android.media.AudioManager
import com.sitesight.hybrid.data.ClientFlowStore
import com.sitesight.hybrid.data.FirestoreRepository
import com.sitesight.hybrid.data.IceCandidateWire
import com.sitesight.hybrid.model.CallStatus
import com.sitesight.hybrid.model.ContractorCalendar
import com.sitesight.hybrid.model.LiveCallItem
import com.sitesight.hybrid.model.shortRandomSuffix
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.catch
import kotlinx.coroutines.flow.filterNotNull
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import kotlinx.coroutines.suspendCancellableCoroutine
import kotlinx.coroutines.withTimeoutOrNull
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
import java.time.Instant
import kotlin.coroutines.resume
import kotlin.coroutines.resumeWithException

enum class DirectCallPhase { OUTGOING, INCOMING, CONNECTING, CONNECTED, NO_ANSWER, ENDED }

data class DirectCallUi(
    val call: LiveCallItem,
    val phase: DirectCallPhase,
    val iAmCaller: Boolean,
    val peerName: String,
    val muted: Boolean = false,
    val error: String? = null,
    val connectedAtMs: Long? = null,
)

private class RtcEngine(context: Context) {
    private val appContext = context.applicationContext
    private var factory: PeerConnectionFactory? = null
    private var peer: PeerConnection? = null
    private var audioSource: AudioSource? = null
    private var audioTrack: AudioTrack? = null
    private var remoteDescriptionSet = false
    private val pendingRemote = mutableListOf<IceCandidateWire>()

    private fun factory(): PeerConnectionFactory {
        factory?.let { return it }
        if (!initialized) {
            PeerConnectionFactory.initialize(
                PeerConnectionFactory.InitializationOptions.builder(appContext).createInitializationOptions(),
            )
            initialized = true
        }
        val adm = JavaAudioDeviceModule.builder(appContext)
            .setUseHardwareAcousticEchoCanceler(true)
            .setUseHardwareNoiseSuppressor(true)
            .createAudioDeviceModule()
        val created = PeerConnectionFactory.builder().setAudioDeviceModule(adm).createPeerConnectionFactory()
        factory = created
        return created
    }

    fun open(onIce: (IceCandidate) -> Unit, onConnection: (PeerConnection.PeerConnectionState) -> Unit) {
        close()
        val f = factory()
        val servers = listOf(PeerConnection.IceServer.builder(STUN_SERVERS).createIceServer())
        val config = PeerConnection.RTCConfiguration(servers).apply {
            sdpSemantics = PeerConnection.SdpSemantics.UNIFIED_PLAN
        }
        val connection = f.createPeerConnection(
            config,
            object : PeerConnection.Observer {
                override fun onSignalingChange(state: PeerConnection.SignalingState?) {}
                override fun onIceConnectionChange(state: PeerConnection.IceConnectionState?) {}
                override fun onIceConnectionReceivingChange(receiving: Boolean) {}
                override fun onIceGatheringChange(state: PeerConnection.IceGatheringState?) {}
                override fun onIceCandidate(candidate: IceCandidate?) {
                    if (candidate != null) onIce(candidate)
                }
                override fun onIceCandidatesRemoved(candidates: Array<out IceCandidate>?) {}
                override fun onAddStream(stream: MediaStream?) {}
                override fun onRemoveStream(stream: MediaStream?) {}
                override fun onDataChannel(channel: DataChannel?) {}
                override fun onRenegotiationNeeded() {}
                override fun onAddTrack(receiver: RtpReceiver?, streams: Array<out MediaStream>?) {}
                override fun onConnectionChange(newState: PeerConnection.PeerConnectionState?) {
                    if (newState != null) onConnection(newState)
                }
            },
        ) ?: throw IllegalStateException("Couldn't start the audio connection.")
        val source = f.createAudioSource(MediaConstraints())
        val track = f.createAudioTrack("sitesight_audio", source)
        connection.addTrack(track, listOf("sitesight_stream"))
        peer = connection
        audioSource = source
        audioTrack = track
    }

    private fun audioConstraints(): MediaConstraints = MediaConstraints().apply {
        mandatory.add(MediaConstraints.KeyValuePair("OfferToReceiveAudio", "true"))
    }

    private suspend fun create(offer: Boolean): SessionDescription {
        val connection = peer ?: throw IllegalStateException("No audio connection.")
        return suspendCancellableCoroutine { cont ->
            val observer = object : SdpObserver {
                override fun onCreateSuccess(description: SessionDescription?) {
                    if (description != null) cont.resume(description) else cont.resumeWithException(IllegalStateException("Empty session description."))
                }
                override fun onSetSuccess() {}
                override fun onCreateFailure(error: String?) {
                    cont.resumeWithException(IllegalStateException(error ?: "Couldn't create the call offer."))
                }
                override fun onSetFailure(error: String?) {}
            }
            if (offer) connection.createOffer(observer, audioConstraints()) else connection.createAnswer(observer, audioConstraints())
        }
    }

    private suspend fun apply(description: SessionDescription, local: Boolean) {
        val connection = peer ?: throw IllegalStateException("No audio connection.")
        suspendCancellableCoroutine<Unit> { cont ->
            val observer = object : SdpObserver {
                override fun onCreateSuccess(description: SessionDescription?) {}
                override fun onSetSuccess() {
                    cont.resume(Unit)
                }
                override fun onCreateFailure(error: String?) {}
                override fun onSetFailure(error: String?) {
                    cont.resumeWithException(IllegalStateException(error ?: "Couldn't apply the call description."))
                }
            }
            if (local) connection.setLocalDescription(observer, description) else connection.setRemoteDescription(observer, description)
        }
    }

    suspend fun createOffer(): String {
        val offer = create(offer = true)
        apply(offer, local = true)
        return offer.description
    }

    private fun markRemoteSet() {
        remoteDescriptionSet = true
        val queued = pendingRemote.toList()
        pendingRemote.clear()
        queued.forEach(::addRemoteCandidate)
    }

    suspend fun acceptOffer(sdp: String): String {
        apply(SessionDescription(SessionDescription.Type.OFFER, sdp), local = false)
        markRemoteSet()
        val answer = create(offer = false)
        apply(answer, local = true)
        return answer.description
    }

    suspend fun applyAnswer(sdp: String) {
        apply(SessionDescription(SessionDescription.Type.ANSWER, sdp), local = false)
        markRemoteSet()
    }

    fun addRemoteCandidate(wire: IceCandidateWire) {
        if (!remoteDescriptionSet) {
            pendingRemote += wire
            return
        }
        peer?.addIceCandidate(IceCandidate(wire.sdpMid ?: "", wire.sdpMLineIndex ?: 0, wire.candidate))
    }

    fun setMuted(muted: Boolean) {
        audioTrack?.setEnabled(!muted)
    }

    fun close() {
        remoteDescriptionSet = false
        pendingRemote.clear()
        runCatching { peer?.close() }
        runCatching { peer?.dispose() }
        peer = null
        runCatching { audioTrack?.dispose() }
        audioTrack = null
        runCatching { audioSource?.dispose() }
        audioSource = null
    }

    companion object {
        private var initialized = false
        val STUN_SERVERS = listOf("stun:stun.l.google.com:19302", "stun:stun1.l.google.com:19302")
    }
}

class DirectCallController(
    context: Context,
    private val repository: FirestoreRepository,
    private val store: ClientFlowStore,
    private val scope: CoroutineScope,
    private val onMissed: (LiveCallItem, iAmCaller: Boolean) -> Unit,
) {
    private val appContext = context.applicationContext
    private val engine = RtcEngine(appContext)
    private val audioManager = appContext.getSystemService(Context.AUDIO_SERVICE) as? AudioManager
    private val _state = MutableStateFlow<DirectCallUi?>(null)
    val state: StateFlow<DirectCallUi?> = _state.asStateFlow()
    private var sessionJob: Job? = null

    val isBusy: Boolean get() = _state.value?.let { it.phase != DirectCallPhase.ENDED && it.phase != DirectCallPhase.NO_ANSWER } == true

    private fun now(): String = ContractorCalendar.wireTimestamp(Instant.now())

    private fun candidateWire(callId: String, from: String, candidate: IceCandidate) = IceCandidateWire(
        id = "${from}_${System.currentTimeMillis()}_${shortRandomSuffix()}",
        from = from,
        candidate = candidate.sdp,
        sdpMid = candidate.sdpMid,
        sdpMLineIndex = candidate.sdpMLineIndex,
    )

    private fun fail(message: String) {
        _state.update { it?.copy(error = message, phase = DirectCallPhase.ENDED) }
        teardown()
    }

    private fun startAudio() {
        runCatching {
            audioManager?.mode = AudioManager.MODE_IN_COMMUNICATION
            @Suppress("DEPRECATION")
            audioManager?.isSpeakerphoneOn = true
        }
    }

    private fun stopAudio() {
        runCatching {
            @Suppress("DEPRECATION")
            audioManager?.isSpeakerphoneOn = false
            audioManager?.mode = AudioManager.MODE_NORMAL
        }
    }

    private fun onConnection(state: PeerConnection.PeerConnectionState) {
        scope.launch { applyConnectionState(state) }
    }

    private fun applyConnectionState(state: PeerConnection.PeerConnectionState) {
        when (state) {
            PeerConnection.PeerConnectionState.CONNECTED -> _state.update {
                it?.copy(phase = DirectCallPhase.CONNECTED, connectedAtMs = it.connectedAtMs ?: System.currentTimeMillis())
            }
            PeerConnection.PeerConnectionState.FAILED -> fail("The call connection dropped.")
            else -> Unit
        }
    }

    private fun watchCall(callId: String, iAmCaller: Boolean) {
        scope.launch {
            var answerApplied = false
            store.observeCall(callId)
                .catch { }
                .collect { remote ->
                    val current = _state.value ?: return@collect
                    if (remote == null || current.call.id != callId) return@collect
                    if (iAmCaller && !answerApplied && remote.rtcAnswerSdp != null) {
                        answerApplied = true
                        runCatching { engine.applyAnswer(remote.rtcAnswerSdp) }
                            .onFailure { err -> if (err is CancellationException) throw err else fail(err.message ?: "Call setup failed.") }
                        _state.update { it?.copy(phase = if (it.phase == DirectCallPhase.CONNECTED) it.phase else DirectCallPhase.CONNECTING) }
                    }
                    if (CallStatus.isFinished(remote.status) && current.phase != DirectCallPhase.NO_ANSWER) {
                        _state.update { it?.copy(phase = DirectCallPhase.ENDED) }
                        teardown()
                    }
                }
        }.also { job -> sessionJobs += job }
        scope.launch {
            store.observeIceCandidates(callId, if (iAmCaller) "callee" else "caller")
                .catch { }
                .collect { candidates -> candidates.forEach(engine::addRemoteCandidate) }
        }.also { job -> sessionJobs += job }
    }

    private val sessionJobs = mutableListOf<Job>()

    fun startOutgoing(call: LiveCallItem, peerName: String) {
        if (isBusy) return
        _state.value = DirectCallUi(call = call, phase = DirectCallPhase.OUTGOING, iAmCaller = true, peerName = peerName)
        sessionJob = scope.launch {
            try {
                repository.publishContractorCall(call)
                startAudio()
                engine.open(
                    onIce = { candidate -> scope.launch { runCatching { store.addIceCandidate(call.id, candidateWire(call.id, "caller", candidate)) } } },
                    onConnection = ::onConnection,
                )
                val offer = engine.createOffer()
                repository.mergeCall(call, mapOf("rtc_offer" to mapOf("type" to "offer", "sdp" to offer)))
                watchCall(call.id, iAmCaller = true)
                delay(NO_ANSWER_MS)
                val phase = _state.value?.phase
                if (_state.value?.call?.id == call.id && phase == DirectCallPhase.OUTGOING) {
                    runCatching { repository.mergeCall(call, mapOf("status" to CallStatus.MISSED, "ended_at" to now())) }
                    _state.update { it?.copy(phase = DirectCallPhase.NO_ANSWER) }
                    onMissed(call, true)
                    teardown()
                }
            } catch (t: Throwable) {
                if (t is CancellationException) throw t
                fail(t.message ?: "Couldn't place the call.")
            }
        }
    }

    fun showIncoming(call: LiveCallItem, peerName: String) {
        if (isBusy) return
        _state.value = DirectCallUi(call = call, phase = DirectCallPhase.INCOMING, iAmCaller = false, peerName = peerName)
    }

    fun answer() {
        val current = _state.value ?: return
        if (current.phase != DirectCallPhase.INCOMING) return
        val call = current.call
        _state.update { it?.copy(phase = DirectCallPhase.CONNECTING) }
        sessionJob = scope.launch {
            try {
                val offerSdp = call.rtcOfferSdp ?: withTimeoutOrNull(OFFER_WAIT_MS) {
                    store.observeCall(call.id).filterNotNull().first { it.rtcOfferSdp != null }.rtcOfferSdp
                } ?: throw IllegalStateException("The caller hung up.")
                startAudio()
                engine.open(
                    onIce = { candidate -> scope.launch { runCatching { store.addIceCandidate(call.id, candidateWire(call.id, "callee", candidate)) } } },
                    onConnection = ::onConnection,
                )
                watchCall(call.id, iAmCaller = false)
                val answer = engine.acceptOffer(offerSdp)
                repository.mergeCall(
                    call,
                    mapOf("rtc_answer" to mapOf("type" to "answer", "sdp" to answer), "status" to CallStatus.CONNECTED),
                )
            } catch (t: Throwable) {
                if (t is CancellationException) throw t
                fail(t.message ?: "Couldn't answer the call.")
            }
        }
    }

    fun hangUp() {
        val current = _state.value ?: return
        if (current.phase != DirectCallPhase.ENDED && current.phase != DirectCallPhase.NO_ANSWER) {
            scope.launch {
                runCatching { repository.mergeCall(current.call, mapOf("status" to CallStatus.ENDED, "ended_at" to now())) }
            }
        }
        _state.value = null
        teardown()
    }

    fun dismiss() {
        _state.value = null
        teardown()
    }

    fun toggleMute() {
        val next = !(_state.value?.muted ?: false)
        engine.setMuted(next)
        _state.update { it?.copy(muted = next) }
    }

    private fun teardown() {
        sessionJob?.cancel()
        sessionJob = null
        sessionJobs.forEach { it.cancel() }
        sessionJobs.clear()
        engine.close()
        stopAudio()
    }

    fun release() {
        teardown()
        _state.value = null
    }

    companion object {
        const val NO_ANSWER_MS = 25_000L
        private const val OFFER_WAIT_MS = 10_000L
    }
}
