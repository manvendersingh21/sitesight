package com.sitesight.hybrid.model

import java.time.Duration
import java.time.Instant
import java.time.LocalDate
import java.time.YearMonth
import java.time.ZoneId
import java.time.ZoneOffset

data class GoogleCalendarEvent(
    val id: Long,
    val title: String,
    val begin: Instant,
    val end: Instant,
    val allDay: Boolean,
)

data class DeviceCalendar(
    val id: Long,
    val displayName: String,
    val accountName: String,
)

data class CalendarLinkDoc(
    val writer: String? = null,
    val webLinkedAt: String? = null,
    val androidLinkedAt: String? = null,
)

data class GoogleCalendarLinkUi(
    val linkedCalendarId: Long? = null,
    val linkedCalendarName: String = "",
    val link: CalendarLinkDoc? = null,
    val events: List<GoogleCalendarEvent> = emptyList(),
    val eventsMonth: YearMonth? = null,
    val choices: List<DeviceCalendar>? = null,
    val isLoading: Boolean = false,
) {
    val isLinked: Boolean get() = linkedCalendarId != null

    val pushesFromHere: Boolean get() = isLinked && CalendarLinks.shouldPush(link?.writer)
}

object CalendarLinks {
    const val COLLECTION = "calendar_links"
    const val WRITER_WEB = "web"
    const val WRITER_ANDROID = "android"
    const val GOOGLE_ACCOUNT_TYPE = "com.google"
    const val MARKER_PREFIX = "sitesight_booking:"
    const val CARD_LABEL = "Google Calendar"
    const val EVENT_TITLE_PREFIX = "SiteSight"
    private const val NO_EVENT_ID = -1L

    val SYNC_PAST: Duration = Duration.ofDays(7)
    val SYNC_FUTURE: Duration = Duration.ofDays(60)

    fun shouldPush(writer: String?, platform: String = WRITER_ANDROID): Boolean = writer == platform

    fun platformLabel(writer: String?): String = when (writer) {
        WRITER_WEB -> "web app"
        WRITER_ANDROID -> "Android app"
        else -> "other app"
    }

    fun syncingElsewhereText(writer: String?): String = "Syncing to Google from your ${platformLabel(writer)}"

    fun marker(bookingId: String): String = MARKER_PREFIX + bookingId

    fun eventDescription(booking: ContractorBooking): String =
        listOf(booking.description.trim(), marker(booking.id)).filter { it.isNotEmpty() }.joinToString("\n")

    fun parseBookingMarker(description: String?): String? {
        val text = description ?: return null
        val start = text.lastIndexOf(MARKER_PREFIX)
        if (start < 0) return null
        val id = text.substring(start + MARKER_PREFIX.length).takeWhile { !it.isWhitespace() }
        return id.ifEmpty { null }
    }

    fun hasMarker(description: String?): Boolean = parseBookingMarker(description) != null

    fun eventTitle(booking: ContractorBooking): String {
        if (booking.isPersonal) return ContractorCalendar.personalTitle(booking)
        val who = firstNameOf(booking.customerName).ifBlank {
            booking.description.trim().take(40).ifBlank { "Visit" }
        }
        return "$EVENT_TITLE_PREFIX · $who · ${ServiceTrade.fromWire(booking.trade).displayLabel}"
    }

    fun inSyncWindow(booking: ContractorBooking, now: Instant): Boolean {
        val start = booking.startInstant() ?: return false
        return !start.isBefore(now.minus(SYNC_PAST)) && !start.isAfter(now.plus(SYNC_FUTURE))
    }

    fun fingerprint(booking: ContractorBooking): String =
        listOf(
            eventTitle(booking),
            eventDescription(booking),
            booking.startInstant()?.toEpochMilli()?.toString().orEmpty(),
            booking.endInstant()?.toEpochMilli()?.toString().orEmpty(),
            if (booking.status == ContractorCalendar.STATUS_CANCELLED) "x" else "o",
        ).joinToString("\u0001").hashCode().toUInt().toString(16)

    fun mappingValue(eventId: Long?, fingerprint: String): String = "${eventId ?: NO_EVENT_ID}|$fingerprint"

    fun parseMapping(raw: String?): Pair<Long?, String>? {
        val text = raw ?: return null
        val id = text.substringBefore('|', "").toLongOrNull() ?: return null
        val fingerprint = text.substringAfter('|', "")
        return (id.takeIf { it > 0 }) to fingerprint
    }

    fun prefsKey(contractorId: String, name: String): String = "${normalizeContractorId(contractorId)}:$name"

    fun mappingKey(contractorId: String, bookingId: String): String = prefsKey(contractorId, "map:$bookingId")

    fun mappingPrefix(contractorId: String): String = prefsKey(contractorId, "map:")

    fun monthWindow(month: YearMonth, zone: ZoneId): Pair<Instant, Instant> {
        val start = month.atDay(1).atStartOfDay(zone).toInstant().minus(Duration.ofDays(1))
        val end = month.plusMonths(1).atDay(1).atStartOfDay(zone).toInstant().plus(Duration.ofDays(1))
        return start to end
    }

    fun localDateOf(event: GoogleCalendarEvent, zone: ZoneId): LocalDate =
        if (event.allDay) event.begin.atZone(ZoneOffset.UTC).toLocalDate() else event.begin.atZone(zone).toLocalDate()

    fun groupByLocalDay(events: List<GoogleCalendarEvent>, zone: ZoneId): Map<LocalDate, List<GoogleCalendarEvent>> =
        events.sortedWith(compareBy<GoogleCalendarEvent>({ it.begin }, { it.id })).groupBy { localDateOf(it, zone) }

    fun formatEventTime(event: GoogleCalendarEvent, zone: ZoneId): String =
        if (event.allDay) {
            "All day"
        } else {
            "${ContractorCalendar.formatTime(event.begin, zone)} – ${ContractorCalendar.formatTime(event.end, zone)}"
        }
}
