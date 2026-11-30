package com.sitesight.hybrid.ui

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Card
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.sitesight.hybrid.model.HackathonPreset

@Composable
fun HomeownerTriageScreen(
    state: SiteSightUiState,
    vm: SiteSightViewModel,
) {
    Column(
        modifier = Modifier
            .fillMaxSize()
            .verticalScroll(rememberScrollState())
            .padding(16.dp),
        verticalArrangement = Arrangement.spacedBy(14.dp),
    ) {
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
                Text(
                    text = "Request service",
                    fontWeight = FontWeight.Bold,
                    color = SiteSightColors.DeepPine,
                    fontSize = 16.sp,
                )
                OutlinedTextField(
                    value = state.customerNameInput,
                    onValueChange = vm::updateCustomerName,
                    label = { Text("Your name") },
                    singleLine = true,
                    modifier = Modifier.fillMaxWidth(),
                )
                Row(
                    horizontalArrangement = Arrangement.spacedBy(10.dp),
                    modifier = Modifier.fillMaxWidth(),
                ) {
                    OutlinedTextField(
                        value = state.customerPhoneInput,
                        onValueChange = vm::updateCustomerPhone,
                        label = { Text("Phone") },
                        singleLine = true,
                        modifier = Modifier.weight(1f),
                    )
                    OutlinedTextField(
                        value = state.customerAddressInput,
                        onValueChange = vm::updateCustomerAddress,
                        label = { Text("Address") },
                        singleLine = true,
                        modifier = Modifier.weight(1.3f),
                    )
                }
                OutlinedTextField(
                    value = state.problemDescriptionInput,
                    onValueChange = vm::updateProblemDescription,
                    label = { Text("What's the problem?") },
                    minLines = 3,
                    modifier = Modifier.fillMaxWidth(),
                )

                Row(
                    horizontalArrangement = Arrangement.spacedBy(10.dp),
                    modifier = Modifier.fillMaxWidth(),
                ) {
                    GradientButton(
                        onClick = vm::runHomeownerTriage,
                        modifier = Modifier.weight(1f),
                    ) {
                        Text("AI triage")
                    }
                    OutlinedButton(
                        onClick = vm::submitHomeownerRequest,
                        enabled = !state.isSubmittingRequest,
                        modifier = Modifier.weight(1f),
                    ) {
                        Text(if (state.isSubmittingRequest) "Sending…" else "Submit request")
                    }
                }

                state.latestTriage?.let { triage ->
                    Column(
                        modifier = Modifier
                            .fillMaxWidth()
                            .clip(RoundedCornerShape(12.dp))
                            .background(SiteSightColors.SageSurface)
                            .padding(12.dp),
                        verticalArrangement = Arrangement.spacedBy(6.dp),
                    ) {
                        InferenceSourcePill(
                            source = triage.meta.source,
                            latencyMs = triage.meta.latencyMs,
                            model = triage.meta.model,
                        )
                        Text(
                            text = "${triage.serviceType.displayLabel} • ${triage.urgency.displayLabel}",
                            fontWeight = FontWeight.Bold,
                            color = SiteSightColors.DeepPine,
                            fontSize = 14.sp,
                        )
                        Text(triage.summary, fontSize = 13.sp, color = SiteSightColors.TextPrimary)
                        Text(
                            text = "Next step: ${triage.recommendedNextStep}",
                            fontSize = 12.sp,
                            color = SiteSightColors.TextSecondary,
                        )
                    }
                }
            }
        }

        Text(
            text = "Requests (${state.requests.items.size})",
            fontWeight = FontWeight.Bold,
            color = SiteSightColors.DeepPine,
            fontSize = 15.sp,
        )

        if (state.requests.items.isEmpty()) {
            Card(
                colors = CardDefaults.cardColors(containerColor = SiteSightColors.SageSurface),
                modifier = Modifier.fillMaxWidth(),
            ) {
                Text(
                    text = "No requests yet.",
                    modifier = Modifier.padding(14.dp),
                    color = SiteSightColors.TextSecondary,
                    fontSize = 13.sp,
                )
            }
        } else {
            state.requests.items.forEach { req ->
                Card(
                    colors = frostedCardColors(),
                    shape = RoundedCornerShape(14.dp),
                    modifier = Modifier
                        .fillMaxWidth()
                        .border(1.dp, SiteSightColors.BorderMuted, RoundedCornerShape(14.dp)),
                ) {
                    Column(
                        modifier = Modifier.padding(12.dp),
                        verticalArrangement = Arrangement.spacedBy(6.dp),
                    ) {
                        Row(
                            modifier = Modifier.fillMaxWidth(),
                            horizontalArrangement = Arrangement.SpaceBetween,
                            verticalAlignment = Alignment.CenterVertically,
                        ) {
                            Text(
                                text = "${req.customerName} • ${req.serviceType.displayLabel}",
                                fontWeight = FontWeight.Bold,
                                color = SiteSightColors.DeepPine,
                                fontSize = 14.sp,
                            )
                            req.inferenceSource?.let { src ->
                                InferenceSourcePill(source = src)
                            }
                        }
                        Text(req.description, fontSize = 13.sp, color = SiteSightColors.TextPrimary)
                        Text(
                            text = "${req.urgency.displayLabel} • ${req.status.uppercase()} • ${req.address.ifBlank { "Address pending" }}",
                            fontSize = 11.sp,
                            color = SiteSightColors.TextSecondary,
                        )
                    }
                }
            }
        }
        Spacer(Modifier.height(72.dp))
    }
}
