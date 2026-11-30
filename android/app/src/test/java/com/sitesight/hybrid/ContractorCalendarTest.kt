package com.sitesight.hybrid

import com.sitesight.hybrid.model.ContractorBooking
import com.sitesight.hybrid.model.ContractorCalendar
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.time.DayOfWeek
import java.time.Instant
import java.time.LocalDate
import java.time.LocalDateTime
import java.time.YearMonth
import java.time.ZoneId
import kotlin.random.Random

class ContractorCalendarTest {

    private val pacific: ZoneId = ZoneId.of("America/Los_Angeles")

    private fun booking(id: String, startsAt: String, createdAt: String = "", contractorId: String = "crew_marcus") =
        ContractorBooking(id = id, contractorId = contractorId, startsAt = startsAt, createdAt = createdAt)

    @Test
    fun localDateOf_bucketsUtcEveningJobToPacificLocalDay() {
        val evening = booking("bk_evening", "2026-11-25T04:00:00.000Z")

        assertEquals(LocalDate.of(2026, 11, 24), ContractorCalendar.localDateOf(evening, pacific))
        assertEquals(LocalDate.of(2026, 11, 25), ContractorCalendar.localDateOf(evening, ZoneId.of("UTC")))
    }

    @Test
    fun parseInstant_acceptsZuluAndOffsetForms() {
        val expected = Instant.parse("2026-11-24T18:00:00Z")

        assertEquals(expected, ContractorCalendar.parseInstant("2026-11-24T18:00:00.000Z"))
        assertEquals(expected, ContractorCalendar.parseInstant("2026-11-24T10:00:00-08:00"))
        assertNull(ContractorCalendar.parseInstant("tomorrow morning"))
        assertNull(ContractorCalendar.parseInstant(""))
    }

    @Test
    fun wireTimestamp_matchesWebIsoFormatAndRoundTrips() {
        val instant = Instant.parse("2026-11-24T18:00:00Z")
        val wire = ContractorCalendar.wireTimestamp(instant)

        assertEquals("2026-11-24T18:00:00.000Z", wire)
        assertEquals(instant, ContractorCalendar.parseInstant(wire))
    }

    @Test
    fun groupByLocalDay_countsSortsAndSkipsUnparseableDates() {
        val bookings = listOf(
            booking("bk_a", "2026-11-24T18:00:00.000Z"),
            booking("bk_b", "2026-11-24T16:00:00.000Z"),
            booking("bk_c", "2026-11-25T04:00:00.000Z"),
            booking("bk_d", "2026-11-25T18:00:00.000Z"),
            booking("bk_e", "", createdAt = "2026-11-26T20:00:00.000Z"),
            booking("bk_f", "not-a-date", createdAt = "also-bad"),
        )

        val grouped = ContractorCalendar.groupByLocalDay(bookings, pacific)

        assertEquals(listOf("bk_b", "bk_a", "bk_c"), grouped[LocalDate.of(2026, 11, 24)]?.map { it.id })
        assertEquals(3, ContractorCalendar.countOn(grouped, LocalDate.of(2026, 11, 24)))
        assertEquals(1, ContractorCalendar.countOn(grouped, LocalDate.of(2026, 11, 25)))
        assertEquals(1, ContractorCalendar.countOn(grouped, LocalDate.of(2026, 11, 26)))
        assertEquals(0, ContractorCalendar.countOn(grouped, LocalDate.of(2026, 11, 27)))
        assertEquals(5, grouped.values.sumOf { it.size })
        assertEquals(5, ContractorCalendar.countInWeek(grouped, LocalDate.of(2026, 11, 24)))
        assertEquals(0, ContractorCalendar.countInWeek(grouped, LocalDate.of(2026, 11, 30)))
    }

    @Test
    fun monthGrid_hasCorrectLeadingBlanksAndDayCounts() {
        val novSunday = ContractorCalendar.monthGrid(YearMonth.of(2026, 11), DayOfWeek.SUNDAY)
        assertEquals(5, novSunday.size)
        assertTrue(novSunday.all { it.size == 7 })
        assertEquals(LocalDate.of(2026, 11, 1), novSunday.first().first())
        assertEquals(30, novSunday.flatten().count { it != null })

        val novMonday = ContractorCalendar.monthGrid(YearMonth.of(2026, 11), DayOfWeek.MONDAY)
        assertEquals(6, novMonday.first().takeWhile { it == null }.size)
        assertEquals(LocalDate.of(2026, 11, 1), novMonday.first()[6])
        assertEquals(6, novMonday.size)

        val feb = ContractorCalendar.monthGrid(YearMonth.of(2026, 2), DayOfWeek.SUNDAY)
        assertEquals(4, feb.size)
        assertEquals(28, feb.flatten().count { it != null })

        val jan = ContractorCalendar.monthGrid(YearMonth.of(2026, 1), DayOfWeek.SUNDAY)
        assertEquals(4, jan.first().takeWhile { it == null }.size)
        assertEquals(31, jan.flatten().count { it != null })

        val leapFeb = ContractorCalendar.monthGrid(YearMonth.of(2028, 2), DayOfWeek.SUNDAY)
        assertEquals(2, leapFeb.first().takeWhile { it == null }.size)
        assertEquals(29, leapFeb.flatten().count { it != null })
    }

    @Test
    fun bookableSlots_excludePastTimesToday() {
        val now = LocalDateTime.of(2026, 11, 23, 15, 0).atZone(pacific)

        val slots = ContractorCalendar.bookableSlots(now)
        val todaySlots = slots.filter { it.date == LocalDate.of(2026, 11, 23) }

        assertEquals(listOf(16), todaySlots.map { it.start.hour })
        assertEquals(1 + 6 * 5, slots.size)
        assertEquals(7, slots.map { it.date }.distinct().size)
        assertTrue(slots.all { it.start.isAfter(now) })
        assertTrue(slots.all { it.end == it.start.plusHours(2) })
    }

    @Test
    fun bookableSlots_hideSlotStartingExactlyNow() {
        val now = LocalDateTime.of(2026, 11, 23, 10, 0).atZone(pacific)

        val todayHours = ContractorCalendar.bookableSlots(now)
            .filter { it.date == LocalDate.of(2026, 11, 23) }
            .map { it.start.hour }

        assertEquals(listOf(12, 14, 16), todayHours)
    }

    @Test
    fun bookableSlots_rollToTomorrowWhenTodayIsFull() {
        val now = LocalDateTime.of(2026, 11, 23, 16, 30).atZone(pacific)

        val days = ContractorCalendar.bookingDays(now)
        val slots = ContractorCalendar.bookableSlots(now)

        assertEquals(LocalDate.of(2026, 11, 24), days.first())
        assertEquals(7, days.size)
        assertEquals(LocalDate.of(2026, 11, 24), slots.first().date)
        assertEquals(8, slots.first().start.hour)
        assertEquals(35, slots.size)
        assertTrue(slots.none { it.date == LocalDate.of(2026, 11, 23) })
    }

    @Test
    fun dayChipLabel_usesTodayTomorrowThenWeekday() {
        val today = LocalDate.of(2026, 11, 23)

        assertEquals("Today", ContractorCalendar.dayChipLabel(today, today))
        assertEquals("Tomorrow", ContractorCalendar.dayChipLabel(today.plusDays(1), today))
        assertEquals("Wed 25", ContractorCalendar.dayChipLabel(today.plusDays(2), today))
    }

    @Test
    fun formatTimeRange_rendersLocalWindow() {
        val visit = ContractorBooking(
            id = "bk_app_1",
            contractorId = "crew_marcus",
            startsAt = "2026-11-24T18:00:00.000Z",
            endsAt = "2026-11-24T20:00:00.000Z",
        )

        assertEquals("10:00 AM – 12:00 PM", ContractorCalendar.formatTimeRange(visit, pacific))
        assertEquals(
            "10:00 AM – 12:00 PM",
            ContractorCalendar.formatTimeRange(visit.copy(endsAt = ""), pacific),
        )
    }

    @Test
    fun callBookingStart_roundsUpToQuarterHourThenAddsEta() {
        val now = Instant.parse("2026-11-23T18:07:30Z")

        assertEquals(Instant.parse("2026-11-23T18:29:00Z"), ContractorCalendar.callBookingStart(now, 14))
        assertEquals(Instant.parse("2026-11-23T18:45:00Z"), ContractorCalendar.callBookingStart(now, null))
        assertEquals(
            Instant.parse("2026-11-23T18:45:00Z"),
            ContractorCalendar.callBookingStart(Instant.parse("2026-11-23T18:15:00Z"), null),
        )
    }

    @Test
    fun bookingIds_followSharedContract() {
        assertEquals("bk_call_call_1700_ab12", ContractorCalendar.callBookingId("call_1700_ab12"))
        val appId = ContractorCalendar.inAppBookingId(1_700_000_000_000L, Random(42))
        assertTrue(appId, Regex("^bk_app_1700000000000_[a-z0-9]{4}$").matches(appId))
    }

    @Test
    fun toWireMap_normalizesIdsAndMatchesFirestoreContract() {
        val wire = ContractorBooking(
            id = "bk_app_1",
            contractorId = " crew-marcus ",
            trade = "plumbing",
            customerEmail = "Jordan.Rivera@Example.COM",
            startsAt = "2026-11-24T18:00:00Z",
            endsAt = "2026-11-24T20:00:00Z",
            createdAt = "2026-11-23T18:00:00Z",
            estimateCents = 9500L,
        ).toWireMap()

        assertEquals(
            setOf(
                "contractor_id", "contractor_name", "business_name", "trade", "contractor_trade",
                "customer_name", "customer_email", "customer_phone", "description", "address",
                "starts_at", "ends_at", "status", "source", "selection_mode", "summary",
                "created_at", "currency", "estimate_cents", "call_id", "thread_id",
            ),
            wire.keys,
        )
        assertEquals("", wire["customer_phone"])
        assertEquals("crew_marcus", wire["contractor_id"])
        assertEquals("jordan.rivera@example.com", wire["customer_email"])
        assertEquals("plumbing", wire["contractor_trade"])
        assertEquals("booked", wire["status"])
        assertEquals("USD", wire["currency"])
        assertEquals(9500L, wire["estimate_cents"])
    }

    @Test
    fun mergeBookings_keepsOptimisticCopyUntilSyncedAndDedupes() {
        val synced = listOf(booking("bk_1", "2026-11-24T18:00:00Z"))
        val local = listOf(
            booking("bk_1", "2026-11-24T18:00:00Z"),
            booking("bk_2", "2026-11-24T16:00:00Z", contractorId = "crew-marcus"),
            booking("bk_3", "2026-11-24T16:00:00Z", contractorId = "crew_elena"),
        )

        val merged = ContractorCalendar.mergeBookings(synced, local, "crew_marcus")

        assertEquals(listOf("bk_2", "bk_1"), merged.map { it.id })
    }
}
