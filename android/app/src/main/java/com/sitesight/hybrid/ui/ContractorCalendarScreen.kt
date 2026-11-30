package com.sitesight.hybrid.ui

import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.animation.animateContentSize
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.rounded.ArrowBack
import androidx.compose.material.icons.automirrored.rounded.ArrowForward
import androidx.compose.material.icons.rounded.Add
import androidx.compose.material.icons.rounded.CalendarMonth
import androidx.compose.material.icons.rounded.Event
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.Card
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.FilterChip
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.sitesight.hybrid.data.DeviceCalendarSync
import com.sitesight.hybrid.model.BookingSlot
import com.sitesight.hybrid.model.CalendarLinks
import com.sitesight.hybrid.model.ContractorBooking
import com.sitesight.hybrid.model.ContractorCalendar
import com.sitesight.hybrid.model.CrewMember
import com.sitesight.hybrid.model.DeviceCalendar
import com.sitesight.hybrid.model.GoogleCalendarEvent
import com.sitesight.hybrid.model.GoogleCalendarLinkUi
import com.sitesight.hybrid.model.ServiceTrade
import com.sitesight.hybrid.model.formatCentsUsd
import java.time.LocalDate
import java.time.YearMonth
import java.time.ZoneId
import java.time.ZonedDateTime

private val GoogleCardSurface = Color(0xFFF5F6F5)
private val GoogleCardBorder = Color(0xFFE5E7E6)
private val GoogleCardText = Color(0xFF5C5252)

private sealed interface CalendarSheet {
    data class Edit(val booking: ContractorBooking) : CalendarSheet
    data class AddPersonal(val date: LocalDate) : CalendarSheet
}

@Composable
fun ContractorCalendarScreen(
    state: SiteSightUiState,
    vm: SiteSightViewModel,
) {
    val zone = remember { ZoneId.systemDefault() }
    val today = LocalDate.now(zone)
    var visibleMonth by remember { mutableStateOf(YearMonth.from(today)) }
    var selectedDate by remember { mutableStateOf(today) }
    var sheet by remember { mutableStateOf<CalendarSheet?>(null) }
    val bookings = remember(state.calendarBookings) { ContractorCalendar.agendaBookings(state.calendarBookings) }
    val google = state.googleCalendar
    val grouped = remember(bookings, zone) { ContractorCalendar.groupByLocalDay(bookings, zone) }
    val clientGrouped = remember(bookings, zone) { ContractorCalendar.groupByLocalDay(ContractorCalendar.withCustomers(bookings), zone) }
    val googleGrouped = remember(google.events, zone) { CalendarLinks.groupByLocalDay(google.events, zone) }
    val weeks = remember(visibleMonth) { ContractorCalendar.monthGrid(visibleMonth) }
    val dayBookings = grouped[selectedDate].orEmpty()
    val dayGoogle = googleGrouped[selectedDate].orEmpty()
    val activePro = state.activePro

    LaunchedEffect(visibleMonth, google.linkedCalendarId) {
        if (google.linkedCalendarId != null) vm.loadGoogleMonth(visibleMonth)
    }

    val calendarPermission = rememberLauncherForActivityResult(ActivityResultContracts.RequestMultiplePermissions()) { result ->
        vm.onCalendarPermissionResult(result.values.isNotEmpty() && result.values.all { it })
    }
    val startLink: () -> Unit = {
        if (vm.hasCalendarPermission()) {
            vm.chooseGoogleCalendar()
        } else {
            calendarPermission.launch(DeviceCalendarSync.PERMISSIONS)
        }
    }

    LazyColumn(
        modifier = Modifier.fillMaxSize(),
        contentPadding = PaddingValues(16.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        item(key = "hero") {
            CalendarHero(
                name = activePro?.name ?: state.signedInDisplayName,
                todayCount = ContractorCalendar.countOn(clientGrouped, today),
                weekCount = ContractorCalendar.countInWeek(clientGrouped, today),
                onAdd = { sheet = CalendarSheet.AddPersonal(selectedDate) },
            )
        }

        item(key = "google") {
            GoogleLinkCard(google = google, onLink = startLink, onUnlink = vm::unlinkGoogleCalendar)
        }

        item(key = "month") {
            Card(
                shape = RoundedCornerShape(18.dp),
                colors = frostedCardColors(),
                border = frostedBorder(),
                modifier = Modifier.fillMaxWidth().animateContentSize(),
            ) {
                Column(modifier = Modifier.padding(12.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.SpaceBetween,
                    ) {
                        IconButton(onClick = { visibleMonth = visibleMonth.minusMonths(1) }) {
                            Icon(
                                Icons.AutoMirrored.Rounded.ArrowBack,
                                contentDescription = "Previous month",
                                tint = SiteSightColors.Emerald,
                            )
                        }
                        Text(
                            text = ContractorCalendar.formatMonth(visibleMonth),
                            fontSize = 16.sp,
                            fontWeight = FontWeight.Bold,
                            color = SiteSightColors.TextPrimary,
                        )
                        IconButton(onClick = { visibleMonth = visibleMonth.plusMonths(1) }) {
                            Icon(
                                Icons.AutoMirrored.Rounded.ArrowForward,
                                contentDescription = "Next month",
                                tint = SiteSightColors.Emerald,
                            )
                        }
                    }
                    Row(modifier = Modifier.fillMaxWidth()) {
                        ContractorCalendar.weekdayHeaders().forEach { header ->
                            Text(
                                text = header,
                                fontSize = 11.sp,
                                fontWeight = FontWeight.Bold,
                                color = SiteSightColors.TextSecondary,
                                textAlign = TextAlign.Center,
                                modifier = Modifier.weight(1f),
                            )
                        }
                    }
                    weeks.forEach { week ->
                        Row(
                            modifier = Modifier.fillMaxWidth(),
                            horizontalArrangement = Arrangement.spacedBy(4.dp),
                        ) {
                            week.forEach { date ->
                                Box(modifier = Modifier.weight(1f)) {
                                    if (date != null) {
                                        CalendarDayCell(
                                            date = date,
                                            count = ContractorCalendar.countOn(grouped, date) + googleGrouped[date].orEmpty().size,
                                            isToday = date == today,
                                            isSelected = date == selectedDate,
                                            onClick = { selectedDate = date },
                                        )
                                    }
                                }
                            }
                        }
                    }
                    TextButton(
                        onClick = {
                            visibleMonth = YearMonth.from(today)
                            selectedDate = today
                        },
                    ) {
                        Text("Jump to today", fontSize = 12.sp, fontWeight = FontWeight.SemiBold)
                    }
                }
            }
        }

        item(key = "dayTitle") {
            Row(verticalAlignment = Alignment.CenterVertically, modifier = Modifier.fillMaxWidth()) {
                Text(
                    text = "${ContractorCalendar.clientCountLabel(ContractorCalendar.countOn(clientGrouped, selectedDate))} on ${ContractorCalendar.formatAgendaDay(selectedDate)}",
                    fontSize = 13.sp,
                    fontWeight = FontWeight.Bold,
                    color = SiteSightColors.Emerald,
                    modifier = Modifier.weight(1f),
                )
                TextButton(onClick = { sheet = CalendarSheet.AddPersonal(selectedDate) }) {
                    Icon(Icons.Rounded.Add, contentDescription = null, modifier = Modifier.size(16.dp), tint = SiteSightColors.Violet)
                    Spacer(Modifier.width(4.dp))
                    Text("Add", color = SiteSightColors.Violet, fontWeight = FontWeight.Bold, fontSize = 13.sp)
                }
            }
        }

        if (dayBookings.isEmpty() && dayGoogle.isEmpty()) {
            item(key = "empty") {
                Card(
                    shape = RoundedCornerShape(16.dp),
                    colors = CardDefaults.cardColors(containerColor = SiteSightColors.SageSurface),
                    modifier = Modifier.fillMaxWidth(),
                ) {
                    Column(modifier = Modifier.padding(18.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                        Text("Nothing booked", fontWeight = FontWeight.Bold, fontSize = 16.sp, color = SiteSightColors.TextPrimary)
                        Text(
                            "Visits from Local Pros and calls you accept land here automatically. Tap Add for your own events.",
                            fontSize = 13.sp,
                            color = SiteSightColors.TextSecondary,
                        )
                    }
                }
            }
        }

        items(dayBookings, key = { it.id }) { booking ->
            BookingAgendaCard(booking = booking, zone = zone, onClick = { sheet = CalendarSheet.Edit(booking) })
        }

        items(dayGoogle, key = { "google_${it.id}_${it.begin.toEpochMilli()}" }) { event ->
            GoogleEventCard(event = event, zone = zone)
        }
    }

    google.choices?.let { choices ->
        GoogleCalendarPicker(choices = choices, onPick = vm::linkGoogleCalendar, onDismiss = vm::dismissCalendarChoices)
    }

    when (val current = sheet) {
        is CalendarSheet.Edit -> {
            val live = state.calendarBookings.firstOrNull { it.id == current.booking.id } ?: current.booking
            BookingEditSheet(
                booking = live,
                zone = zone,
                onDismiss = { sheet = null },
                onSave = { start, end, description ->
                    sheet = null
                    vm.saveBookingEdit(live, start, end, description)
                },
                onConfirm = {
                    sheet = null
                    vm.confirmBooking(live)
                },
                onDone = {
                    sheet = null
                    vm.completeBooking(live)
                },
                onCancelVisit = {
                    sheet = null
                    vm.cancelBooking(live)
                },
            )
        }
        is CalendarSheet.AddPersonal -> PersonalEventSheet(
            date = current.date,
            zone = zone,
            onDismiss = { sheet = null },
            onAdd = { title, note, start, end ->
                sheet = null
                vm.addPersonalEvent(title, note, start, end)
            },
        )
        null -> Unit
    }
}

@Composable
private fun CalendarHero(
    name: String,
    todayCount: Int,
    weekCount: Int,
    onAdd: () -> Unit,
) {
    val float = floatingOffset(amplitude = 3.dp, periodMs = 3200)
    Surface(
        shape = RoundedCornerShape(22.dp),
        color = Color.Transparent,
        border = BorderStroke(1.dp, SiteSightColors.BorderMuted),
        modifier = Modifier.fillMaxWidth(),
    ) {
        Column(
            modifier = Modifier
                .background(Brush.linearGradient(listOf(SiteSightColors.SageSurface, SiteSightColors.SkySurface)))
                .padding(16.dp),
            verticalArrangement = Arrangement.spacedBy(12.dp),
        ) {
            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                Box(
                    contentAlignment = Alignment.Center,
                    modifier = Modifier
                        .offset(y = float)
                        .size(40.dp)
                        .background(Color.White, CircleShape),
                ) {
                    Icon(Icons.Rounded.CalendarMonth, contentDescription = null, tint = SiteSightColors.Emerald)
                }
                Column(modifier = Modifier.weight(1f)) {
                    Text("Job calendar", fontSize = 18.sp, fontWeight = FontWeight.Bold, color = SiteSightColors.TextPrimary)
                    Text(name, fontSize = 12.sp, color = SiteSightColors.TextSecondary, maxLines = 1, overflow = TextOverflow.Ellipsis)
                }
                GradientButton(
                    onClick = onAdd,
                    gradient = AuroraPalette.VioletGradient,
                    shape = RoundedCornerShape(14.dp),
                    contentPadding = PaddingValues(horizontal = 14.dp, vertical = 8.dp),
                ) {
                    Icon(Icons.Rounded.Add, contentDescription = null, modifier = Modifier.size(16.dp))
                    Spacer(Modifier.width(4.dp))
                    Text("Add", fontWeight = FontWeight.Bold)
                }
            }
            Row(horizontalArrangement = Arrangement.spacedBy(10.dp), modifier = Modifier.fillMaxWidth()) {
                CalendarStatTile(label = "Today", value = ContractorCalendar.clientCountLabel(todayCount), accent = SiteSightColors.Emerald, modifier = Modifier.weight(1f))
                CalendarStatTile(label = "This week", value = ContractorCalendar.clientCountLabel(weekCount), accent = SiteSightColors.Sky, modifier = Modifier.weight(1f))
            }
        }
    }
}

@Composable
private fun CalendarStatTile(
    label: String,
    value: String,
    accent: Color,
    modifier: Modifier = Modifier,
) {
    Surface(
        color = Color.White,
        shape = RoundedCornerShape(14.dp),
        modifier = modifier,
    ) {
        Column(modifier = Modifier.padding(12.dp)) {
            Text(label.uppercase(), color = accent, fontSize = 10.sp, fontWeight = FontWeight.Bold)
            Text(value, color = SiteSightColors.TextPrimary, fontSize = 16.sp, fontWeight = FontWeight.Bold)
        }
    }
}

@Composable
private fun GoogleLinkCard(
    google: GoogleCalendarLinkUi,
    onLink: () -> Unit,
    onUnlink: () -> Unit,
) {
    Card(
        shape = RoundedCornerShape(16.dp),
        colors = frostedCardColors(),
        border = frostedBorder(),
        modifier = Modifier.fillMaxWidth().animateContentSize(),
    ) {
        Row(
            modifier = Modifier.padding(horizontal = 14.dp, vertical = 12.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(10.dp),
        ) {
            Box(
                contentAlignment = Alignment.Center,
                modifier = Modifier.size(34.dp).background(SiteSightColors.SkySurface, CircleShape),
            ) {
                Icon(Icons.Rounded.Event, contentDescription = null, tint = SiteSightColors.Sky, modifier = Modifier.size(18.dp))
            }
            Column(modifier = Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
                if (google.isLinked) {
                    Text(
                        google.linkedCalendarName.ifBlank { CalendarLinks.CARD_LABEL },
                        fontWeight = FontWeight.Bold,
                        fontSize = 14.sp,
                        color = SiteSightColors.TextPrimary,
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis,
                    )
                    val writer = google.link?.writer
                    Text(
                        text = when {
                            google.pushesFromHere -> "Your visits are copied to Google"
                            writer != null -> CalendarLinks.syncingElsewhereText(writer)
                            else -> "Showing Google events only"
                        },
                        fontSize = 12.sp,
                        color = SiteSightColors.TextSecondary,
                    )
                } else {
                    Text(CalendarLinks.CARD_LABEL, fontWeight = FontWeight.Bold, fontSize = 14.sp, color = SiteSightColors.TextPrimary)
                    Text(
                        "See your Google events here and copy SiteSight visits to Google.",
                        fontSize = 12.sp,
                        color = SiteSightColors.TextSecondary,
                    )
                }
            }
            when {
                google.isLoading -> CircularProgressIndicator(modifier = Modifier.size(20.dp), strokeWidth = 2.dp, color = SiteSightColors.Sky)
                google.isLinked -> TextButton(onClick = onUnlink) {
                    Text("Unlink", color = SiteSightColors.Coral, fontWeight = FontWeight.SemiBold, fontSize = 13.sp)
                }
                else -> Button(
                    onClick = onLink,
                    colors = ButtonDefaults.buttonColors(containerColor = SiteSightColors.Sky, contentColor = Color.White),
                    shape = RoundedCornerShape(12.dp),
                    contentPadding = PaddingValues(horizontal = 12.dp, vertical = 6.dp),
                ) {
                    Text("Link Google Calendar", fontSize = 12.sp, fontWeight = FontWeight.Bold)
                }
            }
        }
    }
}

@Composable
private fun GoogleCalendarPicker(
    choices: List<DeviceCalendar>,
    onPick: (DeviceCalendar) -> Unit,
    onDismiss: () -> Unit,
) {
    AlertDialog(
        onDismissRequest = onDismiss,
        containerColor = Color.White,
        title = { Text("Pick your Google Calendar", fontWeight = FontWeight.Bold) },
        text = {
            Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                choices.forEach { calendar ->
                    Surface(
                        shape = RoundedCornerShape(14.dp),
                        color = SiteSightColors.SkySurface,
                        modifier = Modifier.fillMaxWidth().clip(RoundedCornerShape(14.dp)).clickable { onPick(calendar) },
                    ) {
                        Column(modifier = Modifier.padding(12.dp)) {
                            Text(calendar.displayName, fontWeight = FontWeight.Bold, fontSize = 14.sp, color = SiteSightColors.TextPrimary)
                            if (calendar.accountName.isNotBlank() && calendar.accountName != calendar.displayName) {
                                Text(calendar.accountName, fontSize = 12.sp, color = SiteSightColors.TextSecondary)
                            }
                        }
                    }
                }
            }
        },
        confirmButton = {},
        dismissButton = { TextButton(onClick = onDismiss) { Text("Cancel") } },
    )
}

@Composable
private fun CalendarDayCell(
    date: LocalDate,
    count: Int,
    isToday: Boolean,
    isSelected: Boolean,
    onClick: () -> Unit,
) {
    val bg = when {
        isSelected -> SiteSightColors.Emerald
        isToday -> SiteSightColors.OnDeviceBg
        else -> Color.Transparent
    }
    val fg = if (isSelected) Color.White else SiteSightColors.TextPrimary
    val borderColor = if (isToday) SiteSightColors.Emerald else Color.Transparent
    Column(
        horizontalAlignment = Alignment.CenterHorizontally,
        verticalArrangement = Arrangement.Center,
        modifier = Modifier
            .fillMaxWidth()
            .height(48.dp)
            .clip(RoundedCornerShape(10.dp))
            .background(bg)
            .border(1.dp, borderColor, RoundedCornerShape(10.dp))
            .clickable(onClick = onClick),
    ) {
        Text(
            text = date.dayOfMonth.toString(),
            fontSize = 13.sp,
            fontWeight = if (isToday || isSelected) FontWeight.Bold else FontWeight.Medium,
            color = fg,
        )
        if (count > 0) {
            Surface(
                color = if (isSelected) Color.White else SiteSightColors.PendingBg,
                shape = RoundedCornerShape(999.dp),
            ) {
                Text(
                    text = count.toString(),
                    fontSize = 9.sp,
                    fontWeight = FontWeight.Bold,
                    color = if (isSelected) SiteSightColors.Emerald else SiteSightColors.PendingText,
                    modifier = Modifier.padding(horizontal = 6.dp),
                )
            }
        }
    }
}

@Composable
private fun BookingAgendaCard(
    booking: ContractorBooking,
    zone: ZoneId,
    onClick: () -> Unit,
) {
    val personal = booking.isPersonal
    val pillBg = when {
        personal -> SiteSightColors.VioletSurface
        booking.source == ContractorCalendar.SOURCE_LIVE_CALL -> SiteSightColors.InCloudBg
        else -> SiteSightColors.OnDeviceBg
    }
    val pillFg = when {
        personal -> SiteSightColors.Violet
        booking.source == ContractorCalendar.SOURCE_LIVE_CALL -> SiteSightColors.InCloudText
        else -> SiteSightColors.OnDeviceText
    }
    Card(
        shape = RoundedCornerShape(16.dp),
        colors = frostedCardColors(),
        border = BorderStroke(1.dp, if (personal) SiteSightColors.VioletSurface else SiteSightColors.BorderMuted),
        modifier = Modifier.fillMaxWidth().clip(RoundedCornerShape(16.dp)).clickable(onClick = onClick),
    ) {
        Column(modifier = Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.spacedBy(6.dp),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Text(
                    text = ContractorCalendar.formatTimeRange(booking, zone),
                    fontWeight = FontWeight.Bold,
                    fontSize = 14.sp,
                    color = if (personal) SiteSightColors.Violet else SiteSightColors.Emerald,
                    modifier = Modifier.weight(1f),
                )
                if (booking.status == ContractorCalendar.STATUS_CANCELLED || booking.status == ContractorCalendar.STATUS_DONE) {
                    StatusPill(booking.statusLabel, SiteSightColors.CoralSurface, SiteSightColors.DangerText)
                }
                StatusPill(booking.sourceLabel, pillBg, pillFg)
            }
            if (personal) {
                Text(
                    text = ContractorCalendar.personalTitle(booking),
                    fontWeight = FontWeight.Bold,
                    fontSize = 15.sp,
                    color = SiteSightColors.TextPrimary,
                )
                val note = booking.description.substringAfter(ContractorCalendar.PERSONAL_SEPARATOR, "").trim()
                if (note.isNotEmpty()) Text(note, fontSize = 13.sp, color = SiteSightColors.TextSecondary)
            } else {
                Text(
                    text = booking.customerName.ifBlank { "Customer" },
                    fontWeight = FontWeight.Bold,
                    fontSize = 15.sp,
                    color = SiteSightColors.TextPrimary,
                )
                Text(
                    text = booking.address.ifBlank { "Address to confirm with customer" },
                    fontSize = 12.sp,
                    color = SiteSightColors.TextSecondary,
                )
                Text(
                    text = ServiceTrade.fromWire(booking.trade).displayLabel,
                    fontSize = 12.sp,
                    fontWeight = FontWeight.SemiBold,
                    color = SiteSightColors.DeepPine,
                )
                if (booking.description.isNotBlank()) {
                    Text(booking.description, fontSize = 13.sp, color = SiteSightColors.TextPrimary)
                }
            }
        }
    }
}

@Composable
private fun GoogleEventCard(
    event: GoogleCalendarEvent,
    zone: ZoneId,
) {
    Surface(
        shape = RoundedCornerShape(16.dp),
        color = GoogleCardSurface,
        border = BorderStroke(1.dp, GoogleCardBorder),
        modifier = Modifier.fillMaxWidth(),
    ) {
        Column(modifier = Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
            Row(verticalAlignment = Alignment.CenterVertically, modifier = Modifier.fillMaxWidth()) {
                Text(
                    CalendarLinks.formatEventTime(event, zone),
                    fontWeight = FontWeight.Bold,
                    fontSize = 13.sp,
                    color = GoogleCardText,
                    modifier = Modifier.weight(1f),
                )
                StatusPill(CalendarLinks.CARD_LABEL, Color.White, GoogleCardText)
            }
            Text(event.title, fontSize = 14.sp, fontWeight = FontWeight.SemiBold, color = SiteSightColors.TextPrimary)
        }
    }
}

@Composable
fun BookVisitDialog(
    pro: CrewMember,
    onDismiss: () -> Unit,
    onConfirm: (BookingSlot, String) -> Unit,
) {
    val now = remember { ZonedDateTime.now() }
    val today = now.toLocalDate()
    val slots = remember(now) { ContractorCalendar.bookableSlots(now) }
    val days = remember(slots) { slots.map { it.date }.distinct() }
    var selectedDay by remember { mutableStateOf(days.firstOrNull()) }
    val daySlots = slots.filter { it.date == selectedDay }
    var selectedSlot by remember { mutableStateOf(daySlots.firstOrNull()) }
    var issue by remember { mutableStateOf("") }
    val company = pro.businessName.ifBlank { pro.roleTitle }

    AlertDialog(
        onDismissRequest = onDismiss,
        title = { Text("Book ${pro.name}", fontWeight = FontWeight.Bold) },
        text = {
            Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
                Text(
                    text = "$company · ${pro.primaryTrade.displayLabel} · ${formatCentsUsd(pro.calloutCents)} callout",
                    fontSize = 12.sp,
                    color = SiteSightColors.TextSecondary,
                )
                Text("Day", fontSize = 11.sp, fontWeight = FontWeight.Bold, color = SiteSightColors.Emerald)
                Row(
                    modifier = Modifier.horizontalScroll(rememberScrollState()),
                    horizontalArrangement = Arrangement.spacedBy(6.dp),
                ) {
                    days.forEach { day ->
                        FilterChip(
                            selected = day == selectedDay,
                            onClick = {
                                selectedDay = day
                                selectedSlot = slots.firstOrNull { it.date == day }
                            },
                            label = { Text(ContractorCalendar.dayChipLabel(day, today), fontSize = 12.sp) },
                        )
                    }
                }
                Text("Arrival window", fontSize = 11.sp, fontWeight = FontWeight.Bold, color = SiteSightColors.Emerald)
                Row(
                    modifier = Modifier.horizontalScroll(rememberScrollState()),
                    horizontalArrangement = Arrangement.spacedBy(6.dp),
                ) {
                    daySlots.forEach { slot ->
                        FilterChip(
                            selected = slot == selectedSlot,
                            onClick = { selectedSlot = slot },
                            label = { Text(ContractorCalendar.formatTime(slot.start.toInstant(), slot.start.zone), fontSize = 12.sp) },
                        )
                    }
                }
                selectedSlot?.let { slot ->
                    Text(
                        text = "${ContractorCalendar.formatAgendaDay(slot.date)} · ${ContractorCalendar.formatSlot(slot)}",
                        fontSize = 12.sp,
                        fontWeight = FontWeight.SemiBold,
                        color = SiteSightColors.DeepPine,
                    )
                }
                OutlinedTextField(
                    value = issue,
                    onValueChange = { issue = it.take(500) },
                    label = { Text("What needs fixing?") },
                    placeholder = { Text("e.g. Water heater pilot keeps going out") },
                    minLines = 2,
                    maxLines = 4,
                    modifier = Modifier.fillMaxWidth(),
                )
            }
        },
        confirmButton = {
            GradientButton(
                onClick = { selectedSlot?.let { onConfirm(it, issue) } },
                enabled = selectedSlot != null,
            ) {
                Text("Confirm", fontWeight = FontWeight.Bold)
            }
        },
        dismissButton = {
            TextButton(onClick = onDismiss) {
                Text("Cancel")
            }
        },
    )
}
