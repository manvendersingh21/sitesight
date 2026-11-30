package com.sitesight.hybrid.ui

import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.rounded.Send
import androidx.compose.material.icons.rounded.CallEnd
import androidx.compose.material.icons.rounded.LocationOn
import androidx.compose.material.icons.rounded.Mic
import androidx.compose.material.icons.rounded.MicOff
import androidx.compose.material.icons.rounded.Phone
import androidx.compose.material.icons.rounded.SupportAgent
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableLongStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.window.Dialog
import androidx.compose.ui.window.DialogProperties
import com.sitesight.hybrid.model.FlowRoles
import com.sitesight.hybrid.model.LiveCallItem
import com.sitesight.hybrid.model.TranscriptEntry
import com.sitesight.hybrid.voice.DirectCallPhase
import com.sitesight.hybrid.voice.DirectCallUi
import kotlinx.coroutines.delay

private fun clock(seconds: Long): String =
    "${(seconds / 60).toString().padStart(2, '0')}:${(seconds % 60).toString().padStart(2, '0')}"

@Composable
private fun CallButton(
    icon: ImageVector,
    label: String,
    background: Color,
    tint: Color,
    size: Int = 60,
    onClick: () -> Unit,
) {
    Column(horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.spacedBy(6.dp)) {
        Box(
            contentAlignment = Alignment.Center,
            modifier = Modifier
                .size(size.dp)
                .background(background, CircleShape)
                .clickable(onClick = onClick),
        ) {
            Icon(icon, contentDescription = label, tint = tint, modifier = Modifier.size((size * 0.42f).dp))
        }
        Text(label, fontSize = 12.sp, color = SiteSightColors.TextSecondary, fontWeight = FontWeight.Medium)
    }
}

@Composable
private fun CallHeader(name: String, subtitle: String, status: String, ringColor: Color) {
    Column(horizontalAlignment = Alignment.CenterHorizontally, modifier = Modifier.fillMaxWidth()) {
        PulsingRing(color = ringColor, size = 84.dp) {
            Text(initialsOf(name), color = Color.White, fontSize = 28.sp, fontWeight = FontWeight.Bold)
        }
        Spacer(Modifier.height(8.dp))
        Text(name, color = SiteSightColors.TextPrimary, fontSize = 24.sp, fontWeight = FontWeight.Bold)
        if (subtitle.isNotBlank()) Text(subtitle, color = SiteSightColors.TextSecondary, fontSize = 13.sp)
        Spacer(Modifier.height(4.dp))
        Text(status, color = ringColor, fontSize = 13.sp, fontWeight = FontWeight.SemiBold)
    }
}

@Composable
fun AiCallScreen(
    call: LiveCallItem,
    phase: AiCallPhase,
    transcript: List<TranscriptEntry>,
    notice: String?,
    muted: Boolean,
    locating: Boolean,
    onSend: (String) -> Unit,
    onToggleMute: () -> Unit,
    onLocation: () -> Unit,
    onEnd: () -> Unit,
) {
    var message by remember { mutableStateOf("") }
    var elapsed by remember(call.id) { mutableLongStateOf(0L) }
    val listState = rememberLazyListState()
    LaunchedEffect(call.id, phase) {
        while (phase == AiCallPhase.LIVE) {
            delay(1000L)
            elapsed += 1
        }
    }
    LaunchedEffect(transcript.size) {
        if (transcript.isNotEmpty()) listState.animateScrollToItem(transcript.size - 1)
    }
    Dialog(onDismissRequest = onEnd, properties = DialogProperties(usePlatformDefaultWidth = false)) {
        Box(modifier = Modifier.fillMaxSize()) {
            AuroraBackground(intensity = 0.7f, modifier = Modifier.fillMaxSize())
            Column(
                modifier = Modifier
                    .fillMaxSize()
                    .imePadding()
                    .padding(horizontal = 20.dp, vertical = 24.dp),
                verticalArrangement = Arrangement.spacedBy(14.dp),
            ) {
                CallHeader(
                    name = call.contractorName,
                    subtitle = call.businessName,
                    status = if (phase == AiCallPhase.RINGING) "Ringing…" else "AI receptionist · ${clock(elapsed)}",
                    ringColor = if (phase == AiCallPhase.RINGING) SiteSightColors.Sky else SiteSightColors.EmeraldBright,
                )
                Surface(
                    color = Color.White,
                    shape = RoundedCornerShape(18.dp),
                    shadowElevation = 2.dp,
                    modifier = Modifier
                        .weight(1f)
                        .fillMaxWidth(),
                ) {
                    LazyColumn(
                        state = listState,
                        contentPadding = PaddingValues(12.dp),
                        verticalArrangement = Arrangement.spacedBy(8.dp),
                    ) {
                        items(transcript) { entry -> TranscriptBubble(entry) }
                    }
                }
                if (!notice.isNullOrBlank()) {
                    Text(notice, color = SiteSightColors.PendingText, fontSize = 12.sp)
                }
                Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    OutlinedTextField(
                        value = message,
                        onValueChange = { message = it },
                        placeholder = { Text("Type instead…") },
                        singleLine = true,
                        shape = RoundedCornerShape(16.dp),
                        modifier = Modifier.weight(1f),
                    )
                    IconButton(
                        onClick = {
                            val text = message.trim()
                            if (text.isNotEmpty()) {
                                message = ""
                                onSend(text)
                            }
                        },
                    ) {
                        Icon(Icons.AutoMirrored.Rounded.Send, contentDescription = "Send", tint = SiteSightColors.Emerald)
                    }
                }
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.SpaceEvenly,
                    verticalAlignment = Alignment.Top,
                ) {
                    CallButton(
                        icon = if (muted) Icons.Rounded.MicOff else Icons.Rounded.Mic,
                        label = if (muted) "Unmute" else "Mute",
                        background = if (muted) SiteSightColors.AmberSurface else SiteSightColors.SageSurface,
                        tint = if (muted) SiteSightColors.Amber else SiteSightColors.Emerald,
                        onClick = onToggleMute,
                    )
                    CallButton(
                        icon = Icons.Rounded.LocationOn,
                        label = if (locating) "Locating…" else "Location",
                        background = SiteSightColors.SkySurface,
                        tint = SiteSightColors.Sky,
                        onClick = onLocation,
                    )
                    CallButton(
                        icon = Icons.Rounded.CallEnd,
                        label = "End",
                        background = SiteSightColors.Coral,
                        tint = Color.White,
                        onClick = onEnd,
                    )
                }
            }
        }
    }
}

@Composable
private fun TranscriptBubble(entry: TranscriptEntry) {
    val mine = entry.role == FlowRoles.CUSTOMER
    Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = if (mine) Arrangement.End else Arrangement.Start) {
        Surface(
            color = if (mine) SiteSightColors.Emerald else SiteSightColors.SageSurface,
            shape = RoundedCornerShape(14.dp),
            modifier = Modifier.widthIn(max = 300.dp),
        ) {
            Text(
                text = entry.text,
                color = if (mine) Color.White else SiteSightColors.TextPrimary,
                fontSize = 14.sp,
                modifier = Modifier.padding(horizontal = 12.dp, vertical = 8.dp),
            )
        }
    }
}

@Composable
fun DirectCallScreen(
    ui: DirectCallUi,
    canUseAiReceptionist: Boolean,
    onAnswer: () -> Unit,
    onDecline: () -> Unit,
    onHangUp: () -> Unit,
    onToggleMute: () -> Unit,
    onDismiss: () -> Unit,
    onAiReceptionist: () -> Unit,
) {
    var elapsed by remember(ui.call.id) { mutableLongStateOf(0L) }
    LaunchedEffect(ui.call.id, ui.phase) {
        while (ui.phase == DirectCallPhase.CONNECTED) {
            elapsed = ((System.currentTimeMillis() - (ui.connectedAtMs ?: System.currentTimeMillis())) / 1000L).coerceAtLeast(0L)
            delay(1000L)
        }
    }
    val status = when (ui.phase) {
        DirectCallPhase.OUTGOING -> "Calling…"
        DirectCallPhase.INCOMING -> "Incoming call"
        DirectCallPhase.CONNECTING -> "Connecting…"
        DirectCallPhase.CONNECTED -> "In call · ${clock(elapsed)}"
        DirectCallPhase.NO_ANSWER -> "No answer"
        DirectCallPhase.ENDED -> ui.error ?: "Call ended"
    }
    val ringColor = when (ui.phase) {
        DirectCallPhase.CONNECTED -> SiteSightColors.EmeraldBright
        DirectCallPhase.NO_ANSWER, DirectCallPhase.ENDED -> SiteSightColors.Amber
        else -> SiteSightColors.Violet
    }
    Dialog(onDismissRequest = {}, properties = DialogProperties(usePlatformDefaultWidth = false)) {
        Box(modifier = Modifier.fillMaxSize()) {
            AuroraBackground(intensity = 0.7f, modifier = Modifier.fillMaxSize())
            Column(
                modifier = Modifier
                    .fillMaxSize()
                    .padding(horizontal = 24.dp, vertical = 48.dp),
                verticalArrangement = Arrangement.SpaceBetween,
                horizontalAlignment = Alignment.CenterHorizontally,
            ) {
                CallHeader(name = ui.peerName, subtitle = "SiteSight in-app call", status = status, ringColor = ringColor)
                when (ui.phase) {
                    DirectCallPhase.INCOMING -> Row(horizontalArrangement = Arrangement.spacedBy(56.dp)) {
                        CallButton(Icons.Rounded.CallEnd, "Decline", SiteSightColors.Coral, Color.White, 68, onDecline)
                        CallButton(Icons.Rounded.Phone, "Answer", SiteSightColors.EmeraldBright, Color.White, 68, onAnswer)
                    }
                    DirectCallPhase.NO_ANSWER, DirectCallPhase.ENDED -> Column(
                        horizontalAlignment = Alignment.CenterHorizontally,
                        verticalArrangement = Arrangement.spacedBy(10.dp),
                    ) {
                        if (ui.phase == DirectCallPhase.NO_ANSWER && canUseAiReceptionist) {
                            GradientButton(
                                onClick = onAiReceptionist,
                                shape = RoundedCornerShape(14.dp),
                            ) {
                                Icon(Icons.Rounded.SupportAgent, contentDescription = null, modifier = Modifier.size(18.dp))
                                Spacer(Modifier.size(8.dp))
                                Text("Talk to the AI receptionist", fontWeight = FontWeight.SemiBold)
                            }
                        }
                        OutlinedButton(onClick = onDismiss, shape = RoundedCornerShape(14.dp)) { Text("Close") }
                    }
                    else -> Row(horizontalArrangement = Arrangement.spacedBy(48.dp)) {
                        CallButton(
                            icon = if (ui.muted) Icons.Rounded.MicOff else Icons.Rounded.Mic,
                            label = if (ui.muted) "Unmute" else "Mute",
                            background = if (ui.muted) SiteSightColors.AmberSurface else SiteSightColors.SageSurface,
                            tint = if (ui.muted) SiteSightColors.Amber else SiteSightColors.Emerald,
                            size = 64,
                            onClick = onToggleMute,
                        )
                        CallButton(Icons.Rounded.CallEnd, "End", SiteSightColors.Coral, Color.White, 64, onHangUp)
                    }
                }
            }
        }
    }
}
