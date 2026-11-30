package com.sitesight.hybrid.ui

import android.Manifest
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.Mic
import androidx.compose.material.icons.rounded.Stop
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.Icon
import androidx.compose.material3.ModalBottomSheet
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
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
import com.sitesight.hybrid.voice.LiveVoiceStatus
import com.sitesight.hybrid.voice.LiveVoiceUiState

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun LiveVoiceBottomSheet(
    voiceState: LiveVoiceUiState,
    simulateDeadZone: Boolean,
    onDismiss: () -> Unit,
    onStart: () -> Unit,
    onStop: () -> Unit,
    onSubmitOfflineText: (String) -> Unit,
) {
    var offlineDraft by remember {
        mutableStateOf("Basement panel breaker 14 tripping under load, gate code 3102, need 20A dual function breaker.")
    }

    val micPermissionLauncher = rememberLauncherForActivityResult(
        contract = ActivityResultContracts.RequestPermission(),
    ) { granted ->
        if (granted) onStart()
    }

    ModalBottomSheet(
        onDismissRequest = onDismiss,
        containerColor = SiteSightColors.Cream,
    ) {
        Column(
            modifier = Modifier
                .fillMaxWidth()
                .padding(horizontal = 18.dp, vertical = 8.dp)
                .verticalScroll(rememberScrollState()),
            verticalArrangement = Arrangement.spacedBy(12.dp),
        ) {
            Text(
                text = "SiteSight Live Voice Dispatch",
                fontWeight = FontWeight.Bold,
                fontSize = 18.sp,
                color = SiteSightColors.DeepPine,
            )
            Text(
                text = if (simulateDeadZone) {
                    "Dead-Zone Mode: Android SpeechRecognizer + TTS + Gemini Nano on-device structuring."
                } else {
                    "Google Gemini Live bidirectional native audio (${voiceState.activeVoice} / ${voiceState.activeModel})."
                },
                fontSize = 12.sp,
                color = SiteSightColors.TextSecondary,
            )

            Row(
                horizontalArrangement = Arrangement.spacedBy(10.dp),
                modifier = Modifier.fillMaxWidth(),
            ) {
                val active = voiceState.status == LiveVoiceStatus.LIVE_GEMINI_AUDIO ||
                    voiceState.status == LiveVoiceStatus.OFFLINE_ON_DEVICE_VOICE ||
                    voiceState.status == LiveVoiceStatus.CONNECTING

                Button(
                    onClick = { micPermissionLauncher.launch(Manifest.permission.RECORD_AUDIO) },
                    enabled = !active,
                    colors = ButtonDefaults.buttonColors(containerColor = SiteSightColors.Emerald),
                    modifier = Modifier.weight(1f),
                ) {
                    Icon(Icons.Rounded.Mic, contentDescription = null, modifier = Modifier.size(18.dp))
                    Spacer(Modifier.size(6.dp))
                    Text(if (simulateDeadZone) "Start Offline Voice" else "Start Gemini Live")
                }

                OutlinedButton(
                    onClick = onStop,
                    enabled = active,
                    modifier = Modifier.weight(0.75f),
                ) {
                    Icon(Icons.Rounded.Stop, contentDescription = null, modifier = Modifier.size(18.dp))
                    Spacer(Modifier.size(4.dp))
                    Text("End")
                }
            }

            // Offline quick-dictation / emulator helper
            OutlinedTextField(
                value = offlineDraft,
                onValueChange = { offlineDraft = it },
                label = { Text("Quick voice transcript / offline fallback test") },
                minLines = 2,
                modifier = Modifier.fillMaxWidth(),
            )
            OutlinedButton(
                onClick = { onSubmitOfflineText(offlineDraft) },
                modifier = Modifier.align(Alignment.End),
            ) {
                Text("Process Offline Voice Note")
            }

            voiceState.errorMessage?.let { err ->
                Column(
                    modifier = Modifier
                        .fillMaxWidth()
                        .clip(RoundedCornerShape(12.dp))
                        .background(SiteSightColors.DangerBg)
                        .padding(12.dp),
                ) {
                    Text(
                        text = err,
                        fontSize = 12.sp,
                        fontWeight = FontWeight.Medium,
                        color = SiteSightColors.DangerText,
                    )
                }
            }

            if (voiceState.transcriptLog.isNotEmpty()) {
                Column(
                    modifier = Modifier
                        .fillMaxWidth()
                        .clip(RoundedCornerShape(12.dp))
                        .background(SiteSightColors.CardWhite)
                        .padding(12.dp),
                    verticalArrangement = Arrangement.spacedBy(6.dp),
                ) {
                    Text(
                        text = "Session Log (${voiceState.status.name})",
                        fontWeight = FontWeight.Bold,
                        fontSize = 12.sp,
                        color = SiteSightColors.DeepPine,
                    )
                    voiceState.transcriptLog.takeLast(6).forEach { line ->
                        Text(line, fontSize = 12.sp, color = SiteSightColors.TextPrimary)
                    }
                }
            }

            voiceState.structuredFieldNote?.let { note ->
                Column(
                    modifier = Modifier
                        .fillMaxWidth()
                        .clip(RoundedCornerShape(12.dp))
                        .background(SiteSightColors.SageSurface)
                        .padding(12.dp),
                    verticalArrangement = Arrangement.spacedBy(4.dp),
                ) {
                    InferenceSourcePill(
                        source = note.meta.source,
                        latencyMs = note.meta.latencyMs,
                        model = note.meta.model,
                    )
                    Text(
                        text = "${note.trade.displayLabel} • ${note.equipment}",
                        fontWeight = FontWeight.Bold,
                        color = SiteSightColors.DeepPine,
                        fontSize = 13.sp,
                    )
                    Text(note.redactedText, fontSize = 12.sp, color = Color(0xFF84151D))
                }
            }

            Spacer(Modifier.height(24.dp))
        }
    }
}
