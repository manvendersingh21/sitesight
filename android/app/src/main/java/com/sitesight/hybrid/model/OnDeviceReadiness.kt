package com.sitesight.hybrid.model

import java.util.Locale

enum class OnDeviceModelPhase {
    CHECKING,
    AVAILABLE,
    DOWNLOADABLE,
    DOWNLOADING,
    UNAVAILABLE,
}

data class OnDeviceReadiness(
    val phase: OnDeviceModelPhase = OnDeviceModelPhase.CHECKING,
    val bytesDownloaded: Long = 0L,
    val bytesToDownload: Long = 0L,
    val reason: String? = null,
) {
    val percent: Int?
        get() = if (phase == OnDeviceModelPhase.DOWNLOADING && bytesToDownload > 0L) {
            ((bytesDownloaded.coerceAtLeast(0L) * 100L) / bytesToDownload).coerceIn(0L, 100L).toInt()
        } else {
            null
        }

    val usesCloudFallback: Boolean
        get() = phase != OnDeviceModelPhase.AVAILABLE

    val label: String
        get() = when (phase) {
            OnDeviceModelPhase.CHECKING -> "On-device Gemini Nano: checking AICore"
            OnDeviceModelPhase.AVAILABLE -> "On-device Gemini Nano: available"
            OnDeviceModelPhase.DOWNLOADABLE -> "On-device Gemini Nano: downloadable — using Cloud Gemini"
            OnDeviceModelPhase.DOWNLOADING -> {
                val progress = percent?.let { " $it%" }
                    ?: if (bytesDownloaded > 0L) " ${megabytes(bytesDownloaded)}" else ""
                "On-device Gemini Nano: downloading$progress — using Cloud Gemini"
            }
            OnDeviceModelPhase.UNAVAILABLE -> {
                val detail = reason?.takeIf { it.isNotBlank() }?.let { " ($it)" }.orEmpty()
                "On-device Gemini Nano: unavailable$detail — using Cloud Gemini"
            }
        }

    companion object {
        fun unavailable(reason: String?): OnDeviceReadiness =
            OnDeviceReadiness(phase = OnDeviceModelPhase.UNAVAILABLE, reason = reason?.trim()?.take(160))

        private fun megabytes(bytes: Long): String =
            String.format(Locale.US, "%.1f MB", bytes.coerceAtLeast(0L) / (1024.0 * 1024.0))
    }
}
