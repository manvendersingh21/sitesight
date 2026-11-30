package com.sitesight.hybrid.ui

import android.Manifest
import android.content.pm.PackageManager
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.PickVisualMediaRequest
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.AutoAwesome
import androidx.compose.material.icons.rounded.CameraAlt
import androidx.compose.material.icons.rounded.Close
import androidx.compose.material.icons.rounded.Mic
import androidx.compose.material.icons.rounded.PhotoLibrary
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.IconButton
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.core.content.ContextCompat
import androidx.compose.material.icons.rounded.Stop
import androidx.compose.material.icons.rounded.VideoCameraFront
import androidx.compose.material.icons.automirrored.rounded.VolumeUp
import com.sitesight.hybrid.ai.HybridAiService
import com.sitesight.hybrid.model.ServiceTrade
import com.sitesight.hybrid.voice.GeminiVoiceReader
import com.sitesight.hybrid.voice.VoiceReaderStatus
import com.sitesight.hybrid.voice.isNetworkOnline

@Composable
fun TechHelpScreen(state: SiteSightUiState, vm: SiteSightViewModel) {
    val context = LocalContext.current
    val onDeviceReadiness by vm.onDeviceReadiness.collectAsState()
    val camera = rememberLauncherForActivityResult(ActivityResultContracts.TakePicturePreview()) { bitmap ->
        if (bitmap != null) vm.addTechPhoto(bitmap)
    }
    val cameraPermission = rememberLauncherForActivityResult(ActivityResultContracts.RequestPermission()) { granted ->
        if (granted) camera.launch(null) else vm.showError("Camera permission is off.")
    }
    val gallery = rememberLauncherForActivityResult(
        ActivityResultContracts.PickMultipleVisualMedia(HybridAiService.MAX_HELP_PHOTOS),
    ) { uris -> vm.addTechPhotoUris(uris) }
    val speak = rememberSpeechInput("Ask your question") { spoken ->
        vm.setTechQuestion(if (state.techQuestion.isBlank()) spoken else "${state.techQuestion} $spoken")
    }
    val trade = state.activePro?.primaryTrade ?: ServiceTrade.HVAC
    var showCoach by remember { mutableStateOf(false) }
    var coachNotice by remember { mutableStateOf<String?>(null) }
    val reader = remember { GeminiVoiceReader(context) }
    val readerStatus by reader.status.collectAsState()
    DisposableEffect(Unit) { onDispose { reader.release() } }
    if (showCoach) {
        LiveCoachDialog(
            trade = trade,
            jobContext = listOfNotNull(state.techContext, state.techQuestion.takeIf { it.isNotBlank() }).joinToString(" · "),
            onDismiss = { showCoach = false },
        )
    }
    Column(
        modifier = Modifier
            .fillMaxSize()
            .verticalScroll(rememberScrollState())
            .padding(16.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(10.dp)) {
            Box(
                contentAlignment = Alignment.Center,
                modifier = Modifier
                    .offset(y = floatingOffset(4.dp))
                    .size(44.dp)
                    .background(SiteSightColors.VioletSurface, CircleShape),
            ) {
                Icon(Icons.Rounded.AutoAwesome, contentDescription = null, tint = SiteSightColors.Violet)
            }
            Column {
                Text("Tech Help", fontWeight = FontWeight.Bold, fontSize = 20.sp)
                Text("Photos + a question. Gemini walks you through it.", fontSize = 12.sp, color = SiteSightColors.TextSecondary)
                Text(onDeviceReadiness.label, fontSize = 11.sp, color = SiteSightColors.TextSecondary)
            }
        }
        state.techContext?.let { jobContext ->
            Surface(color = SiteSightColors.SkySurface, shape = RoundedCornerShape(14.dp), modifier = Modifier.fillMaxWidth()) {
                Row(modifier = Modifier.padding(12.dp), verticalAlignment = Alignment.Top) {
                    Column(modifier = Modifier.weight(1f)) {
                        Text("Job attached", fontSize = 11.sp, fontWeight = FontWeight.Bold, color = SiteSightColors.Sky)
                        Text(jobContext, fontSize = 13.sp, maxLines = 4)
                    }
                    IconButton(onClick = vm::clearTechContext) { Icon(Icons.Rounded.Close, contentDescription = "Remove job") }
                }
            }
        }
        FrostedCard(accent = SiteSightColors.Emerald, modifier = Modifier.fillMaxWidth()) {
            Column(modifier = Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                    Icon(Icons.Rounded.VideoCameraFront, contentDescription = null, tint = SiteSightColors.Emerald)
                    Column {
                        Text("Live coach", fontWeight = FontWeight.Bold, fontSize = 16.sp)
                        Text(
                            "Point your camera at the equipment and talk. Gemini sees it and coaches you by voice.",
                            fontSize = 12.sp,
                            color = SiteSightColors.TextSecondary,
                        )
                    }
                }
                GradientButton(
                    onClick = {
                        if (state.simulateDeadZone || !isNetworkOnline(context)) {
                            coachNotice = "Live coaching needs a connection. Offline, use Ask AI below (on-device)."
                        } else {
                            coachNotice = null
                            showCoach = true
                        }
                    },
                    shape = RoundedCornerShape(14.dp),
                    modifier = Modifier.fillMaxWidth(),
                ) {
                    Icon(Icons.Rounded.CameraAlt, contentDescription = null, modifier = Modifier.size(18.dp))
                    Spacer(Modifier.width(6.dp))
                    Text("Start live coach · camera + voice", fontWeight = FontWeight.Bold)
                }
                coachNotice?.let { Text(it, fontSize = 11.sp, color = SiteSightColors.Amber) }
            }
        }
        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            OutlinedButton(
                onClick = {
                    if (ContextCompat.checkSelfPermission(context, Manifest.permission.CAMERA) == PackageManager.PERMISSION_GRANTED) {
                        camera.launch(null)
                    } else {
                        cameraPermission.launch(Manifest.permission.CAMERA)
                    }
                },
                shape = RoundedCornerShape(12.dp),
            ) {
                Icon(Icons.Rounded.CameraAlt, contentDescription = null, modifier = Modifier.size(18.dp))
                Spacer(Modifier.width(6.dp))
                Text("Camera")
            }
            OutlinedButton(
                onClick = { gallery.launch(PickVisualMediaRequest(ActivityResultContracts.PickVisualMedia.ImageOnly)) },
                shape = RoundedCornerShape(12.dp),
            ) {
                Icon(Icons.Rounded.PhotoLibrary, contentDescription = null, modifier = Modifier.size(18.dp))
                Spacer(Modifier.width(6.dp))
                Text("Photos")
            }
        }
        if (state.techPhotos.isNotEmpty()) {
            Row(modifier = Modifier.horizontalScroll(rememberScrollState()), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                state.techPhotos.forEachIndexed { index, bitmap ->
                    Box {
                        Image(
                            bitmap = bitmap.asImageBitmap(),
                            contentDescription = "Photo ${index + 1}",
                            contentScale = ContentScale.Crop,
                            modifier = Modifier
                                .size(96.dp)
                                .clip(RoundedCornerShape(12.dp)),
                        )
                        Box(
                            contentAlignment = Alignment.Center,
                            modifier = Modifier
                                .align(Alignment.TopEnd)
                                .padding(4.dp)
                                .size(22.dp)
                                .background(Color.White, CircleShape)
                                .clickable { vm.removeTechPhoto(index) },
                        ) {
                            Icon(Icons.Rounded.Close, contentDescription = "Remove", modifier = Modifier.size(14.dp))
                        }
                    }
                }
            }
        }
        Row(verticalAlignment = Alignment.CenterVertically) {
            OutlinedTextField(
                value = state.techQuestion,
                onValueChange = vm::setTechQuestion,
                placeholder = { Text("What's wrong? What do you need?") },
                shape = RoundedCornerShape(14.dp),
                minLines = 2,
                modifier = Modifier.weight(1f),
            )
            IconButton(onClick = speak) { Icon(Icons.Rounded.Mic, contentDescription = "Speak", tint = SiteSightColors.Sky) }
        }
        GradientButton(
            onClick = vm::askTechHelp,
            enabled = !state.isTechBusy,
            gradient = AuroraPalette.VioletGradient,
            shape = RoundedCornerShape(14.dp),
            modifier = Modifier.fillMaxWidth(),
        ) {
            if (state.isTechBusy) {
                CircularProgressIndicator(color = Color.White, strokeWidth = 2.dp, modifier = Modifier.size(18.dp))
                Spacer(Modifier.width(8.dp))
                Text(if (state.techPhotos.isEmpty()) "Thinking… (Gemini Nano first)" else "Thinking… (Cloud Gemini)")
            } else {
                Text("Ask AI", fontWeight = FontWeight.Bold)
            }
        }
        state.techAnswer?.let { answer ->
            Surface(color = SiteSightColors.VioletSurface, shape = RoundedCornerShape(16.dp), modifier = Modifier.fillMaxWidth()) {
                Column(modifier = Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                    state.techAnswerLabel?.let { label ->
                        Text(label, style = MaterialTheme.typography.labelMedium, color = SiteSightColors.Emerald, fontWeight = FontWeight.SemiBold)
                    }
                    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                        OutlinedButton(
                            onClick = {
                                if (readerStatus.isSpeaking) {
                                    reader.stop()
                                } else {
                                    reader.speak(answer, isOnline = !state.simulateDeadZone && isNetworkOnline(context))
                                }
                            },
                            shape = RoundedCornerShape(12.dp),
                        ) {
                            Icon(
                                if (readerStatus.isSpeaking) Icons.Rounded.Stop else Icons.AutoMirrored.Rounded.VolumeUp,
                                contentDescription = null,
                                tint = SiteSightColors.Emerald,
                                modifier = Modifier.size(18.dp),
                            )
                            Spacer(Modifier.width(6.dp))
                            Text(if (readerStatus.isSpeaking) "Stop" else "Listen", color = SiteSightColors.Emerald)
                        }
                        Text(
                            if (readerStatus == VoiceReaderStatus.Idle && (state.simulateDeadZone || !isNetworkOnline(context))) {
                                "Offline: device voice"
                            } else {
                                readerStatus.label
                            },
                            fontSize = 11.sp,
                            color = SiteSightColors.TextSecondary,
                        )
                    }
                    Text(answer, fontSize = 14.sp, color = SiteSightColors.TextPrimary)
                }
            }
        }
    }
}
