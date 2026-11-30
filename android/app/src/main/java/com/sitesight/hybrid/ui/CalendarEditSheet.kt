package com.sitesight.hybrid.ui

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.clickable
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.CalendarMonth
import androidx.compose.material.icons.rounded.Schedule
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.DatePicker
import androidx.compose.material3.DatePickerDialog
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.FilterChip
import androidx.compose.material3.Icon
import androidx.compose.material3.ModalBottomSheet
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.TimePicker
import androidx.compose.material3.rememberDatePickerState
import androidx.compose.material3.rememberModalBottomSheetState
import androidx.compose.material3.rememberTimePickerState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.sitesight.hybrid.model.ContractorBooking
import com.sitesight.hybrid.model.ContractorCalendar
import java.time.Duration
import java.time.Instant
import java.time.LocalDate
import java.time.LocalTime
import java.time.ZoneId
import java.time.ZoneOffset
import java.time.ZonedDateTime
import java.time.format.DateTimeFormatter
import java.util.Locale

private val sheetDateFormatter: DateTimeFormatter = DateTimeFormatter.ofPattern("EEE, MMM d, yyyy", Locale.US)
private val sheetTimeFormatter: DateTimeFormatter = DateTimeFormatter.ofPattern("h:mm a", Locale.US)

private fun stepTime(time: LocalTime, deltaMinutes: Long): LocalTime {
    val step = ContractorCalendar.EDIT_MINUTE_STEP.toLong()
    val base = time.withSecond(0).withNano(0)
    val floor = base.withMinute((base.minute / step.toInt()) * step.toInt())
    if (floor == time) return floor.plusMinutes(deltaMinutes)
    return when (deltaMinutes) {
        step -> floor.plusMinutes(step)
        -step -> floor
        else -> floor.plusMinutes(deltaMinutes)
    }
}

private fun defaultPersonalStart(date: LocalDate, zone: ZoneId): LocalTime {
    val now = ZonedDateTime.now(zone)
    if (date != now.toLocalDate() || now.hour < 8) return LocalTime.of(9, 0)
    return if (now.hour >= 23) LocalTime.of(23, 0) else LocalTime.of(now.hour + 1, 0)
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun BookingEditSheet(
    booking: ContractorBooking,
    zone: ZoneId,
    onDismiss: () -> Unit,
    onSave: (Instant, Instant, String) -> Unit,
    onConfirm: () -> Unit,
    onDone: () -> Unit,
    onCancelVisit: () -> Unit,
) {
    val original = remember(booking.id) { booking.startInstant()?.atZone(zone) ?: ZonedDateTime.now(zone) }
    val keepDuration = remember(booking.id) {
        val start = booking.startInstant()
        val end = booking.endInstant()
        if (start != null && end != null && end.isAfter(start)) Duration.between(start, end) else ContractorCalendar.SLOT_LENGTH
    }
    var date by remember(booking.id) { mutableStateOf(original.toLocalDate()) }
    var time by remember(booking.id) { mutableStateOf(original.toLocalTime()) }
    var durationMinutes by remember(booking.id) { mutableStateOf<Int?>(null) }
    var notes by remember(booking.id) { mutableStateOf(booking.description) }
    var confirmCancel by remember(booking.id) { mutableStateOf(false) }
    val personal = booking.isPersonal

    ModalBottomSheet(
        onDismissRequest = onDismiss,
        sheetState = rememberModalBottomSheetState(skipPartiallyExpanded = true),
        containerColor = Color.White,
    ) {
        Column(
            modifier = Modifier
                .fillMaxWidth()
                .imePadding()
                .verticalScroll(rememberScrollState())
                .padding(horizontal = 18.dp, vertical = 6.dp),
            verticalArrangement = Arrangement.spacedBy(12.dp),
        ) {
            Text(
                text = if (personal) ContractorCalendar.personalTitle(booking) else booking.customerName.ifBlank { "Customer visit" },
                fontSize = 20.sp,
                fontWeight = FontWeight.Bold,
                color = SiteSightColors.TextPrimary,
            )
            Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                StatusPill(
                    booking.sourceLabel,
                    if (personal) SiteSightColors.VioletSurface else SiteSightColors.SageSurface,
                    if (personal) SiteSightColors.Violet else SiteSightColors.OnDeviceText,
                )
                StatusPill(booking.statusLabel, SiteSightColors.SkySurface, SiteSightColors.InCloudText)
            }

            if (booking.isOpen) {
                WhenFields(
                    date = date,
                    time = time,
                    onDate = { date = it },
                    onTime = { time = it },
                )

                SectionLabel("Length")
                DurationChips(
                    selected = durationMinutes,
                    keepLabel = "Keep ${ContractorCalendar.durationLabel(keepDuration.toMinutes())}",
                    onSelect = { durationMinutes = it },
                )
            } else {
                Text(
                    "${ContractorCalendar.formatTimeRange(booking, zone)} · ${booking.statusLabel}. Only notes can change now.",
                    fontSize = 13.sp,
                    color = SiteSightColors.TextSecondary,
                )
            }

            OutlinedTextField(
                value = notes,
                onValueChange = { notes = it.take(2000) },
                label = { Text(if (personal) "Title and notes" else "Notes for this visit") },
                minLines = 2,
                maxLines = 5,
                modifier = Modifier.fillMaxWidth(),
            )

            if (booking.hasCustomer && booking.isOpen) {
                Text(
                    "Changing the time tells the customer the new time in chat.",
                    fontSize = 12.sp,
                    color = SiteSightColors.TextSecondary,
                )
            }

            GradientButton(
                onClick = {
                    val start = date.atTime(time).atZone(zone).toInstant()
                    val length = durationMinutes?.let { Duration.ofMinutes(it.toLong()) } ?: keepDuration
                    onSave(start, start.plus(length), notes)
                },
                shape = RoundedCornerShape(14.dp),
                modifier = Modifier.fillMaxWidth(),
            ) {
                Text("Save", fontWeight = FontWeight.Bold)
            }

            Row(
                modifier = Modifier.fillMaxWidth().horizontalScroll(rememberScrollState()),
                horizontalArrangement = Arrangement.spacedBy(8.dp),
            ) {
                val awaitingConfirm = booking.status == ContractorCalendar.STATUS_REQUESTED ||
                    booking.status == ContractorCalendar.STATUS_RESCHEDULED ||
                    booking.status == ContractorCalendar.STATUS_BOOKED
                if (booking.hasCustomer && awaitingConfirm) {
                    OutlinedButton(onClick = onConfirm, shape = RoundedCornerShape(12.dp)) {
                        Text("Confirm", color = SiteSightColors.Emerald, fontWeight = FontWeight.SemiBold)
                    }
                }
                if (booking.isOpen) {
                    OutlinedButton(onClick = onDone, shape = RoundedCornerShape(12.dp)) {
                        Text("Mark done", color = SiteSightColors.Sky, fontWeight = FontWeight.SemiBold)
                    }
                }
                if (booking.hasCustomer && booking.isOpen) {
                    OutlinedButton(
                        onClick = { confirmCancel = true },
                        shape = RoundedCornerShape(12.dp),
                        border = BorderStroke(1.dp, SiteSightColors.CoralSurface),
                    ) {
                        Text("Cancel visit", color = SiteSightColors.Coral, fontWeight = FontWeight.SemiBold)
                    }
                }
                if (personal && booking.status != ContractorCalendar.STATUS_CANCELLED) {
                    OutlinedButton(
                        onClick = { confirmCancel = true },
                        shape = RoundedCornerShape(12.dp),
                        border = BorderStroke(1.dp, SiteSightColors.CoralSurface),
                    ) {
                        Text("Delete", color = SiteSightColors.Coral, fontWeight = FontWeight.SemiBold)
                    }
                }
            }
            Spacer(Modifier.height(12.dp))
        }
    }

    if (confirmCancel) {
        AlertDialog(
            onDismissRequest = { confirmCancel = false },
            containerColor = Color.White,
            title = { Text(if (personal) "Delete this event?" else "Cancel this visit?") },
            text = {
                Text(
                    if (personal) {
                        "It will be removed from your calendar."
                    } else {
                        "${booking.customerName.ifBlank { "The customer" }} gets a message that the visit is cancelled."
                    },
                )
            },
            confirmButton = {
                TextButton(onClick = {
                    confirmCancel = false
                    onCancelVisit()
                }) { Text(if (personal) "Delete" else "Cancel visit", color = SiteSightColors.Coral, fontWeight = FontWeight.Bold) }
            },
            dismissButton = { TextButton(onClick = { confirmCancel = false }) { Text("Keep") } },
        )
    }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun PersonalEventSheet(
    date: LocalDate,
    zone: ZoneId,
    onDismiss: () -> Unit,
    onAdd: (String, String, Instant, Instant) -> Unit,
) {
    var day by remember(date) { mutableStateOf(date) }
    var time by remember(date) { mutableStateOf(defaultPersonalStart(date, zone)) }
    var durationMinutes by remember(date) { mutableStateOf<Int?>(60) }
    var title by remember(date) { mutableStateOf("") }
    var note by remember(date) { mutableStateOf("") }

    ModalBottomSheet(
        onDismissRequest = onDismiss,
        sheetState = rememberModalBottomSheetState(skipPartiallyExpanded = true),
        containerColor = Color.White,
    ) {
        Column(
            modifier = Modifier
                .fillMaxWidth()
                .imePadding()
                .verticalScroll(rememberScrollState())
                .padding(horizontal = 18.dp, vertical = 6.dp),
            verticalArrangement = Arrangement.spacedBy(12.dp),
        ) {
            Text("Add personal event", fontSize = 20.sp, fontWeight = FontWeight.Bold, color = SiteSightColors.TextPrimary)
            Text(
                "Only you see it. It blocks the time so the AI receptionist won't book over it.",
                fontSize = 12.sp,
                color = SiteSightColors.TextSecondary,
            )
            OutlinedTextField(
                value = title,
                onValueChange = { title = it.take(120) },
                label = { Text("Title") },
                placeholder = { Text("e.g. Supply run, Dentist") },
                singleLine = true,
                modifier = Modifier.fillMaxWidth(),
            )
            WhenFields(date = day, time = time, onDate = { day = it }, onTime = { time = it })
            SectionLabel("Length")
            DurationChips(selected = durationMinutes, keepLabel = null, onSelect = { durationMinutes = it ?: 60 })
            OutlinedTextField(
                value = note,
                onValueChange = { note = it.take(800) },
                label = { Text("Note (optional)") },
                minLines = 1,
                maxLines = 4,
                modifier = Modifier.fillMaxWidth(),
            )
            GradientButton(
                onClick = {
                    val start = day.atTime(time).atZone(zone).toInstant()
                    onAdd(title, note, start, start.plus(Duration.ofMinutes((durationMinutes ?: 60).toLong())))
                },
                enabled = title.isNotBlank(),
                gradient = AuroraPalette.VioletGradient,
                shape = RoundedCornerShape(14.dp),
                modifier = Modifier.fillMaxWidth(),
            ) {
                Text("Add to calendar", fontWeight = FontWeight.Bold)
            }
            Spacer(Modifier.height(12.dp))
        }
    }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun WhenFields(
    date: LocalDate,
    time: LocalTime,
    onDate: (LocalDate) -> Unit,
    onTime: (LocalTime) -> Unit,
) {
    var pickDate by remember { mutableStateOf(false) }
    var pickTime by remember { mutableStateOf(false) }
    SectionLabel("When")
    PickerField(icon = { Icon(Icons.Rounded.CalendarMonth, contentDescription = null, tint = SiteSightColors.Emerald, modifier = Modifier.size(18.dp)) }, text = sheetDateFormatter.format(date), onClick = { pickDate = true })
    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp), modifier = Modifier.fillMaxWidth()) {
        StepButton("−1h") { onTime(stepTime(time, -60)) }
        StepButton("−5m") { onTime(stepTime(time, -5)) }
        Surface(
            shape = RoundedCornerShape(12.dp),
            color = SiteSightColors.SageSurface,
            modifier = Modifier.weight(1f).clip(RoundedCornerShape(12.dp)).clickable { pickTime = true },
        ) {
            Row(
                modifier = Modifier.padding(vertical = 10.dp),
                horizontalArrangement = Arrangement.Center,
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Icon(Icons.Rounded.Schedule, contentDescription = null, tint = SiteSightColors.Emerald, modifier = Modifier.size(16.dp))
                Spacer(Modifier.width(6.dp))
                Text(sheetTimeFormatter.format(time), fontWeight = FontWeight.Bold, fontSize = 15.sp, color = SiteSightColors.TextPrimary)
            }
        }
        StepButton("+5m") { onTime(stepTime(time, 5)) }
        StepButton("+1h") { onTime(stepTime(time, 60)) }
    }

    if (pickDate) {
        val pickerState = rememberDatePickerState(
            initialSelectedDateMillis = date.atStartOfDay(ZoneOffset.UTC).toInstant().toEpochMilli(),
        )
        DatePickerDialog(
            onDismissRequest = { pickDate = false },
            confirmButton = {
                TextButton(onClick = {
                    pickerState.selectedDateMillis?.let { millis ->
                        onDate(Instant.ofEpochMilli(millis).atZone(ZoneOffset.UTC).toLocalDate())
                    }
                    pickDate = false
                }) { Text("OK") }
            },
            dismissButton = { TextButton(onClick = { pickDate = false }) { Text("Cancel") } },
        ) {
            DatePicker(state = pickerState)
        }
    }

    if (pickTime) {
        val timeState = rememberTimePickerState(initialHour = time.hour, initialMinute = time.minute, is24Hour = false)
        AlertDialog(
            onDismissRequest = { pickTime = false },
            containerColor = Color.White,
            title = { Text("Start time") },
            text = { TimePicker(state = timeState) },
            confirmButton = {
                TextButton(onClick = {
                    onTime(LocalTime.of(timeState.hour, ContractorCalendar.snapToMinuteStep(timeState.minute)))
                    pickTime = false
                }) { Text("OK") }
            },
            dismissButton = { TextButton(onClick = { pickTime = false }) { Text("Cancel") } },
        )
    }
}

@Composable
private fun PickerField(icon: @Composable () -> Unit, text: String, onClick: () -> Unit) {
    Surface(
        shape = RoundedCornerShape(12.dp),
        color = SiteSightColors.SageSurface,
        modifier = Modifier.fillMaxWidth().clip(RoundedCornerShape(12.dp)).clickable(onClick = onClick),
    ) {
        Row(modifier = Modifier.padding(12.dp), verticalAlignment = Alignment.CenterVertically) {
            icon()
            Spacer(Modifier.width(8.dp))
            Text(text, fontWeight = FontWeight.SemiBold, fontSize = 14.sp, color = SiteSightColors.TextPrimary)
        }
    }
}

@Composable
private fun StepButton(label: String, onClick: () -> Unit) {
    Surface(
        shape = RoundedCornerShape(10.dp),
        color = Color.White,
        border = BorderStroke(1.dp, SiteSightColors.BorderMuted),
        modifier = Modifier.clip(RoundedCornerShape(10.dp)).clickable(onClick = onClick),
    ) {
        Text(
            label,
            fontSize = 12.sp,
            fontWeight = FontWeight.Bold,
            color = SiteSightColors.Emerald,
            modifier = Modifier.padding(horizontal = 8.dp, vertical = 10.dp),
        )
    }
}

@Composable
private fun DurationChips(
    selected: Int?,
    keepLabel: String?,
    onSelect: (Int?) -> Unit,
) {
    Row(
        modifier = Modifier.fillMaxWidth().horizontalScroll(rememberScrollState()),
        horizontalArrangement = Arrangement.spacedBy(6.dp),
    ) {
        if (keepLabel != null) {
            FilterChip(selected = selected == null, onClick = { onSelect(null) }, label = { Text(keepLabel, fontSize = 12.sp) })
        }
        ContractorCalendar.EDIT_DURATION_MINUTES.forEach { minutes ->
            FilterChip(
                selected = selected == minutes,
                onClick = { onSelect(minutes) },
                label = { Text(ContractorCalendar.durationLabel(minutes.toLong()), fontSize = 12.sp) },
            )
        }
    }
}
