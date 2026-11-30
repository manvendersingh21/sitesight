package com.sitesight.hybrid.ui

import android.Manifest
import android.content.pm.PackageManager
import android.graphics.Bitmap
import android.graphics.Matrix
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.camera.core.CameraSelector
import androidx.camera.core.ImageAnalysis
import androidx.camera.core.Preview
import androidx.camera.lifecycle.ProcessCameraProvider
import androidx.camera.view.PreviewView
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.systemBarsPadding
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.Close
import androidx.compose.material.icons.rounded.Mic
import androidx.compose.material.icons.rounded.MicOff
import androidx.compose.material.icons.rounded.Videocam
import androidx.compose.material.icons.rounded.VideocamOff
import androidx.compose.material3.Icon
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.viewinterop.AndroidView
import androidx.compose.ui.window.Dialog
import androidx.compose.ui.window.DialogProperties
import androidx.core.content.ContextCompat
import androidx.lifecycle.compose.LocalLifecycleOwner
import com.sitesight.hybrid.model.ServiceTrade
import com.sitesight.hybrid.voice.LiveCoachSession
import com.sitesight.hybrid.voice.LiveCoachStatus
import com.sitesight.hybrid.voice.LiveCoachText
import java.io.ByteArrayOutputStream
import java.util.concurrent.Executors
import java.util.concurrent.atomic.AtomicBoolean
import java.util.concurrent.atomic.AtomicLong

/**
 * Full-screen live coach: back-camera preview, Gemini Live voice conversation, and about one
 * JPEG frame per second sent to Gemini so it can see the equipment.
 */
@Composable
fun LiveCoachDialog(trade: ServiceTrade, jobContext: String, onDismiss: () -> Unit) {
    val context = LocalContext.current
    val lifecycleOwner = LocalLifecycleOwner.current
    val coach = remember { LiveCoachSession(context) }
    val coachState by coach.state.collectAsState()
    var hasCamera by remember {
        mutableStateOf(ContextCompat.checkSelfPermission(context, Manifest.permission.CAMERA) == PackageManager.PERMISSION_GRANTED)
    }
    val sendFrames = remember { AtomicBoolean(true) }
    var cameraOn by remember { mutableStateOf(true) }
    val permission = rememberLauncherForActivityResult(ActivityResultContracts.RequestPermission()) { granted ->
        hasCamera = granted
        if (!granted) {
            coach.setNotice("Camera permission is off. Turn it on in Settings to let the coach see. Voice coaching still works.")
        }
    }
    val analysisExecutor = remember { Executors.newSingleThreadExecutor() }

    LaunchedEffect(Unit) {
        coach.start(LiveCoachText.instruction(trade, jobContext))
        if (!hasCamera) permission.launch(Manifest.permission.CAMERA)
    }
    DisposableEffect(Unit) {
        onDispose {
            sendFrames.set(false)
            coach.stop()
            runCatching { ProcessCameraProvider.getInstance(context).get().unbindAll() }
            analysisExecutor.shutdown()
        }
    }

    val endCoaching = {
        sendFrames.set(false)
        coach.stop()
        onDismiss()
    }

    Dialog(
        onDismissRequest = endCoaching,
        properties = DialogProperties(usePlatformDefaultWidth = false, dismissOnClickOutside = false),
    ) {
        Box(modifier = Modifier.fillMaxSize().background(Color.Black)) {
            if (hasCamera) {
                AndroidView(
                    modifier = Modifier.fillMaxSize(),
                    factory = { viewContext ->
                        val previewView = PreviewView(viewContext).apply { scaleType = PreviewView.ScaleType.FILL_CENTER }
                        val providerFuture = ProcessCameraProvider.getInstance(viewContext)
                        providerFuture.addListener(
                            {
                                val provider = providerFuture.get()
                                val preview = Preview.Builder().build().also { it.surfaceProvider = previewView.surfaceProvider }
                                val lastSent = AtomicLong(0L)
                                val analysis = ImageAnalysis.Builder()
                                    .setBackpressureStrategy(ImageAnalysis.STRATEGY_KEEP_ONLY_LATEST)
                                    .setOutputImageFormat(ImageAnalysis.OUTPUT_IMAGE_FORMAT_RGBA_8888)
                                    .build()
                                analysis.setAnalyzer(analysisExecutor) { image ->
                                    val now = System.currentTimeMillis()
                                    if (sendFrames.get() && now - lastSent.get() >= FRAME_INTERVAL_MS) {
                                        lastSent.set(now)
                                        val frame = image.toBitmap()
                                        coach.sendFrame(frame.toCoachJpeg(image.imageInfo.rotationDegrees))
                                    }
                                    image.close()
                                }
                                runCatching {
                                    provider.unbindAll()
                                    provider.bindToLifecycle(lifecycleOwner, CameraSelector.DEFAULT_BACK_CAMERA, preview, analysis)
                                }.onFailure { err ->
                                    coach.setNotice("Camera unavailable: ${err.message?.take(80)}. Voice coaching still works.")
                                }
                            },
                            ContextCompat.getMainExecutor(viewContext),
                        )
                        previewView
                    },
                )
            }
            Column(
                modifier = Modifier.fillMaxSize().systemBarsPadding().padding(16.dp),
                verticalArrangement = Arrangement.spacedBy(10.dp),
            ) {
                StatusPill(
                    text = when (coachState.status) {
                        LiveCoachStatus.LIVE -> "● LIVE COACH · Gemini sees your camera"
                        LiveCoachStatus.CONNECTING -> "Connecting coach…"
                        LiveCoachStatus.ERROR -> "Coach offline"
                        LiveCoachStatus.ENDED -> "Coach ended"
                    },
                    background = Color.White.copy(alpha = 0.9f),
                    foreground = SiteSightColors.Emerald,
                )
                coachState.notice?.let { notice ->
                    Text(
                        notice,
                        fontSize = 12.sp,
                        color = SiteSightColors.TextPrimary,
                        modifier = Modifier
                            .fillMaxWidth()
                            .clip(RoundedCornerShape(12.dp))
                            .background(Color.White.copy(alpha = 0.92f))
                            .padding(10.dp),
                    )
                }
                Spacer(Modifier.weight(1f))
                coachState.lines.takeLast(4).forEach { line ->
                    val fromCoach = line.speaker == "Coach"
                    Text(
                        "${line.speaker}: ${line.text}",
                        fontSize = 14.sp,
                        color = if (fromCoach) SiteSightColors.TextPrimary else Color.White,
                        modifier = Modifier
                            .fillMaxWidth()
                            .clip(RoundedCornerShape(12.dp))
                            .background(if (fromCoach) Color.White.copy(alpha = 0.92f) else SiteSightColors.Emerald.copy(alpha = 0.9f))
                            .padding(10.dp),
                    )
                }
                Row(
                    horizontalArrangement = Arrangement.spacedBy(28.dp, Alignment.CenterHorizontally),
                    verticalAlignment = Alignment.CenterVertically,
                    modifier = Modifier.fillMaxWidth().padding(bottom = 8.dp),
                ) {
                    CoachControl(
                        icon = if (coachState.muted) Icons.Rounded.MicOff else Icons.Rounded.Mic,
                        label = if (coachState.muted) "Unmute" else "Mute",
                        active = coachState.muted,
                        onClick = { coach.setMuted(!coachState.muted) },
                    )
                    CoachControl(
                        icon = if (cameraOn) Icons.Rounded.Videocam else Icons.Rounded.VideocamOff,
                        label = if (cameraOn) "Camera on" else "Camera off",
                        active = !cameraOn,
                        onClick = {
                            cameraOn = !cameraOn
                            sendFrames.set(cameraOn)
                        },
                    )
                    Column(horizontalAlignment = Alignment.CenterHorizontally) {
                        Box(
                            contentAlignment = Alignment.Center,
                            modifier = Modifier
                                .size(64.dp)
                                .clip(CircleShape)
                                .background(SiteSightColors.Emerald)
                                .clickable(onClick = endCoaching),
                        ) {
                            Icon(Icons.Rounded.Close, contentDescription = "End coaching", tint = Color.White, modifier = Modifier.size(30.dp))
                        }
                        Text("End", color = Color.White, fontSize = 11.sp, fontWeight = FontWeight.Medium)
                    }
                }
            }
        }
    }
}

@Composable
private fun CoachControl(icon: ImageVector, label: String, active: Boolean, onClick: () -> Unit) {
    Column(horizontalAlignment = Alignment.CenterHorizontally) {
        Box(
            contentAlignment = Alignment.Center,
            modifier = Modifier
                .size(54.dp)
                .clip(CircleShape)
                .background(if (active) SiteSightColors.Amber else Color.White.copy(alpha = 0.9f))
                .clickable(onClick = onClick),
        ) {
            Icon(icon, contentDescription = label, tint = if (active) Color.White else SiteSightColors.Emerald)
        }
        Text(label, color = Color.White, fontSize = 11.sp)
    }
}

private const val FRAME_INTERVAL_MS = 1_000L
private const val MAX_FRAME_EDGE = 640

/** Rotates upright, scales the long edge to 640 px, and JPEG-encodes a camera frame for Gemini. */
private fun Bitmap.toCoachJpeg(rotationDegrees: Int): ByteArray {
    val scale = MAX_FRAME_EDGE.toFloat() / maxOf(width, height).coerceAtLeast(1)
    val matrix = Matrix().apply {
        if (scale < 1f) postScale(scale, scale)
        if (rotationDegrees != 0) postRotate(rotationDegrees.toFloat())
    }
    val upright = Bitmap.createBitmap(this, 0, 0, width, height, matrix, true)
    val out = ByteArrayOutputStream()
    upright.compress(Bitmap.CompressFormat.JPEG, 60, out)
    if (upright !== this) upright.recycle()
    return out.toByteArray()
}
