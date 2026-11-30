package com.sitesight.hybrid

import com.sitesight.hybrid.model.BillLineItem
import com.sitesight.hybrid.model.Bills
import com.sitesight.hybrid.model.CallStatus
import com.sitesight.hybrid.model.CallerLocation
import com.sitesight.hybrid.model.ChatMessage
import com.sitesight.hybrid.model.ChatThreads
import com.sitesight.hybrid.model.ClientFlowText
import com.sitesight.hybrid.model.ContractorBooking
import com.sitesight.hybrid.model.ContractorCalendar
import com.sitesight.hybrid.model.FlowRoles
import com.sitesight.hybrid.model.InventoryCatalog
import com.sitesight.hybrid.model.InventoryStockItem
import com.sitesight.hybrid.model.LineKinds
import com.sitesight.hybrid.model.ServiceTrade
import com.sitesight.hybrid.model.TranscriptEntry
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File
import java.time.ZoneId
import java.time.ZonedDateTime
import java.util.Locale

class ClientFlowTest {

    private fun contractFile(): File? =
        listOf("../../tools/client-flow-contract.json", "../tools/client-flow-contract.json", "tools/client-flow-contract.json")
            .map(::File)
            .firstOrNull { it.exists() }

    @Test
    fun threadId_matchesContractExamples() {
        assertEquals(
            "thread_crew_devon_pat.lee@example.com",
            ChatThreads.threadId("crew_devon", "Pat.Lee@Example.com"),
        )
        assertEquals(
            "thread_crew_elena_maya@sitesight.app",
            ChatThreads.threadId("crew-elena", "maya@sitesight.app"),
        )
    }

    @Test
    fun threadId_matchesEveryExampleInTheContractFile() {
        val text = contractFile()?.readText() ?: return
        val example = Regex(
            "\\{\\s*\"contractorId\"\\s*:\\s*\"([^\"]+)\"\\s*,\\s*\"customerEmail\"\\s*:\\s*\"([^\"]+)\"\\s*,\\s*\"thread_id\"\\s*:\\s*\"([^\"]+)\"\\s*\\}",
        )
        val matches = example.findAll(text).toList()
        assertTrue(matches.isNotEmpty())
        matches.forEach { match ->
            val (contractorId, email, expected) = match.destructured
            assertEquals(expected, ChatThreads.threadId(contractorId, email))
        }
    }

    @Test
    fun threadId_replacesUnsafeEmailCharacters() {
        assertEquals("thread_pro_ab12_jo_e_x@site.app", ChatThreads.threadId(" pro-ab12 ", " Jo E/x@Site.app "))
    }

    @Test
    fun contractorIdVariants_coverHyphenAndUnderscoreForms() {
        assertEquals(listOf("crew_devon", "crew-devon"), ChatThreads.contractorIdVariants("crew_devon"))
        assertTrue(ChatThreads.contractorIdVariants("crew-elena").containsAll(listOf("crew_elena", "crew-elena")))
    }

    @Test
    fun transcript_keepsOnlyTheLastSixtyEntries() {
        var transcript = emptyList<TranscriptEntry>()
        repeat(75) { i -> transcript = TranscriptEntry.append(transcript, TranscriptEntry(FlowRoles.CUSTOMER, "turn $i", "t")) }
        assertEquals(TranscriptEntry.MAX_ENTRIES, transcript.size)
        assertEquals("turn 15", transcript.first().text)
        assertEquals("turn 74", transcript.last().text)
    }

    @Test
    fun transcript_roundTripsThroughWireMaps() {
        val entries = listOf(TranscriptEntry(FlowRoles.CUSTOMER, "Breaker keeps tripping", "2026-11-25T10:00:00.000Z"))
        assertEquals(entries, TranscriptEntry.fromWire(entries.map { it.toWireMap() }))
    }

    @Test
    fun callerLocation_mapsUrlUsesDotDecimalsInAnyLocale() {
        val previous = Locale.getDefault()
        try {
            Locale.setDefault(Locale.GERMANY)
            val location = CallerLocation(37.7599, -122.4148, 12.0, "Mission St")
            assertEquals("https://maps.google.com/?q=37.759900,-122.414800", location.mapsUrl)
            assertEquals(location, CallerLocation.fromWire(location.toWireMap()))
        } finally {
            Locale.setDefault(previous)
        }
    }

    @Test
    fun callStatus_acceptsLegacyRinging() {
        assertTrue(CallStatus.isRinging("ringing"))
        assertTrue(CallStatus.isRinging("ringing_ai_answering"))
        assertFalse(CallStatus.isRinging("ai_triaging"))
        assertTrue(CallStatus.isFinished("missed"))
    }

    @Test
    fun billTotal_isOneRoundedSum() {
        val items = listOf(
            Bills.laborItem(2.5, 14_500L),
            BillLineItem("20A breaker", 2.0, 6_400L, LineKinds.PART, "ELC-BRK-20DF"),
        )
        assertEquals(36_250L + 12_800L, Bills.totalCents(items))
        assertEquals(LineKinds.LABOR, items.first().kind)
        assertEquals("2.5", Bills.quantityText(2.5))
        assertEquals("3", Bills.quantityText(3.0))
        assertEquals(items, Bills.parseLineItems(items.map { it.toWireMap() }))
    }

    @Test
    fun parseSpokenItems_readsLabelQuantityAndPrice() {
        val items = Bills.parseSpokenItems("breaker 1, \$50; wire 2, \$10.50\nfuse box \$120")
        assertEquals(3, items.size)
        assertEquals(BillLineItem("breaker", 1.0, 5_000L), items[0])
        assertEquals(BillLineItem("wire", 2.0, 1_050L), items[1])
        assertEquals(BillLineItem("fuse box", 1.0, 12_000L), items[2])
        assertTrue(Bills.parseSpokenItems("no price here").isEmpty())
    }

    @Test
    fun parseDollarsToCents_handlesCommonForms() {
        assertEquals(5_000L, Bills.parseDollarsToCents("\$50"))
        assertEquals(1_234_56L, Bills.parseDollarsToCents("1,234.56"))
        assertEquals(null, Bills.parseDollarsToCents("abc"))
    }

    @Test
    fun bundledInventoryAsset_matchesToolsSample() {
        val tools = listOf("../../tools/sample-inventory.json", "../tools/sample-inventory.json")
            .map(::File).firstOrNull { it.exists() }
        val asset = listOf("src/main/assets/sample-inventory.json", "app/src/main/assets/sample-inventory.json")
            .map(::File).firstOrNull { it.exists() }
        assertNotNull(tools)
        assertNotNull(asset)
        assertEquals(tools!!.readText(), asset!!.readText())
    }

    @Test
    fun postCallSummary_isShortAndNeverRepeatsTheCaller() {
        val location = CallerLocation(37.0, -122.0, 20.0, "Home")
        val body = ClientFlowText.postCallSummary(
            summary = "Kitchen outlet sparking",
            urgencyLabel = "Urgent",
            location = location,
            proposedTime = "Wednesday, Nov 25 · 2:00 PM",
        )
        assertTrue(body.length <= ChatThreads.MAX_BODY_CHARS)
        assertTrue(body.contains(location.mapsUrl))
        assertTrue(body.contains("Proposed time"))
        assertTrue(!body.contains("Caller said"))
    }

    @Test
    fun callSummary_parsesTheModelJsonAndCapsLength() {
        assertEquals(
            "Breaker trips when the dryer runs." to "urgent",
            ClientFlowText.parseCallSummary("```json\n{\"summary\":\"Breaker trips when the dryer runs.\",\"urgency\":\"urgent\"}\n```"),
        )
        val long = ClientFlowText.parseCallSummary("{\"summary\":\"${"x".repeat(300)}\"}")
        assertTrue(long!!.first.length <= ClientFlowText.MAX_SUMMARY_CHARS)
        assertEquals("routine", long.second)
        assertEquals(null, ClientFlowText.parseCallSummary("not json"))
        assertEquals("Electrical request. Details are in the call transcript.", ClientFlowText.fallbackCallSummary("Electrical"))
        val prompt = ClientFlowText.callSummaryPrompt(listOf("my breaker trips", "My location: Home"), "Electrical", "Devon Brooks")
        assertTrue(prompt.contains("ONE short sentence"))
        assertTrue(!prompt.contains("My location"))
    }

    @Test
    fun threadSummaries_putPendingClientsFirst() {
        fun msg(id: String, thread: String, role: String, at: String) = ChatMessage(
            id = id, threadId = thread, contractorId = "crew_devon", contractorName = "Devon Brooks",
            businessName = "", trade = "electrical", customerName = "Pat", customerEmail = "$thread@x.com",
            senderRole = role, senderName = role, body = "hi", createdAt = at,
        )
        val messages = listOf(
            msg("1", "a", FlowRoles.CONTRACTOR, "2026-11-25T12:00:00.000Z"),
            msg("2", "b", FlowRoles.CUSTOMER, "2026-11-25T09:00:00.000Z"),
            msg("3", "c", FlowRoles.AI_ASSISTANT, "2026-11-25T08:00:00.000Z"),
        )
        val bookings = listOf(
            ContractorBooking(id = "bk", contractorId = "crew_devon", status = ContractorCalendar.STATUS_REQUESTED, threadId = "c"),
        )
        val order = ChatThreads.summarize(messages, bookings, viewerIsContractor = true).map { it.ref.threadId }
        assertEquals(listOf("b", "c", "a"), order)
    }

    @Test
    fun nextFreeSlot_skipsBusySlots() {
        val zone = ZoneId.of("America/Los_Angeles")
        val now = ZonedDateTime.of(2026, 11, 25, 7, 30, 0, 0, zone)
        val busy = ContractorBooking(
            id = "busy",
            contractorId = "crew_devon",
            startsAt = ContractorCalendar.wireTimestamp(now.withHour(8).withMinute(0).toInstant()),
            endsAt = ContractorCalendar.wireTimestamp(now.withHour(10).withMinute(0).toInstant()),
        )
        val slot = ContractorCalendar.nextFreeSlot(now, listOf(busy))
        assertNotNull(slot)
        assertEquals(10, slot!!.start.hour)
        val done = busy.copy(status = ContractorCalendar.STATUS_DONE)
        assertEquals(8, ContractorCalendar.nextFreeSlot(now, listOf(done))!!.start.hour)
    }

    @Test
    fun inventoryMerge_addsBundledItemsMissingFromFirestore() {
        val remote = listOf(InventoryStockItem("inv_a", "Breaker", "ELC-BRK-20DF", 3, ServiceTrade.ELECTRICAL, 6_400L))
        val bundled = listOf(
            InventoryStockItem("inv_elc_brk_20df", "20A breaker", "elc-brk-20df", 5, ServiceTrade.ELECTRICAL, 6_400L),
            InventoryStockItem("inv_plm_flap_uni", "Flapper", "PLM-FLAP-UNI", 20, ServiceTrade.PLUMBING, 900L),
        )
        val merged = InventoryCatalog.merge(remote, bundled)
        assertEquals(listOf("inv_a", "inv_plm_flap_uni"), merged.map { it.id })
        assertEquals(listOf("inv_plm_flap_uni"), InventoryCatalog.missingFromRemote(remote, bundled).map { it.id })
        assertEquals(listOf("inv_a"), InventoryCatalog.search(merged, ServiceTrade.ELECTRICAL, "").map { it.id })
        assertEquals("inv_elc_brk_20df", InventoryCatalog.idForSku("ELC-BRK-20DF"))
        assertEquals("CUSTOM-FUSE-BOX", InventoryCatalog.customSku("fuse box"))
    }
}
