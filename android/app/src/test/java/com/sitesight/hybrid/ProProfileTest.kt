package com.sitesight.hybrid

import com.sitesight.hybrid.model.CrewMember
import com.sitesight.hybrid.model.ProPhoto
import com.sitesight.hybrid.model.ProPhotos
import com.sitesight.hybrid.model.ProProfiles
import com.sitesight.hybrid.model.ServiceTrade
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File

class ProProfileTest {

    private fun contractText(): String? =
        listOf("../../tools/client-flow-contract.json", "../tools/client-flow-contract.json", "tools/client-flow-contract.json")
            .map(::File)
            .firstOrNull { it.exists() }
            ?.readText()

    private fun photo(id: String, createdAt: String) = ProPhoto(
        id = id,
        contractorId = "crew_elena",
        contractorName = "Elena Morales",
        caption = "",
        imageData = ProPhotos.dataUrl("AAAA"),
        width = 960,
        height = 720,
        createdAt = createdAt,
    )

    @Test
    fun photoId_followsContractRule() {
        assertEquals("ph_crew_elena_8235999999999", ProPhotos.photoId("crew_elena", 1_764_000_000_000L))
        assertEquals("ph_crew_marcus_9999999999957", ProPhotos.photoId(" crew-marcus ", 42L))
        assertTrue(ProPhotos.photoId("crew_elena", 2L) < ProPhotos.photoId("crew_elena", 1L))
    }

    @Test
    fun exampleTiles_matchContractLabelsPerTrade() {
        assertEquals(listOf("Panel upgrade", "Outlet & GFCI repair", "EV charger install"), ProPhotos.exampleTiles(ServiceTrade.ELECTRICAL))
        assertEquals(listOf("Leak repair", "Water heater swap", "Drain clearing"), ProPhotos.exampleTiles(ServiceTrade.PLUMBING))
        assertEquals(listOf("AC tune-up", "Furnace repair", "Thermostat install"), ProPhotos.exampleTiles(ServiceTrade.HVAC))
        ServiceTrade.entries.forEach { assertEquals(3, ProPhotos.exampleTiles(it).size) }
    }

    @Test
    fun exampleTiles_matchTheContractFile() {
        val text = contractText() ?: return
        ServiceTrade.entries.forEach { trade ->
            val block = Regex("\"${trade.wireValue}\"\\s*:\\s*\\[([^\\]]*)\\]").find(text.substringAfter("\"example_tiles\""))
            val labels = Regex("\"([^\"]+)\"").findAll(block?.groupValues?.get(1).orEmpty()).map { it.groupValues[1] }.toList()
            assertEquals(labels, ProPhotos.exampleTiles(trade))
        }
    }

    @Test
    fun caption_isTrimmedAndCappedAt120Chars() {
        assertEquals(120, ProPhotos.MAX_CAPTION_CHARS)
        assertEquals("New panel", ProPhotos.clampCaption("   New   panel  "))
        val long = "a".repeat(200)
        assertEquals(120, ProPhotos.clampCaption(long).length)
        assertEquals("", ProPhotos.clampCaption("   "))
        val created = ProPhotos.create("crew-elena", " Elena ", "x".repeat(150), ProPhotos.dataUrl("AAAA"), 10, 10, 7L, "2026-11-26T10:00:00Z")
        assertEquals(120, created.caption.length)
        assertEquals("ph_crew_elena_9999999999992", created.id)
        assertEquals("crew_elena", created.contractorId)
        assertEquals("Elena", created.contractorName)
    }

    @Test
    fun wireMap_usesContractFieldNames() {
        val wire = photo("ph_crew_elena_1", "2026-11-26T10:00:00Z").toWireMap()
        assertEquals(
            setOf("id", "contractor_id", "contractor_name", "caption", "image_data", "width", "height", "created_at"),
            wire.keys,
        )
        assertEquals("pro_photos", ProPhotos.COLLECTION)
    }

    @Test
    fun scaledSize_capsLongestEdge() {
        val landscape = ProPhotos.scaledSize(4032, 3024, 960)
        assertEquals(960, landscape.width)
        assertEquals(720, landscape.height)
        val portrait = ProPhotos.scaledSize(3000, 4000, 960)
        assertEquals(960, portrait.height)
        assertEquals(720, portrait.width)
        val small = ProPhotos.scaledSize(640, 480, 960)
        assertEquals(640, small.width)
        assertEquals(480, small.height)
    }

    @Test
    fun encodeAttempts_startAtContractSizeAndShrink() {
        val attempts = ProPhotos.encodeAttempts()
        assertEquals(ProPhotos.MAX_EDGE_PX, attempts.first().maxEdge)
        assertEquals(ProPhotos.JPEG_QUALITY, attempts.first().quality)
        assertTrue(attempts.all { it.maxEdge <= 960 && it.maxEdge >= ProPhotos.MIN_EDGE_PX })
        assertTrue(attempts.zipWithNext().all { (a, b) -> b.maxEdge < a.maxEdge || (b.maxEdge == a.maxEdge && b.quality < a.quality) })
    }

    @Test
    fun imageDataLimit_andPayload() {
        assertTrue(ProPhotos.fitsLimit(ProPhotos.dataUrl("A".repeat(1000))))
        assertFalse(ProPhotos.fitsLimit(ProPhotos.dataUrl("A".repeat(400_000))))
        assertFalse(ProPhotos.fitsLimit("data:image/png;base64,AAAA"))
        assertEquals("AAAA", ProPhotos.base64Payload("data:image/jpeg;base64,AAAA"))
        assertNull(ProPhotos.base64Payload("https://example.com/a.jpg"))
    }

    @Test
    fun newest_sortsByCreatedAtDescAndCapsAt24() {
        val photos = (1..30).map { photo("ph_crew_elena_$it", "2026-11-%02dT10:00:00Z".format(it % 28 + 1)) }
        val newest = ProPhotos.newest(photos)
        assertEquals(24, newest.size)
        assertTrue(newest.zipWithNext().all { (a, b) -> a.createdAt >= b.createdAt })
    }

    @Test
    fun ownerMode_onlyForSignedInContractorOwnProfile() {
        val elena = CrewMember(id = "crew-elena", name = "Elena Morales")
        assertTrue(ProProfiles.isOwner(elena, viewerIsContractor = true, activeContractorId = "crew_elena"))
        assertFalse(ProProfiles.isOwner(elena, viewerIsContractor = false, activeContractorId = "crew_elena"))
        assertFalse(ProProfiles.isOwner(elena, viewerIsContractor = true, activeContractorId = "crew_marcus"))
    }

    @Test
    fun profileText_neverIncludesContactDetails() {
        val pro = CrewMember(
            id = "crew_elena",
            name = "Elena Morales",
            city = "Mission District, San Francisco",
            phone = "+1 415 555 0101",
            email = "elena@sitesight.app",
            streetAddress = "2415 Valencia St",
            distanceMiles = 0.9,
        )
        val shown = listOf(ProProfiles.aboutText(pro), ProProfiles.locationLine(pro), ProProfiles.ratingLine(pro)).joinToString(" ")
        assertFalse(shown.contains("555"))
        assertFalse(shown.contains("@"))
        assertFalse(shown.contains("Valencia"))
        assertEquals("Mission District, San Francisco · 0.9 mi away", ProProfiles.locationLine(pro))
        assertEquals("HVAC pro serving Mission District, San Francisco.", ProProfiles.aboutText(pro))
        assertEquals("Fixes it fast.", ProProfiles.aboutText(pro.copy(bio = " Fixes it fast. ")))
    }
}
