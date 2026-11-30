package com.sitesight.hybrid.data

import android.Manifest
import android.content.ContentUris
import android.content.ContentValues
import android.content.Context
import android.content.SharedPreferences
import android.content.pm.PackageManager
import android.provider.CalendarContract
import androidx.core.content.ContextCompat
import com.sitesight.hybrid.model.CalendarLinks
import com.sitesight.hybrid.model.ContractorBooking
import com.sitesight.hybrid.model.ContractorCalendar
import com.sitesight.hybrid.model.DeviceCalendar
import com.sitesight.hybrid.model.GoogleCalendarEvent
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.withContext
import java.time.Instant
import java.time.YearMonth
import java.time.ZoneId

data class LinkedCalendar(val id: Long, val name: String)

class DeviceCalendarSync(context: Context) {

    private val appContext = context.applicationContext
    private val resolver get() = appContext.contentResolver
    private val prefs: SharedPreferences = appContext.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
    private val pushLock = Mutex()

    fun hasPermission(): Boolean =
        PERMISSIONS.all { ContextCompat.checkSelfPermission(appContext, it) == PackageManager.PERMISSION_GRANTED }

    fun linkedCalendar(contractorId: String): LinkedCalendar? {
        val id = prefs.getLong(CalendarLinks.prefsKey(contractorId, KEY_CALENDAR_ID), NO_CALENDAR)
        if (id <= 0L) return null
        return LinkedCalendar(id, prefs.getString(CalendarLinks.prefsKey(contractorId, KEY_CALENDAR_NAME), null).orEmpty())
    }

    fun rememberLink(contractorId: String, calendar: DeviceCalendar) {
        val previous = linkedCalendar(contractorId)
        val editor = prefs.edit()
        if (previous?.id != calendar.id) clearMappings(contractorId, editor)
        editor
            .putLong(CalendarLinks.prefsKey(contractorId, KEY_CALENDAR_ID), calendar.id)
            .putString(CalendarLinks.prefsKey(contractorId, KEY_CALENDAR_NAME), calendar.displayName)
            .apply()
    }

    fun forgetLink(contractorId: String) {
        val editor = prefs.edit()
        clearMappings(contractorId, editor)
        editor
            .remove(CalendarLinks.prefsKey(contractorId, KEY_CALENDAR_ID))
            .remove(CalendarLinks.prefsKey(contractorId, KEY_CALENDAR_NAME))
            .apply()
    }

    private fun clearMappings(contractorId: String, editor: SharedPreferences.Editor) {
        val prefix = CalendarLinks.mappingPrefix(contractorId)
        prefs.all.keys.filter { it.startsWith(prefix) }.forEach { editor.remove(it) }
    }

    suspend fun googleCalendars(): List<DeviceCalendar> = withContext(Dispatchers.IO) {
        if (!hasPermission()) return@withContext emptyList()
        val projection = arrayOf(
            CalendarContract.Calendars._ID,
            CalendarContract.Calendars.CALENDAR_DISPLAY_NAME,
            CalendarContract.Calendars.ACCOUNT_NAME,
        )
        val selection = "${CalendarContract.Calendars.ACCOUNT_TYPE} = ? AND ${CalendarContract.Calendars.CALENDAR_ACCESS_LEVEL} >= ?"
        val args = arrayOf(CalendarLinks.GOOGLE_ACCOUNT_TYPE, CalendarContract.Calendars.CAL_ACCESS_OWNER.toString())
        runCatching {
            resolver.query(
                CalendarContract.Calendars.CONTENT_URI,
                projection,
                selection,
                args,
                "${CalendarContract.Calendars.CALENDAR_DISPLAY_NAME} ASC",
            )?.use { cursor ->
                val list = ArrayList<DeviceCalendar>()
                while (cursor.moveToNext()) {
                    list.add(
                        DeviceCalendar(
                            id = cursor.getLong(0),
                            displayName = cursor.getString(1).orEmpty().ifBlank { "Calendar" },
                            accountName = cursor.getString(2).orEmpty(),
                        ),
                    )
                }
                list
            }.orEmpty()
        }.getOrDefault(emptyList())
    }

    suspend fun monthEvents(calendarId: Long, month: YearMonth, zone: ZoneId): List<GoogleCalendarEvent> =
        withContext(Dispatchers.IO) {
            if (!hasPermission()) return@withContext emptyList()
            val (from, to) = CalendarLinks.monthWindow(month, zone)
            val builder = CalendarContract.Instances.CONTENT_URI.buildUpon()
            ContentUris.appendId(builder, from.toEpochMilli())
            ContentUris.appendId(builder, to.toEpochMilli())
            val projection = arrayOf(
                CalendarContract.Instances.EVENT_ID,
                CalendarContract.Instances.TITLE,
                CalendarContract.Instances.BEGIN,
                CalendarContract.Instances.END,
                CalendarContract.Instances.ALL_DAY,
                CalendarContract.Instances.DESCRIPTION,
            )
            val selection = "${CalendarContract.Instances.CALENDAR_ID} = ? AND " +
                "(${CalendarContract.Instances.STATUS} IS NULL OR ${CalendarContract.Instances.STATUS} != ?)"
            val args = arrayOf(calendarId.toString(), CalendarContract.Events.STATUS_CANCELED.toString())
            runCatching {
                resolver.query(builder.build(), projection, selection, args, "${CalendarContract.Instances.BEGIN} ASC")?.use { cursor ->
                    val list = ArrayList<GoogleCalendarEvent>()
                    while (cursor.moveToNext()) {
                        if (CalendarLinks.hasMarker(cursor.getString(5))) continue
                        val begin = Instant.ofEpochMilli(cursor.getLong(2))
                        val end = Instant.ofEpochMilli(cursor.getLong(3))
                        list.add(
                            GoogleCalendarEvent(
                                id = cursor.getLong(0),
                                title = cursor.getString(1).orEmpty().ifBlank { "Busy" },
                                begin = begin,
                                end = if (end.isAfter(begin)) end else begin,
                                allDay = cursor.getInt(4) == 1,
                            ),
                        )
                    }
                    list
                }.orEmpty()
            }.getOrDefault(emptyList())
        }

    suspend fun pushBookings(contractorId: String, bookings: List<ContractorBooking>, zone: ZoneId, now: Instant = Instant.now()) {
        pushLock.withLock {
            withContext(Dispatchers.IO) {
                val calendar = linkedCalendar(contractorId) ?: return@withContext
                if (!hasPermission()) return@withContext
                bookings
                    .filter { CalendarLinks.inSyncWindow(it, now) }
                    .forEach { booking -> runCatching { pushOne(contractorId, calendar.id, booking, zone) } }
            }
        }
    }

    private fun pushOne(contractorId: String, calendarId: Long, booking: ContractorBooking, zone: ZoneId) {
        val key = CalendarLinks.mappingKey(contractorId, booking.id)
        val fingerprint = CalendarLinks.fingerprint(booking)
        val mapped = CalendarLinks.parseMapping(prefs.getString(key, null))
        if (mapped != null && mapped.second == fingerprint) return
        val knownId = mapped?.first
        if (booking.status == ContractorCalendar.STATUS_CANCELLED) {
            val eventId = knownId ?: findByMarker(calendarId, booking.id)
            if (eventId != null) deleteEvent(eventId)
            prefs.edit().putString(key, CalendarLinks.mappingValue(null, fingerprint)).apply()
            return
        }
        val start = booking.startInstant() ?: return
        val end = booking.endInstant()?.takeIf { it.isAfter(start) } ?: start.plus(ContractorCalendar.SLOT_LENGTH)
        val values = ContentValues().apply {
            put(CalendarContract.Events.TITLE, CalendarLinks.eventTitle(booking))
            put(CalendarContract.Events.DESCRIPTION, CalendarLinks.eventDescription(booking))
            put(CalendarContract.Events.DTSTART, start.toEpochMilli())
            put(CalendarContract.Events.DTEND, end.toEpochMilli())
            put(CalendarContract.Events.EVENT_TIMEZONE, zone.id)
        }
        val updatedId = (knownId ?: findByMarker(calendarId, booking.id))?.takeIf { updateEvent(it, values) }
        val eventId = updatedId ?: insertEvent(calendarId, values) ?: return
        prefs.edit().putString(key, CalendarLinks.mappingValue(eventId, fingerprint)).apply()
    }

    private fun updateEvent(eventId: Long, values: ContentValues): Boolean =
        resolver.update(ContentUris.withAppendedId(CalendarContract.Events.CONTENT_URI, eventId), values, null, null) > 0

    private fun insertEvent(calendarId: Long, values: ContentValues): Long? {
        val insertValues = ContentValues(values).apply { put(CalendarContract.Events.CALENDAR_ID, calendarId) }
        val uri = resolver.insert(CalendarContract.Events.CONTENT_URI, insertValues) ?: return null
        return runCatching { ContentUris.parseId(uri) }.getOrNull()?.takeIf { it > 0 }
    }

    private fun deleteEvent(eventId: Long) {
        resolver.delete(ContentUris.withAppendedId(CalendarContract.Events.CONTENT_URI, eventId), null, null)
    }

    private fun findByMarker(calendarId: Long, bookingId: String): Long? {
        val projection = arrayOf(CalendarContract.Events._ID, CalendarContract.Events.DESCRIPTION)
        val selection = "${CalendarContract.Events.CALENDAR_ID} = ? AND ${CalendarContract.Events.DELETED} = 0 AND " +
            "${CalendarContract.Events.DESCRIPTION} LIKE ?"
        val args = arrayOf(calendarId.toString(), "%${CalendarLinks.marker(bookingId)}%")
        return resolver.query(CalendarContract.Events.CONTENT_URI, projection, selection, args, null)?.use { cursor ->
            var match: Long? = null
            while (match == null && cursor.moveToNext()) {
                if (CalendarLinks.parseBookingMarker(cursor.getString(1)) == bookingId) match = cursor.getLong(0)
            }
            match
        }
    }

    companion object {
        const val PREFS_NAME = "sitesight_google_calendar"
        private const val KEY_CALENDAR_ID = "calendar_id"
        private const val KEY_CALENDAR_NAME = "calendar_name"
        private const val NO_CALENDAR = -1L
        val PERMISSIONS: Array<String> = arrayOf(Manifest.permission.READ_CALENDAR, Manifest.permission.WRITE_CALENDAR)
    }
}
