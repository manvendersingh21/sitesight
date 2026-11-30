@file:OptIn(PublicPreviewAPI::class)

package com.sitesight.hybrid.ai

import com.google.firebase.Firebase
import com.google.firebase.ai.DownloadStatus
import com.google.firebase.ai.InferenceMode
import com.google.firebase.ai.OnDeviceConfig
import com.google.firebase.ai.OnDeviceExtension
import com.google.firebase.ai.OnDeviceModelStatus
import com.google.firebase.ai.ai
import com.google.firebase.ai.type.GenerativeBackend
import com.google.firebase.ai.type.PublicPreviewAPI
import com.sitesight.hybrid.model.OnDeviceModelPhase
import com.sitesight.hybrid.model.OnDeviceReadiness
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.launch
import java.util.concurrent.atomic.AtomicBoolean

object OnDeviceModelMonitor {
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.Default)
    private val started = AtomicBoolean(false)

    private val _state = MutableStateFlow(OnDeviceReadiness())
    val state: StateFlow<OnDeviceReadiness> = _state.asStateFlow()

    fun start() {
        if (!started.compareAndSet(false, true)) return
        scope.launch { checkAndDownload() }
    }

    private suspend fun checkAndDownload() {
        try {
            val extension = Firebase.ai(backend = GenerativeBackend.googleAI()).generativeModel(
                modelName = HybridAiService.DEFAULT_CLOUD_FAST_MODEL,
                onDeviceConfig = OnDeviceConfig(mode = InferenceMode.PREFER_ON_DEVICE),
            ).onDeviceExtension
            if (extension == null) {
                _state.value = OnDeviceReadiness.unavailable("on-device runtime not linked")
                return
            }
            val status = extension.checkStatus()
            when (status) {
                OnDeviceModelStatus.DOWNLOADABLE -> {
                    _state.value = OnDeviceReadiness(phase = OnDeviceModelPhase.DOWNLOADABLE)
                    download(extension)
                }
                OnDeviceModelStatus.DOWNLOADING -> {
                    _state.value = OnDeviceReadiness(phase = OnDeviceModelPhase.DOWNLOADING)
                    download(extension)
                }
                else -> _state.value = readinessFor(status)
            }
        } catch (t: Throwable) {
            if (t is CancellationException) throw t
            _state.value = OnDeviceReadiness.unavailable(t.message ?: t::class.java.simpleName)
        }
    }

    private suspend fun download(extension: OnDeviceExtension) {
        var bytesToDownload = 0L
        extension.download().collect { progress ->
            val next: OnDeviceReadiness? = when (progress) {
                is DownloadStatus.DownloadStarted -> {
                    bytesToDownload = progress.bytesToDownload
                    OnDeviceReadiness(
                        phase = OnDeviceModelPhase.DOWNLOADING,
                        bytesToDownload = bytesToDownload,
                    )
                }
                is DownloadStatus.DownloadInProgress -> OnDeviceReadiness(
                    phase = OnDeviceModelPhase.DOWNLOADING,
                    bytesDownloaded = progress.totalBytesDownloaded,
                    bytesToDownload = bytesToDownload,
                )
                is DownloadStatus.DownloadCompleted -> readinessFor(extension.checkStatus())
                is DownloadStatus.DownloadFailed -> OnDeviceReadiness.unavailable(
                    "download failed: ${progress.exception.message ?: progress.exception::class.java.simpleName}",
                )
                else -> null
            }
            if (next != null) _state.value = next
        }
        val settled = _state.value.phase
        if (settled == OnDeviceModelPhase.DOWNLOADING || settled == OnDeviceModelPhase.DOWNLOADABLE) {
            _state.value = readinessFor(extension.checkStatus())
        }
    }

    private fun readinessFor(status: OnDeviceModelStatus): OnDeviceReadiness = when (status) {
        OnDeviceModelStatus.AVAILABLE -> OnDeviceReadiness(phase = OnDeviceModelPhase.AVAILABLE)
        OnDeviceModelStatus.DOWNLOADABLE -> OnDeviceReadiness(phase = OnDeviceModelPhase.DOWNLOADABLE)
        OnDeviceModelStatus.DOWNLOADING -> OnDeviceReadiness(phase = OnDeviceModelPhase.DOWNLOADING)
        OnDeviceModelStatus.UNAVAILABLE -> OnDeviceReadiness.unavailable("AICore reports Gemini Nano is not supported on this device")
        else -> OnDeviceReadiness.unavailable("AICore status $status")
    }
}
