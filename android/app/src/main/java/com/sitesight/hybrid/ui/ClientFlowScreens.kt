package com.sitesight.hybrid.ui

import androidx.compose.animation.AnimatedVisibility
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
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
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.rounded.ArrowBack
import androidx.compose.material.icons.automirrored.rounded.ReceiptLong
import androidx.compose.material.icons.automirrored.rounded.Send
import androidx.compose.material.icons.rounded.AutoAwesome
import androidx.compose.material.icons.rounded.CameraAlt
import androidx.compose.material.icons.rounded.Call
import androidx.compose.material.icons.rounded.LocationOn
import androidx.compose.material.icons.rounded.Mic
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.Card
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.FilterChip
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.OutlinedButton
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
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.compositeOver
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.sitesight.hybrid.model.Bill
import com.sitesight.hybrid.model.BillStatus
import com.sitesight.hybrid.model.Bills
import com.sitesight.hybrid.model.BookingSlot
import com.sitesight.hybrid.model.ChatMessage
import com.sitesight.hybrid.model.ChatThreadRef
import com.sitesight.hybrid.model.ChatThreads
import com.sitesight.hybrid.model.ContractorBooking
import com.sitesight.hybrid.model.ContractorCalendar
import com.sitesight.hybrid.model.FlowRoles
import com.sitesight.hybrid.model.InboxItem
import com.sitesight.hybrid.model.InboxKinds
import com.sitesight.hybrid.model.formatCentsUsd
import java.time.Instant
import java.time.LocalDate
import java.time.ZoneId
import java.time.ZonedDateTime

private val zone: ZoneId get() = ZoneId.systemDefault()

fun shortTime(iso: String): String {
    val instant = ContractorCalendar.parseInstant(iso) ?: return ""
    val local = instant.atZone(zone)
    return if (local.toLocalDate() == LocalDate.now(zone)) {
        ContractorCalendar.formatTime(instant, zone)
    } else {
        "${local.month.name.take(3).lowercase().replaceFirstChar { it.uppercase() }} ${local.dayOfMonth}"
    }
}

@Composable
fun EmptyState(title: String, body: String) {
    Column(
        modifier = Modifier
            .fillMaxWidth()
            .padding(vertical = 48.dp, horizontal = 24.dp),
        horizontalAlignment = Alignment.CenterHorizontally,
        verticalArrangement = Arrangement.spacedBy(6.dp),
    ) {
        Box(
            modifier = Modifier
                .offset(y = floatingOffset())
                .size(56.dp)
                .background(SiteSightColors.SkySurface, CircleShape),
            contentAlignment = Alignment.Center,
        ) {
            Icon(Icons.Rounded.AutoAwesome, contentDescription = null, tint = SiteSightColors.Sky)
        }
        Text(title, fontWeight = FontWeight.Bold, fontSize = 16.sp, color = SiteSightColors.TextPrimary)
        Text(body, fontSize = 13.sp, color = SiteSightColors.TextSecondary)
    }
}

@Composable
fun ChatsScreen(
    state: SiteSightUiState,
    vm: SiteSightViewModel,
    onCall: (ChatThreadRef) -> Unit,
) {
    val open = state.openThread
    if (open != null) {
        ThreadScreen(state = state, vm = vm, ref = open, onCall = onCall)
        return
    }
    val threads = state.threadSummaries
    LazyColumn(
        modifier = Modifier.fillMaxSize(),
        contentPadding = PaddingValues(16.dp),
        verticalArrangement = Arrangement.spacedBy(10.dp),
    ) {
        item { SectionLabel(if (state.isContractor) "Your clients" else "Your pros") }
        if (threads.isEmpty()) {
            item {
                EmptyState(
                    title = "No chats yet",
                    body = if (state.isContractor) "Clients show up here after they call." else "Call a pro and your chat starts here.",
                )
            }
        }
        items(threads, key = { it.ref.threadId }) { summary ->
            val ref = summary.ref
            val title = if (state.isContractor) ref.customerName.ifBlank { ref.customerEmail } else ref.contractorName
            val subtitle = if (state.isContractor) ref.customerEmail else ref.businessName
            Card(
                shape = RoundedCornerShape(16.dp),
                colors = frostedCardColors(),
                border = BorderStroke(1.dp, if (summary.pending) SiteSightColors.Amber else SiteSightColors.BorderMuted),
                modifier = Modifier
                    .fillMaxWidth()
                    .clickable { vm.openThread(ref) },
            ) {
                Row(
                    modifier = Modifier.padding(14.dp),
                    horizontalArrangement = Arrangement.spacedBy(12.dp),
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    InitialsAvatar(title, if (state.isContractor) SiteSightColors.Violet else SiteSightColors.Emerald)
                    Column(modifier = Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
                        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                            Text(title, fontWeight = FontWeight.Bold, fontSize = 15.sp, maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.weight(1f, fill = false))
                            if (summary.pending) StatusPill("Pending", SiteSightColors.AmberSurface, SiteSightColors.PendingText)
                        }
                        Text(
                            summary.lastMessage?.body.orEmpty().ifBlank { subtitle },
                            fontSize = 13.sp,
                            color = SiteSightColors.TextSecondary,
                            maxLines = 1,
                            overflow = TextOverflow.Ellipsis,
                        )
                    }
                    Text(shortTime(summary.updatedAt), fontSize = 11.sp, color = SiteSightColors.TextSecondary)
                }
            }
        }
    }
}

@Composable
private fun ThreadScreen(
    state: SiteSightUiState,
    vm: SiteSightViewModel,
    ref: ChatThreadRef,
    onCall: (ChatThreadRef) -> Unit,
) {
    val messages = remember(state.messages, ref.threadId) { ChatThreads.messagesIn(ref.threadId, state.messages) }
    val listState = rememberLazyListState()
    var text by remember(ref.threadId) { mutableStateOf("") }
    var aiMode by remember(ref.threadId) { mutableStateOf(false) }
    val speak = rememberSpeechInput(if (aiMode) "Tell your AI what to send" else "Say your message") { spoken ->
        text = if (text.isBlank()) spoken else "$text $spoken"
    }
    LaunchedEffect(messages.size) {
        if (messages.isNotEmpty()) listState.animateScrollToItem(messages.size - 1)
    }
    val title = if (state.isContractor) ref.customerName.ifBlank { ref.customerEmail } else ref.contractorName
    Column(modifier = Modifier.fillMaxSize().imePadding()) {
        Surface(color = Color.White, shadowElevation = 1.dp) {
            Row(
                modifier = Modifier
                    .fillMaxWidth()
                    .padding(horizontal = 6.dp, vertical = 6.dp),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                IconButton(onClick = vm::closeThread) { Icon(Icons.AutoMirrored.Rounded.ArrowBack, contentDescription = "Back") }
                InitialsAvatar(title, SiteSightColors.Emerald, 36.dp)
                Spacer(Modifier.width(10.dp))
                Column(modifier = Modifier.weight(1f)) {
                    Text(title, fontWeight = FontWeight.Bold, fontSize = 15.sp, maxLines = 1, overflow = TextOverflow.Ellipsis)
                    Text(
                        if (state.isContractor) "Client" else ref.businessName.ifBlank { "Pro" },
                        fontSize = 11.sp,
                        color = SiteSightColors.TextSecondary,
                        maxLines = 1,
                    )
                }
                IconButton(onClick = { onCall(ref) }) {
                    Icon(Icons.Rounded.Call, contentDescription = "Call", tint = SiteSightColors.Emerald)
                }
                if (state.isContractor) {
                    IconButton(onClick = { vm.startNewBill(ref) }) {
                        Icon(Icons.AutoMirrored.Rounded.ReceiptLong, contentDescription = "Bill", tint = SiteSightColors.Sky)
                    }
                    IconButton(onClick = { vm.openTechHelp(vm.threadContext(ref)) }) {
                        Icon(Icons.Rounded.CameraAlt, contentDescription = "Stuck? Ask AI", tint = SiteSightColors.Violet)
                    }
                }
            }
        }
        LazyColumn(
            state = listState,
            modifier = Modifier
                .weight(1f)
                .fillMaxWidth(),
            contentPadding = PaddingValues(12.dp),
            verticalArrangement = Arrangement.spacedBy(8.dp),
        ) {
            if (messages.isEmpty()) item { EmptyState("Say hi", "Messages stay in SiteSight. No phone numbers needed.") }
            items(messages, key = { it.id }) { message ->
                MessageBubble(
                    message = message,
                    mine = message.senderRole == (if (state.isContractor) FlowRoles.CONTRACTOR else FlowRoles.CUSTOMER),
                    bill = message.quoteId?.let { id -> state.bills.firstOrNull { it.id == id } },
                )
            }
        }
        val draft = state.agentDraft
        AnimatedVisibility(visible = draft != null) {
            AgentDraftCard(
                draft = draft.orEmpty(),
                onSend = vm::sendAgentDraft,
                onDiscard = vm::discardAgentDraft,
            )
        }
        Surface(color = Color.White, shadowElevation = 4.dp) {
            Row(
                modifier = Modifier
                    .fillMaxWidth()
                    .padding(8.dp),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(4.dp),
            ) {
                if (state.isContractor) {
                    IconButton(onClick = { aiMode = !aiMode }) {
                        Icon(
                            Icons.Rounded.AutoAwesome,
                            contentDescription = "Ask my AI",
                            tint = if (aiMode) SiteSightColors.Violet else SiteSightColors.TextSecondary,
                        )
                    }
                }
                OutlinedTextField(
                    value = text,
                    onValueChange = { text = it },
                    placeholder = { Text(if (aiMode) "Ask my AI to send…" else "Message") },
                    shape = RoundedCornerShape(18.dp),
                    maxLines = 4,
                    modifier = Modifier.weight(1f),
                )
                IconButton(onClick = speak) { Icon(Icons.Rounded.Mic, contentDescription = "Speak", tint = SiteSightColors.Sky) }
                IconButton(
                    enabled = text.isNotBlank() && !state.isDraftingAgent,
                    onClick = {
                        val body = text.trim()
                        text = ""
                        if (aiMode) vm.draftAgentMessage(body) else vm.sendChat(body)
                    },
                ) {
                    Icon(
                        if (aiMode) Icons.Rounded.AutoAwesome else Icons.AutoMirrored.Rounded.Send,
                        contentDescription = if (aiMode) "Draft" else "Send",
                        tint = if (aiMode) SiteSightColors.Violet else SiteSightColors.Emerald,
                    )
                }
            }
        }
        if (state.isDraftingAgent) {
            Text(
                "Your AI is writing…",
                fontSize = 12.sp,
                color = SiteSightColors.Violet,
                modifier = Modifier.padding(start = 16.dp, bottom = 6.dp),
            )
        }
    }
}

@Composable
private fun AgentDraftCard(draft: String, onSend: (String) -> Unit, onDiscard: () -> Unit) {
    var text by remember(draft) { mutableStateOf(draft) }
    Surface(
        color = SiteSightColors.VioletSurface,
        shape = RoundedCornerShape(16.dp),
        modifier = Modifier
            .fillMaxWidth()
            .padding(horizontal = 12.dp, vertical = 6.dp),
    ) {
        Column(modifier = Modifier.padding(12.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
            Text("AI preview", fontSize = 11.sp, fontWeight = FontWeight.Bold, color = SiteSightColors.Violet)
            OutlinedTextField(value = text, onValueChange = { text = it }, modifier = Modifier.fillMaxWidth())
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                GradientButton(
                    onClick = { onSend(text) },
                    gradient = AuroraPalette.VioletGradient,
                    shape = RoundedCornerShape(12.dp),
                ) { Text("Send") }
                TextButton(onClick = onDiscard) { Text("Discard") }
            }
        }
    }
}

@Composable
private fun MessageBubble(message: ChatMessage, mine: Boolean, bill: Bill?) {
    val isAi = message.senderRole == FlowRoles.AI_ASSISTANT
    val openUrl = rememberOpenUrl()
    val mapsUrl = Regex("https://maps\\.google\\.com/\\?q=[-0-9.,]+").find(message.body)?.value
    Row(
        modifier = Modifier.fillMaxWidth(),
        horizontalArrangement = when {
            isAi -> Arrangement.Center
            mine -> Arrangement.End
            else -> Arrangement.Start
        },
    ) {
        Surface(
            color = when {
                isAi -> SiteSightColors.VioletSurface
                mine -> SiteSightColors.Emerald
                else -> SiteSightColors.SageSurface
            },
            shape = RoundedCornerShape(16.dp),
            modifier = Modifier.widthIn(max = if (isAi) 340.dp else 290.dp),
        ) {
            Column(modifier = Modifier.padding(horizontal = 12.dp, vertical = 9.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                if (isAi) {
                    Text(
                        message.onBehalfOf?.let { "AI assistant for $it" } ?: message.senderName.ifBlank { "AI assistant" },
                        fontSize = 11.sp,
                        fontWeight = FontWeight.Bold,
                        color = SiteSightColors.Violet,
                    )
                }
                Text(message.body, color = if (mine && !isAi) Color.White else SiteSightColors.TextPrimary, fontSize = 14.sp)
                if (mapsUrl != null) {
                    Row(
                        verticalAlignment = Alignment.CenterVertically,
                        modifier = Modifier.clickable { openUrl(mapsUrl) },
                    ) {
                        Icon(Icons.Rounded.LocationOn, contentDescription = null, tint = SiteSightColors.Sky, modifier = Modifier.size(16.dp))
                        Text("Open in Maps", color = SiteSightColors.Sky, fontSize = 13.sp, fontWeight = FontWeight.SemiBold)
                    }
                }
                if (bill != null) BillCard(bill)
                Text(
                    shortTime(message.createdAt),
                    fontSize = 10.sp,
                    color = if (mine && !isAi) Color.White.copy(alpha = 0.75f) else SiteSightColors.TextSecondary,
                )
            }
        }
    }
}

@Composable
fun BillCard(bill: Bill) {
    Surface(color = Color.White, shape = RoundedCornerShape(12.dp), border = BorderStroke(1.dp, SiteSightColors.BorderMuted)) {
        Column(modifier = Modifier.padding(10.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
            bill.lineItems.forEach { line ->
                Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
                    Text(
                        "${line.label} × ${Bills.quantityText(line.qty)}",
                        fontSize = 12.sp,
                        color = SiteSightColors.TextPrimary,
                        modifier = Modifier.weight(1f),
                    )
                    Text(formatCentsUsd(line.lineCents), fontSize = 12.sp, color = SiteSightColors.TextPrimary)
                }
            }
            if (bill.notes.isNotBlank()) Text(bill.notes, fontSize = 12.sp, color = SiteSightColors.TextSecondary)
            Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
                Text("Total", fontWeight = FontWeight.Bold, fontSize = 13.sp)
                Text(formatCentsUsd(bill.totalCents), fontWeight = FontWeight.Bold, fontSize = 13.sp, color = SiteSightColors.Emerald)
            }
        }
    }
}

private fun alertColor(kind: String): Color = when (kind) {
    InboxKinds.NEW_REQUEST -> SiteSightColors.Emerald
    InboxKinds.MISSED_CALL -> SiteSightColors.Coral
    InboxKinds.RESCHEDULED -> SiteSightColors.Amber
    InboxKinds.BILL -> SiteSightColors.Sky
    else -> SiteSightColors.Violet
}

@Composable
fun AlertsScreen(state: SiteSightUiState, vm: SiteSightViewModel) {
    val open = state.openAlertId?.let { id -> state.inbox.firstOrNull { it.id == id } }
    if (open != null) {
        RequestDetail(item = open, state = state, vm = vm)
        return
    }
    LazyColumn(
        modifier = Modifier.fillMaxSize(),
        contentPadding = PaddingValues(16.dp),
        verticalArrangement = Arrangement.spacedBy(10.dp),
    ) {
        item { SectionLabel("Alerts") }
        if (state.inbox.isEmpty()) {
            item { EmptyState("All caught up", "New requests from your AI receptionist land here.") }
        }
        items(state.inbox, key = { it.id }) { item ->
            val color = alertColor(item.kind)
            Card(
                shape = RoundedCornerShape(16.dp),
                colors = CardDefaults.cardColors(containerColor = if (item.read) AuroraPalette.Frost else color.copy(alpha = 0.08f).compositeOver(Color.White)),
                border = BorderStroke(1.dp, if (item.read) SiteSightColors.BorderMuted else color.copy(alpha = 0.5f)),
                modifier = Modifier
                    .fillMaxWidth()
                    .clickable { vm.openAlert(item) },
            ) {
                Row(
                    modifier = Modifier.padding(14.dp),
                    horizontalArrangement = Arrangement.spacedBy(12.dp),
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Box(
                        modifier = Modifier
                            .size(10.dp)
                            .background(if (item.read) SiteSightColors.BorderMuted else color, CircleShape),
                    )
                    Column(modifier = Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
                        Text(item.title, fontWeight = FontWeight.Bold, fontSize = 15.sp)
                        Text(item.body, fontSize = 13.sp, color = SiteSightColors.TextSecondary, maxLines = 2, overflow = TextOverflow.Ellipsis)
                    }
                    Text(shortTime(item.createdAt), fontSize = 11.sp, color = SiteSightColors.TextSecondary)
                }
            }
        }
    }
}

@Composable
private fun RequestDetail(item: InboxItem, state: SiteSightUiState, vm: SiteSightViewModel) {
    val call = item.callId?.let { id -> state.myCalls.firstOrNull { it.id == id } }
    val booking = state.calendarBookings.firstOrNull { (item.bookingId != null && it.id == item.bookingId) || (item.callId != null && it.callId == item.callId) }
    val ref = booking?.let(vm::refForBooking)
        ?: call?.let {
            ChatThreadRef(
                threadId = it.threadId.ifBlank { item.threadId },
                contractorId = it.contractorId,
                contractorName = it.contractorName,
                businessName = it.businessName,
                trade = it.trade.wireValue,
                customerEmail = it.callerEmail,
                customerName = it.callerName,
            )
        }
    val openUrl = rememberOpenUrl()
    var picking by remember { mutableStateOf(false) }
    var showTranscript by remember { mutableStateOf(false) }
    LazyColumn(
        modifier = Modifier.fillMaxSize(),
        contentPadding = PaddingValues(16.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        item {
            TextButton(onClick = vm::closeAlert) {
                Icon(Icons.AutoMirrored.Rounded.ArrowBack, contentDescription = null)
                Spacer(Modifier.width(4.dp))
                Text("Alerts")
            }
        }
        item {
            Card(
                shape = RoundedCornerShape(20.dp),
                colors = frostedCardColors(),
                border = frostedBorder(),
            ) {
                Column(modifier = Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        Text(item.title, fontWeight = FontWeight.Bold, fontSize = 18.sp, modifier = Modifier.weight(1f))
                        call?.urgency?.let { urgency ->
                            val danger = urgency == "emergency" || urgency == "urgent"
                            StatusPill(
                                urgency.replaceFirstChar { it.uppercase() },
                                if (danger) SiteSightColors.CoralSurface else SiteSightColors.SageSurface,
                                if (danger) SiteSightColors.DangerText else SiteSightColors.OnDeviceText,
                            )
                        }
                    }
                    Text(call?.aiSummary?.ifBlank { null } ?: booking?.description?.ifBlank { null } ?: item.body, fontSize = 14.sp)
                    call?.callerLocation?.let { location ->
                        Row(
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.spacedBy(6.dp),
                            modifier = Modifier.clickable { openUrl(location.mapsUrl) },
                        ) {
                            Icon(Icons.Rounded.LocationOn, contentDescription = null, tint = SiteSightColors.Sky, modifier = Modifier.size(18.dp))
                            Text(location.label, color = SiteSightColors.Sky, fontWeight = FontWeight.SemiBold, fontSize = 13.sp)
                        }
                    }
                }
            }
        }
        if (booking != null) {
            item {
                Card(
                    shape = RoundedCornerShape(20.dp),
                    colors = CardDefaults.cardColors(containerColor = SiteSightColors.SageSurface),
                ) {
                    Column(modifier = Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                        Row(verticalAlignment = Alignment.CenterVertically) {
                            Column(modifier = Modifier.weight(1f)) {
                                SectionLabel("Visit")
                                Text(
                                    booking.startInstant()?.let { ContractorCalendar.formatWhen(it, zone) }.orEmpty(),
                                    fontWeight = FontWeight.Bold,
                                    fontSize = 16.sp,
                                )
                            }
                            StatusPill(booking.statusLabel, Color.White, SiteSightColors.Emerald)
                        }
                        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                            if (booking.status == ContractorCalendar.STATUS_REQUESTED || booking.status == ContractorCalendar.STATUS_RESCHEDULED) {
                                GradientButton(
                                    onClick = { vm.confirmBooking(booking) },
                                    shape = RoundedCornerShape(12.dp),
                                ) { Text("Confirm") }
                            }
                            if (booking.isOpen) {
                                OutlinedButton(onClick = { picking = true }, shape = RoundedCornerShape(12.dp)) { Text("Change time") }
                                OutlinedButton(onClick = { vm.completeBooking(booking) }, shape = RoundedCornerShape(12.dp)) { Text("Done") }
                            }
                        }
                    }
                }
            }
        }
        item {
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                if (ref != null) {
                    Button(
                        onClick = { vm.openThread(ref) },
                        colors = ButtonDefaults.buttonColors(containerColor = SiteSightColors.Sky),
                        shape = RoundedCornerShape(12.dp),
                    ) { Text("Chat") }
                }
                OutlinedButton(
                    onClick = { vm.openTechHelp(vm.jobContextFor(booking, call)) },
                    shape = RoundedCornerShape(12.dp),
                ) {
                    Icon(Icons.Rounded.CameraAlt, contentDescription = null, tint = SiteSightColors.Violet, modifier = Modifier.size(18.dp))
                    Spacer(Modifier.width(6.dp))
                    Text("Stuck? Ask AI", color = SiteSightColors.Violet)
                }
            }
        }
        val transcript = call?.transcript.orEmpty()
        if (transcript.isNotEmpty()) {
            item {
                TextButton(onClick = { showTranscript = !showTranscript }) {
                    Text(if (showTranscript) "Hide transcript" else "Transcript (${transcript.size})")
                }
            }
            if (showTranscript) {
                items(transcript) { entry ->
                    Text(
                        "${if (entry.role == FlowRoles.CUSTOMER) call?.callerName ?: "Caller" else "AI"}: ${entry.text}",
                        fontSize = 13.sp,
                        color = if (entry.role == FlowRoles.CUSTOMER) SiteSightColors.TextPrimary else SiteSightColors.TextSecondary,
                    )
                }
            }
        }
    }
    if (picking && booking != null) {
        SlotPickerDialog(
            bookings = state.calendarBookings,
            ignoreId = booking.id,
            onDismiss = { picking = false },
            onPick = { slot ->
                picking = false
                vm.rescheduleBooking(booking, slot)
            },
        )
    }
}

@Composable
fun SlotPickerDialog(
    bookings: List<ContractorBooking>,
    ignoreId: String?,
    onDismiss: () -> Unit,
    onPick: (BookingSlot) -> Unit,
) {
    val now = remember { ZonedDateTime.now(zone) }
    val slots = remember(bookings, ignoreId) { ContractorCalendar.freeSlots(now, bookings, ignoreId) }
    val days = remember(slots) { slots.map { it.date }.distinct() }
    var day by remember { mutableStateOf(days.firstOrNull()) }
    AlertDialog(
        onDismissRequest = onDismiss,
        title = { Text("New time", fontWeight = FontWeight.Bold) },
        text = {
            Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
                Row(modifier = Modifier.horizontalScroll(rememberScrollState()), horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                    days.forEach { d ->
                        FilterChip(
                            selected = d == day,
                            onClick = { day = d },
                            label = { Text(ContractorCalendar.dayChipLabel(d, now.toLocalDate())) },
                        )
                    }
                }
                val daySlots = slots.filter { it.date == day }
                if (daySlots.isEmpty()) Text("No free slots.", color = SiteSightColors.TextSecondary)
                daySlots.forEach { slot ->
                    OutlinedButton(onClick = { onPick(slot) }, modifier = Modifier.fillMaxWidth(), shape = RoundedCornerShape(12.dp)) {
                        Text(ContractorCalendar.formatSlot(slot))
                    }
                }
            }
        },
        confirmButton = {},
        dismissButton = { TextButton(onClick = onDismiss) { Text("Cancel") } },
    )
}

@Composable
fun VisitsScreen(state: SiteSightUiState, vm: SiteSightViewModel) {
    val visits = state.visitBookings.filter { it.status != ContractorCalendar.STATUS_CANCELLED }
    val upcoming = visits.filter { (it.endInstant() ?: Instant.EPOCH).isAfter(Instant.now()) && it.isOpen }
    val past = visits - upcoming.toSet()
    val bills = state.bills.filter { it.status == BillStatus.SENT }
    LazyColumn(
        modifier = Modifier.fillMaxSize(),
        contentPadding = PaddingValues(16.dp),
        verticalArrangement = Arrangement.spacedBy(10.dp),
    ) {
        item { SectionLabel("Upcoming visits") }
        if (upcoming.isEmpty()) item { EmptyState("No visits yet", "Call a pro. The AI receptionist books the first free time.") }
        items(upcoming, key = { it.id }) { booking -> VisitCard(booking, onChat = { vm.openThread(vm.refForBooking(booking)) }) }
        if (bills.isNotEmpty()) {
            item { SectionLabel("Bills", SiteSightColors.Sky) }
            items(bills, key = { it.id }) { bill ->
                Card(
                    shape = RoundedCornerShape(16.dp),
                    colors = frostedCardColors(),
                    border = frostedBorder(),
                    modifier = Modifier.fillMaxWidth(),
                ) {
                    Column(modifier = Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                        Row(verticalAlignment = Alignment.CenterVertically) {
                            Column(modifier = Modifier.weight(1f)) {
                                Text(bill.contractorName, fontWeight = FontWeight.Bold)
                                Text(shortTime(bill.sentAt ?: bill.createdAt), fontSize = 12.sp, color = SiteSightColors.TextSecondary)
                            }
                            Text(formatCentsUsd(bill.totalCents), fontWeight = FontWeight.Bold, color = SiteSightColors.Emerald, fontSize = 16.sp)
                        }
                        BillCard(bill)
                    }
                }
            }
        }
        if (past.isNotEmpty()) {
            item { SectionLabel("Past", SiteSightColors.TextSecondary) }
            items(past, key = { "past_${it.id}" }) { booking -> VisitCard(booking, onChat = { vm.openThread(vm.refForBooking(booking)) }) }
        }
    }
}

@Composable
private fun VisitCard(booking: ContractorBooking, onChat: () -> Unit) {
    val start = booking.startInstant()
    val accent = when (booking.status) {
        ContractorCalendar.STATUS_CONFIRMED -> SiteSightColors.Emerald
        ContractorCalendar.STATUS_RESCHEDULED -> SiteSightColors.Amber
        ContractorCalendar.STATUS_DONE -> SiteSightColors.TextSecondary
        else -> SiteSightColors.Sky
    }
    Card(
        shape = RoundedCornerShape(18.dp),
        colors = frostedCardColors(),
        border = BorderStroke(1.dp, accent.copy(alpha = 0.4f)),
        modifier = Modifier
            .fillMaxWidth()
            .clickable(onClick = onChat),
    ) {
        Row(modifier = Modifier.padding(14.dp), horizontalArrangement = Arrangement.spacedBy(12.dp), verticalAlignment = Alignment.CenterVertically) {
            Column(
                horizontalAlignment = Alignment.CenterHorizontally,
                modifier = Modifier
                    .background(accent.copy(alpha = 0.1f), RoundedCornerShape(12.dp))
                    .padding(horizontal = 10.dp, vertical = 6.dp),
            ) {
                val local = start?.atZone(zone)
                Text(local?.dayOfWeek?.name?.take(3).orEmpty(), fontSize = 10.sp, fontWeight = FontWeight.Bold, color = accent)
                Text(local?.dayOfMonth?.toString().orEmpty(), fontSize = 20.sp, fontWeight = FontWeight.Bold, color = accent)
            }
            Column(modifier = Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
                Text(booking.contractorName.ifBlank { booking.businessName }, fontWeight = FontWeight.Bold, fontSize = 15.sp)
                Text(ContractorCalendar.formatTimeRange(booking, zone), fontSize = 13.sp, color = SiteSightColors.TextPrimary)
                if (booking.description.isNotBlank()) {
                    Text(booking.description, fontSize = 12.sp, color = SiteSightColors.TextSecondary, maxLines = 2, overflow = TextOverflow.Ellipsis)
                }
            }
            StatusPill(booking.statusLabel, accent.copy(alpha = 0.12f), accent)
        }
    }
}
