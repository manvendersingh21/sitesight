package com.sitesight.hybrid

import com.sitesight.hybrid.model.BookingEditPlan
import com.sitesight.hybrid.model.CalendarLinkDoc
import com.sitesight.hybrid.model.CalendarLinks
import com.sitesight.hybrid.model.ContractorBooking
import com.sitesight.hybrid.model.ContractorCalendar
import com.sitesight.hybrid.model.GoogleCalendarEvent
import com.sitesight.hybrid.model.GoogleCalendarLinkUi
import com.sitesight.hybrid.model.TokenCount
import com.sitesight.hybrid.model.TokenUsage
import com.sitesight.hybrid.model.TokenUsageDay
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.time.Duration
import java.time.Instant
import java.time.LocalDate
import java.time.ZoneId

class CalendarSyncAndTokenUsageTest {

    private val pacific: ZoneId = ZoneId.of("America/Los_Angeles")

    private fun visit(
        id: String = "bk_app_1",
        email: String = "maya@example.com",
        start: String = "2026-11-28T18:00:00.000Z",
        end: String = "2026-11-28T20:00:00.000Z",
        description: String = "Leaking shutoff valve",
        status: String = ContractorCalendar.STATUS_REQUESTED,
    ) = ContractorBooking(
        id = id,
        contractorId = "crew_elena",
        contractorName = "Elena Vance",
        trade = "plumbing",
        customerName = "Maya Lopez",
        customerEmail = email,
        description = description,
        startsAt = start,
        endsAt = end,
        status = status,
    )

    private fun personal(start: Instant = Instant.parse("2026-11-28T17:00:00Z")) =
        ContractorCalendar.newPersonalEvent(
            contractorId = "crew-elena",
            contractorName = "Elena Vance",
            businessName = "Vance Plumbing",
            trade = "plumbing",
            title = "Supply run",
            note = "Ferguson on 3rd",
            start = start,
            end = start.plus(Duration.ofMinutes(60)),
            epochMillis = 1_764_230_400_000L,
        )

    @Test
    fun personalEventId_followsContractRule() {
        assertEquals(
            "bk_personal_crew_elena_1764230400000",
            ContractorCalendar.personalEventId("crew-elena", 1_764_230_400_000L),
        )
        assertEquals(
            "bk_personal_crew_devon_42",
            ContractorCalendar.personalEventId("  crew_devon ", 42L),
        )
    }

    @Test
    fun newPersonalEvent_hasPersonalShapeAndNoCustomer() {
        val event = personal()

        assertEquals("bk_personal_crew_elena_1764230400000", event.id)
        assertEquals("crew_elena", event.contractorId)
        assertEquals(ContractorCalendar.SOURCE_PERSONAL, event.source)
        assertEquals(ContractorCalendar.SELECTION_PERSONAL, event.selectionMode)
        assertEquals(ContractorCalendar.STATUS_CONFIRMED, event.status)
        assertEquals("Supply run · Ferguson on 3rd", event.description)
        assertEquals("", event.customerEmail)
        assertEquals("", event.customerName)
        assertEquals("", event.address)
        assertEquals("Personal", event.sourceLabel)
        assertTrue(event.isPersonal)
        assertFalse(event.hasCustomer)
        assertEquals("Supply run", ContractorCalendar.personalTitle(event))
        assertEquals("2026-11-28T17:00:00.000Z", event.startsAt)
        assertEquals("2026-11-28T18:00:00.000Z", event.endsAt)
        val wire = event.toWireMap()
        assertEquals("personal", wire["source"])
        assertEquals("personal", wire["selection_mode"])
        assertEquals("", wire["customer_email"])
    }

    @Test
    fun personalDescription_dropsBlankNote() {
        assertEquals("Dentist", ContractorCalendar.personalDescription(" Dentist ", "   "))
    }

    @Test
    fun withCustomers_skipsPersonalAndEmailLessBookings() {
        val list = listOf(visit(), personal(), visit(id = "bk_app_2", email = " "))

        assertEquals(listOf("bk_app_1"), ContractorCalendar.withCustomers(list).map { it.id })
    }

    @Test
    fun agendaBookings_hidesDeletedPersonalEventsOnly() {
        val deleted = personal().copy(status = ContractorCalendar.STATUS_CANCELLED)
        val cancelledVisit = visit(status = ContractorCalendar.STATUS_CANCELLED)

        assertEquals(listOf("bk_app_1"), ContractorCalendar.agendaBookings(listOf(deleted, cancelledVisit)).map { it.id })
    }

    @Test
    fun editPlan_notifiesOnlyForCustomerTimeChanges() {
        val booking = visit()
        val start = Instant.parse("2026-11-28T18:00:00Z")
        val end = Instant.parse("2026-11-28T20:00:00Z")
        val later = Instant.parse("2026-11-28T19:30:00Z")

        assertEquals(BookingEditPlan.NO_CHANGE, ContractorCalendar.editPlan(booking, start, end, "Leaking shutoff valve "))
        assertEquals(BookingEditPlan.QUIET_UPDATE, ContractorCalendar.editPlan(booking, start, end, "Bring a new valve"))
        assertEquals(BookingEditPlan.RESCHEDULE_WITH_NOTICE, ContractorCalendar.editPlan(booking, later, later.plus(Duration.ofHours(2)), booking.description))
        assertEquals(BookingEditPlan.RESCHEDULE_WITH_NOTICE, ContractorCalendar.editPlan(booking, start, later, booking.description))

        val event = personal()
        val moved = Instant.parse("2026-11-29T17:00:00Z")
        assertEquals(BookingEditPlan.QUIET_UPDATE, ContractorCalendar.editPlan(event, moved, moved.plus(Duration.ofHours(1)), event.description))
    }

    @Test
    fun snapToMinuteStep_usesFiveMinuteSteps() {
        assertEquals(0, ContractorCalendar.snapToMinuteStep(2))
        assertEquals(5, ContractorCalendar.snapToMinuteStep(7))
        assertEquals(10, ContractorCalendar.snapToMinuteStep(8))
        assertEquals(55, ContractorCalendar.snapToMinuteStep(59))
    }

    @Test
    fun googleEventMarker_roundTripsAndRejectsPrefixCollisions() {
        val booking = visit()

        assertEquals("sitesight_booking:bk_app_1", CalendarLinks.marker("bk_app_1"))
        assertEquals("Leaking shutoff valve\nsitesight_booking:bk_app_1", CalendarLinks.eventDescription(booking))
        assertEquals("bk_app_1", CalendarLinks.parseBookingMarker(CalendarLinks.eventDescription(booking)))
        assertEquals("sitesight_booking:bk_x", CalendarLinks.eventDescription(visit(id = "bk_x", description = " ")))
        assertNotEquals("bk_app_1", CalendarLinks.parseBookingMarker("Leak\nsitesight_booking:bk_app_12"))
        assertNull(CalendarLinks.parseBookingMarker("Lunch with Sam"))
        assertNull(CalendarLinks.parseBookingMarker(null))
        assertTrue(CalendarLinks.hasMarker("x\nsitesight_booking:bk_personal_crew_elena_1"))
    }

    @Test
    fun googleEventTitle_matchesSharedShape() {
        assertEquals("SiteSight · Maya · Plumbing", CalendarLinks.eventTitle(visit()))
        assertEquals("Supply run", CalendarLinks.eventTitle(personal()))
    }

    @Test
    fun writerRule_onlyWriterPushes() {
        assertTrue(CalendarLinks.shouldPush("android"))
        assertFalse(CalendarLinks.shouldPush("web"))
        assertFalse(CalendarLinks.shouldPush(null))
        assertTrue(CalendarLinks.shouldPush("web", platform = CalendarLinks.WRITER_WEB))
        assertEquals("Syncing to Google from your web app", CalendarLinks.syncingElsewhereText("web"))

        assertTrue(GoogleCalendarLinkUi(linkedCalendarId = 7L, link = CalendarLinkDoc(writer = "android")).pushesFromHere)
        assertFalse(GoogleCalendarLinkUi(linkedCalendarId = 7L, link = CalendarLinkDoc(writer = "web")).pushesFromHere)
        assertFalse(GoogleCalendarLinkUi(linkedCalendarId = null, link = CalendarLinkDoc(writer = "android")).pushesFromHere)
    }

    @Test
    fun syncWindow_coversSevenDaysBackToSixtyAhead() {
        val now = Instant.parse("2026-11-27T12:00:00Z")
        fun at(offset: Duration) = visit(start = ContractorCalendar.wireTimestamp(now.plus(offset)), end = "")

        assertTrue(CalendarLinks.inSyncWindow(at(Duration.ofDays(-6)), now))
        assertFalse(CalendarLinks.inSyncWindow(at(Duration.ofDays(-8)), now))
        assertTrue(CalendarLinks.inSyncWindow(at(Duration.ofDays(59)), now))
        assertFalse(CalendarLinks.inSyncWindow(at(Duration.ofDays(61)), now))
    }

    @Test
    fun eventMapping_roundTripsAndFingerprintTracksCancellation() {
        assertEquals("42|ab", CalendarLinks.mappingValue(42L, "ab"))
        assertEquals(42L to "ab", CalendarLinks.parseMapping("42|ab"))
        assertEquals(null to "ab", CalendarLinks.parseMapping(CalendarLinks.mappingValue(null, "ab")))
        assertNull(CalendarLinks.parseMapping(null))
        assertEquals("crew_elena:map:bk_app_1", CalendarLinks.mappingKey("crew-elena", "bk_app_1"))

        val booking = visit()
        assertEquals(CalendarLinks.fingerprint(booking), CalendarLinks.fingerprint(booking.copy(status = ContractorCalendar.STATUS_CONFIRMED)))
        assertNotEquals(CalendarLinks.fingerprint(booking), CalendarLinks.fingerprint(booking.copy(status = ContractorCalendar.STATUS_CANCELLED)))
        assertNotEquals(CalendarLinks.fingerprint(booking), CalendarLinks.fingerprint(booking.copy(startsAt = "2026-11-28T19:00:00.000Z")))
    }

    @Test
    fun googleEvents_bucketAllDayByUtcDateAndTimedByLocalDate() {
        val allDay = GoogleCalendarEvent(1L, "Holiday", Instant.parse("2026-11-27T00:00:00Z"), Instant.parse("2026-11-28T00:00:00Z"), allDay = true)
        val evening = GoogleCalendarEvent(2L, "Dinner", Instant.parse("2026-11-27T04:00:00Z"), Instant.parse("2026-11-27T05:00:00Z"), allDay = false)
        val grouped = CalendarLinks.groupByLocalDay(listOf(allDay, evening), pacific)

        assertEquals(listOf(1L), grouped[LocalDate.of(2026, 11, 27)]?.map { it.id })
        assertEquals(listOf(2L), grouped[LocalDate.of(2026, 11, 26)]?.map { it.id })
    }

    @Test
    fun dayKey_usesLosAngelesAroundMidnightUtc() {
        assertEquals("2026-11-26", TokenUsage.dayKey(Instant.parse("2026-11-27T00:00:00Z")))
        assertEquals("2026-11-26", TokenUsage.dayKey(Instant.parse("2026-11-27T07:59:59Z")))
        assertEquals("2026-11-27", TokenUsage.dayKey(Instant.parse("2026-11-27T08:00:00Z")))
        assertEquals("2026-07-03", TokenUsage.dayKey(Instant.parse("2026-07-04T06:59:59Z")))
        assertEquals("2026-07-04", TokenUsage.dayKey(Instant.parse("2026-07-04T07:00:00Z")))
        assertEquals("2026-11-26", TokenUsage.yesterdayKey(Instant.parse("2026-11-27T08:00:00Z")))
        assertEquals("2026-02-28", TokenUsage.yesterdayKey(Instant.parse("2026-03-01T20:00:00Z")))
    }

    @Test
    fun usageDocId_normalizesContractorId() {
        assertEquals("crew_elena_2026-11-27", TokenUsage.docId("crew-elena", "2026-11-27"))
        assertEquals("crew_devon_2026-11-27", TokenUsage.docId(" crew_devon ", "2026-11-27"))
    }

    @Test
    fun tokenEstimate_isCeilOfCharsOverFour() {
        assertEquals(0L, TokenUsage.estimateTokens(0, 0))
        assertEquals(2L, TokenUsage.estimateTokens(3, 2))
        assertEquals(2L, TokenUsage.estimateTokens(8, 0))
        assertEquals(3L, TokenUsage.estimateTokens(4, 5))
        assertEquals(1L, TokenUsage.estimateTokens(-5, 4))
    }

    @Test
    fun resolve_prefersReportedTotalAndFlagsEstimates() {
        assertEquals(TokenCount(120L, estimated = false), TokenUsage.resolve(120, 10, 10))
        assertEquals(TokenCount(5L, estimated = true), TokenUsage.resolve(0, 10, 10))
        assertEquals(TokenCount(1L, estimated = true), TokenUsage.resolve(null, 1, 0))
    }

    @Test
    fun counterDeltas_alwaysCarryAllFourCounters() {
        val onDevice = TokenUsage.counterDeltas(onDevice = true, tokens = 40L)
        val cloud = TokenUsage.counterDeltas(onDevice = false, tokens = 90L)

        assertEquals(
            mapOf("cloud_tokens" to 0L, "on_device_tokens" to 40L, "cloud_runs" to 0L, "on_device_runs" to 1L),
            onDevice,
        )
        assertEquals(
            mapOf("cloud_tokens" to 90L, "on_device_tokens" to 0L, "cloud_runs" to 1L, "on_device_runs" to 0L),
            cloud,
        )
    }

    @Test
    fun usageDay_parsesCountersAndExplainsZeroSavings() {
        val day = TokenUsage.fromFields(
            "2026-11-27",
            mapOf("cloud_tokens" to 1200L, "on_device_tokens" to 340.0, "cloud_runs" to 3L, "on_device_runs" to 2),
        )

        assertEquals(TokenUsageDay("2026-11-27", 1200L, 340L, 3L, 2L), day)
        assertEquals(340L, day.savedTokens)
        assertEquals("340 saved on-device", TokenUsage.savedLine(day))
        assertEquals("3 cloud · 2 on-device runs", TokenUsage.runsLine(day))
        assertEquals(TokenUsageDay("2026-11-26"), TokenUsage.fromFields("2026-11-26", null))
        assertFalse(TokenUsage.showsNoSavingsExplanation(listOf(day, null)))
        assertTrue(TokenUsage.showsNoSavingsExplanation(listOf(TokenUsageDay("2026-11-27", cloudTokens = 900L), null)))
        assertEquals("Gemini Nano is not available on your devices yet, so everything ran in the cloud.", TokenUsage.NO_SAVINGS_TEXT)
    }
}
