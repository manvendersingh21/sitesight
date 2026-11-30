package com.sitesight.hybrid.ui

import android.Manifest
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.AutoAwesome
import androidx.compose.material.icons.rounded.CameraAlt
import androidx.compose.material.icons.rounded.PhotoLibrary
import androidx.compose.material.icons.rounded.Security
import androidx.compose.material3.Card
import androidx.compose.material3.FilterChip
import androidx.compose.material3.Icon
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.sitesight.hybrid.model.HackathonPreset
import com.sitesight.hybrid.model.HybridModeOption
import java.util.Locale

@OptIn(ExperimentalLayoutApi::class)
@Composable
fun FieldTechScreen(
    state: SiteSightUiState,
    vm: SiteSightViewModel,
) {
    val takePicturePreview = rememberLauncherForActivityResult(
        contract = ActivityResultContracts.TakePicturePreview(),
    ) { bitmap ->
        if (bitmap != null) vm.setCapturedBitmap(bitmap)
    }

    val cameraPermissionLauncher = rememberLauncherForActivityResult(
        contract = ActivityResultContracts.RequestPermission(),
    ) { granted ->
        if (granted) takePicturePreview.launch(null)
    }

    val galleryLauncher = rememberLauncherForActivityResult(
        contract = ActivityResultContracts.GetContent(),
    ) { uri ->
        if (uri != null) vm.loadBitmapFromUri(uri)
    }

    Column(
        modifier = Modifier
            .fillMaxSize()
            .verticalScroll(rememberScrollState())
            .padding(16.dp),
        verticalArrangement = Arrangement.spacedBy(14.dp),
    ) {
        // Interactive 1-tap Hackathon Preset Chips bar (Gas Odor Emergency, Dead-Zone Capacitor Swap, 40-Page Manual Escalation)
        HackathonPresetChipsBar(
            presets = listOf(
                HackathonPreset.GAS_ODOR_EMERGENCY,
                HackathonPreset.DEAD_ZONE_CAPACITOR_SWAP,
                HackathonPreset.FORTY_PAGE_MANUAL_ESCALATION,
            ),
            selectedPreset = state.selectedPreset,
            escalationDecision = state.liveEscalationDecision,
            onSelectPreset = vm::applyHackathonPreset,
            onOpenManualEscalator = vm::openAndRunManualEscalator,
        )

        // Hybrid Mode Selector + Demo Seed
        Card(
            colors = frostedCardColors(),
            shape = RoundedCornerShape(16.dp),
            modifier = Modifier
                .fillMaxWidth()
                .border(1.dp, SiteSightColors.BorderMuted, RoundedCornerShape(16.dp)),
        ) {
            Column(
                modifier = Modifier.padding(14.dp),
                verticalArrangement = Arrangement.spacedBy(10.dp),
            ) {
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Text(
                        text = "Hybrid Inference Mode",
                        fontWeight = FontWeight.Bold,
                        color = SiteSightColors.DeepPine,
                        fontSize = 15.sp,
                    )
                    OutlinedButton(onClick = vm::seedDemoWorkspace) {
                        Text("Seed Demo Data", fontSize = 12.sp)
                    }
                }
                FlowRow(
                    horizontalArrangement = Arrangement.spacedBy(8.dp),
                    verticalArrangement = Arrangement.spacedBy(6.dp),
                ) {
                    HybridModeOption.entries.forEach { option ->
                        FilterChip(
                            selected = state.hybridMode == option,
                            onClick = { vm.setHybridMode(option) },
                            label = { Text(option.label, fontSize = 12.sp) },
                        )
                    }
                }
            }
        }

        // Dead-Zone Field Note + On-Device Privacy Scrubber
        Card(
            colors = frostedCardColors(),
            shape = RoundedCornerShape(16.dp),
            modifier = Modifier
                .fillMaxWidth()
                .border(1.dp, SiteSightColors.BorderMuted, RoundedCornerShape(16.dp)),
        ) {
            Column(
                modifier = Modifier.padding(14.dp),
                verticalArrangement = Arrangement.spacedBy(10.dp),
            ) {
                Row(
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(8.dp),
                ) {
                    Icon(
                        imageVector = Icons.Rounded.Security,
                        contentDescription = null,
                        tint = SiteSightColors.Emerald,
                    )
                    Text(
                        text = "Dead-Zone Field Note & On-Device PII Scrub",
                        fontWeight = FontWeight.Bold,
                        color = SiteSightColors.DeepPine,
                        fontSize = 15.sp,
                    )
                }
                OutlinedTextField(
                    value = state.fieldNoteInput,
                    onValueChange = vm::updateFieldNoteInput,
                    label = { Text("Tech voice/text note (gate codes & PINs auto-redacted)") },
                    minLines = 3,
                    modifier = Modifier.fillMaxWidth(),
                )
                Row(
                    horizontalArrangement = Arrangement.spacedBy(10.dp),
                    modifier = Modifier.fillMaxWidth(),
                ) {
                    GradientButton(
                        onClick = vm::runScrubAndStructureFieldNote,
                        modifier = Modifier.weight(1f),
                    ) {
                        Text("Scrub & Structure")
                    }
                    if (state.latestFieldNote != null) {
                        OutlinedButton(
                            onClick = vm::saveStructuredFieldNoteToFirestore,
                            modifier = Modifier.weight(1f),
                        ) {
                            Text("Save Request")
                        }
                    }
                }

                state.latestFieldNote?.let { note ->
                    Column(
                        modifier = Modifier
                            .fillMaxWidth()
                            .clip(RoundedCornerShape(12.dp))
                            .background(SiteSightColors.SageSurface)
                            .padding(12.dp),
                        verticalArrangement = Arrangement.spacedBy(6.dp),
                    ) {
                        InferenceSourcePill(
                            source = note.meta.source,
                            latencyMs = note.meta.latencyMs,
                            model = note.meta.model,
                        )
                        Text(
                            text = "${note.trade.displayLabel} • ${note.urgency.displayLabel} • ${note.equipment}",
                            fontWeight = FontWeight.Bold,
                            color = SiteSightColors.DeepPine,
                            fontSize = 14.sp,
                        )
                        Text(
                            text = note.customerSummary,
                            color = SiteSightColors.TextPrimary,
                            fontSize = 13.sp,
                        )
                        Text(
                            text = "Parts: ${note.partsNeeded.joinToString(", ")}",
                            color = SiteSightColors.TextSecondary,
                            fontSize = 12.sp,
                        )
                        Text(
                            text = "Sanitized: ${note.redactedText}",
                            color = SiteSightColors.OnDeviceText,
                            fontSize = 12.sp,
                            fontWeight = FontWeight.Medium,
                        )
                    }
                }
            }
        }

        // Multimodal Equipment Photo Diagnosis
        Card(
            colors = frostedCardColors(),
            shape = RoundedCornerShape(16.dp),
            modifier = Modifier
                .fillMaxWidth()
                .border(1.dp, SiteSightColors.BorderMuted, RoundedCornerShape(16.dp)),
        ) {
            Column(
                modifier = Modifier.padding(14.dp),
                verticalArrangement = Arrangement.spacedBy(10.dp),
            ) {
                Row(
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(8.dp),
                ) {
                    Icon(
                        imageVector = Icons.Rounded.AutoAwesome,
                        contentDescription = null,
                        tint = SiteSightColors.Emerald,
                    )
                    Text(
                        text = "Equipment Photo Diagnosis (Cloud Gemini)",
                        fontWeight = FontWeight.Bold,
                        color = SiteSightColors.DeepPine,
                        fontSize = 15.sp,
                    )
                }

                Row(
                    horizontalArrangement = Arrangement.spacedBy(10.dp),
                    modifier = Modifier.fillMaxWidth(),
                ) {
                    OutlinedButton(
                        onClick = { cameraPermissionLauncher.launch(Manifest.permission.CAMERA) },
                        modifier = Modifier.weight(1f),
                    ) {
                        Icon(Icons.Rounded.CameraAlt, contentDescription = null, modifier = Modifier.size(16.dp))
                        Spacer(Modifier.size(6.dp))
                        Text("Camera")
                    }
                    OutlinedButton(
                        onClick = { galleryLauncher.launch("image/*") },
                        modifier = Modifier.weight(1f),
                    ) {
                        Icon(Icons.Rounded.PhotoLibrary, contentDescription = null, modifier = Modifier.size(16.dp))
                        Spacer(Modifier.size(6.dp))
                        Text("Gallery")
                    }
                }

                state.capturedBitmap?.let { bmp ->
                    Image(
                        bitmap = bmp.asImageBitmap(),
                        contentDescription = "Captured equipment",
                        contentScale = ContentScale.Crop,
                        modifier = Modifier
                            .fillMaxWidth()
                            .height(170.dp)
                            .clip(RoundedCornerShape(12.dp)),
                    )
                }

                OutlinedTextField(
                    value = state.photoNoteInput,
                    onValueChange = vm::updatePhotoNoteInput,
                    label = { Text("Symptom / nameplate context") },
                    modifier = Modifier.fillMaxWidth(),
                )

                GradientButton(
                    onClick = vm::runVisionDiagnosis,
                    enabled = state.capturedBitmap != null,
                    modifier = Modifier.fillMaxWidth(),
                ) {
                    Text(
                        if (state.capturedBitmap == null) {
                            "Capture or pick a photo first"
                        } else {
                            "Diagnose Equipment & Build Good/Better/Best"
                        },
                    )
                }

                state.latestVisionDiagnosis?.let { diag ->
                    Column(
                        modifier = Modifier
                            .fillMaxWidth()
                            .clip(RoundedCornerShape(12.dp))
                            .background(SiteSightColors.SageSurface)
                            .padding(12.dp),
                        verticalArrangement = Arrangement.spacedBy(8.dp),
                    ) {
                        InferenceSourcePill(
                            source = diag.meta.source,
                            latencyMs = diag.meta.latencyMs,
                            model = diag.meta.model,
                        )
                        Text(
                            text = diag.equipment,
                            fontWeight = FontWeight.Bold,
                            color = SiteSightColors.DeepPine,
                            fontSize = 15.sp,
                        )
                        Text(text = diag.issue, fontSize = 13.sp, color = SiteSightColors.TextPrimary)
                        Text(
                            text = "Verify on-site: ${diag.uncertainty}",
                            fontSize = 12.sp,
                            color = SiteSightColors.PendingText,
                        )
                        diag.recommendedActions.forEach { step ->
                            Text("• $step", fontSize = 12.sp, color = SiteSightColors.TextSecondary)
                        }
                        Text(
                            text = "Create Draft Quote Tier:",
                            fontWeight = FontWeight.SemiBold,
                            fontSize = 12.sp,
                            color = SiteSightColors.DeepPine,
                        )
                        Row(
                            horizontalArrangement = Arrangement.spacedBy(8.dp),
                            modifier = Modifier.fillMaxWidth(),
                        ) {
                            TierButton("Good", diag.estimatedGoodCents, Modifier.weight(1f)) {
                                vm.createQuoteFromVisionDiagnosis("Good", diag.estimatedGoodCents)
                            }
                            TierButton("Better", diag.estimatedBetterCents, Modifier.weight(1f)) {
                                vm.createQuoteFromVisionDiagnosis("Better", diag.estimatedBetterCents)
                            }
                            TierButton("Best", diag.estimatedBestCents, Modifier.weight(1f)) {
                                vm.createQuoteFromVisionDiagnosis("Best", diag.estimatedBestCents)
                            }
                        }
                    }
                }
            }
        }
        Spacer(Modifier.height(72.dp))
    }
}

@Composable
private fun TierButton(
    label: String,
    cents: Long,
    modifier: Modifier = Modifier,
    onClick: () -> Unit,
) {
    val dollars = String.format(Locale.US, "$%.0f", cents / 100.0)
    OutlinedButton(
        onClick = onClick,
        modifier = modifier,
    ) {
        Column(horizontalAlignment = Alignment.CenterHorizontally) {
            Text(label, fontSize = 11.sp, fontWeight = FontWeight.Bold, color = SiteSightColors.Emerald)
            Text(dollars, fontSize = 12.sp, color = SiteSightColors.DeepPine)
        }
    }
}
