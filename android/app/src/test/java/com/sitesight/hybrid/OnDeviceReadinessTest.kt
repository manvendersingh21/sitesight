package com.sitesight.hybrid

import com.sitesight.hybrid.model.OnDeviceModelPhase
import com.sitesight.hybrid.model.OnDeviceReadiness
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class OnDeviceReadinessTest {

    @Test
    fun availableUsesOnDeviceWithoutCloudFallback() {
        val readiness = OnDeviceReadiness(phase = OnDeviceModelPhase.AVAILABLE)
        assertEquals("On-device Gemini Nano: available", readiness.label)
        assertFalse(readiness.usesCloudFallback)
        assertNull(readiness.percent)
    }

    @Test
    fun downloadingReportsPercentOfStartedTotal() {
        val readiness = OnDeviceReadiness(
            phase = OnDeviceModelPhase.DOWNLOADING,
            bytesDownloaded = 420L,
            bytesToDownload = 1_000L,
        )
        assertEquals(42, readiness.percent)
        assertEquals("On-device Gemini Nano: downloading 42% — using Cloud Gemini", readiness.label)
        assertTrue(readiness.usesCloudFallback)
    }

    @Test
    fun downloadingWithoutKnownTotalReportsBytes() {
        val readiness = OnDeviceReadiness(
            phase = OnDeviceModelPhase.DOWNLOADING,
            bytesDownloaded = 5L * 1024L * 1024L,
        )
        assertNull(readiness.percent)
        assertEquals("On-device Gemini Nano: downloading 5.0 MB — using Cloud Gemini", readiness.label)
    }

    @Test
    fun downloadingBeforeAnyBytesHasPlainLabel() {
        assertEquals(
            "On-device Gemini Nano: downloading — using Cloud Gemini",
            OnDeviceReadiness(phase = OnDeviceModelPhase.DOWNLOADING).label,
        )
    }

    @Test
    fun percentIsClampedToOneHundred() {
        val readiness = OnDeviceReadiness(
            phase = OnDeviceModelPhase.DOWNLOADING,
            bytesDownloaded = 2_000L,
            bytesToDownload = 1_000L,
        )
        assertEquals(100, readiness.percent)
    }

    @Test
    fun unavailableSurfacesReason() {
        val readiness = OnDeviceReadiness.unavailable("AICore service missing")
        assertEquals(OnDeviceModelPhase.UNAVAILABLE, readiness.phase)
        assertEquals(
            "On-device Gemini Nano: unavailable (AICore service missing) — using Cloud Gemini",
            readiness.label,
        )
    }

    @Test
    fun downloadableAndBlankReasonLabels() {
        assertEquals(
            "On-device Gemini Nano: downloadable — using Cloud Gemini",
            OnDeviceReadiness(phase = OnDeviceModelPhase.DOWNLOADABLE).label,
        )
        assertEquals(
            "On-device Gemini Nano: unavailable — using Cloud Gemini",
            OnDeviceReadiness.unavailable("  ").label,
        )
    }
}
