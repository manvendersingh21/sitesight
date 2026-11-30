package com.sitesight.hybrid.ui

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
import androidx.compose.material.icons.rounded.Bolt
import androidx.compose.material.icons.rounded.Description
import androidx.compose.material.icons.rounded.PlayArrow
import androidx.compose.material.icons.rounded.Speed
import androidx.compose.material.icons.rounded.Stop
import androidx.compose.material3.Card
import androidx.compose.material3.FilterChip
import androidx.compose.material3.Icon
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.sitesight.hybrid.model.HybridRaceLegResult
import com.sitesight.hybrid.model.HybridResultMeta
import com.sitesight.hybrid.model.OnDeviceModelPhase
import com.sitesight.hybrid.model.OnDeviceReadiness
import java.util.Locale

@OptIn(ExperimentalLayoutApi::class)
@Composable
fun HybridBenchmarkScreen(
    state: SiteSightUiState,
    vm: SiteSightViewModel,
) {
    val events = state.telemetry.items
    val onDeviceCount = events.count { it.source == HybridResultMeta.SOURCE_ON_DEVICE }
    val inCloudCount = events.count { it.source == HybridResultMeta.SOURCE_IN_CLOUD }
    val decision = state.liveEscalationDecision
    val readiness by vm.onDeviceReadiness.collectAsState()

    Column(
        modifier = Modifier
            .fillMaxSize()
            .verticalScroll(rememberScrollState())
            .padding(16.dp),
        verticalArrangement = Arrangement.spacedBy(14.dp),
    ) {
        OnDeviceReadinessCard(readiness)

        // 1. Side-by-Side On-Device vs Cloud Race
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
                        imageVector = Icons.Rounded.Speed,
                        contentDescription = null,
                        tint = SiteSightColors.Emerald,
                    )
                    Text(
                        text = "Side-by-Side On-Device vs Cloud Race",
                        fontWeight = FontWeight.Bold,
                        color = SiteSightColors.DeepPine,
                        fontSize = 16.sp,
                    )
                }
                Text(
                    text = "Runs the same prompt on-device and in the cloud and compares speed.",
                    fontSize = 12.sp,
                    color = SiteSightColors.TextSecondary,
                )
                OutlinedTextField(
                    value = state.racePromptInput,
                    onValueChange = vm::updateRacePromptInput,
                    label = { Text("Dispatch prompt to race") },
                    minLines = 2,
                    modifier = Modifier.fillMaxWidth(),
                )
                Row(
                    horizontalArrangement = Arrangement.spacedBy(10.dp),
                    modifier = Modifier.fillMaxWidth(),
                ) {
                    GradientButton(
                        onClick = vm::runHybridRace,
                        modifier = Modifier.weight(1f),
                    ) {
                        Text("Run Hybrid Race")
                    }
                }

                state.latestRaceResult?.let { race ->
                    Column(
                        modifier = Modifier
                            .fillMaxWidth()
                            .clip(RoundedCornerShape(12.dp))
                            .background(SiteSightColors.SageSurface)
                            .padding(12.dp),
                        verticalArrangement = Arrangement.spacedBy(10.dp),
                    ) {
                        Text(
                            text = race.speedupSummary,
                            fontWeight = FontWeight.SemiBold,
                            fontSize = 13.sp,
                            color = SiteSightColors.DeepPine,
                        )
                        Row(
                            horizontalArrangement = Arrangement.spacedBy(10.dp),
                            modifier = Modifier.fillMaxWidth(),
                        ) {
                            RaceLegCard(
                                leg = race.onDeviceLeg,
                                isWinner = race.winnerLabel == "ON_DEVICE" && race.onDeviceLeg.succeeded,
                                modifier = Modifier.weight(1f),
                            )
                            RaceLegCard(
                                leg = race.cloudLeg,
                                isWinner = race.winnerLabel == "IN_CLOUD" && race.cloudLeg.succeeded,
                                modifier = Modifier.weight(1f),
                            )
                        }
                    }
                }
            }
        }

        // 2. Smart Document Complexity Escalator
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
                        imageVector = Icons.Rounded.Description,
                        contentDescription = null,
                        tint = SiteSightColors.Emerald,
                    )
                    Text(
                        text = "Smart Document Complexity Escalator",
                        fontWeight = FontWeight.Bold,
                        color = SiteSightColors.DeepPine,
                        fontSize = 16.sp,
                    )
                }
                Text(
                    text = "Short notes run on-device; documents over ${decision.thresholdChars} characters go to the cloud.",
                    fontSize = 12.sp,
                    color = SiteSightColors.TextSecondary,
                )

                FlowRow(
                    horizontalArrangement = Arrangement.spacedBy(8.dp),
                    verticalArrangement = Arrangement.spacedBy(6.dp),
                ) {
                    FilterChip(
                        selected = !decision.escalatedToCloud && decision.charCount <= decision.thresholdChars,
                        onClick = { vm.loadSampleManualPreset(complex = false) },
                        label = { Text("Compact Note (<=1200 chars)", fontSize = 12.sp) },
                    )
                    FilterChip(
                        selected = decision.charCount > decision.thresholdChars,
                        onClick = { vm.loadSampleManualPreset(complex = true) },
                        label = { Text("Service Manual (>1200 chars)", fontSize = 12.sp) },
                    )
                }

                OutlinedTextField(
                    value = state.manualDocumentInput,
                    onValueChange = vm::updateManualDocumentInput,
                    label = {
                        Text("Service manual or field note (${decision.charCount} / ${decision.thresholdChars} chars)")
                    },
                    minLines = 4,
                    maxLines = 8,
                    modifier = Modifier.fillMaxWidth(),
                )

                Row(
                    modifier = Modifier
                        .fillMaxWidth()
                        .clip(RoundedCornerShape(10.dp))
                        .background(if (decision.escalatedToCloud) SiteSightColors.InCloudBg else SiteSightColors.OnDeviceBg)
                        .padding(horizontal = 10.dp, vertical = 8.dp),
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Text(
                        text = "Route: ${decision.mode.label} • ${decision.reason}",
                        fontSize = 12.sp,
                        fontWeight = FontWeight.SemiBold,
                        color = if (decision.escalatedToCloud) SiteSightColors.InCloudText else SiteSightColors.OnDeviceText,
                    )
                }

                GradientButton(
                    onClick = vm::runManualEscalation,
                    modifier = Modifier.fillMaxWidth(),
                ) {
                    Text("Analyze Manual / Note")
                }

                state.latestManualAnalysis?.let { manual ->
                    Column(
                        modifier = Modifier
                            .fillMaxWidth()
                            .clip(RoundedCornerShape(12.dp))
                            .background(SiteSightColors.SageSurface)
                            .padding(12.dp),
                        verticalArrangement = Arrangement.spacedBy(6.dp),
                    ) {
                        InferenceSourcePill(
                            source = manual.meta.source,
                            latencyMs = manual.meta.latencyMs,
                            model = manual.meta.model,
                        )
                        Text(
                            text = "${manual.trade.displayLabel} • ${manual.title}",
                            fontWeight = FontWeight.Bold,
                            fontSize = 14.sp,
                            color = SiteSightColors.DeepPine,
                        )
                        if (manual.safetyWarnings.isNotEmpty()) {
                            manual.safetyWarnings.forEach { warning ->
                                Text(
                                    text = "⚠ $warning",
                                    fontSize = 12.sp,
                                    fontWeight = FontWeight.Medium,
                                    color = SiteSightColors.DangerText,
                                )
                            }
                        }
                        manual.keyFindings.forEach { finding ->
                            Text("• $finding", fontSize = 12.sp, color = SiteSightColors.TextPrimary)
                        }
                        if (manual.recommendedProcedure.isNotEmpty()) {
                            Text(
                                text = "Procedure:",
                                fontWeight = FontWeight.SemiBold,
                                fontSize = 12.sp,
                                color = SiteSightColors.DeepPine,
                            )
                            manual.recommendedProcedure.forEachIndexed { idx, step ->
                                Text("${idx + 1}. $step", fontSize = 12.sp, color = SiteSightColors.TextSecondary)
                            }
                        }
                    }
                }
            }
        }

        // 3. Token-Streaming Repair & Safety Guide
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
                        imageVector = Icons.Rounded.Bolt,
                        contentDescription = null,
                        tint = SiteSightColors.Emerald,
                    )
                    Text(
                        text = "Token-Streaming Repair & Safety Guide",
                        fontWeight = FontWeight.Bold,
                        color = SiteSightColors.DeepPine,
                        fontSize = 16.sp,
                    )
                }
                Text(
                    text = "Streams safety and repair steps as they are written.",
                    fontSize = 12.sp,
                    color = SiteSightColors.TextSecondary,
                )

                OutlinedTextField(
                    value = state.safetyPromptInput,
                    onValueChange = vm::updateSafetyPromptInput,
                    label = { Text("Equipment repair / lockout-tagout scenario") },
                    minLines = 2,
                    modifier = Modifier.fillMaxWidth(),
                )

                Row(
                    horizontalArrangement = Arrangement.spacedBy(10.dp),
                    modifier = Modifier.fillMaxWidth(),
                ) {
                    GradientButton(
                        onClick = vm::runStreamingSafetyGuide,
                        enabled = !state.isStreamingSafety,
                        modifier = Modifier.weight(1f),
                    ) {
                        Icon(Icons.Rounded.PlayArrow, contentDescription = null, modifier = Modifier.size(16.dp))
                        Spacer(Modifier.size(6.dp))
                        Text(if (state.isStreamingSafety) "Streaming..." else "Stream Safety Guide")
                    }
                    if (state.isStreamingSafety) {
                        OutlinedButton(
                            onClick = vm::stopStreamingSafetyGuide,
                            modifier = Modifier.weight(0.55f),
                        ) {
                            Icon(Icons.Rounded.Stop, contentDescription = null, modifier = Modifier.size(16.dp))
                            Spacer(Modifier.size(4.dp))
                            Text("Stop")
                        }
                    }
                }

                if (state.streamingSafetyText.isNotEmpty() || state.isStreamingSafety) {
                    Column(
                        modifier = Modifier
                            .fillMaxWidth()
                            .clip(RoundedCornerShape(12.dp))
                            .background(SiteSightColors.SageSurface)
                            .padding(12.dp),
                        verticalArrangement = Arrangement.spacedBy(6.dp),
                    ) {
                        Row(
                            modifier = Modifier.fillMaxWidth(),
                            horizontalArrangement = Arrangement.SpaceBetween,
                            verticalAlignment = Alignment.CenterVertically,
                        ) {
                            state.streamingSafetySource?.let { src ->
                                InferenceSourcePill(
                                    source = src,
                                    latencyMs = state.streamingSafetyElapsedMs,
                                    model = state.streamingSafetyModel,
                                )
                            }
                            val tokenNote = state.streamingSafetyTokens?.let { " • $it tok" }.orEmpty()
                            Text(
                                text = "${state.streamingSafetyChunkCount} chunks$tokenNote",
                                fontSize = 11.sp,
                                fontWeight = FontWeight.SemiBold,
                                color = SiteSightColors.TextSecondary,
                            )
                        }
                        Text(
                            text = state.streamingSafetyText.ifEmpty { "Waiting for first token chunk..." },
                            fontSize = 13.sp,
                            color = SiteSightColors.TextPrimary,
                        )
                    }
                }
            }
        }

        // 4. Cross-platform telemetry rollup
        Row(
            horizontalArrangement = Arrangement.spacedBy(10.dp),
            modifier = Modifier.fillMaxWidth(),
        ) {
            MetricBox(
                label = "ON_DEVICE Runs",
                value = "$onDeviceCount",
                modifier = Modifier.weight(1f),
            )
            MetricBox(
                label = "IN_CLOUD Runs",
                value = "$inCloudCount",
                modifier = Modifier.weight(1f),
            )
            MetricBox(
                label = "Total Events",
                value = "${events.size}",
                modifier = Modifier.weight(1f),
            )
        }

        Text(
            text = "Recent Firestore Telemetry",
            fontWeight = FontWeight.Bold,
            color = SiteSightColors.DeepPine,
            fontSize = 15.sp,
        )

        events.take(15).forEach { ev ->
            Card(
                colors = frostedCardColors(),
                shape = RoundedCornerShape(12.dp),
                modifier = Modifier
                    .fillMaxWidth()
                    .border(1.dp, SiteSightColors.BorderMuted, RoundedCornerShape(12.dp)),
            ) {
                Row(
                    modifier = Modifier
                        .fillMaxWidth()
                        .padding(12.dp),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Column(modifier = Modifier.weight(1f)) {
                        Text(
                            text = "${ev.task} (${ev.platform})",
                            fontWeight = FontWeight.Bold,
                            fontSize = 13.sp,
                            color = SiteSightColors.DeepPine,
                        )
                        val tokenText = ev.totalTokens?.let { " • $it tok" }.orEmpty()
                        Text(
                            text = "${ev.model} • mode=${ev.mode}$tokenText",
                            fontSize = 11.sp,
                            color = SiteSightColors.TextSecondary,
                        )
                    }
                    InferenceSourcePill(source = ev.source, latencyMs = ev.latencyMs)
                }
            }
        }
        Spacer(Modifier.height(72.dp))
    }
}

@Composable
private fun RaceLegCard(
    leg: HybridRaceLegResult,
    isWinner: Boolean,
    modifier: Modifier = Modifier,
) {
    val borderColor = when {
        !leg.succeeded -> SiteSightColors.DangerText.copy(alpha = 0.35f)
        isWinner -> SiteSightColors.Emerald
        else -> SiteSightColors.BorderMuted
    }
    Column(
        modifier = modifier
            .clip(RoundedCornerShape(12.dp))
            .background(SiteSightColors.CardWhite)
            .border(if (isWinner) 2.dp else 1.dp, borderColor, RoundedCornerShape(12.dp))
            .padding(10.dp),
        verticalArrangement = Arrangement.spacedBy(5.dp),
    ) {
        Text(
            text = if (isWinner) "★ ${leg.label}" else leg.label,
            fontWeight = FontWeight.Bold,
            fontSize = 12.sp,
            color = SiteSightColors.DeepPine,
        )
        InferenceSourcePill(
            source = leg.sourceWire,
            latencyMs = leg.latencyMs,
        )
        if (leg.succeeded) {
            val costText = if (leg.estimatedCostUsd == 0.0) {
                "$0.00 local"
            } else {
                String.format(Locale.US, "$%.6f", leg.estimatedCostUsd)
            }
            Text(
                text = "Source: ${leg.inferenceSource} • ${leg.totalTokens} tok (in=${leg.promptTokens}, out=${leg.outputTokens}) • $costText",
                fontSize = 11.sp,
                fontWeight = FontWeight.Medium,
                color = SiteSightColors.TextSecondary,
            )
            Text(
                text = leg.summaryOutput,
                fontSize = 11.sp,
                color = SiteSightColors.TextPrimary,
                maxLines = 4,
            )
        } else {
            Text(
                text = leg.errorMessage ?: "Unavailable on this device.",
                fontSize = 11.sp,
                color = SiteSightColors.DangerText,
                maxLines = 5,
            )
        }
    }
}

@Composable
private fun MetricBox(
    label: String,
    value: String,
    modifier: Modifier = Modifier,
) {
    Column(
        modifier = modifier
            .clip(RoundedCornerShape(14.dp))
            .background(SiteSightColors.CardWhite)
            .border(1.dp, SiteSightColors.BorderMuted, RoundedCornerShape(14.dp))
            .padding(12.dp),
        horizontalAlignment = Alignment.CenterHorizontally,
    ) {
        Text(value, fontWeight = FontWeight.ExtraBold, fontSize = 20.sp, color = SiteSightColors.Emerald)
        Text(label, fontSize = 11.sp, color = SiteSightColors.TextSecondary)
    }
}

@Composable
private fun OnDeviceReadinessCard(readiness: OnDeviceReadiness) {
    val accent = when (readiness.phase) {
        OnDeviceModelPhase.AVAILABLE -> SiteSightColors.Emerald
        OnDeviceModelPhase.UNAVAILABLE -> SiteSightColors.TextSecondary
        else -> SiteSightColors.Sky
    }
    Card(
        colors = frostedCardColors(),
        shape = RoundedCornerShape(16.dp),
        modifier = Modifier
            .fillMaxWidth()
            .border(1.dp, SiteSightColors.BorderMuted, RoundedCornerShape(16.dp)),
    ) {
        Column(
            modifier = Modifier.padding(14.dp),
            verticalArrangement = Arrangement.spacedBy(8.dp),
        ) {
            Row(
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(8.dp),
            ) {
                Icon(
                    imageVector = Icons.Rounded.Bolt,
                    contentDescription = null,
                    tint = accent,
                )
                Text(
                    text = readiness.label,
                    fontWeight = FontWeight.SemiBold,
                    color = SiteSightColors.DeepPine,
                    fontSize = 13.sp,
                )
            }
            readiness.percent?.let { pct ->
                LinearProgressIndicator(
                    progress = { pct / 100f },
                    modifier = Modifier.fillMaxWidth(),
                    color = SiteSightColors.EmeraldBright,
                    trackColor = SiteSightColors.SageSurface,
                )
            }
        }
    }
}
