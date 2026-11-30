package com.sitesight.hybrid.model

import java.time.DayOfWeek
import java.time.Duration
import java.time.Instant
import java.time.LocalDate
import java.time.OffsetDateTime
import java.time.YearMonth
import java.time.ZoneId
import java.time.ZoneOffset
import java.time.ZonedDateTime
import java.time.format.DateTimeFormatter
import java.time.temporal.TemporalAdjusters
import java.util.Locale
import kotlin.random.Random

data class ContractorBooking(
    val id: String,
    val contractorId: String,
    val contractorName: String = "",
    val businessName: String = "",
    val trade: String = "",
    val customerName: String = "",
    val customerEmail: String = "",
    val customerPhone: String = "",
    val description: String = "",
    val address: String = "",
    val startsAt: String = "",
    val endsAt: String = "",
    val status: String = ContractorCalendar.STATUS_BOOKED,
    val source: String = ContractorCalendar.SOURCE_IN_APP,
    val selectionMode: String = ContractorCalendar.SELECTION_SPECIFIC,
    val summary: String = "",
    val createdAt: String = "",
    val currency: String = "USD",
    val estimateCents: Long = 0L,
    val callId: String? = null,
    val threadId: String? = null,
) {
    val isOpen: Boolean
        get() = status != ContractorCalendar.STATUS_DONE && status != ContractorCalendar.STATUS_CANCELLED

    val isPersonal: Boolean
        get() = source == ContractorCalendar.SOURCE_PERSONAL

    val hasCustomer: Boolean
        get() = !isPersonal && customerEmail.isNotBlank()

    val statusLabel: String
        get() = when (status) {
            ContractorCalendar.STATUS_REQUESTED -> "Requested"
            ContractorCalendar.STATUS_CONFIRMED -> "Confirmed"
            ContractorCalendar.STATUS_RESCHEDULED -> "New time"
            ContractorCalendar.STATUS_DONE -> "Done"
            ContractorCalendar.STATUS_CANCELLED -> "Cancelled"
            else -> "Booked"
        }

    val sourceLabel: String
        get() = when (source) {
            ContractorCalendar.SOURCE_LIVE_CALL -> "Accepted live call"
            ContractorCalendar.SOURCE_AI_CALL -> "AI receptionist"
            ContractorCalendar.SOURCE_VOICE -> "Voice booking"
            ContractorCalendar.SOURCE_PERSONAL -> ContractorCalendar.PERSONAL_LABEL
            else -> "In-app booking"
        }

    fun startInstant(): Instant? =
        ContractorCalendar.parseInstant(startsAt) ?: ContractorCalendar.parseInstant(createdAt)

    fun endInstant(): Instant? =
        ContractorCalendar.parseInstant(endsAt) ?: startInstant()?.plus(ContractorCalendar.SLOT_LENGTH)

    fun toWireMap(): Map<String, Any?> = mapOf(
        "contractor_id" to normalizeContractorId(contractorId),
        "contractor_name" to contractorName,
        "business_name" to businessName,
        "trade" to trade,
        "contractor_trade" to trade,
        "customer_name" to customerName,
        "customer_email" to customerEmail.trim().lowercase(),
        "customer_phone" to "",
        "description" to description,
        "address" to address,
        "starts_at" to startsAt,
        "ends_at" to endsAt,
        "status" to status,
        "source" to source,
        "selection_mode" to selectionMode,
        "summary" to summary,
        "created_at" to createdAt,
        "currency" to currency,
        "estimate_cents" to estimateCents,
        "call_id" to callId,
        "thread_id" to threadId,
    )
}

data class BookingSlot(
    val start: ZonedDateTime,
    val end: ZonedDateTime,
) {
    val date: LocalDate get() = start.toLocalDate()
}

enum class BookingEditPlan { NO_CHANGE, QUIET_UPDATE, RESCHEDULE_WITH_NOTICE }

object ContractorCalendar {
    const val STATUS_BOOKED = "booked"
    const val STATUS_REQUESTED = "requested"
    const val STATUS_CONFIRMED = "confirmed"
    const val STATUS_RESCHEDULED = "rescheduled"
    const val STATUS_DONE = "done"
    const val STATUS_CANCELLED = "cancelled"
    const val SOURCE_IN_APP = "in_app_booking"
    const val SOURCE_LIVE_CALL = "live_call_accept"
    const val SOURCE_AI_CALL = "ai_call"
    const val SELECTION_AI_CALL = "ai_call"
    const val SOURCE_VOICE = "voice_booking"
    const val SELECTION_SPECIFIC = "specific"
    const val SOURCE_PERSONAL = "personal"
    const val SELECTION_PERSONAL = "personal"
    const val PERSONAL_LABEL = "Personal"
    const val PERSONAL_SEPARATOR = " · "
    const val EDIT_MINUTE_STEP = 5
    val EDIT_DURATION_MINUTES: List<Int> = listOf(30, 60, 90, 120, 180, 240)
    const val DEFAULT_CALL_LEAD_MINUTES = 30

    val SLOT_LENGTH: Duration = Duration.ofHours(2)
    val SLOT_START_HOURS: List<Int> = listOf(8, 10, 12, 14, 16)
    val FIRST_DAY_OF_WEEK: DayOfWeek = DayOfWeek.SUNDAY

    private val timeFormatter: DateTimeFormatter = DateTimeFormatter.ofPattern("h:mm a", Locale.US)
    private val agendaDayFormatter: DateTimeFormatter = DateTimeFormatter.ofPattern("EEEE, MMM d", Locale.US)
    private val chipDayFormatter: DateTimeFormatter = DateTimeFormatter.ofPattern("EEE d", Locale.US)
    private val monthFormatter: DateTimeFormatter = DateTimeFormatter.ofPattern("MMMM yyyy", Locale.US)
    private val wireFormatter: DateTimeFormatter =
        DateTimeFormatter.ofPattern("yyyy-MM-dd'T'HH:mm:ss.SSS'Z'", Locale.US).withZone(ZoneOffset.UTC)
    private const val ID_ALPHABET = "abcdefghijklmnopqrstuvwxyz0123456789"
    private val QUARTER_HOUR_MS: Long = Duration.ofMinutes(15).toMillis()

    fun parseInstant(raw: String?): Instant? {
        val text = raw?.trim().orEmpty()
        if (text.isEmpty()) return null
        return runCatching { Instant.parse(text) }.getOrNull()
            ?: runCatching { OffsetDateTime.parse(text).toInstant() }.getOrNull()
    }

    fun wireTimestamp(instant: Instant): String = wireFormatter.format(instant)

    fun localDateOf(booking: ContractorBooking, zone: ZoneId): LocalDate? =
        booking.startInstant()?.atZone(zone)?.toLocalDate()

    fun sortByStart(bookings: List<ContractorBooking>): List<ContractorBooking> =
        bookings
            .filter { it.startInstant() != null }
            .sortedWith(compareBy<ContractorBooking>({ it.startInstant() }, { it.id }))

    fun groupByLocalDay(
        bookings: List<ContractorBooking>,
        zone: ZoneId,
    ): Map<LocalDate, List<ContractorBooking>> =
        sortByStart(bookings)
            .groupBy { requireNotNull(localDateOf(it, zone)) }

    fun countOn(grouped: Map<LocalDate, List<ContractorBooking>>, date: LocalDate): Int =
        grouped[date]?.size ?: 0

    fun weekStart(date: LocalDate, firstDayOfWeek: DayOfWeek = FIRST_DAY_OF_WEEK): LocalDate =
        date.with(TemporalAdjusters.previousOrSame(firstDayOfWeek))

    fun countInWeek(
        grouped: Map<LocalDate, List<ContractorBooking>>,
        date: LocalDate,
        firstDayOfWeek: DayOfWeek = FIRST_DAY_OF_WEEK,
    ): Int {
        val start = weekStart(date, firstDayOfWeek)
        return (0L until 7L).sumOf { countOn(grouped, start.plusDays(it)) }
    }

    fun monthGrid(
        yearMonth: YearMonth,
        firstDayOfWeek: DayOfWeek = FIRST_DAY_OF_WEEK,
    ): List<List<LocalDate?>> {
        val first = yearMonth.atDay(1)
        val leadingBlanks = (first.dayOfWeek.value - firstDayOfWeek.value + 7) % 7
        val cells = ArrayList<LocalDate?>()
        repeat(leadingBlanks) { cells.add(null) }
        for (day in 1..yearMonth.lengthOfMonth()) {
            cells.add(yearMonth.atDay(day))
        }
        while (cells.size % 7 != 0) {
            cells.add(null)
        }
        return cells.chunked(7)
    }

    fun weekdayHeaders(firstDayOfWeek: DayOfWeek = FIRST_DAY_OF_WEEK): List<String> =
        (0L until 7L).map { offset ->
            firstDayOfWeek.plus(offset).name.take(3).lowercase().replaceFirstChar { it.titlecase(Locale.US) }
        }

    fun slotsOn(date: LocalDate, now: ZonedDateTime): List<BookingSlot> =
        SLOT_START_HOURS.mapNotNull { hour ->
            val start = date.atTime(hour, 0).atZone(now.zone)
            if (start.isAfter(now)) BookingSlot(start, start.plus(SLOT_LENGTH)) else null
        }

    fun bookingDays(now: ZonedDateTime, dayCount: Int = 7): List<LocalDate> {
        val today = now.toLocalDate()
        val firstDay = if (slotsOn(today, now).isEmpty()) today.plusDays(1) else today
        return (0 until dayCount).map { firstDay.plusDays(it.toLong()) }
    }

    fun bookableSlots(now: ZonedDateTime, dayCount: Int = 7): List<BookingSlot> =
        bookingDays(now, dayCount).flatMap { slotsOn(it, now) }

    fun dayChipLabel(date: LocalDate, today: LocalDate): String = when (date) {
        today -> "Today"
        today.plusDays(1) -> "Tomorrow"
        else -> chipDayFormatter.format(date)
    }

    fun formatTime(instant: Instant, zone: ZoneId): String = timeFormatter.format(instant.atZone(zone))

    fun formatTimeRange(booking: ContractorBooking, zone: ZoneId): String {
        val start = booking.startInstant() ?: return ""
        val end = booking.endInstant() ?: start.plus(SLOT_LENGTH)
        return "${formatTime(start, zone)} – ${formatTime(end, zone)}"
    }

    fun formatSlot(slot: BookingSlot): String =
        "${timeFormatter.format(slot.start)} – ${timeFormatter.format(slot.end)}"

    fun formatAgendaDay(date: LocalDate): String = agendaDayFormatter.format(date)

    fun formatMonth(yearMonth: YearMonth): String = monthFormatter.format(yearMonth)

    fun clientCountLabel(count: Int): String = if (count == 1) "1 client" else "$count clients"

    fun roundUpToQuarterHour(now: Instant): Instant {
        val ms = now.toEpochMilli()
        val rounded = ((ms + QUARTER_HOUR_MS - 1) / QUARTER_HOUR_MS) * QUARTER_HOUR_MS
        return Instant.ofEpochMilli(rounded)
    }

    fun callBookingStart(now: Instant, etaMinutes: Int?): Instant {
        val lead = etaMinutes?.takeIf { it > 0 } ?: DEFAULT_CALL_LEAD_MINUTES
        return roundUpToQuarterHour(now).plus(Duration.ofMinutes(lead.toLong()))
    }

    fun overlaps(slot: BookingSlot, booking: ContractorBooking): Boolean {
        val start = booking.startInstant() ?: return false
        val end = booking.endInstant() ?: start.plus(SLOT_LENGTH)
        return start.isBefore(slot.end.toInstant()) && end.isAfter(slot.start.toInstant())
    }

    fun nextFreeSlot(now: ZonedDateTime, existing: List<ContractorBooking>, dayCount: Int = 14): BookingSlot? {
        val busy = existing.filter { it.isOpen }
        return bookableSlots(now, dayCount).firstOrNull { slot -> busy.none { overlaps(slot, it) } }
    }

    fun freeSlots(now: ZonedDateTime, existing: List<ContractorBooking>, ignoreId: String? = null, dayCount: Int = 7): List<BookingSlot> {
        val busy = existing.filter { it.isOpen && it.id != ignoreId }
        return bookableSlots(now, dayCount).filter { slot -> busy.none { overlaps(slot, it) } }
    }

    fun formatWhen(instant: Instant, zone: ZoneId): String =
        "${formatAgendaDay(instant.atZone(zone).toLocalDate())} · ${formatTime(instant, zone)}"

    fun callBookingId(callId: String): String = "bk_call_$callId"

    fun personalEventId(contractorId: String, epochMillis: Long): String =
        "bk_personal_${normalizeContractorId(contractorId)}_$epochMillis"

    fun personalDescription(title: String, note: String): String {
        val cleanTitle = title.trim()
        val cleanNote = note.trim()
        return if (cleanNote.isEmpty()) cleanTitle else "$cleanTitle$PERSONAL_SEPARATOR$cleanNote"
    }

    fun personalTitle(booking: ContractorBooking): String =
        booking.description.substringBefore(PERSONAL_SEPARATOR).trim().ifBlank { PERSONAL_LABEL }

    fun newPersonalEvent(
        contractorId: String,
        contractorName: String,
        businessName: String,
        trade: String,
        title: String,
        note: String,
        start: Instant,
        end: Instant,
        epochMillis: Long,
    ): ContractorBooking {
        val description = personalDescription(title, note)
        return ContractorBooking(
            id = personalEventId(contractorId, epochMillis),
            contractorId = normalizeContractorId(contractorId),
            contractorName = contractorName,
            businessName = businessName,
            trade = trade,
            customerName = "",
            customerEmail = "",
            customerPhone = "",
            description = description,
            address = "",
            startsAt = wireTimestamp(start),
            endsAt = wireTimestamp(if (end.isAfter(start)) end else start.plus(SLOT_LENGTH)),
            status = STATUS_CONFIRMED,
            source = SOURCE_PERSONAL,
            selectionMode = SELECTION_PERSONAL,
            summary = description,
            createdAt = wireTimestamp(Instant.ofEpochMilli(epochMillis)),
        )
    }

    fun withCustomers(bookings: List<ContractorBooking>): List<ContractorBooking> =
        bookings.filter { it.customerEmail.isNotBlank() }

    fun agendaBookings(bookings: List<ContractorBooking>): List<ContractorBooking> =
        bookings.filterNot { it.isPersonal && it.status == STATUS_CANCELLED }

    fun editPlan(
        original: ContractorBooking,
        start: Instant,
        end: Instant,
        description: String,
    ): BookingEditPlan {
        val timeChanged = original.startInstant() != start || original.endInstant() != end
        val textChanged = original.description.trim() != description.trim()
        return when {
            timeChanged && original.hasCustomer -> BookingEditPlan.RESCHEDULE_WITH_NOTICE
            timeChanged || textChanged -> BookingEditPlan.QUIET_UPDATE
            else -> BookingEditPlan.NO_CHANGE
        }
    }

    fun snapToMinuteStep(minute: Int, step: Int = EDIT_MINUTE_STEP): Int {
        val snapped = ((minute + step / 2) / step) * step
        return snapped.coerceIn(0, 60 - step)
    }

    fun durationLabel(minutes: Long): String = when {
        minutes < 60 -> "${minutes}m"
        minutes % 60 == 0L -> "${minutes / 60}h"
        else -> "${minutes / 60}h ${minutes % 60}m"
    }

    fun inAppBookingId(epochMillis: Long, random: Random = Random.Default): String {
        val suffix = (1..4).map { ID_ALPHABET[random.nextInt(ID_ALPHABET.length)] }.joinToString("")
        return "bk_app_${epochMillis}_$suffix"
    }

    fun mergeBookings(
        synced: List<ContractorBooking>,
        local: List<ContractorBooking>,
        contractorId: String,
    ): List<ContractorBooking> {
        val normId = normalizeContractorId(contractorId)
        val syncedIds = synced.map { it.id }.toSet()
        val pending = local.filter { normalizeContractorId(it.contractorId) == normId && it.id !in syncedIds }
        return sortByStart(
            (synced.filter { normalizeContractorId(it.contractorId) == normId } + pending)
                .distinctBy { it.id },
        )
    }
}
